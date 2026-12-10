/** Unit tests for tools/steam-release.mjs: version/build-number validation, non-default beta
 * branch guards, Steam ID/secret preflight, deterministic VDF rendering and cross-OS depot
 * parity verification. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildNumber,
  escapeVdfValue,
  loadSteamConfig,
  preflightProblems,
  releaseVersion,
  renderAppBuildVdf,
  renderDepotVdf,
  requiredSecrets,
  resolveSteamIds,
  steamBranch,
  summaryMarkdown,
  verifyDepots,
  writeSteamVdfs,
} from '../tools/steam-release.mjs';

const config = loadSteamConfig();

async function makeDepots(t, overrides = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'mythseal-depots-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifest = {
    schemaVersion: 1,
    name: 'mythseal',
    target: 'native',
    clientVersion: '0.5.1',
    gitCommit: 'a'.repeat(40),
    assetsManifestSHA256: 'b'.repeat(64),
    assets: [],
  };
  const dirs = {
    win: path.join(root, 'win'),
    mac: path.join(root, 'mac'),
    linux: path.join(root, 'linux'),
  };
  for (const [key, dir] of Object.entries(dirs)) {
    const spec = config.depots[key];
    const exePath = path.join(dir, spec.executable);
    const manifestPath = path.join(dir, spec.releaseManifest);
    await mkdir(path.dirname(exePath), { recursive: true });
    await mkdir(path.dirname(manifestPath), { recursive: true });
    if (overrides[key]?.omitExecutable !== true) {
      await writeFile(exePath, overrides[key]?.exeContent ?? 'ELF-or-MZ-or-MachO');
    }
    const data = { ...manifest, ...(overrides[key]?.manifest ?? {}) };
    await writeFile(manifestPath, JSON.stringify(data));
    // A store build's i18n.mjs carries the single-language scope (Decision 27 (b)).
    if (overrides[key]?.i18n !== null) {
      await writeFile(path.join(dir, spec.webRoot, 'i18n.mjs'), overrides[key]?.i18n ?? "export const LOCALE_SCOPE = 'store';\n");
    }
    if (overrides[key]?.extraWebFile) {
      const extra = path.join(dir, spec.webRoot, overrides[key].extraWebFile);
      await mkdir(path.dirname(extra), { recursive: true });
      await writeFile(extra, 'forbidden');
    }
  }
  return { root, dirs, manifest };
}

test('release versions and build numbers follow strict X.Y.Z and deterministic run+offset rules', () => {
  assert.equal(releaseVersion('0.5.1'), '0.5.1');
  for (const bad of ['0.6.0-rc1', 'v0.5.1', '0.5', '', undefined]) {
    assert.throws(() => releaseVersion(bad), /Release version must be X\.Y\.Z/);
  }
  assert.equal(buildNumber({ runNumber: '12' }), 12);
  assert.equal(buildNumber({ runNumber: '12', offset: '1000' }), 1012);
  assert.equal(buildNumber({ runNumber: '12', offset: '' }), 12);
  assert.throws(() => buildNumber({ runNumber: '0' }), /GITHUB_RUN_NUMBER/);
  assert.throws(() => buildNumber({ runNumber: '12', offset: '-5' }), /STEAM_BUILD_OFFSET/);
});

test('steamBranch refuses default and public branches so CI never promotes live automatically', () => {
  assert.equal(steamBranch(''), 'staging');
  assert.equal(steamBranch('playtest'), 'playtest');
  assert.equal(steamBranch('beta_v1-rc2'), 'beta_v1-rc2');
  for (const forbidden of ['default', 'public']) {
    assert.throws(() => steamBranch(forbidden), /cannot target/);
  }
  for (const invalid of ['Staging', 'beta branch', '../evil', 'a"b']) {
    assert.throws(() => steamBranch(invalid), /lowercase slug/);
  }
});

test('resolveSteamIds falls back to preview IDs only on dry runs, and enforces distinct positive IDs on upload', () => {
  const dry = resolveSteamIds({}, { upload: false, config });
  assert.equal(dry.previewIds, true);
  assert.equal(dry.appId, config.dryRunAppId);

  assert.throws(() => resolveSteamIds({}, { upload: true, config }), /Missing Steam ID variables/);
  assert.throws(() => resolveSteamIds({ STEAM_APP_ID: '3456780' }, { upload: false, config }), /Missing Steam ID variables/);

  const realEnv = {
    STEAM_APP_ID: '3456780',
    STEAM_DEPOT_WIN_ID: '3456781',
    STEAM_DEPOT_MAC_ID: '3456782',
    STEAM_DEPOT_LINUX_ID: '3456783',
  };
  const real = resolveSteamIds(realEnv, { upload: true, config });
  assert.equal(real.previewIds, false);
  assert.deepEqual(real.depots, { win: 3456781, mac: 3456782, linux: 3456783 });

  assert.throws(() => resolveSteamIds({ ...realEnv, STEAM_DEPOT_MAC_ID: '3456781' }, { upload: true, config }), /distinct/);
});

test('preflight checks only stage-appropriate secrets and never prints secret values', () => {
  assert.deepEqual(requiredSecrets('build', { upload: true, signMac: true }), []);
  assert.deepEqual(requiredSecrets('sign-mac', { signMac: false }), []);
  assert.equal(requiredSecrets('sign-mac', { signMac: true }).length, 5);
  assert.deepEqual(requiredSecrets('upload', { upload: false }), []);
  assert.deepEqual(requiredSecrets('upload', { upload: true }), ['STEAM_USERNAME', 'STEAM_CONFIG_VDF_B64']);

  assert.deepEqual(preflightProblems({ stage: 'build', env: { GITHUB_RUN_NUMBER: '5' }, version: '0.5.1', config }), []);
  assert.deepEqual(preflightProblems({ stage: 'upload', env: { GITHUB_RUN_NUMBER: '5', STEAM_UPLOAD: 'false' }, version: '0.5.1', config }), []);

  const problems = preflightProblems({
    stage: 'upload',
    env: { GITHUB_RUN_NUMBER: '5', STEAM_UPLOAD: 'true', STEAM_BRANCH: 'default' },
    version: '0.5.1',
    config,
  });
  assert.equal(problems.length, 3);
  assert.match(problems[0], /cannot target 'default'/);
  assert.match(problems[1], /Missing Steam ID variables/);
  assert.match(problems[2], /Missing upload secrets: STEAM_USERNAME, STEAM_CONFIG_VDF_B64/);
});

test('VDF rendering escapes paths safely and blocks quote or newline injection', () => {
  assert.equal(escapeVdfValue('C:\\depots\\win'), 'C:/depots/win');
  for (const bad of ['foo"bar', 'line1\nline2', 'x\ry', 'null\0byte']) {
    assert.throws(() => escapeVdfValue(bad), /forbidden VDF characters/);
  }
  const depotVdf = renderDepotVdf({ depotId: 3456781, contentRoot: '/tmp/win', excludedFiles: ['*.pdb', '.DS_Store'] });
  assert.match(depotVdf, /"DepotID" "3456781"/);
  assert.match(depotVdf, /"FileExclusion" "\*\.pdb"/);

  const dryApp = renderAppBuildVdf({
    appId: 3456780, desc: 'Mythseal v0.5.1', buildOutput: '/tmp/out', contentRoot: '/tmp/vdf',
    setLive: '', preview: true, depots: { '3456781': 'depot_build_win.vdf' },
  });
  assert.match(dryApp, /"Preview" "1"/);
  assert.match(dryApp, /"SetLive" ""/);

  const liveApp = renderAppBuildVdf({
    appId: 3456780, desc: 'Mythseal v0.5.1', buildOutput: '/tmp/out', contentRoot: '/tmp/vdf',
    setLive: 'staging', preview: false, depots: { '3456781': 'depot_build_win.vdf' },
  });
  assert.match(liveApp, /"Preview" "0"/);
  assert.match(liveApp, /"SetLive" "staging"/);
});

test('verifyDepots enforces identical native manifests, executables and zero excluded account files across all 3 OSes', async t => {
  const ok = await makeDepots(t);
  const result = verifyDepots({ depots: ok.dirs, config, expectedVersion: '0.5.1' });
  assert.equal(result.clientVersion, '0.5.1');
  assert.equal(result.assetsManifestSHA256, 'b'.repeat(64));

  const missingExe = await makeDepots(t, { linux: { omitExecutable: true } });
  assert.throws(() => verifyDepots({ depots: missingExe.dirs, config }), /linux depot missing executable/);

  const webBuild = await makeDepots(t, { mac: { manifest: { target: undefined } } });
  assert.throws(() => verifyDepots({ depots: webBuild.dirs, config }), /not a native store build/);

  const drifted = await makeDepots(t, { mac: { manifest: { assetsManifestSHA256: 'c'.repeat(64) } } });
  assert.throws(() => verifyDepots({ depots: drifted.dirs, config }), /Depot mismatch on assetsManifestSHA256/);

  const leaked = await makeDepots(t, { win: { extraWebFile: 'account-client.mjs' } });
  assert.throws(() => verifyDepots({ depots: leaked.dirs, config }), /excluded account file: account-client\.mjs/);
});

test('verifyDepots refuses a depot that carries the web-only Stage or offers more than 繁體中文 (Decisions 1 and 27)', async t => {
  for (const [key, extraWebFile] of [['win', 'stage.html'], ['mac', 'stage/vendor/pixi.min.mjs'], ['linux', 'Stage.html']]) {
    const leaked = await makeDepots(t, { [key]: { extraWebFile } });
    assert.throws(() => verifyDepots({ depots: leaked.dirs, config }), new RegExp(`${key} depot contains the Stage, which store builds leave out \\(web only, Decision 1\\)`), extraWebFile);
  }
  const listed = await makeDepots(t, { linux: { manifest: { assets: [{ path: 'stage/arena-stage.mjs' }] } } });
  assert.throws(() => verifyDepots({ depots: listed.dirs, config }), /linux depot contains the Stage.*stage\/arena-stage\.mjs/);

  const web = await makeDepots(t, { mac: { i18n: "export const LOCALE_SCOPE = 'web';\n" } });
  assert.throws(() => verifyDepots({ depots: web.dirs, config }), /mac depot i18n\.mjs must carry LOCALE_SCOPE 'store' \(zh-Hant only, Decision 27\), found web/);
  const missing = await makeDepots(t, { win: { i18n: null } });
  assert.throws(() => verifyDepots({ depots: missing.dirs, config }), /win depot i18n\.mjs must carry LOCALE_SCOPE 'store'.*found none/);
});

test('writeSteamVdfs writes app_build.vdf + 3 depot VDFs and summaryMarkdown reports non-secret release facts', async t => {
  const { root, dirs } = await makeDepots(t);
  const verification = verifyDepots({ depots: dirs, config, expectedVersion: '0.5.1' });
  const ids = resolveSteamIds({}, { upload: false, config });
  const vdfOut = path.join(root, 'vdfs');
  const generated = writeSteamVdfs({
    outDir: vdfOut,
    depotDirs: dirs,
    ids,
    version: '0.5.1',
    number: 9,
    commit: verification.gitCommit,
    branch: 'staging',
    upload: false,
    config,
  });
  assert.equal(generated.written.length, 4);
  const appVdf = await readFile(generated.appVdfPath, 'utf8');
  assert.match(appVdf, /"1001" "depot_build_win\.vdf"/);
  assert.match(appVdf, /"1002" "depot_build_mac\.vdf"/);
  assert.match(appVdf, /"1003" "depot_build_linux\.vdf"/);

  const md = summaryMarkdown({
    upload: false,
    signMac: false,
    version: '0.5.1',
    number: 9,
    branch: 'staging',
    ids,
    verification,
  });
  for (const part of ['Steam · dry run', '0.5.1', 'placeholder dry-run IDs', 'unsigned (dry run)', 'b'.repeat(64)]) {
    assert.ok(md.includes(part), part);
  }
});
