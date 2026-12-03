/** Path A+ Persistent Sanctuary Stage Coordinator (PR A).
 * Mounts ONE WebGL2 dark-jade ambient table backdrop + ONE transparent Canvas2D kinetic FX
 * overlay + sculpted procedural Foley layer across Mythseal's live app shell.
 * Purely presentational: never touches rules, RNG, saves, profile state, or DOM focus. */
import { clamp, createSpring, stepSpring } from './motion-springs.mjs';
import { createSanctuaryBackdrop } from './sanctuary-webgl.mjs';
import { createArenaFX } from './sanctuary-fx.mjs';
import { createArenaAudio } from './sanctuary-audio.mjs';
import {
  CARD_SLEEVE_CATALOG,
  CARD_SLEEVE_ORDER,
  COSMETIC_STORAGE_KEY,
  PLAYMAT_CATALOG,
  PLAYMAT_ORDER,
  applyPlaymatCssVars,
  loadCosmeticLoadout,
  renderMaterialCanvas,
  resolveCardSleeve,
  resolvePlaymat,
  saveCosmeticLoadout,
} from './cultural-materials.mjs';

export const COSMETIC_CHANGED_EVENT = 'mythseal:cosmetics-changed';

const composedTileCache = new Map();
export function clearComposedPlaymatCache() {
  composedTileCache.clear();
}

/** Resolve WebGL2 shader palette for any cultural Playmat while preserving dark-shell text contrast
 * (for light Xuan scroll paper, shifts gently into warm candlelit antique parchment tones). */
export function resolvePlaymatShaderPalette(playmatKey = 'obsidian') {
  const mat = resolvePlaymat(playmatKey);
  if (mat.lightMode) {
    return {
      key: mat.key,
      lightMode: true,
      baseColor: [0.165, 0.132, 0.092],
      midColor: [0.275, 0.228, 0.164],
      goldColor: [0.85, 0.68, 0.38],
      mistColor: [0.28, 0.23, 0.17],
      lanternColor: [0.96, 0.78, 0.46],
    };
  }
  return {
    key: mat.key,
    lightMode: false,
    baseColor: [...mat.shader.baseColor],
    midColor: [...mat.shader.midColor],
    goldColor: [...mat.shader.goldColor],
    mistColor: [...mat.shader.mistColor],
    lanternColor: [...mat.shader.lanternColor],
  };
}

/** Composite an opaque, seamless procedural East Asian craft tile (rich lacquer/mineral/brocade/paper
 * base + cultural-materials.mjs texture overlay) ready for WebGL2 uMaterialTex or Canvas2D repeat. */
export function composePlaymatTile(playmatKey = 'obsidian', { size = 384, document: doc = globalThis.document, createCanvas = null } = {}) {
  const mat = resolvePlaymat(playmatKey);
  const cacheKey = `${mat.key}:${size}`;
  if (!createCanvas && composedTileCache.has(cacheKey)) return composedTileCache.get(cacheKey);
  const canvas = typeof createCanvas === 'function' ? createCanvas(size, size) : doc?.createElement?.('canvas') || null;
  if (!canvas) return null;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;

  const pal = resolvePlaymatShaderPalette(mat.key);
  const rgbStr = (v, boost = 1) => `rgb(${Math.min(255, Math.round(v[0] * 255 * boost))}, ${Math.min(255, Math.round(v[1] * 255 * boost))}, ${Math.min(255, Math.round(v[2] * 255 * boost))})`;
  const grad = ctx.createRadialGradient?.(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.72);
  if (grad) {
    grad.addColorStop(0, rgbStr(pal.midColor, pal.lightMode ? 1.12 : 1.18));
    grad.addColorStop(1, rgbStr(pal.baseColor, pal.lightMode ? 1.0 : 1.05));
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = rgbStr(pal.midColor, 1.1);
  }
  ctx.fillRect(0, 0, size, size);

  const layer = renderMaterialCanvas(mat.material, { size, document: doc, createCanvas });
  if (layer && typeof ctx.drawImage === 'function') {
    ctx.save?.();
    if (pal.lightMode) {
      ctx.globalAlpha = 0.76;
      ctx.drawImage(layer, 0, 0, size, size);
    } else {
      ctx.globalAlpha = 1;
      ctx.drawImage(layer, 0, 0, size, size);
      // Reinforce subtle hand-crafted lacquer/brocade/crackle micro-highlights so they survive shader mix.
      ctx.globalAlpha = 0.65;
      ctx.drawImage(layer, 0, 0, size, size);
    }
    ctx.restore?.();
  }

  if (!createCanvas) composedTileCache.set(cacheKey, canvas);
  return canvas;
}

