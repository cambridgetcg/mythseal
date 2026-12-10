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
import { PLAYMAT_ORDER } from '../cultural-materials.mjs';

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

test('Decision 31 (a): the settings craft picker lists only shipped playmats and sleeves and shrugs off a hidden saved loadout', () => {
  const matches = (el, sel) => {
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const attr = sel.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/);
    if (attr) {
      const key = attr[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return attr[2] === undefined ? Object.hasOwn(el.dataset, key) : el.dataset[key] === attr[2];
    }
    const classes = el.className.split(/\s+/);
    return sel.split('.').filter(Boolean).every(c => classes.includes(c));
  };
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.dataset = {};
      this.attrs = {};
      this.listeners = {};
      this.className = '';
      this.id = '';
      this.hidden = false;
      this.disabled = false;
      this.textContent = '';
      this.innerHTML = '';
      this.title = '';
    }
    get classList() {
      const el = this;
      return {
        toggle(c, on) {
          const set = new Set(el.className.split(/\s+/).filter(Boolean));
          if (on ?? !set.has(c)) set.add(c); else set.delete(c);
          el.className = [...set].join(' ');
        },
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    append(...els) { this.children.push(...els); }
    insertBefore(el, ref) {
      const i = this.children.indexOf(ref);
      this.children.splice(i < 0 ? this.children.length : i, 0, el);
    }
    remove() { this.removed = true; }
    getContext() { return null; }
    *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
    querySelectorAll(sel) { return [...this.walk()].filter(e => matches(e, sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(new FakeEl(tag), props);
    node.append(...children);
    return node;
  };

  // A save from before Decision 31 that names the LZ-01 playmat and sleeve.
  const bag = new Map([['mythseal_cosmetics_v1', JSON.stringify({ playmat: 'indigo', sleeve: 'liaozhai-moon', syncWithDeck: false })]]);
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
  let observerCallback = null;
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
      constructor(cb) { observerCallback = cb; }
      observe() {}
      disconnect() {}
    },
  };

  const stage = createSanctuaryStage({ document: doc, window: win, reducedMotion: () => true });
  assert.equal(doc.documentElement.dataset.playmat, 'obsidian', 'a hidden saved playmat shows the default');
  assert.equal(stage.getCosmeticLoadout().playmat, 'obsidian');
  assert.equal(stage.setCulturalPlaymat('brocade').key, 'obsidian', 'the public API cannot apply a hidden playmat');
  winListeners.get(COSMETIC_CHANGED_EVENT)({ detail: { playmat: 'indigo' } });
  assert.equal(doc.documentElement.dataset.playmat, 'obsidian', 'a cosmetics event naming a hidden playmat shows the default');

  // Open the settings dialog the way app.mjs renders it, then let the observer mount the picker.
  const select = (id, keys) => el('select', { id, options: keys.map(value => ({ value, disabled: value === 'vermilion' || value === 'fire-phoenix' })) });
  overlay.append(el('div', { className: 'modal experience-settings' },
    el('div', { className: 'scene-dialog-surface' },
      el('div', { dataset: { viewportModule: 'settings' } },
        select('experience-playmat', PLAYMAT_ORDER),
        select('experience-sleeve', ['ming-gold', 'westward-scroll', 'fire-phoenix'])),
      el('div', { className: 'dialog-fixed-actions' }))));
  observerCallback();

  const panel = overlay.querySelector('.craft-picker-panel');
  assert.ok(panel, 'craft picker mounted');
  const mats = panel.querySelectorAll('[data-craft-playmat]');
  const sleeves = panel.querySelectorAll('[data-craft-sleeve]');
  assert.deepEqual(mats.map(b => b.dataset.craftPlaymat), ['obsidian', 'scroll', 'vermilion', 'jade']);
  assert.deepEqual(sleeves.map(b => b.dataset.craftSleeve), ['ming-gold', 'westward-scroll', 'fire-phoenix']);
  const markup = [...mats, ...sleeves].map(b => `${b.innerHTML} ${b.title}`).join(' ');
  for (const text of ['蘭若', '大觀', '絳珠', '後章']) assert.equal(markup.includes(text), false, `no ${text} in the picker`);
  const vermilion = mats.find(b => b.dataset.craftPlaymat === 'vermilion');
  assert.equal(vermilion.disabled, true);
  assert.match(vermilion.innerHTML, /試煉解鎖/);
  assert.equal(mats.find(b => b.dataset.craftPlaymat === 'obsidian').getAttribute('aria-pressed'), 'true');
  assert.equal(sleeves.find(b => b.dataset.craftSleeve === 'ming-gold').getAttribute('aria-pressed'), 'true');
  assert.equal(JSON.parse(bag.get('mythseal_cosmetics_v1')).playmat, 'indigo', 'showing the picker never rewrites the save');
  stage.destroy();
});
