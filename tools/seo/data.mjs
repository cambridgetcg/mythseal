/**
 * Deterministic SEO / GEO data & tactical analytics engine for 萬象契 · Mythseal.
 * Derives every card stat, combat table, legal 25-star deck, printing, world,
 * encounter, and drop rate directly from the authoritative game modules.
 */
import {
  CARDS,
  CLASSIC_CARD_IDS,
  FACTIONS,
  LEGACY_CARD_IDS,
  ORIGINAL_CARD_IDS,
  RULES,
  getCard,
  validateDeck,
} from '../../engine.mjs';
import {
  PRINTINGS,
  WX01_CARD_IDS,
  WX01_PRINTINGS,
  WX01_ROSTER,
  defaultPrintId,
  getPrinting,
} from '../../printing-catalogue.mjs';
import {
  ARENA_CHEST_REWARD,
  CARD_RARITIES,
  LOGIN_REWARD,
  MAX_CARD_LEVEL,
  NODES,
  PACK_PRICE,
  PACK_RULES,
  PACK_SETS,
  RARITIES,
  WEEKLY_TASKS,
} from '../../progression.mjs';
import { WX01_DRY_LIMIT, WX01_PRICE, WX01_RATES, WX01_SEAL_COSTS } from '../../wx01-pack.mjs';
import { WORLDS } from '../../stories.mjs';
import { CAMPAIGN_NODES, CAMPAIGN_TITLE, CAMPAIGN_WORLDS } from '../../campaign-content.mjs';
import { FIRE_MOUNTAIN } from '../../activity-content.mjs';

export const SITE_ORIGIN = 'https://mythseal.com';
export const GITHUB_REPO_URL = 'https://github.com/cambridgetcg/mythseal';
export const INDEXNOW_KEY = '4f8c2a9e7b1d4063a5e8c92f1d7b3a04';
export const INDEXNOW_KEY_FILE = `${INDEXNOW_KEY}.txt`;
export const BRAND_ZH = '萬象契';
export const BRAND_EN = 'Mythseal';
export const BRAND_FULL = '萬象契 · Mythseal';
export const OG_IMAGE_PATH = 'social/og-mythseal.png';
export const OG_IMAGE_URL = `${SITE_ORIGIN}/${OG_IMAGE_PATH}`;

export const LEVEL_BONUSES = Object.freeze([
  { level: 1, xp: 0, powerBonus: 0, damageBonus: 0 },
  { level: 2, xp: 80, powerBonus: 1, damageBonus: 0 },
  { level: 3, xp: 200, powerBonus: 1, damageBonus: 1 },
  { level: 4, xp: 400, powerBonus: 2, damageBonus: 1 },
  { level: 5, xp: 700, powerBonus: 2, damageBonus: 2 },
]);

