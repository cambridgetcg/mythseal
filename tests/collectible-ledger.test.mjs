import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import {
  AuthoritativeLedger,
  BATTLE_COINS_DRAW,
  BATTLE_COINS_LOSS,
  BATTLE_COINS_WIN,
  BATTLE_XP_DRAW,
  BATTLE_XP_LOSS,
  BATTLE_XP_WIN,
  ChainOwnershipIndex,
  LedgerError,
  assertNotUntrustedClientSave,
} from '../server/authoritative-ledger.mjs';
import {
  buildCanonicalCardMetadata,
  hashGrowthCheckpointTypedData,
  hashMintClaimTypedData,
  keccak256String,
} from '../server/collectible-protocol.mjs';
import { NATIVE_EXCLUDED, PUBLIC_FILES } from '../tools/build.mjs';

function seededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function playToFinish(ledger, { actorId, matchId, playerHand, rng, prefix }) {
  let state = { status: 'playing', usedCards: [] };
  for (let round = 0; round < 4 && state.status === 'playing'; round++) {
    const cardId = playerHand[round];
    state = ledger.submitTurn({
      actorId,
      matchId,
      move: { cardId, pills: round === 0 ? 3 : 2, fury: false },
      idempotencyKey: `${prefix}-turn-${round}`,
      rng,
    });
  }
  return state;
}

test('untrusted local saves, local UIDs, and client-claimed wins/XP are rejected fail-closed', () => {
  assert.throws(
    () => assertNotUntrustedClientSave({ format: 'mythseal.offline-journey', profile: {} }),
    err => err instanceof LedgerError && err.code === 'UNTRUSTED_LOCAL_SAVE',
  );
  assert.throws(
    () => assertNotUntrustedClientSave({ winner: 'player' }),
    err => err instanceof LedgerError && err.code === 'UNTRUSTED_CLIENT_CLAIM',
  );
  assert.throws(
    () => assertNotUntrustedClientSave({ assetId: 'card-000001' }),
    err => err instanceof LedgerError && err.code === 'LOCAL_UID_REJECTED',
  );

  const ledger = new AuthoritativeLedger();
  assert.throws(
    () =>
      ledger.grantStarterRoster({
        actorId: 'acct-a',
        idempotencyKey: 'starter-bad',
        payload: { format: 'mythseal.offline-journey', profile: { version: 5 } },
      }),
    err => err.code === 'UNTRUSTED_LOCAL_SAVE',
  );
});

