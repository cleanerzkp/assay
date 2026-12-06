import { createHash } from 'node:crypto';
import { HEDERA_ADDRESSES, isValidHederaAccountId } from '../config.js';
import type {
  HederaNetwork,
  IAssayStore,
  VerdictStatus,
} from '../types.js';

export type HederaCaip2Network = 'hedera:mainnet' | 'hedera:testnet';

export interface X402ResourceInfo {
  url: string;
  description: string;
  mimeType: string;
}

export interface X402PaymentRequirements {
  scheme: 'exact';
  network: HederaCaip2Network;
  asset: string;
  amount: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra?: Record<string, unknown>;
}

export interface X402PaymentRequiredPayload {
  x402Version: 2;
  error: string;
  resource: X402ResourceInfo;
  accepts: X402PaymentRequirements[];
}

export interface X402PaymentPayload {
  x402Version: number;
  resource?: Partial<X402ResourceInfo>;
  accepted?: Partial<X402PaymentRequirements>;
  payload: Record<string, unknown>;
  payer?: string;
}

export interface X402SupportedKind {
  x402Version?: number;
  scheme: string;
  network: string;
  extra?: {
    feePayer?: string;
    [key: string]: unknown;
  };
}

export interface X402SupportedResponse {
  kinds: X402SupportedKind[];
  extensions?: string[];
  signers?: Record<string, string[]>;
}

export interface X402VerifyResponse {
  isValid: boolean;
  invalidReason?: string;
  payer?: string;
}

export interface X402SettleResponse {
  success: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  errorReason?: string;
}

export interface X402FacilitatorClient {
  getSupported(): Promise<X402SupportedResponse>;
  getFeePayer(network: HederaCaip2Network): Promise<string | null>;
  verify(
    paymentPayload: X402PaymentPayload,
    paymentRequirements: X402PaymentRequirements,
  ): Promise<X402VerifyResponse>;
  settle(
    paymentPayload: X402PaymentPayload,
    paymentRequirements: X402PaymentRequirements,
  ): Promise<X402SettleResponse>;
}

export interface PaymentRequiredHeaderResult {
  headerName: 'PAYMENT-REQUIRED';
  headerValue: string;
  payload: X402PaymentRequiredPayload;
  requirements: X402PaymentRequirements;
}

export type VerifyAndSettleResult =
  | {
      ok: true;
      paymentId: string;
      payer: string;
      txHash: string;
      amountRaw: string;
      amountUsd: number;
      asset: string;
      network: HederaCaip2Network;
      isExternalPayer: boolean;
      paymentResponseHeader: string;
    }
  | {
      ok: false;
      httpStatus: 400 | 402 | 409 | 502;
      code:
        | 'MALFORMED_PAYMENT_HEADER'
        | 'REQUIREMENTS_MISMATCH'
        | 'PAYMENT_INVALID'
        | 'PAYMENT_REPLAY'
        | 'SETTLEMENT_FAILED'
        | 'FACILITATOR_ERROR';
      reason: string;
      paymentId?: string;
    };

export function getSnapshotPriceUsdcRaw(status: VerdictStatus): '10000' | '20000' {
  return status === 'ok' ? '10000' : '20000';
}

export function getSnapshotPriceUsd(status: VerdictStatus): number {
  return status === 'ok' ? 0.01 : 0.02;
}

export function getUsdcAssetId(network: HederaNetwork): string {
  return HEDERA_ADDRESSES[network].usdcEntityId;
}

