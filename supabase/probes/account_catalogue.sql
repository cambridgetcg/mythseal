-- Read-only catalogue probe for the account migrations (Supabase configuration check
-- 2026-12-04, finding M6; docs/RELEASE-NEXT.md A4(b) and §8 step 4; design §8 M3-M5b).
--
-- Lists, for every migration in supabase/migrations, which of its objects exist, then
-- checks privileges and RLS on everything that exists, then counts rows. It reads the
-- catalogue and runs SELECT count(*) only: no inserts, no DDL, no role switching, no
-- secret values and no player content. Safe against production while players are active.
--
-- Run (password typed at the prompt; never on the command line):
--   psql "<session-pooler connection string without password>" -X -v ON_ERROR_STOP=1 \
--     -f supabase/probes/account_catalogue.sql
-- Do not add --single-transaction: the file opens and rolls back its own read-only
-- transaction.
--
-- Reading the result:
--   section 'migration'  one row per migration: applied / absent / PARTIAL (n of m)
--                        ok: true = applied, false = PARTIAL, null = absent
--   section 'object'     each expected object: present / absent
--   section 'check'      privilege and RLS rules on what exists; ok must be true
--   section 'count'      row counts only (tombstones and writer-labelled v3 rows separately)
--   section 'info'       owner settings: disk-usage basis, last purge, pg_cron, Vault key name
-- Expected after a full push: every migration 'applied', no 'check' row with ok = false.
-- Staging-only objects (staging_gate) are deliberately not listed.

begin transaction read only;

