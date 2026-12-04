---
name: verify-assay
description: Drive and verify the Assay TypeScript server, property math suite, Foundry guard contracts, OKLCH UI compliance, live Day-0 Hedera reads, and secret hygiene before shipping or committing.
---

# Verify Assay

Run these gates in order after any meaningful change to `src/`, `contracts/`, or `scripts/`.

## 1. Static & Secret Hygiene
```bash
pnpm typecheck
gitleaks detect --no-git --source . --redact
```

## 2. TypeScript Unit, Property (`fast-check`), Route, Agent & UI Tests
```bash
pnpm test
```
Proves:
- Exact worked-example floor (`1,000 WHBAR` at `p = 0.05274889`, `f = 130 bps` => `52.063154 USDC`).
- Symmetric gap math, floor-toward-$-\infty$ mean ticks, staleness & bound-hit halts, `TWAP_LAG` classification, and EIP-712 sign/verify/replay roundtrip.
- Single-use x402 payment replay rejection (`409`), crash-safe HCS outbox (`<= 1024` bytes), stateless MCP tools (`get_integrity`, `check_trade`, `verify_snapshot`).
- Deterministic agent clamps (non-`ok` forced hold, 20–80% band, `<7d`/`<2d` runway, dry-run abort prevents write).
- ENSv2 DNS encoding, `PermissionedResolver` `setText` selector `0xc7279f88`, WebMCP `document.modelContext.registerTool`, and 100% OKLCH CSS (zero hex/rgb/hsl literals).

## 3. Foundry Guard Unit, Fuzz & Invariant Tests (`evm_version = "prague"`)
```bash
pnpm test:contracts
```
For targeted Hedera fork verification (requires network + `hashgraph/hedera-forking`):
```bash
FOUNDRY_PROFILE=fork forge test --root contracts
```

## 4. Live Hedera Mainnet Day-0 Read Check (Read-Only, Zero Keys)
```bash
pnpm check:day0
```
Confirms live `HTTP 200` from Blocky402 `/supported`, SaucerSwap V2 pool `0.0.3964804` `observe([1800, 0])` & `slot0()`, Chainlink `HBAR/USD` + `USDC/USD` + `USDT/USD` (and aggregator bounds), and Supra Push Oracle V2 pair `75`.

## 5. Local Live Server Smoke Test
Start locally with mock/dev settings (`PORT=3099 pnpm dev`) and verify:
- `GET /health` -> `200 { ok: true }`
- `GET /.well-known/agent-card.json` -> `200` valid A2A agent card
- `GET /v1/preview/HBAR` -> `200` signed snapshot (`historical: true`)
- `GET /v1/integrity/HBAR` without `PAYMENT-SIGNATURE` -> `402` with `PAYMENT-REQUIRED` header
- `GET /v1/check-trade?sellHbar=true&amountIn=100` -> `200` guard simulation
- `GET /v1/ledger` -> `200` books & shadow decisions
- `POST /mcp` (`tools/list`) -> `200` exposing `get_integrity`, `check_trade`, `verify_snapshot`
- `GET /` -> `200` HTML live page starting from ENS name
