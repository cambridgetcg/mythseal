/** 2026-10-15 review regressions. Actual app handlers with a small DOM/service adapter;
 * browser rendering and native history behavior require separate browser checks. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { appController, flush } from './support/app-controller.mjs';
import { createProfile, sellInstance, PROFILE_KEY } from '../progression.mjs';
import { mintInstance, setInstanceXP, saveInstanceDeck, getActiveDeck } from '../collection.mjs';
import { createSnapshot, fingerprintProfile } from '../cloud-save.mjs';
import { RECOVERY_KEY, createProfileStore } from '../profile-store.mjs';
import { previewCommand, commitCommand } from '../local-commands.mjs';
import { profileDigest } from '../profile-fence.mjs';
import { importJourney, MAX_IMPORT_BYTES, exportText } from '../platform.mjs';
import { nearEnvelopeProfile } from './support/profile-envelope.mjs';

const now = new Date().toISOString();
const fresh = () => ({ ...createProfile({ now }), coins: 50000, dust: 5000 });
const journey = (cardId = 'qingxiao', options = {}) => mintInstance(fresh(), cardId, { now, ...options });
const file = (profile, name) => ({ name, size: Buffer.byteLength(JSON.stringify(profile)), text: async () => JSON.stringify(profile) });
function slowFile(value, name = 'A.json') {
  let release;
  return { file: { name, size: 100, text: () => new Promise(resolve => { release = resolve; }) },
    release: () => release(typeof value === 'string' ? value : JSON.stringify(value)) };
}

for (const mutation of ['card', 'print', 'level', 'xp', 'history']) {
  test(`F1 sale refuses a reused UID with changed ${mutation} after the click, under the writer lock`, async () => {
    const base = journey('wukong'), uid = base.instance.uid;
    const ui = appController(base.profile, { now });
    await ui.click('instance-sell', uid);
    assert.match(ui.markup(), /孫悟空/);
    const release = await ui.holdLock();
    const confirming = ui.click('confirm-instance-sell', uid);
    let next = structuredClone(base.profile);
    if (mutation === 'card') next = journey('qingxiao').profile;
    if (mutation === 'print') next.instances.at(-1).printId = 'wx01-005-aa1';
    if (mutation === 'level') next = setInstanceXP(next, uid, 80);
    if (mutation === 'xp') next = setInstanceXP(next, uid, 10);
    if (mutation === 'history') next.instances.at(-1).battles++;
    ui.replace(next); release(); await confirming;
    assert.deepEqual(ui.saved(), next, 'no sale and no coin change');
    assert.deepEqual(ui.writes, [], 'refusal makes no profile write');
    assert.equal(ui.markup(), '', 'stale dialog closes');
    assert.match(ui.toasts.at(-1), /資料已更新/);
  });
}

test('F1 unchanged sale still sells exactly the shown copy once', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-sell', base.instance.uid);
  await ui.click('confirm-instance-sell', base.instance.uid);
  assert.equal(ui.saved().merchantVault[0].instance.cardId, 'qingxiao');
  assert.equal(ui.saved().merchantVault[0].instance.uid, base.instance.uid);
  assert.equal(ui.writes.length, 1);
});

test('F1 closing a sale while it waits for the lock cancels that confirmation', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-sell', base.instance.uid);
  const release = await ui.holdLock(), pending = ui.click('confirm-instance-sell', base.instance.uid);
  await ui.click('close-modal'); release(); await pending;
  assert.deepEqual(ui.saved(), base.profile); assert.deepEqual(ui.writes, []);
});

test('F1 a quoted mutation refuses without Web Locks', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-sell', base.instance.uid); ui.evaluate('navigator.locks=null');
  await ui.click('confirm-instance-sell', base.instance.uid);
  assert.deepEqual(ui.saved(), base.profile); assert.deepEqual(ui.writes, []);
  assert.match(ui.toasts.at(-1), /新版瀏覽器/);
});

test('F1 deck save commits the clicked draft even if its editor changes while queued', async () => {
  const base = fresh(), ui = appController(base, { now });
  ui.evaluate('loadBagDeck(profile.activeDeckId)');
  const release = await ui.holdLock(), pending = ui.click('bag-save-deck');
  ui.evaluate("bagView.deckName='後來的草稿';bagView.draftInstanceIds.reverse()");
  release(); await pending;
  assert.deepEqual(ui.saved().deckSlots, base.deckSlots);
});

for (const action of ['bag-save-deck', 'buyback-instance']) {
  for (const recovery of [false, true]) test(`F1 ${action} stays bound to its screen after a modal-only read, recovery marker ${recovery ? 'visible' : 'delayed'}`, async () => {
    const old = journey(), replacement = journey('wukong');
    let before = old.profile, next = replacement.profile;
    if (action === 'buyback-instance') {
      before = sellInstance(before, old.instance.uid, now);
      next = sellInstance(next, replacement.instance.uid, now);
    } else next.deckSlots[0].name = '另一旅程牌組';
    const ui = appController(before, { now });
    if (action === 'bag-save-deck') ui.evaluate('loadBagDeck(profile.activeDeckId)');
    // The storage event is delayed: quests reads the new journey, without repainting
    // the old market row or deck editor underneath it.
    ui.replace(next, { recovery });
    await ui.click('quests'); await ui.click('close-modal');
    // An unrelated redraw must not rebind a draft created against the old journey.
    if (action === 'bag-save-deck' && !recovery) ui.evaluate('render()');
    await ui.click(action, old.instance.uid);
    assert.deepEqual(ui.saved(), next);
    assert.deepEqual(ui.writes, []);
    assert.match(ui.toasts.at(-1), /資料已更新/);
  });
}

for (const action of ['instance-lock', 'buyback-instance', 'confirm-delete-deck', 'set-leader', 'redeem-print']) {
  test(`F1 ${action} rejects its changed target while queued for the lock`, async () => {
    const base = journey('wukong', { printId: 'wx01-005-laa1' });
    let profile = base.profile, id = base.instance.uid;
    if (action === 'buyback-instance') profile = sellInstance(profile, id, now);
    if (action === 'confirm-delete-deck') {
      id = 'deck-2'; profile = saveInstanceDeck(profile, { slotId: id, name: '舊牌組', instanceIds: [...getActiveDeck(profile).instanceIds] });
    }
    if (action === 'redeem-print') { profile.wx01.seals = 100; id = 'wx01-005-aa1'; }
    const ui = appController(profile, { now });
    if (action === 'instance-lock' || action === 'set-leader') await ui.click('instance-inspect', id);
    if (action === 'confirm-delete-deck') await ui.click('bag-delete-deck', id);
    if (action === 'redeem-print') await ui.click('wx01-redeem', 'aa');
    const release = await ui.holdLock(), pending = ui.click(action, id);
    const next = structuredClone(profile); next.coins++;
    if (action === 'instance-lock') next.instances.at(-1).locked = true;
    if (action === 'buyback-instance') next.merchantVault[0].instance.xp++;
    if (action === 'set-leader') next.instances.at(-1).printId = 'wx01-005-aa1';
    if (action === 'redeem-print') next.wx01.seals++;
    if (action === 'confirm-delete-deck') next.deckSlots.find(slot => slot.id === id).name = '另一旅程牌組';
    ui.replace(next); release(); await pending;
    assert.deepEqual(ui.saved(), next); assert.deepEqual(ui.writes, []);
    assert.match(ui.toasts.at(-1), /資料已更新/);
  });
}

test('F1 a stale deck list cannot open a deletion confirmation for a reused slot', async () => {
  const base = fresh();
  const before = saveInstanceDeck(base, { slotId: 'deck-2', name: '舊牌組', instanceIds: [...getActiveDeck(base).instanceIds] });
  const next = structuredClone(before); next.deckSlots.find(slot => slot.id === 'deck-2').name = '另一旅程牌組';
  const ui = appController(before, { now });
  ui.replace(next); await ui.click('quests'); await ui.click('close-modal');
  await ui.click('bag-delete-deck', 'deck-2');
  assert.equal(ui.markup(), '', 'stale source is refused before a confirmation can rebind its slot');
  assert.deepEqual(ui.saved(), next); assert.deepEqual(ui.writes, []);
  assert.match(ui.toasts.at(-1), /資料已更新/);
  await ui.click('bag-delete-deck', 'deck-2');
  assert.match(ui.markup(), /另一旅程牌組/, 'the refreshed confirmation names the actual deck');
  await ui.click('confirm-delete-deck', 'deck-2');
  assert.equal(ui.saved().deckSlots.some(slot => slot.id === 'deck-2'), false);
  assert.equal(ui.writes.length, 1);
});

test('F1 cloud restore closes a sale opened while its read was pending', async () => {
  const base = journey(), next = journey('wukong'), ui = appController(base.profile, { now });
  await ui.click('instance-sell', base.instance.uid);
  // The actual shared restore and cloud wrapper; no network request.
  ui.set('__snapshot', createSnapshot(next.profile));
  await ui.evaluate(`restoreCloudJourney(__snapshot,fingerprintProfile(profile))`);
  assert.equal(ui.markup(), '');
  assert.equal(ui.saved().instances.at(-1).cardId, 'wukong');
});

for (const modal of ['sale', 'care', 'inheritance', 'deck', 'redeem', 'import']) {
  test(`F1 storage reload after restore invalidates the ${modal} view`, async () => {
    const base = journey(), ui = appController(base.profile, { now });
    if (modal === 'sale') await ui.click('instance-sell', base.instance.uid);
    if (modal === 'care') await ui.click('instance-inspect', base.instance.uid);
    if (modal === 'inheritance') await ui.click('instance-inherit', base.instance.uid);
    if (modal === 'deck') await ui.click('bag-delete-deck', 'deck-1');
    if (modal === 'redeem') await ui.click('wx01-redeem', 'aa');
    if (modal === 'import') await ui.click('import-save');
    assert.notEqual(ui.markup(), '');
    ui.replace(journey('wukong').profile, { recovery: true }); ui.storageEvent();
    assert.equal(ui.markup(), ''); assert.deepEqual(ui.writes, []);
  });
}

test('F1 a completed identical-copy restore notification cancels the queued care quote', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-inspect', base.instance.uid);
  const release = await ui.holdLock(), pending = ui.click('instance-upgrade', base.instance.uid);
  ui.replace(base.profile, { recovery: true });
  ui.broadcast({ type: 'journey-replaced', notice: profileDigest(ui.data.get(RECOVERY_KEY)) });
  release(); await pending;
  assert.deepEqual(ui.saved(), base.profile); assert.deepEqual(ui.writes, []);
  assert.equal(ui.markup(), ''); assert.match(ui.toasts.at(-1), /資料已更新/);
});

test('F1 a recovery-only storage event preserves the passport and deck draft', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  ui.evaluate('loadBagDeck(profile.activeDeckId)');
  await ui.click('instance-inspect', base.instance.uid);
  ui.replace(base.profile, { recovery: true }); ui.storageEvent(RECOVERY_KEY);
  assert.match(ui.markup(), /instance-modal/);
  assert.notEqual(ui.evaluate('passportQuote'), null);
  assert.equal(ui.evaluate('bagView.draftInstanceIds.length'), 8);
  assert.deepEqual(ui.writes, []);
});

test('F1 ordinary cross-tab care upgrade still reports its existing receipt without charging twice', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-inspect', base.instance.uid);
  const store = createProfileStore({ storage: { getItem: key => ui.data.get(key) ?? null, setItem: (key, value) => ui.data.set(key, value) }, now: () => now });
  const result = await commitCommand(previewCommand(base.profile, { type: 'care.upgrade', uid: base.instance.uid }).request,
    { store, lock: callback => callback(), now: () => now });
  assert.equal(result.status, 'committed');
  const after = ui.data.get(PROFILE_KEY); ui.storageEvent();
  assert.notEqual(ui.markup(), '', 'ordinary command update keeps the receipt path available');
  await ui.click('instance-upgrade', base.instance.uid);
  assert.equal(ui.data.get(PROFILE_KEY), after); assert.deepEqual(ui.writes, []);
  assert.match(ui.toasts.at(-1), /早已入帳/);
});

for (const action of ['instance-upgrade', 'confirm-instance-sell']) {
  test(`F1 ${action} completion does not reopen or close a newer dialog after its write`, async () => {
    const base = journey(), ui = appController(base.profile, { now });
    await ui.click(action === 'instance-upgrade' ? 'instance-inspect' : 'instance-sell', base.instance.uid);
    const gate = ui.holdSettle(), pending = ui.click(action, base.instance.uid);
    await gate.ready;
    assert.equal(ui.writes.length, 1, 'the accepted write has already happened');
    await ui.click('close-modal'); await ui.click('rules');
    const newer = ui.markup(); gate.release(); await pending;
    assert.equal(ui.markup(), newer, 'completion leaves the newer dialog alone');
    assert.equal(ui.writes.length, 1);
  });
}

for (const path of ['repick', 'close', 'cancel', 'invalid']) {
  test(`F5 late ${path === 'invalid' ? 'invalid ' : ''}A cannot replace or close B after ${path}`, async () => {
    const initial = fresh(), a = slowFile(path === 'invalid' ? '{bad' : { ...fresh(), coins: 1000 });
    const b = { ...fresh(), coins: 9000 }, ui = appController(initial, { now });
    await ui.click('import-save'); await ui.choose(a.file);
    if (path === 'close') await ui.click('close-modal');
    if (path === 'cancel') ui.cancelPicker();
    await ui.click('import-save'); await ui.choose(file(b, 'B.json'));
    assert.match(ui.markup(), /B\.json/);
    const confirmation = ui.markup(); a.release(); await flush();
    assert.equal(ui.markup(), confirmation, 'B stays exactly as reviewed');
    assert.equal(ui.toasts.length, 0, 'stale refusal does not toast');
    await ui.click('import-confirm'); await flush();
    assert.equal(ui.saved().coins, 9000, 'only B is imported');
    assert.equal(ui.markup(), '');
  });
}

test('F5 closing a pending pick opens nothing when its file arrives', async () => {
  const a = slowFile(fresh()), ui = appController(fresh(), { now });
  await ui.click('import-save'); await ui.choose(a.file); await ui.click('close-modal');
  a.release(); await flush(); assert.equal(ui.markup(), ''); assert.deepEqual(ui.writes, []);
});

test('F2 recovery download round-trips a near-envelope journey through the actual app action', async () => {
  const large = nearEnvelopeProfile(fresh(), { headroom: 40 });
  assert.ok(Buffer.byteLength(JSON.stringify(large, null, 2)) > MAX_IMPORT_BYTES);
  const ui = appController(fresh(), { now });
  ui.data.set(RECOVERY_KEY, JSON.stringify({ savedAt: now, snapshot: createSnapshot(large) }));
  await ui.click('export-recovery');
  const [{ blob, filename }] = ui.downloads;
  assert.equal(filename, '萬象契旅程-本機回復備份.json');
  assert.ok(blob.size <= MAX_IMPORT_BYTES, `recovery download is ${blob.size} bytes`);
  assert.equal(await blob.text(), exportText(large));
  const imported = await importJourney(blob, { now });
  assert.equal(imported.ok, true, imported.message);
  assert.equal(fingerprintProfile(imported.snapshot.profile), fingerprintProfile(large));
});
