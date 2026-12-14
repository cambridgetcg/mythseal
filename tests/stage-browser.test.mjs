// Runs the real /stage.html in a headless browser and proves, at runtime, what
// tests/stage-sandbox.test.mjs proves from the source: the Stage is a sandbox (Decision 2 (a),
// decided by the owner on 2026-12-09, docs/GAME-DESIGN-V070.md §12). Every storage write the page
// makes, through any code path it takes, lands on the Stage's own key; the journey and every other
// real key stay byte-identical. The same run is the Stage's smoke test: it boots under the web's
// Content-Security-Policy on the classic rules (Decision 19 (a)), plays a round, finishes a match,
// toggles the lab rules, changes language, saves a Stage deck, opens a pack, clears an atlas
// encounter, changes the guide's form and resets the sandbox; and the rarest-pack showcase answers
// only to ?dev.
//
// The page is served from the web build's allowlist (hosting/public-assets.json) on 127.0.0.1, with
// every other origin blocked. It needs Chrome or Playwright's Chromium with WebGL: set CHROME_PATH
// to pick a browser. Where none can start (CI installs no browser), the test is skipped and says why.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RULES } from '../engine.mjs';
import { PROFILE_KEY, createProfile } from '../progression.mjs';
import { BATTLE_KEY, RECOVERY_KEY } from '../profile-store.mjs';
import { LOCALE_KEY } from '../i18n.mjs';
import { OATH_STORAGE_KEY } from '../story-journey.mjs';
import { COSMETIC_STORAGE_KEY } from '../cultural-materials.mjs';
import { GUIDE_KEY } from '../first-visit.mjs';
import { EXPERIENCE_KEY } from '../experience.mjs';
import { PUBLIC_FILES } from '../tools/build.mjs';
import { SANDBOX_KEY } from '../stage/sandbox.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const SEED_PATH = '/__stage-test-seed';
const TYPES = {
  html: 'text/html; charset=utf-8', mjs: 'text/javascript; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', woff2: 'font/woff2', mp3: 'audio/mpeg', ogg: 'audio/ogg',
};

/** The production Content-Security-Policy, as hosting/_headers sends it for every path. */
function webCsp() {
  const line = readFileSync(new URL('../hosting/_headers', import.meta.url), 'utf8')
    .split('\n').find((text) => text.trim().startsWith('Content-Security-Policy:'));
  assert.ok(line, 'hosting/_headers declares a Content-Security-Policy');
  return line.trim().slice('Content-Security-Policy:'.length).trim();
}

