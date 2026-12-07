import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  classifySupabaseProbe,
  configWarnings,
  requiredSecretsForConfig,
  runDeploy,
  secretSetProblems,
  SUPABASE_PROBE_SCRIPT,
} from '../tools/deploy.mjs';

const ACCOUNT_ID = 'cf4198e651bf3009877d49f688c9d88e';
const release = { clientVersion: '0.5.1', gitCommit: 'a'.repeat(40) };
function fixture(overrides = {}) {
  const calls = [];
  const logs = [];
  let builds = 0;
  const options = {
    env: { PATH: '/shared/tools', WRANGLER_WRITE_LOGS: 'true' },
    log: message => logs.push(message),
    buildProject: async () => { builds++; return release; },
    execute(command, args, settings) {
      const cli = command === 'git' ? args : args.slice(1);
      const call = { command, args, cli, settings };
      calls.push(call);
      const overridden = overrides.reply?.(call);
      if (overridden !== undefined) return overridden;
      if (command === 'git') return cli[0] === 'status' ? '' : release.gitCommit;
      if (cli[0] === '--version') return '4.136.1';
      if (cli[0] === 'whoami') return JSON.stringify({ loggedIn: true, accounts: [{ id: ACCOUNT_ID }] });
      if (cli[0] === 'secret') return JSON.stringify([{ name: 'SUPABASE_PUBLISHABLE_KEY', type: 'secret_text' }]);
      return '';
    },
  };
  return { options, calls, logs, get builds() { return builds; } };
}
const deployments = calls => calls.filter(({ cli }) => cli[0] === 'deploy' && !cli.includes('--dry-run'));

test('dirty-checkout dry run uses only project-local Wrangler and local bundle checks', async () => {
  const f = fixture({ reply: ({ command }) => { if (command === 'git') throw new Error('dirty checkout'); } });
  const result = await runDeploy({ ...f.options, args: ['--dry-run'] });
  assert.equal(result.dryRun, true);
  assert.equal(f.builds, 1);
  assert.equal(deployments(f.calls).length, 0);
  assert.deepEqual(f.calls.map(({ cli }) => cli[0]), ['--version', 'deploy', 'deploy']);
  for (const call of f.calls) {
    assert.equal(call.command, process.execPath);
    assert.match(call.args[0], /\/node_modules\/wrangler\/bin\/wrangler\.js$/);
    assert.equal(call.settings.env.WRANGLER_WRITE_LOGS, 'false');
    assert.equal(call.settings.env.WRANGLER_SEND_METRICS, 'false');
    assert.equal(call.settings.stdio[2], 'pipe');
    assert.ok(call.cli.includes('--env-file'));
  }
});

test('real release verifies account/binding, checks both bundles, then retains apex bindings', async () => {
  const f = fixture();
  await runDeploy(f.options);
  const writes = deployments(f.calls);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes.map(({ cli }) => cli[cli.indexOf('--config') + 1]), ['wrangler.jsonc', 'wrangler.www.jsonc']);
  assert.ok(writes[0].cli.includes('--keep-vars'));
  assert.ok(!writes[0].cli.includes('--var'));
  assert.ok(!writes[0].cli.includes('--secrets-file'));
  assert.equal(f.calls.filter(({ cli }) => cli.includes('--dry-run')).length, 2);
  assert.ok(f.calls.findIndex(({ cli }) => cli[0] === 'secret') < f.calls.indexOf(writes[0]));
  assert.ok(f.calls.filter(({ cli }) => cli.includes('--dry-run')).every(call => f.calls.indexOf(call) < f.calls.indexOf(writes[0])));
});

