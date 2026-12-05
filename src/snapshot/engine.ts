import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { HEDERA_ADDRESSES } from '../config.js';
import type {
  AssayConfig,
  ChainlinkReading,
  IMirrorNodeClient,
  ReplayCheckResult,
  SignedSnapshot,
  SnapshotPayload,
  ThirdSourceReading,
} from '../types.js';
import {
  computeGapBps,
  computeMeanTick,
  computeOraclePriceUsdc,
  evaluateVerdict,
  formatFixed,
  tickToUsdPerHbar,
} from './math.js';
import { signSnapshotPayload, verifySnapshotSignature } from './signer.js';
import { validateSignedSnapshot } from './validate.js';

export const POOL_TWAP_WINDOW_SEC = 1800;

const ZERO_ADDRESS_LOWER = '0x0000000000000000000000000000000000000000';
const MAX_SUPRA_DECIMALS = 36n;
const SUPRA_MS_THRESHOLD = 1_000_000_000_000n;
const FUTURE_TIMESTAMP_SKEW_SEC = 60;

const ZERO_CHAINLINK_READING: ChainlinkReading = {
  roundId: '0',
  answer: '0',
  updatedAt: 0,
};

export const POOL_ABI = parseAbi([
  'function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
]);

export const CHAINLINK_ABI = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function aggregator() view returns (address)',
]);

export const AGGREGATOR_BOUNDS_ABI = parseAbi([
  'function minAnswer() view returns (int192)',
  'function maxAnswer() view returns (int192)',
]);

export const SUPRA_V2_ABI = parseAbi([
  'function getSvalue(uint256 _pairIndex) view returns ((uint256 round, uint256 decimals, uint256 time, uint256 price))',
]);

export interface BuildSnapshotOptions {
  config: Pick<
    AssayConfig,
    | 'network'
    | 'hederaChainId'
    | 'refereePrivateKey'
    | 'supraOracleAddress'
    | 'supraHbarUsdtPairId'
    | 'warnGapBps'
    | 'haltGapBps'
    | 'staleFeedMaxAgeSec'
    | 'thirdStaleMaxAgeSec'
  >;
  mirror: IMirrorNodeClient;
  nextId: string | (() => string);
  nowSec?: number;
  privateKey?: Hex;
}

export interface ReplaySnapshotOptions {
  config: Pick<AssayConfig, 'network' | 'hederaChainId'>;
  mirror: IMirrorNodeClient;
  expectedSigner?: Address | null;
}

interface PoolTwapRead {
  meanTick: number;
  twapNumber: number;
  twapDecimal: string;
}

interface PoolSlot0Read {
  spotTick: number;
  spotNumber: number;
  spotDecimal: string;
}

interface RawSupraRead {
  price: bigint;
  decimals: bigint;
  timeSec: number;
}

interface ConvertedThirdRead {
  reading: ThirdSourceReading;
  priceNumber: number;
}

async function readChainlinkRoundData(
  mirror: IMirrorNodeClient,
  proxyAddress: Address,
  blockNumber?: number,
): Promise<{ roundId: bigint; answer: bigint; updatedAt: number }> {
  const data = encodeFunctionData({
    abi: CHAINLINK_ABI,
    functionName: 'latestRoundData',
  });
  const raw = await mirror.ethCall(proxyAddress, data, blockNumber);
  const [roundId, answer, , updatedAt, answeredInRound] = decodeFunctionResult({
    abi: CHAINLINK_ABI,
    functionName: 'latestRoundData',
    data: raw,
  });
  if (roundId === 0n || answeredInRound < roundId) {
    throw new Error(
      `Chainlink feed ${proxyAddress} returned incomplete round (roundId=${roundId}, answeredInRound=${answeredInRound})`,
    );
  }
  return {
    roundId,
    answer,
    updatedAt: Number(updatedAt),
  };
}

