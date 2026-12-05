import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isAddress, type Address } from 'viem';
import { EVM_ADDRESS_REGEX, hashScanContractUrl } from '../src/config.js';
import type { HederaNetwork } from '../src/types.js';

export const DEFAULT_HASHSCAN_VERIFY_URL =
  'https://server-verify.hashscan.io/verify/solc-json';
export const DEFAULT_SOLC_VERSION = 'v0.8.30+commit.73712a01';
export const DEFAULT_GUARD_ENTRY_FILE = 'contracts/src/AssayGuard.sol';
export const DEFAULT_CONTRACT_NAME = 'AssayGuard';

export interface SolidityStandardJsonInput {
  language: 'Solidity';
  sources: Record<string, { content: string }>;
  settings: {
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

export interface HashScanVerificationPayload {
  endpoint: string;
  network: HederaNetwork;
  chain: '295' | '296';
  chainId: 295 | 296;
  address: Address;
  contractName: string;
  compilerVersion: string;
  hashScanUrl: string;
  sourceKeys: string[];
  payloadBytes: number;
  standardJsonInput: SolidityStandardJsonInput;
  requestBody: {
    address: Address;
    chain: '295' | '296';
    compilerVersion: string;
    contractName: string;
    files: {
      'solc-input.json': string;
    };
  };
}

export interface BuildHashScanVerificationOptions {
  address: string;
  network?: HederaNetwork;
  contractName?: string;
  entryFile?: string;
  compilerVersion?: string;
  endpoint?: string;
  rootDir?: string;
}

export interface VerifyGuardCliOptions {
  address: string;
  network: HederaNetwork;
  contractName: string;
  entryFile: string;
  compilerVersion: string;
  endpoint: string;
  dryRun: boolean;
  help: boolean;
}

export interface HashScanVerificationSubmitResult {
  endpoint: string;
  status: number;
  hashScanUrl: string;
  response: unknown;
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

function validateEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid verification API URL: "${rawUrl}"`);
  }
  const isLocal =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`Verification API URL must use https:// (got "${parsed.protocol}")`);
  }
  return trimmed;
}

/** Builds Solidity Standard JSON Input and the HashScan `/verify/solc-json` request payload. */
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
  const compilerVersion = (opts.compilerVersion ?? DEFAULT_SOLC_VERSION).trim();
  if (!compilerVersion) {
    throw new Error('Compiler version must be non-empty');
  }
  const endpoint = validateEndpointUrl(opts.endpoint ?? DEFAULT_HASHSCAN_VERIFY_URL);
  const entryFile = opts.entryFile ?? DEFAULT_GUARD_ENTRY_FILE;

  const sources = collectSoliditySources(entryFile, { rootDir: opts.rootDir });
  const sourceKeys = Object.keys(sources);
  if (sourceKeys.length === 0) {
    throw new Error(`No Solidity sources collected from ${entryFile}`);
  }

  const standardJsonInput: SolidityStandardJsonInput = {
    language: 'Solidity',
    sources,
    settings: {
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

  const requestBody = {
    address,
    chain,
    compilerVersion,
    contractName,
    files: {
      'solc-input.json': JSON.stringify(standardJsonInput),
    },
  };

  const payloadBytes = Buffer.byteLength(JSON.stringify(requestBody), 'utf8');

  return {
    endpoint,
    network,
    chain,
    chainId,
    address,
    contractName,
    compilerVersion,
    hashScanUrl: hashScanContractUrl(network, address),
    sourceKeys,
    payloadBytes,
    standardJsonInput,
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
  let endpoint = DEFAULT_HASHSCAN_VERIFY_URL;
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
    if (flag === '--endpoint') {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      endpoint = val;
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
    validateEndpointUrl(endpoint);
  }

  return {
    address: address ? validateEvmAddress(address) : address,
    network,
    contractName: contractName.trim(),
    entryFile: entryFile.trim(),
    compilerVersion: compilerVersion.trim(),
    endpoint: endpoint.trim(),
    dryRun,
    help,
  };
}

/** Submits the Standard JSON verification payload to the Hedera verification API. */
export async function submitHashScanVerification(
  payload: HashScanVerificationPayload,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = 30_000,
): Promise<HashScanVerificationSubmitResult> {
  const response = await fetchFn(payload.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload.requestBody),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await response.text();
  let parsed: unknown = text;
  if (text.trim() !== '') {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  } else {
    parsed = null;
  }

  if (!response.ok) {
    throw new Error(
      `HashScan verification API returned HTTP ${response.status}: ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`,
    );
  }

  return {
    endpoint: payload.endpoint,
    status: response.status,
    hashScanUrl: payload.hashScanUrl,
    response: parsed,
  };
}

function printUsage(): void {
  console.log(`Usage: tsx scripts/verify-guard-hashscan.ts --address <0x...> [options]

Options:
  --address <0x...>          Deployed AssayGuard EVM address (required unless GUARD_ADDRESS set)
  --network <net>            mainnet | testnet (default: mainnet -> chain 295)
  --contract-name <name>     Contract name (default: ${DEFAULT_CONTRACT_NAME})
  --entry-file <path>        Entry Solidity file (default: ${DEFAULT_GUARD_ENTRY_FILE})
  --compiler-version <ver>   solc version tag (default: ${DEFAULT_SOLC_VERSION})
  --endpoint <url>           Verification API URL (default: ${DEFAULT_HASHSCAN_VERIFY_URL})
  --dry-run                  Bundle sources and print verification metadata without network calls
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

  const payload = buildHashScanVerificationPayload({
    address: opts.address,
    network: opts.network,
    contractName: opts.contractName,
    entryFile: opts.entryFile,
    compilerVersion: opts.compilerVersion,
    endpoint: opts.endpoint,
  });

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          endpoint: payload.endpoint,
          network: payload.network,
          chain: payload.chain,
          chainId: payload.chainId,
          address: payload.address,
          contractName: payload.contractName,
          compilerVersion: payload.compilerVersion,
          evmVersion: payload.standardJsonInput.settings.evmVersion,
          optimizer: payload.standardJsonInput.settings.optimizer,
          sourceKeys: payload.sourceKeys,
          payloadBytes: payload.payloadBytes,
          hashScanUrl: payload.hashScanUrl,
        },
        null,
        2,
      ),
    );
    return;
  }

  const result = await submitHashScanVerification(payload);
  console.log(JSON.stringify(result, null, 2));
  console.log(`HashScan: ${result.hashScanUrl}`);
}

if (isCliEntrypoint(import.meta.url)) {
  main().catch((err) => {
    console.error(
      'HashScan verification failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
