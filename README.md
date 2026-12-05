# Assay buyer CLI

Buy a fresh, signed HBAR/USDC price verdict from Assay with your own Hedera mainnet account. Use Node.js 24.2 or newer and npm.

Check the current offer from any folder. This takes no wallet or key.

```sh
npx --yes github:cleanerzkp/assay#buyer-cli --check
```

To buy once, use an account holding at least **0.01 native USDC** on Hedera mainnet (token `0.0.456858`). The facilitator sponsors the network fee. Run the command, enter your numeric account ID, then enter its private key at the hidden local prompt. Pressing Enter at the key prompt authorizes the purchase.

```sh
npx --yes github:cleanerzkp/assay#buyer-cli
```

The CLI accepts raw ECDSA hex and Hedera DER private keys. If you already export `HEDERA_ACCOUNT_ID` and `HEDERA_PRIVATE_KEY`, the purchase uses them directly. A configured `BUYER_ACCOUNT_ID` or `BUYER_PRIVATE_KEY` selects the `BUYER_*` pair instead. Keep wallet credentials out of command arguments and chat.

The buyer checks the quote before reading your key. It requires the exact Assay endpoint, token, amount, recipient `0.0.10976821` and fee sponsor `0.0.10571514`. A two-cent alert quote ends the run before signing.

The CLI displays a HashScan link before sending the signed request. After settlement it prints the snapshot ID, verdict and a signature-verification link. If the response is interrupted, check that same transaction on HashScan before starting a new purchase. Share only the public receipt and replay link.
