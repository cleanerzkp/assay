# Next Session Handoff — Cloudflare DNS, VPS Deploy, Testnet Revert & Mainnet Launch

**Workspace:** `/Users/kacper/Developer/web3/assay`
**Branch:** `main` (all core modules built, `tsc --noEmit` 0 errors, 69/69 Vitest + `fast-check` tests passing, 39/39 Foundry `prague` unit/fuzz/invariant tests passing, 0 `gitleaks` leaks)
**Recommended Model:** Gemini 4 Neon (XHigh) — with newly attached personal **`@[plugin:cloudflare]`** MCP server.

---

## Current Verified State

1. **Live Hedera Mainnet Day-0 Reads (2026-12-04 07:35 Warsaw):**
   - Chainlink `HBAR/USD` (`0xAF685FB45C12b92b5054ccb9313e135525F9b5d5`): `$0.04952600` (fresh)
   - Chainlink `USDC/USD` (`0x2b358642c7C37b6e400911e4FE41770424a7349F`): `$0.99976554` (fresh)
   - SaucerSwap V2 Pool `0.0.3964804`: 30m TWAP `$0.04930` (`meanTick=76168`), `slot0` `$0.04970` (`tick=76088`)
   - Supra Push Oracle V2 (`0xD02cc7a670047b6b012556A88e275c685d25e0c9`, pair `75`, 18 dec): `$0.049500` (live; 13-digit ms timestamp normalized)
   - Blocky402 `/supported`: `HTTP 200` (`hedera:mainnet`, `feePayer: 0.0.10571514`)
2. **Codebase Modules (All Tested & Committed on `main`):**
   - Snapshot Engine + EIP-712 + Historical Replay: `src/snapshot/`
   - Guard Contract + Mocks + Foundry Suite + `VERIFICATION.md`: `contracts/`
   - SQLite WAL Store + HCS Outbox + x402 v2 Server/Buyer + Stateless MCP (`POST /mcp`) + Hono App: `src/db/`, `src/hcs/`, `src/x402/`, `src/mcp/`, `src/server.ts`, `src/index.ts`
   - AI SDK v7 Clamped Agent Loop + Mandatory Mirror Node Dry-Run Guard Client: `src/agent/`, `src/guard/`
   - Sepolia ENSv2 Resolver/EAC Writer + Strict OKLCH Live Instrument UI + WebMCP: `src/ens/`, `src/web/`, `scripts/ens-setup-commands.ts`
   - Agent Verification Skill: `.agents/skills/verify-assay/SKILL.md`

---

## Provisioned Infrastructure & Public Testnet Addresses (Zero Secrets)

- **Lightsail VPS (`assay-prod`):** Frankfurt `eu-central-1a`, Ubuntu 24.04 LTS, Static IPv4 **`63.184.112.75`** (Firewall: TCP 22 restricted to home IP + Lightsail browser SSH, HTTP 80 & HTTPS 443 open)
- **Submission Deadline (CONFIRMED):** **Sun Dec 6, 2026 at 18:00 Warsaw** (target submit 16:00 Warsaw).
- **Domain (Personal Cloudflare):** **`assay.assayhbar.com`** (**LIVE over HTTPS behind Caddy** — `/health` HTTP 200, `/v1/preview/HBAR` returns `status: "ok"`, `reason: "OK"`, `/v1/integrity/HBAR` returns HTTP 402 requesting `0.01 USDC` on `hedera:mainnet`!)
- **Live Server Referee Address (Mainnet EIP-712 Signer):** `0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd`
- **Live Mainnet Trader Account:** `0.0.10976821` (`0xf27835b4e50c1e9bfddbb61e56e751eab81180a6`, HIP-904 `max_automatic_token_associations: -1` — ready to receive USDC immediately; current balance `1.573 HBAR`, top up to ~50 HBAR + 1 USDC Saturday morning)
- **Live Mainnet HCS Revenue Ledger Topic:** `0.0.10976874` (`https://hashscan.io/mainnet/topic/0.0.10976874`, immutable `admin_key: null`, `submit_key` = Trader `0.0.10976821`, wired to `/v1/ledger`)
- **Offline Overnight Dependencies Ready:** `@hashgraph/hedera-agent-kit` (`^4.2.0`) installed in `devDependencies` so an unattended overnight `/swarm` can build & test the Agent Kit v4 Policy Plugin + `assay_check` `BaseTool` completely offline inside the sandbox!
- **Public GitHub Repo:** `https://github.com/cleanerzkp/assay`
- **Hedera Docs MCP & Skills (All Local Agents):** `hedera-docs` MCP (`https://docs.hedera.com/mcp`) wired across Antigravity, Claude Code (`.mcp.json`), Cursor (`.cursor/mcp.json`), and Codex (`.codex/config.toml`); all 24 `hedera-dev/hedera-skills` + official `hedera` docs skill (`docs.hedera.com/skill.md`) installed globally (`~/.agents/skills/`) and repo-locally (`.agents/skills/`).
- **ENS CLI, Skills & MCP (All Local Agents):** `@ensdomains/cli` (`ens` v0.1.0) installed globally with 12 synced `ens-*` skills (`ens-get`, `ens-set`, `ens-whois`, `ens-resolver`, `ens-subname`, `ens-subregistry`, `ens-migrate`, etc.) and 22-tool `ens` MCP server wired across Antigravity, Claude Code, Claude Desktop, Codex, Cursor, and Gemini CLI. Use `context7` MCP (or `docs.ens.domains/llms.txt`) to verify ENSv2 and ENSIP-25/26/28/31 details live.
- **Testnet & Sepolia Public Addresses** (private keys stored locally ONLY in gitignored `.env.testnet`, `chmod 600`):
  - `TESTNET_OWNER_ADDRESS`: `0xAcE1853F7CDD7f158bA968E9679F46E46bde248C` (**100 HBAR funded on Hedera testnet**)
  - `TESTNET_TRADER_ADDRESS`: `0x8c3b2535637DaA604DF21842C4dAa39fB46eF218`
  - `TESTNET_REFEREE_ADDRESS`: `0x85f95B19e679CaD91c5Dd24e084cf40Eb763337d`

