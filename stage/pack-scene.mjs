/**
 * Mythseal 60fps PixiJS Pack Opening Scene (啟封開包).
 * Inspired by Pokémon TCG Pocket: hold & tilt a 3D gilded WX-01 booster pack,
 * drag/slash across the top ribbon to tear it open with sparks & foley, and
 * 3D-flip 3 sleeved cards drawn from Mythseal's real wx01-pack.mjs engine.
 */
import * as PIXI from './vendor/pixi.min.mjs';
import { getCard } from '../engine.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { PRINT_TREATMENTS } from '../card-presentation.mjs';
import { drawWX01Pack, WX01_DRY_LIMIT } from '../wx01-pack.mjs';
import { CardEntity, CARD_W, CARD_H, preloadPrintTextures } from './card-entity.mjs';
import { getMaterialTexture, getChopTexture } from './textures.mjs';

const SERIF = '"Songti TC", "Noto Serif TC", "STSong", Georgia, serif';
const SANS = '"PingFang TC", "Noto Sans TC", -apple-system, sans-serif';

const PACK_W = 248;
const PACK_H = 368;
const TEAR_Y = -PACK_H / 2 + 54;

const MODE_LABELS = {
  ordinary: { title: '西行啟封', color: '#f5de9c', glow: 0xf2d17c },
  aa: { title: '異畫降臨 · AA', color: '#ffe58f', glow: 0xffd05c },
  leader: { title: '領契顯威 · LAA', color: '#fff0b3', glow: 0xffde75 },
  treasure: { title: '天工神兵 · TR', color: '#ffdf70', glow: 0xffb336 },
  ink: { title: '墨卷傳世 · INK', color: '#ff967a', glow: 0xff5a3c },
  god: { title: '萬象神包 · GOD PACK', color: '#ffe999', glow: 0xff6b3d },
};

const RARITY_LABELS = {
  common: '凡品',
  rare: '良品',
  epic: '珍品',
};

let packSheenTex = null;
function getPackSheenTexture() {
  if (packSheenTex) return packSheenTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0.0, 'rgba(255,255,255,0)');
  g.addColorStop(0.38, 'rgba(255,232,168,0)');
  g.addColorStop(0.5, 'rgba(255,248,220,0.72)');
  g.addColorStop(0.62, 'rgba(255,212,130,0)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  packSheenTex = PIXI.Texture.from(c);
  return packSheenTex;
}

export class PackOpeningScene {
  constructor(stage) {
    this.stage = stage;
    this.root = new PIXI.Container();
    this.root.visible = false;

    this.active = false;
    this.phase = 'idle'; // 'sealed' | 'tearing' | 'bursting' | 'revealing' | 'complete'
    this.dryCount = 0;
    this.packsOpened = 0;
    this.currentPack = null;
    this.packCards = [];
    this.revealedCount = 0;
    this.seq = 0;

    // Pack tearing physics state
    this.tearProgress = 0;
    this.tearingDrag = false;
    this.tearStartX = 0;
    this.lastTearTick = 0;
    this.autoTearing = false;
    this.capFlying = false;
    this.capVx = 0;
    this.capVy = 0;
    this.capVrot = 0;
    this.packTiltX = 0;
    this.packTiltY = 0;
    this.packAlpha = 1;
    this.forceGodNext = false;

    this._buildPackVisual();
    this._buildControls();
  }

