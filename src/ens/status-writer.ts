import { encodeFunctionData, keccak256, parseAbi, toBytes, type Address, type Hex } from 'viem';
import type { ReasonCode, VerdictStatus } from '../types.js';
import { dnsEncodeName } from './resolver.js';

/** Custom ENSv2 text record key updated autonomously by the delegated agent key. */
export const AGENT_STATUS_KEY = 'agent-status' as const;

/**
 * ENSv2 Enhanced Access Control (EAC) resource ID for the `agent-status` text record.
 * PermissionedResolver scopes per-key text roles to `keccak256(bytes(key))`.
 */
export const AGENT_STATUS_RESOURCE_ID: Hex = keccak256(toBytes(AGENT_STATUS_KEY));

/**
 * Provisional EAC role bit for `ROLE_SET_TEXT` (`1 << 4`).
 * Verify exact role bitmap against the deployed Sepolia PermissionedResolver ABI before broadcasting.
 */
export const ROLE_SET_TEXT = 1n << 4n;

/**
 * ENSv2 PermissionedResolver ABI subset for agent-status updates and EAC delegation.
 *
 * IMPORTANT: Plain `grantRoles(uint256,uint256,address)` is intentionally DISABLED and
 * ALWAYS reverts on ENSv2 `PermissionedResolver`. Per-key permissions MUST be delegated
 * either at resolver deployment (`initialize`) or via `grantSetterRoles(...)`.
 */
export const PERMISSIONED_RESOLVER_ABI = parseAbi([
  'function setText(bytes name, string key, string value)',
  'function grantSetterRoles(uint256 resource, uint256 roleBitmap, address account)',
]);

/** Alternative calldata-scoping overload of `PermissionedResolver.grantSetterRoles`. */
export const PERMISSIONED_RESOLVER_SETTER_CALL_ABI = parseAbi([
  'function grantSetterRoles(bytes setterCalldata, address account)',
]);

/**
 * Formats a concise, machine-readable `agent-status` value for on-chain ENS storage.
 * Example: `ok:OK:sn-0042`
 */
export function formatAgentStatusValue(
  status: VerdictStatus,
  reason: ReasonCode,
  snapshotId: string,
): string {
  return `${status}:${reason}:${snapshotId}`;
}

/**
 * Encodes `PermissionedResolver.setText(bytes name, string key, string value)`
 * (selector `0xc7279f88`) using an RFC 1035 DNS-encoded ENSv2 name and key `"agent-status"`.
 */
export function encodeSetAgentStatus(name: string, status: string): Hex {
  const encodedName = dnsEncodeName(name);
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'setText',
    args: [encodedName, AGENT_STATUS_KEY, status],
  });
}

/**
 * Encodes `PermissionedResolver.grantSetterRoles(uint256 resource, uint256 roleBitmap, address account)`
 * scoped exclusively to `AGENT_STATUS_RESOURCE_ID` (`keccak256("agent-status")`).
 *
 * NOTE: Plain `grantRoles()` is disabled on ENSv2 `PermissionedResolver` and always reverts;
 * use `grantSetterRoles(...)` so the delegated agent key can ONLY update `agent-status` and
 * cannot modify addresses, endpoints, or ownership records.
 */
export function encodeGrantStatusRole(agentAddress: Address, roleBitmap: bigint): Hex {
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'grantSetterRoles',
    args: [BigInt(AGENT_STATUS_RESOURCE_ID), roleBitmap, agentAddress],
  });
}

/**
 * Encodes the calldata-scoping overload `PermissionedResolver.grantSetterRoles(bytes setterCalldata, address account)`
 * using a placeholder `setText(0x00, "agent-status", "")` call so the resolver derives both
 * the `setText` selector (`0xc7279f88`) and `"agent-status"` resource automatically.
 */
export function encodeGrantStatusSetterCall(agentAddress: Address): Hex {
  const placeholderSetText = encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'setText',
    args: ['0x00', AGENT_STATUS_KEY, ''],
  });
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_SETTER_CALL_ABI,
    functionName: 'grantSetterRoles',
    args: [placeholderSetText, agentAddress],
  });
}
