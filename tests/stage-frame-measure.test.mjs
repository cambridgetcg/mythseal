import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  DROP_THRESHOLD_MS,
  MEASUREMENT_LIMITS,
  compareMotionProfiles,
  parseCliArgs,
  parseViewport,
  percentile,
  resolveSafeOutputPath,
  summarizeFrameDeltas,
} from '../tools/stage-frame-measure.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools/stage-frame-measure.mjs');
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
    assert.fail(`Expected tools/stage-frame-measure.mjs ${args.join(' ')} to fail fast, but it exited 0`);
  } catch (err) {
    assert.notEqual(err.code, 0);
    const output = `${err.stdout || ''}\n${err.stderr || ''}`;
    assert.doesNotMatch(
      output,
      new RegExp(PLAYWRIGHT_SENTINEL),
      'stage-frame-measure.mjs imported Playwright before enforcing CLI/GAME_URL guards',
    );
    return { code: err.code, output };
  }
}

test('percentile computes exact linear-interpolated percentiles and rejects invalid inputs', () => {
  assert.equal(percentile([16.5], 50), 16.5);
  assert.equal(percentile([16.5], 99), 16.5);
  const values = [24, 16, 17, 16, 18, 22, 16, 17, 19, 30];
  // Sorted: [16, 16, 16, 17, 17, 18, 19, 22, 24, 30]
  assert.equal(percentile(values, 0), 16);
  assert.equal(percentile(values, 50), 17.5);
  assert.equal(Number(percentile(values, 95).toFixed(2)), 27.3);
  assert.equal(Number(percentile(values, 99).toFixed(2)), 29.46);
  assert.equal(percentile(values, 100), 30);

  assert.throws(() => percentile([], 50), /non-empty/);
  assert.throws(() => percentile([16, Number.NaN], 50), /non-finite/);
  assert.throws(() => percentile([16], -1), /\[0, 100\]/);
  assert.throws(() => percentile([16], 101), /\[0, 100\]/);
});

test('summarizeFrameDeltas and compareMotionProfiles compute accurate metrics and dropped frame counts', () => {
  const calmDeltas = [16.6, 16.7, 16.6, 16.8, 16.7, 16.6, 16.7, 16.9, 17.0, 21.4];
  const fullDeltas = [16.7, 17.2, 18.0, 20.5, 16.8, 25.0, 17.0, 35.0, 18.5, 22.3];

  const calm = summarizeFrameDeltas(calmDeltas);
  assert.equal(calm.sampleCount, 10);
  assert.equal(calm.dropThresholdMs, DROP_THRESHOLD_MS);
  assert.equal(calm.droppedFrames, 1);
  assert.equal(calm.droppedPct, 10);
  assert.equal(calm.severeFrames, 0);
  assert.equal(calm.minMs, 16.6);
  assert.equal(calm.maxMs, 21.4);
  assert.ok(calm.p50Ms >= 16.6 && calm.p50Ms <= 16.8);
  assert.ok(calm.estimatedFps > 55 && calm.estimatedFps < 61);

  const full = summarizeFrameDeltas(fullDeltas);
  assert.equal(full.droppedFrames, 4);
  assert.equal(full.droppedPct, 40);
  assert.equal(full.severeFrames, 1);

  const cmp = compareMotionProfiles(calm, full);
  assert.equal(cmp.droppedFramesDelta, 3);
  assert.ok(cmp.meanDeltaMs > 0);
  assert.ok(cmp.p95DeltaMs > 0);
  assert.ok(cmp.p99DeltaMs > 0);

  assert.throws(() => summarizeFrameDeltas([]), /at least one/);
  assert.throws(() => summarizeFrameDeltas([-1]), /Invalid frame delta/);
});

test('resolveSafeOutputPath allows gitignored test-results and external paths, refusing tracked repo paths', () => {
  assert.equal(resolveSafeOutputPath(null), null);

  const allowedRepoOut = resolveSafeOutputPath('test-results/stage-frames.json', { repoRoot: REPO_ROOT });
  assert.equal(allowedRepoOut, path.join(REPO_ROOT, 'test-results', 'stage-frames.json'));

  const externalOut = path.join(os.tmpdir(), 'mythseal-stage-frame-test.json');
  assert.equal(resolveSafeOutputPath(externalOut, { repoRoot: REPO_ROOT }), path.resolve(externalOut));

  for (const bad of [
    path.join(REPO_ROOT, 'docs', 'stage-frames.json'),
    path.join(REPO_ROOT, 'stage', 'metrics.json'),
    path.join(REPO_ROOT, 'stage-frames.json'),
    path.join(REPO_ROOT, 'test-results', '..', 'stage-frames.json'),
    REPO_ROOT,
  ]) {
    assert.throws(
      () => resolveSafeOutputPath(bad, { repoRoot: REPO_ROOT }),
      /Refusing to write frame metrics inside tracked repository path/,
      `Expected tracked path to be rejected: ${bad}`,
    );
  }
});

test('parseViewport, parseCliArgs, and MEASUREMENT_LIMITS enforce clean defaults and explicit G6 limits', () => {
  assert.deepEqual(parseViewport('390x844'), { label: '390x844', width: 390, height: 844 });
  assert.throws(() => parseViewport('wide'), /Invalid viewport/);
  assert.throws(() => parseViewport('100x100'), /outside supported bounds/);

  const parsed = parseCliArgs(
    ['--viewports', '390x844,1280x800', '--scenes', 'battle,pack', '--frames', '60', '--warmup', '10'],
    { env: { GAME_URL: 'http://127.0.0.1:4324' }, repoRoot: REPO_ROOT },
  );
  assert.equal(parsed.stageUrl, 'http://127.0.0.1:4324/stage.html');
  assert.deepEqual(parsed.scenes, ['battle', 'pack']);
  assert.equal(parsed.viewports.length, 2);
  assert.equal(parsed.frames, 60);
  assert.equal(parsed.warmup, 10);

  assert.throws(
    () => parseCliArgs(['--scenes', 'unknown'], { env: { GAME_URL: 'http://127.0.0.1:4324' } }),
    /Unknown scene/,
  );
  assert.throws(
    () => parseCliArgs(['--frames', '5'], { env: { GAME_URL: 'http://127.0.0.1:4324' } }),
    /--frames must be an integer/,
  );

  assert.equal(MEASUREMENT_LIMITS.physicalDeviceVerified, false);
  assert.match(MEASUREMENT_LIMITS.note, /physical-iPhone|physical-device G6/i);
});

test('CLI fails fast without importing Playwright on missing/non-loopback GAME_URL or tracked --out', async () => {
  const missing = await runCliExpectFailure([]);
  assert.match(missing.output, /requires explicit GAME_URL/);
  assert.match(missing.output, /4320-4339/);

  const remote = await runCliExpectFailure([], { GAME_URL: 'https://mythseal.com' });
  assert.match(remote.output, /requires a loopback GAME_URL/);

  const trackedOut = await runCliExpectFailure(
    ['--out', 'docs/forbidden-metrics.json'],
    { GAME_URL: 'http://127.0.0.1:4324' },
  );
  assert.match(trackedOut.output, /Refusing to write frame metrics inside tracked repository path/);

  const { stdout } = await execFileAsync(process.execPath, [SCRIPT_PATH, '--help'], {
    cwd: REPO_ROOT,
    env: cleanEnv(),
    timeout: 15_000,
  });
  assert.match(stdout, /tools\/stage-frame-measure\.mjs/);
  assert.ok(!stdout.includes('4177'), '--help must never advertise shared port 4177');
});
