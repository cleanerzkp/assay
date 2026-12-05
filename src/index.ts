import { serve } from '@hono/node-server';
import { privateKeyToAccount } from 'viem/accounts';
import {
  DEFAULT_AGENT_INTERVAL_MS,
  startAgentLoop,
  type AgentLoopHandle,
  type AgentLoopState,
} from './agent/index.js';
import {
  isValidHederaAccountId,
  loadConfig,
  resolveRefereePrivateKey,
} from './config.js';
import { createAssayStore } from './db/index.js';
import {
  createHederaHcsPublisher,
  createNonBlockingOutboxDrainer,
  type HcsPublisher,
} from './hcs/index.js';
import { createAssayApp } from './server.js';
import { buildSnapshot, createMirrorNodeClient } from './snapshot/index.js';
import { createX402FacilitatorClient } from './x402/index.js';

const SNAPSHOT_REFRESH_INTERVAL_MS = DEFAULT_AGENT_INTERVAL_MS; // 5 minutes
const OUTBOX_RETRY_INTERVAL_MS = 30_000; // 30 seconds

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const store = createAssayStore(config.sqlitePath);
  const mirror = createMirrorNodeClient(config.mirrorNodeBaseUrl);
  const facilitator = createX402FacilitatorClient(
    config.x402FacilitatorUrl,
    config.x402FallbackFacilitatorUrl,
  );

  // H1: Refuses to boot in production without REFEREE_PRIVATE_KEY
  const refereePrivateKey = resolveRefereePrivateKey(
    config.refereePrivateKey,
    process.env.NODE_ENV,
  );
  if (!config.refereePrivateKey) {
    const devAddress = privateKeyToAccount(refereePrivateKey).address;
    console.warn(
      `[assay] WARNING: REFEREE_PRIVATE_KEY is unset (non-production). Using ephemeral dev signer ${devAddress}. Set REFEREE_PRIVATE_KEY in .env (chmod 600) for production.`,
    );
  }

  let hcsPublisher: HcsPublisher | null = null;
  if (
    config.hcsTopicId &&
    isValidHederaAccountId(config.traderAccountId) &&
    config.traderPrivateKey
  ) {
    hcsPublisher = createHederaHcsPublisher({
      network: config.network,
      accountId: config.traderAccountId,
      privateKey: config.traderPrivateKey,
    });
  } else {
    console.warn(
      '[assay] HCS publisher inactive (requires HCS_TOPIC_ID, TRADER_ACCOUNT_ID, and TRADER_PRIVATE_KEY). Outbox rows will persist in SQLite until configured.',
    );
  }

  const outboxDrainer = createNonBlockingOutboxDrainer({
    store,
    topicId: config.hcsTopicId,
    publisher: hcsPublisher,
    onError: (err) => {
      console.error(
        '[assay] HCS outbox drain error:',
        err instanceof Error ? err.message : String(err),
      );
    },
  });

  const agentLoopState: AgentLoopState = {
    lastStatus: null,
    lastBeatAtSec: null,
    lastRunwayDays: null,
    lastTradeAtSec: store.getLastExecutedTradeTs(),
  };

  const app = createAssayApp({
    config,
    store,
    mirror,
    facilitator,
    outboxDrainer,
    refereePrivateKey,
    getRunwayDays: () => agentLoopState.lastRunwayDays ?? null,
  });

  const server = serve(
    {
      fetch: app.fetch,
      port: config.port,
    },
    (info) => {
      const refereeAddr = privateKeyToAccount(refereePrivateKey).address;
      console.log(
        `[assay] Listening on http://0.0.0.0:${info.port} (network=${config.network}, referee=${refereeAddr}, payTo=${config.traderAccountId ?? 'unset'}, hcs=${config.hcsTopicId ?? 'unset'})`,
      );
    },
  );

  let refreshInFlight = false;
  const refreshSnapshotOnce = async (): Promise<void> => {
    if (refreshInFlight) return;
    refreshInFlight = true;
    try {
      const snapshot = await buildSnapshot({
        config,
        mirror,
        nextId: () => store.nextSnapshotId(),
        privateKey: refereePrivateKey,
      });
      store.saveSnapshot(snapshot);
    } catch (error) {
      console.error(
        '[assay] Snapshot refresh failed:',
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      refreshInFlight = false;
    }
  };

  // Warm up one initial snapshot on startup so /v1/preview/HBAR is immediately populated
  void refreshSnapshotOnce();

  let agentLoopHandle: AgentLoopHandle | null = null;
  let snapshotTimer: ReturnType<typeof setInterval> | null = null;

  if (config.agentLoopEnabled) {
    agentLoopHandle = startAgentLoop({
      config,
      store,
      mirror,
      state: agentLoopState,
      refereePrivateKey,
      intervalMs: SNAPSHOT_REFRESH_INTERVAL_MS,
      runImmediately: false,
      onHcsEnqueued: () => outboxDrainer.trigger(),
      onLowRunwayAlert: (alert) => {
        console.warn(
          `[assay] CRITICAL RUNWAY ALERT: runwayDays=${alert.runwayDays} at snapshot ${alert.snapshotId}; agent loop stopped.`,
        );
      },
      onCycleError: (err) => {
        console.error(
          '[assay] Agent cycle error:',
          err instanceof Error ? err.message : String(err),
        );
      },
    });
    console.log(`[assay] Autonomous agent loop started (5m cadence, ${config.decision.provider}/${config.decision.model}).`);
  } else {
    snapshotTimer = setInterval(() => {
      void refreshSnapshotOnce();
    }, SNAPSHOT_REFRESH_INTERVAL_MS);
    snapshotTimer.unref?.();
    console.log(
      '[assay] Running 5m snapshot refresh timer. The decision loop is disabled or its provider key is unset.',
    );
  }

  const outboxTimer = setInterval(() => {
    outboxDrainer.trigger();
  }, OUTBOX_RETRY_INTERVAL_MS);
  outboxTimer.unref?.();

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[assay] Received ${signal}, shutting down cleanly...`);

    if (snapshotTimer) clearInterval(snapshotTimer);
    clearInterval(outboxTimer);
    agentLoopHandle?.stop();

    await Promise.race([
      outboxDrainer.flush().catch(() => null),
      new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
    ]);

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    hcsPublisher?.close?.();
    store.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main().catch((error) => {
  console.error(
    '[assay] Fatal startup error:',
    error instanceof Error ? error.stack ?? error.message : String(error),
  );
  process.exit(1);
});
