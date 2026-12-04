# Mythseal `v1.0` Stage Engine Migration Plan

> Blueprint for evolving Mythseal from the `v0.6.1` DOM/CSS web-shell foundation (`app.mjs` + 22 stylesheets + modal reveal dialogs) to the **60fps PixiJS v8 Game Stage** proven in `/stage.html` — **without breaking a single game rule, player save, or store pipeline (Web, iOS, Android, Steam).**

---

## 1. Core Architectural Principle: Keep the Gold, Replace Only the Presentation Shell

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

## 3. Payload Budget Math (Staying Well Under `1.50 MiB` Cap)

| Bundle Component | Current `v0.6.1` (gzip-6) | Projected `v1.0` Stage (gzip-6) |
| --- | --- | --- |
| Core rules + saves + account JS | `~145 KiB` | `~145 KiB` *(unchanged)* |
| DOM shell (`app.mjs` + 22 CSS files + `scene-*.mjs`) | `~215 KiB` | `~30 KiB` *(thin login/save/a11y overlay only)* |
| PixiJS v8 ESM + `stage/*.mjs` | `0 KiB` | `~275 KiB` |
| First-screen WebP images (`portraits.webp` + `world-map.webp`) | `817.9 KiB` | `817.9 KiB` *(unchanged)* |
| **Total First Visit (gzip-6)** | **`1.15 MiB`** | **`~1.24 MiB` (`+260 KiB` headroom under `1.50 MiB`)** |

---

## 4. Phased Rollout Roadmap (`v0.7` → `v1.0`)

### Phase 1 — Profile & Command Ledger Bridge (`v0.7.0`)
- [x] Promoted `/stage.html` + `stage/*` into `hosting/public-assets.json` across Web, iOS, Android, and Steam with `0 B` added to `index.html` first-screen gzip (`PR #74`, `45ba180`), strict-CSP PixiJS `pixi-unsafe-eval.mjs`, zero Blob WebWorkers, safe-area layout, and canonical `profile-store.mjs` / `cloud-save.mjs` v5 read/write + 25★ deckbuilder + EN/繁中/简中 i18n.
- [ ] Route `stage/arena-stage.mjs` match commits, pack purchases (`drawWX01Pack`), coin deductions, XP/level grants, and Fire Mountain carry-over through `local-commands.mjs` & `progression.mjs` instead of parallel `localStorage` keys.

### Phase 1.5 — Sanctuary (`index.html`) ↔ Stage (`/stage.html`) Unification (`v0.7.0` · Landed)
> Turn the Sanctuary shell and the promoted `/stage.html` PixiJS stage into **one cohesive game** across Web, iOS, Android, and Steam.
- [x] **In-App Cultural Artifact Doorway (`index.html` → `stage.html`):** Added localized Cultural Artifact doorway (`#sanctuary-stage-link`, `href="stage.html?mode=map"`) inside `navigation-ui.mjs` `.lobby-trail` (EN/繁中/简中, `>= 44px` touch target down to `302×640` folded cover and `844×390` landscape) with **`0 B`** of `stage/*` in `index.html`'s static closure (`tests/stage-promotion.test.mjs` verified).
- [x] **Unified Cosmetics & Canonical Progress Persistence (`stage/stage-bridge.mjs`):** Synced `/stage.html` Playmats, Card Sleeves, and `deckSync` bidirectionally with `cultural-materials.mjs` (`mythseal_cosmetics_v1`) + `resolveUnlockedCosmetics(profile)`; hydrated `卡冊` from canonical `profile.instances`; synced canonical `NODES` clears into `profile.cleared`; wired Capacitor durable mirror (`mirroredStorage`), IndexedDB cross-tab fence (`PROFILE_LOCK`), `exportJourney` Share Sheet, cross-tab `storage` sync, and clean `pagehide` / `webglcontextlost` / `webglcontextrestored` lifecycle teardown.
- [x] **Shared Session-Lock Awareness (§7.1):** Wired `withSharedAccountSessionLock` (`'mythseal-account-session'` Web Lock / native bridge lock) and `notifyJourneyReplaced` (`BroadcastChannel('mythseal-account')`) in `stage/stage-bridge.mjs` so Sanctuary and Stage never race on a single-use refresh token.
- [x] **Headless Browser Strict-CSP Smoke (`tools/stage-smoke.mjs`, `npm run test:stage`):** Verified Sanctuary → Stage Atlas doorway, live Battle Altar clash, Booster Pack Ripper, bidirectional Playmat sync, safe-area insets (`1440×900`, `390×844`, `302×640`, `844×390`), and `destroy()` teardown under exact production `hosting/_headers` strict CSP with **0 CSP violations and 0 errors**.

