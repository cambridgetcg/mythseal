/** Optional presentation only: no battle state, rules, rewards or profile storage. */
export const EXPERIENCE_KEY = 'shanhai.experience.v1';

const DEFAULTS = Object.freeze({ sound: false, ambience: 0.35, effects: 0.6, motion: 'system', pace: 'normal' });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
const volume = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

export function normalizePreferences(raw) {
  const value = record(raw);
  return {
    sound: typeof value.sound === 'boolean' ? value.sound : DEFAULTS.sound,
    ambience: volume(value.ambience, DEFAULTS.ambience),
    effects: volume(value.effects, DEFAULTS.effects),
    motion: value.motion === 'reduce' ? 'reduce' : 'system',
    pace: value.pace === 'fast' ? 'fast' : 'normal',
  };
}

// D-major pentatonic (宮 D · 商 E · 角 F# · 徵 A · 羽 B) tactile cues:
// [startHz, endHz, durationSec, waveform, lowpassCutoffHz, optionalOvertoneHz]
const TONES = Object.freeze({
  step: [293.66, 220.0, 0.085, 'triangle', 920],
  select: [440.0, 587.33, 0.085, 'sine', 2400],
  pill: [659.25, 587.33, 0.055, 'sine', 2800],
  fury: [196.0, 293.66, 0.14, 'triangle', 1100],
  commit: [220.0, 146.83, 0.21, 'triangle', 680],
  reveal: [440.0, 659.25, 0.2, 'sine', 2600],
  impact: [146.83, 98.0, 0.15, 'triangle', 460],
  win: [587.33, 880.0, 0.34, 'sine', 3000, 1174.66],
  lose: [329.63, 293.66, 0.26, 'sine', 1200],
  draw: [369.99, 440.0, 0.24, 'sine', 1600],
  recovery: [493.88, 587.33, 0.2, 'sine', 2200],
  packUnseal: [369.99, 587.33, 0.24, 'sine', 2800],
  rarityCommon: [440.0, 493.88, 0.11, 'sine', 2200],
  rarityRare: [587.33, 739.99, 0.22, 'sine', 2800],
  rarityEpic: [587.33, 880.0, 0.36, 'sine', 3400, 1174.66],
  navStep: [329.63, 369.99, 0.062, 'sine', 1800],
  navTab: [587.33, 659.25, 0.048, 'sine', 2200],
  portal: [220.0, 293.66, 0.24, 'triangle', 980, 440.0],
  sheetOpen: [369.99, 440.0, 0.075, 'sine', 2000],
  sheetClose: [440.0, 329.63, 0.065, 'sine', 1600],
});
const PILL_SCALE = Object.freeze([440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 987.77, 1174.66]);
const QUIET_CUES = new Set(['navStep', 'navTab', 'sheetOpen', 'sheetClose']);
const HAPTIC_PATTERNS = Object.freeze({
  select: { style: 'LIGHT', ms: 8 },
  pill: { style: 'LIGHT', ms: 6 },
  fury: { style: 'MEDIUM', ms: 14 },
  commit: { style: 'MEDIUM', ms: [12, 22, 16] },
  impact: { style: 'HEAVY', ms: [22, 26, 14] },
  packUnseal: { style: 'MEDIUM', ms: 14 },
  rarityRare: { style: 'LIGHT', ms: 10 },
  rarityEpic: { style: 'HEAVY', ms: [16, 26, 20] },
  win: { style: 'MEDIUM', ms: [14, 24, 22] },
  navStep: { style: 'LIGHT', ms: 5 },
  navTab: { style: 'LIGHT', ms: 4 },
  portal: { style: 'MEDIUM', ms: 14 },
  sheetOpen: { style: 'LIGHT', ms: 5 },
  sheetClose: { style: 'LIGHT', ms: 4 },
});
const PHASE_LABELS = { sealed: '雙方落子，準備揭曉。', bids: '仙丹揭曉。', impact: '勝負已定。', recovery: '回合效果結算。', complete: '揭曉完成。' };

/** Detect unified runtime shell, OS family, and primary input posture without network or RNG. */
export function detectPlatform(scope = globalThis) {
  let shell = 'web';
  try {
    if (scope?.Capacitor?.isNativePlatform?.() === true) shell = 'capacitor';
    else if (scope?.MythsealDesktop?.isNativePlatform?.() === true) shell = 'desktop';
  } catch {}
  let ua = '';
  try { ua = String(scope?.navigator?.userAgent || ''); } catch {}
  let desktopOs = '';
  try { desktopOs = String(scope?.MythsealDesktop?.platform || ''); } catch {}
  const os = desktopOs === 'darwin' ? 'macos'
    : desktopOs === 'win32' ? 'windows'
      : desktopOs === 'linux' ? 'linux'
        : /iPhone|iPad|iPod/i.test(ua) ? 'ios'
          : /Android/i.test(ua) ? 'android'
            : /Mac OS X|Macintosh/i.test(ua) ? 'macos'
              : /Windows/i.test(ua) ? 'windows'
                : /Linux/i.test(ua) ? 'linux'
                  : 'unknown';
  let coarse = false;
  try { coarse = scope?.matchMedia?.('(pointer: coarse)')?.matches === true; } catch {}
  const input = shell === 'capacitor' || coarse ? 'touch' : 'pointer';
  return { shell, os, input };
}

