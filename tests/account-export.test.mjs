// Account review C7: the account export carries the shelved journeys themselves, and the v3
// backup even while JOURNEY_V3_ENABLED is off.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createAccountHarness as createHarness } from './support/account-harness.mjs';

// The export reads shelf and session RPCs from the controls migration, so it runs only where
// the owner has declared that migration applied.
const createAccountHarness = (options = {}) => createHarness({ ...options, env: { ACCOUNT_CONTROLS_ENABLED: 'true', ...options.env } });

const V1_ROW = { revision: 2, updatedAt: '2026-11-01T00:00:00Z', snapshot: { version: 1, marker: 'v1' } };
const V3_ROW = { revision: 5, updatedAt: '2026-12-01T00:00:00Z', snapshot: createSnapshot(createProfile({ now: '2026-12-01T00:00:00Z' })) };

function shelfItem(id) {
  return { id, format: 3, bytes: 5000 + id, reason: 'replaced', writerCode: 'safari-mac', shelvedAt: '2026-12-02T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z' };
}

function exportRpc({ items = [shelfItem(7)], v3 = async () => ({ data: V3_ROW, error: null }), shelfGet } = {}) {
  return {
    mythseal_backup_read: async () => ({ data: V1_ROW, error: null }),
    mythseal_backup_v3_read: v3,
    mythseal_shelf_list: async () => ({ data: { items, used: 5007, max: 8388608 }, error: null }),
    mythseal_shelf_get: shelfGet ?? (async ({ p_id }) => ({ data: { ...shelfItem(p_id), snapshot: { shelved: p_id } }, error: null })),
    mythseal_session_list: async () => ({ data: { sessions: [] }, error: null }),
  };
}

async function exportFor(h) {
  const res = await h.send('/api/v1/account/export', { cookie: h.cookie });
  return { status: res.status, body: await res.json() };
}

test('C7: the export holds each shelved journey\'s snapshot, not only its metadata', async () => {
  const h = createAccountHarness({ rpc: exportRpc({ items: [shelfItem(7), shelfItem(9)] }) });
  const { status, body } = await exportFor(h);
  assert.equal(status, 200);
  assert.deepEqual(body.shelf.map(item => [item.id, item.snapshot]), [[7, { shelved: 7 }], [9, { shelved: 9 }]]);
  assert.equal(body.shelf[0].writerCode, 'safari-mac');
  assert.deepEqual(h.rpcCalls('mythseal_shelf_get').map(call => call[2]), [{ p_id: 7 }, { p_id: 9 }]);
  assert.deepEqual(body.journeys['1'], V1_ROW);
  assert.deepEqual(body.journeys['3'], V3_ROW);
});

test('C7: with JOURNEY_V3_ENABLED off the export still reads and includes the v3 backup', async () => {
  const h = createAccountHarness({ env: { JOURNEY_V3_ENABLED: 'false' }, rpc: exportRpc() });
  const { status, body } = await exportFor(h);
  assert.equal(status, 200);
  assert.deepEqual(body.journeys['3'], V3_ROW);
});

test('C7: with V3 off and no v3 RPC deployed, the export answers with v3 null; with V3 on that is an error', async () => {
  const missing = async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 });
  const off = createAccountHarness({ env: { JOURNEY_V3_ENABLED: undefined }, rpc: exportRpc({ v3: missing }) });
  const offResult = await exportFor(off);
  assert.equal(offResult.status, 200);
  assert.equal(offResult.body.journeys['3'], null);

  const on = createAccountHarness({ rpc: exportRpc({ v3: missing }) });
  const onResult = await exportFor(on);
  assert.equal(onResult.status, 503);
  assert.equal(onResult.body.error.code, 'account_unavailable');

  // Any other v3 error fails the export even with V3 off: an export must not silently drop data.
  const flaky = createAccountHarness({ env: { JOURNEY_V3_ENABLED: 'false' }, rpc: exportRpc({ v3: async () => ({ data: null, error: { code: '57014', message: 'timeout' } }) }) });
  assert.equal((await exportFor(flaky)).status, 503);
});

test('C7: a copy that expired between list and get is left out; any other shelf read error fails the export', async () => {
  const gone = createAccountHarness({
    rpc: exportRpc({
      items: [shelfItem(7), shelfItem(8)],
      shelfGet: async ({ p_id }) => (p_id === 8
        ? { data: null, error: { code: 'PT404', message: 'Shelved copy not found' } }
        : { data: { ...shelfItem(p_id), snapshot: { shelved: p_id } }, error: null }),
    }),
  });
  const ok = await exportFor(gone);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.shelf.map(item => item.id), [7]);

  const broken = createAccountHarness({
    rpc: exportRpc({ shelfGet: async () => ({ data: null, error: { code: '57014', message: 'timeout' } }) }),
  });
  const failed = await exportFor(broken);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error.code, 'account_unavailable');
});

test('C7: past 32 shelved copies the rest keep their metadata, marked snapshotOmitted, within the subrequest budget', async () => {
  const items = Array.from({ length: 35 }, (_, index) => shelfItem(index + 1));
  const h = createAccountHarness({ rpc: exportRpc({ items }) });
  const { status, body } = await exportFor(h);
  assert.equal(status, 200);
  assert.equal(body.shelf.length, 35);
  assert.equal(body.shelf.filter(item => item.snapshot && !item.snapshotOmitted).length, 32);
  assert.deepEqual(body.shelf.slice(32).map(item => [item.id, item.snapshot, item.snapshotOmitted]), [[33, null, true], [34, null, true], [35, null, true]]);
  assert.equal(h.rpcCalls('mythseal_shelf_get').length, 32);
});
