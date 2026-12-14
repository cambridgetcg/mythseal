#!/usr/bin/env node
/**
 * Reproducible Stage (/stage.html) frame-time measurement harness (docs/GAME-DESIGN-V070.md §11 C23).
 *
 * Measures requestAnimationFrame delta percentiles (p50 / p95 / p99, dropped frames > 20 ms)
 * across Stage scenes (battle, pack, map) comparing the calm-by-default comfort profile against
 * opt-in full motion. Emits structured JSON to stdout or an untracked path (test-results/... or
 * outside the repository).
 *
 * Requires an explicit loopback GAME_URL / --url via tools/smoke-url.mjs before importing Playwright.
 *
 * Usage:
 *   python3 tools/serve.py --port 4324
 *   GAME_URL=http://127.0.0.1:4324 node tools/stage-frame-measure.mjs
 *   GAME_URL=http://127.0.0.1:4324 node tools/stage-frame-measure.mjs \
 *     --viewports 390x844,1280x800 --scenes battle,pack,map --frames 120 \
 *     --out test-results/stage-frame-metrics.json
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLoopbackGameUrl } from './smoke-url.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const VALID_SCENES = Object.freeze(['battle', 'pack', 'map']);
export const DEFAULT_VIEWPORTS = Object.freeze(['390x844']);
export const DEFAULT_SCENES = Object.freeze(['battle', 'pack', 'map']);
export const DEFAULT_FRAMES = 120;
export const DEFAULT_WARMUP_FRAMES = 20;
export const DROP_THRESHOLD_MS = 20;
export const SEVERE_THRESHOLD_MS = 33.34;

export const MEASUREMENT_LIMITS = Object.freeze({
  environment: 'headless-desktop-chromium-loopback',
  physicalDeviceVerified: false,
  note:
    'Measured in headless desktop Chromium over loopback HTTP; NOT physical-iPhone WebKit/Safari ' +
    'WKWebView telemetry. Physical-device G6 frame-time verification on target iOS hardware ' +
    'remains required before Stage enters any store build (docs/GAME-DESIGN-V070.md §11 C23, Decision 1 (a)).',
});

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Linear-interpolated percentile (0..100) over finite numeric samples.
 */
export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('percentile() requires a non-empty array of finite numbers.');
  }
  if (!Number.isFinite(p) || p < 0 || p > 100) {
    throw new Error(`percentile() expects p in [0, 100], got ${p}.`);
  }
  const sorted = values.map((v) => {
    if (!Number.isFinite(v)) throw new Error(`percentile() received non-finite sample: ${v}.`);
    return v;
  }).sort((a, b) => a - b);

  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  const weight = rank - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * weight;
}

/**
 * Compute deterministic frame-time summary statistics from raw rAF inter-frame deltas (ms).
 */
export function summarizeFrameDeltas(
  deltasMs,
  { dropThresholdMs = DROP_THRESHOLD_MS, severeThresholdMs = SEVERE_THRESHOLD_MS } = {},
) {
  if (!Array.isArray(deltasMs) || deltasMs.length === 0) {
    throw new Error('summarizeFrameDeltas() requires at least one frame delta.');
  }
  const clean = deltasMs.map((d) => {
    if (!Number.isFinite(d) || d < 0) {
      throw new Error(`Invalid frame delta (ms): ${d}.`);
    }
    return d;
  });
  const sorted = [...clean].sort((a, b) => a - b);
  const durationMs = clean.reduce((sum, d) => sum + d, 0);
  const meanMs = durationMs / clean.length;
  const droppedFrames = clean.filter((d) => d > dropThresholdMs).length;
  const severeFrames = clean.filter((d) => d > severeThresholdMs).length;

  return {
    sampleCount: clean.length,
    durationMs: round2(durationMs),
    minMs: round2(sorted[0]),
    meanMs: round2(meanMs),
    p50Ms: round2(percentile(sorted, 50)),
    p95Ms: round2(percentile(sorted, 95)),
    p99Ms: round2(percentile(sorted, 99)),
    maxMs: round2(sorted[sorted.length - 1]),
    estimatedFps: meanMs > 0 ? Math.round((1000 / meanMs) * 10) / 10 : 0,
    dropThresholdMs,
    droppedFrames,
    droppedPct: round2((droppedFrames / clean.length) * 100),
    severeThresholdMs,
    severeFrames,
  };
}

/**
 * Compare calm-by-default vs opt-in full-motion summaries (positive delta = full is slower).
 */
export function compareMotionProfiles(calmSummary, fullSummary) {
  return {
    meanDeltaMs: round2(fullSummary.meanMs - calmSummary.meanMs),
    p50DeltaMs: round2(fullSummary.p50Ms - calmSummary.p50Ms),
    p95DeltaMs: round2(fullSummary.p95Ms - calmSummary.p95Ms),
    p99DeltaMs: round2(fullSummary.p99Ms - calmSummary.p99Ms),
    maxDeltaMs: round2(fullSummary.maxMs - calmSummary.maxMs),
    droppedFramesDelta: fullSummary.droppedFrames - calmSummary.droppedFrames,
  };
}

