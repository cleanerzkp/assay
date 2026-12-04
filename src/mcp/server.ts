import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Address } from 'viem';
import { z } from 'zod';
import { EVM_ADDRESS_REGEX } from '../config.js';
import { evaluateTradeCheck } from '../snapshot/index.js';
import type {
  AssayConfig,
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
}

function isSignedSnapshotShape(value: unknown): value is SignedSnapshot {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.sig === 'string' &&
    typeof obj.signer === 'string' &&
    typeof obj.digest === 'string' &&
    obj.oracle !== null &&
    typeof obj.oracle === 'object' &&
    obj.pool !== null &&
    typeof obj.pool === 'object' &&
    obj.gapBps !== null &&
    typeof obj.gapBps === 'object'
  );
}

async function normalizeMcpRequest(request: Request): Promise<Request> {
  if (request.method.toUpperCase() !== 'POST') {
    return request;
  }
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  if (
    accept.includes('application/json') &&
    accept.includes('text/event-stream')
  ) {
    return request;
  }
  const headers = new Headers(request.headers);
  headers.set('accept', 'application/json, text/event-stream');
  const body = await request.arrayBuffer();
  return new Request(request.url, {
    method: request.method,
    headers,
    body,
  });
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
      const preview = await deps.getPreviewSnapshot();
      const status = preview?.status ?? 'ok';
      const priceUsdcRaw = getSnapshotPriceUsdcRaw(status);
      const priceUsd = getSnapshotPriceUsd(status);

      const payload = {
        asset,
        preview,
        x402: {
          url: `${deps.config.publicBaseUrl}/v1/integrity/HBAR`,
          scheme: 'exact',
          network: getHederaCaip2Network(deps.config.network),
          asset: getUsdcAssetId(deps.config.network),
          amountRaw: priceUsdcRaw,
          priceUsd,
          payTo: deps.config.traderAccountId,
        },
        note: preview
          ? 'Preview snapshot is delayed by at least 5 minutes and marked historical. Pay via x402 at the listed URL for a fresh (<120s) signed verdict.'
          : 'No snapshot has been captured yet; retry shortly.',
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
          .positive()
          .describe('Input amount in human units (HBAR when sellHbar=true, USDC when false)'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ sellHbar, amountIn }) => {
      const preview = await deps.getPreviewSnapshot();
      if (!preview) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'No preview snapshot available yet to evaluate trade check.',
              }),
            },
          ],
        };
      }

      const result = evaluateTradeCheck(
        preview,
        { sellHbar, amountIn },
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
          .describe('Signed Assay snapshot JSON object to verify and replay'),
        expectedSigner: z
          .string()
          .optional()
          .describe('Optional expected 0x EVM signer address (e.g. from ENS)'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ snapshot, expectedSigner }) => {
      if (!isSignedSnapshotShape(snapshot)) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error:
                  'Invalid snapshot payload: expected signed snapshot object with id, oracle, pool, gapBps, sig, signer, and digest.',
              }),
            },
          ],
        };
      }

      let normalizedExpected: Address | null = null;
      if (typeof expectedSigner === 'string' && expectedSigner.trim() !== '') {
        if (!EVM_ADDRESS_REGEX.test(expectedSigner.trim())) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: `expectedSigner must be a valid 0x EVM address, got "${expectedSigner}"`,
                }),
              },
            ],
          };
        }
        normalizedExpected = expectedSigner.trim() as Address;
      }

      const result = await deps.verifyAndReplay(snapshot, normalizedExpected);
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

  return server;
}

export async function handleMcpRequest(
  request: Request,
  deps: McpHandlerDeps,
): Promise<Response> {
  const server = createStatelessMcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    const normalizedRequest = await normalizeMcpRequest(request);
    return await transport.handleRequest(normalizedRequest);
  } finally {
    await server.close().catch(() => undefined);
  }
}
