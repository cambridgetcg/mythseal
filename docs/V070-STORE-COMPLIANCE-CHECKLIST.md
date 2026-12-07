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
- [x] **Auth Design Convergence (Code + Design of Record on `main`):** `docs/PLATFORM-AUTH-DESIGN-2026-12.md` landed on `main`; Phases 0–6 code implemented across `PR #65`, `PR #68`–`#73`, `PR #76`, and this staging/privacy cutover (**one token system** via Supabase Auth, web `HttpOnly` cookies, native `/api/native/v1/*` sealed envelopes in iOS Keychain & Android Keystore/StrongBox, `AuthGuard` SQLite DO, route-less `server/mailer-worker.mjs`, `build-config.mjs` native bootstrap, and `PR0.4` UK complaints + ICO disclosures in `privacy.html`).
- [ ] **Production & Staging Provisioning (Owner Gates G0–G1):** Upgrade production Supabase to Pro + Workers Paid (OD2a/b), provision isolated staging Supabase project + `ERASURE_LIST` KV namespace + `mythseal-mailer-staging` Worker (`RESEND_SEND_KEY`), set staging `SUPABASE_URL` & secrets, and rehearse G1–G5 end-to-end on `https://staging.mythseal.com`.
- [x] **Apple 5.1.1(v) In-App Account Deletion (Gate c — SQL & Unit Verified):** Proof-checked deletion RPC (`20261211000000_account_deletion.sql`), `ERASURE_LIST` KV record and `tools/erasure-reapply.mjs` (`PR #67`, `PR #69`); awaiting live staging rehearsal (G3). *Corrected 2026-12-07:* the review fixes in the same PR set make deletion fail closed without `ERASURE_LIST` and recover lost replies (review D2, D4, D5).
- [ ] **Trader-Safe Deletion with a pseudonymised `player_id` (LG1, review T1):** the account code review of 2026-12-04 found that LG1 still keyed the ledger on the erased auth UUID, so this was not done when first ticked. Branch `fix/ledger-trading-gates` (2026-12-07) adds the separate `player_id`, with tests in `supabase/tests/authoritative_ledger_v1.sql` and `tests/phase-t-review-fixes.test.mjs`, verified on local Postgres 16 only. Tick this once it passes on Postgres 17 CI and on staging (G3/G-T).
- [x] **Server-Settled Battle XP & Ribbons (Gate a — Code & Postgres Verified):** Client-reported battle route and legacy no-fee fill paths removed in `PR #67` (`508f521`).
- [x] **Server-Derived Platform Tag (Gate b — Code & Postgres Verified):** Platform derived from authenticated transport route rather than client request body (`PR #67`, `PR #72`).
- [x] **Apple 2.1 Non-OTP-Blocked Demo Reviewer Sign-In (OD9b — Code Verified):** Constant-time HMAC fixed review code path implemented in `server/account-api.mjs` (`PR #69`, env-only secrets `REVIEW_EMAIL` / `REVIEW_CODE_HMAC` / `REVIEW_PASSWORD`, never in git); owner provisions secrets before submission.
- [x] **Apple 1.2 UGC Safeguards (Trading Post LG11 — Code Verified):** Structured preset trade tags and Report Listing / Block Trader controls + backend handlers implemented in `PR #67`; live Worker mount and `market-proto.*` promotion remain gated on LG9/LG10 + G-T staging verification.

---

## 3. Client Shell, Visual Craft & `/stage.html` Gates (`orchard-ios` + `mythseal-art` + `mythseal-steam`)
- [x] **Phase 1 & 2 Cultural Artifact UI (`PR #60`, `PR #64`):** Zero-dep `mythseal-artifact.css` + live 6-craft WebGL2 Playmats, Sleeves, Yin-Ni Chops & Ruyi SVG Filigree across Sanctuary, Battle Table, and WX-01 Packs.
- [x] **Phase A Cosmetics Binder & Card Passport (`PR #63`):** Live 6 Playmats & 5 Card Sleeves in Settings + deterministic `靈韻` Temperament, `圓滿·N重` Mastery Rank & `戰印` Ribbons in `backpack-ui.mjs`, localized EN / 繁中 / 简中.
- [x] **`/stage.html` Path B Trunk Merge (`PR #74`, `45ba180`):** Promoted `/stage.html` and `stage/*` (offline vendored PixiJS v8.23 + strict-CSP `pixi-unsafe-eval.mjs`, 5-realm literary PvE atlas, 2.5D normal/holo shaders, 25★ deckbuilder, EN/繁/简 i18n, safe-area insets, `index.html` return hook) to Web, iOS, Android, and Steam with `0 B` impact on `index.html` first-screen gzip. *(Sanctuary → `/stage.html` doorway, unified cosmetics/command persistence, shared session lock, and Playwright smoke are queued next in `docs/STAGE-V1-PLAN.md` Phase 1.5.)*
- [x] **Rules Core Passport Persistence & Steam Readiness (`PR #66`, `0a109d2`):** Sparse v5-compatible `lifetimeXp`, `clutchWins`, permanent `ribbons[]` in `collection.mjs` / `progression.mjs` / `cloud-save.mjs` (Tier-2 accepted) + empirical Electron 45.5.0 Steam auth readiness.
- [x] **iOS & Android Native Auth Plugins, Build Targets & Transport Wiring (`PR #68`, `PR #71`, `PR #73`, `PR #76`):** `MythsealSessionPlugin.swift` + `MythsealSessionPlugin.java` (Keychain/Secure Enclave & Keystore/StrongBox/BiometricPrompt, `loggingBehavior: "none"`), `--target ios` & `--target android` generated §7.2 CSP + `build-config.mjs` native transport wiring (`0 B` web payload delta; `123.3 KiB` web gzip headroom).

---

## 4. Apple App Store `0.7.0` Resubmission Packet (`orchard-ios` + the owner)
- [ ] **Version Bump (`0.7.0`) & `orchard` Manifest Cutover:** Bump `package.json` / `package-lock.json` to `0.7.0`; update the orchard manifest `apps/mythseal.json` + re-render `ios/App/ci_scripts/ci_post_clone.sh` to branch on `CI_WORKFLOW` (`build:ios` Release vs `build:ios:staging` with `com.mythseal.game.staging` per OD4c); pass `orchard conform mythseal --check`.
- [ ] **App Privacy & `PrivacyInfo.xcprivacy`:** Update `ios/App/App/PrivacyInfo.xcprivacy` (`NSPrivacyCollectedDataTypes`: Email Address, User ID, Gameplay Content → App Functionality; `NSPrivacyTracking = false`) alongside `orchard` cutover and matching App Store Connect App Privacy answers.
- [ ] **Guideline 4.8 Check:** Confirm Sign in with Apple compliance if any third-party/social sign-in is offered (not triggered while first-party Email OTP only).
- [ ] **Fresh `1206×2622` App Store Screenshots:** Capture updated v0.7.0 screens (Cultural Artifact UI + Playmats, `/stage.html` 漸丹秘境, 4-round clash, Card Passport & Ribbons, T0 Trading Post).
- [ ] **Xcode Cloud `0.7.0` Build & Physical iPhone Recording (Guideline 2.1 / G6):** Install `0.7.0` via TestFlight on a physical iPhone running the latest iOS; verify G6 checklist (first launch offline, Face ID/Touch ID + email step-up deletion, reinstall Keychain wipe, token rotation, airplane mode), record review video, supply OD9(b) demo reviewer credentials & updated Notes, and resubmit!
