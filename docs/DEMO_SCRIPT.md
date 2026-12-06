# Assay — 3:00 ETHGlobal Demo Script & Recording Checklist

> **Target Runtime:** Exactly **3:00 (180 seconds)** at **1x real speed**
> **Spoken Word Count:** 391 whitespace words (**~130 wpm**; ~145+ spoken syllables/min including `0.0.x` IDs — comfortable human pace with click pauses)
> **Style:** Live screen capture, own human voice, crisp 1080p browser/terminal layout

---

## Pre-Recording Tab & Terminal Layout

Open a clean Chrome/desktop profile with **only** the following tabs and one clean terminal window (font size `16pt`, zero `.env` files open, zero VPS SSH sessions visible):

1. **Tab 1 — Live Assay Instrument:** `https://assay.assayhbar.com` (Daylight or Dark theme at start; `#ens-input` pre-populated with live Sepolia ENSv2 root name **`assayhbar.eth`**).
2. **Tab 2 — Agents, MCP & On-Chain Explorer:** `https://assay.assayhbar.com/agents` (interactive SVG topology, `AssayGuard` float band meter, decoded Mirror Node execution & HCS tables, live `POST /mcp` JSON-RPC 2.0 playground, and client config snippets).
3. **Tab 3 — Pinned Shareable Replay:** `https://assay.assayhbar.com/r/<snapshot-id>` (preloaded in background or navigated via `Copy replay link` / `/r/...` click).
4. **Tab 4 — Mainnet HCS Ledger (HashScan):** `https://hashscan.io/mainnet/topic/0.0.10976874` (showing live `rev`, `decision`, and `beat` entries).
5. **Tab 5 — Mainnet Guard & Allowed Swap (HashScan):** Verified `AssayGuard.sol` contract `0.0.10978610` (`https://hashscan.io/mainnet/contract/0.0.10978610`, EVM `0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d`, Sourcify `exact_match`) + live mainnet allowed `TradeExecuted` swap transaction `0xe66e9ed8...` (`https://hashscan.io/mainnet/transaction/0xe66e9ed8c7ce0fb5d3a84050a2bc5a22fd7169d39c227f4952a97b9f408614cd`, sold `29.72560295 WHBAR` -> `1.500394 USDC`).
6. **Tab 6 — Testnet `GapTooWide` Revert (HashScan):** Live Hedera testnet Guard `0.0.11747803` (`https://hashscan.io/testnet/contract/0.0.11747803`) revert transaction `0xf65939ff...` (`GapTooWide(295)` — `https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5`).
7. **Terminal Window (clean split/overlay):** Positioned with two clean non-secret commands ready:
   - `./node_modules/.bin/tsx scripts/buy-assay-snapshot.ts` (or pre-run live output + HTTP `402` header inspect)
   - `./node_modules/.bin/vitest run test/plugin.policy.test.ts test/plugin.tool.test.ts test/plugin.hook.test.ts` (or clean Agent Kit v4 demo output showing `AssayPriceIntegrityPolicy` blocking an unsafe swap with `AssayAuditHook` telemetry)

---

## Timed Shot List & Spoken Script (0:00 – 3:00)

### 0:00 – 0:18 · Hook & Thesis (18s · 52 words)

- **Visual Action:**
  - `0:00` Start on **Tab 1 (`https://assay.assayhbar.com`)** showing the top **Calibration Bench** hero (`OK` verdict seal, live prices, Vernier divergence ruler).
  - `0:07` Slowly sweep cursor across the three price source rows (`Chainlink HBAR/USDC`, `SaucerSwap 30m TWAP`, `Supra HBAR/USDT`).
- **Spoken Script:**
  > "Autonomous DeFi agents break when an oracle turns stale, hits a price cap, or drifts from real DEX liquidity. Chainlink for Agents gives an agent Chainlink's price; Assay tells it whether to trust that price right now. Assay is a price referee on Hedera — a public distributed ledger using hashgraph consensus."

---

### 0:18 – 0:48 · ENSv2 Identity, Divergence Gauge & 1-Click Mirror Node Replay (30s · 60 words)

- **Visual Action:**
  - `0:18` Point to **ENS identity and fleet trace** (`referee.*` and `trader.*` subnames, ENSIP-25/31 records) resolved live via `Resolve name`.
  - `0:24` Click `120 bps Warn` and `180 bps Revert` in **Calibration inspector** (`#x402-price-pill` flips from `$0.01 USDC` to `$0.02 USDC surge`; the 3-gate strip `Oracle Fresh` / `Bounds Clear` / `Guard <= 150 bps` flips to `REVERT GapTooWide`), then click `Live reading`.
  - `0:34` Click **Replay at block** (`#replay-btn`), watch the 4-step cascade finish, and open `/r/<id>` (**Tab 3**, **Pinned snapshot replay** banner).
