# Prompt 03 — S-Tier UI Motion, Transitions & Smart-Contract Security Audit Swarm

- **Date:** 2026-12-05 18:39–20:07 Warsaw (CET)
- **Agents / Models:** Antigravity native `/swarm` (`coordinator`, `ui-motion-auditor`, `ui-crafter`, `contract-sec-auditor`, `contract-fixer`, `qa-verifier`, `monitor`; `gemini-4-neon-xhigh`)
- **Scope:** Full frontend/motion/transition/a11y/web-perf audit + implementation across `src/web/*`, and smart-contract/backend security audit + TDD remediation across `contracts/**`, `src/{x402,server,mcp,snapshot,guard,agent,plugin,config}`, and `scripts/verify-guard-hashscan.ts`.

## Sanitized User Prompt

> invoke all frontend skills emil skills trnansiciton skilsl ot make our UI perefcct for demo animatiojns tranisntion /swarm det aoal to. invoke all skilsl and uadit all ui ellemtns react optimziations etc and also smart contracy etc

## Key Outcomes Verified

1. **UI, Motion, Transitions & A11y (`src/web/{page,styles,client-script}.ts`, `test/web.page.test.ts`, `docs/design/UI_DESIGN_PLAN.md`):**
   - Added synchronous `<head>` zero-FOUC theme init script before `<style>` and raised dark-mode APCA signal/focus tokens in both sRGB and Display P3 (`|Lc| >= 43`).
   - Upgraded 4-step Historical Replay Stepper with in-place `45ms` stagger cascade and status SVGs, synchronized Calibration Bench & Guard Simulator morphs (including preserved `.decision-icon-pair` cross-fade and oracle-floored `$10 cap` preset math), WAAPI reveal replacing `offsetWidth` reflows, CLS=0 skeletons, sticky headers, NumberFlow `.nf-sr` + no-cold-spin, memoized 30s polling, and keyboard/375px/992px ergonomics.
   - Verified in Headless Chromium (`1280x900` Daylight/Dark, `992x900`, `375x812`, `break-ui` worst-case): 0 console errors, 0 horizontal overflow, 0 tick collisions, 0 clipped tab labels.
2. **Smart Contracts, Security & Backend (`src/x402/*`, `src/server.ts`, `src/mcp/server.ts`, `src/snapshot/*`, `src/guard/client.ts`, `src/agent/clamp.ts`, `scripts/verify-guard-hashscan.ts`, `contracts/test/AssayGuard.t.sol`, `VERIFICATION.md`):**
   - Confirmed `AssayGuard.sol`, `TickMathMinimal.sol`, and `DeployAssayGuard.s.sol` clean on Critical & High; added 43rd Foundry test exercising `MAX_VOLUME_ENTRIES = 256` + coalescing.
   - Fixed 2 HIGH findings (multi-option x402 `accepts[]` spend-cap enforcement via `setSpendControls`/`registerPolicy`/`onBeforePaymentCreation`; fail-closed ENS signer verification on HTTP `/v1/verify`), 5 MEDIUM findings (Sourcify `foundry.toml` sorted remappings achieving bit-for-bit `22,060 === 22,060` bytecode match; primary-only `/supported` feePayer alignment; stale optional Supra `THIRD_STALE`; shared strict `SignedSnapshot` validator in `src/snapshot/validate.ts`; `$0.50` `DustTrade` + `amountHbar` parity on `/v1/check-trade`), and 5 LOW/hardening items.
3. **Verification Gate:** `tsc --noEmit` & `tsc -p tsconfig.json` exit `0`; `vitest run` **150/150** across 14 files; `forge test --root contracts --use /tmp/solc-0.8.30 --offline` **43/43** (4 invariants × 8,192 calls); `gitleaks` **0 leaks**.
