// Post-deploy check of the public site (docs/HOSTING.md).
//
//   npm run verify:hosting                    release manifest, assets, private paths, redirects,
//                                             anonymous account JSON and CSRF rejection
//   npm run verify:hosting -- --health        the same, plus GET /api/v1/health must answer 200 {ok:true}
//   npm run verify:hosting -- --health-only   only the health route (no local build needed)
//
// The anonymous account check never reaches Supabase (it answers before the Worker builds a
// client), so it passes while the backend is paused. Only --health proves the Worker can reach
// the database: the route calls mythseal_health(). It answers 503 until PUBLIC_IP is bound and
// migration 20261210000000 is applied (config A5).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: npm run verify:hosting -- [--health | --health-only]';

/** GET /api/v1/health must be 200 with { ok: true }. Returns a short summary; throws on failure. */
export async function checkHealth(base, { fetchImpl = fetch } = {}) {
  const response = await fetchImpl(new URL('/api/v1/health', base), { signal: AbortSignal.timeout(30000) });
  let body = null;
  try { body = await response.json(); } catch { /* A non-JSON reply fails below. */ }
  assert.equal(
    response.status,
    200,
    response.status === 503
      ? 'Health route answered 503: the Supabase project is paused or unreachable, mythseal_health is missing (migration 20261210000000), or PUBLIC_IP is not bound'
      : `Health route answered ${response.status}`,
  );
  assert.equal(body?.ok, true, 'Health route must answer {"ok":true}');
  return { health: 'ok' };
}

export async function verifyHosting({
  args = [],
  base = process.env.GAME_URL || 'https://mythseal.com',
  fetchImpl = fetch,
  readExpected = async () => JSON.parse(await readFile(new URL('../dist/release.json', import.meta.url), 'utf8')),
} = {}) {
  if (args.some(arg => !['--health', '--health-only'].includes(arg)) || (args.includes('--health') && args.includes('--health-only'))) {
    throw new Error(USAGE);
  }
  if (args.includes('--health-only')) {
    return { verified: base, ...(await checkHealth(base, { fetchImpl })) };
  }
  const expected = await readExpected();
  const get = path => fetchImpl(new URL(path, base), { signal: AbortSignal.timeout(30000) });
  const response = await get('/release.json');
  assert.equal(response.status, 200, 'Release manifest must be available');
  const release = await response.json();
  assert.deepEqual(release, expected, 'Live release must match the built commit and manifest');
  for (const file of release.assets) {
    const response = await get('/' + file.path);
    assert.equal(response.status, 200, file.path);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.path);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('content-security-policy') || '', /script-src 'self'/);
    if (file.path.endsWith('.mjs')) assert.match(response.headers.get('content-type') || '', /(?:text|application)\/javascript/);
    if (file.path === 'index.html') assert.match(bytes.toString(), /<title>萬象契 · Mythseal<\/title>/);
  }
  const privatePaths = ['/README.md', '/docs/BACKEND-STACK.md', '/.git/config', '/.env', '/.env.local', '/package.json', '/wrangler.jsonc', '/tools/build.mjs', '/tests/engine.test.mjs', '/_headers', '/server/account-api.mjs', '/hosting/public-assets.json', '/supabase/config.toml'];
  for (const path of privatePaths) {
    assert.equal((await get(path)).status, 404, `Private path must return 404: ${path}`);
  }
  if (new URL(base).hostname === 'mythseal.com') {
    const query = `?release=${encodeURIComponent(release.clientVersion)}`;
    const redirect = await fetchImpl('https://www.mythseal.com/test%20path' + query, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get('location'), 'https://mythseal.com/test%20path' + query);
    const http = await fetchImpl('http://mythseal.com/test%20path' + query, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    assert.ok([301, 308].includes(http.status), `Expected 301 or 308 for HTTP redirect, got ${http.status}`);
    assert.equal(http.headers.get('location'), 'https://mythseal.com/test%20path' + query);
  }
  const account = await get('/api/v1/account');
  assert.equal(account.status, 200);
  assert.match(account.headers.get('cache-control') || '', /no-store/);
  assert.equal((await account.json()).authenticated, false);
  const csrf = await fetchImpl(new URL('/api/v1/auth/logout', base), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.invalid' }, body: '{}', signal: AbortSignal.timeout(30000) });
  assert.equal(csrf.status, 403);
  const health = args.includes('--health') ? await checkHealth(base, { fetchImpl }) : { health: 'not_checked' };
  return {
    verified: base,
    version: release.clientVersion,
    commit: release.gitCommit,
    publicAssets: release.assets.length,
    privatePaths: privatePaths.length,
    anonymousAPI: true,
    csrfRejected: true,
    ...health,
    manifest: release.assetsManifestSHA256,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(await verifyHosting({ args: process.argv.slice(2) }), null, 2));
  } catch (error) {
    console.error(error?.message || 'Hosting verification failed.');
    process.exitCode = 1;
  }
}
