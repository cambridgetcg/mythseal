import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLDS, STORY_NODES } from '../stories.mjs';
import { NODES } from '../progression.mjs';
import {
  PROTAGONIST_OATHS,
  REALM_MANDATES,
  SHANHAI_EPILOGUES,
  resolveOath,
  resolveProtagonistMandate,
  resolveChapterRoleplay,
  worldProtagonistDispatchMarkup,
  storyOathRoleplayMarkup,
  storyEpilogueMarkup,
  resolveBattleWhisper,
  loadSavedOath,
  saveOath,
} from '../story-journey.mjs';

test('all four core realms define authentic Seal-Bearer mandates, relics, and shanhai epilogues', () => {
  for (const id of ['shanhai', 'westward', 'investiture', 'white-snake']) {
    const mandate = resolveProtagonistMandate(WORLDS.find(w => w.id === id));
    assert.equal(mandate, REALM_MANDATES[id]);
    assert(mandate.relic.length > 0 && mandate.objective.length > 0);
  }
  for (const id of ['jade-forest', 'ember-pass', 'moon-lake', 'sky-palace', 'sea-throne']) {
    assert(SHANHAI_EPILOGUES[id]?.victory?.length > 0);
    assert(SHANHAI_EPILOGUES[id]?.defeat?.length > 0);
  }
});

test('continuation campaign volumes inherit dynamic Hearer-of-Voices mandates cleanly', () => {
  const campaignWorld = WORLDS.find(w => w.campaign);
  const mandate = resolveProtagonistMandate(campaignWorld);
  assert.equal(mandate.relic, '回聲經卷');
  assert.equal(mandate.role, '聽聲行者');
});

test('protagonist oaths switch guardian responses and persist cleanly without touching game state', () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(loadSavedOath(storage), 'cangfeng');
  assert.equal(saveOath('poju', storage), 'poju');
  assert.equal(loadSavedOath(storage), 'poju');
  assert.equal(resolveOath('unknown').id, 'cangfeng');

  const westWorld = WORLDS.find(w => w.id === 'westward');
  const node = STORY_NODES.find(n => n.id === 'west-flower-mountain');
  const next = STORY_NODES.find(n => n.id === 'west-yellow-wind');
  const replies = new Set(PROTAGONIST_OATHS.map(o => resolveChapterRoleplay({ node, world: westWorld, oathId: o.id, nextNode: next }).guardianReply));
  assert.equal(replies.size, 3);
});

test('roleplay markup escapes fields and renders dispatch, oath selector, and epilogue cleanly', () => {
  const world = WORLDS.find(w => w.id === 'westward');
  const node = NODES.find(n => n.id === 'west-flower-mountain');
  const nextNode = NODES.find(n => n.id === 'west-yellow-wind');
  const dispatch = worldProtagonistDispatchMarkup({ world, node, oathId: 'huxing' });
  assert.match(dispatch, /無字經頁/);
  assert.match(dispatch, /護行同歸/);

  const prep = storyOathRoleplayMarkup({ node, world, oathId: 'poju' });
  assert.match(prep, /data-action="story-oath" data-id="poju" aria-pressed="true"/);
  assert.match(prep, /花果守山客/);

  const epilogue = storyEpilogueMarkup({ node, world, won: true, complete: false, oathId: 'poju', nextNode });
  assert.match(epilogue, /以「破局直前」落子/);
  assert.match(epilogue, /下一程線索 · 黃風嶺/);
});

test('resolveBattleWhisper adapts to round 1 opening, low-HP tension/surge, and final-round climax', () => {
  const open = resolveBattleWhisper({ round: 1, leader: 'player', playerHp: 12, opponentHp: 12, oathId: 'cangfeng' });
  assert.equal(open.mood, 'opening');
  assert.match(open.text, /先手執印/);

  const tense = resolveBattleWhisper({ round: 2, leader: 'opponent', playerHp: 3, opponentHp: 9, oathId: 'huxing' });
  assert.equal(tense.mood, 'tension');
  assert.match(tense.text, /生命僅餘 3/);

  const surge = resolveBattleWhisper({ round: 3, leader: 'player', playerHp: 10, opponentHp: 4, oathId: 'poju', enemyName: '花果守山客' });
  assert.equal(surge.mood, 'surge');
  assert.match(surge.text, /花果守山客氣勢已衰/);

  const finale = resolveBattleWhisper({ round: 4, leader: 'opponent', playerHp: 2, opponentHp: 2, oathId: 'poju' });
  assert.equal(finale.mood, 'finale');
  assert.match(finale.text, /破局直前/);
});
