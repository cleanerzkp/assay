# Assay — Saturday Morning Execution Runbook

> **Goal:** Commit and push all verified overnight slices cleanly, redeploy Lightsail HTTPS, land every pending on-chain proof (Hedera testnet revert, Hedera mainnet `AssayGuard` deploy/verify/swap, external x402 trade, Sepolia ENSv2, ERC-8004, HCS-14), update `README.md`, and record the 3:00 real-speed demo well ahead of **Sun Dec 6, 2026 16:00 Warsaw** (confirmed hard cutoff **18:00 Warsaw**).
>
> **Secret Hygiene:** Never place Owner private keys, `.env`, `.env.testnet`, API tokens, or personal IPs in commits, screenshots, or terminal recordings.

---

## Part 1: Verify the release on GitHub

From the repository root, run `pnpm verify` and compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/main`. The two hashes should match before redeploying Lightsail.

---

## Part 2: `< 20`-Minute Saturday Morning Execution Sequence

### Step 0 (~1 min) — Confirm Submission Cutoff & Live Environment

1. Check the **ETHGlobal Hacker Dashboard** and lock in the exact Sunday submission deadline (**16:00 Warsaw** personal target / **18:00 Warsaw** confirmed hard cutoff).
2. Confirm local MacBook secret files exist with strict permissions (`chmod 600 .env.testnet`) and zero secrets appear in `git status -sb`.

### Step 1 (~3 min) — VPS Redeploy (`docker compose up -d --build`) & `/browser` Visual Check

SSH into the Lightsail VPS (using your local `~/.ssh/config` host alias or private SSH target — never paste personal IPs into repo docs or terminal recordings):

```bash
ssh <ASSAY_VPS_HOST> '
  cd ~/assay && \
  git pull origin main && \
  docker compose up -d --build && \
  docker compose ps
'
```

Smoke-test the live endpoints from your workstation:

```bash
curl -fsS https://assay.assayhbar.com/health | jq .
curl -fsS https://assay.assayhbar.com/v1/preview/HBAR | jq '{id, status, reason, gapBps}'
curl -i https://assay.assayhbar.com/v1/integrity/HBAR | head -n 20
```

Run a `/browser` visual QA sweep against **`https://assay.assayhbar.com`**:
- **Daylight mode (desktop >= 1200px & ~992px):** Verify `referee.*` / `trader.*` fleet cards do not split mid-TLD, `.mono-copy-row` truncates cleanly with Copy -> Check icons, Network tab shows only **1** `GET /v1/ens/resolve` request on boot (no cancelled duplicate), NumberFlow digits roll smoothly, Calibration Inspector (`120 bps Warn`, `180 bps Revert`, `265 bps Halt`, `Live reading`) shifts needle + zone fill cleanly while `#x402-price-pill` flips between `$0.01 USDC` and `$0.02 USDC surge` and the 3-gate strip (`Oracle Fresh`, `Bounds Clear`, `Guard <= 150 bps`) updates live, and the standalone `Agent Kit v4 Policy` tab (`AssayAuditHook` + `AssayPriceIntegrityPolicy`) balances the lower grid.
- **Dark mode:** Toggle `#theme-toggle` and verify crisp contrast across gauge, Vernier ticks, simulator floor bars, and code well.
- **Mobile (`375px`):** Verify 2x2 Calibration Inspector segmented grid thumb tracks properly and zero horizontal overflow occurs.

### Step 2 (~3 min) — Hedera testnet `GapTooWide` Revert Demo (`TestnetGapRevertDemo.s.sol`)

Source your local `.env.testnet` (`chmod 600`, never copied to VPS):

