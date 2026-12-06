import { readFileSync } from 'node:fs';
import {
  BaseQueryTool,
  BaseTransactionTool,
  HederaAgentAPI,
  TOOL_STATUS,
  TOOL_TYPE,
  ToolDiscovery,
  classifyToolResult,
  transactionToolOutputParser,
  untypedQueryOutputParser,
  type Context,
  type Plugin,
} from '@hashgraph/hedera-agent-kit';
import { LedgerId, type Client } from '@hiero-ledger/sdk';
import type { Address, Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  ASSAY_CHECK_TOOL,
  AssayAuditHook,
  AssayPriceIntegrityPolicy,
  DEFAULT_ASSAY_AUDIT_TOOLS,
  createAssayPlugin,
  type AssayAuditEvent,
  type AssayContextAuditSummary,
} from '../src/plugin/index.js';
import { signSnapshotPayload } from '../src/snapshot/signer.js';
import type { SignedSnapshot, SnapshotPayload } from '../src/types.js';

const REFEREE_KEY: Hex = generatePrivateKey();
const REFEREE_ADDRESS: Address = privateKeyToAccount(REFEREE_KEY).address;
const NOW_SEC = 1_764_900_000;
const NOW_MS = NOW_SEC * 1000;

function createMockClient(): Client {
  return { ledgerId: LedgerId.MAINNET } as unknown as Client;
}

function buildPayload(overrides: Partial<SnapshotPayload> = {}): SnapshotPayload {
  return {
    v: 2,
    id: 'snap-hook-001',
    asset: 'HBAR',
    ts: NOW_SEC - 10,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: { roundId: '1001', answer: '4952600', updatedAt: NOW_SEC - 20 },
      usdcUsd: { roundId: '2001', answer: '99976554', updatedAt: NOW_SEC - 20 },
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
      time: NOW_SEC - 30,
    },
    gapBps: {
      oraclePool: 44,
      oracleThird: 8,
      poolThird: 36,
    },
    ...overrides,
  };
}

async function makeSignedSnapshot(overrides: Partial<SnapshotPayload> = {}): Promise<SignedSnapshot> {
  return signSnapshotPayload(buildPayload(overrides), REFEREE_KEY, 295);
}

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

class MockSwapTool extends BaseTransactionTool {
  method = 'saucerswap_swap_tool';
  name = 'Mock SaucerSwap Swap';
  description = 'Mock swap tool for hook + policy integration tests';
  parameters = z.object({
    sellHbar: z.boolean().describe('Direction'),
    amountIn: z.number().positive().describe('Input amount'),
  });
  override outputParser = transactionToolOutputParser;
  private readonly onCore: () => void;
  private readonly resultFactory: () => { raw: Record<string, unknown>; humanMessage: string };

  constructor(
    onCore: () => void = () => {},
    resultFactory: () => { raw: Record<string, unknown>; humanMessage: string } = () => ({
      raw: { status: TOOL_STATUS.SUCCESS, txHash: '0xswapok' },
      humanMessage: 'Swap completed',
    }),
  ) {
    super();
    this.onCore = onCore;
    this.resultFactory = resultFactory;
  }

  async normalizeParams(params: unknown) {
    return Object.freeze({ ...(params as Record<string, unknown>) });
  }

