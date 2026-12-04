/**
 * One-time Hedera Trader bootstrap helper:
 *  1. Associates USDC and WHBAR with TRADER_ACCOUNT_ID (idempotent).
 *  2. Creates an immutable HCS ledger topic with TRADER's public key as submitKey (no adminKey).
 *
 * Run on VPS (or locally for testnet):
 *   HEDERA_NETWORK=mainnet TRADER_ACCOUNT_ID=0.0.<id> TRADER_PRIVATE_KEY=0x... \
 *     pnpm tsx scripts/bootstrap-hedera-trader.ts
 */
import {
  AccountId,
  Client,
  PrivateKey,
  TokenAssociateTransaction,
  TokenId,
  TopicCreateTransaction,
} from '@hiero-ledger/sdk';
import { HEDERA_ADDRESSES, hashScanTopicUrl, isValidHederaAccountId } from '../src/config.js';
import type { HederaNetwork } from '../src/types.js';

function parsePrivateKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  if (/^30[0-9a-fA-F]{60,}$/.test(trimmed)) {
    return PrivateKey.fromStringDer(trimmed);
  }
  const stripped = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  return PrivateKey.fromStringECDSA(stripped);
}

async function main() {
  const network: HederaNetwork = process.env.HEDERA_NETWORK === 'testnet' ? 'testnet' : 'mainnet';
  const accountIdStr = process.env.TRADER_ACCOUNT_ID?.trim() ?? '';
  const privateKeyRaw = process.env.TRADER_PRIVATE_KEY?.trim() ?? '';
  const skipTopic = process.env.SKIP_TOPIC === '1';

  if (!isValidHederaAccountId(accountIdStr)) {
    throw new Error('Set TRADER_ACCOUNT_ID=0.0.<id> before running bootstrap-hedera-trader.ts');
  }
  if (!privateKeyRaw) {
    throw new Error('Set TRADER_PRIVATE_KEY before running bootstrap-hedera-trader.ts');
  }

  const net = HEDERA_ADDRESSES[network];
  const accountId = AccountId.fromString(accountIdStr);
  const operatorKey = parsePrivateKey(privateKeyRaw);

  const client = Client.forName(network).setOperator(accountId, operatorKey);

  try {
    console.log(`Bootstrapping Trader ${accountIdStr} on Hedera ${network}...`);

    // 1. Associate USDC + WHBAR (idempotent if already associated)
    const tokenIds = [TokenId.fromString(net.usdcEntityId), TokenId.fromString(net.whbarEntityId)];
    try {
      const assocTx = await new TokenAssociateTransaction()
        .setAccountId(accountId)
        .setTokenIds(tokenIds)
        .execute(client);
      const assocReceipt = await assocTx.getReceipt(client);
      console.log(
        `Associated USDC (${net.usdcEntityId}) & WHBAR (${net.whbarEntityId}): ${assocReceipt.status.toString()}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT')) {
        console.log('Tokens already associated (skipping).');
      } else {
        throw err;
      }
    }

    // 2. Create immutable HCS ledger topic (submitKey = Trader only, no adminKey)
    if (!skipTopic) {
      const topicTx = await new TopicCreateTransaction()
        .setTopicMemo('Assay Price Referee Ledger v1 (rev/cost/decision/beat)')
        .setSubmitKey(operatorKey.publicKey)
        .execute(client);
      const topicReceipt = await topicTx.getReceipt(client);
      const topicId = topicReceipt.topicId?.toString();
      if (!topicId) {
        throw new Error('TopicCreateTransaction succeeded without topicId');
      }
      console.log(`\nHCS_TOPIC_ID=${topicId}`);
      console.log(`HashScan: ${hashScanTopicUrl(network, topicId)}`);
    }
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
