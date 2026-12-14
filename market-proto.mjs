/** Interactive Cross-Platform Trading Post Preview (/market-proto.html).
 * Runs the real CrossPlatformMarket engine with Mythseal's real cards, WebP printings,
 * and live iOS / Steam / Web persona switching. Preview-only (never shipped in dist/). */
import { CARDS, FACTIONS, getCard } from './engine.mjs';
import { getXPProgress } from './collection.mjs';
import { cardPresentation, PRINT_TREATMENTS, printFrameMarkup } from './card-presentation.mjs';
import {
  calculateMarketFee,
  CrossPlatformMarket,
  MarketError,
  PLATFORM_LABELS,
} from './market-core.mjs';
import { createMarketShellAdapter } from './market-tab-adapter.mjs';
// Decision 3 (b): accounts trade only 24 h after they are created, so the seeded personas existed well before
// the clock this file starts at.
const SEEDED_ACCOUNTS_CREATED_AT = '2026-11-01T00:00:00.000Z';

const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const RARITY_LABEL = { common: '凡', rare: '靈', epic: '神' };

function createSeededMarket() {
  let virtualTime = Date.parse('2026-12-02T10:30:00Z');
  const market = new CrossPlatformMarket({ nowFn: () => new Date(virtualTime) });

  // 3 cross-platform personas sharing the unified Mythseal account ledger.
  market.registerAccount({
    accountId: 'ios-player',
    createdAt: SEEDED_ACCOUNTS_CREATED_AT,
    handle: '青燈弈客',
    platform: 'ios',
    startingCoins: 520,
    completedMatches: 9,
    arenaPoints: 1240,
    bio: 'iOS 隨行收藏家，專收西行異畫與高歷練戰卡，歡迎以契易契！',
  });
  market.registerAccount({
    accountId: 'steam-player',
    createdAt: SEEDED_ACCOUNTS_CREATED_AT,
    handle: '霧隱行者',
    platform: 'steam',
    startingCoins: 680,
    completedMatches: 14,
    arenaPoints: 1480,
    bio: 'Steam Deck 弈客，主打白骨領契與赤燼快攻，常備待交換架。',
  });
  market.registerAccount({
    accountId: 'web-player',
    createdAt: SEEDED_ACCOUNTS_CREATED_AT,
    handle: '雲闕藏家',
    platform: 'web',
    startingCoins: 460,
    completedMatches: 18,
    arenaPoints: 1620,
    bio: 'mythseal.com 網頁典藏者，收藏滿級天工版畫。',
  });

  // iOS player's cards
  const iosWukong = market.grantCard({
    ownerId: 'ios-player',
    templateId: 'wukong',
    printingId: 'wx01-005-aa1',
    xp: 420,
    appearances: 11,
    wins: 8,
    origin: '西行續卷 · 火焰山三連戰',
  });
  const iosGuanyu = market.grantCard({
    ownerId: 'ios-player',
    templateId: 'guanyu',
    xp: 220,
    appearances: 7,
    wins: 5,
    origin: '霧隱渡口初通',
    forTrade: true,
  });
  const iosGuanyin = market.grantCard({
    ownerId: 'ios-player',
    templateId: 'guanyin',
    printingId: 'wx01-003-aa1',
    xp: 120,
    appearances: 4,
    wins: 3,
    origin: '西行印兌換',
    forTrade: true,
  });
  const iosDaiyu = market.grantCard({
    ownerId: 'ios-player',
    templateId: 'lindaiyu',
    xp: 260,
    appearances: 8,
    wins: 6,
    origin: '紅樓雅集',
    inActiveDeck: true,
    locked: true,
  });
  // Archived bulk Lv.1 duplicate demonstrating 靜心藏匣 Bulk Archive Drawer.
  market.grantCard({
    ownerId: 'ios-player',
    templateId: 'guanyu',
    xp: 0,
    appearances: 0,
    wins: 0,
    origin: '群英秘匣餘卡',
    archived: true,
  });

  // Steam player's cards
  const steamBaigu = market.grantCard({
    ownerId: 'steam-player',
    templateId: 'baigu',
    printingId: 'wx01-009-laa1',
    xp: 440,
    appearances: 13,
    wins: 9,
    origin: '白骨嶺首勝',
  });
  const steamLiuer = market.grantCard({
    ownerId: 'steam-player',
    templateId: 'liuer',
    printingId: 'wx01-012-ink1',
    xp: 110,
    appearances: 3,
    wins: 2,
    origin: '墨卷秘匣（賺取靈幣）',
  });
  const steamZhuge = market.grantCard({
    ownerId: 'steam-player',
    templateId: 'zhugeliang',
    xp: 280,
    appearances: 9,
    wins: 6,
    origin: '赤燼關對局',
    forTrade: true,
  });

  // Web player's cards
  const webWukongTr = market.grantCard({
    ownerId: 'web-player',
    templateId: 'wukong',
    printingId: 'wx01-005-tr1',
    xp: 700,
    appearances: 22,
    wins: 17,
    origin: '神契匣 · 定海神珍',
  });
  const webTieshan = market.grantCard({
    ownerId: 'web-player',
    templateId: 'tieshan',
    printingId: 'wx01-010-aa1',
    xp: 140,
    appearances: 5,
    wins: 3,
    origin: '芭蕉洞試煉',
    forTrade: true,
  });
  const webNezha = market.grantCard({
    ownerId: 'web-player',
    templateId: 'nezha',
    xp: 90,
    appearances: 3,
    wins: 2,
    origin: '山海行旅',
  });

  // Seed Collector Showcases & Leader Portraits (領契肖像 + 3 張珍藏展架).
  market.setProfileShowcase({
    actorId: 'ios-player',
    leaderAssetId: iosWukong.assetId,
    showcaseAssetIds: [iosWukong.assetId, iosGuanyin.assetId, iosDaiyu.assetId],
  });
  market.setProfileShowcase({
    actorId: 'steam-player',
    leaderAssetId: steamBaigu.assetId,
    showcaseAssetIds: [steamBaigu.assetId, steamLiuer.assetId, steamZhuge.assetId],
  });
  market.setProfileShowcase({
    actorId: 'web-player',
    leaderAssetId: webWukongTr.assetId,
    showcaseAssetIds: [webWukongTr.assetId, webTieshan.assetId, webNezha.assetId],
  });

  // Seed Mutual Cross-Platform Wishlists (iOS wants Steam's Zhugeliang & Baigu Leader; Steam wants iOS's Guanyu & Guanyin AA!).
  market.addWishlistItem({
    actorId: 'ios-player',
    templateId: 'zhugeliang',
    minLevel: 2,
    featured: true,
    idempotencyKey: 'seed-wish-ios-1',
  });
  market.addWishlistItem({
    actorId: 'ios-player',
    templateId: 'baigu',
    treatment: 'leader',
    featured: true,
    idempotencyKey: 'seed-wish-ios-2',
  });
  market.addWishlistItem({
    actorId: 'steam-player',
    templateId: 'guanyu',
    minLevel: 2,
    featured: true,
    idempotencyKey: 'seed-wish-steam-1',
  });
  market.addWishlistItem({
    actorId: 'steam-player',
    templateId: 'guanyin',
    treatment: 'aa',
    featured: true,
    idempotencyKey: 'seed-wish-steam-2',
  });
  market.addWishlistItem({
    actorId: 'web-player',
    templateId: 'liuer',
    treatment: 'ink',
    featured: true,
    idempotencyKey: 'seed-wish-web-1',
  });

  // Seed initial cross-platform stalls, 1 barter offer, 1 want order, and 1 historical sale for reference band.
  market.createListing({
    actorId: 'ios-player',
    assetId: iosWukong.assetId,
    priceCoins: 320,
    note: '實戰練至四階，誠換墨卷或直接承接',
    idempotencyKey: 'seed-l1',
  });
  const l2 = market.createListing({
    actorId: 'steam-player',
    assetId: steamBaigu.assetId,
    priceCoins: 360,
    note: 'Steam Deck 實戰領契，保留全部勝場履歷',
    idempotencyKey: 'seed-l2',
  });
  market.createListing({
    actorId: 'web-player',
    assetId: webWukongTr.assetId,
    priceCoins: 540,
    note: '滿級天工定海神珍，可議以契易契',
    idempotencyKey: 'seed-l3',
  });

  // Seed a cross-platform Want Order from Steam player seeking Guanyin AA Lv.2+.
  market.postWantOrder({
    actorId: 'steam-player',
    templateId: 'guanyin',
    treatment: 'aa',
    minLevel: 2,
    offerCoins: 240,
    note: '尋二階以上甘露回春異畫補雲闕隊',
    idempotencyKey: 'seed-w1',
  });

  // Seed a live Friend Trade Code from Steam player offering Six-Eared Macaque INK.
  const seedCode = market.createFriendTradeCode({
    actorId: 'steam-player',
    offeredAssetIds: [steamLiuer.assetId],
    wantTemplateId: 'guanyu',
    wantMinLevel: 2,
    note: '與朋友跨平台零契稅互換關羽',
    idempotencyKey: 'seed-fc1',
  });

  // Seed an active Price-Watch Alert on iOS player watching Tieshan AA <= 280 coins
  // (when Web player lists Tieshan AA at <= 280, iOS player receives an instant alert & 5-tab dock badge!).
  market.createPriceAlert({
    actorId: 'ios-player',
    templateId: 'tieshan',
    treatment: 'aa',
    minLevel: 1,
    maxPriceCoins: 280,
    idempotencyKey: 'seed-alert-ios',
  });

  return {
    market,
    seedCode: seedCode.code,
    advanceClockHours(hours) {
      virtualTime += hours * 3600 * 1000;
    },
    seedListingForBarter: l2.listingId,
  };
}

const ctx = createSeededMarket();
const reducedMotion =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  activeActor: 'ios-player',
  activeTab: 'stalls', // 'stalls' | 'barter' | 'wants' | 'bag' | 'pulse' | 'alerts' | 'profile'
  bagLayout: 'copies', // 'copies' | 'groups'
  bagFilter: 'all', // 'all' | 'tradable' | 'for-trade' | 'locked' | 'active-market'
  expandedGroupId: null,
  viewedProfileId: 'steam-player',
  filters: { faction: 'all', treatment: 'all', minLevel: 1, query: '', sort: 'newest' },
  modal: null, // { type: 'provenance' | 'propose-barter' | 'seal-confirm', ... }
  redeemCodeInput: ctx.seedCode,
  toastTimer: null,
  audioMuted: reducedMotion,
  waveCount: 0,
  liveApiBackend: null,
  sseConnected: false,
  ssePushCount: 0,
};

const previewParams =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const previewSealEnabled = previewParams.get('seal') === '1';

const shellAdapter = createMarketShellAdapter({
  market: ctx.market,
  getActorId: () => state.activeActor,
  tradingPostEnabled: true,
  walletSealEnabled: previewSealEnabled,
});

let audioCtx = null;
const PENTATONIC_D = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33]; // D4 E4 F#4 A4 B4 D5

function playStampFoley(kind = 'tab') {
  if (state.audioMuted || typeof window === 'undefined') return;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return;
  try {
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;

    const note = (freq, startOffset, dur, gainPeak, type = 'triangle') => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    const sealThump = (startOffset = 0) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(102, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(46, now + startOffset + 0.085);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.09, now + startOffset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + 0.095);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + 0.11);
    };

    if (kind === 'settle') {
      sealThump(0);
      note(PENTATONIC_D[0], 0.03, 0.22, 0.045, 'triangle');
      note(PENTATONIC_D[3], 0.085, 0.28, 0.05, 'triangle');
      note(PENTATONIC_D[5], 0.145, 0.36, 0.055, 'sine');
    } else if (kind === 'swap') {
      sealThump(0);
      note(PENTATONIC_D[1], 0.025, 0.2, 0.04, 'triangle');
      note(PENTATONIC_D[4], 0.09, 0.3, 0.048, 'sine');
    } else if (kind === 'pulse') {
      note(PENTATONIC_D[2], 0, 0.18, 0.035, 'triangle');
      note(PENTATONIC_D[3], 0.06, 0.2, 0.04, 'triangle');
      note(PENTATONIC_D[5], 0.12, 0.32, 0.045, 'sine');
    } else if (kind === 'cancel') {
      note(PENTATONIC_D[1], 0, 0.12, 0.03, 'sine');
      note(PENTATONIC_D[0], 0.06, 0.16, 0.025, 'sine');
    } else {
      note(PENTATONIC_D[3], 0, 0.09, 0.022, 'sine');
    }
  } catch {}
}

/** Runs one live deterministic wave of cross-platform honest trades + a 5x wash-trade attack pair
 *  so designers/players can verify honest reference medians & strict conservation live in /market-proto.html. */
