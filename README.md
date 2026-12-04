# Assay

> **Price referee for AI agents on Hedera.**
> "Chainlink for Agents gives agents Chainlink's price; Assay tells them whether to trust it right now."
> Oracles can be wrong, stale, capped, or swapped by their owners. Assay checks them against each other and the market, signs the verdict, and lets anyone replay it.

Built solo for **ETHGlobal Agentic Markets** (Dec 3–10, 2026).

---

## Pitch

Autonomous trading agents fail catastrophically when an oracle is stale, capped, manipulated, or temporarily out of sync with real execution liquidity. Assay is a **price referee** on Hedera that:

1. **Sells signed, replayable price-integrity verdicts over x402** (`GET /v1/integrity/HBAR`) comparing on-chain Chainlink proxies (`HBAR/USD ÷ USDC/USD`), the SaucerSwap V2 30-minute TWAP (`0.0.3964804`), and an optional on-chain third source (Supra push feed).
2. **Trades its own float through `AssayGuard.sol`**, an on-chain execution guard that independently re-reads Chainlink and the SaucerSwap TWAP at execution time and reverts whenever the sources disagree, go stale, hit aggregator bounds, or breach trade/daily limits.
3. **Logs every sale, cost, trade decision, and hourly heartbeat to Hedera Consensus Service (HCS)** for transparent, verifiable books.
4. **Resolves its entire public identity from ENSv2 on Sepolia** (`assay.<name>.eth`, with `referee.` and `trader.` subnames), allowing the live verification page to start from the ENS name alone with zero hard-coded addresses.

---

## Architecture Summary

```text
  Chainlink Proxies          SaucerSwap V2 Pool 0.0.3964804        Supra Push Feed (optional)
  (HBAR/USD, USDC/USD)       (30m TWAP via observe + slot0)        (HBAR/USDT ÷ USDT/USD)
           \                              |                                  /
            +-----------------------------+---------------------------------+
                                          v
                     +-----------------------------------------+
                     |  Assay Process (Node 24 + TypeScript)   |
                     |  - Snapshot Engine + EIP-712 Signer     |
                     |  - x402 Paid API & Free Preview (Hono)  |
                     |  - Agent Loop (AI SDK + Zod + Clamps)   |
                     |  - SQLite (snapshots, payment IDs,      |
                     |    HCS outbox)                          |
                     |  - Live Verification Page (+ MCP/WebMCP)|
                     +--------------------+--------------------+
                                          |
           +------------------------------+------------------------------+
           v                              v                              v
   AssayGuard.sol                  Hedera Consensus Service        ENSv2 (Sepolia)
   (Hedera Mainnet + Testnet)      (Public rev/cost/decision/beat) (assay.<name>.eth ->
   Re-reads Chainlink & TWAP       Submit key = Trader agent key   referee. / trader.
   at swap execution; reverts                                      + ERC-8004 + HCS-14)
   on GapTooWide / StaleOracle
```

### What Goes On-Chain vs Off-Chain

| Layer | Network | Purpose |
| --- | --- | --- |
| Agent account & associations | Hedera mainnet | Trader ECDSA account (`0.0.x`), WHBAR & USDC token associations |
| Public books | Hedera mainnet (HCS) | `rev`, `cost`, `decision`, and hourly `beat` messages (`<1 KB` each) |
| Paid verdicts & bought input | Hedera mainnet (x402) | Incoming `$0.01` USDC/HBAR payments via Blocky402 (Launa fallback); outgoing paid input |
| Execution guard | Hedera mainnet & testnet | `AssayGuard.sol` (mainnet small-float allowed trades; testnet `MockOracle` `GapTooWide` revert demo) |
| Agent identity | Sepolia (ENSv2), Hedera testnet (ERC-8004), Mainnet (HCS-14) | ENSv2 resolver & delegated `agent-status` role, ERC-8004 NFT, HOL Registry Broker |
| Off-chain runtime | AWS Lightsail + Caddy + SQLite | Snapshot computation, EIP-712 signing, paid-ID replay protection, HCS outbox, model calls, live replay UI |

### Key Protocol Addresses (Hedera Mainnet Unless Noted)