export const FACTION_META = Object.freeze({
  yun: {
    id: 'yun',
    nameZh: '雲闕',
    nameEn: 'Yun (Celestial Court)',
    shortEn: 'Yun',
    bonusEn: 'Attack +6 (after pill multiplier)',
    roleZh: '穩健控場、低丹爆發與生命續航',
    roleEn: 'Tempo efficiency, low-pill attack edges, and life recovery.',
    strategyZh: '雲闕同族共鳴提供固定「攻擊 +6」，在 0 丹至 2 丹的試探回合特別省資源，能迫使對手多押 1 顆仙丹才能追平攻擊。搭配回復與減力角色，可把四回合對局拉進對自己有利的生命差。',
    strategyEn: 'Yun resonance adds a flat +6 Attack after pill multiplication, making 0-to-2 pill probes unusually efficient and forcing opponents to overspend pills just to match low-cost plays.',
  },
  ember: {
    id: 'ember',
    nameZh: '赤燼',
    nameEn: 'Ember (Crimson Flame)',
    shortEn: 'Ember',
    bonusEn: 'Damage +1 on round win',
    roleZh: '高傷害壓迫、怒擊斬殺與進攻節奏',
    roleEn: 'High-damage pressure, Fury knockouts, and aggressive tempo.',
    strategyZh: '赤燼同族共鳴直接提高「傷害 +1」，配合怒擊（額外 3 丹換 +2 傷害）可在兩回合內威脅 12 點起始生命。核心關鍵是保護高傷害主力不被減傷或封鎖技能瓦解。',
    strategyEn: 'Ember resonance grants +1 Damage on every won clash, turning 12-life matches into fast two-win knockout threats when paired with Fury (+2 damage for 3 extra pills).',
  },
  moon: {
    id: 'moon',
    nameZh: '月隱',
    nameEn: 'Moon (Shadow Veil)',
    shortEn: 'Moon',
    bonusEn: 'Opponent Attack −6 (minimum 1)',
    roleZh: '反制對手重注、封鎖技能與敗北回丹',
    roleEn: 'Anti-burst control, Stop Ability disruption, and defeat pill refunds.',
    strategyZh: '月隱同族共鳴削減「對手攻擊 −6」，擅長拆解對手的高丹重擊與平局陷阱。加上多名「敗北回丹」與「封鎖技能」角色，讓你可以策略性讓出單一回合，反而在後兩局掌握仙丹優勢。',
    strategyEn: 'Moon resonance cuts opposing Attack by 6 (min 1) while housing key Stop Ability and defeat-pill-refund specialists—ideal for conceding a baited round to dominate the late game.',
  },
  grove: {
    id: 'grove',
    nameZh: '森羅',
    nameEn: 'Grove (Ancient Wilds)',
    shortEn: 'Grove',
    bonusEn: 'Incoming Damage −1 (minimum 1)',
    roleZh: '防禦減傷、長局資源拉扯與反打',
    roleEn: 'Damage mitigation, endurance trading, and heavy mid-star swings.',
    strategyZh: '森羅同族共鳴令落敗時「受傷 −1」（最低為 1），能顯著壓低對手怒擊與赤燼爆發的斬殺線。這使森羅牌組敢在關鍵前哨回合零丹試探，再把仙丹集中投入決勝一擊。',
    strategyEn: 'Grove resonance reduces incoming damage by 1 (min 1), blunting Ember and Fury spikes so you can safely bluff 0-pill rounds and concentrate pills on decisive turns.',
  },
});

