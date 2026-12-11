# iOS Native Auth Spike Report (`v0.7.0` Phase 5)

**Date:** 2026-12-03  
**Owner:** Seat 1 (`orchard-ios`)  
**Canonical Auth Spec:** `PLATFORM-AUTH-DESIGN-2026-12.md` (§4.3, §5.4a, §7.2, §9 Phase 5–6, §11.2)  
**Test Environment:** macOS Apple Silicon host · Xcode `27.1` (`iPhoneSimulator27.1.sdk`) · iOS `27.0` Simulator (`iPhone 18 Pro`, UDID `7D10F7C7-17E9-4768-8ADA-F35453A31BC3`) · Capacitor `8.5.3` · Node `26.0.0`

---

## 1. Purpose

Resolve every iOS `[unknown]` item in `PLATFORM-AUTH-DESIGN-2026-12.md` §11.2 empirically inside a real booted iOS WKWebView (`capacitor://localhost`), and land the zero-dependency in-target Swift plugin (`MythsealSessionPlugin.swift` + `MythsealBridgeViewController.swift`) so Phase 6 (`--target ios`) can wire the account transport cleanly as soon as Phase 5's `/api/native/v1/*` server routes land.

No account code ships to web/native JS bundles in this PR (`npm run build:native` remains offline guest-only, `NSPrivacyCollectedDataTypes` stays empty until Phase 6 flips the `ios` build target).

---

## 2. Empirical Results Matrix (§11.2 Closure)

