import { getAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  EVM_ADDRESS_REGEX,
  HEDERA_ADDRESSES,
  hashScanContractUrl,
  hashScanTopicUrl,
  hashScanTxUrl,
  isValidHederaAccountId,
} from '../config.js';
import {
  HCS_MAX_MESSAGE_BYTES,
  createHederaHcsPublisher,
  fitHcsMessageToLimit,
  parseHederaPrivateKey,
  type HcsPublisher,
} from '../hcs/index.js';
import {
  createMirrorNodeClient,
  formatFixed,
  parseDecimalToRaw,
} from '../snapshot/index.js';
import type {
  GuardExecutionResult,
  GuardTradeParams,
  HederaNetwork,
  IMirrorNodeClient,
} from '../types.js';
import {
  DEFAULT_GUARD_GAS,
  createHederaGuardSubmitter,
  dryRunGuardExecute,
  encodeGuardExecute,
  executeGuardTrade,
  type GuardSubmitFn,
} from './client.js';

export const DEFAULT_MAINNET_GUARD = '0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d' as Address;
export const DEFAULT_MAINNET_OPERATOR = '0xf27835b4e50c1e9bfddbb61e56e751eab81180a6' as Address;
export const DEFAULT_TRADER_ACCOUNT_ID = '0.0.10976821';
export const DEFAULT_HCS_TOPIC_ID = '0.0.10976874';
export const DEFAULT_SELL_WHBAR_AMOUNT = 25;
export const DEFAULT_BUY_HBAR_USDC_AMOUNT = 1.25;
export const HARD_MAX_SELL_WHBAR = 150;
export const HARD_MAX_BUY_USDC = 10;
export const DEFAULT_DEADLINE_LEAD_SEC = 90;

const MIN_GAS_LIMIT = 100_000;
const MAX_GAS_LIMIT = 15_000_000;
const MAX_REASON_CHARS = 160;
const HEX_KEY_REGEX = /^0x[0-9a-fA-F]{64}$/;

export interface ExecuteSwapCliOptions {
  execute: boolean;
  offline: boolean;
  sellHbar: boolean;
  amount: number;
  minOutQuoteRaw: bigint;
  guardAddress: Address | null;
  operatorEvm: Address | null;
  accountId: string;
  topicId: string;
  noHcs: boolean;
  network: HederaNetwork;
  gas: number;
  reason: string;
  help: boolean;
}

export interface OneShotGuardSwapDeps {
  execute?: boolean;
  offline?: boolean;
  sellHbar?: boolean;
  amount?: number;
  minOutQuoteRaw?: bigint;
  guardAddress?: Address | null;
  operatorEvm?: Address | null;
  accountId?: string;
  topicId?: string;
  noHcs?: boolean;
  network?: HederaNetwork;
  gas?: number;
  reason?: string;
  nowSec?: number;
  privateKey?: string | null;
  mirrorNodeBaseUrl?: string;
  mirror?: IMirrorNodeClient;
  submitTx?: GuardSubmitFn;
  hcsPublisher?: HcsPublisher | null;
  env?: Record<string, string | undefined>;
}

export interface OneShotGuardSwapResult {
  mode: 'dry-run' | 'execute';
  offline: boolean;
  network: HederaNetwork;
  guardAddress: Address;
  guardHashScanUrl: string;
  operatorEvm: Address;
  accountId: string | null;
  sellHbar: boolean;
  inputSymbol: 'WHBAR' | 'USDC';
  outputSymbol: 'USDC' | 'WHBAR';
  amountHuman: number;
  amountInRaw: string;
  minOutQuoteRaw: string;
  deadlineSec: number;
  gas: number;
  calldata: Hex;
  dryRun: {
    ok: boolean;
    estimatedOutRaw: string | null;
    estimatedOutHuman: string | null;
    revertError: string | null;
  } | null;
  execution: {
    status: GuardExecutionResult['status'];
    txId: string;
    hashScanUrl: string;
    amountOutRaw: string | null;
    amountOutHuman: string | null;
    error: string | null;
  } | null;
  hcs: {
    topicId: string;
    sequenceNumber: number | null;
    txId: string;
    hashScanTxUrl: string;
    hashScanTopicUrl: string;
  } | null;
  hcsError: string | null;
  plannedHcsMessage: Record<string, unknown>;
  plannedHcsBytes: number;
}

