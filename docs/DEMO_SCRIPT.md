# Assay — 3:00 ETHGlobal Demo Script & Recording Checklist

> **Target Runtime:** Exactly **3:00 (180 seconds)** at **1x real speed**
> **Spoken Word Count:** 393 whitespace words (**~131 wpm**; ~140+ spoken syllables/min including `0.0.x` IDs — comfortable human pace with click pauses)
> **Style:** Live screen capture, own human voice, crisp 1080p browser/terminal layout

---

## Pre-Recording Tab & Terminal Layout

Open a clean Chrome/desktop profile with **only** the following tabs and one clean terminal window (font size `16pt`, zero `.env` files open, zero VPS SSH sessions visible):

1. **Tab 1 — Live Assay Instrument:** `https://assay.assayhbar.com` (Daylight theme at start; `#ens-input` populated with live Sepolia ENSv2 root name `[PENDING SATURDAY]` or `assay.eth`).
2. **Tab 2 — Pinned Shareable Replay:** `https://assay.assayhbar.com/r/<snapshot-id>` (preloaded in background or navigated via `Copy replay link` / `/r/...` click).
3. **Tab 3 — Mainnet HCS Ledger (HashScan):** `https://hashscan.io/mainnet/topic/0.0.10976874` (showing live `rev`, `decision`, and `beat` entries).
4. **Tab 4 — Mainnet Guard & Allowed Swap (HashScan):** Verified `AssayGuard.sol` contract tab + mainnet allowed `TradeExecuted` transaction tab `[PENDING SATURDAY]`.
5. **Tab 5 — Testnet `GapTooWide` Revert (HashScan):** Hedera testnet revert transaction (`0x...` / `GapTooWide`) `[PENDING SATURDAY]`.
6. **Terminal Window (clean split/overlay):** Positioned with two clean non-secret commands ready:
   - `./node_modules/.bin/tsx scripts/buy-assay-snapshot.ts` (or pre-run live output + HTTP `402` header inspect)
   - `./node_modules/.bin/vitest run test/plugin.policy.test.ts test/plugin.tool.test.ts test/plugin.hook.test.ts` (or clean Agent Kit v4 demo output showing `AssayPriceIntegrityPolicy` blocking an unsafe swap with `AssayAuditHook` telemetry)

---

## Timed Shot List & Spoken Script (0:00 – 3:00)

### 0:00 – 0:20 · Hook & Thesis (20s · 53 words)

- **Visual Action:**
  - `0:00` Start on **Tab 1 (`https://assay.assayhbar.com`)** showing the top **Calibration Bench** hero (`OK` verdict seal, live prices, Vernier divergence ruler).
  - `0:08` Slowly sweep cursor across the three price source rows (`Chainlink HBAR/USDC`, `SaucerSwap 30m TWAP`, `Supra HBAR/USDT`).
- **Spoken Script:**
  > "Autonomous DeFi agents break when an oracle turns stale, hits a price cap, or drifts from real DEX liquidity. Chainlink for Agents gives an agent Chainlink's price; Assay tells it whether to trust that price right now. Assay is a price referee on Hedera — a public distributed ledger using hashgraph consensus."

---

### 0:20 – 0:55 · ENSv2 Identity, Divergence Gauge & 1-Click Mirror Node Replay (35s · 84 words)

- **Visual Action:**
  - `0:20` Scroll slightly or point to **ENS identity and fleet trace** (`referee.*` and `trader.*` subnames, ENSIP-25/31 records) resolved live via `Resolve name`.
  - `0:28` Click `120 bps Warn` and `180 bps Revert` in **Calibration inspector** (NumberFlow digits roll cleanly; needle and active zone shift; `Calibration preview` tag appears; `#x402-price-pill` flips from `$0.01 USDC` to `$0.02 USDC surge`; the 3-gate strip `Oracle Fresh` / `Bounds Clear` / `Guard <= 150 bps` flips to `REVERT GapTooWide`), then click `Live reading` to restore real state.
  - `0:38` Click **Replay at block** (`#replay-btn`) under **Cryptographic proof and block replay**; watch the 4-step verification stepper complete (`1. EIP-712 digest & signer` -> `2. Mirror Node block read` -> `3. Cross-rate & TWAP recompute` -> `4. Verdict match`).
  - `0:49` Click the shareable `/r/<id>` link (opening **Tab 2** with the **Pinned snapshot replay** banner at the top).