async function readChainlinkFeed(
  mirror: IMirrorNodeClient,
  proxyAddress: Address,
  blockNumber?: number,
): Promise<ChainlinkReading> {
  const aggregatorCallData = encodeFunctionData({
    abi: CHAINLINK_ABI,
    functionName: 'aggregator',
  });

  const [roundData, aggregatorRaw] = await Promise.all([
    readChainlinkRoundData(mirror, proxyAddress, blockNumber),
    mirror.ethCall(proxyAddress, aggregatorCallData, blockNumber),
  ]);

  const aggregatorAddr = decodeFunctionResult({
    abi: CHAINLINK_ABI,
    functionName: 'aggregator',
    data: aggregatorRaw,
  });

  if (!aggregatorAddr || aggregatorAddr.toLowerCase() === ZERO_ADDRESS_LOWER) {
    throw new Error(`Chainlink feed ${proxyAddress} returned zero aggregator address`);
  }

  // Fail closed (H5): require minAnswer and maxAnswer circuit-breaker bounds
  const minCallData = encodeFunctionData({
    abi: AGGREGATOR_BOUNDS_ABI,
    functionName: 'minAnswer',
  });
  const maxCallData = encodeFunctionData({
    abi: AGGREGATOR_BOUNDS_ABI,
    functionName: 'maxAnswer',
  });
  const [minRaw, maxRaw] = await Promise.all([
    mirror.ethCall(aggregatorAddr, minCallData, blockNumber),
    mirror.ethCall(aggregatorAddr, maxCallData, blockNumber),
  ]);
  const minAnswer = decodeFunctionResult({
    abi: AGGREGATOR_BOUNDS_ABI,
    functionName: 'minAnswer',
    data: minRaw,
  });
  const maxAnswer = decodeFunctionResult({
    abi: AGGREGATOR_BOUNDS_ABI,
    functionName: 'maxAnswer',
    data: maxRaw,
  });

  return {
    roundId: roundData.roundId.toString(),
    answer: roundData.answer.toString(),
    updatedAt: roundData.updatedAt,
    aggregator: aggregatorAddr,
    minAnswer: minAnswer.toString(),
    maxAnswer: maxAnswer.toString(),
  };
}

async function readPoolObserve(
  mirror: IMirrorNodeClient,
  poolEvm: Address,
  windowSec: number,
  blockNumber?: number,
): Promise<PoolTwapRead> {
  const data = encodeFunctionData({
    abi: POOL_ABI,
    functionName: 'observe',
    args: [[windowSec, 0]],
  });
  const raw = await mirror.ethCall(poolEvm, data, blockNumber);
  const [tickCumulatives] = decodeFunctionResult({
    abi: POOL_ABI,
    functionName: 'observe',
    data: raw,
  });
  const tickCum0 = tickCumulatives[0];
  const tickCum1 = tickCumulatives[1];
  if (tickCum0 === undefined || tickCum1 === undefined) {
    throw new Error('Pool observe() returned fewer than 2 tickCumulatives');
  }
  const meanTick = computeMeanTick(tickCum0, tickCum1, windowSec);
  const twapNumber = tickToUsdPerHbar(meanTick);
  return {
    meanTick,
    twapNumber,
    twapDecimal: twapNumber.toFixed(8),
  };
}

async function readPoolSlot0(
  mirror: IMirrorNodeClient,
  poolEvm: Address,
  blockNumber?: number,
): Promise<PoolSlot0Read> {
  const data = encodeFunctionData({
    abi: POOL_ABI,
    functionName: 'slot0',
  });
  const raw = await mirror.ethCall(poolEvm, data, blockNumber);
  const slot0 = decodeFunctionResult({
    abi: POOL_ABI,
    functionName: 'slot0',
    data: raw,
  });
  const spotTick = Number(slot0[1]);
  const spotNumber = tickToUsdPerHbar(spotTick);
  return {
    spotTick,
    spotNumber,
    spotDecimal: spotNumber.toFixed(8),
  };
}

async function readSupraRaw(
  mirror: IMirrorNodeClient,
  supraAddress: Address,
  pairId: bigint,
  blockNumber?: number,
): Promise<RawSupraRead> {
  const data = encodeFunctionData({
    abi: SUPRA_V2_ABI,
    functionName: 'getSvalue',
    args: [pairId],
  });
  const raw = await mirror.ethCall(supraAddress, data, blockNumber);
  const feed = decodeFunctionResult({
    abi: SUPRA_V2_ABI,
    functionName: 'getSvalue',
    data: raw,
  });
  const timeSec =
    feed.time > SUPRA_MS_THRESHOLD ? Number(feed.time / 1000n) : Number(feed.time);
  return {
    price: feed.price,
    decimals: feed.decimals,
    timeSec,
  };
}

