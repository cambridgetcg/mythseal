import assert from 'node:assert/strict';
import test from 'node:test';
import { CARDS } from '../engine.mjs';
import {
  CARD_RIBBON_IDS,
  CARD_TEMPERAMENTS,
  MAX_CARD_XP,
  REALM_OBEDIENCE_CAPS,
  awardInstanceXP,
  computeRealmObedienceCap,
  deriveCardRibbons,
  deterministicTemperament,
  getCardPassport,
  getEffectiveExpeditionLevel,
  getInstance,
  getMasteryRank,
  hydrateCollection,
  setInstanceXP,
} from '../collection.mjs';
import {
  advanceActivity,
  beginBattle,
  createProfile,
  finishBattle,
  hydrateProfile,
  startActivity,
} from '../progression.mjs';
import { createSnapshot, restoreSnapshot, validateSnapshot } from '../cloud-save.mjs';
import {
  CARD_TEMPERAMENTS as BACKPACK_TEMPERAMENTS,
  deriveCardRibbons as backpackDeriveRibbons,
  deterministicTemperament as backpackTemperament,
  getMasteryRank as backpackMasteryRank,
} from '../backpack-ui.mjs';
import {
  CARD_TEMPERAMENTS as MARKET_TEMPERAMENTS,
  REALM_OBEDIENCE_CAPS as MARKET_REALM_CAPS,
  computeEffectiveExpeditionLevel as marketEffectiveLevel,
  deterministicTemperament as marketTemperament,
  getMasteryRank as marketMasteryRank,
} from '../market-core.mjs';

const NOW = '2026-12-03T12:00:00.000Z';

test('collection.mjs Card Passport math matches market-core.mjs and backpack-ui.mjs bit-for-bit', () => {
  assert.deepEqual(CARD_TEMPERAMENTS, MARKET_TEMPERAMENTS);
  assert.deepEqual(CARD_TEMPERAMENTS, BACKPACK_TEMPERAMENTS);

  for (const card of CARDS.slice(0, 14)) {
    for (let i = 1; i <= 4; i++) {
      const uid = `card-${String(i).padStart(6, '0')}`;
      const tCol = deterministicTemperament(uid, card.id);
      assert.equal(tCol, marketTemperament(uid, card.id), `market parity ${uid}:${card.id}`);
      assert.equal(tCol, backpackTemperament(uid, card.id), `backpack parity ${uid}:${card.id}`);
    }
  }

  for (const xp of [0, 79, 699, 700, 1199, 1200, 1699, 1700, 3200]) {
    assert.equal(getMasteryRank(xp), marketMasteryRank(xp), `market masteryRank(${xp})`);
    assert.equal(getMasteryRank(xp), backpackMasteryRank(xp), `backpack masteryRank(${xp})`);
  }

  const sample = { xp: 700, lifetimeXp: 1250, wins: 12, clutchWins: 1, ribbons: ['fire-mountain-victor'] };
  assert.deepEqual(deriveCardRibbons(sample), backpackDeriveRibbons(sample));
});

test('fresh v5 saves remain 100% sparse with zero extra passport keys until earned', () => {
  const fresh = createProfile({ now: NOW });
  for (const inst of fresh.instances) {
    assert.equal(Object.hasOwn(inst, 'lifetimeXp'), false);
    assert.equal(Object.hasOwn(inst, 'clutchWins'), false);
    assert.equal(Object.hasOwn(inst, 'ribbons'), false);
  }
  const snap = createSnapshot(fresh);
  assert.equal(snap.version, 3);
  assert.ok(Buffer.byteLength(JSON.stringify(snap), 'utf8') < 6000);
});

