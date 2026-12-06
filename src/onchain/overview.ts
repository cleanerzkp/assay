import { decodeFunctionData, type Address, type Hex } from 'viem';
import {
  ENSV2_SEPOLIA,
  EVM_ADDRESS_REGEX,
  HEDERA_ADDRESSES,
  hashScanContractUrl,
  hashScanTopicUrl,
  hashScanTxUrl,
  isValidHederaAccountId,
} from '../config.js';
import { ASSAY_GUARD_ABI, decodeGuardRevert } from '../guard/index.js';
import type {
  AssayConfig,
  HcsMessageType,
  OnChainContractExecution,
  OnChainHcsMessage,
  OnChainOverview,
  OnChainProofLinks,
  SignedSnapshot,
} from '../types.js';

export const DEFAULT_ONCHAIN_CACHE_TTL_MS = 30_000;
const DEFAULT_FETCH_TIMEOUT_MS = 6_000;
const MAX_MIRROR_RESPONSE_BYTES = 256 * 1024;
const VERIFIED_MAINNET_GUARD_ADDRESS: Address =
  '0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d';

export const VERIFIED_ONCHAIN_PROOFS: OnChainProofLinks = {
  mainnetGuardEntityId: '0.0.10978610',
  mainnetGuardAddress: VERIFIED_MAINNET_GUARD_ADDRESS,
  mainnetGuardHashScanUrl: 'https://hashscan.io/mainnet/contract/0.0.10978610',
  mainnetGuardSourcifyUrl: `https://sourcify.dev/#/lookup/${VERIFIED_MAINNET_GUARD_ADDRESS}`,
  testnetGuardEntityId: '0.0.11747803',
  testnetGuardHashScanUrl: 'https://hashscan.io/testnet/contract/0.0.11747803',
  testnetAllowedSwapTx:
    '0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c',
  testnetAllowedSwapUrl:
    'https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c',
  testnetRevertTx:
    '0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5',
  testnetRevertUrl:
    'https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5',
  testnetErc8004AgentId: '350',
  testnetErc8004Tx:
    '0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707',
  testnetErc8004Url:
    'https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707',
};

export interface OnChainOverviewFetcherDeps {
  config: AssayConfig;
  refereeAddress: Address | null;
  getLatestSnapshot?: () => SignedSnapshot | null;
  fetchFn?: typeof fetch;
  cacheTtlMs?: number;
  nowMs?: () => number;
  timeoutMs?: number;
}

interface MirrorTokenEntry {
  token_id?: unknown;
  balance?: unknown;
}

interface MirrorAccountResponse {
  account?: unknown;
  evm_address?: unknown;
  balance?: {
    balance?: unknown;
    tokens?: unknown;
  };
}

const MAX_TOKEN_PAGES = 5;
const SOLIDITY_INITCODE_REGEX = /^0x(60[0-9a-fA-F]{2}|61[0-9a-fA-F]{4})604052/i;
const EVEN_HEX_CALLDATA_REGEX = /^0x[0-9a-fA-F]{8,}$/;

interface MirrorTokensResponse {
  tokens?: unknown;
  links?: {
    next?: unknown;
  };
}

interface MirrorContractResponse {
  contract_id?: unknown;
}

interface MirrorContractResultEntry {
  hash?: unknown;
  timestamp?: unknown;
  result?: unknown;
  gas_used?: unknown;
  from?: unknown;
  function_parameters?: unknown;
  error_message?: unknown;
}

interface MirrorContractResultsResponse {
  results?: unknown;
}

interface MirrorHcsMessageEntry {
  sequence_number?: unknown;
  consensus_timestamp?: unknown;
  message?: unknown;
}

interface MirrorHcsMessagesResponse {
  messages?: unknown;
}

function toBigIntString(value: unknown): string | null {
  if (typeof value === 'bigint') {
    return value >= 0n ? value.toString() : null;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value).toString();
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return value.trim();
  }
  return null;
}

function rawToHuman(raw: string, decimals: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Number((num / 10 ** decimals).toFixed(decimals === 8 ? 4 : 6));
}

function findTokenBalanceRaw(tokens: unknown, targetTokenId: string): string | null {
  if (!Array.isArray(tokens)) return null;
  for (const item of tokens) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as MirrorTokenEntry;
    if (entry.token_id === targetTokenId) {
      return toBigIntString(entry.balance) ?? '0';
    }
  }
  return null;
}

