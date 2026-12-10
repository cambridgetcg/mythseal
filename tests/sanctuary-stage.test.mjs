import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPRING_PRESETS,
  clamp,
  computeFanPose,
  computeMapCamera,
  computePackRevealLayout,
  computeTableLayout,
  createCardBody,
  createSpring,
  dragVelocityTilt,
  setCardTarget,
  stepCardBody,
  stepSpring,
} from '../motion-springs.mjs';
import {
  COSMETIC_CHANGED_EVENT,
  PACK_MOODS,
  REALM_MOODS,
  clearComposedPlaymatCache,
  composePlaymatTile,
  createSanctuaryStage,
  resolvePlaymatBlend,
  resolvePlaymatShaderPalette,
  resolveStageMood,
} from '../sanctuary-stage.mjs';
import { createSanctuaryBackdrop } from '../sanctuary-webgl.mjs';
import { COSMETIC_STORAGE_KEY, PLAYMAT_ORDER } from '../cultural-materials.mjs';

test('motion-springs converges smoothly, respects reduced-motion snap, and clamps huge dt', () => {
  const spring = createSpring(0);
  spring.target = 100;
  for (let i = 0; i < 120; i += 1) stepSpring(spring, 1 / 60, SPRING_PRESETS.hand);
  assert.equal(spring.value, 100);
  assert.equal(spring.velocity, 0);

  const snapped = createSpring(12);
  snapped.target = -48;
  stepSpring(snapped, 1 / 60, { ...SPRING_PRESETS.hand, snap: true });
  assert.equal(snapped.value, -48);

  const paused = createSpring(0);
  paused.target = 250;
  stepSpring(paused, 12.0, SPRING_PRESETS.lunge);
  assert.ok(Number.isFinite(paused.value) && Math.abs(paused.value) < 600);
});

test('motion-springs card body flip, drag tilt, and responsive layouts stay bounded across viewports', () => {
  const body = createCardBody(10, 20, { flip: 180 });
  setCardTarget(body, { x: 240, y: 180 });
  assert.equal(body.flip.target, 180, 'omitting flip preserves face-down state');
  setCardTarget(body, { flip: 0 });
  for (let i = 0; i < 120; i += 1) stepCardBody(body, 1 / 60, SPRING_PRESETS.hand);
  assert.equal(body.flip.value, 0);
  assert.equal(body.x.value, 240);

  const extreme = dragVelocityTilt(50000, -50000);
  assert.deepEqual(extreme, { rot: 16, tiltY: 22, tiltX: 18 });
  assert.equal(clamp(-5, 0, 10), 0);

  for (const [label, w, h] of [['desktop', 1920, 1080], ['deck', 1280, 800], ['iphone', 390, 844]]) {
    const table = computeTableLayout(w, h);
    assert.ok(table.enemyFanY < table.centerY && table.centerY < table.playerFanY, `${label} battle order`);
    const fanL = computeFanPose(table, 'player', 0, 4);
    const fanR = computeFanPose(table, 'player', 3, 4);
    assert.ok(Math.abs((fanL.x + fanR.x) / 2 - table.centerX) < 0.01, `${label} centered hand fan`);

    const pack = computePackRevealLayout(w, h);
    assert.equal(pack.slots.length, 3);
    assert.ok(pack.slots[0].x - pack.cardW * 0.5 >= 4 && pack.slots[2].x + pack.cardW * 0.5 <= w - 4, `${label} pack fan`);

    const map = computeMapCamera(w, h, { focusX: 18, focusY: 70, zoom: 1.25 });
    assert.ok(map.mapW >= w && map.mapH >= h, `${label} map covers viewport`);
    assert.ok(Math.abs(map.x) <= map.maxOffsetX + 0.001 && Math.abs(map.y) <= map.maxOffsetY + 0.001, `${label} map clamped`);
  }
});