export const CARD_EN = Object.freeze({
  qingxiao: { name: 'Qingxiao', title: 'Celestial Gate Swordwarden', source: 'Mythseal Original (Shan Hai)', ability: 'Power +1 (before pill multiplier)', role: 'Reliable 3-star Yun anchor whose effective 8 Power scales smoothly with every pill.' },
  chiling: { name: 'Chiling', title: 'Sun-Chasing Spearman', source: 'Mythseal Original (Shan Hai)', ability: 'Attack +6 (after pill multiplier)', role: '4-star Ember striker combining 5 base damage with a flat +6 Attack lead.' },
  shuangli: { name: 'Shuangli', title: 'Nine-Tailed Heartseeker', source: 'Mythseal Original (Shan Hai)', ability: 'Stop Ability (negates opponent card skill)', role: '3-star Moon disruptor that shuts down opponent skills while keeping faction bonuses active.' },
  cangjiao: { name: 'Cangjiao', title: 'Ancient Forest Guardian', source: 'Mythseal Original (Shan Hai)', ability: 'Incoming Damage −2 (min 1)', role: '4-star Grove wall stacking up to −3 damage with Grove resonance to blunt Fury bursts.' },
  yaoheng: { name: 'Yaoheng', title: 'Astral Ring Alchemist', source: 'Mythseal Original (Shan Hai)', ability: 'Heal +2 Life on Win (max 12)', role: '3-star Yun sustain card that swings life differential by up to 5 points on a single clash.' },
  yanxin: { name: 'Yanxin', title: 'Unextinguished Wanderer', source: 'Mythseal Original (Shan Hai)', ability: 'Refund +2 Pills on Loss (max 12)', role: '2-star Ember 7-Power bluff specialist that recovers pills even on a 0-pill concession.' },
  duying: { name: 'Duying', title: 'Shoreless Ferryman', source: 'Mythseal Original (Shan Hai)', ability: 'Opponent Power −1 (min 1)', role: '3-star Moon controller that shrinks the enemy pill multiplier before calculation.' },
  cuixian: { name: 'Cuixian', title: 'Wind-Listening Ranger', source: 'Mythseal Original (Shan Hai)', ability: 'Attack +8 (after pill multiplier)', role: '2-star Grove tempo card whose +8 Attack wins 0-pill probes and lower-star ties.' },
  xuanjian: { name: 'Xuanjian', title: 'Cloud Talisman Dreamer', source: 'Mythseal Original (Shan Hai)', ability: 'Stop Ability (negates opponent card skill)', role: '4-star Yun heavy hitter pairing 5 base damage with skill suppression.' },
  jinlin: { name: 'Jinlin', title: 'Molten Mountain Qilin', source: 'Mythseal Original (Shan Hai)', ability: 'Power +2 (before pill multiplier)', role: '4-star Ember powerhouse reaching 8 effective Power and 6–7 damage with resonance.' },
  zhimeng: { name: 'Zhimeng', title: 'Starlight Dreamweaver', source: 'Mythseal Original (Shan Hai)', ability: 'Damage +2', role: '3-star Moon threat converting 7 base Power into 4 damage while maintaining Moon control.' },
  yunya: { name: 'Yunya', title: 'First-Dawn Cub', source: 'Mythseal Original (Shan Hai)', ability: 'Heal +1 Life on Win (max 12)', role: '2-star Grove filler supporting 25-star budgets while sustaining close matches.' },
  huangdi: { name: 'Huangdi (Yellow Emperor)', title: 'Xuanyuan Sovereign', source: 'Ancient Chinese Mythology (Shiji)', ability: 'Heal +2 Life on Win (max 12)', role: '4-star Yun leader combining 7 Power, 5 Damage, and +2 life recovery for massive life swings.' },
  wukong: { name: 'Sun Wukong (Monkey King)', title: 'Great Sage Equal to Heaven', source: 'Journey to the West (西遊記)', ability: 'Stop Ability (negates opponent card skill)', role: 'Flagship 5-star Ember finisher: 7 Power, 6 Damage (7 with Ember resonance, 9 with Fury) plus Stop Ability.' },
  lindaiyu: { name: 'Lin Daiyu', title: 'Xiaoxiang Rain-Listener', source: 'Dream of the Red Chamber (紅樓夢)', ability: 'Incoming Damage −2 (min 1)', role: '2-star Moon defender providing cheap 25-star deck compression and strong anti-burst protection.' },
  pangu: { name: 'Pangu', title: 'World-Splitting Titan', source: 'Ancient Creation Myth', ability: 'Power +1 (before pill multiplier)', role: '5-star Grove titan sporting the highest base damage in the game (7, or 9 with Fury) and 7 effective Power.' },
  kongzi: { name: 'Confucius (Kongzi)', title: 'Apricot Altar Sage', source: 'Pre-Qin Classics (Shiji)', ability: 'Heal +2 Life on Win (max 12)', role: '2-star Yun value card delivering +2 win healing at minimal star cost.' },
  guanyu: { name: 'Guan Yu', title: 'Righteous Halberd', source: 'Romance of the Three Kingdoms (三國演義)', ability: 'Damage +1', role: '3-star Ember bruiser dealing 5 damage (6 with Ember resonance) off 7 base Power.' },
  wangxifeng: { name: 'Wang Xifeng', title: 'Phoenix Steward', source: 'Dream of the Red Chamber (紅樓夢)', ability: 'Refund +2 Pills on Loss (max 12)', role: '3-star Moon tactician pairing 7 Power with pill recovery to punish enemy overcommitment.' },
  luzhishen: { name: 'Lu Zhishen', title: 'Staff That Shakes the Woods', source: 'Water Margin (水滸傳)', ability: 'Power +2 (before pill multiplier)', role: '3-star Grove powerhouse climbing to 8 effective Power for high pill-multiplier scaling.' },
  zhugeliang: { name: 'Zhuge Liang', title: 'Sleeping Dragon Stargazer', source: 'Romance of the Three Kingdoms (三國演義)', ability: 'Opponent Attack −4 (min 1)', role: '3-star Yun strategist combining 7 Power with −4 enemy Attack to win tight low-pill duels.' },
  nezha: { name: 'Nezha', title: 'Lotus Flame Wind-Fire Wheels', source: 'Investiture of the Gods (封神演義)', ability: 'Attack +8 (after pill multiplier)', role: '3-star Ember striker whose +8 Attack pressures opponents even on 0–1 pill plays.' },
  diaochan: { name: 'Diaochan', title: 'Moon-Eclipsing Lute', source: 'Romance of the Three Kingdoms (三國演義)', ability: 'Opponent Power −1 (min 1)', role: '2-star Moon disruptor boasting 7 base Power and enemy Power reduction at just 2 stars.' },
  wusong: { name: 'Wu Song', title: 'Jingyang Tiger-Slayer', source: 'Water Margin (水滸傳)', ability: 'Damage +2', role: '3-star Grove attacker hitting 5 damage off 7 base Power while keeping Grove survival.' },
  tangsanzang: { name: 'Tang Sanzang (Tripitaka)', title: 'One Vow Westward', source: 'Journey to the West (WX-01)', ability: 'Heal +2 Life on Win (max 12)', role: '2-star Yun healer with 3 base damage for crisp early-round value.' },
  bailong: { name: 'White Dragon Horse (Bailong)', title: 'Eagle-Grief Reflection', source: 'Journey to the West (WX-01)', ability: 'Attack +6 (after pill multiplier)', role: '2-star Yun low-pill probe specialist stacking to +12 flat Attack with Yun resonance.' },
  guanyin: { name: 'Guanyin', title: 'Sweet Dew Renewal', source: 'Journey to the West (WX-01)', ability: 'Incoming Damage −3 (min 1)', role: '4-star Yun shield neutralizing heavy Fury spikes unless met by Stop Ability.' },
  puti: { name: 'Patriarch Subhuti (Puti)', title: 'Fangcun Dao Master', source: 'Journey to the West (WX-01)', ability: 'Opponent Power −2 (min 1)', role: '3-star Yun controller inflicting the sharpest Power reduction (−2) before pill scaling.' },
  honghaier: { name: 'Red Boy (Hong Haier)', title: 'Fire Cloud Youth', source: 'Journey to the West (WX-01)', ability: 'Damage +2', role: '3-star Ember glass-cannon hitting 6 damage (7 with Ember resonance, 9 with Fury).' },
  huangfeng: { name: 'Yellow Wind Demon', title: 'Whirling Sandstorm', source: 'Journey to the West (WX-01)', ability: 'Opponent Power −1 (min 1)', role: '2-star Ember utility card softening enemy multipliers while unlocking Ember resonance.' },
  jinjiao: { name: 'Gold Horn King (Jinjiao)', title: 'Flat-Top Concealed Blade', source: 'Journey to the West (WX-01)', ability: 'Opponent Attack −4 (min 1)', role: '3-star Ember heavy hitting 5 base damage (6 with resonance) while trimming enemy Attack.' },
  baigu: { name: 'White Bone Spirit (Baigu)', title: 'Thousand Faces, One Thought', source: 'Journey to the West (WX-01)', ability: 'Refund +2 Pills on Loss (max 12)', role: '2-star Moon bluff enabler combining 3 damage with cheap pill recovery.' },
  tieshan: { name: 'Princess Iron Fan (Tieshan)', title: 'Emerald Cloud Fan', source: 'Journey to the West (WX-01)', ability: 'Incoming Damage −2 (min 1)', role: '3-star Moon defensive wall carrying 4 counter-damage when opponents misread her bluff.' },
  yinjiao: { name: 'Silver Horn King (Yinjiao)', title: 'Golden Rope Seal', source: 'Journey to the West (WX-01)', ability: 'Stop Ability (negates opponent card skill)', role: 'Lowest-star (2★) Stop Ability card in Mythseal, breaking tiebreakers and shutting down power cards cheaply.' },
  liuer: { name: 'Six-Eared Macaque (Liuer)', title: 'Twin Hearts Mirrored', source: 'Journey to the West (WX-01)', ability: 'Power +1 (before pill multiplier)', role: '4-star Moon 8-effective-Power duelist that pairs seamlessly with Moon −6 enemy Attack.' },
  bajie: { name: 'Zhu Bajie', title: 'Cloud-Inn Companion', source: 'Journey to the West (WX-01)', ability: 'Power +1 (before pill multiplier)', role: '3-star Grove 8-effective-Power workhorse giving superior pill scaling at mid star cost.' },
  wujing: { name: 'Sha Wujing', title: 'Flowing Sand Boatman', source: 'Journey to the West (WX-01)', ability: 'Refund +2 Pills on Loss (max 12)', role: '2-star Grove resource anchor fueling late-round high-pill Grove swings.' },
  niumowang: { name: 'Bull Demon King (Niumowang)', title: 'Jilei Mountain Warlord', source: 'Journey to the West (WX-01)', ability: 'Damage +2', role: '4-star Grove finisher swinging for 7 damage (9 with Fury) under Grove defensive cover.' },
  zhenyuan: { name: 'Immortal Zhenyuan', title: 'Wuzhuang Eternal Spring', source: 'Journey to the West (WX-01)', ability: 'Heal +3 Life on Win (max 12)', role: '3-star Grove sustain powerhouse with the strongest single-round life recovery (+3) in the game.' },
});

