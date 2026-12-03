-- Phase 3 proof-verified account deletion and sessionless status lookup
-- (PLATFORM-AUTH-DESIGN-2026-12.md §4.7, §5.3, §5.4a, Invariant I11).

create schema if not exists private_account;
revoke all on schema private_account from public, anon, authenticated;

create table private_account.deletion_receipts (
  receipt_id uuid primary key default pg_catalog.gen_random_uuid(),
  request_hash text not null unique check (request_hash ~ '^[a-f0-9]{64}$'),
  completed_at timestamptz not null default pg_catalog.now(),
  display_platform text not null check (display_platform in ('web', 'ios', 'android', 'desktop')),
  step_up text not null check (step_up in ('recent_sign_in', 'device_presence', 'email_code', 'passkey')),
  apple_revoked boolean
);

revoke all on table private_account.deletion_receipts from public, anon, authenticated;
alter table private_account.deletion_receipts enable row level security;

-- Verifies a Worker-signed rp1.<b64url_payload>.<hmac_hex> RPC proof against
-- the Vault key `mythseal_rpc_proof_key` with +/- 30s clock skew tolerance.
-- Kept inside private_account (revoked from public/anon/authenticated).
create or replace function private_account.verified_proof_at(p_proof text, p_now bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parts text[];
  v_payload_b64 text;
  v_mac text;
  v_secret text;
  v_expected text;
  v_mac_bytes bytea;
  v_exp_bytes bytea;
  v_diff integer := 0;
  v_i integer;
  v_b64 text;
  v_claim jsonb;
  v_iat bigint;
  v_exp bigint;
begin
  if p_proof is null or p_now is null or pg_catalog.length(p_proof) > 4200 then
    return null;
  end if;

  v_parts := pg_catalog.string_to_array(p_proof, '.');
  if pg_catalog.array_length(v_parts, 1) <> 3 or v_parts[1] <> 'rp1' then
    return null;
  end if;

  v_payload_b64 := v_parts[2];
  v_mac := v_parts[3];

  if pg_catalog.length(v_payload_b64) < 1
     or pg_catalog.length(v_payload_b64) > 4096
     or v_payload_b64 !~ '^[A-Za-z0-9_-]+$'
     or (pg_catalog.length(v_payload_b64) % 4) = 1
     or v_mac !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select decrypted_secret
    into v_secret
    from vault.decrypted_secrets
   where name = 'mythseal_rpc_proof_key'
   limit 1;

  if v_secret is null or pg_catalog.length(v_secret) = 0 then
    return null;
  end if;

  -- MAC the exact raw base64url bytes received, never re-serialized JSON.
  v_expected := pg_catalog.encode(
    extensions.hmac(
      pg_catalog.convert_to('mythseal-rpc-v1.' || v_payload_b64, 'UTF8'),
      pg_catalog.convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  v_mac_bytes := pg_catalog.convert_to(v_mac, 'UTF8');
  v_exp_bytes := pg_catalog.convert_to(v_expected, 'UTF8');
  if pg_catalog.octet_length(v_mac_bytes) <> 64 or pg_catalog.octet_length(v_exp_bytes) <> 64 then
    return null;
  end if;

  for v_i in 0..63 loop
    v_diff := v_diff | (pg_catalog.get_byte(v_mac_bytes, v_i) # pg_catalog.get_byte(v_exp_bytes, v_i));
  end loop;
  if v_diff <> 0 then
    return null;
  end if;

  begin
    v_b64 := pg_catalog.translate(v_payload_b64, '-_', '+/');
    v_b64 := pg_catalog.rpad(v_b64, ((pg_catalog.length(v_b64) + 3) / 4) * 4, '=');
    v_claim := pg_catalog.convert_from(pg_catalog.decode(v_b64, 'base64'), 'UTF8')::jsonb;
  exception when others then
    return null;
  end;

  if v_claim is null or pg_catalog.jsonb_typeof(v_claim) <> 'object' then
    return null;
  end if;

  if v_claim ->> 'v' <> '1'
     or pg_catalog.jsonb_typeof(v_claim -> 'v') <> 'number'
     or pg_catalog.jsonb_typeof(v_claim -> 'iat') <> 'number'
     or pg_catalog.jsonb_typeof(v_claim -> 'exp') <> 'number'
     or (v_claim ->> 'iat') !~ '^[0-9]{1,12}$'
     or (v_claim ->> 'exp') !~ '^[0-9]{1,12}$' then
    return null;
  end if;

  v_iat := (v_claim ->> 'iat')::bigint;
  v_exp := (v_claim ->> 'exp')::bigint;

  if v_exp <= v_iat or (v_exp - v_iat) > 300 then
    return null;
  end if;

  -- Allow +/- 30s clock skew on iat and exp per §5.4a.
  if v_iat > p_now + 30 or v_exp < p_now - 30 then
    return null;
  end if;

  if (v_claim ->> 'purpose') is distinct from 'delete'
     or (v_claim ->> 'req') is null
     or (v_claim ->> 'req') !~ '^[a-f0-9]{64}$'
     or (v_claim ->> 'uid') is null
     or (v_claim ->> 'uid') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or (v_claim ->> 'platform') not in ('web', 'ios', 'android', 'desktop')
     or (v_claim ->> 'method') not in ('recent_sign_in', 'device_presence', 'email_code', 'passkey') then
    return null;
  end if;

  return v_claim;
end;
$$;

create or replace function private_account.verified_proof(p_proof text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private_account.verified_proof_at(
    p_proof,
    pg_catalog.floor(extract(epoch from pg_catalog.now()))::bigint
  );
$$;

revoke all on function private_account.verified_proof_at(text, bigint) from public, anon, authenticated;
revoke all on function private_account.verified_proof(text) from public, anon, authenticated;

-- Atomically records a zero-PII deletion receipt and deletes auth.users (cascading
-- private_backup.journeys* and invoking any BEFORE DELETE pseudonymization triggers).
-- Useless with a raw player JWT alone because p_proof requires Vault HMAC verification (I11).
create or replace function public.mythseal_account_delete(p_proof text, p_request_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  claim jsonb;
  receipt uuid;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;

  if p_request_hash is null or p_request_hash !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'Invalid request hash';
  end if;

  claim := private_account.verified_proof(p_proof);
  if claim is null
     or (claim ->> 'uid') is distinct from actor::text
     or (claim ->> 'purpose') is distinct from 'delete'
     or (claim ->> 'req') is distinct from p_request_hash then
    raise exception using errcode = '42501', message = 'Step-up proof required';
  end if;

  insert into private_account.deletion_receipts (request_hash, display_platform, step_up)
  values (p_request_hash, claim ->> 'platform', claim ->> 'method')
  returning receipt_id into receipt;

  delete from auth.users where id = actor;
  if not found then
    raise exception using errcode = 'PT404', message = 'Account not found';
  end if;

  return pg_catalog.jsonb_build_object('deleted', true, 'receipt', receipt);
end;
$$;

create or replace function public.mythseal_deletion_status(p_request_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt uuid;
begin
  if p_request_hash is null or p_request_hash !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'Invalid request hash';
  end if;

  select receipt_id
    into v_receipt
    from private_account.deletion_receipts
   where request_hash = p_request_hash;

  if found then
    return pg_catalog.jsonb_build_object('completed', true, 'receipt', v_receipt);
  end if;

  return pg_catalog.jsonb_build_object('completed', false, 'receipt', null);
end;
$$;

revoke all on function public.mythseal_account_delete(text, text) from public, anon, authenticated;
grant execute on function public.mythseal_account_delete(text, text) to authenticated;

revoke all on function public.mythseal_deletion_status(text) from public, anon, authenticated;
grant execute on function public.mythseal_deletion_status(text) to anon, authenticated;
