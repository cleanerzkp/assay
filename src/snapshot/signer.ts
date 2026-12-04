import {
  getAddress,
  hashTypedData,
  recoverTypedDataAddress,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ASSAY_EIP712_TYPES, getEip712Domain } from '../config.js';
import type { SignedSnapshot, SnapshotPayload } from '../types.js';

const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';

export interface TypedSnapshotMessage {
  v: number;
  id: string;
  asset: string;
  ts: bigint;
  status: string;
  reason: string;
  policy: string;
  hbarUsdRoundId: bigint;
  hbarUsdAnswer: bigint;
  hbarUsdUpdatedAt: bigint;
  usdcUsdRoundId: bigint;
  usdcUsdAnswer: bigint;
  usdcUsdUpdatedAt: bigint;
  oraclePriceUsdc: string;
  poolId: string;
  poolBlock: bigint;
  poolWindowSec: number;
  poolMeanTick: number;
  poolTwap: string;
  poolSpot: string;
  thirdSource: string;
  thirdPrice: string;
  thirdTime: bigint;
  gapOraclePoolBps: number;
  gapOracleThirdBps: number;
  gapPoolThirdBps: number;
}

export interface SignatureVerificationResult {
  valid: boolean;
  digestMatches: boolean;
  signerMatchesClaimed: boolean;
  signerMatchesExpected: boolean | null;
  recoveredSigner: Address;
  expectedSigner: Address | null;
  computedDigest: Hex;
  errors: string[];
}

function toNonNegativeBigInt(value: number): bigint {
  if (!Number.isFinite(value) || value < 0) return 0n;
  return BigInt(Math.trunc(value));
}

function toBigIntField(raw: string): bigint {
  return BigInt(raw);
}

/** Converts a SnapshotPayload to the canonical EIP-712 SnapshotVerdict struct message. */
export function toTypedSnapshotMessage(payload: SnapshotPayload): TypedSnapshotMessage {
  return {
    v: payload.v,
    id: payload.id,
    asset: payload.asset,
    ts: toNonNegativeBigInt(payload.ts),
    status: payload.status,
    reason: payload.reason,
    policy: payload.policy,
    hbarUsdRoundId: toBigIntField(payload.oracle.hbarUsd.roundId),
    hbarUsdAnswer: toBigIntField(payload.oracle.hbarUsd.answer),
    hbarUsdUpdatedAt: toNonNegativeBigInt(payload.oracle.hbarUsd.updatedAt),
    usdcUsdRoundId: toBigIntField(payload.oracle.usdcUsd.roundId),
    usdcUsdAnswer: toBigIntField(payload.oracle.usdcUsd.answer),
    usdcUsdUpdatedAt: toNonNegativeBigInt(payload.oracle.usdcUsd.updatedAt),
    oraclePriceUsdc: payload.oracle.priceUsdc,
    poolId: payload.pool.id,
    poolBlock: toNonNegativeBigInt(payload.pool.block),
    poolWindowSec: Math.max(0, Math.trunc(payload.pool.windowSec)),
    poolMeanTick: Math.trunc(payload.pool.meanTick),
    poolTwap: payload.pool.twap,
    poolSpot: payload.pool.spot,
    thirdSource: payload.third?.source ?? '',
    thirdPrice: payload.third?.price ?? '',
    thirdTime: payload.third ? toNonNegativeBigInt(payload.third.time) : 0n,
    gapOraclePoolBps: Math.max(0, Math.trunc(payload.gapBps.oraclePool)),
    gapOracleThirdBps:
      payload.gapBps.oracleThird !== null ? Math.trunc(payload.gapBps.oracleThird) : -1,
    gapPoolThirdBps:
      payload.gapBps.poolThird !== null ? Math.trunc(payload.gapBps.poolThird) : -1,
  };
}

/** Computes the canonical EIP-712 digest (with salt, no verifyingContract) for a snapshot. */
export function computeSnapshotDigest(payload: SnapshotPayload, chainId: number = 295): Hex {
  return hashTypedData({
    domain: getEip712Domain(chainId),
    types: ASSAY_EIP712_TYPES,
    primaryType: 'SnapshotVerdict',
    message: toTypedSnapshotMessage(payload),
  });
}