export const TREATMENT_LABELS = Object.freeze({
  base: { zh: '本畫 BASE', en: 'Base Art (BASE)' },
  aa: { zh: '異畫 AA', en: 'Alternate Art (AA)' },
  leader: { zh: '領契 LAA', en: 'Leader Portrait (LAA)' },
  treasure: { zh: '天工 TR', en: 'Treasure Art (TR)' },
  ink: { zh: '墨卷 INK', en: 'Ink Scroll (INK)' },
});

export const WORLD_SLUGS = Object.freeze([
  { id: 'shanhai', nameEn: 'Shan Hai: First Journey', sourceEn: 'Mythseal Original' },
  { id: 'westward', nameEn: 'Journey to the West: Cloud Road & 6 Continuation Volumes', sourceEn: 'Inspired by Journey to the West' },
  { id: 'investiture', nameEn: 'Investiture of the Gods: Lotus Flame', sourceEn: 'Inspired by Fengshen Yanyi' },
  { id: 'white-snake', nameEn: 'Legend of the White Snake: Misty Bridge', sourceEn: 'Inspired by Legend of the White Snake' },
  { id: 'fire-mountain', nameEn: 'Flaming Mountain Three-Stage Gauntlet', sourceEn: 'Journey to the West Standard Activity' },
]);

