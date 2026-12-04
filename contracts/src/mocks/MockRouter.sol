// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ISwapRouter, IERC20Minimal} from "../interfaces/ExternalInterfaces.sol";
import {IAssayGuard} from "../interfaces/IAssayGuard.sol";

/// @title MockRouter
/// @notice Controllable SaucerSwap V2 SwapRouter mock supporting rate quotes, slippage faults, and reentrancy tests.
contract MockRouter is ISwapRouter {
    // Mode 1: if fixedAmountOut > 0, return fixedAmountOut; else return params.amountOutMinimum + bonusOut.
    uint256 public fixedAmountOut;
    bool public useFixedAmountOut;
    uint256 public bonusOut;
    bool public bypassMinOutCheck;
    bool public shortDeliver;
    bool public leaveResidualAllowance;

    // Optional reentrancy hook targeting AssayGuard.execute
    address public reenterTarget;
    IAssayGuard.Trade public reenterTrade;
    bool public reenterShouldPropagateRevert;
    bool public reenterAttempted;
    bool public reenterSucceeded;

    // Last call telemetry for assertions
    bytes public lastPath;
    address public lastRecipient;
    uint256 public lastDeadline;
    uint256 public lastAmountIn;
    uint256 public lastAmountOutMinimum;
    uint256 public swapCount;

    error RouterSlippage();
    error RouterDeadlineExpired();
    error InvalidPathLength();

    function setFixedAmountOut(uint256 amount, bool enabled) external {
        fixedAmountOut = amount;
        useFixedAmountOut = enabled;
    }

    function setBonusOut(uint256 bonus) external {
        bonusOut = bonus;
    }

    function setBypassMinOutCheck(bool flag) external {
        bypassMinOutCheck = flag;
    }

    function setShortDeliver(bool flag) external {
        shortDeliver = flag;
    }

    function setLeaveResidualAllowance(bool flag) external {
        leaveResidualAllowance = flag;
    }

    function configureReentrancy(address target, IAssayGuard.Trade calldata trade, bool propagateRevert) external {
        reenterTarget = target;
        reenterTrade = trade;
        reenterShouldPropagateRevert = propagateRevert;
        reenterAttempted = false;
        reenterSucceeded = false;
    }

    function exactInput(ExactInputParams calldata params) external payable override returns (uint256 amountOut) {
        if (params.deadline < block.timestamp) revert RouterDeadlineExpired();
        if (params.path.length != 43) revert InvalidPathLength();

        address tokenIn;
        address tokenOut;
        bytes memory path = params.path;
        assembly {
            tokenIn := shr(96, mload(add(path, 32)))
            tokenOut := shr(96, mload(add(path, 55)))
        }

        lastPath = params.path;
        lastRecipient = params.recipient;
        lastDeadline = params.deadline;
        lastAmountIn = params.amountIn;
        lastAmountOutMinimum = params.amountOutMinimum;
        swapCount += 1;

        uint256 pullAmount = leaveResidualAllowance && params.amountIn > 1 ? params.amountIn - 1 : params.amountIn;
        require(IERC20Minimal(tokenIn).transferFrom(msg.sender, address(this), pullAmount), "transferFrom failed");

        if (reenterTarget != address(0)) {
            reenterAttempted = true;
            if (reenterShouldPropagateRevert) {
                IAssayGuard(reenterTarget).execute(reenterTrade);
                reenterSucceeded = true;
            } else {
                try IAssayGuard(reenterTarget).execute(reenterTrade) {
                    reenterSucceeded = true;
                } catch {
                    reenterSucceeded = false;
                }
            }
        }

        amountOut = useFixedAmountOut ? fixedAmountOut : params.amountOutMinimum + bonusOut;
        if (!bypassMinOutCheck && amountOut < params.amountOutMinimum) {
            revert RouterSlippage();
        }

        uint256 deliverAmount = shortDeliver && amountOut > 0 ? amountOut - 1 : amountOut;
        if (deliverAmount > 0) {
            require(IERC20Minimal(tokenOut).transfer(params.recipient, deliverAmount), "transfer failed");
        }
    }
}
