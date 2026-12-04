# Phase T Trading Post — Hosting Architecture, PITR Decision & Gate Matrix (LG1–LG6, LG9–LG11, G-T)

**Status:** Gate-complete in code, SQL, and tests (quarantined in `supabase/ledger-migrations/` until owner-run staging cutover per PR0.2 & LG10).  
**Design of Record:** `docs/PLATFORM-AUTH-DESIGN-2026-12.md` (§5.6, §9 Phase T & G-T, OD2d, OD2e, OD9).

---

## 1. LG9 Hosting Choice & PITR Decision Record

### Hosting Choice: Dual-Target Gateway (`server/market-beta-gateway.mjs`)

`server/market-beta-gateway.mjs` is engineered with zero top-level Node-only imports (pure WebCrypto + Fetch; `node:http` is loaded lazily only inside `startMarketBetaServer`), allowing Mythseal to deploy on either target without rewriting business logic:

| Dimension | Option A: Dedicated Node 22 Host in London (`eu-west-2`) *(Recommended for v0.7.0 T0)* | Option B: Cloudflare Workers + Hyperdrive *(Zero-Server Fallback)* |
|---|---|---|
| **Co-location with Supabase London** | Same region (`eu-west-2`), sub-5 ms DB RTT | Edge PoP → Hyperdrive → Supabase London |
| **PostgreSQL `LISTEN/NOTIFY` SSE** | Native (`startMarketBetaServer` + `/api/v1/ledger/market/stream`) | **Not supported by Hyperdrive**; clients use bounded HTTP polling on `/api/v1/ledger/market/notifications?since=` |
| **Database Credential Scoping (LG5)** | Connects as `game_api_worker` (`LOGIN NOINHERIT`), switches via `SET LOCAL ROLE game_api` per transaction | Same (`game_api_worker` in Hyperdrive connection string) |
| **Web + Native Auth Carriers (I1 / LG3)** | `/api/v1/ledger/*` (web HttpOnly cookies) + `/api/native/v1/ledger/*` (`Authorization: Mythseal ms1...` + `NATIVE_ORIGINS` CORS) | Identical (`createMarketBetaGateway` handles both) |
| **Monthly Cost vs OD2d ($50/mo Cap)** | ~$5–$7/mo (small London Node container, fits inside cap alongside Supabase Pro $25 + Workers Paid $5) | $0 incremental (included in Workers Paid $5/mo) |

**Decision (LG9):**
1. **Staging & v0.7.0 T0 Launch:** Start on **Cloudflare Workers + Hyperdrive** (`createMarketBetaGateway`, polling `/notifications?since=`) if staying strictly within the $50/mo spend cap alongside Resend Pro ($20) + Supabase Pro ($25) + Workers Paid ($5) — OR run a **$5/mo London Node 22 host** (`startMarketBetaServer`) when Resend stays on Free/lower tier or the owner approves real-time SSE push alerts. Both paths share 100% of the gateway, auth, review sandbox, and SQL engine code.
2. **Database Role (LG5):** Always connect with the dedicated least-privilege `game_api_worker` LOGIN role (`NOINHERIT`, `NOBYPASSRLS`, `NOSUPERUSER`, password stored out-of-band on staging/production; zero access to `private_backup.*`, `private_account.*`, or `auth.*`).

### PITR Decision (LG9 / OD2e)
- **Staging & Capped T0 Preview:** Remain on **Supabase Pro daily backups (RPO 24h, RTO 4h)** at $0 incremental cost, respecting Founder Yu's approved **$50/mo spend cap (OD2d)**.
- **Unrestricted Production Earned-Value Trading:** **7-day Point-in-Time Recovery (PITR, ~$100/mo)** is explicitly gated on a separate owner spend approval **before** lifting beta cohort limits or enabling uncapped real-player value transfer.

---

## 2. Phase T Gate Status Matrix (LG1–LG6, LG9–LG11 & G-T)

