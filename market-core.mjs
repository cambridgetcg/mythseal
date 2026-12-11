/** Pure, zero-dependency P2P Market & Cross-Platform Trading Engine (T0 closed-loop economy).
 * Runs identically in Node/Workers and vanilla browser ES modules (preview-only; never in dist/ store builds).
 * Enforces:
 *  - Earned-only coin conservation (accounts + escrow + 5% burned sink === mintedCoinsTotal).
 *  - Exact per-copy card conservation (assetId, printingId, XP, level, appearances, wins, provenance).
 *  - Three P2P primitives: Fixed-Price Stalls, Direct Barter / Cross-Platform Friend Trade Codes (0% swap fee),
 *    and Escrowed Want Board.
 *  - Anti-abuse: self-trade block, a 24h account-age gate (Decision 3 (b), 2026-12-09), 24h post-trade re-list
 *    cooldown (playable immediately), and 72h reciprocal wash-trade detection excluded from reference medians.
 *  - Supply: a capped daily claim of coins and cards (Decision 4 (c), 2026-12-09; values decided 2026-12-10). */
import { CARDS, FACTIONS, getCard } from './engine.mjs';
import { getInstanceLevel, MAX_CARD_XP } from './collection.mjs';
import { CARD_RARITIES } from './progression.mjs';
import { defaultPrintId, getPrintForCard } from './printing-catalogue.mjs';
import { MATERIAL_KEYS } from './cultural-materials.mjs';

export const MARKET_FEE_BPS = 500; // 5% burned coin sink on coin trades; 0% on pure card-for-card swaps
export const MIN_LISTING_PRICE = 20;
export const MAX_LISTING_PRICE = 100_000;
export const MAX_BARTER_CARDS = 3;
export const DEFAULT_TRADE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const WASH_WINDOW_MS = 72 * 60 * 60 * 1000;
/**
 * Decision 3 (b), owner 2026-12-09: an account may create or accept trades only once its ledger account is at
 * least this old. It replaced the "play one server match first" rule (C32). Postgres holds the same value in
 * game_ledger.trade_account_min_age() (supabase/ledger-migrations/20261209230000_trading_rules_v070.sql) and
 * enforces it with triggers; tests/trading-rules-v070.test.mjs keeps the two equal.
 */
export const TRADE_ACCOUNT_MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Decision 4 (c), owner 2026-12-09: a capped daily claim, once per UTC day per account. The owner decided the
 * values on 2026-12-10: 100 coins and 3 cards per claim (they replace the agent-chosen 20 coins and 1 card; the
 * economy rerun for them is in docs/MARKET-ECONOMY-REPORT.md §0). Postgres holds the same values in
 * game_ledger.daily_claim_coins(), game_ledger.daily_claim_card_count() and game_ledger.daily_claim_pool()
 * (supabase/ledger-migrations/20261209230000_trading_rules_v070.sql), and refuses a claim that differs;
 * tests/trading-rules-v070.test.mjs keeps the two equal.
 */
export const DAILY_CLAIM_COINS = 100;
/**
 * Cards per claim (owner, 2026-12-10). The cards are distinct characters within one claim, so a claim never
 * hands out two copies of the same character; the same character can come again on another day.
 */
export const DAILY_CLAIM_CARD_COUNT = 3;
/**
 * The characters a claim draws from: the base printing of each of the 39 characters, each equally likely to be
 * among a claim's cards. The list is fixed rather than read from CARDS, so a new set never joins the claim
 * without a decision.
 */
export const DAILY_CLAIM_CARD_POOL = Object.freeze([
  'qingxiao', 'chiling', 'shuangli', 'cangjiao', 'yaoheng', 'yanxin', 'duying', 'cuixian',
  'xuanjian', 'jinlin', 'zhimeng', 'yunya', 'huangdi', 'wukong', 'lindaiyu', 'pangu',
  'kongzi', 'guanyu', 'wangxifeng', 'luzhishen', 'zhugeliang', 'nezha', 'diaochan', 'wusong',
  'tangsanzang', 'bailong', 'guanyin', 'puti', 'honghaier', 'huangfeng', 'jinjiao', 'baigu',
  'tieshan', 'yinjiao', 'liuer', 'bajie', 'wujing', 'niumowang', 'zhenyuan',
]);
export const DAILY_CLAIM_ORIGIN = 'daily-claim';
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_WISHLIST_ITEMS = 20;
export const MAX_FEATURED_WISHLIST = 3;
export const MAX_SHOWCASE_CARDS = 3;
export const PLATFORMS = Object.freeze(['web', 'ios', 'android', 'steam']);
export const COSMETIC_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
// C12: derive server material IDs directly from cultural-materials.mjs MATERIAL_KEYS so
// client and server catalogues never drift; map historical drifted slugs via aliases.
export const CULTURAL_MATERIAL_IDS = Object.freeze(['default', ...MATERIAL_KEYS]);
export const LEGACY_CULTURAL_MATERIAL_ALIASES = Object.freeze({
  'tihong-ruyi': 'tihong-bronze',
  'suzhou-silk': 'suzhou-damask',
  'song-celadon': 'ge-celadon',
});
export function canonicalizeCulturalMaterialId(id) {
  const trimmed = String(id ?? '').trim();
  return Object.prototype.hasOwnProperty.call(LEGACY_CULTURAL_MATERIAL_ALIASES, trimmed)
    ? LEGACY_CULTURAL_MATERIAL_ALIASES[trimmed]
    : trimmed;
}

// Apple 1.2 UGC Preset Catalogues (LG11): store builds show zero arbitrary other-player free text.
export const PRESET_TRADE_NOTES = Object.freeze({
  '': Object.freeze({ zh: '', en: '' }),
  'fair-swap': Object.freeze({ zh: '誠意平換', en: 'Open to fair swap' }),
  'looking-for-aa': Object.freeze({ zh: '徵求異畫版', en: 'Looking for Alt-Art' }),
  'trained-veteran': Object.freeze({ zh: '實戰歷練卡', en: 'Battle-trained copy' }),
  'friend-gift': Object.freeze({ zh: '親友結契交換', en: 'Friend oath swap' }),
  'open-to-barter': Object.freeze({ zh: '歡迎以卡易卡', en: 'Open to card barter' }),
  'quick-sale': Object.freeze({ zh: '快速出讓', en: 'Quick sale' }),
  'collector-print': Object.freeze({ zh: '典藏工藝印本', en: 'Collector craft print' }),
});

export const PRESET_PROFILE_BIOS = Object.freeze({
  '': Object.freeze({ zh: '', en: '' }),
  'craft-collector': Object.freeze({ zh: '工藝異畫藏家', en: 'Craft & Alt-Art Collector' }),
  'expedition-veteran': Object.freeze({ zh: '西行遠征老將', en: 'Expedition Veteran' }),
  'casual-trader': Object.freeze({ zh: '隨緣以卡會友', en: 'Casual Card Trader' }),
  'deck-tactician': Object.freeze({ zh: '四回籌策棋手', en: 'Four-Round Tactician' }),
});

export const PRESET_TRADER_HANDLES = Object.freeze([
  '雲闕藏家',
  '青燈弈客',
  '霧隱行者',
  '靈犀旅人',
  '金陵書生',
  '敦煌畫師',
  '姑蘇織客',
  '龍泉窯匠',
  '白玉京客',
  '西行遊俠',
]);

export const UGC_REPORT_REASONS = Object.freeze(['spam', 'scam', 'abusive', 'other']);

export function assertPresetTradeNote(note) {
  const clean = note == null ? '' : String(note).trim();
  if (!Object.hasOwn(PRESET_TRADE_NOTES, clean)) {
    throw new MarketError(
      'INVALID_PRESET_NOTE',
      'Trade notes must be empty or one of the structured preset note codes (Apple 1.2 UGC policy).',
      400,
    );
  }
  return clean;
}

export function assertPresetProfileBio(bio) {
  const clean = bio == null ? '' : String(bio).trim();
  if (!Object.hasOwn(PRESET_PROFILE_BIOS, clean)) {
    throw new MarketError(
      'FREE_TEXT_DISABLED',
      'Profile bios must use structured preset codes in store builds (Apple 1.2 UGC policy).',
      400,
    );
  }
  return clean;
}

export function assertPresetTraderHandle(handle) {
  const clean = String(handle ?? '').trim();
  if (!PRESET_TRADER_HANDLES.includes(clean)) {
    throw new MarketError(
      'INVALID_TRADER_HANDLE',
      'Trader display name must come from the curated preset title list in store builds (Apple 1.2 UGC policy).',
      400,
    );
  }
  return clean;
}

// Pokémon-inspired per-copy progression constants (0 P2W: combat power strictly caps at Lv.5 / 700 XP).
export const CARD_TEMPERAMENTS = Object.freeze(['剛猛', '沉靜', '靈巧', '玄妙', '仁厚', '孤傲']);
export const TRADED_XP_MULTIPLIER = 1.5;
export const INITIAL_OWNER_BOND = 15;
export const FRIEND_TRADE_BOND = 25;
export const MARKET_TRADE_BOND = 10;
export const MAX_CARD_BOND = 100;
export const MASTERY_XP_STEP = 500;
export const REALM_OBEDIENCE_CAPS = Object.freeze([2, 2, 3, 4, 5, 5]);

export const CARD_RIBBONS = Object.freeze({
  'orig-master': Object.freeze({ id: 'orig-master', name: '原主親育', icon: '👑', desc: '由原主親手培育至 Lv.5 圓滿' }),
  'lv5-perfected': Object.freeze({ id: 'lv5-perfected', name: '百煉圓滿', icon: '✦', desc: '歷練達到 Lv.5 圓滿之境' }),
  'veteran-10': Object.freeze({ id: 'veteran-10', name: '十勝老將', icon: '⚔️', desc: '累積 10 場權威對局勝利' }),
  'legend-50': Object.freeze({ id: 'legend-50', name: '百戰傳奇', icon: '🏮', desc: '累積 50 場權威對局勝利' }),
  'clutch-hero': Object.freeze({ id: 'clutch-hero', name: '絕境逆轉', icon: '🔥', desc: '於低血或末回絕境逆轉取勝' }),
  'fire-mountain-victor': Object.freeze({ id: 'fire-mountain-victor', name: '火獄凱旋', icon: '⛰️', desc: '通過火焰山試煉凱旋' }),
  'oathbound-traveler': Object.freeze({ id: 'oathbound-traveler', name: '結契旅伴', icon: '🤝', desc: '經由 0% 好友暗號結契交換' }),
  'cross-realm-voyager': Object.freeze({ id: 'cross-realm-voyager', name: '跨界行者', icon: '🌐', desc: '跨越不同裝置平台流通同行' }),
});

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Zero-dependency pure-JS FIPS 180-4 SHA-256 (identical output in browser ESM and Node). */
export function sha256Utf8Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('');
}

export function deterministicTemperament(assetId, templateId) {
  const input = `${assetId || ''}:${templateId || ''}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return CARD_TEMPERAMENTS[h % CARD_TEMPERAMENTS.length];
}

export function getMasteryRank(lifetimeXp) {
  const xp = Math.max(0, Number(lifetimeXp) || 0);
  if (xp < MAX_CARD_XP) return 0;
  return 1 + Math.floor((xp - MAX_CARD_XP) / MASTERY_XP_STEP);
}

/** Pokémon Gym-Badge style Realm Obedience Cap: traded Lv.5 cards keep full XP/level, syncing combat bonus to holder's cleared Expedition chapters. */
export function computeEffectiveExpeditionLevel(cardLevel, clearedChapters = 5) {
  const lv = Math.max(1, Math.min(5, Number(cardLevel) || 1));
  const idx = Math.max(0, Math.min(REALM_OBEDIENCE_CAPS.length - 1, Math.floor(Number(clearedChapters) || 0)));
  return Math.min(lv, REALM_OBEDIENCE_CAPS[idx]);
}

/** Action-aware per-card battle XP with Pokémon 1.5x Traded Card Boost (reverts to 1.0x if returned to Original Owner). */
export function computeCardBattleXp({
  mode = 'expedition',
  won = false,
  roundsWonByCard = 0,
  clutchWin = false,
  isTradedCard = false,
} = {}) {
  if (!['expedition', 'arena', 'practice'].includes(mode)) {
    throw new MarketError('INVALID_MODE', `Unknown battle mode: ${mode}`);
  }
  if (mode === 'practice') {
    return { baseXp: 0, roundBonus: 0, clutchBonus: 0, multiplier: 1, gainedXp: 0 };
  }
  const baseXp = mode === 'expedition' ? (won ? 20 : 12) : won ? 12 : 8;
  const clampedRounds = Math.max(0, Math.min(4, Math.floor(Number(roundsWonByCard) || 0)));
  const roundBonus = clampedRounds * 6;
  const clutchBonus = won && clutchWin ? 8 : 0;
  const multiplier = isTradedCard ? TRADED_XP_MULTIPLIER : 1.0;
  const gainedXp = Math.round((baseXp + roundBonus + clutchBonus) * multiplier);
  return { baseXp, roundBonus, clutchBonus, multiplier, gainedXp };
}

/** Deterministic SHA-256 commitment over Bucket 1 (Birth DNA) + Bucket 2 (Monotonic Living History); independent of holder-scoped flags/bond. */
export function computeCardStateDigest(asset) {
  const ribbons = [...new Set(Array.isArray(asset.ribbons) ? asset.ribbons : [])].sort();
  return sha256Utf8Hex(
    stableJson({
      schema: 'mythseal.card-passport.v1',
      assetId: asset.assetId,
      templateId: asset.templateId,
      printingId: asset.printingId,
      origin: asset.origin,
      originalOwnerId: asset.originalOwnerId ?? asset.ownerId,
      birthPlatform: asset.birthPlatform ?? 'web',
      temperament: asset.temperament ?? '沉靜',
      xp: Number(asset.xp) || 0,
      lifetimeXp: Math.max(Number(asset.lifetimeXp) || 0, Number(asset.xp) || 0),
      level: Number(asset.level) || 1,
      appearances: Number(asset.appearances) || 0,
      wins: Number(asset.wins) || 0,
      clutchWins: Number(asset.clutchWins) || 0,
      ribbons,
      epithet: asset.epithet || '',
      tradeCount: Number(asset.tradeCount) || 0,
    }),
  );
}

function mergeRibbons(existing, additions) {
  return [...new Set([...(Array.isArray(existing) ? existing : []), ...additions.filter(r => Boolean(CARD_RIBBONS[r]))])];
}

export const PLATFORM_LABELS = Object.freeze({
  web: Object.freeze({ name: 'Web · mythseal.com', short: 'Web', canSealOnChain: true }),
  ios: Object.freeze({ name: 'iOS · App Store', short: 'iOS', canSealOnChain: false }),
  android: Object.freeze({ name: 'Android · Google Play', short: 'Android', canSealOnChain: false }),
  steam: Object.freeze({ name: 'Steam · Desktop / Deck', short: 'Steam', canSealOnChain: false }),
});

export class MarketError extends Error {
  /** `details` holds extra public fields for the error body (numbers and timestamps only, never ids). */
  constructor(code, message, status = 400, details = null) {
    super(message);
    this.name = 'MarketError';
    this.code = code;
    this.status = status;
    if (details && typeof details === 'object') this.details = Object.freeze({ ...details });
  }
}

function formatWait(ms) {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours} h ${minutes} min` : `${minutes} min`;
}

