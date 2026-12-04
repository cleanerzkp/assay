/**
 * Repeatable Day-0 live verification check against Hedera mainnet Mirror Node
 * and Blocky402 facilitator. Read-only — zero private keys, zero writes.
 *
 * Run: pnpm check:day0
 */
import { decodeFunctionResult, encodeFunctionData, parseAbi } from 'viem';
import { HEDERA_ADDRESSES } from '../src/config.js';

const POOL_ABI = parseAbi([
  'function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
]);

const CHAINLINK_ABI = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function aggregator() view returns (address)',
]);

const AGGREGATOR_BOUNDS_ABI = parseAbi([
  'function minAnswer() view returns (int192)',
  'function maxAnswer() view returns (int192)',
]);

const SUPRA_V2_ABI = parseAbi([
  'function getSvalue(uint256 _pairIndex) view returns ((uint256 round, uint256 decimals, uint256 time, uint256 price))',
]);

async function mirrorCall(to: `0x${string}`, data: `0x${string}`): Promise<`0x${string}`> {
  const url = `${HEDERA_ADDRESSES.mainnet.mirrorNodeBaseUrl}/api/v1/contracts/call`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to, data }),
  });
  if (!res.ok) {
    throw new Error(`Mirror node HTTP ${res.status}: ${await res.text()}`);
  }
  const body = (await res.json()) as { result: `0x${string}` };
  return body.result;
}

function tickToUsdPerHbar(tick: number): number {
  return 100 / Math.pow(1.0001, tick);
}

async function main() {
  const net = HEDERA_ADDRESSES.mainnet;
  const nowSec = Math.floor(Date.now() / 1000);

  console.log('=== Assay Day-0 Live Verification (Hedera Mainnet) ===');
  console.log(`Timestamp: ${new Date().toISOString()}\n`);

  // 1. Blocky402 /supported
  const blockyRes = await fetch('https://api.blocky402.com/supported');
  console.log(`1. Blocky402 /supported: HTTP ${blockyRes.status}`);
  console.log(`   ${await blockyRes.text()}\n`);

  // 2. SaucerSwap V2 Pool 0.0.3964804 observe([1800, 0]) & slot0()
  const observeRaw = await mirrorCall(
    net.poolEvm,
    encodeFunctionData({ abi: POOL_ABI, functionName: 'observe', args: [[1800, 0]] }),
  );
  const [tickCumulatives] = decodeFunctionResult({
    abi: POOL_ABI,
    functionName: 'observe',
    data: observeRaw,
  });
  const delta = tickCumulatives[1]! - tickCumulatives[0]!;
  let meanTick = Number(delta / 1800n);
  if (delta < 0n && delta % 1800n !== 0n) meanTick -= 1;
  const twapPrice = tickToUsdPerHbar(meanTick);

  const slot0Raw = await mirrorCall(
    net.poolEvm,
    encodeFunctionData({ abi: POOL_ABI, functionName: 'slot0' }),
  );
  const slot0 = decodeFunctionResult({ abi: POOL_ABI, functionName: 'slot0', data: slot0Raw });
  const spotTick = Number(slot0[1]);
  const spotPrice = tickToUsdPerHbar(spotTick);

  console.log(`2. SaucerSwap V2 Pool ${net.poolEntityId} (${net.poolEvm}):`);
  console.log(`   30m TWAP: meanTick=${meanTick}, price=${twapPrice.toFixed(8)} USDC/HBAR`);
  console.log(`   slot0:    tick=${spotTick}, spot=${spotPrice.toFixed(8)} USDC/HBAR, cardinality=${slot0[3]}\n`);

  // 3. Chainlink Feeds + Bounds
  for (const [label, addr] of [
    ['HBAR/USD', net.chainlinkHbarUsd],
    ['USDC/USD', net.chainlinkUsdcUsd],
    ['USDT/USD', net.chainlinkUsdtUsd],
  ] as const) {
    const rdRaw = await mirrorCall(
      addr,
      encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'latestRoundData' }),
    );
    const [roundId, answer, , updatedAt] = decodeFunctionResult({
      abi: CHAINLINK_ABI,
      functionName: 'latestRoundData',
      data: rdRaw,
    });
    const aggRaw = await mirrorCall(
      addr,
      encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'aggregator' }),
    );
    const aggAddr = decodeFunctionResult({
      abi: CHAINLINK_ABI,
      functionName: 'aggregator',
      data: aggRaw,
    });
    let bounds = 'bounds=unavailable';
    try {
      const [minRaw, maxRaw] = await Promise.all([
        mirrorCall(aggAddr, encodeFunctionData({ abi: AGGREGATOR_BOUNDS_ABI, functionName: 'minAnswer' })),
        mirrorCall(aggAddr, encodeFunctionData({ abi: AGGREGATOR_BOUNDS_ABI, functionName: 'maxAnswer' })),
      ]);
      const minA = decodeFunctionResult({ abi: AGGREGATOR_BOUNDS_ABI, functionName: 'minAnswer', data: minRaw });
      const maxA = decodeFunctionResult({ abi: AGGREGATOR_BOUNDS_ABI, functionName: 'maxAnswer', data: maxRaw });
      bounds = `bounds=[${(Number(minA) / 1e8).toFixed(6)}, ${(Number(maxA) / 1e8).toFixed(6)}]`;
    } catch {
      // optional
    }
    const ageMin = ((nowSec - Number(updatedAt)) / 60).toFixed(1);
    console.log(
      `3. Chainlink ${label} (${addr}): $${(Number(answer) / 1e8).toFixed(8)} (round=${roundId}, age=${ageMin}m, agg=${aggAddr}, ${bounds})`,
    );
  }

  // 4. Supra Push Oracle V2 (pair 75 = HBAR/USDT)
  if (net.supraPushOracle) {
    const supraRaw = await mirrorCall(
      net.supraPushOracle,
      encodeFunctionData({
        abi: SUPRA_V2_ABI,
        functionName: 'getSvalue',
        args: [net.supraHbarUsdtPairId],
      }),
    );
    const feed = decodeFunctionResult({
      abi: SUPRA_V2_ABI,
      functionName: 'getSvalue',
      data: supraRaw,
    });
    const timeSec = feed.time > 1_000_000_000_000n ? Number(feed.time / 1000n) : Number(feed.time);
    const price = Number(feed.price) / Math.pow(10, Number(feed.decimals));
    console.log(
      `\n4. Supra Push Oracle V2 (${net.supraPushOracle}, pair=${net.supraHbarUsdtPairId}): ${price.toFixed(8)} USDT/HBAR (decimals=${feed.decimals}, age=${((nowSec - timeSec) / 60).toFixed(1)}m)`,
    );
  }
}

main().catch((err) => {
  console.error('Day-0 check failed:', err);
  process.exit(1);
});