export function parseViewport(spec) {
  const m = /^(\d+)x(\d+)$/.exec(String(spec || '').trim());
  if (!m) {
    throw new Error(`Invalid viewport "${spec}": expected WxH such as 390x844.`);
  }
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (width < 240 || height < 240 || width > 4096 || height > 4096) {
    throw new Error(`Viewport "${spec}" is outside supported bounds (240..4096).`);
  }
  return { label: `${width}x${height}`, width, height };
}

/**
 * Ensures metrics files are NEVER written into tracked repository folders.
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
        `Refusing to write frame metrics inside tracked repository path (${norm || '.'}). ` +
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
    scenes: [...DEFAULT_SCENES],
    frames: DEFAULT_FRAMES,
    warmup: DEFAULT_WARMUP_FRAMES,
    out: null,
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
      if (!val) throw new Error('--viewports requires a comma-separated list such as 390x844,1280x800.');
      opts.viewports = val.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--scenes' || arg.startsWith('--scenes=')) {
      const val = arg === '--scenes' ? argv[++i] : arg.slice('--scenes='.length);
      if (!val) throw new Error(`--scenes requires a comma-separated subset of ${VALID_SCENES.join(',')}.`);
      opts.scenes = val.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--frames' || arg.startsWith('--frames=')) {
      const val = arg === '--frames' ? argv[++i] : arg.slice('--frames='.length);
      const n = Number(val);
      if (!Number.isInteger(n) || n < 10 || n > 1200) {
        throw new Error(`--frames must be an integer between 10 and 1200 (got ${val}).`);
      }
      opts.frames = n;
    } else if (arg === '--warmup' || arg.startsWith('--warmup=')) {
      const val = arg === '--warmup' ? argv[++i] : arg.slice('--warmup='.length);
      const n = Number(val);
      if (!Number.isInteger(n) || n < 0 || n > 300) {
        throw new Error(`--warmup must be an integer between 0 and 300 (got ${val}).`);
      }
      opts.warmup = n;
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      const val = arg === '--out' ? argv[++i] : arg.slice('--out='.length);
      if (!val) throw new Error('--out requires a file path under test-results/... or outside the repo.');
      opts.out = val;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (opts.help) return opts;

  if (opts.scenes.length === 0) {
    throw new Error(`--scenes cannot be empty (choose from ${VALID_SCENES.join(', ')}).`);
  }
  for (const scene of opts.scenes) {
    if (!VALID_SCENES.includes(scene)) {
      throw new Error(`Unknown scene "${scene}": expected one of ${VALID_SCENES.join(', ')}.`);
    }
  }
  if (opts.viewports.length === 0) {
    throw new Error('--viewports cannot be empty.');
  }
  const parsedViewports = opts.viewports.map(parseViewport);
  const targetUrl = requireLoopbackGameUrl('Stage frame-time measure', {
    env: opts.url ? { ...env, GAME_URL: opts.url } : env,
    varName: 'GAME_URL',
  });
  const outPath = resolveSafeOutputPath(opts.out, { repoRoot });

  return {
    ...opts,
    viewports: parsedViewports,
    baseUrl: targetUrl,
    stageUrl: new URL('/stage.html', targetUrl).href,
    outPath,
  };
}

function printHelp() {
  console.log(`Usage:
  GAME_URL=http://127.0.0.1:<port> node tools/stage-frame-measure.mjs [options]

Options:
  --url <loopback-url>       Override GAME_URL (loopback http/https only)
  --viewports <WxH,...>      Comma-separated viewports (default: ${DEFAULT_VIEWPORTS.join(',')})
  --scenes <list>            Subset of ${VALID_SCENES.join(',')} (default: ${DEFAULT_SCENES.join(',')})
  --frames <n>               Measured rAF frames per profile/scene (10..1200, default: ${DEFAULT_FRAMES})
  --warmup <n>               Warmup rAF frames before recording (0..300, default: ${DEFAULT_WARMUP_FRAMES})
  --out <path>               Write JSON to gitignored test-results/... or external path
  --help, -h                 Show this help message

Port blocks (docs/DEV-GROUP.md §Guards):
  Claude 4300-4319 | Stage 4320-4339 | Shell 4340-4359 | Docs 4360-4379`);
}

async function sampleRafDeltas(page, { warmupFrames, measureFrames }) {
  return page.evaluate(({ warmup, count }) => new Promise((resolve) => {
    const deltas = [];
    let seen = 0;
    let prev = null;
    function tick(now) {
      if (seen < warmup) {
        seen += 1;
        prev = now;
        requestAnimationFrame(tick);
        return;
      }
      if (prev !== null) {
        deltas.push(Math.max(0, now - prev));
      }
      prev = now;
      if (deltas.length >= count) {
        resolve(deltas);
        return;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }), { warmup: warmupFrames, count: measureFrames });
}

async function switchScene(page, scene) {
  const btn = page.locator(`.stage-mode-switch button[data-mode="${scene}"]`);
  await btn.click();
  await page.waitForFunction(
    (expected) => document.body.dataset.mode === expected,
    scene,
    { timeout: 10_000 },
  );
}

async function setMotionMode(page, targetMotion) {
  const current = await page.evaluate(() => document.body.dataset.motion || '');
  if (current === targetMotion) return;
  const previousMode = await page.evaluate(() => document.body.dataset.mode || 'battle');
  if (previousMode === 'map') {
    // Work around .stage-realm-bar overlapping #stage-comfort-popover in map mode at narrow widths.
    await switchScene(page, 'battle');
  }
  const trigger = page.locator('#stage-comfort-trigger');
  const popover = page.locator('#stage-comfort-popover');
  if (await popover.isHidden()) {
    await trigger.click();
    await popover.waitFor({ state: 'visible', timeout: 5_000 });
  }
  await page.locator('#stage-motion').click();
  await page.waitForFunction(
    (expected) => document.body.dataset.motion === expected,
    targetMotion,
    { timeout: 5_000 },
  );
  if (await popover.isVisible()) {
    await trigger.click();
  }
  if (previousMode === 'map') {
    await switchScene(page, 'map');
  }
}

export async function runMeasurement(config) {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio'],
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
  });

  const pageErrors = [];
  const consoleErrors = [];
  let externalOriginsBlocked = 0;
  const viewportRuns = [];

  try {
    for (const vp of config.viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: 'no-preference',
      });
      await context.route('**/*', (route) => {
        const reqUrl = new URL(route.request().url());
        if (reqUrl.origin === config.baseUrl.origin || reqUrl.protocol === 'data:' || reqUrl.protocol === 'blob:') {
          return route.continue();
        }
        externalOriginsBlocked += 1;
        return route.abort();
      });

      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(`${vp.label}: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(`${vp.label}: ${msg.text()}`);
      });

      await page.goto(config.stageUrl, { waitUntil: 'networkidle', timeout: 30_000 });
      await page.waitForFunction(
        () => Boolean(document.querySelector('#stage-root canvas')) && document.body.dataset.motion === 'calm',
        null,
        { timeout: 15_000 },
      );

      const scenes = {};
      const calmAll = [];
      const fullAll = [];

      for (const scene of config.scenes) {
        await switchScene(page, scene);
        await setMotionMode(page, 'calm');
        const calmDeltas = await sampleRafDeltas(page, {
          warmupFrames: config.warmup,
          measureFrames: config.frames,
        });
        await setMotionMode(page, 'full');
        const fullDeltas = await sampleRafDeltas(page, {
          warmupFrames: config.warmup,
          measureFrames: config.frames,
        });
        calmAll.push(...calmDeltas);
        fullAll.push(...fullDeltas);

        const calm = summarizeFrameDeltas(calmDeltas);
        const full = summarizeFrameDeltas(fullDeltas);
        scenes[scene] = {
          calm,
          full,
          comparison: compareMotionProfiles(calm, full),
        };
      }

      const overallCalm = summarizeFrameDeltas(calmAll);
      const overallFull = summarizeFrameDeltas(fullAll);
      viewportRuns.push({
        viewport: vp.label,
        width: vp.width,
        height: vp.height,
        scenes,
        overall: {
          calm: overallCalm,
          full: overallFull,
          comparison: compareMotionProfiles(overallCalm, overallFull),
        },
      });

      await context.close();
    }
  } finally {
    await browser.close();
  }

  return {
    ok: pageErrors.length === 0 && consoleErrors.length === 0,
    measuredAt: new Date().toISOString(),
    stageUrl: config.stageUrl,
    framesPerScene: config.frames,
    warmupFrames: config.warmup,
    dropThresholdMs: DROP_THRESHOLD_MS,
    severeThresholdMs: SEVERE_THRESHOLD_MS,
    limits: MEASUREMENT_LIMITS,
    externalOriginsBlocked,
    pageErrors,
    consoleErrors,
    viewports: viewportRuns,
  };
}

async function main(argv = process.argv.slice(2)) {
  let config;
  try {
    config = parseCliArgs(argv);
  } catch (err) {
    console.error(`stage-frame-measure: ${err.message}`);
    process.exit(2);
  }

  if (config.help) {
    printHelp();
    process.exit(0);
  }

  const report = await runMeasurement(config);
  const serialized = `${JSON.stringify(report, null, 2)}\n`;

  if (config.outPath) {
    await mkdir(path.dirname(config.outPath), { recursive: true });
    await writeFile(config.outPath, serialized, 'utf8');
  }
  process.stdout.write(serialized);

  if (!report.ok) {
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
