/** Round 2: controller equivalents of Claude's four browser regressions, plus
 * focused entity/replacement boundaries. DOM geometry and real browser scheduling
 * remain the responsibility of the unchanged browser smokes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { appController } from './support/app-controller.mjs';
import { createProfile, NODES, beginBattle, abandonBattle, startActivity, finishBattle, sellInstance, buybackInstance } from '../progression.mjs';
import { mintInstance, getActiveDeck, saveInstanceDeck } from '../collection.mjs';
import { BATTLE_KEY, RECOVERY_KEY } from '../profile-store.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { profileDigest } from '../profile-fence.mjs';

const now = new Date().toISOString();
const fresh = () => ({ ...createProfile({ now }), coins: 50000, dust: 5000 });
const journey = () => mintInstance(fresh(), 'qingxiao', { now });

test('R2 journey: another tab restarting an encounter keeps the existing refusal dialog', async () => {
  const first = beginBattle(fresh(), { kind: 'practice', now }), ui = appController(first.profile, { now });
  ui.set('__encounter', first.encounter);
  ui.evaluate("screen='battle';match={status:'playing'};encounter=__encounter");
  await ui.click('battle-menu');
  assert.match(ui.markup(), /abandon-navigate/);
  const second = beginBattle(abandonBattle(first.profile, now), { kind: 'practice', now });
  const snapshot = JSON.stringify({ encounter: second.encounter, match: { status: 'playing' } });
  ui.replace(second.profile); ui.data.set(BATTLE_KEY, snapshot); ui.storageEvent();
  assert.match(ui.markup(), /abandon-navigate/, 'ordinary encounter writes leave its guarded dialog open');
  await ui.click('abandon-navigate', 'home', { encounter: first.encounter.id });
  assert.match(ui.toasts.at(-1), /這局已在另一頁改變/);
  assert.deepEqual(ui.saved(), second.profile);
  assert.equal(ui.data.get(BATTLE_KEY), snapshot);
  assert.deepEqual(ui.writes, []);
});

test('R2 commands: a quota refusal with a recovery-only write leaves the card page open', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-inspect', base.instance.uid);
  ui.data.set(RECOVERY_KEY, JSON.stringify({ savedAt: now, snapshot: createSnapshot({ ...fresh(), coins: 777 }) }));
  ui.evaluate("profileFence.write=async()=>{throw Object.assign(Error('synthetic quota'),{name:'QuotaExceededError'});}");
  await ui.click('instance-upgrade', base.instance.uid);
  assert.match(ui.toasts.at(-1), /儲存空間不足/);
  assert.deepEqual(ui.saved(), base.profile); assert.deepEqual(ui.writes, []);
  assert.match(ui.markup(), /modal-close/, 'the player can close or retry the passport');
});

test('R2 navigation: keep-and-leave permits editing the retained deck draft', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  ui.evaluate('loadBagDeck(profile.activeDeckId)');
  // The editor predates battle creation. Keep-and-leave itself only saves the
  // battle snapshot and navigates; it does not rewrite the deck or its copies.
  await ui.evaluate("(async()=>{const started=await transact(p=>beginBattle(p,{kind:'practice'}));encounter=started.encounter;match={status:'playing'};screen='battle';})()");
  const started = ui.saved();
  await ui.click('battle-menu'); await ui.click('navigate-confirm', 'home');
  const snapshot = ui.data.get(BATTLE_KEY);
  await ui.click('lobby-deck'); await ui.click('bag-pick-instance', base.instance.uid); await ui.click('bag-save-deck');
  assert.ok(getActiveDeck(ui.saved()).instanceIds.includes(base.instance.uid), ui.toasts.at(-1));
  assert.deepEqual(ui.saved().pending, started.pending);
  assert.equal(ui.data.get(BATTLE_KEY), snapshot);
});

test('R2 codex: an ordinary acquisition repaints the open uncollected detail', async () => {
  const base = fresh(), ui = appController(base, { now });
  ui.evaluate("screen='collection';render=()=>refreshOverlay()");
  await ui.click('inspect', 'baigu');
  assert.match(ui.markup(), /codex-detail is-uncollected/);
  const next = mintInstance(base, 'baigu', { now }).profile;
  ui.replace(next); ui.storageEvent();
  assert.match(ui.markup(), /modal codex-detail"/);
  assert.doesNotMatch(ui.markup(), /is-uncollected/);
  assert.deepEqual(ui.saved(), next); assert.deepEqual(ui.writes, []);
});

for (const action of ['confirm-instance-sell', 'instance-lock', 'buyback-instance', 'set-leader', 'redeem-print', 'confirm-delete-deck']) {
  test(`R2 ${action}: an unrelated coin write does not invalidate its target`, async () => {
    const minted = mintInstance(fresh(), 'wukong', { printId: 'wx01-005-laa1', now });
    let before = minted.profile, id = minted.instance.uid;
    if (action === 'buyback-instance') before = sellInstance(before, id, now);
    if (action === 'redeem-print') { before.wx01.seals = 100; id = 'wx01-005-aa1'; }
    if (action === 'confirm-delete-deck') { id = 'deck-2'; before = saveInstanceDeck(before, { slotId: id, name: '另一組', instanceIds: [...getActiveDeck(before).instanceIds] }); }
    const ui = appController(before, { now });
    if (action === 'confirm-instance-sell') await ui.click('instance-sell', id);
    if (['instance-lock','set-leader'].includes(action)) await ui.click('instance-inspect', id);
    if (action === 'redeem-print') await ui.click('wx01-redeem', 'aa');
    if (action === 'confirm-delete-deck') await ui.click('bag-delete-deck', id);
    const previousModal = ui.markup(), release = await ui.holdLock(), pending = ui.click(action, id);
    ui.replace({ ...before, coins: before.coins + 7 }); ui.storageEvent();
    assert.equal(ui.markup(), previousModal, 'the unrelated write keeps the displayed confirmation');
    release(); await pending;
    assert.equal(ui.writes.length, 1, ui.toasts.at(-1));
    assert.doesNotMatch(ui.toasts.at(-1) || '', /資料已更新/);
  });
}

test('R2 normal sale and buyback moves never signal a journey replacement', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('rules'); const shown = ui.markup();
  const sold = sellInstance(base.profile, base.instance.uid, now);
  ui.replace(sold); ui.storageEvent(); assert.equal(ui.markup(), shown);
  ui.replace(buybackInstance(sold, base.instance.uid, now)); ui.storageEvent();
  assert.equal(ui.markup(), shown); assert.deepEqual(ui.writes, []);
});

test('R2 restore notices reach guest tabs and a delayed duplicate preserves a fresh view', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  await ui.click('instance-sell', base.instance.uid);
  const next = mintInstance(fresh(), 'wukong', { now }).profile;
  ui.replace(next, { recovery: true }); ui.storageEvent();
  assert.equal(ui.markup(), '');
  await ui.click('instance-inspect', base.instance.uid); const shown = ui.markup();
  ui.broadcast({ type: 'journey-replaced', notice: profileDigest(ui.data.get(RECOVERY_KEY)) });
  assert.equal(ui.markup(), shown, 'storage already retired the old journey');
  ui.replace(next, { recovery: true });
  ui.data.set(RECOVERY_KEY, JSON.stringify({ savedAt: now + '-next', snapshot: createSnapshot(next) }));
  ui.broadcast({ type: 'journey-replaced', notice: profileDigest(ui.data.get(RECOVERY_KEY)) });
  assert.equal(ui.markup(), '', 'a new completed restore retires even an identical-copy view');
  assert.deepEqual(ui.writes, []);
});

test('R2 a delayed recovery record and restore notice do not dismiss an already refreshed passport', async () => {
  const base = journey(), next = mintInstance(fresh(), 'wukong', { now }).profile;
  // Obtain a real completion notice from the shared restore, with no account IO.
  const restorer = appController(base.profile, { now });
  restorer.set('__snapshot', createSnapshot(next));
  await restorer.evaluate('restoreCloudJourney(__snapshot,fingerprintProfile(profile))');
  const notice = restorer.broadcasts.at(-1);
  const ui = appController(base.profile, { now });
  await ui.click('instance-sell', base.instance.uid);
  ui.replace(next); ui.storageEvent();
  assert.equal(ui.markup(), '');
  await ui.click('instance-inspect', base.instance.uid); const shown = ui.markup();
  ui.data.set(RECOVERY_KEY, restorer.data.get(RECOVERY_KEY)); ui.storageEvent(RECOVERY_KEY);
  ui.broadcast(notice);
  assert.equal(ui.markup(), shown, 'the same restore was already observed through its remapped copy');
  ui.broadcast(notice); assert.equal(ui.markup(), shown);
  assert.deepEqual(ui.writes, []);
});

test('R2 successful restores retain the live quests panel and notify other tabs', async () => {
  const base = journey(), ui = appController(base.profile, { now });
  ui.evaluate("render=()=>{if(typeof bindScreenProfile==='function')bindScreenProfile();refreshOverlay();}");
  await ui.click('quests');
  ui.set('__snapshot', createSnapshot({ ...base.profile, coins: 1234 }));
  await ui.evaluate('restoreCloudJourney(__snapshot,fingerprintProfile(profile))');
  assert.match(ui.markup(), /quest-scroll/);
  assert.equal(ui.saved().coins, 1234);
  assert.equal(ui.broadcasts.at(-1)?.type, 'journey-replaced');
});

test('R2 inheritance: a locked donor clears selection in the existing panel', async () => {
  const base = journey(), target = getActiveDeck(base.profile).instanceIds[0], ui = appController(base.profile, { now });
  ui.evaluate("render=()=>{if(typeof bindScreenProfile==='function')bindScreenProfile();refreshOverlay();}");
  await ui.click('instance-inherit', target); await ui.click('inherit-pick', base.instance.uid); await ui.click('inherit-review');
  assert.match(ui.markup(), /data-action="inherit-confirm"/);
  const next = structuredClone(base.profile); next.instances.at(-1).locked = true;
  ui.replace(next); ui.storageEvent();
  assert.match(ui.markup(), /inheritance-notice/);
  assert.match(ui.markup(), /inheritance-panel/);
  assert.doesNotMatch(ui.markup(), /data-action="inherit-confirm"/);
  assert.match(ui.markup(), /data-action="inherit-review" disabled/);
  assert.match(ui.markup(), new RegExp(`data-action="inherit-pick" data-id="${base.instance.uid}"[^>]*disabled`));
  assert.deepEqual(ui.saved(), next); assert.deepEqual(ui.writes, []);
});

test('R2 inheritance: closing a queued confirmation keeps the existing cancellation message', async () => {
  const base = journey(), target = getActiveDeck(base.profile).instanceIds[0], ui = appController(base.profile, { now });
  await ui.click('instance-inherit', target); await ui.click('inherit-pick', base.instance.uid); await ui.click('inherit-review');
  const release = await ui.holdLock(), pending = ui.click('inherit-confirm');
  await ui.click('close-modal'); release(); await pending;
  assert.match(ui.toasts.at(-1), /傳承已取消/);
  assert.equal(ui.markup(), ''); assert.deepEqual(ui.saved(), base.profile); assert.deepEqual(ui.writes, []);
});

test('R2 preparation: a queued start refuses a changed displayed deck before storage events', async () => {
  const base = fresh(), ui = appController(base, { now });
  ui.evaluate("enterStartedBattle=()=>{};prepareEncounter('practice')");
  const release = await ui.holdLock(), pending = ui.click('confirm-start');
  const next = structuredClone(base); next.deckSlots[0].instanceIds.reverse();
  // Use the normal deck rule to keep the derived fields consistent.
  const updated = saveInstanceDeck(base, { slotId: base.activeDeckId, name: next.deckSlots[0].name, instanceIds: next.deckSlots[0].instanceIds });
  ui.replace(updated); release(); await pending;
  assert.match(ui.toasts.at(-1), /資料已更新/);
  assert.deepEqual(ui.saved(), updated); assert.deepEqual(ui.writes, []);
});

test('R2 activity supply uses the frozen run while an unrelated active deck changes', async () => {
  const first = startActivity({ ...fresh(), cleared: ['mist-gate'] }, { now, rng: () => 0.1 });
  const before = finishBattle(first.profile, { encounterId: first.encounter.id, winner: 'player', playedCardIds: [], finalResources: { hp: 8, pills: 8 }, now }).profile;
  const ui = appController(before, { now });
  ui.evaluate('enterStartedBattle=()=>{};openActivity()');
  const run = before.expansion.fireMountain.run, release = await ui.holdLock();
  const pending = ui.evaluate(`launchActivity({supply:'life',expectedRunId:'${run.id}',expectedStage:${run.stage}})`);
  const updated = saveInstanceDeck(before, { slotId: before.activeDeckId, name: '下程用的牌組', instanceIds: [...getActiveDeck(before).instanceIds].reverse() });
  ui.replace(updated); release(); await pending;
  assert.equal(ui.writes.length, 1, ui.toasts.at(-1));
  assert.equal(ui.saved().expansion.fireMountain.run.stage, run.stage + 1);
  assert.deepEqual(ui.saved().pending.instanceIds, run.instanceIds);
  assert.deepEqual(ui.saved().deckSlots, updated.deckSlots);
});

test('R2 expansion-rewards refresh keeps modalProfile active so ticket-open and BASE grants open the receipt', async () => {
  let base = fresh();
  base.cleared = NODES.filter(node => !node.campaign).map(node => node.id);
  const won = beginBattle(base, { kind: 'expedition', nodeId: 'echo-1-1', rng: () => 0.23, now });
  base = finishBattle(won.profile, { encounterId: won.encounter.id, winner: 'player', finalResources: { hp: 12, pills: 12 }, now }).profile;
  base.expansion.tickets = 2;
  for (const [action, id, kind] of [['ticket-open', undefined, 'ticket'], ['expansion-claim', 'campaign:echo-1-1:base', 'reward']]) {
    const ui = appController(structuredClone(base), { now });
    ui.evaluate("render=()=>{if(typeof bindScreenProfile==='function')bindScreenProfile();refreshOverlay();}");
    await ui.click('expansion-rewards');
    assert.match(ui.markup(), /expansion-rewards-panel/);
    await ui.click(action, id);
    assert.equal(ui.saved().wx01.receipt?.kind, kind);
    assert.match(ui.markup(), /class="pack-opening"/, `${action} must open the pack receipt after refreshOverlay()`);
  }
});