function normalizeHexCalldata(fnParams: string | null): Hex | null {
  if (!fnParams) return null;
  const normalized = fnParams.trim().replace(/^0X/, '0x');
  if (!EVEN_HEX_CALLDATA_REGEX.test(normalized) || normalized.length % 2 !== 0) {
    return null;
  }
  return normalized as Hex;
}

function resolveSameOriginMirrorUrl(mirrorBase: string, nextPathOrUrl: unknown): string | null {
  if (typeof nextPathOrUrl !== 'string' || nextPathOrUrl.trim() === '') {
    return null;
  }
  try {
    const baseUrl = new URL(mirrorBase);
    const resolved = new URL(nextPathOrUrl, baseUrl);
    if (resolved.origin !== baseUrl.origin || !resolved.pathname.includes('/api/v1/')) {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

async function fetchAccountTokenBalances(
  mirrorBase: string,
  accountOrEntityId: string,
  targetTokenIds: string[],
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<Record<string, string>> {
  const balances: Record<string, string> = {};
  for (const id of targetTokenIds) {
    balances[id] = '0';
  }
  const found = new Set<string>();

  let nextUrl: string | null =
    `${mirrorBase}/api/v1/accounts/${encodeURIComponent(accountOrEntityId)}/tokens?limit=100`;

  for (let page = 0; page < MAX_TOKEN_PAGES && nextUrl !== null; page += 1) {
    const res = await fetchMirrorJson<MirrorTokensResponse>(nextUrl, fetchFn, timeoutMs);
    const tokens = res.tokens;
    for (const id of targetTokenIds) {
      if (!found.has(id)) {
        const balance = findTokenBalanceRaw(tokens, id);
        if (balance !== null) {
          balances[id] = balance;
          found.add(id);
        }
      }
    }
    if (found.size === targetTokenIds.length) {
      break;
    }
    nextUrl = resolveSameOriginMirrorUrl(mirrorBase, res.links?.next);
  }

  return balances;
}

function resolveHbarPriceUsd(snapshot: SignedSnapshot | null | undefined): number | null {
  if (!snapshot) return null;
  const hbarAnswer = Number(snapshot.oracle?.hbarUsd?.answer);
  if (Number.isFinite(hbarAnswer) && hbarAnswer > 0) {
    return hbarAnswer / 1e8;
  }
  const priceUsdc = Number(snapshot.oracle?.priceUsdc);
  if (Number.isFinite(priceUsdc) && priceUsdc > 0) {
    return priceUsdc;
  }
  return null;
}

async function fetchMirrorJson<T>(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<T> {
  const response = await fetchFn(url, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${new URL(url).pathname}`);
  }

  const contentLength = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_MIRROR_RESPONSE_BYTES) {
    throw new Error(`Mirror Node response exceeded ${MAX_MIRROR_RESPONSE_BYTES} bytes`);
  }

  let rawText: string;
  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    const chunks: string[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_MIRROR_RESPONSE_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Mirror Node response exceeded ${MAX_MIRROR_RESPONSE_BYTES} bytes`);
        }
        chunks.push(decoder.decode(value, { stream: true }));
      }
      chunks.push(decoder.decode());
      rawText = chunks.join('');
    } finally {
      reader.releaseLock();
    }
  } else {
    rawText = await response.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_MIRROR_RESPONSE_BYTES) {
      throw new Error(`Mirror Node response exceeded ${MAX_MIRROR_RESPONSE_BYTES} bytes`);
    }
  }

  return JSON.parse(rawText) as T;
}

function decodeGuardMethod(fnParams: string | null): string | null {
  const normalized = normalizeHexCalldata(fnParams);
  if (!normalized) {
    return null;
  }
  try {
    const decoded = decodeFunctionData({
      abi: ASSAY_GUARD_ABI,
      data: normalized,
    });
    if (decoded.functionName === 'execute') {
      const firstArg = decoded.args?.[0] as { sellHbar?: unknown } | undefined;
      if (firstArg && typeof firstArg.sellHbar === 'boolean') {
        return firstArg.sellHbar ? 'execute(sell WHBAR)' : 'execute(buy WHBAR)';
      }
      return 'execute(Trade)';
    }
    if (
      decoded.functionName === 'associateTokens' ||
      decoded.functionName === 'pause' ||
      decoded.functionName === 'unpause'
    ) {
      return `${decoded.functionName}()`;
    }
    return `${decoded.functionName}(...)`;
  } catch {
    if (normalized.length > 200 && SOLIDITY_INITCODE_REGEX.test(normalized)) {
      return 'deploy AssayGuard';
    }
    return null;
  }
}