| §11.2 Item | Measured Result on iOS 27.0 WKWebView (`capacitor://localhost`) | Verdict & Spec Impact |
|---|---|---|
| **In-target Swift plugin registration from `SceneDelegate` in Capacitor 8.5.3** | `SceneDelegate` instantiates `MythsealBridgeViewController` (subclassing `CAPBridgeViewController`), which overrides `capacitorDidLoad()` to call `bridge?.registerPluginInstance(MythsealSessionPlugin())`. `CAPBridgeViewController.loadView()` invokes `capacitorDidLoad()` before `loadWebView()`, and `JSExport.exportJS` injects an `.atDocumentStart` `WKUserScript`. Observed **`prePluginRegistered: true`** in an early `<head>` script before app JS executed. | **VERIFIED.** Zero third-party SPM packages needed; classic `project.pbxproj` (`// !$*UTF8*$!`) stays intact and `orchard conform mythseal --check` passes clean. |
| **`window.isSecureContext` and `navigator.locks` at `capacitor://localhost`** | `location.origin === "capacitor://localhost"`, **`window.isSecureContext === true`**, **`typeof navigator.locks?.request === "function"`**. Two concurrent `navigator.locks.request()` calls serialized strictly FIFO: `["enter-1", "exit-1", "enter-2", "exit-2"]`. | **VERIFIED.** No JS fallback lock is required on iOS 16+. |
| **Debug build bridge log leaking `ms1.` envelopes** | **Run 1 (`loggingBehavior: "debug"`):** Capacitor `native-bridge.js:908-939` logged plugin payloads directly to Simulator console (`consoleBytes: 6668`, **`canaryLeaksInDebugLog: 1`**): `⚡️  TO JS {"envelope":"ms1.stg-1.secret-canary-envelope-42"}`.<br>**Run 2 (`ios.loggingBehavior: "none"`):** `window.Capacitor.isLoggingEnabled === false`, `consoleBytes: 326`, **`canaryLeaksWithLoggingNone: 0`**. | **VERIFIED & MITIGATED.** Confirmed real leak under default `"debug"` config; `"ios": { "loggingBehavior": "none" }` committed in `capacitor.config.json` and guarded in `tests/native-projects.test.mjs`. |
| **CORS + `Access-Control-Expose-Headers: X-Mythseal-Session` from `capacitor://localhost`** | WKWebView sent `OPTIONS` preflight with `Origin: capacitor://localhost` and `Access-Control-Request-Headers: authorization,content-type,mythseal-client,x-mythseal-account,x-mythseal-binding`. Across HTTP **`200`, `401` (`cleared`), `409`, `426`, and `503`**, `response.headers.get('X-Mythseal-Session')` returned the exact server value (`"ms1.stg-1.rotated-canary-200"`, `"cleared"`, `"ms1.stg-1.err-canary-409"`, `"ms1.stg-1.err-canary-426"`, `"ms1.stg-1.err-canary-503"`), and the server received `Origin: capacitor://localhost` on every call. | **VERIFIED.** Confirms §4.3 / §5.4a carrier design works natively across every status class in WKWebView when `Access-Control-Allow-Origin` and `Access-Control-Expose-Headers` are emitted on every response (including errors). |
| **§7.2 generated `<meta http-equiv="Content-Security-Policy">` on live Mythseal UI** | Injected exact §7.2 CSP (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' <apiOrigin>; object-src 'none'; base-uri 'none'; form-action 'none'`) into the Simulator bundle and drove live Home Lobby + WebGL2 Sanctuary canvas + Backpack + Card Passport (`同行記` / `靈韻`) + World Map + Battle launch. **`cspViolations: []` (0 violations)**, **`errors: []` (0 runtime errors)**. | **VERIFIED for current `index.html` shell.** **Forward note for Phase 6:** Re-test `/stage.html` (PixiJS Path B) under this exact meta CSP once merged, as PixiJS shaders/asset loaders can occasionally touch `unsafe-eval` or `blob:` unless configured for strict CSP. |
| **Keychain (`AfterFirstUnlockThisDeviceOnly`) CRUD, cold relaunch & reinstall hygiene (`UserDefaults` `CA92.1`)** | Fresh install: `get() -> null`; `set(canary) -> ok: true`; `get() -> canary`; 9,000-byte payload rejected with `envelope_too_large` (8 KiB guard); `clear() -> ok: true` + `null` while keeping `bk` intact.<br>**Cold relaunch (Run 1b, no uninstall):** envelope persisted (`"ms1.stg-1.reinstall-survival-canary"`) and `bk` stayed identical (`bkUnchanged: true`).<br>**Uninstall + Reinstall (Run 2):** `UserDefaults` install marker triggered `ensureFreshInstallState()`, returning `initial.envelope === null` and rotating `bk` (`bkRotatedOnReinstall: true`). | **VERIFIED in Simulator.** `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1`) declared in `PrivacyInfo.xcprivacy`. Physical-device G6 still verifies real hardware Keychain persistence across uninstall/reinstall. |
| **Secure Enclave `bk` / `dk` behavior & §5.4a cryptographic interoperability (`ieee-p1363`)** | **Important Apple Silicon Simulator discovery:** `SecureEnclave.isAvailable === true` on Apple Silicon iOS 27.0 Simulator!<br>• **`bk`** (`kSecAttrTokenIDSecureEnclave` + `.privateKeyUsage` + `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) **succeeded in virtual Secure Enclave** (`bkHardware: true`, 91-byte SPKI P-256 export).<br>• **`dk`** (`kSecAttrTokenIDSecureEnclave` + `[.privateKeyUsage, .userPresence]` + `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly`) failed with **`NSOSStatusErrorDomain:-25293` (`errSecAuthFailed`)** because `biometryAvailable: false` (unenrolled Face ID) even though `LAContext().canEvaluatePolicy(.deviceOwnerAuthentication)` reported `passcodeSet: true`.<br>• **Crypto verification against Node `node:crypto` (`crypto.verify('sha256', ..., { key: spki, dsaEncoding: 'ieee-p1363' }, raw64)`):**<br>  1. `signBinding` with envelope (real hardware `bk`, `hardware: true`): **`verified: true`**, **`tamperedRejected: true`**, `rawSigBytes: 64`, `spkiBytes: 91`.<br>  2. `signPresence` on `/api/native/v1/account/delete` (Simulator-only `#if targetEnvironment(simulator)` opt-in software key): **`verified: true`**, **`tamperedRejected: true`**, `rawSigBytes: 64`, `spkiBytes: 91`.<br>  3. `signBinding` after `clear()` (real hardware `bk`, `hardware: true`): **`verified: true`**, `envHash: "-"`. | **VERIFIED + SPEC HARDENING.** See §3 below for two concrete §4.3 / §5.4a implementation notes fed back to `claude-platform-design` and `neon-android`. |

---

## 3. Concrete Spec Notes for `PLATFORM-AUTH-DESIGN-2026-12.md` & Phase 5/6 Implementers

1. **Do not infer `dk` availability from `LAContext.canEvaluatePolicy(.deviceOwnerAuthentication)` alone (§4.3):**  
   On iOS 27.0 Simulator, `canEvaluatePolicy(.deviceOwnerAuthentication)` returns `true` (`passcodeSet: true`) while `SecKeyCreateRandomKey` with `kSecAttrTokenIDSecureEnclave` + `.userPresence` + `WhenPasscodeSetThisDeviceOnly` returns `errSecAuthFailed (-25293)` when biometry is unenrolled. `MythsealSessionPlugin.deviceKeys()` handles this fail-safe by returning `dk: null` (with diagnostic `dkUnavailableReason`) and **never** silently downgrading `dk` to a non-presence key on physical builds (`#if targetEnvironment(simulator)` compiles out the test software fallback completely on `arm64` device archives). That guarantees devices without usable presence cleanly take the Worker's email step-up path (§4.7).
2. **`bk` / `dk` public key wire encoding (§5.4a):**  
   `MythsealSessionPlugin` exports P-256 public keys as **base64url-encoded ASN.1 SubjectPublicKeyInfo (SPKI DER, 91 bytes: 26-byte P-256 SPKI header + 65-byte uncompressed X9.63 `04 || x || y`)**, and converts iOS's ASN.1 DER ECDSA signature (`SecKeyCreateSignature(..., .ecdsaSignatureMessageX962SHA256)`) into **64-byte IEEE P1363 raw `r || s`** encoded as base64url in `v1.<unix_seconds>.<sig_b64url>`. This matches Cloudflare Workers WebCrypto (`crypto.subtle.importKey('spki', ..., { name: 'ECDSA', namedCurve: 'P-256' })` + `crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ...)` — which expects raw 64-byte IEEE P1363 signatures!) and Node `crypto.verify(..., { dsaEncoding: 'ieee-p1363' })` bit-for-bit.
3. **Never silently create `dk` inside `signPresence`:**  
   `signPresence` only signs with an already-provisioned `dk` (registered via `deviceKeys()` at sign-in); if absent it rejects with `presence_unavailable` so the client immediately falls back to step-up email code rather than minting an unregistered key.
4. **Remaining physical-device G6 checks (not testable on Simulator):**  
   - Real Face ID & Touch ID prompts on `signPresence` + biometry-locked-out passcode fallback.
   - Physical iPhone with no device passcode confirming `passcodeSet: false` and `dk: null`.
   - Physical iPhone uninstall/reinstall confirming `UserDefaults` marker wipes Keychain items surviving OS uninstall.
   - Staging (`com.mythseal.game.staging`) and Release (`com.mythseal.game`) side-by-side install isolation (OD4c).

---

## 4. Files Landed in This Spike PR

- `ios/App/App/MythsealSessionPlugin.swift` — In-repo Capacitor 8.5.3 plugin (`get`, `set`, `clear`, `deviceKeys`, `signBinding`, `signPresence`, Keychain `AfterFirstUnlockThisDeviceOnly`, `UserDefaults` reinstall hygiene, Secure Enclave P-256 + DER→IEEE-P1363 encoder).
- `ios/App/App/MythsealBridgeViewController.swift` — `CAPBridgeViewController` subclass registering `MythsealSessionPlugin` in `capacitorDidLoad()`.
- `ios/App/App/SceneDelegate.swift` — Instantiates `MythsealBridgeViewController()`.
- `ios/App/App/Info.plist` — Adds `NSFaceIDUsageDescription` (zh-Hant).
- `ios/App/App/PrivacyInfo.xcprivacy` — Adds `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1`); keeps `NSPrivacyCollectedDataTypes` empty until Phase 6.
- `ios/App/App.xcodeproj/project.pbxproj` — Adds both Swift source files to the `App` target (classic UTF-8 pbxproj format preserved).
- `capacitor.config.json` — Sets `ios.loggingBehavior: "none"` to prevent `ms1.` envelope leaks in Debug consoles.
- `tests/native-projects.test.mjs` — Static CI guards for plugin wiring, Keychain/SE attributes, `NSFaceIDUsageDescription`, `CA92.1`, and `ios.loggingBehavior === "none"`.

