import { describe, expect, it } from 'vitest';
import { clampDecision, type ClampConfig } from '../src/agent/index.js';
import type { AgentDecision, PortfolioState, SignedSnapshot } from '../src/types.js';

const BASE_CONFIG: ClampConfig = {
  maxTradeUsd: 10,
  maxDailyUsd: 30,
  guardFloorBps: 130,
};

function makeSnapshot(overrides: Partial<SignedSnapshot> = {}): SignedSnapshot {
  return {
    v: 2,
    id: 'assay-000001',
    asset: 'HBAR',
    ts: 1_765_000_000,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: {
        roundId: '1000',
        answer: '5274889', // $0.05274889
        updatedAt: 1_764_999_900,
      },
      usdcUsd: {
        roundId: '2000',
        answer: '100000000', // $1.00000000
        updatedAt: 1_764_999_000,
      },
      priceUsdc: '0.05274889',
    },
    pool: {
      id: '0.0.3964804',
      block: 12_345_678,
      windowSec: 1800,
      meanTick: 75488,
      twap: '0.05274000',
      spot: '0.05274889',
      spotTick: 75486,
    },
    third: null,
    gapBps: {
      oraclePool: 2,
      oracleThird: null,
      poolThird: null,
    },
    sig: '0x1234',
    signer: '0x1111111111111111111111111111111111111111',
    digest: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ...overrides,
  };
}

function makePortfolio(overrides: Partial<PortfolioState> = {}): PortfolioState {
  // Default: ~$52.75 WHBAR (1,000 WHBAR) + $50.00 USDC = ~$102.75 total (~51.3% HBAR)
  return {
    hbarBalanceRaw: 1_000_00000000n,
    usdcBalanceRaw: 50_000000n,
    runwayDays: 30,
    rolling24hUsd: 0,
    ...overrides,
  };
}

function makeDecision(overrides: Partial<AgentDecision> = {}): AgentDecision {
  return {
    action: 'rebalance',
    sellHbar: true,
    amountUsd: 5,
    reason: 'Trim HBAR exposure back toward 50/50 target.',
    ...overrides,
  };
}

