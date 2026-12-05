import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { EVM_ADDRESS_REGEX, HEDERA_ACCOUNT_ID_REGEX } from '../src/config.js';

export const DEFAULT_HOL_BROKER_URL = 'https://hol.org/registry/api/v1/register';
export const DEFAULT_ASSAY_BASE_URL = 'https://assay.assayhbar.com';
export const DEFAULT_ASSAY_MAINNET_ACCOUNT_ID = '0.0.10976821';
export const DEFAULT_ASSAY_MAINNET_HCS_TOPIC_ID = '0.0.10976874';
export const DEFAULT_ASSAY_REFEREE_SIGNER =
  '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';
export const DEFAULT_HCS14_PROTOCOLS = ['x402', 'mcp', 'a2a', 'hcs-14'] as const;
export const DEFAULT_HCS14_CAPABILITIES = [
  'price-integrity-oracle',
  'eip712-signed-verdicts',
  'historical-block-replay',
  'x402-payments',
  'onchain-swap-guard',
  'hcs-audit-ledger',
] as const;

const httpsUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((val) => val.startsWith('https://'), {
    message: 'URL must use https://',
  });

/** Zod schema validating Assay's HOL Registry Broker HCS-14 registration payload. */
export const Hcs14RegistrationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  alias: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'Alias must be lowercase alphanumeric/hyphens'),
  description: z.string().trim().min(1).max(500),
  network: z.enum(['hedera:mainnet', 'hedera:testnet']),
  accountId: z
    .string()
    .trim()
    .regex(HEDERA_ACCOUNT_ID_REGEX, 'Expected Hedera 0.0.x account ID'),
  hcsTopicId: z
    .string()
    .trim()
    .regex(HEDERA_ACCOUNT_ID_REGEX, 'Expected Hedera 0.0.x HCS topic ID'),
  refereeSigner: z
    .string()
    .trim()
    .regex(EVM_ADDRESS_REGEX, 'Expected 0x EVM address for refereeSigner'),
  endpoint: httpsUrlSchema,
  agentCardUrl: httpsUrlSchema,
  mcpUrl: httpsUrlSchema,
  erc8004RegistrationUrl: httpsUrlSchema,
  protocols: z.array(z.string().trim().min(1)).min(1),
  capabilities: z.array(z.string().trim().min(1)).min(1),
  metadata: z
    .object({
      ensName: z.string().trim().min(1).optional(),
      erc8004AgentId: z.string().trim().min(1).optional(),
      guardAddress: z.string().trim().regex(EVM_ADDRESS_REGEX).optional(),
    })
    .optional(),
});

export type Hcs14RegistrationPayload = z.infer<typeof Hcs14RegistrationSchema>;

export interface BuildHcs14PayloadOptions {
  name?: string;
  alias?: string;
  description?: string;
  network?: 'hedera:mainnet' | 'hedera:testnet';
  accountId?: string;
  hcsTopicId?: string;
  refereeSigner?: string;
  baseUrl?: string;
  endpoint?: string;
  agentCardUrl?: string;
  mcpUrl?: string;
  erc8004RegistrationUrl?: string;
  protocols?: string[];
  capabilities?: string[];
  ensName?: string;
  erc8004AgentId?: string;
  guardAddress?: string;
}

export interface RegisterHcs14CliOptions extends BuildHcs14PayloadOptions {
  brokerUrl: string;
  dryRun: boolean;
  help: boolean;
}

export interface Hcs14SubmitResult {
  brokerUrl: string;
  status: number;
  uaid: string | null;
  response: unknown;
}

function normalizeBrokerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid broker URL: "${rawUrl}"`);
  }
  const isLocal =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`Broker URL must use https:// (got "${parsed.protocol}")`);
  }
  return trimmed;
}

function normalizeCaip2Network(raw: string): 'hedera:mainnet' | 'hedera:testnet' {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'mainnet' || trimmed === 'hedera:mainnet') return 'hedera:mainnet';
  if (trimmed === 'testnet' || trimmed === 'hedera:testnet') return 'hedera:testnet';
  throw new Error(`Unsupported network "${raw}": expected hedera:mainnet or hedera:testnet`);
}