test('resolveStageMood maps screens, story realms, battle fury/danger, and pack rarity grades', () => {
  const home = resolveStageMood({ screen: 'home' });
  assert.equal(home.fury, false);
  assert.equal(home.danger, 0);

  for (const realmId of Object.keys(REALM_MOODS)) {
    const world = resolveStageMood({ screen: 'world', worldId: realmId });
    assert.equal(world.aura, REALM_MOODS[realmId].aura);
    assert.deepEqual(world.tint, [...REALM_MOODS[realmId].tint]);
  }

  const battleCalm = resolveStageMood({ screen: 'battle', worldId: 'westward', fury: false, lowHp: 10 });
  assert.equal(battleCalm.fury, false);
  assert.equal(battleCalm.danger, 0);

  const battleFuryDanger = resolveStageMood({ screen: 'battle', worldId: 'westward', fury: true, lowHp: 2 });
  assert.equal(battleFuryDanger.fury, true);
  assert.ok(battleFuryDanger.danger > 0.5, 'low HP triggers danger edge pulse');

  for (const mode of Object.keys(PACK_MOODS)) {
    const pack = resolveStageMood({ screen: 'market', packMode: mode });
    assert.equal(pack.aura, PACK_MOODS[mode].aura);
    assert.equal(pack.fury, mode === 'leader' || mode === 'god');
  }

  assert.equal(resolvePlaymatBlend({ screen: 'battle', fury: false }), 0.42);
  assert.equal(resolvePlaymatBlend({ screen: 'battle', fury: true }), 0.48);
  assert.equal(resolvePlaymatBlend({ screen: 'market' }), 0.26);
  assert.equal(resolvePlaymatBlend({ screen: 'home' }), 0.18);
});

test('createSanctuaryStage stays inert without DOM and tears down cleanly when mounted', () => {
  const inert = createSanctuaryStage({ document: null, window: null });
  assert.equal(inert.mode, 'inert');
  inert.setMood({ screen: 'battle', fury: true });
  inert.onCue('commit');
  inert.onBattleImpact({ winner: 'player', damage: 5, fury: true });
  inert.onPackReveal({ treatment: 'treasure' });
  assert.equal(inert.setPlaymat(null), false);
  inert.clearPlaymat();
  inert.destroy();

  // Minimal fake DOM to verify canvas mount, reduced-motion single-frame pause, and teardown
  const appended = [];
  const prepended = [];
  const listeners = new Map();
  const makeCanvas = () => ({
    id: '',
    width: 0,
    height: 0,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getContext() { return null; },
    remove() { this.removed = true; },
  });
  const doc = {
    hidden: false,
    body: {
      prepend(el) { prepended.push(el); },
      append(el) { appended.push(el); },
    },
    createElement(tag) { assert.equal(tag, 'canvas'); return makeCanvas(); },
    addEventListener(type, fn) { listeners.set(`doc:${type}`, fn); },
    removeEventListener(type) { listeners.delete(`doc:${type}`); },
  };
  let rafScheduled = 0;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: { now: () => 1000 },
    requestAnimationFrame() { rafScheduled += 1; return rafScheduled; },
    cancelAnimationFrame() {},
    addEventListener(type, fn) { listeners.set(`win:${type}`, fn); },
    removeEventListener(type) { listeners.delete(`win:${type}`); },
  };

  const stage = createSanctuaryStage({
    document: doc,
    window: win,
    reducedMotion: () => true,
    getPreferences: () => ({ sound: false, effects: 0.6, ambience: 0.35 }),
  });
  assert.equal(prepended.length, 1);
  assert.equal(prepended[0].id, 'sanctuary-webgl');
  assert.equal(appended.length, 1);
  assert.equal(appended[0].id, 'sanctuary-fx');
  assert.equal(rafScheduled, 0, 'reduced-motion must not spin rAF loop at rest');

  stage.setMood({ screen: 'battle', fury: true, lowHp: 3 });
  stage.onCue('commit');
  stage.onBattleImpact({ winner: 'player', damage: 6, fury: true });
  stage.onPackReveal({ treatment: 'ink' });
  stage.destroy();
  assert.equal(prepended[0].removed, true);
  assert.equal(appended[0].removed, true);
  assert.equal(listeners.size, 0, 'destroy must remove every registered listener');
});

