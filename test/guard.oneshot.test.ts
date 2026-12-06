import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { PrivateKey } from '@hiero-ledger/sdk';
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  getAddress,
  type Address,
  type Hex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ASSAY_GUARD_ABI,
  DEFAULT_BUY_HBAR_USDC_AMOUNT,
  DEFAULT_DEADLINE_LEAD_SEC,
  DEFAULT_GUARD_GAS,
  DEFAULT_HCS_TOPIC_ID,
  DEFAULT_MAINNET_GUARD,
  DEFAULT_MAINNET_OPERATOR,
  DEFAULT_SELL_WHBAR_AMOUNT,
  DEFAULT_TRADER_ACCOUNT_ID,
  HARD_MAX_BUY_USDC,
  HARD_MAX_SELL_WHBAR,
  deriveOperatorEvmFromPrivateKey,
  parseExecuteSwapArgs,
  parseHumanAmountToRaw,
  runExecuteSwapCli,
  runOneShotGuardSwap,
} from '../src/guard/index.js';
import { HCS_MAX_MESSAGE_BYTES, type HcsPublisher } from '../src/hcs/index.js';
import type { IMirrorNodeClient } from '../src/types.js';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(process.cwd());

afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

function createMockMirror(dryRunResult: Awaited<ReturnType<IMirrorNodeClient['dryRunContractCall']>>): IMirrorNodeClient {
  return {
    ethCall: vi.fn(async () => '0x' as Hex),
    getLatestBlockNumber: vi.fn(async () => 80_000_000),
    dryRunContractCall: vi.fn(async () => dryRunResult),
  };
}

