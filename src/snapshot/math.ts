import type {
  AssayConfig,
  ChainlinkReading,
  GapBps,
  ReasonCode,
  SnapshotPayload,
  ThirdSourceReading,
  TradeCheckRequest,
  TradeCheckResult,
  VerdictStatus,
} from '../types.js';

const BPS_DENOMINATOR = 10_000n;
const ORACLE_PRICE_SCALE = 100_000_000n; // 1e8
const SELL_HBAR_FLOOR_DIVISOR = 100_000_000_000_000n; // 1e14
const BUY_HBAR_FLOOR_NUMERATOR_SCALE = 1_000_000n; // 1e6
const SPOT_PRICE_SCALE = 1_000_000_000_000n; // 1e12
const SPOT_SELL_DIVISOR = 1_000_000_000_000_000_000n; // 1e18 (1e12 price * 1e2 dec diff * 1e4 bps)
const SPOT_BUY_NUMERATOR_SCALE = 10_000_000_000n; // 1e10 (1e12 price * 1e2 dec diff / 1e4 bps)
const FUTURE_TIMESTAMP_SKEW_SEC = 60;
const MIN_TRADE_USD = 0.5; // Matches AssayGuard.MIN_TRADE_USD (5e7 = $0.50)

export interface OraclePriceResult {
  priceRaw8: bigint;
  priceDecimal: string;
  priceNumber: number;
}

export interface SpotExpectedOutResult {
  expectedOutRaw: bigint;
  minOutQuoteRaw: bigint;
}

export interface EvaluateVerdictInput {
  nowSec: number;
  hbarUsd: ChainlinkReading | null;
  usdcUsd: ChainlinkReading | null;
  twapAvailable: boolean;
  gapBps: GapBps;
  oracleSpotGapBps: number | null;
  third: ThirdSourceReading | null;
  /** True when an optional third source (e.g. Supra) is configured/expected. */
  thirdExpected: boolean;
  thresholds: Pick<
    AssayConfig,
    'warnGapBps' | 'haltGapBps' | 'staleFeedMaxAgeSec' | 'thirdStaleMaxAgeSec'
  >;
}

export interface VerdictResult {
  status: VerdictStatus;
  reason: ReasonCode;
}

/** Formats a scaled integer into a fixed-decimal string without float rounding loss. */
export function formatFixed(raw: bigint, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(`decimals must be a non-negative integer, got ${decimals}`);
  }
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  if (decimals === 0) {
    return `${negative ? '-' : ''}${abs.toString()}`;
  }
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