```bash
set -a && source .env.testnet && set +a

# 0. Fund Testnet Trader (0x8c3b...F218) with 10 test HBAR from Testnet Owner (0.0.11729181) if unfunded
cast send "$TESTNET_TRADER_ADDRESS" \
  --value 10ether \
  --rpc-url https://testnet.hashio.io/api \
  --private-key "$TESTNET_OWNER_PRIVATE_KEY" \
  --legacy

# 1. Deploy MockOracle + MockPool + MockRouter + AssayGuard demo stack on Hedera testnet (296)
OWNER_ADDRESS="$TESTNET_OWNER_ADDRESS" \
OPERATOR_ADDRESS="$TESTNET_TRADER_ADDRESS" \
  forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
    --sig "deployDemoStack()" --root contracts \
    --rpc-url https://testnet.hashio.io/api \
    --private-key "$TESTNET_OWNER_PRIVATE_KEY" \
    --broadcast --legacy

# Export printed addresses from DemoStackDeployed event:
export TESTNET_GUARD=0x<GUARD_FROM_LOG>
export MOCK_HBAR_ORACLE=0x<MOCK_ORACLE_FROM_LOG>

# 2. Execute 1 allowed swap as Trader/Operator (save TradeExecuted HashScan tx URL)
TESTNET_GUARD="$TESTNET_GUARD" \
  forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
    --sig "executeAllowedTrade()" --root contracts \
    --rpc-url https://testnet.hashio.io/api \
    --private-key "$TESTNET_TRADER_PRIVATE_KEY" \
    --broadcast --legacy

# 3. Shift MockOracle +3% as Owner (~295 bps > 150 bps maxGapBps)
TESTNET_GUARD="$TESTNET_GUARD" MOCK_HBAR_ORACLE="$MOCK_HBAR_ORACLE" \
  forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
    --sig "shiftOracleThreePercent()" --root contracts \
    --rpc-url https://testnet.hashio.io/api \
    --private-key "$TESTNET_OWNER_PRIVATE_KEY" \
    --broadcast --legacy

# 4. Trigger on-chain GapTooWide revert as Operator (--skip-simulation records the revert tx on HashScan)
TESTNET_GUARD="$TESTNET_GUARD" \
  forge script script/TestnetGapRevertDemo.s.sol:TestnetGapRevertDemo \
    --sig "triggerGapTooWideRevert()" --root contracts \
    --rpc-url https://testnet.hashio.io/api \
    --private-key "$TESTNET_TRADER_PRIVATE_KEY" \
    --broadcast --legacy --skip-simulation

# Fallback if Hashio rejects gas estimation on a reverting forge script tx:
# DEADLINE=$(( $(date +%s) + 60 ))
# cast send "$TESTNET_GUARD" "execute((bool,uint256,uint256,uint256))" "(true,10000000000,0,$DEADLINE)" \
#   --gas-limit 500000 --rpc-url https://testnet.hashio.io/api --private-key "$TESTNET_TRADER_PRIVATE_KEY" --legacy
```

Save the testnet `GapTooWide` revert tx URL (`https://hashscan.io/testnet/transaction/0x...`).

### Step 3 (~5 min) — Mainnet Trader Funding, `AssayGuard` Deploy, <1h HashScan Verify & Allowed Swap

