/** Pure damped harmonic spring physics and responsive tabletop layout geometry for the
 * Mythseal Path A+ Battle Table prototype. Zero DOM dependencies so Node tests can verify
 * spring convergence, drag tilt, and mobile/desktop/Steam Deck viewport framing. */

export const SPRING_PRESETS = Object.freeze({
  hand: Object.freeze({ stiffness: 260, damping: 24 }),
  drag: Object.freeze({ stiffness: 520, damping: 32 }),
  slam: Object.freeze({ stiffness: 460, damping: 22 }),
  lunge: Object.freeze({ stiffness: 760, damping: 26 }),
  settle: Object.freeze({ stiffness: 190, damping: 22 }),
  flip: Object.freeze({ stiffness: 210, damping: 20 }),
});

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function createSpring(initial = 0) {
  return { value: initial, target: initial, velocity: 0 };
}

/** Advance a single damped harmonic spring by `dt` seconds (clamped for tab-switch safety). */
export function stepSpring(spring, dt, { stiffness = 260, damping = 24, snap = false } = {}) {
  if (snap) {
    spring.value = spring.target;
    spring.velocity = 0;
    return spring.value;
  }
  const h = clamp(dt, 0.001, 0.04);
  const force = (spring.target - spring.value) * stiffness;
  const drag = spring.velocity * damping;
  spring.velocity += (force - drag) * h;
  spring.value += spring.velocity * h;
  if (Math.abs(spring.target - spring.value) < 0.015 && Math.abs(spring.velocity) < 0.05) {
    spring.value = spring.target;
    spring.velocity = 0;
  }
  return spring.value;
}

export function createCardBody(x = 0, y = 0, { flip = 0 } = {}) {
  return {
    x: createSpring(x),
    y: createSpring(y),
    rot: createSpring(0),
    scale: createSpring(1),
    tiltX: createSpring(0),
    tiltY: createSpring(0),
    lift: createSpring(0),
    flip: createSpring(flip),
  };
}

export function setCardTarget(body, { x, y, rot = 0, scale = 1, tiltX = 0, tiltY = 0, lift = 0, flip } = {}, { snap = false } = {}) {
  if (x !== undefined) body.x.target = x;
  if (y !== undefined) body.y.target = y;
  body.rot.target = rot;
  body.scale.target = scale;
  body.tiltX.target = tiltX;
  body.tiltY.target = tiltY;
  body.lift.target = lift;
  if (flip !== undefined) body.flip.target = flip;
  if (snap) {
    for (const s of Object.values(body)) {
      s.value = s.target;
      s.velocity = 0;
    }
  }
}

export function stepCardBody(body, dt, preset = SPRING_PRESETS.hand, { snap = false } = {}) {
  stepSpring(body.x, dt, { ...preset, snap });
  stepSpring(body.y, dt, { ...preset, snap });
  stepSpring(body.rot, dt, { ...preset, snap });
  stepSpring(body.scale, dt, { ...preset, snap });
  stepSpring(body.tiltX, dt, { stiffness: 320, damping: 24, snap });
  stepSpring(body.tiltY, dt, { stiffness: 320, damping: 24, snap });
  stepSpring(body.lift, dt, { stiffness: 340, damping: 24, snap });
  if (body.flip) stepSpring(body.flip, dt, { ...SPRING_PRESETS.flip, snap });
}

/** Compute drag-velocity tilt angles (degrees) like Balatro/Hearthstone card physics. */
export function dragVelocityTilt(vx, vy) {
  return {
    rot: clamp(vx * 0.018, -16, 16),
    tiltY: clamp(vx * 0.025, -22, 22),
    tiltX: clamp(-vy * 0.02, -18, 18),
  };
}

/** Compute responsive card geometry & key anchor coordinates for the tabletop.
 * Adapts smoothly from 390x844 iPhone portrait to 1280x800 Steam Deck and 1920x1080 desktop. */