test('Phase 2 cultural Playmat shader palettes & composed tiles cover every shipped craft safely', () => {
  assert.equal(COSMETIC_CHANGED_EVENT, 'mythseal:cosmetics-changed');
  clearComposedPlaymatCache();

  for (const key of PLAYMAT_ORDER) {
    const pal = resolvePlaymatShaderPalette(key);
    assert.equal(pal.key, key);
    for (const field of ['baseColor', 'midColor', 'goldColor', 'mistColor', 'lanternColor']) {
      assert.equal(pal[field].length, 3);
      for (const ch of pal[field]) assert.ok(ch >= 0 && ch <= 1, `${key}.${field} in [0,1]`);
    }
    if (key === 'scroll') {
      assert.equal(pal.lightMode, true);
      // Candlelit antique scroll stays safely under 0.35 luminance so dark-shell ivory typography remains crisp
      assert.ok(pal.midColor[0] <= 0.35 && pal.baseColor[0] <= 0.25);
    }
  }

  let drawCalls = 0;
  const mockFactory = (w, h) => {
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      rect() {},
      roundRect() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      fill() {},
      stroke() {},
      fillRect() {},
      drawImage() { drawCalls += 1; },
      createRadialGradient() { return { addColorStop() {} }; },
      createImageData(iw, ih) { return { width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) }; },
      putImageData() {},
    };
    return { width: w, height: h, getContext: () => ctx };
  };

  for (const key of PLAYMAT_ORDER) {
    const tile = composePlaymatTile(key, { size: 64, createCanvas: mockFactory });
    assert.ok(tile && tile.width === 64 && tile.height === 64, `${key} composes opaque Playmat tile`);
  }
  assert.ok(drawCalls >= PLAYMAT_ORDER.length, 'composed tiles layer procedural cultural material canvases');

  // Decision 31 (a): unshipped LZ-01 / HL-01 playmats resolve to the default craft.
  for (const key of ['indigo', 'brocade']) {
    assert.equal(PLAYMAT_ORDER.includes(key), false);
    assert.equal(resolvePlaymatShaderPalette(key).key, 'obsidian');
  }
});

