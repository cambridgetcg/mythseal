/** Migration ordering guard (config M5).
 *
 * The seven files below are applied on staging (2026-12-04), and production has the first two.
 * Three of them are dated 2026-12-10..12, so a file stamped by `supabase migration new` before
 * 2026-12-12 would sort between or before them: staging would refuse it (or apply it last with
 * --include-all) while production and fresh databases would apply it earlier. To keep one order
 * everywhere, these seven stay byte-for-byte as applied, and every other file must be stamped at
 * or after MIGRATION_FLOOR. tools/supabase-safe.mjs refuses `migration new` and `--include-all`. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const MIGRATION_FLOOR = '20261213000000';
export const APPLIED_ON_STAGING = Object.freeze({
  '20260921210000_private_journey_backups.sql': 'd2048e41fddaa7e65601824fd226d1a7eae52bdcd9d42252aea327b9fba9d497',
  '20260921210100_backup_conflict_http_status.sql': 'ee361494bd5688e5ce4b936fda36b6ccd8de3887a86712a937386dcd7db63b95',
  '20260922210000_wx01_journey_v2.sql': 'db106eafdcb8252f2786dee8689f184a3ea9faf5eca9ba697b53e5dc716fb6c4',
  '20260923000000_campaign_journey_v3.sql': '2e9315130ba650570b8b1be84e82ef84de1962620ee4f6facba993fa2c905f67',
  '20261210000000_health.sql': '46f0bf9cba56765d0d31575e4c109a4b97c242fc73f98eab3569baa818980c2a',
  '20261211000000_account_deletion.sql': '019eccce3333bbe3186b7d6a23713c1c11083af9052039be5b385638b260d759',
  '20261212000000_account_controls.sql': '7e355e5730c072a00674aa06e24078a97e6b0903b8347651c98dc05ab33d764c',
});

/** Returns a list of problems for a migrations listing (pure, for the self-test below). */
export function migrationOrderProblems(files, readText = () => '') {
  const problems = [];
  const sql = files.filter(name => name.endsWith('.sql'));
  const names = [...sql].sort();
  for (const [name, digest] of Object.entries(APPLIED_ON_STAGING)) {
    if (!names.includes(name)) problems.push(`${name} was applied on staging and must not be removed or renamed`);
    else if (createHash('sha256').update(readText(name).replace(/\r\n/g, '\n')).digest('hex') !== digest) {
      problems.push(`${name} was applied on staging and must not be edited; add a new migration instead`);
    }
  }
  const versions = new Set();
  for (const name of names) {
    const match = name.match(/^(\d{14})_[a-z0-9_]+\.sql$/);
    if (!match) {
      problems.push(`${name} must be named <14-digit UTC timestamp>_<lowercase_name>.sql`);
      continue;
    }
    if (versions.has(match[1])) problems.push(`${name} reuses version ${match[1]}`);
    versions.add(match[1]);
    if (!Object.hasOwn(APPLIED_ON_STAGING, name) && match[1] < MIGRATION_FLOOR) {
      problems.push(`${name} sorts before ${MIGRATION_FLOOR}; new migrations must be stamped at or after it (and after the latest file), never with \`supabase migration new\` before 2026-12-13`);
    }
  }
  // Every applied file must sort before every new one.
  const lastApplied = Object.keys(APPLIED_ON_STAGING).sort().at(-1);
  const firstNew = names.find(name => !Object.hasOwn(APPLIED_ON_STAGING, name));
  if (firstNew && firstNew < lastApplied) problems.push(`${firstNew} sorts before ${lastApplied}`);
  return problems;
}

test('M5: supabase/migrations keeps the seven applied files unchanged and new files sort after them', () => {
  const dir = join(ROOT, 'supabase/migrations');
  const files = readdirSync(dir);
  assert.deepEqual(migrationOrderProblems(files, name => readFileSync(join(dir, name), 'utf8')), []);
});

test('M5: the ordering check rejects early, malformed, duplicate and edited files', () => {
  const applied = Object.keys(APPLIED_ON_STAGING);
  const read = name => (APPLIED_ON_STAGING[name] ? readFileSync(join(ROOT, 'supabase/migrations', name), 'utf8') : '');
  assert.deepEqual(migrationOrderProblems([...applied, '20261213000000_next.sql', '20261220120000_later.sql'], read), []);
  for (const [extra, pattern] of [
    ['20261207163000_hotfix.sql', /sorts before 20261213000000/],
    ['20261211120000_between.sql', /sorts before/],
    ['20261201220000_authoritative_ledger_v1.sql', /sorts before 20261213000000/],
    ['hotfix.sql', /must be named/],
    ['20261213000000_Mixed-Case.sql', /must be named/],
  ]) {
    assert.ok(migrationOrderProblems([...applied, extra], read).some(p => pattern.test(p)), extra);
  }
  assert.ok(migrationOrderProblems([...applied, '20261213000000_a.sql', '20261213000000_b.sql'], read).some(p => /reuses version/.test(p)));
  assert.ok(migrationOrderProblems(applied, name => `${read(name)}\n-- edit`).some(p => /must not be edited/.test(p)));
  assert.ok(migrationOrderProblems(applied.slice(1), read).some(p => /must not be removed/.test(p)));
  assert.ok(migrationOrderProblems([...applied, 'README.md'], read).length === 0, 'non-SQL files are ignored');
});
