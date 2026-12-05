// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TestBase} from "./TestBase.sol";
import {AssayGuard} from "../src/AssayGuard.sol";
import {IAssayGuard} from "../src/interfaces/IAssayGuard.sol";
import {TickMathMinimal} from "../src/libraries/TickMathMinimal.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockPool} from "../src/mocks/MockPool.sol";
import {MockRouter} from "../src/mocks/MockRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockHTS} from "../src/mocks/MockHTS.sol";

contract AssayGuardTest is TestBase {
    address internal constant OWNER = address(0xA11CE);
    address internal constant OPERATOR = address(0xB0B);
    address internal constant STRANGER = address(0xCAFE);
    address internal constant TREASURY = address(0xD00D);

    uint24 internal constant POOL_FEE = 1500;
    uint32 internal constant TWAP_WINDOW = 1800;

    // Live-calibrated reference values:
    // HBAR/USD = $0.05274889 (5_274_889), USDC/USD = $1.00000000 (100_000_000)
    // Tick 75478 -> 100 / 1.0001^75478 = 0.05274677 (gap vs 0.05274889 = 0 bps)
    int256 internal constant INITIAL_HBAR_USD = 5_274_889;
    int256 internal constant INITIAL_USDC_USD = 100_000_000;
    int192 internal constant HBAR_MIN_ANSWER = 100_000; // $0.001
    int192 internal constant HBAR_MAX_ANSWER = 10_000_000_000; // $100.00
    int192 internal constant USDC_MIN_ANSWER = 95_000_000; // $0.95
    int192 internal constant USDC_MAX_ANSWER = 105_000_000; // $1.05 (real Hedera Chainlink cap!)
    int24 internal constant INITIAL_TICK = 75478;

    uint256 internal constant MAX_TRADE_USD = 10e8; // $10
    uint256 internal constant MAX_DAILY_USD = 30e8; // $30
    uint16 internal constant MAX_GAP_BPS = 150;
    uint16 internal constant FLOOR_BPS = 130;

    // 2026-12-04 23:50:00 UTC (10 minutes before UTC midnight)
    uint256 internal constant START_TS = 1_796_428_200;

    MockERC20 internal whbar;
    MockERC20 internal usdc;
    MockOracle internal hbarFeed;
    MockOracle internal usdcFeed;
    MockPool internal pool;
    MockRouter internal router;
    MockHTS internal hts;
    AssayGuard internal guard;

    function setUp() public {
        vm.warp(START_TS);

        whbar = new MockERC20("Wrapped HBAR", "WHBAR", 8);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        hbarFeed = new MockOracle(8, INITIAL_HBAR_USD, HBAR_MIN_ANSWER, HBAR_MAX_ANSWER);
        usdcFeed = new MockOracle(8, INITIAL_USDC_USD, USDC_MIN_ANSWER, USDC_MAX_ANSWER);
        pool = new MockPool(address(usdc), address(whbar), INITIAL_TICK);
        router = new MockRouter();
        hts = new MockHTS();

        guard = new AssayGuard(_defaultParams());

        // Fund guard trading float and router liquidity
        whbar.mint(address(guard), 1_000_000e8);
        usdc.mint(address(guard), 100_000e6);
        whbar.mint(address(router), 10_000_000e8);
        usdc.mint(address(router), 1_000_000e6);
    }

    function _defaultParams() internal view returns (IAssayGuard.GuardInitParams memory) {
        return IAssayGuard.GuardInitParams({
            owner: OWNER,
            operator: OPERATOR,
            router: address(router),
            pool: address(pool),
            whbar: address(whbar),
            usdc: address(usdc),
            poolFee: POOL_FEE,
            hbarUsdFeed: address(hbarFeed),
            usdcUsdFeed: address(usdcFeed),
            twapWindow: TWAP_WINDOW,
            htsAddress: address(hts),
            maxTradeUsd: MAX_TRADE_USD,
            maxDailyUsd: MAX_DAILY_USD,
            maxGapBps: MAX_GAP_BPS,
            floorBps: FLOOR_BPS
        });
    }

    function _validSellTrade(uint256 amountWhbar) internal view returns (IAssayGuard.Trade memory) {
        return IAssayGuard.Trade({
            sellHbar: true,
            amountIn: amountWhbar,
            minOutQuote: 0,
            deadline: block.timestamp + 60
        });
    }

    function _validBuyTrade(uint256 amountUsdc) internal view returns (IAssayGuard.Trade memory) {
        return IAssayGuard.Trade({
            sellHbar: false,
            amountIn: amountUsdc,
            minOutQuote: 0,
            deadline: block.timestamp + 60
        });
    }

    // =========================================================================
    // 1. Constructor & Admin Tests
    // =========================================================================

    function test_constructor_setsImmutablesAndLimits() public view {
        assertEq(guard.owner(), OWNER, "owner mismatch");
        assertEq(guard.operator(), OPERATOR, "operator mismatch");
        assertEq(guard.router(), address(router), "router mismatch");
        assertEq(guard.pool(), address(pool), "pool mismatch");
        assertEq(guard.whbar(), address(whbar), "whbar mismatch");
        assertEq(guard.usdc(), address(usdc), "usdc mismatch");
        assertEq(uint256(guard.poolFee()), uint256(POOL_FEE), "poolFee mismatch");
        assertEq(guard.hbarUsdFeed(), address(hbarFeed), "hbarFeed mismatch");
        assertEq(guard.usdcUsdFeed(), address(usdcFeed), "usdcFeed mismatch");
        assertEq(uint256(guard.twapWindow()), uint256(TWAP_WINDOW), "twapWindow mismatch");
        assertEq(guard.htsAddress(), address(hts), "htsAddress mismatch");
        assertEq(guard.maxTradeUsd(), MAX_TRADE_USD, "maxTradeUsd mismatch");
        assertEq(guard.maxDailyUsd(), MAX_DAILY_USD, "maxDailyUsd mismatch");
        assertEq(uint256(guard.maxGapBps()), uint256(MAX_GAP_BPS), "maxGapBps mismatch");
        assertEq(uint256(guard.floorBps()), uint256(FLOOR_BPS), "floorBps mismatch");
        assertFalse(guard.paused(), "should start unpaused");
    }

    function test_constructor_revertsInvalidConfig() public {
        IAssayGuard.GuardInitParams memory p = _defaultParams();
        p.owner = address(0);
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        p = _defaultParams();
        p.whbar = p.usdc;
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        p = _defaultParams();
        p.poolFee = 0;
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        p = _defaultParams();
        p.twapWindow = 0;
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        p = _defaultParams();
        p.maxTradeUsd = 31e8; // > maxDailyUsd
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        p = _defaultParams();
        p.maxGapBps = 1001; // > 1000 cap
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        p = _defaultParams();
        p.floorBps = 1001; // > 1000 cap
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);
    }

    function test_execute_revertsNotOperator() public {
        IAssayGuard.Trade memory t = _validSellTrade(100e8);

        vm.prank(STRANGER);
        vm.expectRevert(IAssayGuard.NotOperator.selector);
        guard.execute(t);

        vm.prank(OWNER);
        vm.expectRevert(IAssayGuard.NotOperator.selector);
        guard.execute(t);
    }

    function test_pauseAndUnpause_accessControlAndExecutionBlock() public {
        // Stranger cannot pause
        vm.prank(STRANGER);
        vm.expectRevert(IAssayGuard.NotAuthorized.selector);
        guard.pause();

        // Operator can pause
        vm.prank(OPERATOR);
        vm.expectEmit(true, false, false, false, address(guard));
        emit IAssayGuard.Paused(OPERATOR);
        guard.pause();
        assertTrue(guard.paused(), "should be paused");

        // Execution blocked while paused
        IAssayGuard.Trade memory t = _validSellTrade(100e8);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.IsPaused.selector);
        guard.execute(t);

        // Operator cannot unpause
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.unpause();

        // Stranger cannot unpause
        vm.prank(STRANGER);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.unpause();

        // Owner can unpause
        vm.prank(OWNER);
        vm.expectEmit(true, false, false, false, address(guard));
        emit IAssayGuard.Unpaused(OWNER);
        guard.unpause();
        assertFalse(guard.paused(), "should be unpaused");

        // Owner can also pause directly
        vm.prank(OWNER);
        guard.pause();
        assertTrue(guard.paused(), "owner pause failed");

        vm.prank(OWNER);
        guard.unpause();

        // Execution resumes after unpause
        vm.prank(OPERATOR);
        uint256 out = guard.execute(t);
        assertGt(out, 0, "trade should execute after unpause");
    }

    function test_setLimits_ownerOnlyAndValidation() public {
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.setLimits(20e8, 60e8, 150, 130);

        vm.prank(STRANGER);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.setLimits(20e8, 60e8, 150, 130);

        vm.startPrank(OWNER);
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.setLimits(0, 60e8, 150, 130);

        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.setLimits(61e8, 60e8, 150, 130);

        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.setLimits(20e8, 60e8, 0, 130);

        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.setLimits(20e8, 60e8, 1001, 130);

        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.setLimits(20e8, 60e8, 150, 1001);

        vm.expectEmit(false, false, false, true, address(guard));
        emit IAssayGuard.LimitsUpdated(25e8, 100e8, 200, 100);
        guard.setLimits(25e8, 100e8, 200, 100);
        vm.stopPrank();

        assertEq(guard.maxTradeUsd(), 25e8, "maxTradeUsd not updated");
        assertEq(guard.maxDailyUsd(), 100e8, "maxDailyUsd not updated");
        assertEq(uint256(guard.maxGapBps()), 200, "maxGapBps not updated");
        assertEq(uint256(guard.floorBps()), 100, "floorBps not updated");
    }

    function test_withdraw_ownerOnlyAndValidation() public {
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.withdraw(address(usdc), 10e6, TREASURY);

        vm.prank(STRANGER);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.withdraw(address(usdc), 10e6, TREASURY);

        vm.startPrank(OWNER);
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.withdraw(address(0), 10e6, TREASURY);

        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        guard.withdraw(address(usdc), 10e6, address(0));

        vm.expectRevert(IAssayGuard.ZeroAmount.selector);
        guard.withdraw(address(usdc), 0, TREASURY);

        uint256 beforeBal = usdc.balanceOf(TREASURY);
        vm.expectEmit(true, true, false, true, address(guard));
        emit IAssayGuard.Withdrawn(address(usdc), 500e6, TREASURY);
        guard.withdraw(address(usdc), 500e6, TREASURY);
        vm.stopPrank();

        assertEq(usdc.balanceOf(TREASURY) - beforeBal, 500e6, "withdraw transfer mismatch");
    }

    function test_associateTokens_ownerOnlyIdempotentAndRevertsOnError() public {
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.NotOwner.selector);
        guard.associateTokens();

        // First call: HTS returns 22 (SUCCESS)
        vm.prank(OWNER);
        guard.associateTokens();
        assertTrue(hts.associated(address(guard), address(whbar)), "whbar not associated");
        assertTrue(hts.associated(address(guard), address(usdc)), "usdc not associated");

        // Second call: HTS returns 194 (TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT) -> idempotent success
        vm.prank(OWNER);
        guard.associateTokens();

        // Failure response code reverts with HtsAssociationFailed(code)
        hts.setForcedResponseCode(167, true);
        vm.prank(OWNER);
        vm.expectRevert(abi.encodeWithSelector(IAssayGuard.HtsAssociationFailed.selector, int64(167)));
        guard.associateTokens();
    }

    // =========================================================================
    // 2. Check 1 & 2: Amount, Deadline, Fixed Path
    // =========================================================================

    function test_execute_revertsZeroAmount() public {
        IAssayGuard.Trade memory t = _validSellTrade(0);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.ZeroAmount.selector);
        guard.execute(t);
    }

    function test_execute_revertsExpired_pastAndTooFarAhead() public {
        IAssayGuard.Trade memory past = IAssayGuard.Trade({
            sellHbar: true,
            amountIn: 100e8,
            minOutQuote: 0,
            deadline: block.timestamp - 1
        });
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.Expired.selector);
        guard.execute(past);

        IAssayGuard.Trade memory tooFar = IAssayGuard.Trade({
            sellHbar: true,
            amountIn: 100e8,
            minOutQuote: 0,
            deadline: block.timestamp + 121
        });
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.Expired.selector);
        guard.execute(tooFar);

        // Exact boundary +120s must succeed
        IAssayGuard.Trade memory exactBoundary = IAssayGuard.Trade({
            sellHbar: true,
            amountIn: 100e8,
            minOutQuote: 0,
            deadline: block.timestamp + 120
        });
        vm.prank(OPERATOR);
        uint256 out = guard.execute(exactBoundary);
        assertGt(out, 0, "exact +120s deadline should succeed");
    }

    function test_execute_buildsFixedPathFromImmutables_sellAndBuy() public {
        // Sell HBAR: WHBAR -> fee 1500 -> USDC
        vm.prank(OPERATOR);
        guard.execute(_validSellTrade(100e8));
        bytes memory expectedSellPath = abi.encodePacked(address(whbar), POOL_FEE, address(usdc));
        assertEq(router.lastPath(), expectedSellPath, "sell path mismatch");
        assertEq(router.lastRecipient(), address(guard), "recipient must be guard");
        assertEq(whbar.allowance(address(guard), address(router)), 0, "whbar allowance not zeroed");

        // Buy HBAR: USDC -> fee 1500 -> WHBAR
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(5e6));
        bytes memory expectedBuyPath = abi.encodePacked(address(usdc), POOL_FEE, address(whbar));
        assertEq(router.lastPath(), expectedBuyPath, "buy path mismatch");
        assertEq(usdc.allowance(address(guard), address(router)), 0, "usdc allowance not zeroed");
    }

    // =========================================================================
    // 3. Check 3: Independent Chainlink Staleness, Validity, Bounds, Ratio
    // =========================================================================

    function test_execute_revertsStaleOracle_hbarFeedStale() public {
        // HBAR stale by 1 second past 25h (90_001s); USDC still fresh
        hbarFeed.setPrice(INITIAL_HBAR_USD, block.timestamp - 90_001);
        usdcFeed.setPrice(INITIAL_USDC_USD, block.timestamp);

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));

        // Exact 90_000s boundary must succeed
        hbarFeed.setPrice(INITIAL_HBAR_USD, block.timestamp - 90_000);
        vm.prank(OPERATOR);
        uint256 out = guard.execute(_validSellTrade(100e8));
        assertGt(out, 0, "exact 25h HBAR age should succeed");
    }

    function test_execute_revertsStaleOracle_usdcFeedStale() public {
        // HBAR is fresh; USDC is stale past 25h (catches missing USDC staleness check!)
        hbarFeed.setPrice(INITIAL_HBAR_USD, block.timestamp);
        usdcFeed.setPrice(INITIAL_USDC_USD, block.timestamp - 90_001);

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_execute_revertsStaleOracle_zeroNegativeFutureOrReverting() public {
        // Zero answer on HBAR
        hbarFeed.setPrice(0, block.timestamp);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));

        // Negative answer on USDC
        hbarFeed.setPrice(INITIAL_HBAR_USD, block.timestamp);
        usdcFeed.setPrice(-1, block.timestamp);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));

        // Future updatedAt timestamp
        usdcFeed.setPrice(INITIAL_USDC_USD, block.timestamp + 1);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));

        // Feed call reverts
        usdcFeed.setPrice(INITIAL_USDC_USD, block.timestamp);
        hbarFeed.setShouldRevert(true);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_execute_revertsBoundHit_usdcAtMaxCap105() public {
        // Hedera mainnet Chainlink USDC/USD caps at $1.05 (105_000_000)
        usdcFeed.setPrice(105_000_000, block.timestamp);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.BoundHit.selector);
        guard.execute(_validSellTrade(100e8));

        // USDC at minAnswer ($0.95)
        usdcFeed.setPrice(95_000_000, block.timestamp);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.BoundHit.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_execute_revertsBoundHit_hbarAtMinOrMaxBound() public {
        hbarFeed.setPrice(HBAR_MIN_ANSWER, block.timestamp);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.BoundHit.selector);
        guard.execute(_validSellTrade(100e8));

        hbarFeed.setPrice(HBAR_MAX_ANSWER, block.timestamp);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.BoundHit.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_oraclePrice_computesHbarOverUsdcRatio() public {
        // HBAR = $0.05274889, USDC = $0.99500000 -> 5_274_889 * 1e8 / 99_500_000 = 5_301_395
        usdcFeed.setPrice(99_500_000, block.timestamp);
        (uint256 oraclePrice, uint256 hbarUsd, uint256 usdcUsd) = guard.previewOraclePrice();
        assertEq(hbarUsd, 5_274_889, "hbarUsd mismatch");
        assertEq(usdcUsd, 99_500_000, "usdcUsd mismatch");
        assertEq(oraclePrice, 5_301_395, "oracle ratio HBAR/USDC mismatch");
    }

    // =========================================================================
    // 4. Check 4: Per-Trade Size Limit & True Rolling 24h Cap Across Midnight
    // =========================================================================

    function test_execute_revertsSizeLimit_sellAndBuy() public {
        // $10.01 worth of WHBAR (~189.77 WHBAR at $0.05274889) -> SizeLimit
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.SizeLimit.selector);
        guard.execute(_validSellTrade(200e8)); // ~$10.55 > $10

        // $10.01 USDC -> SizeLimit
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.SizeLimit.selector);
        guard.execute(_validBuyTrade(10_010_000)); // $10.01 > $10
    }

    function test_execute_revertsDailyLimit_acrossUtcMidnight() public {
        // START_TS is 2026-12-04 23:50:00 UTC. Execute 3 trades of $10 USDC = $30 (hits maxDailyUsd).
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(10e6)); // t = 23:50:00 UTC ($10)

        vm.warp(START_TS + 120); // 23:52:00 UTC
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(10e6)); // $20

        vm.warp(START_TS + 240); // 23:54:00 UTC
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(10e6)); // $30
        assertEq(guard.rolling24hVolumeUsd(), 30e8, "rolling24h should equal $30");

        // Cross UTC midnight to 2026-12-05 00:05:00 UTC (START_TS + 900s).
        // A naive UTC-day bucket counter would reset to 0 and let another $30 through!
        vm.warp(START_TS + 900);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.DailyLimit.selector);
        guard.execute(_validBuyTrade(1e6)); // even $1 must fail!

        // 1 second before the first $10 entry expires (START_TS + 86_399s): still $30 -> must revert!
        vm.warp(START_TS + 86_399);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.DailyLimit.selector);
        guard.execute(_validBuyTrade(1e6));

        // Exactly 86,400 seconds after first trade: first $10 expires and is pruned -> $10 trade succeeds!
        vm.warp(START_TS + 86_400);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);
        vm.prank(OPERATOR);
        uint256 out = guard.execute(_validBuyTrade(10e6));
        assertGt(out, 0, "trade after rolling 24h expiry should succeed");
        assertEq(guard.rolling24hVolumeUsd(), 30e8, "rolling24h should be $30 again");
        assertEq(guard.activeVolumeEntryCount(), 3, "expired entry should be pruned");
    }

    // =========================================================================
    // 5. Check 5: TWAP Unavailable, Negative Tick Rounding, Symmetric Gap
    // =========================================================================

    function test_execute_revertsTwapUnavailable_whenObserveReverts() public {
        pool.setShouldRevertObserve(true);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.TwapUnavailable.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_twapRounding_negativeTickFloorsTowardNegInfinity() public {
        // delta = -1 over 1800s: truncating toward zero gives 0, floor toward -inf gives -1
        pool.setRawTickCumulatives(100, 99);
        (int24 meanTick, uint256 twapPrice) = guard.previewTwapPrice();
        assertEq(meanTick, int24(-1), "delta -1 must floor to tick -1");
        assertEq(twapPrice, TickMathMinimal.twapPriceUsdc8FromTick(-1), "price mismatch for tick -1");

        // delta = -1800 over 1800s: exact division -> -1 (no extra decrement)
        pool.setRawTickCumulatives(1800, 0);
        (meanTick,) = guard.previewTwapPrice();
        assertEq(meanTick, int24(-1), "delta -1800 must equal tick -1");

        // delta = -1801 over 1800s: floor toward -inf gives -2
        pool.setRawTickCumulatives(1801, 0);
        (meanTick,) = guard.previewTwapPrice();
        assertEq(meanTick, int24(-2), "delta -1801 must floor to tick -2");

        // delta = +1801 over 1800s: floor toward -inf gives +1
        pool.setRawTickCumulatives(0, 1801);
        (meanTick,) = guard.previewTwapPrice();
        assertEq(meanTick, int24(1), "delta +1801 must floor to tick +1");
    }

    function test_tickMath_matchesLiveSaucerSwapTicksAndExtremes() public pure {
        // Live SaucerSwap pool 0.0.3964804 ticks
        assertEq(TickMathMinimal.twapPriceUsdc8FromTick(75490), 5_268_353, "tick 75490 price");
        assertEq(TickMathMinimal.twapPriceUsdc8FromTick(76168), 4_923_015, "tick 76168 price");
        assertEq(TickMathMinimal.twapPriceUsdc8FromTick(0), 10_000_000_000, "tick 0 = $100.00");
        assertEq(TickMathMinimal.twapPriceUsdc8FromTick(-1), 10_000_999_999, "tick -1");
        assertEq(TickMathMinimal.twapPriceUsdc8FromTick(1), 9_999_000_099, "tick +1");
        assertEq(TickMathMinimal.twapPriceUsdc8FromTick(TickMathMinimal.MAX_TICK), 0, "max tick = 0");
        assertGt(TickMathMinimal.twapPriceUsdc8FromTick(TickMathMinimal.MIN_TICK), 1e40, "min tick large");
    }

    function test_execute_revertsGapTooWide_threePercentShift() public {
        // Shift mock oracle +3% above pool TWAP (exact testnet GapTooWide demo scenario)
        int256 shifted = (INITIAL_HBAR_USD * 103) / 100; // 5_433_135
        hbarFeed.setPriceNow(shifted);

        (, uint256 twapPrice) = guard.previewTwapPrice();
        uint256 expectedGap = guard.computeGapBps(uint256(shifted), twapPrice);
        assertGt(expectedGap, MAX_GAP_BPS, "3% shift must exceed 150 bps");

        vm.prank(OPERATOR);
        vm.expectRevert(abi.encodeWithSelector(IAssayGuard.GapTooWide.selector, uint16(expectedGap)));
        guard.execute(_validSellTrade(100e8));
    }

    function test_computeGapBps_isSymmetricAtBoundary() public view {
        uint256 g1 = guard.computeGapBps(10_150, 10_000);
        uint256 g2 = guard.computeGapBps(10_000, 10_150);
        assertEq(g1, g2, "gap must be symmetric");
        // 20_000 * 150 / 20_150 = 148 bps (asymmetric /a would give 147 vs 150!)
        assertEq(g1, 148, "midpoint gap value mismatch");
    }

    // =========================================================================
    // 6. Check 6: Worked Example & max(minOutQuote, oracleFloor)
    // =========================================================================

    function test_workedExample_1000WhbarAt005274889_floor130bps() public {
        // Exact spec worked example: 1,000 WHBAR at p = 0.05274889 with f = 130 bps -> 52.063154 USDC
        uint256 floorSell = guard.computeOracleFloor(true, 1_000e8, 5_274_889, 130);
        assertEq(floorSell, 52_063_154, "worked example sell floor mismatch");

        // Raise limits temporarily so the $52.75 worked-example trade executes end-to-end
        vm.prank(OWNER);
        guard.setLimits(100e8, 200e8, MAX_GAP_BPS, FLOOR_BPS);

        vm.prank(OPERATOR);
        uint256 amountOut = guard.execute(_validSellTrade(1_000e8));
        assertEq(router.lastAmountOutMinimum(), 52_063_154, "router minOut != worked example floor");
        assertGe(amountOut, 52_063_154, "amountOut below worked example floor");
    }

    function test_workedExample_buyHbar_exactFloor() public view {
        // $52.748890 USDC at p = 0.05274889 with f = 130 bps -> 987.00000000 WHBAR
        uint256 floorBuy = guard.computeOracleFloor(false, 52_748_890, 5_274_889, 130);
        assertEq(floorBuy, 987e8, "worked example buy floor mismatch");
    }

    function test_execute_usesMaxOfMinOutQuoteAndOracleFloor() public {
        uint256 amountIn = 100e8; // ~$5.27 WHBAR
        uint256 oracleFloor = guard.computeOracleFloor(true, amountIn, uint256(INITIAL_HBAR_USD), FLOOR_BPS);

        // Case A: minOutQuote < oracleFloor -> oracleFloor wins
        IAssayGuard.Trade memory lowQuote = IAssayGuard.Trade({
            sellHbar: true,
            amountIn: amountIn,
            minOutQuote: oracleFloor - 100_000,
            deadline: block.timestamp + 60
        });
        vm.prank(OPERATOR);
        guard.execute(lowQuote);
        assertEq(router.lastAmountOutMinimum(), oracleFloor, "oracleFloor must win when larger");

        // Case B: minOutQuote > oracleFloor -> minOutQuote wins
        uint256 higherQuote = oracleFloor + 50_000;
        IAssayGuard.Trade memory highQuote = IAssayGuard.Trade({
            sellHbar: true,
            amountIn: amountIn,
            minOutQuote: higherQuote,
            deadline: block.timestamp + 60
        });
        vm.prank(OPERATOR);
        guard.execute(highQuote);
        assertEq(router.lastAmountOutMinimum(), higherQuote, "minOutQuote must win when larger");
    }

    // =========================================================================
    // 7. Check 7: Slippage, Balance Delta, Residual Allowance, Events, Reentrancy
    // =========================================================================

    function test_execute_revertsSlippageExceeded_whenRouterReturnsLess() public {
        uint256 amountIn = 100e8;
        uint256 oracleFloor = guard.computeOracleFloor(true, amountIn, uint256(INITIAL_HBAR_USD), FLOOR_BPS);

        router.setBypassMinOutCheck(true);
        router.setFixedAmountOut(oracleFloor - 1, true);

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.SlippageExceeded.selector);
        guard.execute(_validSellTrade(amountIn));
    }

    function test_execute_revertsSlippageExceeded_whenRouterShortDelivers() public {
        // Router claims amountOut == minOut, but transfers minOut - 1 actual tokens
        router.setShortDeliver(true);

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.SlippageExceeded.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_execute_resetsResidualAllowanceToZero() public {
        router.setLeaveResidualAllowance(true);

        vm.prank(OPERATOR);
        guard.execute(_validSellTrade(100e8));
        assertEq(whbar.allowance(address(guard), address(router)), 0, "residual allowance not cleared");
    }

    function test_execute_emitsTradeExecuted() public {
        uint256 amountIn = 100e8;
        uint256 oraclePrice = uint256(INITIAL_HBAR_USD);
        (, uint256 twapPrice) = guard.previewTwapPrice();
        uint16 expectedGap = uint16(guard.computeGapBps(oraclePrice, twapPrice));
        uint256 expectedOut = guard.computeOracleFloor(true, amountIn, oraclePrice, FLOOR_BPS);

        vm.prank(OPERATOR);
        vm.expectEmit(false, false, false, true, address(guard));
        emit IAssayGuard.TradeExecuted(true, amountIn, expectedOut, oraclePrice, twapPrice, expectedGap);
        guard.execute(_validSellTrade(amountIn));
    }

    function test_execute_blocksReentrancy_evenFromAuthorizedOperator() public {
        // Deploy a guard whose operator IS the malicious router so only nonReentrant can stop reentry
        IAssayGuard.GuardInitParams memory p = _defaultParams();
        p.operator = address(router);
        AssayGuard reentrantGuard = new AssayGuard(p);
        whbar.mint(address(reentrantGuard), 10_000e8);
        usdc.mint(address(reentrantGuard), 10_000e6);

        IAssayGuard.Trade memory trade = _validSellTrade(50e8);
        router.configureReentrancy(address(reentrantGuard), trade, true);

        vm.prank(address(router));
        vm.expectRevert(IAssayGuard.Reentrancy.selector);
        reentrantGuard.execute(trade);
    }

    // =========================================================================
    // 8. Fuzz Tests (1,000 runs per foundry.toml)
    // =========================================================================

    function testFuzz_gapSymmetry(uint256 a, uint256 b) public view {
        a = bound(a, 1, 1e30);
        b = bound(b, 1, 1e30);
        uint256 ab = guard.computeGapBps(a, b);
        uint256 ba = guard.computeGapBps(b, a);
        assertEq(ab, ba, "gap not symmetric");
        assertLt(ab, 20_000, "gap must fit below 20_000 bps");
    }

    function testFuzz_floorMonotonicity(bool sellHbar, uint256 amountIn, uint256 oraclePrice, uint16 f1, uint16 f2)
        public
        view
    {
        amountIn = bound(amountIn, 1, 1e18);
        oraclePrice = bound(oraclePrice, 1e4, 1e14);
        f1 = uint16(bound(f1, 0, 1000));
        f2 = uint16(bound(f2, f1, 1000));

        uint256 floorLoose = guard.computeOracleFloor(sellHbar, amountIn, oraclePrice, f2);
        uint256 floorTight = guard.computeOracleFloor(sellHbar, amountIn, oraclePrice, f1);
        assertGe(floorTight, floorLoose, "tighter floorBps must yield >= minOut");

        uint256 floorLargerAmount = guard.computeOracleFloor(sellHbar, amountIn + 1e6, oraclePrice, f1);
        assertGe(floorLargerAmount, floorTight, "larger amountIn must yield >= minOut");
    }

    function testFuzz_stalenessAlwaysReverts(bool staleUsdc, uint256 age) public {
        age = bound(age, 90_001, 365 days);
        vm.warp(START_TS + age + 100);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);

        if (staleUsdc) {
            usdcFeed.setPrice(INITIAL_USDC_USD, block.timestamp - age);
        } else {
            hbarFeed.setPrice(INITIAL_HBAR_USD, block.timestamp - age);
        }

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function testFuzz_boundHitAlwaysReverts(bool onUsdc, bool hitMax, uint256 delta) public {
        delta = bound(delta, 0, 10_000_000);
        if (onUsdc) {
            int256 badAnswer = hitMax
                ? int256(USDC_MAX_ANSWER) + int256(delta)
                : int256(USDC_MIN_ANSWER) - int256(bound(delta, 0, uint256(int256(USDC_MIN_ANSWER) - 1)));
            usdcFeed.setPriceNow(badAnswer);
        } else {
            int256 badAnswer = hitMax
                ? int256(HBAR_MAX_ANSWER) + int256(delta)
                : int256(HBAR_MIN_ANSWER) - int256(bound(delta, 0, uint256(int256(HBAR_MIN_ANSWER) - 1)));
            hbarFeed.setPriceNow(badAnswer);
        }

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.BoundHit.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function testFuzz_gapExceedingMaxAlwaysReverts(int24 tick, uint256 shiftBps, bool shiftUp) public {
        tick = int24(boundInt(tick, 40_000, 120_000));
        shiftBps = bound(shiftBps, 160, 3_000); // safely above 150 bps maxGapBps

        pool.setTick(tick);
        uint256 twapPrice = TickMathMinimal.twapPriceUsdc8FromTick(tick);
        vm.assume(twapPrice > 100_000);

        uint256 shiftedOracle = shiftUp
            ? (twapPrice * (10_000 + shiftBps)) / 10_000
            : (twapPrice * (10_000 - shiftBps)) / 10_000;
        vm.assume(shiftedOracle > uint256(int256(HBAR_MIN_ANSWER)));
        vm.assume(shiftedOracle < uint256(int256(HBAR_MAX_ANSWER)));

        uint256 actualGap = guard.computeGapBps(shiftedOracle, twapPrice);
        vm.assume(actualGap > MAX_GAP_BPS);

        hbarFeed.setPriceNow(int256(shiftedOracle));

        vm.prank(OPERATOR);
        vm.expectRevert(abi.encodeWithSelector(IAssayGuard.GapTooWide.selector, uint16(actualGap)));
        guard.execute(_validBuyTrade(1e6));
    }

    function testFuzz_rolling24hCapNeverExceeded(uint256 dt1, uint256 dt2, uint256 usd1, uint256 usd2, uint256 usd3)
        public
    {
        dt1 = bound(dt1, 0, 100_000);
        dt2 = bound(dt2, 0, 100_000);
        usd1 = bound(usd1, 1e6, 10e6); // $1..$10 USDC
        usd2 = bound(usd2, 1e6, 10e6);
        usd3 = bound(usd3, 1e6, 10e6);

        // Execute 1st trade
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(usd1));
        assertLe(guard.rolling24hVolumeUsd(), MAX_DAILY_USD, "after trade 1");

        // Warp dt1, refresh oracles, attempt 2nd trade
        vm.warp(block.timestamp + dt1);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);
        vm.prank(OPERATOR);
        try guard.execute(_validBuyTrade(usd2)) {} catch {}
        assertLe(guard.rolling24hVolumeUsd(), MAX_DAILY_USD, "after trade 2");

        // Warp dt2, refresh oracles, attempt 3rd and 4th trades
        vm.warp(block.timestamp + dt2);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);
        vm.prank(OPERATOR);
        try guard.execute(_validBuyTrade(usd3)) {} catch {}
        assertLe(guard.rolling24hVolumeUsd(), MAX_DAILY_USD, "after trade 3");

        vm.prank(OPERATOR);
        try guard.execute(_validBuyTrade(10e6)) {} catch {}
        assertLe(guard.rolling24hVolumeUsd(), MAX_DAILY_USD, "after trade 4");
    }

    function testFuzz_tickToPriceMonotonic(int24 tickA, int24 tickB) public pure {
        tickA = int24(boundInt(tickA, -400_000, 220_000));
        tickB = int24(boundInt(tickB, tickA, 220_000));
        uint256 priceA = TickMathMinimal.twapPriceUsdc8FromTick(tickA);
        uint256 priceB = TickMathMinimal.twapPriceUsdc8FromTick(tickB);
        // Since price = 100 / 1.0001^tick, higher tick => lower or equal price
        assertGe(priceA, priceB, "tick-to-price monotonicity violated");
    }

    // =========================================================================
    // 9. Friday Adversarial Audit Regressions (H5 & M1)
    // =========================================================================

    function test_constructor_revertsOnInvertedPoolTokensOrWrongFeedDecimals() public {
        // Pool with reversed token order (token0=WHBAR, token1=USDC) must revert InvalidConfig
        MockPool invertedPool = new MockPool(address(whbar), address(usdc), INITIAL_TICK);
        IAssayGuard.GuardInitParams memory p = _defaultParams();
        p.pool = address(invertedPool);
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);

        // Chainlink feed with decimals != 8 must revert InvalidConfig
        MockOracle badDecOracle = new MockOracle(6, INITIAL_HBAR_USD, HBAR_MIN_ANSWER, HBAR_MAX_ANSWER);
        p = _defaultParams();
        p.hbarUsdFeed = address(badDecOracle);
        vm.expectRevert(IAssayGuard.InvalidConfig.selector);
        new AssayGuard(p);
    }

    function test_execute_failsClosedWhenAggregatorBoundsUnavailable() public {
        // H5: If Chainlink proxy stops exposing aggregator/bounds, execute MUST revert StaleOracle (fail closed)
        hbarFeed.setExposeAggregator(false);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));

        hbarFeed.setExposeAggregator(true);
        usdcFeed.setExposeAggregator(false);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.StaleOracle.selector);
        guard.execute(_validSellTrade(100e8));
    }

    function test_execute_revertsDustTradeToPreventVolumeHistoryGasDos() public {
        // M1: 1 tinybar WHBAR rounds to $0 USD and < $0.50 dust trades must revert to bound _volumeHistory
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.DustTrade.selector);
        guard.execute(_validSellTrade(1));

        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.DustTrade.selector);
        guard.execute(_validBuyTrade(490_000)); // $0.49 USDC < $0.50 MIN_TRADE_USD
    }

    function test_execute_enforcesMaxVolumeEntriesCapAndSameTimestampCoalescing() public {
        // Raise daily USD cap above 256 * $1 so MAX_VOLUME_ENTRIES (256) is the binding limit.
        vm.prank(OWNER);
        guard.setLimits(10e8, 500e8, MAX_GAP_BPS, FLOOR_BPS);

        // Two trades at the exact same timestamp coalesce into 1 VolumeEntry while summing USD volume.
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(1e6));
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(2e6));
        assertEq(guard.activeVolumeEntryCount(), 1, "same-timestamp trades must coalesce");
        assertEq(guard.rolling24hVolumeUsd(), 3e8, "coalesced entry must sum both trades");

        // Fill remaining 255 distinct timestamps to hit MAX_VOLUME_ENTRIES = 256.
        for (uint256 i = 1; i < 256; ++i) {
            vm.warp(START_TS + i);
            vm.prank(OPERATOR);
            guard.execute(_validBuyTrade(1e6));
        }
        assertEq(guard.activeVolumeEntryCount(), 256, "should reach MAX_VOLUME_ENTRIES");
        assertEq(guard.rolling24hVolumeUsd(), 258e8, "rolling volume should equal $258");

        // Coalescing onto the 256th timestamp is still allowed while USD volume < maxDailyUsd.
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(1e6));
        assertEq(guard.activeVolumeEntryCount(), 256, "coalescing must not exceed 256 entries");
        assertEq(guard.rolling24hVolumeUsd(), 259e8, "coalesced 256th entry should add $1");

        // A 257th distinct timestamp must revert DailyLimit() even though $259 < $500 maxDailyUsd.
        vm.warp(START_TS + 256);
        vm.prank(OPERATOR);
        vm.expectRevert(IAssayGuard.DailyLimit.selector);
        guard.execute(_validBuyTrade(1e6));

        // Once the first entry expires at START_TS + 86_400, pruning frees a slot for a new timestamp.
        vm.warp(START_TS + 86_400);
        hbarFeed.setPriceNow(INITIAL_HBAR_USD);
        usdcFeed.setPriceNow(INITIAL_USDC_USD);
        vm.prank(OPERATOR);
        guard.execute(_validBuyTrade(1e6));
        assertEq(guard.activeVolumeEntryCount(), 256, "expired entry pruned and replaced");
        assertEq(guard.rolling24hVolumeUsd(), 257e8, "oldest $3 expired and $1 added");
    }
}
