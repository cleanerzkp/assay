import type { Address, Hex } from 'viem';

export type HederaNetwork = 'mainnet' | 'testnet';

export type VerdictStatus = 'ok' | 'warn' | 'halt';

export type ReasonCode =
  | 'OK'
  | 'GAP_WARN'
  | 'TWAP_LAG'
  | 'THIRD_STALE'
  | 'GAP_HALT'
  | 'STALE_ORACLE'
  | 'BOUND_HIT'
  | 'TWAP_UNAVAILABLE';

export interface ChainlinkReading {
  /** Full uint80 round ID stored as decimal string to avoid precision loss */
  roundId: string;
  /** Raw 8-decimal integer answer as decimal string */
  answer: string;
  /** Unix timestamp in seconds */
  updatedAt: number;
  /** Underlying aggregator address returned by proxy.aggregator() */
  aggregator?: Address;
  /** Optional aggregator bounds (8-dec raw integers as decimal strings) */
  minAnswer?: string;
  maxAnswer?: string;
}

export interface PoolReading {
  /** Hedera entity ID, e.g. "0.0.3964804" */
  id: string;
  /** Mirror-node block number used for historical replay */
  block: number;
  /** TWAP observation window in seconds (1800 = 30m) */
  windowSec: number;
  /** Floor-rounded arithmetic mean tick over windowSec */
  meanTick: number;
  /** 30-minute TWAP price in USDC per HBAR (decimal string, 8 dp) */
  twap: string;
  /** Current slot0 spot price in USDC per HBAR (decimal string, 8 dp) */
  spot: string;
  /** Raw current slot0 tick */
  spotTick?: number;
}

export interface ThirdSourceReading {
  source: string;
  pairId: string;
  /** Converted price in USDC per HBAR (decimal string, 8 dp) */
  price: string;
  /** Unix timestamp in seconds (normalized from ms if Supra) */
  time: number;
}

export interface GapBps {
  oraclePool: number;
  oracleThird: number | null;
  poolThird: number | null;
}

export interface SnapshotPayload {
  v: 2;
  id: string;
  asset: 'HBAR';
  ts: number;
  status: VerdictStatus;
  reason: ReasonCode;
  policy: 'assay-policy-v1';
  /** True when served from /v1/preview/HBAR (5-minute delayed) */
  historical?: boolean;
  oracle: {
    hbarUsd: ChainlinkReading;
    usdcUsd: ChainlinkReading;
    /** HBAR/USD divided by USDC/USD (decimal string, 8 dp) */
    priceUsdc: string;
  };
  pool: PoolReading;
  third: ThirdSourceReading | null;
  gapBps: GapBps;
}

export interface SignedSnapshot extends SnapshotPayload {
  /** EIP-712 signature over canonical SnapshotVerdict typed data */
  sig: Hex;
  /** Signer address (Referee EVM address) for convenience; verifiers must check against ENS */
  signer: Address;
  /** Keccak256 digest of the canonical EIP-712 struct hash (anchored on HCS) */
  digest: Hex;
}

export interface ReplayCheckResult {
  snapshotId: string;
  block: number;
  signatureValid: boolean;
  recoveredSigner: Address;
  expectedSigner: Address | null;
  signerMatchesExpected: boolean | null;
  replayedOraclePriceUsdc: string | null;
  replayedTwapPriceUsdc: string | null;
  replayedGapOraclePoolBps: number | null;
  signedGapOraclePoolBps: number;
  gapDeltaBps: number | null;
  verified: boolean;
  errors: string[];
}

export interface TradeCheckRequest {
  sellHbar: boolean;
  /** Amount in human-readable input units (HBAR if sellHbar=true, USDC if false) */
  amountIn: number;
}

