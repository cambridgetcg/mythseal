# Android release pipeline (Keychain + keyless WIF)

Status: `current · 2026-12-03` (Google Play **Internal testing** live for `0.6.0 (100001)`, App ID `4976390157888789818`; `0.6.1 (100002)` latest-design update built and guarded on `android/latest-design-sync`, ready for local Keychain sign & Play Internal upload).

This upgrades Mythseal's Android route to match the zero-static-secrets pattern established in `Mindicraft/slowburn`:

- **Zero static keys at GitHub:** neither the Android upload keystore nor a Google Play service-account JSON key is ever stored in GitHub Secrets.
- **Canonical unsigned AAB in CI (`.github/workflows/android-release.yml`):** runs strictly on `ubuntu-24.04` (1× Linux minutes), enforces the Q1 release fence (`7a7d03e`), runs `npm test` + `npm run build:native` + `cap sync android`, validates the Gradle wrapper (`distributionSha256Sum`), builds `bundleRelease`, checks it with pinned `bundletool` (`1.18.3`) and `tools/android-aab-guard.mjs`, and uploads the unsigned AAB + `.sha256` artifact.
- **Local macOS Keychain signing (`tools/android-key.swift`):** the RSA-4096 upload key (`mythseal-android-upload`) lives only in the owner's login Keychain with zero trusted apps (`-T ""`, so every sign prompts for a one-time **Allow**). Public cert metadata lives in [`android/ci/`](../android/ci/README.md).
- **Keyless GCP Workload Identity Federation (WIF):** optional `play-preflight-wif` job (`environment: android-internal`, `id-token: write`) mints a 600s `androidpublisher` OAuth token using only non-secret repository/environment variables (`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_PLAY_SERVICE_ACCOUNT`) and performs a read-only `internal` track check via `tools/android-play-preflight.mjs` (creating and immediately deleting a temporary edit).
- **Backup route preserved:** `.github/workflows/mobile.yml` and `fastlane/Fastfile` remain untouched so existing `orchard` and workflow tests stay intact.

## Hardening applied to the offline guest Android project