function decodeExecutionError(result: string, rawErrorMessage: string | null): string | null {
  const trimmed = rawErrorMessage?.trim() ?? '';
  if (!trimmed || trimmed.toLowerCase() === '0x') {
    return result !== 'SUCCESS' ? result : null;
  }
  const hexMatch = /0[xX][0-9a-fA-F]{8,}/.exec(trimmed);
  if (hexMatch?.[0]) {
    const candidateHex = `0x${hexMatch[0].slice(2)}`;
    if (candidateHex.length % 2 === 0) {
      const decoded = decodeGuardRevert(candidateHex as Hex);
      if (!decoded.startsWith('UnknownRevert(')) {
        return decoded;
      }
    }
  }
  return trimmed.slice(0, 200);
}

function summarizeHcsPayload(
  rawBase64: unknown,
  consensusTimestamp: string,
): {
  type: HcsMessageType | 'unknown';
  ts: number | null;
  summary: string;
} {
  const secPart = consensusTimestamp.trim().split('.')[0] ?? '';
  const fallbackTs =
    /^\d+$/.test(secPart) && Number.isSafeInteger(Number(secPart)) ? Number(secPart) : null;

  if (typeof rawBase64 !== 'string' || rawBase64.trim() === '') {
    return { type: 'unknown', ts: fallbackTs, summary: 'Empty message' };
  }

  let text: string;
  try {
    text = Buffer.from(rawBase64, 'base64').toString('utf8').slice(0, 8192);
  } catch {
    return { type: 'unknown', ts: fallbackTs, summary: 'Unreadable base64 payload' };
  }

  try {
    const rawParsed: unknown = JSON.parse(text);
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      return { type: 'unknown', ts: fallbackTs, summary: text.slice(0, 140) };
    }
    const parsed = rawParsed as Record<string, unknown>;
    const rawType = parsed.type ?? parsed.t;
    const type: HcsMessageType | 'unknown' =
      rawType === 'rev' || rawType === 'cost' || rawType === 'decision' || rawType === 'beat'
        ? rawType
        : 'unknown';
    const ts =
      typeof parsed.ts === 'number' && Number.isFinite(parsed.ts) && parsed.ts > 0
        ? Math.trunc(parsed.ts)
        : fallbackTs;

    if (type === 'rev') {
      const amount =
        typeof parsed.amountUsd === 'number' && Number.isFinite(parsed.amountUsd)
          ? `$${parsed.amountUsd.toFixed(2)}`
          : 'paid';
      const payer = typeof parsed.payer === 'string' ? parsed.payer : 'external';
      const snap = typeof parsed.snapshotId === 'string' ? ` (${parsed.snapshotId})` : '';
      return { type, ts, summary: `${amount} USDC from ${payer}${snap}`.slice(0, 140) };
    }
    if (type === 'cost') {
      const amount =
        typeof parsed.amountUsd === 'number' && Number.isFinite(parsed.amountUsd)
          ? `$${parsed.amountUsd.toFixed(2)}`
          : 'cost';
      const payee = typeof parsed.payee === 'string' ? parsed.payee : 'external service';
      return { type, ts, summary: `${amount} USDC to ${payee}`.slice(0, 140) };
    }
    if (type === 'decision') {
      const action = typeof parsed.action === 'string' ? parsed.action : 'hold';
      const dir =
        parsed.sellHbar === true ? 'sell WHBAR' : parsed.sellHbar === false ? 'buy WHBAR' : '';
      const usd =
        typeof parsed.amountUsd === 'number' && Number.isFinite(parsed.amountUsd) && parsed.amountUsd > 0
          ? ` $${parsed.amountUsd.toFixed(2)}`
          : '';
      const guardStatus =
        typeof parsed.guardStatus === 'string' && parsed.guardStatus.trim() !== ''
          ? ` [${parsed.guardStatus}]`
          : '';
      const revertOrReason =
        typeof parsed.revertError === 'string' && parsed.revertError.trim() !== ''
          ? ` - ${parsed.revertError}`
          : typeof parsed.reason === 'string' && parsed.reason.trim() !== ''
            ? ` - ${parsed.reason}`
            : '';
      return {
        type,
        ts,
        summary: `${action}${dir ? ` ${dir}` : ''}${usd}${guardStatus}${revertOrReason}`.slice(0, 140),
      };
    }
    if (type === 'beat') {
      const status = typeof parsed.status === 'string' ? parsed.status : 'ok';
      const gap =
        typeof parsed.gapOraclePoolBps === 'number' && Number.isFinite(parsed.gapOraclePoolBps)
          ? ` ${Math.round(parsed.gapOraclePoolBps)} bps`
          : '';
      const price =
        typeof parsed.oraclePriceUsdc === 'string' && Number.isFinite(Number(parsed.oraclePriceUsdc))
          ? ` @ $${Number(parsed.oraclePriceUsdc).toFixed(4)}`
          : '';
      const runway =
        typeof parsed.runwayDays === 'number' && Number.isFinite(parsed.runwayDays)
          ? ` (${parsed.runwayDays.toFixed(1)}d runway)`
          : '';
      return {
        type,
        ts,
        summary: `Heartbeat ${status}${gap}${price}${runway}`.slice(0, 140),
      };
    }
    return { type: 'unknown', ts, summary: text.slice(0, 140) };
  } catch {
    return { type: 'unknown', ts: fallbackTs, summary: text.slice(0, 140) };
  }
}

