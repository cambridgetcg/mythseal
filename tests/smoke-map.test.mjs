import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  LANE_PORT_BLOCKS,
  NON_LOCAL_SMOKES,
  SECRET_CREDENTIAL_TOOLS,
  SMOKES,
  formatSmokeCommand,
  isCorePath,
  listSmokes,
  normalizeRepoPath,
  resolveSmokes,
  validateLoopbackUrl,
} from '../tools/smoke-map.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI_PATH = path.join(ROOT, 'tools/smoke-map.mjs');

function runCli(args) {
  return execFileSync(process.execPath, [CLI_PATH, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test('every registered smoke script exists on disk', () => {
  const entries = Object.values(SMOKES);
  assert.ok(entries.length >= 30, 'expected full local smoke registry');
  for (const smoke of entries) {
    const abs = path.join(ROOT, smoke.script);
    assert.ok(fs.existsSync(abs), `Mapped smoke script missing on disk: ${smoke.script} (id=${smoke.id})`);
  }
});

test('every local tools/*-smoke.mjs script on disk is registered in SMOKES', () => {
  const registeredScripts = new Set(Object.values(SMOKES).map((s) => s.script));
  const nonLocal = new Set(NON_LOCAL_SMOKES);
  const toolsDir = path.join(ROOT, 'tools');
  const smokeFiles = fs
    .readdirSync(toolsDir)
    .filter((name) => name === 'smoke.mjs' || name.endsWith('-smoke.mjs'))
    .map((name) => `tools/${name}`)
    .sort();

  const missing = smokeFiles.filter((rel) => !registeredScripts.has(rel) && !nonLocal.has(rel));
  assert.deepEqual(missing, [], `Unregistered local smoke scripts in tools/: ${missing.join(', ')}`);
});

test('every runtime file in public-assets.json and preview-assets.json maps cleanly without unmappedFiles', () => {
  const publicAssets = JSON.parse(fs.readFileSync(path.join(ROOT, 'hosting/public-assets.json'), 'utf8'));
  const previewAssets = JSON.parse(fs.readFileSync(path.join(ROOT, 'hosting/preview-assets.json'), 'utf8'));
  const allAssets = [...publicAssets, ...previewAssets];

  const result = resolveSmokes(allAssets);
  assert.deepEqual(
    result.unmappedFiles,
    [],
    `Shipping/preview runtime assets fell through smoke map: ${result.unmappedFiles.join(', ')}`,
  );
  assert.ok(result.smokes.length > 0);
});

test('representative file paths resolve to expected smokes and review tiers', () => {
  const accountRes = resolveSmokes(['account-client.mjs']);
  const accountIds = accountRes.smokes.map((s) => s.id);
  assert.ok(accountIds.includes('back'));
  assert.ok(accountIds.includes('save-durability'));
  assert.ok(accountIds.includes('account'));
  assert.equal(accountRes.requiresCrossRuntimeAccept, true);
  assert.equal(accountRes.reviewTier, 'tier-2-cross-runtime');
  assert.deepEqual(accountRes.corePaths, ['account-client.mjs']);

  const packRes = resolveSmokes(['pack-opening.mjs', 'pack-ui.mjs']);
  const packIds = packRes.smokes.map((s) => s.id);
  assert.ok(packIds.includes('wx01-box'));
  assert.ok(packIds.includes('wx01-presentation'));
  assert.equal(packRes.requiresCrossRuntimeAccept, false);

  const expansionRes = resolveSmokes(['expansion-ui.mjs', 'scene-dialogs.mjs']);
  const expansionIds = expansionRes.smokes.map((s) => s.id);
  assert.ok(expansionIds.includes('expansion'));
  assert.ok(expansionIds.includes('back'));
  assert.equal(expansionRes.requiresCrossRuntimeAccept, false);

  const stageRes = resolveSmokes(['stage/arena-stage.mjs', 'stage/stage.css', 'stage.html']);
  assert.deepEqual(stageRes.smokes.map((s) => s.id), ['stage-browser']);
  assert.equal(stageRes.smokes[0].script, 'tests/stage-browser.test.mjs');
  assert.equal(stageRes.smokes[0].command, 'node --test tests/stage-browser.test.mjs');
  assert.equal(stageRes.requiresCrossRuntimeAccept, false);

  const tradingRes = resolveSmokes(['trading-post-ui.mjs', 'trading-post.css']);
  assert.deepEqual(tradingRes.smokes.map((s) => s.id), ['trading-post']);
  assert.equal(tradingRes.smokes[0].script, 'tools/trading-post-smoke.mjs');

  const marketRes = resolveSmokes(['market-tab-adapter.mjs']);
  assert.deepEqual(marketRes.smokes.map((s) => s.id), ['market-proto']);
  assert.equal(marketRes.smokes[0].needsGameUrl, true);
  assert.equal(marketRes.requiresCrossRuntimeAccept, true);
  assert.deepEqual(marketRes.corePaths, ['market-tab-adapter.mjs']);

  const smokeUrlRes = resolveSmokes(['tools/smoke-url.mjs']);
  assert.deepEqual(smokeUrlRes.smokes.map((s) => s.id), ['smoke']);

  const selfSmokeRes = resolveSmokes(['tools/back-smoke.mjs', 'tests/stage-browser.test.mjs']);
  assert.deepEqual(selfSmokeRes.smokes.map((s) => s.id), ['back', 'stage-browser']);

  const docsAndTestsRes = resolveSmokes([
    'docs/L10N-SHELL-CONTRACT.md',
    'tests/smoke-map.test.mjs',
    'tools/smoke-map.mjs',
  ]);
  assert.deepEqual(docsAndTestsRes.smokes, []);
  assert.deepEqual(docsAndTestsRes.unmappedFiles, []);
  assert.equal(docsAndTestsRes.requiresCrossRuntimeAccept, false);
});

test('core path detection matches DEV-GROUP §Review and merge #3', () => {
  for (const core of [
    'app.mjs',
    'engine.mjs',
    'progression.mjs',
    'wx01-pack.mjs',
    'account-client.mjs',
    'server/worker.mjs',
    'supabase/migrations/20261211_example.sql',
    'wrangler.jsonc',
    'cloud-save.mjs',
    'profile-store.mjs',
    'tools/build.mjs',
    'hosting/public-assets.json',
    'ios/App/App/Info.plist',
    'android/app/build.gradle',
    'desktop/src/save-store.mjs',
    'tools/review-code-hmac.mjs',
    'tools/deploy.mjs',
    'tools/erasure-reapply.mjs',
    'tools/android-key.swift',
    'tools/connect.py',
    'tools/supabase-safe.mjs',
    'tools/future-secret-rotator.mjs',
  ]) {
    assert.equal(isCorePath(core), true, `Expected core path: ${core}`);
  }

  for (const tool of SECRET_CREDENTIAL_TOOLS) {
    assert.ok(fs.existsSync(path.join(ROOT, tool)), `Registered secret/credential tool missing on disk: ${tool}`);
    assert.equal(isCorePath(tool), true, `Expected secret/credential tool to be core path: ${tool}`);
    const resolved = resolveSmokes([tool]);
    assert.equal(resolved.requiresCrossRuntimeAccept, true, `Expected cross-runtime accept for ${tool}`);
    assert.equal(resolved.reviewTier, 'tier-2-cross-runtime');
    assert.deepEqual(resolved.corePaths, [tool]);
  }

  for (const nonCore of [
    'stage/arena-stage.mjs',
    'stage.html',
    'docs/README.md',
    'tools/smoke-map.mjs',
    'tools/portrait-fit-audit.mjs',
    'tools/stage-frame-measure.mjs',
    'tools/capture-ios-screenshots.mjs',
    'tests/smoke-map.test.mjs',
    'backpack.css',
    'trading-post-ui.mjs',
  ]) {
    assert.equal(isCorePath(nonCore), false, `Expected non-core path: ${nonCore}`);
  }
});

test('unknown future runtime files are surfaced in unmappedFiles and fall back to baseline smoke', () => {
  const res = resolveSmokes(['future-unmapped-widget.mjs']);
  assert.deepEqual(res.unmappedFiles, ['future-unmapped-widget.mjs']);
  assert.deepEqual(res.smokes.map((s) => s.id), ['smoke']);
});

test('resolveSmokes output is deterministic regardless of path format, order, or duplicates', () => {
  const a = resolveSmokes([
    './stage/arena-stage.mjs',
    'pack-ui.mjs',
    'account-client.mjs',
    'pack-ui.mjs',
  ]);
  const b = resolveSmokes([
    'account-client.mjs',
    'stage\\arena-stage.mjs',
    '/pack-ui.mjs',
  ]);
  assert.deepEqual(a, b);
  assert.equal(normalizeRepoPath('.\\stage\\sandbox.mjs'), 'stage/sandbox.mjs');
});

test('loopback URL validation and lane port blocks enforce DEV-GROUP §Guards', () => {
  assert.equal(validateLoopbackUrl('http://127.0.0.1:4320/stage.html'), 'http://127.0.0.1:4320');
  assert.equal(validateLoopbackUrl('http://localhost:4340'), 'http://localhost:4340');
  assert.throws(() => validateLoopbackUrl('https://mythseal.com'), /loopback GAME_URL/i);
  assert.throws(() => validateLoopbackUrl('file:///tmp/index.html'), /http\(s\) GAME_URL/i);

  assert.equal(LANE_PORT_BLOCKS.claude.start, 4300);
  assert.equal(LANE_PORT_BLOCKS.stage.start, 4320);
  assert.equal(LANE_PORT_BLOCKS.shell.start, 4340);
  assert.equal(LANE_PORT_BLOCKS.docs.start, 4360);

  const cmdDefault = formatSmokeCommand(SMOKES.back);
  assert.ok(!cmdDefault.includes('4177'), 'default command must not hardcode shared port 4177');
  assert.equal(
    formatSmokeCommand(SMOKES.back, { gameUrl: 'http://127.0.0.1:4340' }),
    'GAME_URL=http://127.0.0.1:4340 node tools/back-smoke.mjs',
  );
  assert.equal(listSmokes().length, Object.keys(SMOKES).length);
});

test('CLI supports explicit files, --json, --lane, --game-url, --list, --diff, --help, and error exit codes', () => {
  const jsonOut = runCli(['--json', '--lane', 'stage', 'stage/sandbox.mjs', 'pack-opening.mjs']);
  const parsed = JSON.parse(jsonOut);
  assert.deepEqual(
    parsed.smokes.map((s) => s.id),
    ['journey', 'stage-browser', 'wx01-box', 'wx01-presentation'],
  );
  const wxBox = parsed.smokes.find((s) => s.id === 'wx01-box');
  assert.equal(wxBox.command, 'GAME_URL=http://127.0.0.1:4320 node tools/wx01-box-smoke.mjs');

  const listParsed = JSON.parse(runCli(['--list', '--json']));
  assert.equal(listParsed.smokes.length, Object.keys(SMOKES).length);

  const diffParsed = JSON.parse(runCli(['--diff', 'HEAD', '--json']));
  assert.deepEqual(diffParsed.files, []);
  assert.deepEqual(diffParsed.smokes, []);

  const helpOut = runCli(['--help']);
  assert.ok(helpOut.includes('node tools/smoke-map.mjs'));
  assert.ok(!helpOut.includes('4177'));

  assert.throws(
    () => runCli([]),
    (err) => err.status === 2 && /provide one or more file paths/i.test(String(err.stderr)),
  );
  assert.throws(
    () => runCli(['--game-url', 'https://mythseal.com', 'app.mjs']),
    (err) => err.status === 2 && /loopback GAME_URL/i.test(String(err.stderr)),
  );
});
