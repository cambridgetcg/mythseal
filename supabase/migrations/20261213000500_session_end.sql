-- End session-registry rows on sign-out (account code review 2026-12-04, C6).
--
-- Registry rows left only through mythseal_session_revoke, the 90-day idle purge or
-- account deletion, so after "sign out this device", "sign out other devices" or "sign out
-- everywhere" the device list (已登入裝置) still showed the ended sessions for up to 90
-- days, and a player could not tell whether a lost phone was still signed in.
--
-- 1. public.mythseal_session_end(p_scope) removes the caller's own registry rows for a
--    sign-out: 'this' = the calling session's row, 'others' = every other row, 'all' =
--    every row. It never touches auth.sessions (signOut does that). Granted to
--    authenticated only. Reply: {"ended": <rows removed>}. The Worker calls it best
--    effort with the player's token:
--      'others'       AFTER a successful signOut({scope:'others'}) (supabase-js keeps the
--                     current session for that scope), so a failed signOut leaves the
--                     still-signed-in sessions listed;
--      'this', 'all'  BEFORE signOut, since afterwards the token can no longer call it.
--    Rows carrying a §4.6 fallback revoke marker (revoke_requested_at) are kept: the list
--    already hides them, and the marker must survive until that session rotates and is
--    signed out, or its Supabase session is gone (item 2) or idle for 90 days.
-- 2. public.mythseal_session_list() also drops the caller's rows whose Supabase session
--    no longer exists, so sessions ended by any route (signOut scopes, expiry, admin
--    action) leave the list even if (1) was never called. It trusts auth.sessions only
--    when the caller's own current session is visible there; if the definer cannot read
--    auth.sessions (a hosted privilege not yet proven on staging, design §4.6), the list
--    behaves exactly as before.

create or replace function public.mythseal_session_end(p_scope text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_session uuid := private_backup.current_jwt_session();
  v_ended integer;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_scope is null or p_scope not in ('this', 'others', 'all') then
    raise exception using errcode = '22023', message = 'Invalid sign-out scope';
  end if;

  -- A row with a revoke marker is never removed here (see item 1 above).
  if p_scope = 'this' then
    delete from private_account.sessions
     where user_id = actor
       and session_id = v_session
       and revoke_requested_at is null;
  elsif p_scope = 'others' then
    -- Without a session claim there is no current row, so every row is "other".
    delete from private_account.sessions
     where user_id = actor
       and session_id is distinct from v_session
       and revoke_requested_at is null;
  else
    delete from private_account.sessions
     where user_id = actor
       and revoke_requested_at is null;
  end if;
  get diagnostics v_ended = row_count;

  return pg_catalog.jsonb_build_object('ended', v_ended);
end;
$$;

revoke all on function public.mythseal_session_end(text) from public, anon, authenticated;
grant execute on function public.mythseal_session_end(text) to authenticated;

create or replace function public.mythseal_session_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_session uuid := private_backup.current_jwt_session();
  v_auth_visible boolean := false;
  v_items jsonb;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;

  perform private_account.purge_stale_sessions(actor);

  -- Drop rows of ended Supabase sessions, but only when auth.sessions is demonstrably
  -- readable: the caller's own live session must be visible in it.
  if v_session is not null then
    begin
      select exists (
        select 1 from auth.sessions a where a.id = v_session and a.user_id = actor
      ) into v_auth_visible;
    exception
      when insufficient_privilege or undefined_table or undefined_column then
        v_auth_visible := false;
    end;
  end if;
  if v_auth_visible then
    delete from private_account.sessions s
     where s.user_id = actor
       and not exists (
         select 1 from auth.sessions a where a.id = s.session_id and a.user_id = actor
       );
  end if;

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

notify pgrst, 'reload schema';
