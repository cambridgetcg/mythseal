/**
 * Mythseal 60fps PixiJS v8 Battle Stage — Vertical Slice.
 * Wired directly to the deterministic rules engine (engine.mjs) and WebP printing
 * catalogue, with zero reveal modals: drag-to-altar cards, scrubbable jade pill tray,
 * ignitable vermilion Fury seal, live on-table clash choreography, hitstop & screenshake.
 */
import * as PIXI from './vendor/pixi.min.mjs';
import './vendor/pixi-unsafe-eval.mjs';

// Strict CSP compliance (hosting/_headers & iOS WKWebView §7.2 meta CSP):
// disable PixiJS Blob WebWorkers so texture loading never touches blob: workers
// or triggers script-src/worker-src CSP violations across Web, iOS, and Android.
if (PIXI.loadTextures?.config) {
  PIXI.loadTextures.config.preferWorkers = false;
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
    PIXI.loadTextures.config.preferCreateImageBitmap = false;
  }
}
import {
  RULES, CARDS, FACTIONS, createMatch, chooseAIMove, previewMove, resolveRound,
  hasFactionBonus, getBattleCard, getCard, validateDeck,
} from '../engine.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { PRINT_TREATMENTS, cardPresentation } from '../card-presentation.mjs';
import { getHeroLevel } from '../progression.mjs';
import { getPreferredInstance } from '../collection.mjs';
import { initLocale, setActiveLocale, registerCatalog, localeOptions, localeLabel, t } from '../i18n.mjs';
// The Stage is a sandbox (Decision 2 (a), 2026-12-09): it reads the journey through a
// view with no write methods and records everything else under one Stage-only key.
import {
  browserStorage, readOnlyStorage, readJourney, readSanctuaryComfort, resolveStageComfort,
  isStageReducedMotion, isStageStrictReducedMotion,
  openSandboxStore, recordPractice, recordPull, setSandboxDeck, setSandboxRuleset, setSandboxChronicler,
  setSandboxLocale, setSandboxSound, setSandboxMotion, setSandboxPace,
  ownedStageCosmetics, STAGE_LOCALES, nextStageLocale,
  ownedCount, stageDeckIds, stagePrintMap, sandboxCopies, resolveRuleset, applyRuleset, stageDevMode,
} from './sandbox.mjs';
import { StageAudio } from './audio.mjs';
import { StageVfx } from './vfx.mjs';
import { CardEntity, CARD_W, CARD_H, preloadPrintTextures } from './card-entity.mjs';
import {
  STAGE_PALETTES, PALETTE_ORDER, DEFAULT_PALETTE, resolveStagePalette,
  CARD_SLEEVES, SLEEVE_ORDER, DEFAULT_SLEEVE, resolveStageSleeve,
} from './palettes.mjs';
import { PackOpeningScene } from './pack-scene.mjs';
import { WorldMapScene } from './map-scene.mjs';
import { getMaterialTexture, getChopTexture } from './textures.mjs';

const SERIF = '"Songti TC", "Noto Serif TC", "STSong", Georgia, serif';
const SANS = '"PingFang TC", "Noto Sans TC", -apple-system, sans-serif';

const LOCALE_BADGE = { 'zh-Hant': '繁', en: 'EN', 'zh-Hans': '简' };

registerCatalog({
  'stage.brand': ['萬象契', 'MYTHSEAL', '万象契'],
  'stage.sanctuaryReturn': ['返回靜室', 'Return to Sanctuary', '返回静室'],
  'stage.mode.map': ['星圖', 'Atlas', '星图'],
  'stage.mode.battle': ['對決', 'Battle', '对决'],
  'stage.mode.pack': ['啟封開包', 'Packs', '启封开包'],
  'stage.preset.custom': ['我的牌組', 'My Deck', '我的牌组'],
  'stage.preset.westward': ['天宮試劍', 'Westward', '天宫试剑'],
  'stage.preset.classics': ['千古群英', 'Classics', '千古群英'],
  'stage.rules.lab': ['實驗 · 漸丹五選四', 'Lab · Ramp 5-4', '实验 · 渐丹五选四'],
  'stage.rules.labFull': ['實驗規則 · 漸丹五選四（未定案）', 'Lab rules · Pill Ramp 5-Pick-4 (experimental)', '实验规则 · 渐丹五选四（未定案）'],
  'stage.rules.labHint': ['起手 6 仙丹 · 每局 +2 丹 · 手牌五選四；只在弈境試玩', 'Start 6 Pills · +2/Round · Draw 5, Play 4; Stage-only experiment', '起手 6 仙丹 · 每局 +2 丹 · 手牌五选四；只在弈境试玩'],
  'stage.rules.classic': ['原規 · 12丹', 'Classic · 12', '原规 · 12丹'],
  'stage.rules.classicFull': ['原規 · 12 生命 · 12 仙丹 · 四回合', 'Classic · 12 Life · 12 Pills · 4 Rounds', '原规 · 12 生命 · 12 仙丹 · 四回合'],
  'stage.rules.classicHint': ['與靜室相同的對決規則；按 V 可試實驗規則', 'The same rules as the Sanctuary; press V to try the lab rules', '与静室相同的对决规则；按 V 可试实验规则'],
  'stage.sound.on': ['聲 · 開', 'SFX On', '声 · 开'],
  'stage.sound.off': ['聲 · 靜', 'Muted', '声 · 静'],
  'stage.comfort': ['舒適', 'Comfort', '舒适'],
  'stage.motion.calm': ['動 · 靜', 'Motion: Calm', '动 · 静'],
  'stage.motion.full': ['動 · 全', 'Motion: Full', '动 · 全'],
  'stage.motion.reduce': ['動 · 減', 'Reduced Motion', '动 · 减'],
  'stage.pace.normal': ['速 · 常', 'Pace: Normal', '速 · 常'],
  'stage.pace.fast': ['速 · 快', 'Pace: Fast', '速 · 快'],
  'stage.skip': ['跳過', 'Skip', '跳过'],
  'stage.rematch': ['新局', 'Deal', '新局'],
  'stage.newPack': ['新包', 'New Pack', '新包'],
  'stage.binder.prefix': ['典藏', 'Mat', '典藏'],
  'stage.binder.eyebrow': ['弈境練習沙盒 · 牌組與典藏', 'STAGE SANDBOX · DECK & BINDER', '弈境练习沙盒 · 牌组与典藏'],
  'stage.binder.title': ['牌組與典藏匣', 'Deck & Binder', '牌组与典藏匣'],
  'stage.binder.sync': ['隨牌組自動切換主題弈席', 'Auto-match playmat to deck', '随牌组自动切换主题弈席'],
  'stage.binder.shortcuts': ['D 牌組 · M 典藏 · L 語系', 'D Deck · M Binder · L Lang', 'D 牌组 · M 典藏 · L 语系'],
  'stage.tab.deck': ['牌組', 'Deck', '牌组'],
  'stage.tab.mats': ['弈席', 'Mats', '弈席'],
  'stage.tab.sleeves': ['卡背', 'Sleeves', '卡背'],
  'stage.tab.pulls': ['卡冊', 'Prints', '卡册'],
  'stage.sandbox.badge': ['練習沙盒', 'Sandbox', '练习沙盒'],
  'stage.sandbox.note': [
    '弈境是練習沙盒：開包、弈境靈錢、對局、通關與解鎖只留在弈境，不寫入你的旅程存檔。',
    'The Stage is a practice sandbox: packs, Stage coins, matches, clears and unlocks stay on the Stage and never touch your journey save.',
    '弈境是练习沙盒：开包、弈境灵钱、对局、通关与解锁只留在弈境，不写入你的旅程存档。',
  ],
  'stage.sandbox.coins': [
    (n) => `弈境靈錢 ${n}：只在弈境累計，不入旅程存檔`,
    (n) => `${n} Stage coins: earned and kept on the Stage only, never in your journey save`,
    (n) => `弈境灵钱 ${n}：只在弈境累计，不入旅程存档`,
  ],
  'stage.sandbox.meta': [
    (lv, cards, played, pulls) => `旅程（只讀）Lv.${lv} · ${cards} 張 ｜ 弈境：練習 ${played} 局 · 開包所得 ${pulls} 張`,
    (lv, cards, played, pulls) => `Journey (read only) Lv.${lv} · ${cards} cards | Stage: ${played} practice matches · ${pulls} pack cards`,
    (lv, cards, played, pulls) => `旅程（只读）Lv.${lv} · ${cards} 张 ｜ 弈境：练习 ${played} 局 · 开包所得 ${pulls} 张`,
  ],
  'stage.sandbox.reset': ['清空弈境', 'Reset Stage', '清空弈境'],
  'stage.sandbox.resetConfirm': [
    '清空弈境沙盒？弈境的開包所得、靈錢、牌組與通關會清除；你的旅程存檔不受影響。',
    'Reset the Stage sandbox? Its pack cards, coins, deck and clears are cleared; your journey save is not affected.',
    '清空弈境沙盒？弈境的开包所得、灵钱、牌组与通关会清除；你的旅程存档不受影响。',
  ],
  'stage.sandbox.resetDone': ['已清空弈境沙盒；旅程存檔未有更改。', 'Stage sandbox reset; your journey save was not changed.', '已清空弈境沙盒；旅程存档未有更改。'],
  'stage.sandbox.localeNote': ['只套用於弈境', 'Stage only', '只套用于弈境'],
  'stage.locale.title': [(labels) => `切換語言 (L)：${labels}`, (labels) => `Switch language (L): ${labels}`, (labels) => `切换语言 (L)：${labels}`],
  'stage.whisper.lab': [
    '實驗規則：起手 6 丹每局 +2 · 五選四 · V 回原規 · D 牌組 · L 語系',
    'Lab rules: 6 Pills +2/rnd · 5-pick-4 · V Classic · D Deck · L Lang',
    '实验规则：起手 6 丹每局 +2 · 五选四 · V 回原规 · D 牌组 · L 语系',
  ],
  'stage.whisper.classic': [
    '拖曳戰卡至弈壇 · D 牌組 · V 實驗規則 · L 語系',
    'Drag card to altar · D Deck · V Lab rules · L Lang',
    '拖曳战卡至弈坛 · D 牌组 · V 实验规则 · L 语系',
  ],
  'stage.deck.lead': [
    '從你的旅程藏卡（只讀）與弈境開包所得編組 8 張戰卡（總星數 ≤ 25★）；牌組只存於弈境。',
    'Build an 8-card deck (<= 25★) from your journey cards (read only) and your Stage pack cards. The deck is kept on the Stage only.',
    '从你的旅程藏卡（只读）与弈境开包所得编组 8 张战卡（总星数 ≤ 25★）；牌组只存于弈境。',
  ],
  'stage.deck.savePlay': ['存入弈境並出戰', 'Keep on Stage & Deal', '存入弈境并出战'],
  'stage.deck.allClans': ['全部', 'All', '全部'],
  'stage.hud.playerHp': ['我方生命', 'Your HP', '我方生命'],
  'stage.hud.enemyHp': ['敵方生命', 'Enemy HP', '敌方生命'],
  'stage.hud.gongReady': ['落子', 'Clash', '落子'],
  'stage.hud.gongSub': ['開戰 (Enter)', 'Go (Enter)', '开战 (Enter)'],
  'stage.hud.win': ['大 勝', 'VICTORY', '大 胜'],
  'stage.hud.lose': ['惜 敗', 'DEFEAT', '惜 败'],
  'stage.hud.draw': ['平 手', 'DRAW', '平 手'],
  'stage.hud.rematch': ['再弈一局', 'Rematch', '再弈一局'],
  'stage.hud.backMap': ['返回星圖', 'World Map', '返回星图'],
  'stage.map.enter': ['赴約開戰', 'Battle', '赴约开战'],
});

const PRESETS = {
  custom: {
    label: '我的牌組',
    opponentTitle: '山海試煉',
    defaultMat: 'obsidian',
    playerDeck: ['qingxiao', 'chiling', 'shuangli', 'cangjiao', 'yaoheng', 'yanxin', 'duying', 'cuixian'],
    opponentDeck: ['xuanjian', 'jinlin', 'zhimeng', 'yunya', 'qingxiao', 'chiling', 'duying', 'yanxin'],
    playerPrints: {},
    opponentPrints: {},
  },
  westward: {
    label: '天宮試劍',
    opponentTitle: '三界強敵',
    defaultMat: 'scroll',
    playerDeck: ['wukong', 'guanyin', 'tieshan', 'tangsanzang', 'bajie', 'bailong', 'honghaier', 'wujing'],
    opponentDeck: ['niumowang', 'liuer', 'wukong', 'baigu', 'jinjiao', 'huangfeng', 'yinjiao', 'puti'],
    playerPrints: {
      wukong: 'wx01-005-ink1',
      guanyin: 'wx01-003-aa1',
      tieshan: 'wx01-010-aa1',
      tangsanzang: 'wx01-001-laa1',
      bajie: 'wx01-013-aa1',
      bailong: 'wx01-002-aa1',
    },
    opponentPrints: {
      niumowang: 'wx01-015-laa1',
      liuer: 'wx01-012-ink1',
      wukong: 'wx01-005-tr1',
      baigu: 'wx01-009-laa1',
    },
  },
  starter: {
    label: '初入玄門',
    opponentTitle: '玄門師兄',
    defaultMat: 'obsidian',
    playerDeck: ['qingxiao', 'chiling', 'shuangli', 'cangjiao', 'yaoheng', 'yanxin', 'duying', 'cuixian'],
    opponentDeck: ['xuanjian', 'jinlin', 'zhimeng', 'yunya', 'qingxiao', 'chiling', 'duying', 'yanxin'],
    playerPrints: {},
    opponentPrints: {},
  },
  classics: {
    label: '千古群英',
    opponentTitle: '群雄會盟',
    defaultMat: 'vermilion',
    playerDeck: ['wukong', 'huangdi', 'zhugeliang', 'nezha', 'guanyu', 'lindaiyu', 'diaochan', 'wusong'],
    opponentDeck: ['pangu', 'huangdi', 'wangxifeng', 'luzhishen', 'kongzi', 'guanyu', 'diaochan', 'lindaiyu'],
    playerPrints: { wukong: 'wx01-005-aa1' },
    opponentPrints: {},
  },
};

function makeRadialCanvas(size, stops) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return PIXI.Texture.from(c);
}

class MythsealStage {
  constructor() {
    this.presetKey = 'westward';
    this.paletteKey = DEFAULT_PALETTE;
    this.palette = STAGE_PALETTES[DEFAULT_PALETTE];
    this.sleeveKey = DEFAULT_SLEEVE;
    this.sleeve = CARD_SLEEVES[DEFAULT_SLEEVE];
    // Sandbox (Decision 2 (a)): the journey is read once through a view with no write
    // methods; everything the Stage records goes to its own key through sandboxStore.
    const storage = browserStorage(window);
    this.journeyView = readOnlyStorage(storage);
    this.sandboxStore = openSandboxStore(storage);
    this.sandbox = this.sandboxStore.load();
    this.journey = readJourney(storage);
    this.profile = this.journey.profile; // read only: the Stage never saves it
    this.sanctuaryComfort = readSanctuaryComfort(storage);
    this.comfort = resolveStageComfort(this.sandbox, this.sanctuaryComfort);
    this.audio = new StageAudio({ enabled: this.comfort.sound, window, document });
    this.vfx = new StageVfx();
    this.devMode = stageDevMode(window.location.search);
    this._destroyed = false;
    this._orientationTimer = null;
    this._domAbort = new AbortController();
    this._binderAbort = null;
    this._motionMedia = null;
    this._motionObserver = null;
    this._skipRequested = false;
    this._activeBeatCancel = null;
    try { this._motionMedia = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null; } catch {}
    this._syncFromSandbox();

    this.deckFilter = 'all';
    this.draftDeckIds = [...this._getCustomDeckIds()];
    this.activeEncounter = null;
    this.locale = initLocale({ window, document, storage: this.journeyView });
    const queryLocale = new URLSearchParams(window.location.search).has('locale');
    if (this.sandbox.locale && !queryLocale) {
      this.locale = setActiveLocale(this.sandbox.locale, { storage: null, document, persist: false });
    }
    this.mode = 'battle'; // 'map' | 'battle' | 'pack'
    this.binderTab = 'deck'; // 'deck' | 'mats' | 'sleeves' | 'pulls'
    this.deckSync = false;
    this.binderOpen = false;
    this.comfortPopoverOpen = false;
    this._holdingFinalBadges = false;
    this._announceFrameMsgs = [];
    this._announceRaf = null;
    this.spotCache = new Map();
    this.grainCache = new Map();
    this.state = null;
    this.phase = 'boot'; // 'planning' | 'resolving' | 'finished'
    this.roundSeq = 0;

    // Draft planning state
    this.selectedCardId = null;
    this.draftPills = 0;
    this.draftFury = false;
    this.aiCommittedMove = null;

    // Physical card entities
    this.playerCards = [];
    this.opponentCards = [];
    this.cardByKey = new Map();

    // Drag & scrub interaction state
    this.dragCard = null;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragMoved = false;
    this.scrubbingPills = false;
    this.hoveredCard = null;
    this.inspectedCard = null;

    // Camera juice (hitstop + directional screenshake)
    this.time = 0;
    this.hitstop = 0;
    this.shakeMag = 0;
    this.shakeDirX = 0;
    this.shakeDirY = 0;
    this.pillTrayPulse = 0;
    this.displayedPlayerHp = RULES.life;
    this.displayedOpponentHp = RULES.life;
    this.displayedPlayerAtk = 0;
    this.displayedOpponentAtk = 0;
    this.targetPlayerAtk = 0;
    this.targetOpponentAtk = 0;
    this.whisperDimmed = false;

    this.layout = {};
  }

  /** Derives the Stage's working state from the sandbox record. */
  _syncFromSandbox() {
    const sb = this.sandbox;
    // Shipped sets only (Decision 31 (a)): a hidden playmat or sleeve the sandbox holds is not shown.
    const owned = ownedStageCosmetics(sb);
    this.ownedMats = owned.mats;
    this.ownedSleeves = owned.sleeves;
    this.collectedPrints = new Map(sb.prints.map((entry) => [entry.printId, { ...entry }]));
    this.clearedNodes = new Set(sb.cleared);
    this.coins = sb.coins;
    this.rulesMode = resolveRuleset(sb.ruleset).key;
    this.chroniclerForm = sb.chronicler;
    this.comfort = resolveStageComfort(sb, this.sanctuaryComfort);
    this.preferredPrints = { ...this._getOwnedPrintMap(), ...(this.preferredPrints || {}) };
  }

  _systemReducedMotion() {
    return this._motionMedia?.matches === true;
  }

  isReducedMotion() {
    return isStageReducedMotion({ motion: this.comfort.motion, window, document });
  }

  isStrictReducedMotion() {
    return isStageStrictReducedMotion({ motion: this.comfort.motion, window, document });
  }

  isFastPace() {
    return this.comfort.pace === 'fast';
  }

  isFastOrReduced() {
    return this.isFastPace() || this.isStrictReducedMotion();
  }

  triggerShake(mag, dirX = 0, dirY = 0) {
    if (this.isReducedMotion()) return;
    if (mag > this.shakeMag) {
      this.shakeMag = mag;
      this.shakeDirX = dirX;
      this.shakeDirY = dirY;
    }
  }

  triggerHitstop(seconds) {
    if (this.isReducedMotion()) return;
    this.hitstop = Math.max(this.hitstop, seconds);
  }

  _syncComfortUi({ updateBodyMotion = false } = {}) {
    if (document.body) {
      const sysReduce = this._systemReducedMotion();
      let nextBodyMotion = document.body.dataset.motion;
      if (updateBodyMotion) {
        nextBodyMotion = (sysReduce || this.comfort.motion === 'reduce')
          ? 'reduce'
          : (this.comfort.motion === 'full' ? 'full' : 'calm');
      } else if (sysReduce) {
        nextBodyMotion = 'reduce';
      } else if (!nextBodyMotion) {
        nextBodyMotion = this.comfort.motion === 'full'
          ? 'full'
          : (this.comfort.motion === 'reduce' ? 'reduce' : 'calm');
      }
      if (document.body.dataset.motion !== nextBodyMotion) {
        document.body.dataset.motion = nextBodyMotion;
      }
      const nextBodyPace = this.isFastPace() ? 'fast' : 'normal';
      if (document.body.dataset.pace !== nextBodyPace) {
        document.body.dataset.pace = nextBodyPace;
      }
    }
    const reduced = this.isReducedMotion();
    const strictReduced = this.isStrictReducedMotion();
    const fast = this.isFastPace();
    const fullActive = !reduced;
    this.vfx.setReducedMotion(reduced);
    if (reduced) {
      this.hitstop = 0;
      this.shakeMag = 0;
      if (this.world && (this.world.x !== 0 || this.world.y !== 0)) this.world.position.set(0, 0);
      if (this.playerLifeOrb) this.playerLifeOrb.flash.alpha = 0;
      if (this.opponentLifeOrb) this.opponentLifeOrb.flash.alpha = 0;
    }
    const soundBtn = document.getElementById('stage-sound');
    if (soundBtn) {
      soundBtn.setAttribute('aria-pressed', String(this.audio.enabled));
      soundBtn.textContent = t(this.audio.enabled ? 'stage.sound.on' : 'stage.sound.off', [], this.locale);
    }
    const comfortTrigger = document.getElementById('stage-comfort-trigger');
    if (comfortTrigger) {
      comfortTrigger.textContent = t('stage.comfort', [], this.locale);
      comfortTrigger.classList.toggle('is-active', fullActive || strictReduced || fast);
      comfortTrigger.setAttribute('aria-expanded', String(this.comfortPopoverOpen));
    }
    const motionBtn = document.getElementById('stage-motion');
    if (motionBtn) {
      motionBtn.setAttribute('aria-pressed', String(fullActive));
      motionBtn.textContent = t(
        fullActive ? 'stage.motion.full' : (strictReduced ? 'stage.motion.reduce' : 'stage.motion.calm'),
        [],
        this.locale,
      );
    }
    const paceBtn = document.getElementById('stage-pace');
    if (paceBtn) {
      paceBtn.setAttribute('aria-pressed', String(fast));
      paceBtn.textContent = t(fast ? 'stage.pace.fast' : 'stage.pace.normal', [], this.locale);
    }
    const skipBtn = document.getElementById('stage-skip');
    if (skipBtn) skipBtn.textContent = t('stage.skip', [], this.locale);
    this._syncSkipButton();
  }

