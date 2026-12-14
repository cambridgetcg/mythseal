# Cross-Platform P2P Trading & Market Design (`萬象集市`)

Status: `current · 2026-12-02, rules updated 2026-12-09, 2026-12-11 & 2026-12-14` (the owner's decisions of 2026-12-09/10/11 on account age, daily claim, EU hold, hosting, hidden web entry, and iOS accounts-first scope are in §4, [GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner), [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md), and [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md); design specification + runnable core [`market-core.mjs`](../market-core.mjs) + Postgres schema [`20261202103000_p2p_market_v2.sql`](../supabase/ledger-migrations/20261202103000_p2p_market_v2.sql) quarantined in `supabase/ledger-migrations/` + standalone Web preview [`/market-proto.html`](../market-proto.html)). Nothing in this document is deployed or enabled in production until Phase T gates (`LG1–LG11`, `G-T`) pass and production configuration enables `accountFeatures.tradingPost` (computed by `tradingPostGaps` in `server/capabilities.mjs` from `MARKET_BETA_ENABLED`, `LEDGER_ENABLED`, a usable Hyperdrive binding, and `NATIVE_ENABLED` for native callers).

This document specifies how players on **Web, iOS, Android, and Steam** trade individual trained Mythseal cards with each other while honoring every store policy, UK legal boundary, and Mythseal's anti-FOMO collector ethos.

---

## 1. The Two-Layer Cross-Platform Firewall

A single naive "put all cards on blockchain" design fails across stores: Valve **bans** blockchain/NFT apps on Steam, Apple **forbids** NFT ownership from unlocking gameplay (`3.1.1`) and forbids hidden/dormant trading code (`2.5.19`), and Google Play forbids paid random NFT packs while expecting purchased NFTs to be usable in-game.

Mythseal solves this cleanly by separating **Cross-Platform Closed-Loop P2P Trading (`T0`)** from **Web-Only Collectible Sealing (`T2/T3`)**:

| Capability | Web (`mythseal.com`) | iOS (App Store) | Android (Google Play) | Steam (Win / Mac / Deck) |
| --- | --- | --- | --- | --- |
| Offline single-player journey | Yes | Yes | Yes | Yes |
| **T0 Cross-Platform P2P Market** *(earned-only coins, stalls in v0.7.0; barter swaps, friend trade codes, want board later — zero crypto/fiat)* | **Stalls only in v0.7.0** *(on `main`, not deployed; v0.7.0 web build carries 萬象集市 — starter roster, daily claim, and fixed-price stalls only — hidden until `accountFeatures.tradingPost: true`; barter, friend codes, and want board are later)* | **v0.7.1+** *(excluded from v0.7.0 `--target ios` per Decision 36 / Apple 2.5.19; returns in v0.7.1 with its own review once Trading Post is open)* | **Post-v0.7.0** *(excluded from v0.7.0 `--target android` per the owner's 2026-12-11 decision; returns with its own review once Trading Post is open)* | **Post-v0.7.0** *(no screen in v0.7.0 `--target native` / Steam build under I8; future T0 support is 100% Steam-safe: pure game server ledger, zero blockchain/NFTs)* |
| **One-way "Seal to Chain" (`MythsealCardsV1` ERC-721 on Base)** | **Retired (OW6)** *(off by default behind `WALLET_SEAL_ENABLED`; not an active Web capability in v0.7.0; see C17)* | **Stripped from binary** | **Stripped from binary** | **Strictly stripped & forbidden** |
| **On-chain NFT trading (Seaport / OpenSea)** | **Retired (OW6)** *(no on-chain issuance or trading in v0.7.0)* | Never in app | Never in app | Never in app |

### Why T0 Works Across All Four Platforms
1. **Unified first-party identity (`Supabase Auth` 6-digit email OTP):** Not tied to Apple Game Center, Google Play Games, or Steam ID — so an iPhone player and a Steam Deck player share the exact same server account model (`auth.users.id`). Because Mythseal uses its own email-code auth (no third-party social login), Apple Guideline `4.8` ("Sign in with Apple") does not trigger; making login optional with in-app Account Deletion satisfies `5.1.1(v)`.
2. **Zero real money in or out:** Market coins come only from the server's capped daily claim in v0.7.0 (Decision 4 (c); server-settled matches stay off), and are never bought with IAP or redeemable for fiat/crypto. That keeps T0 completely clear of Steam's blockchain ban, Apple/Google IAP bypass rules, FCA MLR Reg 14A, and HMRC CARF.
3. **One-way partition to Web collectibles:** Ordinary server copies (`ms-asset-*`) live in `game_ledger.card_assets` and move freely across Web, iOS, Android, and Steam via T0. If a verified adult later opts in on Web to seal an eligible fixed-content copy into an ERC-721 (`ms-collectible-*`), the ordinary copy permanently transitions to `custody = 'sealed'`, exiting all mobile/Steam decks so Steam/iOS/Android binaries never observe or depend on on-chain ownership.

---

## 2. How a Cross-Platform Trade Actually Executes

Suppose **青燈弈客 (iOS)** trains a `孫悟空 · 踏碎凌霄 (AA)` to Level 4 (`420 XP`, `11 battles / 8 wins`) and wants to trade it to **霧隱行者 (Steam Deck)**:

```mermaid
sequenceDiagram
  participant iOS as iOS Client (App Store)
  participant API as Mythseal Ledger API (/api/v1/ledger/*)
  participant PG as Postgres (game_ledger / game_api)
  participant Steam as Steam Client (Steam Deck)

  iOS->>API: POST /listings (assetId=ms-asset-000012, priceCoins=320, Idempotency-Key)
  API->>PG: BEGIN; lock account & card; check not in deck/match/cooldown -> custody='listed'
  PG-->>iOS: 201 Open Listing (netProceeds=304 after 5% coin sink)

  Steam->>API: GET /listings (filter faction=ember, minLevel=3)
  API-->>Steam: Listing + full provenance timeline + reference median band

  Steam->>API: POST /listings/{id}/fill (Idempotency-Key)
  API->>PG: BEGIN; lock listing, card, accounts in UUID order; -320 buyer, +304 seller, burn 16; owner=Steam, tradeLockUntil=+24h
  PG-->>Steam: 200 Trade Receipt (exact assetId + 420 XP + provenance appended)

  iOS->>API: GET /account (next sync / focus refresh)
  API-->>iOS: +304 earned coins, card removed, sold receipt in history
```

### Offline vs. Online Inventory Boundary
- **Local offline saves (`shanhai.profile.v5`)** stay 100% playable without sign-in on every platform and **never** convert into tradable server cards or coins (`assertNotUntrustedClientSave` + Postgres regex constraint `asset_id ~ '^ms-asset-[0-9]{6,}$'`).
- **Online Sanctuary inventory (`game_ledger.*`)** starts with a server-issued starter roster (in the active deck, so not tradable) and, in v0.7.0, grows from the daily claim and P2P trades. The claim gives 100 coins and 3 cards of different characters per UTC day; the owner decided these values on 2026-12-10 ([MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18)). Server-settled battles stay off until an online client exists (C14, C32).
- **Platform build boundaries in `v0.7.0`:**
  - **Web (`--target web`):** carries the lazy-loaded `萬象集市` screen (PR #109) hidden until `GET /api/v1/account` reports `accountFeatures.tradingPost: true` (computed from configuration via `tradingPostGaps` once Phase T gates `LG1–LG11`, `G-T` in [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md) pass; see [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md)).
  - **iOS (`--target ios`):** leaves `萬象集市` out of the `v0.7.0` build under **Decision 36** (2026-12-11, *"Ship accounts first (Recommended)"*, Apple 2.5.19); the screen returns to iPhone in `v0.7.1` with its own App Review once the Trading Post is open.
  - **Android (`--target android`):** leaves `萬象集市` out of `v0.7.0` per the owner's 2026-12-11 decision (*"Yes, Android too (Recommended)"*); the screen returns to each store app with its own review once the Trading Post is open.
  - **Offline native / Steam (`--target native`):** ships strictly offline with no Trading Post screen (I8).
- Hosted T0 runs on the apex Cloudflare Worker + Hyperdrive with commit-ordered polling (`GET /api/v1/ledger/market/events?after=<cursor>`, Decision 5 (a), PR #107); collectible wallet/seal routes remain retired and off unless `WALLET_SEAL_ENABLED="true"` (OW6, C17, PR #102).

---

## 3. Three Complementary P2P Market Primitives

Every card copy in Mythseal has unique **XP, level, printing treatment (`本畫`/`異畫`/`領契`/`墨卷`/`天工`), battle record, and provenance (`歷戰履歷`)**. A single Buy-Now list is not enough for a living TCG — Mythseal supports three atomic primitives:

| Mode | Chinese Name | How It Works | Market Fee | Primary Player Fantasy |
| --- | --- | --- | --- | --- |
| **1. Fixed-Price Stall** | `寄售攤位` | Seller posts one specific copy for earned coins (`20..100,000`), chooses expiry (`24h`/`72h`/`7d`), sees exact net payout upfront. Buyer claims atomically. | **5% burned coin sink** (min `1` coin) | Clean discovery & liquidity for trained cards and special printings. |
| **2. Direct Barter & Friend Trade Codes** | `以契易契` / `契書暗號` | Player offers **1–3 of their own eligible copies** (+ optional earned-coin sweetener) either against an open stall OR via a shareable 8-char **Cross-Platform Friend Code (`MS-XXXX-XXXX`)**. Offered cards & sweetener coins are held in atomic escrow until Accepted, Declined, Withdrawn, or Expired. | **0% on pure card-for-card swaps** (5% only on any optional coin sweetener) | Classic schoolyard/tabletop TCG swapping across iPhone ↔ Android ↔ Steam Deck with zero coin friction. |
| **3. Escrowed Want Board** | `求購懸賞` | Seeker posts an escrowed earned-coin bounty for a desired card specification (`templateId`, optional `printingId` / `treatment`, optional `minLevel` / `minXp`). Any holder across any platform with a matching unlocked copy fills it in one tap for immediate earned coins. | **5% burned coin sink** (paid from escrowed bounty) | Instant exit for sellers & targeted hunting for deckbuilders/collectors. |

---

## 4. Economy Health & Anti-Abuse Safeguards

1. **Gentle Inflation Sink (`5%` burned on coin trades, `0%` on pure barter):** A modest 5% burn on coin trades removes some currency while keeping pure card-for-card collector swaps free. With the daily claim as the only faucet, the 2026-12-10 rerun at the owner's 100 coins and 3 cards found it burns about 1.4% of minted coins (2.3% at the earlier provisional 20 coins and 1 card): it works as friction, not as a sink ([MARKET-ECONOMY-REPORT.md §0.4](MARKET-ECONOMY-REPORT.md#04-reading)). The owner confirmed the fee and limits provisionally (Decision 18 (a)), and they are unchanged.
2. **Post-Trade Re-List Cooldown (`24h` default, playable immediately):** When you acquire a card via stall, barter, or want order, it gets a `tradeLockUntil` timestamp. You can **immediately slot it into a deck and battle with it**, but you cannot re-list or re-trade it until the cooldown expires — neutralizing automated buy-low/flip-high arbitrage bots without hurting real players.
3. **Account age gate (Decision 3 (b), 2026-12-09):** An account may create or accept trades only once its ledger account is 24 hours old. It replaced the "one server-settled battle first" rule, which no client could meet. Postgres enforces it with triggers on every order and settled trade; the error names the time remaining. App Review sandbox accounts are exempt because the API already lets them trade only with the owner-run counterparty (Postgres trusts the `review_sandbox` flag, which only the review sign-in sets). It slows disposable accounts by a day; it does not stop an account farm collecting daily claims, each worth 100 coins and 3 cards ([MARKET-ECONOMY-REPORT.md §0.5](MARKET-ECONOMY-REPORT.md#05-concerns-for-the-owner)).
4. **Anti-Wash-Trading Reference Band (`近期成交中位價`):**
   - Self-trades are rejected unconditionally at both app and Postgres constraint layers (`buyer_id <> seller_id`).
   - Reciprocal `A → B` then `B → A` trades within the wash window (`72h`) are tagged `washFlag = true` and **excluded** from public reference median calculations so bad actors cannot spoof market prices.
   - No candle charts, no "up 40%!" speculation tickers, no countdown panic banners — only calm, honest recent median and min/max band from verified distinct-party trades.
5. **Deck, Match & Escrow Protection:** A card currently in an active 8-card deck (`activeDeckAssetIds`), an active battle (`custody = 'in_match'`), an open listing (`custody = 'listed'`), or an active barter escrow (`custody = 'escrowed'`) cannot be double-committed anywhere else. Declining, withdrawing, or expiring an offer/want order atomically releases all escrowed cards and refunds 100% of escrowed coins.
6. **Preserved Card Soul (`歷戰履歷`):** Every completed trade appends a structured provenance record (`type`, `fromHandle`, `toHandle`, `platformPair`, `priceCoins` / `swappedWith`, `xpAtTrade`, `levelAtTrade`, `at`) while keeping `assetId`, `xp`, `level`, `appearances`, and `wins` completely intact.
7. **EU/EEA hold (Decision 10 (a), 2026-12-09):** Until an EU representative is appointed, trade writes and the daily claim answer `451 REGION_HOLD` from the EU and EEA; browsing, cancelling and withdrawing stay open. An unknown country is allowed unless the host sets `TRADING_REGION_FAIL_CLOSED`.
8. **No wallet by default (C17):** Wallet linking and sealing stay off unless `WALLET_SEAL_ENABLED` is set; turning on the Trading Post never exposes them.

---

## 5. Integration Seam & Shipped v0.7.0 Screen

- **`v0.7.0` screen on `main` (not deployed — [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md), PR #109, store exclusion in PR #136 `a46ce16`):** Inside `市集 → 商旅`, `進入萬象集市 ↗` lazy-loads `trading-post-core.mjs` / `trading-post-ui.mjs` / `trading-post.css` in the `web` build only when `accountFeatures.tradingPost === true` (hidden in production while `false`). Under Decision 36 (*"Ship accounts first (Recommended)"*) and the owner's 2026-12-11 follow-up (*"Yes, Android too (Recommended)"*), `--target ios` and `--target android` leave `萬象集市` out of `v0.7.0` (returning to each store app with its own review once Trading Post is open); and offline `--target native` (which Steam also packs) has no Trading Post screen (I8). Covers starter roster, daily claim (`100` coins / `3` cards), browsing, listing, cancelling, and buying stalls with zero wallet/seal UI.
- **Preview-only prototype (`hosting/preview-assets.json`):** `market-proto.html`, `market-core.mjs`, and `market-tab-adapter.mjs` stay strictly outside `dist/` and prototype the remaining future primitives (barter, friend codes, want board, social/wishlist views) with default-off policy flags (`resolvePlatformSurfacePolicy`, C19).
- **Special printings & Battle Table parity:** Cards traded via T0 retain their `printingId` (`BASE`/`AA`/`LAA`/`INK`/`TR`), `level`, `xp`, and `provenance` so the Battle Table renders the exact treatment and earned rank with zero pay-to-win power advantage.
