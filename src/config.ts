import type { Address, Hex } from 'viem';
import { generatePrivateKey } from 'viem/accounts';
import type { AssayConfig, HederaNetwork } from './types.js';

/** Fixed 32-byte salt for Assay EIP-712 domain (no verifyingContract per spec) */
export const ASSAY_EIP712_SALT: Hex =
  '0x61737361792d70726963652d726566657265652d763100000000000000000001';

export const ASSAY_EIP712_TYPES = {
  SnapshotVerdict: [
    { name: 'v', type: 'uint8' },
    { name: 'id', type: 'string' },
    { name: 'asset', type: 'string' },
    { name: 'ts', type: 'uint64' },
    { name: 'status', type: 'string' },
    { name: 'reason', type: 'string' },
    { name: 'policy', type: 'string' },
    { name: 'hbarUsdRoundId', type: 'uint80' },
    { name: 'hbarUsdAnswer', type: 'int256' },
    { name: 'hbarUsdUpdatedAt', type: 'uint64' },
    { name: 'usdcUsdRoundId', type: 'uint80' },
    { name: 'usdcUsdAnswer', type: 'int256' },
    { name: 'usdcUsdUpdatedAt', type: 'uint64' },
    { name: 'oraclePriceUsdc', type: 'string' },
    { name: 'poolId', type: 'string' },
    { name: 'poolBlock', type: 'uint64' },
    { name: 'poolWindowSec', type: 'uint32' },
    { name: 'poolMeanTick', type: 'int24' },
    { name: 'poolTwap', type: 'string' },
    { name: 'poolSpot', type: 'string' },
    { name: 'thirdSource', type: 'string' },
    { name: 'thirdPrice', type: 'string' },
    { name: 'thirdTime', type: 'uint64' },
    { name: 'gapOraclePoolBps', type: 'uint32' },
    { name: 'gapOracleThirdBps', type: 'int32' },
    { name: 'gapPoolThirdBps', type: 'int32' },
  ],
} as const;

export const HEDERA_ADDRESSES = {
  mainnet: {
    chainId: 295 as const,
    mirrorNodeBaseUrl: 'https://mainnet-public.mirrornode.hedera.com',
    hashScanBaseUrl: 'https://hashscan.io/mainnet',
    poolEntityId: '0.0.3964804',
    /** 0.0.3964804 -> CREATE2 EVM address (required for on-chain HSCS calls; long-zero returns 0x) */
    poolEvm: '0xC5B707348dA504E9Be1bD4E21525459830e7B11d' as Address,
    poolFee: 1500,
    swapRouterEntityId: '0.0.3949434',
    /** 0.0.3949434 -> 0x3c437a */
    swapRouterEvm: '0x00000000000000000000000000000000003c437a' as Address,
    whbarEntityId: '0.0.1456986',
    /** 0.0.1456986 -> 0x163b5a */
    whbarEvm: '0x0000000000000000000000000000000000163b5a' as Address,
    whbarDecimals: 8,
    usdcEntityId: '0.0.456858',
    /** 0.0.456858 -> 0x6f89a */
    usdcEvm: '0x000000000000000000000000000000000006f89a' as Address,
    usdcDecimals: 6,
    chainlinkHbarUsd: '0xAF685FB45C12b92b5054ccb9313e135525F9b5d5' as Address,
    chainlinkUsdcUsd: '0x2b358642c7C37b6e400911e4FE41770424a7349F' as Address,
    chainlinkUsdtUsd: '0x8F4978D9e5eA44bF915611b73f45003c61f1BC79' as Address,
    supraPushOracle: '0xD02cc7a670047b6b012556A88e275c685d25e0c9' as Address,
    supraHbarUsdtPairId: 75n,
    htsSystemContract: '0x0000000000000000000000000000000000000167' as Address,
  },
  testnet: {
    chainId: 296 as const,
    mirrorNodeBaseUrl: 'https://testnet.mirrornode.hedera.com',
    hashScanBaseUrl: 'https://hashscan.io/testnet',
    // No canonical SaucerSwap V2 WHBAR/USDC pool or Chainlink USDT/USD feed on Hedera testnet;
    // never reuse mainnet entity 0.0.3964804 or mainnet USDT/USD proxy on chainId 296.
    poolEntityId: null as string | null,
    poolEvm: null as Address | null,
    poolFee: 1500,
    swapRouterEntityId: '0.0.1414040',
    swapRouterEvm: '0x0000000000000000000000000000000000159398' as Address,
    whbarEntityId: '0.0.15058',
    whbarEvm: '0x0000000000000000000000000000000000003ad2' as Address,
    whbarDecimals: 8,
    usdcEntityId: '0.0.429274',
    usdcEvm: '0x0000000000000000000000000000000000068cda' as Address,
    usdcDecimals: 6,
    chainlinkHbarUsd: '0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a' as Address,
    chainlinkUsdcUsd: '0xb632a7e7e02d76c0Ce99d9C62c7a2d1B5F92B6B5' as Address,
    chainlinkUsdtUsd: null as Address | null,
    supraPushOracle: null as Address | null,
    supraHbarUsdtPairId: 75n,
    htsSystemContract: '0x0000000000000000000000000000000000000167' as Address,
    erc8004IdentityRegistry: '0x8004A818BFB912233c491871b3d84c89A494BD9e' as Address,
  },
} as const;