/** Builds and Zod-validates the HOL Registry Broker HCS-14 registration payload for Assay. */
export function buildHcs14RegistrationPayload(
  opts: BuildHcs14PayloadOptions = {},
): Hcs14RegistrationPayload {
  const baseUrl = (opts.baseUrl ?? DEFAULT_ASSAY_BASE_URL).trim().replace(/\/+$/, '');
  const metadataCandidate = {
    ...(opts.ensName ? { ensName: opts.ensName } : {}),
    ...(opts.erc8004AgentId ? { erc8004AgentId: opts.erc8004AgentId } : {}),
    ...(opts.guardAddress ? { guardAddress: opts.guardAddress } : {}),
  };

  const rawPayload = {
    name: opts.name ?? 'Assay',
    alias: opts.alias ?? 'assay-price-referee',
    description:
      opts.description ??
      'Price referee for AI agents on Hedera: sells EIP-712 signed, block-replayable HBAR/USDC price-integrity verdicts over x402 and enforces on-chain swap safety via AssayGuard.',
    network: opts.network ?? 'hedera:mainnet',
    accountId: opts.accountId ?? DEFAULT_ASSAY_MAINNET_ACCOUNT_ID,
    hcsTopicId: opts.hcsTopicId ?? DEFAULT_ASSAY_MAINNET_HCS_TOPIC_ID,
    refereeSigner: opts.refereeSigner ?? DEFAULT_ASSAY_REFEREE_SIGNER,
    endpoint: opts.endpoint ?? `${baseUrl}/v1/integrity/HBAR`,
    agentCardUrl: opts.agentCardUrl ?? `${baseUrl}/.well-known/agent-card.json`,
    mcpUrl: opts.mcpUrl ?? `${baseUrl}/mcp`,
    erc8004RegistrationUrl:
      opts.erc8004RegistrationUrl ?? `${baseUrl}/.well-known/erc8004-registration.json`,
    protocols: opts.protocols ?? [...DEFAULT_HCS14_PROTOCOLS],
    capabilities: opts.capabilities ?? [...DEFAULT_HCS14_CAPABILITIES],
    ...(Object.keys(metadataCandidate).length > 0 ? { metadata: metadataCandidate } : {}),
  };

  return Hcs14RegistrationSchema.parse(rawPayload);
}

/** Parses CLI flags for `scripts/register-hcs14.ts`. */
export function parseRegisterHcs14Args(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): RegisterHcs14CliOptions {
  let brokerUrl = env.HOL_REGISTRY_BROKER_URL?.trim() || DEFAULT_HOL_BROKER_URL;
  let baseUrl = DEFAULT_ASSAY_BASE_URL;
  let name: string | undefined;
  let alias: string | undefined;
  let network: 'hedera:mainnet' | 'hedera:testnet' = 'hedera:mainnet';
  let accountId: string | undefined;
  let hcsTopicId: string | undefined;
  let refereeSigner: string | undefined;
  let endpoint: string | undefined;
  let agentCardUrl: string | undefined;
  let mcpUrl: string | undefined;
  let erc8004RegistrationUrl: string | undefined;
  let ensName: string | undefined;
  let erc8004AgentId: string | undefined;
  let guardAddress: string | undefined;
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

    const assign = (setter: (val: string) => void): boolean => {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      setter(val);
      i = nextIdx;
      return true;
    };

    if (flag === '--broker-url') { assign((v) => { brokerUrl = v; }); continue; }
    if (flag === '--base-url') { assign((v) => { baseUrl = v; }); continue; }
    if (flag === '--name') { assign((v) => { name = v; }); continue; }
    if (flag === '--alias') { assign((v) => { alias = v; }); continue; }
    if (flag === '--network') { assign((v) => { network = normalizeCaip2Network(v); }); continue; }
    if (flag === '--account-id') { assign((v) => { accountId = v; }); continue; }
    if (flag === '--topic-id') { assign((v) => { hcsTopicId = v; }); continue; }
    if (flag === '--referee-signer') { assign((v) => { refereeSigner = v; }); continue; }
    if (flag === '--endpoint') { assign((v) => { endpoint = v; }); continue; }
    if (flag === '--agent-card-url') { assign((v) => { agentCardUrl = v; }); continue; }
    if (flag === '--mcp-url') { assign((v) => { mcpUrl = v; }); continue; }
    if (flag === '--erc8004-url') { assign((v) => { erc8004RegistrationUrl = v; }); continue; }
    if (flag === '--ens-name') { assign((v) => { ensName = v; }); continue; }
    if (flag === '--erc8004-agent-id') { assign((v) => { erc8004AgentId = v; }); continue; }
    if (flag === '--guard-address') { assign((v) => { guardAddress = v; }); continue; }

    throw new Error(`Unknown argument: ${raw}`);
  }

  return {
    brokerUrl: normalizeBrokerUrl(brokerUrl),
    baseUrl,
    name,
    alias,
    network,
    accountId,
    hcsTopicId,
    refereeSigner,
    endpoint,
    agentCardUrl,
    mcpUrl,
    erc8004RegistrationUrl,
    ensName,
    erc8004AgentId,
    guardAddress,
    dryRun,
    help,
  };
}