/** Serves the web build's allowlisted files, read-only, and a blank page used to seed storage. */
function startServer() {
  const allowed = new Set(PUBLIC_FILES);
  const csp = webCsp();
  const misses = [];
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const headers = { 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
    if (path === SEED_PATH) {
      response.writeHead(200, { ...headers, 'Content-Type': TYPES.html });
      response.end('<!doctype html><title>seed</title>');
      return;
    }
    const relative = path.replace(/^\/+/, '');
    if (request.method !== 'GET' || !allowed.has(relative)) {
      if (relative !== 'favicon.ico') misses.push(`${request.method} ${path}`);
      response.writeHead(404, headers);
      response.end();
      return;
    }
    const type = TYPES[relative.split('.').pop()] || 'application/octet-stream';
    response.writeHead(200, { ...headers, 'Content-Type': type });
    response.end(readFileSync(new URL(relative, `file://${root}`)));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, misses, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

/** Installed before any page script: records every storage-like write and CSP violation the page makes. */
function recordWrites() {
  const log = [];
  const cspLog = [];
  Object.defineProperty(window, '__stageTestWrites', { value: log });
  Object.defineProperty(window, '__stageTestCspViolations', { value: cspLog });
  document.addEventListener('securitypolicyviolation', (event) => {
    cspLog.push(`${event.violatedDirective || event.effectiveDirective}: ${event.blockedURI || '(inline)'}`);
  });
  const note = (entry) => log.push({ ...entry, page: location.pathname });
  for (const method of ['setItem', 'removeItem', 'clear']) {
    const original = Storage.prototype[method];
    Storage.prototype[method] = function patched(...args) {
      note({ store: this === window.localStorage ? 'localStorage' : 'sessionStorage', method, key: method === 'clear' ? '*' : String(args[0]) });
      return original.apply(this, args);
    };
  }
  if (window.IDBFactory) {
    for (const method of ['open', 'deleteDatabase']) {
      const original = IDBFactory.prototype[method];
      IDBFactory.prototype[method] = function patched(name, ...rest) {
        note({ store: 'indexedDB', method, key: String(name) });
        return original.call(this, name, ...rest);
      };
    }
  }
  const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
  Object.defineProperty(Document.prototype, 'cookie', {
    configurable: true,
    get() { return cookie.get.call(this); },
    set(value) { note({ store: 'cookie', method: 'set', key: String(value).split('=')[0] }); cookie.set.call(this, value); },
  });
  if (window.CacheStorage) {
    const original = CacheStorage.prototype.open;
    CacheStorage.prototype.open = function patched(name) {
      note({ store: 'caches', method: 'open', key: String(name) });
      return original.call(this, name);
    };
  }
  if (navigator.locks) {
    const original = LockManager.prototype.request;
    LockManager.prototype.request = function patched(name, ...rest) {
      note({ store: 'locks', method: 'request', key: String(name) });
      return original.call(this, name, ...rest);
    };
  }
}

/** A lived-in journey and every other key the Sanctuary or the account layer keeps. */
function seededRealKeys() {
  const profile = createProfile({ now: new Date('2026-12-09T12:00:00.000Z') });
  profile.coins = 4321;
  profile.xp = 777;
  profile.stats = { ...profile.stats, played: 9, won: 4 };
  return {
    [PROFILE_KEY]: JSON.stringify(profile),
    'shanhai.profile.v4': '{"legacy":true}',
    [BATTLE_KEY]: '{"battle":"in progress"}',
    [RECOVERY_KEY]: '{"recovery":true}',
    [LOCALE_KEY]: 'zh-Hant',
    [OATH_STORAGE_KEY]: 'poju',
    [COSMETIC_STORAGE_KEY]: '{"mat":"core"}',
    [GUIDE_KEY]: '{"seen":true}',
    [EXPERIENCE_KEY]: '{"motion":"reduced"}',
    'mythseal-stage-progress-v1': '{"coins":600,"cleared":["mist-gate"]}',
    'shanhai.stage.chronicler.v1': 'piying',
  };
}

async function launchBrowser() {
  let chromium;
  try {
    ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright'));
  } catch (error) {
    return { reason: `playwright is not installed (${error.message.split('\n')[0]})` };
  }
  const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  try {
    const browser = await chromium.launch({
      headless: true,
      args: ['--mute-audio'],
      ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    });
    return { browser };
  } catch (error) {
    return { reason: `no browser could start (${error.message.split('\n')[0]})` };
  }
}

test('the Stage page, run in a browser, writes only its sandbox key and plays on the classic rules', { timeout: 120_000 }, async (t) => {
  const { browser, reason } = await launchBrowser();
  if (!browser) {
    t.skip(reason);
    return;
  }
  const { server, misses, origin } = await startServer();
  const external = [];
  const pageErrors = [];
  const badResponses = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(`${origin}/`)) return route.continue();
      external.push(url);
      return route.abort();
    });
    await context.addInitScript(recordWrites);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('response', (response) => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`); });

    await page.goto(`${origin}${SEED_PATH}`);
    const hasWebGl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    });
    if (!hasWebGl) {
      t.skip('the browser has no WebGL, which the Stage needs');
      return;
    }
    const seed = seededRealKeys();
    // The sandbox already holds an LZ-01 playmat and sleeve, won before Decision 31 (a) hid them.
    const heldSandbox = JSON.stringify({ version: 1, mats: ['indigo'], sleeves: ['liaozhai-moon'] });
    await page.evaluate(({ entries, key, held }) => {
      localStorage.clear();
      for (const [name, value] of Object.entries(entries)) localStorage.setItem(name, value);
      localStorage.setItem(key, held);
    }, { entries: seed, key: SANDBOX_KEY, held: heldSandbox });

    const writes = [];
    const cspViolations = [];
    const collect = async () => {
      writes.push(...await page.evaluate(() => window.__stageTestWrites.slice()));
      cspViolations.push(...await page.evaluate(() => window.__stageTestCspViolations.slice()));
    };
    const stage = (fn, arg) => page.evaluate(fn, arg);
    const waitFor = (fn, arg, timeout = 20_000) => page.waitForFunction(fn, arg, { timeout });
    const sandbox = () => stage((key) => JSON.parse(localStorage.getItem(key) || 'null'), SANDBOX_KEY);
    const waitPlanning = () => waitFor(() => window.__mythsealStage?.phase === 'planning' && window.__mythsealStage.state?.status === 'playing');

    // Boot: the page says it is a sandbox and deals the classic rules.
    await page.goto(`${origin}/stage.html`);
    await waitPlanning();
    const boot = await stage(() => {
      const s = window.__mythsealStage;
      return {
        rules: s.rulesMode, hp: s.state.player.hp, pills: s.state.player.pills, oppPills: s.state.opponent.pills,
        hand: s.state.player.hand.length, devMode: s.devMode,
        rulesButton: document.getElementById('stage-rules').textContent, rulesPressed: document.getElementById('stage-rules').getAttribute('aria-pressed'),
        badge: document.getElementById('stage-sandbox-badge').textContent,
      };
    });
    assert.deepEqual(boot, {
      rules: 'classic', hp: RULES.life, pills: RULES.pills, oppPills: RULES.pills, hand: 4, devMode: false,
      rulesButton: '原規 · 12丹', rulesPressed: 'false', badge: '練習沙盒',
    });
    assert.equal(await page.locator('#stage-sandbox-badge').isVisible(), true);

    // One round played from the keyboard: pick the first card, add a pill, commit.
    const roundBefore = await stage(() => window.__mythsealStage.state.round);
    await page.keyboard.press('1');
    await page.keyboard.press('ArrowUp');
    await waitFor(() => window.__mythsealStage._canCommit());
    await page.keyboard.press('Enter');
    await waitFor((round) => {
      const s = window.__mythsealStage;
      return s.state.status !== 'playing' || (s.phase === 'planning' && s.state.round > round);
    }, roundBefore, 30_000);

    // The match ends the way every Stage match ends; the result goes to the sandbox only.
    await stage(() => {
      const s = window.__mythsealStage;
      s.roundSeq += 1; // stop the running round's timers
      s._showFinish({ ...s.state, status: 'finished', winner: 'player', opponent: { ...s.state.opponent, hp: 0 } });
    });
    let record = await sandbox();
    assert.equal(record.played, 1);
    assert.equal(record.won, 1);
    assert.ok(record.coins > 0, 'a win pays Stage coins');
    assert.match(await stage(() => window.__mythsealStage.finishOverlay.unlockNote.text), /只留在弈境/);

    // The lab rules are opt-in and labelled experimental; the toggle goes back to classic.
    await page.locator('#stage-rules').click();
    await waitFor(() => window.__mythsealStage.rulesMode === 'lab' && window.__mythsealStage.phase === 'planning' && window.__mythsealStage.state.player.hand.length === 5);
    assert.match(await page.locator('#stage-rules').textContent(), /^實驗/);
    assert.equal(await page.locator('#stage-rules').getAttribute('aria-pressed'), 'true');
    assert.equal(await stage(() => window.__mythsealStage.state.player.pills), 6);
    assert.equal((await sandbox()).ruleset, 'lab');
    await page.locator('#stage-rules').click();
    await waitFor(() => window.__mythsealStage.rulesMode === 'classic' && window.__mythsealStage.phase === 'planning' && window.__mythsealStage.state.player.hand.length === 4);
    assert.equal((await sandbox()).ruleset, 'classic');

    // Language: the Stage remembers its own choice and leaves the Sanctuary's alone. English and
    // 简体 are labelled a preview, with the labels from i18n.mjs (Decision 27 (b)).
    const labels = '繁體中文 / English (preview) / 简体中文（预览）';
    assert.equal(await page.locator('#stage-locale').getAttribute('title'), `切換語言 (L)：${labels}`);
    await page.locator('#stage-locale').click();
    assert.equal(await stage(() => window.__mythsealStage.locale), 'en');
    assert.equal((await sandbox()).locale, 'en');
    assert.equal(await page.locator('#stage-locale').getAttribute('title'), `Switch language (L): ${labels}`);
    await page.locator('#stage-locale').click();
    await page.locator('#stage-locale').click();
    assert.equal(await stage(() => window.__mythsealStage.locale), 'zh-Hant');

    // Decision 31 (a): the binder and the C key offer shipped sets only. The held LZ-01 keys stay
    // stored but are not shown, counted or equipped; asking for one shows the default.
    await page.keyboard.press('m');
    await page.locator('[data-binder-tab="mats"]').click();
    assert.deepEqual(await stage(() => [...document.querySelectorAll('[data-mat-select]')].map((el) => el.dataset.matSelect)), ['obsidian', 'scroll', 'vermilion', 'jade']);
    assert.equal(await page.locator('#mat-owned-count').textContent(), '弈席 3 / 4');
    await page.locator('[data-binder-tab="sleeves"]').click();
    assert.deepEqual(await stage(() => [...document.querySelectorAll('[data-sleeve-select]')].map((el) => el.dataset.sleeveSelect)), ['ming-gold', 'westward-scroll', 'fire-phoenix']);
    assert.equal(await page.locator('#mat-owned-count').textContent(), '卡背 2 / 3');
    await page.keyboard.press('Escape');
    const startMat = await stage(() => window.__mythsealStage.paletteKey);
    const cycled = [];
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('c');
      cycled.push(await stage(() => window.__mythsealStage.paletteKey));
    }
    assert.deepEqual([...cycled].sort(), ['jade', 'obsidian', 'scroll', 'vermilion']);
    assert.equal(cycled[3], startMat, 'the C key comes back round after the four shown playmats');
    assert.deepEqual(await stage(() => {
      const s = window.__mythsealStage;
      s.applyPalette('indigo');
      s.applySleeve('liaozhai-moon');
      return [s.paletteKey, s.sleeveKey, s.ownedMats.has('indigo'), s.ownedSleeves.has('liaozhai-moon')];
    }), ['obsidian', 'ming-gold', false, false]);
    assert.deepEqual([(await sandbox()).mats, (await sandbox()).sleeves], [['indigo'], ['liaozhai-moon']], 'the held keys stay stored');

    // A Stage deck, saved from the deckbuilder.
    await page.keyboard.press('d');
    await page.locator('#deck-save-apply').click();
    await waitPlanning();
    record = await sandbox();
    assert.equal(record.deck.length, RULES.deckSize);

    // A pack: tear, flip all, and the three cards join the sandbox. G does nothing without ?dev.
    await page.keyboard.press('p');
    await waitFor(() => window.__mythsealStage.mode === 'pack' && window.__mythsealStage.packScene.phase === 'sealed');
    await page.keyboard.press('g');
    assert.equal(await stage(() => window.__mythsealStage.packScene.forceGodNext), false);
    assert.equal(await stage(() => Boolean(window.__mythsealStage.packScene.godBtn)), false);
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'revealing');
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'complete');
    record = await sandbox();
    assert.equal(record.prints.reduce((sum, entry) => sum + entry.count, 0), 3);

    // The atlas: 執令者 heads it, the first encounter launches, and its clear stays on the Stage.
    await page.keyboard.press('w');
    await waitFor(() => window.__mythsealStage.mode === 'map');
    assert.match(await stage(() => window.__mythsealStage.mapScene.headerTitle.text), /執令者 · 弈境練習/);
    await stage(() => window.__mythsealStage.mapScene.setChroniclerForm('crane'));
    assert.equal((await sandbox()).chronicler, 'crane');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await waitFor(() => window.__mythsealStage.mode === 'battle' && window.__mythsealStage.activeEncounter && window.__mythsealStage.phase === 'planning');
    const encounter = await stage(() => window.__mythsealStage.activeEncounter.id);
    await stage(() => {
      const s = window.__mythsealStage;
      s.roundSeq += 1;
      s._showFinish({ ...s.state, status: 'finished', winner: 'player', opponent: { ...s.state.opponent, hp: 0 } });
    });
    record = await sandbox();
    assert.ok(record.cleared.includes(encounter), `${encounter} is cleared on the Stage`);
    assert.equal(record.played, 2);

    // Reset clears the sandbox and nothing else.
    await page.keyboard.press('m');
    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('#stage-sandbox-reset').click();
    await waitFor((key) => localStorage.getItem(key) === null || JSON.parse(localStorage.getItem(key)).played === 0, SANDBOX_KEY);
    await collect();

    // ?dev: the rarest-pack showcase exists, and its cards still go to the sandbox only.
    await page.goto(`${origin}/stage.html?dev=1&mode=pack`);
    await waitFor(() => window.__mythsealStage?.mode === 'pack' && window.__mythsealStage.packScene.phase === 'sealed');
    assert.equal(await stage(() => window.__mythsealStage.devMode), true);
    assert.equal(await stage(() => Boolean(window.__mythsealStage.packScene.godBtn)), true);
    await page.keyboard.press('g');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'revealing');
    assert.equal(await stage(() => window.__mythsealStage.packScene.currentPack.mode), 'god');
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'complete');
    record = await sandbox();
    assert.ok(record.prints.length > 0);

    // Clean WebGL teardown: destroy() stops the ticker, removes window/canvas/DOM listeners
    // (via AbortController) and leaves zero errors or stray writes after post-destroy clicks
    // and roundSeq-guarded timers settle.
    const destroyed = await stage(() => {
      window.__mythsealStage.destroy();
      window.__mythsealStage.destroy(); // idempotent
      return window.__mythsealStage._destroyed;
    });
    assert.equal(destroyed, true, 'Stage destroy() tears down cleanly');
    await page.locator('#stage-rematch').click();
    await page.locator('#stage-locale').click();
    await page.locator('#stage-mat-trigger').click();
    await page.waitForTimeout(450);
    await collect();

    // Every write went to the sandbox key; every real key is byte-identical; nothing else appeared.
    const stageWrites = writes.filter((entry) => entry.page === '/stage.html');
    assert.ok(stageWrites.length > 0, 'the Stage recorded its sandbox');
    const stray = stageWrites.filter((entry) => !(entry.store === 'localStorage' && entry.method !== 'clear' && entry.key === SANDBOX_KEY));
    assert.deepEqual(stray, [], 'the Stage wrote nothing but its sandbox key');
    const after = await stage(() => Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])));
    for (const [key, value] of Object.entries(seed)) assert.equal(after[key], value, `${key} is unchanged`);
    assert.deepEqual(Object.keys(after).filter((key) => !(key in seed) && key !== SANDBOX_KEY), [], 'no new keys');
    assert.equal(await stage(() => sessionStorage.length), 0);

    assert.deepEqual(cspViolations, [], 'zero strict-CSP violations under production hosting/_headers');
    assert.deepEqual(pageErrors, [], 'no uncaught errors');
    assert.deepEqual(badResponses, [], 'every request succeeded');
    assert.deepEqual(misses, [], 'every file the Stage loads is in hosting/public-assets.json');
    assert.deepEqual(external, [], 'the Stage asks no other origin for anything');
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('C7 Stage comfort in a browser: first-run audio off, visibility pause, reduced motion, fast/skip pace, and zoom unlocked', { timeout: 120_000 }, async (t) => {
  const { browser, reason } = await launchBrowser();
  if (!browser) {
    t.skip(reason);
    return;
  }
  const { server, misses, origin } = await startServer();
  const external = [];
  const pageErrors = [];
  const badResponses = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(`${origin}/`)) return route.continue();
      external.push(url);
      return route.abort();
    });
    await context.addInitScript(recordWrites);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('response', (response) => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`); });

    await page.goto(`${origin}${SEED_PATH}`);
    const hasWebGl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    });
    if (!hasWebGl) {
      t.skip('the browser has no WebGL, which the Stage needs');
      return;
    }

    const seed = seededRealKeys();
    await page.evaluate((entries) => {
      localStorage.clear();
      for (const [name, value] of Object.entries(entries)) localStorage.setItem(name, value);
    }, seed);

    const stage = (fn, arg) => page.evaluate(fn, arg);
    const waitFor = (fn, arg, timeout = 20_000) => page.waitForFunction(fn, arg, { timeout });
    const sandbox = () => stage((key) => JSON.parse(localStorage.getItem(key) || 'null'), SANDBOX_KEY);
    const waitPlanning = () => waitFor(() => window.__mythsealStage?.phase === 'planning' && window.__mythsealStage.state?.status === 'playing');

    await page.goto(`${origin}/stage.html`);
    await waitPlanning();

    // 1. Viewport zoom unlocked, touch-action:none kept on the play surface, audio off at first run,
    //    and Stage boots in the Calm comfort profile by default (zero default shake/hitstop/flash/idle holo/bursts).
    const blurFocus = () => stage(() => { document.activeElement?.blur?.(); });
    const nextFrames = () => stage(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await nextFrames();
    const initial = await stage(() => {
      const s = window.__mythsealStage;
      const meta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
      const rootStyle = getComputedStyle(document.getElementById('stage-root'));
      const canvasStyle = getComputedStyle(document.querySelector('#stage-root canvas'));
      const soundBtn = document.getElementById('stage-sound');
      const motionBtn = document.getElementById('stage-motion');
      s.triggerShake(24, 1, 0);
      s.triggerHitstop(0.08);
      s.vfx.burst(400, 400, { count: 20 });
      s.vfx.shockwave(400, 400);
      s.vfx.sunburst(400, 400);
      const holoCards = [...s.playerCards, ...s.opponentCards].filter((c) => c.holoFilter);
      return {
        meta,
        rootTouch: rootStyle.touchAction,
        canvasTouch: canvasStyle.touchAction,
        audioEnabled: s.audio.enabled,
        audioHasCtx: Boolean(s.audio.ctx),
        soundPressed: soundBtn.getAttribute('aria-pressed'),
        soundText: soundBtn.textContent,
        bodyMotion: document.body.dataset.motion,
        isReduced: s.isReducedMotion(),
        isStrictReduced: s.isStrictReducedMotion(),
        motionPressed: motionBtn.getAttribute('aria-pressed'),
        motionText: motionBtn.textContent,
        ambientVisible: s.vfx.ambientLayer.visible,
        shakeMag: s.shakeMag,
        hitstop: s.hitstop,
        particles: s.vfx.particles.length,
        rings: s.vfx.rings.length,
        sunbursts: s.vfx.sunbursts.length,
        holoCount: holoCards.length,
        allHoloDisabled: holoCards.every((c) => c.holoFilter.enabled === false
          && c.holoFilter.resources.holoUniforms.uniforms.uTiltAndParams[3] === 0
          && c.holoFilter.resources.holoUniforms.uniforms.uTimeAndFoil[0] === 0
          && c.sheen.alpha === 0),
      };
    });
    assert.match(initial.meta, /viewport-fit=cover/);
    assert.doesNotMatch(initial.meta, /user-scalable=no|maximum-scale=1/i);
    assert.equal(initial.rootTouch, 'none');
    assert.equal(initial.canvasTouch, 'none');
    assert.equal(initial.audioEnabled, false, 'audio starts off at first run');
    assert.equal(initial.audioHasCtx, false, 'no AudioContext allocated before sound is enabled');
    assert.equal(initial.soundPressed, 'false');
    assert.equal(initial.soundText, '聲 · 靜');
    assert.equal(initial.bodyMotion, 'calm', 'fresh Stage load boots in calm profile by default');
    assert.equal(initial.isReduced, true, 'calm default suppresses kinetic effects');
    assert.equal(initial.isStrictReduced, false, 'calm default keeps normal reveal pace until fast/skip or OS reduce');
    assert.equal(initial.motionPressed, 'false', 'full motion toggle starts off');
    assert.equal(initial.motionText, '動 · 靜');
    assert.equal(initial.ambientVisible, false, 'no ambient motes by default');
    assert.equal(initial.shakeMag, 0, 'no default screen shake');
    assert.equal(initial.hitstop, 0, 'no default hitstop');
    assert.equal(initial.particles, 0, 'no default burst particles');
    assert.equal(initial.rings, 0, 'no default shockwave rings');
    assert.equal(initial.sunbursts, 0, 'no default sunbursts');
    assert.ok(initial.holoCount > 0, 'westward preset includes special cards with holoFilter');
    assert.equal(initial.allHoloDisabled, true, 'no default idle holo or sheen on fresh load');

    // Enabling audio persists only in SANDBOX_KEY, and hiding the page suspends audio cleanly.
    await page.locator('#stage-sound').click();
    assert.equal(await stage(() => window.__mythsealStage.audio.enabled), true);
    assert.equal((await sandbox()).sound, true);
    const audioPause = await stage(async () => {
      const a = window.__mythsealStage.audio;
      a.setHidden(true);
      await Promise.resolve();
      const hiddenBlocked = a.unlock();
      const stateWhenHidden = a.ctx ? a.ctx.state : 'none';
      a.setHidden(false);
      await Promise.resolve();
      return { hiddenBlocked, stateWhenHidden, ambientStarted: a.ambientStarted };
    });
    assert.equal(audioPause.hiddenBlocked, false, 'audio refuses unlock while page is hidden');
    assert.ok(audioPause.stateWhenHidden === 'suspended' || audioPause.stateWhenHidden === 'none');
    await page.locator('#stage-sound').click();
    assert.equal(await stage(() => window.__mythsealStage.audio.enabled), false);

    // 2. Skip in calm default + normal pace:
    //    - focused toolbar button + Space does NOT hijack to skip;
    //    - held Enter (e.repeat) does NOT skip;
    //    - clicking #stage-skip cuts short the ~2.4s round (<700ms);
    //    - final attack totals stay visible & static for at least one rendered frame;
    //    - screen-reader round outcome is preserved in #stage-announcer.
    await blurFocus();
    const roundBeforeSkip = await stage(() => window.__mythsealStage.state.round);
    await page.keyboard.press('1');
    await waitFor(() => window.__mythsealStage._canCommit());
    await page.keyboard.press('Enter');
    await waitFor(() => window.__mythsealStage.phase === 'resolving' && !document.getElementById('stage-skip').hidden);

    // Focused toolbar button: Space toggles sound without triggering skipSequence().
    const focusedBtnCheck = await stage(() => {
      const s = window.__mythsealStage;
      const btn = document.getElementById('stage-sound');
      btn.focus();
      btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      const skippedByButtonKey = s._skipRequested;
      // Repeated Enter while resolving must be ignored too.
      btn.blur();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
      const skippedByRepeat = s._skipRequested;
      return { skippedByButtonKey, skippedByRepeat };
    });
    assert.equal(focusedBtnCheck.skippedByButtonKey, false, 'Space on focused toolbar button does not trigger skip');
    assert.equal(focusedBtnCheck.skippedByRepeat, false, 'held Enter (e.repeat) does not trigger skip');

    const skipClickAt = Date.now();
    await page.locator('#stage-skip').click();
    await waitFor((r) => {
      const s = window.__mythsealStage;
      return s.state.status !== 'playing' || (s.phase === 'planning' && s.state.round > r);
    }, roundBeforeSkip, 3_000);
    const skipElapsedMs = Date.now() - skipClickAt;
    assert.ok(skipElapsedMs < 700, `battle skip settled immediately (${skipElapsedMs}ms, far faster than an unskipped ~2.4s round)`);
    assert.equal(await page.locator('#stage-skip').isHidden(), true, 'skip button hides once round settles');
    await nextFrames();
    const afterSkipFrame = await stage(() => {
      const s = window.__mythsealStage;
      const lr = s.state.lastResult;
      return {
        holding: s._holdingFinalBadges,
        pVisible: s.playerAtkBadge.group.visible,
        oVisible: s.opponentAtkBadge.group.visible,
        pVal: s.playerAtkBadge.value.text,
        oVal: s.opponentAtkBadge.value.text,
        pPop: s.playerAtkBadge.popScale,
        oPop: s.opponentAtkBadge.popScale,
        expP: String(lr.attacks.player),
        expO: String(lr.attacks.opponent),
        announcer: document.getElementById('stage-announcer').textContent,
      };
    });
    assert.equal(afterSkipFrame.holding, true);
    assert.equal(afterSkipFrame.pVisible, true, 'player final attack badge stays visible after skip');
    assert.equal(afterSkipFrame.oVisible, true, 'opponent final attack badge stays visible after skip');
    assert.equal(afterSkipFrame.pVal, afterSkipFrame.expP);
    assert.equal(afterSkipFrame.oVal, afterSkipFrame.expO);
    assert.equal(afterSkipFrame.pPop, 1);
    assert.equal(afterSkipFrame.oPop, 1);
    assert.match(afterSkipFrame.announcer, /第 \d+ 回合：.*攻擊 \d+ 對 .*攻擊 \d+.*造成 \d+ 點傷害/, 'round outcome preserved in screen-reader announcer after skip');

    // 2b. Opponent-led round race guard: _canCommit() stays false during AI's 360ms lead-in wait,
    //     and committing + skipping once AI commits never leaks a stale AI commit into the next round.
    await blurFocus();
    const oppLeadRace = await stage(async () => {
      const s = window.__mythsealStage;
      const seq = ++s.roundSeq;
      s.state = { ...s.state, initiative: 'opponent' };
      const firstReady = s.playerCards.find((c) => !c.used);
      s._beginRound(seq); // kicks off 360ms opponent lead-in wait
      s._selectCard(firstReady.card.id);
      const canCommitBeforeAi = s._canCommit();
      const roundBeforeCommit = s.state.round;
      // Wait for AI lead commit to land.
      await new Promise((resolve) => {
        const check = () => (s.aiCommittedMove ? resolve() : setTimeout(check, 20));
        check();
      });
      const canCommitAfterAi = s._canCommit();
      const committedCardId = s.aiCommittedMove.cardId;
      s._commitPlayerMove();
      s.skipSequence();
      await new Promise((resolve) => {
        const check = () => (s.state.status !== 'playing' || (s.phase === 'planning' && s.state.round > roundBeforeCommit) ? resolve() : setTimeout(check, 20));
        check();
      });
      const nextRound = s.state.round;
      const nextInit = s.state.initiative;
      await new Promise((resolve) => setTimeout(resolve, 420));
      return {
        canCommitBeforeAi,
        canCommitAfterAi,
        nextRound,
        nextInit,
        leakedSameCard: Boolean(s.aiCommittedMove && s.aiCommittedMove.cardId === committedCardId),
        aiMoveInPlayerLead: nextInit === 'player' ? s.aiCommittedMove : null,
      };
    });
    assert.equal(oppLeadRace.canCommitBeforeAi, false, '_canCommit() is false while opponent lead has not committed');
    assert.equal(oppLeadRace.canCommitAfterAi, true, '_canCommit() turns true once opponent lead commits');
    assert.equal(oppLeadRace.leakedSameCard, false, 'no stale AI commit leaked from previous round');
    assert.equal(oppLeadRace.aiMoveInPlayerLead, null, 'player-led next round receives no stale AI commit');

    // 2c. Held Enter (e.repeat) on finished screen must NOT start a new match.
    const repeatFinishCheck = await stage(() => {
      const s = window.__mythsealStage;
      const beforeSeq = s.roundSeq;
      s._showFinish({ ...s.state, status: 'finished', winner: 'player', opponent: { ...s.state.opponent, hp: 0 } });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
      return { phase: s.phase, sameSeq: s.roundSeq === beforeSeq };
    });
    assert.equal(repeatFinishCheck.phase, 'finished');
    assert.equal(repeatFinishCheck.sameSeq, true, 'repeated Enter on finished overlay does not deal a new match');

    // 3. Explicit opt-in to Full Motion restores kinetic effects and persists inside SANDBOX_KEY only,
    //    while body[data-motion="reduce"] and prefers-reduced-motion: reduce still override it cleanly.
    await page.locator('#stage-comfort-trigger').click();
    await page.locator('#stage-motion').click();
    await nextFrames();
    const fullOptIn = await stage(() => {
      const s = window.__mythsealStage;
      const motionBtn = document.getElementById('stage-motion');
      s.triggerShake(18, 1, 0);
      s.triggerHitstop(0.04);
      const shakeAfter = s.shakeMag;
      const hitstopAfter = s.hitstop;
      s.shakeMag = 0;
      s.hitstop = 0;
      const holoCards = [...s.playerCards, ...s.opponentCards].filter((c) => c.holoFilter);
      return {
        bodyMotion: document.body.dataset.motion,
        isReduced: s.isReducedMotion(),
        motionPressed: motionBtn.getAttribute('aria-pressed'),
        motionText: motionBtn.textContent,
        ambientVisible: s.vfx.ambientLayer.visible,
        shakeAfter,
        hitstopAfter,
        holoEnabledCount: holoCards.filter((c) => c.holoFilter.enabled === true).length,
      };
    });
    assert.equal(fullOptIn.bodyMotion, 'full');
    assert.equal(fullOptIn.isReduced, false, 'explicit opt-in enables full motion');
    assert.equal(fullOptIn.motionPressed, 'true');
    assert.equal(fullOptIn.motionText, '動 · 全');
    assert.equal(fullOptIn.ambientVisible, true, 'ambient motes restore under opt-in full motion');
    assert.equal(fullOptIn.shakeAfter, 18, 'screen shake works under opt-in full motion');
    assert.equal(fullOptIn.hitstopAfter, 0.04, 'hitstop works under opt-in full motion');
    assert.ok(fullOptIn.holoEnabledCount > 0, 'holo shaders re-enable under opt-in full motion');
    assert.equal((await sandbox()).motion, 'full', 'opt-in full motion persists in SANDBOX_KEY');
    await page.keyboard.press('Escape');

    // Reduced motion via body[data-motion="reduce"] overrides even opted-in full motion (Sanctuary contract).
    await stage(() => { document.body.dataset.motion = 'reduce'; });
    await waitFor(() => window.__mythsealStage.isReducedMotion() === true && window.__mythsealStage.vfx.reducedMotion === true);
    await page.waitForTimeout(80);
    const bodyReducedCheck = await stage(() => {
      const s = window.__mythsealStage;
      s.triggerShake(24, 1, 0);
      s.triggerHitstop(0.08);
      s.vfx.burst(400, 400, { count: 20 });
      s.vfx.shockwave(400, 400);
      s.vfx.sunburst(400, 400);
      const holoCards = [...s.playerCards, ...s.opponentCards].filter((c) => c.holoFilter);
      return {
        ambientVisible: s.vfx.ambientLayer.visible,
        shakeMag: s.shakeMag,
        hitstop: s.hitstop,
        worldX: s.world.x,
        worldY: s.world.y,
        particles: s.vfx.particles.length,
        rings: s.vfx.rings.length,
        sunbursts: s.vfx.sunbursts.length,
        holoCount: holoCards.length,
        allHoloDisabled: holoCards.every((c) => c.holoFilter.enabled === false
          && c.holoFilter.resources.holoUniforms.uniforms.uTiltAndParams[3] === 0
          && c.holoFilter.resources.holoUniforms.uniforms.uTimeAndFoil[0] === 0
          && c.sheen.alpha === 0),
      };
    });
    assert.equal(bodyReducedCheck.ambientVisible, false);
    assert.equal(bodyReducedCheck.shakeMag, 0);
    assert.equal(bodyReducedCheck.hitstop, 0);
    assert.equal(bodyReducedCheck.worldX, 0);
    assert.equal(bodyReducedCheck.worldY, 0);
    assert.equal(bodyReducedCheck.particles, 0);
    assert.equal(bodyReducedCheck.rings, 0);
    assert.equal(bodyReducedCheck.sunbursts, 0);
    assert.ok(bodyReducedCheck.holoCount > 0, 'westward preset includes special cards with holoFilter');
    assert.equal(bodyReducedCheck.allHoloDisabled, true, 'idle holo and sheen are disabled under body[data-motion="reduce"]');

    // Clear manual body override and verify prefers-reduced-motion: reduce overrides opt-in full motion.
    await stage(() => { document.body.dataset.motion = 'full'; });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitFor(() => window.__mythsealStage.isReducedMotion() === true && window.__mythsealStage.isStrictReducedMotion() === true);

    // Play a round (with Fury if affordable) under prefers-reduced-motion: fast & calm, zero shake/flash/burst,
    // final attack totals stay drawn across frames, and screen-reader round outcome is preserved.
    await page.locator('#stage-rematch').click();
    await waitPlanning();
    await blurFocus();
    const t0 = Date.now();
    await page.keyboard.press('1');
    await page.keyboard.press('f');
    await waitFor(() => window.__mythsealStage._canCommit());
    await page.keyboard.press('Enter');
    await waitFor(() => {
      const s = window.__mythsealStage;
      return s.state.status !== 'playing' || (s.phase === 'planning' && s.state.round > 1);
    }, null, 5_000);
    const reducedRoundMs = Date.now() - t0;
    await nextFrames();
    const afterReducedRound = await stage(() => {
      const s = window.__mythsealStage;
      const lr = s.state.lastResult;
      return {
        shakeMag: s.shakeMag,
        hitstop: s.hitstop,
        playerFlash: s.playerLifeOrb.flash.alpha,
        oppFlash: s.opponentLifeOrb.flash.alpha,
        particles: s.vfx.particles.length,
        rings: s.vfx.rings.length,
        sunbursts: s.vfx.sunbursts.length,
        round: s.state.round,
        pVisible: s.playerAtkBadge.group.visible,
        oVisible: s.opponentAtkBadge.group.visible,
        pVal: s.playerAtkBadge.value.text,
        oVal: s.opponentAtkBadge.value.text,
        expP: String(lr.attacks.player),
        expO: String(lr.attacks.opponent),
        announcer: document.getElementById('stage-announcer').textContent,
      };
    });
    assert.ok(reducedRoundMs < 1500, `reduced-motion round settled quickly (${reducedRoundMs}ms)`);
    assert.equal(afterReducedRound.shakeMag, 0);
    assert.equal(afterReducedRound.hitstop, 0);
    assert.equal(afterReducedRound.playerFlash, 0);
    assert.equal(afterReducedRound.oppFlash, 0);
    assert.equal(afterReducedRound.particles, 0);
    assert.equal(afterReducedRound.rings, 0);
    assert.equal(afterReducedRound.sunbursts, 0);
    assert.equal(afterReducedRound.pVisible, true, 'player final attack badge drawn under reduced motion');
    assert.equal(afterReducedRound.oVisible, true, 'opponent final attack badge drawn under reduced motion');
    assert.equal(afterReducedRound.pVal, afterReducedRound.expP);
    assert.equal(afterReducedRound.oVal, afterReducedRound.expO);
    assert.match(afterReducedRound.announcer, /第 1 回合：.*攻擊 \d+ 對 .*攻擊 \d+.*造成 \d+ 點傷害/, 'round 1 outcome preserved in announcer under reduced motion');
    assert.match(afterReducedRound.announcer, /(第 2 回合|對局結束)/, 'next turn / finish announcement coalesced alongside round 1 outcome');

    // Pack open + flip under reduced motion: sheen alpha is 0, instant tear & flip, zero shake/sunburst, 3 pulls saved.
    await page.keyboard.press('p');
    await waitFor(() => window.__mythsealStage.mode === 'pack' && window.__mythsealStage.packScene.phase === 'sealed');
    await nextFrames();
    assert.equal(await stage(() => window.__mythsealStage.packScene.packSheen.alpha), 0, 'pack sheen alpha is 0 under reduced motion');
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'revealing', null, 5_000);
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'complete', null, 5_000);
    const packCheck = await stage(() => {
      const s = window.__mythsealStage;
      return {
        shakeMag: s.shakeMag,
        hitstop: s.hitstop,
        sunbursts: s.vfx.sunbursts.length,
        particles: s.vfx.particles.length,
        allRevealed: s.packScene.packCards.every((item) => item.revealed && !item.entity.faceDown),
        skipHidden: document.getElementById('stage-skip').hidden,
      };
    });
    assert.equal(packCheck.shakeMag, 0);
    assert.equal(packCheck.hitstop, 0);
    assert.equal(packCheck.sunbursts, 0);
    assert.equal(packCheck.particles, 0);
    assert.equal(packCheck.allRevealed, true);
    assert.equal(packCheck.skipHidden, true, 'skip button hides after instant pack completion');
    assert.equal((await sandbox()).prints.reduce((sum, entry) => sum + entry.count, 0), 3);

    // 4. Normal motion pack sheen alpha = 0.24 (not 1), natural pack flip completion hides #stage-skip,
    //    and pack skip via #stage-skip settles remaining flips.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await waitFor(() => window.__mythsealStage.isReducedMotion() === false);

    await page.locator('#stage-rematch').click();
    await waitFor(() => window.__mythsealStage.packScene.phase === 'sealed');
    await blurFocus();
    await nextFrames();
    const normalSheenAlpha = await stage(() => window.__mythsealStage.packScene.packSheen.alpha);
    assert.ok(Math.abs(normalSheenAlpha - 0.24) < 1e-6, `pack sheen alpha restored to 0.24 in normal motion (got ${normalSheenAlpha})`);

    // Flip all 3 cards naturally without clicking skip -> #stage-skip must auto-hide once flipState clears.
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'revealing', null, 10_000);
    await waitFor(() => !document.getElementById('stage-skip').hidden);
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    await page.keyboard.press('3');
    await waitFor(() => (
      window.__mythsealStage.packScene.phase === 'complete'
      && window.__mythsealStage.packScene.packCards.every((item) => !item.entity.flipState)
    ), null, 5_000);
    await nextFrames();
    assert.equal(await page.locator('#stage-skip').isHidden(), true, '#stage-skip automatically hides once natural pack flips finish');

    // Pack skip via #stage-skip during revealing.
    await page.locator('#stage-rematch').click();
    await waitFor(() => window.__mythsealStage.packScene.phase === 'sealed');
    await blurFocus();
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'revealing', null, 10_000);
    await waitFor(() => !document.getElementById('stage-skip').hidden);
    await page.locator('#stage-skip').click();
    await waitFor(() => window.__mythsealStage.packScene.phase === 'complete', null, 5_000);
    assert.equal(await stage(() => window.__mythsealStage.packScene.packCards.every((item) => item.revealed && !item.entity.faceDown)), true);
    assert.equal(await page.locator('#stage-skip').isHidden(), true, '#stage-skip hides after skipping pack reveal');

    // 4b. Map dive under normal motion: #stage-skip becomes visible during dive and clicking it enters battle.
    await blurFocus();
    await page.keyboard.press('w');
    await waitFor(() => window.__mythsealStage.mode === 'map');
    await page.keyboard.press('Enter');
    await waitFor(() => window.__mythsealStage.mode === 'map' && window.__mythsealStage.mapScene.diving === true && !document.getElementById('stage-skip').hidden, null, 3_000);
    await page.locator('#stage-skip').click();
    await waitFor(() => window.__mythsealStage.mode === 'battle' && window.__mythsealStage.activeEncounter && window.__mythsealStage.phase === 'planning', null, 5_000);
    assert.equal(await page.locator('#stage-skip').isHidden(), true, '#stage-skip hides after map dive completes');

    // 5. Fast pace via the comfort popover: persists in SANDBOX_KEY, sets body[data-pace="fast"],
    //    settles pack & battle rapidly, keeps final attack totals visible & preserves SR outcome.
    assert.equal(await page.locator('#stage-comfort-popover').isHidden(), true, 'comfort popover starts closed');
    await page.locator('#stage-comfort-trigger').click();
    assert.equal(await page.locator('#stage-comfort-popover').isVisible(), true, 'comfort popover opens on click');
    await page.locator('#stage-pace').click();
    assert.equal(await page.locator('#stage-pace').getAttribute('aria-pressed'), 'true');
    assert.equal(await stage(() => document.body.dataset.pace), 'fast');
    assert.equal((await sandbox()).pace, 'fast');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#stage-comfort-popover').isHidden(), true, 'Escape closes comfort popover');

    await blurFocus();
    await page.keyboard.press('p');
    await waitFor(() => window.__mythsealStage.mode === 'pack');
    const fastPackStart = Date.now();
    await page.locator('#stage-rematch').click();
    await waitFor(() => window.__mythsealStage.packScene.phase === 'sealed');
    await blurFocus();
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'revealing', null, 5_000);
    await page.keyboard.press(' ');
    await waitFor(() => window.__mythsealStage.packScene.phase === 'complete', null, 5_000);
    assert.ok(Date.now() - fastPackStart < 2500, 'fast-pace pack tear and flip completed quickly');

    await page.keyboard.press('p');
    await waitPlanning();
    const fastRoundBefore = await stage(() => window.__mythsealStage.state.round);
    const nextCardKey = await stage(() => String(window.__mythsealStage.playerCards.findIndex((c) => !c.used) + 1));
    const fastBattleStart = Date.now();
    await page.keyboard.press(nextCardKey);
    await waitFor(() => window.__mythsealStage._canCommit());
    await page.keyboard.press('Enter');
    await waitFor((r) => {
      const s = window.__mythsealStage;
      return s.state.status !== 'playing' || (s.phase === 'planning' && s.state.round > r);
    }, fastRoundBefore, 5_000);
    assert.ok(Date.now() - fastBattleStart < 1500, 'fast-pace battle round settled quickly');
    await nextFrames();
    const afterFastFrame = await stage(() => {
      const s = window.__mythsealStage;
      const lr = s.state.lastResult;
      return {
        pVisible: s.playerAtkBadge.group.visible,
        oVisible: s.opponentAtkBadge.group.visible,
        pVal: s.playerAtkBadge.value.text,
        oVal: s.opponentAtkBadge.value.text,
        expP: String(lr.attacks.player),
        expO: String(lr.attacks.opponent),
        announcer: document.getElementById('stage-announcer').textContent,
      };
    });
    assert.equal(afterFastFrame.pVisible, true, 'player final attack badge drawn under fast pace');
    assert.equal(afterFastFrame.oVisible, true, 'opponent final attack badge drawn under fast pace');
    assert.equal(afterFastFrame.pVal, afterFastFrame.expP);
    assert.equal(afterFastFrame.oVal, afterFastFrame.expO);
    assert.match(afterFastFrame.announcer, /第 \d+ 回合：.*攻擊 \d+ 對 .*攻擊 \d+.*造成 \d+ 點傷害/, 'round outcome preserved in announcer under fast pace');

    // Selecting the next card releases the held final badges cleanly.
    const nextUnusedKey = await stage(() => String(window.__mythsealStage.playerCards.findIndex((c) => !c.used) + 1));
    if (Number(nextUnusedKey) >= 1) {
      await page.keyboard.press(nextUnusedKey);
      assert.equal(await stage(() => window.__mythsealStage._holdingFinalBadges), false, 'next card selection clears held final badges');
    }

    // 6. Geometry & non-overlap across portrait phones (375x667, 390x844), tablet (768x1024), and desktop (1280x800):
    //    - top corners never overlap each other;
    //    - comfort trigger & skip button never overlap playerCards at 375x667 or 390x844;
    //    - comfort controls never overlap matStamp/matChop on tablet or desktop.
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    for (const vp of [
      { width: 375, height: 667 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await nextFrames();
      await nextFrames();
      const geom = await stage(() => {
        const s = window.__mythsealStage;
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        const skipEl = document.getElementById('stage-skip');
        const wasHidden = skipEl.hidden;
        skipEl.hidden = false;
        const skipBox = box(skipEl);
        skipEl.hidden = wasHidden;
        const cards = s.playerCards.map((c) => {
          const hw = 164 * c.targetScale * 0.5;
          const hh = 230 * c.targetScale * 0.5;
          return { id: c.card.id, left: c.targetX - hw, right: c.targetX + hw, top: c.targetY - hh, bottom: c.targetY + hh };
        });
        const matBounds = s.matStamp?.visible ? s.matStamp.getBounds() : null;
        const chopBounds = s.matChop?.visible ? s.matChop.getBounds() : null;
        return {
          vw: window.innerWidth,
          vh: window.innerHeight,
          tl: box(document.querySelector('.stage-corner-tl')),
          tr: box(document.querySelector('.stage-corner-tr')),
          trigger: box(document.getElementById('stage-comfort-trigger')),
          skip: skipBox,
          cards,
          mat: matBounds ? { left: matBounds.minX, right: matBounds.maxX, top: matBounds.minY, bottom: matBounds.maxY } : null,
          chop: chopBounds ? { left: chopBounds.minX, right: chopBounds.maxX, top: chopBounds.minY, bottom: chopBounds.maxY } : null,
        };
      });
      const label = `${vp.width}x${vp.height}`;
      assert.ok(geom.tr.left >= geom.tl.right - 1, `top toolbars do not overlap at ${label} (tl.right=${geom.tl.right.toFixed(1)}, tr.left=${geom.tr.left.toFixed(1)})`);
      assert.ok(geom.trigger.left >= 0 && geom.trigger.right <= geom.vw + 1, `comfort trigger fits inside ${label}`);
      for (const card of geom.cards) {
        assert.equal(overlaps(geom.trigger, card), false, `comfort trigger does not overlap card ${card.id} at ${label}`);
        assert.equal(overlaps(geom.skip, card), false, `skip button does not overlap card ${card.id} at ${label}`);
      }
      if (geom.mat) {
        assert.equal(overlaps(geom.trigger, geom.mat), false, `comfort trigger does not overlap mat caption at ${label}`);
        assert.equal(overlaps(geom.skip, geom.mat), false, `skip button does not overlap mat caption at ${label}`);
      }
      if (geom.chop) {
        assert.equal(overlaps(geom.trigger, geom.chop), false, `comfort trigger does not overlap mat chop at ${label}`);
        assert.equal(overlaps(geom.skip, geom.chop), false, `skip button does not overlap mat chop at ${label}`);
      }
    }

    // 6b. Map mode at 390x844: #stage-comfort-popover must stack above #stage-realm-bar so
    // real pointer clicks on #stage-motion and #stage-pace are never intercepted.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.stage-mode-switch button[data-mode="map"]').click();
    await page.waitForFunction(() => document.body.dataset.mode === 'map');
    await nextFrames();
    assert.equal(await page.locator('#stage-realm-bar').isVisible(), true, 'realm bar is visible in map mode at 390x844');
    await page.locator('#stage-comfort-trigger').click();
    await page.locator('#stage-comfort-popover').waitFor({ state: 'visible', timeout: 5_000 });
    // Toggle motion full -> calm -> full and pace fast -> normal -> fast via real clicks (no force).
    await page.locator('#stage-motion').click({ timeout: 5_000 });
    await page.waitForFunction(() => document.body.dataset.motion === 'calm');
    await page.locator('#stage-motion').click({ timeout: 5_000 });
    await page.waitForFunction(() => document.body.dataset.motion === 'full');
    await page.locator('#stage-pace').click({ timeout: 5_000 });
    await page.waitForFunction(() => document.body.dataset.pace === 'normal');
    await page.locator('#stage-pace').click({ timeout: 5_000 });
    await page.waitForFunction(() => document.body.dataset.pace === 'fast');
    await page.locator('#stage-comfort-trigger').click();
    await page.locator('.stage-mode-switch button[data-mode="battle"]').click();
    await waitPlanning();
    await nextFrames();

    // 7. Reload persistence of opt-in full motion and clean reset back to calm default.
    const writes = [];
    const cspViolations = [];
    const collect = async () => {
      writes.push(...await page.evaluate(() => window.__stageTestWrites.slice()));
      cspViolations.push(...await page.evaluate(() => window.__stageTestCspViolations.slice()));
    };
    await collect();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin}/stage.html`);
    await waitPlanning();
    await nextFrames();
    const afterReload = await stage(() => ({
      bodyMotion: document.body.dataset.motion,
      isReduced: window.__mythsealStage.isReducedMotion(),
      motionPressed: document.getElementById('stage-motion').getAttribute('aria-pressed'),
      pacePressed: document.getElementById('stage-pace').getAttribute('aria-pressed'),
    }));
    assert.equal(afterReload.bodyMotion, 'full', 'persisted opt-in full motion survives reload');
    assert.equal(afterReload.isReduced, false);
    assert.equal(afterReload.motionPressed, 'true');
    assert.equal(afterReload.pacePressed, 'true');

    await stage(() => { window.__mythsealStage.resetSandbox(); });
    await nextFrames();
    const afterReset = await stage(() => ({
      bodyMotion: document.body.dataset.motion,
      isReduced: window.__mythsealStage.isReducedMotion(),
      motionPressed: document.getElementById('stage-motion').getAttribute('aria-pressed'),
      motionText: document.getElementById('stage-motion').textContent,
      pacePressed: document.getElementById('stage-pace').getAttribute('aria-pressed'),
    }));
    assert.equal(afterReset.bodyMotion, 'calm', 'sandbox reset restores calm default');
    assert.equal(afterReset.isReduced, true);
    assert.equal(afterReset.motionPressed, 'false');
    assert.equal(afterReset.motionText, '動 · 靜');
    assert.equal(afterReset.pacePressed, 'false');
    await collect();

    // Verify sandbox write isolation & zero errors/CSP violations across the whole comfort pass.
    const stageWrites = writes.filter((entry) => entry.page === '/stage.html');
    const stray = stageWrites.filter((entry) => !(entry.store === 'localStorage' && entry.method !== 'clear' && entry.key === SANDBOX_KEY));
    assert.deepEqual(stray, [], 'comfort toggles write only SANDBOX_KEY');
    const after = await stage(() => Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])));
    for (const [key, value] of Object.entries(seed)) assert.equal(after[key], value, `${key} is unchanged`);

    assert.deepEqual(cspViolations, [], 'zero strict-CSP violations');
    assert.deepEqual(pageErrors, [], 'no uncaught errors');
    assert.deepEqual(badResponses, [], 'every request succeeded');
    assert.deepEqual(misses, [], 'every file loaded is in hosting/public-assets.json');
    assert.deepEqual(external, [], 'no external origin requests');
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Stage mobile viewports (360x800, 390x844, 844x390), safe-area insets, real-click popovers, and mobile WebGL teardown', { timeout: 120_000 }, async (t) => {
  const { browser, reason } = await launchBrowser();
  if (!browser) {
    t.skip(reason);
    return;
  }
  const { server, misses, origin } = await startServer();
  const external = [];
  const pageErrors = [];
  const badResponses = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(`${origin}/`)) return route.continue();
      external.push(url);
      return route.abort();
    });
    await context.addInitScript(recordWrites);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('response', (response) => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`); });

    await page.goto(`${origin}${SEED_PATH}`);
    const hasWebGl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    });
    if (!hasWebGl) {
      t.skip('the browser has no WebGL, which the Stage needs');
      return;
    }

    const seed = seededRealKeys();
    await page.evaluate((entries) => {
      localStorage.clear();
      for (const [name, value] of Object.entries(entries)) localStorage.setItem(name, value);
    }, seed);

    const stage = (fn, arg) => page.evaluate(fn, arg);
    const nextFrames = () => stage(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const overlaps = (a, b) => a && b && a.visible && b.visible
      && a.left < b.right - 0.5 && a.right > b.left + 0.5
      && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

    await page.goto(`${origin}/stage.html`);
    await page.waitForFunction(() => window.__mythsealStage?.phase === 'planning' && window.__mythsealStage.state?.status === 'playing', null, { timeout: 20_000 });

    const cases = [
      { name: 'portrait-360x800', vw: 360, vh: 800, safe: { top: 24, right: 0, bottom: 16, left: 0 } },
      { name: 'portrait-390x844-ios', vw: 390, vh: 844, safe: { top: 59, right: 0, bottom: 34, left: 0 } },
      { name: 'landscape-844x390-ios', vw: 844, vh: 390, safe: { top: 0, right: 59, bottom: 21, left: 59 } },
    ];

    for (const vp of cases) {
      await page.setViewportSize({ width: vp.vw, height: vp.vh });
      await stage((safe) => {
        const s = document.documentElement.style;
        s.setProperty('--safe-area-inset-top', `${safe.top}px`);
        s.setProperty('--safe-area-inset-right', `${safe.right}px`);
        s.setProperty('--safe-area-inset-bottom', `${safe.bottom}px`);
        s.setProperty('--safe-area-inset-left', `${safe.left}px`);
        window.dispatchEvent(new Event('resize'));
      }, vp.safe);

      for (const loc of ['zh-Hant', 'en']) {
        while ((await stage(() => window.__mythsealStage.locale)) !== loc) {
          await page.locator('#stage-locale').click({ timeout: 5_000 });
        }
        await nextFrames();

        for (const mode of ['battle', 'map', 'pack']) {
          await page.locator(`.stage-mode-switch button[data-mode="${mode}"]`).click({ timeout: 5_000 });
          await page.waitForFunction((m) => document.body.dataset.mode === m, mode, { timeout: 5_000 });
          await nextFrames();

          const tag = `${vp.name} [${loc}] [${mode}]`;
          assert.equal(await page.locator('#stage-sandbox-badge').isVisible(), true, `sandbox badge visible at ${tag}`);

          // Open comfort popover with a real click and verify #stage-motion receives real clicks cleanly.
          await page.locator('#stage-comfort-trigger').click({ timeout: 5_000 });
          await page.locator('#stage-comfort-popover').waitFor({ state: 'visible', timeout: 5_000 });
          const motionBefore = await stage(() => document.body.dataset.motion);
          await page.locator('#stage-motion').click({ timeout: 5_000 });
          await page.waitForFunction((prev) => document.body.dataset.motion !== prev, motionBefore, { timeout: 5_000 });
          await page.locator('#stage-motion').click({ timeout: 5_000 });
          await page.waitForFunction((prev) => document.body.dataset.motion === prev, motionBefore, { timeout: 5_000 });

          const geom = await stage(() => {
            const box = (sel) => {
              const el = document.querySelector(sel);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              const cs = getComputedStyle(el);
              return {
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                visible: !el.hidden && cs.display !== 'none' && r.width > 0 && r.height > 0,
              };
            };
            const skipEl = document.getElementById('stage-skip');
            const wasHidden = skipEl.hidden;
            skipEl.hidden = false;
            const skip = box('#stage-skip');
            skipEl.hidden = wasHidden;
            return {
              vw: window.innerWidth,
              vh: window.innerHeight,
              tl: box('.stage-corner-tl'),
              tr: box('.stage-corner-tr'),
              badge: box('#stage-sandbox-badge'),
              bbar: box('.stage-battle-bar'),
              rbar: box('.stage-realm-bar'),
              pop: box('#stage-comfort-popover'),
              whisper: box('#stage-whisper'),
              skip,
              scrollW: document.documentElement.scrollWidth,
              scrollH: document.documentElement.scrollHeight,
            };
          });

          await page.locator('#stage-comfort-trigger').click({ timeout: 5_000 });
          await page.locator('#stage-comfort-popover').waitFor({ state: 'hidden', timeout: 5_000 });

          // Open binder drawer and confirm it respects all four safe-area insets.
          await page.locator('#stage-mat-trigger').click({ timeout: 5_000 });
          await page.waitForFunction(() => document.getElementById('mat-binder')?.classList.contains('is-open'), null, { timeout: 5_000 });
          const binder = await stage(() => {
            const r = document.getElementById('mat-binder').getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          });
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.getElementById('mat-binder')?.classList.contains('is-open'), null, { timeout: 5_000 });

          assert.ok(geom.tr.left >= geom.tl.right - 0.5, `top corners do not overlap at ${tag} (tl.right=${geom.tl.right.toFixed(1)}, tr.left=${geom.tr.left.toFixed(1)})`);
          assert.ok(geom.tl.left >= vp.safe.left - 0.5, `left corner respects safe-left at ${tag}`);
          assert.ok(geom.tr.right <= geom.vw - vp.safe.right + 0.5, `right corner respects safe-right at ${tag}`);
          assert.ok(geom.tl.top >= vp.safe.top - 0.5 && geom.tr.top >= vp.safe.top - 0.5, `top corners respect safe-top at ${tag}`);
          assert.ok(geom.badge.left >= vp.safe.left - 0.5 && geom.badge.right <= geom.vw - vp.safe.right + 0.5, `sandbox badge respects horizontal safe areas at ${tag}`);
          assert.ok(geom.badge.top >= vp.safe.top - 0.5 && geom.badge.bottom <= geom.vh - vp.safe.bottom + 0.5, `sandbox badge respects vertical safe areas at ${tag}`);
          assert.equal(overlaps(geom.badge, geom.bbar), false, `sandbox badge does not overlap battle bar at ${tag}`);
          assert.equal(overlaps(geom.badge, geom.rbar), false, `sandbox badge does not overlap realm bar at ${tag}`);
          assert.equal(overlaps(geom.badge, geom.skip), false, `sandbox badge does not overlap skip button at ${tag}`);
          assert.equal(overlaps(geom.tl, geom.bbar), false, `left corner does not overlap battle bar at ${tag}`);
          assert.equal(overlaps(geom.tr, geom.bbar), false, `right corner does not overlap battle bar at ${tag}`);
          assert.equal(overlaps(geom.tl, geom.rbar), false, `left corner does not overlap realm bar at ${tag}`);
          assert.equal(overlaps(geom.tr, geom.rbar), false, `right corner does not overlap realm bar at ${tag}`);
          assert.equal(overlaps(geom.tr, geom.skip), false, `right corner does not overlap skip button at ${tag}`);
          assert.ok(geom.pop.left >= 0 && geom.pop.right <= geom.vw + 0.5 && geom.pop.top >= 0 && geom.pop.bottom <= geom.vh + 0.5, `comfort popover fits inside viewport at ${tag}`);
          if (geom.bbar?.visible) {
            assert.ok(geom.bbar.left >= vp.safe.left - 0.5 && geom.bbar.right <= geom.vw - vp.safe.right + 0.5, `battle bar respects horizontal safe areas at ${tag}`);
          }
          if (geom.rbar?.visible) {
            assert.ok(geom.rbar.left >= vp.safe.left - 0.5 && geom.rbar.right <= geom.vw - vp.safe.right + 0.5, `realm bar respects horizontal safe areas at ${tag}`);
          }
          assert.equal(geom.whisper.visible, false, `desktop whisper stays hidden on mobile portrait/landscape at ${tag}`);
          assert.ok(binder.left >= vp.safe.left - 0.5 && binder.right <= geom.vw - vp.safe.right + 0.5, `binder respects horizontal safe areas at ${tag}`);
          assert.ok(binder.top >= vp.safe.top - 0.5 && binder.bottom <= geom.vh - vp.safe.bottom + 0.5, `binder respects vertical safe areas at ${tag}`);
          assert.ok(geom.scrollW <= geom.vw + 1 && geom.scrollH <= geom.vh + 1, `no document overflow at ${tag} (${geom.scrollW}x${geom.scrollH})`);
        }
      }
    }

    // Clean WebGL teardown on mobile landscape viewport.
    const destroyed = await stage(() => {
      window.__mythsealStage.destroy();
      window.__mythsealStage.destroy();
      return window.__mythsealStage._destroyed;
    });
    assert.equal(destroyed, true, 'Stage destroy() tears down cleanly on mobile viewport');
    await page.locator('#stage-locale').click();
    await page.locator('#stage-comfort-trigger').click();
    await page.waitForTimeout(300);

    const writes = await stage(() => window.__stageTestWrites.slice());
    const cspViolations = await stage(() => window.__stageTestCspViolations.slice());
    const stageWrites = writes.filter((entry) => entry.page === '/stage.html');
    const stray = stageWrites.filter((entry) => !(entry.store === 'localStorage' && entry.method !== 'clear' && entry.key === SANDBOX_KEY));
    assert.deepEqual(stray, [], 'mobile Stage pass writes only SANDBOX_KEY');
    const after = await stage(() => Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])));
    for (const [key, value] of Object.entries(seed)) assert.equal(after[key], value, `${key} is unchanged`);
    assert.equal(await stage(() => sessionStorage.length), 0);

    assert.deepEqual(cspViolations, [], 'zero strict-CSP violations across mobile viewports');
    assert.deepEqual(pageErrors, [], 'no uncaught errors across mobile viewports');
    assert.deepEqual(badResponses, [], 'every request succeeded');
    assert.deepEqual(misses, [], 'every file loaded is in hosting/public-assets.json');
    assert.deepEqual(external, [], 'no external origin requests');
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
