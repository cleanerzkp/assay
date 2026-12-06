# Assay

> **Price referee for AI agents on Hedera.**
> "Chainlink for Agents gives agents Chainlink's price; Assay tells them whether to trust it right now."
> Oracles can be wrong, stale, capped, or swapped by their owners. Assay checks them against each other and live market liquidity, EIP-712 signs the verdict, sells fresh verdicts over x402, trades its own float through an on-chain guard contract, and lets anyone replay every read from Hedera Mirror Node state.

Built solo by `@Kacper` (`cleanerzkp`) for **ETHGlobal Agentic Markets** (Dec 3–10, 2026) on **Hedera** — a public, proof-of-stake distributed ledger using hashgraph consensus.

---

## Live Deployments & On-Chain Proof

| Asset / Proof | Network | Identifier / Link | Status |
| --- | --- | --- | --- |
| **Live HTTPS Endpoint & Instrument UI** | AWS Lightsail + Caddy (`assay.assayhbar.com`) | [`https://assay.assayhbar.com`](https://assay.assayhbar.com) ([`/agents`](https://assay.assayhbar.com/agents), [`/health`](https://assay.assayhbar.com/health), [`/v1/preview/HBAR`](https://assay.assayhbar.com/v1/preview/HBAR), [`/v1/integrity/HBAR`](https://assay.assayhbar.com/v1/integrity/HBAR) HTTP `402`, [`/v1/onchain`](https://assay.assayhbar.com/v1/onchain), [`/v1/ledger`](https://assay.assayhbar.com/v1/ledger), [`/llms.txt`](https://assay.assayhbar.com/llms.txt), [`/.well-known/agent-card.json`](https://assay.assayhbar.com/.well-known/agent-card.json)) | **LIVE** |
| **Trader Account (`payTo` & Guard `operator`)** | Hedera mainnet (`eip155:295`) | [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) — EVM address from ECDSA public key `0xf27835b4e50c1e9bfddbb61e56e751eab81180a6` (HIP-904 `max_automatic_token_associations: -1`; funded **`51.22 HBAR + 1.00 USDC`**) | **LIVE** |
| **HCS Public Ledger Topic** | Hedera mainnet (`295`) | [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) (immutable `admin_key: null`, `submit_key` = `0.0.10976821`) | **LIVE** |
| **Referee EIP-712 Signer** | Off-chain signer (`chainId: 295`) | `0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd` (zero funds; verifiable via `/health` and ENSv2) | **LIVE** |
| **Mainnet `AssayGuard.sol` Contract** | Hedera mainnet (`295`) | [`0.0.10978610`](https://hashscan.io/mainnet/contract/0.0.10978610) / `0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d` ([Sourcify `exact_match` `matchId: 60985160`](https://sourcify.dev/server/v2/contract/295/0x2cdebb9aa9ec1c00fc5a5a97d68653a1decc293d), [`associateTokens()` `0x2e13109c...`](https://hashscan.io/mainnet/transaction/0x2e13109c210f7c53cabee7da6901fed13e002113d64fa86797b299a9e86d81c8), funded `400 WHBAR` [`0xf4618685...`](https://hashscan.io/mainnet/transaction/0xf461868559e1241a40908e468fc6856130f38230e24c233ee0aa19c3d09655a3) + `18 USDC` [`0x2ef6050a...`](https://hashscan.io/mainnet/transaction/0x2ef6050a27ec84f4e7e5ae5746b404f2a66549d66531da390b9973e04ad61c48)) | **LIVE** |
| **Mainnet allowed swap · decision #219** | Hedera mainnet (`295`) | AssayGuard sold **29.72560295 WHBAR for 1.500394 USDC**. The `TradeExecuted` event is in block `103199922` (1,024,161 gas). HCS message **#64** records decision #219, snapshot `assay-000604`, and the same swap hash. [Swap on HashScan](https://hashscan.io/mainnet/transaction/0xe66e9ed8c7ce0fb5d3a84050a2bc5a22fd7169d39c227f4952a97b9f408614cd) · [HCS #64 publication on HashScan](https://hashscan.io/mainnet/transaction/0.0.10976821-1796568650-305497804) · [Message #64 on the mirror node](https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10976874/messages/64) | **LIVE** |
| **Testnet `AssayGuard` + Allowed Swap + `GapTooWide(295)` Revert** | Hedera testnet (`296`) | Guard [`0.0.11747803`](https://hashscan.io/testnet/contract/0.0.11747803) (`TestnetGapRevertDemo.s.sol`): [allowed swap `0xe0533314...`](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c) and [`GapTooWide(295)` revert `0xf65939ff...`](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5) | **LIVE** |
| **x402 purchase smoke test** | Hedera mainnet (`295`) | At 16:05 Warsaw on December 6, the project’s owner-funded test wallet (`0.0.10979571`) paid Assay (`0.0.10976821`) **0.01 native USDC** for signed snapshot `assay-000612`. HCS revenue message **#65** records the same settlement and snapshot. [Payment on HashScan](https://hashscan.io/mainnet/transaction/0.0.10571514-1796569498-490254616) · [HCS publication on HashScan](https://hashscan.io/mainnet/transaction/0.0.10976821-1796569509-519232023) · [Message #65](https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10976874/messages/65) | **Settled** |
| **Paid input from Vouch** | Hedera mainnet (`295`) | Assay paid Vouch **0.003 USDC** for an HBAR/USDC price. Vouch returned **0.051755 USDC/HBAR**, **48 bps above** Assay’s signed oracle reference of **0.05150792** in `assay-000620`. HCS cost message **#70** records both prices, the payment transaction, and the digest of the returned data. [Payment on HashScan](https://hashscan.io/mainnet/transaction/0.0.10571514-1796571343-946938377) · [HCS cost publication](https://hashscan.io/mainnet/transaction/0.0.10976821-1796571379-126592342) · [Message #70](https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10976874/messages/70) · [Verify Vouch’s receipt](https://usevouch.fly.dev/v1/receipt/b91cd20f-27a4-4417-b201-4d9086f18335/verify) | **Settled** |
| **Independent customer revenue** | Hedera mainnet (`295`) | As of 16:36 Warsaw on December 6, the only sale was the owner-funded smoke test above. Verified independent customer revenue was **0 USDC**. [Live books](https://assay.assayhbar.com/v1/ledger) | Awaiting an independent buyer |
| **Sepolia ENSv2 Root Name & Subtree** | Ethereum Sepolia (`11155111`) | **`assayhbar.eth`** (root resolver `0xDCD86b1B4cae8e5900705E2f425205135a5c0edb`, subregistry `0x718a7c29Eb4ea703a4F2Ae85551334F20069E390`, [reveal tx `0x0166b964...`](https://eth-sepolia.blockscout.com/tx/0x0166b964820c940035003d7622aa285718be4c39422c486d86b9e5782fe905fd)); `referee.assayhbar.eth` ([`0x4a32fa34...`](https://eth-sepolia.blockscout.com/tx/0x4a32fa34d3c1d47e26bca94d219aed1c339057d7f6ca89f8ba20edfae9ed35aa) + EAC [`0xfebc20dd...`](https://eth-sepolia.blockscout.com/tx/0xfebc20dd488b1274ca0ddcc6eab08bd89f9b354ba850be80f2ad65b4b19d1bf3)); `trader.assayhbar.eth` ([`0x357ff103...`](https://eth-sepolia.blockscout.com/tx/0x357ff1032b5976fad08aa2ba05d281b9d68549a73742df8ce1f5672de0746ddb) + EAC [`0x0b6203bd...`](https://eth-sepolia.blockscout.com/tx/0x0b6203bdc16e46712b1bd88551a5bac66492eeeac578a8620b830336fe3d1009)); verified live via `UniversalResolver` (`errors: []`) | **LIVE** |
| **ERC-8004 Agent NFT** | Hedera testnet (`296`) | **Agent `#350`** on registry `0x8004A818BFB912233c491871b3d84c89A494BD9e` ([registration tx `0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)) | **LIVE** |
| **HCS-14 Registry Entry (UAID)** | Hedera mainnet / HOL | Schema validated with `--dry-run`; live HOL Registry Broker call returned HTTP `401` (`HOL_API_KEY` required via `scripts/register-hcs14.ts`) | Pending `HOL_API_KEY` |
| **Demo Video (3:00, real speed, human voice)** | Submission artifact | `[PENDING SATURDAY / SUNDAY — update before Sun 16:00 submit]` (scripted in [`docs/DEMO_SCRIPT.md`](./docs/DEMO_SCRIPT.md)) | Pending |

---

## Architecture

Assay pairs an off-chain cryptographic **Price Referee** (monetized via HTTP `402` x402 on Hedera mainnet) with an on-chain **Execution Guard** (`AssayGuard.sol`) that re-reads Chainlink and SaucerSwap at the exact moment of trade execution.

```mermaid
flowchart LR
  subgraph Sources["On-Chain Price Sources (Hedera mainnet)"]
    CL["Chainlink Proxies (HBAR/USD + USDC/USD)"]
    SS["SaucerSwap V2 Pool 0.0.3964804 (30m TWAP + slot0)"]
    SP["Supra Push Oracle V2 (HBAR/USDT via USDT/USD)"]
  end

  subgraph Server["Assay Server (Node 24 + TypeScript + Hono)"]
    ENG["Snapshot Engine + EIP-712 Signer (Referee)"]
    API["x402 Paid Route (/v1/integrity/HBAR) + Preview + Replay"]
    LOOP["Autonomous Loop (AI SDK v7 + Deterministic Clamps)"]
    DB["SQLite WAL Store (Snapshots, Replay IDs, HCS Outbox)"]
    UI["Live Instrument UI + /agents + MCP (/mcp) + WebMCP + /llms.txt"]
  end

  subgraph Settlement["Hedera Ledger & Identity Targets"]
    GUARD["AssayGuard.sol (Mainnet + Testnet) -> SwapRouter 0.0.3949434"]
    HCS["HCS Topic 0.0.10976874 (rev, cost, decision, beat)"]
    X402["Blocky402 Facilitator -> Trader 0.0.10976821 (USDC 0.0.456858)"]
    ID["Sepolia ENSv2 + Hedera testnet ERC-8004 + HCS-14"]
  end

  subgraph Consumers["External Agents"]
    KIT["Hedera Agent Kit v4 (AssayPriceIntegrityPolicy + AssayAuditHook + AssayCheckTool)"]
    BUYER["External x402 Buyer (createHederaX402Fetch)"]
  end

  CL --> ENG
  SS --> ENG
  SP --> ENG
  ENG --> API
  ENG --> LOOP
  API <--> DB
  LOOP --> DB
  API --> UI
  DB --> HCS
  API <--> X402
  LOOP -->|"Dry-Run + ContractExecute"| GUARD
  CL -->|"On-Chain Read"| GUARD
  SS -->|"On-Chain TWAP"| GUARD
  ID --> UI
  BUYER -->|"$0.01 USDC over x402"| API
  KIT -->|"Pre-Swap Gate"| API
```

### What Goes On-Chain vs Off-Chain

| Layer | Network / Host | Purpose |
| --- | --- | --- |
| **Trader Account & Associations** | Hedera mainnet | Trader ECDSA account (`0.0.10976821`, EVM address from public key `0xf27835b4...80a6`), automatic/explicit WHBAR & USDC token associations |
| **Public Audit Books** | Hedera mainnet (HCS) | Immutable topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) recording `< 1,024`-byte `rev`, `cost`, `decision`, and hourly `beat` JSON envelopes |
| **Paid Verdicts & Bought Input** | Hedera mainnet (x402) | Incoming `$0.01 USDC` (`$0.02` at `warn`/`halt`) settlements via Blocky402 (`api.blocky402.com`) to `0.0.10976821`; outgoing x402 input capped at `$0.05 USDC` |
| **Execution Guard** | Hedera mainnet & Hedera testnet | `AssayGuard.sol` (`solc 0.8.30`, `prague`) enforcing dual-source oracle/TWAP checks, `150 bps` cutoff, rolling 24h USD caps, and oracle output floors |
| **Identity & Fleet Discovery** | Ethereum Sepolia, Hedera testnet, HOL | Sepolia ENSv2 resolver (`assay.*`, `referee.*`, `trader.*`) + delegated `agent-status` EAC role; ERC-8004 NFT; HCS-14 UAID |
| **Off-Chain Referee Runtime** | AWS Lightsail + Caddy + SQLite | Block-pinned snapshot reads, EIP-712 signing, byte-hashed payment replay defense, crash-safe HCS outbox, AI SDK v7 decider, Live Instrument UI (`/`), `/agents` Topology & MCP Explorer, `/v1/onchain` Mirror aggregator, `/llms.txt`, stateless 5-tool MCP + 5-tool WebMCP |

### Key Protocol Addresses (Hedera mainnet Unless Noted)

| Contract / Asset | Identifier | Notes |
| --- | --- | --- |
| **SaucerSwap V2 HBAR/USDC Pool** | `0.0.3964804` (`0xC5B707348dA504E9Be1bD4E21525459830e7B11d`) | `token0 = USDC` (6 dec), `token1 = WHBAR` (8 dec), fee `1500` (0.15%); 30-min TWAP via `observe([1800, 0])` |
| **SaucerSwap V2 SwapRouter** | `0.0.3949434` (`0x...3c437a`) | Fixed packed path constructed inside `AssayGuard.sol` via `exactInput` |
| **WHBAR / USDC (Mainnet)** | `0.0.1456986` (8 dec) / `0.0.456858` (6 dec) | Held directly by `AssayGuard.sol` (no native HBAR wrap/unwrap per swap) |
| **USDC (Hedera testnet)** | `0.0.429274` | Circle testnet faucet; testnet router `0.0.1414040` |
| **Chainlink HBAR/USD (Mainnet)** | `0xAF685FB45C12b92b5054ccb9313e135525F9b5d5` | Proxy, 8 decimals, 25h staleness limit, aggregator `minAnswer`/`maxAnswer` verified |
| **Chainlink USDC/USD (Mainnet)** | `0x2b358642c7C37b6e400911e4FE41770424a7349F` | Proxy, 8 decimals, ~daily heartbeat, `$1.05` aggregator max cap checked |
| **Supra Push Oracle V2 (Mainnet)** | `0xD02cc7a670047b6b012556A88e275c685d25e0c9` | Optional third source (`HBAR/USDT` pair `75`, 18 dec -> USDC via Chainlink `USDT/USD` `0x8F4978D9e5eA44bF915611b73f45003c61f1BC79`) |
| **Chainlink Testnet Feeds** | HBAR/USD `0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a` / USDC/USD `0xb632a7e7e02d76c0Ce99d9C62c7a2d1B5F92B6B5` | Live testnet proxies; testnet `MockOracle` used for `GapTooWide` revert demo |
| **HTS System Contract** | `0x0000000000000000000000000000000000000167` | Token associations & transfers (`chainId` `295` mainnet / `296` testnet) |
| **ERC-8004 Identity Registry** | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | Official Hedera testnet registry |
| **ENSv2 UniversalResolver** | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` | Ethereum Sepolia (`chainId` `11155111`) |

---

## Economic Model

Assay is architected as a self-sustaining clearinghouse service that earns micro-payments for price-integrity verification and bounds its own operating burn:

- **Paid Verdicts (`GET /v1/integrity/HBAR`):** External agents pay **$0.01 USDC** (`10000` raw 6-decimal units on `hedera:mainnet` asset `0.0.456858`) via x402 (`ExactHederaScheme`) for a fresh (`<= 120s` old) EIP-712 signed verdict. Under stress (`status === "warn"` or `"halt"`), the price automatically doubles to **$0.02 USDC** (`20000` raw) via `getSnapshotPriceUsd` (`src/x402/payment.ts`).
- **Free Delayed Preview (`GET /v1/preview/HBAR`):** Serves a 5-minute delayed signed snapshot (`historical: true`) so judges, MCP tools, and integrators can verify signatures and run Mirror Node block replays free of charge before paying.
- **Payment Replay & Crash Safety (`src/x402/payment.ts`, `src/db/store.ts`):** Payment IDs (`pay_<sha256>`) are derived canonically from decoded raw base64 Hedera transaction bytes, atomically reserved as `settling` before `facilitator.settle()` (no cross-facilitator failover on `/settle`), and committed together with the HCS `rev` outbox row in a single SQLite transaction prior to snapshot delivery.
- **Unit Economics & Adaptive Runway (`src/agent/clamp.ts`):**
  - HCS ledger messages (`< 1,024` bytes) cost ~`$0.0008–$0.0014` each (~`$0.05/day` for ~40–50 messages + sales).
  - Guarded swaps cost ~`$0.03–$0.08` (unused gas refunded per HIP-1249).
  - Outgoing paid x402 input (`buyExternalX402Input`, `scripts/buy-external-x402.ts`) is hard-capped at **$0.05 USDC** (`50_000n` raw) per call.
  - **Runway Circuit Breakers:** Below **7 days** of operating runway, `clampDecision` stops trading the float (`RUNWAY_LOW_PAUSE_TRADING`) while keeping x402 snapshot sales active; below **2 days**, the autonomous loop halts and triggers alerts (`RUNWAY_CRITICAL_STOP`).
- **Transparent Public Books:** All `rev`, `cost`, `decision`, and hourly `beat` records drain reliably in FIFO order from SQLite to HCS topic `0.0.10976874` and are exposed at `GET /v1/ledger`.

---

## 4-Layer Decision Logic & Guardrails

Assay enforces **defense in depth** across four independent verification and execution layers:

1. **Snapshot Math & Verdict Engine (`src/snapshot/`):**
   - **Cross-rate normalization:** Computes `p_oracle = (HBAR/USD) / (USDC/USD)` at 8 decimals so USD feeds match SaucerSwap's USDC-quoted pool.
   - **Symmetric midpoint gap:** `gapBps(a, b) = round(|a - b| / ((a + b) / 2) * 10,000)` — symmetric across trade directions (`gap(a, b) == gap(b, a)`).
   - **Negative-infinity TWAP tick flooring:** `computeMeanTick` floors negative `tickCumulatives` deltas toward negative infinity (matching Uniswap V3 `OracleLibrary`).
   - **Status bands & hard halts:** `< 100 bps` = `ok`; `100–249 bps` = `warn` (`GAP_WARN` or `TWAP_LAG` when spot and oracle agree while 30m TWAP lags); `>= 250 bps` = `halt` (`GAP_HALT`); plus hard halts `STALE_ORACLE` (>25h per feed or `<= 0`), `BOUND_HIT` (aggregator `minAnswer`/`maxAnswer`), and `TWAP_UNAVAILABLE`. Missing/stale Supra data degrades gracefully to `THIRD_STALE` (`warn`) or 2-source mode when unconfigured.
   - **Block-pinned EIP-712 signing & replay:** Signs `SnapshotVerdict` under domain `name: "Assay"`, `version: "1"`, `chainId: 295`, `salt: ASSAY_EIP712_SALT` (no `verifyingContract`). `replaySnapshot` re-executes `latestRoundData`, `aggregator` bounds, and `observe([1800, 0])` at the exact `pool.block` via Mirror Node.
2. **Structured Model Proposal (`src/agent/decider.ts`):**
   - Every 5 minutes, `decideTrade` runs a single Vercel AI SDK v7 `generateText` call with `Output.object({ schema: AgentDecisionSchema })` across `@ai-sdk/anthropic` or `@ai-sdk/openai` (`Responses` API) returning `{ action: "hold" | "rebalance" | "reduce", sellHbar, amountUsd, reason }` with provider/model/response provenance.
   - **Zero-tool LLM boundary:** The model has no swap, transfer, or pause tools. Any bought external data is length-bounded, stripped of XML delimiter escape tags, and wrapped in `<untrusted_external_data>` as passive data only.
3. **Deterministic Code Clamps & Mandatory Dry-Run (`src/agent/clamp.ts`, `src/guard/client.ts`):**
   - Permits trades **only** when `snapshot.status === "ok"`, runway `>= 7 days`, HBAR share stays inside the **20%–80%** allocation band, trade cooldown (`1800s`) has elapsed, and sizes obey per-trade (`$10`), rolling 24h (`$30`), and exact USD8 `$0.50` dust bounds. Anything else clamps to `hold`.
   - Computes expected output from `slot0` spot minus `15 bps` fee and `30 bps` slippage (`QuoterV2` is deliberately avoided because it is throttled on free public infrastructure) and takes `max(minOutQuote, oracleFloor)`.
   - `executeGuardTrade` **always** runs `/api/v1/contracts/call` dry-run first and aborts before `@hiero-ledger/sdk` submission if simulation reverts, while `createHederaGuardSubmitter` handles `ReceiptStatusError` via `getRecordQuery` so on-chain reverts (`GapTooWide`, etc.) decode cleanly.
4. **On-Chain Execution Guard (`contracts/src/AssayGuard.sol`):**
   - Compiled with `solc 0.8.30+commit.73712a01` for `evm_version = "prague"` (Hedera Pectra Release 77; EIP-7702 disabled).
   - Verifies `msg.sender == operator`, `!paused`, `amountIn > 0`, and `block.timestamp <= deadline <= block.timestamp + 120`.
   - Constructor verifies immutable `pool.token0() == usdc`, `pool.token1() == whbar`, and 8-decimal feeds; builds `abi.encodePacked(tokenIn, poolFee, tokenOut)` from immutables so `operator` can only select swap direction.
   - Reads both Chainlink proxies + aggregator `minAnswer()`/`maxAnswer()` circuit breakers independently, validates 25h freshness, reads pool `observe([1800, 0])` 30m TWAP, enforces `computeGapBps(oraclePrice, twapPrice) <= maxGapBps` (`150 bps`), enforces per-trade `$10` cap, `$0.50` `DustTrade()` minimum, and true sliding 24-hour `VolumeEntry[]` cap (`MAX_VOLUME_ENTRIES = 256`), checks actual post-swap token balance delta `>= max(minOutQuote, oracleFloor)` (`floorBps = 130`), resets residual router allowance to `0`, and blocks reentrancy (`nonReentrant`).

---

## Unified Actor Permissions & Blast Radius

| Actor | Storage Location | Permissions | Blast Radius if Compromised |
| --- | --- | --- | --- |
| **Owner** | Local encrypted Foundry keystore / hardware wallet (**never** on server) | Deploy `AssayGuard`, `setLimits`, `unpause`, `withdraw`, `associateTokens`, Sepolia ENSv2 root/subregistry admin & `grantSetterRoles` | Full admin control of guard caps, float withdrawal, and ENSv2 records — isolated off-server |
| **Trader (`trader.*`)** | Lightsail `.env` (`chmod 600`) only | `AssayGuard.execute()`, `AssayGuard.pause()`, HCS topic `0.0.10976874` `submitKey`, x402 `payTo` (`0.0.10976821`), `trader.` ENSv2 `agent-status` via EAC `grantSetterRoles` (plus [`scripts/update-ens-status.ts`](./scripts/update-ens-status.ts)) | **Bounded:** cannot withdraw float, change swap path, unpause, or raise caps; only executes WHBAR/USDC swaps within `$10/trade` and `$30/24h` when Chainlink and 30m TWAP agree within `150 bps` |
| **Referee (`referee.*`)** | Lightsail `.env` (`chmod 600`) only | EIP-712 snapshot signing (`0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd`), `referee.` ENSv2 `agent-status` via EAC `grantSetterRoles` (plus [`scripts/update-ens-status.ts`](./scripts/update-ens-status.ts)) | Holds zero funds; cannot execute swaps or access float; rotatable via Owner ENSv2 update |
| **AI Decider Model** | Prompt-only structured output (`src/agent/decider.ts`) | Zero swap, transfer, or pause tools; proposes `{ action, sellHbar, amountUsd, reason }` schema clamped deterministically in code before Mirror Node dry-run | **Zero execution authority:** bounded by code clamps (`hold` on non-`ok` or `<7d` runway) and `AssayGuard` |
| **External x402 Buyers** | External agent wallets | Pay `$0.01 USDC` (`$0.02` at `warn`/`halt`) over Blocky402/x402 to receive EIP-712 signed verdicts from `GET /v1/integrity/HBAR` | Zero server, guard, HCS submit, or ENSv2 permissions; single-use byte-hashed payment defense |
| **MCP & WebMCP Clients** | Stateless HTTP `POST /mcp` & browser `document.modelContext` | 5 read-only tools (`get_integrity`, `check_trade`, `verify_snapshot`, `get_ledger`, `resolve_agent_identity` with `readOnlyHint: true`), 3 resources (`assay://integrity/hbar/preview`, `assay://ledger/summary`, `assay://onchain/topology`), and 2 prompts (`pre_trade_safety_audit`, `verify_assay_provenance`) | Zero custody, zero fund movement, 64 KB body limit, read-only public state only |
| **Test Buyer** | Local developer workstation only | Smoke-testing paid x402 purchases (excluded from external revenue counters via `TEST_BUYER_ACCOUNT_ID`) | Small local test balance only |

---

## Hedera Agent Kit v4 Policy Plugin & Quickstart

External Hedera Agent Kit v4 (`@hashgraph/hedera-agent-kit` `^4.2.0`) developers can drop Assay into any swap agent in minutes using [`src/plugin/index.ts`](./src/plugin/index.ts).

> Note: `src/index.ts` and `src/server.ts` intentionally never import `src/plugin/*` so `Dockerfile`'s `pnpm prune --prod` keeps `@hashgraph/hedera-agent-kit` cleanly in `devDependencies` without bloating the production server image.

### Exported Surface (`src/plugin/index.ts`)

- `AssayPriceIntegrityPolicy` (`extends AbstractPolicy`) — fail-closed `shouldBlockPreToolExecution` hook gating `DEFAULT_ASSAY_GUARDED_TOOLS` (`['saucerswap_swap_tool', 'saucerswap_exact_input_tool', 'swap_tokens_tool', 'swap_hbar_for_token_tool', 'swap_token_for_hbar_tool', 'execute_swap_tool']`) plus optional `additionalTools`. Caches only verified fresh `status === "ok"` snapshots (`cacheTtlMs: 30_000`, `maxSnapshotAgeSec: 180`), exposes `clearCache()` and `getLastVerdict()`, and throws `[assay-price-integrity-policy]` on HTTP errors (`402`/`5xx`), timeouts, malformed payloads, invalid EIP-712 signatures, wrong signer, staleness, `warn`, or `halt`.
- `AssayAuditHook` (`extends AbstractHook`, [`src/plugin/hook.ts`](./src/plugin/hook.ts)) — non-blocking lifecycle observability companion to `AssayPriceIntegrityPolicy`. Records invocation timing (`WeakMap` keyed by `Context`, never mutating `rawParams` or `normalisedParams`), classifies `ok`/`error` outcomes with secret redaction, attaches linked `policy?.getLastVerdict()` metadata, maintains a bounded ring buffer (`DEFAULT_ASSAY_AUDIT_MAX_ENTRIES = 100`, `getAuditLog()`, `clearAuditLog()`), updates `Context.assayAudit`, and wraps all logic and sync/async `onEvent` callbacks in `try/catch` so hook failures never abort tool execution. Audits `DEFAULT_ASSAY_AUDIT_TOOLS` (`[...DEFAULT_ASSAY_GUARDED_TOOLS, ASSAY_CHECK_TOOL]`) or all tools (`auditAllTools: true`).
- `AssayCheckTool` (`extends BaseQueryTool`, `toolType === 'query'`) & `assayCheckTool` — exposes `assay_check_tool` (`ASSAY_CHECK_TOOL`, also in `assayPluginToolNames`) with Zod-described parameters (`asset`, `mode: 'preview' | 'paid'`, `expectedSigner?`, `verifySignature`).
- `createAssayPlugin(options?: AssayCheckToolOptions): Plugin` & default `assayPlugin: Plugin` (`name: 'assay-price-integrity-plugin'`, `version: '1.0.0'`).
- Constants & Types: `DEFAULT_ASSAY_ENDPOINT_URL` (`'https://assay.assayhbar.com/v1/integrity/HBAR'`), `ASSAY_POLICY_ERROR_PREFIX`, `DEFAULT_ASSAY_AUDIT_MAX_ENTRIES`, `DEFAULT_ASSAY_AUDIT_TOOLS`, `AssayPriceIntegrityPolicyOptions`, `AssayPolicyVerdict`, `AssayAuditHookOptions`, `AssayAuditEvent`, `AssayAuditVerdictSummary`, `AssayContextAuditSummary`, `AssayCheckToolOptions`, `AssayCheckParams`, `AssayCheckSuccessRaw`.

### Wiring `AssayPriceIntegrityPolicy` + `AssayAuditHook` + `createAssayPlugin` in Agent Kit v4

```ts
import {
  HederaAgentAPI,
  ToolDiscovery,
  type Context,
} from '@hashgraph/hedera-agent-kit';
import { Client } from '@hiero-ledger/sdk';
import {
  AssayAuditHook,
  AssayPriceIntegrityPolicy,
  createAssayPlugin,
} from './src/plugin/index.js';
import { createHederaX402Fetch } from './src/x402/buyer.js';

const x402Fetch = createHederaX402Fetch({
  accountId: process.env.BUYER_ACCOUNT_ID!,
  privateKey: process.env.BUYER_PRIVATE_KEY!,
  network: 'mainnet',
});

const assayPolicy = new AssayPriceIntegrityPolicy({
  endpointUrl: 'https://assay.assayhbar.com/v1/integrity/HBAR',
  fetchFn: x402Fetch,
  expectedSigner: '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd',
  chainId: 295,
});

const assayAuditHook = new AssayAuditHook({
  policy: assayPolicy,
});

const assayPlugin = createAssayPlugin({
  baseUrl: 'https://assay.assayhbar.com',
  fetchFn: x402Fetch,
  expectedSigner: '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd',
});

const context: Context = { hooks: [assayPolicy, assayAuditHook] };
const plugins = [assayPlugin /* , yourSaucerSwapPlugin */];
const tools = ToolDiscovery.createFromConfiguration({ plugins, context }).getAllTools(context, {
  plugins,
  context,
});

const client = Client.forMainnet();
const agentApi = new HederaAgentAPI(client, context, tools);
// Any swap tool in DEFAULT_ASSAY_GUARDED_TOOLS blocks unless Assay returns verified "ok",
// while AssayAuditHook records timing and verdict metadata into context.assayAudit.
```

### 5-Line x402 Buyer Quickstart (`scripts/buy-assay-snapshot.ts`)

With Node 24.2+ and npm, check the live one-cent quote for free:

```sh
npx --yes 'github:cleanerzkp/assay#buyer-cli' --check
```

To buy one signed verdict, a buyer with native USDC on Hedera mainnet runs:

```sh
npx --yes 'github:cleanerzkp/assay#buyer-cli'
```

The CLI accepts only a 0.01 USDC quote, prompts for the buyer's signing key locally, and prints a `Settled:` HashScan receipt after payment. Applications can use the SDK directly:

```ts
const x402Fetch = createHederaX402Fetch({ accountId, privateKey, network: 'mainnet' });
const res = await x402Fetch('https://assay.assayhbar.com/v1/integrity/HBAR');
if (!res.ok) throw new Error(`Assay blocked: HTTP ${res.status}`);
const snapshot = (await res.json()) as SignedSnapshot;
if (!(await verifySnapshotSignature(snapshot, '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd', 295)).valid || snapshot.status !== 'ok') throw new Error(`Assay blocked: ${snapshot.status}`);
```

Inspect the buyer CLI offline (zero network calls, zero secrets):

```bash
./node_modules/.bin/tsx scripts/buy-assay-snapshot.ts --dry-run
```

---

## Endpoints & Turnkey Operations

### HTTP, MCP & Discovery Endpoints

| Endpoint | Price | Purpose |
| --- | --- | --- |
| `GET /` & `GET /r/:id` | Free | Live Instrument UI starting from Sepolia ENSv2 (`NumberFlow` rolling digits, live `$0.01 USDC` / `$0.02 USDC surge` fee pill, 3-gate decision strip `Oracle Fresh` / `Bounds Clear` / `Guard <= 150 bps`, Calibration Inspector, 4-step block replay, live Fleet Panel showing role/ERC-8004/guard cap/last action, `#permissions-matrix`, and standalone `Agent Kit v4 Policy` integrate tab; `GET /r/:id` preloads shareable replay) |
| `GET /agents` | Free | Interactive **Agents, MCP & On-Chain Explorer**: clickable SVG system topology (`Full system`, `x402 Verdict`, `Guarded Swap`, `GapTooWide Revert`, `ENSv2 Discovery`) & Node Inspector, live `AssayGuard` `20%–80%` WHBAR/USDC float band meter & Mirror Node decoded execution/HCS tables, interactive `POST /mcp` JSON-RPC 2.0 playground (`Decoded result` / `Raw JSON-RPC`, `Copy cURL`), copy-paste client configs (Claude Code, Cursor, Codex, MCP Inspector, REST), and WebMCP registration |
| `GET /llms.txt` | Free | Plain-text machine-readable guide indexing REST, x402, MCP tools/resources/prompts, WebMCP, ENSv2, and verified contract anchors |
| `GET /v1/integrity/HBAR` | `$0.01 USDC` (`$0.02` at `warn`/`halt`) | Fresh (`<= 120s`) EIP-712 signed verdict over Hedera x402 (`PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE`) |
| `GET /v1/preview/HBAR` | Free | 5-minute delayed signed snapshot (`historical: true`) |
| `GET /v1/snapshot/:id` | Free | Stored signed snapshot lookup |
| `GET /v1/verify/:id` & `POST /v1/verify` | Free | EIP-712 signature check + Hedera Mirror Node block-pinned state replay |
| `GET /v1/check-trade` | Free | Simulate `AssayGuard` (`ALLOW`/`REVERT`, `max(minOutQuote, oracleFloor)`) against preview data |
| `GET /v1/ens/resolve` | Free | Sepolia ENSv2 root + `referee.*` + `trader.*` + ENSIP-25/31 resolution (60s bounded TTL cache) |
| `GET /v1/onchain` | Free | Cached (30s TTL) Hedera Mirror Node snapshot of `AssayGuard` WHBAR/USDC balances, recent contract executions, Trader balances, HCS topic messages, and Sourcify verification links |
| `GET /v1/ledger` | Free | Public clearinghouse books (`revenueUsd`, `externalRevenueUsd`, `costUsd`, `netUsd`, `runwayDays`, HCS events, last 50 shadow decisions) |
| `POST /mcp` | Free | Stateless MCP v1 Streamable HTTP JSON endpoint (`GET`/`DELETE` return `405` with `Allow: POST`) exposing 5 read-only tools (`get_integrity`, `check_trade`, `verify_snapshot`, `get_ledger`, `resolve_agent_identity`, `readOnlyHint: true`), 3 native `assay://` resources (`assay://integrity/hbar/preview`, `assay://ledger/summary`, `assay://onchain/topology`), and 2 prompts (`pre_trade_safety_audit`, `verify_assay_provenance`). Both `/` and `/agents` also register all 5 read-only tools via `document.modelContext` WebMCP |
| `GET /.well-known/agent-card.json` | Free | A2A agent card |
| `GET /.well-known/erc8004-registration.json` | Free | ERC-8004 `tokenURI` registration metadata |
| `GET /health` | Free | Liveness, uptime, configured referee signer, snapshot age, and pending HCS outbox depth |

---

## Verification & Assumptions

> **Tested with properties checked — NOT formally verified.** Full details, invariants, mutation logs, and explicit assumptions are documented in [`VERIFICATION.md`](./VERIFICATION.md).

- **Foundry On-Chain Guard Suite (`contracts/test/`):** **`43 / 43` passing Foundry tests across `2` suites** (`42` unit/edge/audit/fuzz tests × `1,000` runs in `AssayGuard.t.sol`, including `MAX_VOLUME_ENTRIES` cap & same-timestamp coalescing, + `1` stateful invariant suite checking `4` invariants over `256` runs × `32` depth = `8,192` handler calls in `AssayGuard.invariant.t.sol`, zero reverts), plus **10 / 10 (100%)** deliberately injected single-line mutations caught (`M1–M10`).
- **Off-Chain Property & Integration Suites (`test/`):** **`180 / 180` passing Vitest tests across `16` files** covering `fast-check` property math (gap symmetry, negative-infinity tick flooring, monotonic oracle floors, exact worked example `1,000 WHBAR` -> `>= 52.063154 USDC`), SQLite strict-FIFO HCS outbox & replay protection, x402 `AsyncLocalStorage` spend-cap/stream-limit/header-type guards, cached Mirror Node on-chain aggregator (`/v1/onchain` entity-ID & same-origin pagination fallback, `Error(string)`/`0x61...604052` deploy & HCS decoders, `test/onchain.overview.test.ts`), one-shot bounded `AssayGuard` swap CLI (`test/guard.oneshot.test.ts`), fail-closed `/v1/verify`, stateless `POST /mcp` (5 bounded tools, 3 resources, 2 sanitized prompts), rate-limited `/v1/onchain`, & `/llms.txt` (`test/server.routes.test.ts`, `test/security.audit.test.ts`), AI SDK v7 clamped loop (`ReceiptStatusError` revert decoding, `hashScanTxUrl` normalization, USD8 dust floor clamp), Sepolia ENSv2 RFC 1035 validation & zero-address fail-closed resolution (`test/ens.resolver.test.ts`), strict-OKLCH Live Instrument UI + `/agents` Explorer & MCP Playground (Apple/Linear de-boxed surfaces, frosted header, a11y live-region & `44px` touch polish, `NumberFlow`, live `$0.01`/`$0.02 surge` x402 price badge, 3-gate strip `Oracle Fresh`/`Bounds Clear`/`Guard <= 150 bps`, Calibration Inspector, 4-step replay, `/r/:id`, orthogonal topology SVG with `clipPath` & `GapTooWide Revert` scenario, GPU `scaleX` float band meter, roving-tabindex & `390px` responsive layout, Fleet Panel & `#permissions-matrix`, 5 WebMCP tools; `17` tests in `test/web.page.test.ts`), Hedera Agent Kit v4 `AssayPriceIntegrityPolicy`, `AssayAuditHook`, & `AssayCheckTool`, and deployment/registration/delegated ENSv2 status updater scripts.
- **Explicit Trust Assumptions:** Off-chain historical replays trust the configured Hedera Mirror Node; on-chain `AssayGuard` swaps assume Chainlink's 4-of-9 proxy multisig is non-malicious and pool `0.0.3964804` (`0xC5B707348dA504E9Be1bD4E21525459830e7B11d`) holds `>= 30 minutes` of `observe()` history (failing closed via `StaleOracle`, `BoundHit`, or `TwapUnavailable` otherwise); `owner` key remains strictly off-server. No Halmos, Certora, Kontrol, or TLA+ formal proof has been executed yet (post-hackathon roadmap).

---

## Prior Art

Assay does **not** claim novel oracle-bounding math; it packages established oracle hygiene into an independently replayable, pay-per-call x402 verdict coupled directly to on-chain execution on Hedera:

| Project / Pattern | What It Does | How Assay Differs |
| --- | --- | --- |
| **Compound `UniswapAnchoredView` (2020)** | Rejects reported oracle updates outside a 15–20% anchor band around a Uniswap TWAP | Tight `100 / 150 / 250 bps` bands sold per call over Hedera x402 with EIP-712 proof and block-pinned replay |
| **Revert Lend** | Compares Chainlink against a Uniswap V3 pool TWAP in basis points | Closest on-chain guard analog; Assay adds cross-rate `USDC/USD` normalization, aggregator `minAnswer`/`maxAnswer` bounds, off-chain signed verdicts, and Hedera HCS books |
| **Chainlink for Agents** | Sells Chainlink feeds and guardrails on EVM L1/L2s | Tells an agent Chainlink's price; Assay tells agents whether Chainlink, SaucerSwap TWAP, and Supra agree right now on Hedera |
| **Chronicle Aggor & Dual-Oracle Guards** | Multi-source aggregation and staleness checks on EVM/Solana | Coupled to `AssayGuard` execution on Hedera (`0x167` HTS + `prague` EVM) with public HCS revenue/decision transparency |
| **Proprietary AMMs (Prop AMMs)** | Short quote expiries and strict reference bounds | Adopted for Assay's `120s` guard deadlines and write-on-action HCS discipline |
| **Mandate (WebMCP Challenge)** | Bounded, non-committing web tools | Inspiration for Assay's read-only `check_trade` WebMCP + stateless `/mcp` surface |
| **Hedera Agent Accounts** | Programmable, non-custodial spending accounts on Hedera with on-chain per-tx/daily limits and approved merchants | Complementary rather than competing: Agent Accounts restrict how much an agent spends and where, while Assay verifies whether the market price is safe right now — they compose cleanly with an Agent Account holding the float and approving only `AssayGuard` |

---

## Quickstart & Setup

### Prerequisites

- **Node.js 24 LTS** (pinned in [`.node-version`](./.node-version))
- **pnpm**
- **Foundry** (`forge`, `cast`) with `solc 0.8.30` and `evm_version = "prague"`
- **gitleaks** (secret scanning in `pnpm verify`)
- **Docker & Docker Compose** (for VPS production deployment)

### Local Development & Verification

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment (keep secrets out of git!)
cp .env.example .env
chmod 600 .env

# 3. Run full offline verification gate (typecheck + Vitest + Foundry + gitleaks)
pnpm verify

# 4. Run live read-only Hedera mainnet Day-0 check (network, zero keys)
pnpm check:day0

# 5. Start local development server
pnpm dev
```

### Turnkey Saturday Deployment & Identity Scripts

All Saturday on-chain and registration helpers expose pure testable logic plus `--dry-run` inspection before live signing:

```bash
# Print unsigned Sepolia ENSv2 commands & EAC calldata for Owner wallet
./node_modules/.bin/tsx scripts/ens-setup-commands.ts

# Preview ERC-8004 registration on Hedera testnet (chainId 296)
./node_modules/.bin/tsx scripts/register-erc8004.ts --dry-run

# Preview HOL Registry Broker HCS-14 AgentRegistrationRequest payload (HCS-11 AI agent profile)
./node_modules/.bin/tsx scripts/register-hcs14.ts --dry-run

# Preview Sourcify APIv2 Standard JSON payload (https://sourcify.dev/server, POST /v2/verify/{chainId}/{address})
# Supports --creation-tx 0x..., --check-only (GET /v2/contract/...), and --no-poll; handles 202 polling & 409 already_verified
./node_modules/.bin/tsx scripts/verify-guard-hashscan.ts --address 0x<GUARD_ADDRESS> --creation-tx 0x<TX_HASH> --dry-run

# Equivalent Foundry Sourcify fallback matching contracts/foundry.toml (solc 0.8.30, prague, optimizer_runs = 200):
# forge verify-contract <ADDRESS> src/AssayGuard.sol:AssayGuard --root contracts --chain-id 295 --verifier sourcify --verifier-url "https://sourcify.dev/server" --compiler-version 0.8.30+commit.73712a01

# Preview x402 buyer snippets (inbound Assay check & outbound external input purchase)
./node_modules/.bin/tsx scripts/buy-assay-snapshot.ts --dry-run
./node_modules/.bin/tsx scripts/buy-external-x402.ts --url https://partner.example.com/v1/signal --payee partner-agent --dry-run

# Preview delegated ENSv2 agent-status update calldata (rejects *OWNER* keys, simulates before send)
./node_modules/.bin/tsx scripts/update-ens-status.ts --dry-run --name referee.assay.eth --resolver 0x000000000000000000000000000000000000dEaD --status ok --reason OK --snapshot-id sn-0042
```

### Production Ops (AWS Lightsail + Caddy + SQLite)

1. Point a Cloudflare **A record** (`assay.<domain>`) to the Lightsail static IP in **DNS-only (gray cloud)** mode so Caddy terminates Let's Encrypt HTTPS directly.
2. Copy [`Caddyfile.example`](./Caddyfile.example) to `Caddyfile` (`ASSAY_DOMAIN` set, 64 KB body limit enforced).
3. Populate `.env` on the server (`chmod 600 .env`; **never** copy the Owner keystore or `.env.testnet` onto the server — only Trader and Referee runtime keys).
4. Start the stack with `docker compose up -d --build`. SQLite WAL state persists in the mounted `assay_data` volume.

---

## AI Usage Disclosure

Assay uses AI coding tools under strict human architectural direction, security review, and ETHGlobal disclosure compliance:

- **Pre-Hackathon Planning Specs (Dec 1–2, 2026 — zero code written before Thu Dec 3 18:00 Warsaw kickoff):**
  - [`docs/planning/build-spec.md`](./docs/planning/build-spec.md)
  - [`docs/planning/handoff-notes.md`](./docs/planning/handoff-notes.md)
- **Chronological Component & Session Log:** [`docs/ai-log.md`](./docs/ai-log.md)
- **Sanitized Prompt Archive:** [`docs/prompts/`](./docs/prompts/README.md) (recorded via `./scripts/log-prompt.sh`)
- **Agent Operating Brief:** [`AGENTS.md`](./AGENTS.md)
- **Verification & Demo Materials:** [`VERIFICATION.md`](./VERIFICATION.md), [`docs/SUBMISSION_AUDIT.md`](./docs/SUBMISSION_AUDIT.md), [`docs/SUBMISSION_FORM.md`](./docs/SUBMISSION_FORM.md), [`docs/DEMO_SCRIPT.md`](./docs/DEMO_SCRIPT.md)

---

## Security Note

- **Key custody:** The `Owner` private key never touches the production VPS or `.env` and stays in a local encrypted Foundry keystore / hardware wallet. Only the bounded `Trader` (`0.0.10976821`) and zero-balance `Referee` (`0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd`) keys live on the server (`chmod 600 .env`).
- **Spending controls:** `AssayGuard.sol` (`0.0.10978610`) locks the pool, router, tokens, and fee as constructor immutables; enforces per-trade (`$10`), rolling 24-hour (`$30`), and `$0.50` `DustTrade()` limits; requires oracle/30m-TWAP agreement (`<= 150 bps`) and `max(minOutQuote, oracleFloor)` post-swap balance deltas; and resets router allowance to `0`. Outgoing x402 purchases enforce an `AsyncLocalStorage`-correlated `$0.05 USDC` cap, HTTPS-only URLs without credentials, `redirect: 'error'`, and streaming response byte limits.
- **Trusted services:** Live swaps trust Chainlink `HBAR/USD` & `USDC/USD` proxies (with aggregator `minAnswer`/`maxAnswer` circuit breakers), SaucerSwap V2 pool `0.0.3964804` (`0xC5B707348dA504E9Be1bD4E21525459830e7B11d`) having `>= 30m` observation history, and SwapRouter `0.0.3949434`. Off-chain historical replays and pre-broadcast dry-runs trust the configured Hedera Mirror Node (`mainnet-public.mirrornode.hedera.com`), x402 settlement verification trusts Blocky402 (`api.blocky402.com`) for `/verify` & `/settle`, and ENS discovery trusts Ethereum Sepolia `UniversalResolver` (`0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`).
- **Known limitations:** Single HBAR/USDC pair (`0.0.3964804`); `AssayGuard.sol` and off-chain math are **tested with properties checked — NOT formally verified** (no Halmos, Certora, Kontrol, hevm, or TLA+ proof has been run; see [`VERIFICATION.md`](./VERIFICATION.md)).

---

## License

Licensed under the [MIT License](./LICENSE).
