import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildErc8004DryRunOutput,
  buildErc8004RegisterCalldata,
  DEFAULT_ERC8004_AGENT_URI,
  DEFAULT_ERC8004_REGISTRY,
  DEFAULT_HEDERA_TESTNET_RPC,
  ERC8004_IDENTITY_REGISTRY_ABI,
  executeErc8004Registration,
  extractMintedAgentIdFromLogs,
  parseRegisterErc8004Args,
} from '../scripts/register-erc8004.js';
import {
  buildHcs14RegistrationPayload,
  DEFAULT_HOL_BROKER_URL,
  DEFAULT_HOL_REGISTRY,
  HCS11_AI_AGENT_TYPE_AUTONOMOUS,
  HCS11_PROFILE_TYPE_AI_AGENT,
  Hcs14RegistrationSchema,
  parseRegisterHcs14Args,
  submitHcs14Registration,
} from '../scripts/register-hcs14.js';
import {
  buildHashScanVerificationPayload,
  checkSourcifyContractStatus,
  collectSoliditySources,
  DEFAULT_SOLC_VERSION,
  DEFAULT_SOURCIFY_BASE_URL,
  parseVerifyGuardArgs,
  submitHashScanVerification,
} from '../scripts/verify-guard-hashscan.js';
import {
  executeExternalBuy,
  HARD_MAX_BUY_USD,
  parseBuyExternalCliArgs,
} from '../scripts/buy-external-x402.js';
import {
  buildEnsStatusUpdatePlan,
  DEFAULT_AGENT_KEY_ENV,
  executeEnsStatusUpdate,
  parseEnsStatusCliArgs,
} from '../scripts/update-ens-status.js';
import {
  AGENT_STATUS_KEY,
  PERMISSIONED_RESOLVER_ABI,
} from '../src/ens/index.js';
import { createAssayStore } from '../src/db/index.js';
import { ENSV2_SEPOLIA } from '../src/config.js';
import { HCS_MAX_MESSAGE_BYTES, type HcsPublisher } from '../src/hcs/index.js';
import type { IAssayStore } from '../src/types.js';

const execFileAsync = promisify(execFile);
const TSX_CLI_PATH = resolve('node_modules/tsx/dist/cli.mjs');

async function runScriptDryRun(scriptRelPath: string, args: string[]): Promise<{
  stdout: string;
  stderr: string;
  json: Record<string, unknown>;
}> {
  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    [TSX_CLI_PATH, scriptRelPath, ...args],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ERC8004_PRIVATE_KEY: '',
        TESTNET_OWNER_PRIVATE_KEY: '',
        HOL_API_KEY: '',
        TRADER_PRIVATE_KEY: '',
        TEST_BUYER_PRIVATE_KEY: '',
      },
    },
  );
  const parsed = JSON.parse(stdout) as Record<string, unknown>;
  return { stdout, stderr, json: parsed };
}

