// Text guards for .github/workflows/steam.yml safety properties (matching mobile-workflow.test.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/steam.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('runs only on manual dispatch (dry by default) or steam-v* tags', () => {
  assert.match(workflow, /on:\n  workflow_dispatch:\n    inputs:\n      upload:\n[\s\S]*?type: boolean\n        default: false/);
  assert.match(workflow, /  push:\n    tags: \['steam-v\*'\]\n/);
  assert.doesNotMatch(workflow, /\n  pull_request:|\n  schedule:/);
});

test('read-only token, never cancels an upload mid-flight, secrets only from steam-store', () => {
  assert.match(workflow, /\npermissions:\n  contents: read\n/);
  assert.match(workflow, /concurrency:\n  group: steam-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false\n/);
  assert.equal(workflow.match(/environment: steam-store/g)?.length, 2);
});

test('every action is pinned to a full 40-char commit SHA', () => {
  const uses = [...workflow.matchAll(/uses: ([^\s]+)/g)].map(match => match[1]);
  assert.ok(uses.length >= 14);
  for (const use of uses) assert.match(use, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, use);
});

test('all four jobs check the Q1 release fence (7a7d03e) on full history right after checkout', () => {
  const jobNames = ['build-win', 'build-mac', 'build-linux', 'steampipe'];
  for (let i = 0; i < jobNames.length; i += 1) {
    const start = workflow.indexOf(`\n  ${jobNames[i]}:\n`);
    const end = i + 1 < jobNames.length ? workflow.indexOf(`\n  ${jobNames[i + 1]}:\n`) : workflow.length;
    const body = workflow.slice(start, end);
    assert.match(body, /persist-credentials: false\n {10}# Full history, for the release fence\.\n {10}fetch-depth: 0\n/, `${jobNames[i]}: full history`);
    const fence = body.indexOf('run: git merge-base --is-ancestor 7a7d03e HEAD');
    const preflight = body.indexOf('node tools/steam-release.mjs preflight');
    assert.ok(fence > body.indexOf('Check out source') && fence < preflight, `${jobNames[i]}: fence right after checkout`);
  }
});

test('secrets reach only preflight, signing and SteamCMD steps — never npm, tests or packaging', () => {
  // No job-level secrets (6-space indent).
  assert.deepEqual(workflow.split('\n').filter(line => /^ {6}\w+: \$\{\{ secrets\./.test(line)), []);
  const steps = workflow.split(/\n(?= {6}- name: )/);
  for (const step of steps.filter(text => /\$\{\{ secrets\./.test(text))) {
    assert.match(
      step,
      /^ {6}- name: (Check macOS signing secrets|Sign and notarize macOS app|Check SteamPipe secrets and IDs|Decode SteamCMD session config|Upload depots to SteamPipe beta branch)\n/,
      step.split('\n')[0],
    );
  }
  assert.doesNotMatch(workflow, /set -x|echo "\$\{?(?:STEAM_CONFIG_VDF_B64|MAC_DEV_ID_P12|APPLE_NOTARY_KEY)/);
});

test('decoded signing keys and SteamCMD session config are removed even when a step fails', () => {
  assert.match(workflow, /- name: Remove temporary macOS signing material\n        if: always\(\)/);
  assert.match(workflow, /- name: Remove SteamCMD session config\n        if: always\(\)\n        run: rm -rf "\$RUNNER_TEMP\/steam-home" "\$RUNNER_TEMP\/steamcmd"/);
});

test('only a tag push or explicit upload input turns SteamPipe uploading on', () => {
  assert.match(workflow, /\n  STEAM_UPLOAD: \$\{\{ github\.event_name == 'push' \|\| inputs\.upload == true \}\}\n/);
  assert.equal(workflow.match(/STEAM_UPLOAD:/g)?.length, 1);
});

test('build-win disables git autocrlf before checkout so Windows assetsManifestSHA256 matches POSIX', () => {
  const win = workflow.slice(workflow.indexOf('\n  build-win:\n'), workflow.indexOf('\n  build-mac:\n'));
  const crlfIdx = win.indexOf('git config --global core.autocrlf false');
  const checkoutIdx = win.indexOf('Check out source');
  assert.ok(crlfIdx > 0 && crlfIdx < checkoutIdx, 'autocrlf=false must run before checkout');
});

test('macOS and Linux depots preserve symlinks via tar and steampipe verifies parity before VDF and upload', () => {
  assert.match(workflow, /tar -czf build\/steam-artifacts\/depot-mac\.tar\.gz -C build\/desktop\/mac-universal Mythseal\.app/);
  assert.match(workflow, /tar -czf build\/steam-artifacts\/depot-linux\.tar\.gz -C build\/desktop\/linux-unpacked \./);
  const steampipe = workflow.slice(workflow.indexOf('\n  steampipe:\n'));
  const verifyIdx = steampipe.indexOf('node tools/steam-release.mjs verify-depots');
  const vdfIdx = steampipe.indexOf('node tools/steam-release.mjs vdf');
  const uploadIdx = steampipe.indexOf('+run_app_build');
  assert.ok(verifyIdx > 0 && vdfIdx > verifyIdx && uploadIdx > vdfIdx);
});