export function getCardSetTag(card) {
  if (ORIGINAL_CARD_IDS.includes(card.id)) return { id: 'original', zh: '山海原創', en: 'Shan Hai Original' };
  if (CLASSIC_CARD_IDS.includes(card.id)) return { id: 'classics', zh: '千古群英', en: 'Classical Legends' };
  return { id: 'wx01', zh: 'WX-01 西行・萬象初章', en: 'WX-01 Journey to the West' };
}

export function getCardPrintings(cardId) {
  return PRINTINGS.filter((print) => print.cardId === cardId);
}

/**
 * Compute exact attack values across 0..6 pills for solo, faction-resonance,
 * and ability-suppressed states (matching engine.mjs calculateMove exactly).
 */
export function computePillCurve(card) {
  const factionBonus = FACTIONS[card.faction].bonus;
  const effPower = card.power + (card.ability.type === 'power' ? card.ability.value : 0);
  const abilityAtk = card.ability.type === 'attack' ? card.ability.value : 0;
  const factionAtk = factionBonus.type === 'attack' ? factionBonus.value : 0;
  return [0, 1, 2, 3, 4, 5, 6].map((pills) => ({
    pills,
    solo: Math.max(1, effPower * (1 + pills) + abilityAtk),
    withResonance: Math.max(1, effPower * (1 + pills) + abilityAtk + factionAtk),
    ifStopped: Math.max(1, card.power * (1 + pills) + factionAtk),
  }));
}

