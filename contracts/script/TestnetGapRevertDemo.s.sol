// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ScriptBase} from "./ScriptBase.sol";
import {AssayGuard} from "../src/AssayGuard.sol";
import {IAssayGuard} from "../src/interfaces/IAssayGuard.sol";
import {MockOracle} from "../src/mocks/MockOracle.sol";
import {MockPool} from "../src/mocks/MockPool.sol";
import {MockRouter} from "../src/mocks/MockRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";

/// @title TestnetGapRevertDemo
/// @notice Deploys the Hedera Testnet MockOracle + AssayGuard stack and triggers the 3% GapTooWide revert demo.
/// @dev Step 1 (Deploy stack):
///      OWNER_ADDRESS=0x... OPERATOR_ADDRESS=0x... \
///      forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
///        --sig "deployDemoStack()" --root contracts --rpc-url $HEDERA_TESTNET_RPC --broadcast --legacy
///
///      Step 2 (Allowed trade as OPERATOR_PRIVATE_KEY — emits TradeExecuted on HashScan):
///      TESTNET_GUARD=0x... \
///      forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
///        --sig "executeAllowedTrade()" --root contracts --rpc-url $HEDERA_TESTNET_RPC --broadcast --legacy
///
///      Step 3a (Shift MockOracle +3% as OWNER_PRIVATE_KEY):
///      TESTNET_GUARD=0x... MOCK_HBAR_ORACLE=0x... \
///      forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
///        --sig "shiftOracleThreePercent()" --root contracts --rpc-url $HEDERA_TESTNET_RPC --broadcast --legacy
///
///      Step 3b (Execute reverting trade as OPERATOR_PRIVATE_KEY with --skip-simulation for HashScan GapTooWide proof):
///      TESTNET_GUARD=0x... \
///      forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
///        --sig "triggerGapTooWideRevert()" --root contracts --rpc-url $HEDERA_TESTNET_RPC --broadcast --legacy --skip-simulation
contract TestnetGapRevertDemo is ScriptBase {
    address internal constant HTS_SYSTEM_CONTRACT = address(0x167);
    int256 internal constant BASE_HBAR_USD = 5_274_889; // $0.05274889
    int256 internal constant BASE_USDC_USD = 100_000_000; // $1.00000000
    int24 internal constant ALIGNED_TICK = 75478; // 100 / 1.0001^75478 = 0.05274677

    event DemoStackDeployed(
        address guard,
        address mockHbarOracle,
        address mockUsdcOracle,
        address mockPool,
        address mockRouter,
        address whbar,
        address usdc
    );
    event DemoOracleShifted(address indexed mockOracle, int256 oldPrice, int256 newPrice, uint256 expectedGapBps);

    function deployDemoStack()
        external
        returns (
            AssayGuard guard,
            MockOracle mockHbarOracle,
            MockOracle mockUsdcOracle,
            MockPool mockPool,
            MockRouter mockRouter,
            MockERC20 whbar,
            MockERC20 usdc
        )
    {
        address ownerAddr = vm.envAddress("OWNER_ADDRESS");
        address operatorAddr = vm.envAddress("OPERATOR_ADDRESS");

        vm.startBroadcast();
        whbar = new MockERC20("Demo Wrapped HBAR", "dWHBAR", 8);
        usdc = new MockERC20("Demo USD Coin", "dUSDC", 6);
        mockHbarOracle = new MockOracle(8, BASE_HBAR_USD, 100_000, 10_000_000_000);
        mockUsdcOracle = new MockOracle(8, BASE_USDC_USD, 95_000_000, 105_000_000);
        mockPool = new MockPool(address(usdc), address(whbar), ALIGNED_TICK);
        mockRouter = new MockRouter();

        guard = new AssayGuard(
            IAssayGuard.GuardInitParams({
                owner: ownerAddr,
                operator: operatorAddr,
                router: address(mockRouter),
                pool: address(mockPool),
                whbar: address(whbar),
                usdc: address(usdc),
                poolFee: 1500,
                hbarUsdFeed: address(mockHbarOracle),
                usdcUsdFeed: address(mockUsdcOracle),
                twapWindow: 1800,
                htsAddress: HTS_SYSTEM_CONTRACT,
                maxTradeUsd: 10e8,
                maxDailyUsd: 30e8,
                maxGapBps: 150,
                floorBps: 130
            })
        );

        // Mint demo float so allowed trades succeed before the 3% oracle shift
        whbar.mint(address(guard), 10_000e8);
        usdc.mint(address(guard), 1_000e6);
        whbar.mint(address(mockRouter), 100_000e8);
        usdc.mint(address(mockRouter), 10_000e6);
        vm.stopBroadcast();

        emit DemoStackDeployed(
            address(guard),
            address(mockHbarOracle),
            address(mockUsdcOracle),
            address(mockPool),
            address(mockRouter),
            address(whbar),
            address(usdc)
        );
    }

    /// @notice Executes one allowed swap as the guard operator before shifting the mock oracle.
    function executeAllowedTrade() external returns (uint256 amountOut) {
        AssayGuard guard = AssayGuard(vm.envAddress("TESTNET_GUARD"));
        uint256 amountInWhbar = vm.envOr("DEMO_AMOUNT_WHBAR", uint256(100e8));

        vm.startBroadcast();
        amountOut = guard.execute(
            IAssayGuard.Trade({
                sellHbar: true,
                amountIn: amountInWhbar,
                minOutQuote: 0,
                deadline: block.timestamp + 60
            })
        );
        vm.stopBroadcast();
    }

    /// @notice Shifts MockOracle +3% away from pool TWAP (must be broadcast by MockOracle owner).
    function shiftOracleThreePercent() external {
        AssayGuard guard = AssayGuard(vm.envAddress("TESTNET_GUARD"));
        MockOracle mockHbarOracle = MockOracle(vm.envAddress("MOCK_HBAR_ORACLE"));

        (, int256 currentPrice,,,) = mockHbarOracle.latestRoundData();
        int256 shiftedPrice = (BASE_HBAR_USD * 103) / 100; // +3.00% (~295 bps > 150 bps maxGapBps)
        (, uint256 twapPrice) = guard.previewTwapPrice();
        uint256 expectedGap = guard.computeGapBps(uint256(shiftedPrice), twapPrice);

        vm.startBroadcast();
        mockHbarOracle.setPriceNow(shiftedPrice);
        emit DemoOracleShifted(address(mockHbarOracle), currentPrice, shiftedPrice, expectedGap);
        vm.stopBroadcast();
    }

    /// @notice Submits an execute() call as the guard operator that reverts on-chain with GapTooWide.
    /// @dev Run AFTER shiftOracleThreePercent() with --skip-simulation to record the revert on HashScan.
    function triggerGapTooWideRevert() external {
        AssayGuard guard = AssayGuard(vm.envAddress("TESTNET_GUARD"));
        uint256 amountInWhbar = vm.envOr("DEMO_AMOUNT_WHBAR", uint256(100e8));

        vm.startBroadcast();
        // This call MUST revert with GapTooWide(uint16)
        guard.execute(
            IAssayGuard.Trade({
                sellHbar: true,
                amountIn: amountInWhbar,
                minOutQuote: 0,
                deadline: block.timestamp + 60
            })
        );
        vm.stopBroadcast();
    }
}
