-- TEST ONLY: 20261213000100_retire_v2_writes.sql (config check D3). Rolled back.
begin;
insert into auth.users (id, aud, role, email, created_at, updated_at)
values ('de73b050-00b6-4f47-966c-abcd00000031', 'authenticated', 'authenticated', 'retire-v2@example.invalid', now(), now());

do $$ begin
  if has_function_privilege('authenticated', 'public.mythseal_backup_v2_write(bigint,jsonb)', 'EXECUTE') then
    raise exception 'v2 write still executable by authenticated';
  end if;
  if has_function_privilege('authenticated', 'public.mythseal_backup_v2_delete(bigint)', 'EXECUTE') then
    raise exception 'v2 delete still executable by authenticated';
  end if;
  if has_function_privilege('anon', 'public.mythseal_backup_v2_write(bigint,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mythseal_backup_v2_delete(bigint)', 'EXECUTE')
     or has_function_privilege('public', 'public.mythseal_backup_v2_write(bigint,jsonb)', 'EXECUTE')
     or has_function_privilege('public', 'public.mythseal_backup_v2_delete(bigint)', 'EXECUTE') then
    raise exception 'v2 write/delete reachable by anon or PUBLIC';
  end if;
  if not has_function_privilege('authenticated', 'public.mythseal_backup_v2_read()', 'EXECUTE') then
    raise exception 'v2 read must stay available to authenticated';
  end if;
  -- The v1 and v3 paths the Worker calls stay granted.
  if not has_function_privilege('authenticated', 'public.mythseal_backup_write(bigint,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_backup_delete(bigint)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_backup_v3_write(bigint,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_backup_v3_delete(bigint)', 'EXECUTE') then
    raise exception 'v1/v3 backup RPCs lost their grants';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000031', true);
do $$
declare
  v2 jsonb := '{"format":"mythseal.offline-journey","version":2,"profile":{"version":4,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"pending":null}}';
begin
  begin
    perform public.mythseal_backup_v2_write(0, v2);
    raise exception 'Direct v2 write accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.mythseal_backup_v2_delete(0);
    raise exception 'Direct v2 delete accepted';
  exception when insufficient_privilege then null; end;
  if public.mythseal_backup_v2_read() is not null then
    raise exception 'v2 read returned a row for a new user';
  end if;
end $$;
reset role;

select 'retire_v2_writes: v2 write/delete revoked from clients; v2 read, v1 and v3 intact' as result;
rollback;
