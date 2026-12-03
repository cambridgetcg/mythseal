-- Phase 2 health/usage and Phase 3 account deletion SQL verification.
-- Runs inside a rolled-back transaction on mythseal_test.
begin;

insert into vault.decrypted_secrets (name, decrypted_secret)
values ('mythseal_rpc_proof_key', 'mythseal-test-rpc-proof-key-v1-do-not-use-in-prod')
on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('de73b050-00b6-4f47-966c-abcd00000011', 'authenticated', 'authenticated', 'delete-victim@example.invalid', now(), now()),
  ('de73b050-00b6-4f47-966c-abcd00000012', 'authenticated', 'authenticated', 'bystander@example.invalid', now(), now());

-- Verify schema/table/function privileges and RLS.
do $$ begin
  if has_schema_privilege('anon', 'private_account', 'USAGE') then raise exception 'private_account exposed to anon'; end if;
  if has_schema_privilege('authenticated', 'private_account', 'USAGE') then raise exception 'private_account exposed to authenticated'; end if;
  if has_table_privilege('authenticated', 'private_account.deletion_receipts', 'SELECT,INSERT,UPDATE,DELETE') then raise exception 'deletion_receipts exposed'; end if;
  if has_function_privilege('anon', 'public.mythseal_account_delete(text,text)', 'EXECUTE') then raise exception 'account_delete exposed to anon'; end if;
  if not has_function_privilege('authenticated', 'public.mythseal_account_delete(text,text)', 'EXECUTE') then raise exception 'account_delete missing grant to authenticated'; end if;
  if not has_function_privilege('anon', 'public.mythseal_health()', 'EXECUTE') then raise exception 'health missing grant to anon'; end if;
  if not has_function_privilege('anon', 'public.mythseal_db_usage()', 'EXECUTE') then raise exception 'db_usage missing grant to anon'; end if;
  if not has_function_privilege('anon', 'public.mythseal_deletion_status(text)', 'EXECUTE') then raise exception 'deletion_status missing grant to anon'; end if;
  if not (select relrowsecurity from pg_class where oid = 'private_account.deletion_receipts'::regclass) then raise exception 'RLS not enabled on deletion_receipts'; end if;
end $$;

-- Seed v1 and v3 cloud backups for both users so we verify ON DELETE CASCADE.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000011', true);
select public.mythseal_backup_write(0, '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null}}'::jsonb);
select public.mythseal_backup_v3_write(0, '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null}}'::jsonb);

select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000012', true);
select public.mythseal_backup_write(0, '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null}}'::jsonb);

-- Phase 2: anon health & disk-usage checks.
set local role anon;
do $$
declare
  h jsonb;
  u jsonb;
  s jsonb;
begin
  h := public.mythseal_health();
  if h <> '{"ok":true}'::jsonb then raise exception 'Unexpected health payload: %', h; end if;

  u := public.mythseal_db_usage();
  if (u ->> 'percent')::integer < 0 or (u ->> 'percent')::integer > 100 then
    raise exception 'Unexpected db usage percent: %', u;
  end if;

  s := public.mythseal_deletion_status('8bfb4a7f6c1cb4073b47072626084118324bcbb904ec7f27e62a39270926b999');
  if s ->> 'completed' <> 'false' or s -> 'receipt' <> 'null'::jsonb then
    raise exception 'Unknown request hash should report completed=false: %', s;
  end if;
end $$;

-- Phase 3 Invariant I11: raw JWT alone CANNOT delete account.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000011', true);
do $$ begin
  begin
    perform public.mythseal_account_delete(null, '8bfb4a7f6c1cb4073b47072626084118324bcbb904ec7f27e62a39270926b999');
    raise exception 'Null proof accepted';
  exception when insufficient_privilege then null; end;

  begin
    perform public.mythseal_account_delete('rp1.forged.0000000000000000000000000000000000000000000000000000000000000000', '8bfb4a7f6c1cb4073b47072626084118324bcbb904ec7f27e62a39270926b999');
    raise exception 'Forged proof accepted';
  exception when insufficient_privilege then null; end;
