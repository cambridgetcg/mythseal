/** Short landscape acceptance for RELEASE-NEXT §12 item 17 (2026-10-15).
 * GAME_URL=http://127.0.0.1:4211/ [BROWSER=webkit] node tools/landscape-smoke.mjs
 * Synthetic profiles, mobile emulation, loopback assets and a stub account only.
 * LANDSCAPE_CSS_REF=998b614 serves the two original stylesheets as a negative
 * control, without changing the checkout; it must fail on the WX-01 buy button.
 * LANDSCAPE_SIZE=568x320 limits the run; 701x300, 740x300, 701x390, 844x390
 * and 932x430 are accepted for wider-landscape regressions. The default also
 * pressures scene controls at 568x276; its full prose/modals are not audited.
 * 390x300 and
 * 320x300 run only the narrow lobby / market-tab fallback checks.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createProfile, hydrateProfile, PROFILE_KEY, NODES, getInstanceSale, sellInstance,
  beginBattle, buyPack, startActivity, finishBattle, isNodeUnlocked } from '../progression.mjs';
import { mintInstance } from '../collection.mjs';
import { WX01_PRINTINGS } from '../printing-catalogue.mjs';
import { WORLDS } from '../stories.mjs';
import { viewportFrames } from './viewport-browser-helpers.mjs';

const browserName = process.env.BROWSER || 'chromium';
assert(['chromium', 'webkit'].includes(browserName), 'BROWSER must be chromium or webkit');
assert(process.env.GAME_URL, 'Set GAME_URL to this checkout on loopback, e.g. http://127.0.0.1:4211/');
const base = new URL(process.env.GAME_URL);
assert(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Landscape smoke requires loopback');
const root = fileURLToPath(new URL('../', import.meta.url));
const output = fileURLToPath(new URL('../test-results/', import.meta.url));
const runtime = fileURLToPath(new URL('../test-results/webkit-runtime', import.meta.url));
if (browserName === 'webkit' && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(runtime)) process.env.PLAYWRIGHT_BROWSERS_PATH = runtime;
const engines = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const { defaultBrowserType, ...device } = engines.devices[browserName === 'webkit' ? 'iPhone 15' : 'Pixel 7'];
const SIZES = [[667, 375], [640, 360], [568, 320], [700, 390], [667, 331], [568, 276]];
const REGRESSION_SIZES = [[701, 300], [740, 300], [844, 300], [732, 280], [701, 390], [844, 390], [932, 430]];
const FALLBACK_SIZES = [[390, 300], [320, 300]];
const sizes = process.env.LANDSCAPE_SIZE ? [...SIZES, ...REGRESSION_SIZES, ...FALLBACK_SIZES].filter(size => size.join('x') === process.env.LANDSCAPE_SIZE) : SIZES;
assert(sizes.length, 'LANDSCAPE_SIZE must name a supported contract or regression size');
const INSETS = [{ top: 0, right: 0, bottom: 0, left: 0 }, { top: 0, right: 47, bottom: 21, left: 47 }];
const now = '2026-09-22T12:00:00.000Z';
const cssRef = process.env.LANDSCAPE_CSS_REF;
const baselineCSS = new Map();
if (cssRef) {
  assert(/^[a-f0-9]{7,40}$/.test(cssRef), 'LANDSCAPE_CSS_REF must be a commit hash');
  for (const file of ['scene-navigation.css', 'expansion.css']) {
    baselineCSS.set(`/${file}`, execFileSync('git', ['show', `${cssRef}:${file}`], { cwd: root, encoding: 'utf8' }));
  }
}

const campaignNode = NODES.find(node => node.campaign && node.loanerDeck);
assert(campaignNode, 'fixture covers the optional campaign/loaner module');
const campaignWorld = WORLDS.find(world => world.nodeIds.includes(campaignNode.id));

function fixture() {
  let profile = createProfile({ now });
  for (const print of WX01_PRINTINGS) profile = mintInstance(profile, print.cardId, { printId: print.id, now, source: 'landscape-fixture' }).profile;
  // Populate both merchant lists, including longer printing labels; no empty-state pass.
  for (let i = 0; i < 3; i++) {
    const copy = profile.instances.find(item => !getInstanceSale(profile, item.uid).reason);
    assert(copy, 'fixture needs a sellable duplicate');
    profile = sellInstance(profile, copy.uid, now);
  }
  profile.coins = 50000; profile.dust = 1000; profile.wx01.seals = 250;
  profile.expansion.tickets = 2;
  // The loaner actions must be enabled, so their hit tests are meaningful.
  // The next campaign stage remains locked for the disabled travel check.
  profile.cleared = NODES.slice(0, NODES.indexOf(campaignNode)).map(node => node.id);
  return hydrateProfile(profile, { now });
}
const seed = fixture();
assert(isNodeUnlocked(seed, campaignNode.id), 'loaner fixture is unlocked');
const pendingSeed = hydrateProfile(beginBattle(seed, { kind: 'practice', now }).profile, { now });
const receiptSeed = hydrateProfile(buyPack(seed, { set: 'wx01', rng: () => .23, now }).profile, { now });
const activityStart = startActivity(seed, { route: 'loaner', rng: () => .23, now });
const activitySeed = hydrateProfile(finishBattle(activityStart.profile, {
  encounterId: activityStart.encounter.id, winner: 'player', finalResources: { hp: 6, pills: 7 }, now,
}).profile, { now });
assert(!activitySeed.pending && activitySeed.expansion.fireMountain.run?.phase === 'supply', 'activity fixture has the distinct supply-only resume strip');
const RESUME_FIXTURES = [['pending-battle', pendingSeed, 'resume'], ['WX-01-receipt', receiptSeed, 'pack-resume'], ['activity-supply', activitySeed, 'activity-resume']];
const contexts = new Set(), checks = [], measurements = [], errors = [];
let browser, currentPage, currentLabel = 'launch', failure = null;

async function pageFor([width, height], insets, profile = seed) {
  const context = await browser.newContext({ ...device, viewport: { width, height }, reducedMotion: 'reduce' });
  contexts.add(context);
  await context.addInitScript(({ seed, key, now, insets }) => {
    const NativeDate = Date, fixed = new NativeDate(now).getTime();
    globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } };
    Math.random = () => .23;
    if (!localStorage.getItem('landscape-smoke.seeded')) {
      localStorage.setItem('landscape-smoke.seeded', 'yes');
      localStorage.setItem(key, JSON.stringify(seed));
      localStorage.setItem('shanhai.experience.v1', JSON.stringify({ sound: false, motion: 'reduce', pace: 'fast' }));
    }
    const setItem = Storage.prototype.setItem;
    window.landscapeProfileWrites = 0;
    Storage.prototype.setItem = function(name, value) {
      if (this === localStorage && name === key) window.landscapeProfileWrites++;
      return setItem.call(this, name, value);
    };
    const apply = () => {
      for (const [side, px] of Object.entries(insets)) document.documentElement.style.setProperty(`--safe-area-inset-${side}`, `${px}px`);
    };
    if (document.documentElement) apply(); else document.addEventListener('readystatechange', apply, { once: true });
  }, { seed: profile, key: PROFILE_KEY, now, insets });
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === base.origin && url.pathname === '/api/v1/account' && request.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ authenticated: false, user: null, emailEnabled: true }) });
    }
    if (url.origin !== base.origin || url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method())) {
      errors.push(`Unexpected network ${request.method()} ${url.origin}${url.pathname}`);
      return route.abort('blockedbyclient');
    }
    if (baselineCSS.has(url.pathname)) return route.fulfill({ status: 200, contentType: 'text/css', body: baselineCSS.get(url.pathname) });
    return route.continue();
  });
  const page = await context.newPage(); currentPage = page; page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  await page.goto(base.href); await page.locator('.game-lobby').waitFor(); await viewportFrames(page);
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), [width, height], 'mobile viewport uses the requested CSS pixels');
  assert.deepEqual(await page.evaluate(() => Object.fromEntries(['top', 'right', 'bottom', 'left'].map(side => [side, parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--safe-area-inset-${side}`))]))), insets, 'all four safe-area overrides apply');
  return page;
}

// Geometry is checked BEFORE a real tap, so Playwright cannot scroll a hidden
// control into view and accidentally conceal a layout failure. No forced clicks.
async function controls(page, locator, label, { tabs = false, require = true } = {}) {
  currentLabel = label;
  const result = await locator.evaluateAll((nodes, tabs) => {
    // Off-page/inert items are excluded; explicitly selected controls still
    // fail if display, visibility or opacity hides them (including an ancestor).
    const shown = node => !node.closest('[hidden],[inert]');
    const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const name = node => node.dataset.viewportTarget || `${node.dataset.action || node.dataset.viewportAction}:${node.dataset.id || ''}`;
    const style = getComputedStyle(document.documentElement);
    const inset = side => parseFloat(style.getPropertyValue(`--safe-area-inset-${side}`)) || 0;
    const dock = document.querySelector('.game-dock'), d = dock && rect(dock);
    return nodes.filter(shown).map(node => {
      const r = rect(node), failures = [];
      if (!node.getClientRects().length || getComputedStyle(node).visibility !== 'visible') failures.push('not rendered');
      for (let up = node; up; up = up.parentElement) {
        if (Number(getComputedStyle(up).opacity) === 0) failures.push('transparent');
      }
      if (getComputedStyle(node).pointerEvents === 'none') failures.push('ignores pointer');
      if (r.width < 43.5 || r.height < 43.5) failures.push('smaller than 44px');
      if (r.left < inset('left') - .5 || r.right > innerWidth - inset('right') + .5 || r.top < inset('top') - .5 || r.bottom > innerHeight - inset('bottom') + .5) failures.push('outside safe viewport');
      for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
        const s = getComputedStyle(up), c = rect(up);
        if ((s.overflowX !== 'visible' && (r.left < c.left - .5 || r.right > c.right + .5)) || (s.overflowY !== 'visible' && (r.top < c.top - .5 || r.bottom > c.bottom + .5))) failures.push(`clipped by ${up.className || up.tagName}`);
      }
      if (d && !node.closest('.modal') && !dock.contains(node) && r.bottom > d.top + .5) failures.push('below dock top');
      // Disabled controls also need an unobscured label and footprint.
      const points = tabs ? [.15, .5, .85].flatMap(x => [.15, .5, .85].map(y => [x, y])) : [[.5, .5]];
      for (const [x, y] of points) {
        const hit = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
        if (!(hit === node || node.contains(hit))) failures.push(`covered at ${x}/${y} by ${hit?.className || hit?.tagName || 'nothing'}`);
      }
      return { name: name(node), rect: r, disabled: node.disabled, failures };
    });
  }, tabs);
  measurements.push({ label, controls: result });
  if (require) assert(result.length, `${label}: expected controls (not an empty/hidden module)`);
  assert.deepEqual(result.filter(control => control.failures.length), [], `${label}: clipped, covered or dock-obscured controls`);
}
async function tap(page, locator, label) {
  await controls(page, locator, label);
  await locator.tap(); await viewportFrames(page);
}
const go = (page, scene) => tap(page, page.locator(`.game-dock [data-action="${scene}"]`), `dock:${scene}`);
const tab = (page, id) => page.locator(`main>.viewport-module-tabs>[data-viewport-target="${id}"]`);
const ACTIONS = ['map-inspect', 'story-stage', 'travel', 'world-deck', 'travel-loaner', 'expansion-rewards', 'world-select',
  'ranked', 'activity-open', 'start', 'pack-set', 'buy-pack', 'wx01-odds', 'buy-box', 'wx01-redeem', 'wx01-story-choice', 'world',
  'ticket-open', 'buy-card', 'instance-inspect', 'instance-sell', 'buyback-instance'];
const PRIMARY = ACTIONS.map(action => `[data-action="${action}"]`).join(',');

// Text nodes have line boxes; element bounds alone miss cut glyphs and text
// painting over an adjacent button or pager. Scrollable chapter prose needs
// one complete visible line; the pack rules and roster captions must all fit.
async function readable(page, locator, label, { minimumLines = null, maximumLines = null, avoid = null } = {}) {
  currentLabel = label;
  const result = await locator.evaluateAll((nodes, { minimumLines, maximumLines, avoid }) => {
    const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const shown = node => !node.closest('[hidden],[inert]');
    const style = getComputedStyle(document.documentElement);
    const inset = side => parseFloat(style.getPropertyValue(`--safe-area-inset-${side}`)) || 0;
    const obstacles = avoid ? [...document.querySelectorAll(avoid)].filter(shown).map(rect) : [];
    const dock = document.querySelector('.game-dock');
    return nodes.filter(shown).map(node => {
      const failures = [], lines = [], bounds = { left: inset('left'), right: innerWidth - inset('right'), top: inset('top'), bottom: innerHeight - inset('bottom') };
      if (dock && !node.closest('.modal')) bounds.bottom = Math.min(bounds.bottom, rect(dock).top);
      for (let up = node; up && up !== document.body; up = up.parentElement) {
        const s = getComputedStyle(up), r = rect(up);
        if (s.display === 'none' || s.visibility !== 'visible' || Number(s.opacity) === 0) failures.push('text hidden');
        if (s.overflowX !== 'visible') { bounds.left = Math.max(bounds.left, r.left); bounds.right = Math.min(bounds.right, r.right); }
        if (s.overflowY !== 'visible') { bounds.top = Math.max(bounds.top, r.top); bounds.bottom = Math.min(bounds.bottom, r.bottom); }
      }
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (!text.textContent.trim()) continue;
        const range = document.createRange(); range.selectNodeContents(text);
        for (const r of range.getClientRects()) {
          if (r.width <= 0 || r.height <= 0) continue;
          const visible = r.left >= bounds.left - .5 && r.right <= bounds.right + .5 && r.top >= bounds.top - .5 && r.bottom <= bounds.bottom + .5;
          const overlap = obstacles.some(o => Math.min(r.right, o.right) - Math.max(r.left, o.left) > .5 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > .5);
          lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right, visible, overlap });
        }
      }
      const lineCount = items => new Set(items.map(line => Math.round(line.top))).size;
      if (!lines.length) failures.push('no rendered text');
      if (minimumLines === null ? lines.some(line => !line.visible) : lineCount(lines.filter(line => line.visible)) < minimumLines) failures.push(minimumLines === null ? 'clipped text' : `fewer than ${minimumLines} complete prose lines`);
      if (maximumLines !== null && lineCount(lines) > maximumLines) failures.push(`wraps beyond ${maximumLines} lines`);
      if (lines.some(line => line.overlap)) failures.push(`text overlaps ${avoid}`);
      return { text: node.textContent.trim(), lines, failures };
    });
  }, { minimumLines, maximumLines, avoid });
  measurements.push({ label, text: result });
  assert(result.length, `${label}: expected text`);
  assert.deepEqual(result.filter(item => item.failures.length), [], `${label}: unreadable text`);
}

async function pageExtent(page, label) {
  const extent = await page.evaluate(() => ({ viewport: [innerWidth, innerHeight], document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], scroll: [scrollX, scrollY] }));
  assert(extent.document[0] <= extent.viewport[0] + 1 && extent.document[1] <= extent.viewport[1] + 1 && extent.scroll.every(n => n === 0), `${label}: page scroll ${JSON.stringify(extent)}`);
}

async function inspectLobby(page, label) {
  // Card-fan buttons are intentionally replaced by the deck entry in this tier.
  const entries = page.locator('.lobby-continue,.lobby-trail button,.lobby-quest,.scene-deck-button,.lobby-ledger button,.lobby-leader button');
  assert(await entries.count() >= 5, `${label}: all lobby destinations exist`);
  await controls(page, entries, `${label}/lobby actions`);
  await readable(page, page.locator('.lobby-arrival h1'), `${label}/lobby heading`, { avoid: '.scene-deck-button,.lobby-quest' });
  await readable(page, page.locator('.scene-deck-button b'), `${label}/deck name`, { maximumLines: 1 });
  await pageExtent(page, label);
}

async function chapterText(page, label) {
  const travel = '.scene-chapter-module [data-action="travel"]';
  await readable(page, page.locator('.scene-chapter-module .destination-story'), `${label}/story prose`, { minimumLines: 1, avoid: travel });
  await readable(page, page.locator('.scene-chapter-module .panel-footnote'), `${label}/footnote`, { avoid: travel });
}

async function inspect(page, label) {
  await viewportFrames(page);
  await controls(page, page.locator('main>.viewport-module-tabs>button'), `${label}/all tabs`, { tabs: true });
  const module = page.locator('main>[data-viewport-module]:not([hidden])');
  assert.equal(await module.count(), 1, `${label}: one active module`);
  await controls(page, module.locator(PRIMARY), `${label}/actions`, { require: false });
  await controls(page, module.locator('.viewport-pagination>button'), `${label}/pager`, { require: false });
  if (await page.locator('main>.arena-paths').count()) await controls(page, page.locator('main>.arena-paths>button'), `${label}/arena paths`, { tabs: true });
  await pageExtent(page, label);
}

async function walkLists(page, active, label, inspectPage) {
  for (const list of await active.locator('[data-viewport-list]').all()) {
    const listId = await list.getAttribute('data-viewport-list');
    const previous = active.locator(`[data-viewport-action="previous"][data-viewport-list-id="${listId}"]`);
    const next = active.locator(`[data-viewport-action="next"][data-viewport-list-id="${listId}"]`);
    const all = await list.locator(':scope>[data-viewport-id]').evaluateAll(nodes => nodes.map(node => node.dataset.viewportId));
    assert(all.length, `${label}/${listId}: list fixture is populated`);
    for (let n = 0; await previous.isEnabled(); n++) {
      assert(n < all.length, 'previous-page loop terminates');
      await tap(page, previous, `${label}/${listId}/previous`);
    }
    const seen = [];
    for (let n = 0; ; n++) {
      assert(n < all.length, 'next-page loop terminates');
      await inspectPage(`${label}/${listId}/page:${n}`);
      seen.push(...await list.locator(':scope>[data-viewport-id]:not([hidden])').evaluateAll(nodes => nodes.map(node => node.dataset.viewportId)));
      if (!await next.isEnabled()) break;
      await tap(page, next, `${label}/${listId}/next`);
    }
    assert.deepEqual([...seen].sort(), [...all].sort(), `${label}/${listId}: every item reachable exactly once`);
  }
}

async function walk(page, scene, label, expected) {
  const modules = await page.locator('main>.viewport-module-tabs>button').evaluateAll(nodes => nodes.map(node => node.dataset.viewportTarget));
  assert.deepEqual([...modules].sort(), [...expected].sort(), `${label}: all expected modules exist`);
  for (const id of modules) {
    await tap(page, tab(page, id), `${label}/open:${id}`);
    assert.equal(await tab(page, id).getAttribute('aria-selected'), 'true');
    await inspect(page, `${label}/${id}`);
    // Re-enter with this module retained, including 西行印 and 來日: never reload
    // to escape a covered tab row. The selected module must still be escapable.
    await go(page, scene === 'market' ? 'arena' : 'market'); await go(page, scene);
    assert.equal(await tab(page, id).getAttribute('aria-selected'), 'true', `${label}/${id}: module survives dock trip`);
    await inspect(page, `${label}/${id}/dock-return`);
    const active = page.locator(`main>[data-viewport-module="${id}"]`);
    await walkLists(page, active, `${label}/${id}`, pageLabel => inspect(page, pageLabel));
  }
}

async function inspectDialog(page, label) {
  await viewportFrames(page);
  await controls(page, page.locator('.modal .viewport-module-tabs>button,.modal .quest-tabs>button'), `${label}/dialog tabs`, { tabs: true, require: false });
  await controls(page, page.locator('.modal button,.modal select,.modal a[href]'), `${label}/dialog actions`);
  await pageExtent(page, label);
}
async function closeDialog(page, label) {
  await tap(page, page.locator('.modal-close'), `${label}/close`);
  await page.locator('.modal').waitFor({ state: 'hidden' });
}
async function dialogModule(page, id, label) {
  await tap(page, page.locator(`.modal [data-viewport-target="${id}"]`), `${label}/open:${id}`);
  return page.locator(`.modal [data-viewport-module="${id}"]`);
}
async function selectListItem(page, locator, listId, label) {
  const previous = page.locator(`main [data-viewport-action="previous"][data-viewport-list-id="${listId}"]`);
  const next = page.locator(`main [data-viewport-action="next"][data-viewport-list-id="${listId}"]`);
  const count = await page.locator(`main [data-viewport-list="${listId}"]>[data-viewport-id]`).count();
  for (let n = 0; await previous.isEnabled(); n++) {
    assert(n < count, `${label}: pagination returns to first page`);
    await tap(page, previous, `${label}/previous`);
  }
  for (let n = 0; !await locator.isVisible(); n++) {
    assert(n < count && await next.isEnabled(), `${label}: item is reachable`);
    await tap(page, next, `${label}/next`);
  }
  await tap(page, locator, label);
}
async function selectChapter(page, nodeId, label) {
  await tap(page, tab(page, 'stages'), `${label}/stages`);
  await selectListItem(page, page.locator(`[data-action="story-stage"][data-id="${nodeId}"]`), 'map-stages', `${label}/select:${nodeId}`);
  // An unlocked stage moves the map piece before rendering its chapter.
  await page.locator(`.scene-chapter-module [data-action="travel"][data-id="${nodeId}"]`).waitFor({ state: 'attached' });
  await tap(page, tab(page, 'chapter'), `${label}/chapter:${nodeId}`);
  await inspect(page, `${label}/chapter:${nodeId}`);
  await chapterText(page, `${label}/chapter:${nodeId}`);
}

async function dialogs(page, label) {
  await go(page, 'home'); await inspectLobby(page, label);
  await tap(page, page.locator('.lobby-quest'), `${label}/quests`);
  for (const period of ['daily', 'weekly']) {
    await tap(page, page.locator(`.modal [data-action="quest-tab"][data-id="${period}"]`), `${label}/quests:${period}`);
    await readable(page, page.locator('.modal .quest-tabs>button>span'), `${label}/${period}/quest labels`, { maximumLines: 1 });
    await readable(page, page.locator('.modal .quest-tabs>button>small'), `${label}/${period}/quest counts`, { maximumLines: 2 });
    const ids = await page.locator('.modal [data-viewport-module]').evaluateAll(nodes => nodes.map(node => node.dataset.viewportModule));
    assert.deepEqual(ids, period === 'daily' ? ['gift', 'tasks', 'training', 'chest'] : ['weekly']);
    for (const id of ids) {
      const active = ids.length === 1 ? page.locator(`.modal [data-viewport-module="${id}"]`) : await dialogModule(page, id, `${label}/quests:${period}`);
      await inspectDialog(page, `${label}/quests:${period}/${id}`);
      await walkLists(page, active, `${label}/quests:${period}/${id}`, pageLabel => inspectDialog(page, pageLabel));
    }
  }
  await closeDialog(page, `${label}/quests`);

  await go(page, 'market'); await tap(page, tab(page, 'tickets'), `${label}/ticket entry`);
  await tap(page, page.locator('main [data-action="expansion-rewards"]'), `${label}/rewards`);
  await dialogModule(page, 'tickets', `${label}/rewards`);
  assert(await page.locator('.modal [data-action="ticket-open"]').isEnabled(), 'ticket fixture is usable');
  await inspectDialog(page, `${label}/rewards/tickets`);
  await closeDialog(page, `${label}/rewards`);

  await go(page, 'arena'); await tap(page, tab(page, 'activity'), `${label}/activity entry`);
  await tap(page, page.locator('main [data-action="activity-open"]'), `${label}/activity`);
  const roster = await dialogModule(page, 'preparation', `${label}/activity`);
  const inspectRoster = async pageLabel => {
    await inspectDialog(page, pageLabel);
    await readable(page, roster.locator('.activity-roster-card>b,.activity-roster-card>small'), `${pageLabel}/roster captions`, { avoid: '.modal .viewport-pagination' });
    await readable(page, roster.locator('.activity-roster-card>b'), `${pageLabel}/roster names`, { maximumLines: 1 });
  };
  await inspectRoster(`${label}/activity/preparation`);
  await walkLists(page, roster, `${label}/activity/preparation`, inspectRoster);
  await closeDialog(page, `${label}/activity`);

  // The pre-existing odds-dialog pager/footer overlap is tracked separately
  // (review L11). The scene's odds link remains a required hit-tested control.
}

const profileBytes = page => page.evaluate(key => ({ bytes: localStorage.getItem(key), writes: window.landscapeProfileWrites }), PROFILE_KEY);
async function release(page) {
  await page.context().close(); contexts.delete(page.context()); currentPage = null;
}

async function resumeStates(size, insets, label) {
  // The base walk already exhausts list pages and dock retention. These cases
  // focus each resume state on its header plus every scene module's first page.
  const fixtures = [...RESUME_FIXTURES];
  if (size.join('x') === '568x320' && insets.left) {
    fixtures.push(['receipt-and-pending', hydrateProfile(beginBattle(receiptSeed, { kind: 'practice', now }).profile, { now }), 'pack-resume']);
  }
  for (const [name, profile, action] of fixtures) {
    const page = await pageFor(size, insets, profile), before = await profileBytes(page);
    for (const scene of ['market', 'world', 'arena']) {
      await go(page, scene);
      const prefix = `${label}/${name}/${scene}`;
      assert.equal(await page.locator(`.scene-resume-strip [data-action="${action}"]`).count(), 1, `${prefix}: actual resume state is rendered`);
      await controls(page, page.locator('.scene-resume-strip button'), `${prefix}/resume controls`, { tabs: true });
      await controls(page, page.locator('.game-header button:visible'), `${prefix}/header controls`, { tabs: true });
      const ids = await page.locator('main>.viewport-module-tabs>button').evaluateAll(nodes => nodes.map(node => node.dataset.viewportTarget));
      for (const id of ids) {
        await tap(page, tab(page, id), `${prefix}/open:${id}`);
        await inspect(page, `${prefix}/${id}`);
      }
      if (scene === 'market') {
        await tap(page, tab(page, 'packs'), `${prefix}/pack picker`);
        for (const id of size[1] < 300 ? ['wx01'] : ['all', 'classics', 'wx01']) {
          await tap(page, page.locator(`[data-action="pack-set"][data-id="${id}"]`), `${prefix}/pack:${id}`);
          await inspect(page, `${prefix}/pack:${id}`);
        }
        await controls(page, page.locator('[data-action="buy-pack"][data-set="wx01"]'), `${prefix}/WX-01 buy`);
      }
    }
    await go(page, 'home');
    await controls(page, page.locator('.lobby-continue,.lobby-trail button,.lobby-quest,.scene-deck-button,.lobby-ledger button,.lobby-leader button'), `${label}/${name}/lobby actions`);
    assert.deepEqual(await profileBytes(page), before, `${label}/${name}: navigation preserves pending state and never writes the profile`);
    checks.push(`${label}/${name}`); await release(page);
  }
}

async function narrowFallback(size, insets, label) {
  const page = await pageFor(size, insets), before = await profileBytes(page);
  await inspectLobby(page, label);
  await go(page, 'market');
  await controls(page, page.locator('main>.viewport-module-tabs>button'), `${label}/market fallback tabs`, { tabs: true });
  const tabs = await page.evaluate(() => {
    const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    return { shell: rect(document.querySelector('.game-shell')), buttons: [...document.querySelectorAll('main>.viewport-module-tabs>button')].map(rect) };
  });
  assert(tabs.buttons.every(r => r.left >= tabs.shell.left - .5 && r.right <= tabs.shell.right + .5), `${label}: market tabs stay inside the shell`);
  for (const [index, a] of tabs.buttons.entries()) for (const b of tabs.buttons.slice(index + 1)) {
    assert(Math.min(a.right, b.right) - Math.max(a.left, b.left) <= .5 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= .5, `${label}: market tabs do not overlap`);
  }
  await pageExtent(page, label);
  assert.deepEqual(await profileBytes(page), before, `${label}: fallback navigation preserves the profile`);
  checks.push(`${label}/fallback`); await release(page);
}

await mkdir(output, { recursive: true });
try {
  if (browserName === 'chromium') assert(existsSync(chrome), 'System Chrome required; set CHROME_PATH if installed elsewhere');
  browser = await engines[browserName].launch({ headless: true, ...(browserName === 'chromium' ? { executablePath: chrome } : {}) });
  for (const insets of INSETS) for (const size of sizes) {
    const label = `${size.join('x')}/${insets.left ? '47px-sides-21px-bottom' : 'no-insets'}`;
    if (FALLBACK_SIZES.some(fallback => fallback.join('x') === size.join('x'))) {
      if (!insets.left) await narrowFallback(size, insets, label);
      continue;
    }
    const fullContent = size[1] >= 320;
    const page = await pageFor(size, insets);
    await go(page, 'market');
    // Acceptance 1 is deliberately first: the baseline clips this whole button.
    const buy = page.locator('[data-action="buy-pack"][data-set="wx01"]');
    assert.equal(await page.locator('[data-action="pack-set"][data-id="wx01"]').getAttribute('aria-pressed'), 'true');
    await controls(page, buy, `${label}/WX-01 buy (no scrolling)`);
    assert(await buy.isEnabled(), 'funded fixture can buy WX-01');
    const before = await profileBytes(page);
    await walk(page, 'market', `${label}/market`, ['packs', 'boxes', 'seals', 'tickets', 'newcards', 'sell', 'buyback']);
    if (fullContent) {
      await tap(page, tab(page, 'packs'), `${label}/pack variants`);
      for (const id of await page.locator('[data-action="pack-set"]').evaluateAll(nodes => nodes.map(node => node.dataset.id))) {
        await tap(page, page.locator(`[data-action="pack-set"][data-id="${id}"]`), `${label}/pack:${id}`);
        await inspect(page, `${label}/pack:${id}`);
        if (id !== 'wx01') await readable(page, page.locator('.pack-shop .scene-pack-copy>h2,.pack-shop .scene-pack-copy>p,.pack-shop .scene-pack-copy>small,.pack-odds>h3,.pack-odds>div,.pack-odds>p,.pack-odds>small'), `${label}/pack:${id}/description and odds`);
      }
    }
    await go(page, 'arena');
    await walk(page, 'arena', `${label}/arena`, ['arena', 'activity', 'practice', 'future']);
    await go(page, 'world');
    await walk(page, 'world', `${label}/world`, ['map', 'stages', 'chapter', 'volume', 'volumes']);
    if (fullContent) await selectChapter(page, 'jade-forest', label);
    await tap(page, tab(page, 'volumes'), `${label}/campaign volume`);
    const volume = page.locator(`[data-action="world-select"][data-id="${campaignWorld.id}"]`);
    await selectListItem(page, volume, 'world-volumes', `${label}/select campaign`);
    await tap(page, tab(page, 'stages'), `${label}/campaign stages`);
    const stage = page.locator(`[data-action="story-stage"][data-id="${campaignNode.id}"]`);
    await selectListItem(page, stage, 'map-stages', `${label}/select loaner`);
    await page.locator(`[data-action="travel-loaner"][data-id="${campaignNode.id}"]`).waitFor({ state: 'attached' });
    assert(await page.locator(`[data-action="travel-loaner"][data-id="${campaignNode.id}"]`).isEnabled(), 'loaner travel is enabled for its hit test');
    await walk(page, 'world', `${label}/campaign`, ['map', 'stages', 'chapter', 'volume', 'notes', 'volumes']);
    if (fullContent) {
      await selectChapter(page, campaignNode.id, `${label}/enabled loaner`);
      const locked = NODES[NODES.indexOf(campaignNode) + 1];
      assert(!isNodeUnlocked(seed, locked.id), 'chapter fixture includes a locked stage');
      await selectChapter(page, locked.id, `${label}/locked travel`);
      assert(await page.locator(`.scene-chapter-module [data-action="travel"][data-id="${locked.id}"]`).isDisabled(), 'locked travel is measured despite being disabled');
      await dialogs(page, label);
    } else {
      // Toolbar-height pressure focuses on scene controls and rail escape;
      // full prose and modal readability are asserted at the five contract sizes.
      await go(page, 'home');
      await controls(page, page.locator('.lobby-continue,.lobby-trail button,.lobby-quest,.scene-deck-button,.lobby-ledger button,.lobby-leader button'), `${label}/lobby actions`);
    }
    assert.deepEqual(await profileBytes(page), before, 'layout navigation preserves profile bytes and never writes the journey');
    checks.push(label); await release(page);
    await resumeStates(size, insets, label);
    console.log(`PASS ${label}: scene modules/pages, tabs, dock returns${fullContent ? ', readable packs/chapters/lobby and quests/rewards/activity dialogs' : ''}; all three resume states`);
  }
  if (!process.env.LANDSCAPE_SIZE) for (const size of FALLBACK_SIZES) await narrowFallback(size, INSETS[0], `${size.join('x')}/no-insets`);
  assert.deepEqual(errors, [], 'no page errors or unexpected network');
} catch (error) {
  failure = `${currentLabel}: ${error.stack || error}`;
  console.error(failure); process.exitCode = 1;
  if (currentPage && !currentPage.isClosed()) await currentPage.screenshot({ path: `${output}landscape-${browserName}-failure.png` }).catch(() => {});
} finally {
  await Promise.all([...contexts].map(context => context.close()));
  await browser?.close();
  const suffix = cssRef ? `-css-${cssRef}` : '';
  await writeFile(`${output}landscape-${browserName}${suffix}.json`, JSON.stringify({ ok: !failure, browser: browserName, cssRef: cssRef || null, evidence: 'Synthetic profiles; mobile emulation and loopback only. Not a physical-phone check.', checks, measurements, errors, failure }, null, 2) + '\n');
}
