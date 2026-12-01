/** Real end-to-end Electron desktop smoke test (`npm run test:desktop`).
 *
 * Proves two launches of the actual Electron binary against the native offline bundle:
 *   1. Fresh launch: secure `mythseal://app` origin, Web Locks, `window.MythsealDesktop` bridge,
 *      no 旅程閣 / account button, 旅程存檔 panel with desktop copy, zero external network requests,
 *      zero console errors, and durable `mythseal/journey.v5.json` mirror written to disk.
 *   2. Steam Auto-Cloud / fresh-machine restore: wipes Electron's Chromium `userData`
 *      (localStorage + IndexedDB) while preserving `MYTHSEAL_SAVE_DIR`, relaunches Electron, and
 *      verifies the exact mirrored journey restores cleanly through D2's strict restore. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));

function resolveElectronCommand({ appBinary }) {
  if (appBinary) return { command: path.resolve(appBinary), args: [] };
  const bin = process.platform === 'win32'
    ? path.resolve(root, 'desktop/node_modules/.bin/electron.cmd')
    : path.resolve(root, 'desktop/node_modules/.bin/electron');
  if (!existsSync(bin)) {
    throw new Error(`Electron binary not found at ${bin}. Run: npm --prefix desktop ci`);
  }
  return { command: bin, args: [path.resolve(root, 'desktop')] };
}

async function runLaunch({ command, args, bundleDir, userDataDir, saveDir, outFile }) {
  const env = {
    ...process.env,
    MYTHSEAL_SMOKE_OUT: outFile,
    MYTHSEAL_USER_DATA_DIR: userDataDir,
    MYTHSEAL_SAVE_DIR: saveDir,
    ...(bundleDir ? { MYTHSEAL_BUNDLE_DIR: bundleDir } : {}),
  };
  await execFileAsync(command, args, { env, timeout: 45000 });
  return JSON.parse(await readFile(outFile, 'utf8'));
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { app: { type: 'string' }, bundle: { type: 'string' } },
    strict: true,
  });

  const { command, args } = resolveElectronCommand({ appBinary: values.app });
  const bundleDir = values.bundle ? path.resolve(values.bundle) : (values.app ? null : path.resolve(root, 'dist'));
  if (bundleDir && !existsSync(path.join(bundleDir, 'release.json'))) {
    throw new Error(`Missing ${path.join(bundleDir, 'release.json')}. Run: npm run build:native`);
  }

  const scratch = await mkdtemp(path.join(tmpdir(), 'mythseal-desktop-smoke-'));
  try {
    const saveDir = path.join(scratch, 'steam-autocloud-saves');
    const userData1 = path.join(scratch, 'userdata-launch-1');
    const userData2 = path.join(scratch, 'userdata-launch-2');
    const out1 = path.join(scratch, 'launch-1.json');
    const out2 = path.join(scratch, 'launch-2.json');

    // Launch 1: fresh boot writes the v5 journey and mirrors it into saveDir/mythseal/journey.v5.json.
    const first = await runLaunch({ command, args, bundleDir, userDataDir: userData1, saveDir, outFile: out1 });
    assert.equal(first.ok, true, `Launch 1 failed: ${JSON.stringify(first, null, 2)}`);
    assert.equal(first.mirrorWritten, true, 'Launch 1 wrote durable mirror');
    assert.equal(first.pageState.origin, 'mythseal://app');
    assert.equal(first.pageState.isSecureContext, true);
    assert.equal(first.pageState.hasLocks, true);
    assert.equal(first.pageState.hasDesktopBridge, true);
    assert.equal(first.pageState.hasSaveButton, true);
    assert.equal(first.pageState.hasAccountButton, false);
    assert.equal(first.pageState.panelHasSavesTitle, true);
    assert.equal(first.pageState.panelHasDesktopCopy, true);
    assert.equal(first.pageState.panelMentionsCloud, false);
    assert.deepEqual(first.blockedUrls, []);
    assert.deepEqual(first.consoleErrors, []);

    const mirrorPath = path.join(saveDir, 'mythseal', 'journey.v5.json');
    const mirroredBefore = JSON.parse(await readFile(mirrorPath, 'utf8'));
    assert.equal(mirroredBefore.version, 5);

    // Launch 2: empty Chromium userData (simulating Steam Deck / second PC with Steam Auto-Cloud
    // having synced journey.v5.json) must restore cleanly via D2's strict restoreFromMirror.
    const second = await runLaunch({ command, args, bundleDir, userDataDir: userData2, saveDir, outFile: out2 });
    assert.equal(second.ok, true, `Launch 2 (restore) failed: ${JSON.stringify(second, null, 2)}`);
    assert.equal(second.pageState.profileVersion, 5);
    assert.equal(second.pageState.profileCoins, mirroredBefore.coins);
    assert.deepEqual(second.blockedUrls, []);
    assert.deepEqual(second.consoleErrors, []);

    const mirroredAfter = JSON.parse(await readFile(mirrorPath, 'utf8'));
    assert.equal(mirroredAfter.version, 5);
    assert.equal(mirroredAfter.coins, mirroredBefore.coins);

    console.log(`Desktop Electron smoke passed (2 launches, origin=${first.pageState.origin}, manifest=${first.release.assetsManifestSHA256.slice(0, 12)}, mirror restored).`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

await main();