export interface TradeCheckResult {
  sellHbar: boolean;
  amountInHuman: number;
  amountInRaw: string;
  snapshotId: string;
  status: VerdictStatus;
  reason: ReasonCode;
  gapBps: number;
  maxGapBps: number;
  oraclePriceUsdc: string;
  spotPriceUsdc: string;
  expectedOutRaw: string;
  expectedOutHuman: string;
  minOutQuoteRaw: string;
  oracleFloorRaw: string;
  effectiveMinOutRaw: string;
  effectiveMinOutHuman: string;
  tradeValueUsd: number;
  maxTradeUsd: number;
  wouldGuardPass: boolean;
  blockReason: string | null;
}

export type AgentAction = 'hold' | 'rebalance' | 'reduce';

export interface AgentDecision {
  action: AgentAction;
  sellHbar: boolean;
  amountUsd: number;
  reason: string;
}

export interface ClampedDecision {
  original: AgentDecision;
  final: AgentDecision;
  clamped: boolean;
  clampReasons: string[];
  amountInRaw: bigint;
  expectedOutRaw: bigint;
  minOutQuoteRaw: bigint;
  oracleFloorRaw: bigint;
  effectiveMinOutRaw: bigint;
}

export interface PortfolioState {
  hbarBalanceRaw: bigint;
  usdcBalanceRaw: bigint;
  /** Remaining days of operating runway (for adaptive pause/reduce rules) */
  runwayDays: number;
  /** USD value traded in the rolling last 24 hours */
  rolling24hUsd: number;
  /** Unix timestamp (sec) of most recent executed trade for anti-churn cooldown */
  lastTradeAtSec?: number | null;
}

export interface GuardTradeParams {
  sellHbar: boolean;
  amountIn: bigint;
  minOutQuote: bigint;
  deadline: bigint;
}

export interface GuardDryRunResult {
  ok: boolean;
  estimatedOutRaw?: bigint;
  revertError?: string;
  rawResult?: string;
}

export interface GuardExecutionResult {
  txId: string;
  hashScanUrl: string;
  amountOutRaw?: bigint;
  status: 'executed' | 'reverted' | 'dry_run_failed';
  error?: string;
}

export type HcsMessageType = 'rev' | 'cost' | 'decision' | 'beat';

export interface HcsOutboxRow {
  id: number;
  type: HcsMessageType;
  payloadJson: string;
  status: 'pending' | 'sent' | 'failed';
  hcsSequence: number | null;
  txId: string | null;
  attempts: number;
  createdAt: number;
  sentAt: number | null;
  nextRetryAt?: number;
}

export interface UsedPaymentRecord {
  paymentId: string;
  payer: string;
  amountRaw: string;
  asset: string;
  txHash: string;
  snapshotId: string;
  isExternalPayer: boolean;
  usedAt: number;
}

export interface ShadowDecisionRecord {
  id?: number;
  ts: number;
  snapshotId: string;
  snapshotStatus: VerdictStatus;
  snapshotReason: ReasonCode;
  proposedAction: AgentAction;
  finalAction: AgentAction;
  sellHbar: boolean;
  amountUsd: number;
  reason: string;
  clampReasons: string[];
  executedTxId: string | null;
}

export interface LedgerSummary {
  network: HederaNetwork;
  hcsTopicId: string | null;
  hcsTopicUrl: string | null;
  guardAddress: string | null;
  guardHashScanUrl: string | null;
  traderAccountId: string | null;
  revenueUsd: number;
  externalRevenueUsd: number;
  externalPaymentCount: number;
  totalPaymentCount: number;
  costUsd: number;
  netUsd: number;
  runwayDays: number | null;
  recentEvents: Array<{
    id: number;
    type: HcsMessageType;
    ts: number;
    status: 'pending' | 'sent' | 'failed';
    hcsSequence: number | null;
    txId: string | null;
    hashScanUrl: string | null;
    payload: Record<string, unknown>;
  }>;
  shadowDecisions: ShadowDecisionRecord[];
}

export interface EnsFleetAgentRecord {
  name: string;
  ethAddress: Address | null;
  hederaAddress: Address | null;
  status: string | null;
  endpointWeb: string | null;
}

