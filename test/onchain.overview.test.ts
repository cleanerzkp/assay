import { describe, expect, it, vi } from 'vitest';
import { encodeErrorResult, encodeFunctionData, type Hex } from 'viem';
import { loadConfig } from '../src/config.js';
import { ASSAY_GUARD_ABI, encodeGuardExecute } from '../src/guard/index.js';
import {
  createOnChainOverviewFetcher,
  DEFAULT_ONCHAIN_CACHE_TTL_MS,
  VERIFIED_ONCHAIN_PROOFS,
} from '../src/onchain/index.js';
import type { SignedSnapshot } from '../src/types.js';

function makeMainnetConfig(overrides?: Record<string, string>) {
  return loadConfig({
    HEDERA_NETWORK: 'mainnet',
    TRADER_ACCOUNT_ID: '0.0.10976821',
    GUARD_ADDRESS: VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress,
    HCS_TOPIC_ID: '0.0.10976874',
    ENS_NAME: 'assay.eth',
    ERC8004_AGENT_ID: '350',
    SQLITE_PATH: ':memory:',
    ...overrides,
  });
}

function makeLatestSnapshot(): SignedSnapshot {
  return {
    v: 2,
    id: 'assay-000410',
    asset: 'HBAR',
    ts: 1_764_973_000,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: { roundId: '1', answer: '5000000', updatedAt: 1_764_972_990 }, // $0.05
      usdcUsd: { roundId: '2', answer: '100000000', updatedAt: 1_764_972_980 },
      priceUsdc: '0.05000000',
    },
    pool: {
      id: '0.0.3964804',
      block: 80_000_000,
      windowSec: 1800,
      meanTick: 75000,
      twap: '0.05000000',
      spot: '0.05000000',
    },
    third: null,
    gapBps: { oraclePool: 0, oracleThird: null, poolThird: null },
    sig: ('0x' + '11'.repeat(65)) as Hex,
    signer: '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd',
    digest: ('0x' + '22'.repeat(32)) as Hex,
  };
}

