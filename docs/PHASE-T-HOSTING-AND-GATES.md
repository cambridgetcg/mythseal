# Phase T Trading Post — Hosting Architecture, PITR Decision & Gate Matrix (LG1–LG6, LG9–LG11, G-T)

**Status:** Gate-complete in code, SQL, and tests (quarantined in `supabase/ledger-migrations/` until owner-run staging cutover per PR0.2 & LG10), **except T4**: how ordinary players earn more online cards is an open design decision, so on Postgres a player holds only the 8-card starter roster and cannot trade (account code review 2026-12-04, T4). **Updated 2026-12-07** for the `fix/ledger-trading-gates` branch (review T1–T4), which lands with this documentation; verified on local Postgres 16 only, not yet on Postgres 17 CI or staging.  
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
- **Staging & Capped T0 Preview:** Remain on **Supabase Pro daily backups (RPO 24h, RTO 4h)** at $0 incremental cost, respecting the owner's approved **$50/mo spend cap (OD2d)**.
- **Unrestricted Production Earned-Value Trading:** **7-day Point-in-Time Recovery (PITR, ~$100/mo)** is explicitly gated on a separate owner spend approval **before** lifting beta cohort limits or enabling uncapped real-player value transfer.

---

## 2. Phase T Gate Status Matrix (LG1–LG6, LG9–LG11 & G-T)

