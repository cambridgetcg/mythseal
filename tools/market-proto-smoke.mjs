/** Playwright headless Chromium smoke test for /market-proto.html (Desktop 1280x800 + Mobile 390x844).
 * Exercises cross-platform persona switching (iOS <-> Steam <-> Web), provenance modal, Buy Now,
 * Friend Trade Code 0%-fee swap, Want Board fulfill, policy banner isolation, and zero overflow/errors. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PORT = Number(process.env.MARKET_SMOKE_PORT || 18792);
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

    // Switch to Web persona -> verify OW6 default-off hides wallet/seal UI unless ?seal=1 ->
    // list Tieshan AA at 240 (triggers iOS alert!) -> switch back to iOS and assert ZERO Web3 UI!
    await page.click('[data-actor="web-player"]');
    await page.click('[data-tab="bag"]');
    const webDefaultBagText = await page.locator('main').innerText();
    assert.doesNotMatch(webDefaultBagText, /MythsealCardsV1/);
    assert.equal(await page.locator('#web-wallet-link-form').count(), 0);
    assert.equal(await page.locator('[data-action="open-seal"]').count(), 0);
    // List Web player's Tieshan AA (first list-card-form defaults to 240 <= iOS's 280 alert!)
    await page.locator('.list-card-form button[type="submit"]').first().click();

    // Switch back to iOS persona -> verify ZERO Web3 UI, AND 5-tab dock badge lit up from the Price Alert!
    await page.click('[data-actor="ios-player"]');
    await page.click('[data-tab="bag"]');
    const iosBagText = await page.locator('main').innerText();
    assert.doesNotMatch(iosBagText, /MythsealCardsV1/);
    assert.doesNotMatch(iosBagText, /Base Sepolia/);
    assert.equal(await page.locator('[data-action="open-seal"]').count(), 0);
    await page.waitForSelector('.market-shell-dock .market-dock-count');

    // Open Alerts & Inbox tab -> verify Price Alert triggered -> mark all read -> dock count clears!
    await page.click('[data-tab="alerts"]');
    assert.match(await page.locator('main').innerText(), /到價提醒/);
    await page.click('[data-action="mark-all-read"]');
    assert.equal(await page.locator('.market-shell-dock .market-dock-count').count(), 0);

    // Open Provenance modal and close it cleanly.
    await page.click('[data-tab="stalls"]');
    await page.locator('[data-action="inspect-provenance"]').first().click();
    await page.waitForSelector('.provenance-list li');
    await page.click('.modal-close');

    // iOS player buys Steam player's Lv.4 白骨精 stall atomically.
    await page.locator('[data-action="buy-listing"]').first().click();
    assert.match(await page.locator('.audit-bar').innerText(), /靈幣與卡牌唯一持有嚴格守恆/);
    assert.match(await page.locator('.history-strip').innerText(), /->ios/);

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

    // Backpack upgrades: verify 依角色收納 character stacks, 靜心藏匣 Bulk Archive Drawer, Lv seal, and Card Passport valuation strip!
    await page.click('[data-tab="bag"]');
    await page.waitForSelector('.card-lv-seal');
    await page.waitForSelector('.card-xp-hairline');
    await page.waitForSelector('.archive-drawer');
    await page.click('[data-action="bag-layout"][data-layout="groups"]');
    await page.waitForSelector('.stack-count-badge');
    await page.click('[data-action="bag-layout"][data-layout="copies"]');

    // Public Trader Profile & Mutual Wishlist Matchmaking + Codex -> Market loop!
    await page.click('[data-tab="profile"]');
    await page.waitForSelector('.profile-hero-card');
    await page.waitForSelector('.showcase-grid');
    await page.waitForSelector('.codex-quick-grid');
    await page.click('[data-action="view-profile"][data-profile-id="steam-player"]');
    await page.waitForSelector('.profile-hero-card');

    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(desktopOverflow <= 1, `Desktop overflow: ${desktopOverflow}px`);

    // 1b. Explicit ?seal=1 preview opt-in (mirrors WALLET_SEAL_ENABLED="true"): Web persona exposes
    // simulated SIWE link + one-way Base Sepolia Seal modal, while iOS persona stays 100% Web3-free.
    const sealPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    sealPage.on('pageerror', e => errors.push(`seal pageerror: ${e.message}`));
    sealPage.on('console', m => { if (m.type() === 'error') errors.push(`seal console.error: ${m.text()}`); });
    sealPage.on('response', r => { if (r.status() >= 400) errors.push(`seal http ${r.status()} ${r.url()}`); });
    await sealPage.goto(`${PAGE_URL}?seal=1`, { waitUntil: 'networkidle' });
    await sealPage.waitForSelector('.stall-card');
    assert.match(await sealPage.locator('.policy-banner').innerText(), /零加密貨幣/);
    await sealPage.click('[data-actor="web-player"]');
    await sealPage.click('[data-tab="bag"]');
    assert.match(await sealPage.locator('main').innerText(), /MythsealCardsV1/);
    await sealPage.click('#web-wallet-link-form button[type="submit"]');
    assert.match(await sealPage.locator('main').innerText(), /0x70997970/);
    await sealPage.locator('[data-action="open-seal"]').first().click();
    await sealPage.waitForSelector('[data-action="confirm-seal"]');
    assert.match(await sealPage.locator('.modal').innerText(), /BASE SEPOLIA \(84532\)/);
    await sealPage.click('[data-action="confirm-seal"]');
    assert.match(await sealPage.locator('main').innerText(), /已封印上鏈/);
    await sealPage.click('[data-actor="ios-player"]');
    await sealPage.click('[data-tab="bag"]');
    const sealIosBagText = await sealPage.locator('main').innerText();
    assert.doesNotMatch(sealIosBagText, /MythsealCardsV1/);
    assert.doesNotMatch(sealIosBagText, /Base Sepolia/);
    assert.equal(await sealPage.locator('[data-action="open-seal"]').count(), 0);
    await sealPage.close();

    // 2. Mobile Portrait 390x844 layout & zero-overflow check across ALL 7 tabs (incl. Profile + Mutual Match Banner!)
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobile.on('pageerror', e => errors.push(`mobile pageerror: ${e.message}`));
    mobile.on('console', m => { if (m.type() === 'error') errors.push(`mobile console.error: ${m.text()}`); });
    mobile.on('response', r => { if (r.status() >= 400) errors.push(`mobile http ${r.status()} ${r.url()}`); });

    await mobile.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.stall-card');
    await mobile.waitForSelector('.market-shell-dock');
    for (const tab of ['stalls', 'barter', 'wants', 'bag', 'pulse', 'alerts', 'profile']) {
      await mobile.click(`[data-tab="${tab}"]`);
      if (tab === 'pulse') {
        await mobile.click('[data-action="simulate-wave"]');
        await mobile.waitForSelector('.ref-table tbody tr');
      }
      if (tab === 'profile') {
        await mobile.waitForSelector('.mutual-match-banner');
      }
      const ov = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov <= 1, `Mobile overflow on tab ${tab}: ${ov}px`);
    }

    // 3. Live Market Dev Server (/api/v1/dev/health + SSE /api/v1/ledger/market/stream + ?api=1 live badge).
    const { startMarketDevServer } = await import('./market-dev-server.mjs');
    const devSrv = await startMarketDevServer({ port: PORT + 1 });
    try {
      const healthRes = await fetch(`${devSrv.origin}/api/v1/dev/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.backend, 'memory');
      assert.equal(health.sse, true);

      // Verify live SSE stream emits 'ready' and delivers 'market_event' when an alert matches!
      const sseController = new AbortController();
      const sseRes = await fetch(`${devSrv.origin}/api/v1/ledger/market/stream?actor=ios-player`, {
        signal: sseController.signal,
      });
      assert.equal(sseRes.status, 200);
      assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      let sseBuf = '';
      const readUntil = async needle => {
        for (let i = 0; i < 20 && !sseBuf.includes(needle); i++) {
          const chunk = await reader.read();
          if (chunk.done) break;
          sseBuf += decoder.decode(chunk.value, { stream: true });
        }
        assert.ok(sseBuf.includes(needle), `Expected SSE stream to contain "${needle}", got: ${sseBuf}`);
      };
      await readUntil('event: ready');

      // Post alert on ios-player, then buy/trigger via API to receive live SSE market_event!
      const alertPost = await fetch(`${devSrv.origin}/api/v1/ledger/market/alerts`, {
        method: 'POST',
        headers: {
          origin: devSrv.origin,
          'content-type': 'application/json',
          'x-dev-actor': 'ios-player',
          'idempotency-key': 'smoke-alert-1',
        },
        body: JSON.stringify({ templateId: 'tieshan', treatment: 'aa', maxPriceCoins: 300 }),
      });
      assert.equal(alertPost.status, 201);

      const ovRes = await fetch(`${devSrv.origin}/api/v1/ledger/market/overview`, {
        headers: { 'x-dev-actor': 'ios-player' },
      });
      assert.equal(ovRes.status, 200);
      const ov = await ovRes.json();
      assert.ok(ov.listings.length >= 2);
      assert.equal(ov.audit.coinsConserved, true);

      // Trigger a real stall sale on ios-player's listing so SSE pushes 'stall_sold' to ios-player!
      // Listings carry only the pseudonymous sellerPublicId (review T2), so find the stall that
      // tools/market-dev-server.mjs seeds for ios-player by its seeded note.
      const iosListing = ov.listings.find(l => l.note === 'Live API Seeded Stall');
      assert.ok(iosListing, "ios-player's seeded stall is in the overview");
      const buyTrigger = await fetch(`${devSrv.origin}/api/v1/ledger/market/listings/${iosListing.listingId}/buy`, {
        method: 'POST',
        headers: {
          origin: devSrv.origin,
          'content-type': 'application/json',
          'x-dev-actor': 'steam-player',
          'idempotency-key': 'smoke-buy-sse-1',
        },
        body: JSON.stringify({ platform: 'steam' }),
      });
      assert.equal(buyTrigger.status, 200);
      await readUntil('event: market_event');
      assert.ok(sseBuf.includes('stall_sold'), 'SSE stream must deliver real-time stall_sold event');
      sseController.abort();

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
    console.log('READY: /market-proto.html + 5-Tab Dock + Alerts/SSE + Web-Only Sepolia Seal verified on Desktop 1280x800 + Mobile 390x844 (0 errors, 0 overflow)');
  } finally {
    if (browser) await browser.close();
    srv.kill('SIGTERM');
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
