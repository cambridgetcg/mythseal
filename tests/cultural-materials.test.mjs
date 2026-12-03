import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import {
  COSMETIC_STORAGE_KEY,
  DEFAULT_PLAYMAT,
  DEFAULT_CARD_SLEEVE,
  MATERIAL_TILE_SIZE,
  MATERIAL_KEYS,
  PLAYMAT_CATALOG,
  PLAYMAT_ORDER,
  MATERIALS,
  CARD_SLEEVE_CATALOG,
  CARD_SLEEVE_ORDER,
  buildMaterialCanvas,
  renderMaterialCanvas,
  buildCinnabarChopCanvas,
  getMaterialDataUrl,
  clearMaterialCache,
  resolvePlaymat,
  resolveCardSleeve,
  resolveUnlockedCosmetics,
  loadCosmeticLoadout,
  saveCosmeticLoadout,
  applyPlaymatCssVars,
} from '../cultural-materials.mjs';

function makeMockCanvasFactory() {
  return (w, h) => {
    const ops = [];
    let lastImageData = null;
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalCompositeOperation: 'source-over',
      save() { ops.push('save'); },
      restore() { ops.push('restore'); },
      translate() {},
      rotate() {},
      beginPath() { ops.push('beginPath'); },
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      rect() {},
      roundRect() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      fill() { ops.push('fill'); },
      stroke() { ops.push('stroke'); },
      fillRect() { ops.push('fillRect'); },
      fillText(t) { ops.push(`text:${t}`); },
      createRadialGradient() {
        return { addColorStop() {} };
      },
      createImageData(iw, ih) {
        return { width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) };
      },
      putImageData(img) {
        lastImageData = img;
        ops.push('putImageData');
      },
    };
    return {
      width: w,
      height: h,
      ops,
      getImageData: () => lastImageData,
      getContext(type) { return type === '2d' ? ctx : null; },
      toDataURL() { return `data:image/png;base64,mock_${w}x${h}_${ops.length}`; },
    };
  };
}

test('playmat & sleeve catalogs are frozen, bilingual, zero-P2W, and have valid WebGL2 shader uniforms', () => {
  assert.equal(Object.isFrozen(PLAYMAT_CATALOG), true);
  assert.equal(Object.isFrozen(CARD_SLEEVE_CATALOG), true);
  assert.equal(PLAYMAT_ORDER.length, 6);
  assert.equal(CARD_SLEEVE_ORDER.length, 5);
  assert.equal(MATERIAL_KEYS.length, 6);

  for (const key of PLAYMAT_ORDER) {
    const mat = PLAYMAT_CATALOG[key];
    assert.equal(mat.key, key);
    assert.ok(MATERIAL_KEYS.includes(mat.material), `${key} references valid material`);
    assert.ok(mat.name.length >= 2 && mat.nameEn.length >= 4);
    assert.ok(mat.craftLabel.length >= 4 && mat.craftLabelEn.length >= 6);
    assert.ok(mat.chopGlyph.length >= 1 && mat.chopGlyph.length <= 2);
    // Strict zero-P2W guard: never carry combat stat modifiers
    for (const forbidden of ['atk', 'hp', 'damage', 'power', 'bonusPower', 'pillBonus']) {
      assert.equal(Object.hasOwn(mat, forbidden), false, `${key} must stay purely cosmetic`);
    }
    for (const vecKey of ['baseColor', 'midColor', 'goldColor', 'mistColor', 'lanternColor']) {
      const vec = mat.shader[vecKey];
      assert.equal(vec.length, 3);
      for (const ch of vec) {
        assert.ok(ch >= 0 && ch <= 1, `${key}.shader.${vecKey} channels must be normalized [0,1]`);
      }
    }
  }

  for (const key of CARD_SLEEVE_ORDER) {
    const sl = CARD_SLEEVE_CATALOG[key];
    assert.equal(sl.key, key);
    assert.ok(MATERIAL_KEYS.includes(sl.material));
    assert.ok(sl.name.length >= 2 && sl.nameEn.length >= 4);
    assert.equal(Object.hasOwn(sl, 'power'), false);
  }
});