describe('createOnChainOverviewFetcher', () => {
  it('parses guard balances, executions, trader account, and HCS messages with 30s cache + coalescing', async () => {
    let now = 1_764_973_000_000;
    const revB64 = Buffer.from(
      JSON.stringify({
        v: 1,
        type: 'rev',
        ts: 1_764_972_900,
        payer: '0.0.912345',
        amountUsd: 0.01,
        snapshotId: 'assay-000409',
      }),
      'utf8',
    ).toString('base64');
    const decisionB64 = Buffer.from(
      JSON.stringify({
        v: 1,
        type: 'decision',
        ts: 1_764_972_850,
        action: 'rebalance',
        sellHbar: true,
        amountUsd: 5.0,
        guardStatus: 'reverted',
        revertError: 'GapTooWide(295)',
      }),
      'utf8',
    ).toString('base64');
    const beatB64 = Buffer.from(
      JSON.stringify({
        v: 1,
        type: 'beat',
        ts: 1_764_972_800,
        status: 'ok',
        gapOraclePoolBps: 12,
        oraclePriceUsdc: '0.05274889',
        runwayDays: 320.5,
      }),
      'utf8',
    ).toString('base64');

    const executeSellCalldata = encodeGuardExecute({
      sellHbar: true,
      amountIn: 10_000_000_000n,
      minOutQuote: 5_000_000n,
      deadline: 1_764_973_120n,
    });
    const associateCalldata = encodeFunctionData({
      abi: ASSAY_GUARD_ABI,
      functionName: 'associateTokens',
    });
    const gapRevertHex = encodeErrorResult({
      abi: ASSAY_GUARD_ABI,
      errorName: 'GapTooWide',
      args: [295],
    });

    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/contracts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}`)) {
        return new Response(JSON.stringify({ contract_id: '0.0.10978610' }), { status: 200 });
      }
      if (url.endsWith('/api/v1/accounts/0.0.10978610/tokens?limit=100')) {
        return new Response(
          JSON.stringify({
            tokens: [
              { token_id: '0.0.1456986', balance: 40_000_000_000 }, // 400 WHBAR ($20 @ $0.05)
              { token_id: '0.0.456858', balance: 18_000_000 }, // 18 USDC ($18)
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/api/v1/contracts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}/results`)) {
        return new Response(
          JSON.stringify({
            results: [
              {
                hash: '0x21176ef42f9fb83dad95d0a2b99ae413390ecd98c823cfb3ae7c8653a178b701',
                timestamp: '1764972900.123456789',
                result: 'SUCCESS',
                gas_used: 412345,
                from: '0xf27835b4e50c1e9bfddbb61e56e751eab81180a6',
                function_parameters: executeSellCalldata,
              },
              {
                hash: '0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5',
                timestamp: '1764972850.000000000',
                result: 'CONTRACT_REVERT_EXECUTED',
                gas_used: 185000,
                from: '0xf27835b4e50c1e9bfddbb61e56e751eab81180a6',
                function_parameters: associateCalldata,
                error_message: gapRevertHex,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/accounts/0.0.10976821')) {
        return new Response(
          JSON.stringify({
            account: '0.0.10976821',
            evm_address: '0xf27835b4e50c1e9bfddbb61e56e751eab81180a6',
            balance: {
              balance: 5_122_000_000, // 51.22 HBAR
              tokens: [{ token_id: '0.0.456858', balance: 1_000_000 }], // 1 USDC
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/topics/0.0.10976874/messages')) {
        return new Response(
          JSON.stringify({
            messages: [
              { sequence_number: 47, consensus_timestamp: '1764972901.000000000', message: revB64 },
              { sequence_number: 46, consensus_timestamp: '1764972851.000000000', message: decisionB64 },
              { sequence_number: 45, consensus_timestamp: '1764972801.000000000', message: beatB64 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

    const fetcher = createOnChainOverviewFetcher({
      config: makeMainnetConfig(),
      refereeAddress: '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd',
      getLatestSnapshot: makeLatestSnapshot,
      fetchFn: mockFetch as unknown as typeof fetch,
      nowMs: () => now,
    });

    // Concurrent calls coalesce into a single Mirror Node batch (5 HTTP GETs total)
    const [first, second] = await Promise.all([fetcher(), fetcher()]);
    expect(mockFetch).toHaveBeenCalledTimes(5);
    expect(first).toBe(second);
    expect(first.degraded).toBe(false);
    expect(first.errors).toEqual([]);
    expect(first.guard.entityId).toBe('0.0.10978610');
    expect(first.guard.verificationStatus).toBe('exact_match');
    expect(first.guard.balances.whbarHuman).toBe(400);
    expect(first.guard.balances.usdcHuman).toBe(18);
    expect(first.guard.balances.totalUsdEstimate).toBe(38);
    expect(first.guard.balances.whbarSharePct).toBeCloseTo(52.6, 1);
    expect(first.guard.recentExecutions).toHaveLength(2);
    expect(first.guard.recentExecutions[0]?.result).toBe('SUCCESS');
    expect(first.guard.recentExecutions[0]?.methodName).toBe('execute(sell WHBAR)');
    expect(first.guard.recentExecutions[0]?.decodedError).toBeNull();
    expect(first.guard.recentExecutions[1]?.methodName).toBe('associateTokens()');
    expect(first.guard.recentExecutions[1]?.decodedError).toBe('GapTooWide(295)');
    expect(first.trader.hbarHuman).toBe(51.22);
    expect(first.trader.usdcHuman).toBe(1);
    expect(first.trader.evmAddress).toBe('0xf27835b4e50c1e9bfddbb61e56e751eab81180a6');
    expect(first.hcs.latestSequence).toBe(47);
    expect(first.hcs.recentMessages[0]?.type).toBe('rev');
    expect(first.hcs.recentMessages[0]?.summary).toContain('$0.01 USDC from 0.0.912345');
    expect(first.hcs.recentMessages[1]?.type).toBe('decision');
    expect(first.hcs.recentMessages[1]?.summary).toContain('GapTooWide(295)');
    expect(first.hcs.recentMessages[2]?.type).toBe('beat');
    expect(first.hcs.recentMessages[2]?.summary).toContain('12 bps');
    expect(first.hcs.recentMessages[2]?.summary).toContain('$0.0527');

    // Within TTL -> returns cached without fetching again
    now += DEFAULT_ONCHAIN_CACHE_TTL_MS - 1_000;
    await fetcher();
    expect(mockFetch).toHaveBeenCalledTimes(5);

    // Past TTL -> refreshes cleanly
    now += 2_000;
    await fetcher();
    expect(mockFetch).toHaveBeenCalledTimes(10);
  });

  it('degrades gracefully on Mirror Node failures without throwing and handles unconfigured addresses', async () => {
    const failingFetch = vi.fn(async () => new Response('upstream down', { status: 503 }));
    const fetcher = createOnChainOverviewFetcher({
      config: makeMainnetConfig(),
      refereeAddress: null,
      fetchFn: failingFetch as unknown as typeof fetch,
      cacheTtlMs: 0,
    });

    const degraded = await fetcher();
    expect(degraded.degraded).toBe(true);
    expect(degraded.errors.length).toBeGreaterThanOrEqual(3);
    expect(degraded.verifiedProofs.mainnetGuardEntityId).toBe('0.0.10978610');
    expect(degraded.verifiedProofs.testnetErc8004AgentId).toBe('350');

    const minimalFetch = vi.fn();
    const unconfiguredFetcher = createOnChainOverviewFetcher({
      config: loadConfig({ HEDERA_NETWORK: 'testnet', SQLITE_PATH: ':memory:' }),
      refereeAddress: null,
      fetchFn: minimalFetch as unknown as typeof fetch,
    });
    const empty = await unconfiguredFetcher();
    expect(minimalFetch).not.toHaveBeenCalled();
    expect(empty.degraded).toBe(false);
    expect(empty.guard.configured).toBe(false);
    expect(empty.trader.configured).toBe(false);
    expect(empty.hcs.configured).toBe(false);
    expect(empty.network).toBe('testnet');
    expect(empty.chainId).toBe(296);
  });

  it('follows same-origin token pagination, falls back to guardAddress and trader /tokens, and ignores off-origin links.next', async () => {
    const requestedUrls: string[] = [];
    const pagedFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.endsWith(`/api/v1/contracts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}`)) {
        // Malformed contract_id forces fallback to guardAddr for /accounts/{id}/tokens
        return new Response(JSON.stringify({ contract_id: 'not-an-entity-id' }), { status: 200 });
      }
      if (url.endsWith(`/api/v1/accounts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}/tokens?limit=100`)) {
        return new Response(
          JSON.stringify({
            tokens: [{ token_id: '0.0.1456986', balance: 25_000_000_000 }], // 250 WHBAR
            links: { next: `/api/v1/accounts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}/tokens?limit=100&cursor=p2` },
          }),
          { status: 200 },
        );
      }
      if (url.includes('cursor=p2')) {
        return new Response(
          JSON.stringify({
            tokens: [{ token_id: '0.0.456858', balance: 12_500_000 }], // 12.5 USDC
            links: { next: 'https://evil.example/api/v1/steal' },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/results')) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/accounts/0.0.10976821')) {
        // Inline balance.tokens omitted -> must fall back to /accounts/0.0.10976821/tokens?limit=100
        return new Response(
          JSON.stringify({
            account: '0.0.10976821',
            evm_address: '0xf27835b4e50c1e9bfddbb61e56e751eab81180a6',
            balance: { balance: 4_200_000_000 },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/accounts/0.0.10976821/tokens?limit=100')) {
        return new Response(
          JSON.stringify({
            tokens: [
              { token_id: '0.0.456858', balance: 3_000_000 },
              { token_id: '0.0.1456986', balance: 5_000_000_000 },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/topics/0.0.10976874/messages')) {
        return new Response(JSON.stringify({ messages: [] }), { status: 200 });
      }
      return new Response('unexpected', { status: 404 });
    });

    const fetcher = createOnChainOverviewFetcher({
      config: makeMainnetConfig(),
      refereeAddress: null,
      getLatestSnapshot: makeLatestSnapshot,
      fetchFn: pagedFetch as unknown as typeof fetch,
      cacheTtlMs: 0,
    });

    const overview = await fetcher();
    expect(overview.degraded).toBe(false);
    expect(overview.guard.entityId).toBeNull();
    expect(overview.guard.balances.whbarHuman).toBe(250);
    expect(overview.guard.balances.usdcHuman).toBe(12.5);
    expect(overview.trader.hbarHuman).toBe(42);
    expect(overview.trader.usdcHuman).toBe(3);
    expect(overview.trader.whbarHuman).toBe(50);
    expect(requestedUrls.some((u) => u.includes('evil.example'))).toBe(false);
  });

  it('handles execution decoder edge cases, empty HCS timestamps, and WHBAR=0 / USDC>0 valuation without HBAR price', async () => {
    const longRevertErr = encodeErrorResult({
      abi: [
        {
          type: 'error',
          name: 'Error',
          inputs: [{ name: 'message', type: 'string' }],
        },
      ],
      errorName: 'Error',
      args: ['Slippage floor exceeded during mainnet swap path verification check'],
    });
    expect(longRevertErr.length).toBeGreaterThan(140);

    const largeBeatB64 = Buffer.from(
      JSON.stringify({
        v: 1,
        type: 'beat',
        ts: 1_764_973_111,
        status: 'ok',
        gapOraclePoolBps: 5,
        oraclePriceUsdc: '0.0525',
        runwayDays: 95.4,
        note: 'x'.repeat(1200),
      }),
      'utf8',
    ).toString('base64');

    const nullJsonB64 = Buffer.from('null', 'utf8').toString('base64');
    const deployInitcode = (`0x6101e0604052` + '00'.repeat(120)) as Hex;

    const edgeFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/contracts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}`)) {
        return new Response(JSON.stringify({ contract_id: '0.0.10978610' }), { status: 200 });
      }
      if (url.endsWith('/api/v1/accounts/0.0.10978610/tokens?limit=100')) {
        return new Response(
          JSON.stringify({
            tokens: [
              { token_id: '0.0.1456986', balance: 0 }, // 0 WHBAR
              { token_id: '0.0.456858', balance: 18_500_000 }, // 18.50 USDC
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/results')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                hash: '0xaaaa',
                timestamp: '1764973000.0',
                result: 'CONTRACT_REVERT_EXECUTED',
                function_parameters: '0xzzzzzzzzzz'.repeat(25), // malformed non-hex >200 chars -> must be null
                error_message: longRevertErr,
              },
              {
                hash: '0xbbbb',
                timestamp: '1764972000.0',
                result: 'SUCCESS',
                function_parameters: deployInitcode,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/accounts/0.0.10976821')) {
        // 25 unrelated dust tokens -> truncated inline list, triggers /tokens?limit=100 fallback
        const dustTokens = Array.from({ length: 25 }, (_, i) => ({
          token_id: `0.0.${900000 + i}`,
          balance: 1,
        }));
        return new Response(
          JSON.stringify({
            account: '0.0.10976821',
            balance: { balance: 1_000_000_000, tokens: dustTokens },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/accounts/0.0.10976821/tokens?limit=100')) {
        return new Response(
          JSON.stringify({
            tokens: [{ token_id: '0.0.456858', balance: 2_250_000 }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/topics/0.0.10976874/messages')) {
        return new Response(
          JSON.stringify({
            messages: [
              { sequence_number: 51, consensus_timestamp: '', message: nullJsonB64 },
              { sequence_number: 50, consensus_timestamp: '1764973111.0', message: largeBeatB64 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

    const fetcher = createOnChainOverviewFetcher({
      config: makeMainnetConfig(),
      refereeAddress: null,
      getLatestSnapshot: () => null, // No HBAR/USD price available
      fetchFn: edgeFetch as unknown as typeof fetch,
      cacheTtlMs: 0,
    });

    const overview = await fetcher();
    expect(overview.degraded).toBe(false);
    // WHBAR=0 and USDC=18.50 still yields exact USD estimate and 0% WHBAR share even without snapshot
    expect(overview.guard.balances.whbarHuman).toBe(0);
    expect(overview.guard.balances.usdcHuman).toBe(18.5);
    expect(overview.guard.balances.totalUsdEstimate).toBe(18.5);
    expect(overview.guard.balances.whbarSharePct).toBe(0);

    // Malformed non-hex fnParams is null; >140 char Error(string) decoded before truncation; deploy initcode decoded
    expect(overview.guard.recentExecutions[0]?.selector).toBeNull();
    expect(overview.guard.recentExecutions[0]?.methodName).toBeNull();
    expect(overview.guard.recentExecutions[0]?.decodedError).toBe(
      'Error(Slippage floor exceeded during mainnet swap path verification check)',
    );
    expect(overview.guard.recentExecutions[1]?.methodName).toBe('deploy AssayGuard');

    // Truncated inline trader tokens recovered via /tokens?limit=100 fallback
    expect(overview.trader.usdcHuman).toBe(2.25);

    // Empty consensus_timestamp produces ts=null (never 0) and >1024-byte JSON parses cleanly
    expect(overview.hcs.recentMessages[0]?.ts).toBeNull();
    expect(overview.hcs.recentMessages[0]?.type).toBe('unknown');
    expect(overview.hcs.recentMessages[1]?.type).toBe('beat');
    expect(overview.hcs.recentMessages[1]?.summary).toContain('95.4d runway');
  });

  it('falls back to guardAddress /tokens if resolved /accounts/{entityId}/tokens fails', async () => {
    const tokenUrls: string[] = [];
    const fallbackFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/contracts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}`)) {
        return new Response(JSON.stringify({ contract_id: '0.0.10978610' }), { status: 200 });
      }
      if (url.includes('/tokens?limit=100')) {
        tokenUrls.push(url);
        if (url.includes('/accounts/0.0.10978610/tokens')) {
          return new Response('not indexed by entity id', { status: 404 });
        }
        return new Response(
          JSON.stringify({
            tokens: [
              { token_id: '0.0.1456986', balance: 40_000_000_000 },
              { token_id: '0.0.456858', balance: 18_000_000 },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/results')) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/accounts/0.0.10976821')) {
        return new Response(
          JSON.stringify({ account: '0.0.10976821', balance: { balance: 100_000_000, tokens: [] } }),
          { status: 200 },
        );
      }
      if (url.includes('/topics/0.0.10976874/messages')) {
        return new Response(JSON.stringify({ messages: [] }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const fetcher = createOnChainOverviewFetcher({
      config: makeMainnetConfig(),
      refereeAddress: null,
      getLatestSnapshot: makeLatestSnapshot,
      fetchFn: fallbackFetch as unknown as typeof fetch,
      cacheTtlMs: 0,
    });

    const overview = await fetcher();
    expect(overview.degraded).toBe(false);
    expect(overview.guard.entityId).toBe('0.0.10978610');
    expect(overview.guard.balances.whbarHuman).toBe(400);
    expect(overview.guard.balances.usdcHuman).toBe(18);
    expect(tokenUrls).toHaveLength(2);
    expect(tokenUrls[0]).toContain('/accounts/0.0.10978610/tokens?limit=100');
    expect(tokenUrls[1]).toContain(
      `/accounts/${VERIFIED_ONCHAIN_PROOFS.mainnetGuardAddress}/tokens?limit=100`,
    );
  });
});