export const ENSV2_SEPOLIA = {
  universalResolver: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' as Address,
  hederaCoinType: 0x80000127n,
  ethCoinType: 60n,
  defaultRpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
} as const;

export const HEDERA_ACCOUNT_ID_REGEX = /^0\.0\.[1-9]\d*$/;
export const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;
export const PRIVATE_KEY_HEX_REGEX = /^0x[0-9a-fA-F]{64}$/;

export function isValidHederaAccountId(value: string | null | undefined): value is string {
  return typeof value === 'string' && HEDERA_ACCOUNT_ID_REGEX.test(value.trim());
}

export function getEip712Domain(chainId: number = 295) {
  return {
    name: 'Assay',
    version: '1',
    chainId,
    salt: ASSAY_EIP712_SALT,
  } as const;
}

export function hashScanTxUrl(network: HederaNetwork, txIdOrHash: string): string {
  const base = HEDERA_ADDRESSES[network].hashScanBaseUrl;
  const trimmed = txIdOrHash.trim();
  const normalized = trimmed.replace(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/, '$1-$2-$3');
  return `${base}/transaction/${encodeURIComponent(normalized)}`;
}

export function hashScanTopicUrl(network: HederaNetwork, topicId: string): string {
  const base = HEDERA_ADDRESSES[network].hashScanBaseUrl;
  return `${base}/topic/${encodeURIComponent(topicId)}`;
}

export function hashScanContractUrl(network: HederaNetwork, contractIdOrAddr: string): string {
  const base = HEDERA_ADDRESSES[network].hashScanBaseUrl;
  return `${base}/contract/${encodeURIComponent(contractIdOrAddr)}`;
}