| Gate | Requirement (§5.6) | Implementation | Automated Verification |
|---|---|---|---|
| **LG1** | Deleting a player with trade/coin history succeeds; open escrows unwind atomically; history pseudonymized without blocking `auth.users` deletion | `supabase/ledger-migrations/20261203174000_phase_t_gates_lg1_lg6.sql` (`pseudonymize_deleted_trader()` `BEFORE DELETE ON auth.users` trigger, drops `accounts_user_id_fkey`, unwinds open listings/barters/wants/friend-codes, purges PII/wallets/alerts/`market_events`/blocks). **Since review T1 (2026-12-07 branch):** history is keyed by a random `player_id` (primary key of `game_ledger.accounts`); `user_id` is nullable, unique and the only place the auth UUID is stored. The trigger nulls `accounts.user_id`, rotates `public_id` and clears the deleted trainer's handle snapshot; `accounts_user_link_matches_status` makes `user_id` null exactly when the account is deleted. A deleted user's auth id then gets `404 UNKNOWN_ACCOUNT` | `supabase/tests/authoritative_ledger_v1.sql` (scans every column for the erased UUID), `tools/verify-market-postgres.mjs` (`DELETE FROM auth.users` + `mythseal_account_delete` RPC proof) |
| **LG2** | Opaque public player ID (`ms-trd-<12 hex>`); zero auth UUIDs in public responses or SIWE text | `game_ledger.accounts.public_id`, `stripInternalIds()` in `server/ledger-api.mjs` (now exported; every successful ledger response goes through it, and it also drops any string containing a UUID), `formatSiweLinkMessage()` in `server/collectible-protocol.mjs`. Since review T2: passports show previous owners' current handle or public id (a deleted owner shows as 已註銷旅人), notifications name `actorPublicId`, SSE frames carry no `recipientId`/`actorId`, and the profile route accepts only `ms-trd-<12 hex>` ids | `tests/phase-t-ledger-gates.test.mjs`, `tests/phase-t-review-fixes.test.mjs`, `tools/verify-market-postgres.mjs` |
| **LG3** | Platform comes strictly from authenticated session/envelope, never request body | `deriveSessionPlatform(user)` in `server/ledger-api.mjs`; `server/market-beta-gateway.mjs` sets `'web'` on cookie routes and `unsealed.payload.p` (`ios`/`android`/`desktop`) on `/api/native/v1/ledger/*` | `tests/phase-t-ledger-gates.test.mjs` (spoofed `body.platform` ignored on both web & native channels) |
| **LG4** | Client-reported `/battle` route and legacy zero-fee `/listings` write paths removed | Removed from `server/ledger-api.mjs` and `server/ledger-postgres.mjs`; all card XP/ribbons settle via server matches and all P2P stalls burn 5% coin fee | `tests/phase-t-ledger-gates.test.mjs` |
| **LG5** | `LOGIN` role granted `game_api` + unified advisory lock namespace | `game_api_worker` LOGIN role in `20261203174000_phase_t_gates_lg1_lg6.sql`; shared `GAME_LEDGER_ADVISORY_SEED = 20261201` in `server/ledger-postgres.mjs` & `server/market-postgres.mjs` | `supabase/tests/authoritative_ledger_v1.sql`, `tests/phase-t-ledger-gates.test.mjs` |
| **LG6** | Card-conservation audit sits alongside coin audit | `getEconomyAudit()` checks `listedCardAssets === openListingAssets`, `escrowedCardAssets === openEscrowAssets`, `duplicateEscrowAssets === 0`, and `cardsConserved` in both `server/market-postgres.mjs` & `market-core.mjs`; `/beta-health` fails closed (503) if false | `tests/phase-t-ledger-gates.test.mjs`, `tools/verify-market-postgres.mjs`, `tools/simulate-market-economy.mjs` |
| **LG7 / LG8** | Web3 SIWE ERC-1271/6492 & collectible sealing gates | **Web-only** (`STORE_FIREWALL_BLOCKED` 403 on non-web sessions in `server/ledger-api.mjs`); stays out of every store bundle (I3) | `tests/phase-t-ledger-gates.test.mjs`, `tests/native-build.test.mjs` |
| **LG9** | Hosting choice & PITR decision recorded | This document + zero-`node:http` Workers-compatible `createMarketBetaGateway` in `server/market-beta-gateway.mjs` | `tests/phase-t-ledger-gates.test.mjs` |
| **LG10** | Ledger SQL returns only as re-timestamped migration strictly after account migrations | `tools/export-phase-t-migration.mjs` generates monotonic post-`20261212000000` consolidated SQL; `supabase/migrations/` remains quarantined (PR0.2) until owner promotion | `tests/phase-t-ledger-gates.test.mjs`, live Postgres 17 apply verification |
| **LG11** | Apple 1.2 UGC safeguards (no other-player free text in store apps, report + block) | Preset-only notes/bios/handles (`PRESET_TRADE_NOTES`, `PRESET_PROFILE_BIOS`, `PRESET_TRADER_HANDLES`) + append-only `ugc_reports` + `blocked_traders` filtering | `tests/phase-t-ledger-gates.test.mjs`, `tools/verify-market-postgres.mjs` |
| **G-T (OD9)** | App Review account trades ONLY with owner-run counterparty under a coin cap | Fail-closed sandbox guard in `server/ledger-api.mjs` + `getTradeTargetMeta()` on both `CrossPlatformMarket` & `PostgresMarketEngine`. **Since review T3:** the reviewer is identified by the verified session email matched against `REVIEW_EMAIL` (the same secret as the account Worker's OD9(b) sign-in), and every account it touches is flagged `game_ledger.accounts.review_sandbox`, which a trigger stops anyone clearing. `REVIEW_TRADER_COUNTERPARTY_ID` (the owner-run counterparty's auth UUID) and `REVIEW_TRADER_COIN_CAP` (default 500) are required whenever a reviewer or flagged account trades; `REVIEW_TRADER_USER_ID` is now optional (an extra reviewer id). A host without an App Review account sets `REVIEW_TRADING_SANDBOX="off"`; otherwise trade writes answer `503 REVIEW_SANDBOX_UNCONFIGURED`. Targeted trades check the target first (`404 UNKNOWN_LISTING`/`UNKNOWN_BARTER`/`UNKNOWN_WANT`/`UNKNOWN_CODE`), then the sandbox (`503 REVIEW_SANDBOX_MISCONFIGURED`/`REVIEW_SANDBOX_UNAVAILABLE`, `403 REVIEW_COUNTERPARTY_REQUIRED`/`REVIEW_COIN_CAP_EXCEEDED`) | `tests/phase-t-ledger-gates.test.mjs`, `tests/phase-t-review-fixes.test.mjs` |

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
3. Set the `game_api_worker` password out-of-band, never in git and **not** with a plain `ALTER ROLE … PASSWORD` in the SQL editor: staging logs DDL statements, so the password would likely land in the logs (config check D7). Use psql's `\password game_api_worker`, or a SCRAM verifier made on your own machine, and confirm the role is `LOGIN`, `NOINHERIT` and `NOBYPASSRLS`. Then, on each Trading Post host, before enabling `MARKET_BETA_ENABLED="true"`, choose one:
   - (a) the host may see the App Review account: set `REVIEW_EMAIL` (same value as the apex Worker), `REVIEW_TRADER_COUNTERPARTY_ID` (auth UUID of the owner-run counterparty) and `REVIEW_TRADER_COIN_CAP` (e.g. `500`) alongside the OD9(b) review secrets (`REVIEW_TRADER_USER_ID` is optional); or
   - (b) it never will (staging, unless you rehearse the review account there): set `REVIEW_TRADING_SANDBOX="off"`.

   Without one of these, every trade write answers `503 REVIEW_SANDBOX_UNCONFIGURED`.
4. **G-T owner trade.** After both owner accounts claim the starter roster, give one of them a tradable card outside its deck in the SQL editor (owner only; EXECUTE is revoked from every client and API role):
   ```sql
   select game_ledger.operator_grant_card_copy('<owner auth uid>', '<an ms-asset id that account owns>', 'g-t');
   ```
   Optionally set the active deck with `POST /api/v1/ledger/deck` (needs an `Idempotency-Key`; body `{assetIds: [8 distinct ms-asset ids]}`), then trade between the two owner accounts and run the G-T checklist. This makes G-T runnable; it does not give ordinary players tradable cards (T4 above).