function runInteractiveMarketWave() {
  const wave = ++state.waveCount;
  const m = ctx.market;
  const androidId = 'android-player';
  if (!m.accounts.has(androidId)) {
    m.registerAccount({
      accountId: androidId,
      createdAt: SEEDED_ACCOUNTS_CREATED_AT,
      handle: '赤焰游俠',
      platform: 'android',
      startingCoins: 640,
      completedMatches: 12,
    });
  }
  const washA = 'wash-ring-a';
  const washB = 'wash-ring-b';
  if (!m.accounts.has(washA)) {
    m.registerAccount({ accountId: washA, createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '暗帳甲（洗售測試）', platform: 'steam', startingCoins: 5000, completedMatches: 5 });
    m.registerAccount({ accountId: washB, createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '暗帳乙（洗售測試）', platform: 'android', startingCoins: 5000, completedMatches: 5 });
  }

  // 1) Honest cross-platform stall trades (Web -> iOS & Android -> Steam) for Wukong AA and Liuer INK.
  const honestWk = m.grantCard({
    ownerId: 'web-player',
    templateId: 'wukong',
    printingId: 'wx01-005-aa1',
    xp: 240 + (wave % 3) * 40,
    appearances: 8,
    wins: 6,
    origin: `跨平台波次 #${wave}`,
  });
  const honestPriceWk = 300 + ((wave * 17) % 50);
  const lWk = m.createListing({
    actorId: 'web-player',
    assetId: honestWk.assetId,
    priceCoins: honestPriceWk,
    note: `誠實行情測試 #${wave}`,
    idempotencyKey: `wave-${wave}-wk-list`,
  });
  m.accounts.get('ios-player').coins += honestPriceWk;
  m.mintedCoinsTotal += honestPriceWk;
  m.buyListing({ actorId: 'ios-player', listingId: lWk.listingId, idempotencyKey: `wave-${wave}-wk-buy` });

  const honestLiuer = m.grantCard({
    ownerId: androidId,
    templateId: 'liuer',
    printingId: 'wx01-012-ink1',
    xp: 200,
    appearances: 6,
    wins: 4,
    origin: `跨平台波次 #${wave}`,
  });
  const honestPriceLiuer = 380 + ((wave * 23) % 60);
  const lLiuer = m.createListing({
    actorId: androidId,
    assetId: honestLiuer.assetId,
    priceCoins: honestPriceLiuer,
    note: `Android 墨卷實戰卡 #${wave}`,
    idempotencyKey: `wave-${wave}-liuer-list`,
  });
  m.accounts.get('steam-player').coins += honestPriceLiuer;
  m.mintedCoinsTotal += honestPriceLiuer;
  m.buyListing({ actorId: 'steam-player', listingId: lLiuer.listingId, idempotencyKey: `wave-${wave}-liuer-buy` });

  // 2) Zero-fee cross-platform Friend Trade Code swap (iOS <-> Android).
  const fcA = m.grantCard({ ownerId: 'ios-player', templateId: 'guanyu', xp: 160, origin: `跨平台波次 #${wave}` });
  const fcB = m.grantCard({ ownerId: androidId, templateId: 'nezha', xp: 160, origin: `跨平台波次 #${wave}` });
  const code = m.createFriendTradeCode({
    actorId: 'ios-player',
    offeredAssetIds: [fcA.assetId],
    wantTemplateId: 'nezha',
    note: `零契稅跨平台暗號 #${wave}`,
    idempotencyKey: `wave-${wave}-fc-c`,
  });
  m.redeemFriendTradeCode({
    actorId: androidId,
    code: code.code,
    counterAssetIds: [fcB.assetId],
    idempotencyKey: `wave-${wave}-fc-r`,
  });

  // 3) Adversarial 5x wash-trade ping-pong pair on Wukong AA (+25h past cooldown, inside 72h symmetric quarantine!).
  const washCard = m.grantCard({
    ownerId: washA,
    templateId: 'wukong',
    printingId: 'wx01-005-aa1',
    xp: 300,
    origin: `洗售攻防測試 #${wave}`,
  });
  const washPrice = 1650 + wave * 50;
  m.accounts.get(washB).coins += washPrice;
  m.mintedCoinsTotal += washPrice;
  const wl1 = m.createListing({
    actorId: washA,
    assetId: washCard.assetId,
    priceCoins: washPrice,
    idempotencyKey: `wave-${wave}-w1-l`,
  });
  m.buyListing({ actorId: washB, listingId: wl1.listingId, idempotencyKey: `wave-${wave}-w1-b` });

  ctx.advanceClockHours(25);
  m.accounts.get(washA).coins += washPrice + 100;
  m.mintedCoinsTotal += washPrice + 100;
  const wl2 = m.createListing({
    actorId: washB,
    assetId: washCard.assetId,
    priceCoins: washPrice + 100,
    idempotencyKey: `wave-${wave}-w2-l`,
  });
  m.buyListing({ actorId: washA, listingId: wl2.listingId, idempotencyKey: `wave-${wave}-w2-b` });

  return { wave, honestPriceWk, honestPriceLiuer, washPrice: washPrice + 100 };
}

const appEl = document.getElementById('market-app');
const modalRoot = document.getElementById('market-modal-root');
const toastRoot = document.getElementById('market-toast-root');

function showToast(message) {
  toastRoot.innerHTML = `<div class="toast" role="status">${esc(message)}</div>`;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toastRoot.innerHTML = '';
  }, 3400);
}

function miniCardMarkup(asset) {
  const card = getCard(asset.templateId);
  const pres = cardPresentation(card, { printId: asset.printingId, size: 'thumb' });
  const faction = FACTIONS[card.faction];
  const xpInfo = getXPProgress(asset.xp);
  const pct = Math.max(4, Math.round(xpInfo.progress * 100));
  return `
    <div class="mini-card-wrap">
      <div class="card" data-rarity="${esc(asset.rarity)}" data-treatment="${esc(asset.treatment)}">
        <span class="card-art" style="${pres.artStyle}" aria-hidden="true"></span>
        <span class="card-shade" aria-hidden="true"></span>
        <span class="card-rarity-frame" aria-hidden="true"></span>
        ${printFrameMarkup(card, { printId: asset.printingId })}
        <span class="card-lv-seal${xpInfo.maxed ? ' is-max' : ''}" title="Lv.${asset.level} · ${asset.xp} / 700 XP">${xpInfo.maxed ? 'Lv.5 圓滿' : `Lv.${asset.level}`}</span>
        <div class="card-top">
          <span class="card-faction-rarity">
            <span class="faction-label" style="--faction:${faction.color}">${faction.icon} ${esc(faction.name)}</span>
            <span class="card-rarity-badge">${RARITY_LABEL[asset.rarity] ?? '凡'}</span>
          </span>
        </div>
        <div class="card-copy">
          <h4 class="card-name">${esc(card.name)}</h4>
          <div class="card-stats">
            <span class="card-stat">力<strong>${card.power}</strong></span>
            <span class="card-stat">傷<strong>${card.damage}</strong></span>
          </div>
        </div>
        <div class="card-xp-hairline" aria-hidden="true"><span style="width:${pct}%"></span></div>
      </div>
    </div>
  `;
}

function platformBadge(platform) {
  const label = PLATFORM_LABELS[platform]?.short ?? platform;
  return `<span class="platform-chip" data-platform="${esc(platform)}">${esc(label)}</span>`;
}

function eligibleBagAssets(actorId) {
  const acct = ctx.market.accounts.get(actorId);
  const now = ctx.market._nowMs();
  return [...ctx.market.assets.values()]
    .filter(
      a =>
        a.ownerId === actorId &&
        a.custody === 'owned' &&
        !a.locked &&
        !acct.activeDeckAssetIds.includes(a.assetId) &&
        (!a.tradeLockUntil || Date.parse(a.tradeLockUntil) <= now),
    )
    // Surface Trade Binder (待交換架) copies first in Direct Barter & Friend Code pickers!
    .sort((a, b) => Number(b.forTrade) - Number(a.forTrade) || b.level - a.level);
}