1. **Fund Mainnet Trader (`0.0.10976821` / `0xf27835b4e50c1e9bfddbb61e56e751eab81180a6`):**
   - The [50 HBAR transfer](https://hashscan.io/mainnet/transaction/0.0.995584-1796486541-565686353) settled. Check the [Trader’s native USDC balance](https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/0.0.10976821/tokens?token.id=0.0.456858) before sending the remaining 1 USDC. Record both credits as seed capital before the demo.
2. **Deploy Mainnet `AssayGuard.sol` (`DeployAssayGuard.s.sol`) from Owner Foundry Keystore (NEVER on server):**

```bash
OWNER_ADDRESS="$MAINNET_OWNER_ADDRESS" \
OPERATOR_ADDRESS="0xf27835b4e50c1e9bfddbb61e56e751eab81180a6" \
ASSOCIATE_TOKENS=true \
  forge script script/DeployAssayGuard.s.sol:DeployAssayGuard \
    --root contracts \
    --rpc-url https://mainnet.hashio.io/api \
    --keystore "$OWNER_KEYSTORE_PATH" \
    --broadcast --legacy

export MAINNET_GUARD=0x<DEPLOYED_MAINNET_GUARD>
```

3. **CRITICAL — Verify `AssayGuard.sol` Source on Sourcify v2 / HashScan Within 1 Hour of Deploy:**

```bash
./node_modules/.bin/tsx scripts/verify-guard-hashscan.ts \
  --address "$MAINNET_GUARD" \
  --network mainnet \
  --creation-tx "$MAINNET_GUARD_DEPLOY_TX"
```

Confirm `"exact_match"` / verified status on `https://hashscan.io/mainnet/contract/$MAINNET_GUARD` (HashScan pulls verified sources automatically from Sourcify v2; use `--check-only` to re-poll or `forge verify-contract "$MAINNET_GUARD" src/AssayGuard.sol:AssayGuard --root contracts --chain-id 295 --verifier sourcify --verifier-url "https://sourcify.dev/server" --compiler-version 0.8.30+commit.73712a01` as CLI fallback).

4. **Fund Mainnet `AssayGuard` Float & Enable Guard on VPS:**
   - Send `~$15–$20` WHBAR (`0.0.1456986`) and `~$15–$20` USDC (`0.0.456858`) from Owner wallet to `$MAINNET_GUARD`.
   - Set `GUARD_ADDRESS=$MAINNET_GUARD` in VPS `.env` (`chmod 600 .env`) and restart container:

```bash
ssh <ASSAY_VPS_HOST> 'cd ~/assay && docker compose up -d'
```

5. **Execute 1 Allowed Mainnet Swap:**
   - Either wait for the autonomous 5-minute loop (when `status === "ok"` and HBAR/USDC triggers a rebalance) OR run the turnkey one-shot CLI inside the running `assay` container (dry-runs via Mirror Node first, executes a bounded swap with `TRADER_PRIVATE_KEY`, and publishes the `decision` record to HCS topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874)):

```bash
# Local offline smoke check (no RPC or keys):
./node_modules/.bin/tsx scripts/execute-guard-swap.ts --dry-run --offline

# Inside assay-prod container (read-only Mirror Node dry-run, then live bounded 25 WHBAR swap):
docker compose exec assay node dist/cli-execute-swap.js --dry-run
docker compose exec assay node dist/cli-execute-swap.js --execute --amount 25
```

