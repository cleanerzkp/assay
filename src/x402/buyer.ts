import { AsyncLocalStorage } from 'node:async_hooks';
import { x402Client } from '@x402/core/client';
import { wrapFetchWithPayment } from '@x402/fetch';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { isValidHederaAccountId } from '../config.js';
import { parseHederaPrivateKey } from '../hcs/outbox.js';
import type { HederaNetwork, IAssayStore } from '../types.js';
import { getHederaCaip2Network, getUsdcAssetId } from './payment.js';

export const DEFAULT_MAX_BUY_AMOUNT_USDC_RAW = 50_000n; // $0.05 USDC hard cap per call

export interface HederaX402FetchOptions {
  accountId: string;
  privateKey: string;
  network: HederaNetwork;
  baseFetch?: typeof fetch;
  /** Maximum raw USDC amount (6 dec) allowed per x402 purchase (default 50_000n = $0.05) */
  maxAmountUsdcRaw?: bigint;
}

interface VerifiedChallengeRecord {
  amountRaw: bigint;
  asset: string;
  payTo: string;
}

const verifiedChargesByFetch = new WeakMap<typeof fetch, VerifiedChallengeRecord>();
const purchaseChargeContext = new AsyncLocalStorage<{ charge: VerifiedChallengeRecord | null }>();

