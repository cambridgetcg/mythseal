/** Zero-dep East Asian Cultural Material & Cosmetic Engine (6 crafts, Playmats, Sleeves, Yin-Ni chops). */
export const COSMETIC_STORAGE_KEY = 'mythseal_cosmetics_v1';
export const DEFAULT_PLAYMAT = 'obsidian';
export const DEFAULT_CARD_SLEEVE = 'ming-gold';
export const MATERIAL_TILE_SIZE = 384;
export const MATERIAL_KEYS = Object.freeze(['sajin-lacquer', 'xuan-paper', 'tihong-bronze', 'dunhuang-lapis', 'suzhou-damask', 'ge-celadon']);
// Sets whose playmats and sleeves players see. LZ-01 and HL-01 wait until they ship (owner, Decision 31 (a)).
export const SHIPPED_COSMETIC_SETS = Object.freeze(['CORE', 'WX-01', 'EVENT', 'LEGACY']);
export const isCosmeticSetShipped = (setCode) => SHIPPED_COSMETIC_SETS.includes(setCode);

const TAU = Math.PI * 2;
const { cos, sin, abs, min, floor, round, sqrt, PI } = Math;
const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) freeze(v); } return o; };
const hex3 = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgb = (h) => hex3(h).map((c) => +(c / 255).toFixed(3));
const rgbaHex = (h, a) => `rgba(${hex3(h)},${a})`;
const scaleRgb = (v, k) => v.map((c) => +min(1, c * k).toFixed(3));
const scaleHex = (h, k) => '#' + hex3(h).map((c) => min(255, round(c * k)).toString(16).padStart(2, '0')).join('');

// [key, set, material, chop, motif, light, owned, rule, name, nameEn, craft, craftEn, bg0, bg1, gold, text, swatch, str]
const MAT_ROWS = [
  ['obsidian', 'CORE', 'sajin-lacquer', '萬象', 'compass', 0, 1, 'default', '玄漆金墨', 'Sajin Obsidian', '推光灑金黑漆', 'Urushi & Gold', '#241b14', '#120d0a', '#f0ce84', '#f7efe0', '#d9a441', 0.92],
  ['scroll', 'WX-01', 'xuan-paper', '西行', 'mountain-scroll', 1, 1, 'westward-or-default', '宣紙水墨', 'Jingxian Xuan', '古宣簾紋綾裱', 'Laid Xuan & Silk', '#efe5cf', '#ded0b2', '#3a2717', '#261b12', '#e5d8bc', 0.95],
  ['vermilion', 'EVENT', 'tihong-bronze', '赤嶺', 'flame-crest', 0, 0, 'activity:fire-mountain', '火焰赤席', 'Ming Tihong', '剔紅如意雲紋', 'Carved Cinnabar', '#3a1114', '#1d0709', '#f5b878', '#fceee4', '#cf4232', 0.94],
  ['indigo', 'LZ-01', 'dunhuang-lapis', '蘭若', 'crescent-lantern', 0, 0, 'set:lz01-preview', '蘭若月夜', 'Dunhuang Lapis', '敦煌石青壁畫', 'Mineral Lapis', '#13214a', '#091026', '#9ccbff', '#edf4ff', '#5d9eff', 0.92],
  ['brocade', 'HL-01', 'suzhou-damask', '大觀', 'blossom-lattice', 0, 0, 'set:hl01-preview', '大觀花夢', 'Suzhou Brocade', '雲錦冰裂海棠', 'Begonia Damask', '#331426', '#1a0913', '#f2b8ca', '#fcf0f4', '#e082a2', 0.94],
  ['jade', 'LEGACY', 'ge-celadon', '忘川', 'compass', 0, 1, 'default', '青玉初席', 'Ge-Ware Celadon', '哥窯金絲鐵線', 'Ge-Ware Crackle', '#112922', '#081511', '#e6c982', '#eaf5ef', '#52b890', 0.96],
];
const _mats = {};
for (const [key, setCode, material, chopGlyph, motif, lt, owned, unlockRule, name, nameEn, craftLabel, craftLabelEn, bg0, bg1, gold, text, swatch, materialStrength] of MAT_ROWS) {
  const midColor = rgb(bg0), goldColor = rgb(gold), bg2 = scaleHex(bg1, lt ? 0.86 : 0.45);
  _mats[key] = {
    key, setCode, material, chopGlyph, motif, lightMode: Boolean(lt), ownedByDefault: Boolean(owned), unlockRule,
    name, fullName: `${name} · ${craftLabel}`, nameEn, craftLabel, craftLabelEn,
    shader: { baseColor: rgb(bg1), midColor, goldColor, mistColor: scaleRgb(midColor, lt ? 0.72 : 1.55), lanternColor: lt ? scaleRgb(rgb(bg0), 0.96) : scaleRgb(goldColor, 1.08), materialStrength, lightMode: lt },
    css: { bg: `radial-gradient(ellipse at 50% 42%,${bg0} 0%,${bg1} 58%,${bg2} 100%)`, ink: rgbaHex(lt ? '#f4ecdb' : bg1, lt ? 0.88 : 0.84), gold, goldBorder: rgbaHex(gold, 0.36), text, muted: rgbaHex(text, 0.68), swatch, swatchSecondary: bg1 },
  };
}
export const PLAYMAT_CATALOG = freeze(_mats);
// *_CATALOG_ORDER: every entry; *_ORDER: shipped sets only.
const shipped = (order, cat) => Object.freeze(order.filter((k) => isCosmeticSetShipped(cat[k].setCode)));
export const PLAYMAT_CATALOG_ORDER = Object.freeze(MAT_ROWS.map((r) => r[0]));
export const PLAYMAT_ORDER = shipped(PLAYMAT_CATALOG_ORDER, _mats);
export const MATERIALS = PLAYMAT_CATALOG;

