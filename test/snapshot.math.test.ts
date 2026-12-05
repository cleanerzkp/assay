import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeGapBps,
  computeMeanTick,
  computeMinOutBuyHbar,
  computeMinOutSellHbar,
  computeOraclePriceUsdc,
  computeSpotExpectedOut,
  evaluateTradeCheck,
  evaluateVerdict,
  formatFixed,
  parseDecimalToRaw,
  tickToUsdPerHbar,
} from '../src/snapshot/math.js';
import type { ChainlinkReading, SnapshotPayload, ThirdSourceReading } from '../src/types.js';

const DEFAULT_THRESHOLDS = {
  warnGapBps: 100,
  haltGapBps: 250,
  staleFeedMaxAgeSec: 25 * 3600,
  thirdStaleMaxAgeSec: 5 * 60,
} as const;

const NOW = 1_764_850_000;

function makeFeed(overrides: Partial<ChainlinkReading> = {}): ChainlinkReading {
  return {
    roundId: '18446744073709551617',
    answer: '5274889',
    updatedAt: NOW - 120,
    minAnswer: '100000',
    maxAnswer: '10000000000',
    ...overrides,
  };
}

function makeUsdcFeed(overrides: Partial<ChainlinkReading> = {}): ChainlinkReading {
  return {
    roundId: '36893488147419103233',
    answer: '100000000',
    updatedAt: NOW - 3600,
    minAnswer: '95000000',
    maxAnswer: '105000000',
    ...overrides,
  };
}

function makeThird(overrides: Partial<ThirdSourceReading> = {}): ThirdSourceReading {
  return {
    source: 'supra:HBAR/USDT',
    pairId: '75',
    price: '0.05275000',
    time: NOW - 30,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<SnapshotPayload> = {}): SnapshotPayload {
  return {
    v: 2,
    id: 'assay-000001',
    asset: 'HBAR',
    ts: NOW,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: makeFeed(),
      usdcUsd: makeUsdcFeed(),
      priceUsdc: '0.05274889',
    },
    pool: {
      id: '0.0.3964804',
      block: 80_000_000,
      windowSec: 1800,
      meanTick: 75_487,
      twap: '0.05275046',
      spot: '0.05275046',
      spotTick: 75_487,
    },
    third: makeThird(),
    gapBps: {
      oraclePool: 0,
      oracleThird: 0,
      poolThird: 0,
    },
    ...overrides,
  };
}

