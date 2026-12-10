import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import {
  CARD_TEMPERAMENTS,
  computeCardBattleXp,
  computeCardStateDigest,
  computeEffectiveExpeditionLevel,
  CrossPlatformMarket,
  FRIEND_TRADE_BOND,
  getMasteryRank,
  INITIAL_OWNER_BOND,
  MARKET_TRADE_BOND,
  sha256Utf8Hex,
  TRADED_XP_MULTIPLIER,
} from '../market-core.mjs';

test('Pure-JS SHA-256 matches Node crypto bit-for-bit across ASCII and UTF-8 Chinese strings', () => {
  for (const sample of ['', 'mythseal', '西行續卷 · 火焰山三連戰 👑', JSON.stringify({ xp: 700, ribbons: ['orig-master'] })]) {
    const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256Utf8Hex(sample), expected);
  }
});

test('Pokémon-style XP formula applies 1.5x Traded Boost, action bonuses, Practice=0, and Mastery Ranks past Lv.5', () => {
  const otWin = computeCardBattleXp({ mode: 'expedition', won: true, roundsWonByCard: 2, clutchWin: true, isTradedCard: false });
  assert.deepEqual(otWin, { baseXp: 20, roundBonus: 12, clutchBonus: 8, multiplier: 1.0, gainedXp: 40 });

  const tradedWin = computeCardBattleXp({ mode: 'expedition', won: true, roundsWonByCard: 2, clutchWin: true, isTradedCard: true });
  assert.deepEqual(tradedWin, { baseXp: 20, roundBonus: 12, clutchBonus: 8, multiplier: TRADED_XP_MULTIPLIER, gainedXp: 60 });

  const practice = computeCardBattleXp({ mode: 'practice', won: true, roundsWonByCard: 4, clutchWin: true, isTradedCard: true });
  assert.equal(practice.gainedXp, 0);

  assert.equal(getMasteryRank(699), 0);
  assert.equal(getMasteryRank(700), 1);
  assert.equal(getMasteryRank(1199), 1);
  assert.equal(getMasteryRank(1200), 2);
  assert.equal(getMasteryRank(2200), 4);
});

test('Realm Obedience Sync caps Expedition combat level for early chapters while keeping true card level & XP intact', () => {
  assert.equal(computeEffectiveExpeditionLevel(5, 0), 2);
  assert.equal(computeEffectiveExpeditionLevel(5, 1), 2);
  assert.equal(computeEffectiveExpeditionLevel(5, 2), 3);
  assert.equal(computeEffectiveExpeditionLevel(5, 3), 4);
  assert.equal(computeEffectiveExpeditionLevel(5, 4), 5);
  assert.equal(computeEffectiveExpeditionLevel(3, 1), 2);
  assert.equal(computeEffectiveExpeditionLevel(2, 4), 2);
});

