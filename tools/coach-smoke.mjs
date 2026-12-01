/**
 * D3 first-battle teaching acceptance (docs/BATTLE-LAYOUT-PLAN.md#first-battle-teaching--2026-10-12)
 * on a loopback server with synthetic saves. Phone emulation: Chromium (installed Google
 * Chrome) with Playwright's Pixel 7 descriptor, then WebKit with its iPhone 15 descriptor.
 * page.goBack() is the browser's Back; every other input is a real tap.
 *
 * Asserts: on the first ever battle (the first 霧隱渡口 encounter of a fresh journey) four
 * coach marks appear in order (pick a card → pills → commit → read the reveal), each
 * advanced by tapping the control it teaches, which a hit test at its centre reaches
 * first; the move panel's formula states the engine's own attack for the draft; after the
 * round-1 reveal the tip's remaining pills equal the saved match state; 繼續 completes
 * the coach; 跳過 ends every mark at once; Back closes the table's mark (then the next
 * Back opens the battle menu as before) and the reveal's mark (then the result holds) as
 * one layer each; after completion or skip, also after a reload and in a restarted first
 * battle, no mark returns; a later battle or a first practice match shows none but keeps
 * the visible planning hint (taller than 1 px); every teaching element leaves the profile
 * bytes unchanged and writes only its own device-local key; a match result opens on
 * 勝負已定 (悟 and its advice after a loss) even after the previous result was left on
 * 旅途所得. Review round 1 added: 預計 on a draft a hidden reply could change, and the
 * announced card's formula in an opponent-led round; on a 360 px phone (360×640, and
 * 360×560 where the player's caption yields) every mark's copy fits its two lines and,
 * with Fury on, the cost line shows 剩 N 丹 whole while the Fury note states the damage
 * inside its button (also on the device); with full motion, Back while the round-1 reveal
 * animates holds the result and skips nothing, and mark ④ then shows. Review round 2
 * added: ② is never skipped (＋ or the slider on ① shows ②; a round 1 committed straight
 * from ① shows ④, then round 2 opens on ②, also after a reload, and its commit completes
 * the coach); at 340–354 px every copy fits three lines inside the 44 px status row, which
 * never grows; and every coach check first waits for the table's entry animations to end,
 * so no box is measured mid-translate. Review round 3 added: a reload resumes the mark it
 * interrupted (② or ③ in round 1, so a commit after them owes nothing, also at 12 pills);
 * after 知道了 closed ④ with ② owed, a reload in the reveal shows no ④, Back holds the
 * result and round 2 still opens on ②; the owed ② counts the three rounds left
 * (十二丹撐三回合); the record keeps {"step":"pills","owed":"pills"} while that ② shows.
 * Review round 4 added: one slider gesture moves the coach by one mark at most (a page.mouse
 * drag on ①, an input event per value, leaves ② on screen while held and after release; a
 * held arrow key too; the next gesture shows ③); a new first battle over an abandoned one's
 * ③ starts at ① and writes {}; the owed ② is announced with its exact sentence; and N1's
 * narrower phones (302×640, 320×568) are measured: every copy fits three lines, and the cost
 * line shows the widest form that fits, always ending 剩 N 丹 whole, also with Fury on.
 * Review round 5 added: a held slider drag on ① stays on ② through a tap elsewhere (another
 * pointer's lift, focus leaving the slider), Shift and ArrowRight on the slider, and the
 * next key press after it shows ③; the cost line is measured in fractional pixels (a Range
 * over its text against its content box), also with Fury off, at 334×740 and in landscape
 * at 734×343 and 812×325 (twelve pills).
 * T1 (docs/TUTORIAL-T1.md §1, approved by the owner 2026-10-20) added: on a first visit the
 * rules dialog's 知其道，入其局 opens the 霧隱渡口 preparation on 遊歷 (from the lobby and from
 * 旅程閣), its 稍後出發 writes nothing, Back reaches 洞府, and boarding shows mark ①; a
 * veteran's still opens 自由切磋. A first practice match still shows no mark (section 4).
 * T1.1 (docs/TUTORIAL-T1.md, T1.1) added: on a first visit 任務手札's 前往 for 今日落子 and
 * 七日弈緣 opens the same 霧隱渡口 preparation (from 洞府 and from 對弈), with the same cancel,
 * focus, Back and mark ①; 問道五弈's still opens 對弈, and so does a veteran's 今日落子.
 * Headless engines only: the owner's playtest with first-time players is the real exit
 * (docs/VALIDATION.md).
 * Usage: GAME_URL=http://127.0.0.1:<port> [BROWSER=webkit] node tools/coach-smoke.mjs
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { viewportFrames, revealViewportItem } from './viewport-browser-helpers.mjs';
import { RULES, createMatch, resolveRound } from '../engine.mjs';
import { createProfile, beginBattle, PROFILE_KEY } from '../progression.mjs';
import { NAV_STATE_KEY } from '../nav-stack.mjs';
import { COACH_KEY } from '../battle-teaching.mjs';
import { GENTLE_GUARDIAN } from '../guardian-style.mjs';
import { GENTLE_ARRIVAL_QUOTE } from '../mist-gate-ui.mjs';

const browserName = process.env.BROWSER || 'chromium';
if (!['chromium', 'webkit'].includes(browserName)) throw Error('BROWSER must be chromium or webkit.');
const runtime = fileURLToPath(new URL('../test-results/webkit-runtime', import.meta.url));
if (browserName === 'webkit' && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(runtime)) process.env.PLAYWRIGHT_BROWSERS_PATH = runtime;
const engines = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.env.GAME_URL) throw Error('Set GAME_URL to the loopback server serving this checkout, e.g. GAME_URL=http://127.0.0.1:4177.');
const base = new URL(process.env.GAME_URL);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) throw Error('Coach smoke requires a loopback GAME_URL.');
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const deviceName = browserName === 'webkit' ? 'iPhone 15' : 'Pixel 7';
const device = engines.devices[deviceName];
const now = '2026-09-22T12:00:00.000Z', battleKey = 'shanhai.battle.v5', preferenceKey = 'shanhai.experience.v1';
const checks = [], errors = [], contexts = new Set();
const passed = label => { checks.push(label); console.log(`PASS ${deviceName}: ${label}`); };

// ── Fixtures: legal synthetic saves built with the real rules ──────────────────────
function veteran() {
  // One battle already played: the next 霧隱渡口 encounter is not the first battle.
  const profile = createProfile({ now });
  return { ...profile, stats: { ...profile.stats, played: 1 } };
}
function finalArena() {
  // As tools/back-smoke.mjs: an arena round the player's preset move wins outright.
  const started = beginBattle(createProfile({ now }), { kind: 'arena', now });
  const match = createMatch({ mode: 'arena', rng: () => 0.23 });
  match.player = { hp: 12, pills: 12, hand: ['yaoheng', 'qingxiao', 'yanxin', 'cangjiao'], used: [] };
  match.opponent = { hp: 1, pills: 12, hand: ['yanxin', 'chiling', 'yaoheng', 'cuixian'], used: [] };
  match.initiative = 'opponent';
  const opener = { cardId: 'yanxin', pills: 0, fury: false }, killing = { cardId: 'qingxiao', pills: 1, fury: true };
  assert.equal(resolveRound(match, killing, opener).winner, 'player');
  return {
    profile: JSON.stringify(started.profile),
    battle: JSON.stringify({ match, encounter: started.encounter, selected: killing.cardId, pills: killing.pills, fury: killing.fury, aiMove: opener, revealPending: false, recorded: false, lastReward: null }),
  };
}
function beforeO1() {
  // A first battle at 霧隱渡口 saved before O1: its snapshot names no style, so it plays today's AI.
  const started = beginBattle(createProfile({ now }), { kind: 'expedition', nodeId: 'mist-gate', now });
  const match = createMatch({ mode: 'expedition', rng: () => 0.23, opponentName: '守渡弈者' });
  match.initiative = 'player';
  return { profile: JSON.stringify(started.profile), battle: JSON.stringify({ match, encounter: started.encounter, selected: match.player.hand[0], pills: 0, fury: false, aiMove: null, revealPending: false, recorded: false, lastReward: null }) };
}
function clearedUncounted() {
  // 霧隱渡口 cleared but no battle counted, as an old, imported or recovered save can be: not a first crossing.
  return { ...createProfile({ now }), cleared: ['mist-gate'] };
}
const FIXTURES = { fresh: { profile: null, battle: null }, veteran: { profile: JSON.stringify(veteran()), battle: null }, final: finalArena(), beforeO1: beforeO1(), clearedUncounted: { profile: JSON.stringify(clearedUncounted()), battle: null } };

// ── Pages ───────────────────────────────────────────────────────────────────────
const browser = await engines[browserName].launch({ headless: true, ...(browserName === 'chromium' && existsSync(chrome) ? { executablePath: chrome } : {}) });
const version = browser.version();
/** size: a viewport in place of the device's (same engine, touch and user agent).
 * motion: full motion and normal pace, so the round reveal animates. */
async function open(name, { size = null, motion = false } = {}) {
  const fixture = FIXTURES[name];
  const context = await browser.newContext({ ...device, ...(size ? { viewport: size, screen: size } : {}), reducedMotion: motion ? 'no-preference' : 'reduce' });
  contexts.add(context);
  await context.addInitScript(({ fixture, keys, now, motion }) => {
    const NativeDate = Date, fixed = new NativeDate(now).getTime();
    globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } };
    Math.random = () => 0.23;
    if (!localStorage.getItem('coach-smoke.seeded')) {
      localStorage.setItem('coach-smoke.seeded', 'yes');
      if (fixture.profile) localStorage.setItem(keys.profile, fixture.profile);
      if (fixture.battle) localStorage.setItem(keys.battle, fixture.battle);
      localStorage.setItem(keys.preferences, JSON.stringify({ sound: false, ambience: 0.35, effects: 0.6, ...(motion ? { motion: 'system', pace: 'normal' } : { motion: 'reduce', pace: 'fast' }) }));
    }
    // Every localStorage write, by key, so a teaching element can be shown to write only its own key.
    const nativeSet = Storage.prototype.setItem, nativeRemove = Storage.prototype.removeItem;
    window.coachSmokeWrites = [];
    Storage.prototype.setItem = function(key, value) { nativeSet.call(this, key, value); if (this === localStorage) window.coachSmokeWrites.push(String(key)); };
    Storage.prototype.removeItem = function(key) { nativeRemove.call(this, key); if (this === localStorage) window.coachSmokeWrites.push(`-${key}`); };
  }, { fixture, keys: { profile: PROFILE_KEY, battle: battleKey, preferences: preferenceKey }, now, motion });
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === base.origin && url.pathname === '/api/v1/account' && request.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ authenticated: false, user: null, emailEnabled: true }) });
    }
    if (url.origin !== base.origin || url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method())) {
      errors.push(`Unexpected network ${request.method()} ${url.origin}${url.pathname}`); return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') errors.push(`${name} console: ${message.text()}`); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  await page.goto(base.href); await page.locator('.game-lobby').waitFor();
  return page;
}
async function release(page) { const context = page.context(); await context.close(); contexts.delete(context); }

