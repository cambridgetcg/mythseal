/** Phase 0 (PR0.2 + PR0.3) automated guard tests:
 *  1. Verifies supabase/migrations/ contains ONLY journey/account migrations (zero game_ledger DDL)
 *     and all 7 ledger/market migrations are quarantined in supabase/ledger-migrations/.
 *  2. Enforces that the production Supabase project ref read from wrangler.jsonc never appears
 *     in any other tracked code, config, script, or CI workflow file.
 *  3. Verifies tools/live-account-check.mjs and tools/supabase-safe.mjs refuse the production ref. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runLiveAccountCheck } from '../tools/live-account-check.mjs';
import {
  assertNotProductionOrigin,
  assertNotProductionRef,
  extractSupabaseRefFromUrl,
  readProductionConfig,
} from '../tools/supabase-guard.mjs';
import { validateSupabaseCliCommand } from '../tools/supabase-safe.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CODE_AND_CONFIG_RE = /\.(?:mjs|js|cjs|sh|toml|json|jsonc|ya?ml)$/i;

test('PR0.2: supabase/migrations holds only journey/account files; ledger files are quarantined in supabase/ledger-migrations', () => {
  const prodMigrations = readdirSync(join(ROOT, 'supabase/migrations')).filter(f => f.endsWith('.sql')).sort();
  assert.ok(prodMigrations.length >= 4, 'Expected at least the four journey/backup migrations');

  for (const name of prodMigrations) {
    assert.ok(!/^2026120/.test(name), `Quarantined ledger migration ${name} must not sit in supabase/migrations/`);
    const sql = readFileSync(join(ROOT, 'supabase/migrations', name), 'utf8');
    assert.equal(/\bgame_ledger\b/i.test(sql), false, `${name} must not define or alter game_ledger objects`);
  }

  const quarantined = readdirSync(join(ROOT, 'supabase/ledger-migrations')).filter(f => f.endsWith('.sql')).sort();
  assert.ok(quarantined.length >= 7, 'Expected quarantined ledger migrations in supabase/ledger-migrations/');
  assert.ok(quarantined.includes('20261201220000_authoritative_ledger_v1.sql'));
  assert.ok(quarantined.includes('20261203093000_card_passport_pokemon_state.sql'));

  const ledgerScript = readFileSync(join(ROOT, 'tools/test-ledger-sql.sh'), 'utf8');
  assert.match(ledgerScript, /supabase\/ledger-migrations/);
});

test('PR0.3: production Supabase ref from wrangler.jsonc appears in zero other tracked code, config, or workflow files', () => {
  const { ref: prodRef } = readProductionConfig(ROOT);
  assert.match(prodRef, /^[a-z0-9]{20}$/);

  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);

  const violations = [];
  for (const rel of tracked) {
    if (rel === 'wrangler.jsonc') continue;
    if (!CODE_AND_CONFIG_RE.test(rel)) continue;
    const text = readFileSync(join(ROOT, rel), 'utf8').toLowerCase();
    if (text.includes(prodRef)) violations.push(rel);
  }
  assert.deepEqual(
    violations,
    [],
    `Production Supabase project ref must appear ONLY in wrangler.jsonc among code/config/workflow files; found in: ${violations.join(', ')}`,
  );
});

test('PR0.3: supabase-guard extracts refs across API, direct DB, and pooler URLs and rejects production targets', () => {
  const { ref: prodRef, appOrigin } = readProductionConfig(ROOT);
  const stagingRef = 'staging0000000000001';

  assert.equal(extractSupabaseRefFromUrl(`https://${stagingRef}.supabase.co`), stagingRef);
  assert.equal(extractSupabaseRefFromUrl(`postgresql://postgres:pw@db.${stagingRef}.supabase.co:5432/postgres`), stagingRef);
  assert.equal(
    extractSupabaseRefFromUrl(`postgresql://postgres.${stagingRef}:pw@aws-0-eu-west-2.pooler.supabase.com:6543/postgres`),
    stagingRef,
  );

  assert.throws(() => assertNotProductionRef(prodRef, { rootDir: ROOT }), /production Supabase project/);
  assert.throws(
    () => assertNotProductionRef(`postgresql://postgres:pw@db.${prodRef}.supabase.co:5432/postgres`, { rootDir: ROOT }),
    /production Supabase project/,
  );
  assert.throws(() => assertNotProductionOrigin(appOrigin, { rootDir: ROOT }), /production APP_ORIGIN/);

  assert.doesNotThrow(() => assertNotProductionRef(stagingRef, { rootDir: ROOT }));
  assert.doesNotThrow(() => assertNotProductionOrigin('https://staging.mythseal.com', { rootDir: ROOT }));
});

test('PR0.3: tools/live-account-check.mjs requires explicit non-production staging ref and origin', async () => {
  const { ref: prodRef, appOrigin } = readProductionConfig(ROOT);

  const missing = await runLiveAccountCheck({ projectRef: '', origin: 'https://staging.mythseal.com' });
  assert.equal(missing.passed, false);
  assert.equal(missing.failure?.check, 'staging_ref_missing');

  const prodRefAttempt = await runLiveAccountCheck({ projectRef: prodRef, origin: 'https://staging.mythseal.com' });
  assert.equal(prodRefAttempt.passed, false);
  assert.equal(prodRefAttempt.failure?.check, 'production_ref_forbidden');

  const prodOriginAttempt = await runLiveAccountCheck({ projectRef: 'staging0000000000001', origin: appOrigin });
  assert.equal(prodOriginAttempt.passed, false);
  assert.equal(prodOriginAttempt.failure?.check, 'production_origin_forbidden');
});

test('PR0.3: tools/supabase-safe.mjs refuses db push/reset/migration repair against production or unverified targets', () => {
  const { ref: prodRef } = readProductionConfig(ROOT);
  const stagingRef = 'staging0000000000001';

  // Production targets in every form MUST fail closed
  assert.throws(
    () => validateSupabaseCliCommand(['db', 'push', '--db-url', `postgresql://postgres:pw@db.${prodRef}.supabase.co:5432/postgres`], { rootDir: ROOT, env: {}, linkedRef: null }),
    /production project/,
  );
  assert.throws(
    () =>
      validateSupabaseCliCommand(
        ['db', 'push', `--db-url=postgresql://postgres.${prodRef}:pw@aws-0-eu-west-2.pooler.supabase.com:6543/postgres`],
        { rootDir: ROOT, env: {}, linkedRef: null },
      ),
    /production project/,
  );
  assert.throws(
    () => validateSupabaseCliCommand(['db', 'reset', '--linked'], { rootDir: ROOT, env: {}, linkedRef: prodRef }),
    /production or invalid/,
  );
  assert.throws(
    () =>
      validateSupabaseCliCommand(['migration', 'repair', '20260921210000', '--status', 'applied'], {
        rootDir: ROOT,
        env: {},
        linkedRef: prodRef,
      }),
    /production or invalid/,
  );
  assert.throws(
    () => validateSupabaseCliCommand(['db', 'push'], { rootDir: ROOT, env: {}, linkedRef: null }),
    /no explicit non-production/,
  );
  assert.throws(
    () =>
      validateSupabaseCliCommand(['db', 'push'], {
        rootDir: ROOT,
        env: { SUPABASE_DB_URL: `postgresql://postgres:pw@db.${prodRef}.supabase.co:5432/postgres` },
        linkedRef: null,
      }),
    /production project/,
  );

  // Explicit staging & local loopback targets are permitted
  assert.equal(
    validateSupabaseCliCommand(
      ['db', 'push', '--db-url', `postgresql://postgres:pw@db.${stagingRef}.supabase.co:5432/postgres`],
      { rootDir: ROOT, env: {}, linkedRef: null },
    ).targetKind,
    'staging-db-url',
  );
  assert.equal(
    validateSupabaseCliCommand(['db', 'push', '--linked'], { rootDir: ROOT, env: {}, linkedRef: stagingRef }).targetKind,
    'staging-linked',
  );
  assert.equal(
    validateSupabaseCliCommand(['db', 'reset', '--local'], { rootDir: ROOT, env: {}, linkedRef: null }).targetKind,
    'local',
  );
  assert.equal(
    validateSupabaseCliCommand(['db', 'push', '--db-url', 'postgresql://postgres:pw@127.0.0.1:54322/postgres'], {
      rootDir: ROOT,
      env: {},
      linkedRef: null,
    }).targetKind,
    'loopback-db-url',
  );
});
