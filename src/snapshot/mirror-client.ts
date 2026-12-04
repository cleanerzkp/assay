import { decodeErrorResult, parseAbi, type Address, type Hex } from 'viem';
import type { IMirrorNodeClient } from '../types.js';

const DEFAULT_CACHE_TTL_MS = 10_000;
const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_DELAY_MS = 150;
const MAX_RETRY_DELAY_MS = 3_000;
const MAX_CACHE_ENTRIES = 512;

const HEX_REGEX = /^0x[0-9a-fA-F]*$/;

const STANDARD_REVERT_ABI = parseAbi([
  'error Error(string reason)',
  'error Panic(uint256 code)',
]);

export type MirrorNodeErrorCode =
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'REVERT'
  | 'MALFORMED_RESPONSE'
  | 'NETWORK_ERROR';

export class MirrorNodeError extends Error {
  readonly code: MirrorNodeErrorCode;
  readonly status: number | undefined;
  readonly revertData: Hex | undefined;

  constructor(
    code: MirrorNodeErrorCode,
    message: string,
    opts?: { status?: number; revertData?: Hex; cause?: unknown },
  ) {
    super(message, opts?.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'MirrorNodeError';
    this.code = code;
    this.status = opts?.status;
    this.revertData = opts?.revertData;
  }
}

export interface MirrorNodeClientOptions {
  cacheTtlMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fetchFn?: typeof fetch;
}

interface CacheEntry {
  value: Hex;
  expiresAt: number;
}

interface MirrorStatusMessage {
  message?: unknown;
  detail?: unknown;
  data?: unknown;
}

interface MirrorErrorEnvelope {
  _status?: {
    messages?: unknown;
  };
}

function isHexString(value: unknown): value is Hex {
  return typeof value === 'string' && HEX_REGEX.test(value);
}

function isNonEmptyHex(value: unknown): value is Hex {
  return isHexString(value) && value.length > 2;
}

function decodeStandardRevert(data: Hex): string | null {
  try {
    const decoded = decodeErrorResult({
      abi: STANDARD_REVERT_ABI,
      data,
    });
    if (decoded.errorName === 'Error') {
      const reason = decoded.args?.[0];
      if (typeof reason === 'string') return `Error(${reason})`;
    }
    if (decoded.errorName === 'Panic') {
      const code = decoded.args?.[0];
      if (typeof code === 'bigint') return `Panic(0x${code.toString(16)})`;
    }
    return null;
  } catch {
    return null;
  }
}

function extractMirrorRevert(rawText: string): { summary: string; revertData?: Hex } {
  try {
    const parsed = JSON.parse(rawText) as MirrorErrorEnvelope;
    const messages = parsed._status?.messages;
    if (Array.isArray(messages) && messages.length > 0) {
      const first = messages[0] as MirrorStatusMessage | undefined;
      const msg = typeof first?.message === 'string' ? first.message : 'CONTRACT_REVERT_EXECUTED';
      const detail = typeof first?.detail === 'string' && first.detail.length > 0 ? first.detail : null;
      const rawData = isNonEmptyHex(first?.data)
        ? first.data
        : detail && isNonEmptyHex(detail)
          ? detail
          : undefined;

      const decoded = rawData ? decodeStandardRevert(rawData) : null;
      const parts = [msg];
      if (decoded) {
        parts.push(decoded);
      } else if (detail && detail !== msg) {
        parts.push(detail);
      } else if (rawData) {
        parts.push(rawData);
      }
      return {
        summary: parts.join(': '),
        ...(rawData ? { revertData: rawData } : {}),
      };
    }
  } catch {
    // Fall through to plain text summary
  }
  const trimmed = rawText.trim();
  return { summary: trimmed.length > 0 ? trimmed.slice(0, 300) : 'Mirror Node contract call reverted' };
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), MAX_RETRY_DELAY_MS);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), MAX_RETRY_DELAY_MS);
  }
  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'TimeoutError' || err.name === 'AbortError')
  );
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Creates an explicit, cached, timeout- and retry-bounded Hedera Mirror Node adapter. */
export function createMirrorNodeClient(
  baseUrl: string,
  opts: MirrorNodeClientOptions = {},
): IMirrorNodeClient {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  const cacheTtlMs = opts.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(0, opts.maxRetries ?? DEFAULT_MAX_RETRIES);
  const retryBaseDelayMs = opts.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const fetchFn: typeof fetch = opts.fetchFn ?? globalThis.fetch;

  const readCache = new Map<string, CacheEntry>();

  function getCached(key: string): Hex | null {
    if (cacheTtlMs <= 0) return null;
    const entry = readCache.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      readCache.delete(key);
      return null;
    }
    return entry.value;
  }

  function setCached(key: string, value: Hex): void {
    if (cacheTtlMs <= 0) return;
    if (readCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = readCache.keys().next().value;
      if (oldestKey !== undefined) {
        readCache.delete(oldestKey);
      }
    }
    readCache.set(key, { value, expiresAt: Date.now() + cacheTtlMs });
  }

  async function fetchWithRetry(
    url: string,
    init: Omit<RequestInit, 'signal'>,
  ): Promise<Response> {
    let lastError: MirrorNodeError | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetchFn(url, {
          ...init,
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (isRetryableStatus(res.status) && attempt < maxRetries) {
          const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
          const backoff = Math.min(retryBaseDelayMs * 2 ** attempt, MAX_RETRY_DELAY_MS);
          await sleep(retryAfter ?? backoff);
          continue;
        }

        return res;
      } catch (err) {
        const code: MirrorNodeErrorCode = isTimeoutError(err) ? 'TIMEOUT' : 'NETWORK_ERROR';
        const detail = err instanceof Error ? err.message : String(err);
        lastError = new MirrorNodeError(
          code,
          `Mirror Node request failed (${code}): ${detail}`,
          { cause: err },
        );

        if (attempt < maxRetries) {
          const backoff = Math.min(retryBaseDelayMs * 2 ** attempt, MAX_RETRY_DELAY_MS);
          await sleep(backoff);
          continue;
        }
      }
    }

    throw lastError ?? new MirrorNodeError('NETWORK_ERROR', 'Mirror Node request failed');
  }

  async function ethCall(to: Address, data: Hex, blockNumber?: number): Promise<Hex> {
    if (blockNumber !== undefined && (!Number.isInteger(blockNumber) || blockNumber < 0)) {
      throw new RangeError(`blockNumber must be a non-negative integer, got ${blockNumber}`);
    }

    const cacheKey =
      blockNumber === undefined
        ? `${to.toLowerCase()}:${data.toLowerCase()}`
        : `${to.toLowerCase()}:${data.toLowerCase()}@${blockNumber}`;

    const cached = getCached(cacheKey);
    if (cached !== null) {
      return cached;
    }

    const body: Record<string, unknown> = { to, data };
    if (blockNumber !== undefined) {
      body.block = String(blockNumber);
    }

    const res = await fetchWithRetry(`${normalizedBaseUrl}/api/v1/contracts/call`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(body),
    });

    const rawText = await res.text();
    if (!res.ok) {
      if (res.status === 400) {
        const { summary, revertData } = extractMirrorRevert(rawText);
        throw new MirrorNodeError('REVERT', `Mirror Node ethCall reverted: ${summary}`, {
          status: res.status,
          ...(revertData ? { revertData } : {}),
        });
      }
      const code: MirrorNodeErrorCode = res.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR';
      throw new MirrorNodeError(
        code,
        `Mirror Node ethCall HTTP ${res.status}: ${rawText.slice(0, 240)}`,
        { status: res.status },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      throw new MirrorNodeError('MALFORMED_RESPONSE', 'Mirror Node ethCall returned invalid JSON', {
        status: res.status,
        cause: err,
      });
    }

    const result =
      typeof parsed === 'object' && parsed !== null && 'result' in parsed
        ? (parsed as { result: unknown }).result
        : undefined;

    if (!isHexString(result)) {
      throw new MirrorNodeError(
        'MALFORMED_RESPONSE',
        'Mirror Node ethCall response missing valid hex "result"',
        { status: res.status },
      );
    }

    setCached(cacheKey, result);
    return result;
  }

  async function getLatestBlockNumber(): Promise<number> {
    const res = await fetchWithRetry(`${normalizedBaseUrl}/api/v1/blocks?limit=1&order=desc`, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });

    const rawText = await res.text();
    if (!res.ok) {
      const code: MirrorNodeErrorCode = res.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR';
      throw new MirrorNodeError(
        code,
        `Mirror Node blocks query HTTP ${res.status}: ${rawText.slice(0, 240)}`,
        { status: res.status },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      throw new MirrorNodeError('MALFORMED_RESPONSE', 'Mirror Node blocks query returned invalid JSON', {
        status: res.status,
        cause: err,
      });
    }

    const blocks =
      typeof parsed === 'object' && parsed !== null && 'blocks' in parsed
        ? (parsed as { blocks: unknown }).blocks
        : undefined;

    if (!Array.isArray(blocks) || blocks.length === 0) {
      throw new MirrorNodeError(
        'MALFORMED_RESPONSE',
        'Mirror Node blocks query returned an empty blocks list',
        { status: res.status },
      );
    }

    const firstBlock = blocks[0] as { number?: unknown } | undefined;
    if (
      typeof firstBlock?.number !== 'number' ||
      !Number.isInteger(firstBlock.number) ||
      firstBlock.number < 0
    ) {
      throw new MirrorNodeError(
        'MALFORMED_RESPONSE',
        'Mirror Node blocks query returned invalid block number',
        { status: res.status },
      );
    }

    return firstBlock.number;
  }

  async function dryRunContractCall(params: {
    from: Address;
    to: Address;
    data: Hex;
    gas?: number;
  }): Promise<{ ok: boolean; result?: Hex; error?: string }> {
    const payload: Record<string, unknown> = {
      estimate: false,
      from: params.from,
      to: params.to,
      data: params.data,
    };
    if (params.gas !== undefined) {
      payload.gas = params.gas;
    }

    let res: Response;
    try {
      res = await fetchWithRetry(`${normalizedBaseUrl}/api/v1/contracts/call`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }

    const rawText = await res.text();
    if (!res.ok) {
      if (res.status === 400) {
        const { summary, revertData } = extractMirrorRevert(rawText);
        return {
          ok: false,
          ...(revertData ? { result: revertData } : {}),
          error: summary,
        };
      }
      return {
        ok: false,
        error: `Mirror Node dry-run HTTP ${res.status}: ${rawText.slice(0, 240)}`,
      };
    }

    try {
      const parsed = JSON.parse(rawText) as { result?: unknown };
      if (!isHexString(parsed.result)) {
        return {
          ok: false,
          error: 'Mirror Node dry-run response missing valid hex "result"',
        };
      }
      return { ok: true, result: parsed.result };
    } catch {
      return { ok: false, error: 'Mirror Node dry-run returned invalid JSON' };
    }
  }

  return {
    ethCall,
    getLatestBlockNumber,
    dryRunContractCall,
  };
}
