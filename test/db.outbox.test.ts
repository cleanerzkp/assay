import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssayStore } from '../src/db/index.js';
import {
  HCS_MAX_MESSAGE_BYTES,
  drainHcsOutbox,
  fitHcsMessageToLimit,
  type HcsPublisher,
} from '../src/hcs/index.js';
import type { IAssayStore, SignedSnapshot } from '../src/types.js';

function makeSnapshot(overrides: {
  id: string;
  ts: number;
  status?: 'ok' | 'warn' | 'halt';
  reason?: SignedSnapshot['reason'];
  priceUsdc?: string;
}): SignedSnapshot {
  const price = overrides.priceUsdc ?? '0.05274889';
  return {
    v: 2,
    id: overrides.id,
    asset: 'HBAR',
    ts: overrides.ts,
    status: overrides.status ?? 'ok',
    reason: overrides.reason ?? 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: {
        roundId: '18446744073709551617',
        answer: '5274889',
        updatedAt: overrides.ts - 60,
      },
      usdcUsd: {
        roundId: '18446744073709551618',
        answer: '100000000',
        updatedAt: overrides.ts - 120,
      },
      priceUsdc: price,
    },
    pool: {
      id: '0.0.3964804',
      block: 70_000_000,
      windowSec: 1800,
      meanTick: 75490,
      twap: price,
      spot: price,
      spotTick: 75490,
    },
    third: null,
    gapBps: {
      oraclePool: 12,
      oracleThird: null,
      poolThird: null,
    },
    sig: '0x111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111b',
    signer: '0x1111111111111111111111111111111111111111',
    digest: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  };
}

