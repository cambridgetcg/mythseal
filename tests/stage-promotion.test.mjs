// Guards for /stage.html and stage/* as a public sibling route on the web (Cloudflare) with a
// 0 B index.html first-screen delta and strict CSP compliance. Store builds (native, which Steam
// also packs, ios and android) leave the Stage out: the owner's Decision 1 (a) of 2026-12-09 keeps
// it on the web by URL only (tests/store-builds.test.mjs holds the store side).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, PUBLIC_FILES, STORE_TARGETS, isStoreExcluded, localReferences } from '../tools/build.mjs';

const repository = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, repository), 'utf8');
const PREVIEW_FILES = JSON.parse(read('hosting/preview-assets.json'));

const REQUIRED_STAGE_ASSETS = [
  'stage.html',
  'stage/stage.css',
  'stage/vendor/pixi.min.mjs',
  'stage/vendor/pixi-unsafe-eval.mjs',
  'stage/audio.mjs',
  'stage/palettes.mjs',
  'stage/textures.mjs',
  'stage/vfx.mjs',
  'stage/card-entity.mjs',
  'stage/pack-scene.mjs',
  'stage/map-scene.mjs',
  'stage/arena-stage.mjs',
  'stage/art/chronicler-lantern.webp',
  'stage/art/chronicler-piying.webp',
  'stage/art/chronicler-crane.webp',
  'stage/art/wx01-foil-pack.webp',
  'stage/art/normals/shanhai-normal.webp',
  'stage/art/normals/westward-normal.webp',
  'stage/art/normals/investiture-normal.webp',
  'stage/art/normals/white-snake-normal.webp',
  'stage/art/card-depth/wukong-alt.webp',
  'stage/art/card-depth/wukong-ink.webp',
  'stage/art/card-depth/wukong-treasure.webp',
];

test('stage.html and all stage/* runtime assets are publicly allowlisted and removed from preview-assets.json', () => {
  for (const path of REQUIRED_STAGE_ASSETS) {
    assert.ok(PUBLIC_FILES.includes(path), `${path} must be in hosting/public-assets.json`);
    assert.equal(PREVIEW_FILES.includes(path), false, `${path} must not remain in hosting/preview-assets.json`);
    assert.ok(existsSync(new URL(path, repository)), `${path} exists on disk`);
  }
  const leakedPreviewStage = PREVIEW_FILES.filter((path) => path === 'stage.html' || path.startsWith('stage/'));
  assert.deepEqual(leakedPreviewStage, [], 'no stage/* entries duplicated in preview-assets.json');
});

test('promoting stage.html adds 0 B to index.html first-screen static closure', () => {
  const seen = new Set();
  const queue = ['index.html'];
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    if (!/\.(?:mjs|css|html)$/.test(path)) continue;
    for (const ref of localReferences(path, read(path))) {
      if (PUBLIC_FILES.includes(ref) && !seen.has(ref)) queue.push(ref);
    }
  }
  const stageInIndex = [...seen].filter((path) => path === 'stage.html' || path.startsWith('stage/'));
  assert.deepEqual(stageInIndex, [], 'index.html must not statically pull stage.html or stage/*');
});

test('stage.html satisfies Capacitor navigation, iOS safe-area, and §7.2 CSP meta injection invariants', () => {
  const html = read('stage.html');
  assert.match(html, /viewport-fit=cover/, 'viewport-fit=cover enabled for iOS notch/Dynamic Island');
  assert.equal((html.match(/<head>\r?\n/g) || []).length, 1, 'single <head> line for tools/build.mjs injectIosCspMeta');
  assert.match(html, /id="stage-sanctuary-link"[^>]*href="index\.html"/, 'Capacitor-safe relative index.html return hook');
  assert.doesNotMatch(html, /href="\/"/, 'no root-slash href that breaks file:// or nested Capacitor paths');
  for (const side of ['top', 'right', 'bottom', 'left']) {
    assert.ok(html.includes(`--safe-area-inset-${side}:env(safe-area-inset-${side},0px)`), `stage.html defines --safe-area-inset-${side}`);
  }

  const css = read('stage/stage.css');
  for (const side of ['top', 'right', 'bottom', 'left']) {
    assert.ok(css.includes(`var(--safe-area-inset-${side}`), `stage.css reads var(--safe-area-inset-${side})`);
  }
});

