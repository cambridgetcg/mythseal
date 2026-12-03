import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFeeScenarios, runEconomySimulation } from '../tools/simulate-market-economy.mjs';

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