  _toggleComfortPopover(force) {
    const popover = document.getElementById('stage-comfort-popover');
    const trigger = document.getElementById('stage-comfort-trigger');
    if (!popover) return;
    this.comfortPopoverOpen = typeof force === 'boolean' ? force : !this.comfortPopoverOpen;
    popover.hidden = !this.comfortPopoverOpen;
    trigger?.setAttribute('aria-expanded', String(this.comfortPopoverOpen));
    if (!this.comfortPopoverOpen && popover.contains(document.activeElement)) {
      document.activeElement.blur?.();
    }
  }

  _syncSkipButton() {
    const skipBtn = document.getElementById('stage-skip');
    if (!skipBtn) return;
    const canSkipBattle = this.mode === 'battle' && this.phase === 'resolving';
    const canSkipPack = this.mode === 'pack' && (
      this.packScene?.phase === 'tearing'
      || this.packScene?.phase === 'revealing'
      || Boolean(this.packScene?.packCards?.some((item) => item.entity.flipState))
    );
    const canSkipMap = this.mode === 'map' && Boolean(this.mapScene?.diving);
    skipBtn.hidden = !(canSkipBattle || canSkipPack || canSkipMap);
  }

  setMotionPreference(mode) {
    const next = mode === 'full' ? 'full' : (mode === 'reduce' ? 'reduce' : 'calm');
    this._commitSandbox(setSandboxMotion(this.sandbox, next));
    this._syncComfortUi({ updateBodyMotion: true });
    if (this.isStrictReducedMotion()) this.skipSequence();
  }

  setPacePreference(pace) {
    const next = pace === 'fast' ? 'fast' : 'normal';
    this._commitSandbox(setSandboxPace(this.sandbox, next));
    this._syncComfortUi();
    if (this.isFastPace()) this.skipSequence();
  }

  skipSequence() {
    if (this._destroyed) return false;
    if (this.mode === 'battle' && this.phase === 'resolving') {
      this._skipRequested = true;
      const cancel = this._activeBeatCancel;
      this._activeBeatCancel = null;
      if (cancel) cancel();
      this._syncSkipButton();
      return true;
    }
    if (this.mode === 'pack' && this.packScene) {
      return this.packScene.skipReveal();
    }
    if (this.mode === 'map' && this.mapScene?.diving) {
      const enc = this.mapScene.currentEncounters[this.mapScene.selectedIndex];
      this.mapScene.diving = false;
      this.mapScene.camContainer.scale.set(1);
      this.mapScene.camContainer.alpha = 1;
      if (enc) this.startMapEncounter(enc);
      this._syncSkipButton();
      return true;
    }
    return false;
  }

