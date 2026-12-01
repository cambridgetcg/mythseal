# Validation · v0.5.1 · 2026-09-21

v0.5.0 implements 旅程閣, player-session handling and account-private backups of editable offline journeys. Gameplay remains local; no authoritative economy, blockchain or player-to-player trading is implemented. SMTP is configured and the owner confirmed mailbox delivery/local-pilot login. v0.5.1 is deployed with public OTP enabled; real HTTPS OTP/session/logout checks passed with fixture cleanup verified. Public deployment and its exact release evidence belong in [HOSTING.md](HOSTING.md); local or hosted-database checks below do not establish that a new website version is live.

## T1 first-visit hints and glossary · 2026-10-21

Branch `t1/first-visit-hints`, from `main` **`3f3d351`** (PR #17), with the
spec commits `34e24e1` and `3b3a111`, then source commits `8b67a82`,
`7bdc92e`, `584ce53`, `1513cfa`, `3271b52`, `16c51f5` and `ee56354`
([TUTORIAL-T1](TUTORIAL-T1.md), its
[implementation record](TUTORIAL-T1.md#implementation-record--2026-10-21));
the documentation commit after them changes no served, test or tool file.
Local commits only: not pushed, merged or deployed. No hosted service was
called and no request left loopback.

**Environment.** macOS 26.6.2 (Darwin 25.6.0) on an Apple M2, Node 26.0.0,
Python 3.14.6, Playwright 1.63.0 with installed Google Chrome 155.0.8059.85
(Chromium, Pixel 7 descriptor) and Playwright WebKit 26.6 (iPhone 15
descriptor) from `test-results/webkit-runtime`, all headless; synthetic saves
only. Servers, all on 127.0.0.1: `python3 tools/serve.py --port 4391` from this
checkout, restarted after each allowlist change (`GAME_URL`); the same script
from a `git archive` export of `3f3d351` in a scratch directory on 4392 (`main`,
`BASELINE_URL`); and `python3 -m http.server` on 4393 serving a copy of
`npm run build:native`'s `dist/` (`NATIVE_URL`). One browser suite ran at a
time, and each suite's PNG screenshots were deleted from `test-results/`
afterwards (`webkit-runtime` kept).

**Checks on the final source tree (`ee56354`):**

- `npm test`: exit 0, **693/693** (667 at `main`; 26 new: 18 in
  `tests/first-visit.test.mjs`, 8 in `tests/glossary.test.mjs`).
  `tests/privacy-page.test.mjs`'s regex was widened for `rulesModal`'s options.
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries, no findings.
- `git diff --check 3f3d351 HEAD`: exit 0.
- `npm run build`: exit 0, **95 public files** (92 at `main`), manifest
  `b9257615…3ec3f`. Against `main`'s build, by path and `sha256`: added
  `first-visit.mjs`, `glossary.mjs`, `guide.css`; changed `index.html`,
  `app.mjs`, `navigation-ui.mjs`, `scene-adapters.mjs`, `scene-dialogs.mjs`;
  every other asset identical, and `release.json` differs only in its
  manifest, asset list and `gitCommit` (+28,419 bytes in all).
- `npm run build:native`: exit 0, **92 public files** (89 at `main`), manifest
  `d9af8df2…3c0`, its reference and offline-name checks passing; the same
  three added and five changed files, no account file.
- `node --test tests/hosting.test.mjs tests/native-build.test.mjs`: 16/16.
- `npm run test:guide` (new, `tools/guide-smoke.mjs`, with `BASELINE_URL` and
  `NATIVE_URL`): Chromium **20 checks**, WebKit **20 checks**, no page or
  console error, no failed or off-loopback request. Every hint against a
  hints-off control at ten portrait sizes (302×640, 320×568, 360×740, 360×780,
  393×659, 393×780, 412×790, 430×932, 412×839 with 48/34 px insets, 393×852
  with 59/34 px): no hint taller than its slot (most equal it; for example
  `home-start` 28.1/28.1 px at 302 px, `bag-copies` 57.2/59.8 px), no later
  sibling or list frame lower or shorter, **no new viewport-overflow flag**,
  the same page counts, controls and history depth. At 844×390 and 734×343 the
  control flagged nothing, so the same checks were asserted there (the bag's
  lead is hidden at those sizes). The rules dialog against `main`: the 弈道
  list frame is at least `main`'s at every portrait size (302×640 419.5 against
  399.4 px; 360×740 519.5 against 518.1) and at 852×393 with iPhone side
  insets (177.6/171.4), 844×390 (195.6/189.4) and 734×343 (148.6/142.4, where
  `main` flags the rules list and T1 does not); 667×375, 640×360 and 568×320
  recorded (568×320 flags in both). The 弈道 list has one more page at
  430×932 (2 against 1) and in landscape (6 against 5); in WebKit at 302×640
  one fewer (2 against 3). The capped header (1,000,000,000 each) at 302 px is
  as wide as `main`'s (361 px Chromium, 359 px WebKit; `main`'s already
  overflows there). The store build: header with 存檔, 金幣 → 詞彙, and the
  rules-first route from 旅程存檔 with Back twice to 洞府.
- `npm run test:coach`: Chromium **17 checks**, WebKit **17 checks**, including
  the new section 4b (lobby and 旅程閣 origins, 稍後出發, focus, Back, mark ①,
  the veteran's practice) and the unchanged practice case.
- `npm run test:shell`: exit 0 in both engines (26 PASS lines each). Run
  against `main` the same way, the viewport controller's overflow NOTE lines
  are **identical** (25 lines in Chromium, 27 in WebKit), so T1 adds none. The
  first run failed at 844×390 on 藏卡 (the wallet's new buttons under the cards
  hub tabs); `16c51f5` fixed it.
- `npm run test:viewport`: exit 0 in both engines (23 PASS lines each; its
  screenshots deleted).
- Regression suites, each exit 0: `test:back` 21 checks in Chromium and 20 in
  WebKit and `test:saves` 20 groups in each (both after `ee56354` updated their
  coin selector; the first runs timed out on the removed `title="金幣"`);
  `test:commands` 13 checks in each; `tools/account-smoke.mjs` 11 checks
  (Chromium); `test:expansion` 16 checks in each; `test:native` 12 groups in
  each, with this checkout as `WEB_URL`; `tools/navigation-smoke.mjs` 6
  checks; `tools/smoke.mjs` (12 areas) and `tools/journey-smoke.mjs` (8);
  `test:battle-table` 40 checks in each.
- **Not run:** a physical phone, the iOS Simulator, Xcode, Safari itself,
  VoiceOver, TalkBack, text scaling, Firefox, hosted CI, the other
  `test:browser` suites (classics, backpack, immersion, battle presentation,
  stories, WX-01, profile recovery, box, inheritance, collection display), and
  a playtest with first-time players, which remains the real test of the
  teaching.

**Review fixes, checks on `93ff4f6`.** A review of `263ebac` confirmed nine
findings, fixed in `f08b0bb` (the switch's caption), `1399923` (詞彙 and the
`fire-mountain` hint, with `progression.mjs`'s new `ACTIVITY_PILL_FLOOR`),
`742e07c` (the wallet under n2's header rule) and `93ff4f6` (test:guide); see
TUTORIAL-T1's [review fixes](TUTORIAL-T1.md#review-fixes--2026-10-21). Same
environment; servers on 127.0.0.1: this checkout (`tools/serve.py`, 4491), a
fresh `git archive` export of `3f3d351` (4492, `BASELINE_URL`) and a copy of
the store build's `dist/` (4493, `NATIVE_URL`). One browser suite at a time;
every screenshot deleted from `test-results/` afterwards (`webkit-runtime`
kept).

- `npm test`: exit 0, **694/694** (one new: the `fire-mountain` copy against
  a settled win in `tests/first-visit.test.mjs`; `tests/glossary.test.mjs`
  gained assertions, not tests).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
  `npm run audit:content`: exit 0, no findings. `git diff --check 3f3d351
  HEAD`: exit 0.
- `npm run build`: exit 0, **95 public files**, manifest `f85aa428…4ff4`.
  Against `main`'s build from the export, by path and `sha256`: added
  `first-visit.mjs`, `glossary.mjs`, `guide.css`; changed `index.html`,
  `app.mjs`, `navigation-ui.mjs`, `scene-adapters.mjs`, `scene-dialogs.mjs`
  and now `progression.mjs` (the one export), plus `release.json`; every
  other asset identical.
- `npm run build:native`: exit 0, **92 public files**, manifest
  `88e2f87f…873a`, its reference and offline-name checks passing; the same
  added and changed files.
- `npm run test:guide` with `BASELINE_URL` and `NATIVE_URL`: Chromium **21
  checks**, WebKit **21 checks** (one more than before: 聲息與節奏 against
  `main`), no page or console error, no failed or off-loopback request.
  - 聲息與節奏, from the lobby: the 初見提點 row is 71.0 px, equal to `main`'s
    tallest setting, at all 16 sizes; page 1 holds as many items as
    `main`'s at every size (430×932: all 8 against `main`'s 7); the page
    count is one more than `main`'s at
    360×780, 393×780 and 412×790 (2 against 1) and at 734×343, 640×360 and
    568×320 (8 against 7), equal elsewhere.
  - 詞彙: every title one line and every definition two at 302 px; pages:
    4 at 302×640, 5 at 320×568, 3 at 412×790 and 430×932, 4 at the other
    portrait sizes, in both engines.
  - `fire-mountain`: no taller than its slot at any size (59.4/59.4 px,
    three lines, at 302×640 and 320×568; 39.6/39.6 px, two lines,
    elsewhere); every other hint as before.
  - The veteran journey: the caption reads 入門期間… in one line, and after
    off then on there is still no hint on 藏卡, 市集, 遊歷, 對弈 or 洞府.
- `npm run test:shell`: exit 0 in both engines (26 PASS lines each); the
  overflow NOTE lines are identical to `main`'s and to the earlier T1 run's.
  `npm run test:viewport`: exit 0 (23 PASS lines each). `npm run
  test:expansion`: exit 0 (16 checks each).
- **With n2** (scratch trees only; n2's worktree was not touched): exports of
  `93ff4f6` and of `3f3d351`, each with n2's tracked changes to
  `expansion.css`, `scene-navigation.css`, `tools/shell-smoke.mjs` and
  `tests/mobile-shell.test.mjs` applied from the review's saved diff, and
  n2's `tools/landscape-smoke.mjs` with line 394 selecting
  `.game-header button:visible`, served on 4494 and 4495.
  `node tools/landscape-smoke.mjs`: Chromium, T1 + n2 passes the same 11
  sizes as the review's `main` + n2 run and fails only n2's own
  568×276-with-insets case (`wx01-odds` outside the safe viewport); WebKit,
  T1 + n2 and `main` + n2 give identical output (11 PASS lines, then n2's
  own 568×276-with-insets failure on 對弈's 切磋 module).
- **Not run** after the fixes: `test:coach`, `test:back`, `test:saves`,
  `test:commands`, `test:native` and the other regression suites listed
  above (no code they exercise changed besides `progression.mjs`'s
  constant, which `npm test` and `test:expansion` cover), and everything in
  the list above.

**Owner decisions of 2026-10-21, checks on `60194b1`.** `ac61074` (修為
names only the 執令者's journey experience and 歷練 only a card's EXP in the
UI copy; two 經驗 strings it missed are fixed in `c77d5df`, below), `eba3c2f`
(a glossary test for that) and `60194b1` (the
`world-level` line); see [TUTORIAL-T1 §8](TUTORIAL-T1.md#8-open-questions-for-the-owner).
Same environment; servers on 127.0.0.1: this checkout (`tools/serve.py`,
4591), a fresh `git archive` export of `3f3d351` (4592, `BASELINE_URL`) and a
copy of the store build's `dist/` (4593, `NATIVE_URL`). One browser suite at a
time; every screenshot deleted from `test-results/` afterwards
(`webkit-runtime` kept).

- `npm test`: exit 0, **695/695** (one new, in `tests/glossary.test.mjs`).
  `npm run audit:content`: exit 0, no findings. `git diff --check 0675b08`:
  exit 0.
- `npm run build`: exit 0, 95 public files, manifest `cde0b88d…fa07a`.
  Against `0675b08`'s build, by path and `sha256`: changed `account-ui.mjs`,
  `collection.mjs`, `first-visit.mjs`, `glossary.mjs`, `inheritance.mjs`,
  `inheritance-ui.mjs`, `local-commands.mjs`, `progression.mjs` and
  `save-ui.mjs`; every other asset identical. `npm run build:native`: exit 0,
  92 public files, manifest `1fb47c3e…8593e`; the same changes without
  `account-ui.mjs`, which the store build does not ship.
- `npm run test:guide` with `BASELINE_URL` and `NATIVE_URL`: Chromium **21
  checks**, WebKit **21 checks**, no page or console error. `world-level`'s
  new line is one line, 17.6 px against its slot's 18.1, at all ten portrait
  sizes in both engines (302×640 and 320×568 included), and is asserted at
  844×390 and 734×343. Every other hint, 詞彙's pages, the rules dialog and
  聲息與節奏 against `main` measure as in the review-fix run above.
- `npm run test:saves` (the import comparison's 修為 label): 20 groups in
  each engine. `tools/account-smoke.mjs` (旅程閣's label): 11 checks,
  Chromium. `tools/inheritance-smoke.mjs` (the 同名傳承 result): 9 PASS lines
  in each engine. `npm run test:commands` (the `maxed` blocker): 13 checks in
  each. No smoke asserts the changed strings; `tests/progression.test.mjs`
  and `tests/local-commands.test.mjs` do, and were updated.
- **Not run** for these changes: `test:coach`, `test:back`, `test:shell`,
  `test:viewport`, `test:expansion`, `test:native` and the other regression
  suites (only strings changed in code they exercise), and everything in the
  first list's "Not run".

**Review fixes to the owner decisions, checks on `559c680`.** `c77d5df`
(the sell dialog and the battle result's card block say 歷練 instead of
經驗; 旅程閣's copy says 修為 for the total it backs up, where it said 歷練)
and `559c680` (the glossary test no longer ties 修為 to 旅途 entries and
歷練 to 卡牌 ones; its check that 旅程閣 and the import comparison label the
total with `term('xp')` stays). Same environment; this checkout served by
`tools/serve.py` on 4591, one browser at a time, every screenshot deleted
from `test-results/` afterwards (`webkit-runtime` kept).

- `npm test`: exit 0, **695/695**. `npm run audit:content`: exit 0, no
  findings. `git diff --check`: exit 0.
- `npm run build`: exit 0, 95 public files, manifest `85fca4e3…ae636`.
  Against `60194b1`'s build, by path and `sha256`: changed `app.mjs` and
  `account-ui.mjs`; every other asset identical. `npm run build:native`:
  exit 0, 92 public files, manifest `60597fd9…0dfd2`; only `app.mjs`
  changed.
- Chromium smokes that open the changed views: `tools/journey-smoke.mjs`
  (sells a copy through the sell dialog), `tools/backpack-smoke.mjs` (the
  sell dialog), `tools/immersion-smoke.mjs` (battle results with the card
  block and its 同行記 links) and `tools/account-smoke.mjs` (旅程閣, 11
  checks, including the unavailable notice and no horizontal overflow at
  390 px): each exit 0, no browser errors. No smoke asserts the changed
  strings, and every string keeps its length.
- **Not run** for these changes: `test:guide` and the other suites (no
  string they measure changed), and WebKit for the four smokes above.

**T1.1, checks on `e532631`.** `6697c05` (on a first visit 任務手札's 前往
for 今日落子 and 七日弈緣 opens the 霧隱渡口 preparation), `ba3f1cb`
(coach-smoke section 4c), `7443926` (the `home-next` hint) and `e532631`
(guide-smoke); see [TUTORIAL-T1, T1.1](TUTORIAL-T1.md#t11--2026-10-21). Same
environment. Servers on 127.0.0.1: this checkout (`tools/serve.py`, 4591), a
fresh `git archive` export of `3f3d351` (4592, `BASELINE_URL`) and a copy of
the store build's `dist/` (4593, `NATIVE_URL`). One browser suite at a time;
every screenshot deleted from `test-results/` afterwards (`webkit-runtime`
kept).

- `npm test`: exit 0, **698/698** (three new in
  `tests/first-visit.test.mjs`: the 前往 routes as 任務手札 renders them, the
  counter the ferry battle adds to with D3's coach, and `home-next`'s
  condition). The first full run failed once in
  `tests/profile-fence.test.mjs` (N31, a timing test of a writer's wait
  budget; T1.1 does not touch the fence); that file then passed three times
  alone, and the whole suite in each of three later runs.
  `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
  `npm run audit:content`: no findings. `git diff --check ae96aa2`: exit 0.
  `node --test tests/hosting.test.mjs tests/native-build.test.mjs`: 16/16.
- `npm run build`: exit 0, 95 public files, manifest `2eb08dee…38c5b`.
  Against `ae96aa2`'s build, by path and `sha256`: changed `app.mjs`,
  `adventure-ui.mjs` and `first-visit.mjs`; every other asset identical.
  `npm run build:native`: exit 0, 92 public files, manifest
  `cb2e2ce0…6ef263`; the same three changed. (Both builds ran before
  `e532631`, which changes only `tools/guide-smoke.mjs`.)
- `npm run test:guide` with `BASELINE_URL` and `NATIVE_URL`: Chromium **22
  checks**, WebKit **22 checks** (one more: `home-next` beside a battle in
  progress), no page or console error, no failed or off-loopback request.
  `home-next` is one line no taller than the line it replaces, on the first
  won journey's 洞府 (青玉森庭's line, the shortest a lobby shows), in both
  engines: 28.1/28.1 px at 302×640, 320×568 and 393×659 (11 px text), and
  38.6/38.6 px at the other seven portrait sizes; 繼續遊歷, the companions
  and the ledger are no lower and stay above the dock; asserted at 844×390 and
  734×343. Every other hint, 詞彙's pages, the rules dialog and 聲息與節奏
  against `main`, the capped header (361 px Chromium, 359 px WebKit, as
  `main`) and the store build measure as in the runs above.
- `npm run test:coach`: Chromium **18 checks**, WebKit **18 checks**, with
  the new section 4c: from 洞府 and from 對弈, a first visit's 今日落子 and
  七日弈緣 前往 open the ferry preparation on 遊歷, 稍後出發 writes no profile
  byte or coach record and returns focus to 遊歷, Back reaches 洞府 (one
  entry pushed from 洞府, replaced from 對弈), and boarding shows mark ①;
  問道五弈's and a veteran's 今日落子 前往 still open 對弈.
- `tools/navigation-smoke.mjs` (Chromium; it plays a battle and returns to
  洞府): 6 checks, no browser errors.
- **Not run** for T1.1: `test:shell`, `test:viewport`, `test:back`,
  `test:saves`, `test:commands`, `test:native`, `test:expansion` and the
  other regression suites, and everything in the first list's "Not run".

## iOS first flight · 2026-10-20

Branch `ios/first-flight` (local when these checks ran; later pushed as PR #17,
merged, built and signed by Xcode Cloud and installed through TestFlight, see
[IOS-FIRST-FLIGHT](IOS-FIRST-FLIGHT.md)), from `origin/main` **`998b614`** with PR #13 merged in
(`42d829e`) and the steps in [IOS-FIRST-FLIGHT](IOS-FIRST-FLIGHT.md). Checks
ran on the branch's final tree. No hosted service was called; the only
network use was npm's registry (installs, `npm view`, `npm pack`), GitHub's
API read-only (TaxSorted's runbook, `ion-ios-filesystem` 2.0.1's sources) and
Playwright's browser download into the ignored `test-results/webkit-runtime`.

**Environment.** macOS 26.6.2 (Darwin 25.6.0) on an M2, Command Line Tools
26.4 and **no Xcode** (`xcodebuild` refuses), Node 26.0.0 (CI and Xcode Cloud
use 22 and 24), Python 3.14.6, Playwright 1.63.0 with Chromium for Testing
153.0.8010.12 and WebKit 26.6, headless; synthetic saves only.

- `npm test`: 657/657.
- `npm run build:native`: 89 files plus `release.json`, 74,481,758 B,
  manifest `39f79dd4…ed5a`, `target: native`, no `runtimeGatedFeatures`, no
  `journey-archive-ui`. Absent: `account-client.mjs`, `account-ui.mjs`,
  `account.css`, `_headers`, `privacy.html`; `dist/app.mjs` and
  `dist/index.html` name none of them.
- `node tools/mobile-release.mjs preflight ios` with dummy values (no real
  secret exists): ready for a dry run, exit 0; with `MOBILE_UPLOAD=true` and
  no `APPLE_TEAM_ID`: names it, exit 1; with `GITHUB_RUN_NUMBER=0`: exit 1.
  `info ios` (dummy run number 7) printed the summary from the native
  `release.json`, version 0.5.1.
- `CI=1 npx cap sync ios` (8.5.3) without Xcode: exit 0, file writes only.
- `sh -n ios/App/ci_scripts/ci_post_clone.sh`: OK; mode 100755 in the index.
- `plutil -lint`: OK for `project.pbxproj`, `Info.plist`,
  `PrivacyInfo.xcprivacy` and `IDEWorkspaceChecks.plist`.
- `git merge-base --is-ancestor 7a7d03e HEAD`: exit 0.
- `npm run test:native` (both halves, the native dist on one loopback server
  and this checkout on another as `WEB_URL`): Chromium as a Pixel 7, 9 groups;
  WebKit as an iPhone 15, 9 groups (272–276 local requests, 0 `/api`, 0
  off-origin, no account file, none failed). A simulated Capacitor bridge in
  desktop engines: **not** a WKWebView, Capacitor or a device.
- Regression checks on the website (this checkout on loopback): `test:saves`
  20 groups in Chromium and 20 in WebKit; `tools/account-smoke.mjs` in
  Chromium (exit 0; its screenshots in `test-results/` were deleted
  afterwards); `test:back` 21 checks in Chromium and 20 in WebKit.
- **Not run:** any Xcode build, the iOS Simulator, a device, Xcode Cloud,
  GitHub Actions, the other `test:browser` suites, Firefox.

## O1 gentle first guardian · 2026-10-21

Branch `o1/gentle-guardian`, from `main` **`3f3d351`**; packet O1, which the
owner asked on 2026-10-21 to have prepared as a reviewable fallback for D3.
Source commits `9abe311`, `fb61473`, `3c98e60`, `cabb2a5` and `dea40b6`, and
`01d78de` after review round 2; the spec revision `665352b` and the
documentation commits change no served, test or tool file. Not pushed,
merged or deployed; no network request beyond the loopback server. Design:
[GENTLE-GUARDIAN-O1](GENTLE-GUARDIAN-O1.md).

**Environment.** macOS 26.6.2 (Darwin 25.6.0) on arm64, Node 26.0.0, Python
3.14.6, Playwright 1.63.0, installed Google Chrome 155.0.8059.85 for Chromium
and Playwright WebKit 26.6 (its runtime borrowed from another local
checkout's ignored `test-results/webkit-runtime` through
`PLAYWRIGHT_BROWSERS_PATH`), all headless. `python3 tools/serve.py --port
4691` from the worktree, `GAME_URL=http://127.0.0.1:4691` for every browser
suite; the browsers ran one at a time. Synthetic saves only.

**Checks on the tree of `dea40b6`:**

- `npm test`: exit 0, **676/676** (667 at `3f3d351`): three in
  `tests/engine.test.mjs` (the same seeded games with no option, `{}`,
  `Infinity` and 12 in expedition, arena and practice give the same moves;
  the cap holds leading and following in rounds 1–4, never Fury below its
  cost, and invalid caps throw; a capped AI is seeded and reads only public
  fields) and six in the new `tests/guardian-style.test.mjs` (where the style
  applies, tied to `coachStart`; no option for returning players and fair
  modes; `styleById`; the seeded bands on seeds 100001–100200; the copy; the
  *capped* tip).
- One-off digest, not a test: SHA-256 over 1,381 AI moves (seeds 1–200 × two
  policies) is `b11fd3b6…ce1e` for no option, `{}`, `{ spendCap: Infinity }`
  and `{ spendCap: 12 }`, as on `3f3d351`.
- `node tools/guardian-sim.mjs` with the commands in the spec: the §1.2,
  §1.3 and deck-check tables (seeds 1–1,000 and 100001–102000).
- `npm run build`: exit 0, **93 public files** (`main`'s allowlist has 92;
  `guardian-style.mjs` is the new one), manifest `811c48c4…7f17`.
  `npm run build:native`: exit 0, **90 public files**, manifest
  `1b475651…6968`. `dist/` was deleted afterwards.
- `npm run test:coach` (Chromium as a Pixel 7, then WebKit as an iPhone 15):
  exit 0, **19/19 checks in each engine** (16 before O1), 84 s for both.
  Section 8: on a fresh journey the preparation showed the arrival line
  「初渡之局，我出手放輕，你放膽試。」 and the rule line; the
  snapshot named `gentle-crossing` from the start; in round 2 the guardian
  led, his saved commitment cost at most 2 and was the same after a reload;
  the battle's commitments were 2, 2, 1, 2; after six pills in round 1 the tip
  was *capped* (then even, even, final; never *rich*); the battle was lost,
  the final table still named 緩渡, the advice was ②'s sentence and the
  result note today's; the second crossing showed no rule line and
  「不必急着渡河，先看清手中的牌。」 and started without a style. A first
  battle saved before O1 resumed without the style. Section 8b, against a
  veteran's battle at the same size: at 302×640 the rule line took 2 lines
  and at 320×568, 393×852 and 1280×720 one; the preparation kept its page
  count and size; the status row stayed 45.0 px and the heading kept its
  height; at the three phone sizes the reveal footer was 92.0 px with the
  *capped* tip and with 「提防對手重注」; at 1280×720 the label showed on one
  line, 16.5 px tall as without the style.
- `npm run test:battle-table`: exit 0, **40/40 in Chromium and 40/40 in
  WebKit** (4 min 9 s). Its Mist Gate fixture is a first battle saved with no
  style, so it keeps today's AI and shows no 緩渡.
- `npm run test:viewport`: exit 0, **23/23 in Chromium and 23/23 in WebKit**
  (9 min 15 s).
- Their 318 screenshots and four JSON reports in `test-results/` were
  deleted afterwards.

**Review round 2 (`01d78de`, spec §14).** `guardianStyle` also takes the
save's clears, so a save with `played` 0 that has cleared 霧隱渡口 gets no
style. Same environment and port.

- `npm test`: exit 0, **677/677** (one new test: a save hydrated without
  stats but with 霧隱渡口 cleared gets no style and the returning line; the
  same save with nothing cleared gets 緩渡). With `guardian-style.mjs` from
  `dea40b6` it is the one test that fails.
- `npm run test:coach`: exit 0, **20/20 checks in each engine** (one new in
  section 8: on a save with `played` 0 and 霧隱渡口 cleared, the preparation
  shows 「燈還亮着。這一程，你想怎樣走？」 and no rule line, and the battle
  names no style), 39 s in Chromium and 45 s in WebKit. With
  `guardian-style.mjs` from `dea40b6` the new check fails in Chromium (it
  finds the rule line). Section 8's first battle again committed 2, 2, 1, 2 and section
  8b measured as before.
- `npm run build`: exit 0, 93 public files, manifest `4393cbe2…0958`;
  `npm run build:native`: exit 0, 90 public files, manifest
  `d1ab3464…22df`. `dist/` was deleted afterwards.
- Not re-run, because the change cannot reach them: `test:battle-table`
  (its 霧隱渡口 battle resumes a snapshot, which carries its own style) and
  `test:viewport` (its save has 霧隱渡口 cleared and `played` 0, but it
  plays only a practice battle).

**Scratch evidence (not committed).** A loopback probe played a 0-pill
霧隱渡口 battle to a loss with and without 緩渡 at 302×640, 320×568 and
393×852 in both engines: the match result's page split was the same with
either advice (at 393×852 every outcome item fits one page, the advice on
one line). It also showed that at 302 and 320 px, and at 393×659 in WebKit,
the advice sits on 勝負已定's second page with or without 緩渡, which O1 does
not change.

**Not run:** the other `test:*` browser suites, Firefox, a physical phone,
VoiceOver or TalkBack, a human player, any hosted service.

## Browser compatibility correction · 2026-10-15 (round 2)

This newer record supersedes the first-pass **F1** implementation, test counts
and limitations in the dated note below. Work remains uncommitted on
`r1/astra-review-fixes`, based on `998b614`. The supplied cross-model review
still comprises Codex's five findings and Claude's **15 independent verifiers,
three per finding** (reproduction, player reachability, scope/severity); all
five mechanisms were confirmed, with the corrected scopes already recorded.

Claude subsequently supplied real Chromium (system Chrome) and Playwright
WebKit comparisons against untouched `998b614`: the first-pass branch retained
643/643 Node checks and the listed save/back/inheritance/WX/coach/shell/expansion,
battle-table and other smoke passes, but regressed four paths. Those are
**supplied browser results**, not runs by this sandbox. Code tracing found:

| Regression | Cause in the first pass | Correction |
| --- | --- | --- |
| `journey-smoke.mjs:305`, Chromium/WebKit | `reloadLocalJourney` closed non-passport dialogs on any whole-profile change, removing the old battle's abandon button. | Ordinary writes retain the battle menu; its existing `data-encounter` guard refuses with「這局已在另一頁改變」and preserves the newer profile/snapshot. |
| `command-smoke.mjs:346`, Chromium/WebKit | The quota fixture writes recovery bytes alone. The refusal's `syncProfile` treated those bytes as a completed restore and closed the passport. A restore stages recovery before saving and may roll it back. | Recovery-only writes/events do not invalidate views. Quota/fence refusal keeps the card page; only completed restore notification or proven identity remap invalidates the old journey. |
| `navigation-smoke.mjs:176`, Chromium | `deckDraftProfile` retained the whole-profile fingerprint from before battle creation; the game's own pending/serial changes made later deck save stale. | Save compares its edited slot and selected copy identities, retaining the clicked draft. Keeping a battle does not change those targets or invalidate the editor. |
| `collection-display-smoke.mjs:256`, Chromium | The same ordinary-write invalidation closed the codex detail before `refreshOverlay` could repaint the newly acquired card. | Keep the detail open and use the existing repaint path. |

The current [modal audit](LOCAL-COMMANDS.md#entity-guards-after-browser-review--2026-10-15-round-2)
records narrow entity selectors checked under the strict fenced writer lock,
including sale UID/character/printing/level/XP/history, vault entries, deck slots,
inheritance materials and WX entitlements. Care retains Q1 receipt semantics.
Shared successful restore broadcasts a guest-compatible completion notice on
the existing channel, with no account request. It deduplicates notices against
observed identity transitions even when recovery bytes arrive late. New owned
battle starts bind the shown deck; activity supply follows its frozen run,
independently of the player's future active deck. F2 compact recovery export,
F3 documentation-only backup gates, F4 refused-push handling and F5 per-pick
generations remain intact.

**Smoke assertion audit.** No pre-existing browser-smoke assertion remains
changed. `tools/inheritance-smoke.mjs` is byte-for-byte `998b614`: donor locking
again waits for the existing notice/panel, no confirm button, disabled review
and donor; cancellation again expects「傳承已取消」. Its prior close/reopen flow
is removed. `tools/save-durability-smoke.mjs` S13 is byte-for-byte original:
quests stays visible with the offer removed, preparation closes, and the
existing profile/screen/toast/request assertions remain. Only new S14
(four F5 file-read cases) and S15 (same/cross-tab F1 sales) and their descriptive
header are added. Journey, command, navigation and collection-display smoke
files are also unchanged.

**Checks actually completed on the final runtime/tests:**

- `node --test tests/*.test.mjs`: **exit 0, 661/661**, no failures, skips or
  cancellations. Focused actual-controller cases: **55/55**, exit 0.
  A separate read-only agent reviewed the revised paths and independently ran
  the compatibility file: **18/18**, exit 0; no remaining blocker in its scope.
- `tests/review-compatibility.test.mjs` adds 18 cases: the four browser regression
  equivalents, six unrelated-coin controls, ordinary sale/buyback movement,
  guest/deduplicated restore notices, independently delayed recovery delivery,
  retained quests/completion notification, inheritance refresh/cancellation,
  changed preparation deck refusal and frozen-run supply after a future-deck edit.
- `tests/review-fixes.test.mjs` keeps **37** cases (31 F1, five F5, one F2).
  Four overbroad queued-action cases now mutate their own target, rather than
  treating coins alone as stale. The recovery-only case now asserts preservation;
  identical-copy invalidation now requires an actual completion notice. The
  sale identity, same-tab cloud restore and cross-tab wrong-card cases remain.
- Archived runtime comparison in `/private/tmp/mythseal-r2-before-1pezxflv`:
  the four regression-equivalent tests all **fail** the preserved first-pass
  app (exit 1). In `/private/tmp/mythseal-r2-998b614-5f04cae_`, all four **pass**
  untouched `998b614` (exit 0). Current tests/support code alone was copied
  into those scratch directories; the live checkout was never reverted.
- Final original-runtime comparison (review-fixes, compatibility, navigation,
  save-durability): **97 tests, 56 pass, 41 fail**, exit 1. All are assertions,
  with no ReferenceError/TypeError/SyntaxError substituting for regression
  evidence. By category: F1 **28 fail / 3 controls pass**; F2 **1 fail**;
  F5 **4 fail / 1 control passes**; N25/N26 **fail**, N27 **passes**;
  new compatibility cases **4 F1-extension failures / 14 preservation passes**.
  The remaining failures are the two existing source-conformance tests updated
  for generation invalidation and the shared restore hook; they are not counted
  as behavioral regression proof. Original `app.mjs`, `nav-stack.mjs` and
  `engine.mjs` bytes were compared with `git show 998b614:...` and SHA-256 recorded.
- `npm run build`: **exit 0**, **90 public files**, manifest
  `be4085fe380ec233571cb0531df07242882452b358f38a207e377b06ba3b2ac8`.
  `node --check` on app and both smoke scripts: exit 0. Smoke/S13 byte comparisons
  and `.team-work/` absence checks passed.

**Not run here:** browsers or a server in this round. The earlier allowed-port
4251 bind was denied by the sandbox; no workaround was attempted. Claude will
rerun browser smokes on this revised candidate. No network, hosted database,
Supabase dump/read-back, CI, deploy or live account/retention check was run.
F3 remains documentation awaiting its owner-run hosted gate. No commit/push/PR.

**Limits:** the Node controller stubs DOM geometry and browser scheduling, so
its passes do not establish real-browser smoke passes. Completion notification
is best effort; absent/delayed channels can leave a view open when a replacement
has no immutable UID remap, but changed targets still refuse under the lock.
An identical no-ledger copy cannot reveal its lineage until notice delivery;
no persistent epoch was added. Quoted writes require Web Locks and a settled
IndexedDB fence. No engine, AI, save-format, reward, art, dependency, service or
migration change. Earlier dated records below stay unchanged.

## Cross-model review fixes · 2026-10-15

Local, uncommitted changes on `r1/astra-review-fixes`, from
`998b614e6630401db6d1e43d91877287fe2fbfc7`. No commit, push, PR or deployment.
The owner-relayed review was by **Codex (`gpt-6-astra`)**; **Claude (Opus 5.5)**
then coordinated **15 independent verifiers, three per finding**: reproduction,
player reachability, and scope/severity. All five mechanisms were confirmed.
Those are supplied results, not 15 checks repeated in this pass. Their scripts
under the supplied temporary `astra/verify/F*-repro/` directories were reference
inputs only and were not edited or executed here.

The corrected scopes remain: F1 is pre-existing and has the widest impact,
with same-tab/cross-tab Chromium and WebKit reproductions supplied; F2 is D2
boundary hardening for an edited save with long CJK origins, practically
unreachable in normal play and reproduced only in Chromium; F3 is a
pre-existing documentation gate defect; F4 is a low-severity D1 issue observed
in real WebKit only after more than 100 history-state writes within ten seconds;
F5 is a low-severity D2 race between file reads.

| Finding | Implemented change | New Node cases and result on `998b614` |
| --- | --- | --- |
| F1 | `app.mjs` captures transient displayed-profile/recovery proofs, checks them under the strict writer fence, refuses stale actions with a Chinese toast and closes their originating dialog. Restore/import/storage reload invalidate views and drafts. Buyback binds the painted screen; deck drafts retain their creation profile, and deletion checks its source list and names the deck. Care retains Q1 receipt semantics. | `tests/review-fixes.test.mjs`: **31** F1 cases; **29 fail** on the original. Unchanged-sale and ordinary duplicate-care controls pass on both. |
| F2 | Recovery download uses the existing `exportText` compact fallback, preserving the filename and raw-profile format. | One near-envelope recovery-download/import round-trip; **fails** on the original because indented output exceeds 4,194,304 bytes. |
| F3 | `RELEASE-NEXT.md` requires separate schema and `private_backup` data dumps for each method, corrects/flags the generated shell quoting, and requires restored journeys counts to match live counts. B0, GO/NO-GO and retention text agree. | Docs only; no new unit test or database execution. Supplied offline CLI output and the old text establish the defect. |
| F4 | `nav-stack.mjs` changes its known forward-history top only when a push succeeds. | `tests/nav-stack.test.mjs` N25/N26 (Back and ×) **fail** on the original; N27 partial-success/truncation control passes on both. |
| F5 | Each pick has a generation; re-pick, cancel, close or replacement invalidate it. The post-await check drops stale valid and invalid results before either can affect the current dialog. | Five cases: late valid A after re-pick/close/cancel and late invalid A **fail** on the original; close-without-reopen control passes on both. |

**Checks completed on the final runtime/test candidate:**

- `node --test tests/*.test.mjs`: exit **0**, **643/643**, no failures,
  skips or cancellations. The focused app regression file also passed **37/37**.
- Original-source proof: a `git archive` scratch copy under
  `/private/tmp/mythseal-review-998b614-jht_m1pi`, with the current regression
  tests and their support adapter copied in. SHA-256 comparisons with
  `git show 998b614:app.mjs` and `git show 998b614:nav-stack.mjs` confirm that
  both runtime files remained original. `node --test --test-reporter=tap
  tests/review-fixes.test.mjs tests/nav-stack.test.mjs` there exits **1**:
  **64 tests, 36 intended regression failures, 28 passes**. The 28 comprise
  24 existing navigation tests and four new preservation controls. No
  `ReferenceError`, `TypeError` or `SyntaxError` substitutes for a regression.
  The live checkout was never reverted to make this comparison.
- `npm run build`: exit **0**, **90 public files**, manifest
  `c15485d089a3671266d0426d870ff2f0e5503bc503b365a966fb3b9a4eb06ef7`.
- `node --check` on both changed smoke scripts: exit **0**. The F4 worker's
  focused navigation suite passed **27/27**; its separate original-runtime
  scratch comparison failed N25/N26 as expected. Documentation whitespace
  checks passed, and the runbook's earlier dated revision/§13 receipts were
  compared byte-for-byte with the source and preserved.

The Node adapter executes the actual app handlers, store, fenced lock and
rules. It stubs DOM rendering, geometry, native browser services and account
transport. Modal-only-read probes are controlled handler tests, not a browser
reachability claim. Separate read-only review identified a stale source-list
deletion path; the source guard, named confirmation and regression above
resolve it. Earlier review also drove the separate screen/draft proofs and
the guards against delayed care/sale completion replacing a newer dialog.

**Not run:** the one attempted server bind, `127.0.0.1:4251`, failed with
`PermissionError: [Errno 1] Operation not permitted` (exit **1**). No alternate
port, browser transport or sandbox workaround was tried. Updated
`tools/save-durability-smoke.mjs` S13–S15 and `tools/inheritance-smoke.mjs`
therefore have **no new Chromium/WebKit pass or baseline-failure evidence**.
No hosted database, Supabase dump/restore, network, CI, preview/deploy or live
retention/account check ran. F3 remains an owner-run release gate.

**Remaining limits:** full-profile comparison can conservatively refuse after
an unrelated change. Guarded economy actions now require Web Locks and a
settled IndexedDB fence. The fence covers profile bytes; it does not make
`PROFILE_KEY` and `RECOVERY_KEY` atomically visible, and no persistent lineage
epoch was added. An identical no-ledger restore is indistinguishable until
its recovery marker/event is observed. The existing pure command adapter's
no-ledger semantics remain. See the complete
[modal audit](LOCAL-COMMANDS.md#review-corrections-and-modal-audit--2026-10-15)
and [navigation correction](NAVIGATION.md#review-corrections--2026-10-15).
No engine, AI, save-format, dependency, reward, art, service or migration change.

## Landscape scenes · 2026-10-15 (round 4)

Follow-up on the uncommitted `n2/landscape-short-phones` tree from `998b614`.
The earlier dated records below remain as written.

**Claude's round-3 browser results:** `test:viewport`, `test:shell`,
`test:battle-table`, `test:back`, `test:coach`, `test:expansion`, `test:wx01`,
`test:saves` and `test:commands` passed in Chromium and WebKit. Claude also
reported passing Node tests, build and `audit:content`. **The expanded
`test:landscape` failed in both engines.** Its activity preparation tab check
found the close button covering 戰利品 at every tested size. The scratch
soft-assert runs continued past that fault but stopped when the campaign
loaner stage was covered by the dock at **568×276 without insets**. Subsequent
inset cases in that full run were not reached; this was not a completed matrix.

The supplied `soft-r3/<engine>-<size>-<new|base>.json` files (Claude Code
session `b0e59840`) contain the following counts of individual failure
messages, including repeated checks after paging or a dock return:

| Soft-assert case | Round-3 CSS | `998b614` CSS |
| --- | ---: | ---: |
| Chromium, 701×390 | 17 | 53 |
| WebKit, 701×390 | 17 | 41 |
| Chromium and WebKit, 932×430, each | 8 | 20 |

The WebKit 701×390 baseline count above comes from the supplied JSON; the
handoff's summary used 53. A soft-run process exit of zero does not mean its
assertions passed. At 701×390, the regular packs' text was clipped with both
inset sets, and the rewards ticket action was covered by a paragraph with
0/47/21/47px insets. Those faults and the activity tab overlap also occurred
with baseline CSS. The 568×276 stage overflow was introduced by round 3.

**Round-4 implementation and local checks:** `expansion.css` now stretches
lists into their side-pager row, reserves space beside nested dialog tabs for
the close button, places regular-pack odds in the second column throughout
short landscape, and puts the rewards ticket footer beside the ticket at
wider sizes too. Smoke checks and fixtures are unchanged. The CSS SHA-256 is
`bf1d7538010440904ea3abebf44a6d1d5ab98b4f17544b12fa9a9313ae5a9ae7`.
`node --test tests/*.test.mjs` passed **606/606**; the focused mobile-shell
tests passed **14/14**. Both smoke syntax checks, `npm run build` and
`npm run audit:content` passed. The build contains **90 public files**, with
manifest `79dbff79dc3daeee29786853ff3edb951f1f67e36d29dbd954d96e80ac8abc95`.

**Pending:** Claude's browser rerun of these four fixes, including the full
size/inset matrix and baseline negative control. Codex did not retry the
server or browsers after the recorded sandbox bind/launch failures; this
round made no network call. Earlier browser passes apply to the earlier CSS.
The deferred L11 odds-dialog pager overlap at 568×320 / 667×331 with insets,
modal/text fit below 320px, physical devices and hosting remain outside a
passing claim. No public file, dependency, service or migration was added.

## Landscape scenes · 2026-10-15 (rounds 2 and 3)

Branch **`n2/landscape-short-phones`**, based on **`998b614`**, uncommitted.
This is local evidence for RELEASE-NEXT §12 item 17, not CI, a physical-device
check or a hosted release. No service, save migration or allowlist change.
Two existing allowlisted stylesheets change; no new public file is added.

**Round 2 — reported by Claude, before the round-3 edits.** Claude's handoff
on 2026-10-15 records real system-Chrome and Playwright-WebKit runs on loopback,
using mobile emulation and synthetic saves. Codex did not run those browsers
inside its sandbox. At the start of round 3 the reviewed CSS fingerprints were
`expansion.css` SHA-256
`cde66bb2a2ad66122be692bfa2f034e435a9cb03229e7fec0a7f834093a4f16f`
and `scene-navigation.css` SHA-256
`e0e1178b43e51ebe24d35ffa9be9cec5d960f31a4d8669d9311a84f205063574`.
The then-current landscape smoke SHA-256 was
`eab28e29ce5587146c7cfeaf22edb980609021cd33173283ac991dc082aa1d4f`.

| Reported round-2 check | Result |
| --- | --- |
| `test:landscape`, Chromium and WebKit; 667×375, 640×360, 568×320, 700×390, 667×331; zero and top/right/bottom/left 0/47/21/47px insets | Pass |
| `LANDSCAPE_CSS_REF=998b614`, both engines | Expected failure on the initial WX-01 `buy-pack` control |
| `LANDSCAPE_SIZE=701x390`, `844x390`, `932x430`, both engines | Pass |
| `test:viewport`, `test:shell`, `test:battle-table`, `test:back`, `test:coach`, `test:expansion`, `test:wx01`, `test:saves`, `test:commands`, both engines | Pass |
| `node --test tests/*.test.mjs`; build; `audit:content` | 603/603; pass; pass |

Claude then reported 19 findings from cascade, screenshot/readability and
smoke/documentation reviews, each checked by two independent verifiers. Those
findings exposed states and text the old smoke did not measure; the passes
above do not imply those unmeasured paths were clean. Review source:
`landscape-review-r1.md`, Claude Code session `b0e59840`, supplied with the task.

**Round 3 — Codex sandbox checks.** macOS Darwin 25.6.0, Node 26.0.0,
Python 3.14.6. `node --test tests/*.test.mjs` passed **606/606**, including
three new mobile-shell guards. The focused mobile-shell tests, both smoke
syntax checks, `npm run build`, `npm run audit:content` and `git diff --check`
passed. The build still contains **90 public files**. Temporary-copy mutation
checks returned the expected test failure when either scene-navigation width
gate was restored, the compact tier was removed, or the ≤349px wrap was removed.
Synthetic resume fixtures were exercised in Node: pending practice, unrevealed
WX-01 receipt and activity supply; the campaign loaner is unlocked and the
following stage remains locked. These are source/fixture checks, not layout
measurements.

The final round-3 CSS has `expansion.css` SHA-256
`f7b2686b9bb179a26718b3923d719b2655512e13db84b46dfcbcce74ff29dd5c`;
`scene-navigation.css` retains the round-2 fingerprint above. The final local
build manifest is
`2c2e327fba439786833b66f686535a46fe4cd14d78b4adb0bdfc8fba3939c683`.
The 14 focused mobile-shell tests and both smoke syntax checks were repeated
after the last CSS edits and passed. A source comparison also confirmed every
previously committed line in the four edited documents remains in order.

`python3 tools/serve.py --port 4211` exited **1** with
`Could not find a free local port.` The sandbox remains unable to serve the
page; no browser workaround was attempted. **No round-3 browser smoke or
negative control ran here.** Claude must rerun the expanded landscape matrix,
its baseline failure, wider regressions and the round-2 regression suites on
the new tree. Earlier sandbox launch failures remain historical observations.

The new smoke defaults to the five contract sizes plus **568×276**, each with
both inset sets. It adds all three resume-strip states, a combined receipt and
pending case at 568×320 with insets, lobby and arena-path controls, quest pages,
reward tickets and activity roster text. Main scene pages/dock returns run
once; resume fixtures inspect each module's first page to avoid multiplying
the entire list walk. Full prose and modal assertions run at the original
five sizes; the sub-300px case covers scene controls and resume pressure.
Additional scene/control cases are `LANDSCAPE_SIZE=701x300` / `740x300` /
`844x300` / `732x280`, and
390×300 / 320×300 fallback checks without insets. Transparent controls and
disabled-control footprints are checked, but this is still a bounded fixture
suite, not a claim to detect every way CSS can hide content.

**Deferred L11:** the WX-01 odds dialog's 明白了 overlaps 下頁 at **568×320
and 667×331 with 0/47/21/47px insets**, in both engines on round 2 and baseline
`998b614`. It needs a separate dialog table/footer change. The expanded smoke
checks its entry link but does not claim the dialog pager passes. Modal/text
fit below 320px, other unlisted window sizes, physical phones and live hosting
remain unverified. Portrait collection/list fit is still item 18. Finding-by-
finding layout changes are in
[NAVIGATION](NAVIGATION.md#landscape-review-follow-up--2026-10-15-round-3-pending-review).

## v0.6.0 integration · 2026-10-13

Branch `docs/v060-integration`, from `origin/main` **`0281798`** (PR #15's
merge), for the documentation integration of D1, N1, D2 and D3 into the
v0.6.0 plan ([RELEASE-NEXT](RELEASE-NEXT.md), revised 2026-10-13). The
branch's commits change documents only. Nothing was pushed, merged or
deployed. Beyond loopback, this pass itself sent one unauthenticated
`GET https://mythseal.com/release.json` with a generic User-Agent, and
Wrangler ran its own update check during `npm run preview -- --dry-run`
(below), a request outside the project's services whose destination was not
captured. Two sources
of evidence are kept apart below: checks this pass ran, and checks the
orchestrating session ran on `11d86d9` and handed over
(`git rev-parse 11d86d9^{tree} 0281798^{tree}` prints `3c211f98…` twice, so
the trees are identical).

**Environment (this pass).** macOS 26.6.2 (Darwin 25.6.0), Node 26.0.0,
Python 3.14.6, Playwright 1.63.0 with installed Google Chrome 155.0.8059.40
and Playwright WebKit 26.6, all headless; synthetic saves only.

**Merges.** `git log --first-parent --format='%h %p' origin/main` shows PR
#10 (`7712a7b b40c4d2 3140613`), PR #11 (`335d2b7 7712a7b a14ebe7`), PR #12
(`e785b27 335d2b7 f2b0e49`), PR #14 (`a7bda4b e785b27 3cb2561`) and PR #15
(`0281798 a7bda4b 11d86d9`), each a two-parent merge. `git merge-base
--is-ancestor 7a7d03e 0281798`: exit 0, so Q1's fence is in `main`.

**Public build at each merge** (`npm run build`, each exit 0, in one detached
scratch worktree, `dist/` deleted after each, the worktree removed
afterwards):

| Merge | Files | Bytes | PNG | Manifest |
| --- | --- | --- | --- | --- |
| `7712a7b` (Q1) | 83 | 74,389,154 | 23, 73,418,493 B | `10f594fc…4014` |
| `335d2b7` (D1) | 84 | 74,408,267 | 23, 73,418,493 B | `2beb9777…bb80` |
| `e785b27` (N1) | 84 | 74,414,617 | 23, 73,418,493 B | `939f26f8…f49c` |
| `a7bda4b` (D2) | 88 | 74,456,379 | 23, 73,418,493 B | `5b403015…9c39` |
| `0281798` (D3) | **90** | **74,496,049** | 23, 73,418,493 B | `e05db797…8746` |

D1 adds `nav-stack.mjs`; N1 adds no file and changes `index.html`, nine
stylesheets and `app.mjs` (+61 B); D2 adds `platform.mjs`, `save-status.mjs`,
`save-ui.mjs` and `saves.css`; D3 adds `battle-teaching.mjs` and
`battle-teaching.css`. From `7712a7b` to `0281798`: +106,895 B, seven files
added (72,648 B), existing files +34,247 B.

**First screen** (the method of RELEASE-NEXT §13: a scratch Node script over
the static import graph from `bootstrap.mjs`, its `import('./app.mjs')`,
`index.html`'s stylesheets and `mark.svg`, compressed with `node:zlib` gzip
level 6 and brotli quality 11; exit 0). It reproduces `8afbabc` (57 files,
929,264 / 267,540 / 228,341 B) and `b527dc3` (60 files, 970,661 / 282,691 /
240,926 B) exactly. At `0281798`: **67 text files, 1,077,556 B raw, 322,718 B
gzip, 274,196 B brotli**; with the two PNGs (7,085,957 B) **7,408,675 B
(7.07 MiB) gzip and 7,360,153 B (7.02 MiB) brotli**, against the 1,572,864 B
budget. No public file's diff from `7712a7b` adds an image reference (`url(`,
`assets/`, `.png`, `.webp`, `.svg`: no match). No browser measured it.

**Other measurements at `0281798`:**

- `WRANGLER_SEND_METRICS=false npm run preview -- --dry-run`, no
  `hosting/.dev.vars`: exit 0, `Total Upload: 910.52 KiB / gzip: 189.56 KiB`
  (906.25 / 188.52 KiB at `8afbabc`). The Worker's 14-module static import
  graph from `server/account-api.mjs` is unchanged from `7712a7b`. Wrangler's
  banner reported a newer release, so it made its own version check.
- From v0.5.1: 223 commits (202 non-merge); 83 of the 90 allowlisted runtime
  files changed (71 added, 12 modified), +8,486/−390 lines.
- `curl -A 'Mozilla/5.0'` of `https://mythseal.com/release.json`, about
  05:23 UTC: HTTP 200, `clientVersion` `0.5.1`, `gitCommit` `ea485586…`, 19
  files, 11,130,757 B, manifest `7c18fceb…4e88`. Live is still v0.5.1.
- `grep -n "import('[./]" tools/*.mjs`: 24 lines, 25 in-page imports, 11
  smokes (16 at `b527dc3`). Loopback guards: 22 of 26 smoke scripts.

**Browser suites run by this pass** at `0281798`, against
`python3 tools/serve.py --port 4205` from this worktree (started after
checkout, stopped afterwards), `GAME_URL=http://127.0.0.1:4205`,
`PLAYWRIGHT_BROWSERS_PATH` unset and no `test-results/webkit-runtime` folder,
one suite at a time; `test-results/` deleted afterwards:

| Command (Chromium, then WebKit) | Exit | Wall time | Result per engine |
| --- | --- | --- | --- |
| `npm run test:expansion` | 0 | 215 s | 16 PASS lines (899 and 892 layout checks). WebKit passes `360x740` and `360x640`: RELEASE-NEXT A6's 43.08 px tab is gone |
| `npm run test:map-piece` | 0 | 57 s | 8 PASS lines. WebKit launched from Playwright's default cache: A6's launch failure is gone |
| `npm run test:wx01` | 0 | 205 s | 17 PASS lines, 6 recovery checks and 10 box checks; empty error lists |
| `npm run test:inheritance` | 0 | 54 s | 9 PASS lines |
| `npm run test:collection-display` | 0 | 35 s | 10 PASS lines |
| `npm run test:liaozhai` | 0 | 57 s | 14 PASS lines |
| `npm run test:honglou` | 0 | 40 s | 14 PASS lines |

**Checks the orchestrating session ran** on `11d86d9` (same tree), as handed
over; this pass did not repeat them:

- GitHub Actions did not start PR #15's CI job: "The job was not started
  because an Actions budget is preventing further use." (run 38350385399).
- Every step of `.github/workflows/ci.yml`, locally: `npm test` 603/603;
  `tools/test-backup-sql.sh` on a throwaway loopback PostgreSQL 16.14, TCP only
  (CI uses `postgres:17`); Python unittest 9 OK; `npm run test:contracts`;
  `npm run build`, 90 public files; `npm run preview -- --dry-run` and
  `npm run deploy -- --dry-run`, exit 0 with `WRANGLER_SEND_METRICS=false`;
  `node --check` on all modules; `py_compile` of `serve.py`; `bash -n
  Play.command`. Node 26.0.0 where CI uses 22; no `npm ci`.
- Browser suites against `python3 tools/serve.py` on `127.0.0.1:4204`,
  Chromium as installed Chrome and WebKit 26.6, all exit 0 (the scripts choose
  the device: `test:back`, `test:shell` and `test:coach` emulate a Pixel 7 in
  Chromium and an iPhone 15 in WebKit, and the others set their own
  viewports): `test:coach` 16 checks per engine;
  `test:back` 21 in Chromium and 20 in WebKit; `test:saves` 20 groups per
  engine; `test:shell` 26 per engine; `test:commands` 13 groups per engine;
  `test:battle-table` 40/40 per engine; `test:viewport` 23/23 per engine;
  `test:browser` (Chromium, 14 suites) 91 PASS lines.
- `npm run audit:content`: 150 entries, no findings.

**Documentation.** RELEASE-NEXT is revised for D1, N1, D2 and D3 (its §13 lists every
check above); the docs index, the roadmap's D1, N1, D2 and D3 status lines and
a new [handover checkpoint](HANDOVER.md#v060-integration-checkpoint--2026-10-13-local-only)
are brought up to the merges. The dated N1, D1, D2 and D3 entries below were
written on their branches before PRs #12, #11, #14 and #15 merged them, and
their "not merged" lines are left as written. A citation re-check mapped every
`path:line` in RELEASE-NEXT from `7712a7b` through `git diff -U0` to
`0281798` (233 citations; 44 drifted or touched by a change, now fixed). On
the documentation tree, before committing:

- `node --test tests/*.test.mjs`: exit 0, **603/603**.
- `npm run build`: exit 0, 90 public files, manifest `e05db797…8746`.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `git diff --check`: clean; a scratch Markdown link and anchor check over the five changed documents finds all 459 local link targets and anchors.

**Not run by this pass:** the SQL harness, `npm run deploy -- --dry-run`,
`test:browser`, `test:commands`, `test:back`, `test:saves`, `test:shell`,
`test:coach`, `test:battle-table` and `test:viewport` (all run by the
orchestrating session, above), `test:atelier`, a browser first-screen
measurement, `wrangler deploy --dry-run` on `wrangler.jsonc`, hosted CI (it
cannot start), physical devices, real Safari, a rollback in a browser, and
anything hosted beyond the one `GET`. PR #13 (`mobile/cloud-pipeline`) was
not read.

**Review round 1 (same day).** An independent review of the branch verified
fifteen findings, two of them repeats of others and two rated medium, all in
documents. The fixes are in RELEASE-NEXT and, because both are new on this
unmerged branch, in place in this entry and the
[handover checkpoint](HANDOVER.md#v060-integration-checkpoint--2026-10-13-local-only):

- RELEASE-NEXT A5 and §6 said every public build before v0.6.0 exported a v3
  or v4 file; all three tags are profile v3 (`git show
  <tag>:progression.mjs`), and v4 is only a local namespace `load()` migrates.
- C3 said the Node test checks S10's v0.5.1 file byte for byte against `git
  archive v0.5.1`; that was a one-time check with a scratch script in D2's
  third review, recorded in [that review's entry](#d2-third-review-fixes--2026-10-12)
  (finding 4), in LOCAL-COMMANDS §19 and in a comment
  (`tests/save-durability.test.mjs:90-94`). No test repeats it. (Corrected the
  same day in review round 2: this said only a comment records it.)
- The descriptor wording above: only `test:back`, `test:shell` and
  `test:coach` load the Pixel 7 and iPhone 15 descriptors.
- This entry's first paragraph left out Wrangler's own update check.
- The plan's "D1–D3" totals included N1's 6,350 B; A6's Verify had no path
  for an owner-accepted local CI record; §3 and C5 assumed hosted CI; G11 and
  GO item 7 left out phone items whose lists are not in the M5.1 checklist;
  the landscape fault below 701 px and D2's and N1's review cap were before
  no owner decision. RELEASE-NEXT now has owner decision 17 for the fault,
  and its §12 item 1 lists each packet's phone items and the review-cap risk.

Checks on the corrected tree, before committing the record: `node --test
tests/*.test.mjs` exit 0, **603/603**; `npm run build` exit 0, 90 public
files, 74,496,049 B, manifest `e05db797…8746` (`dist/` deleted afterwards);
`npm run audit:content` exit 0, 150 entries, no findings; `git diff --check`
clean; the scratch link and anchor check finds all 474 local link targets and
anchors in the five changed documents. RELEASE-NEXT's §13 has the source
checks behind each correction. No browser suite, server or network request
was needed for this round.

**Review round 2 (same day).** A second independent review verified six
low-severity findings, all in documents:

- **Correction to the [D2 third review fixes](#d2-third-review-fixes--2026-10-12)
  entry (2026-10-12), finding 4,** which stays as written: "both 5,782 B" is a
  character count. v0.5.1's export wrote `new Blob([JSON.stringify(loadProfile(), null, 2)])`
  (`git show v0.5.1:app.mjs` line 459), and a Blob writes a string as UTF-8.
  For a new journey at the test's clock the stored object and the download are
  each **5,790 B** and 5,782 characters; the only non-ASCII text is the deck
  name 山海初陣, 3 bytes a character. The byte-for-byte equality it records
  holds: a scratch rerun on 2026-10-13 over `git archive v0.5.1 '*.mjs'` found
  the test's `v051Download` string equal to v0.5.1's download. The same
  mislabel is in the comment at `tests/save-durability.test.mjs:94` ("5,782 B"),
  which this documentation pass does not edit. RELEASE-NEXT C3 now gives
  5,790 B and says the check was a scratch script, recorded in that entry, in
  LOCAL-COMMANDS §19 and in the comment; the round-1 bullet above is corrected
  in place.
- RELEASE-NEXT A6's Verify, as round 1 left it, needed a green GitHub Actions
  run or the owner's acceptance of a local record (§12 item 14), both owner
  acts, inside Phase A, which runs without hosted access before B0 takes that
  decision. A6's Verify is local again (the job defined, every §10 step 3
  suite exiting 0 against the preview on the A6 commit); the hosted run, or
  the accepted local record, stays in B1, which already required it.
- A1's Verify, after round 1's insertion, read as if `test:back`,
  `test:saves`, `test:shell` and `test:coach` ran inside `test:browser`; it
  now says `test:browser` runs none of them (its `package.json` script chains
  14 smokes without them).
- G10 cited NAVIGATION's general Checks section for `test:back`, which names
  no `test:back`; it now also cites the Back model's own "Checks" paragraph.
- RELEASE-NEXT named only N1's landscape fault below 701 px, not its other
  recorded limit, vertical fit, which v0.6.0 would also ship to players for
  the first time. It is now owner decision 18, in G11, B0, A7 and GO item 7,
  and §12 item 1 says the M5.1 "Short screens" row is a measured fault, not a
  phone check; the [handover checkpoint](HANDOVER.md#v060-integration-checkpoint--2026-10-13-local-only)
  and ROADMAP's N1 line say so too. Re-measured on the tree of `0281798`,
  emulation only, with `python3 tools/serve.py --port 4205` (stopped
  afterwards): `npm run test:shell` exit 0, 26 checks per engine, its NOTE
  lines as [NAVIGATION](NAVIGATION.md#mobile-shell) records them; and a
  scratch Playwright script seeded as the shell smoke seeds, in installed
  Chrome (Pixel 7) and WebKit 26.6 (iPhone 15). With N1's fixture (all 29
  WX-01 printings) the collection's `cards` list flags at 412×790, 393×780,
  360×780, 412×839 with 48/34 px insets and 393×852 with 59/34 px in both
  engines, not at 412×800, 393×800 or 412×839; in Chromium its 361 px tile
  runs 8–35 px past the frame. A new 16-card journey flags at none of these
  sizes in either engine.

Checks on the corrected tree, before committing the record: `node --test
tests/*.test.mjs` exit 0, **603/603**; `npm run build` exit 0, 90 public
files, manifest `e05db797…8746` (`dist/` deleted afterwards); `npm run
audit:content` exit 0, no findings; `git diff --check` clean; the scratch link
and anchor check finds all 487 local link targets and anchors in
RELEASE-NEXT, this file, HANDOVER, ROADMAP and the docs index. This round's
additions here and in HANDOVER moved 16 of RELEASE-NEXT's `HANDOVER.md:N` and
`VALIDATION.md:N` citations; each was re-pointed and checked to cite the same
text. The scratch scripts and their output were deleted. Network: loopback
only.

**Review round 3 (same day).** A third independent review verified seven
findings in documents, one of medium severity and six low (some were
reported more than once):

- **Correction to the round-2 note above,** which stays as written: its last
  paragraph says that round moved 16 of RELEASE-NEXT's `HANDOVER.md:N` and
  `VALIDATION.md:N` citations and re-pointed each. It moved 19 (medium). The
  remap read only `[X.md:N](X.md)` links, so three bare `` `:N` ``
  continuations after a HANDOVER link kept their numbers and cited other
  text: §1's `:306-348` (the Q0 checkpoint) and `:1157-1254` (the WX-01
  section), and G5's `:1270-1272` (hosted acceptance of old and new
  backups), whose text had moved to `:319-361`, `:1170-1267` and
  `:1283-1285` (each pair's `diff` against
  `git show 50c3cf6:docs/HANDOVER.md` is empty). They are re-pointed, and
  RELEASE-NEXT's header and its §13 round-2 row now say 19. The scratch
  citation scan now reads links, `path:N` code spans and bare continuations,
  and pairs each citation with the same one at `50c3cf6`.
- **Correction to the round-2 note's vertical-fit figures.** "Its 361 px tile
  runs 8–35 px past the frame" holds against the list's box, which includes
  7 px of top padding; the controller pages by the box less its padding
  (`viewport.mjs:101-102`): 353, 343, 343, 326 and 328 px at the five
  flagged sizes. The band is also wider than N1's "roughly 741–790px", which
  was its last flagging size. Re-measured on the code tree of `0281798`
  with `python3 tools/serve.py --port 4205` (stopped afterwards) and a
  scratch Playwright script seeded as the shell smoke seeds (N1's fixture;
  Pixel 7 in installed Chrome, iPhone 15 in WebKit 26.6; deleted
  afterwards), the `cards` list flags at 412×741, 360×741, 412×789–791,
  412×795, 412×797, 393×797 and 360×797, and not at 412×740, 360×740 (the
  compact cards), 412×798, 393×798, 393×799, 360×798, 412×800 or 393×800,
  with the same figures in both engines. At 741 px the tile runs 49 px under
  the pager's top; from 791 to 797 px it overruns the box by 7 to 1 px and
  stays above the pager. RELEASE-NEXT §1 and §12 item 18 and ROADMAP's N1
  line now say about 741–797 px. N1's own records (NAVIGATION's Limits and
  the N1 column of the M5.1 checklist's "Short screens" row) are left as
  written.
- RELEASE-NEXT §13's closing "Not run for the 2026-10-13 revision" still
  listed `test:shell`, which review round 2 ran (99 s); it now limits that to
  the first pass, and §10's 2026-10-13 timings include the 99 s.
- Owner decisions 15–18 can each mean new code but were taken at B0, after
  A7 and A8, with no way back through Phase A. A0 now takes their
  keep-or-change choices before any Phase A work; B0 keeps whether v0.6.0
  waits for D3's playtest, and a B0 answer that needs code returns to Phase
  A, redoing at least A7 and A8 on the new candidate before B1.
- ROADMAP's Q1 status line still called the Q1 integration check the newest
  entry in this file; it now calls it Q1's last.
- No packet ran in Firefox, desktop or Android, and the plan did not say so.
  RELEASE-NEXT §12 item 1 and the
  [handover checkpoint](HANDOVER.md#v060-integration-checkpoint--2026-10-13-local-only)
  now name the gap for the owner.

Checks on the corrected tree, before committing the record: `node --test
tests/*.test.mjs` exit 0, **603/603**; `npm run build` exit 0, 90 public
files, manifest `e05db797…8746` (`dist/` deleted afterwards); `npm run
audit:content` exit 0, 150 entries, no findings; `git diff --check` clean;
the scratch link and anchor check finds all 494 local link targets and
anchors in RELEASE-NEXT, this file, HANDOVER, ROADMAP and the docs index
(the same script finds 487 at `e1aba12`, as round 2 recorded). This round's
own additions here, in HANDOVER and in ROADMAP moved RELEASE-NEXT's
citations of those files again: 17 HANDOVER ones by 6 lines, both
VALIDATION ones by 65 lines and G3's ROADMAP one by 1. Each was re-pointed,
and the three-form scan pairs all 21 of the plan's citations of these files
with the same citation at `50c3cf6` and finds every one citing the same
text. `grep -rli firefox tools/ package.json .github/` finds nothing. The
scratch scripts and their output were deleted. Network: loopback only.

## D3 first-battle teaching · 2026-10-12

Branch `d3/first-battle-teaching`, from `origin/main` `335d2b7`; packet D3,
approved by the owner on 2026-10-11 for the proposed v0.6.0 scope. Source
commits `d240078`, `c1284ca`, `cc85bc3`, `d1b7f35`, `4fc692d` and `0029ef0`
(coach copy only); the documentation commits after them change no served,
test or tool file. Not merged, pushed or deployed; no hosted check, no network
request beyond the loopback server. Design:
[battle-table plan](BATTLE-LAYOUT-PLAN.md#first-battle-teaching--2026-10-12).

**Environment.** macOS 26.6.2 (Darwin 25.6.0), Node 26.0.0, Python 3.14.6,
Playwright 1.63.0, installed Google Chrome 154.0.8037.98 for Chromium and
Playwright WebKit 26.6, all headless. `python3 tools/serve.py --port 4204`
from the worktree, started after both `battle-teaching.*` files entered the
allowlist; `GAME_URL=http://127.0.0.1:4204` for every browser suite. Synthetic
saves only.

**Problem, as briefed.** The packet's 2026-10-11 measurements (an iPhone 15
WebKit playtest losing 8, 6 and 10 HP in round 1; the 400- and 300-game engine
simulations) are quoted in the plan. They were not re-run here.

**Checks at `0029ef0`:**

- `node --test tests/*.test.mjs`: exit 0, **569/569**, 16 of them new:
  11 in `tests/battle-teaching.test.mjs`, 2 in `tests/battle-table-view.test.mjs`,
  N23–N24 in `tests/nav-stack.test.mjs` and 1 in `tests/viewport.test.mjs`.
  `tests/engine.test.mjs` and `engine.mjs` are unchanged from `335d2b7`. The
  formula equals `resolveRound`'s player attack, damage and cost for every
  open announced card × draft × three hidden bids over 60 seeded matches and
  rounds 1–3 (more than 5,000 drafts); without an announced card it equals
  `previewMove`'s, is exact exactly when every possible reply agrees (both
  kinds over 100 cases each) and is otherwise labelled 預計. Every visible form
  is parsed and evaluates to the engine's number, including a clamped attack
  of 1. Two different hidden AI bids give the same formula. The tip equals
  match state after more than 200 seeded rounds, and a recording proxy shows
  it reads only `phase`, `next.round`, `rounds` and both sides' `pills`.
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, **86 public files** (84 plus `battle-teaching.mjs`
  and `battle-teaching.css`), manifest `5a0d2843…be891`.
- `git diff --check 335d2b7 HEAD`: exit 0.
- `npm run test:coach` (new; `tools/coach-smoke.mjs`, Chrome with the Pixel 7
  descriptor, then WebKit with the iPhone 15 descriptor): exit 0, **7/7 checks
  in each engine**, 18 s for both. On a fresh journey's first 霧隱渡口 battle the
  marks came in order ① → ② → ③ → ④; a hit test at the centre of each taught
  control (every hand card, ＋, Commit, then 繼續 in the reveal) reached it,
  and a tap on it advanced the mark. The hint box was taller than 1 px,
  inside the status row and the viewport, with no clipped sentence, and 跳過
  was a 44 px target clear of 對弈紀錄. The estimate equalled the engine's
  attack at mark ①, after two pills and in a later battle, and 預計 appeared
  exactly when the number was not exact. After the round-1 reveal the tip's
  `data-opponent-pills` and text equalled the saved match state. 繼續 recorded
  `done`; 跳過 recorded `skipped` and wrote only `shanhai.coach.v1`, with the
  profile and battle snapshot bytes unchanged; so did Back on the table's mark
  (the next Back opened keep/abandon) and Back on the reveal's mark (the tip
  stayed and the next Back held the result). History depth was 2 with a mark
  on the table and 3 over the reveal, and one less once the mark closed. No mark returned after
  completion or 跳過, after a reload in round 1, or in a restarted first battle
  (abandoned, so `stats.played` stayed 0). A 霧隱渡口 battle after one played
  battle, and a first practice match, showed no mark but the hint, the formula
  and (after round 1) the tip. A result left on 旅途所得, then a lost match:
  the loss opened on 勝負已定 with 悟 and its advice visible, and its own
  旅途所得 tab existed. With `viewport.forget` removed from `matchEndModal`, that
  check failed (Chromium) and the other six passed; restored, it passes.
- `npm run test:battle-table`: exit 0, **40/40 in Chrome and 40/40 in WebKit**
  (256 s). Its Mist Gate fixture is a first battle, so it now runs with the
  coach mark on the table at the six contract sizes; the 32-size sweep still
  finds every decision input hit-testable, no row overlap and the attack
  estimate's label whole on one line beside one-, two- and three-digit
  numbers.
- `npm run test:back`: exit 0, 16 checks in Chrome (including the bfcache
  checks) and 15 in WebKit.
- `npm run test:viewport`: exit 0, 23/23 in Chrome and 23/23 in WebKit.
- `npm run test:browser` (Chrome, the 14 suites chained with `&&`): exit 0,
  91 `PASS` lines; every error list printed empty.

`test:coach`, `test:battle-table`, `test:back`, `test:viewport` and
`test:browser` also passed (same counts) at `4fc692d`, before `0029ef0`
changed the wording of mark ②.

**Scratch evidence (not committed).** Before writing the smoke, a scratch
script measured the hint and the formula at 390×844, 360×640, 360×540,
844×390, 568×320, 768×1024 and 1440×900, with and without the coach: the hint
was 14 px tall on one line, or 28 px for a coach mark on a portrait phone, and
the formula's text box stayed inside its cell (the cell is 111 px wide at
568×320, where the compact forms are used).

**Not run or not shown:** the owner's playtest with at least three first-time
players, which is the real exit and is pending; physical iPhone and Android
phones, real Safari, Firefox, VoiceOver and TalkBack; the WebKit runs of
`test:browser`'s suites (only `test:coach`, `test:battle-table`, `test:back`
and `test:viewport` ran in WebKit); `test:commands`, `test:wx01`,
`test:inheritance`, `test:collection-display`, `test:expansion`,
`test:map-piece` and the literary preview smokes; `tools/battle-measure.mjs`
(input latency and first paint were not re-measured); deploy dry runs, the
SQL harness and CI.

**Review round 1 fixes · 2026-10-13.** Review round 1 reported eight findings
on `98df03b`, and independent reproductions confirmed all of them. They are
five defects: two pairs of findings describe the same one. They are fixed in
source commit **`9104ef0`** (`battle-teaching.mjs`, `app.mjs`,
`tests/battle-teaching.test.mjs`, and comments in `battle-teaching.css` and
`nav-stack.mjs`) and smoke commit **`f421044`** (`tools/coach-smoke.mjs`). The
documentation commit after them changes no served, test or tool file. No
allowlist change. Environment as above; `python3 tools/serve.py --port 4204`
started fresh from the worktree for these runs.

- **A clamped attack showed a false sum** (reported as medium and as low).
  When the terms add up to less than 1 (for example an announced 月蝕 −6 at 0
  pills), the engine counts 1, but every visible form ended `＝ 1` or showed
  the bare terms beside 1: `（力 6 − 1）×（1＋0 丹）− 6 ＝ 1` is really −1, and
  `6×1−6` is 0. The reviewers' simulations (the default deck against legacy or
  default decks, drafts at 0 pills) found it in about 4–7 % of opponent-led
  rounds, and never in the coached round 1. Every form now states the true sum
  and the minimum:
  `（力 6 − 1）×（1＋0 丹）− 6 ＝ −1 → 最低 1`, `(力6−1)×(1+0丹)−6＝−1→最低1`, …
  `5×1−6→最低1`. **Correction:** the entry above says "Every visible form is
  parsed and evaluates to the engine's number, including a clamped attack of
  1". That was not true: the test compared `Math.max(1, value)`, and its fixture
  pinned the false text. The test now requires each form's sum to equal the
  attack, or to be under 1 with the minimum shown. The announced-card sweep
  must now include clamped drafts, and both reviewers' fixtures are pinned. With
  the old `formulaVariants`, 2 of the 11 tests in that file fail.
- **With Fury on, the cost line hid the pills left** (low and medium). The
  `怒擊 傷 N · ` prefix pushed `剩 M 丹` behind the ellipsis of `#cost-note` on
  every phone size measured, in both engines. Under 600 px tall, where the
  player's caption yields, the pills left were then shown nowhere as a number
  (only as pill capsules). The cost
  line is the pre-D3 `共消耗 N 丹 · 剩 M 丹` again, and the Fury toggle's note
  states the damage while Fury is on (`另付 3 丹 · 傷害 7`, or `預計傷 7`); off,
  it still states the rule. `test:coach` now turns Fury on with 0 (or 1) and 9
  pills on the device and at 360×640 and 360×560. It checks that the cost line
  reads exactly the cost and the pills left with `scrollWidth ≤ clientWidth`,
  and that the Fury note names the engine's damage inside its button, clear of
  the switch. With the old cost text, `test:coach` fails in Chromium at the
  first of these checks (Pixel 7, 412×839).
- **Coach mark ② was cut at 360 px in Chromium** (medium twice; one verifier:
  low). `0029ef0` made it 33 characters. At 360 px the hint is 193 px wide,
  Chromium needed three lines, and the two-line clamp hid 盡。. WebKit fit it,
  by about 1 px. The copy is now 按＋投入仙丹：攻擊＝力×（1＋丹）。十二丹撐四回合，莫一次押盡。
  (32 characters). `test:coach` now measures every copy of marks ①–③ (both
  leaders, both commit labels) in the real hint at 360×640 and 360×560, and
  walks ①–③ there. With the old copy it fails in Chromium ("the pills copy …
  fits two lines, not 3"). The unit test's character count is now only a
  budget (at most 32). **Correction:** the entry above found the coach sentence
  unclipped only on the two device sizes (412 and 393 px wide). From
  `0029ef0` on, the claim in the plan and in code comments that the copy fits
  two lines at 360 px was false in Chromium, and `test:battle-table`'s 40/40
  did not check clipping.
- **Back during the animated round-1 reveal skipped mark ④ unseen** (low).
  Mark ④ counted as a Back layer as soon as the result opened, while the footer
  still hid it, so Back recorded 跳過 and ④ never showed. It now counts only
  once the reveal has completed, and the completed reveal queues the history
  sync, which pushes its entry on the commit's user turn. With full motion and
  normal pace, `test:coach` presses Back while `data-reveal-state` is
  `animating`. The history depth stays 2, nothing is recorded, ④ and 知道了
  then show, and the next Back closes ④ as 跳過 while the result stays. In a
  second run without that Back, the depth goes from 2 to 3 when ④ shows. With
  the old `dialogCoach`, `test:coach` fails ("no coach layer while mark ④ is
  hidden: … depth 2 (now 3)").
- **預計 and the announced-card formula were untested in the browser**
  (medium; one verifier: low). Every formula check had run on an exact,
  player-led draft. `test:coach` now selects 青霄 in round 1 of the first
  battle, with 霜璃 still in the opponent's hand. It requires the visible line
  to start with 預計 and `data-attack-exact` to be `false`. In the opponent-led
  round 2 it checks every open draft against `resolveRound` with the stored AI
  move, as exact and with 已計對手亮牌. With the `<b>預計</b>` prefix removed
  from `app.mjs`, `test:coach` fails at 青霄. With `announcedCardId: null` in
  the formula call, it fails in round 2. **Correction:** the entry above says
  "預計 appeared exactly when the number was not exact". The assertion held
  only trivially: no number in that run was 預計.

Each failure above came from reverting only that fix (for the last item,
removing only that wiring) in the worktree, before the commits; the file was
then restored, and the suites below ran on the committed code.

Checks at `f421044`, all browser suites with `GAME_URL=http://127.0.0.1:4204`:

- `node --test tests/*.test.mjs`: exit 0, **569/569**. No test was added; the
  formula, cost, Fury-note and copy tests in `tests/battle-teaching.test.mjs`
  were tightened as above.
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, 86 public files, manifest `d73d6946…f571`.
- `git diff --check 98df03b f421044`: exit 0.
- `npm run test:coach`: exit 0, **9/9 checks in each engine** (Chrome
  154.0.8037.98 with Pixel 7, then WebKit 26.6 with iPhone 15), 36 s for both.
- `npm run test:battle-table`: exit 0, 40/40 in Chrome and 40/40 in WebKit
  (286 s). At its six contract sizes it turns Fury on for every open card at 3
  pills, and its Fury-switch check (the note inside its button, clear of the
  switch) passed with the new note.
- `npm run test:back`: exit 0, 16 checks in Chrome and 15 in WebKit.
- `npm run test:viewport`: exit 0, 23/23 in Chrome and 23/23 in WebKit.
- `npm run test:browser` (Chrome, 14 suites): exit 0, 91 `PASS` lines; every
  printed error list was empty.

Not run or not shown: the owner's playtest with first-time players (still the
real exit); physical phones, real Safari, VoiceOver and TalkBack; layouts
narrower than 360 px (the 340 px minimum) and fonts other than the headless
engines'; the WebKit runs of `test:browser`'s suites; `test:commands`,
`test:wx01`, `test:inheritance`, `test:collection-display`, `test:expansion`,
`test:map-piece` and the literary preview smokes; `tools/battle-measure.mjs`;
deploy dry runs, the SQL harness and CI.

**Review round 2 fixes · 2026-10-13.** Review round 2 reported five findings
on `4dba880`, and independent reproductions confirmed all five. They are three
defects: two pairs of findings describe the same one. They are fixed in source
commit **`94456a6`** (`battle-teaching.mjs`, `battle-teaching.css`, `app.mjs`,
`battle-ui.mjs`, `tests/battle-teaching.test.mjs`,
`tests/battle-table-view.test.mjs`) and smoke commit **`bd91390`**
(`tools/coach-smoke.mjs`). The documentation commit after them changes no
served, test or tool file. No allowlist change. Environment as above;
`python3 tools/serve.py --port 4204` started fresh from the worktree for these
runs.

- **Coach mark ② could be skipped for good** (low, twice). It is the only mark
  that says what pills do (攻擊＝力×（1＋丹）, 十二丹撐四回合). ＋, the slider or
  怒擊 on ① went straight to ③. A commit on ① went straight to ④: a card is
  already chosen and the pills start at 0, so the commit button is live under
  ①. 繼續 then recorded `done`, and ② never showed. Now ① moves only to ②,
  whichever of the card, ＋, the slider or 怒擊 is used. A commit straight
  from ① shows ④ and owes ②, recorded as `{"owed":"pills"}` under
  `shanhai.coach.v1`. 繼續 or 知道了 (its accessible name then reads
  知道了，下一回合再說仙丹) opens round 2's table on ②. That ② is announced
  with the round's start, stays while pills are set and across a reload, and
  round 2's commit records `done`. One reviewer's note on weight: the 0 of 300
  games is for a player who never adds pills; 0 in round 1 and then an even
  spread won 82 %. So what this path lost was the ② sentence, not a winnable
  game. New unit tests cover the transitions, the owed start and the memory.
  `test:coach` now commits from ①, reloads in the reveal, taps 知道了, finds ②
  on round 2's table, adds a pill, reloads, commits, finds `done` and no mark in
  round 3; it also checks ＋ on ① and the slider on ① (at the narrow sizes
  below). With only the transition rule reverted (① to ③ on pills or 怒擊, ① to
  ④ on a commit, nothing owed), the new unit test fails (1 of 13 in
  `tests/battle-teaching.test.mjs`) and `test:coach` fails in Chromium at "a
  commit from ① owes ②". **Correction:** the finding says it was first raised
  in round 1, which the round-1 fix record above does not list. The plan
  described the skip-ahead as intended, and the smoke encoded it ("commit
  straight away" expected ④ after ①; ＋ on ① expected ③).
- **Coach mark ② was cut on phones 340–354 px wide** (medium and low; one
  verifier rated the medium one low). The two-line clamp hid 盡。 below about 355 px in Chromium (for
  example Playwright's Pixel 4 at 353×745) and below 349 px in WebKit, down to
  the supported 340 px minimum. The clamp is now three lines on portrait
  phones: three 14 px lines (42 px) fit the status row's 44 px, so the row
  stays 45 px with its 1 px rule. At 340×640 mark ②'s hint is now 42 px tall
  with 42 px of text in both engines, ending 莫一次押盡。. `test:coach` measures every copy of
  marks ①–③ (both leaders, both commit labels) at 340×640, 348×760, 353×745
  and 354×640: whole, at most three lines, and the row's height unchanged. At
  360×640 and 360×560 it still requires two lines. With the clamp back at two
  lines, `test:coach` fails in Chromium and in WebKit at "340x640: the pills
  copy (player leads, 封丹 · 落子) shows whole, in 3 lines". **Correction:** the
  open item "narrower layouts … not measured" above is now measured.
- **`test:coach` failed in WebKit about half the time** (medium). Its
  full-motion section measured 跳過 during the table's 3 px entry translate,
  where WebKit gives the 44 px button a height of 43.999996 px. Every coach
  check now first waits until no finite animation runs (the coach outline's
  infinite glow is ignored); the 44 px check keeps no tolerance. With that wait
  made a no-op, 4 of 8 WebKit runs failed with "full motion: 跳過 is a 44 px
  target"; with it, 10 of 10 WebKit runs passed in the worktree before the
  commits. **Correction:** the round-1 record above gives `test:coach` as
  "exit 0, 9/9 checks in each engine" without saying that its WebKit run was
  flaky. At `4dba880` (the smoke is unchanged since `f421044`) the reviewers
  saw 4 of 8, 3 of 17 and 3 of 9 WebKit runs fail.

Each failure above came from reverting only that fix in the worktree before
the commits; the file was then restored, and the suites below ran on the
committed code.

Checks at `bd91390`, all browser suites with `GAME_URL=http://127.0.0.1:4204`:

- `node --test tests/*.test.mjs`: exit 0, **571/571** (two new tests in
  `tests/battle-teaching.test.mjs`; its start and order tests and the reveal-tip
  test in `tests/battle-table-view.test.mjs` were extended).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, 86 public files, manifest `8568ce1d…3bf5`.
- `git diff --check 4dba880 bd91390`: exit 0.
- `npm run test:coach`: exit 0, **12/12 checks in each engine** (Chrome
  154.0.8037.98 with Pixel 7, then WebKit 26.6 with iPhone 15), with empty
  error lists.
- `npm run test:battle-table`: exit 0, 40/40 in Chrome and 40/40 in WebKit
  (246 s). Its Mist Gate fixture runs with a coach mark on the table at the
  six contract sizes.
- `npm run test:back`: exit 0, 16 checks in Chrome and 15 in WebKit.
- `npm run test:viewport`: exit 0, 23/23 in Chrome and 23/23 in WebKit.
- `npm run test:browser` (Chrome, 14 suites): exit 0, 91 `PASS` lines; every
  printed error list was empty.

Not run or not shown: the owner's playtest with first-time players (still the
real exit); physical phones, real Safari, VoiceOver and TalkBack (the owed ②'s
announcement was checked only as `#announcer` text); fonts other than the
headless engines'; the WebKit runs of `test:browser`'s suites;
`test:commands`, `test:wx01`, `test:inheritance`, `test:collection-display`,
`test:expansion`, `test:map-piece` and the literary preview smokes;
`tools/battle-measure.mjs`; deploy dry runs, the SQL harness and CI.

**Review round 3 fixes · 2026-10-13.** Review round 3 reported seven findings
on `5144af9`, all low, and independent reproductions confirmed all seven
(two only in part, as noted below). They are five defects: two pairs of
findings describe the same one. They are fixed in source commit **`b75b6b3`**
(`battle-teaching.mjs`, `app.mjs`, `tests/battle-teaching.test.mjs`) and smoke
commit **`751c40d`** (`tools/coach-smoke.mjs`). The documentation commit after
them changes no served, test or tool file. No allowlist change. Environment as
above; `python3 tools/serve.py --port 4204` started fresh from the worktree
for these runs.

- **The coach record's description was wrong** (low, twice). The doc comment
  on `createCoachMemory`, the plan and a unit-test message said
  `shanhai.coach.v1` became `{}` once the owed ② showed. It stayed
  `{"owed":"pills"}` until round 2's commit (the round-2 reload in
  `test:coach` relied on that), and `{}` was written only when a new first
  battle started at ① after an abandoned one had owed ②. The code was right;
  the descriptions were not. The record's format changed with the fixes below.
  The comment, the plan and the HANDOVER note now list every value and when it
  is written. A new unit test drives the coach as `app.mjs` does and pins the
  writes of the owed path: `{"step":"reveal","owed":"pills"}`,
  `{"step":"pills","owed":"pills"}`, `{"firstBattle":"done"}`, and no `{}`
  while ② shows. The reviewers rated the HANDOVER part weak (its "(or `{}`)"
  was reachable, only undated); it is corrected in the HANDOVER round-3 note.
  One finding also disputed a note in the round-2 writer's report, which is
  not in the repository; that part was not checked here.
- **The owed ② said 十二丹撐四回合 on round 2** (low), where 12 pills must last
  three rounds. Mark ② now counts the player's pills and the rounds left, this
  one included: round 1 still reads 十二丹撐四回合, and the owed ② reads
  十二丹撐三回合. `test:coach` checks that exact sentence on round 2 with the
  saved match at round 2 and 12 pills, and its copy-fit sweeps (360×640,
  360×560, and 340–354 px wide) now measure the round-2 copy too (16 copies
  each). With `app.mjs` passing no pills or rounds to the copy, `test:coach`
  fails in Chromium at "the owed ② says what pills do, over the three rounds
  left". With the fixed text back in `coachCopy`, the new unit test fails.
- **A reload in round-1 planning sent the coach back to ①** (low). Only seen
  or owed was stored, so a player who had reached ② or ③ was put on ① over
  the restored draft. A commit then owed ② again, and round 2 could show ②
  over a disabled ＋ at 剩 0 丹. The record now keeps the coach state of the
  first battle in progress (`{"step":"pills"}`, `{"step":"commit"}`, …; full
  list in the plan), and a resumed battle starts from it; a new first battle
  still starts at ①. A commit from ① now owes ② only at 0 pills without 怒擊,
  which covers a reload that lost the record. `test:coach` picks a card (②),
  reloads (② again), adds a pill (③), slides to 12 pills, reloads (③, 12
  pills restored) and commits: ④'s 知道了 reads 知道了，結束新手指引, the
  record is `{"step":"reveal"}`, 繼續 records `done` and round 2 shows no
  mark. With round-1 planning always starting at ①, `test:coach` fails in
  Chromium at "a reload on ② resumes ②" and 1 of 17 unit tests fails. With
  the 0-pill rule reverted, the same unit test fails (the browser path does
  not reach that rule while the record works).
- **After 知道了 with ② owed, a reload brought ④ back, and Back on it dropped
  ②** (low, twice). 知道了 closed ④ but wrote nothing, so a reload in the
  same reveal showed ④ and 知道了 again, and Back on that ④ recorded
  `skipped`. The record now holds `{"step":"pills","owed":"pills"}` from
  知道了 on, and a resumed reveal in that state shows no mark and still owes
  ②. `test:coach` now reloads a second time after 知道了: no ④ and no 知道了,
  history depth 2; Back holds the result with the record unchanged; 繼續 opens
  round 2 on ②. With the resumed reveal always on ④, `test:coach` fails in
  Chromium and in WebKit at "④ stays closed after a reload that follows
  知道了", and the new unit test fails.
- **The round-1 fix record miscounts its pairs** (low). **Correction:** the
  round-1 fix record above says "They are five defects: two pairs of findings
  describe the same one." Its own list gives eight findings in five defects,
  so three pairs describe the same defect: the clamped sum, Fury hiding the
  pills, and mark ② cut at 360 px.

Each failure above came from reverting only that fix in the worktree before
the commits; the file was then restored, and the suites below ran on the
committed code.

Checks at `751c40d`, all browser suites with `GAME_URL=http://127.0.0.1:4204`:

- `node --test tests/*.test.mjs`: exit 0, **575/575** (four new tests in
  `tests/battle-teaching.test.mjs`; its start and memory tests were rewritten
  for the new record).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, 86 public files, manifest `f46424c4…7bbf`.
- `git diff --check 5144af9 751c40d`: exit 0.
- `npm run test:coach`: exit 0, **13/13 checks in each engine** (Chrome
  154.0.8037.98 with Pixel 7, then WebKit 26.6 with iPhone 15), with empty
  error lists.
- `npm run test:battle-table`: exit 0, 40/40 in Chrome and 40/40 in WebKit
  (247 s), with the coach mark on its Mist Gate fixture's table.
- `npm run test:back`: exit 0, 16 checks in Chrome and 15 in WebKit.
- `npm run test:viewport`: exit 0, 23/23 in Chrome and 23/23 in WebKit.
- `npm run test:browser` (Chrome, 14 suites): exit 0, 91 `PASS` lines
  (296 s); every printed error list was empty.

Not run or not shown: the owner's playtest with first-time players (still the
real exit); physical phones, real Safari, VoiceOver and TalkBack; a browser
run with storage blocked (the 0-pill rule for a reload without the record is
covered by the unit test only); fonts other than the headless engines'; the
WebKit runs of `test:browser`'s suites; `test:commands`, `test:wx01`,
`test:inheritance`, `test:collection-display`, `test:expansion`,
`test:map-piece` and the literary preview smokes; `tools/battle-measure.mjs`;
deploy dry runs, the SQL harness and CI.

**Review round 4 fixes · 2026-10-13.** Review round 4 reported seven findings
on `adb0dd4` (the merge of `origin/main` `a7bda4b`, D2 save durability with
N1, into this branch): two medium and five low. Independent reproductions
confirmed all seven, one only in part (below). They are six defects: two
findings describe the same branch-ref problem. The code fixes are in source
commit **`2e599a1`** (`app.mjs`, `battle-teaching.mjs`, `battle-teaching.css`,
`tests/battle-teaching.test.mjs`) and smoke commit **`d36aa7a`**
(`tools/coach-smoke.mjs`). The documentation commit after them changes no
served, test or tool file. No allowlist change. `engine.mjs` and the AI are
unchanged. Environment as above, except installed Google Chrome is now
155.0.8059.40, and `python3 tools/serve.py --port 4471` was started fresh from
the worktree for these runs (`GAME_URL=http://127.0.0.1:4471`).

- **One slider drag on ① went past ② to ③ before the finger lifted**
  (medium). The slider's `input` listener moved the coach on every value it
  passed: ① to ② on the first, ② to ③ on the next. Reproduced at `adb0dd4`
  with `page.mouse` (a press, then 20 moves 30 ms apart over a quarter of the
  slider):
  Chromium (Pixel 7) showed ② at 253 ms and ③ at 532 ms, still on ③ while
  the button was held, record `{"step":"commit"}`. WebKit (iPhone 15) showed
  ② at 172 ms and ③ at 379 ms. Four `keydown`s of a held ArrowRight on the
  focused slider went ① → ② → ③ within 22 ms in both engines. The smoke had
  used only `locator.fill()`, which fires one `input` event. Now one slider
  gesture moves the coach by one mark at most. A gesture runs from
  `pointerdown` (or a `keydown` that is not a repeat) on the slider to
  `pointerup`, `pointercancel`, `keyup` or `focusout`. An `input` with no
  press or key before it (assistive technology, `fill()`) counts as a gesture
  of its own. A drag on ① now leaves ② on screen while held and after
  release, and the next gesture, ＋ or 怒擊 shows ③. Separate presses are
  separate actions, as two taps of ＋ are. `test:coach` drags with
  `page.mouse`, checks that the drag fired at least two `input` events, and
  checks ② while held, after release and in the record. It then drags again
  (③), holds ArrowRight on a new first battle's ① (three `keydown`s, the
  later two with `repeat`: ② and 3 pills), presses it once more (③), and
  commits: 知道了 reads 知道了，結束新手指引 and the record is
  `{"step":"reveal"}`. With only the input listener's old
  `coachEvent('pills')` restored, `test:coach` fails in Chromium and in WebKit
  at "a drag on ① shows ② while the finger is still down, not ③". Scratch
  evidence (not committed): a CDP touch drag in Chromium (`touchStart`, 20
  `touchMove`s, `touchEnd`; `pointerdown` and `pointerup` reached the slider)
  fired 5 `input` events and stayed on ②.
- **No branch held review rounds 1–3 or the merge** (medium; also reported
  as low). Every commit from `9104ef0` to `adb0dd4` had been made on a
  detached HEAD checked out at `98df03b`, so `d3/first-battle-teaching` still
  named the pre-review checkpoint and no ref contained the review fixes or the
  merge. The branch ref was moved forward to `adb0dd4` (a fast-forward:
  `98df03b` is its ancestor; no commit was rewritten) and checked out, and
  the round-4 commits are on it. Nothing was pushed. **Correction:** the
  records above that place rounds 1–3 on the branch `d3/first-battle-teaching`
  were true of the commits' history only once the ref was moved, on
  2026-10-13, before the round-4 commits.
- **Below 340 px the cost line hid 剩 N 丹** (low; confirmed in part: the
  reviewers found the defect that belongs to D3 narrower than reported). N1
  removed the page's `min-width:340px`, and the merge brought that onto the D3
  table, so phones from 302 px lay the table out at their own width. The cost
  line was one form ending in an ellipsis. At `adb0dd4`, `共消耗 1 丹 · 剩 11 丹`
  needed 96 px in Chromium (95 in WebKit), and its cell was 77 px at 302×640,
  86 px at 320×568, 91 px at 330×640 and 95 px at 339×640. So 剩 N 丹 was cut
  at all four sizes in Chromium and at the first three in WebKit, with or
  without Fury. At 320×568 the player's caption is screen-reader only, so the
  pills left showed only as capsules, while mark ② asks the player to budget
  that number. The reviewers measured the same cut on `main` `a7bda4b`
  without D3. The cost line
  now has five forms, widest first, each ending with the pills left:
  `共消耗 4 丹 · 剩 8 丹`, `消耗 4 丹 · 剩 8 丹`, `耗 4 丹 · 剩 8 丹`,
  `耗 4 · 剩 8 丹`, `剩 8 丹` (`costVariants`). `fitAttackFormula` shows the
  widest that fits, as it does for the formula. Measured after the fix: the
  302 px cell shows `耗 N 丹 · 剩 M 丹`, the 320 and 330 px cells
  `消耗 N 丹 · 剩 M 丹` (Chromium uses `耗 12 丹 · 剩 0 丹` at 320 px), and
  360 px the whole line, in both engines. The new narrow-phone check found a
  second cut at 302×640: with Fury on, the Fury note (`另付 3 丹 · 預計傷 5`)
  pushed its switch 5 px (Chromium) or 3 px (WebKit) past the button's right
  edge, and with Fury off 1 px in Chromium. It was inside at 320×568. Below
  340 px in portrait the note now takes the button's full width under 怒擊
  and its switch, as in landscape. At 302×640 the switch is at 112–139 px
  inside the button's 19–148 px in both engines. `test:coach`'s narrow loop
  now also runs at 302×640 and 320×568. At every narrow size it turns Fury on
  with 1 and 9 pills and requires the widest cost form that fits (no wider
  one fits), 剩 N 丹 whole, and the Fury note and switch inside the button.
  The 360 px sizes and the device still require the whole line. A new unit
  test pins the five forms. With the cost-line fit removed, `test:coach` fails
  in both engines at "Fury on with one pill (302x640): the cost line shows
  剩 8 丹 whole with Fury on (95 > 77 …" (93 > 77 in WebKit). With the Fury
  rule removed, it fails in both at "Fury on with one pill (302x640): the
  Fury note stays inside its button, clear of the switch". Every copy of
  marks ①–③ (16 each) showed whole in at most three lines with the status row
  unchanged at 302×640 and 320×568, in both engines. **Correction:** since
  `adb0dd4` the "340 px minimum" in the round-2 record above, in the HANDOVER
  round-2 note and in the code comments was no longer the floor. N1 supports
  phones from 302 px. The code comments and the plan now say so. The plan's
  open item that the cost line could end in an ellipsis beside a three-digit
  estimate at 360 px is covered by the same fit, but no browser check here
  used a three-digit estimate.
- **The owed ②'s announcement was checked only for its formula** (low). The
  round-3 fix announces the owed ② with `coachText` (十二丹撐三回合), but
  `test:coach` matched only 攻擊＝力×（1＋丹）, which the old 四回合 text also
  contains. It now requires the announcement to end with the exact sentence
  `。按＋投入仙丹：攻擊＝力×（1＋丹）。十二丹撐三回合，莫一次押盡。`. With the
  announcement back on `coachCopy(coach.step)`, `test:coach` fails in
  Chromium and in WebKit at "the owed ② is announced with the round, counting
  the three rounds left". **Correction:** the round-3 record says that
  `test:coach` fails without the pills and rounds passed from `app.mjs`; that
  held for the visible hint only, not for this announcement.
- **Nothing tested a new first battle over an abandoned one's kept mark**
  (low). Only the `fresh` guard in `startCoach` stops a new first battle from
  starting on the ② or ③ an abandoned one kept, and only that path writes
  `{}`. `test:coach` now abandons a first battle on ③ (record
  `{"step":"commit"}`, `stats.played` still 0), starts the next and requires
  ① with the record `{}`. With the guard removed, `test:coach` fails in both
  engines at "a new first battle after one abandoned on ③: the table is on
  coach mark card", and the unit tests still pass (603/603).
- **The HANDOVER checkpoint was not updated for the merge** (low). Its
  allowlist bullet gave 86 public files, its opening said the later commits
  changed documentation only, and no D3 record said that the branch contains
  `a7bda4b`. The HANDOVER now has a post-merge note. **Correction:** the
  "86 public files" in every record above was true before the merge. Since
  `adb0dd4` the build has 90 (84, plus D3's two, plus D2's four).

Each failure above came from reverting only that fix (for the announcement,
restoring only the old call) in the worktree after the source and smoke
commits; the file was then restored with `git checkout`, and the suites
below ran on the committed code. These are also the first checks recorded
on a commit that contains the D2 merge.

Checks at `d36aa7a`, all browser suites with `GAME_URL=http://127.0.0.1:4471`:

- `node --test tests/*.test.mjs`: exit 0, **603/603** (602 at `adb0dd4`; one
  new test in `tests/battle-teaching.test.mjs` for the cost line's forms).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, **90 public files**, manifest `c5a27262…0847`.
- `git diff --check adb0dd4 d36aa7a`: exit 0.
- `npm run test:coach`: exit 0, **14/14 checks in each engine** (Chrome
  155.0.8059.40 with Pixel 7, then WebKit 26.6 with iPhone 15), 59 s for
  both, with empty error lists.
- `npm run test:back`: exit 0, 21 checks in Chrome and 20 in WebKit.
- `npm run test:saves`: exit 0, 20 groups in Chrome and 20 in WebKit.
- `npm run test:battle-table`: exit 0, 40/40 in Chrome and 40/40 in WebKit
  (its sizes are 360 px wide or more, so the narrow Fury rule does not apply
  there; the cost-line fit does).

Not run or not shown: the owner's playtest with first-time players (still the
real exit); physical phones, real Safari, VoiceOver and TalkBack (no real
finger drag or VoiceOver adjustment of the slider); phones narrower than
302 px (the reviewers found that mark ② needs a fourth line in Chromium at
280×653, outside N1's tested widths, which the three-line clamp would cut);
a three-digit estimate at any width; fonts other than the headless engines';
`test:viewport`, `test:browser` and its WebKit runs; `test:commands`,
`test:wx01`, `test:inheritance`, `test:collection-display`,
`test:expansion`, `test:map-piece` and the literary preview smokes;
`tools/battle-measure.mjs`; deploy dry runs, the SQL harness and CI.

**Review round 5 fixes · 2026-10-13.** Review round 5 reviewed only the
round-4 delta (`adb0dd4`..`039634a`) and reported two independently verified
findings on `039634a`: one medium and one low. Both were reproduced here on
`039634a` before the fix. The code fixes are in source commits **`57dd7a5`**
(the slider gesture) and **`4e91136`** (the cost line), both `app.mjs` only,
and smoke commit **`954e365`** (`tools/coach-smoke.mjs`). The documentation
commit after them changes no served, test or tool file. No allowlist change.
`engine.mjs` and the AI are unchanged. Environment as in round 4 (Chrome
155.0.8059.40 with Pixel 7, WebKit 26.6 with iPhone 15), with
`python3 tools/serve.py --port 4472` started fresh from the worktree for these
runs (`GAME_URL=http://127.0.0.1:4472`) and stopped afterwards.

- **The cost line still cut 剩 N 丹 by a fraction of a pixel** (medium).
  `fitAttackFormula` kept the first cost form for which
  `scrollWidth <= clientWidth + 0.5`. Both values are whole pixels, so a text
  up to about 0.7 px wider than its cell passed, and the CSS ellipsis then
  drew `…` over the end of 剩 N 丹. Reproduced at `039634a` (a Range over the
  text against the cell, both in px; `scrollWidth`/`clientWidth` equal in
  every case): Chromium at 320×568 with one pill, `消耗 1 丹 · 剩 11 丹`, 86.05
  in 85.86 (at this size the player's caption is screen-reader only); at
  340×640 with one pill, `共消耗 1 丹 · 剩 11 丹`, 96.27 in 95.86; in landscape
  at 734×343 with twelve pills, `消耗 12 丹 · 剩 0 丹`, 89.09 in 88.63, and at
  812×325, `共消耗 12 丹 · 剩 0 丹`, 99.31 in 98.63; WebKit at 334×740 with
  Fury and one pill, `共消耗 4 丹 · 剩 8 丹`, 93.37 in 92.86. A form now fits
  only when `scrollWidth` is within `clientWidth` and a Range over its text is
  no wider than the line's content box (`costFits`). After the fix the same
  states show `耗 1 丹 · 剩 11 丹` and `消耗 1 丹 · 剩 11 丹` (Chromium, 320 and
  340 px), `耗 12 丹 · 剩 0 丹` and `消耗 12 丹 · 剩 0 丹` (Chromium landscape)
  and `消耗 4 丹 · 剩 8 丹` (WebKit, 334 px), each inside its cell. Scratch
  evidence (not committed): one page per engine resized through every width
  from 302 to 430 px at 640 px high, nine states each (0, 1, 5, 9 and 12 pills
  without Fury; 0, 1, 4 and 9 with it), 1161 states per engine. With only the
  old whole-pixel test restored, 13 states were cut in Chromium and 16 in
  WebKit; with the fix, none in either. `test:coach`'s cost check used the
  same whole-pixel measure, and its sizes missed the failing widths. Its
  `assertCostLine` (which `assertFuryLines` now calls) measures the shown
  form, and every wider form, with the Range against the content box, and
  `test:coach` now also checks the cost line without Fury at every portrait
  size, adds 334×740 to the narrow loop, and checks twelve pills in the
  734×343 and 812×325 landscapes. With only the fit's old test restored,
  `test:coach` fails in Chromium at "one pill without Fury (320x568): the
  cost line shows 剩 11 丹 whole (text 86.046875 px in 85.859375 px, scroll
  86 in 86 …" and in WebKit at "Fury on with one pill (334x740): the cost
  line shows 剩 8 丹 whole (text 93.37… px in 92.859375 px, scroll 93 in 93 …".
  A scratch copy of the smoke without the portrait loop (deleted) fails in
  Chromium at "twelve pills in landscape (734x343)". **Correction:** the
  round-4 record above, the HANDOVER round-4 note, the plan and the ROADMAP
  say that the cost line always shows 剩 N 丹 whole (from 302 px). Until this
  fix that held only to the whole pixel: at some widths, in portrait and in
  landscape, the chosen form was up to about 0.7 px too wide and its last
  character was cut.
- **Other input during a slider drag let it pass ② on to ③** (low). Any
  `pointerup` or `pointercancel` in the document, and any `keyup` or
  `focusout` from the slider, ended the slider's gesture, and any non-repeat
  `keydown` on it (Shift included) started a fresh one. Reproduced at
  `039634a` in both engines: a `page.mouse` press at 3% of the slider, moved
  to 20% in four steps (② while held), then one of three inputs while still
  held. A `page.touchscreen.tap()` at the centre of the status row: the next
  move showed ③ in Chromium, and in WebKit the tap itself did (WebKit's tap
  also sends emulated mouse events to the held slider, which set one value
  and end its drag). Shift on the focused slider (Chromium focuses it on
  mousedown; WebKit does not, so the probe called `focus()`): the next move
  showed ③ in both. ArrowRight on it: ③ at once in both. Each ended with the record
  `{"step":"commit"}`. A gesture now holds the pointers pressed on the slider
  (by `pointerId`) and the keys held on it that change its value (arrow keys,
  PageUp/PageDown, Home/End, by `code`). Another such pointer or key joins the
  open gesture, so a key pressed during a drag never opens a new one, and the
  gesture ends only when the last of them is released: that pointer's
  `pointerup`, `pointercancel` or `lostpointercapture`, that key's `keyup`, or
  focus leaving the slider for its keys. A pointer pressed again while still
  held (its release was missed) starts a new gesture. Other pointers and keys
  leave it running. An `input` with no press or key before it still counts as
  a gesture of its own. After the fix all three cases stay on ② while held
  and after release, with the record `{"step":"pills"}`. `test:coach` now
  holds a `page.mouse` drag at ②, presses Shift and then ArrowRight on the
  focused slider and taps the status row with the touchscreen, and requires ②
  after each (and, after each key, at least one further `input` from the
  drag; WebKit's tap ends the slider's own drag, so that is required after
  the tap in Chromium only), ② and `{"step":"pills"}` after release, and ③ on
  the next ArrowLeft press, which shows that the gesture ended. With only the
  gesture fix reverted, `test:coach` fails in Chromium and in WebKit at "after
  Shift on the slider: the held drag stays on ②, not ③ (2 input events)". A
  scratch copy of the smoke without the key presses (deleted) fails in
  Chromium at "after a tap elsewhere: the held drag stays on ②, not ③" and in
  WebKit at "a tap elsewhere during the drag leaves ② (1 input events)".
  **Correction:** the round-4 record above says that a gesture runs from
  `pointerdown` or a non-repeat `keydown` to `pointerup`, `pointercancel`,
  `keyup` or `focusout`; those events came from any pointer, and from any key
  on the slider, so one gesture could move the coach two marks.

The two main failures above came from reverting only that fix's commit in
the worktree after the smoke commit (`git apply -R` of its diff); `app.mjs`
was then restored with `git checkout`, and the suites below ran on the
committed code. The two scratch-copy failures ran before the commits, with
the same code reverted by hand, against a smoke draft that differed from
`954e365` only by one redundant assertion.

Checks at `954e365`, all browser suites with `GAME_URL=http://127.0.0.1:4472`:

- `node --test tests/*.test.mjs`: exit 0, **603/603** (no new unit test: both
  fixes are in `app.mjs`'s DOM code, which the unit tests do not load).
- `npm run build`: exit 0, **90 public files**, manifest `e05db797…8746`.
- `git diff --check 039634a 954e365`: exit 0.
- `npm run test:coach`: exit 0, **16/16 checks in each engine** (Chrome
  155.0.8059.40 with Pixel 7, then WebKit 26.6 with iPhone 15), 64 s for both,
  with empty error lists.
- `npm run test:battle-table`: exit 0, 40/40 in Chrome and 40/40 in WebKit,
  245 s for both.
- `npm run test:shell`: exit 0, 26 checks in Chrome and 26 in WebKit, 99 s
  for both (its `NOTE` lines are informational, as before).

Not run or not shown: the owner's playtest with first-time players (still the
real exit); physical phones, real Safari, VoiceOver and TalkBack (no real
two-finger drag: the second pointer here is Playwright's touchscreen beside a
held mouse); a key held while the move panel is re-rendered (focus leaving
the old slider releases its keys, so the next value can still move one mark,
as before); the attack formula's own fit, which still compares whole pixels
(that line has no ellipsis, so a fraction of a pixel spills into the cell's
padding; not measured here); phones narrower than 302 px, a three-digit
estimate and fonts other than the headless engines'; `test:back`,
`test:saves`, `test:viewport`, `test:browser` and the other suites listed
under round 4.

## D1 Back model · 2026-10-12

Branch `d1/back-model`, from `origin/main` `7712a7b`; packet D1, approved by the
owner on 2026-10-11 for the proposed v0.6.0 scope. Source commits `17a64e0`,
`97543e8`, `37ca36c`, `c86e529` (comments only), `cf14ee7` and `e2e1474`
(smoke messages only); the documentation commits after them change no served,
test or tool file. Not merged, pushed or deployed; no hosted check, no network
request beyond the loopback server. Design and decision table:
[NAVIGATION](NAVIGATION.md#back-model--2026-10-12).

**Environment.** macOS 26.6.2 (Darwin 25.6.0), Node 26.0.0, Python 3.14.6,
Playwright 1.63.0, installed Google Chrome 154.0.8037.98 for Chromium and
Playwright WebKit 26.6, all headless. `python3 tools/serve.py --port 4201` from
the worktree, started after `nav-stack.mjs` entered the allowlist;
`GAME_URL=http://127.0.0.1:4201` for every browser suite. Synthetic saves only.

**Problem reproduced.** With `7712a7b`'s `app.mjs` served (everything else as
on the branch), a scratch Playwright script opened the game, then either tapped
遊歷 in the dock or opened the quest panel, then called `page.goBack()`. In
Chrome (Pixel 7 descriptor) and WebKit (iPhone 15 descriptor) both cases landed
on `about:blank`. With the branch's `app.mjs` all four stayed on the game.

**Checks at `e2e1474`:**

- `node --test tests/*.test.mjs`: exit 0, **548/548** (530 on `7712a7b`, plus
  17 in `tests/nav-stack.test.mjs`, N1–N17, and one in `tests/hosting.test.mjs`).
  N1–N3 cover every row of the decision table; N5 checks that each Back closes
  one layer and only the root leaves; N6 replaceState for destination switches;
  N7 that ×/Escape/backdrop consume their own entry and that popstate is not a
  second close; N8 that a result holds, the guard entry is re-armed with
  `history.go(+1)`, there is no push from popstate and the settlement count is
  unchanged; N9 the battle guard; N10 pushes only on a user turn; N11–N12 stale
  entries after a reload (the root leaves in one Back); N13 Forward and a
  bfcache `pageshow`; N14 a user Back racing the game's own walk; N15
  `requestBack()` for native shells; N16 a seeded 30-step walk (25 runs) keeping
  `history.length` ≤ initial + 4; N17 recovery from a walk that never lands.
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, **84 public files** (83 plus `nav-stack.mjs`),
  manifest `91a83554…998b`.
- `git diff --check 7712a7b HEAD`: exit 0.
- `npm run test:back` (new; `tools/back-smoke.mjs`, Chrome with the Pixel 7
  descriptor, then WebKit with the iPhone 15 descriptor): exit 0, **11/11
  checks in each engine**, about 12 s per engine. From 遊歷, 對弈, 藏卡, 市集,
  the codex tab, a collection group, a card page, quests, settings, rules,
  preparation, its deck editor, the lobby's two-layer continue and 旅程閣
  (from 洞府 and from 遊歷), each `page.goBack()` closed exactly one layer, and
  no `about:blank` occurred before the 洞府 root. After Back closed a card page
  opened from the second page of a 雲-filtered copy list, the same copies (by
  UID) and the filter were shown. A seeded 30-step walk (3 ×, 2 Escape,
  2 backdrop and 4 Back steps, 19 openings, up to three layers) kept
  `history.length` at most 5 against 2 on load (≤ initial + 4). In a battle,
  Back opened keep/abandon twice, closed it in between, and left the profile
  bytes and write count unchanged. On the round and the match result, two
  Backs each held the dialog. The save equaled exactly one `finishBattle`
  computed in Node on the same synthetic save (+90 coins, `stats.played` 1),
  with one profile write. A reload with a card page open, and a reload on the
  match result, then Back: the page opened at 洞府 and Back left it in one
  step past the earlier load's entries, with no prompt and no write; Forward
  came back with the same save bytes and no second settlement.
- `npm run test:viewport`: exit 0, 23/23 in Chrome and 23/23 in WebKit.
- `npm run test:commands`: exit 0, 13/13 groups (B1–B11) in Chrome and in WebKit.
- `npm run test:battle-table`: exit 0, 40/40 in Chrome and 40/40 in WebKit.
- `npm run test:browser` (Chrome, the 14 suites chained with `&&`): exit 0,
  91 `PASS` lines; every suite that prints an error list printed an empty one.

Also run earlier: `npm run test:browser` at `37ca36c`, before `cf14ee7`
changed `nav-stack.mjs` (and while `c86e529` changed two comments): exit 0,
the same 91 `PASS` lines. A sibling packet's suites shared the machine for part
of that run.

**Not run or not shown:** physical Android phones with gesture navigation
(including Android 16 predictive back) and the iOS Safari edge swipe, which are
M5.1 items not yet verified. Also not covered: whether a real Back button skips
any entry under Chrome's or WebKit's history-manipulation rules, since
Playwright's `goBack()` steps to the previous entry by index; a real bfcache
restore: in both engines Forward loaded a new document (a scratch script saw
`pageshow.persisted` false and navigation type `back_forward`), so the bfcache
path is covered only by the Node test N13; Firefox; desktop sizes in
`test:back`; the Capacitor back-button wiring (M5.2); the literary preview
smokes, since no preview file changed; the WebKit runs in `test:wx01`,
`test:inheritance` and `test:collection-display` (their Chrome suites ran
inside `test:browser`); `test:expansion` and `test:map-piece`; deploy dry runs,
the SQL harness and CI.

**Review fixes · 2026-10-12.** Review round 1 reported two findings, and both
were confirmed. They are fixed in source commits **`cfaa315`**
(`nav-stack.mjs`, `tests/nav-stack.test.mjs`) and **`ab73577`**
(`tools/back-smoke.mjs`). The documentation commit after them changes no served,
test or tool file. The environment is the same as above.

- **Medium: dead Back after a reload when the game is the tab's first entry.**
  The reload result above (Back left 洞府 "in one step past the earlier load's
  entries") held only because the Node harness and every Playwright page put
  `about:blank` before the game. A reload kept the earlier load's entries below
  its root, and Back at the root jumped past them with `history.go(-(abs+1))`.
  With no page before the game (a new tab, a home-screen shortcut, a Custom
  Tab), that jump is out of range and the browser ignores it. Back then did
  nothing once for each layer that was open at the reload. Each such reload
  also added entries for good: six cycles took `history.length` from 2 to 14.
  Now `start()` walks back to the tab's first game entry and makes it the root.
  The earlier entries then sit ahead, and the next push drops them. If the walk
  never lands within 3 s, the reloaded entry stays the root as before.
  Regression tests: N18 (no `about:blank` in the simulated tab) and N19 (six
  reload cycles). Both fail with `nav-stack.mjs` reverted to `1a1ff8f`
  (`0 !== 1` system Backs; `6 !== 4` entries) and pass with the fix. N11, N12
  (now the fallback for a walk that never lands) and N15 were updated. With the
  same revert, the full `test:back` stopped at its new wait for the walk back
  (`abs now 3`). A scratch copy that ran only the two new smoke checks, without
  that wait, showed `history.length` 2→4→6→8→10→12→14 in both engines. In the
  popup, Back at 洞府 landed on an earlier entry: the CDP history index was not 0
  in Chrome, and a popstate fired in WebKit.
- **Low: `requestBack()` wording.** NAVIGATION, MOBILE-RELEASE and the code
  comment said it makes no history traversal. In fact, when a row closes a
  layer it walks back over that layer's entry with `history.go(-1)`. The wording
  is corrected, and N15 now asserts that `go(-1)`.

Checks at `ab73577`, all browser suites with `GAME_URL=http://127.0.0.1:4201`:

- `node --test tests/*.test.mjs`: exit 0, **550/550** (N18 and N19 added).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, 84 public files, manifest `7e445126…f2d`.
- `git diff --check 7712a7b HEAD`: exit 0.
- `npm run test:back`: exit 0, **13/13 checks in each engine** (the 11 above
  plus two). Six reloads with 遊歷 and settings open kept `history.length` at
  2→4→4→4→4→4→4, and one Back then left 洞府. A `window.open` popup started
  with `history.length` 1. After a reload with two layers open, it was on the
  tab's first entry (CDP index 0 in Chrome), and the first Back at 洞府 fired
  no popstate and left it at 洞府. The next push left `history.length` at 2.
- `npm run test:commands`: exit 0, 13/13 groups in each engine.
- `npm run test:battle-table`: exit 0, 40/40 in each engine.
- `npm run test:viewport`: exit 0, 23/23 in each engine.
- `npm run test:browser` (Chrome, 14 suites): exit 0, 91 `PASS` lines, and
  every printed error list empty.
- `npm run test:wx01` (Chrome then WebKit): exit 0, 54 `PASS` lines.
  `npm run test:inheritance`: exit 0, 18. `npm run test:collection-display`:
  exit 0, 20. All printed error lists were empty.
- `npm run test:expansion`: **exit 1**. Chrome passed (16 checks, 899 layout checks).
  WebKit failed after 6, at `360x740/rewards/grants`, because one `module`
  action was 43.08 px wide (under 44 px). With `7712a7b`'s `app.mjs` served
  (no Back model; D1 changes no CSS or HTML), the WebKit run failed the same way
  at the same width. So the failure predates D1 in this environment, and D1 did
  not cause it.

Not run or not shown: physical phones, so the system Back at a first-entry root
(Android Custom Tab or home-screen launch, iOS) is unverified; a Capacitor
WebView's `canGoBack`; a startup walk that a real browser drops (only N12
covers that fallback); `test:map-piece`; the literary preview smokes; deploy
dry runs, the SQL harness and CI.

**Review round 2 fixes · 2026-10-12.** Review round 2 reported two low
findings, and independent reproductions confirmed both. They are fixed in
source commits **`64918c1`** (`nav-stack.mjs`, `tests/nav-stack.test.mjs`),
**`0b60592`** (`app.mjs`) and **`73e84ed`** (`tools/back-smoke.mjs`). The
documentation commit after them changes no served, test or tool file. The
environment is the same as above (versions re-read). For this round,
`python3 tools/serve.py --port 4201` was started from the worktree; no
allowlist file changed.

- **Low: after a game reload, Forward could not reach a later page.**
  `cfaa315`'s startup walk also runs when Back returns to a game entry from a
  page opened in the same tab and the bfcache misses (the loopback server's
  `no-store`, Playwright's default, eviction). The earlier load's entries then
  sat between 洞府 and that page, and Forward into them stepped back to the
  root, so the page was never reached again. Reviewers saw this in both
  engines; at `1a1ff8f` the first Forward reached it. Each entry now also
  stores `first`, the tab-history index of the tab's first game entry. A
  Forward onto an entry above the layers held steps on with `history.go(+1)`
  while `history.length` shows an entry past it, and steps back as before when
  none does. This also lets Forward pass a closed layer's own entries without a
  reload. A bfcache restore on the entry Forward left from walks back to the
  layers held, and a Back racing a step on counts from the layers held.
  Regression tests: N20, and the back-smoke check "Back into the game from a
  page opened in the same tab", which mirrors the reviewers' steps (遊歷,
  settings, `/playtest.html`, Back, then Forward). With `nav-stack.mjs` at
  `d1120b5`, N20 fails ("Forward reached the page opened after the game":
  false). `tools/back-smoke.mjs` then passed 13 checks in each engine and
  failed at the new check (`page.waitForURL` timeout for `/playtest.html`). N20's
  racing-Back assertion also fails when only the new count from the layers held
  is reverted.
- **Low: Back held forever after a failed settlement on resume.** `navView`
  read the battle as "settling" from `busy`. `resumeBattle()` leaves `busy` set
  for a finished snapshot when `recordFinishedMatch()` throws (a full quota).
  The first Back closed the pending dialog, and every later Back held on what
  the player sees as 洞府. `recordFinishedMatch()` now sets `settling` around its
  save (`try`/`finally`), and `navView` reads that flag. Regression test: the
  back-smoke check "a settlement that fails on resume". It makes the profile
  save throw a `QuotaExceededError` and clicks 繼續對局. Back then closes the
  dialog, then the battle layer (entry depth 0), then leaves, with no profile
  write. With `app.mjs` at `d1120b5` and everything else at `73e84ed`, it fails
  in both engines after 14 checks (`home: history entry depth 0–0 (now 1)`).
  `resumeBattle()`'s catch still leaves `screen` at `'battle'` under the lobby.
  That predates D1, so on this path one Back changes nothing visible before the
  next one leaves.

Checks at `73e84ed`, all browser suites with `GAME_URL=http://127.0.0.1:4201`:

- `node --test tests/*.test.mjs`: exit 0, **551/551** (N20 added).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, 84 public files, manifest `cff14488…0fae`.
- `git diff --check 7712a7b HEAD`: exit 0.
- `npm run test:back`: exit 0, **15/15 checks in each engine** (the 13 above
  plus two). In both engines, the game came back from `/playtest.html` as a new
  load (navigation type `back_forward`, `pageshow.persisted` false) and walked
  back to abs 0. One `page.goForward()` then reached `/playtest.html` with no
  entry added, and after Back again one Back left 洞府.
- `npm run test:commands`: exit 0, 13/13 groups in each engine.
- `npm run test:battle-table`: exit 0, 40/40 in each engine.
- `npm run test:viewport`: exit 0, 23/23 in each engine.
- `npm run test:browser` (Chrome, 14 suites): exit 0, 91 `PASS` lines, and
  every printed error list empty.
- `node tools/expansion-smoke.mjs` (Chrome only): exit 0, 16 checks and 899
  layout checks.

Not run or not shown: a real bfcache restore after Forward stepped past
entries (only N20 covers it; every return in these runs was a new load); a
browser that has dropped its oldest entries, where `first` is too high (reasoned,
not run); physical phones; the WebKit half of `test:expansion` (it failed
before D1 in this environment, above); `test:wx01`, `test:inheritance`,
`test:collection-display` and `test:map-piece`; the literary preview smokes;
deploy dry runs, the SQL harness and CI.

**Review round 3 fixes · 2026-10-12.** Review round 3 reported two medium
findings with one cause, and independent reproductions in Chrome with the
bfcache on confirmed both. They are fixed in source commit **`4e99590`**
(`nav-stack.mjs`, one `app.mjs` line, `tests/nav-stack.test.mjs`) and smoke
commit **`dde373d`** (`tools/back-smoke.mjs`). The documentation commit after
them changes no served, test or tool file. The environment is the same as
above. For this round, `python3 tools/serve.py --port 4201` was started from
the worktree; no allowlist file changed.

- **Medium (both findings): after Forward stepped past an earlier load's
  entries, Back bounced between the game and the later page.** Production
  allows the bfcache (`hosting/_headers` sends `public, max-age=0,
  must-revalidate`). The reviewers reached it in two ways: a reload at 洞府,
  or `history.go(-2)` / `history.go(-3)` from the later page (the Back menu,
  or a fast double Back), which loads the game anew below its top entry. In
  both, the entries ahead of the root still hold the earlier load's state,
  and `64918c1`'s Forward steps past them, so the page leaves from one of
  them. `pageshow` trusted a restored entry's position only when the entry
  held this load's session id; otherwise it took the root. Restored on that
  abs-2 entry, the page walked nothing back. The next Back landed on abs 1,
  which the Forward step-on read as a Forward, and stepped on to the later
  page again. So every Back from the game returned to that page. The round 2
  note's sentence "A bfcache restore on the entry Forward left from walks back
  to the layers held" (and the matching NAVIGATION sentence) held only for an
  entry the current load wrote. From `4e99590`, `pageshow` takes the position
  stored in the restored entry, whichever load wrote it, since `abs` counts the
  tab's game entries from the first one across reloads. The sentence then holds
  for every entry, and NAVIGATION says so.
- **Also fixed, found while checking the fix: a second walk past 洞府 after 3 s
  away.** A restore fires `visibilitychange` before `pageshow`, and the game's
  handler renders, which queues a reconciliation. After 3 s or more away
  (`NAV_STALL_MS`), that reconciliation gave up the pending step and walked
  back on its own; `pageshow` then walked again. Restored on an entry the
  current load wrote, with a page before the game, Chrome ended on that page
  (`about:blank`, history index 0) with `893f2d4`'s `app.mjs` and
  `nav-stack.mjs` served. On an earlier load's entry `893f2d4` walked only once,
  because `pageshow` took the root; the first fix alone would have made that
  case walk twice too. Now a persisted `pagehide` holds reconciliation until
  `pageshow` (a popstate or an input also releases it). `app.mjs` gains one
  line after the `pageshow` listener:
  `window.addEventListener('pagehide',event=>nav.pagehide(event.persisted));`.
- **Regression checks.** N21 runs the three ways to leave from an earlier
  load's entry (a reload at 洞府, a jump of 2, a jump of 3), each with and
  without `about:blank` before the game: the restore walks back to the root,
  and the next Back leaves (or goes to the system). N22 restores after 5 s
  away, on this load's entry and on an earlier load's, with the render before
  `pageshow`: exactly one `history.go(-2)`. The harness now fires `pagehide`
  whenever the page leaves. The new back-smoke check (Chrome only) uses a
  second browser launched without `--disable-back-forward-cache`, whose route
  serves production's `Cache-Control` instead of `no-store`. It runs a reload
  at 洞府 and a `history.go(-2)`, each restored on the earlier load's abs-2
  entry. It also runs closed layers with a page before the game and 5 s away:
  the smoke's fixed clock moves on when the page is shown again, before the
  game's `visibilitychange` handler. Each case asserts a real restore
  (`pageshow.persisted`), one walk to 洞府 (CDP history index) and that the next
  Back leaves.
- **With each fix reverted.** In Node, with the `pageshow` line reverted (hold
  kept), N21 fails (`reload at 洞府: the restore walked back to the root`,
  `3 !== 1`) and N22 fails on the earlier load's entry (no walk). With the hold
  removed (`pagehide` a no-op), N22 fails on this load's entry (`[-2, -2]`).
  With `893f2d4`'s `nav-stack.mjs` plus an empty `pagehide()`, both fail. The
  other tests pass each time. In Chrome, a scratch copy of the smoke had its route
  serve the variant `app.mjs` and `nav-stack.mjs`. With `893f2d4`'s files, the
  reload and jump cases failed (`abs now 2`) and the 5 s case ended on
  `about:blank` at index 0. With only the `pageshow` line reverted, the reload
  and jump cases failed and the 5 s case passed. With only the hold removed,
  the reload and jump cases passed and the 5 s case ended on `about:blank`.

Checks on the tree committed unchanged as `4e99590` and `dde373d`, all browser
suites with `GAME_URL=http://127.0.0.1:4201`:

- `node --test tests/*.test.mjs`: exit 0, **553/553** (N21 and N22 added).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, 84 public files, manifest `2beb9777…bb80`.
- `git diff --check 7712a7b`: exit 0.
- `npm run test:back`: exit 0, **16/16 checks in Chrome** (the 15 above plus
  the bfcache check) and **15/15 in WebKit**.
- `npm run test:commands`: exit 0, 13/13 groups in each engine.
- `npm run test:viewport`: exit 0, 23/23 in each engine.
- `npm run test:battle-table`: exit 0, 40/40 in each engine.
- `npm run test:browser` (Chrome, 14 suites): exit 0, 91 `PASS` lines, and
  every printed error list empty.

Not run or not shown: a bfcache restore in WebKit (the reviewers saw
`pageshow.persisted` false in Playwright's WebKit; not re-checked here, and the
new check is Chrome only); real phones, including iOS Safari's page cache; a
real browser restoring an earlier load's entry after 3 s away (only N22 covers
that; the Chrome case after 5 s away restores this load's entry); Firefox;
`test:expansion`, `test:wx01`, `test:inheritance`, `test:collection-display` and
`test:map-piece`; the literary preview smokes; deploy dry runs, the SQL harness
and CI.

## D2 integration with `main` · 2026-10-12

Branch `d2/save-durability`, for D2's PR. Two `--no-ff` merges of
`origin/main`: **`a0c1ec9`** brings `335d2b7` (D1, PR #11) into `9f1b6ab`, and
**`37bb0ce`** brings `e785b27` (N1, PR #12). Source commits: **`077b394`**
(between the merges: the file import as one Back layer, held while written,
and three `test:back` groups) and **`272f3c2`** (the strip's label below 340 px,
and S5a at 302 px); the documentation commit after them changes no served,
test or tool file. Not pushed, merged to `main` or deployed; no hosted service
was called. Node 26.0.0, Python 3.14.6, Playwright 1.63.0, Google Chrome
154.0.8037.98 and Playwright WebKit, headless, on macOS;
`python3 tools/serve.py --port 4202` from the worktree, restarted after the
second merge; `GAME_URL=http://127.0.0.1:4202`. Synthetic saves only.

**Merges.** `a0c1ec9`: git reported conflicts in `app.mjs`,
`hosting/public-assets.json`, `ROADMAP.md`, `docs/HANDOVER.md`,
`docs/MOBILE-RELEASE.md` and `docs/VALIDATION.md`. In `app.mjs` D1's `settling`
flag wraps `recordFinishedMatch()`'s save with `saves.battleFinished` inside it
after the save succeeds, and the startup runs `saves.launch` then `nav.start()`
before the first render; the allowlist lists `nav-stack.mjs`, then D2's four
files. `37bb0ce`: conflicts only in `docs/HANDOVER.md`, `docs/NAVIGATION.md` and
`docs/VALIDATION.md`; N1's `app.mjs` change (two slider `aria-label`s), CSS,
`index.html` and `package.json` merged cleanly. In both, every path outside the
conflicted files equals the tree `git merge-tree --write-tree` produces, except
the documents whose status lines were brought up to the merges (ACCOUNTS,
LOCAL-COMMANDS and NAVIGATION in `a0c1ec9`; ROADMAP and LOCAL-COMMANDS in
`37bb0ce`). Each side's sections are kept whole: D1 before D2, N1's "Mobile
shell" subsection under Viewport scenes before D2's lobby section, and here D1,
D2, then N1.

**Integration (`077b394`).** D2's only new dialog is the file import
(`import-review`); its strips are not dialogs. Before this commit the
confirmation opened when the file arrived. A person usually stays in the picker
longer than the tap's activation (about 5 s), and Chromium's picker consumes
it, so the confirmation got no entry (depth 0 in the first control below) and
Back would leave the game. Now the dialog
opens on the tap (選擇旅程備份檔), its entry is pushed at once (`nav.sync()`), and
the file replaces its contents on that entry. Refusals and success close it
through `closeModal()`. While a confirmed import is written, `holdImport()`
clears its dismissible flag (which Escape, the backdrop and `navView()` read),
hides ×, disables its buttons and marks it `aria-busy`. Rules:
[NAVIGATION](NAVIGATION.md#save-notices-on-the-lobby--2026-10-12-d2).

**After N1 (`272f3c2`).** N1 removed the body's 340 px minimum, so a 302 px
phone lays the lobby out at 302 px. A scratch probe of `37bb0ce` found the
restore offer's and a prompt's labels cut by the ellipsis at 302 and 320 px in
both engines (74–94 px of 98–102 px shown), the buttons whole and tappable,
no horizontal overflow. Below 340 px the label now wraps to a second line
inside the 48 px. The import confirmation was already whole at 302×640 (one
page) and 320×568 (two pages, no item reaching the pager).

**Checks at `272f3c2`:**

- `node --test tests/*.test.mjs`: exit 0, **578/578** (567 before the N1 merge:
  D2's 543, D1's 23 and the D2-with-D1 source test; then N1's 11).
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), `findings: []`.
- `npm run build`: exit 0, **88 public files** (`main`'s 84 with `nav-stack.mjs`,
  plus `platform.mjs`, `save-status.mjs`, `save-ui.mjs` and `saves.css`), manifest
  `7c0b3add…8572d`. `dist/` was deleted afterwards.
- `git diff --check`: clean on every commit.
- Browser suites, each exit 0, run one after another against the server above:
  `npm run test:back` **19 checks in Chrome (Pixel 7) and 18 in WebKit (iPhone
  15)**, D1's 16 and 15 plus the three D2 groups, 58 s; `test:saves` 18/18 groups
  in each engine, 45 s; `test:commands` 13 groups in each (26 `PASS` lines),
  79 s; `test:viewport` 46 `PASS` lines over both engines, 561 s;
  `test:battle-table` 40 checks in each engine, no errors, 256 s; `test:shell`
  26 checks in each engine, 105 s, printing 28 distinct `NOTE` lines, the same
  set as an earlier N1 `test:shell` log from this session's scratch (whose tree
  is not recorded), none of them about the strips; `test:browser`, all 14
  Chromium suites (91 `PASS` lines), 308 s.
- **Negative controls** (Chromium, the change reverted in the worktree, then
  restored from Git or a saved copy and compared): without the picker dialog
  (the confirmation opening on the file, as before `077b394`), `test:back`
  failed at the first D2 group with `home>import: history entry depth 1–1 (now
  0)`; with the held dialog left dismissible (and the smoke's held-dialog
  selector relaxed to match), it failed at the first held Back with the same
  depth 0 message; with `holdImport()` a no-op it failed waiting for the held
  dialog. Without the narrow-strip rule, `test:saves` failed at S5a:
  `restore offer at 302 px: the label is cut`.

**Not run or not verified:** `npm run test:contracts` (no contract changed, and
Foundry would first download solc 0.8.30, which is not cached here);
`test:wx01`, `test:inheritance`, `test:expansion`, `test:map-piece`,
`test:collection-display` and the literary preview smokes; deploy dry runs, the
SQL harness and CI. Headless engines only: a physical Android Back gesture or
iOS edge swipe over the import dialog, a real file picker's timing and its
`cancel` event on phones, and enlarged text at 302 px are unverified. The
backup prompt after a win is a strip, not a dialog, so Back does not close it:
Back at 洞府 leaves (as for the resume strip), and the prompt, consumed when
shown, does not return.

### D2 integration review round 1 fixes · 2026-10-13

Branch `d2/save-durability` from `18f218a`. Source commit **`ae836e4`**; the
documentation commit after it changes no served, test or tool file. Not
pushed, merged to `main` or deployed; no hosted service was called. Node
26.0.0, Python 3.14.6, Playwright 1.63.0, Google Chrome 154.0.8037.98 and
Playwright WebKit, headless, on macOS; `python3 tools/serve.py --port 4202`
from the worktree (its allowlist unchanged); `GAME_URL=http://127.0.0.1:4202`.
Synthetic saves only.

**Finding (low).** 復原上次本機旅程 (`confirm-restore-recovery`) restores
through the same `restoreLocalProfile` lock as the file import but was not held
while written. Its dialog stayed dismissible, so Back, × or Escape closed it
while the restore waited for the lock, and its success called `closeModal()`
on whatever dialog was open by then. The reviewers reproduced it at `18f218a`
in Chrome (Pixel 7) and WebKit (iPhone 15). After an import, which leaves the
recovery copy that offers this restore, they held `PROFILE_LOCK`, confirmed the
recovery, pressed Back, opened 匯入旅程備份 and released the lock. The recovery
closed the import dialog, walking back over its entry (`{abs:1, depth:1,
layers:'sub-view:account'}`), and the file then picked opened nothing
(`reviewImport()` returns when `!importOpen()`). An import confirmation held
behind the recovery in the lock queue lost its dialog too, and its refusal
toast arrived with no dialog. Nothing was applied twice. The recovery code is
the same at `7712a7b` and `335d2b7`; `077b394` made the dropped file possible
by opening the import dialog before the picker.

**Fix (`app.mjs`).**
- `holdImport()` becomes `holdRestore(kind, held)`, which acts only while the
  open dialog is of that kind.
- The recovery dialog gets its own kind, `recovery-restore`; it was an unnamed
  `dialog` layer. Its confirmation calls `holdRestore('recovery-restore',
  true)`: the dismissible flag is cleared, and Escape, the backdrop and
  `navView()` read it, so Back holds and re-arms the entry. × is hidden, the
  buttons are disabled and the dialog is `aria-busy`. A refusal releases it
  for the retry that the fence messages invite.
- A recovery dialog opened again while its restore is in flight keeps that
  restore's draft, as before, and now opens held.
- Each success closes only its own dialog:
  `if(modalKind==='recovery-restore')closeModal()` and
  `if(importOpen())closeModal()`.
- `pickJourneyFile()` is unchanged. While the recovery dialog is held, `#app`
  is inert under it and Back holds, so no control opens the import during a
  recovery restore.

**Tests.**
- `tests/save-durability.test.mjs`: a new source test pins the recovery dialog's
  kind, its hold on confirmation and when reopened, the release on a refusal,
  and the guarded close. The D2-with-D1 test now reads `holdRestore` and the
  import's guarded close.
- `tools/back-smoke.mjs` group (d) replays the reported steps with real input,
  in both engines. After an import from the restore offer, 旅程閣's
  復原上次本機旅程 waits behind a held `PROFILE_LOCK`. Back twice, Escape and a
  backdrop tap leave it at `account>dialog`, depth 2, with no write. On release
  it closes to `account`, depth 1, toasts 已復原上次本機旅程。 and makes one
  write. 匯入旅程備份 then opens `account>import` with the picked file compared,
  and Back walks to 洞府 and leaves.
- `tools/command-smoke.mjs` B11 is rewritten. The old B11 closed the in-flight
  dialog with ×, which the hold now hides. The new B11 checks the held state
  (× hidden, buttons disabled, Escape ignored). A dialog opened again through a
  synthetic action is held too, and one restore lands with its success toast
  alone. A rules dialog opened over the held dialog through a synthetic action
  stays open when the restore lands. After a synthetic transient IndexedDB
  refusal, the reopened dialog is released (enabled, dismissible, × back) and
  a press restores. B10's double press now meets a button the first press
  disabled; it still asserts one restore and the success toast alone.
- `tools/save-durability-smoke.mjs` S12 holds the import the same way: a rules
  dialog opened over it through a synthetic action stays open when the import
  lands, the backup is restored and the replaced journey becomes the recovery
  copy.

**Checks at `ae836e4`:**

- `node --test tests/*.test.mjs`: exit 0, **579/579** (578 plus the new test).
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), `findings: []`.
- `npm run build`: exit 0, 88 public files, manifest `7d48f6a8…af2ea`. `dist/`
  was deleted afterwards.
- `git diff --check`: clean.
- Browser suites, each exit 0, run one after another against the server above:
  `npm run test:saves` **19/19 groups in each engine**, 43 s; `test:back` **20
  checks in Chrome (Pixel 7) and 19 in WebKit (iPhone 15)** (each one more than
  before), 57 s; `test:commands` 13 groups in each engine (26 `PASS` lines),
  72 s; `test:browser`, all 14 Chromium suites (91 `PASS` lines, including
  `account-smoke`'s recovery restores and their refusal and retry), 299 s.
- **Negative controls.** Each control reverted the change in the worktree. The
  file was then restored from a saved copy, and `cmp` confirmed it matched.
  Chrome unless stated.
  - With `app.mjs` from `18f218a`, the new Node test and the D2-with-D1 test
    fail. `test:back` fails waiting for the held recovery dialog. A temporary
    copy of the smoke without that wait and the held-state asserts fails at the
    first held Back, in Chrome and in WebKit, with `account>dialog: history
    entry depth 2–2 (now 1)`. That is the reported Back closing the dialog.
  - With only the recovery hold removed, B11 fails waiting for the held dialog.
  - With the recovery's unconditional `closeModal()` back (the hold kept), B11
    fails: `the dialog opened since stays open`.
  - With the import's unconditional `closeModal()` back, `test:saves` S12 fails
    with the same message.

**Not run or not verified:** `test:viewport`, `test:battle-table`, `test:shell`,
`test:wx01`, `test:inheritance`, `test:expansion`, `test:map-piece`,
`test:collection-display`, `test:contracts`, the literary preview smokes,
deploy dry runs and CI. Only `account-smoke`, `command-smoke` and `back-smoke`
open the recovery dialog. The finding's second case, an import
confirmation queued behind a recovery, can no longer be reached in one tab by
any control. S12 and B11 reach a second dialog only through synthetic actions.
Headless engines only: a physical Android Back gesture or iOS edge swipe over
the held dialog is unverified.

### D2 integration review round 2 fixes · 2026-10-13

Branch `d2/save-durability` from `ae70c6a`. Source commit **`729781b`**; the
documentation commit after it changes no served, test or tool file. Not
pushed, merged to `main` or deployed; no hosted service was called (the cloud
API in the new checks is a Playwright fixture, with a synthetic user id and no
email). Node 26.0.0, Python 3.14.6, Playwright 1.63.0, Google Chrome
154.0.8037.98 and Playwright WebKit, headless, on macOS;
`python3 tools/serve.py --port 4202` from the worktree (its allowlist
unchanged); `GAME_URL=http://127.0.0.1:4202`. Synthetic saves only.

**Finding (low).** The restore offer's 雲端旅程 sends a signed-in player with a
cloud backup to 旅程閣's restore confirmation. 確認恢復旅程 calls
`account.restore()`, which reads the cloud and then calls the shared
`restoreLocalProfile`. Unlike the import and 復原上次本機旅程, this restore is not
held, so Back (or ← 返回旅途, or the dock) leaves 旅程閣 while the cloud read is
out. `restoreLocalProfile` swaps the journey and closes the restore offer but
never renders, and the account `onChange` redraws only 旅程閣. The reviewers
reproduced it at `ae70c6a` in Chrome (Pixel 7) and WebKit (iPhone 15), with the
restore's own read delayed 3 s. After Back, the stored journey had 7,777 coins
and the toast read 已恢復雲端旅程…, but 洞府's header still showed 1,200 and the
closed offer was still shown. It stayed that way until something else
rendered. Nothing was lost; a second restore needed a second explicit
confirmation. The mechanism is the same on `main` through 旅程閣's own 雲端旅程
tab; D2's offer leads restoring players straight into it.

**Fix (`app.mjs`).**
- The account controller restores through `restoreCloudJourney`, a wrapper of
  `restoreLocalProfile`. When the restore lands off 旅程閣, it redraws the
  screen on show from the restored journey, as the import and
  復原上次本機旅程 redraw theirs. On 旅程閣, `onChange` redraws as before.
- A dialog opened meanwhile stays, since a restore closes only its own dialog
  (round 1); `render()` refreshes a quests dialog with the restored journey.
  The exception is a preparation: the restore clears its draft, and refreshing
  it would throw inside the restore's promise, so 旅程閣 would report a restore
  that succeeded as failed. It is closed instead.
- Back on 旅程閣 during this restore still returns where 旅程閣 was opened from.
  Holding Back would leave ← 返回旅途 and the dock, which also leave 旅程閣; the
  landing is now shown wherever it happens.

**Tests.**
- `tests/save-durability.test.mjs`: a new source test pins the wrapper, its
  wiring into the account controller, and that the shared restore itself still
  neither renders nor closes a dialog.
- `tools/back-smoke.mjs` group (e) replays the reported steps with real input,
  in both engines. `open()` takes a fixture API; the restore's own cloud read
  is held until Back has landed on 洞府 (depth 0, offer still shown, no write),
  then released. 洞府 then shows the backup's coins (◈ 5,000, against the new
  journey's 1,200) with no offer, the save record says `closed`, one profile
  write landed with the replaced journey as the recovery copy, the API saw
  exactly the account lookup and two journey reads, and Back at 洞府 leaves.
- `tools/save-durability-smoke.mjs` S13 (20 groups) leaves 旅程閣 during the
  held read by ← 返回旅途, then opens 遊歷's preparation from the lobby; and by
  the dock's 洞府, then opens quests. On landing, 遊歷 has the restored coins and
  the preparation is closed; 洞府 has the restored coins and no offer under the
  quests dialog, which stays open. Each has the success toast alone.

**Checks at `729781b`:**

- `node --test tests/*.test.mjs`: exit 0, **580/580** (579 plus the new test).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), `findings: []`.
- `npm run build`: exit 0, 88 public files, manifest `5b403015…b79c39`.
  `dist/` was deleted afterwards.
- `git diff --check`: clean.
- Browser suites, each exit 0, run one after another against the server above:
  `npm run test:saves` **20/20 groups in each engine**, 45 s; `test:back` **21
  checks in Chrome (Pixel 7) and 20 in WebKit (iPhone 15)** (each one more than
  before), 59 s; `test:commands` 13 groups in each engine (26 `PASS` lines),
  74 s; `test:browser`, all 14 Chromium suites (91 `PASS` lines, including
  `account-smoke`'s cloud restores on 旅程閣), 332 s.
- **Negative controls.** Each control changed `app.mjs` in the worktree; it
  was then restored from a saved copy and `cmp` confirmed it matched. Chrome.
  - With `restoreLocalProfile` passed to the account controller again (the
    fix unwired), the new Node test fails; `test:back` group (e) fails with
    `洞府 shows the restored journey's coins` (1200 !== 5000), the reported
    stale header; S13 fails with the same message for ← 返回旅途 (1200 !==
    4321), and, run first in a temporary reordering of the smoke, for the dock.
  - With the wrapper rendering but not closing a preparation, S13 fails
    waiting for the success toast. By the code, `preparationContent()` reads
    the cleared draft and throws inside the restore's promise; the error text
    shown was not captured.

**Not run or not verified:** `test:viewport`, `test:battle-table`, `test:shell`,
`test:wx01`, `test:inheritance`, `test:expansion`, `test:map-piece`,
`test:collection-display`, `test:contracts`, the literary preview smokes,
deploy dry runs and CI. `account-smoke` runs in Chromium only. Dialogs other
than quests and a preparation open when a cloud restore lands (for example a
codex card, 秘匣's choice or an import confirmation opened from the offer
before the landing) are not exercised. By the code they stay open, and such an
import, confirmed after the landing, is refused as a changed journey. A real
cloud API, a physical Android Back gesture and an iOS edge swipe are
unverified.

## D2 save durability · 2026-10-12

Branch `d2/save-durability`, from `origin/main` `7712a7b`. Source commits
**`36d7d84`** (the restore checks move into `profile-store.mjs` `store.restore`),
**`52d731a`** (`platform.mjs`, `save-status.mjs`, `save-ui.mjs`, `saves.css`, the
`app.mjs` wiring and `tests/save-durability.test.mjs`) and **`aaf5e9e`**
(`tools/save-durability-smoke.mjs` and `npm run test:saves`); the commit after
them changes documentation only. Not merged, pushed or deployed. No hosted
service, no network request outside loopback; the cloud option was checked
against intercepted fixture APIs only. Design and rules:
[LOCAL-COMMANDS §11 and §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12).

**Environment.** macOS 26.6.2, Node 26.0.0, Python 3 (`tools/serve.py`),
Playwright 1.63.0 with Google Chrome 154.0.8037.98 (Chromium suites) and
Playwright's WebKit (user agent Safari 26.6), headless, against this worktree's
`python3 tools/serve.py --port 4202` on `127.0.0.1:4202`, started after the new
files were allowlisted. Synthetic saves only.

**Checks** (each on the tree of `aaf5e9e`, whose runtime equals `52d731a`'s; the
documentation commit changes no checked file):

- `node --test tests/*.test.mjs`: exit 0, **542/542** (main's 530, plus 11 in
  `tests/save-durability.test.mjs` and 1 in `tests/hosting.test.mjs`).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, `findings: []`. An earlier draft named two
  actions `confirm-import` and `journey-import`; the registry's asset walker read
  the quoted text after the word `import` as a module path and reported two
  `public-graph-unlisted` findings, so they are `import-confirm` and
  `import-review`.
- `npm run build`: exit 0, **87 public files** (main's 83 plus `platform.mjs`,
  `save-status.mjs`, `save-ui.mjs` and `saves.css`), 74,415,733 B, manifest
  `77ab3a00…6796`. `dist/` was deleted afterwards.
- `GAME_URL=http://127.0.0.1:4202 npm run test:saves`: exit 0, **8/8 groups in
  Chromium and 8/8 in WebKit**: S1a export in the existing format and the status
  date; S1b clear site data → restore offer → import restores an identical
  journey fingerprint, the new journey kept as the recovery copy; S2a declining
  the confirmation and six refused files (oversize, unparsable, future version,
  tampered, mid-battle, a cloud snapshot) leave every journey byte unchanged;
  S2b a `writing` fence refuses at the confirmation; S2c dismissing the offer
  changes no profile byte and it stays dismissed; S2d an unfinished battle
  refuses before the file picker opens; S3 each guest prompt appears once per
  milestone and `persist()` (a spy) runs once, after the first win, never on
  load; S4 signed in (fixture API), the offer's 雲端旅程 leads into the existing
  cloud restore, and a cloud backup becomes the last backup.
- `GAME_URL=http://127.0.0.1:4202 npm run test:commands`: exit 0, 13/13 groups
  in Chromium and 13/13 in WebKit.
- `GAME_URL=http://127.0.0.1:4202 npm run test:browser`: exit 0, all **14
  Chromium suites**, the account smoke included (91 `PASS` lines). None of them
  was changed; several start from a new journey or win battles, which now put
  the restore offer or a backup prompt on the lobby.
- `git diff --check`: clean.
- **Negative controls** (each edit reverted, and `git status` checked clean
  afterwards): removing the canonical-day check from `platform.mjs` made the
  refused-files test of `tests/save-durability.test.mjs` fail (10/11), and asking at every
  milestone in `save-status.mjs` made the `persist()` spy test fail (10/11).
  Without `saves.battleFinished` in `app.mjs`, `tools/save-durability-smoke.mjs`
  passed S1a–S2d in Chromium and timed out at S3 waiting for the first-win
  prompt. The two Node controls were made while the first `test:browser` run
  was in progress, for a few seconds each; that run passed, and the run recorded
  above was repeated afterwards on the clean tree.
- Visual check at 360×640 and 390×844 (Chromium, screenshots read and deleted):
  the lobby strip fits one line with 44 px targets, and the continue button and
  the dock still receive their own clicks; the import confirmation shows both
  journeys and the recovery note on one dialog page.

**Not run or not verified:** real iPhone seven-day eviction, iOS 26 home-screen
storage isolation and real `persist()` answers (all **UNVERIFIED**; the smoke
replaces `persist()` with a spy and headless engines ask no person); the
account smoke in WebKit (`tools/account-smoke.mjs` launches Chromium only);
`test:inheritance`, `test:wx01`, `test:battle-table`, `test:viewport`,
`test:expansion`, `test:collection-display`, `test:map-piece` and the literary
preview suites; separate browser processes; the Safari app, Firefox and
physical devices; Node 22; deploy dry runs, the SQL harness, CI and any hosted
service.

### D2 review fixes · 2026-10-12

Source commits **`a290151`** (the fixes, with their Node assertions and smoke
groups) and **`4ba6e31`** (the smoke checks the strip's no-wrap rule directly),
after review round 1 of `f6112b8`; the commit that adds this note changes
documentation only. Still not merged, pushed or deployed; no hosted service and
no network request outside loopback. Same environment as the entry above, against
this worktree's `python3 tools/serve.py --port 4202` (started after the changes;
no allowlist change). The rules:
[LOCAL-COMMANDS §11 and §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12).
This note corrects two statements in the entry above: its S4 reached 雲端旅程 only
after 旅程閣 already knew the account, and its "persist() runs once, after the
first win" holds for a new journey on a page that is not an installed web app.

The review reported twelve findings, several overlapping; all are low after
verification (the restore-offer one was first rated medium).

**Fixed:**

- **Restore offer without a cloud path.** The offer showed 雲端旅程 only when
  旅程閣 already knew the player was signed in, which on the first lobby after an
  eviction it never does. Now 雲端旅程 is there whenever the account is unknown;
  it opens 旅程閣, which looks the account up as before and opens the cloud
  restore confirmation for a signed-in player. It is left out only for a guest
  旅程閣 has found cannot sign in now. The lobby still makes no account request.
- **Strip at 340 px.** Under 600 px the strip wrapped and its buttons hung 24 px
  below its 48 px box, over the lobby heading. It now never wraps, and at 380 px
  or narrower the buttons drop their arrows, so the label stays whole.
- **首勝 on a sixth win.** The first win this device records is a milestone, so
  an existing journey's next win showed 首勝已記. The strip now says 首勝 only when
  the journey has one win, and 勝局已記 otherwise; its close reads
  關閉提示，不會再出現 instead of 稍後再說. The milestone itself is unchanged and now
  documented: an existing journey is asked at its next win.
- **"Waiting" forever.** A `requested` persistence record whose page closed
  before the answer read 已要求，等候瀏覽器回覆 on every later visit. The next page
  start now settles it from `persisted()`, which never prompts: `granted`, or
  the new `unanswered` (未有回覆（瀏覽器未確認保留）). `persist()` is not called again.
- **Recovery copy replaced silently.** The import confirmation now says when it
  replaces the one recovery copy this browser keeps, and how to download it
  first. The cloud restore's own dialog, from before D2, still does not.
- **Untested offer close.** Both smoke assertions restored a journey that had
  played, which hides the offer anyway. S1b and S4 now check the record itself.

**Documented, not changed:**

- **A quote from before an import into a journey without a ledger.** Re-importing
  an unchanged copy (this device's own export) leaves the quote's slot free, so it
  commits once at its quoted price, never a duplicate (§13 item 2). §11 and §19
  had said it is refused as `stale`, which holds only for a changed copy. The
  packet asked for §15 decision 1 as currently proposed, so the import still
  retires only a lineage with a ledger. A Node case now pins the commit, and
  HANDOVER says the exit item holds only for journeys with a ledger.
- **Signed-in players prompted.** The lobby knows a player is signed in only
  after 旅程閣 looked the account up in that page, so before that a signed-in
  player is prompted like a guest. Asking at the lobby would make every new
  journey and first win send an account request; `tools/smoke.mjs` and
  `tools/journey-smoke.mjs` fail on any 4xx, which `tools/serve.py` returns for
  `/api/`. The docs and the code comment now state the condition, and the strips
  say the latest progress is only in this browser, which also holds for a
  signed-in player.
- **"Asked once."** HANDOVER and MOBILE-RELEASE now say an installed web app asks
  at every launch until granted, as LOCAL-COMMANDS §19 already did.

**Checks** (runtime of `4ba6e31`; the documentation commit changes no checked file):

- `node --test tests/*.test.mjs`: exit 0, **542/542** (the new cases are
  assertions inside the 11 existing D2 tests). Python: 9 tests OK.
- `npm run audit:content`: exit 0, `findings: []`.
- `npm run build`: exit 0, **87 public files**, 74,434,167 B, manifest
  `ef94bbfc…84a0`. `dist/` was deleted afterwards.
- `git diff --check 7712a7b`: clean (including the documentation edits).
- `GAME_URL=http://127.0.0.1:4202 npm run test:saves`: exit 0, **11/11 groups in
  Chromium and 11/11 in WebKit**. New or changed: S1b checks the offer record
  closes; S1c the import confirmation names the recovery copy it would replace
  and declining writes nothing; S2c a guest's offer has 雲端旅程 until 旅程閣 finds
  email login off, then neither the button nor its label mentions the cloud; S3
  a new journey's first win reads 首勝已記; S4 the first lobby's 雲端旅程 opens
  旅程閣, which makes one account request and opens the cloud restore
  confirmation; S5a at 340 px the offer's three buttons stay inside the 48 px
  strip, take their own taps top and bottom, the label is whole, the lobby
  heading is uncovered and the strip does not wrap; S5b a journey with five wins
  reads 勝局已記 in a strip that fits 340 px, and a seeded `requested` record reads
  未有回覆 in 旅程閣 with no `persist()` call.
- `npm run test:commands`: exit 0, 13/13 groups in each engine.
- `npm run test:browser`: exit 0, all 14 Chromium suites (91 `PASS` lines), 417 s.
- `npm run test:viewport`: exit 0 in both engines (46 `PASS` lines), 573 s.
- `npm run test:wx01`: exit 0, its three smokes in both engines (54 `PASS` lines).
- **Negative controls** (each reverted with `git checkout` from the commit, and
  `git status` checked clean): without the `wins` copy choice, the markup test
  failed (10/11) and S5b failed; with `cloud` back to the known account only, the
  `app.mjs` wiring test failed (10/11) and S2c failed ("a cloud path while the
  account is unknown"); without the page-start settle, the `persist()` test
  failed (10/11) and S5b failed (`requested` for `unanswered`); without the
  recovery note, S1c timed out; without `saves.closeRestoreOffer()`, S1b failed
  ("a successful restore closes the offer"); with `saves.css` as before, S5a
  failed (buttons at y 88.5–132.5 under a strip ending at 109). Partial controls:
  without only the arrow rule, S5a failed on a cut label; without only the
  no-wrap rule, S5a passed at 340 px, so `4ba6e31` checks the computed
  `flex-wrap` directly, and that control then failed. The browser controls ran in
  Chromium only.
- Visual check at 340×700 (WebKit, one screenshot, read and deleted): the offer
  sits on one row with 備份檔, 雲端旅程 and ×, and 洞府 · 執令者 Lv.1 below it is
  clear.

**Not run or not verified:** the same items as the entry above, except
`test:viewport` and `test:wx01`, which ran here; plus the browser negative
controls in WebKit; `test:inheritance`, `test:battle-table`,
`test:expansion`, `test:collection-display` and `test:map-piece`; a real
Firefox permission prompt left unanswered (the stuck record was seeded or made
with a `persist()` that never settles); a signed-in player on a real hosted
account.

### D2 second review fixes · 2026-10-12

Source commit **`22c9f90`** (the fixes, their Node cases and smoke groups S6–S10),
after review round 2 of `394f98e`; the commit that adds this note changes
documentation only. Still not merged, pushed or deployed; no hosted service and
no network request outside loopback. Same environment as the entries above,
against this worktree's `python3 tools/serve.py --port 4202`, started fresh for
this round (no allowlist change). The rules:
[LOCAL-COMMANDS §11 and §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12).
This note corrects the entries above: their S1a ("the status date", "shows its
date as the last backup") checked the defect below as intended behaviour, and
"old … files are refused" now holds only below profile v3.

The review reported five findings; two (1 and 3) are the same defect.

**Fixed:**

- **An export counted as a backup (findings 1 and 3, low).** `exportSave()`
  recorded the last backup as soon as the download link was clicked, but a page
  cannot tell whether the browser saved an `<a download>` file. With
  `acceptDownloads: false` (every download refused) the reviewers saw
  上次備份：(date) · 匯出檔案, the toast 旅程備份已匯出。, the first-win strip gone after
  its own 匯出備份, and a prompt due before the export marked `skipped`. Now
  `shanhai.saves.v1` keeps the export apart (`lastExport`), 旅程閣 reads
  上次匯出：(date) · 已開始下載，此頁無法確認檔案已儲存, the toast reads
  已開始下載旅程備份；請確認檔案已儲存。, and only a cloud backup the account API
  confirmed saved is 上次備份, ends the strip and skips a prompt. A record an
  earlier D2 build wrote with `kind: 'export'` now reads as no backup (D2 never
  shipped). `showSaveFilePicker` and `navigator.share({ files })` were not used:
  they would change the export flow per platform. The reviewers' narrower point
  holds: only a prompt due before the export, not one after it, was skipped.
- **The offer's 雲端旅程 landed on 此裝置 (finding 2, medium).** Without a cloud
  backup to confirm (a guest, a signed-in player without one, an offline
  player), 旅程閣 opened on its default 此裝置 tab with the new journey's stats and
  the sign-in hidden under 雲端旅程, although §19 and NAVIGATION said the sign-in
  shows. The handler now selects the 雲端旅程 module after `navigate('account')`;
  a confirmation still takes over when there is a backup.
- **v0.5.1 exports refused (finding 4, medium; one verifier rated it low).**
  Every public release (v0.4.1, v0.5.0, v0.5.1) exported a v3 profile, which the
  import refused as old, while the restore offer promised a restore from an
  exported backup. A v3 or v4 file is now migrated exactly as `load()` migrates
  the same journey under its legacy key (an in-memory store holding only the
  file), then checked by every v5 rule and wrapped as a v5 backup, so a journey
  over the legacy cloud cap of 2,000 copies also restores. Files below v3 are
  still refused (`這份備份來自 v0.4.1 之前的萬象契…`). The confirmation says the file
  is migrated.
- **Three documented rules without a test (finding 5, low).** An export counts
  only when the file would import (S2d now exports mid-battle), a backup ends the
  prompt (S7, with a cloud backup since the fix above), and a WX receipt's
  resume strip comes first (S9: the due prompt stays `due` and appears once the
  receipt is acknowledged). The Node wiring test pins the same three lines.

**Real v0.5.1 exports** (scratch script; `git archive v0.5.1 '*.mjs'` into the
scratchpad, deleted afterwards): v0.5.1's own `claimLogin(createProfile())`
export is byte-identical to the v3 projection the new Node test uses, and through
this tree's `checkJourneyText` a fresh 16-card export, a 24+1-card export after
three packs, a won battle and a merchant sale, and a 2,001-copy export (which
v0.5.1's legacy cloud wrap refuses) all pass as legacy with identical UIDs,
coins, XP and stats; a mid-battle export is refused as `unfinished`.

**Checks** (runtime of `22c9f90`; the documentation commit changes no checked file):

- `node --test tests/*.test.mjs`: exit 0, **543/543** (one new D2 test, 12 in
  `tests/save-durability.test.mjs`). Python: 9 tests OK.
- `npm run audit:content`: exit 0, `findings: []`.
- `npm run build`: exit 0, **87 public files**, 74,423,348 B, manifest
  `4eee83e5…b10c`. `dist/` was deleted afterwards.
- `git diff --check 7712a7b`: clean.
- `GAME_URL=http://127.0.0.1:4202 npm run test:saves`: exit 0, **16/16 groups in
  Chromium and 16/16 in WebKit** (about 20 s each), before the commit and again
  on it. Changed: S1a reads 上次匯出
  and no backup; S2d an export during the battle is not recorded. New: S6 with
  every download refused, the strip stays, 旅程閣 claims no backup and a prompt
  due before the export is still shown; S7 a confirmed cloud backup ends the
  prompt (fixture API); S8 at 390 px the offer's 雲端旅程 lands on the 雲端旅程 tab
  with the email form shown for a guest, and the cloud panel for an offline
  player; S9 the WX receipt strip first; S10 a v0.5.1 export restores from the
  offer as the same journey in v5.
- `GAME_URL=http://127.0.0.1:4202 npm run test:browser`: exit 0, all 14 Chromium
  suites (91 `PASS` lines), 305 s, on the tree before the commit; the only later
  runtime change reflows a comment in `save-status.mjs`.
- **Negative controls** (each reverted from a scratch copy of the fixed files,
  and `git diff` checked byte-identical afterwards): with the export recorded as
  the backup again (`save-status.mjs` and the status markup from `394f98e`, and
  `backupMade('export')`), 4 of 12 Node tests failed, S1a timed out waiting for
  上次匯出 and S6 failed ("the strip stays"); without the 雲端旅程 module
  selection, the wiring test failed and S8 failed in both engines
  (`{ tab: '此裝置', shown: false }`) while S4 passed; with v3 refused again, the
  refusal and legacy tests failed and S10 timed out; recording an export that
  would not import failed the wiring test and S2d; without `saveNotice=null` on a
  cloud backup, the wiring test and S7 failed in both engines; without the
  receipt-first return, the wiring test and S9 failed in both engines. The smoke
  groups for the controls ran from a filtered scratch copy of the smoke.

**Not run or not verified:** the same items as the entries above; plus
`test:commands`, `test:viewport` and `test:wx01` this round (the fixes change no
command, fence, viewport or receipt code; S8 and S9 cover the two paths they
touch); a real cancelled save dialog, a real blocked download and iOS Safari's
download sheet (only `acceptDownloads: false`), and whether the export's 1 s
`revokeObjectURL` races that sheet; a signed-in player without a cloud backup
pressing 雲端旅程 (the same code path as S8's guest).

### D2 third review fixes · 2026-10-12

Source commit **`a6467b5`** (the fixes, their Node cases and smoke groups S7, S10b
and S11), after review round 3 of `e6471b0`; the commit that adds this note
changes documentation only. Still not merged, pushed or deployed; no hosted
service and no network request outside loopback. Same environment as the entries
above, against this worktree's `python3 tools/serve.py --port 4202`, started fresh
for this round (no allowlist change). The rules:
[LOCAL-COMMANDS §11 and §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12).
This note corrects two statements above. The second-round note's **Real v0.5.1
exports** paragraph called the scratch files "exports" and the v3 fixture
"byte-identical" to v0.5.1's own export: both were v0.5.1's stored
`claimLogin(createProfile())`, serialised without `loadProfile()`, so their key
order is not the download's (finding 4, below). And HANDOVER's checkpoint said the
first entry's whole check list ran again after the second round; `test:commands`,
`test:viewport` and `test:wx01` did not, as that note's own "Not run" says
(finding 5). The first entry's 360×640 visual check (both journeys and the
recovery note on one page) was made before the second round added the legacy note.

The review reported five findings: one medium, four low.

**Fixed:**

- **The import confirmation's last note under the pager (finding 1, medium).**
  `importConfirmMarkup` put the file name, the legacy note (added in round 2), the
  comparison and both footnotes in one `.import-review` block, the only item of the
  dialog's paged list. The pager pages whole items, so a block taller than the page
  only set `data-viewport-overflow="true"` (no CSS reads it) and its bottom painted
  under the pager. Measured here before the fix, in Chromium: with a v0.5.1 file
  and a recovery copy kept, `[data-recovery-replaced]` spans 511–549 px against a
  pager at 507 (340×640 and 360×640), 534 (375×667) and 531 (390×664), and
  `elementFromPoint` at its bottom-left returns `← 上頁`; 390×844 and 414×736 were
  clear. Landscape was worse: with the same file at 844×390 and 667×375 the block
  ran past the pager and under the dialog's buttons. Now the confirmation is two items, `import-notes` (the file,
  the legacy note, the recovery-copy note and the replaced-copy warning) and
  `import-compare`, so the pager can page them, notes first. The pager sizes a page
  by its tallest item, so splitting alone gave two pages at 340×640; under 600 px
  wide the two journeys now sit side by side with one figure per row, and both
  items fit one page. After the fix, with a long file name, seven-digit coins and a
  merchant-held copy (the tallest content tried): items end at 464 px against a
  pager at 507 (340×640, both engines); one page at 340×640, 375×667 and 390×664
  in both engines and also at 360×640, 390×844 and 414×736 in Chromium; two pages
  at 844×390 (both) and 667×375 (Chromium), with nothing past the pager. The
  suggested `overflow-y:auto` was not used: the viewport model pages instead of
  scrolling (`tools/viewport-smoke.mjs` fails a scrolling surface), and a 1 / 1
  pager over hidden scrolled text would say there is nothing more.
- **A prompt's 旅程閣 opened 此裝置 (finding 2, low).** The 首勝已記 / 勝局已記 / 新卡入藏
  strips used the header's `account-open`, which lands on the default 此裝置 tab:
  no 備份此裝置, sign-in or export there. The strip's 旅程閣 is now
  `backup-prompt-cloud`: it opens 旅程閣, selects 雲端旅程 as `restore-offer-cloud`
  does, and once the account lookup settles brings 備份此裝置 onto its page with
  `viewport.revealElement` (it was on page 2 or 3 of the cloud panel for a
  signed-in player). The header's button is unchanged.
- **上次備份 after 刪除雲端備份 (finding 3, low).** `lastBackup` was only ever set,
  so after a confirmed delete 旅程閣 showed 上次備份：(date) · 雲端備份 beside the cloud
  panel's 尚未備份, after a reload too. `account-delete` now records the API's
  confirmed delete (`recordBackupDeleted`, `deletedAt` in `shanhai.saves.v1`), and the
  line reads 上次備份：(date) · 雲端備份已刪除. A deleted backup no longer counts against
  a prompt due before it (`takePrompt`). The line still cannot follow a delete or an
  overwrite on another device or account.
- **The v0.5.1 fixture is the stored profile, not the download (finding 4, low).**
  v0.5.1's 匯出旅程備份 wrote `JSON.stringify(loadProfile(), null, 2)`, and
  `loadProfile` is `hydrateProfile(stored)`, which lists `collectionVersion`,
  `instances`, `instanceSerial`, `deckSlots`, `activeDeckId` and `merchantVault`
  after `serial` in that order. Checked with a scratch script over
  `git archive v0.5.1 '*.mjs'` (deleted afterwards), for a new journey at the
  test's clock: the stored object and the download are both 5,782 B and differ;
  the fixture equals the stored object; the new `v051Download` reordering of the
  fixture equals the download byte for byte; a second hydration keeps the
  download unchanged; and the download imports as legacy with 16 cards. The Node
  test and S10 now use the download order, and the Node test checks the stored
  order imports to the same snapshot. Import behaviour did not change.
- **HANDOVER overstated the round-2 checks (finding 5, low).** Its **Checked**
  bullet now lists each round's checks separately, and its not-run list names
  what was skipped after rounds 2 and 3.

**Checks** (runtime of `a6467b5`; the documentation commit changes no checked file):

- `node --test tests/*.test.mjs`: exit 0, **543/543** (the new cases are
  assertions inside existing D2 tests). Python: 9 tests OK.
- `npm run audit:content`: exit 0, `findings: []`.
- `npm run build`: exit 0, **87 public files**, manifest `186c6608…b5de`;
  `dist/` held 89 files, 74,440,479 B in all by a plain sum of file sizes (the
  earlier notes' byte counts may have been taken differently). `dist/` was deleted
  afterwards.
- `git diff --check` on `a6467b5`: clean.
- `GAME_URL=http://127.0.0.1:4202 npm run test:saves`: exit 0, **18/18 groups in
  Chromium and 18/18 in WebKit**, 42 s, on the commit (and on the tree before
  it). Changed: S3 checks the strip's `backup-prompt-cloud`; S7 runs at 390 px
  without the test's tab/page helper, and a prompt's 旅程閣 shows a guest the email
  form and a signed-in player 備份此裝置 on the 雲端旅程 tab; S10 uses v0.5.1's
  download order. New: S10b, the longest confirmation (a v0.5.1 file, recovery copy
  kept) at 340×640, 375×667 and 390×664 on one page and 844×390 on two, no item or
  warning past the pager, the warning hit-tested, notes first, declining writes
  nothing; S11, 備份此裝置 then 刪除雲端備份 against a fixture API, 雲端備份已刪除
  beside 尚未備份, after a reload too.
- `GAME_URL=http://127.0.0.1:4202 npm run test:browser`: exit 0, all 14 Chromium
  suites (91 `PASS` lines), 305 s, on the tree committed as `a6467b5`, before the
  commit was made.
- `GAME_URL=http://127.0.0.1:4202 npm run test:commands`: exit 0, 13/13 groups in
  each engine (26 `PASS` lines), 79 s, on the commit.
- **Negative controls** (each reverted from a scratch copy of the fixed files,
  and checked byte-identical with `cmp` afterwards; the full smoke ran, in
  Chromium unless stated): with `importConfirmMarkup` and `saves.css` as in
  `e6471b0`, the markup test failed (11/12) and S10b failed at 340×640
  (`dialog-content-0` ending at 553 against a pager at 507, the warning's hit
  `← 上頁`); with the split kept but the old `saves.css`, S10b failed at 340×640 on
  `第 1 / 2 頁` (nothing covered, but two pages). With the strip's 旅程閣 back on
  `account-open`, the markup test failed (11/12) and S7 failed in both engines
  (`{ tab: '此裝置', shown: false }` for a guest); without the reveal, the wiring
  test failed and S7 failed for the signed-in player (`{ tab: '雲端旅程', shown:
  false }`). With `account-delete` back to `account.deleteBackup()` alone, the
  wiring test failed (11/12) and S11 failed in both engines (as a timeout; after
  S11 was changed to assert the text first, it failed in Chromium on
  `上次備份：… · 雲端備份`); without the
  `deletedAt` check in `takePrompt`, the prompts test failed (11/12).
- During the controls one `git checkout` of the smoke discarded its uncommitted
  edits; they were applied again from the same edit script before any recorded
  run, and the runs above are on the restored file.

**Not run or not verified:** the same items as the entries above; plus
`test:viewport` and `test:wx01` this round (no viewport, dialog-adapter or
receipt code changed; the import confirmation is not in `tools/viewport-smoke.mjs`,
so S10b is its only layout check); the confirmation on a physical phone, with
enlarged text or at heights under 640 px in portrait (they should page, not
checked); the browser controls in WebKit except S7 and S11; whether a player
pages to the comparison at 844×390 before confirming.

## N1 mobile shell · 2026-10-11

Branch `n1/mobile-shell`, started from `origin/main` `7712a7b`; roadmap
packet N1, which the owner approved on 2026-10-11 for the v0.6.0 release
scope. Source commits **`623273d`** (safe areas, narrow widths, focus zoom,
touch), **`42d1285`** (the arena's tabs two by two in short landscape),
**`79fc4a4`** (44px module tabs: the WebKit rewards tab), **`9185563`** (slider
names, the only `app.mjs` change), **`f8c2134`** (map-piece WebKit launch) and
**`484854b`** (the shell smoke and static tests); the documentation commit
after them changes no served file. Not merged, pushed or deployed; no hosted
check, no service call and no third-party request. Design:
[NAVIGATION · Mobile shell](NAVIGATION.md#mobile-shell).

Environment: macOS 26.6.2, Node 26.0.0, Python 3.14.6, Playwright 1.63.0 with
WebKit 26.6 from Playwright's default cache (`webkit-2359`; this worktree has
no `test-results/webkit-runtime`), installed Google Chrome 154.0.8037.98 for
Chromium. All browser runs were headless against `python3 tools/serve.py
--port 4203`, started from this worktree before any edit (no allowlist
changed, so it was not restarted). Phones are Playwright device emulation
(Pixel 7 in Chromium, iPhone 15 in WebKit), not physical devices.

**Before the change** (`7712a7b`'s served files):
- Scratch probe with the Pixel 7 / iPhone 15 descriptors: at 302 and 320px wide
  Chromium laid the page out 340px wide (`innerWidth` 340), and WebKit kept a
  302/320px viewport with a 340px `scrollWidth` (38px and 20px sideways
  overflow), from `body{min-width:340px}`. In iPhone 15 landscape (734×343)
  the arena's 來日 tab was at y 249–293 and the dock started at y 290; at
  844×390 they did not touch.
- `SHELL_AUDIT=1 GAME_URL=http://127.0.0.1:4203 node tools/shell-smoke.mjs`
  (Chromium, the smoke as first written): both volume sliders had an empty
  accessible name (`- slider: "0.35"`); 14 inputs/selects computed 10–14px
  (the settings selects 10px, the collection search and deck name 12px, the
  email field and pill slider 14px, the rest 11px); then the run stopped at
  302×640, where clicking a 旅程閣 (`account-open`) control timed out because
  the overflowing header intercepted the pointer.
- Two desktop screenshot sets captured from this tree were byte-identical to
  each other, so the comparison below is deterministic.

**During the change:**
- With the first CSS commit's rules but not yet `79fc4a4`,
  `BROWSER=webkit VIEWPORT_SIZE=360x740 node tools/expansion-smoke.mjs` failed
  exactly as RELEASE-NEXT A6 recorded: `360x740/rewards/grants`, control
  `module`, width 43.078125. The tab is 異聞: WebKit fitted all five rewards
  tabs on one 314px line at their content widths, while Chromium wrapped the
  fifth tab and grew the rest (異聞 60.3px). With `min-width:44px` WebKit gives
  it 44.28px.
- `BROWSER=webkit PLAYWRIGHT_BROWSERS_PATH=<worktree>/test-results/webkit-runtime
  node tools/map-piece-smoke.mjs`, which is what the old line 13 forced when the
  variable was unset: exit 1, `browserType.launch: Executable doesn't exist at
  …/test-results/webkit-runtime/webkit-2359/pw_run.sh`, before any check. A
  harness fault: the script set that path whether or not the folder existed.
  After `f8c2134`, with the variable unset: exit 0.
- Measured in WebKit at `42d1285`'s CSS: the short-landscape arena grid rows are
  `44px 188px` at 734×343 and `44px 156px` at 844×390 with the 48/34px test
  insets; the two-by-two tab rail is 93px tall.

**Checks** ran at `f8a9391`. The branch was then rebuilt from `623273d` only to
correct one commit message (the arena commit's overlap figure); `484854b` has
the same tree (`4869c73`), so every result below applies to it unchanged.

| Command | Result |
| --- | --- |
| `node --test tests/*.test.mjs` | exit 0, **535/535** (530 before, plus 5 in `tests/mobile-shell.test.mjs`) |
| `npm run audit:content` | exit 0, 150 entries (120 `local-playable`, 30 `preview`), no findings |
| `npm run build` | exit 0, **83 public files** (no new runtime file), manifest `4a33b0ef…f7cf`; `dist/` deleted afterwards |
| `git diff --check` | clean |
| `GAME_URL=http://127.0.0.1:4203 npm run test:shell` | exit 0 (37 s): 13/13 checks in Chromium, then 13/13 in WebKit |
| `… npm run test:viewport` | exit 0 (573 s): 23/23 in each engine |
| `… npm run test:battle-table` | exit 0 (305 s): 40/40 in each engine |
| `… npm run test:expansion` | exit 0 (250 s): 16/16 in each engine, all six sizes in one run (899 and 892 layout checks); RELEASE-NEXT §12 item 13 needs no waiver if N1 merges |
| `… npm run test:map-piece` | exit 0 (67 s): 8/8 in each engine, WebKit launched from Playwright's cache |
| `… npm run test:browser` | exit 0 (376 s): all 14 Chromium suites |
| `… npm run test:commands` | exit 0 (91 s): 13/13 groups in each engine |
| `… npm run test:inheritance` | exit 0 (80 s): 9/9 in each engine |
| `… npm run test:collection-display` | exit 0 (53 s): 10/10 in each engine |
| `… npm run test:wx01` | exit 0 (216 s): wx01-presentation, profile-recovery and wx01-box in each engine, 54 PASS lines |
| `python3 -m unittest discover -s tests -p '*_test.py'` | 9 tests OK |

The required suites ran from 23:18:58 to 23:45:46 UTC on 2026-10-11, the last
four (not required; they cover the card page, inheritance, the collection and
WX-01 boxes, whose dialogs and inputs N1 restyled) from 23:46:33 to 23:53:53.
`test:shell` also printed, without failing, where the viewport controller
flags content taller than its frame (`data-viewport-overflow`): at 320×568
the collection's card list and the arena; with the 48/44/34/44px insets, the
collection on the phone viewport (and the arena on the iPhone 15), and the
collection, market, 旅程閣 and arena at 844×390. Vertical fit under about 600px
of usable height was not part of N1 and is left open.

**Desktop:** 28 PNG screenshots (Chromium and WebKit; 1440×900 and 1280×720;
lobby, collection, market, arena, settings dialog, 旅程閣 and a battle; a
synthetic save, fixed clock and random source) were taken from `7712a7b`
before any edit and again after: on the working tree that became the source
commits, and at `f8a9391`. All 28 SHA-256 hashes matched both times. Three
were also inspected by eye; all were deleted afterwards.

Not run: physical iPhone or Android devices (real `env()` insets, iOS focus
zoom, pull-to-refresh and rubber band, long press, rotation; listed in the
[M5.1 checklist](MOBILE-RELEASE.md#m51-phone-checklist)); a Capacitor build or
SystemBars override (no native project); the Safari app and Firefox;
`npm run test:liaozhai` and `npm run test:honglou` (their pages load none of
the changed stylesheets); a browser check of the local `playtest.html`, which
loads `styles.css`; `npm run preview -- --dry-run`, deploy dry runs, the SQL
harness and CI.

### N1 review fixes · 2026-10-12

Review round 1 sent six independently verified findings. They are fixed on
the same branch in source commits **`a313f08`** (the hub tabs anchored to the
shell), **`8cdd1d4`** (the compact card grids and market tabs on 302–349px
screens) and **`5b31a4e`** (the smoke and static guards). The documentation
commit after them changes no served file. The 2026-10-11 record above stays as
written, and these notes correct it. Not merged, pushed or deployed. No hosted
check, service call or third-party request.

Environment: the same as on 2026-10-11 (macOS 26.6.2, Node 26.0.0, Python
3.14.6, Playwright 1.63.0, WebKit 26.6 from Playwright's cache, Chrome
154.0.8037.98). The runs used `python3 tools/serve.py --port 4203`, started
from this worktree; no allowlist changed. Scratch probes used the shell smoke's
fixture (every WX-01 printing minted, 50,000 coins, 1,000 dust) with Playwright
emulating a Pixel 7 in Chromium and an iPhone 15 in WebKit.

**Findings and fixes:**
1. *(medium, N1 regression)* Short landscape positions the cards hub tabs
   absolutely. No ancestor was positioned, so `right:25%` was measured from the
   whole viewport, while `#app`'s inset padding moved 旅程閣 inward.
   - Measured at `64d662c` in WebKit at 852×393 with 0/59/21/59px insets: the
     tabs spanned x 434–639 and 旅程閣 603–695.
   - In short landscape the shell is now the containing block. A WebKit scan at
     844×390 of the lobby, the collection (all tabs and modules), market,
     arena, world, 旅程閣 and a battle found the hub tabs were the only
     absolutely positioned element anchored to the viewport. The tabs use
     `top:0` and `right:max(25%,172px)`.
   - After the fix, 旅程閣 is clear by 18px at 852×393, 844×390 (59px or 44px
     sides), 812×375, 874×402 and 780×360 with insets, and by 30–36px at
     896×414, 932×430 and 956×440 (WebKit). With no insets it is clear by
     16–74px from 568×320 to 1100×480; at 844×390 the tabs moved from 427–633
     to 410–615. Chromium matched within 2px. No header control overlapped
     another at any of these 17 sizes, in either engine.
2. *(low)* At 302px the compact grid's `minmax(285px,1fr)` track overflowed the
   278px shell. The fix is `minmax(min(285px,100%),1fr)`.
3. *(low)* Seven 44px market tabs need 326px with their gaps. At 302px and 320px
   they overlapped by about 4px and 1.3px, and 回購 ended 7px and 4px past the
   shell.
   - Below 350px they now wrap four and three: each tab is at least 67.3px wide
     at 302px, 71.8px at 320px and 79px at 349px. At 350px the one-row tabs
     are exactly 44px.
   - The second row first pushed the 商旅 cards' buy buttons under the pager at
     302×640. Keeping the market title for screen readers only took that height
     back. The viewport controller then flagged exactly the same market modules
     as with one row: none at 302×640, 西行印 and 商旅 at 320×568.
4. *(low)* The codex tab was 303px wide at 302px: Chromium `innerWidth` 303 and
   `scrollWidth` 303 in both engines, from the rotated `.rarity-dot` at the end
   of a 285px track. The grid fix in item 2 removes it, and the dot now ends
   inside the shell. The dot itself is unchanged: its 1.24px of rotation stays
   within `.collection-source`'s 2px margin.
5. *(low, docs)* The open vertical-fit item was scoped as "under about 600px of
   usable height", which was wrong. These Chromium measurements, with no insets
   unless stated, show the collection's card list flagging on taller phones too:

   | Viewport | List frame | Tallest card | Flagged |
   | --- | --- | --- | --- |
   | 412×839 | 409px | 361px | no |
   | 412×810 | 380px | 361px | no |
   | 412×800 | 370px | 361px | no |
   | 412×790 | 360px | 361px | yes |
   | 412×760 | 330px | 361px | yes |
   | 412×741 | 311px | 361px | yes |
   | 412×740 (compact layout) | 310px | 176px | no |
   | 393×800 | 370px | 361px | no |
   | 393×780 | 350px | 361px | yes |
   | 393×760 | 330px | 361px | yes |
   | 360×800 | 370px | 361px | no |
   | 360×780 | 350px | 361px | yes |
   | 360×740 (compact layout) | 310px | 176px | no |
   | 412×839 with 48/0/34/0 insets | 333px | 361px | yes |
   | 412×839 with 0/44/0/44 insets | 409px | 386px | no |
   | 412×915 with 48/0/34/0 insets | 409px | 361px | no |
   | 320×568 (compact layout) | 138px | 176px | yes |
   | 302×640 (compact layout) | 210px | 176px | no |

   In WebKit, 393×852 with 59/0/34/0 insets (list 335px) and 412×790 flag,
   while 393×852 with no insets (list 422px) does not. 393×659 flags with
   48/44/34/44 insets (list 153px, card 176px) and not without (229px).

   The 三套牌組 tab at 302×640 flags with or without the grid fix. NAVIGATION
   (Limits), MOBILE-RELEASE (Short screens) and HANDOVER now say this, and the
   contradictory "640px" figure is gone.
6. *(low, docs and guard)* No check read the item-6 rules.
   - `test:shell` now reads them as computed styles, and
     `tests/mobile-shell.test.mjs` guards the declarations.
   - `CSS.supports('-webkit-touch-callout','none')` is false in both engines, so
     MOBILE-RELEASE now lists that rule as declared, not observable in
     emulation.

**Each regression check fails with its fix reverted.** Each fix was reverted in
the worktree in turn, then restored byte for byte. The runs used
`SHELL_AUDIT=1 GAME_URL=http://127.0.0.1:4203 [BROWSER=webkit] node
tools/shell-smoke.mjs` and `node --test tests/mobile-shell.test.mjs`.

| Fix reverted | Shell smoke (Chromium / WebKit) | Static guard |
| --- | --- | --- |
| Hub anchor | 6 / 6 findings: the header check at 844×390 with 48/44/34/44 insets and at 852×393 with 0/59/21/59 insets, on all three tabs. At 852×393, taps at x 614–637 hit `cards-tab:codex` instead of `account-open` | Fails |
| Grid | 4 / 3 findings: a 我的戰卡 group at [17,302] against the shell's [12,290]; on the codex, `innerWidth` 303 (Chromium) and `scrollWidth` 303 | Fails |
| Market wrap | 4 / 4 findings: six overlapping tab pairs, and 回購 past the row and the shell at 302 and 320 | Fails |
| Touch rules | 14 / 16 findings: `touch-action` and `overscroll-behavior` (and, in WebKit, card-art `user-select`) | Fails |

In Chromium, card art also inherits `user-select:none` from `.card`, a rule on
`main`. That is why the Chromium count has no art finding.

**Desktop is unchanged.** Screenshots were taken with the fixes in place and
again with the old rules injected, in each engine. The save was small (900
coins, 40 dust). The screens were the lobby, collection, decks, codex, market
and arena, at 1440×900 and 1280×720. All 12 pairs were identical in each
engine. At 302×640 the injected rules did change the collection, codex and
market, so the injection worked.

**Commands** (at `5b31a4e`; the docs commit changes no served file):

| Command | Result |
| --- | --- |
| `node --test tests/*.test.mjs` | exit 0, **538/538** (3 new static guards) |
| `npm run audit:content` | exit 0, 150 entries (120 `local-playable`, 30 `preview`), no findings |
| `npm run build` | exit 0, 83 public files, manifest `f8e13f08…8380`; `dist/` deleted afterwards |
| `git diff --check` | clean |
| `GAME_URL=http://127.0.0.1:4203 npm run test:shell` | exit 0: **18/18** checks in Chromium, then 18/18 in WebKit (13 before) |
| `… npm run test:viewport` | exit 0 (570 s): 23/23 in each engine |
| `… npm run test:expansion` | exit 0 (216 s): 16/16 in each engine (899 and 892 layout checks) |
| `… npm run test:battle-table` | exit 0 (251 s): 40/40 in each engine |
| `… npm run test:collection-display` | exit 0 (39 s): 10/10 in each engine |
| `… npm run test:map-piece` | exit 0 (59 s): 8/8 in each engine |
| `… npm run test:browser` | exit 0 (311 s): all 14 Chromium suites |
| `… npm run test:wx01` | exit 0 (211 s): 54 PASS lines |

The browser suites ran one after another from 01:05:56 to 01:33:33 UTC on
2026-10-12.

Not run: physical phones (every [M5.1](MOBILE-RELEASE.md#m51-phone-checklist)
item is still open); `test:commands` and `test:inheritance` (the fixes touch
no rule their pages use outside the collection, market and short-landscape
header); `test:liaozhai` and `test:honglou`; the Python unit tests; preview,
deploy dry runs, the SQL harness and CI. Not fixed: in short landscape the hub
tabs still overprint the wallet figures (coins and dust). They did before N1
too, and they no longer cover any control.

### N1 review round 2 · 2026-10-12

Review round 2 sent three independently verified low-severity findings. The
fix and its guards are in source commits **`751c35a`** (the short-landscape
market) and **`70d713c`** (`test:shell` and a static guard). The documentation
commit after them changes no served file. The records above stay as written;
these notes correct them. Not merged, pushed or deployed. No hosted check,
service call or third-party request.

Environment: as above (macOS 26.6.2, Node 26.0.0, Python 3.14.6, Playwright
1.63.0, WebKit from Playwright's cache, installed Chrome), with
`python3 tools/serve.py --port 4203` started from this worktree; no allowlist
changed. Probes used the shell smoke's fixture with Playwright emulating a
Pixel 7 in Chromium and an iPhone 15 in WebKit, and set the
`--safe-area-inset-*` properties the way `test:shell` does.

**Base comparison.** For the `7712a7b` figures, the worktree was cloned with
`cp -c` (APFS) without `.git`, `node_modules`, `dist` or `test-results`, and
the eleven served files N1 changes were overwritten with
`git show 7712a7b:<path>` run in the worktree. No git command ran inside the
copy. The worktree's server on 4203 was stopped, the copy was served on 4203
(its `index.html` had no `viewport-fit=cover`, and the arena's 來日 was 3px
into the dock at 734×343, as at `7712a7b`), then the copy was stopped and
deleted and the worktree's server restarted. At the start of this round the
worktree was clean on `n1/mobile-shell` at `28c6ae3`. Its reflog holds a 03:12 (+0100)
checkout to `7712a7b` from a reviewer's clone that had kept the worktree's
`.git` file; that reviewer reported restoring HEAD and the index.

**Findings:**
1. *(low, N1 regression)* In Safari's toolbar-visible landscape the dock's
   lift above the home indicator (`margin-bottom: max(3px, bottom inset)`,
   short landscape) covered the market's buttons.
   - Under `viewport-fit=cover` an iPhone 15 there is 852×343 with 0/59/21/59px
     insets (734×343 with none before) and an iPhone 13/14 844×340 with
     0/47/21/47px (750×340). The dock rises 18px, and the market cannot scroll.
   - Measured at `28c6ae3` (both engines; the dock's top at 272 and 269):

     | Tab | Control | Under the dock at 852×343 / 844×340 |
     | --- | --- | --- |
     | 秘匣 | `pack-set:wx01` (西行秘匣) | 15 / 18px |
     | 秘匣 | `buy-pack` (開啟秘匣) | 14 / 17px |
     | 秘匣 | `wx01-odds` | 10 / 13px |
     | 西行印 | `wx01-redeem`, `world` | 12–13 / 15–16px |
     | 秘券 | `ticket-open` | 29 / 32px of 44 |

     At 734×343 with no insets only `ticket-open` was under the dock (11px),
     which `7712a7b` shares.
   - **Fix:** the dock keeps its lift. In short landscape (`max-height: 500px`
     and `min-width: 701px`) the market is a grid: its title (with the
     subtitle beneath it) shares the tab row, so modules start 35px higher
     (y 103, was 138). 秘券's ticket card puts its note beside its button and
     trims its padding (12px to 8px top and bottom) and its heading and
     paragraph margins. Afterwards,
     no market control is under the dock at 852×343, 844×340, 734×343 or
     844×390 with 48/44/34/44px insets, in either engine, and 秘匣, 西行印 and
     秘券 no longer flag vertical overflow at 852×343 and 844×340. The rules
     sit inside that media query, so portrait phones and desktop do not match
     them.
   - **Also found:** with every dock destination and module scanned, the
     collection's 我的戰卡 group, an item of a list the viewport controller
     flags as taller than its frame (it already runs under the pager), reaches
     3px under the dock at 852×343 and 6px at 844×340. At 844×390 with
     48/44/34/44px insets, that group reaches 17px under, the 三套牌組 draft
     cards 6px and the 圖鑑 cards 5px. Not fixed: the vertical-fit limit,
     recorded in NAVIGATION and printed as `NOTE` lines.
2. *(low, docs)* NAVIGATION said the hub tabs moved "up to 18px" left with no
   insets. Chromium, Pixel 7, collection, right edge now (and `0.75 ×` width
   before, which the reviewers measured at `7712a7b`): 568×320 384 (426),
   640×360 448 (480), 667×375 475 (500), 700×390 508 (525), 720×360 528 (540),
   740×360 545 (555), 780×360 567 (585), 844×390 615 (633). The 172px floor
   applies below a 688px shell, and the shift reaches 42px. At 568×320 the
   tabs (191–384) still clear the brand (to 100) and 旅程閣 (from 458).
   NAVIGATION now gives these figures.
3. *(low, docs; predates N1)* Landscape phones below 701px wide get the
   portrait layout in a short frame. Measured in both engines at `70d713c` and
   on the `7712a7b` copy, with identical results:
   - A centre tap on each of the arena's four module tabs lands on the 問道擂台
     heading at 667×375, 640×360 and 700×390, and on the rank line at
     667×331. At 568×320 and 701×390 every tab is reached.
   - With 整盒 open, a centre tap on each of the market's seven tabs lands on
     整盒's content at 667×375, 700×390, 667×331 and 568×320 (not at 640×360
     or 701×390).
   - Under the dock (Chromium, `clipBox`): `wx01-odds` 18px at 667×375 and
     wholly at 568×320; 整盒's buy buttons 12–45px from 700×390 to 568×320;
     `ranked` 15px at 667×331; `activity-open` wholly at 568×320.
   - Recorded in NAVIGATION (Limits), the M5.1 "Landscape dock and header"
     row, HANDOVER and ROADMAP (the 來日 line now reads "701px and wider").
     `test:shell` prints the 667×375 arena misses as a `NOTE` and asserts
     nothing there. No code change: vertical fit is outside N1.

**The new check fails with the fix reverted.** `expansion.css` was replaced
with its `28c6ae3` version, then restored byte for byte (`cmp`):

| Fix reverted | `SHELL_AUDIT=1` shell smoke (Chromium / WebKit) | Static guard |
| --- | --- | --- |
| Short-landscape market | 11 / 11 findings, all on the market: 秘匣, 西行印 and 秘券 at 852×343 and 844×340 with the overlaps in the table above, 秘券 at 734×343 (11px), and 秘匣, 整盒 (3px), 西行印 and 秘券 at 844×390 with 48/44/34/44px insets | Fails |

Findings 2 and 3 change no behaviour, so they have no regression test;
`test:shell` records the finding-3 state as a `NOTE`.

**Commands** (at `70d713c`; the docs commit changes no served file):

| Command | Result |
| --- | --- |
| `node --test tests/*.test.mjs` | exit 0, **539/539** (1 new static guard) |
| `npm run audit:content` | exit 0, 150 entries (120 `local-playable`, 30 `preview`), no findings |
| `npm run build` | exit 0, 83 public files, manifest `971dc75c…a20c`; `dist/` deleted afterwards |
| `git diff --check` | clean |
| `GAME_URL=http://127.0.0.1:4203 npm run test:shell` | exit 0 (82 s): **22/22** checks in Chromium, then 22/22 in WebKit (18 before: the dock check went from 3 sizes on the arena to 5 sizes on 28 states, and the header check gained 852×343 and 844×340) |
| `… npm run test:expansion` | exit 0 (218 s): 16/16 in each engine (899 and 892 layout checks) |
| `… npm run test:wx01` | exit 0 (205 s): 54 PASS lines |
| `… npm run test:viewport` | exit 0 (556 s): 23/23 in each engine |
| `… npm run test:browser` | exit 0 (293 s): all 14 Chromium suites |

The browser suites ran one after another from 02:35:40 to 02:58:14 UTC on
2026-10-12.

Not run: physical phones (every [M5.1](MOBILE-RELEASE.md#m51-phone-checklist)
item is still open); `test:battle-table`, `test:collection-display`,
`test:map-piece`, `test:commands` and `test:inheritance` (the change is
limited to the market in short landscape, which none of them opens there);
`test:liaozhai` and `test:honglou`; the Python unit tests; a desktop
screenshot comparison (the new rules are inside
`@media(max-height:500px) and (min-width:701px)`, which 1440×900 and 1280×720
do not match); preview, deploy dry runs, the SQL harness and CI.

### N1 review round 3 · 2026-10-12

Review round 3 sent six independently verified findings: two N1 regressions
and four documentation errors. The fixes are in source commits **`8c10456`**
(CSS) and **`0c3c6dd`** (`test:shell` and the static guards). The
documentation commit after them changes no served file. The records above stay
as written; these notes correct them. Not merged, pushed or deployed. No hosted
check, service call or third-party request.

Environment: macOS 26.6.2, Node 26.0.0, Python 3.14.6, Playwright 1.63.0,
WebKit from Playwright's cache (`webkit-2359`), installed Chrome
154.0.8037.98. `python3 tools/serve.py --port 4203` was started from this
worktree at the start of the round; no allowlist changed. Probes used the shell
smoke's fixture with Playwright emulating a Pixel 7 in Chromium and an iPhone 15
in WebKit, and set the `--safe-area-inset-*` properties the way `test:shell`
does. At the start the worktree was clean at `8dbbbe9` (`git status` empty).

**Findings:**
1. *(low, N1 regression)* Safari's toolbar-visible landscape on the 812pt-wide
   notch iPhones. The reviewers took 812×325 from Playwright's landscape
   descriptors (iPhone 11 Pro 724×325, 12 mini 712×325, 13 mini 712×327) plus
   the cover insets: 0/44/21/44px (X/XS/11 Pro) or 0/50/21/50px
   (12 mini/13 mini). That height is not a device measurement. The dock sat at
   y 254–304. Measured at `8dbbbe9`:

   | Control | Under the dock, 0/44 sides (Chromium / WebKit) | 0/50 sides (Chromium / WebKit) |
   | --- | --- | --- |
   | 山行 `activity-open` | 4 / 4px | 4 / 4px |
   | 圖鑑 faction filters (5) | 3 / 3px | 3 / 3px |
   | 秘券 `ticket-open` | 2 / 2px | 2 / 2px |
   | 秘匣 `pack-set:wx01` | 10px / clear | 10 / 10px |
   | 秘匣 `wx01-odds` | 17px / clear | 17 / 18px |

   At 812×327 with 50px sides each was 2px smaller (秘券 clear). (Playwright
   1.63's iPhone 13 landscape descriptor is 750×342, not the 750×340 round 2
   gives, so the 844×340 check is 2px stricter than that phone.) On the
   market the module's grid row (180px, set by the WX-01 offer) was taller
   than the module (148px): the centred picker ran to y 264 and the progress
   panel's odds link, stacked under the odds, to y 271.
   - **Fix** (`expansion.css`, inside `@media(max-height:500px) and
     (min-width:701px)`): 秘匣's picker is top-aligned, its progress panel
     starts at the top, and the odds link sits beside the odds (a wrapping flex
     row without the 28px left indent). 秘匣's heading margin, 秘券's card
     padding and paragraph margins, the 山行 card's vertical padding and button
     padding, and the codex filter module's gaps (10px to 6px) are trimmed.
     Wider and taller short-landscape screens get the same rules; `test:shell`
     still passes at its other five landscape sizes.
   - **After:** at 812×325 with either inset, in both engines, every control
     outside the flagged lists clears the dock by at least 3px: 秘匣's picker
     8px, 開啟秘匣 and the odds link 7px, 山行 and the filters 5px, 秘券 4px,
     and the pagers 3px as at every size. 秘匣's footnote (每匣 3 張…) is text
     and still runs under the dock there. Items of lists the viewport
     controller flags still reach under the dock, as recorded in NAVIGATION:
     the 我的戰卡 group 21px, the 三套牌組 draft cards 10px and the 圖鑑 cards
     9px.
2. *(low, N1 regression)* `@media(pointer:coarse){input,select,textarea{font-size:16px!important}}`
   clamped every field to 16px. 旅程閣's one-time code field
   (`.account-auth input[name=token]{font-size:20px}`, unchanged since
   `339e4f5`) computed 16px on a Pixel 7 and an iPhone 15, and 20px with the
   rule removed or on a fine pointer. NAVIGATION said every field had been
   10–14px.
   - **Fix** (`styles.css`): the coarse-pointer block also sets that field to
     `20px!important`. `test:shell` now computes 20px for it in both engines.
   - No stylesheet sizes any other input, select or textarea above 16px (the
     new static guard lists them), and `test:shell` found no field smaller
     than its size without the coarse-pointer rules.
3. *(low, docs)* The hub-tab shift with no insets is (viewport − shell) ÷ 4,
   with no ceiling. Chromium, desktop context (DPR 1), 藏卡 open, right edge of
   the tabs at this branch against `0.75 ×` the width at `7712a7b`: 844×390 615
   (633), 1280×500 942 (960), 1312×480 966 (984), 1440×500 1030 (1080),
   1600×450 1110 (1200), 1920×480 1270 (1440), 2560×480 1590 (1920). The
   `max-height:500px` rule has no width gate, and above a 1312px window the
   shell stops at 1240px, so the shift grows: 50, 90, 170 and 330px.
   NAVIGATION's "at most 18px", and "up to 42px" (HANDOVER) and "reaches
   42px" (round 2 above), were wrong. At 1920×480 the old tabs (1231–1440)
   covered 旅程閣 (1339–1432), and at 2560×480 too (1711–1920 against
   1659–1752); anchored to the shell they end at 1270 and 1590. NAVIGATION's
   "the desktop renders as before" holds only for windows taller than 500px.
4. *(low, docs)* `test:shell`'s dock check does not fail on an item of a list
   the viewport controller flags as overflowing; it prints a NOTE. The M5.1
   "Landscape dock and header" row and HANDOVER's round-2 "Guarded" bullet said
   no control sits under the dock, and the M5.1 "Short screens" row and
   HANDOVER's "Also recorded" left out the cases at 844×390 with 48/44/34/44px
   insets (17, 6 and 5px), which NAVIGATION and round 2 above did record.
5. *(low to medium, docs; predates N1)* Two findings on the below-701px
   landscape record (round 2's finding 3). It tapped through each scene's tabs
   in turn, which stops at the first module that covers the row. Re-measured
   at this round's working tree, both engines, no insets, at 667×375,
   640×360, 700×390, 667×331 and 568×320, opening every module of 遊歷, 對弈,
   市集, 藏卡 and 洞府 with a dispatched click. This round's 812×325 rules
   apply only from 701px wide and its other rule only to the code field, so
   these sizes render as at `8dbbbe9`; the reviewers found `7712a7b`
   identical in both engines, and that base was not re-run here.
   - Centre taps missed every tab with these modules open: 西行印 (all seven
     market tabs, every size; 0 of 45 sampled points exposed, 9 at 700×390),
     來日 (all four arena tabs, every size; 18–21 of 45 points still exposed
     at 667×331 and 568×320, at most 5 elsewhere), 問道 (all four except at
     568×320), 整盒 (all seven except at 640×360; 9–31 of 45 exposed) and
     遊歷's chapter module (all five world tabs except at 667×331). 切磋
     covered the 問道 tab at 640×360, 700×390, 667×331 and 568×320. So
     "At 568×320 the tabs are reachable" held only while 問道 was open, and the
     record missed 西行印, 來日, 切磋 and the chapter module.
   - After 西行印 or 來日 was opened, a trip to 洞府 and back left it selected
     at every size in both engines; a reload returned 秘匣 and 問道.
   - With 西行秘匣 selected (what 秘匣 opens with, `selectedPack='wx01'`),
     開啟秘匣 had no visible box at any size: `.scene-wx01-offer` is overflow
     hidden and about 20px tall. With 萬象秘匣 or 群英秘匣 selected their button
     showed (26–44px of it) and a centre tap reached it (Chromium).
   - Controls under the dock, beyond round 2's list: 秘券's `ticket-open`,
     西行印's `world`, 商旅's buy buttons, 寄售's items and pager, 山行 at
     667×375 and 640×360, `ranked` wholly hidden at 568×320, and 遊歷's
     `travel` and `map-inspect`. NAVIGATION (Limits) now lists each with its
     sizes, and the M5.1 row, HANDOVER and ROADMAP summarise it.
   - No code change: vertical fit below 701px is outside N1.

**Each new check fails with its fix reverted.** Each fix was reverted in the
worktree in turn, then restored byte for byte (`cmp`), with
`SHELL_AUDIT=1 GAME_URL=http://127.0.0.1:4203 [BROWSER=webkit] node
tools/shell-smoke.mjs` and `node --test tests/mobile-shell.test.mjs`:

| Fix reverted | Shell smoke (Chromium / WebKit) | Static guard |
| --- | --- | --- |
| 812×325 rules (`expansion.css` at `8dbbbe9`) | 8 / 7 findings, all at the two 812×325 sizes: 山行, the codex filters, 秘券 and 秘匣 (WebKit with 44px sides: no 秘匣 finding), with the overlaps in the table above | Fails |
| Code-field override (`styles.css`) | 1 / 1 finding: `account-token` 16px against 20px without the coarse-pointer rules | Fails |

Findings 3–5 change no behaviour, so they have no regression test;
`test:shell` now prints the below-701px module coverage at 667×375, 640×360
and 568×320 as `NOTE` lines.

**Commands** (at `0c3c6dd`; the docs commit changes no served file):

| Command | Result |
| --- | --- |
| `node --test tests/*.test.mjs` | exit 0, **541/541** (2 new static guards) |
| `npm run audit:content` | exit 0, 150 entries (120 `local-playable`, 30 `preview`), no findings |
| `npm run build` | exit 0, 83 public files, manifest `f4d3349c…d334`; `dist/` deleted afterwards |
| `git diff --check` | clean |
| `python3 -m unittest discover -s tests -p '*_test.py'` | 9 tests OK |
| `GAME_URL=http://127.0.0.1:4203 npm run test:shell` | exit 0 (99 s): **26/26** checks in Chromium, then 26/26 in WebKit (22 before: the dock and header checks gained the two 812×325 sizes) |
| `… npm run test:viewport` | exit 0 (554 s): 23/23 in each engine |
| `… npm run test:expansion` | exit 0 (213 s): 16/16 in each engine (899 and 892 layout checks) |
| `… npm run test:wx01` | exit 0 (204 s): 54 PASS lines |
| `… npm run test:collection-display` | exit 0 (36 s): 10/10 in each engine |
| `… npm run test:browser` | exit 0 (298 s): all 14 Chromium suites, `account-smoke` among them |

`test:viewport`, `test:expansion`, `test:wx01`, `test:collection-display` and
`test:browser` ran one after another from 03:57:38 to 04:19:23 UTC on
2026-10-12, against the served files of `8c10456` (the commits were made while
they ran; no served file changed after they started). `test:shell` ran at
`0c3c6dd` from 04:19:43 to 04:21:22 UTC.

Not run: physical phones (every [M5.1](MOBILE-RELEASE.md#m51-phone-checklist)
item is still open); `test:battle-table`, `test:map-piece`, `test:commands` and
`test:inheritance` (the CSS change is limited to the market, the 山行 card and
the codex filters in short landscape, and to the code field on coarse
pointers, none of which they measure); `test:liaozhai` and `test:honglou`; a
desktop screenshot comparison (the new rules sit inside
`@media(max-height:500px) and (min-width:701px)` and `@media(pointer:coarse)`,
which 1440×900 and 1280×720 with a mouse do not match); a base run at
`7712a7b` for the below-701px measurements (the reviewers' figures are cited);
preview, deploy dry runs, the SQL harness and CI.

## Q1 integration with `main` · 2026-10-11

Branch `q1/local-commands`, for PR #10. Merge commit **`b527dc3`** brings
`origin/main` `b40c4d2` (PRs #6–#9) into `2ad6da9`; the commits after it change
documentation only. No deployment, no hosted check and no network request.
Node 26.0.0 on macOS.

**Merge.** Git reported conflicts only in `docs/HANDOVER.md` and
`docs/VALIDATION.md`, where both sides had added 2026-10-11 sections. Both
sides' sections were kept whole: Q4 and LZ-01 first, then Q1. Checked
afterwards:

- Every other path in `b527dc3` equals the tree that `git merge-tree
  --write-tree 2ad6da9 b40c4d2` produces, and neither conflicted file contains
  a conflict marker.
- Against `b40c4d2`, both files only gain lines (77 and 368). Against
  `2ad6da9`, VALIDATION only gains lines (663), and HANDOVER loses only the
  seven lines that `main` had itself replaced since `8afbabc` (two in its
  opening paragraph and five in the LZ-01 preview notes).
- Against `2ad6da9`, no public file changes; the merge adds PR #8's preview
  files and PR #9's tooling.

**Checks at `b527dc3`:**

- `node --test tests/*.test.mjs`: exit 0, **530/530** (Q1's 510 plus the 20
  that PRs #8 and #9 added on `main`).
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
- `npm run audit:content`: exit 0, 150 entries (120 `local-playable`, 30
  `preview`), no findings.
- `npm run build`: exit 0, **83 public files** (`main`'s 80 plus Q1's
  `command-ledger.mjs`, `local-commands.mjs` and `profile-fence.mjs`),
  74,389,154 B, manifest `10f594fc…4014`.
- `git merge-base --is-ancestor 7a7d03e b527dc3`: exit 0, so the fence is in
  the tree that PR #10 brings to `main`.

**Documentation.** The commits after the merge add docs-index rows for
[LOCAL-COMMANDS](LOCAL-COMMANDS.md) and [RELEASE-NEXT](RELEASE-NEXT.md), bring
the status lines in ROADMAP, HANDOVER, EXPERIENCE-MODULES, LOCAL-COMMANDS,
BATTLE-LAYOUT-PLAN and NAVIGATION up to the merges (Q0 in PR #5, `bca9ab4`;
Q4 in PR #9, `b40c4d2`; Q1 by PR #10), and take Q1 into the v0.6.0 plan, whose
§13 lists the plan's own checks. The dated entries below for Q4, Q1 (with its
review rounds) and Q0 were written on their branches before those merges and
are left as written. On those documentation commits: `git diff --check` is
clean, and a local Markdown link and anchor check over `docs/*.md`,
`ROADMAP.md` and `README.md` (scratch script approximating GitHub's heading
slugs) finds every link target and anchor.

Not run at `b527dc3`: any browser suite (`npm run test:commands` last passed
at `38fa64f`, and `test:browser`, `test:inheritance` and `test:wx01` at
`1afaf6b`, as recorded below; the merge changes no public file), the literary
preview smokes for PR #8's files, deploy dry runs, the SQL harness and CI.

## Q4 content registry · 2026-10-11

Local branch `q4/content-registry`, started from `origin/main` `8afbabc`. Source
commit **`4265039`** adds `tools/content-registry.mjs`,
`tests/content-registry.test.mjs` and the `npm run audit:content` script. Review
fix commits **`7291880`** and **`cf63bec`** close the gaps two reviews found
(below). Five later commits also change source: merge commit **`d1f0f91`**
adapts the registry and its tests to PR #8's LZ-01 specials, **`6bc784a`**
fixes a third review's findings, **`092f1fd`** a fourth's, **`2d44071`** a
fifth's, and **`2a04859`** a sixth's. Merge commit `d606447` brings in `origin/main` `daf18ed` (documentation only), and
the remaining commits change documentation only; each source step below lists the checks run on it. The branch is not
merged into `main`, pushed or deployed, and there was no hosted check. The
registry's own commits change no game runtime, save schema, content, art or
allowlist file; the PR #8 merge brought in that branch's LZ-01 content, art and
preview-allowlist changes. Design and scope are in
[EXPERIENCE-MODULES](EXPERIENCE-MODULES.md#q4--content-registry-and-honest-capability-visibility);
statuses and capability states are defined in
[Q4 registry states](EXPERIENCE-MODULES.md#q4-registry-states).

- `node --test tests/*.test.mjs`: **473/473**, exit 0, Node 26.0.0, at
  `cf63bec`. The base has 456; `4265039` added 9, `7291880` added 4 and
  `cf63bec` adds 4.
- **Second review fixes in `cf63bec`** (all tooling metadata; no player, save
  or build effect):
  - The asset walker missed CSS `@import "x.css"` (only `@import url(...)` was
    followed), non-image `assets/` literals such as `new Audio('assets/sfx/…mp3')`,
    `.gif`, `srcset` and `<video>`/`<audio>` sources. In a scratch copy, adding
    either load left the audit, the build and all 469 tests passing. The walker
    now follows those and the other load forms listed in EXPERIENCE-MODULES; the
    current tree's references are byte-for-byte the same as before. A path built
    at runtime is still invisible to it.
  - Every campaign encounter listed `claimExpansionGrant`, though 39 of 48
    first clears bank no grant, and no encounter or the activity listed
    `openWX01Ticket`, though six volume finals and the weekly fire-mountain
    clears bank tickets. Reward rules are now per node and checked against what
    each clear actually banks.
  - Legacy acquisition omitted the 16 starter and welcome copies that
    `createProfile` mints and the v2 save migration in `hydrateProfile`. Both
    are listed and checked against a new journey and three v2 migrations.
  - Preview printings said "preview pages never write a profile", but the
    preview-allowlisted `playtest.html` writes coins and a gift marker. The
    reason now names the serving pages (`liaozhai.html`, `honglou.html`) and
    whether they load `profile-store.mjs`.
  - A test that called `t.skip()` in its body still counted as evidence. A body
    that calls its context's `skip()`/`todo()`, even conditionally, and a
    declaration inside a block comment or a string no longer count.
  - Mutation check in scratch copies (APFS clones, deleted afterwards): removing
    the volume-final ticket, the weekly ticket or the campaign-final AA from
    `progression.mjs`; a `t.skip()` evidence body, a plain `@import` or an
    unlisted `new Audio(...)`; and reverting each of the seven tool changes, each
    made `node --test tests/content-registry.test.mjs` exit 1 (13 of 13). The
    three source-drift mutants also made `node tools/content-registry.mjs`
    exit 1. Before this commit, the ticket removals failed only
    `tests/expansion-progression.test.mjs`.
- **Review fixes in `7291880`:**
  - The dead-reference check skipped `unlock.rule` and the references inside
    backup limits, so renaming `isNodeUnlocked`, `assertLegacyExpansionBoundary`
    or either cloud-save limit test left the audit at exit 0. It now resolves
    every reference-shaped string in an entry; limits hold `{ text, references }`,
    and prose that embeds a reference is its own finding. In a scratch copy,
    renaming `isNodeUnlocked`, `assertLegacyExpansionBoundary` and the activity
    limit test, and skipping one evidence test, made `node tools/content-registry.mjs`
    exit 1 with four `dead-reference` findings. The suite injects each of these,
    and the other limit test's rename, as a separate case.
  - A test disabled with `{ skip }` still counted as evidence. Skip/todo options
    and `//`-commented declarations no longer resolve; a test hidden behind
    `if (false)` still cannot be detected statically.
  - Acquisition omitted the westward story AA gift, the campaign-final AA choice
    and the fire-mountain first-clear BASE. They are listed now, and a test plays
    every story and expansion grant route on every WX-01 printing and requires an
    exact match with the listed routes.
  - `loadContentSources(root)` redirected file reads but not the content modules.
    It now takes no root and throws if given one.
  - Mutation check in scratch copies: removing any of the three new grant routes,
    reverting the reference collection, the skip handling, the embedded-reference
    check or the root guard, or deleting a fault case, each made
    `node --test tests/content-registry.test.mjs` fail (8 of 8 mutations).
- `node tools/content-registry.mjs`: exit 0, `findings: []`. It derives 150
  entries: encounters 6 original, 12 story and 48 campaign; one activity; 24
  legacy, 29 WX-01, 19 LZ-01 and 11 HL-01 printings. Statuses are 120
  local-playable, 24 preview and 6 planned.
- **Rules-level routes:** all 68 advertised encounter routes (66 owned, plus
  borrowed decks on `echo-1-7` and `echo-6-7`) start, complete and pay their
  first clear once. Each rejects a duplicate completion and unlocks the next
  node, which was locked before. Both fire-mountain routes complete twice with
  one first-clear grant. These checks call `progression.mjs` directly, not the
  browser UI.
- **Backup:** a v3 cloud snapshot round trip keeps all 66 clears, the activity
  record and grants, and one copy of each of the 53 ownable printings.
- **Fault injection:** each of the 27 finding codes fires on an injected fault,
  and a test fails if a code in the source has no case. 23 codes fire on a
  deliberately broken copy of the sources, for example a dropped public map, a
  leaked LZ-01 atlas, an unknown card or illegal authored deck, a dangling,
  circular or second root prerequisite, a printing with absent or missing art, a
  wrong activity drop, a bound planned special, checklist or brief drift, an
  unlisted import, a preview import and a renamed or skipped referenced test or
  rule. The other 4 guard the registry's own shape (an owned-copy `uid`, a
  server-authority claim, a missing reason, an embedded reference), which the
  current derivation does not produce, so their cases alter a built registry. Before
  `7291880` only 10 of the then 26 codes had an asserted case.
- `npm run build`: exit 0, 80 public files, the same allowlist as the base
  (re-run at `cf63bec`, unchanged).
- **Audit result:** nothing inconsistent in current content. All 60 authored
  opponent decks are legal, so `app.mjs:opponentDeck` never silently falls back to
  its random legacy deck. Every allowlisted file is used, nothing a served page
  loads through a statically visible reference is unlisted, and no preview file
  reaches the public graph.
- **Observations, not fixed:** the six original encounters have no authored
  opponent deck; `app.mjs:opponentDeck` shuffles the legacy roster with
  `Math.random`, so that choice is not injectable. `engine.mjs` declares no rules
  version. The registry reports both instead of inventing values. The audit
  requires a reason only for an `unavailable` capability; `not-applicable`
  reasons are checked by the test suite for today's entries, not by
  `npm run audit:content`.
- **Documentation finish (later on 2026-10-11).** These commits add
  [Q4 registry states](EXPERIENCE-MODULES.md#q4-registry-states), the ROADMAP
  status and a shorter handover note. Their game, test and tool files are
  identical to `cf63bec`'s. Checks on that tree:
  - `node --test tests/*.test.mjs`: **473/473**, exit 0, 0 skipped, Node 26.0.0.
  - `node tools/content-registry.mjs`: exit 0, `findings: []`. By capability:
    `preview` 77 available, 67 not-applicable, 6 unavailable; `local-playable`
    120 available, 30 unavailable; `local-owned` 53 available, 67
    not-applicable, 30 unavailable; `backup-compatible` 120 available, 30
    unavailable; `server-authoritative` 150 unavailable. No capability is
    `inconsistent`.
  - `npm run build`: exit 0, 80 public files.
  - `GAME_URL=http://127.0.0.1:4194 npm run test:liaozhai` and
    `npm run test:honglou` (loopback `tools/serve.py`, this worktree): each exit
    0, 14/14 checks in Chromium (system Google Chrome 154.0.8037.98) and 14/14
    in WebKit (Playwright 1.63.0, WebKit 26.6). Each smoke seeds
    `shanhai.profile.v5`, `shanhai.profile.v3`, `shanhai.battle.v5` and a
    session key, then checks they stay unread and unchanged, with no cookie,
    storage API, API or external call and no asset error. This is the ROADMAP
    exit "preview browsing leaves profile bytes unchanged" for those two pages.
    These pages are unchanged since `8afbabc`, so the check is a re-run, not a
    new feature check. `playtest.html` is a preview-allowlisted supply page that
    writes coins and a gift marker by design, and it serves no preview printing.
  - **Merge simulation with `art/lz01-specials-images` (`3f8851b`):** a
    `git clone --shared` in the scratch directory, then
    `git merge --no-commit --no-ff` into `f33c35b`. The only conflict was this
    file. `node tools/content-registry.mjs` exited 1 with a `SyntaxError`
    (`liaozhai-cards.mjs` no longer exports `LZ01_AA`), and
    `tests/content-registry.test.mjs` failed to load for the same reason. With
    the import pointed at `LZ01_SPECIALS`, the audit reported `checklist-mismatch`
    for `lz01-006-ink1`, because ART-LZ01's "Pending specials briefs" heading is
    now "Specials briefs · 2026-10-10". With the parser also accepting that
    heading, the audit exited 0 with 120 local-playable, 29 preview and 1
    planned. With the test file's import adapted the same way, 3 of its 17
    tests still failed, all on today's pinned LZ-01 state. Nothing from the
    simulation was committed, and the clone was deleted.
    The whole suite was not run on the merged tree.
- **Merge of `art/lz01-specials-images` (PR #8 at `35ab891`) · 2026-10-11.**
  Merge commit **`d1f0f91`** (`git merge --no-ff`). Conflicts were this file
  and the HANDOVER intro; both sides were kept. The registry now imports
  `LZ01_SPECIALS` and `LZ01_PLANNED_SPECIALS`, parses the renamed
  "Specials briefs · 2026-10-10" section (`parseSpecialsBriefs`), audits
  `LZ01_PLANNED_SPECIALS` against the checklist's planned rows, and names a
  missing briefs section when a planned special lacks a brief. No new finding
  code was added (still 27). The tests derive the LZ-01 preview/planned split
  from `liaozhai-cards.mjs` (only the 19-printing set size stays pinned), and a
  planned 畫皮之鬼 INK rebuilt from its bound printing carries the planned-path
  fault cases. Checks on `d1f0f91`, Node 26.0.0:
  - `node --test tests/*.test.mjs`: **474/474**, exit 0, 0 skipped (473 before
    the merge, plus one registry test for the rebuilt planned state).
  - `npm run audit:content`: exit 0, `findings: []`. 150 entries: 120
    local-playable and **30 preview** (19 LZ-01: 12 BASE, 4 AA, 2 INK, 1 TR;
    11 HL-01), **none planned**. By capability: `preview` 83 available, 67
    not-applicable; `local-playable` 120 available, 30 unavailable;
    `local-owned` 53 available, 67 not-applicable, 30 unavailable;
    `backup-compatible` 120 available, 30 unavailable; `server-authoritative`
    150 unavailable. No capability is `inconsistent`.
  - Mutation check (working file restored byte-for-byte afterwards): matching
    the old "Pending specials briefs" heading, dropping either direction of the
    `LZ01_PLANNED_SPECIALS` check, or dropping the missing-section message each
    made `node --test tests/content-registry.test.mjs` exit 1 (4 of 4).
  - `GAME_URL=http://127.0.0.1:4194 npm run test:liaozhai`: exit 0, 14/14
    checks in Chromium (system Google Chrome 154.0.8037.98) and 14/14 in WebKit
    (Playwright 1.63.0), including the seven special-printing links and seeded
    saves left unread and unchanged. The loopback `tools/serve.py` for this
    worktree was restarted first, because it reads the allowlist only at
    startup.
  - `npm run build`: exit 0, 80 public files (the preview art stays out of the
    public build).
- **Not run:** `npm run test:browser`, `npm run test:honglou` after the merge
  and the WebKit suites other than the LZ-01 preview smokes. The merge brings
  the LZ-01 preview's runtime changes, which only `test:liaozhai` exercised
  here; no game runtime file changed. Also not run: CI, any hosted or deployed
  check, and any physical-device or human review.
- **Third review fixes in `6bc784a` · 2026-10-11** (tooling metadata only; no
  player, save or build effect). Each gap was first reproduced with
  `cc285b5`'s tool in an APFS-clone scratch copy: every fault below left
  `auditContent` with no findings.
  - A cited test nested in `describe.skip(...)` still resolved as running
    evidence: wrapping the `progression.test.mjs` test that six entries cite
    left the audit at exit 0 while `node --test` reported 48 tests and 0
    skipped. A test inside a skipped outer test did the same. A cited test must
    now be a top-level `test(...)` (bracket depth 0 in the masked source).
  - `test('…', function () { this.skip(); })` resolved, because only a named
    first parameter was treated as the context. `this` in a `function`
    callback now counts as the context.
  - A code reference matched raw source, so renaming `isNodeUnlocked` while
    leaving `// … export function isNodeUnlocked(…)` in a comment (or the text
    in a string) hid 66 dead references. Code references now match masked
    source; all 27 still resolve.
  - All four westward story encounters listed `claimWX01StoryPrint`, but they
    unlock in a chain and the gift opens only when all four are cleared, so
    the first clears of `west-flower-mountain`, `west-yellow-wind` and
    `west-flaming-mountain` throw 通過西行首卷四處地點後可領取異畫。 Only
    `west-spirit-mountain` lists it now (the same last-clear derivation as the
    campaign-final grant). The reward-rules test now plays the story gift as
    well as grants and tickets, and the story-gift test checks that the
    acquisition route names all four gate nodes.
  - A bound special's brief file was never audited: pointing the 嬰寧 AA brief
    back at the removed `yingning-aa.png` left the audit at exit 0. The audit
    now reports `checklist-mismatch` when a bound special's brief names a file
    other than its binding (still 27 finding codes).
  - Regression cases: unit cases in the reference test, and four new
    source-fault cases (`describe.skip` wrapper, `this.skip()`, a definition
    left in a comment, a stale brief file) in
    `tests/content-registry.test.mjs`. The test count is unchanged (474);
    the story-gift test is renamed. The two original repros (the
    `describe.skip` wrapper and the stale 嬰寧 AA brief) now make
    `node tools/content-registry.mjs` exit 1 in a scratch copy.
  - Mutation check in an APFS-clone scratch copy (deleted afterwards):
    reverting each of the five fixes made
    `node --test tests/content-registry.test.mjs` exit 1 (5 of 5).
- **Merge of `origin/main` `daf18ed` · 2026-10-11.** Merge commit `d606447`
  (`git merge --no-ff`, no conflicts; the local `origin/main` ref, not
  re-fetched). It brings PRs #6 and #7 (the docs index `docs/README.md`,
  `CONTRIBUTING.md`, `docs/RELEASE-NEXT.md` and guide edits) and main's PR #8
  merge of the same `35ab891`; no source, test, hosting or allowlist file
  changed. The index's Experience modules, Roadmap, Handover and Validation rows
  now carry Q4 qualifiers. Checks on `d606447`, Node 26.0.0:
  - `node --test tests/*.test.mjs`: **474/474**, exit 0, 0 skipped.
  - `npm run audit:content`: exit 0, `findings: []`; 120 local-playable and 30
    preview, by capability unchanged from `d1f0f91`.
  - `npm run build`: exit 0, 80 public files.
  - `GAME_URL=http://127.0.0.1:4194 npm run test:liaozhai` and
    `npm run test:honglou`: each exit 0, 14/14 checks in Chromium (system
    Google Chrome 154.0.8037.98) and 14/14 in WebKit (Playwright 1.63.0), no
    errors or forbidden requests. The loopback `tools/serve.py` for this
    worktree was not restarted: it started after both allowlists last changed.
  - Not run: `npm run test:browser`, the other WebKit suites, CI, any hosted
    check and human review. `docs/RELEASE-NEXT.md` (from PR #7) has no row in
    `docs/README.md` on `main` either; that index gap is left to its owner.
- **Fourth review fixes in `092f1fd` · 2026-10-11** (tooling and documentation
  only; no player, save, content, art, allowlist or build effect). Each gap was first
  reproduced on `65c4593` by the reviewers; after the fix, each original repro
  was re-run in an APFS-clone scratch copy (deleted afterwards).
  - Evidence reading failed open. Only an object-literal options argument was
    read, so options held in a variable, a conditional or a spread were never
    inspected, and option keys were matched in masked code, so a quoted
    `{ 'skip': … }` or computed `['skip']` key was invisible; the body check
    needed `ctx.skip(` and missed `t.skip?.()` and `t['skip']()`. Node 26
    reports each of these skipped. Repro: `const pending = { skip: 'awaiting
    balance review' };` passed to the `wx01-progression.test.mjs` test that 13
    WX-01 special printings cite left the audit at exit 0 while `node --test`
    reported 21 tests, 1 skipped. Now options must be an object literal whose own
    keys are read from the source (a `skip`/`todo` key passes only with the
    literal value `false`; a spread, computed or unparseable key fails), the
    callback must be written inline (a missing or named callback fails), and any
    access to the context's `skip`/`todo`, or any computed member of the
    context other than a plain string naming something else, fails. The same
    repro now exits 1 with `dead-reference` (cited by 13 entries).
  - Checklist columns: a bound special's character and treatment were never
    compared with its binding, and a planned entry took its treatment from the
    docs label. Relabelling `lz01-009-aa1` as 王六郎 / AA and `lz01-006-ink1` as
    陸判 / TR left the audit clean; it now reports two `checklist-mismatch`
    findings. Character, treatment and working title are compared with
    `LZ01_SPECIALS` or `LZ01_PLANNED_SPECIALS`, and a planned entry's treatment
    comes from the module. The planned character check now compares the name
    without its parenthesised source note instead of a prefix.
  - Removing `src` from the bound 畫皮之鬼 INK made the audit throw `TypeError`
    in `fileKind` and the registry test file fail as one load error. A preview
    printing without `src`, a world without `map` and an activity without `map`
    are now `capability-inconsistent` findings; that repro exits 1 with four
    findings, and the registry tests report individually (15 of 19 pass, as the
    tree is then inconsistent).
  - The CLI compared `resolve(argv[1])` with the loader's symlink-resolved
    `import.meta.url`, so a run through a symlinked path printed nothing and
    exited 0. Both sides now go through `realpathSync`; a run through a symlink
    to the worktree (and through `/tmp`) printed the same 861 bytes as the
    physical path. `tools/build.mjs` and `tools/deploy.mjs` keep the old idiom;
    there, doing nothing is visible rather than a false pass.
  - Docs: the Q4 lines that said "all six" LZ-01 specials now say seven (小倩 AA
    was bound on 2026-09-23, before PR #8 bound six more), and the docs index's
    LZ-01 rows no longer say the special art is not yet generated.
  - Regression cases: 21 unit cases in the reference test; eleven source-fault
    cases (options in a variable, a quoted `skip` key, `t.skip?.()`; a special,
    an HL-01 AA, a world and the activity without an art or map path; bound
    character, treatment and title drift, and planned treatment drift); a
    planned-treatment assertion; and one new test that runs the CLI through a
    symlinked checkout. Still 27 finding codes.
  - Mutation check in the clone: reverting each of ten parts of the fix (the
    unreadable-options rule, reading option keys from source, the any-access
    context rule, the computed-member rule, bound and planned column checks,
    the planned treatment source, the preview `src` and world `map` guards and
    the realpath guard) made `node --test tests/content-registry.test.mjs`
    exit 1 (10 of 10).
  - Checks on `092f1fd`, Node 26.0.0: `node --test tests/*.test.mjs` **475/475**,
    exit 0, 0 skipped (474 plus the symlink CLI test). `npm run audit:content`
    exit 0, `findings: []`, 120 local-playable and 30 preview, by capability
    unchanged from `d1f0f91`. `npm run build` exit 0, 80 public files.
    `GAME_URL=http://127.0.0.1:4194 npm run test:liaozhai` and
    `npm run test:honglou`: each exit 0, 14/14 checks in Chromium (system
    Google Chrome 154.0.8037.98) and 14/14 in WebKit (Playwright 1.63.0), no
    errors or forbidden requests; the loopback server was not restarted (no
    allowlist changed).
  - Not run: `npm run test:browser`, the other WebKit suites, CI, any hosted
    check and human review.
- **Fifth review fixes in `2d44071` · 2026-10-11** (tooling and documentation only; no
  player, save, content, art, allowlist or build effect). The reviewers
  reproduced each gap on `2edc2d9`; after the fix, each original repro was
  re-run in process or through the CLI in an APFS-clone scratch copy (deleted
  afterwards).
  - `{ expectFailure }` options: Node 26.0.0 accepts `expectFailure` and
    reports a throwing body under it as a pass (`ok 27 - … # EXPECTED
    FAILURE`; pass 49, fail 0, skipped 0, todo 0), but the options reader
    rejected only `skip` and `todo` keys. Marking the `progression.test.mjs`
    test that six entries cite `{ expectFailure: … }`, with `assert.fail` as
    its first line, left `node tools/content-registry.mjs` at exit 0. Option
    keys are now an allowlist taken from Node 26's runner: `timeout`,
    `concurrency`, `only`, `plan` and `signal` pass; `skip`, `todo` and
    `expectFailure` pass only with the literal value `false`; any other key
    fails closed. The repro now exits 1 with `dead-reference` (cited by 6
    entries). CI runs Node 22 (`.github/workflows/ci.yml`); the review found no
    `expectFailure` in Node 22's test-runner docs, so the gap concerns local
    Node 26 runs. No Node 22 run was made here.
  - Subtests: a cited test whose checks sat in `t.test('…', { skip: … }, fn)`
    still resolved, while Node reported the outer test ok and the subtest
    skipped. A subtest is now read by the same rules as a top-level test,
    recursively; `t.test` stored, bound, called through `.call` or a computed
    key, or given a title that may be options or a callback, fails. No current
    test uses subtests.
  - Context forms: `(t).skip()`, `(this).skip()` and
    `const { skip } = t; skip.call(t)` resolved, although Node reports each
    test skipped. Grouping parentheses around the context are now read through,
    and a body that destructures its context fails, as a destructured first
    parameter already did.
  - Duplicate rows: the audit indexed checklist and brief rows by printId, so
    only the last row for a printing was compared. A stale `lz01-004-aa1` row
    naming 陸判 / INK and the removed `yingning-aa.png`, placed above the live
    row, left the audit at exit 0 (placed below it, four findings); a stale
    brief row above the live one did the same. A printId in more than one
    checklist or brief row is now a `checklist-mismatch` finding wherever the
    row sits; both repros exit 1.
  - `contentDigest`: a preview special hashed its base card's record, so
    retitling 小倩 TR in the module, checklist and brief kept its digest, and
    editing the base card changed every special's. Each preview entry now
    hashes its own authored record (the card for a BASE preview, the special's
    record otherwise). All 30 LZ-01/HL-01 preview digests change value once;
    nothing compares digests across runs.
  - Numbering: 小倩 TR renamed `lz01-004-tr1` (嬰寧's number) in the module,
    checklist and brief audited clean, though `tests/liaozhai-content.test.mjs`
    failed. The audit now checks a bound special's number against its
    `cardId`; `planned-card-mismatch` is renamed `card-number-mismatch` and
    covers bound and planned specials (still 27 finding codes). The repro now
    exits 1 with that finding.
  - Docs: HANDOVER's Q4 "Checked" bullet said VALIDATION holds "all three
    review rounds"; it now says every review round.
  - Regression cases: 31 unit assertions in the reference test; seven
    source-fault cases (`{ expectFailure }`, a skipped subtest, `(t).skip()`,
    a destructured `skip`, a stale checklist row, a stale brief row and a
    bound special numbered for another character); and one new digest test.
  - Mutation check in the clone: reverting each of nine parts of the fix (the
    option allowlist, `expectFailure` as a skipping key, subtest reading, the
    computed `test` member, grouping parentheses, the destructuring rule,
    duplicate rows, the own-record digest and the bound number check) made
    `node --test tests/content-registry.test.mjs` exit 1 (9 of 9).
  - Checks on `2d44071`, Node 26.0.0: `node --test tests/*.test.mjs` **476/476**,
    exit 0, 0 skipped (475 plus the digest test). `npm run audit:content` exit
    0, `findings: []`, 120 local-playable and 30 preview; apart from
    `contentDigest`, every entry and the summary match `2edc2d9`'s output.
    `npm run build` exit 0, 80 public files.
    `GAME_URL=http://127.0.0.1:4194 npm run test:liaozhai` and
    `npm run test:honglou`: each exit 0, 14/14 checks in Chromium (system
    Google Chrome 154.0.8037.98) and 14/14 in WebKit (Playwright 1.63.0), no
    errors or forbidden requests; the loopback server was not restarted (no
    allowlist changed).
  - Not run: `npm run test:browser`, the other WebKit suites, CI, any hosted
    check and human review. Still unseen by the reader: a file-level hook that
    skips (`beforeEach(t => t.skip())`), which Node 26 counts as a skipped
    test; the docs now list it beside the other blind spots.
- **Sixth review fixes in `2a04859` · 2026-10-11** (tooling and documentation only; no
  player, save, content, art, allowlist or build effect). The reviewers
  reproduced each gap on `ce1b30f` with Node 26.0.0 in APFS clones (deleted
  afterwards); two of the three findings named the same gap. After the fix,
  each repro was re-run in process and through the CLI in an APFS-clone
  scratch copy (deleted afterwards).
  - Subtests declared through the runner: the fifth-review fix read only
    subtests made through the context (`t.test`), and did not read a callback
    without a parameter at all. Node 26 attaches the runner's own `test()`,
    `test.skip()`, `it()` or `describe()`, called while a test runs, to that
    test as a subtest. Rewriting the `progression.test.mjs` test that six
    entries cite as `async () => { await test('checks', { skip: 'awaiting
    review' }, () => { assert.fail(…); … }); }` gave `node --test` tests 50,
    pass 49, fail 0, skipped 1 with the outer test ok, and
    `node tools/content-registry.mjs` exit 0 with `findings: []`; the same
    rewrite with `t.test` already gave `dead-reference`. Calls to `test`, `it`, `describe` and
    `suite` (and their `.only`) in a cited test's body or any subtest's body are
    now read as subtests by the same rules, recursively, with or without a
    context parameter; their `.skip`, `.todo` and `.expectFailure`, any other
    member, and any other use of the four names (stored, passed on, a local of
    the same name) fail. The repro now exits 1 with `dead-reference` (cited by
    6 entries). Still unseen, and now listed with the other blind spots: the
    runner's functions imported under other names (`import { test as check }`,
    a default or namespace import, the bare `skip` export).
  - Grouped context after a statement head: grouping parentheses around the
    context were kept whenever a `)` came before them, as for a call, so
    `if (slow) (t).skip()`, the same after `while (…)` or `for (…)`,
    `(this).skip()`, `(t)['skip']()` and `(t).test('c', { skip: true }, …)` in
    that position still resolved. With the cited test's header rewritten to
    `t => { if (true) (t).skip('disabled'); return;`, `node --test` reported
    the test skipped (pass 48, skipped 1) and the audit exited 0 with
    `findings: []`. A `)` that closes an `if`, `while`, `for`, `for await` or
    `with` head, or one this reader cannot match, now leaves the `(t)` after it
    a grouping; `g(a)(t)` and `if (slow) f(t)` keep their call parentheses. The
    repro now exits 1 with `dead-reference`.
  - Regression cases: 19 unit assertions in the reference test and two
    source-fault cases (the cited test's checks moved into a skipped
    `test('checks', …)` subtest of a callback without a parameter, and
    `if (true) (t).skip()`).
  - Mutation check: reverting the runner-subtest scan, the statement-head
    rule, or all of `tools/content-registry.mjs` to `ce1b30f` made
    `node --test tests/content-registry.test.mjs` exit 1 (3 of 3).
  - Checks on `2a04859`, Node 26.0.0: `node --test tests/*.test.mjs` **476/476**,
    exit 0, 0 skipped (the new cases sit inside existing tests).
    `npm run audit:content` exit 0, `findings: []`, 120 local-playable and 30
    preview; the built registry is byte-identical to `ce1b30f`'s.
    `npm run build` exit 0, 80 public files.
  - Not run: the LZ-01/HL-01 preview smokes (no page, allowlist or served file
    changed), `npm run test:browser`, the other WebKit suites, CI (Node 22),
    any hosted check and human review.

## LZ-01 special printings · 2026-10-11

Local branch `art/lz01-specials-images`, started from `origin/main` `8afbabc`.
It is not merged, pushed or deployed, and this entry includes no hosted check.
The checks below ran on source commit **`3c07dfe`** with a clean tree; the
commit that adds this entry changes documentation only. A loopback
`python3 tools/serve.py --port 4196` served the worktree (`Cache-Control:
no-store`). It was restarted after the allowlist change, because `serve.py`
reads `hosting/preview-assets.json` only at startup. All of this is synthetic
headless evidence.

Five selected images (嬰寧, 陳氏 and 王六郎 AA, 畫皮之鬼 INK, 聶小倩 TR) were bound
in the standalone preview; 陸判 INK stays planned. The preview now has 本畫, 異畫,
墨卷 and 天工 printings keyed by card and treatment. No engine, catalogue, save,
service or public-file change. Provenance and the open art caveats are in
[ART-LZ01](ART-LZ01.md#provenance--special-printings--2026-10-11).

- Each repository copy equals its archive original (`cmp`, and SHA-256 equal
  to the generation record). The committed blobs hash to the same values.
- `node --test tests/*.test.mjs`: **456/456**, exit 0, on Node 26.0.0. The count
  is unchanged because the LZ preview test was rewritten rather than added. It
  now checks the six bound and one planned print IDs, card numbers, the copied
  treatment labels against `PRINT_TREATMENTS`, 1024×1536 headers, preview-list
  membership, absence from the public list and each file's SHA-256 against
  ART-LZ01.
- Python: **9 tests OK**.
- `npm run build`: **80 public files**, manifest `98028a3a…`. No `dist` path or
  file content mentions `assets/lz01` or `liaozhai`, and no public build input
  changed since `8afbabc`.
- `GAME_URL=http://127.0.0.1:4196 npm run test:liaozhai`: **14 groups per engine**
  in Chromium and WebKit (Playwright 1.63.0), 20 screenshots each, with no
  runtime, console or asset errors and no forbidden requests. New checks: hero
  BASE/AA/TR with identical stats, six catalogue links in order, every bound
  printing in the dialog showing its own file, print ID, label and frame
  (dark 墨卷 text, double 天工 border) with unchanged stats, and the rendered
  count 「12 款本畫＋6 款特別畫作先行（異畫 4、墨卷 1、天工 1）；陸判墨卷仍在規劃中。」.
  The first WebKit run failed one new focus check because the smoke had opened
  a catalogue link by mouse click, and WebKit does not focus a clicked button.
  The check now uses the keyboard, like the existing opener checks, and both
  engines pass.
- Visual review: the smoke screenshots, plus viewport captures of each new
  printing in the dialog at 1440×900 and 390×844 in both engines, were
  inspected. Two adjustments followed: a stronger paper shade behind 墨卷 text,
  and special-printing links placed above 「細讀此卡」 so those links align.

Evidence (ignored): `test-results/lz01-specials-{unit,python,build,browser}.log`
and `liaozhai-{chromium,webkit}-smoke.json` with their screenshots. Physical
phones, native Safari, the owner's art review and any hosted delivery remain
open.

**2026-10-11 review fixes · addendum.** A read-only review of `3f8851b` produced
five verified findings. The commit that adds this addendum fixes them, and the
checks below ran on that commit's tree.

- Provenance: every LZ-01 PNG embeds a signed C2PA manifest (`caBX` chunk)
  naming `ChatGPT`, version `gpt-image`, and recording
  `c2pa.watermarked.unbound`. ART-LZ01 and ART now record this; the exact model
  identifier stays "not exposed" because `gpt-image` is a family label. See
  [ART-LZ01](ART-LZ01.md#embedded-content-credentials-c2pa).
- The two second-round 陸判 INK candidates (prompt `9976af34…`) are now recorded
  with their hashes, archive paths and the reasons neither is selectable.
- 嬰寧 AA: the card's title and name cover 王子服, so `lz01-004-aa1` was
  unbound in the data, the preview allowlist, the static count and both tests,
  and planned again with a card-fit brief. The PNG is unchanged and served by
  neither list. The shared rules gain a card-fit rule, and both planned
  prompts follow it.
- 天工 ornament: the `vector-effect` declaration on the outer `<svg>` had no
  effect and was removed. Hero TR captures with and without it are
  byte-identical in Chromium and WebKit at 1440 and 390.
- Close-button focus ring: at 600 px and below the dialog content now starts at
  66px instead of 57px, so the 3px ring at offset 5px ends 4px above the card.
  A keyboard-open probe at ten widths from 320 to 1440 in both engines found
  the ring over the card in 18 of 60 openings before the fix (all at 390, 360
  and 320) and in none after, and over no dialog text either way. The smoke
  now asserts this; with the old padding restored it failed at 390 in Chromium.

Checks, on Node 26.0.0 and Playwright 1.63.0, with the loopback
`serve.py --port 4196` restarted after the allowlist change
(`assets/lz01/yingning-aa.png` now returns 404 there):

- `node --test tests/*.test.mjs`: **456/456**, exit 0. The LZ content test now
  also requires every PNG under `assets/lz01/` to match its recorded hash, and
  every unbound file to be absent from both allowlists.
- Python: **9 tests OK**.
- `npm run build`: **80 public files**, manifest `98028a3a…`, unchanged; no
  `dist` path or file content mentions `lz01` or `liaozhai`.
- `GAME_URL=http://127.0.0.1:4196 npm run test:liaozhai`: **14 groups per
  engine** in Chromium and WebKit, 18 screenshots each (two fewer, because 嬰寧
  AA is no longer bound), with no errors and no forbidden requests. The
  rendered count is 「12 款本畫＋5 款特別畫作先行（異畫 3、墨卷 1、天工 1）；嬰寧異畫、陸判墨卷仍在規劃中。」.

Evidence (ignored): `test-results/lz01-fixes-{unit,python,build,browser}.log`.
The C2PA, focus-ring and ornament probes were scratch scripts outside the
repository. Physical phones, native Safari, the owner's art review and new
generations for the two planned slots remain open.

**2026-10-11 round three · addendum.** Started from `b42ee4a` (the
strike-only 陸判 INK prompt). Three candidates were generated for each planned
slot from the round-three prompts, and two read-only reviews judged them, one
for fidelity and safety and one for craft and card fit. 陸判 INK
(`lz01-006-ink1`) round-three candidate 3 was bound as
`assets/lz01/lupan-ink.png`. None of the three 嬰寧 AA candidates was selected,
so `lz01-004-aa1` stays planned and `yingning-aa.png` stays unbound. Hashes,
archive paths and reasons for all six candidates are in the
[嬰寧 AA](ART-LZ01.md#lz01-004-aa1--嬰寧-aa--花間藏笑) and
[陸判 INK](ART-LZ01.md#lz01-006-ink1--陸判-ink--夜酌朱批) briefs, and the bound
file has its own
[provenance block](ART-LZ01.md#lz01-006-ink1--陸判-ink--夜酌朱批-1). No engine,
catalogue, save, service or public-file change. The checks below ran on this
commit's tree before it was committed.

- The repository copy equals its archive original (`cmp`; SHA-256
  `56cff3e4…` on both, 1024×1536, 3,266,124 bytes). For all six round-three
  candidates, an independent read of each rollout found one
  `image_gen__imagegen` call whose prompt equals the brief byte for byte,
  `transparent_background: false` as its only other argument, an identical
  `revisedPrompt`, no model field, and a base64 result that decodes to the
  archive file. A read-only parse of the bound PNG found the chunks `IHDR`,
  `caBX`, `IDAT` and `IEND` with valid CRCs. Its C2PA manifest names
  `ChatGPT` / `gpt-image` (`c2pa.created` 2026-10-11T10:24:15Z) and records
  `c2pa.watermarked.unbound`, and its data hash equals the file's SHA-256
  without `caBX`.
- Data: `lz01-006-ink1` moved from `LZ01_PLANNED_SPECIALS` to `LZ01_SPECIALS`
  (between 小倩 TR and 畫皮 INK, in card order) with `src` and `墨卷 INK`; only
  `assets/lz01/lupan-ink.png` was added to `hosting/preview-assets.json`. The
  static count and meta description in `liaozhai.html` now read 「12 款本畫＋6
  款特別畫作先行（異畫 3、墨卷 2、天工 1）；嬰寧異畫仍在規劃中。」 and 「六款」.
- `node --test tests/*.test.mjs`: **456/456**, exit 0, on Node 26.0.0. The LZ
  content test now expects six bound and one planned print IDs and nine image
  paths, and checks the new file's header, preview-list membership, absence
  from the public list and SHA-256 against ART-LZ01.
- Python (3.14.6): **9 tests OK**.
- `npm run build`: **80 public files**, manifest `98028a3a…`, unchanged; no
  `dist` path or file content mentions `lz01`, `liaozhai` or `lupan`.
- The loopback `serve.py --port 4196` was stopped and restarted from this
  worktree, because it reads the allowlist only at startup. Afterwards
  `assets/lz01/lupan-ink.png` returns 200 with the committed bytes and
  `assets/lz01/yingning-aa.png` still returns 404.
- `GAME_URL=http://127.0.0.1:4196 npm run test:liaozhai`: **14 groups per
  engine** in Chromium and WebKit (Playwright 1.63.0), exit 0, 20 screenshots
  each (two more than before, the 陸判 INK dialog at 1440×900 and 390×844), with
  no errors and no forbidden requests. The smoke now lists six catalogue links
  in card order, checks the new printing's own file, print ID, 墨卷 label and
  dark text with unchanged stats, and now also opens 陸判 at the three phone
  viewports (390×844, 360×740 and 844×390).
- Visual review: the binding session read the new dialog captures in both
  engines at both widths. Both faces and the brush hand sit clear of 夜酌朱批 and
  陸判; the vermilion strike shows as faint pink under the paper shade, just
  above the title. The ★ and faction chips partly cover the two small
  background vignettes.

Evidence (ignored): `test-results/lz01-r3-{unit,python,build,browser}.log`
and `liaozhai-{chromium,webkit}-smoke.json` with their screenshots. The
rollout and C2PA checks were scratch scripts outside the repository.
Physical phones, native Safari, the owner's art review and a new 嬰寧 AA prompt
revision and generation remain open.

**2026-10-11 round four · addendum.** Started from `864efe2` (the round-four
嬰寧 AA prompt, SHA-256 `d0aafae839ce…`). Three candidates were generated from
it, and two read-only reviews judged them, one for fidelity and safety and one
for craft and card fit; the craft review rendered each on the card in the hero
and the dialog at 1440 and 390 in Chromium and WebKit. Both picked candidate 2,
which was bound as `assets/lz01/yingning-aa2.png`. The unbound first file,
`assets/lz01/yingning-aa.png`, was removed from the tree with `git rm`; its
bytes stay in Git history (`3c07dfe`) and at its archive path, and its
provenance block is kept and marked superseded. Hashes, archive paths and
reasons for all three candidates are in the
[嬰寧 AA brief](ART-LZ01.md#lz01-004-aa1--嬰寧-aa--花間藏笑), and the bound file
has its own
[provenance block](ART-LZ01.md#lz01-004-aa1--嬰寧-aa--花間藏笑--round-four). No
engine, catalogue, save, service or public-file change. The checks below ran on
this commit's tree before it was committed.

- The repository copy equals its archive original (`cmp`; SHA-256
  `a87541f9…` on both, 1024×1536, 3,799,105 bytes). For all three round-four
  candidates, an independent read of each rollout found one
  `image_gen__imagegen` call whose prompt equals the brief byte for byte,
  `transparent_background: false` as its only other argument, an identical
  `revisedPrompt`, no model field, a `savedPath` equal to the archive file and
  a base64 result that decodes to it; the agent's user message equals the
  recorded sent text (SHA-256 `712045b6…`) and is text only. A read-only parse
  of the bound PNG found the chunks `IHDR`, `caBX`, `IDAT` and `IEND` with
  valid CRCs. Its C2PA manifest names `ChatGPT` / `gpt-image` (`c2pa.created`
  2026-10-11T11:26:54Z) and records `c2pa.watermarked.unbound`, and its data
  hash equals the file's SHA-256 without `caBX`. The five other 2026-10-11
  files still `cmp` equal to their archive originals, and the removed file's
  archive original still hashes to `ecf9df41…`.
- Data: `lz01-004-aa1` moved from `LZ01_PLANNED_SPECIALS` to `LZ01_SPECIALS`
  (between 小倩 TR and 陸判 INK, in card order) with `src` and `異畫 AA`;
  `LZ01_PLANNED_SPECIALS` is now empty. Only `assets/lz01/yingning-aa2.png` was
  added to `hosting/preview-assets.json`. The static count and meta description
  in `liaozhai.html` now read 「12 款本畫＋7 款特別畫作先行（異畫 4、墨卷 2、天工
  1）。」 and 「七款」, matching what `renderPrintProgress()` renders with no
  planned printing.
- `node --test tests/*.test.mjs`: **456/456**, exit 0, on Node 26.0.0. The LZ
  content test now expects seven bound and no planned print IDs and ten image
  paths, and checks the new file's header, preview-list membership, absence
  from the public list and SHA-256 against ART-LZ01. It also now fails if a
  row in the ART-LZ01 hash table names a file that is not in `assets/lz01/`;
  the previous commit's table, which still listed `yingning-aa.png`, would fail
  it.
- Python (3.14.6): **9 tests OK**.
- `npm run build`: **80 public files**, manifest `98028a3a…`, unchanged; no
  `dist` path or file content mentions `lz01`, `liaozhai` or `yingning`.
- The loopback `serve.py --port 4196` was stopped and restarted from this
  worktree, because it reads the allowlist only at startup. Afterwards
  `assets/lz01/yingning-aa2.png` returns 200 with the committed bytes,
  `assets/lz01/yingning-aa.png` returns 404, and `assets/lz01/lupan-ink.png`
  still returns 200.
- `GAME_URL=http://127.0.0.1:4196 npm run test:liaozhai`: **14 groups per
  engine** in Chromium and WebKit (Playwright 1.63.0), exit 0, 22 screenshots
  each (two more than before, the 嬰寧 AA dialog at 1440×900 and 390×844), with
  no errors and no forbidden requests. The smoke now lists seven catalogue
  links in card order, expects the 嬰寧 AA chip once instead of never, checks
  the new printing's own file, print ID and 異畫 label with unchanged stats, and
  expects the new progress text.
- Visual review: the binding session read the new dialog captures in both
  engines at both widths. 嬰寧 laughs in the tree near the top and 王子服 stands
  on the raised path with both hands open, both clear of 花間藏笑 and 嬰寧.
  Only plain grass sits behind the title and name; the bank, path and stone
  steps sweep away to the lower right, beside the lettering rather than under
  it, as the file's Card fit line in ART-LZ01 records.

Evidence (ignored): `test-results/lz01-r4-{unit,python,build,browser}.log`
and `liaozhai-{chromium,webkit}-smoke.json` with their screenshots. The
rollout and C2PA checks were scratch scripts outside the repository.
Physical phones, native Safari and the owner's art review remain open; no
special printing is still planned.

## Q1 local commands · 2026-10-11

Local branch `q1/local-commands`, started from `origin/main` `8afbabc`. Source
commits `762412b`, `d2111ab`, `c529206` and `8fe664c`; the commit that adds this
entry changes documentation only. Not pushed, merged or deployed; the last
recorded public release is still v0.5.1, and this entry includes no hosted
check. All of it is synthetic headless evidence on Node 26.0.0.

The backpack card page's 修練升級 now commits the request captured when the
page was painted, through `local-commands.mjs`, under the shared
`PROFILE_LOCK`, with the effects and a bounded receipt in one profile write.
Profile v5 gains an optional, device-local `commands` ledger that backups never
contain. [LOCAL-COMMANDS](LOCAL-COMMANDS.md) is the contract;
its §18 lists where the implementation differs.

- `node --test tests/command-ledger.test.mjs tests/local-commands.test.mjs tests/profile-store.test.mjs tests/cloud-save.test.mjs tests/account-client.test.mjs tests/hosting.test.mjs && node --test tests/*.test.mjs`:
  exit 0. The six files gave **92/92** and the full suite **485/485**; the base
  had 456. The trees of `762412b` and `d2111ab` were also tested alone: 466/466
  and 485/485.
- `python3 -m unittest discover -s tests -p '*_test.py'`: 9 tests OK.
  `git diff --check 8afbabc..HEAD`: clean.
- The worktree's existing server on 4193 started before the change, and
  `tools/serve.py` reads the allowlist once at startup, so it returned 404 for
  `local-commands.mjs`. It was left running. A separate
  `python3 tools/serve.py --port 4197` served the worktree for the browser runs.
- `GAME_URL=http://127.0.0.1:4197 npm run test:commands`: **7/7 groups in each
  engine** (system Google Chrome 154.0.8037.98, Playwright WebKit 26.6), exit 0.
  They cover one write per click with reload, three stale-page cases, two
  dispatched clicks, two pages behind a held lock, a synthetic quota error and
  missing Web Locks.
- `GAME_URL=… npm run test:browser`: all 14 Chromium suites, exit 0.
  `npm run test:battle-table`: **40/40 in each engine**. `npm run test:inheritance`
  and `npm run test:wx01`: both engines, exit 0.
- Negative control: a scratch probe (not committed) against `8afbabc` served
  from a scratch copy. In Chromium, a card page still showing "修練至 Lv.2 ·
  120 金幣", after another page had upgraded the copy, charged 240 more and
  reached Lv.3. On this branch the same steps charged 120 and stopped at Lv.2.

Not checked: physical devices, the Safari app, Firefox, two separate browser
processes, a real `QuotaExceededError`, `npm run build`, deploy dry runs,
`test:viewport`, `test:expansion`, `test:collection-display` and the literary
preview suites.

### Q1 review fixes · 2026-10-11

Source commits `7a7d03e`, `19aa648` and `6f58d83` on the same branch fix the
three defects a review of `b6410e9` reported; the commit that adds this entry
changes documentation only. Still not pushed, merged or deployed, and no hosted
check. Synthetic headless evidence on Node 26.0.0;
[LOCAL-COMMANDS §18.4–18.5](LOCAL-COMMANDS.md#184-fixes-after-the-first-review-2026-10-11)
has the detail.

- **Cross-tab stale read (medium).** The next holder of the Web Lock could read
  `localStorage` bytes from before the previous holder's write, so two tabs
  could both report a fresh upgrade and one was overwritten. Every holder of
  `PROFILE_LOCK` now goes through an IndexedDB read-after-write fence
  (`profile-fence.mjs`); commands refuse as `rejected/unsynced` when it cannot
  prove their bytes are current.
- **Restore order (low).** A restore now checks the profile it will save before
  writing the recovery copy, and puts the previous copy back if the save fails.
- **Duplicate receipt (low).** A duplicate upgrade now names the accepted
  receipt, for example Lv.1 → Lv.2 · 120 金幣 · 6 靈砂.

Checks, against a separate `python3 tools/serve.py --port 4311`:

- `node --test tests/*.test.mjs`: exit 0, **498/498**; each commit's contents
  gave 496, 497 and 498. Python: 9 tests OK. `git diff --check b6410e9..HEAD`:
  clean.
- `npm run test:commands`: exit 0, **10/10 groups in each engine**, including B4
  repeated at about 60 KB and the fence across two real pages (30/30 handoffs
  current; the plain-lock control on the same run was stale in 30/30 Chromium
  and 24/30 WebKit handoffs). A scratch copy with the plain lock restored for
  commands failed the new B4 group. The reviewers' UI repros gave 0/10
  violations each (5/10 before).
- `npm run test:browser` (14 Chromium suites): exit 0, 4 min 53 s against 4 min
  55 s for `b6410e9`. `test:inheritance`, `test:wx01`, `test:battle-table` and
  `test:collection-display`: exit 0 in both engines; `test:viewport`: both
  engines passed (WebKit on a re-run; the first stopped while the disk was full).
- `test:expansion` fails in WebKit only, on a 43.08 px module tab at 360×740;
  `b6410e9` fails identically. `test:map-piece` passed in Chromium; its WebKit
  half needs a `test-results/webkit-runtime` this worktree lacks.
- First lobby paint, median, `b6410e9` → fixes: Chromium 89 → 92 ms (first load)
  and 56 → 67 ms (reload); WebKit 95 → 102 ms and 78 → 78 ms.

Not checked: separate browser windows or processes, the Safari app, Firefox,
physical devices, Node 22, `npm run build`, deploy dry runs, a real browser
without IndexedDB or with IndexedDB refusing writes, and a real
`QuotaExceededError`.

### Q1 second review fixes · 2026-10-11

Source commits `dac1e0a` and `a8db57c` on the same branch fix two of the three
low-severity defects a second review of `37dad64` reported; the commit that
adds this entry corrects the third, which was documentation, and adds its test.
Still not pushed, merged or deployed, and no hosted check. Synthetic headless
evidence on Node 26.0.0;
[LOCAL-COMMANDS §18.6](LOCAL-COMMANDS.md#186-fixes-after-the-second-review-2026-10-11)
has the detail.

- **Restore write that lands, then throws.** A restore now re-reads the profile
  before undoing anything, so the replaced journey keeps its recovery copy
  unless its bytes are confirmed still stored.
- **Fence guarantee for bypassing writers.** The contract now says a write that
  bypasses the fence can still be lost until it reaches the next tab, and adds
  the rule never to serve a pre-fence v5 build on an origin that has served Q1.
- **Identity-conflict copy.** When another card's upgrade took the slot, the
  refusal now says so, and says whether this card is unchanged.

Checks, against a separate `python3 tools/serve.py --port 4341`:

- `node --test tests/*.test.mjs`: exit 0, **501/501**; the two code commits'
  exported trees gave 499 and 500. The new restore test and N26 fail against
  `37dad64`. Python: 9 tests OK. `git diff --check`: clean.
- `npm run test:commands`: exit 0, **10/10 groups in each engine** (fenced
  handoffs 30/30 current; plain-lock control 29/30 Chromium and 18/30 WebKit
  stale).
- `account-smoke`, `profile-recovery-smoke` and `backpack-smoke` (Chromium):
  exit 0 each.

Not checked: the remaining `test:browser` suites and per-engine smokes (the disk
was nearly full), a browser whose `setItem` lands and then throws, separate
browser processes, the Safari app, Firefox, devices, `npm run build`, deploy dry
runs and any hosted service.

### Q1 third review fixes · 2026-10-11

Source commits `5fdf5c5`, `c008010`, `323d27c` and `334bc75` on the same branch
fix the four low-severity defects a third review of `14d0473` reported; the
commit that adds this entry corrects the fourth, which was documentation. Still
not pushed, merged or deployed, and no hosted check. Synthetic headless evidence
on Node 26.0.0;
[LOCAL-COMMANDS §18.7](LOCAL-COMMANDS.md#187-fixes-after-the-third-review-2026-10-11)
has the detail.

- **Restore in a lagging tab.** Restore now holds the fence strictly, like
  commands: a tab that has not received another tab's commit refuses instead of
  retiring the ledger and keeping a recovery copy from older bytes. It now also
  refuses on an unsettled fence (a reload heals it) and without usable IndexedDB.
- **Fence failure copy.** A full disk now gets the storage copy and a stall the
  retry copy; only a browser without usable IndexedDB is told to change browsers.
- **Same bytes again.** After its writing mark the fence checks the bytes again,
  so a profile that went X → Y → X cannot hand a commit the older Y.
- **`stale` row.** §9 now spells out the single stale message.

Checks, against a separate `python3 tools/serve.py --port 4361`:

- `node --test tests/*.test.mjs`: exit 0, **507/507**; the three code commits'
  trees gave 503, 505 and 507. Seven of the new fence tests fail against
  `14d0473`'s modules. Python: 9 tests OK. `git diff --check 14d0473..HEAD`:
  clean.
- `test:commands` (both halves run directly): exit 0, **11/11 groups in each
  engine**, including the new B9 full-disk group, which times out against
  `14d0473` (fenced handoffs 30/30 current; plain-lock control 16/30 Chromium
  and 30/30 WebKit stale).
- `npm run test:browser` (14 Chromium suites): exit 0 in 292 s. Its account smoke
  adds a restore refused on an unsettled fence and completed after a reload; that
  check times out against `c008010` (lenient restore). `test:wx01` and
  `test:inheritance`: exit 0 in both engines.

Not checked: a real full disk, a browser that blocks IndexedDB by its settings, a
real delivery lag over 0.5 s, separate browser processes, the Safari app,
Firefox, devices, the other per-engine smokes, `npm run build`, deploy dry runs
and any hosted service.

### Q1 final check · 2026-10-11

Run at `0492242` on the same branch. The last source commit is `334bc75`;
`0492242` and the commit that adds this entry change documentation only. Local
only: not pushed, merged or deployed, the last recorded public release is still
v0.5.1, and no hosted check was made. Synthetic headless evidence on Node
26.0.0 on macOS, with Playwright 1.63.0 driving system Google Chrome
154.0.8037.98 and WebKit 26.6;
[LOCAL-COMMANDS §18.8](LOCAL-COMMANDS.md#188-final-check-2026-10-11) has the
same record.

- `node --test tests/*.test.mjs`: exit 0, **507/507**. The seven files in the
  HANDOVER Q1 checks row: exit 0, 114/114.
- `python3 -m unittest discover -s tests -p '*_test.py'`: exit 0, 9 tests OK.
  `git diff --check 8afbabc..HEAD`: exit 0, clean.
- **Server.** The worktree's assigned server on 4193 was started at 09:31,
  before the Q1 modules existed, and still returned 404 for
  `local-commands.mjs`, `profile-fence.mjs` and `command-ledger.mjs`, so the
  game cannot load from it. It was left running untouched. Browser runs used a
  separate `python3 tools/serve.py --port 4381`, stopped afterwards.
- `GAME_URL=http://127.0.0.1:4381 npm run test:browser`: exit 0, all 14
  Chromium suites in 291 s.
- `GAME_URL=http://127.0.0.1:4381 npm run test:commands`: exit 0, **11/11
  groups in each engine** in 58 s. In B7 the fenced lock read the previous
  write in 30/30 handoffs in both engines; the plain-lock control was stale in
  29/30 (Chromium) and 27/30 (WebKit).
- The 154 screenshots these runs wrote to the ignored `test-results/` were
  deleted afterwards.

Not checked in this run: `test:inheritance` and `test:wx01` (last run in both
engines in the third-review checks above), `test:battle-table`,
`test:viewport`, `test:expansion`, `test:collection-display`, `test:map-piece`
and the literary previews; the account, backpack and recovery smokes in
WebKit; separate browser processes, the Safari app, Firefox and physical
devices; a real full disk, `QuotaExceededError` or cross-tab delivery lag over
0.5 s; Node 22; `npm run build`, deploy dry runs and any hosted service. Owner
review of the contract, including its §15 decisions, is requested before any
Q2/Q3 consumer is written.

### Q1 final review fixes · 2026-10-11

Source commit `345f92f` on the same branch fixes the defect a final review of
`7d32825` reported (twice); the commit that adds this entry corrects the
contract's two quota statements and its §2 import list. Still not pushed,
merged or deployed, and no hosted check. Synthetic headless evidence on Node
26.0.0;
[LOCAL-COMMANDS §18.9](LOCAL-COMMANDS.md#189-fixes-after-the-final-review-2026-10-11)
has the detail.

- **Recovery restore retry.** A local recovery restore that the strict fence
  refuses keeps its dialog and now its draft, so pressing 復原本機旅程 again
  restores once the fence passes instead of claiming the backup changed. A
  retry still runs the backup and fingerprint checks; a press in flight is
  ignored.
- **Quota copy.** The contract now says a refused fence read or write gives the
  quota copy, as the code and N29 do.

Checks, against the worktree's own server on 4193 (restarted after the Q1
modules existed; it returned 200 for `local-commands.mjs`):

- `node --test tests/*.test.mjs`: exit 0, **507/507**. Python: 9 tests OK.
  `git diff --check`: clean.
- `npm run test:commands`: exit 0, **12/12 groups in each engine**, including
  the new B10 (fenced handoffs 30/30 current; plain-lock control 29/30 Chromium
  and 21/30 WebKit stale).
- `npm run test:browser` (14 Chromium suites): exit 0 in 294 s; the account
  smoke now presses again on an unsettled fence.
- Against `7d32825` (a separate server on 4397, stopped afterwards), B10 times
  out at the retry in both engines and the account smoke at its second press.

Not checked: `test:inheritance`, `test:wx01` and the other per-engine smokes,
the account smoke in WebKit, separate browser processes, the Safari app,
Firefox, devices, a real full disk or delivery lag, Node 22, `npm run build`,
deploy dry runs and any hosted service.

### Q1 pre-merge review fixes · 2026-10-11

Source commit `9390070` on the same branch fixes the defects a pre-merge review
of `1ab3a19` reported; the commit that adds this entry changes documentation
only. Still not pushed, merged or deployed, and no hosted check. Synthetic
headless evidence on Node 26.0.0;
[LOCAL-COMMANDS §18.10](LOCAL-COMMANDS.md#1810-fixes-after-the-pre-merge-review-2026-10-11)
has the detail.

- **Failed settle.** A lenient writer that finds the fence record `writing` or
  malformed now waits its whole 0.5 s before writing. Before, it waited 0 s, so
  after a commit whose settle failed, a tab still behind could write its older
  bytes over the commit and record them as settled.
- **B10.** The smoke now fails when the recovery dialog's in-flight guard is
  missing: it asserts that a second press during the restore shows no refusal.
- **Documents.** The contract's status header names the last source commit;
  §11 and §15 require `npm run test:commands` for a release that includes Q1;
  HANDOVER records the merge notes for `origin/main` `daf18ed`.

Checks, against the worktree's own server on 4193 (running from this worktree;
it returned 200 for the three Q1 modules):

- `node --test tests/*.test.mjs`: exit 0, **508/508** (507 plus N31). Python: 9
  tests OK. `git diff --check`: clean.
- `npm run test:commands`: exit 0, **12/12 groups in each engine** (fenced
  handoffs 30/30 current; plain-lock control 30/30 Chromium and 11/30 WebKit
  stale).
- `npm run test:browser` (14 Chromium suites): exit 0 in 294 s.
  `npm run test:inheritance` and `npm run test:wx01`: exit 0 in both engines.
- Negative controls: N31 fails against `1ab3a19`'s `profile-fence.mjs`, and B10
  fails in both engines against a copy without the in-flight guard (a separate
  server on 4421, stopped afterwards). The reviewers' Chromium repro at 712 KB
  kept the upgrade in 3/3 rounds with the injected settle failure.
- A trial `git merge-tree` onto `origin/main` `daf18ed` conflicts only in this
  file.

Not checked: the other per-engine smokes, the account smoke in WebKit, a real
failed settle, separate browser processes, the Safari app, Firefox, devices, a
real full disk or delivery lag, Node 22, `npm run build`, deploy dry runs, any
hosted service and the merge itself.

### Q1 second pre-merge review fixes · 2026-10-11

Source commits `1afaf6b` and `0e1ef85` on the same branch fix the findings a
second pre-merge review of `231ae4f` reported; the commit that adds this entry
changes documentation only. Still not pushed, merged or deployed, and no hosted
check. Synthetic headless evidence on Node 26.0.0;
[LOCAL-COMMANDS §18.11](LOCAL-COMMANDS.md#1811-fixes-after-the-second-pre-merge-review-2026-10-11)
has the detail.

- **Full disk and a `writing` record.** A strict holder on a `writing` or
  malformed fence record now writes the mark again before it refuses. When
  IndexedDB refuses that write, the card page and a restore show the storage
  copy instead of asking for a reload that cannot heal the record. Each lenient
  write still waits 0.5 s while IndexedDB refuses writes, as it already did on
  an out-of-date settled record; the contract now states that cost, and the
  proposal to skip the wait was not taken.
- **Reopened recovery dialog.** A dialog closed and opened again while its
  restore waits for the lock keeps that restore's draft, so a press in it no
  longer queues a second restore whose refusal replaced the success toast.
- **Documents.** Both links to HANDOVER's merge notes now use the heading's
  real anchor.

Checks, against the worktree's own server on 4193 (running from this worktree;
it returned 200 for the Q1 modules):

- `node --test tests/*.test.mjs`: exit 0, **509/509** (508 plus N32). Python: 9
  tests OK. `git diff --check`: clean.
- `npm run test:commands` at `0e1ef85`: exit 0, **13/13 groups in each engine**
  (fenced handoffs 30/30 current; plain-lock control 30/30 Chromium and 24/30
  WebKit stale).
- At `1afaf6b`: `npm run test:browser` (14 Chromium suites): exit 0 in 292 s.
  `npm run test:inheritance` and `npm run test:wx01`: exit 0 in both engines.
- Negative controls: N32 fails against `231ae4f`'s `profile-fence.mjs`; B9's
  new case and B11 fail in both engines against `231ae4f`'s modules (a separate
  server on 4437, stopped afterwards).
- Every local Markdown anchor in the docs, ROADMAP and README resolves. A trial
  `git merge-tree` onto `origin/main` `daf18ed` still conflicts only in this
  file.

Not checked: a real full disk, the other per-engine smokes, the account smoke
in WebKit, separate browser processes, the Safari app, Firefox, devices, a real
delivery lag, Node 22, `npm run build`, deploy dry runs, any hosted service and
the merge itself.

### Q1 third pre-merge review fixes · 2026-10-11

A third pre-merge review of `231ae4f..2bcc15e` reported two low-severity
findings, both in how the documents state the full-disk wait. Source commit
`38fa64f` on the same branch adds a test only; no runtime code changed, and the
commit that adds this entry changes documentation only. Still not pushed,
merged or deployed, and no hosted check. Synthetic headless evidence on Node
26.0.0;
[LOCAL-COMMANDS §18.12](LOCAL-COMMANDS.md#1812-fixes-after-the-third-pre-merge-review-2026-10-11)
has the detail.

- **When the wait began.** §18.11 said the full-disk wait was not new per
  action. Before `9390070`, a lenient write on a `writing` record waited 0 s,
  also on a full disk, where the record cannot heal; `9390070` made each such
  write wait 0.5 s while IndexedDB refuses writes. Only the out-of-date settled
  case paid before. §18.11 now says so; the decision to keep the wait is
  unchanged.
- **Which writes wait.** "Every lenient write waits on a full disk" was too
  broad: from a current settled record, lenient writes wait 0 s up to and
  including the first that changes the profile, and only the writes after it
  wait 0.5 s. §10.1 Limits and HANDOVER now name the two states that wait, and
  a second N32 test pins the settled pattern. The entry above says "each
  lenient write still waits 0.5 s"; it is left as written.

Checks, against the worktree's own server on 4193 (running from this worktree;
it returned 200 for the Q1 modules):

- `node --test tests/*.test.mjs`: exit 0, **510/510** (509 plus the second N32
  test). Python: 9 tests OK. `git diff --check`: clean.
- `npm run test:commands` at `38fa64f`: exit 0, **13/13 groups in each engine**
  (fenced handoffs 30/30 current; plain-lock control 30/30 Chromium and 21/30
  WebKit stale).
- A virtual-clock probe of the four `profile-fence.mjs` versions confirmed both
  findings (a `writing` record: 0 s each at `1ab3a19`, 0.5 s each from
  `9390070`). The new test passes against `1ab3a19`'s fence and fails against
  a copy in which every lenient write on a settled record waits.
- Every local Markdown anchor in the docs, ROADMAP and README resolves.

Not checked: a real full disk; `test:browser`, `test:inheritance` and
`test:wx01` (last run at `1afaf6b`, whose runtime code is unchanged); the other
per-engine smokes, the account smoke in WebKit, separate browser processes, the
Safari app, Firefox, devices, a real delivery lag, Node 22, `npm run build`,
deploy dry runs, any hosted service and the merge itself.

## Q0 battle table · 2026-10-10

Local branch `q0/battle-table`, started from `origin/main` `ced2aa4`. It is not
merged, pushed or deployed, and the last recorded public release is still
v0.5.1; this entry includes no hosted check. The list of checks below ran on
2026-10-11 against source commit **`80fb7a3`** with a clean tree; the dated
addenda after it record the 2026-10-11 polish, whose last source commit is
**`0482837`**. A loopback
`python3 tools/serve.py --port 4191` served that worktree (`Cache-Control:
no-store`, uncompressed). The commits that add this entry and its addenda change
documentation only. All of this is synthetic headless evidence.

Before Q0 the battle had four module tabs: 手牌, 落子, 對手 and 局勢. Now one 對局
table keeps both public four-card hands, the announced confrontation, life and
pills, and the move controls in view, and the reveal uses the same table.
`battle-presentation.mjs` builds the public view. Its `permittedAnnouncement` is
the only reader of the stored AI move: it returns a card ID or null and never
reads the bid or Fury. No engine, reward, AI, save-schema or art change. The
[battle-table plan](BATTLE-LAYOUT-PLAN.md#implementation-record-2026-10-10)
records the design and each round of review fixes.

- `node --test tests/*.test.mjs`: **456/456**, exit 0, on Node 26.0.0. The base
  had 446. The new `tests/battle-table-view.test.mjs` adds 9: the gate, the view
  whitelist, the RNG trap, hidden-bid invariance over 40 seeded matches, the
  stale round, slots, used rounds and markup. `tests/viewport.test.mjs` adds 1
  for the single unpaged battle module.
- `GAME_URL=http://127.0.0.1:4191 npm run test:battle-table`: **40/40 in each
  engine**, exit 0. Chromium is system Google Chrome 154.0.8037.98, which the
  smokes prefer when it is installed. WebKit is Playwright's 26.6. The checks
  cover simultaneous visibility with `elementFromPoint` hit tests after every
  card, pill, slider and Fury input, in both initiative states and round 3. They
  also check that different hidden bids give identical HTML, ARIA and announcer
  output. The other checks are inspect focus, draft and save bytes, reveal pages
  → Next → reload, Mist Gate, a legacy snapshot, motion and pace, and settlement
  only once. A 30-size sweep runs from 1920×1080 down to 568×320.
- `GAME_URL=… npm run test:viewport`: **23/23 in each engine**, exit 0, at
  1440×900, 1280×720, 390×844, 360×740, 360×640 and 844×390.
- `GAME_URL=… BROWSER=webkit node tools/battle-presentation-smoke.mjs`: **6/6**,
  exit 0. The Chromium run is part of the next item.
- `GAME_URL=… npm run test:browser`: all 14 Chromium suites pass, exit 0. Account
  flows use intercepted fixture APIs; no email or hosted service is contacted.
  `GAME_URL=… node tools/expansion-smoke.mjs` also passes in Chromium: 16
  checks and 899 layout checks, exit 0.

**Third review fixes · 2026-10-11.** Source commit **`7762730`** fixes the ten
defects that a verification review of `6a93cb4` re-confirmed, plus an older
effect-page overflow that the new worst-case fixture exposed. The
[plan](BATTLE-LAYOUT-PLAN.md#implementation-record-2026-10-10) lists each one
and the smoke check that now guards it. The same loopback server and a clean
tree gave: `node --test tests/*.test.mjs` **456/456**;
`npm run test:battle-table` **40/40 in each engine** (Chrome 154.0.8037.98,
WebKit 26.6), whose sweep is now 32 sizes, each with a low-life pass;
`npm run test:viewport` **23/23 in each engine**;
`BROWSER=webkit node tools/battle-presentation-smoke.mjs` **6/6**; and all 14
Chromium suites of `npm run test:browser`, each exit 0. The expansion smoke and
the before/after measurement below were not repeated for these CSS, markup and
test changes.

**Fourth review fixes · 2026-10-11.** Source commit **`0482837`** fixes the two
regressions a review of `c213330` found: the attack-estimate label broke beside
two-digit estimates (`6d5509a`), and the round result showed inside the dialog
before its phase (`0482837`). The
[plan](BATTLE-LAYOUT-PLAN.md#implementation-record-2026-10-10) lists both and
the smoke checks that now guard them. The same loopback server and a clean tree
gave: `node --test tests/*.test.mjs` **456/456**; `npm run test:battle-table`
**40/40 in each engine** (Chrome 154.0.8037.98, WebKit 26.6), now sampling
every reveal frame on three dialog pages and adding two- and three-digit
estimates at each of the 32 sweep sizes; `npm run test:viewport` **23/23 in
each engine**; `BROWSER=webkit node tools/battle-presentation-smoke.mjs`
**6/6**; and all 14 Chromium suites of `npm run test:browser`, each exit 0. The
expansion smoke and the before/after measurement were not repeated for these
CSS, JavaScript and test changes.

**2026-10-11 polish · summary.** The two review rounds above are one polish pass
from `6a93cb4` to source commit **`0482837`**. It changes `app.mjs`,
`battle-ui.mjs`, five CSS files, `tests/battle-table-view.test.mjs` and
`tools/battle-table-smoke.mjs`; no engine, save, reward, AI or art file. The
smoke's hidden-move checks (byte-identical table HTML, ARIA and announcer text
for different hidden bids and Fury) still pass.
- **Fixed (12 of the 13 findings raised on `6a93cb4`):** the round result
  showing before its staged reveal behind the dialog (#1, #2, `9a8ada7`) and,
  as the next review found, inside it (`0482837`); the Fury switch collapsing in
  landscape under about 740 px (#3, #11, `06bd920`); the 9 px attack-estimate
  label (#5, `06bd920`) and its later mid-word break beside two-digit estimates
  (`6d5509a`); the winner's attack cut off in the reveal pair (#4, `7762730`);
  dead `.identity`, `.avatar` and `.battle-log` CSS (#7, `3c66454`); reveal
  resource and effect pages split where `ced2aa4` used one (#8, `7f354b9`);
  single-column rows overlapping below about 580 px tall (#9, `6bfc4a6`; they
  now hold down to about 540 px); names over state badges at the 56 px card
  height (#10, `6bfc4a6`); the hidden 危 mark (#12, `2eec18a`; visual only, with
  no screen-reader text of its own); and Mist Gate's older selected-card
  highlight (#13, `055437f`).
- **Not reproducible:** #6, four-character names with ✧ cut off in the centre
  slots at 640×360. Nothing changed for it. **Skipped:** none.
- Each fix but #7 (no element uses those classes) has a smoke check that fails
  in Chromium with only that fix reverted.
  Independent probes on `c213330` re-confirmed all twelve against reverted CSS or
  JavaScript in Chromium and WebKit; the two later fixes (`6d5509a`,
  `0482837`) were re-checked only by their author, partly with the reviewer's
  frame probe.
- Final checks on `b9a3732`, with a clean tree whose game, test and tool files
  are identical to `0482837`, against the same loopback server on Node 26.0.0:
  `node --test tests/*.test.mjs` **456/456**, exit 0; and
  `GAME_URL=http://127.0.0.1:4191 npm run test:battle-table` **40/40 in each
  engine** (Chrome 154.0.8037.98, WebKit 26.6, no page errors), exit 0. The tree
  was still clean afterwards.
  The viewport, WebKit presentation and `test:browser` results above for
  `0482837` were not repeated; the expansion smoke and the before/after
  measurement last ran on `80fb7a3`.
- **Still open**, detailed in the
  [plan](BATTLE-LAYOUT-PLAN.md#implementation-record-2026-10-10): the
  live-region announcement names the winner at Commit; where the backdrop blur
  is not drawn the resolved table behind the reveal is only dimmed, so its
  result stays readable during 'sealed' and 'bids' (seen in headless WebKit;
  the `-webkit-` prefix and an opaque no-support fallback were added later on
  2026-10-11, and real Safari is unchecked); portrait windows under about
  540 px tall, and the selected card's full-motion lift at 540–549 px; three
  技能與共鳴 pages where `ced2aa4` had two at 375×553 and 360×560; and the
  device, owner-review and clipping notes from before.

**Before/after.** Measured with `tools/battle-measure.mjs` on fixture
`q0-arena-round1-opponent-leads` (sha256_16 `6894b11ff0e9b0e6`): arena round 1,
both sides at 12 life and 12 pills, and the opponent leads with 焰心 announced
and a hidden bid of 0 without Fury. Before is `a53270d`, which is `ced2aa4`'s
game files plus the tool. After is `80fb7a3`. The selector strings are identical
in both runs. Browsers are Playwright 1.63's bundled headless Chromium
153.0.8010.12 and WebKit 26.6 on one Mac. Profiles are desktop 1440×900 at DPR 1
with mouse clicks; phone 390×844 at DPR 3 with touch taps; and, in Chromium
only, the phone again with CDP CPU throttling ×4. Each profile had 3 cold
entries (new browser context) and 3 warm entries (same page navigated again),
with full motion, normal pace and sound off.

| Measure | Before `a53270d` | After `80fb7a3` |
| --- | --- | --- |
| One round, minimal: taps (view switches), all 5 browser/profile runs | 5 (0) | 5 (0) |
| One round checking the opponent before choosing, after selecting and before Commit | 11 (6) | 5 (0) |
| View changes made by the app in one round | 1 | 0 |
| Steps with opponent 4/4, announcement, selected own card, pills and Commit all visible (minimal / checking round) | 0 of 5 / 0 of 8 | 5 of 5 / 8 of 8 |
| Own cards visible at start, 390×844 | 2/4 | 4/4 |
| Round-2 table after Next: own / opponent cards visible | 0/4 / 0/4 | 4/4 / 4/4 |
| Core input → next paint p50/p95 ms, Chromium desktop · phone · phone CPU×4 | 16.0/16.8 · 32.6/33.4 · 32.3/35.7 | 15.8/17.9 · 32.7/33.5 · 31.9/34.6 |
| Same, WebKit desktop · phone | 16/18 · 16/17 | 16/18 · 14/17 |
| Core input handler p95 ms, Chromium desktop · phone · CPU×4; WebKit desktop · phone | 4.5 · 5.2 · 14.3; 4 · 4 | 1.6 · 1.9 · 6.7; 1 · 1 |
| Inputs timed per profile (35 core plus tab/page taps) | 44 desktop, 46 phone | 35; no tabs or pages exist |
| Long tasks / LoAF during inputs, Chromium | 0 / 0 | 0 / 0 |
| Cold resume tap → first own card clickable p50 ms, Chromium desktop · phone · CPU×4 | 57 · 33.8 · 76.9 | 46 · 36.6 · 93.9 |
| Same, WebKit desktop · phone (cold; warm phone) | 25 · 24 (12) | 31 · 33 (20) |
| Cold lobby CTA usable p50 ms, Chromium desktop · phone · CPU×4; WebKit desktop · phone | 107.6 · 106.7 · 205; 222 · 147 | 108.5 · 87.8 · 177.1; 213 · 124 |
| Commit → reveal complete; Next → decision-ready, all runs (ms) | 1113–1161; 29–63 | 1115.5–1178; 32–65 |
| Transfer per entry, Chromium / WebKit | 7,996,394 / 11,936,212 B | 8,025,285 / 11,965,103 B |
| Cold-entry long tasks, Chromium CPU×4 | 3 per entry, 210–216 ms in total | 3 per entry, 217–223 ms in total |

- Steps and simultaneity improved as the plan intended, in every browser and
  profile. Every accepted round still equals the engine's `resolveRound` result.
- Input → next paint did not change beyond the roughly 16.7 ms frame step.
  Chromium's emulated tap adds about one frame, so its phone figure is near
  32 ms; WebKit's phone figure is 14–16 ms. Handler time fell, probably because
  selecting a card no longer switches modules; this was not profiled. The
  timed sample is now 35 inputs because the tab and page taps no longer exist.
  The tool records them as skipped.
- The first table paint after resume is slower in four of the five profiles: by
  3–17 ms cold and up to 8 ms warm. Under Chromium CPU×4 the cold runs moved
  from 76–81 ms to 93–95 ms, so the ranges do not overlap. Chromium desktop was
  faster, 57 → 46 ms. The table now paints all eight portraits at once, which
  may explain it; this was not profiled.
- Q0 did not change the lobby's markup, yet the lobby timings moved by −28 to
  +13 ms between the runs. That is mostly the noise at n = 3, so smaller
  differences above are not meaningful.
- WebKit's Next → decision-ready rose from 29–34 to 37–45 ms. Before, readiness
  was detected on the move panel's pill +; after, it is detected on an own card.
- Each entry transfers 28,891 more bytes: 14,480 of JavaScript and 14,409 of
  CSS. Images are unchanged. WebKit still fetches `portraits.png` twice from the
  no-store dev server, as before.

The raw JSON is in ignored `test-results/battle-measure-{before,after}-{chromium,webkit}.json`,
and the logs for the checks above were kept outside the repository.

**Not covered.** Physical iOS or Android devices: the phone profiles emulate
only viewport, DPR and touch. Human playtest, readability and search time. A
hosted release: no build, deploy or `mythseal.com` check was made. Production
caching, compression and CDN behavior. Sound. The WebKit expansion smoke was not
rerun; the 2026-10-10 run stopped at a 43.08 px rewards-dialog tab at 360×740
and 360×640, which also fails on `ced2aa4`. The plan's **Still open** list
covers owner review of the new layouts, the remaining name/ellipsis clipping
at a few narrow or short sizes and the items the polish left open.

## GitHub source checkpoint · 2026-09-24

Before publishing the current development branch, reran **446 Node tests**,
**nine Python tests**, the **80-file public build**, and `git diff --check`;
all pass. The known Python temporary HTTP404 cleanup warning remains.
The source/art changes were reviewed, including actual PNG hashes and preview
allowlist separation. Saves, credentials, generated test output, local build
output and private conversation-play receipts remain outside Git.

The browser results below are the completed September 23 runs, not new runs
for this documentation checkpoint. Honglou explicitly tests Tab/Shift+Tab
traversal; Liaozhai currently tests Escape/opener restoration and lacks the
equivalent explicit Tab loop and regression coverage. That is a bounded
accessibility follow-up, not verified Tab coverage for LZ.

Publication later on 2026-09-24: `e61d60a` (this work) and merge `e1fe8ac`
(`origin/main` `83216cc`) were pushed to `origin/codex/game-lobby` and opened as
[PR #1](https://github.com/cambridgetcg/mythseal/pull/1). Before that commit, `git diff --cached --check` (the staged
tree, unlike the earlier unstaged run) flagged trailing whitespace at
`tools/honglou-smoke.mjs:43` and a blank line at the end of `docs/ART-HL01.md`;
both were fixed. The forge fixture, wrangler preview/deploy dry runs and all
module syntax checks also passed locally. A same-day live read of
`/release.json` still reported v0.5.1 `ea48558` and `/api/v1/account` returned
HTTP 200 with `emailEnabled: true`.

These are local source checks. Pushing Git does not deploy the website or run
hosted account/migration checks. The existing GitHub workflow triggers on main,
pull requests or manual dispatch; a development-branch push alone is not a CI
pass. Remote publication is verified separately against the actual Git ref.

## HL-01 literary design preview · 2026-09-23

`honglou.html` is a separate local study: eight BASE portraits and three AA
scenes, eight card identities (one exact 黛玉 reprint and seven candidates),
star/faction filters, sourced character roles and a fixed three-card opening.
No engine admission, owned-copy acquisition, profile migration or deployment.

- **446 Node tests pass**, including eight HL content checks for reprint
  identity, source roles, AA links, fixed sample, legal paper decks, candidate
  tradeoffs, all five actual PNG headers and the isolated two-module graph.
- **Nine Python tests pass**, retaining the known temporary HTTP404 cleanup
  `ResourceWarning`. The build passes with **80 public files**; all nine HL
  code/art paths remain in the preview allowlist only. `git diff --check` passes.
- `npm run test:honglou` passes **14 groups per engine** in isolated Chromium
  and WebKit at 1440×900, 390×844, 360×740 and 844×390 plus reduced motion. It
  covers all eight cards on desktop, all three AA characters plus a non-AA card
  at smaller sizes, fixed/repeated/partial/skipped openings, timer interruption,
  image decoding, filter intersections and empty-state reset.
- Tested controls have unobstructed 44px targets and no horizontal overflow.
  BASE/AA have identical rules and the source switches to chapter 62 for 湘雲's
  separate AA episode. The role descriptions distinguish authorship, hosting,
  rhyme-setting and supervision. 黛玉 is labelled an existing-rules reprint.
- Initial runs exposed native dialog Tab/Shift+Tab escaping into browser chrome,
  including WebKit skipping intermediate controls. Explicit traversal of current
  visible controls fixes both directions, including after an AA rerender.
  Final full runs verify wrap, intermediate focus and Escape/opener restoration.
- Synthetic local/session profile and battle canaries remain byte-identical
  and unread. No RNG calls, cookie/storage/IndexedDB/cache access, external/API
  requests, asset errors or page exceptions occurred in these flows. No real
  player profile is used by the harness.
- Root inspected desktop/mobile gallery and AA-dialog captures. Native Safari
  loaded the preview in a new tab with its title, eight-card count and opening
  controls. Main game at 4177 and both literary pages at 4178 return HTTP200
  after the Mac restart. This is local availability, not hosted verification.
- All five image copies match their retained generation originals byte-for-byte;
  dimensions, hashes and exact prompts are in [ART-HL01](ART-HL01.md).

Ignored browser evidence: `test-results/honglou-{chromium,webkit}-smoke.json`
and their initial/catalogue/dialog/sample screenshots. Final JSON receipts
supersede the failed focus attempts shown in the conversation. Phone emulation
does not establish physical-device acceptance or competitive balance.

Shared conversation play has begun separately: the first user choice was
迎春＋0丹 against a precommitted 寶玉＋3丹. Attack 5 versus 24 gave the GM the
round, but skill and 森羅 reductions limited damage to 2. Resources became
user 10 life / 12 pills and GM 12 life / 9 pills. This single manual prototype round is
an observed resource decision, not engine integration or a balance conclusion.

## LZ-01 literary design preview · 2026-09-23

Local standalone `liaozhai.html`, twelve candidate cards and thirteen available
illustrations (three 2×2 atlases and one AA). The full set proposal has nineteen
printings; six special artworks, engine/card ownership, earned-coin acquisition
and 餘願 remain planned. No game catalogue, profile, service or deployment change.

- **438 Node tests pass**, including five new checks for the roster, faction/
  rarity mix, legal paper deck budgets, absence of obvious same-role raw upgrades,
  immutable prints, fixed sample and isolated preview dependencies. These are
  design/data checks, not battle-balance evidence.
- **Nine Python tests pass**; the pre-existing temporary HTTP404 cleanup
  `ResourceWarning` remains. The public build passes with **80 allowlisted
  files**; all eight LZ preview code/art paths stay preview-only.
- `GAME_URL=http://127.0.0.1:4178 npm run test:liaozhai` passes **14 groups per
  engine** in isolated Chromium and WebKit at 1440×900, 390×844, 360×740 and
  844×390, plus a reduced-motion case. It verifies all twelve portraits, five
  story filters, four factions, intersections and empty-state reset; card
  inspection, BASE/AA rule equality and Escape/focus restoration; individual,
  skipped, partial/reveal-all, repeated and interrupted-timer openings.
- Checked controls have unobstructed **44px targets** and pages have no
  horizontal overflow. The first WebKit attempt exposed a native select rendered
  at 21px despite `min-height`; explicit height/appearance and a visible chevron
  fixed it. Both complete engine suites pass after that CSS change.
- Synthetic profile/battle canaries remain byte-identical, with no local/session
  storage reads/writes, cookies, IndexedDB/cache access, API calls, external
  requests or asset/runtime errors during the test flows. Source links are
  inspected but not followed by the smoke. No real player save is opened by it.
- Original portraits and AA were visually inspected, as were desktop/phone
  previews and WebKit dialog/opening captures. Native Safari loaded the new
  preview in a separate tab and exposed its title, opening control and return
  link to the existing game at 4177. The preview server remains at 4178 for this
  session; a fresh ordinary Python launch can serve it at 4177.

Evidence (ignored): `test-results/liaozhai-unit.log`,
`liaozhai-browser-final.log`, `liaozhai-{chromium,webkit}-smoke.json` and their
screenshots, plus the parent `liaozhai-root-*` visual captures. The initial
WebKit failure remains in `liaozhai-webkit.log`; final JSON/log supersedes it.
Phone viewport emulation is not a physical-device check. Human card balance,
art direction, full booster rules and hosted delivery remain open.

## Carved map-piece prototype · 2026-09-23

Local CSS/SVG presentation on `codex/game-lobby`; no deployment, save migration,
game-rule change, real player-save access or studio commission.

- **433 Node tests pass**, including authored forward/reverse routes, mid-edge
  reversal through a junction and eligible cursor origins. The public build
  passes with **80 allowlisted files**; `git diff --check` passes.
- `tools/map-piece-smoke.mjs` passes **eight groups per engine** in Chromium and
  WebKit. The six-size matrix is 1440×900, 1280×720, 390×844, 360×740, 360×640 and
  844×390, with six-, four- and eight-node maps. Map/piece alignment, chapter and
  route-list fit, unobstructed 44 px controls and profile/battle/RNG conservation
  pass without browser or HTTP errors.
- Full-motion cases cover visible travel, rapid retargeting, a bent-route
  reversal, resize, changing OS reduced motion, leaving mid-move and switching
  maps. Keyboard activation, focus transfer and retention on arrival pass.
  Locked previews cannot move the piece, unlock a node or start a battle.
- Existing Chromium navigation and stories suites pass again, retaining the
  preparation/cancel, deck-return, battle continuity, quest and map regressions.
  All browser data is isolated synthetic state and API fixtures stay local.
- A bounded independent source review identified the reverse-route shortcut and
  hidden route-button focus; both were fixed and covered by the final browser
  runs. Desktop, portrait and short-landscape screenshots were visually inspected.

Ignored evidence: `test-results/map-piece-unit.log`,
`map-piece-{chromium,webkit}.json`, `map-piece-navigation.log`,
`map-piece-stories.log` and the matching screenshots. These are browser-engine
checks, not physical-device or human timing/audio evaluation. Final artwork,
owner playtest and phone validation remain open in the
[prototype/studio brief](MAP-PIECE-PROTOTYPE.md).

## Campaign and Fire Mountain · 2026-09-22

Implemented locally on `codex/game-lobby`: six sequel volumes /48 new encounters
(66 total), standard 火焰山三連戰, saved supplies/loaner runs, mastery, exact
character grants, pack tickets and a separate final AA choice. No hosted release,
live database migration or real player-save access accompanied this work.

- **430 Node tests and nine Python tests pass.** Coverage includes all48 authored
  legal decks/chain links, full campaign reward totals, once-only grants,
  deterministic activity draws/loot/pity, Monday rollover, exact-copy protection
  through supplies, loaner XP isolation and quota failures. The Python run keeps
  the pre-existing HTTP404 cleanup `ResourceWarning`.
- Local profile **v5** and cloud snapshot **v3** preserve v4/v3/v2 sources,
  exact copies, receipts and pending encounters. Old server capabilities block
  unsupported v5 uploads. The additive SQL migration/fixtures are source-only;
  their PostgreSQL runner and hosted retention checks were not executed.
- All **14 existing Chromium scenario suites pass**. WebKit additionally passes
  six profile-recovery groups, including interrupted migration and two-tab
  purchase serialization. API/account scenarios remain isolated intercepted
  fixtures. One old account assertion was updated for the activity warning.
- Both browsers pass the existing viewport matrix at **1440×900, 1280×720,
  390×844, 360×740, 360×640 and844×390**:23 groups and2,093 geometry checks per
  engine, with no active overflow, covered controls or browser errors. Existing
  72-copy box receipts and simultaneous saved battle/receipt states remain
  reachable through real module/page controls.
- The new `npm run test:expansion` matrix passes the same six sizes in Chromium
  and WebKit:16 groups per engine,815/804 geometry checks. It traverses all six
  new volumes, preparation routes, supplies, exact grants, tickets,48 mastery
  rows, titles and AA choices. Browsing keeps profile bytes unchanged.
- Both engines complete three real loaner battles through the UI, choose
  supplies, bank the first-clear BASE and weekly ticket, open a zero-coin
  three-card pack and claim the exact final AA without touching the old four-
  stage AA entitlement. A saved campaign loaner reconstructs a missing battle
  snapshot from its seed without changing owned copies. The scripted test pilot
  reads its own synthetic AI moves; this is functional coverage, not a human
  difficulty study or a change to production AI information access.
- Review found and fixed a loaner retry that reset the preparation route and an
  empty landscape AA sidebar. Both engines pass the subsequent focused landscape
  run, including an actual loaner defeat/retry (six groups/191 geometry checks).
  Desktop, phone and landscape screenshots were inspected for readable text and
  reachable controls. Build passes with **78 allowlisted public files**.

Final local evidence is ignored under `test-results/`: `expansion-unit-final.log`,
`expansion-python.log`, `expansion-existing-browser-summary.json`,
`expansion-profile-recovery-webkit.log`, `viewport-{chromium,webkit}.json`,
`expansion-{chromium,webkit}-full.json` and the later focused
`expansion-{chromium,webkit}.json` reports/screenshots. Early harness failures
remain in their logs; the successful final reports supersede them.
Physical mobile devices, long-term human balance and a coordinated hosted
Worker/schema/static release remain separate work. See
[the implemented design and tuning probe](CAMPAIGN-AND-EVENTS.md).

## Viewport game navigation · 2026-09-22

Local development on `codex/game-lobby`. Destinations and dialogs now use named
modules and explicit list pages within the screen. No deployment, save-format
migration, economy/rule change or real player-profile mutation occurred.

- **388 Node tests and nine Python tests pass.** The Python run retains the
  existing harmless temporary HTTP 404 cleanup `ResourceWarning`. Controller
  tests cover measured capacity, exact-item anchoring, keyboard tabs, focus,
  teardown and pack-controller visibility ownership; pack tests retain newly
  revealed artwork on its page without changing the accepted receipt.
  `npm run build` succeeds with **73 allowlisted public files** plus metadata.
- All **14 existing Chrome scenario suites** pass individually on the updated
  navigation. WebKit additionally passes the WX-01 presentation, box and
  inheritance suites. Account scenarios use intercepted APIs; restore/delete
  confirmations must appear immediately and cancellation returns visible focus
  to the cloud module. No real email or hosted mutation is involved.
- The independent Chrome viewport matrix passes at **1440×900, 1280×720,
  390×844, 360×740, 360×640 and 844×390**. It visits every module and actual list
  page, checks active panels and document dimensions, hit-tests visible controls
  at a 44px minimum and verifies exact copy/receipt identities remain reachable.
  It completes real preparation, battles, round results, final rewards and a
  legacy three-card pack; saved 24-pack receipts expose all 72 exact UIDs without
  another grant or charge.
- WebKit passes the same six sizes. The initial run completed desktop, laptop
  and 390px flows; after fixing a native training-select width issue, separate
  strict runs pass 360×740, 360×640 (including both saved-state cases) and
  844×390. A focused training check also passes 390×844 and those three sizes.
  The archived initial report retains its genuine failure; the three final
  `viewport-webkit-{size}.json` reports record successful completion. No browser
  errors or active-content overflow remain in these final checks.
- Browsing preserves synthetic profile bytes and produces no journey writes.
  Additional 360×640 cases cover simultaneous pending battle/pack receipt and
  receipt-only preparation → edit deck → return. All **18 chapters** also fit
  with both pending actions present, including the longest story descriptions.
- Desktop, short-phone and landscape screenshots were reviewed for readable
  card identity, chapter text, receipt counts, persistent resource HUD and dock.
  Evidence remains in ignored `test-results/viewport-*.json`/screenshots and
  `scene-pending-chapters-report.json`; tests use isolated browser contexts.

Physical iOS/Android devices, on-screen keyboards and a hosted release remain
separate checks. [NAVIGATION.md](NAVIGATION.md#viewport-scenes--2026-09-22)
documents the transient controller and module/page integration.

## 西行 drop-rate design · 2026-09-22

The owner selected cosmetic 領契 before battle Leader mechanics. The proposal
now has 29 printings of 16 identities: four planned LAA portraits supplement the
previous 25-print art study. [WX01-DROP-RATES.md](WX01-DROP-RATES.md) records the
official-source scope, natural rates, twelve-pack dry protection, god-pack
composition, per-print frequencies, earned choice route and capacity gates.

- **246 Node tests pass**, including nine new analytical-model tests. The nine
  targeted cases also pass after final BASE-label and input-validation edits.
  Exact outcome enumeration verifies probability mass, three-card contents,
  the rarity floor, all 29 reachable prints and unique god-pack characters.
  Tests independently check counter transitions, rare-result preservation,
  Markov stationary equations, known god-pack marginals and quantile boundaries.
- A **1,000,000-pack simulation**, seed `20260922`, passes 38 comparisons with
  the analytical model. It records 492 god packs; that observation is consistent
  with the proposed 0.05%, not a claim that every million openings contain 500.
  Monte Carlo tolerances explicitly allow dependence from the dry counter;
  they are conservative smoke checks, not exact confidence intervals. Exact
  enumeration/renewal calculations supply the reported probabilities.
- An independent read-only review agrees on protected rates, per-print god
  biases, character-distribution changes and rare-event waits. The live economy
  was inspected through source and pure synthetic calls: no player save or
  account was read or changed. The draft records the daily 80-coin rebate and
  the 2,000-copy/512-KiB backup limits, including vault copies.
- All analytical data remain under `tools/` and `tests/`; no game imports,
  existing pack rules, production allowlist, atelier behavior, save fields,
  service settings or schema changed. No new artwork or public deployment.
  Browser/Python reruns were unnecessary for this documentation/offline-tool pass.

Evidence: ignored `test-results/wx01-node-tests.log` and
`test-results/wx01-drop-analysis.json`; reproduce with `npm run analyze:wx01 -- --json`.
The model uses checklist IDs, not production engine IDs. New character balance,
LAA artwork, runtime grants, compatible counters/印/storage, portrait selection
and resumable issuance remain unimplemented. The existing atelier still shows
fixed demonstration cards and no real probabilities or player grants.

## 西行 collectible frames and art study · 2026-09-22

Local development on `codex/game-lobby`; the owner selected 西遊記 as the first
booster series. Existing cards now show their current collection rarity through
bronze, silver-jade or gold framing. There are still **24 playable characters
and two playable packs**. No rule, price, probability, profile schema, account,
database or real player save changed. No deployment occurred.

- **237 Node tests and nine Python tests pass.** Production-build fixtures
  explicitly include unapproved atelier/art files and verify their exclusion;
  the loopback server test covers the allowlisted local preview and no-store
  responses while retaining private-file and symlink protections.
- `npm run build` succeeds with **33 public runtime files**. The six files in
  `hosting/preview-assets.json` are available only through the local Python
  server and do not enter the production artifact.
- The core gameplay, backpack and battle-presentation Chrome suites pass with
  the live frames. The battle suite retains real-time phase coverage (about
  1.1 seconds to completion); its mobile keyboard/geometry case now pauses the
  test clock so automatic completion cannot move focus before Enter is sent.
  All six battle groups and eight footer geometry/hit checks pass without errors.
  Screenshots of the mobile backpack and battle cards were visually reviewed
  for legible names, stats, rarity marks and faction labels.
- `npm run test:atelier` passes in isolated **Chrome and WebKit 26.6**, with nine
  check groups per engine at **360px, 390px and 1440px**. All four Wukong treatments
  retain five stars, power 7, damage 6 and `stopAbility`. Checks cover distinct
  rarity frames, keyboard selection, manual/all reveals, fixed INK/TR choice,
  replay, opening skip, synthetic pagehide, reduced motion and focus recovery.
- Synthetic local/session save canaries remain unchanged, with no storage
  method writes or cookies. Request guards detect no API calls, external
  requests or mutation requests. Both engines report zero console/page errors
  and failed assets. Every owned test browser was closed.
- Three original **1024×1536** Wukong art studies total about **9.2 MiB**.
  [ART-EXPANSION.md](ART-EXPANSION.md) records the exact built-in imagegen prompts
  and project asset paths. Frames and readable rules are HTML/CSS; no image
  carries baked-in card text. Decoded-art screenshots were reviewed on both
  desktop and mobile viewport layouts.

Evidence: ignored `test-results/atelier-{chromium,webkit}-smoke.json` and
`atelier-{chromium,webkit}-{ink,treasure,demo}-{360,1440}.png`. This is isolated
WebKit evidence, not a new test of the owner's native Safari 18.6 session or a
physical iPhone/Android. Art compression/loading budgets, character balance,
owned-print compatibility and real booster distribution remain future work in
the [WX-01 set plan](EXPANSION-WX01.md). The atelier is a fixed-content visual
demonstration with no currency cost, RNG, ownership grant or pull-rate claim.

## Local Safari preview recovery · 2026-09-22

Native **Safari 18.6** was observed showing only the background at
`http://127.0.0.1:4177/`. **Command–Option–R**, Safari's hard reload, immediately
restored the lobby at that same origin. The visible interface showed the existing
Lv.4 journey, all six original realms cleared and the existing deck. The earlier
Command–Shift–R guidance was Chrome's shortcut, not Safari's. Recovery required
no save reset, migration or application-code change. The exact cached-module
failure was not observed; the hard reload resolving the blank screen is confirmed.

All 32 public files returned 200 with current checkout bytes and correct module
MIME types. Isolated fresh Chrome passed the core gameplay and story suites;
an isolated **WebKit 26.6** probe also loaded the lobby and four-world atlas.
These fresh contexts have separate saves from the owner's Safari. Actual native
Safari map navigation was not verified in this incident check.

The development server now sends `Cache-Control: no-store` and current bytes
instead of modification-time 304 responses. Restarted on the same loopback port;
live conditional requests return 200/no-store. Nine Python tests pass, including
cache-response coverage and the existing private-file/symlink denial checks.
The story suite's eight groups also pass after restart, with no browser errors.
The owner's progress was checked only through the visible Safari interface;
browser storage and save contents were not manually read, exported or cleared.
No public deployment occurred. Chrome and Safari keep separate browser-local
journeys, so a fresh Chrome journey does not mean Safari's progress was reset.

## Story volumes and quests · 2026-09-22

Local development on `codex/game-lobby`, following the resource/clash pass.
The owner chose maps/quests now and deferred online PvP/ranked. No deployment,
real account mutation, email or database migration occurred.

- **237 Node tests and eight Python tests pass.** Eleven new weekly tests cover
  London Monday/DST/year boundaries, backward clocks, zero-initialization of old
  saves, once-only counters/claims, pending cards and old/new cloud snapshots.
  Six story tests cover unchanged original nodes/rewards, legal themed decks,
  branch prerequisites, interleaved clears, independent first-clear/cache rewards,
  exact-copy progression and backup round trips.
- All **nine Chrome suites** pass on loopback: the eight existing suites plus
  `tools/stories-smoke.mjs`. Its eight groups include real wins in each new map,
  same-volume next/retry/final-chapter boundaries, repeated first clear, accepted
  result reload, daily and all three weekly claims, and explicit fixture-backed
  old/new backup restore/upload. No external requests or browser errors were
  reported; test browsers were closed.
- A same-tab regression preserves a Westward battle, browses White Snake,
  resumes and finishes the battle, then verifies result-map returns to Westward.
  The fix restores the encounter's selected node on expedition resume.
- **360px, 390px and 1440px** screenshots cover all volumes, quest tabs, mode hub,
  lobby and preparation without horizontal overflow. Actual preparation close
  buttons are at least 44px and clickable above the artwork. Quest tabs support
  ArrowLeft/Right and Home/End with roving focus. The new suite records 22 images;
  an independent visual pass records 27 layouts plus the locked-story lobby.
- Fresh players can inspect every map; a locked-volume lobby opens Mist Gate
  preparation without charging or starting a match. Browse/tab/preparation
  cancellation preserves gameplay state. AI arena/practice are playable; PvP
  and ranked remain noninteractive and explicitly unopened.
- `npm run build` succeeds with **32 allowlisted assets**. The release test now
  enumerates actual files in nested asset directories, retaining exact allowlist
  and byte-hash assertions. Three generated maps are 1536×1024 PNGs, about
  10.1 MiB total, with prompts/provenance in [ART-STORIES.md](ART-STORIES.md).

Evidence: ignored `test-results/stories-smoke.json`, `stories-*.png` and
`stories-visual-*.png`. Full narrative playtesting, economy tuning, physical
iPhone/Android behaviour and compressed-art loading measurements remain open.
Updated client/Worker validation must ship together in a future authorized
release; these local tests do not establish hosted acceptance of new snapshots.
See [implementation and planned online modes](STORIES-AND-MODES.md).

## Life, pills and battle transitions · 2026-09-22

The newer story/quest expansion above supersedes this pass's test/asset counts.

Local follow-up on `codex/game-lobby`; not a deployment or a physical-device test.

- **220 Node tests and eight Python tests pass.** Nine resource-presentation
  tests use accepted engine results to cover costs including Fury, zero bids,
  overkill, capped/suppressed healing and refunds, invalid data and static reload.
  The controller suite now has 17 tests, including phase callbacks and immediate
  completion/cancellation without stale paints or cues. The existing Python
  temporary-404 cleanup warning remains harmless.
- `npm run build` succeeds with **27 allowlisted runtime assets** plus metadata.
  No dependency, binary art, rule, account or schema change accompanies this work.
- All **eight Chrome browser suites** pass against `127.0.0.1:4177`: smoke,
  journey, classics, backpack, account, navigation, immersion and the new
  `tools/battle-presentation-smoke.mjs`. Account tests intercept fixture APIs;
  no real email, account mutation or public deployment is involved.
- The new suite checks own bid/Fury capsule previews against unchanged public
  reserves. Otherwise identical encounters with different hidden opponent bids
  and Fury render the same opponent HUD. The precommitted AI save is unchanged
  by the player's preview controls.
- Observed resource frames follow sealed → bids → impact → recovery → complete.
  A capped fixture's player moves from 11 HP/12 pills to 11/4, then 12/4;
  the opponent goes from 12/11 to 7/11, then 7/12. Other fixtures cover uncapped
  healing/refunds, zero reserve, Fury and overkill. The UI uses actual capped HP
  loss, while the card's damage badge retains the accepted hit value.
- Normal, fast, skipped and reduced-motion runs retain identical accepted
  results and saved totals. Early Next cancels the old reveal, unfinished-round
  reload shows final resources without replay, and completed-match reload cannot
  pay twice. Synthetic pagehide/pageshow completes presentation and preserves
  saves; this does not certify native phone background behaviour.
- Screenshots and measurements cover **1440px**, **360px** and **390px**, with
  no horizontal overflow or browser errors. Phone HUD numbers are 25px, compact
  result numbers 21–23px, and pill ± buttons are 44×44px. Portrait battles still
  scroll vertically; a compact battle-table redesign remains a separate follow-up.
  Resource captions are 10px and span the panel; the result footer keeps its
  controls in view while the full explanation scrolls underneath.
- Normal completion measured **1101–1103 ms from the first sealed frame** in
  the recorded run. The configured phases are 100/390/720/1100 ms. These are
  local observations, not a physical-phone performance guarantee.

Ignored evidence is recorded in `test-results/battle-presentation-smoke.json`,
`battle-presentation-{preview,clash}-{desktop,360,390}.png` and the updated
immersion results. Owned test browsers were closed. Physical iOS/Android checks,
audible recovery-cue tuning and human repeat-play pacing remain open; see
[scope and next additions](IMMERSION.md#life-pills-and-battle-transitions--2026-09-22).

## Mist Gate immersion · 2026-09-22

Local development on `codex/game-lobby`, following the navigation slice. This is
browser/source evidence, not a public deployment or physical-phone test. The
counts, timing and mode scope below describe that earlier pass; the shared
resource/clash follow-up above supersedes them.

- **206 Node tests pass**, including 12 new presentation-controller tests.
  Coverage includes normalized/preference-only writes, blocked storage, cancelled
  and replaced reveals, focus after skip, system/in-game reduced motion,
  gesture-only audio setup, lifecycle cleanup and delayed resume races. Audio
  checks establish a 140 ms onset and zero-jump loop endpoints at 44.1/48 kHz;
  they do not establish audible quality.
- **Eight Python tests pass.** The existing temporary HTTP 404 cleanup
  `ResourceWarning` remains harmless. `npm run build` succeeds with **24
  allowlisted runtime assets** plus metadata; no dependency or binary-art change.
- All seven headless Chrome scripts pass against `127.0.0.1:4177`: smoke,
  journey, classics, backpack, account, navigation and the new
  `tools/immersion-smoke.mjs`. Account checks use intercepted fixtures; no real
  email, hosted service mutation, schema change or deployment occurred.
- The new suite compares full accepted round snapshots, final profiles and
  gameplay RNG call counts across normal, fast, system-reduced, manual-reduced,
  skipped and sound-enabled presentation. All six agree, including an early KO.
  Actual played UIDs gain the correct XP/level change; unplayed copies do not.
- Reloading an unfinished reveal retains its encounter ID, exact copies,
  HP/pills and committed result, then reaches the same settlement. Reloading
  after completion retains rewards/XP without another payment. A real loss
  exposes same-node retry; Jade Forest and practice keep ordinary presentation,
  and practice still grants no currency/card XP.
- Opening/closing preparation or settings leaves gameplay saves unchanged.
  Sound/mix/motion/pace persist independently. A throwing `localStorage` getter
  leaves the lobby and muted settings usable with the existing storage warning.
  Read-only result passports and settings restore the parent result's nonzero
  modal scroll and logical focus; Return/Escape do not pay or replay the result.
- Arrival, battle, complete reveals, rewards and passport returns have no
  horizontal overflow at **360px and 390px**. Visual review also covered
  **1440px desktop**, the arrival close button, actual loss/early-KO outcomes,
  all reveal phases and immediate reduced-motion readability. Portrait battle
  still scrolls vertically; a more compact layout is a recorded follow-up.
- The normal reveal finished about **796/806 ms after the initiating test click**
  in the recorded run, including automation overhead. Controller scheduling is
  100/390/760 ms. These observations are local evidence, not a device performance
  guarantee. Skipping and Next do not require waiting for an animation callback.

Ignored evidence: `test-results/immersion-smoke.json`, its `.log`,
`immersion-*.png`, `mist-visual-*.png` and `mist-node-tests.log`. Artwork decoding
was awaited before screenshots; no page errors were observed. Every owned test
browser was closed. Human onboarding/pacing playtests, audible sound tuning and
physical iPhone/Android lifecycle/performance remain open; see
[implemented scope and additions](IMMERSION.md).

## Account and private-backup evidence

- **The v0.5.0 release baseline passed: 172 Node tests and six Python tests.** Account coverage includes explicit upload/restore choices, identity changes and cancellation, stale local confirmations, cloud revision conflicts, immutable snapshot handling, logout, malformed provider responses, CSRF/content-type checks, bounded request bodies, rate-limit failure, missing/invalid sessions and upstream outages. Snapshot coverage includes canonical v3 data, duplicate IDs, pending battles, byte/card bounds, PostgreSQL-compatible Unicode and storage sizing. These are deterministic local checks, not live email tests.
- The account API uses the pinned Supabase SDK only on the server. Tests verify sanitized user responses, HttpOnly cookie attributes, absence of token-bearing JSON, refresh/error handling and avoiding unchanged-cookie rewrites on ordinary authenticated reads. Client tests verify that account identity changes invalidate in-flight work and that ordinary login does not upload or replace progress.
- The migration and rollback SQL suite passed on an isolated local PostgreSQL cluster. Checks establish private schema/table grants, enabled RLS, authenticated-only RPC grants, rejection of missing identity, account isolation, size bounds, stale revisions and deletion tombstones. The RPC ownership checks are exercised separately from RLS: elevated functions explicitly derive the actor from `auth.uid()`.
- The reusable `tools/test-backup-sql.sh` additionally raced genuinely independent database connections for first creation and subsequent update. Each race produced one commit and one revision conflict; the final harness expects `PT409`. Remote hosts, a non-fixture database and URL routing options were rejected by the harness. The local cluster was stopped and removed afterward. `supabase/tests/bootstrap.sql` is only a minimal Auth fixture for empty, disposable `mythseal_test` databases; it is never a hosted migration.
- **Hosted development database evidence:** the official CLI applied migration `20260921210000`, direct password authentication worked, and the hosted rollback suite passed at **2026-09-21 20:16:06 UTC**. Follow-up migration `20260921210100` was applied at **20:24:59 UTC**; the hosted rollback suite passed again with zero fixture users remaining. It returns permanent revision conflicts as `PT409`, avoiding PostgREST's retry behavior for serialization-failure `40001`. [Supabase RPC retry guidance](https://supabase.com/docs/guides/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b). See [CONNECTIONS.md](CONNECTIONS.md) for the hosted evidence scope.
- **Real Supabase adapter evidence, 20:25:35–20:25:41 UTC:** the local handler and real SDK verified a generated code without sending mail, read the account identity, saved/read a journey, returned immediate `PT409` conflicts, rejected unauthorized access, isolated two users and exercised deletion, stale recreation, valid recreation and logout clearing. A **2,000-card** fixture with **486,009 compact JSON bytes / 522,196 JSONB text bytes** saved and read successfully. Both disposable users and their backups were removed; zero remaining fixtures were confirmed. `tools/live-account-check.mjs` provides the repeatable check. This run used its **local handler mode against hosted Supabase**; it does not certify Cloudflare Worker CPU limits, hosted Worker behavior, mailbox delivery or a public browser session.
- **Hosted Auth configuration evidence:** at **20:18:39 UTC**, the site/redirect origin, email confirmation requirements, six-digit code length, 600-second expiry and 60-second resend interval were applied and read back. Custom template configuration had been rejected with HTTP 400 while the default sender was active. SMTP/templates were still pending at that time; the later configuration below supersedes that result.
- `tools/account-smoke.mjs` passed **nine browser flow groups** on the integrated app using fresh isolated Chrome contexts and intercepted fixture APIs: guest-save preservation; numeric-code UI without automatic uploads; explicit backup; confirmed restore and local recovery restoration; conflict review before another write; confirmed deletion and revision-preserving recreation; live battle preservation with upload/restore disabled; logout preserving local progress; and unavailable-email UI. The mobile group checked guest, long-email signed-in, backup and confirmation screens at **390 × 844**, with no document overflow. No page errors or failed static resources were observed. No external API or email was used.
- Six account screenshots are stored in ignored `test-results/account-*.png`; the mobile signed-in screenshot was also visually inspected. This browser evidence validates UI integration with mocked services, not cookies against a live Supabase session or physical mobile apps.
- The shared public allowlist contains 19 game assets. Server source, migrations, tests, credentials and private documents are excluded from both the built assets and local Python server. CI now includes a disposable PostgreSQL 17 service for the SQL harness alongside deterministic suites and Worker dry runs. Its configuration is not a claim that the corresponding remote CI job has passed.

**Deployed verification:** source `339e4f5` passed [CI](https://github.com/cambridgetcg/mythseal/actions/runs/35651299770), including the updated `PT409` parallel SQL races. Production asset/private-path checks, a full desktop battle and mobile interactions passed. Nine mocked account flow groups passed against deployed assets. Separately, real HTTPS requests through the Worker passed authenticated backup, isolation, conflict/tombstone/logout and 2,000-card checks at **20:32:27 UTC**, with zero synthetic users/backups remaining. These checks used injected sessions and sent no mail. See [hosting evidence](HOSTING.md).

The subsequent developer-connection update passed **12 targeted Node connection tests and eight Python helper/server tests**. Coverage includes strict Resend list parsing, diagnostic redaction, official endpoint/profile selection, inherited credential/config/Node-hook isolation and an interactive owner-login flow without output capture. Resend CLI OAuth and live domain-read access passed. These checks sent no email and did not deploy a new website version. Source `21320904d284520f69ad7e98310b0e0879b038bf` was pushed and its [complete CI workflow passed](https://github.com/cambridgetcg/mythseal/actions/runs/35655980180), with **177 Node tests and eight Python tests** confirmed from that run's logs.

**Sender configuration, 2026-09-21:** Resend verified `auth.mythseal.com` and all five DNS records at **21:15:31 UTC**. At **21:16:00.449 UTC**, setup passed project/domain identity guards, captured a dedicated domain-restricted `sending_access` key privately in an ignored mode-`0600` file and configured Supabase SMTP. All **16 non-secret settings** matched on readback, including port `465`, user `resend`, sender `Mythseal <login@auth.mythseal.com>`, both OTP templates, six-digit codes, 600-second expiry and a 60-second resend interval. Receiving enabled by the owner was preserved; no incoming-mail game feature was added. Setup/check tools sent no real email.

**Owner-reported mailbox evidence, 21:18:34.252 UTC:** the owner confirmed receiving the numeric code and logging in through `http://127.0.0.1:8791/`. This owner-initiated flow is separate from the earlier synthetic no-email checks. v0.5.1 deployed from `ea48558` at **21:24:31.875 UTC**, following [successful exact-source CI](https://github.com/cambridgetcg/mythseal/actions/runs/35656826179). Live checks matched 19 asset hashes and 13 private-path exclusions. At **21:24:47–21:24:50 UTC**, a generated six-digit code verified through the real HTTPS API; secure host cookies, enabled account, empty private journey, logout and return to guest passed. Cleanup found zero matching fixture users. This synthetic API check sent no email. A mailbox-delivered public-browser login and physical cross-device restoration remain separately unverified. [Account behavior and setup](ACCOUNTS.md).

## Previous v0.4.1 branding and hosting

- **110/110 Node tests passed**: the existing 107 gameplay tests plus three build/hosting boundary tests. No gameplay rules or storage namespaces changed during rebranding.
- The pinned Wrangler 4.136.1 preview passed the desktop/mobile smoke and hosting verification. Both production bundles passed dry runs; GitHub CI passed for deployed revision `ff89b9a2b7144c015bc902c67cc03c128448915f`.
- The production host passed a four-round desktop match, mobile-size interactions and deck persistence. All 15 public asset hashes, security headers/JavaScript MIME and nine private-path 404 responses were checked. The final release manifest and all three HTTP/www canonical redirects were also verified.
- New-domain DNS caches were still inconsistent: public `1.1.1.1` resolved both hostnames, while local resolution and a later Google query remained negative. Production HTTP/browser checks used a process-local edge-IP override with real hostname and normal TLS verification. No global resolver settings were changed.
- [HOSTING.md](HOSTING.md) records exact provider version IDs, manifest digest, CI runs, evidence boundaries and rollback. Browser screenshots and the edge verification receipt remain ignored under `test-results/`. These checks are not physical-device certification or a deployed backend test.
- A separate reviewer checked the public allowlist, symlink handling, redirect code, CSP and CI; no actionable source issue remained. Research documents distinguish current hosting from proposed backend, art, mobile and NFT infrastructure.

## Previous v0.4 private repository and release planning

- Repository preparation reran `npm test`: **107/107 passed**. JavaScript module syntax, Python server compilation and launcher shell syntax passed. Relative documentation links and the domain-research JSON were checked successfully.
- A bounded pre-upload inspection found no credential-pattern matches or player saves among source candidates. Test screenshots/runtime files remain ignored; environment files, signing material and local saves/backups are also excluded. Private machine-specific provenance paths were generalized while preserving prompts and asset records.
- Read-only review of README, roadmap, naming research and CI found no actionable issue. The roadmap describes future deliverables; no contracts, wallets, backend or mobile apps were implemented during repository preparation.
- `.github/workflows/ci.yml` adds separate remote unit/syntax verification using pinned official GitHub actions. Check its actual result in the repository's Actions history; the workflow configuration itself is not evidence of a completed CI run. It does not run browser smoke scripts or build native apps.
- The existing four browser suites passed for v0.4 as documented below. Repository preparation changed documentation and repository configuration, so those unchanged gameplay flows were not rerun solely for the upload.

## Backpack and individual cards

- **107 Node tests passed together with `npm test`**: 35 battle engine, 23 collection and 49 progression. No failures, skips or cancelled tests.
- Collection coverage includes stable unique copy IDs, legacy shared-rank migration, canonical reload without reminting, per-copy XP thresholds and caps, provenance, battle records, three saved decks, exact-copy selection, atomic rejection and ownership protection.
- Progression coverage verifies new copies start at Lv.1 beside an upgraded copy; manual/daily training changes only its selected UID; sale and buyback preserve the full original record with a fee; and battle XP follows the original pending copies even after a different deck becomes active. Only actually played cards receive XP; repeated settlement cannot grant it twice.
- Independent read-only review found a v2 migration edge: the old saved deck could differ from a pending match's hand. Migration now uses the matching legacy battle hand to retain its actual characters, without changing the currently saved deck. The old format did not store the full eight-card starting deck, so any remaining four protection entries are conservatively inferred from owned legal cards. Two new unit cases cover reconciliation, fallback, reload and single settlement.
- All three existing headless Chrome scripts passed after adaptation to v3: `tools/smoke.mjs`, `tools/journey-smoke.mjs` and `tools/classics-smoke.mjs`. They retain full-match, daily/pack/market, card acquisition, cultivation, deck, mobile, round-reveal resume and stale cross-tab abandonment coverage. The classics match additionally verifies XP and a battle record on the acquired exact UID.
- **The new `tools/backpack-smoke.mjs` also passed**, bringing browser coverage to four passing scripts. Its six groups exercise legacy copy migration; a pending v2 match resumed after a deck edit and settled through real UI moves; exact-copy upgrade and locking; sale confirmation/cancellation, reload while sold and exact-card buyback; three named decks with same-role copy replacement; and 390px card/deck/passport layouts. Both original v2 keys remain unchanged and settlement stays single-use after reload.
- The v2 browser migration fixture preserves the raw old profile key unchanged. Canonical v3 fixtures set instance XP rather than modifying derived role-level fields.
- Root visually inspected desktop backpack, three saved decks and the card passport, plus mobile backpack/daily/market screens. The UI keeps level and XP beside each copy and shows its UID in sale confirmation, training selection and battle XP results. A bounded render assertion confirmed an empty canonical collection does not crash the daily screen or mint replacement cards.
- All four browser suites observed no page exceptions, HTTP errors or document-level horizontal overflow at 1440px desktop and 390px mobile. Backpack checks additionally assert modal contents fit their container. JavaScript syntax checks passed for app, adventure and backpack templates. Screenshots remain in ignored `test-results/`.
- Migration writes `shanhai.profile.v3` and `shanhai.battle.v3`, retaining the old v2 keys. A pre-change source backup was made outside this repository; that archive is temporary local implementation evidence, not a cloud save.

## Previous v0.3 evidence

### Classical expansion

- **71 unit tests passed across the two suites**: 35 engine and 36 progression. New coverage includes unique identity across two portrait atlases, the 24-card catalogue, mixed-set faction resonance, classical character effects, legal high-star decks and actual AI combat; expansion migration, welcome gift idempotence, unowned-card protection, themed pack pools and daily classical stock.
- Independent read-only review of migration and ownership gates found no concrete issue. Previous profile values and pending battles remain whitelisted and preserved; unowned cards cannot be saved in decks, upgraded or trained.
- All three headless Chrome scripts passed on the expanded app: `tools/smoke.mjs`, `tools/journey-smoke.mjs` and `tools/classics-smoke.mjs`. Desktop viewport 1440px, mobile viewport 390px. No page/network errors or document-level horizontal overflow observed.
- The new classics suite verified old v2 progress survives migration, four welcome cards are added exactly once, 24 catalogue entries/16 owned cards, filtering by work/faction/set/ownership, locked inspection, the 24-star welcome preset and persistence, a guaranteed classics-only pack with a new acquisition, and a previously unowned NPC card purchased, cultivated and saved in the deck.
- A deterministic browser fixture drew the newly acquired 武松 into an expedition. Real UI moves completed all four rounds, displayed his upgraded power and ability, and settled the encounter once. This verifies integration, not full balance tuning.
- Existing journey regression cases passed again: resume from round reveal, accurate reward and map unlock, arena normalization, preserve uncommitted controls, and stale cross-tab abandonment protection.
- Built-in image generation produced `assets/classics.png` at 1254 × 1254, copied unchanged from its original output. All 12 positions were inspected for recognizable subjects and grid correspondence. Browser checks verified original/new atlas paths; root inspected desktop catalogue and mobile themed shop; the browser-test agent inspected home, mobile gallery and Huangdi details. Screenshots are in ignored `test-results/classics-*.png`.
- Original art, original 12-card stats, starting deck and existing gameplay rules remain unchanged. Historical/mythic inspiration is documented in `CHARACTERS.md` and `CLASSICAL-SOURCES.md`; art prompt and provenance are in `ART-CLASSICS.md`.

## Previous v0.2 evidence

Local prototype checks only. No public deployment or multiplayer server.

- **58 Node tests passed**: 29 engine tests and 29 progression tests. Engine coverage includes 100 seeded full matches, move/deck legality, hidden-information AI, effects, tie breakers, early KO, draw, immutable inputs, expedition cultivation and normalized arena/practice stats. Progression coverage includes migration, London midnight/DST and clock rollback, daily claims, pack guarantee/invalid RNG, atomic failure, finite NPC stock/no round-trip profit, last-copy protection, upgrade caps, sequential map unlocks, first/daily rewards, single-use settlement, arena chest and abandonment.
- Independent progression review found no concrete reward, stock, arbitrage or transaction mutation bug. UI integration mismatches (hero-level type and reward labels) were corrected.
- `tools/smoke.mjs` passed in headless Chrome at **1440 × 1000** and **390 × 844**. Includes original home/rules/collection, filtering, deck validation and saved reload, keyboard controls/focus, enemy inspection, pills/Fury, complete four-round match and stats, mobile selection/reveal and leave flow.
- `tools/journey-smoke.mjs` passed through actual UI. Includes v1 migration; login and half-price training claims and reload; pack cost, three-card inventory and guarantee; NPC purchase/sale and last-copy protection; pack task claim; arena/practice paths and abandonment.
- The journey test seeded level-five cards and deterministic randomness in an isolated browser test profile to obtain a repeatable expedition victory. Actual UI moves resolved the match in two rounds. It reloaded during the first round's reveal and resumed the same state, then verified exact first-clear/daily-cache payout, next-map unlock and no duplicate award after another reload. This is functional coverage, not evidence of balanced difficulty.
- The same browser test verified that upgraded collection cards use base stats in an actual arena match and that ladder settlement persists.
- Final app review found and fixed two persistence issues: keep-and-leave omitted uncommitted card/pill/Fury settings, and an old abandonment dialog could discard another tab's newer battle. The journey suite was rerun with regressions for both: choices survived resume and reload; a stale confirmation left the newer profile and snapshot unchanged. Snapshot deletion now happens within the serialized profile transaction.
- No page exceptions, HTTP error responses or document-level horizontal overflow were observed in either final browser suite.
- Root visually inspected the updated desktop map and market, daily screen at 390px, and pack reveal at 390px. The browser-test agent separately inspected desktop map plus mobile market and pack. Map pins were aligned with generated landmarks. Eleven journey screenshots plus the original smoke screenshots remain in ignored `test-results/`.
- JavaScript syntax checks passed for app and adventure templates. The existing Python loopback server served all browser tests. Launcher shell/Python checks were completed in v0.1; launcher code was unchanged in v0.2. Finder double-click behavior itself was not automated.

Storage is local to the browser origin. Web Locks serialize profile transactions where supported; reward settlement consumes a pending encounter ID. This does not provide server-authoritative anti-cheat or a synchronized multiplayer battle. Keep active battles in one tab. Clearing browser data or switching ports/browsers changes available saves.

Not claimed: optimal/balanced AI, extensive economy tuning, exact historical fidelity, extensive cross-browser coverage, live hosting, online player trading or full accessibility certification.
# Toolkit portability follow-up · 2026-09-21

[TOOLKIT.md](TOOLKIT.md#local-verification) records 194 passing Node tests, eight
Python tests, all five browser suites against local Wrangler, isolated PostgreSQL
backup checks, the local contract fixture and bundle dry runs. These are local
results on the toolkit branch, separate from the historical CI/hosted results
above. The September 22 follow-up adds a preview-binding regression for lone CR
and Unicode line separators and portable browser screenshot paths. No real email,
hosted data changes or deployment occurred in this pass.

## Game lobby and navigation · 2026-09-22

Local development evidence on `codex/game-lobby`; not a hosted release.

- **194 Node tests and eight Python tests passed.** The Python run retained the
  existing harmless temporary HTTP 404 cleanup `ResourceWarning` while passing.
  Public build succeeded with **21 allowlisted runtime assets** plus metadata.
- All six headless Chrome scripts passed against the current-source loopback
  server at `127.0.0.1:4177`: smoke, journey, classics, backpack, account and the
  new navigation suite. Account APIs were intercepted fixtures; no real email,
  hosted account mutation, schema change or deployment was performed.
- Preparation/cancel preserves profile and battle snapshot bytes. Editing an
  exact duplicate copy and returning preserves the chosen location, and only
  explicit Start freezes the active deck's UIDs into a pending encounter.
- Leaving, editing the future active deck, resuming and reloading preserves the
  original encounter ID, captured copies and pending battle snapshot. Existing
  chosen-card/bid/Fury, reveal recovery and stale-tab abandon checks still pass.
- Real UI wins lead to the next unlocked node; losses return through deck
  preparation to the same node. Winning at the final node offers a revisit.
  Preparation, deck detours and reload do not settle or award a completed match
  twice. Draws use the same retry branch as losses; no new browser draw fixture
  was added.
- Filtered owned-card and codex details restore nonzero scroll and keyboard
  focus. An empty unsaved deck draft survives tab/codex detours and the active
  cards dock button. Claiming a daily reward keeps focus in the quest panel;
  subsequent Tab navigation remains contained there.
- At 360px and 390px, all five labelled dock controls remain visible with at
  least 44px tap targets. All destinations, deck editor, catalogue, quest and
  preparation panels fit without horizontal overflow or browser errors.
- Root visually inspected original-art lobby, preparation and quests on phone
  and desktop. The UI reviewer additionally inspected cards and 768px layout;
  toast messages clear the dock. Screenshots are ignored local artifacts under
  `test-results/navigation-ui-*`. Test-owned browser processes were closed.

Behavior and scope are recorded in [NAVIGATION.md](NAVIGATION.md). Physical-device
testing, native/browser-history integration and hosted release checks remain
separate from this local UI slice.