for (const scenario of [
  { name: 'wrong authenticated account', command: 'whoami', reply: '{"loggedIn":true,"accounts":[{"id":"other"}]}', error: /cannot access/ },
  { name: 'missing publishable binding', command: 'secret', reply: '[]', error: /SUPABASE_PUBLISHABLE_KEY is missing/ },
  { name: 'invalid identity JSON', command: 'whoami', reply: 'private provider response', error: /identity response was invalid/ },
  { name: 'unexpected binding type', command: 'secret', reply: '[{"name":"SUPABASE_PUBLISHABLE_KEY","type":"plain_text"}]', error: /SUPABASE_PUBLISHABLE_KEY is missing/ },
]) {
  test(`${scenario.name} prevents every deployment`, async () => {
    const f = fixture({ reply: ({ cli }) => cli[0] === scenario.command ? scenario.reply : undefined });
    await assert.rejects(runDeploy(f.options), scenario.error);
    assert.equal(deployments(f.calls).length, 0);
    assert.equal(f.builds, 0);
  });
}

test('provider preflight failure is sanitized and cannot deploy', async () => {
  const f = fixture({ reply: ({ cli }) => { if (cli[0] === 'secret') throw new Error('sensitive upstream body'); } });
  await assert.rejects(runDeploy(f.options), error => {
    assert.match(error.message, /binding metadata/);
    assert.doesNotMatch(error.message, /sensitive upstream body/);
    return true;
  });
  assert.equal(deployments(f.calls).length, 0);
  assert.doesNotMatch(f.logs.join('\n'), /sensitive upstream body/);
});

test('dirty checkout and conflicting account environment stop before provider checks', async () => {
  const dirty = fixture({ reply: ({ command, cli }) => command === 'git' && cli[0] === 'status' ? ' M app.mjs' : undefined });
  await assert.rejects(runDeploy(dirty.options), /outstanding work/);
  assert.equal(dirty.calls.length, 1);
  const wrong = fixture();
  await assert.rejects(runDeploy({ ...wrong.options, env: { CLOUDFLARE_ACCOUNT_ID: 'other' } }), /environment override/);
  assert.equal(wrong.calls.length, 0);
});

test('failed second bundle check prevents both hosted deployments', async () => {
  const f = fixture({ reply: ({ cli }) => {
    if (cli[0] === 'deploy' && cli.includes('wrangler.www.jsonc')) throw new Error('bundle error');
  } });
  await assert.rejects(runDeploy(f.options), /Local bundle check failed/);
  assert.equal(deployments(f.calls).length, 0);
});

test('ambiguous deployment failure is not retried and stops the following Worker', async () => {
  const f = fixture({ reply: ({ cli }) => {
    if (cli[0] === 'deploy' && !cli.includes('--dry-run')) throw new Error('sensitive upstream body');
  } });
  await assert.rejects(runDeploy(f.options), /Inspect provider state before retrying/);
  assert.equal(deployments(f.calls).length, 1);
});

const isProbe = call => call.command === process.execPath && call.args[0] === '--input-type=module' && call.args[1] === '-e';

test('O2: Phase 3 and Phase 5 bindings and flags require their secrets', () => {
  assert.deepEqual(requiredSecretsForConfig({}), ['SUPABASE_PUBLISHABLE_KEY']);
  assert.deepEqual(requiredSecretsForConfig({ services: [{ binding: 'MAILER', service: 'mythseal-mailer' }] }), ['SUPABASE_PUBLISHABLE_KEY', 'STEPUP_KEY']);
  assert.deepEqual(
    requiredSecretsForConfig({
      durable_objects: { bindings: [{ name: 'AUTH_GUARD', class_name: 'AuthGuard' }] },
      services: [{ binding: 'MAILER', service: 'mythseal-mailer' }],
      vars: { NATIVE_ENABLED: 'true' },
    }),
    ['SUPABASE_PUBLISHABLE_KEY', 'EMAIL_HMAC_KEY', 'STEPUP_KEY', 'RPC_PROOF_KEY', 'NATIVE_SESSION_KEYS'],
  );
  assert.deepEqual(requiredSecretsForConfig({ vars: { NATIVE_ENABLED: 'false' } }), ['SUPABASE_PUBLISHABLE_KEY']);
  assert.deepEqual(secretSetProblems(['SUPABASE_PUBLISHABLE_KEY']), []);
  assert.deepEqual(secretSetProblems(['REVIEW_EMAIL', 'REVIEW_CODE_HMAC', 'REVIEW_PASSWORD', 'EMAIL_HMAC_KEY']), []);
  assert.match(secretSetProblems(['REVIEW_EMAIL'])[0], /missing REVIEW_CODE_HMAC, REVIEW_PASSWORD, EMAIL_HMAC_KEY/);
});