const stored = (page, key) => page.evaluate(key => localStorage.getItem(key), key);
const coachRecord = async page => JSON.parse(await stored(page, COACH_KEY) ?? 'null');
const depth = page => page.evaluate(key => history.state?.[key]?.depth ?? null, NAV_STATE_KEY);
async function settleDepth(page, expected, label) {
  await page.waitForFunction(({ key, expected }) => history.state?.[key]?.depth === expected, { key: NAV_STATE_KEY, expected }, { timeout: 4000 })
    .catch(async () => assert.fail(`${label}: history entry depth ${expected} (now ${await depth(page)})`));
}
const tap = async (page, selector) => { await page.locator(selector).first().tap(); await viewportFrames(page); };
const planning = page => page.locator('#app .battle-table[data-battle-phase="planning"]').waitFor();

async function startFirstJourneyBattle(page) {
  await tap(page, '.game-lobby [data-action="continue-journey"]');
  await page.locator('#overlay-root .encounter-prep [data-action="confirm-start"]').waitFor();
  await tap(page, '#overlay-root [data-action="confirm-start"]');
  await planning(page);
  assert.equal(JSON.parse(await stored(page, battleKey)).encounter.nodeId, 'mist-gate');
}
async function abandonToLobby(page) {
  await tap(page, '.game-header [data-action="battle-menu"]');
  await tap(page, '#overlay-root [data-action="abandon-navigate"]');
  await page.locator('.game-lobby').waitFor();
}

/** Waits until no finite animation runs (the table's 3 px entry translate leaves sub-pixel
 * boxes mid-flight); the coach outline's glow is infinite, so it never counts. */
const settled = page => page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running' || animation.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 4000 });
/** The table's teaching state, read from the DOM alone, once the entry animations are over. */
const tableState = async page => { await settled(page); return page.evaluate(() => {
  const table = document.querySelector('#app .battle-table'), hint = table?.querySelector('[data-battle-hint]');
  const box = node => { if (!node) return null; const rect = node.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }; };
  const style = hint ? getComputedStyle(hint) : null;
  return {
    phase: table?.dataset.battlePhase ?? null, step: table?.dataset.coachStep ?? null,
    coach: hint?.dataset.battleCoach ?? null, hintText: hint?.querySelector('.battle-coach-text')?.textContent ?? hint?.textContent ?? null,
    hint: box(hint), hintVisible: !!hint && style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0 && !hint.closest('.sr-only'),
    hintClipped: !!hint && hint.scrollHeight > hint.clientHeight + 1, status: box(table?.querySelector('.battle-status')),
    skip: box(table?.querySelector('[data-action="coach-skip"]')), history: box(table?.querySelector('[data-action="history"]')),
    viewport: { width: innerWidth, height: innerHeight }, overflow: document.documentElement.scrollWidth > innerWidth + 1,
  };
}); };
function assertHintVisible(state, label) {
  assert.ok(state.hintVisible, `${label}: the hint line is displayed and visible`);
  assert.ok(state.hint.height > 1 && state.hint.width > 1, `${label}: the hint has a visible box (${JSON.stringify(state.hint)})`);
  assert.ok(state.hint.top >= 0 && state.hint.bottom <= state.viewport.height && state.hint.left >= 0 && state.hint.right <= state.viewport.width, `${label}: the hint is inside the viewport`);
  assert.ok(state.hint.top >= state.status.top - 0.5 && state.hint.bottom <= state.status.bottom + 0.5, `${label}: the hint stays in the status row`);
  assert.equal(state.overflow, false, `${label}: no horizontal page overflow`);
}
async function assertCoach(page, step, label) {
  const state = await tableState(page);
  assert.equal(state.step, step, `${label}: the table is on coach mark ${step}`);
  assert.equal(state.coach, step);
  assertHintVisible(state, label);
  assert.equal(state.hintClipped, false, `${label}: the whole coach sentence shows`);
  assert.ok(state.skip && state.skip.width >= 44 && state.skip.height >= 44, `${label}: 跳過 is a 44 px target`);
  assert.ok(state.skip.right <= state.history.left + 0.5, `${label}: 跳過 does not overlap 對弈紀錄`);
  return state;
}
async function assertNoCoach(page, label) {
  const state = await tableState(page);
  assert.equal(state.step, null, `${label}: no coach mark on the table`);
  assert.equal(state.coach, null);
  assert.equal(state.skip, null);
  assert.equal(await page.locator('#app [data-battle-coach]').count(), 0);
  assertHintVisible(state, label);
  assert.match(state.hintText, /^選一張戰卡 → 定仙丹 → /, `${label}: the planning hint says what to do now`);
  return state;
}
/** A real hit test at the centre of the taught control: the control (or a child) is what a tap reaches. */
async function assertReachable(page, selector, label) {
  const result = await page.evaluate(selector => {
    const controls = [...document.querySelectorAll(selector)].filter(node => !node.disabled && node.getClientRects().length);
    return controls.map(node => {
      const rect = node.getBoundingClientRect(), x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { inside: x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight, reached: !!hit && node.contains(hit), hit: hit?.className || hit?.tagName };
    });
  }, selector);
  assert.ok(result.length, `${label}: ${selector} is on screen`);
  for (const item of result) {
    assert.ok(item.inside, `${label}: ${selector} is inside the viewport`);
    assert.ok(item.reached, `${label}: a tap at the centre of ${selector} reaches it (hit ${item.hit})`);
  }
}
/** The move panel states the engine's own attack for the current draft. `exact` and
 * `leader`, when given, pin the case a check is meant to cover. */
async function assertFormula(page, label, { exact = null, leader = null } = {}) {
  const view = await page.evaluate(async battleKey => {
    const { previewMove, resolveRound } = await import('./engine.mjs');
    const saved = JSON.parse(localStorage.getItem(battleKey)), match = saved.match;
    const cardId = document.querySelector('.player-hand [aria-pressed="true"]')?.dataset.id;
    const pills = Number(document.querySelector('#pill-amount').textContent), fury = document.querySelector('[data-action="fury"]').getAttribute('aria-pressed') === 'true';
    const draft = { cardId, pills, fury };
    // The smoke may read the stored AI move; the page only ever shows its announced card.
    const expected = match.initiative === 'opponent' ? resolveRound(match, draft, saved.aiMove).lastResult.player.attack : previewMove(match, 'player', draft).attack;
    const cell = document.querySelector('.attack-preview'), line = document.querySelector('#attack-formula');
    const range = document.createRange(); range.selectNodeContents(line);
    const text = range.getBoundingClientRect(), box = cell.getBoundingClientRect();
    return { expected, shown: document.querySelector('#attack-value').textContent, formula: line.textContent, exact: cell.dataset.attackExact, pills, leader: match.initiative,
      fits: text.left >= box.left - 0.5 && text.right <= box.right + 0.5 && text.height <= parseFloat(getComputedStyle(line).fontSize) * 2.2 };
  }, battleKey);
  assert.equal(view.shown, String(view.expected), `${label}: the estimate is the engine's attack (${JSON.stringify(view)})`);
  assert.ok(view.formula.includes(`${view.pills}丹`) || view.formula.includes(`${view.pills} 丹`) || view.formula.includes(`×${view.pills + 1}`), `${label}: the formula shows the pills (${view.formula})`);
  assert.ok(view.formula.includes('×'), `${label}: the formula shows the multiplier`);
  assert.equal(view.formula.startsWith('預計'), view.exact === 'false', `${label}: 預計 marks exactly the numbers a hidden reply could change`);
  if (view.leader === 'opponent') {
    assert.equal(view.exact, 'true', `${label}: an announced card makes the number exact`);
    assert.ok(view.formula.includes('已計對手亮牌'), `${label}: the announced card's effects are counted (${view.formula})`);
  }
  if (exact !== null) assert.equal(view.exact, String(exact), `${label}: ${exact ? 'an exact number' : 'a number a hidden reply could change'} (${view.formula})`);
  if (exact === false) assert.ok(view.formula.startsWith('預計'), `${label}: the visible line starts with 預計 (${view.formula})`);
  if (leader) assert.equal(view.leader, leader, `${label}: the ${leader} leads this round`);
  assert.ok(view.fits, `${label}: the formula fits its cell on one line`);
  return view;
}
/** The cost line shows the pills left whole: one of its five forms, ending 剩 N 丹, whose text
 * fits the line's content box in fractional pixels (a Range over the text against the box),
 * and no wider form fits by the same measure. Review round 5: scrollWidth and clientWidth
 * round to whole pixels, so a text up to about 0.7 px too wide passed them while the ellipsis
 * cut 剩 N 丹. The line shows the widest form that fits its cell (review round 4: below 340 px
 * only a shorter one fits); `full` requires the widest. Returns the measured line. */
async function assertCostLine(page, label, { full = true } = {}) {
  const view = await page.evaluate(async battleKey => {
    const { previewMove, resolveRound } = await import('./engine.mjs');
    const saved = JSON.parse(localStorage.getItem(battleKey)), match = saved.match;
    const cardId = document.querySelector('.player-hand [aria-pressed="true"]')?.dataset.id;
    const pills = Number(document.querySelector('#pill-amount').textContent), fury = document.querySelector('.move-panel [data-action="fury"]').getAttribute('aria-pressed') === 'true';
    const draft = { cardId, pills, fury };
    const engine = match.initiative === 'opponent' ? resolveRound(match, draft, saved.aiMove).lastResult.player : previewMove(match, 'player', draft);
    const cost = document.querySelector('.move-panel #cost-note'), range = document.createRange(), style = getComputedStyle(cost);
    const measure = () => {
      range.selectNodeContents(cost);
      const inner = cost.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      return { text: range.getBoundingClientRect().width, inner, scroll: cost.scrollWidth, client: cost.clientWidth };
    };
    const spent = engine.cost, left = `剩 ${match.player.pills - spent} 丹`, shown = cost.textContent, line = measure();
    const forms = [`共消耗 ${spent} 丹 · ${left}`, `消耗 ${spent} 丹 · ${left}`, `耗 ${spent} 丹 · ${left}`, `耗 ${spent} · ${left}`, left];
    // Would a wider form than the one shown fit? (Measured, then the shown text is put back.)
    const widerFits = forms.slice(0, Math.max(0, forms.indexOf(shown))).filter(form => { cost.textContent = form; const wider = measure(); return wider.text <= wider.inner && wider.scroll <= wider.client; });
    cost.textContent = shown;
    return { size: `${innerWidth}x${innerHeight}`, pills, fury, spent, reserve: match.player.pills - spent, forms, widerFits, cost: shown, ...line };
  }, battleKey);
  const at = `${label} (${view.size})`;
  assert.ok(view.forms.includes(view.cost) && view.cost.endsWith(`剩 ${view.reserve} 丹`), `${at}: the cost line holds the cost and the pills left (${view.cost})`);
  if (full) assert.equal(view.cost, `共消耗 ${view.spent} 丹 · 剩 ${view.reserve} 丹`, `${at}: the cell is wide enough for the whole cost line`);
  assert.ok(view.text <= view.inner && view.scroll <= view.client, `${at}: the cost line shows 剩 ${view.reserve} 丹 whole (text ${view.text} px in ${view.inner} px, scroll ${view.scroll} in ${view.client}: ${view.cost})`);
  assert.deepEqual(view.widerFits, [], `${at}: the cost line is the widest form that fits (${view.cost})`);
  return view;
}
/** With Fury on, the cost line shows the pills left whole (it is what carries them where the
 * player's caption yields; assertCostLine), and the Fury toggle's note states the engine's
 * damage inside its button, clear of the switch. */
