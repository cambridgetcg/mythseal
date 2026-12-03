/** Path A+ Live WX-01 Pack Unsealing Ritual (PR C).
 * Progressively enhances pack-ui.mjs / pack-opening.mjs with 3D silk-and-lacquer pack tilt,
 * interactive drag-to-tear vermilion wax ribbon, early WebGL2 rarity-aura telegraphing,
 * specular foil card tilt, rarity-rim back glow, and Steam Deck / Xbox Gamepad support.
 * Purely presentational: never mutates receipts, RNG, inventory, or pack-opening rules. */
import { clamp } from './motion-springs.mjs';
import {
  COSMETIC_STORAGE_KEY,
  buildCinnabarChopCanvas,
  getMaterialDataUrl,
  loadCosmeticLoadout,
  resolveCardSleeve,
  resolvePlaymat,
} from './cultural-materials.mjs';

const COSMETIC_CHANGED_EVENT = 'mythseal:cosmetics-changed';

/** Pure resolver mapping equipped Playmat & Card Sleeve to WX-01 pack ritual visual tokens. */
export function resolvePackCraftStyle(loadout = null) {
  const mat = resolvePlaymat(loadout?.playmat);
  const sleeve = resolveCardSleeve(loadout?.sleeve);
  return {
    playmat: mat.key,
    sleeve: sleeve.key,
    sleeveMaterial: sleeve.material,
    sleeveBg: sleeve.cssBg,
    sleeveBorder: sleeve.borderColor,
    sleeveAccent: sleeve.accentColor,
    sleeveEmblem: sleeve.emblemGlyph,
    sleeveLight: Boolean(sleeve.light),
    chopGlyph: mat.chopGlyph,
    chopInverted: Boolean(mat.lightMode),
    matGold: mat.lightMode ? '#d8ad5e' : mat.css.gold,
  };
}

/** Compute gentle 3D perspective tilt + specular light coordinates for the sealed pack. */
export function computePackTilt(nx = 0.5, ny = 0.5) {
  const cx = clamp(Number.isFinite(nx) ? nx : 0.5, 0, 1);
  const cy = clamp(Number.isFinite(ny) ? ny : 0.5, 0, 1);
  return {
    rx: Number(((0.5 - cy) * 16).toFixed(2)),
    ry: Number(((cx - 0.5) * 18).toFixed(2)),
    mx: Number((cx * 100).toFixed(1)),
    my: Number((cy * 100).toFixed(1)),
  };
}

/** Compute normalized 0..1 tear progress from horizontal pointer movement across the seal. */
export function computeTearRatio(startX, currentX, width = 180) {
  const span = Math.max(84, (Number.isFinite(width) ? width : 180) * 0.68);
  const dx = Math.abs((Number.isFinite(currentX) ? currentX : startX) - (Number.isFinite(startX) ? startX : 0));
  return clamp(dx / span, 0, 1);
}

/** Resolve the pack grade for either a single pack receipt or the active pack inside a 12/24 box. */
export function resolveActivePackMode(receipt, packIndex = 0) {
  if (!receipt) return 'ordinary';
  if (receipt.kind === 'box' && Array.isArray(receipt.packs)) {
    const idx = clamp(Math.floor(Number(packIndex) || 0), 0, Math.max(0, receipt.packs.length - 1));
    return receipt.packs[idx]?.mode || 'ordinary';
  }
  return receipt.mode || 'ordinary';
}

/** Decide whether a freshly opened receipt should pause at the tactile sealed wax-ribbon state. */
export function shouldHoldSealed(receipt, { recovered = false, reducedMotion = false, pace = 'normal' } = {}) {
  if (!receipt || recovered || reducedMotion || pace === 'fast') return false;
  return receipt.kind === 'pack' || receipt.kind === 'ticket' || receipt.kind === 'box';
}

