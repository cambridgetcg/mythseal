/**
 * Mythseal Zero-Dependency Cultural Material & Cosmetic Engine (cultural-materials.mjs).
 *
 * Shared Art Pillar foundation ratified under Council Ballots #18743d (zero_dep_hybrid)
 * and #8e11fc (soft_launch_cosmetics). Zero npm dependencies; runs cleanly in Web, iOS,
 * Android, Electron/Steam, and Node tests.
 *
 * Synthesizes 6 seamless 384x384 procedural East Asian traditional decorative craft surfaces
 * plus organic hand-stamped Yin-Ni vermilion scholar's chops (朱砂印泥閒章) as pure HTMLCanvas
 * elements — directly consumable by WebGL2 `texImage2D` (`sanctuary-webgl.mjs`), Canvas2D
 * `createPattern` (`battle-stage.mjs` / `pack-stage.mjs`), CSS data-URL previews, and PixiJS.
 *
 * Purely cosmetic: zero combat math, zero RNG, zero pay-to-win.
 */

export const COSMETIC_STORAGE_KEY = 'mythseal_cosmetics_v1';
export const DEFAULT_PLAYMAT = 'obsidian';
export const DEFAULT_CARD_SLEEVE = 'ming-gold';
export const MATERIAL_TILE_SIZE = 384;

export const MATERIAL_KEYS = Object.freeze([
  'sajin-lacquer',
  'xuan-paper',
  'tihong-bronze',
  'dunhuang-lapis',
  'suzhou-damask',
  'ge-celadon',
]);