export const REALM_MOODS = Object.freeze({
  shanhai: Object.freeze({ aura: 0.22, tint: Object.freeze([0.56, 0.84, 0.68]) }),
  westward: Object.freeze({ aura: 0.36, tint: Object.freeze([0.96, 0.68, 0.32]) }),
  investiture: Object.freeze({ aura: 0.38, tint: Object.freeze([0.96, 0.46, 0.32]) }),
  'white-snake': Object.freeze({ aura: 0.34, tint: Object.freeze([0.56, 0.78, 0.96]) }),
});

export const PACK_MOODS = Object.freeze({
  ordinary: Object.freeze({ aura: 0.28, tint: Object.freeze([0.52, 0.82, 0.66]), color: '#78d2a4', glyph: '印' }),
  aa: Object.freeze({ aura: 0.56, tint: Object.freeze([0.94, 0.78, 0.40]), color: '#f4d17c', glyph: '畫' }),
  leader: Object.freeze({ aura: 0.72, tint: Object.freeze([0.98, 0.54, 0.28]), color: '#ff9457', glyph: '契' }),
  ink: Object.freeze({ aura: 0.82, tint: Object.freeze([0.42, 0.92, 0.74]), color: '#7ce4b8', glyph: '墨' }),
  treasure: Object.freeze({ aura: 0.92, tint: Object.freeze([1.0, 0.84, 0.34]), color: '#ffd966', glyph: '珍' }),
  god: Object.freeze({ aura: 1.0, tint: Object.freeze([1.0, 0.74, 0.38]), color: '#ffdd80', glyph: '神' }),
});

/** Pure mood resolver mapping screen, active story realm, combat Fury/HP, and pack grade
 * to WebGL2 sanctuary shader parameters. Zero DOM dependencies so Node tests verify it directly. */
export function resolveStageMood({ screen = 'home', worldId = null, fury = false, lowHp = 12, packMode = null } = {}) {
  if (packMode && PACK_MOODS[packMode]) {
    const pack = PACK_MOODS[packMode];
    return {
      fury: packMode === 'leader' || packMode === 'god',
      danger: 0,
      aura: pack.aura,
      tint: [...pack.tint],
      tension: packMode === 'ordinary' ? 0.2 : 0.7,
    };
  }
  if (screen === 'battle') {
    const hp = Number.isFinite(lowHp) ? lowHp : 12;
    const danger = hp <= 4 ? clamp((5 - hp) / 4, 0, 1) : 0;
    const realm = REALM_MOODS[worldId];
    return {
      fury: Boolean(fury),
      danger,
      aura: realm ? realm.aura * 0.55 : 0.12,
      tint: realm ? [...realm.tint] : [0.78, 0.64, 0.36],
      tension: Math.max(danger, fury ? 0.6 : 0.25),
    };
  }
  if (screen === 'world') {
    const realm = REALM_MOODS[worldId] || REALM_MOODS.shanhai;
    return { fury: false, danger: 0, aura: realm.aura, tint: [...realm.tint], tension: 0.15 };
  }
  if (screen === 'market') {
    return { fury: false, danger: 0, aura: 0.26, tint: [0.88, 0.72, 0.38], tension: 0.1 };
  }
  if (screen === 'arena') {
    return { fury: false, danger: 0, aura: 0.24, tint: [0.84, 0.58, 0.34], tension: 0.2 };
  }
  // Serene warm-jade lantern sanctuary for home / bag / collection / account
  return { fury: false, danger: 0, aura: 0.16, tint: [0.74, 0.64, 0.38], tension: 0 };
}

/** Pure playmat visibility resolver: strongest on the Battle Table, whisper-soft behind painterly scenes. */
export function resolvePlaymatBlend({ screen = 'home', fury = false } = {}) {
  if (screen === 'battle') return fury ? 0.48 : 0.42;
  if (screen === 'market' || screen === 'arena') return 0.26;
  return 0.18;
}

