# Mythseal `v1.0` Stage Engine Migration Plan

> **Status (updated 2026-12-11):** an agent proposal from before the owner's decisions of 2026-12-09 ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)), kept as historical context. The current Stage on `main` (including C7 comfort, calm-by-default, C23 frame-time harness, and mobile/safe-area browser coverage; none yet deployed) is described in [STAGE-ENGINE.md](STAGE-ENGINE.md).
>
> - **Decision 1 (a): web only.** The Stage stays web only, reachable by URL, and is kept out of the ios, android and native (Steam) builds. There is no in-app doorway.
> - **Decision 2 (a): a sandbox.** The Stage writes nothing to the journey, stats or clears; it records only its own key, `mythseal-stage-sandbox-v1`. Routing Stage matches and packs through `local-commands.mjs` (Decision 2 (b)) was not chosen.
> - **Decision 15 (a): comfort first.** Reduced motion and the other comfort settings are required before the Stage could enter any app. They are not deferred to v0.9.
> - **Decision 19 (a): classic by default.** The duel uses the game's classic rules. 漸丹·五選四 is an opt-in lab toggle labelled experimental.
> - **Decision 20 (a): the DOM shell stays.** The DOM shell remains the primary game, and vendored PixiJS stays on separate pages. Replacing `index.html` with the Stage (Sections 1 and 3, Phases 2–4) is therefore not planned. Those sections are kept below as the original proposal.
> - **Decision 30 (b): 執令者 is canon.** 執令者 and the oaths are the canon. On the Stage, 執卷人 is the chronicler-guide, not the player.
>
> The original text below dates from before these decisions. The test count, the payload figures and the release labels in it are not current.

Original summary: a blueprint for evolving Mythseal from the `v0.6.1` DOM/CSS web-shell foundation (`app.mjs`, 22 stylesheets and modal reveal dialogs) to the 60fps PixiJS v8 game stage in `/stage.html`, without breaking a game rule, a player save or a store pipeline (Web, iOS, Android, Steam).

---

## 1. Core Architectural Principle: Keep the Gold, Replace Only the Presentation Shell (not planned: Decision 20 (a))

Mythseal's existing domain & durability layer is already **100% pure, deterministic, and DOM-free**, covered by **782 unit tests** and live store pipelines:

| Layer | Keep Unchanged (`100%` Reuse) | Replace / Migrate |
| --- | --- | --- |
| **Rules & Combat** | `engine.mjs`, `wx01-cards.mjs`, `wx01-pack.mjs`, `printing-catalogue.mjs`, `campaign-content.mjs`, `activity-content.mjs`, `stories.mjs` | — |
| **Progression & Saves** | `progression.mjs`, `collection.mjs`, `wx01-state.mjs`, `inheritance.mjs`, `profile-store.mjs`, `profile-fence.mjs`, `command-ledger.mjs`, `local-commands.mjs`, `save-status.mjs`, `cloud-save.mjs`, `account-client.mjs` | — |
| **Media & Brand** | `assets/derived/**/*.webp` (Scenario B, −93.6%), `store-assets/`, platform icons, `tools/assets/*` | — |
| **Native & Desktop Shells** | Capacitor iOS (`ios/`), Capacitor Android (`android/`), Electron Steam (`desktop/`), Cloudflare Web (`hosting/`) | — |
| **Presentation & Input** | Thin accessible HTML overlays ONLY for OS text inputs (`旅程閣` email/OTP login, `旅程存檔` file import/export, `聲息與節奏` settings, `#announcer` live region) | Replace `app.mjs` DOM re-rendering, `scene-dialogs.mjs`, `viewport.mjs`, and 22 page-layout CSS sheets with the persistent 60fps `stage/` PixiJS v8 Scene Manager |

---

## 2. Proven Vertical Slice (`feat/stage-engine`, `/stage.html`)

