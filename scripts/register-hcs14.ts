import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { EVM_ADDRESS_REGEX, HEDERA_ACCOUNT_ID_REGEX } from '../src/config.js';
import { getUsdcAssetId } from '../src/x402/index.js';

export const DEFAULT_HOL_BROKER_URL = 'https://hol.org/registry/api/v1/register';
export const DEFAULT_HOL_REGISTRY = 'hashgraph-online';
export const DEFAULT_HOL_COMMUNICATION_PROTOCOL = 'a2a' as const;
/** HCS-11 `ProfileType.AI_AGENT = 1` */
export const HCS11_PROFILE_TYPE_AI_AGENT = 1 as const;
/** HCS-11 `AIAgentType.AUTONOMOUS = 1` */
export const HCS11_AI_AGENT_TYPE_AUTONOMOUS = 1 as const;
/** HCS-11 `AIAgentCapability`: DATA_INTEGRATION (8), MARKET_INTELLIGENCE (9), TRANSACTION_ANALYTICS (10) */
export const HCS11_DEFAULT_CAPABILITY_CODES = [8, 9, 10] as const;

export const DEFAULT_ASSAY_BASE_URL = 'https://assay.assayhbar.com';
export const DEFAULT_ASSAY_MAINNET_ACCOUNT_ID = '0.0.10976821';
export const DEFAULT_ASSAY_MAINNET_HCS_TOPIC_ID = '0.0.10976874';
export const DEFAULT_ASSAY_REFEREE_SIGNER =
  '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';
export const DEFAULT_ASSAY_MODEL = 'claude-sonnet-4-5';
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

/** Zod schema for HCS-11 `ProfileType.AI_AGENT` profile inside HOL `AgentRegistrationRequest`. */
export const Hcs11ProfileSchema = z.object({
  version: z.literal('1.0'),
  type: z.literal(HCS11_PROFILE_TYPE_AI_AGENT),
  display_name: z.string().trim().min(1).max(120),
  alias: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'Alias must be lowercase alphanumeric/hyphens'),
  bio: z.string().trim().min(1).max(500),
  aiAgent: z.object({
    type: z.literal(HCS11_AI_AGENT_TYPE_AUTONOMOUS),
    model: z.string().trim().min(1).max(120),
    capabilities: z.array(z.number().int().nonnegative()).min(1),
    creator: z.string().trim().min(1).max(120),
  }),
  properties: z.object({
    tags: z.array(z.string().trim().min(1)).min(1),
  }),
});

/**
 * Zod schema validating Assay's HOL Registry Broker `AgentRegistrationRequest` payload
 * (`@hashgraphonline/standards-sdk`: `profile`, `communicationProtocol`, `registry`, `endpoint`, `metadata`).
 */