  _buildPackVisual() {
    this.packContainer = new PIXI.Container();
    this.root.addChild(this.packContainer);

    const hw = PACK_W / 2;
    const hh = PACK_H / 2;

    // Soft glowing aura behind booster pack
    this.packAura = new PIXI.Graphics();
    this.packAura.roundRect(-hw - 16, -hh - 16, PACK_W + 32, PACK_H + 32, 26)
      .fill({ color: 0xf2c86b, alpha: 0.16 });
    this.packAura.blendMode = 'add';
    this.packContainer.addChild(this.packAura);

    // Physical shadow
    this.packShadow = new PIXI.Graphics();
    this.packShadow.roundRect(-hw + 8, -hh + 14, PACK_W, PACK_H, 16)
      .fill({ color: 0x000000, alpha: 0.52 });
    this.packContainer.addChild(this.packShadow);

    // Light leak slit glowing right along TEAR_Y as you rip the top open!
    this.tearGlow = new PIXI.Graphics();
    this.tearGlow.blendMode = 'add';
    this.packContainer.addChild(this.tearGlow);

    // ── Lower Pack Pouch Body (below TEAR_Y) ──
    this.packBody = new PIXI.Container();
    this.packContainer.addChild(this.packBody);

    const bodyG = new PIXI.Graphics();
    const bodyH = hh - TEAR_Y;
    // Deep lacquer-gold metallic wrapper
    bodyG.roundRect(-hw, TEAR_Y, PACK_W, bodyH, 12)
      .fill({ color: 0x17100c })
      .stroke({ width: 2.2, color: 0xebca78, alpha: 0.94 });
    // Inner decorative panel
    bodyG.roundRect(-hw + 12, TEAR_Y + 14, PACK_W - 24, bodyH - 42, 8)
      .fill({ color: 0x241610, alpha: 0.92 })
      .stroke({ width: 1.1, color: 0xd9a84e, alpha: 0.62 });
    // Bottom metallic foil crimp grooves
    for (let x = -hw + 10; x < hw - 8; x += 8) {
      bodyG.moveTo(x, hh - 20).lineTo(x, hh - 4).stroke({ width: 1.5, color: 0xc9a04e, alpha: 0.45 });
    }
    // Ornate center medallion & sunburst
    bodyG.circle(0, 12, 66).stroke({ width: 1.2, color: 0xf2cf7e, alpha: 0.34 });
    bodyG.circle(0, 12, 54).fill({ color: 0x120b08, alpha: 0.92 })
      .stroke({ width: 2, color: 0xf5d68a, alpha: 0.88 });
    // Stylized mountain & moon crest inside pack emblem
    bodyG.moveTo(-34, 30).lineTo(-10, -14).lineTo(4, 8).lineTo(18, -10).lineTo(36, 30).closePath()
      .stroke({ width: 2.2, color: 0xf7dc94, alpha: 0.92 });
    bodyG.circle(20, -22, 10).fill({ color: 0xe64b35, alpha: 0.92 });
    this.packBody.addChild(bodyG);

    const packSeries = new PIXI.Text({
      text: 'WX-01 · 典藏擴充包',
      style: { fontFamily: SERIF, fontSize: 12, letterSpacing: 3, fill: '#f2d38a' },
    });
    packSeries.anchor.set(0.5);
    packSeries.position.set(0, TEAR_Y + 34);
    this.packBody.addChild(packSeries);

    const packTitle = new PIXI.Text({
      text: '西行奇譚',
      style: {
        fontFamily: SERIF,
        fontSize: 30,
        fontWeight: '800',
        letterSpacing: 6,
        fill: '#fff3d4',
        dropShadow: { color: 0x000000, blur: 8, distance: 2, alpha: 0.9 },
      },
    });
    packTitle.anchor.set(0.5);
    packTitle.position.set(0, 108);
    this.packBody.addChild(packTitle);

    const packCount = new PIXI.Text({
      text: '內含三張戰卡 · 含異畫 / 領契 / 天工 / 墨卷',
      style: { fontFamily: SANS, fontSize: 9.5, fill: '#d6ba82', letterSpacing: 0.6 },
    });
    packCount.anchor.set(0.5);
    packCount.position.set(0, 134);
    this.packBody.addChild(packCount);

    // Moving foil sheen & Sajin gold-flecked lacquer texture masked to pack body
    const sheenMask = new PIXI.Graphics();
    sheenMask.roundRect(-hw + 2, TEAR_Y + 2, PACK_W - 4, bodyH - 4, 10).fill({ color: 0xffffff });
    this.packBody.addChild(sheenMask);
    const packMat = new PIXI.TilingSprite({
      texture: getMaterialTexture('sajin-lacquer'),
      width: PACK_W,
      height: bodyH,
    });
    packMat.position.set(-hw, TEAR_Y);
    packMat.tileScale.set(0.75);
    packMat.alpha = 0.95;
    packMat.mask = sheenMask;
    this.packBody.addChild(packMat);

    const packChop = new PIXI.Sprite(getChopTexture('西行', true));
    packChop.anchor.set(0.5);
    packChop.position.set(hw - 26, 62);
    packChop.width = 22;
    packChop.height = 36;
    packChop.alpha = 0.9;
    this.packBody.addChild(packChop);

    this.packSheen = new PIXI.Sprite(getPackSheenTexture());
    this.packSheen.anchor.set(0.5);
    this.packSheen.width = PACK_W * 1.8;
    this.packSheen.height = PACK_H * 1.4;
    this.packSheen.blendMode = 'add';
    this.packSheen.alpha = 0.28;
    this.packSheen.mask = sheenMask;
    this.packBody.addChild(this.packSheen);

    // ── Top Removable Tear Cap (above TEAR_Y) ──
    this.packCap = new PIXI.Container();
    this.packCap.pivot.set(hw, TEAR_Y);
    this.packCap.position.set(hw, TEAR_Y);
    this.packContainer.addChild(this.packCap);

    const capG = new PIXI.Graphics();
    const capH = TEAR_Y - (-hh);
    capG.roundRect(-hw, -hh, PACK_W, capH, 10)
      .fill({ color: 0x291a10 })
      .stroke({ width: 2.2, color: 0xf2d282, alpha: 0.95 });
    // Top metallic crimp ribs
    for (let x = -hw + 10; x < hw - 8; x += 8) {
      capG.moveTo(x, -hh + 4).lineTo(x, -hh + 20).stroke({ width: 1.5, color: 0xe6bf65, alpha: 0.5 });
    }
    // Red lacquer tear ribbon stripe along the bottom of cap
    capG.rect(-hw + 3, TEAR_Y - 14, PACK_W - 6, 12).fill({ color: 0xb83022, alpha: 0.92 });
    this.packCap.addChild(capG);

    const tearCue = new PIXI.Text({
      text: '向右劃開 · 啟封 ▸▸',
      style: { fontFamily: SERIF, fontSize: 11.5, fontWeight: '700', letterSpacing: 2, fill: '#fff1cc' },
    });
    tearCue.anchor.set(0.5);
    tearCue.position.set(0, -hh + 30);
    this.packCap.addChild(tearCue);

    // Animated guiding spark gliding across tear line
    this.tearGuide = new PIXI.Graphics();
    this.tearGuide.circle(0, 0, 7).fill({ color: 0xffe99e, alpha: 0.95 });
    this.tearGuide.circle(0, 0, 15).fill({ color: 0xffc64d, alpha: 0.32 });
    this.tearGuide.blendMode = 'add';
    this.tearGuide.position.set(-hw + 16, TEAR_Y);
    this.packContainer.addChild(this.tearGuide);

    // Interactive tear hitbox across the whole pack
    this.packContainer.eventMode = 'static';
    this.packContainer.cursor = 'ew-resize';
    this.packContainer.hitArea = new PIXI.Rectangle(-hw - 28, -hh - 28, PACK_W + 56, PACK_H + 56);

    this.packContainer.on('pointermove', (e) => {
      if (this.phase !== 'sealed' && this.phase !== 'tearing') return;
      const local = this.packContainer.toLocal(e.global);
      this.packTiltX = Math.max(-1, Math.min(1, local.x / hw));
      this.packTiltY = Math.max(-1, Math.min(1, local.y / hh));
      if (this.tearingDrag && this.phase === 'tearing') {
        const dist = Math.abs(local.x - this.tearStartX);
        const prog = Math.min(1, dist / (PACK_W * 0.72));
        this._advanceTear(prog, e.global.x, e.global.y);
      }
    });

    this.packContainer.on('pointerleave', () => {
      if (!this.tearingDrag) {
        this.packTiltX = 0;
        this.packTiltY = 0;
      }
    });

    this.packContainer.on('pointerdown', (e) => {
      if (this.phase !== 'sealed') return;
      e.stopPropagation();
      this.stage.audio.unlock();
      this.stage._dimWhisper();
      const local = this.packContainer.toLocal(e.global);
      this.phase = 'tearing';
      this.tearingDrag = true;
      this.tearStartX = local.x;
      this.tearProgress = 0.04;
      this.lastTearTick = 0;
      this.stage.audio.packTearTick(0.05);
    });

    // Global release completes or smoothly springs back / auto-completes on tap
    const endTear = () => {
      if (!this.tearingDrag) return;
      this.tearingDrag = false;
      if (this.phase !== 'tearing') return;
      if (this.tearProgress < 0.12) {
        // Quick tap on pack -> satisfying automated slash-tear!
        this.triggerAutoTear();
      } else if (this.tearProgress >= 0.62) {
        this._finishTear();
      } else {
        // Spring back cleanly to sealed if player aborted mid-way
        this.phase = 'sealed';
        this.tearProgress = 0;
      }
    };
    this.stage.app.stage.on('pointerup', endTear);
    this.stage.app.stage.on('pointerupoutside', endTear);

    // Revealed cards layer
    this.cardsLayer = new PIXI.Container();
    this.cardsLayer.sortableChildren = true;
    this.root.addChild(this.cardsLayer);
  }