- **Spoken Script:**
  > "Starting from our Sepolia ENSv2 name alone, the live instrument resolves our referee signer, trader account, and HCS topic with zero hard-coded addresses. The gauge compares Chainlink HBAR over USDC, SaucerSwap's thirty-minute TWAP, and Supra live. In the calibration inspector, I preview warn and revert bands — watch the x402 pill flip to two-cent surge and the three-gate strip flag GapTooWide — then return to live reading and click Replay at block, checking EIP-712, Mirror Node history, and our shareable `/r/` proof link."

---

### 0:55 – 1:25 · Live x402 Paid Verdict & HCS Ledger (30s · 58 words)

- **Visual Action:**
  - `0:55` Bring **Terminal Window** to focus showing an unauthenticated probe returning HTTP `402 Payment Required` (`0.01 USDC` (`10000` raw) to `0.0.10976821`), followed by running the 5-line x402 buyer script receiving a fresh `200 OK` signed snapshot.
  - `1:12` Switch to **Tab 3 (HashScan HCS Topic `0.0.10976874`)** showing the anchored `rev` message with payer, USD amount, and snapshot digest.
- **Spoken Script:**
  > "Outside agents pay per fresh verdict over x402. Calling `GET /v1/integrity/HBAR` returns HTTP four-zero-two requesting zero-point-zero-one USDC on Hedera mainnet to our Trader account zero-zero-one-zero-nine-seven-six-eight-two-one via Blocky402. Using our five-line buyer snippet, the counterparty pays one cent, receives a fresh EIP-712 snapshot, and our SQLite outbox atomically anchors the revenue receipt on HashScan under HCS topic zero-zero-one-zero-nine-seven-six-eight-seven-four."

---

### 1:25 – 2:00 · Test-a-Trade Simulator & HashScan `AssayGuard.sol` Proof (35s · 78 words)

- **Visual Action:**
  - `1:25` Return to **Tab 1**, scroll to **Test-a-trade guard simulator**. Click preset chip `$10 cap` -> `ALLOW` shield appears with Guard floor comparison bars (`Spot expected`, `minOutQuote`, `Oracle -1.3%`, `Effective max`).
  - `1:36` Click preset chip `$25 over-cap` -> `REVERT` (`SizeLimit`) shield appears immediately.
  - `1:44` Switch to **Tab 4 (HashScan Verified `AssayGuard.sol` + Allowed Mainnet Swap tx)**, pause 3s on `TradeExecuted`.
  - `1:52` Switch to **Tab 5 (HashScan Hedera testnet `GapTooWide` Revert tx)**, pause 3s on the revert status (`GapTooWide`).
- **Spoken Script:**
  > "On the right, Test-a-trade simulates AssayGuard against live pool prices. Selling a ten-dollar cap clears with ALLOW, showing the effective output floor taking the max of spot quote and Chainlink minus one-thirty bps. A twenty-five-dollar trade triggers SizeLimit REVERT. On-chain, AssayGuard re-reads Chainlink bounds and the thirty-minute TWAP at execution time. Here on HashScan is our verified mainnet contract with one allowed WHBAR-USDC swap, and on Hedera testnet, a three-percent oracle shift triggering an on-chain GapTooWide revert."

---

### 2:00 – 2:30 · Hedera Agent Kit v4 Policy Plugin & Public Clearinghouse Books (30s · 53 words)

