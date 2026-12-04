// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// @title IAssayGuard
/// @notice On-chain execution guard for Assay's HBAR/USDC swaps on SaucerSwap V2 (Hedera).
interface IAssayGuard {
    struct GuardInitParams {
        address owner;
        address operator;
        address router;
        address pool;
        address whbar;
        address usdc;
        uint24 poolFee;
        address hbarUsdFeed;
        address usdcUsdFeed;
        uint32 twapWindow;
        address htsAddress;
        uint256 maxTradeUsd;
        uint256 maxDailyUsd;
        uint16 maxGapBps;
        uint16 floorBps;
    }

    struct Trade {
        bool sellHbar; // true: WHBAR -> USDC; false: USDC -> WHBAR
        uint256 amountIn; // raw units of input token (WHBAR 8 dec, USDC 6 dec)
        uint256 minOutQuote; // agent's floor: spot-based expected output minus 30 bps
        uint256 deadline; // unix seconds, >= block.timestamp and <= block.timestamp + 120
    }

    event TradeExecuted(
        bool sellHbar,
        uint256 amountIn,
        uint256 amountOut,
        uint256 oraclePrice,
        uint256 twapPrice,
        uint16 gapBps
    );
    event Paused(address indexed caller);
    event Unpaused(address indexed caller);
    event LimitsUpdated(uint256 maxTradeUsd, uint256 maxDailyUsd, uint16 maxGapBps, uint16 floorBps);
    event Withdrawn(address indexed token, uint256 amount, address indexed to);
    event TokensAssociated(address indexed whbar, address indexed usdc);

    error NotOperator();
    error NotOwner();
    error NotAuthorized();
    error IsPaused();
    error Expired();
    error ZeroAmount();
    error DustTrade();
    error StaleOracle();
    error BoundHit();
    error SizeLimit();
    error DailyLimit();
    error TwapUnavailable();
    error GapTooWide(uint16 gapBps);
    error SlippageExceeded();
    error InvalidConfig();
    error HtsAssociationFailed(int64 responseCode);
    error Reentrancy();
    error TokenTransferFailed();

    function execute(Trade calldata t) external returns (uint256 amountOut);
    function pause() external;
    function unpause() external;
    function setLimits(uint256 maxTradeUsd, uint256 maxDailyUsd, uint16 maxGapBps, uint16 floorBps) external;
    function withdraw(address token, uint256 amount, address to) external;
    function associateTokens() external;
}
