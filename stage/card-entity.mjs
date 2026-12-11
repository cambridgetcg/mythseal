/**
 * Physical 60fps Card Entity for PixiJS v8.
 * Renders Mythseal's real WebP atlases & full-art prints with spring physics,
 * velocity banking, dynamic lift shadow, and animated foil/gold-leaf sheen.
 */
import * as PIXI from './vendor/pixi.min.mjs';
import { FACTIONS } from '../engine.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { PRINT_TREATMENTS } from '../card-presentation.mjs';
import { CARD_SLEEVES, DEFAULT_SLEEVE } from './palettes.mjs';
import { getMaterialTexture, getChopTexture } from './textures.mjs';

export const CARD_W = 164;
export const CARD_H = 230;
const CORNER_R = 12;

const SERIF = '"Songti TC", "Noto Serif TC", "STSong", Georgia, serif';
const SANS = '"PingFang TC", "Noto Sans TC", -apple-system, sans-serif';

const TREATMENT_PALETTE = {
  base: { border: 0xc9b078, inner: 0x6f5f3c, sheen: 0xfff2cc, sheenAlpha: 0.16, foil: false, holoColor: [1.0, 0.92, 0.72], holoAccent: [0.85, 0.78, 0.62], holoBoost: 0.35 },
  aa: { border: 0xf2d991, inner: 0xc29e4c, sheen: 0xffe9a6, sheenAlpha: 0.3, foil: true, holoColor: [1.0, 0.90, 0.62], holoAccent: [0.58, 0.95, 0.84], holoBoost: 0.92 },
  leader: { border: 0xf7e4ad, inner: 0xd9a84e, sheen: 0xfff5c9, sheenAlpha: 0.34, foil: true, holoColor: [1.0, 0.93, 0.64], holoAccent: [0.46, 0.92, 0.74], holoBoost: 1.05 },
  ink: { border: 0xe6dcc4, inner: 0xd95944, sheen: 0xffd2be, sheenAlpha: 0.32, foil: true, holoColor: [1.0, 0.52, 0.34], holoAccent: [1.0, 0.86, 0.52], holoBoost: 1.15 },
  treasure: { border: 0xffdf80, inner: 0xe6a139, sheen: 0xffefc2, sheenAlpha: 0.4, foil: true, holoColor: [1.0, 0.85, 0.36], holoAccent: [1.0, 0.97, 0.80], holoBoost: 1.28 },
};

const CARD_DEPTH_URLS = {
  'wukong-alt': new URL('./art/card-depth/wukong-alt.webp', import.meta.url).href,
  'wukong-ink': new URL('./art/card-depth/wukong-ink.webp', import.meta.url).href,
  'wukong-treasure': new URL('./art/card-depth/wukong-treasure.webp', import.meta.url).href,
  'baigu-leader': new URL('./art/card-depth/baigu-leader.webp', import.meta.url).href,
  'bailong-aa': new URL('./art/card-depth/bailong-aa.webp', import.meta.url).href,
  'bajie-aa': new URL('./art/card-depth/bajie-aa.webp', import.meta.url).href,
  'guanyin-aa': new URL('./art/card-depth/guanyin-aa.webp', import.meta.url).href,
  'liuer-ink': new URL('./art/card-depth/liuer-ink.webp', import.meta.url).href,
  'niumowang-leader': new URL('./art/card-depth/niumowang-leader.webp', import.meta.url).href,
  'tang-aa': new URL('./art/card-depth/tang-aa.webp', import.meta.url).href,
  'tang-leader': new URL('./art/card-depth/tang-leader.webp', import.meta.url).href,
  'tieshan-aa': new URL('./art/card-depth/tieshan-aa.webp', import.meta.url).href,
  'wukong-leader': new URL('./art/card-depth/wukong-leader.webp', import.meta.url).href,
};

function getCardDepthUrl(artSrc) {
  if (!artSrc) return null;
  const stem = String(artSrc).split('/').pop().replace(/\.(webp|png|jpg|jpeg)$/i, '');
  return CARD_DEPTH_URLS[stem] || null;
}

const CARD_HOLO_VERT = `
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

const CARD_HOLO_FRAG = `
in vec2 vTextureCoord;
in vec2 vFilterUv;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uDepthNormalTex;
uniform vec4 uInputClamp;
uniform highp vec4 uInputSize;
uniform vec4 uTiltAndParams; // xy: tilt (-1..1), z: parallaxPx, w: holoIntensity
uniform vec3 uHoloColor;
uniform vec3 uHoloAccent;
uniform vec2 uTimeAndFoil;   // x: time, y: isFoil

