#!/usr/bin/env node
/**
 * Reproducible 360-430px portrait layout fit audit harness (docs/GAME-DESIGN-V070.md §3(b) / §11 C24).
 *
 * Sweeps portrait phone viewports (default: 360x640, 360x740, 390x844, 430x932) across all
 * five Sanctuary destinations (洞府, 遊歷, 對弈, 藏卡, 市集) plus the Card Passport modal
 * (.instance-modal / 同行記), measuring:
 *   1. Horizontal overflow (<= 1px on documentElement, body, scrollX, controls, shell gutters)
 *   2. Interactive tap targets against the 44x44px mobile touch floor
 *   3. Bottom dock clearance (no non-dock interactive control covered by .game-dock)
 *   4. Clipped interactive controls (unintended ancestor or viewport clipping)
 *
 * Requires an explicit loopback GAME_URL / --url via tools/smoke-url.mjs before importing Playwright.
 *
 * Usage:
 *   python3 tools/serve.py --port 4349
 *   GAME_URL=http://127.0.0.1:4349 node tools/portrait-fit-audit.mjs
 *   GAME_URL=http://127.0.0.1:4349 node tools/portrait-fit-audit.mjs \
 *     --out test-results/portrait-fit-audit.json
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLoopbackGameUrl } from './smoke-url.mjs';
import { createProfile, hydrateProfile, PROFILE_KEY } from '../progression.mjs';
import { assertLocalProfile } from '../profile-store.mjs';
import { mintInstance, syncCollection } from '../collection.mjs';
import { WX01_PRINTINGS } from '../printing-catalogue.mjs';
import { clickViewportItem, viewportFrames } from './viewport-browser-helpers.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = '2026-09-22T12:00:00.000Z';

export const DEFAULT_VIEWPORTS = Object.freeze(['360x640', '360x740', '390x844', '430x932']);
export const VALID_SCREENS = Object.freeze(['home', 'world', 'arena', 'bag', 'market', 'card-passport']);
export const DEFAULT_SCREENS = VALID_SCREENS;
export const SCREEN_LABELS = Object.freeze({
  home: '洞府',
  world: '遊歷',
  arena: '對弈',
  bag: '藏卡',
  market: '市集',
  'card-passport': '同行記彈窗',
});

export const HORIZONTAL_OVERFLOW_TOLERANCE_PX = 1;
export const MIN_TAP_TARGET_PX = 44;
export const CLIP_TOLERANCE_PX = 2;
export const DOCK_OVERLAP_TOLERANCE_PX = 0.5;

export const AUDIT_LIMITS = Object.freeze({
  environment: 'headless-desktop-chromium-loopback',
  physicalDeviceVerified: false,
  note:
    'Measured in headless desktop Chromium mobile emulation over loopback HTTP with a synthetic local save; ' +
    'NOT physical iPhone/Android WebKit/Chromium hardware verification (docs/GAME-DESIGN-V070.md §11 C24).',
});

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function parseViewport(spec) {
  const match = /^(\d+)x(\d+)$/.exec(String(spec || '').trim());
  if (!match) {
    throw new Error(`Invalid viewport "${spec}": expected WxH such as 390x844.`);
  }
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 240 || height < 240 || width > 4096 || height > 4096) {
    throw new Error(`Viewport "${spec}" is outside supported bounds (240..4096).`);
  }
  if (width >= height) {
    throw new Error(`Portrait viewport "${spec}" must have width < height.`);
  }
  return { label: `${width}x${height}`, width, height };
}

/**
 * Ensures JSON reports are NEVER written into tracked repository folders.
 * Inside repoRoot, only gitignored `test-results/...` is allowed; paths outside repoRoot are allowed.
 */