export function computeTableLayout(width, height) {
  const w = Math.max(320, width);
  const h = Math.max(520, height);
  const portrait = h > w * 1.05 || w < 720;

  const cardW = portrait
    ? clamp(Math.floor((w - 28) / 4.25), 76, 98)
    : clamp(Math.floor(Math.min(w * 0.105, h * 0.168)), 108, 152);
  const cardH = Math.round(cardW * 1.42);
  const enemyScale = portrait ? 0.84 : 0.78;
  const centerScale = portrait ? 1.12 : 1.12;

  const centerX = w * 0.5;
  // Opponent fan sits cleanly under the top HUD/topbar; player fan sits cleanly above the offering dock.
  const enemyFanY = portrait
    ? 82 + cardH * enemyScale * 0.5
    : 64 + cardH * enemyScale * 0.5;
  const playerFanY = portrait
    ? h - 150 - cardH * 0.52
    : h - 98 - cardH * 0.52;

  const enemyBottom = enemyFanY + cardH * enemyScale * 0.5;
  const playerTop = playerFanY - cardH * 0.5;
  const centerY = portrait
    ? Math.round((enemyBottom + 34 + playerTop) * 0.5)
    : Math.round((enemyBottom + playerTop) * 0.5);

  // Confrontation stone slots: player consistently on the left, opponent on the right.
  const clashGapX = portrait ? cardW * 0.72 : cardW * 0.98;
  const playerSlot = { x: centerX - clashGapX, y: centerY };
  const opponentSlot = { x: centerX + clashGapX, y: centerY };

  // Used cards stack calmly along the outer wings so their round seals stay visible.
  const usedPlayerBase = portrait
    ? { x: 24 + cardW * 0.28, y: centerY + cardH * 0.56 }
    : { x: clamp(w * 0.08, 64, 124), y: centerY + 34 };
  const usedOpponentBase = portrait
    ? { x: w - 24 - cardW * 0.28, y: centerY - cardH * 0.56 }
    : { x: w - clamp(w * 0.08, 64, 124), y: centerY - 34 };

  return {
    width: w,
    height: h,
    portrait,
    cardW,
    cardH,
    enemyScale,
    centerScale,
    centerX,
    centerY,
    playerFanY,
    enemyFanY,
    playerSlot,
    opponentSlot,
    usedPlayerBase,
    usedOpponentBase,
    dropZone: {
      x: centerX,
      y: centerY,
      radius: portrait ? Math.max(cardW * 1.45, 118) : Math.max(cardW * 1.55, 180),
    },
  };
}

/** Curved hand fan positions for `count` remaining cards (0..4). */
export function computeFanPose(layout, side, index, count, { hovered = false, selected = false, recede = false } = {}) {
  const safeCount = Math.max(1, count);
  const t = safeCount === 1 ? 0 : (index / (safeCount - 1)) * 2 - 1; // -1 .. +1
  const spread = layout.portrait
    ? layout.cardW * (safeCount <= 2 ? 1.08 : 0.96)
    : layout.cardW * (safeCount <= 2 ? 1.18 : 1.06);
  const x = layout.centerX + t * spread * (safeCount - 1) * 0.5;
  const arcDepth = layout.portrait ? 8 : 12;
  const baseScale = side === 'opponent' ? layout.enemyScale : 1;

  if (side === 'opponent') {
    const recedeShift = recede ? -18 : 0;
    const y = layout.enemyFanY - (1 - t * t) * (arcDepth * 0.55) + recedeShift + (hovered ? 12 : 0);
    const rot = -t * (layout.portrait ? 3.5 : 5);
    return { x, y, rot, scale: hovered ? baseScale * 1.08 : baseScale, lift: hovered ? 1 : 0 };
  }

  const recedeShift = recede ? 16 : 0;
  let y = layout.playerFanY + t * t * arcDepth + recedeShift;
  let rot = t * (layout.portrait ? 4.5 : 6.5);
  let scale = baseScale;
  let lift = 0;
  if (hovered) {
    y -= layout.portrait ? 18 : 28;
    rot *= 0.35;
    scale = 1.09;
    lift = 1;
  } else if (selected) {
    y -= 14;
    rot *= 0.5;
    scale = 1.04;
    lift = 0.6;
  }
  return { x, y, rot, scale, lift };
}

