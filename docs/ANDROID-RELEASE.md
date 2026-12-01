# Android release pipeline (Keychain + keyless WIF)

Status: `current · 2026-12-01` (branch `android/keychain-wif-pipeline`, draft PR #29 — not merged or uploaded to Google Play).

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

## Rungs proved (2026-12-01, local on Apple M2 Air, JDK 21.0.12.1, Android SDK 36)

| Rung | Status | Evidence |
| --- | --- | --- |
| `web` | **READY** | `npm test` 777/777 pass; `npm run build:native` produces 94 public files (`account-offline.mjs` only, zero web account files, `PRIVACY_URL` wired to live `https://mythseal.com/privacy.html`) |
| `native-project` | **READY** | `cap sync android` clean (`@capacitor/filesystem`, `@capacitor/share`); static Android conformance guards pass |
| `unsigned-aab` | **READY** | `./android/gradlew -p android --no-daemon bundleRelease` builds `app-release.aab` (72 MB, DEX 7,386,060 B < 8 MiB, empty `base/lib/`); `tools/android-aab-guard.mjs --expect-unsigned --manifest ...` passes (merged manifest confirms `com.mythseal.game`, `targetSdkVersion=36`, no `INTERNET`, `usesCleartextTraffic=false`, `portrait`, `MetricsOptOut=true`) |
| `rehearsal-signed-aab` | **READY** | Scratch keychain outside git tree (`/tmp`) via `tools/android-key.swift make/has/cert/sign`: RSA-4096 SHA256withRSA signed AAB verified with `jarsigner -verify -strict` (exit 4, self-signed upload cert, 0 other warnings) and `tools/android-aab-guard.mjs --expect-signed --verify-cert` |
| `privacy-url` | **READY** | `https://mythseal.com/privacy.html` live (HTTP 200 → `/privacy`, deployed in `v0.5.2` / PR #30): Mindicraft Limited (`13782045`), St. Johns Innovation Centre, Cowley Road, Cambridge, England, CB4 0WS; ICO line omitted until registered; `hello@mindicraft.com` confirmed active (`privacy@mindicraft.com` to be added once Workspace alias is live) |
| `emulator` / `device` | **NOT RUN** | No Android emulator or physical Android device run yet; native Android Back (`@capacitor/app` + predictive back) remains open in [MOBILE-RELEASE.md](MOBILE-RELEASE.md) |
| `login-upload-key` | **READY** | `mythseal-android-upload` (RSA-4096, SHA256withRSA, valid until `2056-11-23`, access-list trusts 0 apps) created in login Keychain on MacBook Air; public cert committed at `android/ci/upload_certificate.pem` (`78:8F:6D:56:AB:85:57:AA:F6:87:92:C9:D8:CF:B9:B8:16:A3:6E:1F:9C:C8:2E:B2:A8:E7:AD:84:A2:78:5B:11`) |
| `play-internal` | **BLOCKED (owner act)** | `MOBILE_BUILD_OFFSET=100000` is set at repo level; still pending: Play Console publishing entity confirmation, Play Console app creation + first manual AAB upload (`com.mythseal.game`), and `android-internal` WIF variables (`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_PLAY_SERVICE_ACCOUNT`) |

## Owner commands (when ready)

1. **Create the real upload key once (on the chosen signing Mac):**
   ```sh
   swift -suppress-warnings tools/android-key.swift make --login
   ```
   Commit only the public files it writes (`android/ci/upload_certificate.pem` and `android/ci/identity.txt`). Never export the private key.
2. **Sign a CI-built unsigned AAB locally:**
   ```sh
   shasum -a 256 -c mythseal-android-unsigned.aab.sha256
   swift -suppress-warnings tools/android-key.swift sign --aab mythseal-android-unsigned.aab --login
   node tools/android-aab-guard.mjs mythseal-android-unsigned.aab --expect-signed --verify-cert android/ci/upload_certificate.pem
   ```
   Click **Allow** (never **Always Allow**) at the macOS Keychain prompt.
3. **First Play Console upload:** upload the signed AAB by hand to the **Internal testing** track in Play Console (Play API cannot create an app or perform the very first upload), confirm the Play Console upload certificate SHA-256 equals `android/ci/identity.txt`, then configure `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_PLAY_SERVICE_ACCOUNT` on the `android-internal` GitHub environment for keyless read-only preflights.
