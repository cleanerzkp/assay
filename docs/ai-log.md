# AI Usage & Prompt Log — Assay

This log discloses how AI tools and models were used throughout the **Assay** hackathon build for **ETHGlobal Agentic Markets** (Dec 3–10, 2026).

---

## 1. Tools & Models Used

| Tool / Environment | Models | Role in Project |
| --- | --- | --- |
| **Claude / Claude Code** (Anthropic) | Claude Opus / Sonnet | Pre-hackathon spec synthesis, research review, TypeScript/Solidity implementation assistance, adversarial audit |
| **Codex** (OpenAI) | GPT-5.x / Codex | Independent second opinion ("idea duel"), parallel adversarial security audit, verification cross-checks |
| **Antigravity** (Google) | Gemini | Kickoff repo scaffolding, rule/tooling verification, parallel read-only spec & docs checks |

---

## 2. Human Ownership vs. AI Assistance

- **Human Author (`@Kacper` / `cleanerzkp`) owns:**
  - Product direction, scope cuts, economic parameters, pricing model, and prize track strategy.
  - Security architecture (Owner vs. Trader vs. Referee key isolation, on-chain guard caps, rolling 24h limits, never giving the LLM a swap tool).
  - Live Day 0 / mainnet verification, wallet management, infrastructure provisioning (AWS Lightsail, Cloudflare DNS, ENSv2, HashScan verification), external team outreach, and final code review/sign-off.
  - Recording the live 2–4 minute demo in own voice at real speed.
- **AI Assistants are used for:**
  - Drafting boilerplate, TypeScript/Solidity implementation under strict spec constraints (`AGENTS.md`), and property/fuzz test generation.
  - Researching protocol documentation, version compatibility, and prior art.
  - Running dual-model critiques ("idea duel" and pre-mainnet adversarial security audit).

---

## 3. Component & File-Level Attribution

Per ETHGlobal's AI attribution requirements, every major directory and component tracks human architectural ownership alongside AI assistance:

