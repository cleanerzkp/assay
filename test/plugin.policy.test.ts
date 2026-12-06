import {
  BaseQueryTool,
  BaseTool,
  HederaAgentAPI,
  ToolDiscovery,
  TOOL_STATUS,
  classifyToolResult,
  transactionToolOutputParser,
  untypedQueryOutputParser,
  type Context,
  type Plugin,
  type PreToolExecutionParams,
} from '@hashgraph/hedera-agent-kit';
import { LedgerId, type Client } from '@hiero-ledger/sdk';
import type { Address, Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  ASSAY_POLICY_ERROR_PREFIX,
  AssayPriceIntegrityPolicy,
  DEFAULT_ASSAY_GUARDED_TOOLS,
} from '../src/plugin/index.js';
import { signSnapshotPayload } from '../src/snapshot/signer.js';
import type { ReasonCode, SignedSnapshot, SnapshotPayload, VerdictStatus } from '../src/types.js';

const REFEREE_KEY: Hex = generatePrivateKey();
const OTHER_KEY: Hex = generatePrivateKey();
const REFEREE_ADDRESS: Address = privateKeyToAccount(REFEREE_KEY).address;
const OTHER_ADDRESS: Address = privateKeyToAccount(OTHER_KEY).address;

const NOW_SEC = 1_764_900_000;
const NOW_MS = NOW_SEC * 1000;

function createMockClient(): Client {
  return { ledgerId: LedgerId.MAINNET } as unknown as Client;
}

function buildPayload(overrides: Partial<SnapshotPayload> = {}): SnapshotPayload {
  return {
    v: 2,
    id: 'snap-policy-001',
    asset: 'HBAR',
    ts: NOW_SEC - 10,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: {
        roundId: '1001',
        answer: '4952600',
        updatedAt: NOW_SEC - 30,
      },
      usdcUsd: {
        roundId: '2001',
        answer: '99976554',
        updatedAt: NOW_SEC - 30,
      },
      priceUsdc: '0.04953761',
    },
    pool: {
      id: '0.0.3964804',
      block: 80_500_000,
      windowSec: 1800,
      meanTick: 76168,
      twap: '0.04930000',
      spot: '0.04952000',
    },
    third: {
      source: 'supra',
      pairId: '75',
      price: '0.04950000',
      time: NOW_SEC - 45,
    },
    gapBps: {
      oraclePool: 48,
      oracleThird: 8,
      poolThird: 40,
    },
    ...overrides,
  };
}

async function makeSignedSnapshot(
  overrides: Partial<SnapshotPayload> = {},
  key: Hex = REFEREE_KEY,
  chainId: number = 295,
): Promise<SignedSnapshot> {
  return signSnapshotPayload(buildPayload(overrides), key, chainId);
}

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

class MockSaucerSwapTool extends BaseTool {
  method: string;
  name = 'Mock SaucerSwap Swap';
  description = 'Executes a mock HBAR/USDC swap on SaucerSwap';
  parameters = z.object({
    sellHbar: z.boolean().describe('Direction'),
    amountIn: z.number().positive().describe('Input amount'),
  });
  override outputParser = transactionToolOutputParser;
  private readonly executeSpy: (params: unknown) => void;

  constructor(method: string = 'saucerswap_swap_tool', executeSpy: (params: unknown) => void = () => {}) {
    super();
    this.method = method;
    this.executeSpy = executeSpy;
  }

  async normalizeParams(params: unknown) {
    return params;
  }

  async coreAction(normalisedParams: unknown) {
    this.executeSpy(normalisedParams);
    return {
      raw: {
        status: TOOL_STATUS.SUCCESS,
        txHash: '0xmockswap',
        params: normalisedParams,
      },
      humanMessage: 'Mock swap executed',
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return false;
  }

  override async secondaryAction(result: unknown): Promise<unknown> {
    return result;
  }
}

class MockBalanceQueryTool extends BaseQueryTool {
  method = 'get_hbar_balance_query_tool';
  name = 'Mock HBAR Balance';
  description = 'Read-only HBAR balance query';
  parameters = z.object({
    accountId: z.string().optional().describe('Account ID'),
  });
  override outputParser = untypedQueryOutputParser;