export function computeDamageSummary(card) {
  const factionBonus = FACTIONS[card.faction].bonus;
  const abilityDmg = card.ability.type === 'damage' ? card.ability.value : 0;
  const factionDmg = factionBonus.type === 'damage' ? factionBonus.value : 0;
  const solo = card.damage + abilityDmg;
  const withResonance = solo + factionDmg;
  const withFury = withResonance + RULES.furyDamage;
  return { base: card.damage, solo, withResonance, withFury };
}

export function computeLevelTable(card) {
  return LEVEL_BONUSES.map((row) => ({
    ...row,
    power: card.power + row.powerBonus,
    damage: card.damage + row.damageBonus,
  }));
}

/**
 * Deterministically build a legal 8-card, <=25-star deck featuring targetCardId
 * (validated live by engine.mjs validateDeck). Guarantees >=2 same-faction cards
 * for resonance plus balanced star distribution.
 */
export function buildSampleDeckForCard(targetCardId) {
  const target = getCard(targetCardId);
  const sameFaction = CARDS
    .filter((c) => c.faction === target.faction && c.id !== target.id)
    .sort((a, b) => a.stars - b.stars || b.power - a.power || a.id.localeCompare(b.id));
  const otherFactions = CARDS
    .filter((c) => c.faction !== target.faction)
    .sort((a, b) => a.stars - b.stars || b.power - a.power || a.id.localeCompare(b.id));

  const picked = [target.id];
  let stars = target.stars;

  // Pick 3 additional same-faction partners (4 total of this faction for reliable resonance)
  for (const candidate of sameFaction) {
    if (picked.length >= 4) break;
    const remainingSlotsAfter = RULES.deckSize - (picked.length + 1);
    const minStarsNeeded = remainingSlotsAfter * 2;
    if (stars + candidate.stars + minStarsNeeded <= RULES.starLimit) {
      picked.push(candidate.id);
      stars += candidate.stars;
    }
  }

  // Pick a second faction with strong 2-3 star synergy to form a clean 4+4 dual-faction deck
  const factionOrder = Object.keys(FACTIONS).filter((f) => f !== target.faction);
  const secondaryFaction = factionOrder[(Object.keys(FACTIONS).indexOf(target.faction) + 1) % factionOrder.length];
  const secondaryPool = otherFactions
    .filter((c) => c.faction === secondaryFaction)
    .sort((a, b) => b.stars - a.stars || b.power - a.power || a.id.localeCompare(b.id));

  for (const candidate of [...secondaryPool, ...otherFactions]) {
    if (picked.length >= RULES.deckSize) break;
    if (picked.includes(candidate.id)) continue;
    const remainingSlotsAfter = RULES.deckSize - (picked.length + 1);
    const minStarsNeeded = remainingSlotsAfter * 2;
    if (stars + candidate.stars + minStarsNeeded <= RULES.starLimit) {
      picked.push(candidate.id);
      stars += candidate.stars;
    }
  }

  const check = validateDeck(picked);
  if (!check.valid) {
    throw new Error(`Sample deck invalid for ${targetCardId}: ${check.errors.join('; ')}`);
  }
  return {
    cardIds: picked,
    cards: picked.map(getCard),
    stars: check.stars,
    secondaryFaction,
  };
}

