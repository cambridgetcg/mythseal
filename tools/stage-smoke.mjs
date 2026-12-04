/**
 * Headless Playwright strict-CSP smoke for Sanctuary <-> /stage.html unification
 * (docs/STAGE-V1-PLAN.md Phase 1.5, PLATFORM-AUTH-DESIGN-2026-12.md §7.2).
 *
 * Serves the repository over loopback with the EXACT production hosting/_headers strict CSP
 * (`script-src 'self'`, zero `'unsafe-eval'`, zero `blob:` workers) unless GAME_URL is provided.
 * Verifies:
 *   1. Sanctuary (#sanctuary-stage-link) -> /stage.html?mode=map doorway & Playmat/Sleeve sync
 *   2. World Atlas (map), live Battle Altar clash (battle), and Booster Pack Ripper (pack)
 *   3. Bidirectional cosmetic sync (Stage -> Sanctuary) and #stage-sanctuary-link return
 *   4. Desktop (1440x900), Mobile Portrait (390x844 + iOS safe-area insets), Narrow (302x640),
 *      and Landscape (844x390) ergonomics with 0 CSP violations and 0 page errors.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProfile, hydrateProfile, PROFILE_KEY } from '../progression.mjs';
import { COSMETIC_STORAGE_KEY } from '../cultural-materials.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function readStrictCsp() {
  const headers = readFileSync(join(ROOT, 'hosting/_headers'), 'utf8');
  const match = headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m);
  if (!match) throw new Error('hosting/_headers missing Content-Security-Policy');
  return match[1].trim();
}

function startStaticServer(csp) {
  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    let rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
    if (!rel) rel = 'index.html';
    if (rel === 'api/v1/account') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ authenticated: false, user: null, emailEnabled: true }));
      return;
    }
    const target = resolve(ROOT, rel);
    if (!target.startsWith(ROOT) || !existsSync(target) || !statSync(target).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = extname(target);
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
    if (ext === '.html') headers['Content-Security-Policy'] = csp;
    res.writeHead(200, headers);
    res.end(readFileSync(target));
  });
  return new Promise((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

const engines = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const csp = readStrictCsp();
let serverHandle = null;
let baseOrigin = process.env.GAME_URL ? new URL(process.env.GAME_URL).origin : null;

if (baseOrigin) {
  const host = new URL(baseOrigin).hostname;
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    throw new Error('stage-smoke requires a loopback GAME_URL.');
  }
} else {
  serverHandle = await startStaticServer(csp);
  baseOrigin = serverHandle.origin;
}

const browser = await engines.chromium.launch({
  headless: true,
  ...(existsSync(chrome) && !process.env.PLAYWRIGHT_FORCE_BUNDLED ? { executablePath: chrome } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const cspViolations = [];
const pageErrors = [];
const httpErrors = [];

const seedProfile = hydrateProfile({
  ...createProfile({ now: '2026-12-04T12:00:00Z' }),
  coins: 1200,
  cleared: ['mist-gate'],
}, { now: '2026-12-04T12:00:00Z' });

async function newContext({ width, height, insets = null, seedCosmetics = null } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
  });
  await context.addInitScript(({ profileKey, profile, cosmeticKey, cosmetics, insetsData }) => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push(`${e.violatedDirective}:${e.blockedURI}`);
    });
    if (!localStorage.getItem('stage-smoke.seeded')) {
      localStorage.setItem('stage-smoke.seeded', '1');
      localStorage.setItem(profileKey, JSON.stringify(profile));
      if (cosmetics) localStorage.setItem(cosmeticKey, JSON.stringify(cosmetics));
    }
    if (insetsData) {
      const apply = () => {
        for (const [side, px] of Object.entries(insetsData)) {
          document.documentElement.style.setProperty(`--safe-area-inset-${side}`, `${px}px`);
        }
      };
      if (document.documentElement) apply();
      else document.addEventListener('readystatechange', apply, { once: true });
    }
  }, {
    profileKey: PROFILE_KEY,
    profile: seedProfile,
    cosmeticKey: COSMETIC_STORAGE_KEY,
    cosmetics: seedCosmetics,
    insetsData: insets,
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (err) => pageErrors.push(err.stack || err.message));
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().endsWith('/favicon.ico')) {
      httpErrors.push(`${res.status()} ${new URL(res.url()).pathname}`);
    }
  });
  return { context, page };
}

async function collectCsp(page) {
  const found = await page.evaluate(() => window.__cspViolations || []);
  cspViolations.push(...found);
}

try {
  // 1. Desktop (1440x900): Sanctuary doorway -> Stage Atlas -> Battle -> Pack -> Cosmetic sync -> Sanctuary return
  const desktop = await newContext({
    width: 1440,
    height: 900,
    seedCosmetics: { playmat: 'scroll', sleeve: 'westward-scroll', syncWithDeck: false },
  });
  try {
    const { page } = desktop;
    await page.goto(`${baseOrigin}/index.html`);
    await page.locator('.game-lobby').waitFor();

    const doorway = page.locator('#sanctuary-stage-link');
    await doorway.waitFor({ state: 'visible' });
    assert.equal(await doorway.getAttribute('href'), 'stage.html?mode=map');
    const doorBox = await doorway.boundingBox();
    assert.ok(doorBox && doorBox.height >= 44, `Sanctuary doorway touch target >= 44px (got ${doorBox?.height})`);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.playmat), 'scroll');

    // Click doorway into /stage.html?mode=map
    await Promise.all([
      page.waitForURL(/stage\.html\?mode=map/),
      doorway.click(),
    ]);
    await page.waitForFunction(() => Boolean(window.__mythsealStage && window.__mythsealStage.app?.canvas));

    const stageState = await page.evaluate(() => {
      const s = window.__mythsealStage;
      const canvas = s.app.canvas;
      return {
        mode: s.mode,
        paletteKey: s.paletteKey,
        sleeveKey: s.sleeveKey,
        coins: s.coins,
        hasMistGateClear: s.clearedNodes.has('mist-gate'),
        printsCount: s.collectedPrints.size,
        canvasW: canvas.width,
        canvasH: canvas.height,
        hasSessionLock: typeof s.withSessionLock === 'function',
      };
    });
    assert.equal(stageState.mode, 'map');
    assert.equal(stageState.paletteKey, 'scroll', 'Stage inherited Sanctuary playmat');
    assert.equal(stageState.sleeveKey, 'westward-scroll', 'Stage inherited Sanctuary sleeve');
    assert.equal(stageState.coins, 1200, 'Stage synced canonical v5 coins');
    assert.equal(stageState.hasMistGateClear, true, 'Stage synced canonical profile.cleared');
    assert.ok(stageState.printsCount >= 8, 'Stage hydrated owned prints from canonical v5 profile');
    assert.ok(stageState.canvasW > 0 && stageState.canvasH > 0, 'PixiJS WebGL canvas mounted');
    assert.equal(stageState.hasSessionLock, true, 'Stage exposes shared account session lock');
    console.log('PASS desktop Sanctuary -> Stage Atlas doorway, strict CSP boot & cosmetic/profile sync');

    // Switch to Battle Altar & commit one full round
    await page.locator('.stage-mode-switch [data-mode="battle"]').click();
    await page.waitForFunction(() => window.__mythsealStage.mode === 'battle' && window.__mythsealStage.playerCards.length >= 4);
    const beforeRound = await page.evaluate(() => ({
      round: window.__mythsealStage.state.round,
      handLen: window.__mythsealStage.playerCards.length,
    }));
    assert.equal(beforeRound.handLen, 5, 'v0.7 Ramp 5-Pick-4 deals 5 cards');

    await page.evaluate(async () => {
      const s = window.__mythsealStage;
      const card = s.playerCards.find((c) => !c.used);
      s._selectCard(card.card.id);
      s.draftPills = Math.min(2, s.state.player.pills);
      await s._commitPlayerMove();
    });
    const afterRound = await page.evaluate(() => ({
      round: window.__mythsealStage.state.round,
      historyLen: window.__mythsealStage.state.history.length,
    }));
    assert.ok(afterRound.historyLen >= 1 && afterRound.round >= 2, 'Live Stage battle round resolved cleanly');
    console.log('PASS desktop Battle Altar live clash round under strict CSP');

    // Switch to Booster Pack Ripper
    await page.locator('.stage-mode-switch [data-mode="pack"]').click();
    await page.waitForFunction(() => window.__mythsealStage.mode === 'pack' && window.__mythsealStage.packScene?.root?.visible);
    console.log('PASS desktop Booster Pack Ripper scene under strict CSP');

    // Equip Jade playmat in Stage binder -> verify synced back into Sanctuary on return!
    await page.locator('#stage-mat-trigger').click();
    await page.locator('[data-binder-tab="mats"]').click();
    await page.locator('[data-mat-select="jade"]').click();
    assert.equal(await page.evaluate(() => document.body.dataset.palette), 'jade');
    const savedCosmetics = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), COSMETIC_STORAGE_KEY);
    assert.equal(savedCosmetics.playmat, 'jade', 'Stage playmat change persisted to canonical mythseal_cosmetics_v1');

    await collectCsp(page);

    // Return to Sanctuary via #stage-sanctuary-link
    await page.locator('#mat-binder-close').click();
    await Promise.all([
      page.waitForURL(/index\.html/),
      page.locator('#stage-sanctuary-link').click(),
    ]);
    await page.locator('.game-lobby').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.playmat), 'jade', 'Sanctuary picked up Stage playmat choice');
    await collectCsp(page);
    console.log('PASS Stage -> Sanctuary return & bidirectional Playmat sync');
  } finally {
    await desktop.context.close();
  }

  // 2. Mobile Portrait (390x844 with iOS notch/home insets) + Narrow Folded Cover (302x640) + Landscape (844x390)
  for (const [label, width, height, insets] of [
    ['mobile-portrait-390x844', 390, 844, { top: 47, right: 0, bottom: 34, left: 0 }],
    ['narrow-cover-302x640', 302, 640, null],
    ['mobile-landscape-844x390', 844, 390, { top: 0, right: 44, bottom: 21, left: 44 }],
  ]) {
    const mob = await newContext({ width, height, insets });
    try {
      const { page } = mob;
      await page.goto(`${baseOrigin}/index.html`);
      await page.locator('.game-lobby').waitFor();
      const lobbyMetrics = await page.evaluate(() => {
        const link = document.getElementById('sanctuary-stage-link');
        const rect = link?.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          visible: Boolean(rect && rect.width > 0 && rect.height >= 44),
          rightClipped: Boolean(rect && rect.right > window.innerWidth + 1),
          width: rect?.width ?? 0,
          height: rect?.height ?? 0,
        };
      });
      assert.equal(lobbyMetrics.overflowX, false, `${label}: Sanctuary no horizontal overflow`);
      assert.equal(lobbyMetrics.visible, true, `${label}: #sanctuary-stage-link >= 44px (${lobbyMetrics.width}x${lobbyMetrics.height})`);
      assert.equal(lobbyMetrics.rightClipped, false, `${label}: #sanctuary-stage-link within viewport`);

      if (label !== 'narrow-cover-302x640') {
        await page.goto(`${baseOrigin}/stage.html?mode=map`);
        await page.waitForFunction(() => Boolean(window.__mythsealStage && window.__mythsealStage.app?.canvas));
        const stageMetrics = await page.evaluate(() => {
          const link = document.getElementById('stage-sanctuary-link');
          const rect = link?.getBoundingClientRect();
          return {
            topY: rect?.top ?? 0,
            leftX: rect?.left ?? 0,
            canvasW: window.__mythsealStage.app.canvas.width,
            canvasH: window.__mythsealStage.app.canvas.height,
          };
        });
        assert.ok(stageMetrics.canvasW > 0 && stageMetrics.canvasH > 0, `${label}: Stage WebGL canvas rendered`);
        if (insets?.top) assert.ok(stageMetrics.topY >= insets.top, `${label}: Stage top bar respects safe-area-inset-top (${stageMetrics.topY} >= ${insets.top})`);
        if (insets?.left) assert.ok(stageMetrics.leftX >= insets.left, `${label}: Stage left bar respects safe-area-inset-left (${stageMetrics.leftX} >= ${insets.left})`);
        // Verify clean destroy() teardown + wait past async round timers (360ms) to ensure zero post-destroy errors
        const destroyed = await page.evaluate(() => {
          window.__mythsealStage.destroy();
          return window.__mythsealStage._destroyed;
        });
        assert.equal(destroyed, true, `${label}: Stage destroy() teardown clean`);
        await page.waitForTimeout(450);
      }
      await collectCsp(page);
      console.log(`PASS ${label} Sanctuary doorway & Stage safe-area ergonomics`);
    } finally {
      await mob.context.close();
    }
  }

  assert.deepEqual(cspViolations, [], `Strict CSP violations detected: ${cspViolations.join('; ')}`);
  assert.deepEqual(pageErrors, [], `Page errors detected: ${pageErrors.join('; ')}`);
  assert.deepEqual(httpErrors, [], `HTTP >= 400 errors detected: ${httpErrors.join('; ')}`);
  console.log('ALL STAGE SMOKE CHECKS PASSED (0 CSP violations, 0 page errors, 0 HTTP errors)');
} finally {
  await browser.close();
  if (serverHandle) serverHandle.server.close();
}
