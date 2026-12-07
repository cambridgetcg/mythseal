-- TEST ONLY: 20261213000500_session_end.sql (review C6). Rolled back.
begin;
insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('de73b050-00b6-4f47-966c-abcd00000061', 'authenticated', 'authenticated', 'end-a@example.invalid', now(), now()),
  ('de73b050-00b6-4f47-966c-abcd00000062', 'authenticated', 'authenticated', 'end-b@example.invalid', now(), now());
insert into auth.sessions (id, user_id)
values
  ('61616161-6161-4161-8161-616161616161', 'de73b050-00b6-4f47-966c-abcd00000061'),
  ('61616161-6161-4161-8161-616161616162', 'de73b050-00b6-4f47-966c-abcd00000061'),
  ('61616161-6161-4161-8161-616161616163', 'de73b050-00b6-4f47-966c-abcd00000061'),
  ('62626262-6262-4262-8262-626262626262', 'de73b050-00b6-4f47-966c-abcd00000062');

do $$ begin
  if has_function_privilege('anon', 'public.mythseal_session_end(text)', 'EXECUTE')
     or has_function_privilege('public', 'public.mythseal_session_end(text)', 'EXECUTE') then
    raise exception 'session_end exposed beyond authenticated';
  end if;
  if not has_function_privilege('authenticated', 'public.mythseal_session_end(text)', 'EXECUTE') then
    raise exception 'session_end not granted to authenticated';
  end if;
  if has_function_privilege('anon', 'public.mythseal_session_list()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_session_list()', 'EXECUTE') then
    raise exception 'session_list grants changed';
  end if;
end $$;

set local role authenticated;

-- Register three devices for A and one for B.
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000062', true);
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000062","session_id":"62626262-6262-4262-8262-626262626262"}', true);
select public.mythseal_session_touch('android', 'pixel');
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000061', true);
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616161"}', true);
select public.mythseal_session_touch('web', 'safari-mac');
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616162"}', true);
select public.mythseal_session_touch('ios', 'iphone');
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616163"}', true);
select public.mythseal_session_touch('android', 'tablet');

do $$
declare
  res jsonb;
begin
  -- Invalid scope and missing identity are refused.
  begin
    perform public.mythseal_session_end('everyone');
    raise exception 'Unknown scope accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.mythseal_session_end(null);
    raise exception 'Null scope accepted';
  exception when invalid_parameter_value then null; end;

  if jsonb_array_length(public.mythseal_session_list() -> 'sessions') <> 3 then
    raise exception 'Expected three registered devices';
  end if;

  -- 1. 'others' from the tablet leaves only the tablet listed.
  res := public.mythseal_session_end('others');
  if (res ->> 'ended')::integer <> 2 then raise exception 'others ended %', res; end if;
  res := public.mythseal_session_list();
  if jsonb_array_length(res -> 'sessions') <> 1
     or res #>> '{sessions,0,device}' <> 'tablet'
     or res #>> '{sessions,0,current}' <> 'true' then
    raise exception 'others left the wrong rows: %', res;
  end if;

  -- 2. 'this' removes only the calling session's row.
  res := public.mythseal_session_end('this');
  if (res ->> 'ended')::integer <> 1 then raise exception 'this ended %', res; end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from private_account.sessions where user_id = 'de73b050-00b6-4f47-966c-abcd00000061') <> 0 then
    raise exception 'A still has registry rows after others + this';
  end if;
  if (select count(*) from private_account.sessions where user_id = 'de73b050-00b6-4f47-966c-abcd00000062') <> 1 then
    raise exception 'Another account''s row was touched';
  end if;
  -- session_end never deletes Supabase sessions; signOut does.
  if (select count(*) from auth.sessions where user_id = 'de73b050-00b6-4f47-966c-abcd00000061') <> 3 then
    raise exception 'session_end touched auth.sessions';
  end if;
end $$;

-- 3. 'all' removes every row of the caller and only the caller.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616161"}', true);
select public.mythseal_session_touch('web', 'safari-mac');
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616162"}', true);
select public.mythseal_session_touch('ios', 'iphone');
do $$
declare
  res jsonb;