function extractUaidFromResponse(body: unknown): string | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }
  const obj = body as Record<string, unknown>;
  if (typeof obj.uaid === 'string' && obj.uaid.trim() !== '') {
    return obj.uaid.trim();
  }
  const agent = obj.agent;
  if (agent && typeof agent === 'object' && !Array.isArray(agent)) {
    const nested = (agent as Record<string, unknown>).uaid;
    if (typeof nested === 'string' && nested.trim() !== '') {
      return nested.trim();
    }
  }
  const data = obj.data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const nested = (data as Record<string, unknown>).uaid;
    if (typeof nested === 'string' && nested.trim() !== '') {
      return nested.trim();
    }
  }
  return null;
}

/** POSTs a validated HCS-14 registration payload to the HOL Registry Broker. */
export async function submitHcs14Registration(opts: {
  brokerUrl?: string;
  payload: Hcs14RegistrationPayload;
  apiKey?: string | null;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<Hcs14SubmitResult> {
  const brokerUrl = normalizeBrokerUrl(opts.brokerUrl ?? DEFAULT_HOL_BROKER_URL);
  const validated = Hcs14RegistrationSchema.parse(opts.payload);
  const fetchImpl = opts.fetchFn ?? fetch;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const trimmedApiKey = opts.apiKey?.trim();
  if (trimmedApiKey) {
    headers['x-api-key'] = trimmedApiKey;
  }

  const response = await fetchImpl(brokerUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(validated),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
  });

  const rawText = await response.text();
  let parsedBody: unknown = rawText;
  if (rawText.trim() !== '') {
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      parsedBody = { raw: rawText };
    }
  } else {
    parsedBody = null;
  }

  if (!response.ok) {
    throw new Error(
      `HOL Registry Broker returned HTTP ${response.status}: ${typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody)}`,
    );
  }

  return {
    brokerUrl,
    status: response.status,
    uaid: extractUaidFromResponse(parsedBody),
    response: parsedBody,
  };
}

function printUsage(): void {
  console.log(`Usage: tsx scripts/register-hcs14.ts [options]

Options:
  --broker-url <url>      HOL Registry Broker endpoint (default: ${DEFAULT_HOL_BROKER_URL})
  --base-url <url>        Assay public HTTPS origin (default: ${DEFAULT_ASSAY_BASE_URL})
  --network <net>         hedera:mainnet | hedera:testnet (default: hedera:mainnet)
  --account-id <0.0.x>    Assay Trader Hedera account ID (default: ${DEFAULT_ASSAY_MAINNET_ACCOUNT_ID})
  --topic-id <0.0.x>      Assay HCS topic ID (default: ${DEFAULT_ASSAY_MAINNET_HCS_TOPIC_ID})
  --referee-signer <0x..> Referee EIP-712 signer address (default: ${DEFAULT_ASSAY_REFEREE_SIGNER})
  --ens-name <name>       Optional ENSv2 name for metadata
  --erc8004-agent-id <id> Optional ERC-8004 agent ID for metadata
  --guard-address <0x..>  Optional AssayGuard contract address for metadata
  --dry-run               Validate and print target broker URL and JSON payload offline
  -h, --help              Show help`);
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
  const opts = parseRegisterHcs14Args(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const payload = buildHcs14RegistrationPayload(opts);

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          brokerUrl: opts.brokerUrl,
          method: 'POST',
          payload,
        },
        null,
        2,
      ),
    );
    return;
  }

  const result = await submitHcs14Registration({
    brokerUrl: opts.brokerUrl,
    payload,
    apiKey: process.env.HOL_API_KEY,
  });

  console.log(JSON.stringify(result, null, 2));
  if (result.uaid) {
    console.log(`HCS14_UAID=${result.uaid}`);
  }
}

if (isCliEntrypoint(import.meta.url)) {
  main().catch((err) => {
    console.error(
      'HCS-14 registration failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