/** Signs a SnapshotPayload with the Referee key using EIP-712 typed data. */
export async function signSnapshotPayload(
  payload: SnapshotPayload,
  privateKey: Hex,
  chainId: number = 295,
): Promise<SignedSnapshot> {
  const account = privateKeyToAccount(privateKey);
  const domain = getEip712Domain(chainId);
  const message = toTypedSnapshotMessage(payload);

  const digest = hashTypedData({
    domain,
    types: ASSAY_EIP712_TYPES,
    primaryType: 'SnapshotVerdict',
    message,
  });

  const sig = await account.signTypedData({
    domain,
    types: ASSAY_EIP712_TYPES,
    primaryType: 'SnapshotVerdict',
    message,
  });

  return {
    ...payload,
    sig,
    signer: account.address,
    digest,
  };
}

/** Verifies a SignedSnapshot's EIP-712 digest, signature recovery, and optional expected signer. */
export async function verifySnapshotSignature(
  snapshot: SignedSnapshot,
  expectedSigner: Address | null = null,
  chainId: number = 295,
): Promise<SignatureVerificationResult> {
  const errors: string[] = [];
  const domain = getEip712Domain(chainId);

  let message: TypedSnapshotMessage;
  let computedDigest: Hex;
  try {
    message = toTypedSnapshotMessage(snapshot);
    computedDigest = hashTypedData({
      domain,
      types: ASSAY_EIP712_TYPES,
      primaryType: 'SnapshotVerdict',
      message,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      valid: false,
      digestMatches: false,
      signerMatchesClaimed: false,
      signerMatchesExpected: expectedSigner ? false : null,
      recoveredSigner: ZERO_ADDRESS,
      expectedSigner,
      computedDigest: '0x0000000000000000000000000000000000000000000000000000000000000000',
      errors: [`Failed to encode snapshot typed data: ${detail}`],
    };
  }

  const digestMatches = computedDigest.toLowerCase() === snapshot.digest.toLowerCase();
  if (!digestMatches) {
    errors.push(`Digest mismatch: expected ${computedDigest}, got ${snapshot.digest}`);
  }

  let recoveredSigner: Address = ZERO_ADDRESS;
  let recoverySucceeded = false;
  try {
    const recovered = await recoverTypedDataAddress({
      domain,
      types: ASSAY_EIP712_TYPES,
      primaryType: 'SnapshotVerdict',
      message,
      signature: snapshot.sig,
    });
    recoveredSigner = getAddress(recovered);
    recoverySucceeded = true;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    errors.push(`Signature recovery failed: ${detail}`);
  }

  const signerMatchesClaimed =
    recoverySucceeded && recoveredSigner.toLowerCase() === snapshot.signer.toLowerCase();
  if (recoverySucceeded && !signerMatchesClaimed) {
    errors.push(
      `Recovered signer ${recoveredSigner} does not match snapshot.signer ${snapshot.signer}`,
    );
  }

  const normalizedExpected = expectedSigner
    ? (() => {
        try {
          return getAddress(expectedSigner);
        } catch {
          return expectedSigner;
        }
      })()
    : null;
  const signerMatchesExpected = normalizedExpected
    ? recoverySucceeded && recoveredSigner.toLowerCase() === normalizedExpected.toLowerCase()
    : null;

  if (normalizedExpected && signerMatchesExpected === false) {
    errors.push(
      `Recovered signer ${recoveredSigner} does not match expected signer ${normalizedExpected}`,
    );
  }

  const valid =
    recoverySucceeded &&
    digestMatches &&
    signerMatchesClaimed &&
    signerMatchesExpected !== false;

  return {
    valid,
    digestMatches,
    signerMatchesClaimed,
    signerMatchesExpected,
    recoveredSigner,
    expectedSigner: normalizedExpected,
    computedDigest,
    errors,
  };
}