export function createOnChainOverviewFetcher(
  deps: OnChainOverviewFetcherDeps,
): () => Promise<OnChainOverview> {
  const { config, refereeAddress } = deps;
  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  const cacheTtlMs = deps.cacheTtlMs ?? DEFAULT_ONCHAIN_CACHE_TTL_MS;
  const nowMs = deps.nowMs ?? (() => Date.now());
  const timeoutMs = deps.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;

  let cached: { value: OnChainOverview; expiresAtMs: number } | null = null;
  let inFlight: Promise<OnChainOverview> | null = null;

  async function buildOverview(): Promise<OnChainOverview> {
    const netAddrs = HEDERA_ADDRESSES[config.network];
    const mirrorBase = config.mirrorNodeBaseUrl.replace(/\/+$/, '');
    const errors: string[] = [];
    const fetchedAt = Math.floor(nowMs() / 1000);

    const guardConfigured = Boolean(config.guardAddress);
    const traderConfigured = isValidHederaAccountId(config.traderAccountId);
    const hcsConfigured = isValidHederaAccountId(config.hcsTopicId);

    let guardEntityId: string | null = null;
    let guardWhbarRaw = '0';
    let guardUsdcRaw = '0';
    let guardTokensSucceeded = false;
    let recentExecutions: OnChainContractExecution[] = [];

    let traderEvmAddress: Address | null = config.operatorEvmAddress;
    let traderHbarTinybars: string | null = null;
    let traderHbarHuman: number | null = null;
    let traderUsdcRaw: string | null = null;
    let traderUsdcHuman: number | null = null;
    let traderWhbarRaw: string | null = null;
    let traderWhbarHuman: number | null = null;

    let hcsLatestSequence: number | null = null;
    let recentMessages: OnChainHcsMessage[] = [];

    const tasks: Array<Promise<void>> = [];

    if (guardConfigured && config.guardAddress) {
      const guardAddr = config.guardAddress;
      tasks.push(
        (async () => {
          const [contractRes, resultsRes] = await Promise.allSettled([
            fetchMirrorJson<MirrorContractResponse>(
              `${mirrorBase}/api/v1/contracts/${guardAddr}`,
              fetchFn,
              timeoutMs,
            ),
            fetchMirrorJson<MirrorContractResultsResponse>(
              `${mirrorBase}/api/v1/contracts/${guardAddr}/results?limit=6&order=desc`,
              fetchFn,
              timeoutMs,
            ),
          ]);

          if (contractRes.status === 'fulfilled') {
            const rawContractId = contractRes.value.contract_id;
            if (typeof rawContractId === 'string' && isValidHederaAccountId(rawContractId)) {
              guardEntityId = rawContractId.trim();
            }
          } else {
            errors.push(`guard lookup: ${contractRes.reason instanceof Error ? contractRes.reason.message : String(contractRes.reason)}`);
          }

          // Prefer canonical Hedera contract entity ID (e.g. 0.0.10978610) on /accounts/{id}/tokens?limit=100,
          // falling back cleanly to guardAddr if contract_id lookup failed or /accounts/{entityId}/tokens errors.
          const primaryTokenTarget = guardEntityId ?? guardAddr;
          try {
            const tokenBalances = await fetchAccountTokenBalances(
              mirrorBase,
              primaryTokenTarget,
              [netAddrs.whbarEntityId, netAddrs.usdcEntityId],
              fetchFn,
              timeoutMs,
            );
            guardWhbarRaw = tokenBalances[netAddrs.whbarEntityId] ?? '0';
            guardUsdcRaw = tokenBalances[netAddrs.usdcEntityId] ?? '0';
            guardTokensSucceeded = true;
          } catch (primaryErr) {
            if (guardEntityId && guardEntityId !== guardAddr) {
              try {
                const fallbackBalances = await fetchAccountTokenBalances(
                  mirrorBase,
                  guardAddr,
                  [netAddrs.whbarEntityId, netAddrs.usdcEntityId],
                  fetchFn,
                  timeoutMs,
                );
                guardWhbarRaw = fallbackBalances[netAddrs.whbarEntityId] ?? '0';
                guardUsdcRaw = fallbackBalances[netAddrs.usdcEntityId] ?? '0';
                guardTokensSucceeded = true;
              } catch (fallbackErr) {
                errors.push(`guard tokens: ${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}`);
              }
            } else {
              errors.push(`guard tokens: ${primaryErr instanceof Error ? primaryErr.message : String(primaryErr)}`);
            }
          }

          if (resultsRes.status === 'fulfilled') {
            const list = Array.isArray(resultsRes.value.results) ? resultsRes.value.results : [];
            recentExecutions = list
              .filter((item): item is MirrorContractResultEntry => Boolean(item && typeof item === 'object'))
              .slice(0, 6)
              .map((entry) => {
                const hash = typeof entry.hash === 'string' ? entry.hash : '';
                const timestamp = typeof entry.timestamp === 'string' ? entry.timestamp : '';
                const result = typeof entry.result === 'string' ? entry.result : 'UNKNOWN';
                const gasUsed =
                  typeof entry.gas_used === 'number' && Number.isFinite(entry.gas_used)
                    ? entry.gas_used
                    : null;
                const from = typeof entry.from === 'string' ? entry.from : null;
                const fnParams =
                  typeof entry.function_parameters === 'string' ? entry.function_parameters : null;
                const normalizedParams = normalizeHexCalldata(fnParams);
                const selector = normalizedParams ? normalizedParams.slice(0, 10) : null;
                const methodName = decodeGuardMethod(normalizedParams);
                const rawErrorMessage =
                  typeof entry.error_message === 'string' && entry.error_message.trim() !== ''
                    ? entry.error_message.trim()
                    : null;
                const errorMessage = rawErrorMessage ? rawErrorMessage.slice(0, 140) : null;
                const decodedError = decodeExecutionError(result, rawErrorMessage);
                return {
                  hash,
                  timestamp,
                  result,
                  gasUsed,
                  from,
                  selector,
                  methodName,
                  errorMessage,
                  decodedError,
                  hashScanUrl: hash
                    ? hashScanTxUrl(config.network, hash)
                    : hashScanContractUrl(config.network, guardEntityId ?? guardAddr),
                };
              });
          } else {
            errors.push(`guard results: ${resultsRes.reason instanceof Error ? resultsRes.reason.message : String(resultsRes.reason)}`);
          }
        })(),
      );
    }

    if (traderConfigured && config.traderAccountId) {
      const traderId = config.traderAccountId;
      tasks.push(
        (async () => {
          try {
            const acc = await fetchMirrorJson<MirrorAccountResponse>(
              `${mirrorBase}/api/v1/accounts/${traderId}`,
              fetchFn,
              timeoutMs,
            );
            if (typeof acc.evm_address === 'string' && EVM_ADDRESS_REGEX.test(acc.evm_address)) {
              traderEvmAddress = acc.evm_address as Address;
            }
            const tinybars = toBigIntString(acc.balance?.balance);
            if (tinybars !== null) {
              traderHbarTinybars = tinybars;
              traderHbarHuman = rawToHuman(tinybars, netAddrs.whbarDecimals);
            }
            const tokens = acc.balance?.tokens;
            const inlineUsdc = findTokenBalanceRaw(tokens, netAddrs.usdcEntityId);
            const inlineWhbar = findTokenBalanceRaw(tokens, netAddrs.whbarEntityId);
            const inlineComplete =
              Array.isArray(tokens) &&
              (tokens.length < 25 || (inlineUsdc !== null && inlineWhbar !== null));

            if (inlineComplete) {
              const usdc = inlineUsdc ?? '0';
              const whbar = inlineWhbar ?? '0';
              traderUsdcRaw = usdc;
              traderUsdcHuman = rawToHuman(usdc, netAddrs.usdcDecimals);
              traderWhbarRaw = whbar;
              traderWhbarHuman = rawToHuman(whbar, netAddrs.whbarDecimals);
            } else {
              try {
                const tokenBalances = await fetchAccountTokenBalances(
                  mirrorBase,
                  traderId,
                  [netAddrs.usdcEntityId, netAddrs.whbarEntityId],
                  fetchFn,
                  timeoutMs,
                );
                const usdc = tokenBalances[netAddrs.usdcEntityId] ?? '0';
                const whbar = tokenBalances[netAddrs.whbarEntityId] ?? '0';
                traderUsdcRaw = usdc;
                traderUsdcHuman = rawToHuman(usdc, netAddrs.usdcDecimals);
                traderWhbarRaw = whbar;
                traderWhbarHuman = rawToHuman(whbar, netAddrs.whbarDecimals);
              } catch (tokErr) {
                errors.push(`trader tokens: ${tokErr instanceof Error ? tokErr.message : String(tokErr)}`);
              }
            }
          } catch (err) {
            errors.push(`trader balance: ${err instanceof Error ? err.message : String(err)}`);
          }
        })(),
      );
    }

    if (hcsConfigured && config.hcsTopicId) {
      const topicId = config.hcsTopicId;
      tasks.push(
        (async () => {
          try {
            const data = await fetchMirrorJson<MirrorHcsMessagesResponse>(
              `${mirrorBase}/api/v1/topics/${topicId}/messages?limit=6&order=desc`,
              fetchFn,
              timeoutMs,
            );
            const list = Array.isArray(data.messages) ? data.messages : [];
            recentMessages = list
              .filter((item): item is MirrorHcsMessageEntry => Boolean(item && typeof item === 'object'))
              .slice(0, 6)
              .map((entry) => {
                const seq =
                  typeof entry.sequence_number === 'number' &&
                  Number.isFinite(entry.sequence_number)
                    ? Math.trunc(entry.sequence_number)
                    : 0;
                const consensusTimestamp =
                  typeof entry.consensus_timestamp === 'string' ? entry.consensus_timestamp : '';
                const decoded = summarizeHcsPayload(entry.message, consensusTimestamp);
                return {
                  sequenceNumber: seq,
                  consensusTimestamp,
                  ts: decoded.ts,
                  type: decoded.type,
                  summary: decoded.summary,
                  hashScanUrl: hashScanTopicUrl(config.network, topicId),
                };
              });
            if (recentMessages.length > 0) {
              hcsLatestSequence = recentMessages[0]!.sequenceNumber;
            }
          } catch (err) {
            errors.push(`hcs topic: ${err instanceof Error ? err.message : String(err)}`);
          }
        })(),
      );
    }

    await Promise.allSettled(tasks);

    const whbarHuman = rawToHuman(guardWhbarRaw, netAddrs.whbarDecimals);
    const usdcHuman = rawToHuman(guardUsdcRaw, netAddrs.usdcDecimals);
    const hbarPriceUsd = resolveHbarPriceUsd(deps.getLatestSnapshot?.());

    let totalUsdEstimate: number | null = null;
    let whbarSharePct: number | null = null;
    if (guardTokensSucceeded) {
      if (whbarHuman === 0) {
        totalUsdEstimate = Number(usdcHuman.toFixed(2));
        whbarSharePct = 0;
      } else if (hbarPriceUsd !== null) {
        const whbarUsd = whbarHuman * hbarPriceUsd;
        const total = whbarUsd + usdcHuman;
        totalUsdEstimate = Number(total.toFixed(2));
        whbarSharePct = total > 0 ? Number(((whbarUsd / total) * 100).toFixed(1)) : 0;
      }
    }

    const isVerifiedMainnetGuard =
      config.network === 'mainnet' &&
      Boolean(config.guardAddress) &&
      config.guardAddress!.toLowerCase() === VERIFIED_MAINNET_GUARD_ADDRESS.toLowerCase();

    const effectiveGuardTarget = guardEntityId ?? config.guardAddress;

    return {
      network: config.network,
      chainId: config.hederaChainId,
      fetchedAt,
      degraded: errors.length > 0,
      mirrorNodeBaseUrl: mirrorBase,
      hashScanBaseUrl: netAddrs.hashScanBaseUrl,
      guard: {
        configured: guardConfigured,
        address: config.guardAddress,
        entityId: guardEntityId,
        hashScanUrl: effectiveGuardTarget
          ? hashScanContractUrl(config.network, effectiveGuardTarget)
          : null,
        sourcifyUrl: config.guardAddress
          ? `https://sourcify.dev/#/lookup/${config.guardAddress}`
          : null,
        verificationStatus: isVerifiedMainnetGuard ? 'exact_match' : 'unverified',
        limits: {
          maxTradeUsd: config.maxTradeUsd,
          maxDailyUsd: config.maxDailyUsd,
          maxGapBps: config.guardMaxGapBps,
          floorBps: config.guardFloorBps,
        },
        balances: {
          whbarRaw: guardWhbarRaw,
          whbarHuman,
          usdcRaw: guardUsdcRaw,
          usdcHuman,
          totalUsdEstimate,
          whbarSharePct,
          targetBandPct: [20, 80],
        },
        recentExecutions,
      },
      trader: {
        configured: traderConfigured,
        accountId: config.traderAccountId,
        evmAddress: traderEvmAddress,
        hashScanUrl: config.traderAccountId
          ? `${netAddrs.hashScanBaseUrl}/account/${encodeURIComponent(config.traderAccountId)}`
          : null,
        hbarTinybars: traderHbarTinybars,
        hbarHuman: traderHbarHuman,
        usdcRaw: traderUsdcRaw,
        usdcHuman: traderUsdcHuman,
        whbarRaw: traderWhbarRaw,
        whbarHuman: traderWhbarHuman,
      },
      hcs: {
        configured: hcsConfigured,
        topicId: config.hcsTopicId,
        hashScanUrl: config.hcsTopicId
          ? hashScanTopicUrl(config.network, config.hcsTopicId)
          : null,
        latestSequence: hcsLatestSequence,
        recentMessages,
      },
      protocol: {
        poolEntityId: netAddrs.poolEntityId,
        poolEvm: netAddrs.poolEvm,
        swapRouterEntityId: netAddrs.swapRouterEntityId,
        swapRouterEvm: netAddrs.swapRouterEvm,
        whbarEntityId: netAddrs.whbarEntityId,
        usdcEntityId: netAddrs.usdcEntityId,
        chainlinkHbarUsd: netAddrs.chainlinkHbarUsd,
        chainlinkUsdcUsd: netAddrs.chainlinkUsdcUsd,
        supraPushOracle: config.supraOracleAddress,
        htsSystemContract: netAddrs.htsSystemContract,
      },
      identity: {
        ensName: config.ensName,
        universalResolver: ENSV2_SEPOLIA.universalResolver,
        refereeSigner: refereeAddress,
        erc8004Registry: HEDERA_ADDRESSES.testnet.erc8004IdentityRegistry,
        erc8004AgentId: config.erc8004AgentId,
      },
      verifiedProofs: VERIFIED_ONCHAIN_PROOFS,
      errors,
    };
  }

  return async () => {
    const t = nowMs();
    if (cached && t < cached.expiresAtMs) {
      return cached.value;
    }
    if (!inFlight) {
      inFlight = buildOverview()
        .then((result) => {
          cached = {
            value: result,
            expiresAtMs: nowMs() + cacheTtlMs,
          };
          return result;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  };
}