export function createSanctuaryStage({ document: doc = globalThis.document, window: win = globalThis.window, reducedMotion = () => false, getPreferences = () => ({ sound: false, effects: 0.6, ambience: 0.35 }) } = {}) {
  if (!doc?.body || !win || typeof doc.createElement !== 'function' || typeof doc.body.prepend !== 'function' || typeof doc.body.append !== 'function') {
    return {
      mode: 'inert',
      setMood() {},
      setPlaymat() { return false; },
      setCulturalPlaymat(key) { return resolvePlaymat(key); },
      getCosmeticLoadout() { return loadCosmeticLoadout(win?.localStorage ?? null); },
      clearPlaymat() {},
      syncPreferences() {},
      onCue() {},
      onSpark() {},
      onRibbonTear() {},
      onBattleCommit() {},
      onBattleImpact() {},
      onPackReveal() {},
      destroy() {},
    };
  }

  let destroyed = false;
  let rafId = null;
  let lastFrame = 0;
  let fxActiveUntil = 0;
  let hasPlaymat = false;
  let lastScreen = 'home';
  let lastFury = false;
  let playmatMixOverride = null;
  const pointerSpringX = createSpring(0.5);
  const pointerSpringY = createSpring(0.5);

  const bgCanvas = doc.createElement('canvas');
  bgCanvas.id = 'sanctuary-webgl';
  bgCanvas.setAttribute('aria-hidden', 'true');
  doc.body.prepend(bgCanvas);

  const fxCanvas = doc.createElement('canvas');
  fxCanvas.id = 'sanctuary-fx';
  fxCanvas.setAttribute('aria-hidden', 'true');
  doc.body.append(fxCanvas);

  const backdrop = createSanctuaryBackdrop(bgCanvas, { reducedMotion });
  const fx = createArenaFX(fxCanvas, { reducedMotion });
  const audio = createArenaAudio({ defaultEnabled: false });

  const nowMs = () => (typeof win.performance?.now === 'function' ? win.performance.now() : Date.now());
  const isHidden = () => doc.hidden === true;
  const markFxWindow = (ms = 1100) => {
    fxActiveUntil = Math.max(fxActiveUntil, nowMs() + ms);
    ensureLoop();
  };

  function resize() {
    if (destroyed) return;
    const w = Math.max(1, win.innerWidth || 1280);
    const h = Math.max(1, win.innerHeight || 800);
    const dpr = win.devicePixelRatio || 1;
    backdrop.resize(w, h, dpr);
    fx.resize(w, h, dpr);
    // Paint an immediate calm frame even when reducedMotion stops the loop.
    backdrop.render(0.016);
  }

  function stopLoop() {
    if (rafId !== null) {
      win.cancelAnimationFrame?.(rafId);
      rafId = null;
    }
  }

  function tick(ts) {
    rafId = null;
    if (destroyed || isHidden()) return;
    const rawDt = lastFrame ? clamp((ts - lastFrame) / 1000, 0.001, 0.05) : 0.016;
    lastFrame = ts;

    const calm = reducedMotion();
    stepSpring(pointerSpringX, rawDt, { stiffness: 90, damping: 18, snap: calm });
    stepSpring(pointerSpringY, rawDt, { stiffness: 90, damping: 18, snap: calm });
    backdrop.setPointer(pointerSpringX.value, pointerSpringY.value);
    backdrop.render(rawDt);
    fx.update(rawDt);

    if (!calm || ts < fxActiveUntil) {
      rafId = win.requestAnimationFrame?.(tick) ?? null;
    }
  }

  function ensureLoop() {
    if (destroyed || isHidden() || rafId !== null) return;
    if (reducedMotion() && nowMs() >= fxActiveUntil) {
      backdrop.render(0.016);
      return;
    }
    lastFrame = nowMs();
    rafId = win.requestAnimationFrame?.(tick) ?? null;
  }

  function syncPreferences() {
    if (destroyed) return;
    const prefs = getPreferences() || {};
    const allowSound = Boolean(prefs.sound) && !isHidden();
    audio.setVolumes({ effects: prefs.effects ?? 0.6, ambience: prefs.ambience ?? 0.35 });
    audio.setEnabled(allowSound);
    if (allowSound) audio.resume();
    else audio.suspend();
    if (reducedMotion()) {
      stopLoop();
      backdrop.render(0.016);
    } else {
      ensureLoop();
    }
  }

  function setMood(input = {}) {
    if (destroyed) return;
    if (input.screen) lastScreen = input.screen;
    lastFury = Boolean(input.fury);
    const mood = resolveStageMood(input);
    backdrop.setFury(mood.fury);
    backdrop.setDanger(mood.danger);
    backdrop.setAura(mood.aura, mood.tint);
    if (hasPlaymat) {
      backdrop.setPlaymatMix?.(playmatMixOverride ?? resolvePlaymatBlend({ screen: lastScreen, fury: lastFury }));
    }
    audio.setTension(mood.tension);
    if (reducedMotion()) backdrop.render(0.016);
    else ensureLoop();
  }

  function setPlaymat(source, { mix = null, tile = 1.6 } = {}) {
    if (destroyed) return false;
    if (!source) {
      clearPlaymat();
      return false;
    }
    // Seamlessly upgrade raw transparent cultural-materials overlay canvases (e.g. from app.mjs)
    // to opaque full-palette composed tiles + WebGL2 palette uniforms so every craft renders richly.
    const activeMatKey = doc.documentElement?.dataset?.playmat;
    let uploadSource = source;
    let effectiveTile = tile;
    if (activeMatKey && PLAYMAT_CATALOG[activeMatKey]) {
      const mat = PLAYMAT_CATALOG[activeMatKey];
      const rawOverlay = renderMaterialCanvas(mat.material, { size: source.width || 384, document: doc });
      if (rawOverlay && source === rawOverlay) {
        backdrop.setPlaymatPalette?.({
          ...resolvePlaymatShaderPalette(mat.key),
          instant: reducedMotion(),
        });
        uploadSource = composePlaymatTile(mat.key, { size: source.width || 384, document: doc }) || source;
        effectiveTile = 1.55;
        mix = null;
      }
    }
    playmatMixOverride = Number.isFinite(mix) ? clamp(mix, 0, 0.85) : null;
    const effectiveMix = playmatMixOverride ?? resolvePlaymatBlend({ screen: lastScreen, fury: lastFury });
    const ok = Boolean(backdrop.setPlaymatTexture?.(uploadSource, { mix: effectiveMix, tile: effectiveTile }));
    hasPlaymat = ok;
    if (reducedMotion()) backdrop.render(0.016);
    else ensureLoop();
    return ok;
  }

  function clearPlaymat() {
    if (destroyed) return;
    hasPlaymat = false;
    playmatMixOverride = null;
    backdrop.clearPlaymatTexture?.();
    if (reducedMotion()) backdrop.render(0.016);
  }

  function applyCulturalPlaymat(playmatKey, { instant = false } = {}) {
    const mat = resolvePlaymat(playmatKey);
    if (destroyed) return mat;
    if (doc.documentElement) applyPlaymatCssVars(mat.key, doc.documentElement);
    backdrop.setPlaymatPalette?.({
      ...resolvePlaymatShaderPalette(mat.key),
      instant: instant || reducedMotion(),
    });
    const tile = composePlaymatTile(mat.key, { size: 384, document: doc });
    if (tile) {
      setPlaymat(tile, { tile: 1.55 });
    } else if (reducedMotion()) {
      backdrop.render(0.016);
    }
    return mat;
  }

  function syncCulturalCosmetics(detail = null, { instant = false } = {}) {
    if (destroyed) return;
    const store = win.localStorage ?? null;
    const loadout = detail?.playmat ? { ...loadCosmeticLoadout(store), ...detail } : loadCosmeticLoadout(store);
    applyCulturalPlaymat(loadout.playmat, { instant });
    syncCraftPickerState(loadout);
  }

  function selectCosmetic(patch) {
    // When app.mjs native #experience-playmat/#experience-sleeve selects exist, drive them as single source of truth.
    const matSel = patch.playmat ? doc.getElementById?.('experience-playmat') : null;
    if (matSel) {
      const opt = [...matSel.options].find(o => o.value === patch.playmat);
      if (opt && !opt.disabled) {
        matSel.value = patch.playmat;
        matSel.dispatchEvent(new win.Event('change', { bubbles: true }));
        return loadCosmeticLoadout(win.localStorage ?? null);
      }
      return loadCosmeticLoadout(win.localStorage ?? null);
    }
    const slSel = patch.sleeve ? doc.getElementById?.('experience-sleeve') : null;
    if (slSel) {
      const opt = [...slSel.options].find(o => o.value === patch.sleeve);
      if (opt && !opt.disabled) {
        slSel.value = patch.sleeve;
        slSel.dispatchEvent(new win.Event('change', { bubbles: true }));
        return loadCosmeticLoadout(win.localStorage ?? null);
      }
      return loadCosmeticLoadout(win.localStorage ?? null);
    }
    const store = win.localStorage ?? null;
    const current = loadCosmeticLoadout(store);
    const next = saveCosmeticLoadout({ ...current, ...patch }, store);
    applyCulturalPlaymat(next.playmat);
    syncCraftPickerState(next);
    if (typeof win.CustomEvent === 'function' && typeof win.dispatchEvent === 'function') {
      win.dispatchEvent(new win.CustomEvent(COSMETIC_CHANGED_EVENT, { detail: next }));
    }
    return next;
  }

  function syncCraftPickerState(loadout = loadCosmeticLoadout(win.localStorage ?? null)) {
    const picker = doc.querySelector?.('.craft-picker-panel');
    if (!picker) return;
    for (const btn of picker.querySelectorAll('[data-craft-playmat]')) {
      const active = btn.dataset.craftPlaymat === loadout.playmat;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
    }
    for (const btn of picker.querySelectorAll('[data-craft-sleeve]')) {
      const active = btn.dataset.craftSleeve === loadout.sleeve;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
    }
    const label = picker.querySelector('[data-craft-active-label]');
    if (label) {
      const mat = resolvePlaymat(loadout.playmat);
      const sl = resolveCardSleeve(loadout.sleeve);
      label.textContent = `${mat.fullName} · ${sl.name}`;
    }
  }

  function mountCraftPickerInSettings() {
    if (destroyed || typeof doc.getElementById !== 'function') return;
    const overlay = doc.getElementById('overlay-root');
    if (!overlay) return;
    const settingsModal = overlay.querySelector?.('.modal.experience-settings');
    if (!settingsModal || settingsModal.querySelector('.craft-picker-panel')) return;
    const surface = settingsModal.querySelector('.scene-dialog-surface') || settingsModal;
    const settingsMod = surface.querySelector('[data-viewport-module="settings"]');
    if (!settingsMod) return;
    const loadout = loadCosmeticLoadout(win.localStorage ?? null);

    // Native silk-bookmark 2-tab row: 聲息與節奏 (original) | 弈席古法 (live 6-Playmat / 5-Sleeve studio)
    const tabBar = doc.createElement('div');
    tabBar.className = 'viewport-module-tabs craft-settings-tabs';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', '顯示與弈席分頁');
    const soundTab = doc.createElement('button');
    soundTab.type = 'button';
    soundTab.setAttribute('role', 'tab');
    soundTab.setAttribute('aria-selected', 'true');
    soundTab.dataset.craftTab = 'settings';
    soundTab.textContent = '聲息與節奏';
    const craftTab = doc.createElement('button');
    craftTab.type = 'button';
    craftTab.setAttribute('role', 'tab');
    craftTab.setAttribute('aria-selected', 'false');
    craftTab.dataset.craftTab = 'craft';
    craftTab.textContent = '弈席古法';
    tabBar.append(soundTab, craftTab);

    const panel = doc.createElement('section');
    panel.className = 'craft-picker-panel';
    panel.dataset.craftPicker = 'true';
    panel.hidden = true;

    const head = doc.createElement('div');
    head.className = 'craft-picker-head';
    const title = doc.createElement('span');
    title.className = 'craft-picker-title';
    title.textContent = '東方器物弈席與卡背';
    const activeNote = doc.createElement('small');
    activeNote.dataset.craftActiveLabel = 'true';
    activeNote.className = 'craft-picker-meta';
    head.append(title, activeNote);

    const matSel = settingsModal.querySelector('#experience-playmat');
    const slSel = settingsModal.querySelector('#experience-sleeve');
    const isOptLocked = (sel, val) => Boolean(sel && [...sel.options].find(o => o.value === val)?.disabled);

    const matLabel = doc.createElement('div');
    matLabel.className = 'craft-section-label';
    matLabel.textContent = '弈席古法（即時切換桌面材質與朱砂印章）';
    const matRow = doc.createElement('div');
    matRow.className = 'craft-swatch-grid';
    matRow.setAttribute('role', 'group');
    matRow.setAttribute('aria-label', '切換弈席古法');
    for (const key of PLAYMAT_ORDER) {
      const mat = PLAYMAT_CATALOG[key];
      const locked = isOptLocked(matSel, mat.key);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'craft-swatch-btn';
      btn.dataset.craftPlaymat = mat.key;
      btn.disabled = locked;
      btn.setAttribute('aria-pressed', String(mat.key === loadout.playmat));
      btn.title = locked ? `${mat.fullName}（未解鎖）` : mat.fullName;
      btn.innerHTML = `<i class="craft-swatch-dot" style="--sw:${mat.css.swatch};--sw2:${mat.css.swatchSecondary}"></i><span class="craft-swatch-copy"><b>${mat.name}</b><small>${locked ? '試煉／後章解鎖' : mat.craftLabel}</small></span><em class="craft-chop-tag" aria-hidden="true">${mat.chopGlyph}</em>`;
      btn.addEventListener('click', () => selectCosmetic({ playmat: mat.key }));
      matRow.append(btn);
    }

    const sleeveLabel = doc.createElement('div');
    sleeveLabel.className = 'craft-section-label';
    sleeveLabel.textContent = '靈卡背紋（WX-01 開封卡背與戰局飾邊）';
    const sleeveRow = doc.createElement('div');
    sleeveRow.className = 'craft-swatch-row craft-sleeve-row';
    sleeveRow.setAttribute('role', 'group');
    sleeveRow.setAttribute('aria-label', '切換卡背紋飾');
    for (const key of CARD_SLEEVE_ORDER) {
      const sl = CARD_SLEEVE_CATALOG[key];
      const locked = isOptLocked(slSel, sl.key);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'craft-swatch-btn is-sleeve';
      btn.dataset.craftSleeve = sl.key;
      btn.disabled = locked;
      btn.setAttribute('aria-pressed', String(sl.key === loadout.sleeve));
      btn.title = locked ? `${sl.fullName}（未解鎖）` : sl.fullName;
      btn.innerHTML = `<i class="craft-swatch-dot" style="--sw:${sl.borderColor};--sw2:${sl.baseColor}"></i><span>${sl.name}${locked ? ' · 鎖' : ''}</span>`;
      btn.addEventListener('click', () => selectCosmetic({ sleeve: sl.key }));
      sleeveRow.append(btn);
    }

    panel.append(head, matLabel, matRow, sleeveLabel, sleeveRow);

    const switchTab = target => {
      const isCraft = target === 'craft';
      soundTab.setAttribute('aria-selected', String(!isCraft));
      craftTab.setAttribute('aria-selected', String(isCraft));
      settingsMod.hidden = isCraft;
      panel.hidden = !isCraft;
      if (!isCraft && typeof win.Event === 'function' && typeof win.dispatchEvent === 'function') {
        win.requestAnimationFrame?.(() => {
          if (!destroyed) win.dispatchEvent(new win.Event('resize'));
        });
      }
    };
    soundTab.addEventListener('click', () => switchTab('settings'));
    craftTab.addEventListener('click', () => switchTab('craft'));

    const fixedActions = surface.querySelector('.dialog-fixed-actions');
    surface.insertBefore(tabBar, settingsMod);
    if (fixedActions) surface.insertBefore(panel, fixedActions);
    else surface.append(panel);
    syncCraftPickerState(loadout);
    if (typeof win.Event === 'function' && typeof win.dispatchEvent === 'function') {
      win.requestAnimationFrame?.(() => {
        if (!destroyed) win.dispatchEvent(new win.Event('resize'));
      });
    }
  }

  function centerPoint() {
    return { x: (win.innerWidth || 1280) * 0.5, y: (win.innerHeight || 800) * 0.46 };
  }

  function onCue(kind, options = null) {
    if (destroyed || isHidden()) return;
    const prefs = getPreferences() || {};
    const allowAudio = Boolean(prefs.sound) && (prefs.effects ?? 0.6) > 0;
    if (allowAudio) audio.unlock();

    const center = centerPoint();
    if (kind === 'commit') {
      if (allowAudio) audio.sealStamp();
      fx.spawnSealBurst({ x: center.x, y: center.y, glyph: '契', color: '#d9553b' });
      backdrop.flash(0.35);
      markFxWindow(900);
    } else if (kind === 'fury') {
      if (allowAudio) audio.furyToggle(options?.active !== false);
      if (options?.active !== false) {
        fx.spawnSealBurst({ x: center.x, y: center.y, glyph: '怒', color: '#ff7c42' });
        markFxWindow(850);
      }
    } else if (kind === 'select') {
      if (allowAudio) audio.cardSlide();
    } else if (kind === 'pill') {
      if (allowAudio) audio.pillClink(Math.max(1, Number(options?.step || 1)));
    } else if (kind === 'recovery') {
      if (allowAudio) audio.healChime();
      fx.spawnHealMist({ x: center.x, y: center.y + 40, count: 16 });
      markFxWindow(1150);
    } else if (kind === 'win') {
      if (allowAudio) audio.matchEnd('player');
      fx.spawnRarityFlourish({ x: center.x, y: center.y, treatment: 'aa', glyph: '勝' });
      markFxWindow(1200);
    } else if (kind === 'packUnseal') {
      const mode = options?.mode || 'ordinary';
      const meta = PACK_MOODS[mode] || PACK_MOODS.ordinary;
      if (allowAudio) audio.packUnseal(mode);
      backdrop.flash(mode === 'ordinary' ? 0.55 : 0.95);
      fx.spawnSealBurst({ x: center.x, y: center.y, glyph: meta.glyph, color: meta.color });
      markFxWindow(1100);
    } else if (kind === 'rarityCommon' || kind === 'rarityRare' || kind === 'rarityEpic') {
      const treatment = options?.treatment || (kind === 'rarityEpic' ? 'aa' : 'base');
      onPackReveal({ treatment, x: options?.x ?? null, y: options?.y ?? null });
    }
  }

  function onSpark({ x, y, fury = false } = {}) {
    if (destroyed || isHidden()) return;
    fx.spawnPillSpark({ x: x ?? centerPoint().x, y: y ?? centerPoint().y, fury });
    markFxWindow(550);
  }

  function onRibbonTear({ x, y, ratio = 0, mode = 'ordinary' } = {}) {
    if (destroyed || isHidden()) return;
    const prefs = getPreferences() || {};
    const allowAudio = Boolean(prefs.sound) && (prefs.effects ?? 0.6) > 0;
    const clamped = clamp(Number(ratio) || 0, 0, 1);
    if (allowAudio) {
      audio.unlock();
      audio.tearProgress(clamped);
    }
    const meta = PACK_MOODS[mode] || PACK_MOODS.ordinary;
    fx.spawnRibbonTear({
      x: x ?? centerPoint().x,
      y: y ?? centerPoint().y,
      color: meta.color,
      intensity: 0.65 + clamped * 1.15,
    });
    if (clamped >= 0.35 && PACK_MOODS[mode]) {
      backdrop.setAura(meta.aura * (0.55 + clamped * 0.45), [...meta.tint]);
      if (mode === 'leader' || mode === 'god') backdrop.setFury(true);
    }
    markFxWindow(700);
  }

  function rectCenter(el) {
    if (!el?.getBoundingClientRect) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) return null;
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
  }

  function onBattleCommit({ playerCost = 0, opponentCost = 0, playerFury = false, opponentFury = false, root = null } = {}) {
    if (destroyed || isHidden()) return;
    const w = win.innerWidth || 1280;
    const h = win.innerHeight || 800;
    const playerFrom = rectCenter(root?.querySelector?.('.battle-edge[data-side="player"] .battle-pill-tray')) || { x: w * 0.25, y: h * 0.8 };
    const playerTo = rectCenter(root?.querySelector?.('.battle-slot[data-side="player"]')) || { x: w * 0.62, y: h * 0.48 };
    const oppFrom = rectCenter(root?.querySelector?.('.battle-edge[data-side="opponent"] .battle-pill-tray')) || { x: w * 0.25, y: h * 0.24 };
    const oppTo = rectCenter(root?.querySelector?.('.battle-slot[data-side="opponent"]')) || { x: w * 0.38, y: h * 0.48 };

    if (playerCost > 0) {
      fx.spawnPillArc({ fromX: playerFrom.x, fromY: playerFrom.y, toX: playerTo.x, toY: playerTo.y, count: Math.min(8, playerCost), fury: playerFury });
    }
    if (opponentCost > 0) {
      fx.spawnPillArc({ fromX: oppFrom.x, fromY: oppFrom.y, toX: oppTo.x, toY: oppTo.y, count: Math.min(8, opponentCost), fury: opponentFury });
    }
    if (playerCost > 0 || opponentCost > 0) markFxWindow(950);
  }

  function onBattleImpact({ winner = 'player', damage = 0, fury = false, factionColor = '#f0ca78', sourcePoint = null, targetPoint = null, dialog = null } = {}) {
    if (destroyed || isHidden()) return;
    const prefs = getPreferences() || {};
    const allowAudio = Boolean(prefs.sound) && (prefs.effects ?? 0.6) > 0;
    const heavy = damage >= 5 || Boolean(fury);
    if (allowAudio) {
      audio.unlock();
      audio.clashImpact({ damage, heavy });
    }
    const w = win.innerWidth || 1280;
    const h = win.innerHeight || 800;
    const loser = winner === 'player' ? 'opponent' : 'player';
    const measuredFrom = rectCenter(dialog?.querySelector?.(`.clash-side[data-side="${winner}"] .clash-card-frame`));
    const measuredTo = rectCenter(dialog?.querySelector?.(`.clash-side[data-side="${loser}"] .clash-card-frame`));
    const from = sourcePoint || measuredFrom || { x: winner === 'player' ? w * 0.36 : w * 0.64, y: h * 0.46 };
    const to = targetPoint || measuredTo || { x: winner === 'player' ? w * 0.64 : w * 0.36, y: h * 0.46 };
    backdrop.flash(heavy ? 0.85 : 0.48);
    fx.spawnInkSlash({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, color: factionColor, heavy });
    if (damage > 0) {
      fx.spawnFloater({ x: to.x, y: to.y - 22, text: `-${damage}`, color: heavy ? '#ff8b59' : '#f4cf84', size: heavy ? 38 : 30 });
      fx.spawnJadeShatter({ x: to.x, y: to.y + 18, count: heavy ? 18 : 10 });
    }
    markFxWindow(1250);
  }

  function onPackReveal({ treatment = 'base', x = null, y = null } = {}) {
    if (destroyed || isHidden()) return;
    const prefs = getPreferences() || {};
    const allowAudio = Boolean(prefs.sound) && (prefs.effects ?? 0.6) > 0;
    if (allowAudio) {
      audio.unlock();
      audio.cardFlip({ special: treatment !== 'base' });
      audio.rarityReveal(treatment);
    }
    const pt = { x: x ?? (win.innerWidth || 1280) * 0.5, y: y ?? (win.innerHeight || 800) * 0.48 };
    const glyph = PACK_MOODS[treatment]?.glyph || '';
    fx.spawnRarityFlourish({ x: pt.x, y: pt.y, treatment, glyph: treatment === 'base' ? '' : glyph });
    if (treatment !== 'base') backdrop.flash(treatment === 'treasure' || treatment === 'ink' ? 0.85 : 0.48);
    markFxWindow(1200);
  }

  const onPointerMove = event => {
    if (destroyed || reducedMotion()) return;
    pointerSpringX.target = clamp(event.clientX / Math.max(1, win.innerWidth || 1), 0, 1);
    pointerSpringY.target = clamp(event.clientY / Math.max(1, win.innerHeight || 1), 0, 1);
  };
  const onVisibility = () => {
    if (destroyed) return;
    if (isHidden()) { stopLoop(); audio.suspend(); }
    else { syncPreferences(); ensureLoop(); }
  };
  const onCosmeticsChanged = event => syncCulturalCosmetics(event?.detail || null);
  const onCosmeticStorage = event => {
    if (event?.key === COSMETIC_STORAGE_KEY) syncCulturalCosmetics();
  };

  let overlayObserver = null;
  const overlayRoot = doc.getElementById?.('overlay-root') || null;
  if (overlayRoot && typeof win.MutationObserver === 'function') {
    overlayObserver = new win.MutationObserver(() => mountCraftPickerInSettings());
    overlayObserver.observe(overlayRoot, { childList: true, subtree: true });
  }

  win.addEventListener?.('resize', resize);
  win.addEventListener?.('pointermove', onPointerMove, { passive: true });
  doc.addEventListener?.('visibilitychange', onVisibility);
  win.addEventListener?.('pagehide', onVisibility);
  win.addEventListener?.('pageshow', onVisibility);
  win.addEventListener?.(COSMETIC_CHANGED_EVENT, onCosmeticsChanged);
  win.addEventListener?.('storage', onCosmeticStorage);

  resize();
  syncCulturalCosmetics(null, { instant: true });
  syncPreferences();
  ensureLoop();

  return {
    get mode() { return backdrop.mode; },
    setMood,
    setPlaymat,
    setCulturalPlaymat(key) { return applyCulturalPlaymat(key); },
    getCosmeticLoadout() { return loadCosmeticLoadout(win.localStorage ?? null); },
    clearPlaymat,
    syncPreferences,
    onCue,
    onSpark,
    onRibbonTear,
    onBattleCommit,
    onBattleImpact,
    onPackReveal,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      audio.suspend();
      overlayObserver?.disconnect?.();
      overlayObserver = null;
      win.removeEventListener?.('resize', resize);
      win.removeEventListener?.('pointermove', onPointerMove);
      doc.removeEventListener?.('visibilitychange', onVisibility);
      win.removeEventListener?.('pagehide', onVisibility);
      win.removeEventListener?.('pageshow', onVisibility);
      win.removeEventListener?.(COSMETIC_CHANGED_EVENT, onCosmeticsChanged);
      win.removeEventListener?.('storage', onCosmeticStorage);
      bgCanvas.remove();
      fxCanvas.remove();
    },
  };
}
