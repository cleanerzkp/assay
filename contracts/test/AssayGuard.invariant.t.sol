// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TestBase} from "./TestBase.sol";
import {AssayGuard} from "../src/AssayGuard.sol";
import {IAssayGuard} from "../src/interfaces/IAssayGuard.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockPool} from "../src/mocks/MockPool.sol";
import {MockRouter} from "../src/mocks/MockRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockHTS} from "../src/mocks/MockHTS.sol";

/// @title AssayGuardHandler
/// @notice Stateful fuzz handler exercising AssayGuard across trades, warps, pauses, oracle shifts, and adversarial calls.
contract AssayGuardHandler is TestBase {
    AssayGuard public immutable guard;
    MockERC20 public immutable whbar;
    MockERC20 public immutable usdc;
    MockOracle public immutable hbarFeed;
    MockOracle public immutable usdcFeed;
    MockPool public immutable pool;
    MockRouter public immutable router;

    address public immutable owner;
    address public immutable operator;
    address public immutable stranger;
    address public immutable oracleOwner;

    int256 public constant BASE_HBAR_USD = 5_274_889;
    int256 public constant BASE_USDC_USD = 100_000_000;

    // Ghost accounting for invariant assertions
    uint256 public ghostTotalExecutedTrades;
    uint256 public ghostExecutedWhilePaused;
    uint256 public ghostDailyCapViolations;
    uint256 public ghostFloorViolations;
    uint256 public ghostGapViolations;
    uint256 public ghostUnauthorizedAdminSuccess;

    constructor(
        AssayGuard _guard,
        MockERC20 _whbar,
        MockERC20 _usdc,
        MockOracle _hbarFeed,
        MockOracle _usdcFeed,
        MockPool _pool,
        MockRouter _router,
        address _owner,
        address _operator,
        address _stranger,
        address _oracleOwner
    ) {
        guard = _guard;
        whbar = _whbar;
        usdc = _usdc;
        hbarFeed = _hbarFeed;
        usdcFeed = _usdcFeed;
        pool = _pool;
        router = _router;
        owner = _owner;
        operator = _operator;
        stranger = _stranger;
        oracleOwner = _oracleOwner;
    }

    function executeTrade(bool sellHbar, uint256 amountSeed, uint256 minOutQuoteSeed) external {
        uint256 amountIn = sellHbar ? bound(amountSeed, 1e8, 300e8) : bound(amountSeed, 1e5, 15e6);
        uint256 minOutQuote = bound(minOutQuoteSeed, 0, sellHbar ? 20e6 : 400e8);

        bool wasPaused = guard.paused();
        uint256 activeDailyCap = guard.maxDailyUsd();

        IAssayGuard.Trade memory t = IAssayGuard.Trade({
            sellHbar: sellHbar,
            amountIn: amountIn,
            minOutQuote: minOutQuote,
            deadline: block.timestamp + 60
        });

        vm.prank(operator);
        try guard.execute(t) returns (uint256 amountOut) {
            ghostTotalExecutedTrades += 1;
            if (wasPaused) ghostExecutedWhilePaused += 1;
            if (guard.rolling24hVolumeUsd() > activeDailyCap) ghostDailyCapViolations += 1;
            _recordPriceInvariants(sellHbar, amountIn, minOutQuote, amountOut);
        } catch {}
    }

    function _recordPriceInvariants(bool sellHbar, uint256 amountIn, uint256 minOutQuote, uint256 amountOut) internal {
        (uint256 oraclePrice,,) = guard.previewOraclePrice();
        (, uint256 twapPrice) = guard.previewTwapPrice();

        uint256 expectedFloor = guard.computeOracleFloor(sellHbar, amountIn, oraclePrice, guard.floorBps());
        uint256 expectedMinOut = minOutQuote > expectedFloor ? minOutQuote : expectedFloor;
        if (amountOut < expectedMinOut) {
            ghostFloorViolations += 1;
        }
        if (guard.computeGapBps(oraclePrice, twapPrice) > guard.maxGapBps()) {
            ghostGapViolations += 1;
        }
    }

    function warpTime(uint256 deltaSeed, bool refreshOracles) external {
        uint256 delta = bound(deltaSeed, 1, 95_000);
        vm.warp(block.timestamp + delta);
        if (refreshOracles) {
            (, int256 hAns,,,) = hbarFeed.latestRoundData();
            (, int256 uAns,,,) = usdcFeed.latestRoundData();
            vm.prank(oracleOwner);
            hbarFeed.setPriceNow(hAns);
            vm.prank(oracleOwner);
            usdcFeed.setPriceNow(uAns);
        }
    }

    function shiftOracle(int256 shiftBpsSeed) external {
        int256 shiftBps = boundInt(shiftBpsSeed, -400, 400);
        int256 nextPrice = (BASE_HBAR_USD * (10_000 + shiftBps)) / 10_000;
        vm.prank(oracleOwner);
        hbarFeed.setPriceNow(nextPrice);
        vm.prank(oracleOwner);
        usdcFeed.setPriceNow(BASE_USDC_USD);
    }

    function pauseOrUnpause(bool asOwner, bool doPause) external {
        if (doPause) {
            vm.prank(asOwner ? owner : operator);
            guard.pause();
        } else {
            vm.prank(owner);
            guard.unpause();
        }
    }

    function ownerAdjustLimits(uint256 maxTradeSeed, uint256 extraDailySeed, uint16 maxGapSeed, uint16 floorSeed)
        external
    {
        uint256 currentVol = guard.rolling24hVolumeUsd();
        uint256 newMaxTrade = bound(maxTradeSeed, 5e8, 50e8);
        uint256 baseDaily = currentVol > newMaxTrade ? currentVol : newMaxTrade;
        uint256 newMaxDaily = baseDaily + bound(extraDailySeed, 0, 100e8);
        uint16 newMaxGap = uint16(bound(maxGapSeed, 50, 300));
        uint16 newFloor = uint16(bound(floorSeed, 50, 300));

        vm.prank(owner);
        guard.setLimits(newMaxTrade, newMaxDaily, newMaxGap, newFloor);
    }

    function unauthorizedAdminAttempt(uint8 actionSeed, bool asOperator) external {
        address caller = asOperator ? operator : stranger;
        uint8 action = actionSeed % 4;

        vm.prank(caller);
        if (action == 0) {
            try guard.unpause() {
                ghostUnauthorizedAdminSuccess += 1;
            } catch {}
        } else if (action == 1) {
            try guard.setLimits(100e8, 500e8, 500, 50) {
                ghostUnauthorizedAdminSuccess += 1;
            } catch {}
        } else if (action == 2) {
            try guard.withdraw(address(usdc), 1e6, caller) {
                ghostUnauthorizedAdminSuccess += 1;
            } catch {}
        } else {
            try guard.associateTokens() {
                ghostUnauthorizedAdminSuccess += 1;
            } catch {}
        }
    }
}