/** Decision 3 (b): the one error every engine raises for an account younger than the trading age. */
export function tradeAccountTooNewError(waitMs, tradableAt) {
  const at = new Date(tradableAt).toISOString();
  return new MarketError(
    'TRADE_ACCOUNT_TOO_NEW',
    `New accounts can trade ${TRADE_ACCOUNT_MIN_AGE_MS / 3_600_000} hours after they are created. This account can trade in about ${formatWait(waitMs)} (at ${at}).`,
    403,
    { retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)), tradableAt: at },
  );
}

/** The UTC calendar day ('YYYY-MM-DD') a daily claim counts against. */
export function utcClaimDay(at) {
  return new Date(at).toISOString().slice(0, 10);
}

/** The next UTC midnight after `at`, when the next daily claim opens. */
export function nextUtcMidnightIso(at) {
  const ms = new Date(at).getTime();
  return new Date(Math.floor(ms / DAY_MS) * DAY_MS + DAY_MS).toISOString();
}

/**
 * Picks the daily-claim cards for one claim, the account and its UTC day: `count` distinct characters from `pool`,
 * in slot order. Deterministic in the claim key, so a retried claim and every engine pick the same cards; a
 * partial Fisher-Yates shuffle seeded by one SHA-256 digest per slot, so each pool character is equally likely
 * to be among them. `seedKey` is the engine's internal account key (the Postgres player_id), never shown to
 * players.
 */
export function pickDailyClaimTemplates(seedKey, claimDay, pool = DAILY_CLAIM_CARD_POOL, count = DAILY_CLAIM_CARD_COUNT) {
  if (!Array.isArray(pool) || !pool.length) throw new MarketError('DAILY_CLAIM_POOL_EMPTY', 'The daily claim pool is empty.', 500);
  if (!Number.isSafeInteger(count) || count < 1 || count > pool.length || new Set(pool).size !== pool.length) {
    throw new MarketError('DAILY_CLAIM_POOL_TOO_SMALL', `The daily claim needs ${count} distinct characters in its pool.`, 500);
  }
  const deck = [...pool];
  for (let slot = 0; slot < count; slot++) {
    const digest = sha256Utf8Hex(`mythseal-daily-claim:v2:${seedKey}:${claimDay}:${slot}`);
    const j = slot + (Number.parseInt(digest.slice(0, 8), 16) % (deck.length - slot));
    [deck[slot], deck[j]] = [deck[j], deck[slot]];
  }
  return deck.slice(0, count);
}

/** Decision 4 (c): a second claim on the same UTC day. */
export function dailyClaimTakenError(at) {
  const nextClaimAt = nextUtcMidnightIso(at);
  return new MarketError(
    'DAILY_CLAIM_ALREADY_TAKEN',
    `Today's claim is already taken; the next one opens at ${nextClaimAt} (00:00 UTC).`,
    409,
    { nextClaimAt, retryAfterSeconds: Math.max(1, Math.ceil((Date.parse(nextClaimAt) - new Date(at).getTime()) / 1000)) },
  );
}