/** 6 release-aligned collectible Playmats (弈席) — bilingual ZH/EN + WebGL2 uniforms + CSS tokens. */
export const PLAYMAT_CATALOG = Object.freeze({
  obsidian: Object.freeze({
    key: 'obsidian',
    setCode: 'CORE',
    material: 'sajin-lacquer',
    chopGlyph: '萬象',
    motif: 'compass',
    lightMode: false,
    ownedByDefault: true,
    unlockRule: 'default',
    name: '玄漆金墨',
    fullName: '玄漆金墨 · 初渡原席',
    nameEn: 'Sajin Obsidian Lacquer',
    craftLabel: '推光灑金黑漆',
    craftLabelEn: 'Burnished Pine-Soot Urushi & 24k Cut Gold',
    rarityLabel: '經典原席',
    rarityLabelEn: 'Core Playmat',
    unlockHint: '初入萬象契即贈 · 永久收藏',
    unlockHintEn: 'Granted upon arrival · Permanent collection',
    lore: '松煙黑漆百層推光，佐以梨子地金粉與碎金羅盤，萬象群英皆以此為起點。',
    loreEn: 'Layered pine-soot lacquer burnished smooth, dusted with suspended Nashiji gold mist and hand-torn gold leaf.',
    shader: Object.freeze({
      baseColor: Object.freeze([0.045, 0.032, 0.024]),
      midColor: Object.freeze([0.115, 0.082, 0.052]),
      goldColor: Object.freeze([0.90, 0.72, 0.38]),
      mistColor: Object.freeze([0.24, 0.16, 0.09]),
      lanternColor: Object.freeze([0.96, 0.72, 0.34]),
      materialStrength: 0.92,
      lightMode: 0,
    }),
    css: Object.freeze({
      bg: 'radial-gradient(ellipse at 50% 42%, #241b14 0%, #120d0a 56%, #070605 100%)',
      ink: 'rgba(14, 11, 9, 0.82)',
      gold: '#f0ce84',
      goldBorder: 'rgba(240, 206, 132, 0.36)',
      text: '#f7efe0',
      muted: 'rgba(247, 239, 224, 0.68)',
      swatch: '#d9a441',
      swatchSecondary: '#1c1510',
    }),
  }),

  scroll: Object.freeze({
    key: 'scroll',
    setCode: 'WX-01',
    material: 'xuan-paper',
    chopGlyph: '西行',
    motif: 'mountain-scroll',
    lightMode: true,
    ownedByDefault: true,
    unlockRule: 'westward-or-default',
    name: '宣紙水墨',
    fullName: '宣紙水墨 · 西行墨卷席',
    nameEn: 'Jingxian Xuan Ink Scroll',
    craftLabel: '古宣簾紋綾裱',
    craftLabelEn: 'Handmade Bamboo-Screen Xuan Paper & Silk Mount',
    rarityLabel: '典藏弈席',
    rarityLabelEn: 'Collector Playmat',
    unlockHint: '西行篇主打典藏席 · 現已開放試用與收藏',
    unlockHintEn: 'WX-01 Westward Collector Playmat · Available now',
    lore: '仿明代山水長卷綾裱古宣，橫密竹簾紋與青檀紙筋間朱砂落印，墨氣氤氳猶見取經遠山。',
    loreEn: 'Anhui handmade bamboo-screen Xuan paper mounted in Ming Lingbiao silk, bearing mulberry fibers and a vermilion scholar chop.',
    shader: Object.freeze({
      baseColor: Object.freeze([0.78, 0.71, 0.58]),
      midColor: Object.freeze([0.91, 0.86, 0.76]),
      goldColor: Object.freeze([0.52, 0.36, 0.19]),
      mistColor: Object.freeze([0.62, 0.55, 0.43]),
      lanternColor: Object.freeze([0.92, 0.78, 0.56]),
      materialStrength: 0.95,
      lightMode: 1,
    }),
    css: Object.freeze({
      bg: 'radial-gradient(ellipse at 50% 42%, #efe5cf 0%, #ded0b2 58%, #c4b28e 100%)',
      ink: 'rgba(244, 236, 219, 0.88)',
      gold: '#3a2717',
      goldBorder: 'rgba(92, 66, 40, 0.38)',
      text: '#261b12',
      muted: 'rgba(58, 39, 23, 0.68)',
      swatch: '#e5d8bc',
      swatchSecondary: '#b5281c',
    }),
  }),

  vermilion: Object.freeze({
    key: 'vermilion',
    setCode: 'EVENT',
    material: 'tihong-bronze',
    chopGlyph: '赤嶺',
    motif: 'flame-crest',
    lightMode: false,
    ownedByDefault: false,
    unlockRule: 'activity:fire-mountain',
    name: '火焰赤席',
    fullName: '火焰赤席 · 丹朱雕漆壇',
    nameEn: 'Ming Tihong Cinnabar Lacquer',
    craftLabel: '剔紅如意雲紋雕漆',
    craftLabelEn: 'Carved Cinnabar Ruyi Cloud-Scroll Lacquer & Bronze',
    rarityLabel: '活動試煉席',
    rarityLabelEn: 'Event Trial Playmat',
    unlockHint: '通關「火焰山」試煉永久解鎖（典藏匣可預覽試用）',
    unlockHintEn: 'Clear the Fire Mountain Trial to unlock permanently',
    lore: '宮廷剔紅百層漆骨深雕如意靈芝雲紋，襯以青銅火盆暗紋，烈火焚心而不折。',
    loreEn: 'Palace-grade carved cinnabar lacquer interlocking in Ruyi cloud volutes over forged temple bronze grain.',
    shader: Object.freeze({
      baseColor: Object.freeze([0.11, 0.028, 0.032]),
      midColor: Object.freeze([0.24, 0.062, 0.058]),
      goldColor: Object.freeze([0.96, 0.64, 0.36]),
      mistColor: Object.freeze([0.38, 0.11, 0.07]),
      lanternColor: Object.freeze([1.0, 0.52, 0.24]),
      materialStrength: 0.94,
      lightMode: 0,
    }),
    css: Object.freeze({
      bg: 'radial-gradient(ellipse at 50% 42%, #3a1114 0%, #1d0709 58%, #0d0304 100%)',
      ink: 'rgba(26, 7, 9, 0.84)',
      gold: '#f5b878',
      goldBorder: 'rgba(245, 184, 120, 0.36)',
      text: '#fceee4',
      muted: 'rgba(252, 238, 228, 0.68)',
      swatch: '#cf4232',
      swatchSecondary: '#2e0a0d',
    }),
  }),

  indigo: Object.freeze({
    key: 'indigo',
    setCode: 'LZ-01',
    material: 'dunhuang-lapis',
    chopGlyph: '蘭若',
    motif: 'crescent-lantern',
    lightMode: false,
    ownedByDefault: false,
    unlockRule: 'set:lz01-preview',
    name: '蘭若月夜',
    fullName: '蘭若月夜 · 敦煌石青席',
    nameEn: 'Dunhuang Lapis Moonlit Mural',
    craftLabel: '敦煌石青壁畫',
    craftLabelEn: 'Crushed Lapis-Azurite Mineral Wash & Gold Pyrite',
    rarityLabel: '聊齋前瞻席',
    rarityLabelEn: 'LZ-01 Preview Playmat',
    unlockHint: 'LZ-01 聊齋志異系列專屬（典藏匣可搶先體驗）',
    unlockHintEn: 'LZ-01 Strange Tales showcase playmat',
    lore: '取莫高窟天然石青石綠礦物研粉暈染，壁面細龜裂間金星閃爍，映照蘭若寺殘月孤燈。',
    loreEn: 'Mogao-inspired crushed lapis lazuli and malachite mineral plaster speckled with natural pyrite gold and hairline craquelure.',
    shader: Object.freeze({
      baseColor: Object.freeze([0.028, 0.048, 0.115]),
      midColor: Object.freeze([0.068, 0.112, 0.235]),
      goldColor: Object.freeze([0.62, 0.82, 1.0]),
      mistColor: Object.freeze([0.14, 0.24, 0.42]),
      lanternColor: Object.freeze([0.64, 0.88, 1.0]),
      materialStrength: 0.92,
      lightMode: 0,
    }),
    css: Object.freeze({
      bg: 'radial-gradient(ellipse at 50% 42%, #13214a 0%, #091026 58%, #040712 100%)',
      ink: 'rgba(10, 16, 38, 0.84)',
      gold: '#9ccbff',
      goldBorder: 'rgba(156, 203, 255, 0.34)',
      text: '#edf4ff',
      muted: 'rgba(237, 244, 255, 0.68)',
      swatch: '#5d9eff',
      swatchSecondary: '#0c1638',
    }),
  }),

  brocade: Object.freeze({
    key: 'brocade',
    setCode: 'HL-01',
    material: 'suzhou-damask',
    chopGlyph: '大觀',
    motif: 'blossom-lattice',
    lightMode: false,
    ownedByDefault: false,
    unlockRule: 'set:hl01-preview',
    name: '大觀花夢',
    fullName: '大觀花夢 · 蘇繡雲錦席',
    nameEn: 'Suzhou Begonia Silk Brocade',
    craftLabel: '雲錦冰裂海棠緞',
    craftLabelEn: 'Satin-Twill Silk Damask & Woven-Gold Begonia Lattice',
    rarityLabel: '紅樓前瞻席',
    rarityLabelEn: 'HL-01 Preview Playmat',
    unlockHint: 'HL-01 紅樓夢系列專屬（典藏匣可搶先體驗）',
    unlockHintEn: 'HL-01 Dream of the Red Chamber showcase playmat',
    lore: '南京雲錦斜紋絳紫素緞，暗織冰裂窗格與四瓣海棠妝花金蕊，落英微動如大觀一夢。',
    loreEn: 'Plum-crimson Nanjing Yunjin satin twill woven with diamond ice-crackle silk lattice and gold-filament begonia medallions.',
    shader: Object.freeze({
      baseColor: Object.freeze([0.095, 0.032, 0.068]),
      midColor: Object.freeze([0.195, 0.072, 0.135]),
      goldColor: Object.freeze([0.96, 0.74, 0.82]),
      mistColor: Object.freeze([0.30, 0.12, 0.21]),
      lanternColor: Object.freeze([0.98, 0.78, 0.62]),
      materialStrength: 0.94,
      lightMode: 0,
    }),
    css: Object.freeze({
      bg: 'radial-gradient(ellipse at 50% 42%, #331426 0%, #1a0913 58%, #0c0408 100%)',
      ink: 'rgba(26, 9, 19, 0.84)',
      gold: '#f2b8ca',
      goldBorder: 'rgba(242, 184, 202, 0.34)',
      text: '#fcf0f4',
      muted: 'rgba(252, 240, 244, 0.68)',
      swatch: '#e082a2',
      swatchSecondary: '#290e1d',
    }),
  }),

  jade: Object.freeze({
    key: 'jade',
    setCode: 'LEGACY',
    material: 'ge-celadon',
    chopGlyph: '忘川',
    motif: 'compass',
    lightMode: false,
    ownedByDefault: true,
    unlockRule: 'default',
    name: '青玉初席',
    fullName: '青玉初席 · 忘川哥窯壇',
    nameEn: 'Song Ge-Ware Celadon Crackle',
    craftLabel: '宋代哥窯金絲鐵線',
    craftLabelEn: 'Song Ge-Ware Porcelain Iron & Gold Crackle Glaze',
    rarityLabel: '山海原初席',
    rarityLabelEn: 'Legacy Celadon Playmat',
    unlockHint: '初入萬象契即贈 · 永久收藏',
    unlockHintEn: 'Granted upon arrival · Permanent collection',
    lore: '仿南宋哥窯深青釉面，窯變自然開片成「金絲鐵線」紋理，溫潤如和田墨玉蘊藏靈光。',
    loreEn: 'Southern Song Ge-ware celadon porcelain glaze featuring organic iron-thread fissures, pooled jade rims, and golden-thread hairline craze.',
    shader: Object.freeze({
      baseColor: Object.freeze([0.028, 0.068, 0.056]),
      midColor: Object.freeze([0.066, 0.138, 0.114]),
      goldColor: Object.freeze([0.86, 0.74, 0.44]),
      mistColor: Object.freeze([0.14, 0.28, 0.23]),
      lanternColor: Object.freeze([0.92, 0.74, 0.38]),
      materialStrength: 0.96,
      lightMode: 0,
    }),
    css: Object.freeze({
      bg: 'radial-gradient(ellipse at 50% 42%, #112922 0%, #081511 58%, #040a08 100%)',
      ink: 'rgba(8, 22, 17, 0.84)',
      gold: '#e6c982',
      goldBorder: 'rgba(230, 201, 130, 0.34)',
      text: '#eaf5ef',
      muted: 'rgba(234, 245, 239, 0.68)',
      swatch: '#52b890',
      swatchSecondary: '#0b221a',
    }),
  }),
});