  _beatWait(ms, seq) {
    if (this._destroyed || seq !== this.roundSeq || this._skipRequested || this.isFastOrReduced()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this._activeBeatCancel === finish) this._activeBeatCancel = null;
        resolve();
      };
      const timer = setTimeout(finish, ms);
      this._activeBeatCancel = finish;
    });
  }

  /** Records the next sandbox state under the Stage's own key; never the journey's. */
  _commitSandbox(next) {
    this.sandbox = next;
    this.sandboxStore.save(next);
    this._syncFromSandbox();
    this._updateCoinHud();
    this._updateSaveMeta();
    return next;
  }

  resetSandbox() {
    this.sandbox = this.sandboxStore.reset();
    this.preferredPrints = {};
    this._syncFromSandbox();
    this.draftDeckIds = [...this._getCustomDeckIds()];
    this._updateCoinHud();
    this._updateSaveMeta();
    this._syncRulesUi();
    this.audio.setEnabled(this.comfort.sound);
    this._syncComfortUi({ updateBodyMotion: true });
    if (this.packScene) this.packScene.syncChroniclerForm?.(this.chroniclerForm);
    if (this.mapScene) this.mapScene.applyLocale?.(this.locale);
    if (this.binderOpen) this._renderMatBinder();
    this._announce(t('stage.sandbox.resetDone', [], this.locale));
  }

  setChroniclerForm(formKey) {
    if (formKey !== 'lantern' && formKey !== 'piying' && formKey !== 'crane') return;
    this._commitSandbox(setSandboxChronicler(this.sandbox, formKey));
    if (this.packScene) this.packScene.syncChroniclerForm?.(formKey);
  }

  async boot() {
    const mount = document.getElementById('stage-root');
    this.announcer = document.getElementById('stage-announcer');
    this.whisper = document.getElementById('stage-whisper');

    this.app = new PIXI.Application();
    await this.app.init({
      resizeTo: mount,
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      preference: 'webgl',
    });
    mount.appendChild(this.app.canvas);

    // Prevent default context menu so right-click inspects cards cleanly
    this._onContextMenu = (e) => e.preventDefault();
    this.app.canvas.addEventListener('contextmenu', this._onContextMenu);

    // World root (receives screenshake!)
    this.world = new PIXI.Container();
    this.app.stage.addChild(this.world);

    // Layered scene graph (battleLayer & packScene share the exact same live Playmat + VFX!)
    this.tableLayer = new PIXI.Container();
    this.battleLayer = new PIXI.Container();
    this.altarLayer = new PIXI.Container();
    this.hudLayer = new PIXI.Container();
    this.cardLayer = new PIXI.Container();
    this.cardLayer.sortableChildren = true;
    this.battleLayer.addChild(this.altarLayer, this.hudLayer, this.cardLayer);

    this.packScene = new PackOpeningScene(this);
    this.mapScene = new WorldMapScene(this);
    this.overlayLayer = new PIXI.Container();

    this.world.addChild(
      this.tableLayer,
      this.vfx.ambientLayer,
      this.mapScene.root,
      this.battleLayer,
      this.packScene.root,
      this.vfx.fxLayer,
      this.vfx.stampLayer,
      this.overlayLayer,
    );

    this._buildTableAndHud();
    this._bindGlobalEvents();
    this._bindDomControls();
    this._syncRulesUi();
    this.applyLocale(this.locale, { persist: false });
    this._syncComfortUi({ updateBodyMotion: true });
    this._updateCoinHud();

    this._onMotionMediaChange = () => {
      if (this._destroyed) return;
      this._syncComfortUi({ updateBodyMotion: true });
      if (this.isStrictReducedMotion()) this.skipSequence();
    };
    if (this._motionMedia?.addEventListener) {
      this._motionMedia.addEventListener('change', this._onMotionMediaChange);
    } else if (this._motionMedia?.addListener) {
      this._motionMedia.addListener(this._onMotionMediaChange);
    }
    if (typeof MutationObserver === 'function' && document.body) {
      this._motionObserver = new MutationObserver(() => {
        if (this._destroyed) return;
        this._syncComfortUi();
        if (this.isStrictReducedMotion()) this.skipSequence();
      });
      this._motionObserver.observe(document.body, { attributes: true, attributeFilter: ['data-motion'] });
    }

    this._onOrientationChange = () => {
      clearTimeout(this._orientationTimer);
      this._orientationTimer = setTimeout(() => { if (!this._destroyed) this._relayout(); }, 80);
    };
    this._onVisualResize = () => { if (!this._destroyed) this._relayout(); };
    this._onContextLost = (e) => {
      e.preventDefault();
      this.app?.ticker?.stop();
    };
    this._onContextRestored = () => {
      if (this._destroyed) return;
      this.app?.ticker?.start();
      this._relayout();
    };
    this._onPageHide = (e) => {
      if (e?.persisted) {
        this.audio?.setHidden?.(true);
        this.app?.ticker?.stop();
        return;
      }
      this.destroy();
    };
    this._onPageShow = (e) => {
      if (e?.persisted && !this._destroyed) {
        this.audio?.setHidden?.(document.hidden === true);
        this.app?.ticker?.start();
        this._relayout();
      }
    };

    this.app.renderer.on('resize', () => { if (!this._destroyed) this._relayout(); });
    this.app.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.app.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
    window.addEventListener('orientationchange', this._onOrientationChange);
    window.visualViewport?.addEventListener('resize', this._onVisualResize);
    window.addEventListener('pagehide', this._onPageHide);
    window.addEventListener('pageshow', this._onPageShow);
    this.applyPalette(this.paletteKey);
    this._relayout();

    this.app.ticker.add((ticker) => this._tick(Math.min(0.05, ticker.deltaMS / 1000)));

    const urlMode = new URLSearchParams(window.location.search).get('mode');
    if (urlMode === 'map' || urlMode === 'pack') {
      await this.startMatch(this.presetKey);
      if (this._destroyed) return;
      this.vfx.clearStamps();
      this.setMode(urlMode);
    } else {
      await this.startMatch(this.presetKey);
      if (this._destroyed) return;
    }

    window.__mythsealStage = this;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.roundSeq += 1;
    if (this._activeBeatCancel) {
      const cancel = this._activeBeatCancel;
      this._activeBeatCancel = null;
      cancel();
    }
    clearTimeout(this._orientationTimer);
    this._orientationTimer = null;
    if (this._announceRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._announceRaf);
      this._announceRaf = null;
    }
    this._announceFrameMsgs = [];
    try { this._motionObserver?.disconnect?.(); } catch {}
    this._motionObserver = null;
    try {
      if (this._motionMedia?.removeEventListener) this._motionMedia.removeEventListener('change', this._onMotionMediaChange);
      else if (this._motionMedia?.removeListener) this._motionMedia.removeListener(this._onMotionMediaChange);
    } catch {}
    try { this._domAbort?.abort?.(); } catch {}
    try { this._binderAbort?.abort?.(); } catch {}
    this._binderAbort = null;
    if (this.packScene) {
      this.packScene.active = false;
      this.packScene._clearFlipTimers?.();
    }
    try { this.app?.ticker?.stop?.(); } catch {}
    try { window.removeEventListener('orientationchange', this._onOrientationChange); } catch {}
    try { window.removeEventListener('keydown', this._onKeyDown); } catch {}
    try { window.visualViewport?.removeEventListener('resize', this._onVisualResize); } catch {}
    try { window.removeEventListener('pagehide', this._onPageHide); } catch {}
    try { window.removeEventListener('pageshow', this._onPageShow); } catch {}
    try { this.app?.canvas?.removeEventListener('contextmenu', this._onContextMenu); } catch {}
    try { this.app?.canvas?.removeEventListener('wheel', this._onWheel); } catch {}
    try { this.app?.canvas?.removeEventListener('webglcontextlost', this._onContextLost); } catch {}
    try { this.app?.canvas?.removeEventListener('webglcontextrestored', this._onContextRestored); } catch {}
    try { this.audio?.setEnabled?.(false); } catch {}
    try { this.audio?.destroy?.(); } catch {}
    try { this.app?.destroy?.(true, { children: true }); } catch {}
  }

  _getCustomDeckIds() {
    return stageDeckIds(this.profile, this.sandbox, PRESETS.custom.playerDeck);
  }

  _getOwnedPrintMap() {
    return stagePrintMap(this.profile, this.sandbox);
  }

  _updateSaveMeta() {
    const el = document.getElementById('stage-save-meta');
    if (!el || !this.profile) return;
    const pulls = this.sandbox.prints.reduce((sum, entry) => sum + entry.count, 0);
    el.textContent = t('stage.sandbox.meta', [getHeroLevel(this.profile), this.profile.instances.length, this.sandbox.played, pulls], this.locale);
  }

  applyLocale(nextLocale, { persist = true, announce = false } = {}) {
    // The Sanctuary's language key is read, never written: a choice made here stays on the Stage.
    this.locale = setActiveLocale(nextLocale, { storage: null, document, persist: false });
    if (persist && this.sandbox.locale !== this.locale) this._commitSandbox(setSandboxLocale(this.sandbox, this.locale));
    const locBtn = document.getElementById('stage-locale');
    if (locBtn) {
      locBtn.textContent = LOCALE_BADGE[this.locale] || '繁';
      // The labels come from i18n.mjs, so English and 简体 read as a preview (Decision 27 (b)).
      locBtn.title = t('stage.locale.title', [localeOptions().map((option) => option.label).join(' / ')], this.locale);
      locBtn.hidden = STAGE_LOCALES.length < 2;
    }

    const sanctuaryLink = document.getElementById('stage-sanctuary-link');
    if (sanctuaryLink) {
      const returnLabel = t('stage.sanctuaryReturn', [], this.locale);
      sanctuaryLink.title = returnLabel;
      sanctuaryLink.setAttribute('aria-label', returnLabel);
    }

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n, [], this.locale);
    });
    const sandboxBadge = document.getElementById('stage-sandbox-badge');
    if (sandboxBadge) sandboxBadge.title = t('stage.sandbox.note', [], this.locale);
    this._updateCoinHud();

    const binderTitle = document.getElementById('mat-binder-title');
    if (binderTitle) binderTitle.textContent = t('stage.binder.title', [], this.locale);

    this._syncComfortUi();

    const rematchBtn = document.getElementById('stage-rematch');
    if (rematchBtn) rematchBtn.textContent = t(this.mode === 'pack' ? 'stage.newPack' : 'stage.rematch', [], this.locale);

    const matLabel = document.getElementById('stage-mat-label');
    if (matLabel && this.palette) {
      matLabel.textContent = `${t('stage.binder.prefix', [], this.locale)} · ${this.palette.shortTitle}`;
    }

    if (this.playerLifeOrb) this.playerLifeOrb.sub.text = t('stage.hud.playerHp', [], this.locale);
    if (this.opponentLifeOrb) this.opponentLifeOrb.sub.text = t('stage.hud.enemyHp', [], this.locale);
    if (this.finishOverlay) {
      this.finishOverlay.btnTxt.text = t('stage.hud.rematch', [], this.locale);
      this.finishOverlay.mapBtnTxt.text = t('stage.hud.backMap', [], this.locale);
    }

    this._syncRulesUi();
    this._updateGongState();
    this._updateSaveMeta();
    if (this.mapScene) this.mapScene.applyLocale?.(this.locale);
    if (this.packScene) this.packScene.applyLocale?.(this.locale);
    if (this.binderOpen) this._renderMatBinder();

    if (announce && this.layout.cx) {
      this.vfx.floatingStamp(this.layout.cx, this.layout.h * 0.28, localeLabel(this.locale), {
        color: this.palette.lightMode ? '#3b2412' : this.palette.hudTitleFill,
        strokeColor: this.palette.lightMode ? '#f5ecda' : '#070605',
        size: 26,
        subtext: t('stage.sandbox.localeNote', [], this.locale),
        duration: 0.9,
        rise: 20,
      });
    }
  }

  _updateCoinHud() {
    const pill = document.getElementById('stage-coins');
    const el = pill?.querySelector('b');
    if (el) el.textContent = String(this.coins);
    if (pill) {
      const label = t('stage.sandbox.coins', [this.coins], this.locale);
      pill.title = label;
      pill.setAttribute('aria-label', label);
    }
  }

  _getRulesConfig() {
    return resolveRuleset(this.rulesMode);
  }

  _rulesCopy(cfg = this._getRulesConfig()) {
    const base = cfg.experimental ? 'stage.rules.lab' : 'stage.rules.classic';
    return {
      short: t(base, [], this.locale),
      full: t(`${base}Full`, [], this.locale),
      hint: t(`${base}Hint`, [], this.locale),
    };
  }

  _syncRulesUi() {
    const cfg = this._getRulesConfig();
    const isLab = cfg.experimental;
    const copy = this._rulesCopy(cfg);
    const btn = document.getElementById('stage-rules');
    if (btn) {
      btn.textContent = copy.short;
      btn.classList.toggle('is-lab', isLab);
      btn.setAttribute('aria-pressed', String(isLab));
      btn.title = `${copy.full} (${copy.hint}) · V`;
    }
    if (this.whisper && !this.whisperDimmed) {
      this.whisper.textContent = t(isLab ? 'stage.whisper.lab' : 'stage.whisper.classic', [], this.locale);
    }
  }

  setRulesMode(nextMode, { announce = true } = {}) {
    const key = resolveRuleset(nextMode).key;
    if (this.rulesMode === key) return;
    this._commitSandbox(setSandboxRuleset(this.sandbox, key));
    this._syncRulesUi();
    const copy = this._rulesCopy();
    if (announce && this.layout.cx) {
      this.vfx.floatingStamp(this.layout.cx, this.layout.h * 0.28, copy.full, {
        color: this.palette.lightMode ? '#3b2412' : this.palette.hudTitleFill,
        strokeColor: this.palette.lightMode ? '#f5ecda' : '#070605',
        size: 28,
        subtext: copy.hint,
        duration: 1.25,
        rise: 24,
      });
    }
    this._announce(`${copy.full}：${copy.hint}。`);
    if (this.mode === 'battle') {
      this.startMatch(this.presetKey, { encounter: this.activeEncounter });
    }
  }

  /** A card revealed from a Stage pack joins the sandbox only (Decision 2 (a)). */
  recordPulledPrint(cardId, printId, treatment) {
    const result = recordPull(this.sandbox, { cardId, printId });
    if (!result.print) return false;
    if (result.print.treatment !== 'base') {
      // Equip a newly pulled special print in Stage battles.
      this.preferredPrints[cardId] = result.print.printId;
    }
    this._commitSandbox(result.state);
    if (this.binderOpen && (this.binderTab === 'pulls' || this.binderTab === 'deck')) this._renderMatBinder();
    return result.isNew;
  }

  applySleeve(key, { announce = false } = {}) {
    const sl = resolveStageSleeve(key);
    this.sleeveKey = sl.key;
    this.sleeve = sl;
    for (const c of [...this.playerCards, ...this.opponentCards]) {
      c.setSleeve(sl);
    }
    if (this.packScene) this.packScene.applySleeve(sl);
    if (this.binderOpen) this._renderMatBinder();
    if (announce && this.layout.cx) {
      const owned = this.ownedSleeves.has(sl.key);
      this.vfx.floatingStamp(this.layout.cx, this.layout.h * 0.28, sl.fullName, {
        color: this.palette.lightMode ? '#3b2412' : this.palette.hudTitleFill,
        strokeColor: this.palette.lightMode ? '#f5ecda' : '#070605',
        size: 26,
        subtext: `${sl.setLabel}${owned ? '' : ' · 試用中'}`,
        duration: 0.95,
        rise: 18,
      });
    }
  }

  setMode(nextMode) {
    const target = ['map', 'battle', 'pack'].includes(nextMode) ? nextMode : 'battle';
    if (target === this.mode) return;
    this.mode = target;
    this._closeInspect();
    this._toggleComfortPopover(false);
    this.vfx.clearStamps();
    document.body.dataset.mode = target;
    document.querySelectorAll('.stage-mode-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mode === target);
    });
    const rematchBtn = document.getElementById('stage-rematch');
    if (rematchBtn) rematchBtn.textContent = t(target === 'pack' ? 'stage.newPack' : 'stage.rematch', [], this.locale);

    this.battleLayer.visible = target === 'battle';
    if (target === 'pack') {
      this.vfx.clearStamps();
      this.mapScene.hide();
      this.finishOverlay.group.visible = false;
      this.packScene.show();
      this.vfx.unrollSweep(this.palette.matBorderColor || 0xf0c975, this.palette.lightMode);
      this._announce('已切換至 WX-01 西行奇譚弈境試抽；所得只留在弈境，不入旅程存檔。');
    } else if (target === 'map') {
      this.vfx.clearStamps();
      this.packScene.hide();
      this.finishOverlay.group.visible = false;
      this.mapScene.show();
      this.vfx.unrollSweep(this.palette.matBorderColor || 0xf0c975, this.palette.lightMode);
      this._announce('已展開九州星圖，點選星點移動行棋或按 Enter 赴約開戰。');
    } else {
      this.mapScene.hide();
      this.packScene.hide();
      if (this.phase === 'finished') this.finishOverlay.group.visible = true;
      this._syncCardTargets();
      this.vfx.unrollSweep(this.palette.matBorderColor || 0xf0c975, this.palette.lightMode);
      this._announce('已返回萬象契對決弈壇。');
    }
    this._syncSkipButton();
  }

  async startMapEncounter(enc) {
    if (!enc) return;
    this.activeEncounter = enc;
    if (enc.matKey && STAGE_PALETTES[enc.matKey]) {
      // An LZ-01 or HL-01 encounter plays on the default playmat until its set ships (Decision 31 (a)).
      this.applyPalette(enc.matKey, { announce: false, sweep: true });
    }
    this.setMode('battle');
    const deckPreset = this.presetKey === 'custom' ? 'custom' : (enc.presetFallback || this.presetKey);
    await this.startMatch(deckPreset, { encounter: enc });
  }

  _openDeckbuilder() {
    this.binderTab = 'deck';
    this.draftDeckIds = [...this._getCustomDeckIds()];
    this._toggleBinder(true);
  }

  _toggleBinder(force) {
    const binder = document.getElementById('mat-binder');
    const trigger = document.getElementById('stage-mat-trigger');
    if (!binder) return;
    this.binderOpen = typeof force === 'boolean' ? force : !this.binderOpen;
    binder.classList.toggle('is-open', this.binderOpen);
    binder.setAttribute('aria-hidden', String(!this.binderOpen));
    trigger?.setAttribute('aria-expanded', String(this.binderOpen));
    if (this.binderOpen) {
      this._updateSaveMeta();
      this._renderMatBinder();
    } else if (binder.contains(document.activeElement)) {
      document.activeElement.blur?.();
    }
  }

  _renderMatBinder() {
    const grid = document.getElementById('mat-grid');
    const countEl = document.getElementById('mat-owned-count');
    const leadEl = document.getElementById('mat-binder-lead');
    if (this._destroyed || !grid) return;

    this._binderAbort?.abort();
    this._binderAbort = new AbortController();
    const signal = this._binderAbort.signal;

    grid.classList.toggle('is-deck-view', this.binderTab === 'deck');

    document.querySelectorAll('[data-binder-tab]').forEach((tab) => {
      const active = tab.dataset.binderTab === this.binderTab;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });

    if (this.binderTab === 'deck') {
      const ownedIds = CARDS.filter((c) => ownedCount(this.profile, this.sandbox, c.id) > 0);
      const validation = validateDeck(this.draftDeckIds);
      const starSum = this.draftDeckIds.reduce((sum, id) => sum + getCard(id).stars, 0);
      const clanCounts = {};
      for (const id of this.draftDeckIds) {
        const f = getCard(id).faction;
        clanCounts[f] = (clanCounts[f] || 0) + 1;
      }

      if (countEl) countEl.textContent = `${this.draftDeckIds.length}/8 · ${starSum}/25★`;
      if (leadEl) leadEl.textContent = t('stage.deck.lead', [], this.locale);

      const slotsHtml = Array.from({ length: 8 }, (_, idx) => {
        const id = this.draftDeckIds[idx];
        if (!id) return `<div class="deck-slot-empty">#${idx + 1}</div>`;
        const c = getCard(id);
        return `<button type="button" class="deck-slot-chip" data-deck-remove="${c.id}" title="移除 ${c.name}"><strong>${c.name}</strong><small>${'★'.repeat(c.stars)} · ${c.power}/${c.damage}</small></button>`;
      }).join('');

      const clanBadges = Object.entries(FACTIONS).map(([fkey, f]) => {
        const n = clanCounts[fkey] || 0;
        return `<span class="deck-clan-pill${n >= 2 ? ' is-lit' : ''}" style="--clan-color:${f.color}">${f.name} ${n}${n >= 2 ? ' ✧' : ''}</span>`;
      }).join('');

      const filterBtns = [
        `<button type="button" data-deck-filter="all" class="${this.deckFilter === 'all' ? 'is-active' : ''}">${t('stage.deck.allClans', [], this.locale)} (${ownedIds.length})</button>`,
        ...Object.entries(FACTIONS).map(([fkey, f]) => (
          `<button type="button" data-deck-filter="${fkey}" class="${this.deckFilter === fkey ? 'is-active' : ''}">${f.name}</button>`
        )),
      ].join('');

      const filtered = ownedIds.filter((c) => this.deckFilter === 'all' || c.faction === this.deckFilter);
      const cardsHtml = filtered.map((c) => {
        const slotted = this.draftDeckIds.includes(c.id);
        const pref = getPreferredInstance(this.profile, c.id);
        const printId = this.preferredPrints[c.id] || pref?.printId;
        const pres = cardPresentation(c.id, { printId, size: 'thumb' });
        const copies = ownedCount(this.profile, this.sandbox, c.id) || 1;
        const stageCopies = sandboxCopies(this.sandbox, c.id);
        const lv = pref?.level || 1;
        return `<div class="deck-card${slotted ? ' is-slotted' : ''}" role="listitem" data-deck-toggle="${c.id}" tabindex="0">
          <div class="deck-card-thumb" style="${pres.artStyle}"></div>
          <div class="deck-card-info">
            <strong>${c.name} ${slotted ? '✓' : ''}</strong>
            <span>${'★'.repeat(c.stars)} · 力${c.power} 傷${c.damage}</span>
            <small>Lv.${lv} ×${copies}${stageCopies ? ` (弈境 ${stageCopies})` : ''} · ${c.ability.label}</small>
          </div>
        </div>`;
      }).join('');

      const errLine = !validation.valid
        ? `<p class="deck-err">${validation.errors[0]}</p>`
        : '';

      grid.innerHTML = `
        <div class="deck-summary-card">
          <div class="deck-summary-top">
            <span class="deck-meter"><span>${this.draftDeckIds.length} / 8</span><b class="${starSum > RULES.starLimit ? 'is-over' : ''}">${starSum} / ${RULES.starLimit} ★</b></span>
            <button type="button" id="deck-save-apply" class="deck-save-btn" ${validation.valid ? '' : 'disabled'}>${t('stage.deck.savePlay', [], this.locale)}</button>
          </div>
          <div class="deck-resonances">${clanBadges}</div>
          <div class="deck-slots">${slotsHtml}</div>
          ${errLine}
        </div>
        <div class="deck-filter-row">${filterBtns}</div>
        <div class="deck-collection-grid">${cardsHtml}</div>
      `;

      grid.querySelectorAll('[data-deck-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.deckFilter = btn.dataset.deckFilter;
          this._renderMatBinder();
        }, { signal });
      });

      const toggleId = (id) => {
        this.audio.unlock();
        const idx = this.draftDeckIds.indexOf(id);
        if (idx >= 0) {
          this.draftDeckIds.splice(idx, 1);
          this.audio.cardReturn();
        } else if (this.draftDeckIds.length < 8) {
          this.draftDeckIds.push(id);
          this.audio.cardSnap();
        }
        this._renderMatBinder();
      };

      grid.querySelectorAll('[data-deck-remove]').forEach((btn) => {
        btn.addEventListener('click', () => toggleId(btn.dataset.deckRemove), { signal });
      });
      grid.querySelectorAll('[data-deck-toggle]').forEach((el) => {
        el.addEventListener('click', () => toggleId(el.dataset.deckToggle), { signal });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleId(el.dataset.deckToggle); }
        }, { signal });
      });

      grid.querySelector('#deck-save-apply')?.addEventListener('click', () => {
        this.audio.unlock();
        try {
          this._commitSandbox(setSandboxDeck(this.sandbox, this.profile, this.draftDeckIds));
          this.audio.healChime();
          this.presetKey = 'custom';
          document.querySelectorAll('.stage-deck-switch button').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.preset === 'custom');
          });
          this._toggleBinder(false);
          if (this.mode !== 'battle') this.setMode('battle');
          this.startMatch('custom', { encounter: this.activeEncounter });
          this._announce('已把牌組存入弈境（不改旅程牌組）並發牌出戰。');
        } catch (err) {
          this._announce(err?.message || '牌組未能存入弈境。');
        }
      }, { signal });
      return;
    }

    if (this.binderTab === 'mats') {
      if (countEl) countEl.textContent = `弈席 ${this.ownedMats.size} / ${PALETTE_ORDER.length}`;
      if (leadEl) leadEl.textContent = '每套卡池皆配專屬弈席，點選即可試鋪；星圖首破所得的弈席只留在弈境。';
      grid.innerHTML = PALETTE_ORDER.map((key) => {
        const m = STAGE_PALETTES[key];
        const owned = this.ownedMats.has(key);
        const equipped = this.paletteKey === key;
        const badge = equipped ? (owned ? '鋪設中' : '試鋪中') : (owned ? '弈境已收' : '試鋪預覽');
        return `<div class="mat-card${equipped ? ' is-equipped' : ''}${owned ? ' is-owned' : ' is-locked'}" role="listitem" data-mat-select="${m.key}" tabindex="0">
          <div class="mat-thumb" style="--mat-bg:${m.cssBg};--mat-accent:${m.swatch}">
            <span class="mat-set-tag">${m.setCode}</span>
            <span class="mat-state-badge">${badge}</span>
            <div class="mat-thumb-zones" aria-hidden="true">
              <span class="mat-thumb-zone"></span>
              <span class="mat-thumb-gong"></span>
              <span class="mat-thumb-zone"></span>
            </div>
          </div>
          <div class="mat-meta">
            <p class="mat-series">${m.setLabel}</p>
            <h3 class="mat-title">${m.shortTitle}</h3>
            <p class="mat-unlock">${m.unlockHint}</p>
          </div>
        </div>`;
      }).join('');

      grid.querySelectorAll('[data-mat-select]').forEach((cardEl) => {
        const equip = () => {
          this.audio.unlock();
          const key = cardEl.dataset.matSelect;
          if (!PALETTE_ORDER.includes(key)) return;
          this.audio.cardPickup();
          this.audio.pillPour(4);
          this.applyPalette(key, { announce: true, sweep: true });
          this._renderMatBinder();
        };
        cardEl.addEventListener('click', equip, { signal });
        cardEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); equip(); }
        }, { signal });
      });

      return;
    }

    if (this.binderTab === 'sleeves') {
      if (countEl) countEl.textContent = `卡背 ${this.ownedSleeves.size} / ${SLEEVE_ORDER.length}`;
      if (leadEl) leadEl.textContent = '裝備於「啟封開包」覆蓋戰卡與牌組卡背，點選即可試用；星圖首破所得的卡背只留在弈境。';
      grid.innerHTML = SLEEVE_ORDER.map((key) => {
        const sl = CARD_SLEEVES[key];
        const owned = this.ownedSleeves.has(key);
        const equipped = this.sleeveKey === key;
        const badge = equipped ? (owned ? '裝備中' : '試用中') : (owned ? '弈境已收' : '試用預覽');
        return `<div class="mat-card${equipped ? ' is-equipped' : ''}" role="listitem" data-sleeve-select="${sl.key}" tabindex="0">
          <div class="sleeve-thumb" style="--mat-bg:${sl.cssBg};--mat-accent:${sl.swatch}">
            <span class="mat-set-tag">${sl.setCode}</span>
            <span class="mat-state-badge">${badge}</span>
            <span class="sleeve-glyph" aria-hidden="true">${sl.emblemGlyph}</span>
          </div>
          <div class="mat-meta">
            <p class="mat-series">${sl.setLabel}</p>
            <h3 class="mat-title">${sl.name}</h3>
            <p class="mat-unlock">${sl.unlockHint}</p>
          </div>
        </div>`;
      }).join('');

      grid.querySelectorAll('[data-sleeve-select]').forEach((cardEl) => {
        const equip = () => {
          this.audio.unlock();
          const key = cardEl.dataset.sleeveSelect;
          if (!SLEEVE_ORDER.includes(key)) return;
          this.audio.cardSnap();
          this.applySleeve(key, { announce: true });
          this._renderMatBinder();
        };
        cardEl.addEventListener('click', equip, { signal });
        cardEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); equip(); }
        }, { signal });
      });

      return;
    }

    // Tab 3: 卡冊 · Pulled Prints Collection
    const entries = [...this.collectedPrints.values()];
    const order = { ink: 0, treasure: 1, leader: 2, aa: 3, base: 4 };
    entries.sort((a, b) => (order[a.treatment] ?? 9) - (order[b.treatment] ?? 9));
    if (countEl) countEl.textContent = `已收 ${entries.length} 款`;
    if (leadEl) leadEl.textContent = '於弈境「啟封開包」抽得的 WX-01 版本收錄於此，只留在弈境；抽中異畫 / 墨卷後，弈境牌局會自動套用。';

    if (!entries.length) {
      grid.innerHTML = `<div class="pull-empty">弈境尚無開包收錄。<br>前往「啟封開包」劃開西行奇譚卡包；所得只留在弈境。<br><button type="button" id="go-open-pack-btn">前往啟封開包</button></div>`;
      grid.querySelector('#go-open-pack-btn')?.addEventListener('click', () => {
        this.audio.unlock();
        this._toggleBinder(false);
        this.setMode('pack');
      }, { signal });
      return;
    }

    grid.innerHTML = entries.map((entry) => {
      const pres = cardPresentation(entry.cardId, { printId: entry.printId, size: 'thumb' });
      const treat = PRINT_TREATMENTS[entry.treatment] || PRINT_TREATMENTS.base;
      return `<div class="mat-card" role="listitem">
        <div class="pull-thumb" style="${pres.artStyle}">
          <span class="mat-set-tag">${treat.code}</span>
          <span class="mat-state-badge">×${entry.count}</span>
        </div>
        <div class="mat-meta">
          <p class="mat-series">${treat.name}</p>
          <h3 class="mat-title">${pres.name}</h3>
        </div>
      </div>`;
    }).join('');
  }

  _getSpotlightTexture(p) {
    if (!this.spotCache.has(p.key)) {
      this.spotCache.set(p.key, makeRadialCanvas(512, p.spotStops));
    }
    return this.spotCache.get(p.key);
  }

  _getGrainTexture(p) {
    return getMaterialTexture(p.material || 'sajin-lacquer');
  }

  applyPalette(key, { announce = false, sweep = false } = {}) {
    const p = resolveStagePalette(key);
    this.paletteKey = p.key;
    this.palette = p;

    // 1. Sync CSS theme variables & Playmat trigger button
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--stage-bg', p.cssBg);
    rootStyle.setProperty('--stage-ink', p.cssInk);
    rootStyle.setProperty('--stage-gold', p.cssGold);
    rootStyle.setProperty('--stage-gold-border', p.cssGoldBorder);
    rootStyle.setProperty('--stage-text', p.cssText);
    rootStyle.setProperty('--stage-muted', p.cssMuted);
    rootStyle.setProperty('--active-swatch', p.swatch);
    rootStyle.setProperty('--active-swatch-ring', p.swatchRing);
    document.body.dataset.palette = p.key;
    document.body.dataset.light = String(Boolean(p.lightMode));
    const matLabel = document.getElementById('stage-mat-label');
    if (matLabel) matLabel.textContent = `${t('stage.binder.prefix', [], this.locale)} · ${p.shortTitle}`;
    if (this.binderOpen) this._renderMatBinder();
    if (this.packScene) this.packScene.applyPalette();
    if (this.mapScene) this.mapScene.applyPalette();

    // 2. Repaint PixiJS table surfaces & VFX motes
    this.spotlight.texture = this._getSpotlightTexture(p);
    this.tableGrain.texture = this._getGrainTexture(p);
    this.vfx.setPalette(p);

    // 3. Repaint altars
    this._paintAltarSlot(this.playerAltar, p.playerAltarColor, p);
    this._paintAltarSlot(this.opponentAltar, p.opponentAltarColor, p);

    // 4. Repaint gong, attack badges, life orbs, crests, trays & overlays
    this.gong.halo.clear();
    this.gong.halo.circle(0, 0, 44).fill({ color: p.gongHalo, alpha: p.lightMode ? 0.28 : 0.22 });
    this.gong.halo.blendMode = p.lightMode ? 'normal' : 'add';
    this.gong.inner.clear();
    this.gong.inner.circle(0, 0, 27).stroke({ width: 1, color: p.gongIdleBorder, alpha: 0.36 });
    this.gong.sub.style.fill = p.gongSubText;
    this._updateGongState();

    this._paintAttackBadge(this.playerAtkBadge, p.atkPlayerRing, p.atkPlayerText, p);
    this._paintAttackBadge(this.opponentAtkBadge, p.atkOpponentRing, p.atkOpponentText, p);

    this.playerLifeOrb.accentColor = p.playerLifeAccent;
    this.opponentLifeOrb.accentColor = p.opponentLifeAccent;
    this._paintLifeOrbBase(this.playerLifeOrb, p);
    this._paintLifeOrbBase(this.opponentLifeOrb, p);
    this._redrawLifeOrb(this.playerLifeOrb, this.displayedPlayerHp);
    this._redrawLifeOrb(this.opponentLifeOrb, this.displayedOpponentHp);

    this.pillTray.plate.clear();
    this.pillTray.plate.roundRect(-84, -48, 168, 108, 16)
      .fill({ color: p.hudFill, alpha: p.hudFillAlpha })
      .stroke({ width: 1.4, color: p.hudBorder, alpha: p.lightMode ? 0.56 : 0.34 });
    this.pillTray.header.style.fill = p.hudTitleFill;
    this.pillTray.bidText.style.fill = p.pillTextFill;
    this.pillTray.clearBg.clear();
    this.pillTray.clearBg.roundRect(-34, -10, 68, 20, 10)
      .fill({ color: p.lightMode ? 0xe5d6ba : p.gongReadyFill, alpha: 0.94 })
      .stroke({ width: 1, color: p.pillActiveFill, alpha: 0.55 });
    this.pillTray.clearTxt.style.fill = p.lightMode ? '#4a3117' : p.pillTextFill;

    this.enemyPillCrest.bg.clear();
    this.enemyPillCrest.bg.roundRect(-72, -24, 144, 48, 14)
      .fill({ color: p.hudFill, alpha: p.hudFillAlpha })
      .stroke({ width: 1.3, color: p.enemyPillBorder, alpha: p.lightMode ? 0.55 : 0.36 });
    this.enemyPillCrest.title.style.fill = p.enemyPillTitle;
    this.enemyPillCrest.val.style.fill = p.enemyPillVal;

    this.roundCrest.bg.clear();
    this.roundCrest.bg.roundRect(-72, -32, 144, 64, 14)
      .fill({ color: p.hudFill, alpha: p.hudFillAlpha })
      .stroke({ width: 1.3, color: p.hudBorder, alpha: p.lightMode ? 0.52 : 0.34 });
    this.roundCrest.roundTxt.style.fill = p.hudTitleFill;
    const playerLeads = this.state ? this.state.initiative === 'player' : true;
    this.roundCrest.initTxt.style.fill = playerLeads ? p.pillTextFill : p.enemyPillTitle;

    this.inspectOverlay.plaqueBg.clear();
    this.inspectOverlay.plaqueBg.roundRect(0, -138, 300, 276, 16)
      .fill({ color: p.plaqueFill, alpha: 0.96 })
      .stroke({ width: 1.6, color: p.plaqueBorder, alpha: 0.65 });
    this.inspectOverlay.name.style.fill = p.hudTextFill;
    this.inspectOverlay.meta.style.fill = p.hudSubFill;
    this.inspectOverlay.skillTitle.style.fill = p.plaqueSkillFill;
    this.inspectOverlay.skillBody.style.fill = p.plaqueBodyFill;
    this.inspectOverlay.bonusBody.style.fill = p.plaqueBonusFill;
    this.inspectOverlay.lore.style.fill = p.plaqueLoreFill;

    this.finishOverlay.plate.clear();
    this.finishOverlay.plate.roundRect(-248, -148, 496, 296, 22)
      .fill({ color: p.plaqueFill, alpha: 0.95 })
      .stroke({ width: 2, color: p.plaqueBorder, alpha: 0.78 });
    this.finishOverlay.plate.roundRect(-240, -140, 480, 280, 17)
      .stroke({ width: 1, color: p.plaqueBorder, alpha: 0.3 });
    this.finishOverlay.score.style.fill = p.hudSubFill;
    if (this.finishOverlay.epilogue) {
      this.finishOverlay.epilogue.style.fill = p.lightMode ? '#4a3622' : '#e8dfc9';
    }
    this.finishOverlay.unlockNote.style.fill = p.lightMode ? '#9e4516' : p.pillTextFill;
    this.finishOverlay.btnBg.clear();
    this.finishOverlay.btnBg.roundRect(-78, -22, 156, 44, 22)
      .fill({ color: p.gongReadyFill, alpha: 0.98 })
      .stroke({ width: 1.8, color: p.gongReadyBorder, alpha: 0.95 });
    this.finishOverlay.btnTxt.style.fill = p.gongReadyText;
    this.finishOverlay.mapBtnBg.clear();
    this.finishOverlay.mapBtnBg.roundRect(-78, -22, 156, 44, 22)
      .fill({ color: p.hudFill, alpha: 0.94 })
      .stroke({ width: 1.5, color: p.hudBorder, alpha: 0.72 });
    this.finishOverlay.mapBtnTxt.style.fill = p.hudTitleFill;

    // Update live cards' orbiting pill color
    for (const c of [...this.playerCards, ...this.opponentCards]) {
      c.pillColor = p.pillActiveFill;
    }

    this._updatePillTrayVisuals();
    this._updateFuryVisuals();
    if (this.layout.w) this._drawTableGeometry();

    if (sweep) {
      this.vfx.unrollSweep(p.matBorderColor || p.compassColor, p.lightMode);
    }

    if (announce && this.layout.cx) {
      const owned = this.ownedMats.has(p.key);
      this.vfx.floatingStamp(this.layout.cx, this.layout.h * 0.28, p.fullName, {
        color: p.lightMode ? '#3b2412' : p.hudTitleFill,
        strokeColor: p.lightMode ? '#f5ecda' : '#070605',
        size: 28,
        subtext: `${p.setLabel}${owned ? '' : ' · 試鋪預覽'}`,
        duration: 1.0,
        rise: 18,
      });
    }
  }

  _announce(text) {
    if (!this.announcer || !text) return;
    const trimmed = String(text).trim();
    if (!trimmed) return;
    if (this._announceFrameMsgs[this._announceFrameMsgs.length - 1] !== trimmed) {
      this._announceFrameMsgs.push(trimmed);
    }
    this.announcer.textContent = this._announceFrameMsgs.join(' ');
    if (this._announceRaf === null && typeof requestAnimationFrame === 'function') {
      this._announceRaf = requestAnimationFrame(() => {
        this._announceRaf = null;
        this._announceFrameMsgs = [];
      });
    }
  }

  _dimWhisper() {
    if (!this.whisperDimmed && this.whisper) {
      this.whisperDimmed = true;
      this.whisper.classList.add('is-quiet');
    }
  }

  _buildTableAndHud() {
    // 1. Overhead lantern spotlight, fine lacquer/paper surface grain & etched compass
    this.spotlight = new PIXI.Sprite(this._getSpotlightTexture(this.palette));
    this.spotlight.anchor.set(0.5);
    this.tableLayer.addChild(this.spotlight);

    this.tableGrain = new PIXI.TilingSprite({
      texture: this._getGrainTexture(this.palette),
      width: 1440,
      height: 900,
    });
    this.tableLayer.addChild(this.tableGrain);

    this.matMotif = new PIXI.Graphics();
    this.tableLayer.addChild(this.matMotif);

    this.compassRing = new PIXI.Graphics();
    this.tableLayer.addChild(this.compassRing);

    this.tableEtching = new PIXI.Graphics();
    this.tableLayer.addChild(this.tableEtching);

    this.matFrame = new PIXI.Graphics();
    this.tableLayer.addChild(this.matFrame);

    this.matStamp = new PIXI.Text({
      text: '',
      style: { fontFamily: SERIF, fontSize: 11, letterSpacing: 2.2, fill: '#d9c28b' },
    });
    this.matStamp.anchor.set(1, 1);
    this.matStamp.alpha = 0.48;
    this.tableLayer.addChild(this.matStamp);

    // Authentic organic cinnabar seal-paste scholar's chop (朱砂條章)
    this.matChop = new PIXI.Sprite(getChopTexture('萬象', false));
    this.matChop.anchor.set(1, 1);
    this.matChop.width = 30;
    this.matChop.height = 48;
    this.matChop.alpha = 0.78;
    this.tableLayer.addChild(this.matChop);

    // 2. Player & Opponent Altars in the center arena
    this.playerAltar = this._createAltarSlot('落子壇', 0xe7cf96);
    this.opponentAltar = this._createAltarSlot('敵方弈位', 0xd98068);
    this.altarLayer.addChild(this.playerAltar.group, this.opponentAltar.group);

    // Enemy hidden-pill mystery orbs (pulsing around opponent's announced card)
    this.mysteryGroup = new PIXI.Container();
    this.mysteryOrbs = [];
    for (let i = 0; i < 4; i++) {
      const orb = new PIXI.Container();
      const g = new PIXI.Graphics();
      g.circle(0, 0, 9).fill({ color: 0x261d3a, alpha: 0.9 }).stroke({ width: 1.5, color: 0xc2a9f2, alpha: 0.85 });
      const q = new PIXI.Text({ text: '?', style: { fontFamily: SERIF, fontSize: 11, fill: '#e7dcff', fontWeight: '700' } });
      q.anchor.set(0.5);
      orb.addChild(g, q);
      this.mysteryGroup.addChild(orb);
      this.mysteryOrbs.push(orb);
    }
    this.mysteryGroup.visible = false;
    this.altarLayer.addChild(this.mysteryGroup);

    // 3. Center Bronze-Jade Commit Gong ("弈" -> pulsing "落子")
    this.gong = this._createCommitGong();
    this.hudLayer.addChild(this.gong.group);

    // 4. Floating Live Attack Emblems above Player & Opponent Altars
    this.playerAtkBadge = this._createAttackBadge(0x79f2be, '#e8fff4');
    this.opponentAtkBadge = this._createAttackBadge(0xf28b72, '#ffe9e3');
    this.hudLayer.addChild(this.playerAtkBadge.group, this.opponentAtkBadge.group);

    // 5. Life Orbs (Jade carved circular HP gauges)
    this.playerLifeOrb = this._createLifeOrb('我方', 0x67e5af);
    this.opponentLifeOrb = this._createLifeOrb('敵方', 0xe87b64);
    this.hudLayer.addChild(this.playerLifeOrb.group, this.opponentLifeOrb.group);

    // 6. Tactile 12-Bead Jade Pill Tray (click or drag/scrub!)
    this.pillTray = this._createPillTray();
    this.hudLayer.addChild(this.pillTray.group);

    // 7. Vermilion Fury Wax Seal ("怒 · 3丹")
    this.furySeal = this._createFurySeal();
    this.hudLayer.addChild(this.furySeal.group);

    // 8. Opponent Pill Reserve & Round / Initiative Crest
    this.enemyPillCrest = this._createEnemyPillCrest();
    this.roundCrest = this._createRoundCrest();
    this.hudLayer.addChild(this.enemyPillCrest.group, this.roundCrest.group);

    // 9. Floating 3D Card Inspection Overlay (right-click any card; zero web modals)
    this.inspectOverlay = this._createInspectOverlay();
    this.overlayLayer.addChild(this.inspectOverlay.group);

    // 10. On-Stage Match Finish Calligraphy Crest
    this.finishOverlay = this._createFinishOverlay();
    this.overlayLayer.addChild(this.finishOverlay.group);
  }

  _createAltarSlot(label, color) {
    const group = new PIXI.Container();
    const base = new PIXI.Graphics();
    const glow = new PIXI.Graphics();
    const hw = CARD_W / 2 + 10;
    const hh = CARD_H / 2 + 10;
    glow.roundRect(-hw - 4, -hh - 4, (hw + 4) * 2, (hh + 4) * 2, 19)
      .stroke({ width: 3, color: 0xf7e09a, alpha: 0.95 });
    glow.alpha = 0;
    glow.blendMode = 'add';

    const title = new PIXI.Text({
      text: label,
      style: { fontFamily: SERIF, fontSize: 15, letterSpacing: 4, fill: '#d8c596' },
    });
    title.anchor.set(0.5);
    title.alpha = 0.56;

    const sub = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 11, fill: '#b8a987' },
    });
    sub.anchor.set(0.5);
    sub.position.set(0, 26);
    sub.alpha = 0.72;

    group.addChild(base, glow, title, sub);
    const slot = { group, base, glow, title, sub };
    this._paintAltarSlot(slot, color, this.palette);
    return slot;
  }

  _paintAltarSlot(slot, accentColor, p) {
    const hw = CARD_W / 2 + 10;
    const hh = CARD_H / 2 + 10;
    slot.base.clear();
    slot.base.roundRect(-hw, -hh, hw * 2, hh * 2, 16)
      .fill({ color: p.altarFill, alpha: p.altarFillAlpha })
      .stroke({ width: 1.5, color: accentColor, alpha: p.lightMode ? 0.48 : 0.3 });
    slot.base.moveTo(-hw + 16, -hh).lineTo(-hw, -hh).lineTo(-hw, -hh + 16)
      .moveTo(hw - 16, -hh).lineTo(hw, -hh).lineTo(hw, -hh + 16)
      .moveTo(-hw + 16, hh).lineTo(-hw, hh).lineTo(-hw, hh - 16)
      .moveTo(hw - 16, hh).lineTo(hw, hh).lineTo(hw, hh - 16)
      .stroke({ width: 2, color: accentColor, alpha: p.lightMode ? 0.72 : 0.54 });
    slot.glow.clear();
    slot.glow.roundRect(-hw - 4, -hh - 4, (hw + 4) * 2, (hh + 4) * 2, 19)
      .stroke({ width: 3, color: accentColor, alpha: 0.95 });
    slot.glow.blendMode = p.lightMode ? 'normal' : 'add';
    slot.title.style.fill = p.altarLabelFill;
    slot.sub.style.fill = p.altarSubFill;
  }

  _createCommitGong() {
    const group = new PIXI.Container();
    group.eventMode = 'static';
    group.cursor = 'default';

    const halo = new PIXI.Graphics();
    halo.circle(0, 0, 44).fill({ color: 0xf2d17c, alpha: 0.22 });
    halo.blendMode = 'add';
    halo.alpha = 0;

    const ring = new PIXI.Graphics();
    ring.circle(0, 0, 34).fill({ color: 0x0b1c15, alpha: 0.94 })
      .stroke({ width: 2.2, color: 0xc9b078, alpha: 0.6 });

    const inner = new PIXI.Graphics();
    inner.circle(0, 0, 27).stroke({ width: 1, color: 0xe7cf96, alpha: 0.32 });

    const text = new PIXI.Text({
      text: '弈',
      style: { fontFamily: SERIF, fontSize: 22, fontWeight: '700', fill: '#e7cf96', letterSpacing: 2 },
    });
    text.anchor.set(0.5);

    const sub = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 9.5, fill: '#a9efd0', letterSpacing: 1 },
    });
    sub.anchor.set(0.5);
    sub.position.set(0, 46);

    group.addChild(halo, ring, inner, text, sub);

    group.on('pointerover', () => {
      if (this._canCommit()) {
        group.scale.set(1.08);
        this.audio.cardHover();
      }
    });
    group.on('pointerout', () => {
      group.scale.set(1.0);
    });
    group.on('pointertap', () => {
      if (this._canCommit()) this._commitPlayerMove();
    });

    return { group, halo, ring, inner, text, sub };
  }

  _createAttackBadge(ringColor, textColor) {
    const group = new PIXI.Container();
    const bg = new PIXI.Graphics();
    const label = new PIXI.Text({
      text: '攻',
      style: { fontFamily: SERIF, fontSize: 12, fill: '#c8b88f' },
    });
    label.anchor.set(0, 0.5);
    label.position.set(-38, 0);

    const value = new PIXI.Text({
      text: '0',
      style: { fontFamily: SERIF, fontSize: 24, fontWeight: '700', fill: textColor },
    });
    value.anchor.set(1, 0.5);
    value.position.set(36, -1);

    const tag = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 10, fill: '#f6d88b' },
    });
    tag.anchor.set(0.5, 1);
    tag.position.set(0, -25);

    group.addChild(bg, label, value, tag);
    group.visible = false;
    const badge = { group, bg, label, value, tag, popScale: 1 };
    this._paintAttackBadge(badge, ringColor, textColor, this.palette);
    return badge;
  }

  _paintAttackBadge(badge, ringColor, textColor, p) {
    badge.bg.clear();
    badge.bg.roundRect(-52, -21, 104, 42, 21)
      .fill({ color: p.hudFill, alpha: 0.94 })
      .stroke({ width: 1.8, color: ringColor, alpha: 0.92 });
    badge.label.style.fill = p.hudSubFill;
    badge.value.style.fill = textColor;
    badge.tag.style.fill = p.lightMode ? '#7d4d16' : p.hudTitleFill;
  }

  _createLifeOrb(caption, accentColor) {
    const group = new PIXI.Container();
    const bg = new PIXI.Graphics();
    const arc = new PIXI.Graphics();
    const flash = new PIXI.Graphics();
    flash.circle(0, 0, 42).fill({ color: 0xff4632, alpha: 0.72 });
    flash.blendMode = 'add';
    flash.alpha = 0;

    const num = new PIXI.Text({
      text: '12',
      style: { fontFamily: SERIF, fontSize: 30, fontWeight: '700', fill: '#fbf2dc' },
    });
    num.anchor.set(0.5);
    num.position.set(0, -3);

    const sub = new PIXI.Text({
      text: `${caption}生命`,
      style: { fontFamily: SERIF, fontSize: 10.5, letterSpacing: 1.5, fill: '#c7b892' },
    });
    sub.anchor.set(0.5);
    sub.position.set(0, 21);

    group.addChild(bg, arc, flash, num, sub);
    const orb = { group, bg, arc, flash, num, sub, accentColor };
    this._paintLifeOrbBase(orb, this.palette);
    return orb;
  }

  _paintLifeOrbBase(orb, p) {
    orb.bg.clear();
    orb.bg.circle(0, 0, 40).fill({ color: p.hudFill, alpha: 0.94 })
      .stroke({ width: 1.6, color: p.hudBorder, alpha: p.lightMode ? 0.56 : 0.38 });
    orb.sub.style.fill = p.hudSubFill;
  }

  _redrawLifeOrb(orb, hp) {
    const p = this.palette;
    const ratio = Math.max(0, Math.min(1, hp / RULES.life));
    const low = hp <= 4;
    orb.num.text = String(Math.round(hp));
    orb.num.style.fill = low ? (p.lightMode ? '#b8291d' : '#ff8b78') : p.hudTextFill;
    orb.arc.clear();
    if (ratio > 0.001) {
      const start = -Math.PI / 2;
      const end = start + Math.PI * 2 * ratio;
      orb.arc.arc(0, 0, 36, start, end).stroke({
        width: 4.5,
        color: low ? 0xe03d2a : orb.accentColor,
        alpha: 0.95,
        cap: 'round',
      });
    }
  }

  _createPillTray() {
    const group = new PIXI.Container();

    const plate = new PIXI.Graphics();
    plate.roundRect(-84, -48, 168, 108, 16)
      .fill({ color: 0x071510, alpha: 0.86 })
      .stroke({ width: 1.4, color: 0xd9c28b, alpha: 0.34 });
    group.addChild(plate);

    const header = new PIXI.Text({
      text: '仙丹 · 12',
      style: { fontFamily: SERIF, fontSize: 12, letterSpacing: 1.8, fill: '#e7cf96' },
    });
    header.anchor.set(0, 0.5);
    header.position.set(-70, -33);
    group.addChild(header);

    const bidText = new PIXI.Text({
      text: '未注丹',
      style: { fontFamily: SANS, fontSize: 11, fill: '#86e9bf' },
    });
    bidText.anchor.set(1, 0.5);
    bidText.position.set(70, -33);
    group.addChild(bidText);

    // Clear-to-0 subtle reset pill button tucked cleanly below row 2
    const clearBtn = new PIXI.Container();
    clearBtn.position.set(0, 44);
    clearBtn.eventMode = 'static';
    clearBtn.cursor = 'pointer';
    const clearBg = new PIXI.Graphics();
    clearBg.roundRect(-34, -10, 68, 20, 10).fill({ color: 0x0f261d, alpha: 0.92 })
      .stroke({ width: 1, color: 0x86e9bf, alpha: 0.46 });
    const clearTxt = new PIXI.Text({
      text: '收丹歸零',
      style: { fontFamily: SANS, fontSize: 9.5, fill: '#c4f5df' },
    });
    clearTxt.anchor.set(0.5);
    clearBtn.addChild(clearBg, clearTxt);
    clearBtn.visible = false;
    clearBtn.on('pointertap', () => this._setDraftPills(0));
    group.addChild(clearBtn);

    // 12 physical jade beads (2 rows × 6) with drag-scrub support!
    const beads = [];
    const cols = 6;
    const spacingX = 25;
    const spacingY = 25;
    for (let i = 0; i < 12; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const bx = -((cols - 1) * spacingX) / 2 + col * spacingX;
      const by = -9 + row * spacingY;

      const bead = new PIXI.Container();
      bead.position.set(bx, by);
      bead.eventMode = 'static';
      bead.cursor = 'pointer';
      bead.hitArea = new PIXI.Circle(0, 0, 13);

      const halo = new PIXI.Graphics();
      halo.circle(0, 0, 12.5).fill({ color: 0x6af0b7, alpha: 0.34 });
      halo.blendMode = 'add';
      halo.alpha = 0;

      const body = new PIXI.Graphics();
      const gleam = new PIXI.Graphics();
      gleam.circle(-2.6, -2.8, 2.4).fill({ color: 0xffffff, alpha: 0.72 });

      bead.addChild(halo, body, gleam);
      group.addChild(bead);

      const step = i + 1;
      bead.on('pointerdown', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        if (this.phase !== 'planning') return;
        this.scrubbingPills = true;
        // Clicking the currently active top bead decrements by 1 for effortless toggling
        if (this.draftPills === step) this._setDraftPills(step - 1);
        else this._setDraftPills(step);
      });
      bead.on('pointerenter', () => {
        if (this.scrubbingPills && this.phase === 'planning') {
          this._setDraftPills(step);
        }
      });

      beads.push({ container: bead, halo, body, gleam, step });
    }

    return { group, plate, header, bidText, clearBtn, clearBg, clearTxt, beads };
  }

  _updatePillTrayVisuals() {
    if (!this.state) return;
    const p = this.palette;
    const avail = this.state.player.pills;
    const furyReserved = this.draftFury ? RULES.furyCost : 0;
    const maxPills = Math.max(0, avail - furyReserved);
    if (this.draftPills > maxPills) this.draftPills = maxPills;

    this.pillTray.header.text = `仙丹 · 餘 ${avail - this.draftPills - furyReserved}`;
    this.pillTray.bidText.text = this.draftPills > 0 ? `已注 ${this.draftPills} 丹` : (this.selectedCardId ? '滑動注丹' : '先選戰卡');
    this.pillTray.clearBtn.visible = this.phase === 'planning' && this.draftPills > 0;

    for (let i = 0; i < 12; i++) {
      const b = this.pillTray.beads[i];
      const step = i + 1;
      b.body.clear();
      if (step <= this.draftPills) {
        // Actively poured into card — blazing realm elixir bead!
        b.body.circle(0, 0, 8.6).fill({ color: p.pillActiveFill, alpha: 1 })
          .stroke({ width: 1.5, color: p.pillActiveStroke, alpha: 0.95 });
        b.halo.alpha = p.lightMode ? 0.55 : 0.85;
        b.halo.tint = p.pillHalo;
        b.halo.blendMode = p.lightMode ? 'normal' : 'add';
        b.gleam.visible = true;
        b.container.alpha = 1;
      } else if (step <= maxPills) {
        // Available in reserve tray
        b.body.circle(0, 0, 7.8).fill({ color: p.pillReserveFill, alpha: 0.95 })
          .stroke({ width: 1.3, color: p.pillReserveStroke, alpha: 0.8 });
        b.halo.alpha = 0;
        b.gleam.visible = true;
        b.container.alpha = 0.94;
      } else if (step <= avail) {
        // Reserved by Fury ignition — glowing cinnabar flame bead!
        b.body.circle(0, 0, 8.2).fill({ color: 0xd9452e, alpha: 0.96 })
          .stroke({ width: 1.4, color: 0xffd089, alpha: 0.95 });
        b.halo.alpha = p.lightMode ? 0.48 : 0.75;
        b.halo.tint = 0xff5a36;
        b.halo.blendMode = p.lightMode ? 'normal' : 'add';
        b.gleam.visible = true;
        b.container.alpha = 1;
      } else {
        // Already spent in earlier rounds — empty carved recess
        b.body.circle(0, 0, 6.2).fill({ color: p.pillEmptyFill, alpha: 0.7 })
          .stroke({ width: 1, color: p.pillEmptyStroke, alpha: 0.42 });
        b.halo.alpha = 0;
        b.gleam.visible = false;
        b.container.alpha = 0.45;
      }
    }
  }

  _createFurySeal() {
    const group = new PIXI.Container();
    group.eventMode = 'static';
    group.cursor = 'pointer';

    const halo = new PIXI.Graphics();
    halo.roundRect(-86, -24, 172, 48, 24).fill({ color: 0xff4c29, alpha: 0.38 });
    halo.blendMode = 'add';
    halo.alpha = 0;

    const bg = new PIXI.Graphics();
    const wax = new PIXI.Graphics();

    const glyph = new PIXI.Text({
      text: '怒',
      style: { fontFamily: SERIF, fontSize: 18, fontWeight: '800', fill: '#ffe6c7' },
    });
    glyph.anchor.set(0.5);
    glyph.position.set(-54, 0);

    const label = new PIXI.Text({
      text: '怒擊 · 傷害 +2',
      style: { fontFamily: SERIF, fontSize: 13.5, fill: '#f4d9c4', letterSpacing: 1 },
    });
    label.anchor.set(0, 0.5);
    label.position.set(-30, -5);

    const cost = new PIXI.Text({
      text: '消耗 3 仙丹 (F)',
      style: { fontFamily: SANS, fontSize: 9.5, fill: '#d1a392' },
    });
    cost.anchor.set(0, 0.5);
    cost.position.set(-30, 10);

    group.addChild(halo, bg, wax, glyph, label, cost);

    group.on('pointerover', () => {
      if (this._canToggleFury()) group.scale.set(1.04);
    });
    group.on('pointerout', () => group.scale.set(1.0));
    group.on('pointertap', () => {
      this.audio.unlock();
      if (this.phase === 'planning') this._toggleFury();
    });

    return { group, halo, bg, wax, glyph, label, cost };
  }

  _updateFuryVisuals() {
    if (!this.state) return;
    const p = this.palette;
    const canAfford = this.state.player.pills >= RULES.furyCost;
    const active = this.draftFury;
    const f = this.furySeal;
    f.bg.clear();
    f.wax.clear();
    const idleBg = p.lightMode ? 0xf5ecda : 0x1a0e0c;
    const activeBg = p.lightMode ? 0xb52d1d : 0x45120b;
    f.bg.roundRect(-84, -22, 168, 44, 22)
      .fill({ color: active ? activeBg : idleBg, alpha: 0.94 })
      .stroke({ width: active ? 2 : 1.4, color: active ? 0xff7c4d : (canAfford ? 0xb85842 : 0x6b564e), alpha: 0.9 });
    f.wax.circle(-54, 0, 14.5)
      .fill({ color: active ? 0xe03c22 : (p.lightMode ? 0xa83223 : 0x6b2218), alpha: 0.98 })
      .stroke({ width: 1.5, color: active ? 0xffe099 : 0xd68572, alpha: 0.95 });
    f.label.style.fill = active ? '#fff4e6' : (p.lightMode ? '#4a1d15' : '#f4d9c4');
    f.cost.style.fill = active ? '#ffdfba' : (p.lightMode ? '#7d4437' : '#d1a392');
    f.halo.blendMode = p.lightMode ? 'normal' : 'add';
    f.halo.alpha = active ? (p.lightMode ? 0.38 : 0.9) : 0;
    f.group.alpha = canAfford ? 1 : 0.42;
    f.group.cursor = canAfford && this.phase === 'planning' ? 'pointer' : 'default';
    f.cost.text = active ? '已破封 · 傷害 +2' : `消耗 ${RULES.furyCost} 仙丹 (F)`;
  }

  _createEnemyPillCrest() {
    const group = new PIXI.Container();
    const bg = new PIXI.Graphics();
    const title = new PIXI.Text({
      text: '敵方仙丹',
      style: { fontFamily: SERIF, fontSize: 11, letterSpacing: 1.5, fill: '#d6a496' },
    });
    title.anchor.set(0.5, 0);
    title.position.set(0, -17);
    const val = new PIXI.Text({
      text: '12 丹',
      style: { fontFamily: SERIF, fontSize: 20, fontWeight: '700', fill: '#f7d8cc' },
    });
    val.anchor.set(0.5, 0);
    val.position.set(0, -2);
    group.addChild(bg, title, val);
    return { group, bg, title, val };
  }

  _createRoundCrest() {
    const group = new PIXI.Container();
    const bg = new PIXI.Graphics();
    const roundTxt = new PIXI.Text({
      text: '第 1 / 4 局',
      style: { fontFamily: SERIF, fontSize: 15, fontWeight: '700', letterSpacing: 2, fill: '#f2dba0' },
    });
    roundTxt.anchor.set(0.5);
    roundTxt.position.set(0, -10);
    const initTxt = new PIXI.Text({
      text: '我方先手',
      style: { fontFamily: SANS, fontSize: 11, fill: '#8cebc2', letterSpacing: 1 },
    });
    initTxt.anchor.set(0.5);
    initTxt.position.set(0, 13);
    group.addChild(bg, roundTxt, initTxt);
    return { group, bg, roundTxt, initTxt };
  }

  _createInspectOverlay() {
    const group = new PIXI.Container();
    group.visible = false;
    group.eventMode = 'static';

    const veil = new PIXI.Graphics();
    const panel = new PIXI.Container();

    const plaqueBg = new PIXI.Graphics();
    plaqueBg.roundRect(0, -138, 300, 276, 16)
      .fill({ color: 0x081611, alpha: 0.94 })
      .stroke({ width: 1.6, color: 0xe2c789, alpha: 0.56 });

    const name = new PIXI.Text({ text: '', style: { fontFamily: SERIF, fontSize: 30, fontWeight: '700', fill: '#fbf3df', letterSpacing: 3 } });
    name.position.set(24, -118);

    const meta = new PIXI.Text({ text: '', style: { fontFamily: SANS, fontSize: 12, fill: '#d9c28b' } });
    meta.position.set(24, -76);

    const skillTitle = new PIXI.Text({ text: '', style: { fontFamily: SERIF, fontSize: 15, fontWeight: '700', fill: '#8ef2c5' } });
    skillTitle.position.set(24, -44);

    const skillBody = new PIXI.Text({ text: '', style: { fontFamily: SANS, fontSize: 12.5, fill: '#e5dec8', wordWrap: true, breakWords: true, wordWrapWidth: 252, lineHeight: 20 } });
    skillBody.position.set(24, -18);

    const bonusBody = new PIXI.Text({ text: '', style: { fontFamily: SANS, fontSize: 12, fill: '#f2d992', wordWrap: true, breakWords: true, wordWrapWidth: 252, lineHeight: 19 } });
    bonusBody.position.set(24, 42);

    const lore = new PIXI.Text({ text: '', style: { fontFamily: SERIF, fontSize: 12.5, fill: '#b8aa88', wordWrap: true, breakWords: true, wordWrapWidth: 252, lineHeight: 20 } });
    lore.position.set(24, 84);

    panel.addChild(plaqueBg, name, meta, skillTitle, skillBody, bonusBody, lore);
    group.addChild(veil, panel);

    group.on('pointertap', () => this._closeInspect());
    return { group, veil, panel, plaqueBg, name, meta, skillTitle, skillBody, bonusBody, lore, previewEntity: null };
  }

  _createFinishOverlay() {
    const group = new PIXI.Container();
    group.visible = false;
    group.eventMode = 'static';

    const veil = new PIXI.Graphics();
    const crest = new PIXI.Container();

    const plate = new PIXI.Graphics();
    plate.roundRect(-248, -148, 496, 296, 22)
      .fill({ color: 0x071510, alpha: 0.92 })
      .stroke({ width: 2, color: 0xe7cf96, alpha: 0.72 });
    plate.roundRect(-240, -140, 480, 280, 17)
      .stroke({ width: 1, color: 0xe7cf96, alpha: 0.28 });

    const title = new PIXI.Text({
      text: '大勝',
      style: { fontFamily: SERIF, fontSize: 54, fontWeight: '800', letterSpacing: 12, fill: '#f9e5a8', dropShadow: { color: 0x000000, blur: 12, distance: 3, alpha: 0.9 } },
    });
    title.anchor.set(0.5);
    title.position.set(0, -82);

    const score = new PIXI.Text({
      text: '',
      style: { fontFamily: SERIF, fontSize: 15.5, letterSpacing: 2, fill: '#d6ccb4' },
    });
    score.anchor.set(0.5);
    score.position.set(0, -28);

    const epilogue = new PIXI.Text({
      text: '',
      style: { fontFamily: SERIF, fontSize: 12.5, fill: '#e8dfc9', align: 'center', wordWrap: true, breakWords: true, wordWrapWidth: 424, lineHeight: 18 },
    });
    epilogue.anchor.set(0.5);
    epilogue.position.set(0, 12);

    const unlockNote = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 11.5, fontWeight: '600', fill: '#ffd778', letterSpacing: 0.6 },
    });
    unlockNote.anchor.set(0.5);
    unlockNote.position.set(0, 50);

    const btn = new PIXI.Container();
    btn.position.set(-88, 96);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    const btnBg = new PIXI.Graphics();
    btnBg.roundRect(-78, -22, 156, 44, 22)
      .fill({ color: 0x163d2d, alpha: 0.98 })
      .stroke({ width: 1.8, color: 0xf2d991, alpha: 0.95 });
    const btnTxt = new PIXI.Text({
      text: '再弈一局',
      style: { fontFamily: SERIF, fontSize: 16, fontWeight: '700', letterSpacing: 3, fill: '#fff3cf' },
    });
    btnTxt.anchor.set(0.5);
    btn.addChild(btnBg, btnTxt);
    btn.on('pointerover', () => btn.scale.set(1.06));
    btn.on('pointerout', () => btn.scale.set(1.0));
    btn.on('pointertap', () => {
      this.audio.unlock();
      this.startMatch(this.presetKey, { encounter: this.activeEncounter });
    });

    const mapBtn = new PIXI.Container();
    mapBtn.position.set(88, 96);
    mapBtn.eventMode = 'static';
    mapBtn.cursor = 'pointer';
    const mapBtnBg = new PIXI.Graphics();
    mapBtnBg.roundRect(-78, -22, 156, 44, 22)
      .fill({ color: 0x120e0b, alpha: 0.94 })
      .stroke({ width: 1.5, color: 0xd9b36c, alpha: 0.72 });
    const mapBtnTxt = new PIXI.Text({
      text: '返回星圖',
      style: { fontFamily: SERIF, fontSize: 16, fontWeight: '700', letterSpacing: 3, fill: '#f2d28a' },
    });
    mapBtnTxt.anchor.set(0.5);
    mapBtn.addChild(mapBtnBg, mapBtnTxt);
    mapBtn.on('pointerover', () => mapBtn.scale.set(1.06));
    mapBtn.on('pointerout', () => mapBtn.scale.set(1.0));
    mapBtn.on('pointertap', () => {
      this.audio.unlock();
      this.setMode('map');
    });

    crest.addChild(plate, title, score, epilogue, unlockNote, btn, mapBtn);
    group.addChild(veil, crest);
    return { group, veil, crest, plate, title, score, epilogue, unlockNote, btnBg, btnTxt, mapBtnBg, mapBtnTxt };
  }

  _bindDomControls() {
    const signal = this._domAbort.signal;
    document.querySelectorAll('.stage-mode-switch button').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.setMode(btn.dataset.mode);
      }, { signal });
    });

    document.querySelectorAll('.stage-deck-switch button').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const key = btn.dataset.preset;
        if (!PRESETS[key]) return;
        document.querySelectorAll('.stage-deck-switch button').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (this.deckSync && PRESETS[key].defaultMat) {
          this.applyPalette(PRESETS[key].defaultMat, { announce: true, sweep: true });
        }
        this.startMatch(key);
      }, { signal });
    });

    document.querySelectorAll('[data-binder-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.unlock();
        this.binderTab = tab.dataset.binderTab;
        this._renderMatBinder();
      }, { signal });
    });

    document.getElementById('stage-mat-trigger')?.addEventListener('click', () => {
      this.audio.unlock();
      this._toggleBinder();
    }, { signal });

    document.getElementById('mat-binder-close')?.addEventListener('click', () => {
      this._toggleBinder(false);
    }, { signal });

    const syncCheck = document.getElementById('mat-deck-sync');
    syncCheck?.addEventListener('change', () => {
      this.deckSync = Boolean(syncCheck.checked);
      if (this.deckSync && PRESETS[this.presetKey]?.defaultMat) {
        this.audio.unlock();
        this.applyPalette(PRESETS[this.presetKey].defaultMat, { announce: true, sweep: true });
      }
    }, { signal });

    document.getElementById('stage-rules')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.cardSnap();
      this.setRulesMode(this.rulesMode === 'lab' ? 'classic' : 'lab');
    }, { signal });

    document.getElementById('stage-locale')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.cardSnap();
      this.applyLocale(nextStageLocale(this.locale), { persist: true, announce: true });
    }, { signal });

    document.getElementById('stage-sandbox-reset')?.addEventListener('click', () => {
      this.audio.unlock();
      if (!window.confirm(t('stage.sandbox.resetConfirm', [], this.locale))) return;
      this.resetSandbox();
      this.audio.cardSnap();
      if (this.mode === 'battle') this.startMatch(this.presetKey);
    }, { signal });

    const soundBtn = document.getElementById('stage-sound');
    soundBtn?.addEventListener('click', () => {
      const next = !this.audio.enabled;
      this.audio.setEnabled(next);
      if (next) this.audio.unlock();
      this._commitSandbox(setSandboxSound(this.sandbox, next));
      this._syncComfortUi();
    }, { signal });

    document.getElementById('stage-comfort-trigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._toggleComfortPopover();
    }, { signal });

    document.addEventListener('pointerdown', (e) => {
      if (!this.comfortPopoverOpen) return;
      if (e.target?.closest?.('.stage-comfort-wrap')) return;
      this._toggleComfortPopover(false);
    }, { signal });

    document.getElementById('stage-motion')?.addEventListener('click', () => {
      const next = this.isReducedMotion() ? 'full' : 'calm';
      this.setMotionPreference(next);
    }, { signal });

    document.getElementById('stage-pace')?.addEventListener('click', () => {
      const next = this.isFastPace() ? 'normal' : 'fast';
      this.setPacePreference(next);
    }, { signal });

    document.getElementById('stage-skip')?.addEventListener('click', () => {
      this.skipSequence();
    }, { signal });

    document.getElementById('stage-rematch')?.addEventListener('click', () => {
      this.audio.unlock();
      if (this.mode === 'pack') this.packScene.prepareFreshPack();
      else this.startMatch(this.presetKey);
    }, { signal });
  }

  _bindGlobalEvents() {
    const stage = this.app.stage;
    stage.eventMode = 'static';
    stage.hitArea = this.app.screen;

    stage.on('pointermove', (e) => {
      const p = e.global;
      if (this.inspectOverlay?.group.visible && this.inspectOverlay.previewEntity) {
        const pv = this.inspectOverlay.previewEntity;
        const hw = Math.max(80, CARD_W * pv.scale * 0.65);
        const hh = Math.max(110, CARD_H * pv.scale * 0.65);
        pv.pointerTiltX = Math.max(-1, Math.min(1, (p.x - pv.x) / hw));
        pv.pointerTiltY = Math.max(-1, Math.min(1, (p.y - pv.y) / hh));
      }
      if (this.dragCard) {
        const dx = p.x - this.dragStartX;
        const dy = p.y - this.dragStartY;
        if (Math.hypot(dx, dy) > 8) this.dragMoved = true;
        this.dragCard.setTarget({ x: p.x, y: p.y, scale: this.layout.altarCardScale * 1.04, rot: 0, lift: 2.2 });
      }
    });

    const endDrag = () => {
      this.scrubbingPills = false;
      if (!this.dragCard) return;
      const entity = this.dragCard;
      this.dragCard = null;
      entity.dragging = false;
      entity.root.cursor = 'grab';

      if (this.phase !== 'planning') {
        this._syncCardTargets();
        return;
      }

      const altar = this.layout.playerAltar;
      const dist = Math.hypot(entity.x - altar.x, entity.y - altar.y);
      const flickedUp = entity.y < this.layout.h * 0.67;

      if (!this.dragMoved) {
        // Click toggle
        if (this.selectedCardId === entity.card.id) this._unselectCard();
        else this._selectCard(entity.card.id);
      } else if (dist < 175 || flickedUp) {
        this._selectCard(entity.card.id, true);
      } else if (this.selectedCardId === entity.card.id) {
        this._unselectCard();
      } else {
        this.audio.cardReturn();
        this._syncCardTargets();
      }
    };

    stage.on('pointerup', endDrag);
    stage.on('pointerupoutside', endDrag);

    // Wheel adjusts pills smoothly when a card is on the altar
    this._onWheel = (e) => {
      if (this._destroyed || this.phase !== 'planning' || !this.selectedCardId) return;
      e.preventDefault();
      this.audio.unlock();
      const delta = e.deltaY < 0 ? 1 : -1;
      this._setDraftPills(this.draftPills + delta);
    };
    this.app.canvas.addEventListener('wheel', this._onWheel, { passive: false });

    // Full desktop/Steam keyboard support
    this._onKeyDown = (e) => {
      if (this._destroyed) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (e.repeat) return;
        if (this.comfortPopoverOpen) this._toggleComfortPopover(false);
        else if (this.binderOpen) this._toggleBinder(false);
        else if (this.inspectedCard) this._closeInspect();
        else this.skipSequence();
        return;
      }
      const interactiveEl = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('button, a[href], input, select, textarea, [role="button"], [role="tab"]')
        : null;
      const interactiveTarget = Boolean(
        interactiveEl && !interactiveEl.closest('[aria-hidden="true"], [hidden]')
      );
      if ((e.key === 'Enter' || e.key === ' ') && interactiveTarget) return;
      if (e.key === 'm' || e.key === 'M') {
        this.audio.unlock();
        this._toggleBinder();
        return;
      }
      if (e.key === 'b' || e.key === 'B' || (this.mode !== 'map' && (e.key === 'd' || e.key === 'D'))) {
        this.audio.unlock();
        if (this.binderOpen && this.binderTab === 'deck') this._toggleBinder(false);
        else this._openDeckbuilder();
        return;
      }
      if (e.key === 'l' || e.key === 'L') {
        this.audio.unlock();
        if (STAGE_LOCALES.length < 2) return;
        this.applyLocale(nextStageLocale(this.locale), { persist: true, announce: true });
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        this.audio.unlock();
        this.setMode(this.mode === 'pack' ? 'battle' : 'pack');
        return;
      }
      if (e.key === 'w' || e.key === 'W') {
        this.audio.unlock();
        this.setMode(this.mode === 'map' ? 'battle' : 'map');
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        this.audio.unlock();
        if (this.mode === 'pack') this.packScene.prepareFreshPack();
        else if (this.mode === 'battle') this.startMatch(this.presetKey, { encounter: this.activeEncounter });
        return;
      }
      if (e.key === 'c' || e.key === 'C') {
        this.audio.unlock();
        const nextIdx = (PALETTE_ORDER.indexOf(this.paletteKey) + 1) % PALETTE_ORDER.length;
        this.audio.cardPickup();
        this.audio.pillPour(4);
        this.applyPalette(PALETTE_ORDER[nextIdx], { announce: true, sweep: true });
        return;
      }
      if (e.key === 'v' || e.key === 'V') {
        this.audio.unlock();
        this.audio.cardSnap();
        this.setRulesMode(this.rulesMode === 'lab' ? 'classic' : 'lab');
        return;
      }
      if (this.inspectedCard || this.binderOpen) return;
      if (this.mode === 'pack') {
        this.packScene.handleKey(e);
        return;
      }
      if (this.mode === 'map') {
        this.mapScene.handleKey(e);
        return;
      }
      if (this.phase === 'resolving' && (e.key === 'Enter' || e.key === ' ')) {
        if (e.repeat) return;
        e.preventDefault();
        this.skipSequence();
        return;
      }
      if (this.phase === 'finished' && (e.key === 'Enter' || e.key === ' ')) {
        if (e.repeat) return;
        e.preventDefault();
        this.startMatch(this.presetKey);
        return;
      }
      if (this.phase !== 'planning') return;

      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        const entity = this.playerCards[idx];
        if (entity && !entity.used) {
          this.audio.unlock();
          this._selectCard(entity.card.id);
        }
      } else if (e.key === '+' || e.key === '=' || e.key === ']' || e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        this.audio.unlock();
        this._setDraftPills(this.draftPills + 1);
      } else if (e.key === '-' || e.key === '_' || e.key === '[' || e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        this.audio.unlock();
        this._setDraftPills(this.draftPills - 1);
      } else if (e.key === 'f' || e.key === 'F') {
        this.audio.unlock();
        this._toggleFury();
      } else if ((e.key === 'Enter' || e.key === ' ') && this._canCommit()) {
        if (e.repeat) return;
        e.preventDefault();
        this.audio.unlock();
        this._commitPlayerMove();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  _drawTableGeometry() {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const cx = w / 2;
    const p = this.palette;

    this.spotlight.position.set(cx, h * 0.46);
    this.spotlight.width = Math.max(w * 1.35, 960);
    this.spotlight.height = Math.max(h * 1.35, 760);

    this.tableGrain.width = w;
    this.tableGrain.height = h;

    this.compassRing.position.set(cx, h * 0.47);
    this.compassRing.clear();
    const cr = Math.min(w, h) * 0.31;
    this.compassRing.circle(0, 0, cr).stroke({ width: 1.3, color: p.compassColor, alpha: p.compassAlpha });
    this.compassRing.circle(0, 0, cr * 0.86).stroke({ width: 1, color: p.compassColor, alpha: p.compassAlpha * 0.56 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r0 = cr * (i % 3 === 0 ? 0.89 : 0.95);
      this.compassRing.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
        .lineTo(Math.cos(a) * (cr + 5), Math.sin(a) * (cr + 5))
        .stroke({ width: i % 3 === 0 ? 1.8 : 1, color: p.compassColor, alpha: i % 3 === 0 ? p.compassAlpha * 1.65 : p.compassAlpha * 0.85 });
    }

    this.tableEtching.clear();
    this.tableEtching.moveTo(w * 0.08, h * 0.47).lineTo(w * 0.92, h * 0.47)
      .stroke({ width: 1, color: p.horizonColor, alpha: p.lightMode ? 0.2 : 0.1 });

    // Stitched collectible TCG playmat border & Ming-dynasty corner brackets
    const pad = w < 680 ? 6 : 16;
    const innerPad = pad + (w < 680 ? 5 : 8);
    const mw = Math.max(40, w - pad * 2);
    const mh = Math.max(40, h - pad * 2);
    const bc = p.matBorderColor || p.compassColor;
    const ba = p.matBorderAlpha || 0.28;
    const corner = w < 680 ? 18 : 30;

    this.matFrame.clear();
    // Ming-dynasty silk Lingbiao scroll mounting trim (綾裱絲邊) on Xuan-paper mat
    if (p.lightMode) {
      this.matFrame.roundRect(pad - 6, pad - 6, mw + 12, mh + 12, 22)
        .stroke({ width: 12, color: 0xc2b394, alpha: 0.42 });
    }
    this.matFrame.roundRect(pad, pad, mw, mh, 18)
      .stroke({ width: 1.5, color: bc, alpha: ba });
    this.matFrame.roundRect(innerPad, innerPad, mw - (innerPad - pad) * 2, mh - (innerPad - pad) * 2, 13)
      .stroke({ width: 1, color: bc, alpha: p.matTrimAlpha || 0.14 });
    // Ornate corner brackets (回紋)
    const x0 = innerPad, y0 = innerPad, x1 = w - innerPad, y1 = h - innerPad;
    this.matFrame
      .moveTo(x0, y0 + corner).lineTo(x0, y0).lineTo(x0 + corner, y0)
      .moveTo(x1 - corner, y0).lineTo(x1, y0).lineTo(x1, y0 + corner)
      .moveTo(x0, y1 - corner).lineTo(x0, y1).lineTo(x0 + corner, y1)
      .moveTo(x1 - corner, y1).lineTo(x1, y1).lineTo(x1, y1 - corner)
      .stroke({ width: 2.2, color: bc, alpha: Math.min(0.85, ba * 1.9) });
    // Subtle center-top & center-bottom traditional fret clasp (雲雷扣)
    if (w >= 760) {
      for (const cyEdge of [y0, y1]) {
        this.matFrame.moveTo(cx - 46, cyEdge).lineTo(cx - 12, cyEdge)
          .moveTo(cx + 12, cyEdge).lineTo(cx + 46, cyEdge)
          .stroke({ width: 2, color: bc, alpha: Math.min(0.7, ba * 1.5) });
        this.matFrame.poly([cx, cyEdge - 4, cx + 5, cyEdge, cx, cyEdge + 4, cx - 5, cyEdge])
          .fill({ color: bc, alpha: Math.min(0.75, ba * 1.65) });
      }
    }

    // Custom release-aligned woven mat motifs!
    this.matMotif.clear();
    const my = h * 0.47;
    if (p.motif === 'mountain-scroll') {
      // WX-01 Xuan-Paper Ink Scroll: soft Mi-Fu sumi-wash distant mountain range (米家雲山)
      this.matMotif
        .moveTo(x0, y1)
        .lineTo(x0, h * 0.78)
        .quadraticCurveTo(w * 0.14, h * 0.64, w * 0.26, h * 0.74)
        .quadraticCurveTo(w * 0.38, h * 0.60, w * 0.50, h * 0.72)
        .quadraticCurveTo(w * 0.66, h * 0.58, w * 0.79, h * 0.71)
        .quadraticCurveTo(w * 0.90, h * 0.65, x1, h * 0.76)
        .lineTo(x1, y1).closePath()
        .fill({ color: 0x6b563c, alpha: 0.085 });
      this.matMotif
        .moveTo(x0, y1)
        .lineTo(x0, h * 0.84)
        .quadraticCurveTo(w * 0.22, h * 0.74, w * 0.42, h * 0.83)
        .quadraticCurveTo(w * 0.68, h * 0.73, x1, h * 0.85)
        .lineTo(x1, y1).closePath()
        .fill({ color: 0x4a3926, alpha: 0.075 });
    } else if (p.motif === 'flame-crest') {
      // EVENT Fire Mountain: octagonal bronze brazier geometry & radiating flame petals
      const octR = cr * 1.14;
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const a1 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
        this.matMotif.moveTo(cx + Math.cos(a0) * octR, my + Math.sin(a0) * octR)
          .lineTo(cx + Math.cos(a1) * octR, my + Math.sin(a1) * octR);
      }
      this.matMotif.stroke({ width: 1.4, color: 0xf29f66, alpha: 0.22 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rx = cx + Math.cos(a) * (octR + 18);
        const ry = my + Math.sin(a) * (octR + 18);
        this.matMotif.circle(rx, ry, 3.2).fill({ color: 0xff7b4d, alpha: 0.34 });
      }
    } else if (p.motif === 'crescent-lantern') {
      // LZ-01 Moonlit Indigo: twin crescent moon arcs + subtle constellation threads
      const moonR = cr * 1.18;
      this.matMotif.arc(cx, my, moonR, -0.58, 0.58)
        .stroke({ width: 1.8, color: 0xa6ceff, alpha: 0.24 });
      this.matMotif.arc(cx, my, moonR, Math.PI - 0.58, Math.PI + 0.58)
        .stroke({ width: 1.8, color: 0xa6ceff, alpha: 0.24 });
      if (w >= 760) {
        const pts = [[x0 + 54, y0 + 120], [x0 + 96, y0 + 152], [x0 + 72, y0 + 196], [x1 - 58, y0 + 132], [x1 - 102, y0 + 174], [x1 - 74, y0 + 216]];
        this.matMotif.moveTo(pts[0][0], pts[0][1]).lineTo(pts[1][0], pts[1][1]).lineTo(pts[2][0], pts[2][1])
          .moveTo(pts[3][0], pts[3][1]).lineTo(pts[4][0], pts[4][1]).lineTo(pts[5][0], pts[5][1])
          .stroke({ width: 1, color: 0x9ec4ff, alpha: 0.2 });
        for (const [px, py] of pts) this.matMotif.circle(px, py, 2.5).fill({ color: 0xd9ecff, alpha: 0.42 });
      }
    } else if (p.motif === 'blossom-lattice') {
      // HL-01 Dream of the Red Chamber: Grand View Garden octagonal flower window lattice
      const latR = cr * 1.16;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const b = ((i + 3) / 8) * Math.PI * 2;
        this.matMotif.moveTo(cx + Math.cos(a) * latR, my + Math.sin(a) * latR)
          .lineTo(cx + Math.cos(b) * latR, my + Math.sin(b) * latR);
      }
      this.matMotif.stroke({ width: 1, color: 0xf2b8ca, alpha: 0.15 });
      // Subtle 5-petal plum blossom medallions in outer corners
      if (w >= 760) {
        for (const [bx, by] of [[x0 + 48, y1 - 48], [x1 - 48, y0 + 78]]) {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
            this.matMotif.circle(bx + Math.cos(a) * 8, by + Math.sin(a) * 8, 4.8)
              .fill({ color: 0xffb8ce, alpha: 0.18 });
          }
          this.matMotif.circle(bx, by, 3).fill({ color: 0xf7df94, alpha: 0.34 });
        }
      }
    } else {
      // CORE & LEGACY: subtle cardinal diamond compass points
      const dR = cr * 1.09;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const dx = cx + Math.cos(a) * dR;
        const dy = my + Math.sin(a) * dR;
        this.matMotif.poly([dx, dy - 5, dx + 5, dy, dx, dy + 5, dx - 5, dy])
          .fill({ color: bc, alpha: 0.32 });
      }
    }

    // Official Embossed Playmat Set Watermark & Authentic Stamped Cinnabar Scholar's Chop
    this.matStamp.text = `${p.setCode} · ${p.fullName} · ${p.craftLabel || ''}`;
    this.matStamp.style.fill = p.lightMode ? '#5c4226' : p.hudTitleFill;
    this.matStamp.position.set(x1 - 14, y1 - 10);
    this.matStamp.visible = w >= 680;

    if (this.matChop) {
      const glyph = p.chopGlyph || '萬象';
      this.matChop.texture = getChopTexture(glyph, Boolean(p.lightMode));
      this.matChop.width = glyph.length >= 2 ? 30 : 38;
      this.matChop.height = glyph.length >= 2 ? 48 : 38;
      this.matChop.position.set(x1 - 14, y1 - 28);
      this.matChop.alpha = p.lightMode ? 0.86 : 0.76;
      this.matChop.visible = w >= 760;
    }

    this.inspectOverlay.veil.clear();
    this.inspectOverlay.veil.rect(0, 0, w, h).fill({ color: p.veilColor, alpha: p.lightMode ? 0.58 : 0.78 });
    this.finishOverlay.veil.clear();
    this.finishOverlay.veil.rect(0, 0, w, h).fill({ color: p.veilColor, alpha: p.lightMode ? 0.44 : 0.64 });
  }

  _readSafeAreaInsets() {
    if (typeof window === 'undefined' || !document?.body) {
      return { top: 0, bottom: 0, left: 0, right: 0 };
    }
    if (!this._safeProbe) {
      const probe = document.createElement('div');
      probe.className = 'stage-safe-probe';
      probe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(probe);
      this._safeProbe = probe;
    }
    const cs = window.getComputedStyle(this._safeProbe);
    const px = (val) => {
      const n = Number.parseFloat(val);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    return {
      top: px(cs.paddingTop),
      bottom: px(cs.paddingBottom),
      left: px(cs.paddingLeft),
      right: px(cs.paddingRight),
    };
  }

  _relayout() {
    if (this._destroyed || !this.app?.renderer) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const safe = this._readSafeAreaInsets();
    const cx = w / 2;
    const cy = h / 2;
    const narrow = w < 860;
    const s = Math.max(0.62, Math.min(1.06, Math.min(w / 1280, h / 780)));

    this.vfx.resize(w, h);
    this.app.stage.hitArea = this.app.screen;
    this._drawTableGeometry();

    const altarY = narrow ? h * 0.48 : h * 0.46;
    const altarGap = narrow ? Math.min(w * 0.28, 114) : 148 * s;
    const altarCardScale = narrow ? Math.max(0.54, Math.min(0.68, w / 570)) : 0.98 * s;
    const playerHandScale = narrow ? Math.max(0.5, Math.min(0.64, w / 610)) : 0.88 * s;
    const enemyHandScale = narrow ? Math.max(0.35, Math.min(0.44, w / 820)) : 0.59 * s;
    const playerHandY = Math.min(narrow ? h * 0.865 : h * 0.835, h - safe.bottom - (narrow ? 76 : 84));
    const enemyHandY = Math.max(narrow ? h * 0.155 : h * 0.135, safe.top + (narrow ? 88 : 80));

    this.layout = {
      w, h, cx, cy, narrow, s, safe,
      altarCardScale,
      playerHandScale,
      enemyHandScale,
      playerAltar: { x: cx - altarGap, y: altarY },
      opponentAltar: { x: cx + altarGap, y: altarY },
      gong: { x: cx, y: altarY },
      playerHandY,
      enemyHandY,
    };

    // Position altars, gong, badges, HUD
    this.playerAltar.group.position.set(this.layout.playerAltar.x, altarY);
    this.playerAltar.group.scale.set(altarCardScale);
    this.opponentAltar.group.position.set(this.layout.opponentAltar.x, altarY);
    this.opponentAltar.group.scale.set(altarCardScale);

    this.gong.group.position.set(cx, altarY);
    this.gong.group.scale.set(narrow ? 0.72 : s);

    const badgeOffsetY = (CARD_H * altarCardScale) * 0.5 + (narrow ? 28 : 32);
    this.playerAtkBadge.group.position.set(this.layout.playerAltar.x, altarY - badgeOffsetY);
    this.playerAtkBadge.group.scale.set(narrow ? 0.74 : s);
    this.opponentAtkBadge.group.position.set(this.layout.opponentAltar.x, altarY - badgeOffsetY);
    this.opponentAtkBadge.group.scale.set(narrow ? 0.74 : s);

    if (narrow) {
      this.playerLifeOrb.group.position.set(44, h * 0.27);
      this.playerLifeOrb.group.scale.set(0.58);
      this.opponentLifeOrb.group.position.set(w - 44, h * 0.27);
      this.opponentLifeOrb.group.scale.set(0.58);
      this.roundCrest.group.position.set(cx, h * 0.26);
      this.roundCrest.group.scale.set(0.66);
      this.enemyPillCrest.group.position.set(cx, h * 0.318);
      this.enemyPillCrest.group.scale.set(0.55);
      this.pillTray.group.position.set(cx - 78, h * 0.682);
      this.pillTray.group.scale.set(0.75);
      this.furySeal.group.position.set(cx + 88, h * 0.682);
      this.furySeal.group.scale.set(0.73);
    } else {
      const leftX = Math.max(114, Math.min(w * 0.145, cx - altarGap - CARD_W * altarCardScale * 0.5 - 120 * s));
      const rightX = Math.min(w - 114, Math.max(w * 0.855, cx + altarGap + CARD_W * altarCardScale * 0.5 + 120 * s));
      this.playerLifeOrb.group.position.set(leftX, altarY - 118 * s);
      this.playerLifeOrb.group.scale.set(0.95 * s);
      this.pillTray.group.position.set(leftX, altarY + 6 * s);
      this.pillTray.group.scale.set(0.96 * s);
      this.furySeal.group.position.set(leftX, altarY + 104 * s);
      this.furySeal.group.scale.set(0.94 * s);

      this.opponentLifeOrb.group.position.set(rightX, altarY - 96 * s);
      this.opponentLifeOrb.group.scale.set(0.95 * s);
      this.enemyPillCrest.group.position.set(rightX, altarY + 2 * s);
      this.enemyPillCrest.group.scale.set(0.92 * s);
      this.roundCrest.group.position.set(rightX, altarY + 78 * s);
      this.roundCrest.group.scale.set(0.92 * s);
    }

    // Overlays position
    this.inspectOverlay.panel.position.set(narrow ? cx - 150 : cx + 38, narrow ? cy + 88 : cy);
    this.inspectOverlay.panel.scale.set(narrow ? 0.85 : Math.min(1, s * 1.05));
    this.finishOverlay.crest.position.set(cx, cy);
    this.finishOverlay.crest.scale.set(narrow ? 0.82 : 1);

    this._syncCardTargets();
    if (this.packScene) this.packScene.relayout();
    if (this.mapScene) this.mapScene.relayout();
  }

  async startMatch(presetKey = 'westward', { encounter = null } = {}) {
    const seq = ++this.roundSeq;
    this.presetKey = PRESETS[presetKey] ? presetKey : 'westward';
    this.activeEncounter = encounter;
    const preset = PRESETS[this.presetKey];

    this.phase = 'boot';
    this.selectedCardId = null;
    this.draftPills = 0;
    this.draftFury = false;
    this.aiCommittedMove = null;
    this.dragCard = null;
    this.hoveredCard = null;
    this._closeInspect();
    this.finishOverlay.group.visible = false;
    this.mysteryGroup.visible = false;
    this._holdingFinalBadges = false;
    this.playerAtkBadge.group.visible = false;
    this.opponentAtkBadge.group.visible = false;

    // Destroy previous round cards cleanly
    for (const c of [...this.playerCards, ...this.opponentCards]) {
      c.root.destroy({ children: true });
    }
    this.playerCards = [];
    this.opponentCards = [];
    this.cardByKey.clear();

    const playerDeck = this.presetKey === 'custom' ? this._getCustomDeckIds() : preset.playerDeck;
    const playerPrints = this.presetKey === 'custom' ? this._getOwnedPrintMap() : preset.playerPrints;
    const oppDeck = encounter ? encounter.opponentDeck : preset.opponentDeck;
    const oppName = encounter ? encounter.opponentName : preset.opponentTitle;
    const oppPrints = encounter ? (encounter.opponentPrints || {}) : preset.opponentPrints;

    // Create genuine deterministic match via engine.mjs
    this.state = createMatch({
      deckIds: playerDeck,
      opponentDeckIds: oppDeck,
      opponentName: oppName,
      mode: 'practice',
    });

    // Classic rules are engine.mjs as it is (Decision 19 (a)). The opt-in lab ruleset
    // (漸丹·五選四) is applied here on the Stage only; engine.mjs is unchanged.
    const rulesCfg = this._getRulesConfig();
    applyRuleset(this.state, rulesCfg, { playerDeck, opponentDeck: oppDeck });

    this.displayedPlayerHp = this.state.player.hp;
    this.displayedOpponentHp = this.state.opponent.hp;
    this.audio.setTension(false);

    // Preload all WebP textures for both hands before spawning cards
    const printsToLoad = [
      ...this.state.player.hand.map((id) => getPrintForCard(id, this.preferredPrints[id] || playerPrints[id])),
      ...this.state.opponent.hand.map((id) => getPrintForCard(id, oppPrints[id])),
    ];
    await preloadPrintTextures(printsToLoad);
    if (this._destroyed || seq !== this.roundSeq) return;

    // Spawn player hand
    this.state.player.hand.forEach((id, slot) => {
      const card = getBattleCard(this.state, 'player', id);
      const entity = new CardEntity({
        card,
        printId: this.preferredPrints[id] || playerPrints[id],
        side: 'player',
        slot,
        hasBonus: hasFactionBonus(this.state, 'player', id),
        sleeve: this.sleeve,
      });
      entity.pillColor = this.palette.pillActiveFill;
      // Deal flying in from right-hand deck corner!
      entity.setTarget({ x: this.layout.w + 120, y: this.layout.playerHandY + 40, scale: 0.4, rot: 0.35, lift: 1 });
      entity.snapToTarget();
      this._wireCardPointer(entity);
      this.cardLayer.addChild(entity.root);
      this.playerCards.push(entity);
      this.cardByKey.set(`player:${id}`, entity);
    });

    // Spawn opponent hand
    this.state.opponent.hand.forEach((id, slot) => {
      const card = getBattleCard(this.state, 'opponent', id);
      const entity = new CardEntity({
        card,
        printId: oppPrints[id],
        side: 'opponent',
        slot,
        hasBonus: hasFactionBonus(this.state, 'opponent', id),
        sleeve: this.sleeve,
      });
      entity.pillColor = this.palette.pillActiveFill;
      entity.setTarget({ x: -120, y: this.layout.enemyHandY - 40, scale: 0.35, rot: -0.35, lift: 0.5 });
      entity.snapToTarget();
      this._wireCardPointer(entity);
      this.cardLayer.addChild(entity.root);
      this.opponentCards.push(entity);
      this.cardByKey.set(`opponent:${id}`, entity);
    });

    this._redrawLifeOrb(this.playerLifeOrb, this.state.player.hp);
    this._redrawLifeOrb(this.opponentLifeOrb, this.state.opponent.hp);
    this.enemyPillCrest.val.text = `${this.state.opponent.pills} 丹`;

    this._syncCardTargets();
    if (this.isFastOrReduced()) {
      for (const c of [...this.playerCards, ...this.opponentCards]) c.snapToTarget();
    }
    await this._beatWait(340, seq);
    if (this._destroyed || seq !== this.roundSeq) return;

    this._beginRound(seq);
  }

  _wireCardPointer(entity) {
    entity.root.on('pointerenter', () => {
      if (this.dragCard || this.inspectedCard) return;
      entity.hovered = true;
      this.hoveredCard = entity;
      if (entity.side === 'player' && !entity.used && this.phase === 'planning') {
        this.audio.cardHover();
      }
      this._syncCardTargets();
    });

    entity.root.on('pointerleave', () => {
      entity.hovered = false;
      entity.pointerTiltX = 0;
      entity.pointerTiltY = 0;
      if (this.hoveredCard === entity) this.hoveredCard = null;
      if (!entity.dragging) this._syncCardTargets();
    });

    entity.root.on('pointermove', (e) => {
      if (!entity.hovered || entity.dragging) return;
      const local = entity.root.toLocal(e.global);
      entity.pointerTiltX = Math.max(-1, Math.min(1, local.x / (CARD_W * 0.5)));
      entity.pointerTiltY = Math.max(-1, Math.min(1, local.y / (CARD_H * 0.5)));
    });

    entity.root.on('rightclick', (e) => {
      e.stopPropagation();
      this._openInspect(entity);
    });

    entity.root.on('pointerdown', (e) => {
      if (e.button === 2) return; // right-click handled above
      e.stopPropagation();
      this.audio.unlock();
      this._dimWhisper();

      if (entity.side === 'opponent') {
        this._openInspect(entity);
        return;
      }
      if (entity.used || this.phase !== 'planning') {
        this._openInspect(entity);
        return;
      }

      this.dragCard = entity;
      this.dragStartX = e.global.x;
      this.dragStartY = e.global.y;
      this.dragMoved = false;
      entity.dragging = true;
      entity.root.cursor = 'grabbing';
      entity.root.zIndex = 600;
      this.audio.cardPickup();
    });
  }

  async _beginRound(seq) {
    if (this._destroyed || seq !== this.roundSeq || !this.state || this.state.status !== 'playing') return;
    this.phase = 'planning';
    this._skipRequested = false;
    this._syncSkipButton();
    this.selectedCardId = null;
    this.draftPills = 0;
    this.draftFury = false;
    this.aiCommittedMove = null;
    if (!this._holdingFinalBadges) {
      this.playerAtkBadge.group.visible = false;
      this.opponentAtkBadge.group.visible = false;
    }
    this.mysteryGroup.visible = false;

    for (const c of [...this.playerCards, ...this.opponentCards]) {
      c.selected = false;
      c.announced = false;
      c.setFury(false);
      c.setPills(0);
      c.setSuppressed(false);
    }

    const r = this.state.round;
    const playerLeads = this.state.initiative === 'player';
    this.roundCrest.roundTxt.text = `第 ${r} / ${RULES.rounds} 局`;
    this.roundCrest.initTxt.text = playerLeads ? '我方先手 · 請落子' : '敵方先手 · 觀陣應戰';
    this.roundCrest.initTxt.style.fill = playerLeads ? this.palette.pillTextFill : this.palette.enemyPillTitle;

    this.playerAltar.sub.text = '拖曳或點擊手牌';
    this.opponentAltar.sub.text = playerLeads ? '待君先落子' : '敵將登場…';

    this._updatePillTrayVisuals();
    this._updateFuryVisuals();
    this._updateGongState();
    this._syncCardTargets();

    const rulesCfg = this._getRulesConfig();
    const roundSub = r === 1 && rulesCfg.experimental
      ? `${playerLeads ? '我方先手' : '敵方先手'} · 實驗規則 · 漸丹 6+2 · 五選四`
      : (playerLeads ? '我方先手' : '敵方先手');
    this.vfx.floatingStamp(this.layout.cx, this.layout.cy - 18, `第 ${r} 回合`, {
      color: '#f5dd9d',
      strokeColor: '#07130d',
      size: 40,
      subtext: roundSub,
      duration: r === 1 && rulesCfg.experimental ? 1.35 : 1.05,
      rise: 24,
    });

    // If opponent leads, AI commits fairly upfront and sweeps its card onto the right altar
    if (!playerLeads) {
      const expectedRound = this.state.round;
      await this._beatWait(360, seq);
      if (
        this._destroyed
        || seq !== this.roundSeq
        || this.phase !== 'planning'
        || !this.state
        || this.state.status !== 'playing'
        || this.state.round !== expectedRound
        || this.state.initiative !== 'opponent'
        || this.aiCommittedMove
      ) return;
      this.aiCommittedMove = chooseAIMove(this.state, Math.random, null);
      this._updateGongState();
      const enemyEntity = this.cardByKey.get(`opponent:${this.aiCommittedMove.cardId}`);
      if (enemyEntity) {
        enemyEntity.announced = true;
        this.audio.enemyAnnounce();
        this._syncCardTargets();
        this.vfx.shockwave(this.layout.opponentAltar.x, this.layout.opponentAltar.y, {
          color: 0xe38a71,
          maxRadius: 118,
          lineWidth: 2.5,
          duration: 0.44,
        });
        this.mysteryGroup.visible = true;
        if (!this._holdingFinalBadges) {
          this.opponentAtkBadge.group.visible = true;
          this.opponentAtkBadge.value.text = '?';
          this.opponentAtkBadge.tag.text = '仙丹暗置';
        }
        this.opponentAltar.sub.text = '';
        this._announce(`第 ${r} 回合，對手先手亮出 ${enemyEntity.card.name}。`);
      }
    } else {
      this._announce(`第 ${r} 回合，我方先手，請選一張戰卡落子。`);
    }
  }

  _selectCard(cardId, withSlam = false) {
    if (this.phase !== 'planning') return;
    const entity = this.cardByKey.get(`player:${cardId}`);
    if (!entity || entity.used) return;
    this._dimWhisper();
    if (this._holdingFinalBadges) {
      this._holdingFinalBadges = false;
      if (this.aiCommittedMove) {
        this.opponentAtkBadge.group.visible = true;
        this.opponentAtkBadge.value.text = '?';
        this.opponentAtkBadge.tag.text = '仙丹暗置';
        this.opponentAtkBadge.popScale = 1;
      } else {
        this.opponentAtkBadge.group.visible = false;
      }
    }

    for (const c of this.playerCards) {
      c.selected = c.card.id === cardId;
      if (!c.selected) {
        c.setPills(0);
        c.setFury(false);
      }
    }
    this.selectedCardId = cardId;
    entity.setPills(this.draftPills);
    entity.setFury(this.draftFury);
    this.playerAltar.sub.text = '';

    this.audio.cardSnap();
    this.vfx.shockwave(this.layout.playerAltar.x, this.layout.playerAltar.y, {
      color: 0xf0d58c,
      maxRadius: withSlam ? 132 : 98,
      lineWidth: withSlam ? 3 : 2,
      duration: 0.36,
    });
    if (withSlam) {
      this.vfx.burst(this.layout.playerAltar.x, this.layout.playerAltar.y + 42, {
        count: 10,
        colors: [0xf5dc96, 0x8ef2c5],
        speedMin: 55,
        speedMax: 165,
        sizeMin: 5,
        sizeMax: 11,
        lifeMin: 0.25,
        lifeMax: 0.45,
        gravity: 80,
      });
    }

    this._refreshPreviewAttack();
    this._updatePillTrayVisuals();
    this._updateFuryVisuals();
    this._updateGongState();
    this._syncCardTargets();
    this._announce(`已落子 ${entity.card.name}，可注丹或點擊中央落子開戰。`);
  }

  _unselectCard() {
    if (this.phase !== 'planning' || !this.selectedCardId) return;
    const prev = this.cardByKey.get(`player:${this.selectedCardId}`);
    if (prev) {
      prev.selected = false;
      prev.setPills(0);
      prev.setFury(false);
    }
    this.selectedCardId = null;
    this.draftPills = 0;
    this.draftFury = false;
    this.playerAtkBadge.group.visible = false;
    this.playerAltar.sub.text = '拖曳或點擊手牌';
    this.audio.cardReturn();
    this._updatePillTrayVisuals();
    this._updateFuryVisuals();
    this._updateGongState();
    this._syncCardTargets();
  }

  _setDraftPills(nextValue) {
    if (this.phase !== 'planning' || !this.state) return;
    // If player pours pills before choosing a card, auto-lift the first ready card onto altar!
    if (!this.selectedCardId) {
      const firstReady = this.playerCards.find((c) => !c.used);
      if (!firstReady) return;
      this._selectCard(firstReady.card.id);
    }
    const maxPills = Math.max(0, this.state.player.pills - (this.draftFury ? RULES.furyCost : 0));
    const clamped = Math.max(0, Math.min(maxPills, nextValue | 0));
    if (clamped === this.draftPills) return;

    const prev = this.draftPills;
    this.draftPills = clamped;
    const cardEntity = this.cardByKey.get(`player:${this.selectedCardId}`);

    if (clamped > prev) {
      this.audio.pillPour(clamped);
      // Launch physical glowing jade beads from the tray straight into the card!
      const bead = this.pillTray.beads[Math.min(11, clamped - 1)];
      const from = bead ? bead.container.getGlobalPosition() : this.pillTray.group.position;
      const to = this.layout.playerAltar;
      this.vfx.flyOrb(from.x, from.y, to.x, to.y, {
        color: this.palette.pillActiveFill,
        size: 13,
        duration: 0.24,
        arc: -48,
        onArrive: () => {
          if (cardEntity) cardEntity.setPills(this.draftPills);
          this.vfx.burst(to.x, to.y, {
            count: 6,
            colors: [this.palette.pillActiveFill, 0xffffff],
            speedMin: 40,
            speedMax: 120,
            sizeMin: 5,
            sizeMax: 10,
            lifeMin: 0.18,
            lifeMax: 0.32,
            gravity: 0,
          });
        },
      });
    } else {
      this.audio.pillRemove(clamped);
      if (cardEntity) cardEntity.setPills(this.draftPills);
    }

    this._refreshPreviewAttack();
    this._updatePillTrayVisuals();
    this._updateFuryVisuals();
  }

  _canToggleFury() {
    return this.phase === 'planning' && this.state && this.state.player.pills >= RULES.furyCost;
  }

  _toggleFury() {
    if (!this._canToggleFury()) return;
    if (!this.selectedCardId) {
      const firstReady = this.playerCards.find((c) => !c.used);
      if (!firstReady) return;
      this._selectCard(firstReady.card.id);
    }
    this.draftFury = !this.draftFury;
    const maxPills = Math.max(0, this.state.player.pills - (this.draftFury ? RULES.furyCost : 0));
    if (this.draftPills > maxPills) this.draftPills = maxPills;

    const cardEntity = this.cardByKey.get(`player:${this.selectedCardId}`);
    if (cardEntity) {
      cardEntity.setFury(this.draftFury);
      cardEntity.setPills(this.draftPills);
    }
    this.audio.furyIgnite(this.draftFury);

    if (this.draftFury) {
      const altar = this.layout.playerAltar;
      this.triggerShake(8, 0, 1);
      this.vfx.shockwave(altar.x, altar.y, { color: 0xff5a36, maxRadius: 155, lineWidth: 4, duration: 0.42 });
      this.vfx.burst(altar.x, altar.y, {
        count: 24,
        colors: [0xff5a36, 0xffc66d, 0xffffff],
        speedMin: 90,
        speedMax: 290,
        sizeMin: 6,
        sizeMax: 15,
        lifeMin: 0.28,
        lifeMax: 0.56,
        gravity: -40,
      });
      this.vfx.floatingStamp(altar.x, altar.y - 36, '怒擊破封', {
        color: '#ff8a5c',
        strokeColor: '#260804',
        size: 26,
        subtext: '傷害 +2',
        duration: 0.85,
        rise: 28,
      });
    }

    this._refreshPreviewAttack();
    this._updatePillTrayVisuals();
    this._updateFuryVisuals();
  }

  _refreshPreviewAttack() {
    if (!this.selectedCardId || !this.state) {
      this.playerAtkBadge.group.visible = false;
      return;
    }
    const preview = previewMove(this.state, 'player', {
      cardId: this.selectedCardId,
      pills: this.draftPills,
      fury: this.draftFury,
    });
    this.playerAtkBadge.group.visible = true;
    this.targetPlayerAtk = preview.attack;
    this.displayedPlayerAtk = preview.attack;
    this.playerAtkBadge.value.text = String(preview.attack);
    this.playerAtkBadge.tag.text = preview.bonusActive ? '✧ 同族共鳴' : `${preview.power}力 × ${1 + this.draftPills}`;
    this.playerAtkBadge.popScale = 1.24;
  }

  _canCommit() {
    if (this.phase !== 'planning' || !this.selectedCardId || !this.state) return false;
    if (this.state.initiative === 'opponent' && !this.aiCommittedMove) return false;
    return true;
  }

  _updateGongState() {
    const p = this.palette;
    const ready = this._canCommit();
    this.gong.group.cursor = ready ? 'pointer' : 'default';
    this.gong.ring.clear();
    if (ready) {
      this.gong.ring.circle(0, 0, 36).fill({ color: p.gongReadyFill, alpha: 0.96 })
        .stroke({ width: 2.6, color: p.gongReadyBorder, alpha: 0.98 });
      this.gong.text.text = t('stage.hud.gongReady', [], this.locale);
      this.gong.text.style.fontSize = this.locale === 'en' ? 14 : 18;
      this.gong.text.style.fill = p.gongReadyText;
      this.gong.sub.text = t('stage.hud.gongSub', [], this.locale);
    } else {
      this.gong.ring.circle(0, 0, 32).fill({ color: p.gongIdleFill, alpha: 0.92 })
        .stroke({ width: 1.8, color: p.gongIdleBorder, alpha: p.lightMode ? 0.65 : 0.45 });
      this.gong.text.text = '弈';
      this.gong.text.style.fontSize = 22;
      this.gong.text.style.fill = p.hudTitleFill;
      this.gong.sub.text = '';
    }
  }

  async _commitPlayerMove() {
    if (!this._canCommit()) return;
    const seq = this.roundSeq;
    this.phase = 'resolving';
    this._skipRequested = false;
    this._holdingFinalBadges = false;
    this._syncSkipButton();
    this._dimWhisper();
    this._updateGongState();
    this._updatePillTrayVisuals();
    this._updateFuryVisuals();

    const playerMove = { cardId: this.selectedCardId, pills: this.draftPills, fury: this.draftFury };
    // Fair AI response if player led this round (AI sees ONLY playerMove.cardId)
    const opponentMove = this.aiCommittedMove || chooseAIMove(this.state, Math.random, playerMove.cardId);

    const playerCard = this.cardByKey.get(`player:${playerMove.cardId}`);
    const enemyCard = this.cardByKey.get(`opponent:${opponentMove.cardId}`);

    // If player led, dramatically sweep the opponent's counter-card onto the Right Altar first!
    if (!this.aiCommittedMove && enemyCard) {
      enemyCard.announced = true;
      this.opponentAltar.sub.text = '';
      this.audio.enemyAnnounce();
      this._syncCardTargets();
      this.vfx.shockwave(this.layout.opponentAltar.x, this.layout.opponentAltar.y, {
        color: 0xe38a71,
        maxRadius: 118,
        lineWidth: 2.5,
        duration: 0.38,
      });
      await this._beatWait(340, seq);
      if (seq !== this.roundSeq) return;
    }

    // Resolve round authoritatively via engine.mjs
    const prevState = this.state;
    const nextState = resolveRound(prevState, playerMove, opponentMove);
    const result = nextState.lastResult;
    this.state = nextState;

    const pAltar = this.layout.playerAltar;
    const oAltar = this.layout.opponentAltar;

    // ── BEAT 1: UNVEIL (shatter mystery mist, reveal enemy pills & Fury, flash abilities) ──
    this.mysteryGroup.visible = false;
    this.audio.unveil();
    this.vfx.burst(oAltar.x, oAltar.y, {
      count: 16,
      colors: [0xc7aef5, 0xf2d991, 0xffffff],
      speedMin: 70,
      speedMax: 230,
      sizeMin: 5,
      sizeMax: 12,
      lifeMin: 0.28,
      lifeMax: 0.48,
      gravity: 20,
    });

    if (enemyCard) {
      enemyCard.setPills(result.opponent.pills);
      enemyCard.setFury(result.opponent.fury);
    }
    this.enemyPillCrest.val.text = `${nextState.opponent.pills} 丹`;

    if (result.opponent.fury) {
      this.audio.furyIgnite(true);
      this.vfx.shockwave(oAltar.x, oAltar.y, { color: 0xff5a36, maxRadius: 145, lineWidth: 3.5, duration: 0.42 });
      this.vfx.floatingStamp(oAltar.x, oAltar.y - 34, '敵方怒擊', {
        color: '#ff8261',
        size: 24,
        subtext: `${result.opponent.pills} 丹 ＋ 怒擊`,
        duration: 0.85,
        rise: 24,
      });
    } else if (result.opponent.pills > 0) {
      this.vfx.floatingStamp(oAltar.x, oAltar.y - 30, `暗置 ${result.opponent.pills} 丹`, {
        color: '#e0c9ff',
        size: 22,
        duration: 0.8,
        rise: 22,
      });
    }

    // Ability suppression check (照心 / 破妄 / 定符)
    if (!result.player.abilityActive || !result.opponent.abilityActive) {
      await this._beatWait(180, seq);
      if (seq !== this.roundSeq) return;
      this.audio.abilityCancel();
      if (!result.player.abilityActive && playerCard) {
        playerCard.setSuppressed(true);
        this.vfx.floatingStamp(pAltar.x, pAltar.y + 38, '技能封鎖', { color: '#ff7d6b', size: 22, duration: 0.9, rise: 18 });
      }
      if (!result.opponent.abilityActive && enemyCard) {
        enemyCard.setSuppressed(true);
        this.vfx.floatingStamp(oAltar.x, oAltar.y + 38, '技能封鎖', { color: '#8ef5c8', size: 22, duration: 0.9, rise: 18 });
      }
    }

    await this._beatWait(420, seq);
    if (seq !== this.roundSeq) return;

    // ── BEAT 2: POWER SURGE (braided clash arcs & live attack totals count up!) ──
    this.audio.powerSurge();
    this.playerAtkBadge.group.visible = true;
    this.opponentAtkBadge.group.visible = true;
    this.targetPlayerAtk = result.attacks.player;
    this.targetOpponentAtk = result.attacks.opponent;
    const immediateTotals = this._skipRequested || this.isFastOrReduced();
    if (immediateTotals) {
      this.displayedPlayerAtk = result.attacks.player;
      this.displayedOpponentAtk = result.attacks.opponent;
      this.playerAtkBadge.value.text = String(result.attacks.player);
      this.opponentAtkBadge.value.text = String(result.attacks.opponent);
    }
    this.playerAtkBadge.tag.text = result.player.bonusActive ? '✧ 同族共鳴' : `${result.player.pills} 丹`;
    this.opponentAtkBadge.tag.text = result.opponent.bonusActive ? '✧ 同族共鳴' : `${result.opponent.pills} 丹`;
    this.playerAtkBadge.popScale = (immediateTotals || this.isReducedMotion()) ? 1 : 1.26;
    this.opponentAtkBadge.popScale = (immediateTotals || this.isReducedMotion()) ? 1 : 1.26;

    this.vfx.clashArc(pAltar.x + 56, pAltar.y, oAltar.x - 56, oAltar.y, { color: this.palette.clashArcColor, duration: 0.52 });

    if (result.tieReason) {
      const tieMsg = result.tieReason === 'stars' ? '同攻 · 星少者勝' : '同攻 · 先手勝';
      this.vfx.floatingStamp(this.layout.cx, this.layout.gong.y - 68, tieMsg, {
        color: '#ffe59c',
        size: 21,
        duration: 1.05,
        rise: 20,
      });
    }

    await this._beatWait(500, seq);
    if (seq !== this.roundSeq) return;

    // ── BEAT 3: ANTICIPATION → LUNGE → IMPACT (calm & immediate under reduced motion / fast / skip) ──
    const playerWon = result.winner === 'player';
    const winnerCard = playerWon ? playerCard : enemyCard;
    const loserCard = playerWon ? enemyCard : playerCard;
    const winPos = playerWon ? pAltar : oAltar;
    const losePos = playerWon ? oAltar : pAltar;
    const dir = playerWon ? 1 : -1;

    if (!this._skipRequested && !this.isFastOrReduced() && !this.isReducedMotion()) {
      // Anticipation pullback
      if (winnerCard) {
        winnerCard.root.zIndex = 500;
        winnerCard.springStiffness = 380;
        winnerCard.springDamping = 24;
        winnerCard.setTarget({
          x: winPos.x - dir * 32,
          y: winPos.y + 8,
          scale: this.layout.altarCardScale * 1.12,
          rot: -dir * 0.14,
          lift: 1.8,
        });
      }
      await this._beatWait(140, seq);
      if (seq !== this.roundSeq) return;

      // Lunge straight into opponent!
      if (!this._skipRequested && !this.isFastOrReduced() && winnerCard) {
        winnerCard.springStiffness = 620;
        winnerCard.springDamping = 26;
        winnerCard.setTarget({
          x: losePos.x - dir * 24,
          y: losePos.y,
          scale: this.layout.altarCardScale * 1.16,
          rot: dir * 0.16,
          lift: 2.3,
        });
      }
      await this._beatWait(110, seq);
      if (seq !== this.roundSeq) return;
    }

    // IMPACT MOMENT!!
    const impactX = (winPos.x + losePos.x) * 0.5 + dir * 48;
    const impactY = losePos.y;
    this.triggerHitstop(0.068); // 68ms physical freeze-frame (suppressed under reduced motion)
    this.triggerShake(Math.min(26, 10 + result.damage * 2.2), dir, 0.25);
    this.audio.clashImpact(result.damage, playerWon);

    // Explosion of ink splatter, gold leaf, crimson sparks & shockwave (suppressed under reduced motion)
    this.vfx.shockwave(impactX, impactY, {
      color: playerWon ? 0xf7e194 : 0xff5a3c,
      maxRadius: 190 + result.damage * 14,
      lineWidth: 5,
      duration: 0.46,
    });
    this.vfx.inkSplatter(impactX, impactY, 16 + result.damage * 2);
    this.vfx.burst(impactX, impactY, {
      count: 26 + result.damage * 3,
      colors: playerWon ? [0xf8e29b, 0xff8c52, 0xffffff] : [0xff5238, 0xffb36b, 0xffffff],
      speedMin: 120,
      speedMax: 440,
      sizeMin: 7,
      sizeMax: 20,
      lifeMin: 0.34,
      lifeMax: 0.72,
      gravity: 210,
    });

    // Loser card recoil + Life Orb crimson crack flash (suppressed under reduced motion)
    if (loserCard && !this.isReducedMotion() && !this._skipRequested) {
      loserCard.springStiffness = 280;
      loserCard.setTarget({
        x: losePos.x + dir * 34,
        y: losePos.y + 12,
        scale: this.layout.altarCardScale * 0.92,
        rot: dir * 0.18,
        lift: 0.4,
      });
    }

    const hurtOrb = playerWon ? this.opponentLifeOrb : this.playerLifeOrb;
    hurtOrb.flash.alpha = this.isReducedMotion() ? 0 : 0.92;
    this.vfx.floatingStamp(losePos.x, losePos.y - 26, `−${result.damage}`, {
      color: '#ff5c42',
      strokeColor: '#1f0503',
      size: Math.min(72, 48 + result.damage * 3),
      subtext: playerWon ? '我方勝出' : '承受傷害',
      duration: 1.25,
      rise: 54,
    });

    this._announce(
      `第 ${result.round} 回合：${result.cards.player.name} 攻擊 ${result.attacks.player} 對 ${result.cards.opponent.name} 攻擊 ${result.attacks.opponent}，${playerWon ? '你贏得本回合' : '對手贏得本回合'}，造成 ${result.damage} 點傷害。`
    );

    await this._beatWait(340, seq);
    if (seq !== this.roundSeq) return;

    // Return winner card back to altar cleanly
    if (winnerCard) {
      winnerCard.springStiffness = 220;
      winnerCard.springDamping = 21;
      winnerCard.setTarget({ x: winPos.x, y: winPos.y, scale: this.layout.altarCardScale, rot: 0, lift: 0.6 });
    }
    if (loserCard) {
      loserCard.springStiffness = 220;
      loserCard.setTarget({ x: losePos.x, y: losePos.y, scale: this.layout.altarCardScale, rot: 0, lift: 0.2 });
    }

    // ── BEAT 4: AFTERMATH (Heal on Win / Refund Pills on Loss!) ──
    const winCardInfo = result[result.winner];
    const loseSide = playerWon ? 'opponent' : 'player';
    const loseCardInfo = result[loseSide];
    let hadAftermath = false;

    if (winCardInfo.abilityActive && winCardInfo.card.ability.type === 'healOnWin') {
      const gained = nextState[result.winner].hp - Math.max(0, prevState[result.winner].hp);
      if (gained > 0) {
        hadAftermath = true;
        this.audio.healChime();
        const orbPos = (playerWon ? this.playerLifeOrb : this.opponentLifeOrb).group.position;
        this.vfx.flyOrb(winPos.x, winPos.y, orbPos.x, orbPos.y, { color: 0x6ef2b4, size: 15, duration: 0.36 });
        this.vfx.floatingStamp(orbPos.x, orbPos.y - 36, `+${gained} 生命`, { color: '#79f2be', size: 28, duration: 1.1, rise: 32 });
      }
    }

    if (loseCardInfo.abilityActive && loseCardInfo.card.ability.type === 'refundOnLoss') {
      const refunded = nextState[loseSide].pills - (prevState[loseSide].pills - loseCardInfo.cost);
      if (refunded > 0) {
        hadAftermath = true;
        this.audio.refundChime();
        const dest = loseSide === 'player' ? this.pillTray.group.position : this.enemyPillCrest.group.position;
        this.vfx.flyOrb(losePos.x, losePos.y, dest.x, dest.y, { color: 0x8ef7d0, size: 14, duration: 0.36 });
        this.vfx.floatingStamp(dest.x, dest.y - 36, `+${refunded} 仙丹`, { color: '#9cf5d2', size: 24, duration: 1.05, rise: 28 });
      }
    }

    this.enemyPillCrest.val.text = `${nextState.opponent.pills} 丹`;
    this._updatePillTrayVisuals();
    this.audio.setTension(nextState.status === 'playing' && (nextState.player.hp <= 4 || nextState.opponent.hp <= 4));

    await this._beatWait(hadAftermath ? 560 : 380, seq);
    if (seq !== this.roundSeq) return;

    // ── BEAT 5: DISCARD SPENT CARDS & ADVANCE ROUND OR FINISH ──
    if (playerCard) {
      playerCard.selected = false;
      playerCard.setPills(0);
      playerCard.setFury(false);
      playerCard.setUsed(true);
    }
    if (enemyCard) {
      enemyCard.announced = false;
      enemyCard.setPills(0);
      enemyCard.setFury(false);
      enemyCard.setUsed(true);
    }
    this.selectedCardId = null;
    this.draftPills = 0;
    this.draftFury = false;
    this.aiCommittedMove = null;
    if (this._skipRequested || this.isFastOrReduced()) {
      this._holdingFinalBadges = true;
      this.targetPlayerAtk = result.attacks.player;
      this.targetOpponentAtk = result.attacks.opponent;
      this.displayedPlayerAtk = result.attacks.player;
      this.displayedOpponentAtk = result.attacks.opponent;
      this.playerAtkBadge.group.visible = true;
      this.opponentAtkBadge.group.visible = true;
      this.playerAtkBadge.value.text = String(result.attacks.player);
      this.opponentAtkBadge.value.text = String(result.attacks.opponent);
      this.playerAtkBadge.popScale = 1;
      this.opponentAtkBadge.popScale = 1;
    } else {
      this._holdingFinalBadges = false;
      this.playerAtkBadge.group.visible = false;
      this.opponentAtkBadge.group.visible = false;
    }
    this._syncCardTargets();

    await this._beatWait(420, seq);
    if (seq !== this.roundSeq) return;

    if (nextState.status === 'finished') {
      this._showFinish(nextState);
    } else {
      const rulesCfg = this._getRulesConfig();
      if (rulesCfg.dripPills > 0) {
        const startPlayerPills = nextState.player.pills;
        const pGain = Math.min(RULES.pills, startPlayerPills + rulesCfg.dripPills) - startPlayerPills;
        const oGain = Math.min(RULES.pills, nextState.opponent.pills + rulesCfg.dripPills) - nextState.opponent.pills;
        if (pGain > 0 || oGain > 0) {
          const cx = this.layout.cx;
          const cy = this.layout.gong.y;
          const pDest = this.pillTray.group.position;
          const oDest = this.enemyPillCrest.group.position;
          const en = this.locale === 'en';
          const finalPlayerPills = startPlayerPills + pGain;
          const finalOppPills = nextState.opponent.pills + oGain;
          nextState.opponent.pills = finalOppPills;

          if (this._skipRequested || this.isFastOrReduced()) {
            nextState.player.pills = finalPlayerPills;
            this.audio.pillRampPop(0);
            this._updatePillTrayVisuals();
          } else {
            // Staggered Clash Royale-style Elixir-Pop orb flight & elastic tray bounce!
            for (let k = 0; k < pGain; k++) {
              const stepNum = k;
              this.vfx.flyOrb(cx - 12 + k * 24, cy, pDest.x, pDest.y, {
                color: this.palette.pillActiveFill,
                size: 14,
                duration: 0.30 + k * 0.14,
                arc: -48 - k * 18,
                onArrive: () => {
                  if (seq !== this.roundSeq) return;
                  nextState.player.pills = Math.min(finalPlayerPills, nextState.player.pills + 1);
                  this.audio.pillRampPop(stepNum);
                  if (!this.isReducedMotion()) this.pillTrayPulse = 1;
                  this.vfx.shockwave(pDest.x, pDest.y, {
                    color: this.palette.pillActiveFill,
                    maxRadius: 56 + stepNum * 14,
                    lineWidth: 2.6,
                    duration: 0.34,
                  });
                  this.vfx.burst(pDest.x, pDest.y, {
                    count: 8,
                    colors: [this.palette.pillActiveFill, 0xffe9a6, 0xffffff],
                    speedMin: 40,
                    speedMax: 140,
                    sizeMin: 4,
                    sizeMax: 9,
                    lifeMin: 0.22,
                    lifeMax: 0.44,
                    gravity: 60,
                  });
                  this._updatePillTrayVisuals();
                },
              });
            }
            for (let k = 0; k < oGain; k++) {
              this.vfx.flyOrb(cx - 10 + k * 20, cy, oDest.x, oDest.y, {
                color: 0xf2c272,
                size: 12,
                duration: 0.30 + k * 0.14,
                arc: -36 - k * 12,
              });
            }
          }
          this.vfx.floatingStamp(cx, cy - 58, en ? `+${rulesCfg.dripPills} Pills` : `+${rulesCfg.dripPills} 仙丹`, {
            color: this.palette.lightMode ? '#7a4a12' : '#fce39c',
            strokeColor: this.palette.lightMode ? '#f6eedc' : '#09120d',
            size: 30,
            subtext: en
              ? `Pill Ramp · You ${finalPlayerPills} / Foe ${finalOppPills}`
              : `漸丹補氣 · 我方 ${finalPlayerPills} 丹 / 對手 ${finalOppPills} 丹`,
            duration: 0.82,
            rise: 30,
          });
          this.enemyPillCrest.val.text = en ? `${finalOppPills} Pills` : `${finalOppPills} 丹`;
          await this._beatWait(820, seq);
          if (seq !== this.roundSeq) return;
          nextState.player.pills = finalPlayerPills;
          this._updatePillTrayVisuals();
        }
      }
      this._beginRound(seq);
    }
  }

  _showFinish(state) {
    this.phase = 'finished';
    this._skipRequested = false;
    this._syncSkipButton();
    this.audio.matchEnd(state.winner);
    const p = this.palette;
    const title = state.winner === 'player'
      ? t('stage.hud.win', [], this.locale)
      : (state.winner === 'opponent' ? t('stage.hud.lose', [], this.locale) : t('stage.hud.draw', [], this.locale));
    const color = p.lightMode
      ? (state.winner === 'player' ? '#9e5410' : (state.winner === 'opponent' ? '#a6261a' : '#3a2b1d'))
      : (state.winner === 'player' ? '#fbe6a2' : (state.winner === 'opponent' ? '#f2937e' : '#d6e6dc'));
    this.finishOverlay.title.text = title;
    this.finishOverlay.title.style.fill = color;
    this.finishOverlay.title.style.dropShadow.alpha = p.lightMode ? 0.12 : 0.9;
    this.finishOverlay.score.text = `我方生命 ${state.player.hp}  ·  對手生命 ${state.opponent.hp}`;

    // Practice results stay in the Stage sandbox (Decision 2 (a)): Stage coins, atlas clears
    // and Stage-only cosmetics. The journey's coins, XP, stats and clears are never touched.
    const enc = this.activeEncounter;
    const result = recordPractice(this.sandbox, { winner: state.winner, encounter: enc });
    this._commitSandbox(result.state);
    const gain = result.coins;
    let rewardLine = '';
    if (state.winner === 'player') {
      const unlockedParts = [];
      if (result.unlocked.mat) unlockedParts.push(`「${STAGE_PALETTES[result.unlocked.mat].shortTitle}」弈席`);
      if (result.unlocked.sleeve) unlockedParts.push(`「${CARD_SLEEVES[result.unlocked.sleeve].name}」卡背`);
      rewardLine = unlockedParts.length
        ? `★ 弈境解鎖 ${unlockedParts.join(' ＋ ')} · ＋${gain} 弈境靈錢（只留在弈境）`
        : `弈境練習 ＋${gain} 弈境靈錢（只留在弈境）`;
    } else {
      rewardLine = enc
        ? `「${enc.title}」尚未破關 · 弈境練習 ＋${gain} 弈境靈錢（只留在弈境）`
        : `弈境練習 ＋${gain} 弈境靈錢（只留在弈境）`;
    }
    this.finishOverlay.epilogue.text = state.winner === 'player' && this.activeEncounter?.epilogue
      ? this.activeEncounter.epilogue
      : (this.activeEncounter ? `${this.activeEncounter.sourceRef} · ${this.activeEncounter.title}` : '');
    this.finishOverlay.unlockNote.text = rewardLine;
    this.finishOverlay.group.visible = true;
    this.finishOverlay.crest.scale.set(this.isReducedMotion() ? (this.layout.narrow ? 0.82 : 1) : 0.6);

    if (state.winner === 'player') {
      this.vfx.shockwave(this.layout.cx, this.layout.cy, { color: 0xf7e199, maxRadius: 320, lineWidth: 5, duration: 0.72 });
      this.vfx.burst(this.layout.cx, this.layout.cy, {
        count: 42,
        colors: [0xf7e199, 0x7ef2c2, 0xffffff],
        speedMin: 110,
        speedMax: 420,
        sizeMin: 7,
        sizeMax: 18,
        lifeMin: 0.6,
        lifeMax: 1.2,
        gravity: 90,
      });
    }
    this._announce(`對局結束：${title.replace(/\s+/g, '')}，我方生命 ${state.player.hp}，對手生命 ${state.opponent.hp}。`);
  }

  _openInspect(entity) {
    this.inspectedCard = entity;
    const ov = this.inspectOverlay;
    if (ov.previewEntity) {
      ov.previewEntity.root.destroy({ children: true });
      ov.previewEntity = null;
    }
    const preview = new CardEntity({
      card: entity.card,
      printId: entity.print.id,
      side: entity.side,
      slot: entity.slot,
      hasBonus: entity.hasBonus,
    });
    preview.inspecting = true;
    const px = this.layout.narrow ? this.layout.cx : this.layout.cx - 132;
    const py = this.layout.narrow ? this.layout.cy - 108 : this.layout.cy;
    const pScale = this.layout.narrow ? 1.02 : Math.min(1.56, this.layout.s * 1.54);
    preview.setTarget({ x: px, y: py, scale: pScale * 0.78, rot: 0, lift: 1.5 });
    preview.snapToTarget();
    preview.setTarget({ x: px, y: py, scale: pScale, rot: 0, lift: 1.6 });
    ov.group.addChild(preview.root);
    ov.previewEntity = preview;

    const treat = PRINT_TREATMENTS[entity.treatment] || PRINT_TREATMENTS.base;
    ov.name.text = entity.card.name;
    ov.meta.text = `${entity.faction.icon} ${entity.faction.name}  ·  ${'✦'.repeat(entity.card.stars)}  ·  ${treat.name} ${treat.code}`;
    ov.skillTitle.text = entity.card.ability.label;
    ov.skillBody.text = entity.card.ability.description;
    ov.bonusBody.text = entity.hasBonus
      ? `✧ 同族共鳴生效：${entity.faction.bonus.label}`
      : `同族共鳴（需手牌 2 張同族）：${entity.faction.bonus.label}`;
    ov.lore.text = `「${entity.card.lore}」`;
    ov.group.visible = true;
    this.audio.cardPickup();
  }

  _closeInspect() {
    this.inspectedCard = null;
    if (this.inspectOverlay) {
      this.inspectOverlay.group.visible = false;
      if (this.inspectOverlay.previewEntity) {
        this.inspectOverlay.previewEntity.root.destroy({ children: true });
        this.inspectOverlay.previewEntity = null;
      }
    }
  }

  _syncCardTargets() {
    if (!this.layout.w) return;
    const { cx, narrow, playerHandY, enemyHandY, playerHandScale, enemyHandScale, altarCardScale, playerAltar, opponentAltar } = this.layout;

    // 1. Player fanned hand (supports 4-card Classic & 5-card v0.7 hands smoothly!)
    const hoverIdx = this.playerCards.findIndex((c) => c.hovered && !c.selected && !c.used);
    const pCount = Math.max(1, this.playerCards.length);
    const pMid = (pCount - 1) / 2;
    const pFive = pCount >= 5;
    const pBaseScale = playerHandScale * (pFive && narrow ? 0.93 : 1);
    const pStep = narrow
      ? (pFive ? Math.min((this.layout.w - 110) / Math.max(1, pCount - 1), 68) : Math.min(this.layout.w * 0.215, 86))
      : (pFive ? Math.min(156 * this.layout.s, (this.layout.w - 180) / pCount, 160) : Math.min(176 * this.layout.s, 178));
    this.playerCards.forEach((c, i) => {
      if (c.dragging) return;
      if (c.selected) {
        c.setTarget({ x: playerAltar.x, y: playerAltar.y, scale: altarCardScale, rot: 0, lift: 0.75 });
        c.root.zIndex = 240;
        return;
      }
      const offset = i - pMid;
      let spreadPush = 0;
      if (hoverIdx !== -1 && hoverIdx !== i) {
        spreadPush = (i < hoverIdx ? -1 : 1) * (narrow ? (pFive ? 8 : 10) : (pFive ? 18 : 22));
      }
      const isHover = hoverIdx === i && this.phase === 'planning';
      const x = cx + offset * pStep + spreadPush;
      const arcY = Math.abs(offset) * Math.abs(offset) * (narrow ? (pFive ? 4.2 : 6) : (pFive ? 7.2 : 9));
      const y = playerHandY + arcY - (isHover ? (narrow ? 28 : 44) : 0) + (c.used ? 22 : 0);
      const rot = isHover ? 0 : offset * (pFive ? 0.044 : 0.055);
      const scale = isHover ? pBaseScale * 1.15 : pBaseScale * (c.used ? 0.86 : 1);
      c.setTarget({ x, y, scale, rot, lift: isHover ? 1.45 : (c.used ? 0 : 0.25) });
      c.root.zIndex = isHover ? 320 : 100 + i;
    });

    // 2. Opponent hand along top edge
    const eCount = Math.max(1, this.opponentCards.length);
    const eMid = (eCount - 1) / 2;
    const eFive = eCount >= 5;
    const eStep = narrow
      ? (eFive ? Math.min((this.layout.w - 92) / Math.max(1, eCount - 1), 66) : Math.min(this.layout.w * 0.21, 86))
      : (eFive ? Math.min(112 * this.layout.s, (this.layout.w - 260) / eCount) : 122 * this.layout.s);
    this.opponentCards.forEach((c, i) => {
      if (c.announced) {
        c.setTarget({ x: opponentAltar.x, y: opponentAltar.y, scale: altarCardScale, rot: 0, lift: 0.65 });
        c.root.zIndex = 230;
        return;
      }
      const offset = i - eMid;
      const x = cx + offset * eStep;
      const arcY = -Math.abs(offset) * Math.abs(offset) * (eFive ? 3.2 : 4);
      const y = enemyHandY + arcY - (c.used ? 12 : 0);
      const rot = -offset * (eFive ? 0.032 : 0.04);
      c.setTarget({ x, y, scale: enemyHandScale * (c.used ? 0.88 : 1), rot, lift: 0.15 });
      c.root.zIndex = 60 + i;
    });
  }

  _tick(dt) {
    if (this._destroyed || !this.world || this.world.destroyed) return;
    this.time += dt;
    const reduced = this.isReducedMotion();
    if (this.vfx.reducedMotion !== reduced) this.vfx.setReducedMotion(reduced);

    // 1. Hitstop freeze frame for crunchy combat impact (never under reduced motion)
    if (reduced) {
      this.hitstop = 0;
    } else if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }

    // 2. Directional decaying screenshake (never under reduced motion)
    if (reduced) {
      this.shakeMag = 0;
      if (this.world.x !== 0 || this.world.y !== 0) this.world.position.set(0, 0);
    } else if (this.shakeMag > 0.15) {
      const ang = Math.random() * Math.PI * 2;
      const biasX = this.shakeDirX * this.shakeMag * 0.45;
      const biasY = this.shakeDirY * this.shakeMag * 0.45;
      this.world.position.set(
        biasX + Math.cos(ang) * this.shakeMag * 0.65,
        biasY + Math.sin(ang) * this.shakeMag * 0.65,
      );
      this.shakeMag *= Math.exp(-15 * dt);
    } else if (this.world.x !== 0 || this.world.y !== 0) {
      this.shakeMag = 0;
      this.world.position.set(0, 0);
    }

    // 3. Slow hypnotic rotation of etched compass ring (still under reduced motion)
    if (!reduced) this.compassRing.rotation += dt * 0.032;

    // 4. Magnetic Altar glow while dragging a card near it
    let altarGlow = 0;
    if (this.dragCard && this.layout.playerAltar) {
      const d = Math.hypot(this.dragCard.x - this.layout.playerAltar.x, this.dragCard.y - this.layout.playerAltar.y);
      altarGlow = d < 220 ? 0.85 : (reduced ? 0.32 : 0.32 + Math.sin(this.time * 6) * 0.12);
    } else if (this.phase === 'planning' && !this.selectedCardId) {
      altarGlow = reduced ? 0.14 : 0.14 + Math.sin(this.time * 2.4) * 0.08;
    }
    this.playerAltar.glow.alpha = reduced
      ? altarGlow
      : this.playerAltar.glow.alpha + (altarGlow - this.playerAltar.glow.alpha) * (1 - Math.exp(-10 * dt));

    // 5. Commit Gong gentle breathing pulse when ready (steady under reduced motion)
    if (this._canCommit()) {
      this.gong.halo.alpha = reduced ? 0.48 : 0.48 + Math.sin(this.time * 4.4) * 0.22;
      this.gong.halo.scale.set(reduced ? 1 : 1 + Math.sin(this.time * 4.4) * 0.08);
    } else {
      this.gong.halo.alpha = reduced ? 0 : this.gong.halo.alpha * Math.exp(-8 * dt);
    }

    // 5b. Elastic pop-rebound on the player Pill Tray when +2 Pills land!
    if (reduced) {
      this.pillTrayPulse = 0;
      if (this.pillTray?.group && this.pillTray.group.scale.x !== 1) this.pillTray.group.scale.set(1);
    } else if (this.pillTrayPulse > 0.005 && this.pillTray?.group) {
      this.pillTrayPulse *= Math.exp(-9.5 * dt);
      const bump = 1 + Math.sin(this.pillTrayPulse * Math.PI) * 0.14;
      this.pillTray.group.scale.set(bump);
    } else if (this.pillTray?.group && this.pillTray.group.scale.x !== 1) {
      this.pillTrayPulse = 0;
      this.pillTray.group.scale.set(1);
    }

    // 6. Enemy hidden-pill orbiting "?" mist orbs (static perimeter under reduced motion)
    if (this.mysteryGroup.visible && this.layout.opponentAltar) {
      const ox = this.layout.opponentAltar.x;
      const oy = this.layout.opponentAltar.y;
      const rx = CARD_W * this.layout.altarCardScale * 0.58;
      const ry = CARD_H * this.layout.altarCardScale * 0.52;
      this.mysteryOrbs.forEach((orb, i) => {
        const a = (reduced ? 0 : this.time * 1.15) + (i / this.mysteryOrbs.length) * Math.PI * 2;
        orb.position.set(ox + Math.cos(a) * rx, oy + Math.sin(a) * ry);
        orb.alpha = reduced ? 0.78 : 0.72 + Math.sin(this.time * 3.2 + i) * 0.22;
      });
    }

    // 7. Life orb drain & flash decay (instant HP settle & zero flash under reduced motion)
    if (this.state) {
      const rate = reduced ? 1 : 1 - Math.exp(-8 * dt);
      if (Math.abs(this.displayedPlayerHp - this.state.player.hp) > 0.02) {
        this.displayedPlayerHp += (this.state.player.hp - this.displayedPlayerHp) * rate;
        this._redrawLifeOrb(this.playerLifeOrb, this.displayedPlayerHp);
      }
      if (Math.abs(this.displayedOpponentHp - this.state.opponent.hp) > 0.02) {
        this.displayedOpponentHp += (this.state.opponent.hp - this.displayedOpponentHp) * rate;
        this._redrawLifeOrb(this.opponentLifeOrb, this.displayedOpponentHp);
      }
    }
    if (reduced) {
      this.playerLifeOrb.flash.alpha = 0;
      this.opponentLifeOrb.flash.alpha = 0;
    } else {
      if (this.playerLifeOrb.flash.alpha > 0.01) this.playerLifeOrb.flash.alpha *= Math.exp(-7 * dt);
      if (this.opponentLifeOrb.flash.alpha > 0.01) this.opponentLifeOrb.flash.alpha *= Math.exp(-7 * dt);
    }

    // 8. Live Attack number roll & spring pop (snapped & static under reduced motion or held final totals)
    const staticBadge = reduced || this._holdingFinalBadges;
    const atkRate = staticBadge ? 1 : 1 - Math.exp(-14 * dt);
    if (this.playerAtkBadge.group.visible) {
      if (Math.abs(this.displayedPlayerAtk - this.targetPlayerAtk) > 0.2) {
        this.displayedPlayerAtk += (this.targetPlayerAtk - this.displayedPlayerAtk) * atkRate;
        this.playerAtkBadge.value.text = String(Math.round(this.displayedPlayerAtk));
      }
      this.playerAtkBadge.popScale = staticBadge ? 1 : this.playerAtkBadge.popScale + (1 - this.playerAtkBadge.popScale) * atkRate;
      const bs = (this.layout.narrow ? 0.74 : this.layout.s) * this.playerAtkBadge.popScale;
      this.playerAtkBadge.group.scale.set(bs);
    }
    if (this.opponentAtkBadge.group.visible && this.opponentAtkBadge.value.text !== '?') {
      if (Math.abs(this.displayedOpponentAtk - this.targetOpponentAtk) > 0.2) {
        this.displayedOpponentAtk += (this.targetOpponentAtk - this.displayedOpponentAtk) * atkRate;
        this.opponentAtkBadge.value.text = String(Math.round(this.displayedOpponentAtk));
      }
      this.opponentAtkBadge.popScale = staticBadge ? 1 : this.opponentAtkBadge.popScale + (1 - this.opponentAtkBadge.popScale) * atkRate;
      const bs = (this.layout.narrow ? 0.74 : this.layout.s) * this.opponentAtkBadge.popScale;
      this.opponentAtkBadge.group.scale.set(bs);
    }

    // 9. Update finish crest entrance spring
    if (this.finishOverlay.group.visible) {
      const targetS = this.layout.narrow ? 0.82 : 1;
      const ns = reduced
        ? targetS
        : this.finishOverlay.crest.scale.x + (targetS - this.finishOverlay.crest.scale.x) * (1 - Math.exp(-10 * dt));
      this.finishOverlay.crest.scale.set(ns);
    }

    // 10. Update active scene (World Map / Pack Opening / Battle) + inspect preview + VFX
    if (this.mode === 'pack') {
      this.packScene.update(dt, this.time);
    } else if (this.mode === 'map') {
      this.mapScene.update(dt, this.time);
    } else {
      for (const c of this.playerCards) c.update(dt, this.time, { reducedMotion: reduced });
      for (const c of this.opponentCards) c.update(dt, this.time, { reducedMotion: reduced });
    }
    if (this.inspectOverlay.previewEntity) {
      this.inspectOverlay.previewEntity.update(dt, this.time, { reducedMotion: reduced });
    }
    this.vfx.update(dt, this.time);
  }
}

new MythsealStage().boot().catch((err) => {
  console.error('Mythseal Stage boot failed:', err);
});
