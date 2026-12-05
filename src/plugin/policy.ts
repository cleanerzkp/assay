import { AbstractPolicy, type PreToolExecutionParams } from '@hashgraph/hedera-agent-kit';
import type { Address } from 'viem';
import { EVM_ADDRESS_REGEX } from '../config.js';
import {
  verifySnapshotSignature,
  type SignatureVerificationResult,
} from '../snapshot/signer.js';
import type { SignedSnapshot } from '../types.js';
import { fetchJsonWithTimeout } from './http.js';
import { assertValidSignedSnapshot } from './snapshot-parse.js';

export const ASSAY_POLICY_ERROR_PREFIX = '[assay-price-integrity-policy]';
export const DEFAULT_ASSAY_ENDPOINT_URL = 'https://assay.assayhbar.com/v1/integrity/HBAR';

const MAX_FUTURE_SKEW_SEC = 60;
const DEFAULT_CACHE_TTL_MS = 30_000;
const DEFAULT_MAX_SNAPSHOT_AGE_SEC = 180;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CHAIN_ID = 295;

export const DEFAULT_ASSAY_GUARDED_TOOLS = [
  'saucerswap_swap_tool',
  'saucerswap_exact_input_tool',
  'swap_tokens_tool',
  'swap_hbar_for_token_tool',
  'swap_token_for_hbar_tool',
  'execute_swap_tool',
] as const;

export interface AssayPriceIntegrityPolicyOptions {
  /** Assay endpoint URL returning a SignedSnapshot JSON payload (usually x402-wrapped via fetchFn). */
  endpointUrl?: string;
  /** Injectable fetch implementation (e.g. createHederaX402Fetch wrapper). */
  fetchFn?: typeof fetch;
  /** Optional Referee EVM address required when verifying EIP-712 signatures. */
  expectedSigner?: Address | null;
  /** EIP-712 domain chainId (295 for Hedera mainnet, 296 for Hedera testnet). */
  chainId?: number;
  /** TTL in milliseconds for caching verified `ok` verdicts (default 30_000; 0 disables cache). */
  cacheTtlMs?: number;
  /** Maximum acceptable snapshot age in seconds (default 180). */
  maxSnapshotAgeSec?: number;
  /** HTTP request timeout in milliseconds (default 10_000). */
  timeoutMs?: number;
  /** Injectable wall-clock function returning epoch milliseconds (for deterministic tests). */
  nowMs?: () => number;
  /** Whether to require EIP-712 signature verification (default true). */
  requireSignatureVerification?: boolean;
  /** Override the guarded tool method names (defaults to DEFAULT_ASSAY_GUARDED_TOOLS). */
  relevantTools?: string[];
  /** Additional tool method names to guard alongside relevantTools. */
  additionalTools?: string[];
}

export interface AssayPolicyVerdict {
  snapshot: SignedSnapshot;
  verification: SignatureVerificationResult | null;
  checkedAtMs: number;
  expiresAtMs: number | null;
  fromCache: boolean;
  allowed: boolean;
}

interface CachedVerdictEntry {
  snapshot: SignedSnapshot;
  verification: SignatureVerificationResult | null;
  expiresAtMs: number;
}

/**
 * Hedera Agent Kit policy that blocks SaucerSwap and DeFi swap tools unless Assay returns
 * a fresh, cryptographically verified `status === "ok"` price-integrity verdict.
 */
export class AssayPriceIntegrityPolicy extends AbstractPolicy {
  name = 'Assay Price Integrity Policy';
  description =
    'Blocks SaucerSwap and DeFi swap tools unless Assay returns a cryptographically verified status === "ok" price-integrity verdict over x402.';
  relevantTools: string[];

  private readonly endpointUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly expectedSigner: Address | null;
  private readonly chainId: number;
  private readonly cacheTtlMs: number;
  private readonly maxSnapshotAgeSec: number;
  private readonly timeoutMs: number;
  private readonly nowMs: () => number;
  private readonly requireSignatureVerification: boolean;

  private cachedOk: CachedVerdictEntry | null = null;
  private lastVerdict: AssayPolicyVerdict | null = null;

