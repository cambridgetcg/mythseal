# iOS first flight · branch `ios/first-flight`

Status: `record · 2026-10-20`. Pushed as draft PR #17 and merged into `main` with
a merge commit on 2026-10-20. Xcode Cloud built and signed it (build 3), App
Store Connect processed it for internal TestFlight, and it runs on the owner's
iPhone. Nothing was deployed to the website and nothing was submitted for
review; the Google Play side is untouched.

This branch brings open PR #13 (`mobile/cloud-pipeline`) up to `main` with a
merge commit and fixes what stood between it and a first TestFlight build under
the owner's 2026-10-20 decisions: **Mindicraft Limited** (company 13782045, an
organization team; Team ID `ZXUWDK4J3C`) publishes on the App Store, and
release builds run in the cloud (**Xcode Cloud** first, the GitHub Actions
workflow as backup), with a local Xcode used only for the simulator. The
pipeline's shared templates and checks live in orchard, a separate public
repository (local at `~/orchard`, to become `cambridgetcg/orchard`); this
repository keeps its own app, its own `ios/` project and its own decisions.

## The ladder

Every row names the highest rung its change has actually reached. A lower rung
never stands in for a higher one.

| Rung | What it proves |
| --- | --- |
| `web` | the web build runs and the bundle is self-contained (Node tests, build, headless browser smokes) |
| `native-project` | the iOS project conforms: plist keys, deployment target, device family, privacy manifest, `ci_scripts` |
| `simulator` | the app launches in an iOS Simulator (needs Xcode) |
| `device` | it runs on a physical iPhone |
| `signed-archive` | Apple's signing accepted a build (Xcode Cloud or the Actions backup) |
| `testflight-internal` | App Store Connect processed the build for internal testers |
| `testflight-external` | Beta App Review accepted the build for external TestFlight testers |
| `review` | App Review accepted it (for the App Store) |

The rungs and their wording are orchard's (`DESIGN.md` §1), so a rung means the
same thing in both repositories. orchard added `testflight-external` on
2026-10-20 for Beta App Review, so `review` only ever means App Review for the
store.

**Device reached (2026-10-20).** App Store Connect processed 0.5.1 (3) to
Ready to Test (internal, no export-compliance question, thanks to
`ITSAppUsesNonExemptEncryption = NO`). The owner installed it through TestFlight
on their iPhone (group "Mindicraft internal") and it runs. A TestFlight tester is
bound to one Apple Account, so the owner's personal account was added to the
team as its own App Store Connect user rather than accepting the team
account's invitation.

**Signed-archive reached (2026-10-20).** Xcode Cloud build 3 of `bc7252e`
(workflow "Internal TestFlight Build", Xcode 27.1 27A9275, macOS 27.0.1) ran
`ci_post_clone.sh` (Node 24.22.0 from Homebrew, `npm ci`, 667/667 tests, the
store build, the `MARKETING_VERSION` stamp, `cap sync`), resolved
`capacitor-swift-pm` 8.5.3 and `ion-ios-filesystem` 2.0.1 from the committed
`Package.resolved`, archived `Mythseal.app`, and exported it for App Store
distribution with Apple's cloud signing. Version 0.5.1 (3) went to App Store
Connect. The ad-hoc and development exports failed (exit 70), as they do on a
team with no registered devices; they are not used. Build 2 failed only because
a test still expected `npx cap` after the template change (fixed in `bc7252e`).
`testflight-internal` follows App Store Connect's processing, and the first
TestFlight install on an iPhone is also the first `device` evidence.

