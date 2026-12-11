# Mythseal Stage (`/stage.html`)

> **Status:** web-only practice sandbox, reachable by URL. Updated 2026-12-11 for the owner's Decisions 1, 2, 15, 19, 27, 30 and 31 in [GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner) and merged `main` updates (`PRs #113, #123, #129, #130`, plus mobile/safe-area browser coverage; none of the `main` changes after `250d17d` are deployed yet). The design summary and conflict log are in [§9](GAME-DESIGN-V070.md#9-the-stage-page) and [§11](GAME-DESIGN-V070.md#11-conflicts).

## Overview

`/stage.html` is a separate page built on a vendored copy of PixiJS 8.23. It has three scenes:

- **Atlas** (`?mode=map`): 5 realms over 4 painted maps with 29 practice encounters.
- **Duel** (`?mode=battle`): a duel against the AI, played with `engine.mjs`.
- **Pack opening** (`?mode=pack`): WX-01 packs drawn with `wx01-pack.mjs` at the real rates.

The Sanctuary (`index.html`) never imports `stage/*`, so the Stage adds 0 B to the first screen. Nothing in the game links to the Stage.

## Scope: web only (Decision 1 (a))

The owner decided on 2026-12-09 that the Stage stays web only, by URL, and is kept out of store builds ([GAME-DESIGN-V070.md §3](GAME-DESIGN-V070.md#3-v070-release-scope), item 9). The store builds leave it out; only the web build ships `stage.html` and `stage/*`:

- `tools/build.mjs` drops `stage.html` by name and everything under `stage/` by prefix (`STORE_EXCLUDED`, `STORE_EXCLUDED_PREFIXES`) for the `native`, `ios` and `android` targets, and stops the build if a shipped page, module or stylesheet still refers to the Stage.
- The release guards refuse an artifact that carries it: `tools/android-release-doctor.mjs`, `tools/android-aab-guard.mjs`, `tools/mobile-release.mjs info`, `tools/steam-release.mjs verify-depots` and `npm run steam:doctor`. The desktop shell's packing filter (`desktop/electron-builder.json`) skips the Stage files and `desktop/src/protocol.mjs` refuses Stage URLs.
- `tools/native-smoke.mjs` asks the store bundle for `stage.html` and two `stage/` files and passes only on 404.
- `tests/stage-promotion.test.mjs` builds every target and checks that only the web build ships the Stage.

[MOBILE-RELEASE.md](MOBILE-RELEASE.md) and [STEAM-RELEASE.md](STEAM-RELEASE.md) describe the same rules for each store.

Before the Stage could enter any app, it needs the comfort settings: reduced motion, no default screen shake or hitstop, sound off at first run, a skip or fast path, and pinch zoom. This is Decision 15 (a), conflict C7. Those comfort settings are now implemented on `main` (`PR #113`, `PR #123`, `PR #130`; not yet deployed): see [Comfort and frame-time measurement](#comfort-and-frame-time-measurement-decision-15-a-c7-c23) below. Entering an app would still require a new owner decision, because Decision 1 (a) keeps the Stage web-only.

## Comfort and frame-time measurement (Decision 15 (a), C7, C23)

- **Audio off at first run and hidden pause (`PR #113`).** `stage/audio.mjs` starts muted (`enabled = false`), creates no `AudioContext` until the player clicks `#stage-sound`, persists the toggle inside `mythseal-stage-sandbox-v1` only, and suspends/refuses unlock while the page is hidden.
- **Calm comfort profile by default + opt-in full motion (`PR #123`).** Fresh Stage loads boot in `body[data-motion="calm"]` (`動 · 靜`): zero default screen shake, hitstop, life-orb flashes, burst/shockwave/sunburst particles, ambient motes, or idle holo/sheen animation. Players can explicitly opt in to full motion (`動 · 全`) from `#stage-comfort-popover` (stored in `mythseal-stage-sandbox-v1` only). OS `prefers-reduced-motion: reduce` and the Sanctuary contract `body[data-motion="reduce"]` override even opted-in full motion.
- **Skip and fast pace (`PR #113`, `PR #130`).** `#stage-skip` (`Space` / `Esc`, ignoring focused toolbar buttons and held `e.repeat`) cuts short battle resolve, pack reveal, and map-dive animations while keeping final attack totals visible and preserving screen-reader round outcomes in `#stage-announcer`. `#stage-pace` inside `#stage-comfort-popover` toggles fast pace (`body[data-pace="fast"]`). `.stage-corner` stacks at `z-index: 15` (`PR #130`) so `#stage-comfort-popover` stays clickable above `.stage-realm-bar` (`z-index: 10`) and `#stage-skip` (`z-index: 12`).
- **Pinch zoom unlocked (`PR #113`).** `stage.html` keeps `viewport-fit=cover` with no `user-scalable=no` or `maximum-scale=1`, while `#stage-root` and its canvas keep `touch-action: none` so drag/scrub gestures continue to work.
- **Tests and C23 frame-time harness (`PR #129`).** [`tests/stage-comfort.test.mjs`](../tests/stage-comfort.test.mjs) checks the comfort contract in Node; [`tools/stage-frame-measure.mjs`](../tools/stage-frame-measure.mjs) (covered by [`tests/stage-frame-measure.test.mjs`](../tests/stage-frame-measure.test.mjs)) runs a reproducible loopback-only Chromium `requestAnimationFrame` sweep (`p50`/`p95`/`p99`, `droppedFrames > 20ms`) across `battle`, `pack`, and `map` in both `calm` and `full` motion profiles. Headless Chromium gives a reproducible regression floor, not a substitute for physical-iPhone G6 measurements.

## The sandbox (Decision 2 (a))

The Stage is a practice sandbox. It writes nothing to the player's journey, stats, clears or cosmetics.

- **It reads the journey once on load.** `readJourney` in [`stage/sandbox.mjs`](../stage/sandbox.mjs) parses `shanhai.profile.v5` (or an older journey key) into a detached copy, using the pure `hydrateProfile`. The journey is read through `readOnlyStorage`, a view with `getItem` only. The Stage uses the copy to offer the player's cards and their active deck. It never migrates, repairs or saves the journey.
- **Everything it records goes to one key, `mythseal-stage-sandbox-v1`.** This covers cards from Stage packs, Stage coins (弈境靈錢), practice matches, atlas clears, Stage cosmetics won on the atlas, the Stage's own deck, the ruleset, the language, the guide's form, and the Stage comfort preferences (`sound`, `motion`, `pace`). Rewards stay on the Stage. The record is rebuilt through a whitelist on every load and save.
- **What changed from the earlier Stage:**
  - The Stage used to save the v5 journey on load and after every match, without the save lock.
  - It minted every revealed pack card into the journey.
  - It paid journey coins and XP for practice, and counted Stage matches as finished battles (C3, C4, C5).
  - It offered a backup restore that bypassed the fenced restore, and free "模擬收藏解鎖" unlock buttons (C12).

  All of that is gone. Backups belong to the Sanctuary's 旅程存檔.
- **The language.** The Stage reads the Sanctuary's language key. A language chosen on the Stage is stored in the sandbox and does not change the Sanctuary's. Its languages and their labels come from `i18n.mjs` (`localesFor`, `localeOptions`, `localeLabel`), so the Stage follows `LOCALE_SCOPE`: on the web, 繁體中文 plus "English (preview)" and "简体中文（预览）" (Decision 27 (b)). The L key and the language button share one cycle, and the button's title lists the labels.
- **Playmats and sleeves (Decision 31 (a)).** The binder, the owned counts, the C key and the atlas's first-clear rewards offer shipped sets only: CORE, WX-01, EVENT and LEGACY. LZ-01 and HL-01 (蘭若月夜, 大觀花夢, 蘭若幽燈, 絳珠海棠) stay hidden until they ship. `stage/palettes.mjs` keeps every entry in `PALETTE_CATALOG_ORDER` and `SLEEVE_CATALOG_ORDER` and filters `PALETTE_ORDER` and `SLEEVE_ORDER` by `SHIPPED_COSMETIC_SETS`. That list is a copy of the one in `cultural-materials.mjs`, which the Stage cannot load because it writes the Sanctuary's cosmetics key; `tests/cultural-materials.test.mjs` holds the two equal, so shipping a set means changing both. An LZ-01 or HL-01 encounter plays on the default playmat and grants no cosmetic. A sandbox that already holds a hidden key keeps it stored, but the Stage does not show, count or equip it.
- **Reset.** The binder's 清空弈境 button clears the sandbox record only.
- **Earlier Stage keys** (`mythseal-stage-*-v1`, `shanhai.stage.chronicler.v1`) are no longer read or written, and are left as they are.
- **Imports.** No Stage module imports the Sanctuary's save writers (`profile-store.mjs`, `local-commands.mjs`, `cloud-save.mjs`, `profile-fence.mjs`, `save-ui.mjs`) or the account client. The Stage never calls `/api` (C27).
- **The rarest-pack showcase** (萬象神包, the G key) is a developer tool. It is shown only with an explicit `?dev`, `?dev=1` or `?dev=true` in the URL, and its cards still stay in the sandbox.
- **The page says so.** A 練習沙盒 badge, a note in the binder, the pack banner (弈境試抽) and the match results all say that rewards stay on the Stage.

[`tests/stage-sandbox.test.mjs`](../tests/stage-sandbox.test.mjs) checks the sandbox:

- It drives every sandbox write path against a fake `localStorage` that fails on any write to a key other than the sandbox key. The journey and the Sanctuary's other keys must come back byte-identical.
- It checks that `stage.html`'s import closure contains no save writer, and that only `stage/sandbox.mjs` touches storage.
- It checks the page copy, the dev flag and the rulesets.

[`tests/stage-browser.test.mjs`](../tests/stage-browser.test.mjs) checks the same thing at runtime. It serves the web build's allowlisted files on 127.0.0.1 under the production Content-Security-Policy, with every other origin blocked, and runs `/stage.html` in headless Chrome:

- It seeds a journey and the Sanctuary's other keys, then records every `localStorage`, `sessionStorage`, IndexedDB, cookie, Cache Storage and Web Locks call the page makes.
- It boots on the classic rules, plays a round from the keyboard, finishes a match, toggles the lab rules both ways, cycles the language (checking the preview labels in the button's title), saves a Stage deck, opens a pack, clears an atlas encounter, changes the guide's form and resets the sandbox. It then reloads with `?dev=1` and opens the rarest pack; without `?dev`, the G key does nothing.
- It seeds a sandbox that already holds an LZ-01 playmat and sleeve, and checks that the binder lists and the C key offer shipped sets only, that asking for a hidden key shows the default, and that the held keys stay stored.
- It passes only if every write was to `mythseal-stage-sandbox-v1`, every seeded key is byte-identical and no other key appeared. Page errors, failed requests, files missing from `hosting/public-assets.json` and requests to other origins also fail it.
- It runs in `npm test` wherever Chrome or Playwright's Chromium starts with WebGL (`CHROME_PATH` picks the browser), and takes about 20–30 s across three test suites: desktop sandbox + rules + WebGL teardown (`1280×800`), C7 comfort + calm default + skip/fast pace + geometry non-overlap (`375×667`, `390×844`, `768×1024`, `1280×800`), and mobile portrait/landscape + safe-area insets + real-click popovers + mobile WebGL teardown (`360×800`, `390×844`, `844×390` across `battle`, `map`, and `pack` in `zh-Hant` and `en`). Where no browser starts, as in CI, it is skipped with the reason. All three suites enforce `securitypolicyviolation` tracking under the production strict CSP. WebKit / Safari and physical-iPhone G6 verification are not covered by headless Chromium.

## Rules (Decision 19 (a))

- **Classic is the default.** The duel defaults to the game's own rules: 12 life, 12 pills, 4 rounds, decks of 8 at no more than 25★. The match comes from `engine.mjs` `createMatch` exactly as dealt.
- **漸丹·五選四 is an opt-in experiment.** The toggle is labelled 實驗 and the V key switches it. Both sides start at 6 pills and gain 2 a round, up to 12. Each side draws 5 cards and plays 4. Initiative is recomputed from the five-card hands.
- **The lab rules are not part of the game.** They live only in `STAGE_RULESETS` and `applyRuleset` in `stage/sandbox.mjs`, with randomness injectable. They are not in `engine.mjs` or DESIGN.md, and nothing outside the Stage plays them.
- **The choice stays on the Stage.** It is remembered in the sandbox only.

## Narrative (Decision 30 (b))

執令者 and the oaths in `story-journey.mjs` are the canon. On the Stage:

- The player is 執令者, as in the Sanctuary. The atlas header reads 執令者 · 弈境練習.
- 執卷人 is the Stage's chronicler-guide: the figurine who walks the atlas and records the 執令者's practice in the 萬象無字卷. 執卷人 is not the player.
- The opening at 霧隱渡口 hands the 萬象無字卷 to 執卷人 and speaks to the 執令者, in both languages. Epilogues have 執卷人 write the record; no line, in English or Chinese, calls it the player's scroll or lantern.
- Only text changed. The three figurines (`stage/art/chronicler-*.webp`) and the pouch art are unchanged. The atlas pawn is still the 執卷人 figurine: the guide walks the route and the player follows. Showing 執令者 on the map would need new art.
- The atlas has 29 encounters of its own, and only 9 of their ids match Sanctuary nodes. Their clears are sandbox clears and never count in the Sanctuary.

## Strict CSP compliance (no `'unsafe-eval'`, no `blob:` workers)

The Stage runs under the web policy in `hosting/_headers`. It also meets the iOS policy, the §7.2 `<meta http-equiv="Content-Security-Policy">` that `tools/build.mjs --target ios` writes into each page. No store build ships the Stage today (Decision 1 (a)); the iOS policy and the invariants below are kept so that any later decision to put it in an app starts from a page that already complies. The two policies are:

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' [apiOrigin]; object-src 'none'; base-uri 'none'; form-action 'none'
```

PixiJS 8.23 runs under this policy unchanged because of two measures:

1. **`stage/vendor/pixi-unsafe-eval.mjs`.** The MIT-licensed `pixi.js@8.23.0/lib/unsafe-eval` polyfill, wired to `./pixi.min.mjs`. It replaces PixiJS's `new Function(...)` code generation for shaders, UBOs, uniforms and particles with interpreted JavaScript.
2. **`PIXI.loadTextures.config.preferWorkers = false`.** Set when `stage/arena-stage.mjs` loads, so texture loading never creates a `blob:` worker.

## Art and the 2.5D shaders

- **Figurines.** Three painted forms of 執卷人 (`stage/art/chronicler-lantern.webp`, `chronicler-piying.webp`, `chronicler-crane.webp`), shared by the atlas and the pack scene.
- **Pack.** A foil WX-01 pouch (`stage/art/wx01-foil-pack.webp`) torn along its ribbon.
- **Map lighting (`LanternReliefFilter`).** Four normal maps (`stage/art/normals/*.webp`), lit by the figurine's lantern.
- **Card depth (`CardHoloDepthFilter`).** 13 packed depth maps (`stage/art/card-depth/*.webp`) for the playable special printings (three unreachable preview-study depth maps were removed on 2026-12-10 under C11).
- **Provenance.** Every file under `stage/art/` is hashed and documented in [ART-STAGE.md](ART-STAGE.md), which records verifiable commit dates and sources, states honestly what is unknown, and marks all Stage art awaiting owner sign-off before store submission (Decision 22 (b); the Stage stays web-only under Decision 1 (a)).

## iOS and mobile safe areas

- `stage.html` declares `viewport-fit=cover`, a single `<head>` line (required by `tools/build.mjs` `injectIosCspMeta`), and `--safe-area-inset-{top,right,bottom,left}` custom properties matching `styles.css`.
- `stage/stage.css` uses `var(--safe-area-inset-*, 0px)` for the corner bars, the sandbox badge on narrow phones (`<= 440px`), the realm switcher, the duel bar, `#stage-skip`, and the binder, and hides the desktop keyboard whisper on narrow portrait (`<= 680px`) and short landscape (`<= 480px` height) viewports so it never crosses the hand.
- `stage/arena-stage.mjs`, `stage/map-scene.mjs` and `stage/pack-scene.mjs` read the same properties when they lay out.
- `tests/stage-browser.test.mjs` verifies safe-area inset compliance in Chromium across `360×800`, `390×844`, and `844×390`; WebKit / physical-iPhone testing stays outside headless Chromium, and under Decision 1 (a) no store build ships the Stage.
