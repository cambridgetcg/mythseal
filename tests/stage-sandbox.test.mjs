// The Stage is a sandbox (docs/GAME-DESIGN-V070.md §12: Decision 2 (a), 19 (a) and 30 (b),
// decided by the owner on 2026-12-09). /stage.html may read the player's journey, but every
// write goes to one Stage-only key; the classic rules are the duel's default; and the Stage's
// text presents 執令者 as the player, with 執卷人 as the Stage's chronicler-guide.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { RULES, createMatch, getCard } from '../engine.mjs';
import { PROFILE_KEY, createProfile } from '../progression.mjs';
import { BATTLE_KEY, RECOVERY_KEY } from '../profile-store.mjs';
import { LOCALE_KEY, initLocale, setActiveLocale, localesFor, localeOptions, LOCALE_SCOPE } from '../i18n.mjs';
import { OATH_STORAGE_KEY } from '../story-journey.mjs';
import { COSMETIC_STORAGE_KEY } from '../cultural-materials.mjs';
import { GUIDE_KEY } from '../first-visit.mjs';
import { EXPERIENCE_KEY } from '../experience.mjs';
import { PUBLIC_FILES, localReferences } from '../tools/build.mjs';
import { defaultPrintId as defaultPrint } from '../printing-catalogue.mjs';
import {
  SANDBOX_KEY, JOURNEY_READ_KEYS, STAGE_RULESETS, DEFAULT_RULESET, STAGE_PRACTICE_COINS,
  readOnlyStorage, readJourney, openSandboxStore, createSandbox, normalizeSandbox,
  recordPractice, recordPull, setSandboxDeck, setSandboxRuleset, setSandboxChronicler, setSandboxLocale,
  ownedCount, sandboxCopies, stageDeckIds, stagePrintMap, resolveRuleset, applyRuleset, rulesetDrip,
  stageDevMode, browserStorage, encounterUnlocks, ownedStageCosmetics, STAGE_LOCALES, nextStageLocale,
} from '../stage/sandbox.mjs';
import {
  PALETTE_ORDER, PALETTE_CATALOG_ORDER, SLEEVE_ORDER, SLEEVE_CATALOG_ORDER, STAGE_PALETTES, CARD_SLEEVES,
  DEFAULT_PALETTE, DEFAULT_SLEEVE, isCosmeticSetShipped,
} from '../stage/palettes.mjs';

const repository = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, repository), 'utf8');
const NOW = new Date('2026-12-09T12:00:00.000Z');

/** localStorage stand-in that records, and refuses, any write to a key other than SANDBOX_KEY. */
function guardedStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  const violations = [];
  const writes = [];
  const guard = (method, key) => {
    writes.push(`${method}:${key}`);
    if (key !== SANDBOX_KEY) {
      violations.push(`${method}:${key}`);
      throw new Error(`Stage wrote a real key: ${method} ${key}`);
    }
  };
  return {
    violations,
    writes,
    map,
    get length() { return map.size; },
    key(index) { return [...map.keys()][index] ?? null; },
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { guard('setItem', key); map.set(key, String(value)); },
    removeItem(key) { guard('removeItem', key); map.delete(key); },
    clear() { guard('clear', '*'); map.clear(); },
  };
}

function realJourney() {
  const profile = createProfile({ now: NOW });
  profile.coins = 4321;
  profile.xp = 777;
  profile.stats = { played: 9, won: 4 };
  return profile;
}

/** Every key the Sanctuary or the account layer keeps in localStorage that a Stage might touch. */
function seededRealKeys(profile = realJourney()) {
  return {
    [PROFILE_KEY]: JSON.stringify(profile),
    'shanhai.profile.v4': '{"legacy":true}',
    [BATTLE_KEY]: '{"battle":"in progress"}',
    [RECOVERY_KEY]: '{"recovery":true}',
    [LOCALE_KEY]: 'zh-Hant',
    [OATH_STORAGE_KEY]: 'poju',
    [COSMETIC_STORAGE_KEY]: '{"mat":"core"}',
    [GUIDE_KEY]: '{"seen":true}',
    [EXPERIENCE_KEY]: '{"motion":"reduced"}',
    'shanhai.deck.v1': '[]',
    'shanhai.stats.v1': '{}',
    // The Stage's own pre-sandbox keys: left as they are, never written again.
    'mythseal-stage-progress-v1': '{"coins":600,"cleared":["mist-gate"]}',
    'shanhai.stage.chronicler.v1': 'piying',
  };
}

const ENCOUNTER = Object.freeze({ id: 'ember-pass', rewardCoins: 155, matKey: 'vermilion', sleeveKey: 'fire-phoenix' });

