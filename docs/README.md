# 萬象契 · Mythseal documentation library

Every file in `docs/` has one row below, grouped by subject, with a status from
the vocabulary that follows. The documents own the details; this index only
helps you find the right one. It does not change release state.

Last organized **2026-10-11** against `main` at `8afbabc`: 40 other Markdown
documents, one JSON snapshot and the archived `history/` folder. On
`q4/content-registry`, the two LZ-01 rows were later brought up to `main`'s PR #8
merge (`daf18ed`). On `q1/local-commands`, after `main` `b40c4d2` was merged in
(`b527dc3`), the index gained rows for the release plan and the Q1 contract (42
other Markdown documents) and its Q0, Q1 and Q4 qualifiers were brought up to
the merges of PRs #5 and #9 and to PR #10, which merges that branch. On
2026-10-13, on `docs/v060-integration` from `main` `0281798`, the rows for the
release plan, the validation log, the handover, the roadmap, navigation, the
battle table, the local-commands contract, the mobile plan, accounts and
hosting were brought up to D1, N1, D2 and D3 (PRs #11, #12, #14 and #15); the
document count is unchanged. On 2026-10-20, on `art/own-reference-policy` from
`main` `3f3d351`, the art provenance rows gained the onboarding record and the
reference-image principle. On 2026-10-21, on `research/onboarding-i18n` from
`main` `3f3d351`, the Habby and Supercell onboarding benchmarks and the i18n plan
gained rows, and later that day the playtest record (O7). On 2026-12-07, on
`docs/supabase-config-context` from `main` `269ecd6`, the accounts and
operations rows were brought up to the 2026-12-04 deploy, the paused production
project and the review and configuration-check PR set, and rows were added for
the production restore runbook, the staging runbook, the Phase T gates, the
v0.7.0 store checklist, the guarded rollback files and the read-only probe.
On 2026-12-10, on `docs/build-wave1-status` from `main` `8bff1bf`, rows were
added for the Stage engine and the Stage v1.0 plan, the i18n row was
brought up to the shell catalogue and the store scope (PR #99), and the Phase T
row was brought up to its merge (PR #102); the release plan, store checklist,
game design, Steam release and content pipeline rows gained a dated clause for
that day's edits. Later on 2026-12-10, on `docs/design-status-104-106` from
`main` `77873a8`, the game design, Stage engine and Phase T rows gained a
clause for PRs #104–#106. Later again, on `docs/design-status-107-109` from
`main` `5e82b62`, the game design row gained a clause for PRs #107–#109 and the
Trading Post screen row was brought up to its merge (PR #109). On
`docs/public-hygiene-and-stale-labels` (merged with `main` `6bcbb78`), the
remaining 15 unindexed documents in `docs/` gained rows, the retired
collectible prototypes and Base Sepolia runbook were marked `retired`, and
stale `v0.5.1`/paused/branch-only status lines were updated. On 2026-12-26, on
`ai/names-20261226`, the game design, trading-route and benchmarks rows and the
retired-research section gained the owner's for-profit decision.

## Status vocabulary

| Status | Meaning |
| --- | --- |
| `current` | Describes how `main` behaves or how a procedure works now. It does not certify that a live service is healthy today. |
| `mixed` | Current behavior alongside dated proposals or superseded details in one document. Its own status lines, or its row here, say which parts are current. |
| `preview` | A standalone local design preview. It does not read saves, grant cards or ship publicly. |
| `proposal · date` | A dated design, plan or recommendation. It is not evidence that anything was built, provisioned or deployed. |
| `record · date` | Dated evidence, receipts or provenance. True as of its date; recheck it before relying on it now. |
| `retired · date` | A superseded or retired direction, kept for understanding. It is not a work queue. |

**Live** means the behavior is in the public release (currently client `0.6.1`
on Supabase Pro with `JOURNEY_V3_ENABLED` on and L1 fixed; see
[HOSTING.md](HOSTING.md) for the exact deployed revision). Rows written before
2026-12-04 used it for v0.5.1.
**Main only** means it is in `main` source ahead of the deployed release.
[HOSTING.md](HOSTING.md) owns which version is actually live; a merge, push or
documentation change deploys nothing.
Where `main` has moved past a live-era document, for example to a newer save or
backup format, its row says so and names the document that owns the newer
contract.

## Find an answer quickly

| Question | Go to |
| --- | --- |
| Where do I start? | [AGENTS.md](../AGENTS.md), then the [handover](HANDOVER.md) |
| How do I set up and contribute? | [CONTRIBUTING.md](../CONTRIBUTING.md) and [Start a fresh checkout](HANDOVER.md#start-a-fresh-checkout) |
| Which checks fit my change? | [Checks matched to the change](HANDOVER.md#checks-matched-to-the-change) |
| What should I work on next? | [Next tasks for separate agents](../ROADMAP.md#next-tasks-suitable-for-separate-agents) and the [experience quality track](../ROADMAP.md#experience-quality-track) |
| Is Mythseal commercial, and what is still undecided about that? | [Game direction](../ROADMAP.md#freely-chosen-game-direction): for profit, the owner, 2026-12-26 |
| What is deployed? | [HOSTING.md](HOSTING.md) release receipts |
| How did production come back from the 2026-12-04 pause, and what is left? | [PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md), then the [handover's current state](HANDOVER.md#current-state--2026-12-09) |
| What does staging still need? | [STAGING-RUNBOOK.md](STAGING-RUNBOOK.md) |
| What did the 2026-12-07 fix set change in the account contract? | [ACCOUNTS · fix set](ACCOUNTS.md#account-changes-in-the-2026-12-07-fix-set) |
| What is the v0.7.0+ design for mechanics, economy, UI, animation and assets, and what is still undecided? | [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) (consolidation, 2026-12-09, updated 2026-12-10 for build wave 1): v0.7.0 scope, status per design, conflicts and the owner's open decisions |
| What would the next release involve? | [RELEASE-NEXT.md](RELEASE-NEXT.md), the proposed v0.6.0 plan |
| What did D1, N1, D2 and D3 change? | Back: [NAVIGATION · Back model](NAVIGATION.md#back-model--2026-10-12) (D1). Phone shell: [NAVIGATION · Mobile shell](NAVIGATION.md#mobile-shell) and the [M5.1 checklist](MOBILE-RELEASE.md#m51-phone-checklist) (N1). Saves: [LOCAL-COMMANDS §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12) (D2). First battle: [BATTLE-LAYOUT-PLAN](BATTLE-LAYOUT-PLAN.md#first-battle-teaching--2026-10-12) (D3). Their merge and release state: the [v0.6.0 integration checkpoint](HANDOVER.md#v060-integration-checkpoint--2026-10-13-local-only) |
| Which checks actually ran, and on what? | [VALIDATION.md](VALIDATION.md) |
| Which save and backup formats does `main` use? | [Guarded saves](HANDOVER.md#playable-local-wx-01-and-guarded-saves) and the [save and settlement contract](CAMPAIGN-AND-EVENTS.md#save-and-settlement-contract) |
| Who owns which source file? | [Code ownership map](HANDOVER.md#code-ownership-map) |
| May a generator be given a reference image? | Only Mythseal's own committed art: [ART.md · Reference images](ART.md#reference-images--2026-10-20) |
| Which languages, in what order, and how? | [I18N-PLAN](I18N-PLAN.md), a proposal (M4.7) with the owner's answers in its §9 |
| What do Habby and Supercell do in a first session? | [BENCHMARKS-HABBY-SUPERCELL](BENCHMARKS-HABBY-SUPERCELL.md) |
| How do I write down a playtest? | [PLAYTEST-RECORD](PLAYTEST-RECORD.md), the form behind D3's exit and M4's acceptance |

## Start here

**2026-10-15 browser-review correction (round 2):** the newer
[checkpoint](HANDOVER.md#browser-review-checkpoint--2026-10-15-round-2-local-only),
[validation](VALIDATION.md#browser-compatibility-correction--2026-10-15-round-2),
[entity/modal audit](LOCAL-COMMANDS.md#entity-guards-after-browser-review--2026-10-15-round-2)
and [navigation note](NAVIGATION.md#browser-compatibility-correction--2026-10-15-round-2)
supersede the first-pass F1 whole-profile and recovery-marker claims below.

**2026-10-15 local review corrections:** the
[checkpoint](HANDOVER.md#review-fix-checkpoint--2026-10-15-local-only),
[validation](VALIDATION.md#cross-model-review-fixes--2026-10-15),
[modal audit and save corrections](LOCAL-COMMANDS.md#review-corrections-and-modal-audit--2026-10-15),
[navigation corrections](NAVIGATION.md#review-corrections--2026-10-15) and
[B3 runbook](RELEASE-NEXT.md#phase-b--owner-gate-and-hosted-database) record
uncommitted fixes from `998b614`. Earlier dated records stay as written;
this is not a deployed-release receipt.

| Document | What it covers | Status |
| --- | --- | --- |
| [Project overview](../README.md) | Play, run locally, feature summary, browser checks and the project map | `mixed` · its save notes describe profile v3/v4; `main` uses v5 |
| [Working instructions](../AGENTS.md) | Repository conventions, authority limits and what every agent must preserve | `current` |
| [Development group](DEV-GROUP.md) | How the agent seats share tasks, decide, review and merge, and what stays with the owner | `current` · approved by the owner 2026-12-11 |
| [Contributing](../CONTRIBUTING.md) | Setup, module boundaries, proportionate checks and what stays out of Git | `current` |
| [Agent handover](HANDOVER.md) | Architecture, infrastructure and access map, fresh checkout, checks, release and the handoff template | `current`, with dated checkpoints; its Q0, Q4 and Q1 checkpoints were written on their branches, and their status lines now record the merges (PRs #5 and #9, and PR #10 for Q1). Its N1, D1, D2 and D3 checkpoints were written on their branches too; the [v0.6.0 integration checkpoint](HANDOVER.md#v060-integration-checkpoint--2026-10-13-local-only) (2026-10-13) records all four merged (PRs #11, #12, #14, #15) and supersedes the D2 and D3 checkpoints' "not merged" lines |
| [Roadmap](../ROADMAP.md) | Shipped baseline, Q0–Q6 experience track, M1–M7 phases and bounded tasks with acceptance criteria | `mixed`; its Q0, Q1 and Q4 statuses record the merges (PRs #5 and #9, and PR #10 for Q1); Q1's contract awaits owner review, and Q4's exit is not met (registry and audit done). Its D1, N1, D2 and D3 status lines record PRs #11, #12, #14 and #15 (local only, not deployed); D3's exit, an owner playtest, is pending |
| [Pull request template](../.github/pull_request_template.md) | The problem, validation and save/ownership/platform impact each PR states | `current` |
| [Studio governance charter](STUDIO-GOVERNANCE.md) | Four-pod exclusive write zones, shared-file protocol and historical 2026-12-03 council ballots | `record · 2026-12-02`; coordination record only per Decision 32 (approval needs the owner's dated words); `v0.6.2`/Ring labels retired (C31) |

**Q0, Q4 and Q1 have merged, and so have D1, N1, D2 and D3.** The battle
table merged into `main` in PR #5 (`bca9ab4`), the content registry in PR #9
(`b40c4d2`), and the local-commands work by PR #10 (`7712a7b`); then the Back
model in PR #11 (`335d2b7`), the mobile shell in PR #12 (`e785b27`), save
durability in PR #14 (`a7bda4b`) and first-battle teaching in PR #15
(`0281798`). No deployment of any of them is recorded. The status lines in
the handover, the roadmap, the battle-table plan, the experience modules and
the local-commands contract say so. The validation log's dated Q0, Q4 and Q1
entries were written before those merges and are left as written; its
[Q1 integration entry](VALIDATION.md#q1-integration-with-main--2026-10-11)
notes this. Its LZ-01 special-printings entry was likewise written before PR #8
(`daf18ed`) merged that branch, and still says "not merged". The handover's
note that documentation-navigation PR #2 "remains independent" also predates
this index.

## Game rules and systems

| Document | What it covers | Status |
| --- | --- | --- |
| [Battle rules and prototype choices](DESIGN.md) | Four-round combat, hidden information, original-game ambiguities, atlas order, same-character inheritance | `current` · live, plus main-only additions |
| [Local progression and economy](PROGRESSION.md) | Travel, daily and weekly tasks, packs, NPC market and save migration (中文) | `current` · live, plus main-only additions; its save section is the live v3 format (`main`: v5) |
| [Backpack, card copies and decks](BACKPACK.md) | Per-copy UID, XP and history, locks, three decks, sale and buyback (中文) | `current` copy and deck rules · live since v0.4; its save shape is live collection v1, while `main` uses collection v2 with `printId` ([WX-01](EXPANSION-WX01.md), [handover](HANDOVER.md#playable-local-wx-01-and-guarded-saves)) |
| [Classical characters](CHARACTERS.md) | The twelve v0.3 classical cards: atlas positions, factions and roles (中文) | `current` · live since v0.3 |
| [Story volumes and modes](STORIES-AND-MODES.md) | The four-volume, 18-encounter slice, modes available now and the online-mode roadmap | `record · 2026-09-22` · main only; the longer campaign it plans has since been implemented ([CAMPAIGN-AND-EVENTS](CAMPAIGN-AND-EVENTS.md)) |
| [Campaign and activity](CAMPAIGN-AND-EVENTS.md) | 48 further campaign battles (66 encounters in all), 火焰山三連戰, rewards and the save/settlement contract | `current` · live in `v0.6.1` |
| [WX-01 西行・萬象初章](EXPANSION-WX01.md) | 15 new rules cards, 29 printings, cosmetic 領契 prints, the booster and the v4 save (`main` is now v5; see [CAMPAIGN-AND-EVENTS](CAMPAIGN-AND-EVENTS.md#save-and-settlement-contract)) | `current` · live in `v0.6.1` |
| [WX-01 drop rates](WX01-DROP-RATES.md) | Pack odds, rarity floor, twelve-pack pity, box opening and the analytical model | `current` · live in `v0.6.1` |
| [Per-card XP, leveling and trade state](CARD-PROGRESSION-AND-TRADING-STATE.md) | Card Passport (`同行記`) buckets, battle XP formula, eight ribbons, bond and Realm Obedience sync | `mixed · 2026-12-03`, updated `2026-12-10` (C16): offline Passport fields live in `v0.6.1`; trade-state rules (`×1.5` XP, bond, Realm Obedience) deferred under Decision 17 (c), server matches off (`SERVER_MATCHES_ENABLED`) |

## Interface and game feel

| Document | What it covers | Status |
| --- | --- | --- |
| [Game lobby and navigation](NAVIGATION.md) | Five destinations, return paths, the encounter loop, viewport scenes and checks; the [Back model](NAVIGATION.md#back-model--2026-10-12) (D1: Back closes one layer, state-only history entries), the [mobile shell](NAVIGATION.md#mobile-shell) (N1: safe areas, no focus zoom, narrow widths, landscape dock) and the lobby's [save notices](NAVIGATION.md#save-notices-on-the-lobby--2026-10-12-d2) (D2); T1's [two rules routes](NAVIGATION.md#the-rules-dialogs-two-routes--t1-2026-10-21) | `current` · live in `v0.6.1`: D1 (PR #11), N1 (PR #12), D2 (PR #14) and T1 (PR #18) are merged and live |
| [Battle table visibility](BATTLE-LAYOUT-PLAN.md) | Q0's single battle table: the 2026-09-23 plan and the 2026-10-10/11 implementation record; D3's [first-battle teaching](BATTLE-LAYOUT-PLAN.md#first-battle-teaching--2026-10-12) (planning hint, four coach marks, attack formula, reveal tip) | `current` · live in `v0.6.1`: Q0 (PR #5), D3 (PR #15) and T1's rules-first change (PR #18) are merged and live; Decision 13 (b) submits v0.7.0 without the phone playtest |
| [Gentle first guardian · O1](GENTLE-GUARDIAN-O1.md) | 緩渡: in the player's first battle at 霧隱渡口, 守渡弈者 commits at most 2 pills a round, disclosed before play; why a round-1-only cap fails; the style held for the whole battle; disclosure copy with 简中 and English drafts; tests, seeded simulation tables (`tools/guardian-sim.mjs`), owner questions and the review round 1 and 2 logs | `current` (spec `2026-10-21`, updated `2026-12-10`): merged in PR #21, live in `v0.6.1`, and accepted under Decision 33 (a); the six owner questions (§10) remain open |
| [Immersion and game feel](IMMERSION.md) | Creative direction; Mist Gate and the life, pill and clash presentation; further ideas to playtest | `mixed` · 2026-09-22 (baseline live in `v0.6.1`; later Path A+ work sits in `sanctuary-stage.mjs`) |
| [Map-piece prototype](MAP-PIECE-PROTOTYPE.md) | 青玉行旅棋 map movement, comfort boundaries and the studio handoff; placeholder art | `current` · live in `v0.6.1`; 2026-09-23 |
| [The Stage (`/stage.html`)](STAGE-ENGINE.md) | The separate PixiJS page: its web-only scope and the store-build exclusions (Decision 1 (a)), the sandbox that writes only `mythseal-stage-sandbox-v1` (Decision 2 (a)), classic rules with the opt-in 漸丹·五選四 lab toggle (Decision 19 (a)), 執令者 as the player and 執卷人 as its guide (Decision 30 (b)), its tests, strict CSP, art and safe areas | `current` · first written 2026-12-03, updated 2026-12-09 for the owner's decisions, built on `main` by PRs #99 and #101 (merged 2026-12-10); PR #105 (merged the same day) linked its art to [ART-STAGE](ART-STAGE.md), removed three preview-study depth maps, and added WebGL teardown, with teardown and strict-CSP checks in the browser test. Not deployed: mythseal.com still serves the earlier Stage from `250d17d`, which writes the real save |
| [First-visit hints and glossary · T1](TUTORIAL-T1.md) | Implementation spec for tutorial packet T1: the rules-first fix (a first visit's 知其道，入其局 leads to 霧隱渡口, not 自由切磋), eight 初見 hints for newcomers that replace existing lines instead of adding height, a 20-term 詞彙 glossary as the rules dialog's second module, tappable header resources, the device-local `shanhai.guide.v1` record, the test plan, the owner's open questions and a critique log of the two reviews | `current` (spec `2026-10-20`, updated `2026-12-10`): merged in PR #18, live in `v0.6.1`, and accepted under Decision 33 (a); remaining copy points await owner review (§8) |
| [Shell localization contract](L10N-SHELL-CONTRACT.md) | `i18n.mjs` shell catalogue (`zh-Hant`/`en`/`zh-Hans`), device-local `shanhai.locale.v1`, frozen save-identity localization, and `LOCALE_SCOPE` web-preview vs `zh-Hant`-only store builds (Decision 27 (b)) | `current` · live on web in `v0.6.1`; store scope (`LOCALE_SCOPE = 'store'`) and web preview labels merged in PR #99 (`main` only, not deployed) |
| [Cultural materials and cosmetics contract](ART-CULTURAL-MATERIALS-CONTRACT.md) | `cultural-materials.mjs` playmat/sleeve catalogue, shipped-set filter (`SHIPPED_COSMETIC_SETS`, Decision 31 (a)), Fire Mountain unlock and payload budget guard | `current` · live in `v0.6.1`; shipped-set hiding and v5 Fire Mountain unlocks merged in PR #100 (`main` only, not deployed) |
| [萬象集市 · the T0 Trading Post screen](TRADING-POST-SCREEN.md) | The player's Trading Post dialog inside 市集 (web only for v0.7.0: ios omitted by the owner's Decision 36 / Apple 2.5.19 and android by the owner's 2026-12-11 "Yes, Android too (Recommended)", returning to each store app with its own review once open — iPhone in 0.7.1; offline native omitted under Invariant I8): server cards and 集市金幣, the starter roster, the daily claim (100 coins and 3 cards), browsing, listing, cancelling and buying; the web entry hidden until GET account reports `accountFeatures.tradingPost` (owner, 2026-12-10); the signed-out, not-open, too-new, region and review states; carriers, idempotency, polling, the lazy payload, no wallet or seal UI; what is later | `current` · 2026-12-10, on `main` since PR #109 (merged 2026-12-10), store exclusion on `main` in PR #136 (`a46ce16`, merged 2026-12-14), not deployed; production's configuration gives `tradingPost: false`, so the web entry stays hidden |

## Literary sets and previews

| Document | What it covers | Status |
| --- | --- | --- |
| [LZ-01 聊齋・燈下有靈](EXPANSION-LZ01.md) | Twelve-character candidate design and the `/liaozhai.html` preview | `preview` · 2026-09-23, updated 2026-10-11 (all 19 printings bound; merged in PR #8, `daf18ed`) |
| [HL-01 紅樓・風月入夢](EXPANSION-HL01.md) | Eight-card 海棠詩社 design and the `/honglou.html` preview | `preview` · 2026-09-23 |
| [Literary booster programme](BOOSTER-SERIES.md) | Pack types, editorial direction and first stat sketches for literary sets (中文) | `proposal · 2026-09-23` |

## Experience quality track

[ROADMAP](../ROADMAP.md#experience-quality-track) owns priority and status for Q0–Q6.

| Document | What it covers | Status |
| --- | --- | --- |
| [Experience lessons](EXPERIENCE-LESSONS.md) | Lessons from the RXSG restoration, turned into player-facing decisions | `proposal · 2026-09-29`, written before the 2026-12-26 [for-profit decision](../ROADMAP.md#freely-chosen-game-direction) |
| [Experience modules](EXPERIENCE-MODULES.md) | Proposed Q0–Q6 module contracts, existing seams and infrastructure | `proposal · 2026-09-29`; Q0 since implemented and merged (PR #5; see the battle table above); Q1 implemented for one command, with [LOCAL-COMMANDS](LOCAL-COMMANDS.md) as its contract (merged by PR #10); Q4's content registry and audit implemented as tooling only (`tools/content-registry.mjs`, `npm run audit:content`, never served; merged in PR #9), with its [registry states](EXPERIENCE-MODULES.md#q4-registry-states) |
| [Local commands · Q1 contract](LOCAL-COMMANDS.md) | One previewed command with a receipt (the card page's 修練升級), the device-local `commands` ledger in the v5 profile, the IndexedDB fence for every writer under the profile lock, and the release rules: ship Q1 in or before the first public v5 release and never serve a pre-fence v5 build after it. Its [§19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12) owns D2's file import (v5 and v0.5.1 exports, through the strict fenced restore) and save safety (`persist()`, `shanhai.saves.v1`, backup prompts, the restore offer) | `proposal · 2026-10-11` · main only; implemented for one command (its [§18](LOCAL-COMMANDS.md#18-implementation-record-2026-10-11)) and merged by PR #10; §19 merged by PR #14 (`a7bda4b`); owner review of the contract requested before Q2/Q3 consumers |

## Accounts, operations and evidence

| Document | What it covers | Status |
| --- | --- | --- |
| [Accounts and private backups](ACCOUNTS.md) | 旅程閣 sign-in, backup contents, the session and storage boundary, and email setup | `current` · live in `v0.6.1` (snapshot v1 and v3 with `JOURNEY_V3_ENABLED` on since 2026-12-09; earlier rows below describe the v0.5.1 v1 baseline; exact deployed revision in [HOSTING.md](HOSTING.md)). Since Q1 (PR #10), cloud and local recovery restore require usable IndexedDB, and refuse on a full disk or while the fence says `writing`, where ACCOUNTS names only Web Locks; [LOCAL-COMMANDS §11](LOCAL-COMMANDS.md#11-profile-field-and-migration-impact) and [§15](LOCAL-COMMANDS.md#15-owner-decisions) own that rule. Its D2 note (live since `v0.6.1`) adds 匯入旅程備份 and the 上次備份 status line, with [LOCAL-COMMANDS §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12) as their owner; its [2026-12-07 section](ACCOUNTS.md#account-changes-in-the-2026-12-07-fix-set) lists the fix set's contract changes (merged PRs #84–#88, live in `v0.6.1` with controls flags off) |
| [Hosting, releases and rollback](HOSTING.md) | Public boundary, build and deploy procedure, rollback and exact deployment receipts | `current` procedure, with dated receipts; its "19 runtime files" is the v0.5.1 count (`main`'s allowlist has 90 at `0281798`: 80 before Q1, 83 after it, then D1, D2 and D3 add seven files); its [current state](HOSTING.md#current-state--2026-12-09) (2026-12-09: `250d17d` live, Supabase on Pro, L1 fixed), production settings record, credentials and the new ops tools are `current` |
| [Next release plan · v0.6.0](RELEASE-NEXT.md) | The proposed v0.6.0: scope (Q1, then D1, N1, D2 and D3), release gates, ordered checklist, data safety, staging options, rollback, payload budget and owner decisions | `proposal · 2026-10-11`, revised for Q1 the same day and for D1–D3 on 2026-10-13 (candidate: `main` at or after `0281798`, plus the release PR; hosted CI blocked by an Actions budget); nothing in it is deployed, migrated or provisioned; overtaken on 2026-12-07 by the 2026-12-04 deploy and the restore runbook, with B3 and §8 updated to the owner route and the real rollback files; on 2026-12-10, §9, the §10 CI step, go/no-go item 3 (§11) and question 11 (§12) record Decision 14 (b): the budget gates first visits only (PR #100) |
| [Validation log](VALIDATION.md) | Which checks ran, when, on which commit and in which environment; mostly newest first, with two later appendices at the end | `record`, dated per entry; its Q0, Q4 and Q1 entries record checks on their branches before PRs #5 and #9 and PR #10 merged them, as its LZ-01 special-printings entry does before PR #8 (`daf18ed`), and its N1, D1, D2 and D3 entries before PRs #12, #11, #14 and #15. Its [v0.6.0 integration](VALIDATION.md#v060-integration--2026-10-13) entry (2026-10-13) records the builds, first-screen and browser checks at `main` `0281798`; on the branch `ios/first-flight` a newer [iOS first flight](VALIDATION.md#ios-first-flight--2026-10-20) entry (2026-10-20) records that branch's checks |
| [Playtest record](PLAYTEST-RECORD.md) | One form per tester, written by hand: time to first result, where they stopped or got lost, a reveal explained, the card that gained 歷練, playing again, a second session, device and build. Feeds D3's exit (at least three first-time players) and M4's acceptance; no telemetry, aliases only | `proposal · 2026-10-21` for the form (packet O7); each filled-in session is a `record` of its date; none yet |
| [Developer connections](CONNECTIONS.md) | Service identities, verified access, credential locations and remaining setup | `record · 2026-09-21`, rechecked 2026-09-22; a 2026-12-07 current-state note (production paused, staging created, CLI logouts) supersedes it where they differ |
| [Fresh-clone toolkit check](TOOLKIT.md) | One fresh clone's setup, access rechecks and local test receipts | `record · 2026-09-21`, updated 2026-09-22 |
| [Account API contract](../server/README.md) | Worker routes, cookies, bindings and the database access boundary | `current` |
| [Supabase developer setup](../supabase/README.md) | Both projects and their state, the hosted Auth settings, credentials and links (never linked), every migration with its state, naming rules and disposable SQL tests | `current` · state as of 2026-12-07 |
| [Production restore runbook](PRODUCTION-RESTORE-2026-12.md) | The owner's ordered steps to close agent access, upgrade to Pro, resume the paused production project, raise the Auth email limit, take and read back dumps, apply only v2 and v3, deploy the merged code with flags off, and turn v3 on to fix L1; the rollback to `e04e740`, and why not to v0.5.2 | `current` runbook · Parts A–C run by the owner on 2026-12-09 (L1 fixed; live revision in [HOSTING.md](HOSTING.md)); Part D remains ([HANDOVER](HANDOVER.md#current-state--2026-12-09)) |
| [Owner action cards · v0.7.0](OWNER-CARDS-V070.md) | Single-sitting owner-only cards ordered long-lead first: lock `main` protection, staging Hyperdrive + LG10 SQL + 24h G-T accounts, production G3/G4/G5 verification, and iOS v0.7.0 sign-offs & physical-iPhone G6 | `current` owner-prep runbook · 2026-12-11 (`DEV-GROUP.md` §Stays with the owner); zero hosted steps run by agents |
| [Staging runbook](STAGING-RUNBOOK.md) | Owner build sheet for `staging.mythseal.com`: what was created on 2026-12-04, OD3b, resume, migrations and probe, the allowlist hook, Auth settings, Vault key, Resend domain, secrets, deploys, the public and full smokes, the device matrix and a restore rehearsal | `current` runbook, first written 2026-12-04, updated 2026-12-07; staging Auth and Workers not yet configured |
| [Guarded down-migrations](../supabase/rollback/README.md) | One undo file per account migration from v2 on, each refusing while its tables hold rows; run order and `migration repair` | `current` · tested on local PostgreSQL only; never run on a hosted project |
| [Read-only catalogue probe](../supabase/probes/README.md) | `account_catalogue.sql`: which migrations' objects exist, privilege and RLS checks, counts; expected shapes per environment | `current` · tested on local PostgreSQL only; not yet run on a hosted project |
| [Phase T hosting and gates](PHASE-T-HOSTING-AND-GATES.md) | Trading Post hosting choice and PITR decision (LG9), the LG1–LG11 and G-T gate matrix, staging readiness table (§2b), the v0.7.0 trading rules (§2a), and the owner's Hyperdrive, promotion and G-T steps | `mixed` · 2026-12-03, updated 2026-12-07 for the ledger review fixes (branch `fix/ledger-trading-gates`; local Postgres 16 only) and updated 2026-12-09 for Decisions 3 (b), 4 (c) and 10 (a) (branch `feat/trading-rules-v070`, merged by PR #102 on 2026-12-10; local Postgres 17 only): T4, how players earn tradable cards, is answered by a daily claim, whose values the owner decided on 2026-12-10 (100 coins and 3 cards a day; updated that day on branch `feat/daily-claim-100-3`, merged by PR #106); a 24 h account age replaces the one-match rule; trading is held in the EU/EEA; wallet/seal and server-match routes have their own default-off flags; updated 2026-12-10 for Decisions 5 (a) and 8 (a) (branch `feat/trading-workers-hyperdrive`, merged by PR #107 on 2026-12-10): apex Cloudflare Worker (lazy trading import) + Hyperdrive + commit-ordered polling (`GET /api/v1/ledger/market/events?after=<cursor>`), daily backups only in T0, staging Hyperdrive setup steps, and `tools/staging-trading-gates.mjs` staging readiness table. Nothing in it is deployed |
| [v0.7.0 store compliance checklist](V070-STORE-COMPLIANCE-CHECKLIST.md) | Tier-0 invariants, backend and Trading Post gates, client and store items for the first App Store release | `proposal · 2026-12-03`; its LG1 box was reopened on 2026-12-07; §0, the store-build rules of Decisions 1 (a) and 27 (b), was added on 2026-12-09 (PR #99); corrected on 2026-12-10 for build wave 1 (the first-visit budget gate, shipped cosmetics only, Phase 1.5 not queued) and C16 (server XP/ribbons, offline AI Arena, deferred Card Passport trade rules); updated 2026-12-14 for the v0.7.0 萬象集市 store exclusion (Decision 36, PR #136) |
| [Cross-platform P2P trading design](CROSS-PLATFORM-TRADING.md) | T0 earned-only trading primitives (stalls, barter, friend codes, want board), social layer, anti-wash rules and 2026-12-09/11 trading rules | `mixed · 2026-12-02`, updated `2026-12-11` & `2026-12-14` (PR #122 `e9e27f1`, Decision 36): server code and `web` stalls-only screen on `main` (not deployed), store builds omit 萬象集市 for v0.7.0 (PR #136 `a46ce16`), SQL quarantined in `supabase/ledger-migrations/`; [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md) owns gates and hosting |
| [Market shell integration contract](MARKET-SHELL-INTEGRATION.md) | Preview-only `market-tab-adapter.mjs` 5-tab dock badge helper and surface-policy contract (`hosting/preview-assets.json`) | `proposal · 2026-12-02`, updated `2026-12-11` & `2026-12-14` (PR #122 `e9e27f1`) · preview only; the `v0.7.0` screen contract (on `main`, not deployed) is in [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md) |
| [Market beta and Android doctor runbook](MARKET-BETA-RUNBOOK.md) | Local Node market gateway (`startMarketBetaServer`), cosmetic profile loadout sync and `tools/android-release-doctor.mjs` checks | `mixed · 2026-12-03`, updated `2026-12-10`: Ring 1/Ring 2 and `v0.6.2` labels retired (C31); hosted v0.7.0 uses Workers + Hyperdrive + polling ([PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md)) |
| [90-day P2P economy and anti-wash report](MARKET-ECONOMY-REPORT.md) | Reproducible `tools/simulate-market-economy.mjs` runs, 5% fee sink and §0 rerun at the owner's 2026-12-10 daily claim (100 coins, 3 cards) | `record · 2026-12-02`, rerun `2026-12-10` (Decisions 4 and 18; PR #106) |
| [SEO and AI recommendation engine](SEO-ENGINE.md) | Structured data, `robots.txt`/`sitemap.xml`/`llms.txt` generation and verification checks | `current · 2026-12-09` · on `main` (`v0.6.1`), not all off-site steps run |
| [Distribution and indexing kit](DISTRIBUTION-KIT.md) | Owner-run off-site search console and directory submission checklists | `proposal · 2026-12-09` · manual owner steps |
| [Local contract toolkit](../contracts/README.md) | A local Forge ERC-721 fixture; not a deployed game contract | `current` · tooling only |

## Architecture and future designs

| Document | What it covers | Status |
| --- | --- | --- |
| [Technical plan](TECHNICAL-PLAN.md) | Selected architecture, the proposed authoritative design and the implementation order | `mixed` · decision record 2026-09-21 |
| [Game design for v0.7.0 and later](GAME-DESIGN-V070.md) | One consolidated view of the current designs for game mechanics, economy and trading, UI and navigation, animation and the Stage page, and assets, for v0.7.0 and later. Each design carries a status, a version target and an approval label, with a link to the doc that owns it. Also lists the conflicts between documents, stale documents and the owner's open decisions | `consolidation · 2026-12-09`; gathers existing designs and adds none; the owner chose its public placement on 2026-12-09. Updated 2026-12-10 for build wave 1 (PRs #99–#102, `main` `8bff1bf`, not deployed): §1, §3–§7 and §9–§11, plus §2's `on-main` and target definitions; the other sections and the appendices still describe `250d17d`. The daily claim's values (100 coins and 3 cards, decided by the owner on 2026-12-10) are recorded in its status note, §3 item 8, §5, C15 and Decision 4. Updated again on 2026-12-10 for PRs #104–#106 (`main` `77873a8`, not deployed): the iOS privacy manifest, the App Store draft and the iOS 16.2 minimum; the backfilled art records, ART-STAGE, C11 and the Stage teardown; the daily-claim values on main. Updated again on 2026-12-10 for PRs #107–#109 (`main` `5e82b62`, not deployed): the Trading Post on Workers + Hyperdrive with polling (LG9, C18, Decision 5); the Sanctuary's `flash()` under reduced motion and the single cosmetic picker (C7 in part, C13); 萬象集市 (§3 item 5), hidden until the Trading Post opens by the owner's choice of 2026-12-10; updated 2026-12-26 for the for-profit decision (OW10) |
| [Platform design: accounts, player data, hosting and platforms](PLATFORM-AUTH-DESIGN-2026-12.md) | Design of record for auth across web and iOS first, then Android and Steam: identity and linking rules, the web cookie and native envelope carriers, in-app deletion, step-up, AuthGuard rate limits, backup sync and the shelf, staging and production separation, costs, the migration of existing accounts, phases with acceptance gates, and the v0.7.0 Trading Post gates | `proposal · 2026-12-03`; the owner made it the design of record for auth on 2026-12-03 and put accounts and the Trading Post in v0.7.0. Built on `main` in PRs #65, #67–#73 and #76–#78; production has run main's Worker since 2026-12-04, with the new account routes not yet configured there, and no acceptance gate has run. [ACCOUNTS.md](ACCOUNTS.md) still owns how the live account slice behaves; its header (2026-12-07) records production paused, L1 live, staging in production's organization, and where the 2026-12-07 fix set departs from the body |
| [Stage v1.0 migration plan](STAGE-V1-PLAN.md) | An agent proposal to grow the Stage into the whole game: a doorway and shared saves (Phase 1.5), then campaign maps, Deck Forge and Binder, overlays and reduced motion, and the Stage replacing `index.html` by v1.0 | `proposal · 2026-12-02` by agents, largely superseded by the owner's 2026-12-09 decisions (1 (a), 2 (a), 15 (a), 19 (a), 20 (a), 30 (b)), which its status note lists; [STAGE-ENGINE](STAGE-ENGINE.md) describes the current Stage |
| [Server 同名傳承 design proposal](SERVER-INHERITANCE-DESIGN.md) | Agent-proposed `v0.7.x` Trading Post duplicate-card and 集市金幣 sink under Decision 16 (a): `inheritance.mjs` XP parity, split-invariant per-material coin fee model, terminal `'consumed'` Postgres custody, LG1/LG6 conservation invariants, and owner parameter table | `proposal · 2026-12-11` (`agent-proposed · awaiting owner approval`); nothing built, migrated, or deployed |
| [Backend stack and data boundaries](BACKEND-STACK.md) | The implemented account slice, plus the proposed authoritative economy, schema and cost model | `mixed` · sources checked 2026-09-21 |
| [iOS and Android release plan](MOBILE-RELEASE.md) | Native packaging route, store-policy notes and phases; native release is now optional. Its 2026-10-12 sections hold N1's [M5.1 phone checklist](MOBILE-RELEASE.md#m51-phone-checklist) (emulation results, physical phones open), D1's [native Back wiring](MOBILE-RELEASE.md#back-button-in-a-native-shell--2026-10-12) and D2's [browser-save durability](MOBILE-RELEASE.md#browser-save-durability-d2--2026-10-12) seam; on the branch `t1/first-visit-hints`, the checklist gains two T1 rows (hints and 詞彙 under VoiceOver and TalkBack) | `proposal · 2026-09-22`; policy research 2026-09-21; its "confirmed roadmap goals" line predates the optional framing in [AGENTS.md](../AGENTS.md) and the [roadmap](../ROADMAP.md). N1, D1 and D2 are merged (PRs #12, #11, #14), not deployed. Open PR #13's native projects and pipeline are not on `main`; the branch `ios/first-flight` merges them and records the iOS first flight (Mindicraft, Xcode Cloud first, native saves) in its 2026-10-20 note |
| [Mobile cloud pipeline design](superpowers/specs/2026-10-12-mobile-cloud-pipeline-design.md) | Cloud iOS/Android builds (GitHub Actions + fastlane), TestFlight/Play testing stages, offline guest build, runbook and field notes | `proposal · 2026-10-12`; owner-approved design, built on PR #13's branch; amended 2026-10-20 (Mindicraft publishes on Apple; Xcode Cloud first, Actions as backup) |
| [Mobile publishing runbook](MOBILE-PUBLISHING-RUNBOOK.md) | The standard publishing and review flow for any app, with Mythseal as the worked example | `current` for the pipeline (hybrid route since 2026-10-20); review sections fill in as Stage 2 runs |
| [Mobile field notes](MOBILE-FIELD-NOTES.md) | Dated evidence for every mobile run, console step and review, each with a "pay attention to" lesson | `record`, dated per entry |
| [iOS first flight](IOS-FIRST-FLIGHT.md) | Every change on the `ios/first-flight` branch (PR #13 merged and fixed for Mindicraft, Xcode Cloud and native saves), its reason and the ladder rung it reached | `record · 2026-10-20` · merged into `main` (PR #17) |
| [iOS v0.7.0 App Store submission packet](IOS-APP-STORE-V070.md) | Draft App Store Connect App Privacy answers (matching `PrivacyInfo.xcprivacy`), Age Rating answers (earned-only WX-01 random items, Decision 9 a no age question), OD9(b) fixed-code App Review notes without secrets, and store-build screenshot plan | `proposal · 2026-12-10` · draft for owner and OD6f counsel review; not submitted |
| [iOS native auth spike](IOS-NATIVE-AUTH-SPIKE.md) | Phase 5 iOS simulator spike for `MythsealSession` Keychain plugin and native envelope transport | `record · 2026-12-03` · pre-cutover spike report |
| [Android release pipeline](ANDROID-RELEASE.md) | Zero-static-secrets Android release route (`.github/workflows/android-release.yml`, Keychain signing via `tools/android-key.swift`, offline AAB guard, keyless GCP WIF Play preflight) and rungs proved | `current · 2026-12-01` · PR #29 (`v0.6.0`) |
| [Steam release pipeline](STEAM-RELEASE.md) | Electron desktop shell, offline `mythseal://app` policy, Steam Auto-Cloud save roots, cross-OS depot parity checks, SteamPipe VDFs and `.github/workflows/steam.yml` runbook | `current` for pipeline and desktop shell (`steam/first-flight`, 2026-12-01); Steamworks Partner registration and upload not yet run. Updated 2026-12-09 and 2026-12-10 for PR #99: the depot checks refuse any Stage file or a non-store `i18n.mjs`, and the desktop shell refuses Stage URLs |
| [Steam desktop platform auth readiness](STEAM-PLATFORM-AUTH-READINESS.md) | Empirical Electron 45.5.0 platform auth check against OD16 and desktop shell `/stage.html` exclusion check | `record · 2026-12-03` · Stage exclusion superseded into hard store-build rules by PR #99 (Decision 1 (a)) |
| [Content release pipeline](CONTENT-RELEASE-PIPELINE.md) | Art versions, animation budget and compatible release manifests (中文) | `proposal · 2026-09-21`; its §2 has a 2026-10-20 note on reference images and onboarding art and a 2026-12-10 note on the owner's 2026-12-09 art decisions (11 (a), 12 (b), 21 (c), 22 (b), 24 (a), 25 (c), 26 (b)), and its §3 a 2026-12-10 note on the first-visit budget gate (Decision 14 (b), PR #100) that holds the current budget figures |
| [Multi-language plan](I18N-PLAN.md) | Languages, with the Habby/Supercell language tables as reference, string catalogue, locale selection, `<html lang>`, fonts, per-locale layout budgets, stable save identities, translation pipeline (Claude drafts with provenance; the owner reviews), store localization, phases L0–L3 then languages by popularity, costs, risks and owner decisions (中文) | `proposal · 2026-10-21`; its §9 answered by the owner the same day (first wave English and 簡中; agent's picks marked); not in v0.6.0. Partly implemented since: the 100-key shell catalogue in `i18n.mjs` (繁/EN/简) is live on the web, and since PR #99 (merged 2026-12-10, not deployed) store builds set `LOCALE_SCOPE` to `'store'` (繁體中文 only, no picker, a saved preference ignored) while the web labels English and 简体中文 as previews (Decision 27 (b)); its own 2026-12-10 note and [L10N-SHELL-CONTRACT](L10N-SHELL-CONTRACT.md) §4 record it |

## Retired collectible research

Collectible commercialization stopped being a delivery objective on 2026-09-23
([ROADMAP](../ROADMAP.md#retired-collectible-launch-phases)). These documents
explain the earlier thinking, and the dated 2026-10-21 trading-route proposal
reopens the investigation; none is an instruction to mint or sell. On 2026-12-26
the owner decided that Mythseal is for profit
([ROADMAP](../ROADMAP.md#freely-chosen-game-direction)). He did not say whether
collectible issuance returns, so these documents keep their status until he does.

| Document | What it covers | Status |
| --- | --- | --- |
| [Limited cards and on-chain identity](BLOCKCHAIN-DESIGN.md) | Draft supply caps, per-copy XP and transfer semantics (中文) | `retired · 2026-09-23`; draft dated 2026-09-21 |
| [NFT, wallet and archive stack](NFT-STACK.md) | Base Sepolia, ERC-721 and IPFS candidate stack (中文) | `retired · 2026-09-23`; research dated 2026-09-21 |
| [Blockchain implementation plan](BLOCKCHAIN-IMPLEMENTATION-PLAN.md) | Base recommendation and contract packets; superseded that evening by the retirement | `retired · 2026-09-23` |
| [Collectible Phase 1 prototype](COLLECTIBLE-PHASE1.md) | Local ERC-721 contract, EIP-712/SIWE protocol and in-memory ledger prototype (P1 + P2) | `retired · 2026-12-10` (originally `2026-12-01`; OW6): reference only; wallet/seal routes off unless `WALLET_SEAL_ENABLED="true"` (PR #102, C17) |
| [Collectible Phase 2 ledger and planner](COLLECTIBLE-PHASE2.md) | Initial Postgres ledger prototype and Base Sepolia dry-run deployment planner | `retired · 2026-12-10` (originally `2026-12-01`; OW6): reference only; Trading Post SQL moved to `supabase/ledger-migrations/` ([PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md)); wallet/seal routes off behind `WALLET_SEAL_ENABLED` (PR #102, C17) |
| [Base Sepolia pilot runbook](BASE-SEPOLIA-PILOT-RUNBOOK.md) | Local Anvil `chainId 84532` dry-run receipt and testnet checklist for `MythsealCardsV1` | `retired · 2026-12-10` (OW6): reference only; wallet/seal routes off behind `WALLET_SEAL_ENABLED` (PR #102, C17) |
| [Trading route, 2026-10](TRADING-ROUTE-2026-10.md) | Reopened investigation of trading, NFTs and collectible cards without forced monetization: gameplay integration, web and iOS auth flows, gas strategy, chain costs, store rules, UK/EU/TW/HK/US law (including gambling, CARF and minors), ethics, a T0–T4 path and owner decisions (中文) | `proposal · 2026-10-21`; nothing chosen, deployed or minted; collectible issuance stays retired until the owner decides. Its §0 was written before the 2026-12-26 for-profit decision |
| [Pre-retirement roadmap](history/retired-commercial-direction-2026-09-23/ROADMAP.md.txt) | The roadmap as it stood before the retirement, unchanged | `retired · 2026-09-23` |
| [Pre-retirement technical plan](history/retired-commercial-direction-2026-09-23/docs__TECHNICAL-PLAN.md.txt) | The technical plan as it stood before the retirement, unchanged | `retired · 2026-09-23` |

## Art provenance

| Document | What it covers | Status |
| --- | --- | --- |
| [Art provenance hub](ART.md) | Prompts for the original twelve-portrait atlas and six-realm map, links to every `ART-*` record (including Stage art and procedural cultural materials), the code-drawn and synthesized Mist Gate and battle-presentation notes, the [reference-image principle](ART.md#reference-images--2026-10-20), and the [2026-12-09 art policy updates](ART.md#art-policy-updates--2026-12-09) | `record · 2026-09-21`, entries to 2026-12-03; its reference-image principle (2026-10-20) and 2026-12-09 policy summary (updated 2026-12-10) are `current` |
| [Classical portrait atlas](ART-CLASSICS.md) | Prompt and inspection notes for the v0.3 classical atlas | `record · 2026-09-21` |
| [Story-map artwork](ART-STORIES.md) | Prompts for the 西遊, 封神 and 白蛇 volume maps | `record · 2026-09-22` |
| [WX-01 production artwork](ART-WX01.md) | Prompts for four base atlases and ten special illustrations | `record · 2026-09-22` |
| [西行 special-print studies](ART-EXPANSION.md) | Three Wukong studies (異畫, 墨卷, 天工) shown in `atelier.html`, also reused unchanged for the WX-01 Wukong AA, INK and TR printings | `record · 2026-09-22` |
| [HL-01 art studies](ART-HL01.md) | Prompts and integrity notes for the 紅樓 preview art | `record · 2026-09-23` |
| [LZ-01 art studies](ART-LZ01.md) | Prompts for the 聊齋 preview art, the briefs for its six later special prints and their provenance; all seven specials are bound | `record · 2026-09-23`; briefs 2026-10-10; specials generated and bound 2026-10-11 (merged in PR #8, `daf18ed`; preview allowlist only) |
| [Onboarding, tutorial and key art](ART-ONBOARDING.md) | Provenance template (updated for Decisions 12 (b), 21 (c), 22 (b), 25 (c), 26 (b)), historical 2026-10-20/21 ArtCraft assessment, and backfilled provenance records for the eight live 2026-12-02 images (`G-01`, `T-02`, `T-01`, `K-01`, `T-07a–d`, PRs #44 and #48) | `mixed · 2026-10-20`, backfilled `2026-12-10`: eight 2026-12-02 images live on web, awaiting owner sign-off before store submission (Decision 22 (b)); T2 primer still ungenerated |
| [Own-art reference card studies](ART-STUDIES.md) | Backfilled provenance blocks, crop rectangles, prompt digests and SHA-256 digests for the three 2026-12-01 reference-guided studies (`qingxiao-aa`, `nezha-ink`, `duying-tr`) built with `tools/art-brief.mjs` and shown in `atelier.html` | `record · 2026-12-01`, backfilled `2026-12-10` (preview allowlist only; awaiting owner sign-off before store submission per Decision 22 (b)) |
| [Stage artwork (`/stage.html`)](ART-STAGE.md) | Provenance and SHA-256 inventory for all 21 active WebP files under `stage/art/` (3 Chronicler figurines, foil WX-01 pouch, 4 realm normal maps, 13 playable card-depth maps) plus historical hashes for the 3 preview-study depth maps removed under C11 | `record · 2026-12-10` (web-only Stage assets committed 2026-12-03, excluded from store builds under Decision 1 (a); awaiting owner sign-off before store submission per Decision 22 (b)) |

## Research and naming

| Document | What it covers | Status |
| --- | --- | --- |
| [Original 神魔令 research](RESEARCH.md) | Bounded source search and which original mechanics are known or unknown (中文) | `record · 2026-09-21` |
| [Classical source notes](CLASSICAL-SOURCES.md) | Primary-text anchors behind the classical characters (中文) | `record · 2026-09-21` |
| [Naming decision and history](NAMING.md) | Why 萬象契 / Mythseal, and the earlier shortlist | `record · 2026-09-21` |
| [Domain-check snapshot](DOMAIN-CHECKS.json) | Registry lookups behind the naming shortlist; not current availability | `record · 2026-09-21` |
| [Habby and Supercell onboarding benchmarks](BENCHMARKS-HABBY-SUPERCELL.md) | First sessions, unlock pacing and in-game design at both companies, the monetization-pressure patterns named as such, where Clash Royale's analogy breaks, what fits Mythseal, candidate onboarding packets O1–O7 and owner decisions (中文) | `record · 2026-10-21` for the research; its Mythseal judgments and packets are `proposal · 2026-10-21`; its §8 answered by the owner the same day (agent's picks marked). Its §1 holds his 2026-10-21 wish about pushing people to pay, which still stands; the same section's premise that commercialization is retired ended with the 2026-12-26 [for-profit decision](../ROADMAP.md#freely-chosen-game-direction), and no revenue target has been set |

## Keeping the library useful

- When you add a file to `docs/`, add one row here with a one-line purpose and a
  status, and state the status and date at the top of the document itself.
- When a status changes (for example, a branch merges or a proposal ships),
  update the document's own status line first, then its row here.
- Link to the document that already owns a subject instead of writing a second
  guide for it. Similar subjects do not make two documents duplicates.
- Keep dated receipts and original research intact; add a newer dated entry
  rather than rewriting history.
- Keep file paths stable so GitHub links and agent handoffs keep working. If a
  file must move, update every inbound link in the same change.
- Generated output stays in its ignored directories. Browser source, assets,
  launchers and applied migration names have functional path dependencies; the
  [code ownership map](HANDOVER.md#code-ownership-map) explains them.
