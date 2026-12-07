-- Down-migration for 20261213000500_session_end.sql (review C6).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261213000500_session_end.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Restores the 20261212000000 device list (no ended-session filter) and drops the
-- sign-out RPC. Deploy a Worker that no longer calls mythseal_session_end first, or
-- accept that its best-effort call fails quietly. No table is dropped.

create or replace function public.mythseal_session_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_session uuid := private_backup.current_jwt_session();
  v_items jsonb;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;

  perform private_account.purge_stale_sessions(actor);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', s.session_id,
        'platform', s.display_platform,
        'device', s.device_code,
        'createdAt', s.created_at,
        'lastSeenAt', s.last_seen_at,
        'current', (v_session is not null and s.session_id = v_session)
      )
      order by s.last_seen_at desc, s.created_at desc
    ),
    '[]'::jsonb
  )
    into v_items
    from private_account.sessions s
   where s.user_id = actor
     and s.revoke_requested_at is null;

  return pg_catalog.jsonb_build_object('sessions', v_items);
end;
$$;
revoke all on function public.mythseal_session_list() from public, anon, authenticated;
grant execute on function public.mythseal_session_list() to authenticated;

drop function if exists public.mythseal_session_end(text);

notify pgrst, 'reload schema';