---

## 5. Phase 6 `--target ios` Build Target Contract (`tools/build.mjs`)

Implemented in `tools/build.mjs` while keeping `--target web` and `--target native` (Android / Steam offline builds per OD16) byte-for-byte unchanged:

- **Commands:**
  - Production iOS Release (enforces `apiOrigin === "https://mythseal.com"`): `npm run build:ios` (`node tools/build.mjs --target ios --release-guard`)
  - Staging iOS TestFlight (OD4c): `npm run build:ios:staging` (`node tools/build.mjs --target ios --api-origin https://staging.mythseal.com`)
- **Generated §7.2 meta CSP:** `generateIosCsp()` reads `hosting/_headers` directly, strips `frame-ancestors`, expands `connect-src 'self'` → `connect-src 'self' <apiOrigin>`, and injects `<meta http-equiv="Content-Security-Policy" content="...">` into every shipped `.html` page (covering both `index.html` and future sibling routes like `/stage.html`).
- **Generated `dist/build-config.mjs` & `release.json`:** Emits `{ target: "ios", accounts: "native", apiOrigin }` (SHA-256 verified in `release.json`) alongside `accountsMode: "native"` and `cspConnectSrc: apiOrigin` so `app.mjs` and `account-native-transport.mjs` can flip cleanly once Phase 5 `/api/native/v1/*` lands.
- **Mechanical Store Isolation Firewall (§7.4):** Both `native` and `ios` targets fail closed before writing `dist/` if any `server/`, `contracts/`, wallet, or `viem` symbol appears in any shipped bundle file.
- **Deferred until Phase 6 cutover (coupled to `orchard` manifest):** Adding the OD4c `Staging` Xcode configuration (`com.mythseal.game.staging`), branching `ios/App/ci_scripts/ci_post_clone.sh` on `CI_WORKFLOW`, and adding `NSPrivacyCollectedDataTypes` to `PrivacyInfo.xcprivacy` happen together with the external `orchard` manifest (`orchard/apps/mythseal.json`) update once Phase 5 `/api/native/v1/*` and `account-native-transport.mjs` are ready.

