# Assay Verification Report

> **Status: Tested with properties checked — NOT formally verified.**
>
> `AssayGuard.sol` and Assay's off-chain price-integrity math are backed by unit tests, 1,000-run Foundry fuzz tests, 256-run stateful Foundry invariant tests (8,192 randomized calls), `fast-check` property tests, and a 10/10 empirically verified single-line mutation suite. No SMT / symbolic / formal proof (Halmos, Certora, Kontrol, hevm, or TLA+) has been run yet.

---

## 1. Environment & Reproducibility

- **Compiler:** `solc 0.8.30+commit.73712a01` pinned with `evm_version = "prague"` (Hedera Pectra Release 77; EIP-7702 disabled)
- **Foundry:** `forge 1.8.1-Homebrew` (`contracts/foundry.toml`: `optimizer = true`, `optimizer_runs = 200`, `fuzz.runs = 1000`, `invariant.runs = 256`, `invariant.depth = 32`)
- **Dependencies:** Zero external Solidity library dependencies required to compile or test (`AssayGuard.sol` is self-contained; tests use local mocks `MockOracle`, `MockPool`, `MockRouter`, `MockERC20`, `MockHTS` — **all contract tests run against mocked Chainlink/SaucerSwap/HTS dependencies**, not live Hedera RPC)
- **Commands:**
  - On-chain guard suite: `forge test --root contracts -vv` (or `pnpm test:contracts`)
  - Off-chain math property suite: `pnpm test` (`vitest run`)
  - Targeted Hedera fork profile (optional, live Mirror Node + FFI): `FOUNDRY_PROFILE=fork forge test --root contracts`

### Latest Recorded Contract Run

- `contracts/test/AssayGuard.t.sol` (`AssayGuardTest`): **42 passed, 0 failed** (35 deterministic unit/edge/audit tests + 7 fuzz tests × 1,000 runs = 7,000 fuzz executions)
- `contracts/test/AssayGuard.invariant.t.sol` (`AssayGuardInvariantTest`): **4 invariants passed, 0 failed** (256 runs × depth 32 = 8,192 handler calls, 0 handler reverts, 0 discards)
- Single-line mutation kill rate against `contracts/src/AssayGuard.sol`: **10 / 10 caught (100%)**
- Off-chain TypeScript suite (`pnpm test`): **180 passed, 0 failed** (16 test files, including adversarial security audit, `/agents` explorer, and one-shot guard swap regressions)

---

## 2. Core Properties Checked