  constructor(options: AssayPriceIntegrityPolicyOptions = {}) {
    super();

    const baseTools = options.relevantTools ?? [...DEFAULT_ASSAY_GUARDED_TOOLS];
    const mergedTools = [...baseTools, ...(options.additionalTools ?? [])];
    this.relevantTools = Array.from(new Set(mergedTools));

    const endpointUrl = (options.endpointUrl ?? DEFAULT_ASSAY_ENDPOINT_URL).trim();
    if (!endpointUrl) {
      throw new Error(`${ASSAY_POLICY_ERROR_PREFIX} endpointUrl must be a non-empty string`);
    }

    if (
      options.expectedSigner !== undefined &&
      options.expectedSigner !== null &&
      !EVM_ADDRESS_REGEX.test(options.expectedSigner)
    ) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} Invalid expectedSigner EVM address: "${options.expectedSigner}"`,
      );
    }

    const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    if (!Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} cacheTtlMs must be a non-negative finite number, got ${cacheTtlMs}`,
      );
    }

    const maxSnapshotAgeSec = options.maxSnapshotAgeSec ?? DEFAULT_MAX_SNAPSHOT_AGE_SEC;
    if (!Number.isFinite(maxSnapshotAgeSec) || maxSnapshotAgeSec < 0) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} maxSnapshotAgeSec must be a non-negative finite number, got ${maxSnapshotAgeSec}`,
      );
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} timeoutMs must be a positive finite number, got ${timeoutMs}`,
      );
    }

    const chainId = options.chainId ?? DEFAULT_CHAIN_ID;
    if (!Number.isInteger(chainId) || chainId <= 0) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} chainId must be a positive integer, got ${chainId}`,
      );
    }

    this.endpointUrl = endpointUrl;
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.expectedSigner = options.expectedSigner ?? null;
    this.chainId = chainId;
    this.cacheTtlMs = cacheTtlMs;
    this.maxSnapshotAgeSec = maxSnapshotAgeSec;
    this.timeoutMs = timeoutMs;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.requireSignatureVerification = options.requireSignatureVerification ?? true;
  }

  /** Clears the cached `ok` verdict so the next guarded tool call fetches a fresh snapshot. */
  clearCache(): void {
    this.cachedOk = null;
  }

  /** Returns metadata for the most recent verified verdict observed by this policy, if any. */
  getLastVerdict(): AssayPolicyVerdict | null {
    return this.lastVerdict;
  }

  protected override async shouldBlockPreToolExecution(
    _params: PreToolExecutionParams,
    method: string,
  ): Promise<boolean> {
    if (!this.relevantTools.includes(method) && !this.relevantTools.includes('*')) {
      return false;
    }

    const nowMs = this.nowMs();
    const nowSec = Math.floor(nowMs / 1000);

    if (this.cacheTtlMs > 0 && this.cachedOk !== null) {
      const cachedAgeSec = nowSec - this.cachedOk.snapshot.ts;
      const withinTtl = nowMs < this.cachedOk.expiresAtMs;
      const withinSnapshotMaxAge =
        cachedAgeSec <= this.maxSnapshotAgeSec &&
        this.cachedOk.snapshot.ts - nowSec <= MAX_FUTURE_SKEW_SEC;

      if (withinTtl && withinSnapshotMaxAge && this.cachedOk.snapshot.status === 'ok') {
        this.lastVerdict = {
          snapshot: this.cachedOk.snapshot,
          verification: this.cachedOk.verification,
          checkedAtMs: nowMs,
          expiresAtMs: this.cachedOk.expiresAtMs,
          fromCache: true,
          allowed: true,
        };
        return false;
      }

      this.cachedOk = null;
    }

    const rawJson = await fetchJsonWithTimeout({
      url: this.endpointUrl,
      fetchFn: this.fetchFn,
      timeoutMs: this.timeoutMs,
      errorPrefix: ASSAY_POLICY_ERROR_PREFIX,
      http402Hint: `configure an x402-wrapped fetchFn or check buyer balance. Failing closed for ${method}.`,
    });

    const snapshot = assertValidSignedSnapshot(rawJson, ASSAY_POLICY_ERROR_PREFIX);

    let verification: SignatureVerificationResult | null = null;
    if (this.requireSignatureVerification) {
      verification = await verifySnapshotSignature(
        snapshot,
        this.expectedSigner,
        this.chainId,
      );
      if (!verification.valid) {
        throw new Error(
          `${ASSAY_POLICY_ERROR_PREFIX} Snapshot ${snapshot.id} failed EIP-712 signature verification: ${verification.errors.join('; ') || 'invalid signature'}`,
        );
      }
    }

    const futureSkewSec = snapshot.ts - nowSec;
    if (futureSkewSec > MAX_FUTURE_SKEW_SEC) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} Snapshot ${snapshot.id} timestamp (${snapshot.ts}) is ${futureSkewSec}s in the future (max skew ${MAX_FUTURE_SKEW_SEC}s); failing closed.`,
      );
    }

    const ageSec = nowSec - snapshot.ts;
    if (ageSec > this.maxSnapshotAgeSec) {
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} Snapshot ${snapshot.id} is stale (${ageSec}s old > maxSnapshotAgeSec ${this.maxSnapshotAgeSec}s); failing closed.`,
      );
    }

    if (snapshot.status !== 'ok') {
      this.lastVerdict = {
        snapshot,
        verification,
        checkedAtMs: nowMs,
        expiresAtMs: null,
        fromCache: false,
        allowed: false,
      };
      throw new Error(
        `${ASSAY_POLICY_ERROR_PREFIX} Refusing ${method}: Assay verdict status="${snapshot.status}" reason="${snapshot.reason}" gapBps=${snapshot.gapBps.oraclePool} snapshotId="${snapshot.id}"`,
      );
    }

    const expiresAtMs = this.cacheTtlMs > 0 ? nowMs + this.cacheTtlMs : null;
    if (expiresAtMs !== null) {
      this.cachedOk = {
        snapshot,
        verification,
        expiresAtMs,
      };
    }

    this.lastVerdict = {
      snapshot,
      verification,
      checkedAtMs: nowMs,
      expiresAtMs,
      fromCache: false,
      allowed: true,
    };

    return false;
  }
}