function convertSupraToUsdc(
  supra: RawSupraRead | null,
  usdtUsd: { answer: bigint; updatedAt: number } | null,
  usdcUsdAnswer: bigint,
  pairId: bigint,
  nowSec: number,
  staleFeedMaxAgeSec: number,
): ConvertedThirdRead | null {
  if (!supra || !usdtUsd) return null;
  if (supra.price <= 0n || supra.decimals > MAX_SUPRA_DECIMALS) return null;
  if (usdcUsdAnswer <= 0n || usdtUsd.answer <= 0n) return null;
  if (
    usdtUsd.updatedAt <= 0 ||
    usdtUsd.updatedAt > nowSec + FUTURE_TIMESTAMP_SKEW_SEC ||
    nowSec - usdtUsd.updatedAt > staleFeedMaxAgeSec
  ) {
    return null;
  }

  const hbarUsdt8 =
    supra.decimals >= 8n
      ? supra.price / 10n ** (supra.decimals - 8n)
      : supra.price * 10n ** (8n - supra.decimals);

  if (hbarUsdt8 <= 0n) return null;

  const hbarUsdc8 = (hbarUsdt8 * usdtUsd.answer) / usdcUsdAnswer;
  if (hbarUsdc8 <= 0n) return null;

  const priceDecimal = formatFixed(hbarUsdc8, 8);
  return {
    reading: {
      source: 'supra:HBAR/USDT',
      pairId: pairId.toString(),
      price: priceDecimal,
      time: supra.timeSec,
    },
    priceNumber: Number(priceDecimal),
  };
}

/** Fetches all configured on-chain sources, evaluates policy verdict, and signs with EIP-712. */
export async function buildSnapshot(opts: BuildSnapshotOptions): Promise<SignedSnapshot> {
  const signingKey = opts.privateKey ?? opts.config.refereePrivateKey;
  if (!signingKey) {
    throw new Error('Referee private key is required to sign snapshots');
  }

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const id = typeof opts.nextId === 'function' ? opts.nextId() : opts.nextId;
  const net = HEDERA_ADDRESSES[opts.config.network];
  const supraAddress = opts.config.supraOracleAddress;
  const thirdExpected = supraAddress !== null;

  // Pin all source reads to ONE fetched block number (H3) so historical replay matches deterministically.
  const block = await opts.mirror.getLatestBlockNumber();

  const [hbarFeed, usdcFeed, twapResult, slot0Result, supraRaw, usdtUsdRaw] =
    await Promise.all([
      readChainlinkFeed(opts.mirror, net.chainlinkHbarUsd, block).catch(() => null),
      readChainlinkFeed(opts.mirror, net.chainlinkUsdcUsd, block).catch(() => null),
      net.poolEvm
        ? readPoolObserve(opts.mirror, net.poolEvm, POOL_TWAP_WINDOW_SEC, block).catch(() => null)
        : Promise.resolve(null),
      net.poolEvm
        ? readPoolSlot0(opts.mirror, net.poolEvm, block).catch(() => null)
        : Promise.resolve(null),
      supraAddress
        ? readSupraRaw(opts.mirror, supraAddress, opts.config.supraHbarUsdtPairId, block).catch(
            () => null,
          )
        : Promise.resolve(null),
      supraAddress && net.chainlinkUsdtUsd
        ? readChainlinkRoundData(opts.mirror, net.chainlinkUsdtUsd, block).catch(() => null)
        : Promise.resolve(null),
    ]);

  const hbarAnswer = hbarFeed ? BigInt(hbarFeed.answer) : 0n;
  const usdcAnswer = usdcFeed ? BigInt(usdcFeed.answer) : 0n;
  const oraclePrice =
    hbarAnswer > 0n && usdcAnswer > 0n ? computeOraclePriceUsdc(hbarAnswer, usdcAnswer) : null;

  const thirdResult = thirdExpected
    ? convertSupraToUsdc(
        supraRaw,
        usdtUsdRaw,
        usdcAnswer,
        opts.config.supraHbarUsdtPairId,
        nowSec,
        opts.config.staleFeedMaxAgeSec,
      )
    : null;

  const gapOraclePool =
    oraclePrice && twapResult ? computeGapBps(oraclePrice.priceNumber, twapResult.twapNumber) : 0;
  const gapOracleThird =
    oraclePrice && thirdResult
      ? computeGapBps(oraclePrice.priceNumber, thirdResult.priceNumber)
      : null;
  const gapPoolThird =
    twapResult && thirdResult
      ? computeGapBps(twapResult.twapNumber, thirdResult.priceNumber)
      : null;
  const oracleSpotGapBps =
    oraclePrice && slot0Result ? computeGapBps(oraclePrice.priceNumber, slot0Result.spotNumber) : null;

  const gapBps = {
    oraclePool: gapOraclePool,
    oracleThird: gapOracleThird,
    poolThird: gapPoolThird,
  };

  const verdict = evaluateVerdict({
    nowSec,
    hbarUsd: hbarFeed,
    usdcUsd: usdcFeed,
    twapAvailable: twapResult !== null,
    gapBps,
    oracleSpotGapBps,
    third: thirdResult ? thirdResult.reading : null,
    thirdExpected,
    thresholds: opts.config,
  });

  const payload: SnapshotPayload = {
    v: 2,
    id,
    asset: 'HBAR',
    ts: nowSec,
    status: verdict.status,
    reason: verdict.reason,
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: hbarFeed ?? ZERO_CHAINLINK_READING,
      usdcUsd: usdcFeed ?? ZERO_CHAINLINK_READING,
      priceUsdc: oraclePrice ? oraclePrice.priceDecimal : '0.00000000',
    },
    pool: {
      id: net.poolEntityId ?? 'unconfigured-pool',
      block,
      windowSec: POOL_TWAP_WINDOW_SEC,
      meanTick: twapResult ? twapResult.meanTick : 0,
      twap: twapResult ? twapResult.twapDecimal : '0.00000000',
      spot: slot0Result
        ? slot0Result.spotDecimal
        : twapResult
          ? twapResult.twapDecimal
          : '0.00000000',
      ...(slot0Result ? { spotTick: slot0Result.spotTick } : {}),
    },
    third: thirdResult ? thirdResult.reading : null,
    gapBps,
  };

  return signSnapshotPayload(payload, signingKey, opts.config.hederaChainId);
}