test('O2: production config today needs only the publishable key, so the current production bindings still deploy', async () => {
  const prod = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(requiredSecretsForConfig(prod), ['SUPABASE_PUBLISHABLE_KEY']);
  const warnings = configWarnings(prod);
  assert.ok(warnings.some(w => /PUBLIC_IP is not bound/.test(w)));
  assert.ok(!warnings.some(w => /AUTH_GUARD/.test(w)));
  const staging = JSON.parse(await readFile(new URL('../wrangler.staging.jsonc', import.meta.url), 'utf8'));
  const stagingWarnings = configWarnings(staging, { staging: true });
  assert.ok(stagingWarnings.some(w => /ERASURE_LIST is not/.test(w)));
  assert.ok(!stagingWarnings.some(w => /confirm migration/.test(w)));
  assert.ok(configWarnings({ vars: { ACCOUNT_CONTROLS_ENABLED: 'true' } }).includes('ACCOUNT_CONTROLS_ENABLED is "true": confirm migrations 20261212000000 and 20261213000200 are applied in production before this deploy.'));
});

test('review D2, C5, C6, S1: deploy warnings name what the account Worker now does', () => {
  const guard = { durable_objects: { bindings: [{ name: 'AUTH_GUARD', class_name: 'AuthGuard' }] } };
  // Review D2: deletion refuses without ERASURE_LIST instead of skipping the restore record.
  const noErasure = configWarnings(guard, { staging: true });
  assert.ok(noErasure.includes('AUTH_GUARD is bound but ERASURE_LIST is not: account deletion answers 503 deletion_unavailable (review D2).'));
  assert.ok(!noErasure.some(w => /re-applied after a restore/.test(w)));
  assert.ok(!configWarnings({ ...guard, kv_namespaces: [{ binding: 'ERASURE_LIST', id: 'x' }] }).some(w => /ERASURE_LIST/.test(w)));

  // Review C5: the purge flag needs 20261213000400; review C6: sign-out cleanup needs 20261213000500.
  assert.deepEqual(configWarnings({ vars: { ACCOUNT_PURGE_ENABLED: 'true' } }).filter(w => /confirm/.test(w)), [
    'ACCOUNT_PURGE_ENABLED is "true": confirm migration 20261213000400 is applied in production before this deploy.',
  ]);
  assert.ok(!configWarnings({ vars: { ACCOUNT_PURGE_ENABLED: 'false' } }).some(w => /ACCOUNT_PURGE_ENABLED/.test(w)));
  assert.ok(!configWarnings({ vars: { ACCOUNT_PURGE_ENABLED: 'true' } }, { staging: true }).some(w => /ACCOUNT_PURGE_ENABLED/.test(w)));
  assert.ok(configWarnings({ vars: { SESSION_REGISTRY_ENABLED: 'true' } }).includes(
    'SESSION_REGISTRY_ENABLED is "true": confirm migrations 20261212000000 and 20261213000500 are applied in production before this deploy.',
  ));

  // Review S1: the App Review path counts wrong codes in AuthGuard, so its secrets need the binding.
  const reviewSet = ['SUPABASE_PUBLISHABLE_KEY', 'REVIEW_EMAIL', 'REVIEW_CODE_HMAC', 'REVIEW_PASSWORD', 'EMAIL_HMAC_KEY'];
  const s1 = /REVIEW_\* secrets are set but AUTH_GUARD is not bound: .*503 guard_unavailable.*\(review S1\)/;
  assert.ok(configWarnings({}, { secretNames: reviewSet }).some(w => s1.test(w)));
  assert.ok(configWarnings({}, { secretNames: new Set(['REVIEW_EMAIL']) }).some(w => s1.test(w)));
  assert.ok(!configWarnings(guard, { secretNames: reviewSet }).some(w => s1.test(w)));
  assert.ok(!configWarnings({}, { secretNames: ['SUPABASE_PUBLISHABLE_KEY'] }).some(w => s1.test(w)));
  assert.ok(!configWarnings({}).some(w => s1.test(w)));
});

