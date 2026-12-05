import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { HEDERA_ADDRESSES } from '../config.js';
import {
  createHederaGuardSubmitter,
  executeGuardTrade,
  type GuardSubmitFn,
} from '../guard/index.js';
import { parseHederaPrivateKey } from '../hcs/outbox.js';
import { buildSnapshot } from '../snapshot/index.js';
import type {
  AssayConfig,
  GuardExecutionResult,
  GuardTradeParams,
  IAssayStore,
  IMirrorNodeClient,
  PortfolioState,
  ShadowDecisionRecord,
  SignedSnapshot,
  VerdictStatus,
} from '../types.js';
import { clampDecision, type ClampedDecisionWithControl } from './clamp.js';
import {
  decideTrade,
  type BoughtExternalInput,
  type DecisionGeneratorRequest,
  type ProposedDecision,
} from './decider.js';

export const DEFAULT_AGENT_INTERVAL_MS = 300_000; // 5 minutes
export const BEAT_INTERVAL_SEC = 3_600; // 1 hour
const GUARD_DEADLINE_LEAD_SEC = 90; // <= 120s on-chain limit
const HEALTHCHECK_TIMEOUT_MS = 5_000;
const DEFAULT_DAILY_OPERATING_COST_USD = 0.5;
const DEFAULT_SHADOW_RUNWAY_DAYS = 30;
const HCS_TEXT_MAX_CHARS = 160;

const ERC20_BALANCE_ABI = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
]);

export interface AgentLoopState {
  lastStatus: VerdictStatus | null;
  lastBeatAtSec: number | null;
  lastRunwayDays?: number | null;
  lastTradeAtSec?: number | null;
}

export interface LowRunwayAlert {
  runwayDays: number;
  snapshotId: string;
  ts: number;
}

export interface AgentCycleResult {
  snapshot: SignedSnapshot;
  proposed: ProposedDecision;
  clamped: ClampedDecisionWithControl;
  execution: GuardExecutionResult | null;
  tradeAttempted: boolean;
  statusChanged: boolean;
  enqueuedDecisionHcs: boolean;
  enqueuedBeatHcs: boolean;
  shouldStopLoop: boolean;
}

export interface AgentCycleDeps {
  config: AssayConfig;
  store: IAssayStore;
  mirror: IMirrorNodeClient;
  /** Optional snapshot builder override (defaults to live buildSnapshot) */
  buildSnapshotFn?: () => Promise<SignedSnapshot>;
  /** Optional referee signing key override (defaults to config.refereePrivateKey) */
  refereePrivateKey?: Hex;
  /** Optional portfolio provider (defaults to on-chain guard balance reads + store 24h sum) */
  getPortfolio?: (snapshot: SignedSnapshot) => Promise<PortfolioState>;
  /** Optional static bought inputs (treated strictly as untrusted data) */
  boughtInputs?: BoughtExternalInput[];
  /** Optional async provider for bought inputs */
  getBoughtInputs?: () => Promise<BoughtExternalInput[]>;
  /** Optional model decision generator DI hook for deterministic testing */
  generateDecisionFn?: (req: DecisionGeneratorRequest) => Promise<unknown>;
  /** Optional guard operator EVM address (derived from config.traderPrivateKey when 32-byte hex) */
  operatorEvm?: Address;
  /** Optional on-chain transaction submitter (defaults to Hedera SDK submitter when creds exist) */
  submitTx?: GuardSubmitFn;
  /** Optional shared mutable loop state across cycles */
  state?: AgentLoopState;
  /** Optional clock provider in unix seconds */
  nowSec?: () => number;
  /** Optional healthchecks ping function (defaults to global fetch) */
  pingFn?: (url: string) => Promise<unknown>;
  /** Optional callback triggered when runwayDays < 2 stops the loop */
  onLowRunwayAlert?: (alert: LowRunwayAlert) => void | Promise<void>;
  /** Optional callback invoked after enqueuing HCS outbox entries */
  onHcsEnqueued?: () => void | Promise<void>;
  /** Daily operating burn estimate in USD used only when getPortfolio is omitted */
  dailyOperatingCostUsd?: number;
}

export interface AgentLoopDeps extends AgentCycleDeps {
  /** Loop cadence in ms (default: 300_000 = 5 minutes) */
  intervalMs?: number;
  /** Whether to trigger an initial cycle immediately on start (default: false) */
  runImmediately?: boolean;
  /** Optional callback for unexpected cycle exceptions inside interval ticks */
  onCycleError?: (err: unknown) => void;
}

export interface AgentLoopHandle {
  stop: () => void;
  runOnce: () => Promise<AgentCycleResult | null>;
  isRunning: () => boolean;
}

