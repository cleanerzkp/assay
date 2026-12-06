import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import {
  hashScanContractUrl,
  hashScanTopicUrl,
  hashScanTxUrl,
} from '../config.js';
import type {
  AgentAction,
  HcsMessageType,
  HcsOutboxRow,
  HederaNetwork,
  IAssayStore,
  LedgerSummary,
  ReasonCode,
  ShadowDecisionRecord,
  SignedSnapshot,
  UsedPaymentRecord,
  VerdictStatus,
} from '../types.js';

const MAX_BEAT_HCS_ATTEMPTS = 5;
const MAX_CRITICAL_HCS_ATTEMPTS = 50;
const HCS_BACKOFF_BASE_SEC = 15;
const HCS_BACKOFF_MAX_SEC = 900;
const ROLLING_WINDOW_SEC = 86_400;
const USDC_ASSETS = new Set(['0.0.456858', '0.0.429274', 'USDC', 'usdc']);
const HBAR_ASSETS = new Set(['0.0.0', 'HBAR', 'hbar', '0.0.1456986', '0.0.15058']);

interface SnapshotPayloadRow {
  payload_json: string;
}

interface MetaValueRow {
  value: string;
}

interface HcsOutboxDbRow {
  id: number;
  type: string;
  payload_json: string;
  status: string;
  hcs_sequence: number | null;
  tx_id: string | null;
  attempts: number;
  created_at: number;
  sent_at: number | null;
  next_retry_at: number;
}

interface UsedPaymentDbRow {
  payer: string;
  amount_raw: string;
  asset: string;
  is_external_payer: number;
}

interface ShadowDecisionDbRow {
  id: number;
  ts: number;
  snapshot_id: string;
  snapshot_status: string;
  snapshot_reason: string;
  proposed_action: string;
  final_action: string;
  sell_hbar: number;
  amount_usd: number;
  reason: string;
  clamp_reasons_json: string;
  executed_tx_id: string | null;
}

interface TotalRow {
  total: number | null;
}

function nowUnixSec(): number {
  return Math.floor(Date.now() / 1000);
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
    return [];
  } catch {
    return [];
  }
}

function paymentAmountToUsd(
  amountRaw: string,
  asset: string,
  latestHbarPriceUsdc: number | null,
): number {
  const numeric = Number(amountRaw);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  if (USDC_ASSETS.has(asset)) {
    return numeric / 1_000_000;
  }
  if (HBAR_ASSETS.has(asset)) {
    const hbarQty = numeric / 100_000_000;
    const price = latestHbarPriceUsdc && latestHbarPriceUsdc > 0 ? latestHbarPriceUsdc : 0.05;
    return hbarQty * price;
  }
  // Default to 6-decimal stablecoin smallest units
  return numeric / 1_000_000;
}

function extractCostUsd(
  payload: Record<string, unknown>,
  latestHbarPriceUsdc: number | null,
): number {
  if (typeof payload.amountUsd === 'number' && Number.isFinite(payload.amountUsd)) {
    return Math.max(0, payload.amountUsd);
  }
  if (typeof payload.amountUsd === 'string') {
    const parsed = Number(payload.amountUsd);
    if (Number.isFinite(parsed)) {
      return Math.max(0, parsed);
    }
  }
  if (typeof payload.amountRaw === 'string') {
    const asset = typeof payload.asset === 'string' ? payload.asset : 'USDC';
    return paymentAmountToUsd(payload.amountRaw, asset, latestHbarPriceUsdc);
  }
  if (typeof payload.amount === 'number' && Number.isFinite(payload.amount)) {
    return Math.max(0, payload.amount);
  }
  if (typeof payload.amount === 'string') {
    const parsed = Number(payload.amount);
    if (Number.isFinite(parsed)) {
      return Math.max(0, parsed);
    }
  }
  return 0;
}