Already built and verified across desktop (`1440×900`) and mobile (`390×844`):
- **Single zero-build PixiJS v8 ESM runtime** (`stage/vendor/pixi.min.mjs`, **`250 KiB` gzipped** — runs 100% offline in Web, WKWebView, Android WebView, and Electron 45 with zero bundler!).
- **Persistent 3-scene game loop on one canvas**:
  1. `stage/map-scene.mjs` — Painted `world-map.webp` Ink-Scroll World Map, parabolic hopping jade pawn, boss portrait scroll card, camera-dive zoom transition.
  2. `stage/arena-stage.mjs` + `stage/card-entity.mjs` + `stage/vfx.mjs` — Spring-physics fanned hand, drag-to-altar velocity banking, scrubbable 12-bead Elixir tray, ignitable vermilion Fury seal, **zero reveal modals** (live on-table clash with anticipation lunge, 68ms hitstop, directional screenshake, ink/gold bursts, and floating 3D inspect).
  3. `stage/pack-scene.mjs` — 3D-tilting gilded `WX-01` booster pack with physical drag-to-rip ribbon, real `wx01-pack.mjs` rates + 12-pack AA pity gauge, 3D cosine card flips, and God Pack spectacle.
- **Pokémon TCG Pocket-style Collector Triad (`stage/palettes.mjs`)**:
  - **6 Release-Aligned Playmats (`弈席`)**: `CORE 玄漆金墨`, `WX-01 宣紙水墨`, `EVENT 火焰赤席`, `LZ-01 蘭若月夜`, `HL-01 大觀花夢` (drifting peach petals), `LEGACY 青玉初席`.
  - **5 Collectible Card Sleeves (`卡背`)** rendered live on face-down cards.
  - **Zero Pay-to-Win**: Pure cosmetic prestige tied to chapter clears, activities, and set chases.
- **Procedural Foley & Living Ambient Soundscape (`stage/audio.mjs`)**: Mountain breeze, breathing D-major pentatonic drone, low-HP heartbeat tension, parchment slide, lacquer slam, porcelain pill chimes, wax-seal Fury crack, serrated pack rip, and temple gong.

---

## 3. Payload Budget Math (Staying Well Under `1.50 MiB` Cap) (not planned: Decision 20 (a); figures stale, see GAME-DESIGN-V070 C2)

| Bundle Component | Current `v0.6.1` (gzip-6) | Projected `v1.0` Stage (gzip-6) |
| --- | --- | --- |
| Core rules + saves + account JS | `~145 KiB` | `~145 KiB` *(unchanged)* |
| DOM shell (`app.mjs` + 22 CSS files + `scene-*.mjs`) | `~215 KiB` | `~30 KiB` *(thin login/save/a11y overlay only)* |
| PixiJS v8 ESM + `stage/*.mjs` | `0 KiB` | `~275 KiB` |
| First-screen WebP images (`portraits.webp` + `world-map.webp`) | `817.9 KiB` | `817.9 KiB` *(unchanged)* |
| **Total First Visit (gzip-6)** | **`1.15 MiB`** | **`~1.24 MiB` (`+260 KiB` headroom under `1.50 MiB`)** |

---

## 4. Phased Rollout Roadmap (`v0.7` → `v1.0`)

### Phase 1 — Sandbox (replaces the Profile & Command Ledger Bridge)
- [x] Promoted `/stage.html` and `stage/*` into `hosting/public-assets.json` with `0 B` added to `index.html`'s first screen (`PR #74`, `45ba180`). This also brought the strict-CSP PixiJS `pixi-unsafe-eval.mjs`, no Blob workers, the safe-area layout, the 25★ deckbuilder and EN/繁中/简中 i18n. Under Decision 1 (a) only the web build keeps it; the store targets leave it out.
- [x] Sandbox (Decision 2 (a), 2026-12-09). The Stage reads the journey through a read-only view and writes only `mythseal-stage-sandbox-v1`: packs, Stage coins, practice matches, atlas clears, Stage cosmetics, its deck, the ruleset and the language. The earlier read/write of the v5 profile through `profile-store.mjs` and `cloud-save.mjs`, which skipped the save lock, is removed, along with the Stage's backup restore and its free unlock buttons. Checked by `tests/stage-sandbox.test.mjs` in Node and by `tests/stage-browser.test.mjs` on the running page.
- [x] Classic rules by default; 漸丹·五選四 is an opt-in lab toggle labelled experimental (Decision 19 (a)).
- [x] C7 comfort & calm-by-default (`PR #113`, `PR #123`, `PR #130`, Decision 15 (a)): audio off at first run with hidden-tab pause, calm motion default (`body[data-motion="calm"]`) with zero default shake/hitstop/flashes/idle holo, explicit opt-in full motion overridden by `prefers-reduced-motion` and `body[data-motion="reduce"]`, skip (`#stage-skip`) & fast pace (`#stage-pace`), unlocked pinch zoom, and map-mode popover stacking fix (`tests/stage-comfort.test.mjs`, `tests/stage-browser.test.mjs`).
- [x] C23 reproducible Stage frame-time measurement harness (`PR #129`): `tools/stage-frame-measure.mjs` + `tests/stage-frame-measure.test.mjs` (loopback-only Chromium calm-vs-full sweep across `battle`/`pack`/`map`; physical-iPhone G6 measurements stay separate).
- ~~Route `stage/arena-stage.mjs` match commits, pack purchases (`drawWX01Pack`), coin deductions, XP/level grants, and Fire Mountain carry-over through `local-commands.mjs` & `progression.mjs` instead of parallel `localStorage` keys.~~ Not chosen: this was Decision 2 (b).