export function resolveSafeOutputPath(rawOut, { repoRoot = REPO_ROOT } = {}) {
  if (!rawOut || !String(rawOut).trim()) return null;
  const resolvedRoot = path.resolve(repoRoot);
  const target = path.resolve(rawOut);
  const rel = path.relative(resolvedRoot, target);
  const insideRepo = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (insideRepo) {
    const norm = rel.split(path.sep).join('/');
    if (!norm.startsWith('test-results/') || norm === 'test-results/') {
      throw new Error(
        `Refusing to write portrait audit report inside tracked repository path (${norm || '.'}). ` +
        `Use a file under test-results/... or a path outside the repository.`,
      );
    }
  }
  return target;
}

export function parseCliArgs(argv, { env = process.env, repoRoot = REPO_ROOT } = {}) {
  const opts = {
    url: null,
    viewports: [...DEFAULT_VIEWPORTS],
    screens: [...DEFAULT_SCREENS],
    out: null,
    enforceTapTargets: true,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--url' || arg.startsWith('--url=')) {
      const val = arg === '--url' ? argv[++i] : arg.slice('--url='.length);
      if (!val) throw new Error('--url requires a loopback HTTP(S) value.');
      opts.url = val;
    } else if (arg === '--viewports' || arg.startsWith('--viewports=')) {
      const val = arg === '--viewports' ? argv[++i] : arg.slice('--viewports='.length);
      if (!val) throw new Error('--viewports requires a comma-separated list such as 360x640,390x844.');
      opts.viewports = val.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--screens' || arg.startsWith('--screens=')) {
      const val = arg === '--screens' ? argv[++i] : arg.slice('--screens='.length);
      if (!val) throw new Error(`--screens requires a comma-separated subset of ${VALID_SCREENS.join(',')}.`);
      opts.screens = val.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      const val = arg === '--out' ? argv[++i] : arg.slice('--out='.length);
      if (!val) throw new Error('--out requires a file path under test-results/... or outside the repo.');
      opts.out = val;
    } else if (arg === '--advisory-targets') {
      opts.enforceTapTargets = false;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (opts.help) return opts;

  if (opts.viewports.length === 0) {
    throw new Error('--viewports cannot be empty.');
  }
  if (opts.screens.length === 0) {
    throw new Error(`--screens cannot be empty (choose from ${VALID_SCREENS.join(', ')}).`);
  }
  for (const screen of opts.screens) {
    if (!VALID_SCREENS.includes(screen)) {
      throw new Error(`Unknown screen "${screen}": expected one of ${VALID_SCREENS.join(', ')}.`);
    }
  }

  const parsedViewports = opts.viewports.map(parseViewport);
  const targetUrl = requireLoopbackGameUrl('Portrait fit audit', {
    env: opts.url ? { ...env, GAME_URL: opts.url } : env,
    varName: 'GAME_URL',
  });
  const outPath = resolveSafeOutputPath(opts.out, { repoRoot });

  return {
    ...opts,
    viewports: parsedViewports,
    baseUrl: targetUrl,
    outPath,
  };
}

/**
 * Build a deterministic local Sealbearer profile with full WX-01 printings (including multi-copy
 * character stacks in 藏卡) so the portrait audit covers C24 multi-copy tiles and card-passport.
 */
export function buildAuditSeed({ now = FIXED_NOW } = {}) {
  let profile = createProfile({ now });
  for (const print of WX01_PRINTINGS) {
    profile = mintInstance(profile, print.cardId, { printId: print.id, now, source: 'portrait-audit' }).profile;
  }
  profile.coins = 50000;
  profile.dust = 1000;
  profile.cleared = ['mist-gate'];
  const hydrated = hydrateProfile(syncCollection(profile), { now });
  assertLocalProfile(hydrated);
  return hydrated;
}

/**
 * Pure evaluator turning one raw DOM layout snapshot into structured C24 pass/fail findings.
 */
export function evaluateScreenSnapshot(
  snapshot,
  {
    overflowTolerancePx = HORIZONTAL_OVERFLOW_TOLERANCE_PX,
    minTapTargetPx = MIN_TAP_TARGET_PX,
    clipTolerancePx = CLIP_TOLERANCE_PX,
    enforceTapTargets = true,
  } = {},
) {
  const htmlDeltaPx = round1(snapshot.htmlScroll - snapshot.innerWidth);
  const bodyDeltaPx = round1(snapshot.bodyScroll - snapshot.innerWidth);
  const scrollX = round1(snapshot.scrollX || 0);
  const outside = Array.isArray(snapshot.outside) ? snapshot.outside : [];
  const spill = Array.isArray(snapshot.spill) ? snapshot.spill : [];
  const horizontalOk =
    htmlDeltaPx <= overflowTolerancePx &&
    bodyDeltaPx <= overflowTolerancePx &&
    Math.abs(scrollX) <= overflowTolerancePx &&
    outside.length === 0 &&
    spill.length === 0;

  const dockOverlaps = snapshot.modalOpen ? [] : (Array.isArray(snapshot.dockOverlaps) ? snapshot.dockOverlaps : []);
  const dockFlagged = snapshot.modalOpen ? [] : (Array.isArray(snapshot.dockFlagged) ? snapshot.dockFlagged : []);
  const dockOk = dockOverlaps.length === 0;

  const controls = Array.isArray(snapshot.controls) ? snapshot.controls : [];
  const clipped = [];
  const belowMinTap = [];
  let minWidthObserved = Infinity;
  let minHeightObserved = Infinity;

  for (const ctrl of controls) {
    const w = round1(ctrl.width);
    const h = round1(ctrl.height);
    if (w < minWidthObserved) minWidthObserved = w;
    if (h < minHeightObserved) minHeightObserved = h;

    if (w < minTapTargetPx - 0.1 || h < minTapTargetPx - 0.1) {
      belowMinTap.push({
        name: ctrl.name,
        tag: ctrl.tag,
        width: w,
        height: h,
        minDim: round1(Math.min(w, h)),
        shortfallPx: round1(minTapTargetPx - Math.min(w, h)),
      });
    }

    const clipLeft = round1(ctrl.clipLeft || 0);
    const clipRight = round1(ctrl.clipRight || 0);
    const clipTop = round1(ctrl.clipTop || 0);
    const clipBottom = round1(ctrl.clipBottom || 0);
    const horizClipped = !ctrl.inHorizontalScroller && (clipLeft > clipTolerancePx || clipRight > clipTolerancePx);
    const vertClipped = !ctrl.inVerticalScroller && (clipTop > clipTolerancePx || clipBottom > clipTolerancePx);
    const zeroVisible = ctrl.visibleArea <= 0 && !ctrl.inHorizontalScroller && !ctrl.inVerticalScroller;
    if (horizClipped || vertClipped || zeroVisible) {
      clipped.push({
        name: ctrl.name,
        tag: ctrl.tag,
        box: ctrl.box,
        visibleBox: ctrl.visibleBox,
        clipPx: { left: clipLeft, right: clipRight, top: clipTop, bottom: clipBottom },
        zeroVisible,
      });
    }
  }

  belowMinTap.sort((a, b) => a.minDim - b.minDim || a.name.localeCompare(b.name));
  const clippedOk = clipped.length === 0;
  const tapTargetsOk = belowMinTap.length === 0;
  const viewportOverflowFlags = Array.isArray(snapshot.viewportOverflowFlags) ? snapshot.viewportOverflowFlags : [];

  const failures = [];
  if (!horizontalOk) {
    failures.push(
      `${snapshot.viewport}/${snapshot.screen}: horizontal overflow ` +
      `(htmlDelta=${htmlDeltaPx}px, bodyDelta=${bodyDeltaPx}px, scrollX=${scrollX}px, ` +
      `outside=${outside.length}, spill=${spill.length})`,
    );
  }
  if (!dockOk) {
    failures.push(
      `${snapshot.viewport}/${snapshot.screen}: ${dockOverlaps.length} interactive control(s) overlap bottom dock ` +
      `(${dockOverlaps.map((o) => `${o.name}:${o.under}px`).join(', ')})`,
    );
  }
  if (!clippedOk) {
    failures.push(
      `${snapshot.viewport}/${snapshot.screen}: ${clipped.length} clipped interactive control(s) ` +
      `(${clipped.slice(0, 5).map((c) => c.name).join(', ')})`,
    );
  }
  if (enforceTapTargets && !tapTargetsOk) {
    failures.push(
      `${snapshot.viewport}/${snapshot.screen}: ${belowMinTap.length} control(s) under ${minTapTargetPx}x${minTapTargetPx}px ` +
      `(smallest: ${belowMinTap[0].name} ${belowMinTap[0].width}x${belowMinTap[0].height})`,
    );
  }

  return {
    viewport: snapshot.viewport,
    screen: snapshot.screen,
    screenLabel: SCREEN_LABELS[snapshot.screen] || snapshot.screen,
    modalOpen: Boolean(snapshot.modalOpen),
    pass: failures.length === 0,
    failures,
    horizontalOverflow: {
      ok: horizontalOk,
      innerWidth: snapshot.innerWidth,
      htmlScroll: snapshot.htmlScroll,
      bodyScroll: snapshot.bodyScroll,
      htmlDeltaPx,
      bodyDeltaPx,
      scrollX,
      outsideCount: outside.length,
      spillCount: spill.length,
      outside,
      spill,
    },
    dockClearance: {
      ok: dockOk,
      checked: !snapshot.modalOpen,
      dockBox: snapshot.dockBox || null,
      overlapCount: dockOverlaps.length,
      overlaps: dockOverlaps,
      flaggedOverflowCount: dockFlagged.length,
      flaggedOverflow: dockFlagged,
    },
    clippedControls: {
      ok: clippedOk,
      count: clipped.length,
      items: clipped,
    },
    tapTargets: {
      ok: tapTargetsOk,
      minRequiredPx: minTapTargetPx,
      totalMeasured: controls.length,
      passingCount: controls.length - belowMinTap.length,
      belowMinCount: belowMinTap.length,
      minWidthObserved: Number.isFinite(minWidthObserved) ? minWidthObserved : null,
      minHeightObserved: Number.isFinite(minHeightObserved) ? minHeightObserved : null,
      belowMin: belowMinTap,
    },
    viewportOverflowFlags,
  };
}

/**
 * Pure aggregator building the complete JSON summary across all viewports & screens.
 */
export function summarizeAuditReport(
  evaluations,
  {
    errors = [],
    enforceTapTargets = true,
    viewports = [],
    screens = [],
    url = null,
  } = {},
) {
  const failures = [];
  let passedStates = 0;
  let horizontalOverflowStates = 0;
  let dockOverlapStates = 0;
  let clippedControlStates = 0;
  let totalControlsMeasured = 0;
  let subMinTapTargetCount = 0;
  let viewportOverflowFlagCount = 0;

  const byViewportMap = new Map();
  const worstTapMap = new Map();

  for (const ev of evaluations) {
    if (ev.pass) passedStates += 1;
    failures.push(...ev.failures);
    if (!ev.horizontalOverflow.ok) horizontalOverflowStates += 1;
    if (!ev.dockClearance.ok) dockOverlapStates += 1;
    if (!ev.clippedControls.ok) clippedControlStates += 1;
    totalControlsMeasured += ev.tapTargets.totalMeasured;
    subMinTapTargetCount += ev.tapTargets.belowMinCount;
    viewportOverflowFlagCount += ev.viewportOverflowFlags.length;

    let vpRow = byViewportMap.get(ev.viewport);
    if (!vpRow) {
      vpRow = {
        viewport: ev.viewport,
        screensChecked: 0,
        passedScreens: 0,
        horizontalOverflowCount: 0,
        dockOverlapCount: 0,
        clippedControlCount: 0,
        subMinTapTargetCount: 0,
        viewportOverflowFlagCount: 0,
      };
      byViewportMap.set(ev.viewport, vpRow);
    }
    vpRow.screensChecked += 1;
    if (ev.pass) vpRow.passedScreens += 1;
    if (!ev.horizontalOverflow.ok) vpRow.horizontalOverflowCount += 1;
    vpRow.dockOverlapCount += ev.dockClearance.overlapCount;
    vpRow.clippedControlCount += ev.clippedControls.count;
    vpRow.subMinTapTargetCount += ev.tapTargets.belowMinCount;
    vpRow.viewportOverflowFlagCount += ev.viewportOverflowFlags.length;

    for (const item of ev.tapTargets.belowMin) {
      const key = `${ev.screen}::${item.name}`;
      const existing = worstTapMap.get(key);
      if (!existing || item.minDim < existing.minDim) {
        worstTapMap.set(key, {
          screen: ev.screen,
          screenLabel: ev.screenLabel,
          name: item.name,
          tag: item.tag,
          worstViewport: ev.viewport,
          width: item.width,
          height: item.height,
          minDim: item.minDim,
          shortfallPx: item.shortfallPx,
        });
      }
    }
  }

  const tapTargetWorstOffenders = [...worstTapMap.values()]
    .sort((a, b) => a.minDim - b.minDim || a.screen.localeCompare(b.screen) || a.name.localeCompare(b.name))
    .slice(0, 25);

  const ok = errors.length === 0 && failures.length === 0;

  return {
    schemaVersion: 1,
    ok,
    enforceTapTargets,
    url,
    viewports: viewports.map((v) => (typeof v === 'string' ? v : v.label)),
    screens: [...screens],
    thresholds: {
      horizontalOverflowTolerancePx: HORIZONTAL_OVERFLOW_TOLERANCE_PX,
      minTapTargetPx: MIN_TAP_TARGET_PX,
      clipTolerancePx: CLIP_TOLERANCE_PX,
      dockOverlapTolerancePx: DOCK_OVERLAP_TOLERANCE_PX,
    },
    limits: AUDIT_LIMITS,
    totals: {
      viewports: byViewportMap.size,
      totalStates: evaluations.length,
      passedStates,
      failedStates: evaluations.length - passedStates,
      horizontalOverflowStates,
      dockOverlapStates,
      clippedControlStates,
      totalControlsMeasured,
      subMinTapTargetCount,
      viewportOverflowFlagCount,
      errorCount: errors.length,
    },
    byViewport: [...byViewportMap.values()],
    tapTargetWorstOffenders,
    failures,
    errors,
    results: evaluations,
  };
}

function printHelp() {
  console.log(`Usage:
  GAME_URL=http://127.0.0.1:4349 node tools/portrait-fit-audit.mjs [options]

Options:
  --url <loopback-url>       Override GAME_URL (loopback http/https only)
  --viewports <WxH,...>      Comma-separated portrait viewports
                             (default: ${DEFAULT_VIEWPORTS.join(',')})
  --screens <list>           Subset of ${VALID_SCREENS.join(',')}
                             (default: ${DEFAULT_SCREENS.join(',')})
  --out <path>               Write full JSON report to gitignored test-results/... or external path
  --advisory-targets         Report sub-${MIN_TAP_TARGET_PX}x${MIN_TAP_TARGET_PX}px controls without failing exit code
  -h, --help                 Show this help text

Note:
  Start a checkout-local static server on your reserved seat port block (e.g. Shell 4340-4359):
    python3 tools/serve.py --port 4349
`);
}

const CAPTURE_SNAPSHOT_SOURCE = `
(({ viewportLabel, screenId, modalOpen, dockOverlapTolerance }) => {
  const CONTROLS = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="tab"],[role="slider"]';
  const shown = (node) => {
    if (!node || node.closest('[hidden],[inert]')) return false;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = node.getBoundingClientRect();
    return node.getClientRects().length > 0 && r.width > 0.5 && r.height > 0.5;
  };
  const label = (node) => {
    if (node.dataset && node.dataset.action) {
      return node.dataset.action + (node.dataset.id ? ':' + node.dataset.id : '');
    }
    if (node.dataset && node.dataset.viewportTarget) return 'tab:' + node.dataset.viewportTarget;
    if (node.dataset && node.dataset.viewportId) return 'item:' + node.dataset.viewportId;
    if (node.id) return '#' + node.id;
    const aria = node.getAttribute('aria-label');
    if (aria) return aria.slice(0, 24);
    const txt = (node.textContent || '').replace(/\\s+/g, ' ').trim();
    return txt ? txt.slice(0, 24) : node.tagName.toLowerCase();
  };
  const roundBox = (b) => [b.left, b.top, b.right, b.bottom].map((v) => Math.round(v * 10) / 10);

  const inspectClipping = (node) => {
    const r = node.getBoundingClientRect();
    const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    let inHorizontalScroller = false;
    let inVerticalScroller = false;
    for (let up = node.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
      const style = getComputedStyle(up);
      if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && up.scrollWidth > up.clientWidth + 1) {
        inHorizontalScroller = true;
      }
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && up.scrollHeight > up.clientHeight + 1) {
        inVerticalScroller = true;
      }
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const c = up.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        box.left = Math.max(box.left, c.left);
        box.right = Math.min(box.right, c.right);
      }
      if (style.overflowY !== 'visible') {
        box.top = Math.max(box.top, c.top);
        box.bottom = Math.min(box.bottom, c.bottom);
      }
    }
    const visLeft = Math.max(box.left, 0);
    const visTop = Math.max(box.top, 0);
    const visRight = Math.min(box.right, innerWidth);
    const visBottom = Math.min(box.bottom, innerHeight);
    const visW = Math.max(0, visRight - visLeft);
    const visH = Math.max(0, visBottom - visTop);
    return {
      rect: r,
      clippedBox: box.right - box.left > 0.5 && box.bottom - box.top > 0.5 ? box : null,
      visibleBox: [visLeft, visTop, visRight, visBottom].map((v) => Math.round(v * 10) / 10),
      visibleArea: Math.round(visW * visH),
      clipLeft: Math.max(0, visLeft - r.left),
      clipRight: Math.max(0, r.right - visRight),
      clipTop: Math.max(0, visTop - r.top),
      clipBottom: Math.max(0, r.bottom - visBottom),
      inHorizontalScroller,
      inVerticalScroller,
    };
  };

  const html = document.documentElement;
  const scopeRoot = modalOpen
    ? (document.querySelector('.modal:not([hidden])') || document.body)
    : document.body;

  const outside = [...document.querySelectorAll(CONTROLS + ',[data-viewport-surface],[data-viewport-module],.modal,.game-header,.game-dock')]
    .filter(shown)
    .map((node) => {
      const r = node.getBoundingClientRect();
      if (r.left >= -1 && r.right <= innerWidth + 1) return null;
      const info = inspectClipping(node);
      return info.clippedBox && (info.clippedBox.left < -1 || info.clippedBox.right > innerWidth + 1)
        ? { name: label(node), left: Math.round(r.left), right: Math.round(r.right) }
        : null;
    })
    .filter(Boolean);

  const shell = !modalOpen ? [...document.querySelectorAll('.shell.game-shell')].find(shown) : null;
  const edge = shell ? shell.getBoundingClientRect() : null;
  const spill = shell
    ? [...shell.querySelectorAll(CONTROLS + ',[data-viewport-module],[data-viewport-id]')]
      .filter(shown)
      .map((node) => {
        const info = inspectClipping(node);
        return info.clippedBox && (info.clippedBox.left < edge.left - 1 || info.clippedBox.right > edge.right + 1)
          ? { name: label(node), box: roundBox(info.clippedBox), shell: [Math.round(edge.left), Math.round(edge.right)] }
          : null;
      })
      .filter(Boolean)
    : [];

  const dock = !modalOpen ? document.querySelector('.game-dock') : null;
  const dockRect = dock && shown(dock) ? dock.getBoundingClientRect() : null;
  const dockOverlaps = [];
  const dockFlagged = [];

  const controls = [...scopeRoot.querySelectorAll(CONTROLS)]
    .filter(shown)
    .map((node) => {
      const info = inspectClipping(node);
      if (dockRect && !dock.contains(node) && info.clippedBox) {
        const b = info.clippedBox;
        if (
          b.left < dockRect.right - dockOverlapTolerance &&
          b.right > dockRect.left + dockOverlapTolerance &&
          b.top < dockRect.bottom - dockOverlapTolerance &&
          b.bottom > dockRect.top + dockOverlapTolerance
        ) {
          const entry = {
            name: label(node),
            box: roundBox(b),
            under: Math.round((b.bottom - dockRect.top) * 10) / 10,
          };
          const overflowList = node.closest('[data-viewport-list][data-viewport-overflow="true"]');
          if (overflowList) {
            dockFlagged.push({ ...entry, list: overflowList.dataset.viewportList });
          } else {
            dockOverlaps.push(entry);
          }
        }
      }
      return {
        name: label(node),
        tag: node.tagName.toLowerCase(),
        width: Math.round(info.rect.width * 10) / 10,
        height: Math.round(info.rect.height * 10) / 10,
        box: roundBox(info.rect),
        visibleBox: info.visibleBox,
        visibleArea: info.visibleArea,
        clipLeft: Math.round(info.clipLeft * 10) / 10,
        clipRight: Math.round(info.clipRight * 10) / 10,
        clipTop: Math.round(info.clipTop * 10) / 10,
        clipBottom: Math.round(info.clipBottom * 10) / 10,
        inHorizontalScroller: info.inHorizontalScroller,
        inVerticalScroller: info.inVerticalScroller,
      };
    });

  const viewportOverflowFlags = [...document.querySelectorAll('[data-viewport-overflow="true"]')]
    .filter(shown)
    .map((node) => node.dataset.viewportList || node.className.split(' ')[0]);

  return {
    viewport: viewportLabel,
    screen: screenId,
    modalOpen: Boolean(modalOpen),
    innerWidth,
    innerHeight,
    htmlScroll: html.scrollWidth,
    bodyScroll: document.body.scrollWidth,
    scrollX,
    outside,
    spill,
    dockBox: dockRect ? roundBox(dockRect) : null,
    dockOverlaps,
    dockFlagged,
    controls,
    viewportOverflowFlags,
  };
})
`;

async function navigateScreen(page, screenId) {
  const go = async (name) => {
    await clickViewportItem(page, page.locator(`.game-dock [data-action="${name}"]`));
    await viewportFrames(page);
  };

  if (screenId === 'home') {
    await go('home');
    await page.locator('.game-lobby').waitFor({ state: 'visible' });
    return { modalOpen: false };
  }
  if (screenId === 'world') {
    await go('world');
    await page.locator('.world-map, .adventure-page').first().waitFor({ state: 'visible' });
    return { modalOpen: false };
  }
  if (screenId === 'arena') {
    await go('arena');
    await page.locator('[data-viewport-surface]').first().waitFor({ state: 'visible' });
    return { modalOpen: false };
  }
  if (screenId === 'bag') {
    await go('bag');
    await page.locator('[data-viewport-list="cards"], .bag-grid').first().waitFor({ state: 'visible' });
    return { modalOpen: false };
  }
  if (screenId === 'market') {
    await go('market');
    await page.locator('[data-action="buy-pack"], [data-action="wx01-odds"]').first().waitFor({ state: 'attached' });
    return { modalOpen: false };
  }
  if (screenId === 'card-passport') {
    await go('bag');
    const groupBtn = page.locator('[data-action="bag-open-group"]').first();
    if (await groupBtn.count()) {
      await clickViewportItem(page, groupBtn);
    }
    const inspectBtn = page.locator('.bag-grid [data-action="instance-inspect"], [data-action="instance-inspect"]').first();
    await clickViewportItem(page, inspectBtn);
    await page.locator('.instance-modal[data-viewport-ready="true"], .instance-modal').first().waitFor({ state: 'visible' });
    const passportTab = page.locator('.instance-modal [role="tab"]', { hasText: '同行記' });
    if (await passportTab.count()) {
      await passportTab.first().click();
      await viewportFrames(page);
    }
    return { modalOpen: true };
  }
  throw new Error(`Unsupported screen id: ${screenId}`);
}

async function closeModalIfOpen(page) {
  const modal = page.locator('.instance-modal');
  if (await modal.count() && await modal.isVisible()) {
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    await viewportFrames(page);
  }
}

export async function runAudit(opts) {
  const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const { defaultBrowserType, ...device } = playwright.devices['Pixel 7'];
  const seed = buildAuditSeed();
  const errors = [];
  const evaluations = [];

  const browser = await playwright.chromium.launch({
    headless: true,
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
  });

  try {
    for (const vp of opts.viewports) {
      const context = await browser.newContext({
        ...device,
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: 'reduce',
      });
      await context.addInitScript(({ seedProfile, key, now }) => {
        const NativeDate = Date;
        const fixed = new NativeDate(now).getTime();
        globalThis.Date = class extends NativeDate {
          constructor(...args) { super(...(args.length ? args : [fixed])); }
          static now() { return fixed; }
        };
        Math.random = () => 0.23;
        if (!localStorage.getItem('portrait-fit-audit.seeded')) {
          localStorage.setItem('portrait-fit-audit.seeded', 'yes');
          localStorage.setItem(key, JSON.stringify(seedProfile));
          localStorage.setItem('shanhai.experience.v1', JSON.stringify({ sound: false, motion: 'reduce', pace: 'fast' }));
        }
      }, { seedProfile: seed, key: PROFILE_KEY, now: FIXED_NOW });

      await context.route('**/*', (route) => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === opts.baseUrl.origin && url.pathname === '/api/v1/account' && req.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ authenticated: false, user: null, emailEnabled: true }),
          });
        }
        if (url.origin !== opts.baseUrl.origin || url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method())) {
          errors.push(`${vp.label}: unexpected network ${req.method()} ${url.origin}${url.pathname}`);
          return route.abort('blockedbyclient');
        }
        return route.continue();
      });

      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      page.on('pageerror', (err) => errors.push(`${vp.label}: pageerror ${err.message}`));
      page.on('response', (res) => {
        if (res.status() >= 400) errors.push(`${vp.label}: HTTP ${res.status()} ${new URL(res.url()).pathname}`);
      });

      try {
        await page.goto(opts.baseUrl.href);
        await page.locator('.game-lobby').waitFor({ state: 'visible' });
        await viewportFrames(page);

        for (const screenId of opts.screens) {
          const { modalOpen } = await navigateScreen(page, screenId);
          await viewportFrames(page);
          const snapshot = await page.evaluate(
            `(${CAPTURE_SNAPSHOT_SOURCE})(${JSON.stringify({
              viewportLabel: vp.label,
              screenId,
              modalOpen,
              dockOverlapTolerance: DOCK_OVERLAP_TOLERANCE_PX,
            })})`,
          );
          const evaluation = evaluateScreenSnapshot(snapshot, {
            enforceTapTargets: opts.enforceTapTargets,
          });
          evaluations.push(evaluation);
          if (modalOpen) await closeModalIfOpen(page);
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const report = summarizeAuditReport(evaluations, {
    errors,
    enforceTapTargets: opts.enforceTapTargets,
    viewports: opts.viewports,
    screens: opts.screens,
    url: opts.baseUrl.href,
  });

  if (opts.outPath) {
    await mkdir(path.dirname(opts.outPath), { recursive: true });
    await writeFile(opts.outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  return report;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    const report = await runAudit(opts);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`Portrait fit audit failed: ${err?.message || err}`);
    process.exit(1);
  }
}