/// @title AssayGuardInvariantTest
/// @notice Foundry stateful invariant suite (256 runs x depth 32 per foundry.toml).
contract AssayGuardInvariantTest is TestBase {
    address internal constant OWNER = address(0xA11CE);
    address internal constant OPERATOR = address(0xB0B);
    address internal constant STRANGER = address(0xCAFE);

    MockERC20 internal whbar;
    MockERC20 internal usdc;
    MockOracle internal hbarFeed;
    MockOracle internal usdcFeed;
    MockPool internal pool;
    MockRouter internal router;
    MockHTS internal hts;
    AssayGuard internal guard;
    AssayGuardHandler internal handler;

    function setUp() public {
        vm.warp(1_796_428_200); // 2026-12-04 23:50:00 UTC

        whbar = new MockERC20("Wrapped HBAR", "WHBAR", 8);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        hbarFeed = new MockOracle(8, 5_274_889, 100_000, 10_000_000_000);
        usdcFeed = new MockOracle(8, 100_000_000, 95_000_000, 105_000_000);
        pool = new MockPool(address(usdc), address(whbar), 75478);
        router = new MockRouter();
        hts = new MockHTS();

        guard = new AssayGuard(
            IAssayGuard.GuardInitParams({
                owner: OWNER,
                operator: OPERATOR,
                router: address(router),
                pool: address(pool),
                whbar: address(whbar),
                usdc: address(usdc),
                poolFee: 1500,
                hbarUsdFeed: address(hbarFeed),
                usdcUsdFeed: address(usdcFeed),
                twapWindow: 1800,
                htsAddress: address(hts),
                maxTradeUsd: 10e8,
                maxDailyUsd: 30e8,
                maxGapBps: 150,
                floorBps: 130
            })
        );

        whbar.mint(address(guard), 10_000_000e8);
        usdc.mint(address(guard), 1_000_000e6);
        whbar.mint(address(router), 100_000_000e8);
        usdc.mint(address(router), 10_000_000e6);

        handler = new AssayGuardHandler(
            guard, whbar, usdc, hbarFeed, usdcFeed, pool, router, OWNER, OPERATOR, STRANGER, address(this)
        );
        targetContract(address(handler));
    }

    function invariant_rolling24hNeverExceedsCap() public view {
        assertEq(handler.ghostDailyCapViolations(), 0, "rolling 24h cap violated during execute");
        assertLe(guard.rolling24hVolumeUsd(), guard.maxDailyUsd(), "rolling 24h volume exceeds maxDailyUsd");
    }

    function invariant_pausedNeverExecutes() public view {
        assertEq(handler.ghostExecutedWhilePaused(), 0, "execute succeeded while paused");
    }

    function invariant_onlyOwnerChangesLimitsOrWithdraws() public view {
        assertEq(handler.ghostUnauthorizedAdminSuccess(), 0, "unauthorized admin call succeeded");
        assertEq(guard.owner(), OWNER, "owner immutability violated");
    }

    function invariant_outputFloorGapAndZeroResidualAllowance() public view {
        assertEq(handler.ghostFloorViolations(), 0, "output dropped below max(minOutQuote, oracleFloor)");
        assertEq(handler.ghostGapViolations(), 0, "execute succeeded with gap > maxGapBps");
        assertEq(whbar.allowance(address(guard), address(router)), 0, "residual WHBAR allowance left");
        assertEq(usdc.allowance(address(guard), address(router)), 0, "residual USDC allowance left");
    }
}
