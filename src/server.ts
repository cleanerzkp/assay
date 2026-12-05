import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  EVM_ADDRESS_REGEX,
  HEDERA_ADDRESSES,
  isValidHederaAccountId,
} from './config.js';
import { resolveAssayEns } from './ens/index.js';
import type { NonBlockingOutboxDrainer } from './hcs/index.js';
import { handleMcpRequest } from './mcp/index.js';
import {
  buildSnapshot,
  evaluateTradeCheck,
  replaySnapshot,
  validateSignedSnapshot,
  verifySnapshotSignature,
} from './snapshot/index.js';
import type {
  AssayConfig,
  EnsResolution,
  IAssayStore,
  IMirrorNodeClient,
  LivePageRenderOptions,
  ReplayCheckResult,
  SignedSnapshot,
} from './types.js';
import { renderLivePage } from './web/index.js';
import {
  buildPaymentRequiredHeader,
  createX402FacilitatorClient,
  getHederaCaip2Network,
  getSnapshotPriceUsd,
  getSnapshotPriceUsdcRaw,
  getUsdcAssetId,
  verifyAndSettlePayment,
  type X402FacilitatorClient,
} from './x402/index.js';

const FRESH_SNAPSHOT_MAX_AGE_SEC = 120;
const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB hard limit on POST /v1/verify & /mcp
const DEFAULT_ENS_CACHE_TTL_MS = 60_000;
const MAX_ENS_CACHE_ENTRIES = 64;
const DEFAULT_RATE_LIMIT_MAX_PER_MIN = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 1024;

export interface AssayServerDeps {
  config: AssayConfig;
  store: IAssayStore;
  mirror: IMirrorNodeClient;
  facilitator?: X402FacilitatorClient;
  outboxDrainer?: NonBlockingOutboxDrainer;
  refereePrivateKey?: Hex | null;
  startedAtMs?: number;
  nowSec?: () => number;
  getRunwayDays?: () => number | null;
  ensCacheTtlMs?: number;
  rateLimitMaxPerMin?: number;
  buildFreshSnapshot?: () => Promise<SignedSnapshot>;
  replaySnapshotFn?: (
    snapshot: SignedSnapshot,
    expectedSigner?: Address | null,
  ) => Promise<ReplayCheckResult>;
  resolveEnsFn?: (name: string) => Promise<EnsResolution>;
  renderPageFn?: (opts: LivePageRenderOptions) => string;
}

function parseBooleanQuery(raw: string | undefined, defaultValue: boolean): boolean | null {
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }
  return null;
}

function deriveRefereeAddress(privateKey: Hex | null | undefined): Address | null {
  if (!privateKey) return null;
  try {
    return privateKeyToAccount(privateKey).address;
  } catch {
    return null;
  }
}

