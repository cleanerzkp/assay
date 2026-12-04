// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IHederaTokenService} from "../interfaces/ExternalInterfaces.sol";

/// @title MockHTS
/// @notice Mock for Hedera Token Service system contract (0x167) token association tests.
contract MockHTS is IHederaTokenService {
    int64 public constant SUCCESS = 22;
    int64 public constant TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT = 194;

    mapping(address => mapping(address => bool)) public associated;
    bool public useForcedResponseCode;
    int64 public forcedResponseCode;

    function setForcedResponseCode(int64 code, bool enabled) external {
        forcedResponseCode = code;
        useForcedResponseCode = enabled;
    }

    function associateToken(address account, address token) external override returns (int64 responseCode) {
        if (useForcedResponseCode) {
            return forcedResponseCode;
        }
        if (associated[account][token]) {
            return TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT;
        }
        associated[account][token] = true;
        return SUCCESS;
    }
}