test('review S1: a release whose Worker holds the review secrets but no AUTH_GUARD warns before deploying', async () => {
  const f = fixture({ reply: ({ cli }) => cli[0] === 'secret'
    ? JSON.stringify(['SUPABASE_PUBLISHABLE_KEY', 'REVIEW_EMAIL', 'REVIEW_CODE_HMAC', 'REVIEW_PASSWORD', 'EMAIL_HMAC_KEY']
      .map(name => ({ name, type: 'secret_text' })))
    : undefined });
  await runDeploy(f.options);
  assert.equal(deployments(f.calls).length, 2, 'a warning does not stop the deploy');
  assert.ok(f.logs.some(line => /^WARNING: REVIEW_\* secrets are set but AUTH_GUARD is not bound/.test(line)));
  const plain = fixture();
  await runDeploy(plain.options);
  assert.ok(!plain.logs.some(line => /REVIEW_\*/.test(line)));
});

test('O2: an incomplete review secret set stops the deploy before any hosted mutation', async () => {
  const f = fixture({ reply: ({ cli }) => cli[0] === 'secret'
    ? JSON.stringify([{ name: 'SUPABASE_PUBLISHABLE_KEY', type: 'secret_text' }, { name: 'REVIEW_EMAIL', type: 'secret_text' }])
    : undefined });
  await assert.rejects(runDeploy(f.options), /Incomplete secret set.*REVIEW_CODE_HMAC/);
  assert.equal(deployments(f.calls).length, 0);
  assert.equal(f.builds, 0);
});

test('O2: a production config that binds AUTH_GUARD or MAILER stops when their secrets are missing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mythseal-deploy-o2-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prod = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  await writeFile(join(dir, 'wrangler.www.jsonc'), await readFile(new URL('../wrangler.www.jsonc', import.meta.url), 'utf8'));
  for (const [extra, pattern] of [
    [{ services: [{ binding: 'MAILER', service: 'mythseal-mailer' }] }, / STEPUP_KEY is missing/],
    [{ durable_objects: { bindings: [{ name: 'AUTH_GUARD', class_name: 'AuthGuard' }] } }, /EMAIL_HMAC_KEY, STEPUP_KEY, RPC_PROOF_KEY are missing/],
    [{ vars: { ...prod.vars, NATIVE_ENABLED: 'true', NATIVE_SESSION_KID: 'p-1', NATIVE_ORIGINS: 'capacitor://localhost' } }, /NATIVE_SESSION_KEYS is missing/],
  ]) {
    await writeFile(join(dir, 'wrangler.jsonc'), JSON.stringify({ ...prod, ...extra }));
    const f = fixture();
    await assert.rejects(runDeploy({ ...f.options, root: dir }), pattern);
    assert.equal(deployments(f.calls).length, 0);
    assert.equal(f.builds, 0);
  }
});

