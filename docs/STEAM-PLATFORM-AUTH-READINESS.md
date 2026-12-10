# Steam Desktop (Electron) Platform Auth & Ring-3 Readiness

**Date:** 2026-12-03  
**Scope:** Empirical verification of Electron `45.5.0` (Chromium `156.0.8078.109`) against `docs/PLATFORM-AUTH-DESIGN-2026-12.md` §7.3, §10 (OD16), and §11.2, plus `/stage.html` sibling-route verification for the Steam desktop shell (`desktop/`).

---

## 1. Release Posture (OD16 — Owner Decision 2026-12-03)

- **Web and iOS lead v0.7.0** for online accounts and the T0 Trading Post.
- **Steam desktop stays strictly offline guest-first (`npm run build:native`, `target: "native"`)** until the desktop build passes the identical G6-equivalent gates (in-app account deletion, `safeStorage` envelope persistence across Windows/macOS/Linux-SteamOS, zero-dormant-code target tests, and Steam store disclosures). If those gates are not cleared by the v0.7.0 release cut, Steam ships v0.7.0 offline and adopts accounts in `0.7.x`.
- **Zero outbound network in current `desktop/`:** `DESKTOP_CSP` keeps `connect-src 'none'`, `desktop/src/main.mjs` blocks every non-`mythseal://app` URL in `session.defaultSession.webRequest.onBeforeRequest`, and `assertNativeBundle()` refuses any non-`native` `release.json`.

---

## 2. Empirical Electron 45.5.0 Spike Results (Resolving §11.2 Unknowns)

Tested directly on pinned `desktop/node_modules/.bin/electron` (`45.5.0`, Chromium `156.0.8078.109`, macOS `darwin`) serving `mythseal://app/index.html` and issuing a CORS `POST /api/native/v1/auth/otp` with `Content-Type: application/json`, `Authorization: Mythseal ms1.probe`, and `Mythseal-Client: desktop/0.6.1+spike` to a loopback HTTP server:

| Property | Measured (`corsEnabled: false`) | Measured (`corsEnabled: true`) | Platform Auth Design Implication |
|---|---|---|---|
| `location.origin` | `mythseal://app` | `mythseal://app` | Matches exact origin entry needed in Worker `NATIVE_ORIGINS` when Steam joins. |
| Outbound `OPTIONS` preflight `Origin` | `mythseal://app` | `mythseal://app` | Worker's exact-origin preflight (§4.3) works identically to `capacitor://localhost`. Never sends `Origin: null`. |
| Outbound `POST` `Origin` | `mythseal://app` | `mythseal://app` | Keep `corsEnabled: false` on `mythseal://app` (prevents third-party origins from CORS-reading `mythseal://app` while preserving exact outbound `Origin`). |
| `Access-Control-Expose-Headers: X-Mythseal-Session` | Readable (`ms1.stg-1.probe.rotated`) | Readable (`ms1.stg-1.probe.rotated`) | In-band envelope rotation header works identically to iOS `account-native-transport.mjs`. |
| `window.isSecureContext` | `true` | `true` | Full secure-context APIs available. |
| `navigator.locks` | `true` | `true` | Native Web Locks serialize token refresh across `index.html` and `/stage.html` without single-use refresh replay (§7.1). |
| `crypto.subtle` | `true` | `true` | Available if needed for client hashing; envelope sealing remains server-side. |
| `safeStorage.isEncryptionAvailable()` (macOS) | `true` (encrypt/decrypt round-trip PASS) | `true` (encrypt/decrypt round-trip PASS) | Ready for encrypted envelope storage on macOS Keychain & Windows DPAPI. |

### Linux / Steam Deck `safeStorage` Caveat (Gate Prerequisite)
On Linux / SteamOS (Steam Deck Game Mode), Electron's `safeStorage` uses `kwallet` or `gnome-libsecret`, and falls back to `basic_text` when no desktop keyring daemon is running. Before enabling Steam online accounts (Phase 6 desktop / `0.7.x`):
1. Measure `safeStorage.getSelectedStorageBackend()` on real SteamOS Game Mode hardware.
2. Never silently fall back to plaintext `basic_text` envelope storage on Linux without explicit key protection or OS-session fallback policy reviewed under `PLATFORM-AUTH-DESIGN-2026-12.md`.

---

## 3. Sibling Route `/stage.html` Protocol Readiness

> **Superseded 2026-12-10.** The owner's Decision 1 (a) of 2026-12-09 ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)) keeps the Stage on the web by URL only, and PR #99 built it: the desktop shell no longer serves the Stage. `desktop/src/protocol.mjs` refuses `mythseal://app/stage.html` and `mythseal://app/stage/*` in any letter case (`isStagePath`), `desktop/electron-builder.json` skips `stage.html` and `stage/**` when it copies `dist/`, and the `native` build leaves them out. The Stage is also a sandbox with no account client (Decision 2 (a)), so it never shares a session lock with `index.html`. The 2026-12-03 findings below, and the `/stage.html` note in the §2 table, record the shell as it was then. [STEAM-RELEASE.md](STEAM-RELEASE.md) describes the current rules.

`desktop/src/protocol.mjs` (`resolveBundleAsset`) already serves any regular non-dotfile asset inside the allowlisted `dist/` bundle under `mythseal://app/<path>` while blocking symlinks, traversal, dotfiles, and other hosts:
- `mythseal://app/stage.html` → `text/html; charset=utf-8` (strict `DESKTOP_CSP` applied automatically)
- `mythseal://app/stage/vendor/pixi.min.mjs` → `text/javascript; charset=utf-8`
- Both `index.html` and `stage.html` share the single `mythseal://app` origin (`localStorage`, `IndexedDB`, and `navigator.locks`), matching §7.1's shared-origin requirement with zero protocol changes needed when `stage.html` joins `hosting/public-assets.json`.

---

## 4. Desktop Target Upgrade Checklist (When Steam Joins `0.7.0` or `0.7.x`)

1. Add a dedicated `desktop` build target in `tools/build.mjs` alongside `ios` (leaving `native` offline-only until all store targets pass G6).
2. Open `DESKTOP_CSP` `connect-src` and `isAllowedRequestUrl` exclusively to the build-baked `apiOrigin` (`https://mythseal.com` for Release, `https://staging.mythseal.com` for Staging), never wildcard.
3. Add `mythseal://app` to Worker `NATIVE_ORIGINS` only in the same release that ships in-app desktop account deletion (`display_platform: "desktop"` is already accepted by `private_account.deletion_receipts`).
4. Implement jailed IPC `mythseal:session-{get,set,clear}` backed by Electron `safeStorage` (rejecting `basic_text` fallback on SteamOS unless explicitly approved) + `account-native-transport.mjs`.
5. Keep Steam identity (`ISteamUserAuth/AuthenticateUserTicket`) link-only from a signed-in email-code account in a later phase (§3.2, §7.3).