export function buildFactionShowcaseDeck(factionId) {
  const factionCards = CARDS
    .filter((c) => c.faction === factionId)
    .sort((a, b) => b.stars - a.stars || b.power - a.power || a.id.localeCompare(b.id));
  const picked = [];
  let stars = 0;
  // Choose 8 distinct cards within 25 stars prioritizing mono-faction resonance
  const ordered = [
    ...factionCards.filter((c) => c.stars === 4).slice(0, 2),
    ...factionCards.filter((c) => c.stars === 3).slice(0, 3),
    ...factionCards.filter((c) => c.stars === 2),
    ...factionCards,
  ];
  for (const candidate of ordered) {
    if (picked.length >= RULES.deckSize) break;
    if (picked.includes(candidate.id)) continue;
    const remainingSlotsAfter = RULES.deckSize - (picked.length + 1);
    const minStarsNeeded = remainingSlotsAfter * 2;
    if (stars + candidate.stars + minStarsNeeded <= RULES.starLimit) {
      picked.push(candidate.id);
      stars += candidate.stars;
    }
  }
  const check = validateDeck(picked);
  if (!check.valid) {
    throw new Error(`Faction showcase deck invalid for ${factionId}: ${check.errors.join('; ')}`);
  }
  return { cardIds: picked, cards: picked.map(getCard), stars: check.stars };
}

export function getCardMatchupIntel(card) {
  const stopCards = CARDS.filter((c) => c.ability.type === 'stopAbility' && c.id !== card.id);
  const sameFactionAllies = CARDS.filter((c) => c.faction === card.faction && c.id !== card.id);
  const tiebreakAdvantage = CARDS.filter((c) => c.stars > card.stars && c.id !== card.id).length;
  const vulnerableToStop = card.ability.type !== 'stopAbility';
  return {
    stopCards,
    sameFactionAllies,
    tiebreakAdvantage,
    vulnerableToStop,
  };
}

