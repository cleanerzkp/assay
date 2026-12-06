import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isAddress, type Address, type Hex } from 'viem';
import { EVM_ADDRESS_REGEX, hashScanContractUrl } from '../src/config.js';
import type { HederaNetwork } from '../src/types.js';

export const DEFAULT_SOURCIFY_BASE_URL = 'https://sourcify.dev/server';
export const DEFAULT_HASHSCAN_VERIFY_URL = DEFAULT_SOURCIFY_BASE_URL;
export const DEFAULT_SOLC_VERSION = '0.8.30+commit.73712a01';
export const DEFAULT_GUARD_ENTRY_FILE = 'contracts/src/AssayGuard.sol';
export const DEFAULT_CONTRACT_NAME = 'AssayGuard';
export const DEFAULT_POLL_ATTEMPTS = 20;
export const DEFAULT_POLL_INTERVAL_MS = 1_500;

const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/;

export interface SolidityStandardJsonInput {
  language: 'Solidity';
  sources: Record<string, { content: string }>;
  settings: {
    remappings?: string[];
    evmVersion: 'prague';
    optimizer: {
      enabled: true;
      runs: 200;
    };
    outputSelection: {
      '*': {
        '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'];
      };
    };
  };
}

export interface SourcifyVerifyV2RequestBody {
  stdJsonInput: SolidityStandardJsonInput;
  compilerVersion: string;
  contractIdentifier: string;
  creationTransactionHash?: Hex;
}

export interface HashScanVerificationPayload {
  baseUrl: string;
  endpoint: string;
  verifyEndpoint: string;
  checkEndpoint: string;
  network: HederaNetwork;
  chain: '295' | '296';
  chainId: 295 | 296;
  address: Address;
  contractName: string;
  contractIdentifier: string;
  compilerVersion: string;
  creationTransactionHash?: Hex;
  hashScanUrl: string;
  foundryCommand: string;
  sourceKeys: string[];
  payloadBytes: number;
  stdJsonInput: SolidityStandardJsonInput;
  requestBody: SourcifyVerifyV2RequestBody;
}

export interface BuildHashScanVerificationOptions {
  address: string;
  network?: HederaNetwork;
  contractName?: string;
  entryFile?: string;
  compilerVersion?: string;
  endpoint?: string;
  creationTransactionHash?: string;
  rootDir?: string;
}

export interface VerifyGuardCliOptions {
  address: string;
  network: HederaNetwork;
  contractName: string;
  entryFile: string;
  compilerVersion: string;
  endpoint: string;
  creationTransactionHash?: Hex;
  noPoll: boolean;
  checkOnly: boolean;
  dryRun: boolean;
  help: boolean;
}

export interface SourcifyJobError {
  customCode?: string;
  message?: string;
  errorId?: string;
}

export interface SourcifyJobContract {
  match?: string | null;
  creationMatch?: string | null;
  runtimeMatch?: string | null;
  chainId?: string | number;
  address?: string;
}

export interface SourcifyVerificationResult {
  verified: boolean;
  alreadyVerified: boolean;
  pending: boolean;
  status: number;
  endpoint: string;
  checkEndpoint: string;
  pollUrl?: string;
  hashScanUrl: string;
  verificationId: string | null;
  match: string | null;
  contract?: SourcifyJobContract;
  response: unknown;
}

export interface SourcifyContractCheckResult {
  verified: boolean;
  network: HederaNetwork;
  chainId: 295 | 296;
  address: Address;
  endpoint: string;
  hashScanUrl: string;
  match: string | null;
  contract: unknown;
}

export interface SubmitVerificationOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  noPoll?: boolean;
  maxPollAttempts?: number;
  pollIntervalMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

function toPosixPath(value: string): string {
  return value.replaceAll('\\', '/');
}

function stripSolidityComments(source: string): string {
  return source.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match) => (match.startsWith('/') ? ' ' : match),
  );
}

