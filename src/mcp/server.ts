import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Address } from 'viem';
import { z } from 'zod';
import { EVM_ADDRESS_REGEX } from '../config.js';
import { sanitizeErrorMessage, validateEnsNameInput } from '../ens/index.js';
import { evaluateTradeCheck, validateSignedSnapshot } from '../snapshot/index.js';
import type {
  AssayConfig,
  EnsResolution,
  LedgerSummary,
  OnChainOverview,
  ReplayCheckResult,
  SignedSnapshot,
} from '../types.js';
import {
  getHederaCaip2Network,
  getSnapshotPriceUsd,
  getSnapshotPriceUsdcRaw,
  getUsdcAssetId,
} from '../x402/index.js';

export interface McpHandlerDeps {
  config: AssayConfig;
  getPreviewSnapshot: () => Promise<SignedSnapshot | null>;
  verifyAndReplay: (
    snapshot: SignedSnapshot,
    expectedSigner?: Address | null,
  ) => Promise<ReplayCheckResult>;
  resolveEnsSigner?: (ensName: string) => Promise<{
    name: string;
    resolved: boolean;
    signerAddress: Address | null;
  }>;
  getSnapshotById?: (id: string) => SignedSnapshot | null;
  getLedgerSummary?: () => LedgerSummary;
  resolveEns?: (ensName: string) => Promise<EnsResolution>;
  getOnChainOverview?: () => Promise<OnChainOverview>;
}

const MAX_CHECK_TRADE_AMOUNT = 1e15;
const MAX_MCP_BODY_BYTES = 64 * 1024;
const PROMPT_AMOUNT_REGEX = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;

const ensNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((val) => validateEnsNameInput(val).ok, {
    message:
      'ensName must be a valid ENSv2 domain name without whitespace, quotes, or control characters',
  });

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function buildPreviewIntegrityPayload(
  config: AssayConfig,
  asset: 'HBAR',
  preview: SignedSnapshot | null,
  note?: string,
) {
  const status = preview?.status ?? 'ok';
  return {
    asset,
    preview,
    x402: {
      url: `${normalizeBaseUrl(config.publicBaseUrl)}/v1/integrity/HBAR`,
      scheme: 'exact',
      network: getHederaCaip2Network(config.network),
      asset: getUsdcAssetId(config.network),
      amountRaw: getSnapshotPriceUsdcRaw(status),
      priceUsd: getSnapshotPriceUsd(status),
      payTo: config.traderAccountId,
    },
    ...(note !== undefined ? { note } : {}),
  };
}

function buildActorPermissions(config: AssayConfig) {
  return [
    {
      actor: 'owner',
      storage: 'Off-server keystore / hardware wallet',
      scope: 'AssayGuard admin (setLimits, unpause, withdraw), Sepolia ENSv2 root and grantSetterRoles',
      custody: 'admin',
    },
    {
      actor: 'referee',
      storage: 'Server .env',
      scope: 'EIP-712 SnapshotVerdict signing, x402 quote generation, referee.* ENSv2 agent-status only',
      custody: 'zero-funds',
    },
    {
      actor: 'trader',
      storage: 'Server .env',
      scope: `AssayGuard.execute() capped at $${config.maxTradeUsd}/trade, $${config.maxDailyUsd}/24h, <=${config.guardMaxGapBps} bps gap; HCS submitKey; trader.* ENSv2 agent-status only`,
      custody: 'bounded-float',
    },
    {
      actor: 'aiDecider',
      storage: 'Structured JSON output only',
      scope: 'Proposes hold/rebalance/reduce JSON only; clamped deterministically in code before dry-run',
      custody: 'zero-tools',
    },
    {
      actor: 'mcpAndWebMcp',
      storage: 'Stateless POST /mcp and browser document.modelContext',
      scope: '5 read-only tools (get_integrity, check_trade, verify_snapshot, get_ledger, resolve_agent_identity), 3 resources, 2 prompts',
      custody: 'read-only',
    },
    {
      actor: 'x402Buyers',
      storage: 'External Hedera wallets',
      scope: 'Pay $0.01 USDC ($0.02 surge) over Blocky402 for fresh EIP-712 verdicts from GET /v1/integrity/HBAR',
      custody: 'pay-per-call',
    },
  ];
}

function toolError(error: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error }) }],
  };
}

function jsonRpcErrorResponse(
  status: number,
  code: number,
  message: string,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code, message },
      id: null,
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...extraHeaders,
      },
    },
  );
}