export const PLAYMAT_ORDER = Object.freeze(['obsidian', 'scroll', 'vermilion', 'indigo', 'brocade', 'jade']);

/** 5 release-aligned collectible Card Sleeves (卡背) — bilingual ZH/EN + matching craft material. */
export const CARD_SLEEVE_CATALOG = Object.freeze({
  'ming-gold': Object.freeze({
    key: 'ming-gold',
    setCode: 'CORE',
    material: 'sajin-lacquer',
    pattern: 'compass-cloud',
    emblemGlyph: '契',
    light: false,
    ownedByDefault: true,
    unlockRule: 'default',
    name: '玄漆雲紋',
    fullName: '玄漆雲紋卡背',
    nameEn: 'Sajin Cloud-Compass Sleeve',
    setLabel: '核心初渡 · 推光灑金',
    setLabelEn: 'CORE · Sajin Lacquer',
    unlockHint: '初入萬象契即贈 · 永久收藏',
    unlockHintEn: 'Granted upon arrival · Permanent collection',
    baseColor: '#110d0a',
    midColor: '#221912',
    borderColor: '#e6c16c',
    accentColor: '#ffdc8a',
    cssBg: 'linear-gradient(145deg, #241a12, #0d0907)',
    swatch: '#e6c16c',
  }),
  'westward-scroll': Object.freeze({
    key: 'westward-scroll',
    setCode: 'WX-01',
    material: 'xuan-paper',
    pattern: 'mountain-seal',
    emblemGlyph: '行',
    light: true,
    ownedByDefault: true,
    unlockRule: 'westward-or-default',
    name: '西行墨龍',
    fullName: '西行墨龍卡背',
    nameEn: 'Westward Xuan-Scroll Sleeve',
    setLabel: '西行篇 · 古宣印泥',
    setLabelEn: 'WX-01 · Xuan Paper & Yin-Ni Chop',
    unlockHint: '西行篇主打卡背 · 現已開放收藏',
    unlockHintEn: 'WX-01 Westward collector sleeve · Available now',
    baseColor: '#e6dac0',
    midColor: '#d1c09c',
    borderColor: '#7d582d',
    accentColor: '#b5281c',
    cssBg: 'linear-gradient(145deg, #efe4cc, #cbb892)',
    swatch: '#b5281c',
  }),
  'fire-phoenix': Object.freeze({
    key: 'fire-phoenix',
    setCode: 'EVENT',
    material: 'tihong-bronze',
    pattern: 'flame-octagon',
    emblemGlyph: '焰',
    light: false,
    ownedByDefault: false,
    unlockRule: 'activity:fire-mountain',
    name: '火焰鳳羽',
    fullName: '火焰鳳羽卡背',
    nameEn: 'Tihong Flame-Brazier Sleeve',
    setLabel: '火焰山 · 剔紅雲紋',
    setLabelEn: 'EVENT · Carved Cinnabar Lacquer',
    unlockHint: '通關「火焰山」試煉解鎖（典藏匣可預覽）',
    unlockHintEn: 'Clear Fire Mountain Trial to unlock',
    baseColor: '#210a0c',
    midColor: '#451417',
    borderColor: '#f2a65a',
    accentColor: '#ff6342',
    cssBg: 'linear-gradient(145deg, #471417, #170607)',
    swatch: '#f26b44',
  }),
  'liaozhai-moon': Object.freeze({
    key: 'liaozhai-moon',
    setCode: 'LZ-01',
    material: 'dunhuang-lapis',
    pattern: 'moon-lattice',
    emblemGlyph: '月',
    light: false,
    ownedByDefault: false,
    unlockRule: 'set:lz01-preview',
    name: '蘭若幽燈',
    fullName: '蘭若幽燈卡背',
    nameEn: 'Dunhuang Lapis Moon Sleeve',
    setLabel: '聊齋篇 · 敦煌石青',
    setLabelEn: 'LZ-01 · Mineral Lapis Mural',
    unlockHint: 'LZ-01 聊齋志異系列專屬',
    unlockHintEn: 'LZ-01 Strange Tales showcase sleeve',
    baseColor: '#0b122b',
    midColor: '#162552',
    borderColor: '#8ec4ff',
    accentColor: '#7ae6ff',
    cssBg: 'linear-gradient(145deg, #172757, #080d20)',
    swatch: '#78bfff',
  }),
  'honglou-petal': Object.freeze({
    key: 'honglou-petal',
    setCode: 'HL-01',
    material: 'suzhou-damask',
    pattern: 'blossom-window',
    emblemGlyph: '夢',
    light: false,
    ownedByDefault: false,
    unlockRule: 'set:hl01-preview',
    name: '絳珠海棠',
    fullName: '絳珠海棠卡背',
    nameEn: 'Suzhou Begonia Damask Sleeve',
    setLabel: '紅樓篇 · 蘇繡雲錦',
    setLabelEn: 'HL-01 · Silk Brocade Damask',
    unlockHint: 'HL-01 紅樓夢系列專屬',
    unlockHintEn: 'HL-01 Red Chamber showcase sleeve',
    baseColor: '#210d17',
    midColor: '#3d192b',
    borderColor: '#f0afc4',
    accentColor: '#ffd796',
    cssBg: 'linear-gradient(145deg, #401a2d, #16070f)',
    swatch: '#e88aa8',
  }),
});