describe('snapshot math', () => {
  describe('formatFixed and parseDecimalToRaw', () => {
    it('round-trips fixed-point decimals cleanly', () => {
      expect(formatFixed(5_274_889n, 8)).toBe('0.05274889');
      expect(formatFixed(52_063_154n, 6)).toBe('52.063154');
      expect(formatFixed(100_000_000n, 8)).toBe('1.00000000');
      expect(parseDecimalToRaw('0.05274889', 8)).toBe(5_274_889n);
      expect(parseDecimalToRaw('52.063154', 6)).toBe(52_063_154n);
      expect(parseDecimalToRaw('100', 6)).toBe(100_000_000n);
    });
  });

  describe('computeGapBps', () => {
    it('matches the USDC $0.98 depeg example (~202 bps)', () => {
      expect(computeGapBps(1.0, 0.98)).toBe(202);
      expect(computeGapBps(0.98, 1.0)).toBe(202);
    });

    it('rejects non-positive or non-finite inputs', () => {
      expect(() => computeGapBps(0, 1)).toThrow(RangeError);
      expect(() => computeGapBps(1, -0.05)).toThrow(RangeError);
      expect(() => computeGapBps(Number.NaN, 1)).toThrow(RangeError);
      expect(() => computeGapBps(Number.POSITIVE_INFINITY, 1)).toThrow(RangeError);
    });

    it('property: symmetric, non-negative, and zero on equal inputs', () => {
      fc.assert(
        fc.property(
          fc.double({ min: 1e-4, max: 1e4, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1e-4, max: 1e4, noNaN: true, noDefaultInfinity: true }),
          (a, b) => {
            const ab = computeGapBps(a, b);
            const ba = computeGapBps(b, a);
            expect(ab).toBe(ba);
            expect(ab).toBeGreaterThanOrEqual(0);
            expect(computeGapBps(a, a)).toBe(0);
          },
        ),
        { numRuns: 300 },
      );
    });
  });

  describe('computeOraclePriceUsdc', () => {
    it('divides HBAR/USD by USDC/USD to normalize into pool USDC units', () => {
      const pegged = computeOraclePriceUsdc(5_274_889n, 100_000_000n);
      expect(pegged.priceRaw8).toBe(5_274_889n);
      expect(pegged.priceDecimal).toBe('0.05274889');
      expect(pegged.priceNumber).toBeCloseTo(0.05274889, 8);

      const depegged = computeOraclePriceUsdc(5_000_000n, 98_000_000n);
      expect(depegged.priceRaw8).toBe(5_102_040n);
      expect(depegged.priceDecimal).toBe('0.05102040');
    });

    it('rejects non-positive oracle answers', () => {
      expect(() => computeOraclePriceUsdc(0n, 100_000_000n)).toThrow(RangeError);
      expect(() => computeOraclePriceUsdc(5_000_000n, 0n)).toThrow(RangeError);
      expect(() => computeOraclePriceUsdc(-1n, 100_000_000n)).toThrow(RangeError);
    });
  });

  describe('computeMeanTick and tickToUsdPerHbar', () => {
    it('rounds negative tick deltas toward negative infinity (Uniswap OracleLibrary)', () => {
      expect(computeMeanTick(0n, 1800n, 1800)).toBe(1);
      expect(computeMeanTick(0n, 1799n, 1800)).toBe(0);
      expect(computeMeanTick(0n, -1n, 1800)).toBe(-1);
      expect(computeMeanTick(0n, -1800n, 1800)).toBe(-1);
      expect(computeMeanTick(0n, -1801n, 1800)).toBe(-2);
    });

    it('property: computeMeanTick always satisfies exact floor inequality', () => {
      fc.assert(
        fc.property(
          fc.bigInt({ min: -1_000_000_000_000n, max: 1_000_000_000_000n }),
          fc.bigInt({ min: -500_000_000n, max: 500_000_000n }),
          fc.integer({ min: 1, max: 7200 }),
          (tickCum0, delta, windowSec) => {
            const tickCum1 = tickCum0 + delta;
            const mean = BigInt(computeMeanTick(tickCum0, tickCum1, windowSec));
            const w = BigInt(windowSec);
            // Exact floor characterization: mean * w <= delta < (mean + 1) * w
            expect(mean * w <= delta).toBe(true);
            expect(delta < (mean + 1n) * w).toBe(true);
          },
        ),
        { numRuns: 300 },
      );
    });

    it('converts SaucerSwap tick to USDC per HBAR and decreases monotonically with tick', () => {
      expect(tickToUsdPerHbar(0)).toBe(100);
      expect(tickToUsdPerHbar(75_490)).toBeCloseTo(0.05268353, 6);

      fc.assert(
        fc.property(
          fc.integer({ min: -100_000, max: 200_000 }),
          fc.integer({ min: 1, max: 10_000 }),
          (tick, step) => {
            expect(tickToUsdPerHbar(tick + step)).toBeLessThan(tickToUsdPerHbar(tick));
          },
        ),
        { numRuns: 200 },
      );
    });
  });

  describe('minimum output oracle floors and spot expected output', () => {
    it('matches the build-spec worked example exactly: 1000 WHBAR at $0.05274889, 130 bps -> 52.063154 USDC', () => {
      const minOut = computeMinOutSellHbar(1000_00000000n, 5_274_889n, 130);
      expect(minOut).toBe(52_063154n);
    });

    it('computes buy-HBAR oracle floor with exact token decimal scaling', () => {
      const minOut = computeMinOutBuyHbar(52_748890n, 5_274_889n, 130);
      // 52.748890 USDC at 0.05274889 USDC/HBAR = 1000 HBAR -> minus 130 bps = 987 HBAR
      expect(minOut).toBe(987_00000000n);
    });

    it('property: oracle floors are monotonic in amount, price, and floorBps', () => {
      fc.assert(
        fc.property(
          fc.bigInt({ min: 1n, max: 100_000_000_000_000n }),
          fc.bigInt({ min: 1n, max: 100_000_000_000n }),
          fc.bigInt({ min: 10_000n, max: 100_000_000_000n }),
          fc.integer({ min: 0, max: 2000 }),
          fc.integer({ min: 0, max: 2000 }),
          (amt, extraAmt, price8, bpsA, bpsB) => {
            const lowBps = Math.min(bpsA, bpsB);
            const highBps = Math.max(bpsA, bpsB);

            // Sell HBAR: non-decreasing in amount, non-increasing in floorBps
            expect(computeMinOutSellHbar(amt + extraAmt, price8, lowBps)).toBeGreaterThanOrEqual(
              computeMinOutSellHbar(amt, price8, lowBps),
            );
            expect(computeMinOutSellHbar(amt, price8, lowBps)).toBeGreaterThanOrEqual(
              computeMinOutSellHbar(amt, price8, highBps),
            );

            // Buy HBAR: non-decreasing in amount, non-increasing in floorBps
            expect(computeMinOutBuyHbar(amt + extraAmt, price8, lowBps)).toBeGreaterThanOrEqual(
              computeMinOutBuyHbar(amt, price8, lowBps),
            );
            expect(computeMinOutBuyHbar(amt, price8, lowBps)).toBeGreaterThanOrEqual(
              computeMinOutBuyHbar(amt, price8, highBps),
            );
          },
        ),
        { numRuns: 250 },
      );
    });

    it('computes spot expected output (minus 15 bps fee) and minOutQuote (minus 30 bps slippage)', () => {
      const sell = computeSpotExpectedOut(true, 1000_00000000n, 0.05274889);
      expect(sell.expectedOutRaw).toBe(52_669766n);
      expect(sell.minOutQuoteRaw).toBe(52_511756n);
      expect(sell.minOutQuoteRaw).toBeLessThanOrEqual(sell.expectedOutRaw);

      const buy = computeSpotExpectedOut(false, 52_748890n, 0.05274889);
      expect(buy.expectedOutRaw).toBe(998_50000000n);
      expect(buy.minOutQuoteRaw).toBe(995_50450000n);
      expect(buy.minOutQuoteRaw).toBeLessThanOrEqual(buy.expectedOutRaw);

      expect(computeSpotExpectedOut(true, 0n, 0.05)).toEqual({
        expectedOutRaw: 0n,
        minOutQuoteRaw: 0n,
      });
    });
  });

  describe('evaluateVerdict', () => {
    it('returns OK when all gaps < 100 bps and all configured sources are fresh', () => {
      const verdict = evaluateVerdict({
        nowSec: NOW,
        hbarUsd: makeFeed(),
        usdcUsd: makeUsdcFeed(),
        twapAvailable: true,
        gapBps: { oraclePool: 13, oracleThird: 11, poolThird: 8 },
        oracleSpotGapBps: 10,
        third: makeThird(),
        thirdExpected: true,
        thresholds: DEFAULT_THRESHOLDS,
      });
      expect(verdict).toEqual({ status: 'ok', reason: 'OK' });
    });

    it('returns OK in explicit 2-source mode when third source is disabled', () => {
      const verdict = evaluateVerdict({
        nowSec: NOW,
        hbarUsd: makeFeed(),
        usdcUsd: makeUsdcFeed(),
        twapAvailable: true,
        gapBps: { oraclePool: 25, oracleThird: null, poolThird: null },
        oracleSpotGapBps: 20,
        third: null,
        thirdExpected: false,
        thresholds: DEFAULT_THRESHOLDS,
      });
      expect(verdict).toEqual({ status: 'ok', reason: 'OK' });
    });

    it('halts with STALE_ORACLE on missing, zero, future, or >25h stale feeds independently', () => {
      // HBAR/USD stale (>25h)
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed({ updatedAt: NOW - 25 * 3600 - 1 }),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 5,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'STALE_ORACLE' });

      // USDC/USD stale (>25h) while HBAR/USD fresh
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed({ updatedAt: NOW - 25 * 3600 - 1 }),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 5,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'STALE_ORACLE' });

      // Zero answer
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed({ answer: '0' }),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 5,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'STALE_ORACLE' });

      // Future timestamp beyond 60s skew
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed({ updatedAt: NOW + 61 }),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 5,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'STALE_ORACLE' });
    });

    it('halts with BOUND_HIT when USDC/USD hits $1.05 maxAnswer or minAnswer', () => {
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed({ answer: '105000000', maxAnswer: '105000000' }),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 5,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'BOUND_HIT' });

      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed({ answer: '100000', minAnswer: '100000' }),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 5,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'BOUND_HIT' });
    });

    it('halts with TWAP_UNAVAILABLE when observe() failed', () => {
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: false,
          gapBps: { oraclePool: 0, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 10,
          third: null,
          thirdExpected: false,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'TWAP_UNAVAILABLE' });
    });

    it('halts with GAP_HALT at >= 250 bps even if spot agrees', () => {
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 250, oracleThird: 10, poolThird: 245 },
          oracleSpotGapBps: 5,
          third: makeThird(),
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'GAP_HALT' });
    });

    it('classifies TWAP_LAG when oracle and spot agree but TWAP lags in [100, 250) bps', () => {
      const gapOracleTwap = computeGapBps(0.051, 0.050165); // ~165 bps per build-spec
      expect(gapOracleTwap).toBe(165);

      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: gapOracleTwap, oracleThird: 12, poolThird: 160 },
          oracleSpotGapBps: 8,
          third: makeThird(),
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'warn', reason: 'TWAP_LAG' });
    });

    it('classifies GAP_WARN when gap is in [100, 250) bps and spot also disagrees', () => {
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 140, oracleThird: 20, poolThird: 130 },
          oracleSpotGapBps: 135,
          third: makeThird(),
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'warn', reason: 'GAP_WARN' });
    });

    it('warns with THIRD_STALE when third source is expected but missing or >5m old', () => {
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 15, oracleThird: null, poolThird: null },
          oracleSpotGapBps: 10,
          third: null,
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'warn', reason: 'THIRD_STALE' });

      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 15, oracleThird: 12, poolThird: 10 },
          oracleSpotGapBps: 10,
          third: makeThird({ time: NOW - 301 }),
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'warn', reason: 'THIRD_STALE' });
    });

    it('warns THIRD_STALE instead of GAP_HALT when stale or zero-timestamp optional Supra diverges while primary sources agree', () => {
      for (const badThirdTime of [NOW - 7200, 0]) {
        expect(
          evaluateVerdict({
            nowSec: NOW,
            hbarUsd: makeFeed(),
            usdcUsd: makeUsdcFeed(),
            twapAvailable: true,
            gapBps: { oraclePool: 5, oracleThird: 300, poolThird: 298 },
            oracleSpotGapBps: 5,
            third: makeThird({ time: badThirdTime }),
            thirdExpected: true,
            thresholds: DEFAULT_THRESHOLDS,
          }),
        ).toEqual({ status: 'warn', reason: 'THIRD_STALE' });
      }

      // Fresh Supra diverging >= 250 bps still triggers GAP_HALT
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 5, oracleThird: 300, poolThird: 298 },
          oracleSpotGapBps: 5,
          third: makeThird({ time: NOW - 30 }),
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'GAP_HALT' });

      // Primary oracle-pool >= 250 bps still halts even if optional Supra is stale
      expect(
        evaluateVerdict({
          nowSec: NOW,
          hbarUsd: makeFeed(),
          usdcUsd: makeUsdcFeed(),
          twapAvailable: true,
          gapBps: { oraclePool: 260, oracleThird: 300, poolThird: 40 },
          oracleSpotGapBps: 260,
          third: makeThird({ time: NOW - 7200 }),
          thirdExpected: true,
          thresholds: DEFAULT_THRESHOLDS,
        }),
      ).toEqual({ status: 'halt', reason: 'GAP_HALT' });
    });
  });

  describe('evaluateTradeCheck', () => {
    const guardCfg = {
      guardMaxGapBps: 150,
      guardFloorBps: 130,
      maxTradeUsd: 10,
    };

    it('passes a valid small trade and returns max(minOutQuote, oracleFloor)', () => {
      const snapshot = makeSnapshot();
      const res = evaluateTradeCheck(snapshot, { sellHbar: true, amountIn: 100 }, guardCfg);

      expect(res.wouldGuardPass).toBe(true);
      expect(res.blockReason).toBeNull();
      expect(res.amountInRaw).toBe('10000000000');
      expect(res.tradeValueUsd).toBeCloseTo(5.274889, 5);
      expect(BigInt(res.effectiveMinOutRaw)).toBe(
        BigInt(res.minOutQuoteRaw) > BigInt(res.oracleFloorRaw)
          ? BigInt(res.minOutQuoteRaw)
          : BigInt(res.oracleFloorRaw),
      );
    });

    it('blocks when gap exceeds guardMaxGapBps, trade exceeds maxTradeUsd, or snapshot is halted', () => {
      const wideGap = evaluateTradeCheck(
        makeSnapshot({
          status: 'warn',
          reason: 'GAP_WARN',
          gapBps: { oraclePool: 165, oracleThird: null, poolThird: null },
        }),
        { sellHbar: true, amountIn: 50 },
        guardCfg,
      );
      expect(wideGap.wouldGuardPass).toBe(false);
      expect(wideGap.blockReason).toContain('GapTooWide');

      const oversized = evaluateTradeCheck(
        makeSnapshot(),
        { sellHbar: true, amountIn: 1000 },
        guardCfg,
      );
      expect(oversized.wouldGuardPass).toBe(false);
      expect(oversized.blockReason).toContain('SizeLimit');

      const halted = evaluateTradeCheck(
        makeSnapshot({ status: 'halt', reason: 'STALE_ORACLE' }),
        { sellHbar: true, amountIn: 50 },
        guardCfg,
      );
      expect(halted.wouldGuardPass).toBe(false);
      expect(halted.blockReason).toContain('STALE_ORACLE');

      // Below $0.50 minimum trade size matches AssayGuard.sol DustTrade() revert
      const dustSell = evaluateTradeCheck(
        makeSnapshot(),
        { sellHbar: true, amountIn: 1 },
        guardCfg,
      );
      expect(dustSell.wouldGuardPass).toBe(false);
      expect(dustSell.blockReason).toContain('DustTrade');

      const dustBuy = evaluateTradeCheck(
        makeSnapshot(),
        { sellHbar: false, amountIn: 0.1 },
        guardCfg,
      );
      expect(dustBuy.wouldGuardPass).toBe(false);
      expect(dustBuy.blockReason).toContain('DustTrade');
    });
  });
});
