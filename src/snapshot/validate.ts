import { EVM_ADDRESS_REGEX } from '../config.js';
import type { SignedSnapshot, VerdictStatus } from '../types.js';

const HEX_DATA_REGEX = /^0x[0-9a-fA-F]+$/;
const DIGEST_REGEX = /^0x[0-9a-fA-F]{64}$/;
const DECIMAL_INT_REGEX = /^-?\d+$/;
const VALID_STATUSES = new Set<VerdictStatus>(['ok', 'warn', 'halt']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertNonEmptyString(
  obj: Record<string, unknown>,
  field: string,
  contextLabel: string,
): string {
  const value = obj[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${contextLabel} missing or invalid string field "${field}"`);
  }
  return value;
}

function assertFiniteNumber(
  obj: Record<string, unknown>,
  field: string,
  contextLabel: string,
): number {
  const value = obj[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${contextLabel} missing or invalid numeric field "${field}"`);
  }
  return value;
}

function assertChainlinkReading(value: unknown, label: string, contextLabel: string): void {
  if (!isPlainRecord(value)) {
    throw new Error(`${contextLabel} missing or invalid object "${label}"`);
  }
  const roundId = assertNonEmptyString(value, 'roundId', `${contextLabel} (${label})`);
  if (!DECIMAL_INT_REGEX.test(roundId)) {
    throw new Error(`${contextLabel} invalid ${label}.roundId "${roundId}"`);
  }
  const answer = assertNonEmptyString(value, 'answer', `${contextLabel} (${label})`);
  if (!DECIMAL_INT_REGEX.test(answer)) {
    throw new Error(`${contextLabel} invalid ${label}.answer "${answer}"`);
  }
  assertFiniteNumber(value, 'updatedAt', `${contextLabel} (${label})`);
}

/**
 * Validates that an untrusted JSON payload conforms to the SignedSnapshot contract
 * required for EIP-712 verification, historical replay, and policy evaluation.
 */
export function assertValidSignedSnapshot(
  value: unknown,
  errorPrefix: string,
): SignedSnapshot {
  if (!isPlainRecord(value)) {
    throw new Error(`${errorPrefix} Snapshot payload must be a JSON object`);
  }

  assertNonEmptyString(value, 'id', errorPrefix);
  assertFiniteNumber(value, 'v', errorPrefix);
  assertNonEmptyString(value, 'asset', errorPrefix);
  const ts = assertFiniteNumber(value, 'ts', errorPrefix);
  if (ts <= 0) {
    throw new Error(`${errorPrefix} Snapshot field "ts" must be a positive timestamp`);
  }

  const status = assertNonEmptyString(value, 'status', errorPrefix);
  if (!VALID_STATUSES.has(status as VerdictStatus)) {
    throw new Error(
      `${errorPrefix} Snapshot field "status" must be ok|warn|halt, got "${status}"`,
    );
  }

  assertNonEmptyString(value, 'reason', errorPrefix);
  assertNonEmptyString(value, 'policy', errorPrefix);

  const oracle = value.oracle;
  if (!isPlainRecord(oracle)) {
    throw new Error(`${errorPrefix} Missing or invalid object field "oracle"`);
  }
  assertNonEmptyString(oracle, 'priceUsdc', `${errorPrefix} (oracle)`);
  assertChainlinkReading(oracle.hbarUsd, 'oracle.hbarUsd', errorPrefix);
  assertChainlinkReading(oracle.usdcUsd, 'oracle.usdcUsd', errorPrefix);

  const pool = value.pool;
  if (!isPlainRecord(pool)) {
    throw new Error(`${errorPrefix} Missing or invalid object field "pool"`);
  }
  assertNonEmptyString(pool, 'id', `${errorPrefix} (pool)`);
  assertFiniteNumber(pool, 'block', `${errorPrefix} (pool)`);
  assertFiniteNumber(pool, 'windowSec', `${errorPrefix} (pool)`);
  assertFiniteNumber(pool, 'meanTick', `${errorPrefix} (pool)`);
  assertNonEmptyString(pool, 'twap', `${errorPrefix} (pool)`);
  assertNonEmptyString(pool, 'spot', `${errorPrefix} (pool)`);

  if (value.third !== null && value.third !== undefined) {
    if (!isPlainRecord(value.third)) {
      throw new Error(`${errorPrefix} Invalid object field "third"`);
    }
    assertNonEmptyString(value.third, 'source', `${errorPrefix} (third)`);
    assertNonEmptyString(value.third, 'price', `${errorPrefix} (third)`);
    assertFiniteNumber(value.third, 'time', `${errorPrefix} (third)`);
  }

  const gapBps = value.gapBps;
  if (!isPlainRecord(gapBps)) {
    throw new Error(`${errorPrefix} Missing or invalid object field "gapBps"`);
  }
  assertFiniteNumber(gapBps, 'oraclePool', `${errorPrefix} (gapBps)`);
  if (
    gapBps.oracleThird !== null &&
    (typeof gapBps.oracleThird !== 'number' || !Number.isFinite(gapBps.oracleThird))
  ) {
    throw new Error(`${errorPrefix} Invalid gapBps.oracleThird field`);
  }
  if (
    gapBps.poolThird !== null &&
    (typeof gapBps.poolThird !== 'number' || !Number.isFinite(gapBps.poolThird))
  ) {
    throw new Error(`${errorPrefix} Invalid gapBps.poolThird field`);
  }

  const sig = assertNonEmptyString(value, 'sig', errorPrefix);
  if (!HEX_DATA_REGEX.test(sig)) {
    throw new Error(`${errorPrefix} Snapshot field "sig" must be 0x-prefixed hex`);
  }

  const signer = assertNonEmptyString(value, 'signer', errorPrefix);
  if (!EVM_ADDRESS_REGEX.test(signer)) {
    throw new Error(`${errorPrefix} Snapshot field "signer" must be a valid EVM address`);
  }

  const digest = assertNonEmptyString(value, 'digest', errorPrefix);
  if (!DIGEST_REGEX.test(digest)) {
    throw new Error(`${errorPrefix} Snapshot field "digest" must be a 32-byte 0x hex hash`);
  }

  return value as unknown as SignedSnapshot;
}

export function validateSignedSnapshot(
  value: unknown,
  errorPrefix: string = 'Invalid snapshot:',
): { ok: true; snapshot: SignedSnapshot } | { ok: false; error: string } {
  try {
    return { ok: true, snapshot: assertValidSignedSnapshot(value, errorPrefix) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function isValidSignedSnapshot(value: unknown): value is SignedSnapshot {
  return validateSignedSnapshot(value).ok;
}