export interface EnsResolution {
  name: string;
  chain: 'sepolia';
  universalResolver: Address;
  resolved: boolean;
  signerAddress: Address | null;
  hederaAccountEvm: Address | null;
  agentContext: string | null;
  endpointWeb: string | null;
  endpointMcp: string | null;
  agentRegistration: string | null;
  paymentPreference: string | null;
  hcsTopic: string | null;
  agentStatus: string | null;
  fleet: {
    referee: EnsFleetAgentRecord;
    trader: EnsFleetAgentRecord;
  };
  errors: string[];
}

/** Shared seam interface for Mirror Node contract calls */
export interface IMirrorNodeClient {
  ethCall(to: Address, data: Hex, blockNumber?: number): Promise<Hex>;
  getLatestBlockNumber(): Promise<number>;
  dryRunContractCall(params: {
    from: Address;
    to: Address;
    data: Hex;
    gas?: number;
  }): Promise<{ ok: boolean; result?: Hex; error?: string }>;
}

/** Shared seam interface for persistent SQLite state */
export interface IAssayStore {
  saveSnapshot(snapshot: SignedSnapshot): void;
  getSnapshotById(id: string): SignedSnapshot | null;
  getLatestSnapshot(): SignedSnapshot | null;
  getPreviewSnapshot(minAgeSec: number, nowSec?: number): SignedSnapshot | null;
  nextSnapshotId(): string;
  hasUsedPayment(paymentId: string): boolean;
  /** Atomically inserts paymentId; returns false if already used (replay) */
  markPaymentUsed(record: UsedPaymentRecord): boolean;
  /** Atomically reserves a paymentId as 'settling' before facilitator settlement */
  reservePayment(
    record: Omit<UsedPaymentRecord, 'txHash'>,
  ): 'reserved' | 'settling' | 'settled';
  /** Atomically marks payment 'settled' and enqueues HCS 'rev' in one SQLite transaction */
  finalizePaymentAndEnqueueRev(
    record: UsedPaymentRecord,
    revPayload: Record<string, unknown>,
  ): { finalized: boolean; outboxId: number | null };
  /** Releases an unsettled 'settling' reservation after definitive facilitator rejection */
  releasePaymentReservation(paymentId: string): void;
  enqueueHcs(type: HcsMessageType, payload: Record<string, unknown>): number;
  getPendingHcs(limit?: number, nowSec?: number): HcsOutboxRow[];
  markHcsSent(id: number, hcsSequence: number | null, txId: string): void;
  markHcsFailed(id: number, nowSec?: number): void;
  recordShadowDecision(decision: ShadowDecisionRecord): number;
  getRecentShadowDecisions(limit?: number): ShadowDecisionRecord[];
  getRolling24hTradeUsd(nowSec?: number): number;
  getLastExecutedTradeTs(): number | null;
  recordExecutedTradeUsd(ts: number, amountUsd: number, txId: string): void;
  getLedgerSummary(opts: {
    network: HederaNetwork;
    hcsTopicId: string | null;
    guardAddress: string | null;
    traderAccountId: string | null;
    runwayDays: number | null;
  }): LedgerSummary;
  close(): void;
}

export interface OnChainTokenBalance {
  tokenId: string;
  symbol: string;
  decimals: number;
  raw: string;
  human: number;
}

export interface OnChainContractExecution {
  hash: string;
  timestamp: string;
  result: string;
  gasUsed: number | null;
  from: string | null;
  selector: string | null;
  methodName: string | null;
  errorMessage: string | null;
  decodedError: string | null;
  hashScanUrl: string;
}

export interface OnChainHcsMessage {
  sequenceNumber: number;
  consensusTimestamp: string;
  ts: number | null;
  type: HcsMessageType | 'unknown';
  summary: string;
  hashScanUrl: string;
}

export interface OnChainProofLinks {
  mainnetGuardEntityId: string;
  mainnetGuardAddress: Address;
  mainnetGuardHashScanUrl: string;
  mainnetGuardSourcifyUrl: string;
  testnetGuardEntityId: string;
  testnetGuardHashScanUrl: string;
  testnetAllowedSwapTx: string;
  testnetAllowedSwapUrl: string;
  testnetRevertTx: string;
  testnetRevertUrl: string;
  testnetErc8004AgentId: string;
  testnetErc8004Tx: string;
  testnetErc8004Url: string;
}

