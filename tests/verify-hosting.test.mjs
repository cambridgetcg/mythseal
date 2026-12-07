/** tools/verify-hosting.mjs with a stubbed site (config A5: --health). No network. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { checkHealth, verifyHosting } from '../tools/verify-hosting.mjs';

const BASE = 'https://site.example';
const INDEX = '<!doctype html><title>萬象契 · Mythseal</title>';
const expected = {
  clientVersion: '0.7.0',
  gitCommit: 'a'.repeat(40),
  assetsManifestSHA256: 'b'.repeat(64),
  assets: [{ path: 'index.html', sha256: createHash('sha256').update(INDEX).digest('hex') }],
};

function site({ health = { status: 200, body: { ok: true } } } = {}) {
  const seen = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    seen.push(`${init.method || 'GET'} ${url.pathname}`);
    const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
    if (url.pathname === '/release.json') return json(expected);
    if (url.pathname === '/index.html') {
      return new Response(INDEX, { status: 200, headers: { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "script-src 'self'" } });
    }
    if (url.pathname === '/api/v1/account') return json({ authenticated: false }, 200, { 'Cache-Control': 'no-store' });
    if (url.pathname === '/api/v1/auth/logout') return json({}, 403);
    if (url.pathname === '/api/v1/health') {
      return typeof health.body === 'string'
        ? new Response(health.body, { status: health.status })
        : json(health.body, health.status);
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, seen };
}

test('A5: --health requires the live health route to answer 200 {ok:true}', async () => {
  const ok = site();
  const report = await verifyHosting({ args: ['--health'], base: BASE, fetchImpl: ok.fetchImpl, readExpected: async () => expected });
  assert.equal(report.health, 'ok');
  assert.ok(ok.seen.includes('GET /api/v1/health'));

  const plain = site();
  const without = await verifyHosting({ base: BASE, fetchImpl: plain.fetchImpl, readExpected: async () => expected });
  assert.equal(without.health, 'not_checked');
  assert.ok(!plain.seen.includes('GET /api/v1/health'), 'the default run does not touch the health route');

  const paused = site({ health: { status: 503, body: { ok: false } } });
  await assert.rejects(
    verifyHosting({ args: ['--health'], base: BASE, fetchImpl: paused.fetchImpl, readExpected: async () => expected }),
    /answered 503: the Supabase project is paused or unreachable/,
  );
});

test('A5: --health-only needs no local build and rejects a non-ok body', async () => {
  let readCalls = 0;
  const readExpected = async () => { readCalls++; return expected; };
  assert.deepEqual(await verifyHosting({ args: ['--health-only'], base: BASE, fetchImpl: site().fetchImpl, readExpected }), { verified: BASE, health: 'ok' });
  assert.equal(readCalls, 0);
  await assert.rejects(checkHealth(BASE, { fetchImpl: site({ health: { status: 200, body: { ok: false } } }).fetchImpl }), /\{"ok":true\}/);
  await assert.rejects(checkHealth(BASE, { fetchImpl: site({ health: { status: 200, body: 'not json' } }).fetchImpl }), /\{"ok":true\}/);
  await assert.rejects(checkHealth(BASE, { fetchImpl: site({ health: { status: 429, body: {} } }).fetchImpl }), /answered 429/);
  await assert.rejects(verifyHosting({ args: ['--healthy'], base: BASE, fetchImpl: site().fetchImpl }), /Usage/);
  await assert.rejects(verifyHosting({ args: ['--health', '--health-only'], base: BASE, fetchImpl: site().fetchImpl }), /Usage/);
});
