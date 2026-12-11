/**
 * Mythseal 60fps PixiJS Multi-Realm Interactive Ink-Scroll World Map (萬象九洲星圖).
 *
 * Features 5 playable classical-literature PvE realms across Mythseal's 4 painted WebP scroll maps,
 * explicit branching & converging routes (岐路抉擇) and a practice chronicle. The player is the
 * Sanctuary's 執令者 (Decision 30 (b), 2026-12-09: 執令者 and the oaths are canon); 執卷人 is
 * the Stage's chronicler-guide, the figurine who walks the atlas and records the 執令者's
 * practice in the Blank Scroll of Ten Thousand Realms (萬象無字卷). Atlas clears stay in the
 * Stage sandbox (stage/sandbox.mjs) and never count as Sanctuary clears.
 */
import * as PIXI from './vendor/pixi.min.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { CAMPAIGN_NODES } from '../campaign-content.mjs';
import { FIRE_MOUNTAIN } from '../activity-content.mjs';
import { STAGE_PALETTES, CARD_SLEEVES } from './palettes.mjs';
import { encounterUnlocks } from './sandbox.mjs';
import { preloadPrintTextures, getPrintTexture } from './card-entity.mjs';
import { t } from '../i18n.mjs';

const SERIF = '"Songti TC", "Noto Serif TC", "STSong", Georgia, serif';
const SANS = '"PingFang TC", "Noto Sans TC", -apple-system, sans-serif';

const MAP_URLS = {
  shanhai: new URL('../assets/derived/display/world-map.webp', import.meta.url).href,
  westward: new URL('../assets/derived/display/maps/westward.webp', import.meta.url).href,
  investiture: new URL('../assets/derived/display/maps/investiture.webp', import.meta.url).href,
  whiteSnake: new URL('../assets/derived/display/maps/white-snake.webp', import.meta.url).href,
};

const NORMAL_URLS = {
  [MAP_URLS.shanhai]: new URL('./art/normals/shanhai-normal.webp', import.meta.url).href,
  [MAP_URLS.westward]: new URL('./art/normals/westward-normal.webp', import.meta.url).href,
  [MAP_URLS.investiture]: new URL('./art/normals/investiture-normal.webp', import.meta.url).href,
  [MAP_URLS.whiteSnake]: new URL('./art/normals/white-snake-normal.webp', import.meta.url).href,
};

const FIGURINE_URLS = {
  lantern: new URL('./art/chronicler-lantern.webp', import.meta.url).href,
  piying: new URL('./art/chronicler-piying.webp', import.meta.url).href,
  crane: new URL('./art/chronicler-crane.webp', import.meta.url).href,
};

/**
 * Narrative framing for the Stage atlas. The player is 執令者, as in the Sanctuary; the Stage
 * adds no protagonist of its own. 執卷人 is the chronicler-guide who records the practice.
 */
export const PROTAGONIST = Object.freeze({
  title: '執令者 · 弈境練習',
  titleEn: 'Sealbearer · Stage practice',
  guide: '執卷人',
  guideEn: 'Chronicler',
  relic: '萬象無字卷',
  relicEn: 'Blank Scroll of Ten Thousand Realms',
  premise: '古卷散佚，許多典籍只記住了最響亮的勝者。執卷人攜一冊《萬象無字卷》陪你——執令者——在弈境的山海與諸子古典中練習落子，記下每條岐路的回聲；練習所得只留在弈境。',
});

/** Concise literary English translations for all 5 realms & 29 branching encounters. */
const EN_REALMS = Object.freeze({
  shanhai: {
    shortTitle: 'Shanhai',
    title: 'Vol. I · Shanhai Awakening',
    source: 'Mythseal Original · Sealbearer Prologue',
    arc: 'At Misty Ferry the Chronicler opens the Blank Scroll for you, Sealbearer: take the northern Flame peaks or southern Moon Lake to gather the four clan seals.',
  },
  westward: {
    shortTitle: 'Westward',
    title: 'Vol. II · Journey Westward',
    source: 'Journey to the West (Ch. 1, 4, 27, 40, 58, 61, 98)',
    arc: 'Voices have faded from the Wordless Scripture. Walk from Flower-Fruit Mtn via White Bone Ridge or Flaming Mountain to Spirit Mountain.',
  },
  investiture: {
    shortTitle: 'Investiture',
    title: 'Vol. III · Lotus of Investiture',
    source: 'Investiture of the Gods (Ch. 14) · Shiji Annals',
    arc: 'An undying lotus flame illuminates a blank destiny roll. Walk with Nezha via Kunlun Peak or Mortal Xiqi to Muye.',
  },
  'white-snake': {
    shortTitle: 'White Snake',
    title: 'Vol. IV · Rain over West Lake',
    source: 'Legend of the White Snake · Strange Tales (Liaozhai)',
    arc: 'A paper umbrella on Broken Bridge binds two realms. Follow Herbal Lane or Jinshan Tide & Lanruo Temple before Leifeng Pagoda.',
  },
  'classics-dream': {
    shortTitle: 'Red Chamber',
    title: 'Vol. V · Dream & Heroes',
    source: 'Dream of the Red Chamber (Ch. 3) · Three Kingdoms · Water Margin',
    arc: 'Inside the Illusory Realm, choose Grand View Garden & Phoenix Pavilion or Jingyang Ridge & Red Cliffs before Wolong’s Grand Board.',
  },
});

const EN_NODES = Object.freeze({
  'mist-gate': {
    title: 'Misty Ferry', branch: 'Start', source: 'Mythseal Original · Awakening',
    opp: 'Ferryman of No Shore · Duying',
    lore: 'A lone lantern sways over the shoreless river. Duying hands the Chronicler the Blank Scroll: "Sealbearer, play four rounds; hear the voices left behind."',
    epilogue: 'Chronicle: The mist parts into two paths—north to Jade Forest & Ember Pass, south across Moon Lake.',
    tactic: 'Practice pill allocation & clan resonance; watch Duying’s power reduction.',
  },
  'jade-forest': {
    title: 'Jade Forest', branch: 'North · Gale', source: 'Four Clans · Grove Timber',
    opp: 'Grove Warden · Cangjiao',
    lore: 'Ancient pines ring with bronze bells. Cangjiao guards the millennium roots, testing whether you can route around heavy defense.',
    epilogue: 'Chronicle: The Grove opens its boughs—restraint is not retreat, but reserving strength for the decisive round.',
    tactic: 'Cangjiao reduces damage taken; avoid slamming your biggest burst into a guard round.',
  },
  'ember-pass': {
    title: 'Ember Pass', branch: 'North · Gale', source: 'Four Clans · Ember Beacon',
    opp: 'Pass Keeper · Chiling',
    lore: 'Basalt stones radiate furnace heat as Chiling spreads cinder wings: "If you cannot answer straight flame, how will you cross Westward fires?"',
    epilogue: 'Chronicle: The embers bow aside. The Chronicler notes Chiling’s lesson: fire yields to those saving pills to strike back.',
    tactic: 'High-damage Ember rush; protect your HP or win ties with lower stars.',
  },
  'sky-palace': {
    title: 'Cloud Steps', branch: 'North · Gale', source: 'Four Clans · Cloud Astrolabe',
    opp: 'Star Arbiter · Qingxiao',
    lore: 'Stairs of cloud rise like an inverted Milky Way. Qingxiao weighs pills like starlight across a calm four-round trial.',
    epilogue: 'Chronicle: The Cloud Arbiter stamps the Blank Scroll with starlight—the northern road stands open to the Abyss Throne.',
    tactic: 'Cloud healing and ability locks; keep pills for the last rounds to close out.',
  },
  'moon-lake': {
    title: 'Moon Lake', branch: 'South · Inquiry', source: 'Four Clans · Moon Reflection',
    opp: 'Mirror Questioner · Shuangli',
    lore: 'Starlight ripples on dark water. Shuangli seals card abilities with a sweep of frost: "Stripped of tricks, what remains of your resolve?"',
    epilogue: 'Chronicle: The lake mirrors the Sealbearer’s face—the Blank Scroll records the move you kept steady under silence.',
    tactic: 'Shuangli & Xuanjian lock abilities; base Power and clean pill math decide the clash.',
  },
  'sea-throne': {
    title: 'Abyss Throne', branch: 'Finale', source: 'Shanhai Finale · Gate of Classics',
    opp: 'Throne Watcher · Xuanjian',
    lore: 'Four currents converge before an empty throne and four glowing literary gates. Xuanjian unrolls a fragment: "Pass here to enter the Classics."',
    epilogue: 'Chronicle: The Abyss Gate swings wide—Westward, Investiture, White Snake, and Red Chamber resonate in the Blank Scroll.',
    tactic: 'All-clan elites; pace your pills for Rounds 3 and 4.',
  },
  'west-huaguo': {
    title: 'Flower-Fruit Mtn', branch: 'Start', source: 'Journey to the West (Ch. 1 & 4)',
    opp: 'Great Sage · Sun Wukong',
    lore: 'A blank scripture page drifts past Water-Curtain Cave. Wukong shoulders his staff and laughs: "Take four rounds with me before you claim the brush!"',
    epilogue: 'Chronicle: The waterfall parts and the Blank Scroll writes its first word: Depart. Wukong vaults toward Chang’an.',
    tactic: 'Wukong locks abilities and hits hard; probe cheaply and commit elsewhere.',
  },
  'west-changan': {
    title: 'Chang’an Vigil', branch: 'Fork', source: 'Journey to the West · Echo Vol. I',
    opp: 'Chang’an Ledger Monk',
    lore: 'The night ledger remembers only the pilgrim, leaving every well-wisher blank. Keep one lantern burning until the first voice returns.',
    epilogue: 'Chronicle: Tang Sanzang writes "May every companion’s road be heard." Ahead fork White Bone Ridge and Fire-Cloud Cave.',
    tactic: 'Low-star companions with healing; plan pill pacing across all four rounds.',
  },
  'west-baigu': {
    title: 'White Bone Ridge', branch: 'North · Inquiry', source: 'Journey to the West (Ch. 27)',
    opp: 'Witness of Three Forms · Baigu',
    lore: 'Three contradictory accounts meet on the cold ridge. Baigu lays all three side by side, asking you not to erase them into one verdict.',
    epilogue: 'Chronicle: Three silhouettes stand distinct in the Blank Scroll. Mountain winds carry echoes toward Six-Eared Woods.',
    tactic: 'Pill refunds, damage reduction, and locks overlap; count remaining pills before Round 4.',
  },
  'west-liuer': {
    title: 'Six-Eared Echo', branch: 'North · Inquiry', source: 'Journey to the West (Ch. 58)',
    opp: 'Namer of Echoes · Six-Eared Macaque',
    lore: 'Two identical pilgrims share the same past yet diverge in every choice. Six-Eared asks you to write his own name—not someone else’s shadow.',
    epilogue: 'Chronicle: Six-Eared signs the scroll as himself. Distant bells ring from Thunderclap Peak.',
    tactic: 'High damage paired with debuffs and damage reduction; make every final pill count.',
  },
  'west-huoyun': {
    title: 'Fire-Cloud Trial', branch: 'South · Flame', source: 'Journey to the West (Ch. 40)',
    opp: 'Red Boy of Fire-Cloud Cave',
    lore: 'A half-scorched family letter curls at the cave mouth. Red Boy steps through Samadhi fire: "Skip the sermon—answer my flame first!"',
    epilogue: 'Chronicle: The greeting is restored to the letter without breaking its seal. Red smoke rises from Flaming Mountain ahead.',
    tactic: 'Explosive Ember burst backed by low-star helpers; preserve HP for later rounds.',
  },
  'west-huoyan': {
    title: 'Flaming Mountain', branch: 'South · Flame', source: 'Journey to the West (Ch. 59–61)',
    opp: 'Bull Demon King & Iron Fan',
    lore: 'No more testing—Bull Demon King and Princess Iron Fan hold the fiery pass. Borrow a wind to cross without stealing their unspoken care.',
    epilogue: 'Chronicle: One sweep of the Banana Fan parts the heat. Both sides walk forward on their own feet.',
    tactic: 'Sustained power, healing, and heavy damage pressure; save pills for the closing clash.',
  },
  'west-lingshan': {
    title: 'Spirit Mountain', branch: 'Finale', source: 'Journey to the West (Ch. 98)',
    opp: 'Keeper of All Voices · Wukong',
    lore: 'Thunderclap Hall saves seats for perfect victors, while water-bearers wait outside. Play four last rounds to decide whose voices remain.',
    epilogue: 'Chronicle: Extra seats appear beyond the hall. The Wordless Scripture stays open—Title "Heard All Voices" earned.',
    tactic: 'Full mixed gauntlet combining reduction, heals, locks, and pill recovery.',
  },
  'gods-chentang': {
    title: 'Chentang Pass', branch: 'Start', source: 'Investiture of the Gods (Ch. 14)',
    opp: 'Lotus Fire · Nezha',
    lore: 'Night tides carry an undying lotus ember. Nezha spins his Wind-Fire Wheels: "If fate was written by others, burn the roll and write anew!"',
    epilogue: 'Chronicle: The sea calms as the lotus flame steadies. Ahead divide the sky path to Kunlun and the mortal road to Xiqi.',
    tactic: 'Nezha adds +8 Attack even at 0 pills; read early tempo carefully.',
  },
  'gods-kunlun': {
    title: 'Kunlun Terrace', branch: 'North · Heaven', source: 'Shiji · Annals of the Five Emperors',
    opp: 'Cloud Sovereign · Yellow Emperor',
    lore: 'Amid jade mist, the Yellow Emperor unrolls an empty Investiture roster: "If only victors ascend, who keeps a lamp for ordinary travelers?"',
    epilogue: 'Chronicle: The roster adds no divine rank yet reflects the dawn breaking over Muye.',
    tactic: 'Healing from Yellow Emperor & Confucius plus Zhuge Liang’s attack debuff—avoid slow attrition.',
  },
  'gods-xiqi': {
    title: 'Xiqi Campfire', branch: 'South · Mortal', source: 'Investiture · Night Watch of Xiqi',
    opp: 'Lantern Keeper · Guan Yu',
    lore: 'No general wins forever. Guan Yu sits beside the cooking fires: "Answer this oath of loyalty before speaking of destiny."',
    epilogue: 'Chronicle: Morning hearth smoke rises over Xiqi; the lotus flame remembers a lantern lit purely for mortals.',
    tactic: 'Direct-damage pressure; counter with damage reduction or refund-on-loss.',
  },
  'gods-xingtan': {
    title: 'Apricot Altar', branch: 'South · Mortal', source: 'Shiji · House of Confucius',
    opp: 'Sage of the Altar · Confucius',
    lore: 'Soft rain falls on apricot blossoms. Confucius sets the stones: "Never mind omens—show me how you weigh advance and restraint."',
    epilogue: 'Chronicle: Low-star harmony rivals titans. The Chronicler records "Harmony Without Uniformity" as you march toward Muye.',
    tactic: 'All low-star tactical roster—lower stars win Attack ties, with constant heals & debuffs.',
  },
  'gods-muye': {
    title: 'Muye Gale', branch: 'Finale', source: 'Investiture Finale · Pangu Creation Myth',
    opp: 'World-Shaper · Pangu',
    lore: 'The final wind lifts the last page. Pangu stands between sky and earth: "Dare you place mortal names at the top of the scroll?"',
    epilogue: 'Chronicle: The lotus flame becomes a steady mortal lamp; beyond every divine list, the human world shines bright.',
    tactic: 'Pangu’s 7 base damage threatens instant KOs—lock his Power bonus or dodge his big bid.',
  },
  'snake-bridge': {
    title: 'Broken Bridge', branch: 'Start', source: 'Legend of the White Snake · Borrowed Umbrella',
    opp: 'Umbrella Keeper · Shuangli',
    lore: 'Qingming rain beads on the stone board. Shuangli tilts the paper umbrella: "This sheltered two worlds—learn the rhythm of rain first."',
    epilogue: 'Chronicle: Raindrops catch two lanterns—herbal fragrance down the lane, and temple bells from Jinshan.',
    tactic: 'Moon control and damage reduction; keep high base-Power cards ready against locks.',
  },
  'snake-herbal': {
    title: 'Herbal Lane', branch: 'North · Remedy', source: 'White Snake · Bao’an Apothecary',
    opp: 'Apothecary · Yaoheng',
    lore: 'Sweet medicine drifts down cobblestone alleys. Yaoheng weighs herbs beside the board: "Healing and play obey one law—never spend every breath at once."',
    epilogue: 'Chronicle: A spring note is tied to the umbrella handle, pointing toward Leifeng Pagoda at dusk.',
    tactic: 'Heavy healing and mitigation; calculate lethal lines and use Fury decisively.',
  },
  'snake-jinshan': {
    title: 'Jinshan Tide', branch: 'South · Tide', source: 'White Snake · Flood of Jinshan Temple',
    opp: 'Tide Listener · Duying',
    lore: 'River waves thunder beside temple bells. Duying whispers: "Surging tides tempt you to bet every pill—forgetting who remains at low water."',
    epilogue: 'Chronicle: As the river ebbs, stone steps reveal lantern light leading into Lanruo Woods.',
    tactic: 'Power debuffs and pill refunds interlock; don’t gift free +2 pill rebounds.',
  },
  'snake-lanruo': {
    title: 'Lanruo Lantern', branch: 'South · Tide', source: 'Strange Tales (Liaozhai) · Lanruo Temple',
    opp: 'Dream Weaver · Zhimeng',
    lore: 'A quiet lantern flickers in the ruined shrine as lute notes drift past paper screens: "Between spirit and mortal, whose oath outlasts dawn?"',
    epilogue: 'Chronicle: The lamp sparks and stamps a moonlit Liaozhai seal onto the Blank Scroll. Leifeng Pagoda looms by the lake.',
    tactic: 'Moon clan synergy stacks debuffs; track the enemy’s banked late-round pills.',
  },
  'snake-pagoda': {
    title: 'Leifeng Pagoda', branch: 'Finale', source: 'White Snake Finale · Evening Pagoda',
    opp: 'Pagoda Guardian · Guanyin Aspect',
    lore: 'Sunset gilds West Lake before one last eternal lamp: "Will you spend your final pills to conquer, or to leave a path home?"',
    epilogue: 'Chronicle: The oiled-paper umbrella returns to waiting hands—and the story keeps one unlocked door.',
    tactic: 'Guanyin & Lin Daiyu pair dual damage reduction with locks; hold your key card back to ambush Round 4.',
  },
  'dream-daiyu': {
    title: 'Bamboo Pavilion', branch: 'Start', source: 'Dream of the Red Chamber (Ch. 3)',
    opp: 'Rain Listener · Lin Daiyu',
    lore: 'Rain drips off green bamboo onto fresh ink. Lin Daiyu looks up: "One who watches every step—where will you place your heart across four moves?"',
    epilogue: 'Chronicle: Petal shadows split two ways—north to Rongguo Manor & Phoenix Pavilion, south to Jingyang Ridge & Red Cliffs.',
    tactic: 'Daiyu’s defense pairs with Diaochan’s debuff; chip steadily rather than over-committing.',
  },
  'dream-xifeng': {
    title: 'Phoenix Ledger', branch: 'North · Garden', source: 'Dream of the Red Chamber (Ch. 3)',
    opp: 'Master of Accounts · Wang Xifeng',
    lore: 'Laughter arrives before her crimson-gold phoenix hairpin. Wang Xifeng flicks an abacus: "Lose one round? I’ll bill the pills right back!"',
    epilogue: 'Chronicle: Even the sharpest ledger bends before a Sealbearer who holds cards back. Lute music rises deeper in the court.',
    tactic: 'Multiple refund-on-loss cards—never overbid into a card that refunds 2 pills.',
  },
  'dream-diaochan': {
    title: 'Phoenix Pavilion', branch: 'North · Garden', source: 'Romance of the Three Kingdoms (Ch. 8)',
    opp: 'Parting Strings · Diaochan',
    lore: 'Music halts beneath the moonlit pavilion. Diaochan folds her sleeve: "Warlords clash by force, yet easing one point of Power turns the whole tide."',
    epilogue: 'Chronicle: Softness unravels brute strength. Lanterns converge on Zhuge Liang’s thatched pavilion.',
    tactic: 'Diaochan & Duying stack Power reduction, shrinking pill multipliers—high base Power shines.',
  },
  'dream-shuihu': {
    title: 'Jingyang Ridge', branch: 'South · Heroes', source: 'Water Margin (Ch. 6 & 22)',
    opp: 'Wu Song & Lu Zhishen',
    lore: 'Pine winds roar as Wu Song’s staff and Lu Zhishen’s iron rod bar the ridge: "No tricks—trade four honest blows with us!"',
    epilogue: 'Chronicle: Both heroes toss their wine bowls laughing. River drums summon you toward Red Cliffs.',
    tactic: 'Raw offensive brawl (+2 Power, +2 Damage); answer with damage reduction or locks.',
  },
  'dream-sanguo': {
    title: 'Red Cliffs Oath', branch: 'South · Heroes', source: 'Romance of the Three Kingdoms (Ch. 1)',
    opp: 'Oath of Honor · Guan Yu',
    lore: 'Before the fire-ships sail, Guan Yu rests a hand on Green Dragon Crescent Blade: "One oath, no regret—play for the whole campaign, not one boast."',
    epilogue: 'Chronicle: Crescent steel reflects the river glow as Guan Yu gestures toward the Star Pavilion.',
    tactic: 'Balanced martial & tactical lineup; beware Guan Yu boosted by Ember clan resonance.',
  },
  'dream-zhuge': {
    title: 'Wolong’s Board', branch: 'Finale', source: 'Three Kingdoms (Ch. 38) · Grand Assembly',
    opp: 'Sleeping Dragon · Zhuge Liang',
    lore: 'Bamboo shadows sway as Zhuge Liang sweeps his feather fan across all five realms’ legends: "Sign your own Mythseal with this final match."',
    epilogue: 'Chronicle: The feather fan closes under a sky of stars—all five literary volumes live inside the Blank Scroll.',
    tactic: 'All-star Classics finale mixing debuffs, locks, refunds, mitigation, and healing.',
  },
});

