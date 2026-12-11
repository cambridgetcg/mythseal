// Store builds (native, which Steam also packs, ios and android) under the owner's decisions of
// 2026-12-09 (docs/GAME-DESIGN-V070.md §12):
// - Decision 1 (a): the Stage stays on the web by URL only. No store build ships stage.html or
//   anything under stage/, nothing it ships links to or loads them, and the release guards
//   (Android doctor and AAB guard, Steam depot check, mobile job summary, desktop shell) refuse
//   an artifact that carries them. The web build keeps the Stage exactly as before.
// - Decision 27 (b): store builds show 繁體中文 only, with no language switch, whatever a saved
//   preference says; the web keeps English and 简体中文, labelled as a preview.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, mkdir, readdir, readFile, lstat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  build, BUILD_TARGETS, STORE_TARGETS, PUBLIC_FILES, STORE_EXCLUDED, STORE_EXCLUDED_PREFIXES, STORE_EDITS,
  STAGE_REFERENCE_RE, isStoreExcluded, localeScopeOf, localReferences,
} from '../tools/build.mjs';
import { checkBundleEntries } from '../tools/android-aab-guard.mjs';
import { checkStoreDist } from '../tools/android-release-doctor.mjs';
import { summaryMarkdown as mobileSummary } from '../tools/mobile-release.mjs';
import { LOCAL_PACK_DIRS, STAGE_PACK_FILTER, loadSteamConfig, packFilterSkipsStage, runDoctor as runSteamDoctor } from '../tools/steam-release.mjs';

const repository = new URL('../', import.meta.url);
const STAGE_FILES = PUBLIC_FILES.filter(isStoreExcluded);
const ONLINE = { apiOrigin: 'https://mythseal.com', releaseGuard: true };
const optionsFor = target => (target === 'ios' || target === 'android' ? { target, ...ONLINE } : { target });

async function outputFiles(root) {
  const entries = await readdir(join(root, 'dist'), { recursive: true });
  const files = await Promise.all(entries.map(async path => (await lstat(join(root, 'dist', path))).isFile() ? path : null));
  return files.filter(Boolean).sort();
}

