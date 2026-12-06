# Assay — ETHGlobal Agentic Markets Submission Form Kit

> **Target Submit Window:** **Sun Dec 6, 2026 16:00 Warsaw** (confirmed hard cutoff **18:00 Warsaw**)  
> Before submitting, refresh the public ledger. If an independent buyer settles or Assay buys an external input, replace the dated x402 figures below with the amounts and both HashScan receipts. Add the human-narrated demo video to the event form.
>
> Buyer handoff for another Hedera team with Node 24.2+ and native mainnet USDC: run `npx --yes 'github:cleanerzkp/assay#buyer-cli'` and share the public `Settled:` HashScan link. Append `--check` for a free quote.

---

## Core Form Fields

- **Project name:** `Assay`
- **Category:** `DeFi`
- **Emoji:** `⚖️`
- **Demo link:** `https://assay.assayhbar.com`
- **Short description (`96 / 100` chars):**
  ```text
  Price referee for AI agents: signed, replayable verdicts on whether a price is safe to trade now
  ```
- **GitHub:** `https://github.com/cleanerzkp/assay`
- **Prizes:** `Hedera, ENS`
  > **Scope Decision:** Dropped the optional third partner pick (`ParticleCS` / `Tachi` / `Uniswap`) and any `FEEDBACK.md` requirement so submission stays focused on **Hedera (Most Profitable + Smartest DeFi)**, **ENS (ENSv2)**, and **ETHGlobal Classic Finalist**.

---

## Tech Stack (Copy-Paste)

```text
Node.js 24 LTS, TypeScript, Hono 4.13, Solidity 0.8.30 (Foundry prague EVM), @hiero-ledger/sdk 2.90.1, @x402/core / @x402/hono / @x402/hedera / @x402/fetch 2.33.0, @hashgraph/hedera-agent-kit ^4.2.0, Vercel AI SDK 7 (@ai-sdk/anthropic + @ai-sdk/openai + zod 4), viem 2.58, better-sqlite3 13.2, @modelcontextprotocol/sdk 1.32.2, WebMCP, Ethereum Sepolia ENSv2, Hedera Consensus Service (HCS), Hedera Token Service (0x167), SaucerSwap V2, Chainlink, Supra Push Oracle V2, Docker Compose, Caddy
```

---

## Description (Copy-Paste)

```markdown
**Assay** is a price referee for AI agents on Hedera — a public, proof-of-stake distributed ledger using hashgraph consensus.

> "Chainlink for Agents gives agents Chainlink's price; Assay tells them whether to trust it right now."

Autonomous DeFi agents fail when an oracle turns stale, pins at an aggregator circuit-breaker cap, gets upgraded by a proxy multisig, or lags live DEX execution liquidity. Assay solves this with two tightly coupled layers:

1. **Paid, Block-Replayable Price-Integrity Verdicts over x402 (`GET /v1/integrity/HBAR`):**
   External agents pay **$0.01 USDC** (`$0.02 USDC` surge during `warn`/`halt`) on Hedera mainnet via x402 (`0.0.456858` settled to Trader `0.0.10976821`) for an EIP-712 signed verdict comparing Chainlink `HBAR/USD ÷ USDC/USD`, SaucerSwap V2 30-minute TWAP (`0.0.3964804`), and Supra Push Oracle V2 (`pair 75`). Anyone can verify the signature and replay the exact on-chain reads at `pool.block` through Hedera Mirror Node (`GET /v1/preview/HBAR`, `/v1/verify/:id`, and shareable `/r/:id` pages).

2. **On-Chain Execution Guard (`AssayGuard.sol`) + Autonomous Treasury Loop:**
   Assay trades its own HBAR/USDC float through **`AssayGuard.sol`** (`0.0.10978610` on Hedera mainnet, Sourcify `exact_match`), which independently re-reads both Chainlink feeds (25h freshness + aggregator `minAnswer`/`maxAnswer` caps) and SaucerSwap's 30m TWAP at swap execution time, reverts when divergence exceeds `150 bps` (`GapTooWide`), locks swap paths to constructor immutables, caps per-trade (`$10`) and rolling 24-hour (`$30`) USD volume, and enforces `max(minOutQuote, oracleFloor)`. Every `rev`, `cost`, `decision`, and hourly `beat` anchors to immutable HCS topic `0.0.10976874`.

3. **Zero-Hardcode ENSv2 Discovery, `/agents` Explorer, Expanded MCP & Hedera Agent Kit v4 Plugin:**
   The live instrument resolves its Referee signer, Trader account, endpoints, ENSIP-25/31 metadata, and delegated `agent-status` fleet subnames starting from a Sepolia ENSv2 name alone. An interactive `/agents` explorer (`GET /v1/onchain`, `GET /llms.txt`) renders live Mirror Node topology (`GapTooWide Revert` scenario, `AssayGuard` float band, decoded contract calls & HCS messages) plus a live `POST /mcp` playground exposing `5` read-only tools, `3` `assay://` resources, and `2` prompts (mirrored via `5` WebMCP tools). Any Hedera Agent Kit v4 agent can enforce Assay pre-swap via `AssayPriceIntegrityPolicy`, `AssayAuditHook`, and `AssayCheckTool`.