// [key, pairedMat, pattern, glyph, name, nameEn, border, accent]
const SLEEVE_ROWS = [
  ['ming-gold', 'obsidian', 'compass-cloud', '契', '玄漆雲紋', 'Sajin Cloud', '#e6c16c', '#ffdc8a'],
  ['westward-scroll', 'scroll', 'mountain-seal', '行', '西行墨龍', 'Westward Xuan', '#7d582d', '#b5281c'],
  ['fire-phoenix', 'vermilion', 'flame-octagon', '焰', '火焰鳳羽', 'Tihong Flame', '#f2a65a', '#ff6342'],
  ['liaozhai-moon', 'indigo', 'moon-lattice', '月', '蘭若幽燈', 'Dunhuang Lapis', '#8ec4ff', '#7ae6ff'],
  ['honglou-petal', 'brocade', 'blossom-window', '夢', '絳珠海棠', 'Suzhou Begonia', '#f0afc4', '#ffd796'],
];
const _sleeves = {};
for (const [key, matId, pattern, emblemGlyph, name, nameEn, borderColor, accentColor] of SLEEVE_ROWS) {
  const m = _mats[matId], baseColor = m.css.swatchSecondary, midColor = scaleHex(baseColor, m.lightMode ? 0.92 : 1.85);
  _sleeves[key] = {
    key, setCode: m.setCode, material: m.material, pattern, emblemGlyph, light: m.lightMode, ownedByDefault: m.ownedByDefault, unlockRule: m.unlockRule,
    name, fullName: `${name}卡背`, nameEn, baseColor, midColor, borderColor, accentColor,
    cssBg: `linear-gradient(145deg,${midColor},${baseColor})`, swatch: m.lightMode ? accentColor : borderColor,
  };
}
export const CARD_SLEEVE_CATALOG = freeze(_sleeves);
export const CARD_SLEEVE_CATALOG_ORDER = Object.freeze(SLEEVE_ROWS.map((r) => r[0]));
export const CARD_SLEEVE_ORDER = shipped(CARD_SLEEVE_CATALOG_ORDER, _sleeves);

