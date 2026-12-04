/** Deterministic 90-Day Multi-Platform TCG Economy & Anti-Wash Simulator for Mythseal P2P Market.
 * Runs 100% through real CrossPlatformMarket primitives (stalls, 0%-fee barters, MS-XXXX-XXXX friend codes,
 * escrowed want orders, 24h trade cooldown, 72h reciprocal wash filter, and expiry sweeps) across
 * Web / iOS / Android / Steam to compare 0% vs 5% vs 8% earned-coin market sinks. */
import { pathToFileURL } from 'node:url';
import { CARDS } from '../engine.mjs';
import { CARD_RARITIES } from '../progression.mjs';
import { defaultPrintId, getPrintForCard } from '../printing-catalogue.mjs';
import { CrossPlatformMarket, PLATFORMS } from '../market-core.mjs';

const SPECIAL_PRINTS = [
  { templateId: 'wukong', printingId: 'wx01-005-aa1', baseValue: 340 },
  { templateId: 'wukong', printingId: 'wx01-005-laa1', baseValue: 480 },
  { templateId: 'wukong', printingId: 'wx01-005-ink1', baseValue: 560 },
  { templateId: 'wukong', printingId: 'wx01-005-tr1', baseValue: 720 },
  { templateId: 'guanyin', printingId: 'wx01-003-aa1', baseValue: 310 },
  { templateId: 'baigu', printingId: 'wx01-009-laa1', baseValue: 380 },
  { templateId: 'tieshan', printingId: 'wx01-010-aa1', baseValue: 260 },
  { templateId: 'liuer', printingId: 'wx01-012-ink1', baseValue: 420 },
];

const RARITY_BASE_VALUE = {
  common: 45,
  uncommon: 85,
  rare: 150,
  epic: 240,
  legendary: 340,
};

const TREATMENT_MULT = {
  base: 1.0,
  aa: 1.55,
  leader: 1.85,
  ink: 2.1,
  treasure: 2.5,
};

function createRng(seed = 20261202) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fairCardValue(asset, inflationIndex = 1) {
  const rarity = CARD_RARITIES[asset.templateId] ?? 'common';
  const base = RARITY_BASE_VALUE[rarity] ?? 80;
  const tMult = TREATMENT_MULT[asset.treatment] ?? 1;
  const lvlMult = 1 + (asset.level - 1) * 0.22;
  return Math.max(25, Math.round(base * tMult * lvlMult * inflationIndex));
}

function computeGini(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const total = sorted.reduce((s, v) => s + v, 0);
  if (total <= 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    weighted += (2 * (i + 1) - n - 1) * sorted[i];
  }
  return Math.round((weighted / (n * total)) * 1000) / 1000;
}