function extractRelativeSolidityImports(source: string): string[] {
  const cleaned = stripSolidityComments(source);
  const imports: string[] = [];
  const statementRegex = /\bimport\s+([^;]+);/g;
  let stmtMatch: RegExpExecArray | null;

  while ((stmtMatch = statementRegex.exec(cleaned)) !== null) {
    const body = stmtMatch[1];
    if (!body) continue;
    const pathMatch = /(?:^|\bfrom\s+|\s)(["'])([^"']+\.sol)\1/.exec(body);
    const importPath = pathMatch?.[2]?.trim();
    if (!importPath) {
      throw new Error(`Unsupported or unparseable Solidity import statement: import ${body};`);
    }
    if (!importPath.startsWith('./') && !importPath.startsWith('../')) {
      throw new Error(
        `Non-relative Solidity import "${importPath}" is not supported for self-contained contracts/src bundling`,
      );
    }
    imports.push(importPath);
  }

  return imports;
}

function resolveProjectDirs(
  entryAbs: string,
  explicitRootDir?: string,
): { rootDir: string; allowedDir: string } {
  if (explicitRootDir) {
    const resolvedRoot = resolve(explicitRootDir);
    return { rootDir: resolvedRoot, allowedDir: resolvedRoot };
  }

  const normalized = toPosixPath(entryAbs);
  const marker = '/contracts/src/';
  const markerIdx = normalized.lastIndexOf(marker);
  if (markerIdx >= 0) {
    const contractsRoot = entryAbs.slice(0, markerIdx + '/contracts'.length);
    const srcDir = entryAbs.slice(0, markerIdx + marker.length - 1);
    return { rootDir: contractsRoot, allowedDir: srcDir };
  }

  const entryDir = dirname(entryAbs);
  if (toPosixPath(entryDir).endsWith('/src')) {
    return { rootDir: dirname(entryDir), allowedDir: entryDir };
  }

  return { rootDir: entryDir, allowedDir: entryDir };
}

function isInsideDirectory(candidatePath: string, parentDir: string): boolean {
  const rel = relative(resolve(parentDir), resolve(candidatePath));
  return (
    rel === '' ||
    (rel !== '..' &&
      !rel.startsWith(`..${sep}`) &&
      !rel.startsWith('../') &&
      !isAbsolute(rel))
  );
}

/**
 * Reads `entryFile` (default `contracts/src/AssayGuard.sol`) and recursively collects
 * every local `.sol` import inside `contracts/src/` into Standard JSON `sources`.
 */
export function collectSoliditySources(
  entryFile: string = DEFAULT_GUARD_ENTRY_FILE,
  opts?: { rootDir?: string },
): Record<string, { content: string }> {
  const entryAbs = resolve(entryFile);
  if (!existsSync(entryAbs)) {
    throw new Error(`Solidity entry file not found: ${entryFile}`);
  }

  const { rootDir, allowedDir } = resolveProjectDirs(entryAbs, opts?.rootDir);
  const canonicalAllowedDir = realpathSync(allowedDir);
  const sources: Record<string, { content: string }> = {};
  const visited = new Set<string>();

  const visit = (fileAbs: string): void => {
    if (!isInsideDirectory(fileAbs, allowedDir)) {
      throw new Error(
        `Resolved Solidity import "${fileAbs}" escapes allowed source directory "${allowedDir}"`,
      );
    }
    if (!existsSync(fileAbs)) {
      throw new Error(`Imported Solidity file not found: ${fileAbs}`);
    }
    const canonical = realpathSync(fileAbs);
    if (!isInsideDirectory(canonical, canonicalAllowedDir)) {
      throw new Error(
        `Resolved Solidity import "${canonical}" escapes allowed source directory "${canonicalAllowedDir}"`,
      );
    }
    if (visited.has(canonical)) {
      return;
    }

    visited.add(canonical);
    const content = readFileSync(fileAbs, 'utf8');
    const sourceKey = toPosixPath(relative(rootDir, fileAbs));
    sources[sourceKey] = { content };

    const imports = extractRelativeSolidityImports(content);
    for (const relImport of imports) {
      const targetAbs = resolve(dirname(fileAbs), relImport);
      visit(targetAbs);
    }
  };

  visit(entryAbs);
  return sources;
}

function validateEvmAddress(rawAddress: string): Address {
  const trimmed = rawAddress.trim();
  if (!EVM_ADDRESS_REGEX.test(trimmed) || !isAddress(trimmed)) {
    throw new Error(`Invalid deployed contract EVM address: "${rawAddress}"`);
  }
  return trimmed as Address;
}

function validateTxHash(rawHash: string): Hex {
  const trimmed = rawHash.trim();
  if (!TX_HASH_REGEX.test(trimmed)) {
    throw new Error(`Invalid creation transaction hash "${rawHash}": expected 32-byte 0x hex`);
  }
  return trimmed as Hex;
}

function normalizeSourcifyBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid Sourcify server URL: "${rawUrl}"`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`Sourcify server URL must use https:// (got "${parsed.protocol}")`);
  }
  return trimmed.replace(/\/+$/, '').replace(/\/v2\/verify$/, '');
}

