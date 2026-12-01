import test from 'node:test';
import assert from 'node:assert/strict';
import { getCard } from '../engine.mjs';
import { PRINTINGS, WX01_PRINTINGS } from '../printing-catalogue.mjs';
import { cardPresentation, cardArtStyle, printFrameMarkup, leaderInstance } from '../card-presentation.mjs';
import { backpackMarkup, instanceMarkup } from '../backpack-ui.mjs';
import { lobbyMarkup } from '../navigation-ui.mjs';
import { createProfile, buyWX01Box } from '../progression.mjs';
import { packReceiptMarkup, wx01MarketMarkup, wx01OddsMarkup, wx01RedeemMarkup } from '../pack-ui.mjs';

const cardMarkup = (card, options = {}) => `<div data-card-id="${card.id}" data-print-id="${options.printId || 'default'}" data-instance-id="${options.instanceId || ''}"></div>`;
const fresh = () => createProfile({ now: '2026-09-22T12:00:00Z' });

test('every legacy and WX-01 printing resolves its own atlas cell or full image without changing rules', () => {
  assert.equal(WX01_PRINTINGS.length, 29);
  for (const print of PRINTINGS) {
    const card = getCard(print.cardId), before = structuredClone(card);
    const result = cardPresentation(card, { printId: print.id });
    assert.equal(result.printId, print.id);
    assert.equal(result.treatment, print.treatment);
    assert(result.artStyle.includes(print.art.src));
    assert(result.label.includes(print.name));
    assert.deepEqual(card, before);
  }
  assert.match(cardArtStyle('wukong'), /background-position:33\.33333333333333% 0%;background-size:400% 300%/);
  assert.match(cardArtStyle('liuer'), /background-position:100% 100%;background-size:200% 200%/);
  assert.match(cardArtStyle('wukong', { printId: 'wx01-005-ink1' }), /wukong-ink\.webp.*background-size:cover/);
  assert.match(cardArtStyle('wukong', { printId: 'wx01-005-ink1', size: 'thumb' }), /wukong-ink\.thumb\.webp.*background-size:cover/);
  assert.match(cardPresentation('wukong', { printId: 'wx01-005-ink1' }).thumbStyle, /wukong-ink\.thumb\.webp/);
  assert.equal(cardPresentation('wukong').printId, 'legacy/wukong');
  assert.equal(cardPresentation('wukong', { printId: 'wx01-005-base' }).printId, 'wx01-005-base');
  assert.throws(() => cardPresentation('wukong', { printId: 'wx01-001-aa1' }), /不相符/);
  assert.throws(() => cardPresentation('wukong', { printId: 'unknown' }), /找不到/);
});

test('frames identify five treatments separately from the unchanged rarity and faction', () => {
  assert.equal(printFrameMarkup('wukong'), '');
  for (const id of ['wx01-005-aa1', 'wx01-005-laa1', 'wx01-005-ink1', 'wx01-005-tr1']) {
    const markup = printFrameMarkup('wukong', { printId: id });
    assert.match(markup, /class="print-treatment-mark"/);
    assert.match(markup, /aria-hidden="true"/);
    assert(!markup.includes('data-rarity'));
  }
});

test('bag, passport, saved decks, draft tray and lobby carry the exact owned printing', () => {
  const profile = fresh(), instance = profile.instances[1];
  instance.cardId = 'wukong'; instance.printId = 'wx01-005-ink1';
  const uid = instance.uid;
  const bag = backpackMarkup(profile, { tab: 'cards' }, cardMarkup);
  assert(bag.includes(`data-print-id="wx01-005-ink1" data-instance-id="${uid}"`));
  const passport = instanceMarkup(profile, uid, cardMarkup);
  assert(passport.includes('data-print-id="wx01-005-ink1"'));
  assert(passport.includes('墨卷 INK · 孫悟空 · 大鬧天宮'));
  const draft = backpackMarkup(profile, { tab: 'decks', draftInstanceIds: [uid] }, cardMarkup);
  assert.equal((draft.match(/class="bag-face" data-print-id="wx01-005-ink1"/g) || []).length, 2);
  const lobby = lobbyMarkup(profile, cardMarkup);
  assert(lobby.includes('class="lobby-card-portrait" aria-hidden="true" data-print-id="wx01-005-ink1"'));
  assert(lobby.includes(`data-print-id="wx01-005-ink1" data-instance-id="${uid}"`));
});

test('cosmetic leader requires an owned Leader Art UID and offers no battle mechanics', () => {
  const profile = fresh(), instance = profile.instances[1];
  instance.cardId = 'wukong'; instance.printId = 'wx01-005-laa1';
  profile.wx01 = { ...(profile.wx01 || {}), leaderInstanceId: instance.uid };
  assert.equal(leaderInstance(profile)?.uid, instance.uid);
  assert(lobbyMarkup(profile, cardMarkup).includes('class="lobby-leader"'));
  const passport = instanceMarkup(profile, instance.uid, cardMarkup);
  assert(passport.includes('data-action="set-leader" data-id=""'));
  assert(passport.includes('不改變任何對弈能力'));
  assert(!instanceMarkup(profile, instance.uid, cardMarkup, { readOnly: true }).includes('data-action="set-leader"'));
  instance.printId = 'wx01-005-aa1';
  assert.equal(leaderInstance(profile), null);
});

