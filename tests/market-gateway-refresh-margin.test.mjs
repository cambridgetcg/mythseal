// Config U4 and review N1 on the Trading Post gateway: the mutation margin scales with the
// access token's lifetime, and the binding window covers the SDK's own 90 s refresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gatewayRefreshMarginSeconds, gatewayRefreshMayRotate } from '../server/market-beta-gateway.mjs';

const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const jwt = payload => `${b64({ alg: 'none' })}.${b64(payload)}.sig`;

test('U4: a 300 s token gets a 150 s margin, so a fresh token is not already expiring', () => {
  const now = 1_000_000;
  const token = jwt({ iat: now, exp: now + 300 });
  assert.equal(gatewayRefreshMarginSeconds(token), 150);
  assert.ok(now + 300 - now > gatewayRefreshMarginSeconds(token));
});

test('U4: an hour-long token keeps the 300 s margin; unreadable tokens fall back to it', () => {
  assert.equal(gatewayRefreshMarginSeconds(jwt({ iat: 0, exp: 3600 })), 300);
  assert.equal(gatewayRefreshMarginSeconds('not-a-jwt'), 300);
});

test('N1: the binding window covers the SDK refresh margin plus slack, and a missing exp', () => {
  const now = 2_000_000;
  const short = jwt({ iat: now - 200, exp: now + 100 });
  assert.equal(gatewayRefreshMayRotate(short, now), true);
  const fresh = jwt({ iat: now, exp: now + 3600 });
  assert.equal(gatewayRefreshMayRotate(fresh, now), false);
  assert.equal(gatewayRefreshMayRotate(jwt({ iat: now }), now), true);
  const edge = jwt({ iat: now - 3480, exp: now + 120 });
  assert.equal(gatewayRefreshMayRotate(edge, now), true);
});
