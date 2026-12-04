import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  COSMETIC_STORAGE_KEY,
  loadCosmeticLoadout,
  saveCosmeticLoadout,
} from '../cultural-materials.mjs';
import { createSnapshot, validateSnapshot } from '../cloud-save.mjs';
import { mintInstance } from '../collection.mjs';
import { createProfile } from '../progression.mjs';
import { setActiveLocale } from '../i18n.mjs';
import { lobbyMarkup } from '../navigation-ui.mjs';
import {
  ACCOUNT_BROADCAST_CHANNEL,
  ACCOUNT_SESSION_LOCK_NAME,
  CANONICAL_NODE_IDS,
  loadUnifiedCosmetics,
  saveUnifiedCosmetics,
  mergeCanonicalPrints,
  mergeClearedNodes,
  recordCanonicalClear,
  withSharedAccountSessionLock,
  notifyJourneyReplaced,
} from '../stage/stage-bridge.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('Sanctuary lobbyMarkup renders localized relative doorway to stage.html across zh-Hant, en, and zh-Hans', () => {
  const profile = createProfile({ now: '2026-12-04T12:00:00Z' });
  const cardStub = () => '<div class="card"></div>';
  try {
    for (const [locale, expectedLabel] of [
      ['zh-Hant', '弈境星圖'],
      ['en', 'Stage Atlas'],
      ['zh-Hans', '弈境星图'],
    ]) {
      setActiveLocale(locale, { persist: false });
      const html = lobbyMarkup(profile, cardStub);
      assert.match(html, /id="sanctuary-stage-link"[^>]*href="stage\.html\?mode=map"/, `${locale}: relative href`);
      assert.ok(html.includes(expectedLabel), `${locale}: includes "${expectedLabel}"`);
      assert.doesNotMatch(html, /href="\/stage\.html/, `${locale}: no root-slash href`);
    }
  } finally {
    setActiveLocale('zh-Hant', { persist: false });
  }
});

test('Sanctuary <-> Stage cosmetics sync bidirectionally via mythseal_cosmetics_v1 and profile unlocks', () => {
  const storage = memoryStorage();
  const profile = createProfile({ now: '2026-12-04T12:00:00Z' });

  // 1. Sanctuary chooses Xuan Paper + Westward Sleeve -> Stage boots with the exact same loadout.
  saveCosmeticLoadout({ playmat: 'scroll', sleeve: 'westward-scroll', syncWithDeck: true }, storage);
  const fromSanctuary = loadUnifiedCosmetics({ storage, profile });
  assert.equal(fromSanctuary.playmat, 'scroll');
  assert.equal(fromSanctuary.sleeve, 'westward-scroll');
  assert.equal(fromSanctuary.syncWithDeck, true);
  assert.equal(fromSanctuary.ownedMats.has('obsidian'), true);
  assert.equal(fromSanctuary.ownedMats.has('vermilion'), false);

  // 2. Clearing Fire Mountain in profile unlocks vermilion playmat & fire-phoenix sleeve automatically.
  const fmProfile = structuredClone(profile);
  fmProfile.activities = { 'fire-mountain': { clears: 1, bestClearStage: 3 } };
  const unlocked = loadUnifiedCosmetics({ storage, profile: fmProfile });
  assert.equal(unlocked.ownedMats.has('vermilion'), true);
  assert.equal(unlocked.ownedSleeves.has('fire-phoenix'), true);

  // 3. Stage switches Playmat & Sleeve -> saved to canonical key and emits mythseal:cosmetics-changed.
  const events = [];
  const fakeWindow = { dispatchEvent: (evt) => events.push(evt) };
  saveUnifiedCosmetics({ playmat: 'jade', sleeve: 'fire-phoenix', syncWithDeck: false }, { storage, win: fakeWindow });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'mythseal:cosmetics-changed');
  assert.deepEqual(loadCosmeticLoadout(storage), {
    playmat: 'jade',
    sleeve: 'fire-phoenix',
    syncWithDeck: false,
  });
  assert.ok(storage.getItem(COSMETIC_STORAGE_KEY).includes('"jade"'));
});

