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
  ordinary: { title: '西行啟封', en: 'WESTWARD UNSEALED', color: '#f5de9c', glow: 0xf2d17c },
  aa: { title: '異畫降臨 · AA', en: 'ALT ART · AA', color: '#ffe58f', glow: 0xffd05c },
  leader: { title: '領契顯威 · LAA', en: 'LEADER ART · LAA', color: '#fff0b3', glow: 0xffde75 },
  treasure: { title: '天工神兵 · TR', en: 'TREASURE · TR', color: '#ffdf70', glow: 0xffb336 },
  ink: { title: '墨卷傳世 · INK', en: 'INK SCROLL · INK', color: '#ff967a', glow: 0xff5a3c },
  god: { title: '萬象神包 · GOD PACK', en: 'MYTHIC GOD PACK!', color: '#ffe999', glow: 0xff6b3d },
};

const RARITY_LABELS = {
  common: { zh: '凡品', en: 'COMMON' },
  rare: { zh: '良品', en: 'RARE' },
  epic: { zh: '珍品', en: 'EPIC' },
};

const TREATMENT_EN = {
  base: 'BASE',
  aa: 'ALT ART',
  leader: 'LEADER ART',
  treasure: 'TREASURE',
  ink: 'INK SCROLL',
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
    this.basePackScale = 1;
    this.chroniclerForm = stage.chroniclerForm || 'lantern';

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
    // Ornate center medallion: Shan-Shui layered mist peaks + Lantern-Bearing Chronicler (執卷掌燈行者)
    bodyG.circle(0, 10, 72).stroke({ width: 1.1, color: 0xf2cf7e, alpha: 0.34 });
    bodyG.circle(0, 10, 62).fill({ color: 0x110c09, alpha: 0.94 })
      .stroke({ width: 2.1, color: 0xf5d68a, alpha: 0.90 });
    // Cardinal diamond filigree points around medallion
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const dx = Math.cos(a) * 67;
      const dy = 10 + Math.sin(a) * 67;
      bodyG.poly([dx, dy - 3.5, dx + 3.5, dy, dx, dy + 3.5, dx - 3.5, dy]).fill({ color: 0xf7da8a, alpha: 0.78 });
    }
    this.packBody.addChild(bodyG);

    // Masked inside-medallion paper-cut artcraft scene (shifts softly in parallax with pack tilt!)
    const emblemMask = new PIXI.Graphics();
    emblemMask.circle(0, 10, 60).fill({ color: 0xffffff });
    this.packBody.addChild(emblemMask);

    this.packEmblem = new PIXI.Container();
    this.packEmblem.position.set(0, 10);
    this.packEmblem.mask = emblemMask;
    this.packBody.addChild(this.packEmblem);

    const embBg = new PIXI.Graphics();
    // Crimson-gold moon halo & distant Shan-Shui mountain ridge layers (inspired by shan-shui-inf)
    embBg.circle(-20, -24, 15).fill({ color: 0xd9432e, alpha: 0.92 });
    embBg.circle(-20, -24, 21).stroke({ width: 1, color: 0xf7d888, alpha: 0.45 });
    // Far ink ridge
    embBg.moveTo(-64, 62).lineTo(-64, 18)
      .quadraticCurveTo(-34, -8, -10, 12)
      .quadraticCurveTo(18, -14, 42, 8)
      .quadraticCurveTo(56, 2, 64, 14)
      .lineTo(64, 62).closePath()
      .fill({ color: 0x261d15, alpha: 0.92 });
    // Near cliff ridge with gold ink contour
    embBg.moveTo(-64, 62).lineTo(-64, 34)
      .quadraticCurveTo(-24, 14, 6, 30)
      .quadraticCurveTo(36, 18, 64, 34)
      .lineTo(64, 62).closePath()
      .fill({ color: 0x16110d, alpha: 0.98 });
    embBg.moveTo(-62, 33).quadraticCurveTo(-24, 14, 6, 30).quadraticCurveTo(36, 18, 62, 33)
      .stroke({ width: 1.2, color: 0xe6be68, alpha: 0.65 });
    // Subtle drifting mist ribbon
    embBg.moveTo(-48, 22).quadraticCurveTo(-8, 16, 44, 24)
      .stroke({ width: 2.2, color: 0xf5dfaa, alpha: 0.22, cap: 'round' });
    this.packEmblem.addChild(embBg);

    // ══ FORM 1 CREST: Embossed 24k Gold-Foil Lantern-Bearing Chronicler ══
    this.packHeroLantern = new PIXI.Container();
    const heroG = new PIXI.Graphics();
    // Diagonal Blank Scroll (萬象無字卷) behind shoulder
    heroG.moveTo(-22, 16).lineTo(14, -22).stroke({ width: 7, color: 0xf3e4be, cap: 'round' });
    heroG.circle(-24, 18, 3.6).fill({ color: 0xf8dc82 });
    heroG.circle(16, -24, 3.6).fill({ color: 0xf8dc82 });
    heroG.moveTo(-5, 0).lineTo(-1, -4).stroke({ width: 3.5, color: 0xc93524 });
    // Flowing Piying crimson hat-sash
    heroG.moveTo(-10, -10).bezierCurveTo(-26, -6, -34, 4, -44, 2)
      .stroke({ width: 3.2, color: 0xd93a26, alpha: 0.94, cap: 'round' });
    heroG.moveTo(-8, -9).bezierCurveTo(-22, -2, -30, 8, -38, 11)
      .stroke({ width: 1.8, color: 0xf5bd5c, alpha: 0.8, cap: 'round' });
    // Layered ink-lacquer traveler cloak with gold-leaf border
    heroG.poly([-2, -16, 16, 6, 20, 38, 8, 42, -2, 36, -12, 42, -22, 36, -16, 6])
      .fill({ color: 0x13211b })
      .stroke({ width: 2, color: 0xf7dc8e, alpha: 0.96 });
    heroG.poly([-2, -10, 6, 12, 4, 34, -8, 34, -8, 12])
      .fill({ color: 0x244f40, alpha: 0.92 });
    // Cinnabar waist seal clasp
    heroG.roundRect(-5, 8, 8, 8, 2).fill({ color: 0xd93826 }).stroke({ width: 1, color: 0xffe49e });
    // Bamboo conical traveler hat (斗笠)
    heroG.moveTo(-30, -12).quadraticCurveTo(-2, -34, 26, -12).quadraticCurveTo(-2, -6, -30, -12).closePath()
      .fill({ color: 0x2a1e13 })
      .stroke({ width: 2.1, color: 0xf9df92 });
    heroG.moveTo(-2, -23).lineTo(-17, -11.5)
      .moveTo(-2, -23).lineTo(13, -11.5)
      .moveTo(-2, -23).lineTo(-2, -10)
      .stroke({ width: 1, color: 0xd9a84e, alpha: 0.55 });
    heroG.circle(-2, -23.5, 3).fill({ color: 0xffebb0 });
    // Curved bamboo lantern staff
    heroG.moveTo(8, 2).quadraticCurveTo(26, -18, 34, -10)
      .stroke({ width: 2.2, color: 0xd9ad5c, cap: 'round' });
    this.packHeroLantern.addChild(heroG);

    // Live breathing Paper Lantern suspended from the Chronicler's staff on the pack!
    this.packLantern = new PIXI.Container();
    this.packLantern.position.set(34, -10);
    this.packLanternGlow = new PIXI.Graphics();
    this.packLanternGlow.circle(0, 14, 30).fill({ color: 0xffc857, alpha: 0.44 });
    this.packLanternGlow.blendMode = 'add';
    const plG = new PIXI.Graphics();
    plG.moveTo(0, 0).lineTo(0, 5).stroke({ width: 1.2, color: 0xf5d68a });
    plG.roundRect(-4.5, 4.5, 9, 2.5, 1).fill({ color: 0x3b2412 });
    plG.roundRect(-6.5, 7, 13, 14.5, 5.5)
      .fill({ color: 0xffd56e })
      .stroke({ width: 1.3, color: 0xfff5d4 });
    plG.circle(0, 14, 3.8).fill({ color: 0xfffbe8 });
    plG.roundRect(-4, 21, 8, 2.2, 1).fill({ color: 0x3b2412 });
    plG.moveTo(0, 23).lineTo(0, 31).stroke({ width: 1.8, color: 0xd93a26, cap: 'round' });
    this.packLantern.addChild(this.packLanternGlow, plG);
    this.packHeroLantern.addChild(this.packLantern);

    // ══ FORM 2 CREST: Piying Shadow-Puppet Seal Artisan (皮影掌印使) ══
    this.packHeroPiying = new PIXI.Container();
    const pyHero = new PIXI.Graphics();
    pyHero.moveTo(-3, -24).bezierCurveTo(-24, -46, -34, -26, -42, -10)
      .stroke({ width: 2.4, color: 0xffcb66, alpha: 0.94, cap: 'round' });
    pyHero.moveTo(3, -24).bezierCurveTo(22, -46, 34, -28, 42, -12)
      .stroke({ width: 2.4, color: 0xff6b45, alpha: 0.94, cap: 'round' });
    pyHero.poly([0, -14, 20, 8, 24, 38, 10, 42, 0, 36, -10, 42, -24, 38, -20, 8])
      .fill({ color: 0xb8301e, alpha: 0.9 })
      .stroke({ width: 2.2, color: 0xffe28f });
    pyHero.poly([0, -8, 10, 10, 0, 26, -10, 10])
      .fill({ color: 0xffb347, alpha: 0.88 })
      .stroke({ width: 1.2, color: 0x38120a });
    pyHero.circle(0, -18, 10).fill({ color: 0xf8e3b2 }).stroke({ width: 1.6, color: 0x38150c });
    pyHero.poly([-11, -24, 0, -36, 11, -24, 6, -20, -6, -20])
      .fill({ color: 0xd93a26 }).stroke({ width: 1.5, color: 0xffe49e });
    for (const [jx, jy] of [[-10, 2], [10, 2], [0, 10], [-12, 22], [12, 22]]) {
      pyHero.circle(jx, jy, 2.5).fill({ color: 0xfff3c4 }).stroke({ width: 0.9, color: 0x3b1b0a });
    }
    this.packHeroPiying.addChild(pyHero);
    this.packPiyingSeals = [];
    for (let i = 0; i < 2; i++) {
      const s = new PIXI.Graphics();
      s.circle(0, 0, 12).fill({ color: i === 0 ? 0xffc857 : 0x6de3b3, alpha: 0.3 });
      s.roundRect(-5.5, -7, 11, 14, 2.5).fill({ color: i === 0 ? 0xd93826 : 0x1d6b52 })
        .stroke({ width: 1.2, color: 0xffe8a3 });
      s.circle(0, 0, 2).fill({ color: 0xfff8dc });
      this.packHeroPiying.addChild(s);
      this.packPiyingSeals.push(s);
    }

    // ══ FORM 3 CREST: Origami Ink-Crane Messenger (紙鳶墨鶴使) ══
    this.packHeroCrane = new PIXI.Container();
    this.packCraneLeft = new PIXI.Graphics();
    this.packCraneLeft.poly([0, 4, -36, -16, -42, 6, -16, 16])
      .fill({ color: 0xf5ecd6 }).stroke({ width: 1.8, color: 0xebca78 });
    this.packCraneLeft.poly([-26, -11, -36, -16, -42, 6, -30, 10])
      .fill({ color: 0x16241f });
    this.packCraneRight = new PIXI.Graphics();
    this.packCraneRight.poly([0, 4, 36, -16, 42, 6, 16, 16])
      .fill({ color: 0xeee0be }).stroke({ width: 1.8, color: 0xebca78 });
    this.packCraneRight.poly([26, -11, 36, -16, 42, 6, 30, 10])
      .fill({ color: 0x16241f });
    const pcBody = new PIXI.Graphics();
    pcBody.poly([0, -10, 14, 8, 0, 26, -14, 8])
      .fill({ color: 0xfbf4e2 }).stroke({ width: 1.8, color: 0xe6be68 });
    pcBody.poly([3, -7, 14, -28, 28, -22, 13, -18, 9, -2])
      .fill({ color: 0xfbf4e2 }).stroke({ width: 1.6, color: 0xe6be68 });
    pcBody.circle(15, -25, 3.2).fill({ color: 0xd93826 });
    pcBody.poly([-6, 12, -26, 26, -18, 36, -2, 22])
      .fill({ color: 0x192822 }).stroke({ width: 1.4, color: 0xf2cf7e });
    pcBody.moveTo(22, -21).quadraticCurveTo(32, -8, 27, 4)
      .stroke({ width: 2, color: 0xd93a26, cap: 'round' });
    this.packHeroCrane.addChild(this.packCraneLeft, this.packCraneRight, pcBody);

    this.packEmblem.addChild(this.packHeroLantern, this.packHeroPiying, this.packHeroCrane);
    this.syncChroniclerForm(this.chroniclerForm);

    this.packSeries = new PIXI.Text({
      text: 'WX-01 · 執卷秘匣',
      style: { fontFamily: SERIF, fontSize: 12, letterSpacing: 2.8, fill: '#f2d38a' },
    });
    this.packSeries.anchor.set(0.5);
    this.packSeries.position.set(0, TEAR_Y + 32);
    this.packBody.addChild(this.packSeries);

    this.packTitle = new PIXI.Text({
      text: '西行奇譚',
      style: {
        fontFamily: SERIF,
        fontSize: 28,
        fontWeight: '800',
        letterSpacing: 6,
        fill: '#fff3d4',
        dropShadow: { color: 0x000000, blur: 8, distance: 2, alpha: 0.9 },
      },
    });
    this.packTitle.anchor.set(0.5);
    this.packTitle.position.set(0, 108);
    this.packBody.addChild(this.packTitle);

    this.packCount = new PIXI.Text({
      text: '內含三張戰卡 · 異畫 / 領契 / 天工 / 墨卷',
      style: { fontFamily: SANS, fontSize: 9.5, fill: '#d6ba82', letterSpacing: 0.6 },
    });
    this.packCount.anchor.set(0.5);
    this.packCount.position.set(0, 134);
    this.packBody.addChild(this.packCount);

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

    this.tearCue = new PIXI.Text({
      text: '向右劃開 · 啟封 ▸▸',
      style: { fontFamily: SERIF, fontSize: 11.5, fontWeight: '700', letterSpacing: 2, fill: '#fff1cc' },
    });
    this.tearCue.anchor.set(0.5);
    this.tearCue.position.set(0, -hh + 30);
    this.packCap.addChild(this.tearCue);

    // Animated miniature Lantern-Tassel Clasp gliding across the vermilion seal ribbon!
    this.tearGuide = new PIXI.Graphics();
    this.tearGuide.circle(0, 0, 14).fill({ color: 0xffc64d, alpha: 0.28 });
    this.tearGuide.roundRect(-4.5, -5.5, 9, 11, 4).fill({ color: 0xffdf82 }).stroke({ width: 1.1, color: 0xfff8dc });
    this.tearGuide.circle(0, 0, 2.5).fill({ color: 0xffffff });
    this.tearGuide.moveTo(0, 5.5).lineTo(0, 12).stroke({ width: 1.5, color: 0xe6422c, cap: 'round' });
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

  syncChroniclerForm(formKey) {
    this.chroniclerForm = formKey || 'lantern';
    if (this.packHeroLantern) this.packHeroLantern.visible = this.chroniclerForm === 'lantern';
    if (this.packHeroPiying) this.packHeroPiying.visible = this.chroniclerForm === 'piying';
    if (this.packHeroCrane) this.packHeroCrane.visible = this.chroniclerForm === 'crane';
  }

  show() {
    this.active = true;
    this.root.visible = true;
    this.syncChroniclerForm(this.stage.chroniclerForm);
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
    this.basePackScale = pScale;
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
    this.applyLocale();
    this.stage._announce('新的西行奇譚卡包已就位，向右劃開頂部金帶或按空白鍵啟封。');
  }

  openGodPackShowcase() {
    this.prepareFreshPack({ godShowcase: true });
    this.triggerAutoTear();
  }

  _isEn() {
    return this.stage.locale === 'en';
  }

  applyLocale() {
    const en = this._isEn();
    if (this.packSeries) {
      this.packSeries.text = en ? 'WX-01 · SEALBEARER POUCH' : 'WX-01 · 執卷秘匣';
      this.packSeries.style.letterSpacing = en ? 1.4 : 2.8;
    }
    if (this.packTitle) {
      this.packTitle.text = en ? 'WESTWARD' : '西行奇譚';
      this.packTitle.style.fontSize = en ? 22 : 28;
      this.packTitle.style.letterSpacing = en ? 3 : 6;
    }
    if (this.packCount) {
      this.packCount.text = en ? '3 Cards · AA / Leader / Treasure / Ink Scroll' : '內含三張戰卡 · 異畫 / 領契 / 天工 / 墨卷';
    }
    if (this.tearCue) {
      this.tearCue.text = en ? 'SWIPE RIGHT TO UNSEAL ▸▸' : '向右劃開 · 啟封 ▸▸';
      this.tearCue.style.letterSpacing = en ? 1 : 2;
    }
    if (this.bannerText) {
      this.bannerText.text = en ? 'WX-01 Journey Westward · Unseal Booster' : 'WX-01 西行奇譚 · 啟封試抽';
      this.bannerText.style.letterSpacing = en ? 1.4 : 4;
    }
    if (this.godBtn) {
      this.godBtn.txt.text = en ? 'God Pack Demo (G)' : '試演萬象神包 (G)';
      this.godBtn.txt.style.letterSpacing = en ? 0.6 : 2;
    }
    if (this.primaryBtn) {
      if (this.phase === 'complete') {
        this.primaryBtn.txt.text = en ? 'Open Another (Space)' : '再啟一包 (Space)';
      } else if (this.phase === 'revealing') {
        this.primaryBtn.txt.text = en ? 'Flip All Cards (Space)' : '一鍵翻開全卡 (Space)';
      } else {
        this.primaryBtn.txt.text = this.forceGodNext
          ? (en ? 'Unseal God Pack!' : '劃開萬象神包！')
          : (en ? 'Swipe or Tap to Unseal' : '向右劃開或點擊啟封');
      }
      this.primaryBtn.txt.style.letterSpacing = en ? 0.6 : 2;
    }
    this._updatePityLabel();
  }

  _updatePityLabel() {
    const en = this._isEn();
    const nextIsPity = this.dryCount === WX01_DRY_LIMIT - 1;
    this.pityText.text = en
      ? (nextIsPity
          ? `Special Pity Ready (${this.dryCount}/${WX01_DRY_LIMIT}) · Guaranteed AA+! · Opened ${this.packsOpened}`
          : `Special Pity: ${this.dryCount} / ${WX01_DRY_LIMIT} · Opened ${this.packsOpened} · ${this.stage.collectedPrints.size} Prints`)
      : (nextIsPity
          ? `異畫保底就緒 (${this.dryCount}/${WX01_DRY_LIMIT}) · 本包必出異畫以上！ · 已啟 ${this.packsOpened} 包`
          : `異畫保底進度：${this.dryCount} / ${WX01_DRY_LIMIT} · 已啟 ${this.packsOpened} 包 · 已收 ${this.stage.collectedPrints.size} 款版本`);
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
      if (this.tearProgress >= 0.42) {
        this.stage.audio.packChargeTick(this.tearProgress);
      }
      const sx = globalX ?? (this.packContainer.x - PACK_W * 0.45 + PACK_W * 0.9 * this.tearProgress);
      const sy = globalY ?? (this.packContainer.y + TEAR_Y * this.packContainer.scale.y);
      this.stage.vfx.burst(sx, sy, {
        count: Math.round(5 + this.tearProgress * 6),
        colors: this.forceGodNext ? [0xffe799, 0xff5a3c, 0xffffff] : [0xffe799, 0xff9e4d, 0xffffff],
        speedMin: 48,
        speedMax: 160 + this.tearProgress * 120,
        sizeMin: 4,
        sizeMax: 9 + this.tearProgress * 4,
        lifeMin: 0.16,
        lifeMax: 0.38,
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
    // Supercell Starr-Drop / Magical Chest radiant sunburst on pack unseal!
    this.stage.vfx.sunburst(px, py + TEAR_Y * 0.3, {
      color: modeMeta.glow,
      rays: isMythic ? 16 : (isSpecial ? 12 : 8),
      maxRadius: isMythic ? 360 : (isSpecial ? 245 : 165),
      duration: isMythic ? 0.92 : (isSpecial ? 0.68 : 0.48),
      spin: isMythic ? 1.15 : 0.72,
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

    const en = this._isEn();
    if (isSpecial) {
      this.stage.vfx.floatingStamp(px, py - 88, en ? modeMeta.en : modeMeta.title, {
        color: modeMeta.color,
        strokeColor: '#1f0804',
        size: isMythic ? (en ? 32 : 38) : (en ? 26 : 30),
        subtext: pack.forced
          ? (en ? '12-Pack Special Pity Triggered!' : '第 12 抽保底觸發！')
          : (en ? 'Tap each card to unveil' : '點擊或滑過卡牌逐張揭曉'),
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
    this.primaryBtn.txt.text = this._isEn() ? 'Flip All Cards (Space)' : '一鍵全翻 (Space)';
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
          this.stage.vfx.sunburst(cx, cy, {
            color: treatment === 'ink' ? 0xff623b : 0xffd25c,
            rays: 14,
            maxRadius: 270,
            duration: 0.86,
            spin: 1.1,
          });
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
          this.stage.vfx.sunburst(cx, cy, {
            color: 0xffe184,
            rays: 10,
            maxRadius: 195,
            duration: 0.68,
            spin: 0.85,
          });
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

        const en = this._isEn();
        const treat = PRINT_TREATMENTS[treatment];
        const rarityMeta = RARITY_LABELS[entry.rarity] || { zh: '本畫', en: 'BASE' };
        const tag = isSpecial
          ? (en ? `${TREATMENT_EN[treatment] || treat.code} · ${treat.code}` : `${treat.name} ${treat.code}`)
          : (en ? rarityMeta.en : rarityMeta.zh);
        this.stage.vfx.floatingStamp(cx, cy - 122, isSpecial ? tag : (isNew ? 'NEW!' : tag), {
          color: isMythic ? '#ffdf78' : (isSpecial ? '#fff0ad' : '#f2e4c2'),
          strokeColor: '#1a0a05',
          size: isMythic ? (en ? 24 : 30) : (isSpecial ? (en ? 20 : 24) : 18),
          subtext: isNew ? (en ? `NEW · ${entity.card.name}` : `新收藏 · ${entity.card.name}`) : entity.card.name,
          duration: isSpecial ? 1.35 : 0.9,
          rise: 26,
        });

        this._updatePityLabel();
      },
    });

    if (this.revealedCount >= this.packCards.length) {
      this.phase = 'complete';
      this.primaryBtn.txt.text = this._isEn() ? 'Open Another (Space)' : '再啟一包 (Space)';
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

    // Animate sealed / tearing booster pack with Supercell escalating strain & tension wobble!
    if (this.packContainer.visible) {
      const floatY = (this.phase === 'sealed' || this.phase === 'tearing') ? Math.sin(time * 2.1) * 5.5 : 0;
      const basePosX = this.stage.layout.cx;
      const basePosY = this.stage.layout.cy - (this.stage.layout.narrow ? 12 : 4);
      const strain = this.phase === 'tearing' ? this.tearProgress : 0;
      const jitterAmp = strain * strain * 5.5;
      const jitterX = jitterAmp > 0 ? Math.sin(time * 74) * jitterAmp : 0;
      const jitterY = jitterAmp > 0 ? Math.cos(time * 68) * jitterAmp * 0.65 : 0;
      this.packContainer.x = basePosX + jitterX;
      this.packContainer.y = basePosY + floatY + jitterY;

      // Chunky Supercell squash-strain as the seal pulls open!
      const sx = this.basePackScale * (1 + strain * 0.065);
      const sy = this.basePackScale * (1 - strain * 0.045);
      this.packContainer.scale.set(sx, sy);

      this.packContainer.rotation += (this.packTiltX * 0.09 + strain * 0.04 - this.packContainer.rotation) * (1 - Math.exp(-10 * dt));
      this.packBody.skew.x += (this.packTiltX * 0.045 - this.packBody.skew.x) * (1 - Math.exp(-10 * dt));
      this.packSheen.position.set(
        (Math.sin(time * 1.05) * 0.5 + this.packTiltX * 0.85) * PACK_W * 0.65,
        Math.sin(time * 0.8) * 40,
      );

      // Escalating aura heat as tear builds!
      if (this.packAura) {
        this.packAura.tint = this.forceGodNext ? 0xff6b3d : 0xf2c86b;
        this.packAura.alpha = 0.16 + Math.sin(time * 3.2) * 0.04 + strain * 0.45;
        this.packAura.scale.set(1 + strain * 0.14);
      }

      // Subtle Chronicler emblem parallax + live Form animations inside the pack medallion!
      if (this.packEmblem) {
        this.packEmblem.x += (this.packTiltX * 4.5 - this.packEmblem.x) * (1 - Math.exp(-8 * dt));
        this.packEmblem.y += (10 + this.packTiltY * 3.5 - this.packEmblem.y) * (1 - Math.exp(-8 * dt));
      }
      if (this.packLantern && this.packHeroLantern?.visible) {
        this.packLantern.rotation = Math.sin(time * 2.5) * 0.08 - this.packTiltX * 0.18 + strain * Math.sin(time * 40) * 0.16;
        this.packLanternGlow.scale.set(0.92 + Math.sin(time * 4.8) * 0.12 + strain * 0.45);
        this.packLanternGlow.alpha = 0.42 + Math.sin(time * 4.8) * 0.1 + strain * 0.4;
      }
      if (this.packPiyingSeals && this.packHeroPiying?.visible) {
        this.packPiyingSeals.forEach((s, i) => {
          const a = time * (2.2 + strain * 6) + i * Math.PI;
          s.position.set(Math.cos(a) * 34, 6 + Math.sin(a) * 14);
          s.scale.set(0.85 + Math.sin(a) * 0.18);
        });
      }
      if (this.packCraneLeft && this.packCraneRight && this.packHeroCrane?.visible) {
        const f = Math.sin(time * (3.6 + strain * 14)) * (0.14 + strain * 0.25);
        this.packCraneLeft.rotation = f;
        this.packCraneRight.rotation = -f;
      }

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