  _buildControls() {
    this.hud = new PIXI.Container();
    this.root.addChild(this.hud);

    // Top Pack Banner (Set Title + Pity Counter)
    this.bannerText = new PIXI.Text({
      text: 'WX-01 西行奇譚 · 啟封試抽',
      style: { fontFamily: SERIF, fontSize: 22, fontWeight: '700', letterSpacing: 4, fill: '#f5dd9d' },
    });
    this.bannerText.anchor.set(0.5);
    this.hud.addChild(this.bannerText);

    this.pityText = new PIXI.Text({
      text: '異畫保底進度：0 / 12',
      style: { fontFamily: SANS, fontSize: 12, letterSpacing: 1, fill: '#d6c294' },
    });
    this.pityText.anchor.set(0.5);
    this.hud.addChild(this.pityText);

    // Primary Canvas Action Button (Flip All / Next Pack)
    this.primaryBtn = this._makeCanvasButton('向右劃開或點擊啟封', 214, () => {
      this.stage.audio.unlock();
      if (this.phase === 'sealed') this.triggerAutoTear();
      else if (this.phase === 'revealing') this.flipAllRemaining();
      else if (this.phase === 'complete') this.prepareFreshPack();
    });
    this.hud.addChild(this.primaryBtn.group);

    // Secondary Showcase Button: Guaranteed GOD PACK (試演萬象神包)
    this.godBtn = this._makeCanvasButton('試演萬象神包 (G)', 166, () => {
      this.stage.audio.unlock();
      this.openGodPackShowcase();
    }, true);
    this.hud.addChild(this.godBtn.group);
  }