### Live Proofs & Metrics
- **Live Instrument & ENSv2 Demo:** `https://assay.assayhbar.com` (ENSv2 root: **`assayhbar.eth`**, subtree `referee.assayhbar.eth` + `trader.assayhbar.eth`, reveal tx `0x0166b964820c940035003d7622aa285718be4c39422c486d86b9e5782fe905fd`, `grantSetterRoles` EAC live)
- **Mainnet `AssayGuard.sol` (`exact_match`):** `0.0.10978610` / `0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d` (funded `400 WHBAR + 18 USDC`; now `370.27 WHBAR + 19.50 USDC` after live swap)
- **Mainnet Trader (`0.0.10976821`) & HCS Ledger (`0.0.10976874`):** `https://hashscan.io/mainnet/topic/0.0.10976874`
- **Autonomous mainnet swap.** For decision #219, AssayGuard sold 29.72560295 WHBAR for 1.500394 USDC. HashScan shows the `TradeExecuted` event in block 103199922. [Swap receipt](https://hashscan.io/mainnet/transaction/0xe66e9ed8c7ce0fb5d3a84050a2bc5a22fd7169d39c227f4952a97b9f408614cd)
- **HCS decision receipt.** Message #64 on topic 0.0.10976874 links decision #219 and snapshot `assay-000604` to that swap hash. [Publication on HashScan](https://hashscan.io/mainnet/transaction/0.0.10976821-1796568650-305497804) · [Message #64 on the mirror node](https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10976874/messages/64)
- **Testnet guardrails.** AssayGuard executed an allowed trade and reverted a second at 295 bps of divergence against its 150 bps cap. [Allowed trade](https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c) · [Rejected trade](https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5)
- **Mainnet x402 smoke test.** On December 6 at 16:05 Warsaw, our owner-funded test wallet paid the Trader 0.01 native USDC and received signed snapshot `assay-000612`. HCS revenue message #65 records the payer, amount, settlement and snapshot. [Settlement](https://hashscan.io/mainnet/transaction/0.0.10571514-1796569498-490254616) · [HCS publication](https://hashscan.io/mainnet/transaction/0.0.10976821-1796569509-519232023) · [Message #65](https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10976874/messages/65) · [Verify the signed snapshot](https://assay.assayhbar.com/v1/verify/assay-000612?ensName=referee.assayhbar.eth)
- **Purchased market data.** At 16:35 Warsaw on December 6, Assay’s Trader paid Vouch 0.003 native USDC for an HBAR/USDC price check. Vouch returned 0.051755 USDC/HBAR. Assay compared it with its signed snapshot `assay-000620` (0.05150792 USDC/HBAR) and published the 48 bps difference in HCS cost message #70. [Payment](https://hashscan.io/mainnet/transaction/0.0.10571514-1796571343-946938377) · [HCS publication](https://hashscan.io/mainnet/transaction/0.0.10976821-1796571379-126592342) · [Message #70](https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10976874/messages/70) · [Verify Vouch’s receipt](https://usevouch.fly.dev/v1/receipt/b91cd20f-27a4-4417-b201-4d9086f18335/verify)
- **Independent customer evidence.** As of 16:36 Warsaw, our only sale was the 0.01 USDC owner-funded smoke test. We exclude it from independent customer revenue. [Live books](https://assay.assayhbar.com/v1/ledger)
- **Identity and replay.** ERC-8004 agent #350 is registered on Hedera testnet. Use the Sepolia name `referee.assayhbar.eth` to verify the signer for the mainnet swap's snapshot. [Signed snapshot](https://assay.assayhbar.com/v1/verify/assay-000604?ensName=referee.assayhbar.eth)
- **Verification:** `43 / 43` Foundry unit/fuzz/invariant tests (`10 / 10` single-line mutants caught) + `180 / 180` Vitest tests across `16` files (`0` gitleaks leaks) — tested with properties checked (`VERIFICATION.md`).
```

---

## How It's Made (Copy-Paste)

```markdown
- **Payment Engine & Replay Defense:** Built on `@x402/core`, `@x402/hono`, `@x402/hedera`, and `@x402/fetch` (`2.33.0`) pinned alongside `@hiero-ledger/sdk` (`2.90.1`) settling USDC (`0.0.456858`) over Blocky402 (`api.blocky402.com`) directly to Hedera mainnet Trader account `0.0.10976821`. Canonical `paymentId` hashes are derived from decoded raw Hedera transaction bytes, atomically reserved as `settling` in SQLite (`better-sqlite3` WAL) before facilitator settlement (zero cross-facilitator `/settle` failover), and committed in the same transaction as the HCS `rev` outbox row. Outgoing x402 purchases (`buyExternalX402Input`) enforce a `$0.05 USDC` spend cap, `AsyncLocalStorage` charge correlation, `redirect: 'error'`, and streaming byte caps.
- **3-Source Snapshot Engine & Block Replay:** Reads Chainlink `HBAR/USD` and `USDC/USD` proxies (`aggregator()` + `minAnswer()`/`maxAnswer()`), SaucerSwap V2 pool `0.0.3964804` using its on-chain CREATE2 EVM address `0xC5B707348dA504E9Be1bD4E21525459830e7B11d` (avoiding throttled `QuoterV2` and long-zero `0x...3C7f84` HSCS empty returns), and Supra Push Oracle V2 (`0xD02cc7a670047b6b012556A88e275c685d25e0c9`, pair `75`). Signs EIP-712 `SnapshotVerdict` payloads with `viem` and replays exact block state via Hedera Mirror Node `/api/v1/contracts/call`.
- **On-Chain Guard (`AssayGuard.sol`) & Verification:** Written in Solidity `0.8.30` compiled for Hedera Pectra (`evm_version = "prague"`, `optimizer_runs = 200`), deploying cleanly to Hedera mainnet at `0.0.10978610` (`0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d`) with **Sourcify APIv2 `exact_match` (`matchId: 60985160`)**. Enforces HTS `0x167` token associations, fixed constructor-immutable swap paths, negative-infinity TWAP tick flooring (`TickMathMinimal.sol`), `$0.50` `DustTrade()` minimum, `256`-entry bounded rolling 24h `VolumeEntry[]` history, and post-swap output balance-delta checks. Backed by `43` Foundry unit/fuzz/invariant tests and `10/10` single-line mutations caught (`VERIFICATION.md`).
- **Autonomous AI Loop & Hedera Agent Kit v4 Integration:** Uses Vercel AI SDK `ai` 7 with `@ai-sdk/anthropic` (Claude) and `@ai-sdk/openai` (Responses API) `Output.object` schemas behind a strict zero-tool boundary (bought external inputs are sanitized and fenced inside `<untrusted_external_data>`), deterministic code clamps (`20%–80%` HBAR band, `1800s` cooldown, `<7d`/`<2d` adaptive runway halts, USD8 dust floor), and mandatory Mirror Node dry-runs (`ReceiptStatusError` record decoding via `getRecordQuery`). Packaged for external builders as `AssayPriceIntegrityPolicy` (`AbstractPolicy`), `AssayAuditHook` (`AbstractHook`), and `AssayCheckTool` (`BaseQueryTool`) in `src/plugin/`.
- **ENSv2 Fleet, Stateless MCP, WebMCP & Live Explorer UI:** Resolves Sepolia ENSv2 (`assay.*`, `referee.*`, `trader.*`) via `UniversalResolver` with delegated `grantSetterRoles` updates (`scripts/ens-setup-commands.ts`, `scripts/update-ens-status.ts`). Exposes stateless Streamable HTTP MCP (`POST /mcp`, `@modelcontextprotocol/sdk` `1.32.2`, `Allow: POST` on `405`) with 5 bounded read-only tools (`get_integrity`, `check_trade`, `verify_snapshot`, `get_ledger`, `resolve_agent_identity`), 3 native `assay://` resources (`assay://integrity/hbar/preview`, `assay://ledger/summary`, `assay://onchain/topology`), and 2 sanitized guided prompts, plus `/llms.txt`, cached Hedera Mirror Node REST telemetry (`GET /v1/onchain` with entity-ID/pagination fallbacks and `Error(string)`/`AssayGuard` decoding), and 5 `document.modelContext` WebMCP tools. Pairs the strict-OKLCH Live Instrument (`/`, NumberFlow rolling digits, Calibration Inspector, `$0.01`/`$0.02` x402 badge, 3-gate strip, 4-step replay) with the interactive **`GET /agents`** SVG topology visualizer (`clipPath`, orthogonal routing, `GapTooWide Revert` scenario), WHBAR/USDC GPU `scaleX` float band meter, and live `POST /mcp` JSON-RPC playground (`Decoded result` / `Raw JSON-RPC`).
```

---

## 6-Screenshot Capture Checklist (1080p, Zero Secrets / Personal IPs)

Capture clean **16:9 PNG/WebP** screenshots at `110%` browser zoom with all `.env` / SSH windows hidden:

1. **Screenshot 1 — Hero Calibration Bench & Live Telemetry (`/`):** Shows Verdict Seal (`OK`), `#x402-price-pill` (`$0.01 USDC`), 3-gate strip (`Oracle Fresh`, `Bounds Clear`, `Guard <= 150 bps`), 3 live price rows (`Chainlink`, `SaucerSwap 30m TWAP`, `Supra`), and Vernier divergence ruler with Calibration Inspector.
2. **Screenshot 2 — Historical Mirror Node Block Replay & Shareable Link (`/r/<id>`):** Shows the 4-step verification cascade (`Passed`), signed vs Mirror Node replayed price parity table, and the top `Pinned snapshot replay` banner.
3. **Screenshot 3 — `/agents` On-Chain Topology (`GapTooWide Revert`) & Live `POST /mcp` Playground (`/agents`):** Shows the interactive SVG topology (`GapTooWide Revert` callout, `AssayGuard` `20%–80%` WHBAR/USDC float bar, Mirror Node decoded `execute()` / `GapTooWide(295)` & HCS tables) alongside the live `POST /mcp` JSON-RPC 2.0 playground (`Decoded result`).
4. **Screenshot 4 — Test-a-Trade Simulator (`ALLOW`), Clearinghouse Books & Fleet (`/`):** Shows `$10 cap` simulation (`ALLOW`, 4-bar Guard floor comparison), Revenue/Costs/Net/Runway books, live HCS links, ENS Fleet cards, and `#permissions-matrix`.
5. **Screenshot 5 — HashScan On-Chain Proof Collage / Tab:** Shows verified mainnet `AssayGuard` (`0.0.10978610`, Sourcify `exact_match`), HCS topic `0.0.10976874` messages, mainnet allowed swap tx (`0xe66e9ed8...`), and testnet `GapTooWide(295)` revert (`0.0.11747803` / `0xf65939ff...`).
6. **Screenshot 6 — Integrate Assay (`Agent Kit v4 Policy` Tab in Dark Mode):** Toggled to Dark Mode showing the standalone `AssayPriceIntegrityPolicy` + `AssayAuditHook` + `assayPlugin` copy-paste plate and crisp dark OKLCH contrast.
