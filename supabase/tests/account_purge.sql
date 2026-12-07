-- TEST ONLY: 20261213000400_account_purge.sql (review C5, config check D6). Rolled back.
begin;
insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('de73b050-00b6-4f47-966c-abcd00000051', 'authenticated', 'authenticated', 'purge-a@example.invalid', now(), now()),
  ('de73b050-00b6-4f47-966c-abcd00000052', 'authenticated', 'authenticated', 'purge-b@example.invalid', now(), now());

-- Privileges: only the throttled wrapper is reachable by clients.
do $$ begin
  if has_function_privilege('anon', 'private_account.purge_expired_rows(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'private_account.purge_expired_rows(text)', 'EXECUTE')
     or has_function_privilege('public', 'private_account.purge_expired_rows(text)', 'EXECUTE') then
    raise exception 'Unthrottled purge exposed to clients';
  end if;
  if has_function_privilege('authenticated', 'private_account.schedule_account_purge()', 'EXECUTE') then
    raise exception 'Schedule helper exposed to clients';
  end if;
  if has_table_privilege('anon', 'private_account.purge_state', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated', 'private_account.purge_state', 'SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'purge_state exposed to clients';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private_account.purge_state'::regclass) then
    raise exception 'RLS missing on purge_state';
  end if;
  -- Signed-in callers only (the Worker uses a player's token); never anon or PUBLIC.
  if has_function_privilege('anon', 'public.mythseal_purge_expired()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_purge_expired()', 'EXECUTE')
     or has_function_privilege('public', 'public.mythseal_purge_expired()', 'EXECUTE') then
    raise exception 'mythseal_purge_expired grants are wrong';
  end if;
  if to_regclass('private_backup.journey_shelf_expires_idx') is null
     or to_regclass('private_account.sessions_last_seen_idx') is null
     or to_regclass('private_account.deletion_receipts_completed_idx') is null then
    raise exception 'Global purge indexes missing';
  end if;
end $$;

-- Fixtures: for each kind, rows that must go and rows that must stay.
insert into private_backup.journey_shelf (user_id, format, snapshot, bytes, reason, shelved_at, expires_at)
values
  ('de73b050-00b6-4f47-966c-abcd00000051', 1, '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null,"marker":"a-expired"}}', 100, 'replaced', now() - interval '31 days', now() - interval '1 day'),
  ('de73b050-00b6-4f47-966c-abcd00000051', 1, '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null,"marker":"a-live"}}', 100, 'replaced', now(), now() + interval '30 days'),
  ('de73b050-00b6-4f47-966c-abcd00000052', 1, '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null,"marker":"b-expired"}}', 100, 'chooser', now() - interval '40 days', now() - interval '10 days');
insert into private_account.sessions (session_id, user_id, display_platform, device_code, created_at, last_seen_at)
values
  ('51515151-5151-4151-8151-515151515151', 'de73b050-00b6-4f47-966c-abcd00000051', 'ios', 'iphone', now() - interval '120 days', now() - interval '91 days'),
  ('51515151-5151-4151-8151-515151515152', 'de73b050-00b6-4f47-966c-abcd00000051', 'web', 'safari-mac', now() - interval '2 days', now()),
  ('52525252-5252-4252-8252-525252525252', 'de73b050-00b6-4f47-966c-abcd00000052', 'android', 'pixel', now() - interval '200 days', now() - interval '100 days');
insert into private_account.deletion_receipts (request_hash, completed_at, display_platform, step_up)
values
  (repeat('a', 64), now() - interval '2 years 1 day', 'web', 'email_code'),
  (repeat('b', 64), now() - interval '1 day', 'ios', 'device_presence');

-- 1. The owner purge removes exactly the expired rows and reports counts only.
do $$
declare
  res jsonb;
begin
  res := private_account.purge_expired_rows('owner');
  if (res ->> 'shelf')::integer <> 2 or (res ->> 'sessions')::integer <> 2 or (res ->> 'receipts')::integer <> 1 then
    raise exception 'Unexpected purge counts: %', res;
  end if;
  if (select count(*) from private_backup.journey_shelf) <> 1
     or (select snapshot #>> '{profile,marker}' from private_backup.journey_shelf) <> 'a-live' then
    raise exception 'Shelf purge removed the wrong rows';
  end if;
  if (select count(*) from private_account.sessions) <> 1
     or (select device_code from private_account.sessions) <> 'safari-mac' then
    raise exception 'Session purge removed the wrong rows';
  end if;
  if (select count(*) from private_account.deletion_receipts) <> 1
     or (select request_hash from private_account.deletion_receipts) <> repeat('b', 64) then
    raise exception 'Receipt purge removed the wrong rows';
  end if;
  if (select last_source from private_account.purge_state) <> 'owner'
     or (select last_counts from private_account.purge_state) <> '{"shelf": 2, "sessions": 2, "receipts": 1}'::jsonb then
    raise exception 'purge_state not recorded: %', (select row_to_json(s) from private_account.purge_state s);
  end if;
  begin
    perform private_account.purge_expired_rows('someone');
    raise exception 'Unknown purge source accepted';
  exception when invalid_parameter_value then null; end;
end $$;

-- 2. The client wrapper is throttled to once an hour and reveals nothing but ran/not ran.
insert into private_backup.journey_shelf (user_id, format, snapshot, bytes, reason, shelved_at, expires_at)
values ('de73b050-00b6-4f47-966c-abcd00000052', 1, '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null,"marker":"b-expired-2"}}', 100, 'chooser', now() - interval '40 days', now() - interval '1 hour');

-- anon (the publishable key alone) cannot call it at all.
set local role anon;
do $$ begin
  begin
    perform public.mythseal_purge_expired();
    raise exception 'anon reached mythseal_purge_expired';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000052', true);
do $$ begin
  if public.mythseal_purge_expired() <> '{"ran": false}'::jsonb then
    raise exception 'Purge ran again within the hour';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private_backup.journey_shelf) <> 2 then
    raise exception 'Throttled call deleted rows';
  end if;
end $$;

update private_account.purge_state set last_run_at = now() - interval '61 minutes';
set local role authenticated;
do $$ begin
  if public.mythseal_purge_expired() <> '{"ran": true}'::jsonb then
    raise exception 'Purge did not run after the hour';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private_backup.journey_shelf) <> 1 then
    raise exception 'Wrapper purge did not delete the expired copy';
  end if;
  if (select last_source from private_account.purge_state) <> 'worker' then
    raise exception 'Wrapper run not recorded as worker';
  end if;
end $$;

-- Another signed-in player gets the same throttle.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000051', true);
do $$ begin
  if public.mythseal_purge_expired() <> '{"ran": false}'::jsonb then
    raise exception 'Second caller bypassed the throttle';
  end if;
end $$;
reset role;

-- 3. Scheduling is a no-op without pg_cron and calls cron.schedule when it exists.
do $$
declare
  res jsonb;
begin
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    res := private_account.schedule_account_purge();
    if res ->> 'scheduled' <> 'false' then raise exception 'Scheduled without pg_cron: %', res; end if;
  end if;
end $$;

create temporary table cron_calls (job_name text, schedule text, command text) on commit drop;
do $$ begin
  if to_regnamespace('cron') is null then
    execute 'create schema cron';
    execute $f$create function cron.schedule(job_name text, schedule text, command text) returns bigint
      language sql as 'insert into pg_temp.cron_calls values (job_name, schedule, command) returning 1::bigint'$f$;
  end if;
end $$;
do $$
declare
  res jsonb;
begin
  if not exists (select 1 from pg_namespace n join pg_proc p on p.pronamespace = n.oid
                  where n.nspname = 'cron' and p.proname = 'schedule' and p.prosrc like '%cron_calls%') then
    raise notice 'Real pg_cron present; skipping stubbed schedule check';
    return;
  end if;
  res := private_account.schedule_account_purge();
  if res ->> 'scheduled' <> 'true' or res ->> 'job' <> 'mythseal-account-purge' then
    raise exception 'Schedule helper did not schedule: %', res;
  end if;
  if (select count(*) from cron_calls) <> 1
     or (select job_name from cron_calls) <> 'mythseal-account-purge'
     or (select schedule from cron_calls) <> '17 3 * * *'
     or (select command from cron_calls) <> 'select private_account.purge_expired_rows(''cron'')' then
    raise exception 'Unexpected cron.schedule call: %', (select json_agg(c) from cron_calls c);
  end if;
end $$;

select 'account_purge: global shelf/session/receipt purge, throttled signed-in wrapper (no anon), optional pg_cron schedule' as result;
rollback;
