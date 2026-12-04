// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// @notice Chainlink AggregatorV3 proxy interface (with underlying aggregator lookup).
interface AggregatorV3Interface {
    function decimals() external view returns (uint8);

    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        );

    function aggregator() external view returns (address);
}

/// @notice Chainlink OffchainAggregator bounds interface for min/max circuit-breaker checks.
interface IAggregatorBounds {
    function minAnswer() external view returns (int192);
    function maxAnswer() external view returns (int192);
}

/// @notice SaucerSwap V2 (Uniswap V3 fork) pool interface.
interface ISaucerSwapV2Pool {
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);

    function slot0()
        external
        view
        returns (
            uint160 sqrtPriceX96,
            int24 tick,
            uint16 observationIndex,
            uint16 observationCardinality,
            uint16 observationCardinalityNext,
            uint8 feeProtocol,
            bool unlocked
        );

    function token0() external view returns (address);
    function token1() external view returns (address);
}

/// @notice SaucerSwap V2 SwapRouter interface (Uniswap V3 ExactInputParams).
interface ISwapRouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}

/// @notice Hedera Token Service (HTS) system contract interface at 0x167.
interface IHederaTokenService {
    function associateToken(address account, address token) external returns (int64 responseCode);
}

/// @notice Minimal ERC-20 interface compatible with Hedera HTS ERC-20 facades.
interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
}
