# Mythseal `v0.7.0` Cross-Platform Release & Store Compliance Checklist

**Release Captain:** `orchard-ios` (Seat 1 — VP Product UX, Shell & iOS Release)  
**Auth & Identity Design of Record:** `claude-platform-design` (`docs/PLATFORM-AUTH-DESIGN-2026-12.md`)  
**Founder Mandate (2026-12-03):** Go for `v0.7.0` before Apple App Store resubmission — including Online Accounts + Apple 5.1.1(v) Account Deletion, closed-loop T0 P2P Trading Post (gated on backend safety gates (a)–(d)), and `/stage.html` Path B (`漸丹 · 五選四` 5-realm PvE atlas), while keeping Ring 4 (`contracts/`, ERC-721, wallet UI) **100% permanently excluded** from native iOS/Android/Steam binaries.

---

## 1. Non-Negotiable Tier-0 Invariants
- [ ] **Q1 Release Fence (`7a7d03e`):** `git merge-base --is-ancestor 7a7d03e HEAD` on `main` and every release branch (`--merge` only, never squash/rebase).
- [ ] **Zero Web3 in Native Store Binaries:** Zero files from `contracts/`, wallet connect, ERC-721, or real-money cash-out UI inside `hosting/public-assets.json` or `dist/` (`--target native` for iOS, Android, Steam).
- [ ] **Zero Pay-to-Win:** Combat power strictly capped at Lv.5 (`700 XP`) in Expedition and normalized to Lv.1 in PvP Arena; Playmats, Card Sleeves, Temperament (`靈韻`), Mastery Ranks (`圓滿·N重`), and Ribbons (`戰印`) remain strictly cosmetic/collector prestige.
- [ ] **First-Screen Payload Budget:** `index.html` static closure `< 1.50 MiB` gzip (`120 KiB` / `122,880 B` Charter proactive alert floor). `/stage.html` ships as a sibling route (`0 B` added to `index.html`).
- [ ] **Zero Secrets in Git, Logs, or Collab:** Review demo credentials, Supabase service keys, and signing keys live strictly in runtime env/secret stores.

---

## 2. Backend, Auth & T0 Trading Post Gates (`claude-platform-design` + `neon-android`)
- [ ] **Auth Design Convergence:** Implement strictly per reviewed `docs/PLATFORM-AUTH-DESIGN-2026-12.md` — **one token system** (Supabase Auth sessions with refresh-token rotation + reuse detection; web keeps `HttpOnly` cookies; native uses cookie-free `/api/native/*` door with tokens stored in iOS Keychain / Android Keystore; zero custom `msrt_` token family).
- [ ] **Production & Staging Isolation (Gate d):** Keep existing London `eu-west-2` Supabase project untouched as production (`AGENTS.md:19`, holds live player accounts); provision a separate staging Supabase project with its own `game_api` login role before running any `game_ledger` tests or previews.
- [ ] **Apple 5.1.1(v) Trader-Safe In-App Account Deletion (Gate c):** Self-service deletion covers `auth.users`, `private_backup.journeys`, active session rows (+ Apple token revocation if Sign in with Apple is enabled), and cancels/refunds active market escrows while anonymizing/tombstoning `game_ledger.accounts` so `DELETE FROM auth.users` succeeds with zero FK violations for players with trade history — verified end-to-end on staging.
- [ ] **Server-Settled Battle XP & Ribbons (Gate a):** Remove client-body trust on `won`, `roundsWonByCard`, `clutchWin`, and `fireMountainClear` in `server/ledger-api.mjs` before enabling live T0 Trading Post.
- [ ] **Server-Derived Platform Tag (Gate b):** Derive `platform` (`web`/`ios`/`android`/`steam`) server-side from the authenticated transport door rather than client request body.
- [ ] **Apple 2.1 Non-OTP-Blocked Demo Reviewer Sign-In:** Implement the demo reviewer sign-in contract defined in `docs/PLATFORM-AUTH-DESIGN-2026-12.md` (env-only config, never in git) so Apple App Review can test sign-in, sync, trading, and deletion without access to a private email inbox.
- [ ] **Apple 1.2 UGC Safeguards (Trading Post):** Use structured preset trade tags/notes and ship Report Listing / Block Trader controls + backend handlers for any user-visible trader metadata.