/** The repository's real pages, modules, styles and data; images are stand-ins. */
async function realRoot(t) {
  const root = await mkdtemp(join(tmpdir(), 'mythseal-store-real-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const path of [...PUBLIC_FILES, 'account-native-transport.mjs', 'package.json', 'hosting/_headers', 'hosting/robots.txt']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), /\.(?:mjs|css|html|json|txt)$|_headers$/.test(path) ? await readFile(new URL(path, repository)) : `asset ${path}`);
  }
  return root;
}

const APP = "import { createAccountController as createAccountClient } from './account-client.mjs';\nimport { accountMarkup, accountButtonMarkup } from './account-ui.mjs';\nimport { createOfflineAccount } from './account-offline.mjs';\nconst loadTradingPost=()=>import('./trading-post-ui.mjs');\n";
const INDEX = '<!doctype html>\n<head>\n  <link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="account.css">\n</head>\n<script type="module" src="bootstrap.mjs"></script>\n';
const PRIVACY = '<!doctype html>\n<head>\n  <title>Privacy</title>\n</head>\n';
const OFFLINE = "export function createOfflineAccount() { return {}; }\nexport const createAccountController = () => createOfflineAccount();\nexport const accountMarkup = () => '';\nexport const accountButtonMarkup = () => '';\n";
const HEADERS = "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'\n";
const I18N = "export const LOCALE_SCOPE = 'web';\n";

/** Stand-in text for every file, so a single line can be made to point at the Stage. */
async function fixtureRoot(t, text = {}) {
  const root = await mkdtemp(join(tmpdir(), 'mythseal-store-fixture-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const contents = { 'app.mjs': APP, 'index.html': INDEX, 'privacy.html': PRIVACY, 'account-offline.mjs': OFFLINE, 'i18n.mjs': I18N, 'hosting/_headers': HEADERS, ...text };
  for (const path of [...PUBLIC_FILES, 'account-native-transport.mjs', 'package.json', 'hosting/_headers', 'hosting/robots.txt']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), path === 'package.json' ? '{"version":"0.7.0"}' : contents[path] ?? `fixture ${path}`);
  }
  return root;
}

test('store targets are native, ios and android; the Stage is left out by name and by stage/ prefix', () => {
  assert.deepEqual([...STORE_TARGETS], ['native', 'ios', 'android']);
  assert.deepEqual(BUILD_TARGETS.filter(target => !STORE_TARGETS.includes(target)), ['web'], 'only the web is not a store build');
  assert.deepEqual([...STORE_EXCLUDED], ['stage.html']);
  assert.deepEqual([...STORE_EXCLUDED_PREFIXES], ['stage/']);
  for (const path of ['stage.html', 'stage/stage.css', 'stage/vendor/pixi.min.mjs', 'stage/art/card-depth/new-later.webp', 'Stage.html', 'STAGE/x.mjs']) {
    assert.equal(isStoreExcluded(path), true, path);
  }
  for (const path of ['sanctuary-stage.mjs', 'battle-stage.css', 'map-stage.mjs', 'pack-stage.css', 'assets/stage/x.png', 'stages.html', 'stage', 'index.html']) {
    assert.equal(isStoreExcluded(path), false, path);
  }
  assert.ok(STAGE_FILES.includes('stage.html') && STAGE_FILES.filter(path => path.startsWith('stage/')).length > 20, 'the web allowlist still serves the whole Stage');
});

test('the Stage reference pattern finds links and loads, and leaves look-alike names alone', () => {
  for (const text of [
    '<a href="stage.html">', "location.href = './stage.html';", "import('./stage/arena-stage.mjs')", "import x from '../stage/audio.mjs';",
    'url(stage/art/wx01-foil-pack.webp)', '<a href="/stage">', "go('/stage?realm=1')", '<a href="https://mythseal.com/stage">',
    "fetch('//mythseal.com/stage/')", 'stage/vendor/pixi.min.mjs', "window.open('/stage#atlas')",
  ]) assert.match(text, STAGE_REFERENCE_RE, text);
  for (const text of [
    "import './sanctuary-stage.mjs';", "<link href=\"battle-stage.css\">", "exact(result, ['runId', 'stage', 'winner']);",
    'data-viewport-id="stage"', 'stage?.(overlay)', '/stages/', 'assets/cards/stage/x.png', 'url(map-stage.css)', 'The Stage page',
    "'/stage-two'", 'backstage/', 'https://example.com/stagecoach',
  ]) assert.doesNotMatch(text, STAGE_REFERENCE_RE, text);
});

test('every real store build ships no Stage file and nothing in it reaches one; the web build keeps the whole Stage', async t => {
  const root = await realRoot(t);
  for (const target of BUILD_TARGETS) {
    const release = await build(root, optionsFor(target));
    const shipped = await outputFiles(root);
    const stage = shipped.filter(isStoreExcluded);
    if (target === 'web') {
      assert.deepEqual(stage, [...STAGE_FILES].sort(), 'web: every Stage file, as before');
      for (const path of ['stage.html', 'stage/arena-stage.mjs', 'i18n.mjs']) {
        assert.equal(await readFile(join(root, 'dist', path), 'utf8'), await readFile(join(root, path), 'utf8'), `web: ${path} byte for byte`);
      }
      continue;
    }
    assert.deepEqual(stage, [], `${target}: no Stage file in dist/`);
    assert.deepEqual(release.assets.map(asset => asset.path).filter(isStoreExcluded), [], `${target}: none in release.json`);
    const set = new Set(shipped);
    // Nothing reachable from any shipped page refers to the Stage, and no shipped text names it.
    const seen = new Set(), queue = shipped.filter(path => path.endsWith('.html'));
    assert.ok(queue.includes('index.html'));
    while (queue.length) {
      const path = queue.shift();
      if (seen.has(path)) continue;
      seen.add(path);
      if (!/\.(?:mjs|css|html)$/.test(path)) continue;
      for (const reference of localReferences(path, await readFile(join(root, 'dist', path), 'utf8'))) {
        assert.equal(isStoreExcluded(reference), false, `${target}: ${path} refers to ${reference}`);
        if (set.has(reference)) queue.push(reference);
      }
    }
    for (const path of shipped.filter(path => /\.(?:mjs|html|css|json)$/.test(path))) {
      assert.doesNotMatch(await readFile(join(root, 'dist', path), 'utf8'), STAGE_REFERENCE_RE, `${target}: ${path} names the Stage`);
    }
    assert.equal(localeScopeOf(await readFile(join(root, 'dist/i18n.mjs'), 'utf8')), 'store', `${target}: zh-Hant only`);
  }
});

test('a store build stops, writing nothing, when anything it ships links to or loads the Stage; the web builds it', async t => {
  for (const [path, text, why] of [
    ['index.html', `${INDEX}<a href="stage.html">弈境</a>\n`, /index\.html still refers to stage\.html/],
    ['bootstrap.mjs', "await import('./stage/arena-stage.mjs');\n", /bootstrap\.mjs still refers to stage\/arena-stage\.mjs/],
    ['styles.css', '.pouch{background:url(stage/art/wx01-foil-pack.webp)}\n', /styles\.css still refers to stage\/art\/wx01-foil-pack\.webp/],
    ['navigation-ui.mjs', "export const go = () => { location.href = './stage.html'; };\n", /navigation-ui\.mjs:1 links to the Stage/],
    ['app.mjs', `${APP}const DOOR = '/stage';\n`, /app\.mjs:5 links to the Stage/],
    ['privacy.html', `${PRIVACY}<a href="https://mythseal.com/stage">弈境</a>\n`, /privacy\.html:\d+ links to the Stage/],
  ]) {
    const root = await fixtureRoot(t, { [path]: text });
    for (const target of STORE_TARGETS) {
      await assert.rejects(build(root, optionsFor(target)), why, `${target}: ${path}`);
      await assert.rejects(lstat(join(root, 'dist')), { code: 'ENOENT' }, `${target}: nothing written`);
    }
    const release = await build(root);
    assert.ok(release.assets.some(asset => asset.path === 'stage.html'), `web: ${path} builds with the Stage`);
  }
});

test('a store build stops when i18n.mjs does not carry the one LOCALE_SCOPE line it switches', async t => {
  assert.deepEqual(STORE_EDITS['i18n.mjs'], [["export const LOCALE_SCOPE = 'web';", "export const LOCALE_SCOPE = 'store';"]]);
  const source = readFileSync(new URL('i18n.mjs', repository), 'utf8');
  assert.equal(source.split(STORE_EDITS['i18n.mjs'][0][0]).length - 1, 1, 'the real i18n.mjs has the line exactly once');
  assert.equal(localeScopeOf(source), 'web');
  for (const [text, count] of [['export const LOCALE_SCOPE = "web";\n', 0], [I18N + I18N, 2]]) {
    const root = await fixtureRoot(t, { 'i18n.mjs': text });
    for (const target of STORE_TARGETS) {
      await assert.rejects(build(root, optionsFor(target)), new RegExp(`${target} build: expected exactly one .*LOCALE_SCOPE.* in i18n\\.mjs, found ${count}`));
    }
    await assert.rejects(lstat(join(root, 'dist')), { code: 'ENOENT' });
    await build(root);
  }
});

test('the shipped i18n.mjs: store builds show 繁體中文 only, saved preference or not; the web labels English and 简体 as a preview', async t => {
  const root = await realRoot(t);
  const docFor = () => ({ documentElement: { lang: '', dataset: {} }, title: '' });
  for (const target of BUILD_TARGETS) {
    await build(root, optionsFor(target));
    const i18n = await import(`${pathToFileURL(join(root, 'dist/i18n.mjs')).href}?target=${target}`);
    const memory = new Map([[i18n.LOCALE_KEY, 'en']]);
    const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
    const doc = docFor();
    if (target === 'web') {
      assert.equal(i18n.LOCALE_SCOPE, 'web');
      assert.deepEqual(i18n.LOCALE_OPTIONS.map(option => option.label), ['繁體中文', 'English (preview)', '简体中文（预览）']);
      assert.equal(i18n.initLocale({ window: { location: { search: '' } }, document: doc, storage }), 'en', 'web: the saved choice stands');
      i18n.setActiveLocale('zh-Hant', { persist: false });
      const picker = i18n.localePickerMarkup();
      assert.match(picker, /id="experience-locale"/);
      assert.match(picker, />English \(preview\)</);
      assert.match(picker, />简体中文（预览）</);
      continue;
    }
    assert.equal(i18n.LOCALE_SCOPE, 'store', target);
    assert.deepEqual(i18n.LOCALE_OPTIONS.map(option => option.id), ['zh-Hant'], `${target}: one option`);
    assert.equal(i18n.localePickerMarkup(), '', `${target}: no language switch in 聲息與節奏`);
    assert.equal(i18n.initLocale({ window: { location: { search: '?locale=zh-Hans' } }, document: doc, storage }), 'zh-Hant', `${target}: a saved English choice and ?locale= are ignored`);
    assert.equal(doc.documentElement.lang, 'zh-Hant');
    assert.equal(i18n.setActiveLocale('en', { storage, document: doc }), 'zh-Hant', `${target}: no setter changes it`);
    assert.equal(i18n.getActiveLocale(), 'zh-Hant');
    assert.equal(i18n.t('dock.home'), '洞府');
    assert.equal(memory.get(i18n.LOCALE_KEY), 'en', `${target}: the saved preference is left untouched`);
  }
});

test('the Android doctor holds a store dist/ to no Stage and zh-Hant only, and only notes a web dist/', async t => {
  const root = await realRoot(t);
  await build(root, { target: 'native' });
  const dist = join(root, 'dist');
  assert.deepEqual(checkStoreDist(dist), { checked: true, leaks: [], storeProblems: [], note: '' });

  await mkdir(join(dist, 'stage/vendor'), { recursive: true });
  await writeFile(join(dist, 'stage/vendor/pixi.min.mjs'), 'export {};');
  await writeFile(join(dist, 'stage.html'), '<!doctype html>');
  const leaked = checkStoreDist(dist);
  assert.equal(leaked.storeProblems.length, 1);
  assert.match(leaked.storeProblems[0], /Stage files in store dist\/ \(web only, Decision 1\): .*stage\.html/);
  assert.match(leaked.storeProblems[0], /stage\/vendor\/pixi\.min\.mjs/);

  await rm(join(dist, 'release.json'));
  assert.equal(checkStoreDist(dist).storeProblems.length, 1, 'an unreadable release.json is held to the store rules');

  await build(root, { target: 'native' });
  await writeFile(join(dist, 'trading-post-ui.mjs'), 'export {};');
  const tpLeaked = checkStoreDist(dist);
  assert.equal(tpLeaked.storeProblems.length, 1);
  assert.match(tpLeaked.storeProblems[0], /Trading Post files in store dist\/.*trading-post-ui\.mjs/);

  await build(root, { target: 'native' });
  const i18n = await readFile(join(dist, 'i18n.mjs'), 'utf8');
  await writeFile(join(dist, 'i18n.mjs'), i18n.replace("LOCALE_SCOPE = 'store'", "LOCALE_SCOPE = 'web'"));
  assert.match(checkStoreDist(dist).storeProblems[0], /i18n\.mjs must carry LOCALE_SCOPE 'store'.*found web/);

  await build(root);
  const web = checkStoreDist(dist);
  assert.deepEqual(web.storeProblems, [], 'the web build serves the Stage by design');
  assert.match(web.note, /web build/);
  assert.deepEqual(checkStoreDist(join(root, 'missing')), { checked: false, leaks: [], storeProblems: [], note: '' });
});

test('the Steam doctor holds a native dist/ and a local pack to no Stage and 繁體中文 only, and the packing filter to skipping the Stage', async t => {
  const root = await realRoot(t);
  for (const path of ['steam/steam.config.json', 'desktop/electron-builder.json']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), await readFile(new URL(path, repository)));
  }
  const doctor = id => runSteamDoctor(root).find(check => check.id === id);
  const dist = join(root, 'dist');

  await build(root, { target: 'native' });
  assert.equal(doctor('web.native-bundle').status, 'READY');
  assert.match(doctor('web.native-bundle').detail, /native bundle .*no Stage, 繁體中文 only/);
  assert.equal(doctor('desktop.stage-filter').status, 'READY', 'the real electron-builder.json skips the Stage');
  assert.equal(doctor('desktop.packed-web').status, 'UNKNOWN', 'nothing packed yet');

  await mkdir(join(dist, 'Stage'), { recursive: true });
  await writeFile(join(dist, 'Stage/arena-stage.mjs'), 'export {};');
  await writeFile(join(dist, 'stage.html'), '<!doctype html>');
  const leaked = doctor('web.native-bundle');
  assert.equal(leaked.status, 'BLOCKED', 'a native dist/ that carries the Stage is not READY');
  assert.match(leaked.detail, /^dist\/ contains the Stage, which store builds leave out \(web only, Decision 1\): /);
  assert.match(leaked.detail, /\bStage\b.*stage\.html|stage\.html.*\bStage\b/, 'any letter case');

  await build(root, { target: 'native' });
  await writeFile(join(dist, 'trading-post-ui.mjs'), 'export {};');
  const tpLeaked = checkStoreDist(dist);
  assert.equal(tpLeaked.storeProblems.length, 1);
  assert.match(tpLeaked.storeProblems[0], /Trading Post files in store dist\/.*trading-post-ui\.mjs/);

  await build(root, { target: 'native' });
  const i18n = await readFile(join(dist, 'i18n.mjs'), 'utf8');
  await writeFile(join(dist, 'i18n.mjs'), i18n.replace("LOCALE_SCOPE = 'store'", "LOCALE_SCOPE = 'web'"));
  assert.equal(doctor('web.native-bundle').status, 'BLOCKED');
  assert.match(doctor('web.native-bundle').detail, /^dist\/ i18n\.mjs must carry LOCALE_SCOPE 'store' \(zh-Hant only, Decision 27\), found web\.$/);

  await build(root);
  assert.equal(doctor('web.native-bundle').status, 'BLOCKED');
  assert.match(doctor('web.native-bundle').detail, /is a web bundle, not native/);

  // A local pack: the native bundle where electron-builder leaves each OS's unpacked depot.
  await build(root, { target: 'native' });
  const config = loadSteamConfig(root);
  const webRootOf = key => join(root, LOCAL_PACK_DIRS[key], config.depots[key].webRoot);
  for (const key of ['mac', 'linux']) await cp(dist, webRootOf(key), { recursive: true });
  assert.equal(doctor('desktop.packed-web').status, 'READY');
  assert.match(doctor('desktop.packed-web').detail, /^build\/desktop\/mac-universal, build\/desktop\/linux-unpacked: no Stage, 繁體中文 only\.$/);
  await mkdir(join(webRootOf('linux'), 'stage/vendor'), { recursive: true });
  await writeFile(join(webRootOf('linux'), 'stage/vendor/pixi.min.mjs'), 'export {};');
  await writeFile(join(webRootOf('mac'), 'i18n.mjs'), "export const LOCALE_SCOPE = 'web';\n");
  const packed = doctor('desktop.packed-web');
  assert.equal(packed.status, 'BLOCKED');
  assert.match(packed.detail, /build\/desktop\/mac-universal i18n\.mjs must carry LOCALE_SCOPE 'store'.*found web/);
  assert.match(packed.detail, /build\/desktop\/linux-unpacked contains the Stage, which store builds leave out \(web only, Decision 1\): stage/);

  // The packing filter: every Stage exclusion, after the last inclusion.
  assert.deepEqual([...STAGE_PACK_FILTER], ['!stage.html', '!stage/**']);
  for (const filter of [['**/*', '!stage.html', '!stage/**'], ['!stage.html', '!stage/**'], ['**/*', '!stage/**', '!stage.html', '!**/*.map']]) {
    assert.equal(packFilterSkipsStage(filter), true, JSON.stringify(filter));
  }
  for (const filter of [['**/*'], ['**/*', '!stage.html'], ['!stage.html', '!stage/**', '**/*'], undefined, '**/*']) {
    assert.equal(packFilterSkipsStage(filter), false, JSON.stringify(filter));
  }
  const builderPath = join(root, 'desktop/electron-builder.json');
  const builder = JSON.parse(await readFile(builderPath, 'utf8'));
  builder.extraResources.find(resource => resource.to === 'app-web').filter = ['**/*'];
  await writeFile(builderPath, JSON.stringify(builder));
  assert.equal(doctor('desktop.stage-filter').status, 'BLOCKED', 'a filter that would pack the Stage from a web dist/');
});