test('market and odds disclose conditional next-pack chance and redemption uses catalogue print identities', () => {
  const profile = fresh(); profile.wx01 = { ...profile.wx01, dry: 11, opened: 11, seals: 100, storyClaimed: false };
  assert(wx01MarketMarkup(profile, cardMarkup).includes('100%'));
  assert(wx01OddsMarkup(profile).includes('96.2%'));
  const choice = wx01RedeemMarkup(profile, cardMarkup, { treatment: 'leader' });
  assert.equal((choice.match(/data-action="redeem-print"/g) || []).length, 4);
  assert(choice.includes('data-id="wx01-005-laa1"'));
  assert(!choice.includes('data-id="wx01-005-tr1"'));
  const story = wx01RedeemMarkup(profile, cardMarkup, { story: true });
  assert.equal((story.match(/data-action="claim-story-print"/g) || []).length, 6);
  assert.equal((story.match(/data-action="claim-story-print"[^>]* disabled/g) || []).length, 6);
});

test('accepted receipt cards remain hidden and cannot be mistaken for a new grant', () => {
  const receipt = { id: 'wx01-1', kind: 'redeem', mode: 'ink', sealsEarned: 0, cards: [{ cardId: 'wukong', printId: 'wx01-005-ink1', instanceId: 'card-000050', rarity: 'epic' }] };
  const before = structuredClone(receipt), markup = packReceiptMarkup(receipt, cardMarkup);
  assert(markup.includes('data-receipt-id="wx01-1"'));
  assert(markup.includes('data-pack-face hidden'));
  assert(markup.includes('data-action="pack-ack" data-id="wx01-1" hidden'));
  assert(markup.includes('揭曉不會再次扣款'));
  assert.deepEqual(receipt, before);
});

test('box choices disclose exact prices/cards/seals and disable only unaffordable sizes', () => {
  const profile = fresh(); profile.coins = 3600;
  const markup = wx01MarketMarkup(profile, cardMarkup);
  const twelve = markup.match(/<button[^>]*data-action="buy-box"[^>]*data-packs="12"[^>]*>/)[0];
  const twentyFour = markup.match(/<button[^>]*data-action="buy-box"[^>]*data-packs="24"[^>]*>/)[0];
  assert(!twelve.includes(' disabled'));
  assert(twentyFour.includes(' disabled'));
  assert(twelve.includes('3,600 金幣'));
  assert(twentyFour.includes('7,200 金幣'));
  assert(markup.includes('36 張戰卡 · 12 西行印'));
  assert(markup.includes('72 張戰卡 · 24 西行印'));
  assert(markup.includes('與單匣同價、同機率'));
});

test('real box receipts render all exact copies grouped into saved packs with an honest hit summary', () => {
  for (const packs of [12, 24]) {
    const profile = fresh(); profile.coins = 10000;
    const result = buyWX01Box(profile, { packs, rng: () => packs === 12 ? .1 : .9999, now: '2026-09-22T12:00:00Z' });
    const before = structuredClone(result.receipt), markup = packReceiptMarkup(result.receipt, cardMarkup);
    assert.equal((markup.match(/data-box-panel="/g) || []).length, packs);
    assert.equal((markup.match(/data-summary-pack="/g) || []).length, packs);
    assert.equal((markup.match(/data-summary-instance="/g) || []).length, packs * 3);
    for (const card of result.receipt.cards) {
      assert(markup.includes(`data-summary-instance="${card.instanceId}" data-print-id="${card.printId}"`));
    }
    assert(markup.includes('data-box-overview hidden'));
    assert(markup.includes('data-action="box-next" hidden'));
    assert(markup.includes(`data-action="pack-ack" data-id="${result.receipt.id}" hidden`));
    assert(markup.includes(`${packs * 3} 張戰卡 · ${packs === 12 ? 1 : 72} 張特別畫作`));
    assert.deepEqual(result.receipt, before);
  }
});


test('ticket receipts identify free funding and final campaign AA choice remains separate from the old four stages', () => {
  const profile=fresh(), grant={id:'campaign:westward-echo:aa',kind:'aa',printId:null,source:'westward-echo'};
  profile.expansion.grants.push(grant);
  const choice=wx01RedeemMarkup(profile,cardMarkup,{grant});
  assert.equal((choice.match(/data-action="expansion-claim-print"/g)||[]).length,6);
  assert.equal((choice.match(/data-grant="campaign:westward-echo:aa"/g)||[]).length,6);
  assert(!choice.includes(' disabled'));
  assert(!choice.includes('claim-story-print'));
  assert.equal(profile.wx01.storyClaimed,false);
  const receipt={id:'wx01-1',kind:'ticket',mode:'ordinary',sealsEarned:1,cards:[{cardId:'wukong',printId:'wx01-005-base',instanceId:'card-000050',rarity:'epic'}]};
  const markup=packReceiptMarkup(receipt,cardMarkup);
  assert(markup.includes('旅途贈券'));
  assert(markup.includes('使用秘匣券 1 張，未扣金幣'));
  assert(markup.includes('西行印 +1'));
});
