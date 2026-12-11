# Mythseal 萬象契 · Game design for v0.7.0 and later

v0.7.0 is Mythseal's first App Store release: today's web game plus optional email-code accounts, on the web and iPhone, and a first Trading Post for earned cards and coins on the web. The Trading Post comes to iPhone in 0.7.1, with its own review once it is open (Decision 36, 2026-12-11). Accounts are mostly built and the Trading Post server is on main, but both are switched off. The Trading Post's player screen, 萬象集市, and its online supply, a daily claim, are built on main but not deployed, and the screen's entry stays hidden on the web until the Trading Post opens (the owner's choice, 2026-12-10). The 14 owner decisions in §12 that blocked the release cut were made on 2026-12-09, and eight more on 2026-12-11 ([§12](#12-decisions-for-the-owner)).

> **Status:** `consolidation · 2026-12-09`. It gathers existing designs and does not add new ones. The owner chose on 2026-12-09 to keep it in this public repo (Decision 34). The Stage faucet it describes (C4) only inflates a player's own offline save: Trading Post inventory is server-side.
>
> **Build wave 1 (2026-12-10):** PRs #99–#102 built Decisions 1, 2, 3, 4, 10, 14, 19, 27, 30 and 31 on main, plus the wallet and seal flag that C17 asked for. PR #99: store builds leave the Stage out and show zh-Hant only (Decisions 1 (a), 27 (b)). PR #100: LZ-01 and HL-01 playmats and sleeves are hidden, Fire Mountain rewards unlock from v5 saves, and the first-screen budget gates first visits only (Decisions 31 (a), 14 (b)). PR #101: the Stage is a web-only sandbox with classic rules by default and 執令者 as the canon (Decisions 2 (a), 19 (a), 30 (b)). PR #102: a 24 h account age before trading, the daily claim, the EU/EEA hold, and default-off flags for wallets, sealing and server matches (Decisions 3 (b), 4 (c), 10 (a); C17). Main is `8bff1bf`. **Nothing is deployed:** production serves `8c42064` (corrected on 2026-12-11 from `250d17d`; Decision 35), which has `250d17d`'s game, so mythseal.com still serves the earlier Stage. §1, §3–§7 and §9–§11 are updated to main `8bff1bf`, and §2's `on-main` and target definitions were widened to match; the rest of §2, the other sections and the appendices still describe `250d17d`.
>
> **Daily claim values (2026-12-10):** the owner decided that the daily claim gives 100 coins and 3 cards (3 different characters) per UTC day, replacing PR #102's provisional 20 coins and one card (Decision 4). The `feat/daily-claim-100-3` branch, merged as PR #106 the same day, sets these values in every engine and in the held-back SQL, and reruns the economy ([MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18)). §3 item 8, §5 and Decision 4 below describe them. Nothing is deployed.
>
> **PRs #104–#106 (merged 2026-12-10):** main is now `77873a8`.
> - PR #104 prepared the iOS release. `PrivacyInfo.xcprivacy` now declares the account data types: email address, user ID and gameplay content, each linked to the account, not used for tracking, and for app functionality only. [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md) drafts the App Privacy and age-rating answers, the review notes and the screenshot plan for owner and counsel review; nothing is submitted. The iOS minimum is now 16.2, so `color-mix()` needs no fallback. See §3 items 12 and 14, C20 and C24.
> - PR #105 backfilled the provenance records for the 2026-12 art under Decisions 12 (b) and 21 (c). Fields nobody recorded at the time are marked unknown, and every record waits for the owner's sign-off before store submission (Decision 22 (b)). It added [ART-STAGE.md](ART-STAGE.md) for the Stage art, with its unknowns stated, removed the three preview-only study depth maps from the public Stage assets, and ported the WebGL teardown and strict-CSP checks from PR #82, which was closed unmerged the same day. See §3 item 13, §8, §9, C8 and C11.
> - PR #106 put the owner's daily-claim values on main (the note above).
>
> **Nothing is deployed:** production serves `8c42064` (corrected on 2026-12-11 from `250d17d`; Decision 35). §1, §3, §5, §6, §8, §9, §11, §12 and §13 are updated for these PRs, checked against main `77873a8`; the PR states were read on GitHub on 2026-12-10.
>
> **PRs #107–#109 (merged 2026-12-10):** main is now `5e82b62`.
> - PR #107 put the Trading Post on the apex Worker with Hyperdrive and polling (Decisions 5 (a) and 8 (a), LG9). `server/account-api.mjs` imports `server/trading-worker.mjs` lazily, only when `MARKET_BETA_ENABLED` is `"true"`. Clients poll `GET /api/v1/ledger/market/events?after=<cursor>`, and on Workers `/market/stream` answers 501 `SSE_NOT_SUPPORTED`. Each new event takes a per-recipient advisory lock, so a poll never skips a commit. Request bodies over 16 KiB answer 413 `REQUEST_TOO_LARGE`, and a database outage answers 503 `TRADING_DB_UNAVAILABLE`. Production's `wrangler.jsonc` is unchanged, and staging has no Hyperdrive binding: the owner's Hyperdrive and staging steps ([PHASE-T-HOSTING-AND-GATES.md §3](PHASE-T-HOSTING-AND-GATES.md#3-owner-run-staging-setup-hyperdrive-binding--lg10-promotion-flow)) are not done. See §5, C18 and Decision 5.
> - PR #108 fixed the Sanctuary half of C7, and C13. `flash()` is skipped under reduced motion, and a running flash is cleared when reduced motion turns on (`sanctuary-webgl.mjs`, `sanctuary-stage.mjs`). The duplicate cosmetic picker that `sanctuary-stage.mjs` injected into settings is gone, leaving the localized one, and `settings.sleeve` has its 简 string. The Stage half of C7 is still open. See §6, §7, §9, C7 and C13.
> - PR #109 built §3 item 5: 萬象集市, the T0 Trading Post screen inside 市集 → 商旅, in the web, ios and android builds. The offline native build, which Steam also packs, leaves it out. The screen is lazy-loaded and has no wallet or seal UI. **The owner's choice, 2026-12-10:** to "Should players see that entry before launch?" the owner answered "Hide until it opens". The entry shows only when GET account reports `accountFeatures.tradingPost: true`, a fifth flag computed from configuration only; production's configuration gives `false` ([TRADING-POST-SCREEN.md, "When the entry shows"](TRADING-POST-SCREEN.md#when-the-entry-shows)). See §1, §3 item 5, §5 and §6.
>
> **Nothing is deployed:** production serves `8c42064` (corrected on 2026-12-11 from `250d17d`; Decision 35). §1, §3, §5, §6, §7, §9, §11, §12 and §13 are updated for these PRs, checked against main `5e82b62`; the PR states were read on GitHub on 2026-12-10.
>
> **PRs #112–#132 (merged 2026-12-11):** main is now `11ee9d2`.
> - **Governance, O1 answers & owner prep:** PR #116 enacted the owner-approved development group charter ([DEV-GROUP.md](DEV-GROUP.md)); PR #117 recorded the owner's 2026-12-11 answers to the six open O1 questions ([GENTLE-GUARDIAN-O1.md §10](GENTLE-GUARDIAN-O1.md#10-open-questions-for-the-owner)); PR #119 trimmed superseded coordination in [STUDIO-GOVERNANCE.md](STUDIO-GOVERNANCE.md) and pointed `AGENTS.md` to `DEV-GROUP.md`; PR #131 drafted single-sitting owner action cards ([OWNER-CARDS-V070.md](OWNER-CARDS-V070.md)).
> - **Public hygiene & engineering guards:** PRs #112 and #118 swept personal names, local absolute paths, stale `v0.5.1`/`v0.6.2` status labels, `docs/README.md` index gaps, C16 ticks and C17 retired headers; PR #120 added the automated public-hygiene CI guard (`tools/check-public-hygiene.mjs`, `tests/public-hygiene.test.mjs`); PR #115 fixed five pre-existing browser smoke failures and a modal wiring bug; PRs #124 and #125 enforced explicit loopback `GAME_URL` across browser smokes (`tools/smoke-url.mjs`) and added the canonical file-to-smoke map (`tools/smoke-map.mjs`).
> - **v0.7.0 readiness & C-item fixes on main:** PRs #113, #123 and #130 delivered the Stage comfort & accessibility pass (first-run audio off, calm-by-default motion, zoom unlocked, skip/pace controls, and `390x844` map-mode popover stacking — C7); PR #114 fixed portrait vertical fit for multi-copy `我的戰卡` tiles and PR #132 added the reproducible 360–430px portrait layout fit audit harness (`tools/portrait-fit-audit.mjs` — C24); PR #121 reconciled the canonical English terminology glossary across `i18n.mjs` and [L10N-SHELL-CONTRACT.md](L10N-SHELL-CONTRACT.md) (C21); PR #126 added the reproducible iPhone portrait `zh-Hant` App Store screenshot capture script (`tools/capture-ios-screenshots.mjs` — C20); PR #127 dropped the redundant static `world-map.webp` CSS URL in `adventure.css` to recover first-visit gzip headroom from `118.6 KiB` to `286.4 KiB` (clearing the `120 KiB` alert — C22); PR #128 added loopback live-gateway mode to `tools/trading-post-smoke.mjs` (§3 item 5); PR #129 added the reproducible Stage frame-time measurement harness (`tools/stage-frame-measure.mjs` — C23).
>
> **Nothing is deployed:** production serves `8c42064` (corrected on 2026-12-11 from `250d17d`; Decision 35). §1, §3 and §11 are updated for PRs #112–#132 against main `11ee9d2` (2026-12-11).
>
> **The owner's decisions of 2026-12-11 (Decisions 35–42):** in a Claude Code session on 2026-12-11, about 14:30Z, the owner answered eight questions by choosing one option each ([§12, "Decided by the owner, 2026-12-11"](#decided-by-the-owner-2026-12-11)). Production serves `8c42064` (PR #98), which the owner deployed; the Worker version id and time will be recorded in [HOSTING.md](HOSTING.md) after the owner's next deploy sitting (Decision 35). `8c42064` is `250d17d`'s game (v0.6.1) plus docs and the SEO pages of PRs #95 and #98, so wherever this document still says production runs `250d17d`, read `8c42064`. The first iPhone release ships accounts without 萬象集市: the Trading Post comes to iPhone in 0.7.1 with its own review once it is open, and the web keeps the hide-until-open entry (Decision 36; this changes the owner's 2026-12-03 v0.7.0 scope for iOS, and the `tools/build.mjs` change is pending). The daily claim opens as built, with a read-only daily watch an agent is to add (Decision 37); the saves the old Stage changed stay as they are (Decision 38); the version stays 0.6.1 until one PR bumps it to 0.7.0 right before the first iOS release-candidate build (Decision 39); a server-side 同名傳承 with a coin fee becomes the Trading Post's sink in 0.7.x, after its own design (Decision 40); Mindicraft Limited owns Mythseal, by a written assignment the owner has yet to make (Decision 41); and the App Privacy answers add Device ID only (Decision 42). The same day the owner answered the six O1 questions (PR #117) and approved the development group charter (PR #116). §1, §3, §5, §6, §9, §11 and §12 are updated against main `f6098a2`; the pending tasks named here are not built.

## 1. At a glance

