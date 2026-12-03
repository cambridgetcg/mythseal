import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DESTINATION_ORDER,
  CARDS_TAB_ORDER,
  destinationSlot,
  resolveNavigationMotion,
  dockSignals,
  gameDockMarkup,
} from '../navigation-ui.mjs';
import { createProfile, claimLogin } from '../progression.mjs';
import { getWorld } from '../stories.mjs';
import { createExperienceController } from '../experience.mjs';

test('destinationSlot preserves the 5-tab dock order and maps aliases cleanly', () => {
  assert.deepEqual([...DESTINATION_ORDER], ['home', 'world', 'arena', 'bag', 'market']);
  assert.deepEqual([...CARDS_TAB_ORDER], ['cards', 'decks', 'codex']);
  assert.equal(destinationSlot('home'), 'home');
  assert.equal(destinationSlot('collection'), 'bag');
  assert.equal(destinationSlot('account'), 'home');
  assert.equal(destinationSlot('battle'), null);
});

test('resolveNavigationMotion distinguishes lateral X-axis, sub-tabs, Battle Portal, and in-place re-renders', () => {
  assert.deepEqual(resolveNavigationMotion(null, 'home'), { kind: 'none', direction: 'none', fromIndex: -1, toIndex: 0 });
  assert.deepEqual(resolveNavigationMotion('home', 'world'), { kind: 'lateral', direction: 'forward', fromIndex: 0, toIndex: 1 });
  assert.deepEqual(resolveNavigationMotion('home', 'market'), { kind: 'lateral', direction: 'forward', fromIndex: 0, toIndex: 4 });
  assert.deepEqual(resolveNavigationMotion('market', 'arena'), { kind: 'lateral', direction: 'back', fromIndex: 4, toIndex: 2 });
  assert.deepEqual(resolveNavigationMotion('world', 'world'), { kind: 'none', direction: 'none', fromIndex: 1, toIndex: 1 });

  // Sub-tabs within 藏卡 (我的戰卡 / 三套牌組 / 萬象圖鑑)
  assert.deepEqual(resolveNavigationMotion('bag', 'bag', { fromCardsTab: 'cards', toCardsTab: 'decks' }),
    { kind: 'subtab', direction: 'forward', fromIndex: 3, toIndex: 3 });
  assert.deepEqual(resolveNavigationMotion('bag', 'collection', { fromCardsTab: 'decks', toCardsTab: 'codex' }),
    { kind: 'subtab', direction: 'forward', fromIndex: 3, toIndex: 3 });
  assert.deepEqual(resolveNavigationMotion('collection', 'bag', { fromCardsTab: 'codex', toCardsTab: 'cards' }),
    { kind: 'subtab', direction: 'back', fromIndex: 3, toIndex: 3 });
  assert.deepEqual(resolveNavigationMotion('bag', 'bag', { fromCardsTab: 'cards', toCardsTab: 'cards' }),
    { kind: 'none', direction: 'none', fromIndex: 3, toIndex: 3 });

  // Battle Portal threshold
  assert.deepEqual(resolveNavigationMotion('world', 'battle'), { kind: 'portal-in', direction: 'forward', fromIndex: 1, toIndex: -1 });
  assert.deepEqual(resolveNavigationMotion('battle', 'home'), { kind: 'portal-out', direction: 'back', fromIndex: -1, toIndex: 0 });
  assert.deepEqual(resolveNavigationMotion('battle', 'battle'), { kind: 'none', direction: 'none', fromIndex: -1, toIndex: -1 });
});

test('dockSignals reports only honest actionable states and gameDockMarkup renders gliding rail + constant structure', () => {
  const now = '2026-12-01T12:00:00.000Z';
  const fresh = createProfile({ now });
  assert.equal(dockSignals(fresh).home.active, true, 'unclaimed daily gift surfaces quiet home pip');
  assert.equal(dockSignals(fresh).home.reason, 'quests');
  assert.equal(dockSignals(fresh).market.active, false);

  const claimed = claimLogin(fresh, now);
  assert.equal(dockSignals(claimed).home.active, false, 'no nagging pip once rewards are claimed');

  const withPending = { ...claimed, pending: { id: 'enc-1', kind: 'expedition', nodeId: 'mist-gate' } };
  assert.equal(dockSignals(withPending).home.reason, 'pending');

  const westward = getWorld('westward');
  const storyDone = { ...claimed, cleared: [...westward.nodeIds], wx01: { ...claimed.wx01, storyClaimed: false } };
  assert.equal(dockSignals(storyDone).market.active, true);
  assert.equal(dockSignals(storyDone).market.reason, 'story-choice');

  const storyClaimed = { ...storyDone, wx01: { ...storyDone.wx01, storyClaimed: true } };
  assert.equal(dockSignals(storyClaimed).market.active, false);

  // Markup checks
  assert.equal(gameDockMarkup('battle', fresh), '');
  const onHome = gameDockMarkup('home', fresh);
  assert.match(onHome, /class="game-dock-rail"/);
  assert.match(onHome, /--dock-index:0/);
  assert.equal((onHome.match(/class="dock-pip"/g) || []).length, 5, 'constant pip node per button preserves patchMarkup identity');
  assert.doesNotMatch(onHome, /data-signal="quests"/, 'pip stays quiet when already on its own tab');

  const onWorld = gameDockMarkup('world', storyDone);
  assert.match(onWorld, /--dock-index:1/);
  assert.match(onWorld, /data-signal="story-choice"/, 'earned story AA pip shows quietly on market tab when away from market');
});

