import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AccountId, TopicId } from '@hiero-ledger/sdk';
import {
  hashScanTopicUrl,
  hashScanTxUrl,
  isValidHederaAccountId,
} from '../src/config.js';
import { createAssayStore } from '../src/db/index.js';
import {
  HCS_MAX_MESSAGE_BYTES,
  createHederaHcsPublisher,
  drainHcsOutbox,
  fitHcsMessageToLimit,
  type DrainHcsOutboxResult,
  type HcsPublisher,
} from '../src/hcs/index.js';
import type { HederaNetwork, IAssayStore } from '../src/types.js';
import {
  buyExternalX402Input,
  createHederaX402Fetch,
  getUsdcAssetId,
  type BoughtExternalInput,
} from '../src/x402/index.js';

export const HARD_MAX_BUY_USD = 0.05;
export const DEFAULT_BUYER_ACCOUNT_ID = '0.0.10976821';
export const DEFAULT_HCS_TOPIC_ID = '0.0.10976874';
export const DEFAULT_SQLITE_PATH = './data/assay.sqlite';

export interface BuyExternalCliOptions {
  url: string;
  payeeLabel: string;
  network: HederaNetwork;
  maxUsd: number;
  allowHigherCap: boolean;
  accountId: string;
  topicId: string;
  sqlitePath: string;
  dryRun: boolean;
  help: boolean;
}

export interface ExecuteExternalBuyDeps {
  url: string;
  payeeLabel: string;
  network?: HederaNetwork;
  maxUsd?: number;
  allowHigherCap?: boolean;
  accountId?: string;
  topicId?: string;
  sqlitePath?: string;
  dryRun?: boolean;
  nowSec?: number;
  privateKey?: string;
  baseFetch?: typeof fetch;
  fetchWithPayment?: typeof fetch;
  store?: IAssayStore;
  publisher?: HcsPublisher | null;
  env?: Record<string, string | undefined>;
}

export interface ExternalBuyDryRunResult {
  dryRun: true;
  url: string;
  payeeLabel: string;
  network: HederaNetwork;
  accountId: string;
  topicId: string;
  sqlitePath: string;
  maxUsd: number;
  maxAmountUsdcRaw: string;
  asset: string;
  plannedCostPayload: {
    ts: number;
    payee: string;
    sourceUrl: string;
    amountUsd: number;
    asset: string;
    txHash: string;
  };
  plannedHcsMessage: Record<string, unknown>;
  plannedHcsBytes: number;
  hashScanTopicUrl: string;
}

export interface ExternalBuyLiveResult {
  dryRun: false;
  url: string;
  payeeLabel: string;
  network: HederaNetwork;
  accountId: string;
  topicId: string;
  maxUsd: number;
  maxAmountUsdcRaw: string;
  bought: BoughtExternalInput;
  drainResult: DrainHcsOutboxResult | null;
  hashScanTopicUrl: string;
  paymentHashScanUrl: string | null;
}

export type ExecuteExternalBuyResult = ExternalBuyDryRunResult | ExternalBuyLiveResult;

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

function validateExternalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Missing required --url <https://...>');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid external URL: "${rawUrl}"`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('External x402 URL must not contain embedded credentials');
  }
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))
  ) {
    throw new Error(
      `External x402 URL must use https:// (got "${parsed.protocol}")`,
    );
  }
  return trimmed;
}

function validateHederaId(rawId: string, kind: 'accountId' | 'topicId'): string {
  const trimmed = rawId.trim();
  if (!isValidHederaAccountId(trimmed)) {
    throw new Error(
      `Invalid Hedera ${kind} "${rawId}": expected 0.0.<id> format`,
    );
  }
  if (kind === 'accountId') {
    AccountId.fromString(trimmed);
  } else {
    TopicId.fromString(trimmed);
  }
  return trimmed;
}

function validateSpendCap(maxUsd: number, allowHigherCap: boolean): bigint {
  if (!Number.isFinite(maxUsd) || maxUsd <= 0) {
    throw new Error(`--max-usd must be a positive finite number, got ${maxUsd}`);
  }
  if (!allowHigherCap && maxUsd > HARD_MAX_BUY_USD) {
    throw new Error(
      `--max-usd ${maxUsd} exceeds hard spend cap of $${HARD_MAX_BUY_USD.toFixed(2)} USDC (pass --allow-higher-cap to override intentionally)`,
    );
  }
  const maxAmountUsdcRaw = BigInt(Math.round(maxUsd * 1_000_000));
  if (maxAmountUsdcRaw <= 0n) {
    throw new Error(`--max-usd ${maxUsd} converts to 0 raw USDC units`);
  }
  return maxAmountUsdcRaw;
}

