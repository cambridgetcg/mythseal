# Mythseal 萬象契 · iOS v0.7.0 App Store Submission Packet (Draft)

**Status:** `proposal · 2026-12-10` — draft prepared by `orchard-ios` for owner review and legal counsel review ([PLATFORM-AUTH-DESIGN-2026-12.md §10 OD6f](PLATFORM-AUTH-DESIGN-2026-12.md#10-owner-decisions)) before App Store Connect entry. Nothing in this draft is submitted or owner-approved except the dated owner decisions explicitly cited below from [GAME-DESIGN-V070.md §2 & §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner), [PLATFORM-AUTH-DESIGN-2026-12.md §10](PLATFORM-AUTH-DESIGN-2026-12.md#10-owner-decisions), and the owner's 2026-12-10 daily-claim values. **Updated 2026-12-11** for the owner's Decisions 36, 39, 41 and 42 ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#decided-by-the-owner-2026-12-11)): the iOS 0.7.0 build ships accounts without 萬象集市, so the Trading Post material here (screenshot 7, the review counterparty, and the 0.7.1 Trading Post note) becomes 0.7.1 material; the version bump, Mythseal's ownership and the Device ID answer are decided. **Updated 2026-12-14** for the owner's 2026-12-14 resubmission direction (`report#2c1143`): keep the open App Review submission (iOS `0.6.0 (4)`, sent back 2026-12-02 under Guideline 2.1 "Information Needed") and resubmit it with renewed `0.7.0` content (App Store Connect release option saved as "Manually release"; availability is 146 territories excluding the EU 27, China mainland, and Vietnam per D5; Shared Location and Dating age-rating answers are already "No"). §3.2 now answers Apple's six 2026-12-02 items in order for `0.7.0` with a physical-iPhone recording shot list, and §5 drafts refreshed `0.7.0` store listing copy in `zh-Hant` and `en-GB` (Decision 28 a). On `main`, `tools/build.mjs` already leaves 萬象集市 out of `--target ios` (Decision 36, PR #136) and `ios/App/App/PrivacyInfo.xcprivacy` already declares `NSPrivacyCollectedDataTypeDeviceID` (Decision 42, PR #144 `4394048`, merged 2026-12-14); the `0.7.0` version bump (Decision 39) remains a draft PR until the owner schedules the RC build, and Mindicraft's ownership assignment (Decision 41) is an open owner action.

**Binding inputs & build baseline:**
- **Publisher:** Mindicraft Limited (company 13782045; Apple Team ID `ZXUWDK4J3C`; [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md)).
- **Ownership (App Review guideline 5.2):** **Decided by the owner, 2026-12-11** (Decision 41): "Mindicraft owns it (Recommended)". Mindicraft Limited owns Mythseal's code, art and name, by a short written assignment from whoever holds them now. **Not yet done:** the assignment is an owner action.
- **Scope & release rules:** Optional email-code accounts and T0 Trading Post once its gates pass (OW1, OW2, OW4); no IAP, paid currency, or NFT/wallet UI (OW6; the owner's 2026-12-26 for-profit decision, OW10, adds none of them to this build); fixed review code for App Review (OW5 / OD9 b); the iOS 0.7.0 build ships accounts without 萬象集市, and the Trading Post comes to iPhone in 0.7.1 with its own review once it is open (Decision 36, 2026-12-11: "Ship accounts first (Recommended)"; built in PR #136, where `tools/build.mjs` leaves `trading-post-ui` out of `--target ios`); Stage stays on the web by URL only (Decision 1 a); store builds show 繁體中文 only (Decision 27 b); store listing languages are Traditional Chinese (`zh-Hant`) and English (U.K.) (Decision 28 a); iPhone-only build (Decision 29 a; portrait-only build setting per [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md), minimum **iOS 16.2** in `project.pbxproj` for native CSS `color-mix()` support); no in-app age question (Decision 9 a / OD15); LZ-01 and HL-01 cosmetics hidden (Decision 31 a); owner signs off art before store submission (Decision 22 b).
- **Store-build rules & companion records:** [V070-STORE-COMPLIANCE-CHECKLIST.md §0](V070-STORE-COMPLIANCE-CHECKLIST.md#0-store-build-rules-the-owners-decisions-2026-12-09), [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md), [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md), [MOBILE-RELEASE.md](MOBILE-RELEASE.md), [WX01-DROP-RATES.md](WX01-DROP-RATES.md), and [privacy.html](../privacy.html).

**Not done here (release-time / owner steps):**
- Version bump to `0.7.0` (`package.json`, `package-lock.json`, `account-client.mjs` `WEB_CLIENT_VERSION`, and Xcode Cloud `MARKETING_VERSION`). **Decided by the owner, 2026-12-11** (Decision 39): "0.7.0 just before the iOS build (Recommended)". The coming web deploy stays 0.6.1; one PR makes this bump right before the first iOS release-candidate or TestFlight build.
- Signing, bundle ID (`com.mythseal.game`), OD4c staging configuration (`com.mythseal.game.staging`), and `ios/App/ci_scripts/ci_post_clone.sh` workflow branching.
- Backend gates G3, G4, G5 and physical-iPhone verification (G6). The Trading Post gates (LG1–LG6 / LG9–LG11 / G-T) and the in-game `市集` Trading Post screen ([GAME-DESIGN-V070.md §3 item 5](GAME-DESIGN-V070.md#3-v070-release-scope)) are not part of the iOS 0.7.0 submission (Decision 36); they come with the iPhone's 0.7.1 review.
- Built on `main` from the owner's 2026-12-11 decisions: leaving `trading-post-ui` out of `--target ios` in `tools/build.mjs` (Decision 36, PR #136 `a46ce16`) and declaring `NSPrivacyCollectedDataTypeDeviceID` in `PrivacyInfo.xcprivacy` and `tests/native-projects.test.mjs` (Decision 42, PR #144 `4394048`, merged 2026-12-14).
- Runtime App Review secrets (`REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, `REVIEW_PASSWORD`; `REVIEW_TRADER_COUNTERPARTY_ID` only from 0.7.1, since 0.7.0 needs no counterparty account under Decision 36): set by the owner in Cloudflare Worker secrets only; **never committed to git**.

---

## 1. App Store Connect · App Privacy Answers (Draft)

These draft answers match the App target's [ios/App/App/PrivacyInfo.xcprivacy](../ios/App/App/PrivacyInfo.xcprivacy), [PLATFORM-AUTH-DESIGN-2026-12.md §6.9](PLATFORM-AUTH-DESIGN-2026-12.md#69-data-protection-basics-not-legal-advice), and [privacy.html](../privacy.html). **Decided by the owner, 2026-12-11** (Decision 42): "Add Device ID only (Recommended)". §1.2 and `PrivacyInfo.xcprivacy` both now declare all four types including Device ID (PR #144 `4394048`, merged 2026-12-14). Confirm the live deployed `https://mythseal.com/privacy.html` carries the v0.7.0 online-account, in-app deletion, retention, complaints, and younger-player sections before submitting.

### 1.1 Top-level answers

| App Store Connect Question | Draft Answer | Basis in Code / Design |
| --- | --- | --- |
| **Privacy Policy URL** | `https://mythseal.com/privacy.html` | Served on `mythseal.com`; linked from in-game rules dialog (`PRIVACY_URL`). |
| **Do you or your third-party partners collect data from this app?** | **Yes** | Optional 旅程閣 email-code accounts send data to `https://mythseal.com/api/native/v1/*` only if the player chooses to sign in. Default offline guest play makes zero network requests (`I1`). |
| **Data Used to Track You (`NSPrivacyTracking`)** | **None / No** | `NSPrivacyTracking = false`, `NSPrivacyTrackingDomains = []`. Zero ads, zero analytics/telemetry (O6), zero IDFA/ATT prompt, zero third-party tracking SDKs. |

### 1.2 Collected data types (mirrors `NSPrivacyCollectedDataTypes`)

Every declared data type is **optional** (collected only when the player signs in to a 旅程閣 account), **Linked to the User** (`NSPrivacyCollectedDataTypeLinked = true`), **Not Used for Tracking** (`NSPrivacyCollectedDataTypeTracking = false`), and collected solely for **App Functionality** (`NSPrivacyCollectedDataTypePurposeAppFunctionality`).

| App Store Connect Category | Data Type | `PrivacyInfo.xcprivacy` Constant | Purpose | Linked | Tracking | What Mythseal Collects & Why |
| --- | --- | --- | --- | :---: | :---: | --- |
| **Contact Info** | **Email Address** | `NSPrivacyCollectedDataTypeEmailAddress` | App Functionality | Yes | No | Entered voluntarily in 旅程閣 to receive 6-digit one-time sign-in codes (Supabase Auth via Resend) and step-up confirmation codes (`mythseal-mailer` via Resend), identify the account, and verify emailed privacy requests. Removed from the account record at in-app deletion; provider encrypted backups roll off within 7 days (operator database exports at most 7 days); Supabase Auth/API logs and Resend send logs follow vendor retention, and legacy `auth.audit_log_entries` rows remain until the OD8a purge ([privacy.html](../privacy.html); [PLATFORM-AUTH-DESIGN-2026-12.md §4.7](PLATFORM-AUTH-DESIGN-2026-12.md#47-account-deletion-in-the-game-web-phase-3-ios-v070)). |
| **Identifiers** | **User ID** | `NSPrivacyCollectedDataTypeUserID` | App Functionality | Yes | No | Server-assigned Supabase Auth UUID (`auth.users.id`), session identifier (`session_id` in `private_account.sessions`), and — once the T0 Trading Post ships on iPhone (0.7.1, Decision 36) — a separate pseudonymous `player_id` / public trader ID (`LG1`/`LG2`). Used to associate cloud backups, 30-day shelf copies, active device sessions, and Trading Post inventory with the signed-in account. |
| **User Content** | **Gameplay Content** | `NSPrivacyCollectedDataTypeGameplayContent` | App Functionality | Yes | No | Explicit cloud journey backups (`private_backup.journeys*`) and 30-day replaced-backup shelf copies (`private_backup.journey_shelf`) containing cards, levels, XP, decks, campaign clears, and match history; plus — once the T0 Trading Post ships on iPhone (0.7.1, Decision 36) — server-side tradable cards/coins, daily claims, preset-phrase listings/barter/wants, and wishlists (`game_ledger.*`). |
| **Identifiers** | **Device ID** | `NSPrivacyCollectedDataTypeDeviceID` | App Functionality | Yes | No | **Decided by the owner, 2026-12-11** (Decision 42); declared in `PrivacyInfo.xcprivacy` (PR #144 `4394048`, merged 2026-12-14). The per-install binding key `bk` (§1.4 item 1): the Worker keeps `HMAC(EMAIL_HMAC_KEY, bk)` as a known-device record for up to 400 days after last use, to protect sign-in against lockout abuse. Not an advertising or hardware identifier, and never shared with third parties. |

### 1.3 Categories explicitly **Not Collected** ("No" in App Store Connect)

- **Contact Info (other):** Name, Phone Number, Physical Address, Other User Contact Info — **No**.
- **Health & Fitness / Financial Info / Location / Sensitive Info / Contacts / Browsing History / Search History / Purchases:** **No** (zero IAP or payment flows in `0.7.0`; see §1.4 item 4 for the transient Trading Post region check).
- **User Content (other):** Photos or Videos, Audio Data, Emails or Text Messages, Customer Support, Other User Content — **No** (no chat, no free-text UGC in store builds under LG11).
- **Usage Data / Diagnostics / Advertising Data:** **No** (O6 prohibits telemetry; no analytics, ad, or crash-reporting SDK is bundled).

### 1.4 Operational & security items flagged for owner / counsel review (OD6f)

The design of record ([PLATFORM-AUTH-DESIGN-2026-12.md §6.9](PLATFORM-AUTH-DESIGN-2026-12.md#69-data-protection-basics-not-legal-advice)) declares three collected-data types: email address, user ID and gameplay content. The owner added Device ID on 2026-12-11 (Decision 42, items 1 and 4 below). Counsel (OD6f) should confirm the treatment of the following operational/security items before submission:

1. **Per-install cryptographic binding key (`bk`):** `MythsealSessionPlugin.swift` creates a Secure Enclave P-256 keypair (`bk`) per install (wiped and rotated on uninstall/reinstall via the `UserDefaults` install marker). The Worker (`server/account-api.mjs`, `server/auth-guard.mjs`) keeps `HMAC(EMAIL_HMAC_KEY, bk)` as a `device:<key>` known-device record under the email-HMAC `AuthGuard` Durable Object instance for up to 400 days after last use solely to preserve a known-device rate-limit bucket against sign-in lockout abuse (`PLATFORM-AUTH-DESIGN-2026-12.md` §4.3, §5.5a). It is not an advertising or hardware identifier and is never shared with third parties. Confirm whether Apple's **Device ID** category (App Functionality — security/fraud prevention, not tracking) remains omitted or should be added (`NSPrivacyCollectedDataTypeDeviceID` in `PrivacyInfo.xcprivacy` + `tests/native-projects.test.mjs`, and **Device ID** in App Store Connect). **Decided by the owner, 2026-12-11** (Decision 42): "Add Device ID only (Recommended)". Declare Device ID (App Functionality, linked to the user, not used for tracking) for `bk`, as in §1.2; counsel confirms under OD6f. **Built on `main` (PR #144 `4394048`, merged 2026-12-14):** `PrivacyInfo.xcprivacy` and `tests/native-projects.test.mjs` declare `NSPrivacyCollectedDataTypeDeviceID`.
2. **Generic device category code (`deviceCode`):** Fixed enum (`iphone` or `ipad`, never user-entered device names or serial numbers) stored in `private_account.sessions` (idle rows purged after 90 days) and as backup writer labels so players can identify and revoke their own sessions.
3. **Transient IP addresses & vendor operational logs:** Client IPs are processed transiently in Cloudflare edge rate-limiters — currently `AUTH_RATE_LIMIT` and `BACKUP_RATE_LIMIT` (60 s windows) in production `wrangler.jsonc`, with the split limiters (`AUTH_OTP_IP`, `AUTH_VERIFY_IP`, `ACCOUNT_SENSITIVE`, `PUBLIC_IP`, 60 s windows) and `AuthGuard` per-IP/64 counters (48 h) as the **target Phase 2+ production configuration** (currently bound in `wrangler.staging.jsonc`, not live in production yet) — and in vendor logs (Cloudflare, Supabase Auth/API logs, Resend send logs per vendor retention) strictly for abuse prevention and delivery.
4. **Trading Post region check (`request.cf.country`, transient, not stored):** If the T0 Trading Post ships under Decision 10 (a), trade writes and the daily claim read Cloudflare's `request.cf.country` (or an operator-configured `TRADING_COUNTRY_HEADER` proxy header) transiently in `server/ledger-api.mjs` (`assertTradingRegion`) to enforce the EU/EEA region hold (`451 REGION_HOLD`). The country code is evaluated per request and never stored or linked to the account; counsel should review it beside the IP items to confirm whether Apple's **Coarse Location** category remains "No". **Decided by the owner, 2026-12-11** (Decision 42): Coarse Location stays "No", because the country is read per request and never stored; counsel confirms under OD6f. The iOS 0.7.0 build has no Trading Post screen (Decision 36), so on iPhone this check first matters in 0.7.1.
5. **On-device biometrics (`NSFaceIDUsageDescription`):** Face ID / Touch ID / device passcode is evaluated solely on-device by iOS `LocalAuthentication` / Secure Enclave to authorise the local `dk` presence signature on account deletion. Biometric data never leaves the device and is never readable by the app.
6. **Local-only storage & user-initiated exports:** Local saves (`localStorage`, IndexedDB, `Library/mythseal/journey.v5.json`) stay on device (included in user-controlled iCloud/device backups only under the user's own iOS settings; Mindicraft never receives them). Exports use the iOS Share Sheet (`@capacitor/share`).

### 1.5 Required-Reason APIs in `ios/App/App/PrivacyInfo.xcprivacy`

| Category (`NSPrivacyAccessedAPIType`) | Reason | Owner / Why Required |
| --- | --- | --- |
| `NSPrivacyAccessedAPICategoryFileTimestamp` | `C617.1` | `@capacitor/filesystem` 8.1.5 (`ion-ios-filesystem` 2.0.1) `stat()` reads file creation/modification dates inside the app's own container (`Library/mythseal/`, `Cache`). Neither package ships its own privacy manifest. |
| `NSPrivacyAccessedAPICategoryUserDefaults` | `CA92.1` | `MythsealSessionPlugin.swift` reads/writes one app-scoped `UserDefaults.standard` boolean marker (`<bundleId>.session.installed.v1`) so fresh installs clear stale Keychain session items that may outlive app deletion. |

Audit note (2026-12-10): `@capacitor/share` 8.0.3 wraps `UIActivityViewController` only and calls no required-reason API; Capacitor 8.5.3's `capacitor-swift-pm` xcframeworks carry their own privacy manifests. No disk-space, system-boot-time, or active-keyboard required-reason API is called in `ios/App/App/` or either Capacitor plugin.

---

## 2. App Store Connect · Age Rating Answers (Draft)

> **Binding owner decisions:**
> - **Decision 9 (a) / OD15 (2026-12-09):** No age question or age gate in the app. Accounts rely on high-privacy defaults (guest play works offline with zero data collection; optional email-only backup account; no ads, analytics, tracking, or free-text chat), a plain-language younger-player section in `privacy.html`, a short UK AADC DPIA before Phase 3, and counsel review under OD6f.
> - **OW6, OW10:** No in-app purchases, no paid virtual currency, no real-money checkout, and no NFT/wallet functionality in the iOS build. The owner's 2026-12-26 decision that Mythseal is for profit (OW10, [ROADMAP](../ROADMAP.md#freely-chosen-game-direction)) adds none of these; each needs the owner's own yes, and these answers would then need redoing.

### 2.1 Honest handling of "Random Items" / Loot Boxes

**What the build actually contains:**
- In-game card packs — **WX-01 西行秘匣** (300 earned `金幣` or 1 earned `西行秘匣券` ticket for 3 cards; 12-pack and 24-pack boxes for 3,600 / 7,200 earned `金幣`), two frozen legacy earned-coin packs, and seeded loot rewards in 火焰山三連戰 ([WX01-DROP-RATES.md](WX01-DROP-RATES.md)).
- Not in the iOS 0.7.0 build (Decision 36); from 0.7.1, when the T0 Trading Post comes to iPhone: a server-side daily claim (`POST /api/v1/ledger/daily-claim`, Decision 4 c; **decided by the owner on 2026-12-10: 100 coins and 3 cards per day**).

**Key factual distinctions (must be stated honestly):**
1. **Zero purchases / zero real money:** Every pack and box uses **earned in-game coins (`金幣`) or earned `秘匣券` tickets** (`西行秘匣券`, awarded from volume clears and weekly tasks); nothing is purchasable. Players cannot buy coins, tickets, packs, boxes, or cards with real money anywhere in the app (no IAP, no external purchase links).
2. **Published in-game odds and non-random routes:** Exact whole-pack odds, the guaranteed 靈品/神品 rarity floor per pack, 12-pack dry-streak protection, and finite deterministic redemption routes (`西行印` exact-print exchange + first-clear Westward story AA choice) are published inside the game in Traditional Chinese.
3. **No pay-to-win or real-money value:** Alternate/special card art is purely cosmetic (identical combat stats to standard prints), and cards/coins have no cash-out path.

**How to answer in App Store Connect:**
- **Simulated Gambling / Real-Money Gambling:** **None / No.** There is no real-money wagering, casino simulation, or cash-out. The 4-round card game's 12-pill hidden allocation (`仙丹`) is deterministic tactical resource allocation, not gambling.
- **Loot Boxes / Chance-Based Activities — live-form check is governing (unchecked as of 2026-12-10; confirm on App Store Connect before submission under OD6f):** No hosted App Store Connect screen was contacted when drafting this packet, so the exact live questionnaire wording is **unchecked as of 2026-12-10**. (For context only: App Review Guideline 3.1.1 requires odds disclosure for randomized virtual items offered *for purchase*.)
  - **Governing instruction:** Read the exact wording shown on the live App Store Connect Age Rating screen at submission time (Apple expanded regional chance-based / loot-box prompts in 2025–2026). If the prompt is scoped to *purchasing* randomized virtual items / paid loot boxes, answer **No** (Mythseal has zero IAP and zero purchasable currency). If any prompt or regional question asks about *any* randomized card packs regardless of purchase, answer **Yes** honestly rather than risking a questionnaire mismatch. Regardless of the checkbox value, include the explicit earned-only WX-01 pack explanation in App Review Notes (§3.2).

### 2.2 Content descriptions & expanded questionnaire (draft)

| Questionnaire Item | Draft Answer | Rationale & Owner Check |
| --- | --- | --- |
| **Cartoon or Fantasy Violence** | **Infrequent/Mild** *(confirm vs None)* | Stylized Eastern mythology card duels compare Attack/Damage stats to reduce 12 Life (`生命`) with brief clash effects; zero blood, gore, or realistic violence. Answering **Infrequent/Mild** (typically **9+**) is safer against App Review reclassification than **None** (`4+`). **Owner to confirm.** |
| **Realistic Violence** | **None** | — |
| **Prolonged Graphic or Sadistic Realistic Violence** | **None** | — |
| **Profanity or Crude Humor** | **None** | — |
| **Mature/Suggestive Themes** | **None** | — |
| **Horror/Fear Themes** | **None** | Classical folklore figures (e.g., 白骨精) appear in restrained dark-fantasy silk/ink portraiture without gore or horror tropes; owner verifies during final visual review. |
| **Medical/Treatment Information** | **None** | — |
| **Alcohol, Tobacco, or Drug Use or References** | **None** | `仙丹` ("immortal elixir pills") are mythological energy beads used as tactical points in Chinese folklore, not real-world drugs or pharmaceuticals. |
| **Simulated Gambling** | **None** | No casino mechanics, betting, or wagering. |
| **Sexual Content or Nudity** | **None** | — |
| **Graphic Sexual Content and Nudity** | **None** | — |
| **Contests** | **None** | No sweepstakes or real-world prize contests. |
| **Gambling (Real-Money)** | **No** | Zero real-money wagering or cash-out. |
| **Loot Boxes / Chance-Based Items** | **Follow live-form check** *(draft **No** if scoped to paid items; unchecked as of 2026-12-10; see §2.1)* | WX-01 packs use earned in-game coins (`金幣`) or earned `秘匣券` tickets (nothing is purchasable), with zero IAP/purchase; disclosed transparently in App Review Notes. |
| **Unrestricted Web Access** | **No** | Bundled local WKWebView app with strict meta CSP (`connect-src 'self' https://mythseal.com`); no in-app web browser. The single external privacy link opens in Safari. |
| **Age Assurance / In-App Age Gate** | **No** | Binding **Decision 9 (a) / OD15**: no age question in the app; high-privacy defaults + younger-player section in `privacy.html`. |
| **Parental Controls / Content Filtering** | **No** | No ads, no IAP, no chat, no third-party content feed. |
| **User-Generated Content (UGC)** | **No** for 0.7.0 *(no Trading Post on iPhone, Decision 36)* · **Review under OD6f** for 0.7.1 *(when the T0 Trading Post ships)* | Without Trading Post: single-player offline game + private cloud backup only. With T0 Trading Post: under `LG11`, store builds show **zero free text** from other players (structured preset phrases only) plus Report Listing and Block Trader controls; verify against live App Store Connect UGC wording before submission. |
| **Messaging / Chat / Social Media / Audio-Video Calling** | **No** | No chat, no direct messaging, no social feed. |
| **Advertising** | **No** | Zero ads or ad SDKs. |
| **Dating & Relationships / Shared Location / Health & Wellness / AI Chatbot** | **No** | None present. *(Confirmed on live App Store Connect 2026-12-14: Shared Location and Dating are already set to "No".)* |
| **Made for Kids (Kids Category)** | **No** | General-audience strategy card game; do not enrol in the Kids Category. |

**Expected resulting rating:** **9+** (with *Cartoon or Fantasy Violence = Infrequent/Mild*), or **4+** if the owner selects *None*, subject to Apple's regional rating rules (and any Trading Post UGC/chance-based adjustments confirmed under OD6f).

---

## 3. App Store Connect · App Review Notes & Sign-In Flow (Draft — OD9 b)

> **Security rule (OD9 b, [V070-STORE-COMPLIANCE-CHECKLIST.md §1](V070-STORE-COMPLIANCE-CHECKLIST.md#1-non-negotiable-tier-0-invariants)):**
> **Never commit a real email address, 6-digit review code, password, HMAC, or counterparty ID to this repository.**
> The owner provisions `REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, and `REVIEW_PASSWORD` (and, from 0.7.1 only, `REVIEW_TRADER_COUNTERPARTY_ID`; 0.7.0 needs no counterparty account under Decision 36) as Cloudflare Worker secrets and rotates/recreates the review account before each submission ([PLATFORM-AUTH-DESIGN-2026-12.md §4.4 & §10 OD9](PLATFORM-AUTH-DESIGN-2026-12.md#10-owner-decisions)). At submission time, paste the live demo email and 6-digit fixed review code **only** into App Store Connect's private **App Review Information → Sign-In Information** fields.

### 3.1 How the OD9(b) fixed review code works (operator reference)

- Implemented in `server/account-api.mjs` (restricted strictly to `REVIEW_EMAIL` via constant-time comparison; protected by `AuthGuard` with 8 wrong attempts per 24 h; fails closed with `503` if secrets are incomplete or stale).
- When the reviewer enters `<REVIEW_EMAIL>` in 旅程閣 and taps **取得登入驗證碼** (`POST /api/native/v1/auth/otp`), the Worker returns `{ sent: true }` **without sending an outbound email** (subject to the standard per-address cooldown/cap so the flow is identical to normal sign-in).
- When the reviewer enters `<FIXED_6_DIGIT_REVIEW_CODE>` and taps **登入旅程閣** (`POST /api/native/v1/auth/verify`), the Worker checks the HMAC in constant time, signs the pre-created review user into Supabase Auth server-side, returns a standard sealed native session envelope (`X-Mythseal-Session`) stored in Keychain (`MythsealSessionPlugin`), and mints a **10-minute `recent-sign-in` step-up proof** (`su1.`, `STEP_UP_TTL_SECONDS = 600` in `server/auth-proofs.mjs`) held in memory.
- **Account deletion step-up for the reviewer:**
  - On a physical iPhone with Face ID / Touch ID / device passcode enabled, tapping **確認永久刪除帳戶** prompts device presence (`X-Mythseal-Presence`, Secure Enclave `dk`), which works at any time without needing an inbox.
  - If biometrics/passcode are unavailable or cancelled **within 10 minutes of sign-in**, `account-native-transport.mjs` automatically attaches the in-memory `recent-sign-in` step-up proof (`X-Mythseal-Step-Up`), so deletion completes without needing to read an email inbox.
  - **After 10 minutes without device presence:** the in-memory proof expires (`403 step_up_required`) and the UI falls back to **寄送電郵確認碼** (`POST /api/native/v1/account/step-up/otp`), which has **no** review-address bypass and mails a real code to `REVIEW_EMAIL`. Therefore, **if more than 10 minutes have passed since sign-in and Face ID / Touch ID / passcode is unavailable or cancelled, tap `登出`, sign in again with the same review email and 6-digit code, then delete straight away** (minting a fresh 10-minute `recent-sign-in` proof without needing inbox access).
  - Because permanent deletion genuinely deletes the review account's `auth.users` row (proving Apple Guideline 5.1.1(v)), the reviewer should test **deletion last**; if a resubmission is needed, the owner recreates the review account and rotates the code before resubmitting.
- **0.7.1 material (Decision 36, 2026-12-11; the 0.7.0 build ships no Trading Post screen and needs no counterparty account). When the T0 Trading Post ships on iPhone:** `server/ledger-api.mjs` automatically flags the verified `REVIEW_EMAIL` account as `review_sandbox`. It trades only with the owner-run `REVIEW_TRADER_COUNTERPARTY_ID` account under `REVIEW_TRADER_COIN_CAP` (default 500 coins), is exempt from the 24-hour new-account trading wait (`GAME-DESIGN-V070.md` §5), and hides review listings from real players.

### 3.2 Draft App Review Notes (copy into App Store Connect, substituting placeholders only in App Store Connect)

> **Context (App Review 2026-12-02 Guideline 2.1 "Information Needed"):** App Review sent back iOS `0.6.0 (4)` on 2026-12-02 asking for six numbered items in **App Review Information → Notes** before resubmission (physical-device recording, purpose & audience, setup & login credentials, external services, regional differences, and documentation for regulated/protected third-party material). The notes currently saved in App Store Connect still describe `0.6.0` ("no accounts") and claim an attachment that is not uploaded. The draft below replaces them in full for the `0.7.0` resubmission (optional email-code accounts, **no 萬象集市** per Decision 36).
>
> **Owner / Operator Pre-Paste Checklist (before clicking Resubmit):**
> 1. **Attach the actual video:** Record the `0.7.0` build on a physical iPhone running the latest iOS using the shot list below and attach it in App Store Connect **App Review Information → Attachment** so Item 1 is truthful.
> 2. **Enter credentials in Sign-In Information only:** Provision `REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, and `REVIEW_PASSWORD` on production (no `REVIEW_TRADER_COUNTERPARTY_ID` for `0.7.0`) and paste the live review email + 6-digit code strictly into **App Review Information → Sign-In Information** (never into git or the Notes text).
> 3. **Complete Decision 41 assignment:** Execute Mindicraft Limited's short written ownership assignment of Mythseal's code, artwork, and name before resubmitting so written proof is ready if App Review asks under Guideline 5.2.

#### Owner Physical-Device Recording Shot List (Apple Item 1 — latest iOS)

Record one continuous (or clearly ordered) screen capture on a physical iPhone running the latest iOS against the submitted `0.7.0` build:

| Clip | Flow Shown | Key UI Proof Points (Actual `zh-Hant` Labels) |
| :---: | --- | --- |
| **1a** | **Cold launch & offline guest play** | Launch from Home Screen with no sign-in prompt; show `洞府` (Home), open `遊歷` / `對弈` (play or step through a 4-round clash with 12 Life & 12 Pills), open `藏卡` (`同行記` Card Passport), and open `市集` (`WX-01 西行秘匣` opened with earned `金幣` / `秘匣券`, zero IAP/price tags). |
| **1b** | **Account registration & sign-in** | Tap `旅程閣` (top-right hexagonal seal button). In the `雲端旅程` panel, enter the review email (or test email), tap **取得登入驗證碼**, enter the 6-digit code, and tap **登入旅程閣** — showing the `已登入` header. |
| **1c** | **Cloud backup, restore & controls** | Tap **備份此裝置** (confirm cloud backup timestamp updates), then briefly open **裝置與登入紀錄**, **30 日暫存架**, and **下載帳戶資料** (showing the iOS Share Sheet JSON export). |
| **1d** | **In-app permanent account deletion (5.1.1 v)** | Tap **刪除帳戶** → show the `永久刪除萬象契帳戶？` dialog and the unchecked `同時清除此裝置上的本機旅程（預設不勾選）` box → tap **確認永久刪除帳戶** → show the Face ID / Touch ID / passcode prompt (or 10-minute recent-sign-in / email code step-up) → show the `帳戶已永久刪除（收據編號：…）` confirmation and return to guest play. |
| **1e** | **Reinstall / Keychain hygiene *(if included)*** | Delete and reinstall the app (or show a fresh install cold launch), opening `旅程閣` to confirm the reinstalled app starts cleanly signed out with zero stale Keychain session (`MythsealSessionPlugin.swift` clears leftover Keychain items on first launch via its `UserDefaults` install marker). |

*(UGC reporting/blocking and paid content are not applicable to `0.7.0`: there is no player trading, chat, or public UGC in this binary under Decision 36, and zero In-App Purchases.)*

#### Paste-Ready `0.7.0` App Review Notes (`3,973 / 4,000` chars — answers Apple's 2026-12-02 Items 1–6 in order)

```text
Thank you for reviewing Mythseal (萬象契) v0.7.0. This resubmission updates 0.6.0 (4) with optional email-code cloud backup accounts (plus in-app deletion) and answers your 2026-12-02 Guideline 2.1 items 1–6 below.

1. SCREEN RECORDING (PHYSICAL DEVICE, LATEST iOS)
- Attached: physical-iPhone recording (latest iOS) of v0.7.0 from launch showing offline guest play (洞府 Home, 遊歷/對弈 4-round battle, 藏卡 Card Passport, 市集 earned packs), 旅程閣 email-code sign-in, backup (備份此裝置), sessions (裝置與登入紀錄), 30-day shelf (30 日暫存架), data export (下載帳戶資料), permanent deletion (刪除帳戶 → 確認永久刪除帳戶) with step-up and receipt, and fresh-install Keychain reset (if shown).
- UGC reporting/blocking: N/A in v0.7.0 (single-player + private cloud backup only; no chat, public profiles, or player trading).
- Paid content / IAP: None. Zero IAP, paid currency, or external purchases. Card packs (WX-01 西行秘匣 & legacy packs) use earned 金幣 or 西行秘匣券 only, with full odds shown in-app.

2. PURPOSE & TARGET AUDIENCE
- Offline-first single-player tactical card game inspired by Eastern mythology: 8-card (<=25★) decks from 39 characters (4 factions), 4-round open-hand duels with 12 hidden Elixir Pills (仙丹), 66 solo encounters, Fire Mountain 3-battle trial, and offline AI Arena.
- General-audience strategy/card players (not Kids Category). UI is Traditional Chinese (繁體中文). No account required; optional email-code accounts add manual cross-device backup.

3. SETUP & LOGIN CREDENTIALS
- Guest play needs no setup or network: launch and play offline via 洞府 or the bottom dock (洞府/遊歷/對弈/藏卡/市集).
- Account sign-in (fixed review code in Sign-In Information — no inbox needed):
  1) Tap 旅程閣 (top-right hexagonal seal icon).
  2) In 雲端旅程, enter the Sign-In Information email and tap 取得登入驗證碼.
  3) Enter the 6-digit code from Sign-In Information and tap 登入旅程閣.
  4) Test 備份此裝置, 恢復雲端旅程, 裝置與登入紀錄, 30 日暫存架, and 下載帳戶資料 (JSON Share Sheet).
- Cloud backup may ask the player to update when a newer version is required; offline play is never blocked.
- Deletion (5.1.1(v)) — TEST LAST: tap 刪除帳戶 → 確認永久刪除帳戶. Face ID / Touch ID / passcode confirms deletion; if unavailable/cancelled within 10 min of sign-in, our recent-sign-in proof authorises it automatically. After 10 min without biometrics/passcode, tap 登出, sign in again, and delete immediately. Permanently deletes the server account (local guest play stays unless erase-local is ticked).

4. EXTERNAL SERVICES (DATA, AUTH, PAYMENTS, AI)
- Guest play makes zero network requests. When signed in to 旅程閣:
  * Data / Edge API: Cloudflare Workers, Durable Objects (rate limits / lockout protection), KV (10-day erasure list) at https://mythseal.com/api/native/v1/* (strict CSP).
  * Data / Auth: Supabase Auth & Postgres (London, eu-west-2) for email OTP, sessions, backups, shelf, and deletion. No third-party/social login (Guideline 4.8 N/A).
  * Email: Resend (6-digit login/security codes only).
  * Payments: None (zero IAP, payment SDKs, or crypto/NFT/wallet code).
  * AI: None at runtime (opponent AI is local deterministic JS; zero external AI/LLM APIs).
  * Ads / Analytics / Tracking: None (NSPrivacyTracking = false).

5. REGIONAL AVAILABILITY & FEATURE PARITY
- Offered in 146 App Store territories, intentionally excluding EU 27, China mainland, and Vietnam (D5 decision, 2026-12-01).
- Identical v0.7.0 build and features across all 146 territories (no regional differences).

6. REGULATED / PROTECTED THIRD-PARTY MATERIAL & OWNERSHIP
- Sources: Public-domain classical Chinese folklore/literature only (山海經, 西遊記, 封神演義, 白蛇傳). All code, rules, writing, illustrations, UI, and procedural Web Audio are original; no third-party copyrighted IP, TV/film stills, or stock audio.
- Regulated content: None (no gambling, paid loot boxes, crypto/NFTs, financial/health services, or social UGC).
- Ownership (5.2): Published by Mindicraft Limited (UK company 13782045), holding rights to Mythseal code, artwork, and name by written assignment (available on request).
```

#### Repo Evidence Map (Operator Verification for Items 1, 4, 5 & 6 — do not paste into App Store Connect)

| Review Item | Repo Ground Truth |
| --- | --- |
| **1 (Reinstall / Keychain)** | `ios/App/App/MythsealSessionPlugin.swift` (`ensureFreshInstallState`, `UserDefaults` marker `<bundleId>.session.installed.v1`, `CA92.1`) wipes any leftover Keychain envelope and `bk`/`dk` keys on fresh install. |
| **3 (Exact UI Labels)** | `account-ui.mjs`: `旅程閣`, `雲端旅程` panel (no sub-tab), `取得登入驗證碼`, `登入旅程閣`, `備份此裝置`, `恢復雲端旅程`, `裝置與登入紀錄`, `30 日暫存架`, `下載帳戶資料`, `刪除帳戶`, `確認永久刪除帳戶`, `同時清除此裝置上的本機旅程（預設不勾選）`, `登出`. |
| **4 (External Services)** | Cloudflare Workers + `AuthGuard` DO + `ERASURE_LIST` KV + Rate Limits (`wrangler.jsonc`, `wrangler.staging.jsonc`, `server/account-api.mjs`, `server/auth-guard.mjs`); Supabase Auth/Postgres London `eu-west-2` (`@supabase/supabase-js`, `supabase/migrations/20261211000000_account_deletion.sql`, `privacy.html`); Resend (`https://api.resend.com/emails` via Supabase SMTP & `server/mailer-worker.mjs`); strict iOS CSP `connect-src 'self' https://mythseal.com` (`tools/build.mjs`); zero payment/ad/analytics/runtime-AI SDKs (`package.json`, `ios/App/CapApp-SPM/Package.swift`, local heuristic AI in `engine.mjs`). |
| **5 (Territory Availability)** | App Store Connect Pricing & Availability (read 2026-12-14, `report#2c1143`): 146 territories, excluding EU 27, China mainland, and Vietnam per owner's 2026-12-01 D5 decision; EU DSA trader status not configured. |
| **6 (Sources & Ownership)** | Public-domain classical Chinese sources (`docs/CHARACTERS.md`, `docs/EXPANSION-WX01.md`, `docs/CAMPAIGN-AND-EVENTS.md`); art provenance & procedural audio (`docs/ART.md`, `docs/ART-*.md`, `experience.mjs`); publisher Mindicraft Limited (company 13782045, Team ID `ZXUWDK4J3C`, `docs/IOS-FIRST-FLIGHT.md`); ownership Decision 41 (`docs/GAME-DESIGN-V070.md` §12 — written assignment remains an owner action before final resubmit). |

> **Future `0.7.1` reference only (DO NOT paste into `0.7.0` App Store Connect — Decision 36 omits `萬象集市` from `0.7.0`):** When `萬象集市` ships on iPhone in `0.7.1`, add a section covering earned-only server cards/coins (no cash-out), zero free-text UGC (`LG11` preset phrases + Report Listing / Block Trader controls), and the isolated `REVIEW_TRADER_COUNTERPARTY_ID` review sandbox (500-coin cap, exempt from the 24-hour new-account wait).

---

## 4. App Store Screenshot Plan (Draft)

### 4.1 Hard rules for every screenshot

Derived from [GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner) and [V070-STORE-COMPLIANCE-CHECKLIST.md §0](V070-STORE-COMPLIANCE-CHECKLIST.md#0-store-build-rules-the-owners-decisions-2026-12-09):

1. **iPhone only (Decision 29 a); portrait-only build ([IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md)):** `TARGETED_DEVICE_FAMILY = 1`, `UISupportedInterfaceOrientations = [UIInterfaceOrientationPortrait]`, `IPHONEOS_DEPLOYMENT_TARGET = 16.2`. Produce **no iPad screenshots** and **no landscape screenshots**.
2. **Real store build UI in 繁體中文 only (Decision 27 b):** Capture directly from the submitted `--target ios` release candidate (`LOCALE_SCOPE = 'store'`). Every in-app screenshot shows the real Traditional Chinese UI with **no language selector** in `聲息與節奏`.
3. **Store listing languages (Decision 28 a):** Prepare App Store Connect metadata and optional framed caption banners for **Traditional Chinese (`zh-Hant`)** and **English (U.K.)** (`en-GB`) only (retire any 4-language v0.6.2 drafts; C20). Keep the underlying in-app screen captures genuinely `zh-Hant` in both listings so they match what the user sees on launch.
4. **Show ONLY what the submitted build exposes (C20, §0):**
   - **NEVER include `/stage.html` (the Stage)** — web-only by URL (Decision 1 a).
   - **NEVER include wallet, SIWE, ERC-721, NFT, or on-chain screens** — retired/excluded (OW6, I3).
   - **NEVER include `liaozhai.html`, `honglou.html`, `atelier.html`, or hidden LZ-01/HL-01 cosmetics** — preview-only / hidden (Decision 31 a; only the 4 shipped playmats and 3 shipped sleeves appear).
   - **NEVER screenshot `market-proto.html`** — preview-only. **No Trading Post shot for 0.7.0:** the 0.7.0 binary ships no 萬象集市 (Decision 36, 2026-12-11); shot 7 is 0.7.1 material.
   - **NEVER expose personal email addresses or real account credentials** in any `旅程閣` capture.
5. **Technical specs & proposed owner sign-off:**
   - Format: PNG or JPEG, **opaque (no alpha channel)**, 1–10 screenshots per display slot.
   - Display sizes (**unchecked as of 2026-12-10 — confirm live App Store Connect Screenshot Specifications before capture**): App Store Connect generally requires one large iPhone portrait size (e.g., 6.9" at `1320×2868`, `1290×2796`, or `1260×2736`, or 6.5" depending on current Apple spec, scaled down automatically) and treats smaller sizes such as 6.3" (`1206×2622` / `1179×2556`) as optional unless the live form says otherwise. Capture at clean native device resolution with real iOS status-bar/Dynamic Island safe-area insets.
   - Proposed step (derived from Decision 22 b's pre-submission art sign-off, not itself an owner decision): the owner reviews and signs off all final screenshots before App Store submission.

### 4.2 Shot list

Leading names (`洞府`, `對弈`, `遊歷`, `藏卡`, `市集`) are the actual bottom-dock destinations in `--target ios`; the subtitles after `—` are descriptive shot labels, not in-app screen names.

| # | Destination & Descriptive Shot Label | What Is Shown | Caption Focus (`zh-Hant` / `en-GB` draft) | Include Condition |
| :---: | --- | --- | --- | --- |
| **1** | **洞府 — Home Sanctuary** *(descriptive)* | Cultural Artifact lacquer shell, 3-card active deck fan, `霧隱渡口` / current route plaque, 5-destination dock (`洞府 / 遊歷 / 對弈 / 藏卡 / 市集`), `旅程閣` seal button, shipped playmat backdrop. | `四張戰卡，十二枚仙丹` / *4 Cards. 12 Pills. Every Round Counts.* | Always |
| **2** | **對弈 — Battle Planning** *(descriptive)* | Single-table view showing both 4-card public hands, 12 Life (`生命`), 12 Pills (`仙丹`), pill allocation control & `怒擊` (Fury) toggle, equipped playmat & sleeve. | `明牌暗注，四回合決勝` / *Open Hands, Hidden Bids Across 4 Rounds* | Always |
| **3** | **對弈 — Clash Reveal** *(descriptive)* | Live clash reveal modal comparing both cards, pill spend, attack totals, and faction resonance (with clean zh-Hant combat log). | `以寡敵眾，智奪先手` / *Outsmart, Bluff, and Turn the Clash* | Always |
| **4** | **遊歷 — World Map & Campaign** *(descriptive)* | Painted volume map with the jade travel piece, unlocked encounter nodes across the 66-encounter, five-volume campaign (or `火焰山三連戰` activity entry). | `踏遍山海，歷練群英` / *66 Encounters Across Five Mythic Volumes* | Always |
| **5** | **藏卡 — Collection & Card Passport** *(descriptive)* | Card detail / `同行記` Card Passport showing individual copy Lv, `靈韻` temperament, `圓滿` mastery, `同行戰印` ribbons, or the 8-card ≤25★ deck builder. | `每張戰卡，皆有同行印記` / *Build 8-Card 25★ Decks with Individual Card History* | Always |
| **6** | **市集 — WX-01 Earned Packs** *(descriptive)* | `市集` WX-01 pack screen or wax-ribbon unsealing reveal showing earned-coin cost (`300 金幣`) or earned `秘匣券` ticket, 12-pack protection progress, and in-game odds access — zero real-money pricing. | `遊歷得幣，啟匣尋緣` / *Earn Coins Through Play — Open Packs with Published Odds* | Always |
| **7** | **市集 — T0 Trading Post** *(descriptive, conditional — omitted in v0.7.0)* | Integrated `市集` Trading Post stall/barter view using structured preset tags (`LG11`), earned-only server cards/coins, Report/Block actions, zero wallet/NFT UI. | `以契易契，公平流轉` / *Trade Earned Cards & Coins — No Cash-Out* | **Omitted for v0.7.0** (owner 2026-12-11 decision "Ship accounts first" / Apple 2.5.19: `--target ios` leaves `trading-post-ui.mjs` out until 0.7.1; never use `market-proto.html`) |

*(For 0.7.0, which omits Shot 7 under Decision 36, keep the focused 6-shot set above — or optionally add a clean **旅程閣** cloud backup/restore shot showing the unauthenticated welcome screen with zero personal email visible.)*

### 4.3 Reproducible capture script (C20)

Use [`tools/capture-ios-screenshots.mjs`](../tools/capture-ios-screenshots.mjs) to generate deterministic, opaque RGB (`colorType = 2`, no alpha channel) portrait `zh-Hant` PNGs directly from a local `npm run build:ios` output on an explicit loopback port (never committed to Git — defaults to ignored `test-results/ios-screenshots/<preset>` and refuses tracked repo paths):

```sh
# 1. Build the store target (LOCALE_SCOPE='store', no Stage)
npm run build:ios

# 2. Serve dist/ on an explicit loopback port from your seat block (e.g. 4342; stop server when done)
python3 -m http.server 4342 --bind 127.0.0.1 --directory dist &
SRV_PID=$!

# 3. Capture the 6 always-included portrait zh-Hant shots at iPhone 6.9" (1320x2868)
GAME_URL=http://127.0.0.1:4342 node tools/capture-ios-screenshots.mjs \
  --size 6.9-1320 \
  --out test-results/ios-screenshots/6.9-1320

# Optional (0.7.1+ only): include conditional Shot 7 ONLY when the served --target ios
# build actually ships trading-post-ui.mjs in release.json (refused on v0.7.0 builds):
GAME_URL=http://127.0.0.1:4342 node tools/capture-ios-screenshots.mjs \
  --size 6.3-1179 \
  --out test-results/ios-screenshots/6.3-1179-tp \
  --include-trading-post

kill "$SRV_PID"
```

| Preset ID | Display Slot | CSS Viewport (`@3x`) | Output PNG Dimensions | Safe-Area Insets (`top / bottom`) |
| --- | --- | :---: | :---: | :---: |
| `6.9-1320` *(default)* | iPhone 6.9" portrait | `440 × 956` | `1320 × 2868` (opaque RGB) | `59 px / 34 px` |
| `6.9-1290` | iPhone 6.9" portrait | `430 × 932` | `1290 × 2796` (opaque RGB) | `59 px / 34 px` |
| `6.9-1260` | iPhone 6.9" portrait | `420 × 912` | `1260 × 2736` (opaque RGB) | `59 px / 34 px` |
| `6.3-1206` | iPhone 6.3" portrait | `402 × 874` | `1206 × 2622` (opaque RGB) | `59 px / 34 px` |
| `6.3-1179` | iPhone 6.3" portrait | `393 × 852` | `1179 × 2556` (opaque RGB) | `59 px / 34 px` |

**Built-in guards & verification record (2026-12-11):**
- Refuses missing or non-loopback `GAME_URL`, refuses non-store builds (`release.json` must be `ios` or `native` with `/stage.html` returning `404`), refuses landscape/iPad presets, refuses tracked repo output paths, strips Playwright's PNG alpha channel (`colorType = 2`), and fails on any horizontal overflow, non-`zh-Hant` `lang`, `#experience-locale` picker, Stage/wallet/NFT copy, personal email, or local path text.
- Verified on 2026-12-11 in headless Chromium against `npm run build:ios` (`dist/` on `127.0.0.1:4342`): generated 6 opaque RGB `1320×2868` PNGs (`01-home-sanctuary.png` through `06-market-wx01-packs.png`), 0 console/page errors, 0 external network requests, and confirmed `--include-trading-post` now fails fast on v0.7.0 iOS builds (PR #136, Decision 36). *(Historical: an earlier 2026-12-11 run prior to Decision 36's PR #136 also verified 7 opaque RGB `1179×2556` PNGs with `--include-trading-post`, adding `07-market-trading-post.png`; that 7-shot mode applies again only once a 0.7.1+ iPhone build ships `trading-post-ui.mjs`.)*
- **Limit:** Headless Chromium captures against `dist/` are reproducible draft/review artifacts, not physical-iPhone WKWebView captures; live App Store Connect size confirmation, physical-device check (G6), and owner visual sign-off (Decision 22 b) remain required before submission.

---

## 5. App Store Connect · 0.7.0 Store Listing Copy (Draft — Decision 28 a)

> **Locales (Decision 28 a):** Traditional Chinese (`zh-Hant`) and English (U.K.) (`en-GB`) only — matching the App Store Connect listing languages and retiring earlier 4-language `v0.6.2` drafts (`C20`).
> **Scope honesty (`0.7.0`):** Describes strictly what `--target ios` ships (`39` characters, `53` printings, `66` solo encounters + `火焰山三連戰` + offline AI Arena, `4` playmats / `3` sleeves, optional `旅程閣` email-code cloud backup, zero IAP/ads/tracking). Omits `/stage.html` (Decision 1 a), omits `萬象集市` player trading (Decision 36), omits hidden LZ-01/HL-01 cosmetics (Decision 31 a), and states honestly in `en-GB` that the `0.7.0` in-app interface is Traditional Chinese (Decision 27 b).
> **First release note:** Because `0.7.0` resubmits the initial new App Store release, App Store Connect does not require a "What's New in This Version" field.
> **Owner review required** before Claude pastes these fields into App Store Connect.

### 5.1 Field-Limit Summary (Apple App Store Connect)

> **Byte vs character note:** Apple's App Store Connect `Keywords` limit is **100 UTF-8 bytes** (each CJK character takes 3 bytes), whereas `Promotional Text` (`170`) and `Description` (`4,000`) are character limits.

| Locale | Promotional Text (`≤ 170` chars) | Description (`≤ 4,000` chars) | Keywords (`≤ 100` UTF-8 bytes) |
| --- | :---: | :---: | :---: |
| **Traditional Chinese (`zh-Hant`)** | `59 / 170` chars | `635 / 4,000` chars | `99 / 100` bytes *(41 chars)* |
| **English (U.K.) (`en-GB`)** | `164 / 170` chars | `1,905 / 4,000` chars | `98 / 100` bytes *(98 chars)* |

### 5.2 Traditional Chinese (`zh-Hant`)

**Promotional Text (`59 / 170` chars):**

```text
四張明牌、十二枚仙丹，一念定勝負。66 關山海與西行單人戰役，離線即玩、零廣告零課金，另設可選「旅程閣」電郵雲端備份。
```

**Description (`635 / 4,000` chars):**

```text
《萬象契》是一款取材自東方古典神話的單人策略卡牌對弈遊戲。沒有自動掛機，也沒有付費數值——每局四回合，雙方手牌全程公開，勝負全憑你如何分配十二枚仙丹與「怒擊」時機。

【明牌暗注，四回合博弈】
• 雙方各持四張明牌、十二點生命與十二枚仙丹，同步暗注出牌，讀懂對手意圖、以寡敵眾。
• 雲闕、赤燼、月隱、森羅四大陣營互相牽制；組建 8 張、總星級不超過 25★ 的專屬牌組。

【山海至西行，六十六場單人歷練】
• 收錄 39 位原創與古典神話角色、53 種卡面版本（含異畫、領契、墨卷與天工等純外觀異品），屬性與基礎卡完全一致。
• 橫跨山海、西遊、封神、白蛇四篇初卷與《西行續卷・無字經的回聲》六卷共 66 場戰役，並設「火焰山三連戰」連戰試煉與離線演武對弈。
• 每張戰卡皆有獨立「同行記」履歷：記錄歷練等級（上限 Lv.5）、靈韻、圓滿重數與同行戰印；亦可透過同名傳承凝練修為，並自由搭配 4 款傳統工藝棋席與 3 款卡背。

【遊歷得幣，無廣告、無內購】
• 所有秘匣（含「WX-01 西行秘匣」）皆以遊歷與任務獲得的遊戲金幣或秘匣券開啟，遊戲內不設任何內購、付費貨幣或抽獎儲值。
• 完整公開各秘匣機率、保底與「西行印」指定兌換途徑。

【離線優先，可選雲端備份】
• 首次開啟即可離線以訪客身分完整遊玩，零廣告、零追蹤。
• 如需跨裝置保存進度，可在「旅程閣」以電郵一次性驗證碼登入，隨時手動備份、恢復、管理已登入裝置、匯出帳戶資料，或於遊戲內永久刪除帳戶。
```

**Keywords (`99 / 100` UTF-8 bytes; `41` chars):**

```text
卡牌,策略,單人,對弈,牌組,神話,山海經,西遊記,封神,白蛇,離線,回合制,水墨
```

### 5.3 English (U.K.) (`en-GB`)

**Promotional Text (`164 / 170` chars):**

```text
Four open cards. Twelve hidden pills. 66 mythic solo encounters with zero ads or in-app purchases, plus optional email-code cloud backup. UI in Traditional Chinese.
```

**Description (`1,905 / 4,000` chars):**

```text
Mythseal is a single-player tactical card game inspired by classical Eastern mythology. Both four-card hands stay face up throughout every four-round duel — victory comes from reading your opponent, managing twelve hidden Elixir Pills, and choosing when to commit Fury.

OPEN HANDS, HIDDEN BIDS
• Play tight four-round duels with 12 Life, 12 Pills, and simultaneous concealed allocation.
• Combine four mythic factions into an 8-card deck capped at 25 Stars, balancing synergies, control, and decisive turn-overs.

66 SOLO ENCOUNTERS & LIVING CARD HISTORY
• Collect 39 distinct characters across 53 card printings — including purely cosmetic alternate, ink-scroll, and lacquer editions with identical combat stats.
• Journey through 18 classical chapters (Classic of Mountains and Seas, Journey to the West, Investiture of the Gods, and White Snake) and 48 continuation encounters in Echoes of the Wordless Sutra, plus the three-battle Fire Mountain trial and offline AI Arena.
• Every individual copy keeps its own Card Passport tracking level (capped at Lv.5), temperament, mastery, and battle ribbons, paired with 4 traditional craft playmats and 3 card sleeves.

EARNED THROUGH PLAY — ZERO IAP, ZERO ADS
• Every card pack (including WX-01) is opened solely with earned in-game coins or earned tickets. There are no in-app purchases, no paid currencies, no ads, and no cross-app tracking.
• Full pack odds, 12-pack protection, and deterministic card exchanges are published inside the game.

OFFLINE FIRST, OPTIONAL CLOUD BACKUP
• Play the complete game offline as a guest from first launch with no account required.
• Optionally sign in via Journey Archive with a 6-digit email code to manually back up or restore your save across devices, inspect sessions, export your data, or permanently delete your account in-app.

LANGUAGE NOTE
• The in-app interface for v0.7.0 is in Traditional Chinese (繁體中文).
```

**Keywords (`98 / 100` UTF-8 bytes; `98` ASCII chars):**

```text
card game,tactical,strategy,deckbuilder,solo,offline,mythology,duel,turn based,collectible,eastern
```

---

## 6. Pre-Submission Verification Checklist (Before Pressing Submit)

- [x] `ios/App/App/PrivacyInfo.xcprivacy` passes `plutil -lint` and `tests/native-projects.test.mjs` and matches §1 verbatim, Device ID included (Decision 42; built on `main` in PR #144 `4394048`, merged 2026-12-14).
- [ ] `https://mythseal.com/privacy.html` is live with the v0.7.0 online-account, in-app deletion, retention, complaints, and younger-player text.
- [ ] Owner and counsel (OD6f) have signed off §1 (App Privacy — replacing the current "Data Not Collected" App Store Connect label after counsel sign-off, including the owner's 2026-12-11 Device ID and Coarse Location answers in §1.4, Decision 42), §2 (Age Rating, including live loot-box/UGC wording and Fantasy Violence tier; Shared Location and Dating confirmed "No" on 2026-12-14), and the short UK AADC DPIA (Decision 9 a / OD15).
- [ ] Backend gates G3, G4, G5 have passed (the Trading Post gates LG1–LG6, LG9–LG11 and G-T come with 0.7.1, Decision 36); `NATIVE_ENABLED = "true"` in production before App Review (`I8`).
- [ ] OD9(b) review secrets (`REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, `REVIEW_PASSWORD`; no `REVIEW_TRADER_COUNTERPARTY_ID` for 0.7.0) are provisioned and verified by the owner on production; credentials pasted only into App Store Connect Sign-In Information.
- [ ] Physical iPhone G6 gate passes on the exact `0.7.0` release candidate built with `npm run build:ios` (`apiOrigin === https://mythseal.com`, no Stage, no 萬象集市 (Decision 36), `LOCALE_SCOPE = 'store'`, `IPHONEOS_DEPLOYMENT_TARGET = 16.2` across `project.pbxproj` so WebKit natively supports CSS `color-mix()`, verified by `tests/ios-color-mix-target.test.mjs`), and the owner's physical-device screen recording (§3.2 Item 1 shot list) is attached in App Store Connect.
- [ ] App Review Notes (§3.2, answering Apple's 2026-12-02 Guideline 2.1 items 1–6 in order) and refreshed `zh-Hant` / `en-GB` store listing copy (§5) are owner-reviewed and pasted into App Store Connect, replacing the old `0.6.0` notes; release option remains "Manually release" and availability remains 146 territories (excluding EU 27, China mainland, and Vietnam per D5).
- [ ] Final screenshots follow §4 (iPhone portrait only, `zh-Hant` UI, no Stage, no wallet UI, no Trading Post shot in 0.7.0, live App Store Connect size spec verified) and are reviewed by the owner before submission (proposed step, derived from Decision 22 b's pre-submission art sign-off).
- [ ] The PR that bumps the version to `0.7.0` merged right before the first iOS release-candidate or TestFlight build, not earlier; the coming web deploy stays 0.6.1 (Decision 39).
- [ ] Mindicraft Limited's written ownership assignment of Mythseal's code, art and name is done (Decision 41; an owner action, App Review guideline 5.2).