## Immediate Tasks for Next Session (With `@[plugin:cloudflare]` Active)

1. **Cloudflare DNS Setup (PERSONAL Cloudflare Account ONLY — NEVER Amplifi):**
   - Use `@[plugin:cloudflare]` MCP on zone **`assayhbar.com`** to create an **`A`** record:
     - Name: `@` (`assayhbar.com`)
     - Content: **`63.184.112.75`**
     - **CRITICAL: `proxied: false` (DNS-only / gray cloud)** so Caddy on Lightsail terminates Let's Encrypt HTTPS cleanly without Cloudflare proxy interference!
   - Do **NOT** create Cloudflare Workers or Pages (per `docs/planning/build-spec.md`).
2. **GitHub Public Repo & Push:**
   - Verify personal GitHub remote (`origin`) and push all 7 signed commits on `main` (public repo required by ETHGlobal).
3. **Lightsail VPS Deployment & Live x402 Paid Route:**
   - Configure `Caddyfile` with `assay.<chosen-domain>` -> `reverse_proxy assay:3000`.
   - Start Docker Compose (`docker-compose.yml`) with VPS `.env` (`chmod 600`; Trader & Referee keys ONLY — Owner key NEVER touches VPS).
   - Verify live endpoints: `GET /health`, `GET /v1/preview/HBAR`, `GET /v1/integrity/HBAR` (`402`), `GET /`, `POST /mcp`, `GET /.well-known/agent-card.json`.
   - Run 1 live USDC test purchase from Test Buyer + DM 3–4 ETHGlobal Discord teams to get an **external counterparty** mainnet x402 payment.
4. **Hedera Testnet `GapTooWide` Revert Demo (`contracts/script/TestnetGapRevertDemo.s.sol`):**
   - Deploy `AssayGuard` + `MockOracle` + `MockPool` + `MockRouter` on Hedera Testnet (`296`).
   - Run 1 allowed trade + shift `MockOracle` by 3% + capture the on-chain `GapTooWide` revert on HashScan.
5. **Friday Pre-Mainnet Adversarial Security Audit (`docs/planning/build-spec.md:621-639`):**
   - Run the dual-model adversarial audit on `AssayGuard.sol`, x402 replay protection, EIP-712 signer, and HCS outbox. Fix every Critical/High finding **before** deploying mainnet `AssayGuard` and depositing the `$30–$40` float.
   - Verify mainnet `AssayGuard` source on HashScan within 1 hour of deploy.
6. **Saturday Identity & Polish:**
   - Use the locally installed `ens` MCP/CLI (`ens-subname`, `ens-resolver`, `ens-set`, `ens-whois`) together with `tsx scripts/ens-setup-commands.ts` -> execute Owner unsigned calldata for Sepolia ENSv2 (`assay.<parent>.eth`, `referee.`, `trader.`, ENSIP-25/26/31 records, and EAC `grantSetterRoles` for `agent-status`). Verify ENSIP-25/26/28/31 via `context7` MCP (`docs.ens.domains/building-with-ai/`).
   - Register ERC-8004 NFT on Hedera Testnet (`0x8004A818BFB912233c491871b3d84c89A494BD9e`) pointing to `https://assay.<domain>/.well-known/erc8004-registration.json`.
   - Register HCS-14 via HOL Registry Broker.
   - Confirm exact Sunday submission cutoff on ETHGlobal Hacker Dashboard (**check whether 15:00 Warsaw [09:00 AM EST] or 18:00 Warsaw!**).