describe('One-shot AssayGuard swap helpers & arg parsing', () => {
  it('converts human token amounts cleanly without float drift', () => {
    expect(parseHumanAmountToRaw(25, 8)).toBe(2_500_000_000n);
    expect(parseHumanAmountToRaw(1.25, 6)).toBe(1_250_000n);
    expect(parseHumanAmountToRaw(1e-7, 8)).toBe(10n);
    expect(() => parseHumanAmountToRaw(0, 8)).toThrow(/Invalid positive token amount/);
    expect(() => parseHumanAmountToRaw(-5, 6)).toThrow(/Invalid positive token amount/);
    expect(() => parseHumanAmountToRaw(Number.NaN, 8)).toThrow(/Invalid positive token amount/);
    expect(() => parseHumanAmountToRaw(1e-9, 8)).toThrow(/rounds to 0 raw units/);
  });

  it('derives operator EVM address from 0x hex, raw hex, and DER Hedera ECDSA keys', () => {
    const hexKey = generatePrivateKey();
    const expectedAddr = privateKeyToAccount(hexKey).address;

    expect(deriveOperatorEvmFromPrivateKey(hexKey)).toBe(expectedAddr);
    expect(deriveOperatorEvmFromPrivateKey(hexKey.slice(2))).toBe(expectedAddr);

    const derKey = PrivateKey.generateECDSA();
    const derExpected = getAddress(`0x${derKey.publicKey.toEvmAddress()}`);
    expect(deriveOperatorEvmFromPrivateKey(derKey.toStringDer())).toBe(derExpected);

    expect(deriveOperatorEvmFromPrivateKey('')).toBeNull();
    expect(deriveOperatorEvmFromPrivateKey('not-a-valid-key')).toBeNull();
  });

  it('uses safe dry-run defaults on mainnet and respects --buy-hbar / custom flags', () => {
    const defaults = parseExecuteSwapArgs([], {});
    expect(defaults.execute).toBe(false);
    expect(defaults.offline).toBe(false);
    expect(defaults.sellHbar).toBe(true);
    expect(defaults.amount).toBe(DEFAULT_SELL_WHBAR_AMOUNT);
    expect(defaults.guardAddress).toBe(getAddress(DEFAULT_MAINNET_GUARD));
    expect(defaults.operatorEvm).toBeNull();
    expect(defaults.accountId).toBe(DEFAULT_TRADER_ACCOUNT_ID);
    expect(defaults.topicId).toBe(DEFAULT_HCS_TOPIC_ID);
    expect(defaults.gas).toBe(DEFAULT_GUARD_GAS);
    expect(defaults.minOutQuoteRaw).toBe(0n);
    expect(defaults.network).toBe('mainnet');

    const buyDefaults = parseExecuteSwapArgs(['--buy-hbar', '--offline', '--no-hcs'], {});
    expect(buyDefaults.sellHbar).toBe(false);
    expect(buyDefaults.amount).toBe(DEFAULT_BUY_HBAR_USDC_AMOUNT);
    expect(buyDefaults.offline).toBe(true);
    expect(buyDefaults.noHcs).toBe(true);
  });

  it('rejects conflicting flags, unknown arguments, cap breaches, and malformed addresses/IDs', () => {
    expect(() => parseExecuteSwapArgs(['--dry-run', '--execute'], {})).toThrow(/Cannot combine/);
    expect(() => parseExecuteSwapArgs(['--execute', '--offline'], {})).toThrow(/Cannot combine/);
    expect(() => parseExecuteSwapArgs(['--sell-hbar', '--buy-hbar'], {})).toThrow(/Cannot specify both/);
    expect(() => parseExecuteSwapArgs(['--unknown-flag'], {})).toThrow(/Unknown argument/);
    expect(() => parseExecuteSwapArgs(['--amount'], {})).toThrow(/Missing value/);

    expect(() => parseExecuteSwapArgs(['--amount', String(HARD_MAX_SELL_WHBAR + 1)], {})).toThrow(/safety cap/);
    expect(() =>
      parseExecuteSwapArgs(['--buy-hbar', '--amount', String(HARD_MAX_BUY_USDC + 0.01)], {}),
    ).toThrow(/safety cap/);

    expect(() => parseExecuteSwapArgs(['--guard', '0x123'], {})).toThrow(/Invalid guard address/);
    expect(() => parseExecuteSwapArgs(['--operator', 'not-hex'], {})).toThrow(/Invalid operator EVM address/);
    expect(() => parseExecuteSwapArgs(['--account', '0.0.0'], {})).toThrow(/Invalid Hedera account ID/);
    expect(() => parseExecuteSwapArgs(['--topic', 'bad-topic'], {})).toThrow(/Invalid HCS topic ID/);
    expect(() => parseExecuteSwapArgs(['--gas', '1000'], {})).toThrow(/Invalid --gas/);
    expect(() => parseExecuteSwapArgs(['--gas', '99999999'], {})).toThrow(/Invalid --gas/);
    expect(() => parseExecuteSwapArgs(['--min-out-raw', '-1'], {})).toThrow(/Invalid --min-out-raw/);
    expect(() => parseExecuteSwapArgs(['--network', 'previewnet'], {})).toThrow(/Invalid --network/);
  });
});

