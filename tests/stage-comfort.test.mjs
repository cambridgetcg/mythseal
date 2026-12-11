// C7 Stage comfort and accessibility checks (docs/IMMERSION.md, docs/STAGE-ENGINE.md:26,
// docs/GAME-DESIGN-V070.md §11 C7, Decision 15 (a)): first-run audio off, audio paused while
// hidden, calm-by-default presentation (zero default shake/hitstop/flash/idle holo/bursts) with
// explicit opt-in full motion persisted in SANDBOX_KEY only, OS prefers-reduced-motion and
// body[data-motion="reduce"] enforcement, fast/skip pace preserving final totals & announcements,
// and viewport zoom meta unlocked while keeping touch-action:none on the play surface.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  SANDBOX_KEY, SANCTUARY_EXPERIENCE_KEY, DEFAULT_STAGE_COMFORT,
  createSandbox, normalizeSandbox, openSandboxStore, readSanctuaryComfort,
  resolveStageComfort, isStageReducedMotion, isStageStrictReducedMotion,
  setSandboxSound, setSandboxMotion, setSandboxPace,
} from '../stage/sandbox.mjs';
import { StageAudio } from '../stage/audio.mjs';

const repository = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, repository), 'utf8');

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createFakeAudioEnv({ hidden = false } = {}) {
  const contexts = [];
  const docTarget = createEventTarget();
  const winTarget = createEventTarget();
  const doc = {
    hidden,
    ...docTarget,
  };

  class FakeAudioParam {
    constructor(value = 0) {
      this.value = value;
      this.events = [];
    }
    cancelScheduledValues(t) { this.events.push(['cancel', t]); }
    setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); }
    setTargetAtTime(v, t, tc) { this.value = v; this.events.push(['target', v, t, tc]); }
    linearRampToValueAtTime(v, t) { this.value = v; this.events.push(['linear', v, t]); }
    exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push(['exp', v, t]); }
  }

  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 1.0;
      this.sampleRate = 8000;
      this.destination = { kind: 'destination' };
      this.suspendCalls = 0;
      this.resumeCalls = 0;
      this.closeCalls = 0;
      this.oscillatorStarts = 0;
      this.bufferSourceStarts = 0;
      contexts.push(this);
    }
    createGain() {
      return { gain: new FakeAudioParam(1), connect() {}, disconnect() {} };
    }
    createDynamicsCompressor() {
      return {
        threshold: new FakeAudioParam(0),
        knee: new FakeAudioParam(0),
        ratio: new FakeAudioParam(1),
        attack: new FakeAudioParam(0),
        release: new FakeAudioParam(0),
        connect() {},
      };
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: new FakeAudioParam(440),
        Q: new FakeAudioParam(1),
        connect() {},
      };
    }
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      const ctx = this;
      return {
        buffer: null,
        loop: false,
        connect() {},
        start() { ctx.bufferSourceStarts += 1; },
        stop() {},
      };
    }
    createOscillator() {
      const ctx = this;
      return {
        type: 'sine',
        frequency: new FakeAudioParam(440),
        detune: new FakeAudioParam(0),
        connect() {},
        start() { ctx.oscillatorStarts += 1; },
        stop() {},
      };
    }
    suspend() {
      this.suspendCalls += 1;
      if (this.state !== 'closed') this.state = 'suspended';
      return Promise.resolve();
    }
    resume() {
      this.resumeCalls += 1;
      if (this.state !== 'closed') this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.closeCalls += 1;
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const win = {
    AudioContext: FakeAudioContext,
    ...winTarget,
  };
  return { win, doc, contexts };
}