| Path / Component | Human Ownership (`@Kacper`) | AI Assistance (Tools & Scope) |
| --- | --- | --- |
| `docs/planning/` | Architecture, scope cuts, economic parameters, live Day 0 verification | Claude / Codex: pre-kickoff research synthesis & spec drafting (Dec 1–2, zero code) |
| `AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/ai-log.md`, `docs/prompts/`, `scripts/log-prompt.sh` | Policy approval, submission narrative, manual redaction review | Antigravity (Gemini): kickoff scaffold, disclosure templates, agent verification skill, logging script |
| `package.json`, `tsconfig.json`, `contracts/foundry.toml`, `Dockerfile`, `docker-compose.yml`, `Caddyfile.example`, `src/types.ts`, `src/config.ts`, `scripts/check-day0.ts` | Dependency pins, key-isolation rules, VPS/DNS ops design, live Day 0 checks | Antigravity (Gemini): config, shared seam contracts, container scaffolding, repeatable Day-0 probe |
| `src/snapshot/` & `test/snapshot.*.test.ts` | Oracle source selection, cross-rate/gap/band rules, EIP-712 domain, historical replay rules | Antigravity (Gemini `snapshot-builder`): math, Mirror Node adapter, EIP-712 signer/replay, `fast-check` property tests |
| `src/db/`, `src/hcs/`, `src/x402/`, `src/mcp/`, `src/server.ts`, `src/index.ts`, `test/db.outbox.test.ts`, `test/server.routes.test.ts` | Pricing policy, Blocky402/Launa failover, single-use replay & crash-safe HCS outbox semantics | Antigravity (Gemini `server-x402-hcs`): SQLite store, HCS outbox worker, x402 v2 payment route & buyer, stateless MCP v1 endpoint, Hono server |
| `contracts/` (`AssayGuard.sol`, mocks, tests, deploy/revert scripts) & `VERIFICATION.md` | Threat model, limits, immutables, mutation test criteria, audit triage, HashScan deploy/verification | Antigravity (Gemini `guard-engineer`): Solidity `0.8.30`/`prague` guard, `TickMathMinimal`, 39 Foundry unit/fuzz/invariant tests, 10-mutation matrix, `VERIFICATION.md` |
| `src/agent/`, `src/guard/`, `test/agent.*.test.ts` | Prompt-injection boundary, deterministic clamps, 20–80% band & runway policy, mandatory dry-run | Antigravity (Gemini `agent-loop-builder`): AI SDK v7 `Output.object` decider, pure clamps, Mirror Node dry-run guard client, autonomous 5m loop |
| `docs/design/UI_DESIGN_PLAN.md`, `src/ens/`, `src/web/`, `scripts/ens-setup-commands.ts`, `test/ens.resolver.test.ts`, `test/web.page.test.ts` | ENSv2 fleet structure, EAC role boundaries, calibration-instrument UX direction, live demo recording | Antigravity (Gemini `ens-web-craftsman` & `ui-craftsman`): Sepolia ENSv2 resolver & EAC encoder, strict OKLCH UI, NumberFlow rolling digits, live `#x402-price-pill` (`$0.01`/`$0.02 surge`), 3-gate decision strip (`Oracle Fresh`/`Bounds Clear`/`Guard <= 150 bps`), Calibration Inspector, sliding tabs, `.btn-label`/`aria-busy` polish, 4-step replay stepper, `/r/:id` banner, standalone `Integrate Assay` tabs, live browser bug fixes |
| `src/plugin/`, `scripts/buy-assay-snapshot.ts`, `test/plugin.policy.test.ts`, `test/plugin.tool.test.ts`, `test/plugin.hook.test.ts` | Policy & hook fail-closed/non-blocking scope, guarded SaucerSwap tool list, Docker `--prod` isolation (`src/index.ts` & `src/server.ts` untouched) | Antigravity (Gemini `plugin-builder`): `@hashgraph/hedera-agent-kit` v4 `AssayPriceIntegrityPolicy` (`AbstractPolicy`), `AssayAuditHook` (`AbstractHook`), `AssayCheckTool` (`BaseQueryTool`), 5-line x402 buyer quickstart CLI & offline test suites |
| `scripts/register-erc8004.ts`, `scripts/register-hcs14.ts`, `scripts/verify-guard-hashscan.ts`, `scripts/buy-external-x402.ts`, `test/scripts.saturday.test.ts` | On-chain broadcast ownership, `$0.05` outbound x402 spend cap, Sourcify APIv2 & `solc 0.8.30`/`prague` verification parity | Antigravity (Gemini `scripts-builder`): pure calldata, HOL `AgentRegistrationRequest` / HCS-11 profile, & Sourcify APIv2 Standard-JSON builders, `--dry-run` CLIs, and mocked + live-client unit tests |
| `docs/SUBMISSION_AUDIT.md`, `docs/DEMO_SCRIPT.md`, `docs/MORNING_RUNBOOK.md` | Scoring honesty, track priorities, 1x real-speed human-voiced demo plan, Saturday deployment ops | Antigravity (Gemini `submission-polisher` & `verifier`): weighted validator scorecard, 180s demo script, atomic commit & `<20m` launch runbook |

---

## 4. Prompt Logging & Redaction Policy

- Major prompts and session outcomes are recorded in [`docs/prompts/`](./prompts/README.md) using `./scripts/log-prompt.sh` (or `pnpm log:prompt`) and indexed in the table below.
- Pre-hackathon planning documents (zero project code written before Thu Dec 3 18:00 Warsaw) are preserved verbatim in [`docs/planning/`](./planning/build-spec.md).
- **Redaction rule:** All saved prompts and logs are sanitized. Private keys, mnemonics, keystore passwords, API tokens, `.env` values, and personal IPs are strictly excluded.

---

## 5. Chronological Session Log

