/**
 * External buyer quickstart CLI & 5-line copy-paste snippet for purchasing a fresh
 * signed HBAR price-integrity snapshot from Assay over Hedera x402.
 *
 * Dry-run (offline, zero network calls, zero secrets):
 *   ./node_modules/.bin/tsx scripts/buy-assay-snapshot.ts --dry-run
 *
 * Live purchase (requires funded Hedera buyer account env vars):
 *   BUYER_ACCOUNT_ID=0.0.<id> BUYER_PRIVATE_KEY=0x... \
 *     ./node_modules/.bin/tsx scripts/buy-assay-snapshot.ts
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Address } from 'viem';
import { EVM_ADDRESS_REGEX, isValidHederaAccountId } from '../src/config.js';
import {
  verifySnapshotSignature,
  type SignatureVerificationResult,
} from '../src/snapshot/signer.js';
import { assertValidSignedSnapshot } from '../src/snapshot/validate.js';
import type { HederaNetwork, SignedSnapshot } from '../src/types.js';
import {
  createHederaX402Fetch,
  DEFAULT_MAX_BUY_AMOUNT_USDC_RAW,
} from '../src/x402/buyer.js';

export const ASSAY_INTEGRITY_URL = 'https://assay.assayhbar.com/v1/integrity/HBAR';
export const ASSAY_EXPECTED_SIGNER: Address = '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';
export const ASSAY_SPEND_CAP_USD = '$0.05 USDC';

export const FIVE_LINE_BUYER_SNIPPET = [
  "const x402Fetch = createHederaX402Fetch({ accountId, privateKey, network: 'mainnet' });",
  "const res = await x402Fetch('https://assay.assayhbar.com/v1/integrity/HBAR');",
  'if (!res.ok) throw new Error(`Assay blocked: HTTP ${res.status}`);',
  'const snapshot = (await res.json()) as SignedSnapshot;',
  "if (!(await verifySnapshotSignature(snapshot, '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd', 295)).valid || snapshot.status !== 'ok') throw new Error(`Assay blocked: ${snapshot.status}`);",
].join('\n');

export interface BuyAssaySnapshotOptions {
  accountId: string;
  privateKey: string;
  network?: HederaNetwork;
  url?: string;
  expectedSigner?: Address;
  chainId?: number;
  maxAmountUsdcRaw?: bigint;
  baseFetch?: typeof fetch;
  timeoutMs?: number;
}

export interface BuyAssaySnapshotResult {
  snapshot: SignedSnapshot;
  verification: SignatureVerificationResult;
  paymentResponseHeader: string | null;
}

export interface BuyCliArgs {
  dryRun: boolean;
  json: boolean;
  url: string;
  network: HederaNetwork;
  expectedSigner: Address;
  maxAmountUsdcRaw: bigint;
}

function validateTargetUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid target URL: "${rawUrl}"`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Target URL must not contain embedded credentials');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`Target URL must use https:// (got "${parsed.protocol}")`);
  }
  return trimmed;
}

export function parseBuyCliArgs(argv: string[]): BuyCliArgs {
  let dryRun = false;
  let json = false;
  let url = ASSAY_INTEGRITY_URL;
  let network: HederaNetwork = 'mainnet';
  let expectedSigner: Address = ASSAY_EXPECTED_SIGNER;
  let maxAmountUsdcRaw = DEFAULT_MAX_BUY_AMOUNT_USDC_RAW;

  const nextValue = (index: number, flag: string): string => {
    const val = argv[index + 1];
    if (!val || val.startsWith('--')) {
      throw new Error(`Unknown or incomplete argument: ${flag}`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--url') {
      url = validateTargetUrl(nextValue(i, arg));
      i += 1;
    } else if (arg === '--network') {
      const rawNet = nextValue(i, arg);
      i += 1;
      if (rawNet !== 'mainnet' && rawNet !== 'testnet') {
        throw new Error(`Invalid --network "${rawNet}" (expected mainnet or testnet)`);
      }
      network = rawNet;
    } else if (arg === '--expected-signer') {
      const rawSigner = nextValue(i, arg);
      i += 1;
      if (!EVM_ADDRESS_REGEX.test(rawSigner)) {
        throw new Error(`Invalid --expected-signer EVM address: "${rawSigner}"`);
      }
      expectedSigner = rawSigner as Address;
    } else if (arg === '--max-usdc-raw') {
      const rawMax = nextValue(i, arg);
      i += 1;
      if (!/^\d+$/.test(rawMax)) {
        throw new Error(`Invalid --max-usdc-raw integer: "${rawMax}"`);
      }
      maxAmountUsdcRaw = BigInt(rawMax);
      if (maxAmountUsdcRaw <= 0n) {
        throw new Error(`--max-usdc-raw must be positive, got "${rawMax}"`);
      }
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return { dryRun, json, url: validateTargetUrl(url), network, expectedSigner, maxAmountUsdcRaw };
}

export function formatDryRunSummary(args: BuyCliArgs): string {
  const capUsd = (Number(args.maxAmountUsdcRaw) / 1_000_000).toFixed(2);
  if (args.json) {
    return JSON.stringify(
      {
        dryRun: true,
        targetUrl: args.url,
        network: `hedera:${args.network}`,
        expectedSigner: args.expectedSigner,
        priceUsd: '$0.01 USDC',
        spendCapUsd: `$${capUsd} USDC`,
        spendCapRaw: args.maxAmountUsdcRaw.toString(),
        snippet: FIVE_LINE_BUYER_SNIPPET,
      },
      null,
      2,
    );
  }

  return [
    'Assay x402 Snapshot Buyer (dry-run — zero network calls)',
    `Target URL:      ${args.url}`,
    `Expected Signer: ${args.expectedSigner}`,
    `Network:         hedera:${args.network} (chainId ${args.network === 'testnet' ? 296 : 295})`,
    `Spend Cap:       $${capUsd} USDC (${args.maxAmountUsdcRaw.toString()} raw 6-dec USDC; snapshot costs $0.01 USDC)`,
    '',
    '5-line quickstart snippet:',
    FIVE_LINE_BUYER_SNIPPET,
  ].join('\n');
}

export async function buyAssaySnapshot(
  opts: BuyAssaySnapshotOptions,
): Promise<BuyAssaySnapshotResult> {
  const network = opts.network ?? 'mainnet';
  const url = validateTargetUrl(opts.url ?? ASSAY_INTEGRITY_URL);
  const expectedSigner = opts.expectedSigner ?? ASSAY_EXPECTED_SIGNER;
  const chainId = opts.chainId ?? (network === 'testnet' ? 296 : 295);
  const timeoutMs = opts.timeoutMs ?? 15_000;

  if (!isValidHederaAccountId(opts.accountId)) {
    throw new Error(`BUYER_ACCOUNT_ID must be a valid 0.0.x account ID, got "${opts.accountId}"`);
  }

  const x402Fetch = createHederaX402Fetch({
    accountId: opts.accountId,
    privateKey: opts.privateKey,
    network,
    maxAmountUsdcRaw: opts.maxAmountUsdcRaw ?? DEFAULT_MAX_BUY_AMOUNT_USDC_RAW,
    baseFetch: opts.baseFetch,
  });

  const res = await x402Fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    throw new Error(`Assay x402 purchase failed with HTTP ${res.status} from ${url}`);
  }

  const snapshot = assertValidSignedSnapshot(await res.json(), '[buy-assay-snapshot]');
  const verification = await verifySnapshotSignature(snapshot, expectedSigner, chainId);
  if (!verification.valid) {
    throw new Error(
      `Assay snapshot failed EIP-712 verification: ${verification.errors.join('; ')}`,
    );
  }

  const paymentResponseHeader =
    res.headers.get('PAYMENT-RESPONSE') ?? res.headers.get('X-PAYMENT-RESPONSE');

  return {
    snapshot,
    verification,
    paymentResponseHeader,
  };
}

async function main(): Promise<void> {
  const args = parseBuyCliArgs(process.argv.slice(2));
  if (args.dryRun) {
    console.log(formatDryRunSummary(args));
    return;
  }

  const accountId = (process.env.BUYER_ACCOUNT_ID ?? process.env.HEDERA_ACCOUNT_ID ?? '').trim();
  const privateKey = (process.env.BUYER_PRIVATE_KEY ?? process.env.HEDERA_PRIVATE_KEY ?? '').trim();
  if (!accountId || !privateKey) {
    throw new Error(
      'Set BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY to execute a live x402 purchase, or pass --dry-run.',
    );
  }

  const result = await buyAssaySnapshot({
    accountId,
    privateKey,
    network: args.network,
    url: args.url,
    expectedSigner: args.expectedSigner,
    maxAmountUsdcRaw: args.maxAmountUsdcRaw,
  });

  console.log(
    JSON.stringify(
      {
        snapshotId: result.snapshot.id,
        status: result.snapshot.status,
        reason: result.snapshot.reason,
        oraclePriceUsdc: result.snapshot.oracle.priceUsdc,
        poolTwap: result.snapshot.pool.twap,
        gapOraclePoolBps: result.snapshot.gapBps.oraclePool,
        signer: result.verification.recoveredSigner,
        signatureValid: result.verification.valid,
        paymentSettled: result.paymentResponseHeader !== null,
      },
      null,
      2,
    ),
  );
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
