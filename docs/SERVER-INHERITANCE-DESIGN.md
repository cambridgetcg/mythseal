# Server 同名傳承 Design Proposal (Trading Post Duplicate & Coin Sink)

> **Status:** `proposal · 2026-12-11` (`agent-proposed · awaiting owner approval`).
> **Context:** On 2026-12-11 the owner chose **"Server 同名傳承 (Recommended)"** for the Trading Post sink: it targets **`v0.7.x` before roughly day 45 after the Trading Post opens**, and requires an owner-approved design before any code or SQL migration is implemented. Nothing in this document is built, migrated, or deployed.
> **Related records:** [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) (§3, §5, §11 C15, §12 Decisions 4, 16, 17, 18), [MARKET-ECONOMY-REPORT.md](MARKET-ECONOMY-REPORT.md) (§0, §0.4, §0.5), [DESIGN.md](DESIGN.md#同名傳承--local-2026-09-22), [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md), [CARD-PROGRESSION-AND-TRADING-STATE.md](CARD-PROGRESSION-AND-TRADING-STATE.md), [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md).

---

## 1. Problem Statement & Economic Motivation

The 2026-12-10 economy rerun ([MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18)) established two structural sinks missing from T0 under the owner's final daily claim (**100 集市金幣 + 3 distinct base characters per UTC day**, Decision 4 (c)) and the standing 5% trading fee (Decision 18 (a)):

1. **Base-card demand saturates around day 60.** With 3 base cards per claim across 39 characters (70% active days ≈ 63 cards / 30 days), 98.4% of day-0 joiners own all 39 characters by day 60. Honest stall sales collapse from `149` (month 1) → `118` (month 2) → `2` (month 3), leaving ~`158.8` spare duplicate copies per active player by day 90.
2. **集市金幣 accumulates with almost no drain.** Honest players hold ~`5,914` coins by day 90, while the 5% fee burns only **`1.4%`** of minted coins (`1.0%` without the sybil farm).

**Goal:** Introduce **Server 同名傳承** inside the authoritative Trading Post ledger (`game_ledger`) before day ~45 so players can permanently consume duplicate server base copies of a character **plus a burned 集市金幣 fee** to level an owned server copy of the same character — extending organic base-card demand past day 180 and draining surplus coins without inventing a new progression curve or violating Mythseal's zero-pay-to-win boundary.

---

## 2. Core Gameplay Rules & Decision 16 (a) Alignment

Under **Decision 16 (a)**, one card uses one progression schedule everywhere. Server 同名傳承 reuses the exact XP curve, material cap, and copy-protection contract already live offline in [`inheritance.mjs`](../inheritance.mjs) and [`collection.mjs`](../collection.mjs), adding a burned **集市金幣** fee specific to the Trading Post economy.

### 2.1 Parity with Offline 同名傳承 (`inheritance.mjs`)

| Rule | Offline (`inheritance.mjs`) | Proposed Server 同名傳承 |
|---|---|---|
| XP thresholds & cap | `0 / 80 / 200 / 400 / 700` (Lv.1–Lv.5), `MAX_CARD_XP = 700` | Identical (`card_assets.xp` `0..700`, `level` `1..5`) |
| XP per consumed material | `80 + material.xp` | Identical (`80 + material.xp`) |
| Max materials per commit | `9` (`ceil(700 / 80)`) | Identical (`1..9` per commit) |
| Redundant-material rejection | Rejected if removing any material still reaches `700 XP` | Identical (fail-closed `400 INHERIT_REDUNDANT_MATERIAL`) |
| Overflow past `700 XP` | Shown in preview, discarded (`afterXP = 700`) | Identical (`after_xp = 700`; `gained_xp = after_xp - before_xp`; `lifetime_xp` advances by `gained_xp` only — see §7 Q3) |
| Target printing treatment | Any (`base`, `aa`, `leader`, `ink`, `treasure`) | Identical (any owned printing of the same `template_id`) |
| Material printing treatment | `base` only (`aa`/`leader`/`ink`/`treasure` always protected) | Identical (enforced via `getPrintForCard(template_id, printing_id).treatment === 'base'`) |
| Selection & confirmation | Explicit player selection + preview quote revalidated on commit | Identical (two-step preview + `quoteDigest` revalidation inside SQL `FOR UPDATE` tx) |
| Coin cost | `0` coins (offline has packs, paid training, NPC shop sinks) | **Burned 集市金幣 fee (`F × materialCount`)** — see §3 |

### 2.2 Copy Eligibility & Protections

All checks are enforced server-side inside the authoritative transaction; client checks are display-only.

**Receiving target (`targetAssetId`):**
- Must exist in `game_ledger.card_assets`, belong to `actor`, and have `custody = 'owned'` (never `listed`, `escrowed`, `in_match`, `sealed`, or `consumed`).
- Must not appear in `game_ledger.match_asset_locks`.
- Must have `xp < 700` (`level < 5`).
- **May** be in `accounts.active_deck_asset_ids` (including starter-roster copies) and **may** be inside its 24 h `trade_lock_until` window — matching offline `inheritance.mjs`, where saved-deck copies can receive inheritance while out of a match. Existing `trade_lock_until` is preserved unchanged.
- Target retains its `asset_id`, `printing_id`, Birth DNA (`original_owner_id`, `original_owner_handle`, `birth_platform`, `temperament`), and Living History (`appearances`, `wins`, `clutch_wins`, `trade_count`, `ribbons`, `owner_history`), satisfying `game_ledger.enforce_card_passport_invariants()`.

**Consumed materials (`materialAssetIds`, 1–9 distinct IDs):**
- Each must exist in `game_ledger.card_assets`, belong to `actor`, share `template_id` with the target, and differ from `targetAssetId`.
- Must have `treatment === 'base'` (`aa`, `leader`, `ink`, `treasure` are always rejected with `400 INHERIT_SPECIAL_PRINT_PROTECTED`).
- Must have `custody = 'owned'` (never `listed`, `escrowed`, `in_match`, `sealed`, or `consumed`) and no row in `game_ledger.match_asset_locks`.
- Must **not** be in `accounts.active_deck_asset_ids`.
- **Starter copies (`origin = 'server-starter'`):** Recommended protected from consumption (may receive inheritance, never be consumed as materials, matching their non-tradable status in T0; see §7 Q2).
- **Recently traded copies (`trade_lock_until > now()`):** **Allowed** as materials. Destroying a duplicate bought on the Trading Post is a core intended sink path and cannot be abused for wash-trading because the copy is permanently consumed.

### 2.3 Zero Pay-to-Win & Deferred Passport Rules (Decision 17 (c))

- Combat power remains capped at **Lv.5 (`700 XP`)** (Expedition bonus only; Competitive Arena remains normalized to Lv.1).
- Server Card Passport trade rules (`×1.5` traded XP boost, holder bond, Realm Obedience cap, and automatic server ribbons) stay **deferred** under Decision 17 (c). Inheritance does **not** apply a `1.5×` traded-card multiplier to `80 + material.xp`, does **not** alter `bond`, and does **not** stamp `orig-master` / `lv5-perfected` ribbons unless the owner later enables server ribbons.
- Offline `shanhai.profile.v5` saves and offline 金幣 remain strictly separate from `game_ledger` copies and 集市金幣; offline copies never convert.

---

## 3. Coin Fee & Duplicate Sink Model

### 3.1 Duplicate Card Demand Extension

At the owner's daily claim (`100` coins + `3` base cards/day; 70% active days ≈ `63` cards and `2,100` coins per 30 days):
- Reaching Lv.5 from Lv.1 (`0 XP`) via inheritance alone requires **`9` Lv.1 base duplicates** (`9 × 80 = 720 ≥ 700 XP`).
- Maxing all **39 characters** consumes **`39 × 9 = 351` duplicate base copies** on top of the `39` base targets (`390` copies total).
- At `63` cards / 30 days, organic base-card demand extends from **~60 days** (1 copy of each character) to **~186 days (~6 months)** per active player, turning post-day-45 duplicate gluts into sustained character-specific Trading Post demand (players trade surplus characters for copies of characters they are raising).

### 3.2 Recommended Fee Structure: Split-Invariant Per-Material Fee (`F`)

Charging a flat coin fee **`F` per consumed material** (`feeCoins = F × materialCount`) has three critical properties:

1. **Zero batch-splitting or chain-feeding arbitrage:** Whether a player feeds 4 Lv.1 copies in one batch (`4F`), in four separate 1-copy commits (`4 × F`), or chains 3 copies into an intermediate copy (`3F`) and feeds that copy (`+1F` = `4F` for `320 XP`), every base card destroyed anywhere in the inheritance tree burns **exactly `F` coins**.
2. **Matches the daily claim ratio (`100 coins : 3 cards` = `33.3 coins / card`):** A single number scales cleanly against the faucet.
3. **Clear player UI:** One line in the preview modal (`每張素材 {F} 集市金幣 · 共 {N × F} 集市金幣`).

| Candidate `F` (coins / material) | Cost per Lv.1 → Lv.5 card (9 mats) | Total cost for all 39 characters (351 mats) | Daily burn at 3 mats / claim day | Share of `100`-coin daily claim burned | Net coin liquidity left per claim day | Assessment |
|---:|---:|---:|---:|---:|---:|---|
| `20` | `180` | `7,020` | `60` | `60%` | `+40` | Gentle sink; coins still accumulate steadily (~`+840`/mo) |
| **`25` (Recommended)** | **`225`** | **`8,775`** | **`75`** | **`75%`** | **`+25`** | **Balanced:** drains 3/4 of minted coins while leaving ~`+525`/mo for stall buys & 5% fees |
| `30` | `270` | `10,530` | `90` | `90%` | `+10` | Tight sink; leaves slim trade liquidity without selling cards |
| `50` | `450` | `17,550` | `150` | `150%` | `-50` | Coin-starved; forces players to leave 1 of every 3 daily cards un-inherited unless selling |

> **Pre-enable simulation gate:** Before flipping `SERVER_INHERITANCE_ENABLED="true"`, extend `tools/simulate-market-economy.mjs` with an inheritance-seeking agent profile and run a 90-day and 180-day comparison across `F ∈ {0, 20, 25, 30, 50}` to verify honest stall liquidity, median base-card price stability, and day-90/day-180 honest coin balances.

### 3.3 Sybil & Market-Integrity Interaction

- Under the owner's 2026-12-11 sybil stance (**"Open as built, and watch"**), inheritance is strictly **net-deflationary**: it creates zero coins and zero cards.
- A multi-account farm can still funnel claimed duplicates to a main account via barter to level cards faster, but combat stats cap at Lv.5 (Expedition only) and every farm inheritance destroys both the farm's coins and cards permanently.
- **Account age & region rules:**
  - **24 h account age (`TRADE_ACCOUNT_TOO_NEW`):** Not required for self-inheritance (no assets cross account boundaries; listing or trading the resulting card remains gated by the Postgres 24 h triggers in `20261209230000_trading_rules_v070.sql`).
  - **EU/EEA `REGION_HOLD`:** Recommended enforced identically to `POST /api/v1/ledger/daily-claim` (`451 REGION_HOLD`) while EU/EEA Trading Post writes are held (see §7 Q4).
- **Reference price note:** `market_trade_history` already records `card_level` and `card_xp`, while `getReferenceBand()` currently aggregates by `(template_id, treatment)`. If Lv.5 base sales later diverge significantly from Lv.1 base sales, level-banded reference queries can follow in a small read-only update without changing trade history schema.

---

## 4. Authoritative Ledger & PostgreSQL 17 Architecture

All schema changes belong in a new quarantined migration under `supabase/ledger-migrations/` (never `supabase/migrations/` until LG10 promotion), owned by `game_ledger` with RLS enabled and least-privilege grants to `game_api` (and inherited by `game_api_worker`).

### 4.1 Terminal Custody State `'consumed'` (Zero FK Breakage)

`trade_listings.asset_id`, `barter_offers.target_asset_id`, `want_orders.fulfilled_asset_id`, `market_trade_history.asset_id`, and `daily_claim_cards.asset_id` all reference `game_ledger.card_assets(asset_id)`. Deleting consumed rows would break historical foreign keys and audit provenance.

Instead, add a terminal custody state **`'consumed'`**:

1. Extend `card_assets_custody_check`:
   `custody in ('owned', 'listed', 'escrowed', 'in_match', 'sealed', 'consumed')`.
2. Add a `BEFORE UPDATE OR DELETE` trigger (`game_ledger.protect_consumed_card_assets()`):
   - Once `OLD.custody = 'consumed'`, reject any `DELETE` or any `UPDATE` touching `custody`, `owner_id`, `xp`, `level`, `lifetime_xp`, `ribbons`, or `trade_lock_until` (`CARD_ASSET_CONSUMED_TERMINAL`).
   - Only `pseudonymize_deleted_trader()` (LG1 `SECURITY DEFINER`, if it ever clears non-identifying metadata) remains unaffected; because consumed cards hold zero open listings/escrows/active-deck references and use pseudonymous `player_id`, LG1 `DELETE FROM auth.users` continues to succeed with **zero FK violations**.
3. `GET /api/v1/ledger/account` filters `custody <> 'consumed'` by default so active `集市行囊` payloads stay compact, while passport/history lookups by `asset_id` can still resolve historical consumed copies cleanly.

### 4.2 Append-Only Inheritance Audit Tables

Add sequence `game_ledger.inheritance_serial_seq` (`ms-inh-000001`, matching `ms-trade-`, `ms-barter-`, `ms-want-`, `ms-hist-`) and two append-only tables (`SELECT, INSERT` only for `game_api`; no `UPDATE` or `DELETE`):

```sql
create table game_ledger.inheritance_events (
  inheritance_id text primary key check (inheritance_id ~ '^ms-inh-[0-9]{6,}$'),
  player_id uuid not null references game_ledger.accounts(player_id),
  target_asset_id text not null references game_ledger.card_assets(asset_id),
  template_id text not null check (length(template_id) between 1 and 64),
  material_count smallint not null check (material_count between 1 and 9),
  before_xp integer not null check (before_xp between 0 and 699),
  after_xp integer not null check (after_xp between 1 and 700 and after_xp > before_xp),
  before_level smallint not null check (before_level between 1 and 4),
  after_level smallint not null check (after_level between 1 and 5 and after_level >= before_level),
  offered_xp integer not null check (offered_xp >= 80),
  gained_xp integer not null check (gained_xp = after_xp - before_xp),
  overflow_xp integer not null check (overflow_xp = offered_xp - gained_xp and overflow_xp >= 0),
  fee_coins bigint not null check (fee_coins >= 0 and fee_coins <= 1000000000),
  created_at timestamptz not null default pg_catalog.now()
);

create table game_ledger.inheritance_materials (
  inheritance_id text not null references game_ledger.inheritance_events(inheritance_id),
  material_asset_id text not null unique references game_ledger.card_assets(asset_id),
  material_xp integer not null check (material_xp between 0 and 700),
  offered_xp integer not null check (offered_xp = 80 + material_xp),
  primary key (inheritance_id, material_asset_id)
);
```

- `UNIQUE (material_asset_id)` on `inheritance_materials` enforces at the database index level that **no card copy can ever be consumed twice**, even across concurrent requests or code bugs.
- Every inheritance commit writes one negative double-entry row to `game_ledger.currency_entries` (`settlement_key = 'inherit:' || inheritance_id`, `account_id = player_id`, `delta = -fee_coins`, `reason = 'inherit-fee:' || inheritance_id`) when `fee_coins > 0`, and appends one LG2-clean entry (`{ type: 'inherit', id, materials: N, gainedXp, feeCoins, at }`) to `target.provenance` (naming no account UUID or handle).

### 4.3 Deadlock-Free Lock Order & Atomic Commit

To stay strictly compatible with the existing multi-connection lock order ([MARKET-ECONOMY-REPORT.md §3](MARKET-ECONOMY-REPORT.md#3-postgresql-17-multi-connection-concurrency-guarantees)):

```text
trade_listings -> barter_offers -> friend_trade_codes -> want_orders -> card_assets(sorted) -> accounts(sorted)
```

An inheritance transaction executes under `_executeIdempotent(actorId, idempotencyKey, ...)` (`game_ledger.command_receipts`) and locks **only** the last two tiers in canonical order:

1. `SELECT ... FROM game_ledger.card_assets WHERE asset_id = ANY($1) ORDER BY asset_id FOR UPDATE` (locking target + all `1..9` materials in sorted `asset_id` order in one query).
2. `SELECT ... FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE` (checking `status = 'active'`, `coins >= feeCoins`, and `active_deck_asset_ids` disjoint from `materialAssetIds`).
3. Verify zero rows in `game_ledger.match_asset_locks` for `[targetAssetId, ...materialAssetIds]`.
4. Recompute the exact quote (`offeredXp`, `gainedXp`, `afterXp`, `afterLevel`, `feeCoins`, `quoteDigest`); if `quoteDigest` differs from the caller's preview digest, abort with **`409 INHERIT_QUOTE_STALE`** (zero writes).
5. Atomically:
   - `UPDATE game_ledger.card_assets SET custody = 'consumed', revision = revision + 1, updated_at = now() WHERE asset_id = ANY(materials)`.
   - `UPDATE game_ledger.card_assets SET xp = afterXp, level = afterLevel, lifetime_xp = lifetime_xp + gainedXp, provenance = provenance || ..., revision = revision + 1, updated_at = now() WHERE asset_id = targetAssetId`.
   - `UPDATE game_ledger.accounts SET coins = coins - feeCoins, revision = revision + 1, updated_at = now() WHERE player_id = actor`.
   - `INSERT INTO game_ledger.inheritance_events`, `INSERT INTO game_ledger.inheritance_materials`, `INSERT INTO game_ledger.currency_entries`.
   - Persist `command_receipts` response and `COMMIT`.

### 4.4 LG6 Conservation Audit Extension (`getEconomyAudit()`)

Extend `PostgresMarketEngine.getEconomyAudit()` (`server/market-postgres.mjs`) and the in-memory mirror (`market-core.mjs`):
- **Coins:** `accountCoinsSum === netCurrencyEntries` holds without exception; add `inheritanceFeeBurned` alongside `marketFeeBurned` so `burnedCoinsTotal = marketFeeBurned + inheritanceFeeBurned`.
- **Cards:** add three assertions to `cardsConserved`:
  - `consumedCardAssets === inheritanceMaterialRows` (1-to-1 audit match).
  - `consumedWithOpenLocks === 0` (zero consumed assets in open listings, barters, friend codes, match locks, or `active_deck_asset_ids`).
  - `totalActiveCards + consumedCardAssets === totalCardAssets`.

---

## 5. HTTP API, Feature Flag & Client Integration

### 5.1 Routes (`server/ledger-api.mjs` & `trading-post-core.mjs`)

Both routes stay **strictly off by default** (`503 INHERITANCE_DISABLED`) unless `env.SERVER_INHERITANCE_ENABLED === 'true'` **and** the Trading Post itself is enabled:

| Method & Route | Purpose | Guards |
|---|---|---|
| `POST /api/v1/ledger/inherit/preview` | Compute exact server quote `{ targetAssetId, materialAssetIds, beforeXp, afterXp, beforeLevel, afterLevel, offeredXp, gainedXp, overflowXp, feeCoins, feePerMaterial, accountCoins, canAfford, quoteDigest }` | Verified session, `X-Mythseal-Account`, strict ID regex (`^ms-asset-[0-9]{6,}$`), `1..9` materials, read-only (no side effects) |
| `POST /api/v1/ledger/inherit` | Commit inheritance atomically | Same + exact Origin / native envelope signature, `Idempotency-Key` (`tp-inh-<uuid>`), `quoteDigest` match (`409 INHERIT_QUOTE_STALE` on mismatch), `REGION_HOLD` (if chosen), per-account rate limit, `review_sandbox` safe |

### 5.2 Store Isolation, Rollout Timing & Payload Budget

- **iOS `v0.7.0` untouched ("Ship accounts first"):** Per the owner's 2026-12-11 decision, 萬象集市 is excluded from `--target ios` in `v0.7.0` (Apple 2.5.19). Server 同名傳承 targets **`v0.7.x` before ~day 45 after the Trading Post opens** — web first, then iOS `v0.7.1+` once the Trading Post ships to iPhone under its own review.
- **No dormant UI (Apple 2.1 / 2.5.19):** Expose `accountFeatures.tradingPostInheritance` (computed in `server/capabilities.mjs` alongside `tradingPost`: true only when `tradingPost` is true **and** `SERVER_INHERITANCE_ENABLED === 'true'`). The 萬象集市 screen renders the **同名傳承** action inside the existing lazy-loaded Trading Post dialog (`trading-post-ui.mjs`, inside `我的` card detail / tab) **only** when `accountFeatures.tradingPostInheritance === true`.
- **Zero first-visit payload cost:** `trading-post-core.mjs`, `trading-post-ui.mjs`, and `trading-post.css` are lazy-loaded only when the player opens 萬象集市, keeping `index.html`'s first-visit gzip delta at **`0 B`** (preserving the `286.4 KiB` headroom) and leaving offline `native`/Steam builds untouched.

---

## 6. Verification & Rollback Plan (Once Approved for Implementation)

1. **Parity & unit tests (`tests/server-inheritance.test.mjs`):**
   - Mirror every edge case of `tests/inheritance.test.mjs`: same-character enforcement, `base`-only material protection (`aa`/`leader`/`ink`/`treasure` rejected), `1..9` cap, redundant-material rejection, overflow math, `active_deck_asset_ids` / starter protection, insufficient coins (`409 INSUFFICIENT_COINS`), stale `quoteDigest` (`409 INHERIT_QUOTE_STALE`), idempotent replay returning identical receipt, `SERVER_INHERITANCE_ENABLED` default-off (`503`), and `REGION_HOLD`.
2. **PostgreSQL 17 concurrency & LG1/LG6 tests (`tools/verify-market-postgres.mjs`):**
   - Race `Promise.allSettled([inherit(target, [mat]), createListing(mat)])` and `Promise.allSettled([inherit(targetA, [mat]), inherit(targetB, [mat])])` across separate `game_api` connections: strictly 1 winner, 1 `409`, zero deadlocks, `getEconomyAudit().cardsConserved === true` and `ledgerBalanced === true`.
   - Confirm `DELETE FROM auth.users` (LG1) succeeds cleanly after an account has both inherited cards and consumed materials.
   - Confirm `UPDATE` / `DELETE` on a `'consumed'` row is rejected by the database trigger.
3. **Economy simulation rerun (`tools/simulate-market-economy.mjs`):**
   - Run 90-day and 180-day sweeps across `F ∈ {0, 20, 25, 30, 50}` and record results in `docs/MARKET-ECONOMY-REPORT.md` before enabling in production.
4. **Browser smoke (`tools/trading-post-smoke.mjs`):**
   - Verify preview → confirm → updated target level/XP + deducted coins + removed consumed materials + clean hidden-when-disabled behavior (`tradingPostInheritance: false`).
5. **Rollback:** Flip `SERVER_INHERITANCE_ENABLED` off (`"false"` / unset) to close the routes and hide the UI immediately with zero schema rollback; existing consumed cards and leveled targets remain conservation-balanced and valid in `game_ledger`.

---

## 7. Open Decisions for the Owner (Before Implementation)

All numeric parameters and policy choices below stay with the owner (`docs/DEV-GROUP.md` §Stays with the owner). No code or SQL migration starts until the owner approves this design and selects options below.

| # | Question | Options | Recommended |
|---|---|---|---|
| **SI-1** | **Coin fee per consumed material (`F`)** | (a) `25` 集市金幣 / material (`225` per Lv.5, ~75% of daily claim coins) · (b) `20` · (c) `30` · (d) `50` | **(a) `25` 集市金幣 / material** (re-checked via 90/180-day simulation before enable) |
| **SI-2** | **Starter-roster copies (`origin = 'server-starter'`)** | (a) May receive inheritance, never be consumed as materials · (b) Consumable if later removed from active deck | **(a) Target-only, never consumable** (matches T0 non-tradable starter protection) |
| **SI-3** | **Post-cap `lifetime_xp` on inheritance** | (a) Advance `lifetime_xp` by `gained_xp` only (strictly capped at `700` / Lv.5; overflow discarded) · (b) Allow `lifetime_xp` past `700` via inheritance | **(a) Cap at `700` (`gained_xp` only)** (keeps future post-Lv.5 Mastery Ranks earned through play, not duplicate burning) |
| **SI-4** | **EU/EEA `REGION_HOLD` on inheritance** | (a) Hold inheritance writes under `REGION_HOLD` alongside `daily-claim` and trade writes · (b) Allow self-inheritance during EU/EEA trade hold | **(a) Match `daily-claim` (`451 REGION_HOLD`)** (one consistent Trading Post write boundary in EU/EEA) |
| **SI-5** | **Rollout order** | (a) Ship behind `SERVER_INHERITANCE_ENABLED="true"` on web before ~day 45 after Trading Post opens, then include in iOS `0.7.1` Trading Post release · (b) Hold web enable until iOS `0.7.1` ships | **(a) Web before day ~45, then iOS `0.7.1`** (addresses the day-60 base-card glut on time without delaying `v0.7.0` accounts-first iOS) |