export function getHederaCaip2Network(network: HederaNetwork): HederaCaip2Network {
  return network === 'mainnet' ? 'hedera:mainnet' : 'hedera:testnet';
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function safeReadJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export function createX402FacilitatorClient(
  primaryUrl: string,
  fallbackUrl?: string | null,
  fetchFn: typeof fetch = fetch,
  opts?: { timeoutMs?: number; supportedCacheTtlMs?: number },
): X402FacilitatorClient {
  const primary = normalizeUrl(primaryUrl);
  const fallback = fallbackUrl ? normalizeUrl(fallbackUrl) : null;
  const timeoutMs = opts?.timeoutMs ?? 10_000;
  const supportedCacheTtlMs = opts?.supportedCacheTtlMs ?? 60_000;

  let cachedSupported: { data: X402SupportedResponse; expiresAt: number } | null = null;

  async function postOrGetWithFallback(
    path: string,
    init: RequestInit,
  ): Promise<{ response: Response; body: unknown; usedFallback: boolean }> {
    const attempt = async (baseUrl: string): Promise<Response> => {
      return fetchFn(`${baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    };

    let primaryError: unknown = null;
    try {
      const res = await attempt(primary);
      if (res.status < 500 || !fallback) {
        return { response: res, body: await safeReadJson(res), usedFallback: false };
      }
      primaryError = new Error(`Primary facilitator returned HTTP ${res.status}`);
    } catch (error) {
      if (!fallback) {
        throw error;
      }
      primaryError = error;
    }

    try {
      const fallbackRes = await attempt(fallback);
      return {
        response: fallbackRes,
        body: await safeReadJson(fallbackRes),
        usedFallback: true,
      };
    } catch (fallbackError) {
      const pMsg =
        primaryError instanceof Error ? primaryError.message : String(primaryError);
      const fMsg =
        fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
      throw new Error(
        `Both x402 facilitators failed (primary: ${pMsg}; fallback: ${fMsg})`,
      );
    }
  }

  async function getSupported(): Promise<X402SupportedResponse> {
    const now = Date.now();
    if (cachedSupported && cachedSupported.expiresAt > now) {
      return cachedSupported.data;
    }

    // Never fail over /supported across facilitators: feePayer must match primary /settle.
    const response = await fetchFn(`${primary}/supported`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await safeReadJson(response);

    if (!response.ok) {
      throw new Error(`Facilitator /supported failed with HTTP ${response.status}`);
    }

    const obj =
      body !== null && typeof body === 'object'
        ? (body as Partial<X402SupportedResponse>)
        : {};
    const parsed: X402SupportedResponse = {
      kinds: Array.isArray(obj.kinds) ? obj.kinds : [],
      extensions: Array.isArray(obj.extensions) ? obj.extensions : undefined,
      signers:
        obj.signers && typeof obj.signers === 'object' ? obj.signers : undefined,
    };

    cachedSupported = {
      data: parsed,
      expiresAt: now + supportedCacheTtlMs,
    };
    return parsed;
  }

  async function getFeePayer(network: HederaCaip2Network): Promise<string | null> {
    try {
      const supported = await getSupported();
      const match = supported.kinds.find(
        (kind) => kind.scheme === 'exact' && kind.network === network,
      );
      const feePayer = match?.extra?.feePayer;
      return typeof feePayer === 'string' && isValidHederaAccountId(feePayer)
        ? feePayer.trim()
        : null;
    } catch {
      return null;
    }
  }

  return {
    getSupported,
    getFeePayer,

    async verify(
      paymentPayload: X402PaymentPayload,
      paymentRequirements: X402PaymentRequirements,
    ): Promise<X402VerifyResponse> {
      const { response, body } = await postOrGetWithFallback('/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          x402Version: 2,
          paymentPayload,
          paymentRequirements,
        }),
      });

      const obj =
        body !== null && typeof body === 'object'
          ? (body as Record<string, unknown>)
          : {};

      if (!response.ok) {
        const reason =
          typeof obj.invalidReason === 'string'
            ? obj.invalidReason
            : typeof obj.error === 'string'
              ? obj.error
              : `Facilitator /verify returned HTTP ${response.status}`;
        return { isValid: false, invalidReason: reason };
      }

      return {
        isValid: Boolean(obj.isValid),
        invalidReason:
          typeof obj.invalidReason === 'string' ? obj.invalidReason : undefined,
        payer: typeof obj.payer === 'string' ? obj.payer : undefined,
      };
    },

    async settle(
      paymentPayload: X402PaymentPayload,
      paymentRequirements: X402PaymentRequirements,
    ): Promise<X402SettleResponse> {
      // HARD RULE (C1): Never fail over /settle across facilitators with different feePayers.
      let response: Response;
      let body: unknown;
      try {
        response = await fetchFn(`${primary}/settle`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            x402Version: 2,
            paymentPayload,
            paymentRequirements,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        body = await safeReadJson(response);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        throw new Error(`Primary facilitator /settle failed: ${msg}`);
      }

      const obj =
        body !== null && typeof body === 'object'
          ? (body as Record<string, unknown>)
          : {};

      if (!response.ok) {
        const errorReason =
          typeof obj.errorReason === 'string'
            ? obj.errorReason
            : typeof obj.error === 'string'
              ? obj.error
              : `Facilitator /settle returned HTTP ${response.status}`;
        return { success: false, errorReason };
      }

      return {
        success: Boolean(obj.success),
        transaction:
          typeof obj.transaction === 'string'
            ? obj.transaction
            : typeof obj.txHash === 'string'
              ? obj.txHash
              : undefined,
        network: typeof obj.network === 'string' ? obj.network : undefined,
        payer: typeof obj.payer === 'string' ? obj.payer : undefined,
        errorReason:
          typeof obj.errorReason === 'string' ? obj.errorReason : undefined,
      };
    },
  };
}

export function buildPaymentRequiredHeader(opts: {
  network: HederaNetwork;
  payTo: string;
  status: VerdictStatus;
  resourceUrl: string;
  feePayer?: string | null;
  maxTimeoutSeconds?: number;
}): PaymentRequiredHeaderResult {
  const trimmedPayTo = opts.payTo.trim();
  if (!isValidHederaAccountId(trimmedPayTo)) {
    throw new Error(
      `x402 payTo must be a Hedera 0.0.x account ID (never an 0x alias): got "${opts.payTo}"`,
    );
  }

  const caip2Network = getHederaCaip2Network(opts.network);
  const asset = getUsdcAssetId(opts.network);
  const amount = getSnapshotPriceUsdcRaw(opts.status);

  const extra: Record<string, unknown> = {
    assetSymbol: 'USDC',
    assetDecimals: 6,
    pricingTier: opts.status === 'ok' ? 'normal' : 'alert',
  };
  if (opts.feePayer && isValidHederaAccountId(opts.feePayer)) {
    extra.feePayer = opts.feePayer.trim();
  }

  const requirements: X402PaymentRequirements = {
    scheme: 'exact',
    network: caip2Network,
    asset,
    amount,
    payTo: trimmedPayTo,
    maxTimeoutSeconds: opts.maxTimeoutSeconds ?? 60,
    extra,
  };

  const payload: X402PaymentRequiredPayload = {
    x402Version: 2,
    error: 'Payment required for fresh signed Assay HBAR price-integrity snapshot',
    resource: {
      url: opts.resourceUrl,
      description: `Fresh signed Assay HBAR/USDC verdict (status=${opts.status}, maxAge=120s)`,
      mimeType: 'application/json',
    },
    accepts: [requirements],
  };

  const headerValue = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');

  return {
    headerName: 'PAYMENT-REQUIRED',
    headerValue,
    payload,
    requirements,
  };
}

const MAX_PAYMENT_SIGNATURE_HEADER_CHARS = 32_768;

export function decodePaymentSignatureHeader(
  rawHeader: string,
): X402PaymentPayload | null {
  const trimmed = rawHeader.trim();
  if (!trimmed || trimmed.length > MAX_PAYMENT_SIGNATURE_HEADER_CHARS) return null;

  const tryParseJson = (input: string): unknown => {
    try {
      return JSON.parse(input);
    } catch {
      return null;
    }
  };

  let parsed: unknown = null;
  if (trimmed.startsWith('{')) {
    parsed = tryParseJson(trimmed);
  } else {
    const normalizedB64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = Buffer.from(normalizedB64, 'base64').toString('utf8');
    parsed = tryParseJson(decoded);
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const payloadField = obj.payload;
  if (
    payloadField === null ||
    typeof payloadField !== 'object' ||
    Array.isArray(payloadField)
  ) {
    return null;
  }

  return {
    x402Version: typeof obj.x402Version === 'number' ? obj.x402Version : 2,
    resource:
      obj.resource && typeof obj.resource === 'object' && !Array.isArray(obj.resource)
        ? (obj.resource as Partial<X402ResourceInfo>)
        : undefined,
    accepted:
      obj.accepted && typeof obj.accepted === 'object' && !Array.isArray(obj.accepted)
        ? (obj.accepted as Partial<X402PaymentRequirements>)
        : undefined,
    payload: payloadField as Record<string, unknown>,
    payer: typeof obj.payer === 'string' ? obj.payer : undefined,
  };
}

function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`)
    .join(',')}}`;
}

function decodeCanonicalBase64Bytes(raw: string): Buffer | null {
  const compact = raw.replace(/\s+/g, '');
  if (!compact) return null;
  const standard = compact.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(standard)) {
    return null;
  }
  const padLen = (4 - (standard.length % 4)) % 4;
  const padded = standard + '='.repeat(padLen);
  const bytes = Buffer.from(padded, 'base64');
  return bytes.length > 0 ? bytes : null;
}

export function deriveDeterministicPaymentId(
  paymentPayload: X402PaymentPayload,
  _verifiedPayer?: string | null,
): string {
  const tx = paymentPayload.payload.transaction;
  const hash = createHash('sha256');

  if (typeof tx === 'string' && tx.trim().length > 0) {
    // Bind directly to canonical raw transaction bytes (independent of base64/url
    // encoding variants and untrusted client-supplied wrapper fields like payer).
    const canonicalBytes = decodeCanonicalBase64Bytes(tx);
    hash.update('hedera-exact-tx|');
    if (canonicalBytes) {
      hash.update(canonicalBytes);
    } else {
      hash.update(tx.replace(/\s+/g, ''));
    }
  } else {
    hash.update(`x402-payload|${canonicalizeJson(paymentPayload.payload)}`);
  }

  return `pay_${hash.digest('hex')}`;
}

export function encodePaymentResponseHeader(data: {
  success: boolean;
  transaction: string;
  network: HederaCaip2Network;
  payer: string;
  paymentId: string;
  snapshotId: string;
}): string {
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64');
}

export function isExternalPayerAccount(
  payer: string,
  opts: { traderAccountId: string | null; testBuyerAccountId: string | null },
): boolean {
  const normalized = payer.trim().toLowerCase();
  if (!normalized || normalized === 'unknown') {
    return false;
  }
  if (
    opts.traderAccountId &&
    normalized === opts.traderAccountId.trim().toLowerCase()
  ) {
    return false;
  }
  if (
    opts.testBuyerAccountId &&
    normalized === opts.testBuyerAccountId.trim().toLowerCase()
  ) {
    return false;
  }
  return true;
}

export async function verifyAndSettlePayment(opts: {
  paymentHeader: string;
  requirements: X402PaymentRequirements;
  facilitator: X402FacilitatorClient;
  store: IAssayStore;
  snapshotId: string;
  snapshotDigest?: string;
  traderAccountId: string | null;
  testBuyerAccountId: string | null;
  nowSec?: number;
}): Promise<VerifyAndSettleResult> {
  const {
    paymentHeader,
    requirements,
    facilitator,
    store,
    snapshotId,
    snapshotDigest,
    traderAccountId,
    testBuyerAccountId,
  } = opts;

  if (!isValidHederaAccountId(requirements.payTo)) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'FACILITATOR_ERROR',
      reason: `Server payTo is not a valid 0.0.x Hedera account ID: "${requirements.payTo}"`,
    };
  }

  const paymentPayload = decodePaymentSignatureHeader(paymentHeader);
  if (!paymentPayload) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'MALFORMED_PAYMENT_HEADER',
      reason: 'Could not decode base64/JSON PAYMENT-SIGNATURE header',
    };
  }

  if (paymentPayload.accepted) {
    const acc = paymentPayload.accepted;
    if (acc.scheme !== undefined) {
      if (typeof acc.scheme !== 'string') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MALFORMED_PAYMENT_HEADER',
          reason: 'Invalid accepted scheme type',
        };
      }
      if (acc.scheme !== requirements.scheme) {
        return {
          ok: false,
          httpStatus: 402,
          code: 'REQUIREMENTS_MISMATCH',
          reason: `Accepted scheme "${acc.scheme}" does not match required "${requirements.scheme}"`,
        };
      }
    }
    if (acc.payTo !== undefined) {
      if (typeof acc.payTo !== 'string') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MALFORMED_PAYMENT_HEADER',
          reason: 'Invalid accepted payTo type',
        };
      }
      if (acc.payTo.trim() !== requirements.payTo.trim()) {
        return {
          ok: false,
          httpStatus: 402,
          code: 'REQUIREMENTS_MISMATCH',
          reason: `Accepted payTo "${acc.payTo}" does not match required "${requirements.payTo}"`,
        };
      }
    }
    if (acc.network !== undefined) {
      if (typeof acc.network !== 'string') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MALFORMED_PAYMENT_HEADER',
          reason: 'Invalid accepted network type',
        };
      }
      if (acc.network !== requirements.network) {
        return {
          ok: false,
          httpStatus: 402,
          code: 'REQUIREMENTS_MISMATCH',
          reason: `Accepted network "${acc.network}" does not match required "${requirements.network}"`,
        };
      }
    }
    if (acc.asset !== undefined) {
      if (typeof acc.asset !== 'string') {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MALFORMED_PAYMENT_HEADER',
          reason: 'Invalid accepted asset type',
        };
      }
      if (acc.asset !== requirements.asset) {
        return {
          ok: false,
          httpStatus: 402,
          code: 'REQUIREMENTS_MISMATCH',
          reason: `Accepted asset "${acc.asset}" does not match required "${requirements.asset}"`,
        };
      }
    }
    if (acc.amount !== undefined) {
      if (typeof acc.amount !== 'string' || !/^\d+$/.test(acc.amount)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MALFORMED_PAYMENT_HEADER',
          reason: `Invalid accepted amount "${String(acc.amount)}"`,
        };
      }
      if (BigInt(acc.amount) < BigInt(requirements.amount)) {
        return {
          ok: false,
          httpStatus: 402,
          code: 'REQUIREMENTS_MISMATCH',
          reason: `Accepted amount ${acc.amount} is below required ${requirements.amount}`,
        };
      }
    }
  }

  // 1. Derive canonical paymentId and fast-reject known replays before calling facilitator
  const paymentId = deriveDeterministicPaymentId(paymentPayload);
  if (store.hasUsedPayment(paymentId)) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'PAYMENT_REPLAY',
      paymentId,
      reason: 'Payment has already been redeemed',
    };
  }

  // 2. Verify payment with facilitator (read-only)
  let verifyRes: X402VerifyResponse;
  try {
    verifyRes = await facilitator.verify(paymentPayload, requirements);
  } catch (error) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'FACILITATOR_ERROR',
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  if (!verifyRes.isValid) {
    return {
      ok: false,
      httpStatus: 402,
      code: 'PAYMENT_INVALID',
      reason: verifyRes.invalidReason ?? 'Facilitator rejected payment payload',
    };
  }

  const usedAt = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const preliminaryPayer =
    [verifyRes.payer, paymentPayload.payer].find(
      (candidate): candidate is string => typeof candidate === 'string' && candidate.trim() !== '',
    )?.trim() ?? 'unknown';
  const preliminaryExternal = isExternalPayerAccount(preliminaryPayer, {
    traderAccountId,
    testBuyerAccountId,
  });

  // 3. Atomically reserve paymentId as 'settling' BEFORE calling facilitator.settle()
  //    to prevent concurrent double-settlement races.
  const reservation = store.reservePayment({
    paymentId,
    payer: preliminaryPayer,
    amountRaw: requirements.amount,
    asset: requirements.asset,
    snapshotId,
    isExternalPayer: preliminaryExternal,
    usedAt,
  });
  if (reservation !== 'reserved') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'PAYMENT_REPLAY',
      paymentId,
      reason:
        reservation === 'settling'
          ? 'Payment settlement is already in progress'
          : 'Payment has already been redeemed',
    };
  }

  // 4. Settle with primary facilitator (no cross-facilitator failover)
  let settleRes: X402SettleResponse;
  try {
    settleRes = await facilitator.settle(paymentPayload, requirements);
  } catch (error) {
    // Keep 'settling' reservation on network timeout/error because settlement may have landed on-chain.
    return {
      ok: false,
      httpStatus: 502,
      code: 'FACILITATOR_ERROR',
      paymentId,
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  if (!settleRes.success) {
    store.releasePaymentReservation(paymentId);
    return {
      ok: false,
      httpStatus: 402,
      code: 'SETTLEMENT_FAILED',
      reason: settleRes.errorReason ?? 'Facilitator settlement failed',
    };
  }

  if (settleRes.network && settleRes.network !== requirements.network) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'FACILITATOR_ERROR',
      paymentId,
      reason: `Facilitator settled on unexpected network "${settleRes.network}" (expected "${requirements.network}")`,
    };
  }

  const txHash = settleRes.transaction?.trim() ?? '';
  if (!txHash) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'FACILITATOR_ERROR',
      paymentId,
      reason: 'Facilitator returned success without a transaction identifier',
    };
  }

  const payer =
    [settleRes.payer, verifyRes.payer, paymentPayload.payer].find(
      (candidate): candidate is string => typeof candidate === 'string' && candidate.trim() !== '',
    )?.trim() ?? 'unknown';
  const isExternalPayer = isExternalPayerAccount(payer, {
    traderAccountId,
    testBuyerAccountId,
  });
  const amountUsd = Math.round((Number(requirements.amount) / 1_000_000) * 1_000_000) / 1_000_000;

  // 5. Atomically finalize payment 'settled' AND enqueue HCS 'rev' in ONE SQLite transaction
  //    BEFORE delivering the signed snapshot.
  const { finalized } = store.finalizePaymentAndEnqueueRev(
    {
      paymentId,
      payer,
      amountRaw: requirements.amount,
      asset: requirements.asset,
      txHash,
      snapshotId,
      isExternalPayer,
      usedAt,
    },
    {
      ts: usedAt,
      payer,
      amountRaw: requirements.amount,
      amountUsd,
      asset: requirements.asset,
      txHash,
      snapshotId,
      ...(snapshotDigest ? { digest: snapshotDigest } : {}),
      isExternalPayer,
    },
  );

  if (!finalized) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'PAYMENT_REPLAY',
      paymentId,
      reason: 'Payment replay detected during atomic commit',
    };
  }

  const paymentResponseHeader = encodePaymentResponseHeader({
    success: true,
    transaction: txHash,
    network: requirements.network,
    payer,
    paymentId,
    snapshotId,
  });

  return {
    ok: true,
    paymentId,
    payer,
    txHash,
    amountRaw: requirements.amount,
    amountUsd,
    asset: requirements.asset,
    network: requirements.network,
    isExternalPayer,
    paymentResponseHeader,
  };
}
