import {
  BaseQueryTool,
  TOOL_STATUS,
  untypedQueryOutputParser,
  type BaseTool,
  type Context,
} from '@hashgraph/hedera-agent-kit';
import type { Client } from '@hiero-ledger/sdk';
import type { Address } from 'viem';
import { z } from 'zod';
import { EVM_ADDRESS_REGEX } from '../../config.js';
import {
  verifySnapshotSignature,
  type SignatureVerificationResult,
} from '../../snapshot/signer.js';
import type { SignedSnapshot } from '../../types.js';
import { fetchJsonWithTimeout } from '../http.js';
import { assertValidSignedSnapshot } from '../snapshot-parse.js';

export const ASSAY_CHECK_TOOL = 'assay_check_tool';

const DEFAULT_BASE_URL = 'https://assay.assayhbar.com';
const DEFAULT_CHAIN_ID = 295;
const DEFAULT_TIMEOUT_MS = 10_000;

export interface AssayCheckToolOptions {
  /** Base Assay URL used to construct /v1/preview/{asset} and /v1/integrity/{asset} (default https://assay.assayhbar.com). */
  baseUrl?: string;
  /** Optional explicit override for the free preview endpoint URL. */
  previewUrl?: string;
  /** Optional explicit override for the x402 paid integrity endpoint URL. */
  paidUrl?: string;
  /** Injectable fetch implementation (pass an x402-wrapped fetch when mode="paid"). */
  fetchFn?: typeof fetch;
  /** Default expected Referee EIP-712 signer address when not provided per tool call. */
  expectedSigner?: Address | null;
  /** EIP-712 chainId (295 for Hedera mainnet, 296 for Hedera testnet). */
  chainId?: number;
  /** HTTP request timeout in milliseconds (default 10_000). */
  timeoutMs?: number;
}

const assayCheckPrompt = (_context: Context = {}): string => `
Fetches and verifies an Assay HBAR/USDC price-integrity verdict snapshot.
Use this tool before executing swaps to inspect Chainlink HBAR/USD + USDC/USD, SaucerSwap V2 30m TWAP & spot prices, cross-source bps gap, and EIP-712 signature validity.
Verdicts: "ok" (safe), "warn" (elevated divergence/lag), "halt" (critical divergence/stale/bounds hit).

Parameters:
- asset (str, optional): Asset symbol to inspect, defaults to "HBAR".
- mode (str, optional): "preview" (free 5-minute delayed /v1/preview/HBAR) or "paid" (fresh /v1/integrity/HBAR via x402 fetch), defaults to "preview".
- expectedSigner (str, optional): 0x EVM address of the expected Referee EIP-712 signer.
- verifySignature (bool, optional): Verify the EIP-712 digest and recovered signer, defaults to true.`;

const assayCheckParameters = (_context: Context = {}) =>
  z.object({
    asset: z
      .enum(['HBAR'])
      .optional()
      .default('HBAR')
      .describe('Asset symbol to inspect on Assay (defaults to "HBAR").'),
    mode: z
      .enum(['preview', 'paid'])
      .optional()
      .default('preview')
      .describe(
        'Query mode: "preview" uses the free delayed /v1/preview/HBAR endpoint; "paid" uses the fresh x402 /v1/integrity/HBAR endpoint.',
      ),
    expectedSigner: z
      .string()
      .regex(EVM_ADDRESS_REGEX, 'expectedSigner must be a valid 0x EVM address')
      .optional()
      .describe('Optional expected Referee 0x EVM signer address to enforce during EIP-712 verification.'),
    verifySignature: z
      .boolean()
      .optional()
      .default(true)
      .describe('Whether to verify the snapshot EIP-712 signature and digest (defaults to true).'),
  });

export interface AssayCheckParams {
  asset: 'HBAR';
  mode: 'preview' | 'paid';
  expectedSigner: Address | null;
  verifySignature: boolean;
}

export interface AssayCheckSuccessRaw {
  status: typeof TOOL_STATUS.SUCCESS;
  verdict: SignedSnapshot;
  signatureVerification: SignatureVerificationResult | null;
}