export const Hcs14RegistrationSchema = z.object({
  profile: Hcs11ProfileSchema,
  communicationProtocol: z.enum(['a2a', 'mcp']),
  registry: z.string().trim().min(1),
  endpoint: httpsUrlSchema,
  additionalRegistries: z.array(z.string().trim().min(1)).min(1).optional(),
  metadata: z.object({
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
    x402Endpoint: httpsUrlSchema,
    agentCardUrl: httpsUrlSchema,
    mcpUrl: httpsUrlSchema,
    erc8004RegistrationUrl: httpsUrlSchema,
    protocols: z.array(z.string().trim().min(1)).min(1),
    capabilities: z.array(z.string().trim().min(1)).min(1),
    payment: z.object({
      protocol: z.literal('x402'),
      network: z.enum(['hedera:mainnet', 'hedera:testnet']),
      asset: z.string().trim().regex(HEDERA_ACCOUNT_ID_REGEX),
      payTo: z.string().trim().regex(HEDERA_ACCOUNT_ID_REGEX),
      priceOkUsd: z.number().positive(),
      priceAlertUsd: z.number().positive(),
    }),
    ensName: z.string().trim().min(1).optional(),
    erc8004AgentId: z.string().trim().min(1).optional(),
    guardAddress: z.string().trim().regex(EVM_ADDRESS_REGEX).optional(),
  }),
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
  communicationProtocol?: 'a2a' | 'mcp';
  registry?: string;
  additionalRegistries?: string[];
  model?: string;
  protocols?: string[];
  capabilities?: string[];
  capabilityCodes?: number[];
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
  const host = parsed.hostname.toLowerCase();
  const isLocal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1';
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

function normalizeCommunicationProtocol(raw: string): 'a2a' | 'mcp' {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'a2a' || trimmed === 'mcp') return trimmed;
  throw new Error(`Unsupported communicationProtocol "${raw}": expected a2a or mcp`);
}

/**
 * Builds and Zod-validates Assay's HOL Registry Broker `AgentRegistrationRequest` payload.
 */
export function buildHcs14RegistrationPayload(
  opts: BuildHcs14PayloadOptions = {},
): Hcs14RegistrationPayload {
  const baseUrl = (opts.baseUrl ?? DEFAULT_ASSAY_BASE_URL).trim().replace(/\/+$/, '');
  const network = opts.network ?? 'hedera:mainnet';
  const accountId = opts.accountId ?? DEFAULT_ASSAY_MAINNET_ACCOUNT_ID;
  const communicationProtocol = opts.communicationProtocol ?? DEFAULT_HOL_COMMUNICATION_PROTOCOL;
  const agentCardUrl = opts.agentCardUrl ?? `${baseUrl}/.well-known/agent-card.json`;
  const mcpUrl = opts.mcpUrl ?? `${baseUrl}/mcp`;
  const x402Endpoint = `${baseUrl}/v1/integrity/HBAR`;
  const defaultProtocolEndpoint = communicationProtocol === 'mcp' ? mcpUrl : agentCardUrl;
  const endpoint = opts.endpoint ?? defaultProtocolEndpoint;
  const displayName = opts.name ?? 'Assay';
  const alias = opts.alias ?? 'assay-price-referee';
  const bio =
    opts.description ??
    'Price referee for AI agents on Hedera: sells EIP-712 signed, block-replayable HBAR/USDC price-integrity verdicts over x402 and enforces on-chain swap safety via AssayGuard.';
  const usdcAsset = getUsdcAssetId(network === 'hedera:testnet' ? 'testnet' : 'mainnet');

  const rawPayload = {
    profile: {
      version: '1.0' as const,
      type: HCS11_PROFILE_TYPE_AI_AGENT,
      display_name: displayName,
      alias,
      bio,
      aiAgent: {
        type: HCS11_AI_AGENT_TYPE_AUTONOMOUS,
        model: opts.model ?? DEFAULT_ASSAY_MODEL,
        capabilities: opts.capabilityCodes ?? [...HCS11_DEFAULT_CAPABILITY_CODES],
        creator: 'Assay',
      },
      properties: {
        tags: ['hedera', 'x402', 'mcp', 'a2a', 'hcs-14', 'oracle', 'defi', 'saucerswap'],
      },
    },
    communicationProtocol,
    registry: opts.registry ?? DEFAULT_HOL_REGISTRY,
    endpoint,
    ...(opts.additionalRegistries && opts.additionalRegistries.length > 0
      ? { additionalRegistries: opts.additionalRegistries }
      : {}),
    metadata: {
      network,
      accountId,
      hcsTopicId: opts.hcsTopicId ?? DEFAULT_ASSAY_MAINNET_HCS_TOPIC_ID,
      refereeSigner: opts.refereeSigner ?? DEFAULT_ASSAY_REFEREE_SIGNER,
      x402Endpoint,
      agentCardUrl,
      mcpUrl,
      erc8004RegistrationUrl:
        opts.erc8004RegistrationUrl ?? `${baseUrl}/.well-known/erc8004-registration.json`,
      protocols: opts.protocols ?? [...DEFAULT_HCS14_PROTOCOLS],
      capabilities: opts.capabilities ?? [...DEFAULT_HCS14_CAPABILITIES],
      payment: {
        protocol: 'x402' as const,
        network,
        asset: usdcAsset,
        payTo: accountId,
        priceOkUsd: 0.01,
        priceAlertUsd: 0.02,
      },
      ...(opts.ensName ? { ensName: opts.ensName } : {}),
      ...(opts.erc8004AgentId ? { erc8004AgentId: opts.erc8004AgentId } : {}),
      ...(opts.guardAddress ? { guardAddress: opts.guardAddress } : {}),
    },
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
  let description: string | undefined;
  let network: 'hedera:mainnet' | 'hedera:testnet' = 'hedera:mainnet';
  let accountId: string | undefined;
  let hcsTopicId: string | undefined;
  let refereeSigner: string | undefined;
  let endpoint: string | undefined;
  let agentCardUrl: string | undefined;
  let mcpUrl: string | undefined;
  let erc8004RegistrationUrl: string | undefined;
  let communicationProtocol: 'a2a' | 'mcp' | undefined;
  let registry: string | undefined;
  let model: string | undefined;
  const additionalRegistries: string[] = [];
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

    const assign = (setter: (val: string) => void): void => {
      const [val, nextIdx] = readFlagValue(i, flag, inlineVal);
      setter(val);
      i = nextIdx;
    };

    if (flag === '--broker-url') { assign((v) => { brokerUrl = v; }); continue; }
    if (flag === '--base-url') { assign((v) => { baseUrl = v; }); continue; }
    if (flag === '--name') { assign((v) => { name = v; }); continue; }
    if (flag === '--alias') { assign((v) => { alias = v; }); continue; }
    if (flag === '--description') { assign((v) => { description = v; }); continue; }
    if (flag === '--network') { assign((v) => { network = normalizeCaip2Network(v); }); continue; }
    if (flag === '--account-id') { assign((v) => { accountId = v; }); continue; }
    if (flag === '--topic-id') { assign((v) => { hcsTopicId = v; }); continue; }
    if (flag === '--referee-signer') { assign((v) => { refereeSigner = v; }); continue; }
    if (flag === '--endpoint') { assign((v) => { endpoint = v; }); continue; }
    if (flag === '--agent-card-url') { assign((v) => { agentCardUrl = v; }); continue; }
    if (flag === '--mcp-url') { assign((v) => { mcpUrl = v; }); continue; }
    if (flag === '--erc8004-url') { assign((v) => { erc8004RegistrationUrl = v; }); continue; }
    if (flag === '--communication-protocol' || flag === '--protocol') {
      assign((v) => { communicationProtocol = normalizeCommunicationProtocol(v); });
      continue;
    }
    if (flag === '--registry') { assign((v) => { registry = v; }); continue; }
    if (flag === '--model') { assign((v) => { model = v; }); continue; }
    if (flag === '--additional-registry') {
      assign((v) => {
        const trimmed = v.trim();
        if (trimmed) additionalRegistries.push(trimmed);
      });
      continue;
    }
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
    description,
    network,
    accountId,
    hcsTopicId,
    refereeSigner,
    endpoint,
    agentCardUrl,
    mcpUrl,
    erc8004RegistrationUrl,
    communicationProtocol,
    registry,
    model,
    ...(additionalRegistries.length > 0 ? { additionalRegistries } : {}),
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

/** POSTs a validated HCS-14 `AgentRegistrationRequest` payload to the HOL Registry Broker. */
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
    redirect: 'error',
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
    const authHint =
      (response.status === 401 || response.status === 403) && !trimmedApiKey
        ? ' (set HOL_API_KEY in environment for Registry Broker authentication)'
        : '';
    throw new Error(
      `HOL Registry Broker returned HTTP ${response.status}${authHint}: ${typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody)}`,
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
  --broker-url <url>             HOL Registry Broker endpoint (default: ${DEFAULT_HOL_BROKER_URL})
  --base-url <url>               Assay public HTTPS origin (default: ${DEFAULT_ASSAY_BASE_URL})
  --communication-protocol <p>   a2a | mcp (default: ${DEFAULT_HOL_COMMUNICATION_PROTOCOL})
  --registry <name>              Target registry namespace (default: ${DEFAULT_HOL_REGISTRY})
  --additional-registry <id>     Optional extra registry target (repeatable)
  --network <net>                hedera:mainnet | hedera:testnet (default: hedera:mainnet)
  --account-id <0.0.x>           Assay Trader Hedera account ID (default: ${DEFAULT_ASSAY_MAINNET_ACCOUNT_ID})
  --topic-id <0.0.x>             Assay HCS topic ID (default: ${DEFAULT_ASSAY_MAINNET_HCS_TOPIC_ID})
  --referee-signer <0x..>        Referee EIP-712 signer address (default: ${DEFAULT_ASSAY_REFEREE_SIGNER})
  --ens-name <name>              Optional ENSv2 name for metadata
  --erc8004-agent-id <id>        Optional ERC-8004 agent ID for metadata
  --guard-address <0x..>         Optional AssayGuard contract address for metadata
  --dry-run                      Validate and print target broker URL and AgentRegistrationRequest offline
  -h, --help                     Show help`);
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
