// The Trading Post screen in real builds of the repository: web ships its three files and declares
// them in release.json (hide-until-open); every store build leaves them out for v0.7.0 (ios per
// Decision 36 / Apple 2.5.19; android per the owner's 2026-12-11 "Yes, Android too (Recommended)";
// offline native per Invariant I8), sets loadTradingPost to null, and refuses any shipped file that
// still references them; no store bundle names a wallet or seal route (C17, OW6), and
// market-core.mjs / market-tab-adapter.mjs ship nowhere.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, readdir, lstat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  build, PUBLIC_FILES, NATIVE_EXCLUDED, TRADING_POST_FILES, STORE_WALLET_ROUTE_RE,
  assertStoreLeavesOutTradingPost, isTradingPostExcluded, localReferences,
} from '../tools/build.mjs';

const repository = new URL('../', import.meta.url);
const SCREEN = [...TRADING_POST_FILES];
const VOCABULARY = /\bwallet|\bseal\b|\/seal|錢包|封印|上鏈|SIWE|ERC-?721|Sepolia|linkedWallets/i;
const TARGETS = [
  { target: 'web' },
  { target: 'native' },
  { target: 'ios', apiOrigin: 'https://mythseal.com', releaseGuard: true },
  { target: 'android', apiOrigin: 'https://mythseal.com', releaseGuard: true },
];

async function realRoot(t, extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'mythseal-tp-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const path of [...PUBLIC_FILES, 'account-native-transport.mjs', 'package.json', 'hosting/_headers', 'hosting/robots.txt']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    const text = /\.(?:mjs|css|html|json|txt)$|_headers$/.test(path) ? await readFile(new URL(path, repository)) : `asset ${path}`;
    await writeFile(join(root, path), extra[path] !== undefined ? `${text}${extra[path]}` : text);
  }
  return root;
}
async function shipped(root) {
  const entries = await readdir(join(root, 'dist'), { recursive: true });
  const files = await Promise.all(entries.map(async path => (await lstat(join(root, 'dist', path))).isFile() ? path : null));
  return new Set(files.filter(Boolean));
}

test('web ships the screen and declares it; native, ios and android store builds leave it out for v0.7.0', async t => {
  const root = await realRoot(t);
  for (const options of TARGETS) {
    const release = await build(root, options);
    const files = await shipped(root);
    const label = options.target;
    for (const file of ['market-core.mjs', 'market-tab-adapter.mjs', 'market-proto.mjs']) assert.equal(files.has(file), false, `${label}: no ${file}`);
    const app = await readFile(join(root, 'dist/app.mjs'), 'utf8');
    if (label === 'web') {
      for (const file of SCREEN) assert.ok(files.has(file), `web: ships ${file}`);
      assert.ok(release.assets.some(asset => asset.path === 'trading-post-ui.mjs'), 'web: hashed in release.json');
      assert.ok(release.enabledFeatures.includes('trading-post-ui'), 'web: enabledFeatures');
      assert.ok(release.runtimeGatedFeatures.includes('trading-post'), 'web: gated at runtime by the server');
      assert.match(app, /const loadTradingPost=\(\)=>import\('\.\/trading-post-ui\.mjs'\);/);
      for (const file of SCREEN) assert.doesNotMatch(await readFile(join(root, 'dist', file), 'utf8'), VOCABULARY, `web: ${file}`);
      continue;
    }
    for (const file of SCREEN) {
      assert.equal(files.has(file), false, `${label}: no ${file}`);
      assert.equal(release.assets.some(asset => asset.path === file), false, `${label}: ${file} not in release.json`);
    }
    assert.doesNotMatch(app, /trading-post-ui\.mjs|trading-post\.css|trading-post-core\.mjs/, `${label}: app.mjs does not name screen files`);
    assert.match(app, /^const loadTradingPost=null;$/m, `${label}: loader is null so entry stays hidden and nothing loads`);
    assert.deepEqual(localReferences('app.mjs', app).filter(isTradingPostExcluded), [], `${label}: zero trading-post local references`);
    assert.equal(release.enabledFeatures.includes('trading-post-ui'), false, `${label}: omits trading-post-ui from enabledFeatures`);
    assert.equal(release.runtimeGatedFeatures.includes('trading-post'), false, `${label}: omits trading-post from runtimeGatedFeatures`);
    if (label === 'native') {
      assert.deepEqual(localReferences('app.mjs', app).filter(reference => NATIVE_EXCLUDED.includes(reference)), []);
      assert.deepEqual(release.runtimeGatedFeatures, []);
    } else {
      assert.ok(release.enabledFeatures.includes('journey-archive-ui'), `${label}: still ships accounts (旅程閣)`);
      assert.deepEqual(release.runtimeGatedFeatures, ['email-login', 'private-journey-backup'], `${label}: runtime-gated account features only`);
      assert.match(app, /__MYTHSEAL_NATIVE_ACCOUNT__/, `${label}: account client uses the native transport`);
    }
    for (const file of files) {
      if (!/\.(?:mjs|js|html|css|json|webmanifest|txt|xml|svg)$/.test(file)) continue;
      assert.doesNotMatch(await readFile(join(root, 'dist', file), 'utf8'), STORE_WALLET_ROUTE_RE, `${label}: ${file}`);
    }
  }
});

