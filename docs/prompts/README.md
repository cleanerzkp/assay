# Saved Prompts (`docs/prompts/`)

Sanitized prompt records for major AI-assisted sessions, indexed in [`docs/ai-log.md`](../ai-log.md). Write them with `pnpm log:prompt` (see `--help`); it numbers the file, rejects common secret formats and appends the index row.

Save a record when a session meaningfully shapes the project: planning and scope decisions, idea duels and security audits, major features and contracts. Fold trivial edits and debug retries into the session's `docs/ai-log.md` summary. Replace any sensitive value with `<REDACTED>` and review before committing.
