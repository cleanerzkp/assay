# 07 — Replay layout and ENS signer verification

- **Date (Warsaw CET):** 2026-12-06 16:50
- **Phase:** Release
- **Tool / Model:** Codex
- **Human Owner:** `@Kacper` (`cleanerzkp`)

## Summary

Verified the layout release and fixed replay verification when ENS resolves a different signer after the snapshot loads.

## Sanitized Prompt

```text
Check and commit the Assay UI stability fixes, deploy them on assay-prod, and verify the live replay page.
```

## Human Review Notes

The owner requested the release after reviewing the layout measurements. Codex reproduced the delayed signer issue with a fixture and ran the repository verification suite.