test('every Stage write path touches only the sandbox key; the journey and all real keys stay byte-identical', () => {
  const seed = seededRealKeys();
  const storage = guardedStorage(seed);

  const journey = readJourney(storage, { now: NOW });
  assert.equal(journey.source, PROFILE_KEY);
  const store = openSandboxStore(storage);
  let sandbox = store.load();

  // Practice matches: a cleared encounter with first-clear cosmetics, a loss, a free practice win.
  sandbox = recordPractice(sandbox, { winner: 'player', encounter: ENCOUNTER }).state;
  store.save(sandbox);
  sandbox = recordPractice(sandbox, { winner: 'opponent', encounter: ENCOUNTER }).state;
  store.save(sandbox);
  sandbox = recordPractice(sandbox, { winner: 'player' }).state;
  store.save(sandbox);

  // Pack pulls, a deck edit, the lab ruleset, the guide's form and the language.
  for (const [cardId, printId] of [['wukong', 'wx01-005-ink1'], ['guanyin', 'wx01-003-aa1'], ['wukong', 'wx01-005-ink1']]) {
    sandbox = recordPull(sandbox, { cardId, printId }).state;
    store.save(sandbox);
  }
  sandbox = setSandboxDeck(sandbox, journey.profile, stageDeckIds(journey.profile, sandbox));
  store.save(sandbox);
  sandbox = setSandboxRuleset(sandbox, 'lab');
  store.save(sandbox);
  sandbox = setSandboxChronicler(sandbox, 'crane');
  store.save(sandbox);
  sandbox = setSandboxLocale(sandbox, 'en');
  store.save(sandbox);

  // The Stage hands i18n the read-only view, so even a persisting locale change writes nothing.
  const view = readOnlyStorage(storage);
  initLocale({ window: { location: { search: '' } }, document: null, storage: view });
  setActiveLocale('zh-Hans', { storage: view, persist: true });
  setActiveLocale('zh-Hant', { storage: null, persist: false });

  assert.deepEqual(store.load(), normalizeSandbox(sandbox), 'the sandbox round-trips through its own key');
  store.reset();

  assert.deepEqual(storage.violations, [], 'no write to any real key');
  assert.ok(storage.writes.length > 0, 'the sandbox did record something');
  assert.ok(storage.writes.every((entry) => entry.endsWith(`:${SANDBOX_KEY}`)), storage.writes.join(', '));
  for (const [key, value] of Object.entries(seed)) {
    assert.equal(storage.getItem(key), value, `${key} is unchanged`);
  }
  assert.equal(storage.getItem(SANDBOX_KEY), null, 'reset removes only the sandbox record');
});

test('the sandbox key is the Stage\'s own: outside the shanhai.* journey namespace and the cosmetics key', () => {
  assert.equal(SANDBOX_KEY, 'mythseal-stage-sandbox-v1');
  assert.ok(!SANDBOX_KEY.startsWith('shanhai.'));
  for (const real of [PROFILE_KEY, BATTLE_KEY, RECOVERY_KEY, LOCALE_KEY, OATH_STORAGE_KEY, COSMETIC_STORAGE_KEY, GUIDE_KEY, EXPERIENCE_KEY, ...JOURNEY_READ_KEYS]) {
    assert.notEqual(SANDBOX_KEY, real);
  }
});

test('the journey is read through a view with no write methods and comes back as a detached copy', () => {
  const profile = realJourney();
  const storage = guardedStorage({ [PROFILE_KEY]: JSON.stringify(profile) });
  const view = readOnlyStorage(storage);
  assert.deepEqual(Object.keys(view), ['getItem']);
  assert.equal(view.setItem, undefined);
  assert.equal(view.removeItem, undefined);
  assert.ok(Object.isFrozen(view));

  const journey = readJourney(storage, { now: NOW });
  assert.equal(journey.readable, true);
  assert.equal(journey.profile.coins, 4321);
  assert.equal(journey.profile.xp, 777);
  journey.profile.coins = 0;
  journey.profile.inventory.wukong = 99;
  assert.equal(storage.getItem(PROFILE_KEY), JSON.stringify(profile), 'changing the copy never reaches storage');
  assert.deepEqual(storage.writes, []);
});

test('a missing or unreadable journey gives a starter view and still writes nothing', () => {
  const empty = guardedStorage();
  const fresh = readJourney(empty, { now: NOW });
  assert.equal(fresh.source, null);
  assert.equal(fresh.profile.version, createProfile({ now: NOW }).version);
  assert.deepEqual(empty.writes, []);

  const broken = guardedStorage({ [PROFILE_KEY]: '{not json' });
  const view = readJourney(broken, { now: NOW });
  assert.equal(view.readable, false);
  assert.equal(broken.getItem(PROFILE_KEY), '{not json', 'a damaged journey is left exactly as it was');
  assert.deepEqual(broken.writes, []);

  assert.equal(readJourney(null, { now: NOW }).source, null, 'blocked storage still yields a playable view');
  assert.equal(browserStorage({ get localStorage() { throw new Error('blocked'); } }), null);
});

