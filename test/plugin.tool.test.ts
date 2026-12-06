import {
  HederaAgentAPI,
  TOOL_TYPE,
  ToolDiscovery,
  classifyToolResult,
  untypedQueryOutputParser,
  type Context,
} from '@hashgraph/hedera-agent-kit';
import { LedgerId, type Client } from '@hiero-ledger/sdk';
import type { Address, Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it, vi } from 'vitest';
import {
  ASSAY_CHECK_TOOL,
  AssayCheckTool,
  AssayPriceIntegrityPolicy,
  assayPlugin,
  assayPluginToolNames,
  createAssayPlugin,
  type AssayCheckToolOptions,
} from '../src/plugin/index.js';
import {
  ASSAY_EXPECTED_SIGNER,
  ASSAY_INTEGRITY_URL,
  FIVE_LINE_BUYER_SNIPPET,
  buyAssaySnapshot,
  formatDryRunSummary,
  parseBuyCliArgs,
} from '../scripts/buy-assay-snapshot.js';
import { signSnapshotPayload } from '../src/snapshot/signer.js';
import type { SignedSnapshot, SnapshotPayload } from '../src/types.js';

const REFEREE_KEY: Hex = generatePrivateKey();
const OTHER_KEY: Hex = generatePrivateKey();
const REFEREE_ADDRESS: Address = privateKeyToAccount(REFEREE_KEY).address;
const OTHER_ADDRESS: Address = privateKeyToAccount(OTHER_KEY).address;
const NOW_SEC = 1_764_900_000;

function createMockClient(): Client {
  return { ledgerId: LedgerId.MAINNET } as unknown as Client;
}

