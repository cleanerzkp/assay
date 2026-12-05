import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import { ENSV2_SEPOLIA, PRIVATE_KEY_HEX_REGEX } from '../src/config.js';
import {
  AGENT_STATUS_KEY,
  AGENT_STATUS_RESOURCE_ID,
  encodeSetAgentStatus,
  formatAgentStatusValue,
} from '../src/ens/index.js';
import type { ReasonCode, VerdictStatus } from '../src/types.js';

export const DEFAULT_SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';
export const DEFAULT_AGENT_KEY_ENV = 'ENS_AGENT_PRIVATE_KEY';
export const DEFAULT_SNAPSHOT_ID = 'sn-0001';

const ALLOWED_STATUSES = new Set<VerdictStatus>(['ok', 'warn', 'halt']);
const ALLOWED_REASONS = new Set<ReasonCode>([
  'OK',
  'GAP_WARN',
  'TWAP_LAG',
  'THIRD_STALE',
  'GAP_HALT',
  'STALE_ORACLE',
  'BOUND_HIT',
  'TWAP_UNAVAILABLE',
]);

export interface EnsStatusCliOptions {
  name: string;
  resolver: string;
  status: VerdictStatus;
  reason: ReasonCode;
  snapshotId: string;
  value?: string;
  rpcUrl: string;
  keyEnv: string;
  dryRun: boolean;
  help: boolean;
}

export interface EnsStatusUpdatePlan {
  dryRun: boolean;
  chain: 'sepolia';
  chainId: number;
  name: string;
  resolver: Address;
  statusKey: typeof AGENT_STATUS_KEY;
  resourceId: Hex;
  value: string;
  calldata: Hex;
  rpcUrl: string;
  keyEnv: string;
  castSendTemplate: string;
}

export interface EnsStatusPublicClientLike {
  getCode(args: { address: Address }): Promise<Hex | undefined>;
  call(args: { account?: Address; to: Address; data: Hex }): Promise<unknown>;
  waitForTransactionReceipt(args: { hash: Hex }): Promise<{
    status: 'success' | 'reverted' | string;
    blockNumber: bigint | number;
  }>;
  getEnsText(args: {
    name: string;
    key: string;
    universalResolverAddress: Address;
    blockNumber: bigint;
  }): Promise<string | null>;
}

export interface EnsStatusWalletClientLike {
  account: { address: Address };
  sendTransaction(args: { to: Address; data: Hex }): Promise<Hex>;
}

export interface ExecuteEnsStatusUpdateDeps {
  privateKey?: string;
  env?: Record<string, string | undefined>;
  publicClient?: EnsStatusPublicClientLike;
  walletClient?: EnsStatusWalletClientLike;
  createClients?: (params: {
    rpcUrl: string;
    privateKey: Hex;
  }) => {
    publicClient: EnsStatusPublicClientLike;
    walletClient: EnsStatusWalletClientLike;
  };
}

export type EnsStatusUpdateResult =
  | EnsStatusUpdatePlan
  | {
      dryRun: false;
      chain: 'sepolia';
      chainId: number;
      name: string;
      resolver: Address;
      statusKey: typeof AGENT_STATUS_KEY;
      resourceId: Hex;
      value: string;
      calldata: Hex;
      agentAddress: Address;
      txHash: Hex;
      blockNumber: string | null;
      status: string;
      etherscanUrl: string;
    };

function assertNonOwnerKeyEnv(keyEnv: string): string {
  const trimmed = keyEnv.trim();
  if (!trimmed) {
    throw new Error('--key-env must not be empty');
  }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    throw new Error(`Invalid environment variable name for --key-env: "${trimmed}"`);
  }
  if (/owner/i.test(trimmed)) {
    throw new Error(
      `Refusing --key-env "${trimmed}": Owner keys must NEVER be used to broadcast agent-status updates`,
    );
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
    throw new Error(`${label} URL must use http or https`);
  }
  return trimmed;
}

function normalizePrivateKeyHex(rawKey: string): Hex {
  const trimmed = rawKey.trim();
  const withPrefix = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!PRIVATE_KEY_HEX_REGEX.test(withPrefix)) {
    throw new Error('Agent private key must be a 32-byte hex string');
  }
  return withPrefix as Hex;
}

function parseVerdictStatus(raw: string): VerdictStatus {
  const normalized = raw.trim().toLowerCase() as VerdictStatus;
  if (!ALLOWED_STATUSES.has(normalized)) {
    throw new Error(`Invalid --status "${raw}": expected ok | warn | halt`);
  }
  return normalized;
}

function parseReasonCode(raw: string): ReasonCode {
  const normalized = raw.trim().toUpperCase() as ReasonCode;
  if (!ALLOWED_REASONS.has(normalized)) {
    throw new Error(
      `Invalid --reason "${raw}": expected one of ${Array.from(ALLOWED_REASONS).join(', ')}`,
    );
  }
  return normalized;
}

function readArgValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value after ${flag}`);
  }
  return value;
}

export function parseEnsStatusCliArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): EnsStatusCliOptions {
  const opts: EnsStatusCliOptions = {
    name: env.ENS_AGENT_NAME?.trim() || env.ENS_NAME?.trim() || '',
    resolver: env.ENS_RESOLVER_ADDRESS?.trim() || '',
    status: 'ok',
    reason: 'OK',
    snapshotId: DEFAULT_SNAPSHOT_ID,
    rpcUrl: env.SEPOLIA_RPC_URL?.trim() || DEFAULT_SEPOLIA_RPC_URL,
    keyEnv: DEFAULT_AGENT_KEY_ENV,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--name') {
      opts.name = readArgValue(argv, i, arg).trim();
      i += 1;
    } else if (arg === '--resolver') {
      opts.resolver = readArgValue(argv, i, arg).trim();
      i += 1;
    } else if (arg === '--status') {
      opts.status = parseVerdictStatus(readArgValue(argv, i, arg));
      i += 1;
    } else if (arg === '--reason') {
      opts.reason = parseReasonCode(readArgValue(argv, i, arg));
      i += 1;
    } else if (arg === '--snapshot-id') {
      opts.snapshotId = readArgValue(argv, i, arg).trim();
      i += 1;
    } else if (arg === '--value') {
      opts.value = readArgValue(argv, i, arg).trim();
      i += 1;
    } else if (arg === '--rpc-url') {
      opts.rpcUrl = readArgValue(argv, i, arg).trim();
      i += 1;
    } else if (arg === '--key-env') {
      opts.keyEnv = assertNonOwnerKeyEnv(readArgValue(argv, i, arg));
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return opts;
}

export function buildEnsStatusUpdatePlan(opts: EnsStatusCliOptions): EnsStatusUpdatePlan {
  const keyEnv = assertNonOwnerKeyEnv(opts.keyEnv);
  const rawName = opts.name.trim().replace(/\.+$/, '');
  if (!rawName.includes('.')) {
    throw new Error(`--name must be a valid ENS name (e.g. referee.assay.eth), got "${opts.name}"`);
  }
  const name = normalize(rawName);

  const rawResolver = opts.resolver.trim() || (opts.dryRun ? zeroAddress : '');
  if (!rawResolver || !isAddress(rawResolver)) {
    throw new Error(
      `--resolver must be a valid 0x EVM address (got "${opts.resolver || ''}")`,
    );
  }
  const resolver = getAddress(rawResolver);
  if (!opts.dryRun && resolver.toLowerCase() === zeroAddress) {
    throw new Error('Zero address is not permitted for --resolver in live mode (only in --dry-run)');
  }

  const status = parseVerdictStatus(opts.status);
  const reason = parseReasonCode(opts.reason);
  const snapshotId = opts.snapshotId.trim();
  if (!snapshotId) {
    throw new Error('--snapshot-id must not be empty');
  }

  const value =
    opts.value !== undefined && opts.value.trim() !== ''
      ? opts.value.trim()
      : formatAgentStatusValue(status, reason, snapshotId);
  if (!value || /[\r\n]/.test(value)) {
    throw new Error('Status value must be non-empty single-line text');
  }

  const rpcUrl = validateHttpUrl(opts.rpcUrl, 'rpcUrl');
  const printableRpcUrl = rpcUrl === DEFAULT_SEPOLIA_RPC_URL ? rpcUrl : '$SEPOLIA_RPC_URL';
  const calldata = encodeSetAgentStatus(name, value);

  return {
    dryRun: opts.dryRun,
    chain: 'sepolia',
    chainId: sepolia.id,
    name,
    resolver,
    statusKey: AGENT_STATUS_KEY,
    resourceId: AGENT_STATUS_RESOURCE_ID,
    value,
    calldata,
    rpcUrl: opts.dryRun ? printableRpcUrl : rpcUrl,
    keyEnv,
    castSendTemplate: `cast send ${resolver} ${calldata} --rpc-url "${printableRpcUrl}" --private-key "$${keyEnv}"`,
  };
}

// Provider errors can contain credentialed request URLs, headers and request bodies.
async function rpcRequest<T>(request: Promise<T>, failure: string): Promise<T> {
  try {
    return await request;
  } catch {
    throw new Error(failure);
  }
}

export async function executeEnsStatusUpdate(
  plan: EnsStatusUpdatePlan,
  deps: ExecuteEnsStatusUpdateDeps = {},
): Promise<EnsStatusUpdateResult> {
  if (plan.dryRun) {
    return plan;
  }

  assertNonOwnerKeyEnv(plan.keyEnv);
  if (plan.resolver.toLowerCase() === zeroAddress) {
    throw new Error('Zero address resolver is disallowed for live broadcast');
  }

  const env = deps.env ?? process.env;
  let publicClient = deps.publicClient;
  let walletClient = deps.walletClient;

  if (!publicClient || !walletClient) {
    const rawKey = deps.privateKey ?? env[plan.keyEnv]?.trim() ?? '';
    if (!rawKey) {
      throw new Error(
        `Missing ${plan.keyEnv} environment variable for delegated agent-status update (pass --dry-run for offline calldata)`,
      );
    }
    const normalizedKey = normalizePrivateKeyHex(rawKey);
    if (deps.createClients) {
      const created = deps.createClients({
        rpcUrl: plan.rpcUrl,
        privateKey: normalizedKey,
      });
      publicClient = publicClient ?? created.publicClient;
      walletClient = walletClient ?? created.walletClient;
    } else {
      const account = privateKeyToAccount(normalizedKey);
      const transport = http(plan.rpcUrl);
      if (!publicClient) {
        publicClient = createPublicClient({
          chain: sepolia,
          transport,
        }) as unknown as EnsStatusPublicClientLike;
      }
      if (!walletClient) {
        walletClient = createWalletClient({
          account,
          chain: sepolia,
          transport,
        }) as unknown as EnsStatusWalletClientLike;
      }
    }
  }

  const code = await rpcRequest(
    publicClient.getCode({ address: plan.resolver }),
    `Could not check resolver bytecode at ${plan.resolver} on Sepolia`,
  );
  if (!code || code === '0x') {
    throw new Error(`No deployed bytecode at resolver ${plan.resolver} on Sepolia`);
  }
  await rpcRequest(
    publicClient.call({
      account: walletClient.account.address,
      to: plan.resolver,
      data: plan.calldata,
    }),
    `Delegated setText("agent-status") simulation failed for ${walletClient.account.address} on resolver ${plan.resolver}; check the connection and grantSetterRoles permissions`,
  );
  const txHash = await rpcRequest(
    walletClient.sendTransaction({ to: plan.resolver, data: plan.calldata }),
    'Could not confirm broadcast of the ENS agent-status transaction. Check the sender history before retrying.',
  );
  const receipt = await rpcRequest(
    publicClient.waitForTransactionReceipt({ hash: txHash }),
    `Could not confirm the ENS agent-status transaction receipt: ${txHash}`,
  );
  if (receipt.status !== 'success') {
    throw new Error(`ENS agent-status update transaction reverted: ${txHash}`);
  }
  const storedValue = await rpcRequest(
    publicClient.getEnsText({
      name: plan.name,
      key: AGENT_STATUS_KEY,
      universalResolverAddress: ENSV2_SEPOLIA.universalResolver,
      blockNumber: BigInt(receipt.blockNumber),
    }),
    `Could not read ${AGENT_STATUS_KEY} for ${plan.name} at block ${receipt.blockNumber} after transaction ${txHash}`,
  );
  if (storedValue !== plan.value) {
    throw new Error(`ENS ${AGENT_STATUS_KEY} for ${plan.name} did not match at block ${receipt.blockNumber} after transaction ${txHash}`);
  }

  return {
    dryRun: false,
    chain: plan.chain,
    chainId: plan.chainId,
    name: plan.name,
    resolver: plan.resolver,
    statusKey: plan.statusKey,
    resourceId: plan.resourceId,
    value: plan.value,
    calldata: plan.calldata,
    agentAddress: walletClient.account.address,
    txHash,
    blockNumber: receipt.blockNumber.toString(),
    status: String(receipt.status),
    etherscanUrl: `https://sepolia.etherscan.io/tx/${txHash}`,
  };
}