test('Full Pokémon-grade lifecycle: OT birth DNA, battle growth, Stall/Friend-Code trade preservation, bond reset, and OT 1.0x return', () => {
  let clock = Date.parse('2026-12-03T08:00:00Z');
  const market = new CrossPlatformMarket({ nowFn: () => new Date(clock) });

  market.registerAccount({ accountId: 'ios-ot', handle: '青燈原主', platform: 'ios', startingCoins: 600, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'steam-trainer', handle: '霧隱旅人', platform: 'steam', startingCoins: 600, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'web-collector', handle: '雲闕藏家', platform: 'web', startingCoins: 600, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });

  // 1. Birth DNA stamped at grant
  const wukong = market.grantCard({
    ownerId: 'ios-ot',
    templateId: 'wukong',
    printingId: 'wx01-005-aa1',
    xp: 670,
    appearances: 9,
    wins: 9,
    origin: '西行續卷 · 火焰山',
  });
  const baigu = market.grantCard({
    ownerId: 'steam-trainer',
    templateId: 'baigu',
    printingId: 'wx01-009-laa1',
    xp: 50,
    appearances: 2,
    wins: 1,
    origin: '白骨嶺初遇',
  });

  assert.equal(wukong.originalOwnerId, 'ios-ot');
  assert.equal(wukong.originalOwnerHandle, '青燈原主');
  assert.equal(wukong.birthPlatform, 'ios');
  assert.ok(CARD_TEMPERAMENTS.includes(wukong.temperament));
  assert.equal(wukong.bond, INITIAL_OWNER_BOND);
  assert.equal(wukong.stateDigest, computeCardStateDigest(wukong));

  // 2. OT wins 10th match -> hits Lv.5 (700 XP), lifetimeXp=710 (Mastery 1), earns orig-master + lv5-perfected + veteran-10 + clutch-hero!
  const b1 = market.recordCardBattle({
    actorId: 'ios-ot',
    assetId: wukong.assetId,
    mode: 'expedition',
    won: true,
    roundsWonByCard: 2,
    clutchWin: true,
    fireMountainClear: true,
    idempotencyKey: 'ot-win-10',
  });
  assert.equal(b1.isTradedCard, false);
  assert.equal(b1.xpBreakdown.gainedXp, 40);
  assert.equal(b1.asset.xp, 700);
  assert.equal(b1.asset.lifetimeXp, 710);
  assert.equal(b1.asset.level, 5);
  assert.equal(b1.masteryRank, 1);
  assert.equal(b1.asset.bond, INITIAL_OWNER_BOND + 6);
  for (const r of ['orig-master', 'lv5-perfected', 'veteran-10', 'clutch-hero', 'fire-mountain-victor']) {
    assert.ok(b1.asset.ribbons.includes(r), `Expected ribbon ${r}`);
  }

  // 3. Listing + cancelling must leave Birth DNA, Living History, Bond, and stateDigest bit-for-bit unchanged!
  const digestBeforeList = b1.asset.stateDigest;
  const listed = market.createListing({
    actorId: 'ios-ot',
    assetId: wukong.assetId,
    priceCoins: 350,
    platform: 'ios',
    idempotencyKey: 'list-cancel-test',
  });
  market.cancelListing({ actorId: 'ios-ot', listingId: listed.listingId, idempotencyKey: 'cancel-test' });
  assert.equal(market.assets.get(wukong.assetId).stateDigest, digestBeforeList);

  // 4. Friend Trade Code swap (iOS -> Steam, 0% fee): preserves 100% of XP/lifetimeXp/OT/ribbons, stamps oathbound-traveler + cross-realm-voyager, sets friend bond = 25!
  const fc = market.createFriendTradeCode({
    actorId: 'ios-ot',
    offeredAssetIds: [wukong.assetId],
    wantTemplateId: 'baigu',
    platform: 'ios',
    idempotencyKey: 'fc-wukong',
  });
  market.redeemFriendTradeCode({
    actorId: 'steam-trainer',
    code: fc.code,
    counterAssetIds: [baigu.assetId],
    platform: 'steam',
    idempotencyKey: 'fc-redeem',
  });

  const pAfterFriend = market.getCardPassport(wukong.assetId, { viewerClearedChapters: 1 });
  assert.equal(pAfterFriend.birthDna.originalOwnerId, 'ios-ot');
  assert.equal(pAfterFriend.birthDna.birthPlatform, 'ios');
  assert.equal(pAfterFriend.birthDna.temperament, wukong.temperament);
  assert.equal(pAfterFriend.livingHistory.xp, 700);
  assert.equal(pAfterFriend.livingHistory.lifetimeXp, 710);
  assert.equal(pAfterFriend.livingHistory.wins, 10);
  assert.equal(pAfterFriend.livingHistory.tradeCount, 1);
  assert.equal(pAfterFriend.livingHistory.ownerHistory.length, 1);
  assert.equal(pAfterFriend.livingHistory.ownerHistory[0].handle, '青燈原主');
  assert.equal(pAfterFriend.holderState.bond, FRIEND_TRADE_BOND);
  assert.equal(pAfterFriend.holderState.isTradedCard, true);
  assert.equal(pAfterFriend.holderState.xpMultiplier, 1.5);
  assert.equal(pAfterFriend.holderState.effectiveExpeditionLevel, 2, 'Chapter 1 holder syncs Lv.5 traded card to Lv.2 while preserving Lv.5 state');
  assert.ok(pAfterFriend.livingHistory.ribbons.some(r => r.id === 'orig-master'));
  assert.ok(pAfterFriend.livingHistory.ribbons.some(r => r.id === 'oathbound-traveler'));
  assert.ok(pAfterFriend.livingHistory.ribbons.some(r => r.id === 'cross-realm-voyager'));
  assert.equal(pAfterFriend.digestValid, true);

  // 5. Traded owner (steam-trainer) battles with Wukong -> earns 1.5x Traded XP Boost (+60 lifetimeXp -> 770)!
  const bTraded = market.recordCardBattle({
    actorId: 'steam-trainer',
    assetId: wukong.assetId,
    mode: 'expedition',
    won: true,
    roundsWonByCard: 2,
    clutchWin: true,
    idempotencyKey: 'steam-traded-win',
  });
  assert.equal(bTraded.isTradedCard, true);
  assert.equal(bTraded.xpBreakdown.gainedXp, 60);
  assert.equal(bTraded.asset.xp, 700, 'Combat XP stays capped at 700 (zero P2W)');
  assert.equal(bTraded.asset.lifetimeXp, 770, 'Veteran lifetimeXp grows uncapped');
  assert.equal(bTraded.asset.bond, FRIEND_TRADE_BOND + 6);

  // 6. After 24h cooldown, steam-trainer sells Wukong back to ios-ot via Stall -> bond resets to 10, tradeCount=2,
  //    AND because ownerId === originalOwnerId again, XP multiplier cleanly reverts to 1.0x (anti-bounce-farming)!
  clock += 25 * 3600 * 1000;
  const stall = market.createListing({
    actorId: 'steam-trainer',
    assetId: wukong.assetId,
    priceCoins: 300,
    platform: 'steam',
    idempotencyKey: 'return-list',
  });
  market.buyListing({
    actorId: 'ios-ot',
    listingId: stall.listingId,
    buyerPlatform: 'ios',
    idempotencyKey: 'return-buy',
  });
  const pReturned = market.getCardPassport(wukong.assetId);
  assert.equal(pReturned.holderState.isTradedCard, false);
  assert.equal(pReturned.holderState.xpMultiplier, 1.0, 'Returning card to Original Trainer reverts XP boost to 1.0x');
  assert.equal(pReturned.holderState.bond, MARKET_TRADE_BOND);
  assert.equal(pReturned.livingHistory.tradeCount, 2);
  assert.equal(pReturned.livingHistory.ownerHistory.length, 2);
  assert.equal(pReturned.livingHistory.lifetimeXp, 770);
  assert.equal(pReturned.digestValid, true);
});