export function createExperienceController({ storage, document, window, onPreferencesChange } = {}) {
  let preferences;
  try { preferences = normalizePreferences(JSON.parse(storage?.getItem(EXPERIENCE_KEY) ?? 'null')); }
  catch { preferences = normalizePreferences(null); }
  let destroyed = false, pageHidden = false, scene = false, unlocked = false;
  let context = null, master = null, effects = null, ambient = null, resumeTask = null, activeReveal = null;
  const voices = new Set();
  const schedule = window?.setTimeout ? window.setTimeout.bind(window) : globalThis.setTimeout.bind(globalThis);
  const cancel = window?.clearTimeout ? window.clearTimeout.bind(window) : globalThis.clearTimeout.bind(globalThis);
  let media;
  try { media = window?.matchMedia?.('(prefers-reduced-motion: reduce)'); } catch {}
  const getPreferences = () => ({ ...preferences });
  const reducedMotion = () => preferences.motion === 'reduce' || media?.matches === true;
  const hidden = () => pageHidden || document?.hidden === true;
  const audioAllowed = () => !destroyed && unlocked && preferences.sound && !hidden();
  const notify = () => { try { onPreferencesChange?.(getPreferences()); } catch {} };

  function disconnect(nodes) { for (const node of nodes) try { node.disconnect(); } catch {} }
  function stopVoice(voice) {
    voices.delete(voice);
    voice.source.onended = null;
    try { voice.source.stop(); } catch {}
    disconnect([voice.source, voice.filter, voice.gain].filter(Boolean));
  }
  function stopAmbience() {
    if (!ambient) return;
    const prior = ambient; ambient = null;
    try { prior.source.stop(); } catch {}
    disconnect([prior.source, prior.filter, prior.gain]);
  }
  function setGain(param, value) {
    if (!param || !context) return;
    param.cancelScheduledValues(context.currentTime);
    param.setValueAtTime(value, context.currentTime);
  }
  function suspendAudio() {
    stopAmbience();
    for (const voice of [...voices]) stopVoice(voice);
    if (context && context.state !== 'closed') try { Promise.resolve(context.suspend()).catch(() => {}); } catch {}
  }
  function syncAmbience() {
    if (!audioAllowed() || !scene || preferences.ambience === 0 || context?.state !== 'running') { stopAmbience(); return; }
    if (ambient) {
      // Ordinary rerenders must not cancel an in-progress onset envelope.
      if (ambient.volume !== preferences.ambience) {
        setGain(ambient.gain.gain, preferences.ambience * 0.045);
        ambient.volume = preferences.ambience;
      }
      return;
    }
    let source, filter, gain;
    try {
      // Private deterministic noise: audio must never consume the game's random stream.
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 2), context.sampleRate);
      const samples = buffer.getChannelData(0);
      let seed = 0x6d2b79f5, previous = 0;
      for (let i = 0; i < samples.length; i++) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        const white = (seed >>> 0) / 0x100000000 * 2 - 1;
        previous = (previous + white * 0.025) / 1.025;
        samples[i] = previous * 3;
      }
      // A short cosine taper joins the loop at silence without a sample jump.
      const edge = Math.max(2, Math.min(Math.floor(samples.length / 2), Math.ceil(context.sampleRate * 0.012)));
      for (let i = 0; i < edge; i++) {
        const taper = (1 - Math.cos(Math.PI * i / (edge - 1))) / 2;
        samples[i] *= taper;
        samples[samples.length - 1 - i] *= taper;
      }
      source = context.createBufferSource(); filter = context.createBiquadFilter(); gain = context.createGain();
      source.buffer = buffer; source.loop = true; filter.type = 'lowpass';
      filter.frequency.value = 580; filter.Q.value = 0.35;
      gain.gain.setValueAtTime(0, context.currentTime);
      gain.gain.linearRampToValueAtTime(preferences.ambience * 0.045, context.currentTime + 0.14);
      source.connect(filter); filter.connect(gain); gain.connect(master);
      ambient = { source, filter, gain, volume: preferences.ambience }; source.start();
    } catch {
      if (ambient?.source === source) ambient = null;
      try { source?.stop(); } catch {}
      disconnect([source, filter, gain].filter(Boolean));
    }
  }
  function resumeExisting() {
    if (!context || !audioAllowed()) return Promise.resolve(false);
    if (context.state === 'running') { syncAmbience(); return Promise.resolve(true); }
    if (resumeTask) return resumeTask;
    const current = context;
    try {
      const task = Promise.resolve(current.resume()).then(() => {
        if (current !== context || !audioAllowed()) {
          if (current.state !== 'closed') try { Promise.resolve(current.suspend()).catch(() => {}); } catch {}
          return false;
        }
        syncAmbience(); return current.state === 'running';
      }).catch(() => false);
      resumeTask = task;
      task.finally(() => { if (resumeTask === task) resumeTask = null; });
      return task;
    } catch { return Promise.resolve(false); }
  }
  /** Call directly from a player gesture, after sound has been enabled. */
  function unlockAudio() {
    if (destroyed || !preferences.sound || hidden() || window?.navigator?.userActivation?.isActive === false) return Promise.resolve(false);
    if (!context) {
      const AudioContext = window?.AudioContext || window?.webkitAudioContext;
      if (!AudioContext) return Promise.resolve(false);
      try {
        context = new AudioContext(); master = context.createGain(); effects = context.createGain();
        master.gain.value = 1; effects.gain.value = preferences.effects * 0.15;
        effects.connect(master); master.connect(context.destination);
      } catch {
        try { Promise.resolve(context?.close()).catch(() => {}); } catch {}
        context = null; master = null; effects = null; return Promise.resolve(false);
      }
    }
    unlocked = true;
    return resumeExisting();
  }
  function haptic(kind) {
    const spec = HAPTIC_PATTERNS[kind];
    if (!spec || destroyed || reducedMotion() || hidden()) return false;
    try {
      const capHaptics = window?.Capacitor?.Plugins?.Haptics;
      if (typeof capHaptics?.impact === 'function') {
        Promise.resolve(capHaptics.impact({ style: spec.style })).catch(() => {});
        return true;
      }
      if (typeof window?.navigator?.vibrate === 'function') {
        return window.navigator.vibrate(spec.ms) !== false;
      }
    } catch {}
    return false;
  }
  function playOscillator(from, to, duration, type, cutoff, peak = 0.16, delay = 0) {
    let source, filter = null, gain;
    try {
      while (voices.size >= 6) stopVoice(voices.values().next().value);
      const now = context.currentTime + delay;
      source = context.createOscillator(); gain = context.createGain();
      source.type = type; source.frequency.setValueAtTime(from, now); source.frequency.exponentialRampToValueAtTime(to, now + duration);
      gain.gain.setValueAtTime(0.0001, now); gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      if (cutoff && typeof context.createBiquadFilter === 'function') {
        filter = context.createBiquadFilter();
        filter.type = 'lowpass'; filter.frequency.value = cutoff; filter.Q.value = 0.7;
        source.connect(filter); filter.connect(gain);
      } else {
        source.connect(gain);
      }
      gain.connect(effects);
      const voice = { source, filter, gain }; voices.add(voice);
      source.onended = () => { voices.delete(voice); disconnect([source, filter, gain].filter(Boolean)); };
      source.start(now); source.stop(now + duration + 0.02); return true;
    } catch {
      const voice = [...voices].find(item => item.source === source);
      if (voice) stopVoice(voice);
      else { try { source?.stop(); } catch {} disconnect([source, filter, gain].filter(Boolean)); }
      return false;
    }
  }
  function cue(kind, options = null) {
    const tone = TONES[kind];
    if (!tone) return false;
    haptic(kind);
    if (!audioAllowed() || preferences.effects === 0 || context?.state !== 'running') return false;
    let [from, to, duration, type, cutoff, overtone] = tone;
    if (kind === 'pill' && Number.isFinite(options?.step) && options.step >= 0) {
      const idx = Math.min(PILL_SCALE.length - 1, Math.floor(options.step * (PILL_SCALE.length - 1) / 12));
      from = PILL_SCALE[idx];
      to = PILL_SCALE[Math.min(PILL_SCALE.length - 1, idx + 1)] * 0.94;
    } else if ((kind === 'navStep' || kind === 'navTab') && options?.direction === 'back') {
      [from, to] = [to, from];
    }
    const peak = QUIET_CUES.has(kind) ? 0.085 : 0.16;
    const ok = playOscillator(from, to, duration, type, cutoff, peak, 0);
    if (ok && overtone && voices.size < 6) {
      playOscillator(to, overtone, duration * 0.75, 'sine', cutoff, peak * 0.56, 0.055);
    }
    return ok;
  }
  function setScene(active) { if (destroyed) return; scene = active === true; syncAmbience(); }

  function phase(current, value) {
    const { element, onPhase } = current;
    element.dataset.phase = value;
    const label = element.querySelector?.('[data-reveal-status]');
    if (label) label.textContent = PHASE_LABELS[value];
    try { onPhase?.(value, element); } catch {}
  }
  function complete(current) {
    const { element } = current;
    element.dataset.revealState = 'complete'; phase(current, 'complete');
    // A presentation callback may have started a replacement on this element.
    if (activeReveal?.element === element) return;
    const skip = element.querySelector?.('[data-action="skip-reveal"]');
    if (!skip) return;
    if (document?.activeElement === skip || skip.contains?.(document?.activeElement)) {
      const next = element.querySelector('[data-action="next-round"]:not(:disabled)')
        || [...(element.querySelectorAll?.('button:not(:disabled),a[href],[tabindex="0"]') || [])].find(node => node !== skip && !node.hidden);
      if (next) next.focus({ preventScroll: true });
      else { if (!element.hasAttribute?.('tabindex')) element.setAttribute?.('tabindex', '-1'); element.focus?.({ preventScroll: true }); }
    }
    skip.hidden = true; skip.disabled = true;
  }
  function finishReveal() {
    if (!activeReveal) return;
    const prior = activeReveal; activeReveal = null;
    for (const timer of prior.timers) cancel(timer);
    prior.timers.clear(); complete(prior);
  }
  function reveal(element, { animate = true, onPhase = null, battle = false } = {}) {
    finishReveal();
    if (!element?.dataset) return;
    const current = { element, timers: new Set(), onPhase: typeof onPhase === 'function' ? onPhase : null };
    if (destroyed || !animate || reducedMotion() || preferences.pace === 'fast' || hidden()) { complete(current); return; }
    activeReveal = current;
    element.dataset.revealState = 'animating';
    const skip = element.querySelector?.('[data-action="skip-reveal"]');
    if (skip) { skip.hidden = false; skip.disabled = false; }
    phase(current, 'sealed');
    if (activeReveal !== current) return;
    const phases = [[100, 'bids', 'reveal'], [390, 'impact', 'impact'], ...(battle ? [[720, 'recovery', null], [1100, 'complete', null]] : [[760, 'complete', null]])];
    for (const [delay, value, sound] of phases) {
      const timer = schedule(() => {
        current.timers.delete(timer);
        if (activeReveal !== current) return;
        if (hidden() || element.isConnected === false || value === 'complete') { finishReveal(); return; }
        phase(current, value);
        if (activeReveal === current) cue(sound);
      }, delay);
      current.timers.add(timer);
    }
  }
  function setPreferences(patch) {
    if (destroyed) return getPreferences();
    preferences = normalizePreferences({ ...preferences, ...record(patch) });
    try { storage?.setItem(EXPERIENCE_KEY, JSON.stringify(preferences)); } catch {}
    if (reducedMotion() || preferences.pace === 'fast') finishReveal();
    setGain(master?.gain, preferences.sound ? 1 : 0);
    setGain(effects?.gain, preferences.effects * 0.15);
    if (!preferences.effects) for (const voice of [...voices]) stopVoice(voice);
    if (!audioAllowed()) suspendAudio();
    else { syncAmbience(); void resumeExisting(); }
    notify(); return getPreferences();
  }
  function motionChanged() { if (destroyed) return; if (reducedMotion()) finishReveal(); notify(); }
  function visibilityChanged() {
    if (destroyed) return;
    if (hidden()) { finishReveal(); suspendAudio(); }
    else void resumeExisting();
  }
  function pageHide() { pageHidden = true; visibilityChanged(); }
  function pageShow() { pageHidden = false; visibilityChanged(); }
  document?.addEventListener?.('visibilitychange', visibilityChanged);
  window?.addEventListener?.('pagehide', pageHide);
  window?.addEventListener?.('pageshow', pageShow);
  if (media?.addEventListener) media.addEventListener('change', motionChanged);
  else media?.addListener?.(motionChanged);
  function destroy() {
    if (destroyed) return;
    destroyed = true; finishReveal(); suspendAudio();
    document?.removeEventListener?.('visibilitychange', visibilityChanged);
    window?.removeEventListener?.('pagehide', pageHide);
    window?.removeEventListener?.('pageshow', pageShow);
    if (media?.removeEventListener) media.removeEventListener('change', motionChanged);
    else media?.removeListener?.(motionChanged);
    disconnect([effects, master].filter(Boolean));
    try { Promise.resolve(context?.close()).catch(() => {}); } catch {}
    context = null; master = null; effects = null;
  }
  return { getPreferences, setPreferences, reducedMotion, unlockAudio, cue, haptic, setScene, reveal, finishReveal, destroy };
}
