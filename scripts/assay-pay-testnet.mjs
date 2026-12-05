// Run from the Assay checkout: node scripts/assay-pay-testnet.mjs
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { tsImport } from 'tsx/esm/api';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { createClientHederaSigner, PrivateKey, Transaction } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';

const { buildPaymentRequiredHeader, createX402FacilitatorClient, verifyAndSettlePayment } =
  await tsImport('../src/x402/payment.ts', import.meta.url);
const { createAssayStore } = await tsImport('../src/db/index.ts', import.meta.url);
const network = 'hedera:testnet';
const token = '0.0.429274';
const seller = '0.0.11729181'; // Assay's testnet owner account receives the practice payment.
const feePayer = '0.0.7162784';
const facilitatorUrl = 'https://api.testnet.blocky402.com';
const mirror = 'https://testnet.mirrornode.hedera.com/api/v1';

async function lookup(path) {
  const res = await fetch(mirror + path, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Testnet lookup returned HTTP ${res.status} for ${path}.`);
  return res.json();
}

export async function checkBuyer(account) {
  if (!/^0\.0\.[1-9]\d*$/.test(account) || [seller, feePayer].includes(account)) {
    throw new Error('Enter your own testnet account ID in 0.0.12345 format.');
  }
  const record = await lookup('/accounts/' + account + '?transactions=false');
  if (record.account !== account || record.deleted) throw new Error('Testnet account is unavailable.');
  const { tokens } = await lookup(`/accounts/${account}/tokens?token.id=${token}`);
  const balance = tokens?.find(entry => entry.token_id === token)?.balance ?? 0;
  if (BigInt(balance) < 10000n) {
    throw new Error(`Get test USDC at https://faucet.circle.com (USDC → Hedera Testnet). Send to: ${account}. Once the tokens arrive, rerun this script.`);
  }
  return record;
}

export function readTestnetKey(raw, record) {
  let key;
  try {
    key = /^(0x)?[0-9a-f]{64}$/i.test(raw)
      ? PrivateKey.fromStringECDSA(raw.replace(/^0x/i, ''))
      : PrivateKey.fromStringDer(raw);
  } catch {
    throw new Error('Unrecognized key format. Use the ECDSA hex key or a Hedera DER key.');
  }
  const publicKey = key.publicKey.toStringRaw().toLowerCase();
  const matches = record.key
    ? record.key.key?.toLowerCase() === publicKey
    : !!record.evm_address && key.publicKey.toEvmAddress().toLowerCase().replace(/^0x/, '') === record.evm_address.toLowerCase().replace(/^0x/, '');
  if (!matches) throw new Error('This key does not match your testnet account.');
  return key;
}

function hashScan(id) {
  const normalized = id.replace(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/, '$1-$2-$3');
  return 'https://hashscan.io/testnet/transaction/' + encodeURIComponent(normalized);
}

// Use Assay's merchant code locally, with a one-cent practice quote and an in-memory ledger.
// Only the testnet facilitator receives the signed transfer. No price feed is needed.
export async function payOnce(account, key, facilitator) {
  if (await facilitator.getFeePayer(network) !== feePayer) throw new Error('Testnet fee payer is unavailable.');
  const { payload, requirements } = buildPaymentRequiredHeader({
    network: 'testnet', payTo: seller, status: 'ok', resourceUrl: 'http://localhost/assay/testnet-practice', feePayer,
  });
  payload.resource.description = 'Assay testnet payment rehearsal';
  if (requirements.scheme !== 'exact' || requirements.network !== network || requirements.asset !== token ||
      requirements.amount !== '10000' || requirements.payTo !== seller || requirements.extra?.feePayer !== feePayer) {
    throw new Error('Practice quote changed. Nothing signed.');
  }
  const signer = createClientHederaSigner(account, key, { network });
  const client = new x402Client().register(network, new ExactHederaScheme(signer));
  const signed = await client.createPaymentPayload(payload);
  const tx = Transaction.fromBytes(Buffer.from(signed.payload.transaction, 'base64'));
  console.log('Track this attempt before retrying:', hashScan(tx.transactionId.toString()));
  const headers = new x402HTTPClient(client).encodePaymentSignatureHeader(signed);
  const store = createAssayStore(':memory:');
  try {
    const result = await verifyAndSettlePayment({
      paymentHeader: headers['PAYMENT-SIGNATURE'], requirements, facilitator, store,
      snapshotId: 'testnet-payment-rehearsal', traderAccountId: seller, testBuyerAccountId: account,
    });
    if (!result.ok) throw new Error(result.reason);
    return result.txHash;
  } finally {
    store.close();
  }
}

async function main() {
  const facilitator = createX402FacilitatorClient(facilitatorUrl);
  if (await facilitator.getFeePayer(network) !== feePayer) throw new Error('Testnet fee payer is unavailable.');
  console.log(`Hedera TESTNET • 0.01 test USDC to Assay ${seller} • network fee sponsored`);
  const [option, checkAccount] = process.argv.slice(2);
  if (option === '--check') {
    await lookup('/accounts/' + seller + '?transactions=false');
    if (checkAccount) await checkBuyer(checkAccount);
    console.log('Read-only checks passed.');
    return;
  }
  if (option || !process.stdin.isTTY) throw new Error('Run interactively in the Cursor terminal, or use --check.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let account;
  try { account = (await rl.question('Your testnet account ID (0.0.…): ')).trim(); }
  finally { rl.close(); }
  const record = await checkBuyer(account);
  // Bash reads directly from the terminal with echo off. The key stays out of argv and shell history.
  const raw = execFileSync('/bin/bash', ['-c',
    'IFS= read -rs -p "Paste the matching testnet key, then press Enter to pay (hidden): " secret || exit 1; printf "\\n" >&2; printf "%s" "$secret"'],
    { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' }).trim();
  const receipt = await payOnce(account, readTestnetKey(raw, record), facilitator);
  console.log('Settled 0.01 test USDC:', hashScan(receipt));
}

if (import.meta.main) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