test('store builds (native, ios, android) stop and write nothing if any shipped file references 萬象集市', async t => {
  for (const [path, extra, ref] of [
    ['bootstrap.mjs', "\nawait import('./trading-post-core.mjs');\n", 'trading-post-core.mjs'],
    ['styles.css', '\n@import "trading-post.css";\n', 'trading-post.css'],
  ]) {
    const root = await realRoot(t, { [path]: extra });
    for (const options of TARGETS.filter(item => item.target !== 'web')) {
      const expectedReason = options.target === 'ios'
        ? 'Decision 36, Apple 2\\.5\\.19'
        : options.target === 'android'
          ? 'Decision 36, owner 2026-12-11'
          : 'which the store build leaves out';
      await assert.rejects(
        build(root, options),
        new RegExp(`${path.replace('.', '\\.')} still refers to ${ref.replace('.', '\\.')}.*${expectedReason}`),
        `${options.target}: ${path}`,
      );
      await assert.rejects(lstat(join(root, 'dist')), { code: 'ENOENT' }, `${options.target}: nothing written`);
    }
    await build(root, { target: 'web' });
  }
  for (const target of ['ios', 'android', 'native']) {
    const expectedReason = target === 'ios'
      ? /Decision 36, Apple 2\.5\.19/
      : target === 'android'
        ? /Decision 36, owner 2026-12-11/
        : /Invariant I8/;
    assert.throws(
      () => assertStoreLeavesOutTradingPost(target, [{ path: 'trading-post-ui.mjs', bytes: Buffer.from('export {};') }]),
      expectedReason,
      `${target}: direct file leak cites target-specific reason`,
    );
    assert.throws(
      () => assertStoreLeavesOutTradingPost(target, [{ path: 'app.mjs', bytes: Buffer.from("import './trading-post-core.mjs';") }]),
      expectedReason,
      `${target}: reference leak cites target-specific reason`,
    );
  }
});

test('a store build refuses any shipped file that names a wallet or seal route; the web build is not checked', async t => {
  for (const line of ["\nconst LINK = '/api/v1/ledger/wallet/link';\n", "\nconst SEAL = '/api/v1/ledger/seal';\n", '\n// snapshot.linkedWallets\n']) {
    const root = await realRoot(t, { 'app.mjs': line });
    for (const options of TARGETS.filter(item => item.target !== 'web')) {
      await assert.rejects(build(root, options), /app\.mjs names a wallet or seal route/, `${options.target}: ${line.trim()}`);
    }
    await build(root, { target: 'web' });
  }
  assert.match('/api/native/v1/ledger/wallet/challenge', STORE_WALLET_ROUTE_RE);
  for (const fine of ['/api/v1/ledger/market/listings', 'Mythseal', 'mythseal-session', 'MythsealSession', 'sealNativeEnvelope']) assert.doesNotMatch(fine, STORE_WALLET_ROUTE_RE, fine);
});