export const CARD_SLEEVE_ORDER = Object.freeze([
  'ming-gold',
  'westward-scroll',
  'fire-phoenix',
  'liaozhai-moon',
  'honglou-petal',
]);

/* ── Deterministic Seeded PRNG & Wrap-Safe Canvas Helpers ── */

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawWrapped(size, x, y, r, drawFn) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
      drawFn(x + ox, y + oy);
    }
  }
}

function createOffscreenCanvas(width, height, { document: doc = globalThis.document, createCanvas = null } = {}) {
  if (typeof createCanvas === 'function') {
    const c = createCanvas(width, height);
    if (c) {
      c.width = width;
      c.height = height;
      return c;
    }
  }
  if (!doc || typeof doc.createElement !== 'function') return null;
  const c = doc.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function paintRadialClouds(ctx, size, rnd, count, rMin, rSpan, colorFn, innerR = 2) {
  for (let i = 0; i < count; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = rMin + rnd() * rSpan;
    drawWrapped(size, x, y, r, (wx, wy) => {
      const g = ctx.createRadialGradient(wx, wy, innerR, wx, wy, r);
      g.addColorStop(0, colorFn(i));
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

/* ── 6 Procedural East Asian Traditional Craft Synthesizers (Pure Canvas2D) ── */

/** 1. Song/Ming Sajin Burnished Black Lacquer w/ Nashiji Gold Mist & Cut Foil (推光灑金黑漆) */
function paintSajinLacquer(ctx, size) {
  const rnd = makeRng(0x5a7101);
  paintRadialClouds(ctx, size, rnd, 32, 34, 68, (i) => (i % 2 === 0 ? 'rgba(148, 92, 38, 0.052)' : 'rgba(28, 16, 8, 0.085)'));

  for (let i = 0; i < 160; i++) {
    const y = rnd() * size;
    const h = 0.5 + rnd() * 1.1;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 224, 166, 0.011)' : 'rgba(0, 0, 0, 0.028)';
    ctx.fillRect(0, y, size, h);
  }

  // Fine Nashiji suspended gold-powder mist (梨子地金粉)
  for (let i = 0; i < 340; i++) {
    const t = rnd() * Math.PI * 2;
    const band = Math.sin(t) * 58 + (rnd() - 0.5) * 90;
    const x = (rnd() * size + size) % size;
    const y = ((x * 0.45 + band) % size + size) % size;
    const sz = 0.6 + rnd() * 1.1;
    ctx.fillStyle = rnd() > 0.45
      ? `rgba(246, 208, 118, ${0.06 + rnd() * 0.11})`
      : `rgba(196, 142, 62, ${0.05 + rnd() * 0.08})`;
    ctx.fillRect(x, y, sz, sz);
  }

  // Hand-torn 24k gold-leaf flakes (切金箔)
  for (let i = 0; i < 54; i++) {
    const cx = rnd() * size;
    const cy = ((cx * 0.45 + (rnd() - 0.5) * 145) % size + size) % size;
    const surface = rnd() > 0.55;
    const r = surface ? (1.1 + rnd() * 2.2) : (0.8 + rnd() * 1.6);
    const rot = rnd() * Math.PI * 2;
    const sides = 4 + Math.floor(rnd() * 3);
    drawWrapped(size, cx, cy, r + 2, (wx, wy) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
        const rad = r * (0.55 + rnd() * 0.55);
        if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fillStyle = surface
        ? `rgba(250, 218, 134, ${0.15 + rnd() * 0.17})`
        : `rgba(182, 128, 52, ${0.07 + rnd() * 0.08})`;
      ctx.fill();
      ctx.restore();
    });
  }
}

/** 2. Anhui Handmade Laid Bamboo-Screen Xuan Paper w/ Mulberry Fibers & Gold Flecks (古宣簾紋灑金) */
function paintXuanPaper(ctx, size) {
  const rnd = makeRng(0x880a02);
  paintRadialClouds(ctx, size, rnd, 40, 36, 78, (i) => (i % 2 === 0 ? 'rgba(134, 102, 62, 0.055)' : 'rgba(255, 251, 240, 0.075)'));

  for (let y = 0; y < size; y += 3.5) {
    const a = 0.022 + (Math.sin(y * 0.7) * 0.5 + 0.5) * 0.016;
    ctx.fillStyle = `rgba(104, 78, 46, ${a.toFixed(4)})`;
    ctx.fillRect(0, y, size, 0.9);
  }
  ctx.fillStyle = 'rgba(116, 86, 50, 0.028)';
  for (let x = 48; x < size; x += 96) {
    ctx.fillRect(x, 0, 1.1, size);
  }

  for (let i = 0; i < 220; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const len = 8 + rnd() * 30;
    const ang = rnd() * Math.PI * 2;
    const curve = (rnd() - 0.5) * 11;
    const ex = Math.cos(ang) * len;
    const ey = Math.sin(ang) * len;
    const cx = ex * 0.5 - Math.sin(ang) * curve;
    const cy = ey * 0.5 + Math.cos(ang) * curve;
    const kind = rnd();
    drawWrapped(size, x, y, len, (wx, wy) => {
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + cx, wy + cy, wx + ex, wy + ey);
      ctx.strokeStyle = kind > 0.52
        ? 'rgba(255, 252, 244, 0.25)'
        : (kind > 0.18 ? 'rgba(116, 86, 50, 0.095)' : 'rgba(84, 58, 32, 0.14)');
      ctx.lineWidth = 0.45 + rnd() * 0.6;
      ctx.stroke();
    });
  }

  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = 'rgba(98, 72, 42, 0.11)';
    ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.2, 0.8 + rnd() * 1.1);
  }
  for (let i = 0; i < 42; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const sz = 1.4 + rnd() * 2.8;
    const rot = rnd() * Math.PI;
    drawWrapped(size, x, y, sz + 2, (wx, wy) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rot);
      ctx.fillStyle = `rgba(196, 146, 52, ${0.15 + rnd() * 0.16})`;
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz * (0.65 + rnd() * 0.55));
      ctx.restore();
    });
  }
}