function medianOf(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * Runs a single deterministic multi-platform TCG market simulation.
 * @param {object} [opts]
 * @param {number} [opts.days=90]
 * @param {number} [opts.players=80]
 * @param {number} [opts.feeBps=500]
 * @param {number} [opts.seed=20261202]
 */
export function runEconomySimulation({ days = 90, players = 80, feeBps = 500, seed = 20261202 } = {}) {
  const rng = createRng(seed);
  const startMs = Date.parse('2026-12-01T00:00:00Z');
  let clockMs = startMs;
  const market = new CrossPlatformMarket({
    nowFn: () => new Date(clockMs),
    feeBps,
    minMatchesToTrade: 1,
  });

  const pick = arr => arr[Math.floor(rng() * arr.length)];
  const randInt = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

  // Create player cohort across Web, iOS, Android, Steam.
  const platformWeights = ['ios', 'ios', 'ios', 'web', 'web', 'android', 'android', 'steam', 'steam'];
  const washCount = Math.max(2, Math.floor((players * 0.1) / 2) * 2); // even number of colluding accounts
  const agents = [];
  const washPairs = [];

  for (let i = 0; i < players; i++) {
    const accountId = `sim-p-${String(i + 1).padStart(3, '0')}`;
    const platform = platformWeights[i % platformWeights.length];
    let role = 'grinder';
    if (i >= players - washCount) role = 'wash';
    else if (i % 10 < 3) role = 'collector';
    else if (i % 10 < 6) role = 'barterer';
    else role = 'grinder';

    market.registerAccount({
      accountId,
      handle: `${role}-${i + 1}`,
      platform,
      startingCoins: role === 'wash' ? 4000 : 280,
      completedMatches: 4,
    });

    // Grant 3 initial tradable earned copies per player (outside active deck).
    for (let k = 0; k < 3; k++) {
      const specialRoll = rng();
      if (specialRoll < 0.18) {
        const sp = pick(SPECIAL_PRINTS);
        market.grantCard({
          ownerId: accountId,
          templateId: sp.templateId,
          printingId: sp.printingId,
          xp: randInt(0, 320),
          origin: 'sim-opening-pack',
        });
      } else {
        const c = pick(CARDS);
        market.grantCard({
          ownerId: accountId,
          templateId: c.id,
          printingId: defaultPrintId(c.id),
          xp: randInt(0, 260),
          origin: 'sim-opening-pack',
        });
      }
    }
    agents.push({ accountId, platform, role });
  }

  // Pair wash-ring accounts and give each pair a dedicated high-tier Ink/Alt-Art card to ping-pong.
  const washAgents = agents.filter(a => a.role === 'wash');
  for (let i = 0; i + 1 < washAgents.length; i += 2) {
    const a = washAgents[i];
    const b = washAgents[i + 1];
    const target = i % 4 === 0 ? SPECIAL_PRINTS[0] : SPECIAL_PRINTS[7]; // wukong aa1 or liuer ink1
    const asset = market.grantCard({
      ownerId: a.accountId,
      templateId: target.templateId,
      printingId: target.printingId,
      xp: 300,
      origin: 'sim-wash-seed',
    });
    washPairs.push({ a, b, assetId: asset.assetId, templateId: target.templateId, treatment: getPrintForCard(target.templateId, target.printingId).treatment, holder: 'a' });
  }

  const honestAgents = agents.filter(a => a.role !== 'wash');
  const snapshots = [];
  let seq = 0;
  let washAttempts = 0;
  let washCooldownBlocked = 0;

  // Baseline honest liquidity reference per player at Day 0 for inflation tracking.
  const initialHonestCoinsPerPlayer = 280;

  for (let day = 1; day <= days; day++) {
    clockMs = startMs + day * 24 * 3600 * 1000;
    market.sweepExpired();

    // 1) Daily earned-coin battle faucet + occasional card drops (strictly earned, no fiat mint!).
    let honestCoinsSum = 0;
    for (const ag of honestAgents) {
      const acct = market.accounts.get(ag.accountId);
      const dailyReward = ag.role === 'grinder' ? randInt(55, 105) : randInt(35, 75);
      acct.coins += dailyReward;
      acct.completedMatches += 2;
      market.mintedCoinsTotal += dailyReward;
      honestCoinsSum += acct.coins;

      // ~22% daily chance to earn a new tradable card copy from expedition/arena drops.
      if (rng() < 0.22) {
        if (rng() < 0.14) {
          const sp = pick(SPECIAL_PRINTS);
          market.grantCard({
            ownerId: ag.accountId,
            templateId: sp.templateId,
            printingId: sp.printingId,
            xp: randInt(0, 220),
            origin: `day-${day}-drop`,
          });
        } else {
          const c = pick(CARDS);
          market.grantCard({
            ownerId: ag.accountId,
            templateId: c.id,
            printingId: defaultPrintId(c.id),
            xp: randInt(0, 180),
            origin: `day-${day}-drop`,
          });
        }
      }
    }

    // Mild organic price drift driven by excess circulating coins per honest player (shows why a healthy sink matters!).
    const avgHonestCoins = honestCoinsSum / honestAgents.length;
    const inflationIndex = 0.85 + 0.15 * Math.sqrt(Math.max(1, avgHonestCoins / initialHonestCoinsPerPlayer));

    const getTradableFor = accountId => {
      const out = [];
      for (const a of market.assets.values()) {
        if (a.ownerId !== accountId || a.custody !== 'owned') continue;
        if (a.tradeLockUntil && Date.parse(a.tradeLockUntil) > clockMs) continue;
        out.push(a);
      }
      return out;
    };

    // 2) Honest sellers list cards on Fixed-Price Stalls (capped so listings stay liquid).
    const openListingsCount = [...market.listings.values()].filter(l => l.status === 'open').length;
    const listingsToCreate = Math.max(0, Math.min(10, 32 - openListingsCount));
    for (let k = 0; k < listingsToCreate; k++) {
      const seller = pick(honestAgents);
      const tradable = getTradableFor(seller.accountId);
      if (tradable.length < 2) continue;
      const card = pick(tradable);
      const band = market.getReferenceBand(card.templateId, card.treatment);
      const anchor = band ? band.median : fairCardValue(card, inflationIndex);
      const ask = Math.max(25, Math.min(9000, Math.round(anchor * (0.88 + rng() * 0.28))));
      try {
        market.createListing({
          actorId: seller.accountId,
          assetId: card.assetId,
          priceCoins: ask,
          platform: seller.platform,
          durationHours: 72,
          note: `Day ${day}`,
          idempotencyKey: `sim-list-${++seq}`,
        });
      } catch {}
    }

    // 3) Collectors & grinders buy well-priced Fixed Stalls (cross-platform!).
    const openListings = [...market.listings.values()].filter(l => l.status === 'open');
    for (let k = 0; k < Math.min(10, openListings.length); k++) {
      const listing = pick(openListings);
      if (listing.status !== 'open') continue;
      const asset = market.assets.get(listing.assetId);
      const buyer = pick(honestAgents);
      if (buyer.accountId === listing.sellerId) continue;
      const buyerAcct = market.accounts.get(buyer.accountId);
      const fair = fairCardValue(asset, inflationIndex);
      // Higher fees make buyers slightly more selective and nudge fee-sensitive traders toward 0%-fee barter!
      const feeFriction = 1 - (feeBps / 10_000) * 0.85;
      const maxWilling = Math.round(fair * (1.18 * feeFriction));
      if (buyerAcct.coins >= listing.priceCoins && listing.priceCoins <= maxWilling) {
        try {
          market.buyListing({
            actorId: buyer.accountId,
            listingId: listing.listingId,
            buyerPlatform: buyer.platform,
            idempotencyKey: `sim-buy-${++seq}`,
          });
        } catch {}
      }
    }

    // 4) Barterers & fee-sensitive traders execute 0%-fee Direct Barter swaps & Friend Trade Codes!
    // Higher coin fee naturally increases barter substitution (classic TCG market behavior!).
    const barterAttempts = Math.round(4 + (feeBps / 500) * 3);
    for (let k = 0; k < barterAttempts; k++) {
      const liveStalls = [...market.listings.values()].filter(l => l.status === 'open');
      if (liveStalls.length && rng() < 0.65) {
        const listing = pick(liveStalls);
        const proposer = pick(honestAgents);
        if (proposer.accountId === listing.sellerId) continue;
        const proposerCards = getTradableFor(proposer.accountId);
        if (!proposerCards.length) continue;
        const offerCard = pick(proposerCards);
        const targetAsset = market.assets.get(listing.assetId);
        const offerVal = fairCardValue(offerCard, inflationIndex);
        const targetVal = fairCardValue(targetAsset, inflationIndex);
        // Pure 0%-fee card-for-card swap when values are within 25%, else small coin sweetener.
        const diff = Math.max(0, targetVal - offerVal);
        const sweetener = diff > 35 && diff <= 120 && market.accounts.get(proposer.accountId).coins >= diff ? diff : 0;
        try {
          const offer = market.proposeBarterOnListing({
            actorId: proposer.accountId,
            listingId: listing.listingId,
            offeredAssetIds: [offerCard.assetId],
            offeredCoins: sweetener,
            platform: proposer.platform,
            idempotencyKey: `sim-barter-p-${++seq}`,
          });
          if (offerVal + sweetener >= targetVal * 0.85) {
            market.acceptBarter({
              actorId: listing.sellerId,
              barterId: offer.barterId,
              idempotencyKey: `sim-barter-a-${++seq}`,
            });
          } else {
            market.declineBarter({
              actorId: listing.sellerId,
              barterId: offer.barterId,
              idempotencyKey: `sim-barter-d-${++seq}`,
            });
          }
        } catch {}
      } else {
        // Cross-platform 0%-fee Friend Trade Code (MS-XXXX-XXXX) swap.
        const creator = pick(honestAgents);
        const friend = pick(honestAgents);
        if (creator.accountId === friend.accountId) continue;
        const cCards = getTradableFor(creator.accountId);
        const fCards = getTradableFor(friend.accountId);
        if (!cCards.length || !fCards.length) continue;
        const cCard = pick(cCards);
        const fCard = pick(fCards);
        try {
          const codeRec = market.createFriendTradeCode({
            actorId: creator.accountId,
            offeredAssetIds: [cCard.assetId],
            wantTemplateId: fCard.templateId,
            platform: creator.platform,
            idempotencyKey: `sim-fc-c-${++seq}`,
          });
          market.redeemFriendTradeCode({
            actorId: friend.accountId,
            code: codeRec.code,
            counterAssetIds: [fCard.assetId],
            platform: friend.platform,
            idempotencyKey: `sim-fc-r-${++seq}`,
          });
        } catch {}
      }
    }

    // 5) Collectors post & fulfill Escrowed Want Orders for target cards / Alt-Art treatments.
    if (day % 2 === 0) {
      const seeker = pick(honestAgents);
      const sp = pick(SPECIAL_PRINTS);
      const print = getPrintForCard(sp.templateId, sp.printingId);
      const band = market.getReferenceBand(sp.templateId, print.treatment);
      const bounty = Math.max(40, Math.round((band ? band.median : sp.baseValue * inflationIndex) * 0.95));
      if (market.accounts.get(seeker.accountId).coins >= bounty) {
        try {
          const want = market.postWantOrder({
            actorId: seeker.accountId,
            templateId: sp.templateId,
            treatment: print.treatment,
            offerCoins: bounty,
            platform: seeker.platform,
            durationHours: 72,
            idempotencyKey: `sim-want-p-${++seq}`,
          });
          // Check if another honest agent holds a tradable matching copy willing to instant-sell.
          for (const seller of honestAgents) {
            if (seller.accountId === seeker.accountId) continue;
            const matchCard = getTradableFor(seller.accountId).find(
              c => c.templateId === want.templateId && c.treatment === want.treatment,
            );
            if (matchCard) {
              market.fulfillWantOrder({
                actorId: seller.accountId,
                wantOrderId: want.wantOrderId,
                assetId: matchCard.assetId,
                platform: seller.platform,
                idempotencyKey: `sim-want-f-${++seq}`,
              });
              break;
            }
          }
        } catch {}
      }
    }

    // 6) Adversarial Wash-Trading Ring: attempts 5x inflated reciprocal ping-pong trades every 2 days!
    // (Wait 48h between pings -> passes 24h cooldown, lands squarely INSIDE 72h reciprocal wash window!)
    if (day % 2 === 1) {
      clockMs += 2 * 3600 * 1000; // +2h offset inside the day so >24h since previous odd-day ping
      for (const wp of washPairs) {
        washAttempts++;
        const seller = wp.holder === 'a' ? wp.a : wp.b;
        const buyer = wp.holder === 'a' ? wp.b : wp.a;
        const asset = market.assets.get(wp.assetId);
        const honestBase = fairCardValue(asset, inflationIndex);
        const inflatedPrice = Math.min(5000, Math.round(honestBase * 5));
        const buyerAcct = market.accounts.get(buyer.accountId);
        if (buyerAcct.coins < inflatedPrice) {
          // Top up attacker's earned balance only as simulated multi-account grind so attacks persist across 90 days.
          buyerAcct.coins += inflatedPrice;
          market.mintedCoinsTotal += inflatedPrice;
        }
        try {
          const wl = market.createListing({
            actorId: seller.accountId,
            assetId: wp.assetId,
            priceCoins: inflatedPrice,
            platform: seller.platform,
            durationHours: 24,
            idempotencyKey: `sim-wash-l-${++seq}`,
          });
          market.buyListing({
            actorId: buyer.accountId,
            listingId: wl.listingId,
            buyerPlatform: buyer.platform,
            idempotencyKey: `sim-wash-b-${++seq}`,
          });
          wp.holder = wp.holder === 'a' ? 'b' : 'a';
        } catch (err) {
          if (err.code === 'TRADE_COOLDOWN_ACTIVE') washCooldownBlocked++;
        }
      }
    }

    if (day === 1 || day === 30 || day === 60 || day === days) {
      const audit = market.getEconomyAudit();
      const honestBalances = honestAgents.map(a => market.accounts.get(a.accountId).coins);
      const honestAvgCoins = Math.round(honestBalances.reduce((s, c) => s + c, 0) / honestBalances.length);
      snapshots.push({
        day,
        circulatingCoins: audit.accountCoinsSum + audit.escrowedCoinsTotal,
        burnedCoinsTotal: audit.burnedCoinsTotal,
        burnShareOfMintedPct: Math.round((audit.burnedCoinsTotal / Math.max(1, audit.mintedCoinsTotal)) * 1000) / 10,
        honestAvgCoins,
        honestGini: computeGini(honestBalances),
        completedTrades: audit.completedTrades,
        washExcludedTrades: audit.washExcludedTrades,
      });
    }
  }

  // Final expiry sweep & comprehensive audit + wash-resilience comparison.
  clockMs += 8 * 24 * 3600 * 1000;
  market.sweepExpired();
  const pulse = market.getMarketPulse();
  const audit = pulse.audit;

  // Compare Honest Reference Median vs Naive Unfiltered Median on the wash-targeted wukong(aa) & liuer(ink) assets!
  const washTargetAudit = ['wukong|aa', 'liuer|ink'].map(key => {
    const [templateId, treatment] = key.split('|');
    const allCoinTrades = market.tradeHistory.filter(
      t => t.priceCoins > 0 && t.templateId === templateId && t.treatment === treatment,
    );
    const honestPrices = allCoinTrades.filter(t => !market._isSymmetricWashTrade(t)).map(t => t.priceCoins);
    const naivePrices = allCoinTrades.map(t => t.priceCoins);
    const honestMedian = medianOf(honestPrices);
    const naiveMedian = medianOf(naivePrices);
    const naiveInflationPct =
      honestMedian && naiveMedian ? Math.round(((naiveMedian - honestMedian) / honestMedian) * 1000) / 10 : 0;
    return {
      templateId,
      treatment,
      honestTrades: honestPrices.length,
      flaggedWashes: allCoinTrades.length - honestPrices.length,
      honestMedian,
      naiveUnfilteredMedian: naiveMedian,
      naiveInflationPct,
    };
  });

  const honestBalancesFinal = honestAgents.map(a => market.accounts.get(a.accountId).coins);
  const honestCoinsFinalTotal = honestBalancesFinal.reduce((s, c) => s + c, 0);

  return {
    config: { days, players, feeBps, feePct: feeBps / 100, seed },
    audit,
    summary: {
      totalTrades: pulse.totalTrades,
      totalCoinVolume: pulse.totalCoinVolume,
      crossPlatformSharePct: pulse.crossPlatformSharePct,
      pureZeroFeeSwaps: pulse.pureZeroFeeSwaps,
      pureBarterSharePct: pulse.pureBarterSharePct,
      kinds: pulse.kinds,
      mintedCoinsTotal: audit.mintedCoinsTotal,
      burnedCoinsTotal: audit.burnedCoinsTotal,
      burnShareOfMintedPct: Math.round((audit.burnedCoinsTotal / Math.max(1, audit.mintedCoinsTotal)) * 1000) / 10,
      honestCoinsFinalTotal,
      honestAvgCoins: Math.round(honestCoinsFinalTotal / honestBalancesFinal.length),
      honestGini: computeGini(honestBalancesFinal),
      washAttempts,
      washCooldownBlocked,
      washFlaggedCount: audit.washExcludedTrades,
      washTargetAudit,
    },
    snapshots,
    topPlatformFlows: pulse.platformFlows.slice(0, 6),
    topReferenceBands: pulse.referenceBands.slice(0, 8),
  };
}

/** Runs side-by-side 0% vs 5% vs 8% earned-coin sink scenarios with identical seed & population. */
export function compareFeeScenarios({ days = 90, players = 80, seed = 20261202 } = {}) {
  const scenarios = [0, 500, 800].map(feeBps => runEconomySimulation({ days, players, feeBps, seed }));
  return { days, players, seed, scenarios };
}

function printMarkdownReport(comparison) {
  console.log(`# Mythseal 90-Day Cross-Platform P2P Economy Simulation (seed=${comparison.seed}, players=${comparison.players}, days=${comparison.days})\n`);
  console.log('| Sink Fee | Trades | Cross-Platform % | 0%-Fee Barter % | Coin Volume | Coins Burned | Burn / Minted % | Honest Avg Coins (Day 90) | Honest Gini | Wash Flagged | Conservation |');
  console.log('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|');
  for (const sc of comparison.scenarios) {
    const s = sc.summary;
    const ok = sc.audit.coinsConserved && sc.audit.cardsConserved ? 'PASS' : 'FAIL';
    console.log(
      `| ${sc.config.feePct}% | ${s.totalTrades} | ${s.crossPlatformSharePct}% | ${s.pureBarterSharePct}% | ${s.totalCoinVolume.toLocaleString()} | ${s.burnedCoinsTotal.toLocaleString()} | ${s.burnShareOfMintedPct}% | ${s.honestAvgCoins.toLocaleString()} | ${s.honestGini} | ${s.washFlaggedCount} | ${ok} |`,
    );
  }
  const rec = comparison.scenarios.find(s => s.config.feeBps === 500);
  if (rec) {
    console.log('\n## Wash-Trade Reference Guide Defense (5% Sink Scenario)');
    console.log('| Target Card | Treatment | Honest Trades | Wash Flagged | Honest Reference Median | Naive Unfiltered Median | Inflation Blocked |');
    console.log('|---|---|---:|---:|---:|---:|---:|');
    for (const w of rec.summary.washTargetAudit) {
      console.log(
        `| ${w.templateId} | ${w.treatment} | ${w.honestTrades} | ${w.flaggedWashes} | ${w.honestMedian ?? '-'} | ${w.naiveUnfilteredMedian ?? '-'} | +${w.naiveInflationPct}% |`,
      );
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const jsonMode = process.argv.includes('--json');
  const comparison = compareFeeScenarios();
  if (jsonMode) console.log(JSON.stringify(comparison, null, 2));
  else printMarkdownReport(comparison);
  const failed = comparison.scenarios.filter(
    sc => !sc.audit.coinsConserved || !sc.audit.cardsConserved || sc.audit.duplicateEscrowAssets !== 0,
  );
  if (failed.length) {
    console.error('FAIL: Economy simulation failed coin or card conservation audit.');
    process.exit(1);
  }
}