export function calculateMarketFee(grossCoins, feeBps = MARKET_FEE_BPS) {
  if (!Number.isInteger(grossCoins) || grossCoins < 0) {
    throw new MarketError('INVALID_PRICE', 'Coin amount must be a non-negative integer.');
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 2500) {
    throw new MarketError('INVALID_FEE_BPS', 'Fee bps must be an integer between 0 and 2500.');
  }
  if (grossCoins === 0 || feeBps === 0) return { grossCoins, feeCoins: 0, netCoins: grossCoins };
  const feeCoins = Math.max(1, Math.floor((grossCoins * feeBps) / 10_000));
  return { grossCoins, feeCoins, netCoins: grossCoins - feeCoins };
}

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map(k => `${JSON.stringify(k)}:${stableJson(value[k])}`)
    .join(',')}}`;
}

function formatFriendCode(serial) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let seed = (serial * 2654435761 + 0x9e3779b9) >>> 0;
  let chars = '';
  for (let i = 0; i < 8; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    chars += alphabet[seed % alphabet.length];
  }
  return `MS-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export class CrossPlatformMarket {
  constructor({
    nowFn = () => new Date(),
    tradeCooldownMs = DEFAULT_TRADE_COOLDOWN_MS,
    tradeAccountMinAgeMs = TRADE_ACCOUNT_MIN_AGE_MS,
    feeBps = MARKET_FEE_BPS,
    // The live values are the constants; other values exist for tools/simulate-market-economy.mjs scenarios.
    dailyClaimCoins = DAILY_CLAIM_COINS,
    dailyClaimCards = DAILY_CLAIM_CARD_COUNT,
    dailyClaimPool = DAILY_CLAIM_CARD_POOL,
  } = {}) {
    if (!Number.isSafeInteger(tradeAccountMinAgeMs) || tradeAccountMinAgeMs < 0) {
      throw new MarketError('INVALID_SETTING', 'tradeAccountMinAgeMs must be a non-negative integer.', 500);
    }
    if (!Number.isSafeInteger(dailyClaimCoins) || dailyClaimCoins < 0) {
      throw new MarketError('INVALID_SETTING', 'dailyClaimCoins must be a non-negative integer.', 500);
    }
    if (!Array.isArray(dailyClaimPool) || !dailyClaimPool.length) {
      throw new MarketError('INVALID_SETTING', 'dailyClaimPool must list at least one card.', 500);
    }
    if (new Set(dailyClaimPool).size !== dailyClaimPool.length) {
      throw new MarketError('INVALID_SETTING', 'dailyClaimPool must not list a card twice.', 500);
    }
    if (!Number.isSafeInteger(dailyClaimCards) || dailyClaimCards < 1 || dailyClaimCards > dailyClaimPool.length) {
      throw new MarketError('INVALID_SETTING', 'dailyClaimCards must be between 1 and the pool size.', 500);
    }
    for (const templateId of dailyClaimPool) getCard(templateId);
    this.nowFn = nowFn;
    this.tradeCooldownMs = tradeCooldownMs;
    this.tradeAccountMinAgeMs = tradeAccountMinAgeMs;
    this.feeBps = feeBps;
    this.dailyClaimCoins = dailyClaimCoins;
    this.dailyClaimCards = dailyClaimCards;
    this.dailyClaimPool = Object.freeze([...dailyClaimPool]);

    this.assetSerial = 0;
    this.listingSerial = 0;
    this.barterSerial = 0;
    this.wantSerial = 0;
    this.friendCodeSerial = 0;
    this.tradeSerial = 0;
    this.alertSerial = 0;
    this.eventSerial = 0;
    this.sealSerial = 0;
    this.wishlistSerial = 0;

    this.mintedCoinsTotal = 0;
    this.escrowedCoinsTotal = 0;
    this.burnedCoinsTotal = 0;

    this.accounts = new Map();
    this.assets = new Map();
    this.listings = new Map();
    this.barters = new Map();
    this.wants = new Map();
    this.friendCodes = new Map(); // code -> record
    this.alerts = new Map(); // alertId -> price alert record
    this.wishlists = new Map(); // wishlistId -> wishlist item record
    this.betaAllowlist = new Map(); // accountId -> Ring 2 closed-beta allowlist entry
    this.ugcReports = []; // append-only Apple 1.2 moderation queue
    this.blockedTraders = new Map(); // blockerId -> Set<blockedAccountId>
    this.events = []; // append-only notification events
    this.subscribers = new Set(); // live push listeners (SSE / UI)
    this.sealedCollectibles = new Map(); // assetId -> Base Sepolia seal preview receipt
    this.tradeHistory = [];
    this._pairTradeTimes = new Map(); // `${sellerId}|${buyerId}` -> number[] (epoch ms)
    this.receipts = new Map(); // `${actorId}:${idempotencyKey}` -> { hash, response }
    this.dailyClaims = new Map(); // `${accountId}|${utcDay}` -> claim record (Decision 4 (c))
  }

  /** Registers a real-time market event listener (used by SSE dev server & live UI). */
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function');
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  _emitEvent({
    recipientId,
    actorId = null,
    eventType,
    listingId = null,
    barterId = null,
    wantOrderId = null,
    friendCode = null,
    alertId = null,
    assetId = null,
    title,
    payload = {},
  }) {
    const ev = {
      eventId: ++this.eventSerial,
      recipientId,
      actorId,
      eventType,
      listingId,
      barterId,
      wantOrderId,
      friendCode,
      alertId,
      assetId,
      title: String(title ?? eventType).slice(0, 140),
      payload: structuredClone(payload),
      readAt: null,
      createdAt: this._nowIso(),
    };
    this.events.push(ev);
    for (const fn of this.subscribers) {
      try {
        fn(structuredClone(ev));
      } catch {}
    }
    return ev;
  }

  _triggerMatchingAlerts(listing, asset) {
    const card = getCard(asset.templateId);
    let triggered = 0;
    for (const alert of this.alerts.values()) {
      if (alert.status !== 'active') continue;
      if (alert.accountId === listing.sellerId) continue;
      if (alert.templateId !== asset.templateId) continue;
      if (alert.treatment && alert.treatment !== asset.treatment) continue;
      if (asset.level < alert.minLevel) continue;
      if (listing.priceCoins > alert.maxPriceCoins) continue;

      alert.status = 'triggered';
      alert.triggeredListingId = listing.listingId;
      alert.triggeredAt = this._nowIso();
      triggered++;
      this._emitEvent({
        recipientId: alert.accountId,
        actorId: listing.sellerId,
        eventType: 'price_alert_triggered',
        listingId: listing.listingId,
        alertId: alert.alertId,
        assetId: asset.assetId,
        title: `到價提醒：${card.name} Lv.${asset.level} 以 ${listing.priceCoins} 靈幣上架（≤ ${alert.maxPriceCoins}）`,
        payload: {
          templateId: asset.templateId,
          treatment: asset.treatment,
          level: asset.level,
          priceCoins: listing.priceCoins,
          maxPriceCoins: alert.maxPriceCoins,
          sellerPlatform: listing.sellerPlatform,
        },
      });
    }
    return triggered;
  }

  _nowMs() {
    return this.nowFn().getTime();
  }

  _nowIso() {
    return this.nowFn().toISOString();
  }

  _idempotent(actorId, idempotencyKey, payload, fn) {
    if (!actorId || typeof actorId !== 'string') {
      throw new MarketError('UNAUTHORIZED', 'Verified account is required.', 401);
    }
    if (!idempotencyKey || typeof idempotencyKey !== 'string') {
      return fn();
    }
    const key = `${actorId}:${idempotencyKey}`;
    const hash = stableJson(payload);
    const prev = this.receipts.get(key);
    if (prev) {
      if (prev.hash !== hash) {
        throw new MarketError('IDEMPOTENCY_CONFLICT', 'Idempotency key reused with a different payload.', 409);
      }
      return structuredClone(prev.response);
    }
    const response = fn();
    this.receipts.set(key, { hash, response: structuredClone(response) });
    return structuredClone(response);
  }

  _requireAccount(accountId) {
    const acct = this.accounts.get(accountId);
    if (!acct) throw new MarketError('UNKNOWN_ACCOUNT', `Unknown account: ${accountId}`, 404);
    return acct;
  }

  /**
   * Decision 3 (b): only accounts at least tradeAccountMinAgeMs old create or accept trades. OD9 review-sandbox
   * accounts are exempt: they already trade only with the owner-run counterparty under the coin cap, and the
   * App Review account is usually signed in for the first time during review. Postgres applies the same rule.
   */
  _assertCanTradeAccount(acct) {
    if (acct.reviewSandbox) return;
    const createdMs = Date.parse(acct.createdAt);
    // Fail closed: an account without a readable creation time waits the full age from now.
    const tradableAtMs = (Number.isFinite(createdMs) ? createdMs : this._nowMs()) + this.tradeAccountMinAgeMs;
    const waitMs = tradableAtMs - this._nowMs();
    if (waitMs > 0) throw tradeAccountTooNewError(waitMs, tradableAtMs);
  }

  _assertTradableAsset(acct, assetId, { allowActiveDeck = false } = {}) {
    if (typeof assetId === 'string' && /^card-\d+$/i.test(assetId)) {
      throw new MarketError('LOCAL_UID_REJECTED', 'Offline save cards (card-000001) cannot enter P2P trading.', 400);
    }
    const asset = this.assets.get(assetId);
    if (!asset || asset.ownerId !== acct.accountId) {
      throw new MarketError('ASSET_NOT_OWNED', `Account ${acct.accountId} does not own ${assetId}.`, 403);
    }
    if (asset.custody !== 'owned') {
      throw new MarketError('ASSET_UNAVAILABLE', `Card ${assetId} is currently ${asset.custody}.`, 409);
    }
    if (asset.locked) {
      throw new MarketError('ASSET_LOCKED', 'Unlock this protected card in your backpack before trading it.', 409);
    }
    if (!allowActiveDeck && acct.activeDeckAssetIds.includes(assetId)) {
      throw new MarketError('ASSET_IN_ACTIVE_DECK', 'Remove the card from your active deck before trading it.', 409);
    }
    if (asset.tradeLockUntil && Date.parse(asset.tradeLockUntil) > this._nowMs()) {
      throw new MarketError(
        'TRADE_COOLDOWN_ACTIVE',
        `Recently traded card cannot be re-listed until ${asset.tradeLockUntil} (still playable in battles).`,
        409,
      );
    }
    return asset;
  }

  _recordTrade(record) {
    this.tradeHistory.push(record);
    const key = `${record.sellerId}|${record.buyerId}`;
    let list = this._pairTradeTimes.get(key);
    if (!list) {
      list = [];
      this._pairTradeTimes.set(key, list);
    }
    list.push(Date.parse(record.at));
  }

  _detectReciprocalWash(actorA, actorB) {
    const times = this._pairTradeTimes.get(`${actorB}|${actorA}`);
    if (!times || !times.length) return false;
    const cutoff = this._nowMs() - WASH_WINDOW_MS;
    for (let i = times.length - 1; i >= 0; i--) {
      if (times[i] >= cutoff) return true;
      if (times[i] < cutoff) break;
    }
    return false;
  }

  _applyTradeLock(asset) {
    if (this.tradeCooldownMs > 0) {
      asset.tradeLockUntil = new Date(this._nowMs() + this.tradeCooldownMs).toISOString();
    } else {
      asset.tradeLockUntil = null;
    }
  }

  _onAssetTransferred(asset, previousOwnerId, newOwnerId, { tradeKind = 'stall', fromPlatform = null, toPlatform = null, at = null } = {}) {
    asset.locked = false;
    asset.forTrade = false;
    asset.archived = false;
    const prevAcct = this.accounts.get(previousOwnerId);
    const nextAcct = this.accounts.get(newOwnerId);
    if (prevAcct) {
      if (prevAcct.leaderAssetId === asset.assetId) prevAcct.leaderAssetId = null;
      prevAcct.showcaseAssetIds = prevAcct.showcaseAssetIds.filter(id => id !== asset.assetId);
    }

    // Bucket 1 (Birth DNA) & Bucket 2 (Living History) stay 100% intact; append lineage & journey ribbons!
    const srcPlat = fromPlatform || prevAcct?.platform || 'web';
    const dstPlat = toPlatform || nextAcct?.platform || 'web';
    asset.tradeCount = (Number(asset.tradeCount) || 0) + 1;
    if (!Array.isArray(asset.ownerHistory)) asset.ownerHistory = [];
    asset.ownerHistory.push({
      ownerId: previousOwnerId,
      handle: prevAcct?.handle ?? previousOwnerId,
      platform: srcPlat,
      tradeKind,
      levelAtTransfer: asset.level,
      xpAtTransfer: asset.xp,
      lifetimeXpAtTransfer: asset.lifetimeXp ?? asset.xp,
      winsAtTransfer: asset.wins,
      at: at || this._nowIso(),
    });
    const newRibbons = [];
    if (tradeKind === 'friend-code') newRibbons.push('oathbound-traveler');
    if (srcPlat && dstPlat && srcPlat !== dstPlat) newRibbons.push('cross-realm-voyager');
    asset.ribbons = mergeRibbons(asset.ribbons, newRibbons);

    // Bucket 3 (Holder-Scoped): reset Bond so the new holder builds their own relationship (warmer start on Friend Trade Code).
    asset.bond = tradeKind === 'friend-code' ? FRIEND_TRADE_BOND : MARKET_TRADE_BOND;
    asset.stateDigest = computeCardStateDigest(asset);

    this._autoFulfillWishlists(newOwnerId, asset);
  }

  _autoFulfillWishlists(accountId, asset) {
    let fulfilled = 0;
    for (const w of this.wishlists.values()) {
      if (w.status !== 'active' || !w.autoRemove) continue;
      if (w.accountId !== accountId) continue;
      if (w.templateId !== asset.templateId) continue;
      if (w.treatment && w.treatment !== asset.treatment) continue;
      if (asset.level < w.minLevel) continue;
      w.status = 'fulfilled';
      w.fulfilledAt = this._nowIso();
      fulfilled++;
      if (w.linkedAlertId) {
        const al = this.alerts.get(w.linkedAlertId);
        if (al && al.status === 'active') al.status = 'cancelled';
      }
    }
    return fulfilled;
  }

  registerAccount({
    accountId,
    handle,
    platform = 'web',
    startingCoins = 0,
    completedMatches = 0,
    bio = '',
    arenaPoints = 1000,
    createdAt = null,
  }) {
    if (!PLATFORMS.includes(platform)) throw new MarketError('INVALID_PLATFORM', `Unknown platform: ${platform}`);
    if (!Number.isInteger(startingCoins) || startingCoins < 0) {
      throw new MarketError('INVALID_AMOUNT', 'startingCoins must be a non-negative integer.');
    }
    // createdAt lets a test, preview or simulation register an account that already existed (Decision 3 (b)).
    const createdAtMs = createdAt === null || createdAt === undefined ? this._nowMs() : new Date(createdAt).getTime();
    if (!Number.isFinite(createdAtMs)) {
      throw new MarketError('INVALID_CREATED_AT', 'createdAt must be a valid date.');
    }
    if (this.accounts.has(accountId)) {
      throw new MarketError('ACCOUNT_EXISTS', `Account already registered: ${accountId}`, 409);
    }
    const publicId = `ms-trd-${sha256Utf8Hex(`mythseal-pub:${accountId}`).slice(0, 12)}`;
    const acct = {
      accountId,
      publicId,
      // LG2: a missing handle falls back to the public id, never to the internal account id.
      handle: handle || publicId,
      reviewSandbox: false,
      platform,
      coins: startingCoins,
      completedMatches,
      activeDeckAssetIds: [],
      leaderAssetId: null,
      showcaseAssetIds: [],
      playmatId: 'default',
      sleeveId: 'default',
      bio: String(bio ?? '').trim().slice(0, 120),
      arenaPoints: Math.max(0, Number(arenaPoints) || 0),
      linkedWallet: null,
      createdAt: new Date(createdAtMs).toISOString(),
    };
    this.accounts.set(accountId, acct);
    this.mintedCoinsTotal += startingCoins;
    return structuredClone(acct);
  }

  grantCard({
    ownerId,
    templateId,
    printingId,
    xp = 0,
    appearances = 0,
    wins = 0,
    origin = 'campaign-reward',
    inActiveDeck = false,
    locked = false,
    forTrade = false,
    archived = false,
  }) {
    const acct = this._requireAccount(ownerId);
    getCard(templateId);
    if (locked && forTrade) {
      throw new MarketError('INVALID_TAG', 'A card cannot be both locked and marked for trade.');
    }
    const print = getPrintForCard(templateId, printingId ?? defaultPrintId(templateId));
    const boundedXp = Math.max(0, Math.min(MAX_CARD_XP, Number(xp) || 0));
    const lifetimeXp = Math.max(boundedXp, Math.max(0, Number(xp) || 0));
    const level = getInstanceLevel(boundedXp);
    const assetId = `ms-asset-${String(++this.assetSerial).padStart(6, '0')}`;
    const at = this._nowIso();
    const initialRibbons = [];
    if (level >= 5) initialRibbons.push('lv5-perfected', 'orig-master');
    if (wins >= 10) initialRibbons.push('veteran-10');
    if (wins >= 50) initialRibbons.push('legend-50');
    const asset = {
      assetId,
      templateId,
      printingId: print.id,
      treatment: print.treatment,
      rarity: CARD_RARITIES[templateId] ?? 'common',
      ownerId,
      originalOwnerId: ownerId,
      originalOwnerHandle: acct.handle,
      birthPlatform: acct.platform,
      temperament: deterministicTemperament(assetId, templateId),
      custody: 'owned', // 'owned' | 'listed' | 'escrowed' | 'in_match' | 'sealed'
      xp: boundedXp,
      lifetimeXp,
      level,
      appearances: Math.max(wins, appearances),
      wins,
      clutchWins: 0,
      ribbons: mergeRibbons([], initialRibbons),
      epithet: '',
      tradeCount: 0,
      ownerHistory: [],
      bond: INITIAL_OWNER_BOND,
      origin,
      locked: Boolean(locked),
      forTrade: Boolean(forTrade),
      archived: Boolean(archived),
      tradeLockUntil: null,
      revision: 1,
      createdAt: at,
      stateDigest: '',
      provenance: [
        {
          type: 'earned',
          toHandle: acct.handle,
          platform: acct.platform,
          origin,
          xp: boundedXp,
          level,
          at,
        },
      ],
    };
    asset.stateDigest = computeCardStateDigest(asset);
    this.assets.set(assetId, asset);
    if (inActiveDeck) acct.activeDeckAssetIds.push(assetId);
    return structuredClone(asset);
  }

  /** Decision 4 (c): whether today's claim (UTC) is taken, and when the next one opens. */
  getDailyClaimStatus(actorId) {
    this._requireAccount(actorId);
    const now = this._nowIso();
    const claimDay = utcClaimDay(now);
    const claim = this.dailyClaims.get(`${actorId}|${claimDay}`) ?? null;
    return {
      claimDay,
      claimedToday: Boolean(claim),
      nextClaimAt: claim ? nextUtcMidnightIso(now) : now,
      coins: this.dailyClaimCoins,
      cardsPerClaim: this.dailyClaimCards,
      cardPool: [...this.dailyClaimPool],
    };
  }

  /**
   * Decision 4 (c): once per UTC day, DAILY_CLAIM_COINS earned coins and DAILY_CLAIM_CARD_COUNT base-printing
   * cards of distinct characters from DAILY_CLAIM_CARD_POOL (or the simulation settings passed to the
   * constructor), picked by pickDailyClaimTemplates. The cards land outside the active deck, so they trade under
   * the normal rules (account age, cooldown, locks). Mirrors PostgresMarketEngine.claimDaily.
   */
  claimDaily({ actorId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'claimDaily' }, () => {
      const acct = this._requireAccount(actorId);
      const now = this._nowIso();
      const claimDay = utcClaimDay(now);
      const key = `${actorId}|${claimDay}`;
      if (this.dailyClaims.has(key)) throw dailyClaimTakenError(now);
      const cards = pickDailyClaimTemplates(actorId, claimDay, this.dailyClaimPool, this.dailyClaimCards).map(templateId => {
        const card = this.grantCard({
          ownerId: actorId,
          templateId,
          printingId: defaultPrintId(templateId),
          origin: DAILY_CLAIM_ORIGIN,
        });
        return { assetId: card.assetId, templateId: card.templateId, printingId: card.printingId, treatment: card.treatment };
      });
      acct.coins += this.dailyClaimCoins;
      this.mintedCoinsTotal += this.dailyClaimCoins;
      const claim = {
        claimDay,
        coins: this.dailyClaimCoins,
        accountCoins: acct.coins,
        cards,
        nextClaimAt: nextUtcMidnightIso(now),
      };
      this.dailyClaims.set(key, { ...claim, accountId: actorId, at: now });
      return claim;
    });
  }

  /** Settles an authoritative per-card battle result: applies Pokémon 1.5x Traded XP boost, monotonic lifetimeXp/ribbons, and holder Bond. */
  recordCardBattle({
    actorId,
    assetId,
    mode = 'expedition',
    won = true,
    roundsWonByCard = 1,
    clutchWin = false,
    fireMountainClear = false,
    idempotencyKey,
  }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'recordCardBattle', assetId, mode, won: Boolean(won), roundsWonByCard, clutchWin: Boolean(clutchWin), fireMountainClear: Boolean(fireMountainClear) },
      () => {
        const acct = this._requireAccount(actorId);
        const asset = this.assets.get(assetId);
        if (!asset || asset.ownerId !== actorId) {
          throw new MarketError('ASSET_NOT_OWNED', `Account ${actorId} does not own ${assetId}.`, 403);
        }
        if (asset.custody !== 'owned') {
          throw new MarketError('ASSET_UNAVAILABLE', `Cannot record battle while card is ${asset.custody}.`, 409);
        }
        const isTradedCard = asset.ownerId !== asset.originalOwnerId;
        const xpBreakdown = computeCardBattleXp({ mode, won: Boolean(won), roundsWonByCard, clutchWin: Boolean(clutchWin), isTradedCard });
        const previousLevel = asset.level;
        const prevRibbons = new Set(asset.ribbons);

        asset.appearances += 1;
        if (won) {
          asset.wins += 1;
          if (clutchWin) asset.clutchWins = (asset.clutchWins || 0) + 1;
        }
        asset.lifetimeXp = Math.max(asset.lifetimeXp ?? asset.xp, asset.xp) + xpBreakdown.gainedXp;
        asset.xp = Math.min(MAX_CARD_XP, asset.xp + xpBreakdown.gainedXp);
        asset.level = getInstanceLevel(asset.xp);
        asset.bond = Math.min(MAX_CARD_BOND, (asset.bond ?? INITIAL_OWNER_BOND) + (won ? 6 : 3));

        const earned = [];
        if (asset.level >= 5) {
          earned.push('lv5-perfected');
          if (!isTradedCard) earned.push('orig-master');
        }
        if (asset.wins >= 10) earned.push('veteran-10');
        if (asset.wins >= 50) earned.push('legend-50');
        if (won && clutchWin) earned.push('clutch-hero');
        if (won && fireMountainClear) earned.push('fire-mountain-victor');
        asset.ribbons = mergeRibbons(asset.ribbons, earned);
        const newRibbons = asset.ribbons.filter(r => !prevRibbons.has(r));

        asset.revision += 1;
        asset.stateDigest = computeCardStateDigest(asset);
        acct.completedMatches += 1;

        return {
          asset: structuredClone(asset),
          xpBreakdown,
          isTradedCard,
          previousLevel,
          newLevel: asset.level,
          leveledUp: asset.level > previousLevel,
          masteryRank: getMasteryRank(asset.lifetimeXp),
          newRibbons,
        };
      },
    );
  }

  /** Full Pokémon-grade Card Passport (同行記) partitioning Birth DNA, Living History, and Holder-Scoped state. */
  getCardPassport(assetId, { viewerClearedChapters = 5 } = {}) {
    const asset = this.assets.get(assetId);
    if (!asset) throw new MarketError('UNKNOWN_ASSET', `Unknown card asset: ${assetId}`, 404);
    const holder = this.accounts.get(asset.ownerId);
    const isTradedCard = asset.ownerId !== asset.originalOwnerId;
    const digest = computeCardStateDigest(asset);
    return {
      assetId: asset.assetId,
      templateId: asset.templateId,
      printingId: asset.printingId,
      treatment: asset.treatment,
      birthDna: {
        originalOwnerId: asset.originalOwnerId,
        originalOwnerHandle: asset.originalOwnerHandle,
        birthPlatform: asset.birthPlatform,
        origin: asset.origin,
        temperament: asset.temperament,
        createdAt: asset.createdAt,
      },
      livingHistory: {
        xp: asset.xp,
        lifetimeXp: asset.lifetimeXp ?? asset.xp,
        level: asset.level,
        masteryRank: getMasteryRank(asset.lifetimeXp ?? asset.xp),
        appearances: asset.appearances,
        wins: asset.wins,
        clutchWins: asset.clutchWins ?? 0,
        ribbons: (asset.ribbons || []).map(id => CARD_RIBBONS[id] || { id, name: id, icon: '✦', desc: '' }),
        epithet: asset.epithet || '',
        tradeCount: asset.tradeCount ?? 0,
        ownerHistory: structuredClone(asset.ownerHistory || []),
      },
      holderState: {
        ownerId: asset.ownerId,
        ownerHandle: holder?.handle ?? asset.ownerId,
        ownerPlatform: holder?.platform ?? 'web',
        custody: asset.custody,
        bond: asset.bond ?? INITIAL_OWNER_BOND,
        isTradedCard,
        xpMultiplier: isTradedCard ? TRADED_XP_MULTIPLIER : 1.0,
        effectiveExpeditionLevel: computeEffectiveExpeditionLevel(asset.level, viewerClearedChapters),
        locked: asset.locked,
        forTrade: asset.forTrade,
        archived: asset.archived,
        tradeLockUntil: asset.tradeLockUntil,
      },
      stateDigest: digest,
      digestValid: digest === asset.stateDigest,
      provenance: structuredClone(asset.provenance),
    };
  }

  setActiveDeck({ actorId, assetIds }) {
    const acct = this._requireAccount(actorId);
    for (const id of assetIds) {
      const a = this.assets.get(id);
      if (!a || a.ownerId !== actorId || a.custody !== 'owned') {
        throw new MarketError('ASSET_UNAVAILABLE', `Cannot slot ${id} into active deck.`, 409);
      }
    }
    acct.activeDeckAssetIds = [...assetIds];
    return [...acct.activeDeckAssetIds];
  }

  /** Expire stale listings, barters, friend codes, and want orders cleanly, refunding escrow. */
  sweepExpired() {
    const now = this._nowMs();
    let expiredCount = 0;

    for (const listing of this.listings.values()) {
      if (listing.status === 'open' && Date.parse(listing.expiresAt) <= now) {
        listing.status = 'expired';
        const asset = this.assets.get(listing.assetId);
        if (asset && asset.custody === 'listed') asset.custody = 'owned';
        this._refundBartersForListing(listing.listingId, 'expired');
        expiredCount += 1;
      }
    }
    for (const offer of this.barters.values()) {
      if (offer.status === 'open' && Date.parse(offer.expiresAt) <= now) {
        this._releaseBarterEscrow(offer, 'expired');
        expiredCount += 1;
      }
    }
    for (const fc of this.friendCodes.values()) {
      if (fc.status === 'open' && Date.parse(fc.expiresAt) <= now) {
        this._releaseFriendCodeEscrow(fc, 'expired');
        expiredCount += 1;
      }
    }
    for (const want of this.wants.values()) {
      if (want.status === 'open' && Date.parse(want.expiresAt) <= now) {
        want.status = 'expired';
        const seeker = this.accounts.get(want.seekerId);
        if (seeker) seeker.coins += want.offerCoins;
        this.escrowedCoinsTotal -= want.offerCoins;
        expiredCount += 1;
      }
    }
    return expiredCount;
  }

  /** 1. Fixed-Price Stall: post a specific trained copy for earned coins. */
  createListing({ actorId, assetId, priceCoins, platform = null, durationHours = 72, note = '', idempotencyKey }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'createListing', assetId, priceCoins, platform, durationHours, note },
      () => {
        const seller = this._requireAccount(actorId);
        this._assertCanTradeAccount(seller);
        const effectivePlatform = platform && PLATFORMS.includes(platform) ? platform : seller.platform;
        if (!Number.isInteger(priceCoins) || priceCoins < MIN_LISTING_PRICE || priceCoins > MAX_LISTING_PRICE) {
          throw new MarketError(
            'INVALID_PRICE',
            `Price must be an integer between ${MIN_LISTING_PRICE} and ${MAX_LISTING_PRICE} earned coins.`,
          );
        }
        if (![24, 72, 168].includes(durationHours)) {
          throw new MarketError('INVALID_DURATION', 'Duration must be 24, 72, or 168 hours.');
        }
        const asset = this._assertTradableAsset(seller, assetId);
        const { feeCoins, netCoins } = calculateMarketFee(priceCoins, this.feeBps);
        const listingId = `ms-trade-${String(++this.listingSerial).padStart(6, '0')}`;
        const createdAt = this._nowIso();
        const expiresAt = new Date(this._nowMs() + durationHours * 3600 * 1000).toISOString();

        asset.custody = 'listed';
        asset.revision += 1;

        const listing = {
          listingId,
          assetId,
          sellerId: actorId,
          sellerHandle: seller.handle,
          sellerPlatform: effectivePlatform,
          buyerId: null,
          buyerPlatform: null,
          priceCoins,
          feeCoins,
          sellerNetCoins: netCoins,
          note: String(note ?? '').trim().slice(0, 80),
          status: 'open',
          createdAt,
          expiresAt,
          filledAt: null,
        };
        this.listings.set(listingId, listing);
        this._triggerMatchingAlerts(listing, asset);
        return structuredClone(listing);
      },
    );
  }

  cancelListing({ actorId, listingId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'cancelListing', listingId }, () => {
      const listing = this.listings.get(listingId);
      if (!listing) throw new MarketError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
      if (listing.sellerId !== actorId) throw new MarketError('FORBIDDEN', 'Only the seller may cancel.', 403);
      if (listing.status !== 'open') throw new MarketError('LISTING_NOT_OPEN', `Listing is ${listing.status}.`, 409);

      listing.status = 'cancelled';
      const asset = this.assets.get(listing.assetId);
      if (asset) {
        asset.custody = 'owned';
        asset.revision += 1;
      }
      this._refundBartersForListing(listingId, 'declined');
      return structuredClone(listing);
    });
  }

  buyListing({ actorId, listingId, buyerPlatform, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'buyListing', listingId }, () => {
      this.sweepExpired();
      const buyer = this._requireAccount(actorId);
      this._assertCanTradeAccount(buyer);
      const listing = this.listings.get(listingId);
      if (!listing) throw new MarketError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
      if (listing.status !== 'open') throw new MarketError('LISTING_NOT_OPEN', `Listing is ${listing.status}.`, 409);
      if (listing.sellerId === actorId) {
        throw new MarketError('SELF_TRADE_FORBIDDEN', 'Self-trading is forbidden.', 403);
      }
      if (buyer.coins < listing.priceCoins) {
        throw new MarketError('INSUFFICIENT_COINS', 'Not enough earned coins.', 409);
      }

      const seller = this._requireAccount(listing.sellerId);
      const asset = this.assets.get(listing.assetId);
      const platform = buyerPlatform ?? buyer.platform;
      const at = this._nowIso();
      const washFlag = this._detectReciprocalWash(listing.sellerId, actorId);

      buyer.coins -= listing.priceCoins;
      seller.coins += listing.sellerNetCoins;
      this.burnedCoinsTotal += listing.feeCoins;

      asset.ownerId = actorId;
      asset.custody = 'owned';
      asset.revision += 1;
      this._applyTradeLock(asset);
      this._onAssetTransferred(asset, seller.accountId, actorId, {
        tradeKind: 'stall',
        fromPlatform: listing.sellerPlatform,
        toPlatform: platform,
        at,
      });
      asset.provenance.push({
        type: 'stall-sale',
        listingId,
        fromHandle: seller.handle,
        toHandle: buyer.handle,
        platformPair: `${listing.sellerPlatform}->${platform}`,
        priceCoins: listing.priceCoins,
        feeBurned: listing.feeCoins,
        xp: asset.xp,
        level: asset.level,
        at,
      });

      listing.status = 'filled';
      listing.buyerId = actorId;
      listing.buyerPlatform = platform;
      listing.filledAt = at;

      this._refundBartersForListing(listingId, 'declined');

      const record = {
        tradeId: `ms-hist-${String(++this.tradeSerial).padStart(6, '0')}`,
        kind: 'stall',
        listingId,
        assetId: asset.assetId,
        templateId: asset.templateId,
        printingId: asset.printingId,
        treatment: asset.treatment,
        level: asset.level,
        xp: asset.xp,
        sellerId: seller.accountId,
        buyerId: buyer.accountId,
        platformPair: `${listing.sellerPlatform}->${platform}`,
        priceCoins: listing.priceCoins,
        feeBurned: listing.feeCoins,
        washFlag,
        at,
      };
      this._recordTrade(record);
      this._emitEvent({
        recipientId: seller.accountId,
        actorId: buyer.accountId,
        eventType: 'stall_sold',
        listingId,
        assetId: asset.assetId,
        title: `${getCard(asset.templateId).name} 售出！實得 ${listing.sellerNetCoins} 靈幣（${listing.sellerPlatform}->${platform}）`,
        payload: {
          priceCoins: listing.priceCoins,
          feeBurned: listing.feeCoins,
          sellerNetCoins: listing.sellerNetCoins,
          buyerHandle: buyer.handle,
          platformPair: record.platformPair,
        },
      });
      return structuredClone(record);
    });
  }

  /** 2a. Direct Barter Proposal on an open stall: offer 1-3 cards (+ optional coin sweetener). */
  proposeBarterOnListing({
    actorId,
    listingId,
    offeredAssetIds,
    offeredCoins = 0,
    note = '',
    durationHours = 48,
    idempotencyKey,
  }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'proposeBarterOnListing', listingId, offeredAssetIds, offeredCoins, note },
      () => {
        this.sweepExpired();
        const proposer = this._requireAccount(actorId);
        this._assertCanTradeAccount(proposer);
        const listing = this.listings.get(listingId);
        if (!listing) throw new MarketError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
        if (listing.status !== 'open') throw new MarketError('LISTING_NOT_OPEN', `Listing is ${listing.status}.`, 409);
        if (listing.sellerId === actorId) {
          throw new MarketError('SELF_TRADE_FORBIDDEN', 'Cannot barter with your own listing.', 403);
        }
        if (!Array.isArray(offeredAssetIds) || offeredAssetIds.length < 1 || offeredAssetIds.length > MAX_BARTER_CARDS) {
          throw new MarketError('INVALID_OFFER', `Barter offer requires 1 to ${MAX_BARTER_CARDS} cards.`);
        }
        if (new Set(offeredAssetIds).size !== offeredAssetIds.length) {
          throw new MarketError('DUPLICATE_OFFER_ASSET', 'Offered cards must be distinct copies.');
        }
        if (!Number.isInteger(offeredCoins) || offeredCoins < 0 || offeredCoins > MAX_LISTING_PRICE) {
          throw new MarketError('INVALID_PRICE', 'Optional coin sweetener must be a non-negative integer.');
        }
        if (proposer.coins < offeredCoins) {
          throw new MarketError('INSUFFICIENT_COINS', 'Not enough earned coins for sweetener escrow.', 409);
        }

        const assets = offeredAssetIds.map(id => this._assertTradableAsset(proposer, id));
        for (const a of assets) {
          a.custody = 'escrowed';
          a.revision += 1;
        }
        proposer.coins -= offeredCoins;
        this.escrowedCoinsTotal += offeredCoins;

        const { feeCoins, netCoins } = calculateMarketFee(offeredCoins, this.feeBps);
        const barterId = `ms-barter-${String(++this.barterSerial).padStart(6, '0')}`;
        const offer = {
          barterId,
          listingId,
          targetAssetId: listing.assetId,
          sellerId: listing.sellerId,
          sellerHandle: listing.sellerHandle,
          sellerPlatform: listing.sellerPlatform,
          proposerId: actorId,
          proposerHandle: proposer.handle,
          proposerPlatform: proposer.platform,
          offeredAssetIds: [...offeredAssetIds],
          offeredCoins,
          feeCoins, // 0 when offeredCoins === 0!
          sellerNetCoins: netCoins,
          note: String(note ?? '').trim().slice(0, 80),
          status: 'open',
          createdAt: this._nowIso(),
          expiresAt: new Date(this._nowMs() + durationHours * 3600 * 1000).toISOString(),
        };
        this.barters.set(barterId, offer);
        const targetAsset = this.assets.get(listing.assetId);
        this._emitEvent({
          recipientId: listing.sellerId,
          actorId,
          eventType: 'barter_received',
          listingId,
          barterId,
          assetId: listing.assetId,
          title: `收到 ${proposer.handle}（${proposer.platform}）對 ${getCard(targetAsset.templateId).name} 的以契易契提案`,
          payload: {
            proposerHandle: proposer.handle,
            proposerPlatform: proposer.platform,
            offeredCount: offeredAssetIds.length,
            offeredCoins,
          },
        });
        return structuredClone(offer);
      },
    );
  }

  _releaseBarterEscrow(offer, nextStatus) {
    if (offer.status !== 'open') return;
    offer.status = nextStatus;
    const proposer = this.accounts.get(offer.proposerId);
    if (proposer && offer.offeredCoins > 0) {
      proposer.coins += offer.offeredCoins;
      this.escrowedCoinsTotal -= offer.offeredCoins;
    }
    for (const id of offer.offeredAssetIds) {
      const a = this.assets.get(id);
      if (a && a.custody === 'escrowed') {
        a.custody = 'owned';
        a.revision += 1;
      }
    }
  }

  _refundBartersForListing(listingId, status, exceptBarterId = null) {
    for (const offer of this.barters.values()) {
      if (offer.listingId === listingId && offer.status === 'open' && offer.barterId !== exceptBarterId) {
        this._releaseBarterEscrow(offer, status);
      }
    }
  }

  acceptBarter({ actorId, barterId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'acceptBarter', barterId }, () => {
      this.sweepExpired();
      this._assertCanTradeAccount(this._requireAccount(actorId));
      const offer = this.barters.get(barterId);
      if (!offer) throw new MarketError('UNKNOWN_BARTER', `Unknown barter offer ${barterId}`, 404);
      if (offer.sellerId !== actorId) throw new MarketError('FORBIDDEN', 'Only the listing seller can accept.', 403);
      if (offer.status !== 'open') throw new MarketError('BARTER_NOT_OPEN', `Barter offer is ${offer.status}.`, 409);

      const listing = this.listings.get(offer.listingId);
      if (!listing || listing.status !== 'open') {
        this._releaseBarterEscrow(offer, 'declined');
        throw new MarketError('LISTING_NOT_OPEN', 'Target listing is no longer open.', 409);
      }

      const seller = this._requireAccount(offer.sellerId);
      const proposer = this._requireAccount(offer.proposerId);
      const targetAsset = this.assets.get(offer.targetAssetId);
      const offeredAssets = offer.offeredAssetIds.map(id => this.assets.get(id));
      const at = this._nowIso();
      const washFlag = this._detectReciprocalWash(offer.sellerId, offer.proposerId);

      // Atomic release of escrowed coins (0% fee on pure card swap; 5% only on coin sweetener).
      if (offer.offeredCoins > 0) {
        this.escrowedCoinsTotal -= offer.offeredCoins;
        seller.coins += offer.sellerNetCoins;
        this.burnedCoinsTotal += offer.feeCoins;
      }

      // Transfer target card -> proposer.
      targetAsset.ownerId = proposer.accountId;
      targetAsset.custody = 'owned';
      targetAsset.revision += 1;
      this._applyTradeLock(targetAsset);
      this._onAssetTransferred(targetAsset, seller.accountId, proposer.accountId, {
        tradeKind: 'barter',
        fromPlatform: seller.platform,
        toPlatform: proposer.platform,
        at,
      });
      targetAsset.provenance.push({
        type: 'barter-swap',
        barterId,
        fromHandle: seller.handle,
        toHandle: proposer.handle,
        platformPair: `${seller.platform}<->${proposer.platform}`,
        swappedFor: offeredAssets.map(a => a.templateId),
        sweetenerCoins: offer.offeredCoins,
        xp: targetAsset.xp,
        level: targetAsset.level,
        at,
      });

      // Transfer offered cards -> seller.
      for (const a of offeredAssets) {
        a.ownerId = seller.accountId;
        a.custody = 'owned';
        a.revision += 1;
        this._applyTradeLock(a);
        this._onAssetTransferred(a, proposer.accountId, seller.accountId, {
          tradeKind: 'barter',
          fromPlatform: proposer.platform,
          toPlatform: seller.platform,
          at,
        });
        a.provenance.push({
          type: 'barter-swap',
          barterId,
          fromHandle: proposer.handle,
          toHandle: seller.handle,
          platformPair: `${proposer.platform}<->${seller.platform}`,
          swappedFor: [targetAsset.templateId],
          xp: a.xp,
          level: a.level,
          at,
        });
      }

      offer.status = 'accepted';
      listing.status = 'filled';
      listing.buyerId = proposer.accountId;
      listing.buyerPlatform = proposer.platform;
      listing.filledAt = at;

      this._refundBartersForListing(listing.listingId, 'declined', barterId);

      const record = {
        tradeId: `ms-hist-${String(++this.tradeSerial).padStart(6, '0')}`,
        kind: 'barter',
        barterId,
        listingId: listing.listingId,
        assetId: targetAsset.assetId,
        offeredAssetIds: [...offer.offeredAssetIds],
        templateId: targetAsset.templateId,
        printingId: targetAsset.printingId,
        treatment: targetAsset.treatment,
        level: targetAsset.level,
        xp: targetAsset.xp,
        sellerId: seller.accountId,
        buyerId: proposer.accountId,
        platformPair: `${seller.platform}<->${proposer.platform}`,
        priceCoins: offer.offeredCoins,
        feeBurned: offer.feeCoins,
        washFlag,
        at,
      };
      this._recordTrade(record);
      this._emitEvent({
        recipientId: proposer.accountId,
        actorId: seller.accountId,
        eventType: 'barter_accepted',
        listingId: listing.listingId,
        barterId,
        assetId: targetAsset.assetId,
        title: `以契易契成交！已換得 ${getCard(targetAsset.templateId).name} Lv.${targetAsset.level}（${record.platformPair}）`,
        payload: { sellerHandle: seller.handle, platformPair: record.platformPair, priceCoins: offer.offeredCoins },
      });
      return structuredClone(record);
    });
  }

  declineBarter({ actorId, barterId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'declineBarter', barterId }, () => {
      const offer = this.barters.get(barterId);
      if (!offer) throw new MarketError('UNKNOWN_BARTER', `Unknown barter offer ${barterId}`, 404);
      if (offer.sellerId !== actorId) throw new MarketError('FORBIDDEN', 'Only the seller can decline.', 403);
      if (offer.status !== 'open') throw new MarketError('BARTER_NOT_OPEN', `Barter offer is ${offer.status}.`, 409);
      this._releaseBarterEscrow(offer, 'declined');
      this._emitEvent({
        recipientId: offer.proposerId,
        actorId,
        eventType: 'barter_declined',
        listingId: offer.listingId,
        barterId,
        assetId: offer.targetAssetId,
        title: `你的以契易契提案已被婉拒，託管卡牌與 ${offer.offeredCoins} 靈幣已全額退還`,
        payload: { refundedCoins: offer.offeredCoins, refundedAssetIds: offer.offeredAssetIds },
      });
      return structuredClone(offer);
    });
  }

  withdrawBarter({ actorId, barterId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'withdrawBarter', barterId }, () => {
      const offer = this.barters.get(barterId);
      if (!offer) throw new MarketError('UNKNOWN_BARTER', `Unknown barter offer ${barterId}`, 404);
      if (offer.proposerId !== actorId) throw new MarketError('FORBIDDEN', 'Only the proposer can withdraw.', 403);
      if (offer.status !== 'open') throw new MarketError('BARTER_NOT_OPEN', `Barter offer is ${offer.status}.`, 409);
      this._releaseBarterEscrow(offer, 'withdrawn');
      return structuredClone(offer);
    });
  }

  /** 2b. Cross-Platform Friend Trade Code (契書暗號): lock 1-3 cards, share MS-XXXX-XXXX across iOS/Android/Steam/Web. */
  createFriendTradeCode({
    actorId,
    offeredAssetIds,
    wantTemplateId = null,
    wantMinLevel = 1,
    note = '',
    durationHours = 24,
    idempotencyKey,
  }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'createFriendTradeCode', offeredAssetIds, wantTemplateId, wantMinLevel, note },
      () => {
        const creator = this._requireAccount(actorId);
        this._assertCanTradeAccount(creator);
        if (!Array.isArray(offeredAssetIds) || offeredAssetIds.length < 1 || offeredAssetIds.length > MAX_BARTER_CARDS) {
          throw new MarketError('INVALID_OFFER', `Friend trade requires 1 to ${MAX_BARTER_CARDS} offered cards.`);
        }
        if (new Set(offeredAssetIds).size !== offeredAssetIds.length) {
          throw new MarketError('DUPLICATE_OFFER_ASSET', 'Offered cards must be distinct.');
        }
        if (wantTemplateId) getCard(wantTemplateId);
        if (!Number.isInteger(wantMinLevel) || wantMinLevel < 1 || wantMinLevel > 5) {
          throw new MarketError('INVALID_LEVEL', 'wantMinLevel must be 1..5.');
        }
        const assets = offeredAssetIds.map(id => this._assertTradableAsset(creator, id));
        for (const a of assets) {
          a.custody = 'escrowed';
          a.revision += 1;
        }
        const code = formatFriendCode(++this.friendCodeSerial);
        const record = {
          code,
          creatorId: actorId,
          creatorHandle: creator.handle,
          creatorPlatform: creator.platform,
          offeredAssetIds: [...offeredAssetIds],
          wantTemplateId,
          wantMinLevel,
          note: String(note ?? '').trim().slice(0, 80),
          status: 'open',
          createdAt: this._nowIso(),
          expiresAt: new Date(this._nowMs() + durationHours * 3600 * 1000).toISOString(),
        };
        this.friendCodes.set(code, record);
        return structuredClone(record);
      },
    );
  }

  _releaseFriendCodeEscrow(fc, nextStatus) {
    if (fc.status !== 'open') return;
    fc.status = nextStatus;
    for (const id of fc.offeredAssetIds) {
      const a = this.assets.get(id);
      if (a && a.custody === 'escrowed') {
        a.custody = 'owned';
        a.revision += 1;
      }
    }
  }

  cancelFriendTradeCode({ actorId, code }) {
    const fc = this.friendCodes.get(String(code ?? '').trim().toUpperCase());
    if (!fc) throw new MarketError('UNKNOWN_CODE', 'Friend trade code not found.', 404);
    if (fc.creatorId !== actorId) throw new MarketError('FORBIDDEN', 'Only the code creator may cancel.', 403);
    if (fc.status !== 'open') throw new MarketError('CODE_NOT_OPEN', `Trade code is ${fc.status}.`, 409);
    this._releaseFriendCodeEscrow(fc, 'cancelled');
    return structuredClone(fc);
  }

  redeemFriendTradeCode({ actorId, code, counterAssetIds, idempotencyKey }) {
    const normalized = String(code ?? '').trim().toUpperCase();
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'redeemFriendTradeCode', code: normalized, counterAssetIds },
      () => {
        this.sweepExpired();
        const redeemer = this._requireAccount(actorId);
        this._assertCanTradeAccount(redeemer);
        const fc = this.friendCodes.get(normalized);
        if (!fc) throw new MarketError('UNKNOWN_CODE', `Friend trade code ${normalized} not found.`, 404);
        if (fc.status !== 'open') throw new MarketError('CODE_NOT_OPEN', `Trade code is ${fc.status}.`, 409);
        if (fc.creatorId === actorId) {
          throw new MarketError('SELF_TRADE_FORBIDDEN', 'Cannot redeem your own friend trade code.', 403);
        }
        if (!Array.isArray(counterAssetIds) || counterAssetIds.length < 1 || counterAssetIds.length > MAX_BARTER_CARDS) {
          throw new MarketError('INVALID_OFFER', `Provide 1 to ${MAX_BARTER_CARDS} cards to complete the swap.`);
        }
        if (new Set(counterAssetIds).size !== counterAssetIds.length) {
          throw new MarketError('DUPLICATE_OFFER_ASSET', 'Counter cards must be distinct.');
        }

        const creator = this._requireAccount(fc.creatorId);
        const counterAssets = counterAssetIds.map(id => this._assertTradableAsset(redeemer, id));
        if (fc.wantTemplateId) {
          const matched = counterAssets.some(
            a => a.templateId === fc.wantTemplateId && a.level >= fc.wantMinLevel,
          );
          if (!matched) {
            throw new MarketError(
              'WANT_CRITERIA_UNMET',
              `Code requires ${getCard(fc.wantTemplateId).name} Lv.${fc.wantMinLevel}+.`,
              400,
            );
          }
        }
        const offeredAssets = fc.offeredAssetIds.map(id => this.assets.get(id));
        const at = this._nowIso();

        for (const a of offeredAssets) {
          a.ownerId = redeemer.accountId;
          a.custody = 'owned';
          a.revision += 1;
          this._applyTradeLock(a);
          this._onAssetTransferred(a, creator.accountId, redeemer.accountId, {
            tradeKind: 'friend-code',
            fromPlatform: creator.platform,
            toPlatform: redeemer.platform,
            at,
          });
          a.provenance.push({
            type: 'friend-code-swap',
            code: normalized,
            fromHandle: creator.handle,
            toHandle: redeemer.handle,
            platformPair: `${creator.platform}<->${redeemer.platform}`,
            xp: a.xp,
            level: a.level,
            at,
          });
        }
        for (const a of counterAssets) {
          a.ownerId = creator.accountId;
          a.custody = 'owned';
          a.revision += 1;
          this._applyTradeLock(a);
          this._onAssetTransferred(a, redeemer.accountId, creator.accountId, {
            tradeKind: 'friend-code',
            fromPlatform: redeemer.platform,
            toPlatform: creator.platform,
            at,
          });
          a.provenance.push({
            type: 'friend-code-swap',
            code: normalized,
            fromHandle: redeemer.handle,
            toHandle: creator.handle,
            platformPair: `${redeemer.platform}<->${creator.platform}`,
            xp: a.xp,
            level: a.level,
            at,
          });
        }

        fc.status = 'filled';
        fc.redeemerId = redeemer.accountId;
        fc.redeemerPlatform = redeemer.platform;
        fc.filledAt = at;

        const record = {
          tradeId: `ms-hist-${String(++this.tradeSerial).padStart(6, '0')}`,
          kind: 'friend-code',
          code: normalized,
          offeredAssetIds: [...fc.offeredAssetIds],
          counterAssetIds: [...counterAssetIds],
          sellerId: creator.accountId,
          buyerId: redeemer.accountId,
          platformPair: `${creator.platform}<->${redeemer.platform}`,
          priceCoins: 0,
          feeBurned: 0,
          washFlag: false,
          at,
        };
        this._recordTrade(record);
        this._emitEvent({
          recipientId: creator.accountId,
          actorId: redeemer.accountId,
          eventType: 'friend_code_redeemed',
          friendCode: normalized,
          assetId: fc.offeredAssetIds[0],
          title: `契書暗號 ${normalized} 已由 ${redeemer.handle}（${redeemer.platform}）0% 契稅完成互換`,
          payload: { redeemerHandle: redeemer.handle, platformPair: record.platformPair },
        });
        return structuredClone(record);
      },
    );
  }

  /** 3. Escrowed Want Board (求購懸賞): post a funded earned-coin buy order for a card spec. */
  postWantOrder({
    actorId,
    templateId,
    printingId = null,
    treatment = null,
    minLevel = 1,
    offerCoins,
    durationHours = 72,
    note = '',
    idempotencyKey,
  }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'postWantOrder', templateId, printingId, treatment, minLevel, offerCoins, note },
      () => {
        const seeker = this._requireAccount(actorId);
        this._assertCanTradeAccount(seeker);
        getCard(templateId);
        if (printingId) getPrintForCard(templateId, printingId);
        if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 5) {
          throw new MarketError('INVALID_LEVEL', 'minLevel must be 1..5.');
        }
        if (!Number.isInteger(offerCoins) || offerCoins < MIN_LISTING_PRICE || offerCoins > MAX_LISTING_PRICE) {
          throw new MarketError(
            'INVALID_PRICE',
            `Want bounty must be ${MIN_LISTING_PRICE}..${MAX_LISTING_PRICE} earned coins.`,
          );
        }
        if (seeker.coins < offerCoins) {
          throw new MarketError('INSUFFICIENT_COINS', 'Not enough earned coins to escrow bounty.', 409);
        }

        seeker.coins -= offerCoins;
        this.escrowedCoinsTotal += offerCoins;
        const { feeCoins, netCoins } = calculateMarketFee(offerCoins, this.feeBps);
        const wantOrderId = `ms-want-${String(++this.wantSerial).padStart(6, '0')}`;
        const order = {
          wantOrderId,
          seekerId: actorId,
          seekerHandle: seeker.handle,
          seekerPlatform: seeker.platform,
          templateId,
          printingId,
          treatment,
          minLevel,
          offerCoins,
          feeCoins,
          sellerNetCoins: netCoins,
          note: String(note ?? '').trim().slice(0, 80),
          status: 'open',
          createdAt: this._nowIso(),
          expiresAt: new Date(this._nowMs() + durationHours * 3600 * 1000).toISOString(),
          filledAt: null,
          fulfilledAssetId: null,
        };
        this.wants.set(wantOrderId, order);
        return structuredClone(order);
      },
    );
  }

  cancelWantOrder({ actorId, wantOrderId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'cancelWantOrder', wantOrderId }, () => {
      const order = this.wants.get(wantOrderId);
      if (!order) throw new MarketError('UNKNOWN_WANT', `Unknown want order ${wantOrderId}`, 404);
      if (order.seekerId !== actorId) throw new MarketError('FORBIDDEN', 'Only the seeker can cancel.', 403);
      if (order.status !== 'open') throw new MarketError('WANT_NOT_OPEN', `Want order is ${order.status}.`, 409);

      order.status = 'cancelled';
      const seeker = this._requireAccount(actorId);
      seeker.coins += order.offerCoins;
      this.escrowedCoinsTotal -= order.offerCoins;
      return structuredClone(order);
    });
  }

  fulfillWantOrder({ actorId, wantOrderId, assetId, sellerPlatform, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'fulfillWantOrder', wantOrderId, assetId }, () => {
      this.sweepExpired();
      const seller = this._requireAccount(actorId);
      this._assertCanTradeAccount(seller);
      const order = this.wants.get(wantOrderId);
      if (!order) throw new MarketError('UNKNOWN_WANT', `Unknown want order ${wantOrderId}`, 404);
      if (order.status !== 'open') throw new MarketError('WANT_NOT_OPEN', `Want order is ${order.status}.`, 409);
      if (order.seekerId === actorId) {
        throw new MarketError('SELF_TRADE_FORBIDDEN', 'Cannot fulfill your own want order.', 403);
      }

      const asset = this._assertTradableAsset(seller, assetId);
      if (asset.templateId !== order.templateId) {
        throw new MarketError('WANT_MISMATCH', 'Card character does not match want order.');
      }
      if (order.printingId && asset.printingId !== order.printingId) {
        throw new MarketError('WANT_MISMATCH', 'Card printing does not match want order.');
      }
      if (order.treatment && asset.treatment !== order.treatment) {
        throw new MarketError('WANT_MISMATCH', 'Card treatment does not match want order.');
      }
      if (asset.level < order.minLevel) {
        throw new MarketError('WANT_MISMATCH', `Want order requires Lv.${order.minLevel}+ (yours is Lv.${asset.level}).`);
      }

      const seeker = this._requireAccount(order.seekerId);
      const platform = sellerPlatform ?? seller.platform;
      const at = this._nowIso();
      const washFlag = this._detectReciprocalWash(actorId, seeker.accountId);

      this.escrowedCoinsTotal -= order.offerCoins;
      seller.coins += order.sellerNetCoins;
      this.burnedCoinsTotal += order.feeCoins;

      asset.ownerId = seeker.accountId;
      asset.custody = 'owned';
      asset.revision += 1;
      this._applyTradeLock(asset);
      this._onAssetTransferred(asset, seller.accountId, seeker.accountId, {
        tradeKind: 'want',
        fromPlatform: platform,
        toPlatform: order.seekerPlatform,
        at,
      });
      asset.provenance.push({
        type: 'want-fulfill',
        wantOrderId,
        fromHandle: seller.handle,
        toHandle: seeker.handle,
        platformPair: `${platform}->${order.seekerPlatform}`,
        priceCoins: order.offerCoins,
        feeBurned: order.feeCoins,
        xp: asset.xp,
        level: asset.level,
        at,
      });

      order.status = 'filled';
      order.fulfilledAssetId = asset.assetId;
      order.filledAt = at;

      const record = {
        tradeId: `ms-hist-${String(++this.tradeSerial).padStart(6, '0')}`,
        kind: 'want',
        wantOrderId,
        assetId: asset.assetId,
        templateId: asset.templateId,
        printingId: asset.printingId,
        treatment: asset.treatment,
        level: asset.level,
        xp: asset.xp,
        sellerId: seller.accountId,
        buyerId: seeker.accountId,
        platformPair: `${platform}->${order.seekerPlatform}`,
        priceCoins: order.offerCoins,
        feeBurned: order.feeCoins,
        washFlag,
        at,
      };
      this._recordTrade(record);
      this._emitEvent({
        recipientId: seeker.accountId,
        actorId: seller.accountId,
        eventType: 'want_fulfilled',
        wantOrderId,
        assetId: asset.assetId,
        title: `求購懸賞成交！收到 ${seller.handle} 交付的 ${getCard(asset.templateId).name} Lv.${asset.level}`,
        payload: { sellerHandle: seller.handle, platformPair: record.platformPair, priceCoins: order.offerCoins },
      });
      return structuredClone(record);
    });
  }

  /** 4. Real-Time Price-Watch Alerts & Notification Inbox. */
  createPriceAlert({
    actorId,
    templateId,
    treatment = null,
    minLevel = 1,
    maxPriceCoins,
    idempotencyKey,
  }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'createPriceAlert', templateId, treatment, minLevel, maxPriceCoins },
      () => {
        this._requireAccount(actorId);
        getCard(templateId);
        if (treatment && !['base', 'aa', 'leader', 'ink', 'treasure'].includes(treatment)) {
          throw new MarketError('INVALID_TREATMENT', `Unknown treatment: ${treatment}`);
        }
        if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 5) {
          throw new MarketError('INVALID_LEVEL', 'minLevel must be an integer 1..5.');
        }
        if (!Number.isInteger(maxPriceCoins) || maxPriceCoins < MIN_LISTING_PRICE || maxPriceCoins > MAX_LISTING_PRICE) {
          throw new MarketError('INVALID_PRICE', `maxPriceCoins must be ${MIN_LISTING_PRICE}..${MAX_LISTING_PRICE}.`);
        }
        const alertId = `ms-alert-${String(++this.alertSerial).padStart(6, '0')}`;
        const alert = {
          alertId,
          accountId: actorId,
          templateId,
          treatment,
          minLevel,
          maxPriceCoins,
          status: 'active',
          triggeredListingId: null,
          triggeredAt: null,
          createdAt: this._nowIso(),
        };
        this.alerts.set(alertId, alert);
        return structuredClone(alert);
      },
    );
  }

  cancelPriceAlert({ actorId, alertId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'cancelPriceAlert', alertId }, () => {
      const alert = this.alerts.get(alertId);
      if (!alert) throw new MarketError('UNKNOWN_ALERT', `Unknown alert ${alertId}`, 404);
      if (alert.accountId !== actorId) throw new MarketError('FORBIDDEN', 'Only the alert owner may cancel.', 403);
      if (alert.status !== 'active') throw new MarketError('ALERT_NOT_ACTIVE', `Alert is ${alert.status}.`, 409);
      alert.status = 'cancelled';
      return structuredClone(alert);
    });
  }

  getPriceAlerts(actorId) {
    this._requireAccount(actorId);
    return [...this.alerts.values()]
      .filter(a => a.accountId === actorId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(a => structuredClone(a));
  }

  getNotifications(actorId, { sinceEventId = 0, unreadOnly = false, limit = 50 } = {}) {
    this._requireAccount(actorId);
    const floor = Number(sinceEventId) || 0;
    const cap = Math.max(1, Math.min(100, Number(limit) || 50));
    const items = this.events
      .filter(
        ev =>
          ev.recipientId === actorId &&
          ev.eventId > floor &&
          (!unreadOnly || ev.readAt === null),
      )
      .slice(-cap)
      .reverse()
      .map(ev => structuredClone(ev));
    const unreadCount = this.getUnreadCount(actorId);
    return { items, unreadCount };
  }

  getUnreadCount(actorId) {
    let count = 0;
    for (const ev of this.events) {
      if (ev.recipientId === actorId && ev.readAt === null) count++;
    }
    return count;
  }

  markNotificationsRead({ actorId, upToEventId = null }) {
    this._requireAccount(actorId);
    const at = this._nowIso();
    const limit = upToEventId == null ? Infinity : Number(upToEventId);
    let updated = 0;
    for (const ev of this.events) {
      if (ev.recipientId === actorId && ev.readAt === null && ev.eventId <= limit) {
        ev.readAt = at;
        updated++;
      }
    }
    return { updated, unreadCount: this.getUnreadCount(actorId) };
  }

  /** 5. Web-Only Collectible Wallet Link & One-Way Seal (Base Sepolia 84532 preview).
   *  Strictly rejected for iOS / Android / Steam personas so native clients never touch Web3. */
  linkWebWallet({ actorId, address }) {
    const acct = this._requireAccount(actorId);
    if (acct.platform !== 'web') {
      throw new MarketError(
        'WEB_ONLY_SEAL_FORBIDDEN',
        'Wallet linking and on-chain sealing are strictly Web-only (forbidden on iOS, Android, and Steam).',
        403,
      );
    }
    const clean = String(address ?? '').trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(clean)) {
      throw new MarketError('INVALID_WALLET', 'Wallet address must be a valid 20-byte 0x hex address.', 400);
    }
    acct.linkedWallet = clean;
    return { accountId: acct.accountId, linkedWallet: clean, chainId: 84532, method: 'siwe-preview' };
  }

  sealAssetToCollectible({
    actorId,
    assetId,
    editionId = 'pilot-sepolia-wukong-v1',
    idempotencyKey,
  }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'sealAsset', assetId, editionId }, () => {
      const acct = this._requireAccount(actorId);
      if (acct.platform !== 'web') {
        throw new MarketError(
          'WEB_ONLY_SEAL_FORBIDDEN',
          'One-way collectible sealing is strictly Web-only (stripped from iOS, Android, and Steam).',
          403,
        );
      }
      if (!acct.linkedWallet) {
        throw new MarketError('WALLET_NOT_LINKED', 'Link a verified SIWE wallet on Web before sealing.', 409);
      }
      const asset = this._assertTradableAsset(acct, assetId);
      const sealNum = ++this.sealSerial;
      const collectibleAssetId = `ms-collectible-${String(sealNum).padStart(6, '0')}`;
      const at = this._nowIso();

      asset.custody = 'sealed';
      asset.revision += 1;
      asset.provenance.push({
        type: 'sealed-to-base-sepolia',
        collectibleAssetId,
        editionId,
        recipientWallet: acct.linkedWallet,
        chainId: 84532,
        toHandle: acct.handle,
        platform: 'web',
        xp: asset.xp,
        level: asset.level,
        at,
      });

      const receipt = {
        collectibleAssetId,
        sourceAssetId: asset.assetId,
        templateId: asset.templateId,
        printingId: asset.printingId,
        editionId,
        chainId: 84532,
        network: 'base-sepolia',
        contract: 'MythsealCardsV1',
        recipientWallet: acct.linkedWallet,
        preservedXp: asset.xp,
        preservedLevel: asset.level,
        exitedMobileAndSteamPools: true,
        sealedAt: at,
      };
      this.sealedCollectibles.set(asset.assetId, receipt);
      this._emitEvent({
        recipientId: acct.accountId,
        actorId: acct.accountId,
        eventType: 'asset_sealed',
        assetId: asset.assetId,
        title: `網頁端封印完成：${getCard(asset.templateId).name} Lv.${asset.level} 已單向封印為 ${collectibleAssetId}（Base Sepolia）`,
        payload: receipt,
      });
      return structuredClone(receipt);
    });
  }

  /** 6. Storage Hygiene (Lock / Trade Binder / Bulk Archive), Public Wishlist, Collector Showcase & Mutual Matchmaking. */
  setAssetTag({ actorId, assetId, locked, forTrade, archived }) {
    const acct = this._requireAccount(actorId);
    const asset = this.assets.get(assetId);
    if (!asset || asset.ownerId !== actorId) {
      throw new MarketError('ASSET_NOT_OWNED', `Account ${actorId} does not own ${assetId}.`, 403);
    }
    if (asset.custody !== 'owned') {
      throw new MarketError('ASSET_UNAVAILABLE', `Cannot change tags while card is ${asset.custody}.`, 409);
    }
    const nextLocked = locked === undefined ? asset.locked : Boolean(locked);
    let nextForTrade = forTrade === undefined ? asset.forTrade : Boolean(forTrade);
    let nextArchived = archived === undefined ? asset.archived : Boolean(archived);

    if (locked === true && forTrade === true) {
      throw new MarketError('INVALID_TAG', 'A card cannot be both locked and marked for trade.');
    }
    if (nextLocked) {
      nextForTrade = false;
      nextArchived = false;
    }
    if (nextForTrade) {
      if (acct.activeDeckAssetIds.includes(assetId)) {
        throw new MarketError('ASSET_IN_ACTIVE_DECK', 'Remove the card from your active deck before placing it in your Trade Binder.', 409);
      }
      nextArchived = false;
    }
    asset.locked = nextLocked;
    asset.forTrade = nextForTrade;
    asset.archived = nextArchived;
    asset.revision += 1;
    return structuredClone(asset);
  }

  setProfileShowcase({ actorId, handle, platform, leaderAssetId, showcaseAssetIds, bio, playmatId, sleeveId }) {
    const acct = this._requireAccount(actorId);
    if (handle !== undefined && String(handle).trim()) {
      acct.handle = String(handle).trim().slice(0, 32);
    }
    if (platform !== undefined && PLATFORMS.includes(platform)) {
      acct.platform = platform;
    }
    if (leaderAssetId !== undefined) {
      if (leaderAssetId !== null) {
        const a = this.assets.get(leaderAssetId);
        if (!a || a.ownerId !== actorId) {
          throw new MarketError('ASSET_NOT_OWNED', 'Leader portrait must be a card you own.', 403);
        }
      }
      acct.leaderAssetId = leaderAssetId;
    }
    if (showcaseAssetIds !== undefined) {
      if (!Array.isArray(showcaseAssetIds) || showcaseAssetIds.length > MAX_SHOWCASE_CARDS) {
        throw new MarketError('INVALID_SHOWCASE', `Showcase holds at most ${MAX_SHOWCASE_CARDS} cards.`);
      }
      const unique = [...new Set(showcaseAssetIds)];
      for (const id of unique) {
        const a = this.assets.get(id);
        if (!a || a.ownerId !== actorId) {
          throw new MarketError('ASSET_NOT_OWNED', `Showcase card ${id} is not owned by ${actorId}.`, 403);
        }
      }
      acct.showcaseAssetIds = unique;
    }
    if (bio !== undefined) {
      acct.bio = String(bio ?? '').trim().slice(0, 120);
    }
    if (playmatId !== undefined) {
      const nextMat = canonicalizeCulturalMaterialId(playmatId);
      if (!COSMETIC_ID_RE.test(nextMat)) {
        throw new MarketError('INVALID_COSMETIC', `Invalid playmatId: ${playmatId}`);
      }
      acct.playmatId = nextMat;
    }
    if (sleeveId !== undefined) {
      const nextSleeve = canonicalizeCulturalMaterialId(sleeveId);
      if (!COSMETIC_ID_RE.test(nextSleeve)) {
        throw new MarketError('INVALID_COSMETIC', `Invalid sleeveId: ${sleeveId}`);
      }
      acct.sleeveId = nextSleeve;
    }
    return {
      accountId: acct.accountId,
      publicId: acct.publicId,
      handle: acct.handle,
      platform: acct.platform,
      leaderAssetId: acct.leaderAssetId,
      showcaseAssetIds: [...acct.showcaseAssetIds],
      playmatId: acct.playmatId,
      sleeveId: acct.sleeveId,
      bio: acct.bio,
    };
  }

  setBetaAccess({ accountId, enabled = true, cohort = 'beta-wave-1', inviteCode = null }) {
    this._requireAccount(accountId);
    const entry = {
      accountId,
      enabled: Boolean(enabled),
      cohort: String(cohort || 'beta-wave-1').slice(0, 48),
      inviteCode: inviteCode ? String(inviteCode).slice(0, 48) : null,
      grantedAt: this._nowIso(),
      revokedAt: enabled ? null : this._nowIso(),
    };
    this.betaAllowlist.set(accountId, entry);
    return structuredClone(entry);
  }

  isBetaAllowed(accountId) {
    const entry = this.betaAllowlist.get(accountId);
    return Boolean(entry && entry.enabled);
  }

  addWishlistItem({
    actorId,
    templateId,
    treatment = null,
    minLevel = 1,
    featured = false,
    autoRemove = true,
    maxAlertPrice = null,
    idempotencyKey,
  }) {
    return this._idempotent(
      actorId,
      idempotencyKey,
      { op: 'addWishlist', templateId, treatment, minLevel, featured, autoRemove, maxAlertPrice },
      () => {
        this._requireAccount(actorId);
        getCard(templateId);
        if (treatment && !['base', 'aa', 'leader', 'ink', 'treasure'].includes(treatment)) {
          throw new MarketError('INVALID_TREATMENT', `Unknown treatment: ${treatment}`);
        }
        if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 5) {
          throw new MarketError('INVALID_LEVEL', 'minLevel must be an integer 1..5.');
        }
        const activeMine = [...this.wishlists.values()].filter(w => w.accountId === actorId && w.status === 'active');
        if (activeMine.some(w => w.templateId === templateId && (w.treatment ?? null) === (treatment ?? null))) {
          throw new MarketError('WISHLIST_DUPLICATE', 'That card & treatment is already on your wishlist.', 409);
        }
        if (activeMine.length >= MAX_WISHLIST_ITEMS) {
          throw new MarketError('WISHLIST_FULL', `Wishlist holds at most ${MAX_WISHLIST_ITEMS} active entries.`, 409);
        }
        const activeFeatured = activeMine.filter(w => w.featured);
        const shouldFeature = Boolean(featured) || activeFeatured.length < MAX_FEATURED_WISHLIST;
        if (featured && activeFeatured.length >= MAX_FEATURED_WISHLIST) {
          // Demote oldest featured item cleanly so user can always pin a new favorite to their Profile!
          activeFeatured.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
          activeFeatured[0].featured = false;
        }

        let linkedAlertId = null;
        if (maxAlertPrice !== null && maxAlertPrice !== undefined && maxAlertPrice !== '') {
          const price = Number(maxAlertPrice);
          const al = this.createPriceAlert({
            actorId,
            templateId,
            treatment,
            minLevel,
            maxPriceCoins: price,
            idempotencyKey: idempotencyKey ? `${idempotencyKey}:alert` : undefined,
          });
          linkedAlertId = al.alertId;
        }

        const wishlistId = `ms-wish-${String(++this.wishlistSerial).padStart(6, '0')}`;
        const item = {
          wishlistId,
          accountId: actorId,
          templateId,
          treatment: treatment || null,
          minLevel,
          featured: shouldFeature,
          autoRemove: Boolean(autoRemove),
          maxAlertPrice: linkedAlertId ? Number(maxAlertPrice) : null,
          linkedAlertId,
          status: 'active',
          createdAt: this._nowIso(),
          fulfilledAt: null,
        };
        this.wishlists.set(wishlistId, item);
        return structuredClone(item);
      },
    );
  }

  removeWishlistItem({ actorId, wishlistId, idempotencyKey }) {
    return this._idempotent(actorId, idempotencyKey, { op: 'removeWishlist', wishlistId }, () => {
      const item = this.wishlists.get(wishlistId);
      if (!item) throw new MarketError('UNKNOWN_WISHLIST', `Unknown wishlist item ${wishlistId}`, 404);
      if (item.accountId !== actorId) throw new MarketError('FORBIDDEN', 'Only the owner may remove a wishlist item.', 403);
      if (item.status !== 'active') throw new MarketError('WISHLIST_NOT_ACTIVE', `Wishlist item is ${item.status}.`, 409);
      item.status = 'removed';
      if (item.linkedAlertId) {
        const al = this.alerts.get(item.linkedAlertId);
        if (al && al.status === 'active') al.status = 'cancelled';
      }
      return structuredClone(item);
    });
  }

  getWishlist(actorId, { activeOnly = true } = {}) {
    this._requireAccount(actorId);
    return [...this.wishlists.values()]
      .filter(w => w.accountId === actorId && (!activeOnly || w.status === 'active'))
      .sort((a, b) => Number(b.featured) - Number(a.featured) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(w => structuredClone(w));
  }

  /** Character-stacked Backpack view (mirrors Mythseal's 依角色收納 + Trade Binder / Archive counts). */
  getBackpackGroups(actorId, { includeArchived = false } = {}) {
    const acct = this._requireAccount(actorId);
    const now = this._nowMs();
    const deckSet = new Set(acct.activeDeckAssetIds);
    const groups = new Map();
    const priority = { base: 0, aa: 1, leader: 2, treasure: 3, ink: 4 };

    for (const a of this.assets.values()) {
      if (a.ownerId !== actorId) continue;
      if (!includeArchived && a.archived) continue;
      let g = groups.get(a.templateId);
      if (!g) {
        const card = getCard(a.templateId);
        g = {
          templateId: a.templateId,
          cardName: card.name,
          faction: card.faction,
          stars: card.stars,
          cover: a,
          copies: [],
          totalCount: 0,
          forTradeCount: 0,
          lockedCount: 0,
          listedCount: 0,
          deckCount: 0,
          cooldownCount: 0,
          minLevel: a.level,
          maxLevel: a.level,
          prints: new Map(),
        };
        groups.set(a.templateId, g);
      }
      g.copies.push(structuredClone(a));
      g.totalCount++;
      if (a.forTrade) g.forTradeCount++;
      if (a.locked) g.lockedCount++;
      if (a.custody === 'listed' || a.custody === 'escrowed') g.listedCount++;
      if (deckSet.has(a.assetId)) g.deckCount++;
      if (a.tradeLockUntil && Date.parse(a.tradeLockUntil) > now) g.cooldownCount++;
      g.minLevel = Math.min(g.minLevel, a.level);
      g.maxLevel = Math.max(g.maxLevel, a.level);
      const pEntry = g.prints.get(a.printingId) ?? { printingId: a.printingId, treatment: a.treatment, count: 0 };
      pEntry.count++;
      g.prints.set(a.printingId, pEntry);
      if (
        (priority[a.treatment] ?? 0) > (priority[g.cover.treatment] ?? 0) ||
        ((priority[a.treatment] ?? 0) === (priority[g.cover.treatment] ?? 0) && a.xp > g.cover.xp)
      ) {
        g.cover = a;
      }
    }

    return [...groups.values()]
      .map(g => ({
        ...g,
        cover: structuredClone(g.cover),
        prints: [...g.prints.values()].sort((a, b) => (priority[b.treatment] ?? 0) - (priority[a.treatment] ?? 0)),
        referenceBand: this.getReferenceBand(g.templateId, g.cover.treatment),
      }))
      .sort((a, b) => b.maxLevel - a.maxLevel || b.totalCount - a.totalCount || a.cardName.localeCompare(b.cardName, 'zh-Hant'));
  }

  /** Public Collector & Trader Profile (執令者名帖) + live Mutual Wishlist Matchmaking (雙向心願配對). */
  getPublicProfile(targetAccountId, { viewerId = null } = {}) {
    const resolved =
      typeof targetAccountId === 'string' && /^ms-trd-[0-9a-f]{12}$/.test(targetAccountId)
        ? [...this.accounts.values()].find(a => a.publicId === targetAccountId)?.accountId
        : targetAccountId;
    const target = this._requireAccount(resolved);
    targetAccountId = target.accountId;
    const now = this._nowMs();
    const owned = [...this.assets.values()].filter(a => a.ownerId === targetAccountId);
    const uniqueTemplates = new Set(owned.map(a => a.templateId));
    const verifiedTrades = this.tradeHistory.filter(
      t => !this._isSymmetricWashTrade(t) && (t.sellerId === targetAccountId || t.buyerId === targetAccountId),
    ).length;

    const leaderCard = target.leaderAssetId ? this.assets.get(target.leaderAssetId) : owned[0] ?? null;
    const showcaseCards = target.showcaseAssetIds
      .map(id => this.assets.get(id))
      .filter(a => a && a.ownerId === targetAccountId)
      .map(a => structuredClone(a));

    const tradeBinder = owned
      .filter(
        a =>
          a.forTrade &&
          a.custody === 'owned' &&
          !a.locked &&
          (!a.tradeLockUntil || Date.parse(a.tradeLockUntil) <= now),
      )
      .map(a => structuredClone(a));

    const openStalls = this.browseListings().filter(l => l.sellerId === targetAccountId);
    const activeWishlist = this.getWishlist(targetAccountId, { activeOnly: true });
    const featuredWishlist = activeWishlist.filter(w => w.featured).slice(0, MAX_FEATURED_WISHLIST);

    // Compute live Mutual Matchmaking (Your Trade Binder ∩ Their Wishlist, and Their Trade Binder/Stalls ∩ Your Wishlist)!
    let mutualMatch = null;
    if (viewerId && viewerId !== targetAccountId && this.accounts.has(viewerId)) {
      const viewerAcct = this.accounts.get(viewerId);
      const viewerDeck = new Set(viewerAcct.activeDeckAssetIds);
      const viewerWishlist = this.getWishlist(viewerId, { activeOnly: true });
      const viewerTradable = [...this.assets.values()].filter(
        a =>
          a.ownerId === viewerId &&
          a.custody === 'owned' &&
          !a.locked &&
          !viewerDeck.has(a.assetId) &&
          (!a.tradeLockUntil || Date.parse(a.tradeLockUntil) <= now),
      );

      const matchesWish = (asset, w) =>
        asset.templateId === w.templateId &&
        (!w.treatment || asset.treatment === w.treatment) &&
        asset.level >= w.minLevel;

      // Cards Viewer holds (prioritizing Trade Binder!) that Target wants:
      const youCanOffer = [];
      for (const w of activeWishlist) {
        const hits = viewerTradable
          .filter(a => matchesWish(a, w))
          .sort((a, b) => Number(b.forTrade) - Number(a.forTrade) || b.level - a.level);
        if (hits.length) {
          youCanOffer.push({ wishlistItem: w, asset: structuredClone(hits[0]), fromTradeBinder: hits[0].forTrade });
        }
      }

      // Cards Target has in Trade Binder or Open Stalls that Viewer wants:
      const targetPool = [
        ...tradeBinder.map(a => ({ asset: a, source: 'trade-binder', listingId: null, priceCoins: null })),
        ...openStalls.map(l => ({ asset: l.card, source: 'stall', listingId: l.listingId, priceCoins: l.priceCoins })),
      ];
      const theyCanOffer = [];
      for (const w of viewerWishlist) {
        const hit = targetPool.find(p => matchesWish(p.asset, w));
        if (hit) {
          theyCanOffer.push({ wishlistItem: w, ...hit });
        }
      }

      mutualMatch = {
        youCanOffer,
        theyCanOffer,
        isMutual: youCanOffer.length > 0 && theyCanOffer.length > 0,
      };
    }

    return {
      accountId: target.accountId,
      publicId: target.publicId,
      handle: target.handle,
      platform: target.platform,
      bio: target.bio,
      playmatId: target.playmatId ?? 'default',
      sleeveId: target.sleeveId ?? 'default',
      arenaPoints: target.arenaPoints,
      completedMatches: target.completedMatches,
      verifiedTrades,
      totalCards: owned.length,
      codexCollected: uniqueTemplates.size,
      codexTotal: CARDS.length,
      leaderCard: leaderCard ? structuredClone(leaderCard) : null,
      showcaseCards,
      featuredWishlist,
      wishlist: activeWishlist,
      tradeBinder,
      openStalls,
      mutualMatch,
    };
  }

  /** Symmetric 72h reciprocal pair check: quarantines BOTH the opening leg and return leg of an A<->B wash cycle. */
  _isSymmetricWashTrade(trade) {
    if (trade.washFlag) return true;
    const rev = this._pairTradeTimes.get(`${trade.buyerId}|${trade.sellerId}`);
    if (!rev || !rev.length) return false;
    const ts = Date.parse(trade.at);
    for (let i = 0; i < rev.length; i++) {
      if (Math.abs(rev[i] - ts) <= WASH_WINDOW_MS) return true;
    }
    return false;
  }

  /** Honest recent reference band computed strictly from non-wash coin trades (symmetric 72h pair quarantine). */
  getReferenceBand(templateId, treatment = null) {
    const samples = this.tradeHistory
      .filter(
        t =>
          !this._isSymmetricWashTrade(t) &&
          t.priceCoins > 0 &&
          t.templateId === templateId &&
          (treatment === null || t.treatment === treatment),
      )
      .map(t => t.priceCoins)
      .sort((a, b) => a - b);
    if (!samples.length) return null;
    const mid = Math.floor(samples.length / 2);
    const median = samples.length % 2 === 1 ? samples[mid] : Math.round((samples[mid - 1] + samples[mid]) / 2);
    return { count: samples.length, min: samples[0], median, max: samples.at(-1) };
  }

  reportUgc({ actorId, targetPublicId, listingId = null, reason = 'spam' }) {
    this._requireAccount(actorId);
    if (typeof targetPublicId !== 'string' || !/^ms-trd-[0-9a-f]{12}$/.test(targetPublicId)) {
      throw new MarketError('INVALID_TARGET', 'Provide a valid public trader id (ms-trd-...).', 400);
    }
    if (!UGC_REPORT_REASONS.includes(reason)) {
      throw new MarketError('INVALID_REASON', `Reason must be one of: ${UGC_REPORT_REASONS.join(', ')}.`, 400);
    }
    const report = {
      reportId: `ms-rep-${sha256Utf8Hex(`${actorId}:${targetPublicId}:${this.ugcReports.length}:${this._nowIso()}`).slice(0, 24)}`,
      targetPublicId,
      listingId: listingId ? String(listingId) : null,
      reason,
      createdAt: this._nowIso(),
    };
    this.ugcReports.push(report);
    return structuredClone(report);
  }

  blockTrader({ actorId, targetPublicId }) {
    const actor = this._requireAccount(actorId);
    const target = [...this.accounts.values()].find(a => a.publicId === targetPublicId);
    if (!target) throw new MarketError('UNKNOWN_ACCOUNT', 'Unknown trader public id.', 404);
    if (target.accountId === actor.accountId) throw new MarketError('SELF_BLOCK_FORBIDDEN', 'Cannot block yourself.', 400);
    let set = this.blockedTraders.get(actorId);
    if (!set) {
      set = new Set();
      this.blockedTraders.set(actorId, set);
    }
    set.add(target.accountId);
    return { blocked: true, targetPublicId };
  }

  unblockTrader({ actorId, targetPublicId }) {
    this._requireAccount(actorId);
    const target = [...this.accounts.values()].find(a => a.publicId === targetPublicId);
    if (!target) return { blocked: false, targetPublicId };
    this.blockedTraders.get(actorId)?.delete(target.accountId);
    return { blocked: false, targetPublicId };
  }

  listBlockedTraders(actorId) {
    this._requireAccount(actorId);
    const ids = this.blockedTraders.get(actorId);
    if (!ids) return [];
    return [...ids]
      .map(id => this.accounts.get(id)?.publicId)
      .filter(Boolean);
  }

  browseListings({ faction = 'all', rarity = 'all', treatment = 'all', minLevel = 1, query = '', sort = 'newest', viewerId = null } = {}) {
    this.sweepExpired();
    const blocked = viewerId ? this.blockedTraders.get(viewerId) : null;
    const q = String(query ?? '').trim().toLowerCase();
    const results = [];
    for (const listing of this.listings.values()) {
      if (listing.status !== 'open') continue;
      if (blocked && blocked.has(listing.sellerId)) continue;
      const asset = this.assets.get(listing.assetId);
      if (!asset) continue;
      const sellerAcct = this.accounts.get(listing.sellerId);
      const card = getCard(asset.templateId);
      if (faction !== 'all' && card.faction !== faction) continue;
      if (rarity !== 'all' && asset.rarity !== rarity) continue;
      if (treatment !== 'all' && asset.treatment !== treatment) continue;
      if (asset.level < Number(minLevel || 1)) continue;
      if (q) {
        const hay = `${card.name} ${card.title} ${card.id} ${listing.sellerHandle} ${listing.note}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const openBarters = [...this.barters.values()].filter(
        b => b.listingId === listing.listingId && b.status === 'open',
      ).length;
      results.push({
        ...structuredClone(listing),
        sellerPublicId: sellerAcct?.publicId ?? null,
        card: structuredClone(asset),
        cardMeta: {
          name: card.name,
          title: card.title,
          faction: card.faction,
          factionName: FACTIONS[card.faction].name,
          stars: card.stars,
          power: card.power,
          damage: card.damage,
          ability: card.ability.label,
        },
        openBarters,
        referenceBand: this.getReferenceBand(asset.templateId, asset.treatment),
      });
    }
    if (sort === 'price-asc') results.sort((a, b) => a.priceCoins - b.priceCoins);
    else if (sort === 'price-desc') results.sort((a, b) => b.priceCoins - a.priceCoins);
    else if (sort === 'xp-desc') results.sort((a, b) => b.card.xp - a.card.xp);
    else results.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return results;
  }

  /** Returns the opaque public_id ('ms-trd-...') for an internal accountId, or null. */
  getPublicId(accountId) {
    return this.accounts.get(accountId)?.publicId ?? null;
  }

  /** G-T / OD9: flags an account used by the App Review sign-in; the flag is never cleared. */
  markReviewSandbox(accountId) {
    const acct = this.accounts.get(accountId);
    if (!acct) return false;
    acct.reviewSandbox = true;
    return true;
  }

  /** G-T / OD9: public ids of every account the App Review sign-in has used. */
  listReviewSandboxPublicIds() {
    return [...this.accounts.values()].filter(a => a.reviewSandbox).map(a => a.publicId).sort();
  }

  /**
   * Resolves owner/counterparty/coin metadata for a trade target (OD9 review sandbox guard). Parties are
   * named by public id with their review flag, matching PostgresMarketEngine.getTradeTargetMeta.
   */
  getTradeTargetMeta({ listingId = null, barterId = null, wantOrderId = null, friendCode = null } = {}) {
    const party = accountId => {
      const acct = this.accounts.get(accountId);
      return { publicId: acct?.publicId ?? null, reviewSandbox: Boolean(acct?.reviewSandbox) };
    };
    const shape = (kind, ownerId, counterpartyId, coins) => {
      const owner = party(ownerId);
      const counterparty = counterpartyId ? party(counterpartyId) : { publicId: null, reviewSandbox: false };
      return {
        kind,
        ownerPublicId: owner.publicId,
        ownerReviewSandbox: owner.reviewSandbox,
        counterpartyPublicId: counterparty.publicId,
        counterpartyReviewSandbox: counterparty.reviewSandbox,
        coins,
      };
    };
    if (listingId) {
      const listing = this.listings.get(listingId);
      return listing ? shape('listing', listing.sellerId, null, Number(listing.priceCoins || 0)) : null;
    }
    if (barterId) {
      const barter = this.barters.get(barterId);
      return barter ? shape('barter', barter.sellerId, barter.proposerId, Number(barter.offeredCoins || 0)) : null;
    }
    if (wantOrderId) {
      const want = this.wants.get(wantOrderId);
      return want ? shape('want', want.seekerId, null, Number(want.offerCoins || 0)) : null;
    }
    if (friendCode) {
      const codeRec = this.friendCodes.get(friendCode);
      return codeRec ? shape('friend-code', codeRec.creatorId, null, 0) : null;
    }
    return null;
  }

  /** Live conservation audit proving zero coin creation/loss and full LG6 card custody + escrow conservation. */
  getEconomyAudit() {
    let accountCoinsSum = 0;
    for (const acct of this.accounts.values()) accountCoinsSum += acct.coins;
    const accountedCoins = accountCoinsSum + this.escrowedCoinsTotal + this.burnedCoinsTotal;
    const coinsConserved = accountedCoins === this.mintedCoinsTotal;

    let listedCardAssets = 0;
    let escrowedCardAssets = 0;
    let orphanOwnerAssets = 0;
    for (const asset of this.assets.values()) {
      if (!this.accounts.has(asset.ownerId)) orphanOwnerAssets += 1;
      if (asset.custody === 'listed') listedCardAssets += 1;
      else if (asset.custody === 'escrowed') escrowedCardAssets += 1;
    }

    const lockCounts = new Map();
    let openListingAssets = 0;
    const openEscrowSet = new Set();
    for (const listing of this.listings.values()) {
      if (listing.status !== 'open') continue;
      openListingAssets += 1;
      lockCounts.set(listing.assetId, (lockCounts.get(listing.assetId) ?? 0) + 1);
    }
    for (const barter of this.barters.values()) {
      if (barter.status !== 'open') continue;
      for (const assetId of barter.offeredAssetIds || []) {
        openEscrowSet.add(assetId);
        lockCounts.set(assetId, (lockCounts.get(assetId) ?? 0) + 1);
      }
    }
    for (const codeRec of this.friendCodes.values()) {
      if (codeRec.status !== 'open') continue;
      for (const assetId of codeRec.offeredAssetIds || []) {
        openEscrowSet.add(assetId);
        lockCounts.set(assetId, (lockCounts.get(assetId) ?? 0) + 1);
      }
    }
    let duplicateEscrowAssets = 0;
    for (const count of lockCounts.values()) {
      if (count > 1) duplicateEscrowAssets += 1;
    }
    const openEscrowAssets = openEscrowSet.size;
    const cardsConserved =
      orphanOwnerAssets === 0 &&
      listedCardAssets === openListingAssets &&
      escrowedCardAssets === openEscrowAssets &&
      duplicateEscrowAssets === 0;
    const washCount = this.tradeHistory.filter(t => this._isSymmetricWashTrade(t)).length;
    return {
      mintedCoinsTotal: this.mintedCoinsTotal,
      accountCoinsSum,
      escrowedCoinsTotal: this.escrowedCoinsTotal,
      burnedCoinsTotal: this.burnedCoinsTotal,
      coinsConserved,
      totalAssets: this.assets.size,
      totalCardAssets: this.assets.size,
      listedCardAssets,
      openListingAssets,
      escrowedCardAssets,
      openEscrowAssets,
      duplicateEscrowAssets,
      orphanOwnerAssets,
      cardsConserved,
      completedTrades: this.tradeHistory.length,
      washExcludedTrades: washCount,
    };
  }

  /** Aggregated cross-platform market pulse: honest reference medians, platform flow matrix, and wash-defense stats. */
  getMarketPulse() {
    const groups = new Map();
    const flows = new Map();
    const kinds = { stall: 0, barter: 0, want: 0, friendCode: 0 };
    let pureZeroFeeSwaps = 0;
    let totalCoinVolume = 0;
    let honestCoinSum = 0;
    let honestCoinCount = 0;
    let washCoinSum = 0;
    let washCoinCount = 0;

    for (const t of this.tradeHistory) {
      if (t.kind === 'stall') kinds.stall++;
      else if (t.kind === 'barter') kinds.barter++;
      else if (t.kind === 'want') kinds.want++;
      else if (t.kind === 'friend-code') kinds.friendCode++;

      if (t.priceCoins === 0 && (t.kind === 'barter' || t.kind === 'friend-code')) {
        pureZeroFeeSwaps++;
      }
      const isWash = this._isSymmetricWashTrade(t);
      if (t.priceCoins > 0) {
        totalCoinVolume += t.priceCoins;
        if (isWash) {
          washCoinSum += t.priceCoins;
          washCoinCount++;
        } else {
          honestCoinSum += t.priceCoins;
          honestCoinCount++;
        }
      }

      const rawPair = String(t.platformPair || 'web->web');
      const parts = rawPair.split(/<->|->/);
      const crossPlatform = parts.length === 2 && parts[0] !== parts[1];
      const flowEntry = flows.get(rawPair) ?? { pair: rawPair, count: 0, coinVolume: 0, crossPlatform };
      flowEntry.count++;
      flowEntry.coinVolume += t.priceCoins;
      flows.set(rawPair, flowEntry);

      if (t.priceCoins > 0) {
        const key = `${t.templateId}|${t.treatment}`;
        const g = groups.get(key) ?? {
          templateId: t.templateId,
          treatment: t.treatment,
          honestPrices: [],
          washFilteredCount: 0,
        };
        if (isWash) g.washFilteredCount++;
        else g.honestPrices.push(t.priceCoins);
        groups.set(key, g);
      }
    }

    const referenceBands = [];
    for (const g of groups.values()) {
      if (!g.honestPrices.length) continue;
      g.honestPrices.sort((a, b) => a - b);
      const mid = Math.floor(g.honestPrices.length / 2);
      const median =
        g.honestPrices.length % 2 === 1
          ? g.honestPrices[mid]
          : Math.round((g.honestPrices[mid - 1] + g.honestPrices[mid]) / 2);
      const card = getCard(g.templateId);
      referenceBands.push({
        templateId: g.templateId,
        name: card.name,
        faction: card.faction,
        factionName: FACTIONS[card.faction].name,
        rarity: CARD_RARITIES[g.templateId] ?? 'common',
        treatment: g.treatment,
        count: g.honestPrices.length,
        min: g.honestPrices[0],
        median,
        max: g.honestPrices.at(-1),
        washFilteredCount: g.washFilteredCount,
      });
    }
    referenceBands.sort((a, b) => b.count - a.count || b.median - a.median);

    const platformFlows = [...flows.values()].sort((a, b) => b.count - a.count || b.coinVolume - a.coinVolume);
    const totalTrades = this.tradeHistory.length;
    const crossPlatformTrades = platformFlows.filter(f => f.crossPlatform).reduce((s, f) => s + f.count, 0);
    const honestAvg = honestCoinCount ? honestCoinSum / honestCoinCount : 0;
    const washAvg = washCoinCount ? washCoinSum / washCoinCount : 0;

    return {
      feeBps: this.feeBps,
      totalTrades,
      totalCoinVolume,
      crossPlatformTrades,
      crossPlatformSharePct: totalTrades ? Math.round((crossPlatformTrades / totalTrades) * 1000) / 10 : 0,
      pureZeroFeeSwaps,
      pureBarterSharePct: totalTrades ? Math.round((pureZeroFeeSwaps / totalTrades) * 1000) / 10 : 0,
      kinds,
      referenceBands,
      platformFlows,
      washDefense: {
        honestCoinTrades: honestCoinCount,
        flaggedWashTrades: washCoinCount,
        honestAveragePrice: Math.round(honestAvg),
        washAveragePrice: Math.round(washAvg),
        washOverstatementPct: honestAvg > 0 && washCoinCount > 0 ? Math.round(((washAvg - honestAvg) / honestAvg) * 1000) / 10 : 0,
      },
      audit: this.getEconomyAudit(),
    };
  }
}
