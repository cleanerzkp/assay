import type {
  AgentDecision,
  AssayConfig,
  ClampedDecision,
  PortfolioState,
  SignedSnapshot,
} from '../types.js';
import {
  computeMinOutBuyHbar,
  computeMinOutSellHbar,
  computeSpotExpectedOut,
} from '../snapshot/index.js';

const MIN_HBAR_SHARE = 0.2;
const MAX_HBAR_SHARE = 0.8;
const MIN_TRADE_USD = 0.5;
const MIN_TRADE_USD_8 = 50_000_000n;
const RUNWAY_STOP_DAYS = 2;
const RUNWAY_PAUSE_DAYS = 7;
const POOL_FEE_BPS = 15;
const QUOTE_SLIPPAGE_BPS = 30;
const MAX_REASON_CHARS = 280;
const DEFAULT_TRADE_COOLDOWN_SEC = 1800; // 30 minutes anti-churn cooldown

export interface ClampedDecisionWithControl extends ClampedDecision {
  shouldStopLoop: boolean;
}

export type ClampConfig = Pick<AssayConfig, 'maxTradeUsd' | 'maxDailyUsd' | 'guardFloorBps'> & {
  tradeCooldownSec?: number;
  nowSec?: number;
};

function sanitizeReasonText(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseDecimalToScale8(decimal: string): bigint {
  const trimmed = decimal.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return 0n;
  const whole = match[1] ?? '0';
  const frac = (match[2] ?? '').slice(0, 8).padEnd(8, '0');
  return BigInt(`${whole}${frac}`);
}

function parsePositiveBigInt(raw: string): bigint {
  try {
    const val = BigInt(raw);
    return val > 0n ? val : 0n;
  } catch {
    return 0n;
  }
}

function makeHoldResult(
  original: AgentDecision,
  clamped: boolean,
  clampReasons: string[],
  shouldStopLoop: boolean,
  overrideReason?: string,
): ClampedDecisionWithControl {
  const safeOriginalReason = sanitizeReasonText(original.reason);
  const reason = sanitizeReasonText(
    overrideReason ??
      (clampReasons.length > 0 ? `${clampReasons.join('; ')}: ${safeOriginalReason}` : safeOriginalReason),
  ).slice(0, MAX_REASON_CHARS);

  return {
    original,
    final: {
      action: 'hold',
      sellHbar: false,
      amountUsd: 0,
      reason,
    },
    clamped,
    clampReasons,
    amountInRaw: 0n,
    expectedOutRaw: 0n,
    minOutQuoteRaw: 0n,
    oracleFloorRaw: 0n,
    effectiveMinOutRaw: 0n,
    shouldStopLoop,
  };
}

/**
 * Pure deterministic policy clamp enforced in code between the model proposal and AssayGuard.
 * Enforces:
 * - Runway protection (<2d critical stop + alert, <7d pause trading)
 * - Snapshot verdict integrity (trade ONLY on status === 'ok')
 * - Per-trade & rolling 24-hour USD caps
 * - 20%–80% HBAR portfolio allocation band
 * - Available token balance & $0.50 minimum dust floor
 * - Spot-based expected output (minus 15 bps pool fee / 30 bps quote slippage) and oracle floor
 */
export function clampDecision(
  decision: AgentDecision,
  snapshot: SignedSnapshot,
  portfolio: PortfolioState,
  config: ClampConfig,
): ClampedDecisionWithControl {
  // 1. Critical runway stop (< 2 days)
  if (!Number.isFinite(portfolio.runwayDays) || portfolio.runwayDays < RUNWAY_STOP_DAYS) {
    return makeHoldResult(decision, true, ['RUNWAY_CRITICAL_STOP'], true, 'RUNWAY_CRITICAL_STOP');
  }

  // 2. Low runway pause trading (< 7 days; server keeps selling snapshots)
  if (portfolio.runwayDays < RUNWAY_PAUSE_DAYS) {
    return makeHoldResult(
      decision,
      true,
      ['RUNWAY_LOW_PAUSE_TRADING'],
      false,
      'RUNWAY_LOW_PAUSE_TRADING',
    );
  }

  // 3. Trade ONLY when snapshot verdict is 'ok'
  if (snapshot.status !== 'ok') {
    const modified = decision.action !== 'hold' || decision.amountUsd > 0;
    return makeHoldResult(decision, modified, ['SNAPSHOT_NOT_OK'], false, 'SNAPSHOT_NOT_OK');
  }

  // 4. Explicit hold or non-positive proposed amount
  if (decision.action === 'hold' || !Number.isFinite(decision.amountUsd) || decision.amountUsd <= 0) {
    const modified = decision.action !== 'hold' || decision.amountUsd !== 0;
    return makeHoldResult(
      decision,
      modified,
      modified ? ['NON_POSITIVE_AMOUNT'] : [],
      false,
      decision.reason,
    );
  }

  // 4b. Anti-churn trade cooldown (M3: limits repeated buy/sell fee bleed from prompt-injected data)
  const cooldownSec = config.tradeCooldownSec ?? DEFAULT_TRADE_COOLDOWN_SEC;
  const effectiveNow = config.nowSec ?? snapshot.ts;
  if (
    cooldownSec > 0 &&
    portfolio.lastTradeAtSec != null &&
    Number.isFinite(portfolio.lastTradeAtSec) &&
    effectiveNow - portfolio.lastTradeAtSec < cooldownSec
  ) {
    return makeHoldResult(decision, true, ['TRADE_COOLDOWN'], false, 'TRADE_COOLDOWN');
  }

  // 5. Rolling 24h daily cap & per-trade cap
  const rollingUsed = Number.isFinite(portfolio.rolling24hUsd)
    ? Math.max(0, portfolio.rolling24hUsd)
    : 0;
  const remainingDailyUsd = Math.max(0, config.maxDailyUsd - rollingUsed);
  if (remainingDailyUsd <= 0) {
    return makeHoldResult(decision, true, ['DAILY_CAP_REACHED'], false, 'DAILY_CAP_REACHED');
  }

  if (!Number.isFinite(config.maxTradeUsd) || config.maxTradeUsd <= 0) {
    return makeHoldResult(decision, true, ['MAX_TRADE_CAP'], false, 'MAX_TRADE_CAP');
  }

  const clampReasons: string[] = [];
  let amountUsd = decision.amountUsd;

  if (amountUsd > config.maxTradeUsd) {
    amountUsd = config.maxTradeUsd;
    clampReasons.push('MAX_TRADE_CAP');
  }
  if (amountUsd > remainingDailyUsd) {
    amountUsd = remainingDailyUsd;
    clampReasons.push('DAILY_CAP_CLAMP');
  }

  // 6. Validate prices for USD valuation, band check, and raw floor math
  const oraclePrice8 = parseDecimalToScale8(snapshot.oracle.priceUsdc);
  const spotPriceUsdc = Number(snapshot.pool.spot);
  const hbarUsdRaw = parsePositiveBigInt(snapshot.oracle.hbarUsd.answer);
  const usdcUsdRaw = parsePositiveBigInt(snapshot.oracle.usdcUsd.answer);

  const hbarUsd = hbarUsdRaw > 0n ? Number(hbarUsdRaw) / 1e8 : Number(snapshot.oracle.priceUsdc);
  const usdcUsd = usdcUsdRaw > 0n ? Number(usdcUsdRaw) / 1e8 : 1;

  if (
    oraclePrice8 <= 0n ||
    !Number.isFinite(spotPriceUsdc) ||
    spotPriceUsdc <= 0 ||
    !Number.isFinite(hbarUsd) ||
    hbarUsd <= 0 ||
    !Number.isFinite(usdcUsd) ||
    usdcUsd <= 0
  ) {
    return makeHoldResult(decision, true, ['INVALID_PRICE_DATA'], false, 'INVALID_PRICE_DATA');
  }

  // 7. Portfolio balances & 20%–80% HBAR allocation band enforcement
  const hbarBalanceRaw = portfolio.hbarBalanceRaw > 0n ? portfolio.hbarBalanceRaw : 0n;
  const usdcBalanceRaw = portfolio.usdcBalanceRaw > 0n ? portfolio.usdcBalanceRaw : 0n;
  const hbarValueUsd = (Number(hbarBalanceRaw) / 1e8) * hbarUsd;
  const usdcValueUsd = (Number(usdcBalanceRaw) / 1e6) * usdcUsd;
  const totalValueUsd = hbarValueUsd + usdcValueUsd;

  const availableInputUsd = decision.sellHbar ? hbarValueUsd : usdcValueUsd;
  if (totalValueUsd <= 0 || availableInputUsd < MIN_TRADE_USD) {
    clampReasons.push('INSUFFICIENT_BALANCE');
    return makeHoldResult(decision, true, clampReasons, false, 'INSUFFICIENT_BALANCE');
  }

  const maxBandTradeUsd = decision.sellHbar
    ? hbarValueUsd - MIN_HBAR_SHARE * totalValueUsd
    : MAX_HBAR_SHARE * totalValueUsd - hbarValueUsd;

  if (maxBandTradeUsd <= 0) {
    clampReasons.push('BAND_LIMIT');
    return makeHoldResult(decision, true, clampReasons, false, 'BAND_LIMIT');
  }
  if (amountUsd > maxBandTradeUsd) {
    amountUsd = maxBandTradeUsd;
    clampReasons.push('BAND_LIMIT');
  }

  // 8. Clamp to available input token balance
  if (amountUsd > availableInputUsd) {
    amountUsd = availableInputUsd;
    clampReasons.push('INSUFFICIENT_BALANCE');
  }

  // Floor at 6 decimals so rounding never pushes above caps or balance
  amountUsd = Math.floor(amountUsd * 1_000_000) / 1_000_000;

  if (amountUsd < MIN_TRADE_USD) {
    if (clampReasons.length === 0) {
      clampReasons.push('INSUFFICIENT_BALANCE');
    }
    const primaryReason = clampReasons[clampReasons.length - 1] ?? 'INSUFFICIENT_BALANCE';
    return makeHoldResult(decision, true, clampReasons, false, primaryReason);
  }

  // 9. Exact integer raw input amount (floor division so on-chain USD check never exceeds caps)
  const amountUsd8 = parseDecimalToScale8(amountUsd.toFixed(6));
  let amountInRaw: bigint;
  if (decision.sellHbar) {
    const computed =
      hbarUsdRaw > 0n
        ? (amountUsd8 * 100_000_000n) / hbarUsdRaw
        : BigInt(Math.floor((amountUsd / hbarUsd) * 1e8));
    amountInRaw = computed > hbarBalanceRaw ? hbarBalanceRaw : computed;
  } else {
    const computed =
      usdcUsdRaw > 0n
        ? (amountUsd8 * 1_000_000n) / usdcUsdRaw
        : BigInt(Math.floor((amountUsd / usdcUsd) * 1e6));
    amountInRaw = computed > usdcBalanceRaw ? usdcBalanceRaw : computed;
  }

  if (amountInRaw <= 0n) {
    clampReasons.push('INSUFFICIENT_BALANCE');
    return makeHoldResult(decision, true, clampReasons, false, 'INSUFFICIENT_BALANCE');
  }

  // Match AssayGuard.sol ceil-division USD floor check so dust trades do not revert on-chain.
  const tradeFeedRaw = decision.sellHbar ? hbarUsdRaw : usdcUsdRaw;
  const tradeScale = decision.sellHbar ? 100_000_000n : 1_000_000n;
  if (tradeFeedRaw > 0n) {
    const numerator = amountInRaw * tradeFeedRaw;
    const tradeUsd8 = numerator / tradeScale + (numerator % tradeScale !== 0n ? 1n : 0n);
    if (tradeUsd8 < MIN_TRADE_USD_8) {
      if (clampReasons.length === 0) {
        clampReasons.push('INSUFFICIENT_BALANCE');
      }
      const primaryReason = clampReasons[clampReasons.length - 1] ?? 'INSUFFICIENT_BALANCE';
      return makeHoldResult(decision, true, clampReasons, false, primaryReason);
    }
  }

  // 10. Spot-based expected output (minus 15 bps pool fee & 30 bps slippage) and oracle floor
  const { expectedOutRaw, minOutQuoteRaw } = computeSpotExpectedOut(
    decision.sellHbar,
    amountInRaw,
    spotPriceUsdc,
    POOL_FEE_BPS,
    QUOTE_SLIPPAGE_BPS,
  );
  const oracleFloorRaw = decision.sellHbar
    ? computeMinOutSellHbar(amountInRaw, oraclePrice8, config.guardFloorBps)
    : computeMinOutBuyHbar(amountInRaw, oraclePrice8, config.guardFloorBps);
  const effectiveMinOutRaw = minOutQuoteRaw > oracleFloorRaw ? minOutQuoteRaw : oracleFloorRaw;

  const clamped = clampReasons.length > 0;
  const safeReason = sanitizeReasonText(decision.reason);
  return {
    original: decision,
    final: {
      action: decision.action,
      sellHbar: decision.sellHbar,
      amountUsd,
      reason: (clamped
        ? `${clampReasons.join('; ')}: ${safeReason}`
        : safeReason
      ).slice(0, MAX_REASON_CHARS),
    },
    clamped,
    clampReasons,
    amountInRaw,
    expectedOutRaw,
    minOutQuoteRaw,
    oracleFloorRaw,
    effectiveMinOutRaw,
    shouldStopLoop: false,
  };
}