- **Spoken Script:**
  > "Starting from Sepolia ENSv2 alone, Assay resolves our referee signer, trader account, and HCS topic with zero hard-coded addresses. The gauge compares Chainlink, SaucerSwap thirty-minute TWAP, and Supra live. In Calibration inspector, previewing warn and revert flips x402 to two-cent surge and flags GapTooWide; returning live and clicking Replay at block verifies EIP-712, Mirror Node history, and our `/r/` link."

---

### 0:48 – 1:13 · Live x402 Paid Verdict & HCS Ledger (25s · 48 words)

- **Visual Action:**
  - `0:48` Bring **Terminal Window** to focus showing HTTP `402 Payment Required` (`0.01 USDC` to `0.0.10976821`), then run the 5-line x402 buyer script receiving a fresh `200 OK` signed snapshot.
  - `1:03` Switch to **Tab 4 (HashScan HCS Topic `0.0.10976874`)** showing the anchored `rev` message.
- **Spoken Script:**
  > "Outside agents pay per fresh verdict over x402. Calling `GET /v1/integrity/HBAR` returns HTTP four-zero-two requesting zero-point-zero-one USDC on Hedera mainnet to Trader zero-zero-one-zero-nine-seven-six-eight-two-one via Blocky402. Our five-line buyer snippet settles one cent for a fresh signed snapshot and anchors the revenue receipt on HashScan under HCS topic zero-zero-one-zero-nine-seven-six-eight-seven-four."

---

### 1:13 – 1:43 · Test-a-Trade Simulator & HashScan `AssayGuard.sol` Proof (30s · 59 words)

- **Visual Action:**
  - `1:13` Return to **Tab 1**, scroll to **Test-a-trade guard simulator**. Click `$10 cap` (`ALLOW` shield + `Spot expected`, `minOutQuote`, `Oracle -1.3%`, `Effective max`), then `$25 over-cap` (`REVERT` `SizeLimit`).
  - `1:29` Switch to **Tab 5 (HashScan Verified `AssayGuard.sol` `0.0.10978610` [`exact_match`] + Allowed Mainnet Swap tx `0xe66e9ed8...`)**, pause 3s on `TradeExecuted`.
  - `1:36` Switch to **Tab 6 (HashScan Hedera testnet Guard `0.0.11747803` `GapTooWide(295)` Revert tx `0xf65939ff...`)**.
- **Spoken Script:**
  > "Test-a-trade simulates AssayGuard against live pool prices. Selling ten dollars clears ALLOW using the max of spot quote and Chainlink minus one-thirty bps; twenty-five dollars triggers SizeLimit REVERT. On-chain, AssayGuard re-reads Chainlink bounds and thirty-minute TWAP at swap time — proven on HashScan by verified mainnet contract zero-zero-one-zero-nine-seven-eight-six-one-zero, an allowed swap, and on Hedera testnet, a live GapTooWide revert."

---

### 1:43 – 2:05 · Live `/agents` Topology Explorer & Interactive MCP Playground (22s · 60 words)

- **Visual Action:**
  - `1:43` Switch to **Tab 2 (`https://assay.assayhbar.com/agents`)** showing live Mirror Node topology (`Resolved assayhbar.eth`), `370.27 WHBAR / 19.50 USDC` float band bar (`48.9% WHBAR` inside `20%–80%`), decoded `execute(sell WHBAR)` / `GapTooWide(295)` executions, and HCS feed tables.
  - `1:49` Click `GapTooWide Revert` in `#topo-scenario-seg` -> red fail-closed guard highlight + callout (`GapTooWide fail-closed`, `150 bps` / testnet `0.0.11747803`), pointing briefly to the decoded execution and HCS tables below.
  - `1:56` Scroll to **Interactive MCP JSON-RPC 2.0 playground**, select `get_integrity`, and click **Run JSON-RPC** -> inspect the live HTTP `200` output in **Decoded result** mode (`POST /mcp`).
- **Spoken Script:**
  > "On `/agents`, we inspect live Mirror Node topology, our WHBAR-USDC float band, decoded `AssayGuard` `execute(sell WHBAR)` calls, `GapTooWide` reverts, and live HCS tables. Clicking `GapTooWide Revert` highlights the fail-closed contract guard path. Below, the stateless MCP playground executes live `POST /mcp` JSON-RPC calls — calling `get_integrity` returns the decoded verdict across five read-only tools, three resources, and two guided prompts."

---

### 2:05 – 2:30 · Hedera Agent Kit v4 Policy Plugin & Public Clearinghouse Books (25s · 48 words)

- **Visual Action:**
  - `2:05` Return to **Tab 1**, focus **Integrate Assay (`Agent Kit v4 Policy` tab)** showing `AssayPriceIntegrityPolicy` + `AssayAuditHook` + `AssayCheckTool` (or briefly flash terminal policy block output).
  - `2:18` Scroll to **Public clearinghouse books and shadow decisions** (`Revenue`, `Costs`, `Net`, `Runway`, `All cycles` vs `Trades only`).
