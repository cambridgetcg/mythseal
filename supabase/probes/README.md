# Read-only probes

`account_catalogue.sql` is the read-only catalogue probe cited by docs/RELEASE-NEXT.md A4(b)
and §8 step 4 and by design §8 (M0, M3–M5b). It shows which account migrations' objects exist,
checks privileges and RLS on everything that exists, and counts rows. It reads the catalogue
and runs `count(*)` only: no writes, no DDL, no role switching, no secret values, no player
content. It opens and rolls back its own read-only transaction.

Status: tested on disposable local PostgreSQL after every migration, after a partial and after
a full rollback (tools/test-backup-sql.sh). Not yet run on a hosted project.

```sh
psql "postgresql://postgres.<ref>@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require" \
  -X -v ON_ERROR_STOP=1 -f supabase/probes/account_catalogue.sql
```

Type the password at the prompt. Record counts and statuses only.

## Reading the result

| `section` | Meaning |
|---|---|
| `migration` | one row per file in `supabase/migrations`: `applied`, `absent` or `PARTIAL (n of m)`; a partial migration needs investigation before anything else |
| `object` | each expected schema, table, column, policy, index, function or function-body marker |
| `check` | privilege and RLS rules on whatever exists; every row must say `ok` |
| `count` | row counts, tombstones, expired shelf copies and v3 rows carrying writer labels (the rollback guard for 20261212) |
| `info` | the disk-usage basis in use, the last global purge, pg_cron, the Vault key name (presence only) |

Expected shapes:

- **Production before the next owner step:** `20260921210000` and `20260921210100` applied,
  everything else absent. `20261213000000` may read `applied` on a project created without
  hosted auto-exposure; that row checks default privileges, not history.
- **After applying v2 and v3 only:** those two applied as well.
- **After a full push:** every migration applied, no failing `check`.

Staging-only objects (`staging_gate`) are not listed. Compare with
`npx --no-install supabase migration list --db-url "<same address>"`: the probe shows what
exists, the list shows what the history table records; they should agree.
