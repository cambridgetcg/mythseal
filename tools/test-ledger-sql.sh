#!/usr/bin/env bash
set -euo pipefail

# Runs SQL privilege-wall tests (authoritative_ledger_v1.sql) and live multi-connection
# pg concurrency tests against a disposable local PostgreSQL mythseal_test database
# already bootstrapped and migrated by tools/test-backup-sql.sh.
task_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
python3 - "$task_root" <<'PY'
import os
from pathlib import Path
import subprocess
import sys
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
    sys.exit('Refusing ledger SQL test: set TEST_DATABASE_URL to a loopback PostgreSQL URL for database mythseal_test, without query options.')

env = {key: value for key, value in os.environ.items() if not key.startswith('PG')}
env.update(PGHOST=parsed.hostname, PGPORT=str(port), PGDATABASE='mythseal_test',
           PGUSER=unquote(parsed.username), PGPASSWORD=unquote(parsed.password or ''),
           PGPASSFILE=os.devnull, PGSERVICEFILE=os.devnull, PGSSLMODE='disable',
           PGCONNECT_TIMEOUT='5')
cmd = ['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']

sql_test = root / 'supabase/tests/authoritative_ledger_v1.sql'
res = subprocess.run(cmd, input=sql_test.read_text(), env=env, text=True, capture_output=True, timeout=30)
if res.returncode:
    print(f'{sql_test.name} failed:', file=sys.stderr)
    print(res.stderr[:12000], file=sys.stderr)
    raise SystemExit(1)
print('Authoritative ledger SQL privilege wall & constraints passed.')
PY

node "$task_root/tools/verify-ledger-postgres.mjs"
node "$task_root/tools/verify-market-postgres.mjs"