test('Decision 31 (a) & C13: Sanctuary shrugs off hidden loadouts, syncs from app.mjs events, and mounts no duplicate settings picker', () => {
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.dataset = {};
      this.attrs = {};
      this.className = '';
      this.id = '';
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    append(...els) { this.children.push(...els); }
    remove() { this.removed = true; }
    getContext() { return null; }
    *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
    querySelectorAll(sel) {
      const classes = sel.split('.').filter(Boolean);
      return [...this.walk()].filter(e => classes.every(c => e.className.split(/\s+/).includes(c)));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(new FakeEl(tag), props);
    node.append(...children);
    return node;
  };

  // A save from before Decision 31 that names the LZ-01 playmat and sleeve.
  const bag = new Map([[COSMETIC_STORAGE_KEY, JSON.stringify({ playmat: 'indigo', sleeve: 'liaozhai-moon', syncWithDeck: false })]]);
  const localStorage = { getItem: k => bag.get(k) ?? null, setItem: (k, v) => bag.set(k, String(v)) };
  const overlay = el('div', { id: 'overlay-root' });
  const rootProps = new Map();
  const doc = {
    hidden: false,
    body: { prepend() {}, append() {} },
    documentElement: { dataset: {}, style: { setProperty: (k, v) => rootProps.set(k, v) } },
    createElement: tag => new FakeEl(tag),
    getElementById: id => (id === 'overlay-root' ? overlay : null),
    querySelector: sel => overlay.querySelector(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  let observersCreated = 0;
  const winListeners = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    localStorage,
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    addEventListener(type, fn) { winListeners.set(type, fn); },
    removeEventListener(type) { winListeners.delete(type); },
    dispatchEvent() {},
    Event: class { constructor(type) { this.type = type; } },
    MutationObserver: class {
      constructor() { observersCreated += 1; }
      observe() {}
      disconnect() {}
    },
  };

  const stage = createSanctuaryStage({ document: doc, window: win, reducedMotion: () => true });
  assert.equal(observersCreated, 0, 'C13: sanctuary-stage must not attach a MutationObserver to inject a duplicate settings picker');
  assert.equal(doc.documentElement.dataset.playmat, 'obsidian', 'a hidden saved playmat shows the default');
  assert.equal(stage.getCosmeticLoadout().playmat, 'obsidian');
  assert.equal(stage.setCulturalPlaymat('brocade').key, 'obsidian', 'the public API cannot apply a hidden playmat');
  winListeners.get(COSMETIC_CHANGED_EVENT)({ detail: { playmat: 'indigo' } });
  assert.equal(doc.documentElement.dataset.playmat, 'obsidian', 'a cosmetics event naming a hidden playmat shows the default');

  // Open the localized settings dialog the way app.mjs renders it; sanctuary-stage must not inject a second picker.
  overlay.append(el('div', { className: 'modal experience-settings' },
    el('div', { className: 'scene-dialog-surface' },
      el('div', { dataset: { viewportModule: 'settings' } },
        el('select', { id: 'experience-playmat' }),
        el('select', { id: 'experience-sleeve' })),
      el('div', { className: 'dialog-fixed-actions' }))));
  assert.equal(overlay.querySelector('.craft-picker-panel'), null, 'C13: no duplicate .craft-picker-panel in settings');
  assert.equal(overlay.querySelector('.craft-settings-tabs'), null, 'C13: no duplicate .craft-settings-tabs in settings');

  // Changes from app.mjs's localized picker (via COSMETIC_CHANGED_EVENT and cross-tab storage) still sync live.
  winListeners.get(COSMETIC_CHANGED_EVENT)({ detail: { playmat: 'jade', sleeve: 'westward-scroll' } });
  assert.equal(doc.documentElement.dataset.playmat, 'jade');
  bag.set(COSMETIC_STORAGE_KEY, JSON.stringify({ playmat: 'scroll', sleeve: 'ming-gold', syncWithDeck: false }));
  winListeners.get('storage')({ key: COSMETIC_STORAGE_KEY });
  assert.equal(doc.documentElement.dataset.playmat, 'scroll');

  // Re-check that loading a hidden key never rewrites the save.
  bag.set(COSMETIC_STORAGE_KEY, JSON.stringify({ playmat: 'indigo', sleeve: 'liaozhai-moon', syncWithDeck: false }));
  winListeners.get('storage')({ key: COSMETIC_STORAGE_KEY });
  assert.equal(doc.documentElement.dataset.playmat, 'obsidian');
  assert.equal(JSON.parse(bag.get(COSMETIC_STORAGE_KEY)).playmat, 'indigo', 'syncing a hidden save never rewrites localStorage');
  stage.destroy();
});

function makeMockWebGL2() {
  const uniformValues = new Map();
  const flashHistory = [];
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TEXTURE0: 0x84c0,
    TEXTURE_2D: 0x0de1,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    REPEAT: 0x2901,
    LINEAR: 0x2601,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    TRIANGLE_STRIP: 0x0005,
    createShader: type => ({ type }),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    getAttribLocation: () => 0,
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    getUniformLocation: (_, name) => name,
    createTexture: () => ({}),
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    viewport() {},
    uniform1i(loc, v) { uniformValues.set(loc, v); },
    uniform1f(loc, v) {
      uniformValues.set(loc, v);
      if (loc === 'uFlash') flashHistory.push(v);
    },
    uniform2f(loc, x, y) { uniformValues.set(loc, [x, y]); },
    uniform3f(loc, x, y, z) { uniformValues.set(loc, [x, y, z]); },
    drawArrays() {},
  };
  return { gl, uniformValues, flashHistory };
}

test('C7: createSanctuaryBackdrop suppresses flash() under reduced motion and clears mid-flash when enabled', () => {
  const { gl, uniformValues, flashHistory } = makeMockWebGL2();
  const canvas = { width: 0, height: 0, getContext: kind => (kind === 'webgl2' ? gl : null) };
  let calm = true;
  const backdrop = createSanctuaryBackdrop(canvas, { reducedMotion: () => calm });
  assert.equal(backdrop.mode, 'webgl2');

  // Under reduced motion, flash() must never raise uFlash above 0.
  backdrop.flash(0.95);
  backdrop.render(0.016);
  assert.equal(uniformValues.get('uFlash'), 0, 'uFlash stays 0 when reducedMotion is active');

  // With normal motion, flash() renders non-zero and decays smoothly.
  calm = false;
  backdrop.flash(0.85);
  backdrop.render(0.016);
  const peak = uniformValues.get('uFlash');
  assert.ok(peak > 0.7 && peak <= 0.85, `expected non-zero uFlash under normal motion, got ${peak}`);
  backdrop.render(0.05);
  assert.ok(uniformValues.get('uFlash') < peak, 'uFlash decays under normal motion');

  // Toggling reduced motion on mid-flash must clear uFlash immediately rather than freezing mid-flash.
  calm = true;
  backdrop.render(0.016);
  assert.equal(uniformValues.get('uFlash'), 0, 'enabling reducedMotion mid-flash clears uFlash immediately');
  assert.ok(flashHistory.some(v => v > 0), 'sanity check: mock recorded non-zero flashes under normal motion');
});