describe('runOneShotGuardSwap offline, dry-run, and execute flows', () => {
  it('builds valid AssayGuard calldata and bounded HCS decision payload in offline dry-run mode', async () => {
    const mirror = createMockMirror({ ok: true, result: '0x' });
    const result = await runOneShotGuardSwap({
      offline: true,
      amount: 25,
      nowSec: 1_796_545_000,
      mirror,
      env: {},
    });

    expect(mirror.dryRunContractCall).not.toHaveBeenCalled();
    expect(result.mode).toBe('dry-run');
    expect(result.offline).toBe(true);
    expect(result.guardAddress).toBe(getAddress(DEFAULT_MAINNET_GUARD));
    expect(result.operatorEvm).toBe(getAddress(DEFAULT_MAINNET_OPERATOR));
    expect(result.amountInRaw).toBe('2500000000');
    expect(result.dryRun).toBeNull();
    expect(result.execution).toBeNull();
    expect(result.plannedHcsBytes).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);
    expect(result.plannedHcsMessage.type).toBe('decision');
    expect(result.plannedHcsMessage.guardStatus).toBe('planned');

    const decoded = decodeFunctionData({ abi: ASSAY_GUARD_ABI, data: result.calldata });
    expect(decoded.functionName).toBe('execute');
    const [tradeArg] = decoded.args as [{ sellHbar: boolean; amountIn: bigint; minOutQuote: bigint; deadline: bigint }];
    expect(tradeArg.sellHbar).toBe(true);
    expect(tradeArg.amountIn).toBe(2_500_000_000n);
    expect(tradeArg.minOutQuote).toBe(0n);
    expect(tradeArg.deadline).toBe(BigInt(1_796_545_000 + DEFAULT_DEADLINE_LEAD_SEC));
  });

  it('decodes estimated output and AssayGuard custom errors during Mirror Node dry-run', async () => {
    const okEncoded = encodeAbiParameters([{ type: 'uint256' }], [1_211_099n]);
    const okMirror = createMockMirror({ ok: true, result: okEncoded });
    const okResult = await runOneShotGuardSwap({
      mirror: okMirror,
      amount: 25,
      nowSec: 1_796_545_000,
      env: {},
    });

    expect(okMirror.dryRunContractCall).toHaveBeenCalledTimes(1);
    expect(okResult.dryRun).toEqual({
      ok: true,
      estimatedOutRaw: '1211099',
      estimatedOutHuman: '1.211099',
      revertError: null,
    });
    expect(okResult.plannedHcsMessage.amountUsd).toBe(1.21);

    const gapErr = encodeErrorResult({
      abi: ASSAY_GUARD_ABI,
      errorName: 'GapTooWide',
      args: [295],
    });
    const failMirror = createMockMirror({ ok: false, result: gapErr });
    const failResult = await runOneShotGuardSwap({
      mirror: failMirror,
      amount: 25,
      nowSec: 1_796_545_000,
      env: {},
    });

    expect(failResult.dryRun?.ok).toBe(false);
    expect(failResult.dryRun?.revertError).toBe('GapTooWide(295)');

    await expect(
      runOneShotGuardSwap({
        network: 'testnet',
        offline: true,
        env: {},
      }),
    ).rejects.toThrow(/Missing guard address for testnet/);
  });

  it('fails closed without TRADER_PRIVATE_KEY and never calls submitTx when dry-run fails', async () => {
    await expect(
      runOneShotGuardSwap({
        execute: true,
        mirror: createMockMirror({ ok: true, result: '0x' }),
        env: {},
      }),
    ).rejects.toThrow(/Missing operator EVM address|Missing TRADER_PRIVATE_KEY/);

    const testKey = generatePrivateKey();
    await expect(
      runOneShotGuardSwap({
        execute: true,
        privateKey: testKey,
        accountId: '',
        mirror: createMockMirror({ ok: true, result: '0x' }),
        env: { HEDERA_NETWORK: 'testnet', GUARD_ADDRESS: DEFAULT_MAINNET_GUARD },
      }),
    ).rejects.toThrow(/Missing TRADER_ACCOUNT_ID/);

    const revertData = encodeErrorResult({ abi: ASSAY_GUARD_ABI, errorName: 'NotOperator' });
    const mirror = createMockMirror({ ok: false, result: revertData });
    const submitTx = vi.fn();
    const submitHcs = vi.fn();
    const hcsPublisher: HcsPublisher = { submitMessage: submitHcs, close: vi.fn() };

    const res = await runOneShotGuardSwap({
      execute: true,
      privateKey: testKey,
      accountId: DEFAULT_TRADER_ACCOUNT_ID,
      mirror,
      submitTx,
      hcsPublisher,
      env: {},
    });

    expect(submitTx).not.toHaveBeenCalled();
    expect(submitHcs).not.toHaveBeenCalled();
    expect(res.execution?.status).toBe('dry_run_failed');
    expect(res.execution?.error).toBe('NotOperator');
    expect(JSON.stringify(res)).not.toContain(testKey.slice(2));
  });

  it('derives operator from TRADER_PRIVATE_KEY, executes guard swap, and publishes bounded HCS log', async () => {
    const testKey = generatePrivateKey();
    const expectedOperator = privateKeyToAccount(testKey).address;
    const mirror = createMockMirror({
      ok: true,
      result: encodeAbiParameters([{ type: 'uint256' }], [1_211_099n]),
    });
    const submitTx = vi.fn(async () => ({
      txId: '0.0.10976821@1796545100.123456789',
      status: 'executed' as const,
      amountOutRaw: 1_215_000n,
    }));
    const closeMock = vi.fn();
    const submitMessageMock = vi.fn(async () => ({
      sequenceNumber: 49,
      txId: '0.0.10976821@1796545102.987654321',
    }));

    const res = await runOneShotGuardSwap({
      execute: true,
      privateKey: testKey,
      nowSec: 1_796_545_100,
      mirror,
      submitTx,
      hcsPublisher: { submitMessage: submitMessageMock, close: closeMock },
      env: {},
    });

    expect(res.operatorEvm).toBe(expectedOperator);
    expect(mirror.dryRunContractCall).toHaveBeenCalledWith(
      expect.objectContaining({
        from: expectedOperator,
        to: getAddress(DEFAULT_MAINNET_GUARD),
      }),
    );
    expect(submitTx).toHaveBeenCalledTimes(1);
    expect(res.execution).toEqual({
      status: 'executed',
      txId: '0.0.10976821@1796545100.123456789',
      hashScanUrl:
        'https://hashscan.io/mainnet/transaction/0.0.10976821-1796545100-123456789',
      amountOutRaw: '1215000',
      amountOutHuman: '1.215000',
      error: null,
    });
    expect(submitMessageMock).toHaveBeenCalledTimes(1);
    const [topicArg, msgArg] = submitMessageMock.mock.calls[0] as unknown as [string, string];
    expect(topicArg).toBe(DEFAULT_HCS_TOPIC_ID);
    expect(Buffer.byteLength(msgArg, 'utf8')).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);
    expect(res.hcs?.sequenceNumber).toBe(49);
    expect(res.hcsError).toBeNull();
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(res)).not.toContain(testKey.slice(2));
  });

  it('preserves swap txId when HCS publish fails and closes publisher cleanly', async () => {
    const testKey = generatePrivateKey();
    const mirror = createMockMirror({
      ok: true,
      result: encodeAbiParameters([{ type: 'uint256' }], [1_211_099n]),
    });
    const submitTx = vi.fn(async () => ({
      txId: '0.0.10976821@1796545200.111222333',
      status: 'executed' as const,
      amountOutRaw: 1_211_099n,
    }));
    const closeMock = vi.fn();

    const res = await runOneShotGuardSwap({
      execute: true,
      privateKey: testKey,
      mirror,
      submitTx,
      hcsPublisher: {
        submitMessage: vi.fn(async () => {
          throw new Error('HCS busy');
        }),
        close: closeMock,
      },
      env: {},
    });

    expect(res.execution?.status).toBe('executed');
    expect(res.execution?.txId).toBe('0.0.10976821@1796545200.111222333');
    expect(res.hcs).toBeNull();
    expect(res.hcsError).toBe('HCS busy');
    expect(closeMock).toHaveBeenCalledTimes(1);
  });

  it('supports --help via runExecuteSwapCli and executes offline CLI subprocess cleanly', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await runExecuteSwapCli(['--help'], {});
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Usage: node dist/cli-execute-swap.js'));

    const tsxBin = resolve(REPO_ROOT, 'node_modules/.bin/tsx');
    const scriptPath = resolve(REPO_ROOT, 'scripts/execute-guard-swap.ts');
    const { stdout } = await execFileAsync(tsxBin, [scriptPath, '--dry-run', '--offline'], {
      cwd: REPO_ROOT,
      env: { ...process.env, TRADER_PRIVATE_KEY: undefined },
    });

    const parsed = JSON.parse(stdout) as {
      mode: string;
      offline: boolean;
      guardAddress: string;
      plannedHcsBytes: number;
    };
    expect(parsed.mode).toBe('dry-run');
    expect(parsed.offline).toBe(true);
    expect(parsed.guardAddress).toBe(getAddress(DEFAULT_MAINNET_GUARD));
    expect(parsed.plannedHcsBytes).toBeLessThanOrEqual(HCS_MAX_MESSAGE_BYTES);
  });
});