test('Lv.5 veteran lifetimeXp, Mastery Rank, clutchWins, and permanent Fire Mountain ribbons persist across hydrate & cloud snapshots', () => {
  let profile = createProfile({ now: NOW });
  const targetUid = profile.deckSlots[0].instanceIds[0];
  const targetCardId = getInstance(profile, targetUid).cardId;

  // Reach Lv.5 (700 XP): still sparse (lifetimeXp === 700 omitted)
  profile = setInstanceXP(profile, targetUid, MAX_CARD_XP);
  assert.equal(Object.hasOwn(getInstance(profile, targetUid), 'lifetimeXp'), false);
  assert.equal(getCardPassport(profile, targetUid).masteryRank, 1);

  // Win an expedition battle at <=3 HP with Lv.5 card -> veteran lifetimeXp grows to 720, clutchWins becomes 1
  const started = beginBattle(profile, { kind: 'expedition', nodeId: 'mist-gate', now: NOW });
  const settled = finishBattle(started.profile, {
    encounterId: started.encounter.id,
    winner: 'player',
    playedCardIds: [targetCardId],
    finalResources: { hp: 2, pills: 1 },
    now: NOW,
  });
  profile = settled.profile;

  const afterWin = getInstance(profile, targetUid);
  assert.equal(afterWin.xp, MAX_CARD_XP, 'effective combat XP stays strictly capped at 700 (zero P2W)');
  assert.equal(afterWin.level, 5);
  assert.equal(afterWin.lifetimeXp, 720, 'veteran lifetimeXp continues past Lv.5');
  assert.equal(afterWin.clutchWins, 1, 'win at <=3 HP records clutchWins');

  // Push veteran career XP past 1200 to earn Mastery Rank 2 (圓滿·2重)
  profile = awardInstanceXP(profile, [targetUid], 500, { win: true }).profile;
  const passport = getCardPassport(profile, targetUid);
  assert.equal(passport.lifetimeXp, 1220);
  assert.equal(passport.masteryRank, 2);
  assert.ok(passport.ribbons.includes('orig-master'));
  assert.ok(passport.ribbons.includes('lv5-perfected'));
  assert.ok(passport.ribbons.includes('clutch-hero'));

  // Practice battle never increments clutchWins or veteran lifetimeXp
  const prac = beginBattle(profile, { kind: 'practice', now: NOW });
  const pracEnd = finishBattle(prac.profile, {
    encounterId: prac.encounter.id,
    winner: 'player',
    playedCardIds: [targetCardId],
    finalResources: { hp: 1, pills: 0 },
    now: NOW,
  });
  assert.equal(getInstance(pracEnd.profile, targetUid).clutchWins, 1);
  assert.equal(getInstance(pracEnd.profile, targetUid).lifetimeXp, 1220);

  // Clearing Stage 3 of Fire Mountain Trial with owned deck permanently stamps fire-mountain-victor ribbon
  let fmProfile = pracEnd.profile;
  if (!fmProfile.cleared.includes('westward-3')) fmProfile.cleared.push('westward-3');
  fmProfile = hydrateProfile(fmProfile, { now: NOW });
  let run = startActivity(fmProfile, { route: 'owned', rng: () => 0.25, now: NOW });
  fmProfile = run.profile;
  for (let stage = 0; stage < 3; stage++) {
    const res = finishBattle(fmProfile, {
      encounterId: fmProfile.pending.id,
      winner: 'player',
      playedCardIds: [targetCardId],
      finalResources: { hp: 8, pills: 6 },
      now: NOW,
    });
    fmProfile = res.profile;
    if (stage < 2) {
      fmProfile = advanceActivity(fmProfile, {
        supply: 'life',
        expectedRunId: fmProfile.expansion.fireMountain.run.id,
        expectedStage: stage,
        now: NOW,
      }).profile;
    }
  }
  const fmInst = getInstance(fmProfile, targetUid);
  assert.deepEqual(fmInst.ribbons, ['fire-mountain-victor']);
  assert.ok(getCardPassport(fmProfile, targetUid).ribbons.includes('fire-mountain-victor'));

  // Round-trip cleanly through hydrateProfile + v3 cloud-save snapshot
  const snap = createSnapshot(fmProfile);
  const validated = validateSnapshot(snap);
  const restored = restoreSnapshot(validated, { now: NOW });
  const restoredInst = getInstance(restored, targetUid);
  assert.equal(restoredInst.lifetimeXp, fmInst.lifetimeXp);
  assert.equal(restoredInst.clutchWins, 1);
  assert.deepEqual(restoredInst.ribbons, ['fire-mountain-victor']);
});