| Gate | Requirement (§5.6) | Implementation | Automated Verification |
|---|---|---|---|
| **LG1** | Deleting a player with trade/coin history succeeds; open escrows unwind atomically; history pseudonymized without blocking `auth.users` deletion | `supabase/ledger-migrations/20261203174000_phase_t_gates_lg1_lg6.sql` (`pseudonymize_deleted_trader()` `BEFORE DELETE ON auth.users` trigger, drops `accounts_user_id_fkey`, unwinds open listings/barters/wants/friend-codes, purges PII/wallets/alerts/`market_events`/blocks) | `supabase/tests/authoritative_ledger_v1.sql`, `tools/verify-market-postgres.mjs` (live Postgres 17 `DELETE FROM auth.users` + `mythseal_account_delete` RPC proof) |
| **LG2** | Opaque public player ID (`ms-trd-<12 hex>`); zero auth UUIDs in public responses or SIWE text | `game_ledger.accounts.public_id`, `stripInternalIds()` in `server/ledger-api.mjs`, `formatSiweLinkMessage()` in `server/collectible-protocol.mjs` | `tests/phase-t-ledger-gates.test.mjs`, `tools/verify-market-postgres.mjs` |
| **LG3** | Platform comes strictly from authenticated session/envelope, never request body | `deriveSessionPlatform(user)` in `server/ledger-api.mjs`; `server/market-beta-gateway.mjs` sets `'web'` on cookie routes and `unsealed.payload.p` (`ios`/`android`/`desktop`) on `/api/native/v1/ledger/*` | `tests/phase-t-ledger-gates.test.mjs` (spoofed `body.platform` ignored on both web & native channels) |
| **LG4** | Client-reported `/battle` route and legacy zero-fee `/listings` write paths removed | Removed from `server/ledger-api.mjs` and `server/ledger-postgres.mjs`; all card XP/ribbons settle via server matches and all P2P stalls burn 5% coin fee | `tests/phase-t-ledger-gates.test.mjs` |
| **LG5** | `LOGIN` role granted `game_api` + unified advisory lock namespace | `game_api_worker` LOGIN role in `20261203174000_phase_t_gates_lg1_lg6.sql`; shared `GAME_LEDGER_ADVISORY_SEED = 20261201` in `server/ledger-postgres.mjs` & `server/market-postgres.mjs` | `supabase/tests/authoritative_ledger_v1.sql`, `tests/phase-t-ledger-gates.test.mjs` |
| **LG6** | Card-conservation audit sits alongside coin audit | `getEconomyAudit()` checks `listedCardAssets === openListingAssets`, `escrowedCardAssets === openEscrowAssets`, `duplicateEscrowAssets === 0`, and `cardsConserved` in both `server/market-postgres.mjs` & `market-core.mjs`; `/beta-health` fails closed (503) if false | `tests/phase-t-ledger-gates.test.mjs`, `tools/verify-market-postgres.mjs`, `tools/simulate-market-economy.mjs` |
| **LG7 / LG8** | Web3 SIWE ERC-1271/6492 & collectible sealing gates | **Web-only** (`STORE_FIREWALL_BLOCKED` 403 on non-web sessions in `server/ledger-api.mjs`); stays out of every store bundle (I3) | `tests/phase-t-ledger-gates.test.mjs`, `tests/native-build.test.mjs` |
| **LG9** | Hosting choice & PITR decision recorded | This document + zero-`node:http` Workers-compatible `createMarketBetaGateway` in `server/market-beta-gateway.mjs` | `tests/phase-t-ledger-gates.test.mjs` |
| **LG10** | Ledger SQL returns only as re-timestamped migration strictly after account migrations | `tools/export-phase-t-migration.mjs` generates monotonic post-`20261212000000` consolidated SQL; `supabase/migrations/` remains quarantined (PR0.2) until owner promotion | `tests/phase-t-ledger-gates.test.mjs`, live Postgres 17 apply verification |
| **LG11** | Apple 1.2 UGC safeguards (no other-player free text in store apps, report + block) | Preset-only notes/bios/handles (`PRESET_TRADE_NOTES`, `PRESET_PROFILE_BIOS`, `PRESET_TRADER_HANDLES`) + append-only `ugc_reports` + `blocked_traders` filtering | `tests/phase-t-ledger-gates.test.mjs`, `tools/verify-market-postgres.mjs` |
| **G-T (OD9)** | App Review account trades ONLY with owner-run counterparty under a coin cap | Fail-closed `REVIEW_TRADER_USER_ID` / `REVIEW_TRADER_COUNTERPARTY_ID` / `REVIEW_TRADER_COIN_CAP` sandbox guard in `server/ledger-api.mjs` + `getTradeTargetMeta()` on both `CrossPlatformMarket` & `PostgresMarketEngine` | `tests/phase-t-ledger-gates.test.mjs` |

---

## 3. Owner-Run LG10 Promotion Flow (After Staging G1–G5 Pass)

1. Dry-run and verify the consolidated re-timestamped migration against disposable Postgres 17:
   ```bash
   node tools/export-phase-t-migration.mjs --out /tmp/phase-t-preview.sql
   ```
2. When ready to promote Phase T onto staging (and later production, after G-T passes on staging):
   ```bash
   node tools/export-phase-t-migration.mjs --promote
   ```
   This writes a single monotonic migration (strictly newer than `20261212000000_account_controls.sql`) into `supabase/migrations/` so `supabase db push --db-url ...` applies cleanly without `--include-all`.
3. Set `game_api_worker` password out-of-band in the staging/production SQL editor (never in git), configure `REVIEW_TRADER_USER_ID`, `REVIEW_TRADER_COUNTERPARTY_ID`, and `REVIEW_TRADER_COIN_CAP` (e.g. `500`) alongside OD9(b) review secrets, and run the G-T checklist before enabling `MARKET_BETA_ENABLED="true"`.