- **Visual Action:**
  - `2:00` Focus **Tab 1** **Integrate Assay (x402 & Agent Kit v4)** plate, click the `Agent Kit v4 Policy` tab (`AssayPriceIntegrityPolicy` + `AssayAuditHook` + `assayPlugin`), or briefly flash the clean terminal run of `AssayPriceIntegrityPolicy` blocking `saucerswap_swap_tool` on `warn`/`halt` alongside `AssayCheckTool` (`assay_check_tool`) and `AssayAuditHook` timing logs.
  - `2:15` Scroll smoothly to **Public clearinghouse books and shadow decisions** (`Revenue`, `Costs`, `Net`, `Runway`, HCS ledger rows, and `All cycles` vs `Trades only` toggle).
- **Spoken Script:**
  > "Any Hedera Agent Kit version-four agent can adopt Assay directly. `AssayPriceIntegrityPolicy` fails closed on SaucerSwap swaps during warn, halt, or bad signatures, `AssayAuditHook` logs non-blocking telemetry, and `AssayCheckTool` runs pre-trade checks. Back on the instrument, clearinghouse books show live revenue, costs, runway, and the last fifty shadow decisions — including every hold."

---

### 2:30 – 2:50 · Architecture, Key Isolation & Property Verification (20s · 45 words)

- **Visual Action:**
  - `2:30` Show the crisp Mermaid architecture & Key Separation table in **GitHub `README.md`** (or `VERIFICATION.md` summary table) highlighting `Owner` off-server vs `Trader` vs `Referee`, plus `42` Foundry tests + `10 / 10` mutants caught.
- **Spoken Script:**
  > "Key isolation keeps the Owner wallet off the server while bounding the hot Trader key to twenty-four-hour rolling caps and a fixed path. In `VERIFICATION.md`, AssayGuard passes forty-two Foundry unit, fuzz, and invariant tests and catches ten of ten single-line mutations under stated assumptions."

---

### 2:50 – 3:00 · Closing URL & ENSv2 Name (10s · 22 words)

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
- [ ] **Readability:** Browser zoom set to **110%–125%** and terminal font **`>= 16pt`** so `0.0.10976874`, `ALLOW`, `GapTooWide`, and HashScan rows are effortlessly legible on a compressed stream.
- [ ] **Zero Secret Leaks:** Double-check screen edges, browser bookmarks bar, notifications, terminal scrollback, and code editor tabs — **ZERO** private keys, seed phrases, `.env` / `.env.testnet` files, Anthropic/RPC keys, or personal home/VPS SSH IPs visible anywhere.
- [ ] **Live Link Rule:** Confirm `https://assay.assayhbar.com` and the Sepolia ENSv2 name remain live and responsive throughout Sunday async judging and Monday live judging (ENS prize requires a working live URL, never video alone).

---

## Pre-Recording Backup Plan

If a live public endpoint (Hedera Mirror Node, Sepolia RPC, Blocky402, or HashScan UI) stalls during recording:

1. **Modular Scene Takes:** Record each of the 7 timestamp blocks cleanly in OBS/QuickTime with 2-second silent handles before and after. If one scene hits a transient RPC stall, re-record only that 20–35s segment at 1x real speed without fake speeding.
2. **Pre-Loaded Proof Tabs:** Load HashScan Tabs 3, 4, and 5 and `/r/<snapshot-id>` Tab 2 **before** pressing record so explorer pages render instantaneously without waiting on HashScan indexers mid-sentence.
3. **Pre-Validated Dry-Run Fallback:** Keep one clean local `vitest run test/plugin.policy.test.ts` + `tsx scripts/buy-assay-snapshot.ts --dry-run` output ready in a secondary terminal pane if a live facilitator call experiences a 10s latency spike (while still showing the already-settled live mainnet `rev` tx on HashScan `0.0.10976874`).
4. **WebMCP Bonus Cut (Optional):** If recording inside ChatGPT Desktop Browser or Chrome with `chrome://flags/#enable-webmcp-testing`, show `check_trade` invoked cleanly inside Scene 5 (`2:15`); otherwise stick strictly to the core live page + Agent Kit v4 flow above so the 3:00 timing stays rock-solid.