test('all 6 East Asian material synthesizers execute cleanly and ge-celadon populates toroidal Voronoi glaze pixels', () => {
  clearMaterialCache();
  const factory = makeMockCanvasFactory();

  for (const matKey of MATERIAL_KEYS) {
    const canvas = buildMaterialCanvas(matKey, { size: 64, createCanvas: factory });
    assert.ok(canvas, `${matKey} returns a canvas`);
    assert.equal(canvas.width, 64);
    assert.equal(canvas.height, 64);
    assert.ok(canvas.ops.length > 20, `${matKey} executes paint ops`);

    if (matKey === 'ge-celadon') {
      const img = canvas.getImageData();
      assert.ok(img && img.data.length === 64 * 64 * 4);
      let ironCracks = 0;
      let goldCracks = 0;
      for (let i = 0; i < img.data.length; i += 4) {
        const [r, g, b, a] = [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
        if (r === 4 && g === 14 && b === 10 && a > 0) ironCracks += 1;
        if (r === 228 && g === 192 && b === 112 && a > 0) goldCracks += 1;
      }
      assert.ok(ironCracks > 10, 'ge-celadon must synthesize dark iron-thread Voronoi cracks (鐵線)');
      assert.ok(goldCracks > 10, 'ge-celadon must synthesize golden-thread Voronoi craze (金絲)');
    }
  }

  const dataUrl = getMaterialDataUrl('xuan-paper', { size: 64, createCanvas: factory });
  assert.match(dataUrl, /^data:image\/png;base64,/);

  // Verify mythseal-steam drop-in aliases
  assert.equal(MATERIALS, PLAYMAT_CATALOG);
  const aliased = renderMaterialCanvas('scroll', { size: 64, createCanvas: factory });
  assert.ok(aliased && aliased.width === 64);
});

test('organic Yin-Ni scholar chops render 2-char vertical oblong (72x116) and 1-char square (96x96)', () => {
  const factory = makeMockCanvasFactory();
  const twoChar = buildCinnabarChopCanvas('西行', { inverted: true, createCanvas: factory });
  assert.equal(twoChar.width, 72);
  assert.equal(twoChar.height, 116);
  assert.ok(twoChar.ops.includes('text:西') && twoChar.ops.includes('text:行'));

  const oneChar = buildCinnabarChopCanvas('行', { inverted: false, createCanvas: factory });
  assert.equal(oneChar.width, 96);
  assert.equal(oneChar.height, 96);
  assert.ok(oneChar.ops.includes('text:行'));
});

test('headless Node environment returns null safely without DOM', () => {
  clearMaterialCache();
  assert.equal(buildMaterialCanvas('sajin-lacquer', { document: null }), null);
  assert.equal(buildCinnabarChopCanvas('萬象', { document: null }), null);
  assert.equal(getMaterialDataUrl('ge-celadon', { document: null }), null);
  assert.equal(MATERIAL_TILE_SIZE, 384);
});

test('resolveUnlockedCosmetics derives Fire Mountain Trial rewards without mutating profile', () => {
  const fresh = resolveUnlockedCosmetics(null);
  assert.equal(fresh.playmats.obsidian, true);
  assert.equal(fresh.playmats.scroll, true);
  assert.equal(fresh.playmats.jade, true);
  assert.equal(fresh.playmats.vermilion, false);
  assert.equal(fresh.sleeves['fire-phoenix'], false);

  const clearedProfile = Object.freeze({
    cleared: Object.freeze(['fire-mountain-red']),
    activities: Object.freeze({ 'fire-mountain': Object.freeze({ bestClearStage: 3, clears: 1 }) }),
  });
  const unlocked = resolveUnlockedCosmetics(clearedProfile);
  assert.equal(unlocked.playmats.vermilion, true);
  assert.equal(unlocked.sleeves['fire-phoenix'], true);
});

test('loadout persistence & CSS custom-property sync handle invalid keys and storage errors cleanly', () => {
  const bag = new Map();
  const memStorage = {
    getItem: (k) => bag.get(k) ?? null,
    setItem: (k, v) => bag.set(k, String(v)),
  };

  assert.deepEqual(loadCosmeticLoadout(memStorage), {
    playmat: DEFAULT_PLAYMAT,
    sleeve: DEFAULT_CARD_SLEEVE,
    syncWithDeck: false,
  });

  const saved = saveCosmeticLoadout({ playmat: 'scroll', sleeve: 'westward-scroll', syncWithDeck: true }, memStorage);
  assert.deepEqual(saved, { playmat: 'scroll', sleeve: 'westward-scroll', syncWithDeck: true });
  assert.deepEqual(loadCosmeticLoadout(memStorage), saved);

  // Corrupted storage falls back gracefully
  bag.set(COSMETIC_STORAGE_KEY, '{not-json');
  assert.equal(loadCosmeticLoadout(memStorage).playmat, DEFAULT_PLAYMAT);

  // Unknown keys resolve to defaults
  assert.equal(resolvePlaymat('nonexistent').key, DEFAULT_PLAYMAT);
  assert.equal(resolveCardSleeve('nonexistent').key, DEFAULT_CARD_SLEEVE);

  // Quota-error storage does not throw
  const brokenStorage = { setItem() { throw new Error('QuotaExceededError'); } };
  assert.equal(saveCosmeticLoadout({ playmat: 'jade' }, brokenStorage).playmat, 'jade');

  // CSS var helper sets theme properties cleanly
  const props = new Map();
  const fakeRoot = {
    dataset: {},
    style: { setProperty: (k, v) => props.set(k, v) },
  };
  const mat = applyPlaymatCssVars('scroll', fakeRoot);
  assert.equal(mat.key, 'scroll');
  assert.equal(fakeRoot.dataset.playmat, 'scroll');
  assert.equal(props.get('--mythseal-mat-gold'), '#3a2717');
});

test('zero-dep cultural-materials.mjs stays strictly within Art Pillar payload budget (< 7.5 KiB gzipped)', () => {
  const src = readFileSync(new URL('../cultural-materials.mjs', import.meta.url));
  const gzBytes = gzipSync(src, { level: 6 }).length;
  assert.ok(gzBytes < 7680, `cultural-materials.mjs gzip size ${gzBytes} B exceeds 7680 B budget`);
});