test('P1/M1-M2 authoritative battle settles once, enforces idempotency, and locks participating copies', () => {
  const rng = seededRng(1337);
  const ledger = new AuthoritativeLedger({ nowFn: () => new Date('2026-12-01T21:00:00Z') });

  const starter1 = ledger.grantStarterRoster({ actorId: 'acct-a', idempotencyKey: 'init-a' });
  // Exact replay returns identical receipt.
  const starterReplay = ledger.grantStarterRoster({ actorId: 'acct-a', idempotencyKey: 'init-a' });
  assert.deepEqual(starterReplay, starter1);
  // Reused key with different payload fails closed with 409 IDEMPOTENCY_CONFLICT.
  assert.throws(
    () => ledger.grantStarterRoster({ actorId: 'acct-a', idempotencyKey: 'init-a', startingCoins: 999 }),
    err => err.code === 'IDEMPOTENCY_CONFLICT' && err.status === 409,
  );

  const match = ledger.startMatch({
    actorId: 'acct-a',
    idempotencyKey: 'match-1-start',
    rng,
  });
  assert.equal(match.round, 1);
  assert.equal(match.playerHand.length, 4);

  // Concurrent match using locked copies MUST be rejected.
  assert.throws(
    () => ledger.startMatch({ actorId: 'acct-a', idempotencyKey: 'match-concurrent', rng }),
    err => err.code === 'ASSET_IN_MATCH' && err.status === 409,
  );

  // Settling before finish MUST fail.
  assert.throws(
    () => ledger.settleMatch({ actorId: 'acct-a', matchId: match.matchId, idempotencyKey: 'settle-early' }),
    err => err.code === 'MATCH_NOT_FINISHED',
  );

  const endState = playToFinish(ledger, {
    actorId: 'acct-a',
    matchId: match.matchId,
    playerHand: match.playerHand,
    rng,
    prefix: 'm1',
  });
  assert.equal(endState.status, 'finished');

  const settlement = ledger.settleMatch({
    actorId: 'acct-a',
    matchId: match.matchId,
    idempotencyKey: 'settle-1',
  });
  const expectedXp =
    settlement.outcome === 'player' ? BATTLE_XP_WIN : settlement.outcome === 'draw' ? BATTLE_XP_DRAW : BATTLE_XP_LOSS;
  const expectedCoins =
    settlement.outcome === 'player'
      ? BATTLE_COINS_WIN
      : settlement.outcome === 'draw'
        ? BATTLE_COINS_DRAW
        : BATTLE_COINS_LOSS;

  assert.equal(settlement.coinDelta, expectedCoins);
  assert.equal(settlement.awardedAssets.length, endState.usedCards.length);
  for (const awarded of settlement.awardedAssets) {
    assert.equal(awarded.xpDelta, expectedXp);
    assert.equal(awarded.xp, expectedXp);
  }

  // Duplicate settlement with a brand-new idempotency key MUST NOT grant extra XP or coins.
  const duplicateSettlement = ledger.settleMatch({
    actorId: 'acct-a',
    matchId: match.matchId,
    idempotencyKey: 'settle-1-retry-new-key',
  });
  assert.deepEqual(duplicateSettlement, settlement);
  assert.equal(ledger.getAccountSnapshot('acct-a').coins, expectedCoins);
});