| Contract / Asset | Identifier | Notes |
| --- | --- | --- |
| SaucerSwap V2 HBAR/USDC Pool | `0.0.3964804` | `token0 = USDC`, `token1 = WHBAR`, fee `1500` (0.15%); 30-min TWAP via `observe([1800, 0])` |
| SaucerSwap V2 SwapRouter | `0.0.3949434` | Fixed path built inside `AssayGuard.sol` via `exactInput` |
| WHBAR / USDC (Mainnet) | `0.0.1456986` (8 dec) / `0.0.456858` (6 dec) | Held directly by `AssayGuard.sol` (no native HBAR wrapping per swap) |
| USDC (Testnet) | `0.0.429274` | Circle testnet faucet |
| Chainlink HBAR/USD (Mainnet) | `0xAF685FB45C12b92b5054ccb9313e135525F9b5d5` | Proxy, 8 decimals, 25h staleness limit |
| Chainlink USDC/USD (Mainnet) | `0x2b358642c7C37b6e400911e4FE41770424a7349F` | Proxy, 8 decimals, ~daily updates, capped at `$1.05` |
| Chainlink Testnet Feeds | HBAR/USD `0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a` / USDC/USD `0xb632a7e7e02d76c0Ce99d9C62c7a2d1B5F92B6B5` | Testnet `MockOracle` used for `GapTooWide` demo |
| HTS System Contract | `0x167` | Token associations & transfers (`chainId` 295 mainnet / 296 testnet) |
| ERC-8004 Identity Registry | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | Hedera testnet |

---

## Stack

- **Runtime & HTTP:** Node 24 LTS, TypeScript, Hono 4.13 (`@hono/node-server`)
- **Payments (x402):** `@x402/core`, `@x402/hono`, `@x402/paywall`, `@x402/hedera`, `@x402/fetch` — all pinned to `2.33.0`; Blocky402 mainnet facilitator (`api.blocky402.com`) with Launa fallback
- **Hedera Writes & Reads:** `@hiero-ledger/sdk` pinned to `2.90.1`; Hedera Mirror Node REST (`/api/v1/contracts/call` for historical replays and dry runs)
- **EVM, EIP-712 & ENS:** `viem` 2.58
- **Decision Engine:** Vercel AI SDK `ai` 7 + `@ai-sdk/anthropic` + `zod`
- **Persistence:** SQLite via `better-sqlite3` 13.2 (snapshots, single-use payment IDs, crash-safe HCS outbox)
- **Contracts:** Foundry (`evm_version = "prague"` for Hedera Pectra), OpenZeppelin, `hedera-forking`
- **Operations:** Docker Compose, Caddy (HTTPS via Cloudflare DNS-only A record), `/health` monitored by `healthchecks.io` -> Telegram
- **Weekend Add-ons (post-core gate):** `@hashgraph/hedera-agent-kit` 4.2.0 + `@hashgraph/hedera-agent-kit-ai-sdk` 2.1.0, `@modelcontextprotocol/sdk` 1.32.2 (stateless v1 web-standard transport) + WebMCP

---

## Economic Model

- **Revenue:** Outside agents pay **$0.01 per fresh signed verdict** (`GET /v1/integrity/HBAR`) in Hedera mainnet USDC (`0.0.456858`) or HBAR via x402. Price doubles to **$0.02** during `warn` conditions (elevated divergence / TWAP lag).
- **Free Preview:** `GET /v1/preview/HBAR` serves a 5-minute-old signed snapshot marked `historical` so judges and integrators can verify signatures and replay math without paying first.
- **Costs:** HCS ledger messages cost ~$0.0008–$0.0014 each (~$0.05/day for ~40–50 messages plus sales), contract swaps cost ~$0.03–$0.08, and Assay pays for one outside x402 input to demonstrate agent-to-agent commerce.
- **Adaptive Runway Policy:**
  - `status = warn` -> snapshot price doubles (`$0.02`), trading pauses (`hold`).
  - `< 7 days` of estimated runway -> stops trading float, keeps selling snapshots.
  - `< 2 days` of runway -> stops the autonomous loop and alerts the operator.
- **Transparent Books:** Every `rev`, `cost`, `decision`, and hourly `beat` is written from the SQLite outbox to HCS and surfaced at `GET /v1/ledger` with HashScan links.

---

## Decision Logic & Guardrails

Assay enforces **defense in depth** across four independent layers:

