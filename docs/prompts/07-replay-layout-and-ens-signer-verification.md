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

The production check at 390px exposed a 40px calibration shift and a 319px replay collapse. Codex reproduced both, preserved the existing result height during refresh, and reserved space for the narrow calibration panel, theme label and pinned block number. The theme label caused the header to wrap when Chrome applied the system dark preference.