/** Responsive geometry for the 3-card Pack Unsealing Ritual (/pack-proto.html) across
 * desktop (1920x1080), Steam Deck (1280x800), and iPhone portrait (390x844). */
export function computePackRevealLayout(width, height) {
  const w = Math.max(320, width);
  const h = Math.max(520, height);
  const portrait = h > w * 1.05 || w < 720;

  const cardW = portrait
    ? clamp(Math.floor((w - 44) / 3.1), 100, 146)
    : clamp(Math.floor(Math.min(w * 0.175, h * 0.30)), 164, 240);
  const cardH = Math.round(cardW * 1.42);
  const packW = portrait ? clamp(Math.round(w * 0.62), 210, 270) : clamp(Math.round(Math.min(w * 0.24, h * 0.38)), 230, 310);
  const packH = Math.round(packW * 1.42);

  const centerX = w * 0.5;
  const centerY = portrait ? h * 0.48 : h * 0.50;
  const gap = portrait ? Math.round(cardW * 1.06) : Math.round(cardW * 1.24);
  const arcY = portrait ? 16 : 22;

  const slots = [
    { x: centerX - gap, y: centerY + arcY, rot: portrait ? -5 : -6.5 },
    { x: centerX, y: centerY - (portrait ? 6 : 10), rot: 0 },
    { x: centerX + gap, y: centerY + arcY, rot: portrait ? 5 : 6.5 },
  ];

  return { width: w, height: h, portrait, cardW, cardH, packW, packH, centerX, centerY, slots };
}

/** Pure Sanctuary Map camera math (/map-proto.html): computes map canvas frame size and
 * clamped camera translation so focusing any normalized node (xPct, yPct in 0..100) keeps
 * the node comfortably framed without exposing empty gutter behind the scroll art. */
export function computeMapCamera(viewportW, viewportH, { focusX = 50, focusY = 50, zoom = 1.16, panX = 0, panY = 0 } = {}) {
  const vw = Math.max(320, viewportW);
  const vh = Math.max(520, viewportH);
  const portrait = vh > vw * 1.05 || vw < 720;
  const aspect = 16 / 9;

  // Base scroll covers the entire viewport with generous margin for parallax + zoom.
  const baseScale = Math.max(vw / (1000 * aspect), vh / 1000) * (portrait ? 1.08 : 1.06);
  const mapW = Math.round(1000 * aspect * baseScale);
  const mapH = Math.round(1000 * baseScale);
  const safeZoom = clamp(zoom, 1.0, 1.85);

  // Desired screen anchor for the focused node (shifted slightly left/up so the encounter
  // drawer on bottom-right / bottom never hides the highlighted sanctuary beacon).
  const anchorX = portrait ? vw * 0.5 : vw * 0.42;
  const anchorY = portrait ? vh * 0.36 : vh * 0.48;

  const nodeLocalX = (clamp(focusX, 0, 100) / 100 - 0.5) * mapW;
  const nodeLocalY = (clamp(focusY, 0, 100) / 100 - 0.5) * mapH;

  const rawX = (anchorX - vw * 0.5) - nodeLocalX * safeZoom + panX;
  const rawY = (anchorY - vh * 0.5) - nodeLocalY * safeZoom + panY;

  const maxOffsetX = Math.max(0, (mapW * safeZoom - vw) * 0.5);
  const maxOffsetY = Math.max(0, (mapH * safeZoom - vh) * 0.5);

  return {
    viewportW: vw,
    viewportH: vh,
    portrait,
    mapW,
    mapH,
    zoom: safeZoom,
    x: clamp(rawX, -maxOffsetX, maxOffsetX),
    y: clamp(rawY, -maxOffsetY, maxOffsetY),
    maxOffsetX,
    maxOffsetY,
  };
}