/**
 * Convert a positive finite human token amount to scaled raw bigint units (8 for WHBAR, 6 for USDC).
 * Uses fixed-decimal string formatting before parsing to avoid float drift and scientific notation.
 */
export function parseHumanAmountToRaw(amount: number, decimals: 8 | 6): bigint {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`Invalid positive token amount: ${String(amount)}`);
  }
  const fixed = amount.toFixed(decimals);
  const raw = parseDecimalToRaw(fixed, decimals);
  if (raw <= 0n) {
    throw new Error(`Amount ${amount} is too small (rounds to 0 raw units at ${decimals} decimals)`);
  }
  return raw;
}

/**
 * Derive an EVM operator address from either a 32-byte hex private key or a DER-encoded Hedera ECDSA key.
 * Returns null without throwing key material if parsing fails.
 */
export function deriveOperatorEvmFromPrivateKey(rawKey: string | null | undefined): Address | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;

  const normalized = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (HEX_KEY_REGEX.test(normalized)) {
    try {
      return privateKeyToAccount(normalized as Hex).address;
    } catch {
      return null;
    }
  }

  try {
    const parsed = parseHederaPrivateKey(trimmed);
    const evm = parsed.publicKey.toEvmAddress();
    return getAddress(evm.startsWith('0x') ? evm : `0x${evm}`);
  } catch {
    return null;
  }
}

function sanitizeReason(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'One-shot bounded AssayGuard swap via CLI').slice(0, MAX_REASON_CHARS);
}

function parseAddressValue(value: string, label: string): Address {
  const trimmed = value.trim();
  if (!EVM_ADDRESS_REGEX.test(trimmed)) {
    throw new Error(`Invalid ${label} "${trimmed}": expected 0x + 40 hex chars`);
  }
  return getAddress(trimmed);
}

