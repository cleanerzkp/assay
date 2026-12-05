Assay: Agentic Markets build spec and handoff
2 Dec 2026 · @Kacper
Decision
Build Assay, a price referee for agents on Hedera. It sells a signed, replayable verdict on whether HBAR's oracle price and its tradable price agree, and trades its own float through a guard contract that reverts when they don't. Enter Hedera (both agent tracks, one pick) and ENS; pick the third partner (ParticleCS, Tachi or Uniswap) at Saturday 18:00, and only if the core is green.
• Constraints: solo; hacking Thursday Dec 3 18:00 to Sunday Dec 6 18:00 Warsaw; about 40 build hours; new code only (this plan may sit in the repo); three partner picks at most.
• Pitch: "Chainlink for Agents gives agents Chainlink's price; Assay tells them whether to trust it right now." Assay checks oracles; it doesn't replace them.
• What wins: real mainnet trades, one allowed and one reverted swap in the video, an outside payer, and snapshots any judge can replay from public data. Most entrants simulate.
• Not this weekend: hosting other people's agents, Rust, a bonded verifier, Tachi, HIP-1215.
The long-term company is a clearinghouse for agent trades; this weekend ships its first slice (see Roadmap).
Tier list
The three S-tier pieces are one build, the A tier lists add-ons in priority order, and everything from B down waits until after Sunday.
Tier
Idea
Why
S
Price-integrity feed (from #2)
Revenue engine; Hedera asked for paid x402 services in its ETHOnline brief
S
Two-source guard contract (from #6)
Smartest DeFi core; reverts when the oracle and the pool TWAP disagree
S
HCS ledger and decision log (#10)
Bonus lines in both Hedera tracks for fractions of a cent
A
ENS records and live page (#11)
Required for the ENS pick; a mainnet ENSv1 subname, nothing hard-coded
A
Snapshots signed by the ENS-resolved key (#7)
Makes ENS load-bearing; 2–4 hours including the live-page check
A
Plain one-pair allowlist (from #9)
Does the mandate job for one pair; a Merkle tree only if time is left
B
HIP-1215 dead-man switch
Live on Hedera, but 6–10 hours plus an unwind policy
B
Tachi guard port
8–12 hours on a new chain and SDK; not a redeploy
B
Agent credit desk
Most original, but needs other teams to borrow; save for the next event
B
Liquidity API (#1)
Amplifi's lane, and Hedera DEX volume is thin
B
Permission map (#5)
Real gap, but no sponsor here rewards it
B
Verified naming service
Clever ENS play; extra scope
B
Guard as a Hiero hook (HIP-1195)
Not confirmed on the public network
B
Red-team as a service
Needs other teams' endpoints; extra scope
C
Audit service (#3)
No sponsor fit; liability
C
Agent-ready Deep (#8)
Prior code from an employer project
C
Evolutionary subname fleet
Post-weekend stretch
C
Rust rewrite or Rust signer
No judge value in four days
D
Constrained agent wallet (#4)
Crowded: Alchemy, Biconomy and thirdweb ship session keys, and Hedera Agent Accounts are coming
D
revm pre-flight firewall
Vanilla revm has no Hedera token system contract, so HTS swap simulations are wrong
D
gRPC tick engine
Mirror gRPC streams only HCS messages; contract logs arrive seconds late
Product
Assay sells one thing: a signed verdict on whether a price is safe to act on right now, with the evidence to check it yourself.
Prize line
What Assay shows
Hedera, Most Profitable
Outside agents pay per snapshot over x402; Assay pays for one outside input; the books are on HCS and HashScan
Hedera, Smartest DeFi
The agent decides on live data, trades HBAR/USDC on SaucerSwap through the guard, and logs each decision to HCS
ENS
assay.<name>.eth resolves on Sepolia ENSv2 to the endpoint, pay address, signer, ERC-8004 entry and HCS topic; the live page starts from the name
Third pick (only if built)
ParticleCS, the lean: the referee's verdict as the on-chain approval in a governed account; or Tachi's guarded DeFi, or Uniswap's ETH reference
Pricing: $0.01 per fresh snapshot in USDC 0.0.456858 or HBAR, a premium over raw data because it sells a judgment with evidence. The price doubles at warn, and the agent cuts spending as its runway shrinks, which is Hedera's "adaptive agent" idea. The free preview is 5 minutes old and marked historical.
Prior art: Chainlink for Agents sells Chainlink prices and guardrails to agents on Base, Ethereum, Polygon and Arbitrum. Paid divergence feeds exist on Base, dual-oracle guards on Solana, and Chronicle's Aggor aggregates oracles on-chain. Compound's UniswapAnchoredView has rejected reported prices outside a 15–20% band around a Uniswap TWAP since 2020, so the math itself isn't new; Revert Lend checks Chainlink against the pool TWAP in basis points, the closest match to the guard. None we found is on Hedera or sells an independent verdict that anyone can replay.
Architecture
The guard re-reads Chainlink and the pool at execution, so even a compromised server can trade only inside the caps and only when those two agree. Supra's push feed is the optional third vote. Your owner wallet holds withdraw, the backstop.
Stack
One $12 server runs everything; you deploy one contract, and everything else is an existing contract or service.
Layer
Pick
Notes
Server
AWS Lightsail Linux, 2 vCPU, 2 GB, Frankfurt, static IP
$12 a month; Hetzner CPX12 also works, though its cheapest CX and CAX plans can't be ordered
Edge
Caddy for HTTPS, one Cloudflare DNS record in DNS-only mode
No Workers or Pages
App
Node 24 LTS, TypeScript, Hono 4.13
API, loop, signer, page and MCP in one process
Payments
x402 2.33.0: core, hono, paywall, hedera, fetch, all on the same version
Blocky402 mainnet with no API key; Launa as fallback after a free signup
Hedera writes
@hiero-ledger/sdk 2.90.1
Pinned to the version @x402/hedera uses; HCS, token associations, guard calls
Hedera reads
Mirror node REST
Calls at any block, dry runs, opcode traces; 50 requests/s per IP; QuoterV2 is throttled here
Encoding and ENS
viem 2.58
EIP-712, ABI, ENS reads
Model
ai 7 with @ai-sdk/anthropic, zod
One structured decision per cycle
State
SQLite via better-sqlite3 13.2
Snapshots, used payment IDs, HCS outbox
Contracts
Foundry, OpenZeppelin, hedera-forking
Compiled for prague
Operations
Docker Compose, /health, healthchecks.io alerting a Telegram bot, Lightsail daily snapshots
Up through Dec 10
Saturday add-ons
@hashgraph/hedera-agent-kit 4.2.0 with @hashgraph/hedera-agent-kit-ai-sdk 2.1.0; MCP SDK 1.32
Plugin first, then MCP
Not used: Rust, subgraphs, a self-hosted RPC, S3, sign-in, a separate frontend. Costs: $12 a month for the server, about $3–5 of Hedera fees for the weekend (guard deploy about $1.20–1.50, swaps $0.03–0.08 each, HCS about $0.05 a day, $0.05 per token association), your trading float, and faucet funds for ENS on Sepolia and ERC-8004 on Hedera testnet.
What goes on-chain
Only accounts, one contract, ledger messages, payments and identity records touch a chain; everything else stays on the server.
Chain
What
When
Cost
Hedera mainnet
Agent account and its USDC association
Thursday
Cents
Hedera mainnet
HCS topic, then rev, cost, decision and beat messages
From Thursday
$0.01 for the topic; about $0.0008–0.0014 a message
Hedera mainnet
x402 payments in, and the one bought input out
From Thursday night
Network fee paid by the facilitator
Hedera mainnet
Guard.sol, its WHBAR and USDC associations, and its swaps
Friday
$1.00 plus gas to deploy; $0.05 per association
Hedera mainnet
HCS-14 agent ID through HOL
Saturday
Cents
Hedera testnet
Guard.sol on MockOracle, and the GapTooWide revert
Friday
Free
Hedera testnet
ERC-8004 identity NFT pointing to the registration file
Saturday
Free
Sepolia
ENSv2 resolver with records, subregistry, subname, the agent's agent-status role, and its status updates
Saturday
Free
Off-chain: signed snapshots, SQLite, Pyth reads, model calls and the live page. No token, no oracle contract, no subgraph.
Integrity feed
Each snapshot compares two on-chain HBAR prices, plus an optional third, signs the gaps with EIP-712, and carries the evidence to recompute them from public data.
Sources
• Chainlink on Hedera: HBAR/USD 0xAF685FB45C12b92b5054ccb9313e135525F9b5d5 and USDC/USD 0x2b358642c7C37b6e400911e4FE41770424a7349F, 8 decimals each; HBAR/USD updates on 0.5% moves or every 24 hours, USDC/USD on 0.3% moves or at least daily. Read both through their proxies and store full round IDs: per the Day 0 read, the proxy owner, a 4-of-9 multisig, can swap the price source (it did for USDC/USD on Jul 23, 2026), and USDC/USD can't report above $1.05. Testnet: HBAR/USD 0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a, USDC/USD 0xb632a7e7e02d76c0Ce99d9C62c7a2d1B5F92B6B5.
• SaucerSwap V2 pool 0.0.3964804 (token0 USDC and token1 WHBAR despite the name; 0.15% fee), read as a 30-minute TWAP with observe([1800, 0]). Spot from slot0 labels TWAP_LAG and sets the agent's expected output; the oracle floor still bounds every trade. The pool keeps about 20 hours of history; on the Day 0 read its TWAP was within 13 bps of Chainlink's $0.050817.
• Third source, optional: Supra's push feed for HBAR/USDT on Hedera, converted with Chainlink USDT/USD 0x8F4978D9e5eA44bF915611b73f45003c61f1BC79. It's on-chain, so it replays like the other two; look up its feed address and pair ID on Day 0, and convert its millisecond timestamps. Pyth's public Hermes now returns 401, so Pyth stays off unless you get a key; without a third source the snapshot runs on two and says so.
Math
\text{gap}(a,b) = \frac{|a-b|}{(a+b)/2} \times 10^{4}\ \text{bps}
p_{\text{oracle}} = \frac{\text{HBAR/USD}}{\text{USDC/USD}} \qquad \bar{t} = \left\lfloor \frac{\text{tickCum}_{\text{now}} - \text{tickCum}_{\text{now}-1800}}{1800} \right\rfloor \qquad p_{\text{pool}} = \frac{1}{1.0001^{\bar{t}} \times 10^{6-8}}
• Like with like: the pool prices HBAR in USDC and Chainlink in USD, so divide by USDC/USD first. Assuming USDC = $1.00 when it trades at $0.98 would show a false 202 bps gap.
• Ticks: round the mean tick toward negative infinity, as Uniswap's OracleLibrary does. Token0 is USDC, so USD per HBAR = 100 ÷ 1.0001^tick; a tick near 75,490 means about $0.0527.
• Bands: warn at 100 bps, halt at 250 bps; the guard reverts above 150 and the agent trades only below 100. Chainlink can lag about 50 bps by design; the pool's fee applies to swaps, not to the gap.
• TWAP lag: HBAR at $0.050 for 25 minutes, then $0.051 for 5, gives a TWAP of $0.050165, 165 bps from a correct oracle. Label it TWAP_LAG and hold anyway.
Status and reason codes
Code
Status
When
OK
ok
All gaps under 100 bps, all sources fresh
GAP_WARN
warn
Worst gap 100 to 250 bps
TWAP_LAG
warn
Oracle and pool spot agree; the TWAP hasn't caught up
THIRD_STALE
warn
The optional third source is missing or older than 5 minutes
GAP_HALT
halt
Worst gap 250 bps or more
STALE_ORACLE
halt
Either Chainlink feed older than 25 hours (each has its own limit), or a zero price
BOUND_HIT
halt
A Chainlink answer at its aggregator's minimum or maximum, such as USDC/USD at $1.05
TWAP_UNAVAILABLE
halt
observe reverts because the pool keeps too little history
Snapshot (v2)
{
  "v": 2,
  "id": "<monotonic id>",
  "asset": "HBAR",
  "ts": "<unix seconds>",
  "status": "ok",
  "reason": "OK",
  "policy": "assay-policy-v1",
  "oracle": {
    "hbarUsd": { "roundId": "<id>", "answer": "<int, 8 dec>", "updatedAt": "<unix>" },
    "usdcUsd": { "roundId": "<id>", "answer": "<int, 8 dec>", "updatedAt": "<unix>" },
    "priceUsdc": "<decimal>"
  },
  "pool": { "id": "0.0.3964804", "block": "<number>", "windowSec": 1800, "meanTick": 0, "twap": "<decimal>", "spot": "<decimal>" },
  "third": { "source": "supra:HBAR/USDT", "pairId": "<id>", "price": "<decimal>", "time": "<unix>" },
  "gapBps": { "oraclePool": 0, "oracleThird": 0, "poolThird": 0 },
  "sig": "<EIP-712 signature>"
}
• Signing: EIP-712 typed data with domain name: "Assay", version: "1", chainId: 295 and a fixed salt. No verifyingContract: snapshots start before the guard exists.
• Replay: anyone can call getRoundData and observe through the mirror node's /api/v1/contracts/call with block set to the snapshot's block, and recompute every gap.
• Freshness: buyers reject a paid snapshot older than 120 s. The preview is 5 minutes old and marked historical, with a valid signature.
Endpoints
Route
Price
Returns
GET /v1/integrity/HBAR
$0.01 in USDC or HBAR; $0.02 at warn
Fresh signed snapshot
GET /v1/preview/HBAR
Free
The same, 5 minutes old, marked historical
GET /v1/ledger
Free
Revenue, costs and decisions with HCS and HashScan links
GET /.well-known/agent-card.json
Free
A2A agent card
GET /health
Free
Liveness for the uptime monitor
POST /mcp
Free, Saturday only if time
Preview and verify tools
Amounts are in USDC's smallest unit (6 decimals) or tinybars. payTo is the agent's 0.0.x account ID, never an alias, because the reference facilitator rejects aliases by default.
Guard contract
The guard holds the trading float in WHBAR and USDC, swaps only on pool 0.0.3964804, and re-reads Chainlink and the pool at execution, so the agent can't trade through a disagreement.
// Immutable, set in the constructor: owner, operator, router, pool, WHBAR, USDC,
// fee (1500 = 0.15%), Chainlink HBAR/USD and USDC/USD feeds, TWAP window (1800 s).
struct Trade {
    bool sellHbar;        // true: WHBAR -> USDC; false: USDC -> WHBAR
    uint256 amountIn;     // raw units of the input token
    uint256 minOutQuote;  // the agent's floor: spot-based expected output minus 30 bps
    uint256 deadline;     // unix seconds, at most 120 s ahead
}

interface IAssayGuard {
    function execute(Trade calldata t) external returns (uint256 amountOut); // operator only
    function pause() external;    // operator or owner
    function unpause() external;  // owner only
    function setLimits(uint256 maxTradeUsd, uint256 maxDailyUsd, uint16 maxGapBps, uint16 floorBps) external; // owner only
    function withdraw(address token, uint256 amount, address to) external; // owner only

    event TradeExecuted(bool sellHbar, uint256 amountIn, uint256 amountOut, uint256 oraclePrice, uint256 twapPrice, uint16 gapBps);

    error NotOperator();
    error IsPaused();
    error Expired();
    error StaleOracle();
    error SizeLimit();
    error DailyLimit();
    error TwapUnavailable();
    error GapTooWide(uint16 gapBps);
}
Checks, in order
1.  The caller is the operator, the guard isn't paused, and deadline is in the future and at most 120 s ahead.
2.  The pair is fixed: the guard builds the path itself as abi.encodePacked(tokenIn, fee, tokenOut) from its immutables; the agent only picks the direction.
3.  Each Chainlink feed answered within its own limit of 25 hours (USDC/USD only updates about daily), with prices above zero and off the aggregator's bounds (USDC/USD caps at $1.05); the oracle price in USDC is HBAR/USD ÷ USDC/USD.
4.  The trade's value at the oracle price is at most maxTradeUsd, and the rolling 24-hour total at most maxDailyUsd.
5.  The oracle and the 30-minute TWAP differ by at most maxGapBps (150); a reverting observe raises TwapUnavailable.
6.  The minimum output is the larger of minOutQuote and the oracle floor below, with floorBps at 130 to cover the 100 bps band, the 15 bps fee and small price impact.
7.  Swap through exactInput on router 0.0.3949434 with that minimum, then emit TradeExecuted; nonReentrant, checks before effects before the external call.
\text{sell: } \text{minOut}_{\text{USDC}} = \left\lfloor \frac{a_{\text{WHBAR}} \times p \times (10^{4} - f)}{10^{14}} \right\rfloor \qquad \text{buy: } \text{minOut}_{\text{WHBAR}} = \left\lfloor \frac{a_{\text{USDC}} \times 10^{6} \times (10^{4} - f)}{p} \right\rfloor
Here p is the oracle price in USDC per HBAR with 8 decimals, amounts are raw units, and f is floorBps. At p = 0.05274889, selling 1,000 WHBAR with f = 130 bps must return at least 52.063154 USDC.
Keys: the owner is your wallet (setLimits, unpause, withdraw) and never touches the server; the operator is the agent key (execute, pause). A stolen agent key can trade only inside the caps, so keep maxDailyUsd small. The model never calls pause(); it can only make the agent hold.
Hedera gotchas
• Associate the guard with WHBAR 0.0.1456986 (8 decimals) and USDC 0.0.456858 (6 decimals) through the token system contract 0x167, and approve the router for each input token.
• The router docs list exactInput and exactOutput; the contract also has exactInputSingle. Use exactInput with the packed path. QuoterV2 0.0.3949424 is throttled on the public mirror node and refused by Hashio, so derive the expected output from the pool's slot0 price minus the 0.15% fee.
• Hold WHBAR, never native HBAR, so no swap needs multicall with refundETH.
• Compile for prague: Hedera runs Pectra since Release 77, and solc 0.8.31+ defaults to Osaka. EIP-7702 isn't enabled on Hedera.
• Dry-run every call with /api/v1/contracts/call, and debug reverts with /api/v1/contracts/results/{id}/opcodes. Foundry needs hedera-forking for token system calls.
• Unused gas is refunded in full (HIP-1249); the cap is 15M gas per transaction, and creating a contract costs $1.00 plus gas.
Demo the revert on testnet with a MockOracle set 3% away from the pool (GapTooWide), and the allowed trade on mainnet with a small float. On mainnet, a size or deadline revert is the safe demo.
Verification
The guard ships tested with properties checked, not "formally verified": about 4 hours, all before the Saturday deploy.
1.  Foundry fuzz and invariant tests on the guard (1.5–2 hours), plus a table of deliberately broken one-line variants that each test must catch.
2.  Property tests for the off-chain math with fast-check (1 hour): the gap, tick to price, and both minimum-output formulas.
3.  VERIFICATION.md (0.5 hours): the properties, their assumptions, and what isn't covered.
4.  Halmos, optional (about 2 hours): 5–6 single-call properties, only if the guard is green by Friday 21:00; drop it if there's no first result in 45 minutes. It needs mock tokens, oracle, pool and router, because hedera-forking doesn't run under Halmos.
Core properties
• No execute succeeds when either feed is stale, at a bound, or zero.
• No execute succeeds when the oracle–TWAP gap exceeds maxGapBps.
• The output is never below the larger of minOutQuote and the oracle floor.
• The rolling 24-hour total never exceeds maxDailyUsd; a per-UTC-day counter would let twice the cap through across midnight.
• Only the owner can unpause, setLimits or withdraw; only the operator or owner can pause.
• The gap is symmetric because it divides by the mid price; with the reference price as the denominator it wouldn't be.
• The worked example holds: 1,000 WHBAR at p = 0.05274889 with f = 130 bps returns at least 52.063154 USDC.
After the hackathon: Certora, Kontrol or hevm for the guard, and TLA+ for the HCS outbox.
Agent loop
Every 5 minutes the agent builds a snapshot, asks the model for one structured decision, clamps it in code, quotes and dry-runs it, then calls the guard. The model never gets a swap tool.
1.  Snapshot: read both Chainlink feeds, the pool TWAP and spot, and the optional third source; compute gaps, status and reason.
2.  Decide: one model call returns {action: hold | rebalance | reduce, sellHbar, amountUsd, reason}, validated with zod. Bought inputs go in as quoted data, never as instructions.
3.  Clamp: trade only at status ok, inside a 20–80% HBAR band and under the size caps; anything else becomes hold.
4.  Expected output: from the pool's slot0 price minus the 0.15% fee, because QuoterV2 is throttled on free infrastructure; minOutQuote is that minus 30 bps. The agent's trades are small enough that price impact is negligible.
5.  Dry run: simulate the guard call with /api/v1/contracts/call; send it with @hiero-ledger/sdk only if that succeeds.
6.  Log: write a decision to HCS when it trades or the status changes; otherwise only the hourly heartbeat.
What makes it smart
• It reacts to live data: two or three sources, the gap trend, oracle age and TWAP lag.
• Defense in depth: the model proposes, code clamps, the guard enforces, and the owner can withdraw.
• It adapts: the price doubles at warn; under 7 days of runway it stops trading and keeps selling; under 2 days it stops the loop and alerts you.
• It buys one outside input over x402 once, to qualify, not every cycle.
Demo scenes
1.  0:00–0:20, the problem: 2026's oracle failures (Aave's CAPO misfire, YieldBlox, Bonzo) and the one-line pitch.
2.  0:20–0:55, revenue: a stranger's agent pays $0.01; the sale shows on HashScan and HCS.
3.  0:55–1:35, the trade: the agent decides and trades on mainnet through the guard; HashScan shows the swap.
4.  1:35–2:05, the refusal: on testnet the mock oracle moves 3%, and the guard reverts with GapTooWide.
5.  2:05–2:40, the proof: from the ENS name, the live page verifies and replays the snapshot; ChatGPT's desktop browser calls check_trade on the page.
6.  2:40–3:00, the close: the books, then "Today Assay clears its own trades. Tomorrow it clears every agent's, and that's what lets strangers hand agents their money."
Record each scene as it happens, in your own voice, and keep a backup take of each in case a live step fails on Sunday.
HCS ledger
One HCS topic is the public ledger of sales, costs, trade decisions and heartbeats; its submit key is the agent key, so only the agent writes.
Type
When
Key fields
rev
Each paid snapshot
Payer, amount, asset, payment transaction, snapshot digest
cost
Each bought input or paid action
Payee, amount, transaction
decision
Each trade or status change
Snapshot id, action, reason, guard transaction or revert
beat
Hourly
Balances, runway, current price
• Messages stay under 1,024 bytes. At $0.0008 for up to 100 bytes plus $0.00000068 per extra byte, a 1 KB message costs about $0.0014.
• About 40 to 50 messages a day plus one per sale costs roughly $0.05 a day, which a handful of sales covers.
• Write from a SQLite outbox after delivery, so a restart never loses or doubles an entry. Each sale's rev carries the snapshot digest, so a buyer can find it with the mirror node.
ENS identity
Assay's name lives on ENSv2 on Sepolia, where ENSv2 is live and the prize accepts it; mainnet still resolves through ENSv1 until the cutover, so a mainnet copy of the records is optional.
Create assay.<yourname>.eth on Sepolia with ENS's agent CLI: deploy your OwnedResolver (a PermissionedResolver) with the records in one transaction, deploy and set a subregistry, then create the subname. The CLI outputs unsigned calldata, so your owner wallet signs and no key touches the server.
Record
Value
addr (coin type 60)
The snapshot signer's EVM address
addr (Hedera, ENSIP-11 coin type 0x80000127)
The agent account's EVM address
agent-context
One line on what Assay sells and its price
agent-endpoint[web]
https://<your domain>/v1/integrity/HBAR
agent-endpoint[mcp]
The MCP URL, only if built on Saturday
agent-registration[<registry>][<agentId>]
ENSIP-25 link to the ERC-8004 entry: the Hedera testnet registry as an ERC-7930 address for chain 296
payment-preference
ENSIP-31 data record: USDC 0.0.456858 on Hedera mainnet
hcs-topic
The ledger topic, 0.0.<id> (custom text record)
agent-status
The live status, written by the agent itself (custom text record)
• Fleet: two subnames under the name: referee. signs verdicts and serves the endpoint; trader. holds the agent account and the guard's operator key. That's the subtree of agents the ENS brief asks for.
• Enhanced Access Control: grant each agent key a resolver role limited to its own agent-status, so each agent updates its own name when its status changes. The ENS brief asks for exactly this kind of delegation; check the PermissionedResolver role bits on Day 0.
• ERC-8004: register on the official Hedera testnet Identity Registry 0x8004A818BFB912233c491871b3d84c89A494BD9e; there's no Hedera mainnet deployment. Its tokenURI points to a registration file listing the services (web, MCP, A2A card, ENS name) and supportedTrust: ["reputation"]. The Validation Registry is still being revised.
• HCS-14: register through HOL's Registry Broker; that's the directory Most Profitable gives extra points for.
• Agent card: serve an A2A card at /.well-known/agent-card.json. Skip UCP, which is built for shopping checkouts.
Live page, from the name alone
1.  Resolve the records with viem.
2.  Fetch the latest preview snapshot and check the EIP-712 signer equals the name's address.
3.  Replay the Chainlink and pool reads at the snapshot's block through the mirror node, and recompute the gaps.
4.  Show the books from /v1/ledger: revenue, costs, net and runway, with HCS and HashScan links.
5.  Offer test-a-trade on preview data, and link the agent card.
Read with viem (getEnsText, and getEnsAddress with coinType); write with ENS's agent CLI, or with viem against your PermissionedResolver on Sepolia.
MCP and WebMCP
Both expose the same three read-only tools; none moves money, so none needs auth this weekend.
Tool
Input
Returns
get_integrity
asset: "HBAR"
The latest preview verdict, 5 minutes old, and the x402 URL for a fresh one
check_trade
sellHbar, amountHbar
Status, gap, expected output and whether the guard would pass, on preview data
verify_snapshot
A snapshot
The signature checked against the ENS name, and the gaps recomputed from the mirror node at the snapshot's block
• MCP: POST /mcp using the SDK's own WebStandardStreamableHTTPServerTransport inside Hono, stateless: a new server per request, JSON responses. Stay on @modelcontextprotocol/sdk 1.32.2: @x402/mcp needs v1, and mixing in the v2 packages breaks the paid path. v1 speaks protocol 2025-11-25, not the current 2026-07-28, so test Claude, Cursor and Codex once each, with MCP Inspector 2.17 first.
• Paid tools later: a fresh-snapshot tool through @x402/mcp at a flat $0.01, once the HTTP route has earned real money. Chat clients can't pay on their own, so its demo needs a small Node payer script.
• WebMCP: the live page registers the same tools with document.modelContext.registerTool() (the entry point moved there from navigator.modelContext), behind a feature check, with readOnlyHint annotations. ChatGPT's desktop browser calls WebMCP tools out of the box; Chrome 149+ needs the testing flag locally or an origin-trial token on your domain. Treat it as a video bonus: judges probably won't have it enabled.
• Demo moment: open the live page in ChatGPT's desktop browser and ask whether HBAR is safe to trade right now; it calls check_trade on the page.
• Prior art: among the 10 WebMCP Challenge winners, Mandate gives agents time-boxed access that can stage changes but not commit them, the guard's idea applied to CRM records.
Stretch goals
Start these only after the core works end to end, from Saturday 18:00, in this order; each has a time box.
1.  Agent Kit policy plugin (3–4 hours): an AbstractPolicy subclass that blocks SaucerSwap swap tools unless Assay returns ok, paying per check over x402, plus a query-only assay_check tool built on BaseTool. The kit is @hashgraph/hedera-agent-kit ^4, with the AI-SDK toolkit at ^2.1.0, and an empty plugin list means zero tools.
2.  MCP and WebMCP (2–3 hours): free preview and verify tools at POST /mcp and on the live page (see MCP and WebMCP); paid tools come later through @x402/mcp.
3.  Third partner pick, decided Saturday 18:00:
    • ParticleCS, the lean (5–8 hours): a Bloxchain governed account on Base Sepolia. The trader holds a requester role, the referee holds an approver role and signs only when the verdict is ok, and a broadcaster service submits; the allowlist holds only the router. The rejected demo is a request during a wide gap that never gets an approval, or a call to a target off the allowlist. Pin @bloxchain/contracts 2.0.0 and @bloxchain/sdk 2.0.2 (both released Dec 2), add a root-level FEEDBACK.md and the Bloxchain feedback form, and note the form in the write-up. Bloxchain isn't on Hedera, and an account deploy uses about 16M gas, over Hedera's 15M cap.
    • Tachi (4–6 hours): the guard ported to Bitcoin Signet with a mock oracle, one allowed and one rejected action, contract and transaction links on signet.tachibtcscan.com, and the security note Tachi requires.
    • Uniswap WETH reference (3–5 hours): compare Chainlink ETH/USD on Hedera (0xd2D2CB0AEb29472C3008E291355757AD6225019e), SaucerSwap's LayerZero-bridged WETH pools (never the old Hashport WETH[hts], which still shows a stale $98.62) and Uniswap's ETH/USDC market. It needs FEEDBACK.md, the feedback form and README pointers to the exact lines; Uniswap has no real HBAR market, so it can't price HBAR.
Backlog: the HIP-1215 dead-man switch (6–10 hours), a Rust assay-verify replay CLI (3–5 hours, only if Saturday is green and you write Rust fluently), a Merkle mandate, depth metrics, paid MCP tools, the bonded verifier and Rust block-stream proofs. The third partner pick follows 1-hour tests of a Bloxchain account and a Tachi deploy before Saturday.
Schedule
All times are Warsaw time. Hacking starts Thursday Dec 3 at 18:00 and submissions close Sunday Dec 6 at 18:00: a 72-hour build, so submit by 16:00. Applications close Wednesday Dec 2 at 18:00. Keep the agent running through live judging on Monday and, ideally, until the closing ceremony.
When (Warsaw)
ETHGlobal event
Use it for
Wed Dec 2, 18:00
Deadline to apply
Apply and stake if that isn't done yet
Thu Dec 3, 16:00–17:30
Brainstorming and team formation
Optional; meet teams that will need a paid input
Thu Dec 3, 18:00
Opening ceremony; hacking begins
First commit after this
Thu Dec 3, 19:30–21:00
Second brainstorming session
Pitch the concept; collect handles from Most Profitable teams
Fri Dec 4, 19:00–21:00
Project feedback session
Show the guarded trade; ask for paying users
Sun Dec 6, 18:00
Submissions due
Submit by 16:00
Sun Dec 6, 21:00
Judging round 1, async
Agent keeps running; the ledger keeps growing
Mon Dec 7, 18:00
Judging round 2, live
Finalists present; demo starts from the ENS name
Thu Dec 10, 18:00–20:00
Closing ceremony
Keep everything up until here
Before Thursday 18:00: reading only, no project code
[x] Apply and stake (done: the project page is open)
[x] Day 0 reads on mainnet: pool TWAP and spot, both Chainlink feeds, Blocky402 /supported (QuoterV2 throttled, so it's out)
[ ] Tonight: run the idea duel on this spec with Claude Code and Codex (see Agent prompts); adopt only ideas both score 700 or more
[ ] Look up Supra's push feed address and HBAR/USDT pair ID on Hedera
[ ] Fund wallets: HBAR on mainnet and testnet, testnet USDC from Circle's faucet, Sepolia ETH for ENS (testnet HBAR covers ERC-8004)
[ ] Create the Lightsail instance (Frankfurt, static IP) and the Cloudflare DNS record
[ ] Sign up for Launa and save the mainnet facilitator URL
[ ] Register a WebMCP origin-trial token for your domain
[ ] Third-pick tests, 1 hour each and no project code: a Bloxchain account on Base Sepolia through bloxchain.app, and Tachi's sample contract on Signet
[x] Load Hedera's agent skills (`hedera-dev/hedera-skills` + `docs.hedera.com/skill.md`), Hedera Docs MCP (`docs.hedera.com/mcp`), ENS CLI (`@ensdomains/cli`) + 12 `ens-*` skills + 22-tool `ens` MCP, and Context7 MCP into local coding agents
[ ] Draft the Discord post; the client snippet comes after kickoff
Thursday 18:00 to 02:00: revenue on
[ ] 18:00 first commit: README skeleton, AGENTS.md, docs/ai-log.md, this plan in docs/planning/
[ ] Re-run the Day 0 reads (TWAP history on 0.0.3964804, both feed ages); Wednesday's were a snapshot
[ ] Agent account (ECDSA key, EVM address from the public key), HCS topic with a submit key, WHBAR and USDC associations
[ ] 19:30 session: pitch the idea and collect handles from 3–4 teams building for Most Profitable
[ ] Snapshot engine v0: three sources, cross-rate, gaps, reason codes, EIP-712
[ ] Paid route live on Blocky402 mainnet; each sale writes a rev message
[ ] DM those teams the snippet the minute the route is live, then post it in Discord
Done by 02:00 when the paid route is live on mainnet and advertised.
Friday: guarded trade (feedback session 19:00)
[ ] Guard with Foundry fuzz and invariant tests (and the broken-variant table), fast-check math tests, VERIFICATION.md
[ ] Testnet deploy with MockOracle; record the GapTooWide revert
[ ] Agent loop v1: decide, clamp, expected output, dry run, execute, log; buy one outside input
[ ] Adversarial audit with both agents (see Agent prompts); fix every Critical and High before funding the mainnet guard
[ ] Mainnet guard with a small float, after Thursday's re-run of the Day 0 reads; verify its source on HashScan within the hour
[ ] Halmos on 5–6 properties, only if the guard is green by 21:00
[ ] 19:00 feedback session: show the revert and ask for paying users
Done by 18:00 when one allowed and one rejected testnet trade are on HashScan and HCS, and a stranger has paid or you're still actively asking.
Saturday: identity and the live page, then add-ons
[ ] One agent-decided mainnet trade on HashScan by 14:00
[ ] ENSv2 subname on Sepolia with records and the agent's role, ERC-8004 on Hedera testnet, ENSIP-25 link, HCS-14 through HOL
[ ] Live page: books header, replay from the name, test-a-trade on preview data
[ ] From 18:00, only if all of the above is green: Agent Kit plugin, then MCP and WebMCP, then the third partner pick
Done by 18:00 when the live page verifies a snapshot starting from the ENS name.
Sunday: submit by 16:00 (hard cutoff 18:00)
[ ] Feature freeze at 10:00
[ ] README: setup, architecture, economic model, decision logic, AI usage, the agent key's blast radius, prior art
[ ] Video of 2–4 minutes, at least 720p, your own voice, real-speed screen capture: no AI voiceover, phone recording or sped-up footage
[ ] Submission form with HashScan, HCS topic, ENS name and live page links; the Uniswap form too if built
[ ] Submit by 16:00 and leave everything running
After submission
[ ] Keep the agent, the paid route and the live page up through async judging (Sunday 21:00) and live judging (Monday 18:00)
[ ] If you're a finalist, rehearse the demo from the ENS name on Monday afternoon
[ ] Leave everything running until the closing ceremony on Thursday Dec 10 at 18:00
Submission checklist
Pick Hedera and ENS, plus the third partner only if it shipped; Hedera's two tracks share one pick.
Hedera
[ ] The agent's own account earns and spends, with at least one payment from someone other than you
[ ] A revenue and cost ledger for the demo period, on HCS with HashScan links
[ ] One agent-decided DeFi action on mainnet (testnet also qualifies)
[ ] README covering setup, architecture, the economic model and how the agent decides
[ ] Extra points shown: mainnet revenue, the HCS ledger, an x402-paid input, guardrails, ERC-8004 and HCS-14 identity
ENS
[ ] The name resolves on Sepolia through ENSv2, and its records drive the live page with no hard-coded values
[ ] A live demo link in the submission; a video alone fails
Third pick (only if built)
[ ] ParticleCS: a governed account on Base Sepolia with explorer links to one allowed and one rejected action, a root-level FEEDBACK.md, the Bloxchain feedback form, and the form noted in the write-up
[ ] Tachi: contract addresses on Signet with transaction links, a README section on what runs autonomously and what's mocked, and a security note
[ ] Uniswap: FEEDBACK.md, the feedback form with its link, and README pointers to the lines that touch Uniswap
ETHGlobal
[ ] Steady commit history from 18:00 Thursday; one giant commit can disqualify
[ ] AI use documented in docs/ai-log.md
[ ] Video of 2–4 minutes, at least 720p, with no AI voiceover, phone recording or sped-up footage
Risks and fallbacks
The biggest risk is demand: without an outside payer there's no Most Profitable entry, so distribution starts Thursday at 19:30.
Risk
Likelihood
Fallback
No outside payer by Friday 18:00
Medium
DM the teams again; ship the Agent Kit plugin first on Saturday
observe([1800, 0]) fails on 0.0.3964804
Low: the Day 0 read worked, with about 20 hours of history
Report TWAP_UNAVAILABLE and hold; demo the guard on testnet only
Blocky402 mainnet down
Low
Launa's mainnet facilitator (free signup; set it up today); x402.org or Launa for testnet
Mirror node throttled at 50 requests/s per IP
Medium
Cache reads for 10 s; spot-based output instead of QuoterV2; a commercial mirror node (Validation Cloud, Arkhia)
No third source (Pyth refuses, Supra not found)
Medium
Run on Chainlink and the pool; the snapshot says it used two sources
A Chainlink feed hits its bound or gets a new price source
Low
BOUND_HIT halts; read through the proxy and store full round IDs
Time runs out
High
Cut in this order: the third partner pick, WebMCP, MCP, Agent Kit plugin, HCS-14, the mainnet float
Agent key leaks
Low
Operator-only role, small caps, owner withdraws, key only on the server
The model returns nonsense
Medium
zod schema, code clamps, guard checks; default to hold
Mixed SDK or x402 versions crash at runtime
Medium
Keep every @x402 package on 2.33.0 and pin @hiero-ledger/sdk to 2.90.1
Coding-agent handoff
Paste this as AGENTS.md in the repo after kickoff; it's the brief for your coding agent, and this plan goes in docs/planning/ as disclosure.
# AGENTS.md: Assay

## Mission
Submit by Sunday Dec 6 16:00 Warsaw (cutoff 18:00): a Hedera agent that sells a signed price-integrity snapshot over x402 and trades HBAR/USDC on SaucerSwap through a guard contract that reverts when its sources disagree.

## Stack (pin these)
- Node 24 LTS, TypeScript, Hono 4.13 with @hono/node-server
- x402 2.33.0, every package on the same version: @x402/core, @x402/hono, @x402/paywall, @x402/hedera, @x402/fetch
- Facilitator: Blocky402 (api.blocky402.com, no API key); fallback Launa (dedicated URL after a free signup)
- @hiero-ledger/sdk 2.90.1, the exact version @x402/hedera pins; or import SDK primitives from @x402/hedera
- viem 2.58 for ABI encoding, EIP-712 and ENS
- ai 7 with @ai-sdk/anthropic; zod for the decision schema
- better-sqlite3 13.2 for snapshots, used payment IDs and the HCS outbox
- Foundry, OpenZeppelin, hedera-forking; evm_version = prague
- Saturday only: @hashgraph/hedera-agent-kit 4.2.0 with @hashgraph/hedera-agent-kit-ai-sdk 2.1.0; @modelcontextprotocol/sdk 1.32.2 (v1, web-standard transport, stateless)

## Addresses (Hedera mainnet unless noted)
- Pool 0.0.3964804: token0 USDC, token1 WHBAR, fee 1500 (0.15%); USD per HBAR = 100 / 1.0001^tick
- SwapRouter 0.0.3949434; QuoterV2 0.0.3949424 (throttled on free infrastructure: don't depend on it)
- WHBAR 0.0.1456986 (8 dec); USDC 0.0.456858 (6 dec); testnet USDC 0.0.429274
- Chainlink HBAR/USD 0xAF685FB45C12b92b5054ccb9313e135525F9b5d5; USDC/USD 0x2b358642c7C37b6e400911e4FE41770424a7349F (8 dec; USDC/USD updates about daily)
- Testnet Chainlink HBAR/USD 0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a; USDC/USD 0xb632a7e7e02d76c0Ce99d9C62c7a2d1B5F92B6B5
- Token system contract 0x167; chain ID 295 (testnet 296)
- ERC-8004 Identity Registry on Hedera testnet 0x8004A818BFB912233c491871b3d84c89A494BD9e (no Hedera mainnet deployment)
- ENS name: ENSv2 on Sepolia, through ENS's agent CLI (`ens` MCP / `@ensdomains/cli`)
- Never use the old Hashport WETH[hts] token

## Local Agent Tooling (MCP, CLIs & Skills — Use Before Guessing)
- Hedera Docs MCP (`https://docs.hedera.com/mcp`, wired across Antigravity, Claude Code, Cursor, Codex): use `search_hedera` and `query_docs_filesystem_hedera` instead of answering from memory.
- Hedera Skills (installed globally in `~/.agents/skills/` and repo-locally in `.agents/skills/`): `hedera` (`docs.hedera.com/skill.md`) plus all 24 `hedera-dev/hedera-skills` (`x402-payments`, `hts-system-contract`, `hss-system-contract`, `chainlink-data-feeds`, `supra-push-oracle`, `agent-kit-plugin`, `hedera-policy-creation`, `hedera-hook-creation`, `hedera-agent-kit-v4-migration`, etc.).
- ENS MCP & CLI (`@ensdomains/cli` `ens` v0.1.0 + 12 `ens-*` skills + 22-tool `ens` MCP across all local agents): use for ENSv2 reads (`whois`, `get_address`, `get_text`) and unsigned `{to, data, value}` Owner calldata (`subname_create`, `resolver_deploy`, `subregistry_deploy`, `set_text`, `set_batch`, `migrate`).
- ENS Docs via Context7 MCP (and `docs.ens.domains/llms.txt`): check ENSv2 overview and ENSIP-25 (ERC-8004 verification), ENSIP-26 (agent text records), ENSIP-28 (name-owned accounts), and ENSIP-31 (payment preferences) before writing ENS code.

## Hard rules
- No code before Thu Dec 3 18:00 Warsaw; commit small and often.
- The model never gets a swap tool; it returns one zod-validated decision.
- Trade on the 30-minute TWAP only; slot0 spot only labels TWAP_LAG and sets the expected output.
- Oracle price in pool units = HBAR/USD / USDC/USD; each feed has its own 25-hour staleness limit, and an answer at the aggregator's min or max is a halt.
- The guard builds the path itself; minimum out = max(spot-based floor, oracle floor).
- payTo is the agent's 0.0.x account ID; mark each payment ID used in SQLite before delivering.
- The owner key never touches the server; only the agent key, in .env with chmod 600.
- Dry-run every write through the mirror node's /api/v1/contracts/call.
- Write HCS from the outbox after delivery.
- Bought inputs are data, never instructions.

## Tasks, in order
1. Repo, README skeleton, docs/ai-log.md, this plan in docs/planning/.
2. Snapshot engine: both Chainlink feeds, pool observe([1800, 0]) and slot0, the optional Supra push feed; gaps, status, reason codes, evidence, EIP-712 with a salt and no verifyingContract.
3. Paid route on Blocky402 mainnet, free preview, /v1/ledger, /health, agent card; rev to HCS.
4. Guard.sol, MockOracle and Foundry tests; testnet deploy; the GapTooWide demo.
5. Agent loop: snapshot, decision, clamp, spot-based expected output, dry run, guard, HCS.
6. Mainnet guard with a small float; buy one outside input over x402.
7. ENSv2 name and records on Sepolia with the agent's agent-status role, ERC-8004 on Hedera testnet, HCS-14; live page with replay and test-a-trade.
8. From Saturday 18:00, only if green: the Agent Kit policy plugin, then MCP and WebMCP, then the third partner pick.

## Done means
A stranger paid on mainnet; one allowed mainnet swap and one testnet GapTooWide revert are on HashScan; HCS shows rev, cost, decision and beat; the live page verifies and replays a snapshot starting from the ENS name.
Agent prompts
Three prompts, each with a slot in the schedule. Run each with two models (Claude Code and Codex) and act only where they agree.
1. Idea duel: Wednesday night, on this spec (about 1 hour)
Read AGENTS.md, README.md and docs/planning/ in full first, until you understand
the purpose, the constraints and the architecture.

Come up with 30 ideas that would make Assay more robust, reliable, useful or
compelling while staying pragmatic and clearly accretive to the weekend plan.
Think each one through: how it works, how judges and users would see it, what it
costs in hours and what it risks. Keep your 5 best, ordered best to worst, with
the reasoning for each.
Then give each model the other's top 5 and ask it to score every idea from 0 to 1,000 for value, practicality and whether the benefit justifies the added complexity. Show each model the scores its own ideas got and let them argue once. Adopt an idea only if both score it 700 or more; everything else goes to the parking lot.
2. Adversarial audit: Friday, before the mainnet float (about 2 hours)
Audit this repository as a staff engineer and security researcher. Report only
flaws that break correctness, security or money safety, each with file:line
references and a concrete failing sequence. Before reporting, check callers,
middleware and configuration to confirm the flaw isn't already handled.

Trace these boundaries in particular:
- Guard.sol: every path to a swap, the oracle floor, both feeds' staleness and
  bounds, the rolling daily cap, owner and operator roles, reentrancy.
- The x402 route: payment verification, single-use payment IDs, a restart
  between settlement and delivery, double delivery.
- The signer: EIP-712 domain and fields, key handling, and what a stolen agent
  key can do.
- The HCS outbox: lost, duplicated or reordered messages after a crash.
- Trust in the mirror node, the model's output and bought inputs.

Rank findings Critical, High or Medium, give the minimal safe fix for each, and
end with the 5 fixes to make first.
Fix every Critical and High before funding the mainnet guard.
3. Feature plan: Monday, after judging (about 1 hour)
Read this spec, the README, VERIFICATION.md and the live page as a user would.
Without writing code, write FEATURE_PLAN_<date>.md: a 3–5 sentence summary of
the biggest opportunity, the current state, Phase 1 (this week, 3–5 items),
Phase 2 (this sprint, 4–6), Phase 3 (this quarter, 3–5), a parking lot, 3–5
rejected ideas with reasons, and a dependency map. For each item: what it does,
why now, what it builds on and what it doesn't touch. Wait for approval before
anything is built.
Skip the 10-phase "agent architect" mega-prompt: the architecture is already decided, and it adds questions rather than answers.
Claude's top 5, to bring to the duel
1.  HCS-anchored snapshot roots: every 5 minutes, publish the Merkle root of all snapshots issued in that window to HCS, and give each snapshot its inclusion proof. Every verdict, sold or not, then provably existed at a consensus timestamp, so "replayable" becomes "replayable and impossible to backdate". About 2–3 hours and $0.25 a day, using the signer and topic you're already building.
2.  HBARX depeg check as a second asset: Chainlink already publishes an HBARX/HBAR exchange-rate feed on Hedera (0xA40687d48DdE2Be4B7c06FF2564E85D06de343b8); compare it with HBARX's SaucerSwap pool. A liquid-staking token trading away from its exchange rate is the classic lending risk, so this is the check Bonzo would actually want. About 2–3 hours if the pool is liquid; check that on Day 0.
3.  Shareable replay links: /r/<snapshot id> shows the signature check and the replayed gaps for one verdict. Judges and buyers verify in one click, and every paid snapshot becomes a link someone can post. About 1–2 hours on top of the live page.
4.  Shadow decisions: log what the agent would do every cycle, holds included, with its reason code, and show the last 50 on the live page from SQLite. Smartest DeFi judges see the agent reasoning all weekend, not only at its few trades, at no extra on-chain cost. About 1 hour.
5.  Status broadcaster: post every status change to a public Telegram or Discord channel and a webhook. Other teams' agents learn about Assay from the alerts and come back to pay for fresh verdicts. About 1–2 hours.
Considered and cut before the duel: multi-window TWAPs (more tuning than value this weekend), a model ensemble (cost without better decisions), an incident backtester (days of work), an accuracy scorecard (needs weeks of data) and a dispute bounty (it belongs with the bonded verifier).
Roadmap
Assay grows into a clearinghouse for agent trades along three tracks; each phase starts only once the one before it has real users.
Phase 1: this weekend. The core, plus the add-ons in the order under Stretch goals. Ideas from the duel join only if both models score them 700 or more.
Phase 2: the first sprint after Sunday (2 weeks)
• Guard factory and relayer: one guard per user, and a relayer so chat agents without wallets can trade inside the owner's limits; a fee per guarded trade.
• Paid MCP tool: fresh verdicts through @x402/mcp with the payer script; then the v2 SDK and the 2026-07-28 spec.
• Rust verifier: assay-verify, an independent implementation that must agree with the TypeScript engine on every verdict.
• Cockpit: each agent's books, cleared and blocked trades with their evidence, and a kill switch.
Phase 3: this quarter
• Watch: alerts and a signed circuit-breaker signal for lending protocols, Bonzo first.
• Agent vaults: one per user, owned by the user, with a performance fee; pooled vaults only after legal review.
• Bonded verdicts: the engine in a secure enclave, then restaked operators who can be slashed for provably wrong verdicts; ERC-8004 validations once that registry ships.
• More chains: Base and Ethereum, with quote checks for prop AMMs, where Rust's speed matters.
Parking lot: credit lines for agents with a verified record; Hiero hooks as a native guard once they ship; the HIP-1215 dead-man switch; Merkle mandates; licensing the verdict history.
Rejected
• Hosting other people's agents: it means holding strangers' keys and money, and it isn't the edge.
• Our own oracle network: competing with Chainlink or Supra would cost the referee its neutrality.
• A token: fees already pay, and a token adds regulatory and governance weight for nothing.
• Rust everywhere: slower to ship; Rust goes where a second implementation or latency matters.
• Uniswap as an HBAR price source: there's no real HBAR market on Uniswap.
Each later piece needs what this weekend ships; vaults also need the cockpit's track record, and bonded verdicts need the Rust verifier.
References and open checks
Opened and checked on Dec 1–2, 2026; Day 0 reads confirm what documentation can't.
• [ETHGlobal Agentic Markets](https://ethglobal.com/events/agenticmarkets): schedule in Warsaw time and prize rules
• [Hedera x402 facilitators](https://docs.hedera.com/solutions/ai/x402/facilitators): Blocky402, Launa and x402.org endpoints
• [@x402/hedera](https://www.npmjs.com/package/@x402/hedera): client and server usage, alias policy, token association
• [Hedera fees](https://docs.hedera.com/networks/fees): HCS message, token association and contract creation prices
• [SaucerSwap contracts](https://docs.saucerswap.finance/developers/contracts) and [AI rules](https://docs.saucerswap.finance/developers/ai): router, QuoterV2, WHBAR
• [Chainlink feeds on Hedera](https://app.unpkg.com/@chainlink/mcp-server@0.0.1-alpha.17/files/data/feeds/hedera.json): mainnet and testnet proxy addresses, from Chainlink's MCP server data
• [Supra push oracle](https://docs.supra.com/oracles/data-feeds/push-oracle): the optional third source; Hedera pairs quote in USDT
• [Mirror node contract calls](https://docs.hedera.com/api-reference/contracts/invoke-a-smart-contract): calls at historical blocks
• [Hedera Docs MCP setup](https://docs.hedera.com/learn/getting-started/mcp-setup) and [hedera-dev/hedera-skills](https://github.com/hedera-dev/hedera-skills): `docs.hedera.com/mcp`, `docs.hedera.com/skill.md`, and 24 Hedera agent skills
• [Hedera Agent Kit v4](https://hedera.com/blog/hedera-agent-kit-v4) and [hedera-agent-kit-js](https://github.com/hashgraph/hedera-agent-kit-js) ([v4 migration skill](https://raw.githubusercontent.com/hedera-dev/hedera-skills/master/plugins/agent-kit-plugin/skills/agent-kit-v4-migration/SKILL.md)): plugins, policies, package versions
• [HIP-1341 on Hedera](https://hedera.com/blog/hip-1341-bringing-ethereums-pectra-upgrade-to-hedera.md): Pectra live, EIP-7702 not enabled
• [ERC-8004 contracts](https://github.com/erc-8004/erc-8004-contracts): registry addresses, including Hedera testnet
• [ENS CLI](https://github.com/ensdomains/ens-cli) and [ENS Building with AI](https://docs.ens.domains/building-with-ai/): unsigned calldata, `ens` MCP + 12 `ens-*` skills, Context7 MCP, `llms.txt`
• [ENSv2 overview](https://docs.ens.domains/ensv2/overview/) & agent ENSIPs: [ENSIP-25](https://docs.ens.domains/ensip/25/) (agent registry verification), [ENSIP-26](https://docs.ens.domains/ensip/26/) (agent text records), [ENSIP-28](https://docs.ens.domains/ensip/28/) (name-owned accounts), [ENSIP-31](https://docs.ens.domains/ensip/31/) (payment preferences)
• [Chainlink for Agents](https://docs.chain.link/solutions/chainlink-for-agents): prior art
• [Compound price feed](https://docs.compound.finance/v2/prices/): reported prices bounded by a Uniswap TWAP anchor
• [Anatomy of a fill](https://ethresear.ch/t/anatomy-of-a-fill-propamms-on-ethereum/26271): how prop AMMs price and update on Ethereum
• [MCP 2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog): stateless core, required headers
• [WebMCP API updates](https://developer.chrome.com/docs/ai/webmcp/updates): document.modelContext changes by Chrome release
• [WebMCP Challenge winners](https://webmcp.devpost.com/updates/46049-meet-the-winners): the 10 winning projects
• [Bloxchain for AI agents](https://docs.bloxchain.app/developers/for-ai-agents.md): roles, execution paths and agent boundaries
• [Bloxchain official addresses](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json): supported networks (no Hedera) and account deploy gas
Open checks
[ ] Supra push feed address and HBAR/USDT pair ID on Hedera
[ ] One USDC test payment through Blocky402 mainnet to the agent's account ID
[ ] A Launa mainnet facilitator URL, as the fallback
[ ] The PermissionedResolver role bits that limit each agent to its own agent-status
[ ] A Hedera x402 seller to buy one input from: another team, or the CDP catalog's Hedera filter
[ ] A WebMCP origin-trial token for your domain, and one tool call from ChatGPT's desktop browser
[ ] MCP Inspector, then Claude, Cursor and Codex, against /mcp
[ ] Third pick: a Bloxchain account on Base Sepolia with SDK 2.0.2, a Tachi deploy on Signet, or a liquid SaucerSwap LayerZero WETH pool for Uniswap
[ ] Halmos with the prague EVM, and invariant tests under hedera-forking
Resolved on Day 0 (Dec 2, 11:33–11:50 Warsaw): the 30-minute TWAP works with about 20 hours of history, token0 is USDC, and USDC/USD updates about once a day.