describe('SQLite store and HCS outbox', () => {
  let store: IAssayStore | null = null;

  afterEach(() => {
    store?.close();
    store = null;
  });

  it('generates monotonic snapshot IDs and stores/retrieves snapshots', () => {
    store = createAssayStore(':memory:');
    expect(store.nextSnapshotId()).toBe('assay-000001');
    expect(store.nextSnapshotId()).toBe('assay-000002');
    expect(store.nextSnapshotId()).toBe('assay-000003');

    const snap1 = makeSnapshot({ id: 'assay-000001', ts: 1_700_000_000 });
    const snap2 = makeSnapshot({ id: 'assay-000002', ts: 1_700_000_300 });
    store.saveSnapshot(snap1);
    store.saveSnapshot(snap2);

    expect(store.getSnapshotById('assay-000001')?.ts).toBe(1_700_000_000);
    expect(store.getSnapshotById('assay-999999')).toBeNull();
    expect(store.getLatestSnapshot()?.id).toBe('assay-000002');
  });

  it('atomically marks payment IDs single-use and rejects replays', () => {
    store = createAssayStore(':memory:');
    const payment = {
      paymentId: 'pay_unique_tx_001',
      payer: '0.0.900001',
      amountRaw: '10000',
      asset: '0.0.456858',
      txHash: '0.0.900001@1700000000.000000000',
      snapshotId: 'assay-000001',
      isExternalPayer: true,
      usedAt: 1_700_000_100,
    };

    expect(store.hasUsedPayment(payment.paymentId)).toBe(false);
    expect(store.markPaymentUsed(payment)).toBe(true);
    expect(store.hasUsedPayment(payment.paymentId)).toBe(true);

    // Duplicate/replay attempt must return false and not double-count revenue
    expect(store.markPaymentUsed(payment)).toBe(false);

    const summary = store.getLedgerSummary({
      network: 'mainnet',
      hcsTopicId: '0.0.777777',
      guardAddress: null,
      traderAccountId: '0.0.500001',
      runwayDays: 14,
    });
    expect(summary.totalPaymentCount).toBe(1);
    expect(summary.externalPaymentCount).toBe(1);
    expect(summary.revenueUsd).toBe(0.01);
  });

  it('selects newest snapshot >= 5m old for preview, with cold-start fallback marked historical', () => {
    store = createAssayStore(':memory:');
    expect(store.getPreviewSnapshot(300, 1_700_000_500)).toBeNull();

    // Cold-start: only one recent snapshot (50s old) -> must still return it marked historical
    const recent = makeSnapshot({ id: 'assay-000001', ts: 1_700_000_450 });
    store.saveSnapshot(recent);

    const coldPreview = store.getPreviewSnapshot(300, 1_700_000_500);
    expect(coldPreview).not.toBeNull();
    expect(coldPreview?.id).toBe('assay-000001');
    expect(coldPreview?.historical).toBe(true);

    // Add older and newer snapshots to test 5-minute cutoff selection
    store.saveSnapshot(makeSnapshot({ id: 'assay-000002', ts: 1_700_000_100 }));
    store.saveSnapshot(makeSnapshot({ id: 'assay-000003', ts: 1_700_000_200 }));
    store.saveSnapshot(makeSnapshot({ id: 'assay-000004', ts: 1_700_000_480 }));

    // At now=1_700_000_500, cutoff is 1_700_000_200 -> newest <= cutoff is assay-000003
    const delayedPreview = store.getPreviewSnapshot(300, 1_700_000_500);
    expect(delayedPreview?.id).toBe('assay-000003');
    expect(delayedPreview?.historical).toBe(true);
  });

  it('drains HCS outbox, retries transient errors, marks failed at 5 tries without losing row, and enforces 1024-byte UTF-8 cap', async () => {
    store = createAssayStore(':memory:');

    const longReason = `Disagreement detected ⚖️ ${'Zażółć gęślą jaźń '.repeat(120)}`;
    const revId = store.enqueueHcs('rev', {
      ts: 1_700_000_100,
      payer: '0.0.999999',
      amountRaw: '10000',
      asset: '0.0.456858',
      txHash: '0.0.999999@1700000100.000',
      digest: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    });
    const decisionId = store.enqueueHcs('decision', {
      ts: 1_700_000_101,
      snapshotId: 'assay-000001',
      action: 'hold',
      reason: longReason,
    });

    const submittedMessages: string[] = [];
    const okPublisher: HcsPublisher = {
      submitMessage: vi.fn(async (_topicId: string, msg: string) => {
        submittedMessages.push(msg);
        return {
          sequenceNumber: submittedMessages.length,
          txId: `0.0.500001@170000010${submittedMessages.length}.000`,
        };
      }),
    };

    const drainRes = await drainHcsOutbox({
      store,
      topicId: '0.0.888888',
      publisher: okPublisher,
      maxBatch: 10,
    });

    expect(drainRes.processed).toBe(2);
    expect(drainRes.sent).toBe(2);
    expect(drainRes.failed).toBe(0);
    expect(store.getPendingHcs()).toHaveLength(0);
    expect(submittedMessages).toHaveLength(2);

    // Every submitted HCS message must fit within 1,024 UTF-8 bytes and remain valid JSON
    for (const msg of submittedMessages) {
      expect(Buffer.byteLength(msg, 'utf8')).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);
      expect(() => JSON.parse(msg)).not.toThrow();
    }
    const parsedDecision = JSON.parse(submittedMessages[1] ?? '{}') as Record<string, unknown>;
    expect(parsedDecision.type).toBe('decision');
    expect(parsedDecision.snapshotId).toBe('assay-000001');

    // Direct helper check for extreme multi-byte payloads
    const bounded = fitHcsMessageToLimit(
      'decision',
      JSON.stringify({ ts: 1, reason: '🔥'.repeat(600), clampReasons: ['A', 'B'] }),
    );
    expect(Buffer.byteLength(bounded, 'utf8')).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);
    expect(() => JSON.parse(bounded)).not.toThrow();

    // Retry and 5-attempt failure transition without losing the row
    const failRowId = store.enqueueHcs('beat', {
      ts: 1_700_000_200,
      runwayDays: 12,
    });
    const failingPublisher: HcsPublisher = {
      submitMessage: vi.fn(async () => {
        throw new Error('HCS consensus node timeout');
      }),
    };

    let retryClock = 1_700_000_300;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await drainHcsOutbox({
        store,
        topicId: '0.0.888888',
        publisher: failingPublisher,
        nowSec: retryClock,
      });
      expect(res.failed).toBe(1);
      retryClock += 1_000;
      const pending = store.getPendingHcs(20, retryClock);
      expect(pending).toHaveLength(1);
      expect(pending[0]?.id).toBe(failRowId);
      expect(pending[0]?.attempts).toBe(attempt);
      expect(pending[0]?.status).toBe('pending');
    }

    // 5th failure transitions ephemeral 'beat' row to 'failed' and keeps it in ledger audit history
    const fifthRes = await drainHcsOutbox({
      store,
      topicId: '0.0.888888',
      publisher: failingPublisher,
      nowSec: retryClock,
    });
    expect(fifthRes.failed).toBe(1);
    expect(store.getPendingHcs(20, retryClock + 10_000)).toHaveLength(0);

    const summary = store.getLedgerSummary({
      network: 'mainnet',
      hcsTopicId: '0.0.888888',
      guardAddress: null,
      traderAccountId: '0.0.500001',
      runwayDays: 12,
    });
    const failedEvent = summary.recentEvents.find((ev) => ev.id === failRowId);
    expect(failedEvent).toBeDefined();
    expect(failedEvent?.status).toBe('failed');
    expect(summary.recentEvents.some((ev) => ev.id === revId && ev.status === 'sent')).toBe(true);
    expect(summary.recentEvents.some((ev) => ev.id === decisionId && ev.status === 'sent')).toBe(
      true,
    );
  });

  it('splits external vs self-payer revenue, subtracts costs, and computes rolling 24h trade totals', () => {
    store = createAssayStore(':memory:');
    const traderAccountId = '0.0.500001';

    // External $0.01 (ok)
    store.markPaymentUsed({
      paymentId: 'pay_ext_1',
      payer: '0.0.910001',
      amountRaw: '10000',
      asset: '0.0.456858',
      txHash: 'tx-ext-1',
      snapshotId: 'assay-000001',
      isExternalPayer: true,
      usedAt: 1_700_000_010,
    });
    // External $0.02 (warn)
    store.markPaymentUsed({
      paymentId: 'pay_ext_2',
      payer: '0.0.910002',
      amountRaw: '20000',
      asset: '0.0.456858',
      txHash: 'tx-ext-2',
      snapshotId: 'assay-000002',
      isExternalPayer: true,
      usedAt: 1_700_000_020,
    });
    // Local test buyer (excluded from external revenue)
    store.markPaymentUsed({
      paymentId: 'pay_test_buyer',
      payer: '0.0.920001',
      amountRaw: '10000',
      asset: '0.0.456858',
      txHash: 'tx-test-1',
      snapshotId: 'assay-000003',
      isExternalPayer: false,
      usedAt: 1_700_000_030,
    });
    // Self-trader payment (always excluded from external revenue even if flag mistakenly true)
    store.markPaymentUsed({
      paymentId: 'pay_self_trader',
      payer: traderAccountId,
      amountRaw: '10000',
      asset: '0.0.456858',
      txHash: 'tx-self-1',
      snapshotId: 'assay-000004',
      isExternalPayer: true,
      usedAt: 1_700_000_040,
    });

    // Bought input cost ($0.01)
    const costOutboxId = store.enqueueHcs('cost', {
      ts: 1_700_000_050,
      payee: 'partner-agent',
      amountUsd: 0.01,
      txHash: 'tx-cost-1',
    });

    // Shadow decision
    store.recordShadowDecision({
      ts: 1_700_000_060,
      snapshotId: 'assay-000004',
      snapshotStatus: 'warn',
      snapshotReason: 'TWAP_LAG',
      proposedAction: 'rebalance',
      finalAction: 'hold',
      sellHbar: true,
      amountUsd: 5,
      reason: 'TWAP lagging spot',
      clampReasons: ['SNAPSHOT_NOT_OK'],
      executedTxId: null,
    });

    const summary = store.getLedgerSummary({
      network: 'mainnet',
      hcsTopicId: '0.0.777777',
      guardAddress: '0x0000000000000000000000000000000000123456',
      traderAccountId,
      runwayDays: 21,
    });

    expect(summary.totalPaymentCount).toBe(4);
    expect(summary.externalPaymentCount).toBe(2);
    expect(summary.revenueUsd).toBe(0.05);
    expect(summary.externalRevenueUsd).toBe(0.03);
    expect(summary.costUsd).toBe(0.01);
    expect(summary.netUsd).toBe(0.04);
    expect(summary.runwayDays).toBe(21);
    expect(summary.hcsTopicUrl).toBe('https://hashscan.io/mainnet/topic/0.0.777777');
    expect(summary.guardHashScanUrl).toBe(
      'https://hashscan.io/mainnet/contract/0x0000000000000000000000000000000000123456',
    );
    expect(summary.shadowDecisions).toHaveLength(1);
    expect(summary.shadowDecisions[0]?.finalAction).toBe('hold');

    // Rolling 24-hour trade total (no UTC midnight reset loophole)
    const baseTs = 1_700_000_000;
    store.recordExecutedTradeUsd(baseTs, 10, 'tx-trade-1');
    store.recordExecutedTradeUsd(baseTs + 43_200, 8, 'tx-trade-2');
    store.recordExecutedTradeUsd(baseTs + 86_400, 7, 'tx-trade-3');

    // 1 second before baseTs expires: baseTs ($10) + baseTs+43200 ($8) = $18
    expect(store.getRolling24hTradeUsd(baseTs + 86_399)).toBe(18);
    // At exact 24h boundary: baseTs has aged out; remaining = $8 + $7 = $15
    expect(store.getRolling24hTradeUsd(baseTs + 86_400)).toBe(15);

    // Strict FIFO prefix: if a non-head row is in backoff, later rows must not overtake it
    const headReadyId = store.enqueueHcs('rev', { ts: baseTs + 100 });
    const midBackoffId = store.enqueueHcs('rev', { ts: baseTs + 101 });
    const tailReadyId = store.enqueueHcs('rev', { ts: baseTs + 102 });
    store.markHcsFailed(midBackoffId, baseTs + 101);
    const pendingPrefix = store.getPendingHcs(10, baseTs + 102);
    expect(pendingPrefix.map((r) => r.id)).toEqual([costOutboxId, headReadyId]);
    expect(pendingPrefix.some((r) => r.id === tailReadyId)).toBe(false);
  });
});