test('A5: classifySupabaseProbe distinguishes paused, unreachable, reachable and healthy', () => {
  assert.deepEqual(classifySupabaseProbe('{"resolved":true,"status":200}'), { state: 'healthy', ok: true, status: 200 });
  assert.deepEqual(classifySupabaseProbe('{"resolved":true,"status":401}'), { state: 'reachable', ok: true, status: 401 });
  assert.deepEqual(classifySupabaseProbe('{"resolved":true,"status":401,"keyed":true}'), { state: 'key_rejected', ok: false, status: 401 });
  assert.deepEqual(classifySupabaseProbe('{"resolved":true,"status":540}'), { state: 'unhealthy', ok: false, status: 540 });
  assert.deepEqual(classifySupabaseProbe('{"resolved":true,"status":null}'), { state: 'unreachable', ok: false });
  assert.deepEqual(classifySupabaseProbe('{"resolved":false,"status":null}'), { state: 'unresolved', ok: false });
  assert.deepEqual(classifySupabaseProbe(''), { state: 'unknown', ok: false });
  assert.deepEqual(classifySupabaseProbe('private provider body'), { state: 'unknown', ok: false });
});

test('A5: deploy warns about an unreachable Supabase and refuses only with --require-supabase', async () => {
  const unresolved = ({ command, args }) => (isProbe({ command, args }) ? '{"resolved":false,"status":null}' : undefined);
  const warn = fixture({ reply: unresolved });
  await runDeploy(warn.options);
  assert.equal(deployments(warn.calls).length, 2, 'warning only: the deploy still goes out');
  assert.ok(warn.logs.some(line => /^WARNING: Supabase project host does not resolve/.test(line)));
  const probe = warn.calls.find(isProbe);
  assert.equal(probe.args[3], 'https://' + (await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8')).match(/https:\/\/([a-z0-9]{20})\.supabase\.co/)[1] + '.supabase.co');
  assert.ok(warn.calls.indexOf(probe) > warn.calls.findIndex(({ cli }) => cli[0] === 'secret'));
  assert.ok(warn.calls.indexOf(probe) < warn.calls.findIndex(({ cli }) => cli[0] === 'deploy'));

  const strict = fixture({ reply: unresolved });
  await assert.rejects(runDeploy({ ...strict.options, args: ['--require-supabase'] }), /does not resolve.*--require-supabase/);
  assert.equal(deployments(strict.calls).length, 0);
  assert.equal(strict.builds, 0);

  const healthy = fixture({ reply: ({ command, args }) => (isProbe({ command, args }) ? '{"resolved":true,"status":200}' : undefined) });
  await runDeploy({ ...healthy.options, args: ['--require-supabase'] });
  assert.equal(deployments(healthy.calls).length, 2);
  assert.ok(healthy.logs.includes('Supabase auth health answered 200.'));

  const unknown = fixture();
  await assert.rejects(runDeploy({ ...unknown.options, args: ['--require-supabase'] }), /could not be checked/);
  await assert.rejects(runDeploy({ ...unknown.options, args: ['--dry-run', '--require-supabase'] }), /Usage/);
});

test('A5: the probe script reports only resolution and status (loopback server, no network)', async () => {
  let status = 200;
  let seenKey = null;
  const server = createServer((req, res) => {
    seenKey = req.headers.apikey ?? null;
    res.writeHead(req.url === '/auth/v1/health' ? status : 404, { 'Content-Type': 'application/json' });
    res.end('{"secret":"must-not-be-echoed"}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const run = (url, env = {}) => new Promise((resolve, reject) => {
    import('node:child_process').then(({ execFile }) => execFile(process.execPath, ['--input-type=module', '-e', SUPABASE_PROBE_SCRIPT, url], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' }, (error, stdout) => (error ? reject(error) : resolve(stdout))));
  });
  try {
    assert.equal(await run(base), '{"resolved":true,"status":200,"keyed":false}');
    assert.equal(seenKey, null);
    status = 401;
    assert.equal(await run(base, { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_value' }), '{"resolved":true,"status":401,"keyed":true}');
    assert.equal(seenKey, 'sb_publishable_test_value');
    assert.equal(await run('http://example.invalid'), '{"resolved":false,"status":null,"keyed":false}', 'plain http off loopback is never fetched');
    assert.equal(await run('not a url'), '{"resolved":false,"status":null,"keyed":false}');
  } finally {
    server.close();
  }
});