This document gathers the current design for v0.7.0 and later: game mechanics, the economy and trading, UI, animation, the Stage page and assets. It is not a new design. Each item links to the document that owns the detail, and disagreements go to [§11](#11-conflicts). Terms are explained in [§2](#2-how-to-read-this).

- **Scope (the owner, 2026-12-03).** Optional email-code accounts and the first Trading Post. The Trading Post opens only after its safety checks pass, first on a test copy of the backend and then in production. Web and iOS are required. Android and Steam join only if they pass the same checks by the cut; otherwise they follow in 0.7.x (OW1, OW4). **Changed for iOS on 2026-12-11** (Decision 36): the iPhone build of 0.7.0 ships accounts without 萬象集市, and the Trading Post comes to iPhone in 0.7.1 with its own review once it is open.
- **Live today (v0.6.1).** Email-code sign-in and cloud backup are live. Account controls, session lists, account purge and the app door are off (OW9). Much work labelled "v0.6.2", "v0.6.3" or "v0.7" is already live on the web: the Cultural Artifact skin, playmats and sleeves, the Card Passport, the English and 简体 shell, the agents' WebGL effects and the separate Stage page.
- **Built but off.** Account deletion, sessions, export and the app door are built but switched off. The Trading Post server is on main, on the apex Worker with Hyperdrive and polling (PR #107), but its database scripts are held back, staging has no Hyperdrive yet, and its dress rehearsal has not run. Its player screen, 萬象集市, is on main inside 市集 → 商旅, and its entry stays hidden until the Trading Post opens (PR #109; the owner's choice, 2026-12-10). That holds on the web; the iOS 0.7.0 build is to leave the screen out (Decision 36), a build change that is pending. Build wave 1 added its online supply (a daily claim), a 24 h account age in place of the "play one match first" rule, the EU/EEA hold, and default-off flags for wallets, sealing and server matches (PR #102).
- **Not built.**
  - The 0.7.0 version number, which comes in one PR right before the first iOS release-candidate build (Decision 39), and the final release store screenshots. PR #104 added the privacy-manifest entries and drafted the App Store answers, review notes and screenshot plan ([IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md)), and PR #126 added the reproducible portrait `zh-Hant` capture script (`tools/capture-ios-screenshots.mjs`); the owner and counsel have not reviewed them.
  - The test pass on a physical iPhone.
  - From the owner's 2026-12-11 decisions: the iOS build without 萬象集市 (Decision 36), Device ID in the privacy manifest (Decision 42), the read-only daily watch of the claim (Decision 37), the owner's approval of a server-side 同名傳承 design, proposed in PR #135, and then its build (Decision 40), and Mindicraft's written ownership assignment, an owner action (Decision 41).

  The full list is in [§3](#3-v070-release-scope).
- **Battle rules are unchanged:** 12 life, 12 pills, 4 rounds, decks of 8 at no more than 25★. A second ruleset exists only on the Stage page, as an opt-in lab toggle (Decision 19 (a)).
- **The Stage page** ([§9](#9-the-stage-page)) stays on the web, by URL only (Decision 1 (a)). On main, build wave 1 left it out of every store build (PR #99) and made it a sandbox that writes nothing to the real save (PR #101). Production serves `8c42064`, which still carries the earlier Stage from `250d17d`; that Stage:
  - writes the real save without the save lock;
  - hands out free packs into the real save, and one key forces the rarest pack;
  - pays coins and XP for practice;
  - ignores the comfort settings;
  - uses art with no provenance record.

  On main those gaps are addressed: since PR #105 the Stage art has a record, [ART-STAGE.md](ART-STAGE.md) (stating the tool, prompts and masters as unknown), and PRs #113, #123 and #130 delivered the Stage comfort and accessibility controls (first-run audio off, calm-by-default motion, zoom unlocked, skip/pace controls, popover stacking fixed). Physical-device WebKit and frame-time verification remain required before the Stage could enter any app (Decisions 1 (a) and 15 (a); C23). Deploying main stops the old Stage's writes to the real save; what it already wrote stays, with no cleanup (Decision 38, 2026-12-11).
- **Art.** The 2026-12 art is live. Its direction was proposed by agents; on 2026-12-09 the owner accepted the art and adopted that direction once the records were backfilled (Decision 11 (a)). PR #105 backfilled them on main on 2026-12-10, marking as unknown what nobody recorded at the time, such as the prompts. The owner's sign-off before store submission is still to come (Decision 22 (b), C8).
- **Authority.** Many "approved" labels in the repo come from agent ballots or unquoted relays. This document relabels them (C9, C10); PR #116 enacted the owner-approved [DEV-GROUP.md](DEV-GROUP.md) charter and PR #119 trimmed superseded authority claims in [STUDIO-GOVERNANCE.md](STUDIO-GOVERNANCE.md).
- **Stale docs.** PRs #112, #118 and #120 swept personal names, local absolute paths, `docs/README.md` index gaps and stale `v0.5.1`/`v0.6.2` status headers across the public repo and added an automated CI hygiene guard (`tools/check-public-hygiene.mjs`); older design and local ops docs listed in [Appendix A](#appendix-a-stale-documents-and-checked-claims) still predate later code.

## 2. How to read this

**Baseline.** Live on mythseal.com: main `250d17d` (v0.6.1), deployed 2026-12-09. origin/main `81ff047` (PR #93) changes docs only: 6 files, including the auth design's status line. Also read: PRs #82 and #61, the pod worktrees, the ops repo and its branches, and the agents' journal since 2026-11-28.

| Status | Meaning |
|---|---|
| shipped-live | In `250d17d`, live on mythseal.com. Two sets of deploys carried it: the agent deploy of 2026-12-04 (`e04e740`), which the owner later approved, and the owner-run deploys of 2026-12-09. Those approvals cover the deploys, not the designs they carried. |
| on-main | Merged on main but not deployed: either switched on and waiting for the next deploy, or off, held back or preview-only. (Widened on 2026-12-10 for build wave 1; it used to cover only the second case.) |
| branch/PR | Not merged. |
| doc-only | Designed, not built. |
| retired | Explicitly retired or superseded. Do not build. |
| unknown | Could not be established. |

Targets: **0.7.0 (new)**; **0.7.0 (unchanged)**, meaning live in 0.6.1 and carried over as it is; **0.7.x**; **0.8+**; **unscheduled**; **unknown**; and **—** for a retired row, or for a live row that main replaces (the row after it).

| Approval | Meaning |
|---|---|
| owner-approved (OWn) | One of the owner decisions below. |
| owner-recorded (date) | A repo doc records the owner's choice with a date. Not re-verified here. |
| owner-quoted (report) | An agent report quotes the owner's words. The approval covers only what the words say. |
| agent-ratified (not owner) | Passed an agent ballot or a peer accept. |
| agent-relayed | The agents' journal says the owner approved, without quoting the owner's words. |
| agent-proposed | Written or built by an agent pod, with no ballot. |
| unknown | No approval found. |

| Id | Date | The owner's decision |
|---|---|---|
| OW1 | 2026-12-03 | Online accounts and the T0 Trading Post are in v0.7.0. The Trading Post ships only after its gates. |
| OW2 | 2026-12-03 | "Your design owns auth": [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md) is the design of record for identity, sessions, the native door, deletion and auth hosting. |
| OW3 | 2026-12-03 | Supabase Pro and Workers Paid, under a $50/month cap. |
| OW4 | 2026-12-03 | Web and iOS are required for v0.7.0. Android and Steam join only if they pass the same gates by the cut, else 0.7.x. |
| OW5 | 2026-12-03 | App Review signs in with a fixed review code (OD9 b). |
| OW6 | 2026-09/10 | Commercialization, paid acquisition and collectible (NFT) issuance are retired delivery objectives (`AGENTS.md:16`). |
| OW7 | 2026-10-10 | ArtCraft was not used. New art goes through [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md), with provenance in `docs/ART-*.md`. |
| OW8 | 2026-10-13 | D1, N1, D2 and D3 approved for v0.6.0, which must contain the save-lock commit `7a7d03e`. |
| OW9 | 2026-12-09 | Production restored: `250d17d` (v0.6.1) live with cloud backup v3 on and the other account features off. |

Other owner words approve no specific design:
- "Yes I approved those" (2026-12-04) covered the `e04e740` deploy and the creation of the staging project (PLATFORM-AUTH-DESIGN:20).
- "I trust your taste, so feel free to take a bolder sovereignty in decision of design" (2026-12-03, quoted in report_8af2c10e) gives general latitude only.
- Per the agents' journal, the owner authorised the account fixes in PRs #84–#88 on 2026-12-07 (report_2e07263b).

**Glossary**

| Term | Meaning |
|---|---|
| Sanctuary | The main game at `index.html`: the DOM shell with five destinations. |
| Stage | The separate PixiJS page `/stage.html`: atlas, duels and pack opening. |
| Pods, seats | Agent sessions that each own an area: the server pod (neon-android), the iOS pod (orchard-ios), the art pod and the Stage pod (PR #82). "Seats" are the four pods named in the agents' charter. |
| Council, ballot | A vote among agent pods. Never owner approval. |
| report_… | An entry in the agents' shared journal. It records agents' claims, not the owner's word. |
| OWn · Cn · Decision n | An owner decision (§2) · a conflict in §11 (a stable id, not a rank) · a question in §12. |
| ODn, In | A decision row and an invariant in the auth design. OD9 b is the fixed review code. I8: nothing dormant in a store binary. I10: every restore uses the strict fenced restore. |
| D1, D2, D3, D5 | Design packets. D1: the Back model (Back closes one layer; leaving from home needs no confirm). D2: save durability. D3: first-battle teaching. D5: the owner's 2026-12-01 offline-first iOS plan, since superseded. |
| N1, N2 | The mobile shell; narrow-landscape layouts. |
| O1, O4, O6, O7, T1, T2 | Onboarding packets, in order: gentle first guardian; all destinations open; no telemetry; the playtest record; first-visit hints; an illustrated primer. |
| Q0–Q6 | Experience packets ([EXPERIENCE-MODULES.md](EXPERIENCE-MODULES.md)). Q0: one-table battle layout. Q1: the save lock. Q2/Q3: a care planner. |
| Save lock (Q1 fence, PROFILE_LOCK) | Every save write runs under one browser lock (`shanhai-profile-v3`) and is read back from IndexedDB before it counts. This stops two tabs overwriting each other. |
| T0, T4 | T0: the first Trading Post. Earned coins and cards only; no cash-out, no wallets. T4, called "Trading Post supply" here: how online players get tradable cards and coins. |
| LG1–LG11 | The Trading Post's launch gates in the auth design. Examples: LG4, no client-reported battle results; LG9, a host chosen and a PITR answer recorded; LG11, no other player's free text in store apps. |
| G3–G6, G-T | Phase checks in the auth design. G3: web deletion. G4: account controls. G5: the app door. G6: tests on a physical iPhone. G-T: the Trading Post dress rehearsal, on staging and then in production with an owner-to-owner trade. |
| Staging, PITR | A separate test copy of the backend; point-in-time recovery for the database (about $100/month). |
| Hyperdrive, SSE, Resend | Cloudflare's database connection pool; server-sent events (push, as opposed to polling); the provider that emails sign-in codes. |
| Path A+, Path B, Phase 1.5 | The agents' WebGL2/Canvas2D effects layer in the Sanctuary; the agents' name for putting the Stage in v0.7.0; PR #82's doorway and bridge. |
| Ring 1, Ring 2 | Retired release rings: an offline store build; a web-only market beta. |
| L0–L4, LQA | Localization steps. LQA is the owner's review of each language. |
| BASE, AA, LAA, TR, INK | Card printings: 本畫, 異畫, 領契, 天工, 墨卷. |
| 修為 · 歷練 · 金幣 · 靈砂 · 西行印 | Player total XP · card XP · coins · dust · WX-01 seals. |
| C2PA | An embedded signature recording which tool made an image. |
| DSA, OSA, AADC, DPIA | EU Digital Services Act; UK Online Safety Act; UK Age-Appropriate Design Code; data protection impact assessment. |

## 3. v0.7.0 release scope

This is the single list of what v0.7.0 contains. It follows the owner's 2026-12-09 answers in [§12](#12-decisions-for-the-owner) (the recommended answers, except no playtest under Decision 13) and the owner's 2026-12-11 answers (Decisions 35–42); the last paragraph says what changes under other answers. Rows in §4–§9 marked "0.7.0 (unchanged)" are live in 0.6.1 and carry over as they are. On iOS they reach the App Store for the first time.

**(a) New in v0.7.0 and already built** (on main, but off or held back)
- 旅程閣 account controls: deletion with a second email code, the session list, a 30-day shelf of replaced backups, and export.
- The app door: the native envelope transport, the `MythsealSession` plugin (PR #76) and the online `ios` and `android` build targets.
- The Trading Post server: stalls, barter, friend codes, the want board, the social layer, conservation audits, the App Review sandbox and the code for LG1–LG11. Its SQL is held back and nothing is deployed.
- 萬象集市, the T0 Trading Post screen, inside 市集 → 商旅 in the web, ios and android builds, with its entry hidden until the Trading Post opens (PR #109). Under Decision 36 (2026-12-11) the ios build of 0.7.0 is to leave it out; until that pending `tools/build.mjs` change lands, main's ios build still carries it. The other Trading Post views (barter, the want board, friend codes, the social layer) are still on a preview page only (`market-proto.html`).
- From build wave 1 (2026-12-10): store builds without the Stage and in zh-Hant only (PR #99); the first-visit budget gate and the hidden LZ-01 and HL-01 cosmetics (PR #100); the Stage sandbox (PR #101); and the trading rules: the 24 h account age, the daily claim, the EU/EEA hold and the wallet and seal flag (PR #102).
- Also merged on 2026-12-10: the account data types in the iOS privacy manifest and the iOS 16.2 minimum (PR #104), and the owner's daily-claim values, 100 coins and 3 cards (PR #106). Later that day: the Trading Post on the apex Worker with Hyperdrive and polling (PR #107), the Sanctuary's `flash()` under reduced motion and a single cosmetic picker (PR #108), and 萬象集市 (PR #109, above).
- Merged on 2026-12-11 (PRs #112–#132): Stage comfort, calm-by-default motion and popover stacking (PRs #113, #123, #130); C24 portrait multi-copy bag fit and the 360–430px portrait layout fit audit harness (PRs #114, #132); C20 iPhone portrait `zh-Hant` screenshot capture script (PR #126); C21 canonical English glossary parity (PR #121); C22 first-visit gzip headroom recovery to `286.4 KiB` (PR #127); C23 Stage frame-time measurement harness (PR #129); loopback live-gateway Trading Post smoke mode (PR #128); public-hygiene & smoke-guard CI tooling (PRs #112, #115, #118, #120, #124, #125); and governance/owner-prep docs (PRs #116, #117, #119, #131).

Server-checked match routes are also on main, but they stay off under Decision 3 (b): they answer 503 `MATCHES_DISABLED` unless `SERVER_MATCHES_ENABLED` is `"true"` (PR #102).

**(b) Still to build or fix before the cut**

| # | Work | Who | Refs |
|---|---|---|---|
| 1 | Web account deletion passes G3 (the deletion test) in production before the iOS submission | server pod | OD4a, recorded as the owner's 2026-12-03 decision; needs Decision 9 first |
| 2 | Account controls pass G4; the app door passes G5 | server pod | auth design phases 4–5 |
| 3 | The iOS build with accounts passes G6 on a physical iPhone | iOS pod | auth design phase 6 |
| 4 | Trading Post gates LG1–LG6 and LG9–LG11 pass, then G-T (the dress rehearsal) on staging and in production. Since Decision 36 (2026-12-11) the iOS 0.7.0 build carries no Trading Post screen, so its submission does not wait for this item; the item still gates opening the Trading Post on the web and the iPhone's 0.7.1 review | server pod | C18; Decisions 5–8 |
| 5 | ~~A Trading Post screen inside 市集 in the web and ios builds, with no wallet UI~~ built (PR #109; live-gateway loopback smoke added in PR #128): 萬象集市 opens from 市集 → 商旅 → 進入萬象集市 ↗ in the web, ios and android builds; the offline native build, which Steam also packs, leaves it out. It loads only when opened and has no wallet or seal UI. It shows the player's server cards and coins, the starter roster and the daily claim, and lists, cancels and buys stalls. The entry is hidden until GET account reports `accountFeatures.tradingPost: true`, which production's configuration does not give: the owner chose on 2026-12-10 to hide it until the Trading Post opens ([TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md#when-the-entry-shows)). PR #128 added loopback live-gateway mode (`--gateway-url` / `GATEWAY_URL`) to `tools/trading-post-smoke.mjs` against `tools/market-dev-server.mjs`. Left: barter, the want board, friend codes and the social layer, a WebKit run, and a run against staging/production gateways. **Decided by the owner, 2026-12-11** (Decision 36): "Ship accounts first (Recommended)". The ios build of 0.7.0 leaves 萬象集市 out; the screen comes to iPhone in 0.7.1 with its own review once the Trading Post is open, and the web keeps the hide-until-open entry. The rule is Apple's guideline 2.5.19, "Don't include any hidden, dormant, or undocumented features in your app" (read on Apple's site on 2026-12-11). This row used to cite guideline 2.3.1 here; 2.3.1(a) asks only that new features be described in the Notes for Review. **Pending, not done:** `tools/build.mjs` still ships `trading-post-ui` in `--target ios`; leaving it out is a separate task | PR #109, PR #128 (web, android; ios until the pending exclusion) | OW1; the owner, 2026-12-10; Decision 36 |
| 6 | ~~Wallet and seal routes get their own default-off flag~~ built (PR #102): they answer 503 `WALLET_SEAL_DISABLED` unless `WALLET_SEAL_ENABLED` is `"true"` | server pod | C17 |
| 7 | ~~The match route stays off, and the new trading rule is enforced in the Postgres engine~~ built (PR #102): the match routes are off behind `SERVER_MATCHES_ENABLED`; the 24 h account age is enforced in the in-memory engine and by Postgres triggers (`TRADE_ACCOUNT_TOO_NEW`) | server pod | C32; Decision 3 |
| 8 | ~~Online supply as decided, then the economy simulation rerun against the real code~~ built (PR #102, values set by PR #106): the daily claim, `POST /api/v1/ledger/daily-claim`, once per UTC day: 100 coins and the base printings of 3 different characters. The owner decided these values on 2026-12-10, replacing PR #102's provisional 20 coins and one card. The rerun at these values is in [MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18) | server pod | C15; Decisions 4, 18 |
| 9 | ~~`stage/*` left out of the ios, android and steam builds~~ built (PR #99): no store build (native, ios, android) ships `stage.html` or `stage/*`, and the build and the release guards refuse one that does | Stage pod | C1; Decision 1 |
| 10 | ~~The Stage writes nothing to the real save, stats or clears~~ built (PR #101): the Stage writes only `mythseal-stage-sandbox-v1` | Stage pod | C3, C4, C5; Decision 2 |
| 11 | ~~Store builds show zh-Hant only until the owner reviews English and 简体~~ built (PR #99): store builds set `LOCALE_SCOPE` to `'store'` | iOS pod | C21; Decision 27 |
| 12 | ~~`color-mix()` fallbacks, or an iOS 16.2 minimum~~ built (PR #104): `IPHONEOS_DEPLOYMENT_TARGET` is 16.2 in all four build settings, and `tests/ios-color-mix-target.test.mjs` fails any `color-mix()` use if a target is missing or below 16.2. Not yet run on a physical iPhone (G6) | iOS pod | C24 |
| 13 | ~~Provenance records backfilled for the 2026-12 art (or the amended rule applied), plus an ART-STAGE record~~ built (PR #105): full records for the eight live 2026-12-02 images in ART-ONBOARDING, with the original and repository hashes (Decision 12 (b)); the three studies in ART-STUDIES; all 21 Stage files in the new ART-STAGE. What nobody recorded at the time is marked unknown: the prompts, model names and settings, and for the Stage art also the tool and the masters. Left: the owner's sign-off before store submission (Decision 22 (b)) | art pod; the owner signs off | C8; Decisions 11, 12, 21, 22 |
| 14 | Version 0.7.0; ~~privacy-manifest data types~~; App Privacy and age-rating answers, including random items; review notes with the fixed code; screenshots of only what the build exposes. **Partly done (PR #104, PR #126):** `PrivacyInfo.xcprivacy` declares email address, user ID and gameplay content, [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md) drafts the App Privacy and age-rating answers, review notes (with no secrets) and screenshot plan for owner and counsel review (OD6f), and PR #126 added `tools/capture-ios-screenshots.mjs` for opaque RGB iPhone portrait `zh-Hant` captures from store builds. Left: the version number (`package.json` still says 0.6.1; the coming web deploy stays 0.6.1, and one PR bumps it to 0.7.0 right before the first iOS release-candidate or TestFlight build, Decision 39), capturing the final release screenshots (with no Trading Post shot in 0.7.0, Decision 36), that review, Device ID in `PrivacyInfo.xcprivacy` (decided, Decision 42; the manifest change is a pending task), Mindicraft's written ownership assignment (Decision 41; an owner action, not yet done), and the questions the draft still leaves open (the violence tier, the live loot-box wording). The App Privacy questions are decided: Device ID is declared for the per-install key, and Coarse Location stays "No" because the country is read per request and never stored; counsel confirms under OD6f (Decision 42) | iOS pod | C20; OW5; Decisions 9, 36, 39, 41, 42 |
| 15 | ~~The owner's first-screen answer recorded, or the returning-player load trimmed~~ resolved by Decision 14 (b) (PR #100) and headroom alert cleared (PR #127): `tools/payload-budget.mjs` gates the first visit only (`report.gate`), lists low headroom and the returning profile in `report.alerts`, and PR #127 recovered first-visit gzip headroom to `286.4 KiB` | any pod | C22; Decision 14 |
| 16 | ~~The playtest: at least 3 first-time players on phones~~ dropped: the owner chose to submit without it (Decision 13 (b), 2026-12-09) | — | Decision 13 |
| 17 | ~~A region check, if the EU hold stands (the server code has none)~~ built (PR #102): trade writes and the daily claim from the EU and EEA answer 451 `REGION_HOLD`; an unknown country is allowed unless `TRADING_REGION_FAIL_CLOSED` is `"true"` | server pod | Decision 10 |

"Built" means merged on main, not deployed: build wave 1 at `8bff1bf`, PRs #104–#106 at `77873a8` and PRs #107–#109 at `5e82b62` (all 2026-12-10), plus PRs #112–#132 at `11ee9d2` (2026-12-11). The trading SQL is still held back in `supabase/ledger-migrations/`, and staging has no Hyperdrive binding until the owner's steps in [PHASE-T-HOSTING-AND-GATES.md §3](PHASE-T-HOSTING-AND-GATES.md#3-owner-run-staging-setup-hyperdrive-binding--lg10-promotion-flow) (collected into single-sitting action cards in [OWNER-CARDS-V070.md](OWNER-CARDS-V070.md), PR #131). Items 1–4 are still open, item 5's iOS exclusion (Decision 36) is pending, item 14 is partly done, and item 13 waits for the owner's sign-off.

Worth fixing before the cut if time allows: ~~C7~~ (addressed on main in PRs #108, #113, #123, #130), ~~C9~~ (addressed in repo via PRs #116, #119), ~~C10~~ (O1 answered 2026-12-11, PR #117), ~~C16~~ (ticks corrected in PR #112), ~~portrait fit re-measure (C24)~~ (fixed in PR #114 and re-measured via `tools/portrait-fit-audit.mjs` in PR #132), and ~~public-repo local paths/personal names~~ (swept and CI-guarded in PRs #112, #118, #120). Still open: C2/C23 physical-phone measurements (Chromium harness in PR #129), C6 ops store copy, C12 Stage/server material-id parity, C14 server match schedule (awaiting an owner-set daily match coin cap under Decision 16 (a)), C19 (`market-tab-adapter.mjs` PR #122 awaiting cross-runtime review), and C29 (retiring paid-acquisition/analytics plans in the local ops repo).

**(c) Owner decisions that blocked the cut** are Decisions 1–14, all made on 2026-12-09:
- the Stage's scope and its access to the save (1, 2);
- how accounts qualify to trade, and where cards and coins come from (3, 4);
- host, email tier, staging and PITR (5–8);
- children and the EU (9, 10);
- the 2026-12 art and the original-bytes rule (11, 12);
- the playtest (13);
- the first-screen budget (14).

On 2026-12-11 Decisions 35–42 changed the iOS scope (36: no 萬象集市 in the iPhone build of 0.7.0) and settled item 14's version (39), ownership (41) and App Privacy (42) questions.

**Under other answers:**
- 1 (b): add the C3–C7 and C27 fixes and a WebKit Stage smoke test. Decision 15 becomes blocking.
- 2 (b): route Stage packs, matches and rewards through `progression.mjs` and `local-commands.mjs`, with prices and receipts.
- 3 (a): add an online battle client with commit-and-reveal (C28). Decision 16 becomes blocking.
- 6 (b) with 7 (b): the owner raises the $50 cap.
- 11 (c): replace the eight live 2026-12 images before store builds.
- 27 (a): item 11 drops.
- If Android joins, it also needs a native Back listener (C24) and a rebased PR #61 (C25).

## 4. Game mechanics

The battle core is the v0.6.x engine and does not change. Under the recommended answers, v0.7.0 adds no new mechanic: the server-checked match path stays off until an online client exists (Decision 3). The Stage's ruleset is in [§9](#9-the-stage-page).

| Item | Design | Status | Target | Approval | Doc · notes |
|---|---|---|---|---|---|
| Battle rules core | 12 life, 12 仙丹 pills, 4 rounds, decks of 8 distinct cards at ≤25★, public hands. The leader reveals first and only the loser takes damage. 怒擊 Fury costs 3 extra pills for +2 damage, paid even on a loss. | shipped-live | 0.7.0 (unchanged) | unknown | [DESIGN.md](DESIGN.md) · agent prototype choices |
| Catalogue and factions | 39 characters in four factions with one bonus each; nine ability types; rarity never changes combat. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22/23 | [CHARACTERS.md](CHARACTERS.md) · direction only; stats agent-chosen |
| Modes, card rank and AI | Practice, arena and activities play at Lv1, while expeditions add rank bonuses. The AI sees only public information and picks among near-best plans. | shipped-live | 0.7.0 (unchanged) | unknown | [DESIGN.md](DESIGN.md) |
| O1 gentle first guardian | In the first-ever battle the guardian commits at most 2 pills a round, and says so. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [GENTLE-GUARDIAN-O1.md](GENTLE-GUARDIAN-O1.md) · merged without the review it asked for: C10 |
| D3 first-battle teaching | Four coach marks; 跳過 or Back ends them all. Advancing never skips ② (pills), and a commit from ① leaves ② owed for round 2. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW8) | [BATTLE-LAYOUT-PLAN.md](BATTLE-LAYOUT-PLAN.md) · on production, Stage play turns it off; on main the Stage no longer counts its matches (PR #101): C5 |
| T1 first visit | A first visit routes to the 霧隱渡口 ferry. Nine hints show for players with under 10 battles, plus a 20-term glossary. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-10-20/21 | [TUTORIAL-T1.md](TUTORIAL-T1.md) · routing and post-result hint agent-picked: C10 |
| O4 (A) and O6 | All five destinations open from the start. Onboarding is judged by human playtests, never telemetry. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-10-21 | [BENCHMARKS-HABBY-SUPERCELL.md](BENCHMARKS-HABBY-SUPERCELL.md) · current behaviour (`navigation-ui.mjs`, `privacy.html:53`) |
| O7 playtest record | One hand-written form per tester, aliases only. D3's exit needs at least 3 first-time players on phones. | doc-only | 0.7.0 (new) | owner-recorded 2026-10-21 | [PLAYTEST-RECORD.md](PLAYTEST-RECORD.md) · no sessions yet; Decision 13 |
| Local progression and card XP | 金幣, 靈砂 and 修為, with tasks that reset at London midnight and no stamina. Only cards actually played earn XP, up to 700 (Lv5). | shipped-live | 0.7.0 (unchanged) | unknown | [PROGRESSION.md](PROGRESSION.md) · numbers by agents; schedules: C14 |
| Story and campaign | 66 nodes across five volumes, with fixed milestones and optional mastery marks. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [CAMPAIGN-AND-EVENTS.md](CAMPAIGN-AND-EVENTS.md) · direction only |
| 火焰山三連戰 | Three linked Lv1 battles with partial recovery, seeded loot and a guaranteed BASE on the 20th win. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [CAMPAIGN-AND-EVENTS.md](CAMPAIGN-AND-EVENTS.md) · part of the approved expansion; tuning by agents |
| Protagonist oaths | Three device-local oaths with realm mandates and guardian replies. Narrative only. | shipped-live | 0.7.0 (unchanged) | agent-proposed | [story-journey.mjs](../story-journey.mjs) · C26 |
| Save lock and D2 saves | Every save write runs under the save lock. Restores and imports use the strict fenced path. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW8) | [LOCAL-COMMANDS.md](LOCAL-COMMANDS.md) · its §15 questions are open; on production the Stage bypasses the lock; on main it writes only its sandbox key (PR #101): C3 |
| Saves and device keys | Profile v5 and cloud snapshot v3. The coach, locale, oath and cosmetics keys stay on the device. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW9) | [ACCOUNTS.md](ACCOUNTS.md) |
| Server-checked matches | Starter, deck and match routes where the server settles XP and coins. | on-main | 0.7.x | agent-proposed | [server/authoritative-ledger.mjs](../server/authoritative-ledger.mjs) · held back; off unless `SERVER_MATCHES_ENABLED` is `"true"` (PR #102); no client plays them; Decision 3 (b) keeps them out of 0.7.0: C14, C28, C32 |
| PvP and ranked | Friend rooms, then an unranked queue, then ranked seasons. | doc-only | unscheduled | owner-recorded 2026-09-22 | [STORIES-AND-MODES.md](STORIES-AND-MODES.md) · deferred by the owner |
| Later extensions | Harder activity modes, boss AI and puzzles, plus a Q2/Q3 care planner with batch previews. | doc-only | unscheduled | agent-proposed | [CAMPAIGN-AND-EVENTS.md](CAMPAIGN-AND-EVENTS.md), [EXPERIENCE-MODULES.md](EXPERIENCE-MODULES.md) · Q2/Q3 await owner review |
| Literary-set mechanics | LZ-01's 餘願 keyword and HL-01's conversation play, inside the 4-faction, 8-card, 25★ frame. | doc-only | unscheduled | owner-recorded 2026-09-23 | [EXPANSION-LZ01.md](EXPANSION-LZ01.md), [EXPANSION-HL01.md](EXPANSION-HL01.md) · previews on main |

## 5. Economy, collection and trading

The offline economy has been live since 2026-12-04 and carries over unchanged. v0.7.0 adds a separate server economy for the T0 Trading Post. Its code and gates are on main. Since build wave 1 (PR #102, 2026-12-10) it has a supply, the daily claim, and a trading rule an account can meet, a 24 h account age; none of it is deployed (C15, C32). Since PRs #107 and #109 (2026-12-10) it also has its Workers + Hyperdrive host path and a T0 player screen, 萬象集市, whose entry stays hidden until the Trading Post opens; the iOS 0.7.0 build leaves the screen out (Decision 36). On 2026-12-11 the owner chose to open the claim as built and watch it (Decision 37), and chose a server-side 同名傳承 with a coin fee as the Trading Post's sink (Decision 40). The Stage's sandbox economy is in [§9](#9-the-stage-page).

| Item | Design | Status | Target | Approval | Doc · notes |
|---|---|---|---|---|---|
| Offline currencies | Earned 金幣, 靈砂, 修為, 西行印 and box tickets. No purchasable currency, IAP or cash-out. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW6) | [PROGRESSION.md](PROGRESSION.md) · numbers by agents |
| Faucets, sinks, legacy packs | Tasks and campaign rewards bring currency in. Packs, boxes, training, the NPC shop and buyback take it out. Two frozen legacy packs have published slot odds. | shipped-live | 0.7.0 (unchanged) | unknown | [PROGRESSION.md](PROGRESSION.md) · arithmetic budgets, not observed play |
| WX-01 西行秘匣 | 300 coins for 3 copies, with one published whole-pack outcome and 12-pack dry protection, all saved before the reveal. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [WX01-DROP-RATES.md](WX01-DROP-RATES.md) · rates by agents; on production the Stage bypasses it; on main Stage packs stay in the Stage sandbox (PR #101): C4 |
| In-game odds | Odds panels for WX-01, the legacy packs and Fire Mountain loot, in zh-Hant. | shipped-live | 0.7.0 (unchanged) | unknown | [WX01-DROP-RATES.md](WX01-DROP-RATES.md) · age-rating answers drafted in [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md) §2 (PR #104), not yet reviewed: §3 item 14 |
| Public odds portal | A generated odds page and JSON file, archived by rules version. | branch/PR | unscheduled | agent-ratified (not owner) | ops `transparency/WX01-ODDS-PORTAL-SPEC.md` · spec on ops main; drafts on unmerged `ops/trust-init`: C31 |
| Exact-copy collection | Each copy has its own id and can be locked. Up to 3 decks. Nothing is deleted automatically. | shipped-live | 0.7.0 (unchanged) | unknown | [BACKPACK.md](BACKPACK.md) |
| 同名傳承 inheritance | Up to 9 chosen BASE duplicates feed one copy, with protections and a confirm step. | shipped-live | 0.7.0 (unchanged) | unknown | [DESIGN.md](DESIGN.md) · offline saves only; a server-side 同名傳承 for Trading Post duplicates is a separate 0.7.x item (Decision 40; the Trading Post sink row below) |
| Card Passport (offline) | Lifetime XP, clutch wins, temperament, mastery and ribbons. Ribbons: one offline stamp (fire-mountain-victor), five derived, two trade-only (oathbound-traveler, cross-realm-voyager). | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [collection.mjs](../collection.mjs) · PRs #63, #66 |
| Card Passport (trade state) | Bond, a ×1.5 XP boost for traded cards and a Realm Obedience cap. | on-main | unknown | agent-ratified (not owner) | [CARD-PROGRESSION-AND-TRADING-STATE.md](CARD-PROGRESSION-AND-TRADING-STATE.md) · only a preview button reaches it: C14, C16 |
| 領契 Leader Art | Four cosmetic leader printings, shown as a lobby portrait. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [WX01-DROP-RATES.md](WX01-DROP-RATES.md) · battle rules unscheduled |
| Cosmetic unlocks (live) | Default playmats and sleeves are owned. Fire Mountain items should unlock from a Fire Mountain clear. LZ-01 and HL-01 items are listed with no unlock path. | shipped-live | — | agent-ratified (not owner) | [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md) · what production serves; its unlocks are broken; main replaces it (next row): C12 |
| Cosmetic unlocks (main) | Default playmats and sleeves are owned. Fire Mountain items unlock from a Fire Mountain clear. LZ-01 and HL-01 items stay hidden until those sets ship. | on-main | 0.7.0 (new) | agent-ratified (not owner); hiding owner-approved (Decision 31 (a)) | [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md) · PR #100, not deployed: the resolver reads v5's `expansion.fireMountain`, and `SHIPPED_COSMETIC_SETS` lists the visible sets: C12 |
| LZ-01 燈下秘匣 | 12 characters and 19 printings. Price, odds, pity and a free route are unapproved. | on-main | unscheduled | owner-recorded 2026-09-23 | [EXPANSION-LZ01.md](EXPANSION-LZ01.md) · preview only |
| HL-01 and boosters | An HL-01 preview, then full boosters, story packs and seasonal sets, with 封神 next. | doc-only | unscheduled | owner-recorded 2026-09-23 | [BOOSTER-SERIES.md](BOOSTER-SERIES.md) · HL-01 preview on main |
| Atelier and playtest gift | A special-art demo and a one-off 10,000-coin owner playtest gift. | on-main | unscheduled | owner-recorded 2026-09-22 | [EXPANSION-WX01.md](EXPANSION-WX01.md) · preview only |
| T0 Trading Post scope | A closed loop of earned coins and cards in a fresh server inventory. Offline saves never convert; no wallet. | on-main | 0.7.0 (new) | owner-approved (OW1, OW2) | [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md) · SQL held back; not deployed |
| Trading primitives | 寄售攤位 stalls, 以契易契 barter, 契書暗號 friend codes and a 求購懸賞 want board. 5% of every coin trade is burned. | on-main | 0.7.0 (new) | agent-ratified (not owner) | [MARKET-ECONOMY-REPORT.md](MARKET-ECONOMY-REPORT.md) · Decision 18 |
| Trading Post social layer | A wishlist (20 items, 3 featured), alerts and notifications, a 3-card showcase and a preset profile. | on-main | 0.7.0 (new) | agent-proposed | [CROSS-PLATFORM-TRADING.md](CROSS-PLATFORM-TRADING.md) · `market-core.mjs:21-23`; held-back migrations `20261202153000`, `20261202161500` (PRs #46, #52); events reach clients by polling `GET /api/v1/ledger/market/events` since PR #107 (Decision 5 (a)); 萬象集市 has no screen for this layer yet (PR #109) |
| Anti-abuse and conservation | Self-trades refused, a relist cooldown, wash quarantine, custody states, conservation audits, rate limits, and a 24 h account age before an account may create or accept a trade (`TRADE_ACCOUNT_TOO_NEW`). The age rule replaced "play one match first". | on-main | 0.7.0 (new) | agent-proposed; account age owner-approved (Decision 3 (b)); kept as built against sybil farming (Decision 37) | [CROSS-PLATFORM-TRADING.md](CROSS-PLATFORM-TRADING.md) · the age rule is enforced in the in-memory engine and by Postgres triggers (PR #102); App Review sandbox accounts are exempt. Decision 37 (2026-12-11) keeps the 24 h account age, the sign-up rate limit and the EU hold, and adds no new rule: C32 |
| Trading Post supply (T4) | The daily claim: once per UTC day per account, `POST /api/v1/ledger/daily-claim` grants 100 coins and the base printings of 3 different characters from the 39, outside the active deck. The 8 starter cards stay in the active deck, so they still cannot be traded. | on-main | 0.7.0 (new) | owner-approved (Decision 4 (c)); values decided by the owner, 2026-12-10; opened as built and watched (Decision 37) | [MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18) · PR #102 built the claim with provisional values (20 coins, one card); PR #106 sets the owner's. SQL held back; 萬象集市 takes the claim (PR #109), behind its hidden entry. The rerun finds demand for base cards running out by about day 60. **Decided by the owner, 2026-12-11:** "Open as built, and watch (Recommended)" (Decision 37): an agent adds a read-only daily check of coin concentration and new accounts per day, with a stated trigger for tightening (a pending task); duplicates get a sink in 0.7.x (Decision 40, next row): C15 |
| Trading Post sink (server 同名傳承) | A server-side 同名傳承 for Trading Post duplicates, with a coin fee, so claimed duplicates and piled-up coins have a use. Due in 0.7.x, before about day 45 after the Trading Post opens. | doc-only | 0.7.x | owner-approved (Decision 40) | [MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18) · it needs its own design first, and Decision 16 (a) applies (one XP and coin schedule for the same card everywhere). PR #135 (merged 2026-12-11) proposed one, [SERVER-INHERITANCE-DESIGN.md](SERVER-INHERITANCE-DESIGN.md), agent-proposed and awaiting the owner's approval; nothing is built. The offline 同名傳承 is a separate row above: C15 |
| Launch gates (LG1–LG11, G-T) | Checks the Trading Post must pass, ending with the dress rehearsal on staging and then in production. | on-main | 0.7.0 (new) | owner-approved (OW1, OW2) | [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md) · G-T not run; LG1 unverified on staging; PR #107 added `tools/staging-trading-gates.mjs` to run LG1–LG11 against staging, not yet run there |
| Hosting (LG9) | One gateway on Workers + Hyperdrive with polling (Decision 5 (a)), with daily backups and no PITR in T0 (Decision 8 (a)). A London Node host with push was the alternative. | on-main | 0.7.0 (new) | owner-approved (Decisions 5 (a), 8 (a)); the gateway agent-proposed | [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md) · spend cap owner-approved (OW3); built by PR #107: `server/account-api.mjs` imports `server/trading-worker.mjs` lazily, clients poll `GET /api/v1/ledger/market/events`, per-recipient advisory locks keep polls from skipping commits, bodies over 16 KiB answer 413 and database outages 503. Production's `wrangler.jsonc` is unchanged; staging has no Hyperdrive binding until the owner's steps in PHASE-T §3. PHASE-T §1 now records Decision 5 (a): C18 |
| Review sandbox, preset text (LG11) | Store apps show no other player's free text. The App Review account trades only with an owner-run account, under a 500-coin cap, and fails closed. | on-main | 0.7.0 (new) | owner-approved (OW5, OW2) | [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md) · `server/ledger-api.mjs:14`; `market-core.mjs:2377-2410`; agent-written presets at `:36-105` |
| Moderation and age | No chat; report forms; DSA and OSA statements; UK OSA and AADC assessments. | doc-only | 0.7.0 (new) | agent-ratified (not owner) | ops `trust-safety/T0-MODERATION-DSA-OSA-SPEC.md` · Decision 9 |
| Region hold (EU/EEA) | Until an EU representative is appointed, trade writes and the daily claim from the EU and EEA answer 451 `REGION_HOLD`; browsing, cancelling and withdrawing stay open. An unknown country is allowed unless `TRADING_REGION_FAIL_CLOSED` is `"true"`. | on-main | 0.7.0 (new) | owner-approved (Decision 10 (a)) | [server/ledger-api.mjs](../server/ledger-api.mjs) · `TRADING_REGION_HOLD_COUNTRIES`; PR #102; no legal view was checked |
| GM console and live ops | An operator console that needs two people per action, with kill switches, capped compensation, a monthly Almanac and a London cadence. | branch/PR | 0.7.x | agent-ratified (not owner) | ops `editorial/GAME-MANAGEMENT-ALMANAC-SPEC.md` · specs on ops main; prototypes on unmerged `ops/liveops-init` and `ops/community-init` |
| Online economy beyond trading | Server-rolled packs and online upgrades, with one authority per balance. | doc-only | 0.8+ | agent-proposed | [BACKEND-STACK.md](BACKEND-STACK.md) · the daily claim (T4, above) is v0.7.0's only server faucet |

## 6. UI and navigation

The live UI is the Sanctuary's DOM shell, with the owner-approved D1 and N1 packets and the agent-ratified Cultural Artifact skin on top. v0.7.0 adds the 旅程閣 account controls and 萬象集市, the T0 Trading Post screen (PR #109), whose entry stays hidden until the Trading Post opens. The iPhone build of 0.7.0 leaves 萬象集市 out (Decision 36, 2026-12-11). Stage UI is in [§9](#9-the-stage-page).

| Item | Design | Status | Target | Approval | Doc · notes |
|---|---|---|---|---|---|
| Shell, header, dock | A persistent shell with a fixed five-destination dock (洞府 遊歷 對弈 藏卡 市集), hidden in battle. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [NAVIGATION.md](NAVIGATION.md) |
| Viewport scenes | Full-height scenes with no page scroll, paged modules and 44 px controls. | shipped-live | 0.7.0 (unchanged) | unknown | [NAVIGATION.md](NAVIGATION.md) |
| D1 Back model | Back closes one layer at a time and leaves from 洞府 without a confirm. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW8) | [NAVIGATION.md](NAVIGATION.md) · no Android listener: C24 |
| N1 mobile shell | Safe areas, zoom kept, 16 px inputs, and no sideways overflow from 302 to 734 px. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW8) | [NAVIGATION.md](NAVIGATION.md) · emulation evidence only |
| N2 narrow landscape | Compact layouts for short and narrow screens, down to 568×276 with insets. | shipped-live | 0.7.0 (unchanged) | agent-proposed | [NAVIGATION.md](NAVIGATION.md) · owner question unanswered: C10; the apps are portrait-only |
| Portrait vertical fit | Multi-copy tiles in 我的戰卡 run under the pager on phones 741–797 px tall. | unknown | unscheduled | unknown | [RELEASE-NEXT.md](RELEASE-NEXT.md) · last measured 2026-10-13: C24 |
| Cultural Artifact skin | Chamfered plaques, cinnabar seals, a lacquer pill dock, silk tabs and handscroll modals, layered over the old panels. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [mythseal-artifact.css](../mythseal-artifact.css) · no design doc; design latitude owner-quoted (report_8af2c10e); `color-mix()` needs iOS 16.2, the app's minimum since PR #104: C24 |
| Cosmetic pickers | Localized playmat and sleeve selects, plus a second zh-Hant-only picker. Both write one device-local loadout. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md) · what production serves; on main PR #108 removed the second picker, which `sanctuary-stage.mjs` injected, and added the 简 string for `settings.sleeve`, so the localized selects are the only picker: C13 |
| Spatial chambers | Five full-bleed chambers in place of tabs. | doc-only | unscheduled | agent-proposed | journal only (report_53038051) |
| 洞府 home | Backdrop, a fan of three deck cards, the route plaque with the main action, a trail strip, the 領契 banner and tasks. | shipped-live | 0.7.0 (unchanged) | unknown | [NAVIGATION.md](NAVIGATION.md) |
| 遊歷 map | The world map with the jade travel piece, chapters and oath panels. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-23 | [MAP-PIECE-PROTOTYPE.md](MAP-PIECE-PROTOTYPE.md) · the approval covers the piece only |
| 藏卡 hub | Cards, three decks and the codex, with Passport chips. Saving a deck does not activate it; 設為出戰 does. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [BACKPACK.md](BACKPACK.md) · PR #63 |
| 市集 and the Trading Post | The live 市集 is the NPC market. On main, 商旅's last item, 進入萬象集市 ↗, opens 萬象集市, the T0 Trading Post screen, in the web, ios and android builds, but only when GET account reports `accountFeatures.tradingPost: true`. The other Trading Post views exist only on the preview page. | on-main | 0.7.0 (new) | owner-approved (OW1); the hidden entry decided by the owner, 2026-12-10; out of the iOS 0.7.0 build (Decision 36) | [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md), [MARKET-SHELL-INTEGRATION.md](MARKET-SHELL-INTEGRATION.md) · PR #109; production's configuration gives `false`, so a deploy of main keeps the entry hidden; Decision 36 (2026-12-11): the ios build of 0.7.0 is to leave the screen out, a pending `tools/build.mjs` change, and the iPhone gets it in 0.7.1 with its own review; UI agent-proposed; `market-tab-adapter.mjs` stays preview-only and unwired: C19 |
| Battle table | One table shows both sides, the clash and the controls, with drag, pill scrub, keys and gamepad. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW8) | [BATTLE-LAYOUT-PLAN.md](BATTLE-LAYOUT-PLAN.md) · D3 parts only; Q0 approval unknown; kinetic layer agent-ratified |
| D2 save UI | A slim lobby strip, never a dialog, for restore offers and backup prompts. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW8) | [NAVIGATION.md](NAVIGATION.md) |
| 旅程閣 sign-in and backup | Two-step email code, cloud backup and restore. | shipped-live | 0.7.0 (unchanged) | owner-approved (OW9) | [ACCOUNTS.md](ACCOUNTS.md) · zh-Hant only |
| 旅程閣 account controls | Deletion with a second email code, the session list, the 30-day shelf, export, and the native envelope on iOS. | on-main | 0.7.0 (new) | owner-approved (OW1, OW2) | [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md) · flags off |
| Store-build targets | web, native (offline guest), and the online ios and android targets. Server, contract and chain code are barred from store builds. Store builds (native, which Steam also packs, ios and android) leave out `stage.html` and everything under `stage/`, and set `i18n.mjs` to its store scope: zh-Hant only, with no language picker. The build and the release guards refuse an artifact that breaks either rule. | on-main | 0.7.0 (new) | owner-approved (OW2, OW4; Decisions 1 (a), 27 (b)) | [tools/build.mjs](../tools/build.mjs) · iOS: iPhone, portrait, 16.2+ (raised from 16.0 by PR #104), zh-Hant; `STORE_EXCLUDED`, `STORE_EXCLUDED_PREFIXES`, `STORE_EDITS` (PR #99); 萬象集市 ships in web, ios and android today, and Decision 36 takes it out of the ios build for 0.7.0 (pending): C1, C21 |
| Shell localization (live) | 100 shell strings in 繁/EN/简, with a selector offering 繁體中文, English and 简体中文, none labelled as a preview. Game screens stay zh-Hant, and the device language is ignored. | shipped-live | — | agent-proposed | [L10N-SHELL-CONTRACT.md](L10N-SHELL-CONTRACT.md) · what production serves; shipped before the owner's review; main replaces it (next row): C21 |
| Shell localization (main) | 100 shell strings in 繁/EN/简. On the web a selector offers 繁體中文 plus English and 简体中文, labelled "English (preview)" and "简体中文（预览）". Store builds show 繁體中文 only, with no selector, and ignore a saved preference or `?locale=`. Game screens stay zh-Hant, and the device language is ignored. | on-main | 0.7.0 (new) | agent-proposed; store scope owner-approved (Decision 27 (b)) | [L10N-SHELL-CONTRACT.md](L10N-SHELL-CONTRACT.md) · PR #99, not deployed: `LOCALE_SCOPE` and the preview labels: C21 |
| Localization plan | Extract every string, add detection and fonts, then ship English and 简中 after the owner's review. | doc-only | unscheduled | owner-recorded 2026-10-21 | [I18N-PLAN.md](I18N-PLAN.md) |
| Accessibility baseline | 44 px targets, labelled controls, a focus trap, an announcer, reduced motion, fast and skip, keys and gamepad. | shipped-live | 0.7.0 (unchanged) | unknown | [NAVIGATION.md](NAVIGATION.md) · not tested with VoiceOver or TalkBack |
| First-screen budget | The first-visit first screen stays ≤1.5 MiB gzip; only that gate fails `npm run assets:budget -- --check` and the test. First-visit headroom under 120 KiB and a returning-player first screen over the cap are alerts: `tools/payload-budget.mjs` prints them and lists them in `report.alerts`. | on-main | 0.7.0 (unchanged) | owner-approved (Decision 14 (b)) | [CONTENT-RELEASE-PIPELINE.md §3](CONTENT-RELEASE-PIPELINE.md#3-圖片與動畫預算) · PR #100; current figures in its 2026-12-10 note: C22 |
| Android chrome | Deep jade and gold, an Android 12 splash, dark system bars and localized app names. | branch/PR | 0.7.x | agent-proposed | [PR #61](https://github.com/cambridgetcg/mythseal/pull/61) · C25 |
| Store presentation | Screenshots, a G6 recording and review notes with the fixed code. | doc-only | 0.7.0 (new) | agent-proposed | [V070-STORE-COMPLIANCE-CHECKLIST.md](V070-STORE-COMPLIANCE-CHECKLIST.md), [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md) · review code owner-approved (OW5); the review notes and a screenshot plan (iPhone, portrait, zh-Hant, only what the build exposes) drafted by PR #104 and not yet reviewed; no screenshot taken; no Trading Post shot or review-notes section in 0.7.0 (Decision 36): C20 |

## 7. Animation and presentation

The Sanctuary's motion uses dependency-free CSS and Web Animations plus the agent-ratified Path A+ layer. All of it sits behind the comfort settings in `shanhai.experience.v1`. Nothing has been measured on a physical phone (C23). Stage motion is in [§9](#9-the-stage-page).

| Item | Design | Status | Target | Approval | Doc · notes |
|---|---|---|---|---|---|
| Battle reveal | A timed reveal of pills, clash and damage. It can always be skipped and is instant under fast pace or reduced motion. Presentation never settles rewards. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [IMMERSION.md](IMMERSION.md) |
| Comfort preferences | Sound off at first run, motion follows the system, pace normal or fast, no default shake or flashing, pause when hidden. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [IMMERSION.md](IMMERSION.md) · on production `flash()` ignores the motion setting; on main PR #108 skips it under reduced motion and clears a running flash when reduced motion turns on: C7 |
| Map piece | The jade 旅 disc hops along routes and lands at once under reduced motion. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-23 | [MAP-PIECE-PROTOTYPE.md](MAP-PIECE-PROTOTYPE.md) · placeholder art |
| Navigation motion | Short glides between destinations and a portal into battle, in full motion only. | shipped-live | 0.7.0 (unchanged) | agent-proposed | [NAVIGATION.md](NAVIGATION.md) · PR #42 waited for an owner feel-check, which is not recorded |
| Path A+ runtime | A WebGL2 backdrop shader with a Canvas2D fallback, an FX layer and procedural foley, all calm under reduced motion. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [sanctuary-stage.mjs](../sanctuary-stage.mjs) · no design doc, no handling for a lost WebGL context; owner go-ahead relayed, unquoted |
| Playmat material hook | The chosen playmat tints the backdrop, more strongly in battle. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md) |
| Battle kinetic layer | Foil tilt, drag to play, pill scrub, keyboard and gamepad. Off under reduced motion. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [BATTLE-LAYOUT-PLAN.md](BATTLE-LAYOUT-PLAN.md) · PR #49; no smoke test for drag or gamepad |
| WX-01 unsealing ritual | Once the receipt is saved, the player drags to tear the pack's wax ribbon. Skipped under reduced motion or fast pace. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [WX01-DROP-RATES.md](WX01-DROP-RATES.md) · PR #50 |
| Map effects | Roads over cleared nodes, a lantern on the frontier, parallax and arrival sparks. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [MAP-PIECE-PROTOTYPE.md](MAP-PIECE-PROTOTYPE.md) · PR #53 |
| Springs | Shared spring presets that snap under reduced motion. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [motion-springs.mjs](../motion-springs.mjs) |
| Haptics | Short vibrations through a Capacitor plugin or `navigator.vibrate`. Off under reduced motion. | shipped-live | 0.7.0 (unchanged) | agent-proposed | [experience.mjs](../experience.mjs) · web only; iOS gets none without `@capacitor/haptics`: C24 |
| Sanctuary audio | Procedural Web Audio only, off at first run. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [IMMERSION.md](IMMERSION.md) |
| Performance budgets | The first-screen cap gates first visits; returning players alert (Decision 14 (b)). One animated detail card at a time, a ≤300 KiB FX atlas and decode tracking are proposed. | on-main | 0.7.0 (unchanged) | agent-proposed | [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md) · C23 |
| Audio Sprite v1 | 17 CC0 cues waiting for the owner to listen to them. | doc-only | unscheduled | agent-proposed | journal only (report_e94f6057) · Decision 23 |
| IMMERSION additions | An ambience dip at commit, an XP flow animation, a compact portrait battle, card motifs and faction sounds. | doc-only | unscheduled | owner-recorded 2026-09-22 | [IMMERSION.md](IMMERSION.md) · direction only |

## 8. Assets and the art pipeline

Shipped art is WebP, built deterministically from committed PNG originals. Frames, text and seals are drawn in code. The written rules (OW7 and the ART-ONBOARDING template) are strict, but from 2026-12-01 practice did not follow them (C8). The owner amended the rules on 2026-12-09 (Decisions 11, 12, 21, 22 and 26), and on 2026-12-10 PR #105 backfilled the 2026-12 records on main; the owner's sign-off before store submission is still to come. Stage art is in [§9](#9-the-stage-page).

| Item | Design | Status | Target | Approval | Doc · notes |
|---|---|---|---|---|---|
| Provenance and intake | Art lives under `assets/`, with prompt and provenance in `docs/ART-*.md`. Originals are never overwritten, art holds no text or frames, and only the game's own art may serve as reference. | on-main | 0.7.0 (unchanged) | owner-approved (OW7) | [ART-ONBOARDING.md](ART-ONBOARDING.md) · reference rule owner-recorded 2026-10-20; lossless transcodes allowed with both hashes recorded (Decision 12 (b)); practice diverged, and PR #105 backfilled the 2026-12 records: C8 |
| Art direction 2026-09-21 | "Eastern mythology × refined dark fantasy". | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-21 | [ART.md](ART.md) · `docs/ART.md:7`; the owner adopted the 2026-12-01 direction in its place (Decision 11 (a)), which ART.md's 2026-12-09 section records (PR #105) |
| Art direction 2026-12-01 | "Mineral Pigment, Ink & Lacquer Chiaroscuro": matte 岩彩 silk painting, with safe zones, faction palettes and treatment recipes. | on-main | unknown | agent-proposed; adopted by the owner (Decision 11 (a)) | [ART-STUDIES.md](ART-STUDIES.md) · in use since PR #39 (`tools/art-brief.mjs:24-26`); recorded in ART.md by PR #105 |
| Rarity frames | 凡品/靈品/神品 frames drawn in code, never tied to combat. No default perpetual shine. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09-22 | [EXPANSION-WX01.md](EXPANSION-WX01.md) · the 2026-12-01 restyle is agent-proposed |
| Live art library | Character and WX-01 atlases, specials, and world and story maps, made with the built-in gpt-image tool with C2PA and exact prompts. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-09 | [ART.md](ART.md) |
| Onboarding, scene and key art | Key art, a share card, 守渡弈者, the shore, the 洞府 backdrop and four rule vignettes, made with Antigravity on 2026-12-02. | shipped-live | 0.7.0 (unchanged) | agent-proposed; accepted by the owner (Decision 11 (a)) | [ART-ONBOARDING.md](ART-ONBOARDING.md) · records backfilled by PR #105, with the original JPEG hashes carried from the 2026-12-02 commits and the prompts, model and settings unknown; awaiting the owner's sign-off before store submission (Decision 22 (b)): C8 |
| Own-art studies | Three special-print studies, preview only. | on-main | unscheduled | agent-proposed | [ART-STUDIES.md](ART-STUDIES.md) · records backfilled by PR #105, which also removed their depth maps from the public Stage assets: C11 |
| LZ-01 and HL-01 art | Character and special art for the two literary sets, on preview pages only. | on-main | unscheduled | owner-recorded 2026-09-23 | [ART-LZ01.md](ART-LZ01.md), [ART-HL01.md](ART-HL01.md) · HL-01 recorded 2026-10-11 |
| Booster art contract | Series order and rules for alternate-art moments, with text set in code. | doc-only | unscheduled | owner-recorded 2026-09-23 | [BOOSTER-SERIES.md](BOOSTER-SERIES.md) |
| Derivative pipeline | A manifest drives deterministic WebP derivatives that CI checks. Only WebP ships, with no fallback for old Safari. | shipped-live | 0.7.0 (unchanged) | agent-proposed | [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md) · approval to open PR #39 relayed, unquoted (report_3c69bb86); RELEASE-NEXT item 2 open: Decision 33 |
| Per-asset budgets | Size caps for thumbnails, details, maps, animations and FX atlases. Only the image caps are encoded. | on-main | 0.7.0 (unchanged) | agent-proposed | [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md) · `stage/art` untracked |
| Cultural materials | Six procedural craft textures, six playmats, five sleeves and chops drawn at runtime. Cosmetic only. | shipped-live | 0.7.0 (unchanged) | agent-ratified (not owner) | [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md) |
| Brand mark, icons, capsules | Every store icon and capsule is rendered from one SVG mark. | on-main | 0.7.0 (new) | agent-proposed | [tools/assets/brand.mjs](../tools/assets/brand.mjs) · a local path is hard-coded at `:27` |
| Android splash | Frameless jade and gold splash drawables. | branch/PR | 0.7.x | agent-proposed | [PR #61](https://github.com/cambridgetcg/mythseal/pull/61) |
| Store screenshots and listing art | Live gameplay or committed, hash-tracked art only. Nothing Web3. | doc-only | 0.7.0 (new) | owner-recorded 2026-10-21 | [ART-ONBOARDING.md](ART-ONBOARDING.md) · the owner recorded only the 上架 gate; the rest is agent-proposed |
| AI-content disclosure | A draft Steam disclosure and public page. | doc-only | 0.7.x | agent-proposed | ops `compliance/STEAM-AI-DISCLOSURE-DOSSIER.md` · overstated: C8; needed in v0.7.0 only if Steam joins |
| Generation routes in use | gpt-image (38 PNGs, with C2PA), Antigravity (11 PNGs, no C2PA), an unrecorded tool (Stage figurines and pouch) and Depth-Anything (normal and card-depth maps). | unknown | unscheduled | unknown | [ART-ONBOARDING.md](ART-ONBOARDING.md), [ART-STAGE.md](ART-STAGE.md) · Decision 21 (c): any generator whose record meets the template; ART-STAGE (PR #105) records the figurines' and pouch's tool as unknown and finds Depth-Anything-V2 named only in commit messages, code comments and the journal: C30 |
| Who approves art | As written, the owner approves the brief and the selection. In practice, pods generated, selected and merged the art. | on-main | 0.7.0 (unchanged) | owner-approved (OW7) | [ART-ONBOARDING.md](ART-ONBOARDING.md) · the charter's autonomy is agent-ratified; Decision 22 (b): the owner signs off before store submission, and every 2026-12 record now says it awaits that (PR #105) |
| T2 primer and its art | An illustrated reference scroll, never a gate, planned with ArtCraft. | doc-only | unscheduled | owner-recorded 2026-10-20 | [ART-ONBOARDING.md](ART-ONBOARDING.md) · "later, not now"; Decision 25 |
| Map-piece final art | A studio piece to replace the placeholder. | doc-only | unscheduled | owner-recorded 2026-09-23 | [MAP-PIECE-PROTOTYPE.md](MAP-PIECE-PROTOTYPE.md) |
| Art and release manifests | Template → art version → derivatives, plus a release manifest with the rules version and an assets hash. | doc-only | unscheduled | agent-proposed | [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md) |
| Animation runtime rule | DOM, CSS and Web Animations first; PixiJS only as a separate FX canvas. | on-main | unknown | agent-proposed | [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md) · practice differs: C2; Decision 20 |
| Fonts | System fonts with a per-language stack. Adds 0 bytes. | shipped-live | 0.7.0 (unchanged) | owner-recorded 2026-10-21 | [I18N-PLAN.md](I18N-PLAN.md) |

## 9. The Stage page

`/stage.html` is a separate page built on a vendored copy of PixiJS 8.23, alongside the Sanctuary. It shipped with the 2026-12-04 deploy, which the owner later approved. The owner set its scope on 2026-12-09, and build wave 1 built it on main (PRs #99 and #101, 2026-12-10):

- **Web only, by URL** (Decision 1 (a)). Nothing in the game links to it, and no store build carries it: native (which Steam also packs), ios and android all leave out `stage.html` and `stage/*`. The desktop shell refuses Stage URLs, and its packing filter skips Stage files.
- **A sandbox** (Decision 2 (a)). The Stage reads the journey once, through a read-only view, and writes only its own key, `mythseal-stage-sandbox-v1`. No free pack and no practice reward reaches the real save. The rarest-pack key works only with `?dev` in the URL, and its cards stay in the sandbox too.
- **Classic rules by default** (Decision 19 (a)). 漸丹·五選四 is an opt-in lab toggle.
- **執令者 is the canon** (Decision 30 (b)). The player is 執令者; 執卷人 is the Stage's guide.
- **Comfort first** (Decision 15 (a)). The Stage still lacks the comfort settings, and it needs them before it could enter any app. Entering an app would also need a new owner decision.
- **Saves the old Stage changed stay as they are** (Decision 38). **Decided by the owner, 2026-12-11:** "Leave saves as they are (Recommended)". Deploying main stops new Stage writes to the real save; the cards, coins, XP and battle counts the old Stage already wrote stay, and nothing cleans them up.

Targets below are web only. **Nothing from the wave, or from PR #105 (2026-12-10), is deployed:** mythseal.com serves `8c42064` (Decision 35), which still carries the earlier Stage from `250d17d`, and that Stage writes the real save. [STAGE-ENGINE.md](STAGE-ENGINE.md) owns the detail.

| Part | Design | Status | Target | Approval | Doc · notes |
|---|---|---|---|---|---|
| Runtime | Vendored PixiJS with a strict-CSP shim and three scenes (atlas, duel, pack opening). Adds 0 B to the first screen. | shipped-live | 0.7.0 (unchanged), web only | agent-relayed; web-only scope owner-approved (Decision 1 (a)) | [STAGE-ENGINE.md](STAGE-ENGINE.md) · stage JS/CSS ~375 KiB gz including PixiJS (~250 KiB of it); `stage/art` ~0.85 MiB in production, ~0.79 MiB on main after PR #105; PRs #74, #75; store builds leave it out (PR #99); since PR #105 the browser test fails on any strict-CSP violation: C1 |
| Rules | Classic rules from `engine.mjs` by default. 漸丹·五選四 is an opt-in lab toggle, labelled 實驗 and switched with the V key: pills start at 6 and rise by 2 a round, up to 12; draw 5, play 4; initiative is recomputed from the five-card hands, with randomness injectable. | on-main | 0.7.0 (new), web only | owner-approved (Decision 19 (a)) | [stage/sandbox.mjs](../stage/sandbox.mjs) · `STAGE_RULESETS`, `applyRuleset` (PR #101); the lab rules are not in `engine.mjs` or DESIGN.md, and nothing outside the Stage plays them: C6 |
| Economy | A sandbox. Stage packs are still free, but every revealed card stays in the sandbox. Practice pays Stage coins (弈境靈錢) that exist only in the sandbox. The free unlock buttons are gone. The rarest-pack showcase (萬象神包, the G key) appears only with `?dev`, `?dev=1` or `?dev=true`. | on-main | 0.7.0 (new), web only | owner-approved (Decision 2 (a)) | [STAGE-ENGINE.md](STAGE-ENGINE.md) · PR #101; production still mints Stage pulls into the real save, and Decision 38 leaves what it already minted: C4, C5, C12, C14 |
| Saving | Reads the journey once on load into a detached copy, through a view with `getItem` only, and never writes it. Everything the Stage records goes to `mythseal-stage-sandbox-v1`. No restore; backups belong to the Sanctuary's 旅程存檔. | on-main | 0.7.0 (new), web only | owner-approved (Decision 2 (a)) | [stage/sandbox.mjs](../stage/sandbox.mjs) · PR #101; `tests/stage-sandbox.test.mjs` and `tests/stage-browser.test.mjs` fail on any other write; production's old Stage writes the real save until main is deployed, and those writes stay (Decision 38): C3 |
| Chrome | Mode switch, deck presets, the rules toggle, Stage coins, a 練習沙盒 badge, a binder drawer, languages and sound. The binder offers shipped playmats and sleeves only; LZ-01 and HL-01 stay hidden (Decision 31 (a)). The languages come from `i18n.mjs`: on the web, 繁體中文 plus "English (preview)" and "简体中文（预览）". Zoom is locked. | on-main | 0.7.0 (new), web only | agent-relayed; hidden sets owner-approved (Decision 31 (a)) | [STAGE-ENGINE.md](STAGE-ENGINE.md) · PR #101: C7, C12, C21 |
| Battle choreography | A spring-driven hand, drag to the altar, a 12-bead pill tray, lunges, hitstop, screen shake and bursts. | shipped-live | 0.7.0 (unchanged), web only | agent-proposed | [STAGE-ENGINE.md](STAGE-ENGINE.md) · no reduced-motion, fast or skip path: C7 |
| 2.5D shaders | Lantern light over the maps, and a holo depth filter on every special card in both hands that animates even when idle. | shipped-live | 0.7.0 (unchanged), web only | agent-proposed | [STAGE-ENGINE.md](STAGE-ENGINE.md) · C7, C23 |
| Pack ripper | Pack tilt, a tear ribbon, a sunburst, 3D flips and a pity gauge, with a 24 px shake. | shipped-live | 0.7.0 (unchanged), web only | agent-proposed | [STAGE-ENGINE.md](STAGE-ENGINE.md) · C7 |
| Atlas and guide | 5 realms over 4 painted maps with 29 practice encounters. The player is 執令者 (the header reads 執令者 · 弈境練習); 執卷人, in 3 figurine forms, is the Stage's guide and walks the route. Atlas clears are sandbox clears and never count in the Sanctuary. | on-main | 0.7.0 (new), web only | owner-approved (Decision 30 (b)) | [STAGE-ENGINE.md](STAGE-ENGINE.md) · PR #101; text only, the figurine art is unchanged; only 9 encounter ids match Sanctuary nodes: C26 |
| Audio | Procedural ambience and foley, on by default and not paused when the page is hidden. | shipped-live | 0.7.0 (unchanged), web only | agent-proposed | [stage/audio.mjs](../stage/audio.mjs) · C7 |
| Art | 3 figurines of 執卷人, a foil WX-01 pouch, 4 normal maps from Depth-Anything-V2-Small and 16 card-depth maps. | shipped-live | 0.7.0 (unchanged), web only | agent-relayed | [STAGE-ENGINE.md](STAGE-ENGINE.md), [ART-STAGE.md](ART-STAGE.md) · production serves all 24 files. On main, PR #105 removed the 3 preview-study depth maps (13 remain, C11) and added ART-STAGE, which hashes the 21 files that remain and states the unknowns: no masters or original hashes, no tool or prompts for the figurines and the pouch, and Depth-Anything-V2 named only in a commit message, code comments and report_5254c3cd. Awaiting the owner's sign-off before store submission (Decision 22 (b)), though no store build carries it: C8 |
| Lifecycle | `destroy()` tears the page down: it stops the ticker, removes its window, canvas and DOM listeners and destroys the PixiJS app. A lost WebGL context pauses the ticker until the context is restored; `pagehide` tears down unless the page goes into the back-forward cache. | on-main | 0.7.0 (new), web only | agent-proposed | [STAGE-ENGINE.md](STAGE-ENGINE.md) · PR #105, ported from PR #82; `tests/stage-browser.test.mjs` checks teardown in desktop Chromium only; `tests/stage-sandbox.test.mjs` checks that the context-loss handlers are wired, but no test triggers a context loss |
| Doorway and bridge | A 弈境星圖 pill in the lobby, shown from the first visit, plus a shared cosmetics loadout and binder, canonical clears and a writer lock. | retired | — | agent-proposed | [PR #82](https://github.com/cambridgetcg/mythseal/pull/82) · retired by Decisions 1 (a) (no in-app doorway) and 2 (a) (no shared save); the PR was closed unmerged on 2026-12-10, and PR #105 ported its WebGL teardown and strict-CSP checks to main (the row above) |
| Economy routing | Send Stage matches, packs, coins and XP through the Sanctuary's save commands. | retired | — | agent-proposed | [STAGE-V1-PLAN.md](STAGE-V1-PLAN.md) · Decision 2 (b), not chosen |
| Phases 2–4 | v0.8: campaign maps, Deck Forge and Binder on the Stage. v0.9: overlays, reduced motion and recovery from a lost WebGL context. v1.0: the Stage becomes `index.html`. | retired | — | agent-proposed | [STAGE-V1-PLAN.md](STAGE-V1-PLAN.md) · Decision 20 (a) keeps the DOM shell primary; comfort is required before any app, not deferred to v0.9 (Decision 15 (a)); PR #105 already pauses the Stage on a lost WebGL context (Lifecycle, above) |

Addressed on main by build wave 1: C1, C3, C4, C5, C26 and C27, and C6 and C12 in part (§11). Addressed on main by PR #105 (2026-12-10): C11, and C8 in part (the owner's sign-off is left). Decided without a code change: C2 (Decision 20 (a); phone measurements are left, C23). Still open: C7's Stage side (PR #108 fixed its Sanctuary side, `flash()`, in §7). Related decisions: 1, 2, 15, 19, 20, 22, 30, 31 and 38.

## 10. Retired or superseded

Do not build these.

- Commercialization, IAP, paid currency and paid acquisition (OW6). This includes the ops M5 paid ads, the Umami analytics funnel and `/go/` link router, and "future paid cosmetic offerings" (C29).
- Collectible issuance (OW6). Wallet linking, wallet sign-in, sealing, `contracts/` and the Base Sepolia pilot stay dormant on main. Reopening them needs a new owner decision under LG7 and LG8. The TRADING-ROUTE-2026-10 on-chain route is research only (C17).
- The Ring 2 web-only market beta before v0.7, superseded by OW1 and OW2 (C19).
- The v0.6.2 "Ring 1" store release and the v0.6.2 and v0.6.3 labels, together with the ops v0.6.2 news, listings, Koubou spec and odds `rulesVersion` (C31; OD4b).
- Offline-first iOS v0.7.0. The owner's D5 (2026-12-01, recorded in PLATFORM-AUTH-DESIGN F20) was superseded by the owner on 2026-12-03 (OW1, OD4a).
- "0.6.x store builds are always the offline guest build", for the ios and android targets.
- The Council register line "PixiJS never in Ring 1 dist" (`docs/STUDIO-GOVERNANCE.md:130`), overtaken by PR #74. The renderer question itself was answered by Decision 20 (a) on 2026-12-09 (C2).
- The `proto/arena-table-feel` prototype pages, superseded by PRs #47–#53.
- PR #82's Stage doorway and bridge (Phase 1.5), retired by Decisions 1 (a) and 2 (a); routing Stage packs and rewards through the Sanctuary's save commands (Decision 2 (b), not chosen); and STAGE-V1-PLAN's Phases 2–4, which end with the Stage replacing `index.html`, not planned under Decision 20 (a).
- The Sharp/libvips build and the PNG fallback, superseded by WebP-only output.
- ART-ONBOARDING's 2026-10-20 plan for T-01 and T-07 (identity brief first, then ArtCraft), overtaken by the 2026-12-02 art (C8).
- The uncommitted `n2/landscape-short-phones` worktree (9 files), superseded by PRs #26 and #31.
- The legacy boxy "Astra" panels, now only a fallback under the artifact skin.
- Account deletion by emailing support, superseded by in-app deletion (behind a flag).
- The parked branch `feat/auth-deletion-edge-infra` (local only, 1 commit, not on origin) and the pods' `msrt_` token format, both superseded by the auth design of record.

## 11. Conflicts

C-numbers are stable ids, not a ranking. The groups match [§3](#3-v070-release-scope). Each column holds one sentence. The "What actually happens" column describes `250d17d`. Where build wave 1 (PRs #99–#102), PRs #104–#106, PRs #107–#109 (2026-12-10) or PRs #112–#132 (2026-12-11) changed main, the Fix column opens with **Addressed** or **Partly addressed**, the PR, and what is left; none of it is deployed. Where an owner decision settled a conflict without a code change, the Fix column opens with **Decided**, the decision, and what is left. The evidence, with file and line citations, is in [Appendix B](#appendix-b-conflict-evidence). Older historical docs in [Appendix A](#appendix-a-stale-documents-and-checked-claims) still predate later code; public hygiene, `docs/README.md` indexing and top-level release headers were swept and CI-guarded in PRs #112, #118 and #120.

### Blocks v0.7.0

**All 14 were decided by the owner on 2026-12-09.** Each took the recommendation except Decision 13: v0.7.0 is submitted without the first-time-player playtest, so D3's written exit check stays unmet. Both owner actions these choices needed were done on 2026-12-09: Resend upgraded to Pro (Decision 6), and staging transferred to its own Free organisation (Decision 7). With Supabase Pro ($25) and Workers Paid ($5), spend sits at the $50 cap.

| Id | What the rule or doc says | What actually happens | Fix | Decision |
|---|---|---|---|---|
| C1 | The owner's scope covers accounts and trading only, and I8 bars dormant code from store builds; a checklist "Founder Mandate" claims the Stage for v0.7.0 without quoting the owner. | Main bundles the Stage into every build target with no in-app link; PR #82 adds a doorway and calls it v0.7.0. | **Addressed (PR #99).** Decision 1 (a) keeps the Stage on the web by URL; no store build carries it, and the build and release guards refuse one that does. PR #82's doorway is retired, and the PR was closed unmerged on 2026-12-10. | 1 |
| C3 | Every save write runs under the save lock, and every restore uses the strict fenced path (OW8, I10). | The Stage saves on load and after every match, and restores, with no lock, so it can overwrite a newer save from another tab. | **Addressed (PR #101).** The Stage writes only `mythseal-stage-sandbox-v1` and offers no restore. | 2 |
| C4 | WX-01 packs cost 300 earned coins, with receipts saved before the reveal, and practice pays nothing. | Stage packs are free and unlimited, a key forces a god pack, flipped cards enter the real save, and practice pays coins and XP. | **Addressed (PR #101).** Stage pulls and Stage coins stay in the sandbox, and the rarest-pack key needs `?dev`. Stage packs are still free, but they grant nothing outside the Stage. | 2 |
| C5 | First-battle teaching runs until the first battle is finished. | Every Stage match counts as a finished battle, so a player who opens the Stage first never sees the teaching. | **Addressed (PR #101).** Stage matches touch no stats or clears, and there is no doorway. | 2 |
| C8 | Art needs exact prompts, original bytes, C2PA and the owner's selection; a new model family is the owner's call; the owner's direction is 2026-09-21. | Eight live 2026-12 images lack prompts, originals, C2PA and selection, and follow an agent-proposed direction; the 24 Stage art files have no record at all. | **Partly addressed (PR #105).** The owner amended the rules on 2026-12-09 (Decisions 11 (a), 12 (b), 21 (c), 22 (b)), and PR #105 backfilled the records: the eight live images in ART-ONBOARDING with both hashes, the three studies in ART-STUDIES, and the 21 remaining Stage files in a new ART-STAGE. What nobody recorded at the time, such as the prompts, is marked unknown rather than reconstructed. Left: the owner's sign-off before store submission. | 11, 12, 21, 22 |
| C15 | The Trading Post opens after its gates, with inventory growing from play; the 5% fee assumes starting coins, free tradable cards and daily drops. | The server grants 8 untradable starter cards and 0 coins and has no card faucet; T4 is open, yet the checklist plans Trading Post screenshots. | **Partly addressed (PR #102; values PR #106, 2026-12-10).** Supply is the daily claim: 100 coins and 3 cards a day, which the owner decided on 2026-12-10. The rerun is in MARKET-ECONOMY-REPORT §0, and the fee stands (Decision 18 (a)). Left: the concerns in MARKET-ECONOMY-REPORT §0.5. Demand for base cards runs out by about day 60, coins pile up with little to spend them on, and each sybil account yields 5× the coins and 3× the cards. **Decided by the owner, 2026-12-11:** sybil farming: "Open as built, and watch (Recommended)" (Decision 37), with a read-only daily check of coin concentration and new accounts per day and a stated trigger for tightening, both pending; sinks: "Server 同名傳承 (Recommended)" (Decision 40), in 0.7.x before about day 45 after the Trading Post opens, after its own design. The Trading Post screenshots the middle column mentions are out of the iOS 0.7.0 build (Decision 36). | 4, 18, 36, 37, 40 |
| C17 | Collectibles are retired (OW6); wallets and sealing need a separate owner decision. | Wallet and seal routes have no flag of their own and would switch on with the web Trading Post; nothing is live. | **Addressed (PR #102, PR #112).** Wallet and seal routes are off unless `WALLET_SEAL_ENABLED` is `"true"`, and PR #112 marked `COLLECTIBLE-PHASE1.md`, `COLLECTIBLE-PHASE2.md` and `BASE-SEPOLIA-PILOT-RUNBOOK.md` retired/reference-only. | none (OW6) |
| C18 | Spend is capped at $50/month, and LG9 needs a host and a recorded PITR answer. | Staging is billed since 2026-12-09, so spend is about $40, or about $60 with Resend Pro; PHASE-T calls LG9 both recorded and open. | **Decided (Decisions 5–8, 2026-12-09).** Workers + Hyperdrive with polling, Resend Pro, staging on Free in its own organisation and no PITR in T0 (daily backups only) keep spend at the $50 cap; the billing in the middle column predates staging's transfer that day. Since PR #107 (2026-12-10), PHASE-T §1 records Decision 5 (a) and no longer offers both hosts, and the Workers path is built on main. | 5–8 |
| C20 | The checklist plans shots of the Stage and the Trading Post; the app is iPhone-only and in zh-Hant. | Neither is reachable in the app, and ops drafts for the uncut v0.6.2 target iPad, Android, Steam Deck and four languages. | **Partly addressed (PR #104, PR #126).** IOS-APP-STORE-V070 §4 plans iPhone, portrait, zh-Hant shots of only what the build exposes, and PR #126 added `tools/capture-ios-screenshots.mjs` (opaque RGB PNGs, store-build verified, no Stage). Left: final release screenshots, owner/counsel review, and retiring the ops v0.6.2 drafts. Decision 36 (2026-12-11): no Trading Post shot in 0.7.0; IOS-APP-STORE-V070's shot 7 is 0.7.1 material. | 28, 29, 36 |
| C21 | English and 简体 ship only after the owner's review (2026-10-21). | The selector is live on the web, and its English terms drift from the ops glossary. | **Addressed on main (PR #99, PR #121).** Store builds show zh-Hant only, the web labels English and 简体中文 as previews, and PR #121 reconciled the canonical English terminology glossary across `i18n.mjs` and `docs/L10N-SHELL-CONTRACT.md`. Left: owner LQA review before English or 简体 ships in apps (Decision 27 (b)). | 27 |
| C22 | The written gate covers first-visit and returning-player loads, unless the owner records a waiver or a first-visit-only scope (RELEASE-NEXT §11 go/no-go item 3). | First visits pass, 8 B above the alert line; returning players are 482,130 B over, with no waiver. | **Addressed (PR #100, PR #127).** Decision 14 (b) scopes the gate to first visits (`report.gate`), and PR #127 dropped the redundant static `world-map.webp` CSS URL in `adventure.css`, raising first-visit gzip headroom from `118.6 KiB` to `286.4 KiB` and clearing the `120 KiB` alert. Returning-player load stays alert-only. | 14 |
| C24 | D1, haptics and the skin target the apps, on iOS 16.0 and later. | `color-mix()` has no fallback below iOS 16.2; there is no Android back listener and no Haptics plugin. | **Partly addressed (PR #104, PR #114, PR #132).** The iOS minimum is 16.2 (`tests/ios-color-mix-target.test.mjs`), PR #114 fixed portrait vertical fit for multi-copy `我的戰卡` tiles, and PR #132 added `tools/portrait-fit-audit.mjs` (passing 24/24 Chromium emulated portrait states across 360–430px with 0 overflow and 419/419 controls ≥ 44×44px). Left, for later: physical-device WebKit check, haptics and Android Back. | none |
| C32 | An account must finish one server-settled match before trading. | Only the in-memory engine checks this; the Postgres engine does not, and no client plays server matches. | **Addressed (PR #102).** Decision 3 (b): a 24 h account age, enforced in the in-memory engine and by Postgres triggers (`TRADE_ACCOUNT_TOO_NEW`); the match routes are off. The SQL is still held back. | 3 |

### Fix before v0.7.0 if possible

| Id | What the rule or doc says | What actually happens | Fix | Decision |
|---|---|---|---|---|
| C2 | The runtime stays dependency-free, with CSS and Web Animations first. | PixiJS is live, and STAGE-V1 would replace the DOM shell by v1.0 with no plan for Back, N1 or screen readers. | **Decided (Decision 20 (a), 2026-12-09).** The DOM shell stays primary and vendored PixiJS stays on separate pages; STAGE-V1 Phases 2–4 are not planned. Left: physical-phone measurements (C23; Chromium harness added in PR #129). | 20 |
| C6 | Rules live in `engine.mjs` and DESIGN.md; store copy says "12 Life. 12 Pills". | The Stage defaults to another ruleset, coded in its harness with `Math.random`. | **Partly addressed (PR #101).** Classic rules by default, with 漸丹·五選四 as an opt-in lab toggle. Left: the ops store copy, not rechecked here. | 19 |
| C7 | Audio off at first run, reduced motion, skip, no default shake or flashing, pinch zoom kept. | The Stage plays sound by default, shakes up to 26 px, animates holo when idle and locks zoom; the Sanctuary's `flash()` ignores the motion setting. | **Addressed on main (PRs #108, #113, #123, #130).** Sanctuary `flash()` respects reduced motion (PR #108); Stage now starts muted with calm-by-default motion, skip/pace controls, zoom unlocked, and fixed `390x844` map-mode popover stacking (`tests/stage-browser.test.mjs`). Left: physical-device WebKit check before Stage could enter any app (Decision 15 (a)). | 15 |
| C9 | Agent charters claim a "Founder Mandate" of binding ballots and autonomy over art and the economy. | The design of record treats the charters as coordination, and the owner's dated words keep deploys and credentials with the owner. | **Addressed in repo (Decision 32 (a); PRs #116, #119).** This document uses dated owner-word labels; PR #116 enacted the owner-approved `docs/DEV-GROUP.md` charter and PR #119 trimmed superseded authority claims in `docs/STUDIO-GOVERNANCE.md`. Left: local ops `OPS-GOVERNANCE.md`. | 32 |
| C10 | O1, T1, N2, WebP-only output and the 2026-12 art each asked for owner review before merge. | Seven PRs merged on 2026-12-01/02 without it and are live. | **Addressed (Decision 33 (a), 2026-12-09; PR #117, 2026-12-11).** The owner accepted the four live packets on 2026-12-09 and answered all six open O1 questions on 2026-12-11, keeping shipped behavior (`docs/GENTLE-GUARDIAN-O1.md §10`). | 33 |
| C12 | Fire Mountain unlocks two cosmetics; literary-set items say they unlock in trials. | The resolver reads a field v5 profiles lack, literary items have no unlock path, and the Stage adds free unlocks and its own keys. | **Partly addressed (PRs #100, #101).** The resolver reads v5's `expansion.fireMountain`, LZ-01 and HL-01 items are hidden (Decision 31 (a)), and the Stage's free unlock and old keys are gone. Left: the Stage keeps its own catalogue with a copy of the shipped-set list (a test holds the two equal), and the server's material ids differ. | 31 |
| C14 | One card earns XP and coins on one schedule. | Four schedules exist. Offline: 20/12/0 for played copies. Stage: 35/15 to all 8 deck copies, plus practice coins. Server: 40/25/15, plus uncapped 80/40/20 coins. Passport: base + 6 a round + 8 for a clutch win, ×1.5 if traded. | **Partly addressed (PRs #101, #102).** The match routes are off and the Stage pays only sandbox coins. Left: aligning server settlement (`40/25/15` XP, `80/40/20` coins) to Decision 16 (a) awaits an owner-recorded numeric daily match coin cap before any online client. | 16 |
| C16 | The checklist ticks server XP with ribbons, PvP normalisation and a Realm Obedience cap. | The server settles XP and coins only, no PvP exists, and the cap reads a chapter count the client supplies. | **Addressed in repo docs (Decision 17 (c); PR #112).** `V070-STORE-COMPLIANCE-CHECKLIST.md`, `PHASE-T-HOSTING-AND-GATES.md` and `CARD-PROGRESSION-AND-TRADING-STATE.md` now untick/defer server ribbons, online PvP and Realm Obedience and match code truth. | 17 |
| C23 | One animated detail card at a time. | Holo runs on every special card, the backdrop shader runs every frame, and nothing has been measured on a phone. | **Partly addressed (PR #129).** PR #129 added `tools/stage-frame-measure.mjs` for reproducible calm vs full-motion rAF frame-time percentiles in headless Chromium. Left: physical-iPhone telemetry during G6 before Stage enters any app. | none |
| C29 | Paid acquisition is retired (OW6), and the apps promise no analytics (`privacy.html:53`). | Ops plans still include paid ads, an analytics funnel and a "User Acquisition" seat. | Mark them retired. | none (OW6) |

### Minor

| Id | What the rule or doc says | What actually happens | Fix | Decision |
|---|---|---|---|---|
| C11 | The studies are preview-only. | Their three depth maps ship publicly under `stage/art`. | **Addressed (PR #105).** The three maps are gone from `stage/art`, `stage/card-entity.mjs` and `hosting/public-assets.json`, and `tests/art-brief.test.mjs` keeps them out; ART-STAGE keeps their hashes. Production serves them until the next deploy. | none |
| C13 | One setting, one picker. | Two pickers write the same loadout. | **Addressed (PR #108).** `sanctuary-stage.mjs` no longer injects its picker, so `app.mjs`'s localized playmat and sleeve selects are the only one, and `settings.sleeve` has its 简 string. Production keeps both until the next deploy. | none |
| C19 | The Trading Post follows the gates and OW4. | Market docs still plan Ring 2, and the adapter turns trading on for every platform. | Update the docs and the adapter (PR #122 open on `fix/c19-market-adapter-and-docs`, awaiting cross-runtime review). | none |
| C25 | PR #61 carries the live game. | It is 152 commits behind and packages an old web build. | Rebase when Android's slot is known. | none |
| C26 | One protagonist and one atlas. | The Stage has 執卷人 and 29 encounters; the Sanctuary has 執令者, oaths and 66 nodes. | **Addressed (PR #101).** Decision 30 (b): the Stage's player is 執令者 and 執卷人 is its guide. Its 29 encounters stay its own, and their clears stay in the sandbox. | 30 |
| C27 | The Stage uses the account client under the session lock. | The Stage has no account client, and PR #82 ticks a lock it never calls. | **Addressed (PR #101; docs 2026-12-10).** STAGE-ENGINE states that the Stage is account-free, and `tests/stage-sandbox.test.mjs` refuses an account client or a network call in its modules. The Stage is in no app, so G6 does not apply. | none |
| C28 | The leader reveals first. | Server matches pick the AI move after the player commits. | Add commit-and-reveal before any online client. | 3 |
| C30 | Art uses only the game's own references and an owner-chosen generator; new sounds need provenance. | ArtCraft is planned for T2, Antigravity made T-01 and T-07, and an ops plan would train a style LoRA. | The owner answers. | 21, 23–26 |
| C31 | Version labels match releases. | "v0.6.2", "v0.6.3" and "v0.7" label features already live in 0.6.1, and ROADMAP and AGENTS still say v0.5.1. | **Addressed in core repo docs (PRs #112, #118, #120).** `ROADMAP.md`, `AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/README.md`, `docs/HANDOVER.md`, `docs/HOSTING.md` and `docs/V070-STORE-COMPLIANCE-CHECKLIST.md` separate live `v0.6.1` from planned `v0.7.0`, guarded by `tools/check-public-hygiene.mjs`. Left: retiring v0.6.2 drafts in the local ops repo. | none |

## 12. Decisions for the owner

Each row gives the question, the options, the recommendation with one reason, what it depends on, and what happens if no answer comes.

### Blocks v0.7.0

Suggested order: 1 → 2; 3 → 4; 6 → 7 → 5 → 8; 9 → 10; 12 → 11; then 13 and 14.

| # | Question | Options | Recommended | Depends on | If unanswered |
|---|---|---|---|---|---|
| 1 | Is the Stage part of v0.7.0? (C1) | (a) web only by URL, kept out of store builds · (b) in the apps through PR #82, after C3–C7 are fixed · (c) take it down | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): keeps unreviewed save, economy and comfort gaps out of the first store release | — | agents prepare (a); 15 stays moot |
| 2 | May the Stage touch the real save? (C3–C5) | (a) a sandbox that writes nothing · (b) route it through the Sanctuary's save commands with prices and receipts | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): stops the free faucet and the unlocked writes with the least work | 1 | agents prepare (a) |
| 3 | How does an account qualify to trade? (C32, C28) | (a) build an online battle client with commit-and-reveal so the one-match rule can be met · (b) replace the rule with account age, for example 24 h after first sign-in, enforced in Postgres · (c) no rule in T0 | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): the online client is the largest unplanned Trading Post build, and online battles can follow in 0.7.x | — | the rule lapses, because the Postgres engine has no check |
| 4 | Where do online cards and coins come from (T4)? (C15) | (a) card drops from server matches · (b) server packs bought with earned coins · (c) a small capped daily claim of coins and a card · (d) a larger one-time starter grant | **Decided by the owner, 2026-12-09: (c)** (as recommended). Recommended was (c): the only option that works without online battles and keeps supply growing. **Values decided by the owner, 2026-12-10: 100 coins and 3 cards per claim**, the cards being 3 different characters. These replace the 20 coins and one card an agent chose provisionally, and PR #106 put them on main on 2026-12-10; the rerun is in [MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18) | 3 | players hold 8 untradable cards and 0 coins |
| 5 | Which host runs the Trading Post? (LG9, C18) | (a) Workers + Hyperdrive with polling · (b) a London Node host (~$5–7/month) with push | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): no new host, inside the cap. PR #107 built it on main on 2026-12-10; staging waits for the owner's Hyperdrive steps (PHASE-T §3) | 6, 7 | LG9 fails; no Trading Post |
| 6 | Which email tier sends sign-in codes? (OD2c) | (a) Resend Free, 100 mails a day · (b) Resend Pro, $20/month | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): 100 a day would cap sign-ins and step-ups at launch | — | the current tier stays, capped if it is Free |
| 7 | Where does staging live? (OD3b, C18) | (a) its own Free organisation ($0, with a keep-alive) · (b) the Pro organisation (~$10/month) | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): with 6 (b), total spend stays at the $50 cap | 6 | (b), which with Resend Pro goes over the cap |
| 8 | Point-in-time recovery for the trading database? (LG9, OD2e) | (a) not in T0; daily backups only · (b) PITR, ~$100/month, above the cap | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): T0 is small and the cap holds; revisit before trading grows | 5 | LG9 cannot pass without a recorded answer |
| 9 | Children and age for accounts and trading (OD15) | (a) no age question, high-privacy defaults and a section for young players, after a short DPIA · (b) a minimum self-declared age | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): the auth design's recommendation | — | Phase 3 cannot start, so deletion cannot pass G3 before the iOS submission |
| 10 | Open the Trading Post in the EU? (ops T0 spec) | (a) hold it in the EU until a representative is appointed · (b) open everywhere | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): the ops spec's position; no legal view was checked here | 9 | (a), which needs a region check that is not yet built |
| 11 | The 2026-12 art and its direction (C8) | (a) accept the live art and adopt the 2026-12-01 direction · (b) accept the art, but keep the 2026-09-21 direction for new work · (c) replace the art before store builds | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a), once the records are backfilled: the live and planned art already follow it. Until the owner decides, ART.md:7 stands. PR #105 backfilled the records on 2026-12-10; the owner's sign-off comes under Decision 22 (b) | 12 | store builds wait |
| 12 | Original-bytes rule (C8) | (a) commit the generators' original files · (b) allow lossless transcodes with both hashes recorded | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): the 2026-12 originals were JPEGs transcoded to PNG and were never committed | — | the rule stands and the 2026-12 records fail it |
| 13 | Playtest before submission? (O7) | (a) at least 3 first-time players on phones first · (b) submit without it | **Decided by the owner, 2026-12-09: (b)** (not the recommendation). Recommended was (a): D3's written exit needs it, and no session is recorded | — | D3's exit stays unmet |
| 14 | First-screen budget for returning players (C22) | (a) waive for v0.7.0 · (b) scope the gate to first visits, with an alert for returning players · (c) fix before the cut | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): the returning profile is 482,130 B over and has no gate today | — | the written gate fails |

### Can wait until after v0.7.0

**All decided by the owner on 2026-12-09.** Each took the recommendation except two. Decision 21 (c): any image generator whose provenance record meets the ART template may be used. Decision 26 (b): only store listings count as 上架, so rules that apply "before 上架" do not hold art back from mythseal.com. Decision 33 left the six open O1 questions, which the owner answered on 2026-12-11.

| # | Question | Options | Recommended | Depends on | If unanswered |
|---|---|---|---|---|---|
| 15 | Stage comfort before it enters any app (C7). Blocks if 1 = (b) | (a) required first · (b) deferred to v0.9 as planned | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): the comfort rules are owner-recorded | 1 | (a) |
| 16 | Online XP and coin schedule (C14). Blocks if 3 = (a) | (a) the offline schedule, practice 0, with a daily coin cap · (b) the server code's 40/25/15 XP and uncapped 80/40/20 coins · (c) the Passport formula | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): one schedule for the same card everywhere | 3 | the match route stays off |
| 17 | Card Passport trade rules (C16) | (a) adopt the ×1.5 boost, bond and Realm Obedience · (b) drop them · (c) defer | **Decided by the owner, 2026-12-09: (c)** (as recommended). Recommended was (c): nothing online settles them yet | 16 | (c) |
| 18 | Trading Post fee and limits: 5% fee, 20–100,000 coins, 24 h cooldown, 72 h wash window | (a) confirm provisionally · (b) change | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): the coded values can stand once the rerun in 4 supports them. The 2026-12-10 rerun at the owner's claim (100 coins and 3 cards) gives no reason to change them, though the fee burns only 1.4% of the coins minted ([MARKET-ECONOMY-REPORT.md §0.4](MARKET-ECONOMY-REPORT.md#04-reading)) | 4 | the coded values stand |
| 19 | 漸丹·五選四 (C6) | (a) a lab toggle, classic by default · (b) a versioned engine mode with AI, tests and docs · (c) remove | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): one agent simulation is the only evidence | — | (a) |
| 20 | Long-term renderer (C2) | (a) the DOM shell stays primary; vendored PixiJS only on separate pages · (b) PixiJS replaces the shell by v1.0 · (c) no third-party runtime at all | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): keeps D1 Back, N1 and screen-reader play; revisit after phone measurements | — | (a) |
| 21 | Image generators for new art (C8, C30) | (a) the built-in gpt-image only · (b) gpt-image and Antigravity · (c) any tool whose record meets the template | **Decided by the owner, 2026-12-09: (c)** (not the recommendation). Recommended was (a): the only route with C2PA and exact prompts | — | (a) |
| 22 | When the owner signs off art | (a) before merge · (b) before store submission only · (c) the art pod approves its own work | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): keeps owner review without holding up merges. Since PR #105 (2026-12-10), every 2026-12 art record, the Stage's included, says it awaits this sign-off | — | (a), as written |
| 23 | Audio sources (C30) | (a) procedural only · (b) also CC0 and AI audio with provenance records | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): all shipped audio is procedural, and the sprite has not been auditioned | — | (a) |
| 24 | May agents train a style LoRA (a small add-on that teaches an image model a style) on the committed art? (C30) | (a) no · (b) yes, privately, with records | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): it goes beyond the 2026-10-20 own-reference rule | — | (a) |
| 25 | Tool for the T2 primer art (C30) | (a) ArtCraft's cloud generator · (b) the local Crafting Apps · (c) the generators approved in 21 | **Decided by the owner, 2026-12-09: (c)** (as recommended). Recommended was (c): ArtCraft was not used (OW7), and its output needs written commercial-use confirmation before 上架 | 21 | (c) |
| 26 | Does serving art on mythseal.com count as 上架? (C30) | (a) yes · (b) no, only store listings count | **Decided by the owner, 2026-12-09: (b)** (not the recommendation). Recommended was (a): the art is public either way | — | (a) |
| 27 | English and 简体 (C21) | (a) the owner reviews them before the cut so they ship in the apps · (b) apps zh-Hant only; the web keeps a labelled preview · (c) ship as they are | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): keeps the owner's 2026-10-21 rule without holding the cut | — | (b), §3 item 11 |
| 28 | Store listing languages (C20) | (a) zh-Hant and English (U.K.) · (b) zh-Hant only · (c) the four languages of the ops drafts | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): matches the app and the App Store Connect record's primary language | 27 | (a) |
| 29 | iPad (C20) | (a) iPhone only · (b) add iPad | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): the build is iPhone-only today | — | (a) |
| 30 | Narrative canon (C26) | (a) the Stage's 執卷人 frame · (b) the Sanctuary's 執令者 and oaths · (c) both, with 執卷人 as a Stage-only persona | **Decided by the owner, 2026-12-09: (b)** (as recommended). Recommended was (b): it is the live canon across 66 nodes and in saves | 1 | (b) |
| 31 | LZ-01 and HL-01 cosmetics (C12) | (a) hide until the sets ship · (b) visible and locked · (c) give them an unlock rule | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): today they promise an unlock that does not exist | — | (a) |
| 32 | Agent charters and the relayed 2026-12-02 delegation (C9) | (a) coordination records only; approval needs the owner's dated words · (b) binding within their stated scope | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a): matches the design of record and the owner's 2026-12-03 credential rule | — | (a) |
| 33 | Packets merged without review (C10): the O1 gentle guardian; the open T1 copy points; N2; WebP with no old-Safari fallback | for each: (a) accept as live · (b) revert | **Decided by the owner, 2026-12-09: (a)** (as recommended). Recommended was (a) for all four, then answer the six open O1 questions. **The six O1 questions were answered by the owner on 2026-12-11:** every answer keeps what is live (cap 2, the first battle only, the name and lines as shipped, the capped D3 tip), and questions 5 and 6 are closed as shipped in v0.7.0 ([GENTLE-GUARDIAN-O1.md §10](GENTLE-GUARDIAN-O1.md#10-open-questions-for-the-owner)) | — | they stay live |
| 34 | Where does this document live? | (a) the public repo's `docs/` · (b) the private ops repo · (c) an owner-only note | **Decided by the owner, 2026-12-09: (a)** | — | — |

### Decided by the owner, 2026-12-11

The owner answered these eight questions in a Claude Code session on 2026-12-11, about 14:30Z, by choosing one option each. Each choice is quoted exactly as written. The first two questions are quoted as asked; the others are summarised. The other options offered are not recorded in this document. Every choice was the option marked "(Recommended)", except Decision 35, which had no recommendation. The same day the owner also answered the six open O1 questions ([GENTLE-GUARDIAN-O1.md §10](GENTLE-GUARDIAN-O1.md#10-open-questions-for-the-owner), PR #117; Decision 33) and approved the development group charter ([DEV-GROUP.md](DEV-GROUP.md), PR #116); those are recorded there, not here.

| # | Question | Options | Recommended | Depends on | If unanswered |
|---|---|---|---|---|---|
| 35 | "Production serves 8c42064 (PR #98), not 250d17d; did you deploy it?" | not recorded here | **Decided by the owner, 2026-12-11: "Yes, I deployed it"** (no recommendation was offered). Production serves `8c42064`, deployed by the owner. The Worker version id and deploy time will be recorded in [HOSTING.md](HOSTING.md) after the owner's next deploy sitting. `8c42064` is `250d17d`'s game (v0.6.1) plus docs and the SEO pages of PRs #95 and #98, so it predates build wave 1 and still serves the earlier Stage. Where this document still says production runs `250d17d`, read `8c42064` | — | — |
| 36 | "Apple guideline 2.5.19 says an app must not include hidden or dormant features. The iOS build carries the 萬象集市 screen hidden until the Trading Post opens. For the first iPhone release (v0.7.0)?" | not recorded here | **Decided by the owner, 2026-12-11: "Ship accounts first (Recommended)"** (as recommended). The iOS build of 0.7.0 leaves 萬象集市 out. The Trading Post comes to iPhone in 0.7.1, with its own review once it is open, and the web keeps the hide-until-open entry. This changes the owner's 2026-12-03 v0.7.0 scope (OW1, OW4) for iOS. **Pending, not done:** leaving `trading-post-ui` out of `--target ios` in `tools/build.mjs` is a separate task. See §3 item 5, [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md) and [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md) | OW1, OW4; the owner's 2026-12-10 hidden entry | — |
| 37 | How to answer sybil farming of the daily claim ([MARKET-ECONOMY-REPORT.md §0.5](MARKET-ECONOMY-REPORT.md#05-concerns-for-the-owner), concern 3; C15) | not recorded here | **Decided by the owner, 2026-12-11: "Open as built, and watch (Recommended)"** (as recommended). The 24 h account age, the sign-up rate limit and the EU/EEA hold stay as built. An agent adds a read-only daily check of coin concentration and of new accounts per day, with a stated trigger for tightening. **Pending, not done:** the check and its trigger are a separate task. See §5 | 3, 4, 10 | — |
| 38 | What to do about the saves the old Stage changed (C3–C5) | not recorded here | **Decided by the owner, 2026-12-11: "Leave saves as they are (Recommended)"** (as recommended). Deploying main stops new writes; there is no cleanup. See §9 | 2 | — |
| 39 | When the version number becomes 0.7.0 | not recorded here | **Decided by the owner, 2026-12-11: "0.7.0 just before the iOS build (Recommended)"** (as recommended). The coming web deploy stays 0.6.1. One PR bumps the version to 0.7.0 right before the first iOS release-candidate or TestFlight build. See §3 item 14 | — | — |
| 40 | Sinks for the Trading Post economy ([MARKET-ECONOMY-REPORT.md §0.5](MARKET-ECONOMY-REPORT.md#05-concerns-for-the-owner), concerns 1 and 2; C15) | not recorded here | **Decided by the owner, 2026-12-11: "Server 同名傳承 (Recommended)"** (as recommended). A server-side 同名傳承 for Trading Post duplicates, with a coin fee, in 0.7.x, before about day 45 after the Trading Post opens. It needs its own design first, and Decision 16 (a) applies to it. An agent-proposed design, [SERVER-INHERITANCE-DESIGN.md](SERVER-INHERITANCE-DESIGN.md) (PR #135), awaits the owner's approval; nothing is built. See §5 | 4, 16, 18 | — |
| 41 | Who owns Mythseal's code, art and name (App Review guideline 5.2) | not recorded here | **Decided by the owner, 2026-12-11: "Mindicraft owns it (Recommended)"** (as recommended). Mindicraft Limited owns Mythseal, by a short written assignment from whoever holds it now. **Not yet done:** the assignment is an owner action. See [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md) and [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md) | — | — |
| 42 | App Privacy for the per-install binding key and the Trading Post region check ([IOS-APP-STORE-V070.md §1.4](IOS-APP-STORE-V070.md#14-operational--security-items-flagged-for-owner--counsel-review-od6f)) | not recorded here | **Decided by the owner, 2026-12-11: "Add Device ID only (Recommended)"** (as recommended). Declare Device ID (App Functionality, linked to the user, not used for tracking) for the per-install binding key. Coarse Location stays "No", because the country is read per request and never stored. Counsel confirms under OD6f. **Pending, not done:** the `PrivacyInfo.xcprivacy` change is a separate task. See §3 item 14 | 10 | — |

## 13. Sources

**Owning docs at main `250d17d`:**
- Rules and progression: [DESIGN.md](DESIGN.md), [CHARACTERS.md](CHARACTERS.md), [PROGRESSION.md](PROGRESSION.md), [BACKPACK.md](BACKPACK.md), [LOCAL-COMMANDS.md](LOCAL-COMMANDS.md), [EXPERIENCE-MODULES.md](EXPERIENCE-MODULES.md), [EXPERIENCE-LESSONS.md](EXPERIENCE-LESSONS.md)
- WX-01, campaign and modes: [WX01-DROP-RATES.md](WX01-DROP-RATES.md), [EXPANSION-WX01.md](EXPANSION-WX01.md), [CAMPAIGN-AND-EVENTS.md](CAMPAIGN-AND-EVENTS.md), [STORIES-AND-MODES.md](STORIES-AND-MODES.md)
- Onboarding: [TUTORIAL-T1.md](TUTORIAL-T1.md), [GENTLE-GUARDIAN-O1.md](GENTLE-GUARDIAN-O1.md), [BENCHMARKS-HABBY-SUPERCELL.md](BENCHMARKS-HABBY-SUPERCELL.md), [PLAYTEST-RECORD.md](PLAYTEST-RECORD.md)
- UI and layout: [NAVIGATION.md](NAVIGATION.md), [BATTLE-LAYOUT-PLAN.md](BATTLE-LAYOUT-PLAN.md), [MAP-PIECE-PROTOTYPE.md](MAP-PIECE-PROTOTYPE.md)
- Presentation and art: [IMMERSION.md](IMMERSION.md), [CONTENT-RELEASE-PIPELINE.md](CONTENT-RELEASE-PIPELINE.md), [ART.md](ART.md) and the `ART-*.md` records, [ART-ONBOARDING.md](ART-ONBOARDING.md), [ART-STUDIES.md](ART-STUDIES.md), [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md), [BOOSTER-SERIES.md](BOOSTER-SERIES.md)
- Literary sets: [EXPANSION-LZ01.md](EXPANSION-LZ01.md), [EXPANSION-HL01.md](EXPANSION-HL01.md)
- Stage: [STAGE-ENGINE.md](STAGE-ENGINE.md), [STAGE-V1-PLAN.md](STAGE-V1-PLAN.md)
- Localization: [I18N-PLAN.md](I18N-PLAN.md), [L10N-SHELL-CONTRACT.md](L10N-SHELL-CONTRACT.md)
- Accounts, platforms and trading: [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md), [ACCOUNTS.md](ACCOUNTS.md), [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md), [CARD-PROGRESSION-AND-TRADING-STATE.md](CARD-PROGRESSION-AND-TRADING-STATE.md), [CROSS-PLATFORM-TRADING.md](CROSS-PLATFORM-TRADING.md), [MARKET-SHELL-INTEGRATION.md](MARKET-SHELL-INTEGRATION.md), [MARKET-ECONOMY-REPORT.md](MARKET-ECONOMY-REPORT.md), [MARKET-BETA-RUNBOOK.md](MARKET-BETA-RUNBOOK.md), [TRADING-ROUTE-2026-10.md](TRADING-ROUTE-2026-10.md), [BACKEND-STACK.md](BACKEND-STACK.md)
- Release and store: [V070-STORE-COMPLIANCE-CHECKLIST.md](V070-STORE-COMPLIANCE-CHECKLIST.md), [RELEASE-NEXT.md](RELEASE-NEXT.md), [MOBILE-RELEASE.md](MOBILE-RELEASE.md), [ANDROID-RELEASE.md](ANDROID-RELEASE.md), [STEAM-PLATFORM-AUTH-READINESS.md](STEAM-PLATFORM-AUTH-READINESS.md)
- Governance and status: [STUDIO-GOVERNANCE.md](STUDIO-GOVERNANCE.md), [HANDOVER.md](HANDOVER.md), [HOSTING.md](HOSTING.md), [README.md](README.md), plus `../ROADMAP.md`, `../AGENTS.md`, `../CONTRIBUTING.md`
- Code, the ground truth for what is built: `engine.mjs`, `progression.mjs`, `collection.mjs`, `inheritance.mjs`, `wx01-pack.mjs`, `battle-*.mjs`, `pack-*.mjs`, `sanctuary-*.mjs`, `map-*.mjs`, `motion-springs.mjs`, `experience.mjs`, `cultural-materials.mjs`, `i18n.mjs`, `navigation-ui.mjs`, `nav-stack.mjs`, `viewport.mjs`, `app.mjs`, `account-ui.mjs`, `mythseal-artifact.css`, `market-*.mjs`, `server/*.mjs`, `stage/*`, `stage.html`, `tools/`, `assets/derivatives.json`, `hosting/*.json`, `wrangler.jsonc`, `ios/App`, `android/app`, `tests/`.

**Not on main:**
- origin/main `81ff047` (PR #93), docs only: 6 files, including the auth design's status line.
- PR #82 (`feat/stage-sanctuary-unification`) and PR #61 (`android/latest-design-sync`), each 2 commits ahead, read with `git diff origin/main...<branch>`. PR #82 was closed unmerged on 2026-12-10; PR #105 ported its WebGL teardown and strict-CSP checks.
- The other pod worktrees hold no unmerged commits, with two exceptions: the parked local-only branch `feat/auth-deletion-edge-infra` (1 commit, not on origin), and 9 uncommitted files in the `n2/landscape-short-phones` worktree.

**The ops repo** (local, no remote):
- Main holds `liveops/EUROPE-LONDON-CADENCE.md`, `transparency/WX01-ODDS-PORTAL-SPEC.md`, `editorial/GAME-MANAGEMENT-ALMANAC-SPEC.md`, `i18n/GLOSSARY.md`, `docs/OPS-GOVERNANCE.md`, `trust-safety/T0-MODERATION-DSA-OSA-SPEC.md`, `compliance/STEAM-AI-DISCLOSURE-DOSSIER.md`, `analytics/ATTRIBUTION-ARCHITECTURE.md`, `campaigns/v062-launch-playbook.md`, and the `storefronts/` and `news/` v0.6.2 drafts.
- Unmerged branches: `ops/liveops-init` (gm-console, and CCR-004, a change request for a multi-provider art pipeline), `ops/community-init` (GM portal prototype), `ops/trust-init` (odds drafts) and `ops/growth-init`.

**The agents' journal:** reports since 2026-11-28, read as agents' claims. The ids cited are listed in Appendix A.

**Not read or not checked:**
- GitHub PR pages and review threads. Only the states and merge times of PRs #82 and #104–#109, and the descriptions of PRs #107–#109, were read, on 2026-12-10.
- Live mythseal.com, App Store Connect, Play Console and Steamworks. "shipped-live" rests on OW9 and the hosting records.
- Off-repo image and audio archives, and the generators' original outputs.
- The tool that made the Stage figurines and pouch.
- The ops `art-generate` code, beyond the CCR-004 text.
- `docs/VALIDATION.md`, beyond its headings.

## Appendix A. Stale documents and checked claims

A task list for the pods, not for the owner.

### A.1 Stale documents

- **`docs/README.md` (the index):**
  - O1, T1 and NAVIGATION's T1 section are listed as branch-only (`:134-139`), though PRs #18 and #21 are live.
  - The I18N-PLAN row says "nothing implemented" (`:195`).
  - IMMERSION, MAP-PIECE and BATTLE-LAYOUT are listed as "main only", and WX-01 and the campaign as "not deployed".
  - The ART-ONBOARDING row says nothing was generated.
  - About 15 docs have no row: STAGE-ENGINE, STAGE-V1-PLAN, STUDIO-GOVERNANCE, L10N-SHELL-CONTRACT, ART-CULTURAL-MATERIALS-CONTRACT, CARD-PROGRESSION-AND-TRADING-STATE, CROSS-PLATFORM-TRADING, the MARKET-* and COLLECTIBLE-* docs, STEAM-PLATFORM-AUTH-READINESS, IOS-NATIVE-AUTH-SPIKE and BASE-SEPOLIA-PILOT-RUNBOOK.
- **Release, visibility and paths:**
  - Old release or "private" status: `ROADMAP.md:3,101` (v0.5.1, private), `:523`, `:547`, `:567-571`, `:797-801`; `AGENTS.md:19`; `README.md:5,235`; `CONTRIBUTING.md:115`.
  - "Private" also appears in `docs/NAMING.md:3`, `docs/HANDOVER.md:160,167-168,1721`, `docs/BACKEND-STACK.md:3,27`, `docs/TECHNICAL-PLAN.md:31`, `docs/TOOLKIT.md:59` and `docs/CONTENT-RELEASE-PIPELINE.md:130`. `tests/connections.test.mjs:23-29` expects a private repo.
  - Local absolute paths: `docs/ART-STORIES.md:8,19,30`, `docs/ART-HL01.md:37`, `docs/NAMING.md:5`, `docs/TOOLKIT.md:15`, `docs/HANDOVER.md:1716`, `docs/IOS-NATIVE-AUTH-SPIKE.md:71` and `tools/assets/brand.mjs:27`.
  - Personal names appear in public docs: `AGENTS.md:1`, `docs/STUDIO-GOVERNANCE.md:5` and later lines, `docs/L10N-SHELL-CONTRACT.md:5`.
- **HANDOVER and HOSTING at `250d17d`:** "Current state · 2026-12-07" (paused, "any byte fails"). origin/main `81ff047` fixes this but keeps the v0.5.1 intro (`docs/HANDOVER.md:16-17`).
- **Status lines:** "not merged" in `docs/GENTLE-GUARDIAN-O1.md:3-5`, `docs/TUTORIAL-T1.md:3-6` and `docs/DESIGN.md:94`; "proposal, not deployed" in `docs/LOCAL-COMMANDS.md:1-20`; "uncommitted" in `docs/NAVIGATION.md:618-731`.
- **Localization:** `docs/I18N-PLAN.md:3` ("nothing extracted") and `:236`; `docs/L10N-SHELL-CONTRACT.md:1,5,34` (v0.6.2, 69 keys); pointers to the merged `art/own-reference-policy` branch at `docs/BENCHMARKS-HABBY-SUPERCELL.md:189,215`.
- **Design docs behind the code:**
  - `docs/DESIGN.md` lacks the Stage ruleset, server XP, the Passport fields and the 9-material inheritance cap.
  - `docs/PROGRESSION.md` (save v3, no activity XP) and `docs/BACKPACK.md` (collection v1) describe old formats.
  - `docs/STORIES-AND-MODES.md:8-13` calls the campaign "planned".
  - `docs/BATTLE-LAYOUT-PLAN.md` omits Path A+.
  - `docs/IMMERSION.md:30-48,139` predates Path A+ and T-02.
  - `docs/MAP-PIECE-PROTOTYPE.md` omits `map-stage.mjs`.
  - `docs/EXPANSION-WX01.md:157-159` says key art is missing; it now exists.
  - `docs/TECHNICAL-PLAN.md:35` disagrees with STAGE-V1-PLAN.
- **Art docs:** `docs/ART-ONBOARDING.md:3-8,92-96`; `docs/ART.md:115-125` (the hub omits the materials and Stage records); `docs/CONTENT-RELEASE-PIPELINE.md:3,22,24,34,75-77,177` (`color-mix` is not used in `card-frames.css`); `docs/ART-CULTURAL-MATERIALS-CONTRACT.md:1,58`.
- **Stage docs:**
  - `docs/STAGE-V1-PLAN.md`: 782 tests, the payload table, key names, a cloud-backup claim, the "promote from preview" step that is already done, and the unquoted owner direction.
  - `docs/STAGE-ENGINE.md`: "hand-painted" and "authoritative local battles"; omits the free packs, practice pay and comfort gaps.
- **Governance and checklist:** `docs/STUDIO-GOVERNANCE.md:5,74,75,83-88,128`; `docs/V070-STORE-COMPLIANCE-CHECKLIST.md:5,12,20,23,35,43`, which also lacks T4, odds and age-rating items.
- **Trading:**
  - `docs/PHASE-T-HOSTING-AND-GATES.md:14` disagrees with `:22-24`; also `:39`.
  - `docs/CARD-PROGRESSION-AND-TRADING-STATE.md`: "Authoritative Ring-2", migration paths, PvP.
  - `docs/CROSS-PLATFORM-TRADING.md`, `docs/MARKET-SHELL-INTEGRATION.md`, `docs/MARKET-BETA-RUNBOOK.md` (role `game_api` vs `game_api_worker`) and `docs/MARKET-ECONOMY-REPORT.md`.
  - `docs/TRADING-ROUTE-2026-10.md` §0.
  - Collectible and blockchain docs whose status lines do not say retired.
- **Mobile:** `docs/MOBILE-RELEASE.md:1-8,278`; `docs/MOBILE-FIELD-NOTES.md` (nothing after 2026-10-20); `docs/ANDROID-RELEASE.md` (0.6.0); `docs/RELEASE-NEXT.md` §12 items never carried forward.
- **Ops repo:** the v0.6.2 news, listings, Koubou spec and playbook; `i18n/GLOSSARY.md` (points to non-existent `strings/*.mjs`, and its terms drift); the `rulesVersion` in `transparency/WX01-ODDS-PORTAL-SPEC.md`; the overstated `compliance/STEAM-AI-DISCLOSURE-DOSSIER.md`; `analytics/ATTRIBUTION-ARCHITECTURE.md`.

### A.2 Checked and dismissed

- "PR #82 is level with main": it is 2 ahead of origin/main and 92 behind.
- "PR #61 is 62 commits behind": it is 152 behind `250d17d` and 154 behind origin/main.
- "capacitor.config.json conflicts in PR #61": it merges cleanly.
- "An Option A/B label swap in LG9": not found.
- "PHASE-T claims T4 is done": it says "except T4".
- "The checklist ticks Lv1 PvP": that line is an unticked invariant.
- "report_e94f6057 calls the audio sprite Founder-approved": it says the sprite is waiting for the owner to listen to it.
- "The 2026-12 images have no ART-* entries": they have incomplete entries.
- "Guideline 2.1 is journal-only": it is also at PLATFORM-AUTH-DESIGN:78.
- "LG1 verified only on Postgres 16": per the journal, Postgres 17 CI passed after #86. It is still unverified on staging.
- "The 2026-12-04 words are the owner's only later words": the owner also authorised the account fixes on 2026-12-07, but approved no design.

### A.3 Ids cited

- **Journal reports:** report_63d98ea6, report_12d79186, report_5254c3cd, report_7da889d2, report_0cedc1d1, report_6a6c070d, report_1deda1fd, report_18e0c97b, report_2ede1f8c, report_f16c8849, report_cbdec18e, report_8af2c10e, report_53038051, report_400ca341, report_eacfb8e4, report_a0f0e4c2, report_a92807f0, report_3128a845, report_36e57fa3, report_2e07263b, report_86f94c8b, report_e94f6057, report_fb6390b6, report_e9820a5e, report_5615250e, report_3c69bb86, report_0204f9b0.
- **Merged PRs:** #5, #11, #12, #14, #15, #18, #21, #26, #31, #33, #39, #40–#50, #52–#55, #57–#60, #63, #64, #66–#78, #84–#88, #92.

## Appendix B. Conflict evidence

The detail behind each row of §11, in id order. "Says" is the rule or doc. "Does" is what the code or the record shows. The evidence is as of `250d17d`, and its file and line citations point there; for what build wave 1 changed on main (2026-12-10), see the Fix column in §11.

- **C1.**
  - *Says:* OW1 covers accounts and the Trading Post only, and I8 bars dormant code from store binaries (PLATFORM-AUTH-DESIGN:103). The store checklist's "Founder Mandate (2026-12-03)" puts the Stage ("Path B") in v0.7.0, with screenshots (V070 checklist:5,33,43). Two pods relay an owner choice without quoting the owner (report_12d79186, report_7da889d2). STAGE-V1-PLAN:56 cites an unquoted "owner direction, 2026-12-04".
  - Against that: the owner's quoted words of 2026-12-03 cover accounts and trading only (report_63d98ea6). "Yes I approved those" (2026-12-04) approved a deploy that already carried the Stage, not the Stage's scope.
  - *Does:* every target bundles `stage.html` (`tests/stage-promotion.test.mjs:109-117`). STAGE-V1-PLAN:55 says v0.7.x, while ROADMAP.md:797-801 lists the work under v0.7.0. PR #82 labels Phase 1.5 "v0.7.0 · Landed"; it is 2 commits ahead of origin/main and 92 behind.
- **C2.**
  - *Says:* AGENTS.md:10; TECHNICAL-PLAN.md:35; CONTENT-RELEASE-PIPELINE.md:75-77.
  - *Does:* PixiJS is live since PR #74. STAGE-V1-PLAN's payload table is stale. Measured: stage JS/CSS ~375 KiB gz including PixiJS (~250 KiB of it), the Stage-only closure 454 KiB, first-screen images 967.8 KiB. That puts the plan's v1.0 projection near the 1.5 MiB cap.
- **C3.**
  - *Says:* `profile-store.mjs:1`; LOCAL-COMMANDS.md:175,683 (OW8); I10.
  - *Does:* the Stage saves from its in-memory copy on load and after every match, with no lock or fence (`stage/arena-stage.mjs:376-400`), and restores with `busy:false` (`:479-491`). It can overwrite a newer Sanctuary save, command ledger included. Its changes go up with the player's next manual cloud backup. PR #82's lenient writer lock still saves once before locking.
- **C4.**
  - *Says:* WX01-DROP-RATES.md:121-140,297-321; IMMERSION.md:190,222-226.
  - *Does:* packs are free, with pity counted per page load. The 試演萬象神包 button and the G key force roll 0.9997, the rarest outcome. Cards are minted as `pack:wx01` when flipped (`stage/pack-scene.mjs:458-462,759-775,915,1009`). Practice pays coins and XP (`stage/arena-stage.mjs:437-453,710-727,2533`). The routing step at STAGE-V1-PLAN:53 is unticked. PR #82's `recordCanonicalClear` writes wins on 9 shared node ids into the real campaign.
- **C5.**
  - *Says:* `battle-teaching.mjs:220-221`, `guardian-style.mjs:15-17`, `first-visit.mjs:17`.
  - *Does:* `stage/arena-stage.mjs:443` adds 1 to `stats.played` per match. PR #82 shows its doorway from the first visit and keeps a `mist-gate` win as a real clear. That also blocks the node's first-clear reward (`progression.mjs:648-652`).
- **C6.**
  - *Says:* `engine.mjs:12`; AGENTS.md:11-12; the ops store copy.
  - *Does:* the pill ramp runs in the Stage harness (`stage/arena-stage.mjs:168-187,2536-2558`). The only evidence for it is one agent simulation (report_eacfb8e4) and relayed owner liking.
- **C7.**
  - *Says:* IMMERSION.md:240-249; N1; EXPANSION-WX01.md:66-70.
  - *Does:*
    - audio is on by default (`stage/audio.mjs:18`, `stage.html:42`);
    - the battle shakes 10–26 px with a 68 ms hitstop, and the pack 24 px with 75 ms (`stage/arena-stage.mjs:259-264,3138-3141`);
    - sheen and holo animate when idle (`stage/card-entity.mjs:934-958`);
    - zoom is locked (`stage.html:5`), and reduced motion is deferred to v0.9;
    - in the Sanctuary, `flash()` ignores the motion setting (`sanctuary-stage.mjs:549`).

    `stage/stage.css:36,44` already sets `touch-action:none`, so dropping the zoom lock keeps canvas gestures working.
- **C8.**
  - *Says:* OW7; AGENTS.md:13; ART-ONBOARDING.md:59-96; ART.md:7.
  - *Does:* the 11 PNGs from 2026-12-01/02 (ART-ONBOARDING.md:169-199; ART-STUDIES.md) have no prompt text (the studies keep only a hash), no C2PA, no committed original and no owner selection. Eight are live. The only approval cited for the new direction (report_3c69bb86) relays approval to open PR #39, not to adopt a direction. The 24 `stage/art` files (`hosting/public-assets.json:149-172`) have no record. STAGE-ENGINE.md:24-28 calls the figurines "hand-painted" and names a tool only for the 4 normal maps. The ops Steam dossier claims references, raw masters and audited prompts.
- **C9.**
  - *Says:* STUDIO-GOVERNANCE.md and the ops `docs/OPS-GOVERNANCE.md`. The 2026-12-02 delegation is relayed as "told" (report_cbdec18e) and quoted word for word only in another project's journal. The 2026-12-03 latitude is in report_8af2c10e.
  - *Does:* PLATFORM-AUTH-DESIGN §1.2 treats the charter as coordination. OD11 and OD13b (the owner, 2026-12-03) keep credentials and deploys with the owner.
- **C10.**
  - *Says:* BENCHMARKS-HABBY-SUPERCELL.md:232-234 (O1, six open questions); TUTORIAL-T1 §8; RELEASE-NEXT §12 items 2 and 17; ART-ONBOARDING.md:72-75.
  - *Does:* PRs #18, #21, #26, #31, #39, #44 and #48 merged on 2026-12-01/02 and are live. Only four T1 answers (2026-10-21) are recorded.
- **C11.**
  - *Says:* ART-STUDIES.md:3.
  - *Does:* `stage/art/card-depth/{qingxiao-aa,nezha-ink,duying-tr}.webp` are public and referenced at `stage/card-entity.mjs:42-44`. The preview allowlist bans `stage/*`, so the files must move or go.
- **C12.**
  - *Says:* `cultural-materials.mjs:260-268`; `i18n.mjs:102`; the docs name `shanhai.cosmetics.v1`.
  - *Does:* the resolver reads `profile.activities`. The code key is `mythseal_cosmetics_v1`. The Stage keeps `mythseal-stage-*` keys and the 模擬收藏解鎖 buttons. Server material ids differ (`market-core.mjs:25-34`).
- **C13.**
  - *Does:* `app.mjs:1014-1029` and `sanctuary-stage.mjs:413-531` both write the loadout, and `i18n.mjs:101` lacks a 简 string.
- **C14.**
  - `progression.mjs:686-693`; `stage/arena-stage.mjs:437-453`; `server/authoritative-ledger.mjs:26-31`; `market-core.mjs:204-224`.
- **C15.**
  - *Says:* CROSS-PLATFORM-TRADING.md:57; `tools/simulate-market-economy.mjs:116-198`.
  - *Does:* `server/ledger-postgres.mjs:185-260` grants the starter deck and has no faucet; the only other grant path is an SQL function the owner runs. See also PHASE-T-HOSTING-AND-GATES.md:3.
- **C16.**
  - *Says:* V070 checklist:12,23; PHASE-T:39; CARD-PROGRESSION-AND-TRADING-STATE.md:58.
  - *Does:* `settleMatch` writes XP and coins only. The passport route reads the chapter count from a query parameter (`server/ledger-api.mjs:814-818`).
- **C17.**
  - *Says:* PLATFORM-AUTH-DESIGN:92,585,732.
  - *Does:* `server/ledger-api.mjs:486-530`; `server/market-beta-gateway.mjs:738`; `market-tab-adapter.mjs:85-86`. BASE-SEPOLIA-PILOT-RUNBOOK.md:50 names a flag that nothing implements.
- **C18.**
  - *Says:* PLATFORM-AUTH-DESIGN:49,641-647.
  - *Does:* HOSTING.md:162 on origin/main shows staging billed since the 2026-12-09 move to Pro ($25 + $5 + ~$10). PHASE-T-HOSTING-AND-GATES.md:14 disagrees with :22-24, and ROADMAP.md:800 lists LG9 as open.
- **C19.**
  - *Does:* MARKET-BETA-RUNBOOK plans Ring 2. CROSS-PLATFORM-TRADING and MARKET-SHELL-INTEGRATION omit the gates. `market-tab-adapter.mjs:84` turns T0 on for every platform.
- **C20.**
  - *Says:* V070 checklist:41,43; `ios/App/App/Info.plist:17-20,62-65`.
  - *Does:* the ops v0.6.2 drafts target 1320×2868, iPad 13", Android, Steam Deck and four languages. App Store Connect's primary language is English (U.K.) per report_86f94c8b. Apple's required iPhone screenshot size was not checked here.
- **C21.**
  - *Says:* I18N-PLAN.md:249-252,305-306; the ops `i18n/GLOSSARY.md`.
  - *Does:* `i18n.mjs` uses Home, 藏卡/Cards, "Bearer · Lv" alongside "Sealbearer", and Dust. L10N-SHELL-CONTRACT ignores the device language. PR #61 adds Android app names only.
- **C22.**
  - *Says:* RELEASE-NEXT.md:1458-1460; `tools/payload-budget.mjs:13`; `tests/asset-pipeline.test.mjs:61-84` (alert-only since `d922daf`).
  - *Does:* first-visit headroom is 122,888 B. The returning profile is 482,130 B (470.8 KiB) over. PR #82 would leave 122,446 B, though it claims +0 B. `adventure.css:27` pulls `world-map.webp` into the closure.
  - Stale thresholds: the cultural-materials contract (150,000 B), the checklist (123.3 KiB), and HANDOVER at `250d17d` ("any byte fails"). origin/main's "122.9 KiB" should read kB. Per the journal, CI's zlib may already trigger the alert.
- **C23.**
  - *Says:* CONTENT-RELEASE-PIPELINE.md:54-69.
  - *Does:* `stage/card-entity.mjs:142-176,934-963`; the Sanctuary shader runs every frame (`sanctuary-webgl.mjs`).
- **C24.**
  - *Does:* `color-mix()` appears in 7 stylesheets with no `@supports` (the effect on iOS 16.0–16.1 is inferred, not tested). `nav-stack.mjs:311` has no native caller. `@capacitor/haptics` is not installed. PR #82's smoke test is Chromium-only. The fault at RELEASE-NEXT.md:1734-1780 was not re-measured.
- **C25.**
  - PR #61 is 152 commits behind `250d17d` and 154 behind origin/main. A trial merge conflicts only in `MainActivity.java`, where main registers `MythsealSessionPlugin` (PR #76). It packages the web build from `34993ed`.
- **C26.**
  - `stage/map-scene.mjs:40-46,310-1041` has 29 encounters; only 9 ids match the 66 Sanctuary nodes. `story-journey.mjs` holds the oaths (`shanhai.oath.v1`).
- **C27.**
  - *Says:* PLATFORM-AUTH-DESIGN:724.
  - *Does:* `stage/` has no account client, and PR #82 ticks the lock without calling it.
- **C28.**
  - *Says:* DESIGN.md:15-17.
  - *Does:* `submitTurn` picks the AI move after the player commits (`server/ledger-postgres.mjs:488-528`).
- **C29.**
  - The ops `campaigns/v062-launch-playbook.md:50-55`, `analytics/ATTRIBUTION-ARCHITECTURE.md` and the growth seat; STUDIO-GOVERNANCE.md:74; `privacy.html:53`.
- **C30.**
  - ART-ONBOARDING.md:77-96 (the 2026-10-20 T2 plan names ArtCraft). IMMERSION allows new sounds with provenance. The ops CCR-004 is on `ops/liveops-init`.
- **C31.**
  - ROADMAP.md:3; AGENTS.md:19; the Stage's "v0.7" labels.
- **C32.**
  - *Says:* CROSS-PLATFORM-TRADING.md:78; `market-core.mjs:466-473`.
  - *Does:* `server/market-postgres.mjs` has no maturity check, and only server code and tests call the match route.