### Phase 1.5 — Sanctuary (`index.html`) ↔ Stage (`/stage.html`) Unification (retired by Decisions 1 (a) and 2 (a))
> Originally queued behind the v0.7.0 iOS cutover, citing an unquoted "owner direction, 2026-12-04" (GAME-DESIGN-V070 C1). The owner's 2026-12-09 decisions keep the Stage web-only and sandboxed, so the doorway, the shared progress and the session-lock items below are retired. The web-only strict-CSP smoke test is now `tests/stage-browser.test.mjs`.
- ~~**In-App Cultural Artifact Doorway (`index.html` → `stage.html`):**~~ Retired: Decision 1 (a) keeps the Stage web-only by URL. Add a clean, localized relative doorway (`href="stage.html"`) from Sanctuary (`index.html`) into `弈境` so iOS, Android, and Steam players (who have no URL bar) can enter `/stage.html` directly — while adding **`0 B`** to `index.html`'s static closure (`tests/stage-promotion.test.mjs` invariant preserved).
- ~~**Unified Cosmetics & Canonical Progress Persistence:**~~ Retired: Decision 2 (a) keeps Stage progress in its sandbox. Sync `/stage.html` Playmats, Card Sleeves, and Chronicler/atlas progression with `cultural-materials.mjs` (`shanhai.cosmetics.v1`) and canonical v5 `profile-store.mjs` / `local-commands.mjs` writes, retiring parallel `shanhai.stage.*` cosmetic/progress/pull storage keys so every battle and pack rip in `/stage.html` reflects live in Sanctuary and cloud backups.
- ~~**Shared Session-Lock Awareness (§7.1):**~~ Moot: the Stage has no account client and never calls `/api` (C27). Wire `account-client.mjs` / `account-native-transport.mjs` session-lock coordination across `index.html` ↔ `/stage.html` so navigating between pages across an hourly token rotation never replays a single-use refresh token.
- [x] **Headless browser strict-CSP smoke, web only:** `tests/stage-browser.test.mjs` runs `/stage.html` in headless Chromium under the production CSP from `hosting/_headers` (`securitypolicyviolation` tracked) across desktop (`1280×800`), tablet (`768×1024`), portrait phones (`360×800`, `375×667`, `390×844`), and landscape phone (`844×390`) with realistic safe-area insets. It covers the atlas, a battle round, a pack rip, the rules toggle, the language and its preview labels, the binder's shipped-set lists (Decision 31 (a)), a Stage deck, the sandbox reset, `?dev`, C7 comfort/calm-default/skip/fast-pace/popover real clicks across `battle`/`map`/`pack`, clean WebGL teardown (`destroy()`), and proves the page writes no key but the sandbox. It runs in `npm test` where a browser starts and is skipped elsewhere, including CI.
- [ ] Still open from the original smoke item: WebKit / Safari browser coverage and physical-iPhone G6 frame-time verification (if the owner ever chooses to put the Stage in an app under a new decision beyond Decision 1 (a)).

