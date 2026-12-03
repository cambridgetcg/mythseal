/** Path A+ Live Battle Table Kinetic Controller (PR B).
 * Progressively enhances `.screen-battle` DOM from `battle-ui.mjs` with:
 * - 3D specular foil & pointer tilt on battle cards
 * - Pointer drag-to-stage with Balatro/Hearthstone velocity tilt (`dragVelocityTilt`)
 * - Direct pointer-scrubbing across the 12 physical jade pill capsules
 * - Keyboard battle shortcuts (`1-4`, `F`, `-/+`) and native Steam Deck / Xbox Gamepad API
 * Strictly non-invasive: dispatches through existing `[data-action]` & `#pill-slider` hooks
 * so coach marks, accessibility labels, and all battle rules stay 100% intact. */
import { clamp, dragVelocityTilt } from './motion-springs.mjs';
import { loadSavedOath, resolveBattleWhisper } from './story-journey.mjs';
import {
  COSMETIC_STORAGE_KEY,
  buildCinnabarChopCanvas,
  loadCosmeticLoadout,
  resolveCardSleeve,
  resolvePlaymat,
} from './cultural-materials.mjs';

const COSMETIC_CHANGED_EVENT = 'mythseal:cosmetics-changed';

/** Pure resolver mapping saved cosmetic loadout to Battle Table craft attributes & Yin-Ni chop glyph. */
export function resolveBattleCraftAttrs(loadout = null) {
  const mat = resolvePlaymat(loadout?.playmat);
  const sleeve = resolveCardSleeve(loadout?.sleeve);
  return {
    playmat: mat.key,
    sleeve: sleeve.key,
    chopGlyph: mat.chopGlyph,
    chopInverted: Boolean(mat.lightMode),
    sleeveBorder: sleeve.borderColor,
    sleeveAccent: sleeve.accentColor,
    matGold: mat.lightMode ? '#d8ad5e' : mat.css.gold,
  };
}

/** Compute 0..maxPills target from horizontal pointer position across the 12-pill tray. */
export function pillCountFromTrayRatio(ratio, maxPills, totalSlots = 12) {
  const safeMax = Math.max(0, Math.floor(maxPills || 0));
  if (safeMax === 0) return 0;
  const clamped = clamp(Number(ratio) || 0, 0, 1);
  if (clamped < 0.04) return 0;
  return clamp(Math.ceil(clamped * totalSlots), 0, safeMax);
}

/** Map a standard Gamepad button index (Xbox / Steam Deck layout) to a battle command. */
export function mapGamepadBattleButton(buttonIndex, { modalOpen = false, revealAnimating = false } = {}) {
  if (modalOpen) {
    if (buttonIndex === 0) return revealAnimating ? 'skip-reveal' : 'modal-primary';
    if (buttonIndex === 1) return 'modal-back';
    return null;
  }
  const map = {
    14: 'card-prev',
    15: 'card-next',
    4: 'pill-minus',
    5: 'pill-plus',
    3: 'fury',
    2: 'inspect',
    0: 'commit',
    1: 'battle-menu',
  };
  return map[buttonIndex] ?? null;
}

