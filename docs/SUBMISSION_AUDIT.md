# Assay — Hackathon Submission Audit & Judging Scorecard

**Audit Date:** 2026-12-06 (Post-`/agents` Explorer, 5-Tool MCP/WebMCP & Final Full-Skills Audit)  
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
- **Tech Stack:** Node 24 LTS, TypeScript (strict `NodeNext`), Hono 4.13, `@x402/*` `2.33.0` (Blocky402 primary + Launa verify fallback), `@hiero-ledger/sdk` `2.90.1`, `viem` `2.58`, Vercel AI SDK `ai` 7 + `@ai-sdk/anthropic` + `@ai-sdk/openai` + `zod` 4, `better-sqlite3` `13.2`, Solidity `0.8.30` / Foundry (`evm_version = "prague"`), `@hashgraph/hedera-agent-kit` `^4.2.0`, `@modelcontextprotocol/sdk` `1.32.2` + WebMCP.
- **Hedera & Cross-Chain Services Used:**
  - **Hedera Consensus Service (HCS):** Mainnet ledger topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) (`rev`, `cost`, `decision`, hourly `beat`).
  - **Hedera Token Service (HTS `0x167`):** `AssayGuard.associateTokens()` (`0x2e13109c...`) + WHBAR (`0.0.1456986`) / USDC (`0.0.456858`) transfers; Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) (`max_automatic_token_associations: -1`).
  - **Hedera Smart Contract Service (`prague`):** Mainnet `AssayGuard.sol` [`0.0.10978610`](https://hashscan.io/mainnet/contract/0.0.10978610) (`0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d`, Sourcify `exact_match` `matchId: 60985160`) + `TickMathMinimal.sol` + testnet [`0.0.11747803`](https://hashscan.io/testnet/contract/0.0.11747803).
  - **Hedera Mirror Node REST:** Historical block-pinned `/api/v1/contracts/call` replay (`src/snapshot/mirror-client.ts`), mandatory pre-broadcast trade simulation (`src/guard/client.ts`), and cached `/v1/onchain` explorer aggregation (`src/onchain/overview.ts`: contract entity/token pagination, `Error(string)`/`AssayGuard` revert decoding, Trader balances, HCS topic feed).
  - **Ecosystem Integrations:** SaucerSwap V2 pool `0.0.3964804` (`0xC5B707348dA504E9Be1bD4E21525459830e7B11d`) & SwapRouter `0.0.3949434`, Chainlink `HBAR/USD` & `USDC/USD` & `USDT/USD`, Supra Push Oracle V2 (`0xD02cc7a670047b6b012556A88e275c685d25e0c9`, pair `75`), Blocky402 x402 facilitator, Hedera Agent Kit v4 (`src/plugin/`), stateless MCP (`POST /mcp`: 5 tools, 3 `assay://` resources, 2 prompts), 5-tool WebMCP (`document.modelContext`), `GET /llms.txt`, Sepolia ENSv2 + ENSIP-25/31 (`src/ens/`), Hedera testnet ERC-8004 `#350` (`scripts/register-erc8004.ts`), and HOL Registry Broker HCS-14 (`scripts/register-hcs14.ts`).

---

## Asset Readiness Inventory (Verified Now vs. Pending Saturday)

| Category | Verified & Working Now | Pending Saturday Execution |
| --- | --- | --- |
| **Live HTTPS Runtime** | `https://assay.assayhbar.com` behind Caddy (`Dockerfile`, `docker-compose.yml`, `Caddyfile.example`); **`/health` `200`, `/v1/preview/HBAR` `200`, `/v1/integrity/HBAR` `402` (`$0.01 USDC`), `/v1/ledger` (`guardAddress: 0x2cde...293d`), `/agents` (`200`), `/v1/ens/resolve?name=assayhbar.eth` (`resolved: true, errors: []`), `/v1/verify/assay-000612` (`gapDeltaBps: 0`), `POST /mcp`, `/.well-known/*` ALL LIVE** | Set `TEST_BUYER_ACCOUNT_ID=0.0.10979571` in `.env` so self-smoke payment stays strictly separate from unrelated external payers |
| **Mainnet Accounts & HCS** | Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) (EVM address from ECDSA public key `0xf27835b4e50c1e9bfddbb61e56e751eab81180a6`, funded); HCS topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) (`admin_key: null`, `submit_key` = `0.0.10976821`; live **`beat`, `decision` `#64`, and `rev` `#65`**); Referee signer `0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd` | Keep Trader funded through judging (`Sun–Thu`) |
| **Smart Contracts & Verification** | **Mainnet `AssayGuard.sol` LIVE** at [`0.0.10978610`](https://hashscan.io/mainnet/contract/0.0.10978610) / `0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d` ([Sourcify `exact_match` `matchId: 60985160`](https://sourcify.dev/server/v2/contract/295/0x2cdebb9aa9ec1c00fc5a5a97d68653a1decc293d), `associateTokens()` [`0x2e13109c...`](https://hashscan.io/mainnet/transaction/0x2e13109c210f7c53cabee7da6901fed13e002113d64fa86797b299a9e86d81c8), funded `400 WHBAR` + `18 USDC`, now `370.27 WHBAR + 19.50 USDC` after **LIVE allowed mainnet swap [`0xe66e9ed8...`](https://hashscan.io/mainnet/transaction/0xe66e9ed8c7ce0fb5d3a84050a2bc5a22fd7169d39c227f4952a97b9f408614cd)** `29.72560295 WHBAR -> 1.500394 USDC` + [HCS `decision` `#64`](https://hashscan.io/mainnet/transaction/0.0.10976821-1796568650-305497804)); **`43` passing Foundry tests** + `10/10` mutants caught (`VERIFICATION.md`); **Hedera testnet demo LIVE** on [`0.0.11747803`](https://hashscan.io/testnet/contract/0.0.11747803) ([allowed swap](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c) + [`GapTooWide(295)` revert](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5)) | — (both mainnet & testnet contract proofs LIVE) |
| **TypeScript Core & Tests** | `tsc --noEmit` (`0` errors), Vitest **`180 / 180` passing tests across `16` files** (`guard.oneshot`: `10`, `onchain.overview`: `5`, `web.page`: `17`, `ens.resolver`: `9`, `server.routes`: `10`, `security.audit`: `13`, `scripts.saturday`: `19`, `agent.clamp`: `10`, `agent.loop`: `18`, `plugin.policy`: `15`, `plugin.tool`: `10`, `plugin.hook`: `6`, `snapshot.math`: `25`, `snapshot.engine`: `6`, `db.outbox`: `5`, `dependency.pins`: `2`), `gitleaks` (`0` leaks) | Keep `pnpm verify` green after final submission link updates |
| **Agent Kit v4 & Buyer UX** | `src/plugin/policy.ts` (`AssayPriceIntegrityPolicy`), `src/plugin/hook.ts` (`AssayAuditHook`), `src/plugin/tools/assay-check.ts` (`AssayCheckTool`), `src/plugin/index.ts`, `scripts/buy-assay-snapshot.ts` (`npx --yes github:cleanerzkp/assay#buyer-cli`), `scripts/buy-external-x402.ts`, **LIVE Blocky402 mainnet `$0.01 USDC` settlement** ([`0.0.10571514-1796569498-490254616`](https://hashscan.io/mainnet/transaction/0.0.10571514-1796569498-490254616) from separate buyer `0.0.10979571` -> HCS `rev` `#65` [`0.0.10976821-1796569509-519232023`](https://hashscan.io/mainnet/transaction/0.0.10976821-1796569509-519232023) -> replay `/r/assay-000612`) | Get >= 1 **unrelated external counterparty** mainnet x402 payment (`$0.01 USDC`) and run `scripts/buy-external-x402.ts` against an external team's paid endpoint (`cost`); log partner feedback |
| **Identity & Discovery** | `src/ens/resolver.ts`, `src/ens/status-writer.ts`, `scripts/ens-setup-commands.ts` (unsigned Owner calldata + EAC `grantSetterRoles`), `scripts/update-ens-status.ts` (delegated non-Owner `setText` signer + `--dry-run`), **Sepolia ENSv2 LIVE** (`assayhbar.eth` [reveal `0x0166b964...`](https://eth-sepolia.blockscout.com/tx/0x0166b964820c940035003d7622aa285718be4c39422c486d86b9e5782fe905fd), `referee.assayhbar.eth` [`0x4a32fa34...`](https://eth-sepolia.blockscout.com/tx/0x4a32fa34d3c1d47e26bca94d219aed1c339057d7f6ca89f8ba20edfae9ed35aa) + EAC [`0xfebc20dd...`](https://eth-sepolia.blockscout.com/tx/0xfebc20dd488b1274ca0ddcc6eab08bd89f9b354ba850be80f2ad65b4b19d1bf3), `trader.assayhbar.eth` [`0x357ff103...`](https://eth-sepolia.blockscout.com/tx/0x357ff1032b5976fad08aa2ba05d281b9d68549a73742df8ce1f5672de0746ddb) + EAC [`0x0b6203bd...`](https://eth-sepolia.blockscout.com/tx/0x0b6203bdc16e46712b1bd88551a5bac66492eeeac578a8620b830336fe3d1009), `UniversalResolver` verified `errors: []`), **ERC-8004 Agent `#350` minted LIVE** on Hedera testnet (`296`, [tx `0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)), `scripts/register-hcs14.ts` (HOL `AgentRegistrationRequest` / HCS-11 profile schema, `--dry-run` verified) | Run `register-hcs14.ts` live on HOL Registry Broker with `HOL_API_KEY` (unauthenticated call returned HTTP `401`) and set `ENS_NAME=assayhbar.eth` on VPS |
| **Pitch & Demo** | Upgraded `README.md`, `docs/SUBMISSION_FORM.md` (ready-to-paste ETHGlobal form kit), `docs/DEMO_SCRIPT.md` (3:00 real-speed script incl. `/agents` live topology + MCP playground beat), `docs/SUBMISSION_AUDIT.md`, `docs/prompts/06-mcp-agents-explorer-and-final-audit.md`, Live Instrument UI (`/`), and `/agents` Interactive Explorer (`svg#topo-svg`, float band meter, decoded execution/HCS tables, live `POST /mcp` playground, 5 WebMCP tools, client snippets) | Record 3:00 real-speed human-voiced screen-capture video, capture 6 screenshots, fill `[PENDING SATURDAY / SUNDAY]` links, submit by Sun 16:00 Warsaw |

---

## Official 7-Criterion Weighted Scorecard (Current Verified Baseline)

| Section | Score | Weight | Weighted | Key Finding |
| --- | --- | --- | --- | --- |
| Innovation | 4/5 | 10% | 2.80 | Pay-per-call EIP-712 referee over Hedera x402 + block replay + `AssayGuard` + Agent Kit v4 policy + interactive `/agents` MCP/topology explorer; math honestly cites Compound/Revert prior art |
| Feasibility | 5/5 | 10% | 3.50 | Strong technical soundness, clear unit economics (`$0.01`/`$0.02` vs sub-cent HCS), adaptive `<7d`/`<2d` runway logic, Web3 necessity proved on-chain |
| Execution | 5/5 | 20% | 7.00 | Live HTTPS endpoint (`/`, `/agents` `200`, `assayhbar.eth` live), mainnet `AssayGuard` (`0.0.10978610`, Sourcify `exact_match`, **LIVE swap `0xe66e9ed8...` + HCS `#64`**), testnet `0.0.11747803` + `GapTooWide(295)`, live Blocky402 `rev` `#65`, `180/180` Vitest (`16` files) + `43/43` Foundry (`10/10` mutants) |
| Integration | 4/5 | 15% | 4.20 | HCS (`0.0.10976874`), HTS `0x167` (`associateTokens`), mainnet `0.0.10978610`, testnet `0.0.11747803`, ERC-8004 `#350`, **Sepolia ENSv2 `assayhbar.eth` LIVE** (`errors: []`), SaucerSwap CREATE2 pool, Chainlink, Supra, x402, Agent Kit v4, 5-tool MCP/WebMCP & `/v1/onchain` Mirror aggregator; awaits VPS `ENS_NAME=assayhbar.eth` + `HOL_API_KEY` for HCS-14 |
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
  - `src/ens/resolver.ts` + `src/web/page.ts` + `src/web/agents-page.ts` + `src/mcp/server.ts`: Zero-hardcode verification starting from an ENSv2 name (`assay.*`, `referee.*`, `trader.*`) paired with stateless `POST /mcp` (`5` read-only tools, `3` `assay://` resources, `2` guided prompts), `5` browser WebMCP tools, `GET /llms.txt`, and an interactive `/agents` topology explorer (`GapTooWide Revert` scenario simulation + live Mirror Node explorer).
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
  - Clean modular TypeScript architecture (`src/snapshot/`, `src/db/`, `src/hcs/`, `src/x402/`, `src/mcp/`, `src/onchain/`, `src/agent/`, `src/guard/`, `src/ens/`, `src/web/`, `src/plugin/`) compiling cleanly under strict `tsc --noEmit` (`0` errors) and preserving zero `src/plugin/*` or `@hashgraph/hedera-agent-kit` imports in `src/index.ts`, `src/server.ts`, `src/mcp/`, `src/onchain/`, and `src/web/`.
  - Exhaustive automated verification: **`180 / 180` Vitest tests across `16` files** (covering `test/guard.oneshot.test.ts` bounded one-shot swap CLI `10`, `test/onchain.overview.test.ts` Mirror Node contract/entity pagination & decoder regressions `#46`; `#47` RFC 1035 ENSv2 validation, MCP prompt/injection limits, `Allow: POST` / `Cache-Control` headers, `/v1/onchain` 429 rate-limit, and x402 header-type hardening; `#48` `svg#topo-svg` `clipPath` bounds, orthogonal edge routing, APCA contrast, GPU `scaleX` float band meter, `1rem` iOS input zoom fix, roving tabindex keyboard nav, and `390px` layout across `/` and `/agents`; plus Wave 1 `#37` SDK `ReceiptStatusError` revert decoding, `hashScanTxUrl`, and USD8 dust floor clamp), **`43 / 43` Foundry tests** (`42` unit/fuzz × 1,000 runs + `1` stateful invariant suite × 8,192 calls in `contracts/test/`), `10 / 10` single-line mutants caught (`VERIFICATION.md`), `0` gitleaks leaks, and turnkey scripts (`scripts/register-erc8004.ts`, `scripts/register-hcs14.ts`, `scripts/verify-guard-hashscan.ts` on Sourcify APIv2, `scripts/buy-external-x402.ts`, `scripts/buy-assay-snapshot.ts`, `scripts/update-ens-status.ts`) verified via `test/scripts.saturday.test.ts` + `--dry-run`.
  - Live mainnet `AssayGuard.sol` (`0.0.10978610` / `0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d`) deployed, Sourcify APIv2 `exact_match` (`matchId: 60985160`), `associateTokens()` (`0x2e13109c...`), funded (`400 WHBAR` + `18 USDC`), and **LIVE allowed swap `0xe66e9ed8...`** (`29.72560295 WHBAR -> 1.500394 USDC` + HCS `decision` `#64`), plus Hedera testnet demo live on HashScan (`0.0.11747803` allowed swap [`0xe0533314...`](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c) + [`GapTooWide(295)` revert `0xf65939ff...`](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5)) and ERC-8004 Agent `#350` minted ([`0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)).
  - Polished strict-OKLCH Live Instrument UI (`/`, `src/web/page.ts`, `src/web/client-script.ts`) & interactive `/agents` Explorer (`src/web/agents-page.ts`, `src/web/styles.ts`) featuring Apple/Linear de-boxed surfaces, frosted sticky header, zero-dependency NumberFlow rolling digits, live `$0.01 USDC` / `$0.02 USDC surge` x402 fee badge, 3-gate decision strip, Calibration Inspector, clickable SVG topology (`GapTooWide Revert` scenario + Inspector), Guard `20%–80%` float bar, live `POST /mcp` JSON-RPC 2.0 playground (`Decoded result` / `Raw JSON-RPC`), `17` passing UI/invariant assertions (`test/web.page.test.ts`, `docs/design/UI_DESIGN_PLAN.md`).
- **Gaps:** None for core execution (`/agents`, `/v1/ens/resolve?name=assayhbar.eth`, mainnet swap `0xe66e9ed8...`, and live Blocky402 `$0.01` `rev` `#65` are all verified live on `https://assay.assayhbar.com`).
- **Quick Wins:** Tag `TEST_BUYER_ACCOUNT_ID=0.0.10979571` in `.env` for accounting honesty alongside external Discord settlement.

### 4. Integration — 4/5 (`4.20 / 5.25`, 15% weight)

- **Evidence:**
  - **Hedera Consensus Service:** Live mainnet topic `0.0.10976874` (`admin_key: null`, `submit_key` = Trader `0.0.10976821`) fed by crash-safe SQLite outbox (`src/hcs/outbox.ts`, `src/db/store.ts`) using `@hiero-ledger/sdk` `2.90.1`.
  - **Hedera Token Service (`0x167`):** Live `AssayGuard.associateTokens()` (`0.0.10978610`, tx `0x2e13109c...`) handles `HTS_SUCCESS (22)` and `HTS_ALREADY_ASSOCIATED (194)` for WHBAR (`0.0.1456986`) and USDC (`0.0.456858`).
  - **Ecosystem Partners:** SaucerSwap V2 CREATE2 pool `0.0.3964804` (`0xC5B707348dA504E9Be1bD4E21525459830e7B11d`) & router `0.0.3949434`, Chainlink proxies + aggregator bounds (`minAnswer`/`maxAnswer`), Supra Push Oracle V2 (`0xD02cc7a...`), Blocky402 (`@x402/*` `2.33.0`), Hedera Agent Kit v4 (`@hashgraph/hedera-agent-kit` `4.2.0`).
  - **Hedera Mirror Node REST:** Historical block-pinned `/api/v1/contracts/call` replay (`src/snapshot/mirror-client.ts`), pre-broadcast trade dry-run (`src/guard/client.ts`), and cached `/v1/onchain` entity/token/execution/HCS aggregator (`src/onchain/overview.ts`).
  - **Identity & Agent Interop:** ERC-8004 `#350` live on Hedera testnet (`0x8004A818...4BD9e`), Sepolia ENSv2 (`src/ens/resolver.ts`, `src/ens/status-writer.ts`, `scripts/ens-setup-commands.ts`, `scripts/update-ens-status.ts`), HOL HCS-14 (`scripts/register-hcs14.ts`), stateless MCP v1 (`src/mcp/server.ts`: 5 tools, 3 `assay://` resources, 2 prompts), 5-tool WebMCP (`document.modelContext`), `GET /llms.txt`, and A2A agent card (`src/server.ts`).
- **Gaps:** Sepolia ENSv2 `assayhbar.eth` subtree & EAC are now LIVE on-chain; HOL HCS-14 live submit returned HTTP `401` (`HOL_API_KEY` needed), and VPS `.env` needs `ENS_NAME=assayhbar.eth` + `SEPOLIA_RPC_URL=https://sepolia.gateway.tenderly.co`.
- **Quick Wins:** Set `ENS_NAME=assayhbar.eth` on VPS and register HCS-14 with `HOL_API_KEY` (**4/5 -> 5/5**, `+1.05` weighted points).

### 5. Validation — 1/5 (`1.05 / 5.25`, 15% weight)

- **Evidence:** Self-service onboarding primitives (`GET /v1/preview/HBAR`, `scripts/buy-assay-snapshot.ts` 5-line snippet, `Integrate Assay` UI panel, `scripts/buy-external-x402.ts`, `src/plugin/`) are live, and a **live mainnet `$0.01 USDC` Blocky402 settlement + HCS `rev` `#65`** ([`0.0.10571514-1796569498-490254616`](https://hashscan.io/mainnet/transaction/0.0.10571514-1796569498-490254616) from separate buyer `0.0.10979571`, replayed at `/r/assay-000612` `gapDeltaBps: 0`) succeeded against `https://assay.assayhbar.com`.
- **Gaps:** While live end-to-end Blocky402 revenue is proved on-chain, `0.0.10979571` is our own separate verification wallet (`TEST_BUYER_ACCOUNT_ID`); no unrelated third-party external counterparty payment, external bought input (`cost`), or third-party feedback session is recorded yet.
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
  - High-trust technical presentation: upgraded `README.md` (Mermaid, Security Note, License, Unified Permissions table, Prior Art, Agent Kit v4 quickstart), `VERIFICATION.md`, `docs/SUBMISSION_FORM.md`, `docs/ai-log.md` + `docs/prompts/`, and timed 3:00 `docs/DEMO_SCRIPT.md`.
- **Gaps:** The 3:00 human-voiced screen-capture video is not yet recorded, and `README.md` currently displays `[PENDING SATURDAY / SUNDAY — update before Sun 16:00 submit]` placeholders for remaining live HashScan/ENS/video URLs.
- **Quick Wins:** Record the 3:00 video strictly following `docs/DEMO_SCRIPT.md` and replace every `[PENDING SATURDAY / SUNDAY — update before Sun 16:00 submit]` placeholder in `README.md` before Sun 16:00 Warsaw (`4/5 -> 5/5`, `+0.70` weighted points).

---

## Hedera Integration Depth Analysis

- **Services Detected (4 Core Hedera Services + Hiero SDK):**
  - **Hedera Consensus Service (HCS):** Live mainnet immutable topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) (`TopicMessageSubmitTransaction` via `@hiero-ledger/sdk` `2.90.1` in `src/hcs/outbox.ts`), storing atomic `rev`, `cost`, `decision`, and `beat` entries (`<= 1,024` bytes) from a strict-FIFO SQLite outbox.
  - **Hedera Token Service (HTS `0x167`):** `AssayGuard.associateTokens()` on mainnet [`0.0.10978610`](https://hashscan.io/mainnet/contract/0.0.10978610) (`0x2e13109c...`) plus token transfers/settlements for WHBAR (`0.0.1456986`) and USDC (`0.0.456858`); Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) provisioned with `max_automatic_token_associations: -1`.
  - **Hedera Smart Contract Service (HSCS, `prague` EVM):** `AssayGuard.sol` + `TickMathMinimal.sol` (`solc 0.8.30`, `evm_version = "prague"`) live on Hedera mainnet (`0.0.10978610`, Sourcify `exact_match`) and Hedera testnet (`0.0.11747803` with `GapTooWide(295)` revert proof), invoked via `ContractExecuteTransaction` + `ReceiptStatusError` record decoding (`src/guard/client.ts`).
  - **Hedera Mirror Node REST:** Historical `blockNumber` `/api/v1/contracts/call` state replay (`src/snapshot/mirror-client.ts`), mandatory pre-swap simulation (`src/guard/client.ts`), and `/v1/onchain` entity/token/execution/HCS aggregation (`src/onchain/overview.ts`).
- **Ecosystem Integrations:** SaucerSwap V2 CREATE2 pool `0.0.3964804` (`0xC5B707348dA504E9Be1bD4E21525459830e7B11d`) & SwapRouter `0.0.3949434`, Chainlink `HBAR/USD` + `USDC/USD` + `USDT/USD`, Supra Push Oracle V2 (`0xD02cc7a...`, pair `75`), Blocky402 (`@x402/*` `2.33.0`), Hedera Agent Kit v4 (`@hashgraph/hedera-agent-kit` `^4.2.0` `AssayPriceIntegrityPolicy`, `AssayAuditHook`, `AssayCheckTool`), ERC-8004 `#350`, HOL HCS-14, and Sepolia ENSv2 discovery (`UniversalResolver`).
- **Creative / Non-Obvious Usage:** Couples pay-per-call x402 pricing on Hedera mainnet (`$0.01`/`$0.02` dynamic stress pricing) directly to block-pinned Mirror Node replay and an on-chain SaucerSwap execution guard (`AssayGuard.sol`), eliminating throttled `QuoterV2` calls via direct `slot0` + `observe([1800, 0])` TWAP reads on the CREATE2 pool address and surfacing live decoded contract/HCS telemetry on `/agents`.
- **Recommendation:** Wire `ENS_NAME=assayhbar.eth` on VPS, register HOL HCS-14 UAID (`HOL_API_KEY`), execute `>= 1` allowed mainnet swap on `0.0.10978610`, and secure external mainnet x402 buyers to lift Integration (4->5), Execution (4->5), and Validation (1->4).

---

## Top 5 Ranked Improvements (By Weighted Grade Impact)

| Rank | Action Item | Criteria Impacted | Est. Score Delta | Effort |
| --- | --- | --- | --- | --- |
| **1** | **Secure >= 1 external counterparty mainnet x402 payment + buy 1 external team's x402 input + log feedback** (via `scripts/buy-assay-snapshot.ts` outreach & `scripts/buy-external-x402.ts`) | **Validation (15%)**, Success (20%), Most Profitable gate | **`+3.15` to `+4.55` pts** (`+9.0%–13.0%`) | Moderate (outreach + 1 CLI call) |
| **2** | **Redeploy VPS (`GUARD_ADDRESS=0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d`) and execute >= 1 allowed mainnet swap on `0.0.10978610`** *(mainnet deploy, Sourcify `exact_match`, float funding, & testnet `GapTooWide` already LIVE!)* | **Execution (20%)**, **Success (20%)**, Smartest DeFi gate | **`+2.80` pts** (`+8.0%`) | Quick (~5 min swap + redeploy) |
| **3** | **Wire `ENS_NAME=assayhbar.eth` on VPS and register HCS-14 (`register-hcs14.ts` with `HOL_API_KEY`)** *(ERC-8004 `#350` & Sepolia ENSv2 `assayhbar.eth` already LIVE!)* | **Integration (15%)**, **Success (20%)**, ENS ENSv2 gate | **`+1.05` pts** | Quick (~5 min `.env` + key) |
| **4** | **Record the 3:00 real-speed, human-voiced screen-capture demo video (`docs/DEMO_SCRIPT.md`) & 6 screenshots (`docs/SUBMISSION_FORM.md`)** | **Pitch (10%)**, ETHGlobal mandatory requirement | **`+0.70` pts** (`+2.0%`) | Moderate (~30 min capture + check) |
| **5** | **Populate all remaining `[PENDING SATURDAY / SUNDAY]` links in `README.md` and copy-paste `docs/SUBMISSION_FORM.md` before Sun 16:00 Warsaw** | **Execution (20%)**, **Pitch (10%)** | Eliminates stale placeholders & completes submission | Quick (~10 min) |

---

## Per-Track Compliance Checklists

### 1. Hedera Most Profitable ($7k)

- [x] **Agent account earns & spends on Hedera:** Trader [`0.0.10976821`](https://hashscan.io/mainnet/account/0.0.10976821) wired as x402 `payTo` (`$0.01`/`$0.02 USDC` dynamic pricing) and `buyExternalX402Input` buyer (`$0.05` cap).
- [x] **Public HCS revenue & cost ledger:** Live mainnet HCS topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874) anchored via atomic `finalizePaymentAndEnqueueRev` (`src/db/store.ts`, `src/x402/payment.ts`) and surfaced at `GET /v1/ledger`.
- [x] **External developer integration kit:** Hedera Agent Kit v4 `AssayPriceIntegrityPolicy` + `AssayAuditHook` + `AssayCheckTool` (`src/plugin/index.ts`) and 5-line x402 buyer CLI (`scripts/buy-assay-snapshot.ts`).
- [x] **ERC-8004 Identity NFT on Hedera testnet:** Agent `#350` registered ([HashScan `0x40ac9885...`](https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707)).
- [x] **Trader `0.0.10976821` funded:** **`51.22 HBAR + 1.00 USDC`** confirmed ([50 HBAR tx](https://hashscan.io/mainnet/transaction/0.0.995584-1796486541-565686353)).
- [x] **Self-verified live mainnet Blocky402 settlement (`$0.01 USDC` -> HCS `rev` `#65`):** [`0.0.10571514-1796569498-490254616`](https://hashscan.io/mainnet/transaction/0.0.10571514-1796569498-490254616) from separate buyer `0.0.10979571` -> `0.0.10976821`, HCS `#65` [`0.0.10976821-1796569509-519232023`](https://hashscan.io/mainnet/transaction/0.0.10976821-1796569509-519232023), replay `assay-000612` (`gapDeltaBps: 0`). *(Honesty: tag `0.0.10979571` in `TEST_BUYER_ACCOUNT_ID`.)*
- [ ] **[PENDING SUNDAY]** Receive **>= 1 real payment from an unrelated external counterparty** (different account from `TRADER_ACCOUNT_ID` and `TEST_BUYER_ACCOUNT_ID`).
- [ ] **[PENDING SUNDAY]** Purchase **>= 1 paid external input** via `scripts/buy-external-x402.ts` (anchors HCS `cost` entry).
- [ ] **[PENDING SUNDAY — needs `HOL_API_KEY`]** Register **HCS-14** agent ID via HOL Registry Broker (`scripts/register-hcs14.ts`; HTTP `401` without API key).

### 2. Hedera Smartest DeFi ($7k)

- [x] **Autonomous AI decision loop on live data:** AI SDK v7 `decideTrade` (`@ai-sdk/anthropic` + `@ai-sdk/openai`) + deterministic `clampDecision` + mandatory Mirror Node `/api/v1/contracts/call` dry-run (`src/agent/`, `src/guard/`).
- [x] **On-chain execution guard:** `contracts/src/AssayGuard.sol` (`solc 0.8.30`, `prague`) with `43/43` Foundry tests + `10/10` mutants caught (`VERIFICATION.md`).
- [x] **Interactive & public audit trail:** Test-a-trade simulator (`GET /v1/check-trade`), 50-cycle shadow decisions (`GET /v1/ledger`), and HCS `decision`/`beat` logs on topic `0.0.10976874`.
- [x] **README covers setup, architecture, economic model, and decision logic:** Verified in [`README.md`](../README.md) (including Unified Actor Permissions table, Security Note, & Hedera Agent Accounts Prior Art composability).
- [x] **Hedera testnet (`296`) `GapTooWide(295)` revert & allowed swap live on HashScan:** Guard [`0.0.11747803`](https://hashscan.io/testnet/contract/0.0.11747803), allowed swap [`0xe0533314...`](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c), and `GapTooWide(295)` revert [`0xf65939ff...`](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5).
- [x] **Hedera mainnet `AssayGuard.sol` deployed, Sourcify-verified & funded:** [`0.0.10978610`](https://hashscan.io/mainnet/contract/0.0.10978610) (`0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d`, [Sourcify `exact_match` `matchId: 60985160`](https://sourcify.dev/server/v2/contract/295/0x2cdebb9aa9ec1c00fc5a5a97d68653a1decc293d), `associateTokens()` [`0x2e13109c...`](https://hashscan.io/mainnet/transaction/0x2e13109c210f7c53cabee7da6901fed13e002113d64fa86797b299a9e86d81c8), funded `400 WHBAR` + `18 USDC`).
- [x] **Allowed mainnet swap live on HashScan & HCS `decision` `#64`:** [`0xe66e9ed8...`](https://hashscan.io/mainnet/transaction/0xe66e9ed8c7ce0fb5d3a84050a2bc5a22fd7169d39c227f4952a97b9f408614cd) (`29.72560295 WHBAR -> 1.500394 USDC` on `0.0.10978610`, block `103199922`, autonomous rebalance on `assay-000604`), HCS `decision` `#64` [`0.0.10976821-1796568650-305497804`](https://hashscan.io/mainnet/transaction/0.0.10976821-1796568650-305497804).

### 3. ENS ENSv2 ($5k)

- [x] **No hard-coded addresses in UI flow:** `src/web/client-script.ts` resolves via `/v1/ens/resolve` -> `resolveAssayEns` (`src/ens/resolver.ts`, `ENSV2_SEPOLIA.universalResolver = 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`), fetching `addr(60)`, `addr(0x80000127)`, `agent-context`, `agent-endpoint[web]`, `agent-endpoint[mcp]`, `payment-preference` (ENSIP-31), `hcs-topic`, `agent-status`, `agent-registration[...]` (ENSIP-25), and `referee.` + `trader.` fleet subnames.
- [x] **Delegated Enhanced Access Control (`agent-status` role):** `src/ens/status-writer.ts` + `scripts/ens-setup-commands.ts` encodes `grantSetterRoles(...)` for `PermissionedResolver` (`grantRoles()` explicitly avoided per ENSv2 spec).
- [x] **Live deployed web app URL:** [`https://assay.assayhbar.com`](https://assay.assayhbar.com) is live over HTTPS (ENS prize requires a live demo, never video alone).
- [x] **Sepolia ENSv2 root, subtree & delegated EAC live on-chain and verified via `UniversalResolver`:** **`assayhbar.eth`** ([reveal `0x0166b964...`](https://eth-sepolia.blockscout.com/tx/0x0166b964820c940035003d7622aa285718be4c39422c486d86b9e5782fe905fd), root resolver `0xDCD86b1B4cae8e5900705E2f425205135a5c0edb`, subregistry `0x718a7c29Eb4ea703a4F2Ae85551334F20069E390`), `referee.assayhbar.eth` ([`0x4a32fa34...`](https://eth-sepolia.blockscout.com/tx/0x4a32fa34d3c1d47e26bca94d219aed1c339057d7f6ca89f8ba20edfae9ed35aa) + EAC [`0xfebc20dd...`](https://eth-sepolia.blockscout.com/tx/0xfebc20dd488b1274ca0ddcc6eab08bd89f9b354ba850be80f2ad65b4b19d1bf3)), `trader.assayhbar.eth` ([`0x357ff103...`](https://eth-sepolia.blockscout.com/tx/0x357ff1032b5976fad08aa2ba05d281b9d68549a73742df8ce1f5672de0746ddb) + EAC [`0x0b6203bd...`](https://eth-sepolia.blockscout.com/tx/0x0b6203bdc16e46712b1bd88551a5bac66492eeeac578a8620b830336fe3d1009)), verified live via `resolveAssayEns('assayhbar.eth', ...)` (`resolved: true`, `errors: []`). Update VPS `.env` `ENS_NAME=assayhbar.eth` + `SEPOLIA_RPC_URL=https://sepolia.gateway.tenderly.co` so `https://assay.assayhbar.com` resolves live ENSv2 records on load.

### 4. ETHGlobal Classic Finalist

- [x] **Steady commit history after Thu Dec 3 18:00 kickoff:** Verified multi-commit progression (`git log --oneline`) with pre-hackathon specs preserved in `docs/planning/`.
- [x] **Full AI disclosure & sanitized prompt logs:** [`docs/ai-log.md`](./ai-log.md) + [`docs/prompts/`](./prompts/README.md) (`00` through `06-mcp-agents-explorer-and-final-audit.md`).
- [x] **Clean secret hygiene & verification gate:** `pnpm verify` (`tsc --noEmit`, `180/180` Vitest across `16` files, `43/43` Foundry across `2` suites, `0` gitleaks), plus ready-to-paste [`docs/SUBMISSION_FORM.md`](./SUBMISSION_FORM.md) (`Hedera, ENS`; third partner pick & `FEEDBACK.md` dropped).
- [ ] **[PENDING SATURDAY / SUNDAY]** Update remaining `[PENDING SATURDAY / SUNDAY]` links in `README.md` and submit **2–4 minute video** (`>= 720p`, strictly **1x real speed**, **own human voice**, zero keys/IPs) per [`docs/DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) before **Sun Dec 6 16:00 Warsaw** (hard cutoff 18:00).