/** 3. Ming Palace Carved Cinnabar Tihong Ruyi Cloud-Scroll Lacquer & Bronze (剔紅如意雲紋雕漆) */
function paintTihongBronze(ctx, size) {
  const rnd = makeRng(0x710903);
  paintRadialClouds(ctx, size, rnd, 24, 36, 68, (i) => (i % 2 === 0 ? 'rgba(176, 46, 30, 0.06)' : 'rgba(18, 2, 4, 0.11)'));

  const stepX = 96;
  const stepY = 64;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const strokeCarvedPath = (drawPath) => {
    ctx.beginPath();
    drawPath(0, 1.4);
    ctx.strokeStyle = 'rgba(10, 1, 2, 0.34)';
    ctx.lineWidth = 3.8;
    ctx.stroke();

    ctx.beginPath();
    drawPath(0, 0);
    ctx.strokeStyle = 'rgba(156, 34, 24, 0.24)';
    ctx.lineWidth = 2.1;
    ctx.stroke();

    ctx.beginPath();
    drawPath(0, -1.2);
    ctx.strokeStyle = 'rgba(255, 160, 110, 0.095)';
    ctx.lineWidth = 1.05;
    ctx.stroke();
  };

  for (let row = 0; row < size / stepY; row++) {
    for (let col = 0; col < size / stepX; col++) {
      const cx = (col * stepX + (row % 2 === 0 ? 0 : stepX * 0.5)) % size;
      const cy = row * stepY + stepY * 0.5;
      drawWrapped(size, cx, cy, 56, (wx, wy) => {
        strokeCarvedPath((ox, oy) => {
          const x = wx + ox;
          const y = wy + oy;
          ctx.moveTo(x - 46, y + 6);
          ctx.bezierCurveTo(x - 36, y - 20, x - 14, y - 22, x, y - 8);
          ctx.bezierCurveTo(x + 14, y - 22, x + 36, y - 20, x + 46, y + 6);
          ctx.moveTo(x - 26, y - 7);
          ctx.bezierCurveTo(x - 34, y + 6, x - 20, y + 18, x - 12, y + 9);
          ctx.bezierCurveTo(x - 8, y + 4, x - 13, y - 2, x - 18, y + 2);
          ctx.moveTo(x + 26, y - 7);
          ctx.bezierCurveTo(x + 34, y + 6, x + 20, y + 18, x + 12, y + 9);
          ctx.bezierCurveTo(x + 8, y + 4, x + 13, y - 2, x + 18, y + 2);
          ctx.moveTo(x - 10, y + 14);
          ctx.quadraticCurveTo(x, y + 25, x + 10, y + 14);
        });
      });
    }
  }

  for (let i = 0; i < 320; i++) {
    const r = 0.6 + rnd() * 1.4;
    ctx.fillStyle = i % 4 === 0 ? 'rgba(255, 186, 118, 0.065)' : 'rgba(0, 0, 0, 0.11)';
    ctx.fillRect(rnd() * size, rnd() * size, r, r);
  }
}

