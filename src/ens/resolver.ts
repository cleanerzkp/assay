import {
  bytesToHex,
  createPublicClient,
  http,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import { ENSV2_SEPOLIA, HEDERA_ADDRESSES } from '../config.js';
import type { EnsFleetAgentRecord, EnsResolution } from '../types.js';

/** Minimal viem PublicClient surface required for ENSv2 resolution (testable seam). */
export interface IEnsPublicClient {
  getEnsAddress(args: {
    name: string;
    coinType?: bigint;
    universalResolverAddress?: Address;
  }): Promise<Address | null>;
  getEnsText(args: {
    name: string;
    key: string;
    universalResolverAddress?: Address;
  }): Promise<string | null>;
}

export interface ResolveAssayEnsOptions {
  /** Optional ERC-8004 agent token ID to probe exact ENSIP-25 agent-registration[<erc7930>][<id>] key */
  erc8004AgentId?: string | null;
}

const TEXT_ENCODER = new TextEncoder();

/**
 * RFC 1035 DNS wire-format encoding required by ENSv2 PermissionedResolver methods
 * (e.g. `setText(bytes name, string key, string value)`).
 *
 * Example: `referee.assay.eth` -> `0x07726566657265650561737361790365746800`
 */
export function dnsEncodeName(name: string): Hex {
  const trimmed = name.trim().replace(/\.+$/, '');
  if (trimmed === '') {
    return '0x00';
  }

  const normalized = normalize(trimmed);
  const labels = normalized.split('.');
  const chunks: Uint8Array[] = [];
  let totalBytes = 1; // trailing root zero byte

  for (const label of labels) {
    const encoded = TEXT_ENCODER.encode(label);
    if (encoded.length === 0) {
      throw new Error(`Invalid ENS name "${name}": empty label`);
    }
    if (encoded.length > 63) {
      throw new Error(`Invalid ENS name "${name}": label "${label}" exceeds 63 bytes`);
    }
    const packet = new Uint8Array(1 + encoded.length);
    packet[0] = encoded.length;
    packet.set(encoded, 1);
    chunks.push(packet);
    totalBytes += packet.length;
  }

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  out[offset] = 0;

  return bytesToHex(out);
}

/**
 * Encodes an EVM chain ID + 20-byte address into an ERC-7930 Interoperable Address hex string
 * for ENSIP-25 `agent-registration[<erc7930>][<agentId>]` keys.
 *
 * Layout: version(2B=0x0001) | chainType(2B=0x0000 for EIP-155) | chainRefLen(1B) | chainRef | addrLen(1B=0x14) | addr(20B)
 */
export function encodeErc7930Address(chainId: number, address: Address): Hex {
  if (!Number.isInteger(chainId) || chainId <= 0) {
    throw new Error(`Invalid EIP-155 chainId for ERC-7930: ${chainId}`);
  }
  if (!isAddress(address)) {
    throw new Error(`Invalid EVM address for ERC-7930: ${address}`);
  }

  let chainHex = chainId.toString(16);
  if (chainHex.length % 2 !== 0) {
    chainHex = `0${chainHex}`;
  }
  const chainRefLenHex = (chainHex.length / 2).toString(16).padStart(2, '0');
  const cleanAddr = address.slice(2).toLowerCase();

  return `0x00010000${chainRefLenHex}${chainHex}14${cleanAddr}` as Hex;
}

/** Canonical ERC-7930 representation of Hedera testnet (chain 296) ERC-8004 Identity Registry */
export const HEDERA_TESTNET_ERC8004_ERC7930: Hex = encodeErc7930Address(
  HEDERA_ADDRESSES.testnet.chainId,
  HEDERA_ADDRESSES.testnet.erc8004IdentityRegistry,
);

/** Builds an ENSIP-25 text record key: `agent-registration[<erc7930>][<agentId>]` */
export function buildEnsip25RegistrationKey(
  agentId: string,
  registryErc7930: Hex = HEDERA_TESTNET_ERC8004_ERC7930,
): string {
  return `agent-registration[${registryErc7930}][${agentId}]`;
}

const DISALLOWED_ENS_CHARS_REGEX = /[\s\u0000-\u001f\u007f"'`<>\\/?#&=;:@,[\]{}()]/;

/**
 * Redacts HTTP(S) URLs (including embedded credentials/tokens) and strips multi-line
 * stack/internal traces before returning an error message to HTTP or MCP callers.
 */
export function sanitizeErrorMessage(err: unknown, maxLength: number = 300): string {
  const firstLine =
    err instanceof Error
      ? (err.message.split('\n').find((line) => line.trim() !== '') ?? err.message)
      : String(err);
  const redacted = firstLine.replace(/https?:\/\/[^\s"'`<>]+/gi, '[REDACTED_URL]').trim();
  if (!redacted) {
    return 'Internal error';
  }
  return redacted.length > maxLength ? `${redacted.slice(0, maxLength)}...` : redacted;
}

/**
 * Validates and normalizes an untrusted ENSv2 name input (max 255 chars, RFC 1035 labels <= 63B,
 * no whitespace, control characters, quotes, or URL/HTML delimiter characters).
 */
export function validateEnsNameInput(
  raw: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, error: 'ENS name must not be empty' };
  }
  if (trimmed.length > 255) {
    return { ok: false, error: 'ENS name must be at most 255 characters' };
  }
  if (DISALLOWED_ENS_CHARS_REGEX.test(trimmed)) {
    return { ok: false, error: 'ENS name contains invalid characters' };
  }
  const withoutTrailingDot = trimmed.replace(/\.+$/, '');
  if (withoutTrailingDot === '' || trimmed.endsWith('..') || trimmed.startsWith('.')) {
    return { ok: false, error: 'ENS name must not contain empty labels' };
  }
  try {
    dnsEncodeName(withoutTrailingDot);
    const normalized = normalize(withoutTrailingDot);
    if (normalized.length > 255 || DISALLOWED_ENS_CHARS_REGEX.test(normalized)) {
      return { ok: false, error: 'Normalized ENS name is invalid' };
    }
    return { ok: true, name: normalized };
  } catch (err) {
    return { ok: false, error: sanitizeErrorMessage(err) };
  }
}

function formatError(err: unknown): string {
  return sanitizeErrorMessage(err);
}

function emptyFleetRecord(name: string): EnsFleetAgentRecord {
  return {
    name,
    ethAddress: null,
    hederaAddress: null,
    status: null,
    endpointWeb: null,
  };
}

async function safeGetAddress(
  client: IEnsPublicClient,
  name: string,
  coinType: bigint,
  label: string,
  errors: string[],
): Promise<Address | null> {
  try {
    const addr = await client.getEnsAddress({
      name,
      coinType,
      universalResolverAddress: ENSV2_SEPOLIA.universalResolver,
    });
    if (!addr || !isAddress(addr) || addr.toLowerCase() === zeroAddress) return null;
    return addr;
  } catch (err) {
    errors.push(`${label}: ${formatError(err)}`);
    return null;
  }
}

async function safeGetText(
  client: IEnsPublicClient,
  name: string,
  key: string,
  label: string,
  errors: string[],
): Promise<string | null> {
  try {
    const val = await client.getEnsText({
      name,
      key,
      universalResolverAddress: ENSV2_SEPOLIA.universalResolver,
    });
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  } catch (err) {
    errors.push(`${label}: ${formatError(err)}`);
    return null;
  }
}

async function resolveFleetSubname(
  client: IEnsPublicClient,
  subname: string,
  errors: string[],
): Promise<EnsFleetAgentRecord> {
  const ethCoin = ENSV2_SEPOLIA.ethCoinType;
  const hederaCoin = ENSV2_SEPOLIA.hederaCoinType;

  const [ethAddress, hederaAddress, status, endpointWeb] = await Promise.all([
    safeGetAddress(client, subname, ethCoin, `${subname}:addr(60)`, errors),
    safeGetAddress(client, subname, hederaCoin, `${subname}:addr(hedera)`, errors),
    safeGetText(client, subname, 'agent-status', `${subname}:text(agent-status)`, errors),
    safeGetText(
      client,
      subname,
      'agent-endpoint[web]',
      `${subname}:text(agent-endpoint[web])`,
      errors,
    ),
  ]);

  return {
    name: subname,
    ethAddress,
    hederaAddress,
    status,
    endpointWeb,
  };
}

/**
 * Resolves Assay's ENSv2 identity and fleet subnames (`referee.<name>`, `trader.<name>`)
 * on Sepolia via the ENSv2 Universal Resolver.
 *
 * Never throws on unregistered names, missing text keys, or RPC failures; returns
 * a structured `EnsResolution` with captured errors.
 */
export async function resolveAssayEns(
  name: string,
  rpcUrl: string = ENSV2_SEPOLIA.defaultRpcUrl,
  clientOverride?: IEnsPublicClient,
  options?: ResolveAssayEnsOptions,
): Promise<EnsResolution> {
  const errors: string[] = [];
  const rawName = name.trim();

  let normalizedName = rawName;
  try {
    if (rawName === '') {
      throw new Error('ENS name must not be empty');
    }
    normalizedName = normalize(rawName);
  } catch (err) {
    errors.push(`normalize: ${formatError(err)}`);
    return {
      name: rawName,
      chain: 'sepolia',
      universalResolver: ENSV2_SEPOLIA.universalResolver,
      resolved: false,
      signerAddress: null,
      hederaAccountEvm: null,
      agentContext: null,
      endpointWeb: null,
      endpointMcp: null,
      agentRegistration: null,
      paymentPreference: null,
      hcsTopic: null,
      agentStatus: null,
      fleet: {
        referee: emptyFleetRecord(`referee.${rawName || 'assay.eth'}`),
        trader: emptyFleetRecord(`trader.${rawName || 'assay.eth'}`),
      },
      errors,
    };
  }

  const client: IEnsPublicClient =
    clientOverride ??
    createPublicClient({
      chain: sepolia,
      transport: http(rpcUrl),
    });

  const ethCoin = ENSV2_SEPOLIA.ethCoinType;
  const hederaCoin = ENSV2_SEPOLIA.hederaCoinType;
  const refereeName = `referee.${normalizedName}`;
  const traderName = `trader.${normalizedName}`;

  // Probe ENSIP-25 ERC-7930 key (when agentId is known), registry-scoped key, and plain fallback key.
  const registrationKeys: string[] = [];
  if (options?.erc8004AgentId && options.erc8004AgentId.trim() !== '') {
    registrationKeys.push(buildEnsip25RegistrationKey(options.erc8004AgentId.trim()));
  }
  registrationKeys.push(
    `agent-registration[${HEDERA_TESTNET_ERC8004_ERC7930}]`,
    'agent-registration',
  );

  const [
    signerAddress,
    hederaAccountEvm,
    agentContext,
    endpointWeb,
    endpointMcp,
    paymentPreference,
    hcsTopic,
    agentStatus,
    registrationCandidates,
    refereeFleet,
    traderFleet,
  ] = await Promise.all([
    safeGetAddress(client, normalizedName, ethCoin, 'addr(60)', errors),
    safeGetAddress(client, normalizedName, hederaCoin, 'addr(hedera)', errors),
    safeGetText(client, normalizedName, 'agent-context', 'text(agent-context)', errors),
    safeGetText(client, normalizedName, 'agent-endpoint[web]', 'text(agent-endpoint[web])', errors),
    safeGetText(client, normalizedName, 'agent-endpoint[mcp]', 'text(agent-endpoint[mcp])', errors),
    safeGetText(client, normalizedName, 'payment-preference', 'text(payment-preference)', errors),
    safeGetText(client, normalizedName, 'hcs-topic', 'text(hcs-topic)', errors),
    safeGetText(client, normalizedName, 'agent-status', 'text(agent-status)', errors),
    Promise.all(
      registrationKeys.map((key) =>
        safeGetText(client, normalizedName, key, `text(${key})`, errors),
      ),
    ),
    resolveFleetSubname(client, refereeName, errors),
    resolveFleetSubname(client, traderName, errors),
  ]);

  const agentRegistration = registrationCandidates.find((val) => val !== null) ?? null;

  const resolved = Boolean(
    signerAddress ||
      hederaAccountEvm ||
      agentContext ||
      endpointWeb ||
      endpointMcp ||
      agentRegistration ||
      paymentPreference ||
      hcsTopic ||
      agentStatus ||
      refereeFleet.ethAddress ||
      refereeFleet.hederaAddress ||
      traderFleet.ethAddress ||
      traderFleet.hederaAddress,
  );

  return {
    name: normalizedName,
    chain: 'sepolia',
    universalResolver: ENSV2_SEPOLIA.universalResolver,
    resolved,
    signerAddress,
    hederaAccountEvm,
    agentContext,
    endpointWeb,
    endpointMcp,
    agentRegistration,
    paymentPreference,
    hcsTopic,
    agentStatus,
    fleet: {
      referee: refereeFleet,
      trader: traderFleet,
    },
    errors,
  };
}
