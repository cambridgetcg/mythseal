# Account and private journey API

`account-api.mjs` is the Cloudflare Worker entry point. It delegates non-API
requests to `ASSETS`. The browser uses same-origin JSON requests and contains no
Supabase SDK or session tokens. This API backs up editable offline journeys; it
does not authorize cards, experience, currencies, trading, rewards or NFTs.

Required environment:

- `APP_ORIGIN`: exact origin, normally `https://mythseal.com`.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`: the intended development project.
  The Worker uses ordinary player sessions and needs no service-role credential.
- `OTP_ENABLED`: explicitly `true` only after email delivery is configured.
- `AUTH_RATE_LIMIT`: Cloudflare binding applied to OTP requests and verification
  together by trusted Cloudflare client IP. Missing protection fails closed.
- `BACKUP_RATE_LIMIT`: Cloudflare binding applied to cloud writes/deletes by
  verified account ID. Missing protection fails closed.
- `ASSETS`: the existing allowlisted static asset binding.

Local development may set `ALLOW_INSECURE_LOCAL_AUTH=true` with an HTTP loopback
`APP_ORIGIN`. It uses separate `mythseal-local-*` cookies. It cannot weaken cookie
security for a non-loopback origin. Production cookies use `__Host-`, `Secure`,
`HttpOnly`, `SameSite=Lax` and no Domain attribute. Authenticated responses are
never cacheable. Every mutation requires the exact Origin and JSON content type.

The SDK restores/refreshes access and refresh tokens per request, then verifies
the account with `getUser()`. An upstream outage preserves session cookies;
explicit invalid-session errors clear them. Logout always clears this browser
after its CSRF checks, and reports incomplete remote revocation when unavailable.
Auth events capture any token rotation during verification or RPC calls; unchanged
tokens are not reissued. Browser requests serialize with a shared Web Lock when
supported, and journey requests carry `X-Mythseal-Account` as a stale-tab guard.
The Worker compares that ID with the verified identity before accessing storage;
it never uses the header to select an owner. JWT revocation is subject to Supabase's session/token behavior; this layer does
not claim instantaneous invalidation of independently copied access tokens.

| Route | Request | Success response |
| --- | --- | --- |
| `GET /api/v1/account` | — | `{authenticated,user,emailEnabled,journeyVersions,accountFeatures,minClient?,recommendedClient?}` |
| `POST /api/v1/auth/otp` | `{email}` | `{sent:true}` |
| `POST /api/v1/auth/verify` | `{email,token}`; six-digit code | `{authenticated:true,user,emailEnabled}` |
| `POST /api/v1/auth/logout` | `{}` | `{authenticated:false}` |
| `GET /api/v1/journey` | — | `{backup,revision}` |
| `PUT /api/v1/journey` | `{expectedRevision,snapshot}` | `{backup,revision}` |
| `DELETE /api/v1/journey` | `{expectedRevision}` | `{backup:null,revision}` |

`backup` is null or `{revision,updatedAt,snapshot}`. New accounts start at revision
zero. Deletion clears the snapshot but preserves a monotonically increasing
tombstone revision, preventing a stale device from recreating or replacing a
newer journey. Revision conflicts return 409. All errors use
`{error:{code,message}}`; raw provider errors are never returned.

`accountFeatures` is `{deletion,sessions,export,shelf,tradingPost}`, computed
from the Worker's configuration only (`server/capabilities.mjs`, no Supabase or
database call). Each flag is true only when the flags, bindings and secrets its
routes need are present; those routes answer 503 otherwise, and the client hides
their controls. `tradingPost` makes the trading handler's flag and Hyperdrive
checks (`tradingPostGaps`, below; `server/trading-worker.mjs`): `MARKET_BETA_ENABLED === 'true'`,
`LEDGER_ENABLED !== 'false'`, a usable `env.HYPERDRIVE.connectionString`, and
on the native route (`ios`, `android`, `desktop`) `NATIVE_ENABLED === 'true'`.
It needs neither Supabase nor a signed-in player, so anonymous replies carry
it too; production reports `false`. The client shows 萬象集市's entry only when
it is `true` (the owner's choice of 2026-12-10,
[TRADING-POST-SCREEN.md](../docs/TRADING-POST-SCREEN.md)). When Supabase
cannot be reached (network, DNS or timeout failure, or a 5xx), sign-in routes
answer `503 auth_service_unavailable` and signed-in account routes
`503 account_service_unavailable`, keeping cookies and envelopes.
`email_unavailable` means email sign-in is switched off or refused by
configuration.

`private_backup.journeys` is inaccessible to browser roles. Only three public
RPCs are executable by `authenticated`: `mythseal_backup_read()`,
`mythseal_backup_write(p_expected_revision,p_snapshot)` and
`mythseal_backup_delete(p_expected_revision)`. They derive ownership from
`auth.uid()`, never a caller-supplied account ID. A transaction advisory lock
serializes each user's first insert and later changes before comparing revisions.
The database applies a 512 KiB bound to its JSONB text representation and checks
the offline envelope, profile version and absence of an unfinished battle. The
Worker also validates the complete canonical snapshot before accepting/returning
it. Stored content remains untrusted even when structurally valid.

Run API tests with `node --test tests/account-api.test.mjs`. For an **empty,
disposable local PostgreSQL database named `mythseal_test`**, set
`TEST_DATABASE_URL` locally and run `bash tools/test-backup-sql.sh`. The harness
rejects remote hosts, other database names and connection query options, and
refuses to bootstrap an existing Auth schema. It applies the migration, executes
the rollback isolation/CAS suite and races independent connections on first
insert and update. The minimal Auth bootstrap is test-only, never a Supabase
migration. On hosted development Supabase, only the real migration and optional
rollback SQL suite apply; the test bootstrap must never run there.

## Trading Post gateway (Phase T — `trading-worker.mjs`, `market-beta-gateway.mjs` & `ledger-api.mjs`)

Per owner Decision 5 (a) (2026-12-09, `docs/GAME-DESIGN-V070.md` §12), the hosted
Trading Post runs on **Cloudflare Workers + Hyperdrive** with HTTP polling rather
than SSE. The apex Worker (`server/account-api.mjs`) routes `/api/v1/ledger/*` and
`/api/native/v1/ledger/*` to `server/trading-worker.mjs` while leaving all live
account and journey routes unchanged.

- **Workers + Hyperdrive path (`server/trading-worker.mjs`):** lazily imported
  (and memoized) inside `server/account-api.mjs`'s ledger branch only when
  `MARKET_BETA_ENABLED === 'true'`, so live account sign-in and cloud backup
  cold starts never evaluate `pg`, `viem`, or the Postgres engines while the
  Trading Post is off. Reads `env.HYPERDRIVE.connectionString` and creates a
  request-scoped `pg.Pool` (`max: 1`, closed in `finally`) under
  `nodejs_compat`, backed by `PostgresAuthoritativeLedger` and
  `PostgresMarketEngine` (each transaction runs
  `BEGIN; SET LOCAL ROLE game_api; ...; COMMIT;`). Caps request bodies to
  `16 KiB` (`413 REQUEST_TOO_LARGE`, rejecting oversized `Content-Length` and
  cancelling oversized streams) before creating a pool or authenticating. Fails
  closed with `503` whenever `MARKET_BETA_ENABLED !== 'true'`
  (`MARKET_BETA_DISABLED`), `LEDGER_ENABLED === 'false'` (`LEDGER_DISABLED`),
  `NATIVE_ENABLED !== 'true'` on native paths (`NATIVE_DISABLED`),
  `env.HYPERDRIVE.connectionString` is missing/invalid
  (`TRADING_DB_UNAVAILABLE`), or PostgreSQL/Hyperdrive connection or timeout
  failures occur (`ECONNREFUSED`, `ETIMEDOUT`, `'Connection terminated'`,
  SQLSTATE `57P01` or class `08xxx` -> `503 TRADING_DB_UNAVAILABLE`).
  Production (`wrangler.jsonc`) keeps `MARKET_BETA_ENABLED` unset and binds no
  Hyperdrive, so Trading Post stays OFF in production. The flag and connection
  checks are also `tradingPostGaps(env, platform)` in `server/capabilities.mjs`
  (which owns `resolveHyperdriveConnectionString`; this module re-exports it), so
  GET account's `accountFeatures.tradingPost` answers the same question without
  loading `pg`; `tests/account-features.test.mjs` checks the two agree.
- **Web door (`/api/v1/ledger/*`):** verifies Supabase HttpOnly cookies
  (`__Host-mythseal-access` / `__Host-mythseal-refresh`), requires exact
  `APP_ORIGIN`, ignores `Authorization`, and derives `user.platform = 'web'`.
- **Native door (`/api/native/v1/ledger/*`):** uses exact-origin CORS from
  `NATIVE_ORIGINS` (including `Idempotency-Key` in preflight headers), ignores
  cookies (I1), unseals `Authorization: Mythseal ms1...` with `NATIVE_SESSION_KEYS`
  / `NATIVE_SESSION_KID`, enforces the refresh margin and P-256
  `X-Mythseal-Binding` proof on refresh, derives `user.platform` strictly from
  the envelope (LG3), and blocks web-only wallet/sealing routes (`/wallet/*`,
  `/seal`) with `403 STORE_FIREWALL_BLOCKED` (I3) even if `WALLET_SEAL_ENABLED`
  were ever turned on.
- **Polling events route (Decision 5 (a) / LG9):**
  - `GET /api/v1/ledger/market/events?after=<cursor>[&limit=50]` (and native
    `GET /api/native/v1/ledger/market/events?after=<cursor>[&limit=50]`)
  - **Auth & region rules:** identical to all other Trading Post reads — requires
    a verified session (web cookies or native `ms1.` envelope), exact origin/CORS,
    optional closed-beta allowlist, and per-account read rate limit; stays **open**
    in the EU/EEA (no `451 REGION_HOLD` on reads, per Decision 10 (a)).
  - **Query parameters:**
    - `after` (optional, default `0`): non-negative integer cursor returned by the
      previous poll. Malformed values return `400 INVALID_CURSOR`.
    - `limit` (optional, default `50`, clamped `1..100`): max events per page.
  - **Response (`200 OK`):**
    ```json
    {
      "events": [
        {
          "eventId": 42,
          "actorPublicId": "ms-trd-0123456789ab",
          "eventType": "price_alert_triggered",
          "listingId": "ms-trade-000001",
          "barterId": null,
          "wantOrderId": null,
          "friendCode": null,
          "alertId": "ms-alert-000001",
          "assetId": "ms-asset-000009",
          "title": "...",
          "payload": {},
          "readAt": null,
          "createdAt": "2026-12-10T12:00:00.000Z"
        }
      ],
      "cursor": "42",
      "retryAfterSeconds": 15
    }
    ```
    Events are ordered by `eventId ASC` strictly greater than `after` and scoped
    strictly to the signed-in recipient (`market_events.recipient_id`), passed
    through `stripInternalIds()` (LG2: zero internal or auth UUIDs). In
    `PostgresMarketEngine._emitEvent`, each insert takes a per-recipient
    transaction-scoped advisory lock (`pg_advisory_xact_lock`, acquired in
    sorted lock-key order for multi-recipient price alerts after row updates) so
    a recipient's `eventId` order matches commit order and sequential polls
    using `after=<cursor>` never skip concurrent commits. When no new events
    exist, `events` is `[]` and `cursor` stays equal to `after` (or `"0"` on
    first poll). `retryAfterSeconds` defaults to `15` (optionally configured via
    `MARKET_EVENTS_POLL_SECONDS`, clamped `5..300`).
  - **SSE on Workers vs Node local dev:** on Workers + Hyperdrive,
    `GET /api/v1/ledger/market/stream` answers `501 SSE_NOT_SUPPORTED` because
    Hyperdrive does not support persistent `LISTEN/NOTIFY` streams. The standalone
    Node host (`startMarketBetaServer` in `server/market-beta-gateway.mjs` and
    `tools/market-dev-server.mjs`) keeps SSE working for local development.
- **OD9 App Review trader sandbox (review T3):** the reviewer is the verified
  session whose email matches `REVIEW_EMAIL` (`REVIEW_TRADER_USER_ID` is an
  optional extra id). Every ledger account it touches is flagged
  `review_sandbox` and trades only with `REVIEW_TRADER_COUNTERPARTY_ID` under
  `REVIEW_TRADER_COIN_CAP` (default 500 coins); real players never see review
  listings. Trade writes answer `503 REVIEW_SANDBOX_UNCONFIGURED` unless
  `REVIEW_EMAIL` is set or the deployment declares
  `REVIEW_TRADING_SANDBOX="off"` (loopback dev origins excepted), and
  `503 REVIEW_SANDBOX_MISCONFIGURED` when the counterparty is missing, invalid,
  has no ledger account or is itself flagged.
- **Daily claim (Decision 4 (c); values decided by the owner on 2026-12-10):**
  `POST /api/v1/ledger/daily-claim` (`Idempotency-Key` required; a retry
  returns the same receipt) grants, once per UTC day per account,
  `DAILY_CLAIM_COINS` = 100 coins and `DAILY_CLAIM_CARD_COUNT` = 3
  base-printing cards of different characters, listed in the receipt's
  `cards`; `GET` returns the status. A second claim the same day answers
  `409 DAILY_CLAIM_ALREADY_TAKEN`, and the claim answers `451 REGION_HOLD`
  from the EU/EEA like a trade write. Postgres refuses a claim whose coins,
  card count, characters or printings differ (`docs/PHASE-T-HOSTING-AND-GATES.md`
  §2a).
- **LG10 migration promotion:** ledger SQL remains quarantined in
  `supabase/ledger-migrations/`. Build a consolidated, strictly-monotonic
  migration (`> supabase/migrations/`) with
  `node tools/export-phase-t-migration.mjs --out /tmp/phase-t.sql` (or
  `--promote` only when owner signs off Phase T on staging).
- **Verification:** run `node --test tests/phase-t-ledger-gates.test.mjs tests/trading-workers-hyperdrive.test.mjs`,
  `node tools/simulate-market-economy.mjs`, and (against disposable
  `mythseal_test`) `bash tools/test-backup-sql.sh && bash tools/test-ledger-sql.sh`.
  Against staging (once owner provisions Hyperdrive and enables flags), run
  `node tools/staging-trading-gates.mjs --origin https://staging.mythseal.com`
  and `--mode full`.