test('T0/M3 off-chain P2P trading conserves earned coins and preserves exact assetId, XP, and provenance', () => {
  const rng = seededRng(2026);
  const ledger = new AuthoritativeLedger({ nowFn: () => new Date('2026-12-01T21:10:00Z') });

  ledger.grantStarterRoster({ actorId: 'seller', idempotencyKey: 'init-seller', startingCoins: 100 });
  ledger.grantStarterRoster({ actorId: 'buyer', idempotencyKey: 'init-buyer', startingCoins: 500 });
  // Decision 3 (b): the legacy in-memory trade path applies the same 24 h account-age rule as the markets.
  assert.throws(
    () => ledger.createTradeListing({ actorId: 'seller', assetId: 'ms-asset-000001', priceCoins: 50, idempotencyKey: 'too-new' }),
    err => err.code === 'TRADE_ACCOUNT_TOO_NEW' && err.status === 403 && err.details.retryAfterSeconds === 86400,
  );
  for (const id of ['seller', 'buyer']) ledger.accounts.get(id).createdAt = '2026-11-01T00:00:00.000Z';

  // Grant a tradable spare earned copy of wukong to seller and train it in an authoritative match.
  const spare = ledger.grantEarnedAsset({
    actorId: 'seller',
    templateId: 'wukong',
    origin: 'campaign-first-clear',
    idempotencyKey: 'grant-wukong',
  });
  const sellerStarter = ledger.getAccountSnapshot('seller').activeDeckAssetIds;
  // Replace 4-star chiling (slot 1) with 5-star wukong so total stars = 24 - 4 + 5 = 25 (legal deck).
  const matchDeck = [sellerStarter[0], spare.assetId, ...sellerStarter.slice(2)];
  const m = ledger.startMatch({
    actorId: 'seller',
    deckAssetIds: matchDeck,
    idempotencyKey: 'train-match',
    rng,
  });

  // Listing a card while locked in_match MUST fail.
  assert.throws(
    () =>
      ledger.createTradeListing({
        actorId: 'seller',
        assetId: spare.assetId,
        priceCoins: 200,
        idempotencyKey: 'list-while-in-match',
      }),
    err => err.code === 'ASSET_UNAVAILABLE',
  );

  // Finish & settle match.
  playToFinish(ledger, { actorId: 'seller', matchId: m.matchId, playerHand: m.playerHand, rng, prefix: 'tr' });
  ledger.settleMatch({ actorId: 'seller', matchId: m.matchId, idempotencyKey: 'train-settle' });

  // Active-deck card cannot be listed.
  assert.throws(
    () =>
      ledger.createTradeListing({
        actorId: 'seller',
        assetId: sellerStarter[0],
        priceCoins: 100,
        idempotencyKey: 'list-active-deck',
      }),
    err => err.code === 'ASSET_IN_ACTIVE_DECK',
  );

  const preTradeAsset = ledger.assets.get(spare.assetId);
  const preTotalCoins =
    ledger.getAccountSnapshot('seller').coins + ledger.getAccountSnapshot('buyer').coins;

  // List, cancel, then re-list.
  const l1 = ledger.createTradeListing({
    actorId: 'seller',
    assetId: spare.assetId,
    priceCoins: 250,
    idempotencyKey: 'list-1',
  });
  const cancelled = ledger.cancelTradeListing({
    actorId: 'seller',
    listingId: l1.listingId,
    idempotencyKey: 'cancel-1',
  });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(ledger.assets.get(spare.assetId).custody, 'owned');

  const l2 = ledger.createTradeListing({
    actorId: 'seller',
    assetId: spare.assetId,
    priceCoins: 250,
    idempotencyKey: 'list-2',
  });

  // Self-trade MUST be rejected.
  assert.throws(
    () => ledger.fillTradeListing({ actorId: 'seller', listingId: l2.listingId, idempotencyKey: 'self-buy' }),
    err => err.code === 'SELF_TRADE_FORBIDDEN' && err.status === 403,
  );

  const trade = ledger.fillTradeListing({
    actorId: 'buyer',
    listingId: l2.listingId,
    idempotencyKey: 'buyer-fill-1',
  });
  assert.equal(trade.assetId, spare.assetId);
  assert.equal(trade.preservedXp, preTradeAsset.xp);
  assert.equal(trade.preservedLevel, preTradeAsset.level);

  // Conservation of coins & unique card ownership.
  const postTotalCoins =
    ledger.getAccountSnapshot('seller').coins + ledger.getAccountSnapshot('buyer').coins;
  assert.equal(postTotalCoins, preTotalCoins);
  assert.equal(
    ledger.getAccountSnapshot('seller').assets.some(a => a.assetId === spare.assetId),
    false,
  );
  const bought = ledger.getAccountSnapshot('buyer').assets.find(a => a.assetId === spare.assetId);
  assert.ok(bought);
  assert.equal(bought.xp, preTradeAsset.xp);
  assert.equal(bought.provenance.at(-1).type, 'p2p-trade');
});

