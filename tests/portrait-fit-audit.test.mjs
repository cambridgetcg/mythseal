import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  AUDIT_LIMITS,
  CLIP_TOLERANCE_PX,
  DEFAULT_SCREENS,
  DEFAULT_VIEWPORTS,
  HORIZONTAL_OVERFLOW_TOLERANCE_PX,
  MIN_TAP_TARGET_PX,
  buildAuditSeed,
  evaluateScreenSnapshot,
  parseCliArgs,
  parseViewport,
  resolveSafeOutputPath,
  summarizeAuditReport,
} from '../tools/portrait-fit-audit.mjs';
import { assertLocalProfile } from '../profile-store.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools/portrait-fit-audit.mjs');
const PLAYWRIGHT_SENTINEL = 'playwright-must-not-be-imported-before-game-url-guard';

function cleanEnv(overrides = {}) {
  const env = { ...process.env };
  delete env.GAME_URL;
  return {
    ...env,
    PLAYWRIGHT_MODULE: PLAYWRIGHT_SENTINEL,
    ...overrides,
  };
}

async function runCliExpectFailure(args = [], envOverrides = {}) {
  try {
    await execFileAsync(process.execPath, [SCRIPT_PATH, ...args], {
      cwd: REPO_ROOT,
      env: cleanEnv(envOverrides),
      timeout: 15_000,
    });
    assert.fail(`Expected tools/portrait-fit-audit.mjs ${args.join(' ')} to fail fast, but it exited 0`);
  } catch (err) {
    assert.notEqual(err.code, 0);
    const output = `${err.stdout || ''}\n${err.stderr || ''}`;
    assert.doesNotMatch(
      output,
      new RegExp(PLAYWRIGHT_SENTINEL),
      'portrait-fit-audit.mjs imported Playwright before enforcing CLI/GAME_URL guards',
    );
    return { code: err.code, output };
  }
}

function makeCleanSnapshot(overrides = {}) {
  return {
    viewport: '390x844',
    screen: 'home',
    modalOpen: false,
    innerWidth: 390,
    innerHeight: 844,
    htmlScroll: 390,
    bodyScroll: 390,
    scrollX: 0,
    outside: [],
    spill: [],
    dockBox: [12, 778, 378, 838],
    dockOverlaps: [],
    dockFlagged: [],
    controls: [
      {
        name: 'home',
        tag: 'button',
        width: 64,
        height: 48,
        box: [16, 782, 80, 830],
        visibleBox: [16, 782, 80, 830],
        visibleArea: 3072,
        clipLeft: 0,
        clipRight: 0,
        clipTop: 0,
        clipBottom: 0,
        inHorizontalScroller: false,
        inVerticalScroller: false,
      },
      {
        name: 'start-journey',
        tag: 'button',
        width: 120,
        height: 44,
        box: [20, 420, 140, 464],
        visibleBox: [20, 420, 140, 464],
        visibleArea: 5280,
        clipLeft: 0,
        clipRight: 0,
        clipTop: 0,
        clipBottom: 0,
        inHorizontalScroller: false,
        inVerticalScroller: false,
      },
    ],
    viewportOverflowFlags: [],
    ...overrides,
  };
}

test('parseViewport validates portrait WxH bounds and rejects landscape or invalid values', () => {
  for (const vp of DEFAULT_VIEWPORTS) {
    const parsed = parseViewport(vp);
    assert.equal(parsed.label, vp);
    assert.ok(parsed.width >= 360 && parsed.width <= 430);
    assert.ok(parsed.width < parsed.height);
  }
  assert.throws(() => parseViewport('wide'), /Invalid viewport/);
  assert.throws(() => parseViewport('200x400'), /outside supported bounds/);
  assert.throws(() => parseViewport('844x390'), /must have width < height/);
  assert.throws(() => parseViewport('500x500'), /must have width < height/);
});

test('resolveSafeOutputPath permits gitignored test-results and external paths while refusing tracked repo paths', () => {
  assert.equal(resolveSafeOutputPath(null), null);

  const allowedRepoOut = resolveSafeOutputPath('test-results/portrait-fit.json', { repoRoot: REPO_ROOT });
  assert.equal(allowedRepoOut, path.join(REPO_ROOT, 'test-results', 'portrait-fit.json'));

  const externalOut = path.join(os.tmpdir(), 'mythseal-portrait-fit-test.json');
  assert.equal(resolveSafeOutputPath(externalOut, { repoRoot: REPO_ROOT }), path.resolve(externalOut));

  for (const bad of [
    path.join(REPO_ROOT, 'docs', 'portrait-fit.json'),
    path.join(REPO_ROOT, 'portrait-fit.json'),
    path.join(REPO_ROOT, 'test-results', '..', 'portrait-fit.json'),
    REPO_ROOT,
  ]) {
    assert.throws(
      () => resolveSafeOutputPath(bad, { repoRoot: REPO_ROOT }),
      /Refusing to write portrait audit report inside tracked repository path/,
      `Expected tracked path to be rejected: ${bad}`,
    );
  }
});

