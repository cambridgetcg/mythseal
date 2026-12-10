# Mythseal Per-Card XP, Leveling & Trade State Preservation Design

**Status:** Design Specification (`neon-android`, 2026-12-03). **Updated 2026-12-10 (C16, Decisions 3 (b) & 17 (c)):** offline Card Passport display fields (`lifetimeXp`, `clutchWins`, `temperament`, `ribbons`) are live in `collection.mjs` (`v0.6.1`). Server-side Card Passport trade rules (`×1.5` traded XP boost, holder bond, and Realm Obedience cap) are **deferred** under Decision 17 (c) ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)): `settleMatch` settles XP and coins only (not ribbons) and server match routes stay off behind `SERVER_MATCHES_ENABLED` (PR #102); no online PvP exists; the Ring-2 label is retired; and the ledger SQL is quarantined in `supabase/ledger-migrations/` (not `supabase/migrations/`).

**Scope:** Pokémon-inspired individual-item progression (`每張卡皆為獨一無二之同行者`), battle XP, veteran Mastery Ranks, Battle Ribbons (`戰印`), Holder Bond (`默契`), Realm Obedience Sync (`印階同步`), and database/cryptographic state preservation across P2P trading and optional Web collectible sealing (collectible sealing is retired per OW6 and gated off behind `WALLET_SEAL_ENABLED`, PR #102).

---

## 1. Design Philosophy: Why Every Card Copy Should Feel Like a Living Companion

In Pokémon, two Pikachus of the same species are never interchangeable commodities — each carries its own **Original Trainer (`OT`)**, **met location**, **nature**, **level & earned XP**, **earned ribbons**, and **personal friendship**. Even after being traded across platforms to a new trainer, its history remains intact while the new trainer forms their own relationship with it.

Mythseal already treats every card copy as a distinct entity (`card-000001` offline; `ms-asset-000001` authoritative server ledger; `tokenId` on `MythsealCardsV1.sol`). This specification deepens that foundation into a **zero-pay-to-win, high-attachment, trade-safe progression architecture** rooted in East Asian collectible culture (**同行記 · Card Passport**):

1. **Zero Pay-to-Win Ceiling:** Combat power strictly caps at **Lv.5 (`700` effective XP, `[+2 Power, +2 Damage]` in Expedition)** and normalizes to **Lv.1 in Competitive PvP Arena**. All post-cap growth (`lifetimeXp`, Mastery Ranks, Ribbons, Lineage) is pure collector prestige and living biography.
2. **Every Trade Enriches — Never Erases — History:** Trading a card via Fixed-Price Stall, Direct Barter, Want Order, Friend Trade Code, or Web Collectible Seal preserves 100% of its **Birth DNA** and **Living History**, appends the outgoing holder to `ownerHistory[]`, and can even stamp unique journey ribbons.
3. **Trading Incentives Without Farming Exploits:** Borrowing Pokémon's **1.5× Traded XP Boost (`異主同行加成`)**, **Friendship Reset (`默契重修`)**, and **Gym Badge Obedience Cap (`印階同步`)** creates genuine demand for Lv.1–Lv.4 partner swaps while mathematically preventing circular XP-boost loops and early-campaign power bypass.

---

## 2. Three-Bucket Card State Partition (Trade Preservation Contract)

Every authoritative card copy (`game_ledger.card_assets`) is partitioned into three strict state buckets so every trade, escrow, expiry, and on-chain checkpoint behaves predictably:

### Bucket 1 — Birth DNA (`Immutable Forever`)
Set once at mint/grant time, committed inside `genesisDigest`, and locked by PostgreSQL trigger (`game_ledger.enforce_card_passport_invariants()`):

| Field | Format | Description |
|---|---|---|
| `assetId` | `ms-asset-000001` | Permanent global copy identifier |
| `templateId` | `wukong`, `baigu`, … | Canonical character ID |
| `printingId` | `wx01-005-aa1`, … | Immutable edition & visual treatment (`base`/`aa`/`leader`/`ink`/`treasure`) |
| `origin` | Text (`<=80` chars) | Met location / provenance event (e.g., `西行續卷 · 火焰山三連戰`) |
| `originalOwnerId` / `originalOwnerHandle` | UUID / Handle | **Original Trainer (`原主 OT`)** — never changes even after 10 trades |
| `birthPlatform` | `web`/`ios`/`android`/`steam` | Platform where this card first entered the world |
| `temperament` | `剛猛` · `沉靜` · `靈巧` · `玄妙` · `仁厚` · `孤傲` | **靈韻 (Card Temperament)** — deterministic hash of `assetId + templateId`, flavor/personality stamp (no RNG combat stat roll, zero P2W) |

### Bucket 2 — Living History (`Monotonic Forever · 100% Preserved on Trade`)
Never decreases and never resets on trade, escrow, cancellation, or ERC-721 transfer. Enforced at the PostgreSQL engine level:

| Field | Rule | Description |
|---|---|---|
| `xp` | `0..700` (monotonic) | Effective leveling XP (`0 / 80 / 200 / 400 / 700` → Lv.1..5) |
| `level` | `1..5` (monotonic) | Derived strictly from `xp` (`getInstanceLevel(xp)`) |
| `lifetimeXp` | `>= xp`, uncapped (monotonic) | Veteran career XP continuing past Lv.5; drives **Mastery Rank (`圓滿·N重`)** = `1 + floor((lifetimeXp - 700) / 500)` |
| `appearances` / `wins` / `clutchWins` | Monotonic counters | Lifetime battles played, wins, and dramatic clutch victories (`≤3 HP` or Round 4 reversal) |
| `ribbons[]` | Monotonic set union | Permanent **Battle & Journey Marks (`戰印 / 勳章`)** — once stamped, can never be stripped |
| `epithet` | Optional Lv.5 title | Collector mastery seal title unlocked at Lv.5 |
| `tradeCount` | Monotonic integer | Total verified P2P transfers completed |
| `ownerHistory[]` | Append-only JSON array | Compact lineage of past owners (`handle`, `platform`, `tradeKind`, `levelAtTransfer`, `winsAtTransfer`, `at`) |
| `stateDigest` | 64-hex SHA-256 | Canonical commitment over Bucket 1 + Bucket 2 (independent of holder-scoped flags), verifiable before & after every trade |

### Bucket 3 — Holder-Scoped State (`Intentionally Reset / Re-Evaluated on Trade`)

| Field | Behavior on Trade | Why |
|---|---|---|
| `bond` (`默契`, `0..100`) | **Resets to `25`** on Friend Trade Code (`MS-XXXX-XXXX`), **`10`** on open Stall/Barter/Want | Mirrors Pokémon Friendship: every new owner builds their own bond with the card through battles (`+6` win / `+3` play); Friend Code swaps start warmer (`25`) to reward social trades. |
| `isTradedCard` (`ownerId !== originalOwnerId`) | Dynamically evaluated | Activates **1.5× Traded XP Boost (`異主同行加成`)** when raised by someone other than Original Owner; reverts to `1.0×` if returned to OT (prevents circular bounce-farming!). |
| `effectiveExpeditionLevel` | `min(card.level, playerRealmCap)` | **Realm Obedience Sync (`印階同步`)**: mirrors Pokémon Gym Badges. A traded Lv.5 card keeps `level=5, xp=700` intact in Passport/Storage, while syncing combat bonus to the holder's cleared Expedition chapter (`Ch.1 → Lv.2`, `Ch.2 → Lv.3`, `Ch.3 → Lv.4`, `Ch.4+ → Lv.5`). *(C16 / Decision 17 (c) note: no server-authoritative campaign chapter progression exists yet; `GET /api/v1/ledger/market/assets/:id/passport` reads `?chapters=` from the client query parameter, and trade-state enforcement is deferred.)* |
| `locked`, `forTrade`, `archived`, `activeDeck` | Cleared on transfer | Prevents stale buyer locks/showcase pointers; `24h` `tradeLockUntil` cooldown starts (immediately playable in battles). |

---

## 3. Pokémon-Style Action-Aware Battle XP Formula

Only cards **actually played** during the 4-round match earn XP (unplayed deck cards stay unchanged):

```text
baseModeXp:
  expedition -> 20 (win) | 12 (draw / loss)
  arena      -> 12 (win) |  8 (draw / loss)
  practice   ->  0 (tracks usage history only)

actionBonus (when mode !== 'practice'):
  roundWinBonus = clamp(roundsWonByCard, 0, 4) * 6
  clutchBonus   = clutchWin ? 8 : 0

tradedMultiplier = (ownerId !== originalOwnerId) ? 1.5 : 1.0

gainedXp     = Math.round((baseModeXp + roundWinBonus + clutchBonus) * tradedMultiplier)
newLifetime  = asset.lifetimeXp + gainedXp
newXp        = Math.min(700, asset.xp + gainedXp)
newLevel     = getInstanceLevel(newXp)
newBond      = Math.min(100, asset.bond + (won ? 6 : 3))
```

### Example Progression Pace
- **Original Owner (`1.0×`):** Winning an Expedition where Wukong wins 1 round = `20 + 6 = 26 XP` (~27 wins to Lv.5; ~18 wins if winning 2 rounds/clutch).
- **Traded Partner (`1.5×`):** Receiving a Lv.1 Wukong from a friend on Steam and playing it on iOS = `round(26 × 1.5) = 39 XP` (~18 wins to Lv.5), giving traded cards an unmistakable Pokémon-like "fast-growing outsider companion" feel!
- **Veteran Post-Cap (`lifetimeXp > 700`):** Every `+500 XP` past `700` raises the card's cosmetic **Mastery Rank (`圓滿·一重`, `圓滿·二重`, …)** without adding any combat stat beyond Lv.5 (`[+2, +2]`).

---

## 4. Eight Permanent Battle & Journey Ribbons (`戰印 / 勳章`)

| Ribbon ID | Display Name | Trigger Condition | Trade Behavior |
|---|---|---|---|
| `orig-master` | **原主親育** | Reached Lv.5 (`700 XP`) while held by `originalOwnerId` | Permanently preserved after any later trade |
| `lv5-perfected` | **百煉圓滿** | Reached Lv.5 (`700 XP`) under any holder | Permanently preserved |
| `veteran-10` | **十勝老將** | Reached `10` authoritative battle wins | Permanently preserved |
| `legend-50` | **百戰傳奇** | Reached `50` authoritative battle wins | Permanently preserved |
| `clutch-hero` | **絕境逆轉** | Won a match via clutch comeback (`≤3 HP` or R4 reversal) | Permanently preserved |
| `fire-mountain-victor` | **火獄凱旋** | Cleared the Fire Mountain expedition milestone | Permanently preserved |
| `oathbound-traveler` | **結契旅伴** | Traded via `0%`-fee Friend Trade Code (`MS-XXXX-XXXX`) | Stamped atomically on transfer; preserved forever |
| `cross-realm-voyager` | **跨界行者** | Traded across two distinct platforms (`sellerPlatform !== buyerPlatform`) | Stamped atomically on transfer; preserved forever |

---

## 5. Multi-Layer State Preservation Guarantees (T0 Postgres ↔ Client ↔ T1/T2 On-Chain)

1. **PostgreSQL 17 Engine Enforcement (`20261203093000_card_passport_pokemon_state.sql`):**
   - `BEFORE INSERT` automatically populates `original_owner_id`, `birth_platform`, deterministic `temperament`, and `lifetime_xp >= xp`.
   - `BEFORE UPDATE` (`game_ledger.enforce_card_passport_invariants()`) **rejects** any attempt to mutate `original_owner_id`/`birth_platform`/`temperament`, lower `xp`/`lifetime_xp`/`level`/`appearances`/`wins`/`clutch_wins`/`trade_count`, or drop any existing ribbon from `ribbons[]`.
2. **Atomic Escrow & Transfer Safety:**
   - Listing (`owned → listed`), Barter (`owned → escrowed`), Cancellation, and Expiry Sweep **never touch** Birth DNA or Living History (`stateDigest` is bit-for-bit identical before listing and after cancellation/expiry).
   - Completing a Stall Buy, Direct Barter, Want Order, or Friend Trade Code executes inside a single `BEGIN`/`COMMIT` transaction with canonical lock ordering, preserving all Bucket 1 + Bucket 2 state, appending `ownerHistory[]`, incrementing `tradeCount`, stamping journey ribbons, resetting `bond`, and recomputing `stateDigest`.
3. **Web Collectible Sealing (`MythsealCardsV1.sol`, Web-Only):**
   - `GrowthCheckpoint` commits `xp`, `level`, and `checkpointDigest` referencing the IPFS Card Passport metadata (which includes `originalOwnerHandle`, `birthPlatform`, `temperament`, `lifetimeXp`, `masteryRank`, `ribbons`, `tradeCount`, and `stateDigest`).
   - Standard ERC-721 `transferFrom` never modifies `CardRecord`, preserving 100% of a card's identity and history on-chain.

---

## 6. Cross-Pod Governance & v0.7 Client Adoption Roadmap

- **Ring 1 Store Isolation Preserved:** This PR stays strictly inside `neon-android`'s exclusive lane (`docs/`, `supabase/migrations/`, `market-core.mjs`, `server/`, `market-proto.*`, `tests/`), adding **`0 B`** to Ring 1 `dist/` web/native builds.
- **Sacred Rules Core Proposal (`v0.7`):** Harmonizing optional offline-client fields (`temperament`, `lifetimeXp`, `ribbons`, `Realm Obedience Cap` display) into `collection.mjs`, `progression.mjs`, and `engine.mjs` goes through Tier-2 `collab_propose` for `mythseal-steam` (Rules Core), `orchard-ios` (Backpack/Passport UI), and `mythseal-art` (Ribbon & Yin-Ni Seal visuals) peer `accept` per `docs/STUDIO-GOVERNANCE.md` §3.2.