test('C7: createSanctuaryStage guards every flash path and idle rAF loops under reduced motion', () => {
  const { gl, uniformValues, flashHistory } = makeMockWebGL2();
  const canvases = [];
  const makeCanvas = () => {
    const c = {
      id: '',
      width: 0,
      height: 0,
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      getContext(kind) { return kind === 'webgl2' && this.id === 'sanctuary-webgl' ? gl : null; },
      remove() { this.removed = true; },
    };
    canvases.push(c);
    return c;
  };
  const doc = {
    hidden: false,
    body: { prepend() {}, append() {} },
    createElement: () => makeCanvas(),
    addEventListener() {},
    removeEventListener() {},
  };
  let now = 1000;
  let nextRafId = 1;
  const pendingRaf = new Map();
  let cancelledCount = 0;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: { now: () => now },
    requestAnimationFrame(cb) {
      const id = nextRafId;
      nextRafId += 1;
      pendingRaf.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (pendingRaf.delete(id)) cancelledCount += 1;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const stepFrame = (ms = 16) => {
    now += ms;
    const batch = [...pendingRaf.entries()];
    pendingRaf.clear();
    for (const [, cb] of batch) cb(now);
  };

  let calm = true;
  const stage = createSanctuaryStage({
    document: doc,
    window: win,
    reducedMotion: () => calm,
    getPreferences: () => ({ sound: false, effects: 0.6, ambience: 0.35 }),
  });
  assert.equal(stage.mode, 'webgl2');
  assert.equal(pendingRaf.size, 0, 'no resting rAF loop under reduced motion');

  // Particle-only cues must not spin an empty rAF loop under reduced motion.
  stage.onSpark({ x: 400, y: 300, fury: true });
  stage.onCue('recovery');
  stage.onBattleCommit({ playerCost: 3, opponentCost: 2, playerFury: true });
  stage.onRibbonTear({ x: 640, y: 400, ratio: 0.6, mode: 'god' });
  assert.equal(pendingRaf.size, 0, 'particle-only cues do not spin rAF under reduced motion');

  // Every flash-capable Sanctuary cue must keep uFlash === 0 under reduced motion.
  flashHistory.length = 0;
  stage.onCue('commit');
  stepFrame();
  stage.onCue('packUnseal', { mode: 'god' });
  stepFrame();
  stage.onBattleImpact({ winner: 'player', damage: 6, fury: true });
  stepFrame();
  stage.onPackReveal({ treatment: 'treasure' });
  stepFrame();
  assert.ok(flashHistory.length > 0, 'rendered frames during reduced-motion cues');
  assert.equal(flashHistory.every(v => v === 0), true, `expected all uFlash=0 under reduced motion, got ${JSON.stringify(flashHistory)}`);

  // Under normal motion, battle impact flashes; switching reduced motion on via syncPreferences clears it immediately.
  calm = false;
  stage.syncPreferences();
  stage.onBattleImpact({ winner: 'player', damage: 6, fury: true });
  stepFrame();
  assert.ok(uniformValues.get('uFlash') > 0, 'normal motion renders non-zero impact flash');

  calm = true;
  stage.syncPreferences();
  assert.equal(uniformValues.get('uFlash'), 0, 'syncPreferences with reducedMotion immediately clears uFlash');
  assert.equal(pendingRaf.size, 0, 'syncPreferences with reducedMotion stops rAF');
  assert.ok(cancelledCount >= 1, 'pending rAF cancelled cleanly');

  stage.destroy();
});
