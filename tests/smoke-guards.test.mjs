import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { optionalLoopbackGameUrl, requireLoopbackGameUrl, SEAT_PORT_BLOCKS } from '../tools/smoke-url.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS_DIR = path.join(REPO_ROOT, 'tools');

/**
 * Smoke tools that legitimately do not require GAME_URL:
 * - desktop-smoke.mjs: launches Electron directly against local dist/ (mythseal://app).
 * - staging-smoke.mjs: staging HTTP/Supabase verifier using --origin (not a loopback browser smoke).
 * - trading-post-smoke.mjs: spawns its own checkout-local tools/serve.py on an ephemeral port when
 *   GAME_URL is unset, and validates loopback via optionalLoopbackGameUrl when GAME_URL is provided.
 */
const SELF_CONTAINED_SMOKES = new Set([
  'desktop-smoke.mjs',
  'staging-smoke.mjs',
  'trading-post-smoke.mjs',
]);

function discoverSmokeTools() {
  return fs
    .readdirSync(TOOLS_DIR)
    .filter((name) => name === 'smoke.mjs' || name === 'battle-measure.mjs' || name.endsWith('-smoke.mjs'))
    .sort();
}

function mandatoryGameUrlSmokes() {
  return discoverSmokeTools().filter((name) => !SELF_CONTAINED_SMOKES.has(name));
}

function cleanEnv(overrides = {}) {
  const env = { ...process.env };
  delete env.GAME_URL;
  delete env.BASELINE_URL;
  delete env.NATIVE_URL;
  delete env.WEB_URL;
  delete env.BROWSER;
  return {
    ...env,
    // Fail loudly if any smoke attempts to import Playwright before checking GAME_URL.
    PLAYWRIGHT_MODULE: 'playwright-must-not-be-imported-before-game-url-guard',
    ...overrides,
  };
}

