// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IAssayGuard} from "./interfaces/IAssayGuard.sol";
import {
    AggregatorV3Interface,
    IAggregatorBounds,
    ISaucerSwapV2Pool,
    ISwapRouter,
    IHederaTokenService,
    IERC20Minimal
} from "./interfaces/ExternalInterfaces.sol";
import {TickMathMinimal} from "./libraries/TickMathMinimal.sol";

/// @title AssayGuard
/// @notice On-chain execution guard for Assay's WHBAR/USDC swaps on SaucerSwap V2 (Hedera).
/// @dev Enforces independent Chainlink HBAR/USD & USDC/USD freshness and circuit-breaker bounds,
///      30-minute pool TWAP agreement, per-trade and true rolling 24-hour USD caps, fixed path
///      construction from immutables, and max(minOutQuote, oracleFloor) output protection.
contract AssayGuard is IAssayGuard {
    uint256 public constant PRICE_SCALE = 1e8;
    uint256 public constant WHBAR_SCALE = 1e8;
    uint256 public constant USDC_SCALE = 1e6;
    uint256 public constant BPS_DENOM = 10_000;
    uint16 public constant MAX_BPS_CAP = 1_000; // 10% hard cap on maxGapBps and floorBps
    uint256 public constant MAX_DEADLINE_AHEAD = 120; // 120 seconds
    uint256 public constant MAX_ORACLE_STALENESS = 90_000; // 25 hours per feed
    uint256 public constant ROLLING_WINDOW_SEC = 86_400; // 24 hours
    uint256 public constant MIN_TRADE_USD = 5e7; // $0.50 minimum trade size (8 dec)
    uint256 public constant MAX_VOLUME_ENTRIES = 256; // Hard O(1) gas cap on active rolling entries

    int64 internal constant HTS_SUCCESS = 22;
    int64 internal constant HTS_ALREADY_ASSOCIATED = 194;

    uint256 private constant _UNLOCKED = 1;
    uint256 private constant _LOCKED = 2;

    // Immutable topology & key separation: owner (cold wallet) != server operator (agent key).
    address public immutable owner;
    address public immutable operator;
    address public immutable router;
    address public immutable pool;
    address public immutable whbar;
    address public immutable usdc;
    uint24 public immutable poolFee;
    address public immutable hbarUsdFeed;
    address public immutable usdcUsdFeed;
    uint32 public immutable twapWindow;
    address public immutable htsAddress;

    // Configurable risk limits (8-decimal USD for trade/daily caps).
    uint256 public maxTradeUsd;
    uint256 public maxDailyUsd;
    uint16 public maxGapBps;
    uint16 public floorBps;
    bool public paused;

    uint256 private _lockStatus;

    struct VolumeEntry {
        uint64 ts;
        uint192 usd8;
    }

    VolumeEntry[] private _volumeHistory;
    uint256 private _volumeHead;

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier nonReentrant() {
        if (_lockStatus == _LOCKED) revert Reentrancy();
        _lockStatus = _LOCKED;
        _;
        _lockStatus = _UNLOCKED;
    }

    constructor(GuardInitParams memory p) {
        if (
            p.owner == address(0) || p.operator == address(0) || p.router == address(0) || p.pool == address(0)
                || p.whbar == address(0) || p.usdc == address(0) || p.whbar == p.usdc || p.hbarUsdFeed == address(0)
                || p.usdcUsdFeed == address(0) || p.htsAddress == address(0) || p.poolFee == 0 || p.twapWindow == 0
        ) {
            revert InvalidConfig();
        }

        // Enforce pool token ordering assumed by TickMathMinimal (token0 = USDC 6 dec, token1 = WHBAR 8 dec).
        try ISaucerSwapV2Pool(p.pool).token0() returns (address t0) {
            if (t0 != p.usdc) revert InvalidConfig();
        } catch {
            revert InvalidConfig();
        }
        try ISaucerSwapV2Pool(p.pool).token1() returns (address t1) {
            if (t1 != p.whbar) revert InvalidConfig();
        } catch {
            revert InvalidConfig();
        }

        // Enforce 8-decimal Chainlink feeds assumed by PRICE_SCALE = 1e8.
        try AggregatorV3Interface(p.hbarUsdFeed).decimals() returns (uint8 dHbar) {
            if (dHbar != 8) revert InvalidConfig();
        } catch {
            revert InvalidConfig();
        }
        try AggregatorV3Interface(p.usdcUsdFeed).decimals() returns (uint8 dUsdc) {
            if (dUsdc != 8) revert InvalidConfig();
        } catch {
            revert InvalidConfig();
        }

        owner = p.owner;
        operator = p.operator;
        router = p.router;
        pool = p.pool;
        whbar = p.whbar;
        usdc = p.usdc;
        poolFee = p.poolFee;
        hbarUsdFeed = p.hbarUsdFeed;
        usdcUsdFeed = p.usdcUsdFeed;
        twapWindow = p.twapWindow;
        htsAddress = p.htsAddress;

        _lockStatus = _UNLOCKED;
        _setLimits(p.maxTradeUsd, p.maxDailyUsd, p.maxGapBps, p.floorBps);
    }

    /// @inheritdoc IAssayGuard
    function execute(Trade calldata t) external nonReentrant returns (uint256 amountOut) {
        // 1. Access control, pause state, non-zero input, bounded deadline.
        if (msg.sender != operator) revert NotOperator();
        if (paused) revert IsPaused();
        if (t.amountIn == 0) revert ZeroAmount();
        if (t.deadline < block.timestamp || t.deadline > block.timestamp + MAX_DEADLINE_AHEAD) {
            revert Expired();
        }

        // 2-4. Validate both Chainlink feeds independently, size check, and rolling 24h cap.
        (uint256 oraclePrice, uint256 tradeUsd) = _validateOracleAndVolume(t.sellHbar, t.amountIn);

        // 5. Read 30-minute pool TWAP and verify symmetric oracle-TWAP gap.
        (, uint256 twapPrice) = _readTwapPrice();
        uint256 gapBps = computeGapBps(oraclePrice, twapPrice);
        if (gapBps > maxGapBps) revert GapTooWide(uint16(gapBps));

        // 6. Enforce minimum output = max(minOutQuote, oracleFloor).
        uint256 minOut = computeOracleFloor(t.sellHbar, t.amountIn, oraclePrice, floorBps);
        if (t.minOutQuote > minOut) {
            minOut = t.minOutQuote;
        }

        // 7. CEI: commit rolling volume effect before external swap interaction.
        _recordVolume(tradeUsd);

        amountOut = _executeSwap(t.sellHbar, t.amountIn, minOut, t.deadline);

        emit TradeExecuted(t.sellHbar, t.amountIn, amountOut, oraclePrice, twapPrice, uint16(gapBps));
    }

    /// @inheritdoc IAssayGuard
    function pause() external {
        if (msg.sender != operator && msg.sender != owner) revert NotAuthorized();
        paused = true;
        emit Paused(msg.sender);
    }

    /// @inheritdoc IAssayGuard
    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    /// @inheritdoc IAssayGuard
    function setLimits(uint256 _maxTradeUsd, uint256 _maxDailyUsd, uint16 _maxGapBps, uint16 _floorBps)
        external
        onlyOwner
    {
        _setLimits(_maxTradeUsd, _maxDailyUsd, _maxGapBps, _floorBps);
    }

    /// @inheritdoc IAssayGuard
    function withdraw(address token, uint256 amount, address to) external onlyOwner nonReentrant {
        if (token == address(0) || to == address(0)) revert InvalidConfig();
        if (amount == 0) revert ZeroAmount();
        _safeTransfer(token, to, amount);
        emit Withdrawn(token, amount, to);
    }

    /// @inheritdoc IAssayGuard
    function associateTokens() external onlyOwner nonReentrant {
        _associateToken(whbar);
        _associateToken(usdc);
        emit TokensAssociated(whbar, usdc);
    }

    // -------------------------------------------------------------------------
    // Public Pure & View Helpers (cross-verified against off-chain math)
    // -------------------------------------------------------------------------

    /// @notice Computes the oracle-derived minimum output in raw output token units.
    /// @param sellHbar True for WHBAR -> USDC, false for USDC -> WHBAR.
    /// @param amountIn Raw input token amount (WHBAR 8 dec, USDC 6 dec).
    /// @param oraclePrice Oracle price in USDC per HBAR with 8 decimals.
    /// @param _floorBps Slippage/band cushion in basis points (e.g. 130).
    function computeOracleFloor(bool sellHbar, uint256 amountIn, uint256 oraclePrice, uint16 _floorBps)
        public
        pure
        returns (uint256)
    {
        if (oraclePrice == 0 || _floorBps > BPS_DENOM) revert InvalidConfig();
        uint256 factor = BPS_DENOM - uint256(_floorBps);

        if (sellHbar) {
            // floor(amountIn * oraclePrice * (10_000 - floorBps) / 1e14)
            if (oraclePrice <= type(uint256).max / BPS_DENOM) {
                return TickMathMinimal.mulDiv(amountIn, oraclePrice * factor, 1e14);
            }
            return TickMathMinimal.mulDiv(TickMathMinimal.mulDiv(amountIn, oraclePrice, 1e10), factor, BPS_DENOM);
        } else {
            // floor(amountIn * 1e6 * (10_000 - floorBps) / oraclePrice)
            return TickMathMinimal.mulDiv(amountIn, USDC_SCALE * factor, oraclePrice);
        }
    }

    /// @notice Symmetric basis-point gap relative to the midpoint: floor(|a - b| * 20_000 / (a + b)).
    /// @dev Guaranteed symmetric: computeGapBps(a, b) == computeGapBps(b, a), and always < 20_000.
    function computeGapBps(uint256 a, uint256 b) public pure returns (uint256) {
        if (a == 0 || b == 0) revert InvalidConfig();
        uint256 diff = a >= b ? a - b : b - a;
        unchecked {
            uint256 sum = a + b;
            if (sum >= a) {
                return TickMathMinimal.mulDiv(diff, BPS_DENOM * 2, sum);
            }
            uint256 mid = (a >> 1) + (b >> 1) + (a & b & 1);
            return TickMathMinimal.mulDiv(diff, BPS_DENOM, mid);
        }
    }

    /// @notice Returns the total USD volume (8 decimals) executed within the rolling last 86,400 seconds.
    function rolling24hVolumeUsd() public view returns (uint256 total) {
        uint256 len = _volumeHistory.length;
        for (uint256 i = _volumeHead; i < len; ++i) {
            VolumeEntry storage entry = _volumeHistory[i];
            if (block.timestamp >= entry.ts && block.timestamp - entry.ts < ROLLING_WINDOW_SEC) {
                total += uint256(entry.usd8);
            }
        }
    }

    /// @notice Returns the number of unpruned entries currently in the rolling volume window.
    function activeVolumeEntryCount() external view returns (uint256) {
        return _volumeHistory.length - _volumeHead;
    }

    /// @notice Previews the current 30-minute pool mean tick and 8-decimal TWAP price in USDC per HBAR.
    function previewTwapPrice() external view returns (int24 meanTick, uint256 twapPrice) {
        return _readTwapPrice();
    }

    /// @notice Previews the validated Chainlink oracle price (HBAR/USD / USDC/USD in 8 decimals).
    function previewOraclePrice() external view returns (uint256 oraclePrice, uint256 hbarUsd, uint256 usdcUsd) {
        return _readOraclePrices();
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _setLimits(uint256 _maxTradeUsd, uint256 _maxDailyUsd, uint16 _maxGapBps, uint16 _floorBps) internal {
        if (
            _maxTradeUsd < MIN_TRADE_USD || _maxDailyUsd == 0 || _maxTradeUsd > _maxDailyUsd
                || _maxDailyUsd > type(uint192).max || _maxGapBps == 0 || _maxGapBps > MAX_BPS_CAP
                || _floorBps > MAX_BPS_CAP
        ) {
            revert InvalidConfig();
        }
        maxTradeUsd = _maxTradeUsd;
        maxDailyUsd = _maxDailyUsd;
        maxGapBps = _maxGapBps;
        floorBps = _floorBps;
        emit LimitsUpdated(_maxTradeUsd, _maxDailyUsd, _maxGapBps, _floorBps);
    }

    function _readOraclePrices() internal view returns (uint256 oraclePrice, uint256 hbarUsd, uint256 usdcUsd) {
        hbarUsd = _readValidatedFeed(hbarUsdFeed);
        usdcUsd = _readValidatedFeed(usdcUsdFeed);
        oraclePrice = TickMathMinimal.mulDiv(hbarUsd, PRICE_SCALE, usdcUsd);
        if (oraclePrice == 0) revert StaleOracle();
    }

    function _readValidatedFeed(address feed) internal view returns (uint256) {
        int256 answer;
        uint256 updatedAt;
        try AggregatorV3Interface(feed).latestRoundData() returns (
            uint80, int256 ans, uint256, uint256 upd, uint80
        ) {
            answer = ans;
            updatedAt = upd;
        } catch {
            revert StaleOracle();
        }

        if (
            answer <= 0 || updatedAt == 0 || updatedAt > block.timestamp
                || block.timestamp - updatedAt > MAX_ORACLE_STALENESS
        ) {
            revert StaleOracle();
        }

        // Fail-closed check of underlying Chainlink OffchainAggregator circuit-breaker bounds (minAnswer / maxAnswer).
        (bool okAgg, bytes memory aggData) =
            feed.staticcall(abi.encodeWithSelector(AggregatorV3Interface.aggregator.selector));
        if (!okAgg || aggData.length < 32) revert StaleOracle();

        address agg = abi.decode(aggData, (address));
        if (agg == address(0)) revert StaleOracle();

        (bool okMin, bytes memory minData) =
            agg.staticcall(abi.encodeWithSelector(IAggregatorBounds.minAnswer.selector));
        if (!okMin || minData.length < 32) revert StaleOracle();
        int192 minAns = abi.decode(minData, (int192));
        if (answer <= int256(minAns)) revert BoundHit();

        (bool okMax, bytes memory maxData) =
            agg.staticcall(abi.encodeWithSelector(IAggregatorBounds.maxAnswer.selector));
        if (!okMax || maxData.length < 32) revert StaleOracle();
        int192 maxAns = abi.decode(maxData, (int192));
        if (answer >= int256(maxAns)) revert BoundHit();

        return uint256(answer);
    }

    function _readTwapPrice() internal view returns (int24 meanTick, uint256 twapPrice) {
        uint32[] memory secondsAgos = new uint32[](2);
        secondsAgos[0] = twapWindow;
        secondsAgos[1] = 0;

        int56[] memory tickCumulatives;
        try ISaucerSwapV2Pool(pool).observe(secondsAgos) returns (
            int56[] memory ticks, uint160[] memory
        ) {
            tickCumulatives = ticks;
        } catch {
            revert TwapUnavailable();
        }

        if (tickCumulatives.length < 2) revert TwapUnavailable();

        int56 delta;
        unchecked {
            // Tick cumulatives wrap modulo 2^56 by Uniswap V3 design.
            delta = tickCumulatives[1] - tickCumulatives[0];
        }
        int56 window = int56(uint56(twapWindow));
        int56 meanTick56 = delta / window;
        // Always round toward -infinity (Uniswap V3 OracleLibrary convention).
        if (delta < 0 && (delta % window != 0)) {
            meanTick56 -= 1;
        }
        if (meanTick56 < int56(TickMathMinimal.MIN_TICK) || meanTick56 > int56(TickMathMinimal.MAX_TICK)) {
            revert TwapUnavailable();
        }

        meanTick = int24(meanTick56);
        twapPrice = TickMathMinimal.twapPriceUsdc8FromTick(meanTick);
        if (twapPrice == 0) revert TwapUnavailable();
    }

    function _pruneAndSum24h() internal returns (uint256 total) {
        uint256 head = _volumeHead;
        uint256 len = _volumeHistory.length;

        // Prune expired prefix (entries are pushed in non-decreasing timestamp order).
        while (head < len) {
            VolumeEntry storage entry = _volumeHistory[head];
            if (block.timestamp >= entry.ts && block.timestamp - entry.ts >= ROLLING_WINDOW_SEC) {
                delete _volumeHistory[head];
                unchecked {
                    ++head;
                }
            } else {
                break;
            }
        }
        _volumeHead = head;

        for (uint256 i = head; i < len;) {
            VolumeEntry storage entry = _volumeHistory[i];
            if (block.timestamp >= entry.ts && block.timestamp - entry.ts < ROLLING_WINDOW_SEC) {
                total += uint256(entry.usd8);
            }
            unchecked {
                ++i;
            }
        }
    }

    function _recordVolume(uint256 tradeUsd) internal {
        uint64 nowTs = uint64(block.timestamp);
        uint256 len = _volumeHistory.length;
        if (len > _volumeHead && _volumeHistory[len - 1].ts == nowTs) {
            _volumeHistory[len - 1].usd8 += uint192(tradeUsd);
        } else {
            _volumeHistory.push(VolumeEntry({ts: nowTs, usd8: uint192(tradeUsd)}));
        }
    }

    function _validateOracleAndVolume(bool sellHbar, uint256 amountIn)
        internal
        returns (uint256 oraclePrice, uint256 tradeUsd)
    {
        uint256 hbarUsd;
        uint256 usdcUsd;
        (oraclePrice, hbarUsd, usdcUsd) = _readOraclePrices();

        if (sellHbar) {
            tradeUsd = TickMathMinimal.mulDiv(amountIn, hbarUsd, WHBAR_SCALE);
            if (mulmod(amountIn, hbarUsd, WHBAR_SCALE) != 0) tradeUsd += 1;
        } else {
            tradeUsd = TickMathMinimal.mulDiv(amountIn, usdcUsd, USDC_SCALE);
            if (mulmod(amountIn, usdcUsd, USDC_SCALE) != 0) tradeUsd += 1;
        }
        if (tradeUsd < MIN_TRADE_USD) revert DustTrade();
        if (tradeUsd > maxTradeUsd) revert SizeLimit();

        uint256 rolling24h = _pruneAndSum24h();
        if (rolling24h + tradeUsd > maxDailyUsd) revert DailyLimit();
        uint256 len = _volumeHistory.length;
        bool willAppend = !(len > _volumeHead && _volumeHistory[len - 1].ts == uint64(block.timestamp));
        if (willAppend && len - _volumeHead >= MAX_VOLUME_ENTRIES) revert DailyLimit();
    }

    function _executeSwap(bool sellHbar, uint256 amountIn, uint256 minOut, uint256 deadline)
        internal
        returns (uint256 amountOut)
    {
        // Pair and fee are fixed by immutables; agent only picks direction.
        address tokenIn = sellHbar ? whbar : usdc;
        address tokenOut = sellHbar ? usdc : whbar;
        bytes memory path = abi.encodePacked(tokenIn, poolFee, tokenOut);
        uint256 outBalBefore = IERC20Minimal(tokenOut).balanceOf(address(this));

        // Reset non-zero residual allowance before approving exact amountIn (HTS-safe).
        if (IERC20Minimal(tokenIn).allowance(address(this), router) != 0) {
            _safeApprove(tokenIn, router, 0);
        }
        _safeApprove(tokenIn, router, amountIn);

        amountOut = ISwapRouter(router).exactInput(
            ISwapRouter.ExactInputParams({
                path: path,
                recipient: address(this),
                deadline: deadline,
                amountIn: amountIn,
                amountOutMinimum: minOut
            })
        );

        uint256 outBalAfter = IERC20Minimal(tokenOut).balanceOf(address(this));
        if (outBalAfter < outBalBefore) revert SlippageExceeded();
        uint256 received = outBalAfter - outBalBefore;
        if (amountOut < minOut || received < minOut) revert SlippageExceeded();

        // Always clear any residual allowance after swap.
        if (IERC20Minimal(tokenIn).allowance(address(this), router) != 0) {
            _safeApprove(tokenIn, router, 0);
        }
    }

    function _associateToken(address token) internal {
        int64 rc = IHederaTokenService(htsAddress).associateToken(address(this), token);
        if (rc != HTS_SUCCESS && rc != HTS_ALREADY_ASSOCIATED) {
            revert HtsAssociationFailed(rc);
        }
    }

    function _safeApprove(address token, address spender, uint256 value) internal {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Minimal.approve.selector, spender, value));
        if (!ok || (data.length > 0 && !abi.decode(data, (bool)))) {
            revert TokenTransferFailed();
        }
    }

    function _safeTransfer(address token, address to, uint256 value) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20Minimal.transfer.selector, to, value));
        if (!ok || (data.length > 0 && !abi.decode(data, (bool)))) {
            revert TokenTransferFailed();
        }
    }
}
