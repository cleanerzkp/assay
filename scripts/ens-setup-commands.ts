import type { Address } from 'viem';
import { ENSV2_SEPOLIA, HEDERA_ADDRESSES } from '../src/config.js';
import {
  AGENT_STATUS_KEY,
  AGENT_STATUS_RESOURCE_ID,
  buildEnsip25RegistrationKey,
  dnsEncodeName,
  encodeGrantStatusRole,
  encodeGrantStatusSetterCall,
  encodeSetAgentStatus,
  HEDERA_TESTNET_ERC8004_ERC7930,
  ROLE_SET_TEXT,
} from '../src/ens/index.js';

/**
 * Generates ready-to-run, unsigned `@ensdomains/cli` commands and PermissionedResolver
 * calldata for Kacper's Owner wallet on Sepolia (ENSv2).
 *
 * Security invariant: reads ZERO private keys and never signs or broadcasts transactions.
 * All owner actions are signed offline/externally from Kacper's Owner wallet.
 */
function main(): void {
  const parentName = (process.env.ENS_PARENT || 'yourname.eth').trim().replace(/^\.+|\.+$/g, '');
  const rootName = (process.env.ENS_NAME || `assay.${parentName}`).trim();
  const refereeSubname = `referee.${rootName}`;
  const traderSubname = `trader.${rootName}`;

  const ownerAddress = (
    process.env.OWNER_ADDRESS || '0x1111111111111111111111111111111111111111'
  ).trim() as Address;
  const refereeAddress = (
    process.env.REFEREE_ADDRESS || '0x2222222222222222222222222222222222222222'
  ).trim() as Address;
  const traderEvmAddress = (
    process.env.TRADER_EVM_ADDRESS || '0x3333333333333333333333333333333333333333'
  ).trim() as Address;
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL || 'https://assay.example.com')
    .trim()
    .replace(/\/+$/, '');
  const hcsTopicId = (process.env.HCS_TOPIC_ID || '0.0.1234567').trim();
  const erc8004AgentId = (process.env.ERC8004_AGENT_ID || '1').trim();

  const ensip25Key = buildEnsip25RegistrationKey(erc8004AgentId, HEDERA_TESTNET_ERC8004_ERC7930);
  const hederaCoinType = Number(ENSV2_SEPOLIA.hederaCoinType);

  const rootRecords = [
    { type: 'address', coinType: 60, address: refereeAddress },
    { type: 'address', coinType: hederaCoinType, address: traderEvmAddress },
    {
      type: 'text',
      key: 'agent-context',
      value:
        'Price referee for AI agents on Hedera: signed, replayable HBAR/USDC verdicts over x402 ($0.01 USDC) with on-chain swap guard.',
    },
    { type: 'text', key: 'agent-endpoint[web]', value: `${publicBaseUrl}/v1/integrity/HBAR` },
    { type: 'text', key: 'agent-endpoint[mcp]', value: `${publicBaseUrl}/mcp` },
    { type: 'text', key: ensip25Key, value: '1' },
    {
      type: 'text',
      key: 'payment-preference',
      value: `USDC ${HEDERA_ADDRESSES.mainnet.usdcEntityId} on Hedera mainnet (eip155:295)`,
    },
    { type: 'text', key: 'hcs-topic', value: hcsTopicId },
    { type: 'text', key: AGENT_STATUS_KEY, value: 'ok' },
  ];

  const refereeRecords = [
    { type: 'address', coinType: 60, address: refereeAddress },
    { type: 'text', key: 'agent-endpoint[web]', value: `${publicBaseUrl}/v1/integrity/HBAR` },
    { type: 'text', key: 'agent-endpoint[mcp]', value: `${publicBaseUrl}/mcp` },
    { type: 'text', key: AGENT_STATUS_KEY, value: 'ok' },
  ];

  const traderRecords = [
    { type: 'address', coinType: hederaCoinType, address: traderEvmAddress },
    { type: 'text', key: 'hcs-topic', value: hcsTopicId },
    { type: 'text', key: AGENT_STATUS_KEY, value: 'ok' },
  ];

  const grantRefereeResourceCalldata = encodeGrantStatusRole(refereeAddress, ROLE_SET_TEXT);
  const grantTraderResourceCalldata = encodeGrantStatusRole(traderEvmAddress, ROLE_SET_TEXT);
  const grantRefereeSetterCalldata = encodeGrantStatusSetterCall(refereeAddress);
  const grantTraderSetterCalldata = encodeGrantStatusSetterCall(traderEvmAddress);
  const sampleRefereeSetText = encodeSetAgentStatus(refereeSubname, 'ok:OK:sn-0001');

  const lines = [
    '========================================================================',
    'ASSAY ENSv2 (Sepolia) OWNER SETUP COMMANDS — UNSIGNED CALLDATA WORKFLOW',
    '========================================================================',
    '',
    'Security note: Run these commands locally and sign with your Owner wallet.',
    'The Owner private key NEVER touches the Assay server.',
    '',
    'Resolved parameters:',
    `  Root name:              ${rootName}`,
    `  Fleet subnames:         ${refereeSubname}, ${traderSubname}`,
    `  Owner address:          ${ownerAddress}`,
    `  Referee signer (c=60):  ${refereeAddress}`,
    `  Trader EVM (0x80000127):${traderEvmAddress}`,
    `  Universal Resolver:     ${ENSV2_SEPOLIA.universalResolver}`,
    `  ERC-7930 (Hedera 296):  ${HEDERA_TESTNET_ERC8004_ERC7930}`,
    `  ENSIP-25 key:           ${ensip25Key}`,
    `  agent-status resource:  ${AGENT_STATUS_RESOURCE_ID}`,
    '',
    '------------------------------------------------------------------------',
    '0. Install official ENSv2 agent CLI preview (if not already installed)',
    '------------------------------------------------------------------------',
    'npm install -g "https://pkg.pr.new/ensdomains/ens-cli/@ensdomains/cli@main"',
    '',
    '------------------------------------------------------------------------',
    '1. Check parent pricing on Sepolia (if registering parent first)',
    '------------------------------------------------------------------------',
    `ens price ${parentName} --chain sepolia`,
    '',
    '------------------------------------------------------------------------',
    '2. Deploy OwnedResolver (PermissionedResolver) + initial root records',
    '------------------------------------------------------------------------',
    `ens resolver deploy ${ownerAddress} \\`,
    `  --name ${rootName} \\`,
    `  --records '${JSON.stringify(rootRecords)}' \\`,
    '  --chain sepolia \\',
    '  --json',
    '',
    '------------------------------------------------------------------------',
    '3. Deploy and link subregistry for parent & root fleet subtree',
    '------------------------------------------------------------------------',
    `ens subregistry deploy ${parentName} --chain sepolia --json`,
    `ens subregistry set ${parentName} --subregistry <PARENT_SUBREGISTRY_ADDRESS> --chain sepolia --json`,
    `ens subname create ${rootName} --owner ${ownerAddress} --resolver <ASSAY_RESOLVER_ADDRESS> --chain sepolia --json`,
    '',
    `ens subregistry deploy ${rootName} --chain sepolia --json`,
    `ens subregistry set ${rootName} --subregistry <ASSAY_SUBREGISTRY_ADDRESS> --chain sepolia --json`,
    '',
    '------------------------------------------------------------------------',
    '4. Create fleet subnames (referee. and trader.) and attach records',
    '------------------------------------------------------------------------',
    `ens resolver deploy ${ownerAddress} \\`,
    `  --name ${refereeSubname} \\`,
    `  --records '${JSON.stringify(refereeRecords)}' \\`,
    '  --chain sepolia \\',
    '  --json',
    `ens subname create ${refereeSubname} --owner ${ownerAddress} --resolver <REFEREE_RESOLVER_ADDRESS> --chain sepolia --json`,
    '',
    `ens resolver deploy ${ownerAddress} \\`,
    `  --name ${traderSubname} \\`,
    `  --records '${JSON.stringify(traderRecords)}' \\`,
    '  --chain sepolia \\',
    '  --json',
    `ens subname create ${traderSubname} --owner ${ownerAddress} --resolver <TRADER_RESOLVER_ADDRESS> --chain sepolia --json`,
    '',
    '------------------------------------------------------------------------',
    '5. Enhanced Access Control (EAC): delegate ONLY `agent-status` to agents',
    '------------------------------------------------------------------------',
    'IMPORTANT: Plain grantRoles() is DISABLED on ENSv2 PermissionedResolver and ALWAYS reverts.',
    'Grant scoped permissions with grantSetterRoles(...) from the Owner wallet:',
    '',
    `  DNS-encoded ${rootName}:        ${dnsEncodeName(rootName)}`,
    `  DNS-encoded ${refereeSubname}:  ${dnsEncodeName(refereeSubname)}`,
    `  DNS-encoded ${traderSubname}:   ${dnsEncodeName(traderSubname)}`,
    '',
    '  [A] grantSetterRoles(uint256 resource, uint256 roleBitmap, address account) calldata',
    `      (resource = keccak256("agent-status") = ${AGENT_STATUS_RESOURCE_ID}, ROLE_SET_TEXT = 0x${ROLE_SET_TEXT.toString(16)})`,
    `      Referee grant calldata: ${grantRefereeResourceCalldata}`,
    `      Trader  grant calldata: ${grantTraderResourceCalldata}`,
    '',
    '  [B] grantSetterRoles(bytes setterCalldata, address account) calldata (calldata-scoping overload):',
    `      Referee grant calldata: ${grantRefereeSetterCalldata}`,
    `      Trader  grant calldata: ${grantTraderSetterCalldata}`,
    '',
    '  [C] Sample agent-signed update (selector 0xc7279f88 = setText(bytes,string,string)):',
    `      ${refereeSubname} -> "ok:OK:sn-0001":`,
    `      ${sampleRefereeSetText}`,
    '',
    '------------------------------------------------------------------------',
    '6. Verify live resolution against Sepolia Universal Resolver',
    '------------------------------------------------------------------------',
    `curl -s "${publicBaseUrl}/v1/ens/resolve?name=${encodeURIComponent(rootName)}" | jq .`,
    '',
  ];

  console.log(lines.join('\n'));
}

main();