/** 4. Dunhuang Mineral Lapis Lazuli Plaster & Sutra Indigo (敦煌石青壁畫) */
function paintDunhuangLapis(ctx, size) {
  const rnd = makeRng(0x40a004);
  paintRadialClouds(ctx, size, rnd, 38, 32, 70, (i) => (
    i % 5 === 0
      ? 'rgba(72, 168, 178, 0.048)'
      : (i % 2 === 0 ? 'rgba(108, 160, 248, 0.062)' : 'rgba(5, 8, 24, 0.12)')
  ));

  for (let i = 0; i < 480; i++) {
    const sz = 0.8 + rnd() * 1.6;
    const kind = rnd();
    ctx.fillStyle = kind > 0.85
      ? 'rgba(248, 224, 146, 0.19)'
      : (kind > 0.42 ? 'rgba(164, 206, 255, 0.072)' : 'rgba(3, 6, 18, 0.15)');
    ctx.fillRect(rnd() * size, rnd() * size, sz, sz);
  }

  ctx.lineWidth = 0.8;
  for (let i = 0; i < 24; i++) {
    let x = rnd() * size;
    let y = rnd() * size;
    const pts = [[x, y]];
    const segs = 4 + Math.floor(rnd() * 5);
    for (let s = 0; s < segs; s++) {
      x += (rnd() - 0.5) * 42;
      y += (rnd() - 0.5) * 42;
      pts.push([x, y]);
    }
    drawWrapped(size, pts[0][0], pts[0][1], 110, (wx, wy) => {
      const dx = wx - pts[0][0];
      const dy = wy - pts[0][1];
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0] + dx, pts[k][1] + dy);
      ctx.strokeStyle = 'rgba(190, 220, 255, 0.075)';
      ctx.stroke();
    });
  }
}

