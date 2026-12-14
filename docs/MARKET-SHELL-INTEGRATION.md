# 5-Tab Shell Integration Contract (`市集` Tab + Real-Time Market Inbox)

> **Status:** `proposal · 2026-12-02` (updated `2026-12-11` & `2026-12-14` for C17, C19, Decision 36, PR #102, PR #107, PR #109, PR #122, PR #136).
>
> **Current Rollout Boundary:** Preview-only (`hosting/preview-assets.json` → `market-tab-adapter.mjs`, `/market-proto.html`). Zero bytes of `market-tab-adapter.mjs` or `market-core.mjs` ship into any `dist/` target (`web`, `native`, `ios`, `android`). The `v0.7.0` Trading Post screen (`trading-post-core.mjs`, `trading-post-ui.mjs`, `trading-post.css`) is on `main` (not deployed) and specified in [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md) (PR #109, PR #136 `a46ce16`): on `web`, it stays hidden until `GET /api/v1/account` reports `accountFeatures.tradingPost: true` after Phase T gates pass ([PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md)); under Decision 36 (2026-12-11, *"Ship accounts first (Recommended)"*) and the owner's 2026-12-11 Android follow-up (*"Yes, Android too (Recommended)"*), `--target ios` and `--target android` leave `萬象集市` out of `v0.7.0` at build time (returning to each store app with its own review once Trading Post is open); and offline `--target native` / Steam ships no Trading Post screen (I8).

---

## 1. Exact Drop-In Interface for `v0.7+` Online Rollout

`market-tab-adapter.mjs` matches `navigation-ui.mjs`'s exact `DESTINATION_ORDER` (`['home', 'world', 'arena', 'bag', 'market']`) and `dockSignals(profile)` shape without touching offline `v0.6.x` store builds:

```js
import {
  computeMarketDockSignal,
  mergeShellDockSignals,
  resolvePlatformSurfacePolicy,
  createMarketShellAdapter,
} from './market-tab-adapter.mjs';
```

### A. Quiet, Honest Unread Dock Badge (`mergeShellDockSignals`)
- Preserves Mythseal's anti-nagging signal rule: lights up the `市集` tab's gold pip + numeric badge **only** when the signed-in player has:
  1. A triggered **Price-Watch Alert** (`reason: 'price-alert'`),
  2. An open incoming **Direct Barter Proposal** (`reason: 'barter-offer'`), or
  3. Unread settled trade / friend-code / want-fulfill receipts (`reason: 'market-inbox'`).
- Never shows fake marketing badges or FOMO timers.

### B. Store-Safe Surface Firewall (`resolvePlatformSurfacePolicy(platform, options)`)
Both T0 trading and retired collectible/wallet hooks default **off** (`false`) on every platform (C17, C19, OW6):
- `t0TradingEnabled` turns `true` only on a supported platform (`web`, `ios`, `android`, `steam`) when `accountFeatures.tradingPost === true` (or explicit preview override `tradingPostEnabled: true`). On the server, `accountFeatures.tradingPost` is computed from configuration (`tradingPostGaps` in `server/capabilities.mjs`: `MARKET_BETA_ENABLED`, `LEDGER_ENABLED`, a usable Hyperdrive binding, and `NATIVE_ENABLED` for native callers), which production keeps `false` until Phase T gates (`LG1–LG11`, `G-T`) pass. Note: passing an explicit boolean `tradingPostEnabled` overrides `accountFeatures.tradingPost` in both directions (for preview-page use; a production shell wiring `GET /api/v1/account` should pass `accountFeatures` and omit `tradingPostEnabled`).
- `canLinkWebWallet` and `canSealOnChain` stay `false` on every platform by default (collectible issuance is retired per OW6 / PR #102) and require **both** `platform === 'web'` **and** explicit `walletSealEnabled: true` (`WALLET_SEAL_ENABLED="true"`). Native store builds (`ios`, `android`, `steam`) always return `false`.
- The standalone preview workbench (`/market-proto.html`, `market-proto.mjs`) passes `tradingPostEnabled: true` for T0 preview and keeps `walletSealEnabled` off by default unless explicitly launched with `?seal=1` (matching `WALLET_SEAL_ENABLED="true"`).

| Platform | `t0TradingEnabled` (preview policy helper: default → gated; `v0.7.0` store exclusion is **build-time** in `tools/build.mjs`) | `canLinkWebWallet` | `canSealOnChain` |
| --- | :---: | :---: | :---: |
| `web` (`mythseal.com`) | `false` → `true` with `accountFeatures.tradingPost` | `false` *(requires `walletSealEnabled: true`, retired OW6)* | `false` *(requires `walletSealEnabled: true`, retired OW6)* |
| `ios` (App Store) | `false` → `true` with `accountFeatures.tradingPost` *(adapter does not block `ios`; `v0.7.0` exclusion is **build-time** in `tools/build.mjs` per Decision 36 / Apple 2.5.19 — returns in `v0.7.1` with its own review once Trading Post is open)* | **Always `false` (stripped)** | **Always `false` (stripped)** |
| `android` (Google Play) | `false` → `true` with `accountFeatures.tradingPost` *(adapter does not block `android`; `v0.7.0` exclusion is **build-time** in `tools/build.mjs` per the owner's 2026-12-11 `"Yes, Android too (Recommended)"` — returns with its own review once Trading Post is open)* | **Always `false` (stripped)** | **Always `false` (stripped)** |
| `steam` (Win / Mac / Deck) | `false` → `true` with `accountFeatures.tradingPost` *(adapter does not block `steam`; `v0.7.0` exclusion is **build-time** in `tools/build.mjs` for offline `--target native` / Steam under I8; future T0 rollout is 100% blockchain-free)* | **Always `false` (stripped)** | **Always `false` (stripped)** |

### C. Event Delivery: Workers Polling (v0.7.0) vs Local Dev SSE
- **Hosted v0.7.0 path (Decision 5 (a), PR #107):** Production/staging T0 runs on the apex Cloudflare Worker + Hyperdrive (`server/trading-worker.mjs`), which passes `sseEnabled: false` to `createMarketBetaGateway`. On Workers, `GET /api/v1/ledger/market/stream` answers `501 SSE_NOT_SUPPORTED` and clients use commit-ordered polling (`GET /api/v1/ledger/market/events?after=<cursor>`, see [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md)).
- **Local dev / Node-host SSE (`startMarketBetaServer` in `server/market-beta-gateway.mjs`):** `startMarketBetaServer` calls `createMarketBetaGateway` with its default `sseEnabled: true` (there is no environment flag; `tools/market-dev-server.mjs` mounts `createLedgerHandler` directly and never calls `createMarketBetaGateway`). `game_ledger.market_events` retains an `AFTER INSERT` trigger (`game_ledger.notify_market_event()`) calling `pg_notify('mythseal_market_events', jsonb_build_object(...))` inside the ACID transaction, streamed via `GET /api/v1/ledger/market/stream`.
- **HTTP Endpoints (`server/ledger-api.mjs`):**
  - `GET /api/v1/ledger/market/alerts` / `POST /api/v1/ledger/market/alerts` / `DELETE /api/v1/ledger/market/alerts/:id`
  - `GET /api/v1/ledger/market/notifications?since=<eventId>&unreadOnly=true`
  - `POST /api/v1/ledger/market/notifications/read`

---

## 2. Backpack, Storage Hygiene, Levels & Public Trader Profile Contract (`20261202161500_market_profile_wishlist.sql`)

All four collection-to-market pieces operate strictly on T0 earned-only server assets (`Web / iOS / Android / Steam` safe):

1. **Storage Hygiene (`game_ledger.card_assets`):**
   - `locked` (`🔒 鎖定珍藏`, blocks trading with `409 ASSET_LOCKED`) and `for_trade` (`🏷️ 待交換架`, Trade Binder) are mutually exclusive by DB CHECK constraint (`not (locked and for_trade)`).
   - `archived` (`靜心藏匣`, Bulk Archive Drawer) folds surplus Lv.1 duplicates out of the active binder with zero bag-capacity paywalls.
2. **Level & Growth Visual Grammar:**
   - Card thumbnails keep battle Stars distinct from progression Level via a compact corner **Lv Seal (`Lv.1–4` jade-gold, `Lv.5 圓滿` gold)**, a **3px bottom XP hairline**, and a **Veteran Crest (`歷戰 N 勝`)** for `wins >= 5`.
   - Full `同行記` Card Passport adds a live non-wash `getReferenceBand` valuation strip + 1-tap Lock / Trade Binder / Showcase / Quick-List controls.
3. **Public Trader Profile & Mutual Wishlist Matchmaking (`game_ledger.accounts` + `game_ledger.wishlists`):**
   - `leader_asset_id` (`領契肖像`) + `showcase_asset_ids` (`珍藏展架`, max 3) + `wishlists` (max 20 active, up to 3 `featured`, `auto_remove = true` auto-fulfills on acquisition, optional atomic `linked_alert_id`).
   - `GET /api/v1/ledger/market/profile/:accountId` computes live **`mutualMatch`** (`Viewer Tradable/Trade Binder ∩ Target Wishlist` AND `Target Trade Binder/Stalls ∩ Viewer Wishlist`) to power 1-tap `0%`-fee Friend Trade Code swaps.
   - HTTP routes: `POST /api/v1/ledger/market/assets/:assetId/tags`, `GET/POST/DELETE /api/v1/ledger/market/wishlist`, `GET /api/v1/ledger/market/profile/:accountId`, `POST /api/v1/ledger/market/profile`.

