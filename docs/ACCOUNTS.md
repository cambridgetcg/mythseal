# 旅程閣 · Accounts and private offline backups

v0.5.0 adds a place to sign in, compare journeys and deliberately back up or
restore local progress. Each account holds one current cloud backup. It preserves
the existing game save format and keeps gameplay available without an account.

## Current readiness

**2026-12-07:** production runs `main` at `e04e740` (client 0.6.1) since
2026-12-04, and its Supabase project is paused, so sign-in and cloud backup are
down; web backup was already off because production offers only format 1 (L1).
See [HOSTING.md](HOSTING.md#current-state--2026-12-09) and the owner's
[restore runbook](PRODUCTION-RESTORE-2026-12.md). What the 2026-12-07 fix set
changes is [at the end of this file](#account-changes-in-the-2026-12-07-fix-set).
The table below is the v0.5.1 record of 2026-09-21.

| Layer | Verified state |
| --- | --- |
| Browser UI and Worker adapter | Implemented; local unit/API tests and nine intercepted browser flow groups passed. |
| Development database | Migrations `20260921210000` and `20260921210100` applied to Free London `mythseal-dev`; hosted rollback isolation/CAS checks passed with zero fixture users left. |
| Real-provider adapter | Local handler ↔ hosted Supabase Auth/RPC verified disposable-account sessions, save/read, conflicts, isolation, deletion/recreation and a 2,000-card boundary fixture; cleanup confirmed. No email was sent. |
| Hosted Auth settings | Site/redirect origin `https://mythseal.com`, confirmed email required, six-digit code, 600-second expiry and 60-second resend interval applied and read back. |
| Email provider | Resend verified `auth.mythseal.com` and all five DNS records at **2026-09-21 21:15:31 UTC**. Supabase custom SMTP and both OTP templates passed all 16 non-secret setting readbacks at **21:16:00.449 UTC**. Tracking remains off; the owner's receiving-enabled setting was preserved. |
| Public player login | **Enabled in deployed v0.5.1: `OTP_ENABLED=true`.** Real HTTPS generated-OTP verification, secure session cookies, account/journey read and logout passed at 21:24:50.578 UTC; fixture cleanup verified. |
| Local owner pilot | At **21:18:34.252 UTC**, the owner confirmed receiving a numeric email code and successful login through `http://127.0.0.1:8791/`. Setup/check tools sent no real email; the owner initiated this flow. |
| Website release | v0.5.1 deployed from `ea48558` at 21:24:31.875 UTC. Live 19-asset/13-private-path checks passed; browser assets are unchanged from v0.5.0. Earlier backup/isolation/conflict and 2,000-card evidence remains recorded in [HOSTING.md](HOSTING.md). |

The release describes the archive UI as present and email login/private backup as
features controlled by runtime readiness. Developer CLI login is a separate
authorization and never signs the owner into a player account.

## Using the archive

1. Open **旅程閣** from the header. The left panel shows this browser's journey.
   Once email delivery is enabled, request a code and enter its six digits.
   Signing in reads account/cloud status without uploading, merging or replacing
   either journey.
2. Choose **備份此裝置** to save the current local journey. A later upload replaces
   that account's previous cloud snapshot only if its revision is still current.
3. Choose **恢復雲端旅程**, compare the displayed journeys and confirm. The game
   rechecks both the cloud revision and the current local save before replacing
   anything. It first saves the displaced local journey as a recovery copy.
4. The recovery panel can download that copy or restore it after another
   confirmation. Restoring the recovery copy retains the displaced journey as
   the next recovery copy. Only one recovery slot is maintained per browser.
5. **刪除雲端備份** requires confirmation and leaves the current browser's progress
   untouched. Signing out also preserves local progress and any saved battle.

Finish or abandon an unfinished battle before uploading or restoring a journey.
Cloud conflicts disable changes until the player explicitly rereads and reviews
the updated cloud record. There is no automatic retry that overwrites another
device's progress and no automatic merge. Restoration requires browser Web Locks
to serialize the local replacement with other tabs' profile changes.

Clearing site data removes local progress and recovery copies. Origins are
separate: `mythseal.com`, localhost and different local ports do not share saves.
The footer's **匯出旅程備份** remains available for independent local exports.

**Local source after v0.5.1 (D2, 2026-10-12; merging by D2's PR, not deployed).** The
旅程閣 tools add **匯入旅程備份**, which restores a 匯出旅程備份 file through the
same strict restore as **恢復雲端旅程** (recovery copy first, nothing written on
refusal), and a status line with the date of this device's last successful
**備份此裝置** (上次備份) and, separately, of the last export download it started
(上次匯出), recorded on this device only. A page cannot tell whether the browser
saved an exported file, so since the second D2 review an export is never shown or
counted as a backup. The import also takes a v0.5.1 (profile v3) export, migrated
as this device would migrate that journey under its old key. The unfinished-battle
refusal of every restore now reads 請先完成或放棄未完對局，再恢復旅程；本機旅程未有更改。
On a journey this device has just started, the lobby offers 有舊旅程？由備份還原 with
雲端旅程, which opens 旅程閣; 旅程閣 looks the account up as usual and, for a
signed-in player with a cloud backup, opens this restore confirmation, and
otherwise its 雲端旅程 tab (the sign-in for a guest; changed after the first D2
review: 雲端旅程 used to need 旅程閣 to know the account already; after the
second, it selects that tab instead of 此裝置). The import confirmation says when
it replaces the one recovery copy this browser keeps. After a confirmed
**刪除雲端備份** the status line reads 上次備份：(date) · 雲端備份已刪除 (changed after the
third D2 review; it kept reading 雲端備份); it cannot see a delete or overwrite made on
another device. Nothing is uploaded or restored without the player's
confirmation, and the lobby sends no account request of its own.
[LOCAL-COMMANDS §11 and §19](LOCAL-COMMANDS.md#19-file-import-and-save-safety-d2-2026-10-12)
own the rules.

## What a backup contains

The versioned envelope is
`{format:"mythseal.offline-journey",version:1,profile:<canonical v3 profile>}`.
It retains each local card's ID, XP, level, acquisition record, battle history and
lock; the exact copies selected in all three saved decks; merchant-held copies;
and normal journey resources, daily records and progression. Daily rollover is
still applied normally when an older save is restored.

The shared validator rejects unfinished battles, duplicate card IDs, unknown or
repair-requiring data, unsupported versions, excessive nesting, invalid Unicode
and snapshots exceeding the **512 KiB PostgreSQL JSONB text budget**. At most
**2,000 owned plus merchant-held copies** fit the current card-count policy. The
byte limit may apply first. Rejection leaves the local journey intact.

These are backups of **editable offline data**. Their IDs are not globally issued
online assets. A saved card, XP total or currency balance does not establish
server-verified ownership, trade entitlement or a mint claim. The authoritative
economy and NFT work described in [BACKEND-STACK.md](BACKEND-STACK.md) remain a
separate phase.

## Session and storage boundary

The browser remains dependency-free and calls the same-origin Worker API. Only
the server bundle imports the maintained Supabase SDK. Production access and
refresh tokens use host-only `__Host-` cookies with `Secure`, `HttpOnly` and
`SameSite=Lax`; the UI receives only the account ID/email and feature readiness.
It does not store tokens in local storage or return them in JSON.

Each request restores the session through the SDK and verifies the user with
`getUser()`. Ordinary authenticated reads do not rewrite unchanged cookies.
An upstream outage is reported separately from an invalid session. Logout clears
this browser's cookies and reports when remote session revocation could not be
confirmed. This does not promise instantaneous revocation of independently
copied access tokens.

Mutations require an exact allowed Origin and JSON content type, with bounded
request bodies. Account/auth responses are not cacheable. Cloudflare bindings
limit OTP request/verification attempts by client IP and backup writes by account;
missing required protection fails closed. The Worker uses a publishable project
key and the player's session, without a service-role or database-superuser key.

`private_backup.journeys` has RLS enabled and grants no direct schema/table access
to client roles. Three authenticated-only RPCs perform reads, writes and deletion
using `auth.uid()` rather than a caller-supplied user ID. The elevated functions
have fixed search paths and explicit actor checks. A per-account transaction
lock serializes even first creation before checking the expected revision.

A stale expected revision raises `PT409`, returning an HTTP conflict immediately
instead of using a retryable database serialization error. The player must review
the newer cloud state before another write.

Deletion retains a row with a null snapshot and an increasing revision. This
tombstone prevents an older device from recreating a deleted backup with revision
zero. Deleting the Auth user cascades to its stored journey; a self-service
account-deletion screen is not implemented in this slice.

The 19-file public allowlist includes only browser assets. Server source, SQL,
tests, credentials and private documentation stay outside the public artifact.
See the [server contract](../server/README.md) for endpoint and environment details.

## Email setup and owner pilot

Supabase custom SMTP is now configured. The earlier default sender rejected the
custom-template update; the successful configuration at **2026-09-21
21:16:00.449 UTC** supersedes that limitation for this project.
[Supabase SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp).

The sender is `Mythseal <login@auth.mythseal.com>`, using `smtp.resend.com`, port
`465` and username `resend`. A dedicated `sending_access` key restricted to the
verified domain supplies the SMTP password. It was captured privately in an
ignored mode-`0600` file and is absent from Git, browser assets and Worker
bindings. The setup passed the expected project/domain identity guards and all
16 non-secret settings matched on readback. Resend verified all five DNS records
at **21:15:31 UTC**. The owner's manual DNS setup also enabled receiving; that
setting was preserved and does not implement an incoming-mail game feature.
No paid plan change was made; the Resend billing tier was not independently
inspected. Receiving mail and a paid Supabase API custom domain are unnecessary
for the code flow.
[Resend Supabase SMTP setup](https://resend.com/docs/send-with-supabase-smtp),
[domain verification](https://resend.com/docs/dashboard/domains/introduction).

The checked-in `supabase/templates/otp.html` is applied to both confirmation and
magic-link email templates. It includes `{{ .Token }}` for the numeric-code UI;
the configured code has six digits, expires after 600 seconds and has a
60-second resend interval. The Worker verifies `{email,token,type:"email"}`
through the SDK. Numeric codes do not require a browser callback or a shared
device with the mail reader.
[Supabase email OTP guide](https://supabase.com/docs/guides/auth/auth-email-passwordless).

The owner initiated and confirmed numeric-code delivery and successful local-pilot
login at **21:18:34.252 UTC**. The pilot used `http://127.0.0.1:8791/`, whose browser
storage is separate from mythseal.com. Setup/check tools sent no real email.
Players can now open **旅程閣** on mythseal.com, enter their email, choose
**取得登入驗證碼**, then enter the code and choose **登入旅程閣**.

v0.5.1 is deployed with public OTP enabled. A synthetic generated-code check through
the real HTTPS API verified sign-in, secure cookies, private account/journey access
and logout, then confirmed fixture cleanup. That check sent no email. A mailbox-delivered
sign-in through the public browser origin and physical cross-device restore remain
separately unverified.
Real-provider adapter tests already cover disposable accounts and storage
isolation, but intercepted browser smoke cannot establish mailbox delivery.
[CONNECTIONS.md](CONNECTIONS.md) records service evidence;
[VALIDATION.md](VALIDATION.md) separates local, hosted SQL and browser checks.

## Account changes in the 2026-12-07 fix set

`proposal · 2026-12-07`: the contract that five branches bring to `main`
together (`fix/account-server-sql`, `fix/account-client`,
`fix/ledger-trading-gates`, `fix/ops-tools-supabase` and this documentation
branch). They fix the agent-side findings of the 2026-12-04 account code review
and Supabase configuration check. Nothing in them is deployed, and none of the
new migrations is applied to a hosted project. The Worker route contract itself
is owned by [server/README.md](../server/README.md); this section lists what
changed so that other branches and the owner can find it.

**Production with today's bindings** (one secret, `AUTH_RATE_LIMIT`,
`BACKUP_RATE_LIMIT`; migrations v1 only, then v2 and v3 after the owner's L1
step): email sign-in and v1/v3 backup work as before; `accountFeatures` reports
all four features `false`, so the game hides deletion, the device list, export
and the shelf; every Phase 3/4 route still answers 503. Its fifth flag,
`tradingPost` (added 2026-12-10), is `false` too, so 市集 shows no 萬象集市 entry.
This is covered by tests, not by a deploy.

### Routes, fields and error codes

| Where | Change |
| --- | --- |
| `GET /api/v1/account`, `GET /api/native/v1/account` | New `accountFeatures: { deletion, sessions, export, shelf, tradingPost }`, booleans, always present (anonymous replies too), computed from configuration only (`server/capabilities.mjs`, review L2). **deletion** needs `ACCOUNT_SENSITIVE`, `AUTH_GUARD` with `EMAIL_HMAC_KEY`, `RPC_PROOF_KEY`, `ERASURE_LIST`, `STEPUP_KEY` with a `MAILER` binding, `PUBLIC_IP`, and no `CAP_OFF_ACCOUNT_DELETION`; **sessions** needs `ACCOUNT_CONTROLS_ENABLED`, `SESSION_REGISTRY_ENABLED` and `ACCOUNT_SENSITIVE`; **export** needs `ACCOUNT_CONTROLS_ENABLED` and `ACCOUNT_SENSITIVE`; **shelf** needs `ACCOUNT_CONTROLS_ENABLED`, `BACKUP_RATE_LIMIT` and no `CAP_OFF_SHELF_WRITES`. All four also need Supabase configured. **tradingPost** (added 2026-12-10, [TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md)) makes the trading handler's flag and Hyperdrive checks instead (`server/trading-worker.mjs`): `MARKET_BETA_ENABLED` `"true"`, `LEDGER_ENABLED` not `"false"`, a usable `HYPERDRIVE` connection string, and on the native route `NATIVE_ENABLED` `"true"`; it needs no Supabase |
| `POST auth/otp`, `POST auth/verify` (web and native) | `503 auth_service_unavailable` when Supabase cannot be reached: network, DNS or timeout failures, 5xx including Cloudflare 52x and a paused project's 540, and non-JSON replies (config A1). Each Auth call has a 12 s deadline |
| Signed-in account routes and `GET account/delete/status` | `503 account_service_unavailable` for the same outages; cookies and envelopes are kept. A non-JWT cookie is a bad session (sign-out), not an outage |
| `email_unavailable` | Now means only: email sign-in off by configuration, a GoTrue 4xx refusal, the global send budget, or a misconfigured review address |
| `POST account/delete` | `503 deletion_unavailable` before any intent or RPC when `ERASURE_LIST` is unbound or `CAP_OFF_ACCOUNT_DELETION` is set (review D2, W7). An RPC `42501` now answers `503 deletion_unavailable` and records `deletionProofRejected` or `deletionRpcRefused`, instead of `403 step_up_required` (review D5, config W1); only the Worker's own step-up check answers 403. After any other RPC failure the Worker reads `mythseal_deletion_status`, and if the deletion committed it writes the erasure entry and answers `200 {deleted, receipt}` (review D4) |
| `GET account/delete/status` | On `completed`, also finishes the erasure from an open intent (best effort; reply unchanged) |
| `GET account/export` | Always reads v3 (null only when the V3 flag is off and the RPC is missing). `shelf[]` items carry `snapshot`; past 32 copies they carry `snapshot: null, snapshotOmitted: true` (review C7) |
| Sessions list and revoke | Without `ACCOUNT_CONTROLS_ENABLED` and `SESSION_REGISTRY_ENABLED`: `503 account_unavailable` (no longer an empty list). Web sessions are registered at sign-in and rotation; `GET sessions` first touches the asking session, and a fallback revocation found there signs it out with 401 (review C3) |
| Shelf routes | `503 cloud_unavailable` without `ACCOUNT_CONTROLS_ENABLED`. Contract the client relies on: on `POST /api/v3/shelf`, 400/413/426/429/503 mean "refused, a restore may go on without the shelf"; `409 shelf_full` means the budget is full |
| `POST auth/logout` | With the registry active, calls `mythseal_session_end(p_scope)`: `this` and `all` before `signOut`, `others` only after `signOut` succeeds; best effort (review C6) |
| Native carrier | `X-Mythseal-Binding` is required on every native route whenever the access token is within max(refresh margin, 120 s) of expiry or has no `exp`; a token rotation without a verified binding answers 401 with `X-Mythseal-Session: cleared` (review N1). Envelopes without `bk` (Simulator) still refresh unbound |
| Refresh margin | `min(300 s, floor((exp − iat) / 2))`, or 300 s without `iat` (config U4), for the write refusal and `GET account`'s refresh-ahead. **Not yet** in `server/market-beta-gateway.mjs`, which keeps a fixed 300 s and the older binding rule |
| `Mythseal-Client` header | No longer switches on the Phase 4 RPCs (`mythseal_backup_v3_replace`, `mythseal_backup_formats`, the registry); only `ACCOUNT_CONTROLS_ENABLED` does, on both carriers (review C2). The header still turns on the refresh margin, `GET account`'s refresh-ahead and `minClient` |
| App Review sign-in (OD9 b) | Refuses to run without `AUTH_GUARD` (`503 guard_unavailable`). An AuthGuard `review` window allows 8 wrong codes per 24 hours, then `429 code_window_closed` for every IP until the code rotates. `auth/otp` for the review address gets the same cooldown and daily cap as any address and sends no email. `REVIEW_CODE_HMAC` may be `<64-hex>.<16-hex key check>` (`formatReviewCodeSecret` in `server/auth-guard.mjs`); stale, incomplete or malformed secrets fail closed with `503 email_unavailable` (review S1, config W6) |
| Step-up mail | The apex calls only `MAILER.fetch('https://mythseal-mailer.internal/step-up')` with JSON `{to, purpose, code}` (no `subject`); the mailer has no RPC methods. A code counts against the player's 5 a day and the global budget only once it is handed over; a failure refunds both and records `stepUpMailFailures` (review D1) |

### Switches

| Variable | Meaning | Production |
| --- | --- | --- |
| `ACCOUNT_CONTROLS_ENABLED` | Declares migration `20261212000000` applied; the only switch for its RPCs | `"false"` |
| `SESSION_REGISTRY_ENABLED` | Effective only with `ACCOUNT_CONTROLS_ENABLED` | `"false"` |
| `ACCOUNT_PURGE_ENABLED` | Declares `20261213000400` applied; with `ACCOUNT_CONTROLS_ENABLED`, a signed-in `GET /api/v1/account` asks for the global purge after the reply, at most once per 15 minutes per isolate | unset |
| `CAP_OFF_ACCOUNT_DELETION` | Kill switch, now enforced by the delete route | unset |
| `JOURNEY_V2_ENABLED` | Must stay off: `20261213000100` revokes direct v2 writes, so enabling it needs `supabase/rollback/20261213000100_retire_v2_writes.down.sql` first | `"false"` |

### Owner and operator interfaces

- **`MythsealOps`**, a named `WorkerEntrypoint` on the apex (`services: [{ binding, service: "<apex worker>", entrypoint: "MythsealOps" }]`; no route reaches it): `counters()`, `ackAlerts(seen)` (subtracts the counts given), `staleIntents()`, `recoverIntent(reqHash)`, `diskUsage()`, `intent(reqHash)` (includes the uid), `closeIntent(reqHash)` and `configCheck()`. Every method except `configCheck()` rejects with `guard_unavailable` without `AUTH_GUARD`. `configCheck()` returns `{ emailSignIn, accountFeatures, featureGaps, review, retentionPurge, problems }` and no secret values; an empty `problems` list means nothing was found. A closed Trading Post shows in `featureGaps.tradingPost` but never in `problems`, because it stays closed on purpose until the owner opens it. Note: `closeIntent` takes the request hash only, where design §5.5a says `(reqHash, receipt)`.
- **Alert counters:** `globalBudgetTrips`, `ipBudgetTrips`, `addressLockouts`, `reviewSignIns`, `reviewCodeFailures`, `reviewLockouts`, `reviewConfigInvalid`, `stepUpMailFailures`, `erasureWriteFailures`, `deletionProofRejected`, `deletionRpcRefused`, `deletionsRecovered`; `deletionIntents { open, stale }` flags intents open 7 days or more.
- **Open-intent index:** AuthGuard's `global` object keeps `sha256(d)` and the open time of each open deletion intent, with no uid, for at most 30 days (inside the privacy page's 30-day limit for deletion intents).
- Nothing reads these counters yet: the `mythseal-watch` Worker only probes reachability ([HOSTING.md](HOSTING.md#mythseal-watch)).

### Database

| Migration | Adds |
| --- | --- |
| `20261213000000_default_privileges` | Removes hosted Supabase's defaults that grant `anon` and `authenticated` every new object `postgres` creates in `public` (config D2, partly: the global `PUBLIC` EXECUTE revoke waits for the ledger grants). A catalogue guard in CI fails on any public function executable by `PUBLIC` or by `anon` outside `mythseal_health`, `mythseal_db_usage` and `mythseal_deletion_status` |
| `20261213000100_retire_v2_writes` | Revokes EXECUTE on `mythseal_backup_v2_write` and `mythseal_backup_v2_delete` from clients (config D3) |
| `20261213000200_shelf_known_writer_only` | `private_backup.mutate_journey_v3` shelves a "replaced" copy only when the stored writer session is known and differs (config M10) |
| `20261213000300_db_usage_disk_limit` | Owner setting `private_account.db_usage_limit`; `mythseal_db_usage()` divides by it, defaulting to 8 GiB (config D1) |
| `20261213000400_account_purge` | `private_account.purge_expired_rows(p_source)`; `public.mythseal_purge_expired()` → `{"ran": bool}`, `authenticated` only, at most once an hour; `private_account.schedule_account_purge()` for the pg_cron job `mythseal-account-purge` (`17 3 * * *`); `private_account.purge_state` (config D6, review C5) |
| `20261213000500_session_end` | `public.mythseal_session_end(p_scope 'this'\|'others'\|'all')` → `{"ended": n}`, `authenticated` only, never deletes rows marked `revoke_requested_at`; `mythseal_session_list` also drops the caller's rows whose `auth.sessions` row is gone, when that table is visible (review C6) |

Also: guarded undo files in `supabase/rollback/`, the read-only probe in
`supabase/probes/`, and `supabase/config.toml` holding production's intended
Auth values with a `[remotes.staging]` overlay ([supabase/README.md](../supabase/README.md)).
How the owner applies them: [PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md)
(only v2 and v3 now) and [STAGING-RUNBOOK.md](STAGING-RUNBOOK.md) (staging first).

### Web client

- **Feature gating:** 裝置與登入紀錄, 30 日暫存架, 下載帳戶資料 and 刪除帳戶 (and their lists and dialogs) show only when the matching `accountFeatures` flag is exactly `true`; with no field every one is hidden. 登出其他裝置 stays on every Worker. 市集's 萬象集市 entry follows `tradingPost` the same way, signed in or not; 市集 looks the account up once a page for it ([TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md)).
- **`Mythseal-Client: web/<WEB_CLIENT_VERSION>`** is sent on every `GET account`; on other routes only to a Worker that sent `accountFeatures`; on journey calls only when `accountFeatures.shelf` is true. `WEB_CLIENT_VERSION` in `account-client.mjs` (`0.6.1`) must equal `package.json`'s version; a test enforces it, so bump both together.
- **Older cloud copies** (review C1): non-empty older namespaces show as 較早的雲端備份 with a restore button; after the first v3 upload the v1 copy moves there instead of disappearing.
- **First-sign-in chooser** (review C4, only with the shelf flag): when the cloud copy differs from the device, the player chooses; 保留此裝置的旅程 first shelves the account's v3 copy (`POST /api/v3/shelf`, reason `first_sign_in`), and a restore over a played device journey first tries to shelve the device copy (reason `chooser`). Shelf keys are reused across retries per account and content.
- **Pending deletion** (review D7): before the delete POST the client saves `{v: 1, d, accountId, savedAt}` under the localStorage key `mythseal.account.pending-deletion.v1` (no email; at most 30 days), so 查詢刪除狀態 survives a reload.
- **Messages:** zh-Hant text for `auth_service_unavailable` and `account_service_unavailable`, both saying this device's journey is kept.
- **privacy.html** gains the §6.9 retention list (review P1). Its effective date reads 2026-12-07; the owner sets it to the actual deploy date.
- **Payload:** first-screen gzip headroom is now about 8 bytes above the 120 KiB alert floor in `tests/asset-pipeline.test.mjs`. Any change that adds first-screen bytes (`app.mjs`, `index.html`, `styles.css` or the account files) will fail it until a minifying build step or lazy loading is decided.

### Still open from the code branches

- `server/market-beta-gateway.mjs`: the scaled refresh margin and the native binding rule (config U4, review N1 analogue).
- `tools/review-code-hmac.mjs`, the owner tool that prints `REVIEW_CODE_HMAC` (config W6).
- `mythseal-watch` reading `MythsealOps` (`configCheck`, counters, stale intents) and emailing on alerts (review S2, design §6.6).
- `ACCEPTED_STAGING_ADVISOR_LINTS` entries for the new definer functions and deny-all tables, without which the full staging smoke fails after the `20261213*` push.
- An `ERASURE_LIST` binding in `wrangler.staging.jsonc` (owner-created namespace id).
- The global `PUBLIC` EXECUTE revoke (config D2) after the ledger SQL grants its helper functions explicitly.
- How ordinary players earn tradable cards online (Trading Post T4; [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md)).
- Hosted proof on staging: native refresh near expiry, the outage codes, `auth.sessions` visibility for the device list, `ALTER DEFAULT PRIVILEGES` and `cron.schedule` as `postgres`.
