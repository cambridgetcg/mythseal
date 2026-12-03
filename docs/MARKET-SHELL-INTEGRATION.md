# 5-Tab Shell Integration Contract (`市集` Tab + Real-Time Market Inbox)

> **Owner:** Chief Market Engineer (`neon-android`)  
> **UI Coordination Seam:** `orchard-ios` (`navigation-ui.mjs`, `navigation.css`, `app.mjs`)  
> **Current Rollout Boundary:** Preview-only (`hosting/preview-assets.json` → `market-tab-adapter.mjs`, `/market-proto.html`). Zero bytes ship into `v0.6.x` `dist/` (`web` or `--target native`).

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

### B. Store-Safe Surface Firewall (`resolvePlatformSurfacePolicy(platform)`)
| Platform | `t0TradingEnabled` | `canLinkWebWallet` | `canSealOnChain` |
| --- | :---: | :---: | :---: |
| `web` (`mythseal.com`) | Yes | Yes *(opt-in adult verified)* | Yes *(Base Sepolia / Base only)* |
| `ios` (App Store) | Yes *(v0.7+ w/ email OTP + in-app delete)* | **No (stripped)** | **No (stripped)** |
| `android` (Google Play) | Yes *(same)* | **No (stripped)** | **No (stripped)** |
| `steam` (Win / Mac / Deck) | Yes *(100% blockchain-free)* | **No (stripped)** | **No (stripped)** |

### C. Real-Time Push Architecture (Zero Polling)
- **Database:** `game_ledger.market_events` has an `AFTER INSERT` trigger (`game_ledger.notify_market_event()`) calling `pg_notify('mythseal_market_events', jsonb_build_object(...))` strictly inside the ACID transaction (rolled-back concurrency races never emit phantom notifications).
- **HTTP Endpoints (`server/ledger-api.mjs`):**
  - `GET /api/v1/ledger/market/alerts` / `POST /api/v1/ledger/market/alerts` / `DELETE /api/v1/ledger/market/alerts/:id`
  - `GET /api/v1/ledger/market/notifications?since=<eventId>&unreadOnly=true`
  - `POST /api/v1/ledger/market/notifications/read`
- **Live SSE Stream (`tools/market-dev-server.mjs` / Worker edge):**
  - `GET /api/v1/ledger/market/stream` streams `event: market_event` filtered strictly to the authenticated `recipientId`.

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