  _makeCanvasButton(label, width, onClick, secondary = false) {
    const group = new PIXI.Container();
    group.eventMode = 'static';
    group.cursor = 'pointer';
    const bg = new PIXI.Graphics();
    const txt = new PIXI.Text({
      text: label,
      style: { fontFamily: SERIF, fontSize: secondary ? 13 : 15, fontWeight: '700', letterSpacing: 2, fill: '#fff3cf' },
    });
    txt.anchor.set(0.5);
    group.addChild(bg, txt);
    group.on('pointerover', () => group.scale.set(1.05));
    group.on('pointerout', () => group.scale.set(1.0));
    group.on('pointertap', (e) => {
      e.stopPropagation();
      onClick();
    });
    return { group, bg, txt, width, secondary };
  }

  _paintControls() {
    const p = this.stage.palette;
    this.bannerText.style.fill = p.lightMode ? '#3b2412' : p.hudTitleFill;
    this.pityText.style.fill = this.dryCount === WX01_DRY_LIMIT - 1
      ? (p.lightMode ? '#b8291d' : '#ffcf5c')
      : p.hudSubFill;

    for (const b of [this.primaryBtn, this.godBtn]) {
      b.bg.clear();
      if (b.secondary) {
        b.bg.roundRect(-b.width / 2, -20, b.width, 40, 20)
          .fill({ color: p.hudFill, alpha: 0.92 })
          .stroke({ width: 1.4, color: p.hudBorder, alpha: 0.65 });
        b.txt.style.fill = p.hudTitleFill;
      } else {
        b.bg.roundRect(-b.width / 2, -22, b.width, 44, 22)
          .fill({ color: p.gongReadyFill, alpha: 0.96 })
          .stroke({ width: 1.8, color: p.gongReadyBorder, alpha: 0.95 });
        b.txt.style.fill = p.gongReadyText;
      }
    }
  }

  applyPalette() {
    this._paintControls();
  }

  applySleeve(sleeve) {
    for (const item of this.packCards) {
      item.entity.setSleeve(sleeve);
    }
  }

  show() {
    this.active = true;
    this.root.visible = true;
    this.relayout();
    if (this.phase === 'idle') {
      this.prepareFreshPack();
    }
  }

  hide() {
    this.active = false;
    this.root.visible = false;
    this.tearingDrag = false;
    this.autoTearing = false;
  }

