/** Playwright headless Chromium smoke test for /market-proto.html (Desktop 1280x800 + Mobile 390x844).
 * Exercises cross-platform persona switching (iOS <-> Steam <-> Web), provenance modal, Buy Now,
 * Friend Trade Code 0%-fee swap, Want Board fulfill, policy banner isolation, and zero overflow/errors. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = 18792;
const PAGE_URL = `http://127.0.0.1:${PORT}/market-proto.html`;

async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(PAGE_URL);
      if (res.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Preview server did not start in time');
}

async function run() {
  const srv = spawn('python3', ['tools/serve.py', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  let browser;
  try {
    await waitReady();
    const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });

    // 1. Desktop 1280x800 end-to-end interaction verification.
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
    page.on('response', r => { if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`); });

    await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.stall-card');

    // Verify iOS persona sees zero blockchain/Web-only seal notice.
    const iosText = await page.locator('.policy-banner').innerText();
    assert.match(iosText, /零加密貨幣/);

    // Switch to Web persona -> verify Web-only Seal policy notice appears, then switch back to iOS.
    await page.click('[data-actor="web-player"]');
    await page.click('[data-tab="bag"]');
    assert.match(await page.locator('main').innerText(), /MythsealCardsV1/);
    await page.click('[data-actor="ios-player"]');
    await page.click('[data-tab="bag"]');
    assert.doesNotMatch(await page.locator('main').innerText(), /MythsealCardsV1/);

    // Open Provenance modal and close it cleanly.
    await page.click('[data-tab="stalls"]');
    await page.locator('[data-action="inspect-provenance"]').first().click();
    await page.waitForSelector('.provenance-list li');
    await page.click('.modal-close');

    // iOS player buys Steam player's Lv.4 白骨精 stall atomically.
    await page.locator('[data-action="buy-listing"]').first().click();
    assert.match(await page.locator('.audit-bar').innerText(), /靈幣與卡牌唯一持有嚴格守恆/);
    assert.match(await page.locator('.history-strip').innerText(), /steam->ios/);

    // iOS player fulfills Steam player's Want Order (觀音 AA Lv.2+)!
    await page.click('[data-tab="wants"]');
    await page.locator('[data-action="fulfill-want"]').first().click();
    assert.match(await page.locator('.history-strip').innerText(), /ios->steam/);

    // iOS player redeems Steam player's pre-filled Cross-Platform Friend Trade Code (0% fee)!
    await page.click('[data-tab="barter"]');
    await page.click('#friend-code-redeem-form button[type="submit"]');
    assert.match(await page.locator('.history-strip').innerText(), /steam<->ios/);
    assert.match(await page.locator('.audit-bar').innerText(), /成交筆數 3/);

    // Audio toggle button flips aria-pressed cleanly without audio context errors.
    const audioBtn = page.locator('[data-action="toggle-audio"]');
    const beforePressed = await audioBtn.getAttribute('aria-pressed');
    await audioBtn.click();
    assert.notEqual(await audioBtn.getAttribute('aria-pressed'), beforePressed);

    // Market Pulse tab: run 1-click cross-platform + wash-defense stress wave and verify reference table & flow bars!
    await page.click('[data-tab="pulse"]');
    await page.click('[data-action="simulate-wave"]');
    await page.waitForSelector('.ref-table tbody tr');
    await page.waitForSelector('.flow-row');
    const pulseText = await page.locator('main').innerText();
    assert.match(pulseText, /已隔離 2 筆/, 'Wash-defense pill must confirm both reciprocal wash legs quarantined');
    assert.match(await page.locator('.audit-bar').innerText(), /靈幣與卡牌唯一持有嚴格守恆/);

    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(desktopOverflow <= 1, `Desktop overflow: ${desktopOverflow}px`);

    // 2. Mobile Portrait 390x844 layout & zero-overflow check across ALL 5 tabs (including populated Market Pulse!).
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobile.on('pageerror', e => errors.push(`mobile pageerror: ${e.message}`));
    mobile.on('console', m => { if (m.type() === 'error') errors.push(`mobile console.error: ${m.text()}`); });
    mobile.on('response', r => { if (r.status() >= 400) errors.push(`mobile http ${r.status()} ${r.url()}`); });

    await mobile.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.stall-card');
    for (const tab of ['stalls', 'barter', 'wants', 'bag', 'pulse']) {
      await mobile.click(`[data-tab="${tab}"]`);
      if (tab === 'pulse') {
        await mobile.click('[data-action="simulate-wave"]');
        await mobile.waitForSelector('.ref-table tbody tr');
      }
      const ov = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov <= 1, `Mobile overflow on tab ${tab}: ${ov}px`);
    }

    // 3. Live Market Dev Server (/api/v1/dev/health + /api/v1/ledger/market/overview + ?api=1 badge).
    const { startMarketDevServer } = await import('./market-dev-server.mjs');
    const devSrv = await startMarketDevServer({ port: PORT + 1 });
    try {
      const healthRes = await fetch(`${devSrv.origin}/api/v1/dev/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.backend, 'memory');

      const ovRes = await fetch(`${devSrv.origin}/api/v1/ledger/market/overview`, {
        headers: { 'x-dev-actor': 'ios-player' },
      });
      assert.equal(ovRes.status, 200);
      const ov = await ovRes.json();
      assert.ok(ov.listings.length >= 2);
      assert.equal(ov.audit.coinsConserved, true);

      const apiPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      apiPage.on('pageerror', e => errors.push(`api pageerror: ${e.message}`));
      apiPage.on('response', r => { if (r.status() >= 400) errors.push(`api http ${r.status()} ${r.url()}`); });
      await apiPage.goto(`${devSrv.origin}/market-proto.html?api=1`, { waitUntil: 'networkidle' });
      await apiPage.waitForFunction(() => document.body.innerText.includes('LIVE API (MEMORY)'));
      await apiPage.close();
    } finally {
      await devSrv.stop();
    }

    assert.deepEqual(errors, [], `Browser errors observed: ${errors.join('; ')}`);
    console.log('READY: /market-proto.html + Market Pulse + market-dev-server verified on Desktop 1280x800 + Mobile 390x844 (0 errors, 0 overflow, wash quarantine & live API confirmed)');
  } finally {
    if (browser) await browser.close();
    srv.kill('SIGTERM');
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
