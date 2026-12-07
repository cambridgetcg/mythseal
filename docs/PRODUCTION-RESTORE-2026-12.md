# Bring production back and fix L1 · owner runbook, 2026-12

**Status:** `proposal · 2026-12-07`. An ordered list of the owner's steps to resume the
production Supabase project, take a copy of the player data, and turn cloud backup back on
for web players (review finding L1). Nothing here has been run. Every step is the owner's:
agents hold no production credential (design OD13, OD13b (a)).

**Sources.** The Supabase configuration check of 2026-12-04 ("What the owner must do", and
findings A1, A2, U1 and M11 with the skeptics' corrections), the account code review of
2026-12-04 (L1), and the design of record, [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md)
(§6.4, §6.7, §8, OD13). Both research reports are kept outside the repo; this runbook carries
what the owner needs from them.

## Where things stand (2026-12-07 16:21Z)

| What | State | How we know |
| --- | --- | --- |
| Website | Live. `release.json` shows clientVersion `0.6.1`, gitCommit `e04e740` (deployed 2026-12-04 11:48Z by an agent, with the owner's approval recorded in PR #83). The game and on-device saves work | read 2026-12-07 |
| Production Supabase (`mythseal-dev`, ref `puiuevggytoxyyearkcq`) | **Paused** (INACTIVE) on the Free plan since at least 2026-12-04 21:23Z. Email sign-in and every cloud account feature fail; signed-in players stay signed in and see 暫時未能開啟旅程閣 | Management API, 2026-12-04; status rechecked 2026-12-07 16:21Z |
| L1 | Still live. `GET /api/v1/account` reports `journeyVersions: [1]`, while the web client writes format 3, so the game greys out cloud backup and cloud delete | live read 2026-12-07 |
| Player data | One copy only: Supabase's pause backup. Free makes no daily backups, there is no point-in-time recovery, and no dump is recorded. A paused project stays restorable for up to a year, so this is not an emergency of hours | config check A2 |
| Applied migrations | Recorded as `20260921210000` and `20260921210100` only. Not read live (the project is paused) | `supabase/README.md`; config check M1 |
| Plan | The Mythseal organization is still Free. The Pro upgrade approved on 2026-12-03 (OD2a) has not been made | config check A3 |
| Agent access | The owner logged out of the Supabase CLI and Wrangler on the Mac the agents use on 2026-12-07 (OD13 step 4, config S1). Revoking the CLI token, unlinking the original checkout and rotating the database password are **not confirmed**, so they stay below as steps | owner, 2026-12-07 |

**Decisions this runbook applies.**
1. The L1 fix applies **only** `20260922210000` (v2) and `20260923000000` (v3). The later
   files (`20261210000000` health onward, including the `20261213*` files from this PR set)
   wait for their staging G-gates (design §9).
2. **Do not roll back to v0.5.2.** It reads an older local save slot (`shanhai.profile.v3`),
   so everything players did since the 2026-12-04 deploy would vanish from view until the
   site rolled forward again, and it lacks the Q1 fence `7a7d03e` (design §6.7). Never roll
   back to v0.5.1 (`f254ef87`) either: it also removes the privacy page.
3. The flag that turns v3 on is a separate, reviewed change made **after** the migrations
   are verified. Until then `wrangler.jsonc` states `"JOURNEY_V3_ENABLED": "false"`.

Steps marked **(blocks L1)** must be done before Part C. The others can follow.

## Part A · Before the resume

**A1 · Read what Supabase sent you (A5).** Supabase emails a warning about a week before an
inactivity pause and a confirmation when it happens. Find the mailbox that receives
Supabase mail for the Mythseal organization, and read both. Nobody knows when or why
production paused; seven quiet days on Free is the documented cause and fits the traffic.

**A2 · Close agent access to production (S1, M2, OD13). (blocks L1)** While production is
paused a wrong command fails; after the resume it would land on real players.
- [x] `npx supabase logout` and `npx wrangler logout` on the Mac the agents use (done
  2026-12-07).
- [ ] Revoke the Supabase CLI's access token in the dashboard (Account > Access Tokens).
  `logout` deletes only the local copy.
- [ ] Unlink the original checkout (the September one, whose `supabase/.temp/project-ref`
  names production): run `npx --no-install supabase unlink` there, or delete its
  `supabase/.temp` folder.
- [ ] Move `SUPABASE_DB_PASSWORD` out of that checkout's ignored `.env.local` into your
  password manager. Rotate it in step B6.
- [ ] Consider deleting Wrangler's older global configuration from June: Wrangler falls back
  to it if its current configuration folder is removed.
- [ ] Ask an agent session to run `npx supabase projects list` and `npx wrangler whoami`.
  Neither may reach production (design G1's first check).

**A3 · Decide where staging lives (OD3b, A4).** Staging (`mythseal-staging`) was created on
2026-12-04 inside the Mythseal organization, next to production, not in its own Free
organization as design Phase 1 says. A plan covers a whole organization, so the Pro upgrade
makes staging a paid project too: about $10 a month more, about $40 in total with Workers
Paid, inside the $50 cap (about $60 if Resend Pro is added later, which needs you again). The
other choice is to transfer staging to its own Free organization (data, URL and keys are kept;
a transfer cannot be undone). **Do not let this hold up A5**: compute is billed by the hour,
and staging can move later.

**A4 · Confirm Workers Paid (A6). (blocks L1)** v3 snapshot validation can exceed Workers
Free's 10 ms CPU for collections of about 1,000 cards or more. In the Cloudflare dashboard,
read the Workers plan and write "Workers Paid active: yes/no, date" into
[HOSTING.md](HOSTING.md#production-settings-record). Older account reviews suggest it has been
paid since July; nobody has read it for this project.

**A5 · Upgrade the Mythseal organization to Pro, with the Spend Cap on (A3, OD2a,
approved 2026-12-03). (blocks L1)** You can upgrade while production is paused. Pro stops
inactivity pauses and keeps 7 daily backups.
- Before upgrading, look in the dashboard for a "Download backups" option on the paused
  project. If one is offered, download it and store it encrypted, outside git. Supabase
  describes downloads only after the restore window closes, so do not count on it (A2).
- Then make design step M1's compute choice: Nano to Micro, or a recorded decision to stay on
  Nano.

## Part B · Resume and secure the data

**B1 · Press "Resume project" on `mythseal-dev` (A1). (blocks L1)** Upgrading does not
resume it. Wait for ACTIVE_HEALTHY. Change nothing else yet, except B2.
- Supabase restores the pause backup onto the latest minor Postgres image, about 17.12
  (production last ran 17.6.1.166). This is documented, and upgrading to Pro first does not
  avoid it. Data and Auth settings come back; the Worker's URL and key need no change.
- Staging already runs all 7 account migrations on 17.12, so the schema is partly rehearsed.
  The data restore is not.

**B2 · Raise the Auth email limit, straight away (U1). (blocks L1)** Authentication > Rate
Limits > "emails sent per hour" is **2** for the whole project, even with Resend SMTP. That
means 2 sign-in codes an hour for all players together, and the third player sees "Please
wait before requesting another code". Raise it to **at least 30**, then read the value back
and record it in [HOSTING.md](HOSTING.md#production-settings-record). Two notes:
- At 30 an hour, and with no AuthGuard in production, an abuser could use up Resend Free's
  100 emails a day in about 3.3 hours. Check your Resend plan (OD2c) alongside this.
- Raise it to 200 before iOS v0.7.0 (OD8d), within the Resend plan you have.

**B3 · Read-only inventory (design M0, M11 step 1). (blocks L1)** Work from a fresh, clean
checkout of `main` after this PR set has merged: no `supabase/.temp`, `[db.vault]` still
commented out in `supabase/config.toml`, no `SUPABASE_*` variables in the environment, and no
agent session running. Use the **session-mode pooler** address with `sslmode=require`: the
direct `db.<ref>.supabase.co` host is IPv6-only without the IPv4 add-on, and the agents' Mac
has no IPv6 (M8, D4). Put no password in the URL; `psql` asks for it.

```sh
PROD_DB="postgresql://postgres.puiuevggytoxyyearkcq@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require"
psql "$PROD_DB" -X -c "select version from supabase_migrations.schema_migrations order by version"
psql "$PROD_DB" -X -c "select count(*) as journeys, count(*) filter (where snapshot is null) as tombstones from private_backup.journeys"
psql "$PROD_DB" -X -c "select count(*) filter (where email_confirmed_at is not null) as confirmed, count(*) filter (where email_confirmed_at is null) as unconfirmed from auth.users"
psql "$PROD_DB" -X -c "select nspname from pg_namespace where nspname in ('game_ledger','private_account','staging_gate')"
```

- Expect exactly `20260921210000` and `20260921210100`. **Stop** on anything else, such as
  a ledger version (`2026120*`) recorded on the remote: a push would also fail.
- Expect none of the three schemas. Record counts only, never row contents.
- `sslmode=require` encrypts but does not authenticate the server. Supabase recommends
  `sslmode=verify-full` with its CA certificate, which you can download from the dashboard's
  database settings; use it if you have it.

**B4 · Take your own copy of the data, and read it back (A2, M11 step 2). (blocks L1)** Use a
`pg_dump` and `psql` of major version 17 or newer (a 16 client refuses a 17 server).

```sh
pg_dump "$PROD_DB" --schema-only -n private_backup -n public -f <schema-file outside git>
psql "$PROD_DB" -X -c "select count(*) from private_backup.journeys"        # before
pg_dump "$PROD_DB" --data-only -n private_backup -f <data-file outside git>
psql "$PROD_DB" -X -c "select count(*) from private_backup.journeys"        # after
```

- The data dump holds user ids and journey snapshots (no emails). Encrypt it at once, keep it
  outside git, and delete it within 7 days, once a newer verified daily backup exists
  (design §6.4).
- Restore both files into a fresh, disposable **local** database with
  `psql -v ON_ERROR_STOP=1` and check that the restored `private_backup.journeys` count equals
  both live counts. The full read-back rules (local Auth placeholders, what to record, what is
  NO-GO) are [RELEASE-NEXT.md B3 step 2](RELEASE-NEXT.md#phase-b--owner-gate-and-hosted-database).
- On that read-back database, rehearse the L1 migrations and look at the result:
  ```sh
  psql "<local read-back URL>" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20260922210000_wx01_journey_v2.sql
  psql "<local read-back URL>" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20260923000000_campaign_journey_v3.sql
  psql "<local read-back URL>" -X -v ON_ERROR_STOP=1 -f supabase/probes/account_catalogue.sql
  ```
  The probe ([supabase/probes/README.md](../supabase/probes/README.md)) must show v1, v2 and
  v3 `applied`, every later migration `absent`, and no failing `check` row. (On a database
  without hosted auto-exposure, such as this local one, `20261213000000` may read `applied`:
  that row checks default privileges, not history.)
- Later, once Pro is active, confirm that the dashboard lists a daily backup.

**B5 · Check that it works (A1, S3). (blocks L1)** Sign in on mythseal.com with your own
account, open 旅程閣 and read your cloud copy. `npm run verify:hosting` cannot prove this: its
account check is anonymous and never touches Supabase. `npm run verify:hosting -- --health`
will still fail, on purpose, until migration `20261210000000` and the `PUBLIC_IP` binding
exist. Then write the database and Auth versions (dashboard, or `select version()`) into
[HOSTING.md](HOSTING.md#production-settings-record).

**B6 · Rotate what agents could read (OD13 step 3, W4).** Not needed for L1, but do it soon.
- **Database password:** reset it in the dashboard, store the new one in the password
  manager only.
- **Resend SMTP key.** A copy of the key production Auth sends with sits in plain text in the
  original checkout's ignored `.runtime/` folder, readable by any process running as your
  user. Create a new sending-only key restricted to `auth.mythseal.com` and set it as the
  SMTP password in production Auth. Then revoke the old key in Resend **before** deleting the
  local file (the old setup script refuses to recreate a key while the old one exists). Log
  out of the Resend CLI.
- The admin keys and the legacy JWT secret are in step D1.

## Part C · Fix L1: apply v2 and v3 only, then turn v3 on

**C1 · Preconditions.** All of A2, A4, A5, B1–B5 done; Workers Paid confirmed "yes"; the
dumps read back with matching counts; this PR set merged into `main`.

**C2 · Apply exactly v2 and v3 (M2, review O3).** `supabase db push` applies every pending
file and has no stop-at-version flag, so use the wrapper's owner route. From the clean
checkout of B3, with no agent session running:

```sh
npm ci
npm run supabase -- apply-plan --applied 20260921210100 --up-to 20260923000000 --route a
```

It writes a POSIX `sh` script to a new private temporary file (folder `0700`, file `0600`),
prints the path and runs nothing. Read the script, then run it with `sh '<printed path>'` from
any shell; do not paste it into a terminal. It asks for the database URL with input hidden
(use the session pooler URL **with** the password this time, `?sslmode=require`), stops on an
empty URL, and applies nothing until its check passes and you type `yes`.
- **Route a** copies `config.toml` and only the files up to `20260923000000` into an
  owner-only folder, runs `db push --dry-run` there, and stops unless the dry run lists
  exactly `20260922210000` and `20260923000000` and no earlier file. The CLI asks once more
  before it pushes.
- **Route b** (`--route b`, if the CLI push cannot be used) checks that the migration history
  ends at `20260921210100`, applies each file with
  `psql -X -v ON_ERROR_STOP=1 --single-transaction`, then records exactly those versions with
  `npx --no-install supabase migration repair --db-url … --status applied`. If the second file
  fails, the first is applied but not recorded: record exactly that version with
  `migration repair` before anything else.
- Both routes end with `migration list`. Delete the script file afterwards.
- `20261210000000`, `20261211000000`, `20261212000000` and `20261213000000`–`20261213000500`
  stay pending on purpose. Never use `--include-all` on production.

**C3 · Verify the database.**
- `migration list` shows four applied, and the later files local-only.
- The probe (`psql "$PROD_DB" -X -v ON_ERROR_STOP=1 -f supabase/probes/account_catalogue.sql`)
  shows v1, v2 and v3 `applied`, everything later `absent`, no failing `check`, and 0 rows in
  `journeys_v2` and `journeys_v3`.
- Anonymous `GET https://mythseal.com/api/v1/account` still reports `journeyVersions: [1]`,
  and a v1 restore of your own account still works.

**C4 · Turn v3 on (the L1 fix).** A one-line reviewed change to `wrangler.jsonc`:
`"JOURNEY_V3_ENABLED": "true"`, keeping `"JOURNEY_V2_ENABLED": "false"` and every other flag
`"false"`. Merge it, then from a clean checkout of that commit:

```sh
npx wrangler login
npm run deploy -- --require-supabase   # stops if Supabase does not answer
npx wrangler logout
```

- Never set a flag before its migration is applied (M1). `ACCOUNT_CONTROLS_ENABLED`,
  `SESSION_REGISTRY_ENABLED`, `ACCOUNT_PURGE_ENABLED` and `NATIVE_ENABLED` stay off.
- If this is the first deploy of the client branch's privacy page, set its effective date to
  the deploy date first.

**C5 · Verify the fix.**
- Anonymous `GET /api/v1/account` reports `journeyVersions: [1,3]`. `accountFeatures` (new
  in this PR set) reports all four features `false`, so the game hides deletion, the device
  list, export and the shelf.
- In the game, signed in as yourself: **備份此裝置** uploads (one v3 upload), the v1 copy
  stays available as 較早的雲端備份, restoring it works, and the cloud-backup delete button is
  enabled again. The privacy page's line 你可隨時在遊戲內刪除雲端備份 is true again.
- `npm run verify:hosting` from a build of the deployed commit passes.
- Record the deploy (commit, Worker version id, time, checks) in [HOSTING.md](HOSTING.md).

**C6 · If something goes wrong.**
- *v3 errors after C4:* deploy the same commit with `"JOURNEY_V3_ENABLED": "false"` and check
  `journeyVersions: [1]` (design §6.7). Players can restore v1 but not upload, as today.
- *The migrations must come out:* only while `journeys_v2` and `journeys_v3` are empty, and
  with V3 off. Run `supabase/rollback/20260923000000_campaign_journey_v3.down.sql` then
  `supabase/rollback/20260922210000_wx01_journey_v2.down.sql` in one
  `psql --single-transaction` call, then `migration repair --db-url … --status reverted
  20260923000000 20260922210000`. The full procedure is
  [supabase/rollback/README.md](../supabase/rollback/README.md). After the first v3 write,
  fix forward only.
- *Never* roll the Worker back to v0.5.2 or v0.5.1 (decision 2 above).

## Part D · After L1 (not needed for it)

**D1 · Admin keys and the legacy JWT secret (W3).** After the resume and the logouts:
1. Confirm the Worker's `SUPABASE_PUBLISHABLE_KEY` is an `sb_publishable_…` key (dashboard
   API keys page; the value is never needed).
2. Disable the legacy `anon` and `service_role` keys, and confirm sign-in still works.
3. Create a new secret key and delete the one created on 2026-09-21.
4. Revoke the legacy HS256 JWT secret. Every live token is ES256 and lives an hour, so this
   does not sign players out (correcting design §4.4's "signs everyone out"). If step 1 found a
   legacy anon key instead, replace the Worker secret first, or account calls break.
Do the same on staging once its tools use `reveal=true` keys (W5, in this PR set).

**D2 · Settings still to decide or record (OD8).** Each row is in
[HOSTING.md](HOSTING.md#production-settings-record): secure password change on (U6, OD8b), TOTP
MFA enrolment off (U7), minimum password length 16 and, on Pro, leaked-password protection
(U9), a 30-day session inactivity timeout (U11, Pro only), the per-IP Auth limits after OD12
(U8), Enforce SSL (D4), and zh-Hant recovery and email-change templates (U10).

**D3 · The rest of the migrations.** `20261210000000` onward go to production only after
their staging gates, in order, through the same `apply-plan` route with a later `--up-to`.
When `20261212000000` goes in, push `20261213000200` in the **same** run, so v3 rows saved
before it (which carry no writer session) are never shelved as "replaced" (M10). After
`20261210000000`, bind `PUBLIC_IP` in `wrangler.jsonc`, then `verify:hosting -- --health` and
the `mythseal-watch` Worker can tell a paused backend from a healthy one (A5).

**D4 · Name and watch.** Decide OD1 (rename `mythseal-dev`, X1); deploy `mythseal-watch`
([HOSTING.md](HOSTING.md#mythseal-watch)) so a future pause emails you.
