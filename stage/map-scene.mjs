/**
 * Mythseal 60fps PixiJS Multi-Realm Interactive Ink-Scroll World Map (萬象九洲星圖).
 *
 * Features 5 playable classical-literature PvE realms across Mythseal's 4 painted WebP scroll maps,
 * explicit branching & converging routes (岐路抉擇), and the main character's Chronicle storyline
 * (封契行者 · 執卷人 carrying the Blank Scroll of Ten Thousand Realms / 萬象無字卷).
 */
import * as PIXI from './vendor/pixi.min.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { CAMPAIGN_NODES } from '../campaign-content.mjs';
import { FIRE_MOUNTAIN } from '../activity-content.mjs';
import { STAGE_PALETTES, CARD_SLEEVES } from './palettes.mjs';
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

/** Main character framing tying all 5 classical realms into one Mythseal arc. */
export const PROTAGONIST = Object.freeze({
  title: '封契行者 · 執卷人',
  relic: '萬象無字卷',
  premise: '古卷散佚，許多典籍只記住了最響亮的勝者。你攜一冊《萬象無字卷》踏入山海與諸子古典，在每條岐路落子問心，替被遺忘的同行者留下一筆真實回聲。',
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
    source: '萬象原創 · 執卷人覺醒篇',
    protagonistArc: '執卷人於霧隱渡口拾起無字古卷，分赴北路赤焰與南路鏡月，集齊四族初誓方啟古典大門。',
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
        sourceRef: '萬象原創 · 執卷啟程',
        branchTag: '起點',
        x: 0.13,
        y: 0.56,
        bossId: 'duying',
        bossPrintId: 'legacy/duying',
        opponentName: '無岸舟人 · 渡影',
        opponentDeck: ['duying', 'qingxiao', 'yaoheng', 'cuixian', 'yunya', 'yanxin', 'shuangli', 'cangjiao'], // 23★
        opponentPrints: {},
        lore: '沒有岸的河上孤燈微晃。渡影將一冊《萬象無字卷》推過船案：「先落四子，看你能否在進退間聽見他人的聲音。」',
        epilogue: '行者手記：霧散處分出南北兩道——北赴青玉森庭與赤燼關，南渡鏡月澤。古卷扉頁浮現第一枚印記。',
        tactic: '初試漸丹節奏與同族共鳴；留意渡影的減力效果。',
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
        epilogue: '行者手記：赤燼關火勢收斂。你記下赤翎一句話——「敢於留丹反擊者，火亦讓路。」',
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
        tactic: '雲闕回復與封鎖兼備；善用漸丹後期優勢鎖定勝局。',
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
        epilogue: '行者手記：澤面映出執卷人自己的身影——無字卷從不替人決定真假，只記住你未曾動搖的那一著。',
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
        epilogue: '行者手記：歸墟之門洞開！四冊典籍在卷中齊鳴，執卷人的遠行正式啟程。',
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
    protagonistArc: '取經歸來後無字經失去沿途人聲。執卷人自花果山與長安出發，可擇北道「白骨與六耳問心」或南道「火焰山借扇」，終匯靈山雷音。',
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
    protagonistArc: '一朵不肯熄滅的蓮火映出空名冊。執卷人自陳塘海口與哪吒同行，抉擇「昆崙問命」或「人間杏壇」，最後在牧野長風為凡人寫下歸途。',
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
        epilogue: '行者手記：低星齊心亦能勝巨靈。你在無字卷記下「和而不同」，舉步前往牧野。',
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
        lore: '長風捲起最後一頁。盤古巨影立於清濁交界，問執卷人：「開天闢地以來皆論強弱，你敢把凡人的名字寫在榜首嗎？」',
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
    protagonistArc: '西湖煙雨中一把遺落油紙傘繫著未完之約。執卷人可走「保安堂藥香線」或「金山潮寺與蘭若夜燈線」，於雷峰暮塔前為相逢留一扇門。',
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
        tactic: '觀音與林黛玉雙減傷配封技；善用五選四留牌在終局打出錯位奇襲！',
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
        epilogue: '行者手記：精於算計者最怕遇見不按常理留牌的執卷人。紅樓深處琴音再起。',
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
    this.loadedRealms = new Set();

    // Camera parallax & dive transform
    this.camContainer = new PIXI.Container();
    this.root.addChild(this.camContainer);
    this.pointerOffsetX = 0;
    this.pointerOffsetY = 0;

    // Pawn parabolic hop state
    this.pawnX = 0;
    this.pawnY = 0;
    this.pawnHop = null;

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

    this.mapShade = new PIXI.Sprite(makeVignetteTexture());
    this.mapShade.anchor.set(0.5);
    this.mapInner.addChild(this.mapShade);

    // 2. Branching gold-ink journey roads + dynamic node markers + carved jade pawn
    this.roadGraphic = new PIXI.Graphics();
    this.mapInner.addChild(this.roadGraphic);

    this.nodesLayer = new PIXI.Container();
    this.mapInner.addChild(this.nodesLayer);

    // Carved Jade-and-Gold Traveler Pawn (執卷人玉棋)
    this.pawn = new PIXI.Container();
    this.pawnShadow = new PIXI.Graphics();
    this.pawnShadow.ellipse(0, 12, 13, 6).fill({ color: 0x000000, alpha: 0.55 });
    this.pawnBody = new PIXI.Container();
    const pGlow = new PIXI.Graphics();
    pGlow.circle(0, -10, 20).fill({ color: 0xffe08a, alpha: 0.28 });
    pGlow.blendMode = 'add';
    const pStone = new PIXI.Graphics();
    pStone.poly([0, -28, 12, -12, 8, 8, -8, 8, -12, -12]).fill({ color: 0x1e5c45 })
      .stroke({ width: 2, color: 0xf7df94, alpha: 0.98 });
    pStone.circle(0, -12, 4.5).fill({ color: 0xffe8a3 });
    this.pawnBody.addChild(pGlow, pStone);
    this.pawn.addChild(this.pawnShadow, this.pawnBody);
    this.mapInner.addChild(this.pawn);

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

  _bindRealmBar() {
    const bar = document.getElementById('stage-realm-bar');
    if (!bar) return;
    bar.innerHTML = STAGE_REALMS.map((r, idx) => (
      `<button type="button" data-realm-idx="${idx}" class="${idx === 0 ? 'is-active' : ''}" title="${r.title} · ${r.source}">`
      + `<i class="realm-seal" aria-hidden="true">${r.seal}</i>`
      + `<span>${r.shortTitle}</span>`
      + `<em class="realm-prog" data-realm-prog="${r.id}">0/${r.nodes.length}</em>`
      + `</button>`
    )).join('');

    bar.querySelectorAll('[data-realm-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.stage.audio.unlock();
        const idx = Number(btn.dataset.realmIdx);
        this.selectRealm(idx);
      });
    });
  }

  _syncRealmBar() {
    const bar = document.getElementById('stage-realm-bar');
    if (!bar) return;
    bar.querySelectorAll('[data-realm-idx]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.realmIdx) === this.realmIndex);
    });
    for (const r of STAGE_REALMS) {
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
        group.scale.set(1.1);
        this.stage.audio.cardHover();
      });
      group.on('pointerout', () => {
        group.scale.set(1.0);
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

      this.nodeDisplays.push({ enc, group, halo, ring, clearedTick, label, tag, px: 0, py: 0 });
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
    btn.on('pointerout', () => btn.scale.set(1.0));
    btn.on('pointertap', (e) => {
      e.stopPropagation();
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
    const mapTex = this.mapTexCache.get(realm.mapUrl);
    if (mapTex && this.currentRealm.id === realm.id) {
      this.mapSprite.texture = mapTex;
      this.mapSprite.tint = realm.mapTint ?? 0xffffff;
      this.mapSprite.alpha = 0.92;
    }

    if (!this.loadedRealms.has(realm.id)) {
      this.loadedRealms.add(realm.id);
      const prints = realm.nodes.map((e) => getPrintForCard(e.bossId, e.bossPrintId));
      await preloadPrintTextures(prints);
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
    if (this.currentRealm.id !== realm.id) return;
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
    this._paintChrome();
  }

  _paintChrome() {
    const p = this.stage.palette;
    const realm = this.currentRealm;
    const narrow = Boolean(this.stage.layout.narrow);
    const totalCleared = MAP_ENCOUNTERS.filter((e) => this.stage.clearedNodes.has(e.id)).length;

    this.headerTitle.text = narrow
      ? `${realm.title}（${totalCleared}/${MAP_ENCOUNTERS.length}）`
      : `${realm.title}  ·  ${PROTAGONIST.title}（${totalCleared}/${MAP_ENCOUNTERS.length}）`;
    this.headerTitle.style.letterSpacing = narrow ? 2 : 4;
    this.headerTitle.style.fill = p.lightMode ? '#3b2412' : p.hudTitleFill;
    this.headerTitle.style.dropShadow.alpha = p.lightMode ? 0.08 : 0.85;
    this.headerSub.text = `${realm.source} — ${realm.protagonistArc}`;
    this.headerSub.style.fill = p.lightMode ? '#5e462d' : p.hudSubFill;

    this.encBg.clear();
    this.encBg.roundRect(-306, -66, 612, 132, 18)
      .fill({ color: p.hudFill, alpha: 0.95 })
      .stroke({ width: 1.6, color: p.hudBorder, alpha: p.lightMode ? 0.65 : 0.45 });
    this.encTitle.style.fill = p.hudTextFill;
    this.encLore.style.fill = p.lightMode ? '#4a3622' : '#ded4bc';
    this.encSetTag.style.fill = p.lightMode ? '#9e4516' : p.hudTitleFill;
    this.encReward.style.fill = p.lightMode ? '#1e6e4f' : p.pillTextFill;

    this.encBtnBg.clear();
    this.encBtnBg.roundRect(-54, -34, 108, 68, 16)
      .fill({ color: p.gongReadyFill, alpha: 0.98 })
      .stroke({ width: 1.8, color: p.gongReadyBorder, alpha: 0.95 });
    this.encBtnTxt.style.fill = p.gongReadyText;
    this.encBtnSub.style.fill = p.lightMode ? '#ffe8b8' : p.gongSubText;

    this._drawMapBorder();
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
    const { w, h, cx, narrow } = this.stage.layout;
    if (!w) return;

    const topPad = narrow ? h * 0.165 : h * 0.22;
    const botPad = narrow ? h * 0.245 : h * 0.22;
    const sidePad = narrow ? 14 : Math.max(48, w * 0.075);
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

    // Header & Encounter Card layout
    this.headerTitle.position.set(cx, narrow ? h * 0.132 : h * 0.145);
    this.headerTitle.style.fontSize = narrow ? 14 : 20;
    this.headerSub.position.set(cx, narrow ? h * 0.156 : h * 0.184);
    this.headerSub.visible = !narrow;

    const cardScale = narrow ? Math.min(0.60, (w - 14) / 612) : Math.min(1.02, w / 1220);
    this.encCard.position.set(cx, h - (narrow ? 86 : 86));
    this.encCard.scale.set(cardScale);

    this._paintChrome();
    this._refreshNodes();
  }

  _refreshNodes() {
    const clearedSet = this.stage.clearedNodes;
    const realm = this.currentRealm;
    this.nodeDisplays.forEach((nd, idx) => {
      const cleared = clearedSet.has(nd.enc.id);
      const selected = idx === this.selectedIndex;
      const isFinale = nd.enc.branchTag === '終章';
      const mat = STAGE_PALETTES[nd.enc.matKey];
      const swatchNum = Number.parseInt((mat?.swatch || realm.accentHex || '#e6be6e').replace('#', ''), 16);

      nd.ring.clear();
      const baseR = isFinale ? 16 : 14;
      nd.ring.circle(0, 0, selected ? baseR + 3 : baseR)
        .fill({ color: cleared ? 0xf2cd6d : 0x120d09, alpha: 0.96 })
        .stroke({ width: selected ? 3 : 2, color: selected ? 0xfff0b8 : swatchNum, alpha: 0.96 });
      if (!cleared) {
        nd.ring.circle(0, 0, isFinale ? 6.5 : 5).fill({ color: swatchNum, alpha: 0.95 });
      }
      nd.clearedTick.visible = cleared;
      nd.halo.tint = selected ? 0xffe694 : swatchNum;
      nd.halo.alpha = selected ? 0.56 : 0.24;
    });
    this._syncRealmBar();
  }

  _syncEncounterCard() {
    const enc = this.currentEncounters[this.selectedIndex];
    if (!enc) return;
    const cleared = this.stage.clearedNodes.has(enc.id);
    const mat = STAGE_PALETTES[enc.matKey];
    const sleeve = CARD_SLEEVES[enc.sleeveKey];
    const ownsMat = this.stage.ownedMats.has(enc.matKey);

    this.encSetTag.text = `${enc.sourceRef} · ${enc.branchTag}${cleared ? '  ★ 已收錄手記' : ''}`;
    this.encTitle.scale.set(1);
    this.encTitle.text = `${enc.title} — ${enc.opponentName}`;
    if (this.encTitle.width > 346) {
      this.encTitle.scale.set(346 / this.encTitle.width);
    }
    // Once cleared, display the Protagonist Chronicle Epilogue (行者手記); before clear, show arrival scene!
    this.encLore.text = cleared && enc.epilogue ? enc.epilogue : enc.lore;
    this.encReward.text = ownsMat
      ? `戰術提示：${enc.tactic}（勝賞 ${enc.rewardCoins} 靈錢）`
      : `★ 首破解鎖「${mat.shortTitle}」弈席 ＋「${sleeve.name}」卡背 ＋ ${enc.rewardCoins} 靈錢`;

    const print = getPrintForCard(enc.bossId, enc.bossPrintId);
    const tex = getPrintTexture(print);
    if (tex && tex !== PIXI.Texture.WHITE) {
      this.bossSprite.texture = tex;
      const cover = Math.max(92 / Math.max(1, tex.width), 92 / Math.max(1, tex.height));
      this.bossSprite.scale.set(cover);
    }
    this.bossRing.clear();
    const accent = Number.parseInt((mat?.swatch || this.currentRealm.accentHex || '#e6be6e').replace('#', ''), 16);
    this.bossRing.circle(-242, 0, 45).stroke({ width: 2.4, color: accent, alpha: 0.95 });
  }

  selectNode(index, animatePawn = true) {
    const list = this.currentEncounters;
    const clamped = Math.max(0, Math.min(list.length - 1, index));
    this.selectedIndex = clamped;
    const nd = this.nodeDisplays[clamped];
    if (nd && animatePawn) {
      this.stage.audio.cardPickup();
      this.pawnHop = {
        x0: this.pawnX,
        y0: this.pawnY,
        x1: nd.px,
        y1: nd.py,
        age: 0,
        duration: 0.36,
      };
    } else if (nd) {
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
    this.diving = true;
    this.diveAge = 0;
    this.diveTarget = this.nodeDisplays[this.selectedIndex];
    this.stage.audio.unveil();
    this.stage.audio.cardSnap();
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
    if (!this.active || this.diving) return false;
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
      e.preventDefault();
      this.stage.audio.unlock();
      this.launchSelectedEncounter();
      return true;
    }
    return false;
  }

  update(dt, time) {
    if (!this.active) return;

    // 1. Parabolic pawn hop animation
    if (this.pawnHop) {
      const h = this.pawnHop;
      h.age += dt;
      const t = Math.min(1, h.age / h.duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.pawnX = h.x0 + (h.x1 - h.x0) * ease;
      this.pawnY = h.y0 + (h.y1 - h.y0) * ease;
      const arc = Math.sin(t * Math.PI) * 34;
      this.pawn.position.set(this.pawnX, this.pawnY);
      this.pawnBody.position.y = -arc;
      this.pawnShadow.scale.set(1 - arc * 0.01);
      if (t >= 1) {
        this.pawnHop = null;
        this.pawnBody.position.y = 0;
        this.pawnShadow.scale.set(1);
        this.stage.audio.cardSnap();
        this.stage.vfx.shockwave(this.pawnX, this.pawnY, { color: 0xf7df94, maxRadius: 56, lineWidth: 2, duration: 0.3 });
      }
    } else {
      this.pawnBody.position.y = -Math.abs(Math.sin(time * 2.4)) * 4;
    }

    // 2. Pulsing node halos
    this.nodeDisplays.forEach((nd, idx) => {
      const sel = idx === this.selectedIndex;
      nd.halo.scale.set(sel ? 1.04 + Math.sin(time * 4.2) * 0.16 : 0.92 + Math.sin(time * 2.2 + idx) * 0.08);
    });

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