1. **Snapshot Math (`src/snapshot/`):**
   - Cross-rate normalization: `p_oracle = (HBAR/USD) / (USDC/USD)` so Chainlink USD feeds match SaucerSwap's USDC-quoted pool.
   - Symmetric basis-point divergence: `gap(a, b) = |a - b| / ((a + b) / 2) * 10,000`.
   - Status bands: `< 100 bps` = `ok`, `100–250 bps` = `warn` (`GAP_WARN` or `TWAP_LAG`), `>= 250 bps` = `halt` (`GAP_HALT`).
   - Hard halts: `STALE_ORACLE` (>25h per feed or zero price), `BOUND_HIT` (aggregator min/max cap such as USDC/USD at `$1.05`), `TWAP_UNAVAILABLE`.
2. **Model Proposal (`src/agent/`):**
   - One structured LLM call per 5-minute cycle returns `{ action: "hold" | "rebalance" | "reduce", sellHbar, amountUsd, reason }` validated with `zod`.
   - **The model never has a swap or pause tool.** External bought inputs are passed strictly as quoted data, never instructions.
3. **Deterministic Code Clamps (`src/agent/`):**
   - Trades are allowed only when `status === "ok"`, within a `20%–80%` HBAR allocation band, and under configured trade/daily caps; all other cases clamp to `hold`.
   - Every candidate transaction is dry-run via Mirror Node `/api/v1/contracts/call` before broadcast.
4. **On-Chain Execution Guard (`contracts/src/AssayGuard.sol`):**
   - Re-reads Chainlink proxies and the SaucerSwap 30-minute TWAP on-chain at execution time.
   - Builds the exact swap path from constructor immutables (`tokenIn + fee + tokenOut`) so the operator can only choose direction.
   - Enforces `deadline <= block.timestamp + 120`, per-feed staleness & bounds, `maxGapBps` (`150`), rolling 24-hour `maxDailyUsd`, `maxTradeUsd`, and `minOut = max(minOutQuote, oracleFloor)` (`floorBps = 130`).

---

## Verification & Assumptions

Assay's guard and pricing math are **tested with machine-checked properties** (not claimed as "formally verified"):

- **Contract Fuzz & Invariant Tests (Foundry):** Property suites covering staleness/bounds halts, `GapTooWide` reverts, `minOut >= max(minOutQuote, oracleFloor)`, rolling 24-hour daily cap enforcement, and owner/operator access controls — paired with a table of deliberately broken one-line mutants each test must catch.
- **Off-Chain Math Property Tests (`fast-check`):** Symmetry of `gapBps`, tick-to-price conversion (`USD/HBAR = 100 / 1.0001^tick`), and exact worked-example verification (`1,000 WHBAR` at `p = 0.05274889`, `floorBps = 130` -> `>= 52.063154 USDC`).
- **Explicit Assumptions (to be documented in `VERIFICATION.md`):** Mirror Node accurately reports historical chain state; Chainlink proxy 4-of-9 multisig does not swap in a malicious aggregator; SaucerSwap pool `0.0.3964804` maintains >=30 minutes of observation cardinality.
- **Optional Bounded Symbolic Check (Halmos):** Single-call guard properties against mock contracts only if core milestones are green before Friday 21:00 Warsaw.

---

## Quickstart & Setup

### Prerequisites

- **Node.js 24 LTS** (pinned in [`.node-version`](./.node-version))
- **pnpm**
- **Foundry** (`forge`, `cast`, `anvil`) with `prague` EVM support (`solc` `0.8.30`)
- **Docker & Docker Compose** (for VPS deployment)

### Local Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment (keep secrets out of git!)
cp .env.example .env
chmod 600 .env

# 3. Typecheck and run tests
pnpm typecheck
pnpm test
pnpm test:contracts

