import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { CARDS, getCard } from '../engine.mjs';
import { createProfile } from '../progression.mjs';
import {
  CARD_TEMPERAMENTS,
  deterministicTemperament,
  getMasteryRank,
  deriveCardRibbons,
  instanceMarkup,
} from '../backpack-ui.mjs';
import {
  CARD_TEMPERAMENTS as MARKET_TEMPERAMENTS,
  deterministicTemperament as marketTemperament,
  getMasteryRank as marketMasteryRank,
} from '../market-core.mjs';
import { setActiveLocale, localizeTemperament, localizeRibbon } from '../i18n.mjs';
import { PUBLIC_FILES, localReferences } from '../tools/build.mjs';

const stubCardMarkup = card => `<div class="card" data-id="${card.id}">${card.name}</div>`;

test('backpack-ui Card Passport helpers match market-core FNV-1a temperament and mastery math bit-for-bit', () => {
  assert.deepEqual(CARD_TEMPERAMENTS, MARKET_TEMPERAMENTS);
  for (const card of CARDS.slice(0, 12)) {
    for (let i = 1; i <= 5; i++) {
      const uid = `card-${String(i).padStart(6, '0')}`;
      assert.equal(deterministicTemperament(uid, card.id), marketTemperament(uid, card.id), `${uid}:${card.id}`);
    }
  }
  for (const xp of [0, 80, 699, 700, 1199, 1200, 1700, 3200]) {
    assert.equal(getMasteryRank(xp), marketMasteryRank(xp), `masteryRank(${xp})`);
  }
});

test('deriveCardRibbons computes Lv.5, veteran, legend, clutch, and persisted ribbons without duplicates', () => {
  assert.deepEqual(deriveCardRibbons({ xp: 0, wins: 0 }), []);
  assert.deepEqual(deriveCardRibbons({ xp: 700, wins: 12, clutchWins: 1 }), [
    'orig-master',
    'lv5-perfected',
    'veteran-10',
    'clutch-hero',
  ]);
  assert.deepEqual(
    deriveCardRibbons({ xp: 700, wins: 50, tradeCount: 2, ribbons: ['orig-master', 'fire-mountain-victor', 'oathbound-traveler'] }),
    ['orig-master', 'lv5-perfected', 'veteran-10', 'legend-50', 'fire-mountain-victor', 'oathbound-traveler'],
  );
  // Traded Lv.5 without existing orig-master does not retroactively stamp orig-master.
  assert.deepEqual(deriveCardRibbons({ xp: 700, wins: 0, tradeCount: 1 }), ['lv5-perfected']);
});

test('instanceMarkup renders localized Temperament, Mastery Rank, and Battle Ribbons while keeping .bag-passport-id intact', () => {
  const profile = createProfile();
  const target = profile.instances[0];
  target.xp = 700;
  target.lifetimeXp = 1750;
  target.level = 5;
  target.wins = 14;
  target.clutchWins = 2;

  try {
    setActiveLocale('zh-Hant', { persist: false });
    const zh = instanceMarkup(profile, target.uid, stubCardMarkup);
    const expectedTemp = deterministicTemperament(target.uid, target.cardId);
    assert.match(zh, new RegExp(`<div class="bag-passport-id"><dt>卡牌編號</dt><dd>${target.uid}</dd></div>`));
    assert.ok(zh.includes(`data-temperament="${expectedTemp}"`));
    assert.ok(zh.includes('data-mastery-rank="3"'));
    assert.ok(zh.includes('圓滿·3重'));
    assert.ok(zh.includes('data-ribbon-id="orig-master"'));
    assert.ok(zh.includes('data-ribbon-id="veteran-10"'));
    assert.ok(zh.includes('data-ribbon-id="clutch-hero"'));

    setActiveLocale('en', { persist: false });
    const en = instanceMarkup(profile, target.uid, stubCardMarkup);
    assert.ok(en.includes('Temperament'));
    assert.ok(en.includes(localizeTemperament(expectedTemp, 'en')));
    assert.ok(en.includes('Mastery Tier 3'));
    assert.ok(en.includes(localizeRibbon('orig-master', 'en')));
    assert.ok(en.includes('Battle Ribbons'));

    setActiveLocale('zh-Hans', { persist: false });
    const hans = instanceMarkup(profile, target.uid, stubCardMarkup);
    assert.ok(hans.includes('灵韵'));
    assert.ok(hans.includes('圆满·3重'));
    assert.ok(hans.includes('同行战印'));
  } finally {
    setActiveLocale('zh-Hant', { persist: false });
  }
});

test('cultural-materials.mjs is allowlisted, wired from app.mjs, and keeps Store Isolation Firewall intact', () => {
  assert.ok(PUBLIC_FILES.includes('cultural-materials.mjs'), 'cultural-materials.mjs in hosting/public-assets.json');
  const appRefs = localReferences('app.mjs', readFileSync(new URL('../app.mjs', import.meta.url), 'utf8'));
  assert.ok(appRefs.includes('cultural-materials.mjs'), 'app.mjs imports cultural-materials.mjs');
  for (const forbidden of ['market-core.mjs', 'market-tab-adapter.mjs', 'market-proto.mjs']) {
    assert.ok(!PUBLIC_FILES.includes(forbidden), `${forbidden} remains excluded until Ring 3 compliance unlock`);
  }
  const card = getCard(createProfile().instances[0].cardId);
  assert.ok(card.name);
});