  relayout() {
    const { w, h, cx, cy, narrow, s } = this.stage.layout;
    if (!w) return;
    this._paintControls();

    const pScale = narrow ? Math.min(0.84, w / 360) : Math.min(1.06, s * 1.04);
    this.packContainer.position.set(cx, cy - (narrow ? 12 : 4));
    this.packContainer.scale.set(pScale);

    this.bannerText.position.set(cx, narrow ? h * 0.14 : h * 0.145);
    this.bannerText.style.fontSize = narrow ? 17 : 22;
    this.pityText.position.set(cx, narrow ? h * 0.182 : h * 0.19);

    const btnY = narrow ? h * 0.86 : h * 0.865;
    if (narrow) {
      this.primaryBtn.group.position.set(cx, btnY - 24);
      this.primaryBtn.group.scale.set(0.88);
      this.godBtn.group.position.set(cx, btnY + 24);
      this.godBtn.group.scale.set(0.82);
    } else {
      this.primaryBtn.group.position.set(cx - 102, btnY);
      this.primaryBtn.group.scale.set(1);
      this.godBtn.group.position.set(cx + 122, btnY);
      this.godBtn.group.scale.set(0.95);
    }

    this._positionRevealedCards();
  }

  _positionRevealedCards() {
    if (!this.packCards.length || !this.stage.layout.w) return;
    const { w, h, cx, cy, narrow, s } = this.stage.layout;
    const cardScale = narrow ? Math.min(0.68, w / 530) : Math.min(1.22, s * 1.18);
    const gap = narrow ? Math.min(w * 0.31, 122) : Math.min(w * 0.24, 246 * s);

    this.packCards.forEach((item, i) => {
      const offset = i - 1;
      const hoverLift = item.entity.hovered ? 1.45 : 0.45;
      const hoverScale = item.entity.hovered ? cardScale * 1.08 : cardScale;
      item.entity.setTarget({
        x: cx + offset * gap,
        y: cy + (narrow ? -8 : 2) + Math.abs(offset) * (narrow ? 8 : 12) - (item.entity.hovered ? 16 : 0),
        scale: hoverScale,
        rot: item.entity.hovered ? 0 : offset * 0.045,
        lift: hoverLift,
      });
      item.entity.root.zIndex = item.entity.hovered ? 300 : 100 + i;
    });
  }

  prepareFreshPack({ godShowcase = false } = {}) {
    this.seq++;
    this.forceGodNext = godShowcase;
    this.phase = 'sealed';
    this.tearProgress = 0;
    this.tearingDrag = false;
    this.autoTearing = false;
    this.capFlying = false;
    this.packAlpha = 1;
    this.revealedCount = 0;

    // Clear previous cards
    for (const item of this.packCards) {
      item.entity.root.destroy({ children: true });
    }
    this.packCards = [];

    // Reset pack cap & container
    this.packContainer.visible = true;
    this.packContainer.alpha = 1;
    this.packCap.position.set(PACK_W / 2, TEAR_Y);
    this.packCap.rotation = 0;
    this.packCap.alpha = 1;
    this.tearGlow.clear();
    this.tearGuide.visible = true;

    this._updatePityLabel();
    this.primaryBtn.txt.text = godShowcase ? '劃開萬象神包！' : '向右劃開或點擊啟封';
    this.stage._announce('新的西行奇譚卡包已就位，向右劃開頂部金帶或按空白鍵啟封。');
  }

  openGodPackShowcase() {
    this.prepareFreshPack({ godShowcase: true });
    this.triggerAutoTear();
  }

  _updatePityLabel() {
    const nextIsPity = this.dryCount === WX01_DRY_LIMIT - 1;
    this.pityText.text = nextIsPity
      ? `異畫保底就緒 (${this.dryCount}/${WX01_DRY_LIMIT}) · 本包必出異畫以上！ · 已啟 ${this.packsOpened} 包`
      : `異畫保底進度：${this.dryCount} / ${WX01_DRY_LIMIT} · 已啟 ${this.packsOpened} 包 · 已收 ${this.stage.collectedPrints.size} 款版本`;
    this._paintControls();
  }

  triggerAutoTear() {
    if (this.phase !== 'sealed' && this.phase !== 'tearing') return;
    this.phase = 'tearing';
    this.autoTearing = true;
    this.lastTearTick = this.tearProgress;
  }

  _advanceTear(progress, globalX, globalY) {
    this.tearProgress = Math.max(this.tearProgress, Math.min(1, progress));
    // Rip ticks & foil sparks along the cut line!
    if (this.tearProgress - this.lastTearTick >= 0.11) {
      this.lastTearTick = this.tearProgress;
      this.stage.audio.packTearTick(this.tearProgress);
      const sx = globalX ?? (this.packContainer.x - PACK_W * 0.45 + PACK_W * 0.9 * this.tearProgress);
      const sy = globalY ?? (this.packContainer.y + TEAR_Y * this.packContainer.scale.y);
      this.stage.vfx.burst(sx, sy, {
        count: 5,
        colors: [0xffe799, 0xff9e4d, 0xffffff],
        speedMin: 40,
        speedMax: 160,
        sizeMin: 4,
        sizeMax: 9,
        lifeMin: 0.16,
        lifeMax: 0.34,
        gravity: 140,
      });
    }
    if (this.tearProgress >= 0.78) {
      this._finishTear();
    }
  }

