import { installViewportNavigation } from './viewport-browser-helpers.mjs';
/** UI integration smoke with intercepted fixture APIs; never sends real email. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createProfile, PROFILE_KEY } from '../progression.mjs';
import { LEGACY_CARD_IDS } from '../engine.mjs';
import { createSnapshot, restoreSnapshot } from '../cloud-save.mjs';
import { requireLoopbackGameUrl } from './smoke-url.mjs';

const baseUrl = requireLoopbackGameUrl('Account mock smoke');
const base = baseUrl.href;
const origin = baseUrl.origin;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const output = fileURLToPath(new URL('../test-results/', import.meta.url));
const fixedNow = '2026-09-21T12:00:00Z';
const recoveryKey = 'shanhai.profile.recovery.v5';
const battleKey = 'shanhai.battle.v5';
const checks = [], screenshots = [], errors = [], blockedExternal = new Set(), contexts = [];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const action = (page, name) => page.locator(`[data-action="${name}"]`);
const readProfile = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), PROFILE_KEY);
const readRecovery = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), recoveryKey);
const complete = label => { checks.push(label); console.log(`PASS ${label}`); };
const mutations = fixture => fixture.calls.filter(call => call.path.endsWith('/journey') && call.method !== 'GET');
const idle = page => page.locator('.account-shell[aria-busy="false"]').waitFor();

async function noOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({ viewport: innerWidth, width: document.documentElement.scrollWidth }));
  assert(dimensions.width <= dimensions.viewport + 1, `${label}: ${JSON.stringify(dimensions)}`);
}
async function shot(page, name) {
  await noOverflow(page, name);
  await page.screenshot({ path: `${output}${name}`, fullPage: true });
  screenshots.push(name);
}

async function fixturePage(profile, { mobile = false, viewport = null, assist = true, authenticated = false, emailEnabled = true, journeyVersions = [1, 3], minClient = null, recommendedClient = null, formatsWithData = null, rejectWritesWith426 = false } = {}) {
  const fixture = { authenticated, emailEnabled, journeyVersions, minClient, recommendedClient, formatsWithData, rejectWritesWith426, legacyBackup: null, legacyRevision: 0, email: 'traveller@example.test', revision: 0, backup: null, calls: [] };
  const context = await browser.newContext({ viewport: viewport || (mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }), reducedMotion: 'reduce', ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}) });
  contexts.push(context);
  await context.addInitScript(({ profile, profileKey, now }) => {
    const NativeDate = Date, fixed = new NativeDate(now).getTime();
    globalThis.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixed])); }
      static now() { return fixed; }
    };
    Math.random = () => 0.23;
    if (!localStorage.getItem('account-smoke.seeded')) {
      localStorage.setItem('account-smoke.seeded', 'true');
      localStorage.setItem(profileKey, JSON.stringify(profile));
    }
  }, { profile, profileKey: PROFILE_KEY, now: fixedNow });

  // One interception owns every request. API calls are fulfilled locally; other
  // origins are blocked, so no SMTP, account, font or analytics service is used.
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) { blockedExternal.add(url.origin); return route.abort('blockedbyclient'); }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let body = null;
    try { body = request.postDataJSON(); } catch {}
    const method = request.method(), path = url.pathname;
    fixture.calls.push({ method, path, body: structuredClone(body) });
    const reply = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify(value) });
    const user = { id: 'smoke-account-fixture', email: fixture.email };
    if (path === '/api/v1/account' && method === 'GET') return reply({
      authenticated: fixture.authenticated,
      user: fixture.authenticated ? user : null,
      emailEnabled: fixture.emailEnabled,
      journeyVersions: fixture.journeyVersions,
      ...(fixture.minClient ? { minClient: fixture.minClient } : {}),
      ...(fixture.recommendedClient ? { recommendedClient: fixture.recommendedClient } : {}),
    });
    if (path === '/api/v1/auth/otp' && method === 'POST') {
      if (!fixture.emailEnabled) return reply({ error: { code: 'email_unavailable' } }, 503);
      fixture.email = body.email;
      return reply({ sent: true });
    }
    if (path === '/api/v1/auth/verify' && method === 'POST') {
      if (body.token !== '123456') return reply({ error: { code: 'invalid_code' } }, 400);
      fixture.authenticated = true;
      return reply({ authenticated: true, user, emailEnabled: fixture.emailEnabled, journeyVersions: fixture.journeyVersions });
    }
    if (path === '/api/v1/auth/logout' && method === 'POST') { fixture.authenticated = false; return reply({ authenticated: false }); }
    if (path === '/api/v1/journey' && method === 'GET') return reply({ backup: fixture.legacyBackup, revision: fixture.legacyRevision });
    if (path === '/api/v3/journey') {
      if (!fixture.authenticated) return reply({ error: { code: 'sign_in_required' } }, 401);
      if (method === 'GET') return reply({ backup: fixture.backup, revision: fixture.revision, ...(fixture.formatsWithData ? { formatsWithData: fixture.formatsWithData } : {}) });
      if (['PUT', 'DELETE'].includes(method)) {
        if (fixture.rejectWritesWith426) return reply({ error: { code: 'client_upgrade_required' } }, 426);
        if (body.expectedRevision !== fixture.revision) return reply({ error: { code: 'revision_conflict' } }, 409);
        fixture.revision += 1;
        fixture.backup = method === 'DELETE' ? null : { revision: fixture.revision, updatedAt: fixedNow, snapshot: body.snapshot };
        return reply({ backup: fixture.backup, revision: fixture.revision });
      }
    }
    errors.push(`Unexpected mock API route: ${method} ${path}`);
    return reply({ error: { code: 'not_found' } }, 404);
  });
  const page = await context.newPage(); if (assist) installViewportNavigation(page);
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === origin && !url.pathname.startsWith('/api/') && response.status() >= 400) errors.push(`${response.status()} ${url.pathname}`);
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('.game-lobby').waitFor();
  fixture.page = page;
  fixture.context = context;
  return fixture;
}

async function signIn(fixture, email = fixture.email) {
  const page = fixture.page;
  await page.locator('#account-email').fill(email);
  await page.locator('[data-account-form="email"] button[type="submit"]').click();
  await page.locator('#account-token').waitFor();
  await idle(page);
  await page.locator('#account-token').fill('123456');
  await page.locator('[data-account-form="verify"] button[type="submit"]').click();
  await page.locator('.account-identity').waitFor();
  await idle(page);
}

try {
  const seed = createProfile({ now: fixedNow });
  seed.coins = 4321;
  const desktop = await fixturePage(seed);
  const page = desktop.page;
  assert.deepEqual(await readProfile(page), seed);
  assert.equal(desktop.calls.length, 0, 'Guest gameplay must not require an account lookup');
  await action(page, 'account-open').click();
  await page.locator('#account-email').waitFor();
  await idle(page);
  assert.deepEqual(await readProfile(page), seed);
  assert.equal(mutations(desktop).length, 0);
  await shot(page, 'account-desktop-guest.png');
  complete('Guest play and opening the account screen preserve the existing local journey');

  await signIn(desktop);
  assert.deepEqual(await readProfile(page), seed);
  assert.equal(mutations(desktop).length, 0, 'Sign-in must not automatically upload or overwrite local/cloud progress');
  assert.equal(desktop.calls.filter(call => call.path.endsWith('/auth/otp')).length, 1);
  assert.equal(desktop.calls.filter(call => call.path.endsWith('/auth/verify')).length, 1);
  assert.equal(await page.locator('#account-token').count(), 0);
  const storage = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]))));
  assert(!storage.includes(desktop.email), 'Account email must not persist in local storage');
  assert(!/access_token|refresh_token|supabase\.auth/.test(storage), 'Auth credentials must not persist in local storage');
  complete('Mock OTP sign-in reads the account and cloud status without uploading, merging or storing credentials');

  await action(page, 'account-upload').click();
  await idle(page);
  assert.equal(desktop.revision, 1);
  assert.deepEqual(desktop.backup.snapshot, createSnapshot(seed));
  assert.deepEqual(await readProfile(page), seed);
  assert.equal(mutations(desktop).length, 1);
  await shot(page, 'account-desktop-backed-up.png');
  complete('Only the explicit upload button creates a revisioned cloud backup');

  const distant = structuredClone(seed); distant.coins = 9876;
  desktop.revision = 2;
  desktop.backup = { revision: 2, updatedAt: fixedNow, snapshot: createSnapshot(distant) };
  await action(page, 'account-refresh').click(); await idle(page);
  assert.deepEqual(await readProfile(page), seed);
  await action(page, 'account-confirm-restore').click();
  assert(await page.locator('.account-confirmation').isVisible(), 'Confirmation must appear immediately without navigating to another module');
  await page.locator('.account-confirmation').waitFor();
  assert.deepEqual(await readProfile(page), seed, 'Opening restore confirmation must not change local progress');
  await action(page, 'account-restore').click(); await idle(page);
  assert.deepEqual(await readProfile(page), distant);
  assert.deepEqual((await readRecovery(page)).snapshot, createSnapshot(seed));
  await action(page, 'restore-recovery').click();
  await action(page, 'confirm-restore-recovery').waitFor();
  assert.deepEqual(await readProfile(page), distant);
  await action(page, 'confirm-restore-recovery').click();
  await page.waitForFunction(({ key, coins }) => JSON.parse(localStorage.getItem(key)).coins === coins, { key: PROFILE_KEY, coins: seed.coins });
  assert.deepEqual(await readProfile(page), seed);
  assert.deepEqual((await readRecovery(page)).snapshot, createSnapshot(distant));
  assert.deepEqual(desktop.backup.snapshot, createSnapshot(distant));
  complete('Confirmed cloud restore preserves the old local save; its recovery action restores that save and retains the displaced journey');

  const competing = structuredClone(seed); competing.coins = 6543;
  desktop.revision = 3;
  desktop.backup = { revision: 3, updatedAt: fixedNow, snapshot: createSnapshot(competing) };
  await action(page, 'account-upload').click(); await idle(page);
  await page.locator('.account-messages .is-conflict').waitFor();
  assert(await action(page, 'account-upload').isDisabled());
  assert(await action(page, 'account-confirm-restore').isDisabled());
  assert.deepEqual(await readProfile(page), seed);
  assert.deepEqual(desktop.backup.snapshot, createSnapshot(competing));
  const conflictWrites = mutations(desktop).length;
  await shot(page, 'account-desktop-conflict.png');
  await action(page, 'account-refresh').click(); await idle(page);
  assert.equal(mutations(desktop).length, conflictWrites, 'Reviewing a conflict must not automatically retry a write');
  assert.equal(await action(page, 'account-upload').isDisabled(), false);
  await action(page, 'account-upload').click(); await idle(page);
  assert.equal(desktop.revision, 4);
  assert.deepEqual(desktop.backup.snapshot, createSnapshot(seed));
  complete('A stale revision shows a conflict, disables changes, and needs explicit reread plus another upload');

  await action(page, 'account-confirm-delete').click();
  assert(await page.locator('.account-confirmation').isVisible(), 'Confirmation must appear immediately without navigating to another module');
  assert(desktop.backup);
  await action(page, 'account-cancel-confirmation').click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('[data-viewport-surface="account"] [data-viewport-action="module"][aria-selected="true"]').getAttribute('data-viewport-target'), 'cloud');
  assert(await page.evaluate(() => document.activeElement?.tagName !== 'BODY' && !document.activeElement?.closest('[hidden],[inert]')), 'Cancelling confirmation restores visible keyboard focus in the cloud module');
  assert(desktop.backup);
  await action(page, 'account-confirm-delete').click();
  assert(await page.locator('.account-confirmation').isVisible(), 'Confirmation must appear immediately without navigating to another module');
  await action(page, 'account-delete').click(); await idle(page);
  assert.equal(desktop.backup, null);
  assert.equal(desktop.revision, 5);
  assert.deepEqual(await readProfile(page), seed);
  await action(page, 'account-upload').click(); await idle(page);
  assert.equal(mutations(desktop).at(-1).body.expectedRevision, 5);
  assert.equal(desktop.revision, 6);
  complete('Cloud deletion requires confirmation, preserves local progress and retains the revision when recreating a backup');

  await page.locator('.game-brand[data-action="home"]').click();
  await page.locator('.game-dock [data-action="arena"]').click();
  await action(page, 'start').click();
  await action(page, 'confirm-start').click();
  await page.locator('.player-hand').waitFor();
  await action(page, 'battle-menu').click();
  await action(page, 'navigate-confirm').click();
  await action(page, 'account-open').click();
  await page.locator('.account-shell').waitFor(); await idle(page);
  const pending = await readProfile(page);
  const savedBattle = await page.evaluate(key => localStorage.getItem(key), battleKey);
  assert(pending.pending);
  assert(await action(page, 'account-upload').isDisabled());
  assert(await action(page, 'account-confirm-restore').isDisabled());
  assert.match(await page.locator('.account-panel.local').innerText(), /對局或活動旅程尚未結束/);
  await action(page, 'account-logout').click(); await idle(page);
  assert.deepEqual(await readProfile(page), pending);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), battleKey), savedBattle);
  complete('Leaving a live battle preserves it and blocks upload/restore; logout keeps the full local journey and match');

  const mobile = await fixturePage(seed, { mobile: true });
  await action(mobile.page, 'account-open').click(); await mobile.page.locator('#account-email').waitFor(); await idle(mobile.page);
  await shot(mobile.page, 'account-mobile-guest.png');
  await signIn(mobile, `${'traveller'.repeat(8)}@example.test`);
  await action(mobile.page, 'account-upload').click(); await idle(mobile.page);
  await shot(mobile.page, 'account-mobile-signed-in.png');
  await action(mobile.page, 'account-confirm-restore').click();
  assert(await mobile.page.locator('.account-confirmation').isVisible(), 'Confirmation must appear immediately without navigating to another module');
  await shot(mobile.page, 'account-mobile-confirmation.png');
  complete('390px mobile guest, long-email account, backup and confirmation screens have no horizontal overflow');

  const unavailable = await fixturePage(seed, { emailEnabled: false });
  await action(unavailable.page, 'account-open').click(); await idle(unavailable.page);
  assert.match(await unavailable.page.locator('.account-welcome').innerText(), /登入暫未開放/);
  assert.equal(await unavailable.page.locator('[data-account-form]').count(), 0);
  assert.deepEqual(await readProfile(unavailable.page), seed);
  complete('Unconfigured email delivery has honest unavailable UI and leaves guest progress intact');

  const oldServer = await fixturePage(seed, { mobile: true, authenticated: true, journeyVersions: undefined });
  // Deliberately omit capabilities to model an already deployed pre-v2 server.
  oldServer.journeyVersions = undefined;
  const legacy = structuredClone(seed); legacy.version = 3; legacy.collectionVersion = 1; legacy.collectionExpansion = 1; delete legacy.wx01; delete legacy.expansion;
  legacy.coins = 987;
  legacy.instances.forEach(card => { delete card.printId; });
  for (const key of ['inventory', 'levels']) legacy[key] = Object.fromEntries(LEGACY_CARD_IDS.map(id => [id, legacy[key][id]]));
  const legacySnapshot = { format: 'mythseal.offline-journey', version: 1, profile: legacy };
  oldServer.legacyRevision = 8; oldServer.legacyBackup = { revision: 8, updatedAt: fixedNow, snapshot: legacySnapshot };
  await action(oldServer.page, 'account-open').click(); await idle(oldServer.page);
  assert(await action(oldServer.page, 'account-upload').isDisabled());
  assert(await action(oldServer.page, 'account-confirm-delete').isDisabled());
  assert.match(await oldServer.page.locator('.account-panel.cloud').innerText(), /新版旅程的雲端備份尚未開放/);
  await action(oldServer.page, 'account-confirm-restore').click();
  assert(await oldServer.page.locator('.account-confirmation').isVisible(), 'Confirmation must appear immediately without navigating to another module');
  await action(oldServer.page, 'account-restore').click(); await idle(oldServer.page);
  assert.deepEqual(await readProfile(oldServer.page), restoreSnapshot(legacySnapshot, { now: fixedNow }));
  assert.deepEqual((await readRecovery(oldServer.page)).snapshot, createSnapshot(seed));
  assert.equal(mutations(oldServer).length, 0);
  await shot(oldServer.page, 'account-mobile-legacy-restore.png');
  complete('Old-server capability absence blocks v5 upload/delete while explicit v1 restore migrates copies and preserves v5 recovery');

  // Restore holds the profile fence strictly (docs/LOCAL-COMMANDS.md §11): a fence left
  // "writing" refuses it with nothing changed, and the next page load's own save heals it.
  const strict = await fixturePage(seed), strictPage = strict.page;
  const fenceState = (state = null) => strictPage.evaluate(async state => {
    const store = (await import('/profile-fence.mjs')).createIndexedDBFence(indexedDB);
    if (state) await store.write({ v: 1, state });
    return (await store.read())?.state ?? null;
  }, state);
  const earlier = structuredClone(seed); earlier.coins = 2468;
  const recoveryCopy = JSON.stringify({ savedAt: fixedNow, snapshot: createSnapshot(earlier) });
  await strictPage.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: recoveryKey, value: recoveryCopy });
  assert.equal(await fenceState(), 'settled', 'the startup save records the fence');
  await fenceState('writing');
  await action(strictPage, 'account-open').click(); await idle(strictPage);
  await action(strictPage, 'restore-recovery').click();
  await action(strictPage, 'confirm-restore-recovery').click();
  await strictPage.locator('.toast', { hasText: '上次儲存未能完整確認' }).waitFor();
  assert.deepEqual(await readProfile(strictPage), seed, 'the refused restore changed nothing');
  assert.equal(await strictPage.evaluate(key => localStorage.getItem(key), recoveryKey), recoveryCopy);
  // The dialog stays open; pressing it again repeats the fence's reason, never 回復備份已更新.
  await strictPage.evaluate(() => document.querySelector('.toast')?.remove());
  await action(strictPage, 'confirm-restore-recovery').click();
  await strictPage.locator('.toast', { hasText: '上次儲存未能完整確認' }).waitFor();
  assert.deepEqual(await readProfile(strictPage), seed, 'the second refusal changed nothing');
  await strictPage.reload(); await strictPage.locator('.game-lobby').waitFor();
  assert.equal(await fenceState(), 'settled', 'the reload healed it');
  await action(strictPage, 'account-open').click(); await idle(strictPage);
  await action(strictPage, 'restore-recovery').click();
  await action(strictPage, 'confirm-restore-recovery').click();
  await strictPage.waitForFunction(({ key, coins }) => JSON.parse(localStorage.getItem(key)).coins === coins, { key: PROFILE_KEY, coins: earlier.coins });
  assert.deepEqual((await readRecovery(strictPage)).snapshot, createSnapshot(seed));
  complete('Restore refuses on an unsettled profile fence with nothing changed, again when pressed again; after a reload heals it, the local recovery restore completes');

  // Required update card (minClient > current web version): zero launch calls, pauses cloud upload,
  // keeps offline play and cloud restore working, and renders reload hint with no overflow on 390px mobile.
  const reqProfile = structuredClone(seed); reqProfile.coins = 1111;
  const reqCloud = structuredClone(seed); reqCloud.coins = 7654;
  const reqFixture = await fixturePage(reqProfile, { mobile: true, authenticated: true, minClient: { web: '9.0.0', ios: '9.0.0' } });
  reqFixture.revision = 4;
  reqFixture.backup = { revision: 4, updatedAt: fixedNow, snapshot: createSnapshot(reqCloud) };
  assert.equal(reqFixture.calls.length, 0, 'Required update policy must not add launch-time network calls');
  await action(reqFixture.page, 'account-open').click(); await idle(reqFixture.page);
  const reqCard = reqFixture.page.locator('.account-update-card[data-update-level="required"]');
  await reqCard.waitFor();
  assert.match(await reqCard.innerText(), /雲端備份目前已暫停/);
  assert.match(await reqCard.innerText(), /v9\.0\.0/);
  assert.equal(await reqCard.locator('[data-action="account-reload"]').count(), 1);
  assert.equal(await reqCard.locator('a[href*="apps.apple.com"]').count(), 0);
  assert(await action(reqFixture.page, 'account-upload').isDisabled(), 'Required update disables cloud upload');
  assert.equal(await action(reqFixture.page, 'account-confirm-restore').isDisabled(), false, 'Required update keeps cloud restore enabled');
  await shot(reqFixture.page, 'account-mobile-update-required.png');
  await action(reqFixture.page, 'account-confirm-restore').click();
  await action(reqFixture.page, 'account-restore').click(); await idle(reqFixture.page);
  assert.deepEqual(await readProfile(reqFixture.page), reqCloud);
  assert.equal(mutations(reqFixture).length, 0);
  complete('Required update card in 旅程閣 pauses cloud upload while preserving zero launch calls and working cloud restore');

  // Recommended update note (recommendedClient > current version, minClient <= current):
  // quiet dismissible notice; cloud upload stays available.
  const recFixture = await fixturePage(seed, { authenticated: true, minClient: { web: '0.5.1' }, recommendedClient: { web: '9.0.0' } });
  assert.equal(recFixture.calls.length, 0, 'Recommended update policy must not add launch-time network calls');
  await action(recFixture.page, 'account-open').click(); await idle(recFixture.page);
  const recCard = recFixture.page.locator('.account-update-card[data-update-level="recommended"]');
  await recCard.waitFor();
  assert.match(await recCard.innerText(), /v9\.0\.0/);
  assert.equal(await action(recFixture.page, 'account-upload').isDisabled(), false, 'Recommended update keeps cloud upload enabled');
  await shot(recFixture.page, 'account-desktop-update-recommended.png');
  await action(recFixture.page, 'account-dismiss-update').click();
  await recFixture.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await recFixture.page.locator('.account-update-card').count(), 0, 'Dismiss hides the recommended update note');
  assert(await recFixture.page.evaluate(() => document.activeElement?.tagName !== 'BODY' && !document.activeElement?.closest('[hidden],[inert]')), 'Dismissing the recommended update note restores visible keyboard focus');
  await action(recFixture.page, 'account-upload').click(); await idle(recFixture.page);
  assert.equal(recFixture.revision, 1);
  complete('Recommended update note in 旅程閣 is dismissible, restores keyboard focus, and leaves cloud upload unblocked');

  // Unassisted layout and hit-test actionability across signed-out (entry, OTP step, welcome,
  // no-card) and signed-in (required + mid-session 426) without installViewportNavigation.
  const waitFrames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const openCloudRaw = async page => {
    await page.locator('[data-action="account-open"]').click();
    await idle(page);
    await waitFrames(page);
    const cloudTab = page.locator('[data-viewport-surface="account"] [data-viewport-action="module"][data-viewport-target="cloud"]');
    if (await cloudTab.getAttribute('aria-selected') !== 'true') {
      await cloudTab.click();
      await waitFrames(page);
    }
  };
  const assertTappable = async (page, selector, label, { ceilingSelector = '.game-dock', minHits = 15, minHeight = 43.5, trial = true } = {}) => {
    await waitFrames(page);
    const probe = await page.evaluate(({ selector, ceilingSelector }) => {
      const el = document.querySelector(selector);
      const ceiling = document.querySelector(ceilingSelector);
      if (!el || el.closest('[hidden],[inert]') || getComputedStyle(el).visibility === 'hidden') {
        return { visible: false };
      }
      const r = el.getBoundingClientRect();
      const c = ceiling?.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return { visible: false };
      let hits = 0;
      let centerOk = false;
      for (const yf of [0.2, 0.5, 0.8]) {
        for (const xf of [0.1, 0.3, 0.5, 0.7, 0.9]) {
          const x = r.left + r.width * xf;
          const y = r.top + r.height * yf;
          const hit = (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) ? document.elementFromPoint(x, y) : null;
          const ok = Boolean(hit && (hit === el || el.contains(hit)));
          if (ok) hits += 1;
          if (xf === 0.5 && yf === 0.5) centerOk = ok;
        }
      }
      return {
        visible: true,
        hits,
        centerOk,
        disabled: Boolean(el.disabled),
        rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height },
        ceilingTop: c ? c.top : null,
      };
    }, { selector, ceilingSelector });
    assert(probe.visible, `${label}: ${selector} must be visible without auto-navigation`);
    assert(probe.rect.height >= minHeight, `${label}: ${selector} height ${probe.rect.height} < ${minHeight}`);
    assert(probe.ceilingTop !== null && probe.rect.bottom <= probe.ceilingTop + 1, `${label}: ${selector} overlaps ${ceilingSelector} (${JSON.stringify(probe)})`);
    assert(probe.centerOk && probe.hits >= minHits, `${label}: ${selector} hit-test ${probe.hits}/15 (centerOk=${probe.centerOk}, ${JSON.stringify(probe)})`);
    if (trial && !probe.disabled) await page.locator(selector).click({ trial: true });
    return probe;
  };
  const closeFixture = async fixture => {
    const idx = contexts.indexOf(fixture.context);
    if (idx >= 0) contexts.splice(idx, 1);
    await fixture.context.close();
  };

  const updateViewports = [
    { name: '320x568', width: 320, height: 568, mobile: true, verifyReload: true },
    { name: '375x548', width: 375, height: 548, mobile: true, verifyReload: true },
    { name: '375x667', width: 375, height: 667, mobile: true, verifyReload: true },
    { name: '390x844', width: 390, height: 844, mobile: true, verifyReload: false },
    { name: '1280x720', width: 1280, height: 720, mobile: false, verifyReload: false },
    { name: '1440x1000', width: 1440, height: 1000, mobile: false, verifyReload: true },
  ];
  for (const level of ['required', 'recommended']) {
    for (const vp of updateViewports) {
      const fx = await fixturePage(reqProfile, {
        assist: false,
        mobile: vp.mobile,
        viewport: { width: vp.width, height: vp.height },
        authenticated: false,
        minClient: level === 'required' ? { web: '9.0.0' } : { web: '0.5.1' },
        ...(level === 'recommended' ? { recommendedClient: { web: '9.0.0' } } : {}),
      });
      try {
        const tag = `${vp.name} signed-out ${level}`;
        assert.equal(fx.calls.length, 0, `${tag}: zero launch-time API calls`);
        await openCloudRaw(fx.page);
        await noOverflow(fx.page, tag);
        assert.equal(await fx.page.locator('[data-viewport-module="cloud"] .viewport-pagination').count(), 0, `${tag}: signed-out cloud panel must stay unpaginated`);
        const panelScroll = await fx.page.evaluate(() => {
          const panel = document.querySelector('.account-panel.cloud');
          return { sh: panel.scrollHeight, ch: panel.clientHeight, bottom: panel.getBoundingClientRect().bottom, dockTop: document.querySelector('.game-dock').getBoundingClientRect().top };
        });
        assert(panelScroll.bottom <= panelScroll.dockTop + 1, `${tag}: cloud panel extends under dock (${JSON.stringify(panelScroll)})`);
        assert(panelScroll.sh <= panelScroll.ch + 2, `${tag}: cloud panel overflows on arrival (${JSON.stringify(panelScroll)})`);
        await assertTappable(fx.page, '#account-email', tag);
        await assertTappable(fx.page, '[data-account-form="email"] button[type="submit"]', tag);
        assert(await fx.page.locator(`.account-update-card[data-update-level="${level}"]`).isVisible(), `${tag}: update card visible on arrival`);
        await assertTappable(fx.page, '[data-action="account-reload"]', tag);
        if (level === 'recommended') {
          await assertTappable(fx.page, '[data-action="account-dismiss-update"]', tag);
        }
        assert.equal(fx.calls.filter(c => c.path.endsWith('/auth/otp')).length, 0, `${tag}: no unintended OTP request`);
        // Exercise OTP step 2 (six-digit code + email change) on the tightest and reference sizes.
        if (['320x568', '375x548', '375x667', '1440x1000'].includes(vp.name)) {
          await fx.page.locator('#account-email').fill('traveller@example.test');
          await fx.page.locator('[data-account-form="email"] button[type="submit"]').click();
          await fx.page.locator('#account-token').waitFor();
          await idle(fx.page);
          await fx.page.locator('.toast').waitFor({ state: 'detached', timeout: 5000 });
          await assertTappable(fx.page, '#account-token', `${tag} otp`);
          await assertTappable(fx.page, '[data-account-form="verify"] button[type="submit"]', `${tag} otp`);
          await assertTappable(fx.page, '[data-action="account-change-email"]', `${tag} otp`, { minHeight: 38 });
          const otpScroll = await fx.page.evaluate(() => {
            const p = document.querySelector('.account-panel.cloud');
            const r = p.getBoundingClientRect();
            return { sh: p.scrollHeight, ch: p.clientHeight, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
          });
          if (otpScroll.sh > otpScroll.ch + 1) {
            await fx.page.mouse.move(otpScroll.cx, otpScroll.cy);
            await fx.page.mouse.wheel(0, otpScroll.sh);
            await fx.page.waitForFunction(() => {
              const p = document.querySelector('.account-panel.cloud');
              return p && p.scrollTop >= p.scrollHeight - p.clientHeight - 2;
            }, null, { timeout: 3000 });
          }
          await assertTappable(fx.page, '[data-action="account-reload"]', `${tag} otp`);
          if (otpScroll.sh > otpScroll.ch + 1) {
            await fx.page.mouse.move(otpScroll.cx, otpScroll.cy);
            await fx.page.mouse.wheel(0, -otpScroll.sh);
            await fx.page.waitForFunction(() => {
              const p = document.querySelector('.account-panel.cloud');
              return p && p.scrollTop <= 1;
            }, null, { timeout: 3000 });
          }
          await fx.page.locator('[data-action="account-change-email"]').click();
          await fx.page.locator('#account-email').waitFor();
          assert.equal(fx.calls.filter(c => c.path.endsWith('/auth/otp')).length, 1, `${tag} otp: changing email must not resend OTP`);
        }
        if (vp.verifyReload && (level === 'required' || vp.name === '375x548')) {
          await Promise.all([
            fx.page.waitForEvent('load'),
            fx.page.locator('[data-action="account-reload"]').click(),
          ]);
          if (level === 'recommended') {
            await fx.page.locator('.game-lobby').waitFor();
            await openCloudRaw(fx.page);
          }
        }
        if (level === 'recommended' && vp.name !== '1280x720') {
          await fx.page.locator('[data-action="account-dismiss-update"]').click();
          await waitFrames(fx.page);
          assert.equal(await fx.page.locator('.account-update-card').count(), 0, `${tag}: dismiss hides recommended card`);
          const focusState = await fx.page.evaluate(() => {
            const active = document.activeElement;
            return {
              tag: active?.tagName || null,
              role: active?.getAttribute?.('role') || null,
              target: active?.dataset?.viewportTarget || null,
              selected: active?.getAttribute?.('aria-selected') || null,
              hidden: Boolean(active?.closest?.('[hidden],[inert]')),
            };
          });
          assert.deepEqual(focusState, { tag: 'BUTTON', role: 'tab', target: 'cloud', selected: 'true', hidden: false }, `${tag}: signed-out dismiss focuses the selected cloud tab instead of #account-email`);
          assert(await fx.page.locator('#account-email').isVisible(), `${tag}: email input stays visible after dismiss`);
          assert.equal(fx.calls.filter(c => c.path.endsWith('/auth/otp')).length, ['320x568', '375x548', '375x667', '1440x1000'].includes(vp.name) ? 1 : 0, `${tag}: dismiss sends no OTP`);
        }
      } finally {
        await closeFixture(fx);
      }
    }
  }
  for (const vp of updateViewports.slice(0, 2)) {
    const fx = await fixturePage(reqProfile, {
      assist: false,
      mobile: true,
      viewport: { width: vp.width, height: vp.height },
      authenticated: false,
      emailEnabled: false,
      minClient: { web: '9.0.0' },
    });
    try {
      const tag = `${vp.name} signed-out welcome required`;
      await openCloudRaw(fx.page);
      assert.equal(await fx.page.locator('[data-viewport-module="cloud"] .viewport-pagination').count(), 0, `${tag}: welcome panel stays unpaginated`);
      assert(await fx.page.locator('.account-welcome').isVisible(), `${tag}: welcome panel visible on arrival`);
      await assertTappable(fx.page, '[data-action="account-reload"]', tag);
    } finally {
      await closeFixture(fx);
    }
  }
  for (const vp of [updateViewports[3], updateViewports[5]]) {
    const fx = await fixturePage(reqProfile, { assist: false, mobile: vp.mobile, viewport: { width: vp.width, height: vp.height }, authenticated: false });
    try {
      const tag = `${vp.name} signed-out no-card`;
      await openCloudRaw(fx.page);
      assert.equal(await fx.page.locator('.account-update-card').count(), 0, `${tag}: no update card`);
      assert.equal(await fx.page.locator('[data-viewport-module="cloud"] .viewport-pagination').count(), 0, `${tag}: unpaginated`);
      await assertTappable(fx.page, '#account-email', tag);
      await assertTappable(fx.page, '[data-account-form="email"] button[type="submit"]', tag);
    } finally {
      await closeFixture(fx);
    }
  }
  complete('Signed-out 旅程閣 keeps email, submit, OTP step, welcome state, and both update levels reachable above the dock without pagination across 320x568–1440x1000');

  // Signed-in newerFormat + recommended: suppress duplicate paused backup/restore conflict line
  // while the card is visible, and restore it immediately once dismissed.
  {
    const fx = await fixturePage(reqProfile, {
      assist: false,
      mobile: true,
      viewport: { width: 375, height: 667 },
      authenticated: true,
      minClient: { web: '0.5.1' },
      recommendedClient: { web: '9.0.0' },
      formatsWithData: [3, 99],
    });
    fx.revision = 4;
    fx.backup = { revision: 4, updatedAt: fixedNow, snapshot: createSnapshot(reqCloud) };
    try {
      await openCloudRaw(fx.page);
      const card = fx.page.locator('.account-update-card[data-update-level="recommended"]');
      assert(await card.isVisible(), 'newerFormat + recommended: card visible on arrival');
      assert.match(await card.innerText(), /目前版本已暫停備份與恢復/);
      assert.equal(await fx.page.locator('.account-panel.cloud .account-message.is-conflict').count(), 0, 'newerFormat + recommended: no duplicate conflict banner while card is shown');
      await fx.page.locator('[data-action="account-dismiss-update"]').click();
      await waitFrames(fx.page);
      assert.equal(await fx.page.locator('.account-update-card').count(), 0, 'newerFormat + recommended: dismiss hides card');
      assert.equal(await fx.page.locator('.account-panel.cloud .account-message.is-conflict').count(), 1, 'newerFormat + recommended: paused warning returns after dismiss');
      assert(await fx.page.locator('[data-action="account-upload"]').isDisabled(), 'newerFormat: upload stays disabled after dismiss');
      assert(await fx.page.locator('[data-action="account-confirm-restore"]').isDisabled(), 'newerFormat: restore stays disabled after dismiss');
    } finally {
      await closeFixture(fx);
    }
  }

  const assertCleanSignedInGeometry = async (page, label) => {
    await noOverflow(page, label);
    await waitFrames(page);
    const geom = await page.evaluate(() => {
      const box = el => {
        if (!el || el.closest('[hidden]')) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, height: r.height };
      };
      const active = document.querySelector('[data-viewport-surface="account"] [data-viewport-module]:not([hidden])');
      const list = active?.querySelector('[data-viewport-list]');
      const visibleItems = list ? [...list.children].filter(el => !el.hidden).map(el => ({ cls: el.className, ...box(el) })) : [];
      return {
        dock: box(document.querySelector('.game-dock')),
        pager: box(active?.querySelector('.viewport-pagination')),
        visibleItems,
      };
    });
    assert(geom.dock && geom.pager, `${label}: dock and pager must be visible`);
    assert(geom.pager.bottom <= geom.dock.top + 1, `${label}: pager overlaps dock (${JSON.stringify(geom)})`);
    for (const item of geom.visibleItems) {
      assert(item.bottom <= geom.pager.top + 1, `${label}: visible item overlaps pager (${JSON.stringify({ item, pager: geom.pager })})`);
    }
  };

  for (const vp of updateViewports.slice(0, 3)) {
    const fx = await fixturePage(reqProfile, {
      assist: false,
      mobile: true,
      viewport: { width: vp.width, height: vp.height },
      authenticated: true,
      minClient: { web: '9.0.0' },
    });
    fx.revision = 4;
    fx.backup = { revision: 4, updatedAt: fixedNow, snapshot: createSnapshot(reqCloud) };
    try {
      const tag = `${vp.name} signed-in required`;
      await openCloudRaw(fx.page);
      await assertCleanSignedInGeometry(fx.page, `${tag} page 1`);
      await assertTappable(fx.page, '[data-action="account-reload"]', `${tag} page 1`, { ceilingSelector: '[data-viewport-module="cloud"] .viewport-pagination' });
      const nextSel = '[data-viewport-module="cloud"] [data-viewport-action="next"]';
      const prevSel = '[data-viewport-module="cloud"] [data-viewport-action="previous"]';
      await assertTappable(fx.page, nextSel, `${tag} page 1`);
      const callsBeforePage = fx.calls.length;
      await fx.page.locator(nextSel).click();
      await assertCleanSignedInGeometry(fx.page, `${tag} page 2`);
      await assertTappable(fx.page, prevSel, `${tag} page 2`);
      await fx.page.locator(prevSel).click();
      await assertCleanSignedInGeometry(fx.page, `${tag} back to page 1`);
      assert.equal(fx.calls.length, callsBeforePage, `${tag}: paging Previous/Next must trigger zero requests`);
    } finally {
      await closeFixture(fx);
    }
  }

  for (const vp of [updateViewports[0], updateViewports[1], updateViewports[2], updateViewports[3], updateViewports[5]]) {
    const fx = await fixturePage(reqProfile, {
      assist: false,
      mobile: vp.mobile,
      viewport: { width: vp.width, height: vp.height },
      authenticated: true,
      minClient: { web: '0.5.1' },
      rejectWritesWith426: true,
    });
    fx.revision = 4;
    fx.backup = { revision: 4, updatedAt: fixedNow, snapshot: createSnapshot(reqCloud) };
    try {
      const tag = `${vp.name} signed-in mid-session 426`;
      await openCloudRaw(fx.page);
      const nextBtn = fx.page.locator('[data-viewport-module="cloud"] [data-viewport-action="next"]');
      const uploadBtn = fx.page.locator('[data-action="account-upload"]');
      for (let i = 0; i < 10; i += 1) {
        if (await uploadBtn.isVisible().catch(() => false)) break;
        assert(await nextBtn.isEnabled(), `${tag}: upload button must be reachable via Next`);
        await nextBtn.click();
        await waitFrames(fx.page);
      }
      await uploadBtn.click();
      await idle(fx.page);
      await waitFrames(fx.page);
      // Required card must appear immediately without auto-navigation or duplicate error banner.
      const card = fx.page.locator('#account-update-required[data-update-level="required"]');
      assert(await card.isVisible(), `${tag}: required card must be revealed immediately after 426`);
      assert.equal(await fx.page.locator('.account-messages .is-error').count(), 0, `${tag}: no duplicate client_upgrade_required banner while required card shows`);
      assert.doesNotMatch(await card.innerText(), /v0\.5\.1/, `${tag}: must not quote stale minClient`);
      assert.match(await card.innerText(), /請更新遊戲至最新版本才可備份/);
      await assertCleanSignedInGeometry(fx.page, `${tag} card page`);
      await assertTappable(fx.page, '[data-action="account-reload"]', tag, { ceilingSelector: '[data-viewport-module="cloud"] .viewport-pagination' });
      const callsBeforePage = fx.calls.length;
      if (await nextBtn.isEnabled()) {
        await assertTappable(fx.page, '[data-viewport-module="cloud"] [data-viewport-action="next"]', tag);
        if (vp.name === '375x548') {
          await nextBtn.click();
          await waitFrames(fx.page);
          await assertTappable(fx.page, '[data-viewport-module="cloud"] [data-viewport-action="previous"]', tag);
          await fx.page.locator('[data-viewport-module="cloud"] [data-viewport-action="previous"]').click();
          await waitFrames(fx.page);
          assert.equal(fx.calls.length, callsBeforePage, `${tag}: Previous/Next triggers zero network calls`);
        }
      }
      if (vp.name === '375x667' || vp.name === '375x548') {
        await fx.page.locator('[data-viewport-surface="account"] [data-viewport-action="module"][data-viewport-target="tools"]').click();
        await assertCleanSignedInGeometry(fx.page, `${tag} tools tab`);
        await fx.page.locator('[data-viewport-surface="account"] [data-viewport-action="module"][data-viewport-target="cloud"]').click();
        await waitFrames(fx.page);
      }
      assert.equal(fx.calls.filter(c => c.path.endsWith('/auth/otp')).length, 0, `${tag}: zero OTP requests`);
      if (vp.verifyReload) {
        await Promise.all([
          fx.page.waitForEvent('load'),
          fx.page.locator('[data-action="account-reload"]').click(),
        ]);
      }
    } finally {
      await closeFixture(fx);
    }
  }
  complete('Signed-in required and mid-session 426 reveal the card immediately with reachable Reload, zero duplicate warning, and unobstructed paging across 320x568–1440x1000');

  assert.deepEqual(errors, [], 'Unexpected browser errors or failed static resources');
  console.log(JSON.stringify({ ok: true, evidence: 'Isolated browser UI with intercepted mock APIs; no live authentication or email delivery tested.', checks, screenshots, browserErrors: errors, externalOriginsBlocked: blockedExternal.size }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, evidence: 'Mock API UI smoke only', passed: checks, browserErrors: errors, error: error.stack }, null, 2));
  process.exitCode = 1;
} finally {
  await Promise.allSettled(contexts.map(context => context.close()));
  await browser.close();
}