function deriveOperatorEvmFromKey(privateKey: string | null): Address | null {
  if (!privateKey) return null;
  const trimmed = privateKey.trim();
  const normalized = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    try {
      return privateKeyToAccount(normalized as Hex).address;
    } catch {
      return null;
    }
  }
  // Support DER-encoded Hedera ECDSA keys (H2) so trades are never silently skipped
  try {
    const parsed = parseHederaPrivateKey(trimmed);
    const evmAddr = parsed.publicKey.toEvmAddress();
    return getAddress(evmAddr.startsWith('0x') ? evmAddr : `0x${evmAddr}`);
  } catch {
    return null;
  }
}

async function readErc20BalanceChecked(
  mirror: IMirrorNodeClient,
  tokenAddress: Address,
  holder: Address,
): Promise<{ ok: boolean; balance: bigint }> {
  try {
    const data = encodeFunctionData({
      abi: ERC20_BALANCE_ABI,
      functionName: 'balanceOf',
      args: [holder],
    });
    const raw = await mirror.ethCall(tokenAddress, data);
    const balance = decodeFunctionResult({
      abi: ERC20_BALANCE_ABI,
      functionName: 'balanceOf',
      data: raw,
    });
    return { ok: true, balance };
  } catch {
    return { ok: false, balance: 0n };
  }
}

async function readDefaultPortfolio(
  deps: AgentCycleDeps,
  snapshot: SignedSnapshot,
  nowSec: number,
): Promise<PortfolioState> {
  const rolling24hUsd = deps.store.getRolling24hTradeUsd(nowSec);
  const lastTradeAtSec = deps.store.getLastExecutedTradeTs();
  const guardAddress = deps.config.guardAddress;

  if (!guardAddress) {
    return {
      hbarBalanceRaw: 0n,
      usdcBalanceRaw: 0n,
      runwayDays: DEFAULT_SHADOW_RUNWAY_DAYS,
      rolling24hUsd,
      lastTradeAtSec,
    };
  }

  const netAddresses = HEDERA_ADDRESSES[deps.config.network];
  const [hbarRes, usdcRes] = await Promise.all([
    readErc20BalanceChecked(deps.mirror, netAddresses.whbarEvm, guardAddress),
    readErc20BalanceChecked(deps.mirror, netAddresses.usdcEvm, guardAddress),
  ]);

  // Fail closed (H2): unreadable balances or $0 float on an active guard MUST yield runwayDays = 0
  if (!hbarRes.ok || !usdcRes.ok) {
    return {
      hbarBalanceRaw: hbarRes.balance,
      usdcBalanceRaw: usdcRes.balance,
      runwayDays: 0,
      rolling24hUsd,
      lastTradeAtSec,
    };
  }

  const hbarBalanceRaw = hbarRes.balance;
  const usdcBalanceRaw = usdcRes.balance;

  const hbarUsdPrice = Number(snapshot.oracle.hbarUsd.answer) / 1e8;
  const usdcUsdPrice = Number(snapshot.oracle.usdcUsd.answer) / 1e8;
  const hbarUsd =
    Number.isFinite(hbarUsdPrice) && hbarUsdPrice > 0
      ? (Number(hbarBalanceRaw) / 1e8) * hbarUsdPrice
      : 0;
  const usdcUsd =
    Number.isFinite(usdcUsdPrice) && usdcUsdPrice > 0
      ? (Number(usdcBalanceRaw) / 1e6) * usdcUsdPrice
      : Number(usdcBalanceRaw) / 1e6;

  const dailyBurn =
    deps.dailyOperatingCostUsd && deps.dailyOperatingCostUsd > 0
      ? deps.dailyOperatingCostUsd
      : DEFAULT_DAILY_OPERATING_COST_USD;

  const totalUsd = hbarUsd + usdcUsd;
  const runwayDays = totalUsd > 0 ? totalUsd / dailyBurn : 0;

  return {
    hbarBalanceRaw,
    usdcBalanceRaw,
    runwayDays,
    rolling24hUsd,
    lastTradeAtSec,
  };
}

async function pingHealthcheckBestEffort(
  url: string | null,
  pingFn?: (url: string) => Promise<unknown>,
): Promise<void> {
  if (!url) return;
  try {
    if (pingFn) {
      await pingFn(url);
    } else {
      await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(HEALTHCHECK_TIMEOUT_MS),
      });
    }
  } catch {
    // Healthcheck pings are strictly best-effort and must never fail an agent cycle.
  }
}

/**
 * Execute one complete Assay agent cycle:
 * snapshot -> decide -> clamp -> optional dry-run & guard execution -> shadow log -> HCS -> ping.
 */
