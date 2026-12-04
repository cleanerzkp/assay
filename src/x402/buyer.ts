import { x402Client } from '@x402/core/client';
import { wrapFetchWithPayment } from '@x402/fetch';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { isValidHederaAccountId } from '../config.js';
import { parseHederaPrivateKey } from '../hcs/outbox.js';
import type { HederaNetwork, IAssayStore } from '../types.js';
import { getHederaCaip2Network, getUsdcAssetId } from './payment.js';

export interface HederaX402FetchOptions {
  accountId: string;
  privateKey: string;
  network: HederaNetwork;
  baseFetch?: typeof fetch;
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
  if (typeof obj.amountUsd === 'number' && Number.isFinite(obj.amountUsd)) {
    amountUsd = obj.amountUsd;
  } else if (typeof obj.amount === 'string') {
    const num = Number(obj.amount);
    if (Number.isFinite(num) && num > 0) {
      amountUsd = num / 1_000_000;
    }
  }

  return { txHash, amountUsd, asset };
}

export function createHederaX402Fetch(opts: HederaX402FetchOptions): typeof fetch {
  if (!isValidHederaAccountId(opts.accountId)) {
    throw new Error(
      `Buyer accountId must be a valid Hedera 0.0.x account ID: got "${opts.accountId}"`,
    );
  }
  const privateKey = parseHederaPrivateKey(opts.privateKey);
  const caip2Network = getHederaCaip2Network(opts.network);
  const signer = createClientHederaSigner(opts.accountId.trim(), privateKey, {
    network: caip2Network,
  });
  const client = new x402Client().register('hedera:*', new ExactHederaScheme(signer));
  return wrapFetchWithPayment(opts.baseFetch ?? fetch, client);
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

  const response = await fetchWithPayment(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json, text/plain',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(
      `External x402 purchase from ${url} failed with HTTP ${response.status}`,
    );
  }

  const rawBody = await response.text();
  const untrustedBody =
    Buffer.byteLength(rawBody, 'utf8') > maxBodyBytes
      ? Buffer.from(rawBody, 'utf8').subarray(0, maxBodyBytes).toString('utf8')
      : rawBody;

  const paymentHeader =
    response.headers.get('PAYMENT-RESPONSE') ??
    response.headers.get('X-PAYMENT-RESPONSE');
  const receipt = decodePaymentResponseHeader(paymentHeader);

  const fetchedAt = Math.floor(Date.now() / 1000);
  const amountUsd =
    amountUsdOverride !== undefined
      ? amountUsdOverride
      : receipt.amountUsd !== null
        ? receipt.amountUsd
        : paymentHeader
          ? 0.01
          : 0;
  const asset = opts.asset ?? receipt.asset ?? getUsdcAssetId(network);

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
