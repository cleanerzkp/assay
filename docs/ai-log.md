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
| `AGENTS.md`, `README.md`, `docs/ai-log.md`, `docs/prompts/`, `scripts/log-prompt.sh` | Policy approval, submission narrative, manual redaction review | Antigravity (Gemini): kickoff scaffold, disclosure templates, logging script |
| `package.json`, `tsconfig.json`, `contracts/foundry.toml`, `Dockerfile`, `docker-compose.yml`, `Caddyfile.example` | Dependency pins, key-isolation rules, VPS/DNS ops design | Antigravity (Gemini): config & container scaffolding |
| `src/snapshot/` | Oracle source selection, cross-rate/gap/band rules, EIP-712 domain | *(To be updated upon build)* |
| `src/x402/` & `src/hcs/` | Pricing policy, facilitator choice, single-use replay & outbox semantics | *(To be updated upon build)* |
| `contracts/` (`AssayGuard.sol`, tests) | Threat model, limits, immutables, audit triage, HashScan deploy/verification | *(To be updated upon build)* |
| `src/agent/` | Prompt-injection boundary, deterministic clamps, runway policy | *(To be updated upon build)* |
| `src/ens/` & `src/web/` | ENSv2 fleet structure, EAC role boundaries, replay UX, demo recording | *(To be updated upon build)* |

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
