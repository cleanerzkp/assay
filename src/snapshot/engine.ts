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
  const [roundId, answer, , updatedAt] = decodeFunctionResult({
    abi: CHAINLINK_ABI,
    functionName: 'latestRoundData',
    data: raw,
  });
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

  const [roundData, aggregatorAddr] = await Promise.all([
    readChainlinkRoundData(mirror, proxyAddress, blockNumber),
    mirror
      .ethCall(proxyAddress, aggregatorCallData, blockNumber)
      .then((raw) =>
        decodeFunctionResult({
          abi: CHAINLINK_ABI,
          functionName: 'aggregator',
          data: raw,
        }),
      )
      .catch(() => null),
  ]);

  const validAggregator =
    aggregatorAddr && aggregatorAddr.toLowerCase() !== ZERO_ADDRESS_LOWER ? aggregatorAddr : null;

  let minAnswer: bigint | undefined;
  let maxAnswer: bigint | undefined;

  if (validAggregator) {
    const minCallData = encodeFunctionData({
      abi: AGGREGATOR_BOUNDS_ABI,
      functionName: 'minAnswer',
    });
    const maxCallData = encodeFunctionData({
      abi: AGGREGATOR_BOUNDS_ABI,
      functionName: 'maxAnswer',
    });
    const [minRes, maxRes] = await Promise.allSettled([
      mirror.ethCall(validAggregator, minCallData, blockNumber),
      mirror.ethCall(validAggregator, maxCallData, blockNumber),
    ]);
    if (minRes.status === 'fulfilled') {
      try {
        minAnswer = decodeFunctionResult({
          abi: AGGREGATOR_BOUNDS_ABI,
          functionName: 'minAnswer',
          data: minRes.value,
        });
      } catch {
        // Optional aggregator bound
      }
    }
    if (maxRes.status === 'fulfilled') {
      try {
        maxAnswer = decodeFunctionResult({
          abi: AGGREGATOR_BOUNDS_ABI,
          functionName: 'maxAnswer',
          data: maxRes.value,
        });
      } catch {
        // Optional aggregator bound
      }
    }
  }

  return {
    roundId: roundData.roundId.toString(),
    answer: roundData.answer.toString(),
    updatedAt: roundData.updatedAt,
    ...(validAggregator ? { aggregator: validAggregator } : {}),
    ...(minAnswer !== undefined ? { minAnswer: minAnswer.toString() } : {}),
    ...(maxAnswer !== undefined ? { maxAnswer: maxAnswer.toString() } : {}),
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

  const [block, hbarFeed, usdcFeed, twapResult, slot0Result, supraRaw, usdtUsdRaw] =
    await Promise.all([
      opts.mirror.getLatestBlockNumber(),
      readChainlinkFeed(opts.mirror, net.chainlinkHbarUsd).catch(() => null),
      readChainlinkFeed(opts.mirror, net.chainlinkUsdcUsd).catch(() => null),
      readPoolObserve(opts.mirror, net.poolEvm, POOL_TWAP_WINDOW_SEC).catch(() => null),
      readPoolSlot0(opts.mirror, net.poolEvm).catch(() => null),
      supraAddress
        ? readSupraRaw(opts.mirror, supraAddress, opts.config.supraHbarUsdtPairId).catch(
            () => null,
          )
        : Promise.resolve(null),
      supraAddress
        ? readChainlinkRoundData(opts.mirror, net.chainlinkUsdtUsd).catch(() => null)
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
      id: net.poolEntityId,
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

  if (!Number.isInteger(block) || block <= 0) {
    errors.push(`Invalid snapshot block number for replay: ${block}`);
  } else if (!Number.isInteger(windowSec) || windowSec <= 0) {
    errors.push(`Invalid snapshot TWAP window for replay: ${windowSec}`);
  } else {
    const [hbarRes, usdcRes, twapRes] = await Promise.allSettled([
      readChainlinkRoundData(opts.mirror, net.chainlinkHbarUsd, block),
      readChainlinkRoundData(opts.mirror, net.chainlinkUsdcUsd, block),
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

    if (hbarRes.status === 'fulfilled' && usdcRes.status === 'fulfilled') {
      if (hbarRes.value.answer <= 0n || usdcRes.value.answer <= 0n) {
        errors.push(`Replayed Chainlink answers were non-positive at block ${block}`);
      } else {
        const oracle = computeOraclePriceUsdc(hbarRes.value.answer, usdcRes.value.answer);
        replayedOraclePriceUsdc = oracle.priceDecimal;
        replayedOraclePriceNum = oracle.priceNumber;
      }
    }

    if (twapRes.status === 'fulfilled') {
      replayedTwapPriceUsdc = twapRes.value.twapDecimal;
      replayedTwapPriceNum = twapRes.value.twapNumber;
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
  }

  const verified =
    signatureValid &&
    sigCheck.signerMatchesExpected !== false &&
    gapDeltaBps !== null &&
    gapDeltaBps <= 1;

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