- **Spoken Script:**
  > "Any Hedera Agent Kit version-four agent adopts Assay directly: `AssayPriceIntegrityPolicy` blocks SaucerSwap swaps on warn, halt, or bad signatures, `AssayAuditHook` logs non-blocking telemetry, and `AssayCheckTool` queries pre-trade verdicts. Back on the live instrument, clearinghouse books show live revenue, costs, runway, and fifty shadow decisions — including every hold."

---

### 2:30 – 2:50 · Key Isolation & Property Verification (20s · 43 words)

- **Visual Action:**
  - `2:30` Show the Mermaid architecture & **Unified Actor Permissions** table in **GitHub `README.md`** (or `VERIFICATION.md` summary table) highlighting `Owner` off-server vs `Trader` vs `Referee`, `43` Foundry tests (`10 / 10` mutants caught), and `180` Vitest tests (`16` files).
- **Spoken Script:**
  > "Key isolation keeps the Owner wallet off the server while bounding Trader to twenty-four-hour rolling caps and a fixed path. In `VERIFICATION.md`, AssayGuard passes forty-three Foundry unit, fuzz, and invariant tests and catches ten of ten single-line mutations, alongside one-hundred-eighty passing Vitest tests."

---

### 2:50 – 3:00 · Closing URL & ENSv2 Name (10s · 21 words)

- **Visual Action:**
  - `2:50` Return to **Tab 1 (`https://assay.assayhbar.com`)** hero header, optionally toggle **Dark mode** smoothly with View Transitions (`#theme-toggle`) on the final beat so the brand hallmark + ENSv2 name fill the frame cleanly.
- **Spoken Script:**
  > "Today Assay clears its own trades. Tomorrow it clears every agent's. Inspect it live from our ENSv2 name or at `https://assay.assayhbar.com`."

---

## ETHGlobal Video Compliance Checklist

Verify **every box** before exporting and uploading:

- [ ] **Length:** Total runtime strictly between **2:00 and 4:00** (target **2:55–3:00**).
- [ ] **Speed:** **100% 1x real speed** from start to finish — **NO** 1.5x/2x sped-up segments, time-lapses, or rapid jump-cut montages.
- [ ] **Voice:** **100% real human voice** (clear microphone, low room echo) — **NO** AI voiceover, TTS, or synthetic narration.
- [ ] **Capture Method:** Direct desktop/window screen capture (OBS, QuickTime, or Loom) at **1080p** (minimum 720p) — **NO** phone camera filming a monitor.
- [ ] **Readability:** Browser zoom set to **110%–125%** and terminal font **`>= 16pt`** so `0.0.10976874`, `ALLOW`, `GapTooWide`, `/agents`, and HashScan rows are effortlessly legible on a compressed stream.
- [ ] **Zero Secret Leaks:** Double-check screen edges, browser bookmarks bar, notifications, terminal scrollback, and code editor tabs — **ZERO** private keys, seed phrases, `.env` / `.env.testnet` files, Anthropic/RPC keys, or personal home/VPS SSH IPs visible anywhere.
- [ ] **Live Link Rule:** Confirm `https://assay.assayhbar.com`, `https://assay.assayhbar.com/agents`, and the Sepolia ENSv2 name remain live and responsive throughout Sunday async judging and Monday live judging (ENS prize requires a working live URL, never video alone).

---

## Pre-Recording Backup Plan

If a live public endpoint (Hedera Mirror Node, Sepolia RPC, Blocky402, or HashScan UI) stalls during recording:

1. **Modular Scene Takes:** Record each of the 8 timestamp blocks cleanly in OBS/QuickTime with 2-second silent handles before and after. If one scene hits a transient RPC stall, re-record only that 18–30s segment at 1x real speed without fake speeding.
2. **Pre-Loaded Proof Tabs:** Load HashScan Tabs 4, 5, and 6, `/agents` Tab 2, and `/r/<snapshot-id>` Tab 3 **before** pressing record so Mirror Node and explorer pages render instantaneously without waiting mid-sentence.
3. **Pre-Validated Dry-Run Fallback:** Keep one clean local `vitest run test/plugin.policy.test.ts` + `tsx scripts/buy-assay-snapshot.ts --dry-run` output ready in a secondary terminal pane if a live facilitator call experiences a 10s latency spike (while still showing the already-settled live mainnet `rev` tx on HashScan `0.0.10976874`).
4. **WebMCP Bonus Cut (Optional):** If recording inside Chrome with `chrome://flags/#enable-webmcp-testing`, notice the bottom pill on `/` and `/agents` reads `WebMCP active (5 read-only tools registered)`; otherwise stick strictly to the core `/` + `/agents` + Agent Kit v4 flow above so the 3:00 timing stays rock-solid.