| Date (Warsaw CET) | Phase | Tool / Model | Summary | Prompt / Artifact |
| --- | --- | --- | --- | --- |
| 2026-12-01 – 2026-12-02 | Pre-Hackathon Planning (No Code) | Claude, Codex | Architecture design, Day 0 read-only mainnet checks (SaucerSwap V2 pool `0.0.3964804` TWAP, Chainlink feeds, Blocky402 `/supported`), prior-art & formal-verification research, MCP/WebMCP/oracle research, spec drafting. Zero project code written before kickoff. | [`docs/planning/build-spec.md`](./planning/build-spec.md), [`docs/planning/handoff-notes.md`](./planning/handoff-notes.md) |
| 2026-12-03 21:30+ | Kickoff & Repo Scaffold | Antigravity (Gemini) | Initialized Git repository on `main` (post-18:00 kickoff), archived verbatim planning docs, created `AGENTS.md`, `README.md`, AI disclosure & prompt logging tooling (`scripts/log-prompt.sh`), and TypeScript / Foundry (`prague`) / Docker / Caddy project scaffold. | [`docs/prompts/00-kickoff-setup.md`](./prompts/00-kickoff-setup.md) |
| 2026-12-04 07:30–08:40 | Core Build Swarm (Tasks 2–7) | Antigravity (Gemini 5-worker `/swarm`) | Re-ran live Hedera mainnet Day-0 reads (all 3 sources + Blocky402 HTTP 200), defined shared seam contracts (`src/types.ts`, `src/config.ts`), built full Snapshot Engine, `AssayGuard.sol` (39/39 Foundry unit/fuzz/invariant + 10/10 mutation checks) + `VERIFICATION.md`, SQLite/HCS/x402/MCP Hono server, AI SDK v7 clamped Agent Loop, and Sepolia ENSv2 + strict-OKLCH Live Page with WebMCP. | [`docs/prompts/01-core-build-swarm.md`](./prompts/01-core-build-swarm.md) |
| 2026-12-04 10:20–11:25 | Friday Pre-Mainnet Adversarial Security Audit & Hardening | Antigravity (Gemini) | Executed full adversarial security audit across all 5 trust boundaries (`AssayGuard.sol`, x402 route & buyer, EIP-712 signer & block replay, HCS outbox, Mirror Node/LLM/bought inputs). Identified and TDD-patched all 10 findings (2 Critical, 5 High, 3 Medium): canonical byte-hashed `paymentId` + reserve-before-settle + atomic `rev` outbox commit + no `/settle` cross-facilitator failover; `$0.05` x402 buyer spend cap + verified cost ledger; production startup guard against ephemeral referee keys; fail-closed guard runway, DER trader key EVM derivation & fresh deadlines; block-pinned `buildSnapshot` + full price/bounds/verdict `replaySnapshot`; FIFO-safe exponential backoff HCS outbox with `outboxId`; fail-closed Chainlink bounds, constructor token-order/decimals assertions & `$0.50` dust-trade/256-entry gas DoS guard in `AssayGuard.sol`; ENS cache, rate/64KB body limits, trade cooldown, and dynamic WebMCP pricing. Verified 120/120 tests (78 Vitest + 42 Foundry) and 0 gitleaks. | [`docs/prompts/02-friday-adversarial-audit.md`](./prompts/02-friday-adversarial-audit.md) |
| 2026-12-04 23:04–23:25 | Overnight Polishing & Submission Readiness Swarm | Antigravity (Gemini 5-worker `/swarm` + Verifier) | Implemented Hedera Agent Kit v4 `AssayPriceIntegrityPolicy` + `AssayCheckTool` + `buy-assay-snapshot.ts` (`src/plugin/`), turnkey Saturday scripts (`register-erc8004.ts`, `register-hcs14.ts`, `verify-guard-hashscan.ts`, `buy-external-x402.ts`), S-tier UI upgrades (NumberFlow rolling digits, Calibration Inspector, sliding segmented tabs, custom SVGs, 4-step replay stepper, `/r/:id` banner, `Integrate Assay` snippet tabs, and 4 live browser bug fixes), submission polish (`README.md`, `docs/SUBMISSION_AUDIT.md`, `docs/DEMO_SCRIPT.md`), and Saturday launch runbook (`docs/MORNING_RUNBOOK.md`). Verifier caught and fixed ECDSA `v`-byte test flakiness and `@hashgraph/hedera-agent-kit` named export snippet bug. Verified offline: `0` `tsc --noEmit` errors, `120/120` Vitest (`13` files), `42/42` Foundry (`100%` pass), `0` `gitleaks` leaks. | [`docs/prompts/02-overnight-swarm.md`](./prompts/02-overnight-swarm.md) |
| 2026-12-05 09:53 | Agent decision loop | Codex | Added OpenAI structured decisions, provider and model selection, a scheduled-loop opt-out, and explicit model-response provenance. | [`docs/prompts/03-openai-decision-provider.md`](./prompts/03-openai-decision-provider.md) |
| 2026-12-05 10:25–11:00 | Overnight Swarm Pass 2 (Hook, Sourcify v2, HCS-11, UI & Docs Sync) | Antigravity (Gemini 5-worker `/swarm` + Verifier) | Added non-blocking `AssayAuditHook` (`src/plugin/hook.ts` + `test/plugin.hook.test.ts`), upgraded `verify-guard-hashscan.ts` to Sourcify APIv2 (`POST /v2/verify/{chainId}/{address}`, `--creation-tx`, `--check-only`, `--no-poll`), aligned `register-hcs14.ts` to HOL `AgentRegistrationRequest` + HCS-11 AI agent profile with `HOL_API_KEY` handling, added `#x402-price-pill` (`$0.01 USDC` / `$0.02 USDC surge`), 3-gate strip (`Oracle Fresh`, `Bounds Clear`, `Guard <= 150 bps`), `.btn-label`/`aria-busy` polish, and standalone `Agent Kit v4 Policy` UI snippet, and synced `README.md`, `docs/SUBMISSION_AUDIT.md`, `docs/DEMO_SCRIPT.md`, and `docs/MORNING_RUNBOOK.md`. Verifier caught and got fixed missing `--root contracts` on `README.md:340`, `UI/UI fixes` typo in `docs/SUBMISSION_AUDIT.md:87`, and word-count/floor-label mismatches in `docs/DEMO_SCRIPT.md`. Verified offline: `0` `tsc --noEmit` errors, `132/132` Vitest (`14` files), `42/42` Foundry (`100%` pass), `0` `gitleaks` leaks. | [`docs/prompts/02-overnight-swarm.md`](./prompts/02-overnight-swarm.md) |
| 2026-12-05 18:05 | Release | Codex | Verified the release and live funding evidence. Added regression coverage for MCP trade units, signer checks and the delegated ENS status updater. | [`docs/prompts/04-assay-release-verification.md`](./prompts/04-assay-release-verification.md) |

