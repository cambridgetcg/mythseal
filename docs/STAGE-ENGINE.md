# Mythseal Stage Engine (`/stage.html`)

## Overview
`/stage.html` is Mythseal's 60fps PixiJS v8.23 sibling route uniting the **5-Realm Classical Literature PvE World Atlas** (`?mode=map`), the **Tactile Battle Altar** (`?mode=battle`, supporting both Classic 12-Pill and v0.7 6-Pill `+2/round` 5-Pick-4 ramp rules), and the **Crinkled-Foil Booster Pack Ripper** (`?mode=pack`).

It reads and writes Mythseal's canonical v5 local profile (`profile-store.mjs` + `cloud-save.mjs`), executes authoritative local battles directly against `engine.mjs`, and draws packs directly from `wx01-pack.mjs`.

## Sibling-Route & Payload-Budget Invariant
- `stage.html` and `stage/*` are allowlisted in `hosting/public-assets.json` so Web (`npm run build`), Android/Steam (`npm run build:native`), and iOS (`npm run build:ios` / `npm run build:ios:staging`) all ship `/stage.html` automatically.
- `index.html` never imports `stage/*`, so `tools/payload-budget.mjs` (`staticClosure(root, 'index.html')`) incurs **0 B** additional gzip payload on the classic Sanctuary first screen.
- The Sanctuary return sigil (`#stage-sanctuary-link`) uses relative `href="index.html"` and Sanctuary's lobby doorway (`#sanctuary-stage-link` in `navigation-ui.mjs`) uses relative `href="stage.html?mode=map"` so round-trip navigation works identically on Web (`https://mythseal.com`), iOS WKWebView (`capacitor://localhost`), Android WebView (`https://localhost`), and Electron (`mythseal://app`) with `0 B` of `stage/*` in `index.html`'s static closure.
- `stage/stage-bridge.mjs` unifies Playmat/Sleeve cosmetics (`cultural-materials.mjs`), canonical v5 prints & `NODES` clears, Capacitor durable mirror (`mirroredStorage`) + IndexedDB cross-tab fence (`PROFILE_LOCK`), shared `'mythseal-account-session'` Web Lock (§7.1), and `pagehide` / `webglcontextlost` teardown. Verified end-to-end under exact production strict CSP via `npm run test:stage` (`tools/stage-smoke.mjs`).

## Strict CSP Compliance (Zero `'unsafe-eval'`, Zero `blob:` Workers)
Both Web (`hosting/_headers`) and iOS (`tools/build.mjs --target ios` generated §7.2 `<meta http-equiv="Content-Security-Policy">`) enforce:

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' [apiOrigin]; object-src 'none'; base-uri 'none'; form-action 'none'
```

PixiJS v8.23 runs under this strict policy with zero relaxation via two mechanisms:
1. **`stage/vendor/pixi-unsafe-eval.mjs`**: Official MIT-licensed `pixi.js@8.23.0/lib/unsafe-eval` polyfill wired directly to `./pixi.min.mjs`, replacing PixiJS's `new Function(...)` shader/UBO/uniform/particle codegen paths with interpreted JS.
2. **`PIXI.loadTextures.config.preferWorkers = false`**: Set at module bootstrap in `stage/arena-stage.mjs` so texture loading never spawns `new Worker(URL.createObjectURL(new Blob(...)))`, avoiding `worker-src`/`script-src` CSP blocks across Web, iOS WKWebView, and Android WebView.

## Studio Art & 2.5D Shader Pipeline
- **Tabletop Miniature Figurines**: 3 hand-painted 2.5D Chronicler forms (`stage/art/chronicler-lantern.webp`, `chronicler-piying.webp`, `chronicler-crane.webp`) synced between World Atlas and Booster Pack scenes.
- **Physical Booster Pack**: Crinkled metallic-foil pouch (`stage/art/wx01-foil-pack.webp`) sliced along its crimson woven tear ribbon with upward cap-peel and volumetric radial sunburst reveal.
- **Map Lantern Relief (`LanternReliefFilter`)**: 4 `Depth-Anything-V2-Small` 2D tangent-space normal maps (`stage/art/normals/*.webp`) lit in real time by the Lantern-Bearing Chronicler's moving lantern pool.
- **2.5D Card Holo Depth (`CardHoloDepthFilter`)**: 16 packed `(normalX, normalY, depth)` WebP maps (`stage/art/card-depth/*.webp`) driving true depth-parallax displacement and treatment-specific metallic foil glints (`TR` / `INK` / `LAA` / `AA`) on live pointer tilt.

## iOS & Mobile Safe-Area Support
- `stage.html` declares `viewport-fit=cover`, a single `<head>\n` line required by `tools/build.mjs` (`injectIosCspMeta`), and overridable `--safe-area-inset-{top,right,bottom,left}` custom properties matching `styles.css`.
- `stage/stage.css` consumes `var(--safe-area-inset-*, 0px)` across all corner bars, the 5-realm switcher, the battle deck bar, and the collector binder drawer, while `stage/arena-stage.mjs`, `stage/map-scene.mjs`, and `stage/pack-scene.mjs` read those exact custom properties during `_relayout()`.