# 4. Run locally in watch mode
pnpm dev
```

### Production Ops (Lightsail + Caddy + SQLite)

1. Point a Cloudflare DNS **A record** (`assay.<your-domain>`) to the Lightsail static IP in **DNS-only (gray cloud)** mode so Caddy manages TLS certificates directly.
2. Copy `Caddyfile.example` to `Caddyfile` and set `ASSAY_DOMAIN` plus server runtime secrets in `.env` (`chmod 600 .env`; **never** place the Owner keystore on the server).
3. Start the stack with `docker compose up -d --build`. SQLite state persists in the mounted `assay_data` volume.

---

## AI Usage Disclosure

This project uses AI coding assistants under full human architectural direction and review in compliance with ETHGlobal's rules:

- **Pre-Hackathon Planning Specs (written Dec 1–2, 2026; zero project code before Thu Dec 3 18:00 Warsaw):**
  - [`docs/planning/build-spec.md`](./docs/planning/build-spec.md)
  - [`docs/planning/handoff-notes.md`](./docs/planning/handoff-notes.md)
- **Chronological AI Usage Log:** [`docs/ai-log.md`](./docs/ai-log.md)
- **Saved Sanitized Prompts:** [`docs/prompts/`](./docs/prompts/README.md) (logged via `./scripts/log-prompt.sh`)
- **Agent Operating Brief:** [`AGENTS.md`](./AGENTS.md)

All smart-contract safety invariants, key boundaries, economic parameters, and production deployments are reviewed and verified by the solo human developer.

---

## Agent Key Blast Radius

Keys are strictly separated by role and host:

| Key | Location | Permissions | Blast Radius if Compromised |
| --- | --- | --- | --- |
| **Owner** | Laptop encrypted Foundry keystore / hardware wallet (**never** on server) | `deploy`, `setLimits`, `unpause`, `withdraw`, ENSv2 root & subregistry admin | Full control of guard configuration and float withdrawal — isolated offline/local |
| **Trader (Operator)** | Lightsail `.env` (`chmod 600`) only | `AssayGuard.execute()`, `AssayGuard.pause()`, HCS topic submit key, receives x402 revenue, updates `trader.` ENSv2 `agent-status` | **Bounded:** cannot withdraw funds, cannot change swap path or caps; can only execute swaps within small limits (`~$10/trade`, `~$30/day`) when Chainlink and TWAP agree within `150 bps` |
| **Referee** | Lightsail `.env` (`chmod 600`) only | EIP-712 snapshot signing, updates `referee.` ENSv2 `agent-status` | Holds zero funds; cannot trade or move assets; replaceable via Owner ENS record update |
| **Test Buyer** | Laptop only | Testing x402 purchases (excluded from real revenue accounting) | Small test float (`~40 HBAR + 1 USDC`) |

---

## Prior Art

Assay does **not** claim novel oracle-bounding math; it packages proven oracle hygiene into a per-call, independently replayable x402 verdict coupled to an on-chain execution guard on Hedera:

- **Compound `UniswapAnchoredView` (2020):** Rejects oracle updates outside a 15–20% anchor band around a Uniswap TWAP.
- **Revert Lend:** Compares Chainlink against a Uniswap V3 pool TWAP in basis points — the closest on-chain analog to `AssayGuard.sol`.
- **Chainlink for Agents:** Sells Chainlink feeds and guardrails on Base/Ethereum/Polygon/Arbitrum; Assay checks whether to trust Chainlink right now against live market liquidity on Hedera.
- **Chronicle Aggor & Dual-Oracle Guards:** On-chain multi-source aggregation and staleness guards on EVM/Solana.
- **Proprietary AMMs (Prop AMMs):** Short quote expiries and bounded reference checks (adopted for Assay's 120s deadlines and write-on-action discipline).
- **Mandate (OpenAI WebMCP Challenge winner):** Bounded, non-committing tool exposure for web agents (inspiration for Assay's read-only `check_trade` WebMCP demo).

---

## Submission Links (To Be Populated During Build)

- **Live Demo (ENS-resolved):** `TBD` (`https://assay.<domain>`)
- **ENSv2 Name (Sepolia):** `TBD` (`assay.<name>.eth`)
- **ERC-8004 Identity (Hedera Testnet):** `TBD`
- **HCS Public Ledger Topic (Mainnet):** `TBD` (`0.0.<id>`)
- **AssayGuard Mainnet Contract (HashScan):** `TBD`
- **Mainnet Allowed Trade Tx (HashScan):** `TBD`
- **Testnet `GapTooWide` Revert Tx (HashScan):** `TBD`
- **Outside Payer x402 Revenue Tx (HashScan):** `TBD`
- **Demo Video (2–4 min, real speed, human voice):** `TBD`
