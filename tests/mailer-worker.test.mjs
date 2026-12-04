import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  ALLOWED_STEP_UP_PURPOSES,
  createMailerHandler,
  renderStepUpEmail,
  validateStepUpPayload,
} from '../server/mailer-worker.mjs';

const ROOT = new URL('../', import.meta.url);

test('validateStepUpPayload enforces allowlisted purposes, valid emails, and 6-digit codes', () => {
  assert.deepEqual(
    validateStepUpPayload({ to: ' Player@Example.com ', purpose: 'delete', code: '042918' }),
    { ok: true, to: 'Player@Example.com', purpose: 'delete', code: '042918' },
  );

  for (const purpose of Object.keys(ALLOWED_STEP_UP_PURPOSES)) {
    assert.equal(validateStepUpPayload({ to: 'a@b.co', purpose, code: '123456' }).ok, true);
  }

  for (const bad of [
    null,
    [],
    { to: 'not-an-email', purpose: 'delete', code: '123456' },
    { to: 'a@b.co\r\nBcc:evil@x.com', purpose: 'delete', code: '123456' },
    { to: 'a@b.co', purpose: 'arbitrary-promo', code: '123456' },
    { to: 'a@b.co', purpose: 'delete', code: '12345' },
    { to: 'a@b.co', purpose: 'delete', code: '12345a' },
  ]) {
    assert.equal(validateStepUpPayload(bad).ok, false);
  }
});

test('renderStepUpEmail uses fixed bilingual template with staging tag isolation', () => {
  const prod = renderStepUpEmail({ purpose: 'delete', code: '654321', environment: 'production' });
  assert.equal(prod.subject, '萬象契 Mythseal · 帳戶操作確認碼');
  assert.match(prod.text, /永久刪除萬象契帳戶/);
  assert.match(prod.text, /654321/);
  assert.match(prod.text, /permanently delete your Mythseal account/);

  const staging = renderStepUpEmail({ purpose: 'link', code: '111222', environment: 'staging' });
  assert.ok(staging.subject.startsWith('[Staging] '));
  assert.match(staging.text, /連結新的登入方式/);
  assert.match(staging.text, /111222/);
});

test('mailer-worker handles service-binding POST /step-up, ignores caller subject/html, and sanitizes upstream failures', async () => {
  const sent = [];
  const handler = createMailerHandler({
    async fetchImpl(url, init) {
      sent.push({ url, init, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 're_test_123' }), { status: 200 });
    },
  });

  const env = {
    RESEND_SEND_KEY: 're_send_only_test_key',
    MAIL_FROM: 'Mythseal Staging <noreply@staging.mythseal.com>',
    MAIL_ENV: 'staging',
  };

  // Valid request matching server/account-api.mjs deliverStepUpMail() wire format.
  const okRes = await handler.fetch(new Request('https://mythseal-mailer.internal/step-up', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: 'tester@example.com',
      purpose: 'delete',
      code: '908172',
      subject: 'Attacker-supplied subject must be ignored',
      html: '<script>alert(1)</script>',
      from: 'spoof@evil.test',
    }),
  }), env);

  assert.equal(okRes.status, 200);
  assert.deepEqual(await okRes.json(), { ok: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.resend.com/emails');
  assert.equal(sent[0].init.headers.Authorization, 'Bearer re_send_only_test_key');
  assert.equal(sent[0].body.from, env.MAIL_FROM);
  assert.deepEqual(sent[0].body.to, ['tester@example.com']);
  assert.equal(sent[0].body.subject, '[Staging] 萬象契 Mythseal · 帳戶操作確認碼');
  assert.equal('html' in sent[0].body, false, 'fixed plain-text template only');
  assert.match(sent[0].body.text, /908172/);

  // Wrong route / method / media type fail closed.
  assert.equal((await handler.fetch(new Request('https://mythseal-mailer.internal/other', { method: 'POST' }), env)).status, 404);
  assert.equal((await handler.fetch(new Request('https://mythseal-mailer.internal/step-up', { method: 'GET' }), env)).status, 405);
  assert.equal((await handler.fetch(new Request('https://mythseal-mailer.internal/step-up', { method: 'POST', body: '{}' }), env)).status, 415);

  // Missing RESEND_SEND_KEY fails closed with 503.
  const unconfigured = await handler.fetch(new Request('https://mythseal-mailer.internal/step-up', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: 'tester@example.com', purpose: 'delete', code: '908172' }),
  }), { MAIL_FROM: env.MAIL_FROM });
  assert.equal(unconfigured.status, 503);

  // Upstream Resend error never leaks raw upstream body, email, or code.
  const failing = createMailerHandler({
    async fetchImpl() {
      return new Response('SECRET_PROVIDER_DIAGNOSTIC tester@example.com 908172', { status: 429 });
    },
  });
  const failRes = await failing.fetch(new Request('https://mythseal-mailer.internal/step-up', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: 'tester@example.com', purpose: 'delete', code: '908172' }),
  }), env);
  assert.equal(failRes.status, 502);
  const failText = await failRes.text();
  assert.doesNotMatch(failText, /SECRET_PROVIDER_DIAGNOSTIC|tester@example\.com|908172/);
});

test('wrangler.mailer*.jsonc configs are strictly route-less isolated Workers', async () => {
  for (const [file, expectedName, expectedEnv] of [
    ['wrangler.mailer.staging.jsonc', 'mythseal-mailer-staging', 'staging'],
    ['wrangler.mailer.jsonc', 'mythseal-mailer', 'production'],
  ]) {
    const cfg = JSON.parse(await readFile(new URL(file, ROOT), 'utf8'));
    assert.equal(cfg.name, expectedName);
    assert.equal(cfg.main, 'server/mailer-worker.mjs');
    assert.equal(cfg.workers_dev, false);
    assert.equal(cfg.preview_urls, false);
    assert.equal('routes' in cfg, false, `${file} must remain route-less`);
    assert.equal(cfg.vars.MAIL_ENV, expectedEnv);
    assert.match(cfg.vars.MAIL_FROM, /@.*mythseal\.com>/);
  }
});
