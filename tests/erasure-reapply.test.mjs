/** tools/erasure-reapply.mjs (review D3): remote KV listing, empty-list refusal, count before delete. No network. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256Hex } from '../server/auth-proofs.mjs';
import { parseArgs, runErasureReapply } from '../tools/erasure-reapply.mjs';

const NAMESPACE = '0123456789abcdef0123456789abcdef';
const DB = 'postgres://owner:pw@127.0.0.1:5432/mythseal_test';

function harness({ keys = [], affected = '0\n' } = {}) {
  const calls = [];
  const logs = [];
  const execute = (command, args, options) => {
    calls.push({ command, args, options });
    if (command === 'psql') return affected;
    return JSON.stringify(keys.map(name => ({ name })));
  };
  return { calls, logs, options: { env: {}, execute, log: message => logs.push(message) } };
}

test('D3: the KV listing reads the remote ERASURE_LIST namespace, never local Miniflare storage', async () => {
  const hash = await sha256Hex('11111111-2222-4333-8444-555555555555');
  const h = harness({ keys: [hash], affected: '1\n' });
  const summary = await runErasureReapply({ ...h.options, args: ['--kv-namespace-id', NAMESPACE, '--db-url', DB] });
  assert.deepEqual(summary, { checkedKeys: 1, affectedUsers: 1, dryRun: false });
  const list = h.calls[0];
  assert.equal(list.command, process.execPath);
  assert.deepEqual(list.args.slice(1, 6), ['kv', 'key', 'list', '--namespace-id', NAMESPACE]);
  assert.ok(list.args.includes('--remote'), 'wrangler kv key list defaults to local storage without --remote');
  assert.ok(!list.args.includes('--local'));
  // The count is reported before psql runs the delete.
  assert.equal(h.calls[1].command, 'psql');
  assert.match(h.logs[0], /^Found 1 erasure key in the remote ERASURE_LIST namespace; deleting matching accounts\.$/);
  assert.ok(!h.logs.join('\n').includes(hash), 'hashes are never printed');
});

test('D3: an empty list stops with an explanation unless --allow-empty is given', async () => {
  const empty = harness();
  await assert.rejects(
    runErasureReapply({ ...empty.options, args: ['--kv-namespace-id', NAMESPACE, '--db-url', DB] }),
    /No erasure keys found in the remote ERASURE_LIST namespace\..*wrong namespace id.*nothing was deleted.*--allow-empty/,
  );
  assert.equal(empty.calls.some(call => call.command === 'psql'), false);

  const allowed = harness();
  assert.deepEqual(
    await runErasureReapply({ ...allowed.options, args: ['--kv-namespace-id', NAMESPACE, '--db-url', DB, '--allow-empty'] }),
    { checkedKeys: 0, affectedUsers: 0, dryRun: false },
  );
  assert.match(allowed.logs[0], /Found 0 erasure keys .*--allow-empty/);
  assert.equal(allowed.calls.some(call => call.command === 'psql'), false);

  const emptyFile = harness();
  await assert.rejects(
    runErasureReapply({ ...emptyFile.options, readText: async () => '[]', args: ['--keys-file', 'keys.json', '--db-url', DB] }),
    /No erasure keys found in the key file/,
  );
});

test('D3: bad namespace ids and non-JSON listings stop before any delete', async () => {
  const h = harness();
  await assert.rejects(runErasureReapply({ ...h.options, args: ['--kv-namespace-id', 'ERASURE_LIST', '--db-url', DB] }), /32-character hex id/);
  await assert.rejects(runErasureReapply({ ...h.options, args: ['--kv-namespace-id', `${NAMESPACE} --local`, '--db-url', DB] }), /32-character hex id/);
  assert.equal(h.calls.length, 0);
  const garbled = { ...h.options, execute: () => 'Not logged in. Run wrangler login.' };
  await assert.rejects(runErasureReapply({ ...garbled, args: ['--kv-namespace-id', NAMESPACE, '--db-url', DB] }), /not valid JSON/);
  assert.equal(parseArgs(['--allow-empty']).allowEmpty, true);
  const dry = harness({ keys: ['a'.repeat(64)], affected: '0\n' });
  await runErasureReapply({ ...dry.options, args: ['--kv-namespace-id', NAMESPACE, '--db-url', DB, '--dry-run'] });
  assert.match(dry.logs[0], /counting matching accounts \(dry run\)/);
  assert.doesNotMatch(dry.calls[1].options.input, /delete from/i);
});