test('practice pays Stage coins only, counts Stage matches only and unlocks Stage cosmetics once', () => {
  const first = recordPractice(createSandbox(), { winner: 'player', encounter: ENCOUNTER });
  assert.equal(first.coins, 155);
  assert.equal(first.firstClear, true);
  assert.deepEqual(first.unlocked, { mat: 'vermilion', sleeve: 'fire-phoenix' });
  assert.deepEqual(first.state.cleared, ['ember-pass']);
  assert.equal(first.state.played, 1);
  assert.equal(first.state.won, 1);
  assert.equal(first.state.coins, 155);

  const again = recordPractice(first.state, { winner: 'player', encounter: ENCOUNTER });
  assert.equal(again.firstClear, false);
  assert.deepEqual(again.unlocked, { mat: null, sleeve: null });
  assert.deepEqual(again.state.mats, ['vermilion']);

  const loss = recordPractice(again.state, { winner: 'opponent', encounter: ENCOUNTER });
  assert.equal(loss.coins, STAGE_PRACTICE_COINS.loss);
  assert.equal(loss.state.won, 2);
  assert.equal(loss.state.played, 3);

  const free = recordPractice(createSandbox(), { winner: 'player' });
  assert.equal(free.coins, STAGE_PRACTICE_COINS.win);
  assert.deepEqual(free.state.cleared, []);

  const defaultMat = recordPractice(createSandbox(), { winner: 'player', encounter: { id: 'mist-gate', rewardCoins: 120, matKey: 'obsidian', sleeveKey: 'ming-gold' } });
  assert.deepEqual(defaultMat.unlocked, { mat: null, sleeve: null }, 'cosmetics owned by default are not re-granted');

  // The returned sandbox has no journey fields to leak into a Sanctuary save.
  for (const field of ['xp', 'stats', 'instances', 'inventory', 'deckSlots', 'wx01', 'commands']) {
    assert.equal(Object.hasOwn(loss.state, field), false, field);
  }
});

test('pack pulls join the sandbox only, and the Stage deckbuilder sees journey plus sandbox copies', () => {
  const journey = realJourney();
  let sandbox = createSandbox();
  const ink = recordPull(sandbox, { cardId: 'wukong', printId: 'wx01-005-ink1' });
  assert.equal(ink.isNew, true);
  assert.equal(ink.print.treatment, 'ink');
  sandbox = ink.state;
  const repeat = recordPull(sandbox, { cardId: 'wukong', printId: 'wx01-005-ink1' });
  assert.equal(repeat.isNew, false);
  sandbox = repeat.state;
  assert.equal(sandboxCopies(sandbox, 'wukong'), 2);
  assert.equal(ownedCount(journey, sandbox, 'wukong'), (journey.inventory.wukong || 0) + 2);
  assert.equal(stagePrintMap(journey, sandbox).wukong, 'wx01-005-ink1');

  const forged = recordPull(sandbox, { cardId: 'wukong', printId: 'wx01-003-aa1' });
  assert.equal(forged.print, null, 'a printing that belongs to another card is refused');
  assert.equal(recordPull(sandbox, { cardId: 'nobody', printId: 'x' }).print, null);
  assert.equal(journey.inventory.wukong ?? 0, realJourney().inventory.wukong ?? 0, 'the journey object is never minted into');
});

test('the Stage deck lives in the sandbox and must be owned in the journey or the sandbox', () => {
  const journey = realJourney();
  const journeyDeck = stageDeckIds(journey, createSandbox());
  assert.equal(journeyDeck.length, RULES.deckSize, 'with no Stage deck, the journey\'s active deck is offered');

  const saved = setSandboxDeck(createSandbox(), journey, journeyDeck);
  assert.deepEqual(saved.deck, journeyDeck);
  assert.deepEqual(stageDeckIds(journey, saved), journeyDeck);
  assert.equal(JSON.stringify(journey), JSON.stringify(realJourney()), 'saving a Stage deck leaves the journey\'s decks alone');

  assert.throws(() => setSandboxDeck(createSandbox(), journey, journeyDeck.slice(0, 7)), RangeError);
  const westward = ['wukong', 'guanyin', 'tieshan', 'tangsanzang', 'bajie', 'bailong', 'honghaier', 'wujing'];
  const missing = westward.filter((id) => ownedCount(journey, createSandbox(), id) === 0);
  assert.ok(missing.length > 0, 'the starter journey lacks some WX-01 cards');
  assert.throws(() => setSandboxDeck(createSandbox(), journey, westward), RangeError, 'cards in neither the journey nor the sandbox are refused');

  // Cards pulled from Stage packs make the same deck legal on the Stage, and only there.
  let sandbox = createSandbox();
  for (const id of missing) sandbox = recordPull(sandbox, { cardId: id, printId: defaultPrint(id) }).state;
  const pulled = setSandboxDeck(sandbox, journey, westward);
  assert.deepEqual(stageDeckIds(journey, pulled), westward);
  assert.equal(JSON.stringify(journey), JSON.stringify(realJourney()));
});