describe('clampDecision', () => {
  it('forces hold on warn and halt snapshots with SNAPSHOT_NOT_OK', () => {
    for (const status of ['warn', 'halt'] as const) {
      const result = clampDecision(
        makeDecision({ action: 'rebalance', sellHbar: true, amountUsd: 5 }),
        makeSnapshot({ status, reason: status === 'warn' ? 'GAP_WARN' : 'GAP_HALT' }),
        makePortfolio(),
        BASE_CONFIG,
      );

      expect(result.final.action).toBe('hold');
      expect(result.final.amountUsd).toBe(0);
      expect(result.amountInRaw).toBe(0n);
      expect(result.clamped).toBe(true);
      expect(result.clampReasons).toContain('SNAPSHOT_NOT_OK');
      expect(result.shouldStopLoop).toBe(false);
    }
  });

  it('pauses trading when runwayDays < 7 without stopping the loop', () => {
    const result = clampDecision(
      makeDecision({ action: 'rebalance', amountUsd: 5 }),
      makeSnapshot(),
      makePortfolio({ runwayDays: 6.5 }),
      BASE_CONFIG,
    );

    expect(result.final.action).toBe('hold');
    expect(result.final.amountUsd).toBe(0);
    expect(result.clampReasons).toContain('RUNWAY_LOW_PAUSE_TRADING');
    expect(result.shouldStopLoop).toBe(false);
  });

  it('forces hold and signals shouldStopLoop=true when runwayDays < 2', () => {
    const result = clampDecision(
      makeDecision({ action: 'reduce', sellHbar: true, amountUsd: 8 }),
      makeSnapshot(),
      makePortfolio({ runwayDays: 1.5 }),
      BASE_CONFIG,
    );

    expect(result.final.action).toBe('hold');
    expect(result.final.amountUsd).toBe(0);
    expect(result.clampReasons).toContain('RUNWAY_CRITICAL_STOP');
    expect(result.shouldStopLoop).toBe(true);
  });

  it('passes through model hold decisions cleanly without clamping', () => {
    const result = clampDecision(
      makeDecision({ action: 'hold', sellHbar: false, amountUsd: 0, reason: 'Balanced float' }),
      makeSnapshot(),
      makePortfolio(),
      BASE_CONFIG,
    );

    expect(result.final.action).toBe('hold');
    expect(result.final.amountUsd).toBe(0);
    expect(result.clamped).toBe(false);
    expect(result.clampReasons).toEqual([]);
    expect(result.shouldStopLoop).toBe(false);
  });

  it('clamps proposed size to maxTradeUsd and remaining rolling 24h cap', () => {
    const perTradeClamped = clampDecision(
      makeDecision({ amountUsd: 25 }),
      makeSnapshot(),
      makePortfolio({ rolling24hUsd: 0 }),
      { maxTradeUsd: 10, maxDailyUsd: 30, guardFloorBps: 130 },
    );
    expect(perTradeClamped.final.action).toBe('rebalance');
    expect(perTradeClamped.final.amountUsd).toBe(10);
    expect(perTradeClamped.clamped).toBe(true);
    expect(perTradeClamped.clampReasons).toContain('MAX_TRADE_CAP');

    const dailyClamped = clampDecision(
      makeDecision({ amountUsd: 9 }),
      makeSnapshot(),
      makePortfolio({ rolling24hUsd: 26 }),
      { maxTradeUsd: 10, maxDailyUsd: 30, guardFloorBps: 130 },
    );
    expect(dailyClamped.final.action).toBe('rebalance');
    expect(dailyClamped.final.amountUsd).toBe(4);
    expect(dailyClamped.clampReasons).toContain('DAILY_CAP_CLAMP');

    const dailyExhausted = clampDecision(
      makeDecision({ amountUsd: 5 }),
      makeSnapshot(),
      makePortfolio({ rolling24hUsd: 30 }),
      { maxTradeUsd: 10, maxDailyUsd: 30, guardFloorBps: 130 },
    );
    expect(dailyExhausted.final.action).toBe('hold');
    expect(dailyExhausted.final.amountUsd).toBe(0);
    expect(dailyExhausted.clampReasons).toContain('DAILY_CAP_REACHED');
  });

  it('enforces the 20%-80% HBAR allocation band on both sell and buy sides', () => {
    // Use $0.10/HBAR for exact mental arithmetic:
    // 1000 HBAR = $100, 100 USDC = $100 -> easy scaling
    const snap = makeSnapshot({
      oracle: {
        hbarUsd: { roundId: '1', answer: '10000000', updatedAt: 1_764_999_900 },
        usdcUsd: { roundId: '1', answer: '100000000', updatedAt: 1_764_999_900 },
        priceUsdc: '0.10000000',
      },
      pool: {
        id: '0.0.3964804',
        block: 100,
        windowSec: 1800,
        meanTick: 69081,
        twap: '0.10000000',
        spot: '0.10000000',
      },
    });
    const generousCaps: ClampConfig = { maxTradeUsd: 50, maxDailyUsd: 100, guardFloorBps: 130 };

    // 25% HBAR ($25 HBAR, $75 USDC, total $100): selling $10 must shrink to $5 (leaving 20% HBAR)
    const sellClamped = clampDecision(
      makeDecision({ sellHbar: true, amountUsd: 10 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 250_00000000n, usdcBalanceRaw: 75_000000n }),
      generousCaps,
    );
    expect(sellClamped.final.action).toBe('rebalance');
    expect(sellClamped.final.amountUsd).toBeCloseTo(5, 5);
    expect(sellClamped.clampReasons).toContain('BAND_LIMIT');

    // Already at 20% HBAR ($20 HBAR, $80 USDC): selling HBAR forces hold with BAND_LIMIT
    const sellBlocked = clampDecision(
      makeDecision({ sellHbar: true, amountUsd: 5 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 200_00000000n, usdcBalanceRaw: 80_000000n }),
      generousCaps,
    );
    expect(sellBlocked.final.action).toBe('hold');
    expect(sellBlocked.clampReasons).toContain('BAND_LIMIT');

    // 75% HBAR ($75 HBAR, $25 USDC, total $100): buying $10 HBAR must shrink to $5 (reaching 80%)
    const buyClamped = clampDecision(
      makeDecision({ sellHbar: false, amountUsd: 10 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 750_00000000n, usdcBalanceRaw: 25_000000n }),
      generousCaps,
    );
    expect(buyClamped.final.action).toBe('rebalance');
    expect(buyClamped.final.amountUsd).toBeCloseTo(5, 5);
    expect(buyClamped.clampReasons).toContain('BAND_LIMIT');

    // Already at 85% HBAR ($85 HBAR, $15 USDC): buying HBAR forces hold, selling HBAR is allowed
    const buyBlocked = clampDecision(
      makeDecision({ sellHbar: false, amountUsd: 5 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 850_00000000n, usdcBalanceRaw: 15_000000n }),
      generousCaps,
    );
    expect(buyBlocked.final.action).toBe('hold');
    expect(buyBlocked.clampReasons).toContain('BAND_LIMIT');

    const rebalanceBackIn = clampDecision(
      makeDecision({ sellHbar: true, amountUsd: 10 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 850_00000000n, usdcBalanceRaw: 15_000000n }),
      generousCaps,
    );
    expect(rebalanceBackIn.final.action).toBe('rebalance');
    expect(rebalanceBackIn.final.amountUsd).toBe(10);
    expect(rebalanceBackIn.clamped).toBe(false);
  });

  it('clamps to available balance and forces hold with INSUFFICIENT_BALANCE below $0.50', () => {
    const snap = makeSnapshot({
      oracle: {
        hbarUsd: { roundId: '1', answer: '10000000', updatedAt: 1_764_999_900 },
        usdcUsd: { roundId: '1', answer: '100000000', updatedAt: 1_764_999_900 },
        priceUsdc: '0.10000000',
      },
      pool: {
        id: '0.0.3964804',
        block: 100,
        windowSec: 1800,
        meanTick: 69081,
        twap: '0.10000000',
        spot: '0.10000000',
      },
    });

    // $0.30 USDC balance -> buying HBAR must force hold INSUFFICIENT_BALANCE
    const dustUsdc = clampDecision(
      makeDecision({ sellHbar: false, amountUsd: 5 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 5_00000000n, usdcBalanceRaw: 300_000n }),
      BASE_CONFIG,
    );
    expect(dustUsdc.final.action).toBe('hold');
    expect(dustUsdc.final.amountUsd).toBe(0);
    expect(dustUsdc.clampReasons).toContain('INSUFFICIENT_BALANCE');

    // $2.00 HBAR + $8.00 USDC (20% HBAR) vs $3.00 USDC + $1.00 HBAR (25% HBAR):
    // Buying HBAR: maxBandTradeUsd = 0.8*4 - 1 = $2.20, available USDC = $3.00 -> allowed up to $2.20
    // Buying HBAR with $1.50 HBAR and $1.50 USDC (total $3.00, 50% HBAR) when asking $5:
    // maxBandTradeUsd = 0.8*3 - 1.5 = $0.90 (band limits before balance).
    // Now test balance < band: $0.10 HBAR + $2.00 USDC (total $2.10, 4.76% HBAR):
    // maxBandTradeUsd = 0.8*2.10 - 0.10 = $1.58, available USDC = $2.00 -> band clamps.
    // Test 0 HBAR + $3.00 USDC (0% HBAR): maxBandTradeUsd = 0.8*3 = $2.40.
    // Test 100% HBAR ($3.00 HBAR + $0.00 USDC): selling $5 clamps to maxBandTradeUsd = $2.40 < $3.00.
    // Note: whenever share is inside [20%, 80%], maxBandTradeUsd <= 0.8 * total <= available,
    // EXCEPT when HBAR share < 20% and buying HBAR, or HBAR share > 80% and selling HBAR:
    // Example: $0.00 HBAR + $2.00 USDC -> actually maxBand = $1.60 < $2.00.
    // Example: $0.40 HBAR + $0.10 USDC -> availableInputUsd ($0.40) < $0.50 -> INSUFFICIENT_BALANCE.
    const dustHbar = clampDecision(
      makeDecision({ sellHbar: true, amountUsd: 2 }),
      snap,
      makePortfolio({ hbarBalanceRaw: 4_00000000n, usdcBalanceRaw: 100_000n }),
      BASE_CONFIG,
    );
    expect(dustHbar.final.action).toBe('hold');
    expect(dustHbar.clampReasons).toContain('INSUFFICIENT_BALANCE');
  });

  it('computes spot-based expectedOut, oracleFloor, and effectiveMinOut = max(minOutQuote, oracleFloor)', () => {
    // Worked example from spec: 1,000 WHBAR at oracle p = 0.05274889 with floorBps = 130
    // oracleFloorRaw = floor(1000e8 * 5274889 * 9870 / 1e14) = 52_063154n USDC (52.063154 USDC)
    const snapAtParity = makeSnapshot();
    const largePortfolio = makePortfolio({
      hbarBalanceRaw: 5_000_00000000n, // ~$263.74 HBAR
      usdcBalanceRaw: 250_000000n, // $250 USDC (~51% HBAR)
    });
    const exact1000WhbarUsd = 52.74889;

    const parityResult = clampDecision(
      makeDecision({ sellHbar: true, amountUsd: exact1000WhbarUsd }),
      snapAtParity,
      largePortfolio,
      { maxTradeUsd: 100, maxDailyUsd: 200, guardFloorBps: 130 },
    );

    expect(parityResult.final.action).toBe('rebalance');
    expect(parityResult.amountInRaw).toBe(1_000_00000000n);
    expect(parityResult.oracleFloorRaw).toBe(52_063154n);
    // Spot expected out = 1000 * 0.05274889 * (1 - 0.0015) = 52.669766 USDC
    expect(parityResult.expectedOutRaw).toBe(52_669766n);
    // minOutQuote = floor(52_669766 * 9970 / 10000) = 52.511756 USDC > oracleFloor (52.063154)
    expect(parityResult.minOutQuoteRaw).toBe(52_511756n);
    expect(parityResult.effectiveMinOutRaw).toBe(parityResult.minOutQuoteRaw);
    expect(parityResult.effectiveMinOutRaw).toBeGreaterThan(parityResult.oracleFloorRaw);

    // When slot0 spot dips ~1.8% below oracle, oracleFloor exceeds minOutQuote and wins!
    const snapSpotDipped = makeSnapshot({
      pool: {
        id: '0.0.3964804',
        block: 12_345_678,
        windowSec: 1800,
        meanTick: 75488,
        twap: '0.05274000',
        spot: '0.05180000',
      },
    });
    const dippedResult = clampDecision(
      makeDecision({ sellHbar: true, amountUsd: exact1000WhbarUsd }),
      snapSpotDipped,
      largePortfolio,
      { maxTradeUsd: 100, maxDailyUsd: 200, guardFloorBps: 130 },
    );
    expect(dippedResult.oracleFloorRaw).toBe(52_063154n);
    expect(dippedResult.minOutQuoteRaw).toBeLessThan(dippedResult.oracleFloorRaw);
    expect(dippedResult.effectiveMinOutRaw).toBe(dippedResult.oracleFloorRaw);

    // Buy-HBAR direction (USDC 6-dec -> WHBAR 8-dec)
    const buyResult = clampDecision(
      makeDecision({ sellHbar: false, amountUsd: 10 }),
      snapAtParity,
      largePortfolio,
      BASE_CONFIG,
    );
    expect(buyResult.final.action).toBe('rebalance');
    expect(buyResult.amountInRaw).toBe(10_000000n);
    expect(buyResult.expectedOutRaw).toBeGreaterThan(0n);
    expect(buyResult.oracleFloorRaw).toBeGreaterThan(0n);
    expect(buyResult.effectiveMinOutRaw).toBe(
      buyResult.minOutQuoteRaw > buyResult.oracleFloorRaw
        ? buyResult.minOutQuoteRaw
        : buyResult.oracleFloorRaw,
    );
  });

  it('fails closed on trade cooldown when wall clock steps backward behind lastTradeAtSec', () => {
    const snap = makeSnapshot({ ts: 1_765_000_000 });
    const result = clampDecision(
      makeDecision({ action: 'rebalance', sellHbar: true, amountUsd: 5 }),
      snap,
      makePortfolio({ lastTradeAtSec: 1_765_000_030 }), // 30s ahead due to backward NTP step
      { ...BASE_CONFIG, nowSec: 1_765_000_000, tradeCooldownSec: 1800 },
    );

    expect(result.final.action).toBe('hold');
    expect(result.clampReasons).toContain('TRADE_COOLDOWN');
  });

  it('clamps $0.50 buy-HBAR trades to hold when floor-rounded raw USDC falls below $0.50 on-chain dust floor', () => {
    const snap = makeSnapshot({
      oracle: {
        hbarUsd: {
          roundId: '1000',
          answer: '5274889',
          updatedAt: 1_764_999_900,
        },
        usdcUsd: {
          roundId: '2000',
          answer: '100050000', // $1.0005 -> floor(50_000_000 * 1e6 / 100_050_000) = 499_750n -> ceil USD8 = 49_999_988 < 5e7
          updatedAt: 1_764_999_000,
        },
        priceUsdc: '0.05272253',
      },
    });

    const dustClamped = clampDecision(
      makeDecision({ action: 'rebalance', sellHbar: false, amountUsd: 0.5 }),
      snap,
      makePortfolio(),
      BASE_CONFIG,
    );
    expect(dustClamped.final.action).toBe('hold');
    expect(dustClamped.clampReasons).toContain('INSUFFICIENT_BALANCE');

    const safeTrade = clampDecision(
      makeDecision({ action: 'rebalance', sellHbar: false, amountUsd: 0.51 }),
      snap,
      makePortfolio(),
      BASE_CONFIG,
    );
    expect(safeTrade.final.action).toBe('rebalance');
    const numerator = safeTrade.amountInRaw * 100_050_000n;
    const tradeUsd8 = numerator / 1_000_000n + (numerator % 1_000_000n !== 0n ? 1n : 0n);
    expect(tradeUsd8).toBeGreaterThanOrEqual(50_000_000n);
  });
});
