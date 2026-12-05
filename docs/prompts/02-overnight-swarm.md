# Prompt 02b — Overnight Polishing & Submission Readiness Swarm

- **Date (Warsaw CET):** 2026-12-04 23:04–23:25 (Pass 1) & 2026-12-05 10:25–11:00 (Pass 2)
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
| `plugin-builder` | `src/plugin/index.ts`, `src/plugin/policy.ts`, `src/plugin/hook.ts`, `src/plugin/http.ts`, `src/plugin/snapshot-parse.ts`, `src/plugin/tools/assay-check.ts`, `scripts/buy-assay-snapshot.ts`, `test/plugin.policy.test.ts`, `test/plugin.tool.test.ts`, `test/plugin.hook.test.ts` | Pass 1: fail-closed `AssayPriceIntegrityPolicy` + `AssayCheckTool` (`toolType === 'query'`) + buyer CLI (`res.ok` check added in Pass 2). Pass 2: non-blocking `AssayAuditHook` (`AbstractHook` WeakMap timing, secret redaction, 100-entry ring buffer, `context.assayAudit`). Verifier caught ECDSA `v`-byte test flakiness in Pass 1 (`29/29` plugin tests passing). |
| `scripts-builder` | `scripts/register-erc8004.ts`, `scripts/register-hcs14.ts`, `scripts/verify-guard-hashscan.ts`, `scripts/buy-external-x402.ts`, `test/scripts.saturday.test.ts` | Pass 1 + Pass 2: pure builders + `--dry-run` CLIs using `@hiero-ledger/sdk` and `viem`/`zod`; Sourcify APIv2 (`POST /v2/verify/{chainId}/{address}`, `--creation-tx`, `--check-only`, `--no-poll`, `202` polling, `409 already_verified`, `--root contracts` `foundryCommand`); HOL `AgentRegistrationRequest` / HCS-11 profile with `HOL_API_KEY` handling; HTTP & abort guards. Standard JSON compiles cleanly under `solc v0.8.30+commit.73712a01` (`evmVersion: "prague"`, `optimizer.runs: 200`); `14/14` tests + `4` offline `--dry-run` checks pass. |
| `ui-craftsman` | `src/web/styles.ts`, `src/web/page.ts`, `src/web/client-script.ts`, `test/web.page.test.ts`, `docs/design/UI_DESIGN_PLAN.md` | Pass 1 + Pass 2: fixed 4 live browser findings; shipped NumberFlow rolling digits, live `#x402-price-pill` (`$0.01 USDC` / `$0.02 USDC surge`), 3-gate strip (`#gate-oracle`/`#gate-bounds`/`#gate-guard`), `.btn:disabled`/`aria-busy`/`.btn-label` preservation, Calibration Inspector, sliding controls, 4-step replay stepper, `/r/:id` banner, and standalone `Agent Kit v4 Policy` snippet. Verifier fixed `HederaAgentAPI` named import in Pass 1 (`9/9` passing, `0` banned patterns, `new Function(buildClientScript())` clean). |
| `submission-polisher` | `README.md`, `docs/SUBMISSION_AUDIT.md`, `docs/DEMO_SCRIPT.md` | Built weighted scorecard (`24.15/35` = `69.0%` baseline, `91.0%` projected post-Saturday), upgraded `README.md` with verbatim Pass 2 exports/snippets and live IDs (`0.0.10976821`, `0.0.10976874`, `0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd`, `https://assay.assayhbar.com`), and authored the 180s (`393` spoken words) demo script. Pass 2 verifier caught and got fixed: `--root contracts` & `src/AssayGuard.sol:AssayGuard` on `README.md:340`, `UI/UI fixes` typo in `docs/SUBMISSION_AUDIT.md:87`, and word count + verbatim Guard floor labels in `docs/DEMO_SCRIPT.md`. |
| `verifier` | `docs/ai-log.md`, `docs/prompts/02-overnight-swarm.md`, `docs/prompts/README.md`, `docs/MORNING_RUNBOOK.md` | Audited all 4 worker deliverables across Pass 1 & Pass 2, enforced fixes prior to sign-off, maintained AI disclosure & Saturday runbook sync, and executed final post-edit offline verification gates. |

## Pass 2 Continuation Scope (2026-12-05 Morning)

- **`plugin-builder`:** Added `AssayAuditHook` (`src/plugin/hook.ts`, `extends AbstractHook`) and `test/plugin.hook.test.ts` (`6` tests), exported cleanly from `src/plugin/index.ts` with zero `src/plugin/*` imports in `src/index.ts` or `src/server.ts`.
- **`scripts-builder`:** Targeted Sourcify APIv2 exact-match paths (`scripts/verify-guard-hashscan.ts`), HOL Registry Broker HCS-11 profile (`scripts/register-hcs14.ts`), and `buy-assay-snapshot.ts` HTTP status guard (`14/14` in `test/scripts.saturday.test.ts`).
- **`ui-craftsman`:** Added live `#x402-price-pill`, 3-gate preflight decision strip, `.btn:disabled` / `aria-busy` / `.btn-label` semantics, and standalone `Agent Kit v4 Policy` integration snippet (`9/9` in `test/web.page.test.ts`).
- **`submission-polisher` & `verifier`:** Synced `README.md`, `docs/SUBMISSION_AUDIT.md`, `docs/DEMO_SCRIPT.md`, `docs/ai-log.md`, `docs/prompts/02-overnight-swarm.md`, and `docs/MORNING_RUNBOOK.md`.

## Verification Results (Post-Final Edit)

- `./node_modules/.bin/tsc --noEmit`: **0 errors** (exit 0)
- `./node_modules/.bin/vitest run`: **132 / 132 passed** across **14 test files**
- `forge test --root contracts --use /tmp/solc-0.8.30 --offline`: **42 / 42 passed** (`41` unit/edge/fuzz × `1,000` runs + `1` stateful invariant suite verifying `4` invariants over `256` runs × `32` depth = `8,192` calls)
- `gitleaks dir . --redact --no-banner`: **0 leaks found**
- `src/web/` static scan + `new Function(buildClientScript())`: **0 banned literals/glyphs** (`CLEAN_WEB`, `JS_OK`)
- `./node_modules/.bin/tsx` `--dry-run` checks on `buy-assay-snapshot.ts`, `register-erc8004.ts`, `register-hcs14.ts`, `verify-guard-hashscan.ts`, and `buy-external-x402.ts`: **all 5 exited 0 offline**
