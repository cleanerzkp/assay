import {
  encodeErrorResult,
  encodeFunctionData,
  encodeFunctionResult,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it, vi } from 'vitest';
import { HEDERA_ADDRESSES, loadConfig } from '../src/config.js';
import {
  AGGREGATOR_BOUNDS_ABI,
  buildSnapshot,
  CHAINLINK_ABI,
  createMirrorNodeClient,
  MirrorNodeError,
  POOL_ABI,
  replaySnapshot,
  SUPRA_V2_ABI,
  verifySnapshotSignature,
} from '../src/snapshot/index.js';
import type { IMirrorNodeClient } from '../src/types.js';

// Deterministic Foundry/Anvil public test private keys (NEVER use in production)
const REFEREE_KEY: Hex =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const OTHER_KEY: Hex =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

const REFEREE_ADDRESS = privateKeyToAccount(REFEREE_KEY).address;
const OTHER_ADDRESS = privateKeyToAccount(OTHER_KEY).address;

const NET = HEDERA_ADDRESSES.mainnet;
const HBAR_AGGREGATOR: Address = '0x1111111111111111111111111111111111111111';
const USDC_AGGREGATOR: Address = '0x2222222222222222222222222222222222222222';
const NOW = 1_764_850_000;
const SAMPLE_BLOCK = 80_123_456;

// Exact 4-byte selectors derived from the production ABIs (zero hardcoded hex drift)
const SEL_LATEST_ROUND = encodeFunctionData({
  abi: CHAINLINK_ABI,
  functionName: 'latestRoundData',
})
  .slice(0, 10)
  .toLowerCase();
const SEL_AGGREGATOR = encodeFunctionData({
  abi: CHAINLINK_ABI,
  functionName: 'aggregator',
})
  .slice(0, 10)
  .toLowerCase();
const SEL_MIN_ANSWER = encodeFunctionData({
  abi: AGGREGATOR_BOUNDS_ABI,
  functionName: 'minAnswer',
})
  .slice(0, 10)
  .toLowerCase();
const SEL_MAX_ANSWER = encodeFunctionData({
  abi: AGGREGATOR_BOUNDS_ABI,
  functionName: 'maxAnswer',
})
  .slice(0, 10)
  .toLowerCase();
const SEL_OBSERVE = encodeFunctionData({
  abi: POOL_ABI,
  functionName: 'observe',
  args: [[1800, 0]],
})
  .slice(0, 10)
  .toLowerCase();
const SEL_SLOT0 = encodeFunctionData({
  abi: POOL_ABI,
  functionName: 'slot0',
})
  .slice(0, 10)
  .toLowerCase();
const SEL_GET_SVALUE = encodeFunctionData({
  abi: SUPRA_V2_ABI,
  functionName: 'getSvalue',
  args: [75n],
})
  .slice(0, 10)
  .toLowerCase();

interface MockChainState {
  block: number;
  hbarAnswer: bigint;
  hbarUpdatedAt: number;
  usdcAnswer: bigint;
  usdcUpdatedAt: number;
  usdcMin: bigint;
  usdcMax: bigint;
  usdtAnswer: bigint;
  usdtUpdatedAt: number;
  meanTick: number;
  spotTick: number;
  supraPrice18: bigint;
  supraTimeMs: bigint;
  observeReverts?: boolean;
  supraReverts?: boolean;
}

function makeDefaultState(overrides: Partial<MockChainState> = {}): MockChainState {
  return {
    block: SAMPLE_BLOCK,
    hbarAnswer: 5_081_700n, // $0.05081700 (Day-0 mainnet shape)
    hbarUpdatedAt: NOW - 180,
    usdcAnswer: 99_998_000n, // $0.99998000
    usdcUpdatedAt: NOW - 3_600,
    usdcMin: 95_000_000n,
    usdcMax: 105_000_000n, // $1.05 Chainlink cap
    usdtAnswer: 100_010_000n, // $1.00010000
    usdtUpdatedAt: NOW - 1_200,
    meanTick: 75_859, // 100 / 1.0001^75859 ≈ $0.050825
    spotTick: 75_859,
    supraPrice18: 50_815_000_000_000_000n, // 0.050815 USDT/HBAR
    supraTimeMs: BigInt(NOW - 30) * 1000n, // 13-digit ms timestamp
    ...overrides,
  };
}