export async function runAgentCycle(deps: AgentCycleDeps): Promise<AgentCycleResult> {
  const { config, store, mirror } = deps;
  const nowSec = deps.nowSec ? deps.nowSec() : Math.floor(Date.now() / 1000);
  const state: AgentLoopState = deps.state ?? {
    lastStatus: null,
    lastBeatAtSec: null,
  };

  // Capture prior verdict status before saving the new snapshot so transitions are detected
  // even across standalone calls without a shared state object.
  const prevStatus: VerdictStatus | null =
    state.lastStatus ?? store.getLatestSnapshot()?.status ?? null;

  // 1. Build & store signed snapshot
  const snapshot: SignedSnapshot = deps.buildSnapshotFn
    ? await deps.buildSnapshotFn()
    : await buildSnapshot({
        config,
        mirror,
        nextId: () => store.nextSnapshotId(),
        nowSec,
        privateKey: deps.refereePrivateKey ?? config.refereePrivateKey ?? undefined,
      });

  if (!store.getSnapshotById(snapshot.id)) {
    store.saveSnapshot(snapshot);
  }

  const statusChanged = prevStatus !== null && prevStatus !== snapshot.status;
  state.lastStatus = snapshot.status;

  // 2. Gather portfolio & untrusted bought external inputs
  const basePortfolio = deps.getPortfolio
    ? await deps.getPortfolio(snapshot)
    : await readDefaultPortfolio(deps, snapshot, nowSec);

  const storeRolling24hUsd = store.getRolling24hTradeUsd(nowSec);
  const portfolio: PortfolioState = {
    ...basePortfolio,
    rolling24hUsd: Math.max(basePortfolio.rolling24hUsd, storeRolling24hUsd),
    lastTradeAtSec:
      basePortfolio.lastTradeAtSec ?? state.lastTradeAtSec ?? store.getLastExecutedTradeTs(),
  };
  state.lastRunwayDays = portfolio.runwayDays;

  const boughtInputs = deps.getBoughtInputs
    ? await deps.getBoughtInputs()
    : (deps.boughtInputs ?? []);

  // 3. Model decision (no tools, single Zod-validated object, safe fallback on error)
  const proposed = await decideTrade({
    snapshot,
    portfolio,
    boughtInputs,
    config,
    nowSec,
    generateDecisionFn: deps.generateDecisionFn,
  });

  // 4. Deterministic code clamp (runway, status===ok, cooldown, caps, 20-80% band, balance, floor math)
  const clamped = clampDecision(proposed, snapshot, portfolio, { ...config, nowSec });

  // 5. Execute through AssayGuard if non-hold & guard is configured (ALWAYS dry-runs first!)
  let execution: GuardExecutionResult | null = null;
  let tradeAttempted = false;

  if (clamped.final.action !== 'hold' && clamped.amountInRaw > 0n && config.guardAddress) {
    const operatorEvm =
      deps.operatorEvm ?? config.operatorEvmAddress ?? deriveOperatorEvmFromKey(config.traderPrivateKey);
    const submitTx =
      deps.submitTx ??
      (config.traderAccountId && config.traderPrivateKey
        ? createHederaGuardSubmitter({
            network: config.network,
            accountId: config.traderAccountId,
            privateKey: config.traderPrivateKey,
          })
        : null);

    if (operatorEvm && submitTx) {
      tradeAttempted = true;
      // Compute fresh deadline right before dry-run/submit (H2) so LLM/Mirror latency never causes Expired()
      const execNowSec = deps.nowSec ? deps.nowSec() : Math.floor(Date.now() / 1000);
      const trade: GuardTradeParams = {
        sellHbar: clamped.final.sellHbar,
        amountIn: clamped.amountInRaw,
        minOutQuote: clamped.minOutQuoteRaw,
        deadline: BigInt(execNowSec + GUARD_DEADLINE_LEAD_SEC),
      };

      execution = await executeGuardTrade({
        mirror,
        guardAddress: config.guardAddress,
        operatorEvm,
        trade,
        submitTx,
        network: config.network,
      });

      if (execution.status === 'executed') {
        state.lastTradeAtSec = execNowSec;
        store.recordExecutedTradeUsd(execNowSec, clamped.final.amountUsd, execution.txId);
      }
    } else {
      console.error(
        `[assay] Trade ${clamped.final.action} ($${clamped.final.amountUsd}) skipped: missing operatorEvm or Hedera submitter credentials.`,
      );
    }
  }

  // 6. Always record shadow decision in SQLite (including holds, clamps, dry-run reverts, and trades)
  const shadowRecord: ShadowDecisionRecord = {
    ts: nowSec,
    snapshotId: snapshot.id,
    snapshotStatus: snapshot.status,
    snapshotReason: snapshot.reason,
    proposedAction: clamped.original.action,
    finalAction: clamped.final.action,
    sellHbar: clamped.final.sellHbar,
    amountUsd: clamped.final.amountUsd,
    reason: clamped.final.reason,
    clampReasons: clamped.clampReasons,
    executedTxId: execution?.status === 'executed' && execution.txId ? execution.txId : null,
  };
  store.recordShadowDecision(shadowRecord);

  // 7. Enqueue HCS 'decision' only on trade attempt or snapshot status change (never spam unchanged holds)
  let enqueuedDecisionHcs = false;
  if (tradeAttempted || statusChanged) {
    store.enqueueHcs('decision', {
      ts: nowSec,
      snapshotId: snapshot.id,
      status: snapshot.status,
      prevStatus,
      statusChanged,
      action: clamped.final.action,
      proposedAction: clamped.original.action,
      sellHbar: clamped.final.sellHbar,
      amountUsd: clamped.final.amountUsd,
      reason: clamped.final.reason.slice(0, HCS_TEXT_MAX_CHARS),
      clampReasons: clamped.clampReasons,
      guardStatus: execution?.status ?? null,
      txId: execution?.txId || null,
      revertError: execution?.error ? execution.error.slice(0, HCS_TEXT_MAX_CHARS) : null,
    });
    enqueuedDecisionHcs = true;
  }

  // 8. Enqueue HCS 'beat' at most once per hour
  let enqueuedBeatHcs = false;
  const shouldEmitBeat =
    state.lastBeatAtSec === null || nowSec - state.lastBeatAtSec >= BEAT_INTERVAL_SEC;
  if (shouldEmitBeat) {
    store.enqueueHcs('beat', {
      ts: nowSec,
      snapshotId: snapshot.id,
      status: snapshot.status,
      oraclePriceUsdc: snapshot.oracle.priceUsdc,
      twapPriceUsdc: snapshot.pool.twap,
      gapOraclePoolBps: snapshot.gapBps.oraclePool,
      hbarBalanceRaw: portfolio.hbarBalanceRaw.toString(),
      usdcBalanceRaw: portfolio.usdcBalanceRaw.toString(),
      runwayDays: Number.isFinite(portfolio.runwayDays)
        ? Number(portfolio.runwayDays.toFixed(2))
        : 0,
    });
    state.lastBeatAtSec = nowSec;
    enqueuedBeatHcs = true;
  }

  if ((enqueuedDecisionHcs || enqueuedBeatHcs) && deps.onHcsEnqueued) {
    try {
      await deps.onHcsEnqueued();
    } catch {
      // Outbox drain notifications are non-blocking and must not break the cycle.
    }
  }

  // 9. Best-effort external uptime ping
  await pingHealthcheckBestEffort(config.healthchecksPingUrl, deps.pingFn);

  // 10. Trigger critical low-runway alert when runwayDays < 2
  if (clamped.shouldStopLoop && deps.onLowRunwayAlert) {
    try {
      await deps.onLowRunwayAlert({
        runwayDays: portfolio.runwayDays,
        snapshotId: snapshot.id,
        ts: nowSec,
      });
    } catch {
      // Alert hooks must not mask the critical stop signal.
    }
  }

  return {
    snapshot,
    proposed,
    clamped,
    execution,
    tradeAttempted,
    statusChanged,
    enqueuedDecisionHcs,
    enqueuedBeatHcs,
    shouldStopLoop: clamped.shouldStopLoop,
  };
}

