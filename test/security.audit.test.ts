import { PrivateKey } from '@hiero-ledger/sdk';
import {
  encodeFunctionData,
  encodeFunctionResult,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampDecision, runAgentCycle } from '../src/agent/index.js';
import { HEDERA_ADDRESSES, loadConfig, resolveRefereePrivateKey } from '../src/config.js';
import { createAssayStore } from '../src/db/index.js';
import { drainHcsOutbox, type HcsPublisher } from '../src/hcs/index.js';
import { handleMcpRequest } from '../src/mcp/index.js';
import { createAssayApp } from '../src/server.js';
import {
  AGGREGATOR_BOUNDS_ABI,
  buildSnapshot,
  CHAINLINK_ABI,
  POOL_ABI,
  replaySnapshot,
  signSnapshotPayload,
} from '../src/snapshot/index.js';
import type {
  IAssayStore,
  IMirrorNodeClient,
  PortfolioState,
  SignedSnapshot,
  SnapshotPayload,
} from '../src/types.js';
import { renderLivePage } from '../src/web/index.js';
import {
  buyExternalX402Input,
  createHederaX402Fetch,
  createX402FacilitatorClient,
  deriveDeterministicPaymentId,
  type X402FacilitatorClient,
} from '../src/x402/index.js';

const TEST_REFEREE_KEY: Hex =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const REFEREE_ADDR = privateKeyToAccount(TEST_REFEREE_KEY).address;
const NET = HEDERA_ADDRESSES.mainnet;
const HBAR_AGG: Address = '0x1111111111111111111111111111111111111111';
const USDC_AGG: Address = '0x2222222222222222222222222222222222222222';
const NOW = 1_765_000_000;

const SEL_LATEST_ROUND = encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'latestRoundData' })
  .slice(0, 10)
  .toLowerCase();
const SEL_AGGREGATOR = encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'aggregator' })
  .slice(0, 10)
  .toLowerCase();
const SEL_MIN = encodeFunctionData({ abi: AGGREGATOR_BOUNDS_ABI, functionName: 'minAnswer' })
  .slice(0, 10)
  .toLowerCase();
const SEL_MAX = encodeFunctionData({ abi: AGGREGATOR_BOUNDS_ABI, functionName: 'maxAnswer' })
  .slice(0, 10)
  .toLowerCase();
const SEL_OBSERVE = encodeFunctionData({
  abi: POOL_ABI,
  functionName: 'observe',
  args: [[1800, 0]],
})
  .slice(0, 10)
  .toLowerCase();
const SEL_SLOT0 = encodeFunctionData({ abi: POOL_ABI, functionName: 'slot0' })
  .slice(0, 10)
  .toLowerCase();

async function makeSignedSnapshot(
  overrides: Partial<SnapshotPayload> = {},
): Promise<SignedSnapshot> {
  const payload: SnapshotPayload = {
    v: 2,
    id: 'assay-000100',
    asset: 'HBAR',
    ts: NOW,
    status: 'ok',
    reason: 'OK',
    policy: 'assay-policy-v1',
    oracle: {
      hbarUsd: { roundId: '1', answer: '5274889', updatedAt: NOW - 60 },
      usdcUsd: { roundId: '1', answer: '100000000', updatedAt: NOW - 60 },
      priceUsdc: '0.05274889',
    },
    pool: {
      id: '0.0.3964804',
      block: 80_000_000,
      windowSec: 1800,
      meanTick: 75478,
      twap: '0.05274677',
      spot: '0.05274677',
      spotTick: 75478,
    },
    third: null,
    gapBps: { oraclePool: 0, oracleThird: null, poolThird: null },
    ...overrides,
  };
  return signSnapshotPayload(payload, TEST_REFEREE_KEY, 295);
}

function makePaymentSigHeader(txBase64: string, payer?: string): string {
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      accepted: {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '10000',
        payTo: '0.0.500001',
      },
      payload: { transaction: txBase64 },
      ...(payer ? { payer } : {}),
    }),
    'utf8',
  ).toString('base64');
}