function renderStallsTab() {
  const listings = ctx.market.browseListings(state.filters);
  const filterHtml = `
    <div class="filter-bar">
      <input type="search" id="f-query" placeholder="搜尋角色、賣家或備註…" value="${esc(state.filters.query)}">
      <select id="f-faction" aria-label="篩選陣營">
        <option value="all" ${state.filters.faction === 'all' ? 'selected' : ''}>全部陣營</option>
        ${Object.entries(FACTIONS)
          .map(([k, f]) => `<option value="${k}" ${state.filters.faction === k ? 'selected' : ''}>${esc(f.name)}</option>`)
          .join('')}
      </select>
      <select id="f-treatment" aria-label="篩選版本">
        <option value="all" ${state.filters.treatment === 'all' ? 'selected' : ''}>全部版別</option>
        ${Object.entries(PRINT_TREATMENTS)
          .map(([k, t]) => `<option value="${k}" ${state.filters.treatment === k ? 'selected' : ''}>${esc(t.name)} ${t.code}</option>`)
          .join('')}
      </select>
      <select id="f-level" aria-label="最低等級">
        ${[1, 2, 3, 4, 5]
          .map(lv => `<option value="${lv}" ${Number(state.filters.minLevel) === lv ? 'selected' : ''}>Lv.${lv}+</option>`)
          .join('')}
      </select>
      <select id="f-sort" aria-label="排序">
        <option value="newest" ${state.filters.sort === 'newest' ? 'selected' : ''}>最新上架</option>
        <option value="price-asc" ${state.filters.sort === 'price-asc' ? 'selected' : ''}>靈幣由低至高</option>
        <option value="price-desc" ${state.filters.sort === 'price-desc' ? 'selected' : ''}>靈幣由高至低</option>
        <option value="xp-desc" ${state.filters.sort === 'xp-desc' ? 'selected' : ''}>最高歷練</option>
      </select>
    </div>
  `;

  if (!listings.length) {
    return `${filterHtml}<div class="empty-state">目前沒有符合條件的集市攤位，可切換篩選或前往「我的行囊」上架。</div>`;
  }

  return `${filterHtml}
    <div class="stall-grid">
      ${listings
        .map(item => {
          const isMine = item.sellerId === state.activeActor;
          const treat = PRINT_TREATMENTS[item.card.treatment];
          const refText = item.referenceBand
            ? `近期中位 ${item.referenceBand.median}（${item.referenceBand.min}–${item.referenceBand.max}）`
            : '尚無近期參考成交';
          return `
            <article class="stall-card" data-listing-id="${esc(item.listingId)}">
              <div class="stall-card-top">
                ${miniCardMarkup(item.card)}
                <div class="stall-meta">
                  <div class="stall-title-row">
                    <h3>${esc(item.cardMeta.name)}</h3>
                    <span class="lv-pill">Lv.${item.card.level} · ${item.card.xp} XP</span>
                  </div>
                  <div class="stat-line">${esc(treat.name)} ${treat.code} · 勝 ${item.card.wins} / 戰 ${item.card.appearances}</div>
                  <div class="stat-line">賣家：${esc(item.sellerHandle)} ${platformBadge(item.sellerPlatform)}</div>
                  <div class="stat-line">${esc(refText)}</div>
                  ${item.openBarters > 0 ? `<div class="stat-line" style="color:var(--gold)">收到 ${item.openBarters} 份以契易契提案</div>` : ''}
                </div>
              </div>
              ${item.note ? `<p class="stall-note">「${esc(item.note)}」</p>` : ''}
              <div class="price-box">
                <div>
                  <strong>${item.priceCoins}</strong> <small>賺取靈幣</small>
                </div>
                <small>5% 契稅燒毀 ${item.feeCoins} · 賣家實得 ${item.sellerNetCoins}</small>
              </div>
              <div class="stall-actions">
                <button type="button" class="btn-sm" data-action="inspect-provenance" data-asset-id="${esc(item.assetId)}">歷戰履歷</button>
                ${
                  isMine
                    ? `<button type="button" class="btn-sm danger" data-action="cancel-listing" data-listing-id="${esc(item.listingId)}">撤回攤位</button>`
                    : `<button type="button" class="btn-sm gold" data-action="buy-listing" data-listing-id="${esc(item.listingId)}">立即承接</button>
                       <button type="button" class="btn-sm" data-action="open-barter" data-listing-id="${esc(item.listingId)}">以契易契</button>`
                }
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderBarterTab() {
  const actor = state.activeActor;
  const incoming = [...ctx.market.barters.values()].filter(b => b.sellerId === actor && b.status === 'open');
  const outgoing = [...ctx.market.barters.values()].filter(b => b.proposerId === actor && b.status === 'open');
  const openCodes = [...ctx.market.friendCodes.values()].filter(c => c.status === 'open');
  const tradable = eligibleBagAssets(actor);

  const cardNameOf = id => {
    const a = ctx.market.assets.get(id);
    if (!a) return id;
    return `${getCard(a.templateId).name} Lv.${a.level} (${PRINT_TREATMENTS[a.treatment].name})`;
  };

  return `
    <div class="two-col">
      <section class="panel">
        <h2>收到的以契易契提案（${incoming.length}）</h2>
        ${
          incoming.length
            ? incoming
                .map(
                  b => `
                  <div class="offer-row">
                    <div>
                      <strong>${esc(b.proposerHandle)}</strong> ${platformBadge(b.proposerPlatform)}
                      想交換你的 <strong>${esc(cardNameOf(b.targetAssetId))}</strong>
                    </div>
                    <div class="stat-line">
                      對方託管出價：${b.offeredAssetIds.map(id => esc(cardNameOf(id))).join(' + ')}
                      ${b.offeredCoins > 0 ? ` + ${b.offeredCoins} 靈幣（契稅 ${b.feeCoins}）` : ' · 純以卡易卡 0% 契稅'}
                    </div>
                    ${b.note ? `<p class="stall-note">「${esc(b.note)}」</p>` : ''}
                    <div class="stall-actions">
                      <button type="button" class="btn-sm gold" data-action="accept-barter" data-barter-id="${esc(b.barterId)}">同意原子互換</button>
                      <button type="button" class="btn-sm danger" data-action="decline-barter" data-barter-id="${esc(b.barterId)}">婉拒並退還託管</button>
                    </div>
                  </div>`,
                )
                .join('')
            : '<div class="empty-state">目前沒有待處理的交換提案。切換其他平台角色到「集市攤位」提出以契易契試試！</div>'
        }

        <h2 style="margin-top:20px">我發出的提案（${outgoing.length}）</h2>
        ${
          outgoing.length
            ? outgoing
                .map(
                  b => `
                  <div class="offer-row">
                    <div>向 <strong>${esc(b.sellerHandle)}</strong> ${platformBadge(b.sellerPlatform)} 提案交換 ${esc(cardNameOf(b.targetAssetId))}</div>
                    <div class="stat-line">已託管：${b.offeredAssetIds.map(id => esc(cardNameOf(id))).join(' + ')}${b.offeredCoins > 0 ? ` + ${b.offeredCoins} 靈幣` : ''}</div>
                    <div class="stall-actions">
                      <button type="button" class="btn-sm danger" data-action="withdraw-barter" data-barter-id="${esc(b.barterId)}">撤回提案並領回託管</button>
                    </div>
                  </div>`,
                )
                .join('')
            : '<div class="empty-state">尚未發出交換提案。</div>'
        }
      </section>

      <section class="panel">
        <h2>跨平台契書暗號（0% 契稅好友互換）</h2>
        <p class="stat-line" style="margin-top:0">任何 iOS、Android、Steam 或 Web 玩家都可鎖定 1 張卡產生暗號，分享給好友在其他平台一鍵原子互換。</p>

        <form id="friend-code-create-form" class="form-grid" style="margin-bottom:16px">
          <div class="form-row">
            <label class="form-label">我方提供卡牌（託管鎖定）
              <select class="market-select" name="offeredAssetId" ${tradable.length ? '' : 'disabled'}>
                ${
                  tradable.length
                    ? tradable.map(a => `<option value="${esc(a.assetId)}">${esc(cardNameOf(a.assetId))}</option>`).join('')
                    : '<option value="">無可交易卡牌</option>'
                }
              </select>
            </label>
            <label class="form-label">指定想要角色（選填）
              <select class="market-select" name="wantTemplateId">
                <option value="">不限角色</option>
                ${CARDS.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="form-row">
            <input class="market-input" name="note" placeholder="好友暗號備註（選填）" maxlength="80" style="flex:1">
            <button type="submit" class="btn-sm gold" ${tradable.length ? '' : 'disabled'}>產生契書暗號</button>
          </div>
        </form>

        <form id="friend-code-redeem-form" class="form-grid" style="border-top:1px solid var(--line);padding-top:14px">
          <div class="form-row">
            <label class="form-label">輸入跨平台契書暗號
              <input class="market-input" name="code" value="${esc(state.redeemCodeInput)}" placeholder="MS-XXXX-XXXX">
            </label>
            <label class="form-label">我方交付交換卡牌
              <select class="market-select" name="counterAssetId" ${tradable.length ? '' : 'disabled'}>
                ${
                  tradable.length
                    ? tradable.map(a => `<option value="${esc(a.assetId)}">${esc(cardNameOf(a.assetId))}</option>`).join('')
                    : '<option value="">無可交易卡牌</option>'
                }
              </select>
            </label>
          </div>
          <button type="submit" class="btn-sm gold" ${tradable.length ? '' : 'disabled'}>兌換暗號完成跨平台互換</button>
        </form>

        <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:12px">
          <div class="stat-line" style="margin-bottom:8px">目前有效暗號（點擊代碼即可帶入）：</div>
          ${
            openCodes.length
              ? openCodes
                  .map(
                    fc => `
                    <div class="offer-row">
                      <div class="form-row" style="justify-content:space-between">
                        <button type="button" class="code-chip" data-action="fill-code" data-code="${esc(fc.code)}">${esc(fc.code)}</button>
                        <span>${esc(fc.creatorHandle)} ${platformBadge(fc.creatorPlatform)}</span>
                      </div>
                      <div class="stat-line">
                        提供：${fc.offeredAssetIds.map(id => esc(cardNameOf(id))).join(' + ')}
                        ${fc.wantTemplateId ? ` · 指定換取 ${esc(getCard(fc.wantTemplateId).name)} Lv.${fc.wantMinLevel}+` : ' · 不限交換卡'}
                      </div>
                      ${
                        fc.creatorId === actor
                          ? `<button type="button" class="btn-sm danger" data-action="cancel-code" data-code="${esc(fc.code)}">撤銷暗號並解鎖卡牌</button>`
                          : ''
                      }
                    </div>`,
                  )
                  .join('')
              : '<div class="empty-state">目前沒有待兌換的契書暗號。</div>'
          }
        </div>
      </section>
    </div>
  `;
}

function renderWantsTab() {
  const actor = state.activeActor;
  const openWants = [...ctx.market.wants.values()].filter(w => w.status === 'open');
  const tradable = eligibleBagAssets(actor);

  return `
    <div class="two-col">
      <section class="panel">
        <h2>發佈求購懸賞（靈幣託管）</h2>
        <p class="stat-line" style="margin-top:0">預先託管賺取靈幣，跨平台任何玩家只要持有符合角色、版別與最低等級的卡牌即可一鍵交付成交。</p>
        <form id="want-create-form" class="form-grid">
          <div class="form-row">
            <label class="form-label">求購角色
              <select class="market-select" name="templateId">
                ${CARDS.map(c => `<option value="${esc(c.id)}">${esc(c.name)}（${esc(FACTIONS[c.faction].name)}）</option>`).join('')}
              </select>
            </label>
            <label class="form-label">版別要求
              <select class="market-select" name="treatment">
                <option value="">不限版別</option>
                ${Object.entries(PRINT_TREATMENTS)
                  .map(([k, t]) => `<option value="${k}">${esc(t.name)} ${t.code}</option>`)
                  .join('')}
              </select>
            </label>
          </div>
          <div class="form-row">
            <label class="form-label">最低等級
              <select class="market-select" name="minLevel">
                ${[1, 2, 3, 4, 5].map(lv => `<option value="${lv}">Lv.${lv}+</option>`).join('')}
              </select>
            </label>
            <label class="form-label">懸賞靈幣（20–100000）
              <input class="market-input" type="number" name="offerCoins" min="20" max="100000" value="220" required>
            </label>
          </div>
          <input class="market-input" name="note" placeholder="求購備註（例如：補赤燼隊主攻）" maxlength="80">
          <button type="submit" class="btn-sm gold">託管靈幣並發佈求購</button>
        </form>
      </section>

      <section class="panel">
        <h2>全平台求購清單（${openWants.length}）</h2>
        ${
          openWants.length
            ? openWants
                .map(w => {
                  const isMine = w.seekerId === actor;
                  const matching = isMine
                    ? []
                    : tradable.filter(
                        a =>
                          a.templateId === w.templateId &&
                          (!w.treatment || a.treatment === w.treatment) &&
                          a.level >= w.minLevel,
                      );
                  return `
                    <div class="offer-row" data-want-id="${esc(w.wantOrderId)}">
                      <div class="form-row" style="justify-content:space-between">
                        <strong>求購 ${esc(getCard(w.templateId).name)} ${w.treatment ? PRINT_TREATMENTS[w.treatment].name : '不限版別'} Lv.${w.minLevel}+</strong>
                        <strong style="color:var(--gold);font-family:Georgia,serif">${w.offerCoins} 靈幣</strong>
                      </div>
                      <div class="stat-line">發佈者：${esc(w.seekerHandle)} ${platformBadge(w.seekerPlatform)} · 交付實得 ${w.sellerNetCoins} 靈幣（5% 契稅燒毀 ${w.feeCoins}）</div>
                      ${w.note ? `<p class="stall-note">「${esc(w.note)}」</p>` : ''}
                      ${
                        isMine
                          ? `<button type="button" class="btn-sm danger" data-action="cancel-want" data-want-id="${esc(w.wantOrderId)}">取消求購並退還 ${w.offerCoins} 靈幣</button>`
                          : matching.length
                            ? `<div class="form-row">
                                 <select class="market-select" data-want-select="${esc(w.wantOrderId)}">
                                   ${matching.map(a => `<option value="${esc(a.assetId)}">${esc(getCard(a.templateId).name)} Lv.${a.level} (${a.xp} XP)</option>`).join('')}
                                 </select>
                                 <button type="button" class="btn-sm gold" data-action="fulfill-want" data-want-id="${esc(w.wantOrderId)}">一鍵交付領取 ${w.sellerNetCoins} 靈幣</button>
                               </div>`
                            : `<div class="stat-line">行囊中暫無符合條件且未鎖定的卡牌</div>`
                      }
                    </div>
                  `;
                })
                .join('')
            : '<div class="empty-state">目前沒有開放的求購懸賞。</div>'
        }
      </section>
    </div>
  `;
}

function renderBagTab() {
  const actor = state.activeActor;
  const acct = ctx.market.accounts.get(actor);
  const policy = shellAdapter.getPolicy();
  const now = ctx.market._nowMs();
  const allOwned = [...ctx.market.assets.values()].filter(a => a.ownerId === actor);
  const archivedCopies = allOwned.filter(a => a.archived && a.custody === 'owned');
  const activeBinder = allOwned.filter(a => !a.archived || a.custody !== 'owned');
  const forTradeCount = activeBinder.filter(a => a.forTrade && a.custody === 'owned').length;
  const lockedCount = activeBinder.filter(a => a.locked).length;

  const matchesBagFilter = a => {
    const inDeck = acct.activeDeckAssetIds.includes(a.assetId);
    const onCooldown = a.tradeLockUntil && Date.parse(a.tradeLockUntil) > now;
    if (state.bagFilter === 'tradable') return a.custody === 'owned' && !a.locked && !inDeck && !onCooldown;
    if (state.bagFilter === 'for-trade') return a.forTrade && a.custody === 'owned';
    if (state.bagFilter === 'locked') return a.locked;
    if (state.bagFilter === 'active-market') return a.custody === 'listed' || a.custody === 'escrowed';
    return true;
  };

  const renderCopyCard = a => {
    const inDeck = acct.activeDeckAssetIds.includes(a.assetId);
    const onCooldown = a.tradeLockUntil && Date.parse(a.tradeLockUntil) > now;
    const canList = a.custody === 'owned' && !a.locked && !inDeck && !onCooldown;
    const sealReceipt = ctx.market.sealedCollectibles.get(a.assetId);
    const refBand = ctx.market.getReferenceBand(a.templateId, a.treatment);
    const suggestedPrice = refBand ? refBand.median : 240;

    let chip = '<span class="status-chip owned">可交易</span>';
    if (a.custody === 'sealed') chip = '<span class="status-chip sealed">已封印上鏈 (ERC-721)</span>';
    else if (a.custody === 'listed') chip = '<span class="status-chip listed">集市寄售中</span>';
    else if (a.custody === 'escrowed') chip = '<span class="status-chip escrowed">交換託管中</span>';
    else if (a.locked) chip = '<span class="status-chip locked">🔒 已鎖定珍藏</span>';
    else if (a.forTrade) chip = '<span class="status-chip for-trade">🏷️ 待交換架</span>';
    else if (inDeck) chip = '<span class="status-chip deck">出戰牌組保護中</span>';
    else if (onCooldown) chip = '<span class="status-chip cooldown">轉手冷卻 24h（仍可立即出戰）</span>';

    const previewFee = calculateMarketFee(suggestedPrice);
    return `
      <article class="stall-card" data-bag-asset="${esc(a.assetId)}">
        <div class="stall-card-top">
          ${miniCardMarkup(a)}
          <div class="stall-meta">
            <div class="stall-title-row">
              <h3>${esc(getCard(a.templateId).name)}</h3>
              <span class="lv-pill">Lv.${a.level}</span>
            </div>
            <div class="print-chip-row">
              ${chip}
              ${a.wins >= 5 ? `<span class="veteran-crest">歷戰 ${a.wins} 勝</span>` : ''}
            </div>
            <div class="stat-line">${a.xp} XP · 勝 ${a.wins} / 戰 ${a.appearances}</div>
            <div class="stat-line">${refBand ? `行情中位 ${refBand.median} 靈幣` : '尚無近期參考價'} · ${esc(a.assetId)}</div>
            ${sealReceipt ? `<div class="stat-line" style="color:var(--gold)">${esc(sealReceipt.collectibleAssetId)} · Base Sepolia</div>` : ''}
          </div>
        </div>
        <div class="stall-actions">
          <button type="button" class="btn-sm" data-action="inspect-provenance" data-asset-id="${esc(a.assetId)}">同行記</button>
          ${
            a.custody === 'owned'
              ? `<button type="button" class="btn-sm" data-action="toggle-lock" data-asset-id="${esc(a.assetId)}">${a.locked ? '解鎖' : '🔒 鎖定'}</button>
                 <button type="button" class="btn-sm" data-action="toggle-for-trade" data-asset-id="${esc(a.assetId)}" ${inDeck || a.locked ? 'disabled' : ''}>${a.forTrade ? '移出交換架' : '🏷️ 待交換'}</button>
                 <button type="button" class="btn-sm" data-action="toggle-deck" data-asset-id="${esc(a.assetId)}">${inDeck ? '移出牌組' : '編入牌組'}</button>
                 ${!a.locked && !inDeck && !a.forTrade ? `<button type="button" class="btn-sm" data-action="toggle-archive" data-asset-id="${esc(a.assetId)}">收入藏匣</button>` : ''}`
              : ''
          }
          ${
            policy.canSealOnChain && canList
              ? `<button type="button" class="btn-sm" data-action="open-seal" data-asset-id="${esc(a.assetId)}">封印上鏈預覽</button>`
              : ''
          }
        </div>
        ${
          canList
            ? `<form class="form-row list-card-form" data-asset-id="${esc(a.assetId)}" style="border-top:1px solid var(--line);padding-top:10px">
                 <input class="market-input" type="number" name="price" min="20" max="100000" value="${suggestedPrice}" style="width:92px" aria-label="上架靈幣">
                 <button type="submit" class="btn-sm gold" style="flex:1">上架（實得約 ${previewFee.netCoins}）</button>
               </form>`
            : ''
        }
      </article>
    `;
  };

  let mainGridHtml = '';
  if (state.bagLayout === 'groups' && !state.expandedGroupId) {
    const groups = ctx.market.getBackpackGroups(actor, { includeArchived: false }).filter(g => g.copies.some(matchesBagFilter));
    mainGridHtml = groups.length
      ? `<div class="bag-grid">
           ${groups
             .map(g => {
               const range = g.minLevel === g.maxLevel ? `Lv.${g.minLevel}` : `Lv.${g.minLevel}–${g.maxLevel}`;
               return `
                 <article class="stall-card" data-group-template="${esc(g.templateId)}">
                   <div class="stall-card-top">
                     ${miniCardMarkup(g.cover)}
                     <div class="stall-meta">
                       <div class="stall-title-row">
                         <h3>${esc(g.cardName)}</h3>
                         <span class="stack-count-badge">藏 ×${g.totalCount}</span>
                       </div>
                       <div class="stat-line">${range} · ${g.prints.length} 種版別</div>
                       <div class="print-chip-row">
                         ${g.prints
                           .map(
                             p =>
                               `<span class="status-chip">${esc(PRINT_TREATMENTS[p.treatment]?.name ?? p.treatment)} ×${p.count}</span>`,
                           )
                           .join('')}
                       </div>
                       <div class="stat-line">待交換 ${g.forTradeCount} · 鎖定 ${g.lockedCount} · 寄售／託管 ${g.listedCount}</div>
                       ${g.referenceBand ? `<div class="stat-line" style="color:var(--gold)">參考中位 ${g.referenceBand.median} 靈幣</div>` : ''}
                     </div>
                   </div>
                   <div class="stall-actions">
                     <button type="button" class="btn-sm gold" data-action="expand-bag-group" data-template-id="${esc(g.templateId)}">展開此角色 ${g.totalCount} 張副本 ↗</button>
                   </div>
                 </article>`;
             })
             .join('')}
         </div>`
      : '<div class="empty-state">目前篩選下沒有相符的角色收藏。</div>';
  } else {
    const visibleCopies = activeBinder.filter(
      a => (!state.expandedGroupId || a.templateId === state.expandedGroupId) && matchesBagFilter(a),
    );
    const backBanner = state.expandedGroupId
      ? `<div style="margin-bottom:12px"><button type="button" class="btn-sm" data-action="close-bag-group">← 返回依角色收納（${esc(getCard(state.expandedGroupId).name)}）</button></div>`
      : '';
    mainGridHtml = `${backBanner}${
      visibleCopies.length
        ? `<div class="bag-grid">${visibleCopies.map(renderCopyCard).join('')}</div>`
        : '<div class="empty-state">目前篩選下沒有相符的卡牌副本。</div>'
    }`;
  }

  return `
    <div class="bag-toolbar">
      <div class="pill-group" role="group" aria-label="行囊顯示方式">
        <button type="button" class="pill-btn ${state.bagLayout === 'groups' ? 'active' : ''}" data-action="bag-layout" data-layout="groups">依角色收納</button>
        <button type="button" class="pill-btn ${state.bagLayout === 'copies' ? 'active' : ''}" data-action="bag-layout" data-layout="copies">逐張查看（${activeBinder.length}）</button>
      </div>
      <div class="pill-group" role="group" aria-label="保管狀態篩選">
        <button type="button" class="pill-btn ${state.bagFilter === 'all' ? 'active' : ''}" data-action="bag-filter" data-filter="all">全部</button>
        <button type="button" class="pill-btn ${state.bagFilter === 'tradable' ? 'active' : ''}" data-action="bag-filter" data-filter="tradable">可交易</button>
        <button type="button" class="pill-btn ${state.bagFilter === 'for-trade' ? 'active' : ''}" data-action="bag-filter" data-filter="for-trade">待交換架 ${forTradeCount}</button>
        <button type="button" class="pill-btn ${state.bagFilter === 'locked' ? 'active' : ''}" data-action="bag-filter" data-filter="locked">已鎖定 ${lockedCount}</button>
        <button type="button" class="pill-btn ${state.bagFilter === 'active-market' ? 'active' : ''}" data-action="bag-filter" data-filter="active-market">寄售／託管</button>
      </div>
    </div>

    ${mainGridHtml}

    <details class="archive-drawer" ${archivedCopies.length ? '' : ''}>
      <summary>靜心藏匣（餘卡收納抽屜 · ${archivedCopies.length} 張）— 折疊 Lv.1 重複餘卡，保持行囊清爽且零容量付費牆</summary>
      <div style="margin-top:12px">
        ${
          archivedCopies.length
            ? `<div class="bag-grid">
                 ${archivedCopies
                   .map(
                     a => `
                     <article class="stall-card">
                       <div class="stall-card-top">
                         ${miniCardMarkup(a)}
                         <div class="stall-meta">
                           <div class="stall-title-row"><h3>${esc(getCard(a.templateId).name)}</h3><span class="status-chip archived">靜心藏匣</span></div>
                           <div class="stat-line">${a.xp} XP · 來源：${esc(a.origin)}</div>
                           <div class="stat-line">編號：${esc(a.assetId)}</div>
                         </div>
                       </div>
                       <div class="stall-actions">
                         <button type="button" class="btn-sm gold" data-action="toggle-archive" data-asset-id="${esc(a.assetId)}">移回行囊</button>
                         <button type="button" class="btn-sm" data-action="inspect-provenance" data-asset-id="${esc(a.assetId)}">同行記</button>
                       </div>
                     </article>`,
                   )
                   .join('')}
               </div>`
            : '<div class="empty-state">靜心藏匣目前為空；可將多餘未培養的重複卡點「收入藏匣」收納。</div>'
        }
      </div>
    </details>

    ${
      policy.canSealOnChain
        ? `<section class="seal-card-box" aria-label="網頁端限定鏈上封印控制">
             <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px">
               <div>
                 <strong>網頁端限定 · Base Sepolia (84532) 單向封印預覽（MythsealCardsV1）：</strong>
                 <div class="stat-line">僅在 mythseal.com 網頁版開放；單向封印後原卡永久退出 iOS / Android / Steam 牌組與 T0 市集，確保商店版零區塊鏈風險。</div>
               </div>
               <span class="policy-pill">Web Only · Base Sepolia 84532</span>
             </div>
             ${
               acct.linkedWallet
                 ? `<div class="stat-line">已綁定 SIWE 錢包：<span class="wallet-mono">${esc(acct.linkedWallet)}</span>（點擊上方任一可交易卡牌的「封印上鏈預覽」即可實測單向隔離）</div>`
                 : `<form id="web-wallet-link-form" class="form-row">
                      <input class="market-input" name="address" value="0x70997970C51812dc3A010C7d01b50e0d17dc79C8" style="flex:1;min-width:240px" aria-label="Base Sepolia 錢包位址">
                      <button type="submit" class="btn-sm gold">模擬 SIWE 綁定網頁錢包</button>
                    </form>`
             }
           </section>`
        : ''
    }
  `;
}

function renderProfileTab() {
  const viewerId = state.activeActor;
  const targetId = ctx.market.accounts.has(state.viewedProfileId) ? state.viewedProfileId : viewerId;
  const prof = ctx.market.getPublicProfile(targetId, { viewerId });
  const isSelf = targetId === viewerId;
  const allPersonas = [...ctx.market.accounts.values()].filter(a => !a.accountId.startsWith('wash-ring-'));
  const myOwnedTemplates = new Set(
    [...ctx.market.assets.values()].filter(a => a.ownerId === viewerId).map(a => a.templateId),
  );
  const missingCodex = CARDS.filter(c => !myOwnedTemplates.has(c.id)).slice(0, 8);

  return `
    <div class="profile-switcher">
      <div class="pill-group" role="group" aria-label="造訪執令者名帖">
        ${allPersonas
          .map(
            p => `
            <button type="button" class="pill-btn ${p.accountId === targetId ? 'active' : ''}" data-action="view-profile" data-profile-id="${esc(p.accountId)}">
              ${p.accountId === viewerId ? '我的名帖 · ' : '造訪 '}${esc(p.handle)} (${esc(PLATFORM_LABELS[p.platform].short)})
            </button>`,
          )
          .join('')}
      </div>
      <span class="stat-line">參考 Pokémon TCG Pocket 展架心願單 × Urban Rivals 實戰估值</span>
    </div>

    ${
      prof.mutualMatch?.isMutual
        ? `<section class="mutual-match-banner" aria-label="雙向心願配對通知">
             <div>
               <strong>✨ 雙向心願配對！你與 ${esc(prof.handle)} 可 0% 契稅直接互換</strong>
               <div class="stat-line">
                 你持有對方心願：<strong>${esc(getCard(prof.mutualMatch.youCanOffer[0].asset.templateId).name)} Lv.${prof.mutualMatch.youCanOffer[0].asset.level}</strong>
                 ⇄ 對方持有你的心願：<strong>${esc(getCard(prof.mutualMatch.theyCanOffer[0].asset.templateId).name)} Lv.${prof.mutualMatch.theyCanOffer[0].asset.level}</strong>
               </div>
             </div>
             <button
               type="button"
               class="btn-sm gold"
               data-action="quick-mutual-code"
               data-offer-asset="${esc(prof.mutualMatch.youCanOffer[0].asset.assetId)}"
               data-want-template="${esc(prof.mutualMatch.theyCanOffer[0].asset.templateId)}"
             >一鍵建立 0% 契稅暗號互換 ↗</button>
           </section>`
        : ''
    }

    <section class="profile-hero-card">
      <div>${prof.leaderCard ? miniCardMarkup(prof.leaderCard) : '<div class="empty-state">尚未設領契</div>'}</div>
      <div>
        <div class="eyebrow">COLLECTOR & TRADER PROFILE · 執令者名帖</div>
        <h2 style="margin:4px 0 6px;font-family:var(--serif);letter-spacing:2px">
          ${esc(prof.handle)} ${platformBadge(prof.platform)}
        </h2>
        <p class="stat-line" style="margin:0">${esc(prof.bio || '山海同行，以契會友。')}</p>
        <div class="profile-stats-row">
          <span>圖鑑入藏<strong>${prof.codexCollected} / ${prof.codexTotal}</strong></span>
          <span>持有總卡<strong>${prof.totalCards}</strong></span>
          <span>擂台積分<strong>${prof.arenaPoints}</strong></span>
          <span>跨平台實證成交<strong>${prof.verifiedTrades} 筆</strong></span>
        </div>
      </div>
    </section>

    <div class="two-col">
      <section class="panel">
        <h2>珍藏展架（${prof.showcaseCards.length} / 3）</h2>
        <p class="stat-line" style="margin-top:0">點擊任意展架卡牌，直接查閱該卡的歷戰履歷與行情估值。</p>
        ${
          prof.showcaseCards.length
            ? `<div class="showcase-grid">
                 ${prof.showcaseCards
                   .map(
                     a => `
                     <article class="offer-row" style="margin:0">
                       <div class="stall-card-top">
                         ${miniCardMarkup(a)}
                         <div class="stall-meta">
                           <strong>${esc(getCard(a.templateId).name)}</strong>
                           <span class="stat-line">${esc(PRINT_TREATMENTS[a.treatment]?.name ?? a.treatment)}</span>
                           <span class="stat-line">勝 ${a.wins} / 戰 ${a.appearances}</span>
                           <button type="button" class="btn-sm" data-action="inspect-provenance" data-asset-id="${esc(a.assetId)}">同行記</button>
                         </div>
                       </div>
                     </article>`,
                   )
                   .join('')}
               </div>`
            : '<div class="empty-state">尚未設定珍藏展架（可於行囊卡片「同行記」內一鍵置入展架）。</div>'
        }

        <h2 style="margin-top:20px">${isSelf ? '我的' : `${esc(prof.handle)} 的`}待交換架（${prof.tradeBinder.length}）</h2>
        ${
          prof.tradeBinder.length
            ? `<div class="showcase-grid">
                 ${prof.tradeBinder
                   .map(
                     a => `
                     <article class="offer-row" style="margin:0">
                       <div class="stall-card-top">
                         ${miniCardMarkup(a)}
                         <div class="stall-meta">
                           <strong>${esc(getCard(a.templateId).name)}</strong>
                           <span class="status-chip for-trade">🏷️ 待交換架</span>
                           <span class="stat-line">${a.xp} XP · ${esc(PRINT_TREATMENTS[a.treatment]?.name ?? a.treatment)}</span>
                           <button type="button" class="btn-sm" data-action="inspect-provenance" data-asset-id="${esc(a.assetId)}">同行記</button>
                         </div>
                       </div>
                     </article>`,
                   )
                   .join('')}
               </div>`
            : '<div class="empty-state">目前待交換架為空；在「我的行囊」點「🏷️ 待交換」即可標記願交換的餘卡。</div>'
        }
      </section>

      <section class="panel">
        <h2>${isSelf ? '我的' : `${esc(prof.handle)} 的`}求緣心願單（${prof.wishlist.length} / 20）</h2>
        <p class="stat-line" style="margin-top:0">最多置頂 3 張於名帖；獲得該卡時自動完成移出，並可一鍵同步「到價提醒」。</p>
        ${
          prof.wishlist.length
            ? prof.wishlist
                .map(w => {
                  const card = getCard(w.templateId);
                  const tr = w.treatment ? PRINT_TREATMENTS[w.treatment]?.name : '不限版別';
                  return `
                    <div class="offer-row">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                        <strong>${w.featured ? '★ ' : ''}${esc(card.name)} · ${esc(tr)} · Lv.${w.minLevel}+</strong>
                        <span class="status-chip ${w.featured ? 'triggered' : 'owned'}">${w.featured ? '名帖置頂' : '心願清單'}</span>
                      </div>
                      <div class="stat-line">
                        ${w.maxAlertPrice ? `已連動到價提醒 ≤ ${w.maxAlertPrice} 靈幣 · ` : ''}入手後自動完成：${w.autoRemove ? '開' : '關'}
                      </div>
                      <div class="stall-actions">
                        <button type="button" class="btn-sm" data-action="codex-find-stalls" data-query="${esc(card.name)}">搜集市攤位 ↗</button>
                        ${isSelf ? `<button type="button" class="btn-sm danger" data-action="remove-wishlist" data-wishlist-id="${esc(w.wishlistId)}">移出心願</button>` : ''}
                      </div>
                    </div>`;
                })
                .join('')
            : '<div class="empty-state">尚未加入任何心願卡牌。</div>'
        }

        ${
          isSelf
            ? `<form id="wishlist-add-form" class="form-grid" style="margin-top:14px;border-top:1px solid var(--line);padding-top:14px">
                 <div class="form-row">
                   <label class="form-label">加入心願角色
                     <select class="market-select" name="templateId">
                       ${CARDS.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
                     </select>
                   </label>
                   <label class="form-label">版別
                     <select class="market-select" name="treatment">
                       <option value="">不限版別</option>
                       ${Object.entries(PRINT_TREATMENTS)
                         .map(([k, t]) => `<option value="${k}">${esc(t.name)} ${t.code}</option>`)
                         .join('')}
                     </select>
                   </label>
                 </div>
                 <div class="form-row">
                   <label class="form-label">最低等級
                     <select class="market-select" name="minLevel">
                       ${[1, 2, 3, 4, 5].map(lv => `<option value="${lv}">Lv.${lv}+</option>`).join('')}
                     </select>
                   </label>
                   <label class="form-label">連動到價提醒（選填靈幣）
                     <input class="market-input" type="number" name="maxAlertPrice" min="20" max="100000" placeholder="例如 300">
                   </label>
                 </div>
                 <button type="submit" class="btn-sm gold">加入心願單（自動置頂名帖）</button>
               </form>`
            : ''
        }
      </section>
    </div>

    <section class="panel" style="margin-top:16px">
      <h2>圖鑑尋緣快選（Codex → Market 閉環）</h2>
      <p class="stat-line" style="margin-top:0">以下為你目前尚未入藏的山海角色：點選即可帶著條件直達「集市攤位」，或一鍵加入心願單並建立到價提醒。</p>
      <div class="codex-quick-grid">
        ${missingCodex
          .map(
            c => `
            <article class="codex-missing-card">
              <div style="display:flex;justify-content:space-between;gap:6px;align-items:baseline">
                <strong>${esc(c.name)}</strong>
                <span class="stat-line">${FACTIONS[c.faction].icon} ${esc(FACTIONS[c.faction].name)} · ${c.stars}★</span>
              </div>
              <div class="stat-line">${esc(c.title)}</div>
              <div class="stall-actions">
                <button type="button" class="btn-sm" data-action="codex-find-stalls" data-query="${esc(c.name)}">搜攤位 ↗</button>
                <button type="button" class="btn-sm gold" data-action="codex-quick-wish" data-template-id="${esc(c.id)}">＋ 心願＆提醒</button>
              </div>
            </article>`,
          )
          .join('')}
      </div>
    </section>
  `;
}

const EVENT_TYPE_LABEL = {
  price_alert_triggered: '到價提醒',
  stall_sold: '攤位售出',
  barter_received: '收到易契提案',
  barter_accepted: '易契成交',
  barter_declined: '易契婉拒退款',
  friend_code_redeemed: '暗號互換完成',
  want_fulfilled: '求購交付完成',
  asset_sealed: '網頁單向封印',
};

function renderAlertsTab() {
  const actor = state.activeActor;
  const inbox = ctx.market.getNotifications(actor, { limit: 40 });
  const alerts = ctx.market.getPriceAlerts(actor);

  return `
    <div class="two-col">
      <section class="panel">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px">
          <h2 style="margin:0">跨平台即時消息匣（未讀 ${inbox.unreadCount}）</h2>
          <div class="banner-actions">
            ${state.sseConnected ? '<span class="status-chip owned">SSE 即時推送連線中</span>' : ''}
            <button type="button" class="btn-sm" data-action="mark-all-read" ${inbox.unreadCount ? '' : 'disabled'}>全部標記已讀</button>
          </div>
        </div>
        ${
          inbox.items.length
            ? `<div class="inbox-list">
                 ${inbox.items
                   .map(
                     ev => `
                     <article class="inbox-item ${ev.readAt ? '' : 'unread'}">
                       <div class="inbox-item-head">
                         <span class="status-chip ${ev.eventType === 'price_alert_triggered' ? 'triggered' : ev.readAt ? '' : 'owned'}">${esc(EVENT_TYPE_LABEL[ev.eventType] || ev.eventType)}</span>
                         <span>#${ev.eventId} · ${ev.readAt ? '已讀' : '未讀'}</span>
                       </div>
                       <div class="inbox-item-title">${esc(ev.title)}</div>
                       ${
                         ev.listingId
                           ? `<div><button type="button" class="btn-sm" data-action="jump-stalls">前往集市攤位查看 →</button></div>`
                           : ''
                       }
                     </article>`,
                   )
                   .join('')}
               </div>`
            : '<div class="empty-state">尚無新動態。當有其他平台玩家上架符合你「到價提醒」的卡牌、提出以契易契或成交時，會即時推播到此處並點亮下方五欄「市集」徽章！</div>'
        }
      </section>

      <section class="panel">
        <h2>到價提醒監控（Price-Watch Alerts）</h2>
        <p class="stat-line" style="margin-top:0">設定目標角色、版別與最高靈幣預算；任何平台一有符合條件的新攤位上架，系統即在同一個資料庫交易內觸發提醒並推播。</p>
        <form id="price-alert-form" class="form-grid" style="margin-bottom:16px">
          <div class="form-row">
            <label class="form-label">關注角色
              <select class="market-select" name="templateId">
                ${CARDS.map(c => `<option value="${esc(c.id)}" ${c.id === 'wukong' ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
              </select>
            </label>
            <label class="form-label">版別篩選
              <select class="market-select" name="treatment">
                <option value="">不限版別</option>
                ${Object.entries(PRINT_TREATMENTS)
                  .map(([k, t]) => `<option value="${k}">${esc(t.name)} ${t.code}</option>`)
                  .join('')}
              </select>
            </label>
          </div>
          <div class="form-row">
            <label class="form-label">最低等級
              <select class="market-select" name="minLevel">
                ${[1, 2, 3, 4, 5].map(lv => `<option value="${lv}">Lv.${lv}+</option>`).join('')}
              </select>
            </label>
            <label class="form-label">最高提醒價格（靈幣）
              <input class="market-input" type="number" name="maxPriceCoins" min="20" max="100000" value="300">
            </label>
          </div>
          <button type="submit" class="btn-sm gold">建立即時到價提醒</button>
        </form>

        <div style="border-top:1px solid var(--line);padding-top:12px">
          <div class="stat-line" style="margin-bottom:8px">我的提醒清單（${alerts.length}）：</div>
          ${
            alerts.length
              ? alerts
                  .map(a => {
                    const card = getCard(a.templateId);
                    const tr = a.treatment ? PRINT_TREATMENTS[a.treatment]?.name : '不限版別';
                    const chipCls = a.status === 'triggered' ? 'triggered' : a.status === 'active' ? 'owned' : '';
                    const chipLabel = a.status === 'triggered' ? '已觸發！' : a.status === 'active' ? '監控中' : '已取消';
                    return `
                      <div class="offer-row">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                          <strong>${esc(card.name)} · ${esc(tr)} · Lv.${a.minLevel}+</strong>
                          <span class="status-chip ${chipCls}">${chipLabel}</span>
                        </div>
                        <div class="stat-line">目標價格：≤ <strong>${a.maxPriceCoins}</strong> 靈幣${a.triggeredListingId ? ` · 觸發攤位 ${esc(a.triggeredListingId)}` : ''}</div>
                        ${
                          a.status === 'active'
                            ? `<div class="stall-actions"><button type="button" class="btn-sm danger" data-action="cancel-alert" data-alert-id="${esc(a.alertId)}">取消監控</button></div>`
                            : ''
                        }
                      </div>`;
                  })
                  .join('')
              : '<div class="empty-state">目前沒有建立任何到價提醒。</div>'
          }
        </div>
      </section>
    </div>
  `;
}

function renderPulseTab() {
  const pulse = ctx.market.getMarketPulse();
  const maxFlow = Math.max(1, ...pulse.platformFlows.map(f => f.count));

  return `
    <div class="pulse-toolbar">
      <div>
        <strong>跨平台行情脈動 · 反洗售中位價指南</strong>
        <div class="stat-line">對稱 72h 往返洗售隔離（首筆與回筆同步排除，不污染誠實行情）；純以卡易卡與好友暗號永遠 0% 契稅。</div>
      </div>
      <button type="button" class="btn-sm gold" data-action="simulate-wave">模擬一輪跨平台行情（含洗售攻防）</button>
    </div>

    <div class="pulse-kpi-grid">
      <div class="pulse-kpi">
        <span>總成交筆數</span>
        <strong>${pulse.totalTrades}</strong>
        <small>攤位 ${pulse.kinds.stall} · 易契 ${pulse.kinds.barter} · 暗號 ${pulse.kinds.friendCode} · 求購 ${pulse.kinds.want}</small>
      </div>
      <div class="pulse-kpi">
        <span>跨平台流通比例</span>
        <strong>${pulse.crossPlatformSharePct}%</strong>
        <small>${pulse.crossPlatformTrades} / ${pulse.totalTrades} 筆跨越不同裝置</small>
      </div>
      <div class="pulse-kpi">
        <span>0% 契稅互換比例</span>
        <strong>${pulse.pureBarterSharePct}%</strong>
        <small>${pulse.pureZeroFeeSwaps} 筆純以卡易卡零手續費</small>
      </div>
      <div class="pulse-kpi">
        <span>5% 契稅燒毀回收</span>
        <strong>${pulse.audit.burnedCoinsTotal}</strong>
        <small>靈幣成交總量 ${pulse.totalCoinVolume}</small>
      </div>
      <div class="pulse-kpi">
        <span>洗售往返已隔離</span>
        <strong>${pulse.audit.washExcludedTrades}</strong>
        <small>${pulse.washDefense.flaggedWashTrades > 0 ? `阻擋均價虛抬 +${pulse.washDefense.washOverstatementPct}%` : '目前尚無異常洗售紀錄'}</small>
      </div>
    </div>

    <div class="two-col">
      <section class="panel">
        <h2>誠實行情參考表（排除洗售）</h2>
        ${
          pulse.referenceBands.length
            ? `<div class="ref-table-wrap">
                 <table class="ref-table">
                   <thead>
                     <tr>
                       <th>角色與版別</th>
                       <th>誠實成交</th>
                       <th>中位靈幣</th>
                       <th>區間</th>
                       <th>隔離洗售</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${pulse.referenceBands
                       .map(
                         b => `
                         <tr>
                           <td>${esc(b.name)} · ${esc(PRINT_TREATMENTS[b.treatment]?.name ?? b.treatment)}</td>
                           <td>${b.count} 筆</td>
                           <td><strong>${b.median}</strong></td>
                           <td>${b.min} – ${b.max}</td>
                           <td>${b.washFilteredCount > 0 ? `<span class="wash-pill">已隔離 ${b.washFilteredCount} 筆</span>` : '<span class="stat-line">0</span>'}</td>
                         </tr>`,
                       )
                       .join('')}
                   </tbody>
                 </table>
               </div>`
            : '<div class="empty-state">尚無靈幣成交紀錄：點上方「模擬一輪跨平台行情」或在攤位成交後，即時顯示誠實中位價與洗售攻防結果。</div>'
        }
      </section>

      <section class="panel">
        <h2>跨平台流通矩陣</h2>
        ${
          pulse.platformFlows.length
            ? `<div class="flow-list">
                 ${pulse.platformFlows
                   .slice(0, 8)
                   .map(
                     f => `
                     <div class="flow-row">
                       <div class="flow-head">
                         <span><strong>${esc(f.pair)}</strong> ${f.crossPlatform ? '<span class="status-chip owned">跨平台</span>' : '<span class="status-chip">同平台</span>'}</span>
                         <span class="stat-line">${f.count} 筆 · ${f.coinVolume > 0 ? `${f.coinVolume} 靈幣` : '純換卡'}</span>
                       </div>
                       <div class="flow-track"><div class="flow-fill" style="width:${Math.max(8, Math.round((f.count / maxFlow) * 100))}%"></div></div>
                     </div>`,
                   )
                   .join('')}
               </div>`
            : '<div class="empty-state">尚無跨平台流通紀錄：點上方「模擬一輪跨平台行情」即可實測 Web / iOS / Android / Steam 四端流通。</div>'
        }
      </section>
    </div>
  `;
}

function renderModal() {
  if (!state.modal) {
    modalRoot.innerHTML = '';
    return;
  }
  if (state.modal.type === 'provenance') {
    const asset = ctx.market.assets.get(state.modal.assetId);
    if (!asset) {
      modalRoot.innerHTML = '';
      return;
    }
    const card = getCard(asset.templateId);
    const treat = PRINT_TREATMENTS[asset.treatment];
    const xpInfo = getXPProgress(asset.xp);
    const passport = ctx.market.getCardPassport(asset.assetId);
    const refBand = ctx.market.getReferenceBand(asset.templateId, asset.treatment);
    const isOwner = asset.ownerId === state.activeActor;
    const ownerAcct = ctx.market.accounts.get(state.activeActor);
    const inShowcase = ownerAcct?.showcaseAssetIds?.includes(asset.assetId);
    const isLeader = ownerAcct?.leaderAssetId === asset.assetId;
    const inDeck = ownerAcct?.activeDeckAssetIds?.includes(asset.assetId);
    const onCooldown = asset.tradeLockUntil && Date.parse(asset.tradeLockUntil) > ctx.market._nowMs();
    const canList = isOwner && asset.custody === 'owned' && !asset.locked && !inDeck && !onCooldown;
    const suggested = refBand ? refBand.median : 240;

    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-label="卡牌同行記與行情估值">
          <button type="button" class="modal-close" data-action="close-modal" aria-label="關閉">×</button>
          <div class="eyebrow">CARD PASSPORT & VALUATION · 同行記與歷戰履歷</div>
          <h2>${esc(card.name)} · ${esc(treat.name)} (${treat.code})</h2>
          <p class="stat-line">伺服器編號：${esc(asset.assetId)} · ${xpInfo.maxed ? `Lv.5 歷練圓滿${passport.livingHistory.masteryRank > 1 ? `（第 ${passport.livingHistory.masteryRank} 重）` : ''}` : `Lv.${asset.level}`}（${asset.xp} / 700 XP · 生涯總歷練 ${passport.livingHistory.lifetimeXp}）· 勝 ${asset.wins} / 戰 ${asset.appearances} ${passport.holderState.isTradedCard ? '· ✨ 異主同行 1.5× XP' : ''}</p>
          <div class="passport-xp-bar" aria-hidden="true"><span style="width:${Math.round(xpInfo.progress * 100)}%"></span></div>

          <div class="passport-dna-grid">
            <div class="passport-dna-cell">
              <span class="dna-label">原主印 (OT · 不可變)</span>
              <strong>${esc(passport.birthDna.originalOwnerHandle)} · ${esc(passport.birthDna.birthPlatform.toUpperCase())}</strong>
            </div>
            <div class="passport-dna-cell">
              <span class="dna-label">靈韻氣質 · 來源</span>
              <strong>${esc(passport.birthDna.temperament)} · ${esc(passport.birthDna.origin)}</strong>
            </div>
            <div class="passport-dna-cell">
              <span class="dna-label">現主默契 (${passport.holderState.bond}/100)</span>
              <div class="passport-bond-track" aria-hidden="true"><span style="width:${passport.holderState.bond}%"></span></div>
            </div>
            <div class="passport-dna-cell">
              <span class="dna-label">歷練倍數 · 流轉次數</span>
              <strong>${passport.holderState.isTradedCard ? '1.5× 異主同行' : '1.0× 原主親育'} · 流轉 ${passport.livingHistory.tradeCount} 次</strong>
            </div>
          </div>

          <div class="passport-ribbon-list" aria-label="戰印勳章">
            ${
              passport.livingHistory.ribbons.length
                ? passport.livingHistory.ribbons
                    .map(r => `<span class="ribbon-pill" title="${esc(r.desc)}">${esc(r.icon)} ${esc(r.name)}</span>`)
                    .join('')
                : '<span class="stat-line">尚無戰印勳章（累積 10 勝、Lv.5 圓滿、好友暗號結契或跨平台流轉即可銘刻永久戰印）</span>'
            }
          </div>

          <div class="passport-val-box">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center">
              <strong>近期誠實行情參考（排除洗售）</strong>
              <span style="color:var(--gold);font-family:Georgia,serif;font-size:15px">${refBand ? `中位 ${refBand.median} 靈幣（${refBand.min}–${refBand.max} · ${refBand.count} 筆）` : '尚無近期成交 · 建議起標 240 靈幣'}</span>
            </div>
            ${
              isOwner && asset.custody === 'owned'
                ? `<div class="stall-actions">
                     <button type="button" class="btn-sm gold" data-action="sim-card-battle" data-asset-id="${esc(asset.assetId)}">⚔️ 模擬出戰 (${passport.holderState.isTradedCard ? '1.5× XP' : '1.0× XP'})</button>
                     <button type="button" class="btn-sm" data-action="toggle-lock" data-asset-id="${esc(asset.assetId)}">${asset.locked ? '解鎖此卡' : '🔒 鎖定珍藏'}</button>
                     <button type="button" class="btn-sm" data-action="toggle-for-trade" data-asset-id="${esc(asset.assetId)}" ${inDeck || asset.locked ? 'disabled' : ''}>${asset.forTrade ? '移出待交換架' : '🏷️ 放入待交換架'}</button>
                     <button type="button" class="btn-sm" data-action="toggle-showcase" data-asset-id="${esc(asset.assetId)}">${inShowcase ? '移出珍藏展架' : '★ 置入珍藏展架'}</button>
                     <button type="button" class="btn-sm" data-action="set-leader-card" data-asset-id="${esc(asset.assetId)}" ${isLeader ? 'disabled' : ''}>${isLeader ? '✓ 目前領契肖像' : '設為領契肖像'}</button>
                   </div>`
                : ''
            }
            ${
              canList
                ? `<form class="form-row list-card-form" data-asset-id="${esc(asset.assetId)}" style="border-top:1px solid var(--line);padding-top:8px">
                     <input class="market-input" type="number" name="price" min="20" max="100000" value="${suggested}" style="width:104px" aria-label="快捷上架靈幣">
                     <button type="submit" class="btn-sm gold" style="flex:1">一鍵上架集市（實得 ${calculateMarketFee(suggested).netCoins} 靈幣）</button>
                   </form>`
                : ''
            }
          </div>

          <ul class="provenance-list">
            ${asset.provenance
              .map(
                p => `
                <li>
                  <strong>${esc(p.type)}</strong>
                  ${p.fromHandle ? ` · ${esc(p.fromHandle)} → ${esc(p.toHandle)}` : ` · 初獲者 ${esc(p.toHandle)}`}
                  ${p.platformPair ? `（${esc(p.platformPair)}）` : p.platform ? `（${esc(p.platform)}）` : ''}
                  ${p.priceCoins ? ` · ${p.priceCoins} 靈幣` : ''}
                  ${p.origin ? ` · 來源：${esc(p.origin)}` : ''}
                  · 當時 Lv.${p.level} (${p.xp} XP)
                </li>`,
              )
              .join('')}
          </ul>
          <div class="passport-digest">狀態防偽指紋 SHA-256：<code>${esc(passport.stateDigest.slice(0, 20))}…</code>（${passport.digestValid ? '✓ 完整無竄改' : '異常'}）</div>
          <div class="modal-actions">
            <button type="button" class="btn-sm gold" data-action="close-modal">關閉</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (state.modal.type === 'propose-barter') {
    const listing = ctx.market.listings.get(state.modal.listingId);
    const target = listing && ctx.market.assets.get(listing.assetId);
    const tradable = eligibleBagAssets(state.activeActor);
    if (!listing || !target) {
      modalRoot.innerHTML = '';
      return;
    }
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-label="提出以契易契">
          <button type="button" class="modal-close" data-action="close-modal" aria-label="關閉">×</button>
          <div class="eyebrow">DIRECT BARTER · 以契易契</div>
          <h2>交換 ${esc(getCard(target.templateId).name)} Lv.${target.level}</h2>
          <p class="stat-line">選擇 1–3 張可交易卡牌（純以卡易卡 <strong>0% 契稅</strong>；可選加附賺取靈幣，僅靈幣部分收 5% 契稅）。提案期間卡牌與靈幣由系統託管，婉拒或撤回即時退還。</p>
          <form id="barter-submit-form" data-listing-id="${esc(listing.listingId)}">
            <div class="pick-list">
              ${
                tradable.length
                  ? tradable
                      .map(
                        a => `
                        <label class="pick-option">
                          <input type="checkbox" name="offered" value="${esc(a.assetId)}">
                          <span>${a.forTrade ? '<span class="status-chip for-trade">待交換架</span> ' : ''}<strong>${esc(getCard(a.templateId).name)}</strong> Lv.${a.level} (${a.xp} XP · ${esc(PRINT_TREATMENTS[a.treatment].name)})</span>
                        </label>`,
                      )
                      .join('')
                  : '<div class="empty-state">你的行囊目前沒有可交易（未在牌組且非冷卻中）的卡牌。</div>'
              }
            </div>
            <div class="form-row">
              <label class="form-label">選填加附賺取靈幣
                <input class="market-input" type="number" name="offeredCoins" min="0" max="100000" value="0">
              </label>
              <label class="form-label">給對方的留言
                <input class="market-input" name="note" placeholder="誠意互換！" maxlength="80">
              </label>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-sm" data-action="close-modal">取消</button>
              <button type="submit" class="btn-sm gold" ${tradable.length ? '' : 'disabled'}>送出託管提案</button>
            </div>
          </form>
        </div>
      </div>
    `;
    return;
  }

  if (state.modal.type === 'seal-confirm') {
    const policy = shellAdapter.getPolicy();
    const acct = ctx.market.accounts.get(state.activeActor);
    const asset = ctx.market.assets.get(state.modal.assetId);
    if (!policy.canSealOnChain || !asset) {
      modalRoot.innerHTML = '';
      return;
    }
    const card = getCard(asset.templateId);
    const editionId = asset.templateId === 'guanyu' ? 'pilot-sepolia-guanyu-v1' : 'pilot-sepolia-wukong-v1';
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-label="網頁端單向封印確認">
          <button type="button" class="modal-close" data-action="close-modal" aria-label="關閉">×</button>
          <div class="eyebrow">WEB-ONLY ONE-WAY SEAL · BASE SEPOLIA (84532)</div>
          <h2>單向封印 ${esc(card.name)} Lv.${asset.level}（${asset.xp} XP）</h2>
          <p class="stat-line">合約：<strong>MythsealCardsV1</strong> · 批次：<strong>${esc(editionId)}</strong>（終身硬上限 100 張，不可增發）</p>
          <ul class="seal-warning-list">
            <li>此操作為<strong>單向不可逆</strong>：封印後原卡狀態轉為 <code>sealed</code>，永久退出 iOS / Android / Steam 牌組與 T0 市集。</li>
            <li>完整保留本卡目前 <strong>Lv.${asset.level}（${asset.xp} XP）</strong> 與全部歷戰履歷，經 EIP-712 簽署上鏈並支援 ERC-4906 成長存證。</li>
            <li>接收錢包：${acct.linkedWallet ? `<span class="wallet-mono">${esc(acct.linkedWallet)}</span>` : '<strong style="color:#f0b5a5">請先在行囊下方完成模擬 SIWE 錢包綁定</strong>'}</li>
          </ul>
          <div class="modal-actions">
            <button type="button" class="btn-sm" data-action="close-modal">取消返回</button>
            <button type="button" class="btn-sm gold" data-action="confirm-seal" data-asset-id="${esc(asset.assetId)}" data-edition-id="${esc(editionId)}" ${acct.linkedWallet ? '' : 'disabled'}>確認單向封印（Base Sepolia 預覽）</button>
          </div>
        </div>
      </div>
    `;
  }
}

function render() {
  const actor = ctx.market.accounts.get(state.activeActor);
  const policy = shellAdapter.getPolicy();
  const audit = ctx.market.getEconomyAudit();
  const openStalls = [...ctx.market.listings.values()].filter(l => l.status === 'open').length;
  const incomingBarters = [...ctx.market.barters.values()].filter(
    b => b.sellerId === state.activeActor && b.status === 'open',
  ).length;
  const openWants = [...ctx.market.wants.values()].filter(w => w.status === 'open').length;
  const myCardsCount = [...ctx.market.assets.values()].filter(a => a.ownerId === state.activeActor).length;
  const unreadCount = ctx.market.getUnreadCount(state.activeActor);

  let bodyHtml = '';
  if (state.activeTab === 'stalls') bodyHtml = renderStallsTab();
  else if (state.activeTab === 'barter') bodyHtml = renderBarterTab();
  else if (state.activeTab === 'wants') bodyHtml = renderWantsTab();
  else if (state.activeTab === 'pulse') bodyHtml = renderPulseTab();
  else if (state.activeTab === 'alerts') bodyHtml = renderAlertsTab();
  else if (state.activeTab === 'profile') bodyHtml = renderProfileTab();
  else bodyHtml = renderBagTab();

  appEl.innerHTML = `
    <header class="market-header">
      <div class="market-brand">
        <div class="eyebrow">MYTHSEAL T0 CROSS-PLATFORM TRADING POST${state.liveApiBackend ? ` · LIVE API (${esc(state.liveApiBackend.toUpperCase())})` : ''}</div>
        <h1>萬象集市 · 跨平台交易原型</h1>
        <span class="market-sub">切換不同平台帳號，即時實測 iOS ↔ Steam ↔ Web ↔ Android 原子卡牌交易與靈幣守恆</span>
      </div>
      <div class="persona-bar" role="group" aria-label="切換模擬平台帳號">
        ${[...ctx.market.accounts.values()]
          .filter(acct => !acct.accountId.startsWith('wash-ring-'))
          .map(
            acct => {
              const pUnread = ctx.market.getUnreadCount(acct.accountId);
              return `
            <button type="button" class="persona-btn ${acct.accountId === state.activeActor ? 'active' : ''}" data-action="switch-actor" data-actor="${esc(acct.accountId)}">
              <strong>${esc(acct.handle)}${pUnread > 0 ? ` (${pUnread})` : ''}</strong>
              <small>${esc(PLATFORM_LABELS[acct.platform].short)} · ${acct.coins} 靈幣</small>
            </button>`;
            },
          )
          .join('')}
      </div>
    </header>

    <section class="policy-banner ${policy.canSealOnChain ? 'web-mode' : ''}">
      <div class="account-wallet-strip">
        <span class="policy-pill">${esc(policy.label)}</span>
        <span>可用賺取靈幣<strong>${actor.coins}</strong></span>
        <span>持有卡牌<strong>${myCardsCount}</strong></span>
        <span>${esc(policy.storeComplianceTag)}</span>
      </div>
      <div class="banner-actions">
        <button type="button" class="btn-sm" data-action="toggle-audio" aria-pressed="${!state.audioMuted}">${state.audioMuted ? '靜音中' : '印記音效開'}</button>
        <button type="button" class="btn-sm" data-action="advance-clock">+24h 測試冷卻到期</button>
      </div>
    </section>

    <nav class="market-tabs" role="tablist" aria-label="集市分頁">
      <button type="button" role="tab" aria-selected="${state.activeTab === 'stalls'}" class="market-tab ${state.activeTab === 'stalls' ? 'active' : ''}" data-action="switch-tab" data-tab="stalls">
        集市攤位 <span class="tab-badge">${openStalls}</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeTab === 'barter'}" class="market-tab ${state.activeTab === 'barter' ? 'active' : ''}" data-action="switch-tab" data-tab="barter">
        以契易契與暗號 <span class="tab-badge">${incomingBarters}</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeTab === 'wants'}" class="market-tab ${state.activeTab === 'wants' ? 'active' : ''}" data-action="switch-tab" data-tab="wants">
        求購懸賞 <span class="tab-badge">${openWants}</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeTab === 'bag'}" class="market-tab ${state.activeTab === 'bag' ? 'active' : ''}" data-action="switch-tab" data-tab="bag">
        我的行囊 <span class="tab-badge">${myCardsCount}</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeTab === 'pulse'}" class="market-tab ${state.activeTab === 'pulse' ? 'active' : ''}" data-action="switch-tab" data-tab="pulse">
        行情脈動 <span class="tab-badge">${audit.completedTrades}</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeTab === 'alerts'}" class="market-tab ${state.activeTab === 'alerts' ? 'active' : ''}" data-action="switch-tab" data-tab="alerts">
        消息與提醒 <span class="tab-badge">${unreadCount}</span>
      </button>
      <button type="button" role="tab" aria-selected="${state.activeTab === 'profile'}" class="market-tab ${state.activeTab === 'profile' ? 'active' : ''}" data-action="switch-tab" data-tab="profile">
        名帖與圖鑑 <span class="tab-badge">${ctx.market.getWishlist(state.activeActor).length}</span>
      </button>
    </nav>

    <main>${bodyHtml}</main>

    <footer class="audit-bar" aria-label="經濟守恆稽核列">
      <div class="audit-metrics">
        <span>總發行靈幣 <strong>${audit.mintedCoinsTotal}</strong></span>
        <span>玩家持有 <strong>${audit.accountCoinsSum}</strong></span>
        <span>系統託管 <strong>${audit.escrowedCoinsTotal}</strong></span>
        <span>契稅燒毀 <strong>${audit.burnedCoinsTotal}</strong></span>
        <span class="audit-ok">${audit.coinsConserved && audit.cardsConserved ? '✓ 靈幣與卡牌唯一持有嚴格守恆' : '⚠ 守恆異常'}</span>
        <span>成交筆數 <strong>${audit.completedTrades}</strong>（排除洗售 ${audit.washExcludedTrades}）</span>
      </div>
      ${
        ctx.market.tradeHistory.length
          ? `<div class="history-strip">
               ${ctx.market.tradeHistory
                 .slice(-4)
                 .reverse()
                 .map(
                   h =>
                     `<div>· [${esc(h.kind)}] ${esc(h.platformPair)} · ${h.priceCoins > 0 ? `${h.priceCoins} 靈幣（燒毀 ${h.feeBurned}）` : '0 契稅純以卡易卡'}${h.washFlag ? ' [標記往返洗售，不計參考價]' : ''}</div>`,
                 )
                 .join('')}
             </div>`
          : '<div class="history-strip">尚無成交紀錄：點選任一攤位「立即承接」或跨平台互換，即可即時驗證帳本守恆。</div>'
      }
    </footer>

    ${shellAdapter.renderDock(state.activeTab === 'bag' ? 'bag' : state.activeTab === 'profile' ? 'home' : 'market')}
  `;

  renderModal();
}

function handleAction(fn) {
  try {
    fn();
    render();
  } catch (err) {
    showToast(err instanceof MarketError ? err.message : String(err));
  }
}

document.addEventListener('click', event => {
  if (event.target.classList?.contains('modal-backdrop')) {
    state.modal = null;
    renderModal();
    return;
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  if (action === 'switch-actor') {
    state.activeActor = target.dataset.actor;
    state.modal = null;
    playStampFoley('tab');
    render();
  } else if (action === 'switch-tab') {
    state.activeTab = target.dataset.tab;
    playStampFoley('tab');
    render();
  } else if (action === 'toggle-audio') {
    state.audioMuted = !state.audioMuted;
    if (!state.audioMuted) playStampFoley('tab');
    render();
  } else if (action === 'simulate-wave') {
    handleAction(() => {
      const res = runInteractiveMarketWave();
      playStampFoley('pulse');
      showToast(
        `波次 #${res.wave} 完成：跨平台誠實成交（${res.honestPriceWk}/${res.honestPriceLiuer} 靈幣）+ 0% 暗號互換，且隔離 ${res.washPrice} 靈幣洗售攻防！`,
      );
    });
  } else if (action === 'advance-clock') {
    ctx.advanceClockHours(24);
    const expired = ctx.market.sweepExpired();
    playStampFoley('tab');
    showToast(`模擬時間推進 24 小時（冷卻解除，過期清理 ${expired} 筆）`);
    render();
  } else if (action === 'inspect-provenance') {
    state.modal = { type: 'provenance', assetId: target.dataset.assetId };
    renderModal();
  } else if (action === 'open-barter') {
    state.modal = { type: 'propose-barter', listingId: target.dataset.listingId };
    renderModal();
  } else if (action === 'close-modal') {
    state.modal = null;
    renderModal();
  } else if (action === 'buy-listing') {
    handleAction(() => {
      const rec = ctx.market.buyListing({ actorId: state.activeActor, listingId: target.dataset.listingId });
      playStampFoley('settle');
      showToast(`成交！跨平台（${rec.platformPair}）承接成功，保留 Lv.${rec.level} (${rec.xp} XP)`);
    });
  } else if (action === 'cancel-listing') {
    handleAction(() => {
      ctx.market.cancelListing({ actorId: state.activeActor, listingId: target.dataset.listingId });
      playStampFoley('cancel');
      showToast('已撤回攤位，卡牌回到行囊。');
    });
  } else if (action === 'accept-barter') {
    handleAction(() => {
      const rec = ctx.market.acceptBarter({ actorId: state.activeActor, barterId: target.dataset.barterId });
      playStampFoley('swap');
      showToast(`以契易契成交（${rec.platformPair}）！雙方卡牌已原子互換。`);
    });
  } else if (action === 'decline-barter') {
    handleAction(() => {
      ctx.market.declineBarter({ actorId: state.activeActor, barterId: target.dataset.barterId });
      playStampFoley('cancel');
      showToast('已婉拒提案，對方託管的卡牌與靈幣全數退還。');
    });
  } else if (action === 'withdraw-barter') {
    handleAction(() => {
      ctx.market.withdrawBarter({ actorId: state.activeActor, barterId: target.dataset.barterId });
      playStampFoley('cancel');
      showToast('已撤回提案，託管資產全數退還。');
    });
  } else if (action === 'fill-code') {
    state.redeemCodeInput = target.dataset.code;
    playStampFoley('tab');
    render();
    showToast(`已帶入契書暗號 ${target.dataset.code}`);
  } else if (action === 'cancel-code') {
    handleAction(() => {
      ctx.market.cancelFriendTradeCode({ actorId: state.activeActor, code: target.dataset.code });
      playStampFoley('cancel');
      showToast(`已撤銷暗號 ${target.dataset.code} 並解鎖卡牌。`);
    });
  } else if (action === 'cancel-want') {
    handleAction(() => {
      const order = ctx.market.cancelWantOrder({ actorId: state.activeActor, wantOrderId: target.dataset.wantId });
      playStampFoley('cancel');
      showToast(`已取消求購，退還託管 ${order.offerCoins} 靈幣。`);
    });
  } else if (action === 'fulfill-want') {
    handleAction(() => {
      const wantId = target.dataset.wantId;
      const sel = document.querySelector(`[data-want-select="${wantId}"]`);
      const rec = ctx.market.fulfillWantOrder({
        actorId: state.activeActor,
        wantOrderId: wantId,
        assetId: sel?.value,
      });
      playStampFoley('settle');
      showToast(`求購交付完成（${rec.platformPair}）！獲得 ${rec.priceCoins - rec.feeBurned} 靈幣。`);
    });
  } else if (action === 'toggle-deck') {
    handleAction(() => {
      const acct = ctx.market.accounts.get(state.activeActor);
      const id = target.dataset.assetId;
      const next = acct.activeDeckAssetIds.includes(id)
        ? acct.activeDeckAssetIds.filter(x => x !== id)
        : [...acct.activeDeckAssetIds, id];
      ctx.market.setActiveDeck({ actorId: state.activeActor, assetIds: next });
      showToast(next.includes(id) ? '已加入出戰牌組保護（不可上架交易）。' : '已移出出戰牌組，現在可上架或交換。');
    });
  } else if (action === 'mark-all-read') {
    handleAction(() => {
      const res = ctx.market.markNotificationsRead({ actorId: state.activeActor });
      playStampFoley('tab');
      showToast(`已將 ${res.updated} 則市集通知標記為已讀。`);
    });
  } else if (action === 'cancel-alert') {
    handleAction(() => {
      ctx.market.cancelPriceAlert({ actorId: state.activeActor, alertId: target.dataset.alertId });
      playStampFoley('cancel');
      showToast('已取消該筆到價提醒。');
    });
  } else if (action === 'jump-stalls') {
    state.activeTab = 'stalls';
    playStampFoley('tab');
    render();
  } else if (action === 'open-seal') {
    if (!shellAdapter.getPolicy().canSealOnChain) return;
    state.modal = { type: 'seal-confirm', assetId: target.dataset.assetId };
    playStampFoley('tab');
    renderModal();
  } else if (action === 'confirm-seal') {
    if (!shellAdapter.getPolicy().canSealOnChain) return;
    handleAction(() => {
      const rec = ctx.market.sealAssetToCollectible({
        actorId: state.activeActor,
        assetId: target.dataset.assetId,
        editionId: target.dataset.editionId,
      });
      state.modal = null;
      playStampFoley('settle');
      showToast(`已單向封印為 ${rec.collectibleAssetId}（Base Sepolia 84532），永久退出手機／Steam 牌組！`);
    });
  } else if (action === 'shell-dest') {
    const dest = target.dataset.dest;
    playStampFoley('tab');
    if (dest === 'bag') {
      state.activeTab = 'bag';
      render();
    } else if (dest === 'home') {
      state.activeTab = 'profile';
      state.viewedProfileId = state.activeActor;
      render();
    } else if (dest === 'market') {
      state.activeTab = ctx.market.getUnreadCount(state.activeActor) > 0 && state.activeTab !== 'alerts' ? 'alerts' : 'stalls';
      render();
    } else {
      showToast(`五欄主選單對接預覽：「${target.innerText.trim()}」將由主遊戲外殼（index.html）承接，目前保持獨立隔離預覽。`);
    }
  } else if (action === 'bag-layout') {
    state.bagLayout = target.dataset.layout;
    state.expandedGroupId = null;
    playStampFoley('tab');
    render();
  } else if (action === 'bag-filter') {
    state.bagFilter = target.dataset.filter;
    playStampFoley('tab');
    render();
  } else if (action === 'expand-bag-group') {
    state.expandedGroupId = target.dataset.templateId;
    playStampFoley('tab');
    render();
  } else if (action === 'close-bag-group') {
    state.expandedGroupId = null;
    playStampFoley('tab');
    render();
  } else if (action === 'toggle-lock') {
    handleAction(() => {
      const a = ctx.market.assets.get(target.dataset.assetId);
      const updated = ctx.market.setAssetTag({ actorId: state.activeActor, assetId: a.assetId, locked: !a.locked });
      playStampFoley(updated.locked ? 'settle' : 'tab');
      showToast(updated.locked ? '🔒 已鎖定此卡（防止誤上架或交換）。' : '已解鎖此卡。');
    });
  } else if (action === 'toggle-for-trade') {
    handleAction(() => {
      const a = ctx.market.assets.get(target.dataset.assetId);
      const updated = ctx.market.setAssetTag({ actorId: state.activeActor, assetId: a.assetId, forTrade: !a.forTrade });
      playStampFoley('swap');
      showToast(updated.forTrade ? '🏷️ 已加入待交換架（將於名帖與以契易契優先顯示）。' : '已移出待交換架。');
    });
  } else if (action === 'toggle-archive') {
    handleAction(() => {
      const a = ctx.market.assets.get(target.dataset.assetId);
      const updated = ctx.market.setAssetTag({ actorId: state.activeActor, assetId: a.assetId, archived: !a.archived });
      playStampFoley('tab');
      showToast(updated.archived ? '📦 已收納至靜心藏匣。' : '已從靜心藏匣移回行囊。');
    });
  } else if (action === 'toggle-showcase') {
    handleAction(() => {
      const acct = ctx.market.accounts.get(state.activeActor);
      const id = target.dataset.assetId;
      const cur = acct.showcaseAssetIds;
      const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur.slice(-2), id];
      ctx.market.setProfileShowcase({ actorId: state.activeActor, showcaseAssetIds: next });
      playStampFoley('pulse');
      showToast(next.includes(id) ? '★ 已置入名帖珍藏展架！' : '已移出名帖珍藏展架。');
    });
  } else if (action === 'sim-card-battle') {
    handleAction(() => {
      const res = ctx.market.recordCardBattle({
        actorId: state.activeActor,
        assetId: target.dataset.assetId,
        mode: 'expedition',
        won: true,
        roundsWonByCard: 2,
        clutchWin: true,
      });
      playStampFoley(res.leveledUp ? 'settle' : 'pulse');
      const bonusNote = res.isTradedCard ? '（含異主同行 1.5× 加成！）' : '';
      showToast(`⚔️ 出戰獲勝 +${res.xpBreakdown.gainedXp} XP${bonusNote}${res.leveledUp ? ` · 晉升 Lv.${res.newLevel}！` : ''}`);
    });
  } else if (action === 'set-leader-card') {
    handleAction(() => {
      ctx.market.setProfileShowcase({ actorId: state.activeActor, leaderAssetId: target.dataset.assetId });
      playStampFoley('settle');
      showToast('已設為名帖領契肖像！');
    });
  } else if (action === 'view-profile') {
    state.viewedProfileId = target.dataset.profileId;
    playStampFoley('tab');
    render();
  } else if (action === 'remove-wishlist') {
    handleAction(() => {
      ctx.market.removeWishlistItem({ actorId: state.activeActor, wishlistId: target.dataset.wishlistId });
      playStampFoley('cancel');
      showToast('已移出心願單（連動提醒同步取消）。');
    });
  } else if (action === 'codex-find-stalls') {
    state.filters.query = target.dataset.query || '';
    state.activeTab = 'stalls';
    playStampFoley('tab');
    render();
    showToast(`已依圖鑑目標「${state.filters.query}」篩選集市攤位。`);
  } else if (action === 'codex-quick-wish') {
    handleAction(() => {
      const tid = target.dataset.templateId;
      ctx.market.addWishlistItem({
        actorId: state.activeActor,
        templateId: tid,
        featured: true,
        maxAlertPrice: 320,
      });
      playStampFoley('pulse');
      showToast(`已將 ${getCard(tid).name} 加入心願單並建立 ≤320 靈幣到價提醒！`);
    });
  } else if (action === 'quick-mutual-code') {
    handleAction(() => {
      const fc = ctx.market.createFriendTradeCode({
        actorId: state.activeActor,
        offeredAssetIds: [target.dataset.offerAsset],
        wantTemplateId: target.dataset.wantTemplate,
        note: '雙向心願配對 0% 契稅互換！',
      });
      state.redeemCodeInput = fc.code;
      state.activeTab = 'barter';
      playStampFoley('swap');
      showToast(`已依雙向心願配對建立 0% 契稅暗號 ${fc.code}！請切換對方帳號一鍵兌換。`);
    });
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'f-faction') { state.filters.faction = event.target.value; render(); }
  else if (event.target.id === 'f-treatment') { state.filters.treatment = event.target.value; render(); }
  else if (event.target.id === 'f-level') { state.filters.minLevel = Number(event.target.value); render(); }
  else if (event.target.id === 'f-sort') { state.filters.sort = event.target.value; render(); }
});

