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
| `GET /api/v1/account` | — | `{authenticated,user,emailEnabled,journeyVersions,accountFeatures,minClient?}` |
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

`accountFeatures` is `{deletion,sessions,export,shelf}`, computed from the
Worker's configuration only (`server/capabilities.mjs`). Each flag is true only
when the flags, bindings and secrets its routes need are present; those routes
answer 503 otherwise, and the client hides their controls. When Supabase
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

## Trading Post gateway (Phase T — `market-beta-gateway.mjs` & `ledger-api.mjs`)

`server/market-beta-gateway.mjs` exposes the authoritative Trading Post and
ledger routes behind explicit opt-in flags (`MARKET_BETA_ENABLED=true`, plus
`NATIVE_ENABLED=true` on native) without top-level `node:http` or `node:crypto`
imports so the same `Request -> Response` handler runs on Cloudflare Workers +
Hyperdrive or a standalone Node 22 host (see `docs/PHASE-T-HOSTING-AND-GATES.md`
for the LG9 hosting & PITR record):

- **Web door (`/api/v1/ledger/*`):** verifies Supabase HttpOnly cookies
  (`__Host-mythseal-access` / `__Host-mythseal-refresh`), requires exact
  `APP_ORIGIN`, ignores `Authorization`, and derives `user.platform = 'web'`.
- **Native door (`/api/native/v1/ledger/*`):** uses exact-origin CORS from
  `NATIVE_ORIGINS` (including `Idempotency-Key` in preflight headers), ignores
  cookies (I1), unseals `Authorization: Mythseal ms1...` with `NATIVE_SESSION_KEYS`
  / `NATIVE_SESSION_KID`, enforces the 5-minute refresh margin and P-256
  `X-Mythseal-Binding` proof on refresh, derives `user.platform` strictly from
  the envelope (LG3), and blocks web-only wallet/sealing routes (`/wallet/*`,
  `/seal`) with `403 STORE_FIREWALL_BLOCKED` (I3).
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
- **Verification:** run `node --test tests/phase-t-ledger-gates.test.mjs`,
  `node tools/simulate-market-economy.mjs`, and (against disposable
  `mythseal_test`) `bash tools/test-backup-sql.sh && bash tools/test-ledger-sql.sh`.