  async _finishTear() {
    if (this.phase === 'bursting' || this.phase === 'revealing' || this.phase === 'complete') return;
    const seq = this.seq;
    this.phase = 'bursting';
    this.tearingDrag = false;
    this.autoTearing = false;
    this.tearProgress = 1;
    this.tearGuide.visible = false;

    // Draw real WX-01 pack via wx01-pack.mjs (or deterministic God Pack showcase when requested!)
    let rng = Math.random;
    if (this.forceGodNext) {
      let first = true;
      rng = () => {
        if (first) {
          first = false;
          return 0.9997; // Exact real god-pack threshold in wx01-pack.mjs (roll >= 9995)!
        }
        return Math.random();
      };
      this.forceGodNext = false;
    }
    const pack = drawWX01Pack({ dry: this.dryCount, rng });
    this.currentPack = pack;
    this.dryCount = pack.dry;
    this.packsOpened += 1;
    this._updatePityLabel();

    // Launch torn top cap spinning away!
    this.capFlying = true;
    this.capVx = 240;
    this.capVy = -420;
    this.capVrot = 4.2;

    // Dramatic burst scaled to pack hit tier!
    const modeMeta = MODE_LABELS[pack.mode] || MODE_LABELS.ordinary;
    const isMythic = ['treasure', 'ink', 'god'].includes(pack.mode);
    const isSpecial = pack.mode !== 'ordinary';
    const px = this.packContainer.x;
    const py = this.packContainer.y;

    this.stage.audio.packBurst(pack.mode);
    if (isMythic) {
      this.stage.hitstop = 0.075;
      this.stage.shakeMag = 24;
      this.stage.shakeDirX = 0;
      this.stage.shakeDirY = -1;
    } else if (isSpecial) {
      this.stage.shakeMag = 11;
    }

    this.stage.vfx.shockwave(px, py + TEAR_Y * 0.5, {
      color: modeMeta.glow,
      maxRadius: isMythic ? 360 : (isSpecial ? 250 : 185),
      lineWidth: isMythic ? 6 : 4,
      duration: isMythic ? 0.68 : 0.48,
    });
    this.stage.vfx.burst(px, py + TEAR_Y * 0.5, {
      count: isMythic ? 54 : (isSpecial ? 34 : 22),
      colors: isMythic ? [0xffe799, 0xff5a3c, 0xffffff] : [0xffe8a3, 0xffb34d, 0xffffff],
      speedMin: 110,
      speedMax: isMythic ? 520 : 380,
      sizeMin: 6,
      sizeMax: isMythic ? 22 : 15,
      lifeMin: 0.4,
      lifeMax: 0.9,
      gravity: 160,
    });

    if (isSpecial) {
      this.stage.vfx.floatingStamp(px, py - 88, modeMeta.title, {
        color: modeMeta.color,
        strokeColor: '#1f0804',
        size: isMythic ? 38 : 30,
        subtext: pack.forced ? '第 12 抽保底觸發！' : '點擊或滑過卡牌逐張揭曉',
        duration: 1.4,
        rise: 28,
      });
    }

    // Preload all 3 real card print textures
    const prints = pack.cards.map((c) => getPrintForCard(c.cardId, c.printId));
    await preloadPrintTextures(prints);
    if (seq !== this.seq || !this.active) return;

    // Spawn 3 face-down sleeved physical cards bursting out of the torn pouch!
    this.packCards = [];
    this.revealedCount = 0;
    const sleeve = this.stage.sleeve;
    pack.cards.forEach((entry, idx) => {
      const card = getCard(entry.cardId);
      const entity = new CardEntity({
        card,
        printId: entry.printId,
        side: 'player',
        slot: idx,
        hasBonus: false,
        faceDown: true,
        sleeve,
      });
      entity.pillColor = this.stage.palette.pillActiveFill;
      entity.setTarget({ x: px, y: py, scale: 0.38, rot: (idx - 1) * 0.25, lift: 1.2 });
      entity.snapToTarget();
      entity.root.cursor = 'pointer';

      const item = { entry, entity, revealed: false };
      entity.root.on('pointerenter', () => {
        entity.hovered = true;
        this.stage.audio.cardHover();
        this._positionRevealedCards();
      });
      entity.root.on('pointerleave', () => {
        entity.hovered = false;
        entity.pointerTiltX = 0;
        entity.pointerTiltY = 0;
        this._positionRevealedCards();
      });
      entity.root.on('pointermove', (e) => {
        if (!entity.hovered) return;
        const local = entity.root.toLocal(e.global);
        entity.pointerTiltX = Math.max(-1, Math.min(1, local.x / (CARD_W * 0.5)));
        entity.pointerTiltY = Math.max(-1, Math.min(1, local.y / (CARD_H * 0.5)));
      });
      entity.root.on('rightclick', (e) => {
        e.stopPropagation();
        if (item.revealed) this.stage._openInspect(entity);
      });
      entity.root.on('pointertap', (e) => {
        e.stopPropagation();
        this.stage.audio.unlock();
        if (!item.revealed) this.flipCard(idx);
        else this.stage._openInspect(entity);
      });

      this.cardsLayer.addChild(entity.root);
      this.packCards.push(item);
    });

    this.phase = 'revealing';
    this.primaryBtn.txt.text = '一鍵全翻 (Space)';
    this._positionRevealedCards();
    this.stage._announce('卡包已啟封，請點擊或按 1 至 3 鍵逐張翻開三張戰卡。');
  }