export interface OnChainOverview {
  network: HederaNetwork;
  chainId: 295 | 296;
  fetchedAt: number;
  degraded: boolean;
  mirrorNodeBaseUrl: string;
  hashScanBaseUrl: string;
  guard: {
    configured: boolean;
    address: Address | null;
    entityId: string | null;
    hashScanUrl: string | null;
    sourcifyUrl: string | null;
    verificationStatus: 'exact_match' | 'unverified';
    limits: {
      maxTradeUsd: number;
      maxDailyUsd: number;
      maxGapBps: number;
      floorBps: number;
    };
    balances: {
      whbarRaw: string;
      whbarHuman: number;
      usdcRaw: string;
      usdcHuman: number;
      totalUsdEstimate: number | null;
      whbarSharePct: number | null;
      targetBandPct: [number, number];
    };
    recentExecutions: OnChainContractExecution[];
  };
  trader: {
    configured: boolean;
    accountId: string | null;
    evmAddress: Address | null;
    hashScanUrl: string | null;
    hbarTinybars: string | null;
    hbarHuman: number | null;
    usdcRaw: string | null;
    usdcHuman: number | null;
    whbarRaw: string | null;
    whbarHuman: number | null;
  };
  hcs: {
    configured: boolean;
    topicId: string | null;
    hashScanUrl: string | null;
    latestSequence: number | null;
    recentMessages: OnChainHcsMessage[];
  };
  protocol: {
    poolEntityId: string | null;
    poolEvm: Address | null;
    swapRouterEntityId: string;
    swapRouterEvm: Address;
    whbarEntityId: string;
    usdcEntityId: string;
    chainlinkHbarUsd: Address;
    chainlinkUsdcUsd: Address;
    supraPushOracle: Address | null;
    htsSystemContract: Address;
  };
  identity: {
    ensName: string;
    universalResolver: Address;
    refereeSigner: Address | null;
    erc8004Registry: Address;
    erc8004AgentId: string | null;
  };
  verifiedProofs: OnChainProofLinks;
  errors: string[];
}

/** Shared seam interface for Live Page rendering */
export interface LivePageRenderOptions {
  ensName: string;
  publicBaseUrl: string;
  network: HederaNetwork;
  hcsTopicId: string | null;
  guardAddress: string | null;
  refereeAddress: Address | null;
  traderAccountId: string | null;
  erc8004AgentId?: string | null;
  initialSnapshotId?: string;
}

export interface AssayConfig {
  network: HederaNetwork;
  port: number;
  publicBaseUrl: string;
  sqlitePath: string;
  mirrorNodeBaseUrl: string;
  hederaChainId: 295 | 296;
  traderAccountId: string | null;
  traderPrivateKey: string | null;
  operatorEvmAddress: Address | null;
  refereePrivateKey: Hex | null;
  hcsTopicId: string | null;
  guardAddress: Address | null;
  x402FacilitatorUrl: string;
  x402FallbackFacilitatorUrl: string | null;
  decision: {
    provider: 'anthropic' | 'openai';
    apiKey: string | null;
    model: string;
  };
  agentLoopEnabled: boolean;
  healthchecksPingUrl: string | null;
  ensName: string;
  sepoliaRpcUrl: string;
  erc8004AgentId: string | null;
  supraOracleAddress: Address | null;
  supraHbarUsdtPairId: bigint;
  testBuyerAccountId: string | null;
  maxTradeUsd: number;
  maxDailyUsd: number;
  tradeCooldownSec: number;
  warnGapBps: number;
  haltGapBps: number;
  guardMaxGapBps: number;
  guardFloorBps: number;
  staleFeedMaxAgeSec: number;
  thirdStaleMaxAgeSec: number;
  previewDelaySec: number;
}