test('a sandbox record is rebuilt from a whitelist; junk and journey-shaped fields are dropped', () => {
  const junk = normalizeSandbox({
    version: 1, coins: -5, played: 3, won: 9, cleared: ['a', 7, 'a', 'x'.repeat(200)], prints: [{ cardId: 'wukong', printId: 'nope' }, 'x'],
    deck: ['wukong'], mats: ['vermilion', 'nope'], sleeves: ['fire-phoenix', 'nope'], ruleset: 'v07', chronicler: 'dragon', locale: 'fr',
    xp: 999, stats: { played: 1 }, instances: [],
  });
  assert.deepEqual(junk, {
    ...createSandbox(), played: 3, won: 3, cleared: ['a'], mats: ['vermilion'], sleeves: ['fire-phoenix'],
  });
  assert.deepEqual(normalizeSandbox({ version: 99, coins: 5 }), createSandbox());
  assert.deepEqual(normalizeSandbox(null), createSandbox());

  const storage = guardedStorage({ [SANDBOX_KEY]: '{oops' });
  assert.deepEqual(openSandboxStore(storage).load(), createSandbox(), 'an unreadable sandbox starts over');
  const quota = { getItem: () => null, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('quota'); } };
  assert.equal(openSandboxStore(quota).save(createSandbox()), false, 'a failed sandbox save leaves the Stage playable');
});

test('Decision 19 (a): classic rules are the default and match engine.mjs; 漸丹·五選四 is an opt-in experiment', () => {
  assert.equal(DEFAULT_RULESET, 'classic');
  assert.equal(createSandbox().ruleset, 'classic');
  assert.equal(resolveRuleset(undefined).key, 'classic');
  assert.equal(resolveRuleset('v07').key, 'classic', 'the retired v0.7 label no longer selects the lab rules');

  const classic = STAGE_RULESETS.classic;
  assert.equal(classic.experimental, false);
  assert.deepEqual(
    { life: classic.life, pills: classic.startPills, rounds: classic.rounds, deckSize: classic.deckSize, starLimit: classic.starLimit },
    { life: 12, pills: 12, rounds: 4, deckSize: 8, starLimit: 25 },
  );
  assert.equal(classic.startPills, RULES.pills);
  assert.equal(classic.dripPills, 0);

  const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const playerDeck = ['qingxiao', 'chiling', 'shuangli', 'cangjiao', 'yaoheng', 'yanxin', 'duying', 'cuixian'];
  const opponentDeck = ['xuanjian', 'jinlin', 'zhimeng', 'yunya', 'qingxiao', 'chiling', 'duying', 'yanxin'];
  const match = createMatch({ deckIds: playerDeck, opponentDeckIds: opponentDeck, rng: seeded(7), mode: 'practice' });
  const untouched = structuredClone(match);
  applyRuleset(match, classic, { playerDeck, opponentDeck, rng: seeded(11) });
  assert.deepEqual(match, untouched, 'classic leaves the engine match exactly as dealt');
  assert.equal(match.player.hand.length, 4);
  assert.equal(match.player.pills, 12);
  assert.equal(match.player.hp, 12);

  const lab = STAGE_RULESETS.lab;
  assert.equal(lab.experimental, true);
  const labMatch = applyRuleset(createMatch({ deckIds: playerDeck, opponentDeckIds: opponentDeck, rng: seeded(7), mode: 'practice' }), lab, { playerDeck, opponentDeck, rng: seeded(11) });
  const labAgain = applyRuleset(createMatch({ deckIds: playerDeck, opponentDeckIds: opponentDeck, rng: seeded(7), mode: 'practice' }), 'lab', { playerDeck, opponentDeck, rng: seeded(11) });
  assert.deepEqual(labMatch, labAgain, 'the lab overlay is deterministic under an injected rng');
  assert.equal(labMatch.player.hand.length, 5);
  assert.equal(labMatch.opponent.hand.length, 5);
  assert.equal(new Set(labMatch.player.hand).size, 5);
  assert.equal(labMatch.player.pills, 6);
  assert.equal(labMatch.opponent.pills, 6);
  const stars = (hand) => hand.reduce((sum, id) => sum + getCard(id).stars, 0);
  const diff = stars(labMatch.player.hand) - stars(labMatch.opponent.hand);
  if (diff !== 0) assert.equal(labMatch.initiative, diff > 0 ? 'player' : 'opponent');

  assert.equal(rulesetDrip('classic', 6), 0);
  assert.equal(rulesetDrip('lab', 6), 2);
  assert.equal(rulesetDrip('lab', 11), 1);
  assert.equal(rulesetDrip('lab', 12), 0);
});

