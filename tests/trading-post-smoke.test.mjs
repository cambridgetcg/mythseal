import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  buildGatewayForwardHeaders,
  parseTradingPostSmokeArgs,
} from '../tools/trading-post-smoke.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools', 'trading-post-smoke.mjs');

function cleanEnv(overrides = {}) {
  const env = { ...process.env };
  delete env.GAME_URL;
  delete env.GATEWAY_URL;
  delete env.GATEWAY_ACTOR;
  delete env.BROWSER;
  return {
    ...env,
    PLAYWRIGHT_MODULE: 'playwright-must-not-load-before-gateway-guard',
    ...overrides,
  };
}

test('parseTradingPostSmokeArgs defaults to scripted mode and accepts loopback GAME_URL / GATEWAY_URL', () => {
  const def = parseTradingPostSmokeArgs([], {});
  assert.equal(def.mode, 'scripted');
  assert.equal(def.gameUrl, null);
  assert.equal(def.gatewayUrl, null);
  assert.equal(def.actor, 'web-player');

  const fromEnv = parseTradingPostSmokeArgs([], {
    GAME_URL: 'http://127.0.0.1:4340',
    GATEWAY_URL: 'http://localhost:4341/',
    GATEWAY_ACTOR: 'steam-player',
  });
  assert.equal(fromEnv.mode, 'live-gateway');
  assert.equal(fromEnv.gameUrl?.origin, 'http://127.0.0.1:4340');
  assert.equal(fromEnv.gatewayUrl?.origin, 'http://localhost:4341');
  assert.equal(fromEnv.actor, 'steam-player');

  const fromFlags = parseTradingPostSmokeArgs(
    ['--url', 'http://[::1]:4342', '--gateway-url', 'http://127.0.0.1:4343', '--actor', 'ios-player'],
    { GAME_URL: 'https://should-be-overridden.invalid', GATEWAY_URL: 'https://also-overridden.invalid' },
  );
  assert.equal(fromFlags.mode, 'live-gateway');
  assert.equal(fromFlags.gameUrl?.origin, 'http://[::1]:4342');
  assert.equal(fromFlags.gatewayUrl?.origin, 'http://127.0.0.1:4343');
  assert.equal(fromFlags.actor, 'ios-player');

  assert.equal(parseTradingPostSmokeArgs(['--help'], {}).help, true);
});

test('parseTradingPostSmokeArgs rejects non-loopback GATEWAY_URL, non-http schemes, and invalid actors', () => {
  for (const bad of [
    'https://mythseal.com',
    'https://staging.mythseal.com',
    'http://192.168.1.50:8124',
    'http://127.0.0.2:8124',
  ]) {
    assert.throws(
      () => parseTradingPostSmokeArgs([], { GATEWAY_URL: bad }),
      /loopback GATEWAY_URL/,
    );
    assert.throws(
      () => parseTradingPostSmokeArgs(['--gateway-url', bad], {}),
      /loopback GATEWAY_URL/,
    );
  }
  assert.throws(
    () => parseTradingPostSmokeArgs(['--gateway-url', 'file:///tmp/gw'], {}),
    /http\(s\) GATEWAY_URL/,
  );
  assert.throws(
    () => parseTradingPostSmokeArgs(['--gateway-url', 'not-a-url'], {}),
    /invalid GATEWAY_URL/,
  );
  assert.throws(
    () => parseTradingPostSmokeArgs(['--actor', 'bad actor/with spaces'], {}),
    /Invalid --actor/,
  );
});

test('buildGatewayForwardHeaders forwards safe ledger headers, sets gateway Origin and optional dev actor', () => {
  const hdrs = buildGatewayForwardHeaders(
    {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'key-123',
      'X-Mythseal-Account': 'web-player',
      host: '127.0.0.1:4340',
      'x-evil-header': 'drop-me',
    },
    { gatewayOrigin: 'http://127.0.0.1:4341', actorId: 'web-player' },
  );
  assert.deepEqual(hdrs, {
    Accept: 'application/json',
    'content-type': 'application/json',
    'idempotency-key': 'key-123',
    'x-mythseal-account': 'web-player',
    origin: 'http://127.0.0.1:4341',
    'x-dev-actor': 'web-player',
  });

  const withoutActor = buildGatewayForwardHeaders(
    { 'idempotency-key': 'k-2' },
    { gatewayOrigin: 'http://127.0.0.1:4341' },
  );
  assert.equal(withoutActor['x-dev-actor'], undefined);
  assert.equal(withoutActor.origin, 'http://127.0.0.1:4341');
});

test('trading-post-smoke CLI fails fast on non-loopback GATEWAY_URL / --gateway-url before importing Playwright', async () => {
  for (const [args, env] of [
    [[], { GATEWAY_URL: 'https://staging.mythseal.com' }],
    [['--gateway-url', 'https://mythseal.com'], {}],
    [['--gateway-url', 'file:///tmp/gateway'], {}],
  ]) {
    await assert.rejects(
      execFileAsync(process.execPath, [SCRIPT_PATH, ...args], {
        cwd: REPO_ROOT,
        env: cleanEnv(env),
        timeout: 10_000,
      }),
      (err) => {
        const out = `${err.stdout || ''}\n${err.stderr || ''}`;
        return err.code !== 0
          && /GATEWAY_URL/.test(out)
          && !out.includes('playwright-must-not-load-before-gateway-guard');
      },
    );
  }

  // --help exits 0 cleanly without importing Playwright.
  const help = await execFileAsync(process.execPath, [SCRIPT_PATH, '--help'], {
    cwd: REPO_ROOT,
    env: cleanEnv(),
    timeout: 10_000,
  });
  assert.match(help.stdout, /--gateway-url/);
});