function parseOptionalNumber(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseOptionalAddress(raw: string | undefined): Address | null {
  if (!raw || raw.trim() === '') return null;
  const trimmed = raw.trim();
  if (!EVM_ADDRESS_REGEX.test(trimmed)) {
    throw new Error(`Invalid EVM address in environment: ${trimmed}`);
  }
  return trimmed as Address;
}

function parseOptionalHexKey(raw: string | undefined): Hex | null {
  if (!raw || raw.trim() === '') return null;
  const trimmed = raw.trim().startsWith('0x') ? raw.trim() : `0x${raw.trim()}`;
  if (!PRIVATE_KEY_HEX_REGEX.test(trimmed)) {
    throw new Error('REFEREE_PRIVATE_KEY must be a 32-byte hex private key');
  }
  return trimmed as Hex;
}

/**
 * Resolves the Referee EIP-712 signing key.
 * HARD RULE (H1): Refuses to boot in production with an ephemeral random key.
 */
export function resolveRefereePrivateKey(
  configuredKey: Hex | null,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): Hex {
  if (configuredKey) {
    return configuredKey;
  }
  if ((nodeEnv ?? '').trim().toLowerCase() === 'production') {
    throw new Error(
      'REFEREE_PRIVATE_KEY is required when NODE_ENV=production; refusing to boot with an ephemeral signer.',
    );
  }
  return generatePrivateKey();
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AssayConfig {
  const network: HederaNetwork = env.HEDERA_NETWORK === 'testnet' ? 'testnet' : 'mainnet';
  const netInfo = HEDERA_ADDRESSES[network];

  const anthropicKey = env.ANTHROPIC_API_KEY?.trim() || null;
  const openaiKey = env.OPENAI_API_KEY?.trim() || null;
  const provider = env.DECISION_PROVIDER?.trim() || (openaiKey && !anthropicKey ? 'openai' : 'anthropic');
  if (provider !== 'openai' && provider !== 'anthropic') {
    throw new Error('DECISION_PROVIDER must be openai or anthropic');
  }
  const decision: AssayConfig['decision'] = provider === 'openai'
    ? { provider, apiKey: openaiKey, model: env.OPENAI_MODEL?.trim() || 'gpt-6-luna' }
    : { provider, apiKey: anthropicKey, model: env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-4-5' };
  const loopEnabled = env.AGENT_LOOP_ENABLED?.trim().toLowerCase() || 'true';
  if (loopEnabled !== 'true' && loopEnabled !== 'false') {
    throw new Error('AGENT_LOOP_ENABLED must be true or false');
  }

  const traderAccountId = env.TRADER_ACCOUNT_ID?.trim() || null;
  if (traderAccountId && !isValidHederaAccountId(traderAccountId)) {
    throw new Error(
      `TRADER_ACCOUNT_ID must be a Hedera 0.0.x account ID (never an 0x alias): got "${traderAccountId}"`,
    );
  }

  return {
    network,
    port: parseOptionalNumber(env.PORT, 3000),
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, ''),
    sqlitePath: env.SQLITE_PATH?.trim() || './data/assay.sqlite',
    mirrorNodeBaseUrl: (env.MIRROR_NODE_BASE_URL?.trim() || netInfo.mirrorNodeBaseUrl).replace(
      /\/+$/,
      '',
    ),
    hederaChainId: netInfo.chainId,
    traderAccountId,
    traderPrivateKey: env.TRADER_PRIVATE_KEY?.trim() || null,
    operatorEvmAddress: parseOptionalAddress(env.OPERATOR_EVM_ADDRESS),
    refereePrivateKey: parseOptionalHexKey(env.REFEREE_PRIVATE_KEY),
    hcsTopicId: env.HCS_TOPIC_ID?.trim() || null,
    guardAddress: parseOptionalAddress(env.GUARD_ADDRESS),
    x402FacilitatorUrl: (
      env.X402_FACILITATOR_URL?.trim() || 'https://api.blocky402.com'
    ).replace(/\/+$/, ''),
    x402FallbackFacilitatorUrl: env.X402_FALLBACK_FACILITATOR_URL?.trim() || null,
    decision,
    agentLoopEnabled: loopEnabled === 'true' && Boolean(decision.apiKey),
    healthchecksPingUrl: env.HEALTHCHECKS_PING_URL?.trim() || null,
    ensName: env.ENS_NAME?.trim() || 'assay.eth',
    sepoliaRpcUrl: env.SEPOLIA_RPC_URL?.trim() || ENSV2_SEPOLIA.defaultRpcUrl,
    erc8004AgentId: env.ERC8004_AGENT_ID?.trim() || null,
    supraOracleAddress:
      env.SUPRA_ORACLE_ADDRESS?.trim().toLowerCase() === 'none'
        ? null
        : (parseOptionalAddress(env.SUPRA_ORACLE_ADDRESS) ?? netInfo.supraPushOracle),
    supraHbarUsdtPairId: BigInt(env.SUPRA_HBAR_USDT_PAIR_ID?.trim() || '75'),
    testBuyerAccountId: env.TEST_BUYER_ACCOUNT_ID?.trim() || null,
    maxTradeUsd: parseOptionalNumber(env.MAX_TRADE_USD, 10),
    maxDailyUsd: parseOptionalNumber(env.MAX_DAILY_USD, 30),
    tradeCooldownSec: Math.max(0, parseOptionalNumber(env.TRADE_COOLDOWN_SEC, 1800)),
    warnGapBps: 100,
    haltGapBps: 250,
    guardMaxGapBps: 150,
    guardFloorBps: 130,
    staleFeedMaxAgeSec: 25 * 3600,
    // Supra Push Oracle on Hedera mainnet updates on deviation or ~1h heartbeat (observed 48m live on Dec 4).
    thirdStaleMaxAgeSec: Math.max(60, parseOptionalNumber(env.THIRD_STALE_MAX_AGE_SEC, 3600)),
    previewDelaySec: 5 * 60,
  };
}