function nextFlagValue(argv: string[], idx: number, flag: string): string {
  const value = argv[idx + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

/** Parse and validate CLI arguments for scripts/execute-guard-swap.ts and src/cli-execute-swap.ts. */
export function parseExecuteSwapArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): ExecuteSwapCliOptions {
  let sawDryRun = false;
  let sawExecute = false;
  let offline = false;
  let sawSellHbar = false;
  let sawBuyHbar = false;
  let sellHbar = true;
  let amountArg: number | null = null;
  let minOutQuoteRaw = 0n;
  let network: HederaNetwork = env.HEDERA_NETWORK?.trim() === 'testnet' ? 'testnet' : 'mainnet';
  let guardRaw = env.GUARD_ADDRESS?.trim() || '';
  let operatorRaw = env.OPERATOR_EVM_ADDRESS?.trim() || '';
  let accountId = env.TRADER_ACCOUNT_ID?.trim() || '';
  let topicId = env.HCS_TOPIC_ID?.trim() || '';
  let noHcs = false;
  let gas = DEFAULT_GUARD_GAS;
  let reason = 'One-shot bounded AssayGuard swap via CLI';
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--dry-run') {
      sawDryRun = true;
      continue;
    }
    if (arg === '--execute') {
      sawExecute = true;
      continue;
    }
    if (arg === '--offline') {
      offline = true;
      continue;
    }
    if (arg === '--sell-hbar') {
      sawSellHbar = true;
      sellHbar = true;
      continue;
    }
    if (arg === '--buy-hbar') {
      sawBuyHbar = true;
      sellHbar = false;
      continue;
    }
    if (arg === '--no-hcs') {
      noHcs = true;
      continue;
    }
    if (arg === '--amount') {
      const raw = nextFlagValue(argv, i, arg).trim();
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --amount "${raw}": expected positive number`);
      }
      amountArg = parsed;
      i += 1;
      continue;
    }
    if (arg === '--min-out-raw') {
      const raw = nextFlagValue(argv, i, arg).trim();
      if (!/^\d+$/.test(raw)) {
        throw new Error(`Invalid --min-out-raw "${raw}": expected non-negative integer`);
      }
      minOutQuoteRaw = BigInt(raw);
      i += 1;
      continue;
    }
    if (arg === '--guard') {
      guardRaw = nextFlagValue(argv, i, arg).trim();
      i += 1;
      continue;
    }
    if (arg === '--operator') {
      operatorRaw = nextFlagValue(argv, i, arg).trim();
      i += 1;
      continue;
    }
    if (arg === '--account') {
      accountId = nextFlagValue(argv, i, arg).trim();
      i += 1;
      continue;
    }
    if (arg === '--topic') {
      topicId = nextFlagValue(argv, i, arg).trim();
      i += 1;
      continue;
    }
    if (arg === '--network') {
      const raw = nextFlagValue(argv, i, arg).trim();
      if (raw !== 'mainnet' && raw !== 'testnet') {
        throw new Error(`Invalid --network "${raw}": expected "mainnet" or "testnet"`);
      }
      network = raw;
      i += 1;
      continue;
    }
    if (arg === '--gas') {
      const raw = nextFlagValue(argv, i, arg).trim();
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < MIN_GAS_LIMIT || parsed > MAX_GAS_LIMIT) {
        throw new Error(`Invalid --gas "${raw}": expected integer in ${MIN_GAS_LIMIT}..${MAX_GAS_LIMIT}`);
      }
      gas = parsed;
      i += 1;
      continue;
    }
    if (arg === '--reason') {
      reason = nextFlagValue(argv, i, arg);
      i += 1;
      continue;
    }

    throw new Error(`Unknown argument "${arg}". Run with --help for usage.`);
  }

  if (sawDryRun && sawExecute) {
    throw new Error('Cannot combine --dry-run and --execute');
  }
  if (sawSellHbar && sawBuyHbar) {
    throw new Error('Cannot specify both --sell-hbar and --buy-hbar');
  }

  const execute = sawExecute;
  if (execute && offline) {
    throw new Error('Cannot combine --execute with --offline');
  }

  const amount = amountArg ?? (sellHbar ? DEFAULT_SELL_WHBAR_AMOUNT : DEFAULT_BUY_HBAR_USDC_AMOUNT);
  if (sellHbar && amount > HARD_MAX_SELL_WHBAR) {
    throw new Error(
      `--amount ${amount} WHBAR exceeds hard safety cap (${HARD_MAX_SELL_WHBAR} WHBAR)`,
    );
  }
  if (!sellHbar && amount > HARD_MAX_BUY_USDC) {
    throw new Error(
      `--amount ${amount} USDC exceeds hard safety cap (${HARD_MAX_BUY_USDC} USDC)`,
    );
  }

  const resolvedGuardRaw = guardRaw || (network === 'mainnet' ? DEFAULT_MAINNET_GUARD : '');
  const guardAddress = resolvedGuardRaw ? parseAddressValue(resolvedGuardRaw, 'guard address') : null;
  const operatorEvm = operatorRaw ? parseAddressValue(operatorRaw, 'operator EVM address') : null;

  if (!accountId && network === 'mainnet') {
    accountId = DEFAULT_TRADER_ACCOUNT_ID;
  }
  if (accountId && !isValidHederaAccountId(accountId)) {
    throw new Error(`Invalid Hedera account ID "${accountId}": expected 0.0.x`);
  }

  if (!topicId && network === 'mainnet' && !noHcs) {
    topicId = DEFAULT_HCS_TOPIC_ID;
  }
  if (!noHcs && topicId && !isValidHederaAccountId(topicId)) {
    throw new Error(`Invalid HCS topic ID "${topicId}": expected 0.0.x`);
  }

  return {
    execute,
    offline,
    sellHbar,
    amount,
    minOutQuoteRaw,
    guardAddress,
    operatorEvm,
    accountId,
    topicId,
    noHcs,
    network,
    gas,
    reason: sanitizeReason(reason),
    help,
  };
}

function buildHcsDecisionPayload(params: {
  ts: number;
  sellHbar: boolean;
  amount: number;
  amountInRaw: bigint;
  reason: string;
  guardStatus: 'planned' | GuardExecutionResult['status'];
  txId: string | null;
  outRaw: bigint | null;
  error: string | null;
}): { parsed: Record<string, unknown>; bytes: number } {
  let amountUsd: number | null = null;
  if (!params.sellHbar) {
    amountUsd = Number(params.amount.toFixed(2));
  } else if (params.outRaw !== null && params.outRaw > 0n) {
    const outUsdc = Number(formatFixed(params.outRaw, 6));
    if (Number.isFinite(outUsdc) && outUsdc > 0) {
      amountUsd = Number(outUsdc.toFixed(2));
    }
  }

  const payload: Record<string, unknown> = {
    ts: params.ts,
    snapshotId: 'manual-oneshot',
    status: 'ok',
    action: 'rebalance',
    proposedAction: 'rebalance',
    sellHbar: params.sellHbar,
    ...(amountUsd !== null ? { amountUsd } : {}),
    amountIn: params.amount,
    amountInRaw: params.amountInRaw.toString(),
    reason: sanitizeReason(params.reason),
    guardStatus: params.guardStatus,
    txId: params.txId,
    ...(params.error ? { revertError: sanitizeReason(params.error) } : {}),
  };

  const serialized = fitHcsMessageToLimit('decision', JSON.stringify(payload), HCS_MAX_MESSAGE_BYTES);
  return {
    parsed: JSON.parse(serialized) as Record<string, unknown>,
    bytes: Buffer.byteLength(serialized, 'utf8'),
  };
}

function formatOutHuman(raw: bigint | undefined, outDecimals: 8 | 6): string | null {
  if (raw === undefined) return null;
  return formatFixed(raw, outDecimals);
}

/**
 * Dry-run or execute a single bounded swap through AssayGuard.
 * Dry-run never requires private keys; live execution always dry-runs via Mirror Node first
 * before broadcasting a single ContractExecuteTransaction and optional HCS decision log.
 */
export async function runOneShotGuardSwap(
  deps: OneShotGuardSwapDeps = {},
): Promise<OneShotGuardSwapResult> {
  const env = deps.env ?? process.env;
  const network: HederaNetwork =
    deps.network ?? (env.HEDERA_NETWORK?.trim() === 'testnet' ? 'testnet' : 'mainnet');
  const netInfo = HEDERA_ADDRESSES[network];
  const execute = Boolean(deps.execute);
  const offline = Boolean(deps.offline);
  const sellHbar = deps.sellHbar ?? true;
  const amount =
    deps.amount ?? (sellHbar ? DEFAULT_SELL_WHBAR_AMOUNT : DEFAULT_BUY_HBAR_USDC_AMOUNT);

  if (execute && offline) {
    throw new Error('Cannot combine execute=true with offline=true');
  }
  if (sellHbar && (!Number.isFinite(amount) || amount <= 0 || amount > HARD_MAX_SELL_WHBAR)) {
    throw new Error(`Invalid WHBAR sell amount ${amount} (must be > 0 and <= ${HARD_MAX_SELL_WHBAR})`);
  }
  if (!sellHbar && (!Number.isFinite(amount) || amount <= 0 || amount > HARD_MAX_BUY_USDC)) {
    throw new Error(`Invalid USDC spend amount ${amount} (must be > 0 and <= ${HARD_MAX_BUY_USDC})`);
  }

  const guardRaw = deps.guardAddress ?? env.GUARD_ADDRESS?.trim() ?? (network === 'mainnet' ? DEFAULT_MAINNET_GUARD : null);
  if (!guardRaw) {
    throw new Error(`Missing guard address for ${network}: pass --guard 0x... or set GUARD_ADDRESS`);
  }
  const guardAddress = parseAddressValue(guardRaw, 'guard address');

  const rawPrivateKey = deps.privateKey !== undefined ? deps.privateKey : (env.TRADER_PRIVATE_KEY?.trim() || null);
  const envOperator = env.OPERATOR_EVM_ADDRESS?.trim()
    ? parseAddressValue(env.OPERATOR_EVM_ADDRESS.trim(), 'OPERATOR_EVM_ADDRESS')
    : null;
  const derivedOperator = deriveOperatorEvmFromPrivateKey(rawPrivateKey);
  const operatorEvm =
    deps.operatorEvm ??
    envOperator ??
    derivedOperator ??
    (!execute && network === 'mainnet' ? getAddress(DEFAULT_MAINNET_OPERATOR) : null);

  if (!operatorEvm) {
    throw new Error(
      'Missing operator EVM address: pass --operator 0x..., set OPERATOR_EVM_ADDRESS, or provide TRADER_PRIVATE_KEY',
    );
  }

  const accountId =
    deps.accountId !== undefined
      ? deps.accountId.trim()
      : env.TRADER_ACCOUNT_ID?.trim() || (network === 'mainnet' ? DEFAULT_TRADER_ACCOUNT_ID : '');
  if (accountId && !isValidHederaAccountId(accountId)) {
    throw new Error(`Invalid TRADER_ACCOUNT_ID "${accountId}": expected 0.0.x`);
  }

  const noHcs = Boolean(deps.noHcs);
  const topicId =
    deps.topicId !== undefined
      ? deps.topicId.trim()
      : env.HCS_TOPIC_ID?.trim() || (network === 'mainnet' && !noHcs ? DEFAULT_HCS_TOPIC_ID : '');
  if (!noHcs && topicId && !isValidHederaAccountId(topicId)) {
    throw new Error(`Invalid HCS topic ID "${topicId}": expected 0.0.x`);
  }

  const gas = deps.gas ?? DEFAULT_GUARD_GAS;
  const reason = sanitizeReason(deps.reason ?? 'One-shot bounded AssayGuard swap via CLI');
  const inDecimals: 8 | 6 = sellHbar ? 8 : 6;
  const outDecimals: 8 | 6 = sellHbar ? 6 : 8;
  const amountInRaw = parseHumanAmountToRaw(amount, inDecimals);
  const minOutQuoteRaw = deps.minOutQuoteRaw ?? 0n;
  const nowSec = deps.nowSec ?? Math.floor(Date.now() / 1000);
  const deadlineSec = nowSec + DEFAULT_DEADLINE_LEAD_SEC;

  const trade: GuardTradeParams = {
    sellHbar,
    amountIn: amountInRaw,
    minOutQuote: minOutQuoteRaw,
    deadline: BigInt(deadlineSec),
  };
  const calldata = encodeGuardExecute(trade);
  const guardHashScanUrl = hashScanContractUrl(network, guardAddress);

  if (!execute && offline) {
    const hcsPlan = buildHcsDecisionPayload({
      ts: nowSec,
      sellHbar,
      amount,
      amountInRaw,
      reason,
      guardStatus: 'planned',
      txId: null,
      outRaw: null,
      error: null,
    });
    return {
      mode: 'dry-run',
      offline: true,
      network,
      guardAddress,
      guardHashScanUrl,
      operatorEvm,
      accountId: accountId || null,
      sellHbar,
      inputSymbol: sellHbar ? 'WHBAR' : 'USDC',
      outputSymbol: sellHbar ? 'USDC' : 'WHBAR',
      amountHuman: amount,
      amountInRaw: amountInRaw.toString(),
      minOutQuoteRaw: minOutQuoteRaw.toString(),
      deadlineSec,
      gas,
      calldata,
      dryRun: null,
      execution: null,
      hcs: null,
      hcsError: null,
      plannedHcsMessage: hcsPlan.parsed,
      plannedHcsBytes: hcsPlan.bytes,
    };
  }

  const mirrorBase = (deps.mirrorNodeBaseUrl ?? env.MIRROR_NODE_BASE_URL?.trim() ?? netInfo.mirrorNodeBaseUrl).replace(
    /\/+$/,
    '',
  );
  const mirror = deps.mirror ?? createMirrorNodeClient(mirrorBase);

  if (!execute) {
    const dryRunRes = await dryRunGuardExecute({
      mirror,
      guardAddress,
      operatorEvm,
      trade,
      gas,
    });
    const outRaw = dryRunRes.ok ? (dryRunRes.estimatedOutRaw ?? null) : null;
    const hcsPlan = buildHcsDecisionPayload({
      ts: nowSec,
      sellHbar,
      amount,
      amountInRaw,
      reason,
      guardStatus: dryRunRes.ok ? 'executed' : 'dry_run_failed',
      txId: null,
      outRaw,
      error: dryRunRes.ok ? null : (dryRunRes.revertError ?? 'Dry run failed'),
    });

    return {
      mode: 'dry-run',
      offline: false,
      network,
      guardAddress,
      guardHashScanUrl,
      operatorEvm,
      accountId: accountId || null,
      sellHbar,
      inputSymbol: sellHbar ? 'WHBAR' : 'USDC',
      outputSymbol: sellHbar ? 'USDC' : 'WHBAR',
      amountHuman: amount,
      amountInRaw: amountInRaw.toString(),
      minOutQuoteRaw: minOutQuoteRaw.toString(),
      deadlineSec,
      gas,
      calldata,
      dryRun: {
        ok: dryRunRes.ok,
        estimatedOutRaw: outRaw !== null ? outRaw.toString() : null,
        estimatedOutHuman: outRaw !== null ? formatFixed(outRaw, outDecimals) : null,
        revertError: dryRunRes.ok ? null : (dryRunRes.revertError ?? 'Dry run failed'),
      },
      execution: null,
      hcs: null,
      hcsError: null,
      plannedHcsMessage: hcsPlan.parsed,
      plannedHcsBytes: hcsPlan.bytes,
    };
  }

  if (!accountId) {
    throw new Error('Missing TRADER_ACCOUNT_ID (0.0.x) required for --execute');
  }
  if (!deps.submitTx && !rawPrivateKey) {
    throw new Error('Missing TRADER_PRIVATE_KEY required for --execute');
  }

  let submitTx: GuardSubmitFn;
  if (deps.submitTx) {
    submitTx = deps.submitTx;
  } else {
    try {
      submitTx = createHederaGuardSubmitter({
        network,
        accountId,
        privateKey: rawPrivateKey!,
      });
    } catch {
      throw new Error('Invalid TRADER_PRIVATE_KEY or TRADER_ACCOUNT_ID for Hedera submitter');
    }
  }

  const execRes = await executeGuardTrade({
    mirror,
    guardAddress,
    operatorEvm,
    trade,
    submitTx,
    network,
    gas,
  });

  const outRaw = execRes.status === 'executed' ? (execRes.amountOutRaw ?? null) : null;
  const hcsPlan = buildHcsDecisionPayload({
    ts: nowSec,
    sellHbar,
    amount,
    amountInRaw,
    reason,
    guardStatus: execRes.status,
    txId: execRes.txId || null,
    outRaw,
    error: execRes.error ?? null,
  });

  let hcsResult: OneShotGuardSwapResult['hcs'] = null;
  let hcsError: string | null = null;

  if (execRes.status === 'executed' && !noHcs && topicId) {
    let publisher: HcsPublisher | null = null;
    if (deps.hcsPublisher !== undefined) {
      publisher = deps.hcsPublisher;
    } else if (rawPrivateKey) {
      try {
        publisher = createHederaHcsPublisher({
          network,
          accountId,
          privateKey: rawPrivateKey,
        });
      } catch {
        hcsError = 'Failed to initialize HCS publisher from Trader credentials';
      }
    }

    if (publisher) {
      try {
        const message = JSON.stringify(hcsPlan.parsed);
        const receipt = await publisher.submitMessage(topicId, message);
        hcsResult = {
          topicId,
          sequenceNumber: receipt.sequenceNumber,
          txId: receipt.txId,
          hashScanTxUrl: receipt.txId ? hashScanTxUrl(network, receipt.txId) : '',
          hashScanTopicUrl: hashScanTopicUrl(network, topicId),
        };
      } catch (err) {
        hcsError = err instanceof Error ? err.message : String(err);
      } finally {
        publisher.close?.();
      }
    }
  }

  return {
    mode: 'execute',
    offline: false,
    network,
    guardAddress,
    guardHashScanUrl,
    operatorEvm,
    accountId,
    sellHbar,
    inputSymbol: sellHbar ? 'WHBAR' : 'USDC',
    outputSymbol: sellHbar ? 'USDC' : 'WHBAR',
    amountHuman: amount,
    amountInRaw: amountInRaw.toString(),
    minOutQuoteRaw: minOutQuoteRaw.toString(),
    deadlineSec,
    gas,
    calldata,
    dryRun: null,
    execution: {
      status: execRes.status,
      txId: execRes.txId,
      hashScanUrl: execRes.hashScanUrl,
      amountOutRaw: outRaw !== null ? outRaw.toString() : null,
      amountOutHuman: formatOutHuman(execRes.amountOutRaw, outDecimals),
      error: execRes.error ?? null,
    },
    hcs: hcsResult,
    hcsError,
    plannedHcsMessage: hcsPlan.parsed,
    plannedHcsBytes: hcsPlan.bytes,
  };
}

export function printExecuteSwapUsage(): void {
  console.log(`Usage: node dist/cli-execute-swap.js [options]

Dry-runs (default) or executes one bounded swap through AssayGuard.sol.
Execution ALWAYS runs a Mirror Node dry-run first and logs an HCS decision on success.

Options:
  --dry-run                Dry-run against Mirror Node (default, zero keys)
  --offline                Build calldata & HCS payload offline with no RPC/Mirror calls
  --execute                Submit live transaction via TRADER_ACCOUNT_ID + TRADER_PRIVATE_KEY
  --sell-hbar              Sell WHBAR for USDC (default)
  --buy-hbar               Spend USDC to buy WHBAR
  --amount <num>           Input token amount (default ${DEFAULT_SELL_WHBAR_AMOUNT} WHBAR / ${DEFAULT_BUY_HBAR_USDC_AMOUNT} USDC; caps ${HARD_MAX_SELL_WHBAR} WHBAR / ${HARD_MAX_BUY_USDC} USDC)
  --min-out-raw <bigint>   Minimum output quote in raw token units (default 0)
  --guard <0x...>          AssayGuard contract EVM address (defaults to mainnet ${DEFAULT_MAINNET_GUARD})
  --operator <0x...>       Operator EVM address (defaults to TRADER_PRIVATE_KEY or ${DEFAULT_MAINNET_OPERATOR})
  --account <0.0.x>        Hedera Trader account ID (defaults to TRADER_ACCOUNT_ID / ${DEFAULT_TRADER_ACCOUNT_ID})
  --topic <0.0.x>          HCS ledger topic ID (defaults to HCS_TOPIC_ID / ${DEFAULT_HCS_TOPIC_ID})
  --no-hcs                 Skip HCS decision publish after live swap
  --network <net>          Hedera network: mainnet | testnet (default mainnet)
  --gas <int>              Contract execution gas limit (default ${DEFAULT_GUARD_GAS})
  --reason <text>          Decision reason recorded in HCS log
  -h, --help               Show help`);
}

/** Run the one-shot swap CLI with formatted JSON output and explicit failure exit codes. */
export async function runExecuteSwapCli(
  argv: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  const opts = parseExecuteSwapArgs(argv, env);
  if (opts.help) {
    printExecuteSwapUsage();
    return;
  }

  const result = await runOneShotGuardSwap({
    execute: opts.execute,
    offline: opts.offline,
    sellHbar: opts.sellHbar,
    amount: opts.amount,
    minOutQuoteRaw: opts.minOutQuoteRaw,
    guardAddress: opts.guardAddress,
    operatorEvm: opts.operatorEvm,
    accountId: opts.accountId,
    topicId: opts.topicId,
    noHcs: opts.noHcs,
    network: opts.network,
    gas: opts.gas,
    reason: opts.reason,
    env,
  });

  console.log(JSON.stringify(result, null, 2));

  if (result.mode === 'dry-run' && !result.offline && !result.dryRun?.ok) {
    process.exitCode = 1;
  }
  if (result.mode === 'execute' && result.execution?.status !== 'executed') {
    process.exitCode = 1;
  }
}
