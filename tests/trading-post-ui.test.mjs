// The T0 Trading Post screen's markup and controller (trading-post-ui.mjs): every phase and overlay,
// zh-Hant text for every error code, no wallet or seal vocabulary, LG11 presets only, a fallback
// tile, the 市集 entry, what the modules may import, and the controller's flows on a minimal fake
// DOM (signed out makes no ledger call; starter, claim, list, buy, cancel; 401; stopping on close).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { TRADING_POST_CATALOG, tradingPostMarkup, tileMarkup, messageFor, feeText, mountTradingPost } from '../trading-post-ui.mjs';
import { KNOWN_CODES, KINDS, PHASES, initialState, reduce, checkPrice } from '../trading-post-core.mjs';
import { marketMarkup, tradingPostEntryShown } from '../adventure-ui.mjs';
import { readAccountFeatures } from '../account-client.mjs';
import { OFFLINE_ACCOUNT_STATE } from '../account-offline.mjs';
import { createProfile } from '../progression.mjs';
import { prepareDialog } from '../scene-dialogs.mjs';
import { createFakeLedger, fakeLedgerFetch, FIXED_NOW, sampleListings } from './support/trading-post-ledger.mjs';

const ACCOUNT_ID = '11111111-2222-4333-8444-555555555555';
const NO_WALLET = /\bwallet|錢包|封印|上鏈|SIWE|ERC-?721|Sepolia|0x[0-9a-f]{6}/i;
const repository = new URL('../', import.meta.url);

function snapshot({ coins = 250, listed = false } = {}) {
  const deck = ['qingxiao', 'chiling', 'shuangli', 'cangjiao', 'yaoheng', 'yanxin', 'duying', 'cuixian']
    .map((templateId, i) => ({ assetId: `ms-asset-00000${i + 1}`, templateId, printingId: null, custody: 'owned', xp: 0, level: 1 }));
  return {
    publicId: 'ms-trd-aaaaaaaaaaaa', coins, revision: 3, activeDeckAssetIds: deck.map(asset => asset.assetId),
    assets: [...deck, { assetId: 'ms-asset-000010', templateId: 'wukong', printingId: null, custody: listed ? 'listed' : 'owned', xp: 40, level: 2 }, { assetId: 'ms-asset-000011', templateId: 'nezha', printingId: null, custody: 'owned', xp: 0, level: 1 }],
    linkedWallets: ['0x1234567890abcdef1234567890abcdef12345678'],
  };
}
const daily = (claimedToday = false) => ({ claimDay: '2026-12-10', claimedToday, nextClaimAt: '2026-12-11T00:00:00.000Z', coins: 100, cardsPerClaim: 3, cardPool: [] });
const ready = (overrides = {}) => reduce(initialState(ACCOUNT_ID), { type: 'loaded', account: snapshot(overrides), overview: { listings: sampleListings() }, daily: daily(overrides.claimedToday) });
const fail = (state, kind, code = '', details = {}) => reduce(state, { type: 'write-failed', intent: { type: 'buy' }, result: { ok: false, status: 400, code, details, kind }, now: FIXED_NOW });
const markup = (state, now = FIXED_NOW) => tradingPostMarkup(state, { now });

function everyPhase() {
  const base = initialState(ACCOUNT_ID);
  const states = PHASES.map(phase => ({ ...base, phase }));
  const live = ready();
  states.push(live);
  states.push(fail(live, 'too-new', 'TRADE_ACCOUNT_TOO_NEW', { tradableAt: '2026-12-11T09:30:00.000Z' }));
  states.push(fail(live, 'region-hold', 'REGION_HOLD'));
  states.push(fail(live, 'review-sandbox', 'REVIEW_COIN_CAP_EXCEEDED'));
  states.push(fail(live, 'trading-paused', 'REVIEW_SANDBOX_UNCONFIGURED'));
  states.push(fail(live, 'claim-taken', 'DAILY_CLAIM_ALREADY_TAKEN', { nextClaimAt: '2026-12-11T00:00:00.000Z' }));
  states.push(reduce(live, { type: 'confirm', confirm: { kind: 'buy', listingId: 'ms-trade-000101' } }));
  states.push(reduce(reduce(live, { type: 'draft', assetId: 'ms-asset-000010', price: '120' }), { type: 'confirm', confirm: { kind: 'list', assetId: 'ms-asset-000010', priceCoins: 120 } }));
  states.push(reduce(live, { type: 'write-ok', intent: { type: 'claim' }, value: { coins: 100, accountCoins: 350, cards: [{ assetId: 'ms-asset-000020', templateId: 'guanyu', printingId: null, treatment: 'base' }, { assetId: 'ms-asset-000021', templateId: 'diaochan', printingId: null, treatment: 'base' }, { assetId: 'ms-asset-000022', templateId: 'nezha', printingId: null, treatment: 'base' }], nextClaimAt: '2026-12-11T00:00:00.000Z' } }));
  states.push(reduce(live, { type: 'pending', intent: { type: 'claim' } }));
  return states;
}

