// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// @title TickMathMinimal
/// @notice Minimal Uniswap V3 TickMath + 512-bit FullMath.mulDiv + SaucerSwap HBAR/USDC price helper.
/// @dev Pool 0.0.3964804 has token0 = USDC (6 decimals) and token1 = WHBAR (8 decimals).
///      In Uniswap V3:
///        sqrtPriceX96 = sqrt(token1_raw / token0_raw) * 2^96
///        token1_raw / token0_raw = sqrtPriceX96^2 / 2^192 = 1.0001^tick
///        USDC_human / HBAR_human = (token0_raw / 1e6) / (token1_raw / 1e8)
///                                = 100 * (token0_raw / token1_raw)
///                                = 100 / 1.0001^tick
///      In 8-decimal integer USD/USDC units (1e8):
///        price8 = floor((1e10 * 2^192) / sqrtPriceX96^2).
library TickMathMinimal {
    /// @dev The minimum tick that may be passed to getSqrtRatioAtTick.
    int24 internal constant MIN_TICK = -887272;
    /// @dev The maximum tick that may be passed to getSqrtRatioAtTick.
    int24 internal constant MAX_TICK = 887272;

    error TickOutOfBounds();
    error MulDivOverflow();

    /// @notice Calculates floor(a * b / denominator) with full 512-bit intermediate precision.
    /// @dev Adapted from Uniswap V3 FullMath / Remco Bloemen's 512-bit multiplication-division.
    function mulDiv(uint256 a, uint256 b, uint256 denominator) internal pure returns (uint256 result) {
        unchecked {
            // 512-bit multiply [prod1 prod0] = a * b
            uint256 prod0; // Least significant 256 bits of the product
            uint256 prod1; // Most significant 256 bits of the product
            assembly ("memory-safe") {
                let mm := mulmod(a, b, not(0))
                prod0 := mul(a, b)
                prod1 := sub(sub(mm, prod0), lt(mm, prod0))
            }

            // Handle non-overflow cases, 256 by 256 division
            if (prod1 == 0) {
                if (denominator == 0) revert MulDivOverflow();
                assembly ("memory-safe") {
                    result := div(prod0, denominator)
                }
                return result;
            }

            // Make sure the result is less than 2^256; also prevents denominator == 0
            if (denominator <= prod1) revert MulDivOverflow();

            ///////////////////////////////////////////////
            // 512 by 256 division.
            ///////////////////////////////////////////////

            // Make division exact by subtracting the remainder from [prod1 prod0]
            uint256 remainder;
            assembly ("memory-safe") {
                remainder := mulmod(a, b, denominator)
                prod1 := sub(prod1, gt(remainder, prod0))
                prod0 := sub(prod0, remainder)
            }

            // Factor powers of two out of denominator
            // Compute largest power of two divisor of denominator (always >= 1)
            uint256 twos = denominator & (~denominator + 1);
            assembly ("memory-safe") {
                // Divide denominator by power of two
                denominator := div(denominator, twos)
                // Divide [prod1 prod0] by the factors of two
                prod0 := div(prod0, twos)
                // Shift in bits from prod1 into prod0
                twos := add(div(sub(0, twos), twos), 1)
            }
            prod0 |= prod1 * twos;

            // Invert denominator mod 2^256 via Newton-Raphson iterations
            uint256 inv = (3 * denominator) ^ 2;
            inv *= 2 - denominator * inv; // inverse mod 2^8
            inv *= 2 - denominator * inv; // inverse mod 2^16
            inv *= 2 - denominator * inv; // inverse mod 2^32
            inv *= 2 - denominator * inv; // inverse mod 2^64
            inv *= 2 - denominator * inv; // inverse mod 2^128
            inv *= 2 - denominator * inv; // inverse mod 2^256

            result = prod0 * inv;
            return result;
        }
    }

    /// @notice Calculates sqrt(1.0001^tick) * 2^96.
    /// @dev Exact Uniswap V3 TickMath.getSqrtRatioAtTick implementation.
    function getSqrtRatioAtTick(int24 tick) internal pure returns (uint160 sqrtPriceX96) {
        unchecked {
            uint256 absTick = tick < 0 ? uint256(-int256(tick)) : uint256(int256(tick));
            if (absTick > uint256(int256(MAX_TICK))) revert TickOutOfBounds();

            uint256 ratio =
                absTick & 0x1 != 0 ? 0xfffcb933bd6fad37aa2d162d1a594001 : 0x100000000000000000000000000000000;
            if (absTick & 0x2 != 0) ratio = (ratio * 0xfff97272373d413259a46990580e213a) >> 128;
            if (absTick & 0x4 != 0) ratio = (ratio * 0xfff2e50f5f656932ef12357cf3c7fdcc) >> 128;
            if (absTick & 0x8 != 0) ratio = (ratio * 0xffe5caca7e10e4e61c3624eaa0941cd0) >> 128;
            if (absTick & 0x10 != 0) ratio = (ratio * 0xffcb9843d60f6159c9db58835c926644) >> 128;
            if (absTick & 0x20 != 0) ratio = (ratio * 0xff973b41fa98c081472e6896dfb254c0) >> 128;
            if (absTick & 0x40 != 0) ratio = (ratio * 0xff2ea16466c96a3843ec78b326b52861) >> 128;
            if (absTick & 0x80 != 0) ratio = (ratio * 0xfe5dee046a99a2a811c461f1969c3053) >> 128;
            if (absTick & 0x100 != 0) ratio = (ratio * 0xfcbe86c7900a88aedcffc83b479aa3a4) >> 128;
            if (absTick & 0x200 != 0) ratio = (ratio * 0xf987a7253ac413176f2b074cf7815e54) >> 128;
            if (absTick & 0x400 != 0) ratio = (ratio * 0xf3392b0822b70005940c7a398e4b70f3) >> 128;
            if (absTick & 0x800 != 0) ratio = (ratio * 0xe7159475a2c29b7443b29c7fa6e889d9) >> 128;
            if (absTick & 0x1000 != 0) ratio = (ratio * 0xd097f3bdfd2022b8845ad8f792aa5825) >> 128;
            if (absTick & 0x2000 != 0) ratio = (ratio * 0xa9f746462d870fdf8a65dc1f90e061e5) >> 128;
            if (absTick & 0x4000 != 0) ratio = (ratio * 0x70d869a156d2a1b890bb3df62baf32f7) >> 128;
            if (absTick & 0x8000 != 0) ratio = (ratio * 0x31be135f97d08fd981231505542fcfa6) >> 128;
            if (absTick & 0x10000 != 0) ratio = (ratio * 0x9aa508b5b7a84e1c677de54f3e99bc9) >> 128;
            if (absTick & 0x20000 != 0) ratio = (ratio * 0x5d6af8dedb81196699c329225ee604) >> 128;
            if (absTick & 0x40000 != 0) ratio = (ratio * 0x2216e584f5fa1ea926041bedfe98) >> 128;
            if (absTick & 0x80000 != 0) ratio = (ratio * 0x48a170391f7dc42444e8fa2) >> 128;

            if (tick > 0) ratio = type(uint256).max / ratio;

            sqrtPriceX96 = uint160((ratio >> 32) + (ratio % (1 << 32) == 0 ? 0 : 1));
        }
    }

    /// @notice Converts a SaucerSwap V2 pool tick (token0 = USDC 6 dec, token1 = WHBAR 8 dec)
    ///         into 8-decimal USDC-per-HBAR price: floor((1e10 * 2^192) / sqrtPriceX96^2).
    /// @dev Handles all valid ticks in [MIN_TICK, MAX_TICK] without overflow or precision collapse.
    function twapPriceUsdc8FromTick(int24 tick) internal pure returns (uint256 price8) {
        uint160 sqrtPriceX96 = getSqrtRatioAtTick(tick);
        if (sqrtPriceX96 <= type(uint128).max) {
            // Exact 192-bit precision for all negative ticks and positive ticks up to +443,635.
            // 1e10 * 2^192 < 2^226 < 2^256, and sqrtPriceX96^2 < 2^256.
            uint256 ratioX192 = uint256(sqrtPriceX96) * uint256(sqrtPriceX96);
            return (uint256(1e10) << 192) / ratioX192;
        }
        // For extreme positive ticks (> +443,635), sqrtPriceX96^2 / 2^64 fits in uint256
        // and price8 evaluates to 0 cleanly without overflowing.
        uint256 ratioX128 = mulDiv(sqrtPriceX96, sqrtPriceX96, 1 << 64);
        return mulDiv(1e10, 1 << 128, ratioX128);
    }
}