  async normalizeParams(params: unknown) {
    return params;
  }

  async coreAction() {
    return {
      raw: { status: TOOL_STATUS.SUCCESS, hbarBalance: '42.0' },
      humanMessage: 'Balance: 42.0 HBAR',
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return false;
  }

  override async secondaryAction(result: unknown): Promise<unknown> {
    return result;
  }
}

function createApiWithPolicy(
  policy: AssayPriceIntegrityPolicy,
  swapMethod: string = 'saucerswap_swap_tool',
  executeSpy: (params: unknown) => void = () => {},
): HederaAgentAPI {
  const mockPlugin: Plugin = {
    name: 'mock-defi-plugin',
    version: '1.0.0',
    tools: () => [
      new MockSaucerSwapTool(swapMethod, executeSpy),
      new MockBalanceQueryTool(),
    ],
  };

  const context: Context = {
    hooks: [policy],
  };
  const discovery = ToolDiscovery.createFromConfiguration({
    plugins: [mockPlugin],
    context,
  });
  const tools = discovery.getAllTools(context, {
    plugins: [mockPlugin],
    context,
  });

  return new HederaAgentAPI(createMockClient(), context, tools);
}

describe('AssayPriceIntegrityPolicy', () => {
  it('allows guarded swap tools when Assay returns a verified fresh status === "ok" snapshot', async () => {
    const okSnapshot = await makeSignedSnapshot();
    const fetchFn = vi.fn(async () => jsonResponse(okSnapshot));
    const executeSpy = vi.fn();

    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: fetchFn as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
      nowMs: () => NOW_MS,
    });
    const api = createApiWithPolicy(policy, 'saucerswap_swap_tool', executeSpy);

    const rawOut = await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 10 });
    const parsed = transactionToolOutputParser(rawOut);
    const classified = classifyToolResult(parsed);

