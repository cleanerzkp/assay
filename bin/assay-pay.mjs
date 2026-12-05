#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { x402Client, x402HTTPClient } from '@x402/core/client';

const origin = 'https://assay.assayhbar.com';
const endpoint = origin + '/v1/integrity/HBAR';
const network = 'hedera:mainnet';
const merchant = '0.0.10976821';
const feePayer = '0.0.10571514';
const token = '0.0.456858';
const referee = '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';
const terms = '0.01 USDC on Hedera mainnet to Assay ' + merchant + ' (network fee sponsored).';
const help = [
  'assay-pay           Buy one signed HBAR verdict for ' + terms,
  'assay-pay --check   Check the current quote without a wallet.',
  'assay-pay --help    Show these commands.',
  'The purchase prompts for your account and hidden private key. You can also set',
  'HEDERA_ACCOUNT_ID and HEDERA_PRIVATE_KEY, or BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY.',
].join('\n');

class BuyerError extends Error {}

function chooseQuote(http, response) {
  let quote;
  try {
    quote = http.getPaymentRequiredResponse(name => response.headers.get(name));
  } catch {
    throw new BuyerError('Assay returned an unreadable payment quote.');
  }
  const offers = Array.isArray(quote?.accepts) ? quote.accepts : [];
  const allowed = offers.filter(offer =>
    offer?.scheme === 'exact' && offer.network === network && offer.asset === token &&
    offer.amount === '10000' && offer.payTo === merchant && offer.extra?.feePayer === feePayer &&
    (offer.extra.assetTransferMethod ?? 'cryptoTransfer') === 'cryptoTransfer'
  );
  if (quote?.x402Version !== 2 || quote.resource?.url !== endpoint || allowed.length !== 1) {
    throw new BuyerError('Assay has no matching 0.01 USDC quote. Nothing signed.');
  }
  return { ...quote, accepts: allowed };
}

async function prompt(label, hidden) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    throw new BuyerError('Use an interactive terminal or set both wallet environment variables. See --help.');
  }
  const silent = hidden ? new Writable({ write(_chunk, _encoding, done) { done(); } }) : null;
  const rl = createInterface({ input: process.stdin, output: silent ?? process.stderr, terminal: true });
  const cancel = new AbortController();
  rl.once('SIGINT', () => cancel.abort());
  rl.once('close', () => cancel.abort());
  try {
    if (hidden) process.stderr.write(label);
    return (await rl.question(hidden ? '' : label, { signal: cancel.signal })).trim();
  } catch {
    throw new BuyerError('Purchase canceled before signing.');
  } finally {
    rl.close();
    silent?.end();
    if (hidden) process.stderr.write('\n');
  }
}

function checkAccount(account) {
  if (!/^0\.0\.[1-9]\d{0,18}$/.test(account) || [merchant, feePayer].includes(account)) {
    throw new BuyerError('Use your own numeric mainnet account ID, for example 0.0.12345.');
  }
}

async function readWallet() {
  const buyerEnv = process.env.BUYER_ACCOUNT_ID !== undefined || process.env.BUYER_PRIVATE_KEY !== undefined;
  const account = (buyerEnv ? process.env.BUYER_ACCOUNT_ID : process.env.HEDERA_ACCOUNT_ID)?.trim()
    || await prompt('Your Hedera mainnet account ID: ', false);
  checkAccount(account);
  const key = (buyerEnv ? process.env.BUYER_PRIVATE_KEY : process.env.HEDERA_PRIVATE_KEY)?.trim()
    || await prompt('Local private key (hidden; press Enter to pay 0.01 USDC): ', true);
  return { account, key };
}