function formatAssayCheckMessage(
  verdict: SignedSnapshot,
  mode: 'preview' | 'paid',
  signatureVerification: SignatureVerificationResult | null,
): string {
  const sigSummary =
    signatureVerification === null
      ? 'SKIPPED'
      : signatureVerification.valid
        ? `VALID (signer ${signatureVerification.recoveredSigner})`
        : `INVALID (${signatureVerification.errors.join('; ')})`;

  const lines = [
    `Assay ${verdict.asset}/USDC Verdict (${mode}): ${verdict.status.toUpperCase()} [${verdict.reason}]`,
    `Snapshot ID: ${verdict.id} (ts=${verdict.ts}${verdict.historical ? ', historical preview' : ''})`,
    `Oracle: $${verdict.oracle.priceUsdc} | Pool TWAP: $${verdict.pool.twap} | Pool Spot: $${verdict.pool.spot} | Gap: ${verdict.gapBps.oraclePool} bps`,
    ...(verdict.third
      ? [`Third source (${verdict.third.source}): $${verdict.third.price} (ts=${verdict.third.time})`]
      : []),
    `Signature: ${sigSummary}`,
  ];

  return lines.join('\n');
}

/**
 * Hedera Agent Kit read-only query tool (`BaseQueryTool`) that fetches an Assay snapshot
 * and verifies its EIP-712 signature.
 */
export class AssayCheckTool extends BaseQueryTool {
  method = ASSAY_CHECK_TOOL;
  name = 'Assay Price Integrity Check';
  description: string;
  parameters: ReturnType<typeof assayCheckParameters>;
  override outputParser = untypedQueryOutputParser;

  private readonly baseUrl: string;
  private readonly previewUrl: string | undefined;
  private readonly paidUrl: string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly defaultExpectedSigner: Address | null;
  private readonly chainId: number;
  private readonly timeoutMs: number;

  constructor(context: Context = {}, options: AssayCheckToolOptions = {}) {
    super();
    this.description = assayCheckPrompt(context);
    this.parameters = assayCheckParameters(context);

    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    this.previewUrl = options.previewUrl?.trim();
    this.paidUrl = options.paidUrl?.trim();
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.defaultExpectedSigner = options.expectedSigner ?? null;
    this.chainId = options.chainId ?? DEFAULT_CHAIN_ID;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async normalizeParams(
    params: unknown,
    _context: Context,
    _client: Client,
  ): Promise<AssayCheckParams> {
    const raw =
      params !== null && typeof params === 'object' && !Array.isArray(params)
        ? { ...(params as Record<string, unknown>) }
        : params === undefined || params === null
          ? {}
          : params;

    if (
      raw !== null &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      (raw as Record<string, unknown>).expectedSigner === null
    ) {
      delete (raw as Record<string, unknown>).expectedSigner;
    }

    const parsed = this.parameters.parse(raw);

    return {
      asset: parsed.asset,
      mode: parsed.mode,
      expectedSigner: (parsed.expectedSigner as Address | undefined) ?? this.defaultExpectedSigner,
      verifySignature: parsed.verifySignature,
    };
  }

  async coreAction(
    normalisedParams: AssayCheckParams,
    _context: Context,
    _client: Client,
  ): Promise<{ raw: AssayCheckSuccessRaw; humanMessage: string }> {
    const targetUrl =
      normalisedParams.mode === 'paid'
        ? this.paidUrl || `${this.baseUrl}/v1/integrity/${normalisedParams.asset}`
        : this.previewUrl || `${this.baseUrl}/v1/preview/${normalisedParams.asset}`;

    const rawJson = await fetchJsonWithTimeout({
      url: targetUrl,
      fetchFn: this.fetchFn,
      timeoutMs: this.timeoutMs,
      errorPrefix: '[assay_check_tool]',
      http402Hint:
        'configure an x402-wrapped fetchFn for mode="paid" or call with mode="preview".',
    });

    const verdict = assertValidSignedSnapshot(rawJson, '[assay_check_tool]');

    const signatureVerification = normalisedParams.verifySignature
      ? await verifySnapshotSignature(
          verdict,
          normalisedParams.expectedSigner,
          this.chainId,
        )
      : null;

    return {
      raw: {
        status: TOOL_STATUS.SUCCESS,
        verdict,
        signatureVerification,
      },
      humanMessage: formatAssayCheckMessage(
        verdict,
        normalisedParams.mode,
        signatureVerification,
      ),
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return false;
  }

  override async secondaryAction(result: unknown): Promise<unknown> {
    return result;
  }

  override async handleError(
    error: unknown,
  ): Promise<{ raw: { status: typeof TOOL_STATUS.ERROR; error: string }; humanMessage: string }> {
    const detail = error instanceof Error ? error.message : String(error);
    const message = `Failed to execute ${this.name}: ${detail}`;
    return {
      raw: { status: TOOL_STATUS.ERROR, error: message },
      humanMessage: message,
    };
  }
}

const assayCheckTool = (context: Context, options?: AssayCheckToolOptions): BaseTool =>
  new AssayCheckTool(context, options);

export default assayCheckTool;
