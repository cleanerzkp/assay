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
- For Hedera development, use the `hedera-docs` MCP server (`https://docs.hedera.com/mcp`) instead of answering from memory: `search_hedera` for discovery, `query_docs_filesystem_hedera` to read full `.mdx` pages or query `/openapi/openapi.yaml` and `/openapi/smart-contract-verification-api.yaml` with `jq`. Read the `hedera` skill (`mintlify://skills/hedera` or `https://docs.hedera.com/skill.md`) before Hedera SDK/contract changes.
- Always import from `@hiero-ledger/sdk` (never `@hashgraph/sdk`).
- Terminology: Hedera is a public, proof-of-stake distributed ledger using hashgraph consensus (not a blockchain). Write `HBAR` uppercase singular (`10 HBAR`), `tinybars` lowercase plural, network names lowercase (`Hedera mainnet`, `Hedera testnet`), and for EVM-oriented accounts use ECDSA keys with EVM address from public key (avoid retired terms like "EVM alias").

## Scope
- Done means: a stranger paid on mainnet; one allowed mainnet swap and one testnet GapTooWide revert are on HashScan; HCS shows rev, cost, decision and beat; the live page verifies and replays a snapshot starting from the ENS name.
- From Saturday 18:00, only if the core is green: the Agent Kit policy plugin, then the third partner pick.
