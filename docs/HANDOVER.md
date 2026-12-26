# Mythseal agent handover

Start here when joining development. **For the live account and hosting state, read
[Current state · 2026-12-09](#current-state--2026-12-09) first**; the dated
checkpoints after it are history. Updated **2026-09-29**, with the Q0, Q4
and Q1 checkpoints and the LZ-01 special-art addenda (under
[LZ-01 local design preview](#lz-01-local-design-preview--2026-09-23)) added on
**2026-10-11**, the N1 mobile-shell checkpoint (2026-10-11), the D1 Back
model, D2 save-durability and D3 first-battle teaching checkpoints
(**2026-10-12**), and the
[v0.6.0 integration checkpoint](#v060-integration-checkpoint--2026-10-13-local-only)
(**2026-10-13**), and the
[T1 first-visit teaching checkpoint](#t1-first-visit-teaching-checkpoint--2026-10-21-local-only)
(**2026-10-21**, branch only). Q0 and Q4 merged into `main` in PRs #5 and #9, Q1 by PR #10,
D1 by PR #11, N1 by PR #12, D2 by PR #14 and D3 by PR #15 (`main` `0281798`).
At that 2026-10-21 checkpoint none of them was deployed and the last recorded
public release was v0.5.1; production has since moved to **v0.6.1** (exact
deployed revision in [HOSTING.md](HOSTING.md); see
[Current state · 2026-12-09](#current-state--2026-12-09) immediately below). Read
[AGENTS.md](../AGENTS.md), then this file and [ROADMAP.md](../ROADMAP.md). Provider
state and permissions can change; dated evidence below is not a permanent health check.

## Current state · 2026-12-09

Updated on 2026-12-09 after the owner ran the production restore runbook
(`main` `250d17d`), on 2026-12-10 for build wave 1 (PRs #99–#102, `main`
`8bff1bf`, not deployed), and on 2026-12-11 for the commit production serves
and the owner's decisions of that day; the heading keeps its first date so
links to it still work. It supersedes older lines in this file that call
v0.5.1 live, the repository private, or `mythseal-dev` the only Supabase
project.

**What is live**
- **Production:** `main` `8c42064` (PR #98; clientVersion `0.6.1`), deployed by
  the owner. **Decided by the owner, 2026-12-11** ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#decided-by-the-owner-2026-12-11),
  Decision 35): to "Production serves 8c42064 (PR #98), not 250d17d; did you
  deploy it?" the owner answered "Yes, I deployed it". The Worker version id
  and time will be recorded in [HOSTING.md](HOSTING.md) after the owner's next
  deploy sitting; until then HOSTING.md still names `250d17d`. `8c42064` is
  `250d17d`'s game plus docs and the SEO pages of PRs #95 and #98, with the
  same `wrangler.jsonc`: `JOURNEY_V3_ENABLED` on and every other account flag
  off, as the owner set them on 2026-12-09 (the live values were not re-read).
  `250d17d`'s receipts: [HOSTING.md](HOSTING.md#deployment-records--2026-12-09).
- **L1 is fixed:** production holds migrations v1, v2 and v3 only
  (`20260921210000` to `20260923000000`), reports `journeyVersions: [1,3]`, and
  the game uploads v3 while keeping the v1 copy restorable.
- **Supabase:** the Mythseal organization is on **Pro** (Spend Cap on) since
  2026-12-09. `mythseal-dev` was resumed that day after the 2026-12-04 pause, and
  upgraded to Postgres 17.12.0.002, the same as staging. Daily backups are
  listed, and the owner holds an encrypted, read-back dump outside git.
  Production has one account and one cloud save, both the owner's.
- **Credentials:** on 2026-12-07 and 12-09 the owner logged out of the Supabase
  CLI and Wrangler, revoked every Supabase access token, unlinked the original
  checkout, reset the database password and replaced the Resend SMTP key. The
  old Resend keys are revoked, and the copies agents could read are deleted.
  Agents hold no production credential (OD13b (a)).
- **Staging** `mythseal-staging` (ref `rhmteqszqzufendlqxtu`) exists, on
  **Free** in its own organization since 2026-12-09 (the owner moved it; OD3b,
  Decision 7; it pauses after about 7 quiet days), with the first 7 account
  migrations. Its Auth still has a localhost site URL, no SMTP, 8-digit codes
  and the allowlist hook off; the staging Worker and mailers are not deployed.

**What changed in the repo (PRs #84–#88, merged 2026-12-07; deployed 2026-12-09)**

A Supabase configuration check on 2026-12-04 found 54 findings (52 upheld, 1
plausible, 1 refuted) and an account code review the same day found 27. Five
branches fix the agent-side ones: `fix/account-server-sql` (Worker and six
`20261213*` migrations, rollback files, probe, `config.toml`),
`fix/account-client` (web client and privacy page), `fix/ledger-trading-gates`
(Trading Post ledger, still quarantined), `fix/ops-tools-supabase` (the
`npm run supabase` wrapper, deploy preflight and probe, `verify:hosting --health`,
staging smoke, `mythseal-watch`) and this documentation branch. Open PR #82
(Stage unification) is retired by Decisions 1 (a) and 2 (a); closing it is
the owner's call.
- Contract changes (routes, fields, error codes, RPCs, migrations, switches,
  `MythsealOps`, the client rules): [ACCOUNTS.md](ACCOUNTS.md#account-changes-in-the-2026-12-07-fix-set).
- Ops tools, settings record, credentials, purge, watcher:
  [HOSTING.md](HOSTING.md); migrations and their state:
  [supabase/README.md](../supabase/README.md); Trading Post:
  [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md).
- `wrangler.jsonc` now states the account flags as `"false"`; the production
  mailer sends from `auth.mythseal.com`.

**What changed on main in build wave 1 (PRs #99–#102, merged 2026-12-10; not deployed)**

Main is `8bff1bf`; production serves `8c42064`, which predates the wave. The
wave built the owner's 2026-12-09 decisions recorded in
[GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner):
- **PR #99, store builds (Decisions 1 (a), 27 (b)):** the `native` (also packed
  for Steam), `ios` and `android` builds leave out `stage.html` and `stage/*`
  and set `i18n.mjs`'s `LOCALE_SCOPE` to `'store'` (zh-Hant only, no language
  picker). The release guards and the desktop shell refuse the Stage. The web
  build keeps the Stage and labels English and 简体中文 as previews.
- **PR #100, cosmetics and budget (Decisions 31 (a), 14 (b)):** LZ-01 and HL-01
  playmats and sleeves are hidden (`SHIPPED_COSMETIC_SETS` in
  `cultural-materials.mjs`); Fire Mountain rewards unlock from v5 saves (C12);
  the first-screen budget gates first visits only and alerts otherwise.
- **PR #101, the Stage (Decisions 2 (a), 19 (a), 30 (b)):** `/stage.html` is a
  web-only sandbox. It reads the journey once and writes only
  `mythseal-stage-sandbox-v1` (`stage/sandbox.mjs`); classic rules are the
  default, with 漸丹·五選四 an opt-in lab toggle; 執令者 is the player and 執卷人
  the Stage's guide. [STAGE-ENGINE.md](STAGE-ENGINE.md) owns the detail.
- **PR #102, trading rules (Decisions 3 (b), 4 (c), 10 (a); C17):** a 24 h
  account age before trading (`TRADE_ACCOUNT_TOO_NEW`); the daily claim
  (`POST /api/v1/ledger/daily-claim`; PR #102 shipped a provisional 20 coins
  and one card a day; on 2026-12-10 the owner decided 100 coins and 3 cards of
  different characters, set by the `feat/daily-claim-100-3` branch,
  [MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18));
  trade writes and the daily claim from the EU/EEA answer 451 `REGION_HOLD`,
  and requests from an unknown country are allowed unless
  `TRADING_REGION_FAIL_CLOSED` is `"true"`; `WALLET_SEAL_ENABLED` default off;
  server match routes off unless `SERVER_MATCHES_ENABLED`. Its SQL stays
  quarantined in `supabase/ledger-migrations/`;
  [PHASE-T-HOSTING-AND-GATES.md §2a](PHASE-T-HOSTING-AND-GATES.md#2a-v070-trading-rules-owners-decisions-2026-12-09)
  records it.

**What the owner does next**
- [PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md) Parts A–C are
  done. Part D remains: admin keys and the legacy JWT secret (D1), Auth settings
  (D2), the later migrations after their staging gates, then `PUBLIC_IP` (D3),
  and deploying `mythseal-watch` (D4).
- [STAGING-RUNBOOK.md](STAGING-RUNBOOK.md): the allowlist hook, Auth
  settings, Resend domain, the new migrations, deploys and the smokes (OD3b is
  done; check that staging is not paused first).
- Build wave 1: deploy `main` `8bff1bf` (or later) when ready, by the
  authenticated-release procedure in [HOSTING.md](HOSTING.md); production
  serves `8c42064`. That deploy stays clientVersion 0.6.1 (Decision 39), and it
  stops the old Stage's writes to the real save, leaving what the old Stage
  already wrote (Decision 38). Deploys are the owner's; agents do not deploy
  (OD13b (a)).
- The daily claim's values are decided (2026-12-10: 100 coins and 3 cards).
  The rerun at those values lists concerns for the owner: base-card demand
  runs out by about day 60, coins pile up, and sybil farming yields 5× the
  coins ([MARKET-ECONOMY-REPORT.md §0.5](MARKET-ECONOMY-REPORT.md#05-concerns-for-the-owner)).
  The owner answered on 2026-12-11: open as built and watch (Decision 37), and
  a server-side 同名傳承 with a coin fee as the sink (Decision 40)
  ([§0.6](MARKET-ECONOMY-REPORT.md#06-decided-by-the-owner-2026-12-11)).
- Decide whether to close PR #82, which Decisions 1 (a) and 2 (a) retire.
- Make the short written assignment by which Mindicraft Limited owns Mythseal's
  code, art and name (Decision 41, decided 2026-12-11; App Review guideline 5.2).

**Rules for agents now**
- No `supabase login`, `wrangler login`, link or deploy (OD13b (a)). Database
  work reaches staging or loopback only, through `npm run supabase -- … --db-url`;
  production applies are the owner's (`apply-plan`).
- Never edit the seven applied migrations; name new ones by hand at or after
  `20261213000000`, later than the newest file (`tests/migration-order.test.mjs`).
- Every new route fails closed (503 with a clear code) when its migration,
  binding, flag or secret is missing; never make a route call an RPC whose
  migration production may lack unless a flag or binding production does not
  set guards it.
- First-screen budget (Decision 14 (b), PR #100): only the first-visit
  1.5 MiB gzip cap fails `npm run assets:budget -- --check` and
  `tests/asset-pipeline.test.mjs`. First-visit headroom under 120 KiB and a
  returning-player first screen over the cap only alert; when the low-headroom
  alert prints, raise it with orchard-ios (STUDIO-GOVERNANCE §4.1 #5). Current
  figures: [CONTENT-RELEASE-PIPELINE.md §3](CONTENT-RELEASE-PIPELINE.md#3-圖片與動畫預算).
- The Stage (`/stage.html`) is web-only and a sandbox (Decisions 1 (a), 2 (a)):
  keep it out of store builds, and never let it write a key other than
  `mythseal-stage-sandbox-v1` or import a save writer or the account client
  (`tests/stage-sandbox.test.mjs`).
- `WEB_CLIENT_VERSION` in `account-client.mjs` must be bumped together with
  `package.json`'s version (a test enforces it).

## Browser-review checkpoint · 2026-10-15 (round 2, local only)

Claude's Chromium/WebKit controls found four regressions in the first F1
implementation. This correction replaces whole-profile/recovery-record guards
with locked checks of the displayed entities, preserves ordinary-write dialogs
and retained deck drafts, and signals successful restores separately from
staged recovery copies. All existing smoke assertions are restored; only new
F1/F5 scenarios remain added. F2–F5 fixes are retained. The
[current audit](LOCAL-COMMANDS.md#entity-guards-after-browser-review--2026-10-15-round-2)
and [validation](VALIDATION.md#browser-compatibility-correction--2026-10-15-round-2)
supersede the first-pass F1 claims below. No browser/server was run in this
round; Claude reruns the smokes and reviews separately. Work stays uncommitted,
with no network, services, save format, engine/AI, reward, art or dependency
changes. Temporary team handoffs are outside the tree; `.team-work/` is absent.

## Review-fix checkpoint · 2026-10-15 (local only)

Uncommitted work on **`r1/astra-review-fixes`**, from **`998b614`**. The owner
relayed five findings from Codex's review and Claude's 15 independent verifiers
(three per finding); all mechanisms were confirmed, with corrected lower
severity/reachability. This pass fixes all five: bound profile confirmations
and restore invalidation (F1), compact recovery downloads (F2), B3 schema/data
backup and count-matching read-back gates (F3, docs only), preserved forward
history after a refused push (F4), and per-pick import generations (F5).

The [modal audit](LOCAL-COMMANDS.md#review-corrections-and-modal-audit--2026-10-15)
also records the stricter lock/fence requirement for guarded actions and the
remaining no-ledger/identical-profile marker-visibility limit. The
[navigation correction](NAVIGATION.md#review-corrections--2026-10-15) supersedes
the older claim that a cloud restore leaves unrelated open dialogs in place.
Existing dated checkpoints below remain unchanged.

Checks and original-source regression evidence are in
[VALIDATION](VALIDATION.md#cross-model-review-fixes--2026-10-15). A loopback
server bind on **4251** was denied by the sandbox; browser smokes have been
updated but need Claude's Chromium/WebKit run. No network, hosted database,
service, migration, deployment, save-format, engine/AI, reward or art change;
no commit, push or PR. Claude reviews and commits separately.

## The project in one minute

**萬象契 / Mythseal** is an original Eastern mythology card game inspired by
神魔令's four-round bluffing/resource mechanics. The recorded public v0.5.1 snapshot has 24 characters, travel,
daily progression, earned-coin packs, an NPC market and a backpack with exact-copy
XP/history and three decks. Current local source adds 15 西遊 characters,
29 WX-01 printings, a third pack, weekly quests, **66 story encounters** and
the standard **火焰山三連戰** activity. It is not
a recovered copy of the old game.

The browser game runs locally, against AI opponents. **旅程閣** adds email-code
login and deliberate private cloud backup/restore. A cloud backup contains
editable offline progress; it is **not an authoritative inventory, transferable
online asset or NFT entitlement**. Player trading, server-settled battles,
and native applications remain optional roadmap ideas. Mythseal is for profit by
the owner's 2026-12-26 decision ([ROADMAP](../ROADMAP.md#freely-chosen-game-direction)),
but how it will earn is not decided and nothing is on sale. Collectible issuance
stays retired, and paid acquisition stays off, until he decides; dated NFT designs
are historical research.

| Item | Handover baseline |
| --- | --- |
| Source | [cambridgetcg/mythseal](https://github.com/cambridgetcg/mythseal) (described as private at the 2026-09-29 checkpoint; GitHub currently lists it as public — see [Current state](#current-state--2026-12-09) and [AGENTS.md](../AGENTS.md)); fetched `main` was **`22092fc`**, including merged game-lobby PR #1 |
| Public game | [mythseal.com](https://mythseal.com); apex returned HTTP 200 and `/release.json` still reported v0.5.1 `ea48558` on **2026-09-24**. HTTP/`www` → HTTPS apex is recorded release evidence from 2026-09-21 |
| Last recorded public source | Tag `v0.5.1`, commit `ea485586d14032bc145a993749a49d5c343ff5f8`, deployed **2026-09-21**; later source commits do not imply deployment |
| Recorded public login | `/api/v1/account` returned HTTP 200 with `emailEnabled: true` at **2026-09-21 21:33:57 UTC** and again on **2026-09-24**; see [HOSTING.md](HOSTING.md) for the release receipt |
| Public release boundary | That v0.5.1 snapshot has 19 allowlisted game assets plus generated metadata; the current source build has 90 at `0281798` (80 before Q1 added three runtime modules, 83 after it; D1 added one, D2 four and D3 two). Server source, docs, tests and credentials stay excluded |
| Owner workspace | Machine-specific: the 2026-09-24 checkpoint used `mythseal`; another existing checkout is named `shanhai-duel`. Resolve the actual checkout/branch before editing; neither directory name establishes current source or running-service state |

GitHub currently lists `cambridgetcg/mythseal` as **public** (whether it stays
public is the owner's decision; see [AGENTS.md](../AGENTS.md)). Treat anything
committed as readable by anyone; this handover grants no new collaborator access
and contains no credentials. Resource identities and deployment receipts live in
[CONNECTIONS.md](CONNECTIONS.md) and [HOSTING.md](HOSTING.md).

## T1 first-visit teaching checkpoint · 2026-10-21 (local only)

The owner's 2026-10-20 onboarding decision (tutorial packet T1) is implemented
on the branch **`t1/first-visit-hints`**, started from `main` **`3f3d351`**
(PR #17 merged), as local commits: **`8b67a82`** (the rules-first fix),
**`7bdc92e`** (the 初見 hints, `shanhai.guide.v1` and the switch),
**`584ce53`** (the 詞彙 glossary), **`1513cfa`** (the tappable header),
**`3271b52`** (`tools/guide-smoke.mjs`, `npm run test:guide`), **`16c51f5`**
(the wallet gives way to the cards hub tabs on short landscape screens), and
these documents; then the review fixes **`f08b0bb`** (the switch's caption),
**`1399923`** (詞彙 and the `fire-mountain` hint), **`742e07c`** (the wallet
under n2's header rule), **`93ff4f6`** (more test:guide checks) and their
documents ([review fixes](TUTORIAL-T1.md#review-fixes--2026-10-21)); then
the owner's 2026-10-21 decisions, **`ac61074`** (修為 names only the
執令者's journey experience and 歷練 only a card's EXP in the UI copy),
**`eba3c2f`** (its test) and **`60194b1`** (the `world-level` line), and
their documents ([TUTORIAL-T1 §8](TUTORIAL-T1.md#8-open-questions-for-the-owner));
then, from a review of those, **`c77d5df`** (two card-EXP strings still said
經驗, and 旅程閣's copy said 歷練 for the 修為 total) and **`559c680`** (the
glossary test no longer ties each word to one 詞彙 group). The draft privacy
page's list and the Latin 「EXP」 are left to the owner (§8).
**Status:** not pushed, merged or deployed; no hosted service was called.

- **Changed:** on a first visit the rules dialog's 知其道，入其局 opens the
  霧隱渡口 preparation instead of 自由切磋, from the lobby, 旅程閣 and the store
  build's 旅程存檔 alike, so D3's coach marks are not lost by reading the rules
  first (the owner approved this change to D3's route; the rest of D3 and
  `shanhai.coach.v1` are unchanged). Eight hints for newcomers (fewer than ten
  finished battles) each replace an existing line; the rules dialog has a second
  module, 詞彙 (20 terms); the header's 金幣, 靈砂 and 執令者 Lv open it at their
  term; 聲息與節奏 has a 初見提點 switch outside battle. Spec, open questions and
  the [implementation record](TUTORIAL-T1.md#implementation-record--2026-10-21)
  (where the build departs from the spec) are in [TUTORIAL-T1](TUTORIAL-T1.md);
  routes and Back in [NAVIGATION](NAVIGATION.md#the-rules-dialogs-two-routes--t1-2026-10-21).
- **Saves:** the only new stored value is the device-local `shanhai.guide.v1`
  (`{"seen":[…]}`, plus `"off":true` while hints are off), beside
  `shanhai.coach.v1`. It is never in the profile, `PROFILE_VERSION`, a battle
  snapshot, an export, a cloud backup or the native mirror; it is written only
  when a hint has been painted and could be read, or when the switch changes,
  never in battle. A storage that throws or a corrupt record reads as empty.
- **Allowlist:** `first-visit.mjs`, `glossary.mjs` and `guide.css` (95 public
  files on the web, 92 in the store build). Restart a `tools/serve.py` started
  before this branch. No new runtime dependency.
- **`app.mjs` touch points** (the likely merge points with r1, which edits
  `modal()`, `closeModal()`, `render()` and the dispatcher): two one-line
  imports after the `battle-teaching.mjs` one (`first-visit.mjs`,
  `glossary.mjs`) and `placeGuideHints, visibleGuideHints` on the
  `scene-adapters.mjs` line; `guide`, `guidePending`, `applyGuide()` and
  `retryGuide()` after `coachMemory`; in `render()`, `applyGuide` between
  `app.innerHTML=…` and `prepareScene`, and `guideCommit()` right after
  `viewport.refresh`; in `closeModal()`, `guide.leave('dialog');retryGuide();`
  beside `modalKind=null`; in `fitOverlay()`, `applyGuide` before
  `prepareDialog` and its commit after `viewport.refresh`; one row in
  `experienceSettingsModal()`; `rulesModal({term})`; the dispatcher's
  `glossary` branch beside `rules`, and `start`/`rules-start` split; the
  `guide-hints` branch in the `change` listener. Other source:
  `navigation-ui.mjs` (header buttons, `isFirstVisit`), `scene-dialogs.mjs`
  (`rules()`), `scene-adapters.mjs` (two exports), `progression.mjs` (one
  export, `ACTIVITY_PILL_FLOOR`, used by `settleActivity`), `index.html`,
  `hosting/public-assets.json`, `package.json` (`test:guide` after
  `test:coach`; n2 and PR #17 edit the end of the list). `tools/shell-smoke.mjs`
  is untouched (n2 edits it); add `'guide-hints'` to its `INPUT_IDS` after n2
  lands.
- **Merging with n2** (uncommitted), beyond
  `package.json` and `INPUT_IDS`:
  - n2's `expansion.css` stacks `.game-header-resources` in a column when
    its short-landscape rule moves the resume strip into the header row.
    With T1's 44 px resource buttons that is an 88 px column in a 46 px
    header. `guide.css` (`742e07c`) keeps the wallet a row there, and hides
    it when both resume actions show; with it, n2's landscape smoke on T1 +
    n2 matches `main` + n2 in both engines (n2's own 568×276-with-insets
    failure only). Keep those two rules when merging.
  - n2's `tools/landscape-smoke.mjs:394` must select
    `.game-header button:visible`: 執令者 Lv is a `display:none` button below
    1,051 px.
- **Checked:** see [VALIDATION](VALIDATION.md#t1-first-visit-hints-and-glossary--2026-10-21).
- **Open:** the rest of the owner's copy review (TUTORIAL-T1 §8 and the
  implementation record's added questions; the guardian's tone, 修為/歷練,
  the portrait page counts and the `world-level` line were answered on
  2026-10-21, and the guardian/narrator split and the landscape page counts
  were not asked); whether the 初見提點 row should
  show only while a hint can still apply (§8 question 10); whether the
  wallet may give way whenever both resume actions show on short landscape
  screens, also on 市集 and also without n2 (TUTORIAL-T1 §9); a playtest
  with first-time players on a phone; physical iOS/Android, VoiceOver,
  TalkBack and text scaling (two new M5.1 rows); the release track (§8
  question 9).

### T1.1 · 2026-10-21 (local only)

Two follow-ups from the onboarding research (packets O2 and O3 on
`research/onboarding-i18n`), on the same branch after `ae96aa2`: **`6697c05`**,
**`ba3f1cb`**, **`7443926`**, **`e532631`** and their documents
([TUTORIAL-T1, T1.1](TUTORIAL-T1.md#t11--2026-10-21)). Not pushed, merged or
deployed.

- **Changed:** on a first visit, 任務手札's 前往 for 今日落子 and 七日弈緣
  opens the 霧隱渡口 preparation instead of 對弈, by the rules route's own
  path; a ninth hint, `home-next`, shows on 洞府 after the first and second
  results: 「功課在任務手札，修練在同行記。」. D3's result page is unchanged.
- **Saves and allowlist:** unchanged. No new key or file; `home-next` is a
  condition hint and is never written to `shanhai.guide.v1`.
- **`app.mjs` touch points:** `questGoRoute` on the `first-visit.mjs` import
  line; `openFirstExpedition()` after `prepareEncounter()`, now also called by
  `rules-start`; the dispatcher's `quest-go` branch. Other source:
  `first-visit.mjs` (`ANY_BATTLE_TASK_FIELD`, `questGoRoute`, `home-next`)
  and `adventure-ui.mjs` (`data-field` on 前往).
- **Checked:** see [VALIDATION](VALIDATION.md#t1-first-visit-hints-and-glossary--2026-10-21).
- **Open:** `home-next`'s copy (a primary and an alternative are in
  TUTORIAL-T1), and whether 七日弈緣 should follow 今日落子.

## Narrow landscape scene fix · 2026-10-15 (pending review)

`n2/landscape-short-phones`, based on `998b614`, contains an **uncommitted local
fix**, pending Claude's review, for RELEASE-NEXT §12 item 17. Nothing was
committed, pushed or deployed. The earlier dated records below stay as written.

The scene/expansion compact tier now applies to landscape frames up to 500px
high, including widths below 701px. A narrow tier reduces decorative space and
column widths, keeps the market's seven tabs on one row and pages merchant
stock one column at a time. All controls retain 44px targets. Long chapter
prose can scroll in its own cell while the travel action stays separate. No
engine, AI, save format, artwork, new public file, runtime dependency, Back handler
or safe-area definition changed. Details and the acceptance matrix are in
[NAVIGATION](NAVIGATION.md#short-landscape-below-701px--2026-10-15-pending-review).

`npm run test:landscape` adds mobile Chromium (system Chrome) and WebKit
acceptance at all five reported sizes, with zero insets and 0/47/21/47px insets.
It covers WX-01 purchase visibility, every module/tab/list page in world,
arena and market, campaign notes, pack variants and module retention through
the dock. `LANDSCAPE_CSS_REF=998b614` provides a read-only baseline CSS negative
control; it should fail on the hidden WX-01 buy button, but this remains to run.

**Checked locally:** 603/603 Node tests. **Blocked in this sandbox:** the
loopback server could not bind and both browser engines aborted at launch, so
there are no rendered measurements or screenshots from this change. Claude
must run the new smoke, its baseline negative control, and `test:viewport`,
`test:shell`, `test:battle-table`, `test:back` and `test:expansion` in both engines
on a loopback server (this task uses only ports 4211–4219). Include 701×390 and
932×430 alongside 844×390, portrait regressions, Q0 no-scroll and N1 safe areas.
Physical devices remain untested. No service, migration or allowlist change.

## Landscape review follow-up · 2026-10-15 (round 3, pending review)

The preceding note describes the first sandbox attempt. **Claude verified
round 2 in Chromium and WebKit**, including the baseline failure and wider
regressions, and the previously owed smokes. The authoritative check record is
[VALIDATION](VALIDATION.md#landscape-scenes--2026-10-15-rounds-2-and-3).

Round 3 remains uncommitted on `n2/landscape-short-phones`, from `998b614`.
It handles resume-strip height, regular-pack text, chapter travel/footnote
overlap, activity captions, quests, reward tickets and narrow lobby/tab
fallbacks. The height-based compact tier also addresses the old 701px width
cliff. Smoke coverage includes the three resume states, scene-level actions,
modal paths and a 568×276 toolbar case; static guards and shell assertions
cover the former gaps. See [NAVIGATION](NAVIGATION.md#landscape-review-follow-up--2026-10-15-round-3-pending-review)
for finding numbers, coverage boundaries and the deferred **L11 odds-dialog
pager overlap at 568×320 / 667×331 with insets**.

Two existing **public stylesheets changed** (`scene-navigation.css` and
`expansion.css`); no public-file allowlist entry, service or migration changed.
Codex's round-3 loopback server still could not bind, so Claude must rerun the
expanded browser matrix and review the new CSS. Prior round-2 browser passes
do not validate these later edits. No commit, push, deployment or hosted check.

## Landscape browser follow-up · 2026-10-15 (round 4, pending review)

Claude's round-3 browser runs passed the nine regression smokes in both
engines, plus Node/build/content checks, but **`test:landscape` failed**. The
soft-assert full run stopped on the loaner stage at 568×276 without insets;
subsequent inset cases did not run. The separate 701×390 and 932×430 results
also exposed pre-existing close-button, regular-pack and reward-ticket faults.
Counts and evidence boundaries are in
[VALIDATION](VALIDATION.md#landscape-scenes--2026-10-15-round-4).

Round 4 changes only the existing public `expansion.css` at runtime: bounded
side-pager list height, close-button clearance for nested tabs, wider regular
pack odds columns, and a side-by-side reward ticket/footer. Smoke assertions
are unchanged. The 606 Node tests, 14 focused guards, smoke syntax, build and
content audit pass locally; browser verification of this edit remains owed.
The prior sandbox server/browser failures were not worked around or retried.
No commit, network call, new public file, dependency, service or migration.
The L11 odds-dialog pager limit remains as recorded above.

## v0.6.0 integration checkpoint · 2026-10-13 (local only)

Documentation integration on the branch **`docs/v060-integration`**, from
`origin/main` **`0281798`**. It changes documents only; nothing is pushed,
merged or deployed by it, and no hosted service was called except one
unauthenticated `GET https://mythseal.com/release.json`, which on 2026-10-13
still reported v0.5.1 (`ea48558`). Wrangler also ran its own update check
during `npm run preview -- --dry-run`, outside the project's services.

- **`main` at `0281798`** holds Q1 (PR #10, merge `7712a7b`) and the four
  packets the owner approved for the v0.6.0 scope on 2026-10-11, each landed
  as a two-parent merge commit: D1 Back model (PR #11, `335d2b7`), N1 mobile
  shell (PR #12, `e785b27`), D2 save durability (PR #14, `a7bda4b`) and D3
  first-battle teaching (PR #15, `0281798`). `git merge-base --is-ancestor
  7a7d03e 0281798` exits 0, so Q1's fence is in the candidate.
- **Build:** `npm run build` at `0281798` gives **90 public files**,
  74,496,049 B, manifest `e05db797…8746`. Across the five merges the count goes
  83 → 84 → 84 → 88 → 90; the 23 PNGs are unchanged.
- **Hosted CI is blocked.** GitHub Actions did not start PR #15's CI job: "The
  job was not started because an Actions budget is preventing further use."
  (run 38350385399). The orchestrating session then ran every step of
  `.github/workflows/ci.yml` locally at `11d86d9`, whose tree equals
  `0281798`'s, and all passed (`npm test` 603/603; the SQL harness on a
  throwaway loopback PostgreSQL 16.14 where CI uses 17; Node 26.0.0 where CI
  uses 22; no `npm ci`). Restoring the budget is a billing decision for the
  owner; so is accepting a local CI record instead
  ([RELEASE-NEXT](RELEASE-NEXT.md) G7, §12 item 14).
- **Browser checks on this tree, all exit 0:** the orchestrating session ran
  `test:coach`, `test:back`, `test:saves`, `test:shell`, `test:commands`,
  `test:battle-table` and `test:viewport` in Chromium and WebKit and the 14
  Chromium `test:browser` suites at `11d86d9`; this pass ran `test:expansion`,
  `test:map-piece`, `test:wx01`, `test:inheritance`,
  `test:collection-display`, `test:liaozhai` and `test:honglou` in both engines
  at `0281798`. N1 fixed both WebKit failures RELEASE-NEXT A6 named, so its
  §12 item 13 is resolved. Details:
  [VALIDATION](VALIDATION.md#v060-integration--2026-10-13).
- **PR #13** (`mobile/cloud-pipeline`, Capacitor and fastlane, another
  contributor's) is open and not merged. As the orchestrating session reports
  (not re-checked here), it conflicts with `main` (add/add in `platform.mjs`, a
  union in `hosting/public-assets.json`), and in a native build it hides
  旅程閣, which would hide D2's export and import there. Native apps are out of
  the v0.6.0 scope; this pass did not read or touch the branch.
- **Release plan:** [RELEASE-NEXT](RELEASE-NEXT.md) was revised on
  2026-10-13: the candidate is `main` at or after `0281798` plus the release
  PR; the four packets' suites are gate G10 and their owner exits G11; §6 covers D2's
  file import, the device-local keys `shanhai.saves.v1` and `shanhai.coach.v1`
  and a rollback to v0.5.1; A5 and owner decision 9 say what D2 covers (a
  v0.5.1 export file) and what it does not (progress stranded in the v3 key).
  This completes the D2 checkpoint's note that the plan still said no build
  imports a save file.
- **Still open:** the owner decisions in RELEASE-NEXT §12, among them the Q1
  contract (item 12), A5 or a written acceptance (item 9), the Actions budget
  (item 14), D1's root Back without a confirm (item 15), D3's exit (item 16),
  the landscape fault below 701 px (item 17) and the vertical-fit fault on
  portrait phones (item 18); D3's human playtest with at
  least three first-time players and the review of its coach copy; physical
  iPhone and Android checks for D1, N1, D2 and D3: N1's in the
  [M5.1 checklist](MOBILE-RELEASE.md#m51-phone-checklist), which holds only
  N1's rows, and the others in each packet's own open list
  ([D1](#d1-back-model-checkpoint--2026-10-12-local-only): gesture and
  predictive back, the iOS edge swipe, bfcache on phones;
  [D2](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12):
  Safari's eviction, iOS home-screen storage, real `persist()` answers, the
  iOS download sheet; [D3](#d3-first-battle-teaching-checkpoint--2026-10-12-local-only):
  real Safari, VoiceOver and TalkBack), gathered in RELEASE-NEXT §12 item 1;
  Linux WebKit in a CI browser job; and all of RELEASE-NEXT's Phases B and C
  (hosted migrations, deploy, hosted checks).
- **Landscape phones below 701 px wide** (RELEASE-NEXT §12 item 17): the
  fault N1 recorded and left open
  ([N1 round 3](#n1-review-round-3--2026-10-12);
  [NAVIGATION · Mobile shell](NAVIGATION.md#mobile-shell), Limits) ships to
  players for the first time in v0.6.0, because live v0.5.1
  has none of the scene or WX-01 modules it is in. With 西行秘匣 selected,
  開啟秘匣 is hidden, so a WX-01 pack cannot be bought there; 西行印 and 來日,
  once opened, cover their own tab row until a reload; several buy and travel
  buttons sit under the dock. The owner decides whether it ships documented
  or is fixed first.
- **Vertical fit on portrait phones** (RELEASE-NEXT §12 item 18, added in the
  same day's review round 2): N1's other recorded limit
  ([NAVIGATION · Mobile shell](NAVIGATION.md#mobile-shell), Limits; the M5.1
  "Short screens" row) also reaches players first in v0.6.0, since live
  v0.5.1 has no framed scene lists. In emulation, with N1's fixture, the
  collection's 我的戰卡 list flags at 412×790, 393×780 and 360×780 and, with
  top and bottom insets, at 412×839 and at 393×852 (an iPhone 15 home-screen
  web app): a character tile holding several copies is taller than the list's
  frame and runs under its pager. A new journey flags at none of those sizes.
  Re-measured on 2026-10-13; no phone tried. The owner decides whether it
  ships documented or is fixed first. It is a measured fault, not a phone
  check still to run.
- **Firefox** (RELEASE-NEXT §12 item 1, added in the same day's review round
  3): no suite of Q1, D1, N1, D2 or D3 has run in Firefox, desktop or
  Android; each packet's record lists it as not run, and the planned CI
  browser job installs Chromium and WebKit only. Q1's IndexedDB fence, D1's
  history walks after a reload and D2's `persist()` request have no Firefox
  run. The owner accepts that gap or asks for a Firefox check before GO.
- **Review rounds that ended at the cap:** D2's and N1's review loops stopped
  at their round cap without a clean round (their PR bodies, as the
  orchestrating session reported; not re-read here). So D2's integration
  review round 2 (`restoreCloudJourney`, on the cloud-restore path) and N1's
  round 3 (the 812×325 dock fix and the 16 px field floor) were not reviewed
  again. RELEASE-NEXT §12 item 1 puts this before the owner, who can ask for
  one more review before GO.
- **Older status lines superseded:** the dated D1, N1, D2 and D3 checkpoints
  below stay as written. The D2 checkpoint's "merging by D2's PR … not merged
  to `main`" and the D3 checkpoint's "not merged, pushed or deployed" predate
  PRs #14 and #15; this checkpoint supersedes them. All four packets are
  merged into `main`, and none is deployed.

## O1 gentle first guardian checkpoint · 2026-10-21 (local only)

Candidate packet O1, which the owner asked on 2026-10-21 to have prepared now
as a reviewable fallback for D3 (「保守守衛」), is implemented on the branch
**`o1/gentle-guardian`**, from `main` **`3f3d351`**, as local commits; not
pushed, merged or deployed, and not in the proposed v0.6.0 scope unless the
owner adds it. [Spec](GENTLE-GUARDIAN-O1.md) (revised after review rounds 1
and 2, its §12 and §14), [checks](VALIDATION.md#o1-gentle-first-guardian--2026-10-21).

- **What changed.** In the player's first battle (霧隱渡口 expedition, no
  battle finished yet: D3's coach condition without the device-local coach
  record, and 霧隱渡口 not cleared on the save, since review round 2),
  守渡弈者 plays the disclosed style 緩渡: each commitment costs at most 2
  pills, in every round, so no Fury. Every other battle, including
  later 霧隱渡口 visits and every fair mode, plays today's AI. A cap on round
  1 alone was rejected because the AI then spends the pills later (spec
  §1.2).
- **Where.** `engine.mjs` gains one opt-in argument, `chooseAIMove(…, {
  spendCap })`, which only narrows the candidates; rules and the
  public-information boundary are unchanged. `guardian-style.mjs` (new, pure,
  allowlisted) decides where the style applies. `app.mjs` decides the style
  once when the battle starts, keeps its id in the battle snapshot
  (`guardian`; a snapshot without it plays today's AI) and routes the three AI
  calls through `aiChoose`. `mist-gate-ui.mjs` adds the guardian's arrival
  line, the plain rule line on the preparation screen and the table label.
  `battle-teaching.mjs`'s `revealTip` takes the cap, so the tip states it
  instead of 「提防對手重注」 (owner question 4 asks whether to keep this D3
  change). After a 緩渡 loss the result advice is ②'s sentence; the result
  note keeps today's lines.
- **Evidence.** `tools/guardian-sim.mjs` reproduces the spec's tables: on
  2,000 held-out seeds a coach-follower wins 99.5 % (64.4 % today), a player
  who never adds pills or adds all 12 at once wins none, and a player who bids
  at random wins 39.9 % (49.2 % today). `npm test` 677/677; both builds;
  `test:coach` (with the new O1 sections), `test:battle-table` and
  `test:viewport` in Chromium and WebKit.
- **Open.** The owner's questions in spec §10, first the number (2 by default;
  1 is kinder to every player who uses pills, §2); D3's playtest with at least
  three first-time players, which should watch whether players bid
  erratically under 緩渡; real phones and screen readers.
- **Merging.** T1 (`t1/first-visit-hints`) also adds to `tools/coach-smoke.mjs`,
  `hosting/public-assets.json`, `ROADMAP.md`, this file, VALIDATION and the
  docs index, in other places; neither branch changes the other's `app.mjs`
  functions (spec §9).

## N1 mobile shell checkpoint · 2026-10-11 (local only)

Roadmap packet N1 (mobile shell polish), which the owner approved on 2026-10-11
for the v0.6.0 release scope, is implemented on the branch
**`n1/mobile-shell`**, started from `origin/main` `7712a7b`. Source commits:
`623273d`, `42d1285`, `79fc4a4`, `9185563`, `f8c2134` and `484854b`; the
documentation commit after them changes no served file. **Status:** merged into
`main` in PR #12 (`e785b27`); not deployed; no hosted check. It was built alongside D1 (Back model) and
D2 (save durability) in sibling worktrees from the same base; both edit
`app.mjs` logic, and N1's only `app.mjs` change is two `aria-label` attributes
in `experienceSettingsModal`.

- **Changed** ([NAVIGATION · Mobile shell](NAVIGATION.md#mobile-shell)):
  `viewport-fit=cover`; the safe-area insets read once into overridable
  `--safe-area-inset-*` properties and used by the shell, dock, dialogs and
  landscape sides; no 340px body minimum (302px phones no longer get a wider
  page); 16px text entry on coarse pointers (no iOS focus zoom); touch-action,
  overscroll and card-art callout rules; the arena's tabs two by two in short
  landscape, so 來日 clears the dock; 44px minimum module tabs; named volume
  sliders. No engine, save, reward, profile, Worker, SQL, allowlist or
  journey-flag change; the build still has 83 public files.
- **RELEASE-NEXT A6 (for whoever integrates that plan):** both WebKit failures
  are fixed here. The rewards dialog's `module` tab (異聞) is at least 44px, so
  WebKit `test:expansion` passes at every size in one run and §12 item 13 needs
  no waiver once N1 merges. The `test:map-piece` WebKit launch failure was a
  test-harness fault: `tools/map-piece-smoke.mjs` forced
  `PLAYWRIGHT_BROWSERS_PATH` to the ignored `test-results/webkit-runtime` even
  when that folder did not exist; it now checks first, as the other smokes do.
  `npm run test:shell` is a new suite for §10 step 3 and A8.
- **Checked** ([VALIDATION](VALIDATION.md#n1-mobile-shell--2026-10-11)): 535/535
  Node tests, the content audit, an 83-file build, and `test:shell`,
  `test:viewport`, `test:battle-table`, `test:expansion`, `test:map-piece`,
  `test:commands`, `test:inheritance`, `test:collection-display` and
  `test:wx01` in Chromium and WebKit, plus the 14 Chromium `test:browser`
  suites, all exit 0. 28 desktop screenshots at 1440×900 and 1280×720 are
  byte-identical to `7712a7b`'s.
- **Open:** every physical-phone item in the
  [M5.1 checklist](MOBILE-RELEASE.md#m51-phone-checklist) (real notch and home
  indicator, iOS focus zoom, pull-to-refresh, long press, rotation), a native
  shell overriding the inset properties, vertical fit under about 600px of
  usable height (the viewport controller flags overflow there), and CI still
  has no browser job.

### N1 review round 1 · 2026-10-12

Six verified review findings, fixed on the same branch in source commits
`a313f08`, `8cdd1d4` and `5b31a4e`, with a documentation commit after them.
Still not merged, pushed or deployed. The record above stays as written; these
notes correct it.
- **Fixed:** in short landscape the cards hub tabs were positioned against the
  viewport, so with side insets 萬象圖鑑 covered the left third of 旅程閣 on
  all three collection tabs; they are now anchored to the shell and end at
  least 172px before its right edge. At 302px, the compact collection grid's
  285px track ran items past the shell, and the codex was 1px wider than the
  screen: "302px phones no longer get a wider page" was not yet true on the
  圖鑑 tab. Below 350px the market's seven tabs overlapped; they now wrap four
  and three, with the market title kept for screen readers only.
- **Guarded:** `test:shell` now visits all three collection tabs and checks shell
  gutters, tab rows, the landscape header row (including 852×393 with
  0/59/21/59px insets) and the computed touch, overscroll and card-art
  selection rules. `tests/mobile-shell.test.mjs` has static guards for each fix.
  Each new check failed with its fix reverted.
- **Corrected docs:** the open vertical-fit item is wider than "under about
  600px of usable height". The collection's card list also overflows on
  741–790px-tall phones and on taller phones with top and bottom insets
  (NAVIGATION, Limits; it predates N1). `-webkit-touch-callout: none` is
  declared but neither emulated engine parses it, so it is not evidence from
  emulation.
- **Checked** ([VALIDATION](VALIDATION.md#n1-review-fixes--2026-10-12)): 538/538
  Node tests, the content audit, an 83-file build, `test:shell` (18/18 per
  engine), and `test:viewport`, `test:expansion`, `test:battle-table`,
  `test:collection-display`, `test:map-piece`, `test:wx01` in both engines and
  the 14 Chromium `test:browser` suites, all exit 0.
- **Still open:** the hub tabs overprint the wallet figures in short landscape,
  as they did before N1, plus everything listed under Open above.

### N1 review round 2 · 2026-10-12

Three verified low-severity findings, handled on the same branch in source
commits `751c35a` (the market) and `70d713c` (`test:shell` and a static
guard), with a documentation commit after them. Still not merged, pushed or
deployed. The notes above stay as written; these correct them.
- **Fixed (N1 regression):** in Safari's toolbar-visible landscape under
  `viewport-fit=cover` (an iPhone 15 at 852×343 with 0/59/21/59px insets, an
  iPhone 13/14 at 844×340 with 0/47/21/47px), the dock's lift above the home
  indicator left the scene 18px less than the same phone had before cover, and
  the market's 秘匣, 西行印 and 秘券 buttons ran 10–32px under the opaque dock.
  In short landscape the market's title now shares its tab row and 秘券's note
  sits beside its button; every market module clears the dock at both sizes.
  The dock keeps its lift.
- **Guarded:** `test:shell` now opens every dock destination and module tab (28
  states) at five landscape sizes, those two included, and fails on any control
  under the dock; the header check covers the two sizes too. It failed on the
  market in both engines with the fix reverted.
- **Corrected docs:** with no insets the short-landscape hub tabs moved up to
  42px left (568×320), not "up to 18px"; 18px holds only where 25% of the shell
  beats the 172px floor. They still clear the brand and 旅程閣.
- **Recorded as open (predates N1):** landscape phones below 701px wide (an
  iPhone SE 2/3 or 6–8 at 667×375, 568×320) get the portrait layout in a short
  frame. The arena's panel covers its module tabs, so 山行, 切磋 and 來日 cannot
  be tapped; the market's 整盒 module covers its tab row; some market and arena
  buttons sit under the dock. `7712a7b` behaves the same. NAVIGATION (Limits),
  the M5.1 "Landscape dock and header" row and ROADMAP now say so, and
  `test:shell` prints the 667×375 arena misses as a NOTE.
- **Also recorded:** in Safari's landscape the collection's 我的戰卡 group,
  which already runs under its list's pager (the vertical-fit limit), reaches
  3px (852×343) and 6px (844×340) under the dock.
- **Checked** ([VALIDATION](VALIDATION.md#n1-review-round-2--2026-10-12)): 539/539
  Node tests, the content audit, an 83-file build, `test:shell` (22/22 per
  engine), and `test:expansion`, `test:wx01` and `test:viewport` in both
  engines plus the 14 Chromium `test:browser` suites, all exit 0.

### N1 review round 3 · 2026-10-12

Six verified findings (five low, one rated medium by one reviewer and low by
the other), handled on the same branch in source commits `8c10456` (CSS) and
`0c3c6dd` (`test:shell` and static guards), with a documentation commit after
them. Still not merged, pushed or deployed. The notes above stay as written;
these correct them.
- **Fixed (N1 regressions):**
  - Safari's toolbar-visible landscape on the 812pt-wide notch iPhones
    (X/XS/11 Pro with 44px sides, 12 mini/13 mini with 50px) is 812×325 under
    `viewport-fit=cover`, 18px shorter than the iPhone 15 case round 2 fixed.
    The lifted dock covered 山行's button, the 圖鑑 faction filters and 秘券's
    button by 2–4px, and 秘匣's picker and odds link by 10–18px. In short
    landscape 秘匣's picker and progress panel now start at the top of the
    module, its odds link sits beside the odds, and the 山行 card, the codex
    filter module and 秘券's card give up a few pixels. Every control outside
    the flagged lists clears the dock there by at least 3px.
  - The coarse-pointer `font-size:16px!important` clamped every field, so
    旅程閣's one-time code field (20px) shrank to 16px on phones. It keeps 20px
    now; 16px is a floor.
- **Guarded:** `test:shell` adds both 812×325 sizes to the dock and header
  checks (26 checks per engine, was 22), draws the code field with a mocked
  code request and checks every field against its size without the
  coarse-pointer rules, and at 667×375, 640×360 and 568×320 opens every module
  of 遊歷, 對弈 and 市集 directly and prints the ones that cover their tab row.
  The static tests guard both fixes. Each new check failed with its fix
  reverted.
- **Corrected docs:**
  - The round-2 "Guarded" bullet above says `test:shell` "fails on any control
    under the dock". It does not fail on an item of a list the viewport
    controller flags as taller than its frame; it prints those as NOTE lines.
    The "Also recorded" bullet missed the cases with 48/44/34/44px insets at
    844×390 (the 我的戰卡 group 17px under, the 三套牌組 draft cards 6px, the
    圖鑑 cards 5px); at 812×325 they are 21, 10 and 9px.
  - The hub-tab shift is a quarter of the two side gutters, (viewport − shell)
    ÷ 4, with no ceiling: "up to 42px" above was wrong for desktop windows
    500px tall or less and wider than 1312px, where the 1240px shell cap makes
    it grow (50px at 1440×500, 170px at 1920×480). There N1 also removed an
    older overlap: at 1920×480 the old tabs covered 旅程閣.
  - The below-701px landscape record (round 2, "Recorded as open") named only
    the arena's 問道 and the market's 整盒, because it tapped through each
    scene's tabs in turn. Opening each module directly shows more, the same at
    `7712a7b`: 西行印 covers all seven market tabs at 667×375, 640×360,
    700×390, 667×331 and 568×320; 來日 covers all four arena tabs at those
    sizes, 568×320 included (where the record said the tabs were reachable);
    切磋 covers the 問道 tab; 遊歷's chapter module covers the world tabs. The
    selected module survives a trip through the dock, so a player who opens
    西行印 or 來日 cannot reliably tap back out until a reload. With 西行秘匣
    selected, 開啟秘匣 is hidden entirely, and more buttons sit under the dock
    than listed. NAVIGATION (Limits) has the full list. Still open; no code
    change, since vertical fit below 701px is outside N1.
- **Checked** ([VALIDATION](VALIDATION.md#n1-review-round-3--2026-10-12)): 541/541
  Node tests, the content audit, an 83-file build, the Python unit tests,
  `test:shell` (26/26 per engine), and `test:viewport`, `test:expansion`,
  `test:wx01` and `test:collection-display` in both engines plus the 14
  Chromium `test:browser` suites, all exit 0.

## Q0 battle-table checkpoint · 2026-10-11 (local only)

Roadmap packet Q0 is implemented on the branch **`q0/battle-table`**,
started from `origin/main` `ced2aa4`. The last source commit is **`0482837`**,
the end of a 2026-10-11 polish pass on top of the first checkpoint `80fb7a3`;
the documentation commits after it record that pass. **Status now:** merged
into `main` in PR #5 (`bca9ab4`), whose last commit `307f9a8` also changes CSS
(the prefixed and fallback backdrop rules under Open); not deployed. The last
recorded public release is still **v0.5.1**, and no hosted check was made for
this checkpoint.

- **Changed:** the battle's 手牌/落子/對手/局勢 tabs are replaced by one 對局
  table. Both public four-card hands, the announced confrontation, life and
  pills, and the move controls stay visible together, and the reveal uses the
  same table. `permittedAnnouncement` in `battle-presentation.mjs` is the only
  reader of the stored AI move and never exposes its bid or Fury. No engine,
  reward, AI, save-schema or art change.
- **Polished:** twelve of thirteen review findings on `6a93cb4` are fixed, and
  so are the two regressions the next review found: the round result no longer
  shows before its staged reveal, the Fury switch, attack estimate, 危 mark and
  reveal pair stay whole, the reveal's resource and effect pages fit as on
  `ced2aa4`, short phones no longer overlap rows or card labels, Mist Gate keeps
  the table's selection highlight, and dead CSS is gone. The thirteenth did not
  reproduce; none was skipped.
- **Checked:** on `b9a3732`, whose game, test and tool files equal
  `0482837`'s, 456/456 Node tests and `npm run test:battle-table` 40/40 in
  Chromium and WebKit. On `0482837`, viewport 23/23 and battle-presentation 6/6
  in both engines and all 14 Chromium `npm run test:browser` suites. The
  expansion smoke last ran on `80fb7a3`. All ran headless against a loopback
  server.
- **Measured (on `80fb7a3`, not repeated after the polish):** one round in which
  the player checks the opponent three times takes 5 taps instead of 11. Input
  → next paint is unchanged, and the first table paint after resume is 3–17 ms
  slower in four of five headless profiles.
  [VALIDATION](VALIDATION.md#q0-battle-table--2026-10-10) has the table and
  method.
- **Open:** physical iOS/Android devices, human playtest, owner review of the
  new phone, tablet and landscape layouts; the live-region announcement that
  names the winner at Commit; a real-Safari check that the reveal's backdrop blur
  hides the resolved table (prefixed and fallback rules added 2026-10-11); portrait windows under about
  540 px tall; the plan's remaining clipping notes; and build/release.
  The [battle-table plan](BATTLE-LAYOUT-PLAN.md#implementation-record-2026-10-10)
  lists them.

## Q4 content registry checkpoint · 2026-10-11 (local only)

Roadmap packet Q4's registry and audit are on the branch
**`q4/content-registry`**, started from `origin/main` `8afbabc`. Source
commits: **`4265039`** (the registry), review fixes **`7291880`** and
**`cf63bec`**, merge commit **`d1f0f91`** (adapts the registry and its tests to
PR #8's LZ-01 specials), third-review fixes **`6bc784a`**, fourth-review
fixes **`092f1fd`**, fifth-review fixes **`2d44071`** and sixth-review fixes **`2a04859`**. Merge commit `d606447` brings in `origin/main` `daf18ed`
(PRs #6–#8, documentation only); the other commits change documentation only. **Status now:** merged into
`main` in PR #9 (`b40c4d2`); not deployed, and no hosted check was made.

- **What it is:** `tools/content-registry.mjs` (Node tooling, never served),
  `tests/content-registry.test.mjs` and `npm run audit:content`. From the content
  modules, both asset allowlists and the LZ-01 docs, it derives what each
  encounter, the activity, each legacy/WX-01 printing, each LZ-01/HL-01 preview
  and each planned LZ-01 special can do. The registry's own commits change no
  runtime, save, content, art or allowlist file; the PR #8 merge brought in that
  branch's LZ-01 content, art and preview-allowlist changes.
  [Q4 registry states](EXPERIENCE-MODULES.md#q4-registry-states)
  defines statuses and capability states.
- **Checked:** 473/473 Node tests before the PR #8 merge and 474/474 after it
  and at `d606447`, the audit (exit 0, no findings), an 80-file build and the
  LZ-01/HL-01 preview smokes in Chromium and WebKit;
  [VALIDATION](VALIDATION.md#q4-content-registry--2026-10-11) has the receipts
  and every review round.
- **When content changes:** run `npm run audit:content`. If you bind an LZ-01
  special, update its row in the [EXPANSION-LZ01](EXPANSION-LZ01.md) checklist
  in the same change, or the audit fails.
- **Merged with `art/lz01-specials-images` (PR #8, at `35ab891`):** that
  branch replaces `LZ01_AA` with `LZ01_SPECIALS` (keyed by printId or
  `cardId:treatment`) and `LZ01_PLANNED_SPECIALS`, and renames ART-LZ01's
  "Pending specials briefs" section to "Specials briefs · 2026-10-10". The
  registry now reads both lists and the new heading, and the audit checks that
  `LZ01_PLANNED_SPECIALS` names exactly the checklist's planned rows. With all
  seven specials bound (小倩 AA since 2026-09-23, plus the six PR #8 planned and
  bound), it derives 120 local-playable and 30 preview entries and none planned. The tests derive the LZ-01 split from `liaozhai-cards.mjs`
  instead of pinning it, and rebuild a planned special from a bound one to keep
  the planned-path faults exercised.
- **Third review (`6bc784a`):** a cited test must now be a top-level
  `test(...)` (one nested in `describe.skip` had counted while the runner
  reported 0 skipped), `this.skip()` in a `function` callback disqualifies it,
  and a code reference must be defined in code, not a comment or string. Only
  `west-spirit-mountain` lists the story-gift claim, since the four westward
  nodes unlock in a chain. The audit compares a bound special's brief file with
  its binding.
- **Fourth review (`092f1fd`):** evidence
  reading fails closed. A cited test whose options are not an object literal (a
  variable, a conditional, a spread or a computed key), use a quoted
  `'skip'`/`'todo'` key, or whose callback is missing or passed by name no longer
  counts, nor does any access to its context's `skip`/`todo` (`t.skip?.()`,
  `t['skip']()`, `t.skip.call(t)`). Each checklist row's character, treatment
  and working title are compared with `LZ01_SPECIALS` (bound) or
  `LZ01_PLANNED_SPECIALS` (planned), and a planned entry takes its treatment
  from the module. A special, world or activity without an art or map path is a
  `capability-inconsistent` finding instead of a `TypeError`. The CLI resolves
  symlinks before deciding it is the main script, so a run through a symlinked
  path audits instead of printing nothing with exit 0. Still 27 finding codes.
  Checked: 475/475 Node tests, the audit (exit 0, no findings), an 80-file
  build and the LZ-01/HL-01 preview smokes in Chromium and WebKit.
- **Fifth review (`2d44071`):** a cited test marked
  `{ expectFailure }` no longer counts: Node 26 reports its throwing body as a
  pass and counts nothing as skipped. Option keys are now an allowlist
  (`timeout`, `concurrency`, `only`, `plan` and `signal`, plus `skip`, `todo`
  and `expectFailure` only when literally `false`), so an unknown key fails
  closed. A subtest `t.test(...)` is read by the same rules, recursively, and
  `(t).skip()` and a destructured context (`const { skip } = t`) no longer
  count. The audit reports an LZ-01 checklist or brief row listed twice (a
  stale row above the live one had passed unseen) and a bound special whose
  number belongs to another character (`planned-card-mismatch` is renamed
  `card-number-mismatch` and covers both). A preview special's
  `contentDigest` now hashes its own record, not its base card. Still 27
  finding codes. Checked: 476/476 Node tests, the audit (exit 0, no findings),
  an 80-file build and the LZ-01/HL-01 preview smokes in Chromium and WebKit.
- **Sixth review (`2a04859`):** a subtest declared through
  the runner's own `test`, `it`, `describe` or `suite` inside a cited test (Node
  attaches it to the running test) is now read like `t.test(...)`, so a
  skipped one no longer counts, with or without a context parameter; and
  `if (slow) (t).skip()` (a grouped context after an `if`, `while` or `for`
  head) no longer counts. The runner's functions imported under other names
  join the listed blind spots. Checked: 476/476 Node tests, the audit (exit 0,
  no findings, registry unchanged) and an 80-file build; the preview smokes
  were not re-run (no served file changed).
- **Merged into `main` (PR #9, `b40c4d2`):** the status lines here, in ROADMAP
  and EXPERIENCE-MODULES, and the `docs/README.md` rows now say so. The dated
  VALIDATION entry is left as written; the
  [Q1 integration entry](VALIDATION.md#q1-integration-with-main--2026-10-11)
  notes the merge.
- **Open:** feature views do not show unavailable reasons yet; there is no
  browser-level start → completion → receipt → return test; the
  deeper-encounter sample and human difficulty review are not started.

## Q1 local-commands checkpoint · 2026-10-11 (local only)

Roadmap packet Q1 is implemented for one command on the branch
**`q1/local-commands`**, started from `origin/main` `8afbabc`. The last source
commit is **`38fa64f`**, after three review rounds, a final review and three
pre-merge reviews; it adds a test only, and the last runtime change is
`1afaf6b`. Merge commit `b527dc3` brings in `origin/main` `b40c4d2` (PRs
#6–#9); the other commits after `38fa64f` change documentation only.
**Status now:** merged into `main` by PR #10; not deployed. The last recorded
public release is still **v0.5.1**, and no hosted check was made. The proposed
v0.6.0, which would be the first public v5 release, is planned to include it
([RELEASE-NEXT](RELEASE-NEXT.md)).

- **Changed:** the backpack card page's 修練升級 commits the request painted
  with the page through `local-commands.mjs` (`care.upgrade`), under
  `PROFILE_LOCK`, with its effects and a bounded receipt in one profile write.
  A stale page is refused, or shown the receipt already accepted, instead of
  being charged the next level's price. Profile v5 gains an optional,
  device-local `commands` ledger that backups never contain. `PROFILE_VERSION`,
  the snapshot format, the Worker and the SQL are unchanged. Every writer under
  the lock goes through the IndexedDB fence in `profile-fence.mjs` (invariants
  below).
- **Checked:** 510/510 Node tests and `npm run test:commands` 13/13 groups in
  Chromium and WebKit at `38fa64f`; the 14 Chromium `npm run test:browser`
  suites, `test:inheritance` and `test:wx01` at `1afaf6b`, whose code is the
  same. All exit 0, headless against the worktree's loopback server.
  [VALIDATION](VALIDATION.md#q1-third-pre-merge-review-fixes--2026-10-11) has
  each review round's checks. After the `b527dc3` merge: 530/530 Node tests,
  `npm run audit:content` with no findings and an 83-file build; no browser
  suite was re-run there
  ([VALIDATION](VALIDATION.md#q1-integration-with-main--2026-10-11)).
- **Review requested:** the owner's review of the
  [LOCAL-COMMANDS](LOCAL-COMMANDS.md) contract before any Q2 care plan or Q3
  queue is written on it, including its §15 decisions: the restore rule,
  browsers without Web Locks, release ordering (Q1 no later than the first
  public v5 build, and never a pre-fence v5 build on an origin after it),
  32 retained receipts, and copies awaiting WX review.
- **Merge notes** (from the pre-merge review; `origin/main` was `daf18ed`,
  PRs #6–#8). The code merges cleanly; the documents need the person merging.
  All three were done when `origin/main` `b40c4d2` was merged in (`b527dc3` and
  the documentation commits after it):
  - `docs/VALIDATION.md` conflicts, because both sides add a dated entry at the
    top. Keep both entries, newest first.
  - Main's `AGENTS.md` asks for every new document in `docs/README.md`, which
    this branch predates. Add a row for [LOCAL-COMMANDS](LOCAL-COMMANDS.md)
    near Experience modules: one previewed command with a receipt (the card
    page's 修練升級), the device-local ledger and the IndexedDB fence for every
    writer under the profile lock; status `proposal · 2026-10-11`, implemented
    for one command (its §18), owner review requested. The Experience modules
    row's "Q0 since implemented" should name Q1 too.
  - Add `npm run test:commands` to `docs/RELEASE-NEXT.md` §10 step 3 (or name
    it in A8): `test:browser` does not run it, and its B2–B11 are the only
    browser checks of the fence's edge cases and the only WebKit checks of the
    command path ([LOCAL-COMMANDS §11](LOCAL-COMMANDS.md#11-profile-field-and-migration-impact)).
    That plan's A2 move to `dist/r/<hash>/` must also handle in-page module
    imports by their path at the site root, which `tools/command-smoke.mjs` and
    `tools/account-smoke.mjs` share with main's own smokes.
- **Open:** separate browser processes, the Safari app, Firefox, physical
  devices, a real full disk or `QuotaExceededError`, a real cross-tab delivery
  lag over 0.5 s, deploy dry runs, and release. Browser
  checks need a server started after the Q1 modules exist, because
  `tools/serve.py` reads the allowlist once at startup.

## D1 Back model checkpoint · 2026-10-12 (local only)

Roadmap packet D1 (approved by the owner on 2026-10-11 for the proposed v0.6.0
scope) is implemented on the branch **`d1/back-model`**, started from
`origin/main` `7712a7b`. Source commits: **`17a64e0`** (`nav-stack.mjs`, its
tests, allowlist), **`97543e8`** (the `app.mjs` hooks), **`37ca36c`**
(`tools/back-smoke.mjs`, `npm run test:back`), `c86e529` (code comments only),
**`cf14ee7`** (gives up an own history walk that never lands after 3 s) and
`e2e1474` (smoke messages only); the commits after them change documentation
only. **Status:** merged to `main` in PR #11 (merge commit `335d2b7`); not
deployed; no hosted check. D2's branch has since merged it (below).
Two other packets were built at the same time from `7712a7b`: D2 (save
durability) and N1 (mobile shell CSS). D2 also edits `app.mjs`, and this
packet's `app.mjs` changes are one import, three one-line `nav.queue()` calls
(in `render`, `closeModal` and `modal`), one block after `viewKey()`, the
input, popstate and pageshow listeners after the `pagehide` listener, and
`nav.start()` before the first render.

- **Changed:** browser and system Back used to leave the game from every
  screen (about:blank in Playwright from 遊歷 or the quest panel at `7712a7b`,
  both engines). Now each Back closes one layer through the
  [decision table](NAVIGATION.md#back-model--2026-10-12): a dismissible dialog
  closes, a result holds, a sub-view returns to its parent, a destination
  returns to 洞府, a battle in progress opens keep/abandon, and 洞府 leaves
  without a prompt. History entries are state-only (the URL never changes),
  pushed only on a user turn with activation, and walked back when the UI
  closes a layer. No save, schema, Worker, SQL, journey flag or snapshot
  change; the five return variables stay in place.
- **Allowlist:** `nav-stack.mjs` is in `hosting/public-assets.json` (84 public
  files). `tools/serve.py` reads the allowlist once at startup, so restart a
  server started before this branch.
- **Checked:** see [VALIDATION](VALIDATION.md#d1-back-model--2026-10-12) for
  each command, exit and environment.
- **Open:** physical Android gesture navigation, including predictive back, and
  the iOS Safari edge swipe (M5.1); whether the real Back button skips any entry
  under Chrome's or WebKit's history-manipulation rules (Playwright's
  `goBack()` steps by index); a real bfcache restore; Firefox; the Capacitor
  back-button listener and `toggleBackButtonHandler` at the root (M5.2,
  [MOBILE-RELEASE](MOBILE-RELEASE.md#back-button-in-a-native-shell--2026-10-12)).
  The owner default in the packet stands as built: Back at 洞府 leaves the site
  with no prompt.
- **Review round 1 fixes (2026-10-12):** source commits **`cfaa315`**
  (`nav-stack.mjs` and its tests) and **`ab73577`** (`tools/back-smoke.mjs`);
  still no `app.mjs` change beyond the touch points above. A reload used to keep
  the earlier load's entries below its root, so when the game was the tab's
  first entry (a new tab, a home-screen shortcut, a Custom Tab), Back at 洞府
  did nothing once for each layer open at the reload, and each such reload
  grew `history.length` for good. The reloaded page now walks back to the tab's
  first game entry and makes it the root. The docs no longer say that
  `requestBack()` makes no traversal: when a layer closes, it walks back over
  that layer's entry with `history.go(-1)`. Checks:
  [VALIDATION](VALIDATION.md#d1-back-model--2026-10-12), "Review fixes".
- **Review round 2 fixes (2026-10-12):** source commits **`64918c1`**
  (`nav-stack.mjs` and its tests), **`0b60592`** (`app.mjs`) and **`73e84ed`**
  (`tools/back-smoke.mjs`). When Back returned to the game from a page opened
  in the same tab and the bfcache missed, the startup walk left the earlier
  load's entries between 洞府 and that page, and Forward never reached it. Now
  Forward steps past entries that hold no layer (an earlier load's, or a closed
  layer's) while the tab has an entry past them; each history entry also stores
  the tab-history index of the tab's first game entry (`first`). After a
  finished match's settlement failed on resume, Back held forever on what the
  player sees as 洞府, because `navView` read "settling" from `busy`. It now
  reads a `settling` flag that `recordFinishedMatch()` sets only around its
  save. New `app.mjs` touch points for the D2 merge: `let settling` above
  `navView()`, the `battle` field in `navView()`, and a `try`/`finally` around
  the `transact` call in `recordFinishedMatch()` (that line is only indented).
  `resumeBattle()`'s catch still leaves `screen` at `'battle'` under the lobby,
  which is older than D1, so there one Back changes nothing visible before the
  next leaves. Checks: [VALIDATION](VALIDATION.md#d1-back-model--2026-10-12),
  "Review round 2 fixes".
- **Review round 3 fixes (2026-10-12):** source commit **`4e99590`**
  (`nav-stack.mjs`, its tests and one `app.mjs` line) and smoke commit
  **`dde373d`** (`tools/back-smoke.mjs`). With the bfcache on, as production's
  headers allow, a restore on an entry an earlier load wrote (one that Forward
  stepped past after a reload at 洞府, or after a jump of two or three entries
  back) took the root as its position. Back then bounced between the game and
  the later page. `pageshow` now reads the position stored in the entry,
  whichever load wrote it. A restore after 3 s or more away could also walk
  back twice (the render on `visibilitychange` runs before `pageshow`), past
  洞府 to the page before the game. A persisted `pagehide` now holds
  reconciliation until `pageshow`. New `app.mjs` touch point for the D2 merge:
  a `pagehide` listener line after the `pageshow` listener. `test:back` now
  also runs real bfcache restores in Chrome; WebKit's page cache and phones
  remain open. Checks: [VALIDATION](VALIDATION.md#d1-back-model--2026-10-12),
  "Review round 3 fixes".

## D2 save-durability checkpoint · 2026-10-12 (local only)

Packet **D2 · saves never vanish silently**, approved by the owner on
2026-10-11 for the v0.6.0 scope, is implemented on the branch
**`d2/save-durability`** from `origin/main` `7712a7b`, after three review rounds
(fixes `a290151` and `4ba6e31`, then `22c9f90`, then `a6467b5`, all
2026-10-12). **Status:** merging by D2's PR, after `main` `335d2b7` (D1, PR #11)
and then `e785b27` (N1, PR #12) were merged into the branch; not merged to
`main` or deployed; no hosted service was called. Built alongside D1 (Back model) and N1 (mobile shell CSS) in sibling
worktrees; D1 also edits `app.mjs`.

- **Changed:** 匯入旅程備份 in the 旅程閣 tools imports the journey export
  (only that format, including a v0.5.1 (profile v3) export since the second
  review, migrated as `load()` migrates a legacy key; oversize, unparsable,
  older than v3 or future, unfinished, inconsistent and invalid files are
  refused before anything is written) and applies it through
  `restoreLocalProfile`, the strict fenced restore that cloud
  restore and local recovery use: recovery copy first, the replaced command
  lineage retired, one profile write, nothing on refusal. Those checks now live
  in `profile-store.mjs` `store.restore`. The 旅程閣 tools show the date of this
  device's last cloud backup (上次備份), when its last export download started
  (上次匯出; a page cannot confirm the file was saved, so an export is never a
  backup and never ends or skips a prompt) and the browser's answer to
  `navigator.storage.persist()`. It is asked once per device, at the first win or
  first pack opening this device records (an existing journey's next one), and in
  an installed web app at every launch until granted; never on an ordinary load.
  A request whose page closed before the answer is settled at the next start from
  `persisted()` (granted or 未有回覆). After a confirmed 刪除雲端備份 the status reads
  上次備份：(date) · 雲端備份已刪除. A player not known to be signed in gets one
  low-key lobby strip after each of those milestones, at most once ever; its
  旅程閣 opens the 雲端旅程 tab. The lobby knows a player is signed in only after
  旅程閣 looked the account up in that page. A journey this device has just started, because no journey key
  existed, shows 有舊旅程？由備份還原 until dismissed, restored or its first battle,
  with 備份檔 and 雲端旅程 (into 旅程閣: its cloud restore, or else its 雲端旅程
  tab).
  New allowlisted files: `platform.mjs` (the seam M5.2's native adapter extends),
  `save-status.mjs` (device-local record `shanhai.saves.v1`), `save-ui.mjs`,
  `saves.css`. `PROFILE_VERSION`, the snapshot format, the Worker, the SQL and
  the journey flags are unchanged.
- **Checked** (headless, against this worktree's server on port 4202; each
  round lists only what ran on that round's tree):
  - First build: the Node suite, `npm run audit:content`, `npm run build`,
    `npm run test:saves` in Chromium and WebKit, `npm run test:commands` in
    both, and the 14 Chromium `npm run test:browser` suites
    ([VALIDATION](VALIDATION.md#d2-save-durability--2026-10-12)).
  - Round 1 fixes: the same list, plus `test:viewport` and `test:wx01` in both
    engines ([VALIDATION](VALIDATION.md#d2-review-fixes--2026-10-12)).
  - Round 2 fixes: the Node suite, `audit:content`, `build`, `git diff --check`,
    `test:saves` in both engines, and `test:browser` on the tree before the
    commit ([VALIDATION](VALIDATION.md#d2-second-review-fixes--2026-10-12)).
    **Not** `test:commands`, `test:viewport` or `test:wx01`. (Corrected after
    the third review: this bullet said the whole first list ran again after the
    second round.)
  - Round 3 fixes: the Node suite, `audit:content`, `build`, `git diff --check`,
    `test:saves` in both engines (18 groups) and `test:commands` in both, on
    `a6467b5`, and `test:browser` on the same tree before the commit
    ([VALIDATION](VALIDATION.md#d2-third-review-fixes--2026-10-12)). Not
    `test:viewport` or `test:wx01`.
- **Review round 1 (2026-10-12):** twelve findings, several overlapping, all low
  after verification (one was first rated medium).
  Fixed: 雲端旅程 on the first lobby after an eviction; the strip at 340 px; 勝局已記
  instead of 首勝 for a journey with earlier wins, and a close label that no
  longer says "later"; a `requested` persistence record stuck "waiting"; the
  import confirmation now names the recovery copy it replaces; a test now pins
  the offer closing on a restore. Documented instead of changed: a quote from
  before an import into a journey without a ledger commits once on an identical
  copy (§15 decision 1), and a signed-in player who has not opened 旅程閣 in the
  page is prompted like a guest (the lobby makes no account request).
- **Review round 2 (2026-10-12):** five findings, two of them the same defect.
  Fixed: an export was recorded as the last backup when its link was clicked,
  so a cancelled or blocked download read 上次備份 · 匯出檔案, ended the strip it
  was pressed from and could skip a due prompt (low); the offer's 雲端旅程 opened
  旅程閣 on 此裝置 for anyone without a cloud backup to confirm, hiding the sign-in
  (medium); every v0.4.1–v0.5.1 export was refused although the strict legacy
  path migrates it (medium; one verifier rated it low); and three documented
  rules (an export counts only when it would import, a cloud backup ends the
  prompt, a WX receipt's strip comes first) had no test (low). Each fix has a Node case
  and a smoke group that failed with the fix reverted.
- **Review round 3 (2026-10-12):** five findings. Fixed: the import confirmation
  was one block taller than a phone's dialog page, so with a v0.5.1 file and a
  recovery copy kept, the warning on how to keep that copy was drawn under the
  pager from 340×640 to 390×664 (medium); it is now two page items (the file and
  its notes, then the comparison), on one page from 340×640 and paged at 844×390.
  A backup prompt's 旅程閣 opened the header's default 此裝置 tab (low); it now opens
  雲端旅程, with 備份此裝置 brought onto its page. 上次備份 kept reading 雲端備份 after a
  confirmed 刪除雲端備份 (low); it now reads 雲端備份已刪除 and no longer skips a
  prompt. Corrected: the v0.5.1 fixture was byte-identical to v0.5.1's stored
  profile, not to its download (low; the test now also builds the download's key
  order), and this checkpoint claimed `test:commands` ran after round 2 (low). The
  three behavioural fixes each have a Node case and a smoke group (S10b, S7, S11)
  that failed with the fix reverted.
- **UNVERIFIED:** real iPhone seven-day eviction, iOS home-screen storage
  isolation, real `persist()` answers (the smoke uses a spy), and iOS Safari's
  download sheet with the export (a refused download was checked only with
  Playwright's `acceptDownloads: false`). Not run: the account smoke in WebKit
  (it is Chromium-only), devices, deploy dry runs, CI; after round 2,
  `test:commands`, `test:viewport` and `test:wx01`; after round 3, `test:viewport`
  and `test:wx01` (see the round-3 VALIDATION note). The import confirmation's
  layout was checked in Playwright's engines at the sizes S10b lists, not on a
  phone, and not with enlarged text.
- **Open:** LOCAL-COMMANDS §15 decision 1 still applies to the import, so the
  packet's exit item "a command ID issued before the import is expired or
  refused" holds only for a journey with a command ledger: without one, a quote on a copy the file holds unchanged
  commits once, at its quoted price.
  [LOCAL-COMMANDS §11 and §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12)
  own the rules. Importing a v0.5.1 export, which this list left to the owner's
  stranded-v3 decision before the second review, now works; that decision (A5)
  is about reading the v3 key, not files. `docs/RELEASE-NEXT.md` still says no
  build imports a save file (§6) and points support at an open v0.5.1 tab's
  footer export (C4); the orchestrator updates it after merge.
- **Merge notes:** `app.mjs` changes are localised: imports, the `saves` record
  next to `profileStore`, `restoreLocalProfile`'s lock body, one block after
  `recoveryMarkup` (`lobbySaveNotice`, `reviewImport` and the import helpers),
  `homeMarkup`, the 旅程閣 page's tools in `render`, one line each in
  `recordFinishedMatch`, `showPackReceipt` and the legacy `buy-pack` modal, the
  click handler's export/import/notice actions, `restore-offer-cloud` (which
  selects the 雲端旅程 module since the second review) and `backup-prompt-cloud`
  (the prompts' 旅程閣, since the third), `account-upload` and `account-delete`
  (with `backupMade` and `backupDeleted` after `lobbySaveNotice`), and the
  startup `saves.launch`. Add `npm run test:saves` beside `test:commands` in
  the release checks, and the new files to `docs/README.md`.
- **Merged with D1 (2026-10-12):** `origin/main` `335d2b7` (D1, PR #11) merged
  into this branch with `--no-ff`. `app.mjs` keeps both: D1's `settling` flag
  wraps `recordFinishedMatch()`'s save, with `saves.battleFinished` inside it
  after the save succeeds, and the startup runs `saves.launch` then
  `nav.start()` before the first render. The allowlist has `nav-stack.mjs`
  followed by D2's four files.
- **Integrated with D1 and N1 (2026-10-12):** `077b394` gives the file import
  one Back layer. Its dialog opens on the tap that opens the picker, so the entry
  is pushed with that tap's activation, and the file replaces its contents with
  the confirmation; refusals and success close it through `closeModal()`; while
  a confirmed import is written it is not dismissible and Back holds. The lobby
  strips are not layers. `tools/back-smoke.mjs` has three D2 groups (19 checks
  in Chrome, 18 in WebKit). Then `origin/main` `e785b27` (N1, PR #12) was merged
  (`37bb0ce`; only the three documents conflicted), and `272f3c2` lets the
  strip's label take a second line below 340 px, which phones reach since N1
  removed the body's 340 px minimum. Rules:
  [NAVIGATION](NAVIGATION.md#save-notices-on-the-lobby--2026-10-12-d2); checks:
  [VALIDATION](VALIDATION.md#d2-integration-with-main--2026-10-12).
- **Integration review round 1 (2026-10-13):** 復原上次本機旅程 now holds its
  dialog while its restore is written, as the import does (`holdRestore`), and
  each restore's success closes only its own dialog, so a recovery landing no
  longer closes an import dialog and its picked file. `test:back` has a fourth
  D2 group (20 checks in Chrome, 19 in WebKit), `test:saves` S12 (19 groups) and
  `test:commands` B11 now checks the held dialog. Checks:
  [VALIDATION](VALIDATION.md#d2-integration-review-round-1-fixes--2026-10-13).
- **Integration review round 2 (2026-10-13):** a cloud restore (恢復雲端旅程,
  which the offer's 雲端旅程 leads to) is not held, so the player can leave
  旅程閣 while it reads the cloud; it now redraws the screen it lands on
  (`restoreCloudJourney`), so 洞府 no longer keeps the replaced journey and the
  closed offer. `test:back` has a fifth D2 group (21 checks in Chrome, 20 in
  WebKit) and `test:saves` S13 (20 groups). Checks:
  [VALIDATION](VALIDATION.md#d2-integration-review-round-2-fixes--2026-10-13).

## D3 first-battle teaching checkpoint · 2026-10-12 (local only)

Roadmap packet D3 (approved by the owner on 2026-10-11 for the proposed v0.6.0
scope) is implemented on the branch **`d3/first-battle-teaching`**, started
from `origin/main` `335d2b7` (D1 merged). Source commits: **`d240078`**
(`battle-teaching.mjs`, its tests, allowlist), **`c1284ca`** (the coach layer
in `nav-stack.mjs` and its tests), **`cc85bc3`** (`viewport.forget` and the
match result's outcome page), **`d1b7f35`** (the battle-table integration:
`app.mjs`, `battle-ui.mjs`, `battle-teaching.css`, `index.html`),
**`4fc692d`** (`tools/coach-smoke.mjs`, `npm run test:coach`) and `0029ef0`
(the wording of coach mark ②); the commits after them change documentation
only. **Status:** not merged, pushed or
deployed; no hosted check.

- **Changed:** a fresh player lost round 1 of each early encounter because the
  only instruction was sr-only. The battle table now shows a visible planning
  hint; on the first ever battle (the first 霧隱渡口 encounter while
  `stats.played` is 0) four skippable coach marks teach card → pills → commit →
  reveal; the move panel shows the formula behind its number from the engine
  (預計 when a hidden reply could change it); each reveal ends with both sides'
  remaining pills and a hint such as 對手丹藥將盡; and a new match result opens
  on 勝負已定. The design and rules are in the
  [battle-table plan](BATTLE-LAYOUT-PLAN.md#first-battle-teaching--2026-10-12);
  the coach's Back layer is in
  [NAVIGATION](NAVIGATION.md#back-model--2026-10-12).
- **Saves:** the only new stored value is the device-local
  `shanhai.coach.v1` (`{"firstBattle":"done"|"skipped"}`), beside
  `shanhai.experience.v1`. No teaching element writes the profile, the battle
  snapshot, an export or a backup. `engine.mjs`, `chooseAIMove`, rewards,
  `PROFILE_VERSION`, the snapshot format, the Worker, SQL and journey flags are
  unchanged.
- **Allowlist:** `battle-teaching.mjs` and `battle-teaching.css` are in
  `hosting/public-assets.json` (86 public files). Restart a `tools/serve.py`
  started before this branch.
- **`app.mjs` touch points for the D2 merge** (all on the battle surface): the
  engine import no longer names `previewMove`; the `battle-ui.mjs` import
  names five more exports; a `battle-teaching.mjs` import after the
  `nav-stack.mjs` one; `costNote` became `commitLabel`, `attackPreviewMarkup`
  and `fitAttackFormula` (with resize and font-load listeners) above
  `movePanel()`; `battleTableOptions()` takes its status fields from a new
  block after it (`coachMemory` … `revealTeachingMarkup`); `fitAttackFormula()`
  after `viewport.refresh` in `render()`; `matchEndModal({returning:true})` in
  `dismissModal()`; `startCoach` in `enterStartedBattle()` and
  `resumeBattle()`; the `coach` field in `navView()` and its row in
  `navBack()`; `fitAttackFormula()` in `updateMovePanel()`; one
  `coachEvent` call in `commitMove()`; the tip in `resultModal()`'s reveal
  controls; `matchEndModal`'s `returning` option; the select, pill, Fury,
  coach-skip, coach-done and next-round click branches; the pill slider's
  input branch.
- **Checked:** see [VALIDATION](VALIDATION.md#d3-first-battle-teaching--2026-10-12)
  for each command, exit and environment.
- **Open:** the real exit is the owner's playtest with **at least three
  first-time players** on a phone (round-1 HP lost, whether they add pills,
  whether they can explain a reveal); it is pending, and automation does not
  replace it. Capping the AI's round-1 spend stays an owner fallback after
  that playtest. Also open: physical iOS/Android devices, real Safari,
  VoiceOver/TalkBack, and the owner's review of the copy.
- **Review round 1 fixes (2026-10-13):** source commit **`9104ef0`**
  (`battle-teaching.mjs`, `app.mjs`, `tests/battle-teaching.test.mjs`, and
  comments in `battle-teaching.css` and `nav-stack.mjs`) and smoke commit
  **`f421044`** (`tools/coach-smoke.mjs`). A clamped attack's formula now states
  the true sum and the minimum (`… − 6 ＝ −1 → 最低 1`) instead of a false
  `＝ 1`. With Fury on, the cost line is the pre-D3 `共消耗 N 丹 · 剩 M 丹` again,
  so the ellipsis never hides the pills left; the damage is on the Fury toggle's
  note. Coach mark ② is one character shorter and fits two lines at 360 px in
  Chromium. Mark ④ becomes a Back layer only once the reveal completes, so Back
  during the animation holds the result instead of skipping ④ unseen.
  `test:coach` now covers 預計, the announced-card formula, 360 px copy fit, the
  Fury lines and Back during an animated reveal. New `app.mjs` touch points for
  the D2 merge: `furyNote` in the `battle-teaching.mjs` import; `draftFormula`
  above `attackPreviewMarkup`, which now takes the formula; the Fury toggle's
  note and one formula in `movePanel()`; `dialogCoach` reads the reveal's state;
  one `nav.queue()` line in `resultModal()`'s `onPhase`. Checks:
  [VALIDATION](VALIDATION.md#d3-first-battle-teaching--2026-10-12), "Review
  round 1 fixes".
- **Review round 2 fixes (2026-10-13):** source commit **`94456a6`**
  (`battle-teaching.mjs`, `battle-teaching.css`, `app.mjs`, `battle-ui.mjs`,
  `tests/battle-teaching.test.mjs`, `tests/battle-table-view.test.mjs`) and
  smoke commit **`bd91390`** (`tools/coach-smoke.mjs`). Coach mark ②, the only
  one that says what pills do, is never skipped: ＋, the slider or 怒擊 on ①
  shows ②, and a round 1 committed straight from ① shows ④ and then opens
  round 2's table on ②, which stays until that round's commit completes the
  coach. Before an ending `shanhai.coach.v1` may now hold `{"owed":"pills"}`
  (or `{}`), so a reload keeps the owed ②; it is still device-local only. The
  coach hint clamps at three lines on portrait phones, so ② shows whole down to
  the 340 px minimum inside the row's 44 px. `test:coach` waits for the table's
  entry animations before measuring, which ends a WebKit flake. New `app.mjs`
  touch points for the D2 merge, all in the D3 block and branches above:
  `coachStep` became `coach` (`{step,owed}`) with a `setCoach` helper;
  `startCoach` passes `owed`; `coachEvent` passes `nextRound`;
  `revealTeachingMarkup` passes `owed`; the coach-done click branch calls
  `coachEvent('continue', …)`; the next-round branch's announcement appends an
  owed ②. Checks: [VALIDATION](VALIDATION.md#d3-first-battle-teaching--2026-10-12),
  "Review round 2 fixes".
- **Review round 3 fixes (2026-10-13):** source commit **`b75b6b3`**
  (`battle-teaching.mjs`, `app.mjs`, `tests/battle-teaching.test.mjs`) and
  smoke commit **`751c40d`** (`tools/coach-smoke.mjs`). A reload now resumes
  the coach mark it interrupted: ② or ③ in round 1 (a commit after them no
  longer owes ② again, which could show ② over a disabled ＋), and, with ②
  owed, the state after 知道了 closed ④ (④ no longer returns, and Back on
  that reveal holds the result instead of dropping ②). A commit from ① owes ②
  only at 0 pills without 怒擊. The owed ② on round 2 reads 十二丹撐三回合
  (mark ② counts the pills and rounds left). **Saves:** `shanhai.coach.v1` is
  still device-local only, but before an ending it now holds the coach state
  of the first battle in progress: `{"step":"pills"|"commit"|"reveal"}`, or
  with ② owed `{"step":"reveal","owed":"pills"}` and then
  `{"step":"pills","owed":"pills"}` until round 2's commit; `{}` only when a
  new first battle starts at ① over an abandoned one's state. Full list in the
  [plan](BATTLE-LAYOUT-PLAN.md#first-battle-teaching--2026-10-12).
  **Correction:** the round-2 note above says the key "may now hold
  `{"owed":"pills"}` (or `{}`)" without saying when; `{}` was written only when
  a new first battle started at ① after an abandoned one owed ②, never when ②
  showed. New `app.mjs` touch points for the D2 merge, all in the D3 block and
  branches above: `setCoach` calls `coachMemory.keep`; a `coachText` helper
  above `statusOptions()` (used there, in `paintCoach()` and in the
  next-round branch's announcement); `startCoach` is one `setCoach(coachStart(…,
  place))` call; `coachEvent` takes `move`, and `commitMove()` passes
  `move:playerMove`. Checks:
  [VALIDATION](VALIDATION.md#d3-first-battle-teaching--2026-10-12), "Review
  round 3 fixes".
- **After the D2 merge (2026-10-13):** merge commit **`adb0dd4`** brought
  `origin/main` `a7bda4b` (D2 save durability, which includes N1) into this
  branch. Only `hosting/public-assets.json`, `index.html` and this file
  conflicted, and their union was kept; `app.mjs` merged without a conflict,
  and its D3 changes are the same, line for line, as before the merge. The
  "`app.mjs` touch points for the D2 merge" in the bullets above are applied;
  they now only describe where D3 sits in `app.mjs`. **Corrections:** the
  opening of this checkpoint says that the commits after the listed source
  commits "change documentation only", and the allowlist bullet gives 86
  public files. Both held only before review round 1: each round's bullet
  names its source commits, `adb0dd4` brings D2's code into `app.mjs`, and
  the build now has **90 public files** (84, plus D3's two, plus D2's four).
  Rounds 1–3 and the merge were committed on a detached HEAD checked out at
  `98df03b`, so the branch name still pointed at that pre-review checkpoint.
  On 2026-10-13 the ref was moved forward to `adb0dd4` (a fast-forward; no
  commit rewritten) and checked out. Round 4 is committed on the branch.
  Nothing is pushed. The first checks recorded on a commit that contains the
  merge are the round-4 checks in VALIDATION.
- **Review round 4 fixes (2026-10-13):** source commit **`2e599a1`**
  (`app.mjs`, `battle-teaching.mjs`, `battle-teaching.css`,
  `tests/battle-teaching.test.mjs`) and smoke commit **`d36aa7a`**
  (`tools/coach-smoke.mjs`). One slider gesture (a press and drag, or a held
  arrow key) now moves the coach by one mark at most, so a drag on ① leaves
  ② on screen instead of going on to ③ before the finger lifts. Below 340 px,
  which phones reach since N1 removed the page's minimum (N1 supports 302 px),
  the cost line shows the widest of five forms that fits, each ending 剩 N 丹
  (`耗 4 丹 · 剩 8 丹` at 302 px), and the Fury note takes the button's full
  width under 怒擊 and its switch, so the switch no longer runs past the
  button. `test:coach` now drags with `page.mouse`, holds an arrow key, checks
  the owed ②'s exact announcement, abandons a first battle on ③ and starts
  the next at ① (record `{}`), and measures the coach copy, the cost line and
  the Fury note at 302×640 and 320×568. **Saves:** unchanged.
  `shanhai.coach.v1` is written as before. **Correction:** the round-2 note
  above says mark ② shows whole "down to the 340 px minimum". Since the merge
  that is not the floor; `test:coach` now measures it whole at 302 and 320 px
  too. In `app.mjs`: `costVariants` replaces `costText` in the
  `battle-teaching.mjs` import; `costForms` sits beside `attackVariants`;
  `fitAttackFormula` fits the cost line first; `coachEvent` returns whether
  the mark changed; the `sliderGesture` listeners and `sliderCoachEvent`
  follow it; the pill slider's input branch calls `sliderCoachEvent()`.
  Checks: [VALIDATION](VALIDATION.md#d3-first-battle-teaching--2026-10-12),
  "Review round 4 fixes".
- **Review round 5 fixes (2026-10-13):** source commits **`57dd7a5`** and
  **`4e91136`** (`app.mjs` only) and smoke commit **`954e365`**
  (`tools/coach-smoke.mjs`). A slider gesture is now bound to what drives it:
  the pointers pressed on the slider (by `pointerId`) and the keys held on it
  that change its value (by `code`). Another finger's lift, a tap that moves
  focus away, or a key such as Shift during a drag no longer ends the drag's
  gesture, so the drag stays on ② until it is released; a value key pressed
  during a drag joins its gesture. The cost line's fit is measured in
  fractional pixels (a Range over the text against the line's content box,
  plus `scrollWidth` within `clientWidth`), so the ellipsis no longer cuts
  剩 N 丹 by a fraction of a pixel (it did at 320×568 and 340×640 with one
  pill and in the 734×343 and 812×325 landscapes at twelve in Chromium, and at
  334×740 with Fury in WebKit). `test:coach` interrupts a held drag with
  Shift, ArrowRight and a touchscreen tap, measures the cost line in
  fractional pixels with Fury off and on, and adds 334×740 and the two
  landscapes. **Saves:** unchanged. **Correction:** the round-4 note above
  says that the cost line shows the widest form that fits, each ending
  剩 N 丹; until this fix "fits" was measured in whole pixels, so at some
  widths 剩 N 丹 was still cut. In `app.mjs`: `costRange` and `costFits` sit
  above `fitAttackFormula`, whose cost loop calls `costFits`; `SLIDER_KEYS`,
  `holdSlider`, `releaseSlider` and document listeners for pointerdown,
  keydown, pointerup, pointercancel, lostpointercapture, keyup and focusout
  replace the gesture listeners above `sliderCoachEvent`, which is
  unchanged. Checks:
  [VALIDATION](VALIDATION.md#d3-first-battle-teaching--2026-10-12), "Review
  round 5 fixes".

## Experience planning checkpoint · 2026-09-29

The fetched default branch now contains PR #1 at merge commit `22092fc`; start
new work from current `main`, not an assumed still-unmerged game-lobby branch.
The separate documentation-navigation PR #2 remains independent. Preserve its
work when updating shared guide entry points.

The owner requested transferring the RXSG restoration's smoothness and richer
gameplay lessons into Mythseal. Read [EXPERIENCE-LESSONS](EXPERIENCE-LESSONS.md),
then choose a [Q0–Q6 roadmap packet](../ROADMAP.md#experience-quality-track).
[EXPERIENCE-MODULES](EXPERIENCE-MODULES.md) specifies the proposed module contracts,
local/online boundaries and infrastructure. Start with the existing battle-table
visibility fix and a small command/receipt extension; reuse WX boxes, inheritance,
exact-copy identities and current content rather than rebuilding them.

This is documentation/planning only: no gameplay implementation, dependency,
hosted migration, service provisioning or deployment. It adds no fresh live,
physical-device or performance evidence. Agent practice and care automation are
proposals with explicit information/spending boundaries, not completed features.

## Current source checkpoint · 2026-09-24

Historical checkpoint: development then continued on **`codex/game-lobby`**. The
2026-09-24 publication checkpoint is recorded: the literary-preview, plan and
handover work is commit **`e61d60a`** on base `ed60996`; `origin/main`'s
2026-09-23 retirement commit `83216cc` is merged in **`e1fe8ac`**; the branch is
pushed to `origin/codex/game-lobby` and opened as [PR #1](https://github.com/cambridgetcg/mythseal/pull/1) against
`main`, where CI runs on the pull request. That PR has since merged as recorded
above. Pushing a branch does not deploy the game.

- **Direction note · 2026-09-23/24:** `main` retired collectible commercialization,
  paid acquisition and NFT issuance as delivery objectives (`83216cc`, 22:32 BST).
  The same morning's [blockchain plan](BLOCKCHAIN-IMPLEMENTATION-PLAN.md) recorded
  the owner confirming limited collectibles; the later retirement takes precedence
  and the plan is kept as dated research. Earned-coin literary boosters are
  in-game mechanics, not commercialization. If the owner rules otherwise, update
  ROADMAP's "Retired collectible launch phases" first.

- **Playable game source:** 39 engine characters, 66 encounters, the standard
  火焰山 activity and WX-01's 29 printings. Its owned-copy/pack/progression systems
  are implemented locally; the coherent client/Worker/backup release gates below
  still separate it from the recorded public v0.5.1 snapshot.
- **Completed standalone previews:** at this checkpoint LZ-01 had 12 BASE
  candidates + 1 AA available (all 19 of 19 printings since the 2026-10-11
  round-four addendum under
  [LZ-01 local design preview](#lz-01-local-design-preview--2026-09-23));
  HL-01 has 8 BASE + 3 AA, including the unchanged 黛玉 identity and seven new
  candidates. Each has inspection, filters and a fixed opening. Neither adds
  new engine characters, ownership, actual booster acquisition or profile fields.
- **Recorded local verification:** 446 Node tests, 9 Python tests and the 80-file
  public build pass; rechecked on 2026-09-24 before publication together with the
  forge fixture, wrangler preview/deploy dry runs and `git diff --cached --check`
  (two whitespace nits fixed in `e61d60a`). LZ and HL browser suites each pass 14 groups per engine in
  isolated Chromium/WebKit; [VALIDATION.md](VALIDATION.md) records scope and fixes.
  These results do not establish hosted behavior, physical-device acceptance or
  competitive balance.
- **Next bounded work:** finish the private conversation playtest; choose an LZ/HL
  rules/owned-copy/acquisition integration slice; conduct human balance review.
  The [persistent battle-table layout](BATTLE-LAYOUT-PLAN.md) remains planned.
  [Blockchain implementation](BLOCKCHAIN-IMPLEMENTATION-PLAN.md) is design work,
  not a deployed contract, mint or trusted inventory. Preserve journey-v2/v3,
  hashed/versioned module, account binding and backup-retention release gates.

On this Mac the main game uses **http://127.0.0.1:4177/** and the separate literary
preview server uses **http://127.0.0.1:4178/liaozhai.html** and
**http://127.0.0.1:4178/honglou.html**. The most recent recorded restart returned
HTTP 200; a future session must check that the processes are still running.
Preserve these browser origins and existing saves. See the fresh-checkout recipe
below for explicit branch selection, launch commands and repeatable checks.

## Local development after the release snapshot

### HL-01 local design preview · 2026-09-23

The owner selected **紅樓・風月入夢 / 海棠詩社** after the Liaozhai study and
asked to play together. `honglou.html`, `honglou.css`, `honglou.mjs` and
`honglou-cards.mjs` provide eight inspectable cards, three AA scenes and a
fixed 寶玉 BASE → 湘雲 BASE → 黛玉 AA opening. Source roles and separate
chapter 37/62 moments are explicit. 黛玉 keeps her existing identity and rules;
the seven other identities are preview candidates, absent from the engine.

Five original images supply eight BASE portraits plus three AA works. Exact
prompts, copied archive files and hashes are in [ART-HL01](ART-HL01.md); candidate
tradeoffs and future integration are in [EXPANSION-HL01](EXPANSION-HL01.md).
No profile, ownership, account, RNG or economic action enters this preview.
Its nine code/art paths are preview-only; the public build stays at 80 files.

After the Mac restart, main game 4177 and previews 4178 were restarted and
returned HTTP200. Native Safari opened `/honglou.html`. `npm run test:honglou`
defaults to 4178; set `GAME_URL` for another loopback server. Both Chromium and
WebKit pass 14 groups, including explicit modal keyboard traversal. All 446 Node tests and nine
Python tests pass. See [VALIDATION](VALIDATION.md#hl-01-literary-design-preview--2026-09-23).
No release, hosted migration or service-account change accompanied that preview
verification. Commit/push evidence belongs to the separate publication checkpoint.

The user's separate conversation play has completed **round 1**: 迎春＋0丹 versus
the previously sealed 寶玉＋3丹, leaving user 10 life / 12 pills and GM 12 life / 9 pills.
The private Sol scratch match/receipts retain the state; do not replay that round
or treat it as a saved game match. **Round 2 is awaiting the user's move; the GM's
publicly announced card is 薛寶釵 and its commitment remains sealed.** Preserve that
commitment rather than resealing or regenerating it. The user explicitly asked
that future hidden bids **and bid ranges** remain undisclosed. Do not inspect or
copy sealed state merely to prepare a handover, and keep scratch receipts outside
Git. No unrevealed value or range belongs here. The full four-round playtest is
still in progress; candidate balance and the final acquisition format remain open.

### LZ-01 local design preview · 2026-09-23

The owner selected **聊齋・燈下有靈** next and chose **詭美＋人情**. The complete
literary programme is recorded in [BOOSTER-SERIES](BOOSTER-SERIES.md) and M4.5 in
[ROADMAP](../ROADMAP.md). [EXPANSION-LZ01](EXPANSION-LZ01.md) records twelve
candidate characters, five stories, unchanged four-faction/deck constraints,
source anchors, tradeoffs, nineteen proposed printings and later integration.

`liaozhai.html` / `liaozhai.css` / `liaozhai.mjs` and `liaozhai-cards.mjs` form a
standalone preview served by `python3 tools/serve.py`. It has story/faction
filters, full card inspection, 小倩 BASE/AA and a fixed three-card opening with
skip/restart. On 2026-09-23 three 2×2 atlases plus one AA supplied thirteen
available illustrations and six special works were planned; all six are bound
now (19 of 19 printings), as the 2026-10-11 addenda below record. See [ART-LZ01](ART-LZ01.md)
for exact built-in imagegen prompts, mapping and hashes.

The preview imports no engine, account, profile or progression code; it reads
and writes no player storage and has no RNG, payment or card grant. LZ candidates
are absent from the game's 39-card roster. On 2026-09-23 all eight new preview
files/assets were in `hosting/preview-assets.json` only (fourteen paths since the
round-four addendum below) and the public build had 80 assets.
Gold purchases, owned copies, story integration and the **餘願** keyword are
explicit later tasks, not implemented rules. No deployment or service change.

**2026-10-11 addendum:** five of the six special works were generated and four
are bound in the preview (陳氏, 王六郎 AA; 畫皮之鬼 墨卷 INK; 聶小倩 天工 TR), keyed
by `${cardId}:${treatment}` in `LZ01_SPECIALS`. 嬰寧 AA was unbound after a
card-fit review, because the card's title and name cover 王子服; its file stays
in the tree unchanged but is in neither allowlist, and it is planned again
beside 陸判 INK, both with card-fit briefs. The LZ preview now has twelve paths
in `hosting/preview-assets.json` (four code, eight images), still none in the
public list. Provenance, including each file's embedded C2PA credential, is in
[ART-LZ01](ART-LZ01.md#provenance--special-printings--2026-10-11).

**2026-10-11 round-three addendum:** 陸判 墨卷 INK (`lz01-006-ink1`) is now bound
as `assets/lz01/lupan-ink.png`, round three candidate 3 of 3 from the
strike-only prompt, after five earlier candidates were rejected because their
red marks read as letters or numerals. It passed the card-fit check in the
dialog at 1440 and 390 in Chromium and WebKit. Six special works are bound, and
the preview shows eighteen of the nineteen printings; the rendered count is
「12 款本畫＋6 款特別畫作先行（異畫 3、墨卷 2、天工 1）；嬰寧異畫仍在規劃中。」. The
three 嬰寧 AA candidates from its card-fit brief were reviewed and none was
selected: each puts 王子服's feet below the card-fit line, and one also shows the
excluded blossom in his hand. The slot stays planned, `yingning-aa.png` stays
unbound in the tree, and its brief records all three hashes and reasons. The LZ
preview now has thirteen paths in `hosting/preview-assets.json` (four code, nine
images), still none in the public list. The 4196 loopback server was restarted
from this worktree to reread the allowlist.

**2026-10-11 round-four addendum:** 嬰寧 異畫 AA (`lz01-004-aa1`) is bound again,
as `assets/lz01/yingning-aa2.png`: round four candidate 2 of 3 from a prompt that
puts 王子服 on a raised path with his feet above 52% of the image height and both
hands open and empty. It passed the card-fit check in the hero and the dialog at
1440 and 390 in Chromium and WebKit (his feet at about 50.5%, about 96 image px
above the title). All seven special works are bound, `LZ01_PLANNED_SPECIALS` is
empty, and the preview shows all 19 of 19 printings; the rendered count is
「12 款本畫＋7 款特別畫作先行（異畫 4、墨卷 2、天工 1）。」. The unbound first file,
`yingning-aa.png`, was removed from the tree in the same commit (its bytes stay
in Git history at `3c07dfe` and in the private archive); its provenance block
is kept and marked superseded. The content test now also fails if the
ART-LZ01 hash table names a file that is not in `assets/lz01/`. The LZ preview
now has fourteen paths in `hosting/preview-assets.json` (four code, ten
images), still none in the public list. The 4196 loopback server was restarted
from this worktree to reread the allowlist. Physical phones, native Safari and
the owner's art review remain open.

Use `GAME_URL=http://127.0.0.1:4178 npm run test:liaozhai` (or the server's actual
loopback URL) for isolated Chromium/WebKit preview checks. `npm test` includes
the content/dependency boundary checks. During this session the original game
continues at **4177**, and a separate preview server runs at **4178**; the preview
return link preserves the 4177 game origin. A future fresh launch can use 4177
for both. Completed verification belongs in [VALIDATION](VALIDATION.md).

### Prior local implementation

The latest [map-piece prototype](MAP-PIECE-PROTOTYPE.md) adds a carved jade cursor,
interruptible movement through authored route nodes and a separate paged **路程**
module. Arrival keeps the map visible; press the piece again or **查看此境** to
inspect. `map-piece.mjs`/`map-piece.css` are replaceable CSS/SVG presentation;
professional studio artwork is planned. Cursor state is transient and changes
no gameplay or save schema. The source allowlist now contains **80 files**.

The latest local navigation pass turns destinations and dialogs into viewport
scenes with explicit module tabs and list pages. `viewport.mjs` owns transient
module/page/focus state and measured capacity; `scene-adapters.mjs` restructures
collections, decks, accounts, battles and saved pack receipts;
`scene-dialogs.mjs` restructures existing dialog content. Presentation modules
own lobby/world/market/quest markup. Their CSS loads after the earlier styles.
See [NAVIGATION.md](NAVIGATION.md) for integration and verification boundaries.
That viewport checkpoint's allowlist contained **73 files**, excluding generated
metadata. It had no profile schema change; the later campaign migration below
is separate. Use the current build manifest for the expanded asset count.

The 2026-09-22 navigation slice adds a five-destination game lobby, unified
cards/decks/codex hub, quest overlay and explicit encounter preparation with
return-to-deck and next/retry flows. See [NAVIGATION.md](NAVIGATION.md) for behavior,
code ownership and checks. That slice brought the source allowlist to 21 files; the
19-file count above describes the live v0.5.1 snapshot, not this local change.
That initial UI slice did not migrate services, schemas, accounts or save keys.

The 2026-09-22 [immersion work](IMMERSION.md) now includes a local 霧隱渡口 slice:
lantern/mist arrival and battle atmosphere, short skippable public-result reveals,
optional synthesized ambience/cues, persistent device preferences and read-only
exact-copy journals linked from rewards. `mist-gate-ui.mjs`, `mist-gate.css` and
`experience.mjs` brought the source allowlist to 24 files. Battle/economy rules
and profile schemas are unchanged. New detailed journal milestones, native
haptics, other realm treatments and gameplay experiments remain planned. See
[local evidence](VALIDATION.md#mist-gate-immersion--2026-09-22) and
[phone launch sequencing](MOBILE-RELEASE.md).

The same day's resource/clash follow-up adds shared jade life meters, twelve
pill capsules with bid/Fury preview, separate spending/impact/recovery beats and
soft round arrivals in every battle mode. `battle-ui.mjs`, `battle.css` and
`battle-presentation.mjs` brought that slice's allowlist to **27 files**. Presentation
reads accepted engine results; before-resource frames are transient, so resumed
reveals show saved final totals. See [scope](IMMERSION.md#life-pills-and-battle-transitions--2026-09-22)
and [checks](VALIDATION.md#life-pills-and-battle-transitions--2026-09-22).

## Playable local WX-01 and guarded saves

The owner chose 西遊記 first, then other series. [WX-01](EXPANSION-WX01.md)
records the 16-character/29-print local implementation, episode art direction,
three existing rarities, AA/LAA/INK/TR treatments and remaining release gates.
`atelier.html` is a standalone local visual preview with four Wukong treatments and a fixed pack
opening; it never reads or writes player saves, consumes coins or grants cards.
The atelier page/scripts remain preview-only. Its three Wukong images now also
serve real local AA/INK/TR printings, so those images are allowlisted game assets.
[ART-EXPANSION.md](ART-EXPANSION.md) records their original prompts.

Existing game cards now derive their bronze/silver-jade/gold frame and rarity
mark from `CARD_RARITIES` via `card-frames.css`. The local catalogue now has
**39 rules cards**: the unchanged original/classic 24 plus 15 candidate 西遊 cards.
WX-01 has **16 identities / 29 printings**, including an unchanged Wukong reprint.
Four new base atlases and ten special images make **14 new art files**; prompts
and mappings are in [ART-WX01.md](ART-WX01.md). Generation used the built-in image
tool; an underlying model identifier was not exposed.

The [rate specification](WX01-DROP-RATES.md) is implemented by `wx01-pack.mjs`:
300 earned coins / three new Lv.1 copies, twelve-pack dry protection, 神契匣 and
one 西行印 per pack. The ten-match weekly claim adds five 印. Exact AA/LAA/TR/INK
choices cost 20/40/100/200 印; the four Westward clears qualify for one AA choice,
including older cleared saves. Cosmetic LAA lobby display is owned-copy only,
has no combat effects and protects the displayed UID from sale until unset.

`printing-catalogue.mjs` binds each print to one rules card; `card-presentation.mjs`
resolves art. Old copies receive `legacy/<cardId>`, not a new WX-01 edition.
`progression.mjs` and `wx01-state.mjs` commit exact grant receipts; a pending
receipt blocks new pack/choice grants and is resumed after reload. Reveals do
not draw, pay or grant. Legacy packs keep their frozen card pools/order and six
RNG calls; the NPC market and existing opponent deck generation stay legacy-only.

Profile **v5**, collection **v2**, uses **`shanhai.profile.v5`**, battle v5 and
recovery v5 keys. `profile-store.mjs` preserves v4/v3/v2 source keys, validates old
canonical copies and current records, and rejects damaged/unsupported data
without replacing it with a starter. Exact UIDs, XP, decks and vault history
survive. Pending `cardPrints` preserve the participating copies' saved artwork.
The existing profile lock name stays shared for stale-tab coordination.

The cloud source accepts **v1/profile-v3** and **v2/profile-v4** unchanged on
validation and upgrades only on explicit restore. **v3/profile-v5** adds
campaign/activity state; v2/v3 retain the 10,000 owned/vault-copy and 4 MiB bounds.
An active activity run blocks cloud upload/replacement, including its supply
phase without a pending battle. Browser writes can
still fail from quota. Core grants preflight count; the store checks final bytes
and persistence before an opening is treated as accepted.

**No release or hosted migration occurred.** `JOURNEY_V2_ENABLED` and
`JOURNEY_V3_ENABLED` remain false/absent until the respective additive
[v2](../supabase/migrations/20260922210000_wx01_journey_v2.sql) and
[v3](../supabase/migrations/20260923000000_campaign_journey_v3.sql) migrations
are separately applied and verified. A future release needs a coherent hashed/
versioned client module graph, compatible Worker/client rollout and hosted
old/new backup and binding-retention evidence. The public site's existing v1
limits (2,000 copies / 512 KiB) remain the deployed baseline.

Use [WX01 rules](../tests/wx01-cards.test.mjs),
[sampler/model equivalence](../tests/wx01-pack.test.mjs),
[grant/migration/receipt](../tests/wx01-progression.test.mjs),
[profile-store](../tests/profile-store.test.mjs) and
[cloud snapshot](../tests/cloud-save.test.mjs) tests for relevant local checks.
Completed local checks are recorded at the end of this document; they do not
establish hosted behavior.

## Playable local campaign and activity

The approved [campaign/activity expansion](CAMPAIGN-AND-EVENTS.md) adds six
eight-stage continuation volumes after `west-spirit-mountain`: **48 new + 18 old
= 66 encounters**. First clears bank eight BASE companions, six WX-01 tickets,
a separate final AA choice and the title 聽見萬聲. Per-node mastery accumulates
win / finish with 6 life / finish with 2 pills across wins. Original stages,
rewards and the four-stage Westward AA entitlement stay unchanged.

火焰山 unlocks after Mist Gate and offers owned or supplied legal decks at base
combat levels. Three saved seeds determine hands and three saved loot seeds
determine accepted outcomes. Wins carry resources into recovery (+2 life,
pills at least 8), then one +4 life/pill supply; both full allows no-op continue.
Only actually played owned UIDs get XP (12 win, 8 loss/draw); loaners mint and
train nothing. Frozen UIDs remain protected between stages. First clear banks
牛魔王 BASE; weekly clears 1/3 each bank a ticket; five lifetime clears award
借得東風. A run spanning Monday settles its start-week prizes before rollover.

`campaign-content.mjs`, `activity-content.mjs`, `expansion-state.mjs` and
`progression.mjs` separate authored content, strict saved state and transactions.
The 256-entry pending grant ledger keeps earned BASE/AA deliveries until claimed.
`kind: reward` receipts cost zero and do not alter pack counters; `kind: ticket`
uses the unchanged WX pool/dry counter, costs zero coins and earns one seal/task.
Existing paid, box and choice receipts remain valid. Core count/counter guards
and store byte/quota checks precede accepted UI results.

Focused domain/persistence checks cover full budget, fixed seeds, pity,
duplicate claims, exact XP, capacity, reload and Monday rollover. A 200-run
mirrored-public-AI loaner probe cleared **16/200** (stage wins 122/200, 56/122,
16/56); it is tuning evidence, not a human clear-rate forecast. Completed local
Chromium/WebKit acceptance is recorded in [VALIDATION.md](VALIDATION.md#campaign-and-fire-mountain--2026-09-22).
Human balance, physical devices and hosted rollout remain open. Advanced
difficulty, new event art, seasonal rules and real PvP/ranked remain future work.

## What actually runs

The 2026-09-22 [story/mode expansion](STORIES-AND-MODES.md) adds three original
illustrated maps, twelve encounters and weekly quests. That checkpoint had four
volumes/18 encounters, with independent chapter branches after Mist Gate. Daily
and weekly activities share a journal; AI arena/practice are playable, real PvP
and ranked remain explicitly deferred. `stories.mjs`, `stories.css` and three
maps bring the source allowlist to **32 files**.

That slice added an optional weekly object to profile v3; old local saves and old v1 backups
remain supported without retroactive quest progress. It made no database migration or
service change. WX-01 introduced v4; the campaign now upgrades local profiles
to v5 as described above.
A future release must update the client and account
Worker validator together: live v0.5.1 rejects the new fields/story IDs. Recheck
hosted old/new backup acceptance and binding retention; local fixture tests are
not hosted evidence. All historical release information below remains unchanged.

```mermaid
flowchart LR
  Player[Browser player] --> Assets[Cloudflare static game assets]
  Player --> Local[Browser local save]
  Player -->|same-origin account API| Worker[Cloudflare account Worker]
  Worker --> Auth[Supabase Auth]
  Worker -->|player-authenticated RPC| Backups[(Supabase private journey backups)]
  Auth --> SMTP[Resend SMTP]
  SMTP --> Inbox[Player inbox]
  Git[GitHub + Actions] -->|manual release| Assets
  Git -->|manual release| Worker
```

| Service | Current role and boundary |
| --- | --- |
| GitHub | Source and CI (GitHub currently lists `cambridgetcg/mythseal` as public; whether it stays public is the owner's decision — see [AGENTS.md](../AGENTS.md)). Actions tests/builds; it does **not** deploy the site. No public GitHub release is required for a web deployment. |
| Cloudflare | `mythseal` serves allowlisted assets and `/api/*`; `mythseal-www` handles canonical redirects. Existing OAuth can deploy Workers but its DNS API probe returned 403. |
| Supabase | **Mythseal** organization (Pro since 2026-12-09); `mythseal-dev`, ref `puiuevggytoxyyearkcq`, London `eu-west-2`. Despite its name, it backs the public website's real accounts/backups. **2026-12-09:** on Pro, resumed after the 2026-12-04 pause and upgraded to Postgres 17.12.0.002; staging `mythseal-staging` (ref `rhmteqszqzufendlqxtu`) moved to its own Free organization (Decision 7 (a)); see [Current state](#current-state--2026-12-09). |
| Resend | `auth.mythseal.com` verified in `eu-west-1`; Supabase sends as `Mythseal <login@auth.mythseal.com>` using a domain-restricted sending key. Tracking is off. Owner-enabled receiving is preserved, but no incoming-mail game feature exists. |
| Pinata | Owner JWT file-read access verified. No artwork upload, pin/restore proof or upload permission test yet. |
| Hyperdrive / R2 | Hyperdrive list was accessible with no configurations. R2 returned service-not-enabled. Neither is needed for current private backups. |
| Blockchain | Base Sepolia chain ID 84532 read verified. `contracts/` has a local ERC-721 toolkit test fixture only; no signer, deployed game contract, funded wallet or mint. |
| Mobile | Capacitor config/development packages exist; no native iOS/Android projects, signing or store releases. |
| Other clouds | Vercel/Fly identities were available, but no Mythseal resources were created there. AWS identity was unverified. They are not required by the current application. |

Current backups use Supabase's authenticated REST/RPC path, **not Hyperdrive or
a service-role Worker credential**. The future economy design in
[BACKEND-STACK.md](BACKEND-STACK.md) is a different trust boundary. Stack, NFT,
mobile and content design documents contain dated proposals; use this handover,
source configuration and current connection/release records for operational state.

## Code ownership map

| Area | Entry points | Preserve |
| --- | --- | --- |
| Battle rules and card catalogue | [engine.mjs](../engine.mjs), [DESIGN.md](DESIGN.md) | Pure rules, injectable randomness, no AI access to hidden player moves |
| Local economy and travel | [progression.mjs](../progression.mjs), [PROGRESSION.md](PROGRESSION.md) | Daily rollover, single settlement, migration compatibility |
| Campaign and activity | [campaign-content.mjs](../campaign-content.mjs), [activity-content.mjs](../activity-content.mjs), [expansion-state.mjs](../expansion-state.mjs), [scope](CAMPAIGN-AND-EVENTS.md) | Old 18 clears/rewards, fixed seeds, start-week accounting, frozen UIDs and pending grants |
| Exact card copies and decks | [collection.mjs](../collection.mjs), [BACKPACK.md](BACKPACK.md) | UID, XP/history, locks, saved-deck references and sale/buyback continuity |
| Screens and interaction | [app.mjs](../app.mjs), `adventure-ui.mjs`, `backpack-ui.mjs`, `account-ui.mjs`, [nav-stack.mjs](../nav-stack.mjs) (Back model, D1) | Dependency-free browser runtime and current guest saves; Back closes one layer and never settles or writes ([NAVIGATION](NAVIGATION.md#back-model--2026-10-12)) |
| Cloud journeys | [account-client.mjs](../account-client.mjs), [cloud-save.mjs](../cloud-save.mjs), [ACCOUNTS.md](ACCOUNTS.md) | Explicit choices, stale-account/profile protection and local recovery copy |
| Account API and database | [server/account-api.mjs](../server/account-api.mjs), [server contract](../server/README.md), [migrations](../supabase/migrations/) | Verified identity, origin checks, rate limits, private RPCs and monotonic revisions |
| Assets and deployment | [public-assets.json](../hosting/public-assets.json), [build.mjs](../tools/build.mjs), [HOSTING.md](HOSTING.md) | Only approved files enter `dist`; public manifest matches deployed source |
| Art and future editions | [ART.md](ART.md), [ART-CLASSICS.md](ART-CLASSICS.md), [content pipeline](CONTENT-RELEASE-PIPELINE.md) | Original assets/provenance, stable character IDs, no art regeneration during CI |

The public API is documented in [server/README.md](../server/README.md). Browser
calls use same-origin JSON; tokens stay in HttpOnly cookies. Do not introduce
browser-side Supabase SDK/session storage to duplicate this adapter.

## Start a fresh checkout

Use **Node 22+** (CI uses 22; this Mac was checked on 24), npm, Python **3.9+**, Git and an authorized GitHub account.
`npm ci` installs pinned development tooling, including optional platform
binaries; do not omit development or optional dependencies. It does not install
Foundry, Docker, Playwright browsers, Xcode or Android toolchains.

```sh
gh repo clone cambridgetcg/mythseal -- --branch main
cd mythseal
git status --short
git switch -c agent/your-task
npm ci
npm test
python3 -m unittest discover -s tests -p '*_test.py'
npm run build
python3 tools/serve.py --port 4177
```

The explicit branch flag selects `main`, which now includes the game-lobby
development checkpoint. On machines using the Sol access wrapper, use
`sol access run github -- repo clone cambridgetcg/mythseal -- --branch main`
when cloning, and resolve the local `mythseal` checkout path (`git rev-parse --show-toplevel`)
rather than assuming a fixed directory.
For an existing clone, inspect its branch and dirty work before fetching/switching;
do not reset or overwrite another agent's work to follow this recipe.

**Recorded GitHub access gotcha on shared-account hosts:** `gh`'s shared active
account may not be `cambridgetcg`, so plain `git push` (or authenticated `gh`
writes) can fail with permission errors.
Use `sol access run github -- <gh args>` for `gh` commands, and for `git` itself
pass a one-off credential helper that supplies the `cambridgetcg` token from
`gh auth token -u cambridgetcg` rather than switching the shared active account.

The last command serves guest play and allowlisted literary previews on loopback,
normally port **4177**. It does
not implement `/api/*`. Development responses use `Cache-Control: no-store`
and send current file bytes instead of modification-time 304 responses, so
unversioned modules stay fresh across edits. If a tab cached files from an older
server, use a hard reload once: **Command–Option–R in macOS Safari**, or
**Command–Shift–R in Chrome**. Do not clear site data or local journey saves.
The September 22 Safari 18.6 background-only incident resolved with the correct
hard reload at the same origin; visible existing progress returned without a
reset or migration. The exact cached-module failure was not observed. Chrome and
Safari keep separate browser-local journeys; starting fresh in one does not erase
the other's save. See [the recovery evidence](VALIDATION.md#local-safari-preview-recovery--2026-09-22).
Restart the server when changing its Python code or either public/preview asset allowlist.
Offline work and mocked account UI work need no cloud
credentials. On the existing Mac, first resolve the workspace path and inspect
the branch/diff; do not overwrite another agent's uncommitted work.

For this Mac's two-server arrangement, keep the 4177 game process and launch the
preview process in another terminal with `python3 tools/serve.py --port 4178`.
The Python launcher tries subsequent ports if the requested port is occupied;
use its printed URL rather than assuming that a launch acquired the requested
port. The literary pages do not access player storage. Their 4178 return links
lead back to the 4177 game origin.

With that preview server running, reproduce both isolated literary suites:

```sh
GAME_URL=http://127.0.0.1:4178 npm run test:liaozhai
GAME_URL=http://127.0.0.1:4178 npm run test:honglou
```

For a fresh single-server launch, use `GAME_URL=http://127.0.0.1:4177` in both
commands instead. Each script runs Chromium then WebKit. `npm ci` installs
Playwright tooling but not its browser engines: use an installed Chrome via
`CHROME_PATH` where needed and install the pinned runtimes with
`npx --no-install playwright install chromium webkit` on a new machine.
The ignored local `test-results/webkit-runtime` is detected when present; it is
not included in a clone. These are synthetic-profile browser checks, not a use
of the owner's Safari journey or a test of production login.

For service work, consult [CONNECTIONS.md](CONNECTIONS.md) and select the exact
Mythseal project before touching migrations or settings. Other Supabase projects
and the separate existing Pro organization belong to unrelated work.

| Credential or setting | Owner-controlled location / fresh-machine action |
| --- | --- |
| GitHub / Cloudflare developer access | Existing owner CLI sessions; another machine needs its own authorized login. Never copy browser cookies or put tokens in a handoff. |
| Supabase management access | Owner CLI native credential storage, macOS Keychain on this Mac; `npm run connect`, choice `1`, runs the official interactive flow. |
| Resend developer access | CLI profile `mythseal`, macOS Keychain on this Mac; connection helper choice `4` logs in, `5` performs a read-only check. This helper's Resend login requires macOS. |
| Project selection, DB password, Pinata JWT | Ignored root `.env.local`, mode `0600`; names/placeholders in [.env.example](../.env.example). Use choice `2` for Pinata's hidden entry. A clone does not carry these values or `supabase/.temp` linking. |
| Worker runtime binding | Only `SUPABASE_PUBLISHABLE_KEY`; normal project URL/origin/OTP flag are in [wrangler.jsonc](../wrangler.jsonc). No management token, DB password, SMTP key or service-role key belongs in the Worker. |
| SMTP sending key | Configured in Supabase; ignored mode-0600 local recovery record on the owner Mac. Routine client/Worker work does not need this key or a new key. |

`npm run connections:check` inspects installed tooling locally;
`npm run connections:check -- --live` makes read-only service checks. Read each
service's status: command success only means the report ran. It sends no email
and does not prove SMTP delivery, Pinata writes, database migrations or billing.
Do not rerun project/domain/key provisioning simply because a fresh clone lacks
local receipts.

## Local account Worker preview

A fresh clone now has a tracked preview configuration and launcher:

```sh
npm ci
npm run preview -- --dry-run
npm run preview
# Open http://127.0.0.1:8791
```

`tools/preview.mjs` builds the allowlisted assets and runs project-local Wrangler
4.136.1 using `hosting/wrangler.preview.jsonc`. It has no production routes or
account ID, binds only loopback, and defaults `OTP_ENABLED=false`. Guest play and
fixture-based account UI tests need no credentials. Static asset changes need a
rebuild/restart; Worker source uses Wrangler's watcher. State is under ignored
`.runtime/preview/state`. Stop with Ctrl+C.

For separately authorized real-account integration, put **only** the selected
project's `SUPABASE_PUBLISHABLE_KEY` in ignored `hosting/.dev.vars`, mode `0600`.
Use one unquoted line `SUPABASE_PUBLISHABLE_KEY=sb_publishable_…` (replace the
placeholder privately); comments and blank lines are allowed. The helper rejects
other assignments, duplicate keys, alternate dotenv syntax, symlinks and
non-private files. It passes only that file to Wrangler, clears inherited
credentials/hooks and prevents automatic loading of root `.env.local`. Do not
copy database, SMTP or management credentials into preview bindings.

This configuration still names **hosted** Supabase, whose `mythseal-dev` project
serves real accounts. A local Worker is not an isolated database. Keep OTP off for
ordinary UI work. A real-mail test needs a separately reviewed local configuration
and the owner's own address; this launcher does not offer an OTP-enabling flag.
Use exactly `http://127.0.0.1:8791`; other origins fail the origin guard. Local saves
remain separate from the live website, and insecure-cookie handling is limited
to loopback.

In a second terminal, run the existing browser suite with pinned Playwright:

```sh
GAME_URL=http://127.0.0.1:8791 npm run test:browser
```

The macOS scripts use installed Google Chrome. Elsewhere set `CHROME_PATH` or run
`npx --no-install playwright install chromium`. Account tests intercept fixture
APIs, so they do not verify hosted login or send real email. The older manual
`.runtime/dev/wrangler.jsonc` recipe is no longer required by a fresh clone.

## Checks matched to the change

| Work | Smallest relevant existing checks |
| --- | --- |
| Rules / local saves / card copies | `node --test tests/engine.test.mjs tests/progression.test.mjs tests/collection.test.mjs tests/profile-store.test.mjs` |
| WX-01 rules / collation / grants | `node --test tests/wx01-cards.test.mjs tests/wx01-pack.test.mjs tests/wx01-progression.test.mjs`; analytical checks in `tests/wx01-drop-model.test.mjs` |
| Campaign / activity / rewards | `node --test tests/campaign-content.test.mjs tests/activity-engine.test.mjs tests/expansion-progression.test.mjs tests/profile-store.test.mjs` |
| Literary preview content / isolation | `node --test tests/liaozhai-content.test.mjs tests/honglou-content.test.mjs`; both suites above with explicit `GAME_URL` on the Python server |
| Battle table / battle UI (Q0, PR #5) | `node --test tests/battle-table-view.test.mjs tests/viewport.test.mjs`; `GAME_URL=… npm run test:battle-table`; `tools/battle-presentation-smoke.mjs` and `npm run test:viewport`. `tools/battle-measure.mjs` is a measurement receipt, not a pass/fail test |
| Back model / history entries (D1) | `node --test tests/nav-stack.test.mjs tests/hosting.test.mjs`; `GAME_URL=… npm run test:back` (Chrome with the Pixel 7 descriptor, then WebKit with the iPhone 15 descriptor); `tools/navigation-smoke.mjs` for in-app close and return paths |
| First-battle teaching (D3) | `node --test tests/battle-teaching.test.mjs tests/battle-table-view.test.mjs tests/nav-stack.test.mjs tests/viewport.test.mjs`; `GAME_URL=… npm run test:coach` (Chrome with the Pixel 7 descriptor, then WebKit with the iPhone 15 descriptor), with `npm run test:battle-table` and `npm run test:back` for the table and Back around it |
| First-visit hints, 詞彙, header resources (T1) | `node --test tests/first-visit.test.mjs tests/glossary.test.mjs tests/hosting.test.mjs tests/native-build.test.mjs`; `GAME_URL=… npm run test:guide` (Chrome as a Pixel 7, then WebKit as an iPhone 15), with `BASELINE_URL` serving `main`'s checkout and `NATIVE_URL` serving `npm run build:native`'s `dist/` for the full set; `npm run test:coach` for the rules-first route |
| Mobile shell / safe areas / touch (N1) | `node --test tests/mobile-shell.test.mjs`; `GAME_URL=… npm run test:shell` (Chromium as a Pixel 7, then WebKit as an iPhone 15); `npm run test:viewport` and `npm run test:expansion` for scene layout. Desktop changes need a before/after screenshot comparison; emulation is not a physical-phone check |
| Local commands / profile fence (Q1, PR #10) | `node --test tests/command-ledger.test.mjs tests/local-commands.test.mjs tests/profile-fence.test.mjs tests/profile-store.test.mjs tests/cloud-save.test.mjs tests/account-client.test.mjs tests/hosting.test.mjs`; `GAME_URL=… npm run test:commands` (Chromium, then WebKit); `tools/backpack-smoke.mjs` for the card page, `tools/account-smoke.mjs` for cloud and local recovery restore, and `tools/profile-recovery-smoke.mjs` for startup recovery and locked pack races |
| Save durability: export, file import, save status, persistence (D2) | `node --test tests/save-durability.test.mjs tests/profile-store.test.mjs tests/profile-fence.test.mjs tests/hosting.test.mjs`; `GAME_URL=… npm run test:saves` (Chromium, then WebKit); `tools/account-smoke.mjs` for cloud and local recovery restore, which share `store.restore` |
| Account controller / snapshot / API | `node --test tests/account-client.test.mjs tests/cloud-save.test.mjs tests/account-api.test.mjs` |
| Connection helper | `npm run test:connections` |
| Public boundary / build | `node --test tests/hosting.test.mjs`; `npm run build`; pinned Wrangler `deploy --dry-run` |
| Database migration | `bash tools/test-backup-sql.sh` against a **fresh disposable loopback** PostgreSQL database named `mythseal_test`; needs `psql`, role-creation privileges and privately supplied `TEST_DATABASE_URL` |
| Contract toolkit | `npm run test:contracts`, with separately installed Foundry 1.7.1; local EVM only |
| Browser flows | Existing smoke scripts listed in [README checks](../README.md#checks), with pinned Playwright, an installed browser and a running local server; set `GAME_URL` explicitly |

The SQL harness refuses remote databases and an existing Auth schema. Recreate
only its disposable local database between full harness runs; never aim its
bootstrap/reset at `mythseal-dev`. Production has `20260921210000` and
`20260921210100` applied; staging has all seven files up to `20261212000000`
(2026-12-04). The per-file state, including the six `20261213*` files, is in
[supabase/README.md](../supabase/README.md#migrations).

The last release CI passed; the preceding connection-update CI recorded **177
Node tests and eight Python tests**. CI also covers PostgreSQL races, Forge,
syntax, build and Worker dry runs. Browser and mailbox results are separate:
owner-confirmed local mailbox login, generated-code public HTTPS sign-in/session/
logout and fixture cleanup passed. A mailbox-delivered public-browser flow and
physical cross-device restoration remain useful next verification tasks. See
[VALIDATION.md](VALIDATION.md) for exact scopes and timestamps.

`tools/live-account-check.mjs` creates/deletes synthetic users and writes test
backups; it is **not** a read-only connection probe. It needs elevated local
administration access and explicit scope for that integration test. Ignored
`.runtime` scripts and `test-results` receipts from the original setup do not
exist in a fresh clone and must not be dependencies of a new agent's workflow.

## Release and recovery

Follow [HOSTING.md](HOSTING.md), including preservation of the existing
publishable-key binding. `npm run deploy -- --dry-run` checks both bundles
without hosted identity or binding calls. A real `npm run deploy` requires a
clean checkout, verifies the intended Cloudflare account and existing binding
metadata, then uses explicit `--keep-vars` on the apex Worker. Hosted retention
and account readiness still need verification after the next authorized release. Never deploy the repository root or introduce administration credentials
to solve a missing runtime binding.

For WX-01, first resolve the versioned-module and hosted journey-v2 gates above;
do not enable the Worker flag merely because a local build passes. Then
commit reviewed source, check exact-source CI, build from that clean commit,
deploy the required Worker(s), then verify the live release manifest, account
readiness and relevant behavior. Record source SHA/tag, Worker version IDs and
evidence in HOSTING/VALIDATION. A successful push, build or dry run is not a
deployment; a successful deployment command is not a successful player login.

`npm run verify:hosting` compares the **entire local `dist/release.json`, including
Git SHA**, with the live site. For a read-only check after documentation-only
commits, build/verify in a separate checkout of the actual deployed tag rather
than expecting current `main` metadata to match. Do not redeploy merely to make a
comparison green.

Cloudflare rollback affects the selected Worker, not Supabase data, SMTP, another
Worker or chain transactions. The v0.5.0 apex version closes public OTP while
retaining journeys; record actual rollback/readiness if that is needed. Database
recovery and authoritative-game recovery are separate future operations, not a
reason to replay or reverse the existing migrations casually.

## Invariants and joining with another agent

- Preserve `shanhai.*` storage keys, legacy data and per-copy identity/history.
  A stale tab, rejected cloud restore or failed command must not overwrite a
  newer journey. Restore keeps a local recovery copy.
- Since Q1 (branch `q1/local-commands`, merged by PR #10), a v5 profile may carry an optional,
  device-local `commands` ledger ([LOCAL-COMMANDS](LOCAL-COMMANDS.md)): only
  `commitCommand` and restore may change it, backups never contain it, and a v5
  build from before Q1 refuses a save that has one, so release Q1 no later than
  the first public v5 build.
- Since Q1, every writer under `PROFILE_LOCK` goes through the fenced lock
  in `profile-fence.mjs`: `localStorage` is only eventually consistent between
  tabs, so the next lock holder waits for a digest the previous one recorded in
  IndexedDB ([LOCAL-COMMANDS §10.1](LOCAL-COMMANDS.md#101-read-after-write-fence-added-after-review)).
  Commands and restore hold it strictly and refuse rather than decide on bytes
  the fence cannot prove current; `transact` and the playtest supply page wait
  briefly and then write as before. While IndexedDB refuses fence writes (a
  full disk), every such write waits its 0.5 s, page loads included, once the
  record is `writing` or once a lenient write has changed the profile since the
  fence last recorded it; a strict refusal on a `writing` record asks for space
  rather than a reload. A
  writer that bypasses the fence (a devtools edit, or a pre-fence v5 build such
  as `8afbabc` on the same origin) makes upgrades refuse only once its bytes
  reach that tab; before then an upgrade can decide on older bytes and
  overwrite it, as before the fence. Never serve a pre-fence v5 build on an
  origin that has served Q1.
- Since D2 (branch `d2/save-durability`), cloud restore, local recovery and the
  file import share one strict restore (`restoreLocalProfile` →
  `store.restore`); a new restore path must use it rather than write the
  profile itself. The device-local `shanhai.saves.v1` record (backup time,
  persistence answer, prompts, restore offer) is never journey data: keep it out
  of the profile, exports, backups and the recovery-originals export.
- Keep private-backup writes revision-checked. **`PT409` is intentional**;
  replacing it with SQLSTATE `40001` caused PostgREST transaction retries.
  Ownership comes from `auth.uid()`; the account header only guards stale tabs.
- Keep six-digit OTP templates for both confirmation and magic-link email,
  ten-minute expiry and the server cookie/origin/rate-limit boundaries. Never
  auto-upload a journey as part of login.
- Use one writer per artifact. Assign a bounded roadmap packet, its files,
  acceptance criteria and reviewer before parallel editing. In separate
  branches/worktrees, coordinate migrations and shared integration files.
- Preserve existing authorization within its scope. Paid upgrades, native/store
  release, production minting and collaborator invitations are not authorized by
  the handover request; resolve those when a concrete future task needs them.

Close a task with a short durable handoff, not a raw conversation dump:

```text
Task / roadmap packet:
Branch and source commit:
Changed files and resulting behavior:
Checks actually run, result and scope (local / CI / hosted / browser):
Deployed? Exact tag/source/Worker version if yes:
Migration or service changes, plus recovery implications:
Open issue / next small task:
Credential or permission prerequisite (names only; never values):
```

Use [ROADMAP.md](../ROADMAP.md) for the next bounded tasks. Keep operational
discoveries here or in the specific service/release document, update dated
evidence when rechecked, and keep player data and credentials out of Git.


### Local WX-01 verification receipt · 2026-09-22

- `npm test`: 311 Node tests pass, including 100,000 seeded runtime/model pack comparisons.
- Python discovery: 9 tests pass. Allowlisted build: 60 public files; atelier page/scripts, docs, tests and SQL remain excluded.
- Existing nine browser flows pass with current-version fixtures and explicit legacy migration coverage. New WX-01 presentation: 11 groups each in isolated Chrome/WebKit at 360/390/1440. Recovery and real native-lock two-tab races: 5 groups per browser.
- `tools/test-backup-sql.sh` passed v1/v2 ownership, independent revisions, size bounds, tombstones and concurrent CAS races in a disposable loopback PostgreSQL cluster; it was stopped and removed. No live database or hosted mutation was performed.
- Visual inspection included market, AA/LAA/INK receipt, Leader chooser, lobby, preparation, clash and recovery. Browser evidence is local generated output in ignored `test-results/`; it is not native iOS/Android or real Safari profile verification.
- Built-in art outputs/prompts are recorded in [ART-WX01](ART-WX01.md). New full-resolution PNGs total about 40 MiB; transfer-size optimization remains before a mobile/hosted rollout.
- No deployment, live SQL migration or user-save editing occurred. The account capability and coherent-module release gates above remain open.


### WX-01 boxes and local supply · 2026-09-22

`buyWX01Box` offers 12/24 sequential packs for 3,600/7,200 coins, with 36/72 copies
and 12/24 seals. `kind: box` receipts retain the existing fields and add ordered
`packs: [{mode,cards}]`; `cards` is the exact flattened list and `mode` is `box`.
Both local and cloud validators check every group, matching UID/order, amount,
rarity floor and special-mode contents. Existing single and choice receipts
remain valid. Profile4/cloud2 stay unchanged; hosted rollout gates stay open.

`pack-opening` advances saved packs and finishes with a grouped whole-box overview.
A reload resumes the overview. Acknowledgement remains separate from the grant.
The local supply page `playtest.html` plus `playtest-supply.mjs` and
`playtest-supply-ui.mjs` are in the preview allowlist only. They require a loopback
origin, an existing save and native Web Locks; a click commits +10,000 coins and
optional literal `wx01.playtestGift: wx01-box-20260922` in one profile write.
The flag is absent on ordinary journeys. Nothing is granted automatically.

Relevant tests: `tests/wx01-box.test.mjs`, `tests/playtest-supply.test.mjs`,
cloud/pack controller regressions, and `tools/wx01-box-smoke.mjs` (Chrome/WebKit).


Box follow-up verification: `npm test` passed **336 tests**; Python passed **9**.
The new box suite and existing single-pack presentation suite passed in both
isolated Chrome and WebKit. The box suite covers both quantities at 360/390/1440,
last-row/footer visibility, sequential reveals, quota/capacity failures, native
Web Lock races and synthetic supply claims. Native Safari confirmed the requested
supply in the existing journey and displayed both market options. No box was
purchased in the owner's journey during verification. The build still contains
60 public files; all three supply files stay preview-only. No deployment occurred.

### Same-character inheritance · local, 2026-09-22

The owner chose EXP inheritance with special-art protection. In **藏卡 → 我的戰卡
→ one copy's 同行記 → 同名傳承**, each explicitly selected same-`cardId` base
copy contributes 80 plus its existing EXP. The target may have any treatment,
retains its exact identity/history and caps at the existing Lv.5 / 700 EXP.
Specials, locked cards, all saved decks, pending battle cards, reward receipts
and displayed Leader materials are protected. Pending/receipt targets are also
blocked. Partial overflow is disclosed; wholly unnecessary donors are refused.

`inheritance.mjs` owns pure previews, protections and immutable consumption;
`inheritance-ui.mjs`/`inheritance.css` own selection, confirmation and result.
`app.mjs` commits under the shared native Web Lock with a fresh quote, only
shows success after storage accepts it, invalidates stale previews and allows
cancellation while queued for the lock. The target's XP changes and the chosen
materials leave ownership permanently, without merchant buyback. There are no
new saved fields, schema versions, service calls or migrations.

Verification: **359 Node tests**, **9 Python tests**, 63 allowlisted public files;
the existing backpack browser suite passed six groups. New inheritance browser
acceptance passed nine groups in each isolated Chrome/WebKit engine at
360/390/1440, including AA/TR identity, overflow, protected materials,
preview/cancel, competing tabs, quota refusal/retry, lock-wait cancellation,
unavailable-lock refusal and reload. Screenshots were visually reviewed.
`npm run test:inheritance` reproduces the new browser checks. User card data
was not consumed or modified during testing. Local source only; public v0.5.1
and the existing hosted account/module rollout gates remain unchanged.

### Character stacks and ink codex · local, 2026-09-22

The backpack now defaults to character stacks. `collection-display.mjs` groups
owned copies without changing identity, training preference or deck selection.
Stacks show total copies, distinct printings, level ranges and protections;
filters separately report matching counts. Open one to browse its exact UIDs
and owned-print tabs, or choose **逐張查看** for the original flat layout.
The deck editor still renders exact copies. Returning from a stack restores
the previous list position and keyboard focus. Expanded phone pages omit the
duplicate global header, and selects have explicit 44px touch height.

`codex-ui.mjs`/`codex.css` add stable character numbers, chapter completion,
all/collected/missing filters, and a grayscale **未逢** treatment. Hover, focus
and missing-card details retain the grayscale. Names, lore and rules remain
readable. Collected status derives from owned plus merchant-held copies;
owned quantities exclude the vault. This is character discovery, not a new
permanent printing-unlock ledger. Opening a page grants nothing and all display
preferences are transient. No schema, save-key, economy, artwork or service
changes accompany the layout. The allowlist now contains 66 public files.

Local verification: 377 Node tests and 9 Python tests pass. The new
`npm run test:collection-display` suite covers isolated Chrome/WebKit at
360/390/1440, exact grouped identities/printing counts, readonly save bytes,
filters, deck drafts, focus/scroll restoration and monochrome details. Existing
backpack, navigation and classics browser checks pass. The new display suite
passed **10 groups per engine**, including a second-tab acquisition that recolours
an already-open missing-card detail and updates progress with zero observer
writes. Inheritance (9 groups) and WX-01 presentation (11 groups) regressions
also passed in Chrome. The first WX-01 attempt stalled during Chrome context
creation before game navigation; a fresh isolated retry passed, with both logs
retained. Screenshots were inspected in both engines. No real player data was
edited and no deployment occurred.
