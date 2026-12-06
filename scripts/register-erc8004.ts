import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  isAddress,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { hederaTestnet } from 'viem/chains';
import {
  EVM_ADDRESS_REGEX,
  HEDERA_ADDRESSES,
  PRIVATE_KEY_HEX_REGEX,
  hashScanTxUrl,
} from '../src/config.js';
import {
  HEDERA_TESTNET_ERC8004_ERC7930,
  buildEnsip25RegistrationKey,
} from '../src/ens/index.js';

export const DEFAULT_ERC8004_REGISTRY: Address =
  HEDERA_ADDRESSES.testnet.erc8004IdentityRegistry;
export const HEDERA_TESTNET_CHAIN_ID = HEDERA_ADDRESSES.testnet.chainId;
export const DEFAULT_ERC8004_AGENT_URI =
  'https://assay.assayhbar.com/.well-known/erc8004-registration.json';
export const DEFAULT_HEDERA_TESTNET_RPC =
  hederaTestnet.rpcUrls.default.http[0] ?? 'https://testnet.hashio.io/api';

export const ERC8004_IDENTITY_REGISTRY_ABI = parseAbi([
  'function register(string agentURI) external returns (uint256 agentId)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
]);

const ALLOWED_URI_PROTOCOLS = new Set(['https:', 'http:', 'ipfs:', 'ar:', 'data:']);

export interface RegisterErc8004Options {
  agentUri: string;
  registry: Address;
  rpcUrl: string;
  dryRun: boolean;
  help: boolean;
}

export interface Erc8004DryRunOutput {
  dryRun: true;
  network: 'hedera:testnet';
  chainId: 296;
  registry: Address;
  rpcUrl: string;
  agentUri: string;
  calldata: Hex;
  castSendTemplate: string;
  ensip25: {
    erc7930Registry: Hex;
    textKeyTemplate: string;
    textValue: '1';
    hint: string;
  };
}

export interface Erc8004LogEntry {
  address?: string;
  topics: readonly (string | readonly string[] | null | undefined)[];
  data: string;
}

export interface Erc8004LiveResult {
  dryRun: false;
  network: 'hedera:testnet';
  chainId: 296;
  registry: Address;
  rpcUrl: string;
  agentUri: string;
  ownerAddress: Address;
  txHash: Hex;
  hashScanUrl: string;
  agentId: string | null;
  ensip25Key: string | null;
}

export interface Erc8004WalletClientLike {
  account: { address: Address };
  writeContract(args: {
    address: Address;
    abi: typeof ERC8004_IDENTITY_REGISTRY_ABI;
    functionName: 'register';
    args: readonly [string];
  }): Promise<Hex>;
}

export interface Erc8004PublicClientLike {
  waitForTransactionReceipt(args: { hash: Hex }): Promise<{
    status: 'success' | 'reverted' | string;
    logs: readonly Erc8004LogEntry[];
  }>;
}

export interface ExecuteErc8004RegistrationOptions {
  agentUri: string;
  registry?: Address;
  rpcUrl?: string;
  privateKey?: string;
  walletClient?: Erc8004WalletClientLike;
  publicClient?: Erc8004PublicClientLike;
  env?: Record<string, string | undefined>;
}

function validateAgentUri(rawUri: string): string {
  const trimmed = rawUri.trim();
  if (!trimmed) {
    throw new Error('ERC-8004 agentURI must be a non-empty URI');
  }
  if (/[\s"'`\\]/.test(trimmed)) {
    throw new Error(`ERC-8004 agentURI contains disallowed whitespace or quotes: "${trimmed}"`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ERC-8004 agentURI: "${trimmed}"`);
  }
  if (!ALLOWED_URI_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Unsupported ERC-8004 agentURI protocol "${parsed.protocol}"`);
  }
  return trimmed;
}

function validateHttpUrl(rawUrl: string, label: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label} URL`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${label} must use https:// or http://, got "${parsed.protocol}"`);
  }
  return trimmed;
}

// Provider errors can contain credentialed request URLs, headers and request bodies.
async function rpcRequest<T>(request: Promise<T>, failure: string): Promise<T> {
  try {
    return await request;
  } catch {
    throw new Error(failure);
  }
}

function validateRegistryAddress(rawAddress: string): Address {
  const trimmed = rawAddress.trim();
  if (!EVM_ADDRESS_REGEX.test(trimmed) || !isAddress(trimmed)) {
    throw new Error(`Invalid ERC-8004 registry address: "${rawAddress}"`);
  }
  return trimmed as Address;
}

function normalizePrivateKeyHex(rawKey: string): Hex {
  const trimmed = rawKey.trim();
  const prefixed = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!PRIVATE_KEY_HEX_REGEX.test(prefixed)) {
    throw new Error(
      'ERC-8004 signing key must be a 32-byte hex private key (ERC8004_PRIVATE_KEY or TESTNET_OWNER_PRIVATE_KEY)',
    );
  }
  return prefixed as Hex;
}

