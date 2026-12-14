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
  PLAYMAT_CATALOG_ORDER,
  PLAYMAT_ORDER,
  MATERIALS,
  CARD_SLEEVE_CATALOG,
  CARD_SLEEVE_CATALOG_ORDER,
  CARD_SLEEVE_ORDER,
  SHIPPED_COSMETIC_SETS,
  isCosmeticSetShipped,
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
  assert.equal(PLAYMAT_CATALOG_ORDER.length, 6);
  assert.equal(CARD_SLEEVE_CATALOG_ORDER.length, 5);
  assert.equal(MATERIAL_KEYS.length, 6);

  // The catalogue keeps every entry, shipped or not, so a set can be turned on later.
  for (const key of PLAYMAT_CATALOG_ORDER) {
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

  for (const key of CARD_SLEEVE_CATALOG_ORDER) {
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

test('Fire Mountain cosmetics unlock from v5 profiles (expansion.fireMountain), as progression.mjs records the clear', () => {
  const notYet = resolveUnlockedCosmetics(Object.freeze({ cleared: [], expansion: Object.freeze({ fireMountain: Object.freeze({ firstClear: false, clears: 0 }) }) }));
  assert.equal(notYet.playmats.vermilion, false);
  assert.equal(notYet.sleeves['fire-phoenix'], false);
  const firstClear = resolveUnlockedCosmetics(Object.freeze({ cleared: [], expansion: Object.freeze({ fireMountain: Object.freeze({ firstClear: true, clears: 1 }) }) }));
  assert.equal(firstClear.playmats.vermilion, true);
  assert.equal(firstClear.sleeves['fire-phoenix'], true);
  const clearsOnly = resolveUnlockedCosmetics(Object.freeze({ cleared: [], expansion: Object.freeze({ fireMountain: Object.freeze({ clears: 2 }) }) }));
  assert.equal(clearsOnly.playmats.vermilion, true);
});

test('Decision 31 (a): LZ-01 and HL-01 playmats and sleeves stay hidden until their sets ship', () => {
  // One rule decides visibility: the shipped-set list.
  assert.equal(Object.isFrozen(SHIPPED_COSMETIC_SETS), true);
  assert.deepEqual([...SHIPPED_COSMETIC_SETS], ['CORE', 'WX-01', 'EVENT', 'LEGACY']);
  assert.equal(isCosmeticSetShipped('LZ-01'), false);
  assert.equal(isCosmeticSetShipped('HL-01'), false);
  assert.equal(isCosmeticSetShipped(undefined), false);

  // What players can pick is derived from that list alone, so shipping a set is a one-line change.
  assert.equal(Object.isFrozen(PLAYMAT_ORDER), true);
  assert.equal(Object.isFrozen(CARD_SLEEVE_ORDER), true);
  assert.deepEqual([...PLAYMAT_ORDER], ['obsidian', 'scroll', 'vermilion', 'jade']);
  assert.deepEqual([...CARD_SLEEVE_ORDER], ['ming-gold', 'westward-scroll', 'fire-phoenix']);
  for (const key of PLAYMAT_CATALOG_ORDER) {
    assert.equal(PLAYMAT_ORDER.includes(key), SHIPPED_COSMETIC_SETS.includes(PLAYMAT_CATALOG[key].setCode), `${key} visibility follows its set`);
  }
  for (const key of CARD_SLEEVE_CATALOG_ORDER) {
    assert.equal(CARD_SLEEVE_ORDER.includes(key), SHIPPED_COSMETIC_SETS.includes(CARD_SLEEVE_CATALOG[key].setCode), `${key} visibility follows its set`);
  }
  const hidden = [
    ...PLAYMAT_CATALOG_ORDER.filter((key) => !PLAYMAT_ORDER.includes(key)),
    ...CARD_SLEEVE_CATALOG_ORDER.filter((key) => !CARD_SLEEVE_ORDER.includes(key)),
  ];
  assert.deepEqual(hidden, ['indigo', 'brocade', 'liaozhai-moon', 'honglou-petal']);

  // Hidden entries never count as owned, even for a profile that clears everything.
  const everything = Object.freeze({
    cleared: Object.freeze(['fire-mountain-red']),
    activities: Object.freeze({ 'fire-mountain': Object.freeze({ bestClearStage: 3, clears: 9 }) }),
  });
  for (const profile of [null, everything]) {
    const unlocked = resolveUnlockedCosmetics(profile);
    for (const key of ['indigo', 'brocade']) assert.equal(unlocked.playmats[key], false, `${key} not owned`);
    for (const key of ['liaozhai-moon', 'honglou-petal']) assert.equal(unlocked.sleeves[key], false, `${key} not owned`);
  }

  // Resolving a hidden key shows the default, never the hidden item.
  assert.equal(resolvePlaymat('indigo').key, DEFAULT_PLAYMAT);
  assert.equal(resolvePlaymat('brocade').key, DEFAULT_PLAYMAT);
  assert.equal(resolveCardSleeve('liaozhai-moon').key, DEFAULT_CARD_SLEEVE);
  assert.equal(resolveCardSleeve('honglou-petal').key, DEFAULT_CARD_SLEEVE);
  const props = new Map();
  const root = { dataset: {}, style: { setProperty: (k, v) => props.set(k, v) } };
  assert.equal(applyPlaymatCssVars('indigo', root).key, DEFAULT_PLAYMAT);
  assert.equal(root.dataset.playmat, DEFAULT_PLAYMAT);
  assert.equal(props.get('--mythseal-mat-gold'), PLAYMAT_CATALOG[DEFAULT_PLAYMAT].css.gold);
  // Prototype keys are not catalogue entries either.
  assert.equal(resolvePlaymat('__proto__').key, DEFAULT_PLAYMAT);
  assert.equal(resolveCardSleeve('constructor').key, DEFAULT_CARD_SLEEVE);
});

test('Decision 31 (a): a saved loadout naming a hidden cosmetic still loads, as the defaults', () => {
  const stored = JSON.stringify({ playmat: 'indigo', sleeve: 'liaozhai-moon', syncWithDeck: true });
  const bag = new Map([[COSMETIC_STORAGE_KEY, stored]]);
  let writes = 0;
  const memStorage = {
    getItem: (k) => bag.get(k) ?? null,
    setItem: (k, v) => { writes += 1; bag.set(k, String(v)); },
  };
  assert.deepEqual(loadCosmeticLoadout(memStorage), {
    playmat: DEFAULT_PLAYMAT,
    sleeve: DEFAULT_CARD_SLEEVE,
    syncWithDeck: true,
  });
  assert.equal(writes, 0, 'loading never rewrites the stored loadout');
  assert.equal(bag.get(COSMETIC_STORAGE_KEY), stored);

  // A mixed save keeps its shipped half.
  bag.set(COSMETIC_STORAGE_KEY, JSON.stringify({ playmat: 'brocade', sleeve: 'westward-scroll' }));
  assert.deepEqual(loadCosmeticLoadout(memStorage), { playmat: DEFAULT_PLAYMAT, sleeve: 'westward-scroll', syncWithDeck: false });

  // Saving a hidden key stores the default instead.
  const saved = saveCosmeticLoadout({ playmat: 'brocade', sleeve: 'honglou-petal' }, memStorage);
  assert.deepEqual(saved, { playmat: DEFAULT_PLAYMAT, sleeve: DEFAULT_CARD_SLEEVE, syncWithDeck: false });
  assert.deepEqual(JSON.parse(bag.get(COSMETIC_STORAGE_KEY)), saved);
});

// The web Stage page keeps its own binder lists, and Decision 31 (a) covers it too. stage.html
// cannot load this module (it writes the cosmetics key, and the Stage loads no save writer), so
// stage/palettes.mjs carries the same shipped-set list; this test holds the two equal.
test('Decision 31 (a): the Stage binder lists shipped sets only, by the same rule as the Sanctuary', async () => {
  const stage = await import('../stage/palettes.mjs');
  assert.deepEqual([...stage.SHIPPED_COSMETIC_SETS], [...SHIPPED_COSMETIC_SETS], 'one shipped-set list on both pages');
  for (const code of ['CORE', 'WX-01', 'EVENT', 'LEGACY', 'LZ-01', 'HL-01', undefined]) {
    assert.equal(stage.isCosmeticSetShipped(code), isCosmeticSetShipped(code), `set ${code}`);
  }
  // A key both catalogues hold sits in the same set and shares canonical craft metadata.
  assert.deepEqual([...stage.PALETTE_CATALOG_ORDER], [...PLAYMAT_CATALOG_ORDER], 'playmat catalog order parity');
  assert.deepEqual([...stage.SLEEVE_CATALOG_ORDER], [...CARD_SLEEVE_CATALOG_ORDER], 'sleeve catalog order parity');
  for (const key of stage.PALETTE_CATALOG_ORDER) {
    const sMat = stage.PLAYMATS[key];
    const cMat = PLAYMAT_CATALOG[key];
    assert.equal(sMat?.setCode, cMat.setCode, `playmat ${key} set code`);
    assert.equal(sMat?.material, cMat.material, `playmat ${key} material`);
    assert.equal(sMat?.chopGlyph, cMat.chopGlyph, `playmat ${key} chopGlyph`);
    assert.equal(sMat?.motif, cMat.motif, `playmat ${key} motif`);
    assert.equal(sMat?.lightMode, cMat.lightMode, `playmat ${key} lightMode`);
    assert.equal(sMat?.ownedByDefault, cMat.ownedByDefault, `playmat ${key} ownedByDefault`);
    assert.equal(sMat?.craftLabel, cMat.craftLabel, `playmat ${key} craftLabel`);
    assert.doesNotMatch(sMat?.unlockHint || '', /現可試鋪|現可試用/, `playmat ${key} unlockHint stays accurate`);
  }
  for (const key of stage.SLEEVE_CATALOG_ORDER) {
    const sSl = stage.CARD_SLEEVES[key];
    const cSl = CARD_SLEEVE_CATALOG[key];
    assert.equal(sSl?.setCode, cSl.setCode, `sleeve ${key} set code`);
    assert.equal(sSl?.material, cSl.material, `sleeve ${key} material`);
    assert.equal(sSl?.pattern, cSl.pattern, `sleeve ${key} pattern`);
    assert.equal(sSl?.emblemGlyph, cSl.emblemGlyph, `sleeve ${key} emblemGlyph`);
    assert.equal(sSl?.ownedByDefault, cSl.ownedByDefault, `sleeve ${key} ownedByDefault`);
    assert.equal(sSl?.name, cSl.name, `sleeve ${key} name`);
    assert.equal(sSl?.fullName, cSl.fullName, `sleeve ${key} fullName`);
    assert.doesNotMatch(sSl?.unlockHint || '', /現可試鋪|現可試用/, `sleeve ${key} unlockHint stays accurate`);
  }
  // What the Stage lists is its catalogue filtered by this module's rule: nothing hidden, nothing extra.
  assert.equal(Object.isFrozen(stage.PALETTE_ORDER), true);
  assert.equal(Object.isFrozen(stage.SLEEVE_ORDER), true);
  assert.deepEqual([...stage.PALETTE_ORDER], stage.PALETTE_CATALOG_ORDER.filter((key) => isCosmeticSetShipped(stage.PLAYMATS[key].setCode)));
  assert.deepEqual([...stage.SLEEVE_ORDER], stage.SLEEVE_CATALOG_ORDER.filter((key) => isCosmeticSetShipped(stage.CARD_SLEEVES[key].setCode)));
  assert.deepEqual([...stage.PALETTE_ORDER], [...PLAYMAT_ORDER]);
  assert.deepEqual([...stage.SLEEVE_ORDER], [...CARD_SLEEVE_ORDER]);
  for (const key of ['indigo', 'brocade']) assert.equal(stage.PALETTE_ORDER.includes(key), false, `${key} hidden on the Stage`);
  for (const key of ['liaozhai-moon', 'honglou-petal']) assert.equal(stage.SLEEVE_ORDER.includes(key), false, `${key} hidden on the Stage`);

  // A hidden or unknown key shows the default there too.
  assert.equal(stage.resolveStagePalette('indigo').key, stage.DEFAULT_PALETTE);
  assert.equal(stage.resolveStagePalette('brocade').key, stage.DEFAULT_PALETTE);
  assert.equal(stage.resolveStagePalette('__proto__').key, stage.DEFAULT_PALETTE);
  assert.equal(stage.resolveStagePalette('vermilion').key, 'vermilion');
  assert.equal(stage.resolveStageSleeve('liaozhai-moon').key, stage.DEFAULT_SLEEVE);
  assert.equal(stage.resolveStageSleeve('honglou-petal').key, stage.DEFAULT_SLEEVE);
  assert.equal(stage.resolveStageSleeve('constructor').key, stage.DEFAULT_SLEEVE);
  assert.equal(stage.resolveStageSleeve('fire-phoenix').key, 'fire-phoenix');
  assert.equal(stage.DEFAULT_PALETTE, DEFAULT_PLAYMAT);
  assert.equal(stage.DEFAULT_SLEEVE, DEFAULT_CARD_SLEEVE);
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

test('C12: market-core CULTURAL_MATERIAL_IDS match cultural-materials MATERIAL_KEYS and canonicalize legacy slugs', async () => {
  const {
    CrossPlatformMarket,
    CULTURAL_MATERIAL_IDS,
    LEGACY_CULTURAL_MATERIAL_ALIASES,
    canonicalizeCulturalMaterialId,
  } = await import('../market-core.mjs');
  assert.equal(Object.isFrozen(CULTURAL_MATERIAL_IDS), true);
  assert.deepEqual([...CULTURAL_MATERIAL_IDS], ['default', ...MATERIAL_KEYS]);
  for (const [legacy, canonical] of Object.entries(LEGACY_CULTURAL_MATERIAL_ALIASES)) {
    assert.ok(MATERIAL_KEYS.includes(canonical), `legacy alias ${legacy} -> ${canonical} must target a real MATERIAL_KEY`);
    assert.equal(canonicalizeCulturalMaterialId(legacy), canonical);
    assert.equal(canonicalizeCulturalMaterialId(canonical), canonical);
  }
  assert.equal(canonicalizeCulturalMaterialId('default'), 'default');

  const m = new CrossPlatformMarket();
  m.registerAccount({ accountId: 'p1', handle: 'Tester', platform: 'web' });
  const updated = m.setProfileShowcase({
    actorId: 'p1',
    playmatId: 'tihong-ruyi',
    sleeveId: 'song-celadon',
  });
  assert.equal(updated.playmatId, 'tihong-bronze');
  assert.equal(updated.sleeveId, 'ge-celadon');
  const direct = m.setProfileShowcase({
    actorId: 'p1',
    playmatId: 'suzhou-damask',
    sleeveId: 'ge-celadon',
  });
  assert.equal(direct.playmatId, 'suzhou-damask');
  assert.equal(direct.sleeveId, 'ge-celadon');
});

test('zero-dep cultural-materials.mjs stays strictly within Art Pillar payload budget (< 7.5 KiB gzipped)', () => {
  const src = readFileSync(new URL('../cultural-materials.mjs', import.meta.url));
  const gzBytes = gzipSync(src, { level: 6 }).length;
  assert.ok(gzBytes < 7680, `cultural-materials.mjs gzip size ${gzBytes} B exceeds 7680 B budget`);
});