export function createAssayApp(deps: AssayServerDeps): Hono {
  const { config, store, mirror } = deps;
  const startedAtMs = deps.startedAtMs ?? Date.now();
  const getNowSec = deps.nowSec ?? (() => Math.floor(Date.now() / 1000));
  const effectiveRefereeKey = deps.refereePrivateKey ?? config.refereePrivateKey;
  const refereeAddress = deriveRefereeAddress(effectiveRefereeKey);

  const facilitator =
    deps.facilitator ??
    createX402FacilitatorClient(
      config.x402FacilitatorUrl,
      config.x402FallbackFacilitatorUrl,
    );

  const renderPage = deps.renderPageFn ?? renderLivePage;
  const ensCacheTtlMs = deps.ensCacheTtlMs ?? DEFAULT_ENS_CACHE_TTL_MS;
  const rateLimitMaxPerMin = deps.rateLimitMaxPerMin ?? DEFAULT_RATE_LIMIT_MAX_PER_MIN;

  const rawResolveEns =
    deps.resolveEnsFn ??
    ((name: string) =>
      resolveAssayEns(name, config.sepoliaRpcUrl, undefined, {
        erc8004AgentId: config.erc8004AgentId,
      }));

  // Bounded TTL cache for Sepolia ENSv2 resolution (M2: stops 19-RPC amplification)
  const ensCache = new Map<string, { value: EnsResolution; expiresAt: number }>();
  const resolveEns = async (name: string): Promise<EnsResolution> => {
    const key = name.trim().toLowerCase();
    const now = Date.now();
    if (ensCacheTtlMs > 0) {
      const cached = ensCache.get(key);
      if (cached && cached.expiresAt > now) {
        return cached.value;
      }
      if (cached) ensCache.delete(key);
    }
    const result = await rawResolveEns(name);
    if (ensCacheTtlMs > 0) {
      if (ensCache.size >= MAX_ENS_CACHE_ENTRIES) {
        const oldestKey = ensCache.keys().next().value;
        if (oldestKey !== undefined) ensCache.delete(oldestKey);
      }
      ensCache.set(key, { value: result, expiresAt: now + ensCacheTtlMs });
    }
    return result;
  };

  // Lightweight per-IP rate limiter for RPC-backed public endpoints (M2)
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  function isRateLimited(clientKey: string): boolean {
    if (rateLimitMaxPerMin <= 0) return false;
    const now = Date.now();
    const bucket = rateBuckets.get(clientKey);
    if (!bucket || bucket.resetAt <= now) {
      if (rateBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
        const oldest = rateBuckets.keys().next().value;
        if (oldest !== undefined) rateBuckets.delete(oldest);
      }
      rateBuckets.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      return false;
    }
    bucket.count += 1;
    return bucket.count > rateLimitMaxPerMin;
  }

  function extractClientKey(headers: Headers): string {
    const xff = headers.get('x-forwarded-for');
    if (xff) {
      const first = xff.split(',')[0]?.trim();
      if (first) return first;
    }
    const xRealIp = headers.get('x-real-ip')?.trim();
    if (xRealIp) return xRealIp;
    return 'local';
  }

  const verifyAndReplay =
    deps.replaySnapshotFn ??
    ((
      snapshot: SignedSnapshot,
      expectedSigner?: Address | null,
    ): Promise<ReplayCheckResult> =>
      replaySnapshot(snapshot, {
        config,
        mirror,
        expectedSigner: expectedSigner ?? null,
      }));

  let freshBuildInFlight: Promise<SignedSnapshot> | null = null;

  async function buildAndPersistSnapshot(): Promise<SignedSnapshot> {
    if (freshBuildInFlight) {
      return freshBuildInFlight;
    }

    const work = (async () => {
      if (deps.buildFreshSnapshot) {
        const snapshot = await deps.buildFreshSnapshot();
        store.saveSnapshot(snapshot);
        return snapshot;
      }
      if (!effectiveRefereeKey) {
        throw new Error(
          'REFEREE_PRIVATE_KEY is not configured; cannot sign fresh snapshot',
        );
      }
      const snapshot = await buildSnapshot({
        config,
        mirror,
        nextId: () => store.nextSnapshotId(),
        nowSec: getNowSec(),
        privateKey: effectiveRefereeKey,
      });
      store.saveSnapshot(snapshot);
      return snapshot;
    })();

    freshBuildInFlight = work.finally(() => {
      freshBuildInFlight = null;
    });
    return freshBuildInFlight;
  }

  async function getFreshSnapshot(): Promise<SignedSnapshot> {
    const nowSec = getNowSec();
    const latest = store.getLatestSnapshot();
    if (latest && nowSec - latest.ts <= FRESH_SNAPSHOT_MAX_AGE_SEC) {
      return latest;
    }
    return buildAndPersistSnapshot();
  }

  async function getPreviewSnapshot(): Promise<SignedSnapshot | null> {
    const nowSec = getNowSec();
    const existing = store.getPreviewSnapshot(config.previewDelaySec, nowSec);
    if (existing) {
      return existing;
    }
    // Cold-start fallback: attempt to capture one snapshot so preview never crashes on boot
    try {
      await buildAndPersistSnapshot();
      return store.getPreviewSnapshot(config.previewDelaySec, getNowSec());
    } catch {
      return null;
    }
  }

  async function resolveExpectedSignerParam(
    expectedSignerRaw: string | undefined,
    ensNameRaw: string | undefined,
  ): Promise<{ signer: Address | null; error?: string }> {
    let normalizedExpected: Address | null = null;
    if (expectedSignerRaw && expectedSignerRaw.trim() !== '') {
      const trimmed = expectedSignerRaw.trim();
      if (!EVM_ADDRESS_REGEX.test(trimmed)) {
        return {
          signer: null,
          error: `expectedSigner must be a valid 0x EVM address, got "${trimmed}"`,
        };
      }
      normalizedExpected = trimmed as Address;
    }
    if (ensNameRaw && ensNameRaw.trim() !== '') {
      const trimmedEns = ensNameRaw.trim();
      const ens = await resolveEns(trimmedEns);
      if (!ens.resolved || !ens.signerAddress) {
        return {
          signer: null,
          error: `Could not resolve expected signer address from ENS name "${trimmedEns}"`,
        };
      }
      if (
        normalizedExpected &&
        normalizedExpected.toLowerCase() !== ens.signerAddress.toLowerCase()
      ) {
        return {
          signer: null,
          error: `expectedSigner does not match the signer for ENS name "${trimmedEns}".`,
        };
      }
      normalizedExpected = ens.signerAddress;
    }
    return { signer: normalizedExpected };
  }

  const app = new Hono();

  app.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: [
        'Content-Type',
        'Accept',
        'PAYMENT-SIGNATURE',
        'X-PAYMENT',
        'Mcp-Session-Id',
        'MCP-Protocol-Version',
      ],
      exposeHeaders: [
        'PAYMENT-REQUIRED',
        'PAYMENT-RESPONSE',
        'X-PAYMENT-RESPONSE',
      ],
    }),
  );

  app.onError((err, c) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return c.json({ error: message }, 500);
  });

  // Rate limit + 64KB body cap on RPC-backed / POST endpoints (M2)
  for (const path of ['/v1/ens/resolve', '/v1/verify', '/v1/verify/:id', '/mcp']) {
    app.use(path, async (c, next) => {
      if (isRateLimited(extractClientKey(c.req.raw.headers))) {
        return c.json({ error: 'Too many requests; retry shortly' }, 429);
      }
      if (c.req.method === 'POST') {
        const contentLen = Number(c.req.header('content-length') ?? '0');
        if (Number.isFinite(contentLen) && contentLen > MAX_JSON_BODY_BYTES) {
          return c.json(
            { error: `Payload too large (max ${MAX_JSON_BODY_BYTES} bytes)` },
            413,
          );
        }
        const cloneText = await c.req.raw.clone().arrayBuffer();
        if (cloneText.byteLength > MAX_JSON_BODY_BYTES) {
          return c.json(
            { error: `Payload too large (max ${MAX_JSON_BODY_BYTES} bytes)` },
            413,
          );
        }
      }
      await next();
    });
  }

  const basePageOptions = (): LivePageRenderOptions => ({
    ensName: config.ensName,
    publicBaseUrl: config.publicBaseUrl,
    network: config.network,
    hcsTopicId: config.hcsTopicId,
    guardAddress: config.guardAddress,
    refereeAddress,
    traderAccountId: config.traderAccountId,
  });

  // 1. Live Page (starts from ENS name)
  app.get('/', (c) => {
    const html = renderPage(basePageOptions());
    return c.html(html);
  });

  // 2. Shareable 1-click replay page
  app.get('/r/:id', (c) => {
    const snapshotId = c.req.param('id').trim();
    const html = renderPage({
      ...basePageOptions(),
      initialSnapshotId: snapshotId,
    });
    return c.html(html);
  });

  // 3. Paid x402 fresh snapshot endpoint
  app.get('/v1/integrity/HBAR', async (c) => {
    if (!isValidHederaAccountId(config.traderAccountId)) {
      return c.json(
        {
          error:
            'Paid endpoint unavailable: TRADER_ACCOUNT_ID must be configured as a valid Hedera 0.0.x account ID',
        },
        503,
      );
    }

    let snapshot: SignedSnapshot;
    try {
      snapshot = await getFreshSnapshot();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return c.json(
        {
          error: 'Unable to produce fresh HBAR price-integrity snapshot',
          detail,
        },
        503,
      );
    }

    const caip2Network = getHederaCaip2Network(config.network);
    const feePayer = await facilitator.getFeePayer(caip2Network);
    const resourceUrl = `${config.publicBaseUrl}/v1/integrity/HBAR`;

    const paymentRequired = buildPaymentRequiredHeader({
      network: config.network,
      payTo: config.traderAccountId,
      status: snapshot.status,
      resourceUrl,
      feePayer,
    });

    const paymentHeader =
      c.req.header('PAYMENT-SIGNATURE') ?? c.req.header('X-PAYMENT');

    if (!paymentHeader || paymentHeader.trim() === '') {
      c.header(paymentRequired.headerName, paymentRequired.headerValue);
      c.header('Cache-Control', 'no-store');
      return c.json(
        {
          error: 'Payment Required',
          x402Version: 2,
          priceUsd: getSnapshotPriceUsd(snapshot.status),
          amountRaw: getSnapshotPriceUsdcRaw(snapshot.status),
          asset: getUsdcAssetId(config.network),
          assetSymbol: 'USDC',
          payTo: config.traderAccountId,
          network: caip2Network,
          snapshotStatus: snapshot.status,
          freePreviewUrl: `${config.publicBaseUrl}/v1/preview/HBAR`,
          accepts: paymentRequired.payload.accepts,
        },
        402,
      );
    }

    const nowSec = getNowSec();
    const settlement = await verifyAndSettlePayment({
      paymentHeader,
      requirements: paymentRequired.requirements,
      facilitator,
      store,
      snapshotId: snapshot.id,
      snapshotDigest: snapshot.digest,
      traderAccountId: config.traderAccountId,
      testBuyerAccountId: config.testBuyerAccountId,
      nowSec,
    });

    if (!settlement.ok) {
      if (settlement.httpStatus === 402) {
        c.header(paymentRequired.headerName, paymentRequired.headerValue);
      }
      c.header('Cache-Control', 'no-store');
      return c.json(
        {
          error: settlement.reason,
          code: settlement.code,
          ...(settlement.paymentId ? { paymentId: settlement.paymentId } : {}),
        },
        settlement.httpStatus,
      );
    }

    // Payment AND HCS 'rev' outbox row were atomically committed in ONE SQLite transaction
    // BEFORE delivering the snapshot (C1). Trigger non-blocking outbox drain now.
    c.header('PAYMENT-RESPONSE', settlement.paymentResponseHeader);
    c.header('Cache-Control', 'no-store');
    const response = c.json(snapshot, 200);
    deps.outboxDrainer?.trigger();

    return response;
  });

  // 4. Free 5-min delayed historical preview snapshot
  app.get('/v1/preview/HBAR', async (c) => {
    const preview = await getPreviewSnapshot();
    if (!preview) {
      return c.json(
        { error: 'No historical preview snapshot is available yet' },
        503,
      );
    }
    c.header('Cache-Control', 'public, max-age=15');
    return c.json(preview, 200);
  });

  // 5. Stored signed snapshot by ID
  app.get('/v1/snapshot/:id', (c) => {
    const id = c.req.param('id').trim();
    const snapshot = store.getSnapshotById(id);
    if (!snapshot) {
      return c.json({ error: 'Snapshot not found', id }, 404);
    }
    c.header('Cache-Control', 'public, max-age=60');
    return c.json(snapshot, 200);
  });

  // 6a. Replay & verify stored snapshot by ID
  app.get('/v1/verify/:id', async (c) => {
    const id = c.req.param('id').trim();
    const snapshot = store.getSnapshotById(id);
    if (!snapshot) {
      return c.json({ error: 'Snapshot not found', id }, 404);
    }

    const expected = await resolveExpectedSignerParam(
      c.req.query('expectedSigner'),
      c.req.query('ensName'),
    );
    if (expected.error) {
      return c.json({ error: expected.error }, 400);
    }

    const sigOnly = parseBooleanQuery(c.req.query('sigOnly'), false);
    if (sigOnly === true) {
      const sigResult = await verifySnapshotSignature(
        snapshot,
        expected.signer,
        config.hederaChainId,
      );
      return c.json(sigResult, 200);
    }

    const result = await verifyAndReplay(snapshot, expected.signer);
    return c.json(result, 200);
  });

  // 6b. Replay & verify arbitrary submitted snapshot JSON
  app.post('/v1/verify', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Request body must be valid JSON' }, 400);
    }

    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'Request body must be a JSON object' }, 400);
    }

    const obj = body as Record<string, unknown>;
    const candidateSnapshot = 'snapshot' in obj ? obj.snapshot : obj;
    const validated = validateSignedSnapshot(candidateSnapshot, 'Invalid snapshot JSON:');
    if (!validated.ok) {
      return c.json({ error: validated.error }, 400);
    }

    const bodyExpectedSigner =
      typeof obj.expectedSigner === 'string' ? obj.expectedSigner : undefined;
    const bodyEnsName = typeof obj.ensName === 'string' ? obj.ensName : undefined;
    const expected = await resolveExpectedSignerParam(
      bodyExpectedSigner ?? c.req.query('expectedSigner'),
      bodyEnsName ?? c.req.query('ensName'),
    );
    if (expected.error) {
      return c.json({ error: expected.error }, 400);
    }

    const result = await verifyAndReplay(validated.snapshot, expected.signer);
    return c.json(result, 200);
  });

  // 7. Interactive test-a-trade simulation on preview data
  app.get('/v1/check-trade', async (c) => {
    const sellHbar = parseBooleanQuery(c.req.query('sellHbar'), true);
    if (sellHbar === null) {
      return c.json(
        { error: 'Invalid sellHbar query parameter; expected true or false' },
        400,
      );
    }

    const rawAmountIn = c.req.query('amountIn');
    const rawAmountHbar = c.req.query('amountHbar');
    if (rawAmountHbar !== undefined && !sellHbar) {
      return c.json(
        { error: 'amountHbar is only valid when selling HBAR. Use amountIn for USDC.' },
        400,
      );
    }

    const parsedAmountIn =
      rawAmountIn !== undefined && rawAmountIn.trim() !== '' ? Number(rawAmountIn) : undefined;
    const parsedAmountHbar =
      rawAmountHbar !== undefined && rawAmountHbar.trim() !== ''
        ? Number(rawAmountHbar)
        : undefined;

    if (rawAmountIn !== undefined && (parsedAmountIn === undefined || !Number.isFinite(parsedAmountIn) || parsedAmountIn <= 0)) {
      return c.json(
        { error: 'Invalid amountIn query parameter; expected a positive finite number' },
        400,
      );
    }
    if (rawAmountHbar !== undefined && (parsedAmountHbar === undefined || !Number.isFinite(parsedAmountHbar) || parsedAmountHbar <= 0)) {
      return c.json(
        { error: 'Invalid amountHbar query parameter; expected a positive finite number' },
        400,
      );
    }
    if (
      parsedAmountIn !== undefined &&
      parsedAmountHbar !== undefined &&
      parsedAmountIn !== parsedAmountHbar
    ) {
      return c.json(
        { error: 'amountIn and amountHbar must match when both are supplied.' },
        400,
      );
    }

    const amountIn = parsedAmountIn ?? parsedAmountHbar;
    if (amountIn === undefined) {
      return c.json(
        {
          error:
            'Invalid amountIn query parameter; expected a positive finite number',
        },
        400,
      );
    }

    const preview = await getPreviewSnapshot();
    if (!preview) {
      return c.json(
        { error: 'No preview snapshot available to evaluate trade check' },
        503,
      );
    }

    const result = evaluateTradeCheck(
      preview,
      { sellHbar, amountIn },
      {
        guardMaxGapBps: config.guardMaxGapBps,
        guardFloorBps: config.guardFloorBps,
        maxTradeUsd: config.maxTradeUsd,
      },
    );
    return c.json(result, 200);
  });

  // 8. ENSv2 resolution helper endpoint
  app.get('/v1/ens/resolve', async (c) => {
    const name = c.req.query('name')?.trim() || config.ensName;
    const resolution = await resolveEns(name);
    return c.json(resolution, 200);
  });

  // 9. Public clearinghouse books & shadow decisions ledger
  app.get('/v1/ledger', (c) => {
    const summary = store.getLedgerSummary({
      network: config.network,
      hcsTopicId: config.hcsTopicId,
      guardAddress: config.guardAddress,
      traderAccountId: config.traderAccountId,
      runwayDays: deps.getRunwayDays?.() ?? null,
    });
    c.header('Cache-Control', 'no-store');
    return c.json(summary, 200);
  });

  // 10. A2A Agent Card
  app.get('/.well-known/agent-card.json', (c) => {
    const caip2Network = getHederaCaip2Network(config.network);
    const usdcAsset = getUsdcAssetId(config.network);

    return c.json(
      {
        name: 'Assay',
        description:
          'Price referee for AI agents on Hedera: sells signed, block-replayable HBAR/USDC price-integrity verdicts over x402 and enforces on-chain swap safety via AssayGuard.',
        url: config.publicBaseUrl,
        version: '0.1.0',
        provider: {
          organization: 'Assay',
          url: config.publicBaseUrl,
        },
        capabilities: {
          streaming: false,
          pushNotifications: false,
          stateTransitionHistory: false,
        },
        defaultInputModes: ['application/json'],
        defaultOutputModes: ['application/json'],
        skills: [
          {
            id: 'hbar-price-integrity-paid',
            name: 'Fresh Signed HBAR Price-Integrity Verdict (x402)',
            description:
              'Returns a fresh (<=120s) EIP-712 signed snapshot comparing Chainlink HBAR/USD + USDC/USD, SaucerSwap V2 30m TWAP, and optional Supra push oracle.',
            tags: ['oracle', 'integrity', 'hedera', 'x402', 'defi'],
            endpoint: `${config.publicBaseUrl}/v1/integrity/HBAR`,
          },
          {
            id: 'hbar-price-integrity-preview',
            name: 'Delayed Historical Preview Verdict',
            description:
              'Free 5-minute delayed signed snapshot for evaluation and replay verification.',
            tags: ['oracle', 'preview', 'replay'],
            endpoint: `${config.publicBaseUrl}/v1/preview/HBAR`,
          },
          {
            id: 'check-trade-guard',
            name: 'AssayGuard Trade Simulator',
            description:
              'Simulates AssayGuard on-chain checks (gap <= 150 bps, size cap, max(spotQuote, oracleFloor)).',
            tags: ['guard', 'swap', 'saucerswap'],
            endpoint: `${config.publicBaseUrl}/v1/check-trade`,
          },
          {
            id: 'verify-snapshot-replay',
            name: 'Historical Block Replay Verification',
            description:
              'Verifies EIP-712 signature and replays Chainlink + SaucerSwap pool calls at the snapshot block via Hedera Mirror Node.',
            tags: ['verification', 'eip712', 'mirror-node'],
            endpoint: `${config.publicBaseUrl}/v1/verify`,
          },
        ],
        endpoints: {
          livePage: config.publicBaseUrl,
          x402Integrity: `${config.publicBaseUrl}/v1/integrity/HBAR`,
          preview: `${config.publicBaseUrl}/v1/preview/HBAR`,
          ledger: `${config.publicBaseUrl}/v1/ledger`,
          checkTrade: `${config.publicBaseUrl}/v1/check-trade`,
          verify: `${config.publicBaseUrl}/v1/verify`,
          ensResolve: `${config.publicBaseUrl}/v1/ens/resolve`,
          mcp: `${config.publicBaseUrl}/mcp`,
          health: `${config.publicBaseUrl}/health`,
        },
        payments: {
          protocol: 'x402',
          version: 2,
          scheme: 'exact',
          network: caip2Network,
          asset: usdcAsset,
          assetSymbol: 'USDC',
          payTo: config.traderAccountId,
          pricing: {
            ok: { amountRaw: '10000', usd: 0.01 },
            warnOrHalt: { amountRaw: '20000', usd: 0.02 },
          },
        },
        identity: {
          ens: config.ensName,
          refereeSigner: refereeAddress,
          traderAccountId: config.traderAccountId,
          hcsTopicId: config.hcsTopicId,
          guardAddress: config.guardAddress,
          erc8004Registry: HEDERA_ADDRESSES.testnet.erc8004IdentityRegistry,
          erc8004AgentId: config.erc8004AgentId,
        },
      },
      200,
    );
  });

  // 11. ERC-8004 Registration JSON (tokenURI target)
  app.get('/.well-known/erc8004-registration.json', (c) => {
    const registry = HEDERA_ADDRESSES.testnet.erc8004IdentityRegistry;
    const registrations = config.erc8004AgentId
      ? [
          {
            agentId: Number.isFinite(Number(config.erc8004AgentId))
              ? Number(config.erc8004AgentId)
              : config.erc8004AgentId,
            agentRegistry: `eip155:296:${registry}`,
          },
        ]
      : [];

    return c.json(
      {
        type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
        name: 'Assay',
        description:
          'Hedera price referee agent selling EIP-712 signed, block-replayable HBAR/USDC oracle-integrity snapshots over x402 and trading through AssayGuard.',
        active: true,
        supportedTrust: ['reputation'],
        services: [
          {
            name: 'web',
            endpoint: `${config.publicBaseUrl}/v1/integrity/HBAR`,
          },
          {
            name: 'MCP',
            endpoint: `${config.publicBaseUrl}/mcp`,
            version: '2025-11-25',
          },
          {
            name: 'A2A',
            endpoint: `${config.publicBaseUrl}/.well-known/agent-card.json`,
            version: '0.3.0',
          },
          {
            name: 'ENS',
            endpoint: config.ensName,
          },
        ],
        registrations,
        hedera: {
          network: config.network,
          traderAccountId: config.traderAccountId,
          refereeSigner: refereeAddress,
          hcsTopicId: config.hcsTopicId,
          guardAddress: config.guardAddress,
        },
      },
      200,
    );
  });

  // 12. Health check for uptime monitoring
  app.get('/health', (c) => {
    const nowSec = getNowSec();
    const uptimeSec = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
    const latest = store.getLatestSnapshot();
    const latestSnapshotAgeSec = latest
      ? Math.max(0, nowSec - latest.ts)
      : null;
    const pendingHcsCount = store.getPendingHcs(1000, nowSec + 86_400).length;

    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        ok: true,
        network: config.network,
        uptimeSec,
        refereeConfigured: Boolean(effectiveRefereeKey),
        refereeSigner: refereeAddress,
        latestSnapshotId: latest?.id ?? null,
        latestSnapshotAgeSec,
        pendingHcsCount,
      },
      200,
    );
  });

  // 13. Stateless MCP endpoint
  app.post('/mcp', async (c) => {
    return handleMcpRequest(c.req.raw, {
      config,
      getPreviewSnapshot,
      verifyAndReplay,
      resolveEnsSigner: async (ensName) => {
        const res = await resolveEns(ensName);
        return {
          name: res.name,
          resolved: res.resolved,
          signerAddress: res.signerAddress,
        };
      },
      getSnapshotById: (id) => store.getSnapshotById(id),
    });
  });

  app.get('/mcp', (c) => {
    c.header('Allow', 'POST');
    return c.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Method not allowed: Assay MCP endpoint is stateless (POST only).',
        },
        id: null,
      },
      405,
    );
  });

  app.delete('/mcp', (c) => {
    c.header('Allow', 'POST');
    return c.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Method not allowed: Assay MCP endpoint is stateless (no sessions).',
        },
        id: null,
      },
      405,
    );
  });

  return app;
}