async function runBounded(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function runSmokeExpectFailure(fileName, envOverrides = {}) {
  const scriptPath = path.join(TOOLS_DIR, fileName);
  try {
    await execFileAsync(process.execPath, [scriptPath], {
      cwd: REPO_ROOT,
      env: cleanEnv(envOverrides),
      timeout: 15_000,
    });
    assert.fail(`Expected tools/${fileName} to fail fast, but it exited 0`);
  } catch (err) {
    assert.notEqual(err.code, 0, `tools/${fileName} must exit non-zero`);
    const output = `${err.stdout || ''}\n${err.stderr || ''}`;
    assert.doesNotMatch(
      output,
      /playwright-must-not-be-imported-before-game-url-guard/,
      `tools/${fileName} imported Playwright before enforcing the GAME_URL guard`,
    );
    return output;
  }
}

test('requireLoopbackGameUrl accepts loopback http(s) URLs and rejects unset, invalid, or remote values', () => {
  for (const good of [
    'http://127.0.0.1:4340',
    'http://localhost:4341/',
    'http://[::1]:4342/index.html',
    'https://127.0.0.1:4343',
  ]) {
    const parsed = requireLoopbackGameUrl('Test smoke', { env: { GAME_URL: good } });
    assert.ok(parsed instanceof URL);
    assert.equal(parsed.href, new URL(good).href);
  }

  for (const badEnv of [{}, { GAME_URL: '' }, { GAME_URL: '   ' }]) {
    assert.throws(
      () => requireLoopbackGameUrl('Test smoke', { env: badEnv }),
      (err) => err.message.includes('GAME_URL') && err.message.includes(SEAT_PORT_BLOCKS),
    );
  }

  assert.throws(
    () => requireLoopbackGameUrl('Test smoke', { env: { GAME_URL: 'not-a-url' } }),
    /invalid GAME_URL/,
  );
  assert.throws(
    () => requireLoopbackGameUrl('Test smoke', { env: { GAME_URL: 'file:///tmp/index.html' } }),
    /http\(s\) GAME_URL/,
  );
  for (const remote of [
    'https://mythseal.com',
    'http://192.168.1.25:4340',
    'http://127.0.0.2:4340',
    'http://evil.example:4340',
  ]) {
    assert.throws(
      () => requireLoopbackGameUrl('Test smoke', { env: { GAME_URL: remote } }),
      /loopback GAME_URL/,
    );
  }
});

test('optionalLoopbackGameUrl returns null when unset and validates strictly when provided', () => {
  assert.equal(optionalLoopbackGameUrl('Test smoke', { env: {}, varName: 'WEB_URL' }), null);
  assert.equal(optionalLoopbackGameUrl('Test smoke', { env: { WEB_URL: '  ' }, varName: 'WEB_URL' }), null);
  const url = optionalLoopbackGameUrl('Test smoke', {
    env: { WEB_URL: 'http://127.0.0.1:4345' },
    varName: 'WEB_URL',
  });
  assert.equal(url?.origin, 'http://127.0.0.1:4345');
  assert.throws(
    () => optionalLoopbackGameUrl('Test smoke', { env: { WEB_URL: 'https://mythseal.com' }, varName: 'WEB_URL' }),
    /loopback WEB_URL/,
  );
});

test('every browser smoke tool uses tools/smoke-url.mjs and never falls back to port 4177', () => {
  const mandatory = mandatoryGameUrlSmokes();
  assert.ok(mandatory.length >= 30, `expected at least 30 GAME_URL-guarded browser smokes, found ${mandatory.length}`);

  for (const fileName of mandatory) {
    const src = fs.readFileSync(path.join(TOOLS_DIR, fileName), 'utf8');
    assert.match(
      src,
      /from\s+['"]\.\/smoke-url\.mjs['"]/,
      `tools/${fileName} must import its GAME_URL guard from ./smoke-url.mjs`,
    );
    assert.match(
      src,
      /requireLoopbackGameUrl\(/,
      `tools/${fileName} must call requireLoopbackGameUrl()`,
    );
    assert.doesNotMatch(
      src,
      /GAME_URL\s*\|\|\s*['"]http:\/\/127\.0\.0\.1:(?:4177|4178|4179|4185)/,
      `tools/${fileName} must not fall back to a default localhost port`,
    );
    assert.doesNotMatch(
      src,
      /^\s*import\s+.*from\s+['"]playwright['"]/m,
      `tools/${fileName} must import Playwright dynamically after enforcing GAME_URL`,
    );
  }
});

test('all mandatory browser smokes refuse to run when GAME_URL is unset without loading Playwright', async () => {
  const mandatory = mandatoryGameUrlSmokes();
  await runBounded(mandatory, 6, async (fileName) => {
    const output = await runSmokeExpectFailure(fileName);
    assert.match(output, /requires explicit GAME_URL/, `tools/${fileName} error should name GAME_URL`);
    assert.match(output, /4340-4359/, `tools/${fileName} error should document seat port blocks`);
  });
});

test('all mandatory browser smokes and trading-post-smoke refuse non-loopback GAME_URL before loading Playwright', async () => {
  const targets = [...mandatoryGameUrlSmokes(), 'trading-post-smoke.mjs'];
  await runBounded(targets, 6, async (fileName) => {
    const output = await runSmokeExpectFailure(fileName, { GAME_URL: 'https://mythseal.com' });
    assert.match(output, /requires a loopback GAME_URL/, `tools/${fileName} must reject non-loopback GAME_URL`);
  });
});

test('secondary URL overrides (BASELINE_URL, NATIVE_URL, WEB_URL) also fail fast on non-loopback hosts', async () => {
  const [baselineOut, nativeOut, webOut] = await Promise.all([
    runSmokeExpectFailure('guide-smoke.mjs', {
      GAME_URL: 'http://127.0.0.1:4340',
      BASELINE_URL: 'https://mythseal.com',
    }),
    runSmokeExpectFailure('guide-smoke.mjs', {
      GAME_URL: 'http://127.0.0.1:4340',
      NATIVE_URL: 'https://mythseal.com',
    }),
    runSmokeExpectFailure('native-smoke.mjs', {
      GAME_URL: 'http://127.0.0.1:4340',
      WEB_URL: 'https://mythseal.com',
    }),
  ]);
  assert.match(baselineOut, /requires a loopback BASELINE_URL/);
  assert.match(nativeOut, /requires a loopback NATIVE_URL/);
  assert.match(webOut, /requires a loopback WEB_URL/);
});
