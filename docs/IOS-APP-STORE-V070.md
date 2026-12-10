# Mythseal 萬象契 · iOS v0.7.0 App Store Submission Packet (Draft)

**Status:** `proposal · 2026-12-10` — draft prepared by `orchard-ios` for owner review and legal counsel review ([PLATFORM-AUTH-DESIGN-2026-12.md §10 OD6f](PLATFORM-AUTH-DESIGN-2026-12.md#10-owner-decisions)) before App Store Connect entry. Nothing in this draft is submitted or owner-approved except the dated owner decisions explicitly cited below from [GAME-DESIGN-V070.md §2 & §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner) and [PLATFORM-AUTH-DESIGN-2026-12.md §10](PLATFORM-AUTH-DESIGN-2026-12.md#10-owner-decisions).

**Binding inputs:**
- **Publisher:** Mindicraft Limited (company 13782045; Apple Team ID `ZXUWDK4J3C`; [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md)).
- **Scope & release rules:** Optional email-code accounts and T0 Trading Post once its gates pass (OW1, OW2, OW4); no commercialization, IAP, paid currency, or NFT/wallet UI (OW6); fixed review code for App Review (OW5 / OD9 b); Stage stays on the web by URL only (Decision 1 a); store builds show 繁體中文 only (Decision 27 b); store listing languages are Traditional Chinese (`zh-Hant`) and English (U.K.) (Decision 28 a); iPhone-only portrait build (Decision 29 a); no in-app age question (Decision 9 a / OD15); LZ-01 and HL-01 cosmetics hidden (Decision 31 a); owner signs off store art before submission (Decision 22 b).
- **Store-build rules & companion records:** [V070-STORE-COMPLIANCE-CHECKLIST.md §0](V070-STORE-COMPLIANCE-CHECKLIST.md#0-store-build-rules-the-owners-decisions-2026-12-09), [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md), [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md), [MOBILE-RELEASE.md](MOBILE-RELEASE.md), [WX01-DROP-RATES.md](WX01-DROP-RATES.md), and [privacy.html](../privacy.html).

**Not done here (release-time / owner steps):**
- Version bump to `0.7.0` (`package.json`, `package-lock.json`, `account-client.mjs` `WEB_CLIENT_VERSION`, and Xcode Cloud `MARKETING_VERSION`).
- Signing, bundle ID (`com.mythseal.game`), OD4c staging configuration (`com.mythseal.game.staging`), and `ios/App/ci_scripts/ci_post_clone.sh` workflow branching.
- Backend gates G3, G4, G5, Trading Post gates LG1–LG6 / LG9–LG11 / G-T, the in-game `市集` Trading Post UI ([GAME-DESIGN-V070.md §3 item 5](GAME-DESIGN-V070.md#3-v070-release-scope)), and physical-iPhone verification (G6).
- Runtime App Review secrets (`REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, `REVIEW_PASSWORD`, and `REVIEW_TRADER_COUNTERPARTY_ID` if Trading Post ships): set by the owner in Cloudflare Worker secrets only; **never committed to git**.

---

## 1. App Store Connect · App Privacy Answers (Draft)

These draft answers match the App target's [ios/App/App/PrivacyInfo.xcprivacy](../ios/App/App/PrivacyInfo.xcprivacy), [PLATFORM-AUTH-DESIGN-2026-12.md §6.9](PLATFORM-AUTH-DESIGN-2026-12.md#69-data-protection-basics-not-legal-advice), and [privacy.html](../privacy.html). Confirm the live deployed `https://mythseal.com/privacy.html` carries the v0.7.0 online-account, in-app deletion, retention, complaints, and younger-player sections before submitting.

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
| **Contact Info** | **Email Address** | `NSPrivacyCollectedDataTypeEmailAddress` | App Functionality | Yes | No | Entered voluntarily in 旅程閣 to receive 6-digit one-time sign-in codes (Supabase Auth via Resend) and step-up confirmation codes (`mythseal-mailer` via Resend), identify the account, and verify emailed privacy requests. Deleted immediately upon in-app account deletion. |
| **Identifiers** | **User ID** | `NSPrivacyCollectedDataTypeUserID` | App Functionality | Yes | No | Server-assigned Supabase Auth UUID (`auth.users.id`), session identifier (`session_id` in `private_account.sessions`), and — if the T0 Trading Post ships — a separate pseudonymous `player_id` / public trader ID (`LG1`/`LG2`). Used to associate cloud backups, 30-day shelf copies, active device sessions, and Trading Post inventory with the signed-in account. |
| **User Content** | **Gameplay Content** | `NSPrivacyCollectedDataTypeGameplayContent` | App Functionality | Yes | No | Explicit cloud journey backups (`private_backup.journeys*`) and 30-day replaced-backup shelf copies (`private_backup.journey_shelf`) containing cards, levels, XP, decks, campaign clears, and match history; plus — if the T0 Trading Post ships — server-side tradable cards/coins, daily claims, preset-phrase listings/barter/wants, and wishlists (`game_ledger.*`). |

### 1.3 Categories explicitly **Not Collected** ("No" in App Store Connect)

- **Contact Info (other):** Name, Phone Number, Physical Address, Other User Contact Info — **No**.
- **Health & Fitness / Financial Info / Location / Sensitive Info / Contacts / Browsing History / Search History / Purchases:** **No** (zero IAP or payment flows under OW6).
- **User Content (other):** Photos or Videos, Audio Data, Emails or Text Messages, Customer Support, Other User Content — **No** (no chat, no free-text UGC in store builds under LG11).
- **Usage Data / Diagnostics / Advertising Data:** **No** (O6 prohibits telemetry; no analytics, ad, or crash-reporting SDK is bundled).

### 1.4 Operational & security items flagged for owner / counsel review (OD6f)

The design of record ([PLATFORM-AUTH-DESIGN-2026-12.md §6.9](PLATFORM-AUTH-DESIGN-2026-12.md#69-data-protection-basics-not-legal-advice)) declares exactly the three collected-data types above. Counsel (OD6f) should confirm the treatment of the following operational/security items before submission:

1. **Per-install cryptographic binding key (`bk`):** `MythsealSessionPlugin.swift` creates a Secure Enclave P-256 keypair (`bk`) per install (wiped and rotated on uninstall/reinstall via the `UserDefaults` install marker). The Worker stores `HMAC(EMAIL_HMAC_KEY, bk)` in the `AuthGuard` Durable Object for up to 400 days after last use solely to preserve a known-device rate-limit bucket against sign-in lockout abuse (`PLATFORM-AUTH-DESIGN-2026-12.md` §4.3, §5.5a). It is not an advertising or hardware identifier and is never shared with third parties. Confirm whether Apple's **Device ID** category (App Functionality — security/fraud prevention, not tracking) remains omitted or should be added in both `PrivacyInfo.xcprivacy` and App Store Connect.
2. **Generic device category code (`deviceCode`):** Fixed enum (`iphone` or `ipad`, never user-entered device names or serial numbers) stored in `private_account.sessions` (idle rows purged after 90 days) and as backup writer labels so players can identify and revoke their own sessions.
3. **Transient IP addresses & vendor operational logs:** Client IPs are processed transiently in Cloudflare edge rate-limiters (`AUTH_OTP_IP`, `AUTH_VERIFY_IP`, `PUBLIC_IP`, 60 s windows; AuthGuard per-IP/64 counters, 48 h) and in vendor logs (Cloudflare, Supabase Auth/API logs, Resend send logs per vendor retention) strictly for abuse prevention and delivery.
4. **On-device biometrics (`NSFaceIDUsageDescription`):** Face ID / Touch ID / device passcode is evaluated solely on-device by iOS `LocalAuthentication` / Secure Enclave to authorise the local `dk` presence signature on account deletion. Biometric data never leaves the device and is never readable by the app.
5. **Local-only storage & user-initiated exports:** Local saves (`localStorage`, IndexedDB, `Library/mythseal/journey.v5.json`) stay on device (included in user-controlled iCloud/device backups only under the user's own iOS settings; Mindicraft never receives them). Exports use the iOS Share Sheet (`@capacitor/share`).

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
> - **OW6:** No in-app purchases, no paid virtual currency, no real-money checkout, and no NFT/wallet functionality in the iOS build.

### 2.1 Honest handling of "Random Items" / Loot Boxes

**What the build actually contains:**
- In-game card packs — **WX-01 西行秘匣** (300 earned `金幣` for 3 cards; 12-pack and 24-pack boxes for 3,600 / 7,200 earned `金幣`), two frozen legacy earned-coin packs, and seeded loot rewards in 火焰山三連戰 ([WX01-DROP-RATES.md](WX01-DROP-RATES.md)).
- If the T0 Trading Post ships in the build: a server-side daily claim (`POST /api/v1/ledger/daily-claim`, 1 base printing + 20 coins per UTC day; provisional values per Decision 4 c).

**Key factual distinctions (must be stated honestly):**
1. **Zero purchases / zero real money:** Every pack and box uses **earned-only in-game coins (`金幣`)** gained from playing campaign chapters, battles, and daily/weekly tasks. Players cannot buy coins, packs, boxes, or cards with real money anywhere in the app (no IAP, no external purchase links).
2. **Published in-game odds and non-random routes:** Exact whole-pack odds, the guaranteed 靈品/神品 rarity floor per pack, 12-pack dry-streak protection, and finite deterministic redemption routes (`西行印` exact-print exchange + first-clear Westward story AA choice) are published inside the game in Traditional Chinese.
3. **No pay-to-win or real-money value:** Alternate/special card art is purely cosmetic (identical combat stats to standard prints), and cards/coins have no cash-out path.

**How to answer in App Store Connect:**
- **Simulated Gambling / Real-Money Gambling:** **None / No.** There is no real-money wagering, casino simulation, or cash-out. The 4-round card game's 12-pill hidden allocation (`仙丹`) is deterministic tactical resource allocation, not gambling.
- **Loot Boxes / Chance-Based Activities (purchasing randomized virtual items):** Apple's App Store Connect questionnaire and App Review Guideline 3.1.1 define Loot Boxes as randomized virtual items offered **for purchase** (with real money or purchasable virtual currency). Because Mythseal has **zero in-app purchases and zero purchasable currency**, the answer to *"purchasing randomized virtual items / paid loot boxes"* is **No**.
- **Pre-submission live-form check (owner / OD6f):** Inspect the exact wording shown on the live App Store Connect Age Rating screen at submission time (Apple expanded regional chance-based / loot-box prompts in 2025–2026). If any regional question asks about *any* randomized card packs regardless of purchase, answer **Yes** honestly rather than risking a questionnaire mismatch. Regardless of the checkbox value, include the explicit earned-only WX-01 pack explanation in App Review Notes (§3.2).

### 2.2 Content descriptions & expanded questionnaire (draft)

| Questionnaire Item | Draft Answer | Rationale & Owner Check |
| --- | --- | --- |
| **Cartoon or Fantasy Violence** | **Infrequent/Mild** *(confirm vs None)* | Stylized Eastern mythology card duels compare Attack/Damage stats to reduce 12 Life (`命數`) with brief clash effects; zero blood, gore, or realistic violence. Answering **Infrequent/Mild** (typically **9+**) is safer against App Review reclassification than **None** (`4+`). **Owner to confirm.** |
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
| **Loot Boxes (randomized items for purchase)** | **No** *(re-check live wording; see §2.1)* | WX-01 packs use earned-only in-game coins with zero IAP/purchase; disclosed transparently in App Review Notes. |
| **Unrestricted Web Access** | **No** | Bundled local WKWebView app with strict meta CSP (`connect-src 'self' https://mythseal.com`); no in-app web browser. The single external privacy link opens in Safari. |
| **Age Assurance / In-App Age Gate** | **No** | Binding **Decision 9 (a) / OD15**: no age question in the app; high-privacy defaults + younger-player section in `privacy.html`. |
| **Parental Controls / Content Filtering** | **No** | No ads, no IAP, no chat, no third-party content feed. |
| **User-Generated Content (UGC)** | **No** *(if Trading Post not shipped)* · **Review under OD6f** *(if T0 Trading Post ships)* | Without Trading Post: single-player offline game + private cloud backup only. With T0 Trading Post: under `LG11`, store builds show **zero free text** from other players (structured preset phrases only) plus Report Listing and Block Trader controls; verify against live App Store Connect UGC wording before submission. |
| **Messaging / Chat / Social Media / Audio-Video Calling** | **No** | No chat, no direct messaging, no social feed. |
| **Advertising** | **No** | Zero ads or ad SDKs. |
| **Dating & Relationships / Shared Location / Health & Wellness / AI Chatbot** | **No** | None present. |
| **Made for Kids (Kids Category)** | **No** | General-audience strategy card game; do not enrol in the Kids Category. |

**Expected resulting rating:** **9+** (with *Cartoon or Fantasy Violence = Infrequent/Mild*), or **4+** if the owner selects *None*, subject to Apple's regional rating rules (and any Trading Post UGC/chance-based adjustments confirmed under OD6f).

---

## 3. App Store Connect · App Review Notes & Sign-In Flow (Draft — OD9 b)

> **Security rule (OD9 b, [V070-STORE-COMPLIANCE-CHECKLIST.md §1](V070-STORE-COMPLIANCE-CHECKLIST.md#1-non-negotiable-tier-0-invariants)):**
> **Never commit a real email address, 6-digit review code, password, HMAC, or counterparty ID to this repository.**
> The owner provisions `REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, and `REVIEW_PASSWORD` (and `REVIEW_TRADER_COUNTERPARTY_ID` if Trading Post ships) as Cloudflare Worker secrets and rotates/recreates the review account before each submission ([PLATFORM-AUTH-DESIGN-2026-12.md §4.4 & §10 OD9](PLATFORM-AUTH-DESIGN-2026-12.md#10-owner-decisions)). At submission time, paste the live demo email and 6-digit fixed review code **only** into App Store Connect's private **App Review Information → Sign-In Information** fields.

### 3.1 How the OD9(b) fixed review code works (operator reference)

- Implemented in `server/account-api.mjs` (restricted strictly to `REVIEW_EMAIL` via constant-time comparison; protected by `AuthGuard` with 8 wrong attempts per 24 h; fails closed with `503` if secrets are incomplete or stale).
- When the reviewer enters `<REVIEW_EMAIL>` in 旅程閣 and taps **取得登入驗證碼** (`POST /api/native/v1/auth/otp`), the Worker returns `{ sent: true }` **without sending an outbound email** (subject to the standard per-address cooldown/cap so the flow is identical to normal sign-in).
- When the reviewer enters `<FIXED_6_DIGIT_REVIEW_CODE>` and taps **登入旅程閣** (`POST /api/native/v1/auth/verify`), the Worker checks the HMAC in constant time, signs the pre-created review user into Supabase Auth server-side, returns a standard sealed native session envelope (`X-Mythseal-Session`) stored in Keychain (`MythsealSessionPlugin`), and mints a **10-minute `recent-sign-in` step-up proof** (`su1.`) held in memory.
- **Account deletion step-up for the reviewer:**
  - On a physical iPhone with Face ID / Touch ID / device passcode enabled, tapping **確認永久刪除帳戶** prompts device presence (`X-Mythseal-Presence`, Secure Enclave `dk`).
  - If biometrics/passcode are unavailable or skipped **within 10 minutes of sign-in**, `account-native-transport.mjs` automatically attaches the in-memory `recent-sign-in` step-up proof (`X-Mythseal-Step-Up`), so deletion completes immediately without needing to read an email inbox.
  - Because permanent deletion genuinely deletes the review account's `auth.users` row (proving Apple Guideline 5.1.1(v)), the reviewer should test **deletion last**; if a resubmission is needed, the owner recreates the review account and rotates the code before resubmitting.
- **If the T0 Trading Post ships in the build:** `server/ledger-api.mjs` automatically flags the verified `REVIEW_EMAIL` account as `review_sandbox`. It trades only with the owner-run `REVIEW_TRADER_COUNTERPARTY_ID` account under `REVIEW_TRADER_COIN_CAP` (default 500 coins), is exempt from the 24-hour new-account trading wait (`GAME-DESIGN-V070.md` §5), and hides review listings from real players.

### 3.2 Draft App Review Notes (copy into App Store Connect, substituting placeholders only in App Store Connect)

```text
Thank you for reviewing Mythseal (萬象契).

1. LANGUAGE & GUEST PLAY
- The app UI is in Traditional Chinese (繁體中文).
- No account is required to play. On first launch the app works completely offline as a guest (zero network requests). Tap the main button on 洞府 (Home) or open 遊歷 (Adventure) / 對弈 (Battle) / 藏卡 (Collection) / 市集 (Market) from the bottom dock.

2. OPTIONAL ACCOUNT SIGN-IN (FIXED REVIEW CODE — NO EMAIL INBOX NEEDED)
To review optional cloud accounts, backup/restore, data export, session management, and in-app account deletion (Guideline 5.1.1(v)):
- Tap 旅程閣 (top-right header button with the hexagonal seal icon), then select the 雲端旅程 tab.
- Step 1: Enter the review email address provided in the App Review "Sign-In Information" section above and tap 取得登入驗證碼 ("Get sign-in code"). No email delivery is required for this review address.
- Step 2: Enter the 6-digit fixed review code provided in the "Sign-In Information" / Password field above and tap 登入旅程閣 ("Sign in").
- Once signed in, you can test:
  * 備份此裝置 (Upload local journey backup to cloud) and 恢復雲端旅程 (Restore cloud backup)
  * 裝置與登入紀錄 (Active sessions list & sign out other devices)
  * 30 日暫存架 (30-day shelf of replaced cloud backups)
  * 下載帳戶資料 (Export account data as JSON via iOS Share Sheet)

3. IN-APP ACCOUNT DELETION (GUIDELINE 5.1.1(v)) — PLEASE TEST LAST
- Inside 旅程閣 → 雲端旅程, tap 刪除帳戶 ("Delete account"), review the confirmation dialog, and tap 確認永久刪除帳戶 ("Confirm permanent deletion").
- On a device with Face ID / Touch ID / passcode, iOS will prompt to confirm your identity. If you skip biometrics or test without a passcode within 10 minutes of signing in, the recent sign-in proof automatically authorises deletion with no email step required.
- Note: This permanently deletes the review account and its cloud backups on our server (while keeping local guest play on the device unless the optional erase-local box is ticked). Please test deletion after testing sign-in and backup features.

4. RANDOM CARD PACKS (EARNED IN-GAME ONLY — NO PURCHASES)
- Mythseal contains zero In-App Purchases, zero paid currency, and zero external purchase flows.
- Card packs in 市集 (including WX-01 西行秘匣 and legacy packs) are opened strictly with in-game coins (金幣) earned through gameplay, tasks, and campaign chapters.
- Full pack probabilities, rarity floors, 12-pack protection, and deterministic card redemption routes (西行印) are displayed inside the game. Special art printings are purely cosmetic and have identical combat stats to base cards.

5. NO THIRD-PARTY LOGIN / NO TRACKING / NO CRYPTO OR WALLET FEATURES
- Accounts use first-party email-code sign-in only (no third-party or social login; Guideline 4.8 Sign in with Apple is not triggered).
- The app contains no ads, no analytics/telemetry, and no cross-app tracking.
- No blockchain, NFT, or cryptocurrency wallet functionality is included in this app.

[INCLUDE SECTION 6 BELOW ONLY IF THE T0 TRADING POST UI SHIPS IN THE SUBMITTED BINARY; OTHERWISE DELETE SECTION 6 BEFORE SUBMITTING:]
6. TRADING POST REVIEW SANDBOX (EARNED CARDS & COINS ONLY)
- In 市集, signed-in players can trade earned server-side cards and coins with no cash-out and no real-money currency.
- Store builds display zero free-text input from other players (structured preset phrases only), with Report Listing and Block Trader controls on every listing.
- The review account is isolated in a review sandbox (exempt from the 24-hour new-account wait) and interacts only with our designated test counterparty account under a 500-coin cap so review testing cannot affect live players.
```

---

## 4. App Store Screenshot Plan (Draft)

### 4.1 Hard rules for every screenshot

Derived from [GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner) and [V070-STORE-COMPLIANCE-CHECKLIST.md §0](V070-STORE-COMPLIANCE-CHECKLIST.md#0-store-build-rules-the-owners-decisions-2026-12-09):

1. **iPhone only, portrait only (Decision 29 a):** `TARGETED_DEVICE_FAMILY = 1`, `UISupportedInterfaceOrientations = [UIInterfaceOrientationPortrait]`. Produce **no iPad screenshots** and **no landscape screenshots**.
2. **Real store build UI in 繁體中文 only (Decision 27 b):** Capture directly from the submitted `--target ios` release candidate (`LOCALE_SCOPE = 'store'`). Every in-app screenshot shows the real Traditional Chinese UI with **no language selector** in `聲息與節奏`.
3. **Store listing languages (Decision 28 a):** Prepare App Store Connect metadata and optional framed caption banners for **Traditional Chinese (`zh-Hant`)** and **English (U.K.)** (`en-GB`) only (retire any 4-language v0.6.2 drafts; C20). Keep the underlying in-app screen captures genuinely `zh-Hant` in both listings so they match what the user sees on launch.
4. **Show ONLY what the submitted build exposes (C20, §0):**
   - **NEVER include `/stage.html` (the Stage)** — web-only by URL (Decision 1 a).
   - **NEVER include wallet, SIWE, ERC-721, NFT, or on-chain screens** — retired/excluded (OW6, I3).
   - **NEVER include `liaozhai.html`, `honglou.html`, `atelier.html`, or hidden LZ-01/HL-01 cosmetics** — preview-only / hidden (Decision 31 a; only the 4 shipped playmats and 3 shipped sleeves appear).
   - **NEVER screenshot `market-proto.html`** — preview-only. Include a Trading Post shot **only if** the submitted v0.7.0 binary actually ships the integrated `市集` Trading Post UI after all backend gates pass.
   - **NEVER expose personal email addresses or real account credentials** in any `旅程閣` capture.
5. **Technical specs & owner sign-off (Decision 22 b):**
   - Format: PNG or JPEG, **opaque (no alpha channel)**, 1–10 screenshots per display slot.
   - Display sizes: Confirm active required portrait slots in App Store Connect before capture. Apple's current top required iPhone portrait tiers are **6.9" Large Display** (`1320×2868` px; `1290×2796` and `1260×2736` also accepted in the large tier, which App Store Connect scales down automatically) and **6.3" Medium Display** (`1206×2622` px; `1179×2556` also accepted). Capture at clean native device resolution with real iOS status-bar/Dynamic Island safe-area insets.
   - The owner reviews and signs off all final screenshots before App Store submission (Decision 22 b).

### 4.2 Shot list

| # | Screen in Store Build (`--target ios`) | What Is Shown | Caption Focus (`zh-Hant` / `en-GB` draft) | Include Condition |
| :---: | --- | --- | --- | --- |
| **1** | **洞府 (Home Sanctuary)** | Cultural Artifact lacquer shell, 3-card active deck fan, `霧隱渡口` / current route plaque, 5-destination dock (`洞府 / 遊歷 / 對弈 / 藏卡 / 市集`), `旅程閣` seal button, shipped playmat backdrop. | `四張戰卡，十二枚仙丹` / *4 Cards. 12 Pills. Every Round Counts.* | Always |
| **2** | **對弈 · 暗丹布陣 (Battle Table — Planning)** | Single-table view showing both 4-card public hands, 12 Life (`命數`), 12 Pills (`仙丹`), pill allocation control & `怒擊` (Fury) toggle, equipped playmat & sleeve. | `明牌暗注，四回合決勝` / *Open Hands, Hidden Bids Across 4 Rounds* | Always |
| **3** | **對弈 · 揭牌交鋒 (Battle Clash Reveal)** | Live clash reveal modal comparing both cards, pill spend, attack totals, and faction resonance (with clean zh-Hant combat log). | `以寡敵眾，智奪先手` / *Outsmart, Bluff, and Turn the Clash* | Always |
| **4** | **遊歷 · 山海與西遊圖 (World Map & Campaign)** | Painted volume map with the jade travel piece (`青玉行旅棋`), unlocked chapter nodes across the 66-encounter campaign (or `火焰山三連戰` activity entry). | `踏遍山海，歷練群英` / *66 Chapters Across Mythic Volumes* | Always |
| **5** | **藏卡 · 牌組與同行記 (Collection & Card Passport)** | Card detail / `同行記` Card Passport showing individual copy Lv, `靈韻` temperament, `圓滿` mastery, `戰印` ribbons, or the 8-card ≤25★ deck builder. | `每張戰卡，皆有同行印記` / *Build 8-Card 25★ Decks with Individual Card History* | Always |
| **6** | **市集 · 西行秘匣啟封 (WX-01 Earned-Coin Packs)** | `市集` WX-01 pack screen or wax-ribbon unsealing reveal showing earned-coin cost (`300 金幣`), 12-pack protection progress, and in-game odds access — zero real-money pricing. | `遊歷得幣，啟匣尋緣` / *Earn Coins Through Play — Open Packs with Published Odds* | Always |
| **7** | **市集 · 交易行 (T0 Trading Post)** *(conditional)* | Integrated `市集` Trading Post stall/barter view using structured preset tags (`LG11`), earned-only server cards/coins, Report/Block actions, zero wallet/NFT UI. | `以契易契，公平流轉` / *Trade Earned Cards & Coins — No Cash-Out* | **ONLY if Trading Post UI ships in the submitted v0.7.0 binary** (omit completely otherwise; never use `market-proto.html`) |

*(If Shot 7 is omitted because the submitted build does not ship the Trading Post screen, keep the focused 6-shot set above — or optionally add a clean **旅程閣** cloud backup/restore shot showing the unauthenticated welcome screen with zero personal email visible.)*

---

## 5. Pre-Submission Verification Checklist (Before Pressing Submit)

- [ ] `ios/App/App/PrivacyInfo.xcprivacy` passes `plutil -lint` and `tests/native-projects.test.mjs` and matches §1 verbatim.
- [ ] `https://mythseal.com/privacy.html` is live with the v0.7.0 online-account, in-app deletion, retention, complaints, and younger-player text.
- [ ] Owner and counsel (OD6f) have signed off §1 (App Privacy, including the §1.4 `bk` / Device ID question), §2 (Age Rating, including live loot-box/UGC wording and Fantasy Violence tier), and the short UK AADC DPIA (Decision 9 a / OD15).
- [ ] Backend gates G3, G4, G5 (and LG1–LG6, LG9–LG11, G-T if Trading Post ships) have passed; `NATIVE_ENABLED = "true"` in production before App Review (`I8`).
- [ ] OD9(b) review secrets (`REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, `REVIEW_PASSWORD`, plus `REVIEW_TRADER_COUNTERPARTY_ID` if Trading Post ships) are provisioned and verified by the owner on production; credentials pasted only into App Store Connect Sign-In Information.
- [ ] Physical iPhone G6 gate passes on the exact `0.7.0` release candidate built with `npm run build:ios` (`apiOrigin === https://mythseal.com`, no Stage, `LOCALE_SCOPE = 'store'`, `color-mix()` fallbacks present on iOS 16.0+).
- [ ] Final screenshots follow §4 (iPhone portrait only, `zh-Hant` UI, no Stage, no wallet UI, Trading Post included only if shipped) and are signed off by the owner (Decision 22 b).
