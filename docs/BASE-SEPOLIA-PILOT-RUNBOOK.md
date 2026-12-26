# Base Sepolia (84532) Collectible Pilot Runbook (`MythsealCardsV1`)

> **Status:** `retired · 2026-12-10` (reference only — collectible issuance is a retired delivery objective per [AGENTS.md](../AGENTS.md) and [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) OW6; wallet and seal routes answer `503 WALLET_SEAL_DISABLED` unless `WALLET_SEAL_ENABLED="true"`, PR #102 / C17). The owner's 2026-12-26 for-profit decision ([ROADMAP](../ROADMAP.md#freely-chosen-game-direction)) did not say whether collectible issuance returns, so this status stays until he decides.
>
> **Scope:** Strictly **Web-only** (`mythseal.com`, adult-verified opt-in) on **Base Sepolia testnet (`chainId 84532`)**.  
> **Store Isolation:** Zero contract, wallet, or sealing code enters `hosting/public-assets.json` or `dist/` (`web` or `--target native` for iOS, Android, Steam).  
> **Zero Secrets Policy:** Never place private keys in `.env` or repo files; live testnet broadcast uses hardware signers or Foundry encrypted keystores (`--account <alias>`).

---

## 1. Local Anvil `chainId 84532` End-to-End Dry-Run Receipt

Verified via `node tools/verify-sepolia-dryrun.mjs`:

| Check | Observed Result |
| --- | --- |
| Mainnet (`8453`) guard in `tools/deploy-sepolia-plan.mjs` | **BLOCKED** (`Mainnet (8453) deployment is forbidden`) |
| Role separation (`ADMIN`, `GUARDIAN`, `ISSUER`, `PUBLISHER`) | **PASS** (4 distinct addresses; `AccessControlDefaultAdminRules` 24h delay) |
| Foundry script `DeployMythsealCardsV1.s.sol` broadcast (`84532`) | **PASS** (`pilot-sepolia-wukong-v1` cap `100`, `pilot-sepolia-guanyu-v1` cap `100`) |
| Store-policy guard on iOS/Android/Steam `linkWebWallet` / `sealAsset` | **BLOCKED** (`403 WEB_ONLY_SEAL_FORBIDDEN`) |
| Cross-platform T0 trade (`iOS -> Web`) → Web SIWE → One-Way Seal | **PASS** (`custody = 'sealed'`, permanently exited T0/mobile/Steam pools) |
| EIP-712 `MintClaim` (`viem` ↔ Solidity `hashMintClaim`) | **EXACT BYTE PARITY** (`mintWithAuthorization`: **`373,654` gas**, `tokenId = 1`) |
| Server-settled match → EIP-712 `GrowthCheckpoint` (ERC-4906) | **EXACT BYTE PARITY** (`publishCheckpoint`: **`82,392` gas**, `onChainXp = 15`, `MetadataUpdate` emitted) |

---

## 2. Reproducing the Zero-Secret Dry-Run Locally

```bash
# 1. Generate JSON deployment plan (zero keys, refuses mainnet 8453)
node tools/deploy-sepolia-plan.mjs \
  --admin 0x... \
  --guardian 0x... \
  --issuer 0x... \
  --publisher 0x...

# 2. Run full local Anvil Base Sepolia (84532) script + EIP-712 mint/checkpoint verification
node tools/verify-sepolia-dryrun.mjs
```

---

## 3. Live Base Sepolia Promotion Checklist (Owner Approval Required)

1. Provision 4 distinct addresses (hardware wallet / Safe multisig for `DEFAULT_ADMIN_ROLE` and `GUARDIAN_ROLE`; isolated KMS/HSM signers for `ISSUER_ROLE` and `PUBLISHER_ROLE`).
2. Fund only the deployer EOA with Base Sepolia testnet ETH (zero real-money value).
3. Run dry-run simulation first (omitting `--broadcast`):
   ```bash
   forge script --root contracts script/DeployMythsealCardsV1.s.sol:DeployMythsealCardsV1 \
     --rpc-url https://sepolia.base.org --chain-id 84532 --account <keystore-alias>
   ```
4. Broadcast + Basescan verify only after explicit owner approval (`--broadcast --verify`), record deployed address in `game_ledger.chain_checkpoints`, and keep the wallet and seal routes behind the server flag `WALLET_SEAL_ENABLED` (default off; C17). Collectible issuance is a retired objective (AGENTS.md; GAME-DESIGN-V070 OW6), so this runbook is kept for reference only.