const EN_MAT_NAMES = Object.freeze({
  obsidian: 'Sajin Obsidian',
  scroll: 'Xuan Ink Scroll',
  vermilion: 'Carved Vermilion',
  indigo: 'Dunhuang Lapis',
  brocade: 'Suzhou Damask',
  jade: 'Song Ge Celadon',
});

const EN_SLEEVE_NAMES = Object.freeze({
  'ming-gold': 'Obsidian Cloud',
  'westward-scroll': 'Westward Scroll',
  'fire-phoenix': 'Ember Phoenix',
  'liaozhai-moon': 'Lanruo Lantern',
  'honglou-petal': 'Begonia Brocade',
});

/**
 * 5 Playable PvE Realms · 29 Branching Encounters (all 8-card opponent decks validated <= 25★).
 * Every node carries classical literature citations (docs/CLASSICAL-SOURCES.md), protagonist arrival
 * copy, tactical guidance, and an unlockable victory epilogue (行者手記).
 */
export const STAGE_REALMS = [
  {
    id: 'shanhai',
    index: 0,
    seal: '山',
    shortTitle: '山海初行',
    title: '卷一 · 山海初行',
    source: '萬象原創 · 執令者序篇',
    protagonistArc: '執令者於霧隱渡口遇上執卷人，借無字古卷記下北路赤焰與南路鏡月的每一局，集齊四族印記方啟古典大門。',
    mapUrl: MAP_URLS.shanhai,
    mapTint: 0xffffff,
    matKey: 'obsidian',
    sleeveKey: 'ming-gold',
    accentHex: '#e6be6e',
    edges: [
      ['mist-gate', 'jade-forest'],
      ['jade-forest', 'ember-pass'],
      ['ember-pass', 'sky-palace'],
      ['sky-palace', 'sea-throne'],
      ['mist-gate', 'moon-lake'],
      ['moon-lake', 'sea-throne'],
    ],
    nodes: [
      {
        id: 'mist-gate',
        title: '霧隱渡口',
        subtitle: '序章 · 渡影試燈',
        sourceRef: '萬象原創 · 渡口啟程',
        branchTag: '起點',
        x: 0.13,
        y: 0.56,
        bossId: 'duying',
        bossPrintId: 'legacy/duying',
        opponentName: '無岸舟人 · 渡影',
        opponentDeck: ['duying', 'qingxiao', 'yaoheng', 'cuixian', 'yunya', 'yanxin', 'shuangli', 'cangjiao'], // 23★
        opponentPrints: {},
        lore: '沒有岸的河上孤燈微晃。渡影將《萬象無字卷》交到執卷人手上，對執令者說：「先落四子，看你能否在進退間聽見他人的聲音。」',
        epilogue: '行者手記：霧散處分出南北兩道——北赴青玉森庭與赤燼關，南渡鏡月澤。古卷扉頁浮現第一枚印記。',
        tactic: '初試仙丹分配與同族共鳴；留意渡影的減力效果。',
        matKey: 'obsidian',
        sleeveKey: 'ming-gold',
        rewardCoins: 120,
        presetFallback: 'starter',
      },
      {
        id: 'jade-forest',
        title: '青玉森庭',
        subtitle: '北岐一 · 聽風尋跡',
        sourceRef: '山海四族 · 森羅古木',
        branchTag: '北路 · 烈風',
        x: 0.31,
        y: 0.30,
        bossId: 'cangjiao',
        bossPrintId: 'legacy/cangjiao',
        opponentName: '青玉巡林者 · 蒼角',
        opponentDeck: ['cangjiao', 'cuixian', 'yunya', 'qingxiao', 'yanxin', 'duying', 'yaoheng', 'kongzi'], // 21★
        opponentPrints: {},
        lore: '古木成陣，林間銅鈴隨風而響。蒼角以厚甲護住千年根脈，試探你是否懂得繞開硬碰硬的鋒芒。',
        epilogue: '行者手記：森羅古木讓出林徑。原來「守」並非退縮，而是替下一回合留下餘氣。',
        tactic: '蒼角具減傷效果；別把最高爆發正面撞在減傷局。',
        matKey: 'jade',
        sleeveKey: 'ming-gold',
        rewardCoins: 135,
        presetFallback: 'starter',
      },
      {
        id: 'ember-pass',
        title: '赤燼關',
        subtitle: '北岐二 · 向火而行',
        sourceRef: '山海四族 · 赤燼烽燧',
        branchTag: '北路 · 烈風',
        x: 0.53,
        y: 0.24,
        bossId: 'chiling',
        bossPrintId: 'legacy/chiling',
        opponentName: '赤燼關守 · 赤翎',
        opponentDeck: ['chiling', 'jinlin', 'yanxin', 'qingxiao', 'cuixian', 'yunya', 'duying', 'yaoheng'], // 24★
        opponentPrints: {},
        lore: '玄石炙熱如炭，赤翎張開燼羽擋住關隘：「若連這把直火都接不住，又如何踏進西行與封神的烈焰？」',
        epilogue: '行者手記：赤燼關火勢收斂。執卷人記下赤翎一句話——「敢於留丹反擊者，火亦讓路。」',
        tactic: '赤燼高傷快攻；保留血線或以低星同攻奪回先手。',
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 155,
        presetFallback: 'starter',
      },
      {
        id: 'sky-palace',
        title: '雲闕天階',
        subtitle: '北岐三 · 拾級問天',
        sourceRef: '山海四族 · 雲闕星軌',
        branchTag: '北路 · 烈風',
        x: 0.72,
        y: 0.29,
        bossId: 'qingxiao',
        bossPrintId: 'legacy/qingxiao',
        opponentName: '雲闕司星 · 青霄',
        opponentDeck: ['qingxiao', 'yaoheng', 'xuanjian', 'yunya', 'cuixian', 'yanxin', 'duying', 'kongzi'], // 22★
        opponentPrints: {},
        lore: '雲端長階如星河倒懸。青霄執丹秤量天意，邀你在星輝共鳴間較量四局定力。',
        epilogue: '行者手記：雲闕司星為無字卷蓋下星印，北路三境全通，直指歸墟王座。',
        tactic: '雲闕回復與封鎖兼備；為後兩局保留仙丹，鎖定勝局。',
        matKey: 'jade',
        sleeveKey: 'ming-gold',
        rewardCoins: 170,
        presetFallback: 'starter',
      },
      {
        id: 'moon-lake',
        title: '鏡月澤',
        subtitle: '南岐 · 照見本心',
        sourceRef: '山海四族 · 月隱倒影',
        branchTag: '南路 · 問心',
        x: 0.45,
        y: 0.69,
        bossId: 'shuangli',
        bossPrintId: 'legacy/shuangli',
        opponentName: '鏡月問心人 · 霜璃',
        opponentDeck: ['shuangli', 'zhimeng', 'duying', 'xuanjian', 'yanxin', 'cuixian', 'yunya', 'diaochan'], // 23★
        opponentPrints: {},
        lore: '星河倒映澤面，真假難辨。霜璃一揮寒袖封住異能：「剝去天賦之後，你的落子還剩多少本心？」',
        epilogue: '行者手記：澤面映出執令者自己的身影——無字卷從不替人決定真假，只記住你未曾動搖的那一著。',
        tactic: '霜璃與玄箋皆能封鎖技能；基礎力量與仙丹分配最關鍵。',
        matKey: 'indigo',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 160,
        presetFallback: 'starter',
      },
      {
        id: 'sea-throne',
        title: '歸墟王座',
        subtitle: '卷一終章 · 萬象歸一',
        sourceRef: '山海終境 · 啟卷通古',
        branchTag: '終章',
        x: 0.86,
        y: 0.54,
        bossId: 'xuanjian',
        bossPrintId: 'legacy/xuanjian',
        opponentName: '歸墟守望者 · 玄箋',
        opponentDeck: ['xuanjian', 'jinlin', 'cangjiao', 'shuangli', 'yaoheng', 'yanxin', 'cuixian', 'yunya'], // 24★
        opponentPrints: {},
        lore: '山海盡頭四流匯聚，空著的王座旁懸著四卷古書光門。玄箋展開殘卷：「過了此關，你便可步入西遊、封神、白蛇與紅樓。」',
        epilogue: '行者手記：歸墟之門洞開！四冊典籍在卷中齊鳴，執令者的遠行正式啟程，執卷人一路記下。',
        tactic: '四族菁英合陣；結合前幾關所學，守住關鍵第三、四局。',
        matKey: 'jade',
        sleeveKey: 'ming-gold',
        rewardCoins: 220,
        presetFallback: 'starter',
      },
    ],
  },
  {
    id: 'westward',
    index: 1,
    seal: '行',
    shortTitle: '西遊雲路',
    title: '卷二 · 西遊雲路',
    source: '《西遊記》第一、四、廿七、五十八、六十一、九十八回',
    protagonistArc: '取經歸來後無字經失去沿途人聲。執令者自花果山與長安出發，執卷人隨行記錄；可擇北道「白骨與六耳問心」或南道「火焰山借扇」，終匯靈山雷音。',
    mapUrl: MAP_URLS.westward,
    mapTint: 0xffffff,
    matKey: 'scroll',
    sleeveKey: 'westward-scroll',
    accentHex: '#d9a441',
    edges: [
      ['west-huaguo', 'west-changan'],
      ['west-changan', 'west-baigu'],
      ['west-baigu', 'west-liuer'],
      ['west-liuer', 'west-lingshan'],
      ['west-changan', 'west-huoyun'],
      ['west-huoyun', 'west-huoyan'],
      ['west-huoyan', 'west-lingshan'],
    ],
    nodes: [
      {
        id: 'west-huaguo',
        title: '花果山',
        subtitle: '水簾初約 · 齊天試棍',
        sourceRef: '《西遊記》第一、四回 · 水簾齊天',
        branchTag: '起點',
        x: 0.14,
        y: 0.62,
        bossId: 'wukong',
        bossPrintId: 'wx01-005-ink1',
        opponentName: '齊天行者 · 孫悟空',
        opponentDeck: ['wukong', 'bailong', 'tangsanzang', 'wujing', 'huangfeng', 'baigu', 'cuixian', 'yanxin'], // 19★
        opponentPrints: { wukong: 'wx01-005-ink1', bailong: 'wx01-002-aa1', tangsanzang: 'wx01-001-laa1' },
        lore: '水簾洞前落下一頁空白經文。齊天大聖扛起金箍棒大笑：「經文失了聲音？先接俺老孫四回合，看看你配不配執這支筆！」',
        epilogue: '行者手記：水簾分開，無字經映出第一筆「出發」。大聖翻身躍雲，指向長安夜燈。',
        tactic: '孫悟空封鎖技能且傷害高；用低丹探路，把大招留給其餘回合。',
        matKey: 'scroll',
        sleeveKey: 'westward-scroll',
        rewardCoins: 140,
        presetFallback: 'westward',
      },
      {
        id: 'west-changan',
        title: '長安夜札',
        subtitle: '續卷一 · 同行初誓',
        sourceRef: '《西遊記》啟發 · 萬象續卷一',
        branchTag: '分岐口',
        x: 0.28,
        y: 0.44,
        bossId: 'tangsanzang',
        bossPrintId: 'wx01-001-laa1',
        opponentName: CAMPAIGN_NODES[0].enemyName,
        opponentDeck: [...CAMPAIGN_NODES[0].opponentDeck],
        opponentPrints: { tangsanzang: 'wx01-001-laa1', bailong: 'wx01-002-aa1', bajie: 'wx01-013-aa1' },
        lore: CAMPAIGN_NODES[0].description,
        epilogue: '行者手記：唐三藏在燈下寫下「願聽見每個人的路」。前方現出雙岔——北往白骨嶺辨真假，南赴火雲洞借芭蕉風。',
        tactic: CAMPAIGN_NODES[0].tactic,
        matKey: 'scroll',
        sleeveKey: 'westward-scroll',
        rewardCoins: 155,
        presetFallback: 'westward',
      },
      {
        id: 'west-baigu',
        title: '白骨三相',
        subtitle: '北岐一 · 嶺前口供',
        sourceRef: '《西遊記》第廿七回 · 三戲取經人',
        branchTag: '北路 · 問心線',
        x: 0.47,
        y: 0.27,
        bossId: 'baigu',
        bossPrintId: 'wx01-009-laa1',
        opponentName: CAMPAIGN_NODES[23].enemyName,
        opponentDeck: [...CAMPAIGN_NODES[23].opponentDeck],
        opponentPrints: { baigu: 'wx01-009-laa1', liuer: 'wx01-012-ink1', tieshan: 'wx01-010-aa1' },
        lore: CAMPAIGN_NODES[23].description,
        epilogue: '行者手記：白骨嶺不再只留一句評語。三道人影各自成行，山風把腳步引向六聲林口。',
        tactic: CAMPAIGN_NODES[23].tactic,
        matKey: 'indigo',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 180,
        presetFallback: 'westward',
      },
      {
        id: 'west-liuer',
        title: '真假同行',
        subtitle: '北岐二 · 六耳留名',
        sourceRef: '《西遊記》第五十八回 · 二心攪亂乾坤',
        branchTag: '北路 · 問心線',
        x: 0.67,
        y: 0.25,
        bossId: 'liuer',
        bossPrintId: 'wx01-012-ink1',
        opponentName: CAMPAIGN_NODES[39].enemyName,
        opponentDeck: [...CAMPAIGN_NODES[39].opponentDeck],
        opponentPrints: { liuer: 'wx01-012-ink1', wukong: 'wx01-005-tr1', tieshan: 'wx01-010-aa1' },
        lore: CAMPAIGN_NODES[39].description,
        epilogue: '行者手記：六耳獼猴終於在卷末寫下自己的名字，不再做誰的影子。雷音鐘聲自雲端傳來。',
        tactic: CAMPAIGN_NODES[39].tactic,
        matKey: 'scroll',
        sleeveKey: 'westward-scroll',
        rewardCoins: 210,
        presetFallback: 'westward',
      },
      {
        id: 'west-huoyun',
        title: '火雲試焰',
        subtitle: '南岐一 · 三昧初燃',
        sourceRef: '《西遊記》第四十回 · 紅孩兒火雲洞',
        branchTag: '南路 · 火焰線',
        x: 0.47,
        y: 0.69,
        bossId: 'honghaier',
        bossPrintId: 'wx01-006-base',
        opponentName: '火雲聖嬰 · 紅孩兒',
        opponentDeck: [...FIRE_MOUNTAIN.stages[0].opponentDeck],
        opponentPrints: { bailong: 'wx01-002-aa1' },
        lore: '一封未燒完的家書捲在火雲洞口。紅孩兒踏火而來：「少拿大道理壓我，先贏下這三昧真火再說！」',
        epilogue: '行者手記：稱呼補回家書，火勢暫歇。前路赤煙滾滾，翠雲山與積雷洞近在咫尺。',
        tactic: FIRE_MOUNTAIN.stages[0].tactic,
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 185,
        presetFallback: 'westward',
      },
      {
        id: 'west-huoyan',
        title: '火焰山赤嶺',
        subtitle: '南岐二 · 借扇破火',
        sourceRef: '《西遊記》第五十九至六十一回 · 三調芭蕉扇',
        branchTag: '南路 · 火焰線',
        x: 0.67,
        y: 0.67,
        bossId: 'niumowang',
        bossPrintId: 'wx01-015-laa1',
        opponentName: '大力牛魔王 · 鐵扇同陣',
        opponentDeck: [...FIRE_MOUNTAIN.stages[2].opponentDeck],
        opponentPrints: { niumowang: 'wx01-015-laa1', bajie: 'wx01-013-aa1', bailong: 'wx01-002-aa1' },
        lore: FIRE_MOUNTAIN.stages[2].description,
        epilogue: '行者手記：芭蕉一扇，熱浪分作兩岸。你借走了過山的風，卻沒有奪走他們的牽掛。',
        tactic: FIRE_MOUNTAIN.stages[2].tactic,
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 240,
        presetFallback: 'westward',
      },
      {
        id: 'west-lingshan',
        title: '萬聲歸卷',
        subtitle: '西遊終章 · 雷音空席',
        sourceRef: '《西遊記》第九十八回 · 猿熟馬馴脫殼',
        branchTag: '終章',
        x: 0.87,
        y: 0.46,
        bossId: 'wukong',
        bossPrintId: 'wx01-005-tr1',
        opponentName: CAMPAIGN_NODES[47].enemyName,
        opponentDeck: [...CAMPAIGN_NODES[47].opponentDeck],
        opponentPrints: { wukong: 'wx01-005-tr1', liuer: 'wx01-012-ink1', guanyin: 'wx01-003-aa1', baigu: 'wx01-009-laa1' },
        lore: CAMPAIGN_NODES[47].description,
        epilogue: '行者手記：雷音殿外添了送水與修船人的席位。無字真經仍有留白，卻不再寂靜——稱號「聽見萬聲」已錄卷。',
        tactic: CAMPAIGN_NODES[47].tactic,
        matKey: 'scroll',
        sleeveKey: 'westward-scroll',
        rewardCoins: 300,
        presetFallback: 'westward',
      },
    ],
  },
  {
    id: 'investiture',
    index: 2,
    seal: '蓮',
    shortTitle: '封神蓮火',
    title: '卷三 · 封神蓮火',
    source: '《封神演義》第十四回 · 《史記》五帝本紀與孔子世家',
    protagonistArc: '一朵不肯熄滅的蓮火映出空名冊。執令者自陳塘海口與哪吒同行，抉擇「昆崙問命」或「人間杏壇」，最後在牧野長風為凡人寫下歸途。',
    mapUrl: MAP_URLS.investiture,
    mapTint: 0xffffff,
    matKey: 'vermilion',
    sleeveKey: 'fire-phoenix',
    accentHex: '#e36a4a',
    edges: [
      ['gods-chentang', 'gods-kunlun'],
      ['gods-kunlun', 'gods-muye'],
      ['gods-chentang', 'gods-xiqi'],
      ['gods-xiqi', 'gods-xingtan'],
      ['gods-xingtan', 'gods-muye'],
    ],
    nodes: [
      {
        id: 'gods-chentang',
        title: '陳塘海口',
        subtitle: '封神序幕 · 蓮花化身',
        sourceRef: '《封神演義》第十四回 · 蓮火乾坤圈',
        branchTag: '起點',
        x: 0.14,
        y: 0.60,
        bossId: 'nezha',
        bossPrintId: 'legacy/nezha',
        opponentName: '蓮火飛輪 · 哪吒',
        opponentDeck: ['nezha', 'yanxin', 'chiling', 'qingxiao', 'yaoheng', 'kongzi', 'cuixian', 'yunya'], // 21★
        opponentPrints: {},
        lore: '東海夜潮托來一朵不滅蓮火。哪吒腳踏風火輪，乾坤圈映亮空名冊：「命數若由旁人寫死，便燒了這卷重來！」',
        epilogue: '行者手記：潮聲漸平，蓮火在掌中站穩。雲路分兩途——上登昆崙問天命，或入西岐守人間燈火。',
        tactic: '哪吒自帶攻擊 +8，零丹亦有先聲優勢；留意前兩局節奏。',
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 150,
        presetFallback: 'classics',
      },
      {
        id: 'gods-kunlun',
        title: '昆崙雲臺',
        subtitle: '天路岐途 · 軒轅御世',
        sourceRef: '《史記 · 五帝本紀》涿鹿雲官與空名冊',
        branchTag: '北路 · 問天線',
        x: 0.48,
        y: 0.27,
        bossId: 'huangdi',
        bossPrintId: 'legacy/huangdi',
        opponentName: '軒轅雲官 · 黃帝',
        opponentDeck: ['huangdi', 'qingxiao', 'zhugeliang', 'yaoheng', 'kongzi', 'yunya', 'cuixian', 'yanxin'], // 21★
        opponentPrints: {},
        lore: '玉階雲霧間，黃帝以雲命官、展開未署名的封神冊：「若勝者必登神榜，誰來替平凡的歸鄉者掌燈？」',
        epilogue: '行者手記：雲臺名冊未添一字，卻映照出遠方牧野的黎明。',
        tactic: '黃帝與孔子勝後回血，諸葛亮壓低我方攻擊；切忌拖入被動消耗。',
        matKey: 'obsidian',
        sleeveKey: 'ming-gold',
        rewardCoins: 195,
        presetFallback: 'classics',
      },
      {
        id: 'gods-xiqi',
        title: '西岐營火',
        subtitle: '人間岐途一 · 守住炊煙',
        sourceRef: '《封神演義》啟發 · 西岐長夜',
        branchTag: '南路 · 人間線',
        x: 0.39,
        y: 0.69,
        bossId: 'guanyu',
        bossPrintId: 'legacy/guanyu',
        opponentName: '西岐持燈客 · 關羽',
        opponentDeck: ['guanyu', 'nezha', 'luzhishen', 'yanxin', 'cuixian', 'yunya', 'kongzi', 'bailong'], // 19★
        opponentPrints: {},
        lore: '營火旁沒有常勝將軍。守營者抱刀而坐，只為讓城內百姓安睡一夜：「先贏過這股義氣，再談何謂正道。」',
        epilogue: '行者手記：帳外升起第一縷炊煙。蓮火記住了這盞不為封神、只為歸人的夜燈。',
        tactic: '直傷陣容凌厲；善用減傷或敗北回丹反搶後手。',
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 175,
        presetFallback: 'classics',
      },
      {
        id: 'gods-xingtan',
        title: '杏壇問道',
        subtitle: '人間岐途二 · 禮樂明心',
        sourceRef: '《史記 · 孔子世家》周遊問禮',
        branchTag: '南路 · 人間線',
        x: 0.64,
        y: 0.65,
        bossId: 'kongzi',
        bossPrintId: 'legacy/kongzi',
        opponentName: '杏壇問道 · 孔子',
        opponentDeck: ['kongzi', 'zhugeliang', 'yaoheng', 'lindaiyu', 'diaochan', 'yunya', 'cuixian', 'tangsanzang'], // 18★
        opponentPrints: {},
        lore: '杏花微雨，琴聲徐徐。夫子推來棋案：「不語怪力亂神，唯看四局之間，君子如何取捨進退。」',
        epilogue: '行者手記：低星齊心亦能勝巨靈。執卷人在無字卷記下「和而不同」，執令者舉步前往牧野。',
        tactic: '全低星技巧陣：同攻時低星先勝，且回血與減力頻仍！',
        matKey: 'jade',
        sleeveKey: 'ming-gold',
        rewardCoins: 190,
        presetFallback: 'classics',
      },
      {
        id: 'gods-muye',
        title: '牧野長風',
        subtitle: '封神終章 · 開天問卷',
        sourceRef: '《封神演義》終卷 · 《西遊記》第一回盤古破混沌',
        branchTag: '終章',
        x: 0.86,
        y: 0.44,
        bossId: 'pangu',
        bossPrintId: 'legacy/pangu',
        opponentName: '開天守卷巨靈 · 盤古',
        opponentDeck: ['pangu', 'nezha', 'huangdi', 'guanyu', 'kongzi', 'lindaiyu', 'cuixian', 'yanxin'], // 24★
        opponentPrints: {},
        lore: '長風捲起最後一頁。盤古巨影立於清濁交界，問執令者：「開天闢地以來皆論強弱，你敢把凡人的名字寫在榜首嗎？」',
        epilogue: '行者手記：蓮火化作長燈，封神空卷合攏——名冊之外，人間依舊明亮。',
        tactic: '盤古 7 點基礎傷害極具威脅；封鎖其力量加乘或避開其爆發局！',
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 280,
        presetFallback: 'classics',
      },
    ],
  },
  {
    id: 'white-snake',
    index: 3,
    seal: '雨',
    shortTitle: '白蛇煙雨',
    title: '卷四 · 白蛇煙雨',
    source: '《白蛇傳》斷橋借傘／水漫金山／雷峰塔 · 《聊齋誌異》映照',
    protagonistArc: '西湖煙雨中一把遺落油紙傘繫著未完之約。執令者可走「保安堂藥香線」或「金山潮寺與蘭若夜燈線」，於雷峰暮塔前為相逢留一扇門。',
    mapUrl: MAP_URLS.whiteSnake,
    mapTint: 0xffffff,
    matKey: 'indigo',
    sleeveKey: 'liaozhai-moon',
    accentHex: '#6395e6',
    edges: [
      ['snake-bridge', 'snake-herbal'],
      ['snake-herbal', 'snake-pagoda'],
      ['snake-bridge', 'snake-jinshan'],
      ['snake-jinshan', 'snake-lanruo'],
      ['snake-lanruo', 'snake-pagoda'],
    ],
    nodes: [
      {
        id: 'snake-bridge',
        title: '西湖斷橋',
        subtitle: '煙雨序幕 · 借傘逢雨',
        sourceRef: '《白蛇傳》遊湖借傘',
        branchTag: '起點',
        x: 0.14,
        y: 0.62,
        bossId: 'shuangli',
        bossPrintId: 'legacy/shuangli',
        opponentName: '斷橋持傘人 · 霜璃',
        opponentDeck: ['shuangli', 'duying', 'lindaiyu', 'yaoheng', 'kongzi', 'yunya', 'cuixian', 'diaochan'], // 19★
        opponentPrints: {},
        lore: '清明細雨落在青石棋案。持傘人輕轉傘骨：「這把傘曾替兩段天地遮雨。若想尋回失主，先聽懂雨中的進退。」',
        epilogue: '行者手記：傘沿水珠折射兩處燈火——一處是巷尾保安堂藥香，一處是江心金山寺鐘聲。',
        tactic: '月隱控場與減傷兼具；留意霜璃封技後保留基礎高力戰卡。',
        matKey: 'indigo',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 150,
        presetFallback: 'starter',
      },
      {
        id: 'snake-herbal',
        title: '藥香長巷',
        subtitle: '北岐 · 保安堂春信',
        sourceRef: '《白蛇傳》保安堂懸壺濟世',
        branchTag: '北路 · 藥香線',
        x: 0.48,
        y: 0.28,
        bossId: 'yaoheng',
        bossPrintId: 'legacy/yaoheng',
        opponentName: '藥廬問診人 · 曜衡',
        opponentDeck: ['yaoheng', 'guanyin', 'zhenyuan', 'tangsanzang', 'kongzi', 'yunya', 'lindaiyu', 'bailong'], // 21★
        opponentPrints: {},
        lore: '青石長巷飄滿草藥清香。問診人一邊秤藥一邊落子：「救人與對弈同道——切莫在一回合耗盡所有生氣。」',
        epilogue: '行者手記：藥紙封好，一箋春信繫上傘柄，指向暮色中的南屏雷峰塔。',
        tactic: '全場高回復與減傷；計算有效斬殺線，適時以怒擊一口氣拉開生命差！',
        matKey: 'jade',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 185,
        presetFallback: 'starter',
      },
      {
        id: 'snake-jinshan',
        title: '金山潮寺',
        subtitle: '南岐一 · 聽潮辨心',
        sourceRef: '《白蛇傳》水漫金山',
        branchTag: '南路 · 潮汐線',
        x: 0.39,
        y: 0.69,
        bossId: 'duying',
        bossPrintId: 'legacy/duying',
        opponentName: '金山聽潮人 · 渡影',
        opponentDeck: ['duying', 'shuangli', 'zhimeng', 'wangxifeng', 'baigu', 'wujing', 'diaochan', 'yinjiao'], // 20★
        opponentPrints: {},
        lore: '大江潮聲與寺鐘齊鳴，棋盤就擺在渡岸石階。聽潮人低語：「潮起時最易怒押全丹，卻忘了退潮後誰來收場。」',
        epilogue: '行者手記：江水退去，石階露出通往幽林古寺的燈影——那是聊齋客夜話的蘭若界碑。',
        tactic: '減力與敗北回丹相扣；別輕易讓對手白白賺回 2 丹。',
        matKey: 'indigo',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 180,
        presetFallback: 'starter',
      },
      {
        id: 'snake-lanruo',
        title: '蘭若夜燈',
        subtitle: '南岐二 · 聊齋映照',
        sourceRef: '《聊齋誌異》蘭若寺與幽冥夜話',
        branchTag: '南路 · 潮汐線',
        x: 0.65,
        y: 0.64,
        bossId: 'zhimeng',
        bossPrintId: 'legacy/zhimeng',
        opponentName: '蘭若織夢客 · 織夢',
        opponentDeck: ['zhimeng', 'baigu', 'shuangli', 'duying', 'wangxifeng', 'lindaiyu', 'yinjiao', 'diaochan'], // 20★
        opponentPrints: {},
        lore: '古寺荒燈搖曳，紙窗外傳來似有若無的琴歌。織夢提燈相問：「狐鬼與凡人，誰的誓言更經得起天明？」',
        epilogue: '行者手記：燈芯爆花，無字卷留下聊齋幽印。天明微露，雷峰塔影已現湖畔。',
        tactic: '月隱同族共鳴疊加削弱；留意敵方預留的最後兩局仙丹。',
        matKey: 'indigo',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 205,
        presetFallback: 'starter',
      },
      {
        id: 'snake-pagoda',
        title: '雷峰暮塔',
        subtitle: '白蛇終章 · 為相逢留路',
        sourceRef: '《白蛇傳》雷峰夕照 · 留門待歸',
        branchTag: '終章',
        x: 0.86,
        y: 0.44,
        bossId: 'guanyin',
        bossPrintId: 'wx01-003-aa1',
        opponentName: '暮塔護燈人 · 觀音映照',
        opponentDeck: ['guanyin', 'shuangli', 'zhimeng', 'duying', 'lindaiyu', 'wangxifeng', 'yaoheng', 'kongzi'], // 23★
        opponentPrints: { guanyin: 'wx01-003-aa1' },
        lore: '夕照染金湖面，塔前只剩最後一盞長明燈。護燈人問你：「最後兩枚仙丹，是要贏盡眼前，還是替等待的人留一條歸路？」',
        epilogue: '行者手記：油紙傘終回到等它的人手中。塔影雖長，故事卻留下一扇未曾上鎖的門。',
        tactic: '觀音與林黛玉雙減傷配封技；把關鍵一張留到終局，打出錯位奇襲！',
        matKey: 'indigo',
        sleeveKey: 'liaozhai-moon',
        rewardCoins: 270,
        presetFallback: 'westward',
      },
    ],
  },
  {
    id: 'classics-dream',
    index: 4,
    seal: '夢',
    shortTitle: '紅樓群英',
    title: '卷五 · 紅樓群英',
    source: '《紅樓夢》第三回 · 《三國演義》一／八／卅八回 · 《水滸傳》六／廿二回',
    protagonistArc: '步入太虛幻境，無字卷映開兩座人間戲台：北入大觀園海棠詩社與鳳儀亭，南赴景陽岡與赤壁酒肆，終匯千古臥龍棋局。',
    mapUrl: MAP_URLS.shanhai,
    mapTint: 0xf4d8dc,
    matKey: 'brocade',
    sleeveKey: 'honglou-petal',
    accentHex: '#e089a4',
    edges: [
      ['dream-daiyu', 'dream-xifeng'],
      ['dream-xifeng', 'dream-diaochan'],
      ['dream-diaochan', 'dream-zhuge'],
      ['dream-daiyu', 'dream-shuihu'],
      ['dream-shuihu', 'dream-sanguo'],
      ['dream-sanguo', 'dream-zhuge'],
    ],
    nodes: [
      {
        id: 'dream-daiyu',
        title: '瀟湘聽雨',
        subtitle: '太虛初夢 · 絳珠入府',
        sourceRef: '《紅樓夢》第三回 · 黛玉初入賈府',
        branchTag: '起點',
        x: 0.13,
        y: 0.54,
        bossId: 'lindaiyu',
        bossPrintId: 'legacy/lindaiyu',
        opponentName: '瀟湘聽雨 · 林黛玉',
        opponentDeck: ['lindaiyu', 'wangxifeng', 'diaochan', 'kongzi', 'yaoheng', 'yunya', 'cuixian', 'duying'], // 19★
        opponentPrints: {},
        lore: '翠竹滴雨，書案墨香猶濕。林黛玉抬眸微問：「步步留心、時時在意的人，在四回合棋局裡又該把心放在哪一子？」',
        epilogue: '行者手記：瀟湘館外花影分道——北往榮國府與鳳儀亭論機鋒，南赴景陽岡與隆中論豪情。',
        tactic: '林黛玉減傷守勢配貂蟬減力；以穩健節奏逐步蠶食生命。',
        matKey: 'brocade',
        sleeveKey: 'honglou-petal',
        rewardCoins: 160,
        presetFallback: 'classics',
      },
      {
        id: 'dream-xifeng',
        title: '鳳辣掌局',
        subtitle: '北岐一 · 榮府籌算',
        sourceRef: '《紅樓夢》第三回 · 紅金鳳釵掌家',
        branchTag: '北路 · 紅樓機鋒',
        x: 0.38,
        y: 0.27,
        bossId: 'wangxifeng',
        bossPrintId: 'legacy/wangxifeng',
        opponentName: '鳳辣掌局 · 王熙鳳',
        opponentDeck: ['wangxifeng', 'lindaiyu', 'diaochan', 'zhugeliang', 'baigu', 'wujing', 'kongzi', 'cuixian'], // 19★
        opponentPrints: {},
        lore: '未見其人先聞笑聲，紅金鳳釵閃爍生輝。王熙鳳撥動算珠：「輸了一局又何妨？只要把丹籌算回來，後頭兩局全是我的！」',
        epilogue: '行者手記：精於算計者最怕遇見不按常理留牌的執令者。紅樓深處琴音再起。',
        tactic: '多張敗北回丹卡！切勿輕率投入過多仙丹去贏一張回丹牌。',
        matKey: 'brocade',
        sleeveKey: 'honglou-petal',
        rewardCoins: 195,
        presetFallback: 'classics',
      },
      {
        id: 'dream-diaochan',
        title: '鳳儀離弦',
        subtitle: '北岐二 · 連環拜月',
        sourceRef: '《三國演義》第八回 · 鳳儀亭連環計',
        branchTag: '北路 · 紅樓機鋒',
        x: 0.63,
        y: 0.26,
        bossId: 'diaochan',
        bossPrintId: 'legacy/diaochan',
        opponentName: '閉月離弦 · 貂蟬',
        opponentDeck: ['diaochan', 'wangxifeng', 'lindaiyu', 'zhugeliang', 'guanyu', 'shuangli', 'duying', 'yanxin'], // 21★
        opponentPrints: {},
        lore: '月下亭台樂聲忽斷。貂蟬斂袖回眸：「亂世群雄皆以力相搏，可曾想過，輕輕卸去對方一分力道便足以改寫全局？」',
        epilogue: '行者手記：柔能克剛，離弦亦是破局。前路燈火匯向千古臥龍壇。',
        tactic: '貂蟬與渡影疊減力量，極大壓縮仙丹倍率；高基礎力卡最具性價比。',
        matKey: 'brocade',
        sleeveKey: 'honglou-petal',
        rewardCoins: 215,
        presetFallback: 'classics',
      },
      {
        id: 'dream-shuihu',
        title: '景陽撼林',
        subtitle: '南岐一 · 鐵杖哨棒',
        sourceRef: '《水滸傳》第六回倒拔垂楊柳 · 第廿二回景陽岡',
        branchTag: '南路 · 豪傑俠道',
        x: 0.38,
        y: 0.72,
        bossId: 'wusong',
        bossPrintId: 'legacy/wusong',
        opponentName: '景陽武松 · 花和尚魯智深',
        opponentDeck: ['wusong', 'luzhishen', 'guanyu', 'nezha', 'bajie', 'yanxin', 'cuixian', 'yunya'], // 21★
        opponentPrints: {},
        lore: '山岡松風呼嘯，紅衣旅人提哨棒、花和尚扛渾鐵禪杖並肩攔路：「不玩虛的！有膽便與俺二人痛快對拚四回合！」',
        epilogue: '行者手記：兩位好漢擲碗大笑，豪氣滿卷。江風遠送戰鼓聲，三國赤壁就在眼前。',
        tactic: '魯智深力量 +2、武松傷害 +2，純粹正面猛攻；善用減傷或封技化險為夷！',
        matKey: 'vermilion',
        sleeveKey: 'fire-phoenix',
        rewardCoins: 195,
        presetFallback: 'classics',
      },
      {
        id: 'dream-sanguo',
        title: '赤壁義行',
        subtitle: '南岐二 · 青龍偃月',
        sourceRef: '《三國演義》第一回桃園結義 · 青龍偃月刀',
        branchTag: '南路 · 豪傑俠道',
        x: 0.63,
        y: 0.71,
        bossId: 'guanyu',
        bossPrintId: 'legacy/guanyu',
        opponentName: '長髯義行 · 關羽',
        opponentDeck: ['guanyu', 'zhugeliang', 'wusong', 'luzhishen', 'diaochan', 'kongzi', 'yanxin', 'bailong'], // 20★
        opponentPrints: {},
        lore: '江岸火船未燃，關雲長撫髯按刀：「一諾千金，落子無悔。且看你的仙丹是為一時逞強，還是為整場大局。」',
        epilogue: '行者手記：青龍偃月映照江波。關羽拱手致意，引你登上草廬觀星台。',
        tactic: '文武雙全陣容；小心關羽配赤燼共鳴的爆發傷害！',
        matKey: 'obsidian',
        sleeveKey: 'ming-gold',
        rewardCoins: 220,
        presetFallback: 'classics',
      },
      {
        id: 'dream-zhuge',
        title: '臥龍問鼎',
        subtitle: '卷五終章 · 千古棋局',
        sourceRef: '《三國演義》第三十八回 · 隆中對與群英會',
        branchTag: '終章',
        x: 0.86,
        y: 0.49,
        bossId: 'zhugeliang',
        bossPrintId: 'legacy/zhugeliang',
        opponentName: '臥龍觀星 · 諸葛亮',
        opponentDeck: ['zhugeliang', 'huangdi', 'wukong', 'guanyu', 'lindaiyu', 'wangxifeng', 'diaochan', 'kongzi'], // 24★
        opponentPrints: { wukong: 'wx01-005-aa1' },
        lore: '草廬竹影搖曳，羽扇輕揮間千古群英同列一席。諸葛亮微笑舉子：「五卷典籍皆已入懷，這最後一局，請為自己的《萬象契》落款。」',
        epilogue: '行者手記：羽扇微收，星斗滿天。五卷古典群聲盡錄《萬象無字卷》，而新的篇章才正要開始。',
        tactic: '千古群英全明星陣容：減攻、封技、回丹、減傷、回血無一或缺！',
        matKey: 'brocade',
        sleeveKey: 'honglou-petal',
        rewardCoins: 350,
        presetFallback: 'classics',
      },
    ],
  },
];