/** 5. Nanjing Yunjin / Suzhou Silk Damask & Ice-Crackle Begonia Brocade (雲錦冰裂海棠緞) */
function paintSuzhouDamask(ctx, size) {
  const rnd = makeRng(0x601005);
  ctx.strokeStyle = 'rgba(255, 218, 232, 0.045)';
  ctx.lineWidth = 1;
  for (let d = -size; d < size * 2; d += 5) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + size, size);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.055)';
  for (let d = -size; d < size * 2; d += 10) {
    ctx.beginPath();
    ctx.moveTo(d + 2.5, 0);
    ctx.lineTo(d + size + 2.5, size);
    ctx.stroke();
  }

  const cell = 96;
  ctx.strokeStyle = 'rgba(244, 184, 206, 0.048)';
  ctx.lineWidth = 0.85;
  for (let gx = 0; gx < size; gx += cell) {
    for (let gy = 0; gy < size; gy += cell) {
      const cx = (gx + ((gy / cell) % 2 === 0 ? cell * 0.5 : 0)) % size;
      const cy = gy + cell * 0.5;
      drawWrapped(size, cx, cy, cell * 0.6, (wx, wy) => {
        ctx.beginPath();
        ctx.moveTo(wx, wy - cell * 0.5);
        ctx.lineTo(wx + cell * 0.5, wy);
        ctx.lineTo(wx, wy + cell * 0.5);
        ctx.lineTo(wx - cell * 0.5, wy);
        ctx.closePath();
        ctx.stroke();
      });
    }
  }

  for (let gx = 0; gx < size; gx += cell) {
    for (let gy = 0; gy < size; gy += cell) {
      const cx = (gx + ((gy / cell) % 2 === 0 ? cell * 0.5 : 0)) % size;
      const cy = gy + cell * 0.5;
      drawWrapped(size, cx, cy, 28, (wx, wy) => {
        ctx.strokeStyle = 'rgba(250, 192, 212, 0.095)';
        ctx.lineWidth = 1.15;
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(wx + Math.cos(a) * 11, wy + Math.sin(a) * 11, 10.5, a - 1.12, a + 1.12);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(248, 214, 146, 0.085)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(wx, wy, 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(252, 224, 158, 0.14)';
        ctx.beginPath();
        ctx.arc(wx, wy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = 'rgba(250, 218, 154, 0.075)';
    ctx.fillRect(rnd() * size, rnd() * size, 4 + rnd() * 6, 0.85);
  }
}

/** 6. Song Dynasty Ge-Ware Toroidal Voronoi Ice-Crackle Celadon Glaze (宋代哥窯金絲鐵線開片) */
function paintGeCeladon(ctx, size) {
  const half = size * 0.5;
  const rnd = makeRng(0x9e0a06);
  const makeStratifiedSeeds = (grid) => {
    const step = size / grid;
    const out = [];
    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        out.push({
          x: (gx + 0.16 + rnd() * 0.68) * step,
          y: (gy + 0.16 + rnd() * 0.68) * step,
          tint: (rnd() - 0.5) * 14,
        });
      }
    }
    return out;
  };

  const primarySeeds = makeStratifiedSeeds(4);
  const goldSeeds = makeStratifiedSeeds(6);

  if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const twoPiOverSize = (Math.PI * 2) / size;

    const nearestTwo = (wx, wy, seeds) => {
      let d1 = 1e12;
      let d2 = 1e12;
      let bestTint = 0;
      for (let i = 0; i < seeds.length; i++) {
        const s = seeds[i];
        let dx = Math.abs(wx - s.x);
        if (dx > half) dx = size - dx;
        let dy = Math.abs(wy - s.y);
        if (dy > half) dy = size - dy;
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          bestTint = s.tint;
        } else if (d < d2) {
          d2 = d;
        }
      }
      return { edge: Math.sqrt(d2) - Math.sqrt(d1), tint: bestTint };
    };

    for (let y = 0; y < size; y++) {
      const ay = y * twoPiOverSize;
      const sinY2 = Math.sin(ay * 2);
      const cosY3 = Math.cos(ay * 3);
      for (let x = 0; x < size; x++) {
        const ax = x * twoPiOverSize;
        let wx = x + sinY2 * 4.8 + Math.cos(ax * 2 + ay * 2) * 2.6;
        let wy = y + Math.cos(ax * 2) * 4.8 + Math.sin(ax * 3 - ay * 2) * 2.4 + cosY3 * 1.4;
        wx = ((wx % size) + size) % size;
        wy = ((wy % size) + size) % size;

        const p = nearestTwo(wx, wy, primarySeeds);
        const g = nearestTwo(wx, wy, goldSeeds);
        let r = 0;
        let gr = 0;
        let b = 0;
        let a = 0;
        if (p.edge < 2.15) {
          const strength = 1 - p.edge / 2.15;
          r = 4; gr = 14; b = 10; a = Math.round(strength * 92);
        } else if (p.edge < 4.2) {
          const lip = 1 - (p.edge - 2.15) / 2.05;
          r = 166; gr = 232; b = 198; a = Math.round(lip * 22);
        } else if (g.edge < 1.35) {
          const strength = 1 - g.edge / 1.35;
          r = 228; gr = 192; b = 112; a = Math.round(strength * 56);
        } else if (p.tint > 0) {
          r = 140; gr = 216; b = 178; a = Math.round(p.tint * 1.2);
        } else {
          r = 3; gr = 12; b = 8; a = Math.round(-p.tint * 1.4);
        }
        const idx = (y * size + x) * 4;
        data[idx] = r;
        data[idx + 1] = gr;
        data[idx + 2] = b;
        data[idx + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  paintRadialClouds(ctx, size, rnd, 24, 34, 68, (i) => (i % 2 === 0 ? 'rgba(130, 218, 174, 0.048)' : 'rgba(4, 14, 10, 0.065)'), 4);
}

const MATERIAL_PAINTERS = Object.freeze({
  'sajin-lacquer': paintSajinLacquer,
  'xuan-paper': paintXuanPaper,
  'tihong-bronze': paintTihongBronze,
  'dunhuang-lapis': paintDunhuangLapis,
  'suzhou-damask': paintSuzhouDamask,
  'ge-celadon': paintGeCeladon,
});

const materialCanvasCache = new Map();
const materialUrlCache = new Map();
const chopCanvasCache = new Map();

export function clearMaterialCache() {
  materialCanvasCache.clear();
  materialUrlCache.clear();
  chopCanvasCache.clear();
}

/**
 * Synthesize (and cache) a seamless 384x384 procedural HTMLCanvas for any of the 6 craft materials.
 * Returns null cleanly when no DOM canvas is available (e.g. headless Node).
 */
export function buildMaterialCanvas(materialKey = 'sajin-lacquer', { size = MATERIAL_TILE_SIZE, cache = true, document: doc = globalThis.document, createCanvas = null } = {}) {
  const key = MATERIAL_PAINTERS[materialKey] ? materialKey : 'sajin-lacquer';
  const cacheKey = `${key}:${size}`;
  if (cache && !createCanvas && materialCanvasCache.has(cacheKey)) {
    return materialCanvasCache.get(cacheKey);
  }
  const c = createOffscreenCanvas(size, size, { document: doc, createCanvas });
  if (!c) return null;
  const ctx = c.getContext?.('2d');
  if (!ctx) return null;
  MATERIAL_PAINTERS[key](ctx, size);
  if (cache && !createCanvas) materialCanvasCache.set(cacheKey, c);
  return c;
}

/** Data-URL helper for CSS background-image swatches, binder previews, and DOM card backs. */
export function getMaterialDataUrl(materialKey = 'sajin-lacquer', opts = {}) {
  const key = MATERIAL_PAINTERS[materialKey] ? materialKey : 'sajin-lacquer';
  if (!opts.createCanvas && materialUrlCache.has(key)) return materialUrlCache.get(key);
  const c = buildMaterialCanvas(key, opts);
  if (!c || typeof c.toDataURL !== 'function') return null;
  const url = c.toDataURL('image/png');
  if (!opts.createCanvas) materialUrlCache.set(key, url);
  return url;
}

/**
 * Synthesize an authentic organic hand-stamped Yin-Ni vermilion scholar's chop (朱砂印泥閒章).
 * 2-char seals stack vertically in a classic oblong chop (72x116); 1-char seals carve square (96x96).
 */
export function buildCinnabarChopCanvas(glyph = '西行', { inverted = false, cache = true, document: doc = globalThis.document, createCanvas = null } = {}) {
  const safeGlyph = typeof glyph === 'string' && glyph.trim() ? glyph.trim() : '萬象';
  const cacheKey = `${safeGlyph}:${inverted ? 1 : 0}`;
  if (cache && !createCanvas && chopCanvasCache.has(cacheKey)) {
    return chopCanvasCache.get(cacheKey);
  }
  const isTwoChar = safeGlyph.length >= 2;
  const w = isTwoChar ? 72 : 96;
  const h = isTwoChar ? 116 : 96;
  const c = createOffscreenCanvas(w, h, { document: doc, createCanvas });
  if (!c) return null;
  const ctx = c.getContext?.('2d');
  if (!ctx) return null;

  const rnd = makeRng(safeGlyph.charCodeAt(0) * 977 + (inverted ? 17 : 3));
  const vermilion = inverted ? '#b5281c' : '#d94532';
  const drawRect = (x, y, rw, rh, rad) => {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, rw, rh, rad);
    else ctx.rect(x, y, rw, rh);
  };

  if (inverted) {
    ctx.fillStyle = vermilion;
    drawRect(8, 8, w - 16, h - 16, 7);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.font = `700 ${isTwoChar ? 34 : 44}px "Songti TC", "Noto Serif TC", "STSong", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isTwoChar) {
      ctx.fillText(safeGlyph[0], w / 2, h * 0.32);
      ctx.fillText(safeGlyph[1], w / 2, h * 0.69);
    } else {
      ctx.fillText(safeGlyph, w / 2, h / 2 + 1);
    }
  } else {
    ctx.strokeStyle = vermilion;
    ctx.lineWidth = 4.2;
    drawRect(9, 9, w - 18, h - 18, 7);
    ctx.stroke();
    ctx.lineWidth = 1.3;
    drawRect(15, 15, w - 30, h - 30, 4);
    ctx.stroke();
    ctx.fillStyle = vermilion;
    ctx.font = `700 ${isTwoChar ? 31 : 40}px "Songti TC", "Noto Serif TC", "STSong", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isTwoChar) {
      ctx.fillText(safeGlyph[0], w / 2, h * 0.33);
      ctx.fillText(safeGlyph[1], w / 2, h * 0.68);
    } else {
      ctx.fillText(safeGlyph, w / 2, h / 2 + 1);
    }
    ctx.globalCompositeOperation = 'destination-out';
  }

  for (let i = 0; i < 150; i++) {
    const r = 0.6 + rnd() * 1.6;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.14 + rnd() * 0.34})`;
    ctx.fillRect(8 + rnd() * (w - 16), 8 + rnd() * (h - 16), r, r);
  }
  ctx.globalCompositeOperation = 'source-over';
  if (cache && !createCanvas) chopCanvasCache.set(cacheKey, c);
  return c;
}

/* ── Pure Playmat / Sleeve Resolution, Progression Unlocks & Persistence ── */

export function resolvePlaymat(key) {
  return PLAYMAT_CATALOG[key] || PLAYMAT_CATALOG[DEFAULT_PLAYMAT];
}

export function resolveCardSleeve(key) {
  return CARD_SLEEVE_CATALOG[key] || CARD_SLEEVE_CATALOG[DEFAULT_CARD_SLEEVE];
}

/**
 * Derive permanently owned cosmetics from a read-only player profile snapshot.
 * Never mutates profile; zero gameplay or combat effect.
 */
export function resolveUnlockedCosmetics(profile = null) {
  const clearedNodes = new Set(Array.isArray(profile?.cleared) ? profile.cleared : []);
  const fireMountainCleared = Boolean(
    profile?.activities?.['fire-mountain']?.bestClearStage >= 3
    || profile?.activities?.['fire-mountain']?.clears > 0
    || clearedNodes.has('fire-mountain-red')
  );

  const isOwned = (entry) => {
    if (entry.ownedByDefault) return true;
    if (entry.unlockRule === 'activity:fire-mountain') return fireMountainCleared;
    return false;
  };

  const playmats = {};
  for (const key of PLAYMAT_ORDER) {
    playmats[key] = isOwned(PLAYMAT_CATALOG[key]);
  }
  const sleeves = {};
  for (const key of CARD_SLEEVE_ORDER) {
    sleeves[key] = isOwned(CARD_SLEEVE_CATALOG[key]);
  }
  return Object.freeze({
    playmats: Object.freeze(playmats),
    sleeves: Object.freeze(sleeves),
  });
}

export function loadCosmeticLoadout(storage = globalThis.localStorage) {
  const fallback = { playmat: DEFAULT_PLAYMAT, sleeve: DEFAULT_CARD_SLEEVE, syncWithDeck: false };
  if (!storage || typeof storage.getItem !== 'function') return fallback;
  try {
    const raw = storage.getItem(COSMETIC_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      playmat: PLAYMAT_CATALOG[parsed?.playmat] ? parsed.playmat : DEFAULT_PLAYMAT,
      sleeve: CARD_SLEEVE_CATALOG[parsed?.sleeve] ? parsed.sleeve : DEFAULT_CARD_SLEEVE,
      syncWithDeck: Boolean(parsed?.syncWithDeck),
    };
  } catch {
    return fallback;
  }
}

export function saveCosmeticLoadout(loadout, storage = globalThis.localStorage) {
  const normalized = {
    playmat: PLAYMAT_CATALOG[loadout?.playmat] ? loadout.playmat : DEFAULT_PLAYMAT,
    sleeve: CARD_SLEEVE_CATALOG[loadout?.sleeve] ? loadout.sleeve : DEFAULT_CARD_SLEEVE,
    syncWithDeck: Boolean(loadout?.syncWithDeck),
  };
  if (storage && typeof storage.setItem === 'function') {
    try {
      storage.setItem(COSMETIC_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore private-browsing / quota errors cleanly
    }
  }
  return normalized;
}

/** Apply active Playmat CSS custom properties to a root element for instant shell/table theming. */
export function applyPlaymatCssVars(playmatKey, rootEl = globalThis.document?.documentElement) {
  const mat = resolvePlaymat(playmatKey);
  if (!rootEl || !rootEl.style || typeof rootEl.style.setProperty !== 'function') return mat;
  rootEl.dataset && (rootEl.dataset.playmat = mat.key);
  rootEl.style.setProperty('--mythseal-mat-bg', mat.css.bg);
  rootEl.style.setProperty('--mythseal-mat-ink', mat.css.ink);
  rootEl.style.setProperty('--mythseal-mat-gold', mat.css.gold);
  rootEl.style.setProperty('--mythseal-mat-gold-border', mat.css.goldBorder);
  rootEl.style.setProperty('--mythseal-mat-text', mat.css.text);
  rootEl.style.setProperty('--mythseal-mat-muted', mat.css.muted);
  return mat;
}
