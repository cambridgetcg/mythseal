# Phase 1 Collectible Ledger & Contract Prototype (Packets P1 + P2)

Status: `retired · 2026-12-10` (originally `2026-12-01`; collectible issuance is a retired delivery objective per [AGENTS.md](../AGENTS.md) and [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) OW6). The owner's 2026-12-26 for-profit decision ([ROADMAP](../ROADMAP.md#freely-chosen-game-direction)) did not say whether collectible issuance returns, so this status stays until he decides. The local contract/ledger prototype and tests stay in the repository for reference only; all wallet and sealing HTTP routes (`/api/v1/ledger/wallet/challenge`, `/wallet/link`, `/seal`) are off by default and answer `503 WALLET_SEAL_DISABLED` unless `WALLET_SEAL_ENABLED="true"` (PR #102, C17). Enabling them requires a separate owner decision. **Zero testnet/mainnet deployment, zero store-bundle exposure.**

Implements the first concrete engineering slice recommended in [BLOCKCHAIN-IMPLEMENTATION-PLAN.md](BLOCKCHAIN-IMPLEMENTATION-PLAN.md) and [TRADING-ROUTE-2026-10.md](TRADING-ROUTE-2026-10.md) while keeping the `v0.6.1` store lanes (**iOS App Store**, **Google Play**, and **Steam**) strictly isolated and pure offline.

## Store Isolation Guarantee

- `tools/build.mjs` builds `dist/` from an explicit allowlist (`hosting/public-assets.json`).
- **Zero files** from `contracts/` or `server/` enter either `dist/` (web) or `dist/` (`--target native` for iOS, Android, and Steam).
- Enforced automatically by `tests/collectible-ledger.test.mjs` (`store isolation: native iOS/Android/Steam build ships zero contract, wallet, or server collectible modules`).
- Steam's blockchain/NFT prohibition, Apple App Review 3.1.1 / 2.5.19, and Google Play's Blockchain Content policy remain 100% undisturbed for all store binaries.

## Delivered Components

| Component | Path | Responsibility |
| --- | --- | --- |
| Non-proxy ERC-721 core | [`contracts/src/MythsealCardsV1.sol`](../contracts/src/MythsealCardsV1.sol) | Immutable constructor-sealed edition caps (`mintedEver <= cap`), single-use EIP-712 `MintClaim` (`claimId` + `assetId`), sequenced hash-chained `GrowthCheckpoint` + ERC-4906 `MetadataUpdate`, ERC-1271 multisig verification, `AccessControlDefaultAdminRules` + Guardian pause/epoch revocation, ERC-2981 (≤ 5% cap, default 0). Runtime size: `16,180 B` (`8,396 B` under EIP-170). |
| Contract invariant & fuzz suite | [`contracts/test/MythsealCardsV1.t.sol`](../contracts/test/MythsealCardsV1.t.sol) | 8 targeted + 256-run fuzz tests covering cap exhaustion, duplicate claims/assets, relayer URI swap, role isolation, epoch revocation, ERC-1271 signers, reverting/reentrant receivers, checkpoint rollback, domain separation, and royalty ceilings. |
| Canonical EIP-712 / SIWE / metadata protocol | [`server/collectible-protocol.mjs`](../server/collectible-protocol.mjs) | Byte-for-byte `viem` EIP-712 schemas matching `MythsealCardsV1`, deterministic hash chaining (`computeGenesisDigest`, `computeCheckpointDigest`), self-CID-free canonical metadata builder, and EIP-4361 SIWE wallet-linking verifier. |
| Authoritative ledger, T0 trading & reorg-safe indexer | [`server/authoritative-ledger.mjs`](../server/authoritative-ledger.mjs) | Server-settled 4-round battles reusing `engine.mjs`, fail-closed untrusted local-save rejection, idempotent receipts (`409` on payload conflict), T0 off-chain P2P earned-coin trading (self-trade blocked, exact `assetId`/XP/provenance preserved, coins & cards conserved), one-way opt-in `Seal to Chain` (`owned -> sealed`, cap reservation), and `ChainOwnershipIndex` (provisional vs finalized, reorg rollback/replay, finalized conflict halt, battle-vs-transfer race reward voiding). |
| Ledger & isolation test suite | [`tests/collectible-ledger.test.mjs`](../tests/collectible-ledger.test.mjs) | Deterministic Node tests covering every P1, T0/M3, SIWE, Seal, reorg, race-void, and native store-isolation invariant. |
| Live Anvil EVM E2E verifier | [`tools/verify-collectible-anvil.mjs`](../tools/verify-collectible-anvil.mjs) | Deploys `MythsealCardsV1` onto ephemeral local Anvil (`chainId 84532`), verifies exact `viem` ↔ Solidity EIP-712 digest parity, executes real mint → battle → ERC-4906 checkpoint → ERC-721 transfer → index update. |

## Measured Local EVM Gas (Solc 0.8.30, optimizer=200, Cancun)

Measured via `node tools/verify-collectible-anvil.mjs` (replacing the unmeasured assumptions noted in [TRADING-ROUTE-2026-10.md](TRADING-ROUTE-2026-10.md#L389)):

| Operation | Measured Gas |
| --- | ---: |
| `mintWithAuthorization` (first cold mint in edition) | `373,546` |
| `publishCheckpoint` (sequenced XP + URI + ERC-4906) | `87,860` |
| `transferFrom` (holder-to-holder ERC-721 transfer) | `55,116` |

## Remaining Gates Before Next Phases

1. **Postgres persistence adapter (`T0` production Web):** Back `AuthoritativeLedger` with a dedicated least-privilege `game_api` Postgres role + SQL migration (`supabase/migrations/`) outside `anon`/`authenticated` RLS (keeping `private_backup.journeys` untouched).
2. **Base Sepolia testnet pilot (`T1`):** Owner confirmation of pilot edition IDs/caps + testnet relayer/issuer/publisher key separation + dual-pin IPFS storage (no real value).
3. **Web mainnet Seal & Transfer (`T2`):** UK solicitor sign-off (Gambling Act s6 conversion chain, FCA MLR Reg 14A, HMRC CARF), independent smart-contract security review, adult age verification, and US geo-block until US counsel clears.