begin
  res := public.mythseal_session_end('all');
  if (res ->> 'ended')::integer <> 2 then raise exception 'all ended %', res; end if;
  if jsonb_array_length(public.mythseal_session_list() -> 'sessions') <> 0 then
    raise exception 'all left rows behind';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private_account.sessions where user_id = 'de73b050-00b6-4f47-966c-abcd00000062') <> 1 then
    raise exception 'all touched another account';
  end if;
end $$;

-- 4. The list drops rows whose Supabase session has ended by any route (here: GoTrue
--    signOut scope "others" deleting auth.sessions directly), keeping the caller's own.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616161"}', true);
select public.mythseal_session_touch('web', 'safari-mac');
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616162"}', true);
select public.mythseal_session_touch('ios', 'iphone');
reset role;
delete from auth.sessions where id = '61616161-6161-4161-8161-616161616161';
set local role authenticated;
do $$
declare
  res jsonb := public.mythseal_session_list();
begin
  if jsonb_array_length(res -> 'sessions') <> 1 or res #>> '{sessions,0,device}' <> 'iphone' then
    raise exception 'Ended session still listed: %', res;
  end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from private_account.sessions where session_id = '61616161-6161-4161-8161-616161616161') then
    raise exception 'Ended session row was not removed';
  end if;
end $$;

-- 5. If the caller's own session is not visible in auth.sessions (unreadable, or not yet
--    proven), the list is left exactly as stored.
insert into private_account.sessions (session_id, user_id, display_platform, device_code)
values ('61616161-6161-4161-8161-616161616169', 'de73b050-00b6-4f47-966c-abcd00000061', 'desktop', 'steam-deck');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616199"}', true);
do $$
declare
  res jsonb := public.mythseal_session_list();
begin
  if jsonb_array_length(res -> 'sessions') <> 2 then
    raise exception 'List filtered without a visible current session: %', res;
  end if;
end $$;
reset role;

-- 6. A §4.6 fallback revoke marker (set when the definer could not delete the auth session)
--    survives every sign-out scope: the row stays hidden from the list, and the marked
--    session is still told revoked=true when it next rotates (review C6 follow-up).
delete from private_account.sessions where user_id = 'de73b050-00b6-4f47-966c-abcd00000061';
insert into auth.sessions (id, user_id)
values ('61616161-6161-4161-8161-616161616161', 'de73b050-00b6-4f47-966c-abcd00000061')
on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616161"}', true);
select public.mythseal_session_touch('web', 'safari-mac');
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616162"}', true);
select public.mythseal_session_touch('ios', 'iphone');
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616163"}', true);
select public.mythseal_session_touch('android', 'tablet');
reset role;
update private_account.sessions
   set revoke_requested_at = now()
 where session_id = '61616161-6161-4161-8161-616161616162';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616161"}', true);
do $$
declare
  res jsonb;
begin
  res := public.mythseal_session_end('others');
  if (res ->> 'ended')::integer <> 1 then raise exception 'others with a marker ended %', res; end if;
  res := public.mythseal_session_list();
  if jsonb_array_length(res -> 'sessions') <> 1 or res #>> '{sessions,0,device}' <> 'safari-mac' then
    raise exception 'Marked row listed, or the wrong rows left: %', res;
  end if;
  res := public.mythseal_session_end('all');
  if (res ->> 'ended')::integer <> 1 then raise exception 'all with a marker ended %', res; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000061","session_id":"61616161-6161-4161-8161-616161616162"}', true);
do $$
declare
  res jsonb;
begin
  res := public.mythseal_session_end('this');
  if (res ->> 'ended')::integer <> 0 then raise exception 'this removed a marked row: %', res; end if;
  res := public.mythseal_session_touch('ios', 'iphone');
  if res ->> 'revoked' <> 'true' then
    raise exception 'Revoke marker lost across sign-outs: %', res;
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private_account.sessions
       where user_id = 'de73b050-00b6-4f47-966c-abcd00000061') <> 1
     or not exists (select 1 from private_account.sessions
                     where session_id = '61616161-6161-4161-8161-616161616162'
                       and revoke_requested_at is not null) then
    raise exception 'Expected only the marked row to remain';
  end if;
end $$;

select 'session_end: this/others/all remove only the caller''s unmarked registry rows; revoke markers survive; the list drops ended sessions when auth.sessions is visible' as result;
rollback;