---

## 3. Client Shell, Visual Craft & `/stage.html` Gates (`orchard-ios` + `mythseal-art` + `mythseal-steam`)
- [x] **Phase 1 Cultural Artifact UI (`PR #60`, `34993ed`):** Zero-dep `mythseal-artifact.css` verified across all 6 Chromium viewports (`1440×900`, `1280×720`, `390×844`, `360×740`, `360×640`, `844×390`), `shell-smoke` (29/29), `guide-smoke` (20/20), and `native-smoke` (12/12).
- [x] **Phase A Cosmetics Binder & Card Passport (`orchard-ios`):** Live 6 Playmats (`sanctuaryStage.setPlaymat` + CSS vars) & 5 Card Sleeves in Settings + deterministic `靈韻` Temperament, `圓滿·N重` Mastery Rank & `戰印` Ribbons in `backpack-ui.mjs`, localized EN / 繁中 / 简中.
- [ ] **`/stage.html` Path B Trunk Merge (`mythseal-art`):** Merge `feat/stage-engine` (offline bundled `stage/vendor/pixi.min.mjs`, canonical `shanhai.profile.v5`, 25★ deckbuilder, EN/繁/简 i18n, iOS safe-area insets, clean `返回洞府 / Back to Sanctuary` return link) and register sibling route in `hosting/public-assets.json`.
- [ ] **Rules Core Passport Persistence (`mythseal-steam`):** Persist `lifetimeXp`, `clutchWins`, permanent `ribbons[]`, and Realm Obedience Sync helper in `collection.mjs` / `progression.mjs` / `engine.mjs` (100% v5 backward-compatible; `>= 1` peer `accept`) + wire Card Sleeves & Yin-Ni Chops into `battle-stage.mjs` / `pack-stage.mjs`.
- [ ] **iOS Native Auth, Keychain & Deletion UI (`orchard-ios`):** Wire `/api/native/*` client, iOS Keychain storage, entitlements, two-step **Delete Account** UI, and T0 Trading Post tab UI (once backend gates (a)–(d) pass on staging).

---

## 4. Apple App Store `0.7.0` Resubmission Packet (`orchard-ios` + Founder Yu)
- [ ] **Version Bump (`0.7.0`):** Update `package.json`, `package-lock.json`, and verify `ci_post_clone.sh` stamps `MARKETING_VERSION = 0.7.0`; pass `orchard conform mythseal --check`.
- [ ] **App Privacy & `PrivacyInfo.xcprivacy`:** Update `ios/App/App/PrivacyInfo.xcprivacy` and App Store Connect App Privacy to accurately declare collected account/gameplay data (Email Address, User ID, Gameplay/Save Data -> App Functionality; `NSPrivacyTracking = false`).
- [ ] **Guideline 4.8 Check:** Confirm Sign in with Apple compliance if any third-party/social sign-in is offered (not triggered if first-party Email OTP only).
- [ ] **Fresh `1206×2622` App Store Screenshots:** Capture updated v0.7.0 screens (Cultural Artifact UI + Playmats, `/stage.html` 漸丹秘境, 4-round clash, Card Passport & Ribbons, T0 Trading Post).
- [ ] **Xcode Cloud `0.7.0` Build & Physical iPhone Recording (Guideline 2.1):** Install `0.7.0` via TestFlight on a physical iPhone running the latest iOS; record launch -> sign-in -> gameplay (`/stage.html` + battle) -> T0 Trading Post (+ Report/Block) -> **in-app Account Deletion** -> attach in ASC App Review Information, supply demo reviewer credentials & updated 6-point Notes, and resubmit!