function printUsage(): void {
  console.log(`Usage: tsx scripts/update-ens-status.ts [options]

Options:
  --name <ens-name>         ENSv2 subname or root name (e.g. referee.assay.yourname.eth)
  --resolver <0x...>        Sepolia PermissionedResolver address (zero address allowed only in --dry-run)
  --status <ok|warn|halt>   Verdict status (default: ok)
  --reason <CODE>           Reason code (default: OK)
  --snapshot-id <id>        Snapshot identifier (default: ${DEFAULT_SNAPSHOT_ID})
  --value <string>          Explicit agent-status string override
  --rpc-url <url>           Sepolia JSON-RPC URL (default: ${DEFAULT_SEPOLIA_RPC_URL})
  --key-env <ENV_NAME>      Delegated agent key env var (default: ${DEFAULT_AGENT_KEY_ENV}; *OWNER* rejected)
  --dry-run                 Print encoded calldata and cast command without network calls or keys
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
  const opts = parseEnsStatusCliArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }
  const plan = buildEnsStatusUpdatePlan(opts);
  const result = await executeEnsStatusUpdate(plan);
  console.log(JSON.stringify(result, null, 2));
}

if (isCliEntrypoint(import.meta.url)) {
  main().catch((err) => {
    console.error(
      'ENS agent-status update failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