// Flat compatibility lookup across all 29 encounters
export const MAP_ENCOUNTERS = STAGE_REALMS.flatMap((r) => r.nodes);

function makeVignetteTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(256, 256, 110, 256, 256, 260);
  g.addColorStop(0.0, 'rgba(6, 10, 8, 0.0)');
  g.addColorStop(0.68, 'rgba(6, 10, 8, 0.28)');
  g.addColorStop(1.0, 'rgba(4, 7, 6, 0.82)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  return PIXI.Texture.from(c);
}

function makeLanternLightTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 124);
  g.addColorStop(0.0, 'rgba(255, 234, 168, 0.42)');
  g.addColorStop(0.32, 'rgba(255, 194, 88, 0.20)');
  g.addColorStop(0.68, 'rgba(235, 148, 52, 0.06)');
  g.addColorStop(1.0, 'rgba(235, 148, 52, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return PIXI.Texture.from(c);
}

function makeFireflyTexture() {
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 24;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(12, 12, 1, 12, 12, 11);
  g.addColorStop(0.0, 'rgba(255, 252, 232, 1)');
  g.addColorStop(0.42, 'rgba(255, 212, 112, 0.65)');
  g.addColorStop(1.0, 'rgba(255, 180, 68, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 24, 24);
  return PIXI.Texture.from(c);
}

export const CHRONICLER_FORMS = Object.freeze([
  { key: 'lantern', zh: '掌燈', en: 'Lantern', shortZh: '燈', titleZh: '掌燈執卷人', titleEn: 'Lantern Chronicler', lightColor: 0xffd26e },
  { key: 'piying', zh: '皮影', en: 'Piying', shortZh: '影', titleZh: '皮影掌印使', titleEn: 'Piying Artisan', lightColor: 0xff8a4c },
  { key: 'crane', zh: '墨鶴', en: 'Crane', shortZh: '鶴', titleZh: '紙鳶墨鶴使', titleEn: 'Ink-Crane Envoy', lightColor: 0x9ef0d0 },
]);

const POKE_EMOTES_ZH = ['燈', '卷', '印', '緣', '行'];
const POKE_EMOTES_EN = ['LIGHT', 'SCROLL', 'SEAL', 'FATE', 'WALK'];

const LANTERN_RELIEF_VERT = `
in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vFilterUv;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform mat3 uFilterMatrix;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
  vFilterUv = (uFilterMatrix * vec3(vTextureCoord, 1.0)).xy;
}
`;

const LANTERN_RELIEF_FRAG = `
in vec2 vTextureCoord;
in vec2 vFilterUv;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uNormalTexture;
uniform vec2 uLightUv;
uniform vec3 uLightColor;
uniform vec4 uLightParams;

void main(void) {
  vec4 base = texture(uTexture, vTextureCoord);
  vec2 uv = clamp(vFilterUv, 0.002, 0.998);
  vec3 n = texture(uNormalTexture, uv).rgb * 2.0 - 1.0;
  n = normalize(vec3(n.x, n.y, max(0.28, n.z)));

  vec2 d = uLightUv - uv;
  d.x *= uLightParams.w;
  float dist = length(d);
  vec3 L = normalize(vec3(d.x, d.y, uLightParams.z));

  float radius = max(0.06, uLightParams.x);
  float atten = pow(clamp(1.0 - dist / radius, 0.0, 1.0), 1.65);

  float ndotl = clamp(dot(n, L), 0.0, 1.0);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(clamp(dot(n, H), 0.0, 1.0), 18.0) * 0.34;

  float intensity = uLightParams.y;
  float relief = (ndotl * 1.55 - 0.24) * atten * intensity;

  vec3 lit = base.rgb * (0.85 + 0.16 * atten)
           + base.rgb * uLightColor * max(0.0, relief) * 1.18
           + uLightColor * spec * atten * intensity
           - base.rgb * max(0.0, -relief) * 0.52;

  finalColor = vec4(clamp(lit, 0.0, 1.0), base.a);
}
`;

class LanternReliefFilter extends PIXI.Filter {
  constructor(normalSprite) {
    const uniforms = new PIXI.UniformGroup({
      uFilterMatrix: { value: new PIXI.Matrix(), type: 'mat3x3<f32>' },
      uLightUv: { value: new Float32Array([0.5, 0.5]), type: 'vec2<f32>' },
      uLightColor: { value: new Float32Array([1.0, 0.84, 0.48]), type: 'vec3<f32>' },
      uLightParams: { value: new Float32Array([0.44, 1.0, 0.16, 1.5]), type: 'vec4<f32>' },
    });
    const glProgram = PIXI.GlProgram.from({
      vertex: LANTERN_RELIEF_VERT,
      fragment: LANTERN_RELIEF_FRAG,
      name: 'mythseal-lantern-relief',
    });
    const src = normalSprite.texture.source;
    super({
      glProgram,
      resources: {
        lanternUniforms: uniforms,
        uNormalTexture: src,
        uNormalSampler: src.style,
      },
    });
    this._normalSprite = normalSprite;
    this._normalSprite.renderable = false;
  }

  apply(filterManager, input, output, clearMode) {
    const u = this.resources.lanternUniforms.uniforms;
    filterManager.calculateSpriteMatrix(u.uFilterMatrix, this._normalSprite);
    const src = this._normalSprite.texture.source;
    this.resources.uNormalTexture = src;
    this.resources.uNormalSampler = src.style;
    filterManager.applyFilter(this, input, output, clearMode);
  }
}

export class WorldMapScene {
  constructor(stage) {
    this.stage = stage;
    this.root = new PIXI.Container();
    this.root.visible = false;

    this.active = false;
    this.diving = false;
    this.diveAge = 0;
    this.diveTarget = null;
    this.realmIndex = 0;
    this.selectedIndex = 0;

    this.mapTexCache = new Map();
    this.normalTexCache = new Map();
    this.figurineTexCache = new Map();
    this.loadedRealms = new Set();

    // Camera parallax & dive transform
    this.camContainer = new PIXI.Container();
    this.root.addChild(this.camContainer);
    this.pointerOffsetX = 0;
    this.pointerOffsetY = 0;

    // Pawn parabolic hop, Supercell squash-and-stretch, emote & Piying lantern physics
    this.pawnX = 0;
    this.pawnY = 0;
    this.pawnHop = null;
    this.pawnFacing = 1; // 1 right, -1 left
    this.pawnTilt = 0;
    this.pawnLandSpring = 0;
    this.pawnEmote = null;
    this.pokeCount = 0;
    this.lanternAngle = 0;
    this.lanternVel = 0;
    this.lastSparkAt = 0;
    this.lastTrailAt = 0;
    this.trailBeads = [];
    this.fireflies = [];
    this.formButtons = [];
    this.chroniclerForm = stage.chroniclerForm || 'lantern';

    this.nodeDisplays = [];
    this.mapRect = { x: 0, y: 0, w: 1000, h: 600 };

    this._buildLayers();
    this._bindRealmBar();
  }

  get currentRealm() {
    return STAGE_REALMS[this.realmIndex] || STAGE_REALMS[0];
  }

  get currentEncounters() {
    return this.currentRealm.nodes;
  }

  _buildLayers() {
    // 1. Painted world map sprite + subtle atmospheric vignette
    this.mapMask = new PIXI.Graphics();
    this.camContainer.addChild(this.mapMask);

    this.mapInner = new PIXI.Container();
    this.mapInner.mask = this.mapMask;
    this.camContainer.addChild(this.mapInner);

    this.mapSprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    this.mapSprite.anchor.set(0.5);
    this.mapSprite.alpha = 0;
    this.mapInner.addChild(this.mapSprite);

    // Hidden companion sprite carrying Depth-Anything-V2 tangent-space normals for real-time 2.5D lantern relief!
    this.normalSprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    this.normalSprite.anchor.set(0.5);
    this.normalSprite.renderable = false;
    this.mapInner.addChild(this.normalSprite);
    this.lanternReliefFilter = null;
    try {
      this.lanternReliefFilter = new LanternReliefFilter(this.normalSprite);
    } catch (err) {
      console.warn('Lantern relief shader unavailable, falling back cleanly:', err);
    }

    this.mapShade = new PIXI.Sprite(makeVignetteTexture());
    this.mapShade.anchor.set(0.5);
    this.mapInner.addChild(this.mapShade);

    // 1b. Real-time warm radial lantern illumination pool on the ink scroll!
    this.lanternLight = new PIXI.Sprite(makeLanternLightTexture());
    this.lanternLight.anchor.set(0.5);
    this.lanternLight.blendMode = 'add';
    this.lanternLight.width = 270;
    this.lanternLight.height = 270;
    this.mapInner.addChild(this.lanternLight);

    // 2. Branching gold-ink journey roads + dry-brush hop trail + dynamic nodes + Habby next beacon
    this.roadGraphic = new PIXI.Graphics();
    this.mapInner.addChild(this.roadGraphic);

    this.trailLayer = new PIXI.Container();
    this.mapInner.addChild(this.trailLayer);

    this.nodesLayer = new PIXI.Container();
    this.mapInner.addChild(this.nodesLayer);

    // Subtle Habby-style bobbing quest beacon above the next uncleared node
    this.nextBeacon = new PIXI.Container();
    const nbG = new PIXI.Graphics();
    nbG.poly([0, 9, -6.5, -1, 0, 2, 6.5, -1]).fill({ color: 0xffdf7a })
      .stroke({ width: 1.2, color: 0xb82e1e, alpha: 0.95 });
    nbG.circle(0, -5, 2.5).fill({ color: 0xff5a3c });
    this.nextBeacon.addChild(nbG);
    this.nextBeacon.visible = false;
    this.mapInner.addChild(this.nextBeacon);

    // Living Articulated Navigator with 3 Mythseal Forms (Lantern / Piying / Ink-Crane)
    this._buildChroniclerPawn();

    // Orbiting warm lantern fireflies around the Chronicler (Habby diorama cozy warmth!)
    const ffTex = makeFireflyTexture();
    for (let i = 0; i < 8; i++) {
      const sp = new PIXI.Sprite(ffTex);
      sp.anchor.set(0.5);
      sp.blendMode = 'add';
      const sz = 5 + (i % 3) * 2.5;
      sp.width = sz;
      sp.height = sz;
      this.mapInner.addChild(sp);
      this.fireflies.push({
        sp,
        radius: 26 + (i % 4) * 14,
        speed: (i % 2 === 0 ? 1 : -1) * (0.65 + (i % 3) * 0.25),
        phase: (i / 8) * Math.PI * 2,
        yLift: -8 - (i % 3) * 10,
      });
    }

    // 3. Map Outer Scroll Border Frame
    this.mapBorder = new PIXI.Graphics();
    this.camContainer.addChild(this.mapBorder);

    // 4. Header Title & Protagonist Arc + Diegetic Encounter Scroll Card
    this.uiLayer = new PIXI.Container();
    this.root.addChild(this.uiLayer);

    this.headerTitle = new PIXI.Text({
      text: '',
      style: {
        fontFamily: SERIF,
        fontSize: 21,
        fontWeight: '700',
        letterSpacing: 4,
        fill: '#f7e0a0',
        dropShadow: { color: 0x000000, blur: 8, distance: 2, alpha: 0.85 },
      },
    });
    this.headerTitle.anchor.set(0.5);
    this.uiLayer.addChild(this.headerTitle);

    this.headerSub = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 11.5, letterSpacing: 0.8, fill: '#d6c6a0' },
    });
    this.headerSub.anchor.set(0.5);
    this.uiLayer.addChild(this.headerSub);

    this._buildEncounterCard();
    this._buildFormSwitcher();
    this._rebuildRealmNodes();

    // Pointer parallax listener
    this.stage.app.stage.on('pointermove', (e) => {
      if (!this.active || this.diving || !this.stage.layout.w) return;
      const nx = (e.global.x / this.stage.layout.w - 0.5) * 2;
      const ny = (e.global.y / this.stage.layout.h - 0.5) * 2;
      this.pointerOffsetX = -nx * 10;
      this.pointerOffsetY = -ny * 7;
    });
  }

  _buildChroniclerPawn() {
    this.pawn = new PIXI.Container();
    // Interactive Brawl Stars-style tap-to-poke delight right on the navigator!
    this.pawn.eventMode = 'static';
    this.pawn.cursor = 'pointer';
    this.pawn.hitArea = new PIXI.Circle(0, -34, 42);
    this.pawn.on('pointertap', (e) => {
      e.stopPropagation();
      this.stage.audio.unlock();
      this.pokeChronicler();
    });

    // Dual-layer studio contact shadow grounding the tabletop figurine onto the scroll
    this.pawnShadow = new PIXI.Graphics();
    this.pawnShadow.ellipse(0, 7, 26, 10).fill({ color: 0x050302, alpha: 0.36 });
    this.pawnShadow.ellipse(0, 6, 17, 6.5).fill({ color: 0x000000, alpha: 0.62 });

    this.pawnAura = new PIXI.Graphics();
    this.pawnAura.circle(0, -34, 44).fill({ color: 0xffd778, alpha: 0.16 });
    this.pawnAura.blendMode = 'add';

    this.pawnPedestal = new PIXI.Graphics();
    this.pawnPedestal.ellipse(0, 6, 13, 5).fill({ color: 0x174435, alpha: 0.96 })
      .stroke({ width: 1.5, color: 0xf2cf7e, alpha: 0.92 });

    this.pawnBody = new PIXI.Container();

    // ══ TIER A: Painted 2.5D Studio Figurine Sprite (Supercell/Habby tabletop miniature craft!) ══
    this.pawnSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    this.pawnSprite.anchor.set(0.5, 0.92);
    this.pawnSprite.width = 88;
    this.pawnSprite.height = 88;
    this.pawnSprite.visible = false;

    // Live additive candlelight glow aligned to the painted Lantern Chronicler's paper lantern!
    this.spriteLanternGlow = new PIXI.Sprite(makeLanternLightTexture());
    this.spriteLanternGlow.anchor.set(0.5);
    this.spriteLanternGlow.blendMode = 'add';
    this.spriteLanternGlow.position.set(27, -41);
    this.spriteLanternGlow.width = 58;
    this.spriteLanternGlow.height = 58;
    this.spriteLanternGlow.visible = false;

    // Live orbiting jade & cinnabar seal talismans circling the painted Piying Shadow Artisan!
    this.piyingOrbitLayer = new PIXI.Container();
    this.piyingSeals = [];
    for (let i = 0; i < 2; i++) {
      const seal = new PIXI.Container();
      const sg = new PIXI.Graphics();
      sg.circle(0, 0, 10).fill({ color: i === 0 ? 0xffc857 : 0x6de3b3, alpha: 0.28 });
      sg.roundRect(-4.5, -5.5, 9, 11, 2)
        .fill({ color: i === 0 ? 0xc93524 : 0x1c684f })
        .stroke({ width: 1.1, color: 0xffe8a3 });
      sg.circle(0, 0, 1.5).fill({ color: 0xfff8dc });
      seal.addChild(sg);
      this.piyingOrbitLayer.addChild(seal);
      this.piyingSeals.push(seal);
    }
    this.piyingOrbitLayer.visible = false;

    // Lightweight instant vector fallback ONLY while 30KB figurine WebP loads
    this.pawnFallback = new PIXI.Graphics();
    this.pawnFallback.circle(0, -18, 12).fill({ color: 0x1e382e }).stroke({ width: 1.5, color: 0xf2cf7e });

    this.pawnBody.addChild(this.pawnFallback, this.pawnSprite, this.spriteLanternGlow, this.piyingOrbitLayer);
    this.pawn.addChild(this.pawnShadow, this.pawnAura, this.pawnPedestal, this.pawnBody);
    this.mapInner.addChild(this.pawn);
    this._applyChroniclerFormVisibility();
    this._ensureFigurineTextures();
  }

  async _ensureFigurineTextures() {
    const entries = Object.entries(FIGURINE_URLS);
    await Promise.all(entries.map(async ([key, url]) => {
      if (this.figurineTexCache.has(key)) return;
      try {
        const tex = await PIXI.Assets.load(url);
        this.figurineTexCache.set(key, tex);
      } catch (err) {
        console.warn('Figurine load warning:', key, err);
      }
    }));
    if (this.stage?._destroyed || this.root?.destroyed) return;
    this._applyChroniclerFormVisibility();
  }

  _buildFormSwitcher() {
    this.formPill = new PIXI.Container();
    this.uiLayer.addChild(this.formPill);

    this.formPillBg = new PIXI.Graphics();
    this.formPill.addChild(this.formPillBg);

    this.formButtons = CHRONICLER_FORMS.map((form) => {
      const btn = new PIXI.Container();
      btn.eventMode = 'static';
      btn.cursor = 'pointer';
      const bg = new PIXI.Graphics();
      const txt = new PIXI.Text({
        text: form.zh,
        style: { fontFamily: SERIF, fontSize: 11, fontWeight: '700', letterSpacing: 1, fill: '#f4e4bc' },
      });
      txt.anchor.set(0.5);
      btn.addChild(bg, txt);
      btn.on('pointerover', () => {
        if (this.chroniclerForm !== form.key) btn.scale.set(1.06);
        this.stage.audio.cardHover();
      });
      btn.on('pointerout', () => btn.scale.set(1.0));
      btn.on('pointertap', (e) => {
        e.stopPropagation();
        this.stage.audio.unlock();
        this.setChroniclerForm(form.key);
      });
      this.formPill.addChild(btn);
      return { form, btn, bg, txt };
    });
  }

  _applyChroniclerFormVisibility() {
    const f = this.chroniclerForm;
    const tex = this.figurineTexCache?.get(f);
    const hasSprite = Boolean(tex);
    const narrow = Boolean(this.stage.layout.narrow);
    const sz = narrow ? 74 : (f === 'crane' ? 86 : 92);
    if (this.pawnSprite) {
      if (hasSprite) {
        this.pawnSprite.texture = tex;
        this.pawnSprite.width = sz;
        this.pawnSprite.height = sz;
        this.pawnSprite.anchor.set(0.5, f === 'crane' ? 0.84 : 0.92);
      }
      this.pawnSprite.visible = hasSprite;
    }
    if (this.pawnFallback) this.pawnFallback.visible = !hasSprite;
    if (this.pawnPedestal) this.pawnPedestal.visible = !hasSprite;
    if (this.spriteLanternGlow) this.spriteLanternGlow.visible = hasSprite && f === 'lantern';
    if (this.piyingOrbitLayer) this.piyingOrbitLayer.visible = hasSprite && f === 'piying';
    const meta = CHRONICLER_FORMS.find((c) => c.key === f) || CHRONICLER_FORMS[0];
    if (this.lanternLight) this.lanternLight.tint = meta.lightColor;
  }

  setChroniclerForm(formKey) {
    if (formKey === this.chroniclerForm) {
      this.pokeChronicler();
      return;
    }
    const meta = CHRONICLER_FORMS.find((c) => c.key === formKey);
    if (!meta) return;
    this.chroniclerForm = formKey;
    this.stage.setChroniclerForm?.(formKey);
    this._applyChroniclerFormVisibility();
    this._paintFormSwitcher();

    // Transformation flourish (calm under reduced motion)
    if (!this.stage.isReducedMotion?.()) {
      this.pawnLandSpring = 1.0;
      this.pawnEmote = { age: 0, duration: 0.44 };
    }
    this.stage.audio.formShift();
    const gp = this.pawn.getGlobalPosition();
    this.stage.vfx.sunburst(gp.x, gp.y - 12, {
      color: meta.lightColor,
      rays: 10,
      maxRadius: 92,
      duration: 0.56,
      spin: 1.4,
    });
    this.stage.vfx.shockwave(gp.x, gp.y - 8, {
      color: meta.lightColor,
      maxRadius: 74,
      lineWidth: 2.6,
      duration: 0.42,
    });
    this.stage.vfx.burst(gp.x, gp.y - 12, {
      count: 16,
      colors: [meta.lightColor, 0xffe9a6, 0xffffff],
      speedMin: 48,
      speedMax: 170,
      sizeMin: 4,
      sizeMax: 10,
      lifeMin: 0.28,
      lifeMax: 0.56,
      gravity: 40,
    });
    this.stage.vfx.floatingStamp(gp.x, gp.y - 56, this._isEn() ? meta.titleEn : meta.titleZh, {
      color: '#fff2c4',
      strokeColor: '#1b0d06',
      size: this._isEn() ? 15 : 17,
      duration: 0.95,
      rise: 24,
    });
  }

  pokeChronicler() {
    if (!this.active || this.diving) return;
    this.pokeCount += 1;
    if (!this.stage.isReducedMotion?.()) {
      this.pawnEmote = { age: 0, duration: 0.54 };
      this.pawnLandSpring = 0.85;
      this.lanternVel += this.pawnFacing * 8.5;
    }
    this.stage.audio.pawnEmote();
    const meta = CHRONICLER_FORMS.find((c) => c.key === this.chroniclerForm) || CHRONICLER_FORMS[0];
    const gp = this.pawn.getGlobalPosition();
    this.stage.vfx.shockwave(gp.x, gp.y - 4, {
      color: meta.lightColor,
      maxRadius: 62,
      lineWidth: 2.2,
      duration: 0.38,
    });
    this.stage.vfx.burst(gp.x, gp.y - 18, {
      count: 12,
      colors: [meta.lightColor, 0xfff2c2, 0xff7b4d],
      speedMin: 45,
      speedMax: 145,
      sizeMin: 3.5,
      sizeMax: 8,
      lifeMin: 0.26,
      lifeMax: 0.52,
      gravity: 60,
    });
    const list = this._isEn() ? POKE_EMOTES_EN : POKE_EMOTES_ZH;
    const word = list[this.pokeCount % list.length];
    this.stage.vfx.floatingStamp(gp.x, gp.y - 52, word, {
      color: '#ffdf82',
      strokeColor: '#1c0a04',
      size: this._isEn() ? 15 : 22,
      duration: 0.78,
      rise: 28,
    });
  }

  _paintFormSwitcher() {
    if (!this.formPill || !this.formButtons.length) return;
    const p = this.stage.palette;
    const narrow = Boolean(this.stage.layout.narrow);
    const en = this._isEn();
    const btnW = narrow ? 32 : (en ? 62 : 52);
    const btnH = narrow ? 24 : 26;
    const gap = 4;
    const pad = 4;
    const totalW = pad * 2 + btnW * this.formButtons.length + gap * (this.formButtons.length - 1);
    const totalH = btnH + pad * 2;

    this.formPillBg.clear();
    this.formPillBg.roundRect(-totalW, 0, totalW, totalH, 15)
      .fill({ color: p.hudFill, alpha: 0.90 })
      .stroke({ width: 1.3, color: p.hudBorder, alpha: p.lightMode ? 0.6 : 0.45 });

    this.formButtons.forEach((item, i) => {
      const active = item.form.key === this.chroniclerForm;
      const cx = -totalW + pad + btnW / 2 + i * (btnW + gap);
      const cy = totalH / 2;
      item.btn.position.set(cx, cy);
      item.bg.clear();
      if (active) {
        item.bg.roundRect(-btnW / 2, -btnH / 2, btnW, btnH, 11)
          .fill({ color: p.gongReadyFill, alpha: 0.96 })
          .stroke({ width: 1.1, color: p.gongReadyBorder, alpha: 0.92 });
      }
      item.txt.text = narrow ? item.form.shortZh : (en ? item.form.en : item.form.zh);
      item.txt.style.fontSize = narrow ? 11 : (en ? 10.5 : 11.5);
      item.txt.style.letterSpacing = en ? 0.3 : 1;
      item.txt.style.fill = active ? p.gongReadyText : (p.lightMode ? '#4a3520' : '#d9caa2');
    });
  }

  _isEn() {
    return this.stage.locale === 'en';
  }

  _realmCopy(realm) {
    if (!this._isEn()) return realm;
    const en = EN_REALMS[realm.id];
    if (!en) return realm;
    return { ...realm, shortTitle: en.shortTitle, title: en.title, source: en.source, protagonistArc: en.arc };
  }

  _nodeCopy(enc) {
    if (!this._isEn()) return enc;
    const en = EN_NODES[enc.id];
    if (!en) return enc;
    return {
      ...enc,
      title: en.title,
      branchTag: en.branch,
      sourceRef: en.source,
      opponentName: en.opp,
      lore: en.lore,
      epilogue: en.epilogue,
      tactic: en.tactic,
    };
  }

  _bindRealmBar() {
    const bar = document.getElementById('stage-realm-bar');
    if (!bar) return;
    bar.innerHTML = STAGE_REALMS.map((r, idx) => {
      const rc = this._realmCopy(r);
      return `<button type="button" data-realm-idx="${idx}" class="${idx === 0 ? 'is-active' : ''}" title="${rc.title} · ${rc.source}">`
        + `<i class="realm-seal" aria-hidden="true">${r.seal}</i>`
        + `<span data-realm-label="${r.id}">${rc.shortTitle}</span>`
        + `<em class="realm-prog" data-realm-prog="${r.id}">0/${r.nodes.length}</em>`
        + `</button>`;
    }).join('');

    const listenerOpts = this.stage?._domAbort ? { signal: this.stage._domAbort.signal } : undefined;
    bar.querySelectorAll('[data-realm-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.stage.audio.unlock();
        const idx = Number(btn.dataset.realmIdx);
        this.selectRealm(idx);
      }, listenerOpts);
    });
  }

  _syncRealmBar() {
    const bar = document.getElementById('stage-realm-bar');
    if (!bar) return;
    bar.querySelectorAll('[data-realm-idx]').forEach((btn) => {
      const idx = Number(btn.dataset.realmIdx);
      btn.classList.toggle('is-active', idx === this.realmIndex);
      const r = STAGE_REALMS[idx];
      if (r) {
        const rc = this._realmCopy(r);
        btn.title = `${rc.title} · ${rc.source}`;
      }
    });
    for (const r of STAGE_REALMS) {
      const rc = this._realmCopy(r);
      const labelEl = bar.querySelector(`[data-realm-label="${r.id}"]`);
      if (labelEl) labelEl.textContent = rc.shortTitle;
      const done = r.nodes.filter((n) => this.stage.clearedNodes.has(n.id)).length;
      const el = bar.querySelector(`[data-realm-prog="${r.id}"]`);
      if (el) el.textContent = `${done}/${r.nodes.length}`;
    }
  }

  _rebuildRealmNodes() {
    for (const nd of this.nodeDisplays) {
      nd.group.destroy({ children: true });
    }
    this.nodeDisplays = [];
    this.nodesLayer.removeChildren();

    const realm = this.currentRealm;
    realm.nodes.forEach((enc, idx) => {
      const group = new PIXI.Container();
      group.eventMode = 'static';
      group.cursor = 'pointer';

      const halo = new PIXI.Graphics();
      halo.circle(0, 0, 27).fill({ color: 0xf7d882, alpha: 0.24 });
      halo.blendMode = 'add';

      const ring = new PIXI.Graphics();
      const clearedTick = new PIXI.Text({
        text: '✓',
        style: { fontFamily: SERIF, fontSize: 13, fontWeight: '800', fill: '#120d08' },
      });
      clearedTick.anchor.set(0.5);
      clearedTick.visible = false;

      const label = new PIXI.Text({
        text: enc.title,
        style: {
          fontFamily: SERIF,
          fontSize: 13,
          fontWeight: '700',
          letterSpacing: 1.2,
          fill: '#fbf1d8',
          dropShadow: { color: 0x000000, blur: 5, distance: 1, alpha: 0.92 },
        },
      });
      label.anchor.set(0.5, 0);
      label.position.set(0, 21);

      const tag = new PIXI.Text({
        text: enc.branchTag || realm.seal,
        style: {
          fontFamily: SANS,
          fontSize: 8.5,
          fontWeight: '700',
          letterSpacing: 0.8,
          fill: '#f2d080',
          dropShadow: { color: 0x000000, blur: 4, distance: 1, alpha: 0.9 },
        },
      });
      tag.anchor.set(0.5, 1);
      tag.position.set(0, -21);

      group.addChild(halo, ring, clearedTick, label, tag);
      this.nodesLayer.addChild(group);

      let lastTap = 0;
      group.on('pointerover', () => {
        const nd = this.nodeDisplays[idx];
        if (nd) nd.hovered = true;
        this.stage.audio.cardHover();
      });
      group.on('pointerout', () => {
        const nd = this.nodeDisplays[idx];
        if (nd) nd.hovered = false;
      });
      group.on('pointertap', (e) => {
        e.stopPropagation();
        this.stage.audio.unlock();
        const now = performance.now();
        if (this.selectedIndex === idx && now - lastTap < 460) {
          this.launchSelectedEncounter();
        } else {
          this.selectNode(idx, true);
        }
        lastTap = now;
      });

      this.nodeDisplays.push({ enc, group, halo, ring, clearedTick, label, tag, px: 0, py: 0, popSpring: 0, hovered: false });
    });
  }

  _buildEncounterCard() {
    const card = new PIXI.Container();
    this.encCard = card;
    this.uiLayer.addChild(card);

    this.encBg = new PIXI.Graphics();
    card.addChild(this.encBg);

    // Boss portrait circle mask & sprite
    this.bossMask = new PIXI.Graphics();
    this.bossMask.circle(-242, 0, 44).fill({ color: 0xffffff });
    card.addChild(this.bossMask);

    this.bossSprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    this.bossSprite.anchor.set(0.5, 0.36);
    this.bossSprite.position.set(-242, 0);
    this.bossSprite.mask = this.bossMask;
    card.addChild(this.bossSprite);

    this.bossRing = new PIXI.Graphics();
    this.bossRing.circle(-242, 0, 45).stroke({ width: 2.2, color: 0xf2cf7e, alpha: 0.94 });
    card.addChild(this.bossRing);

    this.encSetTag = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 10, fontWeight: '700', letterSpacing: 1, fill: '#f2c86b' },
    });
    this.encSetTag.position.set(-182, -55);

    this.encTitle = new PIXI.Text({
      text: '',
      style: { fontFamily: SERIF, fontSize: 18, fontWeight: '700', letterSpacing: 1.4, fill: '#fff4dc' },
    });
    this.encTitle.position.set(-182, -38);

    this.encLore = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 11, fill: '#d6ccb4', wordWrap: true, breakWords: true, wordWrapWidth: 344, lineHeight: 15.5 },
    });
    this.encLore.position.set(-182, -11);

    this.encReward = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 10.5, fill: '#ffd778', wordWrap: true, breakWords: true, wordWrapWidth: 344, lineHeight: 14.5 },
    });
    this.encReward.position.set(-182, 37);

    // Glowing "赴約開戰" launch wax-seal button
    const btn = new PIXI.Container();
    btn.position.set(234, 0);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    this.encBtnBg = new PIXI.Graphics();
    this.encBtnTxt = new PIXI.Text({
      text: '赴約開戰',
      style: { fontFamily: SERIF, fontSize: 16, fontWeight: '800', letterSpacing: 3, fill: '#fff5da' },
    });
    this.encBtnTxt.anchor.set(0.5);
    this.encBtnTxt.position.set(0, -6);
    this.encBtnSub = new PIXI.Text({
      text: 'Enter',
      style: { fontFamily: SANS, fontSize: 9.5, fill: '#ffdca0', letterSpacing: 1 },
    });
    this.encBtnSub.anchor.set(0.5);
    this.encBtnSub.position.set(0, 12);
    btn.addChild(this.encBtnBg, this.encBtnTxt, this.encBtnSub);

    btn.on('pointerover', () => {
      btn.scale.set(1.06);
      this.stage.audio.cardHover();
    });
    btn.on('pointerout', () => {
      btn.scale.set(1.0);
      btn.position.y = 0;
    });
    btn.on('pointerdown', () => {
      btn.position.y = 3;
      btn.scale.set(0.98);
    });
    btn.on('pointerup', () => {
      btn.position.y = 0;
      btn.scale.set(1.04);
    });
    btn.on('pointertap', (e) => {
      e.stopPropagation();
      btn.position.y = 0;
      this.stage.audio.unlock();
      this.launchSelectedEncounter();
    });
    this.encBtn = btn;

    card.addChild(this.encSetTag, this.encTitle, this.encLore, this.encReward, btn);
  }

  async _ensureRealmAssets(realm) {
    // Load painted scroll map (cached by URL)
    if (!this.mapTexCache.has(realm.mapUrl)) {
      try {
        const tex = await PIXI.Assets.load(realm.mapUrl);
        this.mapTexCache.set(realm.mapUrl, tex);
      } catch (err) {
        console.warn('World map load warning:', err);
      }
    }
    if (this.stage?._destroyed || this.root?.destroyed || this.mapSprite?.destroyed) return;
    const mapTex = this.mapTexCache.get(realm.mapUrl);
    if (mapTex && this.currentRealm.id === realm.id) {
      this.mapSprite.texture = mapTex;
      this.mapSprite.tint = realm.mapTint ?? 0xffffff;
      this.mapSprite.alpha = 0.94;
    }

    // Load companion Depth-Anything-V2 2D surface normal map for real-time lantern relief lighting!
    const normalUrl = NORMAL_URLS[realm.mapUrl];
    if (normalUrl && !this.normalTexCache.has(normalUrl)) {
      try {
        const nTex = await PIXI.Assets.load(normalUrl);
        this.normalTexCache.set(normalUrl, nTex);
      } catch (err) {
        console.warn('World map normal load warning:', err);
      }
    }
    if (this.stage?._destroyed || this.root?.destroyed || this.normalSprite?.destroyed || this.mapSprite?.destroyed) return;
    const normalTex = normalUrl ? this.normalTexCache.get(normalUrl) : null;
    if (normalTex && this.currentRealm.id === realm.id && this.lanternReliefFilter) {
      this.normalSprite.texture = normalTex;
      this.mapSprite.filters = [this.lanternReliefFilter];
    } else if (this.currentRealm.id === realm.id) {
      this.mapSprite.filters = [];
    }

    if (!this.loadedRealms.has(realm.id)) {
      this.loadedRealms.add(realm.id);
      const prints = realm.nodes.map((e) => getPrintForCard(e.bossId, e.bossPrintId));
      await preloadPrintTextures(prints);
      if (this.stage?._destroyed || this.root?.destroyed) return;
    }
  }

  async selectRealm(index, { keepNodeId = null } = {}) {
    const clamped = ((index % STAGE_REALMS.length) + STAGE_REALMS.length) % STAGE_REALMS.length;
    const changed = clamped !== this.realmIndex;
    this.realmIndex = clamped;
    const realm = this.currentRealm;

    if (keepNodeId) {
      const idx = realm.nodes.findIndex((n) => n.id === keepNodeId);
      this.selectedIndex = idx >= 0 ? idx : 0;
    } else {
      // Auto-focus the first uncleared node in this realm so returning feels effortless!
      const firstOpen = realm.nodes.findIndex((n) => !this.stage.clearedNodes.has(n.id));
      this.selectedIndex = firstOpen >= 0 ? firstOpen : 0;
    }

    this.pawnHop = null;
    this._rebuildRealmNodes();
    this._syncRealmBar();
    this.relayout();
    await this._ensureRealmAssets(realm);
    if (this.stage?._destroyed || this.root?.destroyed || this.currentRealm.id !== realm.id) return;
    this.relayout();
    this._refreshNodes();
    this._syncEncounterCard();

    const sel = this.nodeDisplays[this.selectedIndex];
    if (sel) {
      this.pawnX = sel.px;
      this.pawnY = sel.py;
      this.pawn.position.set(this.pawnX, this.pawnY);
    }
    if (changed && this.active) {
      this.stage.audio.cardPickup();
      this.stage.vfx.unrollSweep(Number.parseInt(realm.accentHex.replace('#', ''), 16) || 0xf0c975, this.stage.palette.lightMode);
      this.stage._announce(`已展開${realm.title}：${realm.protagonistArc}`);
    }
  }

  getNextEncounter(encId) {
    for (const realm of STAGE_REALMS) {
      const edge = realm.edges.find(([fromId]) => fromId === encId);
      if (edge) {
        const next = realm.nodes.find((n) => n.id === edge[1]);
        if (next) return { realm, encounter: next };
      }
      const idx = realm.nodes.findIndex((n) => n.id === encId);
      if (idx >= 0 && idx + 1 < realm.nodes.length) {
        return { realm, encounter: realm.nodes[idx + 1] };
      }
    }
    return null;
  }

  async show() {
    this.active = true;
    this.diving = false;
    this.diveAge = 0;
    this.camContainer.scale.set(1);
    this.camContainer.alpha = 1;
    this.root.visible = true;

    // If returning from a battle encounter, snap to that realm & advance cursor to next uncleared branch!
    const lastId = this.stage.activeEncounter?.id || null;
    if (lastId) {
      const rIdx = STAGE_REALMS.findIndex((r) => r.nodes.some((n) => n.id === lastId));
      if (rIdx >= 0) {
        this.realmIndex = rIdx;
        const realm = STAGE_REALMS[rIdx];
        const nextEdge = this.stage.clearedNodes.has(lastId)
          ? realm.edges.find(([fromId, toId]) => fromId === lastId && !this.stage.clearedNodes.has(toId))
          : null;
        await this.selectRealm(rIdx, { keepNodeId: nextEdge ? nextEdge[1] : lastId });
        return;
      }
    }
    await this.selectRealm(this.realmIndex, { keepNodeId: this.currentEncounters[this.selectedIndex]?.id });
  }

  hide() {
    this.active = false;
    this.diving = false;
    this.root.visible = false;
  }

  applyPalette() {
    this._paintChrome();
    this._refreshNodes();
  }

  applyLocale(locale) {
    if (this.encBtnTxt) {
      this.encBtnTxt.text = t('stage.map.enter', [], locale);
      this.encBtnTxt.style.fontSize = locale === 'en' ? 14 : 16;
      this.encBtnTxt.style.letterSpacing = locale === 'en' ? 1.5 : 3;
    }
    this._syncRealmBar();
    this._refreshNodes();
    this._paintChrome();
    this._syncEncounterCard();
  }

  _paintChrome() {
    const p = this.stage.palette;
    const realm = this._realmCopy(this.currentRealm);
    const narrow = Boolean(this.stage.layout.narrow);
    const en = this._isEn();
    const totalCleared = MAP_ENCOUNTERS.filter((e) => this.stage.clearedNodes.has(e.id)).length;
    const heroTitle = en ? PROTAGONIST.titleEn : PROTAGONIST.title;

    this.headerTitle.text = narrow
      ? `${realm.title} (${totalCleared}/${MAP_ENCOUNTERS.length})`
      : `${realm.title}  ·  ${heroTitle} (${totalCleared}/${MAP_ENCOUNTERS.length})`;
    this.headerTitle.style.letterSpacing = en ? (narrow ? 0.6 : 1.4) : (narrow ? 2 : 4);
    this.headerTitle.style.fill = p.lightMode ? '#3b2412' : p.hudTitleFill;
    this.headerTitle.style.dropShadow.alpha = p.lightMode ? 0.08 : 0.85;
    this.headerSub.text = `${realm.source} — ${realm.protagonistArc}`;
    this.headerSub.style.fill = p.lightMode ? '#5e462d' : p.hudSubFill;

    // Harmonize Chronicler's lantern glow subtly to the active Realm!
    if (this.pawnAura) {
      const accent = Number.parseInt(this.currentRealm.accentHex.replace('#', ''), 16) || 0xffd778;
      this.pawnAura.tint = accent;
    }

    // Tier B: Tactile Carved Song-Lacquer Encounter Scroll Plaque with Bevel & Corner Brackets!
    this.encBg.clear();
    // Deep tabletop cast shadow
    this.encBg.roundRect(-304, -60, 612, 134, 18)
      .fill({ color: 0x000000, alpha: p.lightMode ? 0.24 : 0.56 });
    // Recessed dark lower bevel thickness
    this.encBg.roundRect(-306, -63, 612, 134, 18)
      .fill({ color: p.lightMode ? 0x5c3e20 : 0x080604, alpha: 0.96 });
    // Main carved lacquer plaque body
    this.encBg.roundRect(-306, -66, 612, 132, 18)
      .fill({ color: p.hudFill, alpha: 0.97 })
      .stroke({ width: 1.8, color: p.hudBorder, alpha: p.lightMode ? 0.78 : 0.62 });
    // Top-lip warm studio specular bevel highlight
    this.encBg.moveTo(-288, -64.5).lineTo(288, -64.5)
      .stroke({ width: 1.2, color: 0xfff0c4, alpha: p.lightMode ? 0.55 : 0.26 });
    // Inner engraved hairline fillet & 4 gilded corner ornaments
    this.encBg.roundRect(-298, -58, 596, 116, 12)
      .stroke({ width: 0.9, color: p.hudBorder, alpha: p.lightMode ? 0.34 : 0.22 });
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const cx = sx * 296;
      const cy = sy * 56;
      this.encBg.moveTo(cx - sx * 12, cy).lineTo(cx, cy).lineTo(cx, cy - sy * 12)
        .stroke({ width: 1.5, color: 0xf2cf7e, alpha: 0.62 });
    }
    // Baked ambient occlusion well behind boss medallion
    this.encBg.circle(-242, 2, 48).fill({ color: 0x000000, alpha: 0.42 });

    this.encTitle.style.fill = p.hudTextFill;
    this.encLore.style.fill = p.lightMode ? '#4a3622' : '#ded4bc';
    this.encSetTag.style.fill = p.lightMode ? '#9e4516' : p.hudTitleFill;
    this.encReward.style.fill = p.lightMode ? '#1e6e4f' : p.pillTextFill;

    // Tier B: Tactile Extruded Supercell/Hearthstone Wax-Seal Battle Button!
    this.encBtnBg.clear();
    // Bottom extruded 3D ledge + contact shadow
    this.encBtnBg.roundRect(-54, -27, 108, 68, 16)
      .fill({ color: 0x000000, alpha: 0.42 });
    this.encBtnBg.roundRect(-54, -30, 108, 68, 16)
      .fill({ color: 0x3b120a, alpha: 0.98 })
      .stroke({ width: 1.2, color: 0x8f5b24, alpha: 0.75 });
    // Sculpted upper button face
    this.encBtnBg.roundRect(-54, -35, 108, 66, 15)
      .fill({ color: p.gongReadyFill, alpha: 0.99 })
      .stroke({ width: 1.9, color: p.gongReadyBorder, alpha: 0.98 });
    // Crisp top-lip glossy specular highlight (Supercell tactile chunkiness!)
    this.encBtnBg.roundRect(-46, -32.5, 92, 10, 5)
      .fill({ color: 0xfff4cf, alpha: p.lightMode ? 0.24 : 0.16 });
    this.encBtnBg.moveTo(-40, -33.5).lineTo(40, -33.5)
      .stroke({ width: 1.3, color: 0xfff8de, alpha: 0.65 });
    // Inner gold seal trim
    this.encBtnBg.roundRect(-48, -29, 96, 54, 11)
      .stroke({ width: 0.9, color: 0xffe49e, alpha: 0.35 });
    this.encBtnTxt.style.fill = p.gongReadyText;
    this.encBtnSub.style.fill = p.lightMode ? '#ffe8b8' : p.gongSubText;

    this._drawMapBorder();
    this._paintFormSwitcher();
  }

  _drawMapBorder() {
    const { x, y, w, h } = this.mapRect;
    const p = this.stage.palette;
    const accent = Number.parseInt(this.currentRealm.accentHex.replace('#', ''), 16) || p.matBorderColor || 0xe6be6e;
    this.mapBorder.clear();
    this.mapBorder.roundRect(x, y, w, h, 20)
      .stroke({ width: 2, color: accent, alpha: p.lightMode ? 0.72 : 0.52 });
    this.mapBorder.roundRect(x + 6, y + 6, w - 12, h - 12, 15)
      .stroke({ width: 1, color: accent, alpha: 0.24 });
  }

  relayout() {
    const { w, h, cx, narrow, safe = { top: 0, bottom: 0, left: 0, right: 0 } } = this.stage.layout;
    if (!w) return;

    const topPad = Math.max(narrow ? h * 0.165 : h * 0.22, safe.top + (narrow ? 96 : 108));
    const botPad = Math.max(narrow ? h * 0.245 : h * 0.22, safe.bottom + 148);
    const sidePad = Math.max(narrow ? 14 : Math.max(48, w * 0.075), Math.max(safe.left, safe.right) + 12);
    const mw = Math.max(260, w - sidePad * 2);
    const mh = Math.max(210, h - topPad - botPad);
    const mx = (w - mw) / 2;
    const my = topPad;
    this.mapRect = { x: mx, y: my, w: mw, h: mh };

    this.camContainer.pivot.set(cx, my + mh / 2);
    this.camContainer.position.set(cx, my + mh / 2);

    this.mapMask.clear();
    this.mapMask.roundRect(mx, my, mw, mh, 20).fill({ color: 0xffffff });

    if (this.mapSprite.texture && this.mapSprite.texture !== PIXI.Texture.WHITE) {
      const tw = Math.max(1, this.mapSprite.texture.width);
      const th = Math.max(1, this.mapSprite.texture.height);
      const scale = Math.max((mw + 28) / tw, (mh + 28) / th);
      this.mapSprite.scale.set(scale);
    }
    this.mapSprite.position.set(mx + mw / 2, my + mh / 2);
    if (this.normalSprite) {
      this.normalSprite.position.set(mx + mw / 2, my + mh / 2);
      this.normalSprite.width = this.mapSprite.width;
      this.normalSprite.height = this.mapSprite.height;
    }
    this.mapShade.position.set(mx + mw / 2, my + mh / 2);
    this.mapShade.width = mw + 24;
    this.mapShade.height = mh + 24;

    // Position realm nodes
    const byId = new Map();
    this.nodeDisplays.forEach((nd) => {
      nd.px = mx + mw * nd.enc.x;
      nd.py = my + mh * nd.enc.y;
      nd.group.position.set(nd.px, nd.py);
      nd.label.style.fontSize = narrow ? 10.5 : 13;
      nd.tag.visible = !narrow;
      byId.set(nd.enc.id, nd);
    });

    // Draw explicit branching & converging gold-ink roads!
    this.roadGraphic.clear();
    const clearedSet = this.stage.clearedNodes;
    const realmAccent = Number.parseInt(this.currentRealm.accentHex.replace('#', ''), 16) || 0xf0cf82;
    this.currentRealm.edges.forEach(([fromId, toId], idx) => {
      const a = byId.get(fromId);
      const b = byId.get(toId);
      if (!a || !b) return;
      const dy = b.py - a.py;
      const curveLift = Math.abs(dy) < 28 ? (idx % 2 === 0 ? -24 : 24) : (dy < 0 ? -18 : 18);
      const midX = (a.px + b.px) * 0.5;
      const midY = (a.py + b.py) * 0.5 + curveLift;

      const bothCleared = clearedSet.has(fromId) && clearedSet.has(toId);
      const fromCleared = clearedSet.has(fromId);

      // Ink shadow bed
      this.roadGraphic.moveTo(a.px, a.py).quadraticCurveTo(midX, midY, b.px, b.py)
        .stroke({ width: bothCleared ? 6 : 4.5, color: 0x090705, alpha: 0.48 });

      // Luminous gold-ink trail (brightens as the protagonist clears branches!)
      this.roadGraphic.moveTo(a.px, a.py).quadraticCurveTo(midX, midY, b.px, b.py)
        .stroke({
          width: bothCleared ? 3 : (fromCleared ? 2.4 : 1.7),
          color: bothCleared ? 0xffe49c : (fromCleared ? realmAccent : 0xd5cbb4),
          alpha: bothCleared ? 0.94 : (fromCleared ? 0.8 : 0.46),
        });
    });

    if (!this.pawnHop && this.nodeDisplays[this.selectedIndex]) {
      this.pawnX = this.nodeDisplays[this.selectedIndex].px;
      this.pawnY = this.nodeDisplays[this.selectedIndex].py;
      this.pawn.position.set(this.pawnX, this.pawnY);
    }

    // Header & Encounter Card layout (safe-area aware for iOS Dynamic Island & home indicator)
    const headerY = Math.max(narrow ? h * 0.132 : h * 0.145, safe.top + (narrow ? 76 : 84));
    this.headerTitle.position.set(cx, headerY);
    this.headerTitle.style.fontSize = narrow ? 14 : 20;
    this.headerSub.position.set(cx, headerY + (narrow ? 20 : 30));
    this.headerSub.visible = !narrow;

    const cardScale = narrow ? Math.min(0.60, (w - 14 - safe.left - safe.right) / 612) : Math.min(1.02, w / 1220);
    this.encCard.position.set(cx, h - safe.bottom - 86);
    this.encCard.scale.set(cardScale);

    if (this.formPill) {
      this.formPill.position.set(mx + mw - (narrow ? 10 : 14), my + (narrow ? 10 : 14));
    }

    this._applyChroniclerFormVisibility();
    this._paintChrome();
    this._refreshNodes();
  }

  _refreshNodes() {
    const clearedSet = this.stage.clearedNodes;
    const realm = this.currentRealm;
    const en = this._isEn();
    this.nodeDisplays.forEach((nd, idx) => {
      const nc = this._nodeCopy(nd.enc);
      const cleared = clearedSet.has(nd.enc.id);
      const selected = idx === this.selectedIndex;
      const isFinale = nd.enc.branchTag === '終章';
      const mat = STAGE_PALETTES[nd.enc.matKey];
      const swatchNum = Number.parseInt((mat?.swatch || realm.accentHex || '#e6be6e').replace('#', ''), 16);

      nd.label.text = nc.title;
      nd.label.style.letterSpacing = en ? 0.3 : 1.2;
      nd.tag.text = nc.branchTag || realm.seal;
      nd.tag.style.letterSpacing = en ? 0.3 : 0.8;

      nd.ring.clear();
      const baseR = isFinale ? 16 : 14;
      const r = selected ? baseR + 3 : baseR;
      // Tier B: Sculpted 2.5D Carved Seal-Stone Map Pin (baked ground shadow + 3D stone depth + top specular bevel!)
      nd.ring.ellipse(0, 6.2, r + 3, r * 0.52).fill({ color: 0x000000, alpha: 0.56 });
      // Extruded carved bronze/obsidian stone pedestal wall
      nd.ring.circle(0, 3.4, r + 0.6).fill({ color: cleared ? 0x6e4b12 : 0x0b0806, alpha: 0.98 })
        .stroke({ width: 1.1, color: cleared ? 0xaa7b28 : 0x3b2c1a, alpha: 0.85 });
      // Main carved stone face
      nd.ring.circle(0, 0, r)
        .fill({ color: cleared ? 0xebbf5b : 0x1a1410, alpha: 0.98 })
        .stroke({ width: selected ? 2.8 : 2, color: selected ? 0xfff3c4 : swatchNum, alpha: 0.98 });
      // Recessed concentric carved seal groove (baked AO)
      nd.ring.circle(0, 0, r - 3.6)
        .fill({ color: cleared ? 0xd9a43c : 0x100c09, alpha: 0.95 })
        .stroke({ width: 1, color: cleared ? 0xfff0b8 : 0x000000, alpha: 0.45 });
      // Crisp top-arc warm studio specular bevel highlight (explicit moveTo avoids Pixi v8 path connector)
      const sa0 = Math.PI * 1.16;
      const sa1 = Math.PI * 1.84;
      const sr = r - 1.4;
      nd.ring.moveTo(Math.cos(sa0) * sr, Math.sin(sa0) * sr)
        .arc(0, 0, sr, sa0, sa1)
        .stroke({ width: 1.7, color: 0xfff6d4, alpha: selected ? 0.82 : 0.46, cap: 'round' });
      if (!cleared) {
        // Faceted glowing mineral stone gem core + specular catchlight
        const coreR = isFinale ? 7 : 5.5;
        nd.ring.circle(0, 0.8, coreR + 1).fill({ color: 0x000000, alpha: 0.5 });
        nd.ring.circle(0, 0, coreR).fill({ color: swatchNum, alpha: 0.98 });
        nd.ring.circle(-coreR * 0.28, -coreR * 0.28, coreR * 0.34).fill({ color: 0xffffff, alpha: 0.62 });
      }
      nd.clearedTick.visible = cleared;
      nd.halo.tint = selected ? 0xffe694 : swatchNum;
      nd.halo.alpha = selected ? 0.56 : 0.24;
    });
    this._syncRealmBar();
  }

  _syncEncounterCard() {
    const rawEnc = this.currentEncounters[this.selectedIndex];
    if (!rawEnc) return;
    const enc = this._nodeCopy(rawEnc);
    const en = this._isEn();
    const cleared = this.stage.clearedNodes.has(enc.id);
    const mat = STAGE_PALETTES[enc.matKey];
    // Only what a first clear would grant: shipped sets, not yet owned (Decision 31 (a)).
    const unlocks = encounterUnlocks(this.stage.sandbox, enc);
    const rewardParts = [];
    if (unlocks.mat) {
      const title = STAGE_PALETTES[unlocks.mat].shortTitle;
      rewardParts.push(en ? `"${EN_MAT_NAMES[unlocks.mat] || title}" Mat` : `「${title}」弈席`);
    }
    if (unlocks.sleeve) {
      const name = CARD_SLEEVES[unlocks.sleeve].name;
      rewardParts.push(en ? `"${EN_SLEEVE_NAMES[unlocks.sleeve] || name}" Sleeve` : `「${name}」卡背`);
    }

    this.encSetTag.text = `${enc.sourceRef} · ${enc.branchTag}${cleared ? (en ? '  ★ Chronicle Recorded' : '  ★ 已收錄手記') : ''}`;
    this.encTitle.scale.set(1);
    this.encTitle.text = `${enc.title} — ${enc.opponentName}`;
    if (this.encTitle.width > 346) {
      this.encTitle.scale.set(346 / this.encTitle.width);
    }
    this.encLore.text = cleared && enc.epilogue ? enc.epilogue : enc.lore;
    this.encReward.text = rewardParts.length
      ? (en
          ? `★ Stage first clear: ${rewardParts.join(' + ')} + ${enc.rewardCoins} Stage coins (kept on the Stage)`
          : `★ 弈境首破：${rewardParts.join(' ＋')} ＋ ${enc.rewardCoins} 弈境靈錢（只留在弈境）`)
      : (en
          ? `Tactic: ${enc.tactic} (+${enc.rewardCoins} Stage coins)`
          : `戰術提示：${enc.tactic}（弈境勝賞 ${enc.rewardCoins} 靈錢）`);

    const print = getPrintForCard(enc.bossId, enc.bossPrintId);
    const tex = getPrintTexture(print);
    if (tex && tex !== PIXI.Texture.WHITE) {
      this.bossSprite.texture = tex;
      const cover = Math.max(92 / Math.max(1, tex.width), 92 / Math.max(1, tex.height));
      this.bossSprite.scale.set(cover);
    }
    this.bossRing.clear();
    const accent = Number.parseInt((mat?.swatch || this.currentRealm.accentHex || '#e6be6e').replace('#', ''), 16);
    // Tier B: Sculpted triple-ring antique bronze boss medallion bezel
    this.bossRing.circle(-242, 0, 46.5).stroke({ width: 3.2, color: 0x382410, alpha: 0.9 });
    this.bossRing.circle(-242, 0, 45).stroke({ width: 2.3, color: accent, alpha: 0.96 });
    const ba0 = Math.PI * 1.15;
    const ba1 = Math.PI * 1.85;
    this.bossRing.moveTo(-242 + Math.cos(ba0) * 45, Math.sin(ba0) * 45)
      .arc(-242, 0, 45, ba0, ba1)
      .stroke({ width: 1.6, color: 0xfff4cf, alpha: 0.72, cap: 'round' });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      this.bossRing.circle(-242 + Math.cos(a) * 45, Math.sin(a) * 45, 2.4).fill({ color: 0xffe8a3 });
    }
  }

  selectNode(index, animatePawn = true) {
    const list = this.currentEncounters;
    const clamped = Math.max(0, Math.min(list.length - 1, index));
    this.selectedIndex = clamped;
    const nd = this.nodeDisplays[clamped];
    if (nd && animatePawn && !this.stage.isReducedMotion?.()) {
      this.stage.audio.pawnHop();
      nd.popSpring = 0.65;
      this.pawnHop = {
        x0: this.pawnX,
        y0: this.pawnY,
        x1: nd.px,
        y1: nd.py,
        age: 0,
        duration: 0.44,
        destIdx: clamped,
      };
    } else if (nd) {
      this.pawnHop = null;
      this.pawnX = nd.px;
      this.pawnY = nd.py;
      this.pawn.position.set(this.pawnX, this.pawnY);
    }
    this._refreshNodes();
    this._syncEncounterCard();
    const enc = list[clamped];
    this.stage._announce(`已移至${this.currentRealm.shortTitle}・${enc.title}（${enc.branchTag}），對手為 ${enc.opponentName}。按 Enter 赴約開戰。`);
  }

  launchSelectedEncounter() {
    if (!this.active || this.diving) return;
    const enc = this.currentEncounters[this.selectedIndex];
    if (!enc) return;
    this.stage.audio.unveil();
    this.stage.audio.cardSnap();
    if (this.stage.isFastOrReduced?.()) {
      this.diving = false;
      this.stage.startMapEncounter(enc);
      return;
    }
    this.diving = true;
    this.diveAge = 0;
    this.diveTarget = this.nodeDisplays[this.selectedIndex];
    this.stage._syncSkipButton?.();
    if (this.diveTarget) {
      this.stage.vfx.shockwave(this.diveTarget.px, this.diveTarget.py, {
        color: 0xffe494,
        maxRadius: 210,
        lineWidth: 4.5,
        duration: 0.52,
      });
    }
  }

  handleKey(e) {
    if (!this.active) return false;
    if (this.diving) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        e.preventDefault();
        this.stage.skipSequence?.();
        return true;
      }
      return false;
    }
    const len = this.currentEncounters.length;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      this.stage.audio.unlock();
      this.selectNode((this.selectedIndex + 1) % len, true);
      return true;
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      this.stage.audio.unlock();
      this.selectNode((this.selectedIndex - 1 + len) % len, true);
      return true;
    }
    if (e.key === 'q' || e.key === 'Q' || e.key === '[') {
      this.stage.audio.unlock();
      this.selectRealm(this.realmIndex - 1);
      return true;
    }
    if (e.key === 'e' || e.key === 'E' || e.key === ']') {
      this.stage.audio.unlock();
      this.selectRealm(this.realmIndex + 1);
      return true;
    }
    if (e.key >= '1' && e.key <= '7') {
      const target = Number(e.key) - 1;
      if (target < len) {
        this.stage.audio.unlock();
        this.selectNode(target, true);
        return true;
      }
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.repeat) return true;
      e.preventDefault();
      this.stage.audio.unlock();
      this.launchSelectedEncounter();
      return true;
    }
    return false;
  }

  update(dt, time) {
    if (!this.active) return;
    const reduced = Boolean(this.stage.isReducedMotion?.());

    if (reduced) {
      if (this.pawnHop) {
        const h = this.pawnHop;
        this.pawnHop = null;
        this.pawnX = h.x1;
        this.pawnY = h.y1;
        this.pawn.position.set(this.pawnX, this.pawnY);
      }
      this.pawnEmote = null;
      this.pawnLandSpring = 0;
      this.pawnTilt = 0;
      this.lanternAngle = 0;
      this.lanternVel = 0;
      this.pawnBody.position.y = 0;
      this.pawnBody.rotation = 0;
      this.pawnBody.scale.set(this.pawnFacing, 1);
      this.pawnPedestal.position.y = 0;
      this.pawnShadow.scale.set(1);

      if (this.spriteLanternGlow && this.spriteLanternGlow.visible) {
        this.spriteLanternGlow.scale.set(0.94);
        this.spriteLanternGlow.alpha = 0.62;
      }
      if (this.piyingSeals && this.piyingOrbitLayer?.visible) {
        this.piyingSeals.forEach((seal, i) => {
          const ang = i * Math.PI;
          seal.position.set(Math.cos(ang) * 32, -38 + Math.sin(ang) * 11);
          seal.scale.set(0.84);
        });
      }
      if (this.pawnAura) this.pawnAura.alpha = 0.15;

      const lanternWorldX = this.pawnX + this.pawnFacing * (this.chroniclerForm === 'lantern' ? 24 : 0);
      const lanternWorldY = this.pawnY - 34;
      if (this.lanternLight) {
        this.lanternLight.position.set(lanternWorldX, lanternWorldY);
        this.lanternLight.scale.set(1);
        this.lanternLight.alpha = this.stage.palette.lightMode ? 0.24 : 0.46;
      }
      if (this.lanternReliefFilter && this.mapSprite.filters?.length && this.mapSprite.width > 1 && this.mapSprite.height > 1) {
        const u = this.lanternReliefFilter.resources.lanternUniforms.uniforms;
        u.uLightUv[0] = (lanternWorldX - this.mapSprite.x) / this.mapSprite.width + 0.5;
        u.uLightUv[1] = (lanternWorldY - this.mapSprite.y) / this.mapSprite.height + 0.5;
        const meta = CHRONICLER_FORMS.find((c) => c.key === this.chroniclerForm) || CHRONICLER_FORMS[0];
        const hex = meta.lightColor || 0xffd26e;
        u.uLightColor[0] = ((hex >> 16) & 255) / 255;
        u.uLightColor[1] = ((hex >> 8) & 255) / 255;
        u.uLightColor[2] = (hex & 255) / 255;
        u.uLightParams[0] = 0.46;
        u.uLightParams[1] = this.stage.palette.lightMode ? 0.52 : 1.02;
        u.uLightParams[2] = 0.16;
        u.uLightParams[3] = this.mapSprite.width / Math.max(1, this.mapSprite.height);
      }
      for (const ff of this.fireflies) ff.sp.alpha = 0;
      for (const b of this.trailBeads) b.g.destroy();
      this.trailBeads.length = 0;

      let firstUncleared = null;
      this.nodeDisplays.forEach((nd, idx) => {
        const sel = idx === this.selectedIndex;
        if (!firstUncleared && !this.stage.clearedNodes.has(nd.enc.id)) firstUncleared = nd;
        nd.halo.scale.set(sel ? 1.04 : 0.92);
        nd.popSpring = 0;
        nd.group.scale.set(nd.hovered ? 1.08 : 1.0);
      });
      if (this.nextBeacon) {
        if (firstUncleared && firstUncleared !== this.nodeDisplays[this.selectedIndex]) {
          this.nextBeacon.visible = true;
          this.nextBeacon.position.set(firstUncleared.px, firstUncleared.py - 36);
        } else {
          this.nextBeacon.visible = false;
        }
      }
      if (this.diving) {
        const enc = this.currentEncounters[this.selectedIndex];
        this.diving = false;
        this.camContainer.scale.set(1);
        this.camContainer.alpha = 1;
        this.stage._syncSkipButton?.();
        if (enc) this.stage.startMapEncounter(enc);
      } else if (this.stage.layout.w) {
        this.camContainer.scale.set(1);
        this.camContainer.alpha = 1;
        this.camContainer.position.set(this.stage.layout.cx, this.mapRect.y + this.mapRect.h / 2);
      }
      return;
    }

    // 1. Supercell 3-Phase Squash-and-Stretch Hop + Anticipation + Elastic Landing + Poke Emote!
    let targetTilt = 0;
    let movePush = 0;
    let squashX = 1;
    let squashY = 1;
    let hopArc = 0;
    let hoppingAirborne = false;

    if (this.pawnHop) {
      const h = this.pawnHop;
      h.age += dt;
      const t = Math.min(1, h.age / h.duration);
      const dx = h.x1 - h.x0;
      if (Math.abs(dx) > 4) this.pawnFacing = dx >= 0 ? 1 : -1;

      if (t < 0.14) {
        // Phase 1: Chunky anticipation squat before takeoff!
        const u = Math.sin((t / 0.14) * Math.PI * 0.5);
        squashX = 1 + u * 0.24;
        squashY = 1 - u * 0.24;
        this.pawnBody.position.y = u * 4.5;
        this.pawnPedestal.position.y = 0;
        this.pawnShadow.scale.set(1 + u * 0.14, 1);
      } else {
        // Phase 2: Stretched parabolic leap across the ink scroll!
        hoppingAirborne = true;
        const f = Math.min(1, (t - 0.14) / 0.86);
        const ease = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
        const arcSin = Math.sin(f * Math.PI);
        hopArc = arcSin * 44;
        targetTilt = this.pawnFacing * arcSin * 0.26;
        movePush = -this.pawnFacing * arcSin * 16;

        // Vertical stretch at takeoff & peak, gently readying for landing squash
        squashX = 1 - arcSin * 0.16;
        squashY = 1 + arcSin * 0.20;

        this.pawnX = h.x0 + dx * ease;
        this.pawnY = h.y0 + (h.y1 - h.y0) * ease;
        this.pawn.position.set(this.pawnX, this.pawnY);
        this.pawnBody.position.y = -hopArc;
        this.pawnPedestal.position.y = -hopArc * 0.14;
        this.pawnShadow.scale.set(Math.max(0.55, 1 - hopArc * 0.0085));

        // Organic fading dry-brush gold-ink trail droplets behind the leap (p5.brush inspired!)
        if (time - this.lastTrailAt > 0.032 && f < 0.92) {
          this.lastTrailAt = time;
          const bead = new PIXI.Graphics();
          const rad = 2.6 + Math.random() * 3.8;
          const isInk = Math.random() < 0.35;
          bead.ellipse(0, 0, rad * 1.45, rad * 0.82)
            .fill({ color: isInk ? 0x16120d : 0xf7d882, alpha: isInk ? 0.52 : 0.72 });
          bead.position.set(this.pawnX + (Math.random() - 0.5) * 7, this.pawnY + 5 + (Math.random() - 0.5) * 5);
          bead.rotation = Math.atan2(h.y1 - h.y0, dx) + (Math.random() - 0.5) * 0.35;
          this.trailLayer.addChild(bead);
          this.trailBeads.push({ g: bead, age: 0, life: 0.85 + Math.random() * 0.45 });
        }

        // Gentle lantern ember / ink-feather sparks trailing in midair!
        if (time - this.lastSparkAt > 0.06 && f < 0.9) {
          this.lastSparkAt = time;
          const meta = CHRONICLER_FORMS.find((c) => c.key === this.chroniclerForm) || CHRONICLER_FORMS[0];
          this.stage.vfx.burst(this.pawnX + this.pawnFacing * 12, this.pawnY - hopArc - 14, {
            count: 2,
            colors: [meta.lightColor, 0xffe494],
            speedMin: 14,
            speedMax: 46,
            sizeMin: 2.5,
            sizeMax: 5.5,
            lifeMin: 0.26,
            lifeMax: 0.50,
            gravity: -16,
          });
        }
      }

      if (t >= 1) {
        const destNode = this.nodeDisplays[h.destIdx];
        this.pawnHop = null;
        this.pawnLandSpring = 1.0;
        this.pawnBody.position.y = 0;
        this.pawnPedestal.position.y = 0;
        this.pawnShadow.scale.set(1);
        this.lanternVel += -this.pawnFacing * 6.8;
        if (destNode) destNode.popSpring = 1.0;
        this.stage.triggerShake?.(3.4, 0, 1);
        this.stage.audio.pawnLand();
        const gp = this.pawn.getGlobalPosition();
        this.stage.vfx.shockwave(gp.x, gp.y, { color: 0xf7df94, maxRadius: 64, lineWidth: 2.4, duration: 0.36 });
        this.stage.vfx.shockwave(gp.x, gp.y, { color: 0xffffff, maxRadius: 36, lineWidth: 1.5, duration: 0.24 });
      }
    } else if (this.pawnEmote) {
      // Playful Brawl Stars-inspired poke bounce-flourish!
      const em = this.pawnEmote;
      em.age += dt;
      const u = Math.min(1, em.age / em.duration);
      const jump = Math.sin(u * Math.PI);
      hopArc = jump * 26;
      this.pawnBody.position.y = -hopArc;
      this.pawnPedestal.position.y = -hopArc * 0.1;
      this.pawnShadow.scale.set(1 - jump * 0.2);
      targetTilt = Math.sin(u * Math.PI * 2) * 0.28;
      squashX = 1 - Math.sin(u * Math.PI) * 0.14;
      squashY = 1 + Math.sin(u * Math.PI) * 0.18;
      if (u >= 1) {
        this.pawnEmote = null;
        this.pawnBody.position.y = 0;
        this.pawnShadow.scale.set(1);
      }
    } else {
      const idleBob = Math.abs(Math.sin(time * 2.4));
      this.pawnBody.position.y = -idleBob * (this.chroniclerForm === 'crane' ? 6.5 : 3.6);
      this.pawnPedestal.position.y = 0;
      squashX = 1 + (1 - idleBob) * 0.035;
      squashY = 1 - (1 - idleBob) * 0.035;
    }

    // Damped elastic landing squash-rebound (Supercell chunky toy feel!)
    if (this.pawnLandSpring > 0.005) {
      this.pawnLandSpring *= Math.exp(-9.5 * dt);
      const wave = Math.cos(this.pawnLandSpring * Math.PI * 2.2) * this.pawnLandSpring;
      squashX += wave * 0.26;
      squashY -= wave * 0.24;
    }

    // Smooth leaning + facing + squash-and-stretch application
    const k = 1 - Math.exp(-12 * dt);
    this.pawnTilt += (targetTilt - this.pawnTilt) * k;
    this.pawnBody.rotation = this.pawnTilt;
    const smoothFace = this.pawnBody.scale.x === 0 ? this.pawnFacing : Math.sign(this.pawnBody.scale.x);
    const faceBlend = smoothFace + (this.pawnFacing - smoothFace) * (1 - Math.exp(-18 * dt));
    const finalFace = Math.abs(faceBlend) < 0.15 ? this.pawnFacing : Math.sign(faceBlend);
    this.pawnBody.scale.set(finalFace * squashX, squashY);

    // Form-specific live animations over the painted 2.5D studio figurines!
    const windTorque = Math.sin(time * 2.7) * 1.4 + movePush;
    this.lanternVel += (-26 * this.lanternAngle - 4.2 * this.lanternVel + windTorque) * dt;
    this.lanternAngle = Math.max(-0.78, Math.min(0.78, this.lanternAngle + this.lanternVel * dt));

    if (this.spriteLanternGlow && this.spriteLanternGlow.visible) {
      const pulse = 0.88 + Math.sin(time * 5.2) * 0.14 + Math.sin(time * 12.1) * 0.05;
      this.spriteLanternGlow.scale.set(pulse);
      this.spriteLanternGlow.alpha = 0.62 + Math.sin(time * 5.2) * 0.14;
    }
    if (this.piyingSeals && this.piyingOrbitLayer?.visible) {
      const spinSpeed = (hoppingAirborne || this.pawnEmote) ? 4.8 : 2.1;
      this.piyingSeals.forEach((seal, i) => {
        const ang = time * spinSpeed + i * Math.PI;
        seal.position.set(Math.cos(ang) * 32, -38 + Math.sin(ang) * 11);
        seal.scale.set(0.84 + Math.sin(ang) * 0.2);
      });
    }
    if (this.pawnAura) {
      this.pawnAura.alpha = 0.15 + Math.sin(time * 3.1) * 0.05;
    }

    // 1b. Real-time warm radial lantern illumination + 2.5D Depth-Normal Relief Shader uniforms!
    const lanternWorldX = this.pawnX + this.pawnFacing * (this.chroniclerForm === 'lantern' ? 24 : 0) - Math.sin(this.lanternAngle) * 12;
    const lanternWorldY = this.pawnY - hopArc - 34;
    const flicker = 0.94 + Math.sin(time * 5.6) * 0.06 + Math.sin(time * 13.3) * 0.025;
    if (this.lanternLight) {
      this.lanternLight.position.set(lanternWorldX, lanternWorldY);
      this.lanternLight.scale.set(flicker);
      this.lanternLight.alpha = this.stage.palette.lightMode ? 0.24 : 0.46;
    }
    if (this.lanternReliefFilter && this.mapSprite.filters?.length && this.mapSprite.width > 1 && this.mapSprite.height > 1) {
      const u = this.lanternReliefFilter.resources.lanternUniforms.uniforms;
      const ux = (lanternWorldX - this.mapSprite.x) / this.mapSprite.width + 0.5;
      const uy = (lanternWorldY - this.mapSprite.y) / this.mapSprite.height + 0.5;
      u.uLightUv[0] = ux;
      u.uLightUv[1] = uy;
      const meta = CHRONICLER_FORMS.find((c) => c.key === this.chroniclerForm) || CHRONICLER_FORMS[0];
      const hex = meta.lightColor || 0xffd26e;
      u.uLightColor[0] = ((hex >> 16) & 255) / 255;
      u.uLightColor[1] = ((hex >> 8) & 255) / 255;
      u.uLightColor[2] = (hex & 255) / 255;
      u.uLightParams[0] = 0.46 * (0.96 + (flicker - 0.94) * 0.5);
      u.uLightParams[1] = (this.stage.palette.lightMode ? 0.52 : 1.08) * flicker;
      u.uLightParams[2] = 0.16 + Math.min(0.14, hopArc * 0.003);
      u.uLightParams[3] = this.mapSprite.width / Math.max(1, this.mapSprite.height);
    }

    // 1c. Orbiting golden fireflies in the Chronicler's light halo
    for (const ff of this.fireflies) {
      const a = time * ff.speed + ff.phase;
      ff.sp.position.set(
        this.pawnX + Math.cos(a) * ff.radius,
        this.pawnY + ff.yLift - hopArc * 0.4 + Math.sin(a * 1.6) * 10,
      );
      ff.sp.alpha = 0.28 + 0.55 * (0.5 + 0.5 * Math.sin(time * 3.8 + ff.phase));
    }

    // 1d. Fade dry-brush hop trail droplets smoothly into the scroll
    for (let i = this.trailBeads.length - 1; i >= 0; i--) {
      const b = this.trailBeads[i];
      b.age += dt;
      if (b.age >= b.life) {
        b.g.destroy();
        this.trailBeads.splice(i, 1);
        continue;
      }
      const p = b.age / b.life;
      b.g.alpha = (1 - p) * (1 - p);
      b.g.scale.set(1 + p * 0.25);
    }

    // 2. Pulsing node halos + elastic pop springs + Habby "Next Stage" quest beacon
    let firstUncleared = null;
    this.nodeDisplays.forEach((nd, idx) => {
      const sel = idx === this.selectedIndex;
      if (!firstUncleared && !this.stage.clearedNodes.has(nd.enc.id)) {
        firstUncleared = nd;
      }
      nd.halo.scale.set(sel ? 1.04 + Math.sin(time * 4.2) * 0.16 : 0.92 + Math.sin(time * 2.2 + idx) * 0.08);
      if (nd.popSpring > 0.005) {
        nd.popSpring *= Math.exp(-9 * dt);
      } else {
        nd.popSpring = 0;
      }
      const baseScale = nd.hovered ? 1.1 : 1.0;
      const springPop = Math.sin(nd.popSpring * Math.PI) * 0.26;
      nd.group.scale.set(baseScale + springPop);
    });

    if (this.nextBeacon) {
      if (firstUncleared && firstUncleared !== this.nodeDisplays[this.selectedIndex]) {
        this.nextBeacon.visible = true;
        this.nextBeacon.position.set(firstUncleared.px, firstUncleared.py - 36 + Math.sin(time * 5.2) * 4.2);
      } else {
        this.nextBeacon.visible = false;
      }
    }

    // 3. Gentle parallax OR dramatic camera dive into battle
    if (this.diving) {
      this.diveAge += dt;
      const t = Math.min(1, this.diveAge / 0.46);
      const ease = t * t * (3 - 2 * t);
      const s = 1 + ease * 0.72;
      this.camContainer.scale.set(s);
      if (this.diveTarget) {
        const cx = this.stage.layout.cx;
        const cy = this.mapRect.y + this.mapRect.h / 2;
        this.camContainer.position.set(
          cx + (cx - this.diveTarget.px) * ease * 0.55,
          cy + (cy - this.diveTarget.py) * ease * 0.55,
        );
      }
      this.camContainer.alpha = 1 - ease * 0.72;
      if (t >= 1) {
        const enc = this.currentEncounters[this.selectedIndex];
        this.diving = false;
        this.stage._syncSkipButton?.();
        this.stage.startMapEncounter(enc);
      }
    } else if (this.stage.layout.w) {
      const targetX = this.stage.layout.cx + this.pointerOffsetX;
      const targetY = this.mapRect.y + this.mapRect.h / 2 + this.pointerOffsetY;
      const rate = 1 - Math.exp(-5 * dt);
      this.camContainer.position.x += (targetX - this.camContainer.position.x) * rate;
      this.camContainer.position.y += (targetY - this.camContainer.position.y) * rate;
    }
  }
}
