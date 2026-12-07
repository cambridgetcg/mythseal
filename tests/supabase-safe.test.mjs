/** tools/supabase-safe.mjs: deny-by-default wrapper (review O1, O3; config M3, M8, M9, W1). No network. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readProductionConfig, readStagingConfig, selectProjectApiKeys } from '../tools/supabase-guard.mjs';
import {
  buildApplyPlan,
  buildVaultRpcProofKeySql,
  listMigrations,
  runSafeSupabase,
  SUPABASE_SAFE_HELP,
  validateSupabaseCliCommand,
} from '../tools/supabase-safe.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const { ref: PROD } = readProductionConfig(ROOT);
const STAGING = readStagingConfig(ROOT)?.ref;
const OTHER = 'abcdefghij0123456789';
const opts = (extra = {}) => ({ rootDir: ROOT, env: {}, linkedRef: null, envFiles: [], ...extra });
const check = (args, extra) => validateSupabaseCliCommand(args, opts(extra));
const stagingPooler = `postgresql://postgres.${STAGING}:pw@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require`;
const stagingDirect = `postgresql://postgres:pw@db.${STAGING}.supabase.co:5432/postgres`;
const prodPooler = `postgresql://postgres.${PROD}:pw@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require`;
const loopback = 'postgresql://postgres:pw@127.0.0.1:54322/postgres';

test('staging config is readable and distinct from production', () => {
  assert.match(STAGING, /^[a-z0-9]{20}$/);
  assert.notEqual(STAGING, PROD);
});

test('O1/M3: global flags before the subcommand can no longer shift the parse', () => {
  for (const args of [
    ['--workdir', '.', 'db', 'push'],
    ['-o', 'env', 'db', 'push'],
    ['--output', 'json', 'db', 'push'],
    ['--profile', 'supabase', 'db', 'push', '--linked'],
    ['--workdir', '.', 'db', 'reset', '--linked'],
    ['--workdir', '.', 'migration', 'repair', '20260921210000', '--status', 'applied'],
    ['--debug', 'db', 'push'],
    ['--workdir=.', 'db', 'push'],
  ]) {
    assert.throws(() => check(args, { linkedRef: PROD }), /Refusing/, JSON.stringify(args));
    assert.throws(() => check(args), /Refusing/, JSON.stringify(args));
  }
});

test('O1/M3/M9: deny by default; writes to linked or unlisted targets are refused', () => {
  const cases = [
    [['migration', 'up', '--linked'], /--linked/],
    [['migration', 'down', '--linked', '--last', '1'], /migration down/],
    [['db', 'query', '--linked'], /db query/],
    [['db', 'query', 'select 1', '--db-url', stagingPooler], /db query/],
    [['config', 'push'], /config push rewrites hosted/],
    [['config', 'push', '--project-ref', STAGING], /config push/],
    [['link', '--project-ref', STAGING], /never link/],
    [['login'], /never hold a Supabase login/],
    [['projects', 'list'], /not on the wrapper's allowlist/],
    [['secrets', 'set', 'X=1'], /not on the wrapper's allowlist/],
    [['migration', 'new', 'hotfix'], /stamps the current time/],
    [['db', 'push', '--linked'], /--linked/],
    [['db', 'push'], /needs an explicit target/],
    [['migration', 'list'], /needs an explicit target/],
    [['db', 'push', '--include-all', '--db-url', stagingPooler], /--include-all/],
    [['db', 'push', '--db-url', stagingPooler, '--workdir', '/tmp/x'], /--workdir/],
    [['db', 'push', '--db-url', stagingPooler, '--profile', 'x'], /--profile/],
    [['db', 'push', '--db-url', stagingPooler, '--project-ref', STAGING], /--project-ref/],
    [['db', 'push', '--db-url', stagingPooler, '-p', 'secret'], /-p/],
    [['db', 'push', '--db-url', stagingPooler, '--db-url', loopback], /more than once/],
    [['db', 'push', '--db-url', stagingPooler, '--local'], /either --db-url or --local/],
    [['db', 'push', '--db-url', stagingPooler, '--frobnicate'], /not an allowed flag/],
    [['db', 'push', 'extra', '--db-url', stagingPooler], /unexpected argument/],
    [['db', 'reset', '--db-url', stagingPooler], /only against --local or a loopback/],
    [['migration', 'up', '--db-url', stagingDirect], /only against --local or a loopback/],
    [['migration', 'repair', '--status', 'applied', '--db-url', stagingPooler], /one or more 14-digit versions/],
    [['migration', 'repair', '20260921210000', '--status', 'bogus', '--db-url', stagingPooler], /--status applied/],
    [['db'], /needs a subcommand/],
    [[], /no subcommand/],
  ];
  for (const [args, pattern] of cases) {
    assert.throws(() => check(args), pattern, JSON.stringify(args));
  }
});

test('M8: the production ref is refused in every URL form, including the pooler username postgres.<ref>', () => {
  for (const url of [
    prodPooler,
    `postgresql://postgres.${PROD}:pw@aws-0-eu-west-2.pooler.supabase.com:6543/postgres`,
    `postgresql://POSTGRES.${PROD.toUpperCase()}:pw@AWS-0-EU-WEST-2.POOLER.SUPABASE.COM:5432/postgres`,
    `postgresql://postgres%2E${PROD}:pw@aws-0-eu-west-2.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres:pw@db.${PROD}.supabase.co:5432/postgres`,
    `host=aws-0-eu-west-2.pooler.supabase.com user=postgres.${PROD} dbname=postgres`,
  ]) {
    assert.throws(() => check(['migration', 'list', '--db-url', url]), /production/, url);
    assert.throws(() => check(['db', 'push', `--db-url=${url}`]), /production/, url);
  }
  assert.throws(() => check(['db', 'push', '--db-url', stagingPooler], { env: { SUPABASE_DB_URL: prodPooler } }), /SUPABASE_DB_URL targets the production/);
  assert.throws(() => check(['unlink'], { env: { SUPABASE_DB_URL: prodPooler } }), /production/);
});

test('M3: SUPABASE_PROJECT_ID / SUPABASE_WORKDIR / SUPABASE_PROFILE in env or CLI env files, and a production link, are refused', () => {
  for (const name of ['SUPABASE_PROJECT_ID', 'SUPABASE_WORKDIR', 'SUPABASE_PROFILE', 'SUPABASE_ENV']) {
    assert.throws(() => check(['db', 'push', '--db-url', stagingPooler], { env: { [name]: 'x' } }), new RegExp(name));
  }
  assert.throws(
    () => check(['db', 'push', '--db-url', stagingPooler], { envFiles: [{ file: 'supabase/.env', keys: new Set(['SUPABASE_PROJECT_ID']) }] }),
    /supabase\/\.env sets SUPABASE_PROJECT_ID/,
  );
  // A staging --db-url is still refused while this checkout is linked to production; unlink is allowed.
  assert.throws(() => check(['db', 'push', '--db-url', stagingPooler], { linkedRef: PROD }), /linked to production/);
  assert.equal(check(['unlink'], { linkedRef: PROD }).subcommand, 'unlink');
  // SUPABASE_DB_URL is not a CLI variable: it never counts as a target.
  assert.throws(() => check(['db', 'push'], { env: { SUPABASE_DB_URL: stagingPooler } }), /needs an explicit target/);
});

test('M3: real CLI env files in a checkout are scanned by name only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mythseal-safe-env-'));
  try {
    mkdirSync(join(dir, 'supabase/migrations'), { recursive: true });
    for (const name of ['wrangler.jsonc', 'wrangler.staging.jsonc']) copyFileSync(join(ROOT, name), join(dir, name));
    writeFileSync(join(dir, '.env.local'), 'SUPABASE_PROJECT_REF=x\nSUPABASE_DB_PASSWORD=never-printed\n');
    assert.equal(validateSupabaseCliCommand(['db', 'push', '--db-url', stagingPooler], { rootDir: dir, env: {} }).targetKind, 'staging-db-url');
    writeFileSync(join(dir, 'supabase/.env'), 'export SUPABASE_PROJECT_ID=never-printed\n');
    assert.throws(
      () => validateSupabaseCliCommand(['db', 'push', '--db-url', stagingPooler], { rootDir: dir, env: {} }),
      error => /SUPABASE_PROJECT_ID/.test(error.message) && !/never-printed/.test(error.message),
    );
    mkdirSync(join(dir, 'supabase/.temp'));
    writeFileSync(join(dir, 'supabase/.temp/project-ref'), `${PROD}\n`);
    rmSync(join(dir, 'supabase/.env'));
    assert.throws(() => validateSupabaseCliCommand(['migration', 'list', '--local'], { rootDir: dir, env: {} }), /linked to production/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('staging --db-url must be the wrangler.staging.jsonc project; loopback and --local are allowed', () => {
  assert.deepEqual(check(['db', 'push', '--dry-run', '--db-url', stagingPooler]), {
    allowed: true, subcommand: 'db:push', targetKind: 'staging-db-url', targetRef: STAGING,
  });
  assert.equal(check(['db', 'push', `--db-url=${stagingDirect}`]).targetRef, STAGING);
  assert.equal(check(['migration', 'list', '--db-url', stagingPooler, '-o', 'json']).targetKind, 'staging-db-url');
  assert.equal(check(['migration', 'repair', '20260922210000', '20260923000000', '--status', 'applied', '--db-url', stagingPooler]).subcommand, 'migration:repair');
  assert.equal(check(['db', 'reset', '--local']).targetKind, 'local');
  assert.equal(check(['db', 'push', '--db-url', loopback]).targetKind, 'loopback-db-url');
  assert.equal(check(['migration', 'up', '--db-url', 'postgresql://postgres:pw@[::1]:54322/postgres']).targetKind, 'loopback-db-url');
  assert.equal(check(['status']).targetKind, 'none');
  assert.equal(check(['help']).subcommand, 'help');
  assert.deepEqual(check(['db', 'push', '--help']), { allowed: true, subcommand: 'db:push', targetKind: 'none', help: true });
  assert.throws(() => check(['config', 'push', '--help']), /config push/);
  assert.throws(() => check(['db', 'push', '--help', '--linked']), /--linked/);

  // Another project, a pooler URL without the ref username, or an unknown host is not staging.
  assert.throws(() => check(['db', 'push', '--db-url', `postgresql://postgres:pw@db.${OTHER}.supabase.co:5432/postgres`]), /not the staging project/);
  assert.throws(() => check(['db', 'push', '--db-url', 'postgresql://postgres:pw@aws-0-eu-west-2.pooler.supabase.com:5432/postgres']), /postgres\.<staging-ref>/);
  assert.throws(() => check(['db', 'push', '--db-url', `postgresql://postgres.${STAGING}:pw@203.0.113.9:5432/postgres`]), /neither loopback/);
  assert.throws(() => check(['db', 'push', '--db-url', `postgresql://postgres.${OTHER}:pw@db.${STAGING}.supabase.co:5432/postgres`]), /two different projects/);
  assert.throws(() => check(['db', 'push', '--db-url', `https://${STAGING}.supabase.co`]), /postgres/);
});

test('M3/M8: --db-url query parameters, host lists and other parse differences cannot retarget the CLI', () => {
  // pgx (inside the Supabase CLI) lets query parameters override the URL authority, so a loopback or
  // staging URL with ?host= or ?user= used to pass the wrapper and connect elsewhere.
  const pct = value => [...value].map(c => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join('');
  const retarget = [
    `host=db.${OTHER}.supabase.co`, 'hostaddr=203.0.113.9', 'port=6543', `user=postgres.${OTHER}`, 'dbname=other',
    'service=prod', 'servicefile=/tmp/x', 'passfile=/tmp/x', 'target_session_attrs=any', 'options=-csearch_path%3Dx',
    `HOST=db.${OTHER}.supabase.co`, `h%6Fst=db.${OTHER}.supabase.co`, 'host', `sslmode=require&host=db.${OTHER}.supabase.co`,
  ];
  for (const query of retarget) {
    for (const [args, url] of [
      [['db', 'reset'], `${loopback}?${query}`],
      [['migration', 'up'], `${loopback}?${query}`],
      [['migration', 'list'], `${loopback}?${query}`],
      [['db', 'push'], `${stagingDirect}?${query}`],
      [['db', 'push'], `${stagingPooler}&${query}`],
      [['migration', 'repair', '20260922210000', '--status', 'applied'], `${stagingPooler}&${query}`],
      [['vault-rpc-proof-key'], `${stagingDirect}?${query}`],
    ]) {
      assert.throws(() => check([...args, '--db-url', url]), /query parameter|more than once/, `${args.join(' ')} ${url}`);
    }
  }
  // The production ref hidden by percent-encoding (once or twice) is still the production project.
  for (const url of [
    `${stagingDirect}?host=${pct(`db.${PROD}.supabase.co`)}`,
    `${stagingPooler}&user=postgres.${pct(PROD)}`,
    `postgresql://postgres.${pct(PROD)}:pw@aws-0-eu-west-2.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres.${pct(PROD).replace(/%/g, '%25')}:pw@aws-0-eu-west-2.pooler.supabase.com:5432/postgres`,
  ]) {
    assert.throws(() => check(['db', 'push', '--db-url', url]), /production/, url);
    assert.throws(() => check(['db', 'reset', `--db-url=${url}`]), /production/, url);
  }
  for (const [url, pattern] of [
    [`${stagingPooler}&sslmode=disable`, /sslmode more than once/],
    [`${loopback}?sslmode=require;host=db.${OTHER}.supabase.co`, /sslmode has an invalid value/],
    [`${loopback}?sslmode=require%26host%3Ddb.${OTHER}.supabase.co`, /sslmode has an invalid value/],
    [`${loopback}?connect_timeout=5s`, /connect_timeout has an invalid value/],
    [`postgresql://postgres:pw@127.0.0.1,db.${OTHER}.supabase.co:5432/postgres`, /one plain host/],
    [`postgresql://postgres:pw@127.0.0.1:5432,db.${OTHER}.supabase.co:5432/postgres`, /not a valid postgresql/],
    [`postgresql://postgres:pw@db.%61${STAGING.slice(1)}.supabase.co:5432/postgres`, /one plain host/],
    [` ${loopback}`, /must start with postgresql:\/\//],
    [loopback.replace('postgresql', 'POSTGRESQL'), /must start with postgresql:\/\//],
    ['host=127.0.0.1 user=postgres dbname=postgres', /must start with postgresql:\/\//],
    [`${loopback}#host=db.${OTHER}.supabase.co`, /fragment/],
    [loopback.replace('127.0.0.1', '127.0.0.1\t'), /whitespace/],
    ['postgresql:///postgres', /one plain host/],
  ]) {
    assert.throws(() => check(['db', 'reset', '--db-url', url]), pattern, url);
  }
  // The plain forms still pass, with the two harmless query keys.
  assert.equal(check(['db', 'push', '--db-url', `${stagingPooler}&connect_timeout=10`]).targetRef, STAGING);
  assert.equal(check(['db', 'push', '--db-url', `${stagingDirect}?sslmode=verify-full`]).targetRef, STAGING);
  assert.equal(check(['db', 'reset', '--db-url', `${loopback}?sslmode=disable`]).targetKind, 'loopback-db-url');
});

test('O3: db push --up-to pushes only files up to the named version from a temporary workdir', async () => {
  const calls = [];
  const logs = [];
  let seenFiles = null;
  const status = await runSafeSupabase(['db', 'push', '--dry-run', '--up-to', '20260923000000', '--db-url', stagingPooler], {
    rootDir: ROOT,
    env: { SUPABASE_DB_URL: '' },
    log: message => logs.push(message),
    spawn(bin, args, options) {
      calls.push({ bin, args, options });
      const workdir = args[args.indexOf('--workdir') + 1];
      seenFiles = readdirSync(join(workdir, 'supabase/migrations')).sort();
      assert.ok(existsSync(join(workdir, 'supabase/config.toml')));
      assert.ok(existsSync(join(workdir, 'supabase/templates/otp.html')));
      return { status: 0 };
    },
  });
  assert.equal(status, 0);
  assert.equal(calls.length, 1);
  assert.match(calls[0].bin, /node_modules\/\.bin\/supabase$/);
  assert.deepEqual(seenFiles, listMigrations(ROOT).filter(m => m.version <= '20260923000000').map(m => m.file));
  assert.deepEqual(seenFiles.map(f => f.slice(0, 14)), ['20260921210000', '20260921210100', '20260922210000', '20260923000000']);
  const args = calls[0].args;
  assert.ok(!args.includes('--up-to') && !args.includes('20260923000000'));
  assert.deepEqual(args.slice(0, 5), ['db', 'push', '--dry-run', '--db-url', stagingPooler]);
  assert.equal(existsSync(args[args.indexOf('--workdir') + 1]), false, 'temporary workdir is removed');
  assert.equal(calls[0].options.env.SUPABASE_NO_UPDATE_NOTIFIER, '1');
  assert.equal('SUPABASE_DB_URL' in calls[0].options.env, false);
  assert.match(logs.join('\n'), /only 4 files, up to 20260923000000/);

  assert.throws(() => check(['db', 'push', '--up-to', '20991231000000', '--db-url', stagingPooler]), /not a file in supabase\/migrations/);
  assert.throws(() => check(['db', 'push', '--up-to', 'latest', '--db-url', stagingPooler]), /14-digit/);
});

test('O3: apply-plan prints the owner-only route for production v2+v3 and runs nothing', async () => {
  const plan = buildApplyPlan({ rootDir: ROOT, applied: '20260921210100', upTo: '20260923000000' });
  assert.match(plan, /Applies, in order, only: 20260922210000_wx01_journey_v2\.sql, 20260923000000_campaign_journey_v3\.sql/);
  assert.match(plan, /Leaves pending on purpose: 20261210000000, 20261211000000, 20261212000000/);
  assert.match(plan, /psql "\$DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase\/migrations\/20260922210000_wx01_journey_v2\.sql/);
  assert.match(plan, /migration repair --db-url "\$DB_URL" --status applied 20260922210000 20260923000000\n/);
  assert.match(plan, /db push --workdir "\$OWNER_DIR" --dry-run/);
  assert.doesNotMatch(plan, /20261211000000_account_deletion\.sql/);
  assert.doesNotMatch(plan, new RegExp(PROD));
  assert.ok(plan.indexOf('20260922210000_wx01') < plan.indexOf('20260923000000_campaign'));

  let spawned = 0;
  const logs = [];
  await runSafeSupabase(['apply-plan', '--applied', '20260921210100', '--up-to', '20260923000000'], {
    rootDir: ROOT, env: {}, spawn: () => { spawned++; }, log: message => logs.push(message),
  });
  assert.equal(spawned, 0);
  assert.equal(logs[0], plan);
  assert.throws(() => check(['apply-plan', '--applied', '20260923000000', '--up-to', '20260922210000']), /later than --applied/);
  assert.match(SUPABASE_SAFE_HELP, /migration repair --db-url "\$DB_URL" --status applied/);
  assert.match(SUPABASE_SAFE_HELP, /--up-to 20260923000000 applies v2 and v3 only/);
});

test('W1: vault-rpc-proof-key builds an idempotent create-or-update and never prints the key', async () => {
  const key = 'ab'.repeat(32);
  const sql = buildVaultRpcProofKeySql(key);
  assert.match(sql, /select id into v_id from vault\.secrets where name = 'mythseal_rpc_proof_key'/);
  assert.match(sql, /vault\.create_secret\(/);
  assert.match(sql, /vault\.update_secret\(v_id,/);
  for (const bad of ['', 'short', `${key}'; drop table x; --`, `${key}\\`, 'x'.repeat(600)]) {
    assert.throws(() => buildVaultRpcProofKeySql(bad), /32-512 characters/);
  }

  const calls = [];
  const logs = [];
  await runSafeSupabase(['vault-rpc-proof-key', '--db-url', stagingPooler], {
    rootDir: ROOT,
    env: { PGPASSWORD: 'inherited', PGHOST: 'elsewhere' },
    readStdin: async () => `${key}\n`,
    log: message => logs.push(message),
    spawn(command, args, options) {
      calls.push({ command, args, options });
      return { status: 0, stdout: 'updated:verified\n' };
    },
  });
  assert.equal(calls[0].command, 'psql');
  assert.ok(!calls[0].args.join(' ').includes(key), 'key never in argv');
  assert.ok(calls[0].options.input.includes(key), 'key goes on stdin');
  assert.equal(calls[0].options.env.PGHOST, 'aws-0-eu-west-2.pooler.supabase.com');
  assert.equal(calls[0].options.env.PGUSER, `postgres.${STAGING}`);
  assert.equal(calls[0].options.env.PGSSLMODE, 'require');
  assert.match(logs.join('\n'), /updated and read back/);
  assert.ok(!logs.join('\n').includes(key));

  await assert.rejects(runSafeSupabase(['vault-rpc-proof-key', '--db-url', stagingPooler], {
    rootDir: ROOT, env: {}, readStdin: async () => key, log: () => {},
    spawn: () => ({ status: 3, stdout: '', stderr: `ERROR near '${key}'` }),
  }), error => /did not verify/.test(error.message) && !error.message.includes(key));
  await assert.rejects(runSafeSupabase(['vault-rpc-proof-key', '--db-url', prodPooler], { rootDir: ROOT, env: {}, readStdin: async () => key }), /production/);
  await assert.rejects(runSafeSupabase(['vault-rpc-proof-key', '--local'], { rootDir: ROOT, env: {}, readStdin: async () => key }), /not an allowed flag/);
});

test('W1: the Vault upsert creates once, then updates the same row (local disposable Postgres)', { skip: !process.env.TEST_DATABASE_URL && 'set TEST_DATABASE_URL to a loopback mythseal_test database' }, () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname === '/mythseal_test');
  const schema = `mythseal_fake_vault_${process.pid}`;
  const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: 'mythseal_test', PGOPTIONS: '-c client_min_messages=warning' };
  const psql = input => execFileSync('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'], { env, input, encoding: 'utf8' }).trim();
  psql(`
    create schema ${schema};
    create table ${schema}.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text);
    create view ${schema}.decrypted_secrets as select id, name, secret as decrypted_secret from ${schema}.secrets;
    create function ${schema}.create_secret(new_secret text, new_name text, new_description text) returns uuid language sql as
      $$ insert into ${schema}.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id $$;
    create function ${schema}.update_secret(secret_id uuid, new_secret text) returns void language sql as
      $$ update ${schema}.secrets set secret = new_secret where id = secret_id $$;`);
  try {
    assert.equal(psql(buildVaultRpcProofKeySql('aa'.repeat(32), { schema })), 'created:verified');
    assert.equal(psql(buildVaultRpcProofKeySql('bb'.repeat(32), { schema })), 'updated:verified');
    assert.equal(psql(`select count(*) || ':' || min(secret) from ${schema}.secrets`), `1:${'bb'.repeat(32)}`);
  } finally {
    psql(`drop schema ${schema} cascade`);
  }
});

test('W5: API keys prefer the new secret key with reveal, fall back to legacy, and report masked keys', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
  assert.deepEqual(selectProjectApiKeys([
    { name: 'anon', type: 'legacy', api_key: jwt },
    { name: 'service_role', type: 'legacy', api_key: jwt },
    { name: 'default', type: 'publishable', api_key: 'sb_publishable_abcdefghijklmnop' },
    { name: 'default', type: 'secret', api_key: 'sb_secret_abcdefghijklmnopqrstu' },
  ]), { publishable: 'sb_publishable_abcdefghijklmnop', secret: 'sb_secret_abcdefghijklmnopqrstu', secretKind: 'secret' });
  assert.equal(selectProjectApiKeys([
    { type: 'publishable', api_key: 'sb_publishable_abcdefghijklmnop' },
    { type: 'secret', api_key: null },
    { name: 'service_role', type: 'legacy', api_key: jwt },
  ]).secretKind, 'legacy_service_role');
  assert.deepEqual(selectProjectApiKeys([
    { type: 'publishable', api_key: 'sb_publishable_abcdefghijklmnop' },
    { type: 'secret', api_key: 'sb_secret_abcd··················' },
  ]), { error: 'project_secret_key_masked' });
  assert.deepEqual(selectProjectApiKeys([{ type: 'publishable', api_key: 'sb_publishable_abcdefghijklmnop' }]), { error: 'project_secret_key_missing' });
  assert.deepEqual(selectProjectApiKeys([]), { error: 'project_publishable_key_missing' });
  assert.deepEqual(selectProjectApiKeys({}), { error: 'project_keys_shape' });
});

test('package.json routes Supabase commands through the wrapper', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.supabase, 'node tools/supabase-safe.mjs');
});

test('W5: live-account-check asks for revealed keys and names a masked secret key (stubbed fetch)', async () => {
  const { runLiveAccountCheck } = await import('../tools/live-account-check.mjs');
  const originalFetch = globalThis.fetch;
  const originalToken = process.env.MYTHSEAL_MANAGEMENT_TOKEN;
  const urls = [];
  globalThis.fetch = async input => {
    urls.push(String(input instanceof Request ? input.url : input));
    return new Response(JSON.stringify([
      { type: 'publishable', api_key: 'sb_publishable_abcdefghijklmnop' },
      { type: 'secret', api_key: null },
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  process.env.MYTHSEAL_MANAGEMENT_TOKEN = 'sbp_01234567890123456789012345678901';
  try {
    const report = await runLiveAccountCheck({ projectRef: STAGING, origin: 'https://staging.mythseal.com' });
    assert.equal(report.passed, false);
    assert.equal(report.failure?.check ?? report.failure, 'project_secret_key_masked', JSON.stringify(report));
    assert.deepEqual(urls, [`https://api.supabase.com/v1/projects/${STAGING}/api-keys?reveal=true`]);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.MYTHSEAL_MANAGEMENT_TOKEN;
    else process.env.MYTHSEAL_MANAGEMENT_TOKEN = originalToken;
  }
});