/** Parses and validates CLI flags for `scripts/buy-external-x402.ts`. */
export function parseBuyExternalCliArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): BuyExternalCliOptions {
  let url = '';
  let payeeLabel = '';
  let network: HederaNetwork = env.HEDERA_NETWORK === 'testnet' ? 'testnet' : 'mainnet';
  let maxUsd = HARD_MAX_BUY_USD;
  let allowHigherCap = false;
  let accountId = env.TRADER_ACCOUNT_ID?.trim() || DEFAULT_BUYER_ACCOUNT_ID;
  let topicId = env.HCS_TOPIC_ID?.trim() || DEFAULT_HCS_TOPIC_ID;
  let sqlitePath = env.SQLITE_PATH?.trim() || DEFAULT_SQLITE_PATH;
  let dryRun = false;
  let help = false;

  const readFlagValue = (index: number, flag: string, inlineVal?: string): [string, number] => {
    if (inlineVal !== undefined) {
      if (inlineVal === '') throw new Error(`Missing value for ${flag}`);
      return [inlineVal, index];
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return [next, index + 1];
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === undefined) continue;
    if (raw === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (raw === '--allow-higher-cap') {
      allowHigherCap = true;
      continue;
    }
    if (raw === '--help' || raw === '-h') {
      help = true;
      continue;
    }

    const eqIdx = raw.indexOf('=');
    const flag = eqIdx >= 0 ? raw.slice(0, eqIdx) : raw;
    const inlineVal = eqIdx >= 0 ? raw.slice(eqIdx + 1) : undefined;

    if (flag === '--url') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      url = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--payee') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      payeeLabel = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--network') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      const norm = val.trim().toLowerCase();
      if (norm !== 'mainnet' && norm !== 'testnet') {
        throw new Error(`Invalid --network "${val}": expected mainnet or testnet`);
      }
      network = norm;
      i = nextIdx;
      continue;
    }
    if (flag === '--max-usd') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      const parsed = Number(val);
      if (!Number.isFinite(parsed)) {
        throw new Error(`Invalid --max-usd value: "${val}"`);
      }
      maxUsd = parsed;
      i = nextIdx;
      continue;
    }
    if (flag === '--account-id') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      accountId = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--topic-id') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      topicId = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--sqlite-path') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      sqlitePath = val;
      i = nextIdx;
      continue;
    }

    throw new Error(`Unknown argument: ${raw}`);
  }

  if (help) {
    return {
      url,
      payeeLabel,
      network,
      maxUsd,
      allowHigherCap,
      accountId,
      topicId,
      sqlitePath,
      dryRun,
      help: true,
    };
  }

  const validUrl = validateExternalUrl(url);
  const validPayee = payeeLabel.trim();
  if (!validPayee) {
    throw new Error('Missing required --payee <label>');
  }
  const validAccountId = validateHederaId(accountId, 'accountId');
  const validTopicId = validateHederaId(topicId, 'topicId');
  validateSpendCap(maxUsd, allowHigherCap);
  const validSqlitePath = sqlitePath.trim();
  if (!validSqlitePath) {
    throw new Error('--sqlite-path must be non-empty');
  }

  return {
    url: validUrl,
    payeeLabel: validPayee,
    network,
    maxUsd,
    allowHigherCap,
    accountId: validAccountId,
    topicId: validTopicId,
    sqlitePath: validSqlitePath,
    dryRun,
    help: false,
  };
}

/**
 * Executes (or dry-runs) a spend-capped external x402 purchase, recording the cost row
 * in SQLite and draining it to the Hedera Consensus Service topic.
 */
