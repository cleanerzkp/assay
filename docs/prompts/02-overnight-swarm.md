# Prompt 02b — Overnight Polishing & Submission Readiness Swarm

- **Date (Warsaw CET):** 2026-12-04 23:04–23:25
- **Phase:** Overnight Polishing, Agent Kit v4 Plugin, Saturday Scripts, UI Craft & Submission Docs
- **Tool / Model:** Antigravity (Gemini 5-worker coordinated `/swarm`: `plugin-builder`, `scripts-builder`, `ui-craftsman`, `submission-polisher`, `verifier`, plus `monitor`)
- **Execution Mode:** 100% offline sandbox (`BypassSandbox: false`); zero git commits/pushes, zero network fetches, zero live broadcasts, zero `.env` access
- **Secret Review:** Sanitized (zero private keys, seed phrases, API keys, `.env` values, or personal IPs)

## Sanitized `/goal /swarm` Scope

> Execute an unattended overnight `/swarm` with strict file-ownership isolation to complete all Saturday-ready deliverables offline:
> 1. **Deliverable 1 (`plugin-builder`):** Build `@hashgraph/hedera-agent-kit` v4 `AssayPriceIntegrityPolicy` (`AbstractPolicy`), `AssayCheckTool` (`BaseQueryTool`), `createAssayPlugin` / `assayPlugin` (`src/plugin/*`), and the 5-line x402 buyer quickstart CLI (`scripts/buy-assay-snapshot.ts`) without importing `src/plugin/*` from `src/index.ts` or `src/server.ts`.
> 2. **Deliverable 2 (`scripts-builder`):** Build turnkey, `--dry-run`-verified Saturday scripts for Hedera testnet ERC-8004 (`scripts/register-erc8004.ts`), HOL Registry Broker HCS-14 (`scripts/register-hcs14.ts`), HashScan `solc v0.8.30` / `prague` verification (`scripts/verify-guard-hashscan.ts`), and spend-capped external x402 purchases (`scripts/buy-external-x402.ts`) plus `test/scripts.saturday.test.ts`.
> 3. **Deliverable 4 (`ui-craftsman`):** Fix all 4 live browser audit bugs (`referee.assay.eth` wrap, mono URL overflow, duplicate boot ENS fetch, lower grid balance) and add zero-dependency NumberFlow rolling digits, dynamic Calibration Inspector presets, GPU sliding segmented tabs, inline `currentColor` SVGs with View Transitions theme swap, 4-step historical replay stepper, `/r/:id` pinned banner, and `Integrate Assay` snippet tabs while maintaining strict single-hue OKLCH (`H = 225`), zero `·`, zero `→`, zero `transition: all`, and zero `scale(0)`.
> 4. **Deliverable 3 (`submission-polisher`):** Produce `docs/SUBMISSION_AUDIT.md` (official `hedera-hackathon-submission-validator` weighted scorecard), upgrade `README.md` (with verified live IDs, verbatim Agent Kit v4 & 5-line snippets, and honest `[PENDING SATURDAY]` placeholders), and write the 3:00 (180s) real-speed human-voiced `docs/DEMO_SCRIPT.md`.
> 5. **Deliverable 5 (`verifier`):** Audit every worker deliverable independently, require fixes before approval, update `docs/ai-log.md`, write `docs/prompts/02-overnight-swarm.md` + `docs/prompts/README.md`, write `docs/MORNING_RUNBOOK.md`, and run the full 4-tool offline verification gate.

## Swarm Roster & Verified Artifacts

| Worker | Owned Files | Outcome & Verifier Audit Notes |
| --- | --- | --- |
| `plugin-builder` | `src/plugin/index.ts`, `src/plugin/policy.ts`, `src/plugin/http.ts`, `src/plugin/snapshot-parse.ts`, `src/plugin/tools/assay-check.ts`, `scripts/buy-assay-snapshot.ts`, `test/plugin.policy.test.ts`, `test/plugin.tool.test.ts` | Implemented fail-closed `AssayPriceIntegrityPolicy` + `AssayCheckTool` (`toolType === 'query'`) + buyer CLI. Verifier caught a ~50% flaky ECDSA `v`-byte test mutation in `test/plugin.policy.test.ts`; fixed with deterministic `r`, `s`, and `v` parity tests (23/23 passing). |
| `scripts-builder` | `scripts/register-erc8004.ts`, `scripts/register-hcs14.ts`, `scripts/verify-guard-hashscan.ts`, `scripts/buy-external-x402.ts`, `test/scripts.saturday.test.ts` | Implemented pure builders + `--dry-run` CLIs using `@hiero-ledger/sdk` and `viem`/`zod`. Verified Standard JSON input compiles cleanly under `solc v0.8.30+commit.73712a01` (`evmVersion: "prague"`, `optimizer.runs: 200`); 13/13 tests + 4 offline `--dry-run` checks pass. |
| `ui-craftsman` | `src/web/styles.ts`, `src/web/page.ts`, `src/web/client-script.ts`, `test/web.page.test.ts`, `docs/design/UI_DESIGN_PLAN.md` | Fixed all 4 live browser findings and shipped NumberFlow rolling digits, Calibration Inspector, sliding segmented controls, 4-step replay stepper, `/r/:id` banner, and `Integrate Assay` snippet tabs. Verifier caught a default-import bug for `HederaAgentAPI` in the `Agent Kit v4 Policy` snippet; fixed to named `{ HederaAgentAPI, ToolDiscovery }` import and asserted in `test/web.page.test.ts` (9/9 passing, 0 banned patterns, `new Function(buildClientScript())` clean). |
| `submission-polisher` | `README.md`, `docs/SUBMISSION_AUDIT.md`, `docs/DEMO_SCRIPT.md` | Built weighted scorecard (`24.15/35` = `69.0%` baseline, `91.0%` projected post-Saturday), upgraded `README.md` with verbatim exports/snippets and live IDs (`0.0.10976821`, `0.0.10976874`, `0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd`, `https://assay.assayhbar.com`), and authored a 180s (~423-word) real-speed human-voiced demo script. |
| `verifier` | `docs/ai-log.md`, `docs/prompts/02-overnight-swarm.md`, `docs/prompts/README.md`, `docs/MORNING_RUNBOOK.md` | Reviewed all 4 worker deliverables, enforced fixes, authored AI disclosure updates and the Saturday morning atomic-commit & `<20m` execution runbook, and ran the final 4-tool offline gate. |

## Verification Results (Post-Final Edit)

- `./node_modules/.bin/tsc --noEmit`: **0 errors** (exit 0)
- `./node_modules/.bin/vitest run`: **120 / 120 passed** across **13 test files**
- `forge test --root contracts --use /tmp/solc-0.8.30 --offline`: **42 / 42 passed** (`41` unit/edge/fuzz × `1,000` runs + `1` stateful invariant suite verifying `4` invariants over `256` runs × `32` depth = `8,192` calls)
- `gitleaks dir . --redact --no-banner`: **0 leaks found**
- `./node_modules/.bin/tsx` `--dry-run` checks on `buy-assay-snapshot.ts`, `register-erc8004.ts`, `register-hcs14.ts`, `verify-guard-hashscan.ts`, and `buy-external-x402.ts`: **all 5 exited 0 offline**