  flipCard(index) {
    const item = this.packCards[index];
    if (!item || item.revealed || !item.entity.faceDown) return;
    item.revealed = true;
    this.revealedCount += 1;

    const { entity, entry } = item;
    const treatment = entity.treatment;
    const isMythic = treatment === 'ink' || treatment === 'treasure';
    const isSpecial = treatment !== 'base';
    const isNew = this.stage.recordPulledPrint(entry.cardId, entry.printId, treatment);

    entity.flipToFace({
      duration: isMythic ? 0.58 : (isSpecial ? 0.48 : 0.38),
      onReveal: () => {
        this.stage.audio.cardFlip(treatment, entry.rarity);
        const cx = entity.x;
        const cy = entity.y;

        if (isMythic) {
          this.stage.hitstop = 0.06;
          this.stage.shakeMag = Math.max(this.stage.shakeMag, 18);
          this.stage.vfx.shockwave(cx, cy, { color: treatment === 'ink' ? 0xff5a3c : 0xffd25c, maxRadius: 240, lineWidth: 5, duration: 0.56 });
          this.stage.vfx.inkSplatter(cx, cy, 18);
          this.stage.vfx.burst(cx, cy, {
            count: 34,
            colors: [0xffe799, 0xff6b42, 0xffffff],
            speedMin: 110,
            speedMax: 420,
            sizeMin: 7,
            sizeMax: 18,
            lifeMin: 0.38,
            lifeMax: 0.8,
            gravity: 160,
          });
        } else if (isSpecial) {
          this.stage.shakeMag = Math.max(this.stage.shakeMag, 9);
          this.stage.vfx.shockwave(cx, cy, { color: 0xf7df8d, maxRadius: 185, lineWidth: 3.5, duration: 0.46 });
          this.stage.vfx.burst(cx, cy, {
            count: 22,
            colors: [0xffe799, 0x8ef5c8, 0xffffff],
            speedMin: 80,
            speedMax: 300,
            sizeMin: 6,
            sizeMax: 14,
            lifeMin: 0.32,
            lifeMax: 0.65,
            gravity: 120,
          });
        } else if (entry.rarity !== 'common') {
          this.stage.vfx.shockwave(cx, cy, { color: 0xe6d39c, maxRadius: 120, lineWidth: 2, duration: 0.36 });
        }

        const treat = PRINT_TREATMENTS[treatment];
        const tag = isSpecial ? `${treat.name} ${treat.code}` : RARITY_LABELS[entry.rarity] || '本畫';
        this.stage.vfx.floatingStamp(cx, cy - 122, isSpecial ? tag : (isNew ? 'NEW!' : tag), {
          color: isMythic ? '#ffdf78' : (isSpecial ? '#fff0ad' : '#f2e4c2'),
          strokeColor: '#1a0a05',
          size: isMythic ? 30 : (isSpecial ? 24 : 18),
          subtext: isNew ? `新收藏 · ${entity.card.name}` : entity.card.name,
          duration: isSpecial ? 1.35 : 0.9,
          rise: 26,
        });

        this._updatePityLabel();
      },
    });

    if (this.revealedCount >= this.packCards.length) {
      this.phase = 'complete';
      this.primaryBtn.txt.text = '再啟一包 (Space)';
    }
  }

