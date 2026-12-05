import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run } from '../bin/assay-pay.mjs';

const endpoint = 'https://assay.assayhbar.com/v1/integrity/HBAR';
const network = 'hedera:mainnet';
const payer = '0.0.987654';
const transaction = '0.0.10571514@1700000000.000000123';
const link = 'https://hashscan.io/mainnet/transaction/0.0.10571514-1700000000-000000123';
const offer = { scheme: 'exact', network, asset: '0.0.456858', amount: '10000', payTo: '0.0.10976821',
  maxTimeoutSeconds: 60, extra: { feePayer: '0.0.10571514' } };
const quote = { x402Version: 2, resource: { url: endpoint }, accepts: [offer] };
const snapshot = { id: 'assay-000123', status: 'ok', reason: 'aligned', asset: 'HBAR',
  signer: '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd', sig: '0x' + 'ab'.repeat(65) };
const receipt = { success: true, network, payer, transaction, snapshotId: snapshot.id };
const header = obj => Buffer.from(JSON.stringify(obj)).toString('base64');
const challenge = q => new Response(null, {status: 402, headers: {'payment-required': header(q)}});
const settled = (r = receipt, body = snapshot) => new Response(JSON.stringify(body), {
  headers: {'payment-response': header(r)} });

function harness(q = quote, response = () => settled()) {
  const seen = { requests: [], selected: null, keys: 0, output: [] };
  const deps = {
    fetchImpl: async (url, init) => {
      assert.equal(url, endpoint);
      assert.equal(init.redirect, 'error');
      seen.requests.push(init);
      if (seen.requests.length === 1) return challenge(q);
      assert.ok(seen.output.some(line => line.includes(link)), 'show the attempt before sending');
      return response();
    },
    getWallet: async () => { seen.keys++; return { account: payer, key: 'test injection' }; },
    sign: async selected => {
      seen.selected = selected;
      return { transactionId: transaction, headers: { 'PAYMENT-SIGNATURE': 'fixture' } };
    },
    log: line => seen.output.push(line),
  };
  return {seen, deps};
}

for (const [label, patch] of Object.entries({
  'two cents': {amount:'20000'}, asset: {asset:'0.0.1'}, payee: {payTo:payer},
  sponsor: {extra:{feePayer:payer}}, network: {network:'hedera:testnet'}, scheme: {scheme:'upto'},
  method: {extra:{...offer.extra, assetTransferMethod:'transferExecutor'}},
})) {
  test('refuses ' + label + ' before wallet access', async () => {
    const {seen, deps} = harness({...quote, accepts:[{...offer,...patch}]});
    await assert.rejects(run([], deps), /quote/i);
    assert.equal(seen.keys, 0);
    assert.equal(seen.selected, null);
    assert.equal(seen.requests.length, 1);
  });
}
test('requires the fixed resource and protocol', async () => {
  for (const q of [{...quote, resource:{url:'https://example.com'}}, {...quote,x402Version:1}]) {
    const {seen, deps} = harness(q);
    await assert.rejects(run([], deps), /quote/i);
    assert.equal(seen.keys, 0);
  }
});
test('check never reads the wallet or sends a second request', async () => {
  const {seen, deps} = harness();
  await run(['--check'], deps);
  assert.equal(seen.keys, 0);
  assert.equal(seen.requests.length, 1);
  assert.match(seen.output.join('\n'), /0\.01 USDC/);
});
test('help needs no HTTP request and rejects unknown arguments without echo', async () => {
  const {seen, deps} = harness();
  await run(['--help'], deps);
  assert.equal(seen.requests.length, 0);
  await assert.rejects(run(['pretend-secret'], deps), e => !e.message.includes('pretend-secret'));
  assert.equal(seen.requests.length, 0);
});
test('only the pinned offer reaches signing and the matching receipt unlocks the result', async () => {
  const {seen, deps} = harness({...quote, accepts:[{...offer, amount:'20000'}, offer]});
  await run([], deps);
  assert.deepEqual(seen.selected.accepts, [offer]);
  assert.equal(seen.requests.length, 2);
  assert.equal(seen.requests[1].headers['PAYMENT-SIGNATURE'], 'fixture');
  assert.match(seen.output.join('\n'), /assay-000123/);
  assert.match(seen.output.join('\n'), /ok/);
});
test('timeout, HTTP failure and wrong or absent receipts retain the original link without a retry', async () => {
  const responses = [
    () => { throw Error('private-error-body'); }, () => new Response(null,{status:402}),
    () => new Response('{}'), () => settled({...receipt, success: false}),
    () => settled({...receipt, network:'hedera:testnet'}), () => settled({...receipt, payer:'0.0.9'}),
    () => settled({...receipt, transaction:'0.0.10571514@1700000001.000000123'}),
    () => settled({...receipt, snapshotId:'assay-000124'}),
  ];
  for (const response of responses) {
    const {seen, deps} = harness(quote, response);
    await assert.rejects(run([], deps), e => e.message.includes(link) && !e.message.includes('private-error-body'));
    assert.equal(seen.requests.length, 2);
  }
});

test('a confirmed settlement with an unusable verdict is reported as paid', async () => {
  const {seen, deps} = harness(quote, () => settled(receipt, {...snapshot, signer: payer}));
  await assert.rejects(run([], deps), e => /settled/i.test(e.message) && e.message.includes(link));
  assert.equal(seen.requests.length, 2);
});

test('the executable accepts keyless checks, rejects missing noninteractive wallets and sanitizes key parser errors', () => {
  const cli = fileURLToPath(new URL('../bin/assay-pay.mjs', import.meta.url));
  const fakeFetch = 'globalThis.fetch = async () => new Response(null,{status:402,headers:'
    + JSON.stringify({'payment-required':header(quote)}) + '})';
  const invoke = (args, env = {}) => spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(fakeFetch), cli, ...args,
  ], { cwd: '/', encoding:'utf8', env, input: '' });
  assert.equal(invoke(['--check']).status, 0);
  const missing = invoke([]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /interactive terminal/);
  const secret = 'fixture-unparseable-key-material';
  const malformed = invoke([], { BUYER_ACCOUNT_ID: payer, BUYER_PRIVATE_KEY: secret });
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /Invalid key format/);
  assert.ok(!(malformed.stdout + malformed.stderr).includes(secret));
});
