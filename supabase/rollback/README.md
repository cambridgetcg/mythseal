# Guarded down-migrations

Reviewed undo files for the account migrations, cited by docs/RELEASE-NEXT.md A4(c) and §8
and by design steps M3, M5a and M5b (docs/PLATFORM-AUTH-DESIGN-2026-12.md §8). They live
outside `supabase/migrations/` on purpose: `supabase db push` applies every file in that
folder as a forward migration.

Status: written and tested on disposable local PostgreSQL only (tools/test-backup-sql.sh runs
every file, its refusals and a full rollback in CI). None has run on staging or production.
Rehearse on staging before relying on one in production.

## When a file may run

A down-migration is for a migration that is applied but **not yet in use**. Each file locks
the tables it would drop, refuses unless they are empty, and only then drops anything, all in
one transaction. Once players have data in those objects, fix forward with a new migration
instead (design §5.3 "Rolling these back").

| File | Refuses while | Before running |
|---|---|---|
| `20261213000500_session_end.down.sql` | — (no table) | Worker no longer calls `mythseal_session_end` |
| `20261213000400_account_purge.down.sql` | `private_account.purge_state` has its row | Worker with `ACCOUNT_PURGE_ENABLED` off; delete that row (run times and counts only) |
| `20261213000300_db_usage_disk_limit.down.sql` | `private_account.db_usage_limit` has a row | delete the owner setting |
| `20261213000200_shelf_known_writer_only.down.sql` | account controls missing | — |
| `20261213000100_retire_v2_writes.down.sql` | v2 RPCs missing | — (re-grants v2 writes; also needed before ever enabling `JOURNEY_V2_ENABLED`) |
| `20261213000000_default_privileges.down.sql` | — | only for a full rollback: it re-opens hosted auto-exposure |
| `20261212000000_account_controls.down.sql` | any shelf copy, registry row or writer-labelled v3 row; any 20261213 object that uses them | Worker with `ACCOUNT_CONTROLS_ENABLED`/`SESSION_REGISTRY_ENABLED` off and no native traffic |
| `20261211000000_account_deletion.down.sql` | any deletion receipt; the 20261213 purge | Worker deletion off (no `RPC_PROOF_KEY`); the Vault key is left alone |
| `20261210000000_health.down.sql` | the 20261213 disk-usage setting table | health route and watcher accept 503 |
| `20260923000000_campaign_journey_v3.down.sql` | any `journeys_v3` row; account controls | `JOURNEY_V3_ENABLED` off, anonymous `/api/v1/account` shows `journeyVersions: [1]` |
| `20260922210000_wx01_journey_v2.down.sql` | any `journeys_v2` row; account controls | `JOURNEY_V2_ENABLED` off |

The two v1 migrations (`20260921210000`, `20260921210100`) have no down file: they hold the
live players' backups.

## How to run (owner only)

1. Work from a checkout that is not linked to production (OD13). Take the dumps first
   (docs/RELEASE-NEXT.md B3, design §6.4).
2. Run the read-only probe (`supabase/probes/README.md`) and confirm the migrations you are
   undoing show `applied` and their counts are 0.
3. Run the files **newest first**, in one transaction, with the password typed at the prompt
   (session-mode pooler address; this Mac has no IPv6 for the direct host):

   ```sh
   psql "postgresql://postgres.<ref>@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require" \
     -X -v ON_ERROR_STOP=1 --single-transaction \
     -f supabase/rollback/<newest>.down.sql -f supabase/rollback/<next>.down.sql
   ```

   The files have no `begin`/`commit`; `--single-transaction` supplies them, and each file
   refuses to run outside a transaction. Any refusal aborts everything.
4. Mark exactly those versions reverted, so a later push re-applies them in order:

   ```sh
   npx --no-install supabase migration repair --db-url "<same address>" --status reverted <version> [<version> ...]
   ```

   Undo a contiguous run from the newest applied version down. Reverting an older version
   while a newer one stays applied leaves a gap that `db push` will only fill with
   `--include-all`, which is never used on production.
5. Run the probe again: the reverted migrations show `absent`, everything else `applied`,
   and no `check` row fails.