test('stage runtime ships strict-CSP PixiJS unsafe-eval polyfill and disables Blob WebWorkers', () => {
  const polyfill = read('stage/vendor/pixi-unsafe-eval.mjs');
  assert.doesNotMatch(polyfill, /\bnew\s+Function\b|\beval\s*\(/, 'pixi-unsafe-eval.mjs contains zero eval/Function calls');
  assert.match(polyfill, /from '\.\/pixi\.min\.mjs';/, 'pixi-unsafe-eval.mjs wires directly to vendored pixi.min.mjs');

  const arena = read('stage/arena-stage.mjs');
  assert.match(arena, /import '\.\/vendor\/pixi-unsafe-eval\.mjs';/, 'arena-stage.mjs installs unsafe-eval polyfill before boot');
  assert.match(arena, /preferWorkers\s*=\s*false/, 'arena-stage.mjs disables PixiJS Blob WebWorkers under strict CSP');

  const cardEntity = read('stage/card-entity.mjs');
  assert.match(cardEntity, /resolveRootAssetUrl\(src\)/, 'card-entity.mjs resolves catalogue art URLs via import.meta.url for extensionless /stage Cloudflare routes');
});

test('stage.html closure resolves inside the web build, and every store build leaves the Stage out (Decision 1 (a))', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'mythseal-stage-promo-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const path of [...PUBLIC_FILES, 'account-native-transport.mjs', 'package.json', 'hosting/_headers', 'hosting/robots.txt']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(
      join(root, path),
      /\.(?:mjs|css|html|json|txt)$|_headers$/.test(path) ? await readFile(new URL(path, repository)) : `asset ${path}`,
    );
  }

  for (const opts of [
    { target: 'native' },
    { target: 'ios', apiOrigin: 'https://mythseal.com', releaseGuard: true },
    { target: 'android', apiOrigin: 'https://mythseal.com', releaseGuard: true },
  ]) {
    assert.ok(STORE_TARGETS.includes(opts.target));
    const release = await build(root, opts);
    const stage = release.assets.map((asset) => asset.path).filter(isStoreExcluded);
    assert.deepEqual(stage, [], `${opts.target} ships no Stage file`);
    assert.equal(existsSync(join(root, 'dist/stage.html')), false, `${opts.target}: no dist/stage.html`);
    assert.equal(existsSync(join(root, 'dist/stage')), false, `${opts.target}: no dist/stage/`);
  }

  for (const opts of [{ target: 'web' }]) {
    const release = await build(root, opts);
    const shipped = new Set(release.assets.map((asset) => asset.path));
    assert.ok(shipped.has('stage.html'), `${opts.target} ships stage.html`);
    assert.ok(shipped.has('stage/vendor/pixi-unsafe-eval.mjs'), `${opts.target} ships pixi-unsafe-eval.mjs`);

    const broken = [];
    const seen = new Set();
    const queue = ['stage.html'];
    while (queue.length) {
      const path = queue.shift();
      if (seen.has(path)) continue;
      seen.add(path);
      if (!/\.(?:mjs|css|html)$/.test(path)) continue;
      for (const ref of localReferences(path, await readFile(join(root, 'dist', path), 'utf8'))) {
        if (!shipped.has(ref)) broken.push(`${opts.target}: ${path} -> ${ref}`);
        else queue.push(ref);
      }
    }
    assert.deepEqual(broken, [], `${opts.target}: every local reference from stage.html resolves in dist/`);
    assert.equal(await readFile(join(root, 'dist/stage.html'), 'utf8'), read('stage.html'), 'the web serves stage.html unchanged');
  }
});