const rngOf = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const wrap = (sz, x, y, r, fn) => {
  for (const ox of [-sz, 0, sz]) if (x + ox + r >= 0 && x + ox - r <= sz)
    for (const oy of [-sz, 0, sz]) if (y + oy + r >= 0 && y + oy - r <= sz) fn(x + ox, y + oy);
};
const clouds = (ctx, sz, rnd, n, r0, rS, col, ir = 2) => {
  for (let i = 0; i < n; i++) {
    const x = rnd() * sz, y = rnd() * sz, r = r0 + rnd() * rS;
    wrap(sz, x, y, r, (wx, wy) => {
      const g = ctx.createRadialGradient(wx, wy, ir, wx, wy, r);
      g.addColorStop(0, col(i)); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(wx, wy, r, 0, TAU); ctx.fill();
    });
  }
};
const mkCanvas = (w, h, { document: doc = globalThis.document, createCanvas = null } = {}) => {
  const c = typeof createCanvas === 'function' ? createCanvas(w, h) : doc?.createElement?.('canvas') || null;
  if (c) { c.width = w; c.height = h; }
  return c;
};
const rc = (rgb3, a) => `rgba(${rgb3},${a})`;

const PAINTERS = Object.freeze({
  'sajin-lacquer'(ctx, sz) {
    const rnd = rngOf(0x5a7101);
    clouds(ctx, sz, rnd, 32, 34, 68, (i) => rc(i % 2 ? '28,16,8' : '148,92,38', i % 2 ? 0.085 : 0.052));
    for (let i = 0; i < 160; i++) { ctx.fillStyle = rc(i % 3 ? '0,0,0' : '255,224,166', i % 3 ? 0.028 : 0.011); ctx.fillRect(0, rnd() * sz, sz, 0.5 + rnd() * 1.1); }
    for (let i = 0; i < 340; i++) {
      const x = rnd() * sz, y = ((x * 0.45 + sin(rnd() * TAU) * 58 + (rnd() - 0.5) * 90) % sz + sz) % sz, s = 0.6 + rnd() * 1.1;
      ctx.fillStyle = rnd() > 0.45 ? rc('246,208,118', 0.06 + rnd() * 0.11) : rc('196,142,62', 0.05 + rnd() * 0.08);
      ctx.fillRect(x, y, s, s);
    }
    for (let i = 0; i < 54; i++) {
      const cx = rnd() * sz, cy = ((cx * 0.45 + (rnd() - 0.5) * 145) % sz + sz) % sz, hi = rnd() > 0.55;
      const r = (hi ? 1.1 : 0.8) + rnd() * (hi ? 2.2 : 1.6), rot = rnd() * TAU, n = 4 + floor(rnd() * 3);
      wrap(sz, cx, cy, r + 2, (wx, wy) => {
        ctx.save(); ctx.translate(wx, wy); ctx.rotate(rot); ctx.beginPath();
        for (let k = 0; k < n; k++) { const a = (k / n) * TAU + (rnd() - 0.5) * 0.35, rd = r * (0.55 + rnd() * 0.55); k ? ctx.lineTo(cos(a) * rd, sin(a) * rd) : ctx.moveTo(cos(a) * rd, sin(a) * rd); }
        ctx.closePath(); ctx.fillStyle = hi ? rc('250,218,134', 0.15 + rnd() * 0.17) : rc('182,128,52', 0.07 + rnd() * 0.08); ctx.fill(); ctx.restore();
      });
    }
  },
  'xuan-paper'(ctx, sz) {
    const rnd = rngOf(0x880a02);
    clouds(ctx, sz, rnd, 40, 36, 78, (i) => rc(i % 2 ? '255,251,240' : '134,102,62', i % 2 ? 0.075 : 0.055));
    for (let y = 0; y < sz; y += 3.5) { ctx.fillStyle = rc('104,78,46', +(0.022 + (sin(y * 0.7) * 0.5 + 0.5) * 0.016).toFixed(4)); ctx.fillRect(0, y, sz, 0.9); }
    ctx.fillStyle = rc('116,86,50', 0.028);
    for (let x = 48; x < sz; x += 96) ctx.fillRect(x, 0, 1.1, sz);
    for (let i = 0; i < 220; i++) {
      const x = rnd() * sz, y = rnd() * sz, len = 8 + rnd() * 30, a = rnd() * TAU, cv = (rnd() - 0.5) * 11, k = rnd();
      const ex = cos(a) * len, ey = sin(a) * len, cx = ex * 0.5 - sin(a) * cv, cy = ey * 0.5 + cos(a) * cv;
      wrap(sz, x, y, len, (wx, wy) => {
        ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + cx, wy + cy, wx + ex, wy + ey);
        ctx.strokeStyle = k > 0.52 ? rc('255,252,244', 0.25) : rc(k > 0.18 ? '116,86,50' : '84,58,32', k > 0.18 ? 0.095 : 0.14);
        ctx.lineWidth = 0.45 + rnd() * 0.6; ctx.stroke();
      });
    }
    ctx.fillStyle = rc('98,72,42', 0.11);
    for (let i = 0; i < 90; i++) ctx.fillRect(rnd() * sz, rnd() * sz, 1 + rnd() * 1.2, 0.8 + rnd() * 1.1);
    for (let i = 0; i < 42; i++) {
      const x = rnd() * sz, y = rnd() * sz, s = 1.4 + rnd() * 2.8, rot = rnd() * PI;
      wrap(sz, x, y, s + 2, (wx, wy) => { ctx.save(); ctx.translate(wx, wy); ctx.rotate(rot); ctx.fillStyle = rc('196,146,52', 0.15 + rnd() * 0.16); ctx.fillRect(-s / 2, -s / 2, s, s * (0.65 + rnd() * 0.55)); ctx.restore(); });
    }
  },
  'tihong-bronze'(ctx, sz) {
    const rnd = rngOf(0x710903);
    clouds(ctx, sz, rnd, 24, 36, 68, (i) => rc(i % 2 ? '18,2,4' : '176,46,30', i % 2 ? 0.11 : 0.06));
    ctx.lineCap = ctx.lineJoin = 'round';
    const L = [[1.4, rc('10,1,2', 0.34), 3.8], [0, rc('156,34,24', 0.24), 2.1], [-1.2, rc('255,160,110', 0.095), 1.05]];
    for (let r = 0; r < sz / 64; r++) for (let c = 0; c < sz / 96; c++) {
      wrap(sz, (c * 96 + (r % 2 ? 48 : 0)) % sz, r * 64 + 32, 56, (wx, wy) => {
        for (const [oy, st, lw] of L) {
          const y = wy + oy;
          ctx.beginPath(); ctx.moveTo(wx - 46, y + 6); ctx.bezierCurveTo(wx - 36, y - 20, wx - 14, y - 22, wx, y - 8); ctx.bezierCurveTo(wx + 14, y - 22, wx + 36, y - 20, wx + 46, y + 6);
          for (const d of [-1, 1]) { ctx.moveTo(wx + 26 * d, y - 7); ctx.bezierCurveTo(wx + 34 * d, y + 6, wx + 20 * d, y + 18, wx + 12 * d, y + 9); ctx.bezierCurveTo(wx + 8 * d, y + 4, wx + 13 * d, y - 2, wx + 18 * d, y + 2); }
          ctx.moveTo(wx - 10, y + 14); ctx.quadraticCurveTo(wx, y + 25, wx + 10, y + 14);
          ctx.strokeStyle = st; ctx.lineWidth = lw; ctx.stroke();
        }
      });
    }
    for (let i = 0; i < 320; i++) { const r = 0.6 + rnd() * 1.4; ctx.fillStyle = rc(i % 4 ? '0,0,0' : '255,186,118', i % 4 ? 0.11 : 0.065); ctx.fillRect(rnd() * sz, rnd() * sz, r, r); }
  },
  'dunhuang-lapis'(ctx, sz) {
    const rnd = rngOf(0x40a004);
    clouds(ctx, sz, rnd, 38, 32, 70, (i) => (i % 5 === 0 ? rc('72,168,178', 0.048) : rc(i % 2 ? '5,8,24' : '108,160,248', i % 2 ? 0.12 : 0.062)));
    for (let i = 0; i < 480; i++) { const s = 0.8 + rnd() * 1.6, k = rnd(); ctx.fillStyle = k > 0.85 ? rc('248,224,146', 0.19) : rc(k > 0.42 ? '164,206,255' : '3,6,18', k > 0.42 ? 0.072 : 0.15); ctx.fillRect(rnd() * sz, rnd() * sz, s, s); }
    ctx.lineWidth = 0.8; ctx.strokeStyle = rc('190,220,255', 0.075);
    for (let i = 0; i < 24; i++) {
      let x = rnd() * sz, y = rnd() * sz;
      const pts = [[x, y]], n = 4 + floor(rnd() * 5);
      for (let s = 0; s < n; s++) pts.push([x += (rnd() - 0.5) * 42, y += (rnd() - 0.5) * 42]);
      wrap(sz, pts[0][0], pts[0][1], 110, (wx, wy) => {
        const dx = wx - pts[0][0], dy = wy - pts[0][1];
        ctx.beginPath(); ctx.moveTo(wx, wy);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0] + dx, pts[k][1] + dy);
        ctx.stroke();
      });
    }
  },
  'suzhou-damask'(ctx, sz) {
    const rnd = rngOf(0x601005);
    ctx.lineWidth = 1;
    for (const [st, step, off] of [[rc('255,218,232', 0.045), 5, 0], [rc('0,0,0', 0.055), 10, 2.5]]) {
      ctx.strokeStyle = st;
      for (let d = -sz; d < sz * 2; d += step) { ctx.beginPath(); ctx.moveTo(d + off, 0); ctx.lineTo(d + sz + off, sz); ctx.stroke(); }
    }
    for (let gx = 0; gx < sz; gx += 96) for (let gy = 0; gy < sz; gy += 96) {
      wrap(sz, (gx + ((gy / 96) % 2 ? 0 : 48)) % sz, gy + 48, 58, (wx, wy) => {
        ctx.strokeStyle = rc('244,184,206', 0.048); ctx.lineWidth = 0.85;
        ctx.beginPath(); ctx.moveTo(wx, wy - 48); ctx.lineTo(wx + 48, wy); ctx.lineTo(wx, wy + 48); ctx.lineTo(wx - 48, wy); ctx.closePath(); ctx.stroke();
        ctx.strokeStyle = rc('250,192,212', 0.095); ctx.lineWidth = 1.15;
        for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU; ctx.beginPath(); ctx.arc(wx + cos(a) * 11, wy + sin(a) * 11, 10.5, a - 1.12, a + 1.12); ctx.stroke(); }
        ctx.strokeStyle = rc('248,214,146', 0.085); ctx.lineWidth = 0.85; ctx.beginPath(); ctx.arc(wx, wy, 5.5, 0, TAU); ctx.stroke();
        ctx.fillStyle = rc('252,224,158', 0.14); ctx.beginPath(); ctx.arc(wx, wy, 2.2, 0, TAU); ctx.fill();
      });
    }
    ctx.fillStyle = rc('250,218,154', 0.075);
    for (let i = 0; i < 150; i++) ctx.fillRect(rnd() * sz, rnd() * sz, 4 + rnd() * 6, 0.85);
  },
  'ge-celadon'(ctx, sz) {
    const half = sz * 0.5, rnd = rngOf(0x9e0a06);
    const seeds = (g) => { const st = sz / g, o = []; for (let gy = 0; gy < g; gy++) for (let gx = 0; gx < g; gx++) o.push([(gx + 0.16 + rnd() * 0.68) * st, (gy + 0.16 + rnd() * 0.68) * st, (rnd() - 0.5) * 14]); return o; };
    const pS = seeds(4), gS = seeds(6);
    if (ctx.createImageData && ctx.putImageData) {
      const img = ctx.createImageData(sz, sz), d = img.data, k = TAU / sz;
      const n2 = (wx, wy, S) => {
        let d1 = 1e12, d2 = 1e12, t = 0;
        for (let i = 0; i < S.length; i++) {
          let dx = abs(wx - S[i][0]), dy = abs(wy - S[i][1]);
          if (dx > half) dx = sz - dx;
          if (dy > half) dy = sz - dy;
          const v = dx * dx + dy * dy;
          if (v < d1) { d2 = d1; d1 = v; t = S[i][2]; } else if (v < d2) d2 = v;
        }
        return [sqrt(d2) - sqrt(d1), t];
      };
      for (let y = 0; y < sz; y++) {
        const ay = y * k, sy2 = sin(ay * 2), cy3 = cos(ay * 3);
        for (let x = 0; x < sz; x++) {
          const ax = x * k;
          const wx = ((x + sy2 * 4.8 + cos(ax * 2 + ay * 2) * 2.6) % sz + sz) % sz;
          const wy = ((y + cos(ax * 2) * 4.8 + sin(ax * 3 - ay * 2) * 2.4 + cy3 * 1.4) % sz + sz) % sz;
          const [pe, pt] = n2(wx, wy, pS), [ge] = n2(wx, wy, gS), i = (y * sz + x) * 4;
          const px = pe < 2.15 ? [4, 14, 10, round((1 - pe / 2.15) * 92)]
            : pe < 4.2 ? [166, 232, 198, round((1 - (pe - 2.15) / 2.05) * 22)]
              : ge < 1.35 ? [228, 192, 112, round((1 - ge / 1.35) * 56)]
                : pt > 0 ? [140, 216, 178, round(pt * 1.2)] : [3, 12, 8, round(-pt * 1.4)];
          d[i] = px[0]; d[i + 1] = px[1]; d[i + 2] = px[2]; d[i + 3] = px[3];
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    clouds(ctx, sz, rnd, 24, 34, 68, (i) => rc(i % 2 ? '4,14,10' : '130,218,174', i % 2 ? 0.065 : 0.048), 4);
  },
});

const matCache = new Map(), urlCache = new Map(), chopCache = new Map();
export const clearMaterialCache = () => { matCache.clear(); urlCache.clear(); chopCache.clear(); };
const matKey = (k) => (PAINTERS[k] ? k : (PLAYMAT_CATALOG[k]?.material || 'sajin-lacquer'));

export function buildMaterialCanvas(materialKey = 'sajin-lacquer', { size = MATERIAL_TILE_SIZE, cache = true, document: doc = globalThis.document, createCanvas = null } = {}) {
  const key = matKey(materialKey), ck = `${key}:${size}`;
  if (cache && !createCanvas && matCache.has(ck)) return matCache.get(ck);
  const c = mkCanvas(size, size, { document: doc, createCanvas }), ctx = c?.getContext?.('2d');
  if (!ctx) return null;
  PAINTERS[key](ctx, size);
  if (cache && !createCanvas) matCache.set(ck, c);
  return c;
}
export const renderMaterialCanvas = (id, opts) => buildMaterialCanvas(id, typeof opts === 'number' ? { size: opts } : opts);
export function getMaterialDataUrl(materialKey = 'sajin-lacquer', opts = {}) {
  const key = matKey(materialKey);
  if (!opts.createCanvas && urlCache.has(key)) return urlCache.get(key);
  const url = buildMaterialCanvas(key, opts)?.toDataURL?.('image/png') || null;
  if (url && !opts.createCanvas) urlCache.set(key, url);
  return url;
}

export function buildCinnabarChopCanvas(glyph = '西行', { inverted = false, cache = true, document: doc = globalThis.document, createCanvas = null } = {}) {
  const g = typeof glyph === 'string' && glyph.trim() ? glyph.trim() : '萬象', ck = `${g}:${inverted ? 1 : 0}`;
  if (cache && !createCanvas && chopCache.has(ck)) return chopCache.get(ck);
  const two = g.length >= 2, w = two ? 72 : 96, h = two ? 116 : 96;
  const c = mkCanvas(w, h, { document: doc, createCanvas }), ctx = c?.getContext?.('2d');
  if (!ctx) return null;
  const rnd = rngOf(g.charCodeAt(0) * 977 + (inverted ? 17 : 3)), col = inverted ? '#b5281c' : '#d94532';
  const rr = (x, y, rw, rh, rd) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, rw, rh, rd) : ctx.rect(x, y, rw, rh); };
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (inverted) { ctx.fillStyle = col; rr(8, 8, w - 16, h - 16, 7); ctx.fill(); ctx.globalCompositeOperation = 'destination-out'; }
  else { ctx.strokeStyle = col; ctx.lineWidth = 4.2; rr(9, 9, w - 18, h - 18, 7); ctx.stroke(); ctx.lineWidth = 1.3; rr(15, 15, w - 30, h - 30, 4); ctx.stroke(); ctx.fillStyle = col; }
  ctx.font = `700 ${two ? (inverted ? 34 : 31) : (inverted ? 44 : 40)}px "Songti TC","Noto Serif TC","STSong",serif`;
  two ? (ctx.fillText(g[0], w / 2, h * 0.325), ctx.fillText(g[1], w / 2, h * 0.685)) : ctx.fillText(g, w / 2, h / 2 + 1);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 150; i++) { const r = 0.6 + rnd() * 1.6; ctx.fillStyle = rc('0,0,0', 0.14 + rnd() * 0.34); ctx.fillRect(8 + rnd() * (w - 16), 8 + rnd() * (h - 16), r, r); }
  ctx.globalCompositeOperation = 'source-over';
  if (cache && !createCanvas) chopCache.set(ck, c);
  return c;
}

