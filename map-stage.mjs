/** Path A+ Live Sanctuary Map Stage Coordinator (PR D).
 * Progressively enhances `.world-map[data-world]` alongside existing `map-piece.mjs`
 * without altering `.world-map` coordinate geometry: adds glowing calligraphic cleared roads,
 * active frontier lantern beacons, subtle pointer atmosphere parallax, pin arrival sparks,
 * and native Steam Deck / Xbox Gamepad navigation. */
import { clamp } from './motion-springs.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Compute ordered SVG polyline point strings for cleared chapters and the active frontier leg. */
export function computeMapRoadSegments(nodes = [], clearedIds = [], isUnlocked = () => false) {
  if (!Array.isArray(nodes) || !nodes.length) {
    return { clearedPoints: '', frontierPoints: '', frontierNodeId: null };
  }
  const clearedSet = clearedIds instanceof Set ? clearedIds : new Set(clearedIds || []);
  const fmt = node => `${node.x},${node.y}`;

  // Cleared chain: longest prefix of cleared nodes (or consecutive cleared segments).
  const clearedNodes = [];
  for (const node of nodes) {
    if (clearedSet.has(node.id)) clearedNodes.push(node);
  }
  const clearedPoints = clearedNodes.length >= 2 ? clearedNodes.map(fmt).join(' ') : '';

  // Active frontier: first unlocked uncleared node in this volume.
  const frontierIndex = nodes.findIndex(node => isUnlocked(node.id) && !clearedSet.has(node.id));
  const frontierNode = frontierIndex >= 0 ? nodes[frontierIndex] : null;
  let frontierPoints = '';
  if (frontierNode && frontierIndex > 0) {
    frontierPoints = `${fmt(nodes[frontierIndex - 1])} ${fmt(frontierNode)}`;
  }

  return {
    clearedPoints,
    frontierPoints,
    frontierNodeId: frontierNode?.id || null,
  };
}

/** Step cleanly across realm nodes for Gamepad D-Pad navigation. */
export function resolveNextMapNode(nodes = [], activeId = null, delta = 1) {
  if (!Array.isArray(nodes) || !nodes.length) return null;
  const idx = nodes.findIndex(node => node.id === activeId);
  const start = idx < 0 ? 0 : idx;
  const step = delta >= 0 ? 1 : -1;
  const next = (start + step + nodes.length) % nodes.length;
  return nodes[next]?.id || null;
}