test('cloud-save v3 rejects forged or non-canonical passport fields fail-closed', () => {
  let profile = createProfile({ now: NOW });
  const uid = profile.instances[0].uid;
  profile = setInstanceXP(profile, uid, MAX_CARD_XP);
  profile = awardInstanceXP(profile, [uid], 40, { win: true, clutch: true, ribbons: ['fire-mountain-victor'] }).profile;
  const baseSnap = createSnapshot(profile);

  // 1. lifetimeXp <= 700 must fail (sparse canonical rule)
  const lowLifetime = structuredClone(baseSnap);
  lowLifetime.profile.instances[0].lifetimeXp = 700;
  assert.throws(() => validateSnapshot(lowLifetime));

  // 2. lifetimeXp > 700 while xp < 700 must fail
  const mismatchXp = structuredClone(baseSnap);
  mismatchXp.profile.instances[0].xp = 200;
  mismatchXp.profile.instances[0].level = 3;
  mismatchXp.profile.instances[0].lifetimeXp = 900;
  assert.throws(() => validateSnapshot(mismatchXp));

  // 3. clutchWins exceeding wins must fail
  const badClutch = structuredClone(baseSnap);
  badClutch.profile.instances[0].clutchWins = badClutch.profile.instances[0].wins + 1;
  assert.throws(() => validateSnapshot(badClutch));

  // 4. Unknown or unsorted ribbons must fail
  const badRibbon = structuredClone(baseSnap);
  badRibbon.profile.instances[0].ribbons = ['not-a-ribbon'];
  assert.throws(() => validateSnapshot(badRibbon));

  const unsortedRibbons = structuredClone(baseSnap);
  unsortedRibbons.profile.instances[0].ribbons = ['fire-mountain-victor', 'clutch-hero'];
  assert.throws(() => validateSnapshot(unsortedRibbons));

  // 5. hydrateCollection cleans malformed passport fields monotonically without throwing
  const dirty = structuredClone(profile);
  dirty.instances[0].ribbons = ['fire-mountain-victor', 'bad-id', 'clutch-hero', 'fire-mountain-victor'];
  const cleaned = hydrateCollection(dirty, { now: NOW });
  assert.deepEqual(getInstance(cleaned, uid).ribbons, ['clutch-hero', 'fire-mountain-victor']);
  assert.ok(CARD_RIBBON_IDS.includes('fire-mountain-victor'));
});

test('Realm Obedience Sync matches market-core.mjs bit-for-bit across all cleared chapter counts', () => {
  assert.deepEqual(REALM_OBEDIENCE_CAPS, MARKET_REALM_CAPS);
  const nodes = ['mist-gate', 'jade-grove', 'ember-ridge', 'cloud-peak', 'thunder-ravine', 'celestial-gate'];
  const lv5Card = { xp: 700, level: 5 };
  for (let count = 0; count <= nodes.length; count++) {
    const p = { cleared: nodes.slice(0, count) };
    const expectedCap = marketEffectiveLevel(5, count);
    assert.equal(computeRealmObedienceCap(p), expectedCap, `cap mismatch at cleared=${count}`);
    assert.equal(getEffectiveExpeditionLevel(lv5Card, p, { traded: true }), expectedCap, `traded sync mismatch at cleared=${count}`);
    assert.equal(getEffectiveExpeditionLevel(lv5Card, p, { traded: false }), 5, `OT card must obey at full Lv.5 at cleared=${count}`);
  }
});
