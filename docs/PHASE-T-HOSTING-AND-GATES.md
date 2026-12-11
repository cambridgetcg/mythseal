# Phase T Trading Post — Hosting Architecture, PITR Decision & Gate Matrix (LG1–LG11, G-T)

**Status:** Gate-complete in code, SQL, and local tests (SQL stays quarantined in `supabase/ledger-migrations/` until owner-run staging cutover per PR0.2 & LG10). **Updated 2026-12-07** for the `fix/ledger-trading-gates` branch (review T1–T4); verified on local Postgres 16 only, not yet on Postgres 17 CI or staging. **Updated 2026-12-09** for the owner's decisions of that day (`feat/trading-rules-v070` branch, §2a below): T4 is answered by a daily claim (Decision 4 (c), values provisional), the one-match rule is replaced by a 24 h account age (Decision 3 (b)), trading is held in the EU/EEA (Decision 10 (a)), and wallet/seal and server-match routes have their own default-off flags (C17, §3 item 7). That branch's SQL and verifiers passed on local Postgres 17, and PR #102 merged it into `main` on 2026-12-10; the SQL stays quarantined in `supabase/ledger-migrations/` and nothing is deployed. **Updated 2026-12-10** for the owner's daily-claim values (`feat/daily-claim-100-3` branch, merged by PR #106): 100 coins and 3 cards of different characters per claim, no longer provisional (§2a). **Updated 2026-12-10** for owner Decision 5 (a) and Decision 8 (a) (`feat/trading-workers-hyperdrive` branch): Trading Post `/api/v1/ledger/*` and `/api/native/v1/ledger/*` now run inside the apex Worker (`server/account-api.mjs` lazily imports `server/trading-worker.mjs` only when `MARKET_BETA_ENABLED === "true"`) via Cloudflare Hyperdrive + `pg` (`nodejs_compat`) with commit-ordered bounded HTTP polling (`GET /api/v1/ledger/market/events?after=<cursor>`), `wrangler.staging.jsonc` omits the `hyperdrive` binding and keeps `MARKET_BETA_ENABLED: "false"` so first staging deploys work before Hyperdrive exists (while `wrangler.jsonc` production is untouched and Trading Post stays OFF), and `tools/staging-trading-gates.mjs` makes LG1–LG11 runnable against staging. Nothing is deployed; no hosted migration or Hyperdrive resource has been created.
**Design of Record:** `docs/PLATFORM-AUTH-DESIGN-2026-12.md` (§5.6, §9 Phase T & G-T, OD2d, OD2e, OD9) and `docs/GAME-DESIGN-V070.md` (§3, §5, §12 owner decisions of 2026-12-09).

---

## 1. LG9 Hosting Choice & PITR Decision Record

### Hosting Choice: Apex Cloudflare Worker + Hyperdrive + Polling (Owner Decision 5 (a), 2026-12-09)

On **2026-12-09**, the owner chose **Cloudflare Workers + Hyperdrive with polling** over a separate London Node server (`docs/GAME-DESIGN-V070.md` §12, Decision 5 (a)), keeping hosted infrastructure inside the **$50/mo spend cap** (`OD2d`, `docs/PLATFORM-AUTH-DESIGN-2026-12.md`) alongside Supabase Pro ($25, `OD2a`, `docs/PLATFORM-AUTH-DESIGN-2026-12.md`), Workers Paid ($5, `OD2b`, `docs/PLATFORM-AUTH-DESIGN-2026-12.md`), Resend Pro ($20, Decision 6 (b)), and staging in its own Free organization ($0, Decision 7 (a)).

