/** Sculpted procedural acoustic Foley & pentatonic Eastern soundscape for Mythseal Path A+.
 * Pure Web Audio API (zero external audio files). Models linen cardstock rustle, modal jade
 * pill clinks climbing the D-major pentatonic scale, carved lacquer seal thuds, brush-ink
 * slash whooshes, taiko strikes, jade shatter, and sparse plucked guzheng harmonics. */

// D-major pentatonic across two octaves (宮 D · 商 E · 角 F# · 徵 A · 羽 B)
const PILL_FREQS = Object.freeze([
  587.33, 659.25, 739.99, 880.0, 987.77, 1174.66,
  1318.51, 1479.98, 1760.0, 1975.53, 2349.32, 2637.02,
]);
const GUZHENG_BED = Object.freeze([293.66, 329.63, 369.99, 440.0, 493.88, 587.33]);

export function createArenaAudio({ defaultEnabled = false } = {}) {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let ambientGain = null;
  let ambientSource = null;
  let ambientTimer = null;
  let enabled = Boolean(defaultEnabled);
  let effectsGain = 0.6;
  let ambienceGain = 0.35;
  let unlocked = false;
  let tension = 0;

  function masterLevel() {
    return enabled ? Math.max(0, Math.min(1, effectsGain * 0.85)) : 0;
  }

  function ensureContext() {
    if (ctx || typeof globalThis.AudioContext !== 'function' && typeof globalThis.webkitAudioContext !== 'function') {
      return ctx;
    }
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = masterLevel();
    master.connect(ctx.destination);

    // Deterministic seeded noise buffer so audio never touches combat RNG.
    const length = Math.floor(ctx.sampleRate * 1.5);
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let seed = 0x51a7c0de;
    let pink = 0;
    for (let i = 0; i < length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      pink = pink * 0.92 + white * 0.08;
      data[i] = Math.max(-1, Math.min(1, pink * 3.4));
    }
    return ctx;
  }

  function startAmbience() {
    if (!ctx || !enabled || ambienceGain <= 0.001 || ambientSource) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.4;

    ambientGain = ctx.createGain();
    ambientGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    ambientGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.055 * ambienceGain), ctx.currentTime + 1.2);

    src.connect(filter);
    filter.connect(ambientGain);
    ambientGain.connect(master);
    src.start();
    ambientSource = src;

    scheduleAmbientPluck();
  }

  function stopAmbience() {
    if (ambientTimer) { clearTimeout(ambientTimer); ambientTimer = null; }
    if (ambientSource) {
      try { ambientSource.stop(); } catch {}
      ambientSource.disconnect();
      ambientSource = null;
    }
    if (ambientGain) {
      ambientGain.disconnect();
      ambientGain = null;
    }
  }

  function scheduleAmbientPluck() {
    if (ambientTimer) clearTimeout(ambientTimer);
    if (!enabled || !ctx) return;
    const delayMs = 6800 + Math.floor(Math.random() * 5200);
    ambientTimer = setTimeout(() => {
      if (enabled && ctx && ctx.state === 'running') {
        const note = GUZHENG_BED[Math.floor(Math.random() * GUZHENG_BED.length)];
        pluckGuzheng(note * (tension > 0.5 ? 0.5 : 1), 0.045, 2.2);
      }
      scheduleAmbientPluck();
    }, delayMs);
  }

  function unlock() {
    const audio = ensureContext();
    if (!audio) return;
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    unlocked = true;
    if (enabled) startAmbience();
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (master && ctx) {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(masterLevel(), now, 0.04);
    }
    if (enabled && unlocked && ambienceGain > 0.001) startAmbience();
    else if (!enabled) stopAmbience();
  }

  function setVolumes({ effects = effectsGain, ambience = ambienceGain } = {}) {
    if (Number.isFinite(effects)) effectsGain = Math.max(0, Math.min(1, effects));
    if (Number.isFinite(ambience)) ambienceGain = Math.max(0, Math.min(1, ambience));
    if (master && ctx) {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(masterLevel(), now, 0.04);
    }
    if (ambientGain && ctx) {
      const now = ctx.currentTime;
      ambientGain.gain.cancelScheduledValues(now);
      ambientGain.gain.setTargetAtTime(Math.max(0.0001, 0.055 * ambienceGain), now, 0.08);
    }
    if (enabled && unlocked && ambienceGain > 0.001 && !ambientSource) startAmbience();
    else if (ambienceGain <= 0.001) stopAmbience();
  }

  function playNoiseBurst({ freq = 2200, endFreq = null, q = 1.5, duration = 0.06, gain = 0.14, attack = 0.005 }) {
    if (!enabled || !ctx || !noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    if (endFreq) filter.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(master);
    src.start(now, Math.random() * 0.6);
    src.stop(now + duration + 0.02);
  }

  function pluckGuzheng(freq, peak = 0.12, decay = 1.1, delay = 0) {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime + delay;
    for (const [mult, amp, dMul] of [[1, 1, 1], [2, 0.36, 0.6], [3, 0.14, 0.35]]) {
      const osc = ctx.createOscillator();
      osc.type = mult === 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * mult, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak * amp, now + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, now + decay * dMul);
      osc.connect(env);
      env.connect(master);
      osc.start(now);
      osc.stop(now + decay * dMul + 0.03);
    }
  }

  return {
    get enabled() { return enabled; },
    unlock,
    setEnabled,
    setVolumes,
    setTension(level) { tension = Math.max(0, Math.min(1, level)); },
    suspend() { if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); },
    resume() { if (ctx && enabled && unlocked && ctx.state === 'suspended') ctx.resume().catch(() => {}); },

    cardHover() {
      playNoiseBurst({ freq: 2800, endFreq: 2100, q: 2.2, duration: 0.038, gain: 0.055, attack: 0.004 });
    },

    cardSlide() {
      playNoiseBurst({ freq: 1850, endFreq: 860, q: 1.4, duration: 0.11, gain: 0.13, attack: 0.008 });
    },

    /** Crisp 3D card turn snap (with subtle harmonic bloom for special prints). */
    cardFlip({ special = false } = {}) {
      playNoiseBurst({ freq: special ? 2600 : 2200, endFreq: 980, q: 1.8, duration: special ? 0.13 : 0.085, gain: special ? 0.16 : 0.11, attack: 0.004 });
      if (special) pluckGuzheng(587.33, 0.07, 0.75, 0.03);
    },

    /** Rising silk/wax ribbon tear friction while dragging across a pack seal. */
    tearProgress(ratio = 0) {
      const clamped = Math.max(0, Math.min(1, ratio));
      playNoiseBurst({
        freq: 1500 + clamped * 2400,
        endFreq: 1900 + clamped * 2800,
        q: 2.6,
        duration: 0.04,
        gain: 0.04 + clamped * 0.06,
        attack: 0.003,
      });
    },

    /** Grand pack unsealing boom + shimmer scaled by WX-01 pack grade. */
    packUnseal(mode = 'ordinary') {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime;
      const epic = mode !== 'ordinary';
      const mythic = mode === 'treasure' || mode === 'ink' || mode === 'god';
      const drum = ctx.createOscillator();
      drum.type = 'sine';
      drum.frequency.setValueAtTime(mythic ? 170 : 138, now);
      drum.frequency.exponentialRampToValueAtTime(mythic ? 34 : 46, now + (mythic ? 0.44 : 0.26));
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(mythic ? 0.42 : (epic ? 0.34 : 0.24), now + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, now + (mythic ? 0.48 : 0.3));
      drum.connect(env);
      env.connect(master);
      drum.start(now);
      drum.stop(now + 0.52);

      playNoiseBurst({ freq: mythic ? 3200 : 2200, endFreq: 520, q: 1.2, duration: mythic ? 0.28 : 0.16, gain: mythic ? 0.24 : 0.16 });
      if (mode === 'god') {
        [293.66, 440, 587.33, 739.99, 880, 1174.66].forEach((f, i) => pluckGuzheng(f, 0.11, 2.2, 0.05 + i * 0.06));
      } else if (mythic) {
        [293.66, 440, 587.33, 880].forEach((f, i) => pluckGuzheng(f, 0.10, 1.8, 0.05 + i * 0.07));
      } else if (epic) {
        pluckGuzheng(440, 0.09, 1.3, 0.04);
        pluckGuzheng(587.33, 0.09, 1.4, 0.11);
      }
    },

    /** Bespoke pentatonic flourish when flipping individual cards in a pack. */
    rarityReveal(treatment = 'base') {
      if (treatment === 'treasure') {
        [440, 587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => pluckGuzheng(f, 0.12, 2.3, i * 0.065));
      } else if (treatment === 'ink') {
        [293.66, 369.99, 587.33, 880, 1174.66].forEach((f, i) => pluckGuzheng(f, 0.11, 2.1, i * 0.08));
      } else if (treatment === 'leader') {
        [293.66, 440, 587.33, 739.99].forEach((f, i) => pluckGuzheng(f, 0.11, 1.8, i * 0.075));
      } else if (treatment === 'aa') {
        [587.33, 739.99, 880].forEach((f, i) => pluckGuzheng(f, 0.095, 1.4, i * 0.07));
      } else {
        pluckGuzheng(587.33, 0.065, 0.8, 0);
      }
    },

    /** Jade pill clink climbing the D-major pentatonic scale as pills stack 1..12. */
    pillClink(step = 1) {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime;
      const idx = Math.max(0, Math.min(PILL_FREQS.length - 1, Math.floor(step) - 1));
      const base = PILL_FREQS[idx];
      // Modal ceramic/jade partials (1.0 and inharmonic 2.756 overtone)
      for (const [ratio, amp, dur] of [[1, 0.11, 0.18], [2.756, 0.042, 0.075]]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(base * ratio, now);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(amp, now + 0.0025);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(env);
        env.connect(master);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }
      playNoiseBurst({ freq: 4400, q: 3.5, duration: 0.014, gain: 0.05, attack: 0.001 });
    },

    furyToggle(active) {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(active ? 146.83 : 220, now);
      osc.frequency.exponentialRampToValueAtTime(active ? 293.66 : 130.81, now + 0.2);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(active ? 0.18 : 0.09, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(env);
      env.connect(master);
      osc.start(now);
      osc.stop(now + 0.3);
      if (active) playNoiseBurst({ freq: 1400, endFreq: 3200, q: 1.2, duration: 0.16, gain: 0.12 });
    },

    /** Carved lacquer & wood seal stamp thud on 落子. */
    sealStamp() {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(128, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.32, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      osc.connect(env);
      env.connect(master);
      osc.start(now);
      osc.stop(now + 0.26);
      playNoiseBurst({ freq: 920, endFreq: 380, q: 1.6, duration: 0.055, gain: 0.18, attack: 0.002 });
    },

    /** Escalating Balatro-style kinetic attack counter tick. */
    counterTick(step = 0) {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime;
      const freq = 440 * Math.pow(1.06, Math.min(18, step));
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.065, now + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(env);
      env.connect(master);
      osc.start(now);
      osc.stop(now + 0.07);
    },

    /** Calligraphic ink slash + taiko drum strike scaled to damage + jade shatter. */
    clashImpact({ damage = 3, heavy = false } = {}) {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime;
      const scale = Math.min(1.35, 0.72 + damage * 0.09);
      // Deep taiko body
      const drum = ctx.createOscillator();
      drum.type = 'sine';
      drum.frequency.setValueAtTime(heavy ? 155 : 132, now);
      drum.frequency.exponentialRampToValueAtTime(heavy ? 36 : 48, now + (heavy ? 0.34 : 0.22));
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.34 * scale, now + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.38 : 0.26));
      drum.connect(env);
      env.connect(master);
      drum.start(now);
      drum.stop(now + 0.42);
      // Ink slash whoosh
      playNoiseBurst({ freq: heavy ? 2600 : 1900, endFreq: 420, q: 1.1, duration: heavy ? 0.22 : 0.14, gain: 0.22 * scale });
      // Crystalline jade shatter overtones
      for (let i = 0; i < (heavy ? 4 : 2); i += 1) {
        const delay = 0.03 + i * 0.025;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2100 + i * 540, now + delay);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + delay);
        g.gain.linearRampToValueAtTime(0.055 * scale, now + delay + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.16);
        osc.connect(g);
        g.connect(master);
        osc.start(now + delay);
        osc.stop(now + delay + 0.18);
      }
    },

    healChime() {
      pluckGuzheng(587.33, 0.09, 0.9, 0);
      pluckGuzheng(739.99, 0.08, 0.95, 0.09);
      pluckGuzheng(880.0, 0.075, 1.1, 0.18);
    },

    matchEnd(winner) {
      if (winner === 'player') {
        pluckGuzheng(293.66, 0.12, 1.8, 0);
        pluckGuzheng(440.0, 0.10, 1.8, 0.09);
        pluckGuzheng(587.33, 0.11, 2.0, 0.18);
        pluckGuzheng(739.99, 0.10, 2.1, 0.28);
        pluckGuzheng(880.0, 0.12, 2.3, 0.40);
      } else if (winner === 'draw') {
        pluckGuzheng(440.0, 0.09, 1.4, 0);
        pluckGuzheng(587.33, 0.08, 1.5, 0.15);
      } else {
        pluckGuzheng(329.63, 0.10, 1.5, 0);
        pluckGuzheng(293.66, 0.10, 1.7, 0.18);
        pluckGuzheng(220.0, 0.11, 2.0, 0.36);
      }
    },
  };
}