test('experience controller supports directional navStep/navTab, portal, and sheetOpen/sheetClose cues', async () => {
  const freqs = [];
  const vibrates = [];
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const win = {
    navigator: { userActivation: { isActive: true }, vibrate: ms => { vibrates.push(ms); return true; } },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    AudioContext: class {
      state = 'running'; currentTime = 0; destination = {};
      createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} }; }
      createBiquadFilter() { return { frequency: { value: 0 }, Q: { value: 0 }, connect() {}, disconnect() {} }; }
      createOscillator() {
        const pair = [];
        freqs.push(pair);
        return {
          type: 'sine',
          frequency: { setValueAtTime: v => pair.push(v), exponentialRampToValueAtTime: v => pair.push(v) },
          connect() {}, disconnect() {}, start() {}, stop() {},
        };
      }
      resume() { return Promise.resolve(); }
      suspend() { return Promise.resolve(); }
    },
  };
  const storage = { getItem: () => JSON.stringify({ sound: true, ambience: 0.35, effects: 0.6, motion: 'system', pace: 'normal' }), setItem() {} };
  const exp = createExperienceController({ storage, document: doc, window: win });
  await exp.unlockAudio();

  assert.equal(exp.cue('navStep', { direction: 'forward' }), true);
  assert.equal(exp.cue('navStep', { direction: 'back' }), true);
  assert.equal(exp.cue('navTab', { direction: 'forward' }), true);
  assert.equal(exp.cue('portal'), true);
  assert.equal(exp.cue('sheetOpen'), true);
  assert.equal(exp.cue('sheetClose'), true);

  // Forward navStep rises in pitch; back navStep descends
  assert.ok(freqs[0][1] > freqs[0][0], 'forward navStep rises');
  assert.ok(freqs[1][1] < freqs[1][0], 'back navStep descends');
  assert.equal(vibrates.length, 6, 'all 6 navigation cues trigger subtle haptics');
  exp.destroy();
});

test('lobby sanctuary, Mist Gate ferry-keeper portrait, and pack rarity attributes render cleanly', async () => {
  const { lobbyMarkup } = await import('../navigation-ui.mjs');
  const { mistGateArrivalMarkup, mistGateResultMarkup } = await import('../mist-gate-ui.mjs');
  const { packReceiptMarkup } = await import('../pack-ui.mjs');
  const profile = createProfile({ now: '2026-12-01T12:00:00.000Z' });
  const lobby = lobbyMarkup(profile, () => '<div class="card"></div>');
  assert.match(lobby, /assets\/derived\/display\/scenes\/sanctuary\.webp/);
  assert.match(lobby, /class="lobby-sanctuary-glow"/);
  const arrival = mistGateArrivalMarkup();
  assert.match(arrival, /assets\/derived\/display\/scenes\/ferry-keeper\.webp/);
  const result = mistGateResultMarkup({ outcome: 'win', firstClear: true, nextName: '青玉森庭' });
  assert.match(result, /assets\/derived\/display\/scenes\/ferry-keeper\.thumb\.webp/);
  const receipt = {
    id: 'rec-1', kind: 'pack', mode: 'ordinary', sealsEarned: 1,
    cards: [{ cardId: 'wukong', printId: 'wx01-005-base', rarity: 'epic', instanceId: 'card-000099' }],
  };
  const packHtml = packReceiptMarkup(receipt, () => '<div class="card"></div>');
  assert.match(packHtml, /data-rarity="epic"/);

  const { readFileSync } = await import('node:fs');
  const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /property="og:image" content="https:\/\/mythseal\.com\/assets\/derived\/display\/scenes\/key-art\.webp"/);
  assert.match(indexHtml, /name="twitter:card" content="summary_large_image"/);
  const appSrc = readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
  for (const asset of [
    'assets/derived/display/scenes/key-art.webp',
    'assets/derived/display/rules/cangfeng.webp',
    'assets/derived/display/rules/juesheng.webp',
    'assets/derived/display/rules/gongming.webp',
    'assets/derived/display/rules/poju.webp',
  ]) {
    assert.ok(appSrc.includes(asset), `rulesModal wires ${asset}`);
  }
});