test('every phase and overlay: buttons and labelled inputs only, no role=alert, the countdown is a timer', () => {
  for (const state of everyPhase()) {
    const html = markup(state);
    const label = `${state.phase}${state.regionHold ? '+region' : ''}${state.tradableAt ? '+too-new' : ''}`;
    assert.doesNotMatch(html, /role="alert"|<a\s|onclick|tabindex="0"|<div[^>]*data-tp-action/, label);
    for (const [tag] of html.matchAll(/<button\b[^>]*>/g)) assert.match(tag, /type="(?:button|submit)"/, `${label}: ${tag}`);
    for (const [tag] of html.matchAll(/<input\b[^>]*>/g)) {
      const id = /id="([^"]+)"/.exec(tag)?.[1];
      if (id) assert.match(html, new RegExp(`<label for="${id}">`), `${label}: #${id} has a label`);
      else assert.match(tag, /type="radio"/, `${label}: ${tag}`);
    }
    assert.match(html, /<h2 tabindex="-1" data-tp-focus="heading">萬象集市<\/h2>/, label);
  }
  const closed = markup({ ...initialState(), phase: 'closed' });
  assert.match(closed, /萬象集市尚未開放。你的旅程不受影響。/);
  assert.doesNotMatch(closed, /error|錯誤|data-tp-action="retry"/i, 'calm: no error styling, no retry');
  assert.match(markup({ ...initialState(), phase: 'signed-out' }), /data-action="account-open"[^>]*>前往旅程閣登入</);
  assert.match(markup({ ...initialState(), phase: 'unavailable' }), /暫時連不上萬象集市[\s\S]*data-tp-action="retry"/);
  assert.match(markup({ ...initialState(), phase: 'needs-starter' }), /領取 8 張起始戰卡（出戰牌組，不可交易）[\s\S]*data-tp-action="starter"/);
  assert.match(markup({ ...initialState(), phase: 'invite-only' }), /受邀旅人/);

  const tooNew = fail(ready(), 'too-new', 'TRADE_ACCOUNT_TOO_NEW', { tradableAt: '2026-12-11T09:30:00.000Z' });
  const html = markup(tooNew);
  assert.match(html, /<p class="tp-countdown" role="timer" aria-live="off" data-tp-countdown>還需 21 小時 30 分 · 可於 [^<]+ 開始交易<\/p>/);
  assert.match(html, /data-tp-action="buy"[^>]*disabled/);
  assert.match(html, /集市行囊未滿 24 小時/);
  assert.doesNotMatch(html, /data-tp-action="claim"[^>]*disabled/, 'the claim is not age-gated');
  assert.doesNotMatch(markup(tooNew, Date.parse('2026-12-11T09:31:00Z')), /role="timer"/, 'the countdown ends at tradableAt');

  const region = markup(fail(ready({ listed: true }), 'region-hold', 'REGION_HOLD'));
  assert.match(region, /歐盟及歐洲經濟區/);
  assert.match(region, /data-tp-action="claim"[^>]*disabled/);
  assert.match(region, /data-tp-submit disabled/);
  assert.doesNotMatch(markup(fail(ready(), 'review-sandbox', 'REVIEW_COIN_CAP_EXCEEDED')), /尚未開放/);
  assert.match(markup(fail(ready(), 'trading-paused', 'REVIEW_SANDBOX_UNCONFIGURED')), /交易暫停中/);
});

