import {
  Client,
  PrivateKey,
  TopicMessageSubmitTransaction,
} from '@hiero-ledger/sdk';
import type {
  HcsMessageType,
  HederaNetwork,
  IAssayStore,
} from '../types.js';

export const HCS_MAX_MESSAGE_BYTES = 1024;

export interface HcsSubmitResult {
  sequenceNumber: number | null;
  txId: string;
}

export interface HcsPublisher {
  submitMessage(topicId: string, message: string): Promise<HcsSubmitResult>;
  close?(): void;
}

export interface HederaHcsPublisherOptions {
  network: HederaNetwork;
  accountId: string;
  privateKey: string;
}

export interface DrainHcsOutboxOptions {
  store: IAssayStore;
  topicId: string;
  publisher: HcsPublisher;
  maxBatch?: number;
  nowSec?: number;
}

export interface DrainHcsOutboxResult {
  processed: number;
  sent: number;
  failed: number;
  errors: Array<{ id: number; error: string }>;
}

export interface NonBlockingOutboxDrainer {
  trigger(): void;
  flush(): Promise<DrainHcsOutboxResult | null>;
}

const RAW_HEX_KEY_REGEX = /^(?:0x)?([0-9a-fA-F]{64})$/;

export function parseHederaPrivateKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  const hexMatch = RAW_HEX_KEY_REGEX.exec(trimmed);
  if (hexMatch?.[1]) {
    return PrivateKey.fromStringECDSA(hexMatch[1]);
  }
  try {
    return PrivateKey.fromStringDer(trimmed);
  } catch {
    try {
      return PrivateKey.fromStringECDSA(trimmed);
    } catch {
      return PrivateKey.fromStringED25519(trimmed);
    }
  }
}

export function createHederaHcsPublisher(
  opts: HederaHcsPublisherOptions,
): HcsPublisher {
  const client =
    opts.network === 'mainnet' ? Client.forMainnet() : Client.forTestnet();
  const key = parseHederaPrivateKey(opts.privateKey);
  client.setOperator(opts.accountId.trim(), key);

  return {
    async submitMessage(topicId: string, message: string): Promise<HcsSubmitResult> {
      const byteLength = Buffer.byteLength(message, 'utf8');
      if (byteLength > HCS_MAX_MESSAGE_BYTES) {
        throw new Error(
          `HCS message exceeds ${HCS_MAX_MESSAGE_BYTES}-byte limit (${byteLength} bytes)`,
        );
      }

      const txResponse = await new TopicMessageSubmitTransaction()
        .setTopicId(topicId)
        .setMessage(message)
        .execute(client);

      const receipt = await txResponse.getReceipt(client);
      const sequenceNumber =
        receipt.topicSequenceNumber != null
          ? Number(receipt.topicSequenceNumber.toString())
          : null;

      return {
        sequenceNumber,
        txId: txResponse.transactionId.toString(),
      };
    },

    close(): void {
      client.close();
    },
  };
}

export function truncateUtf8(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) {
    return value;
  }

  const ellipsis = maxBytes >= 3 ? '...' : '';
  const targetBytes = Math.max(0, maxBytes - Buffer.byteLength(ellipsis, 'utf8'));
  let result = '';
  let usedBytes = 0;

  for (const ch of value) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (usedBytes + chBytes > targetBytes) {
      break;
    }
    result += ch;
    usedBytes += chBytes;
  }

  return result + ellipsis;
}

function shrinkStringFieldToFit(
  envelope: Record<string, unknown>,
  field: string,
  maxBytes: number,
): string {
  let serialized = JSON.stringify(envelope);
  const current = envelope[field];
  if (typeof current !== 'string') {
    return serialized;
  }

  let excess = Buffer.byteLength(serialized, 'utf8') - maxBytes;
  if (excess <= 0) {
    return serialized;
  }

  let budget = Math.max(0, Buffer.byteLength(current, 'utf8') - excess);
  for (let i = 0; i < 8 && excess > 0; i += 1) {
    envelope[field] = truncateUtf8(current, budget);
    serialized = JSON.stringify(envelope);
    excess = Buffer.byteLength(serialized, 'utf8') - maxBytes;
    if (excess > 0) {
      budget = Math.max(0, budget - excess - 4);
    }
  }

  return serialized;
}