### Phase 2 — Full Campaign Chapters, Deck Forge & Collection Binder (`v0.8.0`)
- Expand `stage/map-scene.mjs` to switch between all Mythseal scrolls (`world-map.webp`, `maps/westward.webp`, `maps/investiture.webp`, `maps/white-snake.webp`) covering all 6 original nodes, 12 story encounters, 48 `CAMPAIGN_NODES`, and the 3-stage `FIRE_MOUNTAIN` activity.
- Build the tactile **Deck Forge (`整裝編隊`)** & **Full Collection Binder (`行囊 / 風物集`)** directly on the PixiJS stage: drag cards into your 8-slot / 25-star deck tray, choose preferred special printings (`AA` / `LAA` / `TR` / `INK`), bind per-deck Playmat + Card Sleeve + Clash Seal (`弈席 / 卡背 / 弈印`), and run `傳承` (Inheritance) with animated golden transfer VFX.

### Phase 3 — Thin Accessible HTML Overlays & Native Shell Cutover (`v0.9.0`)
- Mount existing `account-ui.mjs` (`旅程閣` passwordless email + OTP), `save-ui.mjs` (`旅程存檔` native Filesystem/Share backup), `glossary.mjs`, and `privacy.html` as crisp translucent drawers over the live PixiJS stage — keeping `build:native` 100% free of web-account files.
- Wire Capacitor Haptics (`experience.mjs` `haptic()`) directly into card snap, pill pour, Fury ignition, pack rip ticks, and clash hitstop.
- Add reduced-motion mode (`prefers-reduced-motion` + `聲息與節奏` toggle) that disables screenshake/hitstop/parallax while keeping full crisp visual feedback.
- Verify WebGL context loss recovery (`webglcontextlost` / `webglcontextrestored`) on iOS WKWebView backgrounding & Android task switching.

### Phase 4 — `v1.0` Public Cutover & Store Releases (`v1.0.0`)
- Promote `stage/` from `hosting/preview-assets.json` into `hosting/public-assets.json` as the primary `index.html` experience; archive or remove legacy 22-sheet DOM layout code once all browser/native/desktop smoke suites are green on the PixiJS stage.
- Ship synchronized **`v1.0.0`** builds across Cloudflare Web, Apple App Store / TestFlight (`@orchard-ios`), Google Play (`@neon-android`), and Steam Electron (`@mythseal-steam`) using the unified brand icons and store capsules already landed in `v0.6.1`.

---

## 5. Non-Negotiable Guardrails
- **Q1 Release Fence (`7a7d03e`)**: Never rebase/rewrite past the fence; merge cleanly onto `main`.
- **Zero Pay-to-Win**: Playmats, Card Sleeves, Clash Seals, and special art treatments (`AA`/`LAA`/`TR`/`INK`) never alter Power, Damage, Stars, or RNG.
- **Offline-First & Zero-CI-Native-Deps**: Committed `.webp` derivatives + vendored `stage/vendor/pixi.min.mjs` ensure Xcode Cloud, Android Release, and Steam CI builds require zero external build tools or network downloads.