export function buildDataset() {
  const stopAbilityCards = CARDS.filter((c) => c.ability.type === 'stopAbility');
  const cards = CARDS.map((card, index) => {
    const en = CARD_EN[card.id];
    if (!en) throw new Error(`Missing English metadata for card: ${card.id}`);
    const rarityId = CARD_RARITIES[card.id];
    const rarity = RARITIES[rarityId];
    const setTag = getCardSetTag(card);
    const printings = getCardPrintings(card.id);
    const defaultPrint = getPrinting(defaultPrintId(card.id));
    const pillCurve = computePillCurve(card);
    const damageSummary = computeDamageSummary(card);
    const levels = computeLevelTable(card);
    const sampleDeck = buildSampleDeckForCard(card.id);
    const matchup = getCardMatchupIntel(card);
    const wxEntry = WX01_ROSTER.find((entry) => entry.cardId === card.id) || null;
    return {
      number: index + 1,
      ...card,
      en,
      rarityId,
      rarity,
      setTag,
      wxNumber: wxEntry ? wxEntry.number : null,
      inWX01: Boolean(wxEntry),
      printings,
      defaultPrint,
      pillCurve,
      damageSummary,
      levels,
      sampleDeck,
      matchup,
      canonicalPath: `/cards/${card.id}/`,
      canonicalUrl: `${SITE_ORIGIN}/cards/${card.id}/`,
    };
  });

  const factions = Object.values(FACTION_META).map((meta) => {
    const engineFaction = FACTIONS[meta.id];
    const members = cards.filter((c) => c.faction === meta.id);
    const showcaseDeck = buildFactionShowcaseDeck(meta.id);
    return {
      ...meta,
      color: engineFaction.color,
      icon: engineFaction.icon,
      bonus: engineFaction.bonus,
      members,
      showcaseDeck,
      canonicalPath: `/factions/${meta.id}/`,
      canonicalUrl: `${SITE_ORIGIN}/factions/${meta.id}/`,
    };
  });

  const baseWorlds = WORLDS.filter((w) => !w.campaign).map((world) => {
    const meta = WORLD_SLUGS.find((item) => item.id === world.id);
    const nodes = NODES.filter((n) => n.worldId === world.id);
    const continuationVolumes = world.id === 'westward'
      ? CAMPAIGN_WORLDS.map((vol) => ({
        ...vol,
        nodes: CAMPAIGN_NODES.filter((n) => n.worldId === vol.id),
      }))
      : [];
    return {
      ...world,
      nameEn: meta.nameEn,
      sourceEn: meta.sourceEn,
      nodes,
      continuationVolumes,
      totalEncounters: nodes.length + continuationVolumes.reduce((sum, v) => sum + v.nodes.length, 0),
      canonicalPath: `/worlds/${world.id}/`,
      canonicalUrl: `${SITE_ORIGIN}/worlds/${world.id}/`,
    };
  });

  const fireMountainWorld = {
    id: FIRE_MOUNTAIN.id,
    name: FIRE_MOUNTAIN.name,
    nameEn: WORLD_SLUGS.find((item) => item.id === 'fire-mountain').nameEn,
    source: '西遊記 · 標準連戰活動',
    sourceEn: 'Journey to the West Standard Activity',
    subtitle: FIRE_MOUNTAIN.subtitle,
    description: FIRE_MOUNTAIN.description,
    map: FIRE_MOUNTAIN.map,
    inscription: '火焰山三連戰圖',
    seal: '焰',
    isActivity: true,
    activity: FIRE_MOUNTAIN,
    nodes: FIRE_MOUNTAIN.stages.map((stage, idx) => ({
      id: stage.id,
      order: idx,
      name: stage.name,
      subtitle: getCard(stage.bossId).title,
      description: stage.description,
      enemyName: getCard(stage.bossId).name,
      tactic: stage.tactic,
      opponentDeck: stage.opponentDeck,
      bossId: stage.bossId,
    })),
    continuationVolumes: [],
    totalEncounters: FIRE_MOUNTAIN.stages.length,
    canonicalPath: `/worlds/${FIRE_MOUNTAIN.id}/`,
    canonicalUrl: `${SITE_ORIGIN}/worlds/${FIRE_MOUNTAIN.id}/`,
  };

  const worlds = [...baseWorlds, fireMountainWorld];

  return {
    rules: RULES,
    stats: {
      totalCards: cards.length,
      originalCards: ORIGINAL_CARD_IDS.length,
      classicCards: CLASSIC_CARD_IDS.length,
      legacyCards: LEGACY_CARD_IDS.length,
      wx01RosterCount: WX01_CARD_IDS.length,
      wx01NewCards: cards.length - LEGACY_CARD_IDS.length,
      wx01PrintingsCount: WX01_PRINTINGS.length,
      totalPrintings: PRINTINGS.length,
      totalEncounters: NODES.length,
      campaignEncounters: CAMPAIGN_NODES.length,
      fireMountainStages: FIRE_MOUNTAIN.stages.length,
      factionsCount: factions.length,
      stopAbilityCount: stopAbilityCards.length,
    },
    cards,
    factions,
    worlds,
    campaignTitle: CAMPAIGN_TITLE,
    packs: {
      price: PACK_PRICE,
      sets: PACK_SETS,
      legacyRules: PACK_RULES,
      wx01Price: WX01_PRICE,
      wx01DryLimit: WX01_DRY_LIMIT,
      wx01Rates: WX01_RATES,
      wx01SealCosts: WX01_SEAL_COSTS,
    },
    rewards: {
      login: LOGIN_REWARD,
      arenaChest: ARENA_CHEST_REWARD,
      weekly: WEEKLY_TASKS,
      maxLevel: MAX_CARD_LEVEL,
    },
  };
}