/** Verifies EIP-712 signature and replays Chainlink + SaucerSwap reads at the snapshot's block. */
export async function replaySnapshot(
  snapshot: SignedSnapshot,
  opts: ReplaySnapshotOptions,
): Promise<ReplayCheckResult> {
  const expectedSigner = opts.expectedSigner ?? null;
  const validation = validateSignedSnapshot(snapshot, 'Invalid snapshot payload:');
  if (!validation.ok) {
    const rawObj =
      snapshot !== null && typeof snapshot === 'object'
        ? (snapshot as unknown as Record<string, unknown>)
        : {};
    const rawPool =
      rawObj.pool !== null && typeof rawObj.pool === 'object'
        ? (rawObj.pool as Record<string, unknown>)
        : {};
    const rawGap =
      rawObj.gapBps !== null && typeof rawObj.gapBps === 'object'
        ? (rawObj.gapBps as Record<string, unknown>)
        : {};
    return {
      snapshotId: typeof rawObj.id === 'string' ? rawObj.id : 'unknown',
      block: typeof rawPool.block === 'number' && Number.isFinite(rawPool.block) ? rawPool.block : 0,
      signatureValid: false,
      recoveredSigner: ZERO_ADDRESS_LOWER as Address,
      expectedSigner,
      signerMatchesExpected: expectedSigner ? false : null,
      replayedOraclePriceUsdc: null,
      replayedTwapPriceUsdc: null,
      replayedGapOraclePoolBps: null,
      signedGapOraclePoolBps:
        typeof rawGap.oraclePool === 'number' && Number.isFinite(rawGap.oraclePool)
          ? rawGap.oraclePool
          : 0,
      gapDeltaBps: null,
      verified: false,
      errors: [validation.error],
    };
  }

  const sigCheck = await verifySnapshotSignature(
    snapshot,
    expectedSigner,
    opts.config.hederaChainId,
  );
  const errors = [...sigCheck.errors];
  const signatureValid = sigCheck.digestMatches && sigCheck.signerMatchesClaimed;

  const block = snapshot.pool.block;
  const windowSec = snapshot.pool.windowSec;
  const net = HEDERA_ADDRESSES[opts.config.network];

  let replayedOraclePriceUsdc: string | null = null;
  let replayedOraclePriceNum: number | null = null;
  let replayedTwapPriceUsdc: string | null = null;
  let replayedTwapPriceNum: number | null = null;
  let replayedGapOraclePoolBps: number | null = null;
  let gapDeltaBps: number | null = null;

  const staleMaxAgeSec = 25 * 3600;
  const warnGapBps = 100;
  const haltGapBps = 250;

  if (!net.poolEntityId || !net.poolEvm) {
    errors.push(`No canonical SaucerSwap V2 pool is configured for Hedera ${opts.config.network}`);
  } else if (snapshot.pool.id !== net.poolEntityId) {
    errors.push(
      `Snapshot pool ID "${snapshot.pool.id}" does not match canonical pool "${net.poolEntityId}"`,
    );
  }

  if (!net.poolEvm) {
    // Skip Mirror pool replay when no canonical pool exists on this network
  } else if (!Number.isInteger(block) || block <= 0) {
    errors.push(`Invalid snapshot block number for replay: ${block}`);
  } else if (!Number.isInteger(windowSec) || windowSec !== POOL_TWAP_WINDOW_SEC) {
    errors.push(
      `Invalid snapshot TWAP window for replay: expected ${POOL_TWAP_WINDOW_SEC}s, got ${windowSec}`,
    );
  } else {
    const [hbarRes, usdcRes, twapRes] = await Promise.allSettled([
      readChainlinkFeed(opts.mirror, net.chainlinkHbarUsd, block),
      readChainlinkFeed(opts.mirror, net.chainlinkUsdcUsd, block),
      readPoolObserve(opts.mirror, net.poolEvm, windowSec, block),
    ]);

    if (hbarRes.status === 'rejected') {
      const msg = hbarRes.reason instanceof Error ? hbarRes.reason.message : String(hbarRes.reason);
      errors.push(`Replay HBAR/USD read failed at block ${block}: ${msg}`);
    }
    if (usdcRes.status === 'rejected') {
      const msg = usdcRes.reason instanceof Error ? usdcRes.reason.message : String(usdcRes.reason);
      errors.push(`Replay USDC/USD read failed at block ${block}: ${msg}`);
    }

    let replayedHbar: ChainlinkReading | null = null;
    let replayedUsdc: ChainlinkReading | null = null;

    if (hbarRes.status === 'fulfilled' && usdcRes.status === 'fulfilled') {
      replayedHbar = hbarRes.value;
      replayedUsdc = usdcRes.value;
      const hbarAns = BigInt(replayedHbar.answer);
      const usdcAns = BigInt(replayedUsdc.answer);
      if (hbarAns <= 0n || usdcAns <= 0n) {
        errors.push(`Replayed Chainlink answers were non-positive at block ${block}`);
      } else {
        const oracle = computeOraclePriceUsdc(hbarAns, usdcAns);
        replayedOraclePriceUsdc = oracle.priceDecimal;
        replayedOraclePriceNum = oracle.priceNumber;

        if (replayedHbar.answer !== snapshot.oracle.hbarUsd.answer) {
          errors.push(
            `Replayed HBAR/USD answer (${replayedHbar.answer}) differs from signed (${snapshot.oracle.hbarUsd.answer})`,
          );
        }
        if (replayedUsdc.answer !== snapshot.oracle.usdcUsd.answer) {
          errors.push(
            `Replayed USDC/USD answer (${replayedUsdc.answer}) differs from signed (${snapshot.oracle.usdcUsd.answer})`,
          );
        }
        if (replayedOraclePriceUsdc !== snapshot.oracle.priceUsdc) {
          errors.push(
            `Replayed oracle price (${replayedOraclePriceUsdc}) differs from signed (${snapshot.oracle.priceUsdc})`,
          );
        }
      }
    }

    if (twapRes.status === 'fulfilled') {
      replayedTwapPriceUsdc = twapRes.value.twapDecimal;
      replayedTwapPriceNum = twapRes.value.twapNumber;
      if (Math.abs(twapRes.value.meanTick - snapshot.pool.meanTick) > 1) {
        errors.push(
          `Replayed pool meanTick (${twapRes.value.meanTick}) differs from signed (${snapshot.pool.meanTick})`,
        );
      }
    } else {
      const msg = twapRes.reason instanceof Error ? twapRes.reason.message : String(twapRes.reason);
      errors.push(`Replay pool observe() failed at block ${block}: ${msg}`);
    }

    if (
      replayedOraclePriceNum !== null &&
      replayedOraclePriceNum > 0 &&
      replayedTwapPriceNum !== null &&
      replayedTwapPriceNum > 0
    ) {
      replayedGapOraclePoolBps = computeGapBps(replayedOraclePriceNum, replayedTwapPriceNum);
      gapDeltaBps = Math.abs(replayedGapOraclePoolBps - snapshot.gapBps.oraclePool);
      if (gapDeltaBps > 1) {
        errors.push(
          `Replayed oracle-pool gap (${replayedGapOraclePoolBps} bps) differs from signed gap (${snapshot.gapBps.oraclePool} bps) by ${gapDeltaBps} bps`,
        );
      }
    }

    // Verify verdict consistency against replayed staleness, bounds, and gap thresholds (H3)
    if (replayedHbar && replayedUsdc) {
      const hbarStale =
        replayedHbar.updatedAt <= 0 ||
        replayedHbar.updatedAt > snapshot.ts + FUTURE_TIMESTAMP_SKEW_SEC ||
        snapshot.ts - replayedHbar.updatedAt > staleMaxAgeSec;
      const usdcStale =
        replayedUsdc.updatedAt <= 0 ||
        replayedUsdc.updatedAt > snapshot.ts + FUTURE_TIMESTAMP_SKEW_SEC ||
        snapshot.ts - replayedUsdc.updatedAt > staleMaxAgeSec;

      const isBoundHit = (f: ChainlinkReading): boolean => {
        const ans = BigInt(f.answer);
        if (f.minAnswer !== undefined && ans <= BigInt(f.minAnswer)) return true;
        if (f.maxAnswer !== undefined && ans >= BigInt(f.maxAnswer)) return true;
        return false;
      };

      if (hbarStale || usdcStale) {
        if (snapshot.status !== 'halt' || snapshot.reason !== 'STALE_ORACLE') {
          errors.push(
            `Replayed feeds are stale at snapshot ts ${snapshot.ts}, expected halt/STALE_ORACLE but signed ${snapshot.status}/${snapshot.reason}`,
          );
        }
      } else if (isBoundHit(replayedHbar) || isBoundHit(replayedUsdc)) {
        if (snapshot.status !== 'halt' || snapshot.reason !== 'BOUND_HIT') {
          errors.push(
            `Replayed feed hit aggregator bound, expected halt/BOUND_HIT but signed ${snapshot.status}/${snapshot.reason}`,
          );
        }
      } else if (replayedGapOraclePoolBps !== null) {
        if (replayedGapOraclePoolBps >= haltGapBps) {
          if (snapshot.status !== 'halt' || snapshot.reason !== 'GAP_HALT') {
            errors.push(
              `Replayed gap ${replayedGapOraclePoolBps} bps >= ${haltGapBps}, expected halt/GAP_HALT but signed ${snapshot.status}/${snapshot.reason}`,
            );
          }
        } else if (replayedGapOraclePoolBps >= warnGapBps && snapshot.status === 'ok') {
          errors.push(
            `Replayed gap ${replayedGapOraclePoolBps} bps >= ${warnGapBps} contradicts signed status "ok"`,
          );
        }
      }
    }
  }

  const verified =
    signatureValid &&
    sigCheck.signerMatchesExpected !== false &&
    gapDeltaBps !== null &&
    gapDeltaBps <= 1 &&
    errors.length === 0;

  return {
    snapshotId: snapshot.id,
    block,
    signatureValid,
    recoveredSigner: sigCheck.recoveredSigner,
    expectedSigner: sigCheck.expectedSigner,
    signerMatchesExpected: sigCheck.signerMatchesExpected,
    replayedOraclePriceUsdc,
    replayedTwapPriceUsdc,
    replayedGapOraclePoolBps,
    signedGapOraclePoolBps: snapshot.gapBps.oraclePool,
    gapDeltaBps,
    verified,
    errors,
  };
}