test('ready: coins, the daily offer from server values, the stalls with fee and net, the inline confirmations', () => {
  const state = ready();
  const html = markup(state);
  for (const id of ['status', 'daily', 'stalls', 'mine', 'sell']) assert.match(html, new RegExp(`data-viewport-module="${id}"`));
  assert.match(html, /集市金幣<\/span><strong>250<\/strong>/);
  assert.match(html, /離線旅程的金幣與戰卡永不轉入/);
  assert.match(html, /今日可領 100 集市金幣＋3 張戰卡（不同角色）/);
  assert.match(html, /契稅 3（燒毀）· 賣家實得 57/);
  assert.match(html, /aria-label="購入[^"]+，60 集市金幣"/);
  assert.match(html, /出戰牌組，不可交易/);
  assert.match(html, /<input id="tp-price" name="price" type="number" inputmode="numeric" min="20" max="100000" step="1"[^>]*aria-describedby="tp-price-help tp-price-fee"/);
  assert.match(html, /20 至 100,000 之間的整數 · 上架 3 日/);
  const confirmBuy = markup(reduce(state, { type: 'confirm', confirm: { kind: 'buy', listingId: 'ms-trade-000101' } }));
  assert.match(confirmBuy, /確認以 60 集市金幣購入？購入後 24 小時內不可再上架。[\s\S]*data-tp-action="buy-confirm"[\s\S]*data-tp-action="confirm-cancel"/);
  const listing = reduce(reduce(state, { type: 'draft', assetId: 'ms-asset-000010', price: '120' }), { type: 'confirm', confirm: { kind: 'list', assetId: 'ms-asset-000010', priceCoins: 120 } });
  assert.match(markup(listing), /確認以 120 集市金幣上架？契稅 6 會燒毀，實得 114；上架 3 日，期間可撤回。/);
  assert.equal(feeText(checkPrice('120')), '5% 契稅 6 會燒毀 · 實得 114');
  assert.equal(feeText(checkPrice('19')), '最低售價為 20 集市金幣。');
  assert.equal(feeText(checkPrice('100001')), '最高售價為 100,000 集市金幣。');
  assert.equal(feeText(checkPrice('20.5')), '售價須為整數。');
  const claimed = everyPhase().find(item => item.lastReceipt?.type === 'claim');
  const receipt = markup(claimed);
  assert.match(receipt, /data-tp-focus="receipt"[\s\S]*\+100 集市金幣/);
  assert.equal((receipt.match(/class="tp-tile/g) || []).length >= 3, true);
  assert.match(receipt, /下次可領 [^<]+（UTC 00:00）/);
  assert.match(receipt, /data-tp-action="claim" disabled>今日已領取/);
  const busy = markup(reduce(state, { type: 'pending', intent: { type: 'claim' } }));
  assert.match(busy, /正在領取…/);
  assert.match(busy, /role="status" aria-live="polite" tabindex="-1" data-tp-focus="status">處理中…/);
});

const catalogText = () => Object.entries(TRADING_POST_CATALOG).map(([key, tuple]) => [key, typeof tuple[0] === 'function' ? tuple[0]('名', 2, 3, 4) : tuple[0]]);
const statusTab = html => /<section class="tp-module" data-viewport-module="status"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
const RULE = '集市行囊開設滿 24 小時後，才可上架與購入。';

test('狀態 states the 24 h rule and never promises that trading is open; the starter copy says it before the first try', () => {
  // No read tells the screen whether an account may trade yet (Decision 3 (b), Decision 10 (a)).
  for (const [key, value] of catalogText()) assert.doesNotMatch(value, /一切就緒|可以交易/, key);
  const fresh = statusTab(markup(ready()));
  assert.ok(fresh.includes(`<p class="tp-small">${RULE}</p>`), 'a fresh 集市行囊 reads the rule');
  assert.doesNotMatch(fresh, /role="timer"/);
  const tooNew = fail(ready(), 'too-new', 'TRADE_ACCOUNT_TOO_NEW', { tradableAt: '2026-12-11T09:30:00.000Z' });
  const waiting = statusTab(markup(tooNew));
  assert.match(waiting, /<h4>集市行囊新開，交易等候中<\/h4>[\s\S]*還需 21 小時 30 分[\s\S]*集市行囊開設滿 24 小時後才可上架或購入；每日領取不受影響。/);
  assert.ok(!waiting.includes(RULE), 'the countdown carries the rule; it is not said twice');
  assert.ok(statusTab(markup(tooNew, Date.parse('2026-12-11T09:31:00Z'))).includes(RULE), 'the rule returns once the wait is over');
  const region = statusTab(markup(fail(ready(), 'region-hold', 'REGION_HOLD')));
  assert.match(region, /歐盟及歐洲經濟區[\s\S]*集市行囊開設滿 24 小時後，才可上架與購入。/);
  const starter = markup({ ...initialState(), phase: 'needs-starter' });
  assert.match(starter, /<p>開設集市行囊：領取 8 張起始戰卡（出戰牌組，不可交易）。開設滿 24 小時後才可上架與購入。<\/p>[\s\S]*data-tp-action="starter"/);
});

test('行囊 alone is the offline journey\'s collection: every 萬象集市 string says 集市行囊', () => {
  for (const [key, value] of catalogText()) assert.doesNotMatch(value, /(?<!集市)行囊/, key);
  const liveLine = html => /data-tp-focus="status">([^<]*)<\/p>/.exec(html)?.[1];
  const bought = reduce(ready(), { type: 'write-ok', intent: { type: 'buy', listingId: 'ms-trade-000101' }, value: { priceCoins: 60 } });
  assert.match(liveLine(markup(bought)), /^已購入.+，付出 60 集市金幣。戰卡已放入集市行囊。$/);
  const cancelled = reduce(ready(), { type: 'write-ok', intent: { type: 'cancel', listingId: 'ms-trade-000101' }, value: {} });
  assert.match(liveLine(markup(cancelled)), /^已撤回.+的攤位，戰卡回到集市行囊。$/);
  assert.equal(messageFor({ kind: 'rejected', code: 'ASSET_NOT_OWNED' }), '這張戰卡不在你的集市行囊。');
  assert.equal(liveLine(markup(fail(ready(), 'rejected', 'ASSET_NOT_OWNED'))), '這張戰卡不在你的集市行囊。');
});

test('every code classify() names, and every kind, has zh-Hant text; every tp.* entry is non-empty', () => {
  for (const code of KNOWN_CODES) assert.ok(Object.hasOwn(TRADING_POST_CATALOG, `tp.err.${code}`), code);
  for (const kind of KINDS) assert.ok(Object.hasOwn(TRADING_POST_CATALOG, `tp.kind.${kind}`), kind);
  for (const [key, tuple] of Object.entries(TRADING_POST_CATALOG)) {
    assert.ok(key.startsWith('tp.'), key);
    const value = typeof tuple[0] === 'function' ? tuple[0](1, 2, 3, 4) : tuple[0];
    assert.equal(typeof value, 'string', key);
    assert.ok(value.trim().length > 0, key);
    assert.deepEqual((value.match(/[A-Za-z]{2,}/g) ?? []).filter(word => !['ONLINE', 'UTC', 'Lv'].includes(word)), [], `${key} is zh-Hant`);
  }
  assert.equal(messageFor({ kind: 'rejected', code: 'INSUFFICIENT_COINS' }), '集市金幣不足。');
  assert.equal(messageFor({ kind: 'rejected', code: 'SOMETHING_NEW' }), '未能完成這個操作。');
  assert.equal(messageFor({ kind: 'unavailable', code: '' }), TRADING_POST_CATALOG['tp.kind.unavailable'][0]);
  // Server messages never reach the screen.
  const shown = markup(fail(ready(), 'rejected', 'LISTING_NOT_OPEN'));
  assert.match(shown, /這個攤位已經收起。/);
  assert.doesNotMatch(shown, /Listing is not open/);
});

test('no wallet or seal vocabulary anywhere, even with linked addresses in the snapshot', () => {
  for (const state of everyPhase()) assert.doesNotMatch(markup(state), NO_WALLET, state.phase);
  for (const file of ['trading-post-core.mjs', 'trading-post-ui.mjs', 'trading-post.css']) {
    const text = readFileSync(new URL(file, repository), 'utf8');
    assert.doesNotMatch(text, /\bwallet|\bseal\b|\/seal|錢包|封印|上鏈|SIWE|ERC-?721|Sepolia|linkedWallets/i, file);
  }
});

test('LG11: a handle outside the presets reads 旅人 and an unknown note is left out; an unknown card gets a plain tile', () => {
  const html = markup(ready());
  assert.match(html, /霧隱行者 · <span class="tp-note">誠意平換<\/span>/);
  assert.doesNotMatch(html, /evil\.example|free coins|dm-me/);
  assert.match(html, /<p class="tp-seller">旅人<\/p>/);
  assert.match(html, /雲闕藏家/);
  const unknown = tileMarkup({ templateId: 'not-a-real-card', printingId: 'nope', level: 3 });
  assert.match(unknown, /class="tp-tile is-unknown" role="img" aria-label="未收錄的戰卡，Lv\.3"/);
  const known = tileMarkup({ templateId: 'wukong', printingId: 'not-a-print', level: 2 });
  assert.match(known, /role="img" aria-label="[^"，]+，[^"]+，Lv\.2"/, 'an unknown printing falls back to the default face');
  assert.match(known, /style="background-image/);
});

test('市集 draws the 萬象集市 entry only when asked to, as the last 商旅 item', () => {
  const profile = createProfile({ now: '2026-12-10T12:00:00Z' });
  const cardMarkup = card => `<div class="card" data-card-id="${card.id}"></div>`;
  const off = marketMarkup(profile, cardMarkup);
  const on = marketMarkup(profile, cardMarkup, 'wx01', { tradingPost: true });
  assert.doesNotMatch(off, /trading-post-open|萬象集市/);
  assert.match(on, /<div class="market-item market-tradingpost-item" data-viewport-id="trading-post">[\s\S]*?<button type="button" class="market-buy" data-action="trading-post-open" aria-label="進入萬象集市：與其他旅人交易，帳戶內另計">/);
  assert.match(on, /data-viewport-id="trading-post">[\s\S]*?<\/div><\/div><p class="market-note">/, 'the last item of the paged 商旅 stock');
  assert.equal((on.match(/data-viewport-module=/g) || []).length, (off.match(/data-viewport-module=/g) || []).length, 'no eighth tab');
});

test('萬象集市 is hidden until GET account says the Trading Post is open (owner, 2026-12-10)', () => {
  const profile = createProfile({ now: '2026-12-10T12:00:00Z' });
  const cardMarkup = card => `<div class="card" data-card-id="${card.id}"></div>`;
  const state = (accountFeatures, account = null) => ({ ...OFFLINE_ACCOUNT_STATE, initialized: accountFeatures !== undefined, account, accountFeatures });
  const shown = [];
  const cases = [
    ['not looked up yet', state(undefined), false],
    ['an older Worker: no accountFeatures', { ...OFFLINE_ACCOUNT_STATE, initialized: true, accountFeatures: readAccountFeatures({ authenticated: false }) }, false],
    ['a Worker that sends no tradingPost', state(readAccountFeatures({ accountFeatures: { deletion: true, sessions: true, export: true, shelf: true } })), false],
    ['production today: tradingPost false', state(readAccountFeatures({ accountFeatures: { deletion: false, sessions: false, export: false, shelf: false, tradingPost: false } })), false],
    ['tradingPost "true" (not exactly true)', state({ tradingPost: 'true' }), false],
    ['open, signed out', state(readAccountFeatures({ accountFeatures: { tradingPost: true } })), true],
    ['open, signed in', state(readAccountFeatures({ accountFeatures: { tradingPost: true } }), { id: ACCOUNT_ID, email: 'player@example.invalid' }), true],
  ];
  for (const [label, accountState, expected] of cases) {
    assert.equal(tradingPostEntryShown(true, accountState), expected, label);
    const html = marketMarkup(profile, cardMarkup, 'wx01', { tradingPost: tradingPostEntryShown(true, accountState) });
    assert.equal(/data-action="trading-post-open"|萬象集市/.test(html), expected, `${label}: the 市集 markup`);
    if (expected) shown.push(label);
  }
  assert.deepEqual(shown, ['open, signed out', 'open, signed in'], 'signed-out players see it too, so they are invited to sign in');
  // A build that does not ship the screen never shows it, whatever the server says; nor does the offline controller.
  assert.equal(tradingPostEntryShown(false, state({ tradingPost: true })), false);
  assert.equal(tradingPostEntryShown(true, OFFLINE_ACCOUNT_STATE), false);
  assert.equal(tradingPostEntryShown(true, null), false);
});

test('app.mjs gates the entry and the opener on accountFeatures.tradingPost, and 市集 looks it up once', () => {
  const app = readFileSync(new URL('app.mjs', repository), 'utf8');
  assert.match(app, /^function tradingPostShown\(\)\{return tradingPostEntryShown\(!NATIVE_SHELL&&Boolean\(loadTradingPost\),account\.getState\(\)\);\}$/m);
  assert.match(app, /market:\(\)=>marketMarkup\(profile,cardMarkup,selectedPack,\{tradingPost:tradingPostShown\(\)\}\)/, '市集 draws the entry only when it is shown');
  const opener = app.slice(app.indexOf('function openTradingPost() {'), app.indexOf('// The store app\'s launch.'));
  assert.match(opener, /^function openTradingPost\(\) \{\n  if\(!tradingPostShown\(\)\)return;\n/, 'openTradingPost refuses while the Trading Post is closed');
  const ask = app.slice(app.indexOf('function askTradingPost(){'), app.indexOf('function openTradingPost() {'));
  assert.match(ask, /if\(tradingPostAsked\|\|NATIVE_SHELL\|\|!loadTradingPost\)return;/, 'no lookup where the build ships no screen');
  assert.match(ask, /if\(known\.initialized\|\|known\.busy\)return;\n  tradingPostAsked=true;account\.init\(\);/, 'once a page, and only while the account is not known');
  assert.match(app, /  if\(screen==='account'\) account\.init\(\);\n  else if\(screen==='market'\) askTradingPost\(\);\n\}/, '市集 asks on arrival');
  assert.match(app, /if \(screen === 'market' && Boolean\(app\.querySelector\('main \[data-action="trading-post-open"\]'\)\) !== tradingPostShown\(\)\) render\(\);/, '市集 redraws when the answer changes the entry');
  // The lazy loader stays exactly as the native build's edit expects it, once.
  assert.equal(app.split("()=>import('./trading-post-ui.mjs')").length - 1, 1);
});

test('the screen modules import only i18n, engine, card presentation and each other', () => {
  const allowed = new Set(['./i18n.mjs', './engine.mjs', './card-presentation.mjs', './trading-post-core.mjs']);
  for (const file of ['trading-post-core.mjs', 'trading-post-ui.mjs']) {
    const text = readFileSync(new URL(file, repository), 'utf8');
    const imports = [...text.matchAll(/\bimport\s*(?:[^'";]*?\bfrom\s*)?\(?\s*['"]([^'"]+)['"]/g)].map(match => match[1]);
    for (const name of imports) assert.ok(allowed.has(name), `${file} imports ${name}`);
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /market-core|market-tab-adapter|progression\.mjs|profile-store|local-commands|cloud-save|localStorage|indexedDB/, file);
  }
  assert.match(readFileSync(new URL('trading-post-core.mjs', repository), 'utf8'), /^\/\*\*[\s\S]*?\*\/\n\nexport const MIN_PRICE/m, 'the core imports nothing');
});

test('prepareDialog leaves a .trading-post-surface dialog as it is', () => {
  const touched = [];
  const dialog = new Proxy({}, { get: (_, key) => key === 'querySelector' ? selector => (selector.includes('.trading-post-surface') ? {} : null) : (touched.push(key), () => {}) });
  prepareDialog(dialog, { kind: 'trading-post' });
  assert.deepEqual(touched, []);
});

// ---- The controller, on a minimal fake DOM -------------------------------------------------

function fakeDom() {
  const head = { nodes: [], append(node) { this.nodes.push(node); } };
  const doc = {
    hidden: false, activeElement: null, body: {}, head, listeners: new Map(),
    querySelector: selector => (selector === 'link[data-trading-post-css]' ? head.nodes.find(node => node.attrs['data-trading-post-css'] !== undefined) ?? null : null),
    createElement: tag => ({ tag, attrs: {}, setAttribute(key, value) { this.attrs[key] = value; } }),
    getElementById: () => null,
    addEventListener(type, fn) { this.listeners.set(type, fn); },
    removeEventListener(type) { this.listeners.delete(type); },
  };
  const root = {
    isConnected: true, html: '', attrs: { 'data-viewport-surface': 'trading-post' }, listeners: new Map(), ownerDocument: doc,
    set innerHTML(value) { this.html = value; }, get innerHTML() { return this.html; },
    setAttribute(key, value) { this.attrs[key] = String(value); }, getAttribute(key) { return this.attrs[key] ?? null; },
    contains: node => node?.inRoot === true, querySelector: () => null, querySelectorAll: () => [],
    addEventListener(type, fn) { this.listeners.set(type, fn); }, removeEventListener(type) { this.listeners.delete(type); },
  };
  const press = (action, id) => root.listeners.get('click')?.({ target: { closest: () => ({ inRoot: true, disabled: false, dataset: { tpAction: action, ...(id ? { tpId: id } : {}) } }) } });
  const input = (id, value) => root.listeners.get('input')?.({ target: { id, value } });
  const choose = value => root.listeners.get('change')?.({ target: { name: 'tp-asset', value } });
  const submit = () => root.listeners.get('submit')?.({ target: { matches: selector => selector === '[data-tp-form="sell"]' }, preventDefault() {} });
  return { doc, root, press, input, choose, submit };
}
function fakeTimers() {
  let id = 0;
  const pending = new Map();
  return { setTimeout: (fn, ms) => { id += 1; pending.set(id, { fn, ms }); return id; }, clearTimeout: handle => pending.delete(handle), pending };
}
function fakeAccount(fetchImpl, { signedIn = true, id = ACCOUNT_ID } = {}) {
  let session = signedIn ? { id, email: 'traveller@example.invalid' } : null;
  let state = { initialized: false, busy: null, account: null };
  const log = [];
  return {
    log,
    getState: () => ({ ...state, account: state.account && { ...state.account } }),
    async init() { log.push('init'); state = { initialized: true, busy: null, account: session }; return true; },
    invalidateSession() { log.push('invalidate'); state = { initialized: false, busy: null, account: null }; },
    getTransport: () => Object.freeze({ fetchImpl, withSessionLock: operation => operation(), platform: 'web' }),
    endSession() { session = null; },
  };
}
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise(resolve => setImmediate(resolve)); };
let keys = 0;
function mount(ledger, { signedIn = true, fetchImpl = fakeLedgerFetch(ledger), id = ACCOUNT_ID, now = () => FIXED_NOW, learned } = {}) {
  const dom = fakeDom(), timers = fakeTimers(), account = fakeAccount(fetchImpl, { signedIn, id }), announced = [];
  let relayouts = 0;
  const handle = mountTradingPost(dom.root, { account, announce: message => announced.push(message), relayout: () => { relayouts += 1; }, now, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, random: () => 0.5, document: dom.doc, newKey: () => `tp-ui-${++keys}`, ...(learned ? { learned } : {}) });
  return { ...dom, timers, account, announced, handle, relayouts: () => relayouts };
}

test('signed out: the 旅程閣 prompt and not one ledger request', async () => {
  const ledger = createFakeLedger({ starter: true });
  const view = mount(ledger, { signedIn: false });
  await settle();
  assert.equal(view.handle.getState().phase, 'signed-out');
  assert.match(view.root.html, /data-action="account-open"/);
  assert.equal(ledger.calls.length, 0);
  assert.ok(view.announced.includes('登入後即可使用萬象集市'));
  assert.equal(view.doc.head.nodes.length, 1, 'the stylesheet is added once');
  assert.equal(view.doc.head.nodes[0].href, './trading-post.css');
  view.handle.stop();
});

test('closed (production today: the account Worker answers 404 not_found): a calm panel, no polling', async () => {
  const ledger = createFakeLedger({ open: false, closedAnswer: { status: 404, body: { error: { code: 'not_found', message: 'This account endpoint does not exist.' } } } });
  const view = mount(ledger);
  await settle();
  assert.equal(view.handle.getState().phase, 'closed');
  assert.match(view.root.html, /萬象集市尚未開放/);
  assert.doesNotMatch(view.root.html, /role="alert"/);
  assert.deepEqual(ledger.calls.map(call => call.path), ['/api/v1/ledger/account']);
  assert.equal(view.timers.pending.size, 0, 'nothing scheduled');
});

test('starter, claim, list, cancel and buy through the controller, each with its own key and receipt', async () => {
  const ledger = createFakeLedger({ coins: 200 });
  const view = mount(ledger);
  await settle();
  assert.equal(view.handle.getState().phase, 'needs-starter');
  view.press('starter');
  await settle();
  assert.equal(view.handle.getState().phase, 'ready');
  assert.ok(view.relayouts() > 0, 'each paint relays out the dialog');
  view.press('claim');
  await settle();
  assert.equal(view.handle.getState().lastReceipt.type, 'claim');
  assert.match(view.root.html, /\+100 集市金幣/);
  const card = view.handle.getState().snapshot.assets.find(asset => asset.custody === 'owned' && !view.handle.getState().snapshot.activeDeckAssetIds.includes(asset.assetId));
  view.choose(card.assetId);
  view.input('tp-price', '150');
  view.submit();
  assert.deepEqual(view.handle.getState().confirm, { kind: 'list', assetId: card.assetId, priceCoins: 150 });
  view.press('list-confirm');
  await settle();
  assert.equal(view.handle.getState().lastReceipt.type, 'list');
  const mine = view.handle.getState().listings.find(listing => listing.assetId === card.assetId);
  assert.ok(mine, 'the refreshed overview shows the new stall');
  view.press('cancel', mine.listingId);
  await settle();
  assert.equal(view.handle.getState().lastReceipt.type, 'cancel');
  view.press('buy', 'ms-trade-000101');
  assert.equal(view.handle.getState().confirm.kind, 'buy');
  view.press('buy-confirm');
  await settle();
  assert.equal(view.handle.getState().lastReceipt.type, 'buy');
  const writes = ledger.calls.filter(call => call.method !== 'GET');
  assert.deepEqual(writes.map(call => `${call.method} ${call.path}`), [
    'POST /api/v1/ledger/starter', 'POST /api/v1/ledger/daily-claim', 'POST /api/v1/ledger/market/listings',
    `DELETE /api/v1/ledger/market/listings/${mine.listingId}`, 'POST /api/v1/ledger/market/listings/ms-trade-000101/buy',
  ]);
  assert.equal(new Set(writes.map(call => call.headers['idempotency-key'])).size, writes.length, 'one key per intent');
  assert.ok(ledger.calls.every(call => !/wallet|\/seal/.test(call.path)));
  view.handle.stop();
});

test('a learned 24 h wait and EU/EEA hold survive closing and reopening the dialog, for that account only', async () => {
  const learned = new Map();
  const tradableAt = new Date(FIXED_NOW + (21 * 60 + 30) * 60_000).toISOString();
  const ledger = createFakeLedger({ starter: true, coins: 500, tradableAt });
  const writes = () => ledger.calls.filter(call => call.method !== 'GET').length;
  const first = mount(ledger, { learned });
  await settle();
  assert.equal(first.handle.getState().phase, 'ready');
  assert.ok(statusTab(first.root.html).includes(RULE), 'before any refusal 狀態 states the rule');
  first.press('buy', 'ms-trade-000101');
  first.press('buy-confirm');
  await settle();
  assert.equal(first.handle.getState().tradableAt, tradableAt);
  assert.match(first.root.html, /role="timer"[^>]*>還需 21 小時 30 分/);
  first.root.isConnected = false;
  first.handle.stop();

  const reopened = mount(ledger, { learned });
  const before = writes();
  await settle();
  assert.equal(reopened.handle.getState().phase, 'ready');
  assert.equal(reopened.handle.getState().tradableAt, tradableAt);
  assert.match(reopened.root.html, /role="timer"[^>]*>還需 21 小時 30 分/, 'the reopened dialog keeps the countdown');
  assert.match(reopened.root.html, /data-tp-action="buy"[^>]*disabled/);
  assert.equal(writes(), before, 'without another refused write');
  reopened.root.isConnected = false;
  reopened.handle.stop();

  const other = mount(ledger, { learned, id: '99999999-2222-4333-8444-555555555555' });
  await settle();
  assert.equal(other.handle.getState().tradableAt, null, 'another account on this page learns nothing from it');
  assert.doesNotMatch(other.root.html, /role="timer"/);
  other.root.isConnected = false;
  other.handle.stop();

  const later = mount(ledger, { learned, now: () => Date.parse(tradableAt) + 1 });
  await settle();
  assert.equal(later.handle.getState().tradableAt, null, 'a passed wait is dropped');
  assert.equal(learned.has(ACCOUNT_ID), false);
  later.root.isConnected = false;
  later.handle.stop();

  ledger.config.region = true;
  const eu = mount(ledger, { learned });
  await settle();
  eu.press('claim');
  await settle();
  assert.equal(eu.handle.getState().regionHold, true);
  eu.root.isConnected = false;
  eu.handle.stop();
  const euAgain = mount(ledger, { learned });
  await settle();
  assert.equal(euAgain.handle.getState().regionHold, true, 'the EU/EEA hold is kept too');
  assert.match(statusTab(euAgain.root.html), /歐盟及歐洲經濟區/);
  assert.match(euAgain.root.html, /data-tp-action="claim"[^>]*disabled/);
  euAgain.root.isConnected = false;
  euAgain.handle.stop();
});

test('without a test map, every mount on the page shares what was learned', async () => {
  const id = '77777777-2222-4333-8444-555555555555';
  const tradableAt = new Date(FIXED_NOW + 90 * 60_000).toISOString();
  const ledger = createFakeLedger({ starter: true, coins: 500, tradableAt });
  const first = mount(ledger, { id });
  await settle();
  first.press('buy', 'ms-trade-000101');
  first.press('buy-confirm');
  await settle();
  first.root.isConnected = false;
  first.handle.stop();
  const again = mount(ledger, { id });
  await settle();
  assert.match(again.root.html, /role="timer"[^>]*>還需 1 小時 30 分/);
  again.root.isConnected = false;
  again.handle.stop();
});

test('a 401 re-reads the session once, as the BroadcastChannel handler does; then shows signed out', async () => {
  const ledger = createFakeLedger({ starter: true });
  const inner = fakeLedgerFetch(ledger);
  const fetchImpl = async (url, init) => (String(url).includes('/ledger/') ? new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Verified session sign-in is required.' } }), { status: 401, headers: { 'Content-Type': 'application/json' } }) : inner(url, init));
  const view = mount(ledger, { fetchImpl });
  await settle();
  assert.deepEqual(view.account.log, ['init', 'invalidate', 'init']);
  assert.equal(view.handle.getState().phase, 'signed-out');
  view.handle.stop();
});

test('polling: probes the events route, falls back to 30–60 s overview refreshes, and stops once the dialog closes', async () => {
  const ledger = createFakeLedger({ starter: true });
  const view = mount(ledger);
  await settle();
  assert.equal(view.handle.getState().phase, 'ready');
  const events = ledger.calls.filter(call => call.path.startsWith('/api/v1/ledger/market/events'));
  assert.deepEqual(events.map(call => call.path), ['/api/v1/ledger/market/events'], 'one probe, no cursor');
  const poll = [...view.timers.pending.entries()].find(([, entry]) => entry.ms === 45_000);
  assert.ok(poll, 'the fallback refresh is scheduled with the injected jitter');
  const before = ledger.calls.length;
  view.timers.pending.delete(poll[0]);
  await poll[1].fn();
  await settle();
  assert.deepEqual(ledger.calls.slice(before).map(call => call.path).sort(), ['/api/v1/ledger/account', '/api/v1/ledger/market/overview']);
  view.root.isConnected = false;
  const next = [...view.timers.pending.entries()].find(([, entry]) => entry.ms === 45_000);
  const count = ledger.calls.length;
  view.timers.pending.delete(next[0]);
  await next[1].fn();
  await settle();
  assert.equal(ledger.calls.length, count, 'no ledger request after the dialog closes');
  assert.equal(view.timers.pending.size, 0);
  assert.equal(view.doc.listeners.has('visibilitychange'), false, 'listeners are removed');
});