describe('Saturday Deliverable 2 scripts', () => {
  const storesToClose: IAssayStore[] = [];
  const tempDirsToRemove: string[] = [];

  afterEach(() => {
    while (storesToClose.length > 0) {
      storesToClose.pop()?.close();
    }
    while (tempDirsToRemove.length > 0) {
      const dir = tempDirsToRemove.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('register-erc8004.ts', () => {
    it('encodes register(string agentURI) calldata with clean decodeFunctionData roundtrip', () => {
      const uri = 'https://assay.assayhbar.com/.well-known/erc8004-registration.json';
      const calldata = buildErc8004RegisterCalldata(uri);

      const decoded = decodeFunctionData({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        data: calldata,
      });

      expect(decoded.functionName).toBe('register');
      expect(decoded.args).toEqual([uri]);

      expect(() => buildErc8004RegisterCalldata('')).toThrow(/non-empty/i);
      expect(() => buildErc8004RegisterCalldata('javascript:alert(1)')).toThrow(/unsupported/i);
      expect(() => buildErc8004RegisterCalldata('https://assay.test/a b')).toThrow(/whitespace/i);
    });

    it('extracts minted agentId from Registered event and ERC-721 Transfer mint fallback', () => {
      const owner: Address = '0x1111111111111111111111111111111111111111';
      const otherAddr: Address = '0x2222222222222222222222222222222222222222';
      const uri = DEFAULT_ERC8004_AGENT_URI;

      const regTopics = encodeEventTopics({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        eventName: 'Registered',
        args: { agentId: 42n, owner },
      });
      const regData = encodeAbiParameters([{ type: 'string' }], [uri]);

      const transferMintTopics = encodeEventTopics({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        eventName: 'Transfer',
        args: { from: zeroAddress, to: owner, tokenId: 99n },
      });
      const transferNonMintTopics = encodeEventTopics({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        eventName: 'Transfer',
        args: { from: otherAddr, to: owner, tokenId: 7n },
      });

      // Registered takes priority over Transfer fallback and ignores unrelated registry addresses
      expect(
        extractMintedAgentIdFromLogs(
          [
            { address: otherAddr, topics: regTopics, data: regData },
            { address: DEFAULT_ERC8004_REGISTRY, topics: transferMintTopics, data: '0x' },
            { address: DEFAULT_ERC8004_REGISTRY, topics: regTopics, data: regData },
          ],
          DEFAULT_ERC8004_REGISTRY,
        ),
      ).toBe('42');

      // Falls back to ERC-721 Transfer mint when Registered is absent
      expect(
        extractMintedAgentIdFromLogs([
          { address: DEFAULT_ERC8004_REGISTRY, topics: transferNonMintTopics, data: '0x' },
          { address: DEFAULT_ERC8004_REGISTRY, topics: transferMintTopics, data: '0x' },
        ]),
      ).toBe('99');

      // Ignores non-mint transfers
      expect(
        extractMintedAgentIdFromLogs([
          { address: DEFAULT_ERC8004_REGISTRY, topics: transferNonMintTopics, data: '0x' },
        ]),
      ).toBeNull();
    });

    it('parses CLI args and builds private-key-free dry-run output with ENSIP-25 hint', () => {
      const defaults = parseRegisterErc8004Args(['--dry-run'], {});
      expect(defaults.agentUri).toBe(DEFAULT_ERC8004_AGENT_URI);
      expect(defaults.registry).toBe(DEFAULT_ERC8004_REGISTRY);
      expect(defaults.rpcUrl).toBe(DEFAULT_HEDERA_TESTNET_RPC);
      expect(defaults.dryRun).toBe(true);

      const custom = parseRegisterErc8004Args([
        '--uri=https://custom.assayhbar.com/reg.json',
        '--rpc-url',
        'https://testnet.hashio.io/api',
      ]);
      expect(custom.agentUri).toBe('https://custom.assayhbar.com/reg.json');
      expect(custom.dryRun).toBe(false);

      expect(() => parseRegisterErc8004Args(['--registry', 'not-an-address'])).toThrow(
        /Invalid ERC-8004 registry/,
      );
      expect(() => parseRegisterErc8004Args(['--unknown'])).toThrow(/Unknown argument/);

      const dryRun = buildErc8004DryRunOutput({ agentUri: DEFAULT_ERC8004_AGENT_URI });
      expect(dryRun.chainId).toBe(296);
      expect(dryRun.registry).toBe(DEFAULT_ERC8004_REGISTRY);
      expect(dryRun.castSendTemplate).toContain('--private-key "$ERC8004_PRIVATE_KEY"');
      expect(dryRun.castSendTemplate).toContain(`'${DEFAULT_ERC8004_AGENT_URI}'`);
      expect(dryRun.ensip25.textKeyTemplate).toContain('agent-registration[');

      const secretRpcDryRun = buildErc8004DryRunOutput({
        agentUri: DEFAULT_ERC8004_AGENT_URI,
        rpcUrl: 'https://user:secret@rpc.example/v2/my_secret_key',
      });
      expect(secretRpcDryRun.rpcUrl).toBe('$HEDERA_TESTNET_RPC_URL');
      expect(secretRpcDryRun.castSendTemplate).not.toContain('my_secret_key');
      expect(secretRpcDryRun.castSendTemplate).toContain('--rpc-url "$HEDERA_TESTNET_RPC_URL"');
    });

    it('executes live flow cleanly via injected viem clients and extracts agentId', async () => {
      const owner: Address = '0x3333333333333333333333333333333333333333';
      const txHash: Hex = `0x${'ab'.repeat(32)}`;
      const regTopics = encodeEventTopics({
        abi: ERC8004_IDENTITY_REGISTRY_ABI,
        eventName: 'Registered',
        args: { agentId: 108n, owner },
      });
      const regData = encodeAbiParameters([{ type: 'string' }], [DEFAULT_ERC8004_AGENT_URI]);

      const writeContract = vi.fn(async () => txHash);
      const waitForTransactionReceipt = vi.fn(async () => ({
        status: 'success' as const,
        logs: [{ address: DEFAULT_ERC8004_REGISTRY, topics: regTopics, data: regData }],
      }));

      const res = await executeErc8004Registration({
        agentUri: DEFAULT_ERC8004_AGENT_URI,
        walletClient: { account: { address: owner }, writeContract },
        publicClient: { waitForTransactionReceipt },
      });

      expect(writeContract).toHaveBeenCalledTimes(1);
      expect(waitForTransactionReceipt).toHaveBeenCalledWith({ hash: txHash });
      expect(res.agentId).toBe('108');
      expect(res.ensip25Key).toBe(
        'agent-registration[0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e][108]',
      );
      expect(res.hashScanUrl).toContain(`https://hashscan.io/testnet/transaction/${encodeURIComponent(txHash)}`);
    });
  });

  describe('register-hcs14.ts', () => {
    it('builds and Zod-validates Assay HOL AgentRegistrationRequest payload', () => {
      const payload = buildHcs14RegistrationPayload();
      expect(() => Hcs14RegistrationSchema.parse(payload)).not.toThrow();

      expect(payload.profile.version).toBe('1.0');
      expect(payload.profile.type).toBe(HCS11_PROFILE_TYPE_AI_AGENT);
      expect(payload.profile.display_name).toBe('Assay');
      expect(payload.profile.alias).toBe('assay-price-referee');
      expect(payload.profile.aiAgent.type).toBe(HCS11_AI_AGENT_TYPE_AUTONOMOUS);
      expect(payload.profile.aiAgent.capabilities).toEqual([8, 9, 10]);

      expect(payload.communicationProtocol).toBe('a2a');
      expect(payload.registry).toBe(DEFAULT_HOL_REGISTRY);
      expect(payload.endpoint).toBe('https://assay.assayhbar.com/.well-known/agent-card.json');

      expect(payload.metadata.network).toBe('hedera:mainnet');
      expect(payload.metadata.accountId).toBe('0.0.10976821');
      expect(payload.metadata.hcsTopicId).toBe('0.0.10976874');
      expect(payload.metadata.refereeSigner).toBe('0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd');
      expect(payload.metadata.x402Endpoint).toBe('https://assay.assayhbar.com/v1/integrity/HBAR');
      expect(payload.metadata.agentCardUrl).toBe('https://assay.assayhbar.com/.well-known/agent-card.json');
      expect(payload.metadata.mcpUrl).toBe('https://assay.assayhbar.com/mcp');
      expect(payload.metadata.erc8004RegistrationUrl).toBe(
        'https://assay.assayhbar.com/.well-known/erc8004-registration.json',
      );
      expect(payload.metadata.protocols).toEqual(['x402', 'mcp', 'a2a', 'hcs-14']);
      expect(payload.metadata.capabilities.length).toBeGreaterThan(0);
      expect(payload.metadata.payment).toEqual({
        protocol: 'x402',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        payTo: '0.0.10976821',
        priceOkUsd: 0.01,
        priceAlertUsd: 0.02,
      });

      const mcpPayload = buildHcs14RegistrationPayload({
        communicationProtocol: 'mcp',
        network: 'hedera:testnet',
      });
      expect(mcpPayload.communicationProtocol).toBe('mcp');
      expect(mcpPayload.endpoint).toBe('https://assay.assayhbar.com/mcp');
      expect(mcpPayload.metadata.payment.asset).toBe('0.0.429274');

      expect(() =>
        buildHcs14RegistrationPayload({ accountId: '0x1234' }),
      ).toThrow();
      expect(() =>
        buildHcs14RegistrationPayload({ refereeSigner: 'invalid-address' }),
      ).toThrow();
      expect(() =>
        buildHcs14RegistrationPayload({ endpoint: 'http://assay.assayhbar.com/v1/integrity/HBAR' }),
      ).toThrow();
      expect(() =>
        buildHcs14RegistrationPayload({ protocols: [] }),
      ).toThrow();
    });

    it('parses CLI options, sends x-api-key, extracts UAID, and gives auth hint on 401', async () => {
      const cliOpts = parseRegisterHcs14Args([
        '--broker-url',
        'https://hol.org/registry/api/v1/register',
        '--network',
        'testnet',
        '--protocol',
        'mcp',
        '--additional-registry',
        'erc-8004-hedera:testnet',
        '--ens-name',
        'assay.eth',
        '--erc8004-agent-id',
        '42',
        '--guard-address',
        '0x1111111111111111111111111111111111111111',
        '--dry-run',
      ]);
      expect(cliOpts.brokerUrl).toBe(DEFAULT_HOL_BROKER_URL);
      expect(cliOpts.network).toBe('hedera:testnet');
      expect(cliOpts.communicationProtocol).toBe('mcp');
      expect(cliOpts.additionalRegistries).toEqual(['erc-8004-hedera:testnet']);
      expect(cliOpts.dryRun).toBe(true);

      const payload = buildHcs14RegistrationPayload(cliOpts);
      expect(payload.additionalRegistries).toEqual(['erc-8004-hedera:testnet']);
      expect(payload.metadata.ensName).toBe('assay.eth');
      expect(payload.metadata.erc8004AgentId).toBe('42');
      expect(payload.metadata.guardAddress).toBe('0x1111111111111111111111111111111111111111');

      const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
        expect(init?.redirect).toBe('error');
        const headers = init?.headers as Record<string, string>;
        expect(headers['x-api-key']).toBe('test-hol-key');
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.communicationProtocol).toBe('mcp');
        expect(body.registry).toBe('hashgraph-online');
        return new Response(JSON.stringify({ ok: true, agent: { uaid: 'uaid:aid:assay:1' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      });

      const submitted = await submitHcs14Registration({
        payload,
        apiKey: 'test-hol-key',
        fetchFn: fetchMock as unknown as typeof fetch,
      });
      expect(submitted.status).toBe(201);
      expect(submitted.uaid).toBe('uaid:aid:assay:1');

      const unauthFetch = vi.fn(
        async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
      );
      await expect(
        submitHcs14Registration({
          payload,
          fetchFn: unauthFetch as unknown as typeof fetch,
        }),
      ).rejects.toThrow(/HOL_API_KEY/);
      expect(parseRegisterHcs14Args(['--broker-url', 'http://[::1]:3000/register']).brokerUrl).toBe(
        'http://[::1]:3000/register',
      );
    });
  });

  describe('verify-guard-hashscan.ts (Sourcify APIv2)', () => {
    it('collects AssayGuard.sol and all local .sol imports inside contracts/src/', () => {
      const sources = collectSoliditySources('contracts/src/AssayGuard.sol');
      const keys = Object.keys(sources);

      expect(keys).toEqual([
        'src/AssayGuard.sol',
        'src/interfaces/IAssayGuard.sol',
        'src/interfaces/ExternalInterfaces.sol',
        'src/libraries/TickMathMinimal.sol',
      ]);
      for (const key of keys) {
        expect(sources[key]?.content).toContain('pragma solidity ^0.8.30;');
      }
    });

    it('resolves multi-hop recursive imports and rejects imports escaping allowed source dir', () => {
      const dir = mkdtempSync(join(tmpdir(), 'assay-sol-'));
      tempDirsToRemove.push(dir);
      const srcDir = join(dir, 'src');
      const subDir = join(srcDir, 'sub');
      mkdirSync(subDir, { recursive: true });

      writeFileSync(
        join(srcDir, 'Root.sol'),
        `// SPDX-License-Identifier: MIT
// import "./IgnoredCommented.sol";
pragma solidity ^0.8.30;
import {Mid} from "./sub/Mid.sol";
contract Root {}`,
      );
      writeFileSync(
        join(subDir, 'Mid.sol'),
        `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;
import "../Leaf.sol";
library Mid {}`,
      );
      writeFileSync(
        join(srcDir, 'Leaf.sol'),
        `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;
interface Leaf {}`,
      );

      const collected = collectSoliditySources(join(srcDir, 'Root.sol'));
      expect(Object.keys(collected)).toEqual(['src/Root.sol', 'src/sub/Mid.sol', 'src/Leaf.sol']);

      // Without foundry.toml -> remappings omitted; with foundry.toml -> sorted remappings included
      const noTomlPayload = buildHashScanVerificationPayload({
        address: '0x000000000000000000000000000000000000dEaD',
        entryFile: join(srcDir, 'Root.sol'),
        contractName: 'Root',
      });
      expect(noTomlPayload.stdJsonInput.settings.remappings).toBeUndefined();

      writeFileSync(
        join(dir, 'foundry.toml'),
        `[profile.default]\nremappings = [\n  "z-lib/=lib/z/", # inline comment\n  "a-lib/=lib/a/"\n]\n`,
      );
      const withTomlPayload = buildHashScanVerificationPayload({
        address: '0x000000000000000000000000000000000000dEaD',
        entryFile: join(srcDir, 'Root.sol'),
        contractName: 'Root',
      });
      expect(withTomlPayload.stdJsonInput.settings.remappings).toEqual([
        'a-lib/=lib/a/',
        'z-lib/=lib/z/',
      ]);

      writeFileSync(
        join(srcDir, 'BadEscape.sol'),
        `pragma solidity ^0.8.30;\nimport "../../Outside.sol";\ncontract BadEscape {}`,
      );
      expect(() => collectSoliditySources(join(srcDir, 'BadEscape.sol'))).toThrow(/escapes/i);
    });

    it('builds Sourcify APIv2 payload (stdJsonInput, compilerVersion, contractIdentifier, optional creationTransactionHash)', () => {
      const guardAddr: Address = '0x000000000000000000000000000000000000dEaD';
      const payload = buildHashScanVerificationPayload({
        address: guardAddr,
        network: 'mainnet',
        contractName: 'AssayGuard',
      });

      expect(payload.baseUrl).toBe(DEFAULT_SOURCIFY_BASE_URL);
      expect(payload.verifyEndpoint).toBe(
        `https://sourcify.dev/server/v2/verify/295/${guardAddr}`,
      );
      expect(payload.checkEndpoint).toBe(
        `https://sourcify.dev/server/v2/contract/295/${guardAddr}`,
      );
      expect(payload.chain).toBe('295');
      expect(payload.chainId).toBe(295);
      expect(payload.compilerVersion).toBe(DEFAULT_SOLC_VERSION);
      expect(payload.contractIdentifier).toBe('src/AssayGuard.sol:AssayGuard');
      expect('creationTransactionHash' in payload.requestBody).toBe(false);
      expect(payload.hashScanUrl).toBe(`https://hashscan.io/mainnet/contract/${guardAddr}`);
      expect(payload.foundryCommand).toContain(
        `forge verify-contract ${guardAddr} src/AssayGuard.sol:AssayGuard --root contracts --chain-id 295 --verifier sourcify --verifier-url "https://sourcify.dev/server"`,
      );

      expect(payload.stdJsonInput.language).toBe('Solidity');
      expect(payload.stdJsonInput.settings.evmVersion).toBe('prague');
      expect(payload.stdJsonInput.settings.optimizer).toEqual({
        enabled: true,
        runs: 200,
      });
      expect(payload.stdJsonInput.settings.outputSelection).toEqual({
        '*': {
          '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'],
        },
      });
      expect(payload.stdJsonInput.settings.remappings).toEqual([
        '@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/',
        'forge-std/=lib/forge-std/src/',
      ]);
      expect(Object.keys(payload.stdJsonInput.sources)).toEqual([
        'src/AssayGuard.sol',
        'src/interfaces/IAssayGuard.sol',
        'src/interfaces/ExternalInterfaces.sol',
        'src/libraries/TickMathMinimal.sol',
      ]);
      expect(payload.requestBody.stdJsonInput).toEqual(payload.stdJsonInput);
      expect(payload.requestBody.compilerVersion).toBe('0.8.30+commit.73712a01');
      expect(payload.requestBody.contractIdentifier).toBe('src/AssayGuard.sol:AssayGuard');

      const creationTx = `0x${'11'.repeat(32)}`;
      const withTx = buildHashScanVerificationPayload({
        address: guardAddr,
        network: 'testnet',
        endpoint: 'https://custom-sourcify.example/server/',
        compilerVersion: 'v0.8.30+commit.73712a01',
        creationTransactionHash: creationTx,
      });
      expect(withTx.chain).toBe('296');
      expect(withTx.verifyEndpoint).toBe(
        `https://custom-sourcify.example/server/v2/verify/296/${guardAddr}`,
      );
      expect(withTx.requestBody.compilerVersion).toBe('0.8.30+commit.73712a01');
      expect(withTx.requestBody.creationTransactionHash).toBe(creationTx);

      expect(() =>
        buildHashScanVerificationPayload({ address: '0xbad' }),
      ).toThrow(/Invalid deployed contract EVM address/);
      expect(() =>
        buildHashScanVerificationPayload({
          address: guardAddr,
          creationTransactionHash: '0x1234',
        }),
      ).toThrow(/Invalid creation transaction hash/);
      expect(() => parseVerifyGuardArgs(['--dry-run'])).toThrow(/Missing required --address/);
    });

    it('handles 202 async job polling, --no-poll, 409 already_verified, job error, and --check-only', async () => {
      const guardAddr: Address = '0x000000000000000000000000000000000000dEaD';
      const payload = buildHashScanVerificationPayload({
        address: guardAddr,
        network: 'testnet',
      });

      // 1. 202 + polling (incomplete -> exact_match)
      let pollCalls = 0;
      const asyncFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'POST') {
          expect(url).toBe(`https://sourcify.dev/server/v2/verify/296/${guardAddr}`);
          return new Response(JSON.stringify({ verificationId: 'job-123' }), { status: 202 });
        }
        pollCalls += 1;
        expect(url).toBe('https://sourcify.dev/server/v2/verify/job-123');
        if (pollCalls === 1) {
          return new Response(
            JSON.stringify({ isJobCompleted: false, verificationId: 'job-123' }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            isJobCompleted: true,
            verificationId: 'job-123',
            contract: { match: 'exact_match', chainId: '296', address: guardAddr },
          }),
          { status: 200 },
        );
      });

      const sleepFn = vi.fn(async () => {});
      const polled = await submitHashScanVerification(payload, {
        fetchFn: asyncFetch as unknown as typeof fetch,
        pollIntervalMs: 1,
        sleepFn,
      });
      expect(polled.verified).toBe(true);
      expect(polled.match).toBe('exact_match');
      expect(polled.verificationId).toBe('job-123');
      expect(pollCalls).toBe(2);
      expect(sleepFn).toHaveBeenCalledTimes(1);

      // 2. --no-poll returns immediately on 202
      const noPollFetch = vi.fn(
        async () => new Response(JSON.stringify({ verificationId: 'job-nopoll' }), { status: 202 }),
      );
      const pendingRes = await submitHashScanVerification(payload, {
        fetchFn: noPollFetch as unknown as typeof fetch,
        noPoll: true,
      });
      expect(pendingRes.verified).toBe(false);
      expect(pendingRes.pending).toBe(true);
      expect(pendingRes.verificationId).toBe('job-nopoll');
      expect(noPollFetch).toHaveBeenCalledTimes(1);

      // 3. 409 already_verified treated cleanly as verified
      const alreadyFetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              customCode: 'already_verified',
              message: 'Contract is already verified',
            }),
            { status: 409 },
          ),
      );
      const alreadyRes = await submitHashScanVerification(payload, {
        fetchFn: alreadyFetch as unknown as typeof fetch,
      });
      expect(alreadyRes.verified).toBe(true);
      expect(alreadyRes.alreadyVerified).toBe(true);
      expect(alreadyRes.status).toBe(409);

      // 4. Job failure surfaces error.customCode + error.message
      const failJobFetch = vi.fn(async (_input: string | URL, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return new Response(JSON.stringify({ verificationId: 'job-fail' }), { status: 202 });
        }
        return new Response(
          JSON.stringify({
            isJobCompleted: true,
            verificationId: 'job-fail',
            error: {
              customCode: 'no_match',
              message: 'Compiled bytecode did not match deployed bytecode',
            },
          }),
          { status: 200 },
        );
      });
      await expect(
        submitHashScanVerification(payload, {
          fetchFn: failJobFetch as unknown as typeof fetch,
          pollIntervalMs: 0,
        }),
      ).rejects.toThrow(/\[no_match\]: Compiled bytecode did not match/);

      // 5. HTTP 400 error surfaces cleanly
      const badReqFetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({ customCode: 'invalid_parameter', message: 'Bad compilerVersion' }),
            { status: 400 },
          ),
      );
      await expect(
        submitHashScanVerification(payload, {
          fetchFn: badReqFetch as unknown as typeof fetch,
        }),
      ).rejects.toThrow(/HTTP 400.*\[invalid_parameter\]: Bad compilerVersion/);

      // 6. --check-only lookup (200 verified & 404 unverified)
      const checkOkFetch = vi.fn(
        async () =>
          new Response(JSON.stringify({ match: 'match', chainId: '296', address: guardAddr }), {
            status: 200,
          }),
      );
      const okCheck = await checkSourcifyContractStatus({
        address: guardAddr,
        network: 'testnet',
        fetchFn: checkOkFetch as unknown as typeof fetch,
      });
      expect(okCheck.verified).toBe(true);
      expect(okCheck.match).toBe('match');

      const check404Fetch = vi.fn(async () => new Response('Not Found', { status: 404 }));
      const missCheck = await checkSourcifyContractStatus({
        address: guardAddr,
        network: 'testnet',
        fetchFn: check404Fetch as unknown as typeof fetch,
      });
      expect(missCheck.verified).toBe(false);
      expect(missCheck.match).toBeNull();
    });
  });

  describe('buy-external-x402.ts', () => {
    it('validates HTTPS URLs, Hedera 0.0.x IDs, and $0.05 spend cap', async () => {
      const valid = parseBuyExternalCliArgs([
        '--url',
        'https://partner.example.com/v1/signal',
        '--payee',
        'partner-agent',
        '--dry-run',
      ]);
      expect(valid.network).toBe('mainnet');
      expect(valid.maxUsd).toBe(HARD_MAX_BUY_USD);
      expect(valid.accountId).toBe('0.0.10976821');
      expect(valid.topicId).toBe('0.0.10976874');
      expect(valid.dryRun).toBe(true);

      // Disallowed plain HTTP on external host
      expect(() =>
        parseBuyExternalCliArgs([
          '--url',
          'http://partner.example.com/v1/signal',
          '--payee',
          'partner-agent',
        ]),
      ).toThrow(/https:\/\//i);

      // Invalid Hedera account / topic IDs
      expect(() =>
        parseBuyExternalCliArgs([
          '--url',
          'https://partner.example.com/v1/signal',
          '--payee',
          'partner-agent',
          '--account-id',
          '0x1111111111111111111111111111111111111111',
        ]),
      ).toThrow(/Invalid Hedera accountId/);
      expect(() =>
        parseBuyExternalCliArgs([
          '--url',
          'https://partner.example.com/v1/signal',
          '--payee',
          'partner-agent',
          '--topic-id',
          'bad-topic',
        ]),
      ).toThrow(/Invalid Hedera topicId/);

      // Spend cap > $0.05 rejected unless --allow-higher-cap
      expect(() =>
        parseBuyExternalCliArgs([
          '--url',
          'https://partner.example.com/v1/signal',
          '--payee',
          'partner-agent',
          '--max-usd',
          '0.06',
        ]),
      ).toThrow(/hard spend cap/i);

      const higher = parseBuyExternalCliArgs([
        '--url',
        'https://partner.example.com/v1/signal',
        '--payee',
        'partner-agent',
        '--max-usd',
        '0.10',
        '--allow-higher-cap',
      ]);
      expect(higher.maxUsd).toBe(0.1);
      expect(higher.allowHigherCap).toBe(true);

      // Dry run must NOT touch network or keys
      const dryRunRes = await executeExternalBuy({
        url: 'https://partner.example.com/v1/signal',
        payeeLabel: 'partner-agent',
        dryRun: true,
        nowSec: 1_765_000_000,
      });
      expect(dryRunRes.dryRun).toBe(true);
      if (dryRunRes.dryRun) {
        expect(dryRunRes.plannedHcsMessage.type).toBe('cost');
        expect(dryRunRes.plannedHcsBytes).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);
      }
    });

    it('executes end-to-end purchase into SQLite and drains cost message to HCS under 1024 bytes', async () => {
      const store = createAssayStore(':memory:');
      storesToClose.push(store);

      const receiptHeader = Buffer.from(
        JSON.stringify({
          transaction: '0.0.10976821@1765000010.000000000',
          amount: '10000',
          amountUsd: 0.01,
          asset: '0.0.456858',
        }),
        'utf8',
      ).toString('base64');

      const mockFetch = vi.fn(async () => {
        return new Response(JSON.stringify({ signal: 'bullish', confidence: 0.91 }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'PAYMENT-RESPONSE': receiptHeader,
          },
        });
      });

      const publishedMessages: Array<{ topicId: string; message: string }> = [];
      const mockPublisher: HcsPublisher = {
        submitMessage: vi.fn(async (topicId: string, message: string) => {
          publishedMessages.push({ topicId, message });
          return {
            sequenceNumber: 1,
            txId: '0.0.10976821@1765000012.000000000',
          };
        }),
      };

      const res = await executeExternalBuy({
        url: 'https://partner.example.com/v1/signal',
        payeeLabel: 'partner-agent',
        network: 'mainnet',
        maxUsd: 0.05,
        accountId: '0.0.10976821',
        topicId: '0.0.10976874',
        fetchWithPayment: mockFetch as unknown as typeof fetch,
        store,
        publisher: mockPublisher,
        nowSec: 1_765_000_015,
      });

      expect(res.dryRun).toBe(false);
      if (!res.dryRun) {
        expect(res.bought.amountUsd).toBe(0.01);
        expect(res.bought.paymentTxHash).toBe('0.0.10976821@1765000010.000000000');
        expect(res.drainResult?.sent).toBe(1);
        expect(res.drainResult?.failed).toBe(0);
      }

      expect(store.getPendingHcs()).toHaveLength(0);
      expect(publishedMessages).toHaveLength(1);

      const sent = publishedMessages[0]!;
      expect(sent.topicId).toBe('0.0.10976874');
      expect(Buffer.byteLength(sent.message, 'utf8')).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);

      const parsedMsg = JSON.parse(sent.message) as Record<string, unknown>;
      expect(parsedMsg.type).toBe('cost');
      expect(parsedMsg.payee).toBe('partner-agent');
      expect(parsedMsg.amountUsd).toBe(0.01);
      expect(parsedMsg.txHash).toBe('0.0.10976821@1765000010.000000000');
    });

    it('enforces real createHederaX402Fetch spend cap and logs 402->200 cost via generated test key', async () => {
      const store = createAssayStore(':memory:');
      storesToClose.push(store);

      const ephemeralKey = generatePrivateKey();
      const ephemeralAddr = privateKeyToAccount(ephemeralKey).address;
      expect(ephemeralAddr).toMatch(/^0x[0-9a-fA-F]{40}$/);

      // 402 requesting $0.06 (60000 raw) must fail BEFORE signing when cap is $0.05
      const expensiveChallenge = Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepts: [
            {
              scheme: 'exact',
              network: 'hedera:mainnet',
              asset: '0.0.456858',
              amount: '60000',
              payTo: '0.0.999999',
              maxTimeoutSeconds: 60,
              extra: { feePayer: '0.0.10571514' },
            },
          ],
        }),
        'utf8',
      ).toString('base64');

      const overCapBaseFetch = vi.fn(
        async () =>
          new Response('Payment Required', {
            status: 402,
            headers: { 'PAYMENT-REQUIRED': expensiveChallenge },
          }),
      );

      const mockPublisher: HcsPublisher = {
        submitMessage: vi.fn(async () => ({ sequenceNumber: 1, txId: 'hcs-tx-1' })),
      };

      await expect(
        executeExternalBuy({
          url: 'https://expensive-partner.example/v1/feed',
          payeeLabel: 'expensive-partner',
          network: 'mainnet',
          maxUsd: 0.05,
          accountId: '0.0.10976821',
          topicId: '0.0.10976874',
          privateKey: ephemeralKey,
          baseFetch: overCapBaseFetch as unknown as typeof fetch,
          store,
          publisher: mockPublisher,
        }),
      ).rejects.toThrow(/X402_SPEND_CAP_EXCEEDED/);
      expect(overCapBaseFetch).toHaveBeenCalledTimes(1);

      // Legit $0.02 402 -> 200 retry succeeds via createHederaX402Fetch and drains cost row to HCS
      const legitChallenge = Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepts: [
            {
              scheme: 'exact',
              network: 'hedera:mainnet',
              asset: '0.0.456858',
              amount: '20000',
              payTo: '0.0.999999',
              maxTimeoutSeconds: 60,
              extra: { feePayer: '0.0.10571514' },
            },
          ],
        }),
        'utf8',
      ).toString('base64');
      const settleReceipt = Buffer.from(
        JSON.stringify({
          transaction: '0.0.10976821@1765000020.000000000',
          amountUsd: 0.02,
        }),
        'utf8',
      ).toString('base64');

      let step = 0;
      const twoStepBaseFetch = vi.fn(async () => {
        step += 1;
        if (step === 1) {
          return new Response('Payment Required', {
            status: 402,
            headers: { 'PAYMENT-REQUIRED': legitChallenge },
          });
        }
        return new Response(JSON.stringify({ priceFeedOk: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'PAYMENT-RESPONSE': settleReceipt,
          },
        });
      });

      const drainedMessages: string[] = [];
      const capturingPublisher: HcsPublisher = {
        submitMessage: vi.fn(async (_topicId, message) => {
          drainedMessages.push(message);
          return { sequenceNumber: 2, txId: 'hcs-tx-2' };
        }),
      };

      const buyRes = await executeExternalBuy({
        url: 'https://peer-partner.example/v1/feed',
        payeeLabel: 'peer-partner',
        network: 'mainnet',
        maxUsd: 0.05,
        accountId: '0.0.10976821',
        topicId: '0.0.10976874',
        privateKey: ephemeralKey,
        baseFetch: twoStepBaseFetch as unknown as typeof fetch,
        store,
        publisher: capturingPublisher,
        nowSec: 1_765_000_025,
      });

      expect(buyRes.dryRun).toBe(false);
      expect(twoStepBaseFetch).toHaveBeenCalledTimes(2);
      expect(drainedMessages).toHaveLength(1);
      const drainedJson = JSON.parse(drainedMessages[0]!) as Record<string, unknown>;
      expect(drainedJson.type).toBe('cost');
      expect(drainedJson.amountUsd).toBe(0.02);
      expect(drainedJson.payee).toBe('peer-partner');
      expect(Buffer.byteLength(drainedMessages[0]!, 'utf8')).toBeLessThanOrEqual(
        HCS_MAX_MESSAGE_BYTES,
      );
    });
  });

  describe('CLI --dry-run executions (offline)', () => {
    it('executes all 4 scripts cleanly with --dry-run and zero secrets', async () => {
      const erc8004 = await runScriptDryRun('scripts/register-erc8004.ts', ['--dry-run']);
      expect(erc8004.stderr).toBe('');
      expect(erc8004.json.dryRun).toBe(true);
      expect(erc8004.json.chainId).toBe(296);
      expect(erc8004.json.registry).toBe(DEFAULT_ERC8004_REGISTRY);
      expect(typeof erc8004.json.calldata).toBe('string');

      const hcs14 = await runScriptDryRun('scripts/register-hcs14.ts', ['--dry-run']);
      expect(hcs14.stderr).toBe('');
      expect(hcs14.json.dryRun).toBe(true);
      expect(hcs14.json.brokerUrl).toBe(DEFAULT_HOL_BROKER_URL);
      const hcs14Payload = hcs14.json.payload as Record<string, unknown>;
      expect(hcs14Payload.communicationProtocol).toBe('a2a');
      expect(hcs14Payload.registry).toBe(DEFAULT_HOL_REGISTRY);
      expect((hcs14Payload.profile as Record<string, unknown>).alias).toBe('assay-price-referee');
      expect((hcs14Payload.profile as Record<string, unknown>).type).toBe(1);

      const creationTx = `0x${'11'.repeat(32)}`;
      const verify = await runScriptDryRun('scripts/verify-guard-hashscan.ts', [
        '--dry-run',
        '--address',
        '0x000000000000000000000000000000000000dEaD',
        '--network',
        'testnet',
        '--creation-tx',
        creationTx,
      ]);
      expect(verify.stderr).toBe('');
      expect(verify.json.dryRun).toBe(true);
      expect(verify.json.baseUrl).toBe(DEFAULT_SOURCIFY_BASE_URL);
      expect(verify.json.endpoint).toBe(
        'https://sourcify.dev/server/v2/verify/296/0x000000000000000000000000000000000000dEaD',
      );
      expect(verify.json.chainId).toBe(296);
      expect(verify.json.evmVersion).toBe('prague');
      expect(verify.json.compilerVersion).toBe(DEFAULT_SOLC_VERSION);
      expect(verify.json.contractIdentifier).toBe('src/AssayGuard.sol:AssayGuard');
      expect(verify.json.creationTransactionHash).toBe(creationTx);
      expect(verify.json.foundryCommand).toContain('--root contracts --chain-id 296 --verifier sourcify');
      expect(verify.json.sourceKeys).toEqual([
        'src/AssayGuard.sol',
        'src/interfaces/IAssayGuard.sol',
        'src/interfaces/ExternalInterfaces.sol',
        'src/libraries/TickMathMinimal.sol',
      ]);

      const buy = await runScriptDryRun('scripts/buy-external-x402.ts', [
        '--url',
        'https://partner.example.com/v1/signal',
        '--payee',
        'partner-agent',
        '--dry-run',
      ]);
      expect(buy.stderr).toBe('');
      expect(buy.json.dryRun).toBe(true);
      expect(buy.json.maxAmountUsdcRaw).toBe('50000');
      expect((buy.json.plannedHcsMessage as Record<string, unknown>).type).toBe('cost');
      expect(Number(buy.json.plannedHcsBytes)).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);

      const ensStatus = await runScriptDryRun('scripts/update-ens-status.ts', [
        '--dry-run',
        '--name',
        'referee.assay.eth',
        '--resolver',
        '0x000000000000000000000000000000000000dEaD',
        '--status',
        'ok',
        '--reason',
        'OK',
        '--snapshot-id',
        'sn-0042',
      ]);
      expect(ensStatus.stderr).toBe('');
      expect(ensStatus.json.dryRun).toBe(true);
      expect(ensStatus.json.chain).toBe('sepolia');
      expect(ensStatus.json.value).toBe('ok:OK:sn-0042');
      expect(String(ensStatus.json.calldata)).toMatch(/^0xc7279f88/);
    }, 30_000);
  });

  describe('scripts/update-ens-status.ts (Sepolia delegated agent-status updater)', () => {
    const exampleRpc = 'https://fixture-user:fixture-pass@rpc.example/fixture-path?token=fixture-query';
    const statusArgs = ['--name', 'referee.assay.eth', '--resolver', '0x000000000000000000000000000000000000dEaD'];

    it('keeps custom RPC credentials out of dry-run output, command templates, and argument errors', async () => {
      const { stdout, stderr, json } = await runScriptDryRun('scripts/update-ens-status.ts', [
        ...statusArgs, '--rpc-url', exampleRpc, '--dry-run',
      ]);
      expect(stdout + stderr).not.toMatch(/fixture-(user|pass|path|query)/);
      expect(json.castSendTemplate).toContain('--rpc-url "$SEPOLIA_RPC_URL"');
      expect(() => buildEnsStatusUpdatePlan(parseEnsStatusCliArgs([
        ...statusArgs, '--rpc-url', 'fixture-path',
      ]))).toThrow(/^Invalid rpcUrl URL$/);
    });

    it('requires deployed bytecode before sending and reports failures without RPC diagnostics', async () => {
      const plan = buildEnsStatusUpdatePlan(parseEnsStatusCliArgs([...statusArgs, '--rpc-url', exampleRpc]));
      const walletClient = { account: { address: zeroAddress }, sendTransaction: vi.fn() };
      const publicClient = {
        getCode: vi.fn().mockResolvedValue(undefined),
        call: vi.fn(),
        waitForTransactionReceipt: vi.fn(),
        getEnsText: vi.fn(),
      };
      await expect(executeEnsStatusUpdate(plan, { publicClient, walletClient })).rejects.toThrow(/no (deployed )?(byte)?code/i);
      expect(publicClient.getCode).toHaveBeenCalledWith({ address: plan.resolver });
      expect(publicClient.call).not.toHaveBeenCalled();
      expect(walletClient.sendTransaction).not.toHaveBeenCalled();

      publicClient.getCode.mockRejectedValue(new Error('Request failed for ' + exampleRpc));
      const failure = await executeEnsStatusUpdate(plan, { publicClient, walletClient }).catch(e => e);
      expect(failure).toBeInstanceOf(Error);
      expect(failure.message).not.toContain('fixture-');
    });

    it('rejects a successful receipt when the ENS record at that block differs from the intended value', async () => {
      const plan = buildEnsStatusUpdatePlan(parseEnsStatusCliArgs(statusArgs));
      const txHash = `0x${'ab'.repeat(32)}` as Hex;
      const publicClient = {
        getCode: vi.fn().mockResolvedValue('0x6000'),
        call: vi.fn(),
        waitForTransactionReceipt: vi.fn().mockResolvedValue({ status: 'success', blockNumber: 23n }),
        getEnsText: vi.fn().mockResolvedValue('old status'),
      };
      const walletClient = { account: { address: zeroAddress }, sendTransaction: vi.fn().mockResolvedValue(txHash) };
      await expect(executeEnsStatusUpdate(plan, { publicClient, walletClient })).rejects.toThrow(new RegExp(txHash));
      expect(publicClient.getEnsText).toHaveBeenCalledWith({
        name: plan.name,
        key: AGENT_STATUS_KEY,
        universalResolverAddress: ENSV2_SEPOLIA.universalResolver,
        blockNumber: 23n,
      });
    });

    it('encodes exact setText calldata, rejects *OWNER* --key-env, and rejects zero resolver in live mode', () => {
      const opts = parseEnsStatusCliArgs([
        '--dry-run',
        '--name',
        'referee.assay.eth',
        '--resolver',
        '0x000000000000000000000000000000000000dEaD',
        '--status',
        'ok',
        '--reason',
        'OK',
        '--snapshot-id',
        'sn-0042',
      ]);
      const plan = buildEnsStatusUpdatePlan(opts);
      expect(plan.keyEnv).toBe(DEFAULT_AGENT_KEY_ENV);
      expect(plan.value).toBe('ok:OK:sn-0042');
      expect(plan.calldata.startsWith('0xc7279f88')).toBe(true);

      const decoded = decodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        data: plan.calldata,
      });
      expect(decoded.functionName).toBe('setText');
      expect(decoded.args[1]).toBe(AGENT_STATUS_KEY);
      expect(decoded.args[2]).toBe('ok:OK:sn-0042');

      expect(() =>
        parseEnsStatusCliArgs([
          '--name',
          'referee.assay.eth',
          '--key-env',
          'MAINNET_OWNER_PRIVATE_KEY',
        ]),
      ).toThrow(/owner/i);

      expect(() =>
        buildEnsStatusUpdatePlan({
          name: 'referee.assay.eth',
          resolver: zeroAddress,
          status: 'ok',
          reason: 'OK',
          snapshotId: 'sn-0042',
          rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
          keyEnv: DEFAULT_AGENT_KEY_ENV,
          dryRun: false,
          help: false,
        }),
      ).toThrow(/Zero address/);
    });

    it('simulates before broadcasting and aborts cleanly when PermissionedResolver reverts', async () => {
      const agentAddress = privateKeyToAccount(generatePrivateKey()).address;
      const plan = buildEnsStatusUpdatePlan({
        name: 'trader.assay.eth',
        resolver: '0x000000000000000000000000000000000000bEEF',
        status: 'warn',
        reason: 'GAP_WARN',
        snapshotId: 'sn-0099',
        rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
        keyEnv: DEFAULT_AGENT_KEY_ENV,
        dryRun: false,
        help: false,
      });

      const sendMock = vi.fn();
      await expect(
        executeEnsStatusUpdate(plan, {
          publicClient: {
            getCode: vi.fn().mockResolvedValue('0x6000'),
            getEnsText: vi.fn(),
            call: vi.fn(async () => {
              throw new Error('AccessControlUnauthorizedAccount');
            }),
            waitForTransactionReceipt: vi.fn(),
          },
          walletClient: {
            account: { address: agentAddress },
            sendTransaction: sendMock,
          },
        }),
      ).rejects.toThrow(/grantSetterRoles/i);
      expect(sendMock).not.toHaveBeenCalled();

      const fakeTxHash = `0x${'ab'.repeat(32)}` as Hex;
      const callMock = vi.fn(async () => '0x');
      const liveRes = await executeEnsStatusUpdate(plan, {
        publicClient: {
          getCode: vi.fn().mockResolvedValue('0x6000'),
          getEnsText: vi.fn().mockResolvedValue(plan.value),
          call: callMock,
          waitForTransactionReceipt: vi.fn(async () => ({
            status: 'success',
            blockNumber: 7_654_321n,
          })),
        },
        walletClient: {
          account: { address: agentAddress },
          sendTransaction: vi.fn(async () => fakeTxHash),
        },
      });

      expect(callMock).toHaveBeenCalledTimes(1);
      expect(liveRes.dryRun).toBe(false);
      if (!liveRes.dryRun) {
        expect(liveRes.txHash).toBe(fakeTxHash);
        expect(liveRes.blockNumber).toBe('7654321');
        expect(liveRes.etherscanUrl).toBe(`https://sepolia.etherscan.io/tx/${fakeTxHash}`);
      }
    });
  });
});