function withNoStoreHeader(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function readBoundedRequestBytes(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (!request.body) {
    const buf = await request.arrayBuffer();
    return buf.byteLength > maxBytes ? null : new Uint8Array(buf);
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function normalizeMcpRequest(
  request: Request,
  maxBytes: number = MAX_MCP_BODY_BYTES,
): Promise<{ ok: true; request: Request } | { ok: false; response: Response }> {
  const contentLen = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLen) && contentLen > maxBytes) {
    return {
      ok: false,
      response: jsonRpcErrorResponse(413, -32000, `Payload too large (max ${maxBytes} bytes)`),
    };
  }
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  if (
    accept.includes('application/json') &&
    accept.includes('text/event-stream')
  ) {
    return { ok: true, request };
  }
  const bodyBytes = await readBoundedRequestBytes(request, maxBytes);
  if (bodyBytes === null) {
    return {
      ok: false,
      response: jsonRpcErrorResponse(413, -32000, `Payload too large (max ${maxBytes} bytes)`),
    };
  }
  const headers = new Headers(request.headers);
  headers.set('accept', 'application/json, text/event-stream');
  const bodyCopy = new ArrayBuffer(bodyBytes.byteLength);
  new Uint8Array(bodyCopy).set(bodyBytes);
  return {
    ok: true,
    request: new Request(request.url, {
      method: request.method,
      headers,
      body: bodyCopy,
    }),
  };
}

function createStatelessMcpServer(deps: McpHandlerDeps): McpServer {
  const server = new McpServer({
    name: 'assay-price-referee',
    version: '0.1.0',
  });

  server.registerTool(
    'get_integrity',
    {
      title: 'Get HBAR Price Integrity Preview',
      description:
        'Returns the latest 5-minute delayed signed Assay price-integrity preview snapshot for HBAR/USDC, along with the x402 endpoint URL and price for a fresh (<120s) verdict.',
      inputSchema: {
        asset: z
          .literal('HBAR')
          .default('HBAR')
          .describe('Asset symbol to inspect (currently only HBAR)'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ asset }) => {
      try {
        const preview = await deps.getPreviewSnapshot();
        const payload = buildPreviewIntegrityPayload(
          deps.config,
          asset,
          preview,
          preview
            ? 'Preview snapshot is delayed by at least 5 minutes and marked historical. Pay via x402 at the listed URL for a fresh (<120s) signed verdict.'
            : 'No snapshot has been captured yet; retry shortly.',
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2),
            },
          ],
        };
      } catch (err) {
        return toolError(sanitizeErrorMessage(err));
      }
    },
  );

  server.registerTool(
    'check_trade',
    {
      title: 'Simulate AssayGuard Trade Check',
      description:
        'Evaluates whether an HBAR/USDC swap of the given direction and size would pass AssayGuard checks (gap <= 150 bps, size cap, spot expected output vs oracle floor) using preview data.',
      inputSchema: {
        sellHbar: z
          .boolean()
          .describe('true to sell WHBAR for USDC, false to buy WHBAR with USDC'),
        amountIn: z
          .number()
          .finite()
          .positive()
          .max(MAX_CHECK_TRADE_AMOUNT)
          .optional()
          .describe('Input amount in human units (HBAR when sellHbar=true, USDC when false)'),
        amountHbar: z
          .number()
          .finite()
          .positive()
          .max(MAX_CHECK_TRADE_AMOUNT)
          .optional()
          .describe('Alias for amountIn when selling HBAR'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ sellHbar, amountIn, amountHbar }) => {
      if (amountHbar !== undefined && !sellHbar) {
        return toolError('amountHbar is only valid when selling HBAR. Use amountIn for USDC.');
      }
      if (amountHbar !== undefined && amountIn !== undefined && amountHbar !== amountIn) {
        return toolError('amountIn and amountHbar must match when both are supplied.');
      }
      const effectiveAmount = amountIn ?? amountHbar;
      if (effectiveAmount === undefined) {
        return toolError('Provide a positive amountIn, or amountHbar when selling HBAR.');
      }

      const preview = await deps.getPreviewSnapshot();
      if (!preview) {
        return toolError('No preview snapshot available yet to evaluate trade check.');
      }

      const result = evaluateTradeCheck(
        preview,
        { sellHbar, amountIn: effectiveAmount },
        {
          guardMaxGapBps: deps.config.guardMaxGapBps,
          guardFloorBps: deps.config.guardFloorBps,
          maxTradeUsd: deps.config.maxTradeUsd,
        },
      );

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'verify_snapshot',
    {
      title: 'Verify & Replay Signed Snapshot',
      description:
        'Verifies a signed Assay snapshot EIP-712 signature and replays its Chainlink and SaucerSwap V2 pool reads at the snapshot block via the Hedera Mirror Node.',
      inputSchema: {
        snapshot: z
          .any()
          .optional()
          .describe('Signed Assay snapshot JSON object to verify and replay'),
        snapshotId: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .refine((val) => !CONTROL_CHAR_REGEX.test(val), {
            message: 'snapshotId must not contain control characters',
          })
          .optional()
          .describe('Optional stored Assay snapshot ID to fetch and replay'),
        expectedSigner: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .optional()
          .describe('Optional expected 0x EVM signer address (e.g. from ENS)'),
        ensName: ensNameSchema
          .optional()
          .describe(
            'Optional ENSv2 name whose addr(60) signer address is resolved and checked against the snapshot',
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ snapshot, snapshotId, expectedSigner, ensName }) => {
      let targetSnapshot: SignedSnapshot | null = null;
      if (snapshot !== undefined) {
        const validated = validateSignedSnapshot(snapshot, 'Invalid snapshot payload:');
        if (!validated.ok) {
          return toolError(validated.error);
        }
        targetSnapshot = validated.snapshot;
      } else if (typeof snapshotId === 'string' && snapshotId.trim() !== '') {
        if (!deps.getSnapshotById) {
          return toolError(
            'Stored snapshot lookup by snapshotId is unavailable on this MCP handler.',
          );
        }
        const lookedUp = deps.getSnapshotById(snapshotId.trim());
        const validated = lookedUp
          ? validateSignedSnapshot(lookedUp, 'Invalid stored snapshot:')
          : null;
        if (!validated?.ok) {
          return toolError(`Snapshot "${snapshotId.trim()}" not found.`);
        }
        targetSnapshot = validated.snapshot;
      } else {
        return toolError('Provide either a signed snapshot object or a non-empty snapshotId.');
      }

      let normalizedExpected: Address | null = null;
      let resolvedEnsName: string | null = null;

      if (expectedSigner !== undefined) {
        if (!EVM_ADDRESS_REGEX.test(expectedSigner.trim())) {
          return toolError(
            `expectedSigner must be a valid 0x EVM address, got "${expectedSigner}"`,
          );
        }
        normalizedExpected = expectedSigner.trim() as Address;
      }
      if (ensName !== undefined) {
        if (!deps.resolveEnsSigner) {
          return toolError('ENS signer resolution is unavailable on this MCP handler.');
        }
        const validatedEns = validateEnsNameInput(ensName);
        if (!validatedEns.ok) {
          return toolError(validatedEns.error);
        }
        try {
          const ensRes = await deps.resolveEnsSigner(validatedEns.name);
          if (!ensRes.resolved || !ensRes.signerAddress) {
            return toolError(
              `Could not resolve expected signer address from ENS name "${validatedEns.name}"`,
            );
          }
          if (
            normalizedExpected &&
            normalizedExpected.toLowerCase() !== ensRes.signerAddress.toLowerCase()
          ) {
            return toolError(
              `expectedSigner does not match the signer for ENS name "${validatedEns.name}".`,
            );
          }
          normalizedExpected = ensRes.signerAddress;
          resolvedEnsName = ensRes.name;
        } catch (err) {
          return toolError(sanitizeErrorMessage(err));
        }
      }

      try {
        const result = await deps.verifyAndReplay(targetSnapshot, normalizedExpected);
        const responsePayload = resolvedEnsName
          ? {
              ...result,
              resolvedFromEns: {
                name: resolvedEnsName,
                signerAddress: normalizedExpected,
              },
            }
          : result;

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(responsePayload, null, 2),
            },
          ],
        };
      } catch (err) {
        return toolError(sanitizeErrorMessage(err));
      }
    },
  );

  server.registerTool(
    'get_ledger',
    {
      title: 'Get Public Clearinghouse Ledger',
      description:
        'Returns Assay public clearinghouse books (x402 revenue, external buyer count, operating costs, net USD, runway days), recent HCS events (rev, cost, decision, beat), and bounded recent shadow decisions.',
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe('Maximum recent HCS events and shadow decisions to return (1-50)'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ limit }) => {
      if (!deps.getLedgerSummary) {
        return toolError('Public clearinghouse ledger summary is unavailable on this MCP handler.');
      }
      const summary = deps.getLedgerSummary();
      const payload = {
        ...summary,
        recentEvents: summary.recentEvents.slice(0, limit),
        shadowDecisions: summary.shadowDecisions.slice(0, limit),
      };
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'resolve_agent_identity',
    {
      title: 'Resolve ENSv2 Agent Identity & Permissions',
      description:
        'Resolves an Assay ENSv2 identity on Ethereum Sepolia (referee.* and trader.* fleet, signer EVM address, Hedera trader EVM address, ENSIP-25/31 metadata, HCS topic) plus endpoint map and actor trust boundaries.',
      inputSchema: {
        ensName: ensNameSchema
          .optional()
          .describe('ENSv2 name to resolve on Sepolia; defaults to Assay configured root name'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ ensName }) => {
      if (!deps.resolveEns) {
        return toolError('ENSv2 identity resolution is unavailable on this MCP handler.');
      }
      const validatedTarget = validateEnsNameInput(ensName ?? deps.config.ensName);
      if (!validatedTarget.ok) {
        return toolError(validatedTarget.error);
      }
      try {
        const resolution = await deps.resolveEns(validatedTarget.name);
        const baseUrl = normalizeBaseUrl(deps.config.publicBaseUrl);
        const payload = {
          resolution,
          endpoints: {
            livePage: baseUrl,
            agentsPage: `${baseUrl}/agents`,
            x402Integrity: `${baseUrl}/v1/integrity/HBAR`,
            preview: `${baseUrl}/v1/preview/HBAR`,
            checkTrade: `${baseUrl}/v1/check-trade`,
            verify: `${baseUrl}/v1/verify`,
            ledger: `${baseUrl}/v1/ledger`,
            onchain: `${baseUrl}/v1/onchain`,
            mcp: `${baseUrl}/mcp`,
            llmsTxt: `${baseUrl}/llms.txt`,
            agentCard: `${baseUrl}/.well-known/agent-card.json`,
            erc8004Registration: `${baseUrl}/.well-known/erc8004-registration.json`,
          },
          erc8004AgentId: deps.config.erc8004AgentId,
          permissions: buildActorPermissions(deps.config),
        };
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2),
            },
          ],
        };
      } catch (err) {
        return toolError(sanitizeErrorMessage(err));
      }
    },
  );

  server.registerResource(
    'preview-integrity',
    'assay://integrity/hbar/preview',
    {
      title: 'Delayed HBAR Price-Integrity Preview',
      description:
        'Latest 5-minute delayed signed EIP-712 snapshot for HBAR/USDC and live x402 pricing metadata.',
      mimeType: 'application/json',
    },
    async (uri) => {
      let preview: SignedSnapshot | null;
      try {
        preview = await deps.getPreviewSnapshot();
      } catch (err) {
        throw new Error(sanitizeErrorMessage(err));
      }
      const payload = buildPreviewIntegrityPayload(deps.config, 'HBAR', preview);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'ledger-summary',
    'assay://ledger/summary',
    {
      title: 'Public Clearinghouse Ledger Summary',
      description:
        'Live x402 revenue, external buyer counts, operating costs, HCS audit outbox status, and bounded shadow decisions.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const payload = deps.getLedgerSummary
        ? deps.getLedgerSummary()
        : {
            available: false,
            network: deps.config.network,
            hcsTopicId: deps.config.hcsTopicId,
            guardAddress: deps.config.guardAddress,
            traderAccountId: deps.config.traderAccountId,
          };
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'onchain-topology',
    'assay://onchain/topology',
    {
      title: 'On-Chain Guard Topology & Protocol Map',
      description:
        'Cached Hedera Mirror Node overview of AssayGuard balances, recent executions, Trader account, HCS messages, protocol feeds, and verified proofs.',
      mimeType: 'application/json',
    },
    async (uri) => {
      let payload: unknown;
      try {
        payload = deps.getOnChainOverview
          ? await deps.getOnChainOverview()
          : {
              available: false,
              network: deps.config.network,
              chainId: deps.config.hederaChainId,
              guardAddress: deps.config.guardAddress,
              traderAccountId: deps.config.traderAccountId,
              hcsTopicId: deps.config.hcsTopicId,
              ensName: deps.config.ensName,
            };
      } catch (err) {
        throw new Error(sanitizeErrorMessage(err));
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'pre_trade_safety_audit',
    {
      title: 'Pre-Trade HBAR/USDC Safety Audit',
      description:
        'Step-by-step read-only verification flow before submitting an HBAR/USDC swap through SaucerSwap V2 or AssayGuard.',
      argsSchema: {
        sellHbar: z
          .string()
          .trim()
          .max(10)
          .refine(
            (val) => {
              const lower = val.toLowerCase();
              return lower === 'true' || lower === 'false';
            },
            { message: 'sellHbar must be "true" or "false"' },
          )
          .optional()
          .describe('Optional direction: "true" to sell WHBAR, "false" to buy WHBAR'),
        amountIn: z
          .string()
          .trim()
          .min(1)
          .max(32)
          .refine(
            (val) => {
              if (!PROMPT_AMOUNT_REGEX.test(val)) return false;
              const num = Number(val);
              return Number.isFinite(num) && num > 0 && num <= MAX_CHECK_TRADE_AMOUNT;
            },
            {
              message: `amountIn must be a positive finite number <= ${MAX_CHECK_TRADE_AMOUNT}`,
            },
          )
          .optional()
          .describe('Optional input amount in human units (HBAR or USDC)'),
      },
    },
    ({ sellHbar, amountIn }) => {
      const isSellHbar = sellHbar?.toLowerCase() !== 'false';
      const dirText = isSellHbar
        ? 'true (sell WHBAR for USDC)'
        : 'false (buy WHBAR with USDC)';
      const amtText = amountIn ?? '100';
      const baseUrl = normalizeBaseUrl(deps.config.publicBaseUrl);
      return {
        description: 'Run Assay pre-trade oracle-integrity audit before executing a swap.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                'Run an Assay pre-trade safety audit before trading HBAR/USDC:',
                '1. Call `get_integrity` (`asset: "HBAR"`) to inspect the delayed preview snapshot and x402 payment requirements.',
                `2. Call \`check_trade\` with \`sellHbar: ${isSellHbar ? 'true' : 'false'}\` (${dirText}) and \`amountIn: ${amtText}\` to confirm whether AssayGuard allows the trade and note effectiveMinOutHuman.`,
                '3. Call `verify_snapshot` using that preview snapshot ID and the configured ENSv2 name to verify EIP-712 provenance and Mirror Node replay parity.',
                `4. Before autonomous mainnet execution, pay for a fresh (<120s) signed verdict over x402 at ${baseUrl}/v1/integrity/HBAR and block execution unless status === "ok".`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'verify_assay_provenance',
    {
      title: 'Verify Assay End-to-End Provenance',
      description:
        'Audit Assay starting from its Sepolia ENSv2 name through on-chain contracts, HCS clearinghouse books, and block-pinned replay.',
      argsSchema: {
        ensName: ensNameSchema
          .optional()
          .describe('Optional ENSv2 root name to inspect (defaults to configured name)'),
      },
    },
    ({ ensName }) => {
      const validatedTarget = validateEnsNameInput(ensName ?? deps.config.ensName);
      const targetName = validatedTarget.ok ? validatedTarget.name : deps.config.ensName;
      return {
        description: 'Verify Assay identity, on-chain topology, public books, and replay proof.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Verify Assay end-to-end provenance starting from ENSv2 name "${targetName}":`,
                `1. Call \`resolve_agent_identity\` with \`ensName: "${targetName}"\` to fetch the Referee signer EVM address, Trader Hedera EVM address, fleet subnames, and trust boundaries.`,
                '2. Read MCP resource `assay://onchain/topology` to inspect live Hedera Mirror Node balances on AssayGuard, recent contract calls, HCS topic activity, and Sourcify exact_match links.',
                '3. Call `get_ledger` (`limit: 10`) to reconcile x402 revenue, external buyer counts, operating costs, runway days, and recent shadow decisions.',
                '4. Call `get_integrity` followed by `verify_snapshot` (passing both `snapshotId` and `ensName`) to prove EIP-712 signature recovery matches ENS and Mirror Node block replay matches signed prices.',
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  return server;
}

export async function handleMcpRequest(
  request: Request,
  deps: McpHandlerDeps,
): Promise<Response> {
  if (request.method.toUpperCase() !== 'POST') {
    return jsonRpcErrorResponse(
      405,
      -32000,
      'Method not allowed: Assay MCP endpoint is stateless (POST only).',
      { Allow: 'POST' },
    );
  }

  const normalized = await normalizeMcpRequest(request, MAX_MCP_BODY_BYTES);
  if (!normalized.ok) {
    return normalized.response;
  }

  const server = createStatelessMcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MAX_MCP_BODY_BYTES,
  });

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(normalized.request);
    return withNoStoreHeader(response);
  } finally {
    await server.close().catch(() => undefined);
  }
}