### Phase 2 — Full Campaign Chapters, Deck Forge & Collection Binder (`v0.8.0`) (not planned: Decisions 2 (a), 20 (a) and 30 (b))
- Expand `stage/map-scene.mjs` to switch between all Mythseal scrolls (`world-map.webp`, `maps/westward.webp`, `maps/investiture.webp`, `maps/white-snake.webp`) covering all 6 original nodes, 12 story encounters, 48 `CAMPAIGN_NODES`, and the 3-stage `FIRE_MOUNTAIN` activity.
- Build the tactile **Deck Forge (`整裝編隊`)** & **Full Collection Binder (`行囊 / 風物集`)** directly on the PixiJS stage: drag cards into your 8-slot / 25-star deck tray, choose preferred special printings (`AA` / `LAA` / `TR` / `INK`), bind per-deck Playmat + Card Sleeve + Clash Seal (`弈席 / 卡背 / 弈印`), and run `傳承` (Inheritance) with animated golden transfer VFX.

### Phase 3 — Thin Accessible HTML Overlays & Native Shell Cutover (`v0.9.0`) (cutover not planned: Decisions 1 (a), 20 (a); comfort is now a precondition: Decision 15 (a))
- Mount existing `account-ui.mjs` (`旅程閣` passwordless email + OTP), `save-ui.mjs` (`旅程存檔` native Filesystem/Share backup), `glossary.mjs`, and `privacy.html` as crisp translucent drawers over the live PixiJS stage — keeping `build:native` 100% free of web-account files.
- Wire Capacitor Haptics (`experience.mjs` `haptic()`) directly into card snap, pill pour, Fury ignition, pack rip ticks, and clash hitstop.
- Add reduced-motion mode (`prefers-reduced-motion` + `聲息與節奏` toggle) that disables screenshake/hitstop/parallax while keeping full crisp visual feedback. **Decision 15 (a):** this, sound off at first run, a skip or fast path and pinch zoom are required before the Stage could enter any app. They are not a v0.9 item — implemented on `main` in `PRs #113, #123, #130` (not yet deployed); entering any app still requires a new owner decision beyond Decision 1 (a).
- Verify WebGL context loss recovery (`webglcontextlost` / `webglcontextrestored`) on iOS WKWebView backgrounding & Android task switching.

### Phase 4 — `v1.0` Public Cutover & Store Releases (`v1.0.0`) (not planned: Decision 20 (a))
- Promote `stage/` from `hosting/preview-assets.json` into `hosting/public-assets.json` as the primary `index.html` experience; archive or remove legacy 22-sheet DOM layout code once all browser/native/desktop smoke suites are green on the PixiJS stage.
- Ship synchronized **`v1.0.0`** builds across Cloudflare Web, Apple App Store / TestFlight (`@orchard-ios`), Google Play (`@neon-android`), and Steam Electron (`@mythseal-steam`) using the unified brand icons and store capsules already landed in `v0.6.1`.

---

## 5. Non-Negotiable Guardrails
- **Sandbox (Decision 2 (a))**: The Stage writes only `mythseal-stage-sandbox-v1`. It never imports `profile-store.mjs`, `local-commands.mjs` or `cloud-save.mjs`, and never writes `shanhai.*` keys (`tests/stage-sandbox.test.mjs`).
- **Web only (Decision 1 (a))**: No store build ships `stage.html` or `stage/*`; the store builds leave out the Stage. `tools/build.mjs` drops it by name and by prefix (`STORE_EXCLUDED`, `STORE_EXCLUDED_PREFIXES`) for the native, ios and android targets; the release guards (`tools/android-release-doctor.mjs`, `tools/android-aab-guard.mjs`, `tools/mobile-release.mjs`, `tools/steam-release.mjs`) refuse an artifact that carries it; and `tools/native-smoke.mjs` expects 404 for `stage.html` and `stage/` files in the store bundle. See [STAGE-ENGINE.md](STAGE-ENGINE.md#scope-web-only-decision-1-a), [MOBILE-RELEASE.md](MOBILE-RELEASE.md) and [STEAM-RELEASE.md](STEAM-RELEASE.md).
- **Q1 Release Fence (`7a7d03e`)**: Never rebase/rewrite past the fence; merge cleanly onto `main`.
- **Zero Pay-to-Win**: Playmats, Card Sleeves, Clash Seals, and special art treatments (`AA`/`LAA`/`TR`/`INK`) never alter Power, Damage, Stars, or RNG.
- **Offline-First & Zero-CI-Native-Deps**: Committed `.webp` derivatives + vendored `stage/vendor/pixi.min.mjs` ensure Xcode Cloud, Android Release, and Steam CI builds require zero external build tools or network downloads.