function normalizeCompilerVersion(rawVersion: string): string {
  const trimmed = rawVersion.trim();
  if (!trimmed) {
    throw new Error('Compiler version must be non-empty');
  }
  return trimmed.replace(/^v(?=\d)/i, '');
}

function readFoundryRemappings(rootDir: string): string[] {
  const collected: string[] = [];

  const tomlPath = resolve(rootDir, 'foundry.toml');
  if (existsSync(tomlPath)) {
    const content = readFileSync(tomlPath, 'utf8');
    let inDefaultSection = true;
    let inRemappingsArray = false;
    let arrayBuffer = '';

    for (const rawLine of content.split(/\r?\n/)) {
      const stripped = rawLine.replace(/#.*$/, '').trim();
      if (!stripped) continue;

      if (!inRemappingsArray && stripped.startsWith('[') && stripped.endsWith(']')) {
        inDefaultSection = stripped === '[profile.default]';
        continue;
      }
      if (!inDefaultSection) continue;

      if (!inRemappingsArray) {
        const match = /^remappings\s*=\s*\[(.*)$/.exec(stripped);
        if (!match) continue;
        inRemappingsArray = true;
        arrayBuffer = match[1] ?? '';
      } else {
        arrayBuffer += ` ${stripped}`;
      }

      const closeIdx = arrayBuffer.indexOf(']');
      if (closeIdx >= 0) {
        const inner = arrayBuffer.slice(0, closeIdx);
        for (const itemMatch of inner.matchAll(/(["'])([^"']+)\1/g)) {
          const item = itemMatch[2]?.trim();
          if (item) collected.push(item);
        }
        inRemappingsArray = false;
        arrayBuffer = '';
      }
    }
  }

  const txtPath = resolve(rootDir, 'remappings.txt');
  if (existsSync(txtPath)) {
    const content = readFileSync(txtPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line && !line.startsWith('#')) {
        collected.push(line);
      }
    }
  }

  return Array.from(new Set(collected)).sort();
}

/** Builds Solidity Standard JSON Input and the Sourcify APIv2 `/v2/verify/:chainId/:address` payload. */
export function buildHashScanVerificationPayload(
  opts: BuildHashScanVerificationOptions,
): HashScanVerificationPayload {
  const address = validateEvmAddress(opts.address);
  const network: HederaNetwork = opts.network ?? 'mainnet';
  const chain: '295' | '296' = network === 'mainnet' ? '295' : '296';
  const chainId: 295 | 296 = network === 'mainnet' ? 295 : 296;
  const contractName = (opts.contractName ?? DEFAULT_CONTRACT_NAME).trim();
  if (!contractName) {
    throw new Error('Contract name must be non-empty');
  }
  const compilerVersion = normalizeCompilerVersion(
    opts.compilerVersion ?? DEFAULT_SOLC_VERSION,
  );
  const baseUrl = normalizeSourcifyBaseUrl(opts.endpoint ?? DEFAULT_SOURCIFY_BASE_URL);
  const entryFile = opts.entryFile ?? DEFAULT_GUARD_ENTRY_FILE;
  const creationTransactionHash =
    opts.creationTransactionHash && opts.creationTransactionHash.trim() !== ''
      ? validateTxHash(opts.creationTransactionHash)
      : undefined;

  const sources = collectSoliditySources(entryFile, { rootDir: opts.rootDir });
  const sourceKeys = Object.keys(sources);
  const entrySourceKey = sourceKeys[0];
  if (!entrySourceKey) {
    throw new Error(`No Solidity sources collected from ${entryFile}`);
  }

  const { rootDir } = resolveProjectDirs(resolve(entryFile), opts.rootDir);
  const remappings = readFoundryRemappings(rootDir);

  const contractIdentifier = `${entrySourceKey}:${contractName}`;
  const stdJsonInput: SolidityStandardJsonInput = {
    language: 'Solidity',
    sources,
    settings: {
      ...(remappings.length > 0 ? { remappings } : {}),
      evmVersion: 'prague',
      optimizer: {
        enabled: true,
        runs: 200,
      },
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'],
        },
      },
    },
  };

  const requestBody: SourcifyVerifyV2RequestBody = {
    stdJsonInput,
    compilerVersion,
    contractIdentifier,
    ...(creationTransactionHash ? { creationTransactionHash } : {}),
  };

  const verifyEndpoint = `${baseUrl}/v2/verify/${chain}/${address}`;
  const checkEndpoint = `${baseUrl}/v2/contract/${chain}/${address}`;
  const payloadBytes = Buffer.byteLength(JSON.stringify(requestBody), 'utf8');
  const foundryCommand =
    `forge verify-contract ${address} ${contractIdentifier} --root contracts --chain-id ${chain} ` +
    `--verifier sourcify --verifier-url "${baseUrl}" --compiler-version ${compilerVersion}`;

  return {
    baseUrl,
    endpoint: verifyEndpoint,
    verifyEndpoint,
    checkEndpoint,
    network,
    chain,
    chainId,
    address,
    contractName,
    contractIdentifier,
    compilerVersion,
    ...(creationTransactionHash ? { creationTransactionHash } : {}),
    hashScanUrl: hashScanContractUrl(network, address),
    foundryCommand,
    sourceKeys,
    payloadBytes,
    stdJsonInput,
    requestBody,
  };
}

/** Parses CLI flags for `scripts/verify-guard-hashscan.ts`. */
export function parseVerifyGuardArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): VerifyGuardCliOptions {
  let address = env.GUARD_ADDRESS?.trim() || '';
  let network: HederaNetwork = env.HEDERA_NETWORK === 'testnet' ? 'testnet' : 'mainnet';
  let contractName = DEFAULT_CONTRACT_NAME;
  let entryFile = DEFAULT_GUARD_ENTRY_FILE;
  let compilerVersion = DEFAULT_SOLC_VERSION;
  let endpoint = env.SOURCIFY_SERVER_URL?.trim() || DEFAULT_SOURCIFY_BASE_URL;
  let creationTransactionHash: Hex | undefined;
  let noPoll = false;
  let checkOnly = false;
  let dryRun = false;
  let help = false;

  const readFlagValue = (index: number, flag: string, inlineVal?: string): [string, number] => {
    if (inlineVal !== undefined) {
      if (inlineVal === '') throw new Error(`Missing value for ${flag}`);
      return [inlineVal, index];
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return [next, index + 1];
  };

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === undefined) continue;
    if (raw === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (raw === '--no-poll') {
      noPoll = true;
      continue;
    }
    if (raw === '--check-only') {
      checkOnly = true;
      continue;
    }
    if (raw === '--help' || raw === '-h') {
      help = true;
      continue;
    }

    const eqIdx = raw.indexOf('=');
    const flag = eqIdx >= 0 ? raw.slice(0, eqIdx) : raw;
    const inlineVal = eqIdx >= 0 ? raw.slice(eqIdx + 1) : undefined;

    if (flag === '--address') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      address = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--network') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      const norm = val.trim().toLowerCase();
      if (norm !== 'mainnet' && norm !== 'testnet') {
        throw new Error(`Invalid --network "${val}": expected mainnet or testnet`);
      }
      network = norm;
      i = nextIdx;
      continue;
    }
    if (flag === '--contract-name') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      contractName = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--entry-file') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      entryFile = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--compiler-version') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      compilerVersion = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--endpoint' || flag === '--url') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      endpoint = val;
      i = nextIdx;
      continue;
    }
    if (flag === '--creation-tx') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      creationTransactionHash = validateTxHash(val);
      i = nextIdx;
      continue;
    }

    throw new Error(`Unknown argument: ${raw}`);
  }

  if (!help) {
    if (!address) {
      throw new Error('Missing required --address 0x... (or GUARD_ADDRESS env var)');
    }
    validateEvmAddress(address);
    normalizeSourcifyBaseUrl(endpoint);
  }

  return {
    address: address ? validateEvmAddress(address) : address,
    network,
    contractName: contractName.trim(),
    entryFile: entryFile.trim(),
    compilerVersion: normalizeCompilerVersion(compilerVersion),
    endpoint: endpoint ? normalizeSourcifyBaseUrl(endpoint) : DEFAULT_SOURCIFY_BASE_URL,
    ...(creationTransactionHash ? { creationTransactionHash } : {}),
    noPoll,
    checkOnly,
    dryRun,
    help,
  };
}