---

## 6. Session Notes

### 2026-12-01 – 2026-12-02 — Pre-Hackathon Planning (Read-Only Research)
- Defined the Assay concept, S/A/B/C/D tier cuts, 40-hour schedule, and key-isolation model.
- Ran read-only Day 0 checks against Hedera mainnet (confirming SaucerSwap V2 pool `0.0.3964804` has `token0 = USDC`, ~20 hours of TWAP history, and QuoterV2 is throttled on free Mirror Node / Hashio).
- Evaluated prior art (Compound `UniswapAnchoredView`, Revert Lend, Chainlink for Agents, Prop AMMs, WebMCP Mandate) and scoped verification to Foundry fuzz/invariants + `fast-check` property tests.
- Preserved complete planning materials verbatim in [`docs/planning/build-spec.md`](./planning/build-spec.md) and [`docs/planning/handoff-notes.md`](./planning/handoff-notes.md).

### 2026-12-03 — Kickoff Setup
- Executed after official ETHGlobal Agentic Markets kickoff (Thu Dec 3 18:00 Warsaw).
- Audited ETHGlobal rules, local toolchain versions, and open protocol checks in parallel with scaffolding the clean repository structure.
- Added automated prompt-logging helper [`scripts/log-prompt.sh`](../scripts/log-prompt.sh) with secret-pattern rejection so ongoing prompt disclosure stays low-friction and leak-free.

### 2026-12-04 (Night) — Overnight Polishing & Submission Readiness Swarm
- Executed strictly offline inside sandbox (`BypassSandbox: false`) with zero live broadcasts, zero commits, and zero secret exposure.
- Preserved Docker production prune safety: `@hashgraph/hedera-agent-kit` (`^4.2.0`) remains in `devDependencies` and `src/index.ts` / `src/server.ts` contain zero imports from `src/plugin/*`.
- Independent `verifier` review caught and resolved two subtle defects before Phase B handoff:
  1. `test/plugin.policy.test.ts` mutated the ECDSA `v` recovery byte (`0x1b`/`0x1c` -> `'00'`), which normalized back to a valid signature ~50% of the time under random key generation; replaced with deterministic `r`, `s`, and `v` parity corruption tests.
  2. `src/web/client-script.ts` `Integrate Assay` snippet used a default import for `HederaAgentAPI`, whereas `@hashgraph/hedera-agent-kit` exports `HederaAgentAPI` strictly as a named export; fixed to `import { HederaAgentAPI, ToolDiscovery } from '@hashgraph/hedera-agent-kit';` and locked with a unit test.