export function fitHcsMessageToLimit(
  type: HcsMessageType,
  payloadJson: string,
  maxBytes: number = HCS_MAX_MESSAGE_BYTES,
  outboxId?: number,
): string {
  let parsed: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(payloadJson);
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      parsed = raw as Record<string, unknown>;
    } else {
      parsed = { data: raw };
    }
  } catch {
    parsed = { reason: payloadJson };
  }

  const envelope: Record<string, unknown> = {
    v: 1,
    ...(outboxId !== undefined ? { outboxId } : {}),
    ...parsed,
    type,
  };

  let serialized = JSON.stringify(envelope);
  if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
    return serialized;
  }

  // 1. Prioritize safely truncating the human-readable reason field first
  serialized = shrinkStringFieldToFit(envelope, 'reason', maxBytes);
  if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
    return serialized;
  }

  // 2. Truncate secondary verbose string fields if still over limit
  const secondaryFields = ['error', 'note', 'sourceUrl', 'description', 'payee', 'payer'];
  for (const field of secondaryFields) {
    if (field in envelope) {
      serialized = shrinkStringFieldToFit(envelope, field, maxBytes);
      if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
        return serialized;
      }
    }
  }

  // 3. Drop verbose auxiliary fields and mark truncated
  const droppable = ['clampReasons', 'untrustedBody', 'details', 'meta'];
  for (const field of droppable) {
    if (field in envelope) {
      delete envelope[field];
      envelope.truncated = true;
      serialized = JSON.stringify(envelope);
      if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
        return serialized;
      }
    }
  }

  // 4. Truncate any remaining long string values
  for (const [key, value] of Object.entries(envelope)) {
    if (key !== 'type' && typeof value === 'string' && value.length > 32) {
      serialized = shrinkStringFieldToFit(envelope, key, maxBytes);
      if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
        return serialized;
      }
    }
  }

  // 5. Minimal guaranteed-bounded fallback envelope
  const minimal: Record<string, unknown> = {
    v: 1,
    ...(outboxId !== undefined ? { outboxId } : {}),
    type,
    ts: typeof envelope.ts === 'number' ? envelope.ts : Math.floor(Date.now() / 1000),
    truncated: true,
  };
  if (typeof envelope.snapshotId === 'string') {
    minimal.snapshotId = truncateUtf8(envelope.snapshotId, 64);
  }
  if (typeof envelope.digest === 'string') {
    minimal.digest = truncateUtf8(envelope.digest, 128);
  }
  if (typeof envelope.txHash === 'string') {
    minimal.txHash = truncateUtf8(envelope.txHash, 128);
  }
  return JSON.stringify(minimal);
}

export async function drainHcsOutbox(
  opts: DrainHcsOutboxOptions,
): Promise<DrainHcsOutboxResult> {
  const { store, topicId, publisher, maxBatch = 20, nowSec } = opts;
  const rows = store.getPendingHcs(maxBatch, nowSec);

  let sent = 0;
  let failed = 0;
  const errors: Array<{ id: number; error: string }> = [];

  for (const row of rows) {
    const message = fitHcsMessageToLimit(
      row.type,
      row.payloadJson,
      HCS_MAX_MESSAGE_BYTES,
      row.id,
    );
    try {
      const result = await publisher.submitMessage(topicId, message);
      store.markHcsSent(row.id, result.sequenceNumber, result.txId);
      sent += 1;
    } catch (error) {
      store.markHcsFailed(row.id, nowSec);
      failed += 1;
      errors.push({
        id: row.id,
        error: error instanceof Error ? error.message : String(error),
      });
      // Preserve strict FIFO sequence order on HCS: stop batch on first failure
      break;
    }
  }

  return {
    processed: sent + failed,
    sent,
    failed,
    errors,
  };
}

export function createNonBlockingOutboxDrainer(opts: {
  store: IAssayStore;
  topicId: string | null;
  publisher: HcsPublisher | null;
  maxBatch?: number;
  onError?: (err: unknown) => void;
}): NonBlockingOutboxDrainer {
  let inFlight: Promise<DrainHcsOutboxResult | null> | null = null;
  let retrigger = false;

  const run = async (): Promise<DrainHcsOutboxResult | null> => {
    if (!opts.topicId || !opts.publisher) {
      return null;
    }
    let lastResult: DrainHcsOutboxResult | null = null;
    do {
      retrigger = false;
      try {
        lastResult = await drainHcsOutbox({
          store: opts.store,
          topicId: opts.topicId,
          publisher: opts.publisher,
          maxBatch: opts.maxBatch,
        });
      } catch (error) {
        opts.onError?.(error);
      }
    } while (retrigger);
    return lastResult;
  };

  return {
    trigger(): void {
      if (!opts.topicId || !opts.publisher) {
        return;
      }
      if (inFlight) {
        retrigger = true;
        return;
      }
      queueMicrotask(() => {
        if (inFlight) {
          retrigger = true;
          return;
        }
        inFlight = run().finally(() => {
          inFlight = null;
        });
      });
    },

    async flush(): Promise<DrainHcsOutboxResult | null> {
      if (!opts.topicId || !opts.publisher) {
        return null;
      }
      if (inFlight) {
        retrigger = true;
        return inFlight;
      }
      inFlight = run().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}
