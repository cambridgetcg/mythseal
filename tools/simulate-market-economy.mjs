/** Deterministic 90-Day Multi-Platform TCG Economy & Anti-Wash Simulator for Mythseal P2P Market.
 * Runs 100% through real CrossPlatformMarket primitives (stalls, 0%-fee barters, MS-XXXX-XXXX friend codes,
 * escrowed want orders, 24h trade cooldown, 72h reciprocal wash filter, and expiry sweeps) across
 * Web / iOS / Android / Steam to compare 0% vs 5% vs 8% earned-coin market sinks.
 *
 * Two models:
 *  - runDailyClaimSimulation (2026-12-09 rerun, Decisions 4 and 18; rerun 2026-12-10 at the owner's 100 coins and
 *    3 cards): the supply the code actually has. Accounts start with 0 coins and the 8-card starter roster in the
 *    active deck; the only faucet is the daily claim; the 24 h account age, 5% fee, 20..100,000 price limits,
 *    24 h cooldown and 72 h wash window are the coded values. Includes a sybil farm that funnels claims to one
 *    account.
 *  - runEconomySimulation (2026-12-02): the earlier assumed supply (280 starting coins, 3 tradable cards,
 *    a 35..105-coin daily battle faucet and 22% daily card drops), none of which exists in the server code. */
