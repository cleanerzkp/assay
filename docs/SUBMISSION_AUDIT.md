# Assay — Hackathon Submission Audit & Judging Scorecard

**Audit Date:** 2026-12-05 (Pre-Saturday Deployment Baseline, Pass 2 Verified)\
**Target Event:** ETHGlobal Agentic Markets (Deadline: Sun Dec 6, 2026 16:00 Warsaw target / 18:00 hard cutoff)  
**Methodology:** Official `hedera-hackathon-submission-validator` 7-criterion rubric and weighted scoring formula:

```text
Weighted Score = (Score / 5) * (Section Weighting / 100 * 35)
Final Grade    = (Sum of Weighted Scores / 35) * 100
```

> **Scoring Honesty Rule:** Scores below strictly reflect **currently verified offline & live assets** as of this commit. Turnkey scripts and contracts whose on-chain broadcasts or external counterparty transactions are scheduled for Saturday are scored at their current verified state and paired with exact Saturday unlock actions.

---

## Project Summary

- **Name:** Assay
- **Description:** Price referee for AI agents on Hedera (a public, proof-of-stake distributed ledger using hashgraph consensus): sells EIP-712 signed, Hedera Mirror Node block-replayable HBAR/USDC price-integrity verdicts over x402 (`$0.01 USDC` normal / `$0.02 USDC` warn-or-halt) and trades its own float through `AssayGuard.sol`, which re-reads Chainlink feeds and SaucerSwap V2 30-minute TWAP on-chain and reverts when sources disagree.
- **Tech Stack:** Node 24 LTS, TypeScript (strict `NodeNext`), Hono 4.13, `@x402/*` `2.33.0` (Blocky402 primary + Launa verify fallback), `@hiero-ledger/sdk` `2.90.1`, `viem` `2.58`, Vercel AI SDK `ai` 7 + `@ai-sdk/anthropic` + `zod` 4, `better-sqlite3` `13.2`, Solidity `0.8.30` / Foundry (`evm_version = "prague"`), `@hashgraph/hedera-agent-kit` `^4.2.0`, `@modelcontextprotocol/sdk` `1.32.2` + WebMCP.
- **Hedera & Cross-Chain Services Used:**
  - **Hedera Consensus Service (HCS):** Mainnet ledger topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) (`rev`, `cost`, `decision`, hourly `beat`).
  - **Hedera Token Service (HTS `0x167`):** `AssayGuard.associateTokens()` + WHBAR (`0.0.1456986`) / USDC (`0.0.456858`) transfers; Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) (`max_automatic_token_associations: -1`).
  - **Hedera Smart Contract Service (`prague`):** `contracts/src/AssayGuard.sol` + `contracts/src/libraries/TickMathMinimal.sol`.
  - **Hedera Mirror Node REST:** Historical block-pinned `/api/v1/contracts/call` replay (`src/snapshot/mirror-client.ts`) and mandatory pre-broadcast trade simulation (`src/guard/client.ts`).
  - **Ecosystem Integrations:** SaucerSwap V2 pool `0.0.3964804` & SwapRouter `0.0.3949434`, Chainlink `HBAR/USD` & `USDC/USD` & `USDT/USD`, Supra Push Oracle V2 (`0xD02cc7a670047b6b012556A88e275c685d25e0c9`, pair `75`), Blocky402 x402 facilitator, Hedera Agent Kit v4 (`src/plugin/`), Sepolia ENSv2 + ENSIP-25/31 (`src/ens/`), Hedera testnet ERC-8004 (`scripts/register-erc8004.ts`), and HOL Registry Broker HCS-14 (`scripts/register-hcs14.ts`).

---

## Asset Readiness Inventory (Verified Now vs. Pending Saturday)