export async function executeExternalBuy(
  deps: ExecuteExternalBuyDeps,
): Promise<ExecuteExternalBuyResult> {
  const network: HederaNetwork = deps.network ?? 'mainnet';
  const url = validateExternalUrl(deps.url);
  const payeeLabel = deps.payeeLabel.trim();
  if (!payeeLabel) {
    throw new Error('payeeLabel must be non-empty');
  }
  const accountId = validateHederaId(
    deps.accountId ?? DEFAULT_BUYER_ACCOUNT_ID,
    'accountId',
  );
  const topicId = validateHederaId(deps.topicId ?? DEFAULT_HCS_TOPIC_ID, 'topicId');
  const maxUsd = deps.maxUsd ?? HARD_MAX_BUY_USD;
  const allowHigherCap = deps.allowHigherCap ?? false;
  const maxAmountUsdcRaw = validateSpendCap(maxUsd, allowHigherCap);
  const sqlitePath = (deps.sqlitePath ?? DEFAULT_SQLITE_PATH).trim() || DEFAULT_SQLITE_PATH;
  const asset = getUsdcAssetId(network);

  if (deps.dryRun) {
    const ts = deps.nowSec ?? Math.floor(Date.now() / 1000);
    const plannedCostPayload = {
      ts,
      payee: payeeLabel,
      sourceUrl: url,
      amountUsd: maxUsd,
      asset,
      txHash: '<settled-x402-tx-hash>',
    };
    const fittedJson = fitHcsMessageToLimit(
      'cost',
      JSON.stringify(plannedCostPayload),
      HCS_MAX_MESSAGE_BYTES,
      1,
    );
    const plannedHcsMessage = JSON.parse(fittedJson) as Record<string, unknown>;

    return {
      dryRun: true,
      url,
      payeeLabel,
      network,
      accountId,
      topicId,
      sqlitePath,
      maxUsd,
      maxAmountUsdcRaw: maxAmountUsdcRaw.toString(),
      asset,
      plannedCostPayload,
      plannedHcsMessage,
      plannedHcsBytes: Buffer.byteLength(fittedJson, 'utf8'),
      hashScanTopicUrl: hashScanTopicUrl(network, topicId),
    };
  }

  const env = deps.env ?? process.env;
  const resolvedPrivateKey =
    deps.privateKey?.trim() ||
    env.TRADER_PRIVATE_KEY?.trim() ||
    env.TEST_BUYER_PRIVATE_KEY?.trim() ||
    '';

  let fetchWithPayment = deps.fetchWithPayment;
  if (!fetchWithPayment) {
    if (!resolvedPrivateKey) {
      throw new Error(
        'Missing TRADER_PRIVATE_KEY or TEST_BUYER_PRIVATE_KEY for live x402 purchase (pass --dry-run to validate offline)',
      );
    }
    fetchWithPayment = createHederaX402Fetch({
      accountId,
      privateKey: resolvedPrivateKey,
      network,
      maxAmountUsdcRaw,
      baseFetch: deps.baseFetch,
    });
  }

  let ownsPublisher = false;
  let publisher: HcsPublisher | null =
    deps.publisher !== undefined ? deps.publisher : null;

  if (deps.publisher === undefined) {
    if (!resolvedPrivateKey) {
      throw new Error(
        'Missing TRADER_PRIVATE_KEY or TEST_BUYER_PRIVATE_KEY to publish cost record to HCS',
      );
    }
    publisher = createHederaHcsPublisher({
      network,
      accountId,
      privateKey: resolvedPrivateKey,
    });
    ownsPublisher = true;
  }

  const ownsStore = !deps.store;
  const store = deps.store ?? createAssayStore(sqlitePath);

  try {
    const bought = await buyExternalX402Input({
      url,
      fetchWithPayment,
      store,
      payeeLabel,
      network,
    });

    const drainResult = publisher
      ? await drainHcsOutbox({
          store,
          topicId,
          publisher,
          nowSec: deps.nowSec,
        })
      : null;

    return {
      dryRun: false,
      url,
      payeeLabel,
      network,
      accountId,
      topicId,
      maxUsd,
      maxAmountUsdcRaw: maxAmountUsdcRaw.toString(),
      bought,
      drainResult,
      hashScanTopicUrl: hashScanTopicUrl(network, topicId),
      paymentHashScanUrl: bought.paymentTxHash
        ? hashScanTxUrl(network, bought.paymentTxHash)
        : null,
    };
  } finally {
    if (ownsPublisher) {
      publisher?.close?.();
    }
    if (ownsStore) {
      store.close();
    }
  }
}

function printUsage(): void {
  console.log(`Usage: tsx scripts/buy-external-x402.ts --url <https://...> --payee <label> [options]

Options:
  --url <https://...>     External x402-gated resource URL (required)
  --payee <label>         Counterparty label for HCS cost accounting (required)
  --network <net>         mainnet | testnet (default: mainnet)
  --max-usd <amount>      Max USDC spend cap in USD (default & hard cap: ${HARD_MAX_BUY_USD})
  --allow-higher-cap      Explicitly allow --max-usd above $${HARD_MAX_BUY_USD.toFixed(2)}
  --account-id <0.0.x>    Buyer Hedera account ID (default: ${DEFAULT_BUYER_ACCOUNT_ID})
  --topic-id <0.0.x>      HCS topic ID for cost logging (default: ${DEFAULT_HCS_TOPIC_ID})
  --sqlite-path <path>    SQLite database path (default: ${DEFAULT_SQLITE_PATH})
  --dry-run               Validate inputs and print planned HCS cost payload offline
  -h, --help              Show help`);
}

function isCliEntrypoint(metaUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return pathToFileURL(resolve(arg)).href === metaUrl;
  }
}

async function main(): Promise<void> {
  const opts = parseBuyExternalCliArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const result = await executeExternalBuy({
    url: opts.url,
    payeeLabel: opts.payeeLabel,
    network: opts.network,
    maxUsd: opts.maxUsd,
    allowHigherCap: opts.allowHigherCap,
    accountId: opts.accountId,
    topicId: opts.topicId,
    sqlitePath: opts.sqlitePath,
    dryRun: opts.dryRun,
  });

  if (result.dryRun) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(
    JSON.stringify(
      {
        dryRun: false,
        url: result.url,
        payeeLabel: result.payeeLabel,
        network: result.network,
        accountId: result.accountId,
        topicId: result.topicId,
        amountUsd: result.bought.amountUsd,
        paymentTxHash: result.bought.paymentTxHash,
        paymentHashScanUrl: result.paymentHashScanUrl,
        hcsOutboxId: result.bought.hcsOutboxId,
        drainResult: result.drainResult,
        hashScanTopicUrl: result.hashScanTopicUrl,
        untrustedBodyBytes: Buffer.byteLength(result.bought.untrustedBody, 'utf8'),
      },
      null,
      2,
    ),
  );
}

if (isCliEntrypoint(import.meta.url)) {
  main().catch((err) => {
    console.error(
      'External x402 purchase failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