- Left pre-existing/user workspace items (`AGENTS.md`, `docs/HANDOFF_NEXT_SESSION.md`, `docs/planning/build-spec.md`, `scripts/assay-pay-testnet.mjs`) untouched and documented separate commit handling in [`docs/MORNING_RUNBOOK.md`](./MORNING_RUNBOOK.md).

### 2026-12-05 (Morning) — Overnight Swarm Pass 2 (Hook, Sourcify APIv2, HOL HCS-11, UI & Docs Sync)
- Executed offline inside sandbox (`BypassSandbox: false`) with zero network calls, zero live broadcasts, and zero secret exposure; preserved zero `src/plugin/*` imports in `src/index.ts` and `src/server.ts`.
- Added `AssayAuditHook` (`src/plugin/hook.ts`, `extends AbstractHook`) + `test/plugin.hook.test.ts` (`6` tests), Sourcify APIv2 contract verification (`scripts/verify-guard-hashscan.ts` verified under `/tmp/solc-0.8.30 --standard-json` with `0` errors), HOL `AgentRegistrationRequest` / HCS-11 profile builder (`scripts/register-hcs14.ts`), and Pass 2 Live Instrument UI controls (`#x402-price-pill`, 3-gate strip, `.btn-label`/`aria-busy`, standalone `Agent Kit v4 Policy` snippet).
- Independent Pass 2 `verifier` review caught and required fixes in `submission-polisher` before Phase B handoff: missing `--root contracts` & `src/AssayGuard.sol:AssayGuard` path in `README.md:340`'s `forge verify-contract` fallback, `UI/UI fixes` typo in `docs/SUBMISSION_AUDIT.md:87`, and word count (`393` whitespace words) plus verbatim Guard floor labels (`Spot expected`, `minOutQuote`, `Oracle -1.3%`, `Effective max`) in `docs/DEMO_SCRIPT.md:4,61`.

### 2026-12-05 (Evening) — S-Tier UI Motion, Transitions & Smart-Contract Security Audit Swarm
- Ran a 6-agent native `/swarm` (`ui-motion-auditor`, `ui-crafter`, `contract-sec-auditor`, `contract-fixer`, `qa-verifier`, `monitor`) archived in [`docs/prompts/03-ui-motion-contract-audit-swarm.md`](./prompts/03-ui-motion-contract-audit-swarm.md).
- Upgraded `src/web/*` with zero-FOUC `<head>` theme init, raised dark-mode APCA sRGB + Display P3 signal/focus tokens, 4-step Replay Stepper `45ms` cascade + status SVGs, synchronized Calibration Bench & Guard Simulator morphs, WAAPI reveals (0 `offsetWidth` forced reflows), CLS=0 skeletons, NumberFlow `.nf-sr` + no-cold-spin, memoized 30s polling, and 375px/992px/a11y fixes; verified via Headless Chromium (`1280x900` Daylight/Dark, `992x900`, `375x812`, `break-ui` fixtures) with 0 console errors and 0 horizontal overflow.
- Hardened security & contract boundaries: closed multi-option x402 `accepts[]` spend-cap bypass (`src/x402/buyer.ts`), made HTTP `/v1/verify` fail closed on ENS resolution/conflicts (`src/server.ts`), embedded sorted `foundry.toml` remappings in `scripts/verify-guard-hashscan.ts` (confirmed exact `22,060 === 22,060` bytecode match against `forge build`), aligned `/supported` feePayer to primary-only (`src/x402/payment.ts`), fixed stale optional Supra `THIRD_STALE` handling (`src/snapshot/math.ts`), unified strict `SignedSnapshot` validation (`src/snapshot/validate.ts`), added `$0.50` `DustTrade` + `amountHbar` parity on `/v1/check-trade`, and added the 43rd Foundry test for `MAX_VOLUME_ENTRIES = 256`.
- Verified end-to-end offline gate: `tsc` exit `0`, `150/150` Vitest (14 files), `43/43` Foundry (4 invariants × 8,192 calls), and `0` gitleaks leaks.
