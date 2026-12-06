# Saved Prompts (`docs/prompts/`)

Sanitized prompt records for major AI-assisted sessions, indexed in [`docs/ai-log.md`](../ai-log.md). Write them with `pnpm log:prompt` (see `--help`); it numbers the file, rejects common secret formats and appends the index row.

Save a record when a session meaningfully shapes the project: planning and scope decisions, idea duels and security audits, major features and contracts. Fold trivial edits and debug retries into the session's `docs/ai-log.md` summary. Replace any sensitive value with `<REDACTED>` and review before committing.

## Prompt Index

| # | Session | Date (Warsaw CET) | File |
| --- | --- | --- | --- |
| `00` | Kickoff Repository Setup & Planning Disclosure | 2026-12-03 21:33 | [`00-kickoff-setup.md`](./00-kickoff-setup.md) |
| `01` | Core Build Swarm (Snapshot, Guard, x402/HCS/MCP, Agent Loop, ENSv2 & Live Page) | 2026-12-04 07:30–08:40 | [`01-core-build-swarm.md`](./01-core-build-swarm.md) |
| `02` | Friday Pre-Mainnet Adversarial Security Audit & Remediation | 2026-12-04 10:10–11:25 | [`02-friday-adversarial-audit.md`](./02-friday-adversarial-audit.md) |
| `02b` | Overnight Polishing & Submission Readiness Swarm (Plugin, Scripts, UI, Audit, Runbook) | 2026-12-04 23:04–23:25 | [`02-overnight-swarm.md`](./02-overnight-swarm.md) |
| `03` | S-Tier UI Motion, Transitions & Smart-Contract Security Audit Swarm | 2026-12-05 18:39–20:07 | [`03-ui-motion-contract-audit-swarm.md`](./03-ui-motion-contract-audit-swarm.md) |
| `05` | S-Tier Full-Skills Audit, Live Mainnet Sync & Submission Polish Swarm | 2026-12-05 23:51–00:35 | [`05-stier-full-skills-audit-swarm.md`](./05-stier-full-skills-audit-swarm.md) |
| `06` | `/agents` Explorer, Expanded MCP/WebMCP & Final Audit Swarm | 2026-12-06 00:50–01:35 | [`06-mcp-agents-explorer-and-final-audit.md`](./06-mcp-agents-explorer-and-final-audit.md) |
