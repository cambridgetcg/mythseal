#!/usr/bin/env bash
set -euo pipefail

# TEST_DATABASE_URL must point to a disposable local PostgreSQL database. The
# Python driver keeps even fixture passwords out of process arguments/output.
task_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
python3 - "$task_root" <<'PY'
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
from urllib.parse import unquote, urlsplit

root = Path(sys.argv[1])
try:
    parsed = urlsplit(os.environ.get('TEST_DATABASE_URL', ''))
    valid = (parsed.scheme in ('postgres', 'postgresql')
             and parsed.hostname in ('localhost', '127.0.0.1', '::1')
             and unquote(parsed.path) == '/mythseal_test'
             and parsed.username and not parsed.query and not parsed.fragment)
    port = parsed.port or 5432
except ValueError:
    valid = False
if not valid:
    sys.exit('Refusing SQL fixture setup: set TEST_DATABASE_URL to a loopback PostgreSQL URL for database mythseal_test, without query options.')

# Ignore inherited libpq routing/service options. No remote database or user
# credential fallback may bypass the URL guard.
env = {key: value for key, value in os.environ.items() if not key.startswith('PG')}
env.update(PGHOST=parsed.hostname, PGPORT=str(port), PGDATABASE='mythseal_test',
           PGUSER=unquote(parsed.username), PGPASSWORD=unquote(parsed.password or ''),
           PGPASSFILE=os.devnull, PGSERVICEFILE=os.devnull, PGSSLMODE='disable',
           PGCONNECT_TIMEOUT='5')
command = ['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']

def sql(statement):
    return subprocess.run(command, input=statement, env=env, text=True,
                          capture_output=True, timeout=30)

def require_success(result, stage):
    if result.returncode:
        # SQL is checked-in fixture text only. Never echo the connection URL or
        # underlying environment when reporting a failed stage.
        print(f'{stage} failed:', file=sys.stderr)
        print(result.stderr[:12000], file=sys.stderr)
        raise SystemExit(1)

for path in [root / 'supabase/tests/bootstrap.sql',
             *sorted((root / 'supabase/migrations').glob('*.sql')),
             root / 'supabase/tests/private_journey_backups.sql',
             root / 'supabase/tests/wx01_journey_v2.sql',
             root / 'supabase/tests/campaign_journey_v3.sql',
             root / 'supabase/tests/account_deletion.sql',
             root / 'supabase/tests/account_controls.sql',
             root / 'supabase/tests/default_privileges.sql',
             root / 'supabase/tests/retire_v2_writes.sql',
             root / 'supabase/tests/shelf_known_writer_only.sql',
             root / 'supabase/tests/db_usage_disk_limit.sql',
             root / 'supabase/tests/account_purge.sql',
             root / 'supabase/tests/session_end.sql']:
    require_success(sql(path.read_text()), path.name)

# Verify shared cross-language RPC proof vectors (tests/contracts/auth-proof-vectors.json)
# directly inside PostgreSQL's private_account.verified_proof_at() with Vault HMAC.
vectors = json.loads((root / 'tests/contracts/auth-proof-vectors.json').read_text())
rpc_key = vectors['keys']['rpcProofKey'].replace("'", "''")
vector_blocks = [
    "begin;",
    f"insert into vault.decrypted_secrets (name, decrypted_secret) values ('mythseal_rpc_proof_key', '{rpc_key}') on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;",
]
for idx, case in enumerate(vectors['rpcProofCases']):
    proof_sql = case['proof'].replace("'", "''")
    now_val = int(case['now'])
    if case['expectValid']:
        plat = case['expectedPlatform'].replace("'", "''")
        meth = case['expectedMethod'].replace("'", "''")
        vector_blocks.append(f"""do $$
declare c jsonb;
begin
  c := private_account.verified_proof_at('{proof_sql}', {now_val});
  if c is null or c->>'platform' <> '{plat}' or c->>'method' <> '{meth}' then
    raise exception 'RPC vector {idx} failed: expected valid {plat}/{meth}, got %', c;
  end if;
end $$;""")
    else:
        vector_blocks.append(f"""do $$
declare c jsonb;
begin
  c := private_account.verified_proof_at('{proof_sql}', {now_val});
  if c is not null then
    raise exception 'RPC vector {idx} failed: expected NULL, got %', c;
  end if;
end $$;""")
vector_blocks.append("rollback;")
require_success(sql("\n".join(vector_blocks)), 'auth-proof-vectors.json SQL contract check')

# Two genuinely independent database connections race their first insert and
# then an update. Exactly one succeeds; the other must observe a CAS conflict.
actor = 'de73b050-00b6-4f47-966c-abcd00000003'
saved = '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null}}'
require_success(sql(f"insert into auth.users(id) values ('{actor}');"), 'concurrency fixture')
try:
    v2 = '{"format":"mythseal.offline-journey","version":2,"profile":{"version":4,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"pending":null}}'
    v3 = '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null}}'
    for rpc, snapshot in [('mythseal_backup_write', saved), ('mythseal_backup_v2_write', v2), ('mythseal_backup_v3_write', v3)]:
        # 20261213000100 revokes v2 writes from clients; grant for this race only.
        if rpc == 'mythseal_backup_v2_write':
            require_success(sql('grant execute on function public.mythseal_backup_v2_write(bigint, jsonb) to authenticated;'), 'v2 race grant')
        for revision in (0, 1):
            start = threading.Barrier(2)
            def race():
                start.wait(timeout=5)
                return sql(f"""begin;
                  set local role authenticated;
                  select set_config('request.jwt.claim.sub', '{actor}', true);
                  select public.{rpc}({revision}, '{snapshot}'::jsonb);
                  select pg_sleep(0.2);
                  commit;""")
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                pending = [pool.submit(race), pool.submit(race)]
                outcomes = [future.result(timeout=40) for future in pending]
            if (sum(result.returncode == 0 for result in outcomes) != 1
                    or sum('PT409' in result.stderr for result in outcomes) != 1):
                sys.exit(f'{rpc} concurrent revision {revision} did not produce one success and one CAS conflict.')
finally:
    require_success(sql('revoke all on function public.mythseal_backup_v2_write(bigint, jsonb) from authenticated;'), 'v2 race revoke')
    require_success(sql(f"delete from auth.users where id = '{actor}';"), 'concurrency fixture cleanup')
print('Backup SQL v1/v2/v3 passed: private grants, account and namespace isolation, size bounds, CAS, tombstones, and parallel first-write/update races.')
PY