async function parseJsonResponseSafe(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function extractSourcifyError(body: unknown): SourcifyJobError | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }
  const obj = body as Record<string, unknown>;
  const nested =
    obj.error && typeof obj.error === 'object' && !Array.isArray(obj.error)
      ? (obj.error as Record<string, unknown>)
      : null;

  const customCode =
    typeof nested?.customCode === 'string'
      ? nested.customCode
      : typeof obj.customCode === 'string'
        ? obj.customCode
        : undefined;
  const message =
    typeof nested?.message === 'string'
      ? nested.message
      : typeof obj.message === 'string'
        ? obj.message
        : typeof obj.error === 'string'
          ? obj.error
          : undefined;
  const errorId =
    typeof nested?.errorId === 'string'
      ? nested.errorId
      : typeof obj.errorId === 'string'
        ? obj.errorId
        : undefined;

  if (!customCode && !message && !errorId) return null;
  return { customCode, message, errorId };
}

function formatSourcifyErrorMessage(
  prefix: string,
  errInfo: SourcifyJobError | null,
  fallbackBody: unknown,
): string {
  if (errInfo) {
    const codePart = errInfo.customCode ? ` [${errInfo.customCode}]` : '';
    const msgPart = errInfo.message ?? 'Unknown verification error';
    return `${prefix}${codePart}: ${msgPart}`;
  }
  return `${prefix}: ${typeof fallbackBody === 'string' ? fallbackBody : JSON.stringify(fallbackBody)}`;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

/** Checks current verification status on Sourcify APIv2 (`GET /v2/contract/:chainId/:address`). */
export async function checkSourcifyContractStatus(opts: {
  address: string;
  network?: HederaNetwork;
  endpoint?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<SourcifyContractCheckResult> {
  const address = validateEvmAddress(opts.address);
  const network: HederaNetwork = opts.network ?? 'mainnet';
  const chainId: 295 | 296 = network === 'mainnet' ? 295 : 296;
  const baseUrl = normalizeSourcifyBaseUrl(opts.endpoint ?? DEFAULT_SOURCIFY_BASE_URL);
  const endpoint = `${baseUrl}/v2/contract/${chainId}/${address}`;
  const fetchImpl = opts.fetchFn ?? fetch;

  const response = await fetchImpl(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  });

  const body = await parseJsonResponseSafe(response);
  if (response.status === 404) {
    return {
      verified: false,
      network,
      chainId,
      address,
      endpoint,
      hashScanUrl: hashScanContractUrl(network, address),
      match: null,
      contract: body,
    };
  }

  if (!response.ok) {
    const errInfo = extractSourcifyError(body);
    throw new Error(
      formatSourcifyErrorMessage(
        `Sourcify lookup failed (HTTP ${response.status})`,
        errInfo,
        body,
      ),
    );
  }

  const match =
    body && typeof body === 'object' && !Array.isArray(body) && typeof (body as Record<string, unknown>).match === 'string'
      ? ((body as Record<string, unknown>).match as string)
      : null;

  return {
    verified: true,
    network,
    chainId,
    address,
    endpoint,
    hashScanUrl: hashScanContractUrl(network, address),
    match,
    contract: body,
  };
}

/**
 * Submits the Standard JSON verification payload to Sourcify APIv2 and polls async jobs
 * unless `noPoll` is set. Handles `202 { verificationId }` and `409 already_verified`.
 */
export async function submitHashScanVerification(
  payload: HashScanVerificationPayload,
  opts: SubmitVerificationOptions = {},
): Promise<SourcifyVerificationResult> {
  const fetchImpl = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const noPoll = opts.noPoll ?? false;
  const maxPollAttempts = opts.maxPollAttempts ?? DEFAULT_POLL_ATTEMPTS;
  const pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const sleepFn = opts.sleepFn ?? defaultSleep;

  const response = await fetchImpl(payload.verifyEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload.requestBody),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const parsed = await parseJsonResponseSafe(response);

  if (response.status === 409) {
    const errInfo = extractSourcifyError(parsed);
    if (!errInfo?.customCode || errInfo.customCode === 'already_verified') {
      return {
        verified: true,
        alreadyVerified: true,
        pending: false,
        status: 409,
        endpoint: payload.verifyEndpoint,
        checkEndpoint: payload.checkEndpoint,
        hashScanUrl: payload.hashScanUrl,
        verificationId: null,
        match: 'already_verified',
        response: parsed,
      };
    }
    throw new Error(
      formatSourcifyErrorMessage('Sourcify APIv2 conflict (HTTP 409)', errInfo, parsed),
    );
  }

  if (!response.ok) {
    const errInfo = extractSourcifyError(parsed);
    throw new Error(
      formatSourcifyErrorMessage(
        `Sourcify APIv2 verification failed (HTTP ${response.status})`,
        errInfo,
        parsed,
      ),
    );
  }

  const bodyObj =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};

  // Handle direct synchronous match if returned
  const directContract =
    bodyObj.contract && typeof bodyObj.contract === 'object' && !Array.isArray(bodyObj.contract)
      ? (bodyObj.contract as SourcifyJobContract)
      : undefined;
  if (directContract?.match === 'match' || directContract?.match === 'exact_match') {
    return {
      verified: true,
      alreadyVerified: false,
      pending: false,
      status: response.status,
      endpoint: payload.verifyEndpoint,
      checkEndpoint: payload.checkEndpoint,
      hashScanUrl: payload.hashScanUrl,
      verificationId:
        typeof bodyObj.verificationId === 'string' ? bodyObj.verificationId : null,
      match: directContract.match,
      contract: directContract,
      response: parsed,
    };
  }

  const verificationId =
    typeof bodyObj.verificationId === 'string' && bodyObj.verificationId.trim() !== ''
      ? bodyObj.verificationId.trim()
      : null;

  if (!verificationId) {
    throw new Error(
      `Sourcify APIv2 returned HTTP ${response.status} without verificationId or contract match: ${JSON.stringify(parsed)}`,
    );
  }

  const pollUrl = `${payload.baseUrl}/v2/verify/${encodeURIComponent(verificationId)}`;
  if (noPoll) {
    return {
      verified: false,
      alreadyVerified: false,
      pending: true,
      status: response.status,
      endpoint: payload.verifyEndpoint,
      checkEndpoint: payload.checkEndpoint,
      pollUrl,
      hashScanUrl: payload.hashScanUrl,
      verificationId,
      match: null,
      response: parsed,
    };
  }

  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    if (attempt > 0 && pollIntervalMs > 0) {
      await sleepFn(pollIntervalMs);
    }

    const pollRes = await fetchImpl(pollUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const pollBody = await parseJsonResponseSafe(pollRes);

    if (!pollRes.ok) {
      const errInfo = extractSourcifyError(pollBody);
      throw new Error(
        formatSourcifyErrorMessage(
          `Sourcify verification job poll failed (HTTP ${pollRes.status})`,
          errInfo,
          pollBody,
        ),
      );
    }

    const jobObj =
      pollBody !== null && typeof pollBody === 'object' && !Array.isArray(pollBody)
        ? (pollBody as Record<string, unknown>)
        : {};
    const jobError = extractSourcifyError(jobObj);
    if (jobError) {
      throw new Error(
        formatSourcifyErrorMessage(
          `Sourcify verification job ${verificationId} failed`,
          jobError,
          pollBody,
        ),
      );
    }

    if (jobObj.isJobCompleted === true) {
      const contract =
        jobObj.contract && typeof jobObj.contract === 'object' && !Array.isArray(jobObj.contract)
          ? (jobObj.contract as SourcifyJobContract)
          : undefined;
      const match = contract?.match ?? null;
      if (match === 'match' || match === 'exact_match') {
        return {
          verified: true,
          alreadyVerified: false,
          pending: false,
          status: pollRes.status,
          endpoint: payload.verifyEndpoint,
          checkEndpoint: payload.checkEndpoint,
          pollUrl,
          hashScanUrl: payload.hashScanUrl,
          verificationId,
          match,
          contract,
          response: pollBody,
        };
      }
      throw new Error(
        `Sourcify verification job ${verificationId} completed without match (match=${String(match)})`,
      );
    }
  }

  throw new Error(
    `Sourcify verification job ${verificationId} did not complete within ${maxPollAttempts} polls (${pollUrl})`,
  );
}

function printUsage(): void {
  console.log(`Usage: tsx scripts/verify-guard-hashscan.ts --address <0x...> [options]

Options:
  --address <0x...>          Deployed AssayGuard EVM address (required unless GUARD_ADDRESS set)
  --network <net>            mainnet | testnet (default: mainnet -> chainId 295)
  --contract-name <name>     Contract name (default: ${DEFAULT_CONTRACT_NAME})
  --entry-file <path>        Entry Solidity file (default: ${DEFAULT_GUARD_ENTRY_FILE})
  --compiler-version <ver>   solc version tag (default: ${DEFAULT_SOLC_VERSION})
  --endpoint, --url <url>    Sourcify v2 server base URL (default: ${DEFAULT_SOURCIFY_BASE_URL})
  --creation-tx <0x...>      Optional 32-byte deployment transaction hash
  --no-poll                  Return 202 verificationId immediately without polling job completion
  --check-only               Check existing verification via GET /v2/contract/:chainId/:address
  --dry-run                  Bundle sources and print Sourcify v2 metadata without network calls
  -h, --help                 Show help`);
}

function isCliEntrypoint(metaUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return pathToFileURL(resolve(arg)).href === metaUrl;
  }
}