function createMockMirror(
  state: MockChainState,
  opts?: { historicalState?: MockChainState },
) {
  const ethCallSpy = vi.fn(
    async (to: Address, data: Hex, blockNumber?: number): Promise<Hex> => {
      const s = blockNumber !== undefined && opts?.historicalState ? opts.historicalState : state;
      const addr = to.toLowerCase();
      const selector = data.slice(0, 10).toLowerCase();

      if (addr === NET.chainlinkHbarUsd.toLowerCase()) {
        if (selector === SEL_LATEST_ROUND) {
          return encodeFunctionResult({
            abi: CHAINLINK_ABI,
            functionName: 'latestRoundData',
            result: [18446744073709551620n, s.hbarAnswer, BigInt(s.hbarUpdatedAt), BigInt(s.hbarUpdatedAt), 18446744073709551620n],
          });
        }
        if (selector === SEL_AGGREGATOR) {
          return encodeFunctionResult({
            abi: CHAINLINK_ABI,
            functionName: 'aggregator',
            result: HBAR_AGGREGATOR,
          });
        }
      }

      if (addr === NET.chainlinkUsdcUsd.toLowerCase()) {
        if (selector === SEL_LATEST_ROUND) {
          return encodeFunctionResult({
            abi: CHAINLINK_ABI,
            functionName: 'latestRoundData',
            result: [36893488147419103240n, s.usdcAnswer, BigInt(s.usdcUpdatedAt), BigInt(s.usdcUpdatedAt), 36893488147419103240n],
          });
        }
        if (selector === SEL_AGGREGATOR) {
          return encodeFunctionResult({
            abi: CHAINLINK_ABI,
            functionName: 'aggregator',
            result: USDC_AGGREGATOR,
          });
        }
      }

      if (addr === NET.chainlinkUsdtUsd.toLowerCase() && selector === SEL_LATEST_ROUND) {
        return encodeFunctionResult({
          abi: CHAINLINK_ABI,
          functionName: 'latestRoundData',
          result: [18446744073709551699n, s.usdtAnswer, BigInt(s.usdtUpdatedAt), BigInt(s.usdtUpdatedAt), 18446744073709551699n],
        });
      }

      if (addr === HBAR_AGGREGATOR.toLowerCase()) {
        if (selector === SEL_MIN_ANSWER) {
          return encodeFunctionResult({
            abi: AGGREGATOR_BOUNDS_ABI,
            functionName: 'minAnswer',
            result: 100_000n,
          });
        }
        if (selector === SEL_MAX_ANSWER) {
          return encodeFunctionResult({
            abi: AGGREGATOR_BOUNDS_ABI,
            functionName: 'maxAnswer',
            result: 100_000_000_000n,
          });
        }
      }

      if (addr === USDC_AGGREGATOR.toLowerCase()) {
        if (selector === SEL_MIN_ANSWER) {
          return encodeFunctionResult({
            abi: AGGREGATOR_BOUNDS_ABI,
            functionName: 'minAnswer',
            result: s.usdcMin,
          });
        }
        if (selector === SEL_MAX_ANSWER) {
          return encodeFunctionResult({
            abi: AGGREGATOR_BOUNDS_ABI,
            functionName: 'maxAnswer',
            result: s.usdcMax,
          });
        }
      }

      if (addr === NET.poolEvm.toLowerCase()) {
        if (selector === SEL_OBSERVE) {
          if (s.observeReverts) {
            throw new Error('OLD: observation history too short');
          }
          const tickCum0 = 100_000_000n;
          const tickCum1 = tickCum0 + BigInt(s.meanTick) * 1800n;
          return encodeFunctionResult({
            abi: POOL_ABI,
            functionName: 'observe',
            result: [
              [tickCum0, tickCum1],
              [0n, 0n],
            ],
          });
        }
        if (selector === SEL_SLOT0) {
          return encodeFunctionResult({
            abi: POOL_ABI,
            functionName: 'slot0',
            result: [79228162514264337593543950336n, s.spotTick, 0, 200, 200, 0, true],
          });
        }
      }

      if (addr === NET.supraPushOracle.toLowerCase() && selector === SEL_GET_SVALUE) {
        if (s.supraReverts) {
          throw new Error('Supra pair unavailable');
        }
        return encodeFunctionResult({
          abi: SUPRA_V2_ABI,
          functionName: 'getSvalue',
          result: {
            round: 12_345n,
            decimals: 18n,
            time: s.supraTimeMs,
            price: s.supraPrice18,
          },
        });
      }

      throw new Error(`Unexpected mock ethCall to ${to} with selector ${selector}`);
    },
  );

  const mirror: IMirrorNodeClient = {
    ethCall: (to, data, blockNumber) => ethCallSpy(to, data, blockNumber),
    getLatestBlockNumber: async () => state.block,
    dryRunContractCall: async () => ({ ok: true, result: '0x' }),
  };

  return { mirror, ethCallSpy };
}