// Unknown or unshipped keys (an old save may hold one) resolve to the default.
export const resolvePlaymat = (key) => PLAYMAT_CATALOG[PLAYMAT_ORDER.includes(key) ? key : DEFAULT_PLAYMAT];
export const resolveCardSleeve = (key) => CARD_SLEEVE_CATALOG[CARD_SLEEVE_ORDER.includes(key) ? key : DEFAULT_CARD_SLEEVE];
export function resolveUnlockedCosmetics(profile = null) {
  const cl = new Set(Array.isArray(profile?.cleared) ? profile.cleared : []);
  // v5 profiles record Fire Mountain under expansion.fireMountain (progression.mjs); older shapes kept.
  const fmV5 = profile?.expansion?.fireMountain;
  const fm = Boolean(fmV5?.firstClear || Number(fmV5?.clears) > 0
    || profile?.activities?.['fire-mountain']?.bestClearStage >= 3 || profile?.activities?.['fire-mountain']?.clears > 0 || cl.has('fire-mountain-red'));
  const owns = (e) => Boolean(isCosmeticSetShipped(e.setCode) && (e.ownedByDefault || (e.unlockRule === 'activity:fire-mountain' && fm)));
  const playmats = {}, sleeves = {};
  for (const k of PLAYMAT_CATALOG_ORDER) playmats[k] = owns(PLAYMAT_CATALOG[k]);
  for (const k of CARD_SLEEVE_CATALOG_ORDER) sleeves[k] = owns(CARD_SLEEVE_CATALOG[k]);
  return freeze({ playmats, sleeves });
}
const normLoadout = (p) => ({
  playmat: resolvePlaymat(p?.playmat).key,
  sleeve: resolveCardSleeve(p?.sleeve).key,
  syncWithDeck: Boolean(p?.syncWithDeck),
});
export const loadCosmeticLoadout = (storage = globalThis.localStorage) => { try { return normLoadout(JSON.parse(storage?.getItem?.(COSMETIC_STORAGE_KEY) || 'null')); } catch { return normLoadout(null); } };
export const saveCosmeticLoadout = (loadout, storage = globalThis.localStorage) => { const n = normLoadout(loadout); try { storage?.setItem?.(COSMETIC_STORAGE_KEY, JSON.stringify(n)); } catch {} return n; };
export function applyPlaymatCssVars(playmatKey, rootEl = globalThis.document?.documentElement) {
  const mat = resolvePlaymat(playmatKey);
  if (!rootEl?.style?.setProperty) return mat;
  if (rootEl.dataset) rootEl.dataset.playmat = mat.key;
  for (const [p, v] of [['bg', mat.css.bg], ['ink', mat.css.ink], ['gold', mat.css.gold], ['gold-border', mat.css.goldBorder], ['text', mat.css.text], ['muted', mat.css.muted]]) {
    rootEl.style.setProperty(`--mythseal-mat-${p}`, v);
  }
  return mat;
}