| # | Property | On-Chain Enforcement (`AssayGuard.sol`) | On-Chain Tests (`contracts/test/`) | Off-Chain Property Tests (`test/snapshot.math.test.ts`) |
|---|---|---|---|---|
| **P1** | **Oracle liveness & bounds:** No `execute()` succeeds if either `HBAR/USD` or `USDC/USD` is stale (`> 90,000s` / 25h independently), `<= 0`, future-dated, reverting, or at/past aggregator `minAnswer`/`maxAnswer` (e.g. USDC `$1.05` cap). | `_readValidatedFeed` on both `hbarUsdFeed` and `usdcUsdFeed` independently; `staticcall` to `aggregator()` → `minAnswer()` / `maxAnswer()` | `test_execute_revertsStaleOracle_hbarFeedStale`, `test_execute_revertsStaleOracle_usdcFeedStale`, `test_execute_revertsStaleOracle_zeroNegativeFutureOrReverting`, `test_execute_revertsBoundHit_usdcAtMaxCap105`, `test_execute_revertsBoundHit_hbarAtMinOrMaxBound`, `testFuzz_stalenessAlwaysReverts`, `testFuzz_boundHitAlwaysReverts` | `computeOraclePriceUsdc` non-positive rejection; `evaluateVerdict` `STALE_ORACLE` & `BOUND_HIT` checks |
| **P2** | **Pool-unit normalization:** Oracle price in pool units is `HBAR/USD ÷ USDC/USD` (8 decimals), never raw `HBAR/USD`. | `_readOraclePrices` via `mulDiv(hbarUsd, 1e8, usdcUsd)` | `test_oraclePrice_computesHbarOverUsdcRatio` | `computeOraclePriceUsdc` (`divides HBAR/USD by USDC/USD to normalize into pool USDC units`) |
| **P3** | **Oracle–TWAP agreement:** No `execute()` succeeds when symmetric `gapBps(oraclePrice, twapPrice) > maxGapBps` or when `pool.observe([1800, 0])` fails. | `_readTwapPrice` (`try/catch` → `TwapUnavailable()`) + `computeGapBps` → `GapTooWide(uint16)` | `test_execute_revertsTwapUnavailable_whenObserveReverts`, `test_execute_revertsGapTooWide_threePercentShift`, `testFuzz_gapExceedingMaxAlwaysReverts`, `invariant_outputFloorGapAndZeroResidualAllowance` | `evaluateVerdict` `TWAP_UNAVAILABLE`, `GAP_WARN`, `GAP_HALT`; `evaluateTradeCheck` |
| **P4** | **Symmetric midpoint gap:** `gapBps(a, b) == gapBps(b, a)` for all positive prices, dividing by the midpoint `(a + b) / 2` (exact `floor(20_000 * |a - b| / (a + b))`) rather than an asymmetric reference denominator. | `computeGapBps` | `test_computeGapBps_isSymmetricAtBoundary`, `testFuzz_gapSymmetry` | `computeGapBps` (`property: symmetric, non-negative, and zero on equal inputs`, 300 `fast-check` runs) |
| **P5** | **Output floor protection:** Swap output and actual received token balance delta are never below `max(minOutQuote, oracleFloor)` for both directions; worked example holds exactly (`1,000 WHBAR` at `p = 0.05274889`, `f = 130 bps` → `52.063154 USDC`). | `computeOracleFloor`, `minOut = max(minOutQuote, oracleFloor)`, post-swap `amountOut >= minOut && received >= minOut` | `test_workedExample_1000WhbarAt005274889_floor130bps`, `test_workedExample_buyHbar_exactFloor`, `test_execute_usesMaxOfMinOutQuoteAndOracleFloor`, `test_execute_revertsSlippageExceeded_whenRouterReturnsLess`, `test_execute_revertsSlippageExceeded_whenRouterShortDelivers`, `testFuzz_floorMonotonicity`, `invariant_outputFloorGapAndZeroResidualAllowance` | `computeMinOutSellHbar`, `computeMinOutBuyHbar`, worked example exact check, `property: oracle floors are monotonic in amount, price, and floorBps` (250 `fast-check` runs) |
| **P6** | **True rolling 24-hour cap:** Rolling 24-hour USD volume never exceeds `maxDailyUsd`; trading across UTC midnight never resets the counter and per-trade value never exceeds `maxTradeUsd`. | `_pruneAndSum24h` + `_recordVolume` over `VolumeEntry[]` sliding window (`block.timestamp - entry.ts < 86_400`) | `test_execute_revertsSizeLimit_sellAndBuy`, `test_execute_revertsDailyLimit_acrossUtcMidnight`, `test_execute_revertsDustTradeToPreventVolumeHistoryGasDos`, `test_execute_enforcesMaxVolumeEntriesCapAndSameTimestampCoalescing`, `testFuzz_rolling24hCapNeverExceeded`, `invariant_rolling24hNeverExceedsCap` | Agent clamp tests (`test/agent.clamp.test.ts`) |
| **P7** | **Strict key separation & pause safety:** Only `operator` can `execute()`; only `operator` or `owner` can `pause()`; only `owner` can `unpause()`, `setLimits()`, `withdraw()`, or `associateTokens()`; no `execute()` succeeds while paused; reentrancy is blocked and router allowance always returns to `0`. | `onlyOwner`, `nonReentrant`, `paused` check, fixed immutable path `abi.encodePacked(tokenIn, poolFee, tokenOut)`, residual allowance reset | `test_execute_revertsNotOperator`, `test_pauseAndUnpause_accessControlAndExecutionBlock`, `test_setLimits_ownerOnlyAndValidation`, `test_withdraw_ownerOnlyAndValidation`, `test_associateTokens_ownerOnlyIdempotentAndRevertsOnError`, `test_execute_buildsFixedPathFromImmutables_sellAndBuy`, `test_execute_resetsResidualAllowanceToZero`, `test_execute_blocksReentrancy_evenFromAuthorizedOperator`, `invariant_pausedNeverExecutes`, `invariant_onlyOwnerChangesLimitsOrWithdraws`, `invariant_outputFloorGapAndZeroResidualAllowance` | — |
| **P8** | **Uniswap V3 negative tick floor & monotonicity:** Negative `tickCumulatives` deltas floor toward `-∞` (`OracleLibrary` convention), and `twapPriceUsdc8FromTick` decreases monotonically with tick without overflow across `[MIN_TICK, MAX_TICK]`. | `_readTwapPrice` + `TickMathMinimal.twapPriceUsdc8FromTick` | `test_twapRounding_negativeTickFloorsTowardNegInfinity`, `test_tickMath_matchesLiveSaucerSwapTicksAndExtremes`, `testFuzz_tickToPriceMonotonic` | `computeMeanTick` (`property: computeMeanTick always satisfies exact floor inequality`, 300 runs) and `tickToUsdPerHbar` monotonicity (200 runs) |