test('SIWE wallet link, one-way Seal to Chain, reorg-safe index, and battle-vs-transfer race voiding', async () => {
  const playerAWallet = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
  const playerBWallet = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
  const contractAddress = '0x1111111111111111111111111111111111111111';

  const ledger = new AuthoritativeLedger({
    chainId: 84532,
    contractAddress,
    nowFn: () => new Date('2026-12-01T21:20:00Z'),
    editions: [
      {
        editionId: 'wx01-wukong-first-art',
        templateId: 'wukong',
        artManifestUri: 'ipfs://bafybeiwukongartmanifestv1',
        imageUri: 'ipfs://bafybeiwukongimagev1/wukong.webp',
        cap: 1,
      },
    ],
  });

  ledger.grantStarterRoster({ actorId: 'acct-a', idempotencyKey: 'a-init' });
  ledger.grantStarterRoster({ actorId: 'acct-b', idempotencyKey: 'b-init' });
  // Both accounts predate the 24 h trading age (Decision 3 (b)), so the listing checks below reach the card rules.
  for (const id of ['acct-a', 'acct-b']) ledger.accounts.get(id).createdAt = '2026-11-01T00:00:00.000Z';

  // Cryptographic SIWE wallet linking for A & B.
  const chA = ledger.issueWalletLinkChallenge({
    actorId: 'acct-a',
    address: playerAWallet.address,
    domain: 'mythseal.com',
    uri: 'https://mythseal.com/api/v1/wallet/link',
  });
  const sigA = await playerAWallet.signMessage({ message: chA.message });
  const linkedA = await ledger.confirmWalletLink({
    actorId: 'acct-a',
    nonce: chA.nonce,
    message: chA.message,
    signature: sigA,
  });
  assert.equal(linkedA.address, playerAWallet.address);

  // Replaying same SIWE nonce MUST fail.
  await assert.rejects(
    () =>
      ledger.confirmWalletLink({
        actorId: 'acct-a',
        nonce: chA.nonce,
        message: chA.message,
        signature: sigA,
      }),
    err => err.code === 'NONCE_ALREADY_USED',
  );

  // Linking Player A's wallet to Player B MUST fail.
  const chSteal = ledger.issueWalletLinkChallenge({
    actorId: 'acct-b',
    address: playerAWallet.address,
    domain: 'mythseal.com',
    uri: 'https://mythseal.com/api/v1/wallet/link',
  });
  const sigSteal = await playerAWallet.signMessage({ message: chSteal.message });
  await assert.rejects(
    () =>
      ledger.confirmWalletLink({
        actorId: 'acct-b',
        nonce: chSteal.nonce,
        message: chSteal.message,
        signature: sigSteal,
      }),
    err => err.code === 'WALLET_ALREADY_LINKED',
  );

  // Link B's own wallet.
  const chB = ledger.issueWalletLinkChallenge({
    actorId: 'acct-b',
    address: playerBWallet.address,
    domain: 'mythseal.com',
    uri: 'https://mythseal.com/api/v1/wallet/link',
  });
  const sigB = await playerBWallet.signMessage({ message: chB.message });
  await ledger.confirmWalletLink({ actorId: 'acct-b', nonce: chB.nonce, message: chB.message, signature: sigB });

  // Grant earned wukong copies to A and seal the first one.
  const wk1 = ledger.grantEarnedAsset({
    actorId: 'acct-a',
    templateId: 'wukong',
    origin: 'wx01-seal-redemption',
    idempotencyKey: 'grant-wk-1',
  });
  const wk2 = ledger.grantEarnedAsset({
    actorId: 'acct-a',
    templateId: 'wukong',
    origin: 'wx01-seal-redemption',
    idempotencyKey: 'grant-wk-2',
  });

  const seal = ledger.requestSealToCollectible({
    actorId: 'acct-a',
    assetId: wk1.assetId,
    editionId: 'wx01-wukong-first-art',
    recipientWallet: playerAWallet.address,
    initialMetadataUri: 'ipfs://bafybeiseal001/metadata.json',
    idempotencyKey: 'seal-wk-1',
  });
  assert.equal(ledger.assets.get(wk1.assetId).custody, 'sealed');
  // Sealed ordinary copy cannot be listed off-chain.
  assert.throws(
    () =>
      ledger.createTradeListing({
        actorId: 'acct-a',
        assetId: wk1.assetId,
        priceCoins: 100,
        idempotencyKey: 'list-sealed-ordinary',
      }),
    err => err.code === 'ASSET_UNAVAILABLE',
  );
  // Second seal hits edition cap=1 (reserved=1).
  assert.throws(
    () =>
      ledger.requestSealToCollectible({
        actorId: 'acct-a',
        assetId: wk2.assetId,
        editionId: 'wx01-wukong-first-art',
        recipientWallet: playerAWallet.address,
        initialMetadataUri: 'ipfs://bafybeiseal002/metadata.json',
        idempotencyKey: 'seal-wk-2',
      }),
    err => err.code === 'EDITION_CAP_REACHED',
  );

  // Confirm mint on-chain in ChainOwnershipIndex, test reorg & finality.
  const tokenId = '1';
  ledger.confirmSealMinted({ claimIdHash: seal.claimIdHash, tokenId });
  ledger.chainIndex.ingestLog({
    blockNumber: 100,
    blockHash: '0xaaa100',
    parentHash: '0xaaa099',
    txHash: '0xtx100',
    logIndex: 0,
    eventType: 'CardMinted',
    tokenId,
    from: null,
    to: playerAWallet.address,
    collectibleAssetId: seal.collectibleAssetId,
  });
  // Before block 100 is finalized, provisional sees A but finalized is still null.
  assert.equal(ledger.chainIndex.getProvisionalOwner(tokenId).owner, playerAWallet.address);
  assert.equal(ledger.chainIndex.getFinalizedOwner(tokenId), null);

  // Provisional transfer at block 102 gets reorged out cleanly!
  ledger.chainIndex.ingestLog({
    blockNumber: 102,
    blockHash: '0xbad102',
    parentHash: '0xaaa101',
    txHash: '0xtx102',
    logIndex: 0,
    eventType: 'Transfer',
    tokenId,
    from: playerAWallet.address,
    to: playerBWallet.address,
  });
  assert.equal(ledger.chainIndex.getProvisionalOwner(tokenId).owner, playerBWallet.address);
  ledger.chainIndex.reorgTo(100);
  assert.equal(ledger.chainIndex.getProvisionalOwner(tokenId).owner, playerAWallet.address);

  // Finalize block 100 (mint to A).
  ledger.chainIndex.markFinalized(100);
  assert.equal(ledger.chainIndex.getFinalizedOwner(tokenId).owner, playerAWallet.address);

  // Conflicting hash at already-finalized block 100 MUST fail closed.
  assert.throws(
    () =>
      ledger.chainIndex.ingestLog({
        blockNumber: 100,
        blockHash: '0xevil100',
        parentHash: '0xaaa099',
        txHash: '0xtxevil',
        logIndex: 0,
        eventType: 'Transfer',
        tokenId,
        from: playerAWallet.address,
        to: playerBWallet.address,
      }),
    err => err.code === 'FINALIZED_CONFLICT',
  );

  // Battle-vs-transfer race: A starts a match with the sealed collectible (drawn in slot 1 via identity rng),
  // plays wukong, then transfers the NFT to B (finalized at block 110) BEFORE settling.
  const identityDrawRng = () => 0.99;
  const aStarter = ledger.getAccountSnapshot('acct-a').activeDeckAssetIds;
  const aDeck = [aStarter[0], seal.collectibleAssetId, ...aStarter.slice(2)];
  const raceMatch = ledger.startMatch({
    actorId: 'acct-a',
    deckAssetIds: aDeck,
    idempotencyKey: 'race-match-start',
    rng: identityDrawRng,
  });
  assert.ok(raceMatch.playerHand.includes('wukong'), 'wukong must be drawn in race match');
  // Play wukong first so even an early KO includes wukong in usedCards.
  const orderedHand = ['wukong', ...raceMatch.playerHand.filter(c => c !== 'wukong')];
  const endRace = playToFinish(ledger, {
    actorId: 'acct-a',
    matchId: raceMatch.matchId,
    playerHand: orderedHand,
    rng: seededRng(77),
    prefix: 'race',
  });
  assert.equal(endRace.status, 'finished');
  assert.ok(endRace.usedCards.includes('wukong'));

  // Finalize on-chain transfer A -> B before settlement!
  ledger.chainIndex.ingestLog({
    blockNumber: 110,
    blockHash: '0xbbb110',
    parentHash: '0xbbb109',
    txHash: '0xtx110',
    logIndex: 1,
    eventType: 'Transfer',
    tokenId,
    from: playerAWallet.address,
    to: playerBWallet.address,
  });
  ledger.chainIndex.markFinalized(110);

  const raceSettlement = ledger.settleMatch({
    actorId: 'acct-a',
    matchId: raceMatch.matchId,
    idempotencyKey: 'race-settle',
  });
  assert.equal(raceSettlement.voidedAssets.length, 1);
  assert.equal(raceSettlement.voidedAssets[0].id, seal.collectibleAssetId);
  assert.equal(raceSettlement.voidedAssets[0].reason, 'transferred-before-settlement');
  assert.equal(ledger.collectibles.get(seal.collectibleAssetId).xp, 0);

  // Former owner A can NO LONGER start a new match with the transferred collectible.
  assert.throws(
    () =>
      ledger.startMatch({
        actorId: 'acct-a',
        deckAssetIds: aDeck,
        idempotencyKey: 'a-blocked-after-transfer',
        rng: identityDrawRng,
      }),
    err => err.code === 'NOT_COLLECTIBLE_OWNER' && err.status === 403,
  );

  // New owner B CAN play with the same collectible, earn real XP, and prepare a sequenced GrowthCheckpoint!
  const bStarter = ledger.getAccountSnapshot('acct-b').activeDeckAssetIds;
  const bDeck = [bStarter[0], seal.collectibleAssetId, ...bStarter.slice(2)];
  const bMatch = ledger.startMatch({
    actorId: 'acct-b',
    deckAssetIds: bDeck,
    idempotencyKey: 'b-match-start',
    rng: identityDrawRng,
  });
  const bOrderedHand = ['wukong', ...bMatch.playerHand.filter(c => c !== 'wukong')];
  playToFinish(ledger, {
    actorId: 'acct-b',
    matchId: bMatch.matchId,
    playerHand: bOrderedHand,
    rng: seededRng(3),
    prefix: 'b',
  });
  ledger.settleMatch({ actorId: 'acct-b', matchId: bMatch.matchId, idempotencyKey: 'b-settle' });
  assert.ok(ledger.collectibles.get(seal.collectibleAssetId).xp > 0, 'new owner must accrue verified XP');

  const cpBundle = ledger.prepareGrowthCheckpoint({
    collectibleAssetId: seal.collectibleAssetId,
    newMetadataUri: 'ipfs://bafybeicp001/metadata.json',
  });
  assert.equal(cpBundle.checkpoint.sequence, 1);
  assert.equal(cpBundle.checkpoint.previousDigest, seal.claim.genesisDigest);
  assert.match(
    hashMintClaimTypedData({ domain: { chainId: 84532, verifyingContract: contractAddress }, claim: seal.claim }),
    /^0x[0-9a-f]{64}$/,
  );
  assert.match(
    hashGrowthCheckpointTypedData({
      domain: { chainId: 84532, verifyingContract: contractAddress },
      checkpoint: cpBundle.checkpoint,
    }),
    /^0x[0-9a-f]{64}$/,
  );

  // Canonical metadata never embeds its own CID or signature.
  const meta = buildCanonicalCardMetadata({
    editionId: 'wx01-wukong-first-art',
    templateId: 'wukong',
    artManifestUri: 'ipfs://bafybeiwukongartmanifestv1',
    imageUri: 'ipfs://bafybeiwukongimagev1/wukong.webp',
    collectibleAssetId: seal.collectibleAssetId,
    xp: 40,
    level: 1,
    appearances: 1,
    wins: 1,
    sequence: 1,
    rulesVersion: 'v0.6.1',
    asOf: '2026-12-01T21:20:00Z',
    previousDigest: seal.claim.genesisDigest,
  });
  assert.equal(meta.canonicalBytes.includes('signature'), false);
  assert.equal(meta.canonicalBytes.includes('metadataUri'), false);
});

test('store isolation: native iOS/Android/Steam build ships zero contract, wallet, or server collectible modules', () => {
  const nativeFiles = PUBLIC_FILES.filter(p => !NATIVE_EXCLUDED.includes(p));
  for (const file of nativeFiles) {
    assert.equal(file.startsWith('server/'), false, `server file must never enter dist/: ${file}`);
    assert.equal(file.startsWith('contracts/'), false, `contract file must never enter dist/: ${file}`);
    if (file.endsWith('.mjs') || file.endsWith('.html')) {
      const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      assert.doesNotMatch(src, /MythsealCardsV1|collectible-protocol|authoritative-ledger|\bviem\b/);
    }
  }
  assert.equal(keccak256String('wukong').length, 66);
});
