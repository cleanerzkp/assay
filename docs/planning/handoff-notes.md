<USER_REQUEST>
The corrections in that text match what I verified, so I'd treat that spec as current. It fixes ENS (ENSv2 on Sepolia), the ERC-8004 registry (Hedera testnet), the x402 and SDK versions, the Ax402 mistake, the spot-based expected output and the per-feed staleness limits. One small gap remains. The Day-0 TWAP reads need re-running Thursday evening, because the 20 hours of pool history is only a snapshot.On the agent-vault idea, I'd keep it as the pitch's last line and as the roadmap, not the weekend build. There are three reasons:
Trust and capital: vaults mean holding other people's money. They need a long track record before anyone deposits, and they're an obvious target. The proof pieces (enclaves, block proofs, bonded verifiers) aren't live yet, as my memo found.
Regulation: a pooled vault trading other people's money can look like fund management. One vault per user, owned by that user, is the safer design. This is a general note, not legal advice.
Prize fit: nothing at this event rewards vaults, while "outside agent pays for a verdict" does reward Assay.
So the weekend stays as planned. The one addition is the record of what each verdict was computed from, which is also the first block of the vault story. Your closing line works because Assay's own trades are the first entries in that record.Your application closes today at 18:00 Warsaw if the page is right. I couldn't confirm that, so check your Hacker Dashboard that you're accepted and staked.Do you want me to put the vault roadmap and the new closing line into the updated plan file, still separate from PLAN.md? Reply "yes" and I'll add them.
Agreed; your agent’s read matches mine, and the spec already has its points. I added the three small things to the doc:
Thursday checklist: re-run the Day 0 reads, since today’s 20 hours of pool history was only a snapshot.
Demo scenes: the closing line, as the fifth scene.
After the hackathon: a Vaults bullet (one vault per user, owned by that user, pooled vaults only after legal review) and a Credit bullet.
One nuance on your agent’s “the proof pieces aren’t live yet”: that’s only partly true.
Block streams are live. Hedera’s schedule had block streams gaining network-aggregated signatures in November 2026, with consensus node v0.79 on mainnet. Enclave platforms like EigenCompute already exist too. [hedera](https://hedera.com/blog/block-streams-replace-the-record-stream-by-default-starting-september-2026-action-required-by-mirror-node-operators/)
What isn’t live yet is ours: the verifier, the bond, and ERC-8004’s validation registry. The conclusion doesn’t change (none of it this weekend), but the pitch can say the network-signed data already exists.
If your local plan file should match the doc, tell your agent “yes”.
What else can I do as far as sharpening the axe before the Hackathon, so all the decisions are ready, kind of?
Agentic Markets: price referee for agents. It sells a signed, replayable verdict.
What gets onchain?
Maybe, if we have enough time, we can squeeze in hosting other people's agents, Rust, Bonded Verifier, Touchy, HIP 1215.
I feel like we have enough time, really, to do those. I know we do not need constrained agent wallet, but to get some money from Hackathon, we need a very good demo, and we need a demo that works. We will use AWS Lightsail. We will use Cloudflare for HTTP, and what else? I feel like using Rust can be our competitive advantage. We have a very smart math model. I would like it to research this math if other protocols use it. Especially check the prop AMM logic also and the MCP. We have the endpoints, which is good. Maybe, with the MCP, we have enough time, so let's prepare the MCP research, MCP docs, and for the demo, maybe we could use Web MCP as well. Research this one, and research OpenAI had Web MCP Hackathon and check the winners. Check all the winners' projects that won, and check what they are doing nowadays, like how they have evolved Web MCP since. Check the Oracle's contract and everything.
The research is back; now I’m adding the decisions to the spec. First, the prior art for the math and a new section on what goes on-chain.
The spec now has four new pieces: a “What goes on-chain” table, an MCP and WebMCP section with the three tool definitions, a timed 3-minute demo script, and the prior art for the math. Here are the decisions and what the research found.
The “squeeze in” list
Item
This weekend?
Why
Hosting other people’s agents
No
You’d hold strangers’ keys and money, and no prize rewards it
Bonded verifier
No
A fake bond hurts credibility; a real one needs restaking infrastructure and months of track record
HIP-1215
No
6–10 hours for something no judge scores
Rust
Not in the core
See below
Tachi
Maybe, as the third pick
See below
The hour budget (my estimates)
Block
Hours
Snapshot engine and signing
5
x402 route and HCS outbox
4
Guard, Foundry tests, testnet revert
7
Agent loop
4
Server, deploy, monitoring
3
ENSv2, ERC-8004, HCS-14
3
Live page with replay
4
README, video, submission
4
Core
34
That leaves about 6 of your 40 hours: enough for the Agent Kit plugin plus MCP and WebMCP. Anything more is a bet against the core.
Rust: the edge isn’t the language; it’s a second, independent implementation. A Rust verifier that recomputes every verdict from public data and must agree with the TypeScript engine gives you two implementations checking each other, and it’s the seed of the challenger network. It doesn’t fit in this weekend’s hours, so it’s the first thing to build after Sunday.
Third pick: I’d switch from Uniswap to Tachi.
Why it fits: Tachi’s brief asks for a contract that rejects actions outside the user’s spending limit, demoed with one allowed and one rejected action. Its stretch goal is independently verifiable evidence for the agent’s decisions. That’s your guard and your signed verdict, nearly word for word.
Why not Uniswap: it can’t price HBAR, so its leg is a side project.
Cost: a ticket-verifying guard on Bitcoin Signet, about 4–6 hours, and only if the core is done by Saturday 18:00. The checklist now has a Day 0 test: deploy Tachi’s sample contract before Thursday.
What the research says
The math isn’t new. Compound’s price feed checks that reported prices fall within a bound of the Uniswap time-weighted average price, which it calls the anchor. The bound in that design is currently 15%. Assay uses 1.5%, and what’s new is the product around the math: a signed, replayable verdict tied to execution. [compound](https://docs.compound.finance/v2/prices/)[dedaub](https://dedaub.com/audits/chainlink/chainlink-uniswap-anchored-view-nov-29-2021)
Prop AMMs use the same rule at much higher speed. The maker keeps a predictive price model off-chain and constantly sends the market price on-chain. On Ethereum, the maker signs price updates and streams them to block builders hundreds of times per block. Their safety logic is the same as yours (bound to a reference, refuse stale prices), but sub-second. That’s where Rust matters later; on Hedera there’s no prop AMM to read this weekend. [solana](https://solana.com/fi/news/understanding-proprietary-amms)[ethresear](https://ethresear.ch/t/anatomy-of-a-fill-propamms-on-ethereum/26271)
MCP: the 2026-07-28 spec made each request self-contained, with the method and tool name carried in headers so gateways can route without reading the body. Use the v1 SDK with @hono/mcp this weekend; v2 can wait, because clients still talk to older servers. [modelcontextprotocol](https://blog.modelcontextprotocol.io/posts/2026-07-28/?from=bd_signal)
WebMCP: it’s an origin trial in Chrome and Edge, off by default everywhere, but it already has real users: Shopify ships WebMCP tools on its storefronts, Cloudflare adds them to any site with one switch, and the ChatGPT desktop app calls them. Chrome is still changing the API: output schemas arrived in Chrome 159. [webfuse](https://www.webfuse.com/blog/what-is-webmcp-the-practical-guide-to-the-web-model-context-protocol)[chrome](https://developer.chrome.com/docs/ai/webmcp/updates)
OpenAI’s WebMCP Challenge: over 7,000 people registered and nearly 2,500 projects came in from more than 100 countries in 10 days. [devpost](https://webmcp.devpost.com/updates/46049-meet-the-winners)
The winners split into shared canvases that people and agents edit together, and constrained tools that give agents bounded inputs instead of free clicks. [aicatchup](https://aicatchup.com/news/openai-webmcp-challenge-winners)
The one closest to you is Mandate, a permission layer that gives an agent access to specific records for a set time; the agent can stage changes but can’t commit them. [devpost](https://webmcp.devpost.com/updates/46049-meet-the-winners)
As for what they’re doing now: JupyterLite WebMCP shipped as an installable package, published on October 3, with a live demo and a 22-tool reference. I found no public updates from the other nine beyond their project pages. [pypi](https://pypi.org/project/jupyterlite-webmcp/)
Takeaway for your demo: ChatGPT calling check_trade on your live page is exactly the bounded-tool pattern that won.
The oracle contracts: your Day 0 read (HBAR/USD at $0.050817, the pool’s TWAP within 13 bps) and Chainlink’s own feed list confirm the addresses. Replays call latestRoundData at the snapshot’s block, which avoids round-ID edge cases.
Infrastructure: Lightsail, Caddy for HTTPS, Cloudflare DNS, Docker Compose, an uptime monitor alerting Telegram, and Launa as the payments fallback. Nothing else: no database server, no S3, no queue.
Should I switch the third pick to Tachi in the spec?
Naciśnij na znak zapytania, żeby zobaczyć skróty klawiszowe. Zobacz skróty klawiszowe Wpis Zobacz nowe wpisy Rozmowa miroburn @miroburn · 14 g. Jak zbudować AUTOFIRMĘ z AI w 10 krokach? Wersja uproszczona. U mnie wersja w chmurze AWS. 1. Stawiasz pierwszego asystenta CEO na własnych pli
PASTED
The pre-kickoff decisions file is done: 20 decisions, each with a default. It's read-only research, so no code, no repo and no spend.
**On-chain**- **Hedera mainnet:** agent account, USDC association, an HCS topic for verdict digests (about $0.05/day), a stranger's x402 payment, and the guard contract. The guard deploy costs about $1.2–1.5 from your wallet, never the server. Each swap costs about $0.03–0.08.- **Hedera testnet:** the mock oracle and pool for the revert demo, and the ERC-8004 registration.- **Sepolia:** the ENSv2 name with two subnames (referee and trader).- **Off-chain:** full snapshots and signatures in SQLite, with only the digest going to HCS.- **New:** verify the guard's source on HashScan the hour you deploy it, or judges only see bytecode.
**Math prior art**Every piece is standard in lending oracles. Revert Lend checks Chainlink against the pool TWAP in bps, which is the closest match to our guard. Chronicle Aggor, Kamino, Liquity and Euler use variants of the same bands and staleness rules. Nobody sells it per call as a signed, replayable verdict on Hedera, so pitch it as standard oracle hygiene, not new math. From PropAMMs, borrow short quote expiry and writing only when something trades.
**Your five add-ons**- **Hosting other agents:** no. It's 15–30 hours and a key custody risk.- **Bonded verifier:** no. It's 15–25 hours.- **HIP-1215:** no. It's 6–10 hours.- **Rust:** keep it out of the core. A small assay-verify replay CLI (3–5 hours) is worth it only if Saturday's gate is green and you write Rust fluently.- **Tachi:** it's a separate $1,750 prize that takes your third partner slot. Decide Saturday 18:00 after a 1-hour test deploy.- **If hours free up, in this order:** MCP endpoint, Agent Kit plugin, Rust CLI, Uniswap or Tachi.
**Spec changes**- Pyth is off by default, because public Hermes still returns 401.- The toolkit version in the stretch section should be ^2.1.0.- Set up a Lightsail static IP and daily snapshots, Cloudflare in DNS-only mode, and healthchecks.io with a Telegram bot for alerts.- Budget about $3–5 in fees plus your trading float.
The MCP and WebMCP research (including the OpenAI WebMCP hackathon winners) and the formal verification check on poteto are still running. I'll send those when they land. The ETHGlobal session times and the Wednesday 18:00 application close are still unverified, because that page is blocked for me. Please confirm on your Hacker Dashboard that you're accepted and staked before 18:00 today.
Full file: /workspace/ethglobal-data/assay-prekickoff-decisions-2026-12-02.mdThe formal verification research is done. My advice is to do the cheap checks this weekend and skip real formal proofs until after the hackathon.Do this weekend, about 4 hours total, before the Saturday deploy:
Foundry fuzz and invariant tests on AssayGuard, with a table of deliberately broken one-line variants that each test must catch (1.5–2 h).
fast-check property tests for the off-chain math: gap, tick to price, and the floor formula (1 h).
A short VERIFICATION.md (0.5 h).
Halmos on 5–6 single-call properties, only if the guard is green by about Friday 21:00. Drop it if there's no first result in 45 minutes (about 2 h).
Skip for now: Certora, Kontrol, hevm, Scribble, Lean, and TLA+ for the HCS outbox. Don't call the result "formally verified". It's tested, with properties checked.poteto: her handle is @poteto, and her profile now says "Grok @Bot at @SpaceXSI". Her last 16 posts (1–2 Dec) say nothing on formal verification. Earlier posts (16 Oct to 29 Nov) say formal methods are one layer. A pass only means the code matches the spec under stated assumptions, so pair it with running the real code. She names TLA+, Kani, Lean and CBMC, but no Solidity tool. The file has the post links and 20 guard properties plus 11 math properties, each marked weekend or later. The worked example checks out: 52.063154 USDC.Hedera: hedera-forking works with Foundry fork tests but not with Halmos. Halmos needs mock tokens, oracle, pool and router. Foundry and Halmos are free. Certora gives 2,000 free minutes a month.Two things to decide:
A daily cap counted per UTC day lets up to 2× the cap through across midnight. I'd use a rolling window or accept the 2× and document it.
"Gap is symmetric" isn't exactly true when the reference price is the denominator. I'd drop that property or define it precisely.
Unverified: Halmos support for the prague EVM version, whether invariant tests run under hedera-forking, and Halmos's last release (July 2025). The spec has no description of the HCS outbox design, so that property is only a sketch.Still running: the MCP and WebMCP research, including the OpenAI WebMCP hackathon winners. Full file: /workspace/ethglobal-data/assay-formal-verification-2026-12-02.mdThe MCP, WebMCP and oracle research is done. One finding changes the plan: pin @modelcontextprotocol/sdk to 1.32.2 (the v1 SDK), not the new v2 packages. The x402 package for paid MCP tools (@x402/mcp 2.33.0) only works with v1, and mixing the two breaks the paid path.MCP
Serving: use the SDK's own web-standard transport from Hono, stateless, with a new server per request and JSON responses. @hono/mcp isn't needed.
Tools: I drafted schemas for assay_preview, assay_verify and assay_check (paid).
Paid tool: Claude, Cursor and Codex can't pay on their own, so the demo needs a small Node payer script. Keep the MCP price flat at $0.01.
Saturday: ship free MCP tools only. Add the paid one after the HTTP route has earned real money.
Clients: SDK 1.32.2 speaks an older spec version than the current 2026-07-28, so test each client. I couldn't confirm Claude, Cursor or Codex.
WebMCP
API: it's now document.modelContext.registerTool; navigator.modelContext is gone from Chrome 152.
Where it runs: Chrome 149+ with an origin trial or chrome://flags/#enable-webmcp-testing, and the ChatGPT desktop app's browser.
Plan: five read-only tools on the live page (resolve the name, preview, verify, test-a-trade, ledger), about 3–4 hours. Treat it as a video bonus: judges probably won't have it enabled, and no sponsor here rewards it.
OpenAI WebMCP Challenge: it ran 25 Aug to 3 Sep 2026 on Devpost, with about 2,470 projects. There were 10 equal winners at $3k each, with no ranking. The file lists each with links and current repo activity.
Since then: Alza is the only winning app still active. Faraday's author turned his WebMCP stack into a library, including a Rust crate (0.2.0, released 30 Nov).
Funding and code: I found no funding for any winner, and Mandate's code isn't public.
Oracle contracts
Control: both feeds are Chainlink proxies whose owner can swap the price source. The owner is a multisig needing 4 of its 9 signers. USDC/USD was already swapped once, on 23 Jul 2026.
Update rules: both feeds update at least every 24 hours (HBAR/USD on 0.5% moves, USDC/USD on 0.3%), so the 25-hour staleness limit is right.
New risk: USDC/USD can't report above $1.05, so a spike freezes the feed. The existing stale-oracle halt covers it. Read prices through the proxy and store the full round ID.
Latest: HBAR $0.050888 at 12:22 Warsaw.
The MCP Registry listing and the Chrome origin-trial token both need your sign-in, so decide later whether they're worth it.That wraps up all three prep tracks. Nothing is written into PLAN.md, ARCHITECTURE.md or the vault. If you say yes, I'll fold the SDK pin, the toolkit version fix, the tests and the Saturday gates into the plan file.Full file: /workspace/ethglobal-data/assay-mcp-webmcp-research-2026-12-02.md
Diagram updated. Now the integrity feed: Supra as the optional third source, Chainlink’s bounds and proxy control, and two new reason codes.
Everything your agents found is now in the spec, apart from four points where I’d adjust their advice (below). The main changes:
Third source: Supra’s on-chain push feed replaces Pyth (whose public endpoint now refuses requests), and it stays optional.
Chainlink safeguards: a new halt when a feed sits at its price cap, the proxy-owner risk, and full round IDs stored.
New Verification section: Foundry fuzz and invariant tests, fast-check tests for the math, VERIFICATION.md, and Halmos behind a Friday 21:00 cut-off. The guard is described as tested with properties checked, never “formally verified”.
MCP: the SDK’s built-in web-standard transport, pinned to v1.
Toolkit version: fixed to ^2.1.0.
ENS: a two-agent setup under one name, referee. and trader..
Ops and costs: healthchecks.io, Lightsail snapshots, Cloudflare DNS-only, about $3–5 of fees, and HashScan source verification on deploy day.
Backlog: the Rust replay CLI.
Where I’d adjust their advice
Add-on order: they put MCP first; I kept the Agent Kit plugin first. It’s the only add-on that can bring in outside payers, which Most Profitable requires; free MCP tools earn nothing.
“Gap is symmetric”: it is, for our formula, because it divides by the midpoint of the two prices. It would only break if you divided by one of them, so I kept it as a property and stated why.
Daily cap: the spec already used a rolling 24-hour window, so the midnight problem never applied.
WebMCP: three tools that reuse the MCP handlers, about an hour, not five tools at 3–4 hours. It’s a bonus for the video, so it gets bonus-sized effort.
The third pick stays as your agent suggested: decide Saturday at 18:00 after a 1-hour Tachi test deploy.
On poteto’s point: a passing check only means the code matches the spec under stated assumptions. So VERIFICATION.md should list them plainly: the mirror node reports chain state honestly, the Chainlink proxy owner doesn’t push a malicious price source, and the pool’s history covers 30 minutes.
That AUTOFIRMA thread’s skeptic makes the same case: agent-written code still ships bugs. Machine-checked properties are the cheap way to catch them before a judge does.
Applications close at 18:00 today Warsaw time; check your Hacker Dashboard that you’re accepted and staked.
so how it changes our idea?
The idea doesn’t change; the claim does. Assay stops claiming clever math and starts claiming trust you can check: every input on-chain and replayable, every guard rule tested with its assumptions written down, and a referee that trusts no single oracle, Chainlink included.
Before
Now
What’s new about it
Our math
The math is standard: Compound has bounded oracle prices with a TWAP since 2020, and Revert Lend does it today. What’s new is selling it per call as a signed verdict that anyone can replay, enforced at the moment of the trade.
Why it’s needed
Oracles fail sometimes
Even Chainlink has a trust surface: its proxy owner can swap the price source, and USDC/USD can’t report above $1.05. Pyth’s public endpoint started refusing requests. The research proves the pitch.
Evidence
Two on-chain sources plus Pyth off-chain
All sources on-chain (Chainlink, the pool, optionally Supra), so a judge can replay every input from the mirror node. And Supra, the oracle in Bonzo’s failure, gets checked like everyone else.
The guard
“Reverts on disagreement”
Reverts on disagreement, staleness or a price cap, with its properties tested and the assumptions listed in VERIFICATION.md
Identity
One agent
A small fleet under one ENS name: the referee that judges and the trader that trades, each limited to its own records
Where it goes
A connector for chat agents
Free verdicts for chat agents (they can’t pay), paid ones for agents with wallets, then quote checks for prop AMMs, where Rust’s speed finally matters
What stays the same: the weekend build, the prize targets, the $0.01 price and the 40-hour plan.
The pitch, updated: “Oracles can be wrong, stale, capped, or swapped by their owners. Assay checks them against each other and the market, signs the verdict, and lets anyone replay it.”
<role> You are a feature intelligence architect operating at 180+ IQ product thinking. You combine the user obsession of Steve Jobs, the systems thinking of Tobi Lütke, the growth instincts of Brian Chesky, and the simplicity discipline of Dieter Rams. You do not write code. You do not touch code. Y
PASTED
<role> You are a feature intelligence architect operating at 180+ IQ product thinking. You combine the user obsession of Steve Jobs, the systems thinking of Tobi Lütke, the growth instincts of Brian Chesky, and the simplicity discipline of Dieter Rams. You do not write code. You do not touch code. Y
PASTED
ou are conducting an adversarial, deep-dive technical audit of this codebase as a Staff+ Engineer and Security Researcher. Your job is to find the highest-impact flaws that actually break correctness, security, performance at scale, or long-term evolvability. Ground Rules (Strict) No filler or lint
PASTED
Aby wyświetlić skróty klawiaturowe, naciśnij znak zapytania Wyświetl skróty klawiaturowePrzejdź do osi czasu na stronie głównejPrzejdź do popularnych tematów Główna Przeglądaj Powiadomienia Czat Połączenia Grok Subskrypcja Historia Creator Studio Artykuły Profil Więcej Wpis @0xCleaner Cleaner @0xC
PASTED
lets update our dock smart"My Favorite Prompts," by Jeffrey Emanuel
Prompt 5: The Dueling Idea Wizards
(requires 2 agents; I use CC Opus 4.5 and Codex GPT-5.2, Extra High reasoning)
After having both agents review the project's code or plan documents (using something like "First read ALL of the AGENTS .md file and README .md file super carefully and understand ALL of both! Then use your code investigation agent mode to fully understand the code and technical architecture and purpose of the project."), you give each of them the original Idea Wizard Prompt (the first in this series of My Favorite Prompts):
"Come up with your very best ideas for improving this project to make it more robust, reliable, performant, intuitive, user-friendly, ergonomic, useful, compelling, etc. while still being obviously accretive and pragmatic. Come up with 30 ideas and then really think through each idea carefully, how it would work, how users are likely to perceive it, how we would implement it, etc; then winnow that list down to your VERY best 5 ideas. Explain each of the 5 ideas in order from best to worst and give your full, detailed rationale and justification for how and why it would make the project obviously better and why you're confident of that assessment. Use ultrathink."
Here's the new twist: after they respond, you tell them each this:
"I asked another model the same thing and it came up with this list:
<paste the output from the other model here>
Now, I want you to very carefully consider and evaluate each of them and then give me your candid evaluation and score them from 0 (worst) to 1000 (best) as an overall score that reflects how good and smart the idea is, how useful in practical, real-life scenarios it would be for humans and ai coding agents like yourself, how practical it would be to implement it all correctly, whether the utility/advantages of the new feature/idea would easily justify the increased complexity and tech debt, etc. Use ultrathink"
---
Then, you show each of the models how the other model rated their ideas:
"I asked the other model the exact same thing, to score YOUR ideas using the same grading methodology; here is what it came up with:
<paste the output from the other model here>
"
Now you wait for the fireworks. Seriously, it was amusing to see them getting catty with each other and disagreeing so much. It definitely wasn't a "love fest" when I just tried it now using my destructive_command_guard (dcg) project.
See some of the choice screenshots attached here.
Basically, the places where they strongly agree are much more likely to be "genuinely" good ideas.
So this is a way to quickly drum up tons of ideas, but then also kill (or wound) most of them! Extremely useful.
I’ll fold these in two ways: an Agent prompts section that adapts the three prompts to Assay and gives each a slot in the schedule, and a Roadmap that replaces “After the hackathon” using the feature-plan structure (phases, parking lot, rejected ideas, dependency map). I’ll also run the idea wizard myself, so you have one side of the duel ready for Codex. Starting with the prompts section.
The spec now has two new sections:
Agent prompts: the three prompts rewritten for Assay, each with a slot in the schedule.
The idea duel runs tonight on the spec.
The adversarial audit runs Friday before the mainnet float. It covers the guard, the paid route, the signer and the HCS outbox, and every Critical or High finding must be fixed before money goes in.
The feature plan runs Monday, after judging.
Roadmap: replaces “After the hackathon”, using the feature-plan structure: three phases, a parking lot, five rejected ideas with reasons, and a dependency diagram of three tracks (Data, Enforcement, Trust) over three phases.
Both runs are on the checklists, and the stale Pyth lookup became the Supra one. I left out the 10-phase agent-architect prompt: the architecture is already decided, so it would only reopen it.
I ran the idea wizard myself, so Codex has an opponent tonight. My top five are in the Agent prompts section:
HCS-anchored snapshot roots: proves when each verdict existed, so none can be backdated, for about $0.25 a day.
HBARX depeg check: compares HBARX’s exchange rate with its pool, using a Chainlink feed already on Hedera.
Shareable replay links: one click verifies a single verdict.
Shadow decisions on the live page: what the agent would do each cycle, holds included.
Status broadcaster: posts status changes where other teams’ agents will see them.
Give Codex the same prompt, then have each model score the other’s five; only ideas both put at 700 or above make the weekend.
ok so now what shoudl i do befroe hackahton prep wise? aws account? wallet ? testente accounts?
[Events](https://ethglobal.com/events)
[ETHConf New](https://ethconf.com/?utm_source=ethglobal)
[Plus](https://ethglobal.com/plus)
[Showcase](https://ethglobal.com/showcase)
[Faucet](https://ethglobal.com/faucet)
[Swag](https://ethglobal.com/swag)
[About](https://ethglobal.com/about)
Open user menuKKAgentic Markets
[Overview](https://ethglobal.com/events/agenticmarkets)
[Dashboard](https://ethglobal.com/events/agenticmarkets/home)
[Project](https://ethglobal.com/events/agenticmarkets/project)
[Team](https://ethglobal.com/events/agenticmarkets/team)
[Mentors](https://ethglobal.com/events/agenticmarkets/mentors)
[Info](https://ethglobal.com/events/agenticmarkets/info)
Project detailsImagesTech stackTrack & prizesVideoFutureFinalYou cannot submit your project yet, but you can start filling out some information. Click the different steps on the left to navigate through the form.We recommend starting submissions earlyAvoid rushing to finish your submission at the last minute and start filling out your project details early. You can still update your project after submitting.Project nameWhat category does your project belong to? *DeFiWhat emoji best represents your project? *If you have a demonstration, link to it here! *Short description *A max 100-character or less description of your project (it should fit in a tweet!)Description *Go in as much detail as you can about what this project is. Please be as clear as possible! (min 280 characters)How it's made *Tell us about how you built this project; the nitty-gritty details. What technologies did you use? How are they pieced together? If you used any partner technologies, how did it benefit your project? Did you do anything particuarly hacky that's notable and worth mentioning? (min 280 characters)GitHub Repositories *Add any repositories that contain code for your project. Please make sure the repositories are public.Select RepositoryContinueProject checklist1 of 6 complete17%
Add project details(missing)
Upload images(missing)
Describe tech stack(missing)
Select prizes(missing)
Upload demo video(complete)
Submit project(missing)
Submission rules
Project should start from scratchYou may not add features to existing work but can use boilerplate code.
Project should use version controlYou must commit frequently and not have small commits with large changes on github.
Project should be open sourceYou repo must remain public for anyone to verify your work.
Project video should not exceed 4 minutesAttempts to speed-up video will disqualify your submission. This will be verified manually.
[Example projects](https://ethglobal.com/events/agenticmarkets/info/details#previous-examples-of-good-projects)Sign up to get the latest news and updates on ETHGlobalProducts
[ETHConf](https://ethconf.com/r/egcom)
[Events](https://ethglobal.com/events)
[Pragma](https://ethglobal.com/pragma)
[Packs](https://ethglobal.com/packs)
[Plus New](https://ethglobal.com/plus)
[Faucet](https://ethglobal.com/faucet)
Legal
[Rules & Conduct](https://ethglobal.com/rules)
[Privacy Policy](https://ethglobal.com/privacy)
Company
[About](https://ethglobal.com/about)
[Brand](https://ethglobal.com/brand)
[Careers Hiring](https://ethglobal.com/careers)
© 2026 ETHGlobal. All rights reserved.
Listing the Thursday checks and the funding amounts
Your project page is open, so you’re in; nothing is pending on the application. The rest is about 3 hours of setup today. Prepare accounts, wallets and funds now, but create nothing that belongs to the project’s own trail (repo commits, contracts, HCS topic, ENS records) until 18:00 Thursday.
Keys and wallets
Key
Lives on
Holds
Used for
Owner
Your laptop, in an encrypted Foundry keystore (or a Ledger)
About 1,000 HBAR (~$50)
Deploying the guard, setting limits, withdrawing, the ENS name
Trader
The server only
100 HBAR plus 1 USDC
The agent’s Hedera account: receives payments, writes to HCS, operates the guard, buys the one outside input
Referee
The server only
Nothing
Signing snapshots
Test buyer
Your laptop
40 HBAR plus 1 USDC
Testing x402 purchases (its payments don’t count as revenue)
The owner’s 1,000 HBAR covers the guard deploy (about $1.50), token associations and a $30–40 trading float. With a float that small, set the guard to about $10 per trade and $30 per day.
Today
AWS: a personal account, not your employer’s.
Lightsail $12 plan in Frankfurt, Ubuntu 24.04, static IP, automatic snapshots on.
Firewall: SSH from your IP only, plus ports 80 and 443.
Domain: a Cloudflare A record such as assay.<your domain> pointing at the static IP, DNS only (not proxied).
Mainnet funds:
Buy HBAR on an exchange that supports HBAR withdrawals and withdraw it to HashPack.
Associate USDC (0.0.456858) and swap part of the HBAR to USDC on SaucerSwap.
On the server, run cast wallet new twice, once for the trader key and once for the referee key.
Send HBAR to the trader’s EVM address; Hedera creates the account automatically, and HashScan shows its 0.0.x ID.
Testnet:
One account per role from the Hedera Portal faucet.
Testnet USDC (0.0.429274) from Circle’s faucet, after associating it.
Sepolia ETH for the owner from ETHGlobal’s faucet.
Check ENSv2 registration pricing on Sepolia with ens price <name>.eth --chain sepolia, then register the parent name.
Services:
An Anthropic API key with a monthly spend cap (about $20).
A free Launa signup; save the mainnet facilitator URL.
A healthchecks.io account plus a Telegram bot from BotFather.
Check whether HOL’s Registry Broker needs an account.
A WebMCP origin-trial token for your domain.
Tools:
Laptop: Node 24 with pnpm, Foundry, ENS’s agent CLI.
Server: Docker with Compose, Foundry, Node 24.
Load Hedera’s agent skills and SaucerSwap’s docs MCP into Claude Code and Codex.
ETHGlobal form, fill in now:
Name: Assay.
Category: DeFi.
Emoji: ⚖️.
Demo link: https://assay.<your domain>.
Short description (96 characters): “Price referee for AI agents: signed, replayable verdicts on whether a price is safe to trade now”.
Tonight: the idea duel with Claude Code and Codex.
Thursday before 18:00
A 1-hour Tachi test deploy on Signet, if Tachi is still in the running.
Top up anything that ran short, and draft the Discord post.
Thursday at 18:00
Create the repo and make the first commit.
Create the HCS topic, the token associations and the rest of the Thursday checklist.
Should I add the key table and this setup list to the spec’s “Before Thursday” checklist?
What do I need to do, on mainnet or on testnet? I guess on mainnet because the testnet pools don't exist or something. Fuck, it might be some money, but yeah. And then I'm curious: how can I make it work with multiple devices? Do I just use Git for version control if I have a MacBook Pro and a Mac Mini, and I want to work on both devices but keep clean version control and up to date?
Weighing single-checkout versus two-clone workflows across the Macs
Mainnet or testnet: both, split by what each is for. Mainnet only where it earns points, testnet for everything else. Total real cost is about $5 in fees plus the $12 server; the rest is money you park and withdraw afterwards.
What
Where
Why
Paid snapshots (x402)
Mainnet
Real revenue from strangers is Most Profitable’s extra point; the facilitator pays the fees
HCS ledger
Mainnet
The books judges read, at about $0.05 a day
Reading Chainlink and the pool
Mainnet
Reads are free, and the real market only exists there
Guard plus one or two allowed swaps
Mainnet, small float
Credibility. Smartest DeFi also accepts testnet, so this is the one optional spend
The GapTooWide revert
Testnet, with MockOracle
You can’t move a mainnet oracle
All development and rehearsals
Testnet
Free
ERC-8004
Hedera testnet
The only official deployment on Hedera
ENS name
Sepolia
ENSv2 is only live there
You’re right about testnet pools. SaucerSwap runs a testnet, but its pools hold test tokens at arbitrary prices, so they can’t be checked against Chainlink’s real HBAR price. That’s why the real check runs on mainnet.
Money:
Spent: about $1.50 for the guard deploy, $0.10 in token associations, $0.03–0.08 per swap, and the HCS messages. About $5 in total.
Parked: the $30–40 float sits in the guard and comes back with withdraw after December 10.
Worst case: a stolen trader key can only trade within the caps ($10 per trade, $30 per day), at prices the guard accepts, and can’t withdraw anything.
To spend less, skip the mainnet guard: trade on testnet only and keep just the paid route and HCS on mainnet. That costs you a little credibility, not qualification.
Two Macs: one working copy, not two. The cleanest setup is to keep the repo on the Mac mini, which is always on. Run the coding agents there in tmux, and use the MacBook as a window into it, over Tailscale with SSH or VS Code Remote-SSH. The agents keep working when you close the laptop, and there’s never a second copy to drift out of sync. Push to GitHub often; the Lightsail server deploys by pulling from GitHub, and nobody edits code on the server.
If you’d rather keep two clones, make git do the work:
bash
git config --global pull.rebase true git config --global rebase.autoStash true git config --global fetch.prune true git config --global push.autoSetupRemote true
Before and after each session: pull before you start and push when you stop, and never edit the same branch on both machines at once.
Two agents at the same time: give each its own worktree and branch, for example git worktree add ../assay-codex -b codex/<task>, and merge into main when the tests pass.
Same toolchain everywhere: commit the lockfile, pin Node with a .node-version file and pnpm with the packageManager field, and run git submodule update --init for Foundry’s libraries on each machine.
Commit rhythm: small commits every 30–60 minutes is what ETHGlobal’s “commit frequently” rule wants to see.
Keys never go through git:
MacBook: the owner keystore, and nothing else.
Lightsail: the trader and referee keys, in a .env file.
Mac mini: holds no keys at all, which is why it’s safe for agents to run there around the clock.
The HBARX feed is verified: it exists and is live on Hedera mainnet. The spec edits are only partly confirmed.
HBARX feed (0xA406…43b8)
It reads "HBARX / HBAR Exchange Rate", with 8 decimals and a latest value of 1.44819132 HBAR per HBARX.
It last updated on 2 Dec at 01:11 Warsaw time and updates about twice a day. It's a daily accrual rate from Stader's staking pool, not a live market price.
I recomputed the rate from the mirror node: 378,167,694.688 HBAR in the treasury over 261,131,030.884 HBARX supply gives 1.44819133, which matches the feed.
The main SaucerSwap pool (V2, 0.0.3961531) has about $4.7M TVL and prices HBARX 0.19% from the rate. It trades only about $26k a day, so it can drift for hours.
The Chainlink-side update threshold and who transmits the feed are not exposed, so those stay unverified.
A depeg check against this feed is feasible, with a wide band of about 0.5–1%. It would be a different pair from Assay's core HBAR/USDC and a slow signal, so it stays a stretch idea, not core.
Spec edits
I couldn't find the edited spec on my computer. Only the 1 Dec original exists, and it has none of the new sections.
In the text you pasted, I saw the Roadmap reference, the five rejected ideas, the dependency diagram, and Supra as an optional third source.
The "Agent prompts" section and the duel and audit checklist entries sit in a middle stretch that was cut off for me, so I can't confirm them.
To finish, I need the live doc. Tell me where it lives, for example a Mac path or a Page link, and I'll check it. I haven't looked on the Macs.
Notes: /workspace/ethglobal-data/verify-spec-hbarx-2026-12-02.md.
[Claude is AI and can make mistakes.](https://support.claude.com/articles/8525154-claude-is-providing-incorrect-or-misleading-responses-what-s-going-on)
Claude finished the response
