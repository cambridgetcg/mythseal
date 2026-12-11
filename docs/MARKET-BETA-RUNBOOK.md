# Mythseal Ring 2 Web T0 Market Beta & Ring 1 Android Runbook

**Owner:** `neon-android` (Chief Market, Economy, Backend & Android Release Engineer)  
**Status (updated 2026-12-10):** Historical Ring 1/Ring 2 runbook retained for local Node gateway (`startMarketBetaServer`) and Android doctor reference. Ring 1 / Ring 2 labels and standalone Node SSE hosting are superseded by the owner's 2026-12-09 decisions: hosted v0.7.0 Trading Post runs inside the apex Cloudflare Worker + Hyperdrive with HTTP polling (`GET /api/v1/ledger/market/events?after=<cursor>`, Decision 5 (a), PR #107), connecting as `game_api_worker` + `SET LOCAL ROLE game_api` (LG5) rather than `game_api` directly — see [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md).

**Council Mandate (historical, 2026-12-03; coordination record only per Decision 32):** Ratified 4–0 unanimous (`ballot#7f14ee`, `ballot#8e11fc`, `ballot#a5db7c`) — run **Ring 1 offline stores** in parallel with **Ring 2 Web-only T0 P2P Market Beta** (`mythseal.com`), with **0 B** added to the Ring 1 client first-screen payload and strict Store Isolation Firewall on `dist/`.

---

## 1. Ring 2 Web T0 Market Beta Architecture (`server/market-beta-gateway.mjs`)

`server/market-beta-gateway.mjs` connects verified browser accounts to the authoritative PostgreSQL 17 market engine without shipping any backend code or Supabase credentials into `dist/`:

- **Fail-Closed Feature Flag:** Refuses all requests with `503 MARKET_BETA_DISABLED` unless `MARKET_BETA_ENABLED=true`.
- **Same-Origin Cookie Session Verification:** Reads `__Host-mythseal-access` & `__Host-mythseal-refresh` (`mythseal-local-*` on explicit loopback dev) and verifies identity via `supabase.auth.setSession()` + `getUser()`. Rotated tokens are written back strictly as `HttpOnly; SameSite=Lax; Secure` cookies; explicit invalid-session errors clear cookies (`401`); transient upstream errors preserve cookies (`503`).
- **Stale-Tab Protection:** Rejects mismatched `X-Mythseal-Account` headers with `409 ACCOUNT_MISMATCH`.
- **Closed-Beta Cohort Gate:** When `MARKET_BETA_INVITE_ONLY=true`, only accounts enabled in `game_ledger.market_beta_allowlist` (or `MARKET_BETA_ALLOWLIST_IDS`) may access Market Beta (`403 BETA_INVITE_REQUIRED`).
- **Per-Account Sliding-Window Rate Limiting:** Enforces `120` reads/min and `30` mutations/min per verified account (`429 RATE_LIMITED` + `Retry-After`).
- **Live PostgreSQL `LISTEN/NOTIFY` SSE (`/api/v1/ledger/market/stream`):** Authenticated per-account event stream capped at 3 concurrent streams per account with 30s heartbeats and strict `recipientId` filtering.
- **Live Economy Health Telemetry (`/api/v1/ledger/market/beta-health`):** Verifies `accounts SUM(coins) === currency_entries SUM(delta)` (or `coinsConserved && cardsConserved`), active stall count, burned coin sink totals, and wash-excluded trades. Accepts either a verified beta session or a constant-time `X-Mythseal-Health-Token` probe header.

### Required Environment Variables (Ring 2 Deployment)
| Variable | Purpose |
|---|---|
| `MARKET_BETA_ENABLED` | Must be `"true"` (fails closed otherwise) |
| `MARKET_BETA_INVITE_ONLY` | `"true"` for Wave-1 closed beta allowlist gating |
| `APP_ORIGIN` | Exact HTTPS origin (e.g., `https://mythseal.com`) |
| `DATABASE_URL` | PostgreSQL 17 connection string using least-privilege `game_api` role |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` | Supabase Auth verification (no service-role key required) |
| `MARKET_BETA_HEALTH_TOKEN` | Optional constant-time ops probe secret for `/api/v1/ledger/market/beta-health` |

---

## 2. Cosmetic Profile Loadout Sync (`20261203080000_market_beta_cosmetics.sql`)

`game_ledger.accounts` stores equipped **`playmat_id`** and **`sleeve_id`** (default `'default'`, validated slug `^[a-z0-9][a-z0-9_-]{0,47}$`), exposed on `POST /api/v1/ledger/market/profile` and `GET /api/v1/ledger/market/profile/:accountId`. This mirrors the live `v0.6.1` Cultural Artifact materials (earlier called `v0.6.2`, label retired per C31; four shipped playmats and three sleeves are exposed under Decision 31 (a) / PR #100) onto Trader Profiles (`名帖`) without mutating offline saves.

---

## 3. Ring 1 Android Release Doctor (`tools/android-release-doctor.mjs`)

Run before cutting any Ring 1 Android Play release:

```sh
node tools/android-release-doctor.mjs --build
```

Verifies all 8 Ring 1 Android invariants:
1. Q1 Release Fence (`7a7d03e` ancestor of `HEAD`).
2. Store Isolation Firewall (`0` server/contract/market/stage/web-account files in `hosting/public-assets.json` or native `dist/`).
3. First-Screen Payload Budget (`< 1.50 MiB` gz; warns below `120 KiB` headroom).
4. `android/app/src/main/AndroidManifest.xml` offline guest hardening (no `INTERNET`, `usesCleartextTraffic="false"`, `game`, `portrait`, `WebView.MetricsOptOut=true`).
5. `capacitor.config.json` hardening (no `server.url`, `CapacitorHttp`/`CapacitorCookies`/`resolveServiceWorkerRequests` disabled).
6. Pinned 64-hex `distributionSha256Sum` + `validateDistributionUrl=true` in `android/gradle/wrapper/gradle-wrapper.properties`.
7. Committed `android/ci/upload_certificate.pem` + `0` tracked `.jks`/`.keystore`/`.p12`/`google-services.json` secrets.
8. `android/app/build.gradle` `com.mythseal.game` namespace/applicationId + env-only `MYTHSEAL_UPLOAD_KEYSTORE` signing gate.