#### Route Hosting on `mythseal.com` / `staging.mythseal.com`
- **Hosted inside the apex Worker (`server/account-api.mjs`), not a separate Worker:**
  - `server/account-api.mjs` dispatches `/api/v1/ledger/*` and `/api/native/v1/ledger/*` via a lazy, memoized dynamic `import('./trading-worker.mjs')` only when `MARKET_BETA_ENABLED === "true"`, so live apex cold starts for sign-in and cloud backups never evaluate `pg`, `viem`, or the Postgres engines while the Trading Post is off. Every live account, journey, backup, shelf, session, deletion, and static-asset route remains completely unchanged.
  - Hosting in the same apex Worker gives web Trading Post routes automatic same-origin HttpOnly cookies (`__Host-mythseal-access` and `__Host-mythseal-refresh`), shares `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `NATIVE_SESSION_KEYS`, `NATIVE_ORIGINS`, `NATIVE_ENABLED`, and `REVIEW_EMAIL` without cross-Worker routing rules, and avoids splitting custom-domain bindings on `mythseal.com` / `staging.mythseal.com`.
- **Database connection path (`server/trading-worker.mjs`):**
  - Uses Cloudflare's `HYPERDRIVE` binding (`env.HYPERDRIVE.connectionString`) with the existing Postgres engines (`server/ledger-postgres.mjs` and `server/market-postgres.mjs` via `pg` under `nodejs_compat`).
  - Creates one **request-scoped `pg.Pool({ connectionString, max: 1 })`** per Trading Post request and calls `pool.end()` in `finally` (Workers forbids sharing I/O sockets across requests; `max: 1` serializes parallel reads such as `/market/overview` and `/beta-health` cleanly on a single Hyperdrive connection with zero nested transactions).
  - Connects as the least-privilege `game_api_worker` LOGIN role (`NOINHERIT`, `NOBYPASSRLS`, `NOSUPERUSER`), switching via `SET LOCAL ROLE game_api` inside every transaction (LG5).
- **Fail-closed gating, body cap & outage mapping:**
  - When `MARKET_BETA_ENABLED !== "true"`, every `/api/v1/ledger/*` and `/api/native/v1/ledger/*` route answers `503 MARKET_BETA_DISABLED` before loading the trading module or touching Hyperdrive.
  - When `LEDGER_ENABLED === "false"`, every ledger route answers `503 LEDGER_DISABLED`.
  - When `NATIVE_ENABLED !== "true"`, `/api/native/v1/ledger/*` answers `503 NATIVE_DISABLED`.
  - When `env.HYPERDRIVE.connectionString` is missing/invalid, or when PostgreSQL/Hyperdrive connection or timeout failures occur (`ECONNREFUSED`, `ETIMEDOUT`, `'Connection terminated'`, SQLSTATE `57P01`, class `08xxx`), ledger routes answer `503 TRADING_DB_UNAVAILABLE`.
  - Request bodies are size-capped to `16 KiB` (`413 REQUEST_TOO_LARGE`, checking `Content-Length` and cancelling oversized streams before creating a DB pool or authenticating) so large Trading Post payloads cannot exhaust the shared apex Worker isolate.
  - **Production (`wrangler.jsonc`) is unchanged:** no `hyperdrive` binding and no `MARKET_BETA_ENABLED` var; the Trading Post stays OFF in production.
- **Polling instead of SSE on Workers:**
  - Hyperdrive does not support persistent PostgreSQL `LISTEN/NOTIFY` streams. On Workers, `createMarketBetaGateway(..., { sseEnabled: false })` turns off `/api/v1/ledger/market/stream` (returns `501 SSE_NOT_SUPPORTED`) and clients poll **`GET /api/v1/ledger/market/events?after=<cursor>`**, which returns `{ events: [...], cursor, retryAfterSeconds }` from `game_ledger.market_events` (same auth, LG2 UUID stripping, and read-open EU/EEA region rules as other market reads; `_emitEvent` takes a per-recipient `pg_advisory_xact_lock` so per-recipient `event_id` order equals commit order and sequential polls never skip concurrent commits).
  - The Node HTTP host (`startMarketBetaServer` in `server/market-beta-gateway.mjs`, with SSE on `/api/v1/ledger/market/stream`) was **not** chosen for hosted v0.7.0; it stays in the repository for local development only.

| Dimension | Chosen: Apex Worker + Hyperdrive + Polling (Decision 5 (a)) | Local Dev Only: Node HTTP Host (`startMarketBetaServer`) |
|---|---|---|
| **Runtime** | `server/account-api.mjs` -> `server/trading-worker.mjs` (`nodejs_compat`, `pg`) | Node 22 (`node:http` lazy-loaded only inside `startMarketBetaServer`) |
| **Live Updates** | Bounded HTTP polling on `GET /api/v1/ledger/market/events?after=<cursor>` (`501 SSE_NOT_SUPPORTED` on `/market/stream`) | PostgreSQL `LISTEN/NOTIFY` SSE on `/api/v1/ledger/market/stream` plus polling endpoint |
| **Database Credential Scoping (LG5)** | `game_api_worker` in Hyperdrive connection string (`SET LOCAL ROLE game_api` per tx) | `game_api_worker` in `LEDGER_DATABASE_URL` |
| **Web + Native Auth Carriers (I1 / LG3)** | `/api/v1/ledger/*` (web HttpOnly cookies) + `/api/native/v1/ledger/*` (`Authorization: Mythseal ms1...` + `NATIVE_ORIGINS` CORS) | Identical (`createMarketBetaGateway` handles both) |
| **Monthly Cost vs OD2d ($50/mo Cap)** | **$0 incremental** (included in Workers Paid $5/mo; total stack = $50/mo with Supabase Pro $25 + Resend Pro $20) | Not hosted in v0.7.0 |

### PITR Decision (LG9 / OD2e — Owner Decision 8 (a), 2026-12-09)
- **Staging & v0.7.0 T0 Launch:** **No PITR** — stay on **Supabase Pro daily backups (RPO 24 h, RTO 4 h)** at $0 incremental cost, per owner Decision 8 (a) (`docs/GAME-DESIGN-V070.md` §12), keeping total monthly spend within the $50/mo cap.
- **Future Revisit:** **Revisit before trading grows** (Decision 8 (a)); enabling 7-day Point-in-Time Recovery (~$100/mo) requires a separate future owner spend decision.

---

## 2. Phase T Gate Status Matrix (LG1–LG11 & G-T)

| Gate | Requirement (§5.6) | Implementation | Automated Verification |
|---|---|---|---|
| **LG1** | Deleting a player with trade/coin history succeeds; open escrows unwind atomically; history pseudonymized without blocking `auth.users` deletion | `supabase/ledger-migrations/20261203174000_phase_t_gates_lg1_lg6.sql` (`pseudonymize_deleted_trader()` `BEFORE DELETE ON auth.users` trigger, drops `accounts_user_id_fkey`, unwinds open listings/barters/wants/friend-codes, purges PII/wallets/alerts/`market_events`/blocks). **Since review T1 (2026-12-07 branch):** history is keyed by a random `player_id` (primary key of `game_ledger.accounts`); `user_id` is nullable, unique and the only place the auth UUID is stored. The trigger nulls `accounts.user_id`, rotates `public_id` and clears the deleted trainer's handle snapshot; `accounts_user_link_matches_status` makes `user_id` null exactly when the account is deleted. A deleted user's auth id then gets `404 UNKNOWN_ACCOUNT` | `supabase/tests/authoritative_ledger_v1.sql` (scans every column for the erased UUID), `tools/verify-market-postgres.mjs` (`DELETE FROM auth.users` + `mythseal_account_delete` RPC proof), `tools/staging-trading-gates.mjs` |
| **LG2** | Opaque public player ID (`ms-trd-<12 hex>`); zero auth UUIDs in public responses or SIWE text | `game_ledger.accounts.public_id`, `stripInternalIds()` in `server/ledger-api.mjs` (now exported; every successful ledger response goes through it, and it also drops any string containing a UUID), `formatSiweLinkMessage()` in `server/collectible-protocol.mjs`. Since review T2: passports show previous owners' current handle or public id (a deleted owner shows as 已註銷旅人), notifications and `/market/events` polling items name `actorPublicId`, SSE frames carry no `recipientId`/`actorId`, and the profile route accepts only `ms-trd-<12 hex>` ids | `tests/phase-t-ledger-gates.test.mjs`, `tests/phase-t-review-fixes.test.mjs`, `tests/trading-workers-hyperdrive.test.mjs`, `tools/verify-market-postgres.mjs`, `tools/staging-trading-gates.mjs` |
| **LG3** | Platform comes strictly from authenticated session/envelope, never request body | `deriveSessionPlatform(user)` in `server/ledger-api.mjs`; `server/market-beta-gateway.mjs` sets `'web'` on cookie routes and `unsealed.payload.p` (`ios`/`android`/`desktop`) on `/api/native/v1/ledger/*` | `tests/phase-t-ledger-gates.test.mjs`, `tests/trading-workers-hyperdrive.test.mjs`, `tools/staging-trading-gates.mjs` |
| **LG4** | Client-reported `/battle` route and legacy zero-fee `/listings` write paths removed | Removed from `server/ledger-api.mjs` and `server/ledger-postgres.mjs`; server matches (off by default unless `SERVER_MATCHES_ENABLED="true"`, Decision 3 (b)) settle XP and coins only (not ribbons; C16), and all P2P stalls burn 5% coin fee | `tests/phase-t-ledger-gates.test.mjs`, `tools/staging-trading-gates.mjs` |
| **LG5** | `LOGIN` role granted `game_api` + unified advisory lock namespace | `game_api_worker` LOGIN role in `20261203174000_phase_t_gates_lg1_lg6.sql`; shared `GAME_LEDGER_ADVISORY_SEED = 20261201` in `server/ledger-postgres.mjs` & `server/market-postgres.mjs`; Workers Hyperdrive uses `game_api_worker` + `SET LOCAL ROLE game_api` | `supabase/tests/authoritative_ledger_v1.sql`, `tests/phase-t-ledger-gates.test.mjs`, `tests/trading-workers-hyperdrive.test.mjs`, `tools/staging-trading-gates.mjs` |
| **LG6** | Card-conservation audit sits alongside coin audit | `getEconomyAudit()` checks `listedCardAssets === openListingAssets`, `escrowedCardAssets === openEscrowAssets`, `duplicateEscrowAssets === 0`, and `cardsConserved` in both `server/market-postgres.mjs` & `market-core.mjs`; `/beta-health` fails closed (503) if false | `tests/phase-t-ledger-gates.test.mjs`, `tests/trading-workers-hyperdrive.test.mjs`, `tools/verify-market-postgres.mjs`, `tools/simulate-market-economy.mjs`, `tools/staging-trading-gates.mjs` |
| **LG7 / LG8** | Web3 SIWE ERC-1271/6492 & collectible sealing gates | **Retired/off by default (OW6, C17):** wallet/seal routes answer `503 WALLET_SEAL_DISABLED` unless `WALLET_SEAL_ENABLED="true"`, remain **web-only** (`STORE_FIREWALL_BLOCKED` 403 on non-web sessions), and stay out of every store bundle (I3) | `tests/phase-t-ledger-gates.test.mjs`, `tests/trading-rules-v070.test.mjs`, `tests/native-build.test.mjs`, `tools/staging-trading-gates.mjs` |
| **LG9** | Hosting choice & PITR decision recorded | **Owner Decisions 5 (a) & 8 (a) (2026-12-09):** Apex Cloudflare Worker (`server/account-api.mjs` -> lazy `server/trading-worker.mjs`) + Hyperdrive (`env.HYPERDRIVE.connectionString`) + commit-ordered bounded HTTP polling (`GET /api/v1/ledger/market/events?after=<cursor>`, `501 SSE_NOT_SUPPORTED` on `/market/stream`); daily backups only in T0 (no PITR, revisit before trading grows); `wrangler.staging.jsonc` omits `hyperdrive` with `MARKET_BETA_ENABLED: "false"` until owner provisions staging Hyperdrive (§3); `wrangler.jsonc` untouched | `tests/phase-t-ledger-gates.test.mjs`, `tests/staging-scaffolding.test.mjs`, `tests/trading-workers-hyperdrive.test.mjs`, `tools/staging-trading-gates.mjs` |
| **LG10** | Ledger SQL returns only as re-timestamped migration strictly after account migrations | `tools/export-phase-t-migration.mjs` generates monotonic post-`20261213000500` consolidated SQL; `supabase/migrations/` remains quarantined (PR0.2) until owner promotion | `tests/phase-t-ledger-gates.test.mjs`, `tests/prod-ref-guard.test.mjs`, `bash tools/test-ledger-sql.sh` |
| **LG11** | Apple 1.2 UGC safeguards (no other-player free text in store apps, report + block) | Preset-only notes/bios/handles (`PRESET_TRADE_NOTES`, `PRESET_PROFILE_BIOS`, `PRESET_TRADER_HANDLES`) + append-only `ugc_reports` + `blocked_traders` filtering | `tests/phase-t-ledger-gates.test.mjs`, `tools/verify-market-postgres.mjs`, `tools/staging-trading-gates.mjs` |
| **G-T (OD9)** | App Review account trades ONLY with owner-run counterparty under a coin cap | Fail-closed sandbox guard in `server/ledger-api.mjs` + `getTradeTargetMeta()` on both `CrossPlatformMarket` & `PostgresMarketEngine`. **Since review T3:** the reviewer is identified by the verified session email matched against `REVIEW_EMAIL` (the same secret as the account Worker's OD9(b) sign-in), and every account it touches is flagged `game_ledger.accounts.review_sandbox`, which a trigger stops anyone clearing. `REVIEW_TRADER_COUNTERPARTY_ID` (the owner-run counterparty's auth UUID) and `REVIEW_TRADER_COIN_CAP` (default 500) are required whenever a reviewer or flagged account trades; `REVIEW_TRADER_USER_ID` is now optional (an extra reviewer id). A host without an App Review account sets `REVIEW_TRADING_SANDBOX="off"`; otherwise trade writes answer `503 REVIEW_SANDBOX_UNCONFIGURED`. Targeted trades check the target first (`404 UNKNOWN_LISTING`/`UNKNOWN_BARTER`/`UNKNOWN_WANT`/`UNKNOWN_CODE`), then the sandbox (`503 REVIEW_SANDBOX_MISCONFIGURED`/`REVIEW_SANDBOX_UNAVAILABLE`, `403 REVIEW_COUNTERPARTY_REQUIRED`/`REVIEW_COIN_CAP_EXCEEDED`) | `tests/phase-t-ledger-gates.test.mjs`, `tests/phase-t-review-fixes.test.mjs` |

---

## 2a. v0.7.0 Trading Rules (owner's decisions, 2026-12-09)

| Rule | Implementation | Automated Verification |
|---|---|---|
| **Decision 3 (b): 24 h account age** replaces "play one server match first" (C32) | `TRADE_ACCOUNT_MIN_AGE_MS` (`market-core.mjs`) and `game_ledger.trade_account_min_age()` (`20261209230000_trading_rules_v070.sql`), both 24 h. Postgres is authoritative: `enforce_trade_account_age()` triggers on every insert into `trade_listings`, `barter_offers`, `want_orders`, `friend_trade_codes` and `market_trade_history` (both parties), on the database clock. `PostgresMarketEngine` checks first in all eight create/accept methods so the caller gets `403 TRADE_ACCOUNT_TOO_NEW` with `retryAfterSeconds`, `tradableAt` and a `Retry-After` header; `CrossPlatformMarket` and the legacy `AuthoritativeLedger` trade path apply the same rule. The API role cannot change an account's creation time: a `game_api` insert takes `now()` and `game_api` cannot change `accounts.created_at`. It can still set the monotonic `review_sandbox` flag (OD9 needs it to), which exempts an account (next row); only `markReviewSandbox` sets it, for the `REVIEW_EMAIL` identity, and the flag stays listed. `game_api` also moves coins and cards in every settlement (it holds `UPDATE` on `accounts` and `card_assets`), so the triggers stop a code path from trading a young account; they are not a defence against a compromised API role. Daily claims are not trades and are not age-gated | `supabase/tests/authoritative_ledger_v1.sql`, `tools/verify-{ledger,market}-postgres.mjs`, `tests/trading-rules-v070.test.mjs` |
| **OD9 sandbox under Decision 3** | Accounts flagged `review_sandbox` are exempt from the age rule: the API already lets them trade only with the owner-run counterparty under the coin cap, and the review account is re-created before every submission and first signed in during review (the flag is set before its first trade). Postgres takes the flag as given: it does not know the counterparty, so a wrongly flagged account would skip the age rule there and rely on the API's counterparty check; tying the exemption to a counterparty recorded in the database would need an owner-set row and is not built. The **counterparty is not exempt**: create it at least 24 hours before the App Review submission (or the G-T rehearsal). If it must be younger, the owner can backdate `game_ledger.accounts.created_at` for that one account in the SQL editor; the API role cannot | same |
| **Decision 4 (c): daily claim** (T4, C15); values decided by the owner on 2026-12-10 | `POST /api/v1/ledger/daily-claim` (`Idempotency-Key` required; a retry returns the same receipt) and `GET` for status (`coins`, `cardsPerClaim`, `cardPool`, `claimedToday`, `nextClaimAt`). Once per UTC day per account: `DAILY_CLAIM_COINS` = 100 coins and `DAILY_CLAIM_CARD_COUNT` = 3 base-printing cards of **3 different characters** from `DAILY_CLAIM_CARD_POOL` (all 39, each equally likely to be among them). The cards are minted outside the active deck, so they trade under the normal rules, and the receipt lists them in `cards`. `pickDailyClaimTemplates` derives them from the claim key (the internal account key and the UTC day), so a retry, or either engine, picks the same three. Postgres: `game_ledger.daily_claims` holds one row per claim (key `(player_id, claim_day)`) and `game_ledger.daily_claim_cards` one row per card (key `(player_id, claim_day, slot)`, unique character per claim). Both are append-only for `game_api`. Their triggers set the day from the database clock and refuse an amount other than `game_ledger.daily_claim_coins()` (`DAILY_CLAIM_AMOUNT_MISMATCH`). They also refuse a card outside the pool, a printing other than `game_ledger.daily_claim_printing()` (the base printing), a second copy of a character in one claim, a copy that is not the claimer's own new daily-claim copy, a fourth card, or a card added after the claim's own transaction (`DAILY_CLAIM_POOL_MISMATCH`, `_PRINTING_MISMATCH`, `_DUPLICATE_CARD`, `_CARD_MISMATCH`, `_CARD_COUNT_MISMATCH`, `_CLOSED`). At commit, a deferred constraint trigger refuses a claim without exactly `game_ledger.daily_claim_card_count()` cards, so a claim of 2 or 4 cards never commits. The claim credits the coins with a matching `currency_entries` row, so `ledgerBalanced` holds. A second claim the same day answers `409 DAILY_CLAIM_ALREADY_TAKEN` with `nextClaimAt`. The economy rerun at these values is in `docs/MARKET-ECONOMY-REPORT.md` §0 | same, plus `tests/market-economy-sim.test.mjs` |
| **Decision 10 (a): EU/EEA hold** | `TRADING_REGION_HOLD_COUNTRIES` in `server/ledger-api.mjs` (EU 27, IS, LI, NO, and AX, GF, GP, MF, MQ, RE, YT; no legal view was checked). Listing, buying, barter propose/accept, want post/fill, friend-code create/redeem and the daily claim answer `451 REGION_HOLD`; every other route stays open (reads, cancellations, withdrawals, declines, alerts, wishlists, profile, reports, blocks, the starter grant and deck edits). The country comes from Cloudflare's `request.cf.country`; a Node host names a header its own proxy sets in `TRADING_COUNTRY_HEADER` (for example `cf-ipcountry`), and no header is read otherwise. An unknown country (none, `XX`, `T1`) is **allowed by default**; `TRADING_REGION_FAIL_CLOSED="true"` refuses it. The gateway reads the country from the request it received, so rebuilt native requests keep it | `tests/trading-rules-v070.test.mjs` |
| **C17: wallet and seal routes** | `POST /api/v1/ledger/wallet/challenge`, `/wallet/link` and `/seal` answer `503 WALLET_SEAL_DISABLED` unless `WALLET_SEAL_ENABLED="true"`. `MARKET_BETA_ENABLED` and `LEDGER_ENABLED` never turn them on. Collectibles are retired (OW6); enabling them needs a separate owner decision | `tests/phase-t-ledger-gates.test.mjs`, `tests/ledger-api.test.mjs`, `tests/trading-rules-v070.test.mjs` |
| **§3 item 7: server matches stay off** | `POST /api/v1/ledger/matches`, `/turn` and `/settle` answer `503 MATCHES_DISABLED` unless `SERVER_MATCHES_ENABLED="true"`. No client plays them, the AI picks after the player commits (C28), and settlement pays uncapped coins outside the daily claim (C14) | `tests/trading-rules-v070.test.mjs` |

---

## 2b. Staging LG Gate Readiness (LG1–LG11 & G-T)

How to verify each Phase T gate against `https://staging.mythseal.com` once the owner completes §3 below.

| Gate | How to run against staging (script / command) | What it needs from the owner | Current status (2026-12-10) |
|---|---|---|---|
| **LG1** | `MYTHSEAL_STAGING_PROJECT_REF=rhmteqszqzufendlqxtu MYTHSEAL_MANAGEMENT_TOKEN=<pat> MYTHSEAL_STAGING_STEPUP_KEY=<key> node tools/staging-trading-gates.mjs --mode full --origin https://staging.mythseal.com` | Staging Phase T SQL applied (§3.2), Hyperdrive bound & staging deployed (§3.4–3.6), `ERASURE_LIST` bound + `MYTHSEAL_STAGING_STEPUP_KEY` + staging-scoped Management PAT | Verified on local Postgres 17 (`tools/test-ledger-sql.sh`, `tools/verify-market-postgres.mjs`); awaiting staging apply & run |
| **LG2** | Same `--mode full` run (scans every ledger response, Card Passport `/market/assets/:id/passport`, profile, blocks list, and `/market/events` payload for UUIDs) | Same staging deploy + staging-scoped Management PAT | Verified on local Postgres 17 + Workers Hyperdrive test; awaiting staging run |
| **LG3** | Same `--mode full` run with `NATIVE_SESSION_KEYS=<stg-json> NATIVE_SESSION_KID=stg-1` (spoofed `body.platform` ignored on web cookie and native `ms1.` envelope channels) | Staging `NATIVE_SESSION_KEYS` (from password manager) + staging deploy | Verified on local Postgres 17 + Workers Hyperdrive test; awaiting staging run |
| **LG4** | Same `--mode full` run (confirms legacy `/battle` and zero-fee `/listings` return `404`; server-match routes stay `503 MATCHES_DISABLED`) | Staging deploy with `SERVER_MATCHES_ENABLED` unset | Verified locally; awaiting staging run |
| **LG5** | Same `--mode full` run (checks `pg_roles` attributes of `game_api_worker`) + owner check `npx wrangler hyperdrive get <id> --config wrangler.staging.jsonc` confirming origin `user` is `game_api_worker` (never `postgres`) + `psql "$STAGING_DB_URL" -c "\du game_api_worker"` | `game_api_worker` password set out-of-band (§3.3) & Hyperdrive config pointing at `game_api_worker` (§3.4) | Verified on local Postgres 17 + Workers Hyperdrive test; awaiting staging role password & Hyperdrive |
| **LG6** | `MARKET_BETA_HEALTH_TOKEN=<token> node tools/staging-trading-gates.mjs --origin https://staging.mythseal.com` (and included in `--mode full`); local economy sim `node tools/simulate-market-economy.mjs` | Optional `MARKET_BETA_HEALTH_TOKEN` secret on `mythseal-staging` + staging deploy | Verified on local Postgres 17 + economy sim; awaiting staging run |
| **LG7** | Same `--mode full` run (confirms `/wallet/challenge` and `/wallet/link` stay `503 WALLET_SEAL_DISABLED`); store bundle check `npm test` | Leave `WALLET_SEAL_ENABLED` unset (collectibles retired per OW6 / C17) | Retired / off by default; verified locally, awaiting staging check |
| **LG8** | Same `--mode full` run (confirms `/seal` stays `503 WALLET_SEAL_DISABLED`); store bundle check `npm test` | Leave `WALLET_SEAL_ENABLED` unset (collectibles retired per OW6 / C17) | Retired / off by default; verified locally, awaiting staging check |
| **LG9** | `node tools/staging-trading-gates.mjs --origin https://staging.mythseal.com` + `--mode full` (verifies polling `GET /api/v1/ledger/market/events?after=<cursor>` and `501 SSE_NOT_SUPPORTED` on `/market/stream`) | Create staging Hyperdrive config (§3.4), add the `hyperdrive` binding in a reviewed PR with `MARKET_BETA_ENABLED` still `"false"` (§3.5a), then enable `MARKET_BETA_ENABLED: "true"` in a separate reviewed PR after G1–G6 (§3.5b) and deploy staging (§3.6) | Decided by owner (Decisions 5 (a) & 8 (a), 2026-12-09); Workers + Hyperdrive + commit-ordered polling implemented & tested against local Postgres 17; awaiting staging Hyperdrive ID & deploy |
| **LG10** | `node tools/export-phase-t-migration.mjs --out /tmp/phase-t-preview.sql` (dry-run); then owner staging apply via `--promote` + guarded `npm run supabase -- db push --up-to 20261220000000 --db-url "$STAGING_DB_URL"` (§3.2) | Owner applies consolidated migration to `$STAGING_DB_URL` after staging account migrations `20261213000000`–`20261213000500` are applied | Monotonic builder & quarantine guard verified locally (`bash tools/test-ledger-sql.sh`); not yet applied to staging or production |
| **LG11** | Same `--mode full` run (rejects free-text handle/bio, accepts preset handle/bio, creates a UGC report, verifies `/market/blocks` list + self-block refusal; two-account block filtering is covered by `tools/verify-market-postgres.mjs` and the §3.7 rehearsal) + `npm run build:ios` / `npm run build:android` store bundle checks | Staging deploy + staging-scoped Management PAT | Verified on local Postgres 17; awaiting staging run |
| **G-T (OD9)** | Staging `tools/staging-trading-gates.mjs --mode full` (daily claim, 24 h age gate, polling, LG1–LG11) + manual owner rehearsal between two >=24 h owner accounts and App Review sandbox account (§3.7) | Two allowlisted owner accounts (>=24 h old), optional OD9(b) review account + `REVIEW_EMAIL` / `REVIEW_TRADER_COUNTERPARTY_ID` / `REVIEW_TRADER_COIN_CAP` (or `REVIEW_TRADING_SANDBOX="off"` when not rehearsing review), staging deploy | Code & local Postgres 17 tests pass; awaiting staging deploy, 24 h owner accounts & live rehearsal |

---

## 3. Owner-Run Staging Setup, Hyperdrive Binding & LG10 Promotion Flow

**Ordering:** Complete `docs/STAGING-RUNBOOK.md` §§1–5 first: (1) staging account migrations `20261213000000`–`20261213000500` (`§2`), (2) staging Auth/Vault/Resend/mailer setup (`§§3–4`), and (3) the **first `mythseal-staging` deploy** (`§5`, `npm run deploy:staging -- --require-supabase` — succeeds with no `hyperdrive` binding while `MARKET_BETA_ENABLED` is `"false"`, and Trading Post fails closed). Then run §§3.1–3.5a below to apply the Phase T SQL and bind Hyperdrive (still with `MARKET_BETA_ENABLED: "false"`), and turn `MARKET_BETA_ENABLED` on in a **separate reviewed PR** (§3.5b) after `G1–G6` (`docs/STAGING-RUNBOOK.md` §6) pass. Confirm staging is awake (`docs/STAGING-RUNBOOK.md` §0a) before database steps. Agents never run `wrangler login`, `supabase login`, remote Hyperdrive creation, or deploys (`OD13`). Production (`wrangler.jsonc`) stays untouched and Trading Post stays OFF in production until G-T passes on staging and a separate owner promotion decision is made.

### 3.1 Verify Consolidated LG10 SQL Locally (Dry-Run)

```bash
node tools/export-phase-t-migration.mjs --out /tmp/phase-t-preview.sql
```

Confirm the output timestamp sorts strictly after `20261213000500` (for example `20261220000000_phase_t_trading_post.sql`) and inspect the header manifest and SHA-256.

### 3.2 Apply the Quarantined Ledger SQL to Staging via the Guarded Staging Wrapper

The `game_api` and `game_api_worker` roles are created by the quarantined ledger SQL, so staging must receive the consolidated migration **before** creating the Hyperdrive config. Use the guarded staging `db push --up-to` path (which enforces the PR0.3 mechanical refusal against the production ref; `apply-plan` is reserved for the later post-G-T production promotion where the wrapper refuses production):

1. Read the staging session-pooler URL without shell history (`ref = rhmteqszqzufendlqxtu`):
   ```bash
   printf 'Staging DB URL: '; read -rs STAGING_DB_URL; echo
   ```
2. Generate the consolidated migration into `supabase/migrations/` in a clean checkout (choose a monotonic timestamp strictly after `20261213000500`, such as `20261220000000`), and record its printed SHA-256:
   ```bash
   node tools/export-phase-t-migration.mjs --promote --timestamp 20261220000000
   ```
3. Dry-run and apply through the PR0.3-guarded staging wrapper (refuses production automatically; confirm the dry-run lists **only** `20261220000000_phase_t_trading_post.sql`):
   ```bash
   npm run supabase -- db push --dry-run --up-to 20261220000000 --db-url "$STAGING_DB_URL"
   npm run supabase -- db push --up-to 20261220000000 --db-url "$STAGING_DB_URL"
   npm run supabase -- migration list --db-url "$STAGING_DB_URL"
   ```
4. **Archive the generated file outside the repo and keep PR0.2 quarantine clean in git until G-T passes on staging:**
   ```bash
   cp supabase/migrations/20261220000000_phase_t_trading_post.sql "$HOME/mythseal-phase-t-20261220000000.sql"
   shasum -a 256 "$HOME/mythseal-phase-t-20261220000000.sql"
   rm -f supabase/migrations/20261220000000_phase_t_trading_post.sql
   ```
   > [!IMPORTANT]
   > **Staging migration-history constraints until post-G-T promotion:** Once `20261220000000` is recorded on staging while `supabase/migrations/` on `main` stays quarantined, (a) any new account migration added before promotion must use a timestamp strictly **after** `20261220000000` (the wrapper refuses `--include-all`), (b) later `db push` runs against staging before promotion need the archived `20261220000000_phase_t_trading_post.sql` temporarily placed back in `supabase/migrations/` (otherwise Supabase CLI stops with `remote migration versions not found locally`), and (c) the post-G-T promotion PR must reuse the exact same timestamp (`--timestamp 20261220000000`) and verify its SHA-256 matches the archived file and header manifest (meaning `supabase/ledger-migrations/*.sql` stayed unchanged, or any later ledger change ships as a separate migration strictly after `20261220000000`).

### 3.3 Set the `game_api_worker` Password Out-of-Band (LG5)

Never commit the password and **never** run a plain `ALTER ROLE … PASSWORD` in the SQL editor: staging logs DDL statements, so the plaintext password would land in logs (config check D7). Set it with `psql`'s `\password` (or a locally computed SCRAM verifier) and verify the role attributes:

```bash
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1
# Inside psql:
#   \password game_api_worker
#   select rolname, rolcanlogin, rolinherit, rolbypassrls, rolsuper
#     from pg_roles where rolname in ('game_api', 'game_api_worker');
# Expect: game_api_worker -> login=t, inherit=f, bypassrls=f, super=f (member of game_api).
unset STAGING_DB_URL
```

Store the generated `game_api_worker` password in your password manager (isolated to staging; never reuse the `postgres` password or any production secret).

### 3.4 Create & Verify the Staging Hyperdrive Config for `game_api_worker` (LG5 / LG9)

Hyperdrive connects to PostgreSQL on port **`5432`** (direct host or Supabase session-mode pooler — **never** the transaction pooler on port `6543`, because `SET LOCAL ROLE game_api` and transaction advisory locks require transaction/session continuity over port `5432`). Disable Hyperdrive's query cache (`--caching-disabled`) so ledger balances, escrows, and `/market/events` polling reads are never served stale, and pass `--no-update-config` so Wrangler does not prompt to rewrite `wrangler.staging.jsonc`:

```bash
npx wrangler login

# Read the game_api_worker connection string without echoing to shell history:
# Direct host (IPv6, preferred by Hyperdrive):
#   postgresql://game_api_worker:<url-encoded-pw>@db.rhmteqszqzufendlqxtu.supabase.co:5432/postgres
# Session-pooler fallback (if direct host fails):
#   postgresql://game_api_worker.rhmteqszqzufendlqxtu:<url-encoded-pw>@aws-0-eu-west-2.pooler.supabase.com:5432/postgres
printf 'Staging game_api_worker URL: '; read -rs STG_GAME_API_URL; echo

npx wrangler hyperdrive create mythseal-staging-trading \
  --connection-string "$STG_GAME_API_URL" \
  --caching-disabled \
  --sslmode require \
  --origin-connection-limit 5 \
  --no-update-config \
  --config wrangler.staging.jsonc

unset STG_GAME_API_URL
```

Copy the printed 32-hex Hyperdrive config ID, then verify LG5 directly against Cloudflare's stored config before logging out:

```bash
npx wrangler hyperdrive get "<32-hex-staging-hyperdrive-id>" --config wrangler.staging.jsonc
# Confirm: origin.user is "game_api_worker" (or "game_api_worker.rhmteqszqzufendlqxtu"), NEVER "postgres",
# and caching.disabled is true.
npx wrangler logout
```

### 3.5 Bind the Staging Hyperdrive ID & Enable Trading Post (Two Separate Reviewed PRs)

`wrangler.staging.jsonc` ships with **no** `hyperdrive` binding and `"MARKET_BETA_ENABLED": "false"` so first staging deploys work before Hyperdrive exists. Once §3.4 creates the real staging Hyperdrive config, enable it in two separate reviewed PRs (never touching `wrangler.jsonc`):

#### 3.5a PR 1 — Bind Hyperdrive with Trading Post Still OFF
In a reviewed PR editing **`wrangler.staging.jsonc` only**, add the `hyperdrive` block with the real 32-hex ID from §3.4 while keeping `"MARKET_BETA_ENABLED": "false"` in `vars`:

```jsonc
  "hyperdrive": [
    {
      "binding": "HYPERDRIVE",
      "id": "<32-hex-staging-hyperdrive-id>"
    }
  ],
```

`tests/staging-scaffolding.test.mjs` accepts either no `hyperdrive` binding or a `HYPERDRIVE` binding whose `id` matches `/^[0-9a-f]{32}$/i`, so CI stays green. Merge and (optionally) run `npm run deploy:staging -- --require-supabase` to confirm the Hyperdrive binding attaches cleanly while every `/api/v1/ledger/*` route still fails closed (`503 MARKET_BETA_DISABLED`).

#### 3.5b PR 2 — Enable Trading Post on Staging (After `G1–G6` Pass)
In a later separate reviewed PR editing **`wrangler.staging.jsonc` only**:
1. Set `"MARKET_BETA_ENABLED": "true"` in `vars` (`tests/staging-scaffolding.test.mjs` permits `"true"` only when a real 32-hex `HYPERDRIVE` ID is present).
2. Choose one App Review sandbox setting in `wrangler.staging.jsonc`:
   - **(a) Rehearsing the App Review account on staging:** leave `REVIEW_TRADING_SANDBOX` unset, put `"REVIEW_TRADER_COIN_CAP": "500"` (and optional `"REVIEW_TRADER_USER_ID"`) in **`vars` of `wrangler.staging.jsonc`** (**never** as Worker secrets — `tools/deploy.mjs` refuses secrets outside `ALLOWED_APEX_SECRETS`), keep the `REVIEW_EMAIL` secret matching the OD9(b) review account, and put the counterparty auth UUID as a Worker secret:
     ```bash
     npx wrangler login
     printf 'Staging REVIEW_TRADER_COUNTERPARTY_ID: '; read -rs STG_CP_ID; echo
     printf '%s' "$STG_CP_ID" | npx wrangler secret put REVIEW_TRADER_COUNTERPARTY_ID --config wrangler.staging.jsonc
     unset STG_CP_ID
     ```
   - **(b) Not rehearsing the App Review account on staging:** set `"REVIEW_TRADING_SANDBOX": "off"` in **`vars` of `wrangler.staging.jsonc`**. Without (a) or (b), every trade write fails closed with `503 REVIEW_SANDBOX_UNCONFIGURED`.
3. Leave `WALLET_SEAL_ENABLED` and `SERVER_MATCHES_ENABLED` unset (both stay OFF by default). On Cloudflare Workers, the EU/EEA hold reads `request.cf.country` automatically; no country header env var is needed.
4. *(Optional, recommended for LG6 ops checks)* Generate and put a staging health bearer token (store it in your password manager if you will reuse it across sessions):
   ```bash
   STG_HEALTH_TOKEN="$(openssl rand -hex 24)"
   printf '%s' "$STG_HEALTH_TOKEN" | npx wrangler secret put MARKET_BETA_HEALTH_TOKEN --config wrangler.staging.jsonc
   ```

### 3.6 Deploy Staging, Log Out, and Run the Staging LG Gate Runner

```bash
# Deploy mythseal-staging from a clean checkout of main after PR 2 merges:
npm run deploy:staging -- --require-supabase

# Immediately clear owner CLI sessions (OD13):
npx wrangler logout && npx supabase logout
```

Read the required staging credentials without echo/shell history (recall `docs/STAGING-RUNBOOK.md` §5 unset `STG_NATIVE_SESSION_KEYS`, so pull it from your password manager), run both probes, and immediately unset every secret variable:

```bash
printf 'Staging Management PAT (scoped to rhmteqszqzufendlqxtu): '; read -rs STG_MGMT_PAT; echo
printf 'Staging STEPUP_KEY: '; read -rs STG_STEPUP_KEY; echo
printf 'Staging NATIVE_SESSION_KEYS JSON: '; read -rs STG_NATIVE_SESSION_KEYS; echo
if [ -z "${STG_HEALTH_TOKEN:-}" ]; then
  printf 'Staging MARKET_BETA_HEALTH_TOKEN: '; read -rs STG_HEALTH_TOKEN; echo
fi

# 1. Public probe (native CORS, I1 carrier separation, auth gate, LG6 /beta-health):
MARKET_BETA_HEALTH_TOKEN="$STG_HEALTH_TOKEN" \
  node tools/staging-trading-gates.mjs --origin https://staging.mythseal.com

# 2. Full synthetic LG1–LG11 gate run (cleans up synthetic users in finally):
MYTHSEAL_STAGING_PROJECT_REF="rhmteqszqzufendlqxtu" \
MYTHSEAL_MANAGEMENT_TOKEN="$STG_MGMT_PAT" \
MYTHSEAL_STAGING_STEPUP_KEY="$STG_STEPUP_KEY" \
NATIVE_SESSION_KEYS="$STG_NATIVE_SESSION_KEYS" \
NATIVE_SESSION_KID="stg-1" \
MARKET_BETA_HEALTH_TOKEN="$STG_HEALTH_TOKEN" \
  node tools/staging-trading-gates.mjs --mode full --origin https://staging.mythseal.com

unset STG_MGMT_PAT STG_STEPUP_KEY STG_NATIVE_SESSION_KEYS STG_HEALTH_TOKEN
```

> [!IMPORTANT]
> A gate run that records **any `*_skipped_*` check** (for example `lg3_native_platform_skipped_no_keys` or `lg6_beta_health_skipped_no_token`) does **not** satisfy that gate. Supply every required credential above and verify zero `*_skipped_*` keys in `checks` before signing off.

### 3.7 G-T Owner Trade Rehearsal

Both owner accounts must be at least 24 hours old before they trade (Decision 3 (b)); create them, and the App Review counterparty, a day ahead. After both claim the starter roster, each can take the daily claim (`POST /api/v1/ledger/daily-claim`), whose 3 cards land outside the deck and are tradable. To trade a specific card instead, give one of them a tradable copy outside its deck in the SQL editor (owner only; `EXECUTE` is revoked from every client and API role):

```sql
select game_ledger.operator_grant_card_copy('<owner auth uid>', '<an ms-asset id that account owns>', 'g-t');
```

Optionally set the active deck with `POST /api/v1/ledger/deck` (needs an `Idempotency-Key`; body `{assetIds: [8 distinct ms-asset ids]}`), then trade between the two owner accounts, verify polling updates via `GET /api/v1/ledger/market/events?after=<cursor>`, and run the G-T checklist. Ordinary players get tradable cards from the daily claim (§2a).