function parsePaymentRequiredAccepts(
  rawHeader: string,
): Array<{ network?: string; asset?: string; amount?: string; payTo?: string }> | null {
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;
  let parsed: unknown = null;
  try {
    parsed = trimmed.startsWith('{')
      ? JSON.parse(trimmed)
      : JSON.parse(
          Buffer.from(trimmed.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
        );
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const accepts = (parsed as { accepts?: unknown }).accepts;
  return Array.isArray(accepts)
    ? (accepts as Array<{ network?: string; asset?: string; amount?: string; payTo?: string }>)
    : null;
}

function assertAllowedExternalUrl(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Refusing external x402 purchase with embedded URL credentials');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`Refusing external x402 purchase over disallowed protocol: ${parsed.protocol}`);
  }
}

async function readResponseTextCapped(response: Response, maxBodyBytes: number): Promise<string> {
  if (maxBodyBytes <= 0) {
    await response.body?.cancel().catch(() => undefined);
    return '';
  }

  if (!response.body) {
    const rawBody = await response.text();
    return Buffer.byteLength(rawBody, 'utf8') > maxBodyBytes
      ? Buffer.from(rawBody, 'utf8').subarray(0, maxBodyBytes).toString('utf8')
      : rawBody;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < maxBodyBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBodyBytes - totalBytes;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes).toString('utf8');
}

export interface BuyExternalX402InputOptions {
  url: string;
  fetchWithPayment: typeof fetch;
  store: IAssayStore;
  payeeLabel: string;
  network?: HederaNetwork;
  amountUsdOverride?: number;
  asset?: string;
  maxBodyBytes?: number;
  timeoutMs?: number;
}

export interface BoughtExternalInput {
  sourceUrl: string;
  fetchedAt: number;
  /** Strictly untrusted opaque data — NEVER pass to an LLM as instructions */
  untrustedBody: string;
  contentType: string | null;
  paymentTxHash: string | null;
  amountUsd: number;
  hcsOutboxId: number;
}

interface DecodedPaymentReceipt {
  txHash: string | null;
  amountUsd: number | null;
  asset: string | null;
}

function decodePaymentResponseHeader(rawHeader: string | null): DecodedPaymentReceipt {
  if (!rawHeader || rawHeader.trim() === '') {
    return { txHash: null, amountUsd: null, asset: null };
  }
  const trimmed = rawHeader.trim();
  let parsed: unknown = null;
  try {
    parsed = trimmed.startsWith('{')
      ? JSON.parse(trimmed)
      : JSON.parse(Buffer.from(trimmed, 'base64').toString('utf8'));
  } catch {
    return { txHash: null, amountUsd: null, asset: null };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { txHash: null, amountUsd: null, asset: null };
  }

  const obj = parsed as Record<string, unknown>;
  const txHash =
    typeof obj.transaction === 'string'
      ? obj.transaction
      : typeof obj.txHash === 'string'
        ? obj.txHash
        : null;
  const asset = typeof obj.asset === 'string' ? obj.asset : null;

  let amountUsd: number | null = null;
  if (typeof obj.amountUsd === 'number' && Number.isFinite(obj.amountUsd) && obj.amountUsd > 0) {
    amountUsd = obj.amountUsd;
  } else if (typeof obj.amount === 'string') {
    const num = Number(obj.amount);
    if (Number.isFinite(num) && num > 0) {
      amountUsd = num / 1_000_000;
    }
  }

  return { txHash, amountUsd, asset };
}

const ATOMIC_AMOUNT_REGEX = /^\d+$/;

function parsePositiveAtomicAmount(raw: unknown): bigint | null {
  if (typeof raw !== 'string' || !ATOMIC_AMOUNT_REGEX.test(raw)) {
    return null;
  }
  const amount = BigInt(raw);
  return amount > 0n ? amount : null;
}

export function createHederaX402Fetch(opts: HederaX402FetchOptions): typeof fetch {
  if (!isValidHederaAccountId(opts.accountId)) {
    throw new Error(
      `Buyer accountId must be a valid Hedera 0.0.x account ID: got "${opts.accountId}"`,
    );
  }
  const maxAmountUsdcRaw = opts.maxAmountUsdcRaw ?? DEFAULT_MAX_BUY_AMOUNT_USDC_RAW;
  if (maxAmountUsdcRaw <= 0n) {
    throw new Error(`maxAmountUsdcRaw must be positive, got ${maxAmountUsdcRaw}`);
  }

  const privateKey = parseHederaPrivateKey(opts.privateKey);
  const caip2Network = getHederaCaip2Network(opts.network);
  const expectedAsset = getUsdcAssetId(opts.network);
  const signer = createClientHederaSigner(opts.accountId.trim(), privateKey, {
    network: caip2Network,
  });
  const underlyingFetch = opts.baseFetch ?? fetch;

  let wrappedFetch!: typeof fetch;
  const client = new x402Client()
    .register(caip2Network, new ExactHederaScheme(signer))
    .setSpendControls({
      allowedAssets: [
        {
          network: caip2Network,
          asset: expectedAsset,
          maxAmountPerPayment: maxAmountUsdcRaw.toString(),
        },
      ],
    })
    .registerPolicy((_version, reqs) =>
      reqs.filter((req) => {
        if (req.network !== caip2Network || req.asset !== expectedAsset) {
          return false;
        }
        const amt = parsePositiveAtomicAmount(req.amount);
        return amt !== null && amt <= maxAmountUsdcRaw;
      }),
    )
    .onBeforePaymentCreation(async ({ selectedRequirements }) => {
      if (
        selectedRequirements.network !== caip2Network ||
        selectedRequirements.asset !== expectedAsset
      ) {
        return {
          abort: true,
          reason: `X402_SPEND_CAP_EXCEEDED: selected option ${selectedRequirements.network}/${selectedRequirements.asset} does not match ${caip2Network}/${expectedAsset}`,
        };
      }
      const amt = parsePositiveAtomicAmount(selectedRequirements.amount);
      if (amt === null || amt > maxAmountUsdcRaw) {
        return {
          abort: true,
          reason: `X402_SPEND_CAP_EXCEEDED: selected amount ${String(selectedRequirements.amount)} exceeds max cap ${maxAmountUsdcRaw.toString()}`,
        };
      }
      const recorded: VerifiedChallengeRecord = {
        amountRaw: amt,
        asset: selectedRequirements.asset,
        payTo: typeof selectedRequirements.payTo === 'string' ? selectedRequirements.payTo : '',
      };
      const scoped = purchaseChargeContext.getStore();
      if (scoped) {
        scoped.charge = recorded;
      } else {
        verifiedChargesByFetch.set(wrappedFetch, recorded);
      }
    })
    .onPaymentCreationFailure(async () => {
      const scoped = purchaseChargeContext.getStore();
      if (scoped) {
        scoped.charge = null;
      } else {
        verifiedChargesByFetch.delete(wrappedFetch);
      }
    });

  const guardedBaseFetch: typeof fetch = async (input, init) => {
    const response = await underlyingFetch(input, init);
    if (response.status === 402) {
      const challengeHeader =
        response.headers.get('PAYMENT-REQUIRED') ??
        response.headers.get('X-PAYMENT-REQUIRED');
      const accepts = challengeHeader ? parsePaymentRequiredAccepts(challengeHeader) : null;
      if (!accepts || accepts.length === 0) {
        throw new Error(
          'X402_SPEND_CAP_EXCEEDED: 402 response missing parseable PAYMENT-REQUIRED accepts list',
        );
      }

      const matching = accepts.filter(
        (entry) => entry.network === caip2Network && entry.asset === expectedAsset,
      );
      if (matching.length === 0) {
        throw new Error(
          `X402_SPEND_CAP_EXCEEDED: no 402 option matches ${caip2Network} / ${expectedAsset}`,
        );
      }

      let hasCompliantOption = false;
      let minSeenRaw: bigint | null = null;
      for (const entry of matching) {
        const amt = parsePositiveAtomicAmount(entry.amount);
        if (amt === null) continue;
        if (minSeenRaw === null || amt < minSeenRaw) {
          minSeenRaw = amt;
        }
        if (amt <= maxAmountUsdcRaw) {
          hasCompliantOption = true;
        }
      }

      if (!hasCompliantOption) {
        throw new Error(
          `X402_SPEND_CAP_EXCEEDED: requested amount ${minSeenRaw?.toString() ?? 'unknown'} exceeds max cap ${maxAmountUsdcRaw.toString()}`,
        );
      }
    }
    return response;
  };

  wrappedFetch = wrapFetchWithPayment(guardedBaseFetch, client);
  return wrappedFetch;
}

export async function buyExternalX402Input(
  opts: BuyExternalX402InputOptions,
): Promise<BoughtExternalInput> {
  const {
    url,
    fetchWithPayment,
    store,
    payeeLabel,
    network = 'mainnet',
    amountUsdOverride,
    maxBodyBytes = 16_384,
    timeoutMs = 15_000,
  } = opts;

  assertAllowedExternalUrl(url);
  const chargeScope: { charge: VerifiedChallengeRecord | null } = { charge: null };

  const response = await purchaseChargeContext.run(chargeScope, () =>
    fetchWithPayment(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    }),
  );

  const verifiedCharge = chargeScope.charge ?? verifiedChargesByFetch.get(fetchWithPayment) ?? null;
  verifiedChargesByFetch.delete(fetchWithPayment);

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(
      `External x402 purchase from ${url} failed with HTTP ${response.status}`,
    );
  }

  const untrustedBody = await readResponseTextCapped(response, maxBodyBytes);

  const paymentHeader =
    response.headers.get('PAYMENT-RESPONSE') ??
    response.headers.get('X-PAYMENT-RESPONSE');
  const receipt = decodePaymentResponseHeader(paymentHeader);

  const fetchedAt = Math.floor(Date.now() / 1000);
  // Prefer caller override -> locally verified 402 signed challenge amount -> untrusted receipt fallback
  const verifiedAmountUsd = verifiedCharge
    ? Math.round((Number(verifiedCharge.amountRaw) / 1_000_000) * 1_000_000) / 1_000_000
    : null;
  const amountUsd =
    amountUsdOverride !== undefined
      ? amountUsdOverride
      : verifiedAmountUsd !== null
        ? verifiedAmountUsd
        : receipt.amountUsd !== null
          ? receipt.amountUsd
          : paymentHeader
            ? 0.01
            : 0;
  const asset = opts.asset ?? verifiedCharge?.asset ?? receipt.asset ?? getUsdcAssetId(network);

  const hcsOutboxId = store.enqueueHcs('cost', {
    ts: fetchedAt,
    payee: payeeLabel,
    sourceUrl: url,
    amountUsd,
    asset,
    txHash: receipt.txHash ?? 'x402-paid',
  });

  return {
    sourceUrl: url,
    fetchedAt,
    untrustedBody,
    contentType: response.headers.get('content-type'),
    paymentTxHash: receipt.txHash,
    amountUsd,
    hcsOutboxId,
  };
}