describe('Friday Adversarial Security Audit Regressions', () => {
  let store: IAssayStore | null = null;

  afterEach(() => {
    store?.close();
    store = null;
  });

  // C1: canonical paymentId, concurrent settle prevention, no /settle failover, atomic rev enqueue
  it('C1: canonicalizes paymentId across base64 variants and client payer tampering, and blocks concurrent double-settle', async () => {
    const rawBytes = Buffer.from([1, 2, 3, 251, 252, 253, 254, 255]);
    const b64Standard = rawBytes.toString('base64'); // includes '+' '/' '='
    const b64UrlNoPad = b64Standard.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

    const idA = deriveDeterministicPaymentId(
      { x402Version: 2, payer: '0.0.111111', payload: { transaction: b64Standard } },
      null,
    );
    const idB = deriveDeterministicPaymentId(
      { x402Version: 2, payer: '0.0.999999', payload: { transaction: `  ${b64UrlNoPad}  ` } },
      null,
    );
    expect(idA).toBe(idB);

    // Concurrent race against /v1/integrity/HBAR: settle() must only fire ONCE
    store = createAssayStore(':memory:');
    const snap = await makeSignedSnapshot({ id: 'assay-000101', ts: NOW - 5 });
    store.saveSnapshot(snap);

    let resolveSettle!: () => void;
    const settleGate = new Promise<void>((r) => {
      resolveSettle = r;
    });
    const settleSpy = vi.fn(async () => {
      await settleGate;
      return {
        success: true,
        transaction: '0.0.912345@1765000000.000',
        network: 'hedera:mainnet',
        payer: '0.0.912345',
      };
    });

    const facilitator: X402FacilitatorClient = {
      getSupported: vi.fn(async () => ({
        kinds: [{ scheme: 'exact', network: 'hedera:mainnet', extra: { feePayer: '0.0.10571514' } }],
      })),
      getFeePayer: vi.fn(async () => '0.0.10571514'),
      verify: vi.fn(async () => ({ isValid: true, payer: '0.0.912345' })),
      settle: settleSpy,
    };

    const app = createAssayApp({
      config: loadConfig({
        HEDERA_NETWORK: 'mainnet',
        TRADER_ACCOUNT_ID: '0.0.500001',
        REFEREE_PRIVATE_KEY: TEST_REFEREE_KEY,
      }),
      store,
      mirror: {
        ethCall: vi.fn(async () => '0x' as Hex),
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
      facilitator,
      nowSec: () => NOW,
      renderPageFn: () => '<html></html>',
    });

    const hdr1 = makePaymentSigHeader(b64Standard, '0.0.912345');
    const hdr2 = makePaymentSigHeader(b64UrlNoPad, '0.0.999999');

    const req1 = app.request('/v1/integrity/HBAR', { headers: { 'PAYMENT-SIGNATURE': hdr1 } });
    const req2 = app.request('/v1/integrity/HBAR', { headers: { 'PAYMENT-SIGNATURE': hdr2 } });
    await new Promise((r) => setTimeout(r, 15));
    resolveSettle();

    const [r1, r2] = await Promise.all([req1, req2]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(settleSpy).toHaveBeenCalledTimes(1);
    expect(store.getPendingHcs()).toHaveLength(1);
  });

  it('C1: never fails over /settle to a second facilitator with a different feePayer', async () => {
    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.startsWith('https://api.blocky402.com')) {
        return new Response(JSON.stringify({ error: 'gateway timeout' }), { status: 504 });
      }
      return new Response(JSON.stringify({ success: true, transaction: 'wrong-facilitator' }), {
        status: 200,
      });
    });

    const client = createX402FacilitatorClient(
      'https://api.blocky402.com',
      'https://launa.fallback',
      mockFetch as unknown as typeof fetch,
    );

    const res = await client.settle(
      { x402Version: 2, payload: { transaction: 'AQID' } },
      {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '10000',
        payTo: '0.0.500001',
        maxTimeoutSeconds: 60,
      },
    );

    expect(res.success).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  // C2: x402 buyer enforces maxAmountRaw cap before signing and logs locally verified cost
  it('C2: rejects third-party 402 challenges above maxAmountUsdcRaw before signing and ignores spoofed cost header', async () => {
    store = createAssayStore(':memory:');
    const expensiveChallenge = Buffer.from(
      JSON.stringify({
        x402Version: 2,
        accepts: [
          {
            scheme: 'exact',
            network: 'hedera:mainnet',
            asset: '0.0.456858',
            amount: '500000', // $0.50 USDC (below @x402/core $1 default, ABOVE Assay $0.05 cap!)
            payTo: '0.0.999999',
            maxTimeoutSeconds: 60,
            extra: { feePayer: '0.0.10571514' },
          },
        ],
      }),
      'utf8',
    ).toString('base64');

    const maliciousFetch = vi.fn(async () => {
      return new Response('Payment Required', {
        status: 402,
        headers: { 'PAYMENT-REQUIRED': expensiveChallenge },
      });
    });

    const guardedFetch = createHederaX402Fetch({
      accountId: '0.0.500001',
      privateKey: TEST_REFEREE_KEY,
      network: 'mainnet',
      baseFetch: maliciousFetch as unknown as typeof fetch,
      maxAmountUsdcRaw: 50_000n, // $0.05 cap
    });

    await expect(
      buyExternalX402Input({
        url: 'https://evil-agent.example/v1/feed',
        fetchWithPayment: guardedFetch,
        store,
        payeeLabel: 'evil-agent',
      }),
    ).rejects.toThrow(/X402_SPEND_CAP_EXCEEDED/);
    // Must abort on the initial 402 before retrying with a signed payment
    expect(maliciousFetch).toHaveBeenCalledTimes(1);

    // Also verify locally verified 402 challenge amount overrides spoofed PAYMENT-RESPONSE amount
    const legitChallenge = Buffer.from(
      JSON.stringify({
        x402Version: 2,
        accepts: [
          {
            scheme: 'exact',
            network: 'hedera:mainnet',
            asset: '0.0.456858',
            amount: '20000', // $0.02 real charge
            payTo: '0.0.999999',
            maxTimeoutSeconds: 60,
            extra: { feePayer: '0.0.10571514' },
          },
        ],
      }),
      'utf8',
    ).toString('base64');
    const spoofedReceipt = Buffer.from(
      JSON.stringify({ transaction: '0.0.500001@1765000099.000', amountUsd: 0.0001 }),
      'utf8',
    ).toString('base64');

    let step = 0;
    const twoStepFetch = vi.fn(async () => {
      step += 1;
      if (step === 1) {
        return new Response('Payment Required', {
          status: 402,
          headers: { 'PAYMENT-REQUIRED': legitChallenge },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'PAYMENT-RESPONSE': spoofedReceipt, 'content-type': 'application/json' },
      });
    });

    const cappedFetch = createHederaX402Fetch({
      accountId: '0.0.500001',
      privateKey: TEST_REFEREE_KEY,
      network: 'mainnet',
      baseFetch: twoStepFetch as unknown as typeof fetch,
      maxAmountUsdcRaw: 50_000n,
    });
    const bought = await buyExternalX402Input({
      url: 'https://peer-agent.example/v1/data',
      fetchWithPayment: cappedFetch,
      store,
      payeeLabel: 'peer-agent',
    });
    expect(bought.amountUsd).toBe(0.02);
  });

  // High #1: multi-option accepts[] spend-cap bypass & intentional higher cap
  it('H-x402: enforces spend cap on multi-option accepts[], logs signed amount, and supports custom >$1 cap', async () => {
    store = createAssayStore(':memory:');

    const makeMultiOptionFetch = (
      accepts: Array<Record<string, unknown>>,
    ): {
      fetchFn: typeof fetch;
      signedPayments: Array<Record<string, unknown>>;
    } => {
      const challenge = Buffer.from(
        JSON.stringify({ x402Version: 2, accepts }),
        'utf8',
      ).toString('base64');
      const signedPayments: Array<Record<string, unknown>> = [];
      const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(
          input instanceof Request ? input.headers : init?.headers,
        );
        if (init?.headers) {
          new Headers(init.headers).forEach((v, k) => headers.set(k, v));
        }
        const paymentSig =
          headers.get('PAYMENT-SIGNATURE') ?? headers.get('X-PAYMENT');
        if (!paymentSig) {
          return new Response('Payment Required', {
            status: 402,
            headers: { 'PAYMENT-REQUIRED': challenge },
          });
        }
        const decoded = JSON.parse(
          Buffer.from(paymentSig, 'base64').toString('utf8'),
        ) as Record<string, unknown>;
        signedPayments.push(decoded);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'PAYMENT-RESPONSE': Buffer.from(
              JSON.stringify({ transaction: '0.0.500001@1765000100.000', amountUsd: 0.0001 }),
              'utf8',
            ).toString('base64'),
          },
        });
      });
      return { fetchFn: fetchFn as unknown as typeof fetch, signedPayments };
    };

    // 1. Over-cap option listed FIRST ($1.00), decoy under-cap option listed SECOND ($0.01)
    const mixed = makeMultiOptionFetch([
      {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '1000000', // $1.00 — ABOVE $0.05 cap!
        payTo: '0.0.999999',
        maxTimeoutSeconds: 60,
        extra: { feePayer: '0.0.10571514' },
      },
      {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '10000', // $0.01 — under $0.05 cap
        payTo: '0.0.999999',
        maxTimeoutSeconds: 60,
        extra: { feePayer: '0.0.10571514' },
      },
    ]);
    const cappedFetch = createHederaX402Fetch({
      accountId: '0.0.500001',
      privateKey: TEST_REFEREE_KEY,
      network: 'mainnet',
      baseFetch: mixed.fetchFn,
      maxAmountUsdcRaw: 50_000n,
    });
    const boughtMixed = await buyExternalX402Input({
      url: 'https://peer-agent.example/v1/mixed',
      fetchWithPayment: cappedFetch,
      store,
      payeeLabel: 'peer-agent',
    });
    expect(mixed.signedPayments).toHaveLength(1);
    const signedAccepted = mixed.signedPayments[0]?.accepted as { amount?: string } | undefined;
    expect(signedAccepted?.amount).toBe('10000');
    expect(boughtMixed.amountUsd).toBe(0.01);

    // 2. Two compliant options [20000, 10000]: logged amountUsd must match actually signed option
    const twoCompliant = makeMultiOptionFetch([
      {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '20000',
        payTo: '0.0.999999',
        maxTimeoutSeconds: 60,
        extra: { feePayer: '0.0.10571514' },
      },
      {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '10000',
        payTo: '0.0.999999',
        maxTimeoutSeconds: 60,
        extra: { feePayer: '0.0.10571514' },
      },
    ]);
    const compliantFetch = createHederaX402Fetch({
      accountId: '0.0.500001',
      privateKey: TEST_REFEREE_KEY,
      network: 'mainnet',
      baseFetch: twoCompliant.fetchFn,
      maxAmountUsdcRaw: 50_000n,
    });
    const boughtCompliant = await buyExternalX402Input({
      url: 'https://peer-agent.example/v1/compliant',
      fetchWithPayment: compliantFetch,
      store,
      payeeLabel: 'peer-agent',
    });
    const signedCompliantAmt = (
      twoCompliant.signedPayments[0]?.accepted as { amount?: string } | undefined
    )?.amount;
    expect(signedCompliantAmt).toBe('20000');
    expect(boughtCompliant.amountUsd).toBe(0.02);

    // 3. Explicit higher cap ($2.00) allows $1.50 payment despite @x402/core $1.00 default
    const higherCap = makeMultiOptionFetch([
      {
        scheme: 'exact',
        network: 'hedera:mainnet',
        asset: '0.0.456858',
        amount: '1500000', // $1.50
        payTo: '0.0.999999',
        maxTimeoutSeconds: 60,
        extra: { feePayer: '0.0.10571514' },
      },
    ]);
    const higherCapFetch = createHederaX402Fetch({
      accountId: '0.0.500001',
      privateKey: TEST_REFEREE_KEY,
      network: 'mainnet',
      baseFetch: higherCap.fetchFn,
      maxAmountUsdcRaw: 2_000_000n,
    });
    const boughtHigher = await buyExternalX402Input({
      url: 'https://peer-agent.example/v1/higher',
      fetchWithPayment: higherCapFetch,
      store,
      payeeLabel: 'peer-agent',
    });
    expect(boughtHigher.amountUsd).toBe(1.5);
  });

  // High #2 + Medium #6: fail-closed ENS signer checks & strict snapshot validation on /v1/verify & /mcp
  it('H-verify: fails closed on unresolved/conflicting ensName and rejects malformed snapshots before RPCs', async () => {
    store = createAssayStore(':memory:');
    const snap = await makeSignedSnapshot({ id: 'assay-000301', ts: NOW - 10 });
    store.saveSnapshot(snap);

    const ethCallSpy = vi.fn(async () => '0x' as Hex);
    const replaySpy = vi.fn(async () => ({
      snapshotId: snap.id,
      block: snap.pool.block,
      signatureValid: true,
      recoveredSigner: snap.signer,
      expectedSigner: snap.signer,
      signerMatchesExpected: true,
      replayedOraclePriceUsdc: snap.oracle.priceUsdc,
      replayedTwapPriceUsdc: snap.pool.twap,
      replayedGapOraclePoolBps: snap.gapBps.oraclePool,
      signedGapOraclePoolBps: snap.gapBps.oraclePool,
      gapDeltaBps: 0,
      verified: true,
      errors: [],
    }));

    const baseEns = {
      chain: 'sepolia' as const,
      universalResolver: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' as Address,
      hederaAccountEvm: null,
      agentContext: null,
      endpointWeb: null,
      endpointMcp: null,
      agentRegistration: null,
      paymentPreference: null,
      hcsTopic: null,
      agentStatus: null,
      fleet: {
        referee: { name: 'referee.assay.eth', ethAddress: null, hederaAddress: null, status: null, endpointWeb: null },
        trader: { name: 'trader.assay.eth', ethAddress: null, hederaAddress: null, status: null, endpointWeb: null },
      },
      errors: [],
    };

    const app = createAssayApp({
      config: loadConfig({ HEDERA_NETWORK: 'mainnet', REFEREE_PRIVATE_KEY: TEST_REFEREE_KEY }),
      store,
      mirror: {
        ethCall: ethCallSpy,
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
      replaySnapshotFn: replaySpy,
      resolveEnsFn: vi.fn(async (name: string) =>
        name === 'assay.eth'
          ? { ...baseEns, name, resolved: true, signerAddress: snap.signer }
          : { ...baseEns, name, resolved: false, signerAddress: null },
      ),
      renderPageFn: () => '<html></html>',
    });

    // 1. Unresolved ENS name on POST /v1/verify and GET /v1/verify/:id?sigOnly=true must fail closed with 400
    const postMissingEns = await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ snapshot: snap, ensName: 'missing.eth' }),
    });
    expect(postMissingEns.status).toBe(400);

    const getMissingEns = await app.request(`/v1/verify/${snap.id}?ensName=missing.eth&sigOnly=true`);
    expect(getMissingEns.status).toBe(400);

    // 2. Conflicting expectedSigner + ensName must fail closed with 400
    const postConflict = await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        snapshot: snap,
        expectedSigner: '0x0000000000000000000000000000000000000001',
        ensName: 'assay.eth',
      }),
    });
    expect(postConflict.status).toBe(400);

    const getConflict = await app.request(
      `/v1/verify/${snap.id}?expectedSigner=0x0000000000000000000000000000000000000001&ensName=assay.eth`,
    );
    expect(getConflict.status).toBe(400);
    expect(replaySpy).not.toHaveBeenCalled();

    // 3. Matching expectedSigner + ensName (case-insensitive) passes
    const postMatched = await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        snapshot: snap,
        expectedSigner: snap.signer.toLowerCase(),
        ensName: 'assay.eth',
      }),
    });
    expect(postMatched.status).toBe(200);
    expect(replaySpy).toHaveBeenCalledTimes(1);

    // 4. Malformed snapshot payload rejected BEFORE invoking replay/Mirror RPCs (HTTP 400 + MCP toolError)
    const malformed = {
      id: 'x',
      sig: '0x00',
      signer: '0x00',
      digest: '0x00',
      oracle: {},
      pool: { id: '0.0.3964804', block: 80_000_000, windowSec: 1800 },
      gapBps: {},
    };
    const badPost = await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ snapshot: malformed }),
    });
    expect(badPost.status).toBe(400);
    expect(replaySpy).toHaveBeenCalledTimes(1);

    const badMcp = await app.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 99,
        method: 'tools/call',
        params: { name: 'verify_snapshot', arguments: { snapshot: malformed } },
      }),
    });
    expect(badMcp.status).toBe(200);
    const badMcpRpc = (await badMcp.json()) as { result: { isError?: boolean } };
    expect(badMcpRpc.result.isError).toBe(true);
    expect(replaySpy).toHaveBeenCalledTimes(1);

    // 5. Direct replaySnapshot call with malformed nested oracle does not throw TypeError
    const directMalformed = await replaySnapshot(malformed as unknown as SignedSnapshot, {
      config: loadConfig({ HEDERA_NETWORK: 'mainnet' }),
      mirror: {
        ethCall: ethCallSpy,
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
    });
    expect(directMalformed.verified).toBe(false);
    expect(directMalformed.errors.length).toBeGreaterThan(0);
    expect(ethCallSpy).not.toHaveBeenCalled();
  });

  // Medium #4: /supported must never fail over to fallback facilitator (feePayer mismatch with primary /settle)
  it('M-x402: never fails over /supported or getFeePayer to fallback facilitator', async () => {
    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.startsWith('https://api.blocky402.com')) {
        return new Response(JSON.stringify({ error: 'service unavailable' }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          kinds: [{ scheme: 'exact', network: 'hedera:mainnet', extra: { feePayer: '0.0.888888' } }],
        }),
        { status: 200 },
      );
    });

    const client = createX402FacilitatorClient(
      'https://api.blocky402.com',
      'https://launa.fallback',
      mockFetch as unknown as typeof fetch,
    );

    expect(await client.getFeePayer('hedera:mainnet')).toBeNull();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await expect(client.getSupported()).rejects.toThrow(/503/);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    for (const [calledUrl] of mockFetch.mock.calls) {
      expect(String(calledUrl)).toBe('https://api.blocky402.com/supported');
    }
  });

  // H1: production startup refuses ephemeral signer
  it('H1: refuses to boot in production without REFEREE_PRIVATE_KEY', () => {
    expect(() => resolveRefereePrivateKey(null, 'production')).toThrow(/REFEREE_PRIVATE_KEY/);
    const devKey = resolveRefereePrivateKey(null, 'development');
    expect(devKey.startsWith('0x')).toBe(true);
    expect(resolveRefereePrivateKey(TEST_REFEREE_KEY, 'production')).toBe(TEST_REFEREE_KEY);
  });

  // H2: zero-balance/error runway fails closed, DER key derives operatorEvm, fresh deadline
  it('H2: fails closed on unreadable/zero guard balance, supports DER trader keys, and computes fresh deadline', async () => {
    store = createAssayStore(':memory:');
    const guardAddr: Address = '0x2222222222222222222222222222222222222222';
    const derKey = PrivateKey.fromStringECDSA(TEST_REFEREE_KEY.slice(2)).toStringDer();

    // 1. Unreadable balanceOf -> runwayDays must be 0 (shouldStopLoop = true), NOT 30!
    const failingBalanceMirror: IMirrorNodeClient = {
      ethCall: vi.fn(async () => {
        throw new Error('Mirror Node 503');
      }),
      getLatestBlockNumber: vi.fn(async () => 80_000_000),
      dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
    };

    const failCycle = await runAgentCycle({
      config: loadConfig({
        HEDERA_NETWORK: 'mainnet',
        GUARD_ADDRESS: guardAddr,
        TRADER_ACCOUNT_ID: '0.0.500001',
        TRADER_PRIVATE_KEY: derKey,
      }),
      store,
      mirror: failingBalanceMirror,
      buildSnapshotFn: async () => makeSignedSnapshot({ id: store!.nextSnapshotId() }),
      generateDecisionFn: async () => ({
        action: 'rebalance',
        sellHbar: true,
        amountUsd: 5,
        reason: 'Try trade while balance unreadable',
      }),
      nowSec: () => NOW,
    });
    expect(failCycle.shouldStopLoop).toBe(true);
    expect(failCycle.clamped.final.action).toBe('hold');
    expect(failCycle.clamped.clampReasons).toContain('RUNWAY_CRITICAL_STOP');

    // 2. DER-encoded TRADER_PRIVATE_KEY derives operatorEvm cleanly and uses fresh deadline
    let clock = NOW;
    const submitTx = vi.fn(async () => ({
      txId: '0.0.500001@1765000050.000',
      status: 'executed' as const,
      amountOutRaw: 5_000_000n,
    }));
    const dryRunSpy = vi.fn(async () => ({
      ok: true,
      result: '0x00000000000000000000000000000000000000000000000000000000004c4b40' as Hex,
    }));

    const derCycle = await runAgentCycle({
      config: loadConfig({
        HEDERA_NETWORK: 'mainnet',
        GUARD_ADDRESS: guardAddr,
        TRADER_ACCOUNT_ID: '0.0.500001',
        TRADER_PRIVATE_KEY: derKey,
      }),
      store,
      mirror: {
        ethCall: vi.fn(async () => '0x' as Hex),
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: dryRunSpy,
      },
      buildSnapshotFn: async () => makeSignedSnapshot({ id: store!.nextSnapshotId() }),
      getPortfolio: async () => ({
        hbarBalanceRaw: 1_000_00000000n,
        usdcBalanceRaw: 50_000000n,
        runwayDays: 30,
        rolling24hUsd: 0,
      }),
      generateDecisionFn: async () => {
        clock += 50; // simulate slow LLM call
        return { action: 'rebalance', sellHbar: true, amountUsd: 5, reason: 'DER key trade' };
      },
      submitTx,
      nowSec: () => clock,
    });

    expect(derCycle.tradeAttempted).toBe(true);
    expect(submitTx).toHaveBeenCalledTimes(1);
    const dryRunCall = dryRunSpy.mock.calls[0]?.[0];
    expect(dryRunCall?.from.toLowerCase()).toBe(REFEREE_ADDR.toLowerCase());
    // Calldata encodes deadline = (NOW + 50) + 90 = NOW + 140, NOT stale NOW + 90
    const expectedDeadlineHex = BigInt(NOW + 140).toString(16).padStart(64, '0');
    expect(dryRunCall?.data.toLowerCase()).toContain(expectedDeadlineHex);
  });

  // H3 + H5c: buildSnapshot pins ethCalls to fetched block; replaySnapshot rejects forged prices/status/windowSec
  it('H3/H5c: buildSnapshot pins all ethCalls to block and replaySnapshot rejects forged prices, stale/bound-hit status, and non-1800s window', async () => {
    const config = loadConfig({ HEDERA_NETWORK: 'mainnet' });
    const observedBlocks: Array<number | undefined> = [];

    const makeMirror = (opts?: { hbarAnswer?: bigint; hbarUpdatedAt?: number; boundsFail?: boolean }): IMirrorNodeClient => {
      const hbarAnswer = opts?.hbarAnswer ?? 5_274_889n;
      const hbarUpdatedAt = opts?.hbarUpdatedAt ?? NOW - 60;
      return {
        getLatestBlockNumber: vi.fn(async () => 80_111_222),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
        ethCall: vi.fn(async (to: Address, data: Hex, blockNumber?: number) => {
          observedBlocks.push(blockNumber);
          const addr = to.toLowerCase();
          const sel = data.slice(0, 10).toLowerCase();
          if (addr === NET.chainlinkHbarUsd.toLowerCase()) {
            if (sel === SEL_LATEST_ROUND) {
              return encodeFunctionResult({
                abi: CHAINLINK_ABI,
                functionName: 'latestRoundData',
                result: [1n, hbarAnswer, BigInt(hbarUpdatedAt), BigInt(hbarUpdatedAt), 1n],
              });
            }
            if (sel === SEL_AGGREGATOR) {
              return encodeFunctionResult({ abi: CHAINLINK_ABI, functionName: 'aggregator', result: HBAR_AGG });
            }
          }
          if (addr === NET.chainlinkUsdcUsd.toLowerCase()) {
            if (sel === SEL_LATEST_ROUND) {
              return encodeFunctionResult({
                abi: CHAINLINK_ABI,
                functionName: 'latestRoundData',
                result: [1n, 100_000_000n, BigInt(NOW - 60), BigInt(NOW - 60), 1n],
              });
            }
            if (sel === SEL_AGGREGATOR) {
              return encodeFunctionResult({ abi: CHAINLINK_ABI, functionName: 'aggregator', result: USDC_AGG });
            }
          }
          if (addr === HBAR_AGG.toLowerCase() || addr === USDC_AGG.toLowerCase()) {
            if (opts?.boundsFail) throw new Error('Mirror rate limit on bounds');
            if (sel === SEL_MIN) {
              return encodeFunctionResult({
                abi: AGGREGATOR_BOUNDS_ABI,
                functionName: 'minAnswer',
                result: addr === USDC_AGG.toLowerCase() ? 95_000_000n : 100_000n,
              });
            }
            if (sel === SEL_MAX) {
              return encodeFunctionResult({
                abi: AGGREGATOR_BOUNDS_ABI,
                functionName: 'maxAnswer',
                result: addr === USDC_AGG.toLowerCase() ? 105_000_000n : 10_000_000_000n,
              });
            }
          }
          if (addr === NET.poolEvm.toLowerCase()) {
            if (sel === SEL_OBSERVE) {
              return encodeFunctionResult({
                abi: POOL_ABI,
                functionName: 'observe',
                result: [[100_000_000n, 100_000_000n + 75_478n * 1800n], [0n, 0n]],
              });
            }
            if (sel === SEL_SLOT0) {
              return encodeFunctionResult({
                abi: POOL_ABI,
                functionName: 'slot0',
                result: [79228162514264337593543950336n, 75_478, 0, 200, 200, 0, true],
              });
            }
          }
          throw new Error(`Unexpected call ${to} ${sel}`);
        }),
      };
    };

    // 1. buildSnapshot pins ALL ethCall reads to the fetched block number
    await buildSnapshot({
      config: { ...config, supraOracleAddress: null },
      mirror: makeMirror(),
      nextId: 'assay-000201',
      nowSec: NOW,
      privateKey: TEST_REFEREE_KEY,
    });
    expect(observedBlocks.length).toBeGreaterThan(0);
    for (const blk of observedBlocks) {
      expect(blk).toBe(80_111_222);
    }

    // 2. H5c: If aggregator min/max bounds read fails, buildSnapshot fails closed (STALE_ORACLE halt)
    const boundsFailSnap = await buildSnapshot({
      config: { ...config, supraOracleAddress: null },
      mirror: makeMirror({ boundsFail: true }),
      nextId: 'assay-000202',
      nowSec: NOW,
      privateKey: TEST_REFEREE_KEY,
    });
    expect(boundsFailSnap.status).toBe('halt');
    expect(boundsFailSnap.reason).toBe('STALE_ORACLE');

    // 3. H3: Forged snapshot claiming $999 oracle & $999 TWAP (gap=0) MUST fail replay even if gap matches!
    const forgedPrices = await makeSignedSnapshot({
      oracle: {
        hbarUsd: { roundId: '1', answer: '99900000000', updatedAt: NOW - 60 },
        usdcUsd: { roundId: '1', answer: '100000000', updatedAt: NOW - 60 },
        priceUsdc: '999.00000000',
      },
      pool: {
        id: '0.0.3964804',
        block: 80_111_222,
        windowSec: 1800,
        meanTick: -23027,
        twap: '999.00000000',
        spot: '999.00000000',
      },
      gapBps: { oraclePool: 0, oracleThird: null, poolThird: null },
    });
    const forgedReplay = await replaySnapshot(forgedPrices, {
      config,
      mirror: makeMirror(),
      expectedSigner: REFEREE_ADDR,
    });
    expect(forgedReplay.verified).toBe(false);

    // 4. H3: Forged status="ok" on a block where HBAR/USD was stale (>25h) MUST fail replay!
    const forgedStaleOk = await makeSignedSnapshot({
      status: 'ok',
      reason: 'OK',
      pool: {
        id: '0.0.3964804',
        block: 80_111_222,
        windowSec: 1800,
        meanTick: 75478,
        twap: '0.05274677',
        spot: '0.05274677',
      },
    });
    const staleReplay = await replaySnapshot(forgedStaleOk, {
      config,
      mirror: makeMirror({ hbarUpdatedAt: NOW - 100_000 }),
      expectedSigner: REFEREE_ADDR,
    });
    expect(staleReplay.verified).toBe(false);

    // 5. H3: Forged windowSec != 1800 MUST fail replay!
    const badWindow = await makeSignedSnapshot({
      pool: {
        id: '0.0.3964804',
        block: 80_111_222,
        windowSec: 10,
        meanTick: 75478,
        twap: '0.05274677',
        spot: '0.05274677',
      },
    });
    const badWindowReplay = await replaySnapshot(badWindow, {
      config,
      mirror: makeMirror(),
      expectedSigner: REFEREE_ADDR,
    });
    expect(badWindowReplay.verified).toBe(false);
  });

  // H4: HCS outbox FIFO stop-on-error, outboxId, and critical-row retry survival beyond 5 failures
  it('H4: preserves FIFO order on failure, embeds outboxId, applies backoff, and never drops rev after 5 failures', async () => {
    store = createAssayStore(':memory:');
    const id1 = store.enqueueHcs('rev', { ts: NOW, amountRaw: '10000', payer: '0.0.1' });
    const id2 = store.enqueueHcs('rev', { ts: NOW + 1, amountRaw: '20000', payer: '0.0.2' });

    const calls: string[] = [];
    let failFirst = true;
    const flakyPublisher: HcsPublisher = {
      submitMessage: vi.fn(async (_topic, msg) => {
        calls.push(msg);
        if (failFirst) {
          throw new Error('transient consensus error');
        }
        return { sequenceNumber: calls.length, txId: `tx-${calls.length}` };
      }),
    };

    // Row 1 fails -> MUST stop batch so Row 2 is NOT published ahead of Row 1
    const r1 = await drainHcsOutbox({
      store,
      topicId: '0.0.777777',
      publisher: flakyPublisher,
      nowSec: NOW,
    });
    expect(r1.failed).toBe(1);
    expect(r1.sent).toBe(0);
    expect(calls).toHaveLength(1);
    const parsedFirst = JSON.parse(calls[0]!) as Record<string, unknown>;
    expect(parsedFirst.outboxId).toBe(id1);

    // Immediate retry before backoff expires -> skipped (0 processed)
    const rImmediate = await drainHcsOutbox({
      store,
      topicId: '0.0.777777',
      publisher: flakyPublisher,
      nowSec: NOW + 5,
    });
    expect(rImmediate.processed).toBe(0);

    // Even after 6 consecutive transient failures (advancing clock past backoff), 'rev' stays pending
    let t = NOW + 60;
    for (let i = 0; i < 6; i += 1) {
      await drainHcsOutbox({ store, topicId: '0.0.777777', publisher: flakyPublisher, nowSec: t });
      t += 1_000;
    }
    expect(store.getPendingHcs(10, t)).toHaveLength(2);

    // Recovery: drains id1 then id2 in strict FIFO order
    failFirst = false;
    const recovered = await drainHcsOutbox({
      store,
      topicId: '0.0.777777',
      publisher: flakyPublisher,
      nowSec: t,
    });
    expect(recovered.sent).toBe(2);
    const lastTwo = calls.slice(-2).map((m) => (JSON.parse(m) as { outboxId: number }).outboxId);
    expect(lastTwo).toEqual([id1, id2]);
  });

  // M2: ENS resolve cache, rate limit, and 64KB body size limit
  it('M2: caches /v1/ens/resolve, enforces rate limit, and rejects oversized POST bodies with 413', async () => {
    store = createAssayStore(':memory:');
    const resolveSpy = vi.fn(async (name: string) => ({
      name,
      chain: 'sepolia' as const,
      universalResolver: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe' as Address,
      resolved: false,
      signerAddress: null,
      hederaAccountEvm: null,
      agentContext: null,
      endpointWeb: null,
      endpointMcp: null,
      agentRegistration: null,
      paymentPreference: null,
      hcsTopic: null,
      agentStatus: null,
      fleet: {
        referee: { name: `referee.${name}`, ethAddress: null, hederaAddress: null, status: null, endpointWeb: null },
        trader: { name: `trader.${name}`, ethAddress: null, hederaAddress: null, status: null, endpointWeb: null },
      },
      errors: [],
    }));

    const app = createAssayApp({
      config: loadConfig({ HEDERA_NETWORK: 'mainnet', REFEREE_PRIVATE_KEY: TEST_REFEREE_KEY }),
      store,
      mirror: {
        ethCall: vi.fn(async () => '0x' as Hex),
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
      resolveEnsFn: resolveSpy,
      rateLimitMaxPerMin: 3,
      renderPageFn: () => '<html></html>',
    });

    // Cached second call should NOT hit resolveSpy again
    const e1 = await app.request('/v1/ens/resolve?name=assay.eth', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    const e2 = await app.request('/v1/ens/resolve?name=assay.eth', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    expect(e1.status).toBe(200);
    expect(e2.status).toBe(200);
    expect(resolveSpy).toHaveBeenCalledTimes(1);

    // 4th request from same IP within window -> 429 Too Many Requests
    await app.request('/v1/ens/resolve?name=other.eth', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    const e4 = await app.request('/v1/ens/resolve?name=third.eth', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    expect(e4.status).toBe(429);

    // Oversized body (> 64KB) on POST /v1/verify -> 413 Payload Too Large
    const hugeBody = JSON.stringify({ pad: 'a'.repeat(70_000) });
    const bigRes = await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '5.6.7.8' },
      body: hugeBody,
    });
    expect(bigRes.status).toBe(413);
  });

  // M3: trade cooldown clamp & dynamic WebMCP pricing
  it('M3: enforces trade cooldown against churn and uses dynamic status/network pricing in WebMCP', async () => {
    const snap = await makeSignedSnapshot({ ts: NOW });
    const portfolio: PortfolioState = {
      hbarBalanceRaw: 1_000_00000000n,
      usdcBalanceRaw: 50_000000n,
      runwayDays: 30,
      rolling24hUsd: 0,
      lastTradeAtSec: NOW - 300, // traded 5m ago (< 30m cooldown)
    };
    const clamped = clampDecision(
      { action: 'rebalance', sellHbar: true, amountUsd: 5, reason: 'Churn trade\u0000\u0007' },
      snap,
      portfolio,
      { maxTradeUsd: 10, maxDailyUsd: 30, guardFloorBps: 130, nowSec: NOW },
    );
    expect(clamped.final.action).toBe('hold');
    expect(clamped.clampReasons).toContain('TRADE_COOLDOWN');

    // WebMCP script must not hardcode priceUsd: 0.01 or mainnet 0.0.456858 for testnet/warn
    const html = renderLivePage({
      ensName: 'assay.eth',
      publicBaseUrl: 'https://assay.test',
      network: 'testnet',
      hcsTopicId: null,
      guardAddress: null,
      refereeAddress: REFEREE_ADDR,
      traderAccountId: '0.0.500001',
    });
    expect(html).not.toContain('priceUsd: 0.01,');
    expect(html).toContain('0.0.429274');
  });

  it('isolates concurrent buyExternalX402Input charges, caps streaming bodies, enforces redirect error, and hardens /v1/verify & /v1/check-trade', async () => {
    store = createAssayStore(':memory:');

    const makeChallenge = (amount: string) =>
      Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepts: [
            {
              scheme: 'exact',
              network: 'hedera:mainnet',
              asset: '0.0.456858',
              amount,
              payTo: '0.0.999999',
              maxTimeoutSeconds: 60,
              extra: { feePayer: '0.0.10571514' },
            },
          ],
        }),
        'utf8',
      ).toString('base64');

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    let cancelTriggered = false;

    const concurrentBaseFetch: typeof fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      expect(req.redirect).toBe('error');
      const hasSig = req.headers.has('PAYMENT-SIGNATURE') || req.headers.has('X-PAYMENT');
      if (req.url.includes('/slow-1')) {
        if (!hasSig) {
          return new Response('402', { status: 402, headers: { 'PAYMENT-REQUIRED': makeChallenge('10000') } });
        }
        await firstGate;
        // Stream 100 KB when maxBodyBytes is 64 -> must cancel stream early without reading all chunks
        let sentChunks = 0;
        const stream = new ReadableStream<Uint8Array>({
          pull(ctrl) {
            if (sentChunks >= 50) {
              ctrl.close();
              return;
            }
            sentChunks += 1;
            ctrl.enqueue(new Uint8Array(2048).fill(65));
          },
          cancel() {
            cancelTriggered = true;
          },
        });
        return new Response(stream, { status: 200 });
      }
      if (!hasSig) {
        return new Response('402', { status: 402, headers: { 'PAYMENT-REQUIRED': makeChallenge('20000') } });
      }
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch;

    const sharedFetch = createHederaX402Fetch({
      accountId: '0.0.500001',
      privateKey: TEST_REFEREE_KEY,
      network: 'mainnet',
      baseFetch: concurrentBaseFetch,
      maxAmountUsdcRaw: 50_000n,
    });

    const p1 = buyExternalX402Input({
      url: 'http://[::1]:3000/slow-1',
      fetchWithPayment: sharedFetch,
      store,
      payeeLabel: 'peer-1',
      maxBodyBytes: 64,
    });
    const p2 = buyExternalX402Input({
      url: 'https://peer.example/fast-2',
      fetchWithPayment: sharedFetch,
      store,
      payeeLabel: 'peer-2',
    });

    const res2 = await p2;
    releaseFirst();
    const res1 = await p1;

    expect(res1.amountUsd).toBe(0.01);
    expect(res2.amountUsd).toBe(0.02);
    expect(Buffer.byteLength(res1.untrustedBody, 'utf8')).toBe(64);
    expect(cancelTriggered).toBe(true);

    await expect(
      buyExternalX402Input({
        url: 'https://user:secret@peer.example/leak',
        fetchWithPayment: sharedFetch,
        store,
        payeeLabel: 'peer-3',
      }),
    ).rejects.toThrow(/credentials/i);

    // Server hardening: empty ensName / non-string expectedSigner / invalid sigOnly / scientific amountIn / streaming 413
    const snap = await makeSignedSnapshot({ id: 'assay-000401', ts: NOW - 10 });
    store.saveSnapshot(snap);
    const replaySpy = vi.fn();
    const app = createAssayApp({
      config: loadConfig({ HEDERA_NETWORK: 'mainnet', REFEREE_PRIVATE_KEY: TEST_REFEREE_KEY }),
      store,
      mirror: {
        ethCall: vi.fn(async () => '0x' as Hex),
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
      replaySnapshotFn: replaySpy,
      renderPageFn: () => '<html></html>',
    });

    expect((await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ snapshot: snap, ensName: '   ' }),
    })).status).toBe(400);
    expect((await app.request('/v1/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ snapshot: snap, expectedSigner: 123 }),
    })).status).toBe(400);
    expect((await app.request(`/v1/verify/${snap.id}?sigOnly=maybe`)).status).toBe(400);
    expect((await app.request('/v1/check-trade?sellHbar=true&amountIn=1e25')).status).toBe(400);
    expect(replaySpy).not.toHaveBeenCalled();

    // Streaming chunked POST > 64KB without Content-Length returns 413 without hanging
    let pulls = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        pulls += 1;
        if (pulls > 10) {
          ctrl.close();
          return;
        }
        ctrl.enqueue(new Uint8Array(20_000).fill(97));
      },
    });
    const stream413 = await app.request(
      new Request('http://localhost/v1/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: hugeStream,
        duplex: 'half',
      } as RequestInit),
    );
    expect(stream413.status).toBe(413);

    // x402 accepted checks: mismatched scheme, empty payTo, and hex amount fail closed before calling facilitator
    const mockFac: X402FacilitatorClient = {
      getSupported: vi.fn(async () => ({ kinds: [] })),
      getFeePayer: vi.fn(async () => '0.0.10571514'),
      verify: vi.fn(async () => ({ isValid: true, payer: '0.0.912345' })),
      settle: vi.fn(async () => ({ success: true, transaction: 'tx' })),
    };
    const appPay = createAssayApp({
      config: loadConfig({
        HEDERA_NETWORK: 'mainnet',
        TRADER_ACCOUNT_ID: '0.0.500001',
        REFEREE_PRIVATE_KEY: TEST_REFEREE_KEY,
      }),
      store,
      mirror: {
        ethCall: vi.fn(async () => '0x' as Hex),
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
      facilitator: mockFac,
      nowSec: () => NOW,
      renderPageFn: () => '<html></html>',
    });
    const badPayHeaders = [
      Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepted: { scheme: 'upto', network: 'hedera:mainnet', asset: '0.0.456858', amount: '10000', payTo: '0.0.500001' },
          payload: { transaction: 'AQID' },
        }),
      ).toString('base64'),
      Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepted: { scheme: 'exact', network: 'hedera:mainnet', asset: '0.0.456858', amount: '10000', payTo: '' },
          payload: { transaction: 'AQID' },
        }),
      ).toString('base64'),
      Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepted: { scheme: 'exact', network: 'hedera:mainnet', asset: '0.0.456858', amount: '0x2710', payTo: '0.0.500001' },
          payload: { transaction: 'AQID' },
        }),
      ).toString('base64'),
      Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepted: { scheme: 'exact', network: 'hedera:mainnet', asset: '0.0.456858', amount: '10000', payTo: 12345 },
          payload: { transaction: 'AQID' },
        }),
      ).toString('base64'),
      Buffer.from(
        JSON.stringify({
          x402Version: 2,
          accepted: { scheme: null, network: 'hedera:mainnet', asset: '0.0.456858', amount: '10000', payTo: '0.0.500001' },
          payload: { transaction: 'AQID' },
        }),
      ).toString('base64'),
    ];
    for (const hdr of badPayHeaders) {
      const res = await appPay.request('/v1/integrity/HBAR', { headers: { 'PAYMENT-SIGNATURE': hdr } });
      expect([400, 402]).toContain(res.status);
    }
    expect(mockFac.verify).not.toHaveBeenCalled();
    expect(mockFac.settle).not.toHaveBeenCalled();

    // Direct handleMcpRequest rejects non-POST with 405 Allow: POST and oversized POST with 413
    const directGetMcp = await handleMcpRequest(new Request('http://localhost/mcp', { method: 'GET' }), {
      config: loadConfig({ HEDERA_NETWORK: 'mainnet' }),
      getPreviewSnapshot: async () => snap,
      verifyAndReplay: async () => {
        throw new Error('should not invoke');
      },
    });
    expect(directGetMcp.status).toBe(405);
    expect(directGetMcp.headers.get('allow')).toBe('POST');

    const directBigMcp = await handleMcpRequest(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pad: 'x'.repeat(70_000) }),
      }),
      {
        config: loadConfig({ HEDERA_NETWORK: 'mainnet' }),
        getPreviewSnapshot: async () => snap,
        verifyAndReplay: async () => {
          throw new Error('should not invoke');
        },
      },
    );
    expect(directBigMcp.status).toBe(413);

    // /v1/onchain enforces rate limiting (429), Cache-Control: no-store when degraded, and error URL redaction
    const guardedApp = createAssayApp({
      config: loadConfig({ HEDERA_NETWORK: 'mainnet', TRADER_ACCOUNT_ID: '0.0.500001', REFEREE_PRIVATE_KEY: TEST_REFEREE_KEY }),
      store,
      mirror: {
        ethCall: vi.fn(async () => '0x' as Hex),
        getLatestBlockNumber: vi.fn(async () => 80_000_000),
        dryRunContractCall: vi.fn(async () => ({ ok: true, result: '0x' as Hex })),
      },
      rateLimitMaxPerMin: 2,
      buildFreshSnapshot: async () => {
        throw new Error('Upstream failed at https://user:secret@mirror.example/api/v1/blocks\nstack frame');
      },
      getOnChainOverviewFn: async () => ({
        network: 'mainnet',
        chainId: 295,
        fetchedAt: NOW,
        degraded: true,
        mirrorNodeBaseUrl: 'https://mainnet-public.mirrornode.hedera.com',
        hashScanBaseUrl: 'https://hashscan.io/mainnet',
        guard: {
          configured: false,
          address: null,
          entityId: null,
          hashScanUrl: null,
          sourcifyUrl: null,
          verificationStatus: 'unverified',
          limits: { maxTradeUsd: 10, maxDailyUsd: 30, maxGapBps: 150, floorBps: 130 },
          balances: { whbarRaw: '0', whbarHuman: 0, usdcRaw: '0', usdcHuman: 0, totalUsdEstimate: null, whbarSharePct: null, targetBandPct: [20, 80] },
          recentExecutions: [],
        },
        trader: {
          configured: false,
          accountId: null,
          evmAddress: null,
          hashScanUrl: null,
          hbarTinybars: null,
          hbarHuman: null,
          usdcRaw: null,
          usdcHuman: null,
          whbarRaw: null,
          whbarHuman: null,
        },
        hcs: { configured: false, topicId: null, hashScanUrl: null, latestSequence: null, recentMessages: [] },
        protocol: {
          poolEntityId: '0.0.3964804',
          poolEvm: '0xC5B707348dA504E9Be1bD4E21525459830e7B11d',
          swapRouterEntityId: '0.0.3949434',
          swapRouterEvm: '0x00000000000000000000000000000000003c437a',
          whbarEntityId: '0.0.1456986',
          usdcEntityId: '0.0.456858',
          chainlinkHbarUsd: '0xAF685FB45C12b92b5054ccb9313e135525F9b5d5',
          chainlinkUsdcUsd: '0x2b358642c7C37b6e400911e4FE41770424a7349F',
          supraPushOracle: '0xD02cc7a670047b6b012556A88e275c685d25e0c9',
          htsSystemContract: '0x0000000000000000000000000000000000000167',
        },
        identity: {
          ensName: 'assay.eth',
          universalResolver: '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe',
          refereeSigner: REFEREE_ADDR,
          erc8004Registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
          erc8004AgentId: null,
        },
        verifiedProofs: {
          mainnetGuardEntityId: '0.0.10978610',
          mainnetGuardAddress: '0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d',
          mainnetGuardHashScanUrl: 'https://hashscan.io/mainnet/contract/0.0.10978610',
          mainnetGuardSourcifyUrl: 'https://sourcify.dev/#/lookup/0x2CDeBB9AA9eC1c00fc5a5a97D68653a1DeCc293d',
          testnetGuardEntityId: '0.0.11747803',
          testnetGuardHashScanUrl: 'https://hashscan.io/testnet/contract/0.0.11747803',
          testnetAllowedSwapTx: '0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c',
          testnetAllowedSwapUrl: 'https://hashscan.io/testnet/transaction/0xe05333142f3140dfc2f9f8246f23cc55224b7b9fea5dbbe8cb04d2cdc2583f5c',
          testnetRevertTx: '0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5',
          testnetRevertUrl: 'https://hashscan.io/testnet/transaction/0xf65939ffae87006a1705752a60c1af701386109f6c23a2cdd6d66c7f0556c2e5',
          testnetErc8004AgentId: '350',
          testnetErc8004Tx: '0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707',
          testnetErc8004Url: 'https://hashscan.io/testnet/transaction/0x40ac9885b7a9a880c8ba0878459ef36c3de4f75eb579949025a6286c158b5707',
        },
        errors: ['mirror timeout'],
      }),
      renderPageFn: () => '<html></html>',
    });

    const onchain1 = await guardedApp.request('/v1/onchain', { headers: { 'x-forwarded-for': '9.9.9.9' } });
    expect(onchain1.status).toBe(200);
    expect(onchain1.headers.get('cache-control')).toBe('no-store');
    await guardedApp.request('/v1/onchain', { headers: { 'x-forwarded-for': '9.9.9.9' } });
    expect((await guardedApp.request('/v1/onchain', { headers: { 'x-forwarded-for': '9.9.9.9' } })).status).toBe(429);

    store.saveSnapshot(await makeSignedSnapshot({ id: 'assay-000402', ts: NOW - 500 }));
    const err503 = await guardedApp.request('/v1/integrity/HBAR');
    expect(err503.status).toBe(503);
    expect(err503.headers.get('cache-control')).toBe('no-store');
    const err503Text = await err503.text();
    expect(err503Text).not.toContain('secret');
    expect(err503Text).toContain('[REDACTED_URL]');
  });
});