export function createPackStage({
  root,
  receipt,
  sanctuaryStage = null,
  reducedMotion = () => false,
  onUnseal = () => {},
  document: doc = globalThis.document,
  window: win = globalThis.window,
} = {}) {
  if (
    !root ||
    !doc ||
    !win ||
    typeof doc.createElement !== 'function' ||
    typeof root.querySelector !== 'function' ||
    typeof root.addEventListener !== 'function'
  ) {
    return { sync() {}, destroy() {} };
  }

  let destroyed = false;
  let drag = null;
  let justTornAt = 0;
  let gpRaf = null;
  let gpAxisLock = false;
  let gpPrev = { a: false, b: false, y: false, left: false, right: false };

  root.classList.add('pack-stage-enhanced');

  // Inject decorative vermilion wax tear ribbon onto the existing sealed button (aria-hidden).
  const sealedBox = root.querySelector('.pack-sealed-box');
  if (sealedBox && !sealedBox.querySelector('.pack-wax-ribbon')) {
    const ribbon = doc.createElement('span');
    ribbon.className = 'pack-wax-ribbon';
    ribbon.setAttribute('aria-hidden', 'true');
    ribbon.innerHTML =
      '<span class="pack-wax-glow"></span>' +
      '<span class="pack-wax-seam"></span>' +
      '<span class="pack-wax-stamp">啟</span>' +
      '<span class="pack-wax-cue">滑開朱封 ▸</span>';
    sealedBox.append(ribbon);
    sealedBox.style.setProperty('--tear', '0');
  }

  const activeMode = () => resolveActivePackMode(receipt, Number(root.dataset.packIndex || 0));

  function syncPackCraft() {
    if (destroyed) return;
    const craft = resolvePackCraftStyle(loadCosmeticLoadout(win.localStorage ?? null));
    if (root.dataset) {
      root.dataset.playmat = craft.playmat;
      root.dataset.sleeve = craft.sleeve;
      root.dataset.sleeveLight = String(craft.sleeveLight);
    }
    if (root.style?.setProperty) {
      root.style.setProperty('--sleeve-bg', craft.sleeveBg);
      root.style.setProperty('--sleeve-border', craft.sleeveBorder);
      root.style.setProperty('--sleeve-accent', craft.sleeveAccent);
      root.style.setProperty('--pack-mat-gold', craft.matGold);
      const texUrl = getMaterialDataUrl(craft.sleeveMaterial, { size: 192, document: doc });
      if (texUrl) root.style.setProperty('--sleeve-tex', `url("${texUrl}")`);
    }
    if (sealedBox) {
      const chopKey = `${craft.chopGlyph}:${craft.chopInverted ? 1 : 0}`;
      let chop = sealedBox.querySelector('.pack-yinni-chop');
      if (!chop || chop.dataset?.chopKey !== chopKey) {
        const canvas = buildCinnabarChopCanvas(craft.chopGlyph, { inverted: craft.chopInverted, document: doc });
        const dataUrl = canvas?.toDataURL?.('image/png');
        if (dataUrl) {
          if (!chop) {
            chop = doc.createElement('img');
            chop.className = 'pack-yinni-chop';
            chop.alt = '';
            chop.decoding = 'async';
            chop.setAttribute('aria-hidden', 'true');
            sealedBox.append(chop);
          }
          if (chop.dataset) chop.dataset.chopKey = chopKey;
          chop.src = dataUrl;
        }
      }
    }
  }

  function updateSealedTilt(event) {
    if (destroyed || reducedMotion() || !sealedBox || root.dataset.phase !== 'sealed') return;
    if (event.pointerType === 'touch' && !drag) return;
    const rect = sealedBox.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const tilt = computePackTilt((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    sealedBox.style.setProperty('--pack-rx', `${tilt.rx}deg`);
    sealedBox.style.setProperty('--pack-ry', `${tilt.ry}deg`);
    sealedBox.style.setProperty('--mx', `${tilt.mx}%`);
    sealedBox.style.setProperty('--my', `${tilt.my}%`);
  }

  function resetSealedTilt() {
    if (!sealedBox) return;
    sealedBox.style.setProperty('--pack-rx', '0deg');
    sealedBox.style.setProperty('--pack-ry', '0deg');
    sealedBox.style.setProperty('--mx', '50%');
    sealedBox.style.setProperty('--my', '42%');
  }

  function completeTear() {
    if (destroyed || root.dataset.phase !== 'sealed') return;
    if (sealedBox) {
      sealedBox.style.setProperty('--tear', '1');
      sealedBox.classList.remove('is-tearing');
    }
    drag = null;
    justTornAt = Date.now();
    onUnseal();
  }

  function onSealedDown(event) {
    if (destroyed || root.dataset.phase !== 'sealed') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const rect = sealedBox.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width || 180,
      ratio: 0,
      lastTickRatio: -0.1,
      moved: false,
    };
    try { sealedBox.setPointerCapture?.(event.pointerId); } catch {}
  }

  function onSealedMove(event) {
    updateSealedTilt(event);
    if (!drag || drag.pointerId !== event.pointerId || root.dataset.phase !== 'sealed') return;
    const dx = Math.abs(event.clientX - drag.startX);
    const dy = Math.abs(event.clientY - drag.startY);
    if (!drag.moved && dx > 10 && dx >= dy * 0.7) {
      drag.moved = true;
      sealedBox.classList.add('is-tearing');
    }
    if (!drag.moved) return;
    const ratio = computeTearRatio(drag.startX, event.clientX, drag.width);
    drag.ratio = ratio;
    sealedBox.style.setProperty('--tear', ratio.toFixed(3));
    if (ratio - drag.lastTickRatio >= 0.085) {
      drag.lastTickRatio = ratio;
      sanctuaryStage?.onRibbonTear?.({
        x: event.clientX,
        y: event.clientY,
        ratio,
        mode: activeMode(),
      });
    }
    if (ratio >= 0.72) {
      completeTear();
    }
  }

  function onSealedUp(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { moved, ratio } = drag;
    drag = null;
    try { sealedBox?.releasePointerCapture?.(event.pointerId); } catch {}
    sealedBox?.classList.remove('is-tearing');
    if (moved && ratio >= 0.5) {
      completeTear();
    } else if (moved) {
      sealedBox?.style.setProperty('--tear', '0');
      justTornAt = Date.now();
    }
  }

  function onSealedClick(event) {
    // Suppress the click synthesized immediately after a drag-tear gesture so open() runs once.
    if (Date.now() - justTornAt < 280) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // Interactive 3D foil tilt for card backs and newly revealed cards inside the receipt modal.
  let activeTiltTarget = null;
  function clearCardTilt() {
    if (!activeTiltTarget) return;
    delete activeTiltTarget.dataset.foilHover;
    activeTiltTarget.style.removeProperty('--card-rx');
    activeTiltTarget.style.removeProperty('--card-ry');
    activeTiltTarget = null;
  }

  function onRootPointerMove(event) {
    if (destroyed || reducedMotion() || event.pointerType === 'touch') return;
    const target = event.target?.closest?.('.pack-card-back, .pack-owned-face > .card');
    if (target !== activeTiltTarget) clearCardTilt();
    if (!target || target.hidden || target.disabled) return;
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    activeTiltTarget = target;
    target.dataset.foilHover = 'true';
    target.style.setProperty('--card-rx', `${((0.5 - ny) * 11).toFixed(2)}deg`);
    target.style.setProperty('--card-ry', `${((nx - 0.5) * 13).toFixed(2)}deg`);
    target.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
    target.style.setProperty('--my', `${(ny * 100).toFixed(1)}%`);
  }

  // Native Steam Deck / Xbox Gamepad navigation inside pack-receipt modal.
  function pollGamepad() {
    gpRaf = null;
    if (destroyed || !root.isConnected) return;
    const pads = win.navigator?.getGamepads?.();
    const pad = pads ? [...pads].find(Boolean) : null;
    if (pad) {
      const pressed = idx => Boolean(pad.buttons?.[idx]?.pressed);
      const axisX = pad.axes?.[0] ?? 0;
      const a = pressed(0);
      const b = pressed(1) || pressed(9);
      const y = pressed(3);
      const left = pressed(14) || axisX < -0.55;
      const right = pressed(15) || axisX > 0.55;
      const phase = root.dataset.phase;

      if (phase === 'sealed') {
        if (a && !gpPrev.a) root.querySelector('[data-action="pack-open"]')?.click();
        else if (b && !gpPrev.b) root.querySelector('[data-action="pack-skip"]')?.click();
      } else if (phase === 'ready') {
        const backs = [...root.querySelectorAll('[data-action="pack-card-reveal"]')].filter(
          el => !el.hidden && !el.disabled && !el.closest('[hidden]'),
        );
        if (backs.length) {
          const curIdx = backs.indexOf(doc.activeElement);
          if ((left || right) && !gpAxisLock) {
            const delta = right ? 1 : -1;
            const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + backs.length) % backs.length;
            backs[nextIdx]?.focus({ preventScroll: true });
            gpAxisLock = true;
          }
          if (!left && !right) gpAxisLock = false;
          if (a && !gpPrev.a) (curIdx >= 0 ? backs[curIdx] : backs[0])?.click();
        }
        if (y && !gpPrev.y) root.querySelector('[data-action="pack-show-all"]')?.click();
      } else if (phase === 'pack-complete') {
        if (a && !gpPrev.a) root.querySelector('[data-action="box-next"]')?.click();
      } else if (phase === 'complete') {
        if (a && !gpPrev.a) root.querySelector('[data-action="pack-ack"]')?.click();
      }

      gpPrev = { a, b, y, left, right };
    }
    gpRaf = win.requestAnimationFrame?.(pollGamepad) ?? null;
  }

  const scene = root.querySelector('[data-pack-scene]');
  scene?.addEventListener('pointermove', updateSealedTilt, { passive: true });
  scene?.addEventListener('pointerleave', resetSealedTilt, { passive: true });
  if (sealedBox) {
    sealedBox.addEventListener('pointerdown', onSealedDown);
    sealedBox.addEventListener('pointermove', onSealedMove);
    sealedBox.addEventListener('pointerup', onSealedUp);
    sealedBox.addEventListener('pointercancel', onSealedUp);
    sealedBox.addEventListener('click', onSealedClick, true);
  }
  const onCosmeticsChanged = () => syncPackCraft();
  const onCosmeticStorage = event => {
    if (event?.key === COSMETIC_STORAGE_KEY) syncPackCraft();
  };

  root.addEventListener('pointermove', onRootPointerMove, { passive: true });
  root.addEventListener('pointerleave', clearCardTilt, { passive: true });
  win.addEventListener?.(COSMETIC_CHANGED_EVENT, onCosmeticsChanged);
  win.addEventListener?.('storage', onCosmeticStorage);

  syncPackCraft();

  if (typeof win.navigator?.getGamepads === 'function' && typeof win.requestAnimationFrame === 'function') {
    gpRaf = win.requestAnimationFrame(pollGamepad);
  }

  return {
    sync() {
      if (destroyed) return;
      root.dataset.activePackMode = activeMode();
      syncPackCraft();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (gpRaf !== null) {
        win.cancelAnimationFrame?.(gpRaf);
        gpRaf = null;
      }
      clearCardTilt();
      scene?.removeEventListener('pointermove', updateSealedTilt);
      scene?.removeEventListener('pointerleave', resetSealedTilt);
      if (sealedBox) {
        sealedBox.removeEventListener('pointerdown', onSealedDown);
        sealedBox.removeEventListener('pointermove', onSealedMove);
        sealedBox.removeEventListener('pointerup', onSealedUp);
        sealedBox.removeEventListener('pointercancel', onSealedUp);
        sealedBox.removeEventListener('click', onSealedClick, true);
      }
      root.removeEventListener('pointermove', onRootPointerMove);
      root.removeEventListener('pointerleave', clearCardTilt);
      win.removeEventListener?.(COSMETIC_CHANGED_EVENT, onCosmeticsChanged);
      win.removeEventListener?.('storage', onCosmeticStorage);
    },
  };
}
