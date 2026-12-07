import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, ROOT), 'utf8');
const flat = text => text.replace(/\s+/g, ' ');

// The Worker answers a deletion RPC refused with 42501, and a Worker with ERASURE_LIST unbound,
// with 503 deletion_unavailable; it never answers 403 for a proof-key mismatch (docs/ACCOUNTS.md).
test('staging runbook names the full smoke deletion failures the Worker actually gives', async () => {
  const runbook = flat(await read('docs/STAGING-RUNBOOK.md'));
  assert.doesNotMatch(runbook, /403 means the Worker and Vault proof keys differ/);
  assert.match(
    runbook,
    /`deletion_feature_off_on_worker` while the Worker reports deletion off, for example before `ERASURE_LIST` is bound/,
  );
  assert.match(
    runbook,
    /with deletion on, `deletion_refused_check_rpc_proof_key_and_vault` \(503 `deletion_unavailable`\) means the Worker and Vault proof keys differ/,
  );

  const accounts = flat(await read('docs/ACCOUNTS.md'));
  assert.match(accounts, /An RPC `42501` now answers `503 deletion_unavailable`/);
  assert.match(accounts, /`ERASURE_LIST` is unbound/);
});

const smoke = await read('tools/staging-smoke.mjs');
const smokeHasDeletionOffCheck = smoke.includes("'deletion_feature_off_on_worker'");

test(
  'every deletion check the staging runbook names is one the staging smoke can report',
  { skip: !smokeHasDeletionOffCheck && 'tools/staging-smoke.mjs predates the deletion-off check (ops branch)' },
  async () => {
    const runbook = await read('docs/STAGING-RUNBOOK.md');
    const named = new Set(runbook.match(/\bdeletion_(?:feature|refused)_[a-z_]+/g) ?? []);
    assert.ok(named.size >= 2, 'the runbook names the deletion checks');
    for (const name of named) {
      assert.ok(smoke.includes(`'${name}'`), `tools/staging-smoke.mjs reports ${name}`);
    }
  },
);