with expected(migration, kind, name, arg) as (
  values
    -- 20260921210000 private journey backups (v1)
    ('20260921210000', 'schema',   'private_backup', null),
    ('20260921210000', 'function', 'private_backup.valid_snapshot(jsonb)', null),
    ('20260921210000', 'table',    'private_backup.journeys', null),
    ('20260921210000', 'policy',   'private_backup.journeys', 'journey_owner'),
    ('20260921210000', 'function', 'private_backup.mutate_journey(bigint,jsonb)', null),
    ('20260921210000', 'function', 'public.mythseal_backup_read()', null),
    ('20260921210000', 'function', 'public.mythseal_backup_write(bigint,jsonb)', null),
    ('20260921210000', 'function', 'public.mythseal_backup_delete(bigint)', null),
    -- 20260921210100 stale revision is a permanent conflict
    ('20260921210100', 'body',     'private_backup.mutate_journey(bigint,jsonb)', 'PT409'),
    -- 20260922210000 v2
    ('20260922210000', 'function', 'private_backup.valid_snapshot_v2(jsonb)', null),
    ('20260922210000', 'table',    'private_backup.journeys_v2', null),
    ('20260922210000', 'policy',   'private_backup.journeys_v2', 'journey_v2_owner'),
    ('20260922210000', 'function', 'private_backup.mutate_journey_v2(bigint,jsonb)', null),
    ('20260922210000', 'function', 'public.mythseal_backup_v2_read()', null),
    ('20260922210000', 'function', 'public.mythseal_backup_v2_write(bigint,jsonb)', null),
    ('20260922210000', 'function', 'public.mythseal_backup_v2_delete(bigint)', null),
    -- 20260923000000 v3
    ('20260923000000', 'function', 'private_backup.valid_snapshot_v3(jsonb)', null),
    ('20260923000000', 'table',    'private_backup.journeys_v3', null),
    ('20260923000000', 'policy',   'private_backup.journeys_v3', 'journey_v3_owner'),
    ('20260923000000', 'function', 'private_backup.mutate_journey_v3(bigint,jsonb)', null),
    ('20260923000000', 'function', 'public.mythseal_backup_v3_read()', null),
    ('20260923000000', 'function', 'public.mythseal_backup_v3_write(bigint,jsonb)', null),
    ('20260923000000', 'function', 'public.mythseal_backup_v3_delete(bigint)', null),
    -- 20261210000000 health
    ('20261210000000', 'function', 'public.mythseal_health()', null),
    ('20261210000000', 'function', 'public.mythseal_db_usage()', null),
    -- 20261211000000 account deletion
    ('20261211000000', 'schema',   'private_account', null),
    ('20261211000000', 'table',    'private_account.deletion_receipts', null),
    ('20261211000000', 'function', 'private_account.verified_proof_at(text,bigint)', null),
    ('20261211000000', 'function', 'private_account.verified_proof(text)', null),
    ('20261211000000', 'function', 'public.mythseal_account_delete(text,text)', null),
    ('20261211000000', 'function', 'public.mythseal_deletion_status(text)', null),
    -- 20261212000000 account controls
    ('20261212000000', 'table',    'private_account.sessions', null),
    ('20261212000000', 'column',   'private_backup.journeys_v3', 'writer_platform'),
    ('20261212000000', 'column',   'private_backup.journeys_v3', 'writer_code'),
    ('20261212000000', 'column',   'private_backup.journeys_v3', 'writer_session'),
    ('20261212000000', 'table',    'private_backup.journey_shelf', null),
    ('20261212000000', 'function', 'private_backup.current_jwt_session()', null),
    ('20261212000000', 'function', 'private_backup.purge_expired_shelf(uuid)', null),
    ('20261212000000', 'function', 'private_account.purge_stale_sessions(uuid)', null),
    ('20261212000000', 'function', 'public.mythseal_backup_v3_replace(bigint,jsonb,text,text)', null),
    ('20261212000000', 'function', 'public.mythseal_backup_formats()', null),
    ('20261212000000', 'function', 'public.mythseal_session_touch(text,text)', null),
    ('20261212000000', 'function', 'public.mythseal_session_list()', null),
    ('20261212000000', 'function', 'public.mythseal_session_revoke(uuid)', null),
    ('20261212000000', 'function', 'public.mythseal_shelf_put(smallint,jsonb,uuid,text)', null),
    ('20261212000000', 'function', 'public.mythseal_shelf_list()', null),
    ('20261212000000', 'function', 'public.mythseal_shelf_get(bigint)', null),
    ('20261212000000', 'function', 'public.mythseal_shelf_delete(bigint)', null),
    -- 20261213000000 default privileges (true as well on a project created without auto-expose)
    ('20261213000000', 'no_public_defaults', 'postgres', null),
    -- 20261213000100 v2 writes retired
    ('20261213000100', 'revoked',  'public.mythseal_backup_v2_write(bigint,jsonb)', 'authenticated'),
    ('20261213000100', 'revoked',  'public.mythseal_backup_v2_delete(bigint)', 'authenticated'),
    -- 20261213000200 shelving only for known writers
    ('20261213000200', 'body',     'private_backup.mutate_journey_v3(bigint,jsonb)', 'old_session is not null'),
    -- 20261213000300 disk-usage basis
    ('20261213000300', 'table',    'private_account.db_usage_limit', null),
    ('20261213000300', 'body',     'public.mythseal_db_usage()', 'db_usage_limit'),
    -- 20261213000400 global purge
    ('20261213000400', 'table',    'private_account.purge_state', null),
    ('20261213000400', 'index',    'private_backup.journey_shelf_expires_idx', null),
    ('20261213000400', 'index',    'private_account.sessions_last_seen_idx', null),
    ('20261213000400', 'index',    'private_account.deletion_receipts_completed_idx', null),
    ('20261213000400', 'function', 'private_account.purge_expired_rows(text)', null),
    ('20261213000400', 'function', 'public.mythseal_purge_expired()', null),
    ('20261213000400', 'function', 'private_account.schedule_account_purge()', null),
    -- 20261213000500 sign-out ends registry rows
    ('20261213000500', 'function', 'public.mythseal_session_end(text)', null),
    ('20261213000500', 'body',     'public.mythseal_session_list()', 'auth.sessions')
),
present as (
  select e.migration, e.kind, e.name, e.arg,
         case e.kind
           when 'schema' then pg_catalog.to_regnamespace(e.name) is not null
           when 'table' then pg_catalog.to_regclass(e.name) is not null
           when 'index' then pg_catalog.to_regclass(e.name) is not null
           when 'function' then pg_catalog.to_regprocedure(e.name) is not null
           when 'policy' then exists (
             select 1 from pg_catalog.pg_policy p
              where p.polrelid = pg_catalog.to_regclass(e.name) and p.polname = e.arg)
           when 'column' then exists (
             select 1 from pg_catalog.pg_attribute a
              where a.attrelid = pg_catalog.to_regclass(e.name) and a.attname = e.arg and not a.attisdropped)
           when 'body' then exists (
             select 1 from pg_catalog.pg_proc p
              where p.oid = pg_catalog.to_regprocedure(e.name) and p.prosrc like '%' || e.arg || '%')
           when 'revoked' then coalesce(
             not pg_catalog.has_function_privilege(e.arg, pg_catalog.to_regprocedure(e.name), 'EXECUTE'), false)
           when 'no_public_defaults' then exists (select 1 from pg_catalog.pg_roles r where r.rolname = e.name)
             and not exists (
               select 1
                 from pg_catalog.pg_default_acl d
                 cross join lateral pg_catalog.aclexplode(d.defaclacl) x
                where d.defaclrole = (select r.oid from pg_catalog.pg_roles r where r.rolname = e.name)
                  and d.defaclnamespace = 'public'::regnamespace
                  and x.grantee in (select r.oid from pg_catalog.pg_roles r where r.rolname in ('anon', 'authenticated')))
         end as ok
    from expected e
),
migrations as (
  select migration,
         count(*) filter (where ok) as found,
         count(*) as total
    from present
   group by migration
),
public_functions as (
  select p.oid, p.oid::regprocedure::text as sig, p.proname, p.proconfig
    from pg_catalog.pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname like 'mythseal\_%'
),
private_functions as (
  select p.oid, p.oid::regprocedure::text as sig
    from pg_catalog.pg_proc p
   where p.pronamespace in (
     select n.oid from pg_catalog.pg_namespace n where n.nspname in ('private_backup', 'private_account'))
),
private_tables as (
  select c.oid, c.oid::regclass::text as rel, c.relrowsecurity
    from pg_catalog.pg_class c
   where c.relkind in ('r', 'p')
     and c.relnamespace in (
       select n.oid from pg_catalog.pg_namespace n where n.nspname in ('private_backup', 'private_account'))
),
checks as (
  select 'schema ' || n.nspname || ' not usable by anon or authenticated' as item,
         not (pg_catalog.has_schema_privilege('anon', n.oid, 'USAGE')
              or pg_catalog.has_schema_privilege('authenticated', n.oid, 'USAGE')) as ok
    from pg_catalog.pg_namespace n
   where n.nspname in ('private_backup', 'private_account')
  union all
  select 'RLS enabled on ' || t.rel, t.relrowsecurity from private_tables t
  union all
  select 'no table rights for anon or authenticated on ' || t.rel,
         not (pg_catalog.has_table_privilege('anon', t.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
              or pg_catalog.has_table_privilege('authenticated', t.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
    from private_tables t
  union all
  select 'search_path pinned on ' || f.sig,
         f.proconfig is not null and 'search_path=""' = any (f.proconfig)
    from public_functions f
  union all
  select 'no PUBLIC execute on ' || f.sig,
         not pg_catalog.has_function_privilege('public', f.oid, 'EXECUTE')
    from public_functions f
  union all
  select 'anon execute only where intended on ' || f.sig,
         f.proname in ('mythseal_health', 'mythseal_db_usage', 'mythseal_deletion_status', 'mythseal_purge_expired')
         or not pg_catalog.has_function_privilege('anon', f.oid, 'EXECUTE')
    from public_functions f
  union all
  select 'authenticated may execute ' || f.sig,
         pg_catalog.has_function_privilege('authenticated', f.oid, 'EXECUTE')
    from public_functions f
   where f.proname not in ('mythseal_backup_v2_write', 'mythseal_backup_v2_delete')
  union all
  select 'no client execute on private ' || f.sig,
         not (pg_catalog.has_function_privilege('public', f.oid, 'EXECUTE')
              or pg_catalog.has_function_privilege('anon', f.oid, 'EXECUTE')
              or pg_catalog.has_function_privilege('authenticated', f.oid, 'EXECUTE'))
    from private_functions f
),
counted(item, rel, predicate) as (
  values
    ('private_backup.journeys rows', 'private_backup.journeys', 'true'),
    ('private_backup.journeys tombstones', 'private_backup.journeys', 'snapshot is null'),
    ('private_backup.journeys_v2 rows', 'private_backup.journeys_v2', 'true'),
    ('private_backup.journeys_v2 tombstones', 'private_backup.journeys_v2', 'snapshot is null'),
    ('private_backup.journeys_v3 rows', 'private_backup.journeys_v3', 'true'),
    ('private_backup.journeys_v3 tombstones', 'private_backup.journeys_v3', 'snapshot is null'),
    ('private_backup.journeys_v3 rows with a writer session or label', 'private_backup.journeys_v3',
     'writer_session is not null or writer_platform is not null or writer_code is not null'),
    ('private_backup.journey_shelf rows', 'private_backup.journey_shelf', 'true'),
    ('private_backup.journey_shelf expired rows', 'private_backup.journey_shelf', 'expires_at <= now()'),
    ('private_account.sessions rows', 'private_account.sessions', 'true'),
    ('private_account.deletion_receipts rows', 'private_account.deletion_receipts', 'true'),
    ('private_account.db_usage_limit rows', 'private_account.db_usage_limit', 'true'),
    ('private_account.purge_state rows', 'private_account.purge_state', 'true')
),
counts as (
  select c.item,
         case
           when pg_catalog.to_regclass(c.rel) is null then 'n/a (absent)'
           when c.predicate like 'writer_%' and not exists (
             select 1 from pg_catalog.pg_attribute a
              where a.attrelid = pg_catalog.to_regclass(c.rel) and a.attname = 'writer_session' and not a.attisdropped)
             then 'n/a (no writer columns)'
           else (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(
                   pg_catalog.format('select count(*) as n from %s where %s', pg_catalog.to_regclass(c.rel), c.predicate),
                   false, true, '')))[1]::text
         end as actual
    from counted c
),
info(item, actual) as (
  select 'mythseal_db_usage basis (bytes)',
         case
           when pg_catalog.to_regclass('private_account.db_usage_limit') is null then '8589934592 (fixed, 20261210)'
           else coalesce(
             (pg_catalog.xpath('/row/b/text()', pg_catalog.query_to_xml(
                'select max(disk_bytes) as b from private_account.db_usage_limit', false, true, '')))[1]::text || ' (owner setting)',
             '8589934592 (default)')
         end
  union all
  select 'last global purge',
         case
           when pg_catalog.to_regclass('private_account.purge_state') is null then 'n/a (absent)'
           else coalesce(
             (pg_catalog.xpath('/row/r/text()', pg_catalog.query_to_xml(
                'select max(last_run_at::text || '' by '' || last_source || '' '' || last_counts::text) as r from private_account.purge_state',
                false, true, '')))[1]::text,
             'never')
         end
  union all
  select 'pg_cron extension',
         case when exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron')
              then 'enabled' else 'not enabled' end
  union all
  select 'pg_cron job mythseal-account-purge',
         case
           when pg_catalog.to_regclass('cron.job') is null then 'n/a (pg_cron not enabled)'
           when not (pg_catalog.has_schema_privilege('cron', 'USAGE')
                     and pg_catalog.has_table_privilege('cron.job', 'SELECT')) then 'n/a (cron.job not readable)'
           else (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(
                   'select count(*) as n from cron.job where jobname = ''mythseal-account-purge''', false, true, '')))[1]::text
                || ' scheduled'
         end
  union all
  select 'Vault secret named mythseal_rpc_proof_key (name only)',
         case
           when pg_catalog.to_regclass('vault.secrets') is null then 'n/a (no vault.secrets)'
           when not (pg_catalog.has_schema_privilege('vault', 'USAGE')
                     and pg_catalog.has_table_privilege('vault.secrets', 'SELECT')) then 'n/a (vault.secrets not readable)'
           else (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(
                   'select count(*) as n from vault.secrets where name = ''mythseal_rpc_proof_key''', false, true, '')))[1]::text
                || ' present'
         end
)
select section, migration, item, actual, ok
  from (
    select 1 as sort_key, 'migration' as section, m.migration, 'status' as item,
           case when m.found = m.total then 'applied'
                when m.found = 0 then 'absent'
                else 'PARTIAL (' || m.found || ' of ' || m.total || ')' end as actual,
           case when m.found = m.total then true
                when m.found = 0 then null
                else false end as ok
      from migrations m
    union all
    select 2, 'object', p.migration,
           p.kind || ' ' || p.name || coalesce(' ' || p.arg, ''),
           case when p.ok then 'present' else 'absent' end,
           p.ok
      from present p
    union all
    select 3, 'check', '', c.item, case when c.ok then 'ok' else 'FAIL' end, c.ok
      from checks c
    union all
    select 4, 'count', '', c.item, c.actual, null
      from counts c
    union all
    select 5, 'info', '', i.item, i.actual, null
      from info i
  ) report
 order by sort_key, migration, item;

rollback;