describe('snapshot engine, EIP-712 signing, and historical replay', () => {
  it('builds a signed 3-source snapshot, verifies EIP-712 sig, and replays cleanly at block', async () => {
    const config = loadConfig({ HEDERA_NETWORK: 'mainnet' });
    const state = makeDefaultState();
    const { mirror, ethCallSpy } = createMockMirror(state);

    const snapshot = await buildSnapshot({
      config,
      mirror,
      nextId: () => 'assay-000001',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });

    expect(snapshot.v).toBe(2);
    expect(snapshot.id).toBe('assay-000001');
    expect(snapshot.status).toBe('ok');
    expect(snapshot.reason).toBe('OK');
    expect(snapshot.signer).toBe(REFEREE_ADDRESS);
    expect(snapshot.pool.block).toBe(SAMPLE_BLOCK);
    expect(snapshot.pool.meanTick).toBe(75_859);
    expect(snapshot.third).not.toBeNull();
    expect(snapshot.third?.source).toBe('supra:HBAR/USDT');
    expect(snapshot.third?.time).toBe(NOW - 30); // normalized from 13-digit ms to unix seconds
    expect(snapshot.gapBps.oraclePool).toBeLessThan(20);
    expect(snapshot.gapBps.oracleThird).not.toBeNull();
    expect(snapshot.gapBps.poolThird).not.toBeNull();

    // Signature verification with expected signer & historical preview flag preserved
    const sigCheck = await verifySnapshotSignature(
      { ...snapshot, historical: true },
      REFEREE_ADDRESS,
      config.hederaChainId,
    );
    expect(sigCheck.valid).toBe(true);
    expect(sigCheck.digestMatches).toBe(true);
    expect(sigCheck.signerMatchesClaimed).toBe(true);
    expect(sigCheck.signerMatchesExpected).toBe(true);
    expect(sigCheck.recoveredSigner).toBe(REFEREE_ADDRESS);

    // Full historical replay at snapshot.pool.block
    ethCallSpy.mockClear();
    const replay = await replaySnapshot(snapshot, {
      config,
      mirror,
      expectedSigner: REFEREE_ADDRESS,
    });

    expect(replay.verified).toBe(true);
    expect(replay.signatureValid).toBe(true);
    expect(replay.signerMatchesExpected).toBe(true);
    expect(replay.gapDeltaBps).toBe(0);
    expect(replay.errors).toEqual([]);
    expect(replay.block).toBe(SAMPLE_BLOCK);

    // Confirm replay passed explicit block number on every Mirror Node ethCall (feeds + bounds + observe)
    expect(ethCallSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
    for (const call of ethCallSpy.mock.calls) {
      expect(call[2]).toBe(SAMPLE_BLOCK);
    }
  });

  it('detects tampering, wrong expected signer, and historical gap mismatch on replay', async () => {
    const config = loadConfig({ HEDERA_NETWORK: 'mainnet' });
    const state = makeDefaultState();
    const { mirror } = createMockMirror(state);

    const snapshot = await buildSnapshot({
      config,
      mirror,
      nextId: 'assay-000002',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });

    // 1. Tamper with gapBps after signing
    const tampered = {
      ...snapshot,
      gapBps: { ...snapshot.gapBps, oraclePool: snapshot.gapBps.oraclePool + 50 },
    };
    const tamperedSig = await verifySnapshotSignature(tampered, REFEREE_ADDRESS, config.hederaChainId);
    expect(tamperedSig.valid).toBe(false);
    expect(tamperedSig.digestMatches).toBe(false);

    const tamperedReplay = await replaySnapshot(tampered, {
      config,
      mirror,
      expectedSigner: REFEREE_ADDRESS,
    });
    expect(tamperedReplay.verified).toBe(false);
    expect(tamperedReplay.signatureValid).toBe(false);

    // 2. Wrong expected signer (ENS mismatch)
    const wrongSignerReplay = await replaySnapshot(snapshot, {
      config,
      mirror,
      expectedSigner: OTHER_ADDRESS,
    });
    expect(wrongSignerReplay.signatureValid).toBe(true);
    expect(wrongSignerReplay.signerMatchesExpected).toBe(false);
    expect(wrongSignerReplay.verified).toBe(false);

    // 3. Historical on-chain state contradicts signed gap (>1 bps delta)
    const driftedMirror = createMockMirror(state, {
      historicalState: makeDefaultState({ hbarAnswer: 5_400_000n }),
    }).mirror;
    const driftedReplay = await replaySnapshot(snapshot, {
      config,
      mirror: driftedMirror,
      expectedSigner: REFEREE_ADDRESS,
    });
    expect(driftedReplay.signatureValid).toBe(true);
    expect(driftedReplay.gapDeltaBps).toBeGreaterThan(1);
    expect(driftedReplay.verified).toBe(false);
  });

  it('degrades gracefully on Supra revert, explicit 2-source mode, observe revert, and bound hit', async () => {
    const config = loadConfig({ HEDERA_NETWORK: 'mainnet' });

    // Supra reverts -> THIRD_STALE warn
    const supraDown = await buildSnapshot({
      config,
      mirror: createMockMirror(makeDefaultState({ supraReverts: true })).mirror,
      nextId: 'assay-000003',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });
    expect(supraDown.status).toBe('warn');
    expect(supraDown.reason).toBe('THIRD_STALE');
    expect(supraDown.third).toBeNull();
    expect(supraDown.gapBps.oracleThird).toBeNull();

    // Explicit 2-source mode (supraOracleAddress: null) -> OK
    const twoSource = await buildSnapshot({
      config: { ...config, supraOracleAddress: null },
      mirror: createMockMirror(makeDefaultState()).mirror,
      nextId: 'assay-000004',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });
    expect(twoSource.status).toBe('ok');
    expect(twoSource.reason).toBe('OK');
    expect(twoSource.third).toBeNull();

    // Pool observe reverts -> TWAP_UNAVAILABLE halt
    const noTwap = await buildSnapshot({
      config,
      mirror: createMockMirror(makeDefaultState({ observeReverts: true })).mirror,
      nextId: 'assay-000005',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });
    expect(noTwap.status).toBe('halt');
    expect(noTwap.reason).toBe('TWAP_UNAVAILABLE');

    // Chainlink USDC/USD hits $1.05 aggregator maxAnswer -> BOUND_HIT halt
    const boundHit = await buildSnapshot({
      config,
      mirror: createMockMirror(makeDefaultState({ usdcAnswer: 105_000_000n })).mirror,
      nextId: 'assay-000006',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });
    expect(boundHit.status).toBe('halt');
    expect(boundHit.reason).toBe('BOUND_HIT');

    // Incomplete Chainlink round (answeredInRound < roundId) fails closed with STALE_ORACLE
    const incompleteMirror: IMirrorNodeClient = {
      ...createMockMirror(makeDefaultState()).mirror,
      ethCall: vi.fn(async (to: Address, data: Hex, blockNumber?: number) => {
        if (
          to.toLowerCase() === NET.chainlinkHbarUsd.toLowerCase() &&
          data.slice(0, 10).toLowerCase() === SEL_LATEST_ROUND
        ) {
          return encodeFunctionResult({
            abi: CHAINLINK_ABI,
            functionName: 'latestRoundData',
            result: [10n, 5_081_700n, BigInt(NOW - 60), BigInt(NOW - 60), 9n],
          });
        }
        return createMockMirror(makeDefaultState()).mirror.ethCall(to, data, blockNumber);
      }),
    };
    const incompleteRound = await buildSnapshot({
      config,
      mirror: incompleteMirror,
      nextId: 'assay-000007',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });
    expect(incompleteRound.status).toBe('halt');
    expect(incompleteRound.reason).toBe('STALE_ORACLE');

    // Testnet config never routes pool/USDT reads to mainnet pool 0.0.3964804 or mainnet USDT feed
    const testnetCalls: Address[] = [];
    const testnetMirror: IMirrorNodeClient = {
      getLatestBlockNumber: async () => SAMPLE_BLOCK,
      dryRunContractCall: async () => ({ ok: true, result: '0x' }),
      ethCall: vi.fn(async (to: Address) => {
        testnetCalls.push(to);
        throw new Error('stub');
      }),
    };
    await buildSnapshot({
      config: loadConfig({ HEDERA_NETWORK: 'testnet' }),
      mirror: testnetMirror,
      nextId: 'assay-000008',
      nowSec: NOW,
      privateKey: REFEREE_KEY,
    });
    const calledLower = testnetCalls.map((a) => a.toLowerCase());
    expect(calledLower).not.toContain(NET.poolEvm.toLowerCase());
    expect(calledLower).not.toContain(NET.chainlinkUsdtUsd.toLowerCase());
  });
});

describe('createMirrorNodeClient adapter', () => {
  it('caches latest ethCall reads, separates historical block calls, and retries 429/5xx', async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      callCount++;
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (callCount === 1) {
        return new Response('rate limited', { status: 429 });
      }
      if (parsedBody.block === '80000001') {
        return new Response(JSON.stringify({ result: '0x0002' }), { status: 200 });
      }
      return new Response(JSON.stringify({ result: '0x0001' }), { status: 200 });
    });

    const client = createMirrorNodeClient('https://mirror.example.com/', {
      cacheTtlMs: 10_000,
      maxRetries: 2,
      retryBaseDelayMs: 0,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    // First call hits 429 then retries -> 2 fetch calls
    const r1 = await client.ethCall(NET.poolEvm, '0x3850c7bd');
    expect(r1).toBe('0x0001');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second identical latest call served from cache -> still 2 fetch calls
    const r2 = await client.ethCall(NET.poolEvm, '0x3850c7bd');
    expect(r2).toBe('0x0001');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Historical block call bypasses latest cache entry and sends block string
    const r3 = await client.ethCall(NET.poolEvm, '0x3850c7bd', 80_000_001);
    expect(r3).toBe('0x0002');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('never caches dryRunContractCall and decodes revert payloads cleanly', async () => {
    const revertBytes = encodeErrorResult({
      abi: parseAbi(['error Error(string reason)']),
      errorName: 'Error',
      args: ['SlippageExceeded'],
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ result: '0x000000000000000000000000000000000000000000000000000000000000002a' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            _status: {
              messages: [
                {
                  message: 'CONTRACT_REVERT_EXECUTED',
                  data: revertBytes,
                },
              ],
            },
          }),
          { status: 400 },
        ),
      );

    const client = createMirrorNodeClient('https://mirror.example.com', {
      cacheTtlMs: 10_000,
      retryBaseDelayMs: 0,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const okRes = await client.dryRunContractCall({
      from: REFEREE_ADDRESS,
      to: NET.swapRouterEvm,
      data: '0x12345678',
      gas: 1_500_000,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.result).toBeDefined();

    // Second identical dry-run must NOT be cached
    const revRes = await client.dryRunContractCall({
      from: REFEREE_ADDRESS,
      to: NET.swapRouterEvm,
      data: '0x12345678',
      gas: 1_500_000,
    });
    expect(revRes.ok).toBe(false);
    expect(revRes.result).toBe(revertBytes);
    expect(revRes.error).toContain('SlippageExceeded');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('parses getLatestBlockNumber and rejects malformed responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ blocks: [{ number: 80_555_123 }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ blocks: [] }), { status: 200 }));

    const client = createMirrorNodeClient('https://mirror.example.com', {
      retryBaseDelayMs: 0,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(await client.getLatestBlockNumber()).toBe(80_555_123);
    await expect(client.getLatestBlockNumber()).rejects.toBeInstanceOf(MirrorNodeError);
  });
});