/** Encodes `register(string agentURI)` calldata for the ERC-8004 Identity Registry. */
export function buildErc8004RegisterCalldata(agentUri: string): Hex {
  const validatedUri = validateAgentUri(agentUri);
  return encodeFunctionData({
    abi: ERC8004_IDENTITY_REGISTRY_ABI,
    functionName: 'register',
    args: [validatedUri],
  });
}

function normalizeLogTopics(
  rawTopics: Erc8004LogEntry['topics'],
): [Hex, ...Hex[]] | null {
  const stringTopics = rawTopics.filter(
    (topic): topic is Hex => typeof topic === 'string' && topic.startsWith('0x'),
  );
  const first = stringTopics[0];
  if (!first) return null;
  return [first, ...stringTopics.slice(1)];
}

/**
 * Extracts the newly minted ERC-8004 `agentId` from transaction receipt logs.
 * Prefers the canonical `Registered` event and falls back to an ERC-721 `Transfer` mint (`from == address(0)`).
 */
export function extractMintedAgentIdFromLogs(
  logs: readonly Erc8004LogEntry[],
  registryAddress?: Address,
): string | null {
  const expectedRegistry = registryAddress?.toLowerCase();

  for (const log of logs) {
    if (expectedRegistry && log.address && log.address.toLowerCase() !== expectedRegistry) {
      continue;
    }
    const topics = normalizeLogTopics(log.topics);
    if (!topics) {
      continue;
    }
    try {
      const decoded = decodeEventLog({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        data: log.data as Hex,
        topics,
      });
      if (decoded.eventName === 'Registered') {
        return decoded.args.agentId.toString();
      }
    } catch {
      // Ignore unrelated events
    }
  }

  for (const log of logs) {
    if (expectedRegistry && log.address && log.address.toLowerCase() !== expectedRegistry) {
      continue;
    }
    const topics = normalizeLogTopics(log.topics);
    if (!topics) {
      continue;
    }
    try {
      const decoded = decodeEventLog({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        data: log.data as Hex,
        topics,
      });
      if (
        decoded.eventName === 'Transfer' &&
        decoded.args.from.toLowerCase() === zeroAddress.toLowerCase()
      ) {
        return decoded.args.tokenId.toString();
      }
    } catch {
      // Ignore unrelated events
    }
  }

  return null;
}