async function signPayment(quote, wallet, client, http) {
  const { createClientHederaSigner, PrivateKey, Transaction } = await import('@x402/hedera');
  const { ExactHederaScheme } = await import('@x402/hedera/exact/client');
  let key;
  try {
    key = /^(0x)?[0-9a-f]{64}$/i.test(wallet.key)
      ? PrivateKey.fromStringECDSA(wallet.key.replace(/^0x/i, ''))
      : PrivateKey.fromStringDer(wallet.key);
  } catch {
    throw new BuyerError('Invalid key format. Use a raw ECDSA hex key or a Hedera DER private key.');
  }
  try {
    const signer = createClientHederaSigner(wallet.account, key, { network });
    client.register(network, new ExactHederaScheme(signer));
    const payload = await client.createPaymentPayload(quote);
    const tx = Transaction.fromBytes(Buffer.from(payload.payload.transaction, 'base64'));
    return { transactionId: tx.transactionId.toString(), headers: http.encodePaymentSignatureHeader(payload) };
  } catch {
    throw new BuyerError('Could not prepare the transfer locally. No payment request was sent.');
  }
}

function normalizedTransactionId(id) {
  if (typeof id !== 'string') return null;
  const normalized = id.replace(/^(\d+\.\d+\.\d+)@(\d+)\.(\d{9})$/, '$1-$2-$3');
  return /^\d+\.\d+\.\d+-\d+-\d{9}$/.test(normalized) ? normalized : null;
}

export async function run(args, { fetchImpl = fetch, getWallet = readWallet, sign = signPayment, log = console.log } = {}) {
  const option = args[0];
  if (args.length > 1 || (args.length && !['--help', '--check'].includes(option))) {
    throw new BuyerError('Unknown arguments. Use --help. Wallet credentials belong in the prompt or environment.');
  }
  if (option === '--help') return log(help);

  const client = new x402Client();
  const http = new x402HTTPClient(client);
  const request = { redirect: 'error', headers: { Accept: 'application/json' } };
  let first;
  try {
    first = await fetchImpl(endpoint, { ...request, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new BuyerError('Could not reach the Assay quote endpoint. Nothing signed.');
  }
  if (first.status !== 402) throw new BuyerError('Expected an HTTP 402 quote from Assay. Nothing signed.');
  const quote = chooseQuote(http, first);
  log('Current quote: ' + terms);
  if (option === '--check') return;

  const wallet = await getWallet();
  checkAccount(wallet.account);
  const signed = await sign(quote, wallet, client, http);
  const id = normalizedTransactionId(signed.transactionId);
  if (!id?.startsWith(feePayer + '-')) throw new BuyerError('Unexpected local transaction ID. No payment request was sent.');
  const link = 'https://hashscan.io/mainnet/transaction/' + id;
  log('Track this payment attempt: ' + link);

  let paid, receipt;
  try {
    paid = await fetchImpl(endpoint, {
      ...request, headers: { ...request.headers, ...signed.headers }, signal: AbortSignal.timeout(60_000),
    });
    if (!paid.ok) throw new Error();
    receipt = http.getPaymentSettleResponse(name => paid.headers.get(name));
    if (receipt?.success !== true || receipt.network !== network || receipt.payer !== wallet.account ||
        normalizedTransactionId(receipt.transaction) !== id) throw new Error();
  } catch {
    throw new BuyerError('Could not confirm the paid response. Check this attempt before retrying: ' + link);
  }
  log('Settled: ' + link);
  try {
    const snapshot = await paid.json();
    if (!/^assay-\d+$/.test(snapshot?.id) || receipt.snapshotId !== snapshot.id ||
        snapshot.asset !== 'HBAR' || !['ok', 'warn', 'halt'].includes(snapshot.status) ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(snapshot.reason) || snapshot.signer?.toLowerCase() !== referee.toLowerCase() ||
        !/^0x[0-9a-f]{130}$/i.test(snapshot.sig)) throw new Error();
    log('HBAR verdict: ' + snapshot.status + ' (' + snapshot.reason + '), snapshot ' + snapshot.id);
    log('Replay: ' + origin + '/r/' + snapshot.id);
    log('Verify the signature: ' + origin + '/v1/verify/' + snapshot.id + '?expectedSigner=' + referee);
  } catch {
    throw new BuyerError('Payment settled, but the signed verdict could not be read. Keep this receipt: ' + link);
  }
}

if (import.meta.main) {
  run(process.argv.slice(2)).catch(error => {
    console.error(error instanceof BuyerError ? error.message : 'The Assay buyer could not complete the request.');
    process.exitCode = 1;
  });
}