async function assertFuryLines(page, label, { full = true } = {}) {
  await assertCostLine(page, label, { full });
  const view = await page.evaluate(async battleKey => {
    const { previewMove, resolveRound } = await import('./engine.mjs');
    const saved = JSON.parse(localStorage.getItem(battleKey)), match = saved.match;
    const cardId = document.querySelector('.player-hand [aria-pressed="true"]')?.dataset.id;
    const pills = Number(document.querySelector('#pill-amount').textContent), fury = document.querySelector('.move-panel [data-action="fury"]');
    const draft = { cardId, pills, fury: fury.getAttribute('aria-pressed') === 'true' };
    const engine = match.initiative === 'opponent' ? resolveRound(match, draft, saved.aiMove).lastResult.player : previewMove(match, 'player', draft);
    const note = fury.querySelector('small'), track = fury.querySelector('.toggle-track');
    const box = fury.getBoundingClientRect(), noteBox = note.getBoundingClientRect(), trackBox = track.getBoundingClientRect();
    return { size: `${innerWidth}x${innerHeight}`, pressed: draft.fury, damage: engine.damage,
      note: note.textContent, noteInside: noteBox.left >= box.left - 0.5 && noteBox.right <= box.right + 0.5 && noteBox.width > 0,
      clearOfTrack: noteBox.right <= trackBox.left + 0.5 || noteBox.bottom <= trackBox.top + 0.5 || noteBox.top >= trackBox.bottom - 0.5, trackInside: trackBox.right <= box.right + 0.5 && trackBox.left >= box.left - 0.5 };
  }, battleKey);
  const at = `${label} (${view.size})`;
  assert.equal(view.pressed, true, `${at}: Fury is on`);
  assert.match(view.note, new RegExp(`^另付 ${RULES.furyCost} 丹 · (傷害|預計傷) ${view.damage}$`), `${at}: the Fury note states the damage a win deals (${view.note})`);
  assert.ok(view.noteInside && view.clearOfTrack && view.trackInside, `${at}: the Fury note stays inside its button, clear of the switch (${JSON.stringify(view)})`);
}
/** The round-reveal tip states the saved match's remaining pills; returns the tip node's data. */
async function assertRevealTip(page, label) {
  await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
  await viewportFrames(page);
  const view = await page.evaluate(battleKey => {
    const saved = JSON.parse(localStorage.getItem(battleKey)), tip = document.querySelector('#overlay-root [data-reveal-tip]');
    const rect = tip?.getBoundingClientRect(), style = tip && getComputedStyle(tip);
    return { opponent: saved.match.opponent.pills, player: saved.match.player.pills, round: saved.match.lastResult.round, revealPending: saved.revealPending,
      tipPills: tip?.dataset.opponentPills, text: tip?.querySelector('.battle-reveal-tip-text')?.textContent, kind: tip?.dataset.tipKind,
      visible: !!tip && style.display !== 'none' && style.visibility === 'visible' && rect.height > 1 && rect.top >= 0 && rect.bottom <= innerHeight };
  }, battleKey);
  assert.equal(view.revealPending, true);
  assert.ok(view.visible, `${label}: the tip shows once the reveal completes`);
  assert.equal(view.tipPills, String(view.opponent), `${label}: the tip's remaining pills equal match state`);
  assert.ok(view.text.startsWith(`對手剩 ${view.opponent} 丹 · 你剩 ${view.player} 丹 · `), `${label}: ${view.text}`);
  return view;
}
/** Run a teaching action: the profile bytes stay the same and only the coach key is written. */
async function teaching(page, label, action) {
  const before = await stored(page, PROFILE_KEY), battle = await stored(page, battleKey);
  await page.evaluate(() => { window.coachSmokeWrites = []; });
  await action();
  await viewportFrames(page);
  const writes = await page.evaluate(() => window.coachSmokeWrites);
  assert.equal(await stored(page, PROFILE_KEY), before, `${label}: the profile bytes are unchanged`);
  assert.equal(await stored(page, battleKey), battle, `${label}: the battle snapshot is unchanged`);
  assert.deepEqual([...new Set(writes)], writes.length ? [COACH_KEY] : [], `${label}: writes only ${COACH_KEY} (${writes.join(', ')})`);
}