| Category | Verified & Working Now | Pending Saturday Execution |
| --- | --- | --- |
| **Live HTTPS Runtime** | `https://assay.assayhbar.com` behind Caddy (`Dockerfile`, `docker-compose.yml`, `Caddyfile.example`); `/health` `200`, `/v1/preview/HBAR` `200`, `/v1/integrity/HBAR` `402` (`0.01 USDC`), `/v1/ledger`, `/mcp`, `/.well-known/*` | Redeploy latest UI + plugin-adjacent UI snippets onto Lightsail VPS (`docker compose up -d --build`) and verify Playwright/browser views |
| **Mainnet Accounts & HCS** | Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) (EVM address from ECDSA public key `0xf27835b4e50c1e9bfddbb61e56e751eab81180a6`, `51.21910706 HBAR` at the December 5 funding check); HCS topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) (`admin_key: null`, `submit_key` = `0.0.10976821`); Referee signer `0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd` | Confirm the outstanding `1 USDC` seed transfer to Trader `0.0.10976821`; fund mainnet guard float (~`$30–$40` WHBAR/USDC) |
| **Smart Contracts & Verification** | `contracts/src/AssayGuard.sol` (`solc 0.8.30`, `prague`), `42` passing Foundry tests (`41` unit/edge/fuzz × 1,000 runs + `1` invariant suite checking `4` invariants over 256×32 = 8,192 calls), `10/10` single-line mutations caught (`VERIFICATION.md`), `scripts/verify-guard-hashscan.ts` (Sourcify APIv2 `https://sourcify.dev/server`, `POST /v2/verify/{chainId}/{address}`, `--creation-tx`, `--check-only`, `--no-poll`, bundles all 4 `.sol` files + `forge verify-contract` fallback), plus **Hedera testnet demo LIVE** on [`0.0.11747803`](https://hashscan.io/testnet/contract/0.0.11747803) ([allowed swap](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c) + [`GapTooWide(295)` revert](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5)) | Broadcast `contracts/script/DeployAssayGuard.s.sol` on Hedera mainnet, verify source on Sourcify/HashScan within 1h via `scripts/verify-guard-hashscan.ts`, fund guard, and execute 1 allowed mainnet swap |
| **TypeScript Core & Tests** | `tsc --noEmit` (`0` errors), Vitest `142 / 142` passing tests across `14` files (math properties, engine/replay, SQLite/HCS outbox, x402 replay defense, security audit regressions, clamped AI SDK v7 loop, ENSv2 resolver, stateless `POST /mcp` with `ensName`/`snapshotId`/`amountHbar`, strict-OKLCH Live UI + `new Function()`, Agent Kit v4 plugin/policy/hook, Saturday scripts + `update-ens-status.ts`), `gitleaks` (`0` leaks) | Keep `pnpm verify` green after final `README.md` link updates |
| **Agent Kit v4 & Buyer UX** | `src/plugin/policy.ts` (`AssayPriceIntegrityPolicy`), `src/plugin/hook.ts` (`AssayAuditHook` non-blocking `AbstractHook` lifecycle observability), `src/plugin/tools/assay-check.ts` (`AssayCheckTool` / `assay_check_tool`), `src/plugin/index.ts` (`createAssayPlugin`, `assayPlugin`), `scripts/buy-assay-snapshot.ts` (5-line buyer snippet + `--dry-run`), `scripts/buy-external-x402.ts` (`--dry-run`) | Get >= 1 **external counterparty** mainnet x402 payment (`$0.01 USDC`) and run `scripts/buy-external-x402.ts` against an external team's paid endpoint; collect partner feedback |
| **Identity & Discovery** | `src/ens/resolver.ts`, `src/ens/status-writer.ts`, `scripts/ens-setup-commands.ts` (unsigned Owner calldata + EAC `grantSetterRoles`), `scripts/update-ens-status.ts` (delegated non-Owner `setText` signer + `--dry-run`), **ERC-8004 Agent `#350` minted LIVE** on Hedera testnet (`296`, [tx `0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)), `scripts/register-hcs14.ts` (HOL `AgentRegistrationRequest` / HCS-11 profile schema, `--dry-run` verified) | Owner wallet executes Sepolia ENSv2 setup (`assay.<name>.eth`, `referee.*`, `trader.*`, `agent-registration[...][350]`, EAC `grantSetterRoles`) and runs `register-hcs14.ts` live on HOL Registry Broker |
| **Pitch & Demo** | Upgraded `README.md` (Mermaid, Unified Actor Permissions table, Hedera Agent Accounts Prior Art, Agent Kit v4 quickstart), `docs/DEMO_SCRIPT.md` (3:00 real-speed script), `docs/SUBMISSION_AUDIT.md`, Live Instrument UI (`NumberFlow`, live `$0.01`/`$0.02 surge` x402 pill, 3-gate strip `Oracle Fresh`/`Bounds Clear`/`Guard <= 150 bps`, Calibration Inspector, Fleet Panel showing role/ERC-8004/guard cap/last action, unified `#permissions-matrix`, `aria-busy` icon buttons, 4-step replay, `/r/:id`, standalone `Integrate Assay` tabs) | Record 3:00 real-speed human-voiced screen-capture video, populate remaining `[PENDING SATURDAY]` mainnet/ENS links in `README.md`, submit by Sun 16:00 Warsaw |

---

## Official 7-Criterion Weighted Scorecard (Current Verified Baseline)

| Section | Score | Weight | Weighted | Key Finding |
| --- | --- | --- | --- | --- |
| Innovation | 4/5 | 10% | 2.80 | First pay-per-call EIP-712 price-integrity referee over Hedera x402 with block replay + `AssayGuard` + Agent Kit v4 policy; math cleanly cites Compound/Revert prior art |
| Feasibility | 5/5 | 10% | 3.50 | Strong technical soundness, clear unit economics (`$0.01`/`$0.02` vs sub-cent HCS), adaptive `<7d`/`<2d` runway logic, Web3 necessity proved on-chain |
| Execution | 4/5 | 20% | 5.60 | Live HTTPS endpoint, Hedera testnet `AssayGuard` + `GapTooWide(295)` revert live (`0.0.11747803`), `142/142` Vitest + `42/42` Foundry (`10/10` mutants), Agent Kit v4 plugin/policy/hook, OKLCH NumberFlow UI + Fleet Panel + `#permissions-matrix`, Sourcify v2 & `update-ens-status.ts`; awaits mainnet guard & swap |
| Integration | 4/5 | 15% | 4.20 | Deep HCS (`0.0.10976874`), HTS (`0x167`), Mirror Node, SaucerSwap, Chainlink, Supra, x402, Agent Kit v4, ENSv2, ERC-8004/HCS-14 wiring; awaits Saturday live txs/IDs |
| Validation | 1/5 | 15% | 1.05 | Zero external counterparty x402 payments or documented third-party feedback cycles recorded yet (highest-leverage Saturday priority) |
| Success | 3/5 | 20% | 4.20 | Strong architecture for Hedera account/TPS growth (HCS beats/revs, x402 settlements, Agent Kit v4 swap gating), awaiting live mainnet swaps & HCS-14 directory |
| Pitch | 4/5 | 10% | 2.80 | Crisp narrative, Mermaid architecture, `VERIFICATION.md`, `DEMO_SCRIPT.md`, interactive `Integrate Assay` UI; 3:00 real-speed human video pending Saturday recording |
| **Total** | **25/35** | **100%** | **24.15** | **Estimated Current Baseline Grade: 69.0%** *(Projected **91.0% / 31.85** once Saturday checklist lands)* |

---

## Detailed Criterion Findings

### 1. Innovation — 4/5 (`2.80 / 3.50`, 10% weight)

- **Evidence:**
  - `src/snapshot/engine.ts` + `src/snapshot/signer.ts`: Produces EIP-712 signed verdicts normalizing Chainlink `HBAR/USD ÷ USDC/USD` against SaucerSwap V2 30m TWAP (`0.0.3964804`) and Supra Push Oracle V2 (`0xD02cc7a...`), plus exact historical block-pinned Mirror Node replay (`GET /v1/verify/:id`, `POST /v1/verify`, `/r/:id`).
  - `contracts/src/AssayGuard.sol`: Re-reads both Chainlink proxies (`minAnswer`/`maxAnswer` bounds + 25h staleness) and pool TWAP on-chain at execution time; locks swap path to immutables (`abi.encodePacked(tokenIn, poolFee, tokenOut)`).
  - `src/plugin/policy.ts` + `src/plugin/hook.ts` + `src/plugin/tools/assay-check.ts`: Fail-closed `AssayPriceIntegrityPolicy` (`AbstractPolicy`), non-blocking `AssayAuditHook` (`AbstractHook`), and `AssayCheckTool` (`BaseQueryTool`) bring x402-gated pre-swap oracle protection and lifecycle telemetry directly to Hedera Agent Kit v4 agents.
  - `src/ens/resolver.ts` + `src/web/page.ts`: Zero-hardcode verification starting from an ENSv2 name (`assay.*`, `referee.*`, `trader.*`) plus read-only MCP (`POST /mcp`) and WebMCP (`document.modelContext`).
- **Gaps:** The core oracle-TWAP bounding rule is intentionally honest prior art (`README.md`, `docs/planning/build-spec.md`), not novel math, and cross-chain bonded verifiers / multi-asset feeds remain post-hackathon (`VERIFICATION.md`).
- **Quick Wins:** Highlight "Chainlink gives the price; Assay tells you whether to trust it right now" in the live demo and pair it with an external agent calling `AssayPriceIntegrityPolicy` on mainnet.

### 2. Feasibility — 5/5 (`3.50 / 3.50`, 10% weight)

- **Evidence:**
  - Explicit Web3 necessity: `AssayGuard.sol` must enforce on-chain `GapTooWide`, `BoundHit`, rolling 24-hour `VolumeEntry[]` caps, and `max(minOutQuote, oracleFloor)` atomically during SaucerSwap swaps even if the off-chain agent server is compromised (`README.md` Key Separation table).
  - Documented unit economics & adaptive behavior (`src/x402/payment.ts`, `src/agent/clamp.ts`, `docs/planning/build-spec.md`): `$0.01 USDC` (`$0.02` on `warn`/`halt`) vs `~$0.0008–$0.0014` HCS message cost; trading stops `< 7 days` runway (`RUNWAY_LOW_PAUSE_TRADING`) while x402 revenue stays open; loop stops `< 2 days` (`RUNWAY_CRITICAL_STOP`).
  - Realistic Hedera-specific operational engineering: skips throttled `QuoterV2` (`0.0.3949424`), avoids retired Hashport `WETH[hts]`, compiles `solc 0.8.30` for `evm_version = "prague"` (`contracts/foundry.toml`), and caps `MAX_VOLUME_ENTRIES = 256` against gas DoS.
- **Gaps:** No live production P&L history yet beyond initial account provisioning (`0.0.10976821`, `0.0.10976874`).
- **Quick Wins:** Execute 2–3 real mainnet sales + 1 allowed swap + 1 bought input Saturday so `/v1/ledger` shows live positive/negative cashflows on HashScan.

### 3. Execution — 4/5 (`5.60 / 7.00`, 20% weight)

- **Evidence:**
  - Live HTTPS infrastructure at [`https://assay.assayhbar.com`](https://assay.assayhbar.com) (`Dockerfile`, `docker-compose.yml`, `Caddyfile.example`).
  - Clean modular TypeScript architecture (`src/snapshot/`, `src/db/`, `src/hcs/`, `src/x402/`, `src/mcp/`, `src/agent/`, `src/guard/`, `src/ens/`, `src/web/`, `src/plugin/`) compiling cleanly under strict `tsc --noEmit` (`0` errors).
  - Exhaustive automated verification: `142 / 142` Vitest tests across `14` files (including `fast-check` property tests, 9 security-audit regressions in `test/security.audit.test.ts`, stateless `POST /mcp` `ensName`/`snapshotId`/`amountHbar` checks in `test/server.routes.test.ts`, and `test/plugin.hook.test.ts`), `42 / 42` Foundry tests (`41` unit/fuzz × 1,000 runs + `1` stateful invariant suite × 8,192 calls in `contracts/test/`), `10 / 10` single-line mutants caught (`VERIFICATION.md`), `0` gitleaks leaks, and turnkey Saturday scripts (`scripts/register-erc8004.ts`, `scripts/register-hcs14.ts`, `scripts/verify-guard-hashscan.ts` on Sourcify APIv2, `scripts/buy-external-x402.ts`, `scripts/buy-assay-snapshot.ts`, `scripts/update-ens-status.ts`) verified via `test/scripts.saturday.test.ts` + `--dry-run`.
  - Live Hedera testnet demo verified on HashScan (`0.0.11747803` allowed swap [`0xe0533314...`](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c) + [`GapTooWide(295)` revert `0xf65939ff...`](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5)) and ERC-8004 Agent `#350` minted ([`0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)).
  - Polished strict-OKLCH Live Instrument UI (`src/web/styles.ts`, `src/web/page.ts`, `src/web/client-script.ts`) featuring zero-dependency NumberFlow rolling digits, live `$0.01 USDC` / `$0.02 USDC surge` x402 fee badge, 3-gate decision strip (`Oracle Fresh`, `Bounds Clear`, `Guard <= 150 bps`), Calibration Inspector presets, live Fleet Panel (`referee.*`/`trader.*` role, ERC-8004, guard caps, live last action), unified `#permissions-matrix`, `aria-busy` icon buttons, 4-step Mirror Node replay stepper, `/r/:id` shareable replay banner, Test-a-Trade floor bars, and standalone `Integrate Assay` tabs (`test/web.page.test.ts`, `docs/design/UI_DESIGN_PLAN.md`).
- **Gaps:** `AssayGuard.sol` is not yet deployed & verified on Hedera mainnet, no live mainnet swap exists on HashScan yet, and Lightsail VPS needs `docker compose up -d --build` to serve latest UI and MCP updates.
- **Quick Wins:** Deploy VPS update + run Saturday's mainnet deploy/verify/swap sequence (`DeployAssayGuard.s.sol` -> `scripts/verify-guard-hashscan.ts` -> fund `AssayGuard` -> 1 mainnet swap). That raises Execution directly to **5/5 (`+1.40` weighted points)**.

### 4. Integration — 4/5 (`4.20 / 5.25`, 15% weight)

- **Evidence:**
  - **Hedera Consensus Service:** Live mainnet topic `0.0.10976874` (`admin_key: null`, `submit_key` = Trader `0.0.10976821`) fed by crash-safe SQLite outbox (`src/hcs/outbox.ts`, `src/db/store.ts`) using `@hiero-ledger/sdk` `2.90.1`.
  - **Hedera Token Service (`0x167`):** `AssayGuard.associateTokens()` handles `HTS_SUCCESS (22)` and `HTS_ALREADY_ASSOCIATED (194)` for WHBAR (`0.0.1456986`) and USDC (`0.0.456858`).
  - **Ecosystem Partners:** SaucerSwap V2 (`0.0.3964804`, `0.0.3949434`), Chainlink proxies + aggregator bounds (`minAnswer`/`maxAnswer`), Supra Push Oracle V2 (`0xD02cc7a...`), Blocky402 (`@x402/*` `2.33.0`), Hedera Agent Kit v4 (`@hashgraph/hedera-agent-kit` `4.2.0`).
  - **Identity & Agent Interop:** Sepolia ENSv2 (`src/ens/resolver.ts`, `src/ens/status-writer.ts`, `scripts/ens-setup-commands.ts`), Hedera testnet ERC-8004 (`scripts/register-erc8004.ts`), HOL HCS-14 (`scripts/register-hcs14.ts`), MCP v1 (`src/mcp/server.ts`), WebMCP, A2A agent card (`src/server.ts`).
- **Gaps:** Mainnet `AssayGuard` contract, Sepolia ENSv2 live records, ERC-8004 NFT token ID, and HCS-14 UAID are not yet broadcast on-chain.
- **Quick Wins:** Execute `ens-setup-commands.ts` (Owner wallet), `register-erc8004.ts`, `register-hcs14.ts`, and `DeployAssayGuard.s.sol` Saturday morning (**4/5 -> 5/5**, `+1.05` weighted points).

### 5. Validation — 1/5 (`1.05 / 5.25`, 15% weight)

- **Evidence:** Self-service onboarding primitives are ready (`GET /v1/preview/HBAR`, `scripts/buy-assay-snapshot.ts` 5-line snippet, `Integrate Assay` UI panel, `scripts/buy-external-x402.ts`, `src/plugin/`), and live server `https://assay.assayhbar.com` is publicly reachable.
- **Gaps:** **Critical hackathon gap:** Zero external counterparty x402 payments (`externalPaymentCount === 0`) and zero documented external user/developer feedback sessions currently exist in the repository. Under the rubric, internal-only testing scores **1/5**.
- **Quick Wins:** Share the 5-line `scripts/buy-assay-snapshot.ts` snippet in ETHGlobal Discord and DM 3–4 teams building x402/Most Profitable agents; capture at least 1–2 outside `$0.01 USDC` payments on Hedera mainnet (`0.0.10976821` / HCS `0.0.10976874`), buy 1 external team's paid input via `scripts/buy-external-x402.ts`, and log their feedback (`1/5 -> 4/5`, **`+3.15` weighted points**).

### 6. Success — 3/5 (`4.20 / 7.00`, 20% weight)

- **Evidence:**
  - Live mainnet Trader account (`0.0.10976821`) and live HCS topic (`0.0.10976874`) already anchored on Hedera mainnet.
  - Architecture structurally drives ongoing Hedera activity: every paid verdict generates an x402 USDC settlement + HCS `rev` transaction; every autonomous decision/trade/heartbeat logs to HCS (`rev`/`cost`/`decision`/`beat`); and `AssayPriceIntegrityPolicy` gives external Agent Kit v4 swap bots an off-the-shelf Hedera x402 dependency (`src/plugin/policy.ts`).
- **Gaps:** Live mainnet swap volume, external payer TPS, and HOL HCS-14 directory discoverability are not yet active on-chain; post-hackathon growth targets in `README.md` lack concrete TPS/account-creation estimates.
- **Quick Wins:** Complete Saturday mainnet swaps, external x402 transactions, and HOL Registry Broker HCS-14 registration (`3/5 -> 4/5`, `+1.40` weighted points).

### 7. Pitch — 4/5 (`2.80 / 3.50`, 10% weight)

- **Evidence:**
  - Clear single-line thesis ("Chainlink for Agents gives agents Chainlink's price; Assay tells them whether to trust it right now").
  - High-trust technical presentation: upgraded `README.md` (Mermaid diagram, Blast Radius table, Prior Art table, Agent Kit v4 quickstart), `VERIFICATION.md` (honest property/mutation report + explicit assumptions), `docs/ai-log.md` + `docs/prompts/`, and timed 3:00 `docs/DEMO_SCRIPT.md`.
- **Gaps:** The 3:00 human-voiced screen-capture video is not yet recorded, and `README.md` currently displays `[PENDING SATURDAY]` placeholders for Saturday's live HashScan/ENS/video URLs.
- **Quick Wins:** Record the 3:00 video strictly following `docs/DEMO_SCRIPT.md` and replace every `[PENDING SATURDAY]` placeholder in `README.md` before Sun 16:00 Warsaw (`4/5 -> 5/5`, `+0.70` weighted points).

---

## Top 5 Ranked Improvements (By Weighted Grade Impact)

| Rank | Action Item | Criteria Impacted | Est. Score Delta | Effort |
| --- | --- | --- | --- | --- |
| **1** | **Secure >= 1 external counterparty mainnet x402 payment + buy 1 external team's x402 input + log feedback** (via `scripts/buy-assay-snapshot.ts` outreach & `scripts/buy-external-x402.ts`) | **Validation (15%)**, Success (20%), Most Profitable gate | **`+3.15` to `+4.55` pts** (`+9.0%–13.0%`) | Moderate (outreach + 1 CLI call) |
| **2** | **Deploy mainnet `AssayGuard.sol`, verify on HashScan within 1h (`verify-guard-hashscan.ts`), execute 1 mainnet allowed swap & 1 testnet `GapTooWide` revert (`TestnetGapRevertDemo.s.sol`)** | **Execution (20%)**, **Integration (15%)**, **Success (20%)**, Smartest DeFi gate | **`+3.85` pts** (`+11.0%`) | Moderate (~15 min turnkey execution) |
| **3** | **Publish live Sepolia ENSv2 records (`ens-setup-commands.ts`), mint Hedera testnet ERC-8004 NFT (`register-erc8004.ts`), and register HCS-14 (`register-hcs14.ts`)** | **Integration (15%)**, **Success (20%)**, ENS ENSv2 gate | Included in Execution/Integration/Success unlock + mandatory ENS eligibility | Quick/Moderate (~15 min Owner signing) |
| **4** | **Record the 3:00 real-speed, human-voiced screen-capture demo video (`docs/DEMO_SCRIPT.md`)** | **Pitch (10%)**, ETHGlobal mandatory requirement | **`+0.70` pts** (`+2.0%`) | Moderate (~30 min capture + check) |
| **5** | **Redeploy updated UI/server to Lightsail (`docker compose up -d --build`) and replace all `[PENDING SATURDAY]` links in `README.md`** | **Execution (20%)**, **Pitch (10%)** | Eliminates stale placeholders & showcases NumberFlow/Calibration UI live | Quick (~10 min) |

---

## Per-Track Compliance Checklists

### 1. Hedera Most Profitable ($7k)

- [x] **Agent account earns & spends on Hedera:** Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) wired as x402 `payTo` (`$0.01`/`$0.02 USDC` dynamic pricing) and `buyExternalX402Input` buyer (`$0.05` cap).
- [x] **Public HCS revenue & cost ledger:** Live mainnet HCS topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) anchored via atomic `finalizePaymentAndEnqueueRev` (`src/db/store.ts`, `src/x402/payment.ts`) and surfaced at `GET /v1/ledger`.
- [x] **External developer integration kit:** Hedera Agent Kit v4 `AssayPriceIntegrityPolicy` + `AssayAuditHook` + `AssayCheckTool` (`src/plugin/index.ts`) and 5-line x402 buyer CLI (`scripts/buy-assay-snapshot.ts`).
- [x] **ERC-8004 Identity NFT on Hedera testnet:** Agent `#350` registered ([HashScan `0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)).
- [x] [50 HBAR seed transfer to Trader `0.0.10976821`](https://hashscan.io/mainnet/transaction/0.0.995584-1796486541-565686353).
- [ ] Confirm the remaining 1 USDC seed transfer in the Trader’s token balance.
- [ ] **[PENDING SATURDAY]** Receive **>= 1 real payment from an external counterparty** (different account from `TRADER_ACCOUNT_ID` and `TEST_BUYER_ACCOUNT_ID`, so `externalPaymentCount >= 1` and HCS `rev` shows `isExternalPayer: true`).
- [ ] **[PENDING SATURDAY]** Purchase **>= 1 paid external input** via `scripts/buy-external-x402.ts` (anchors HCS `cost` entry).
- [ ] **[PENDING SATURDAY]** Register **HCS-14** agent ID via HOL Registry Broker (`scripts/register-hcs14.ts`).

### 2. Hedera Smartest DeFi ($7k)

- [x] **Autonomous AI decision loop on live data:** AI SDK v7 `decideTrade` + deterministic `clampDecision` + mandatory Mirror Node `/api/v1/contracts/call` dry-run (`src/agent/`, `src/guard/`).
- [x] **On-chain execution guard:** `contracts/src/AssayGuard.sol` (`solc 0.8.30`, `prague`) with 42/42 Foundry tests + 10/10 mutants caught (`VERIFICATION.md`).
- [x] **Interactive & public audit trail:** Test-a-trade simulator (`GET /v1/check-trade`), 50-cycle shadow decisions (`GET /v1/ledger`), and HCS `decision`/`beat` logs on topic `0.0.10976874`.
- [x] **README covers setup, architecture, economic model, and decision logic:** Verified in [`README.md`](../README.md) (including Unified Actor Permissions table & Hedera Agent Accounts Prior Art composability).
- [x] **Hedera testnet (`296`) `GapTooWide(295)` revert & allowed swap live on HashScan:** Guard [`0.0.11747803`](https://hashscan.io/testnet/contract/0.0.11747803), allowed swap [`0xe0533314...`](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c), and `GapTooWide(295)` revert [`0xf65939ff...`](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5).
- [ ] **[PENDING SATURDAY]** Deploy `AssayGuard.sol` to Hedera mainnet (`DeployAssayGuard.s.sol`), verify source on Sourcify v2/HashScan within 1h (`scripts/verify-guard-hashscan.ts`), fund float (`WHBAR` + `USDC`), and execute **>= 1 allowed mainnet swap** (`TradeExecuted` on HashScan).

### 3. ENS ENSv2 ($5k)

- [x] **No hard-coded addresses in UI flow:** `src/web/client-script.ts` resolves via `/v1/ens/resolve` -> `resolveAssayEns` (`src/ens/resolver.ts`, `ENSV2_SEPOLIA.universalResolver = 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`), fetching `addr(60)`, `addr(0x80000127)`, `agent-context`, `agent-endpoint[web]`, `agent-endpoint[mcp]`, `payment-preference` (ENSIP-31), `hcs-topic`, `agent-status`, `agent-registration[...]` (ENSIP-25), and `referee.` + `trader.` fleet subnames.
- [x] **Delegated Enhanced Access Control (`agent-status` role):** `src/ens/status-writer.ts` + `scripts/ens-setup-commands.ts` encodes `grantSetterRoles(...)` for `PermissionedResolver` (`grantRoles()` explicitly avoided per ENSv2 spec).
- [x] **Live deployed web app URL:** [`https://assay.assayhbar.com`](https://assay.assayhbar.com) is live over HTTPS (ENS prize requires a live demo, never video alone).
- [ ] **[PENDING SATURDAY]** Execute `scripts/ens-setup-commands.ts` unsigned Owner transactions on Ethereum Sepolia to deploy `OwnedResolver`, subregistry, `assay.<name>.eth`, `referee.*`, `trader.*`, and EAC role delegation; update VPS `.env` `ENS_NAME` so `https://assay.assayhbar.com` resolves live ENSv2 records on load.

### 4. ETHGlobal Classic Finalist

- [x] **Steady commit history after Thu Dec 3 18:00 kickoff:** Verified multi-commit progression (`git log --oneline`) with pre-hackathon specs preserved in `docs/planning/`.
- [x] **Full AI disclosure & sanitized prompt logs:** [`docs/ai-log.md`](./ai-log.md) + [`docs/prompts/`](./prompts/README.md) (`00`, `01`, `02`, plus overnight swarm log to be finalized before commit).
- [x] **Clean secret hygiene & verification gate:** `pnpm verify` (`tsc --noEmit`, `142/142` Vitest, `42/42` Foundry, `0` gitleaks).
- [ ] **[PENDING SATURDAY]** Update all `[PENDING SATURDAY]` links in `README.md` and submit **2–4 minute video** (`>= 720p`, strictly **1x real speed**, **own human voice**, zero keys/IPs) per [`docs/DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) before **Sun Dec 6 16:00 Warsaw** (hard cutoff 18:00).
- [ ] **[OPTIONAL SATURDAY 18:00 GATE]** Only if all 4 tracks above are green: 1-hour Base Sepolia Bloxchain (`ParticleCS`) test evaluation (`docs/planning/build-spec.md:424`).
