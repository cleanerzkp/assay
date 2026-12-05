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
| `docs/design/UI_DESIGN_PLAN.md`, `src/ens/`, `src/web/`, `scripts/ens-setup-commands.ts`, `test/ens.resolver.test.ts`, `test/web.page.test.ts` | ENSv2 fleet structure, EAC role boundaries, calibration-instrument UX direction, live demo recording | Antigravity (Gemini `ens-web-craftsman`): Sepolia ENSv2 resolver & EAC encoder, strict OKLCH UI + Vernier ruler + WebMCP registration |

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
| 2026-12-05 09:53 | Agent decision loop | Codex | Added OpenAI structured decisions, provider and model selection, a scheduled-loop opt-out, and explicit model-response provenance. | [`docs/prompts/03-openai-decision-provider.md`](./prompts/03-openai-decision-provider.md) |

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