/** Parses a plain decimal string into scaled bigint units (truncating excess fractional digits). */
export function parseDecimalToRaw(decimal: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(`decimals must be a non-negative integer, got ${decimals}`);
  }
  const trimmed = decimal.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid decimal string: "${decimal}"`);
  }
  const sign = match[1] ? -1n : 1n;
  const wholePart = match[2] ?? '0';
  const fracPart = match[3] ?? '';
  const paddedFrac = fracPart.slice(0, decimals).padEnd(decimals, '0');
  const combined = BigInt(`${wholePart}${paddedFrac}`);
  return sign * combined;
}

/** Symmetric midpoint basis-point gap: |a - b| / ((a + b) / 2) * 10_000. */
export function computeGapBps(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    throw new RangeError(`computeGapBps requires finite positive prices, got (${a}, ${b})`);
  }
  const mid = (a + b) / 2;
  return Math.round((Math.abs(a - b) / mid) * 10_000);
}

/** Converts 8-dec Chainlink HBAR/USD and USDC/USD answers into 8-dec USDC per HBAR. */
export function computeOraclePriceUsdc(hbarUsdRaw: bigint, usdcUsdRaw: bigint): OraclePriceResult {
  if (hbarUsdRaw <= 0n || usdcUsdRaw <= 0n) {
    throw new RangeError(
      `Oracle answers must be positive, got hbarUsd=${hbarUsdRaw}, usdcUsd=${usdcUsdRaw}`,
    );
  }
  const priceRaw8 = (hbarUsdRaw * ORACLE_PRICE_SCALE) / usdcUsdRaw;
  const priceDecimal = formatFixed(priceRaw8, 8);
  return {
    priceRaw8,
    priceDecimal,
    priceNumber: Number(priceDecimal),
  };
}

/** Arithmetic mean tick rounded toward negative infinity (matches Uniswap V3 OracleLibrary). */
export function computeMeanTick(tickCum0: bigint, tickCum1: bigint, windowSec: number): number {
  if (!Number.isInteger(windowSec) || windowSec <= 0) {
    throw new RangeError(`windowSec must be a positive integer, got ${windowSec}`);
  }
  const w = BigInt(windowSec);
  const delta = tickCum1 - tickCum0;
  let mean = delta / w;
  if (delta < 0n && delta % w !== 0n) {
    mean -= 1n;
  }
  return Number(mean);
}

/** Converts SaucerSwap pool tick (token0=USDC 6 dec, token1=WHBAR 8 dec) to USDC per HBAR. */
export function tickToUsdPerHbar(tick: number): number {
  if (!Number.isFinite(tick)) {
    throw new RangeError(`tick must be finite, got ${tick}`);
  }
  return 100 / Math.pow(1.0001, tick);
}

/** Oracle minimum output (6-dec USDC) when selling 8-dec WHBAR. */
export function computeMinOutSellHbar(
  amountWhbarRaw: bigint,
  oraclePrice8: bigint,
  floorBps: number,
): bigint {
  if (amountWhbarRaw < 0n) {
    throw new RangeError(`amountWhbarRaw must be non-negative, got ${amountWhbarRaw}`);
  }
  if (oraclePrice8 <= 0n) {
    throw new RangeError(`oraclePrice8 must be positive, got ${oraclePrice8}`);
  }
  if (!Number.isInteger(floorBps) || floorBps < 0 || floorBps >= 10_000) {
    throw new RangeError(`floorBps must be an integer in [0, 9999], got ${floorBps}`);
  }
  if (amountWhbarRaw === 0n) return 0n;
  return (amountWhbarRaw * oraclePrice8 * BigInt(10_000 - floorBps)) / SELL_HBAR_FLOOR_DIVISOR;
}

/** Oracle minimum output (8-dec WHBAR) when buying WHBAR with 6-dec USDC. */
export function computeMinOutBuyHbar(
  amountUsdcRaw: bigint,
  oraclePrice8: bigint,
  floorBps: number,
): bigint {
  if (amountUsdcRaw < 0n) {
    throw new RangeError(`amountUsdcRaw must be non-negative, got ${amountUsdcRaw}`);
  }
  if (oraclePrice8 <= 0n) {
    throw new RangeError(`oraclePrice8 must be positive, got ${oraclePrice8}`);
  }
  if (!Number.isInteger(floorBps) || floorBps < 0 || floorBps >= 10_000) {
    throw new RangeError(`floorBps must be an integer in [0, 9999], got ${floorBps}`);
  }
  if (amountUsdcRaw === 0n) return 0n;
  return (
    (amountUsdcRaw * BUY_HBAR_FLOOR_NUMERATOR_SCALE * BigInt(10_000 - floorBps)) / oraclePrice8
  );
}

/** Computes expected output from slot0 spot price minus pool fee, plus quote floor minus slippage. */
export function computeSpotExpectedOut(
  sellHbar: boolean,
  amountInRaw: bigint,
  spotPriceUsdc: number,
  feeBps: number = 15,
  slippageBps: number = 30,
): SpotExpectedOutResult {
  if (amountInRaw < 0n) {
    throw new RangeError(`amountInRaw must be non-negative, got ${amountInRaw}`);
  }
  if (!Number.isFinite(spotPriceUsdc) || spotPriceUsdc <= 0) {
    throw new RangeError(`spotPriceUsdc must be finite and positive, got ${spotPriceUsdc}`);
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new RangeError(`feeBps must be an integer in [0, 9999], got ${feeBps}`);
  }
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps >= 10_000) {
    throw new RangeError(`slippageBps must be an integer in [0, 9999], got ${slippageBps}`);
  }
  if (amountInRaw === 0n) {
    return { expectedOutRaw: 0n, minOutQuoteRaw: 0n };
  }

  const feeFactor = BigInt(10_000 - feeBps);
  const slippageFactor = BigInt(10_000 - slippageBps);
  const spotPrice12 = parseDecimalToRaw(spotPriceUsdc.toFixed(12), 12);

  let expectedOutRaw: bigint;
  if (spotPrice12 > 0n) {
    if (sellHbar) {
      expectedOutRaw = (amountInRaw * spotPrice12 * feeFactor) / SPOT_SELL_DIVISOR;
    } else {
      expectedOutRaw = (amountInRaw * SPOT_BUY_NUMERATOR_SCALE * feeFactor) / spotPrice12;
    }
  } else {
    const netFactor = (10_000 - feeBps) / 10_000;
    const rawOut = sellHbar
      ? (Number(amountInRaw) / 100) * spotPriceUsdc * netFactor
      : ((Number(amountInRaw) * 100) / spotPriceUsdc) * netFactor;
    expectedOutRaw = rawOut > 0 && Number.isFinite(rawOut) ? BigInt(Math.floor(rawOut)) : 0n;
  }

  const minOutQuoteRaw = (expectedOutRaw * slippageFactor) / BPS_DENOMINATOR;
  return { expectedOutRaw, minOutQuoteRaw };
}

function parseBigIntSafe(raw: string | undefined): bigint | null {
  if (raw === undefined) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

function isFeedStaleOrInvalid(
  feed: ChainlinkReading | null,
  nowSec: number,
  maxAgeSec: number,
): boolean {
  if (!feed) return true;
  const answer = parseBigIntSafe(feed.answer);
  if (answer === null || answer <= 0n) return true;
  if (!Number.isFinite(feed.updatedAt) || feed.updatedAt <= 0) return true;
  if (feed.updatedAt > nowSec + FUTURE_TIMESTAMP_SKEW_SEC) return true;
  if (nowSec - feed.updatedAt > maxAgeSec) return true;
  return false;
}

function isFeedBoundHit(feed: ChainlinkReading): boolean {
  const answer = parseBigIntSafe(feed.answer);
  if (answer === null) return false;
  const minAnswer = parseBigIntSafe(feed.minAnswer);
  if (minAnswer !== null && answer <= minAnswer) return true;
  const maxAnswer = parseBigIntSafe(feed.maxAnswer);
  if (maxAnswer !== null && answer >= maxAnswer) return true;
  return false;
}

/** Evaluates snapshot status & reason code in exact Assay policy priority order. */
export function evaluateVerdict(input: EvaluateVerdictInput): VerdictResult {
  const {
    nowSec,
    hbarUsd,
    usdcUsd,
    twapAvailable,
    gapBps,
    oracleSpotGapBps,
    third,
    thirdExpected,
    thresholds,
  } = input;

  if (
    isFeedStaleOrInvalid(hbarUsd, nowSec, thresholds.staleFeedMaxAgeSec) ||
    isFeedStaleOrInvalid(usdcUsd, nowSec, thresholds.staleFeedMaxAgeSec)
  ) {
    return { status: 'halt', reason: 'STALE_ORACLE' };
  }

  if ((hbarUsd && isFeedBoundHit(hbarUsd)) || (usdcUsd && isFeedBoundHit(usdcUsd))) {
    return { status: 'halt', reason: 'BOUND_HIT' };
  }

  if (!twapAvailable) {
    return { status: 'halt', reason: 'TWAP_UNAVAILABLE' };
  }

  const thirdMissingWhenExpected = thirdExpected && third === null;
  const thirdStale =
    third !== null &&
    (!Number.isFinite(third.time) ||
      third.time <= 0 ||
      third.time > nowSec + FUTURE_TIMESTAMP_SKEW_SEC ||
      nowSec - third.time > thresholds.thirdStaleMaxAgeSec);

  const availableGaps: number[] = [gapBps.oraclePool];
  if (third !== null && !thirdStale) {
    if (gapBps.oracleThird !== null) availableGaps.push(gapBps.oracleThird);
    if (gapBps.poolThird !== null) availableGaps.push(gapBps.poolThird);
  }
  const worstGap = Math.max(...availableGaps);

  if (worstGap >= thresholds.haltGapBps) {
    return { status: 'halt', reason: 'GAP_HALT' };
  }

  if (
    gapBps.oraclePool >= thresholds.warnGapBps &&
    gapBps.oraclePool < thresholds.haltGapBps &&
    oracleSpotGapBps !== null &&
    oracleSpotGapBps < thresholds.warnGapBps
  ) {
    return { status: 'warn', reason: 'TWAP_LAG' };
  }

  if (worstGap >= thresholds.warnGapBps) {
    return { status: 'warn', reason: 'GAP_WARN' };
  }

  if (thirdMissingWhenExpected || thirdStale) {
    return { status: 'warn', reason: 'THIRD_STALE' };
  }

  return { status: 'ok', reason: 'OK' };
}

/** Simulates AssayGuard price, floor, gap, and size checks against a snapshot. */
export function evaluateTradeCheck(
  snapshot: SnapshotPayload,
  req: TradeCheckRequest,
  config: Pick<AssayConfig, 'guardMaxGapBps' | 'guardFloorBps' | 'maxTradeUsd'>,
): TradeCheckResult {
  const { sellHbar, amountIn } = req;
  const inDecimals = sellHbar ? 8 : 6;
  const outDecimals = sellHbar ? 6 : 8;

  const validAmount = Number.isFinite(amountIn) && amountIn > 0;
  const amountInRaw = validAmount ? parseDecimalToRaw(amountIn.toFixed(inDecimals), inDecimals) : 0n;

  const oraclePrice8 = (() => {
    try {
      return parseDecimalToRaw(snapshot.oracle.priceUsdc, 8);
    } catch {
      return 0n;
    }
  })();

  const spotPriceNum = Number(snapshot.pool.spot);
  const spotValid = Number.isFinite(spotPriceNum) && spotPriceNum > 0;

  const { expectedOutRaw, minOutQuoteRaw } =
    amountInRaw > 0n && spotValid
      ? computeSpotExpectedOut(sellHbar, amountInRaw, spotPriceNum)
      : { expectedOutRaw: 0n, minOutQuoteRaw: 0n };

  const oracleFloorRaw =
    amountInRaw > 0n && oraclePrice8 > 0n
      ? sellHbar
        ? computeMinOutSellHbar(amountInRaw, oraclePrice8, config.guardFloorBps)
        : computeMinOutBuyHbar(amountInRaw, oraclePrice8, config.guardFloorBps)
      : 0n;

  const effectiveMinOutRaw = minOutQuoteRaw > oracleFloorRaw ? minOutQuoteRaw : oracleFloorRaw;

  const hbarUsdNum = Number(parseBigIntSafe(snapshot.oracle.hbarUsd.answer) ?? 0n) / 1e8;
  const usdcUsdNum = Number(parseBigIntSafe(snapshot.oracle.usdcUsd.answer) ?? 0n) / 1e8;

  let tradeValueUsd = 0;
  if (amountInRaw > 0n) {
    if (sellHbar) {
      const unitUsd = hbarUsdNum > 0 ? hbarUsdNum : Number(snapshot.oracle.priceUsdc) || 0;
      tradeValueUsd = (Number(amountInRaw) / 1e8) * unitUsd;
    } else {
      const unitUsd = usdcUsdNum > 0 ? usdcUsdNum : 1;
      tradeValueUsd = (Number(amountInRaw) / 1e6) * unitUsd;
    }
  }

  let blockReason: string | null = null;
  if (!validAmount || amountInRaw <= 0n) {
    blockReason = 'Trade amount must be greater than zero';
  } else if (snapshot.status === 'halt') {
    blockReason = `Snapshot halted (${snapshot.reason})`;
  } else if (snapshot.gapBps.oraclePool > config.guardMaxGapBps) {
    blockReason = `Oracle-pool gap ${snapshot.gapBps.oraclePool} bps exceeds guard limit ${config.guardMaxGapBps} bps (GapTooWide)`;
  } else if (tradeValueUsd < MIN_TRADE_USD) {
    blockReason = `Trade value $${tradeValueUsd.toFixed(2)} is below minimum $${MIN_TRADE_USD.toFixed(2)} (DustTrade)`;
  } else if (tradeValueUsd > config.maxTradeUsd) {
    blockReason = `Trade value $${tradeValueUsd.toFixed(2)} exceeds maxTradeUsd $${config.maxTradeUsd.toFixed(2)} (SizeLimit)`;
  }

  const wouldGuardPass =
    blockReason === null &&
    snapshot.status !== 'halt' &&
    snapshot.gapBps.oraclePool <= config.guardMaxGapBps &&
    tradeValueUsd >= MIN_TRADE_USD &&
    tradeValueUsd <= config.maxTradeUsd &&
    validAmount &&
    amountInRaw > 0n;

  return {
    sellHbar,
    amountInHuman: amountIn,
    amountInRaw: amountInRaw.toString(),
    snapshotId: snapshot.id,
    status: snapshot.status,
    reason: snapshot.reason,
    gapBps: snapshot.gapBps.oraclePool,
    maxGapBps: config.guardMaxGapBps,
    oraclePriceUsdc: snapshot.oracle.priceUsdc,
    spotPriceUsdc: snapshot.pool.spot,
    expectedOutRaw: expectedOutRaw.toString(),
    expectedOutHuman: formatFixed(expectedOutRaw, outDecimals),
    minOutQuoteRaw: minOutQuoteRaw.toString(),
    oracleFloorRaw: oracleFloorRaw.toString(),
    effectiveMinOutRaw: effectiveMinOutRaw.toString(),
    effectiveMinOutHuman: formatFixed(effectiveMinOutRaw, outDecimals),
    tradeValueUsd,
    maxTradeUsd: config.maxTradeUsd,
    wouldGuardPass,
    blockReason,
  };
}