---

## 3. Deliberately Broken 1-Line Mutation Variants Table

Each mutation below was injected as a single-line defect into `contracts/src/AssayGuard.sol`, compiled with `solc 0.8.30`, run against the Foundry suite, confirmed **CAUGHT**, and reverted cleanly.

| ID | Deliberate 1-Line Bug | Risk If Uncaught | Exact Catching Test(s) | Result |
|---|---|---|---|---|
| **M1** | Replace rolling 24h expiry (`block.timestamp - entry.ts >= 86_400`) with UTC-day bucket reset (`entry.ts / 86_400 < block.timestamp / 86_400`) | Compromised agent spends `2 × maxDailyUsd` in 20 minutes across `23:50–00:10 UTC` | `test_execute_revertsDailyLimit_acrossUtcMidnight` | **CAUGHT** |
| **M2** | Divide gap by oracle price (`mulDiv(diff, 10_000, a)`) instead of midpoint (`mulDiv(diff, 20_000, a + b)`) | Asymmetric gap allows trades in one direction that would revert in the opposite direction | `testFuzz_gapSymmetry`, `test_computeGapBps_isSymmetricAtBoundary` | **CAUGHT** |
| **M3** | Omit staleness check on `usdcUsdFeed` (check `hbarUsdFeed` only) | Stale/frozen USDC/USD depeg quote silently corrupts `oraclePrice` | `testFuzz_stalenessAlwaysReverts`, `test_execute_revertsStaleOracle_usdcFeedStale` | **CAUGHT** |
| **M4** | Skip aggregator `maxAnswer` circuit-breaker check (`if (answer >= int256(maxAns)) revert BoundHit()`) | Trades continue on a pinned Chainlink feed (e.g. USDC capped at `$1.05`) | `testFuzz_boundHitAlwaysReverts`, `test_execute_revertsBoundHit_usdcAtMaxCap105`, `test_execute_revertsBoundHit_hbarAtMinOrMaxBound` | **CAUGHT** |
| **M5** | Drop `max(minOutQuote, oracleFloor)` and pass only `t.minOutQuote` | Compromised operator passes `minOutQuote = 0` and sandwiches the entire float | `test_execute_usesMaxOfMinOutQuoteAndOracleFloor`, `test_workedExample_1000WhbarAt005274889_floor130bps`, `test_execute_emitsTradeExecuted`, `invariant_outputFloorGapAndZeroResidualAllowance` | **CAUGHT** |
| **M6** | Truncate negative mean tick toward `0` instead of flooring toward `-∞` | Off-by-one tick on negative cumulative deltas shifts TWAP ~1 bps and diverges from Uniswap V3 `OracleLibrary` | `test_twapRounding_negativeTickFloorsTowardNegInfinity` | **CAUGHT** |
| **M7** | Remove `if (paused) revert IsPaused();` from `execute()` | Emergency pause fails to halt trading | `test_pauseAndUnpause_accessControlAndExecutionBlock`, `invariant_pausedNeverExecutes` | **CAUGHT** |
| **M8** | Remove `nonReentrant` modifier from `execute()` | Malicious/compromised swap callback re-enters `execute()` mid-swap | `test_execute_blocksReentrancy_evenFromAuthorizedOperator` | **CAUGHT** |
| **M9** | Set `oraclePrice = hbarUsd` instead of `mulDiv(hbarUsd, 1e8, usdcUsd)` | USDC depeg shifts pool price away from USD oracle without adjusting oracle denominator | `test_oraclePrice_computesHbarOverUsdcRatio` | **CAUGHT** |
| **M10** | Check only router return value `amountOut < minOut` and skip balance-delta check `received < minOut` | Dishonest or misbehaving router returns inflated `amountOut` while transferring fewer tokens | `test_execute_revertsSlippageExceeded_whenRouterShortDelivers` | **CAUGHT** |

