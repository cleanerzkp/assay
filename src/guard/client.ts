import {
  bytesToHex,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  hexToBytes,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import {
  AccountId,
  Client,
  ContractExecuteTransaction,
  ContractId,
  ReceiptStatusError,
  type TransactionRecord,
} from '@hiero-ledger/sdk';
import { hashScanTxUrl, isValidHederaAccountId } from '../config.js';
import { parseHederaPrivateKey } from '../hcs/outbox.js';
import type {
  GuardDryRunResult,
  GuardExecutionResult,
  GuardTradeParams,
  HederaNetwork,
  IMirrorNodeClient,
} from '../types.js';

/** Default gas limit for AssayGuard.execute(); unused gas is refunded in full per HIP-1249. */
export const DEFAULT_GUARD_GAS = 1_500_000;

export const ASSAY_GUARD_ABI = parseAbi([
  'struct Trade { bool sellHbar; uint256 amountIn; uint256 minOutQuote; uint256 deadline; }',
  'function execute(Trade t) external returns (uint256 amountOut)',
  'function pause() external',
  'function unpause() external',
  'function setLimits(uint256 maxTradeUsd, uint256 maxDailyUsd, uint16 maxGapBps, uint16 floorBps) external',
  'function withdraw(address token, uint256 amount, address to) external',
  'function associateTokens() external',
  'event TradeExecuted(bool sellHbar, uint256 amountIn, uint256 amountOut, uint256 oraclePrice, uint256 twapPrice, uint16 gapBps)',
  'error NotOperator()',
  'error NotOwner()',
  'error NotAuthorized()',
  'error IsPaused()',
  'error Expired()',
  'error ZeroAmount()',
  'error DustTrade()',
  'error StaleOracle()',
  'error BoundHit()',
  'error SizeLimit()',
  'error DailyLimit()',
  'error TwapUnavailable()',
  'error GapTooWide(uint16 gapBps)',
  'error SlippageExceeded()',
  'error InvalidConfig()',
  'error HtsAssociationFailed(int64 responseCode)',
  'error Reentrancy()',
  'error TokenTransferFailed()',
]);

const STANDARD_REVERT_ABI = parseAbi([
  'error Error(string message)',
  'error Panic(uint256 code)',
]);

const HEX_DATA_REGEX = /^0x[0-9a-fA-F]{8,}$/;
const EMBEDDED_HEX_REGEX = /0x[0-9a-fA-F]{8,}/;

export interface DryRunGuardExecuteParams {
  mirror: IMirrorNodeClient;
  guardAddress: Address;
  operatorEvm: Address;
  trade: GuardTradeParams;
  gas?: number;
}

export interface GuardSubmitParams {
  guardAddress: Address;
  calldata: Hex;
  gas: number;
}

export interface GuardSubmitResult {
  txId: string;
  status: 'executed' | 'reverted';
  amountOutRaw?: bigint;
  error?: string;
}

export type GuardSubmitFn = (params: GuardSubmitParams) => Promise<GuardSubmitResult>;

export interface ExecuteGuardTradeParams {
  mirror: IMirrorNodeClient;
  guardAddress: Address;
  operatorEvm: Address;
  trade: GuardTradeParams;
  submitTx: GuardSubmitFn;
  network: HederaNetwork;
  gas?: number;
}

export interface HederaGuardSubmitterConfig {
  network: HederaNetwork;
  accountId: string;
  privateKey: string;
}

/** ABI-encode AssayGuard.execute(Trade) calldata. */
export function encodeGuardExecute(trade: GuardTradeParams): Hex {
  return encodeFunctionData({
    abi: ASSAY_GUARD_ABI,
    functionName: 'execute',
    args: [
      {
        sellHbar: trade.sellHbar,
        amountIn: trade.amountIn,
        minOutQuote: trade.minOutQuote,
        deadline: trade.deadline,
      },
    ],
  });
}

/** Decode AssayGuard custom errors (and standard Solidity Error/Panic) from revert bytes. */
export function decodeGuardRevert(data: Hex): string {
  if (!data || data === '0x' || data.length < 10) {
    return 'Execution reverted (empty revert data)';
  }

  try {
    const decoded = decodeErrorResult({
      abi: ASSAY_GUARD_ABI,
      data,
    });
    if (decoded.args && decoded.args.length > 0) {
      const formattedArgs = decoded.args.map((arg) => String(arg)).join(', ');
      return `${decoded.errorName}(${formattedArgs})`;
    }
    return decoded.errorName;
  } catch {
    // Fall through to standard Solidity Error(string) / Panic(uint256)
  }

  try {
    const standard = decodeErrorResult({
      abi: STANDARD_REVERT_ABI,
      data,
    });
    if (standard.args && standard.args.length > 0) {
      return `${standard.errorName}(${String(standard.args[0])})`;
    }
    return standard.errorName;
  } catch {
    return `UnknownRevert(${data.slice(0, 10)})`;
  }
}

function resolveRevertReason(result?: Hex, error?: string): string {
  if (result && HEX_DATA_REGEX.test(result)) {
    const decoded = decodeGuardRevert(result);
    if (!decoded.startsWith('UnknownRevert(') || !error) {
      return decoded;
    }
  }
  if (error) {
    const embedded = EMBEDDED_HEX_REGEX.exec(error);
    if (embedded && embedded[0]) {
      const decoded = decodeGuardRevert(embedded[0] as Hex);
      if (!decoded.startsWith('UnknownRevert(')) {
        return decoded;
      }
    }
    return error;
  }
  return 'Dry run reverted';
}

/**
 * Dry-run AssayGuard.execute() via Mirror Node /api/v1/contracts/call.
 * Decodes either the expected uint256 amountOut or the exact Solidity custom error.
 */
export async function dryRunGuardExecute(
  params: DryRunGuardExecuteParams,
): Promise<GuardDryRunResult> {
  const { mirror, guardAddress, operatorEvm, trade, gas = DEFAULT_GUARD_GAS } = params;
  const data = encodeGuardExecute(trade);

  try {
    const response = await mirror.dryRunContractCall({
      from: operatorEvm,
      to: guardAddress,
      data,
      gas,
    });

    if (!response.ok) {
      return {
        ok: false,
        revertError: resolveRevertReason(response.result, response.error),
        rawResult: response.result,
      };
    }

    if (!response.result || response.result === '0x') {
      return {
        ok: false,
        revertError: 'Dry run returned empty output',
        rawResult: response.result,
      };
    }

    try {
      const estimatedOutRaw = decodeFunctionResult({
        abi: ASSAY_GUARD_ABI,
        functionName: 'execute',
        data: response.result,
      });
      return {
        ok: true,
        estimatedOutRaw,
        rawResult: response.result,
      };
    } catch {
      return {
        ok: false,
        revertError: decodeGuardRevert(response.result),
        rawResult: response.result,
      };
    }
  } catch (err) {
    return {
      ok: false,
      revertError: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Execute a swap through AssayGuard.
 * HARD RULE: ALWAYS dry-runs through Mirror Node first and NEVER calls submitTx if dry-run fails.
 */
export async function executeGuardTrade(
  params: ExecuteGuardTradeParams,
): Promise<GuardExecutionResult> {
  const { mirror, guardAddress, operatorEvm, trade, submitTx, network, gas = DEFAULT_GUARD_GAS } =
    params;

  if (trade.amountIn <= 0n) {
    return {
      txId: '',
      hashScanUrl: '',
      status: 'dry_run_failed',
      error: 'ZeroAmount',
    };
  }

  const dryRun = await dryRunGuardExecute({
    mirror,
    guardAddress,
    operatorEvm,
    trade,
    gas,
  });

  if (!dryRun.ok) {
    return {
      txId: '',
      hashScanUrl: '',
      status: 'dry_run_failed',
      error: dryRun.revertError ?? 'Dry run failed',
    };
  }

  const calldata = encodeGuardExecute(trade);

  try {
    const submitted = await submitTx({
      guardAddress,
      calldata,
      gas,
    });

    return {
      txId: submitted.txId,
      hashScanUrl: submitted.txId ? hashScanTxUrl(network, submitted.txId) : '',
      amountOutRaw:
        submitted.status === 'executed'
          ? (submitted.amountOutRaw ?? dryRun.estimatedOutRaw)
          : undefined,
      status: submitted.status,
      error: submitted.error,
    };
  } catch (err) {
    return {
      txId: '',
      hashScanUrl: '',
      status: 'reverted',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Create a live Hedera ContractExecuteTransaction submitter backed by @hiero-ledger/sdk 2.90.1.
 * Uses gas = 1_500_000 by default (unused gas refunded per HIP-1249).
 */
export function createHederaGuardSubmitter(config: HederaGuardSubmitterConfig): GuardSubmitFn {
  if (!isValidHederaAccountId(config.accountId)) {
    throw new Error(
      `Invalid Hedera operator account ID "${config.accountId}": expected 0.0.x format`,
    );
  }
  const operatorId = AccountId.fromString(config.accountId.trim());
  const operatorKey = parseHederaPrivateKey(config.privateKey);

  return async ({ guardAddress, calldata, gas }: GuardSubmitParams): Promise<GuardSubmitResult> => {
    const client = config.network === 'testnet' ? Client.forTestnet() : Client.forMainnet();
    client.setOperator(operatorId, operatorKey);

    let txId = '';
    try {
      const contractId = ContractId.fromEvmAddress(0, 0, guardAddress);
      const tx = new ContractExecuteTransaction()
        .setContractId(contractId)
        .setGas(gas || DEFAULT_GUARD_GAS)
        .setFunctionParameters(hexToBytes(calldata));

      const txResponse = await tx.execute(client);
      txId = txResponse.transactionId.toString();

      let record: TransactionRecord;
      try {
        record = await txResponse.getRecord(client);
      } catch (recordErr) {
        if (recordErr instanceof ReceiptStatusError) {
          // Consensus reverted (e.g. state shifted after dry-run): fetch the record without
          // receipt/record status validation so contractFunctionResult bytes can be decoded.
          record = await txResponse
            .getRecordQuery(client)
            .setValidateReceiptStatus(false)
            .execute(client);
        } else {
          throw recordErr;
        }
      }
      const statusText = record.receipt.status.toString();
      const resultBytes = record.contractFunctionResult?.bytes;
      const resultHex = resultBytes && resultBytes.length > 0 ? bytesToHex(resultBytes) : undefined;

      if (statusText !== 'SUCCESS') {
        const errorMessage = record.contractFunctionResult?.errorMessage || statusText;
        return {
          txId,
          status: 'reverted',
          error: resolveRevertReason(resultHex, errorMessage),
        };
      }

      let amountOutRaw: bigint | undefined;
      if (resultHex && resultHex !== '0x') {
        try {
          amountOutRaw = decodeFunctionResult({
            abi: ASSAY_GUARD_ABI,
            functionName: 'execute',
            data: resultHex,
          });
        } catch {
          amountOutRaw = undefined;
        }
      }

      return {
        txId,
        status: 'executed',
        amountOutRaw,
      };
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : String(err);
      return {
        txId,
        status: 'reverted',
        error: resolveRevertReason(undefined, errMessage),
      };
    } finally {
      client.close();
    }
  };
}
