import test from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_CLAIM_CARD_COUNT, DAILY_CLAIM_CARD_POOL, DAILY_CLAIM_COINS } from '../market-core.mjs';
import { compareFeeScenarios, runDailyClaimSimulation, runEconomySimulation } from '../tools/simulate-market-economy.mjs';

test('90-day TCG economy simulator is strictly deterministic and conserves 100% of coins & cards across 0%/5%/8% sinks', () => {
  const cmp = compareFeeScenarios({ days: 90, players: 60, seed: 20261202 });
  assert.equal(cmp.scenarios.length, 3);
  const [zero, five, eight] = cmp.scenarios;

  for (const sc of cmp.scenarios) {
    assert.equal(sc.audit.coinsConserved, true, `Coins must be conserved at ${sc.config.feePct}% fee`);
    assert.equal(sc.audit.cardsConserved, true, `Cards must be conserved at ${sc.config.feePct}% fee`);
    assert.equal(sc.audit.escrowedCoinsTotal, 0, 'Final expiry sweep must clear all open escrow');
    assert.ok(sc.summary.totalTrades > 500, `Expected substantial 90-day liquidity (got ${sc.summary.totalTrades})`);
    assert.ok(sc.summary.crossPlatformSharePct > 50, 'Majority of trades must span different platforms');
  }

  // Higher fee sink burns strictly more earned coins and nudges traders toward 0%-fee barter swaps!
  assert.equal(zero.summary.burnedCoinsTotal, 0);
  assert.ok(five.summary.burnedCoinsTotal > 0);
  assert.ok(eight.summary.burnedCoinsTotal > five.summary.burnedCoinsTotal);
  assert.ok(five.summary.pureZeroFeeSwaps > zero.summary.pureZeroFeeSwaps);
  assert.ok(eight.summary.pureZeroFeeSwaps > five.summary.pureZeroFeeSwaps);

  // 5% and 8% sinks reduce Day-90 circulating coin inflation relative to 0% no-sink!
  assert.ok(five.summary.honestAvgCoins < zero.summary.honestAvgCoins);
  assert.ok(eight.summary.honestAvgCoins < five.summary.honestAvgCoins);

  // Adversarial 5x wash-trade ring must be caught and excluded from honest reference medians!
  assert.ok(five.summary.washFlaggedCount > 50, `Expected wash ring trades flagged (got ${five.summary.washFlaggedCount})`);
  for (const w of five.summary.washTargetAudit) {
    assert.ok(w.flaggedWashes > 10, `Expected wash trades caught on ${w.templateId}`);
    assert.ok(w.naiveUnfilteredMedian > w.honestMedian, `Naive median should inflate without filter on ${w.templateId}`);
  }

  // Bit-identical determinism check on repeated seed!
  const repeat = runEconomySimulation({ days: 30, players: 40, feeBps: 500, seed: 777 });
  const repeat2 = runEconomySimulation({ days: 30, players: 40, feeBps: 500, seed: 777 });
  assert.deepEqual(repeat, repeat2);
});

test("Decisions 4 and 18: the rerun at the owner's claim (100 coins + 3 cards) conserves coins and cards, mints only whole claims, and keeps the 20-coin floor non-binding", () => {
  const chosen = runDailyClaimSimulation({ days: 45, players: 40, seed: 20261209 });
  assert.equal(chosen.config.claimCoins, DAILY_CLAIM_COINS);
  assert.equal(chosen.config.claimCards, DAILY_CLAIM_CARD_COUNT);
  assert.equal(chosen.config.poolSize, DAILY_CLAIM_CARD_POOL.length);
  assert.equal(chosen.audit.coinsConserved, true);
  assert.equal(chosen.audit.cardsConserved, true);
  assert.equal(chosen.audit.duplicateEscrowAssets, 0);
  // The claim is the only faucet: every minted coin and every claimed card came from a whole claim.
  assert.equal(chosen.summary.mintedCoinsTotal % DAILY_CLAIM_COINS, 0);
  assert.equal(chosen.summary.claimedCardsTotal, (chosen.summary.mintedCoinsTotal / DAILY_CLAIM_COINS) * DAILY_CLAIM_CARD_COUNT);
  assert.ok(chosen.summary.totalTrades > 100, `expected trading to happen (got ${chosen.summary.totalTrades})`);
  assert.equal(chosen.summary.floorPriceSharePct, 0, "at the owner's claim, honest sales clear above the 20-coin floor");
  assert.ok(chosen.summary.burnShareOfMintedPct > 0 && chosen.summary.burnShareOfMintedPct < 10);
  // The sybil farm moves its claims to one account; the wash window flags the buy-back legs.
  assert.ok(chosen.summary.farm.coinsMoved > 0);
  assert.equal(chosen.summary.farm.cardsClaimed, chosen.summary.farm.claims * DAILY_CLAIM_CARD_COUNT);
  assert.ok(chosen.summary.farm.mainVsHonestAvg > 2, 'the report must show the farm risk the claim creates');
  assert.ok(chosen.summary.washFlaggedCount > chosen.summary.farm.buybacks);

  // Against the 2026-12-09 provisional claim (20 coins + 1 card): three cards a day fill collections and pile up
  // duplicates much sooner, and the farm main's coins grow with the claim.
  const provisional = runDailyClaimSimulation({ days: 45, players: 40, seed: 20261209, claimCoins: 20, claimCards: 1 });
  assert.equal(provisional.summary.claimedCardsTotal, provisional.summary.mintedCoinsTotal / 20);
  assert.ok(chosen.summary.poolTemplatesOwnedEarly > provisional.summary.poolTemplatesOwnedEarly);
  assert.ok(chosen.summary.spareCopiesEarly > 3 * provisional.summary.spareCopiesEarly);
  assert.ok(chosen.snapshots.at(-1).fullPoolSharePct > provisional.snapshots.at(-1).fullPoolSharePct);
  assert.ok(chosen.summary.farm.mainFinalCoins > 4 * provisional.summary.farm.mainFinalCoins);
  assert.ok(chosen.summary.firstTradeEarly.medianDays < provisional.summary.firstTradeEarly.medianDays);

  const small = runDailyClaimSimulation({ days: 45, players: 40, seed: 20261209, claimCoins: 10 });
  assert.ok(small.summary.floorPriceSharePct > 0, 'a 10-coin claim pushes honest sales onto the 20-coin floor');

  // A claim cannot draw more distinct characters than its pool holds.
  assert.throws(() => runDailyClaimSimulation({ days: 2, players: 4, claimCards: 3, claimPool: ['wukong', 'nezha'] }), err => err.code === 'INVALID_SETTING');

  // Deterministic for a seed.
  assert.deepEqual(
    runDailyClaimSimulation({ days: 20, players: 20, seed: 5 }),
    runDailyClaimSimulation({ days: 20, players: 20, seed: 5 }),
  );
});