document.addEventListener('input', event => {
  if (event.target.id === 'f-query') {
    state.filters.query = event.target.value;
    render();
    const input = document.getElementById('f-query');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
});

document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;

  if (form.id === 'barter-submit-form') {
    handleAction(() => {
      const offeredAssetIds = [...form.querySelectorAll('input[name="offered"]:checked')].map(el => el.value);
      const offeredCoins = Number(form.elements.offeredCoins.value || 0);
      const note = form.elements.note.value;
      ctx.market.proposeBarterOnListing({
        actorId: state.activeActor,
        listingId: form.dataset.listingId,
        offeredAssetIds,
        offeredCoins,
        note,
      });
      state.modal = null;
      showToast('已送出以契易契提案（卡牌與靈幣已由系統託管）！');
    });
  } else if (form.id === 'friend-code-create-form') {
    handleAction(() => {
      const fc = ctx.market.createFriendTradeCode({
        actorId: state.activeActor,
        offeredAssetIds: [form.elements.offeredAssetId.value],
        wantTemplateId: form.elements.wantTemplateId.value || null,
        note: form.elements.note.value,
      });
      state.redeemCodeInput = fc.code;
      showToast(`已產生跨平台契書暗號：${fc.code}`);
    });
  } else if (form.id === 'friend-code-redeem-form') {
    handleAction(() => {
      const rec = ctx.market.redeemFriendTradeCode({
        actorId: state.activeActor,
        code: form.elements.code.value,
        counterAssetIds: [form.elements.counterAssetId.value],
      });
      playStampFoley('swap');
      showToast(`暗號互換成功（${rec.platformPair}）！0% 契稅完成跨平台交割。`);
    });
  } else if (form.id === 'want-create-form') {
    handleAction(() => {
      const order = ctx.market.postWantOrder({
        actorId: state.activeActor,
        templateId: form.elements.templateId.value,
        treatment: form.elements.treatment.value || null,
        minLevel: Number(form.elements.minLevel.value),
        offerCoins: Number(form.elements.offerCoins.value),
        note: form.elements.note.value,
      });
      showToast(`求購懸賞發佈成功，已託管 ${order.offerCoins} 靈幣。`);
    });
  } else if (form.classList.contains('list-card-form')) {
    handleAction(() => {
      const priceCoins = Number(form.elements.price.value);
      const l = ctx.market.createListing({
        actorId: state.activeActor,
        assetId: form.dataset.assetId,
        priceCoins,
      });
      state.modal = null;
      playStampFoley('settle');
      showToast(`已上架至集市攤位（標價 ${l.priceCoins}，實得 ${l.sellerNetCoins} 靈幣）！`);
    });
  } else if (form.id === 'price-alert-form') {
    handleAction(() => {
      const a = ctx.market.createPriceAlert({
        actorId: state.activeActor,
        templateId: form.elements.templateId.value,
        treatment: form.elements.treatment.value || null,
        minLevel: Number(form.elements.minLevel.value),
        maxPriceCoins: Number(form.elements.maxPriceCoins.value),
      });
      playStampFoley('pulse');
      showToast(`已建立到價提醒（${getCard(a.templateId).name} ≤ ${a.maxPriceCoins} 靈幣）！`);
    });
  } else if (form.id === 'web-wallet-link-form') {
    if (!shellAdapter.getPolicy().canLinkWebWallet) return;
    handleAction(() => {
      const res = ctx.market.linkWebWallet({
        actorId: state.activeActor,
        address: form.elements.address.value,
      });
      playStampFoley('settle');
      showToast(`已模擬綁定 Base Sepolia 錢包：${res.linkedWallet.slice(0, 10)}…`);
    });
  } else if (form.id === 'wishlist-add-form') {
    handleAction(() => {
      const rawPrice = form.elements.maxAlertPrice.value.trim();
      const item = ctx.market.addWishlistItem({
        actorId: state.activeActor,
        templateId: form.elements.templateId.value,
        treatment: form.elements.treatment.value || null,
        minLevel: Number(form.elements.minLevel.value),
        featured: true,
        maxAlertPrice: rawPrice ? Number(rawPrice) : null,
      });
      playStampFoley('pulse');
      showToast(
        `已加入心願單（${getCard(item.templateId).name}${item.maxAlertPrice ? ` · 連動到價提醒 ≤${item.maxAlertPrice}` : ''}）！`,
      );
    });
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && state.modal) {
    state.modal = null;
    renderModal();
  }
});

render();

// Optional live dev-server detection & SSE stream ONLY when explicitly launched with ?api=1
// (zero extra network requests under standalone tools/serve.py).
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('api') === '1') {
  fetch('/api/v1/dev/health')
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data?.ok) {
        state.liveApiBackend = data.backend || 'memory';
        if (data.sse && typeof window.EventSource === 'function') {
          const es = new EventSource(`/api/v1/ledger/market/stream?actor=${encodeURIComponent(state.activeActor)}`);
          es.addEventListener('ready', () => {
            state.sseConnected = true;
            render();
          });
          es.addEventListener('market_event', () => {
            state.ssePushCount++;
            render();
          });
          window.addEventListener('beforeunload', () => es.close());
        }
        render();
      }
    })
    .catch(() => {});
}
