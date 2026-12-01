# Mythseal Solidity contracts & local EVM suite

Verified local toolchain:

- Foundry `forge`, `cast`, and `anvil`: **1.7.1**
- Solidity: **0.8.30**, pinned in `foundry.toml` (`evm_version = "cancun"`, `optimizer = true`, `optimizer_runs = 200`)
- OpenZeppelin Contracts: **5.6.1**, pinned in the root `package-lock.json` via explicit npm remapping

## Contracts

- **`src/MythsealCardsV1.sol`** — Phase 1 (Packet P2) non-proxy, immutable-cap ERC-721 collectible card core:
  - Constructor-sealed edition registry (`editionId`, `templateId`, `artManifestHash`, immutable `cap`, monotonic `mintedEver <= cap`).
  - Single-use EIP-712 signed issuance (`mintWithAuthorization`) supporting both EOA and ERC-1271 multisig signers, consuming `claimId` and `assetId` before `_safeMint` (`nonReentrant`).
  - Sequenced, hash-chained EIP-712 growth checkpoints (`publishCheckpoint`) emitting ERC-4906 `MetadataUpdate`.
  - Strict role separation (`AccessControlDefaultAdminRules` delayed admin handover, `ISSUER_ROLE`, `PUBLISHER_ROLE`, `GUARDIAN_ROLE` emergency pause + epoch bump). Holder-to-holder ERC-721 transfers remain unblocked even while issuance/checkpoints are paused and preserve full card identity/history.
  - Optional ERC-2981 royalty reporting capped at 500 bps (default 0 bps; no ERC-721C transfer lock).
- **`test/MythsealCardsV1.t.sol`** — Unit & fuzz invariant suite covering cap exhaustion, duplicate claim/asset rejection, role isolation, epoch revocation, ERC-1271 multisig signing, reverting & reentrant receivers, checkpoint rollback rejection, domain separation, and royalty ceilings.
- **`test/Toolkit.t.sol`** — Original local compiler/ERC-721 fixture (preserved).

## Commands

From the repository root:

```sh
npm ci
npm run test:contracts           # Forge unit & fuzz tests (local EVM only)
node tools/verify-collectible-anvil.mjs  # End-to-end local Anvil + viem + AuthoritativeLedger proof
```

No RPC keys, testnet/mainnet deployments, wallet secrets, or store-bundle assets are included. See [docs/COLLECTIBLE-PHASE1.md](../docs/COLLECTIBLE-PHASE1.md) for architecture, measured EVM gas, store isolation (Steam/iOS/Android untouched), and next-phase gates.