test('viewport removes zoom lock while keeping viewport-fit=cover and touch-action:none on the play surface', () => {
  const html = read('stage.html');
  const metaMatch = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i);
  assert.ok(metaMatch, 'stage.html declares a viewport meta tag');
  const content = metaMatch[1];
  assert.match(content, /width=device-width/);
  assert.match(content, /initial-scale=1/);
  assert.match(content, /viewport-fit=cover/);
  assert.doesNotMatch(content, /user-scalable\s*=\s*no/i, 'viewport must not disable pinch zoom');
  assert.doesNotMatch(content, /maximum-scale\s*=\s*1\b/i, 'viewport must not cap zoom at 1x');

  const css = read('stage/stage.css');
  assert.match(css, /#stage-root\s*\{[^}]*touch-action:\s*none;/s, '#stage-root keeps touch-action:none');
  assert.match(css, /#stage-root canvas\s*\{[^}]*touch-action:\s*none;/s, '#stage-root canvas keeps touch-action:none');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'stage.css honors prefers-reduced-motion');
  assert.match(css, /body\[data-motion="calm"\]/, 'stage.css disables animations under calm default');
  assert.match(css, /body\[data-motion="reduce"\]/, 'stage.css honors body[data-motion="reduce"]');
});

test('StageAudio starts muted at first run, creates no AudioContext until enabled, and pauses cleanly when hidden', () => {
  const html = read('stage.html');
  assert.match(html, /<body[^>]*data-motion="calm"/, 'stage.html boots in calm motion profile by default');
  assert.match(html, /id="stage-sound"[^>]*aria-pressed="false"[^>]*>聲 · 靜</, 'stage.html sound control starts off');
  assert.match(html, /id="stage-comfort-trigger"[^>]*aria-expanded="false"[^>]*aria-controls="stage-comfort-popover"/, 'stage.html includes comfort popover trigger');
  assert.match(html, /id="stage-comfort-popover"[^>]*hidden/, 'stage.html comfort popover starts hidden');
  assert.match(html, /id="stage-motion"[^>]*aria-pressed="false"[^>]*>動 · 靜</, 'stage.html motion control starts in calm default');
  assert.match(html, /id="stage-pace"[^>]*aria-pressed="false"/, 'stage.html includes pace control');
  assert.match(html, /id="stage-skip"[^>]*hidden/, 'stage.html includes hidden skip control');
  assert.doesNotMatch(html, /class="stage-comfort-bar"/, 'stage.html no longer uses a bottom-right bar that covers hand cards and mat caption');

  const { win, doc, contexts } = createFakeAudioEnv({ hidden: false });
  const audio = new StageAudio({ window: win, document: doc });
  try {
    assert.equal(audio.enabled, false, 'first-run audio defaults to off');
    assert.equal(audio.unlock(), false, 'unlock is a no-op while muted');
    audio.cardSnap();
    audio.clashImpact(4, true);
    audio.packBurst('god');
    audio.matchEnd('player');
    assert.equal(contexts.length, 0, 'no AudioContext is created while muted');

    // Enabling and unlocking starts audio and ambient bed once.
    audio.setEnabled(true);
    assert.equal(audio.unlock(), true);
    assert.equal(contexts.length, 1);
    const ctx = contexts[0];
    assert.equal(ctx.state, 'running');
    assert.equal(audio.ambientStarted, true);
    const ambientOscsAfterBoot = ctx.oscillatorStarts;
    const ambientBuffersAfterBoot = ctx.bufferSourceStarts;

    audio.setTension(true);
    assert.ok(audio.heartbeatTimer !== null, 'tension heartbeat runs while enabled and visible');

    // Page hidden: pauses AudioContext, stops heartbeat, and blocks unlock/cues.
    doc.hidden = true;
    doc.dispatch('visibilitychange');
    assert.equal(audio.isHidden(), true);
    assert.equal(ctx.state, 'suspended');
    assert.equal(ctx.suspendCalls, 1);
    assert.equal(audio.heartbeatTimer, null, 'heartbeat timer stops when hidden');
    assert.equal(audio.unlock(), false, 'unlock refuses while hidden');
    const oscBeforeHiddenCue = ctx.oscillatorStarts;
    audio.cardSnap();
    assert.equal(ctx.oscillatorStarts, oscBeforeHiddenCue, 'cues do not play while hidden');

    // Page visible again: resumes without stacking a duplicate ambient bed.
    doc.hidden = false;
    doc.dispatch('visibilitychange');
    assert.equal(audio.isHidden(), false);
    assert.equal(ctx.state, 'running');
    assert.equal(ctx.resumeCalls, 1);
    assert.equal(audio.ambientStarted, true);
    assert.equal(ctx.bufferSourceStarts, ambientBuffersAfterBoot, 'no duplicate ambient noise buffer');
    assert.ok(ctx.oscillatorStarts >= ambientOscsAfterBoot);
    assert.ok(audio.heartbeatTimer !== null, 'tension heartbeat resumes when visible and enabled');

    // Muting while hidden stays silent when returning visible.
    doc.hidden = true;
    doc.dispatch('visibilitychange');
    audio.setEnabled(false);
    const resumesBeforeVisible = ctx.resumeCalls;
    doc.hidden = false;
    doc.dispatch('visibilitychange');
    assert.equal(ctx.state, 'suspended');
    assert.equal(ctx.resumeCalls, resumesBeforeVisible, 'muted audio never resumes on visibility return');
    assert.equal(audio.heartbeatTimer, null);

    // pagehide pauses audio too.
    audio.setEnabled(true);
    assert.equal(audio.unlock(), true);
    assert.equal(ctx.state, 'running');
    win.dispatch('pagehide');
    assert.equal(ctx.state, 'suspended');
  } finally {
    audio.destroy();
  }
  assert.equal(doc.listenerCount('visibilitychange'), 0, 'destroy removes visibilitychange listener');
  assert.equal(win.listenerCount('pagehide'), 0, 'destroy removes pagehide listener');
  assert.equal(win.listenerCount('pageshow'), 0, 'destroy removes pageshow listener');
  assert.equal(contexts[0].closeCalls, 1, 'destroy closes AudioContext');
});

test('comfort preferences read Sanctuary read-only, default audio off, persist only in SANDBOX_KEY, and detect all reduced-motion triggers', () => {
  const writes = [];
  const backing = new Map([
    [SANCTUARY_EXPERIENCE_KEY, JSON.stringify({ sound: true, motion: 'reduce', pace: 'fast' })],
  ]);
  const storage = {
    getItem: (key) => (backing.has(key) ? backing.get(key) : null),
    setItem: (key, value) => { writes.push(`set:${key}`); backing.set(key, String(value)); },
    removeItem: (key) => { writes.push(`rm:${key}`); backing.delete(key); },
  };

  // Sanctuary sound:true never turns Stage first-run audio on; motion/pace are inherited read-only.
  const sanctuary = readSanctuaryComfort(storage);
  assert.deepEqual(sanctuary, { sound: false, motion: 'reduce', pace: 'fast' });
  assert.deepEqual(writes, [], 'reading Sanctuary comfort writes nothing');

  // Non-canonical Sanctuary values fall back safely to calm default.
  backing.set(SANCTUARY_EXPERIENCE_KEY, '{"motion":"reduced","pace":"turbo"}');
  assert.deepEqual(readSanctuaryComfort(storage), DEFAULT_STAGE_COMFORT);
  assert.deepEqual(DEFAULT_STAGE_COMFORT, { sound: false, motion: 'calm', pace: 'normal' });

  // Stage sandbox overrides persist solely under SANDBOX_KEY (including explicit opt-in full motion).
  const store = openSandboxStore(storage);
  let sb = createSandbox();
  assert.deepEqual(resolveStageComfort(sb, sanctuary), { sound: false, motion: 'reduce', pace: 'fast' });
  assert.deepEqual(resolveStageComfort(sb), { sound: false, motion: 'calm', pace: 'normal' });

  sb = setSandboxSound(sb, true);
  sb = setSandboxMotion(sb, 'full');
  sb = setSandboxPace(sb, 'normal');
  assert.equal(store.save(sb), true);
  assert.deepEqual(writes, [`set:${SANDBOX_KEY}`]);
  assert.deepEqual(resolveStageComfort(store.load(), sanctuary), { sound: true, motion: 'full', pace: 'normal' });

  // Invalid comfort values in untrusted JSON are dropped.
  const sanitized = normalizeSandbox({ version: 1, sound: 'yes', motion: 'system', pace: 'instant' });
  assert.equal(sanitized.sound, null);
  assert.equal(sanitized.motion, null);
  assert.equal(sanitized.pace, null);

  // Calm default suppresses kinetic effects; only explicit 'full' without system/body reduce enables them.
  const noMatchWin = { matchMedia: () => ({ matches: false }) };
  const yesMatchWin = { matchMedia: () => ({ matches: true }) };
  const normalDoc = { body: { dataset: { motion: 'full' }, getAttribute: () => 'full' } };
  const calmDoc = { body: { dataset: { motion: 'calm' }, getAttribute: () => 'calm' } };
  const reduceDoc = { body: { dataset: { motion: 'reduce' }, getAttribute: () => 'reduce' } };

  assert.equal(isStageReducedMotion({ motion: 'calm', window: noMatchWin, document: calmDoc }), true, 'calm default suppresses kinetic effects');
  assert.equal(isStageStrictReducedMotion({ motion: 'calm', window: noMatchWin, document: calmDoc }), false, 'calm default keeps normal reveal pace until fast/skip or OS reduce');
  assert.equal(isStageReducedMotion({ motion: 'full', window: noMatchWin, document: normalDoc }), false, 'explicit full motion enables kinetic effects when OS/body allow');
  assert.equal(isStageReducedMotion({ motion: 'full', window: noMatchWin, document: reduceDoc }), true, 'body[data-motion="reduce"] overrides full motion');
  assert.equal(isStageReducedMotion({ motion: 'full', window: yesMatchWin, document: normalDoc }), true, 'prefers-reduced-motion: reduce overrides full motion');
  assert.equal(isStageStrictReducedMotion({ motion: 'full', window: yesMatchWin, document: normalDoc }), true);
  assert.equal(isStageReducedMotion({ motion: 'reduce', window: noMatchWin, document: normalDoc }), true);

  // Caching: repeated per-frame checks against the same window call matchMedia once.
  let mqlCalls = 0;
  const cachedMql = { matches: false };
  const countedWin = {
    matchMedia: () => {
      mqlCalls += 1;
      return cachedMql;
    },
  };
  for (let i = 0; i < 10; i += 1) {
    assert.equal(isStageReducedMotion({ motion: 'full', window: countedWin, document: normalDoc }), false);
  }
  assert.equal(mqlCalls, 1, 'isStageReducedMotion caches matchMedia per window');
  cachedMql.matches = true;
  assert.equal(isStageReducedMotion({ motion: 'full', window: countedWin, document: normalDoc }), true);
  assert.equal(mqlCalls, 1, 'cached MediaQueryList reflects live matches changes without re-querying');
});

test('Stage modules route shake, hitstop, orb flash, idle holo, bursts and sequences through reduced-motion and fast/skip guards', () => {
  const arena = read('stage/arena-stage.mjs');
  const pack = read('stage/pack-scene.mjs');
  const map = read('stage/map-scene.mjs');
  const card = read('stage/card-entity.mjs');
  const vfx = read('stage/vfx.mjs');

  // Every shake/hitstop call outside the guarded helpers & zeroing resets goes through triggerShake / triggerHitstop.
  assert.doesNotMatch(pack, /this\.stage\.(?:shakeMag|hitstop)\s*=/, 'pack-scene routes shake/hitstop through guarded helpers');
  assert.doesNotMatch(map, /this\.stage\.(?:shakeMag|hitstop)\s*=/, 'map-scene routes shake/hitstop through guarded helpers');
  assert.match(arena, /triggerShake\(mag, dirX = 0, dirY = 0\) \{\s*if \(this\.isReducedMotion\(\)\) return;/);
  assert.match(arena, /triggerHitstop\(seconds\) \{\s*if \(this\.isReducedMotion\(\)\) return;/);
  assert.match(arena, /hurtOrb\.flash\.alpha = this\.isReducedMotion\(\) \? 0 : 0\.92;/);
  assert.match(arena, /this\._beatWait\(/, 'battle reveal beats use interruptible _beatWait');
  assert.match(arena, /skipSequence\(\)/, 'Stage exposes skipSequence for battle, pack, and map');
  assert.match(arena, /this\.state\.initiative === 'opponent' && !this\.aiCommittedMove/, '_canCommit blocks player commit while opponent lead has not committed');
  assert.match(arena, /if \(e\.repeat\) return;/, 'keyboard handlers ignore key repeat on Enter/Space/Escape');
  assert.match(arena, /if \(\(e\.key === 'Enter' \|\| e\.key === ' '\) && interactiveTarget\) return;/, 'Enter/Space on focused controls do not trigger canvas skip/commit');

  // CardEntity disables holoFilter and zeroes uniforms/sheen under reduced motion, and supports instant flips + onComplete.
  assert.match(card, /flipToFace\(\{ duration = 0\.44, onReveal = null, onComplete = null, instant = false \} = \{\}\)/);
  assert.match(card, /completeFlip\(\)/);
  assert.match(card, /this\.holoFilter\.enabled = false;/);
  assert.match(card, /u\.uTiltAndParams\[3\] = 0;/);
  assert.match(card, /u\.uTimeAndFoil\[0\] = 0;/);

  // StageVfx guards every burst/flash primitive under reducedMotion and still fires flyOrb onArrive callbacks.
  for (const method of ['unrollSweep', 'burst', 'inkSplatter', 'shockwave', 'sunburst', 'clashArc']) {
    assert.match(vfx, new RegExp(`${method}\\([^)]*\\)\\s*\\{\\s*if \\(this\\.reducedMotion\\) return;`), `StageVfx.${method} guarded under reducedMotion`);
  }
  assert.match(vfx, /flyOrb\([^)]*\)\s*\{\s*if \(this\.reducedMotion\)\s*\{\s*if \(onArrive\) onArrive\(\);\s*return;\s*\}/);

  // Pack scene preserves 0.24 sheen alpha under normal motion, syncs skip on flip completion, and supports fast/skip reveal.
  assert.match(pack, /this\.packSheenBaseAlpha = 0\.24;/);
  assert.doesNotMatch(pack, /this\.packSheen\.alpha = 1\b/, 'packSheen.alpha is never boosted to 1');
  assert.match(pack, /triggerAutoTear\(\) \{[\s\S]*?if \(this\.stage\.isFastOrReduced\?\.\(\)\) \{\s*this\._finishTear\(\);\s*return;\s*\}/);
  assert.match(pack, /skipReveal\(\)/);

  // Map scene syncs skip button when diving starts and ends.
  assert.match(map, /this\.diving = true;[\s\S]{0,160}this\.stage\._syncSkipButton\?\.\(\);/);
});