    expect(classified.kind).toBe('success');
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const lastVerdict = policy.getLastVerdict();
    expect(lastVerdict).not.toBeNull();
    expect(lastVerdict?.allowed).toBe(true);
    expect(lastVerdict?.fromCache).toBe(false);
    expect(lastVerdict?.snapshot.id).toBe(okSnapshot.id);
    expect(lastVerdict?.verification?.valid).toBe(true);
    expect(lastVerdict?.verification?.signerMatchesExpected).toBe(true);
  });

  it('guards every tool in DEFAULT_ASSAY_GUARDED_TOOLS plus custom additionalTools', async () => {
    const warnSnap = await makeSignedSnapshot({
      id: 'snap-warn-tools',
      status: 'warn',
      reason: 'GAP_WARN',
      gapBps: { oraclePool: 140, oracleThird: 20, poolThird: 120 },
    });

    for (const method of [...DEFAULT_ASSAY_GUARDED_TOOLS, 'custom_dex_swap_tool']) {
      const executeSpy = vi.fn();
      const policy = new AssayPriceIntegrityPolicy({
        fetchFn: (async () => jsonResponse(warnSnap)) as unknown as typeof fetch,
        expectedSigner: REFEREE_ADDRESS,
        additionalTools: ['custom_dex_swap_tool'],
        nowMs: () => NOW_MS,
      });
      const api = createApiWithPolicy(policy, method, executeSpy);

      const rawOut = await api.run(method, { sellHbar: true, amountIn: 5 });
      const classified = classifyToolResult(transactionToolOutputParser(rawOut));
      expect(classified.kind).toBe('failure');
      if (classified.kind === 'failure') {
        expect(classified.error).toContain(ASSAY_POLICY_ERROR_PREFIX);
      }
      expect(executeSpy).not.toHaveBeenCalled();
    }
  });

  it('bypasses non-guarded tools with zero HTTP fetches', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('Should not be called for non-guarded tools');
    });
    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: fetchFn as unknown as typeof fetch,
      nowMs: () => NOW_MS,
    });
    const api = createApiWithPolicy(policy);

    const rawOut = await api.run('get_hbar_balance_query_tool', { accountId: '0.0.12345' });
    const classified = classifyToolResult(untypedQueryOutputParser(rawOut));

    expect(classified.kind).toBe('success');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each<{ status: VerdictStatus; reason: ReasonCode; gap: number }>([
    { status: 'warn', reason: 'GAP_WARN', gap: 135 },
    { status: 'warn', reason: 'TWAP_LAG', gap: 112 },
    { status: 'halt', reason: 'GAP_HALT', gap: 310 },
    { status: 'halt', reason: 'STALE_ORACLE', gap: 0 },
    { status: 'halt', reason: 'BOUND_HIT', gap: 45 },
  ])('blocks $status ($reason) verdicts and propagates error details', async ({ status, reason, gap }) => {
    const snapshot = await makeSignedSnapshot({
      id: `snap-${status}-${reason}`,
      status,
      reason,
      gapBps: { oraclePool: gap, oracleThird: null, poolThird: null },
    });
    const executeSpy = vi.fn();
    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: (async () => jsonResponse(snapshot)) as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
      nowMs: () => NOW_MS,
    });
    const api = createApiWithPolicy(policy, 'saucerswap_swap_tool', executeSpy);

    const rawOut = await api.run('saucerswap_swap_tool', { sellHbar: false, amountIn: 25 });
    const classified = classifyToolResult(transactionToolOutputParser(rawOut));

    expect(classified.kind).toBe('failure');
    if (classified.kind === 'failure') {
      expect(classified.error).toContain(ASSAY_POLICY_ERROR_PREFIX);
      expect(classified.error).toContain(`status="${status}"`);
      expect(classified.error).toContain(`reason="${reason}"`);
      expect(classified.error).toContain(`gapBps=${gap}`);
      expect(classified.error).toContain(snapshot.id);
    }
    expect(executeSpy).not.toHaveBeenCalled();

    // Also verify direct preToolExecutionHook rejects cleanly with the exact prefix
    await expect(
      policy.preToolExecutionHook(
        {
          context: { hooks: [policy] },
          rawParams: { sellHbar: false, amountIn: 25 },
          client: createMockClient(),
          toolType: 'transaction',
        } satisfies PreToolExecutionParams,
        'saucerswap_swap_tool',
      ),
    ).rejects.toThrow(ASSAY_POLICY_ERROR_PREFIX);
  });

  it('fails closed on network error, timeout, HTTP 402, HTTP 500, and malformed JSON', async () => {
    const scenarios: Array<{ label: string; fetchFn: typeof fetch; timeoutMs?: number }> = [
      {
        label: 'network throw',
        fetchFn: (async () => {
          throw new Error('ECONNREFUSED');
        }) as unknown as typeof fetch,
      },
      {
        label: 'request timeout',
        timeoutMs: 20,
        fetchFn: (() => new Promise<Response>(() => {})) as unknown as typeof fetch,
      },
      {
        label: 'HTTP 402 payment required',
        fetchFn: (async () => jsonResponse({ error: 'Payment Required' }, 402)) as unknown as typeof fetch,
      },
      {
        label: 'HTTP 500 server error',
        fetchFn: (async () => jsonResponse({ error: 'boom' }, 500)) as unknown as typeof fetch,
      },
      {
        label: 'malformed JSON',
        fetchFn: (async () =>
          new Response('{not valid json', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof fetch,
      },
    ];

    for (const scenario of scenarios) {
      const executeSpy = vi.fn();
      const policy = new AssayPriceIntegrityPolicy({
        fetchFn: scenario.fetchFn,
        timeoutMs: scenario.timeoutMs ?? 5_000,
        nowMs: () => NOW_MS,
      });
      const api = createApiWithPolicy(policy, 'saucerswap_swap_tool', executeSpy);
      const rawOut = await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 10 });
      const classified = classifyToolResult(transactionToolOutputParser(rawOut));

      expect(classified.kind, scenario.label).toBe('failure');
      if (classified.kind === 'failure') {
        expect(classified.error, scenario.label).toContain(ASSAY_POLICY_ERROR_PREFIX);
      }
      expect(executeSpy, scenario.label).not.toHaveBeenCalled();
    }
  });

  it('fails closed when required SignedSnapshot fields are missing', async () => {
    const base = await makeSignedSnapshot();
    const requiredFields: Array<keyof SignedSnapshot> = [
      'id',
      'ts',
      'status',
      'reason',
      'oracle',
      'pool',
      'gapBps',
      'sig',
      'signer',
      'digest',
    ];

    for (const field of requiredFields) {
      const broken: Record<string, unknown> = { ...base };
      delete broken[field];
      const executeSpy = vi.fn();
      const policy = new AssayPriceIntegrityPolicy({
        fetchFn: (async () => jsonResponse(broken)) as unknown as typeof fetch,
        expectedSigner: REFEREE_ADDRESS,
        nowMs: () => NOW_MS,
      });
      const api = createApiWithPolicy(policy, 'saucerswap_swap_tool', executeSpy);

      const rawOut = await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 });
      const classified = classifyToolResult(transactionToolOutputParser(rawOut));

      expect(classified.kind, `missing ${field}`).toBe('failure');
      if (classified.kind === 'failure') {
        expect(classified.error).toContain(ASSAY_POLICY_ERROR_PREFIX);
      }
      expect(executeSpy).not.toHaveBeenCalled();
    }
  });

  it('fails closed on tampered signature, mutated status, wrong expectedSigner, wrong chainId, and stale/future timestamps', async () => {
    const valid = await makeSignedSnapshot();

    // 1a. Tampered signature byte in `r`
    const tamperedRSig: SignedSnapshot = {
      ...valid,
      sig: `0x${valid.sig.startsWith('0x00') ? 'ff' : '00'}${valid.sig.slice(4)}` as Hex,
    };

    // 1b. Corrupted signature byte in `s`
    const sByte = valid.sig.slice(66, 68).toLowerCase();
    const tamperedSSig: SignedSnapshot = {
      ...valid,
      sig: `${valid.sig.slice(0, 66)}${sByte === '00' ? 'ff' : '00'}${valid.sig.slice(68)}` as Hex,
    };

    // 1c. Deterministic wrong recovery byte `v` (flip yParity 0 <-> 1)
    const vByte = valid.sig.slice(-2).toLowerCase();
    const flippedV = vByte === '1b' || vByte === '00' ? '1c' : '1b';
    const wrongVSig: SignedSnapshot = {
      ...valid,
      sig: `${valid.sig.slice(0, -2)}${flippedV}` as Hex,
    };

    // 2. Signed as halt, payload mutated to ok without re-signing
    const signedHalt = await makeSignedSnapshot({ status: 'halt', reason: 'GAP_HALT' });
    const mutatedStatus: SignedSnapshot = { ...signedHalt, status: 'ok', reason: 'OK' };

    // 3. Stale snapshot (181s old with maxSnapshotAgeSec=180)
    const staleSnap = await makeSignedSnapshot({ ts: NOW_SEC - 181 });

    // 4. Future timestamp (> 60s skew)
    const futureSnap = await makeSignedSnapshot({ ts: NOW_SEC + 61 });

    // 5. Wrong chainId (signed for testnet 296, verified as mainnet 295)
    const wrongChainSnap = await makeSignedSnapshot({}, REFEREE_KEY, 296);

    const cases: Array<{ label: string; snapshot: SignedSnapshot; expectedSigner?: Address }> = [
      { label: 'tampered signature (r mutated)', snapshot: tamperedRSig, expectedSigner: REFEREE_ADDRESS },
      { label: 'tampered signature (s corrupted)', snapshot: tamperedSSig, expectedSigner: REFEREE_ADDRESS },
      { label: 'tampered signature (v flipped)', snapshot: wrongVSig, expectedSigner: REFEREE_ADDRESS },
      { label: 'mutated status', snapshot: mutatedStatus, expectedSigner: REFEREE_ADDRESS },
      { label: 'wrong expectedSigner', snapshot: valid, expectedSigner: OTHER_ADDRESS },
      { label: 'stale snapshot', snapshot: staleSnap, expectedSigner: REFEREE_ADDRESS },
      { label: 'future snapshot', snapshot: futureSnap, expectedSigner: REFEREE_ADDRESS },
      { label: 'wrong chainId', snapshot: wrongChainSnap, expectedSigner: REFEREE_ADDRESS },
    ];

    for (const c of cases) {
      const executeSpy = vi.fn();
      const policy = new AssayPriceIntegrityPolicy({
        fetchFn: (async () => jsonResponse(c.snapshot)) as unknown as typeof fetch,
        expectedSigner: c.expectedSigner,
        nowMs: () => NOW_MS,
      });
      const api = createApiWithPolicy(policy, 'saucerswap_swap_tool', executeSpy);
      const rawOut = await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 2 });
      const classified = classifyToolResult(transactionToolOutputParser(rawOut));

      expect(classified.kind, c.label).toBe('failure');
      if (classified.kind === 'failure') {
        expect(classified.error, c.label).toContain(ASSAY_POLICY_ERROR_PREFIX);
      }
      expect(executeSpy, c.label).not.toHaveBeenCalled();
    }
  });

  it('caches verified ok verdicts within TTL, expires cleanly, and never caches failures', async () => {
    let clockMs = NOW_MS;
    const okSnap1 = await makeSignedSnapshot({ id: 'snap-cache-1', ts: NOW_SEC - 5 });
    const warnSnap2 = await makeSignedSnapshot({
      id: 'snap-cache-2',
      ts: NOW_SEC + 35,
      status: 'warn',
      reason: 'GAP_WARN',
      gapBps: { oraclePool: 145, oracleThird: null, poolThird: null },
    });
    const okSnap3 = await makeSignedSnapshot({ id: 'snap-cache-3', ts: NOW_SEC + 40 });

    const queue: Array<() => Response> = [
      () => jsonResponse(okSnap1),
      () => jsonResponse(warnSnap2),
      () => jsonResponse(okSnap3),
    ];

    const fetchFn = vi.fn(async () => {
      const next = queue.shift();
      if (!next) throw new Error('Unexpected fetch');
      return next();
    });
    const executeSpy = vi.fn();

    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: fetchFn as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
      cacheTtlMs: 30_000,
      maxSnapshotAgeSec: 180,
      nowMs: () => clockMs,
    });
    const api = createApiWithPolicy(policy, 'saucerswap_swap_tool', executeSpy);

    // Call 1: fetches okSnap1
    const r1 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 5 })),
    );
    expect(r1.kind).toBe('success');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(policy.getLastVerdict()?.fromCache).toBe(false);

    // Call 2 (+10s, inside 30s TTL and inside 180s age): cache hit -> 0 extra fetches
    clockMs += 10_000;
    const r2 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 5 })),
    );
    expect(r2.kind).toBe('success');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(executeSpy).toHaveBeenCalledTimes(2);
    expect(policy.getLastVerdict()?.fromCache).toBe(true);

    // Call 3 (+35s total, TTL expired): refetches warnSnap2 -> blocks and is NOT cached
    clockMs += 25_000;
    const r3 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 5 })),
    );
    expect(r3.kind).toBe('failure');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(executeSpy).toHaveBeenCalledTimes(2);
    expect(policy.getLastVerdict()?.allowed).toBe(false);

    // Call 4 (+1s): failure was NOT cached, so refetches okSnap3 -> succeeds
    clockMs += 1_000;
    const r4 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 5 })),
    );
    expect(r4.kind).toBe('success');
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(executeSpy).toHaveBeenCalledTimes(3);

    // clearCache() forces next call to refetch
    policy.clearCache();
    expect(queue.length).toBe(0);
    queue.push(() => jsonResponse(okSnap3));
    const r5 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 5 })),
    );
    expect(r5.kind).toBe('success');
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('invalidates cached ok verdict when snapshot age exceeds maxSnapshotAgeSec before cacheTtlMs expires', async () => {
    let clockMs = NOW_MS;
    const nearStaleSnap = await makeSignedSnapshot({
      id: 'snap-near-stale',
      ts: NOW_SEC - 175,
    });
    const freshSnap = await makeSignedSnapshot({
      id: 'snap-fresh',
      ts: NOW_SEC + 10,
    });

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(nearStaleSnap))
      .mockResolvedValueOnce(jsonResponse(freshSnap));

    const policy = new AssayPriceIntegrityPolicy({
      fetchFn,
      expectedSigner: REFEREE_ADDRESS,
      cacheTtlMs: 30_000,
      maxSnapshotAgeSec: 180,
      nowMs: () => clockMs,
    });
    const api = createApiWithPolicy(policy);

    await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Advance only 10s (within cacheTtlMs=30s), but snapshot age becomes 185s > maxSnapshotAgeSec=180s
    clockMs += 10_000;
    const r2 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 })),
    );
    expect(r2.kind).toBe('success');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(policy.getLastVerdict()?.snapshot.id).toBe('snap-fresh');
  });

  it('supports requireSignatureVerification: false when testing unsigned/custom signers', async () => {
    const otherSigned = await makeSignedSnapshot({}, OTHER_KEY);
    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: (async () => jsonResponse(otherSigned)) as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
      requireSignatureVerification: false,
      nowMs: () => NOW_MS,
    });
    const api = createApiWithPolicy(policy);

    const result = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 })),
    );
    expect(result.kind).toBe('success');
    expect(policy.getLastVerdict()?.verification).toBeNull();
  });

  it('fails closed when response body stalls past timeoutMs after headers or exceeds byte cap', async () => {
    const slowBodyFetch: typeof fetch = vi.fn(async (_input, init) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"id":'));
          init?.signal?.addEventListener('abort', () => {
            try {
              controller.error(init.signal?.reason ?? new Error('aborted'));
            } catch {
              // stream already closed
            }
          });
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

    const slowPolicy = new AssayPriceIntegrityPolicy({
      fetchFn: slowBodyFetch,
      timeoutMs: 25,
      nowMs: () => NOW_MS,
    });
    const slowApi = createApiWithPolicy(slowPolicy);
    const slowRes = classifyToolResult(
      transactionToolOutputParser(await slowApi.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 })),
    );
    expect(slowRes.kind).toBe('failure');
    if (slowRes.kind === 'failure') {
      expect(slowRes.error).toContain(ASSAY_POLICY_ERROR_PREFIX);
      expect(slowRes.error).toContain('timed out');
    }

    const hugeFetch: typeof fetch = vi.fn(async () => {
      const bigPayload = JSON.stringify({ pad: 'a'.repeat(300_000) });
      return new Response(bigPayload, { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const cappedPolicy = new AssayPriceIntegrityPolicy({
      fetchFn: hugeFetch,
      nowMs: () => NOW_MS,
    });
    const cappedApi = createApiWithPolicy(cappedPolicy);
    const cappedRes = classifyToolResult(
      transactionToolOutputParser(await cappedApi.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 })),
    );
    expect(cappedRes.kind).toBe('failure');
    if (cappedRes.kind === 'failure') {
      expect(cappedRes.error).toContain(ASSAY_POLICY_ERROR_PREFIX);
      expect(cappedRes.error).toContain('exceeded');
    }
  });
});
