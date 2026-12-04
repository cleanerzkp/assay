// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ISaucerSwapV2Pool} from "../interfaces/ExternalInterfaces.sol";
import {TickMathMinimal} from "../libraries/TickMathMinimal.sol";

/// @title MockPool
/// @notice Controllable SaucerSwap V2 (Uniswap V3) pool mock supporting exact tick & raw cumulative testing.
contract MockPool is ISaucerSwapV2Pool {
    address public immutable override token0;
    address public immutable override token1;

    int24 public currentTick;
    bool public shouldRevertObserve;
    bool public useRawCumulatives;
    int56 public rawTickCum0;
    int56 public rawTickCum1;

    error ObserveUnavailable();

    constructor(address _token0, address _token1, int24 _initialTick) {
        token0 = _token0;
        token1 = _token1;
        currentTick = _initialTick;
    }

    function setTick(int24 _tick) external {
        currentTick = _tick;
        useRawCumulatives = false;
    }

    function setRawTickCumulatives(int56 _cum0, int56 _cum1) external {
        rawTickCum0 = _cum0;
        rawTickCum1 = _cum1;
        useRawCumulatives = true;
    }

    function setShouldRevertObserve(bool flag) external {
        shouldRevertObserve = flag;
    }

    function observe(uint32[] calldata secondsAgos)
        external
        view
        override
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s)
    {
        if (shouldRevertObserve) revert ObserveUnavailable();

        uint256 len = secondsAgos.length;
        tickCumulatives = new int56[](len);
        secondsPerLiquidityCumulativeX128s = new uint160[](len);

        if (useRawCumulatives && len == 2) {
            tickCumulatives[0] = rawTickCum0;
            tickCumulatives[1] = rawTickCum1;
            return (tickCumulatives, secondsPerLiquidityCumulativeX128s);
        }

        // Baseline cumulative at secondsAgo = secondsAgos[0], advancing at constant currentTick.
        int56 maxAgo = len > 0 ? int56(uint56(secondsAgos[0])) : int56(0);
        for (uint256 i = 0; i < len; ++i) {
            int56 elapsed = maxAgo - int56(uint56(secondsAgos[i]));
            tickCumulatives[i] = int56(currentTick) * elapsed;
        }
    }

    function slot0()
        external
        view
        override
        returns (
            uint160 sqrtPriceX96,
            int24 tick,
            uint16 observationIndex,
            uint16 observationCardinality,
            uint16 observationCardinalityNext,
            uint8 feeProtocol,
            bool unlocked
        )
    {
        return (TickMathMinimal.getSqrtRatioAtTick(currentTick), currentTick, 0, 100, 100, 0, true);
    }
}