**This branch reaches `simulator` (2026-10-20, Xcode 27.1, iOS 27.0 Simulator,
iPhone 17).** `orchard sim mythseal` at `0cb207f` built, installed and launched
the app. On an earlier launch of the same build path (`f8a9bfd`) the Capacitor
console showed `WebView loaded`, WebKit logged `didFinishLoadForFrame` about two
seconds after launch, and the page made the mirror's first round trip through the
real Filesystem plugin (`readFile` of the missing copy rejected with
`OS-PLUG-FILE-0008`, then `writeFile` of `journey.v5.json.next`, `readdir`,
`rename`), leaving `Library/mythseal/journey.v5.json`, localStorage and IndexedDB
in the app's container, with no network request in the console. That proves the
page reaches native plugins through `window.Capacitor.Plugins` in a real WKWebView.
Not yet observed: any tap in the UI, the share sheet, a restore after cleared web
storage, or anything on a physical iPhone (`device`) or from Apple's signing
(`signed-archive`). The very first launch on a freshly booted simulator took more
than 30 seconds to finish loading; the second took about two.

## Changes, in commit order

| Step | Change | Why | Rung |
| --- | --- | --- | --- |
| 1 | Merge PR #13 with a two-parent merge commit; conflicts in `platform.mjs` (D2's file plus `isNativeShell`), `hosting/public-assets.json` (main's list plus PR #13's additions) and `docs/README.md` (both rows) | PR #13 predates D2 and D3; the release fence `7a7d03e` must stay an ancestor, which a squash or rebase would break | `web` (`npm test` 632/632) |
| 2 | Mindicraft Limited replaces Cambridge TCG Limited as publisher in `privacy.html`, the design spec, the runbook and the plan; the Play entity is "to be confirmed"; the keystore `-dname` leaves its entity open; `privacy.html` leaves the web allowlist and the rules dialog links a privacy page only once `PRIVACY_URL` names the deployed one | The owner's 2026-10-20 decision. The page has placeholders for facts nobody has recorded (registered office, ICO registration, contact email, effective date), so the next web deploy must not publish it; its old "stored only on your device" was wrong because device and iCloud backups include app data | `web` |
| 3 | The native guard moves to the choke points: in a native shell `app.mjs` creates `account-offline.mjs`'s inert controller (same methods, no request, no storage), `navigate()` refuses 旅程閣 whoever calls it, no session broadcast channel opens, and the lobby strips get `cloud: false` (no 雲端旅程, no 旅程閣, no cloud wording) | D2's `restore-offer-cloud` and `backup-prompt-cloud` called `account.init()` and `navigate('account')` directly, past PR #13's per-call-site checks. Node tests drive every controller method under fetch and storage spies (and show the real client does call `/api/v1/account` from the same path); `tools/native-smoke.mjs` clicks both D2 actions in a bridged page and fails if 旅程閣 opens (checked: it fails with the choke points removed and PR #13's checks left in) | `web` |
| 4 | The store build (`npm run build:native`) leaves out `account-client.mjs`, `account-ui.mjs` and `account.css`. `tools/build.mjs` swaps `app.mjs`'s two account imports for `account-offline.mjs` (which exports the same names, inert) and drops the stylesheet link from `index.html`; each edit must match exactly once, and the build stops if any shipped page, module or stylesheet still refers to a left-out file. `cloud-save.mjs` stays: despite its name it is the local journey's validator (profile store, local commands, file import) and makes no request. 88 files plus `release.json` | App Review 2.5.19 (2026-10-16) does not accept hidden or dormant features, so the account client, 旅程閣's markup and its styles are not shipped rather than shipped switched off (what still ships of 旅程閣's wiring, switched off, is under "What the store build still carries" below). A build-time swap leaves the website byte for byte as it is; a guarded dynamic import would have delayed every web start by a round trip and changed the load order D1 and D2 were tested on. Tests: the real sources' native bundle has no account file and every reference reachable from `index.html` resolves inside it; a missed edit or a stray reference stops the build; the native smoke checks no account file is requested and no request fails | `web` |
| 5 | Native save safety. `native-shell.mjs` (no imports, so the startup recovery can load it too) reaches the Filesystem and Share plugins through `window.Capacitor.Plugins` (see "How the page reaches the plugins" below). (a) `saveFile()` downloads on the web as before and, in the app, writes the file to the Cache directory and opens the share sheet; D2's export, the recovery-copy export and `bootstrap.mjs`'s startup recovery export all use it. (b) **旅程存檔**, a header button in 旅程閣's place, opens a dialog with D2's export, its strict import, the status (last export, the journey's copy) and the recovery copy's actions. (c) Every profile write is mirrored to `Library/mythseal/journey.v5.json` (written to `.next`, then renamed). When a launch finds no journey in web storage but a copy in Library, `restoreFromMirror` checks the copy as a file import is checked and restores it through `restoreLocalProfile`, the strict path every restore shares; a refused copy is set aside under `journey.v5.refused-<time>.json`; until that is decided the new journey's saves do not touch the copy. `@capacitor/filesystem` 8.1.5 and `@capacitor/share` 8.0.3 pinned exactly (both peer `@capacitor/core >=8.0.0`) | A Blob download does nothing in WKWebView, so D2's safety net was missing in the app exactly where it is needed; D2's export, import and status lived only in 旅程閣, which the app hides; Capacitor's storage guide says iOS may clear a WKWebView's localStorage and IndexedDB. Tests: `tests/native-save.test.mjs` drives a fake bridge (export bytes and paths, cancel, coalesced mirror writes, a cleared install restored through the strict lock with its recovery copy, a tampered copy refused and kept, an unmovable one left alone); `npm run test:native` does the same in a page in Chromium (Pixel 7) and WebKit (iPhone 15), including the import from 旅程存檔, and fails if the mirror's hold is removed | `web` |
| 6 | `@capacitor/{cli,core,ios,android}` 8.5.2 → 8.5.3, exact pins. `npx cap sync ios` ran without Xcode (Command Line Tools only, exit 0, files only) and rewrote `CapApp-SPM/Package.swift`: `capacitor-swift-pm` exact 8.5.3, `.iOS(.v16)`, the Filesystem and Share packages. `IPHONEOS_DEPLOYMENT_TARGET` 16.0 (project and App target, Debug and Release; the CLI reads the first one for `Package.swift`), `TARGETED_DEVICE_FAMILY` 1, portrait only (the `~ipad` list removed), `ITSAppUsesNonExemptEncryption` false, `UIRequiredDeviceCapabilities` arm64 (was armv7), development region and only localization zh-Hant, and `ios/App/App/PrivacyInfo.xcprivacy` in the App target's Resources phase. The UIScene life cycle PR #13 set up (`SceneDelegate`, `UIApplicationSceneManifest`) is unchanged. `plutil -lint` passes on the project, `Info.plist` and the manifest; the project stays in the classic `project.pbxproj` format | Web Locks need iOS 15.4 and Capacitor 9 needs 16. iPad layouts and landscape below 701 px are unchecked or open (RELEASE-NEXT §12 items 17–18). The game uses only the OS's HTTPS and `crypto.randomUUID` (an identifier, not encryption), no WebCrypto. The UI ships Traditional Chinese only, so system sheets inside the app follow it. The manifest declares no tracking and no collected data, plus `NSPrivacyAccessedAPICategoryFileTimestamp` / `C617.1`: neither `@capacitor/filesystem` 8.1.5, `@capacitor/share` 8.0.3 nor `ion-ios-filesystem` 2.0.1 ships a manifest, the Filesystem plugin's `stat` reads creation and modification dates, and its README asks the app to declare exactly this; Capacitor's own xcframeworks carry theirs. Static checks in `tests/native-projects.test.mjs` (text, since CI runs on Linux) | `native-project` |
| 7 | `ios/App/ci_scripts/ci_post_clone.sh`, rendered from orchard's `templates/xcode-cloud/ci_post_clone.sh` (app Mythseal, `com.mythseal.game`, Node 24, `npm ci`, `npm test`, `npm run build:native`, project `ios/App/App.xcodeproj`) with the release fence `git merge-base --is-ancestor 7a7d03e HEAD` as its preflight; committed mode 100755; `sh -n` clean. It unshallows the clone, installs Node with Homebrew, tests, builds the store bundle, stamps `MARKETING_VERSION` from `package.json` and runs `npx cap sync ios` | Xcode Cloud is the primary release route: Apple signs in the cloud, so no key or certificate reaches a runner and the script holds no secret. A build that has lost the fence (a squash or rebase of the release history) stops before anything is built. Not run: it needs Xcode Cloud (and `brew install` is not something to run on this Mac) | `native-project` |
| 8 | `.github/workflows/mobile.yml`, now the backup route: both jobs check out full history (`fetch-depth: 0`) and run `git merge-base --is-ancestor 7a7d03e HEAD` before anything else; the iOS job pins `DEVELOPER_DIR=/Applications/Xcode_26.6.app/Contents/Developer` at job level and fails unless `xcodebuild -version` says `Xcode 26.6`, replacing the "major ≥ 26" check. SHA-pinned actions, step-scoped secrets, triggers and everything else are unchanged | The release fence is the repository's rule for any release build. The runner image's default Xcode moves when GitHub updates it, so the same commit could build against a different SDK on two runs; a pinned path, asserted, makes that a deliberate edit (26.6 is the macos-26 image's default, image 20261013, per the research). GitHub runs `workflow_dispatch` only when the workflow file is on the default branch, so before this merges the only trigger is a `mobile-v*` tag, which uploads | `native-project` (not run: no Actions run, budget state unknown) |
| 9 | Documents: [MOBILE-RELEASE](MOBILE-RELEASE.md) (a dated first-flight note, the D2 seam's native adapter, the Apple entity decided), the [runbook](MOBILE-PUBLISHING-RUNBOOK.md) (hybrid route: Xcode Cloud setup and release first, the Actions workflow as backup and for Android; checklist items for 2.5.19 and saves), the [field notes](MOBILE-FIELD-NOTES.md) (a dated Stage 0 entry), the design spec's route amendment, the [docs index](README.md) rows and this record | Keep the publishing flow honest for the next app: which route builds a release, who publishes, what the app ships, and what nothing has proved yet | — |
| 10 | Verification on the final tree ([VALIDATION](VALIDATION.md#ios-first-flight--2026-10-20)): `npm test` 657/657; the native build (89 files, no account file); the release preflight with dummy values; `cap sync ios` without Xcode; `sh -n`; `plutil -lint`; the fence; `test:native` in Chromium and WebKit (9 groups each, now with Back closing 旅程存檔); and, on the website, `test:saves`, the account smoke and `test:back` in their engines | To show what this branch has and has not proved | `native-project` reached; `simulator` and above not attempted |
| 11 | Review fix: a copy saved while a battle or a 火焰山 run was open comes back settled. `restoreFromMirror` alone (the file import stays strict) settles a copy refused only as unfinished the way 放棄此局 does, at the copy's own day: `abandonActivity` when a run is set (its battle open or waiting at a supply stop), `abandonBattle` otherwise. The copy as saved must first be canonical at that day, and the settled text then goes through the unchanged `checkJourneyText` and the strict restore; anything that still fails sets the original text aside. The launch toast says what was given up, in the game's own words (未完對局已放棄，不會獲得對局獎勵; 火焰山三連戰已放下，所得獎勵已保留) | The copy follows every save, and 保留並離開 can leave a battle open for days, so the most likely copy after iOS clears the web storage was one the check refused: the whole journey was set aside for a new one. The file import keeps D2's refusal of that state: the player chose when to export and can finish or give up the battle first, while nobody chose when the copy was taken. Tests: practice and arena battles, an activity in its battle and in its supply phase (banked coins and grant kept), and an edited unfinished copy refused as tampered with its original bytes kept | `web` |
| 12 | Review fix: the copy's hold survives a relaunch. `createMirrorHold` (`native-shell.mjs`) writes `mythseal.mirror.undecided` to localStorage before a fresh journey's first save, in the app (wherever the Filesystem plugin gives a mirror, whether or not a copy exists yet); the hold is `mirror && (fresh journey || marker present)`, and only a final decision (restored, set aside, or no copy) removes it, after the decided journey's copy write is queued. A copy refused but not movable (`kept`) keeps the marker, so it stays held on every later launch, each of which tries again; 旅程存檔 then says 保留著未能還原的舊副本，新的旅程暫不寫入, and a toast says so at launch. The first save still comes before `launchMirror` | The hold lived in memory. The first save stores the new journey before the decision, so a page that died in between (Capacitor reloads the page when the WebContent process ends) relaunched with a journey in storage, no hold, and wrote the new journey over the only copy; a `kept` copy was overwritten the same way on the next launch. Deciding before the first save is not an option: an empty store's `load()` is not deterministic (starter cards take the clock), so the restore's fingerprint would never match and a valid copy would be set aside. Tests: a launch that dies after the first save leaves the copy intact and the relaunch restores it; a `kept` copy stays untouched across relaunches until a launch can move it | `web` |
| 13 | Review fix: 旅程存檔 offers every copy a launch did not restore. The mirror lists what `setAside` left in its folder (`setAsideCopies`, the Filesystem plugin's `readdir`, newest first) and reads back only those names (`readSetAside`); the panel shows 匯出 <time> 另存的副本 for each, and 匯出保留中的副本 while a `kept` copy is held in place, through the share sheet like every export. The launch toasts point to 旅程存檔 | A refused copy was kept in Library, which the Files app cannot reach, with nothing in the app to get it out: from the player's side it was gone. Tests: listing, ordering, name-only reads, a bridge without `readdir`, and the panel markup; the native smoke exports a set-aside copy through the share sheet | `web` |
| 14 | Review fix: the store build checks the swap's names, and its command line is strict. After the edits, every name a shipped module imports from `account-offline.mjs` must be one it exports (`importedNames` / `exportedNames`, read from the text; a default or namespace import fails too), or `build:native` stops with the missing names. `tools/build.mjs` reads its arguments with `node:util` `parseArgs` (strict): `--target native` and `--target=native` both build the store bundle; a bare `--target`, an unknown option or a stray argument stops; an unknown name was already refused | A name app.mjs took from `account-ui.mjs` that the stand-in lacked passed every Node test and the build, then stopped the app at module linking, before the game loads (reproduced by the review). `--target=native` and a bare `--target` used to build the web bundle, account client included, without a word. Tests: a missing named, default and namespace import each stop the build and write nothing; the export reading agrees with Node on the real module; the argument cases, and the script itself refusing a bare `--target` | `web` |
| 15 | Review fix: two things the account files' removal took with them. 復原上次本機旅程's confirmation moves to `save-ui.mjs` (`recoveryConfirmMarkup({ cloud })`, the import dialog's pattern) and drops 雲端備份不會改變 in the app; the website's text is byte for byte the same. `.account-message` and `.account-message.is-error`, which 出發前整備's deck warning also uses, move from `account.css` to the end of `backpack.css`, the stylesheet `index.html` loads just before `account.css`, so the website's cascade is unchanged and the app keeps the red warning box | The app told players about a cloud backup it does not have, after any file import (the one cloud sentence a store-app player could reach). Leaving `account.css` out also left the deck warning as plain text, so the reason 進入對局 is disabled was easy to miss: the build's guard checks file references, not the classes a shipped page still uses. Tests: both texts of the dialog; the real native bundle ships both rules in a stylesheet `index.html` reaches; the native smoke opens the dialog in the app | `web` |
| 16 | Verification after the review fixes (rows 11–15 and the documents after them): `npm test` 667/667; `npm run build:native` 89 files plus `release.json`, `account-offline.mjs` the only account file, no `account.css` link, and the build stopping on a scratch copy whose `app.mjs` takes a name `account-offline.mjs` lacks; `plutil -lint` on `Info.plist`, `PrivacyInfo.xcprivacy` and `project.pbxproj`; the fence; `test:native` in WebKit (iPhone 15) only, 11 groups, now with the set-aside copy exported, the recovery dialog read in the app and a copy saved mid-battle restored. 旅程存檔 lists the recovery copy before the copies a launch did not restore; the dialog pages its items, so on a short screen the last may sit on a later page | Chromium was not run this time; nothing ran in a WKWebView | `web` |

## How the page reaches the plugins

Read from `@capacitor/ios` 8.5.3's sources (its `JSExport.swift`, `CapacitorBridge.swift` and
`WebViewDelegationHandler.swift` are identical to 8.5.2's); not yet run in a WKWebView.
`CapacitorBridge.init` adds WKUserScripts at document start in this order: `window.Capacitor =
{ …, Plugins: {} }` (`JSExport.exportCapacitorGlobalJS`), then `native-bridge.js`, which keeps that
object (`const cap = win.Capacitor || {}`) and adds `isNativePlatform()` and `nativePromise()`, then,
for each plugin listed in the generated `capacitor.config.json` (`packageClassList`, written by
`cap sync`), `JSExport.exportJS`, which sets `window.Capacitor.Plugins[jsName]` to an object with
one function per native method calling `Capacitor.nativePromise(jsName, method, options)`. So the
game's un-bundled modules call `window.Capacitor.Plugins.Filesystem.writeFile({…})` directly and
nothing from `@capacitor/core` or the plugins' JS packages is vendored. Those npm packages are
still needed at build time: `cap sync` finds native plugins through `package.json` (devDependencies
included) and adds them to `CapApp-SPM/Package.swift`. An https link in the page opens Safari
(`WebViewDelegationHandler` hands any non-app top-level navigation to `UIApplication.open`). A
`blob:` download link takes that same path, which the system cannot open, and 8.5.3 has no
`WKDownload` handling, so a web-style download should do nothing in the app (inferred from the
source, not observed): that is why the export uses the share sheet.

## What the store build still carries of the account

Left out, as files: `account-client.mjs` (the only module that calls `/api`),
`account-ui.mjs` (旅程閣's markup) and `account.css`. `account-offline.mjs`
stands in for both modules with inert exports, and the build checks every name
it is asked for.

Still in the bundle, switched off: 旅程閣's wiring that lives in shared modules.
In `app.mjs`, the `account` page renderer, the `account-*` actions (upload,
restore, delete, log out), the sign-in form's submit handler (`requestCode`,
`verifyCode`), the session broadcast handler and the lobby strips'
`restore-offer-cloud` and `backup-prompt-cloud` handlers; in `save-ui.mjs`, the
website's cloud prompts (在旅程閣備份到雲端, 雲端旅程會先在旅程閣確認登入); in
`scene-adapters.mjs`, 旅程閣's scene with its 雲端旅程 module. None of it can
run: in a native shell the controller is `account-offline.mjs`'s (no request, no
storage, never calls back), `navigate()` refuses 旅程閣, the click handler drops
every `account*` action, no broadcast channel opens, and the lobby strips get
`cloud: false`; 旅程閣's sign-in form is never drawn (`accountMarkup` returns
nothing), so its submit handler has nothing to submit; and with no account
client in the bundle there is nothing that could make an account request. The
native smoke clicks the account routes, `account-retry`, `account-upload`,
`account-refresh` and both lobby actions, posts a session broadcast, and checks
that 旅程閣 never opens and that no request leaves the bundle.

Whether that meets 2.5.19 is a judgement, not a check. Apple's changelog calls
2.5.19 a clarification of its long-standing policy on hidden, dormant or
undocumented features, and its companion post aims it at apps that add, after
approval, features the reviewed build did not include. This code cannot be switched on by anything outside
the app: turning it on needs a new build, which goes through review. That is
this record's reading, not Apple's ruling. Removing the wiring too would mean
moving it out of `app.mjs`, `save-ui.mjs` and `scene-adapters.mjs` into the
account modules so the same swap drops it, a refactor across files other hands
are also editing, so it was not done here.

## Open for the owner

- **Privacy page.** Approve the wording of `privacy.html`, fill each
  `待確認 / TO CONFIRM` (Mindicraft's registered office, its ICO registration,
  which the TaxSorted runbook lists as still to do, a privacy contact email and
  the effective date), then add `privacy.html` back to
  `hosting/public-assets.json`, deploy through [HOSTING](HOSTING.md), and set
  `PRIVACY_URL` in `app.mjs` to `https://mythseal.com/privacy.html`.
  `tests/privacy-page.test.mjs` refuses a served page that still has a
  placeholder, and a link to a page that is not served. The page names
  Mindicraft as controller for the website accounts too; confirm that is right.
- **Google Play entity.** Who holds the Play Console account is not recorded.
- **`Package.resolved`** (done 2026-10-20, `0cb207f`). Xcode Cloud does not resolve
  Swift packages by itself, so the resolved versions must be committed at
  `ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved`.
  Only Xcode can write it: open `ios/App/App.xcodeproj` and let it resolve, or
  run `xcodebuild -resolvePackageDependencies -project ios/App/App.xcodeproj`
  after `npm ci` and `npx cap sync ios`. It will pin the remote packages
  (`capacitor-swift-pm` 8.5.3, `ion-ios-filesystem` 2.0.1); the two plugins are
  local paths into `node_modules`. Regenerate and commit it after every
  Capacitor or plugin bump. `orchard doctor` reports it missing until then.
- **Team ID.** Done: the owner confirmed Mindicraft's Team ID `ZXUWDK4J3C` on
  2026-10-20. It is set as `DEVELOPMENT_TEAM` on the App target (Xcode Cloud's
  automatic signing needs the project's team to match) and in orchard's
  `orchard.json`. Set it as the `APPLE_TEAM_ID` variable only if the Actions
  backup is set up.
- **Who owns Mythseal.** The code, art and name sit in the `cambridgetcg`
  organization; nothing here records who owns them. If that is not Mindicraft
  Limited, Mindicraft needs a licence to publish them (App Review's
  intellectual-property rules, section 5.2). **Decided by the owner,
  2026-12-11** ([GAME-DESIGN-V070.md](GAME-DESIGN-V070.md#decided-by-the-owner-2026-12-11)
  Decision 41): "Mindicraft owns it (Recommended)". Mindicraft Limited owns
  Mythseal, by a short written assignment from whoever holds it now. **Not yet
  done:** the assignment is an owner action.
- **Marketing version.** `package.json` says 0.5.1, which Xcode Cloud will
  stamp as `MARKETING_VERSION`; the content is v0.6.0-era (RELEASE-NEXT §3).
  Decide whether the first TestFlight build carries 0.5.1 or waits for the
  0.6.0 bump. *Overtaken:* `package.json` now says 0.6.1, and the owner decided
  on 2026-12-11 (Decision 39) that one PR bumps it to 0.7.0 right before the
  first iOS release-candidate or TestFlight build.
- **A licence for a public repository.** The repository is public, and
  [AGENTS.md](../AGENTS.md) still says no open-source licence has been chosen.
- **Public or private?** GitHub lists `cambridgetcg/mythseal` as public,
  apparently since its creation on 2026-09-21. AGENTS.md and the README now
  state that fact and leave the intent to the owner. Other documents still
  describe it as private, and are left as they are until the owner decides:
  `CONTRIBUTING.md` (line 113), `ROADMAP.md` (line 3), `docs/HANDOVER.md`
  (lines 36, 43, 1369), `docs/BACKEND-STACK.md` (line 3), the pipeline spec's
  macOS-minutes note (§9, "10× on private repos") and
  `MOBILE-FIELD-NOTES.md`'s template; `tools/connections.mjs` reports
  `unexpected_visibility` for a public repository by design.
- **Build numbers on two routes.** Xcode Cloud numbers its builds from 1; the
  Actions backup uses its run number plus `MOBILE_BUILD_OFFSET` (`0` when unset;
  its current value was not read for this record). App Store Connect refuses a build number already used for the same
  version, so before the first iOS upload from the backup set the variable to
  a range Xcode Cloud will not reach, such as `100000`, and never lower it
  afterwards (it is Android's `versionCode` too). Runbook §1 and design spec
  §4.5.
- **Xcode on a Mac** (done 2026-10-20): Xcode 27.1 with the iOS 27.0 Simulator
  runtime. It unlocked `Package.resolved`, the simulator rung and the first Xcode
  Cloud workflow.
- **Still M5 work, not done here:** the Capacitor Back button wiring
  ([Back button in a native shell](MOBILE-RELEASE.md#back-button-in-a-native-shell--2026-10-12)),
  safe-area insets from a native shell, audio and lifecycle recovery, and the
  physical-phone checks.

## Not verified yet

- Run and observed: the app loads in a real WKWebView (Simulator), the page
  reaches the Filesystem plugin through `window.Capacitor.Plugins`, the first
  mirror write lands in `Library/mythseal/`, Xcode Cloud runs
  `ci_post_clone.sh` end to end and signs the archive, and the build installs
  and opens on an iPhone through TestFlight.
- Still not observed on a device: the share sheet, `<input type=file>` inside
  the app, the Library copy surviving whatever clears the WebView's storage,
  the restore at launch, and the physical-phone checklist (M5.1). Those were
  simulated with a fake bridge in desktop Chromium (Pixel 7) and Playwright's
  WebKit (iPhone 15).
- No GitHub Actions upload run (the backup route) has happened.
- The privacy page is a draft.

## Known limits of the native copy

- A copy saved while a battle or a 火焰山 run was open comes back with that
  battle given up (no reward for it) or that run set down (what it banked is
  kept), exactly as 放棄此局 would have settled it. The open battle itself
  cannot be resumed from the copy.
- A copy whose restore fails for a reason outside the copy itself (no Web
  Locks, a profile fence that refuses) is set aside like an invalid one, kept
  byte for byte in the app's Library. It is not restored automatically on a
  later launch; 旅程存檔 offers it as a file (匯出…另存的副本), and a sound copy
  comes back through 匯入旅程備份. A copy set aside because it is itself
  invalid can be exported the same way, for support, but no import accepts it.
- Set-aside copies are never deleted by the app; they accumulate (one per
  refused launch) until the app is deleted.
- A copy the launch could neither restore nor move aside stays held: the game
  keeps playing the new journey in web storage only, and the copy is not
  updated until a later launch decides. Export the new journey meanwhile.
- A copy that cannot be read is treated as no copy: the launch decides 'none'
  and the new journey's saves replace it. iOS reports a missing file with its
  own error code (`OS-PLUG-FILE-0008`), so a later change could tell a missing
  copy from an unreadable one, once that is observed in a WKWebView.
- The copy follows each save asynchronously, so a crash right after a save can
  leave it one save behind localStorage.
- The copy lives in the app's container: deleting the app deletes it. Only an
  exported file or a device backup survives that.
- A completed share sheet is recorded as an export, never as a backup: iOS
  reports that an activity finished, not where the file went.

## Other hands

The `n2/landscape-short-phones` and `r1/astra-review-fixes` worktrees (other
contributors', based on `998b614`, left untouched) edit `app.mjs`, `styles.css`
and `docs/README.md`. This branch edits `app.mjs` (the account controller,
`navigate`, the lobby strips, the export, the header, the rules link, the
recovery export and the launch), `save-ui.mjs`, `saves.css`, `platform.mjs`,
`bootstrap.mjs`, `docs/README.md` and the mobile documents, and PR #13 edits
`styles.css`. The review fixes (rows 11–16) also edit `native-shell.mjs`,
`tools/build.mjs`, `account.css` and `backpack.css` (two rules moved between
them), `.gitignore`, `AGENTS.md` and `README.md`. Expect conflicts when either lands; resolve them with merge
commits, keeping both sides' intent.