Confirm `TradeExecuted` on HashScan (`0.0.10978610`) and the `decision` message on HCS topic [`0.0.10976874`](https://hashscan.io/mainnet/topic/0.0.10976874).

### Step 4 (~3 min) — Outbound x402 Cost + External Counterparty Revenue (Validation Unlock)

1. **Buy 1 Paid Input From an External Partner Team (`cost` entry on HCS):**

```bash
# Dry-run first to inspect spend cap & HCS payload size:
./node_modules/.bin/tsx scripts/buy-external-x402.ts \
  --url "<PARTNER_X402_HTTPS_URL>" \
  --payee "<partner-team-name>" \
  --dry-run

# Execute live with Trader key (hard-capped <= $0.05 USDC):
TRADER_ACCOUNT_ID="0.0.10976821" \
TRADER_PRIVATE_KEY="<TRADER_PRIVATE_KEY>" \
  ./node_modules/.bin/tsx scripts/buy-external-x402.ts \
    --url "<PARTNER_X402_HTTPS_URL>" \
    --payee "<partner-team-name>"
```

2. **Get `>= 1` External Counterparty Payment Into Assay (`rev` with `isExternalPayer: true`):**
   - Post the 5-line quickstart snippet (`scripts/buy-assay-snapshot.ts`) + live URL `https://assay.assayhbar.com/v1/integrity/HBAR` in the ETHGlobal Discord and DM 3–4 teams building x402 / Most Profitable agents.
   - Verify `externalPaymentCount >= 1` on `https://assay.assayhbar.com/v1/ledger` and HashScan topic `0.0.10976874`, and jot down 2–3 quotes of partner feedback for pitch credibility.

### Step 5 (~4 min) — Identity Trifecta (ERC-8004 + Sepolia ENSv2 + HCS-14)

1. **Mint ERC-8004 NFT on Hedera testnet (`296`):**

```bash
ERC8004_PRIVATE_KEY="$TESTNET_OWNER_PRIVATE_KEY" \
  ./node_modules/.bin/tsx scripts/register-erc8004.ts
# Note printed ERC8004_AGENT_ID=<id> and HashScan tx URL
```

2. **Configure Sepolia ENSv2 Root + Fleet Subtree + Scoped EAC (`Owner` Wallet Only):**

```bash
ENS_PARENT="<yourname>.eth" \
ENS_NAME="assay.<yourname>.eth" \
OWNER_ADDRESS="$MAINNET_OWNER_ADDRESS" \
REFEREE_ADDRESS="0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd" \
TRADER_EVM_ADDRESS="0xf27835b4e50c1e9bfddbb61e56e751eab81180a6" \
PUBLIC_BASE_URL="https://assay.assayhbar.com" \
HCS_TOPIC_ID="0.0.10976874" \
ERC8004_AGENT_ID="<ERC8004_AGENT_ID>" \
  ./node_modules/.bin/tsx scripts/ens-setup-commands.ts
```

Sign and submit the generated `@ensdomains/cli` (`ens resolver deploy`, `ens subregistry deploy`, `ens subname create`) and `grantSetterRoles(...)` unsigned Owner calldata via your Owner wallet (NEVER `grantRoles()`, which reverts on ENSv2 `PermissionedResolver`). Then set `ENS_NAME=assay.<yourname>.eth` and `ERC8004_AGENT_ID=<id>` on VPS `.env`, run `docker compose up -d`, and confirm:

```bash
curl -fsS "https://assay.assayhbar.com/v1/ens/resolve?name=assay.<yourname>.eth" | jq '{resolved, signerAddress, hederaAccountEvm, fleet}'
```

Then broadcast 1 live delegated `setText("agent-status")` transaction from your Referee (or Trader) agent key on Sepolia to prove EAC delegation works without Owner keys:

```bash
ENS_AGENT_PRIVATE_KEY="<REFEREE_PRIVATE_KEY>" \
  ./node_modules/.bin/tsx scripts/update-ens-status.ts \
    --name "referee.assay.<yourname>.eth" --resolver "$REFEREE_RESOLVER" --status ok --reason OK --snapshot-id "<LATEST_ID>"
```

3. **Register HCS-14 on HOL Registry Broker (requires `HOL_API_KEY` from `hol.org`):**

```bash
HOL_API_KEY="<YOUR_HOL_API_KEY>" \
  ./node_modules/.bin/tsx scripts/register-hcs14.ts \
    --ens-name "assay.<yourname>.eth" \
    --erc8004-agent-id "<ERC8004_AGENT_ID>" \
    --guard-address "$MAINNET_GUARD"
# Save printed HCS14_UAID=uaid:...
```

### Step 6 (~5 min + Recording) — Final README Links, Verify Gate, 3:00 Demo Video & Submit

1. Replace every `[PENDING SATURDAY — update before Sun 16:00 submit]` entry in `README.md` with the verified live links (Mainnet `AssayGuard` HashScan URL, Mainnet Allowed Swap tx, Testnet `GapTooWide` Revert tx, External x402 tx, Sepolia ENSv2 name, ERC-8004 ID, HCS-14 UAID).
2. Run final verification and push:

```bash
pnpm verify && git push origin main
```

3. Record the **3:00 (180s)** real-speed, own-human-voice screen-capture demo following [`docs/DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) (`1080p`, `>=110%` browser zoom, `>=16pt` terminal, zero keys/IPs visible), upload it, add the final video URL to `README.md`, and submit on ETHGlobal ahead of **Sun Dec 6 16:00 Warsaw**.

---

## Optional Saturday 18:00 Gate (Strictly Conditional)

Only begin the third-partner evaluation (**1-hour max time-box** on **Base Sepolia** using **Bloxchain `ParticleCS`**) if **every single item in Steps 1–6 above is green and verified**:
- Time-box strictly to 60 minutes on Base Sepolia testnet.
- Keep `AssayGuard.sol` on Hedera mainnet completely untouched.
- If Base Sepolia tooling or bridge checks stall after 60 minutes, abort cleanly and ship the core Hedera + ENS submission unchanged.
