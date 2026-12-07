# Supabase developer setup

The project-local CLI (2.117.0) is pinned in the root npm lockfile. `config.toml`
holds the **intended hosted production Auth values** (site and redirect origin
`https://mythseal.com`, six-digit codes valid for 600 s, a 60 s resend interval,
both code templates, per-IP limits 30/30/150, secure password change on), plus a
`[remotes.staging]` overlay for the staging project (its own origin, JWT expiry
900 s and the staging-only allowlist hook). Its header lists what a `config push`
would still change. It also keeps local project ID `mythseal`, disabled seed
loading and explicit grants for new public tables. *(Before this PR set it held
the development origin `http://127.0.0.1:4177`; a push from a production-linked
checkout would have moved production's site URL there, config check M9.)*

## Projects

| | Production | Staging |
| --- | --- | --- |
| Project | `mythseal-dev`, ref `puiuevggytoxyyearkcq` | `mythseal-staging`, ref `rhmteqszqzufendlqxtu` |
| Holds | **Real player accounts and cloud backups.** The `-dev` name is historical; renaming it is the open owner decision OD1 (config X1). It is not a disposable test database | Test accounts only, behind a sign-up allowlist |
| Organization | **Mythseal** (`qcyhijplkcjzqdbkcjje`), Free plan; the Pro upgrade approved on 2026-12-03 (OD2a) is not done | The same Mythseal organization, not its own Free organization as the design's Phase 1 says (open owner decision OD3b) |
| Region, Postgres | London `eu-west-2`, 17.6.1.166 when last read | London `eu-west-2`, 17.12.0.002 |
| State on 2026-12-07 | **Paused** since at least 2026-12-04 21:23Z: email sign-in and every cloud account feature are down; the game and local saves work. No backups, no PITR | Active; created 2026-12-04 by an agent with the owner's approval |
| Applied migrations | `20260921210000`, `20260921210100` (recorded; not readable while paused) | the 7 files `20260921210000`–`20261212000000`, plus the allowlist SQL in `staging/` |
| Linked checkout | **Never.** The owner's original checkout was still linked on 2026-12-04; unlinking it is an owner step | Never |

The owner's steps to bring production back, take a copy of the data and fix the
web backup regression (L1) are in
[docs/PRODUCTION-RESTORE-2026-12.md](../docs/PRODUCTION-RESTORE-2026-12.md).
Staging's are in [docs/STAGING-RUNBOOK.md](../docs/STAGING-RUNBOOK.md). Do not
replay provisioning or reset a hosted database as a fresh-clone setup step.

## Hosted Auth settings (production, read 2026-12-04 while paused)

Site and redirect origin `https://mythseal.com` (no wildcard), confirmed email
required, six-digit codes with 600 s expiry and a 60 s resend interval, both
sign-in templates from [templates/otp.html](templates/otp.html) with the zh-Hant
subject, Resend custom SMTP on port 465 sending as `login@auth.mythseal.com`,
JWT expiry 3600 s, ES256 signing keys. Custom SMTP was configured through the
hosted API, not by pushing `config.toml`. Google and Apple providers are not
configured.

**Email send limit (config U1).** `rate_limit_email_sent` is **2 per hour for
the whole project**, although custom SMTP is connected: two sign-in codes an hour
for all players together. Raise it to at least 30 straight after the resume, read
it back and record it in [HOSTING.md](../docs/HOSTING.md#production-settings-record)
(owner step B2 of the restore runbook). `config.toml` declares 30 as the intended
value, but the CLI never pushes it without a declared SMTP block, so it is set in
the dashboard only. The other recorded settings and their gaps (secure password
change, TOTP, password policy, session lifetime, per-IP limits, SSL) are listed
in the same HOSTING.md section.

## Credentials and links

A fresh clone has no `.env.local` and no CLI link state, and should keep it that
way:

- **Never link a checkout to any project** (`supabase link`; design OD13b).
  Agents hold no Supabase CLI login (the owner logged it out on 2026-12-07).
- **Staging** migration work goes through the wrapper with an explicit target:
  `npm run supabase -- <subcommand> --db-url "$STAGING_DB_URL"`.
  `tools/supabase-safe.mjs` refuses production in any form, `--linked`,
  `config push`, `--include-all` and any `--db-url` query key other than
  `sslmode` and `connect_timeout`. Use the session-pooler address with
  `sslmode=require` ([STAGING-RUNBOOK §2](../docs/STAGING-RUNBOOK.md#2-account-migrations--staging-sign-up-allowlist-hook)).
- **Production** migrations are owner-only, through
  `npm run supabase -- apply-plan` (restore runbook step C2;
  [RELEASE-NEXT B3](../docs/RELEASE-NEXT.md#phase-b--owner-gate-and-hosted-database)).
  It writes a script for the owner and runs nothing.
- `SUPABASE_PROJECT_REF` in a local `.env.local` only selects the project for
  `npm run connections:check -- --live`; it is not a CLI link.
- The production database password belongs in the owner's password manager
  (OD13 step 3), not in a checkout. Never commit credentials or expose them to the
  browser game. Recover existing credentials through the owner; do not create a
  replacement project or select an unrelated organization. See the
  [agent handover](../docs/HANDOVER.md).

```sh
npm ci
npm run connections:check -- --live   # reports each project's status (for example INACTIVE)
npm run supabase -- help              # the wrapper's allowed subcommands
```

The owner-operated connection helper (`npm run connect`) starts the official
CLI login with `npx --no-install supabase --agent no --output-format text login
--name mythseal-dev`; a Terminal opened from an agent can inherit markers that
otherwise make CLI 2.117.0 refuse interactive login. Under OD13b the owner logs
the CLI out again after each owner session.

## Migrations

`migrations/` holds only account and journey files; Trading Post SQL stays
quarantined in `ledger-migrations/` (PR0.2).

| File | What it adds | Production | Staging |
| --- | --- | --- | --- |
| `20260921210000_private_journey_backups` | v1 private backups | applied | applied |
| `20260921210100_backup_conflict_http_status` | `PT409` conflicts | applied | applied |
| `20260922210000_wx01_journey_v2` | v2 backups (v2 stays off) | pending: the L1 fix | applied |
| `20260923000000_campaign_journey_v3` | v3 backups | pending: the L1 fix | applied |
| `20261210000000_health` | health and disk-usage RPCs | waits for staging gates | applied |
| `20261211000000_account_deletion` | in-game deletion | waits for staging gates | applied |
| `20261212000000_account_controls` | session registry, shelf, v3 replace | waits for staging gates | applied |
| `20261213000000_default_privileges` | removes hosted auto-expose defaults in `public` (config D2) | later | to push |
| `20261213000100_retire_v2_writes` | revokes direct v2 write/delete from clients (config D3) | later | to push |
| `20261213000200_shelf_known_writer_only` | shelves a replaced copy only for a known writer (config M10) | later, in the **same** push as `20261212000000` | to push |
| `20261213000300_db_usage_disk_limit` | owner-set disk basis for `mythseal_db_usage` (config D1) | later | to push |
| `20261213000400_account_purge` | global retention purge, optional pg_cron job (config D6, review C5) | later | to push |
| `20261213000500_session_end` | ends registry rows on sign-out (review C6) | later | to push |

Rules:

- **Never edit the seven applied files** (`20260921210000`–`20261212000000`);
  `tests/migration-order.test.mjs` pins them by hash.
- **Name new files by hand**, later than the newest file and at or after
  `20261213000000`. Do not use `supabase migration new`: it stamps the current
  time, which can sort before files already applied (config M5). Never use
  `--include-all`.
- **Undo files** for every migration from v2 on are in
  [rollback/](rollback/README.md): guarded, run newest first in one
  transaction, then `migration repair --status reverted`. Tested on local
  PostgreSQL only.
- **The read-only catalogue probe** [probes/account_catalogue.sql](probes/README.md)
  shows which migrations' objects exist and checks privileges and RLS. Not yet
  run on a hosted project.
- Staging's accepted security-advisor lints are listed, with reasons, in
  `ACCEPTED_STAGING_ADVISOR_LINTS` in `tools/staging-smoke.mjs` (config D8). A new
  definer RPC or deny-all table needs an entry there.

## Tests

For migration tests, use the guarded `tools/test-backup-sql.sh` harness with a
fresh disposable **loopback** PostgreSQL database named `mythseal_test`, not a
hosted project. It also runs the rollback files, the probe and a `config.toml`
check. Never apply `tests/bootstrap.sql` to a real Supabase database. Local
`npx --no-install supabase start` needs a Docker-compatible runtime, which this
scaffold does not install.

Connection evidence is in [CONNECTIONS.md](../docs/CONNECTIONS.md); hosting and
settings records are in [HOSTING.md](../docs/HOSTING.md); the intended
server-owned schema and restricted database role are in
[BACKEND-STACK.md](../docs/BACKEND-STACK.md).
