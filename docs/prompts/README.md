# Saved Prompts (`docs/prompts/`)

This directory stores sanitized prompt records for major AI-assisted sessions during the **Assay** hackathon build, indexed in [`docs/ai-log.md`](../ai-log.md).

## What to Save

Record a prompt entry whenever an AI session meaningfully shapes the project:
- **Planning & Spec Prompts:** Kickoff setup, scope decisions, architecture changes.
- **Idea Duel & Audit Prompts:** Cross-model idea duels and the pre-mainnet adversarial security audit.
- **Major Feature & Contract Prompts:** Snapshot engine, x402 route & HCS outbox, `AssayGuard.sol` & Foundry fuzz/invariant suite, agent decision loop, ENSv2 / ERC-8004 identity, live replay page, and Saturday add-ons.

Trivial one-line edits, typo fixes, or repeated debug retries do not need separate files — fold them into the session's summary in `docs/ai-log.md` if notable.

## Mandatory Secret Redaction Rule

**NEVER save sensitive values in prompt files or commit messages:**
- Private keys (`0x...` 64-hex keys, Hedera DER/ED25519/ECDSA keys)
- Seed phrases / mnemonics / Foundry keystore files or passwords
- API keys (`ANTHROPIC_API_KEY`, facilitator tokens, RPC keys, healthcheck URLs with tokens)
- Raw `.env` files, cookies, session tokens, or private home/VPS IP addresses

Replace any sensitive string with `<REDACTED>` before logging. `scripts/log-prompt.sh` includes a basic pattern check that blocks common key formats, but human review before `git commit` is still required.

## Naming Convention

Files use zero-padded sequential prefixes:
```text
00-kickoff-setup.md
01-snapshot-engine.md
02-x402-paid-route.md
03-assay-guard-contract.md
...
```

## Quick Logging Helper

Use the zero-dependency script from the repo root (or `pnpm log:prompt`):

```bash
./scripts/log-prompt.sh \
  --title "Snapshot engine" \
  --model "Claude Code (Opus)" \
  --phase "Build" \
  --summary "Built Chainlink + SaucerSwap V2 30m TWAP reader, gap math, and EIP-712 signer" \
  --prompt "Implement src/snapshot/ per AGENTS.md and docs/planning/build-spec.md..."
```

You can also pass `--prompt-file <path>` or pipe a sanitized prompt via `--stdin`:

```bash
pbpaste | ./scripts/log-prompt.sh \
  --title "Adversarial audit" \
  --model "Claude Code + Codex" \
  --phase "Security Audit" \
  --summary "Pre-mainnet security review of AssayGuard, x402 route, signer, and HCS outbox" \
  --stdin
```

The script automatically picks the next sequence number, scans for accidental secrets, writes `docs/prompts/<NN>-<slug>.md`, and appends a row to `docs/ai-log.md`.