function mapOutboxRow(row: HcsOutboxDbRow): HcsOutboxRow {
  return {
    id: row.id,
    type: row.type as HcsMessageType,
    payloadJson: row.payload_json,
    status: row.status as 'pending' | 'sent' | 'failed',
    hcsSequence: row.hcs_sequence,
    txId: row.tx_id,
    attempts: row.attempts,
    createdAt: row.created_at,
    sentAt: row.sent_at,
    nextRetryAt: row.next_retry_at,
  };
}

function mapShadowDecisionRow(row: ShadowDecisionDbRow): ShadowDecisionRecord {
  return {
    id: row.id,
    ts: row.ts,
    snapshotId: row.snapshot_id,
    snapshotStatus: row.snapshot_status as VerdictStatus,
    snapshotReason: row.snapshot_reason as ReasonCode,
    proposedAction: row.proposed_action as AgentAction,
    finalAction: row.final_action as AgentAction,
    sellHbar: row.sell_hbar === 1,
    amountUsd: row.amount_usd,
    reason: row.reason,
    clampReasons: parseStringArray(row.clamp_reasons_json),
    executedTxId: row.executed_tx_id,
  };
}

function isPrimaryKeyConstraintError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return (
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT'
  );
}

export function createAssayStore(sqlitePath: string): IAssayStore {
  const isMemory =
    sqlitePath === ':memory:' || sqlitePath.startsWith('file::memory:');
  if (!isMemory) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
  }

  const db = new Database(sqlitePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY,
      ts INTEGER NOT NULL,
      status TEXT NOT NULL,
      reason TEXT NOT NULL,
      digest TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_snapshots_ts ON snapshots (ts DESC, id DESC);

    CREATE TABLE IF NOT EXISTS used_payments (
      payment_id TEXT PRIMARY KEY,
      payer TEXT NOT NULL,
      amount_raw TEXT NOT NULL,
      asset TEXT NOT NULL,
      tx_hash TEXT NOT NULL,
      snapshot_id TEXT NOT NULL,
      is_external_payer INTEGER NOT NULL CHECK (is_external_payer IN (0, 1)),
      used_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'settled'
    );
    CREATE INDEX IF NOT EXISTS idx_used_payments_used_at ON used_payments (used_at DESC);

    CREATE TABLE IF NOT EXISTS hcs_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      hcs_sequence INTEGER,
      tx_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      sent_at INTEGER,
      next_retry_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_hcs_outbox_status_id ON hcs_outbox (status, id ASC);

    CREATE TABLE IF NOT EXISTS shadow_decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      snapshot_id TEXT NOT NULL,
      snapshot_status TEXT NOT NULL,
      snapshot_reason TEXT NOT NULL,
      proposed_action TEXT NOT NULL,
      final_action TEXT NOT NULL,
      sell_hbar INTEGER NOT NULL CHECK (sell_hbar IN (0, 1)),
      amount_usd REAL NOT NULL,
      reason TEXT NOT NULL,
      clamp_reasons_json TEXT NOT NULL,
      executed_tx_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_shadow_decisions_ts ON shadow_decisions (ts DESC, id DESC);

    CREATE TABLE IF NOT EXISTS executed_trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      amount_usd REAL NOT NULL,
      tx_id TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_executed_trades_ts ON executed_trades (ts DESC);
  `);

  // Safe additive column migrations for pre-existing SQLite files
  try {
    db.exec(`ALTER TABLE used_payments ADD COLUMN status TEXT NOT NULL DEFAULT 'settled'`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE hcs_outbox ADD COLUMN next_retry_at INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists
  }

  const stmtSaveSnapshot = db.prepare(`
    INSERT OR REPLACE INTO snapshots (id, ts, status, reason, digest, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetSnapshotById = db.prepare<[string], SnapshotPayloadRow>(
    `SELECT payload_json FROM snapshots WHERE id = ? LIMIT 1`,
  );
  const stmtGetLatestSnapshot = db.prepare<[], SnapshotPayloadRow>(
    `SELECT payload_json FROM snapshots ORDER BY ts DESC, rowid DESC LIMIT 1`,
  );
  const stmtGetPreviewAtOrBefore = db.prepare<[number], SnapshotPayloadRow>(
    `SELECT payload_json FROM snapshots WHERE ts <= ? ORDER BY ts DESC, rowid DESC LIMIT 1`,
  );
  const stmtGetOldestSnapshot = db.prepare<[], SnapshotPayloadRow>(
    `SELECT payload_json FROM snapshots ORDER BY ts ASC, rowid ASC LIMIT 1`,
  );

  const stmtGetMeta = db.prepare<[string], MetaValueRow>(
    `SELECT value FROM meta WHERE key = ? LIMIT 1`,
  );
  const stmtUpsertMeta = db.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );

  const txNextSnapshotId = db.transaction((): string => {
    const row = stmtGetMeta.get('snapshot_seq');
    const current = row ? Number.parseInt(row.value, 10) : 0;
    const next = Number.isFinite(current) && current >= 0 ? current + 1 : 1;
    stmtUpsertMeta.run('snapshot_seq', String(next));
    return `assay-${String(next).padStart(6, '0')}`;
  });

  const stmtHasUsedPayment = db.prepare<[string], { status: string }>(
    `SELECT status FROM used_payments WHERE payment_id = ? LIMIT 1`,
  );
  const stmtInsertUsedPayment = db.prepare(`
    INSERT OR IGNORE INTO used_payments (
      payment_id, payer, amount_raw, asset, tx_hash, snapshot_id, is_external_payer, used_at, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtFinalizeUsedPayment = db.prepare(`
    UPDATE used_payments
    SET payer = ?, amount_raw = ?, asset = ?, tx_hash = ?, snapshot_id = ?,
        is_external_payer = ?, used_at = ?, status = 'settled'
    WHERE payment_id = ? AND status = 'settling'
  `);
  const stmtDeleteSettlingPayment = db.prepare(
    `DELETE FROM used_payments WHERE payment_id = ? AND status = 'settling'`,
  );

  const txMarkPaymentUsed = db.transaction((record: UsedPaymentRecord): boolean => {
    try {
      const info = stmtInsertUsedPayment.run(
        record.paymentId,
        record.payer,
        record.amountRaw,
        record.asset,
        record.txHash,
        record.snapshotId,
        record.isExternalPayer ? 1 : 0,
        record.usedAt,
        'settled',
      );
      return info.changes === 1;
    } catch (error) {
      if (isPrimaryKeyConstraintError(error)) {
        return false;
      }
      throw error;
    }
  });

  const txReservePayment = db.transaction(
    (record: Omit<UsedPaymentRecord, 'txHash'>): 'reserved' | 'settling' | 'settled' => {
      const existing = stmtHasUsedPayment.get(record.paymentId);
      if (existing) {
        return existing.status === 'settling' ? 'settling' : 'settled';
      }
      const info = stmtInsertUsedPayment.run(
        record.paymentId,
        record.payer,
        record.amountRaw,
        record.asset,
        '',
        record.snapshotId,
        record.isExternalPayer ? 1 : 0,
        record.usedAt,
        'settling',
      );
      if (info.changes === 1) {
        return 'reserved';
      }
      const after = stmtHasUsedPayment.get(record.paymentId);
      return after?.status === 'settling' ? 'settling' : 'settled';
    },
  );

  const stmtEnqueueHcs = db.prepare(`
    INSERT INTO hcs_outbox (type, payload_json, status, attempts, created_at, next_retry_at)
    VALUES (?, ?, 'pending', 0, ?, 0)
  `);

  const txFinalizePaymentAndEnqueueRev = db.transaction(
    (
      record: UsedPaymentRecord,
      revPayload: Record<string, unknown>,
    ): { finalized: boolean; outboxId: number | null } => {
      const upd = stmtFinalizeUsedPayment.run(
        record.payer,
        record.amountRaw,
        record.asset,
        record.txHash,
        record.snapshotId,
        record.isExternalPayer ? 1 : 0,
        record.usedAt,
        record.paymentId,
      );
      if (upd.changes !== 1) {
        const ins = stmtInsertUsedPayment.run(
          record.paymentId,
          record.payer,
          record.amountRaw,
          record.asset,
          record.txHash,
          record.snapshotId,
          record.isExternalPayer ? 1 : 0,
          record.usedAt,
          'settled',
        );
        if (ins.changes !== 1) {
          return { finalized: false, outboxId: null };
        }
      }
      const outboxInfo = stmtEnqueueHcs.run('rev', JSON.stringify(revPayload), record.usedAt);
      return { finalized: true, outboxId: Number(outboxInfo.lastInsertRowid) };
    },
  );

  const stmtGetPendingHcs = db.prepare<[number], HcsOutboxDbRow>(
    `SELECT id, type, payload_json, status, hcs_sequence, tx_id, attempts, created_at, sent_at, next_retry_at
     FROM hcs_outbox
     WHERE status = 'pending'
     ORDER BY id ASC
     LIMIT ?`,
  );
  const stmtGetOutboxMeta = db.prepare<[number], { type: string; attempts: number }>(
    `SELECT type, attempts FROM hcs_outbox WHERE id = ? LIMIT 1`,
  );
  const stmtMarkHcsSent = db.prepare(`
    UPDATE hcs_outbox
    SET status = 'sent',
        hcs_sequence = ?,
        tx_id = ?,
        attempts = attempts + 1,
        sent_at = ?,
        next_retry_at = 0
    WHERE id = ?
  `);
  const stmtMarkHcsFailed = db.prepare(`
    UPDATE hcs_outbox
    SET attempts = ?,
        status = ?,
        next_retry_at = ?
    WHERE id = ?
  `);

  const stmtRecordShadowDecision = db.prepare(`
    INSERT INTO shadow_decisions (
      ts, snapshot_id, snapshot_status, snapshot_reason,
      proposed_action, final_action, sell_hbar, amount_usd,
      reason, clamp_reasons_json, executed_tx_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetRecentShadowDecisions = db.prepare<[number], ShadowDecisionDbRow>(
    `SELECT id, ts, snapshot_id, snapshot_status, snapshot_reason,
            proposed_action, final_action, sell_hbar, amount_usd,
            reason, clamp_reasons_json, executed_tx_id
     FROM shadow_decisions
     ORDER BY ts DESC, id DESC
     LIMIT ?`,
  );

  const stmtRecordExecutedTrade = db.prepare(`
    INSERT INTO executed_trades (ts, amount_usd, tx_id)
    VALUES (?, ?, ?)
  `);
  const stmtGetRolling24hTradeUsd = db.prepare<[number, number], TotalRow>(
    `SELECT COALESCE(SUM(amount_usd), 0) AS total
     FROM executed_trades
     WHERE ts > ? AND ts <= ?`,
  );
  const stmtGetLastExecutedTradeTs = db.prepare<[], { last_ts: number | null }>(
    `SELECT MAX(ts) AS last_ts FROM executed_trades`,
  );

  const stmtAllUsedPayments = db.prepare<[], UsedPaymentDbRow>(
    `SELECT payer, amount_raw, asset, is_external_payer FROM used_payments WHERE status = 'settled'`,
  );
  const stmtCostOutboxRows = db.prepare<[], { payload_json: string }>(
    `SELECT payload_json FROM hcs_outbox WHERE type = 'cost'`,
  );
  const stmtRecentOutboxRows = db.prepare<[number], HcsOutboxDbRow>(
    `SELECT id, type, payload_json, status, hcs_sequence, tx_id, attempts, created_at, sent_at, next_retry_at
     FROM hcs_outbox
     ORDER BY id DESC
     LIMIT ?`,
  );

  function getLatestSnapshot(): SignedSnapshot | null {
    const row = stmtGetLatestSnapshot.get();
    if (!row) return null;
    return JSON.parse(row.payload_json) as SignedSnapshot;
  }

  function getRecentShadowDecisions(limit: number = 50): ShadowDecisionRecord[] {
    const rows = stmtGetRecentShadowDecisions.all(limit);
    return rows.map(mapShadowDecisionRow);
  }

  return {
    saveSnapshot(snapshot: SignedSnapshot): void {
      stmtSaveSnapshot.run(
        snapshot.id,
        snapshot.ts,
        snapshot.status,
        snapshot.reason,
        snapshot.digest,
        JSON.stringify(snapshot),
        nowUnixSec(),
      );
    },

    getSnapshotById(id: string): SignedSnapshot | null {
      const row = stmtGetSnapshotById.get(id);
      if (!row) return null;
      return JSON.parse(row.payload_json) as SignedSnapshot;
    },

    getLatestSnapshot,

    getPreviewSnapshot(minAgeSec: number, nowSec?: number): SignedSnapshot | null {
      const effectiveNow = nowSec ?? nowUnixSec();
      const cutoff = effectiveNow - Math.max(0, minAgeSec);
      const delayedRow = stmtGetPreviewAtOrBefore.get(cutoff);
      const row = delayedRow ?? stmtGetOldestSnapshot.get();
      if (!row) return null;
      const snapshot = JSON.parse(row.payload_json) as SignedSnapshot;
      return {
        ...snapshot,
        historical: true,
      };
    },

    nextSnapshotId(): string {
      return txNextSnapshotId();
    },

    hasUsedPayment(paymentId: string): boolean {
      return stmtHasUsedPayment.get(paymentId) !== undefined;
    },

    markPaymentUsed(record: UsedPaymentRecord): boolean {
      return txMarkPaymentUsed(record);
    },

    reservePayment(
      record: Omit<UsedPaymentRecord, 'txHash'>,
    ): 'reserved' | 'settling' | 'settled' {
      return txReservePayment(record);
    },

    finalizePaymentAndEnqueueRev(
      record: UsedPaymentRecord,
      revPayload: Record<string, unknown>,
    ): { finalized: boolean; outboxId: number | null } {
      return txFinalizePaymentAndEnqueueRev(record, revPayload);
    },

    releasePaymentReservation(paymentId: string): void {
      stmtDeleteSettlingPayment.run(paymentId);
    },

    enqueueHcs(type: HcsMessageType, payload: Record<string, unknown>): number {
      const info = stmtEnqueueHcs.run(type, JSON.stringify(payload), nowUnixSec());
      return Number(info.lastInsertRowid);
    },

    getPendingHcs(limit: number = 20, nowSec?: number): HcsOutboxRow[] {
      const effectiveNow = nowSec ?? nowUnixSec();
      const rows = stmtGetPendingHcs.all(limit).map(mapOutboxRow);
      // Strict FIFO (H4): stop at the first row in backoff so later rows can never overtake it
      const ready: HcsOutboxRow[] = [];
      for (const row of rows) {
        if ((row.nextRetryAt ?? 0) > effectiveNow) {
          break;
        }
        ready.push(row);
      }
      return ready;
    },

    markHcsSent(id: number, hcsSequence: number | null, txId: string): void {
      stmtMarkHcsSent.run(hcsSequence, txId, nowUnixSec(), id);
    },

    markHcsFailed(id: number, nowSec?: number): void {
      const row = stmtGetOutboxMeta.get(id);
      if (!row) return;
      const effectiveNow = nowSec ?? nowUnixSec();
      const nextAttempts = row.attempts + 1;
      const maxAttempts =
        row.type === 'beat' ? MAX_BEAT_HCS_ATTEMPTS : MAX_CRITICAL_HCS_ATTEMPTS;
      const status = nextAttempts >= maxAttempts ? 'failed' : 'pending';
      const backoffSec = Math.min(
        HCS_BACKOFF_BASE_SEC * 2 ** Math.min(row.attempts, 6),
        HCS_BACKOFF_MAX_SEC,
      );
      stmtMarkHcsFailed.run(nextAttempts, status, effectiveNow + backoffSec, id);
    },

    recordShadowDecision(decision: ShadowDecisionRecord): number {
      const info = stmtRecordShadowDecision.run(
        decision.ts,
        decision.snapshotId,
        decision.snapshotStatus,
        decision.snapshotReason,
        decision.proposedAction,
        decision.finalAction,
        decision.sellHbar ? 1 : 0,
        decision.amountUsd,
        decision.reason,
        JSON.stringify(decision.clampReasons),
        decision.executedTxId,
      );
      return Number(info.lastInsertRowid);
    },

    getRecentShadowDecisions,

    getRolling24hTradeUsd(nowSec?: number): number {
      const effectiveNow = nowSec ?? nowUnixSec();
      const windowStart = effectiveNow - ROLLING_WINDOW_SEC;
      const row = stmtGetRolling24hTradeUsd.get(windowStart, effectiveNow);
      return roundUsd(row?.total ?? 0);
    },

    getLastExecutedTradeTs(): number | null {
      const row = stmtGetLastExecutedTradeTs.get();
      return row?.last_ts ?? null;
    },

    recordExecutedTradeUsd(ts: number, amountUsd: number, txId: string): void {
      stmtRecordExecutedTrade.run(ts, amountUsd, txId);
    },

    getLedgerSummary(opts: {
      network: HederaNetwork;
      hcsTopicId: string | null;
      guardAddress: string | null;
      traderAccountId: string | null;
      runwayDays: number | null;
    }): LedgerSummary {
      const latest = getLatestSnapshot();
      const latestPrice = latest ? Number(latest.oracle.priceUsdc) : null;
      const normalizedTrader = opts.traderAccountId?.trim() ?? null;

      const payments = stmtAllUsedPayments.all();
      let revenueUsd = 0;
      let externalRevenueUsd = 0;
      let externalPaymentCount = 0;

      for (const payment of payments) {
        const usd = paymentAmountToUsd(payment.amount_raw, payment.asset, latestPrice);
        revenueUsd += usd;
        const isSelfTrader =
          normalizedTrader !== null &&
          payment.payer.trim().toLowerCase() === normalizedTrader.toLowerCase();
        if (payment.is_external_payer === 1 && !isSelfTrader) {
          externalRevenueUsd += usd;
          externalPaymentCount += 1;
        }
      }

      const costRows = stmtCostOutboxRows.all();
      let costUsd = 0;
      for (const costRow of costRows) {
        costUsd += extractCostUsd(parseJsonObject(costRow.payload_json), latestPrice);
      }

      const recentRows = stmtRecentOutboxRows.all(50);
      const recentEvents = recentRows.map((row) => {
        const payload = parseJsonObject(row.payload_json);
        const ts = typeof payload.ts === 'number' ? payload.ts : row.created_at;
        return {
          id: row.id,
          type: row.type as HcsMessageType,
          ts,
          status: row.status as 'pending' | 'sent' | 'failed',
          hcsSequence: row.hcs_sequence,
          txId: row.tx_id,
          hashScanUrl: row.tx_id ? hashScanTxUrl(opts.network, row.tx_id) : null,
          payload,
        };
      });

      const roundedRevenue = roundUsd(revenueUsd);
      const roundedExternalRevenue = roundUsd(externalRevenueUsd);
      const roundedCost = roundUsd(costUsd);

      return {
        network: opts.network,
        hcsTopicId: opts.hcsTopicId,
        hcsTopicUrl: opts.hcsTopicId
          ? hashScanTopicUrl(opts.network, opts.hcsTopicId)
          : null,
        guardAddress: opts.guardAddress,
        guardHashScanUrl: opts.guardAddress
          ? hashScanContractUrl(opts.network, opts.guardAddress)
          : null,
        traderAccountId: opts.traderAccountId,
        revenueUsd: roundedRevenue,
        externalRevenueUsd: roundedExternalRevenue,
        externalPaymentCount,
        totalPaymentCount: payments.length,
        costUsd: roundedCost,
        netUsd: roundUsd(roundedRevenue - roundedCost),
        runwayDays: opts.runwayDays,
        recentEvents,
        shadowDecisions: getRecentShadowDecisions(50),
      };
    },

    close(): void {
      db.close();
    },
  };
}