async function main(): Promise<void> {
  const opts = parseVerifyGuardArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  if (opts.checkOnly) {
    const checkRes = await checkSourcifyContractStatus({
      address: opts.address,
      network: opts.network,
      endpoint: opts.endpoint,
    });
    console.log(JSON.stringify(checkRes, null, 2));
    return;
  }

  const payload = buildHashScanVerificationPayload({
    address: opts.address,
    network: opts.network,
    contractName: opts.contractName,
    entryFile: opts.entryFile,
    compilerVersion: opts.compilerVersion,
    endpoint: opts.endpoint,
    creationTransactionHash: opts.creationTransactionHash,
  });

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          baseUrl: payload.baseUrl,
          endpoint: payload.verifyEndpoint,
          checkEndpoint: payload.checkEndpoint,
          network: payload.network,
          chain: payload.chain,
          chainId: payload.chainId,
          address: payload.address,
          contractName: payload.contractName,
          contractIdentifier: payload.contractIdentifier,
          compilerVersion: payload.compilerVersion,
          ...(payload.creationTransactionHash
            ? { creationTransactionHash: payload.creationTransactionHash }
            : {}),
          evmVersion: payload.stdJsonInput.settings.evmVersion,
          optimizer: payload.stdJsonInput.settings.optimizer,
          sourceKeys: payload.sourceKeys,
          payloadBytes: payload.payloadBytes,
          hashScanUrl: payload.hashScanUrl,
          foundryCommand: payload.foundryCommand,
        },
        null,
        2,
      ),
    );
    return;
  }

  const result = await submitHashScanVerification(payload, {
    noPoll: opts.noPoll,
  });
  console.log(JSON.stringify(result, null, 2));
  console.log(`HashScan: ${result.hashScanUrl}`);
}

if (isCliEntrypoint(import.meta.url)) {
  main().catch((err) => {
    console.error(
      'Sourcify / HashScan verification failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
