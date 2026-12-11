/** Browser smoke for the 萬象集市 (Trading Post) screen (docs/TRADING-POST-SCREEN.md).
 *
 * Modes:
 * - Default (scripted ledger): loopback game server (GAME_URL or checkout-local tools/serve.py) and
 *   a scripted ledger (tests/support/trading-post-ledger.mjs) behind context.route. No hosted
 *   service, account or email is used; every other origin is blocked.
 * - Live loopback gateway (--gateway-url <url> or GATEWAY_URL=<url>, strictly loopback): forwards
 *   every /api/v1/ledger/* request over real HTTP to a local loopback gateway (e.g.
 *   tools/market-dev-server.mjs or local wrangler dev) without createFakeLedger.
 *
 * Reduced motion, at 390x844 and 1280x800. Screenshots are written to test-results/ only with
 * KEEP_SCREENSHOTS=1. BROWSER=webkit runs it in WebKit.
 *
 * Usage:
 *   node tools/trading-post-smoke.mjs
 *   GAME_URL=http://127.0.0.1:4340 GATEWAY_URL=http://127.0.0.1:4341 node tools/trading-post-smoke.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { revealViewportItem, viewportFrames } from './viewport-browser-helpers.mjs';
import { createProfile, PROFILE_KEY } from '../progression.mjs';
import { createFakeLedger, FIXED_NOW } from '../tests/support/trading-post-ledger.mjs';
import { optionalLoopbackGameUrl } from './smoke-url.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = fileURLToPath(new URL('../test-results/', import.meta.url));
const USER = { id: '11111111-2222-4333-8444-555555555555', email: 'traveller@example.invalid' };
const WALLET_OR_SEAL = /wallet|\/seal\b|\/ledger\/seal/i;
const ACTOR_RE = /^[A-Za-z0-9._-]{1,64}$/;
const DEFAULT_GATEWAY_ACTOR = 'web-player';

// What GET account reports: the four account controls off, as production's Worker does, and the
// Trading Post's flag. OPEN is a Worker with the Trading Post open; null sends no accountFeatures.
const CONTROLS_OFF = Object.freeze({ deletion: false, sessions: false, export: false, shelf: false });
const OPEN = Object.freeze({ ...CONTROLS_OFF, tradingPost: true });

export function parseTradingPostSmokeArgs(argv = [], env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      'gateway-url': { type: 'string' },
      actor: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });

  if (values.help) {
    return { help: true, gameUrl: null, gatewayUrl: null, actor: DEFAULT_GATEWAY_ACTOR, mode: 'scripted' };
  }

  const rawGameUrl = values.url !== undefined ? values.url : env.GAME_URL;
  const rawGatewayUrl = values['gateway-url'] !== undefined ? values['gateway-url'] : env.GATEWAY_URL;
  const gameUrl = optionalLoopbackGameUrl('Trading Post smoke', {
    env: { GAME_URL: rawGameUrl },
    varName: 'GAME_URL',
  });
  const gatewayUrl = optionalLoopbackGameUrl('Trading Post smoke', {
    env: { GATEWAY_URL: rawGatewayUrl },
    varName: 'GATEWAY_URL',
  });

  const rawActor = values.actor !== undefined ? values.actor : (env.GATEWAY_ACTOR || DEFAULT_GATEWAY_ACTOR);
  const actor = String(rawActor).trim();
  if (!ACTOR_RE.test(actor)) {
    throw new Error(`Invalid --actor / GATEWAY_ACTOR value: ${JSON.stringify(rawActor)}.`);
  }

  return {
    help: false,
    gameUrl,
    gatewayUrl,
    actor,
    mode: gatewayUrl ? 'live-gateway' : 'scripted',
  };
}

export function buildGatewayForwardHeaders(incomingHeaders = {}, { gatewayOrigin, actorId = null } = {}) {
  const headers = { Accept: 'application/json' };
  const allow = ['content-type', 'idempotency-key', 'x-mythseal-account', 'authorization', 'cookie'];
  for (const [key, value] of Object.entries(incomingHeaders)) {
    const lower = key.toLowerCase();
    if (allow.includes(lower) && typeof value === 'string' && value.length > 0) {
      headers[lower] = value;
    }
  }
  if (gatewayOrigin) headers.origin = gatewayOrigin;
  if (actorId) headers['x-dev-actor'] = actorId;
  return headers;
}

async function startServer(configuredBase) {
  if (configuredBase) {
    return { base: configuredBase.origin, stop() {} };
  }
  const child = spawn('python3', ['tools/serve.py', '--port', String(18900 + Math.floor(Math.random() * 80))], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the game server did not start')), 10_000);
    child.stdout.on('data', chunk => {
      const match = /http:\/\/127\.0\.0\.1:\d+/.exec(String(chunk));
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    child.on('exit', code => reject(new Error(`the game server exited (${code})`)));
  });
  return { base, stop: () => child.kill() };
}

async function probeGatewayCapabilities(gatewayUrl) {
  const healthRes = await fetch(new URL('/api/v1/dev/health', gatewayUrl)).catch(() => null);
  const listingsRes = await fetch(new URL('/api/v1/ledger/listings', gatewayUrl)).catch(() => null);
  if ((!healthRes || !healthRes.ok) && (!listingsRes || !listingsRes.ok)) {
    throw new Error(
      `Loopback gateway at ${gatewayUrl.origin} did not answer /api/v1/dev/health or /api/v1/ledger/listings.`,
    );
  }
  const accountRes = await fetch(new URL('/api/v1/account', gatewayUrl)).catch(() => null);
  const servesAccount = Boolean(accountRes && accountRes.status !== 404);
  return {
    servesAccount,
    healthStatus: healthRes?.status ?? null,
    listingsStatus: listingsRes?.status ?? null,
  };
}

export async function runTradingPostSmoke(config) {
  if (config.help) {
    console.log(
      'Usage: [GAME_URL=http://127.0.0.1:<port>] [GATEWAY_URL=http://127.0.0.1:<port>] '
      + 'node tools/trading-post-smoke.mjs [--url <url>] [--gateway-url <url>] [--actor <id>]',
    );
    return;
  }

  const KEEP = process.env.KEEP_SCREENSHOTS === '1';
  const WEBKIT = process.env.BROWSER === 'webkit';
  const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const checks = [], errors = [], screenshots = [], contexts = [], blocked = new Set();
  const passed = message => { checks.push(message); console.log(`PASS ${message}`); };

  const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

  const dialog = page => page.locator('#overlay-root .modal');
  const surface = page => page.locator('#overlay-root [data-trading-post]');
  const tab = (page, id) => page.locator(`#overlay-root [data-viewport-action="module"][data-viewport-target="${id}"]`);
  const tp = (page, action, id) => page.locator(`#overlay-root [data-tp-action="${action}"]${id ? `[data-tp-id="${id}"]` : ''}`);
  const idle = page => page.locator('#overlay-root [data-trading-post][aria-busy="false"]').waitFor();

  async function noOverflow(page, label) {
    const result = await page.evaluate(() => ({
      viewport: innerWidth, page: document.documentElement.scrollWidth,
      modal: [...document.querySelectorAll('.modal')].map(element => ({ width: element.clientWidth, scroll: element.scrollWidth })),
    }));
    assert(result.page <= result.viewport + 1, `${label}: page overflow ${JSON.stringify(result)}`);
    assert(result.modal.every(modal => modal.scroll <= modal.width + 1), `${label}: dialog overflow ${JSON.stringify(result)}`);
  }

  async function look(page, name) {
    await noOverflow(page, name);
    if (!KEEP) return;
    await page.screenshot({ path: `${OUTPUT}trading-post-${name}.png` });
    screenshots.push(`trading-post-${name}.png`);
  }

  async function newPage(browser, base, { ledger, signedIn = true, features = OPEN, size = 'mobile', name }) {
    const mobile = size === 'mobile';
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      reducedMotion: 'reduce',
      ...(mobile && !WEBKIT ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}),
    });
    contexts.push(context);
    const seed = createProfile({ now: new Date(FIXED_NOW).toISOString() });
    await context.addInitScript(({ seed, key, now }) => {
      const NativeDate = Date, fixed = new NativeDate(now).getTime();
      globalThis.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : [fixed])); }
        static now() { return fixed; }
      };
      if (!localStorage.getItem('tp-smoke.seeded')) {
        localStorage.setItem('tp-smoke.seeded', 'true');
        localStorage.setItem(key, JSON.stringify(seed));
      }
    }, { seed, key: PROFILE_KEY, now: FIXED_NOW });
    const origin = new URL(base).origin;
    const api = { ledgerCalls: 0, paths: [] };
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { blocked.add(url.origin); return route.abort('blockedbyclient'); }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const method = request.method(), reqPath = url.pathname + url.search;
      api.paths.push(`${method} ${reqPath}`);
      const reply = (body, status = 200) => route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'cache-control': 'no-store' },
        body: JSON.stringify(body),
      });
      if (url.pathname === '/api/v1/account' && method === 'GET') {
        return reply({
          authenticated: signedIn,
          user: signedIn ? USER : null,
          emailEnabled: true,
          journeyVersions: [1, 3],
          ...(features === null ? {} : { accountFeatures: features }),
        });
      }
      if (/^\/api\/v[13]\/journey$/.test(url.pathname) && method === 'GET') return reply({ backup: null, revision: 0 });
      if (url.pathname.startsWith('/api/v1/ledger/')) {
        api.ledgerCalls += 1;
        let body = null;
        try { body = request.postDataJSON(); } catch {}
        const headers = Object.fromEntries(
          Object.entries(await request.allHeaders()).map(([key, value]) => [key.toLowerCase(), value]),
        );
        if (headers['x-mythseal-account'] !== USER.id) errors.push(`${name}: ${reqPath} without the account guard`);
        const answer = ledger.handle({ method, path: reqPath, headers, body });
        return route.fulfill({
          status: answer.status,
          contentType: typeof answer.body === 'string' ? 'text/html' : 'application/json',
          body: typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
        });
      }
      errors.push(`${name}: unexpected API request ${method} ${reqPath}`);
      return reply({ error: { code: 'not_found' } }, 404);
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const modules = [];
    page.on('request', request => {
      const reqPath = new URL(request.url()).pathname;
      if (reqPath.startsWith('/trading-post')) modules.push(reqPath);
    });
    page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
        errors.push(`${name}: console ${message.text()}`);
      }
    });
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && !url.pathname.startsWith('/api/') && response.status() >= 400) {
        errors.push(`${name}: ${response.status()} ${url.pathname}`);
      }
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('.game-dock').waitFor();
    return { page, api, modules, context };
  }

  async function newGatewayPage(browser, base, gatewayUrl, { actorId, servesAccount, size = 'mobile', name }) {
    const mobile = size === 'mobile';
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      reducedMotion: 'reduce',
      ...(mobile && !WEBKIT ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}),
    });
    contexts.push(context);
    const seed = createProfile({ now: new Date().toISOString() });
    await context.addInitScript(({ seed, key }) => {
      if (!localStorage.getItem('tp-smoke.seeded')) {
        localStorage.setItem('tp-smoke.seeded', 'true');
        localStorage.setItem(key, JSON.stringify(seed));
      }
    }, { seed, key: PROFILE_KEY });

    const origin = new URL(base).origin;
    const gatewayOrigin = gatewayUrl.origin;
    const gatewayUser = { id: actorId, email: 'gateway-smoke@example.invalid' };
    const api = { ledgerCalls: 0, paths: [], statuses: [] };

    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin && url.origin !== gatewayOrigin) {
        blocked.add(url.origin);
        return route.abort('blockedbyclient');
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const method = request.method(), reqPath = url.pathname + url.search;
      api.paths.push(`${method} ${reqPath}`);
      const reply = (body, status = 200) => route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'cache-control': 'no-store' },
        body: JSON.stringify(body),
      });

      if (!servesAccount && url.pathname === '/api/v1/account' && method === 'GET') {
        return reply({
          authenticated: true,
          user: gatewayUser,
          emailEnabled: true,
          journeyVersions: [1, 3],
          accountFeatures: OPEN,
        });
      }
      if (!servesAccount && /^\/api\/v[13]\/journey$/.test(url.pathname) && method === 'GET') {
        return reply({ backup: null, revision: 0 });
      }

      if (url.pathname.startsWith('/api/v1/ledger/') || servesAccount) {
        if (url.pathname.startsWith('/api/v1/ledger/')) api.ledgerCalls += 1;
        const rawHeaders = await request.allHeaders();
        const lowerHeaders = Object.fromEntries(
          Object.entries(rawHeaders).map(([key, value]) => [key.toLowerCase(), value]),
        );
        if (url.pathname.startsWith('/api/v1/ledger/') && lowerHeaders['x-mythseal-account'] !== actorId) {
          errors.push(`${name}: ${reqPath} missing X-Mythseal-Account=${actorId}`);
        }
        const forwardHeaders = buildGatewayForwardHeaders(lowerHeaders, {
          gatewayOrigin,
          actorId: servesAccount ? null : actorId,
        });
        const bodyText = ['GET', 'HEAD'].includes(method) ? undefined : (request.postData() ?? '');
        const upstream = await fetch(`${gatewayOrigin}${reqPath}`, {
          method,
          headers: forwardHeaders,
          body: bodyText,
        });
        const resBody = Buffer.from(await upstream.arrayBuffer());
        api.statuses.push(`${method} ${url.pathname} -> ${upstream.status}`);
        return route.fulfill({
          status: upstream.status,
          contentType: upstream.headers.get('content-type') || 'application/json',
          headers: { 'cache-control': 'no-store' },
          body: resBody,
        });
      }

      errors.push(`${name}: unexpected API request ${method} ${reqPath}`);
      return reply({ error: { code: 'not_found' } }, 404);
    });

    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const modules = [];
    page.on('request', request => {
      const reqPath = new URL(request.url()).pathname;
      if (reqPath.startsWith('/trading-post')) modules.push(reqPath);
    });
    page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
        errors.push(`${name}: console ${message.text()}`);
      }
    });
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && !url.pathname.startsWith('/api/') && response.status() >= 400) {
        errors.push(`${name}: ${response.status()} ${url.pathname}`);
      }
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('.game-dock').waitFor();
    return { page, api, modules, context };
  }

  async function openTradingPost(page, modules, label) {
    await page.locator('.game-dock [data-action="market"]').click();
    assert.deepEqual(modules, [], 'the screen is not requested before it is opened');
    // The entry is the last item of 商旅's paged stock: reach it through the tab and the pager, as a player does.
    const entry = page.locator('main [data-action="trading-post-open"]');
    await revealViewportItem(page, entry);
    const box = await entry.boundingBox();
    assert.ok(box && box.height >= 43.5 && box.width >= 43.5, `the 市集 entry is a 44 px target: ${JSON.stringify(box)}`);
    await look(page, `entry-${label}`);
    await entry.click();
    await surface(page).waitFor();
    await page.locator('#overlay-root [data-trading-post] .tp-heading').waitFor();
    assert.ok(modules.includes('/trading-post-ui.mjs'), 'the screen loads when opened');
  }

  async function scenarioClosed(browser, base, size) {
    const ledger = createFakeLedger({ open: false, closedAnswer: { status: 404, body: { error: { code: 'not_found', message: 'This account endpoint does not exist.' } } } });
    const { page, api, modules } = await newPage(browser, base, { ledger, size, name: `closed-${size}` });
    await openTradingPost(page, modules, size);
    await idle(page);
    assert.match(await surface(page).innerText(), /萬象集市尚未開放。你的旅程不受影響。/);
    assert.equal(await page.locator('#overlay-root [role="alert"]').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.closest('#overlay-root') !== null), true, 'focus is in the dialog');
    await look(page, `closed-${size}`);
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({ state: 'detached' });
    assert.equal(api.ledgerCalls, 1, 'one look at the account, nothing more');
    passed(`${size}: closed after the entry showed (the ledger answers 404 not_found while GET account said open) is calm, lazy-loaded, and Escape closes it`);
  }

  async function scenarioSignedOut(browser, base, size) {
    const ledger = createFakeLedger({ starter: true });
    const { page, api, modules } = await newPage(browser, base, { ledger, signedIn: false, size, name: `signed-out-${size}` });
    await openTradingPost(page, modules, size);
    await idle(page);
    assert.match(await surface(page).innerText(), /登入後即可使用萬象集市/);
    await look(page, `signed-out-${size}`);
    assert.equal(api.ledgerCalls, 0, 'signed out: no ledger request');
    await page.locator('#overlay-root [data-action="account-open"]').click();
    await dialog(page).waitFor({ state: 'detached' });
    await page.locator('[data-account-form="email"]').waitFor({ state: 'attached' });
    passed(`${size}: open (tradingPost true) and signed out, 市集 shows the entry; the screen shows 旅程閣 sign-in, makes no ledger request, and its button leads to 旅程閣`);
  }

  async function scenarioFlow(browser, base, size) {
    const ledger = createFakeLedger({ coins: 200 });
    const { page, api, modules } = await newPage(browser, base, { ledger, size, name: `flow-${size}` });
    await openTradingPost(page, modules, size);
    await idle(page);
    assert.match(await surface(page).innerText(), /領取 8 張起始戰卡（出戰牌組，不可交易）。開設滿 24 小時後才可上架與購入。/);
    await look(page, `starter-${size}`);
    await tp(page, 'starter').click();
    await page.locator('#overlay-root [data-viewport-module="status"]').waitFor({ state: 'attached' });
    await idle(page);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('h2[data-tp-focus="heading"]')), true, 'the heading takes focus on first load');
    assert.match(await surface(page).innerText(), /集市金幣/);
    const status = await page.locator('#overlay-root [data-viewport-module="status"]').innerText();
    assert.match(status, /集市行囊開設滿 24 小時後，才可上架與購入。/, 'straight after the starter, 狀態 states the rule');
    assert.doesNotMatch(status, /一切就緒|可以交易/);
    await look(page, `status-${size}`);

    await tab(page, 'daily').click();
    await tp(page, 'claim').click();
    await page.locator('#overlay-root .tp-receipt[data-tp-focus="receipt"]').waitFor();
    await idle(page);
    const receipt = await page.locator('#overlay-root .tp-receipt').innerText();
    assert.match(receipt, /\+100 集市金幣/);
    assert.match(receipt, /下次可領 .+（UTC 00:00）/);
    assert.equal(await page.locator('#overlay-root .tp-receipt .tp-tile').count(), 3);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.tp-receipt')), true, 'focus moves to the receipt');
    await look(page, `claim-${size}`);

    await tab(page, 'sell').click();
    await page.locator('#overlay-root input[name="tp-asset"]').first().check();
    const price = page.locator('#tp-price');
    await price.fill('19');
    assert.match(await page.locator('#tp-price-fee').innerText(), /最低售價為 20/);
    assert.equal(await page.locator('#overlay-root [data-tp-submit]').isDisabled(), true);
    await price.fill('150');
    assert.equal(await page.locator('#tp-price-fee').innerText(), '5% 契稅 7 會燒毀 · 實得 143');
    await page.locator('#overlay-root [data-tp-submit]').click();
    assert.match(await page.locator('#overlay-root .tp-confirm').innerText(), /確認以 150 集市金幣上架/);
    await tp(page, 'list-confirm').click();
    await page.locator('#overlay-root .tp-live', { hasText: '已上架' }).waitFor();
    await idle(page);
    assert.match(await page.locator('#overlay-root .tp-live').innerText(), /售價 150 集市金幣/);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.tp-live[role="status"]')), true, 'focus moves to the outcome');
    await look(page, `listed-${size}`);

    await tab(page, 'mine').click();
    const cancel = page.locator('#overlay-root [data-tp-action="cancel"]').first();
    await cancel.click();
    await page.locator('#overlay-root .tp-live', { hasText: '已撤回' }).waitFor();
    await idle(page);
    assert.match(await page.locator('#overlay-root .tp-live').innerText(), /戰卡回到集市行囊。/);

    await tab(page, 'stalls').click();
    const listText = await page.locator('#overlay-root [data-viewport-module="stalls"]').innerText();
    assert.match(listText, /旅人/, 'a free-text handle reads 旅人');
    assert.doesNotMatch(listText, /evil\.example|free coins/);
    await tp(page, 'buy', 'ms-trade-000101').click();
    assert.match(await page.locator('#overlay-root .tp-confirm').innerText(), /確認以 60 集市金幣購入？購入後 24 小時內不可再上架。/);
    await look(page, `buy-confirm-${size}`);
    await tp(page, 'buy-confirm').click();
    await page.locator('#overlay-root .tp-live', { hasText: '已購入' }).waitFor();
    await idle(page);
    assert.match(await page.locator('#overlay-root .tp-live').innerText(), /戰卡已放入集市行囊。/);
    await look(page, `bought-${size}`);

    assert.ok(api.paths.every(reqPath => !WALLET_OR_SEAL.test(reqPath)), 'no wallet or seal request');
    assert.doesNotMatch(await surface(page).innerText(), /wallet|錢包|封印|上鏈|0x[0-9a-f]{6}/i);
    await page.goBack();
    await dialog(page).waitFor({ state: 'detached' });
    const after = api.ledgerCalls;
    await page.waitForTimeout(1500);
    assert.equal(api.ledgerCalls, after, 'no ledger request after the dialog closes');
    passed(`${size}: starter → claim (3-card receipt) → list → cancel → buy, focus follows each outcome, Back closes it, nothing polls after`);
  }

  async function scenarioHolds(browser, base, size) {
    const tradableAt = new Date(FIXED_NOW + (21 * 60 + 30) * 60_000).toISOString();
    const ledger = createFakeLedger({ starter: true, coins: 500, tradableAt });
    const { page, modules } = await newPage(browser, base, { ledger, size, name: `holds-${size}` });
    await openTradingPost(page, modules, size);
    await page.locator('#overlay-root [data-viewport-module="stalls"]').waitFor({ state: 'attached' });
    await idle(page);
    await tab(page, 'stalls').click();
    await tp(page, 'buy', 'ms-trade-000101').click();
    await tp(page, 'buy-confirm').click();
    await idle(page);
    assert.match(await page.locator('#overlay-root .tp-live').innerText(), /集市行囊開設未滿 24 小時/);
    await tab(page, 'status').click();
    const timer = page.locator('#overlay-root [role="timer"]');
    assert.match(await timer.innerText(), /還需 21 小時 30 分 · 可於 .+ 開始交易/);
    await look(page, `too-new-${size}`);
    // Close and reopen: the page remembers the wait, so the countdown is back without another refused write.
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({ state: 'detached' });
    const writes = ledger.calls.filter(call => call.method !== 'GET').length;
    const entry = page.locator('main [data-action="trading-post-open"]');
    await revealViewportItem(page, entry);
    await entry.click();
    await page.locator('#overlay-root [data-viewport-module="status"]').waitFor({ state: 'attached' });
    await idle(page);
    await tab(page, 'status').click();
    assert.match(await timer.innerText(), /還需 21 小時 30 分 · 可於 .+ 開始交易/, 'the reopened dialog keeps the countdown');
    assert.equal(ledger.calls.filter(call => call.method !== 'GET').length, writes, 'reopened without another write');
    ledger.config.region = true;
    await tab(page, 'daily').click();
    await tp(page, 'claim').click();
    await idle(page);
    assert.match(await page.locator('#overlay-root .tp-live').innerText(), /歐盟及歐洲經濟區/);
    assert.equal(await tp(page, 'claim').isDisabled(), true);
    await look(page, `region-${size}`);
    passed(`${size}: too new shows a countdown timer that survives closing and reopening; the region hold is a plain message and holds the claim`);
  }

  // The owner's choice of 2026-12-10: while GET account does not say the Trading Post is open, 市集
  // has no entry, the screen is never loaded, and a forged trading-post-open action opens nothing.
  async function scenarioHidden(browser, base, size, [label, features]) {
    const ledger = createFakeLedger({ starter: true });
    const { page, api, modules } = await newPage(browser, base, { ledger, signedIn: false, features, size, name: `hidden-${label}-${size}` });
    const looked = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/account');
    await page.locator('.game-dock [data-action="market"]').click();
    await looked;
    await page.locator('main [data-viewport-list="market-stock"]').waitFor({ state: 'attached' });
    await viewportFrames(page);
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-action="trading-post-open"]').count(), 0, `${label}: no 萬象集市 entry`);
    assert.doesNotMatch(await page.locator('main').innerText(), /萬象集市/);
    // Leave 市集 and come back: it asked once this page and does not ask again.
    await page.locator('.game-dock [data-action="home"]').click();
    await page.locator('.game-dock [data-action="market"]').click();
    await page.locator('main [data-viewport-list="market-stock"]').waitFor({ state: 'attached' });
    await page.waitForTimeout(200);
    assert.equal(api.paths.filter(reqPath => reqPath === 'GET /api/v1/account').length, 1, '市集 asks once a page');
    assert.equal(await page.locator('[data-action="trading-post-open"]').count(), 0);
    // openTradingPost refuses too: a trading-post-open button put into the page opens no dialog and loads nothing.
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.type = 'button'; button.dataset.action = 'trading-post-open'; button.textContent = '萬';
      document.querySelector('main').append(button);
      button.click();
    });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#overlay-root [data-trading-post]').count(), 0, 'no 萬象集市 dialog');
    assert.deepEqual(modules, [], 'the screen is never requested');
    assert.equal(api.ledgerCalls, 0, 'no ledger request');
    await look(page, `hidden-${label}-${size}`);
    passed(`${size}: ${label} hides the 萬象集市 entry, 市集 asks GET account once, and openTradingPost opens nothing`);
  }

  async function scenarioLiveGateway(browser, base, gatewayUrl, actorId, capabilities) {
    const gatewayStats = { ledgerCalls: 0, statuses: [], actionsExecuted: [] };

    // 1. Mobile 390x844 full live-gateway pass.
    {
      const { page, api, modules } = await newGatewayPage(browser, base, gatewayUrl, {
        actorId,
        servesAccount: capabilities.servesAccount,
        size: 'mobile',
        name: 'live-gateway-mobile',
      });
      await openTradingPost(page, modules, 'gateway-mobile');
      await idle(page);

      if (await tp(page, 'starter').count()) {
        await tp(page, 'starter').click();
        await page.locator('#overlay-root [data-viewport-module="status"]').waitFor({ state: 'attached' });
        await idle(page);
        gatewayStats.actionsExecuted.push('starter');
      }
      assert.match(await surface(page).innerText(), /集市金幣/);
      await look(page, 'gateway-status-mobile');

      // Exercise daily claim against the live gateway if unclaimed today.
      await tab(page, 'daily').click();
      await idle(page);
      const claimBtn = tp(page, 'claim');
      if (await claimBtn.count() && await claimBtn.isEnabled()) {
        await claimBtn.click();
        await page.locator('#overlay-root .tp-receipt[data-tp-focus="receipt"]').waitFor();
        await idle(page);
        const receipt = await page.locator('#overlay-root .tp-receipt').innerText();
        assert.match(receipt, /\+100 集市金幣/);
        assert.equal(await page.locator('#overlay-root .tp-receipt .tp-tile').count(), 3);
        gatewayStats.actionsExecuted.push('daily-claim');
      }
      await look(page, 'gateway-daily-mobile');

      // Exercise live stalls overview from real HTTP GET /api/v1/ledger/market/overview.
      await tab(page, 'stalls').click();
      await idle(page);
      const stallsPanel = page.locator('#overlay-root [data-viewport-module="stalls"]');
      assert.match(await stallsPanel.innerText(), /旅人攤位/);
      const listingCount = await stallsPanel.locator('.tp-listing').count();
      assert.ok(listingCount >= 1, `expected >= 1 live listing from ${gatewayUrl.origin}, got ${listingCount}`);
      const enabledBuy = stallsPanel.locator('[data-tp-action="buy"]:not([disabled])').first();
      if (await enabledBuy.count()) {
        await enabledBuy.click();
        await tp(page, 'buy-confirm').click();
        await page.locator('#overlay-root .tp-live', { hasText: '已購入' }).waitFor();
        await idle(page);
        gatewayStats.actionsExecuted.push('buy');
      }
      await look(page, 'gateway-stalls-mobile');

      // Exercise 我的 and 上架 tabs (verifying zero overflow & live listable state).
      await tab(page, 'mine').click();
      await look(page, 'gateway-mine-mobile');
      await tab(page, 'sell').click();
      await look(page, 'gateway-sell-mobile');

      // Security & isolation checks: zero wallet/seal endpoints or Web3 UI copy.
      assert.ok(api.paths.every(reqPath => !WALLET_OR_SEAL.test(reqPath)), 'no wallet or seal request');
      assert.doesNotMatch(await surface(page).innerText(), /wallet|錢包|封印|上鏈|0x[0-9a-f]{6}/i);
      assert.ok(api.ledgerCalls >= 3, `expected >= 3 live gateway ledger HTTP calls, saw ${api.ledgerCalls}`);

      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'detached' });
      const afterClose = api.ledgerCalls;
      await page.waitForTimeout(1000);
      assert.equal(api.ledgerCalls, afterClose, 'no ledger request after the dialog closes');

      gatewayStats.ledgerCalls += api.ledgerCalls;
      gatewayStats.statuses.push(...api.statuses);
      passed(`mobile live-gateway (${gatewayUrl.origin}): lazy-load → live account/daily/stalls (${listingCount} listings, actions: ${gatewayStats.actionsExecuted.join(', ') || 'read-only'}), zero Web3 copy, Escape closes without trailing polls`);
    }

    // 2. Desktop 1280x800 live-gateway layout & overview verification.
    {
      const { page, api, modules } = await newGatewayPage(browser, base, gatewayUrl, {
        actorId,
        servesAccount: capabilities.servesAccount,
        size: 'desktop',
        name: 'live-gateway-desktop',
      });
      await openTradingPost(page, modules, 'gateway-desktop');
      await idle(page);
      assert.match(await surface(page).innerText(), /集市金幣/);
      await look(page, 'gateway-status-desktop');
      await tab(page, 'stalls').click();
      await look(page, 'gateway-stalls-desktop');
      await tab(page, 'mine').click();
      await look(page, 'gateway-mine-desktop');
      await tab(page, 'sell').click();
      await look(page, 'gateway-sell-desktop');
      assert.ok(api.paths.every(reqPath => !WALLET_OR_SEAL.test(reqPath)), 'no wallet or seal request');
      assert.doesNotMatch(await surface(page).innerText(), /wallet|錢包|封印|上鏈|0x[0-9a-f]{6}/i);
      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'detached' });
      gatewayStats.ledgerCalls += api.ledgerCalls;
      gatewayStats.statuses.push(...api.statuses);
      passed(`desktop live-gateway (${gatewayUrl.origin}): all tabs render cleanly with zero overflow over real HTTP`);
    }

    return gatewayStats;
  }

  const server = await startServer(config.gameUrl);
  await mkdir(OUTPUT, { recursive: true });
  const engine = WEBKIT ? playwright.webkit : playwright.chromium;
  const browser = await engine.launch({
    headless: true,
    ...(!WEBKIT && existsSync(chrome) ? { executablePath: chrome } : {}),
  });

  try {
    if (config.gatewayUrl) {
      const capabilities = await probeGatewayCapabilities(config.gatewayUrl);
      const gatewayStats = await scenarioLiveGateway(browser, server.base, config.gatewayUrl, config.actor, capabilities);
      assert.deepEqual(errors, [], 'browser errors, unexpected API requests or failed static files');
      console.log(JSON.stringify({
        ok: true,
        mode: 'live-gateway',
        browser: WEBKIT ? 'webkit' : 'chromium',
        gameUrl: server.base,
        gatewayUrl: config.gatewayUrl.origin,
        actor: config.actor,
        gatewayCapabilities: capabilities,
        ledgerCalls: gatewayStats.ledgerCalls,
        actionsExecuted: gatewayStats.actionsExecuted,
        evidence: 'Loopback game server + real HTTP loopback gateway (zero createFakeLedger mock); no hosted service.',
        checks,
        screenshots,
        externalOriginsBlocked: blocked.size,
      }, null, 2));
    } else {
      for (const size of ['mobile', 'desktop']) {
        for (const variant of [['tradingPost-false', { ...CONTROLS_OFF, tradingPost: false }], ['no-tradingPost', CONTROLS_OFF], ['no-accountFeatures', null]]) {
          await scenarioHidden(browser, server.base, size, variant);
        }
        await scenarioClosed(browser, server.base, size);
        await scenarioSignedOut(browser, server.base, size);
        await scenarioFlow(browser, server.base, size);
        await scenarioHolds(browser, server.base, size);
      }
      assert.deepEqual(errors, [], 'browser errors, unexpected API requests or failed static files');
      console.log(JSON.stringify({
        ok: true,
        mode: 'scripted',
        browser: WEBKIT ? 'webkit' : 'chromium',
        evidence: 'Loopback server and a scripted ledger behind context.route; no hosted service.',
        checks,
        screenshots,
        externalOriginsBlocked: blocked.size,
      }, null, 2));
    }
  } catch (error) {
    console.error(JSON.stringify({ ok: false, mode: config.mode, passed: checks, errors, error: error.stack }, null, 2));
    process.exitCode = 1;
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()));
    await browser.close();
    server.stop();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = parseTradingPostSmokeArgs(process.argv.slice(2), process.env);
  await runTradingPostSmoke(config);
}