try {
  // ── 1. The whole coach on the first ever battle, completed by playing round 1 ──────
  {
    const page = await open('fresh');
    assert.equal(await coachRecord(page), null);
    await startFirstJourneyBattle(page);
    const start = await assertCoach(page, 'card', 'first battle');
    assert.ok(start.hint.height > 1);
    await settleDepth(page, 2, 'the battle and its coach mark');
    const profile = await stored(page, PROFILE_KEY);
    await assertReachable(page, '.player-hand [data-action="select"]', 'mark ① pick a card');
    await assertFormula(page, 'mark ①');
    // Tap the card that is not selected yet.
    const other = await page.locator('.player-hand [data-action="select"][aria-pressed="false"]:not([disabled])').first().getAttribute('data-id');
    await tap(page, `.player-hand [data-action="select"][data-id="${other}"]`);
    assert.equal(await page.locator(`.player-hand [data-id="${other}"]`).getAttribute('aria-pressed'), 'true', 'the tapped card is selected');
    await assertCoach(page, 'pills', 'after picking a card');
    assert.match((await tableState(page)).hintText, /攻擊＝力×（1＋丹）。十二丹撐四回合/, 'mark ② says what pills do, over the four rounds');
    await assertReachable(page, '.move-panel [data-action="pill-plus"]', 'mark ② add pills');
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await assertCoach(page, 'commit', 'after adding a pill');
    await tap(page, '.move-panel [data-action="pill-plus"]');
    assert.equal(await page.locator('#pill-amount').textContent(), '2');
    await assertFormula(page, 'two pills');
    // 青霄's 凌霄 (power +1) is lost if the opponent answers with 霜璃 (照心), still in its open hand: 預計.
    const hands = JSON.parse(await stored(page, battleKey)).match;
    assert.ok(hands.player.hand.includes('qingxiao') && hands.opponent.hand.includes('shuangli') && hands.initiative === 'player', 'the first battle holds 青霄 against an open 霜璃, with the player leading');
    await tap(page, '.player-hand [data-action="select"][data-id="qingxiao"]');
    await assertCoach(page, 'commit', 'a later card change keeps mark ③');
    await assertFormula(page, '青霄 before the opponent plays', { exact: false, leader: 'player' });
    await assertReachable(page, '.move-panel [data-action="commit"]', 'mark ③ commit');
    assert.equal(await stored(page, PROFILE_KEY), profile, 'picking, pills and marks ①–③ leave the profile bytes unchanged');
    await settleDepth(page, 2, 'marks ①–③ share one layer');
    await tap(page, '.move-panel [data-action="commit"]');
    const tip = await assertRevealTip(page, 'round 1 with the coach');
    assert.equal(tip.round, 1);
    const reveal = page.locator('#overlay-root .battle-reveal');
    await reveal.locator('[data-battle-coach="reveal"]').waitFor();
    assert.ok(await reveal.locator('[data-battle-coach="reveal"]').isVisible(), 'mark ④ reads the reveal');
    assert.ok(await reveal.locator('[data-action="coach-done"]').isVisible(), '知道了 is offered');
    await assertReachable(page, '#overlay-root [data-action="next-round"]', 'mark ④ next round');
    await settleDepth(page, 3, 'the reveal and its coach mark');
    assert.deepEqual(await coachRecord(page), { step: 'reveal' }, 'before an ending only the mark reached is kept');
    await tap(page, '#overlay-root [data-action="next-round"]');
    await planning(page);
    assert.deepEqual(await coachRecord(page), { firstBattle: 'done' });
    await assertNoCoach(page, 'round 2 after completion');
    await settleDepth(page, 1, 'the coach layer is gone');
    assert.equal(await stored(page, PROFILE_KEY), profile, 'completing the coach leaves the profile bytes unchanged');
    // Round 2: the opponent leads, so its announced card's effects count and every open draft is exact.
    for (const id of await page.locator('.player-hand [data-action="select"]:not([disabled])').evaluateAll(nodes => nodes.map(node => node.dataset.id))) {
      await tap(page, `.player-hand [data-action="select"][data-id="${id}"]`);
      await assertFormula(page, `opponent-led round 2 with ${id}`, { exact: true, leader: 'opponent' });
    }
    passed('on the first battle marks ① card → ② pills (with what they do) → ③ commit → ④ reveal appear in order, each taught control reachable by a tap; the formula equals the engine (預計 for 青霄 against an open 霜璃; the announced card counted in opponent-led round 2); the round-1 tip states match-state pills; 繼續 completes the coach without a profile write');

    // Never again: after a reload, and in a restarted first battle (an abandoned battle is not a played one).
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await planning(page);
    await assertNoCoach(page, 'resumed after completion');
    await abandonToLobby(page);
    assert.equal(JSON.parse(await stored(page, PROFILE_KEY)).stats.played, 0, 'still no finished battle');
    await startFirstJourneyBattle(page);
    await assertNoCoach(page, 'a restarted first battle after completion');
    passed('after completion no mark returns, after a reload or in a restarted first battle');
    await release(page);
  }

  // ── 2. 跳過 ends every mark at once, for good ───────────────────────────────────────
  {
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'before 跳過');
    await settleDepth(page, 2, 'the battle and its coach mark');
    await teaching(page, '跳過', () => tap(page, '#app [data-action="coach-skip"]'));
    await assertNoCoach(page, 'after 跳過');
    assert.deepEqual(await coachRecord(page), { firstBattle: 'skipped' });
    await settleDepth(page, 1, '跳過 walks back over the coach entry');
    // A pill no longer brings a mark back.
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await assertNoCoach(page, 'a pill after 跳過');
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await planning(page);
    assert.equal(JSON.parse(await stored(page, battleKey)).match.history.length, 0, 'still round 1, where the coach would start');
    await assertNoCoach(page, 'round 1 resumed after 跳過 and a reload');
    await abandonToLobby(page);
    await startFirstJourneyBattle(page);
    await assertNoCoach(page, 'a restarted first battle after 跳過');
    passed('one 跳過 ends every mark, writes only its own key and no profile byte; no mark returns after a reload or in a restarted first battle');
    await release(page);
  }

  // ── 3. Back closes a coach mark as one layer, on the table and over the reveal ─────
  {
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'before Back');
    await settleDepth(page, 2, 'the battle and its coach mark');
    await teaching(page, 'Back on the table mark', async () => { await page.goBack(); await settleDepth(page, 1, 'Back closes the coach mark'); });
    await assertNoCoach(page, 'after Back');
    assert.equal(await page.locator('#overlay-root .modal').count(), 0, 'one Back closed only the coach mark');
    assert.deepEqual(await coachRecord(page), { firstBattle: 'skipped' });
    await page.goBack();
    await page.locator('#overlay-root [data-action="abandon-navigate"]').waitFor();
    passed('Back on the table closes the coach mark as one layer (recorded as 跳過); the next Back opens the battle menu as before');
    await release(page);
  }
  {
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'commit straight away');
    await tap(page, '.move-panel [data-action="commit"]');
    await assertRevealTip(page, 'round 1 committed from mark ①');
    await page.locator('#overlay-root [data-battle-coach="reveal"]').waitFor();
    assert.deepEqual(await coachRecord(page), { step: 'reveal', owed: 'pills' }, 'a commit from ① owes ②');
    await settleDepth(page, 3, 'the reveal and its coach mark');
    await teaching(page, 'Back on the reveal mark', async () => { await page.goBack(); await settleDepth(page, 2, 'Back closes the reveal mark'); });
    assert.equal(await page.locator('#overlay-root [data-battle-coach]').count(), 0, 'the reveal mark is gone');
    assert.equal(await page.locator('#overlay-root [data-action="coach-done"]').count(), 0);
    assert.ok(await page.locator('#overlay-root .battle-reveal [data-reveal-tip]').isVisible(), 'the tip stays');
    assert.deepEqual(await coachRecord(page), { firstBattle: 'skipped' });
    await page.goBack(); await settleDepth(page, 2, 'the result holds');
    assert.equal(await page.locator('#overlay-root .battle-reveal').count(), 1, 'the next Back holds the round result');
    await tap(page, '#overlay-root [data-action="next-round"]');
    await planning(page);
    await assertNoCoach(page, 'round 2 after Back on the reveal');
    passed('Back over the round reveal closes its coach mark as one layer, the tip stays and the result then holds');
    await release(page);
  }

  // ── 3b. Review round 2: ② is never skipped. A round 1 committed straight from ① owes it ──
  {
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'commit from ①');
    assert.equal(await page.locator('.player-hand [aria-pressed="true"]').count(), 1, 'a card is already chosen under ①');
    assert.equal(await page.locator('#pill-amount').textContent(), '0');
    await tap(page, '.move-panel [data-action="commit"]');
    await assertRevealTip(page, 'round 1 committed from ① at 0 pills');
    const reveal = page.locator('#overlay-root .battle-reveal');
    await reveal.locator('[data-battle-coach="reveal"]').waitFor();
    assert.equal(JSON.parse(await stored(page, battleKey)).match.lastResult.player.pills, 0, 'round 1 went in at 0 pills');
    assert.deepEqual(await coachRecord(page), { step: 'reveal', owed: 'pills' }, 'the commit owes ②');
    // A reload in the reveal keeps the debt.
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
    await reveal.locator('[data-battle-coach="reveal"]').waitFor();
    assert.equal(await reveal.locator('[data-action="coach-done"]').getAttribute('aria-label'), '知道了，下一回合再說仙丹', '知道了 says the coach goes on');
    await settleDepth(page, 3, 'the reveal and its coach mark after a reload');
    // 知道了 closes ④ only; ② waits for round 2's table.
    await teaching(page, '知道了 with ② owed', () => tap(page, '#overlay-root [data-action="coach-done"]'));
    assert.equal(await reveal.locator('[data-battle-coach]').count(), 0, '④ is closed');
    assert.deepEqual(await coachRecord(page), { step: 'pills', owed: 'pills' }, '知道了 does not end the coach while ② is owed');
    await settleDepth(page, 2, 'the reveal without its mark');
    // Review round 3: a reload after 知道了 keeps ④ closed, and Back then holds the result.
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
    await viewportFrames(page);
    assert.equal(await reveal.locator('[data-battle-coach]').count(), 0, '④ stays closed after a reload that follows 知道了');
    assert.equal(await reveal.locator('[data-action="coach-done"]').count(), 0, 'no 知道了 again');
    await settleDepth(page, 2, 'the reveal without its mark after a reload');
    await page.goBack(); await settleDepth(page, 2, 'Back holds the result');
    assert.equal(await reveal.count(), 1, 'the round result stays');
    assert.deepEqual(await coachRecord(page), { step: 'pills', owed: 'pills' }, 'Back skipped nothing: ② is still owed');
    await tap(page, '#overlay-root [data-action="next-round"]');
    await planning(page);
    const second = await assertCoach(page, 'pills', 'round 2 opens on the owed ②');
    const roundTwo = JSON.parse(await stored(page, battleKey)).match;
    assert.equal(roundTwo.round, 2); assert.equal(roundTwo.player.pills, 12, 'round 1 spent nothing');
    assert.match(second.hintText, /攻擊＝力×（1＋丹）。十二丹撐三回合，莫一次押盡。$/, 'the owed ② says what pills do, over the three rounds left');
    assert.deepEqual(await coachRecord(page), { step: 'pills', owed: 'pills' }, 'the record keeps the debt while ② shows');
    assert.match(await page.locator('#announcer').textContent(), /。按＋投入仙丹：攻擊＝力×（1＋丹）。十二丹撐三回合，莫一次押盡。$/, 'the owed ② is announced with the round, counting the three rounds left');
    await settleDepth(page, 2, 'round 2 and its coach mark');
    await assertReachable(page, '.move-panel [data-action="pill-plus"]', 'owed ② add pills');
    await teaching(page, 'a pill under the owed ②', () => tap(page, '.move-panel [data-action="pill-plus"]'));
    await assertCoach(page, 'pills', 'the owed ② stays while pills are set');
    assert.deepEqual(await coachRecord(page), { step: 'pills', owed: 'pills' });
    // A reload on round 2 keeps it too.
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await planning(page);
    await assertCoach(page, 'pills', 'round 2 resumed after a reload');
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await tap(page, '.move-panel [data-action="commit"]');
    await assertRevealTip(page, 'round 2 after the owed ②');
    assert.equal(await page.locator('#overlay-root [data-battle-coach]').count(), 0, 'no ④ again in round 2');
    assert.deepEqual(await coachRecord(page), { firstBattle: 'done' }, 'round 2\'s commit completes the coach');
    await tap(page, '#overlay-root [data-action="next-round"]');
    await planning(page);
    await assertNoCoach(page, 'round 3 after the owed ②');
    passed('a round 1 committed straight from ① shows ④ and owes ②: after a reload and 知道了 (then another reload, with ④ kept closed and Back holding the result), round 2 opens on ② counting three rounds (announced, kept while pills are set and across a reload), and its commit completes the coach');
    await release(page);
  }
  {
    // ＋ on ① shows ②, never ③ (the slider: section 6).
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'before ＋ on ①');
    await tap(page, '.move-panel [data-action="pill-plus"]');
    assert.match((await assertCoach(page, 'pills', '＋ on ①')).hintText, /攻擊＝力×（1＋丹）/);
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await assertCoach(page, 'commit', 'a second pill');
    await tap(page, '.move-panel [data-action="commit"]');
    await page.locator('#overlay-root [data-battle-coach="reveal"]').waitFor();
    assert.equal(await page.locator('#overlay-root [data-action="coach-done"]').getAttribute('aria-label'), '知道了，結束新手指引');
    assert.deepEqual(await coachRecord(page), { step: 'reveal' }, 'nothing is owed after ②');
    await tap(page, '#overlay-root [data-action="coach-done"]');
    assert.deepEqual(await coachRecord(page), { firstBattle: 'done' }, '知道了 completes the coach when nothing is owed');
    passed('＋ on ① shows ② and the next pill ③; 知道了 then completes the coach');
    await release(page);
  }
  {
    // Review round 3: a reload in round-1 planning resumes ② or ③, so a commit after them owes nothing.
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'before a reload on ②');
    const other = await page.locator('.player-hand [data-action="select"][aria-pressed="false"]:not([disabled])').first().getAttribute('data-id');
    await tap(page, `.player-hand [data-action="select"][data-id="${other}"]`);
    await assertCoach(page, 'pills', 'mark ② before a reload');
    assert.deepEqual(await coachRecord(page), { step: 'pills' }, 'the record keeps the mark reached');
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await planning(page);
    await assertCoach(page, 'pills', 'a reload on ② resumes ②');
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await assertCoach(page, 'commit', 'a pill after the reload');
    await page.locator('#pill-slider').fill('12'); await viewportFrames(page);
    assert.deepEqual(await coachRecord(page), { step: 'commit' });
    await page.reload(); await page.locator('.game-lobby').waitFor();
    await tap(page, '.game-lobby [data-action="resume"]');
    await planning(page);
    await assertCoach(page, 'commit', 'a reload on ③ resumes ③');
    assert.equal(await page.locator('#pill-amount').textContent(), '12', 'the draft of 12 pills is restored');
    await tap(page, '.move-panel [data-action="commit"]');
    await page.locator('#overlay-root [data-battle-coach="reveal"]').waitFor();
    assert.equal(JSON.parse(await stored(page, battleKey)).match.lastResult.player.pills, 12, 'round 1 went in at 12 pills');
    assert.equal(await page.locator('#overlay-root [data-action="coach-done"]').getAttribute('aria-label'), '知道了，結束新手指引', '④ ends the coach: nothing is owed');
    assert.deepEqual(await coachRecord(page), { step: 'reveal' });
    await tap(page, '#overlay-root [data-action="next-round"]');
    await planning(page);
    assert.deepEqual(await coachRecord(page), { firstBattle: 'done' });
    await assertNoCoach(page, 'round 2 after a reload on ③ and a 12-pill commit');
    passed('a reload in round 1 resumes ② or ③ with the draft; a commit after them (12 pills) shows ④, owes nothing and 繼續 completes the coach');
    await release(page);
  }
  {
    // Review round 4: one slider gesture moves the coach by one mark at most. A drag fires an
    // input event for every value it passes (locator.fill fires one), so a drag on ① used to
    // show ② and then ③ before the finger lifted.
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'before a slider drag on ①');
    await page.evaluate(() => { window.coachSmokeInputs = 0; document.addEventListener('input', event => { if (event.target.id === 'pill-slider') window.coachSmokeInputs++; }, true); });
    const step = () => page.evaluate(() => document.querySelector('#app .battle-table')?.dataset.coachStep ?? null);
    /** Presses the slider at one fraction of its width, drags to another and releases; returns what showed while held. */
    const drag = async (from, to) => {
      const box = await page.locator('#pill-slider').boundingBox(), y = box.y + box.height / 2, before = await page.evaluate(() => window.coachSmokeInputs);
      await page.mouse.move(box.x + box.width * from, y); await page.mouse.down();
      await page.mouse.move(box.x + box.width * to, y, { steps: 12 });
      const held = { step: await step(), inputs: await page.evaluate(() => window.coachSmokeInputs) - before };
      await page.mouse.up(); await viewportFrames(page);
      return held;
    };
    const first = await drag(0.02, 0.4);
    assert.ok(first.inputs >= 2, `the drag fired several input events (${first.inputs})`);
    assert.equal(first.step, 'pills', 'a drag on ① shows ② while the finger is still down, not ③');
    const shown = await assertCoach(page, 'pills', 'after the drag on ①');
    assert.match(shown.hintText, /攻擊＝力×（1＋丹）。十二丹撐四回合，莫一次押盡。$/, 'the drag leaves ② on screen');
    assert.ok(Number(await page.locator('#pill-amount').textContent()) >= 2, 'the drag set several pills');
    assert.deepEqual(await coachRecord(page), { step: 'pills' }, 'the record keeps ②');
    const second = await drag(0.5, 0.6);
    assert.equal(second.step, 'commit', 'the next drag shows ③');
    await assertCoach(page, 'commit', 'after a second drag');
    assert.deepEqual(await coachRecord(page), { step: 'commit' });
    // A new first battle over the abandoned one's ③ starts at ①, and only then is {} written.
    await abandonToLobby(page);
    assert.equal(JSON.parse(await stored(page, PROFILE_KEY)).stats.played, 0, 'an abandoned battle is not a played one');
    assert.deepEqual(await coachRecord(page), { step: 'commit' }, 'the abandoned battle\'s place stays until a new battle starts');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'a new first battle after one abandoned on ③');
    assert.deepEqual(await coachRecord(page), {}, 'a new first battle at ① over an abandoned one\'s place writes {}');
    // A held arrow key is one gesture too (repeated keydowns); the next press shows ③.
    await page.locator('#pill-slider').focus();
    for (let press = 0; press < 3; press++) await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight'); await viewportFrames(page);
    assert.equal(await page.locator('#pill-amount').textContent(), '3', 'the held key set three pills');
    await assertCoach(page, 'pills', 'a held arrow key on ①');
    await page.keyboard.press('ArrowRight'); await viewportFrames(page);
    await assertCoach(page, 'commit', 'the next arrow key press');
    await tap(page, '.move-panel [data-action="commit"]');
    await page.locator('#overlay-root [data-battle-coach="reveal"]').waitFor();
    assert.equal(await page.locator('#overlay-root [data-action="coach-done"]').getAttribute('aria-label'), '知道了，結束新手指引', 'nothing is owed after ② showed');
    assert.deepEqual(await coachRecord(page), { step: 'reveal' });
    passed('one slider gesture moves the coach by one mark: a drag on ① (several input events) leaves ② while held and after release, the next drag shows ③; a new first battle over an abandoned one\'s ③ starts at ① and writes {}; a held arrow key on ① shows ②, the next press ③');
    await release(page);
  }
  {
    // Review round 5: a slider gesture is bound to the pointer and the value keys that drive
    // it. Another finger's lift (with the focus it moves off the slider), a key that changes
    // no value, or an arrow key pressed during the drag used to end or restart the drag's
    // gesture, so its next value moved ② on to ③ while the first finger was still down.
    const page = await open('fresh');
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'before a slider drag that other input interrupts');
    await page.evaluate(() => { window.coachSmokeInputs = 0; document.addEventListener('input', event => { if (event.target.id === 'pill-slider') window.coachSmokeInputs++; }, true); });
    const step = () => page.evaluate(() => document.querySelector('#app .battle-table')?.dataset.coachStep ?? null);
    const box = await page.locator('#pill-slider').boundingBox(), y = box.y + box.height / 2;
    let at = 0.2;
    /** Moves the held mouse on along the slider: the drag stays on ②. `inputs`: it also sets values. */
    const dragOn = async (label, { inputs = true } = {}) => {
      const before = await page.evaluate(() => window.coachSmokeInputs);
      at += 0.12; await page.mouse.move(box.x + box.width * at, y, { steps: 4 });
      const fired = await page.evaluate(() => window.coachSmokeInputs) - before;
      if (inputs) assert.ok(fired > 0, `${label}: the held drag still sets values`);
      assert.equal(await step(), 'pills', `${label}: the held drag stays on ②, not ③ (${fired} input events)`);
      return fired;
    };
    await page.mouse.move(box.x + box.width * 0.03, y); await page.mouse.down();
    await page.mouse.move(box.x + box.width * at, y, { steps: 4 });
    assert.equal(await step(), 'pills', 'the held drag on ① shows ②');
    // Keys on the focused slider: Shift changes no value; ArrowRight joins the drag's gesture.
    await page.locator('#pill-slider').focus();
    await page.keyboard.press('Shift');
    await dragOn('after Shift on the slider');
    await page.keyboard.press('ArrowRight');
    assert.equal(await step(), 'pills', 'ArrowRight during the drag leaves ②');
    await dragOn('after ArrowRight on the slider');
    // A tap elsewhere: another pointer goes down and up, and focus leaves the slider. (WebKit's
    // tap also sends emulated mouse events to the held slider: they set one value and end its
    // drag, so later moves set none there.)
    const status = await page.locator('#app .battle-status').boundingBox(), tapped = await page.evaluate(() => window.coachSmokeInputs);
    await page.touchscreen.tap(status.x + status.width / 2, status.y + status.height / 2);
    assert.equal(await step(), 'pills', `a tap elsewhere during the drag leaves ② (${await page.evaluate(() => window.coachSmokeInputs) - tapped} input events)`);
    await dragOn('after a tap elsewhere', { inputs: browserName === 'chromium' });
    await page.mouse.up(); await viewportFrames(page);
    await assertCoach(page, 'pills', 'after the interrupted drag');
    assert.deepEqual(await coachRecord(page), { step: 'pills' }, 'the record keeps ②');
    // The gesture ended with the drag: the next key press on the slider is a gesture of its own.
    await page.locator('#pill-slider').focus();
    await page.keyboard.press('ArrowLeft'); await viewportFrames(page);
    await assertCoach(page, 'commit', 'the next arrow key press after the drag');
    passed('a slider drag on ① stays on ② while held through a tap elsewhere, Shift and ArrowRight on the slider, and after release; the next key press shows ③');
    await release(page);
  }

  // ── 4. Not the first battle: no mark, but the hint and the tip ──────────────────────
  {
    const page = await open('veteran');
    await startFirstJourneyBattle(page);
    await assertNoCoach(page, 'a 霧隱渡口 encounter after a played battle');
    await assertFormula(page, 'later battle');
    // Fury on: the cost line keeps 剩 N 丹 whole; the damage is on the Fury toggle.
    await tap(page, '.move-panel [data-action="fury"]');
    await assertFuryLines(page, 'Fury on with no pills');
    await page.locator('#pill-slider').fill('9'); await viewportFrames(page);
    await assertFuryLines(page, 'Fury on with nine pills');
    await tap(page, '.move-panel [data-action="fury"]');
    await page.locator('#pill-slider').fill('0'); await viewportFrames(page);
    await tap(page, '.move-panel [data-action="commit"]');
    const tip = await assertRevealTip(page, 'round 1 without the coach');
    assert.equal(await page.locator('#overlay-root [data-battle-coach]').count(), 0);
    assert.equal(await page.locator('#overlay-root [data-action="coach-done"]').count(), 0);
    assert.equal(await coachRecord(page), null, 'a later battle neither shows nor records the coach');
    await release(page);
    const practice = await open('fresh');
    await tap(practice, '.game-dock [data-action="arena"]');
    // 自由切磋 sits on another page of 對弈 on a phone: open it as a player would.
    await revealViewportItem(practice, practice.locator('#app [data-action="start"]').first());
    await tap(practice, '#app [data-action="start"]');
    await tap(practice, '#overlay-root [data-action="confirm-start"]');
    await planning(practice);
    assert.equal(JSON.parse(await stored(practice, battleKey)).encounter.kind, 'practice');
    await assertNoCoach(practice, 'a first practice match');
    assert.equal(await coachRecord(practice), null, 'practice leaves the coach for the first journey battle');
    passed(`no mark outside the first battle; the visible hint (${tip.kind} tip after round 1) and the formula remain; with Fury on the cost line shows the pills left whole and the Fury note the damage`);
    await release(practice);
  }

  // ── 4b. The rules lead a first visit to the ferry (T1, docs/TUTORIAL-T1.md §1) ─────────
  {
    const prep = '#overlay-root .encounter-prep', ferry = '#overlay-root .encounter-prep.is-mist-prep';
    const onWorld = page => page.locator('#app .scene-world').waitFor();
    const page = await open('fresh');
    const rules = page.locator('.game-lobby [data-action="rules"]');
    assert.match(await rules.textContent(), /^初次落子？讀懂弈道/, 'a first visit offers the rules');
    const profile = await stored(page, PROFILE_KEY);
    await tap(page, '.game-lobby [data-action="rules"]');
    await tap(page, '#overlay-root [data-action="rules-start"]');
    await page.locator(ferry).waitFor();
    await onWorld(page);
    await settleDepth(page, 2, 'the ferry preparation on 遊歷');
    await tap(page, '#overlay-root .modal-actions [data-action="close-modal"]');
    await page.waitForFunction(() => !document.querySelector('#overlay-root .modal'), null, { timeout: 4000 });
    await onWorld(page);
    assert.equal(await stored(page, battleKey), null, '稍後出發 starts no battle');
    assert.equal(await stored(page, PROFILE_KEY), profile, 'the rules route writes no profile');
    assert.equal(await coachRecord(page), null, 'the rules route writes no coach record');
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.game-dock [data-action="world"]')), true, 'focus returns to the dock\'s 遊歷');
    await page.goBack(); await page.locator('.game-lobby').waitFor();
    await settleDepth(page, 0, 'one Back from 遊歷 reaches 洞府');
    // Read the rules again, this time boarding: D3's first mark shows.
    await tap(page, '.game-lobby [data-action="rules"]');
    await tap(page, '#overlay-root [data-action="rules-start"]');
    await page.locator(ferry).waitFor();
    await tap(page, '#overlay-root [data-action="confirm-start"]');
    await planning(page);
    assert.equal(JSON.parse(await stored(page, battleKey)).encounter.nodeId, 'mist-gate');
    await assertCoach(page, 'card', 'the battle the rules led to');
    await release(page);
    // 1b: 旅程閣's tools row leads a first visit to the same ferry; Back twice reaches 洞府.
    const archive = await open('fresh');
    await tap(archive, '.game-header [data-action="account-open"]');
    const archiveRules = archive.locator('#app .save-tools [data-action="rules"]');
    await revealViewportItem(archive, archiveRules);
    assert.equal((await archiveRules.textContent()).trim(), '弈道 · 遊戲規則');
    await archiveRules.tap(); await viewportFrames(archive);
    await tap(archive, '#overlay-root [data-action="rules-start"]');
    await archive.locator(ferry).waitFor();
    await onWorld(archive);
    await archive.goBack();
    await archive.waitForFunction(() => !document.querySelector('#overlay-root .modal'), null, { timeout: 4000 });
    await onWorld(archive);
    await archive.goBack(); await archive.locator('.game-lobby').waitFor();
    await release(archive);
    // A veteran's rules still open 自由切磋, on 洞府.
    const veteranPage = await open('veteran');
    assert.match(await veteranPage.locator('.game-lobby [data-action="rules"]').textContent(), /^溫習弈道/);
    await tap(veteranPage, '.game-lobby [data-action="rules"]');
    await tap(veteranPage, '#overlay-root [data-action="rules-start"]');
    await veteranPage.locator(prep).waitFor();
    assert.equal(await veteranPage.locator(ferry).count(), 0, 'no ferry for a veteran');
    assert.equal((await veteranPage.locator(`${prep} .eyebrow`).first().textContent()).trim(), '自由切磋 · 出發前整備');
    assert.equal(await veteranPage.locator('#app .game-lobby').count(), 1, 'the veteran stays on 洞府');
    passed('on a first visit 知其道，入其局 opens the 霧隱渡口 preparation on 遊歷, from the lobby and from 旅程閣; 稍後出發 writes nothing and returns focus to 遊歷, Back reaches 洞府, and boarding shows mark ①; a veteran still gets 自由切磋');
    await release(veteranPage);
  }

  // ── 4c. 任務手札's 前往 leads a first visit to the ferry too (T1.1, docs/TUTORIAL-T1.md) ──
  {
    const prep = '#overlay-root .encounter-prep', ferry = '#overlay-root .encounter-prep.is-mist-prep';
    const onWorld = page => page.locator('#app .scene-world').waitFor();
    const go = task => `#overlay-root .task-row[data-viewport-id="${task}"] [data-action="quest-go"]`;
    const tapGo = async (page, task) => {
      const button = page.locator(go(task));
      await revealViewportItem(page, button);
      assert.equal(await button.getAttribute('data-field'), task === 'arena' ? 'arenaMatches' : 'matches');
      await button.tap(); await viewportFrames(page);
    };
    // 洞府 → 任務手札 → 今日落子's 前往.
    const page = await open('fresh');
    const profile = await stored(page, PROFILE_KEY);
    await tap(page, '.game-lobby [data-action="quests"]');
    await tapGo(page, 'matches');
    await page.locator(ferry).waitFor();
    await onWorld(page);
    await settleDepth(page, 2, 'the ferry preparation on 遊歷, from 任務手札');
    await tap(page, '#overlay-root .modal-actions [data-action="close-modal"]');
    await page.waitForFunction(() => !document.querySelector('#overlay-root .modal'), null, { timeout: 4000 });
    await onWorld(page);
    assert.equal(await stored(page, battleKey), null, '稍後出發 starts no battle');
    assert.equal(await stored(page, PROFILE_KEY), profile, 'the 前往 route writes no profile');
    assert.equal(await coachRecord(page), null, 'the 前往 route writes no coach record');
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.game-dock [data-action="world"]')), true, 'focus returns to the dock\'s 遊歷');
    await page.goBack(); await page.locator('.game-lobby').waitFor();
    await settleDepth(page, 0, 'one Back from 遊歷 reaches 洞府');
    // Again, boarding this time: D3's first mark shows.
    await tap(page, '.game-lobby [data-action="quests"]');
    await tapGo(page, 'matches');
    await page.locator(ferry).waitFor();
    await tap(page, '#overlay-root [data-action="confirm-start"]');
    await planning(page);
    assert.equal(JSON.parse(await stored(page, battleKey)).encounter.nodeId, 'mist-gate');
    await assertCoach(page, 'card', 'the battle 任務手札 led to');
    await release(page);
    // 對弈 → 每週行跡: 問道五弈 counts only arena battles and keeps 對弈; 七日弈緣 leads to the ferry,
    // replacing 對弈's entry, so Back twice reaches 洞府.
    const arena = await open('fresh');
    await tap(arena, '.game-dock [data-action="arena"]');
    const weekly = arena.locator('#app .arena-paths [data-action="quests"][data-id="weekly"]');
    await revealViewportItem(arena, weekly); await weekly.tap(); await viewportFrames(arena);
    await tapGo(arena, 'arena');
    await arena.locator('#app .scene-arena').waitFor();
    await arena.waitForFunction(() => !document.querySelector('#overlay-root .modal'), null, { timeout: 4000 });
    assert.equal(await arena.locator(prep).count(), 0, '問道五弈 opens 對弈, no preparation');
    await revealViewportItem(arena, weekly); await weekly.tap(); await viewportFrames(arena);
    await tapGo(arena, 'matches');
    await arena.locator(ferry).waitFor();
    await onWorld(arena);
    await settleDepth(arena, 2, 'the ferry preparation on 遊歷, from 對弈');
    await arena.goBack();
    await arena.waitForFunction(() => !document.querySelector('#overlay-root .modal'), null, { timeout: 4000 });
    await onWorld(arena);
    await arena.goBack(); await arena.locator('.game-lobby').waitFor();
    await release(arena);
    // A veteran's 今日落子 still opens 對弈.
    const veteranPage = await open('veteran');
    await tap(veteranPage, '.game-lobby [data-action="quests"]');
    await tapGo(veteranPage, 'matches');
    await veteranPage.locator('#app .scene-arena').waitFor();
    await veteranPage.waitForFunction(() => !document.querySelector('#overlay-root .modal'), null, { timeout: 4000 });
    assert.equal(await veteranPage.locator(prep).count(), 0, 'no preparation for a veteran');
    passed('on a first visit 任務手札\'s 前往 for 今日落子 and 七日弈緣 opens the 霧隱渡口 preparation on 遊歷, from 洞府 and from 對弈; 稍後出發 writes nothing and returns focus to 遊歷, Back reaches 洞府, and boarding shows mark ①; 問道五弈 and a veteran\'s 今日落子 still open 對弈');
    await release(veteranPage);
  }

  // ── 5. The match result opens on 勝負已定 after a loss, whatever page was left open ──
  {
    const page = await open('final');
    await tap(page, '.game-lobby [data-action="resume"]');
    await planning(page);
    await assertNoCoach(page, 'an arena battle');
    await tap(page, '.move-panel [data-action="commit"]');
    await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
    await tap(page, '#overlay-root [data-action="next-round"]');
    const result = page.locator('#overlay-root .modal .match-score');
    await result.waitFor({ state: 'attached' });
    const selected = () => page.evaluate(() => document.querySelector('#overlay-root [data-viewport-action="module"][aria-selected="true"]')?.dataset.viewportTarget);
    assert.equal(await selected(), 'outcome', 'the win opens on 勝負已定');
    await tap(page, '#overlay-root [data-viewport-action="module"][data-viewport-target="rewards"]');
    assert.equal(await selected(), 'rewards', 'the player leaves the result on 旅途所得');
    await tap(page, '#overlay-root [data-action="end-home"]');
    await page.locator('.game-lobby').waitFor();
    // A lost arena battle whose last round is saved but not yet settled, as commitMove leaves it.
    await page.evaluate(async ({ profileKey, battleKey, now }) => {
      const { beginBattle } = await import('./progression.mjs'), { createMatch, resolveRound } = await import('./engine.mjs');
      const started = beginBattle(JSON.parse(localStorage.getItem(profileKey)), { kind: 'arena', now: new Date(now) });
      const match = createMatch({ mode: 'arena', rng: () => 0.23 });
      match.player = { hp: 1, pills: 12, hand: ['yaoheng', 'qingxiao', 'yanxin', 'cangjiao'], used: [] };
      match.opponent = { hp: 12, pills: 12, hand: ['yanxin', 'chiling', 'yaoheng', 'cuixian'], used: [] };
      match.initiative = 'opponent';
      const lost = resolveRound(match, { cardId: 'yanxin', pills: 0, fury: false }, { cardId: 'chiling', pills: 3, fury: true });
      if (lost.winner !== 'opponent' || lost.status !== 'finished') throw Error('the fixture must be a finished loss');
      localStorage.setItem(profileKey, JSON.stringify(started.profile));
      localStorage.setItem(battleKey, JSON.stringify({ match: lost, encounter: started.encounter, selected: 'yanxin', pills: 0, fury: false, aiMove: null, revealPending: true, recorded: false, lastReward: null }));
    }, { profileKey: PROFILE_KEY, battleKey, now });
    // The lobby on screen predates the injected save; its 主線 button resumes whatever is pending.
    await tap(page, '.game-lobby [data-action="continue-journey"]');
    await page.locator('#overlay-root .modal .match-score').waitFor({ state: 'attached' });
    await viewportFrames(page);
    assert.equal(await page.locator('#overlay-root [data-viewport-action="module"][data-viewport-target="rewards"]').count(), 1, 'the loss has a 旅途所得 page too');
    assert.equal(await selected(), 'outcome', 'the loss opens on 勝負已定, not the page the last result was left on');
    assert.equal((await page.locator('#overlay-root .match-symbol').textContent()).trim(), '悟');
    assert.ok(await page.locator('#overlay-root .match-symbol').isVisible(), '悟 shows');
    assert.ok(await page.locator('#overlay-root .modal p', { hasText: '記住對手的出丹節奏' }).isVisible(), 'the advice shows');
    assert.equal(JSON.parse(await stored(page, PROFILE_KEY)).pending, null, 'the loss is settled');
    passed('after a result left on 旅途所得, the next match result (a loss) opens on 勝負已定 with 悟 and its advice');
    await release(page);
  }
  // ── 6. A 360 px phone: every mark's copy fits its two lines; Fury keeps 剩 N 丹 whole ──
  // 360×640 is a battle-table contract size; at 360×560 the player's caption yields and the
  // cost line alone carries the pills left. Review round 2: narrower phones (353×745 is
  // Playwright's Pixel 4) give mark ② a third line, inside the 44 px status row. Review
  // round 4: N1 removed the page's 340 px minimum, so phones from 302 px are measured too
  // (at 320×568 the player's caption yields), with the cost line's narrower forms.
  for (const size of [{ width: 360, height: 640 }, { width: 360, height: 560 }]) {
    const at = `${size.width}x${size.height}`, page = await open('fresh', { size });
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', `${at} mark ①`);
    // Every copy of marks ①–③ (both leaders, both commit labels), measured in the real hint.
    const copies = await page.evaluate(async () => {
      const { coachCopy, COACH_STEPS } = await import('./battle-teaching.mjs');
      const hint = document.querySelector('#app .battle-coach'), text = hint.querySelector('.battle-coach-text'), original = text.textContent, result = [];
      // ② also as the owed ② on round 2 (三回合).
      for (const step of COACH_STEPS.filter(step => step !== 'reveal')) for (const leader of ['player', 'opponent']) for (const commitLabel of ['封丹 · 落子', '落子 · 決勝']) for (const roundsLeft of step === 'pills' ? [4, 3] : [4]) {
        text.textContent = coachCopy(step, { leader, commitLabel, roundsLeft }).text;
        result.push({ step, leader, commitLabel, text: text.textContent, lines: Math.round(hint.scrollHeight / parseFloat(getComputedStyle(hint).lineHeight)), clipped: hint.scrollHeight > hint.clientHeight + 1 });
      }
      text.textContent = original;
      return result;
    });
    assert.equal(copies.length, 16, `${at}: every copy of marks ①–③ was measured, ② for both rounds`);
    for (const copy of copies) assert.ok(!copy.clipped && copy.lines <= 2, `${at}: the ${copy.step} copy (${copy.leader} leads, ${copy.commitLabel}) fits two lines, not ${copy.lines}: ${copy.text}`);
    const other = await page.locator('.player-hand [data-action="select"][aria-pressed="false"]:not([disabled])').first().getAttribute('data-id');
    await tap(page, `.player-hand [data-action="select"][data-id="${other}"]`);
    await assertCoach(page, 'pills', `${at} mark ②`);
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await assertCoach(page, 'commit', `${at} mark ③`);
    await assertCostLine(page, 'one pill without Fury');
    await tap(page, '.move-panel [data-action="fury"]');
    await assertFuryLines(page, 'Fury on with one pill');
    await page.locator('#pill-slider').fill('9'); await viewportFrames(page);
    await assertFuryLines(page, 'Fury on with nine pills');
    await release(page);
  }
  passed('at 360×640 and 360×560 every copy of marks ①–③ fits its two lines; the whole cost line shows 剩 N 丹 whole, with Fury off and on, and the Fury note states the damage inside its button');
  for (const size of [{ width: 302, height: 640 }, { width: 320, height: 568 }, { width: 334, height: 740 }, { width: 340, height: 640 }, { width: 348, height: 760 }, { width: 353, height: 745 }, { width: 354, height: 640 }]) {
    const at = `${size.width}x${size.height}`, page = await open('fresh', { size });
    await startFirstJourneyBattle(page);
    // The row is 44 px (對弈紀錄's height) plus its 1 px rule; ①'s two lines leave it so.
    const first = await assertCoach(page, 'card', `${at} mark ①`), row = first.status.height;
    assert.ok(row <= 45.5, `${at}: the status row is 44 px and its rule (${row})`);
    const copies = await page.evaluate(async () => {
      const { coachCopy, COACH_STEPS } = await import('./battle-teaching.mjs');
      const hint = document.querySelector('#app .battle-coach'), text = hint.querySelector('.battle-coach-text'), status = document.querySelector('#app .battle-status'), original = text.textContent, result = [];
      for (const step of COACH_STEPS.filter(step => step !== 'reveal')) for (const leader of ['player', 'opponent']) for (const commitLabel of ['封丹 · 落子', '落子 · 決勝']) for (const roundsLeft of step === 'pills' ? [4, 3] : [4]) {
        text.textContent = coachCopy(step, { leader, commitLabel, roundsLeft }).text;
        result.push({ step, leader, commitLabel, text: text.textContent, lines: Math.round(hint.scrollHeight / parseFloat(getComputedStyle(hint).lineHeight)), clipped: hint.scrollHeight > hint.clientHeight + 1, row: status.getBoundingClientRect().height });
      }
      text.textContent = original;
      return result;
    });
    assert.equal(copies.length, 16, `${at}: every copy of marks ①–③ was measured, ② for both rounds`);
    for (const copy of copies) {
      assert.ok(!copy.clipped && copy.lines <= 3, `${at}: the ${copy.step} copy (${copy.leader} leads, ${copy.commitLabel}) shows whole, in ${copy.lines} lines: ${copy.text}`);
      assert.ok(copy.row <= row + 0.5, `${at}: the ${copy.step} copy keeps the status row's height (${copy.row} against ${row})`);
    }
    // The slider on ① shows ②, measured on screen.
    await page.locator('#pill-slider').fill('1'); await viewportFrames(page);
    const pills = await assertCoach(page, 'pills', `${at} the slider on ①`);
    assert.match(pills.hintText, /莫一次押盡。$/, `${at}: mark ② ends whole`);
    assert.ok(pills.status.height <= row + 0.5, `${at}: mark ② keeps the status row's height (${pills.status.height} against ${row})`);
    // Review round 4: below 340 px the cost line keeps 剩 N 丹 whole in a shorter form. Review
    // round 5: measured in fractional pixels (Chromium cut 剩 11 丹 with one pill at 320×568
    // and 340×640, and WebKit 剩 8 丹 with Fury and one pill at 334×740).
    await assertCostLine(page, 'one pill without Fury', { full: false });
    await tap(page, '.move-panel [data-action="fury"]');
    await assertCoach(page, 'commit', `${at} 怒擊 on ②`);
    await assertFuryLines(page, 'Fury on with one pill', { full: false });
    await page.locator('#pill-slider').fill('9'); await viewportFrames(page);
    await assertFuryLines(page, 'Fury on with nine pills', { full: false });
    await release(page);
  }
  passed('at 302×640, 320×568, 334×740, 340×640, 348×760, 353×745 (Pixel 4) and 354×640 every copy of marks ①–③ shows whole in at most three lines and the status row keeps its height; the slider on ① shows ②; with Fury off and on the cost line is the widest form that fits, measured in fractional pixels, and shows 剩 N 丹 whole');
  // Review round 5: phones in landscape, where the cost cell is as narrow (Chromium cut 剩 0 丹
  // at 12 pills at 734×343 and 812×325).
  for (const size of [{ width: 734, height: 343 }, { width: 812, height: 325 }]) {
    const page = await open('fresh', { size });
    await startFirstJourneyBattle(page);
    await page.locator('#pill-slider').fill('12'); await viewportFrames(page);
    await assertCostLine(page, 'twelve pills in landscape', { full: false });
    await release(page);
  }
  passed('in landscape at 734×343 and 812×325 the cost line for twelve pills is the widest form that fits and shows 剩 0 丹 whole');

  // ── 7. Full motion: Back while the round-1 reveal animates holds the result ─────────
  {
    const page = await open('fresh', { motion: true });
    await startFirstJourneyBattle(page);
    await assertCoach(page, 'card', 'full motion');
    await tap(page, '.move-panel [data-action="pill-plus"]');
    await assertCoach(page, 'pills', 'full motion, a pill added');
    await settleDepth(page, 2, 'the battle and its coach mark');
    await tap(page, '.move-panel [data-action="commit"]');
    const reveal = page.locator('#overlay-root .battle-reveal');
    await page.locator('#overlay-root .battle-reveal[data-reveal-state="animating"]').waitFor({ state: 'attached' });
    assert.equal(await reveal.locator('[data-battle-coach="reveal"]').isVisible(), false, 'mark ④ is hidden while the reveal animates');
    await settleDepth(page, 2, 'no coach layer while mark ④ is hidden');
    assert.equal(await page.evaluate(() => document.querySelector('#overlay-root .battle-reveal')?.dataset.revealState), 'animating', 'Back comes while the reveal still animates');
    await page.goBack(); await settleDepth(page, 2, 'Back during the animated reveal holds the result');
    await viewportFrames(page);
    assert.deepEqual(await coachRecord(page), { step: 'reveal' }, 'Back during the animation skips no mark: the coach is still at ④');
    await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor({ state: 'attached' });
    await reveal.locator('[data-battle-coach="reveal"]').waitFor({ state: 'visible' });
    assert.ok(await reveal.locator('[data-action="coach-done"]').isVisible(), '知道了 shows with mark ④');
    assert.deepEqual(await coachRecord(page), { step: 'reveal' });
    // The next Back closes the mark the player can now see, as 跳過; the result stays.
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('#overlay-root [data-battle-coach]'), null, { timeout: 4000 });
    assert.deepEqual(await coachRecord(page), { firstBattle: 'skipped' });
    assert.equal(await reveal.count(), 1, 'the round result stays');
    await release(page);
    // Without a Back, the completed reveal's mark gets its own history entry (one more layer).
    const control = await open('fresh', { motion: true });
    await startFirstJourneyBattle(control);
    await tap(control, '.move-panel [data-action="commit"]');
    await control.locator('#overlay-root .battle-reveal[data-reveal-state="animating"]').waitFor({ state: 'attached' });
    await settleDepth(control, 2, 'the animating reveal');
    await control.locator('#overlay-root [data-battle-coach="reveal"]').waitFor({ state: 'visible' });
    await settleDepth(control, 3, 'the reveal and its now visible mark');
    passed('with full motion, Back while the round-1 reveal animates holds the result and skips no mark; mark ④ then shows, and the next Back closes it');
    await release(control);
  }
  // ── 8. O1 緩渡 (docs/GENTLE-GUARDIAN-O1.md): disclosed before the first move, held for the battle ──
  // The preparation shows the guardian's line and the exact rule; the snapshot keeps the style from
  // the start, also across a reload; every AI commitment costs at most 2, also the final round's; the
  // tip states the cap where it would have said 提防對手重注; the table keeps the style after the last
  // reveal; a 緩渡 loss gives ②'s advice; the second crossing shows no rule and plays today's AI; a
  // snapshot from before O1 keeps today's AI. Then the disclosure is measured: at 302×640, 320×568 and
  // 393×852 the preparation keeps its pages, the status row its height and the reveal footer its
  // height; at 1280×720 the table's label shows on one line, as tall as without the style.
  {
    const page = await open('fresh');
    await tap(page, '.game-lobby [data-action="continue-journey"]');
    await page.locator('#overlay-root .encounter-prep [data-action="confirm-start"]').waitFor();
    assert.equal(await page.locator('#overlay-root .mist-arrival blockquote').textContent(), `守渡弈者「${GENTLE_ARRIVAL_QUOTE}」`, 'the guardian hints at his restraint in his own voice');
    assert.equal(await page.locator('#overlay-root [data-guardian-style="gentle-crossing"]').textContent(), '緩渡 · 本局守渡弈者每回合至多出 2 丹，不用怒擊', 'the plain line states the rule');
    await tap(page, '#overlay-root [data-action="confirm-start"]');
    await planning(page);
    assert.equal(JSON.parse(await stored(page, battleKey)).guardian, GENTLE_GUARDIAN.id, 'the battle snapshot keeps the style from the start');
    assert.equal(await page.locator('#app .mist-battle-heading').getAttribute('aria-label'), '霧隱渡口，守渡弈者，緩渡');
    await tap(page, '#app [data-action="coach-skip"]');
    // Every battle snapshot written from here on, so the final round's commitment can be read too
    // (the snapshot is cleared once the result is saved).
    const capture = () => page.evaluate(key => {
      if (window.o1Snapshots) return;
      window.o1Snapshots = [];
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(name, value) { set.call(this, name, value); if (this === localStorage && name === key) window.o1Snapshots.push(value); };
    }, battleKey);
    const tips = [];
    let reloaded = false, finished = false;
    for (let round = 1; round <= RULES.rounds && !finished; round++) {
      let saved = JSON.parse(await stored(page, battleKey));
      assert.equal(saved.match.round, round);
      if (saved.match.initiative === 'opponent' && !reloaded) {
        const lead = saved.aiMove;
        assert.ok(lead.pills + (lead.fury ? RULES.furyCost : 0) <= GENTLE_GUARDIAN.spendCap, `the leading commitment costs at most ${GENTLE_GUARDIAN.spendCap} (${JSON.stringify(lead)})`);
        await page.reload(); await page.locator('.game-lobby').waitFor();
        await tap(page, '.game-lobby [data-action="resume"]');
        await planning(page);
        saved = JSON.parse(await stored(page, battleKey));
        assert.deepEqual(saved.aiMove, lead, 'a reload keeps the leading commitment');
        assert.equal(saved.guardian, GENTLE_GUARDIAN.id, 'a reload keeps the style');
        reloaded = true;
      }
      await capture();
      // Six pills in round 1 leave the guardian four or more ahead: the tip's 重注 case.
      if (round === 1) { await page.locator('#pill-slider').fill('6'); await viewportFrames(page); }
      await tap(page, '.move-panel [data-action="commit"]');
      await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
      const tip = page.locator('#overlay-root [data-reveal-tip]');
      tips.push({ kind: await tip.getAttribute('data-tip-kind'), text: await tip.locator('.battle-reveal-tip-text').textContent() });
      finished = JSON.parse(await page.evaluate(() => window.o1Snapshots.at(-1))).match.status === 'finished';
      await tap(page, '#overlay-root [data-action="next-round"]');
      if (!finished) await planning(page);
    }
    assert.ok(reloaded, 'the guardian led a round');
    assert.equal(tips[0].kind, 'capped', `after six pills the tip states the cap (${tips[0].text})`);
    assert.match(tips[0].text, /· 對手每回合至多出 2 丹$/);
    assert.ok(tips.every(tip => tip.kind !== 'rich'), `no 提防對手重注 under 緩渡 (${tips.map(tip => tip.kind).join(', ')})`);
    const last = JSON.parse(await page.evaluate(() => window.o1Snapshots.at(-1)));
    assert.equal(last.guardian, GENTLE_GUARDIAN.id, 'the style holds to the final round');
    assert.ok(last.match.history.every(item => item.opponent.cost <= GENTLE_GUARDIAN.spendCap), `every commitment costs at most 2 (${last.match.history.map(item => item.opponent.cost).join(', ')})`);
    // The result: the table behind it still names the style; ②'s advice after a loss; today's note.
    await page.locator('#overlay-root .modal .match-score').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#app .mist-battle-heading').getAttribute('aria-label'), '霧隱渡口，守渡弈者，緩渡', 'the final table keeps the style');
    const winner = last.match.winner, advice = { opponent: '十二丹撐四回合，莫一次押盡。下一次，換你掌握勝負。', player: '藏鋒有時，出手有度。這一場，是你的傳說。', draw: '棋逢對手，何妨再弈。' }[winner];
    // On some phones the advice is on 勝負已定's second page, with or without the style; it is checked as text.
    assert.equal(await page.locator('#overlay-root .modal p', { hasText: advice }).count(), 1, `the ${winner} advice: ${advice}`);
    assert.equal(await page.locator('#overlay-root .modal p', { hasText: '記住對手的出丹節奏' }).count(), 0, 'no advice to remember a rhythm the next crossing will not repeat');
    const note = await page.locator('#overlay-root .mist-result-note p').textContent();
    assert.equal(note, { opponent: '「霧未散，船也還在。歇一息，再來。」', player: '「這一子，我記下了。前面的路，燈會替你照着。」', draw: '「水映兩岸，這一局，各有所得。」' }[winner], 'the guardian\'s result line is today\'s');
    assert.equal(JSON.parse(await stored(page, PROFILE_KEY)).stats.played, 1);
    // The second crossing: no rule line, today's arrival line, no style in the battle.
    if (winner === 'player') {
      await tap(page, '#overlay-root [data-action="end-home"]'); await page.locator('.game-lobby').waitFor();
      await tap(page, '.game-dock [data-action="world"]');
      const travel = page.locator('#app [data-action="travel"][data-id="mist-gate"]');
      await revealViewportItem(page, travel); await travel.tap(); await viewportFrames(page);
    } else await tap(page, '#overlay-root [data-action="next-encounter"]');
    await page.locator('#overlay-root .encounter-prep.is-mist-prep [data-action="confirm-start"]').waitFor();
    assert.equal(await page.locator('#overlay-root [data-guardian-style]').count(), 0, 'no rule line on the second crossing');
    assert.equal(await page.locator('#overlay-root .mist-arrival blockquote').textContent(), `守渡弈者「${winner === 'player' ? '燈還亮着。這一程，你想怎樣走？' : '不必急着渡河，先看清手中的牌。'}」`);
    await tap(page, '#overlay-root [data-action="confirm-start"]');
    await planning(page);
    assert.equal(JSON.parse(await stored(page, battleKey)).guardian, null, 'the second battle names no style');
    assert.equal(await page.locator('#app .mist-battle-heading').getAttribute('aria-label'), '霧隱渡口，守渡弈者');
    passed(`緩渡 on the first battle: the guardian's line and the rule before play; the style kept from the start, across a reload and to the final table; AI commitments ${last.match.history.map(item => item.opponent.cost).join(', ')} (each ≤ 2); the tip states the cap (${tips.map(tip => tip.kind).join(', ')}); ${winner} result with today's note; the second crossing has no rule and no style`);
    await release(page);
    // A first battle saved before O1 resumes with today's AI: no style, no label.
    const old = await open('beforeO1');
    await tap(old, '.game-lobby [data-action="resume"]');
    await planning(old);
    assert.equal(await old.locator('#app .mist-battle-heading').getAttribute('aria-label'), '霧隱渡口，守渡弈者', 'a pre-O1 snapshot shows no style');
    await tap(old, '#app [data-action="coach-skip"]');
    await tap(old, '.move-panel [data-action="commit"]');
    await old.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
    assert.equal(JSON.parse(await stored(old, battleKey)).guardian, null, 'and keeps naming none');
    passed('a first battle saved before O1 resumes without the style, and its snapshot keeps naming none');
    await release(old);
    // A save that has cleared the ferry but counts no finished battle is a returning player.
    const back = await open('clearedUncounted');
    assert.equal(JSON.parse(await stored(back, PROFILE_KEY)).stats.played, 0);
    await tap(back, '.game-dock [data-action="world"]');
    const ferry = back.locator('#app [data-action="travel"][data-id="mist-gate"]');
    await revealViewportItem(back, ferry); await ferry.tap(); await viewportFrames(back);
    await back.locator('#overlay-root .encounter-prep.is-mist-prep [data-action="confirm-start"]').waitFor();
    assert.equal(await back.locator('#overlay-root [data-guardian-style]').count(), 0, 'no rule line for a save that has cleared the ferry');
    assert.equal(await back.locator('#overlay-root .mist-arrival blockquote').textContent(), '守渡弈者「燈還亮着。這一程，你想怎樣走？」');
    await tap(back, '#overlay-root [data-action="confirm-start"]');
    await planning(back);
    assert.equal(JSON.parse(await stored(back, battleKey)).guardian, null, 'its battle names no style');
    assert.equal(await back.locator('#app .mist-battle-heading').getAttribute('aria-label'), '霧隱渡口，守渡弈者');
    passed('a save that has cleared 霧隱渡口 with no battle counted gets today\'s returning line, no rule line and no style');
    await release(back);
  }
  // ── 8b. O1's disclosure on phones and a roomy screen: nothing grows ─────────────────
  {
    const o1Prep = page => page.evaluate(() => {
      const dialog = document.querySelector('#overlay-root .modal'), rule = dialog.querySelector('[data-guardian-style]');
      const rect = rule?.getBoundingClientRect(), box = dialog.getBoundingClientRect(), range = document.createRange();
      if (rule) range.selectNodeContents(rule);
      const lines = rule ? new Set([...range.getClientRects()].map(item => Math.round(item.top))).size : 0;
      return { pages: document.querySelector('#overlay-root [data-viewport-status], #overlay-root .viewport-page-status')?.textContent ?? null,
        rule: rule ? { visible: rule.getClientRects().length > 0 && !rule.closest('[hidden]'), lines, inside: rect.left >= box.left && rect.right <= box.right && rect.top >= box.top && rect.bottom <= box.bottom } : null,
        overflow: document.documentElement.scrollWidth > innerWidth + 1, dialog: { width: box.width, height: box.height } };
    });
    const o1Table = async page => { await settled(page); return page.evaluate(() => {
      const heading = document.querySelector('#app .battle-status .mist-battle-heading'), label = heading.querySelector('.mist-battle-place small');
      const shown = label.getClientRects().length > 0 && getComputedStyle(label).display !== 'none';
      return { label: label.textContent.replace(/\s+/g, ' ').trim(), shown, labelHeight: shown ? label.getBoundingClientRect().height : 0, labelWidth: shown ? label.scrollWidth - label.clientWidth : 0,
        heading: heading.getBoundingClientRect().height, status: document.querySelector('#app .battle-status').getBoundingClientRect().height, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
    }); };
    const measured = [];
    for (const size of [{ width: 302, height: 640 }, { width: 320, height: 568 }, { width: 393, height: 852 }, { width: 1280, height: 720 }]) {
      const at = `${size.width}x${size.height}`, roomy = size.width >= 960, views = {};
      for (const name of ['veteran', 'fresh']) {
        const page = await open(name, { size });
        await tap(page, '.game-lobby [data-action="continue-journey"]');
        await page.locator('#overlay-root .encounter-prep [data-action="confirm-start"]').waitFor();
        await viewportFrames(page);
        const prep = await o1Prep(page);
        await tap(page, '#overlay-root [data-action="confirm-start"]');
        await planning(page);
        if (name === 'fresh') await tap(page, '#app [data-action="coach-skip"]');
        const table = await o1Table(page);
        let footer = null;
        if (name === 'fresh' && !roomy) {
          // The reveal footer with the tip's 'rich' sentence (as without the style) and with 'capped'.
          await page.locator('#pill-slider').fill('6'); await viewportFrames(page);
          await tap(page, '.move-panel [data-action="commit"]');
          await page.locator('#overlay-root .battle-reveal[data-reveal-state="complete"]').waitFor();
          await viewportFrames(page);
          footer = await page.evaluate(() => {
            const tip = document.querySelector('#overlay-root [data-reveal-tip]'), text = tip.querySelector('.battle-reveal-tip-text'), shown = text.textContent;
            const footer = document.querySelector('#overlay-root .battle-reveal-footer'), measure = () => ({ footer: footer.getBoundingClientRect().height, clipped: tip.scrollHeight > tip.clientHeight + 1 || tip.scrollWidth > tip.clientWidth + 1 });
            const capped = measure();
            text.textContent = shown.replace(/對手每回合至多出 \d+ 丹$/, '提防對手重注');
            const rich = measure();
            text.textContent = shown;
            return { kind: tip.dataset.tipKind, shown, capped, rich };
          });
        }
        views[name] = { prep, table, footer };
        await release(page);
      }
      const { veteran: before, fresh: gentle } = views;
      assert.equal(before.prep.rule, null, `${at}: no rule line without the style`);
      assert.ok(gentle.prep.rule?.visible && gentle.prep.rule.inside, `${at}: the rule line shows inside the preparation (${JSON.stringify(gentle.prep)})`);
      assert.ok(gentle.prep.rule.lines <= 2, `${at}: the rule line takes at most two lines (${gentle.prep.rule.lines})`);
      assert.equal(gentle.prep.pages, before.prep.pages, `${at}: the preparation keeps its pages (${gentle.prep.pages})`);
      assert.deepEqual(gentle.prep.dialog, before.prep.dialog, `${at}: the preparation dialog keeps its size`);
      assert.equal(gentle.prep.overflow || gentle.table.overflow, false, `${at}: no horizontal overflow`);
      assert.equal(gentle.table.label, '守渡弈者 · 緩渡 · AI 對弈');
      assert.equal(before.table.label, '守渡弈者 · AI 對弈');
      assert.ok(Math.abs(gentle.table.status - before.table.status) <= 0.5, `${at}: the status row keeps its height (${gentle.table.status} against ${before.table.status})`);
      assert.ok(Math.abs(gentle.table.heading - before.table.heading) <= 0.5, `${at}: the heading keeps its height (${gentle.table.heading} against ${before.table.heading})`);
      assert.equal(gentle.table.shown, roomy, `${at}: the label is ${roomy ? 'shown' : 'hidden with the rest of the heading text, as today'}`);
      if (roomy) {
        assert.ok(Math.abs(gentle.table.labelHeight - before.table.labelHeight) <= 0.5 && gentle.table.labelWidth <= 0, `${at}: the label stays on one line (${JSON.stringify(gentle.table)} against ${JSON.stringify(before.table)})`);
      } else {
        assert.equal(gentle.footer.kind, 'capped', `${at}: ${gentle.footer.shown}`);
        assert.ok(!gentle.footer.capped.clipped && gentle.footer.capped.footer <= gentle.footer.rich.footer + 0.5, `${at}: the capped tip shows whole and the footer is no taller than with 提防對手重注 (${JSON.stringify(gentle.footer)})`);
      }
      measured.push(`${at} prep +${gentle.prep.rule.lines} line(s), status ${gentle.table.status.toFixed(1)}${gentle.footer ? `, footer ${gentle.footer.capped.footer.toFixed(1)}/${gentle.footer.rich.footer.toFixed(1)}` : `, label ${gentle.table.labelHeight.toFixed(1)} px`}`);
    }
    passed(`O1's disclosure grows nothing: ${measured.join('; ')}`);
  }
  assert.deepEqual(errors, [], 'no page errors, console errors, failed responses or unexpected network');
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser.close();
}
console.log(JSON.stringify({ ok: true, browser: { name: browserName, version }, device: deviceName, checks: checks.length, errors }, null, 2));
