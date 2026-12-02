/**
 * Mythseal 60fps PixiJS Interactive Ink-Scroll World Map (九州星圖).
 * Displays Mythseal's painted world-map.webp with drifting mist, glowing route nodes,
 * parabolic hopping jade pawn, diegetic boss scroll card, and camera-dive battle transitions.
 */
import * as PIXI from './vendor/pixi.min.mjs';
import { getCard } from '../engine.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { CAMPAIGN_NODES } from '../campaign-content.mjs';
import { FIRE_MOUNTAIN } from '../activity-content.mjs';
import { STAGE_PALETTES, CARD_SLEEVES } from './palettes.mjs';
import { preloadPrintTextures, getPrintTexture } from './card-entity.mjs';

const SERIF = '"Songti TC", "Noto Serif TC", "STSong", Georgia, serif';
const SANS = '"PingFang TC", "Noto Sans TC", -apple-system, sans-serif';

const MAP_ART_URL = new URL('../assets/derived/display/world-map.webp', import.meta.url).href;

// Canonical encounters mapped across the painted ink-scroll world map
export const MAP_ENCOUNTERS = [
  {
    id: 'ferry-mist',
    title: '忘川初渡',
    subtitle: '序幕 · 渡影試燈',
    setCode: 'CORE',
    x: 0.15,
    y: 0.62,
    bossId: 'duying',
    bossPrintId: 'legacy/duying',
    opponentName: '無岸舟人 · 渡影',
    opponentDeck: ['duying', 'qingxiao', 'yaoheng', 'cuixian', 'yunya', 'yanxin', 'shuangli', 'cangjiao'],
    opponentPrints: {},
    lore: '沒有岸的河上，孤燈輕晃。先在玄漆古席上試一局四回合仙丹之弈。',
    tactic: '初試仙丹倍率與同族共鳴；留意渡影的減力效果。',
    matKey: 'obsidian',
    sleeveKey: 'ming-gold',
    rewardCoins: 120,
    presetFallback: 'starter',
  },
  {
    id: 'changan-echo',
    title: '長安夜札',
    subtitle: 'WX-01 · 續卷一',
    setCode: 'WX-01',
    x: 0.30,
    y: 0.39,
    bossId: 'tangsanzang',
    bossPrintId: 'wx01-001-laa1',
    opponentName: CAMPAIGN_NODES[0].enemyName,
    opponentDeck: [...CAMPAIGN_NODES[0].opponentDeck],
    opponentPrints: { tangsanzang: 'wx01-001-laa1', bailong: 'wx01-002-aa1', bajie: 'wx01-013-aa1' },
    lore: CAMPAIGN_NODES[0].description,
    tactic: CAMPAIGN_NODES[0].tactic,
    matKey: 'scroll',
    sleeveKey: 'westward-scroll',
    rewardCoins: 150,
    presetFallback: 'westward',
  },
  {
    id: 'white-bone',
    title: '白骨三相',
    subtitle: 'LZ-01 映照 · 續卷三',
    setCode: 'LZ-01',
    x: 0.47,
    y: 0.59,
    bossId: 'baigu',
    bossPrintId: 'wx01-009-laa1',
    opponentName: CAMPAIGN_NODES[23].enemyName,
    opponentDeck: [...CAMPAIGN_NODES[23].opponentDeck],
    opponentPrints: { baigu: 'wx01-009-laa1', liuer: 'wx01-012-ink1', tieshan: 'wx01-010-aa1' },
    lore: CAMPAIGN_NODES[23].description,
    tactic: CAMPAIGN_NODES[23].tactic,
    matKey: 'indigo',
    sleeveKey: 'liaozhai-moon',
    rewardCoins: 180,
    presetFallback: 'westward',
  },
  {
    id: 'fire-mountain',
    title: '火焰山赤嶺',
    subtitle: '限時試煉 · 牛魔守關',
    setCode: 'EVENT',
    x: 0.62,
    y: 0.35,
    bossId: 'niumowang',
    bossPrintId: 'wx01-015-laa1',
    opponentName: '赤嶺牛魔王',
    opponentDeck: [...FIRE_MOUNTAIN.stages[2].opponentDeck],
    opponentPrints: { niumowang: 'wx01-015-laa1', bajie: 'wx01-013-aa1', bailong: 'wx01-002-aa1' },
    lore: FIRE_MOUNTAIN.stages[2].description,
    tactic: FIRE_MOUNTAIN.stages[2].tactic,
    matKey: 'vermilion',
    sleeveKey: 'fire-phoenix',
    rewardCoins: 240,
    presetFallback: 'westward',
  },
  {
    id: 'grand-garden',
    title: '大觀花夢',
    subtitle: 'HL-01 映照 · 千古群英',
    setCode: 'HL-01',
    x: 0.74,
    y: 0.62,
    bossId: 'lindaiyu',
    bossPrintId: 'legacy/lindaiyu',
    opponentName: '瀟湘聽雨 · 林黛玉',
    opponentDeck: ['lindaiyu', 'wangxifeng', 'diaochan', 'zhugeliang', 'huangdi', 'guanyu', 'wusong', 'kongzi'],
    opponentPrints: {},
    lore: '絳珠海棠落花成雪，紅樓群芳與千古名士同席對弈。',
    tactic: '減傷、回籌與空城減攻交織，善用高星重擊與怒擊破防。',
    matKey: 'brocade',
    sleeveKey: 'honglou-petal',
    rewardCoins: 200,
    presetFallback: 'classics',
  },
  {
    id: 'heaven-peak',
    title: '萬聲歸卷',
    subtitle: 'WX-01 終章 · 雷音空席',
    setCode: 'FINALE',
    x: 0.85,
    y: 0.29,
    bossId: 'wukong',
    bossPrintId: 'wx01-005-tr1',
    opponentName: CAMPAIGN_NODES[47].enemyName,
    opponentDeck: [...CAMPAIGN_NODES[47].opponentDeck],
    opponentPrints: { wukong: 'wx01-005-tr1', liuer: 'wx01-012-ink1', guanyin: 'wx01-003-aa1', baigu: 'wx01-009-laa1' },
    lore: CAMPAIGN_NODES[47].description,
    tactic: CAMPAIGN_NODES[47].tactic,
    matKey: 'scroll',
    sleeveKey: 'westward-scroll',
    rewardCoins: 300,
    presetFallback: 'westward',
  },
];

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
    this.loaded = false;
    this.diving = false;
    this.diveAge = 0;
    this.diveTarget = null;
    this.selectedIndex = 0;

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
  }

  _buildLayers() {
    // 1. Painted world map sprite + subtle atmospheric dark vignette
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

    // 2. Curved ink-gold journey road + node markers + carved pawn
    this.roadGraphic = new PIXI.Graphics();
    this.mapInner.addChild(this.roadGraphic);

    this.nodesLayer = new PIXI.Container();
    this.mapInner.addChild(this.nodesLayer);

    // Build all 6 interactive encounter nodes
    MAP_ENCOUNTERS.forEach((enc, idx) => {
      const group = new PIXI.Container();
      group.eventMode = 'static';
      group.cursor = 'pointer';

      const halo = new PIXI.Graphics();
      halo.circle(0, 0, 28).fill({ color: 0xf7d882, alpha: 0.24 });
      halo.blendMode = 'add';

      const ring = new PIXI.Graphics();
      const clearedTick = new PIXI.Text({
        text: '✓',
        style: { fontFamily: SERIF, fontSize: 13, fontWeight: '800', fill: '#120d08' },
      });
      clearedTick.anchor.set(0.5);
      clearedTick.visible = false;

      const badge = new PIXI.Graphics();
      const label = new PIXI.Text({
        text: enc.title,
        style: {
          fontFamily: SERIF,
          fontSize: 13.5,
          fontWeight: '700',
          letterSpacing: 1.5,
          fill: '#fbf1d8',
          dropShadow: { color: 0x000000, blur: 5, distance: 1, alpha: 0.9 },
        },
      });
      label.anchor.set(0.5, 0);
      label.position.set(0, 24);

      const tag = new PIXI.Text({
        text: enc.setCode,
        style: { fontFamily: SANS, fontSize: 8.5, fontWeight: '700', letterSpacing: 1, fill: '#f2d080' },
      });
      tag.anchor.set(0.5, 1);
      tag.position.set(0, -23);

      group.addChild(halo, ring, clearedTick, badge, label, tag);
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

    // Carved Jade-and-Gold Traveler Pawn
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

    // 4. Header Title & Coin Counter + Diegetic Encounter Scroll Card (HUD layer, does not zoom on dive)
    this.uiLayer = new PIXI.Container();
    this.root.addChild(this.uiLayer);

    this.headerTitle = new PIXI.Text({
      text: '九州星圖 · 弈境征途',
      style: { fontFamily: SERIF, fontSize: 22, fontWeight: '700', letterSpacing: 5, fill: '#f7e0a0', dropShadow: { color: 0x000000, blur: 8, distance: 2, alpha: 0.85 } },
    });
    this.headerTitle.anchor.set(0.5);
    this.uiLayer.addChild(this.headerTitle);

    this.headerSub = new PIXI.Text({
      text: '點選星點移動行棋 · 擊破強敵可永久解鎖該境典藏弈席與卡背',
      style: { fontFamily: SANS, fontSize: 11.5, letterSpacing: 1, fill: '#d6c6a0' },
    });
    this.headerSub.anchor.set(0.5);
    this.uiLayer.addChild(this.headerSub);

    this._buildEncounterCard();

    // Pointer parallax listener
    this.stage.app.stage.on('pointermove', (e) => {
      if (!this.active || this.diving || !this.stage.layout.w) return;
      const nx = (e.global.x / this.stage.layout.w - 0.5) * 2;
      const ny = (e.global.y / this.stage.layout.h - 0.5) * 2;
      this.pointerOffsetX = -nx * 10;
      this.pointerOffsetY = -ny * 7;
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
    this.bossMask.circle(-216, 0, 44).fill({ color: 0xffffff });
    card.addChild(this.bossMask);

    this.bossSprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    this.bossSprite.anchor.set(0.5, 0.36);
    this.bossSprite.position.set(-216, 0);
    this.bossSprite.mask = this.bossMask;
    card.addChild(this.bossSprite);

    this.bossRing = new PIXI.Graphics();
    this.bossRing.circle(-216, 0, 45).stroke({ width: 2.2, color: 0xf2cf7e, alpha: 0.94 });
    card.addChild(this.bossRing);

    this.encSetTag = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, fill: '#f2c86b' },
    });
    this.encSetTag.position.set(-154, -49);

    this.encTitle = new PIXI.Text({
      text: '',
      style: { fontFamily: SERIF, fontSize: 19, fontWeight: '700', letterSpacing: 1.6, fill: '#fff4dc' },
    });
    this.encTitle.position.set(-154, -33);

    this.encLore = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 11, fill: '#d6ccb4', wordWrap: true, breakWords: true, wordWrapWidth: 294, lineHeight: 16 },
    });
    this.encLore.position.set(-154, -4);

    this.encReward = new PIXI.Text({
      text: '',
      style: { fontFamily: SANS, fontSize: 10.5, fill: '#ffd778', wordWrap: true, breakWords: true, wordWrapWidth: 294, lineHeight: 15 },
    });
    this.encReward.position.set(-154, 34);

    // Glowing "赴約開戰" launch wax-seal button
    const btn = new PIXI.Container();
    btn.position.set(212, 0);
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

  async ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const mapTex = await PIXI.Assets.load(MAP_ART_URL);
      this.mapSprite.texture = mapTex;
      this.mapSprite.alpha = 0.92;
    } catch (err) {
      console.warn('World map load warning:', err);
    }
    const prints = MAP_ENCOUNTERS.map((e) => getPrintForCard(e.bossId, e.bossPrintId));
    await preloadPrintTextures(prints);
    this._syncEncounterCard();
    this.relayout();
  }

  async show() {
    this.active = true;
    this.diving = false;
    this.diveAge = 0;
    this.camContainer.scale.set(1);
    this.camContainer.alpha = 1;
    this.root.visible = true;
    await this.ensureLoaded();
    this.relayout();
    this._refreshNodes();
    this._syncEncounterCard();
    const sel = this.nodeDisplays[this.selectedIndex];
    if (sel) {
      this.pawnX = sel.px;
      this.pawnY = sel.py;
      this.pawn.position.set(this.pawnX, this.pawnY);
    }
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

  _paintChrome() {
    const p = this.stage.palette;
    this.headerTitle.style.fill = p.lightMode ? '#3b2412' : p.hudTitleFill;
    this.headerTitle.style.dropShadow.alpha = p.lightMode ? 0.08 : 0.85;
    this.headerSub.style.fill = p.lightMode ? '#6b5239' : p.hudSubFill;

    this.encBg.clear();
    this.encBg.roundRect(-280, -62, 560, 124, 18)
      .fill({ color: p.hudFill, alpha: 0.94 })
      .stroke({ width: 1.6, color: p.hudBorder, alpha: p.lightMode ? 0.65 : 0.45 });
    this.encTitle.style.fill = p.hudTextFill;
    this.encLore.style.fill = p.lightMode ? '#4a3622' : '#d6ccb4';
    this.encSetTag.style.fill = p.lightMode ? '#9e4516' : p.hudTitleFill;
    this.encReward.style.fill = p.lightMode ? '#1e6e4f' : p.pillTextFill;

    this.encBtnBg.clear();
    this.encBtnBg.roundRect(-52, -32, 104, 64, 16)
      .fill({ color: p.gongReadyFill, alpha: 0.98 })
      .stroke({ width: 1.8, color: p.gongReadyBorder, alpha: 0.95 });
    this.encBtnTxt.style.fill = p.gongReadyText;
    this.encBtnSub.style.fill = p.lightMode ? '#ffe8b8' : p.gongSubText;

    this._drawMapBorder();
  }

  _drawMapBorder() {
    const { x, y, w, h } = this.mapRect;
    const p = this.stage.palette;
    this.mapBorder.clear();
    this.mapBorder.roundRect(x, y, w, h, 20)
      .stroke({ width: 2, color: p.matBorderColor || 0xe6be6e, alpha: p.lightMode ? 0.68 : 0.48 });
    this.mapBorder.roundRect(x + 6, y + 6, w - 12, h - 12, 15)
      .stroke({ width: 1, color: p.matBorderColor || 0xe6be6e, alpha: 0.22 });
  }

  relayout() {
    const { w, h, cx, narrow } = this.stage.layout;
    if (!w) return;

    const topPad = narrow ? h * 0.19 : h * 0.195;
    const botPad = narrow ? h * 0.25 : h * 0.21;
    const sidePad = narrow ? 16 : Math.max(48, w * 0.08);
    const mw = Math.max(260, w - sidePad * 2);
    const mh = Math.max(210, h - topPad - botPad);
    const mx = (w - mw) / 2;
    const my = topPad;
    this.mapRect = { x: mx, y: my, w: mw, h: mh };

    this.camContainer.pivot.set(cx, my + mh / 2);
    this.camContainer.position.set(cx, my + mh / 2);

    this.mapMask.clear();
    this.mapMask.roundRect(mx, my, mw, mh, 20).fill({ color: 0xffffff });

    // Cover-scale painted world-map.webp cleanly inside scroll rect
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

    // Position all 6 encounter nodes along the map & draw golden curved route!
    this.nodeDisplays.forEach((nd) => {
      nd.px = mx + mw * nd.enc.x;
      nd.py = my + mh * nd.enc.y;
      nd.group.position.set(nd.px, nd.py);
    });

    this.roadGraphic.clear();
    for (let i = 0; i < this.nodeDisplays.length - 1; i++) {
      const a = this.nodeDisplays[i];
      const b = this.nodeDisplays[i + 1];
      const midX = (a.px + b.px) * 0.5;
      const midY = (a.py + b.py) * 0.5 + (i % 2 === 0 ? -26 : 26);
      // Soft shadow road + gleaming gold-ink trail
      this.roadGraphic.moveTo(a.px, a.py).quadraticCurveTo(midX, midY, b.px, b.py)
        .stroke({ width: 5, color: 0x090705, alpha: 0.45 });
      this.roadGraphic.moveTo(a.px, a.py).quadraticCurveTo(midX, midY, b.px, b.py)
        .stroke({ width: 2.2, color: 0xf0cf82, alpha: 0.72 });
    }

    if (!this.pawnHop && this.nodeDisplays[this.selectedIndex]) {
      this.pawnX = this.nodeDisplays[this.selectedIndex].px;
      this.pawnY = this.nodeDisplays[this.selectedIndex].py;
      this.pawn.position.set(this.pawnX, this.pawnY);
    }

    // Header & Encounter Card layout
    this.headerTitle.position.set(cx, narrow ? h * 0.115 : h * 0.11);
    this.headerTitle.style.fontSize = narrow ? 17 : 22;
    this.headerSub.position.set(cx, narrow ? h * 0.15 : h * 0.152);
    this.headerSub.visible = !narrow;

    const cardScale = narrow ? Math.min(0.67, (w - 16) / 560) : Math.min(1.02, w / 1220);
    this.encCard.position.set(cx, h - (narrow ? 82 : 84));
    this.encCard.scale.set(cardScale);

    this._paintChrome();
    this._refreshNodes();
  }

  _refreshNodes() {
    const clearedSet = this.stage.clearedNodes;
    this.nodeDisplays.forEach((nd, idx) => {
      const cleared = clearedSet.has(nd.enc.id);
      const selected = idx === this.selectedIndex;
      const mat = STAGE_PALETTES[nd.enc.matKey];
      const swatchNum = Number.parseInt((mat?.swatch || '#e6be6e').replace('#', ''), 16);

      nd.ring.clear();
      nd.ring.circle(0, 0, selected ? 17 : 14)
        .fill({ color: cleared ? 0xf2cd6d : 0x120d09, alpha: 0.96 })
        .stroke({ width: selected ? 2.8 : 2, color: selected ? 0xfff0b8 : swatchNum, alpha: 0.96 });
      if (!cleared) {
        nd.ring.circle(0, 0, 5.5).fill({ color: swatchNum, alpha: 0.95 });
      }
      nd.clearedTick.visible = cleared;
      nd.halo.tint = selected ? 0xffe694 : swatchNum;
      nd.halo.alpha = selected ? 0.55 : 0.24;
    });
  }

  _syncEncounterCard() {
    const enc = MAP_ENCOUNTERS[this.selectedIndex];
    if (!enc) return;
    const cleared = this.stage.clearedNodes.has(enc.id);
    const mat = STAGE_PALETTES[enc.matKey];
    const sleeve = CARD_SLEEVES[enc.sleeveKey];
    const ownsMat = this.stage.ownedMats.has(enc.matKey);

    this.encSetTag.text = `${enc.setCode} · ${enc.subtitle}${cleared ? '  ★ 已破關' : ''}`;
    this.encTitle.text = `${enc.title} — ${enc.opponentName}`;
    this.encLore.text = enc.lore;
    this.encReward.text = ownsMat
      ? `弈席「${mat.shortTitle}」已收藏 · 勝賞 ${enc.rewardCoins} 靈錢`
      : `★ 首破獎勵：解鎖「${mat.shortTitle}」弈席 ＋「${sleeve.name}」卡背 ＋ ${enc.rewardCoins} 靈錢`;

    // Update circular boss portrait from real WebP texture!
    const print = getPrintForCard(enc.bossId, enc.bossPrintId);
    const tex = getPrintTexture(print);
    if (tex && tex !== PIXI.Texture.WHITE) {
      this.bossSprite.texture = tex;
      const cover = Math.max(92 / Math.max(1, tex.width), 92 / Math.max(1, tex.height));
      this.bossSprite.scale.set(cover);
    }
    this.bossRing.clear();
    const accent = Number.parseInt((mat?.swatch || '#e6be6e').replace('#', ''), 16);
    this.bossRing.circle(-216, 0, 45).stroke({ width: 2.4, color: accent, alpha: 0.95 });
  }

  selectNode(index, animatePawn = true) {
    const clamped = Math.max(0, Math.min(MAP_ENCOUNTERS.length - 1, index));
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
        duration: 0.38,
      };
    } else if (nd) {
      this.pawnX = nd.px;
      this.pawnY = nd.py;
      this.pawn.position.set(this.pawnX, this.pawnY);
    }
    this._refreshNodes();
    this._syncEncounterCard();
    const enc = MAP_ENCOUNTERS[clamped];
    this.stage._announce(`已移動至 ${enc.title}，對手為 ${enc.opponentName}。按 Enter 赴約開戰。`);
  }

  launchSelectedEncounter() {
    if (!this.active || this.diving) return;
    const enc = MAP_ENCOUNTERS[this.selectedIndex];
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
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      this.stage.audio.unlock();
      this.selectNode((this.selectedIndex + 1) % MAP_ENCOUNTERS.length, true);
      return true;
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      this.stage.audio.unlock();
      this.selectNode((this.selectedIndex - 1 + MAP_ENCOUNTERS.length) % MAP_ENCOUNTERS.length, true);
      return true;
    }
    if (e.key >= '1' && e.key <= '6') {
      this.stage.audio.unlock();
      this.selectNode(Number(e.key) - 1, true);
      return true;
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

    // 1. Parabolic pawn hop animation!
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
      // Gentle breathing hover on pawn
      this.pawnBody.position.y = -Math.abs(Math.sin(time * 2.4)) * 4;
    }

    // 2. Pulsing node halos
    this.nodeDisplays.forEach((nd, idx) => {
      const sel = idx === this.selectedIndex;
      nd.halo.scale.set(sel ? 1.04 + Math.sin(time * 4.2) * 0.16 : 0.92 + Math.sin(time * 2.2 + idx) * 0.08);
    });

    // 3. Gentle parallax OR dramatic camera dive into battle!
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
        const enc = MAP_ENCOUNTERS[this.selectedIndex];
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