function buildPayload(overrides: Partial<SnapshotPayload> = {}): SnapshotPayload {
  return {
    v: 2,
    id: 'snap-tool-001',
    asset: 'HBAR',
    ts: NOW_SEC - 310,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    historical: true,
    oracle: {
      hbarUsd: {
        roundId: '1001',
        answer: '4952600',
        updatedAt: NOW_SEC - 320,
      },
      usdcUsd: {
        roundId: '2001',
        answer: '99976554',
        updatedAt: NOW_SEC - 320,
      },
      priceUsdc: '0.04953761',
    },
    pool: {
      id: '0.0.3964804',
      block: 80_500_123,
      windowSec: 1800,
      meanTick: 76168,
      twap: '0.04930000',
      spot: '0.04952000',
    },
    third: {
      source: 'supra',
      pairId: '75',
      price: '0.04950000',
      time: NOW_SEC - 340,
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

function createApiForPlugin(
  options: AssayCheckToolOptions = {},
  context: Context = {},
): HederaAgentAPI {
  const plugin = createAssayPlugin(options);
  const discovery = ToolDiscovery.createFromConfiguration({
    plugins: [plugin],
    context,
  });
  const tools = discovery.getAllTools(context, {
    plugins: [plugin],
    context,
  });
  return new HederaAgentAPI(createMockClient(), context, tools);
}

describe('AssayCheckTool & assayPlugin', () => {
  it('registers assay_check_tool via ToolDiscovery with toolType === "query" and Zod descriptions', () => {
    expect(assayPlugin.name).toBe('assay-price-integrity-plugin');
    expect(assayPlugin.version).toBe('1.0.0');
    expect(assayPluginToolNames.ASSAY_CHECK_TOOL).toBe('assay_check_tool');
    expect(ASSAY_CHECK_TOOL).toBe('assay_check_tool');

    const api = createApiForPlugin();
    const listed = api.listTools();

    expect(listed).toHaveLength(1);
    expect(listed[0]?.method).toBe('assay_check_tool');
    expect(listed[0]?.name).toBe('Assay Price Integrity Check');
    expect(listed[0]?.toolType).toBe(TOOL_TYPE.QUERY);

    const tool = new AssayCheckTool({});
    expect(tool.toolType).toBe('query');
    expect(tool.parameters.shape.asset.description).toBeTruthy();
    expect(tool.parameters.shape.mode.description).toBeTruthy();
    expect(tool.parameters.shape.expectedSigner.description).toBeTruthy();
    expect(tool.parameters.shape.verifySignature.description).toBeTruthy();
  });

  it('fetches preview endpoint by default via HederaAgentAPI.run and verifies EIP-712 signature', async () => {
    const snapshot = await makeSignedSnapshot();
    const fetchFn = vi.fn(async () => jsonResponse(snapshot));
    const api = createApiForPlugin({
      baseUrl: 'https://assay.example.test',
      fetchFn: fetchFn as unknown as typeof fetch,
      expectedSigner: REFEREE_ADDRESS,
    });

    const rawOutput = await api.run('assay_check_tool', {});
    const parsed = untypedQueryOutputParser(rawOutput);
    const classified = classifyToolResult<{
      status: string;
      verdict: SignedSnapshot;
      signatureVerification: { valid: boolean; recoveredSigner: Address; signerMatchesExpected: boolean | null };
    }>(parsed);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://assay.example.test/v1/preview/HBAR');
    expect(classified.kind).toBe('success');
    if (classified.kind === 'success') {
      expect(classified.data.status).toBe('SUCCESS');
      expect(classified.data.verdict.id).toBe(snapshot.id);
      expect(classified.data.signatureVerification.valid).toBe(true);
      expect(classified.data.signatureVerification.recoveredSigner).toBe(REFEREE_ADDRESS);
      expect(classified.data.signatureVerification.signerMatchesExpected).toBe(true);
      expect(classified.humanMessage).toContain('Signature: VALID');
      expect(classified.humanMessage).toContain('0.04953761');
    }
  });

  it('supports mode="paid" using paidUrl or /v1/integrity/HBAR', async () => {
    const freshSnap = await makeSignedSnapshot({
      id: 'snap-paid-001',
      ts: NOW_SEC - 5,
      historical: false,
      status: 'warn',
      reason: 'GAP_WARN',
      gapBps: { oraclePool: 120, oracleThird: null, poolThird: null },
    });
    const fetchFn = vi.fn(async () => jsonResponse(freshSnap));
    const api = createApiForPlugin({
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const rawOutput = await api.run('assay_check_tool', {
      asset: 'HBAR',
      mode: 'paid',
      expectedSigner: REFEREE_ADDRESS,
    });
    const classified = classifyToolResult<{
      verdict: SignedSnapshot;
      signatureVerification: { valid: boolean };
    }>(untypedQueryOutputParser(rawOutput));

    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://assay.assayhbar.com/v1/integrity/HBAR');
    expect(classified.kind).toBe('success');
    if (classified.kind === 'success') {
      expect(classified.data.verdict.status).toBe('warn');
      expect(classified.data.signatureVerification.valid).toBe(true);
      expect(classified.humanMessage).toContain('WARN [GAP_WARN]');
    }
  });

  it('reports invalid signatureVerification when expectedSigner mismatches or payload is tampered', async () => {
    const snapshot = await makeSignedSnapshot();
    const api = createApiForPlugin({
      fetchFn: (async () => jsonResponse(snapshot)) as unknown as typeof fetch,
    });

    const rawOutput = await api.run('assay_check_tool', {
      expectedSigner: OTHER_ADDRESS,
    });
    const classified = classifyToolResult<{
      signatureVerification: { valid: boolean; signerMatchesExpected: boolean | null };
    }>(untypedQueryOutputParser(rawOutput));

    expect(classified.kind).toBe('success');
    if (classified.kind === 'success') {
      expect(classified.data.signatureVerification.valid).toBe(false);
      expect(classified.data.signatureVerification.signerMatchesExpected).toBe(false);
      expect(classified.humanMessage).toContain('Signature: INVALID');
    }
  });

  it('skips EIP-712 verification when verifySignature is false', async () => {
    const snapshot = await makeSignedSnapshot({}, OTHER_KEY);
    const api = createApiForPlugin({
      fetchFn: (async () => jsonResponse(snapshot)) as unknown as typeof fetch,
    });

    const rawOutput = await api.run('assay_check_tool', {
      verifySignature: false,
      expectedSigner: null,
    });
    const classified = classifyToolResult<{
      signatureVerification: null;
    }>(untypedQueryOutputParser(rawOutput));

    expect(classified.kind).toBe('success');
    if (classified.kind === 'success') {
      expect(classified.data.signatureVerification).toBeNull();
      expect(classified.humanMessage).toContain('Signature: SKIPPED');
    }
  });

  it('returns structured ERROR envelopes via handleError on HTTP 402/503, malformed JSON, and invalid params', async () => {
    const cases: Array<{ label: string; fetchFn: typeof fetch; params: Record<string, unknown> }> = [
      {
        label: 'HTTP 402 paid without x402 fetch',
        fetchFn: (async () => jsonResponse({ error: 'Payment Required' }, 402)) as unknown as typeof fetch,
        params: { mode: 'paid' },
      },
      {
        label: 'HTTP 503 unavailable',
        fetchFn: (async () => jsonResponse({ error: 'No preview' }, 503)) as unknown as typeof fetch,
        params: {},
      },
      {
        label: 'malformed JSON',
        fetchFn: (async () => new Response('not-json', { status: 200 })) as unknown as typeof fetch,
        params: {},
      },
      {
        label: 'invalid expectedSigner param',
        fetchFn: (async () => jsonResponse({})) as unknown as typeof fetch,
        params: { expectedSigner: '0xinvalid' },
      },
      {
        label: 'unsupported asset param',
        fetchFn: (async () => jsonResponse({})) as unknown as typeof fetch,
        params: { asset: 'BTC' },
      },
    ];

    for (const c of cases) {
      const api = createApiForPlugin({ fetchFn: c.fetchFn });
      const rawOutput = await api.run('assay_check_tool', c.params);
      const classified = classifyToolResult(untypedQueryOutputParser(rawOutput));
      expect(classified.kind, c.label).toBe('failure');
    }
  });

  it('is NOT blocked when AssayPriceIntegrityPolicy is registered in Context.hooks', async () => {
    const previewSnap = await makeSignedSnapshot({
      status: 'halt',
      reason: 'GAP_HALT',
      gapBps: { oraclePool: 300, oracleThird: null, poolThird: null },
    });
    const policy = new AssayPriceIntegrityPolicy({
      fetchFn: (async () => {
        throw new Error('Policy should not fire for assay_check_tool');
      }) as unknown as typeof fetch,
    });
    const api = createApiForPlugin(
      {
        fetchFn: (async () => jsonResponse(previewSnap)) as unknown as typeof fetch,
      },
      { hooks: [policy] },
    );

    const classified = classifyToolResult(
      untypedQueryOutputParser(await api.run('assay_check_tool', {})),
    );
    expect(classified.kind).toBe('success');
  });
});

describe('buy-assay-snapshot quickstart CLI', () => {
  it('formats offline --dry-run output with target URL, expected signer, $0.05 USDC cap, and 5-line snippet', () => {
    const args = parseBuyCliArgs(['--dry-run']);
    const output = formatDryRunSummary(args);

    expect(args.dryRun).toBe(true);
    expect(output).toContain(ASSAY_INTEGRITY_URL);
    expect(output).toContain(ASSAY_EXPECTED_SIGNER);
    expect(output).toContain('$0.05 USDC');
    expect(output).toContain(FIVE_LINE_BUYER_SNIPPET);
    expect(FIVE_LINE_BUYER_SNIPPET.split('\n')).toHaveLength(5);
  });

  it('purchases and verifies a signed snapshot over mocked baseFetch without network', async () => {
    const signed = await makeSignedSnapshot({ id: 'snap-buy-001', ts: NOW_SEC });
    const mockBaseFetch: typeof fetch = vi.fn(async () => {
      return new Response(JSON.stringify(signed), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'PAYMENT-RESPONSE': Buffer.from(
            JSON.stringify({ transaction: '0.0.123@1764900000.000000000', amount: '10000' }),
          ).toString('base64'),
        },
      });
    }) as unknown as typeof fetch;

    const result = await buyAssaySnapshot({
      accountId: '0.0.12345',
      privateKey: REFEREE_KEY,
      network: 'mainnet',
      expectedSigner: REFEREE_ADDRESS,
      baseFetch: mockBaseFetch,
    });

    expect(result.snapshot.id).toBe('snap-buy-001');
    expect(result.verification.valid).toBe(true);
    expect(result.paymentResponseHeader).not.toBeNull();
  });

  it('rejects malformed snapshot responses, disallowed URLs, and flag-swallowed args in buy-assay-snapshot', async () => {
    expect(() => parseBuyCliArgs(['--url', '--dry-run'])).toThrow(/Unknown or incomplete/);
    expect(() => parseBuyCliArgs(['--url', 'http://evil.example/v1/integrity/HBAR'])).toThrow(/https:\/\//);
    expect(() => parseBuyCliArgs(['--max-usdc-raw', '0'])).toThrow(/positive/);

    await expect(
      buyAssaySnapshot({
        accountId: '0.0.12345',
        privateKey: REFEREE_KEY,
        network: 'mainnet',
        baseFetch: (async () =>
          new Response(JSON.stringify({ id: 'incomplete' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/\[buy-assay-snapshot\]/);
  });
});