/** Parses CLI flags for `scripts/register-erc8004.ts`. */
export function parseRegisterErc8004Args(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): RegisterErc8004Options {
  let agentUri = env.ERC8004_AGENT_URI?.trim() || DEFAULT_ERC8004_AGENT_URI;
  let registry: Address = DEFAULT_ERC8004_REGISTRY;
  let rpcUrl = env.HEDERA_TESTNET_RPC_URL?.trim() || DEFAULT_HEDERA_TESTNET_RPC;
  let dryRun = false;
  let help = false;

  const readFlagValue = (index: number, flag: string, inlineVal?: string): [string, number] => {
    if (inlineVal !== undefined) {
      if (inlineVal === '') {
        throw new Error(`Missing value for ${flag}`);
      }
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

    if (flag === '--uri' || flag === '--agent-uri') {
      const [val, nextIndex] = readFlagValue(i, flag, inlineVal);
      agentUri = val;
      i = nextIndex;
      continue;
    }
    if (flag === '--registry') {
      const [val, nextIndex] = readFlagValue(i, flag, inlineVal);
      registry = validateRegistryAddress(val);
      i = nextIndex;
      continue;
    }
    if (flag === '--rpc-url') {
      const [val, nextIndex] = readFlagValue(i, flag, inlineVal);
      rpcUrl = val;
      i = nextIndex;
      continue;
    }
    throw new Error(`Unknown argument: ${raw}`);
  }

  return {
    agentUri: validateAgentUri(agentUri),
    registry: validateRegistryAddress(registry),
    rpcUrl: validateHttpUrl(rpcUrl, 'rpcUrl'),
    dryRun,
    help,
  };
}

/** Builds the deterministic offline dry-run JSON payload without touching network or private keys. */
export function buildErc8004DryRunOutput(opts: {
  agentUri: string;
  registry?: Address;
  rpcUrl?: string;
}): Erc8004DryRunOutput {
  const registry = validateRegistryAddress(opts.registry ?? DEFAULT_ERC8004_REGISTRY);
  const rpcUrl = validateHttpUrl(opts.rpcUrl ?? DEFAULT_HEDERA_TESTNET_RPC, 'rpcUrl');
  const printableRpcUrl = rpcUrl === DEFAULT_HEDERA_TESTNET_RPC ? rpcUrl : '$HEDERA_TESTNET_RPC_URL';
  const agentUri = validateAgentUri(opts.agentUri);
  const calldata = buildErc8004RegisterCalldata(agentUri);

  return {
    dryRun: true,
    network: 'hedera:testnet',
    chainId: HEDERA_TESTNET_CHAIN_ID,
    registry,
    rpcUrl: printableRpcUrl,
    agentUri,
    calldata,
    castSendTemplate: `cast send ${registry} "register(string)" '${agentUri}' --rpc-url "${printableRpcUrl}" --private-key "$ERC8004_PRIVATE_KEY"`,
    ensip25: {
      erc7930Registry: HEDERA_TESTNET_ERC8004_ERC7930,
      textKeyTemplate: buildEnsip25RegistrationKey('<AGENT_ID>'),
      textValue: '1',
      hint: 'After minting on Hedera testnet, set ERC8004_AGENT_ID=<id> and run: ./node_modules/.bin/tsx scripts/ens-setup-commands.ts',
    },
  };
}

/** Submits `register(agentURI)` on Hedera testnet and extracts the minted ERC-8004 agent ID. */
export async function executeErc8004Registration(
  opts: ExecuteErc8004RegistrationOptions,
): Promise<Erc8004LiveResult> {
  const registry = validateRegistryAddress(opts.registry ?? DEFAULT_ERC8004_REGISTRY);
  const rpcUrl = validateHttpUrl(opts.rpcUrl ?? DEFAULT_HEDERA_TESTNET_RPC, 'rpcUrl');
  const agentUri = validateAgentUri(opts.agentUri);
  const env = opts.env ?? process.env;

  let walletClient = opts.walletClient;
  let publicClient = opts.publicClient;

  if (!walletClient || !publicClient) {
    const rawKey =
      opts.privateKey ??
      env.ERC8004_PRIVATE_KEY?.trim() ??
      env.TESTNET_OWNER_PRIVATE_KEY?.trim() ??
      '';
    if (!rawKey) {
      throw new Error(
        'Missing ERC8004_PRIVATE_KEY or TESTNET_OWNER_PRIVATE_KEY for live ERC-8004 registration (pass --dry-run for offline calldata)',
      );
    }
    const normalizedKey = normalizePrivateKeyHex(rawKey);
    const account = privateKeyToAccount(normalizedKey);
    const transport = http(rpcUrl);

    if (!publicClient) {
      publicClient = createPublicClient({
        chain: hederaTestnet,
        transport,
      }) as unknown as Erc8004PublicClientLike;
    }
    if (!walletClient) {
      walletClient = createWalletClient({
        account,
        chain: hederaTestnet,
        transport,
      }) as unknown as Erc8004WalletClientLike;
    }
  }

  const txHash = await rpcRequest(
    walletClient.writeContract({
      address: registry,
      abi: ERC8004_IDENTITY_REGISTRY_ABI,
      functionName: 'register',
      args: [agentUri],
    }),
    `Could not broadcast ERC-8004 register transaction to ${registry} on Hedera testnet`,
  );

  const receipt = await rpcRequest(
    publicClient.waitForTransactionReceipt({ hash: txHash }),
    `Could not confirm ERC-8004 registration receipt: ${txHash}`,
  );
  if (receipt.status !== 'success') {
    throw new Error(`ERC-8004 registration transaction reverted: ${txHash}`);
  }

  const agentId = extractMintedAgentIdFromLogs(receipt.logs, registry);
  return {
    dryRun: false,
    network: 'hedera:testnet',
    chainId: HEDERA_TESTNET_CHAIN_ID,
    registry,
    rpcUrl: rpcUrl === DEFAULT_HEDERA_TESTNET_RPC ? rpcUrl : '$HEDERA_TESTNET_RPC_URL',
    agentUri,
    ownerAddress: walletClient.account.address,
    txHash,
    hashScanUrl: hashScanTxUrl('testnet', txHash),
    agentId,
    ensip25Key: agentId !== null ? buildEnsip25RegistrationKey(agentId) : null,
  };
}

function printUsage(): void {
  console.log(`Usage: tsx scripts/register-erc8004.ts [options]

Options:
  --uri, --agent-uri <url>  Registration JSON URI (default: ${DEFAULT_ERC8004_AGENT_URI})
  --registry <0x...>        ERC-8004 registry address (default: ${DEFAULT_ERC8004_REGISTRY})
  --rpc-url <url>           Hedera testnet JSON-RPC URL (default: ${DEFAULT_HEDERA_TESTNET_RPC})
  --dry-run                 Print calldata and cast template without network calls or keys
  -h, --help                Show help`);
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
  const opts = parseRegisterErc8004Args(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  if (opts.dryRun) {
    const out = buildErc8004DryRunOutput({
      agentUri: opts.agentUri,
      registry: opts.registry,
      rpcUrl: opts.rpcUrl,
    });
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  const result = await executeErc8004Registration({
    agentUri: opts.agentUri,
    registry: opts.registry,
    rpcUrl: opts.rpcUrl,
  });
  console.log(JSON.stringify(result, null, 2));
  console.log(`HashScan: ${result.hashScanUrl}`);
  if (result.agentId !== null) {
    console.log(`ERC8004_AGENT_ID=${result.agentId}`);
  }
}

if (isCliEntrypoint(import.meta.url)) {
  main().catch((err) => {
    console.error(
      'ERC-8004 registration failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