void main(void) {
  vec2 fuv = clamp(vFilterUv, 0.002, 0.998);
  vec3 dn0 = texture(uDepthNormalTex, fuv).rgb;
  float depth = dn0.b;

  // Feather parallax softly near artwork boundaries so frame edges never tear
  vec2 edge = smoothstep(0.0, 0.10, fuv) * smoothstep(0.0, 0.10, 1.0 - fuv);
  float edgeFade = edge.x * edge.y;

  // 1. True 2.5D Parallax Depth Displacement (foreground armor/weapons pop toward gaze!)
  vec2 tilt = uTiltAndParams.xy;
  float parallaxPx = uTiltAndParams.z;
  float layerShift = (depth - 0.45) * edgeFade;
  vec2 tcOffset = tilt * layerShift * parallaxPx * uInputSize.zw;
  vec2 shiftedTc = clamp(vTextureCoord - tcOffset, uInputClamp.xy, uInputClamp.zw);
  vec4 base = texture(uTexture, shiftedTc);

  // 2. Reconstruct tangent-space surface normal at the parallax-shifted hero point!
  vec2 shiftedFuv = clamp(fuv - tilt * layerShift * (parallaxPx * 0.0038), 0.002, 0.998);
  vec3 dn = texture(uDepthNormalTex, shiftedFuv).rgb;
  vec2 nxy = dn.rg * 2.0 - 1.0;
  float nz = sqrt(max(0.14, 1.0 - clamp(dot(nxy, nxy), 0.0, 0.95)));
  vec3 N = normalize(vec3(nxy.x, nxy.y, nz));

  // 3. Virtual moving studio light & iridescent metallic foil sheen along engraved contours!
  float t = uTimeAndFoil.x;
  vec3 L = normalize(vec3(tilt.x * 1.45 + sin(t * 1.15) * 0.24, -tilt.y * 1.35 - 0.34, 0.82));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float ndoth = clamp(dot(N, H), 0.0, 1.0);
  float crispSpec = pow(ndoth, 18.0);
  float satinSheen = pow(ndoth, 4.2);

  // Diagonal prismatic foil shimmer modulated by actual 3D surface slope & foreground depth
  float wave = 0.5 + 0.5 * sin(dot(N.xy, vec2(5.4, -4.2)) + (shiftedFuv.x * 4.5 + shiftedFuv.y * 3.2) + tilt.x * 4.6 + t * 1.1);
  vec3 foilTint = mix(uHoloColor, uHoloAccent, wave);

  float intensity = uTiltAndParams.w;
  float fgMask = 0.45 + 0.55 * depth;
  float rimSlope = clamp(1.0 - N.z, 0.0, 1.0);

  vec3 glint = foilTint * (crispSpec * 0.62 + satinSheen * 0.22 * fgMask + rimSlope * (0.28 + 0.32 * wave) * fgMask) * intensity;
  // Subtle micro-contrast polish so gilded bevels pop like Pokémon TCG Pocket
  vec3 outRgb = base.rgb * (0.97 + 0.07 * satinSheen * intensity) + glint;
  finalColor = vec4(clamp(outRgb, 0.0, 1.0), base.a);
}
`;

class CardHoloDepthFilter extends PIXI.Filter {
  constructor(depthSprite, palette) {
    const uniforms = new PIXI.UniformGroup({
      uFilterMatrix: { value: new PIXI.Matrix(), type: 'mat3x3<f32>' },
      uTiltAndParams: { value: new Float32Array([0, 0, 5.5, 0.55]), type: 'vec4<f32>' },
      uHoloColor: { value: new Float32Array(palette.holoColor || [1.0, 0.9, 0.62]), type: 'vec3<f32>' },
      uHoloAccent: { value: new Float32Array(palette.holoAccent || [0.58, 0.95, 0.84]), type: 'vec3<f32>' },
      uTimeAndFoil: { value: new Float32Array([0, palette.foil ? 1 : 0]), type: 'vec2<f32>' },
    });
    const glProgram = PIXI.GlProgram.from({
      vertex: CARD_HOLO_VERT,
      fragment: CARD_HOLO_FRAG,
      name: 'mythseal-card-holo-depth',
    });
    const src = depthSprite.texture.source;
    super({
      glProgram,
      resources: {
        holoUniforms: uniforms,
        uDepthNormalTex: src,
        uDepthNormalSampler: src.style,
      },
    });
    this._depthSprite = depthSprite;
    this._depthSprite.renderable = false;
  }

  apply(filterManager, input, output, clearMode) {
    const u = this.resources.holoUniforms.uniforms;
    filterManager.calculateSpriteMatrix(u.uFilterMatrix, this._depthSprite);
    const src = this._depthSprite.texture.source;
    this.resources.uDepthNormalTex = src;
    this.resources.uDepthNormalSampler = src.style;
    filterManager.applyFilter(this, input, output, clearMode);
  }
}

function hexToNum(hex) {
  return Number.parseInt(String(hex || '#d9c58a').replace('#', ''), 16);
}

// Cached shared gradient textures created once via lightweight offscreen canvases
const sharedTextures = {};

function getShadeTexture() {
  if (sharedTextures.shade) return sharedTextures.shade;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, 'rgba(6, 14, 11, 0.52)');
  g.addColorStop(0.16, 'rgba(6, 14, 11, 0.06)');
  g.addColorStop(0.52, 'rgba(6, 14, 11, 0.0)');
  g.addColorStop(0.68, 'rgba(6, 14, 11, 0.56)');
  g.addColorStop(0.84, 'rgba(5, 11, 9, 0.88)');
  g.addColorStop(1.0, 'rgba(4, 9, 7, 0.96)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  sharedTextures.shade = PIXI.Texture.from(c);
  return sharedTextures.shade;
}

function getSheenTexture(foil = false) {
  const key = foil ? 'sheenFoil' : 'sheenBase';
  if (sharedTextures[key]) return sharedTextures[key];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  if (foil) {
    g.addColorStop(0.0, 'rgba(255,255,255,0)');
    g.addColorStop(0.32, 'rgba(255,232,168,0)');
    g.addColorStop(0.44, 'rgba(255,244,205,0.45)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.56, 'rgba(182,240,218,0.42)');
    g.addColorStop(0.66, 'rgba(255,212,140,0.18)');
    g.addColorStop(0.78, 'rgba(255,255,255,0)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
  } else {
    g.addColorStop(0.0, 'rgba(255,255,255,0)');
    g.addColorStop(0.42, 'rgba(255,246,214,0)');
    g.addColorStop(0.5, 'rgba(255,248,224,0.58)');
    g.addColorStop(0.58, 'rgba(255,246,214,0)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  sharedTextures[key] = PIXI.Texture.from(c);
  return sharedTextures[key];
}

function getGlowTexture() {
  if (sharedTextures.glow) return sharedTextures.glow;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 160, 42, 128, 160, 148);
  g.addColorStop(0.0, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 320);
  sharedTextures.glow = PIXI.Texture.from(c);
  return sharedTextures.glow;
}

const atlasCache = new Map();
const cardDepthCache = new Map();

function resolveRootAssetUrl(src) {
  if (!src || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(src)) return src;
  return new URL(`../${src.replace(/^\.\//, '')}`, import.meta.url).href;
}

export async function preloadPrintTextures(printList) {
  const uniqueSrcs = [...new Set(printList.map(p => p.art.src))];
  await Promise.all(uniqueSrcs.map(async src => {
    const tasks = [];
    if (!atlasCache.has(src)) {
      const resolvedSrc = resolveRootAssetUrl(src);
      tasks.push(
        PIXI.Assets.load(resolvedSrc)
          .then((tex) => atlasCache.set(src, tex))
          .catch((err) => console.warn('Stage texture load warning:', resolvedSrc, err)),
      );
    }
    const depthUrl = getCardDepthUrl(src);
    if (depthUrl && !cardDepthCache.has(src)) {
      tasks.push(
        PIXI.Assets.load(depthUrl)
          .then((dTex) => cardDepthCache.set(src, dTex))
          .catch((err) => console.warn('Card depth-normal load warning:', depthUrl, err)),
      );
    }
    await Promise.all(tasks);
  }));
}

export function getPrintTexture(print) {
  const base = atlasCache.get(print.art.src);
  if (!base) return PIXI.Texture.WHITE;
  const { columns = 1, rows = 1, index = 0 } = print.art;
  if (columns === 1 && rows === 1) return base;
  const source = base.source;
  const cellW = source.pixelWidth / columns;
  const cellH = source.pixelHeight / rows;
  const col = index % columns;
  const row = Math.floor(index / columns);
  // Inset by 1px to avoid atlas bleeding across cell seams
  const pad = 1;
  const frame = new PIXI.Rectangle(
    col * cellW + pad,
    row * cellH + pad,
    Math.max(1, cellW - pad * 2),
    Math.max(1, cellH - pad * 2),
  );
  return new PIXI.Texture({ source, frame });
}

export class CardEntity {
  constructor({ card, printId, side = 'player', slot = 0, hasBonus = false, faceDown = false, sleeve = null }) {
    this.card = card;
    this.side = side;
    this.slot = slot;
    this.hasBonus = hasBonus;
    this.faceDown = Boolean(faceDown);
    this.sleeve = sleeve || CARD_SLEEVES[DEFAULT_SLEEVE];
    this.flipState = null;
    this.print = getPrintForCard(card.id, printId);
    this.treatment = this.print.treatment || 'base';
    this.faction = FACTIONS[card.faction];
    this.factionHex = hexToNum(this.faction.color);
    this.palette = TREATMENT_PALETTE[this.treatment] || TREATMENT_PALETTE.base;

    this.used = false;
    this.selected = false;
    this.hovered = false;
    this.dragging = false;
    this.announced = false;
    this.fury = false;
    this.pills = 0;
    this.pillColor = 0xffcf5c;
    this.abilitySuppressed = false;
    this.inspecting = false;
    this.phase = Math.random() * Math.PI * 2;

    // Physics state (springs toward targets every frame)
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.scale = 1;
    this.rot = 0;
    this.lift = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.targetScale = 1;
    this.targetRot = 0;
    this.targetLift = 0;
    this.targetAlpha = 1;
    this.springStiffness = 220;
    this.springDamping = 21;

    // Sheen sweep angle & 2.5D holo-depth tilt state
    this.sheenOffset = -1.2;
    this.pointerTiltX = 0;
    this.pointerTiltY = 0;
    this.smoothTiltX = 0;
    this.smoothTiltY = 0;
    this.holoFilter = null;
    this.depthSprite = null;

    this.root = new PIXI.Container();
    this.root.eventMode = 'static';
    this.root.cursor = side === 'player' ? 'grab' : 'pointer';
    this.root.hitArea = new PIXI.Rectangle(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H);

    this._buildDisplay();
  }

  _buildDisplay() {
    const hw = CARD_W / 2;
    const hh = CARD_H / 2;

    // 1. Dynamic physical drop shadow
    this.shadow = new PIXI.Graphics();
    this.shadow.roundRect(-hw + 3, -hh + 6, CARD_W - 6, CARD_H - 6, CORNER_R + 2).fill({ color: 0x000000, alpha: 0.56 });
    this.root.addChild(this.shadow);

    // 2. Aura / Fury glow behind card
    this.aura = new PIXI.Sprite(getGlowTexture());
    this.aura.anchor.set(0.5);
    this.aura.width = CARD_W * 1.52;
    this.aura.height = CARD_H * 1.44;
    this.aura.tint = this.factionHex;
    this.aura.alpha = 0;
    this.aura.blendMode = 'add';
    this.root.addChild(this.aura);

    // 3. Body group (moves slightly upward with lift & handles 3D scale.x flip)
    this.body = new PIXI.Container();
    this.root.addChild(this.body);

    // Front face group & Back sleeve group
    this.frontGroup = new PIXI.Container();
    this.backGroup = new PIXI.Container();
    this.body.addChild(this.frontGroup, this.backGroup);

    // Base dark lacquer card backing
    const backing = new PIXI.Graphics();
    backing.roundRect(-hw, -hh, CARD_W, CARD_H, CORNER_R).fill({ color: 0x0d1b15 });
    this.frontGroup.addChild(backing);

    // Masked art container
    const artMask = new PIXI.Graphics();
    artMask.roundRect(-hw + 3, -hh + 3, CARD_W - 6, CARD_H - 6, CORNER_R - 2).fill({ color: 0xffffff });
    this.frontGroup.addChild(artMask);

    const artLayer = new PIXI.Container();
    artLayer.mask = artMask;
    this.frontGroup.addChild(artLayer);

    // Portrait artwork (aspect-fill cover, head-safe y bias)
    const tex = getPrintTexture(this.print);
    this.artSprite = new PIXI.Sprite(tex);
    this.artSprite.anchor.set(0.5, 0.38);
    const innerW = CARD_W - 6;
    const innerH = CARD_H - 6;
    const tw = Math.max(1, tex.width || 512);
    const th = Math.max(1, tex.height || 512);
    const cover = Math.max(innerW / tw, innerH / th) * 1.03;
    this.artSprite.scale.set(cover);
    this.artSprite.position.set(0, -hh + innerH * 0.41);
    artLayer.addChild(this.artSprite);

    // 2.5D Depth-Anything-V2 Parallax & Normal-Mapped Foil Glint Shader on Special Prints!
    const depthTex = cardDepthCache.get(this.print.art.src);
    if (depthTex && (this.print.art.columns || 1) === 1) {
      this.depthSprite = new PIXI.Sprite(depthTex);
      this.depthSprite.anchor.set(0.5, 0.38);
      this.depthSprite.width = this.artSprite.width;
      this.depthSprite.height = this.artSprite.height;
      this.depthSprite.position.copyFrom(this.artSprite.position);
      this.depthSprite.renderable = false;
      artLayer.addChild(this.depthSprite);
      try {
        this.holoFilter = new CardHoloDepthFilter(this.depthSprite, this.palette);
        this.artSprite.filters = [this.holoFilter];
      } catch (err) {
        console.warn('Card holo depth filter warning:', err);
      }
    }

    // Ink-wash gradient shade for legibility
    const shade = new PIXI.Sprite(getShadeTexture());
    shade.position.set(-hw + 3, -hh + 3);
    shade.width = innerW;
    shade.height = innerH;
    artLayer.addChild(shade);

    // Animated diagonal foil / specular gleam
    this.sheen = new PIXI.Sprite(getSheenTexture(this.palette.foil));
    this.sheen.anchor.set(0.5);
    this.sheen.width = CARD_W * 1.75;
    this.sheen.height = CARD_H * 1.55;
    this.sheen.tint = this.palette.sheen;
    this.sheen.alpha = this.palette.sheenAlpha;
    this.sheen.blendMode = 'add';
    artLayer.addChild(this.sheen);

    // 4. Sculptural lacquer & gilded border ornaments
    this.frame = new PIXI.Graphics();
    this._drawFrame(this.frame, this.palette.border, this.palette.inner);
    this.frontGroup.addChild(this.frame);

    // Highlight border ring (for hover / selection / Fury)
    this.highlightRing = new PIXI.Graphics();
    this.highlightRing.roundRect(-hw - 1, -hh - 1, CARD_W + 2, CARD_H + 2, CORNER_R + 1)
      .stroke({ width: 2.5, color: 0xf7e3a8, alpha: 0.95 });
    this.highlightRing.alpha = 0;
    this.body.addChild(this.highlightRing);

    // 5. Top-left faction crest badge
    const badge = new PIXI.Graphics();
    badge.circle(-hw + 20, -hh + 20, 12.5).fill({ color: 0x091611, alpha: 0.88 })
      .stroke({ width: 1.4, color: this.factionHex, alpha: 0.92 });
    this.frontGroup.addChild(badge);

    const factionGlyph = new PIXI.Text({
      text: this.faction.icon,
      style: { fontFamily: SERIF, fontSize: 13, fill: this.faction.color, fontWeight: '700' },
    });
    factionGlyph.anchor.set(0.5);
    factionGlyph.position.set(-hw + 20, -hh + 20);
    this.frontGroup.addChild(factionGlyph);

    // Faction resonance sparkle if active
    if (this.hasBonus) {
      this.bonusSpark = new PIXI.Text({
        text: '✧',
        style: { fontFamily: SERIF, fontSize: 14, fill: '#ffe79e', dropShadow: { color: 0xffc857, blur: 5, distance: 0, alpha: 0.8 } },
      });
      this.bonusSpark.anchor.set(0.5);
      this.bonusSpark.position.set(-hw + 37, -hh + 19);
      this.frontGroup.addChild(this.bonusSpark);
    }

    // Top-right stars + special print seal
    const starsStr = '✦'.repeat(this.card.stars);
    const starsText = new PIXI.Text({
      text: starsStr,
      style: {
        fontFamily: SERIF,
        fontSize: 10.5,
        letterSpacing: 1,
        fill: '#f1d691',
        dropShadow: { color: 0x000000, blur: 4, distance: 1, alpha: 0.9 },
      },
    });
    starsText.anchor.set(1, 0.5);
    starsText.position.set(hw - 11, -hh + 17);
    this.frontGroup.addChild(starsText);

    if (this.treatment !== 'base') {
      const treat = PRINT_TREATMENTS[this.treatment];
      const sealG = new PIXI.Graphics();
      const sx = hw - 20;
      const sy = -hh + 37;
      const sealColor = this.treatment === 'ink' ? 0xc83e2b : 0xcfa34a;
      sealG.roundRect(sx - 11, sy - 9, 22, 18, 4).fill({ color: 0x0b1611, alpha: 0.86 })
        .stroke({ width: 1.2, color: sealColor, alpha: 0.95 });
      this.frontGroup.addChild(sealG);
      const sealTxt = new PIXI.Text({
        text: treat.mark,
        style: { fontFamily: SERIF, fontSize: 11, fill: this.treatment === 'ink' ? '#f49583' : '#f7e1a0', fontWeight: '700' },
      });
      sealTxt.anchor.set(0.5);
      sealTxt.position.set(sx, sy);
      this.frontGroup.addChild(sealTxt);
    }

    // 6. Card Name + Ability Plate
    this.nameText = new PIXI.Text({
      text: this.card.name,
      style: {
        fontFamily: SERIF,
        fontSize: 21,
        fontWeight: '700',
        letterSpacing: 2,
        fill: '#fbf3df',
        dropShadow: { color: 0x000000, blur: 6, distance: 1.5, alpha: 0.95 },
      },
    });
    this.nameText.anchor.set(0.5, 1);
    this.nameText.position.set(0, hh - 52);
    this.frontGroup.addChild(this.nameText);

    this.abilityText = new PIXI.Text({
      text: this.card.ability.label,
      style: {
        fontFamily: SANS,
        fontSize: 10,
        fill: '#d9c698',
        dropShadow: { color: 0x000000, blur: 4, distance: 1, alpha: 0.9 },
      },
    });
    this.abilityText.anchor.set(0.5, 1);
    this.abilityText.position.set(0, hh - 36);
    this.frontGroup.addChild(this.abilityText);

    // Strikethrough line if ability is suppressed in combat
    this.suppressLine = new PIXI.Graphics();
    this.suppressLine.moveTo(-48, hh - 42).lineTo(48, hh - 42).stroke({ width: 2, color: 0xf25c47, alpha: 0.95 });
    this.suppressLine.visible = false;
    this.frontGroup.addChild(this.suppressLine);

    // 7. Sculptural Power (left gold) & Damage (right cinnabar) medallions
    this.powerCoin = this._makeStatMedallion(-hw + 25, hh - 20, '力', String(this.card.power), 0xd8b464, 0x1a150b, '#fff4d2');
    this.damageCoin = this._makeStatMedallion(hw - 25, hh - 20, '傷', String(this.card.damage), 0xd95742, 0x220c09, '#ffdcd4');
    this.frontGroup.addChild(this.powerCoin.group, this.damageCoin.group);

    // Subtle divider flourish between the two coins
    const centerRule = new PIXI.Graphics();
    centerRule.moveTo(-26, hh - 19).lineTo(26, hh - 19).stroke({ width: 1, color: 0xd9c28b, alpha: 0.34 });
    centerRule.circle(0, hh - 19, 2.2).fill({ color: 0xe7cf96, alpha: 0.65 });
    this.frontGroup.addChild(centerRule);

    // 8. Orbiting Jade Pill Motes Container (active when placed on altar)
    this.motesLayer = new PIXI.Container();
    this.motes = [];
    for (let i = 0; i < 12; i++) {
      const m = new PIXI.Graphics();
      m.circle(0, 0, 4.2).fill({ color: 0xffffff, alpha: 0.96 });
      m.circle(0, 0, 8.2).fill({ color: 0xffffff, alpha: 0.32 });
      m.visible = false;
      this.motesLayer.addChild(m);
      this.motes.push(m);
    }
    this.frontGroup.addChild(this.motesLayer);

    // 9. Used seal overlay ("已出") when spent
    this.usedOverlay = new PIXI.Container();
    const usedDim = new PIXI.Graphics();
    usedDim.roundRect(-hw + 2, -hh + 2, CARD_W - 4, CARD_H - 4, CORNER_R - 1).fill({ color: 0x050b08, alpha: 0.56 });
    const usedStamp = new PIXI.Graphics();
    usedStamp.circle(0, -10, 24).fill({ color: 0x091611, alpha: 0.84 }).stroke({ width: 1.5, color: 0x9b8b67, alpha: 0.65 });
    const usedLabel = new PIXI.Text({
      text: '已出',
      style: { fontFamily: SERIF, fontSize: 15, fill: '#b8a883', letterSpacing: 2 },
    });
    usedLabel.anchor.set(0.5);
    usedLabel.position.set(0, -10);
    this.usedOverlay.addChild(usedDim, usedStamp, usedLabel);
    this.usedOverlay.visible = false;
    this.frontGroup.addChild(this.usedOverlay);

    // 10. Collectible Card Sleeve Back (for face-down pack cards & decks)
    this.backBase = new PIXI.Graphics();
    this.backMask = new PIXI.Graphics();
    this.backMask.roundRect(-hw + 2, -hh + 2, CARD_W - 4, CARD_H - 4, CORNER_R - 1).fill({ color: 0xffffff });
    this.backMaterial = new PIXI.TilingSprite({
      texture: getMaterialTexture(this.sleeve.material || 'sajin-lacquer'),
      width: CARD_W,
      height: CARD_H,
    });
    this.backMaterial.position.set(-hw, -hh);
    this.backMaterial.tileScale.set(0.65);
    this.backMaterial.mask = this.backMask;

    this.backGraphic = new PIXI.Graphics();
    this.backChop = new PIXI.Sprite(getChopTexture('行', true));
    this.backChop.anchor.set(0.5);
    this.backChop.position.set(0, -10);
    this.backChop.width = 56;
    this.backChop.height = 56;
    this.backChop.visible = false;

    this.backGlyph = new PIXI.Text({
      text: '契',
      style: { fontFamily: SERIF, fontSize: 30, fontWeight: '700', fill: '#f2d991' },
    });
    this.backGlyph.anchor.set(0.5);
    this.backCaption = new PIXI.Text({
      text: '萬象契',
      style: { fontFamily: SERIF, fontSize: 9.5, letterSpacing: 4, fill: '#cbb682' },
    });
    this.backCaption.anchor.set(0.5);
    this.backCaption.position.set(0, 56);
    this.backGroup.addChild(
      this.backBase, this.backMask, this.backMaterial,
      this.backGraphic, this.backChop, this.backGlyph, this.backCaption,
    );

    this.setSleeve(this.sleeve);
    this.frontGroup.visible = !this.faceDown;
    this.backGroup.visible = this.faceDown;
  }

  setSleeve(sleeve) {
    const sl = sleeve || CARD_SLEEVES[DEFAULT_SLEEVE];
    this.sleeve = sl;
    const hw = CARD_W / 2;
    const hh = CARD_H / 2;
    const g = this.backGraphic;
    this.backBase.clear();
    this.backBase.roundRect(-hw, -hh, CARD_W, CARD_H, CORNER_R).fill({ color: sl.baseColor });
    this.backMaterial.texture = getMaterialTexture(sl.material || 'sajin-lacquer');
    this.backMaterial.alpha = sl.light ? 0.95 : 0.85;

    g.clear();
    // Double gilded border & inner satin frame
    g.roundRect(-hw, -hh, CARD_W, CARD_H, CORNER_R)
      .stroke({ width: 2.2, color: sl.borderColor, alpha: 0.94 });
    g.roundRect(-hw + 8, -hh + 8, CARD_W - 16, CARD_H - 16, CORNER_R - 4)
      .fill({ color: sl.midColor, alpha: sl.light ? 0.36 : 0.42 })
      .stroke({ width: 1.1, color: sl.borderColor, alpha: 0.56 });
    g.roundRect(-hw + 14, -hh + 14, CARD_W - 28, CARD_H - 28, CORNER_R - 6)
      .stroke({ width: 0.8, color: sl.accentColor, alpha: 0.35 });

    // Corner Ming key-fret brackets
    const c = 15, o = 10;
    g.moveTo(-hw + o, -hh + o + c).lineTo(-hw + o, -hh + o).lineTo(-hw + o + c, -hh + o)
      .moveTo(hw - o - c, -hh + o).lineTo(hw - o, -hh + o).lineTo(hw - o, -hh + o + c)
      .moveTo(-hw + o, hh - o - c).lineTo(-hw + o, hh - o).lineTo(-hw + o + c, hh - o)
      .moveTo(hw - o - c, hh - o).lineTo(hw - o, hh - o).lineTo(hw - o, hh - o - c)
      .stroke({ width: 1.8, color: sl.borderColor, alpha: 0.82 });

    // Bespoke pattern geometry per release sleeve!
    this.backChop.visible = false;
    this.backGlyph.visible = true;
    if (sl.pattern === 'mountain-seal') {
      g.moveTo(-hw + 14, hh - 16).lineTo(-hw + 14, hh - 56)
        .quadraticCurveTo(-24, hh - 88, 6, hh - 62)
        .quadraticCurveTo(36, hh - 94, hw - 14, hh - 58)
        .lineTo(hw - 14, hh - 16).closePath()
        .fill({ color: sl.borderColor, alpha: 0.22 });
      // Authentic organic cinnabar seal-paste chop (白文印) on Xuan-paper card back!
      this.backChop.texture = getChopTexture(sl.emblemGlyph || '行', true);
      this.backChop.visible = true;
      this.backGlyph.visible = false;
    } else if (sl.pattern === 'flame-octagon') {
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2;
        const a1 = ((i + 3) / 8) * Math.PI * 2;
        g.moveTo(Math.cos(a0) * 52, -10 + Math.sin(a0) * 52)
          .lineTo(Math.cos(a1) * 52, -10 + Math.sin(a1) * 52);
      }
      g.stroke({ width: 1.1, color: sl.accentColor, alpha: 0.55 });
      g.circle(0, -10, 28).fill({ color: sl.baseColor, alpha: 0.92 })
        .stroke({ width: 1.8, color: sl.borderColor, alpha: 0.92 });
    } else if (sl.pattern === 'moon-lattice') {
      g.circle(0, -10, 48).stroke({ width: 1, color: sl.borderColor, alpha: 0.35 });
      g.arc(0, -10, 40, -0.7, 0.7).stroke({ width: 2.2, color: sl.accentColor, alpha: 0.85 });
      g.arc(0, -10, 40, Math.PI - 0.7, Math.PI + 0.7).stroke({ width: 2.2, color: sl.accentColor, alpha: 0.85 });
      g.circle(0, -10, 26).fill({ color: sl.baseColor, alpha: 0.9 })
        .stroke({ width: 1.6, color: sl.borderColor, alpha: 0.85 });
    } else if (sl.pattern === 'blossom-window') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const b = ((i + 3) / 8) * Math.PI * 2;
        g.moveTo(Math.cos(a) * 54, -10 + Math.sin(a) * 54)
          .lineTo(Math.cos(b) * 54, -10 + Math.sin(b) * 54);
      }
      g.stroke({ width: 1, color: sl.borderColor, alpha: 0.42 });
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
        g.circle(Math.cos(a) * 18, -10 + Math.sin(a) * 18, 12).fill({ color: sl.borderColor, alpha: 0.16 });
      }
      g.circle(0, -10, 26).fill({ color: sl.baseColor, alpha: 0.92 })
        .stroke({ width: 1.6, color: sl.accentColor, alpha: 0.9 });
    } else {
      // Classic Ming-gold compass & twin cloud arcs
      g.circle(0, -10, 50).stroke({ width: 1.1, color: sl.borderColor, alpha: 0.4 });
      g.circle(0, -10, 41).stroke({ width: 0.9, color: sl.accentColor, alpha: 0.25 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        g.moveTo(Math.cos(a) * 35, -10 + Math.sin(a) * 35)
          .lineTo(Math.cos(a) * 54, -10 + Math.sin(a) * 54);
      }
      g.stroke({ width: 1.5, color: sl.borderColor, alpha: 0.72 });
      g.circle(0, -10, 26).fill({ color: sl.baseColor, alpha: 0.94 })
        .stroke({ width: 1.8, color: sl.borderColor, alpha: 0.94 });
    }

    this.backGlyph.text = sl.emblemGlyph || '契';
    this.backGlyph.position.set(0, -10);
    this.backGlyph.style.fill = sl.pattern === 'mountain-seal' ? '#fff4d8' : (sl.light ? '#3d2814' : '#f7e4ad');
    this.backCaption.style.fill = sl.light ? '#5e4226' : '#d6c294';
  }

  flipToFace({ duration = 0.44, onReveal = null, onComplete = null, instant = false } = {}) {
    if (!this.faceDown || this.flipState) return;
    if (instant || duration <= 0) {
      this.faceDown = false;
      this.frontGroup.visible = true;
      this.backGroup.visible = false;
      this.body.scale.x = 1;
      this.flipState = null;
      if (onReveal) onReveal();
      if (onComplete) onComplete();
      return;
    }
    this.flipState = { age: 0, duration, swapped: false, onReveal, onComplete };
  }

  completeFlip() {
    if (!this.flipState) return;
    const f = this.flipState;
    this.flipState = null;
    this.body.scale.x = 1;
    if (!f.swapped) {
      f.swapped = true;
      this.faceDown = false;
      this.frontGroup.visible = true;
      this.backGroup.visible = false;
      if (f.onReveal) f.onReveal();
    }
    if (f.onComplete) f.onComplete();
  }

  _drawFrame(g, border, inner) {
    const hw = CARD_W / 2;
    const hh = CARD_H / 2;
    g.clear();
    // Outer lacquer gold border
    g.roundRect(-hw, -hh, CARD_W, CARD_H, CORNER_R).stroke({ width: 2.2, color: border, alpha: 0.92 });
    // Recessed hairline
    g.roundRect(-hw + 4.5, -hh + 4.5, CARD_W - 9, CARD_H - 9, CORNER_R - 3).stroke({ width: 1, color: inner, alpha: 0.62 });

    // Ornate gilded corner brackets for AA / LAA / TR / INK
    if (this.palette.foil) {
      const c = 16;
      const o = 5.5;
      // Top-left, Top-right, Bottom-left, Bottom-right
      g.moveTo(-hw + o, -hh + o + c).lineTo(-hw + o, -hh + o).lineTo(-hw + o + c, -hh + o)
        .moveTo(hw - o - c, -hh + o).lineTo(hw - o, -hh + o).lineTo(hw - o, -hh + o + c)
        .moveTo(-hw + o, hh - o - c).lineTo(-hw + o, hh - o).lineTo(-hw + o + c, hh - o)
        .moveTo(hw - o - c, hh - o).lineTo(hw - o, hh - o).lineTo(hw - o, hh - o - c)
        .stroke({ width: 2, color: border, alpha: 0.95 });
    }
  }

  _makeStatMedallion(x, y, label, val, ringColor, fillColor, textColor) {
    const group = new PIXI.Container();
    group.position.set(x, y);
    const bg = new PIXI.Graphics();
    bg.circle(0, 0, 17).fill({ color: fillColor, alpha: 0.96 })
      .stroke({ width: 1.8, color: ringColor, alpha: 0.95 });
    const valueText = new PIXI.Text({
      text: val,
      style: { fontFamily: SERIF, fontSize: 18, fontWeight: '700', fill: textColor },
    });
    valueText.anchor.set(0.5);
    valueText.position.set(0, -1);

    const tagBg = new PIXI.Graphics();
    tagBg.roundRect(-10, -25, 20, 12, 6).fill({ color: fillColor, alpha: 0.95 })
      .stroke({ width: 1, color: ringColor, alpha: 0.85 });
    const tagText = new PIXI.Text({
      text: label,
      style: { fontFamily: SERIF, fontSize: 8.5, fill: textColor },
    });
    tagText.anchor.set(0.5);
    tagText.position.set(0, -19);

    group.addChild(bg, valueText, tagBg, tagText);
    return { group, bg, valueText };
  }

  setUsed(isUsed) {
    this.used = Boolean(isUsed);
    this.usedOverlay.visible = this.used;
    this.root.cursor = this.used ? 'default' : (this.side === 'player' ? 'grab' : 'pointer');
    this.targetAlpha = this.used ? 0.62 : 1;
  }

  setFury(active) {
    this.fury = Boolean(active);
    const dmg = this.card.damage + (this.fury ? 2 : 0);
    this.damageCoin.valueText.text = String(dmg);
    this.damageCoin.valueText.style.fill = this.fury ? '#ffec9e' : '#ffdcd4';
    this.damageCoin.group.scale.set(this.fury ? 1.24 : 1.0);
  }

  setPills(count) {
    this.pills = Math.max(0, Math.min(12, count | 0));
    for (let i = 0; i < this.motes.length; i++) {
      this.motes[i].visible = i < this.pills;
    }
  }

  setSuppressed(suppressed) {
    this.abilitySuppressed = Boolean(suppressed);
    this.suppressLine.visible = this.abilitySuppressed;
    this.abilityText.alpha = this.abilitySuppressed ? 0.45 : 1;
  }

  setTarget({ x, y, scale, rot, lift, alpha } = {}) {
    if (x !== undefined) this.targetX = x;
    if (y !== undefined) this.targetY = y;
    if (scale !== undefined) this.targetScale = scale;
    if (rot !== undefined) this.targetRot = rot;
    if (lift !== undefined) this.targetLift = lift;
    if (alpha !== undefined) this.targetAlpha = alpha;
  }

  snapToTarget() {
    this.x = this.targetX;
    this.y = this.targetY;
    this.vx = 0;
    this.vy = 0;
    this.scale = this.targetScale;
    this.rot = this.targetRot;
    this.lift = this.targetLift;
    this.root.position.set(this.x, this.y);
    this.root.scale.set(this.scale);
    this.root.rotation = this.rot;
    this.root.alpha = this.targetAlpha;
  }

  update(dt, time, { reducedMotion = false } = {}) {
    if (reducedMotion) {
      // Calm, static placement under reduced motion: zero spring overshoot, breath, idle sheen, or idle holo.
      this.x = this.targetX;
      this.y = this.targetY;
      this.vx = 0;
      this.vy = 0;
      this.scale = this.targetScale;
      this.rot = this.targetRot;
      this.lift = this.targetLift;
      this.root.position.set(this.x, this.y);
      this.root.scale.set(this.scale);
      this.root.rotation = this.rot;
      this.root.alpha = this.targetAlpha;

      if (this.flipState) this.completeFlip();
      this.body.scale.x = 1;
      this.body.skew.x = 0;
      this.body.position.y = -this.lift * 9;

      this.shadow.position.set(this.lift * 4.5, 4 + this.lift * 12);
      this.shadow.scale.set(1 + this.lift * 0.045, 1 + this.lift * 0.045);
      this.shadow.alpha = Math.max(0.22, 0.56 - this.lift * 0.12);

      this.damageCoin.group.scale.set(this.fury ? 1.12 : 1.0);

      let targetAura = 0;
      let auraTint = this.factionHex;
      if (this.fury) {
        targetAura = 0.72;
        auraTint = 0xff4c29;
      } else if (this.pills > 0) {
        targetAura = 0.32 + Math.min(0.45, this.pills * 0.045);
        auraTint = this.pillColor;
      } else if (this.selected || this.announced) {
        targetAura = 0.42;
        auraTint = this.announced ? 0xe07454 : 0xe9cb82;
      } else if (this.hovered && !this.used) {
        targetAura = 0.3;
      }
      this.aura.tint = auraTint;
      this.aura.alpha = targetAura;

      const ringTarget = this.fury ? 0.95 : (this.selected ? 0.85 : (this.hovered && !this.used ? 0.65 : 0));
      this.highlightRing.tint = this.fury ? 0xff6b47 : (this.pills > 0 ? this.pillColor : 0xf7e3a8);
      this.highlightRing.alpha = ringTarget;

      // No idle sheen sweep or idle holo animation under reduced motion.
      this.sheenOffset = 0;
      this.sheen.position.set(0, 0);
      this.sheen.alpha = 0;

      if (this.holoFilter) {
        this.smoothTiltX = 0;
        this.smoothTiltY = 0;
        this.holoFilter.enabled = false;
        const u = this.holoFilter.resources.holoUniforms.uniforms;
        u.uTiltAndParams[0] = 0;
        u.uTiltAndParams[1] = 0;
        u.uTiltAndParams[2] = 0;
        u.uTiltAndParams[3] = 0;
        u.uTimeAndFoil[0] = 0;
      }

      if (this.bonusSpark) this.bonusSpark.scale.set(1);

      if (this.pills > 0) {
        const rx = CARD_W * 0.57;
        const ry = CARD_H * 0.54;
        for (let i = 0; i < this.pills; i++) {
          const angle = (i / this.pills) * Math.PI * 2;
          const m = this.motes[i];
          m.position.set(Math.cos(angle) * rx, Math.sin(angle) * ry);
          m.tint = this.fury ? 0xff8d5c : this.pillColor;
          m.scale.set(1);
        }
      }
      return;
    }

    // 1. Damped spring physics for x/y
    const k = this.dragging ? 440 : this.springStiffness;
    const d = this.dragging ? 28 : this.springDamping;
    const ax = (this.targetX - this.x) * k - this.vx * d;
    const ay = (this.targetY - this.y) * k - this.vy * d;
    this.vx += ax * dt;
    this.vy += ay * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 2. Smooth exponential ease for scale, rotation, lift, alpha
    const rate = 1 - Math.exp(-14 * dt);
    this.scale += (this.targetScale - this.scale) * rate;
    this.lift += (this.targetLift - this.lift) * rate;
    this.root.alpha += (this.targetAlpha - this.root.alpha) * (1 - Math.exp(-10 * dt));

    // Velocity-driven banking tilt (Balatro / Hearthstone physical inertia!)
    const velocityBank = Math.max(-0.28, Math.min(0.28, this.vx * 0.00042));
    const desiredRot = this.targetRot + (this.dragging ? velocityBank : velocityBank * 0.35);
    this.rot += (desiredRot - this.rot) * (1 - Math.exp(-16 * dt));

    // Subtle organic idle breath when active
    const breathY = (!this.used && !this.dragging) ? Math.sin(time * 2.0 + this.phase) * (this.selected ? 2.6 : 1.4) : 0;

    this.root.position.set(this.x, this.y + breathY);
    this.root.scale.set(this.scale);
    this.root.rotation = this.rot;

    // Subtle pseudo-3D tilt skew + 3D flip animation (scale.x 1 -> 0 -> 1)
    let flipLift = 0;
    if (this.flipState) {
      const f = this.flipState;
      f.age += dt;
      const t = Math.min(1, f.age / f.duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const cos = Math.cos(ease * Math.PI);
      this.body.scale.x = Math.max(0.02, Math.abs(cos));
      flipLift = Math.sin(ease * Math.PI) * 1.35;
      if (!f.swapped && ease >= 0.5) {
        f.swapped = true;
        this.faceDown = false;
        this.frontGroup.visible = true;
        this.backGroup.visible = false;
        this.sheenOffset = -1.1; // fresh gleam sweep on reveal!
        if (f.onReveal) f.onReveal();
      }
      if (t >= 1) {
        this.body.scale.x = 1;
        this.flipState = null;
        if (f.onComplete) f.onComplete();
      }
    } else if (this.body.scale.x !== 1) {
      this.body.scale.x = 1;
    }

    const skewTarget = this.dragging
      ? Math.max(-0.08, Math.min(0.08, -this.vx * 0.00012))
      : this.pointerTiltX * 0.045;
    this.body.skew.x += (skewTarget - this.body.skew.x) * rate;
    this.body.position.y = -(this.lift + flipLift) * 9;

    // Dynamic lift shadow
    this.shadow.position.set((this.lift + flipLift) * 4.5, 4 + (this.lift + flipLift) * 12);
    this.shadow.scale.set((1 + (this.lift + flipLift) * 0.045) * this.body.scale.x, 1 + (this.lift + flipLift) * 0.045);
    this.shadow.alpha = Math.max(0.22, 0.56 - this.lift * 0.12);

    // Damage coin spring settle
    if (this.damageCoin.group.scale.x > 1.001) {
      const targetDs = this.fury ? 1.12 : 1.0;
      const ns = this.damageCoin.group.scale.x + (targetDs - this.damageCoin.group.scale.x) * (1 - Math.exp(-10 * dt));
      this.damageCoin.group.scale.set(ns);
    }

    // Aura & border ring animation
    let targetAura = 0;
    let auraTint = this.factionHex;
    if (this.fury) {
      targetAura = 0.72 + Math.sin(time * 9) * 0.18;
      auraTint = 0xff4c29;
    } else if (this.pills > 0) {
      targetAura = 0.32 + Math.min(0.45, this.pills * 0.045) + Math.sin(time * (3 + this.pills * 0.35)) * 0.08;
      auraTint = this.pillColor;
    } else if (this.selected || this.announced) {
      targetAura = 0.42 + Math.sin(time * 3.5) * 0.1;
      auraTint = this.announced ? 0xe07454 : 0xe9cb82;
    } else if (this.hovered && !this.used) {
      targetAura = 0.3;
    }
    this.aura.tint = auraTint;
    this.aura.alpha += (targetAura - this.aura.alpha) * rate;

    const ringTarget = this.fury ? 0.95 : (this.selected ? 0.85 : (this.hovered && !this.used ? 0.65 : 0));
    this.highlightRing.tint = this.fury ? 0xff6b47 : (this.pills > 0 ? this.pillColor : 0xf7e3a8);
    this.highlightRing.alpha += (ringTarget - this.highlightRing.alpha) * rate;

    // Foil / specular sheen sweep + 2.5D Holographic Depth-Parallax & Normal-Mapped Glint!
    const sweepBase = this.palette.foil
      ? Math.sin(time * 1.15 + this.phase) * 0.68
      : Math.sin(time * 0.65 + this.phase) * 0.45;
    const targetSheen = sweepBase + this.pointerTiltX * 0.95 + Math.max(-0.8, Math.min(0.8, this.vx * 0.0012));
    this.sheenOffset += (targetSheen - this.sheenOffset) * (1 - Math.exp(-8 * dt));
    this.sheen.position.set(this.sheenOffset * CARD_W * 0.62, this.sheenOffset * CARD_H * 0.32);
    this.sheen.alpha = this.used ? 0.03 : this.palette.sheenAlpha * (this.hovered || this.dragging || this.inspecting ? 1.65 : 1.0);

    if (this.holoFilter) {
      this.holoFilter.enabled = true;
      const engaged = this.hovered || this.dragging || this.inspecting || this.selected;
      const idleX = Math.sin(time * 1.35 + this.phase) * (this.inspecting ? 0.32 : 0.24);
      const idleY = Math.cos(time * 1.05 + this.phase) * (this.inspecting ? 0.22 : 0.16);
      const velTiltX = Math.max(-0.85, Math.min(0.85, this.vx * 0.0011));
      const desiredX = engaged ? (this.pointerTiltX * 0.95 + velTiltX + idleX * 0.35) : idleX;
      const desiredY = engaged ? (this.pointerTiltY * 0.85 + idleY * 0.35) : idleY;
      const tiltRate = 1 - Math.exp(-11 * dt);
      this.smoothTiltX += (desiredX - this.smoothTiltX) * tiltRate;
      this.smoothTiltY += (desiredY - this.smoothTiltY) * tiltRate;

      const u = this.holoFilter.resources.holoUniforms.uniforms;
      u.uTiltAndParams[0] = Math.max(-1.15, Math.min(1.15, this.smoothTiltX));
      u.uTiltAndParams[1] = Math.max(-1.15, Math.min(1.15, this.smoothTiltY));
      // Deeper parallax pop when inspecting or hovering a special print!
      u.uTiltAndParams[2] = this.inspecting ? 12.5 : (engaged ? 8.5 : 4.2);
      const boost = this.palette.holoBoost || 0.85;
      u.uTiltAndParams[3] = this.used ? 0.12 : boost * (this.inspecting ? 1.15 : (engaged ? 0.95 : 0.58));
      u.uTimeAndFoil[0] = time + this.phase;
    }

    // Resonance spark gentle pulse
    if (this.bonusSpark) {
      this.bonusSpark.scale.set(0.92 + Math.sin(time * 4.2 + this.phase) * 0.16);
    }

    // Orbiting jade pill motes around card perimeter
    if (this.pills > 0) {
      const speed = 1.45 + this.pills * 0.16;
      const rx = CARD_W * 0.57;
      const ry = CARD_H * 0.54;
      for (let i = 0; i < this.pills; i++) {
        const angle = time * speed + (i / this.pills) * Math.PI * 2;
        const m = this.motes[i];
        m.position.set(Math.cos(angle) * rx, Math.sin(angle) * ry);
        m.tint = this.fury ? 0xff8d5c : this.pillColor;
        m.scale.set(0.85 + Math.sin(time * 6 + i) * 0.22);
      }
    }
  }
}
