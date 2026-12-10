// The Trading Post screen in real builds of the repository: web, ios and android ship its three files
// and say so in release.json; the offline native build ships none of them and its app.mjs no longer
// names them; no store bundle names a wallet or seal route (C17, OW6), and a file that does stops the
// build; market-core.mjs and market-tab-adapter.mjs ship nowhere.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, readdir, lstat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, PUBLIC_FILES, NATIVE_EXCLUDED, STORE_WALLET_ROUTE_RE, localReferences } from '../tools/build.mjs';

const repository = new URL('../', import.meta.url);
const SCREEN = ['trading-post-core.mjs', 'trading-post-ui.mjs', 'trading-post.css'];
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

test('web, ios and android ship the screen and declare it; the offline native build ships none of it', async t => {
  const root = await realRoot(t);
  for (const options of TARGETS) {
    const release = await build(root, options);
    const files = await shipped(root);
    const label = options.target;
    for (const file of ['market-core.mjs', 'market-tab-adapter.mjs', 'market-proto.mjs']) assert.equal(files.has(file), false, `${label}: no ${file}`);
    if (label === 'native') {
      for (const file of SCREEN) assert.equal(files.has(file), false, `native: no ${file}`);
      const app = await readFile(join(root, 'dist/app.mjs'), 'utf8');
      assert.doesNotMatch(app, /trading-post-ui\.mjs|trading-post\.css|trading-post-core\.mjs/);
      assert.match(app, /^const loadTradingPost=null;$/m, 'the loader is null, so the entry is hidden and nothing loads');
      assert.deepEqual(localReferences('app.mjs', app).filter(reference => NATIVE_EXCLUDED.includes(reference)), []);
      assert.equal(release.enabledFeatures.includes('trading-post-ui'), false);
      assert.deepEqual(release.runtimeGatedFeatures, []);
      continue;
    }
    for (const file of SCREEN) assert.ok(files.has(file), `${label}: ships ${file}`);
    assert.ok(release.assets.some(asset => asset.path === 'trading-post-ui.mjs'), `${label}: hashed in release.json`);
    assert.ok(release.enabledFeatures.includes('trading-post-ui'), `${label}: enabledFeatures`);
    assert.ok(release.runtimeGatedFeatures.includes('trading-post'), `${label}: gated at runtime by the server`);
    const app = await readFile(join(root, 'dist/app.mjs'), 'utf8');
    assert.match(app, /const loadTradingPost=\(\)=>import\('\.\/trading-post-ui\.mjs'\);/);
    if (label !== 'web') {
      assert.match(app, /__MYTHSEAL_NATIVE_ACCOUNT__/, `${label}: the account client, and so the screen, use the native transport`);
      for (const file of SCREEN) assert.doesNotMatch(await readFile(join(root, 'dist', file), 'utf8'), VOCABULARY, `${label}: ${file}`);
      for (const file of files) {
        if (!/\.(?:mjs|js|html|css|json|webmanifest|txt|xml|svg)$/.test(file)) continue;
        assert.doesNotMatch(await readFile(join(root, 'dist', file), 'utf8'), STORE_WALLET_ROUTE_RE, `${label}: ${file}`);
      }
    }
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