export function createMapStage({
  map,
  nodes = [],
  clearedIds = [],
  isUnlocked = () => false,
  sanctuaryStage = null,
  reducedMotion = () => false,
  document: doc = globalThis.document,
  window: win = globalThis.window,
} = {}) {
  if (
    !map ||
    !doc ||
    !win ||
    typeof doc.createElement !== 'function' ||
    typeof map.querySelector !== 'function' ||
    typeof map.addEventListener !== 'function'
  ) {
    return { sparkPin() {}, destroy() {} };
  }

  let destroyed = false;
  let gpRaf = null;
  let gpAxisLock = false;
  let gpPrev = { a: false, x: false, lb: false, rb: false, left: false, right: false };

  map.classList.add('map-stage-enhanced');

  // Inject glowing golden cleared ink trail + frontier dashed path into existing .map-routes SVG.
  const segments = computeMapRoadSegments(nodes, clearedIds, isUnlocked);
  const routesSvg = map.querySelector('.map-routes');
  if (routesSvg && typeof doc.createElementNS === 'function') {
    const travelRoute = routesSvg.querySelector('.map-travel-route');
    const makeLine = (cls, pts) => {
      const line = doc.createElementNS(SVG_NS, 'polyline');
      line.setAttribute('class', cls);
      line.setAttribute('points', pts);
      line.setAttribute('fill', 'none');
      if (travelRoute) routesSvg.insertBefore(line, travelRoute);
      else routesSvg.append(line);
      return line;
    };
    if (segments.clearedPoints) makeLine('map-cleared-route', segments.clearedPoints);
    if (segments.frontierPoints) makeLine('map-frontier-route', segments.frontierPoints);
  }

  // Mark the active frontier node pin for a warm pulsing lantern beacon.
  if (segments.frontierNodeId) {
    const frontierPin = map.querySelector(`.map-pin[data-id="${segments.frontierNodeId}"]`);
    frontierPin?.classList.add('is-frontier');
  }

  // Subtle ambient lantern shimmer layer (no transform on .world-map so map-piece geometry stays exact).
  let atmosphere = map.querySelector('.map-stage-atmosphere');
  if (!atmosphere) {
    atmosphere = doc.createElement('div');
    atmosphere.className = 'map-stage-atmosphere';
    atmosphere.setAttribute('aria-hidden', 'true');
    map.prepend(atmosphere);
  }

  function onPointerMove(event) {
    if (destroyed || reducedMotion() || event.pointerType === 'touch') return;
    const rect = map.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    map.style.setProperty('--map-lx', `${(nx * 100).toFixed(1)}%`);
    map.style.setProperty('--map-ly', `${(ny * 100).toFixed(1)}%`);
    map.style.setProperty('--map-bg-x', `${(50 + (nx - 0.5) * 3.2).toFixed(2)}%`);
    map.style.setProperty('--map-bg-y', `${(50 + (ny - 0.5) * 2.4).toFixed(2)}%`);
  }

  function onPointerLeave() {
    map.style.setProperty('--map-lx', '50%');
    map.style.setProperty('--map-ly', '46%');
    map.style.setProperty('--map-bg-x', '50%');
    map.style.setProperty('--map-bg-y', '50%');
  }

  function sparkPin(nodeId) {
    if (destroyed || reducedMotion() || !nodeId) return;
    const pin = map.querySelector(`.map-pin[data-id="${nodeId}"]`);
    const rect = pin?.getBoundingClientRect?.();
    if (!rect || (!rect.width && !rect.height)) return;
    sanctuaryStage?.onSpark?.({
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
      fury: false,
    });
  }

  // Steam Deck / Xbox Gamepad navigation on the World screen (paused while any modal is open).
  function pollGamepad() {
    gpRaf = null;
    if (destroyed || !map.isConnected) return;
    if (doc.body?.dataset?.modalOpen !== 'true') {
      const pads = win.navigator?.getGamepads?.();
      const pad = pads ? [...pads].find(Boolean) : null;
      if (pad) {
        const pressed = idx => Boolean(pad.buttons?.[idx]?.pressed);
        const axisX = pad.axes?.[0] ?? 0;
        const a = pressed(0);
        const x = pressed(2);
        const lb = pressed(4);
        const rb = pressed(5);
        const left = pressed(14) || axisX < -0.55;
        const right = pressed(15) || axisX > 0.55;

        const page = map.closest('.story-page');
        const activePin = map.querySelector('.map-pin.active');
        if ((left || right) && !gpAxisLock) {
          const nextId = resolveNextMapNode(nodes, activePin?.dataset?.id, right ? 1 : -1);
          if (nextId) map.querySelector(`.map-pin[data-id="${nextId}"]`)?.click();
          gpAxisLock = true;
        }
        if (!left && !right) gpAxisLock = false;

        if ((lb && !gpPrev.lb) || (rb && !gpPrev.rb)) {
          const volumes = [...(page?.querySelectorAll('.story-world') || [])];
          const curIdx = volumes.findIndex(btn => btn.classList.contains('is-selected'));
          if (volumes.length) {
            const delta = rb ? 1 : -1;
            volumes[(Math.max(0, curIdx) + delta + volumes.length) % volumes.length]?.click();
          }
        }
        if (a && !gpPrev.a) page?.querySelector('[data-action="travel"]:not(:disabled)')?.click();
        if (x && !gpPrev.x) page?.querySelector('[data-action="world-deck"]')?.click();

        gpPrev = { a, x, lb, rb, left, right };
      }
    }
    gpRaf = win.requestAnimationFrame?.(pollGamepad) ?? null;
  }

  map.addEventListener('pointermove', onPointerMove, { passive: true });
  map.addEventListener('pointerleave', onPointerLeave, { passive: true });

  if (typeof win.navigator?.getGamepads === 'function' && typeof win.requestAnimationFrame === 'function') {
    gpRaf = win.requestAnimationFrame(pollGamepad);
  }

  return {
    sparkPin,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (gpRaf !== null) {
        win.cancelAnimationFrame?.(gpRaf);
        gpRaf = null;
      }
      map.removeEventListener('pointermove', onPointerMove);
      map.removeEventListener('pointerleave', onPointerLeave);
    },
  };
}
