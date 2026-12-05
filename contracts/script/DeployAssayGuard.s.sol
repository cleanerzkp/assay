// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ScriptBase} from "./ScriptBase.sol";
import {AssayGuard} from "../src/AssayGuard.sol";
import {IAssayGuard} from "../src/interfaces/IAssayGuard.sol";

/// @title DeployAssayGuard
/// @notice Deploys AssayGuard on Hedera Mainnet (chainId 295) or Hedera Testnet (chainId 296).
/// @dev Usage:
///      OWNER_ADDRESS=0x... OPERATOR_ADDRESS=0x... \
///      forge script script/DeployAssayGuard.s.sol:DeployAssayGuard \
///        --root contracts --rpc-url $HEDERA_RPC_URL --broadcast --legacy
contract DeployAssayGuard is ScriptBase {
    // Canonical Hedera Mainnet (chainId 295) addresses (EIP-55 checksummed)
    // SaucerSwap V2 pool 0.0.3964804 is CREATE2-deployed; on-chain HSCS calls MUST use its real EVM address (not long-zero 0x...3C7f84).
    address internal constant MAINNET_POOL = 0xC5B707348dA504E9Be1bD4E21525459830e7B11d; // 0.0.3964804
    address internal constant MAINNET_ROUTER = 0x00000000000000000000000000000000003c437A; // 0.0.3949434
    address internal constant MAINNET_WHBAR = 0x0000000000000000000000000000000000163B5a; // 0.0.1456986
    address internal constant MAINNET_USDC = 0x000000000000000000000000000000000006f89a; // 0.0.456858
    address internal constant MAINNET_HBAR_USD = 0xAF685FB45C12b92b5054ccb9313e135525F9b5d5;
    address internal constant MAINNET_USDC_USD = 0x2b358642c7C37b6e400911e4FE41770424a7349F;

    // Canonical Hedera Testnet (chainId 296) addresses (EIP-55 checksummed)
    // Pass POOL_ADDRESS explicitly on testnet (never reuse mainnet pool 0.0.3964804).
    address internal constant TESTNET_POOL = address(0);
    address internal constant TESTNET_ROUTER = 0x0000000000000000000000000000000000159398; // 0.0.1414040
    address internal constant TESTNET_WHBAR = 0x0000000000000000000000000000000000003aD2; // 0.0.15058
    address internal constant TESTNET_USDC = 0x0000000000000000000000000000000000068cDa; // 0.0.429274
    address internal constant TESTNET_HBAR_USD = 0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a;
    address internal constant TESTNET_USDC_USD = 0xb632a7e7e02d76c0Ce99d9C62c7a2d1B5F92B6B5;

    address internal constant HTS_SYSTEM_CONTRACT = address(0x167);
    uint24 internal constant DEFAULT_POOL_FEE = 1500; // 0.15%
    uint32 internal constant DEFAULT_TWAP_WINDOW = 1800; // 30 minutes

    event GuardDeployed(
        address indexed guard,
        uint256 indexed chainId,
        address owner,
        address operator,
        address pool,
        address hbarUsdFeed,
        address usdcUsdFeed
    );

    function run() external returns (AssayGuard guard) {
        bool isTestnet = block.chainid == 296;

        address ownerAddr = vm.envAddress("OWNER_ADDRESS");
        address operatorAddr = vm.envAddress("OPERATOR_ADDRESS");
        bool allowSame = vm.envOr("ALLOW_SAME_OWNER_OPERATOR", false);
        require(allowSame || ownerAddr != operatorAddr, "owner and operator keys must be separate");

        IAssayGuard.GuardInitParams memory params = IAssayGuard.GuardInitParams({
            owner: ownerAddr,
            operator: operatorAddr,
            router: vm.envOr("ROUTER_ADDRESS", isTestnet ? TESTNET_ROUTER : MAINNET_ROUTER),
            pool: vm.envOr("POOL_ADDRESS", isTestnet ? TESTNET_POOL : MAINNET_POOL),
            whbar: vm.envOr("WHBAR_ADDRESS", isTestnet ? TESTNET_WHBAR : MAINNET_WHBAR),
            usdc: vm.envOr("USDC_ADDRESS", isTestnet ? TESTNET_USDC : MAINNET_USDC),
            poolFee: uint24(vm.envOr("POOL_FEE", uint256(DEFAULT_POOL_FEE))),
            hbarUsdFeed: vm.envOr("HBAR_USD_FEED", isTestnet ? TESTNET_HBAR_USD : MAINNET_HBAR_USD),
            usdcUsdFeed: vm.envOr("USDC_USD_FEED", isTestnet ? TESTNET_USDC_USD : MAINNET_USDC_USD),
            twapWindow: uint32(vm.envOr("TWAP_WINDOW", uint256(DEFAULT_TWAP_WINDOW))),
            htsAddress: vm.envOr("HTS_ADDRESS", HTS_SYSTEM_CONTRACT),
            maxTradeUsd: vm.envOr("MAX_TRADE_USD_8", uint256(10e8)), // $10 default
            maxDailyUsd: vm.envOr("MAX_DAILY_USD_8", uint256(30e8)), // $30 default
            maxGapBps: uint16(vm.envOr("MAX_GAP_BPS", uint256(150))), // 1.50%
            floorBps: uint16(vm.envOr("FLOOR_BPS", uint256(130))) // 1.30%
        });

        bool doAssociate = vm.envOr("ASSOCIATE_TOKENS", false);

        vm.startBroadcast();
        guard = new AssayGuard(params);
        if (doAssociate) {
            guard.associateTokens();
        }
        vm.stopBroadcast();

        emit GuardDeployed(
            address(guard),
            block.chainid,
            params.owner,
            params.operator,
            params.pool,
            params.hbarUsdFeed,
            params.usdcUsdFeed
        );
    }
}