  flipAllRemaining() {
    this.packCards.forEach((item, idx) => {
      if (!item.revealed) {
        setTimeout(() => {
          if (this.active) this.flipCard(idx);
        }, idx * 180);
      }
    });
  }

  handleKey(e) {
    if (!this.active) return false;
    if (e.key === 'g' || e.key === 'G') {
      this.stage.audio.unlock();
      this.openGodPackShowcase();
      return true;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      this.stage.audio.unlock();
      if (this.phase === 'sealed') this.triggerAutoTear();
      else if (this.phase === 'revealing') this.flipAllRemaining();
      else if (this.phase === 'complete') this.prepareFreshPack();
      return true;
    }
    if (this.phase === 'revealing' && e.key >= '1' && e.key <= '3') {
      this.stage.audio.unlock();
      this.flipCard(Number(e.key) - 1);
      return true;
    }
    return false;
  }

  update(dt, time) {
    if (!this.active) return;

    // Automated clean tear animation when triggered by tap/Space/God Showcase
    if (this.autoTearing && this.phase === 'tearing') {
      this._advanceTear(this.tearProgress + dt * 2.9);
    }

    // Animate sealed / tearing booster pack
    if (this.packContainer.visible) {
      const floatY = (this.phase === 'sealed' || this.phase === 'tearing') ? Math.sin(time * 2.1) * 5.5 : 0;
      const basePosY = this.stage.layout.cy - (this.stage.layout.narrow ? 12 : 4);
      this.packContainer.y = basePosY + floatY;
      this.packContainer.rotation += (this.packTiltX * 0.09 - this.packContainer.rotation) * (1 - Math.exp(-10 * dt));
      this.packBody.skew.x += (this.packTiltX * 0.045 - this.packBody.skew.x) * (1 - Math.exp(-10 * dt));
      this.packSheen.position.set(
        (Math.sin(time * 1.05) * 0.5 + this.packTiltX * 0.85) * PACK_W * 0.65,
        Math.sin(time * 0.8) * 40,
      );

      // Tear guide gliding spark across ribbon
      if (this.phase === 'sealed') {
        const u = (time * 0.72) % 1;
        this.tearGuide.x = -PACK_W * 0.44 + PACK_W * 0.88 * u;
        this.tearGuide.alpha = Math.sin(u * Math.PI) * 0.95;
      }

      // Tear progress peels top cap up & leaks bright golden light!
      if (this.phase === 'tearing') {
        this.packCap.rotation = -this.tearProgress * 0.34;
        this.packCap.y = TEAR_Y - this.tearProgress * 18;
        this.tearGlow.clear();
        const slitW = PACK_W * this.tearProgress;
        this.tearGlow.roundRect(-PACK_W / 2 + 4, TEAR_Y - 5, slitW, 12, 6)
          .fill({ color: 0xffe694, alpha: 0.35 + this.tearProgress * 0.6 });
        this.tearGlow.roundRect(-PACK_W / 2 + 4, TEAR_Y - 2, slitW, 5, 3)
          .fill({ color: 0xffffff, alpha: 0.75 });
      }

      // Cap flies off & pouch fades out cleanly after burst!
      if (this.capFlying) {
        this.capVy += 920 * dt;
        this.packCap.x += this.capVx * dt;
        this.packCap.y += this.capVy * dt;
        this.packCap.rotation += this.capVrot * dt;
        this.packCap.alpha = Math.max(0, this.packCap.alpha - dt * 2.1);
        this.packAlpha = Math.max(0, this.packAlpha - dt * 2.6);
        this.packContainer.alpha = this.packAlpha;
        if (this.packAlpha <= 0.01) {
          this.packContainer.visible = false;
        }
      }
    }

    // Update all 3 pack cards + seductive pre-flip aura hint on special hits!
    for (const item of this.packCards) {
      const e = item.entity;
      if (e.faceDown && e.treatment !== 'base') {
        const mythic = e.treatment === 'ink' || e.treatment === 'treasure';
        e.aura.tint = mythic ? 0xff623b : 0xffd266;
        e.aura.alpha = (e.hovered ? 0.72 : 0.36) + Math.sin(time * (mythic ? 6.5 : 4.2)) * 0.16;
      }
      e.update(dt, time);
    }
  }
}