test('parseCliArgs enforces loopback GAME_URL, portrait viewports, screen names, and explicit limits', () => {
  const parsed = parseCliArgs(
    ['--viewports', '360x640,390x844', '--screens', 'home,bag,card-passport', '--out', 'test-results/pfa.json'],
    { env: { GAME_URL: 'http://127.0.0.1:4349' }, repoRoot: REPO_ROOT },
  );
  assert.equal(parsed.baseUrl.href, 'http://127.0.0.1:4349/');
  assert.deepEqual(parsed.viewports.map((v) => v.label), ['360x640', '390x844']);
  assert.deepEqual(parsed.screens, ['home', 'bag', 'card-passport']);
  assert.equal(parsed.enforceTapTargets, true);
  assert.equal(parsed.outPath, path.join(REPO_ROOT, 'test-results', 'pfa.json'));

  const advisory = parseCliArgs(['--advisory-targets'], { env: { GAME_URL: 'http://127.0.0.1:4349' } });
  assert.equal(advisory.enforceTapTargets, false);
  assert.deepEqual(advisory.viewports.map((v) => v.label), [...DEFAULT_VIEWPORTS]);
  assert.deepEqual(advisory.screens, [...DEFAULT_SCREENS]);

  assert.throws(
    () => parseCliArgs(['--screens', 'stage'], { env: { GAME_URL: 'http://127.0.0.1:4349' } }),
    /Unknown screen/,
  );
  assert.throws(
    () => parseCliArgs(['--unknown'], { env: { GAME_URL: 'http://127.0.0.1:4349' } }),
    /Unknown option/,
  );

  assert.equal(AUDIT_LIMITS.physicalDeviceVerified, false);
  assert.match(AUDIT_LIMITS.note, /headless desktop Chromium/i);
});

test('buildAuditSeed constructs a valid deterministic local profile with multi-copy WX-01 printings', () => {
  const seed = buildAuditSeed();
  assert.doesNotThrow(() => assertLocalProfile(seed));
  const wukongCopies = seed.instances.filter((inst) => inst.cardId === 'wukong');
  assert.ok(wukongCopies.length >= 6, `expected multi-copy wukong stack for C24 audit, got ${wukongCopies.length}`);
});

test('evaluateScreenSnapshot passes clean snapshots and catches overflow, tap-target, dock, and clip failures', () => {
  const clean = evaluateScreenSnapshot(makeCleanSnapshot());
  assert.equal(clean.pass, true);
  assert.equal(clean.failures.length, 0);
  assert.equal(clean.horizontalOverflow.ok, true);
  assert.equal(clean.dockClearance.ok, true);
  assert.equal(clean.clippedControls.ok, true);
  assert.equal(clean.tapTargets.ok, true);
  assert.equal(clean.tapTargets.minRequiredPx, MIN_TAP_TARGET_PX);

  // Horizontal overflow > 1px fails.
  const overflowed = evaluateScreenSnapshot(
    makeCleanSnapshot({ htmlScroll: 390 + HORIZONTAL_OVERFLOW_TOLERANCE_PX + 2 }),
  );
  assert.equal(overflowed.pass, false);
  assert.equal(overflowed.horizontalOverflow.ok, false);
  assert.equal(overflowed.horizontalOverflow.htmlDeltaPx, 3);

  // Sub-44x44 tap target fails by default, and stays advisory only when enforceTapTargets=false.
  const smallTargetSnap = makeCleanSnapshot({
    controls: [
      {
        ...makeCleanSnapshot().controls[0],
        name: 'tiny-pill',
        width: 38,
        height: 32,
      },
    ],
  });
  const strictSmall = evaluateScreenSnapshot(smallTargetSnap);
  assert.equal(strictSmall.pass, false);
  assert.equal(strictSmall.tapTargets.ok, false);
  assert.equal(strictSmall.tapTargets.belowMinCount, 1);
  assert.equal(strictSmall.tapTargets.belowMin[0].shortfallPx, 12);

  const advisorySmall = evaluateScreenSnapshot(smallTargetSnap, { enforceTapTargets: false });
  assert.equal(advisorySmall.pass, true);
  assert.equal(advisorySmall.tapTargets.ok, false);
  assert.equal(advisorySmall.tapTargets.belowMinCount, 1);

  // Dock overlap fails on non-modal screens and is ignored on modal screens.
  const dockHit = evaluateScreenSnapshot(
    makeCleanSnapshot({ dockOverlaps: [{ name: 'lower-cta', box: [20, 760, 200, 804], under: 26 }] }),
  );
  assert.equal(dockHit.pass, false);
  assert.equal(dockHit.dockClearance.ok, false);

  const modalState = evaluateScreenSnapshot(
    makeCleanSnapshot({
      screen: 'card-passport',
      modalOpen: true,
      dockOverlaps: [{ name: 'ignored-under-modal', box: [20, 760, 200, 804], under: 26 }],
    }),
  );
  assert.equal(modalState.pass, true);
  assert.equal(modalState.dockClearance.checked, false);

  // Unintended clipping fails; intentional horizontal scroller clipping does not false-positive.
  const clippedSnap = evaluateScreenSnapshot(
    makeCleanSnapshot({
      controls: [
        {
          ...makeCleanSnapshot().controls[0],
          name: 'cut-btn',
          clipRight: CLIP_TOLERANCE_PX + 6,
          inHorizontalScroller: false,
        },
      ],
    }),
  );
  assert.equal(clippedSnap.pass, false);
  assert.equal(clippedSnap.clippedControls.ok, false);
  assert.equal(clippedSnap.clippedControls.count, 1);

  const scrollableSnap = evaluateScreenSnapshot(
    makeCleanSnapshot({
      controls: [
        {
          ...makeCleanSnapshot().controls[0],
          name: 'scroll-pill',
          clipRight: 18,
          inHorizontalScroller: true,
        },
      ],
    }),
  );
  assert.equal(scrollableSnap.pass, true);
  assert.equal(scrollableSnap.clippedControls.ok, true);
});