- Synced `@capacitor/filesystem@8.1.5` and `@capacitor/share@8.0.3` into committed `android/app/capacitor.build.gradle` and `android/capacitor.settings.gradle` (matching `ios/App/CapApp-SPM/Package.swift`).
- Pinned `gradle-8.14.3-bin.zip` with `distributionSha256Sum` in `android/gradle/wrapper/gradle-wrapper.properties`.
- Hardened `android/app/src/main/AndroidManifest.xml` for the offline guest app:
  - Removed `android.permission.INTERNET` (bundled assets load via Capacitor's local `WebViewAssetLoader`).
  - Set `android:usesCleartextTraffic="false"`, `android:appCategory="game"`, `android:screenOrientation="portrait"`, and `android.webkit.WebView.MetricsOptOut=true`.
- Hardened `capacitor.config.json`: `loggingBehavior: "debug"`, `CapacitorHttp.enabled: false`, `CapacitorCookies.enabled: false`, `android.resolveServiceWorkerRequests: false` (no `server.url`; remains compatible with `orchard doctor`).

## Rungs proved (2026-12-03, `0.6.1 (100002)` latest-design sync on Apple M2 Air, JDK 21.0.12.1, Android SDK 36)

Synced Android from `v0.6.0` (`744ebe7`) to `origin/main` (`34993ed` — East Asian Cultural Artifact UI `mythseal-artifact.css`, EN/zh-Hant/zh-Hans i18n, WebGL2 playmats, Path A+ pack ritual & sanctuary map, Scenario B WebP assets) and upgraded the Android native shell (`colors.xml`, `#0D211A` adaptive icon background, Android 12+ `Theme.SplashScreen` + `SplashScreen.installSplashScreen(this)` + zero-white-flash `MainActivity`, `capacitor.config.json` `SystemBars.style: "DARK"` + `android:windowLightStatusBar=false`, localized `zh-rTW`/`zh-rHK` `萬象契` & `zh-rCN` `万象契` app names, and 26 frameless deep-jade splash drawables rendered via `tools/render-android-splash.mjs`).

| Rung | Status | Evidence |
| --- | --- | --- |
| `web` | **READY** | `npm test` (883/883 pass); `node tools/android-release-doctor.mjs --build` (8/8 pass, `+149.9 KiB gz` headroom); `npm run build:native` produces 131 public files (manifest `88987b84bc03ac5fb2a7bb176ae566bea213791693b06b722af3d4227cbc1189`, `account-offline.mjs` only, 0 forbidden files) |
| `native-project` | **READY** | `./node_modules/.bin/cap sync android` clean (`@capacitor/filesystem@8.1.5`, `@capacitor/share@8.0.3`); `node tools/render-android-splash.mjs --verify` (26/26 opaque RGB PNGs, `2.63 MiB` total) |
| `unsigned-aab` | **READY** | `./android/gradlew -p android --no-daemon bundleRelease -PmythsealVersionCode=100002 -PmythsealVersionName=0.6.1` builds `app-release.aab` (**`10.7 MiB`** / `11,247,678 B`, `-85%` vs `72 MB` on `0.6.0`; DEX `7,386,500 B < 8 MiB`; empty `base/lib/`; unsigned SHA-256 `0d091950b337776e6e5ec8458543db3fd168d44c681ac078ffb24ebd5a21c96d`); pinned `bundletool 1.18.3 validate` + `tools/android-aab-guard.mjs --expect-unsigned` pass on both Gradle merged XML and `bundletool dump manifest` (`com.mythseal.game`, `versionCode=100002`, `versionName=0.6.1`, `targetSdkVersion=36`, `minSdkVersion=24`, no `INTERNET`, `usesCleartextTraffic=false`, `portrait`/`1`, `game`/`0`, `MetricsOptOut=true`, localized `app_name` in `zh-TW`/`zh-HK`/`zh-CN`) |
| `rehearsal-signed-aab` | **READY** | Isolated `/tmp` scratch keychain via `tools/android-key.swift make/has/cert/sign`: RSA-4096 SHA256withRSA signed AAB verified with `jarsigner -verify -strict` (exit 4, self-signed, 0 other warnings) and `tools/android-aab-guard.mjs --expect-signed --verify-cert` |
| `emulator` | **READY** | Local Android 36 (`arm64-v8a`, `pixel_6`, Apple M2 Metal Vulkan) installed split APKs built directly from `0.6.1 (100002)` Release AAB via `bundletool install-apks` (`splits=[base, config.en, config.xxhdpi]`, `0` `INTERNET` permission); cold launch succeeded with `0` crashes/`AndroidRuntime`/`Uncaught` errors; visually verified Cultural Artifact Sanctuary (`洞府`), Pack Market (`有緣市集 · 西行秘匣`), Sanctuary Map (`萬象行卷`), and white status bar icons on `#0D211A` deep jade after pinning `SystemBars.style: "DARK"` |

## Rungs proved (2026-12-01, local on Apple M2 Air, JDK 21.0.12.1, Android SDK 36)

| Rung | Status | Evidence |
| --- | --- | --- |
| `web` | **READY** | `npm test` green on `main`; `npm run build:native` produces 94 public files (`account-offline.mjs` only, zero web account files, `PRIVACY_URL` wired to live `https://mythseal.com/privacy.html`) |
| `native-project` | **READY** | `cap sync android` clean (`@capacitor/filesystem`, `@capacitor/share`); static Android conformance guards pass |
| `unsigned-aab` | **READY** | `./android/gradlew -p android --no-daemon bundleRelease` builds `app-release.aab` (72 MB, DEX 7,386,060 B < 8 MiB, empty `base/lib/`); `tools/android-aab-guard.mjs` checks merged Gradle XML and `bundletool dump manifest` compiled enums (`com.mythseal.game`, `targetSdkVersion=36`, no `INTERNET`, `usesCleartextTraffic=false`, `portrait`/`1`, `game`/`0`, `MetricsOptOut=true`) |
| `rehearsal-signed-aab` | **READY** | Scratch keychain outside git tree (`/tmp`) via `tools/android-key.swift make/has/cert/sign`: RSA-4096 SHA256withRSA signed AAB verified with `jarsigner -verify -strict` (exit 4, self-signed upload cert, 0 other warnings) and `tools/android-aab-guard.mjs --expect-signed --verify-cert` |
| `privacy-url` | **READY** | `https://mythseal.com/privacy.html` live (HTTP 200 → `/privacy`, deployed in `v0.5.2` / PR #30, `orchard doctor mythseal --online` READY): Mindicraft Limited (`13782045`), St. Johns Innovation Centre, Cowley Road, Cambridge, England, CB4 0WS; ICO line omitted until registered; `hello@mindicraft.com` confirmed active (`privacy@mindicraft.com` to be added once Workspace alias is live) |
| `login-upload-key` | **READY** | `mythseal-android-upload` (RSA-4096, SHA256withRSA, valid until `2056-11-23`, access-list trusts 0 apps) created in login Keychain on MacBook Air; public cert committed at `android/ci/upload_certificate.pem` (`78:8F:6D:56:AB:85:57:AA:F6:87:92:C9:D8:CF:B9:B8:16:A3:6E:1F:9C:C8:2E:B2:A8:E7:AD:84:A2:78:5B:11`) |
| `play-internal` | **READY** | `Mythseal` (`com.mythseal.game`, App ID `4976390157888789818`, `en-GB`, Game, Free, Merchant profile untouched) live on Google Play Internal Testing (`Active / Available to internal testers`, Release `0.6.0 (100001)`, `targetSdk 36`, `minSdk 24+`, 0 errors; signed AAB SHA-256 `11b4a3335a8ac86421c0bad256b873e434b23e73f9bba0768fa3a42dc0eb507c`). Play App Signing upload cert matches `android/ci/upload_certificate.pem` identically; Play-managed App Signing Key SHA-256 `C0:E3:A4:69:3A:FC:14:78:3B:61:45:7A:1A:22:14:5F:2E:2F:6A:F7:D6:6A:8C:08:17:A1:85:F3:B8:8B:83:B2`; Android Developer Verification `Registered` (`2026-12-01`); tester list `Mindicraft internal` (opt-in: `https://play.google.com/apps/internaltest/4701668961519651782`); GitHub environment `android-internal` configured (`main`, `android-int-*`, `MOBILE_BUILD_OFFSET=100000`) |
| `emulator` / `device` | **NOT RUN** | No Android emulator or physical Android device install yet (owner to add personal Android Google account to `Mindicraft internal` and install via opt-in link); native Android Back (`@capacitor/app` + predictive back) remains open in [MOBILE-RELEASE.md](MOBILE-RELEASE.md) |
| `wif-preflight` | **BLOCKED (owner act)** | `android-internal` GitHub environment is created; awaiting owner's first-time Google Cloud Platform Terms of Service acceptance for `play-owner@mindicraft.com`, GCP project + WIF pool/provider + Play Console service-account invite (testing tracks only), and setting `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_PLAY_SERVICE_ACCOUNT` on `android-internal` |

## Owner commands

1. **Upload key (already created on the MacBook Air — only run once per signing Mac):**
   ```sh
   swift -suppress-warnings tools/android-key.swift make --login
   ```
   Public cert metadata is committed at `android/ci/upload_certificate.pem` and `android/ci/identity.txt`. Never export the private key.
2. **Sign a CI-built unsigned AAB locally:**
   ```sh
   shasum -a 256 -c mythseal-android-unsigned.aab.sha256
   swift -suppress-warnings tools/android-key.swift sign --aab mythseal-android-unsigned.aab --login
   node tools/android-aab-guard.mjs mythseal-android-unsigned.aab --expect-signed --verify-cert android/ci/upload_certificate.pem
   ```
   Click **Allow** (never **Always Allow**) at the macOS Keychain prompt.
3. **Upload to Google Play Internal testing:** upload the locally signed AAB to the **Internal testing** track in Play Console (first upload `0.6.0 (100001)` is live and verified against `android/ci/upload_certificate.pem`). Once GCP ToS is accepted for `play-owner@mindicraft.com`, configure `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_PLAY_SERVICE_ACCOUNT` on the `android-internal` GitHub environment to enable keyless read-only preflights.
