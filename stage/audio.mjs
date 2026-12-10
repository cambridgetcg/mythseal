/**
 * Mythseal Stage Audio Engine — layered procedural foley + living ambient bed.
 * Zero external audio files required; scales cleanly across web, iOS, Android, and Steam.
 */

// D-major pentatonic scale across two octaves (D5..E7)
const PENTATONIC_HZ = [
  587.33, 659.25, 739.99, 880.0, 987.77,
  1174.66, 1318.51, 1479.98, 1760.0, 1975.53,
  2349.32, 2637.02,
];

export class StageAudio {
  constructor({ enabled = false, window: win = globalThis.window, document: doc = globalThis.document } = {}) {
    this._win = win ?? null;
    this._doc = doc ?? null;
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    // Owner comfort rule (docs/IMMERSION.md, C7): first-run audio starts off until enabled.
    this.enabled = Boolean(enabled);
    this.hidden = Boolean(this._doc?.hidden === true);
    this.ambientStarted = false;
    this.ambientGain = null;
    this.tension = false;
    this.heartbeatTimer = null;
    this._destroyed = false;

    this._onVisibilityChange = () => {
      this.setHidden(Boolean(this._doc?.hidden === true));
    };
    this._onPageHide = () => {
      this.setHidden(true);
    };
    this._onPageShow = () => {
      this.setHidden(Boolean(this._doc?.hidden === true));
    };
    this._doc?.addEventListener?.('visibilitychange', this._onVisibilityChange);
    this._win?.addEventListener?.('pagehide', this._onPageHide);
    this._win?.addEventListener?.('pageshow', this._onPageShow);
  }

  isHidden() {
    return this.hidden || this._doc?.hidden === true;
  }

  setHidden(hidden) {
    const next = Boolean(hidden);
    if (next === this.hidden && (!next || !this.ctx || this.ctx.state === 'suspended')) return;
    this.hidden = next;
    if (next) {
      this._pauseForHidden();
    } else {
      this._resumeFromVisible();
    }
  }