  async coreAction() {
    this.onCore();
    return this.resultFactory();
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
  name = 'Mock Balance Query';
  description = 'Mock unrelated query tool';
  parameters = z.object({
    accountId: z.string().optional().describe('Account ID'),
  });
  override outputParser = untypedQueryOutputParser;

  async normalizeParams(params: unknown) {
    return params;
  }

  async coreAction() {
    return {
      raw: { status: TOOL_STATUS.SUCCESS, hbarBalance: '100' },
      humanMessage: '100 HBAR',
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return false;
  }

  override async secondaryAction(result: unknown): Promise<unknown> {
    return result;
  }
}

function buildApi(opts: {
  context: Context;
  checkFetchFn?: typeof fetch;
  swapTool?: MockSwapTool;
}): HederaAgentAPI {
  const swapPlugin: Plugin = {
    name: 'mock-swap-and-balance-plugin',
    version: '1.0.0',
    tools: () => [
      opts.swapTool ?? new MockSwapTool(),
      new MockBalanceQueryTool(),
    ],
  };

  const assayPlug = createAssayPlugin({
    fetchFn: opts.checkFetchFn,
    expectedSigner: REFEREE_ADDRESS,
  });

  const config = {
    plugins: [swapPlugin, assayPlug],
    context: opts.context,
  };
  const discovery = ToolDiscovery.createFromConfiguration(config);
  const tools = discovery.getAllTools(opts.context, config);

  return new HederaAgentAPI(createMockClient(), opts.context, tools);
}

describe('AssayAuditHook', () => {
  it('records duration, linked policy verdict, and context.assayAudit without mutating frozen rawParams or normalisedParams', async () => {
    const okSnapshot = await makeSignedSnapshot();
    let clockMs = NOW_MS;

    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: (async () => jsonResponse(okSnapshot)) as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
      nowMs: () => clockMs,
      cacheTtlMs: 30_000,
    });

    const events: AssayAuditEvent[] = [];
    const auditHook = new AssayAuditHook({
      policy,
      nowMs: () => clockMs,
      onEvent: (ev) => {
        events.push(ev);
      },
    });

    expect(auditHook.name).toBe('Assay Audit Hook');
    expect(auditHook.relevantTools).toEqual([...DEFAULT_ASSAY_AUDIT_TOOLS]);

    const swapTool = new MockSwapTool(() => {
      clockMs += 42;
    });
    const context: Context = {
      hooks: [policy, auditHook],
    };
    const api = buildApi({
      context,
      checkFetchFn: (async () => jsonResponse(okSnapshot)) as unknown as typeof fetch,
      swapTool,
    });

    // Freeze rawParams so any accidental property mutation throws immediately
    const frozenInput = Object.freeze({ sellHbar: true, amountIn: 10 });
    const swapOut1 = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', frozenInput)),
    );
    expect(swapOut1.kind).toBe('success');
    expect(Object.keys(frozenInput)).toEqual(['sellHbar', 'amountIn']);

    // Second swap hits policy TTL cache and adds another 15ms
    const swapTool2ClockStep = 15;
    const swapOut2 = classifyToolResult(
      transactionToolOutputParser(
        await api.run('saucerswap_swap_tool', Object.freeze({ sellHbar: false, amountIn: 5 })),
      ),
    );
    expect(swapOut2.kind).toBe('success');

    // Also audit assay_check_tool (query toolType)
    clockMs += swapTool2ClockStep;
    const checkOut = classifyToolResult(
      untypedQueryOutputParser(await api.run(ASSAY_CHECK_TOOL, {})),
    );
    expect(checkOut.kind).toBe('success');

    const log = auditHook.getAuditLog();
    expect(log).toHaveLength(3);
    expect(events).toHaveLength(3);

    expect(log[0]).toMatchObject({
      method: 'saucerswap_swap_tool',
      toolType: TOOL_TYPE.TRANSACTION,
      status: 'ok',
      error: null,
      durationMs: 42,
      verdict: {
        snapshotId: okSnapshot.id,
        status: 'ok',
        reason: 'OK',
        gapOraclePoolBps: 44,
        allowed: true,
        fromCache: false,
        signatureValid: true,
      },
    });

    expect(log[1]?.verdict?.fromCache).toBe(true);
    expect(log[2]).toMatchObject({
      method: ASSAY_CHECK_TOOL,
      toolType: TOOL_TYPE.QUERY,
      status: 'ok',
      verdict: null,
    });

    const summary = (context as unknown as { assayAudit: AssayContextAuditSummary }).assayAudit;
    expect(summary.totalCalls).toBe(3);
    expect(summary.okCalls).toBe(3);
    expect(summary.errorCalls).toBe(0);
    expect(summary.byMethod['saucerswap_swap_tool']).toBe(2);
    expect(summary.byMethod[ASSAY_CHECK_TOOL]).toBe(1);
    expect(summary.lastEvent?.id).toBe(log[2]?.id);
    expect(summary.events).toHaveLength(3);
  });

  it('filters out unrelated tools when auditAllTools is false, and captures all when auditAllTools is true', async () => {
    const filteredHook = new AssayAuditHook({ auditAllTools: false });
    const filteredContext: Context = { hooks: [filteredHook] };
    const apiFiltered = buildApi({ context: filteredContext });

    const balRes = classifyToolResult(
      untypedQueryOutputParser(await apiFiltered.run('get_hbar_balance_query_tool', {})),
    );
    expect(balRes.kind).toBe('success');
    expect(filteredHook.getAuditLog()).toHaveLength(0);
    expect((filteredContext as Record<string, unknown>).assayAudit).toBeUndefined();

    const allHook = new AssayAuditHook({ auditAllTools: true });
    expect(allHook.relevantTools).toEqual(['*']);
    const allContext: Context = { hooks: [allHook] };
    const apiAll = buildApi({ context: allContext });

    await apiAll.run('get_hbar_balance_query_tool', {});
    expect(allHook.getAuditLog()).toHaveLength(1);
    expect(allHook.getAuditLog()[0]?.method).toBe('get_hbar_balance_query_tool');
  });