test('the rarest-pack showcase needs an explicit ?dev flag', () => {
  for (const search of ['', '?mode=pack', '?dev=0', '?dev=false', '?developer=1', '?mode=pack&devmode=1']) {
    assert.equal(stageDevMode(search), false, search || '(none)');
  }
  for (const search of ['?dev', '?dev=1', '?dev=true', '?mode=pack&dev=1']) {
    assert.equal(stageDevMode(search), true, search);
  }

  const pack = read('stage/pack-scene.mjs');
  assert.match(pack, /if \(this\.stage\.devMode\) \{\s*this\.godBtn = this\._makeCanvasButton/, 'the showcase button is built only in dev mode');
  assert.match(pack, /\(e\.key === 'g' \|\| e\.key === 'G'\) && this\.stage\.devMode/, 'the G key is dev-only');
  assert.match(pack, /openGodPackShowcase\(\) \{\s*if \(!this\.stage\.devMode\) return;/);
  assert.match(pack, /this\.forceGodNext && this\.stage\.devMode/, 'the forced roll needs dev mode at draw time too');
  assert.match(read('stage/arena-stage.mjs'), /this\.devMode = stageDevMode\(window\.location\.search\);/);
});

/** The code stage.html loads: its scripts and stylesheets and their imports, from the same
 * reference parser the build uses. Links to other pages (the 返回靜室 link) are navigation. */
function stageClosure() {
  const seen = new Set();
  const queue = ['stage.html'];
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    if (!/\.(?:mjs|css|html)$/.test(path) || !existsSync(new URL(path, repository))) continue;
    for (const ref of localReferences(path, read(path))) {
      if (path.endsWith('.html') && !/\.(?:mjs|css)$/.test(ref)) continue;
      queue.push(ref);
    }
  }
  return [...seen];
}

test('stage.html never loads the Sanctuary\'s save writers, and every module it loads ships', () => {
  const closure = stageClosure();
  assert.ok(closure.includes('stage/sandbox.mjs'));
  for (const writer of [
    'profile-store.mjs', 'local-commands.mjs', 'cloud-save.mjs', 'profile-fence.mjs', 'bootstrap.mjs',
    'save-ui.mjs', 'save-status.mjs', 'account-client.mjs', 'account-ui.mjs', 'account-native-transport.mjs',
    'story-journey.mjs', 'cultural-materials.mjs', 'first-visit.mjs', 'experience.mjs', 'inheritance.mjs', 'app.mjs',
  ]) {
    assert.equal(closure.includes(writer), false, `stage.html must not load ${writer}`);
  }
  const missing = closure.filter((path) => !PUBLIC_FILES.includes(path));
  assert.deepEqual(missing, [], 'every file stage.html loads is in hosting/public-assets.json');

  // Of everything the Stage loads, only two modules can write storage: the sandbox, and i18n,
  // which writes only to a storage object it is handed (the Stage hands it none).
  const writers = closure.filter((path) => path.endsWith('.mjs')
    && /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\.setItem\s*\(|\.removeItem\s*\(|navigator\.locks/.test(read(path)));
  assert.deepEqual(writers.sort(), ['i18n.mjs', 'stage/sandbox.mjs']);
});

test('only stage/sandbox.mjs touches storage, and no Stage code calls the journey\'s writers', () => {
  const stageModules = readdirSync(new URL('stage/', repository)).filter((name) => name.endsWith('.mjs'));
  assert.ok(stageModules.includes('sandbox.mjs'));
  for (const name of stageModules) {
    const source = read(`stage/${name}`);
    assert.doesNotMatch(source, /\b(?:mintInstance|saveDeck|awardInstanceXP|createSnapshot|restoreSnapshot|fingerprintProfile|createProfileStore|saveOath|saveCosmetic)\b/, `stage/${name} calls no journey writer`);
    assert.doesNotMatch(source, /\bindexedDB\b|\bsessionStorage\b|navigator\.locks/, `stage/${name} uses no other store`);
    assert.doesNotMatch(source, /\bfetch\s*\(|\/api\/|XMLHttpRequest|WebSocket|sendBeacon/, `stage/${name} makes no network call (C27: the Stage is account-free)`);
    if (name === 'sandbox.mjs') continue;
    assert.doesNotMatch(source, /\blocalStorage\b/, `stage/${name} does not reach localStorage directly`);
    assert.doesNotMatch(source, /\.(?:setItem|removeItem)\s*\(/, `stage/${name} writes no storage key`);
  }

  const sandbox = read('stage/sandbox.mjs');
  const writes = [...sandbox.matchAll(/\.(setItem|removeItem)\?*\.?\s*\(([^,)]+)/g)].map((match) => match[2].trim());
  assert.deepEqual(writes, ['SANDBOX_KEY', 'SANDBOX_KEY'], 'the sandbox module writes and removes SANDBOX_KEY only');

  const arena = read('stage/arena-stage.mjs');
  assert.match(arena, /initLocale\(\{ window, document, storage: this\.journeyView \}\)/, 'the shared locale is read through the read-only view');
  const localeCalls = [...arena.matchAll(/setActiveLocale\(([^;]+)\);/g)].map((match) => match[1]);
  assert.ok(localeCalls.length >= 1);
  for (const call of localeCalls) assert.match(call, /storage: null, document, persist: false/, call);
});

test('the Stage page says it is a sandbox and offers no journey backup, restore or free unlock', () => {
  const html = read('stage.html');
  assert.match(html, /id="stage-sandbox-badge"[^>]*data-i18n="stage\.sandbox\.badge"/);
  assert.match(html, /id="stage-sandbox-note"[^>]*>弈境是練習沙盒：[^<]*不寫入你的旅程存檔。</);
  assert.match(html, /id="stage-sandbox-reset"/);
  assert.doesNotMatch(html, /type="file"|stage-backup|匯出備份|匯入還原|v5 本機存檔|與 v5 本機存檔同步/);
  assert.doesNotMatch(html, /MYTHSEAL v0\.7/);

  const arena = read('stage/arena-stage.mjs');
  assert.doesNotMatch(arena, /模擬收藏解鎖|data-(?:mat|sleeve)-unlock/, 'no free unlock buttons');
  assert.match(arena, /'stage\.sandbox\.note': \[/);
  assert.match(arena, /只留在弈境/);
  assert.doesNotMatch(arena, /存檔並發牌出戰|旅途靈錢/);
  assert.match(read('stage/pack-scene.mjs'), /弈境試抽/);
});

test('stage.html opens on the classic rules, with the lab rules labelled experimental', () => {
  const html = read('stage.html');
  assert.match(html, /id="stage-rules" class="stage-pill-btn stage-rules-btn" aria-pressed="false"[^>]*>原規 · 12丹</);
  assert.doesNotMatch(html, /is-v07/);
  const arena = read('stage/arena-stage.mjs');
  assert.match(arena, /'stage\.rules\.lab': \['實驗 · 漸丹五選四', 'Lab · Ramp 5-4', '实验 · 渐丹五选四'\]/);
  assert.match(arena, /'stage\.rules\.labFull': \['實驗規則 · 漸丹五選四（未定案）'/);
  assert.match(arena, /applyRuleset\(this\.state, rulesCfg, \{ playerDeck, opponentDeck: oppDeck \}\)/);
  assert.doesNotMatch(arena, /RULES_MODES|'v07'/);
  assert.doesNotMatch(read('stage/map-scene.mjs'), /漸丹|五選四|pill ramp|5-pick-4/i, 'atlas tactics no longer assume the lab rules');
});

test('Decision 30 (b): the Stage presents 執令者 as the player and 執卷人 as its chronicler-guide', () => {
  const map = read('stage/map-scene.mjs');
  const protagonist = map.match(/export const PROTAGONIST = Object\.freeze\(\{([\s\S]*?)\}\);/)[1];
  assert.match(protagonist, /title: '執令者 · 弈境練習'/);
  assert.match(protagonist, /titleEn: 'Sealbearer · Stage practice'/);
  assert.match(protagonist, /guide: '執卷人'/);
  assert.doesNotMatch(map, /封契行者/);
  // Every line that names 執卷人 must frame it as the guide or recorder, never as the one who travels or plays.
  for (const pattern of [/執卷人於/, /執卷人自/, /執卷人可走/, /問執卷人/, /執卷人自己/, /執卷人的遠行/, /執卷人覺醒/, /留牌的執卷人/]) {
    assert.doesNotMatch(map, pattern, String(pattern));
  }
  for (const arc of map.matchAll(/protagonistArc: '([^']+)'/g)) {
    if (arc[1].includes('執卷人')) assert.match(arc[1], /執令者/, arc[1]);
  }
  assert.match(read('stage/pack-scene.mjs'), /'WX-01 · CHRONICLER POUCH' : 'WX-01 · 執卷秘匣'/);
});

test('Decision 30 (b): the Blank Scroll and its record belong to 執卷人 in both languages, never to the player', () => {
  const map = read('stage/map-scene.mjs');
  // English text (realm arcs, lore, epilogues): the player is addressed as the Sealbearer and is
  // never the one who holds the scroll or the Chronicler's lantern.
  const english = [...map.matchAll(/^\s+(?:arc|lore|epilogue|tactic): '([^']+)'/gm)].map((match) => match[1]).filter((line) => /^[\x20-\x7e’—–]+$/.test(line));
  assert.ok(english.length >= 60, `found ${english.length} English lines`);
  for (const line of english) {
    assert.doesNotMatch(line, /\byour (?:own )?(?:blank )?scroll\b|\byour (?:own )?lantern\b/i, line);
    assert.doesNotMatch(line, /^Chronicle: [^.]*\.\s*You (?:note|record|write)\b|\bYou record\b/, line);
  }
  // The opening scene hands the scroll to the Chronicler and speaks to the Sealbearer, in both languages.
  assert.match(map, /lore: 'A lone lantern sways over the shoreless river\. Duying hands the Chronicler the Blank Scroll: "Sealbearer, /);
  assert.match(map, /lore: '沒有岸的河上孤燈微晃。渡影將《萬象無字卷》交到執卷人手上，對執令者說：/);
  // Traditional Chinese epilogues: what is written in the scroll is written by 執卷人, not by 你.
  for (const epilogue of map.matchAll(/epilogue: '(行者手記：[^']+)'/g)) {
    assert.doesNotMatch(epilogue[1], /你(?:在無字卷|在卷中)?記下|你的(?:無字)?卷/, epilogue[1]);
  }
  assert.match(map, /執卷人記下赤翎一句話/);
  assert.match(map, /執卷人在無字卷記下「和而不同」，執令者舉步前往牧野/);
  // The default rules deal four cards, so no line promises a five-card hand.
  assert.doesNotMatch(map, /5-card|five-card|五張手牌/i);
});

test('Decision 31 (a): the atlas neither offers nor grants LZ-01 or HL-01 playmats and sleeves', () => {
  const hiddenMats = PALETTE_CATALOG_ORDER.filter((key) => !PALETTE_ORDER.includes(key));
  const hiddenSleeves = SLEEVE_CATALOG_ORDER.filter((key) => !SLEEVE_ORDER.includes(key));
  assert.deepEqual(hiddenMats, ['indigo', 'brocade']);
  assert.deepEqual(hiddenSleeves, ['liaozhai-moon', 'honglou-petal']);

  // A shipped reward is offered until it is won, then never again.
  assert.deepEqual(encounterUnlocks(createSandbox(), ENCOUNTER), { mat: 'vermilion', sleeve: 'fire-phoenix' });
  const won = recordPractice(createSandbox(), { winner: 'player', encounter: ENCOUNTER }).state;
  assert.deepEqual(encounterUnlocks(won, ENCOUNTER), { mat: null, sleeve: null });

  // An LZ-01 encounter (霧隱 moon-lake) is still cleared and paid, but grants no hidden cosmetic.
  const moonLake = { id: 'moon-lake', rewardCoins: 160, matKey: 'indigo', sleeveKey: 'liaozhai-moon' };
  assert.deepEqual(encounterUnlocks(createSandbox(), moonLake), { mat: null, sleeve: null });
  const lz = recordPractice(createSandbox(), { winner: 'player', encounter: moonLake });
  assert.deepEqual(lz.unlocked, { mat: null, sleeve: null });
  assert.deepEqual(lz.state.mats, []);
  assert.deepEqual(lz.state.sleeves, []);
  assert.deepEqual(lz.state.cleared, ['moon-lake']);
  assert.equal(lz.coins, 160);

  // A shipped playmat paired with a hidden sleeve grants the playmat only.
  const mixed = recordPractice(createSandbox(), { winner: 'player', encounter: { id: 'mixed', rewardCoins: 10, matKey: 'vermilion', sleeveKey: 'honglou-petal' } });
  assert.deepEqual(mixed.unlocked, { mat: 'vermilion', sleeve: null });

  // Every atlas encounter's pair: whatever it offers on a fresh sandbox comes from a shipped set.
  const pairs = [...read('stage/map-scene.mjs').matchAll(/matKey: '([\w-]+)',\s*sleeveKey: '([\w-]+)'/g)].map((m) => ({ matKey: m[1], sleeveKey: m[2] }));
  assert.ok(pairs.length >= 29, `found ${pairs.length} atlas pairs`);
  assert.ok(pairs.some((pair) => hiddenMats.includes(pair.matKey)), 'the atlas still has LZ-01 and HL-01 encounters');
  for (const pair of pairs) {
    assert.ok(Object.hasOwn(STAGE_PALETTES, pair.matKey) && Object.hasOwn(CARD_SLEEVES, pair.sleeveKey), JSON.stringify(pair));
    const offer = encounterUnlocks(createSandbox(), pair);
    for (const key of [offer.mat, offer.sleeve].filter(Boolean)) {
      assert.ok(isCosmeticSetShipped((STAGE_PALETTES[key] || CARD_SLEEVES[key]).setCode), `${key} offered by ${JSON.stringify(pair)}`);
    }
  }
});

test('Decision 31 (a): a sandbox already holding a hidden cosmetic keeps it stored but shows the defaults', () => {
  const held = { ...createSandbox(), mats: ['indigo', 'vermilion', 'brocade'], sleeves: ['liaozhai-moon', 'honglou-petal', 'fire-phoenix'] };
  const storage = guardedStorage({ [SANDBOX_KEY]: JSON.stringify(held) });
  const store = openSandboxStore(storage);
  const loaded = store.load();
  assert.deepEqual(loaded.mats, held.mats, 'loading keeps the stored record');
  assert.deepEqual(loaded.sleeves, held.sleeves);
  assert.equal(storage.writes.length, 0, 'loading never rewrites it');

  const owned = ownedStageCosmetics(loaded);
  assert.deepEqual([...owned.mats], ['obsidian', 'scroll', 'vermilion', 'jade']);
  assert.deepEqual([...owned.sleeves], ['ming-gold', 'westward-scroll', 'fire-phoenix']);
  const fresh = ownedStageCosmetics(createSandbox());
  assert.deepEqual([...fresh.mats], PALETTE_ORDER.filter((key) => STAGE_PALETTES[key].ownedByDefault));
  assert.deepEqual([...fresh.sleeves], SLEEVE_ORDER.filter((key) => CARD_SLEEVES[key].ownedByDefault));

  // The page takes its owned sets, binder grids, C-key cycle and equip paths from the shipped lists.
  const arena = read('stage/arena-stage.mjs');
  assert.match(arena, /const owned = ownedStageCosmetics\(sb\);/);
  assert.doesNotMatch(arena, /\.\.\.sb\.(?:mats|sleeves)/, 'the raw sandbox lists never reach the owned sets');
  assert.match(arena, /grid\.innerHTML = PALETTE_ORDER\.map\(/);
  assert.match(arena, /grid\.innerHTML = SLEEVE_ORDER\.map\(/);
  assert.match(arena, /const nextIdx = \(PALETTE_ORDER\.indexOf\(this\.paletteKey\) \+ 1\) % PALETTE_ORDER\.length;/);
  assert.match(arena, /const p = resolveStagePalette\(key\);/);
  assert.match(arena, /const sl = resolveStageSleeve\(key\);/);
  assert.match(arena, /if \(!PALETTE_ORDER\.includes\(key\)\) return;/);
  assert.match(arena, /if \(!SLEEVE_ORDER\.includes\(key\)\) return;/);
  for (const name of ['stage/arena-stage.mjs', 'stage/map-scene.mjs', 'stage/pack-scene.mjs', 'stage/card-entity.mjs']) {
    assert.doesNotMatch(read(name), /PALETTE_CATALOG_ORDER|SLEEVE_CATALOG_ORDER/, `${name} lists shipped sets only`);
  }
  for (const preset of [...arena.matchAll(/defaultMat: '([\w-]+)'/g)].map((m) => m[1])) {
    assert.ok(PALETTE_ORDER.includes(preset), `deck preset playmat ${preset} is shown`);
  }
  assert.ok(PALETTE_ORDER.includes(DEFAULT_PALETTE) && SLEEVE_ORDER.includes(DEFAULT_SLEEVE));

  // The atlas card names only what a first clear would grant.
  const map = read('stage/map-scene.mjs');
  assert.match(map, /const unlocks = encounterUnlocks\(this\.stage\.sandbox, enc\);/);
  assert.doesNotMatch(map, /ownsMat|ownedMats/);
  assert.match(read('stage.html'), /id="mat-owned-count" class="mat-count">3 \/ 4</);
});

test('Decision 27 (b): the Stage takes its languages and their preview labels from i18n.mjs', () => {
  assert.equal(LOCALE_SCOPE, 'web');
  assert.deepEqual([...STAGE_LOCALES], [...localesFor()]);
  assert.deepEqual([...STAGE_LOCALES], ['zh-Hant', 'en', 'zh-Hans']);
  assert.equal(nextStageLocale('zh-Hant'), 'en');
  assert.equal(nextStageLocale('en'), 'zh-Hans');
  assert.equal(nextStageLocale('zh-Hans'), 'zh-Hant');
  assert.equal(nextStageLocale('fr'), 'zh-Hant', 'an unknown language starts the cycle again');
  for (const locale of STAGE_LOCALES) assert.equal(normalizeSandbox({ version: 1, locale }).locale, locale);
  assert.equal(normalizeSandbox({ version: 1, locale: 'pseudo' }).locale, null);
  assert.deepEqual(setSandboxLocale(createSandbox(), 'ja'), createSandbox());

  const labels = localeOptions().map((option) => option.label).join(' / ');
  assert.equal(labels, '繁體中文 / English (preview) / 简体中文（预览）');
  const html = read('stage.html');
  assert.ok(html.includes(`id="stage-locale" class="stage-pill-btn stage-locale-btn" title="切換語言 (L)：${labels}">繁</button>`), 'stage.html opens with the labelled list');

  const arena = read('stage/arena-stage.mjs');
  assert.doesNotMatch(arena, /STAGE_LOCALE_ORDER/);
  assert.doesNotMatch(arena, /'English'|'简体中文'|'繁體中文'/, 'no language label of the Stage\'s own');
  assert.match(arena, /floatingStamp\(this\.layout\.cx, this\.layout\.h \* 0\.28, localeLabel\(this\.locale\)/);
  assert.match(arena, /locBtn\.title = t\('stage\.locale\.title', \[localeOptions\(\)\.map\(\(option\) => option\.label\)\.join\(' \/ '\)\], this\.locale\);/);
  assert.match(arena, /'stage\.locale\.title': \[\(labels\) => `切換語言 \(L\)：\$\{labels\}`/);
  assert.equal([...arena.matchAll(/this\.applyLocale\(nextStageLocale\(this\.locale\)/g)].length, 2, 'the button and the L key share one cycle');
});

test('the Stage wires WebGL context-loss, pagehide/pageshow lifecycle and clean destroy() teardown guards', () => {
  const arena = read('stage/arena-stage.mjs');
  for (const hook of [
    'webglcontextlost',
    'webglcontextrestored',
    'pagehide',
    'pageshow',
    'destroy() {',
    'this._destroyed = true;',
    'this._domAbort?.abort?.();',
    'this._binderAbort?.abort?.();',
    'this.app?.destroy?.(true, { children: true })',
    'if (this._destroyed || !this.world || this.world.destroyed) return;',
    'if (this._destroyed || !this.app?.renderer) return;',
  ]) {
    assert.ok(arena.includes(hook), `stage/arena-stage.mjs missing lifecycle hook: ${hook}`);
  }
  const map = read('stage/map-scene.mjs');
  assert.ok(map.includes('if (this.stage?._destroyed || this.root?.destroyed) return;'), 'map-scene.mjs guards async figurine/print loads');
  assert.ok(map.includes('if (this.stage?._destroyed || this.root?.destroyed || this.mapSprite?.destroyed) return;'), 'map-scene.mjs guards async map loads');
  const pack = read('stage/pack-scene.mjs');
  assert.ok(pack.includes('if (this.stage?._destroyed || this.root?.destroyed || this.packCapSprite?.destroyed) return;'), 'pack-scene.mjs guards async pouch/figurine loads');
  assert.ok(pack.includes('if (this.stage?._destroyed || seq !== this.seq || !this.active) return;'), 'pack-scene.mjs guards async pack reveal');
});