test('summarizeAuditReport aggregates per-viewport counts, worst tap offenders, and runtime errors', () => {
  const ev1 = evaluateScreenSnapshot(makeCleanSnapshot({ viewport: '360x640', screen: 'home' }));
  const ev2 = evaluateScreenSnapshot(
    makeCleanSnapshot({
      viewport: '360x740',
      screen: 'bag',
      controls: [
        {
          ...makeCleanSnapshot().controls[0],
          name: 'small-chip',
          width: 40,
          height: 36,
        },
      ],
    }),
    { enforceTapTargets: false },
  );

  const okReport = summarizeAuditReport([ev1, ev2], {
    errors: [],
    enforceTapTargets: false,
    viewports: ['360x640', '360x740'],
    screens: ['home', 'bag'],
    url: 'http://127.0.0.1:4349/',
  });
  assert.equal(okReport.ok, true);
  assert.equal(okReport.totals.viewports, 2);
  assert.equal(okReport.totals.totalStates, 2);
  assert.equal(okReport.totals.subMinTapTargetCount, 1);
  assert.equal(okReport.tapTargetWorstOffenders.length, 1);
  assert.equal(okReport.tapTargetWorstOffenders[0].name, 'small-chip');
  assert.equal(okReport.tapTargetWorstOffenders[0].minDim, 36);

  const errReport = summarizeAuditReport([ev1], {
    errors: ['360x640: pageerror boom'],
    viewports: ['360x640'],
    screens: ['home'],
  });
  assert.equal(errReport.ok, false);
  assert.equal(errReport.totals.errorCount, 1);
});

test('CLI fails fast without importing Playwright on missing/non-loopback GAME_URL, landscape viewport, or tracked --out', async () => {
  const missing = await runCliExpectFailure([]);
  assert.match(missing.output, /requires explicit GAME_URL/);
  assert.match(missing.output, /4340-4359/);

  const remote = await runCliExpectFailure([], { GAME_URL: 'https://mythseal.com' });
  assert.match(remote.output, /requires a loopback GAME_URL/);

  const landscape = await runCliExpectFailure(
    ['--viewports', '844x390'],
    { GAME_URL: 'http://127.0.0.1:4349' },
  );
  assert.match(landscape.output, /must have width < height/);

  const trackedOut = await runCliExpectFailure(
    ['--out', 'docs/forbidden-portrait-audit.json'],
    { GAME_URL: 'http://127.0.0.1:4349' },
  );
  assert.match(trackedOut.output, /Refusing to write portrait audit report inside tracked repository path/);

  const { stdout } = await execFileAsync(process.execPath, [SCRIPT_PATH, '--help'], {
    cwd: REPO_ROOT,
    env: cleanEnv(),
    timeout: 15_000,
  });
  assert.match(stdout, /tools\/portrait-fit-audit\.mjs/);
  assert.ok(!stdout.includes('4177'), '--help must never advertise shared port 4177');
});