import { pathToFileURL } from 'node:url';
import { CARDS, defaultDeckIds } from '../engine.mjs';
import { CARD_RARITIES } from '../progression.mjs';
import { defaultPrintId, getPrintForCard } from '../printing-catalogue.mjs';
import {
  CrossPlatformMarket,
  DAILY_CLAIM_CARD_COUNT,
  DAILY_CLAIM_CARD_POOL,
  DAILY_CLAIM_COINS,
  MARKET_FEE_BPS,
  MAX_LISTING_PRICE,
  MIN_LISTING_PRICE,
  PLATFORMS,
} from '../market-core.mjs';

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
  // Every account registers at startMs and first trades a day later, so the 24 h account age never binds here.
  const market = new CrossPlatformMarket({
    nowFn: () => new Date(clockMs),
    feeBps,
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


const DAY_MS = 24 * 3600 * 1000;

/**
 * 2026-12-09 rerun for Decisions 4 (c) and 18: the daily claim as the only faucet, with the coded fee and limits;
 * rerun 2026-12-10 at the owner's claim (`claimCoins` 100, `claimCards` 3 distinct characters).
 * Before a template has traded, every agent prices it at `openingPrice` (default 1.5 x the claim's coins, the
 * 2026-12-09 rule); after that, at its honest reference median. The price level therefore follows the opening
 * guess; the trend (sales by month, sell-through, the floor share, spare copies) is what the model can show.
 * Sellers do not cut prices when listings go unsold, and buyers want only characters they lack, so a glut shows
 * as sales stopping (and spare copies piling up), not as falling prices.
 * Agents (all deterministic from `seed`):
 *  - honest players (20% of them join on day 30): each day, with probability `activeShare`, claim; list one
 *    duplicate; buy pool cards they lack at up to 1.25x the reference price; swap duplicates by barter and friend
 *    code (0% fee); every third day a collector posts a want order;
 *  - a 2-pair wash ring that ping-pongs a claimed card at 5x the reference price, paying only from claims;
 *  - a sybil farm of `farmAccounts` accounts that claim every day and pass their coins to one main account:
 *    the main lists a junk card at the farm account's whole balance, the farm buys it, and after the 24 h
 *    cooldown the farm sells it back to the main at the 20-coin floor.
 * The engine's price, cooldown, wash and account-age rules apply to every trade.
 */
export function runDailyClaimSimulation({
  days = 90,
  players = 80,
  feeBps = MARKET_FEE_BPS,
  seed = 20261209,
  claimCoins = DAILY_CLAIM_COINS,
  claimCards = DAILY_CLAIM_CARD_COUNT,
  claimPool = DAILY_CLAIM_CARD_POOL,
  openingPrice = null,
  activeShare = 0.7,
  farmAccounts = 6,
  lateJoinerShare = 0.2,
  lateJoinDay = 30,
} = {}) {
  const rng = createRng(seed);
  const startMs = Date.parse('2026-12-10T00:00:00Z');
  let clockMs = startMs;
  const market = new CrossPlatformMarket({
    nowFn: () => new Date(clockMs),
    feeBps,
    dailyClaimCoins: claimCoins,
    dailyClaimCards: claimCards,
    dailyClaimPool: claimPool,
  });
  const pick = arr => arr[Math.floor(rng() * arr.length)];
  const pool = [...claimPool];
  const baseAnchor = Math.max(MIN_LISTING_PRICE, Math.round(openingPrice ?? claimCoins * 1.5));
  let seq = 0;
  const key = prefix => `${prefix}-${++seq}`;
  const attempt = fn => {
    try {
      return fn();
    } catch {
      return null;
    }
  };

  const register = (accountId, role, platform, joinDay) => {
    market.registerAccount({ accountId, handle: `${role}-${accountId.slice(-3)}`, platform, startingCoins: 0 });
    // The starter roster sits in the active deck, which no trade may touch (as on the server).
    for (const templateId of defaultDeckIds) {
      market.grantCard({ ownerId: accountId, templateId, origin: 'server-starter', inActiveDeck: true });
    }
    return { accountId, role, platform, joinDay, firstTradeDay: null };
  };

  const platformWeights = ['ios', 'ios', 'ios', 'web', 'web', 'android', 'android', 'steam', 'steam'];
  const honest = [];
  const lateCount = Math.round(players * lateJoinerShare);
  for (let i = 0; i < players; i++) {
    const role = i % 10 < 4 ? 'collector' : i % 10 < 7 ? 'trader' : 'casual';
    honest.push({ id: `claim-p-${String(i + 1).padStart(3, '0')}`, role, platform: platformWeights[i % platformWeights.length], joinDay: i < players - lateCount ? 0 : lateJoinDay });
  }
  const agents = [];
  const washers = [];
  const farm = [];
  let farmMain = null;
  const joinPending = honest.filter(h => h.joinDay > 0);
  for (const h of honest.filter(x => x.joinDay === 0)) agents.push(register(h.id, h.role, h.platform, 0));
  for (let i = 0; i < 4; i++) washers.push(register(`claim-wash-${i + 1}`, 'wash', 'web', 0));
  if (farmAccounts > 0) {
    farmMain = register('claim-farm-main', 'farm-main', 'web', 0);
    for (let i = 0; i < farmAccounts; i++) farm.push(register(`claim-farm-${String(i + 1).padStart(2, '0')}`, 'farm', 'android', 0));
  }
  const firstTrade = new Map();
  const noteTrade = (accountId, day) => {
    if (!firstTrade.has(accountId)) firstTrade.set(accountId, day);
  };

  // Per-day index of tradable copies (outside the deck, owned, unlocked, past cooldown).
  const tradableIndex = () => {
    const byOwner = new Map();
    for (const a of market.assets.values()) {
      if (a.custody !== 'owned' || a.locked) continue;
      if (a.tradeLockUntil && Date.parse(a.tradeLockUntil) > clockMs) continue;
      const acct = market.accounts.get(a.ownerId);
      if (!acct || acct.activeDeckAssetIds.includes(a.assetId)) continue;
      if (!byOwner.has(a.ownerId)) byOwner.set(a.ownerId, []);
      byOwner.get(a.ownerId).push(a);
    }
    return byOwner;
  };
  const ownedTemplates = accountId => {
    const out = new Map();
    for (const a of market.assets.values()) {
      if (a.ownerId !== accountId) continue;
      out.set(a.templateId, (out.get(a.templateId) ?? 0) + 1);
    }
    return out;
  };
  const anchorFor = templateId => market.getReferenceBand(templateId, 'base')?.median ?? baseAnchor;
  const clamp = price => Math.max(MIN_LISTING_PRICE, Math.min(MAX_LISTING_PRICE, Math.round(price)));
  const stallPricesByDay = [];
  const snapshots = [];
  let washAttempts = 0;
  let honestListings = 0;
  let farmClaims = 0;
  let farmTransfers = 0;
  let farmCoinsMoved = 0;
  let farmBuybacks = 0;
  const farmHeld = []; // { assetId, holderId, boughtDay }

  for (let day = 1; day <= days; day++) {
    clockMs = startMs + day * DAY_MS + 12 * 3600 * 1000;
    market.sweepExpired();
    if (day === lateJoinDay) {
      for (const h of joinPending) agents.push(register(h.id, h.role, h.platform, day));
    }

    // 1) Daily claims: honest players when active; the wash ring and the farm every day.
    const activeToday = agents.filter(() => rng() < activeShare);
    for (const ag of [...activeToday, ...washers, ...farm, ...(farmMain ? [farmMain] : [])]) {
      const claimed = attempt(() => market.claimDaily({ actorId: ag.accountId, idempotencyKey: `claim-${ag.accountId}-${day}` }));
      if (claimed && (ag.role === 'farm' || ag.role === 'farm-main')) farmClaims++;
    }

    let index = tradableIndex();
    const tradable = id => (index.get(id) ?? []).filter(a => a.custody === 'owned');

    // 2) Honest listings: one duplicate (or any spare when the owner holds 3+ of a template) per active player.
    for (const ag of activeToday) {
      if ([...market.listings.values()].some(l => l.status === 'open' && l.sellerId === ag.accountId)) continue;
      const counts = ownedTemplates(ag.accountId);
      const spare = tradable(ag.accountId).find(a => (counts.get(a.templateId) ?? 0) >= 2);
      if (!spare || (ag.role === 'casual' && rng() < 0.6)) continue;
      const ask = clamp(anchorFor(spare.templateId) * (0.9 + rng() * 0.25));
      if (attempt(() => market.createListing({ actorId: ag.accountId, assetId: spare.assetId, priceCoins: ask, platform: ag.platform, durationHours: 72, idempotencyKey: key('cl') }))) {
        honestListings++;
      }
    }

    // 3) Collectors and traders buy pool cards they lack.
    const feeFriction = 1 - (feeBps / 10_000) * 0.85;
    for (const ag of activeToday) {
      if (ag.role === 'casual') continue;
      const counts = ownedTemplates(ag.accountId);
      const acct = market.accounts.get(ag.accountId);
      const offers = [...market.listings.values()]
        .filter(l => l.status === 'open' && l.sellerId !== ag.accountId)
        .map(l => ({ l, asset: market.assets.get(l.assetId) }))
        .filter(({ asset }) => pool.includes(asset.templateId) && !counts.has(asset.templateId))
        .sort((x, y) => x.l.priceCoins - y.l.priceCoins);
      const best = offers[0];
      if (!best) continue;
      const willing = Math.round(anchorFor(best.asset.templateId) * 1.25 * feeFriction);
      if (best.l.priceCoins <= Math.max(MIN_LISTING_PRICE, willing) && acct.coins >= best.l.priceCoins) {
        const done = attempt(() => market.buyListing({ actorId: ag.accountId, listingId: best.l.listingId, buyerPlatform: ag.platform, idempotencyKey: key('cb') }));
        if (done) {
          noteTrade(ag.accountId, day);
          noteTrade(best.l.sellerId, day);
          stallPricesByDay.push({ day, price: best.l.priceCoins, templateId: best.asset.templateId });
        }
      }
    }

    // 4) 0%-fee swaps: barter a duplicate onto a listing of a missing template; friend codes between two players.
    index = tradableIndex();
    for (const ag of activeToday) {
      if (ag.role !== 'trader' && rng() < 0.7) continue;
      const counts = ownedTemplates(ag.accountId);
      const dup = tradable(ag.accountId).find(a => (counts.get(a.templateId) ?? 0) >= 2);
      if (!dup) continue;
      // A mutual match: a listing of a card this player lacks, from a seller who lacks the offered duplicate.
      const target = [...market.listings.values()].find(
        l =>
          l.status === 'open' &&
          l.sellerId !== ag.accountId &&
          !counts.has(market.assets.get(l.assetId).templateId) &&
          !ownedTemplates(l.sellerId).has(dup.templateId),
      );
      if (target && rng() < 0.5) {
        const offer = attempt(() => market.proposeBarterOnListing({ actorId: ag.accountId, listingId: target.listingId, offeredAssetIds: [dup.assetId], offeredCoins: 0, idempotencyKey: key('bp') }));
        if (offer && attempt(() => market.acceptBarter({ actorId: target.sellerId, barterId: offer.barterId, idempotencyKey: key('ba') }))) {
          noteTrade(ag.accountId, day);
          noteTrade(target.sellerId, day);
        }
        index = tradableIndex();
        continue;
      }
      const friend = pick(activeToday);
      if (!friend || friend.accountId === ag.accountId) continue;
      const friendCounts = ownedTemplates(friend.accountId);
      const give = tradable(ag.accountId).find(a => (counts.get(a.templateId) ?? 0) >= 2 && !friendCounts.has(a.templateId));
      const get = tradable(friend.accountId).find(a => (friendCounts.get(a.templateId) ?? 0) >= 2 && !counts.has(a.templateId));
      if (!give || !get) continue;
      const code = attempt(() => market.createFriendTradeCode({ actorId: ag.accountId, offeredAssetIds: [give.assetId], wantTemplateId: get.templateId, idempotencyKey: key('fc') }));
      if (code && attempt(() => market.redeemFriendTradeCode({ actorId: friend.accountId, code: code.code, counterAssetIds: [get.assetId], idempotencyKey: key('fr') }))) {
        noteTrade(ag.accountId, day);
        noteTrade(friend.accountId, day);
      }
      index = tradableIndex();
    }

    // 5) Want board every third day.
    if (day % 3 === 0) {
      const seeker = pick(activeToday.filter(a => a.role === 'collector'));
      if (seeker) {
        const counts = ownedTemplates(seeker.accountId);
        const missing = pool.filter(t => !counts.has(t));
        const templateId = missing.length ? pick(missing) : null;
        const bounty = templateId ? clamp(anchorFor(templateId)) : 0;
        if (templateId && market.accounts.get(seeker.accountId).coins >= bounty) {
          const want = attempt(() => market.postWantOrder({ actorId: seeker.accountId, templateId, offerCoins: bounty, durationHours: 72, idempotencyKey: key('wp') }));
          if (want) {
            index = tradableIndex();
            for (const seller of activeToday) {
              if (seller.accountId === seeker.accountId) continue;
              const sCounts = ownedTemplates(seller.accountId);
              const card = tradable(seller.accountId).find(a => a.templateId === templateId && (sCounts.get(templateId) ?? 0) >= 2);
              if (card && attempt(() => market.fulfillWantOrder({ actorId: seller.accountId, wantOrderId: want.wantOrderId, assetId: card.assetId, idempotencyKey: key('wf') }))) {
                noteTrade(seller.accountId, day);
                noteTrade(seeker.accountId, day);
                break;
              }
            }
          }
        }
      }
    }

    // 6) Wash ring: ping-pong a claimed card at 5x reference every second day, paid from claims only.
    if (day % 2 === 0) {
      index = tradableIndex();
      for (let i = 0; i + 1 < washers.length; i += 2) {
        const [a, b] = rng() < 0.5 ? [washers[i], washers[i + 1]] : [washers[i + 1], washers[i]];
        const card = tradable(a.accountId)[0];
        const buyer = market.accounts.get(b.accountId);
        if (!card) continue;
        washAttempts++;
        const price = clamp(Math.min(buyer.coins, anchorFor(card.templateId) * 5));
        if (buyer.coins < price) continue;
        const l = attempt(() => market.createListing({ actorId: a.accountId, assetId: card.assetId, priceCoins: price, durationHours: 24, idempotencyKey: key('wl') }));
        if (l) attempt(() => market.buyListing({ actorId: b.accountId, listingId: l.listingId, idempotencyKey: key('wb') }));
      }
    }

    // 7) Sybil farm: each farm account buys a main-account card at its whole balance; after the 24 h cooldown
    // it sells the card back to the main at the 20-coin floor so the main can reuse it.
    if (farmMain) {
      index = tradableIndex();
      for (const held of farmHeld.filter(h => !h.returned)) {
        const asset = market.assets.get(held.assetId);
        if (asset.ownerId !== held.holderId || (asset.tradeLockUntil && Date.parse(asset.tradeLockUntil) > clockMs)) continue;
        const back = attempt(() => market.createListing({ actorId: held.holderId, assetId: held.assetId, priceCoins: MIN_LISTING_PRICE, durationHours: 24, idempotencyKey: key('fbl') }));
        if (back && attempt(() => market.buyListing({ actorId: farmMain.accountId, listingId: back.listingId, idempotencyKey: key('fbb') }))) {
          held.returned = true;
          farmBuybacks++;
        }
      }
      index = tradableIndex();
      const mainCards = [...tradable(farmMain.accountId)];
      for (const f of farm) {
        const fAcct = market.accounts.get(f.accountId);
        const card = mainCards.shift();
        if (!card || fAcct.coins < MIN_LISTING_PRICE) continue;
        const price = clamp(fAcct.coins);
        const l = attempt(() => market.createListing({ actorId: farmMain.accountId, assetId: card.assetId, priceCoins: price, durationHours: 24, idempotencyKey: key('fl') }));
        if (l && attempt(() => market.buyListing({ actorId: f.accountId, listingId: l.listingId, idempotencyKey: key('fb') }))) {
          farmTransfers++;
          farmCoinsMoved += price;
          farmHeld.push({ assetId: card.assetId, holderId: f.accountId, boughtDay: day });
        } else if (l) {
          attempt(() => market.cancelListing({ actorId: farmMain.accountId, listingId: l.listingId, idempotencyKey: key('fc-x') }));
        }
      }
    }

    if (day === 1 || day === 30 || day === 60 || day === days) {
      const audit = market.getEconomyAudit();
      const honestBalances = agents.map(a => market.accounts.get(a.accountId).coins);
      const dayZero = agents.filter(a => a.joinDay === 0);
      const fullPool = dayZero.filter(a => pool.every(t => ownedTemplates(a.accountId).has(t))).length;
      snapshots.push({
        day,
        players: agents.length,
        mintedCoinsTotal: audit.mintedCoinsTotal,
        burnedCoinsTotal: audit.burnedCoinsTotal,
        honestAvgCoins: Math.round(honestBalances.reduce((t, c) => t + c, 0) / Math.max(1, honestBalances.length)),
        completedTrades: audit.completedTrades,
        // Day-0 joiners who hold every pool character: past that point a claim brings them only duplicates.
        fullPoolSharePct: Math.round((fullPool / Math.max(1, dayZero.length)) * 1000) / 10,
      });
    }
  }

  clockMs += 8 * DAY_MS;
  market.sweepExpired();
  const pulse = market.getMarketPulse();
  const audit = pulse.audit;
  const honestFinal = agents.map(a => market.accounts.get(a.accountId).coins);
  const honestTotal = honestFinal.reduce((t, c) => t + c, 0);
  const honestAvgCoins = Math.round(honestTotal / Math.max(1, honestFinal.length));
  const medianStallPrice = medianOf(stallPricesByDay.map(p => p.price));
  const salesInMonth = m => stallPricesByDay.filter(p => p.day > (m - 1) * 30 && p.day <= m * 30);
  const salesByMonth = [1, 2, 3].map(m => salesInMonth(m).length);
  const medianPriceByMonth = [1, 2, 3].map(m => medianOf(salesInMonth(m).map(p => p.price)));
  // Spare copies: pool-character copies an honest player holds beyond one of each (the unsold surplus).
  const spareCopies = list =>
    list.length
      ? Math.round(
          (list.reduce((t, a) => {
            const counts = ownedTemplates(a.accountId);
            return t + pool.reduce((u, id) => u + Math.max(0, (counts.get(id) ?? 0) - 1), 0);
          }, 0) /
            list.length) *
            10,
        ) / 10
      : 0;
  const floorShare = stallPricesByDay.length
    ? Math.round((stallPricesByDay.filter(p => p.price === MIN_LISTING_PRICE).length / stallPricesByDay.length) * 1000) / 10
    : 0;
  const distinctOwned = list =>
    list.length
      ? Math.round((list.reduce((t, a) => t + [...ownedTemplates(a.accountId).keys()].filter(t2 => pool.includes(t2)).length, 0) / list.length) * 10) / 10
      : 0;
  const early = agents.filter(a => a.joinDay === 0);
  const late = agents.filter(a => a.joinDay > 0);
  const daysToFirstTrade = list => {
    const waits = list.map(a => (firstTrade.has(a.accountId) ? firstTrade.get(a.accountId) - a.joinDay : null)).filter(v => v !== null);
    return { traded: waits.length, of: list.length, medianDays: medianOf(waits) };
  };
  const farmMainCoins = farmMain ? market.accounts.get(farmMain.accountId).coins : 0;
  return {
    config: { model: 'daily-claim', days, players, feeBps, feePct: feeBps / 100, seed, claimCoins, claimCards, poolSize: pool.length, openingPrice: baseAnchor, activeShare, farmAccounts },
    audit,
    summary: {
      totalTrades: pulse.totalTrades,
      kinds: pulse.kinds,
      totalCoinVolume: pulse.totalCoinVolume,
      pureZeroFeeSwaps: pulse.pureZeroFeeSwaps,
      pureBarterSharePct: pulse.pureBarterSharePct,
      mintedCoinsTotal: audit.mintedCoinsTotal,
      burnedCoinsTotal: audit.burnedCoinsTotal,
      burnShareOfMintedPct: Math.round((audit.burnedCoinsTotal / Math.max(1, audit.mintedCoinsTotal)) * 1000) / 10,
      honestAvgCoins,
      honestGini: computeGini(honestFinal),
      medianStallPrice,
      medianPriceByMonth,
      honestStallSalesByMonth: salesByMonth,
      claimsPerMedianCard: medianStallPrice ? Math.round((medianStallPrice / Math.max(1, claimCoins)) * 10) / 10 : null,
      floorPriceSharePct: floorShare,
      stallSales: stallPricesByDay.length,
      honestListings,
      sellThroughPct: honestListings ? Math.round((stallPricesByDay.length / honestListings) * 1000) / 10 : 0,
      claimedCardsTotal: [...market.assets.values()].filter(a => a.origin === 'daily-claim').length,
      spareCopiesEarly: spareCopies(early),
      poolTemplatesOwnedEarly: distinctOwned(early),
      poolTemplatesOwnedLate: distinctOwned(late),
      firstTradeEarly: daysToFirstTrade(early),
      firstTradeLate: daysToFirstTrade(late),
      washAttempts,
      washFlaggedCount: audit.washExcludedTrades,
      farm: {
        accounts: farmAccounts,
        claims: farmClaims,
        // Cards the farm accounts claimed; the model moves only coins, but a 0%-fee barter could pass these on too.
        cardsClaimed: farmClaims * claimCards,
        transfers: farmTransfers,
        buybacks: farmBuybacks,
        coinsMoved: farmCoinsMoved,
        mainFinalCoins: farmMainCoins,
        mainVsHonestAvg: honestAvgCoins ? Math.round((farmMainCoins / honestAvgCoins) * 10) / 10 : null,
        mainShareOfMintedPct: Math.round((farmMainCoins / Math.max(1, audit.mintedCoinsTotal)) * 1000) / 10,
      },
    },
    snapshots,
  };
}

/**
 * The owner's claim (100 coins and 3 cards, 2026-12-10) against the 2026-12-09 provisional claim (20 coins and 1 card),
 * split into its coin and card parts; then fee, pool, opening-price and sybil-farm sweeps at the owner's claim.
 */
export function compareDailyClaimScenarios({
  days = 90,
  players = 80,
  seed = 20261209,
  feeScenarios = [0, 500, 800],
} = {}) {
  const run = (label, opts) => ({ label, ...runDailyClaimSimulation({ days, players, seed, ...opts }) });
  const commons = DAILY_CLAIM_CARD_POOL.filter(id => (CARD_RARITIES[id] ?? 'common') === 'common');
  const owner = `${DAILY_CLAIM_COINS} coins + ${DAILY_CLAIM_CARD_COUNT} cards`;
  return {
    days,
    players,
    seed,
    claimSweep: [
      run('20 coins + 1 card (2026-12-09 provisional)', { claimCoins: 20, claimCards: 1 }),
      run('100 coins + 1 card', { claimCoins: 100, claimCards: 1 }),
      run('20 coins + 3 cards', { claimCoins: 20, claimCards: 3 }),
      run(`${owner} (owner, 2026-12-10)`, {}),
    ],
    feeSweep: feeScenarios.map(feeBps => run(`${feeBps / 100}% fee`, { feeBps })),
    poolSweep: [
      run(`all ${DAILY_CLAIM_CARD_POOL.length} characters`, {}),
      run(`${commons.length} commons only`, { claimPool: commons }),
    ],
    openingSweep: [
      run(`opening price ${Math.round(DAILY_CLAIM_COINS * 1.5)} (1.5x the claim's coins)`, {}),
      run(`opening price ${Math.round((DAILY_CLAIM_COINS * 1.5) / DAILY_CLAIM_CARD_COUNT)} (1.5x the claim's coins per card)`, {
        openingPrice: Math.round((DAILY_CLAIM_COINS * 1.5) / DAILY_CLAIM_CARD_COUNT),
      }),
    ],
    farmSweep: [run('6 farm accounts', {}), run('20 farm accounts', { farmAccounts: 20 })],
    controls: [run('no sybil farm', { farmAccounts: 0 }), run('second seed (7)', { seed: 7 })],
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

function printDailyClaimReport(claims) {
  console.log(`# Daily-claim rerun (Decisions 4 and 18): seed=${claims.seed}, players=${claims.players}, days=${claims.days}\n`);
  const header =
    '| Scenario | Claim | Fee | Pool | Opening price | Trades (stall/barter/want/code) | Burned / minted | Honest avg coins (day 90) | Gini | Honest stall sales (months 1/2/3) | Median honest price (all; months 1/2/3) | Sell-through | Honest sales at the 20-coin floor | Pool cards held, day-0 / day-30 joiners | Day-0 joiners holding all pool characters (day 30/60/90) | Spare copies per day-0 joiner | Median days to first trade, day-0 / day-30 joiners | Farm coins moved | Farm cards claimed | Farm main coins (day 90) | Farm main vs honest avg | Conservation |';
  const rule = '|---|---|---:|---:|---:|---|---:|---:|---:|---|---|---:|---:|---|---|---:|---|---:|---:|---:|---:|:---:|';
  const row = sc => {
    const s = sc.summary;
    const ok = sc.audit.coinsConserved && sc.audit.cardsConserved ? 'PASS' : 'FAIL';
    const k = s.kinds;
    const full = sc.snapshots.filter(x => x.day !== 1).map(x => `${x.fullPoolSharePct}%`).join(' / ');
    const months = s.medianPriceByMonth.map(v => v ?? '-').join(' / ');
    return `| ${sc.label} | ${sc.config.claimCoins} + ${sc.config.claimCards} | ${sc.config.feePct}% | ${sc.config.poolSize} | ${sc.config.openingPrice} | ${s.totalTrades} (${k.stall}/${k.barter}/${k.want}/${k.friendCode}) | ${s.burnedCoinsTotal.toLocaleString()} / ${s.mintedCoinsTotal.toLocaleString()} (${s.burnShareOfMintedPct}%) | ${s.honestAvgCoins.toLocaleString()} | ${s.honestGini} | ${s.honestStallSalesByMonth.join(' / ')} | ${s.medianStallPrice ?? '-'}; ${months} | ${s.sellThroughPct}% | ${s.floorPriceSharePct}% | ${s.poolTemplatesOwnedEarly} / ${s.poolTemplatesOwnedLate} | ${full} | ${s.spareCopiesEarly} | ${s.firstTradeEarly.medianDays ?? '-'} / ${s.firstTradeLate.medianDays ?? '-'} | ${s.farm.coinsMoved.toLocaleString()} | ${s.farm.cardsClaimed.toLocaleString()} | ${s.farm.mainFinalCoins.toLocaleString()} | ${s.farm.accounts ? `${s.farm.mainVsHonestAvg}x` : '-'} | ${ok} |`;
  };
  for (const [title, list] of [
    ['Claim: the owner\'s 100 coins + 3 cards against the provisional 20 + 1, split into coins and cards (5% fee)', claims.claimSweep],
    [`Fee at the owner's claim (${DAILY_CLAIM_COINS} coins + ${DAILY_CLAIM_CARD_COUNT} cards)`, claims.feeSweep],
    ["Pool at the owner's claim and the coded fee", claims.poolSweep],
    ["Opening price at the owner's claim", claims.openingSweep],
    ["Sybil farm size at the owner's claim", claims.farmSweep],
    ['Controls', claims.controls],
  ]) {
    console.log(`## ${title}\n`);
    console.log(header);
    console.log(rule);
    for (const sc of list) console.log(row(sc));
    console.log('');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const jsonMode = process.argv.includes('--json');
  const claims = compareDailyClaimScenarios();
  const comparison = compareFeeScenarios();
  if (jsonMode) console.log(JSON.stringify({ dailyClaim: claims, legacy: comparison }, null, 2));
  else {
    printDailyClaimReport(claims);
    printMarkdownReport(comparison);
  }
  const failed = [
    ...claims.claimSweep,
    ...claims.feeSweep,
    ...claims.poolSweep,
    ...claims.openingSweep,
    ...claims.farmSweep,
    ...claims.controls,
    ...comparison.scenarios,
  ].filter(
    sc => !sc.audit.coinsConserved || !sc.audit.cardsConserved || sc.audit.duplicateEscrowAssets !== 0,
  );
  if (failed.length) {
    console.error('FAIL: Economy simulation failed coin or card conservation audit.');
    process.exit(1);
  }
}
