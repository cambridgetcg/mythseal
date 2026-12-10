# Steam release pipeline · branch `steam/first-flight`

Status: `current` for the desktop shell, SteamPipe tooling and workflow (`steam/first-flight`, 2026-12-01). No Steamworks Partner app record, AppID/Depot IDs, Developer ID signing certificate or real SteamPipe upload has been configured or run.

This document owns Mythseal's Steam desktop packaging and SteamPipe release pipeline. It mirrors the discipline of [IOS-FIRST-FLIGHT.md](IOS-FIRST-FLIGHT.md) and [MOBILE-PUBLISHING-RUNBOOK.md](MOBILE-PUBLISHING-RUNBOOK.md): explicit verification rungs, zero browser runtime dependencies, dry-run CI by default, zero secrets in this public repository, and manual promotion to Steam's `default` branch.

## The ladder

Every status names the highest rung actually proved. A lower rung never stands in for a higher one.

| Rung | What it proves | Proved by |
| --- | --- | --- |
| `web` | The offline native bundle builds cleanly and passes all deterministic suites | `npm test && npm run build:native` |
| `desktop-shell` | Real Electron launches `mythseal://app` in a secure context with Web Locks, `window.MythsealDesktop`, zero outbound network traffic, no `旅程閣`, and durable mirror write + wiped-storage restore | `npm run test:desktop` (`tools/desktop-smoke.mjs`) |
| `packaged-app` | `electron-builder` produces unpackaged Steam depot directories (`dir` targets) for Windows x64, macOS Universal and Linux x64 with embedded `app-web/release.json` | `npm run desktop:pack:{win,mac,linux}` and CI matrix |
| `signed-notarized` | `Mythseal.app` is signed inside-out with Mindicraft Limited's Developer ID Application certificate (`@electron/osx-sign`), notarized and stapled by Apple | CI `build-mac` with `sign_mac: true` (or `vars.STEAM_SIGN_MAC=true`) |
| `steampipe-staged` | All three OS depots pass cross-OS parity verification (`clientVersion`, `gitCommit`, `assetsManifestSHA256`, zero excluded account files, no Stage file, an `i18n.mjs` in the store's zh-Hant-only scope) and render valid SteamPipe VDFs | `tools/steam-release.mjs verify-depots` + `vdf` (CI dry run) |
| `steam-beta` | `steamcmd` uploads all three depots to a non-default Steam beta branch (default `staging`, never `default` or `public`) | `.github/workflows/steam.yml` with `upload: true` or `steam-v*` tag |
| `steam-review` | Valve build/store review accepted and manually promoted from beta branch to `default` in Steamworks Partner | Human in Steamworks Partner |

## Architecture

### Shared offline store bundle

Steam reuses `npm run build:native` (`tools/build.mjs --target native`) unchanged. The same offline bundle (`dist/` with `target: "native"`, `account-client.mjs` / `account-ui.mjs` / `account.css` stripped and swapped for `account-offline.mjs`) ships on iOS, Android and Steam.

Two of the owner's decisions of 2026-12-09 ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)) hold for that bundle, so they hold on Steam:

- **The Stage stays on the web, by URL only** (Decision 1 (a)). The build leaves out `stage.html` and everything under `stage/`, and stops if anything it ships refers to them. `verify-depots` refuses a depot whose web root or `release.json` carries a Stage file; `desktop/electron-builder.json` skips `stage.html` and `stage/**` when it copies `dist/`; and `desktop/src/protocol.mjs` refuses `mythseal://app/stage.html` and `mythseal://app/stage/*` even if a file were there. `npm run steam:doctor` marks a native `dist/` READY only without the Stage and in the zh-Hant scope, checks that the packing filter skips the Stage, and holds any local pack under `build/desktop/` to the same rules as `verify-depots`.
- **繁體中文 only** (Decision 27 (b)). The build switches `i18n.mjs` to its store scope: no language field in 聲息與節奏, and a saved preference or `?locale=` is ignored. `verify-depots` refuses a depot whose `i18n.mjs` does not carry that scope.

Store screenshots and the Steam page's media show only what this build exposes: the zh-Hant interface, no Stage.

### Isolated desktop sub-package (`desktop/`)

Electron and `electron-builder` live exclusively in `desktop/package.json` with a committed `desktop/package-lock.json`. Root `package.json` never depends on Electron, keeping `ci.yml`, `mobile.yml` and iOS Xcode Cloud (`ios/App/ci_scripts/ci_post_clone.sh`) fast and untouched.

Key desktop shell guarantees (`desktop/src/`):

- **Fixed secure origin (`mythseal://app`)** (`protocol.mjs`): Registered as `standard: true, secure: true`, so ES modules, `localStorage`, `IndexedDB` and `navigator.locks` (Q1 profile fence) work without opening a local TCP port or triggering OS firewall prompts. Rejects symlinks, dotfiles, other hosts, path traversal and, since PR #99 (2026-12-10), any Stage URL (`stage.html`, `stage/*`; `isStagePath`): the shell never serves the web-only Stage.
- **Process-level zero-network enforcement** (`main.mjs`, `protocol.mjs`): `session.defaultSession.webRequest.onBeforeRequest` cancels every request outside `mythseal://app/*`, `blob:mythseal://app/*` and `data:*`, backed by CSP `connect-src 'none'`.
- **Sandboxed preload seam** (`preload.cjs`, `native-shell.mjs`): Exposes only `window.MythsealDesktop` (`isNativePlatform`, `platform`, `saveFile`, jailed `Filesystem`). No `nodeIntegration`, no raw `ipcRenderer`, `contextIsolation: true`, `sandbox: true`, and IPC sender origin verification on every handler.
- **Steam-safe lifecycle**: Single-instance lock prevents concurrent Steam launches from racing on storage; `window-all-closed` calls `app.quit()` on **all platforms including macOS** so Steam detects game exit and uploads Steam Auto-Cloud saves.
- **Steam Deck-native default window**: `1280×800` (min `390×680`), `#10251e` background ground, hidden menu bar on Windows/Linux.
- **Delta-friendly depot layout** (`electron-builder.json`): The small Electron shell is packed in `app.asar`, while `dist/` ships as individual files in `resources/app-web/` so SteamPipe binary delta patching updates only changed game files and `verify-depots` can verify `release.json` directly across all three depots.

## Save durability & Steam Auto-Cloud

`native-shell.mjs` detects `window.MythsealDesktop` as a native store shell (`nativeShellKind() === 'desktop'`), routing manual exports through Electron's OS Save dialog and mirroring every profile write atomically (`.next` → rename) through `createDurableMirror` into the OS-standard Steam Auto-Cloud save root (`desktop/src/save-paths.mjs`):

| OS | On-disk mirror file | Steam Auto-Cloud Root | Subdirectory | Pattern |
| --- | --- | --- | --- | --- |
| Windows x64 | `%APPDATA%\Mythseal\saves\mythseal\journey.v5.json` | `WinAppDataRoaming` | `Mythseal/saves/mythseal` | `journey.v5.json` |
| macOS Universal | `~/Library/Application Support/Mythseal/saves/mythseal/journey.v5.json` | `MacAppSupport` | `Mythseal/saves/mythseal` | `journey.v5.json` |
| Linux x64 / Steam Deck | `~/.local/share/Mythseal/saves/mythseal/journey.v5.json` (`$XDG_DATA_HOME`) | `LinuxXdgDataHome` | `Mythseal/saves/mythseal` | `journey.v5.json` |

Configure this once in **Steamworks Partner → Application → Steam Cloud → Auto-Cloud**:
- Primary entry: Root `WinAppDataRoaming`, Subdirectory `Mythseal/saves/mythseal`, Pattern `journey.v5.json`, OS `Windows`.
- Root Override (macOS): replace `WinAppDataRoaming` with `MacAppSupport` (same subdirectory).
- Root Override (Linux / SteamOS): replace `WinAppDataRoaming` with `LinuxXdgDataHome` (same subdirectory).
- No Steamworks SDK binary is required for Steam Auto-Cloud.

### Known limits of the desktop mirror

- **Fresh machine / reinstall / first Steam Deck launch:** Electron starts with empty `localStorage` (`mirrorHold.held() === true`), so `launchMirror()` validates `journey.v5.json` through D2's strict `restoreFromMirror` and restores automatically.
- **Alternating between two already-played machines:** When a machine already holds a local journey in Chromium `localStorage`, `launchMirror()` does not silently overwrite local storage with an externally synced mirror file (to preserve Mythseal's strict no-silent-overwrite contract). Players moving back to an already-played machine can import via `旅程存檔 → 匯入旅程備份`. Adding an explicit confirmation prompt when the mirror differs from `localStorage` is a clean v2 improvement.
- **Unfinished battle or 火焰山 run:** Identical to iOS (`IOS-FIRST-FLIGHT.md`), restoring a mirror saved mid-battle settles the open battle as `放棄此局` (no battle reward) or sets down the active 火焰山 run while keeping banked rewards.

## Release workflow (`.github/workflows/steam.yml`)

- **Triggers:** Manual `workflow_dispatch` (dry run by default: `upload: false`, `steam_branch: staging`, `sign_mac: false`) or pushing a `steam-v*` tag (sets `STEAM_UPLOAD=true`).
- **Release fence:** Every job checks out full history (`fetch-depth: 0`) and asserts `git merge-base --is-ancestor 7a7d03e HEAD` before preflight or `npm ci`.
- **Cross-OS matrix:** `build-win` (`windows-2025`, with `core.autocrlf=false` before checkout so Windows LF bytes match POSIX `assetsManifestSHA256`), `build-mac` (`macos-15-intel`, builds Universal x64+arm64 `Mythseal.app`, runs real `desktop-smoke.mjs`, and supports optional Developer ID signing/notarization without waiting on saturated macOS arm64 pools), and `build-linux` (`ubuntu-24.04`). All three depots are tarred (`tar -czf`) before artifact upload so macOS `.app` framework symlinks and Linux executable permissions stay intact.
- **Cross-OS parity & VDF staging (`steampipe` job):**
  1. `node tools/steam-release.mjs preflight upload` fails fast before downloading artifacts if IDs, branch name, or upload secrets are missing/invalid.
  2. `node tools/steam-release.mjs verify-depots` refuses mismatched `clientVersion`, `gitCommit`, or `assetsManifestSHA256`, missing executables, web bundles, any leaked `account-*` file, any Stage file, or an `i18n.mjs` outside the store scope (PR #99).
  3. `node tools/steam-release.mjs vdf` writes deterministic `app_build.vdf` + `depot_build_{win,mac,linux}.vdf` (`Preview "1"` on dry runs; `SetLive "<beta-branch>"` on uploads; `default` and `public` are always refused).
  4. On dry runs, the generated VDFs are uploaded as a workflow artifact and `steamcmd` does not run. On uploads, `steamcmd` logs in with the dedicated build account's decoded `config.vdf` (deleted in `if: always()`) and uploads to the beta branch.

## Owner setup runbook (human steps)

Nothing below has been executed yet.

1. **Steamworks Partner registration:** Enrol **Mindicraft Limited** in Steamworks Partner, create the Mythseal app (Steam Direct fee), and note the assigned `STEAM_APP_ID`.
2. **Create three OS depots & launch options** in Steamworks Partner → SteamPipe → Depots & Installation:
   - Windows x64 depot (`STEAM_DEPOT_WIN_ID`), OS = Windows 64-bit, Launch executable `Mythseal.exe`.
   - macOS Universal depot (`STEAM_DEPOT_MAC_ID`), OS = macOS, Launch executable `Mythseal.app`.
   - Linux x64 depot (`STEAM_DEPOT_LINUX_ID`), OS = Linux + SteamOS, Launch executable `mythseal`.
   - Create a staging beta branch (e.g. `staging`) under SteamPipe → Builds.
3. **Create a dedicated Steam build account** (never use your personal Steam account):
   - Invite the build account to Mindicraft's Steamworks Partner group with only the permissions required to upload builds (`Edit App Metadata` / `Publish App Changes to Steam` scoped to Mythseal).
   - On a trusted machine, sign in once with `steamcmd +login <build_username> +quit` to complete Steam Guard and produce a cached `config.vdf` (inside `~/.local/share/Steam/config/config.vdf` or `~/Library/Application Support/Steam/config/config.vdf`).
   - Base64-encode `config.vdf` (single line, no newline) into `STEAM_CONFIG_VDF_B64`, then remove temporary copies from disk.
4. **Configure the `steam-store` GitHub environment** (Settings → Environments → `steam-store`, with required reviewers):
   - **Variables:** `STEAM_APP_ID`, `STEAM_DEPOT_WIN_ID`, `STEAM_DEPOT_MAC_ID`, `STEAM_DEPOT_LINUX_ID`, optional `STEAM_BRANCH` (default `staging`), optional `STEAM_BUILD_OFFSET` (default `0`), optional `STEAM_SIGN_MAC` (`true` once Developer ID cert is configured).
   - **Secrets (SteamPipe):** `STEAM_USERNAME`, `STEAM_CONFIG_VDF_B64`.
   - **Secrets (macOS Developer ID signing & notarization, optional until ready):** `MAC_DEV_ID_P12_B64` (Mindicraft Limited Developer ID Application `.p12`, base64), `MAC_DEV_ID_P12_PASSWORD`, `APPLE_NOTARY_KEY_B64` (App Store Connect `.p8`, base64), `APPLE_NOTARY_KEY_ID`, `APPLE_NOTARY_ISSUER_ID`.
5. **Run a dry run first:** GitHub Actions → `Steam builds` → Run workflow (`upload: false`). Inspect the summary table and VDF artifact.
6. **Upload to staging & verify in Steam client:** Run workflow with `upload: true`, `steam_branch: staging` (or push tag `steam-vX.Y.Z`). Opt into the `staging` branch in Steam on Windows, macOS and Steam Deck, verify launch, save export/import and Steam Auto-Cloud sync.
7. **Promote manually:** After Valve store/build review passes, promote the verified build to `default` inside Steamworks Partner.

## Local commands

```sh
npm run steam:doctor        # Read-only rung-by-rung readiness check (incl. no Stage, zh-Hant only in dist/ and local packs)
npm run test:desktop        # Build native bundle + 2-launch real Electron smoke test
npm run desktop:dev         # Build native bundle + launch Electron locally
npm run desktop:pack:mac    # Package macOS Universal depot locally (build/desktop/mac-universal/)
npm run desktop:pack:linux  # Package Linux x64 depot locally (build/desktop/linux-unpacked/)
npm run desktop:pack:win    # Package Windows x64 depot (best on Windows runner)
```

## Optional v2 path: Steamworks SDK

If Achievements, Steam Overlay hooks or direct Steam Cloud API calls are wanted later, `steamworks.js` can be wired inside `desktop/src/` behind a thin optional adapter while keeping Valve's proprietary Steamworks SDK redistributables out of this public repository.