test('the AAB guard refuses a bundle that carries the Stage or a web-scope i18n.mjs, in either mode', async t => {
  const root = await realRoot(t);
  for (const [target, mode] of [['native', 'offline'], ['android', 'online']]) {
    const release = await build(root, optionsFor(target));
    const i18nText = await readFile(join(root, 'dist/i18n.mjs'), 'utf8');
    const entries = [
      { size: 120, name: 'BundleConfig.pb' },
      { size: 6400, name: 'base/manifest/AndroidManifest.xml' },
      { size: 5000, name: 'base/dex/classes.dex' },
      ...(await outputFiles(root)).map(path => ({ size: 1, name: `base/assets/public/${path}` })),
    ];
    const releaseJson = { ...release };
    assert.deepEqual(checkBundleEntries({ entries, releaseJson, expectSigned: false, mode, i18nText }).problems, [], `${target}: the real bundle passes`);

    const withStage = [...entries, { size: 1, name: 'base/assets/public/stage.html' }, { size: 1, name: 'base/assets/public/stage/arena-stage.mjs' }];
    const stageProblems = checkBundleEntries({ entries: withStage, releaseJson, expectSigned: false, mode, i18nText }).problems;
    assert.equal(stageProblems.length, 1);
    assert.match(stageProblems[0], /Stage files present in store AAB \(web only, Decision 1\): base\/assets\/public\/stage\.html, base\/assets\/public\/stage\/arena-stage\.mjs/);

    const withTp = [...entries, { size: 1, name: 'base/assets/public/trading-post-ui.mjs' }];
    const tpProblems = checkBundleEntries({ entries: withTp, releaseJson, expectSigned: false, mode, i18nText }).problems;
    assert.equal(tpProblems.length, 1);
    assert.match(tpProblems[0], /Trading Post files present in store AAB.*base\/assets\/public\/trading-post-ui\.mjs/);

    const webScope = i18nText.replace("LOCALE_SCOPE = 'store'", "LOCALE_SCOPE = 'web'");
    assert.match(checkBundleEntries({ entries, releaseJson, expectSigned: false, mode, i18nText: webScope }).problems[0], /i18n\.mjs must carry LOCALE_SCOPE 'store'.*found web/);
    assert.match(checkBundleEntries({ entries, releaseJson, expectSigned: false, mode, i18nText: null }).problems[0], /Missing or unreadable base\/assets\/public\/i18n\.mjs/);
  }
});

test('the mobile job summary refuses a release.json that lists Stage files', () => {
  const release = { target: 'native', gitCommit: 'b'.repeat(40), assetsManifestSHA256: 'a'.repeat(64), assets: [{ path: 'index.html' }, { path: 'i18n.mjs' }] };
  assert.match(mobileSummary({ platform: 'ios', upload: false, version: '0.7.0', number: 1, release }), /### iOS · dry run/);
  for (const path of ['stage.html', 'stage/vendor/pixi.min.mjs']) {
    assert.throws(
      () => mobileSummary({ platform: 'android', upload: false, version: '0.7.0', number: 1, release: { ...release, assets: [...release.assets, { path }] } }),
      new RegExp(`lists Stage files, which store builds leave out \\(web only, Decision 1\\): ${path.replace(/[./]/g, '\\$&')}`),
    );
  }
});
