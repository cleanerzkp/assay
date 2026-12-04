# Prompt 02 — Friday Pre-Mainnet Adversarial Security Audit & Remediation

- **Date (Warsaw CET):** 2026-12-04 10:10–11:25
- **Phase:** Pre-Mainnet Adversarial Security Audit & Hardening
- **Tool / Model:** Antigravity (Gemini)
- **Secret Review:** Sanitized (zero private keys, seed phrases, API keys, or personal IPs)

## Sanitized User Prompts

> Check personal Cloudflare zones, run the Friday Pre-Mainnet Adversarial Security Audit (`docs/planning/build-spec.md:621-639`), and patch all findings before publishing the public GitHub repository and deploying Lightsail / Hedera Testnet & Mainnet contracts.

## Audit Findings & TDD Remediation Summary

All 10 findings (2 Critical, 5 High, 3 Medium) were reproduced with failing tests first (`contracts/test/AssayGuard.t.sol` and `test/security.audit.test.ts`), then fixed with minimal surgical patches:

1. **C1 (`src/x402/payment.ts`, `src/db/store.ts`, `src/server.ts`):** Canonicalized `paymentId` from raw decoded base64 transaction bytes (removing client-controlled `payer` fallback and base64/base64url malleability), added `settling` SQLite reservation before `facilitator.settle()`, removed unsafe cross-facilitator `/settle` failover, and committed `settled` payment + HCS `rev` outbox row in a single SQLite transaction.
2. **C2 (`src/x402/buyer.ts`):** Added a `$0.05` (`50_000n`) hard spend cap plus network/asset matching on `402 PAYMENT-REQUIRED` challenges before `@x402/hedera` signs, blocked non-HTTPS external URLs, and recorded the locally verified signed amount into HCS `cost` instead of trusting remote `PAYMENT-RESPONSE`.
3. **H1 (`src/config.ts`, `src/index.ts`, `src/server.ts`):** Refused production startup (`NODE_ENV=production`) when `REFEREE_PRIVATE_KEY` is unset and exposed `refereeConfigured` / `refereeSigner` in `/health`.
4. **H2 (`src/agent/loop.ts`, `src/index.ts`):** Failed closed (`runwayDays = 0`) when active guard `balanceOf` reads fail or equal `$0`, wired `getRunwayDays` into `/v1/ledger`, added DER private key EVM address derivation plus optional `OPERATOR_EVM_ADDRESS`, and computed swap `deadline` freshly right before `executeGuardTrade()`.
5. **H3 (`src/snapshot/engine.ts`):** Pinned all `buildSnapshot()` `ethCall` reads to a single fetched `block`, and expanded `replaySnapshot()` to validate `pool.id`, `pool.windowSec === 1800`, Chainlink answers/price parity, `meanTick` parity, staleness/aggregator bounds, and signed `status`/`reason` consistency.
6. **H4 (`src/hcs/outbox.ts`, `src/db/store.ts`):** Added `outboxId` to every HCS JSON envelope, exponential backoff (`15s`–`900s`) with strict FIFO head-of-line preservation (`break` on error + head backoff check), and raised critical `rev`/`cost`/`decision` retry budget to 50 attempts (~12h) so transient outages never drop audit records.
7. **H5 & M1 (`contracts/src/AssayGuard.sol`, `contracts/src/interfaces/IAssayGuard.sol`, `contracts/script/DeployAssayGuard.s.sol`, `src/snapshot/engine.ts`):** Made Chainlink aggregator bounds checks fail closed on-chain and off-chain, asserted `pool.token0() == usdc`, `pool.token1() == whbar`, and `decimals() == 8` in `AssayGuard` constructor, cleared copy-pasted mainnet `TESTNET_POOL` default, and enforced `MIN_TRADE_USD = $0.50` (`DustTrade()`) + `MAX_VOLUME_ENTRIES = 256` to prevent dust-trade gas DoS.
8. **M2 (`src/server.ts`, `Caddyfile.example`):** Added a 60s bounded TTL cache for `/v1/ens/resolve`, per-IP rate limiting on RPC-backed endpoints (`/v1/ens/resolve`, `/v1/verify`, `/mcp`), and a `64 KB` max body size guard.
9. **M3 (`src/agent/clamp.ts`, `src/web/client-script.ts`):** Added 30-minute `TRADE_COOLDOWN` against bought-input churn, stripped control characters from model reasons, and made WebMCP `get_integrity` pricing/asset dynamic by snapshot status and network.

## Verification Results

- `pnpm typecheck`: **0 errors**
- `pnpm test` (`vitest run`): **78 / 78 passed** (9 test files)
- `forge test --root contracts --use /tmp/solc-0.8.30 --offline`: **42 / 42 passed** (41 unit/edge/fuzz × 1,000 runs + 4 invariants × 8,192 calls, 0 reverts)
- `pnpm build`: **clean build**
- `gitleaks detect --no-git --source . --redact`: **0 leaks found**