  _pauseForHidden() {
    this._stopHeartbeat();
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(0.0001, now);
    }
    if (this.ctx && this.ctx.state !== 'closed' && this.ctx.state !== 'suspended') {
      try { Promise.resolve(this.ctx.suspend?.()).catch(() => {}); } catch {}
    }
  }

  _resumeFromVisible() {
    if (this._destroyed || !this.enabled || this.isHidden() || !this.ctx || this.ctx.state === 'closed') return;
    if (this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(0.82, now, 0.04);
    }
    if (this.ctx.state === 'suspended') {
      try { Promise.resolve(this.ctx.resume?.()).catch(() => {}); } catch {}
    }
    if (this.tension) this._startHeartbeat();
  }

  unlock() {
    if (this._destroyed || !this.enabled || this.isHidden()) return false;
    const win = this._win;
    if (!win) return false;
    const AudioCtx = win.AudioContext || win.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.82;
      // Soft limiter compressor so loud Fury clashes stay warm, never clip
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(2.0);
    }
    if (this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(0.82, now, 0.04);
    }
    if (this.ctx.state === 'suspended') {
      try { Promise.resolve(this.ctx.resume?.()).catch(() => {}); } catch {}
    }
    if (!this.ambientStarted) {
      this._startAmbient();
    }
    if (this.tension) {
      this._startHeartbeat();
    }
    return true;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.enabled && !this.isHidden() ? 0.82 : 0.0001, now, 0.06);
    }
    if (!this.enabled) {
      this._stopHeartbeat();
      if (this.ctx && this.ctx.state !== 'closed' && this.ctx.state !== 'suspended') {
        try { Promise.resolve(this.ctx.suspend?.()).catch(() => {}); } catch {}
      }
    } else if (!this.isHidden() && this.ctx) {
      if (this.ctx.state === 'suspended') {
        try { Promise.resolve(this.ctx.resume?.()).catch(() => {}); } catch {}
      }
      if (this.tension) this._startHeartbeat();
    }
  }

  setTension(lowHp) {
    const next = Boolean(lowHp);
    if (next === this.tension) return;
    this.tension = next;
    if (next && this.enabled && !this.isHidden() && this.ctx) this._startHeartbeat();
    else this._stopHeartbeat();
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.enabled = false;
    this.tension = false;
    this._stopHeartbeat();
    try { this._doc?.removeEventListener?.('visibilitychange', this._onVisibilityChange); } catch {}
    try { this._win?.removeEventListener?.('pagehide', this._onPageHide); } catch {}
    try { this._win?.removeEventListener?.('pageshow', this._onPageShow); } catch {}
    if (this.ctx && this.ctx.state !== 'closed') {
      try { Promise.resolve(this.ctx.close ? this.ctx.close() : this.ctx.suspend?.()).catch(() => {}); } catch {}
    }
  }

  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm pink-tinted noise (Paul Kellet's filter)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  _startAmbient() {
    if (this.ambientStarted || !this.ctx || !this.master) return;
    this.ambientStarted = true;
    const now = this.ctx.currentTime;
    const bed = this.ctx.createGain();
    bed.gain.setValueAtTime(0.0001, now);
    bed.gain.exponentialRampToValueAtTime(1.0, now + 1.8);
    bed.connect(this.master);
    this.ambientGain = bed;

    // 1. Subtle temple mountain breeze (slow LFO bandpass noise)
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 2.4;
    const windLfo = this.ctx.createOscillator();
    const windLfoGain = this.ctx.createGain();
    windLfo.frequency.value = 0.11;
    windLfoGain.gain.value = 110;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.045;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(bed);
    wind.start(now);
    windLfo.start(now);

    // 2. Warm low D2 + A2 temple drone (breathing gently)
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 210;
    const droneGain = this.ctx.createGain();
    droneGain.gain.value = 0.026;
    droneFilter.connect(droneGain);
    droneGain.connect(bed);

    for (const [hz, type, level] of [[73.42, 'sine', 0.65], [110.0, 'triangle', 0.35]]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = hz;
      g.gain.value = level;
      osc.connect(g);
      g.connect(droneFilter);
      osc.start(now);
    }
    const breathLfo = this.ctx.createOscillator();
    const breathGain = this.ctx.createGain();
    breathLfo.frequency.value = 0.14;
    breathGain.gain.value = 0.008;
    breathLfo.connect(breathGain);
    breathGain.connect(droneGain.gain);
    breathLfo.start(now);
  }

  _startHeartbeat() {
    if (this.heartbeatTimer || !this.enabled || this.isHidden()) return;
    const beat = () => {
      if (!this.enabled || !this.tension || !this.ctx || this.isHidden()) return;
      const now = this.ctx.currentTime;
      this._drumThump(now, 66, 36, 0.09, 0.18);
      this._drumThump(now + 0.24, 58, 34, 0.06, 0.16);
    };
    beat();
    this.heartbeatTimer = setInterval(beat, 1550);
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _noiseBurst(start, duration, { freq = 1200, freqEnd = null, q = 1.4, type = 'bandpass', gain = 0.12 } = {}) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, start);
    if (freqEnd !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + duration);
    }
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + Math.min(0.012, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(start, Math.random() * 0.8, duration + 0.02);
  }

  _tone(start, duration, { freq = 440, freqEnd = null, type = 'sine', gain = 0.1, attack = 0.006, detune = 0 } = {}) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(freq, start);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), start + duration);
    }
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(env);
    env.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  _drumThump(start, f0 = 110, f1 = 38, gain = 0.28, duration = 0.26) {
    this._tone(start, duration, { freq: f0, freqEnd: f1, type: 'sine', gain, attack: 0.003 });
    this._tone(start, duration * 0.55, { freq: f0 * 1.5, freqEnd: f1 * 1.2, type: 'triangle', gain: gain * 0.35, attack: 0.002 });
  }

  _jadeBell(start, hz, gain = 0.11, duration = 0.42) {
    // Fundamental + pure fifth shimmer + subtle porcelain inharmonic click
    this._tone(start, duration, { freq: hz, type: 'sine', gain, attack: 0.003 });
    this._tone(start, duration * 0.65, { freq: hz * 2.0, type: 'triangle', gain: gain * 0.26, attack: 0.002 });
    this._tone(start, 0.055, { freq: hz * 2.756, type: 'sine', gain: gain * 0.22, attack: 0.001 });
  }

  cardHover() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.036, { freq: 1650, freqEnd: 2400, q: 2.0, gain: 0.045 });
  }

  cardPickup() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.075, { freq: 720, freqEnd: 1950, q: 1.5, gain: 0.095 });
    this._tone(now, 0.09, { freq: 293.66, freqEnd: 440, type: 'triangle', gain: 0.045, attack: 0.005 });
  }

  cardSnap() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Heavy mahogany lacquer wood clack
    this._drumThump(now, 165, 68, 0.24, 0.12);
    this._noiseBurst(now, 0.045, { freq: 1900, freqEnd: 620, q: 1.8, gain: 0.14 });
    this._tone(now, 0.06, { freq: 587.33, type: 'triangle', gain: 0.05, attack: 0.002 });
  }

  cardReturn() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.065, { freq: 1450, freqEnd: 650, q: 1.4, gain: 0.075 });
  }

  enemyAnnounce() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.14, { freq: 520, freqEnd: 1100, q: 1.2, gain: 0.11 });
    this._drumThump(now + 0.06, 130, 52, 0.24, 0.22);
    this._tone(now + 0.07, 0.36, { freq: 220, type: 'triangle', gain: 0.075, attack: 0.004 });
    this._tone(now + 0.07, 0.34, { freq: 329.63, type: 'sine', gain: 0.045, attack: 0.006 });
  }

  pillPour(step = 1) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, step - 1));
    const hz = PENTATONIC_HZ[idx];
    this._jadeBell(now, hz, 0.115, 0.36);
    this._noiseBurst(now, 0.028, { freq: 3200, q: 3.0, gain: 0.045 });
  }

  pillRemove(step = 0) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, step));
    this._tone(now, 0.16, { freq: PENTATONIC_HZ[idx] * 0.5, freqEnd: PENTATONIC_HZ[idx] * 0.42, type: 'triangle', gain: 0.07, attack: 0.003 });
  }

  furyIgnite(active) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    if (active) {
      // Wax seal crack + fiery sub-bass taiko + heroic fifth chord
      this._noiseBurst(now, 0.06, { freq: 2600, freqEnd: 900, q: 1.1, gain: 0.2 });
      this._drumThump(now + 0.015, 118, 42, 0.34, 0.38);
      this._noiseBurst(now + 0.03, 0.32, { freq: 420, freqEnd: 1850, q: 0.9, gain: 0.11 });
      this._jadeBell(now + 0.02, 293.66, 0.12, 0.52);
      this._jadeBell(now + 0.055, 440.0, 0.11, 0.48);
      this._jadeBell(now + 0.09, 587.33, 0.1, 0.46);
    } else {
      this._noiseBurst(now, 0.16, { freq: 1100, freqEnd: 280, q: 1.2, gain: 0.09 });
      this._tone(now, 0.18, { freq: 329.63, freqEnd: 196, type: 'sine', gain: 0.07 });
    }
  }

  unveil() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.22, { freq: 500, freqEnd: 2400, q: 1.3, gain: 0.11 });
    this._jadeBell(now + 0.04, 739.99, 0.08, 0.32);
    this._jadeBell(now + 0.1, 880.0, 0.085, 0.34);
  }

  abilityCancel() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Crystalline seal-break chime
    this._noiseBurst(now, 0.14, { freq: 3400, freqEnd: 1200, q: 2.2, gain: 0.12 });
    this._tone(now, 0.24, { freq: 1396.91, freqEnd: 622.25, type: 'triangle', gain: 0.09, attack: 0.002 });
    this._tone(now + 0.03, 0.22, { freq: 932.33, freqEnd: 466.16, type: 'sine', gain: 0.075, attack: 0.002 });
  }

  powerSurge() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._tone(now, 0.34, { freq: 196, freqEnd: 587.33, type: 'triangle', gain: 0.095, attack: 0.04 });
    this._noiseBurst(now, 0.32, { freq: 360, freqEnd: 1900, q: 1.6, gain: 0.085 });
  }

  clashImpact(damage = 4, playerWon = true) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    const heavy = Math.min(1.45, 0.8 + damage * 0.09);
    // Sub-bass body impact
    this._drumThump(now, 145 * heavy, 34, Math.min(0.45, 0.3 * heavy), 0.42);
    // Sharp sword/lacquer crack
    this._noiseBurst(now, 0.16, { freq: 2100, freqEnd: 340, q: 0.85, gain: Math.min(0.28, 0.18 * heavy) });
    // Resonance bell (bright golden fifth on player win, darker low bronze on loss)
    if (playerWon) {
      this._jadeBell(now + 0.02, 587.33, 0.14, 0.65);
      this._jadeBell(now + 0.06, 880.0, 0.12, 0.6);
      if (damage >= 6) this._jadeBell(now + 0.11, 1174.66, 0.12, 0.72);
    } else {
      this._tone(now + 0.02, 0.52, { freq: 220, freqEnd: 174.61, type: 'triangle', gain: 0.14, attack: 0.004 });
      this._tone(now + 0.04, 0.48, { freq: 146.83, type: 'sine', gain: 0.14, attack: 0.006 });
    }
  }

  healChime() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    [587.33, 739.99, 880.0, 1174.66].forEach((hz, i) => {
      this._jadeBell(now + i * 0.065, hz, 0.085, 0.44);
    });
  }

  refundChime() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._jadeBell(now, 880.0, 0.095, 0.32);
    this._jadeBell(now + 0.09, 1174.66, 0.105, 0.36);
  }

  pillRampPop(step = 0) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Clash Royale-inspired crisp bubbly jade-elixir arrival pop!
    const base = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, 2 + step * 2)];
    this._tone(now, 0.095, { freq: base * 0.62, freqEnd: base * 1.12, type: 'sine', gain: 0.135, attack: 0.004 });
    this._jadeBell(now + 0.014, base, 0.125, 0.34);
    this._noiseBurst(now, 0.025, { freq: 3400, q: 2.8, gain: 0.04 });
  }

  pawnHop() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Supercell chunky spring-launch whoosh + wooden clack
    this._tone(now, 0.11, { freq: 240, freqEnd: 540, type: 'triangle', gain: 0.09, attack: 0.004 });
    this._noiseBurst(now, 0.065, { freq: 880, freqEnd: 2100, q: 1.6, gain: 0.075 });
  }

  pawnLand() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Warm carved-jade landing thump + gentle bell overtone
    this._drumThump(now, 155, 58, 0.2, 0.11);
    this._jadeBell(now + 0.01, 739.99, 0.065, 0.24);
  }

  pawnEmote() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Playful Brawl Stars-inspired 3-note ascending pentatonic sparkle
    this._noiseBurst(now, 0.055, { freq: 1400, freqEnd: 2900, q: 1.9, gain: 0.06 });
    [739.99, 880.0, 1174.66].forEach((hz, i) => {
      this._jadeBell(now + i * 0.055, hz, 0.095, 0.34);
    });
  }

  formShift() {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Crisp parchment-fold poof + golden seal chord
    this._noiseBurst(now, 0.14, { freq: 640, freqEnd: 2800, q: 1.2, gain: 0.11 });
    this._drumThump(now + 0.01, 140, 62, 0.18, 0.16);
    [587.33, 880.0, 1174.66, 1479.98].forEach((hz, i) => {
      this._jadeBell(now + 0.025 + i * 0.042, hz, 0.09, 0.44);
    });
  }

  packChargeTick(level = 0.5) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    const p = Math.max(0, Math.min(1, level));
    const hz = 520 + p * 680;
    this._jadeBell(now, hz, 0.08 + p * 0.05, 0.28);
    this._tone(now, 0.08, { freq: hz * 0.5, freqEnd: hz * 0.75, type: 'triangle', gain: 0.05, attack: 0.003 });
  }

  packTearTick(progress = 0.5) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Crisp serrated parchment/foil tear fiber click rising in tension
    const p = Math.max(0, Math.min(1, progress));
    this._noiseBurst(now, 0.042, { freq: 1400 + p * 2200, freqEnd: 2600 + p * 1600, q: 1.8, gain: 0.11 + p * 0.06 });
    this._tone(now, 0.035, { freq: 520 + p * 480, type: 'triangle', gain: 0.032, attack: 0.002 });
  }

  packBurst(mode = 'ordinary') {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    // Clean final tear rip + golden light burst scaled to pack hit tier!
    this._noiseBurst(now, 0.22, { freq: 900, freqEnd: 3600, q: 1.1, gain: 0.18 });
    this._drumThump(now + 0.02, 130, 48, mode === 'ordinary' ? 0.2 : 0.36, 0.38);

    if (mode === 'god' || mode === 'ink' || mode === 'treasure') {
      // Mythic bronze gong + shimmering celestial pentatonic cascade!
      this._tone(now + 0.02, 1.5, { freq: 146.83, type: 'sine', gain: 0.18, attack: 0.008 });
      this._tone(now + 0.04, 1.2, { freq: 293.66, type: 'triangle', gain: 0.11, attack: 0.01 });
      [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0].forEach((hz, i) => {
        this._jadeBell(now + 0.06 + i * 0.065, hz, 0.115, 0.78);
      });
    } else if (mode === 'aa' || mode === 'leader') {
      [587.33, 880.0, 1174.66, 1479.98].forEach((hz, i) => {
        this._jadeBell(now + 0.05 + i * 0.075, hz, 0.11, 0.62);
      });
    } else {
      this._jadeBell(now + 0.04, 587.33, 0.095, 0.45);
      this._jadeBell(now + 0.11, 880.0, 0.09, 0.42);
    }
  }

  cardFlip(treatment = 'base', rarity = 'common') {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this._noiseBurst(now, 0.07, { freq: 1200, freqEnd: 2400, q: 1.4, gain: 0.11 });

    if (treatment === 'ink' || treatment === 'treasure') {
      this._drumThump(now + 0.04, 124, 42, 0.34, 0.46);
      [587.33, 880.0, 1174.66, 1479.98, 1760.0].forEach((hz, i) => {
        this._jadeBell(now + 0.05 + i * 0.06, hz, 0.12, 0.76);
      });
    } else if (treatment === 'leader' || treatment === 'aa') {
      this._drumThump(now + 0.04, 145, 58, 0.24, 0.28);
      [587.33, 739.99, 1174.66, 1479.98].forEach((hz, i) => {
        this._jadeBell(now + 0.05 + i * 0.065, hz, 0.11, 0.58);
      });
    } else if (rarity === 'epic') {
      this._jadeBell(now + 0.04, 880.0, 0.105, 0.48);
      this._jadeBell(now + 0.11, 1174.66, 0.1, 0.48);
    } else if (rarity === 'rare') {
      this._jadeBell(now + 0.04, 739.99, 0.095, 0.38);
    } else {
      this._jadeBell(now + 0.04, 587.33, 0.075, 0.28);
    }
  }

  matchEnd(winner) {
    if (!this.unlock()) return;
    const now = this.ctx.currentTime;
    this.setTension(false);
    if (winner === 'player') {
      // Temple bronze gong + triumphant D-major pentatonic fanfare
      this._drumThump(now, 110, 55, 0.32, 0.9);
      this._tone(now, 1.4, { freq: 146.83, type: 'sine', gain: 0.16, attack: 0.01 });
      this._tone(now, 1.1, { freq: 293.66, type: 'triangle', gain: 0.1, attack: 0.015 });
      [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((hz, i) => {
        this._jadeBell(now + 0.08 + i * 0.09, hz, 0.11, 0.85);
      });
    } else if (winner === 'opponent') {
      this._drumThump(now, 92, 42, 0.28, 0.7);
      [329.63, 293.66, 220.0, 196.0].forEach((hz, i) => {
        this._tone(now + i * 0.14, 0.55, { freq: hz, type: 'triangle', gain: 0.085, attack: 0.01 });
      });
    } else {
      this._jadeBell(now, 440.0, 0.11, 0.75);
      this._jadeBell(now + 0.12, 587.33, 0.11, 0.75);
    }
  }
}