/**
 * Start the autonomous 5-minute agent loop with a strict single-flight lock
 * so overlapping cycles never execute concurrently, and automatic shutdown on runwayDays < 2.
 */
export function startAgentLoop(deps: AgentLoopDeps): AgentLoopHandle {
  const intervalMs = deps.intervalMs ?? DEFAULT_AGENT_INTERVAL_MS;
  const sharedState: AgentLoopState = deps.state ?? {
    lastStatus: null,
    lastBeatAtSec: null,
  };

  let stopped = false;
  let inFlight: Promise<AgentCycleResult | null> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const runOnce = (): Promise<AgentCycleResult | null> => {
    if (stopped) {
      return Promise.resolve(null);
    }
    if (inFlight !== null) {
      return inFlight;
    }

    const cyclePromise = runAgentCycle({
      ...deps,
      state: sharedState,
    })
      .then((result) => {
        if (result.shouldStopLoop) {
          stop();
        }
        return result;
      })
      .catch((err: unknown) => {
        deps.onCycleError?.(err);
        return null;
      })
      .finally(() => {
        inFlight = null;
      });

    inFlight = cyclePromise;
    return cyclePromise;
  };

  timer = setInterval(() => {
    void runOnce();
  }, intervalMs);
  timer.unref?.();

  if (deps.runImmediately) {
    void runOnce();
  }

  return {
    stop,
    runOnce,
    isRunning: () => !stopped,
  };
}
