import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBattleStage,
  mapGamepadBattleButton,
  pillCountFromTrayRatio,
  resolveBattleCraftAttrs,
} from '../battle-stage.mjs';

test('pillCountFromTrayRatio maps pointer positions cleanly across 12 jade capsules', () => {
  assert.equal(pillCountFromTrayRatio(0, 12), 0);
  assert.equal(pillCountFromTrayRatio(0.02, 12), 0);
  assert.equal(pillCountFromTrayRatio(0.08, 12), 1);
  assert.equal(pillCountFromTrayRatio(0.5, 12), 6);
  assert.equal(pillCountFromTrayRatio(1, 12), 12);
  assert.equal(pillCountFromTrayRatio(0.95, 5), 5, 'caps at remaining available pills');
  assert.equal(pillCountFromTrayRatio(0.5, 0), 0);
});

test('mapGamepadBattleButton covers Steam Deck/Xbox planning and modal controls', () => {
  assert.equal(mapGamepadBattleButton(14), 'card-prev');
  assert.equal(mapGamepadBattleButton(15), 'card-next');
  assert.equal(mapGamepadBattleButton(4), 'pill-minus');
  assert.equal(mapGamepadBattleButton(5), 'pill-plus');
  assert.equal(mapGamepadBattleButton(3), 'fury');
  assert.equal(mapGamepadBattleButton(2), 'inspect');
  assert.equal(mapGamepadBattleButton(0), 'commit');
  assert.equal(mapGamepadBattleButton(1), 'battle-menu');

  assert.equal(mapGamepadBattleButton(0, { modalOpen: true, revealAnimating: true }), 'skip-reveal');
  assert.equal(mapGamepadBattleButton(0, { modalOpen: true, revealAnimating: false }), 'modal-primary');
  assert.equal(mapGamepadBattleButton(1, { modalOpen: true }), 'modal-back');
  assert.equal(mapGamepadBattleButton(14, { modalOpen: true }), null);
});

test('createBattleStage stays inert without DOM and tears down cleanly when mounted', () => {
  const inert = createBattleStage({ document: null, window: null, appRoot: null });
  inert.sync();
  inert.destroy();

  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    hidden: false,
    addEventListener(type, fn) { docListeners.set(type, fn); },
    removeEventListener(type) { docListeners.delete(type); },
  };
  let scheduled = null;
  const padButtons = Array.from({ length: 16 }, () => ({ pressed: false }));
  const win = {
    navigator: { getGamepads: () => [{ buttons: padButtons }] },
    requestAnimationFrame(fn) { scheduled = fn; return 1; },
    cancelAnimationFrame() { scheduled = null; },
    addEventListener(type, fn) { winListeners.set(type, fn); },
    removeEventListener(type) { winListeners.delete(type); },
  };
  const clicked = [];
  const fakeFury = { click() { clicked.push('fury'); } };
  const fakeCards = [0, 1, 2, 3].map(i => ({
    getAttribute(attr) { return attr === 'aria-pressed' && i === 0 ? 'true' : 'false'; },
    click() { clicked.push(`card-${i}`); },
  }));
  const fakeTable = { querySelectorAll() { return fakeCards; } };
  const appRoot = {
    querySelector(sel) {
      if (sel.includes('battle-table')) return fakeTable;
      if (sel.includes('fury')) return fakeFury;
      return null;
    },
  };

  const stage = createBattleStage({
    document: doc,
    window: win,
    appRoot,
    overlayRoot: { firstElementChild: null, querySelector() { return null; } },
    isBattleScreen: () => true,
  });

  // Trigger Steam Deck D-Pad Right (15) + Y Fury (3) edge presses
  assert.ok(typeof scheduled === 'function', 'connected gamepad starts polling loop');
  padButtons[15].pressed = true;
  padButtons[3].pressed = true;
  scheduled();
  assert.deepEqual(clicked, ['fury', 'card-1']);

  stage.destroy();
  assert.equal(docListeners.size, 0);
  assert.equal(winListeners.size, 0);
});

test('resolveBattleCraftAttrs maps Playmats and Card Sleeves to Yin-Ni chops and table accents', () => {
  const def = resolveBattleCraftAttrs();
  assert.equal(def.playmat, 'obsidian');
  assert.equal(def.sleeve, 'ming-gold');
  assert.equal(def.chopGlyph, '萬象');
  assert.equal(def.chopInverted, false);

  const scroll = resolveBattleCraftAttrs({ playmat: 'scroll', sleeve: 'westward-scroll' });
  assert.equal(scroll.playmat, 'scroll');
  assert.equal(scroll.sleeve, 'westward-scroll');
  assert.equal(scroll.chopGlyph, '西行');
  assert.equal(scroll.chopInverted, true);
  assert.ok(scroll.matGold.startsWith('#'));

  const vermilion = resolveBattleCraftAttrs({ playmat: 'vermilion', sleeve: 'fire-phoenix' });
  assert.equal(vermilion.chopGlyph, '赤嶺');
  assert.equal(vermilion.sleeveBorder, '#f2a65a');

  // Decision 31 (a): unshipped LZ-01 / HL-01 cosmetics never dress the battle table.
  const hidden = resolveBattleCraftAttrs({ playmat: 'brocade', sleeve: 'honglou-petal' });
  assert.equal(hidden.playmat, 'obsidian');
  assert.equal(hidden.sleeve, 'ming-gold');
  assert.equal(hidden.chopGlyph, '萬象');
});