---

## 4. Trust Assumptions

Following explicit-assumption engineering discipline, the properties above hold **only under these assumptions**:

1. **Mirror Node honesty (off-chain only):** Off-chain snapshot creation, historical replay (`/v1/verify/:id`), and transaction dry-runs (`/api/v1/contracts/call`) trust the configured Hedera Mirror Node to return accurate historical EVM state. On-chain swap safety does **not** trust the Mirror Node — `AssayGuard.execute()` re-reads Chainlink feeds and pool `observe()` directly on Hedera consensus state.
2. **Chainlink feed integrity & 4-of-9 proxy multisig non-malice:** `AssayGuard` assumes the Hedera Chainlink `HBAR/USD` and `USDC/USD` proxy contracts are not upgraded to malicious implementations by their 4-of-9 admin multisig, and that aggregator `minAnswer()`/`maxAnswer()` reflect real circuit-breaker bounds. If a feed freezes or hits a bound, the guard fails closed (`StaleOracle` / `BoundHit`).
3. **SaucerSwap V2 pool `0.0.3964804` observation cardinality & manipulation cost:** `AssayGuard` assumes the pool maintains at least 30 minutes (`1,800s`) of observation cardinality and that sustaining a 30-minute TWAP manipulation large enough to track a manipulated oracle is economically prohibitive relative to `maxDailyUsd`. If observation history is insufficient, `observe([1800, 0])` reverts and the guard fails closed with `TwapUnavailable()`.
4. **Hedera Token Service (`0x167`) & HTS ERC-20 facade semantics:** `AssayGuard` assumes WHBAR (`0.0.1456986`, 8 dec) and USDC (`0.0.456858`, 6 dec) are standard non-rebasing, non-fee-on-transfer HTS fungible tokens, that `associateToken` returns `22` (`SUCCESS`) or `194` (`TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT`), and that Hedera EVM executes `prague` opcodes without EIP-7702 delegation surprises.
5. **Key-separation operations:** `AssayGuard` assumes the `owner` key never touches the hot server. If the `operator` key is compromised, losses are strictly bounded by `maxTradeUsd`, rolling 24h `maxDailyUsd`, `maxGapBps`, `floorBps`, and the fixed WHBAR/USDC pair; the attacker cannot widen limits, unpause, or withdraw funds.
6. **SwapRouter `0.0.3949434` correctness:** `AssayGuard` relies on the immutable SaucerSwap V2 `SwapRouter` to execute `exactInput` safely on the guard-constructed path, while enforcing exact pre-swap approval, post-swap output balance delta `>= minOut`, and zero residual allowance.

---

## 5. What Is NOT Covered (Explicitly Out of Scope for Hackathon)

- **Formal verification of `AssayGuard.sol`:** No symbolic execution or theorem proving (**Halmos**, **Certora**, **Kontrol**, or **hevm**) has been completed. All on-chain assurances come from concrete unit tests, bounded fuzzing, stateful invariants, and mutation checks.
- **Formal model of the off-chain outbox & payment replay store:** No **TLA+** model has been written for the SQLite `used_payments` / HCS outbox crash-recovery state machine.
- **Live Hedera mainnet fork fuzzing:** Heavy fuzzing under `hashgraph/hedera-forking` hits public Mirror Node rate limits; fuzz/invariant tests run against local mocks. Real HTS `0x167` association and SaucerSwap V2 `exactInput` behavior must be verified via targeted testnet/mainnet deployments (`contracts/script/DeployAssayGuard.s.sol` and `contracts/script/TestnetGapRevertDemo.s.sol`) and `/api/v1/contracts/call` dry-runs before funding the mainnet float.
- **MEV / multi-block sandwich modeling:** The guard enforces an oracle floor (`floorBps = 130`) and `minOutQuote`, but does not model multi-block Hedera transaction ordering or private mempool economics.

Post-hackathon roadmap: add Halmos symbolic single-call proofs for `AssayGuard`, Certora/Kontrol invariants for rolling-window accounting, and a TLA+ specification for the SQLite-to-HCS outbox.
