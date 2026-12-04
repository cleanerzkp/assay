# 00 — Kickoff Repository Setup & Planning Disclosure

- **Date (Warsaw CET):** 2026-12-03 21:33
- **Phase:** Kickoff & Repo Scaffold
- **Tool / Model:** Antigravity (Gemini)
- **Human Owner:** `@Kacper` (`cleanerzkp`)

## Goal

Initialize the **Assay** hackathon Git repository after the official ETHGlobal Agentic Markets kickoff (Thu Dec 3 18:00 Warsaw), preserve pre-hackathon planning specs verbatim as ETHGlobal disclosure, set up a lightweight prompt-logging workflow, and create a minimal, clean TypeScript + Foundry (`prague`) + Docker/Caddy scaffold with zero speculative application code.

## Sanitized Prompt Summary

> Set up the Assay hackathon Git repository and clean project scaffold in `/Users/kacper/Developer/web3/assay` following `docs/planning/build-spec.md` and ETHGlobal's version-control and AI-disclosure rules:
> 1. Keep pre-hackathon `docs/planning/build-spec.md` and `docs/planning/handoff-notes.md` verbatim.
> 2. Create `AGENTS.md` from the exact coding-agent handoff brief (lines 558–608) plus an AI disclosure & prompt-logging rule.
> 3. Create a clean `README.md` skeleton covering pitch, architecture, stack, economic model, decision logic & guardrails, verification & assumptions, quickstart, AI disclosure, agent key blast radius, and prior art.
> 4. Add `docs/ai-log.md`, `docs/prompts/README.md`, `docs/prompts/00-kickoff-setup.md`, and an executable `scripts/log-prompt.sh` helper.
> 5. Add strict `.gitignore`, `.node-version`, sectioned `.env.example`, pinned `package.json`, strict Node 24 `tsconfig.json`, `contracts/foundry.toml` targeting `evm_version = "prague"`, module directory placeholders, `Dockerfile`, `docker-compose.yml`, and `Caddyfile.example`.
> 6. Validate all JSON/shell/Foundry config files locally and create two small, logical commits on `main`.

## Resulting Artifacts

- **Commit 1 (`docs`):** `docs/planning/build-spec.md`, `docs/planning/handoff-notes.md`, `AGENTS.md`, `README.md`, `docs/ai-log.md`, `docs/prompts/README.md`, `docs/prompts/00-kickoff-setup.md`, `scripts/log-prompt.sh`
- **Commit 2 (`chore`):** `.gitignore`, `.node-version`, `.env.example`, `package.json`, `tsconfig.json`, `contracts/foundry.toml`, `Dockerfile`, `docker-compose.yml`, `Caddyfile.example`, and empty module directory placeholders (`src/*/.gitkeep`, `contracts/*/.gitkeep`, `test/.gitkeep`)

## Human Review Notes

- Verified no secrets, private keys, or personal credentials exist in the repo.
- Verified `package.json` pins every `@x402/*` package to `2.33.0`, `@hiero-ledger/sdk` to `2.90.1`, `ai` 7 with `@ai-sdk/anthropic` 4, and `zod` 4.
- Verified `contracts/foundry.toml` compiles for `evm_version = "prague"` (required for Hedera Pectra) with `solc = "0.8.30"` (`< 0.8.31`, which defaults to Osaka).