export function createBattleStage({
  document: doc = globalThis.document,
  window: win = globalThis.window,
  appRoot = null,
  overlayRoot = null,
  isBattleScreen = () => false,
  reducedMotion = () => false,
  onSpark = null,
} = {}) {
  if (!doc || !win || !appRoot || typeof doc.addEventListener !== 'function') {
    return { sync() {}, destroy() {} };
  }

  let destroyed = false;
  let dragging = null;
  let scrubbing = null;
  let gamepadRaf = null;
  const prevPadButtons = new Map();

  function activeTable() {
    if (!isBattleScreen()) return null;
    return appRoot.querySelector?.('.battle-table[data-battle-phase="planning"]') || null;
  }

  function applyPillSliderValue(next) {
    const slider = appRoot.querySelector?.('#pill-slider');
    if (!slider || slider.disabled) return;
    const max = Number(slider.max || 0);
    const val = clamp(Math.round(next), 0, max);
    if (Number(slider.value) === val) return;
    slider.value = String(val);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // 1. 3D Specular Foil & Subtle Card Tilt
  const onPointerMove = event => {
    if (destroyed) return;
    if (dragging && event.pointerId === dragging.pointerId) {
      updateDrag(event);
      return;
    }
    if (scrubbing && event.pointerId === scrubbing.pointerId) {
      updateScrub(event);
      return;
    }
    if (reducedMotion() || !isBattleScreen()) return;
    const card = event.target?.closest?.('.battle-mini, .clash-card-frame > .card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    card.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
    card.style.setProperty('--my', `${(ny * 100).toFixed(1)}%`);
    if (card.classList.contains('selectable')) {
      card.style.setProperty('--tilt-y', `${((nx - 0.5) * 12).toFixed(2)}deg`);
      card.style.setProperty('--tilt-x', `${((0.5 - ny) * 10).toFixed(2)}deg`);
    }
  };

  const onPointerOut = event => {
    const card = event.target?.closest?.('.battle-mini, .clash-card-frame > .card');
    if (!card || card.contains(event.relatedTarget)) return;
    card.style.removeProperty('--tilt-x');
    card.style.removeProperty('--tilt-y');
  };

  // 2. Pointer Drag-to-Stage (Selectable Player Hand Cards) & Scrubbable Pill Tray
  const onPointerDown = event => {
    if (destroyed || (event.button !== 0 && event.pointerType === 'mouse')) return;
    const table = activeTable();
    if (!table) return;

    // A) Scrubbable 12-pill jade reserve
    const tray = event.target?.closest?.('.battle-edge[data-side="player"] .battle-pill-tray');
    if (tray) {
      const slider = appRoot.querySelector?.('#pill-slider');
      if (!slider || slider.disabled) return;
      const rect = tray.getBoundingClientRect();
      scrubbing = { pointerId: event.pointerId, rect, max: Number(slider.max || 0) };
      tray.setPointerCapture?.(event.pointerId);
      updateScrub(event);
      return;
    }

    // B) Drag-to-stage on any selectable ready player hand card
    if (reducedMotion()) return;
    const card = event.target?.closest?.('.player-hand .battle-mini.selectable:not(:disabled)');
    if (!card) return;
    dragging = {
      card,
      cardId: card.dataset.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: win.performance?.now?.() ?? Date.now(),
      active: false,
    };
  };

  function updateScrub(event) {
    if (!scrubbing) return;
    const ratio = (event.clientX - scrubbing.rect.left) / Math.max(1, scrubbing.rect.width);
    const next = pillCountFromTrayRatio(ratio, scrubbing.max, 12);
    applyPillSliderValue(next);
    if (next > 0) onSpark?.({ x: event.clientX, y: scrubbing.rect.top });
  }

  function updateDrag(event) {
    if (!dragging) return;
    const dxTotal = event.clientX - dragging.startX;
    const dyTotal = event.clientY - dragging.startY;
    if (!dragging.active) {
      if (Math.hypot(dxTotal, dyTotal) < 10) return;
      dragging.active = true;
      dragging.card.classList.add('is-kinetic-dragging');
      dragging.card.setPointerCapture?.(event.pointerId);
    }
    const now = win.performance?.now?.() ?? Date.now();
    const dt = Math.max(0.008, (now - dragging.lastTime) / 1000);
    const vx = (event.clientX - dragging.lastX) / dt;
    const vy = (event.clientY - dragging.lastY) / dt;
    dragging.lastX = event.clientX;
    dragging.lastY = event.clientY;
    dragging.lastTime = now;

    const tilt = dragVelocityTilt(vx, vy);
    dragging.card.style.transform = `translate3d(${dxTotal.toFixed(1)}px, ${dyTotal.toFixed(1)}px, 0) rotate(${tilt.rot.toFixed(2)}deg) scale(1.06)`;
    const zone = appRoot.querySelector?.('.battle-confrontation');
    if (zone) {
      const r = zone.getBoundingClientRect();
      const hot = event.clientX >= r.left - 36 && event.clientX <= r.right + 36 && event.clientY >= r.top - 48 && event.clientY <= r.bottom + 48;
      zone.classList.toggle('is-drop-hot', hot);
    }
  }

  function endPointer(event) {
    if (scrubbing && event.pointerId === scrubbing.pointerId) {
      scrubbing = null;
      return;
    }
    if (!dragging || event.pointerId !== dragging.pointerId) return;
    const drag = dragging;
    dragging = null;
    const zone = appRoot.querySelector?.('.battle-confrontation');
    const hot = zone?.classList.contains('is-drop-hot');
    zone?.classList.remove('is-drop-hot');
    drag.card.classList.remove('is-kinetic-dragging');
    drag.card.style.transform = '';

    if (drag.active && hot) {
      // Trigger the exact real app.mjs select action (and spark on drop!).
      if (drag.card.getAttribute('aria-pressed') !== 'true') {
        drag.card.click();
      }
      const slot = appRoot.querySelector?.('.battle-slot[data-side="player"]');
      if (slot) {
        const r = slot.getBoundingClientRect();
        onSpark?.({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 });
      }
      // Suppress synthetic click immediately following a drag drop
      const suppress = e => { e.preventDefault(); e.stopPropagation(); };
      drag.card.addEventListener('click', suppress, { capture: true, once: true });
      win.setTimeout?.(() => drag.card.removeEventListener('click', suppress, { capture: true }), 40);
    }
  }

  // 3. Native Steam Deck / Xbox Gamepad API Loop (activates on connected gamepad;
  // desktop keyboard shortcuts 1-4 / -+ / F / Enter are owned by app.mjs)
  function executeGamepadCommand(cmd) {
    if (!cmd) return;
    if (cmd === 'skip-reveal') {
      overlayRoot?.querySelector?.('[data-action="skip-reveal"]:not(:disabled)')?.click();
      return;
    }
    if (cmd === 'modal-primary') {
      (overlayRoot?.querySelector?.('[data-action="next-round"]:not(:disabled)')
        || overlayRoot?.querySelector?.('[data-action="next-encounter"]:not(:disabled)')
        || overlayRoot?.querySelector?.('button.primary:not(:disabled)'))?.click();
      return;
    }
    if (cmd === 'modal-back') {
      overlayRoot?.querySelector?.('[data-action="close-modal"], [data-action="end-home"]')?.click();
      return;
    }
    const table = activeTable();
    if (!table) return;
    if (cmd === 'card-prev' || cmd === 'card-next') {
      const ready = [...table.querySelectorAll('.player-hand .battle-mini.selectable:not(:disabled)')];
      if (!ready.length) return;
      const cur = Math.max(0, ready.findIndex(el => el.getAttribute('aria-pressed') === 'true'));
      const delta = cmd === 'card-next' ? 1 : -1;
      ready[(cur + delta + ready.length) % ready.length]?.click();
    } else if (cmd === 'pill-minus' || cmd === 'pill-plus' || cmd === 'fury' || cmd === 'commit' || cmd === 'battle-menu') {
      appRoot.querySelector?.(`[data-action="${cmd}"]:not(:disabled)`)?.click();
    } else if (cmd === 'inspect') {
      appRoot.querySelector?.('#battle-center-player, #battle-center-opponent')?.click();
    }
  }

  function pollGamepad() {
    gamepadRaf = null;
    if (destroyed || doc.hidden) return;
    const pads = win.navigator?.getGamepads?.();
    const pad = pads ? [...pads].find(Boolean) : null;
    if (!pad) return;

    if (isBattleScreen()) {
      const modal = overlayRoot?.querySelector?.('.modal');
      const modalOpen = Boolean(modal);
      const revealAnimating = modal?.dataset?.revealState === 'animating';
      for (const idx of [0, 1, 2, 3, 4, 5, 14, 15]) {
        const now = Boolean(pad.buttons[idx]?.pressed);
        const was = prevPadButtons.get(idx) ?? false;
        prevPadButtons.set(idx, now);
        if (now && !was) executeGamepadCommand(mapGamepadBattleButton(idx, { modalOpen, revealAnimating }));
      }
    }
    gamepadRaf = win.requestAnimationFrame?.(pollGamepad) ?? null;
  }

  function startGamepadIfConnected() {
    if (destroyed || gamepadRaf !== null || doc.hidden) return;
    const pads = win.navigator?.getGamepads?.();
    if (pads && [...pads].some(Boolean)) {
      gamepadRaf = win.requestAnimationFrame?.(pollGamepad) ?? null;
    }
  }

  const onGamepadConnected = () => startGamepadIfConnected();
  const onVisibility = () => {
    if (doc.hidden && gamepadRaf !== null) {
      win.cancelAnimationFrame?.(gamepadRaf);
      gamepadRaf = null;
    } else if (!doc.hidden) {
      startGamepadIfConnected();
    }
  };

  const onCosmeticsChanged = () => syncBattleCraft();
  const onCosmeticStorage = event => {
    if (event?.key === COSMETIC_STORAGE_KEY) syncBattleCraft();
  };

  doc.addEventListener('pointermove', onPointerMove, { passive: true });
  doc.addEventListener('pointerout', onPointerOut, { passive: true });
  doc.addEventListener('pointerdown', onPointerDown);
  win.addEventListener('pointerup', endPointer);
  win.addEventListener('pointercancel', endPointer);
  win.addEventListener('gamepadconnected', onGamepadConnected);
  win.addEventListener?.(COSMETIC_CHANGED_EVENT, onCosmeticsChanged);
  win.addEventListener?.('storage', onCosmeticStorage);
  doc.addEventListener('visibilitychange', onVisibility);

  startGamepadIfConnected();

  function syncBattleCraft() {
    if (destroyed || !isBattleScreen()) return;
    const table = appRoot.querySelector?.('.battle-table');
    if (!table) return;
    const craft = resolveBattleCraftAttrs(loadCosmeticLoadout(win.localStorage ?? null));
    if (table.dataset) {
      table.dataset.playmat = craft.playmat;
      table.dataset.sleeve = craft.sleeve;
    }
    if (table.style?.setProperty) {
      table.style.setProperty('--battle-sleeve-border', craft.sleeveBorder);
      table.style.setProperty('--battle-sleeve-accent', craft.sleeveAccent);
      table.style.setProperty('--battle-mat-gold', craft.matGold);
    }
    if (typeof doc.createElement !== 'function') return;
    const zone = table.querySelector?.('.battle-confrontation');
    if (!zone) return;
    const chopKey = `${craft.chopGlyph}:${craft.chopInverted ? 1 : 0}`;
    let chop = zone.querySelector?.('.battle-yinni-chop');
    if (chop && chop.dataset?.chopKey === chopKey) return;
    const canvas = buildCinnabarChopCanvas(craft.chopGlyph, { inverted: craft.chopInverted, document: doc });
    const dataUrl = canvas?.toDataURL?.('image/png');
    if (!dataUrl) return;
    if (!chop) {
      chop = doc.createElement('img');
      chop.className = 'battle-yinni-chop';
      chop.alt = '';
      chop.decoding = 'async';
      chop.setAttribute('aria-hidden', 'true');
      zone.append(chop);
    }
    if (chop.dataset) chop.dataset.chopKey = chopKey;
    chop.src = dataUrl;
  }

  function syncBattleWhisper() {
    if (destroyed || !isBattleScreen() || typeof doc.createElement !== 'function') return;
    const table = activeTable();
    if (!table || table.hasAttribute('data-coach-step')) return;
    const identity = table.querySelector('.battle-edge[data-side="player"] .battle-identity');
    if (!identity) return;
    const roundMatch = table.querySelector('.round-steps')?.textContent?.match(/第\s*(\d+)/);
    const round = roundMatch ? Number(roundMatch[1]) : 1;
    const leader = table.dataset.leader || 'player';
    const playerHp = Number(table.querySelector('.battle-resources[data-side="player"]')?.dataset?.hp ?? 12);
    const opponentHp = Number(table.querySelector('.battle-resources[data-side="opponent"]')?.dataset?.hp ?? 12);
    const enemyName = table.querySelector('.battle-edge[data-side="opponent"] .battle-identity h2')?.textContent || '';
    const oathId = loadSavedOath(win.localStorage);
    const beat = resolveBattleWhisper({ round, leader, playerHp, opponentHp, oathId, enemyName });
    let node = identity.querySelector('.battle-oath-whisper');
    if (!node) {
      node = doc.createElement('span');
      node.className = 'battle-oath-whisper';
      identity.append(node);
    }
    node.dataset.mood = beat.mood;
    node.textContent = `${beat.tag} · ${beat.text}`;
  }

  return {
    sync() {
      startGamepadIfConnected();
      syncBattleWhisper();
      syncBattleCraft();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (gamepadRaf !== null) win.cancelAnimationFrame?.(gamepadRaf);
      gamepadRaf = null;
      doc.removeEventListener('pointermove', onPointerMove);
      doc.removeEventListener('pointerout', onPointerOut);
      doc.removeEventListener('pointerdown', onPointerDown);
      win.removeEventListener('pointerup', endPointer);
      win.removeEventListener('pointercancel', endPointer);
      win.removeEventListener('gamepadconnected', onGamepadConnected);
      win.removeEventListener?.(COSMETIC_CHANGED_EVENT, onCosmeticsChanged);
      win.removeEventListener?.('storage', onCosmeticStorage);
      doc.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
