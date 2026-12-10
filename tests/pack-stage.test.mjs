import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePackTilt,
  computeTearRatio,
  resolveActivePackMode,
  resolvePackCraftStyle,
  shouldHoldSealed,
  createPackStage,
} from '../pack-stage.mjs';

test('computePackTilt maps normalized pointer coordinates into bounded 3D angles and sheen', () => {
  assert.deepEqual(computePackTilt(0.5, 0.5), { rx: 0, ry: 0, mx: 50, my: 50 });
  const topLeft = computePackTilt(0, 0);
  assert.equal(topLeft.rx, 8);
  assert.equal(topLeft.ry, -9);
  assert.equal(topLeft.mx, 0);
  assert.equal(topLeft.my, 0);
  const clamped = computePackTilt(5, -3);
  assert.deepEqual(clamped, { rx: 8, ry: 9, mx: 100, my: 0 });
});

test('computeTearRatio scales horizontal drag smoothly across pack width and clamps to 0..1', () => {
  assert.equal(computeTearRatio(100, 100, 180), 0);
  assert(Math.abs(computeTearRatio(100, 161.2, 180) - 0.5) < 1e-6);
  assert.equal(computeTearRatio(100, 400, 180), 1);
  // Also supports right-to-left swipes smoothly.
  assert(Math.abs(computeTearRatio(200, 138.8, 180) - 0.5) < 1e-6);
});

test('resolveActivePackMode selects the active pack inside boxes and single pack grades cleanly', () => {
  assert.equal(resolveActivePackMode({ kind: 'pack', mode: 'ink' }), 'ink');
  assert.equal(resolveActivePackMode({
    kind: 'box',
    mode: 'box',
    packs: [{ mode: 'ordinary' }, { mode: 'god' }, { mode: 'treasure' }],
  }, 1), 'god');
  assert.equal(resolveActivePackMode({
    kind: 'box',
    mode: 'box',
    packs: [{ mode: 'ordinary' }, { mode: 'god' }],
  }, 99), 'god');
  assert.equal(resolveActivePackMode(null), 'ordinary');
});

test('shouldHoldSealed holds fresh packs/tickets/boxes for tactile tear while auto-opening fast/reduced/recovered/single-card grants', () => {
  assert.equal(shouldHoldSealed({ kind: 'pack' }), true);
  assert.equal(shouldHoldSealed({ kind: 'ticket' }), true);
  assert.equal(shouldHoldSealed({ kind: 'box' }), true);
  assert.equal(shouldHoldSealed({ kind: 'redeem' }), false);
  assert.equal(shouldHoldSealed({ kind: 'story' }), false);
  assert.equal(shouldHoldSealed({ kind: 'pack' }, { recovered: true }), false);
  assert.equal(shouldHoldSealed({ kind: 'pack' }, { reducedMotion: true }), false);
  assert.equal(shouldHoldSealed({ kind: 'pack' }, { pace: 'fast' }), false);
});

test('createPackStage stays safely inert under synthetic Node DOM harnesses', () => {
  const stage = createPackStage({ root: null, receipt: { kind: 'pack', mode: 'aa' }, document: {}, window: {} });
  assert.doesNotThrow(() => stage.sync());
  assert.doesNotThrow(() => stage.destroy());
});

test('resolvePackCraftStyle maps equipped Playmat and Card Sleeve to pack ritual visual tokens', () => {
  const def = resolvePackCraftStyle();
  assert.equal(def.playmat, 'obsidian');
  assert.equal(def.sleeve, 'ming-gold');
  assert.equal(def.chopGlyph, '萬象');
  assert.equal(def.sleeveLight, false);

  const flame = resolvePackCraftStyle({ playmat: 'vermilion', sleeve: 'fire-phoenix' });
  assert.equal(flame.chopGlyph, '赤嶺');
  assert.equal(flame.sleeveMaterial, 'tihong-bronze');
  assert.equal(flame.sleeveBorder, '#f2a65a');

  // Decision 31 (a): LZ-01 and HL-01 cosmetics stay hidden until those sets ship, so a loadout
  // naming them dresses the pack ritual in the defaults.
  const hidden = resolvePackCraftStyle({ playmat: 'indigo', sleeve: 'liaozhai-moon' });
  assert.equal(hidden.playmat, 'obsidian');
  assert.equal(hidden.sleeve, 'ming-gold');
  assert.equal(hidden.chopGlyph, '萬象');
  assert.notEqual(hidden.sleeveMaterial, 'dunhuang-lapis');

  const scroll = resolvePackCraftStyle({ playmat: 'scroll', sleeve: 'westward-scroll' });
  assert.equal(scroll.chopGlyph, '西行');
  assert.equal(scroll.chopInverted, true);
  assert.equal(scroll.sleeveLight, true);
});