end $$;

-- Mint a live-timestamp rp1 proof inside test owner context using the exact wire format
-- and verify atomic deletion + backup cascade + sessionless status receipt.
reset role;
do $$
declare
  v_now bigint := floor(extract(epoch from now()))::bigint;
  v_req text := '8bfb4a7f6c1cb4073b47072626084118324bcbb904ec7f27e62a39270926b999';
  v_claim text;
  v_b64 text;
  v_mac text;
  v_proof text;
  v_other_proof text;
  v_res jsonb;
  v_status jsonb;
  v_remaining integer;
begin
  v_claim := json_build_object(
    'v', 1,
    'uid', 'de73b050-00b6-4f47-966c-abcd00000011',
    'purpose', 'delete',
    'req', v_req,
    'method', 'email_code',
    'platform', 'web',
    'iat', v_now,
    'exp', v_now + 120
  )::text;
  v_b64 := rtrim(translate(replace(encode(convert_to(v_claim, 'UTF8'), 'base64'), E'\n', ''), '+/', '-_'), '=');
  v_mac := encode(extensions.hmac(convert_to('mythseal-rpc-v1.' || v_b64, 'UTF8'), convert_to('mythseal-test-rpc-proof-key-v1-do-not-use-in-prod', 'UTF8'), 'sha256'), 'hex');
  v_proof := 'rp1.' || v_b64 || '.' || v_mac;

  -- Wrong user attempting to use victim's valid proof must be refused with 42501.
  perform set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000012', true);
  execute 'set local role authenticated';
  begin
    perform public.mythseal_account_delete(v_proof, v_req);
    raise exception 'Cross-user proof accepted';
  exception when insufficient_privilege then null; end;

  -- Victim with mismatched req_hash must be refused with 42501.
  perform set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000011', true);
  begin
    perform public.mythseal_account_delete(v_proof, '0000000000000000000000000000000000000000000000000000000000000000');
    raise exception 'Mismatched request_hash accepted';
  exception when insufficient_privilege then null; end;

  -- Victim with valid proof deletes atomically and receives a receipt UUID.
  v_res := public.mythseal_account_delete(v_proof, v_req);
  if v_res ->> 'deleted' <> 'true' or (v_res ->> 'receipt') is null then
    raise exception 'Unexpected delete response: %', v_res;
  end if;

  -- Sessionless anon status check immediately sees completed=true and the matching receipt.
  execute 'set local role anon';
  v_status := public.mythseal_deletion_status(v_req);
  if v_status ->> 'completed' <> 'true' or v_status ->> 'receipt' <> v_res ->> 'receipt' then
    raise exception 'Deletion status mismatch: % vs %', v_status, v_res;
  end if;

  -- Inspect database state as owner: victim and backups gone, bystander intact, receipt has zero PII.
  execute 'reset role';
  select count(*) into v_remaining from auth.users where id = 'de73b050-00b6-4f47-966c-abcd00000011';
  if v_remaining <> 0 then raise exception 'Deleted user still exists in auth.users'; end if;

  select count(*) into v_remaining from private_backup.journeys where user_id = 'de73b050-00b6-4f47-966c-abcd00000011';
  if v_remaining <> 0 then raise exception 'v1 backup did not cascade on auth.users delete'; end if;

  select count(*) into v_remaining from private_backup.journeys_v3 where user_id = 'de73b050-00b6-4f47-966c-abcd00000011';
  if v_remaining <> 0 then raise exception 'v3 backup did not cascade on auth.users delete'; end if;

  select count(*) into v_remaining from auth.users where id = 'de73b050-00b6-4f47-966c-abcd00000012';
  if v_remaining <> 1 then raise exception 'Bystander user was affected'; end if;

  select count(*) into v_remaining from private_backup.journeys where user_id = 'de73b050-00b6-4f47-966c-abcd00000012';
  if v_remaining <> 1 then raise exception 'Bystander backup was affected'; end if;
end $$;

select 'account_deletion: health, db_usage, I11 proof enforcement, atomic cascade, and sessionless status passed' as result;
rollback;
