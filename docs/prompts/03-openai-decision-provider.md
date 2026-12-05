# 03 — OpenAI decision provider

- **Date (Warsaw CET):** 2026-12-05 09:53
- **Phase:** Agent decision loop
- **Tool / Model:** Codex
- **Human Owner:** `@Kacper` (`cleanerzkp`)

## Summary

Added OpenAI structured decisions, provider and model selection, a scheduled-loop opt-out, and explicit model-response provenance.

## Sanitized Prompt

```text
Enable OpenAI as an additional decision provider. Stage the project model, run one decision with swaps disabled, preserve Anthropic support, and verify existing safety checks.
```

## Human Review Notes

Synthetic fixtures cover routing, fallback attribution and one-attempt behavior. A separate live preview probe returned an OpenAI decision without trading.