test('HTTP /api/v1/ledger/market/assets/:id/passport strips internal auth IDs (LG2) and rejects removed client-reported /battle (LG4)', async () => {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket();
  market.registerAccount({ accountId: 'u-web', handle: '雲闕藏家', platform: 'web', startingCoins: 400, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  const card = market.grantCard({ ownerId: 'u-web', templateId: 'nezha', xp: 70, appearances: 2, wins: 2, origin: '東海試煉' });

  // Server-side engine progression works internally when called by authoritative match settlement.
  const bBody = market.recordCardBattle({
    actorId: 'u-web',
    assetId: card.assetId,
    mode: 'expedition',
    won: true,
    roundsWonByCard: 1,
    clutchWin: false,
    idempotencyKey: 'server-battle-1',
  });
  assert.equal(bBody.leveledUp, true);
  assert.equal(bBody.previousLevel, 1);
  assert.equal(bBody.newLevel, 2);
  assert.equal(bBody.xpBreakdown.gainedXp, 26);

  const handler = createLedgerHandler({
    ledger,
    market,
    authenticate: async () => ({ id: 'u-web', platform: 'web' }),
  });
  // No App Review account in this harness: declare the OD9 sandbox off (trade writes fail closed otherwise).
  const env = { LEDGER_ENABLED: 'true', APP_ORIGIN: 'https://mythseal.com', REVIEW_TRADING_SANDBOX: 'off' };

  // LG4: Client-reported HTTP POST /battle MUST be removed (404).
  const battleRes = await handler(
    new Request(`https://mythseal.com/api/v1/ledger/market/assets/${card.assetId}/battle`, {
      method: 'POST',
      headers: {
        origin: 'https://mythseal.com',
        'content-type': 'application/json',
        'idempotency-key': 'http-battle-1',
      },
      body: JSON.stringify({ mode: 'expedition', won: true, roundsWonByCard: 1, clutchWin: false }),
    }),
    env,
  );
  assert.equal(battleRes.status, 404);

  const passRes = await handler(
    new Request(`https://mythseal.com/api/v1/ledger/market/assets/${card.assetId}/passport?chapters=1`),
    env,
  );
  assert.equal(passRes.status, 200);
  const pass = await passRes.json();
  assert.equal(pass.livingHistory.xp, 96);
  assert.equal(pass.livingHistory.level, 2);
  assert.equal(pass.holderState.effectiveExpeditionLevel, 2);
  assert.equal(pass.digestValid, true);
  assert.equal(pass.birthDna.originalOwnerId, undefined, 'LG2: passport HTTP must not expose originalOwnerId');
  assert.equal(pass.holderState.ownerId, undefined, 'LG2: passport HTTP must not expose ownerId');
});