  it('evicts oldest entries beyond maxEntries and supports clearAuditLog()', async () => {
    const okSnapshot = await makeSignedSnapshot();
    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: (async () => jsonResponse(okSnapshot)) as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
      nowMs: () => NOW_MS,
    });
    const auditHook = new AssayAuditHook({
      policy,
      maxEntries: 2,
      nowMs: () => NOW_MS,
    });
    const context: Context = { hooks: [policy, auditHook] };
    const api = buildApi({ context });

    await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 });
    await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 2 });
    await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 3 });

    const log = auditHook.getAuditLog();
    expect(log).toHaveLength(2);
    expect(log.map((e) => e.id)).toEqual(['audit-2', 'audit-3']);

    const summary = (context as unknown as { assayAudit: AssayContextAuditSummary }).assayAudit;
    expect(summary.totalCalls).toBe(3);
    expect(summary.events).toHaveLength(2);
    expect(summary.events.map((e) => e.id)).toEqual(['audit-2', 'audit-3']);

    auditHook.clearAuditLog();
    expect(auditHook.getAuditLog()).toHaveLength(0);
  });

  it('never blocks or fails tool execution when onEvent throws synchronously or rejects asynchronously', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // 1. Synchronous throw inside onEvent
      const syncThrowHook = new AssayAuditHook({
        auditAllTools: true,
        onEvent: () => {
          throw new Error('sync sink failure');
        },
      });
      const apiSync = buildApi({ context: { hooks: [syncThrowHook] } });
      const resSync = classifyToolResult(
        untypedQueryOutputParser(await apiSync.run('get_hbar_balance_query_tool', {})),
      );
      expect(resSync.kind).toBe('success');
      expect(syncThrowHook.getAuditLog()).toHaveLength(1);

      // 2. Async rejection inside onEvent
      const asyncRejectHook = new AssayAuditHook({
        auditAllTools: true,
        onEvent: async () => {
          throw new Error('async sink failure');
        },
      });
      const apiAsync = buildApi({ context: { hooks: [asyncRejectHook] } });
      const resAsync = classifyToolResult(
        untypedQueryOutputParser(await apiAsync.run('get_hbar_balance_query_tool', {})),
      );
      expect(resAsync.kind).toBe('success');
      expect(asyncRejectHook.getAuditLog()).toHaveLength(1);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('classifies structured error envelopes and redacts secret-like patterns without leaking params', async () => {
    const auditHook = new AssayAuditHook({ auditAllTools: true, nowMs: () => NOW_MS });
    const failingSwap = new MockSwapTool(
      () => {},
      () => ({
        raw: {
          status: TOOL_STATUS.ERROR,
          error: 'Upstream failed with private_key=supersecret123 Bearer tok_abc.def',
        },
        humanMessage: 'Swap failed',
      }),
    );

    const context: Context = { hooks: [auditHook] };
    const api = buildApi({ context, swapTool: failingSwap });
    const res = classifyToolResult(
      transactionToolOutputParser(await api.run('saucerswap_swap_tool', { sellHbar: true, amountIn: 1 })),
    );

    expect(res.kind).toBe('failure');
    const [entry] = auditHook.getAuditLog();
    expect(entry?.status).toBe('error');
    expect(entry?.error).toContain('private_key=[REDACTED]');
    expect(entry?.error).toContain('Bearer [REDACTED]');
    expect(entry?.error).not.toContain('supersecret123');
    expect(entry?.error).not.toContain('tok_abc.def');
    expect(JSON.stringify(entry)).not.toContain('amountIn');

    const summary = (context as unknown as { assayAudit: AssayContextAuditSummary }).assayAudit;
    expect(summary.errorCalls).toBe(1);
    expect(summary.okCalls).toBe(0);
  });

  it('does not pollute production entrypoint src/index.ts or src/server.ts with plugin imports', () => {
    const indexSrc = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    const serverSrc = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');

    expect(indexSrc).not.toMatch(/['"]\.\/plugin(?:\/|['"])/);
    expect(indexSrc).not.toContain('@hashgraph/hedera-agent-kit');
    expect(serverSrc).not.toMatch(/['"]\.\/plugin(?:\/|['"])/);
    expect(serverSrc).not.toContain('@hashgraph/hedera-agent-kit');
  });
});
