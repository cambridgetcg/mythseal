/** Unit tests for the Steam desktop bridge (native-shell.mjs), save UI copy, Steam Auto-Cloud
 * path resolver (desktop/src/save-paths.mjs), jailed Filesystem store (desktop/src/save-store.mjs)
 * and offline mythseal://app protocol policy (desktop/src/protocol.mjs). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  createDurableMirror,
  desktopBridge,
  isNativeShell,
  nativePlugins,
  nativeShellKind,
  saveFile,
  SaveCancelled,
  MIRROR_PATH,
} from '../native-shell.mjs';
import { exportJourney } from '../platform.mjs';
import { savePanelMarkup, saveStatusMarkup, SAVE_PANEL_NAME } from '../save-ui.mjs';
import { createProfile } from '../progression.mjs';
import { resolveJailedPath, resolveSaveRoot, sanitizeExportFilename, STEAM_AUTOCLOUD_ROOTS } from '../desktop/src/save-paths.mjs';
import { createDesktopSaveStore } from '../desktop/src/save-store.mjs';
import { DESKTOP_CSP, isAllowedRequestUrl, isStagePath, mimeTypeFor, resolveBundleAsset, STAGE_FILES, STAGE_PREFIXES } from '../desktop/src/protocol.mjs';
import { STORE_EXCLUDED, STORE_EXCLUDED_PREFIXES, isStoreExcluded } from '../tools/build.mjs';

function makeDesktopScope({ saveMode = 'ok', store } = {}) {
  const calls = [];
  const Filesystem = store ?? {
    async writeFile(opts) { calls.push(['writeFile', opts]); return { uri: `file:///save/${opts.path}` }; },
    async readFile(opts) { calls.push(['readFile', opts]); return { data: '' }; },
    async rename(opts) { calls.push(['rename', opts]); return {}; },
    async readdir(opts) { calls.push(['readdir', opts]); return { files: [] }; },
  };
  const scope = {
    MythsealDesktop: {
      isNativePlatform: () => true,
      platform: 'darwin',
      async saveFile(opts) {
        calls.push(['saveFile', opts]);
        if (saveMode === 'cancel') return { cancelled: true };
        if (saveMode === 'fail') throw new Error('disk write failed');
        return { cancelled: false };
      },
      Filesystem,
    },
  };
  return { scope, calls };
}

test('nativeShellKind distinguishes Capacitor, Steam desktop and plain web', () => {
  assert.equal(nativeShellKind({}), null);
  assert.equal(nativeShellKind({ Capacitor: { isNativePlatform: () => true } }), 'capacitor');
  assert.equal(nativeShellKind({ MythsealDesktop: { isNativePlatform: () => true } }), 'desktop');
  assert.equal(nativeShellKind({ MythsealDesktop: { isNativePlatform: () => false } }), null);
  assert.equal(nativeShellKind({ MythsealDesktop: { isNativePlatform() { throw new Error('broken'); } } }), null);
  assert.equal(isNativeShell({ MythsealDesktop: { isNativePlatform: () => true } }), true);
  assert.equal(nativePlugins({ MythsealDesktop: { isNativePlatform: () => true } }), null, 'desktop is not Capacitor');
  assert.ok(desktopBridge({ MythsealDesktop: { isNativePlatform: () => true } }));
  assert.equal(desktopBridge({ Capacitor: { isNativePlatform: () => true } }), null);
});

test('desktop saveFile routes through OS Save dialog, handles cancel and errors', async () => {
  const { scope, calls } = makeDesktopScope();
  const profile = createProfile({ now: '2026-12-01T12:00:00.000Z' });
  const result = await exportJourney(profile, { scope, now: new Date('2026-12-01T12:00:00.000Z') });
  assert.equal(result.via, 'dialog');
  assert.equal(result.importable, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'saveFile');
  assert.equal(calls[0][1].name, result.filename);

  await assert.rejects(
    saveFile({ name: 'a.json', text: '{}' }, { scope: makeDesktopScope({ saveMode: 'cancel' }).scope }),
    error => error instanceof SaveCancelled && error.code === 'cancelled',
  );
  await assert.rejects(
    saveFile({ name: 'a.json', text: '{}' }, { scope: makeDesktopScope({ saveMode: 'fail' }).scope }),
    /disk write failed/,
  );
  await assert.rejects(
    saveFile({ name: 'a.json', text: '{}' }, { scope: { MythsealDesktop: { isNativePlatform: () => true } } }),
    /未能匯出檔案/,
  );
});

test('desktop save-ui copy describes local desktop folder without mentioning cloud or mobile share sheet', () => {
  const at = '2026-12-01T12:34:56.789Z';
  const panel = savePanelMarkup({
    status: { lastExport: { at }, lastBackup: null, persistence: null },
    mirror: { state: 'saved', at },
    setAside: [{ name: 'journey.v5.refused-20261201T123456789Z.json', at }],
    desktop: true,
  });
  assert.ok(panel.includes(`<h2>${SAVE_PANEL_NAME}</h2>`));
  assert.ok(panel.includes('已透過存檔視窗匯出'));
  assert.ok(panel.includes('本機存檔資料夾'));
  assert.ok(panel.includes('Steam Deck'));
  assert.doesNotMatch(panel, /雲端|旅程閣|分享選單|換手機|「檔案」App/);
  assert.match(saveStatusMarkup({ lastExport: { at } }, { native: true, desktop: true }), /已透過存檔視窗匯出/);
});

test('Steam Auto-Cloud save roots match WinAppDataRoaming, MacAppSupport and LinuxXdgDataHome', () => {
  assert.equal(
    resolveSaveRoot({ platform: 'win32', env: { APPDATA: 'C:\\Users\\Player\\AppData\\Roaming' }, homeDir: 'C:\\Users\\Player' }),
    'C:\\Users\\Player\\AppData\\Roaming\\Mythseal\\saves',
  );
  assert.equal(
    resolveSaveRoot({ platform: 'darwin', env: {}, homeDir: '/Users/player' }),
    '/Users/player/Library/Application Support/Mythseal/saves',
  );
  assert.equal(
    resolveSaveRoot({ platform: 'linux', env: {}, homeDir: '/home/deck' }),
    '/home/deck/.local/share/Mythseal/saves',
  );
  assert.equal(
    resolveSaveRoot({ platform: 'linux', env: { XDG_DATA_HOME: '/custom/share' }, homeDir: '/home/deck' }),
    '/custom/share/Mythseal/saves',
  );
  assert.equal(
    resolveSaveRoot({ platform: 'linux', env: { MYTHSEAL_SAVE_DIR: '/tmp/mythseal-test-saves' }, homeDir: '/home/deck' }),
    '/tmp/mythseal-test-saves',
  );
  assert.equal(STEAM_AUTOCLOUD_ROOTS.win32.root, 'WinAppDataRoaming');
  assert.equal(STEAM_AUTOCLOUD_ROOTS.darwin.root, 'MacAppSupport');
  assert.equal(STEAM_AUTOCLOUD_ROOTS.linux.root, 'LinuxXdgDataHome');
});

test('resolveJailedPath and sanitizeExportFilename reject traversal and unsafe characters', () => {
  const root = '/tmp/mythseal-jail';
  assert.equal(resolveJailedPath(root, 'mythseal/journey.v5.json'), path.resolve(root, 'mythseal', 'journey.v5.json'));
  assert.equal(resolveJailedPath(root, '', { allowEmpty: true }), path.resolve(root));
  for (const bad of ['', '../escape.json', 'mythseal/../../etc/passwd', '/etc/passwd', 'C:foo', 'a\\b.json', 'a\u0000b.json', './x.json']) {
    assert.throws(() => resolveJailedPath(root, bad), bad);
  }
  assert.equal(sanitizeExportFilename('../evil:name?.json'), 'evil_name_.json');
  assert.equal(sanitizeExportFilename('...'), 'mythseal-journey.json');
});

test('desktop save store backs createDurableMirror atomically and rejects symlinks & non-LIBRARY dirs', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'mythseal-desktop-store-'));
  const outside = await mkdtemp(path.join(tmpdir(), 'mythseal-outside-'));
  t.after(() => Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));

  const store = createDesktopSaveStore({ rootDir: root, maxBytes: 1024 });
  const { scope } = makeDesktopScope({ store });
  const mirror = createDurableMirror({ scope, now: () => new Date('2026-12-01T12:00:00.000Z') });
  assert.ok(mirror, 'createDurableMirror binds to desktop Filesystem');

  await mirror.write('{"version":5,"coins":777}');
  assert.equal(await mirror.read(), '{"version":5,"coins":777}');
  assert.equal(await readFile(path.join(root, MIRROR_PATH), 'utf8'), '{"version":5,"coins":777}');

  const kept = await mirror.setAside('2026-12-01T12:00:00.000Z');
  assert.equal(kept, 'mythseal/journey.v5.refused-20261201T120000000Z.json');
  const copies = await mirror.setAsideCopies();
  assert.equal(copies.length, 1);
  assert.equal(await mirror.readSetAside(copies[0].name), '{"version":5,"coins":777}');

  await assert.rejects(store.writeFile({ path: 'mythseal/a.json', data: 'x', directory: 'CACHE', recursive: true }), /Unsupported directory/);
  await assert.rejects(store.writeFile({ path: 'mythseal/big.json', data: 'x'.repeat(2000), directory: 'LIBRARY', recursive: true }), /maximum allowed size/);
  await assert.rejects(store.writeFile({ path: '../escape.json', data: 'x', directory: 'LIBRARY', recursive: true }), /Invalid path segment/);

  // Symlink inside save root must be refused on both read and write.
  const secretFile = path.join(outside, 'secret.txt');
  await writeFile(secretFile, 'do-not-read');
  await symlink(secretFile, path.join(root, 'mythseal', 'link.json'));
  await assert.rejects(store.readFile({ path: 'mythseal/link.json', directory: 'LIBRARY' }), /Refusing symlink/);
  await assert.rejects(store.writeFile({ path: 'mythseal/link.json', data: 'x', directory: 'LIBRARY' }), /Refusing symlink/);
});

test('mythseal://app protocol policy enforces zero outbound network and symlink-free asset resolution', async t => {
  assert.match(DESKTOP_CSP, /connect-src 'none'/);
  assert.equal(isAllowedRequestUrl('mythseal://app/index.html'), true);
  assert.equal(isAllowedRequestUrl('mythseal://app/assets/mark.svg'), true);
  assert.equal(isAllowedRequestUrl('blob:mythseal://app/1234'), true);
  assert.equal(isAllowedRequestUrl('data:image/png;base64,AAAA'), true);
  assert.equal(isAllowedRequestUrl('devtools://devtools/bundled/inspector.html'), false);
  assert.equal(isAllowedRequestUrl('devtools://devtools/bundled/inspector.html', { allowDevtools: true }), true);
  for (const blocked of ['https://mythseal.com/', 'http://127.0.0.1:8080/', 'wss://example.com/', 'file:///etc/passwd', 'mythseal://evil/index.html', '']) {
    assert.equal(isAllowedRequestUrl(blocked), false, blocked);
  }

  const bundle = await mkdtemp(path.join(tmpdir(), 'mythseal-proto-'));
  const outside = await mkdtemp(path.join(tmpdir(), 'mythseal-proto-out-'));
  t.after(() => Promise.all([rm(bundle, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));

  await mkdir(path.join(bundle, 'assets'), { recursive: true });
  await writeFile(path.join(bundle, 'index.html'), '<!doctype html>');
  await writeFile(path.join(bundle, 'app.mjs'), 'export {};');
  await writeFile(path.join(bundle, '.secret'), 'nope');
  await writeFile(path.join(outside, 'leak.txt'), 'secret');
  await symlink(path.join(outside, 'leak.txt'), path.join(bundle, 'assets', 'leak.txt'));

  const index = await resolveBundleAsset(bundle, 'mythseal://app/');
  assert.equal(index?.filePath, path.join(bundle, 'index.html'));
  assert.equal(index?.mimeType, mimeTypeFor('index.html'));

  const mod = await resolveBundleAsset(bundle, 'mythseal://app/app.mjs?v=1');
  assert.equal(mod?.filePath, path.join(bundle, 'app.mjs'));
  assert.equal(mod?.mimeType, 'text/javascript; charset=utf-8');

  // The Stage is web-only (Decision 1 (a), 2026-12-09): even if its files were in the bundle, the
  // shell serves none of them, in any letter case. Look-alike names still resolve.
  await mkdir(path.join(bundle, 'stage', 'vendor'), { recursive: true });
  await writeFile(path.join(bundle, 'stage.html'), '<!doctype html>');
  await writeFile(path.join(bundle, 'stage', 'vendor', 'pixi.min.mjs'), 'export {};');
  await writeFile(path.join(bundle, 'sanctuary-stage.mjs'), 'export {};');
  for (const stageUrl of ['mythseal://app/stage.html', 'mythseal://app/stage/vendor/pixi.min.mjs', 'mythseal://app/Stage.html', 'mythseal://app//stage.html', 'mythseal://app/%73tage.html']) {
    assert.equal(await resolveBundleAsset(bundle, stageUrl), null, stageUrl);
  }
  assert.equal((await resolveBundleAsset(bundle, 'mythseal://app/sanctuary-stage.mjs'))?.filePath, path.join(bundle, 'sanctuary-stage.mjs'));

  for (const denied of [
    'mythseal://other/index.html',
    'https://app/index.html',
    'mythseal://app/../leak.txt',
    'mythseal://app/%2e%2e/leak.txt',
    'mythseal://app/.secret',
    'mythseal://app/assets/leak.txt',
    'mythseal://app/missing.mjs',
  ]) {
    assert.equal(await resolveBundleAsset(bundle, denied), null, denied);
  }
});

test('the desktop shell mirrors the build\'s Stage rule, and packing skips the Stage even from a web dist/ (Decision 1 (a))', async () => {
  assert.deepEqual([...STAGE_FILES], [...STORE_EXCLUDED], 'protocol.mjs refuses exactly the files the store build leaves out');
  assert.deepEqual([...STAGE_PREFIXES], [...STORE_EXCLUDED_PREFIXES]);
  for (const sample of ['stage.html', 'stage/x.mjs', 'STAGE/y.webp', 'sanctuary-stage.mjs', 'stages.html', 'assets/stage/z.png']) {
    assert.equal(isStagePath(sample), isStoreExcluded(sample), sample);
  }
  const builder = JSON.parse(await readFile(new URL('../desktop/electron-builder.json', import.meta.url), 'utf8'));
  const web = builder.extraResources.find(resource => resource.to === 'app-web');
  assert.equal(web.from, '../dist');
  assert.deepEqual(web.filter, ['**/*', '!stage.html', '!stage/**']);
});