test('canonical v5 profile prints and campaign clears unify cleanly without breaking cloud-save validation', () => {
  let profile = createProfile({ now: '2026-12-04T12:00:00Z' });
  profile = mintInstance(profile, 'wukong', { printId: 'wx01-005-ink1', source: 'pack:wx01', now: '2026-12-04T12:01:00Z' }).profile;

  const prints = mergeCanonicalPrints(profile, [
    { cardId: 'baigu', printId: 'wx01-009-laa1', treatment: 'leader', count: 2 },
  ]);
  assert.equal(prints.get('wx01-005-ink1')?.treatment, 'ink');
  assert.equal(prints.get('wx01-005-ink1')?.count, 1);
  assert.equal(prints.get('wx01-009-laa1')?.count, 2);

  // Canonical node clear updates profile.cleared and still passes strict v3 snapshot validation.
  assert.ok(CANONICAL_NODE_IDS.has('mist-gate'));
  assert.equal(CANONICAL_NODE_IDS.has('west-huaguo'), false);
  const afterCanonical = recordCanonicalClear(profile, 'mist-gate');
  assert.ok(afterCanonical.cleared.includes('mist-gate'));
  const snap = createSnapshot(afterCanonical);
  assert.doesNotThrow(() => validateSnapshot(snap, { version: 3 }));

  // Non-canonical Stage Atlas encounter IDs never pollute canonical profile.cleared.
  const afterAtlasOnly = recordCanonicalClear(afterCanonical, 'west-huaguo');
  assert.equal(afterAtlasOnly, afterCanonical);

  const merged = mergeClearedNodes(afterCanonical, ['west-huaguo', 'dream-daiyu']);
  assert.equal(merged.has('mist-gate'), true);
  assert.equal(merged.has('west-huaguo'), true);
  assert.equal(merged.has('dream-daiyu'), true);
});

test('withSharedAccountSessionLock shares the exact account-client.mjs lock name and serializes FIFO', async () => {
  const accountClientSrc = read('account-client.mjs');
  assert.ok(
    accountClientSrc.includes(`'${ACCOUNT_SESSION_LOCK_NAME}'`),
    'stage-bridge uses the exact same Web Lock name as account-client.mjs',
  );

  // 1. Web Locks FIFO path
  const order = [];
  let lockNameSeen = null;
  let chain = Promise.resolve();
  const fakeLocks = {
    request(name, _opts, fn) {
      lockNameSeen = name;
      const next = chain.then(() => fn());
      chain = next.catch(() => {});
      return next;
    },
  };
  await Promise.all([
    withSharedAccountSessionLock(async () => {
      order.push('enter-1');
      await new Promise((r) => setTimeout(r, 15));
      order.push('exit-1');
    }, { locks: fakeLocks, nativeBridge: null }),
    withSharedAccountSessionLock(async () => {
      order.push('enter-2');
      order.push('exit-2');
    }, { locks: fakeLocks, nativeBridge: null }),
  ]);
  assert.equal(lockNameSeen, ACCOUNT_SESSION_LOCK_NAME);
  assert.deepEqual(order, ['enter-1', 'exit-1', 'enter-2', 'exit-2']);

  // 2. Native bridge lock preference path
  let usedNative = false;
  await withSharedAccountSessionLock(async () => 'ok', {
    locks: fakeLocks,
    nativeBridge: { withSessionLock: (fn) => { usedNative = true; return fn(); } },
  });
  assert.equal(usedNative, true);

  // 3. Aborted signal rejects cleanly without running operation
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    withSharedAccountSessionLock(() => 'never', { signal: ac.signal, locks: null, nativeBridge: null }),
    { name: 'AbortError' },
  );
});

test('notifyJourneyReplaced broadcasts on web and stays silent in native shells', () => {
  const storage = memoryStorage();
  const sent = [];
  class FakeChannel {
    constructor(name) { this.name = name; }
    postMessage(msg) { sent.push({ channel: this.name, msg }); }
    close() {}
  }

  assert.equal(notifyJourneyReplaced(storage, { nativeShell: false, BroadcastChannelCtor: FakeChannel }), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].channel, ACCOUNT_BROADCAST_CHANNEL);
  assert.equal(sent[0].msg.type, 'journey-replaced');

  assert.equal(notifyJourneyReplaced(storage, { nativeShell: true, BroadcastChannelCtor: FakeChannel }), false);
  assert.equal(sent.length, 1);
});

test('stage/arena-stage.mjs wires WebGL context loss/restore, storage sync, and pagehide teardown', () => {
  const src = read('stage/arena-stage.mjs');
  assert.match(src, /webglcontextlost/);
  assert.match(src, /webglcontextrestored/);
  assert.match(src, /window\.addEventListener\('pagehide'/);
  assert.match(src, /window\.addEventListener\('storage'/);
  assert.match(src, /destroy\(\)\s*\{/);
  assert.match(src, /this\.withSessionLock\s*=\s*withSharedAccountSessionLock/);
});
