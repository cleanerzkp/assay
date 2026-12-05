# AGENTS.md: Assay

Hedera agent that sells a signed price-integrity snapshot over x402 and trades HBAR/USDC on SaucerSwap through a guard contract that reverts when its sources disagree. ETHGlobal Agentic Markets: submit by Sun Dec 6 16:00 Warsaw (confirmed hard cutoff Sun Dec 6 18:00 Warsaw).

Before committing run `pnpm verify` (typecheck, vitest, forge, gitleaks). `pnpm check:day0` re-checks live mainnet reads (network, no keys).

## Rules
- The owner key never touches the server; only the trader and referee keys, in the server `.env` (chmod 600).
- Never write keys, seed phrases, API keys, `.env` contents or personal IPs into commit messages, docs or prompt logs.
- Don't depend on QuoterV2 0.0.3949424; it is throttled on free infrastructure.
- Never use the old Hashport WETH[hts] token.
- Commit small and often. Log each major AI-assisted session with `pnpm log:prompt` (ETHGlobal disclosure) and commit it with the work.

## Hedera Documentation & Terminology
- For Hedera development, use the `hedera-docs` MCP server (`https://docs.hedera.com/mcp`, wired across Antigravity, Claude Code, Cursor, and Codex) instead of answering from memory: `search_hedera` for discovery, `query_docs_filesystem_hedera` to read full `.mdx` pages or query `/openapi/openapi.yaml` and `/openapi/smart-contract-verification-api.yaml` with `jq`. Read the global `hedera` skill (`~/.agents/skills/hedera/SKILL.md` / `https://docs.hedera.com/skill.md`) and the 24 installed `hedera-dev/hedera-skills` (`.agents/skills/` and global `~/.agents/skills/`: `x402-payments`, `hts-system-contract`, `hss-system-contract`, `chainlink-data-feeds`, `supra-push-oracle`, `agent-kit-plugin`, `hedera-policy-creation`, `hedera-hook-creation`, `hedera-agent-kit-v4-migration`, etc.) before Hedera SDK/contract/Agent Kit changes.
- Always import from `@hiero-ledger/sdk` (never `@hashgraph/sdk`).
- Terminology: Hedera is a public, proof-of-stake distributed ledger using hashgraph consensus (not a blockchain). Write `HBAR` uppercase singular (`10 HBAR`), `tinybars` lowercase plural, network names lowercase (`Hedera mainnet`, `Hedera testnet`), and for EVM-oriented accounts use ECDSA keys with EVM address from public key (avoid retired terms like "EVM alias").

## ENS & ENSv2 Tooling
- For ENS/ENSv2 lookups, subnames, resolvers, and unsigned `{to, data, value}` Owner calldata, use the locally installed `ens` MCP server (22 tools: `whois`, `get_address`, `get_text`, `subname_create`, `resolver_deploy`, `resolver_set`, `subregistry_deploy`, `set_text`, `set_batch`, `migrate`, etc.), the `ens` CLI (`@ensdomains/cli`), and its 12 global `ens-*` skills (`ens-get`, `ens-set`, `ens-whois`, `ens-resolver`, `ens-subname`, `ens-subregistry`, `ens-migrate`, etc.) instead of hand-building ABI calls from memory.
- For ENSv2 and ENSIP specs (`ENSIP-25` agent-registration, `ENSIP-26` agent text records, `ENSIP-28` name-owned accounts, `ENSIP-31` payment preferences), query live ENS docs via the `context7` MCP server or `https://docs.ens.domains/llms.txt` (`docs.ens.domains/building-with-ai/`).

## Scope
- Done means: a stranger paid on mainnet; one allowed mainnet swap and one testnet GapTooWide revert are on HashScan; HCS shows rev, cost, decision and beat; the live page verifies and replays a snapshot starting from the ENS name.
- From Saturday 18:00, only if the core is green: the Agent Kit policy plugin, then the third partner pick.
