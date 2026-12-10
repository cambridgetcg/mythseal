/** 萬象集市 · the T0 Trading Post screen (docs/TRADING-POST-SCREEN.md). Loaded only when a player
 * opens it from 市集 (app.mjs openTradingPost), so nothing here is in the first visit. Markup is
 * pure; mountTradingPost is the controller. Its requests go through the account client's own
 * transport (account.getTransport()), and it reads nothing from the local journey or saves. */
import { registerCatalog, t, formatNumber, formatDate } from './i18n.mjs';
import { getCard } from './engine.mjs';
import { cardPresentation } from './card-presentation.mjs';
import {
  CLOSED_CODES, KINDS, PANEL_KINDS, PRESET_TRADE_NOTES, MIN_PRICE, MAX_PRICE, LISTING_HOURS,
  createTradingPostClient, createIntentKeys, createPollPlan, initialState, reduce,
  isMine, myListings, listedElsewhere, deckAssets, listableAssets, tradeBlock, buyState, sellState, claimView, countdown,
} from './trading-post-core.mjs';

const ZH = 'zh-Hant';
const num = value => formatNumber(value, ZH);
const when = iso => {
  try { return formatDate(iso, ZH, { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  catch { return ''; }
};
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CLOSED_TEXT = '萬象集市尚未開放。你的旅程不受影響。';
const SIGNED_OUT_TEXT = '登入已失效，請到旅程閣重新登入。你的旅程不受影響。';
const UNAVAILABLE_TEXT = '暫時連不上萬象集市，請稍後再試。你的戰卡與集市金幣不受影響。';
const REQUEST_TEXT = '這次要求未能送出，請再試一次。';
const REGION_TEXT = '萬象集市在歐盟及歐洲經濟區暫停交易與每日領取。你的戰卡與集市金幣安全無恙，瀏覽與撤回攤位照常開放。';
const REVIEW_TEXT = '此帳戶在審核示範模式：只可與指定的示範旅人交易，每筆金額有上限。';
const PAUSED_TEXT = '交易暫停中。瀏覽與撤回攤位照常開放，請稍後再試。';

/** zh-Hant only (store builds are zh-Hant only; t() falls back to column 0 for every locale). */
export const TRADING_POST_CATALOG = Object.freeze({
  'tp.title': ['萬象集市'],
  'tp.eyebrow': ['ONLINE · 帳戶'],
  'tp.loading': ['正在開啟萬象集市…'],
  'tp.closed': [CLOSED_TEXT],
  'tp.invite': ['萬象集市目前只向受邀旅人開放。你的旅程不受影響。'],
  'tp.signedOut': ['登入後即可使用萬象集市'],
  'tp.signedOut.note': ['萬象集市的戰卡與集市金幣存於帳戶之中，與此裝置的旅程分開。'],
  'tp.signedOut.button': ['前往旅程閣登入'],
  'tp.unavailable': ['暫時連不上萬象集市'],
  'tp.unavailable.note': ['你的旅程不受影響，稍後再試即可。'],
  'tp.retry': ['再試一次'],
  'tp.accountChanged': ['登入帳戶已改變。請重新讀取萬象集市。'],
  'tp.starter.copy': ['開設集市行囊：領取 8 張起始戰卡（出戰牌組，不可交易）。開設滿 24 小時後才可上架與購入。'],
  'tp.starter.button': ['開設集市行囊'],
  'tp.starter.busy': ['正在開設…'],
  'tp.starter.done': ['集市行囊已開設。'],
  'tp.inventory.note': ['集市金幣與戰卡存於帳戶，與旅程中的金幣分開計算；離線旅程的金幣與戰卡永不轉入。'],
  'tp.announce.ready': ['萬象集市已開啟。'],
  'tp.busy': ['處理中…'],
  'tp.tab.status': ['狀態'],
  'tp.tab.daily': ['每日'],
  'tp.tab.stalls': ['攤位'],
  'tp.tab.mine': ['我的'],
  'tp.tab.sell': ['上架'],
  'tp.coins.label': ['集市金幣'],
  'tp.coins.note': ['集市金幣與旅程中的金幣分開計算，離線旅程的金幣與戰卡永不轉入。'],
  'tp.status.title': ['帳戶狀態'],
  'tp.status.rule': ['集市行囊開設滿 24 小時後，才可上架與購入。'],
  'tp.tooNew.title': ['集市行囊新開，交易等候中'],
  'tp.tooNew.countdown': [(h, m, at) => `還需 ${h} 小時 ${m} 分 · 可於 ${at} 開始交易`],
  'tp.tooNew.note': ['集市行囊開設滿 24 小時後才可上架或購入；每日領取不受影響。'],
  'tp.region': [REGION_TEXT],
  'tp.review': [REVIEW_TEXT],
  'tp.paused': [PAUSED_TEXT],
  'tp.daily.title': ['每日領取'],
  'tp.daily.reset': ['UTC 00:00 更新'],
  'tp.daily.offer': [(coins, cards) => `今日可領 ${coins} 集市金幣＋${cards} 張戰卡（不同角色）`],
  'tp.daily.button': ['領取今日'],
  'tp.daily.busy': ['正在領取…'],
  'tp.daily.taken': ['今日已領取'],
  'tp.daily.next': [at => `下次可領 ${at}（UTC 00:00）`],
  'tp.daily.receipt.title': ['已收下今日的禮'],
  'tp.daily.receipt.coins': [n => `+${n} 集市金幣`],
  'tp.daily.unavailable': ['每日領取暫未開放。'],
  'tp.daily.unknown': ['暫時未能讀取每日領取，稍後再試。'],
  'tp.daily.region': ['你所在的地區暫停每日領取。'],
  'tp.stalls.title': ['旅人攤位'],
  'tp.stalls.count': [(n, capped) => (capped ? `${n} 個攤位 · 只列最新 50 個` : `${n} 個攤位`)],
  'tp.stalls.empty': ['此刻沒有攤位。稍後再來看看。'],
  'tp.stalls.traveller': ['旅人'],
  'tp.stalls.mine': ['你的攤位'],
  'tp.price': [n => `${n} 集市金幣`],
  'tp.fee.line': [(fee, net) => `契稅 ${fee}（燒毀）· 賣家實得 ${net}`],
  'tp.expires': [at => `到期 ${at}`],
  'tp.buy.button': ['購入'],
  'tp.buy.label': [(name, price) => `購入${name}，${price} 集市金幣`],
  'tp.buy.confirm': [n => `確認以 ${n} 集市金幣購入？購入後 24 小時內不可再上架。`],
  'tp.buy.blocked.coins': ['集市金幣不足'],
  'tp.buy.blocked.too-new': ['集市行囊未滿 24 小時'],
  'tp.buy.blocked.region': ['此地區暫停交易'],
  'tp.buy.blocked.paused': ['交易暫停中'],
  'tp.buy.blocked.busy': ['處理中…'],
  'tp.buy.receipt': [(name, n) => `已購入${name}，付出 ${n} 集市金幣。戰卡已放入集市行囊。`],
  'tp.confirm.yes': ['確認'],
  'tp.confirm.no': ['取消'],
  'tp.mine.deck.title': ['出戰牌組'],
  'tp.mine.deck.note': ['出戰牌組，不可交易'],
  'tp.mine.listable.title': ['可上架的戰卡'],
  'tp.mine.listable.empty': ['暫時沒有可上架的戰卡。每日領取的戰卡可以上架。'],
  'tp.mine.listings.title': ['我的攤位'],
  'tp.mine.listings.empty': ['你還沒有攤位。'],
  'tp.mine.cancel': ['撤回攤位'],
  'tp.mine.cancel.label': [name => `撤回${name}的攤位`],
  'tp.mine.elsewhere': ['攤位中'],
  'tp.cancel.receipt': [name => `已撤回${name}的攤位，戰卡回到集市行囊。`],
  'tp.sell.title': ['上架一張戰卡'],
  'tp.sell.pick': ['選一張可上架的戰卡'],
  'tp.sell.price.label': ['售價（集市金幣）'],
  'tp.sell.price.help': [(min, max, days) => `${min} 至 ${max} 之間的整數 · 上架 ${days} 日`],
  'tp.sell.fee': [(fee, net) => `5% 契稅 ${fee} 會燒毀 · 實得 ${net}`],
  'tp.sell.submit': ['上架…'],
  'tp.sell.confirm': [(price, fee, net, days) => `確認以 ${price} 集市金幣上架？契稅 ${fee} 會燒毀，實得 ${net}；上架 ${days} 日，期間可撤回。`],
  'tp.sell.confirm.yes': ['確認上架'],
  'tp.sell.reason.empty': ['輸入售價後，這裡會顯示契稅與實得。'],
  'tp.sell.reason.integer': ['售價須為整數。'],
  'tp.sell.reason.low': [min => `最低售價為 ${min} 集市金幣。`],
  'tp.sell.reason.high': [max => `最高售價為 ${max} 集市金幣。`],
  'tp.sell.none': ['暫時沒有可上架的戰卡。'],
  'tp.sell.receipt': [(name, price, at) => `${name}已上架，售價 ${price} 集市金幣${at ? `，${at} 到期` : ''}。`],
  'tp.tile.label': [(name, label, level) => `${name}${label ? `，${label}` : ''}，Lv.${level}`],
  'tp.tile.unknown': ['未收錄的戰卡'],
  'tp.kind.closed': [CLOSED_TEXT],
  'tp.kind.invite-only': ['萬象集市目前只向受邀旅人開放。'],
  'tp.kind.signed-out': [SIGNED_OUT_TEXT],
  'tp.kind.account-changed': ['登入帳戶已改變。請重新讀取萬象集市。'],
  'tp.kind.needs-starter': ['請先開設集市行囊。'],
  'tp.kind.too-new': ['集市行囊開設未滿 24 小時，暫時未能上架或購入。每日領取不受影響。'],
  'tp.kind.region-hold': [REGION_TEXT],
  'tp.kind.claim-taken': ['今日已領取。'],
  'tp.kind.review-sandbox': [REVIEW_TEXT],
  'tp.kind.trading-paused': [PAUSED_TEXT],
  'tp.kind.claim-unavailable': ['每日領取暫未開放。'],
  'tp.kind.rate-limited': ['操作太頻密，請稍候再試。'],
  'tp.kind.rejected': ['未能完成這個操作。'],
  'tp.kind.unavailable': [UNAVAILABLE_TEXT],
  // One message per code classify() names (tests/trading-post-ui.test.mjs checks coverage).
  ...Object.fromEntries(CLOSED_CODES.map(code => [`tp.err.${code}`, [CLOSED_TEXT]])),
  'tp.err.UNAUTHORIZED': [SIGNED_OUT_TEXT],
  'tp.err.unauthorized': [SIGNED_OUT_TEXT],
  'tp.err.unauthenticated': [SIGNED_OUT_TEXT],
  'tp.err.sign_in_required': [SIGNED_OUT_TEXT],
  'tp.err.binding_required': ['此裝置的登入需要重新確認，請到旅程閣重新登入。'],
  'tp.err.ACCOUNT_DELETED': ['此帳戶正在刪除或已刪除。'],
  'tp.err.BETA_INVITE_REQUIRED': ['萬象集市目前只向受邀旅人開放。'],
  'tp.err.ACCOUNT_MISMATCH': ['登入帳戶已改變。請重新讀取萬象集市。'],
  'tp.err.UNKNOWN_ACCOUNT': ['請先開設集市行囊。'],
  'tp.err.TRADE_ACCOUNT_TOO_NEW': ['集市行囊開設未滿 24 小時，暫時未能上架或購入。每日領取不受影響。'],
  'tp.err.REGION_HOLD': [REGION_TEXT],
  'tp.err.DAILY_CLAIM_ALREADY_TAKEN': ['今日已領取。'],
  'tp.err.REVIEW_COUNTERPARTY_REQUIRED': ['審核示範帳戶只可與指定的示範旅人交易。'],
  'tp.err.REVIEW_COIN_CAP_EXCEEDED': ['審核示範帳戶每筆交易的金額有上限。'],
  'tp.err.REVIEW_SANDBOX_UNCONFIGURED': [PAUSED_TEXT],
  'tp.err.REVIEW_SANDBOX_MISCONFIGURED': [PAUSED_TEXT],
  'tp.err.REVIEW_SANDBOX_UNAVAILABLE': [PAUSED_TEXT],
  'tp.err.DAILY_CLAIM_UNAVAILABLE': ['每日領取暫未開放。'],
  'tp.err.RATE_LIMITED': ['操作太頻密，請稍候再試。'],
  'tp.err.rate_limited': ['操作太頻密，請稍候再試。'],
  'tp.err.AUTH_UNAVAILABLE': ['登入服務暫時未能連線，請稍後再試。'],
  'tp.err.ORIGIN_REJECTED': ['請由正式遊戲入口開啟萬象集市。'],
  'tp.err.GATEWAY_ERROR': [UNAVAILABLE_TEXT],
  'tp.err.LEDGER_ERROR': [UNAVAILABLE_TEXT],
  'tp.err.session_refresh_required': ['正在更新登入狀態，請再試一次。'],
  'tp.err.NETWORK': [UNAVAILABLE_TEXT],
  'tp.err.TIMEOUT': ['萬象集市回應太慢，請再試一次。同一個操作不會重複進行。'],
  'tp.err.INSUFFICIENT_COINS': ['集市金幣不足。'],
  'tp.err.LISTING_NOT_OPEN': ['這個攤位已經收起。'],
  'tp.err.LISTING_EXPIRED': ['這個攤位已經到期。'],
  'tp.err.UNKNOWN_LISTING': ['找不到這個攤位，攤位清單已更新。'],
  'tp.err.SELF_TRADE_FORBIDDEN': ['不能購入自己的攤位。'],
  'tp.err.ASSET_LOCKED': ['這張戰卡已鎖定，不能上架。'],
  'tp.err.ASSET_IN_ACTIVE_DECK': ['出戰牌組的戰卡不能上架。'],
  'tp.err.ASSET_UNAVAILABLE': ['這張戰卡此刻不能交易。'],
  'tp.err.ASSET_NOT_OWNED': ['這張戰卡不在你的集市行囊。'],
  'tp.err.ASSET_IN_MATCH': ['這張戰卡正在對局中。'],
  'tp.err.UNKNOWN_ASSET': ['找不到這張戰卡。'],
  'tp.err.TRADE_COOLDOWN_ACTIVE': ['這張戰卡剛換手，24 小時內不可再上架。'],
  'tp.err.INVALID_PRICE': [`售價須為 ${MIN_PRICE} 至 ${MAX_PRICE.toLocaleString(ZH)} 之間的整數。`],
  'tp.err.INVALID_DURATION': ['上架期限不正確。'],
  'tp.err.INVALID_PRESET_NOTE': ['攤位附註不正確。'],
  'tp.err.IDEMPOTENCY_CONFLICT': ['這次操作與先前的要求不一致，請重新開始。'],
  'tp.err.STARTER_ALREADY_GRANTED': ['集市行囊早已開設。'],
  'tp.err.MISSING_IDEMPOTENCY_KEY': [REQUEST_TEXT],
  'tp.err.JSON_REQUIRED': [REQUEST_TEXT],
  'tp.err.INVALID_JSON': [REQUEST_TEXT],
  'tp.err.REQUEST_TOO_LARGE': [REQUEST_TEXT],
  'tp.err.UNTRUSTED_IDENTITY_FIELD': [REQUEST_TEXT],
  'tp.err.INVALID_INPUT': [REQUEST_TEXT],
  'tp.err.LOCAL_UID_REJECTED': ['離線旅程的戰卡不能帶入萬象集市。'],
  'tp.err.FORBIDDEN': ['此操作不獲准許。'],
  'tp.err.INVALID_ACTOR': ['此操作不獲准許。'],
  'tp.err.LISTING_STATE_CORRUPT': ['這個攤位暫時未能處理，請稍後再試。'],
});
registerCatalog(TRADING_POST_CATALOG);

/** zh-Hant text for a refused or failed request: its code's own text, else its kind's. */
export function messageFor(result) {
  const code = result?.code;
  if (code && Object.hasOwn(TRADING_POST_CATALOG, `tp.err.${code}`)) return t(`tp.err.${code}`);
  return t(KINDS.includes(result?.kind) ? `tp.kind.${result.kind}` : 'tp.kind.unavailable');
}

/** A compact card face: art thumbnail, name, printing and level. Unknown cards get a plain tile. */
export function tileMarkup({ templateId, printingId = null, level = 1 } = {}) {
  let name = '', label = '', art = '';
  try {
    const card = getCard(templateId);
    name = card.name;
    let print;
    try { print = cardPresentation(card, { printId: printingId ?? undefined, size: 'thumb' }); }
    catch { print = cardPresentation(card, { size: 'thumb' }); }
    label = print.label; art = print.thumbStyle;
  } catch {
    if (!name) name = t('tp.tile.unknown');
  }
  const lv = Math.max(1, Number(level) || 1);
  return `<div class="tp-tile${art ? '' : ' is-unknown'}" role="img" aria-label="${safe(t('tp.tile.label', [name, label, lv]))}"><span class="tp-tile-art" aria-hidden="true"${art ? ` style="${safe(art)}"` : ''}>${art ? '' : '？'}</span><span class="tp-tile-copy" aria-hidden="true"><b>${safe(name)}</b>${label ? `<small>${safe(label)}</small>` : ''}<small>Lv.${lv}</small></span></div>`;
}

const cardName = templateId => { try { return getCard(templateId).name; } catch { return t('tp.tile.unknown'); } };
const heading = () => `<header class="tp-heading"><div class="eyebrow">${t('tp.eyebrow')}</div><h2 tabindex="-1" data-tp-focus="heading">${t('tp.title')}</h2></header>`;
const sectionHead = (title, aside = '') => `<div class="scene-section-heading tp-section-heading"><h3>${title}</h3>${aside ? `<span>${aside}</span>` : ''}</div>`;
const module = (id, labelKey, body) => `<section class="tp-module" data-viewport-module="${id}" data-viewport-label="${t(labelKey)}">${body}</section>`;
const calm = (phase, body) => `<section class="tp-calm" data-tp-phase="${phase}">${body}</section>`;

function liveText(state) {
  if (state.pending) return t('tp.busy');
  if (state.notice) return messageFor(state.notice);
  const r = state.lastReceipt;
  if (!r) return '';
  if (r.type === 'claim') return `${t('tp.daily.receipt.title')} ${t('tp.daily.receipt.coins', [num(r.coins)])}`;
  if (r.type === 'list') return t('tp.sell.receipt', [cardName(assetTemplate(state, r.assetId)), num(r.priceCoins), r.expiresAt ? when(r.expiresAt) : '']);
  if (r.type === 'buy') return t('tp.buy.receipt', [cardName(r.templateId), num(r.priceCoins)]);
  if (r.type === 'cancel') return t('tp.cancel.receipt', [cardName(r.templateId)]);
  return '';
}
const assetTemplate = (state, assetId) => state.snapshot?.assets.find(asset => asset.assetId === assetId)?.templateId ?? null;
const live = state => `<p class="tp-live" role="status" aria-live="polite" tabindex="-1" data-tp-focus="status">${safe(liveText(state))}</p>`;

function statusModule(state, now) {
  const block = tradeBlock(state, now);
  const holds = [];
  const waiting = Boolean(state.tradableAt) && block?.reason === 'too-new';
  if (waiting) {
    const left = countdown(block.remainingMs);
    holds.push(`<div class="tp-hold"><h4>${t('tp.tooNew.title')}</h4><p class="tp-countdown" role="timer" aria-live="off" data-tp-countdown>${safe(t('tp.tooNew.countdown', [left.hours, left.minutes, when(state.tradableAt)]))}</p><p class="tp-small">${t('tp.tooNew.note')}</p></div>`);
  }
  if (state.regionHold) holds.push(`<div class="tp-hold"><p>${t('tp.region')}</p></div>`);
  if (state.reviewNote) holds.push(`<div class="tp-hold"><p>${t('tp.review')}</p></div>`);
  if (state.tradingPaused) holds.push(`<div class="tp-hold"><p>${t('tp.paused')}</p></div>`);
  // No read says whether this account may trade yet (the 24 h wait and the EU/EEA hold are learned only from
  // a refused write), so the tab states the rule and never promises that trading is open.
  const rule = waiting ? '' : `<p class="tp-small">${t('tp.status.rule')}</p>`;
  return module('status', 'tp.tab.status', `${sectionHead(t('tp.status.title'))}<div class="tp-coins"><span>${t('tp.coins.label')}</span><strong>${num(state.snapshot.coins)}</strong></div><p class="tp-small">${t('tp.coins.note')}</p>${holds.join('')}${rule}`);
}

function dailyModule(state, now) {
  const view = claimView(state, now);
  const receipt = state.lastReceipt?.type === 'claim' ? state.lastReceipt : null;
  const button = view.status === 'taken' ? t('tp.daily.taken') : view.status === 'busy' ? t('tp.daily.busy') : t('tp.daily.button');
  const note = view.status === 'taken' && view.nextClaimAt ? `<p class="tp-small">${safe(t('tp.daily.next', [when(view.nextClaimAt)]))}</p>`
    : view.status === 'region' ? `<p class="tp-small">${t('tp.daily.region')}</p>`
      : view.status === 'unavailable' ? `<p class="tp-small">${t('tp.daily.unavailable')}</p>`
        : view.status === 'unknown' ? `<p class="tp-small">${t('tp.daily.unknown')}</p>` : '';
  const receiptMarkup = receipt
    ? `<div class="tp-receipt" tabindex="-1" data-tp-focus="receipt" aria-labelledby="tp-claim-receipt"><h4 id="tp-claim-receipt">${t('tp.daily.receipt.title')}</h4><p class="tp-receipt-coins">${t('tp.daily.receipt.coins', [num(receipt.coins)])}</p><div class="tp-tiles">${receipt.cards.map(tileMarkup).join('')}</div>${receipt.nextClaimAt ? `<p class="tp-small">${safe(t('tp.daily.next', [when(receipt.nextClaimAt)]))}</p>` : ''}</div>`
    : '';
  const enabled = view.status === 'available';
  return module('daily', 'tp.tab.daily', `${sectionHead(t('tp.daily.title'), t('tp.daily.reset'))}<p class="tp-offer">${t('tp.daily.offer', [num(view.coins), num(view.cardsPerClaim)])}</p>${receiptMarkup}<div class="tp-actions"><button type="button" class="primary" data-tp-action="claim"${enabled ? '' : ' disabled'}>${button}</button></div>${receipt ? '' : note}`);
}

function confirmMarkup(text, yesAction, yesLabel, busy = false) {
  const off = busy ? ' disabled' : '';
  return `<div class="tp-confirm" role="group" aria-labelledby="tp-confirm-text"><p id="tp-confirm-text" tabindex="-1" data-tp-focus="confirm">${safe(text)}</p><div class="tp-actions"><button type="button" class="primary" data-tp-action="${yesAction}"${off}>${yesLabel}</button><button type="button" class="secondary" data-tp-action="confirm-cancel"${off}>${t('tp.confirm.no')}</button></div></div>`;
}

function listingMarkup(state, listing, now) {
  const mine = isMine(state, listing);
  const seller = mine ? t('tp.stalls.mine') : listing.sellerHandle ?? t('tp.stalls.traveller');
  const note = listing.note ? PRESET_TRADE_NOTES[listing.note] : '';
  const name = cardName(listing.templateId);
  let action = '', confirm = '';
  if (!mine) {
    const can = buyState(state, listing, now);
    if (state.confirm?.kind === 'buy' && state.confirm.listingId === listing.listingId) {
      confirm = confirmMarkup(t('tp.buy.confirm', [num(listing.priceCoins)]), 'buy-confirm', t('tp.confirm.yes'), Boolean(state.pending));
    } else {
      action = `<button type="button" class="small-button" data-tp-action="buy" data-tp-id="${safe(listing.listingId)}" aria-label="${safe(t('tp.buy.label', [name, num(listing.priceCoins)]))}"${can.ok ? '' : ' disabled'}>${t('tp.buy.button')}</button>${can.ok || can.reason === 'mine' ? '' : `<small class="tp-why">${t(`tp.buy.blocked.${can.reason}`)}</small>`}`;
    }
  }
  return `<article class="tp-listing" data-viewport-id="${safe(listing.listingId)}">${tileMarkup(listing)}<div class="tp-listing-copy"><p class="tp-seller">${safe(seller)}${note ? ` · <span class="tp-note">${safe(note)}</span>` : ''}</p><p class="tp-price">${t('tp.price', [`<b>${num(listing.priceCoins)}</b>`])}</p><p class="tp-small">${t('tp.fee.line', [num(listing.feeCoins), num(listing.sellerNetCoins)])}</p>${listing.expiresAt ? `<p class="tp-small">${safe(t('tp.expires', [when(listing.expiresAt)]))}</p>` : ''}</div>${action ? `<div class="tp-listing-action">${action}</div>` : ''}${confirm}</article>`;
}

function stallsModule(state, now) {
  const rows = state.listings.map(listing => listingMarkup(state, listing, now));
  return module('stalls', 'tp.tab.stalls', `${sectionHead(t('tp.stalls.title'), t('tp.stalls.count', [num(state.listings.length), state.listings.length >= 50]))}${rows.length ? `<div class="tp-list">${rows.join('')}</div>` : `<div class="empty-state">${t('tp.stalls.empty')}</div>`}`);
}

function mineModule(state) {
  const deck = deckAssets(state), listable = listableAssets(state), mine = myListings(state), elsewhere = listedElsewhere(state);
  const tiles = assets => `<div class="tp-tiles">${assets.map(tileMarkup).join('')}</div>`;
  const listingRows = mine.map(listing => `<article class="tp-listing" data-viewport-id="${safe(listing.listingId)}">${tileMarkup(listing)}<div class="tp-listing-copy"><p class="tp-price">${t('tp.price', [`<b>${num(listing.priceCoins)}</b>`])}</p>${listing.expiresAt ? `<p class="tp-small">${safe(t('tp.expires', [when(listing.expiresAt)]))}</p>` : ''}</div><div class="tp-listing-action"><button type="button" class="small-button" data-tp-action="cancel" data-tp-id="${safe(listing.listingId)}" aria-label="${safe(t('tp.mine.cancel.label', [cardName(listing.templateId)]))}"${state.pending ? ' disabled' : ''}>${t('tp.mine.cancel')}</button></div></article>`);
  const elsewhereRows = elsewhere.map(asset => `<article class="tp-listing">${tileMarkup(asset)}<div class="tp-listing-copy"><p class="tp-small">${t('tp.mine.elsewhere')}</p></div></article>`);
  return module('mine', 'tp.tab.mine', [
    sectionHead(t('tp.mine.listings.title')),
    mine.length || elsewhere.length ? `<div class="tp-list">${[...listingRows, ...elsewhereRows].join('')}</div>` : `<p class="tp-small">${t('tp.mine.listings.empty')}</p>`,
    sectionHead(t('tp.mine.listable.title')),
    listable.length ? tiles(listable) : `<p class="tp-small">${t('tp.mine.listable.empty')}</p>`,
    sectionHead(t('tp.mine.deck.title'), t('tp.mine.deck.note')),
    deck.length ? tiles(deck) : '',
  ].join(''));
}

/** The fee line under the price, or why the price is not yet valid. */
export function feeText(price) {
  if (price.ok) return t('tp.sell.fee', [num(price.fee), num(price.net)]);
  if (price.reason === 'integer') return t('tp.sell.reason.integer');
  if (price.reason === 'low') return t('tp.sell.reason.low', [num(MIN_PRICE)]);
  if (price.reason === 'high') return t('tp.sell.reason.high', [num(MAX_PRICE)]);
  return t('tp.sell.reason.empty');
}

function sellModule(state, now) {
  const listable = listableAssets(state);
  const view = sellState(state, now);
  const confirming = state.confirm?.kind === 'list';
  const days = LISTING_HOURS / 24;
  if (!listable.length) {
    return module('sell', 'tp.tab.sell', `${sectionHead(t('tp.sell.title'))}<p class="tp-small">${t('tp.sell.none')}</p>`);
  }
  const lock = confirming || state.pending ? ' disabled' : '';
  const picks = listable.map(asset => `<label class="tp-pick-item"><input type="radio" name="tp-asset" value="${safe(asset.assetId)}"${asset.assetId === state.draft.assetId ? ' checked' : ''}${lock}>${tileMarkup(asset)}</label>`).join('');
  const footer = confirming
    ? confirmMarkup(t('tp.sell.confirm', [num(state.confirm.priceCoins), num(view.price.ok ? view.price.fee : 0), num(view.price.ok ? view.price.net : 0), days]), 'list-confirm', t('tp.sell.confirm.yes'), Boolean(state.pending))
    : `<div class="tp-actions"><button type="submit" class="primary" data-tp-submit${view.ok ? '' : ' disabled'}>${t('tp.sell.submit')}</button></div>`;
  return module('sell', 'tp.tab.sell', `${sectionHead(t('tp.sell.title'))}<form class="tp-sell" data-tp-form="sell" novalidate><fieldset class="tp-pick"><legend>${t('tp.sell.pick')}</legend><div class="tp-pick-list">${picks}</div></fieldset><div class="tp-field"><label for="tp-price">${t('tp.sell.price.label')}</label><input id="tp-price" name="price" type="number" inputmode="numeric" min="${MIN_PRICE}" max="${MAX_PRICE}" step="1" autocomplete="off" value="${safe(state.draft.price)}" aria-describedby="tp-price-help tp-price-fee"${lock}><p id="tp-price-help" class="tp-small">${t('tp.sell.price.help', [num(MIN_PRICE), num(MAX_PRICE), days])}</p><p id="tp-price-fee" class="tp-fee" data-tp-fee>${safe(feeText(view.price))}</p></div>${footer}</form>`);
}

/** The whole screen for one state. Pure: the same state and time give the same markup. */
export function tradingPostMarkup(state, { now = Date.now() } = {}) {
  const top = heading();
  switch (state.phase) {
    case 'loading':
      return `${top}${calm('loading', `<p role="status">${t('tp.loading')}</p>`)}`;
    case 'closed':
      return `${top}${calm('closed', `<p>${t('tp.closed')}</p>`)}`;
    case 'invite-only':
      return `${top}${calm('invite-only', `<p>${t('tp.invite')}</p>`)}`;
    case 'signed-out':
      return `${top}${calm('signed-out', `<p>${t('tp.signedOut')}</p><p class="tp-small">${t('tp.signedOut.note')}</p><div class="tp-actions"><button type="button" class="primary" data-action="account-open">${t('tp.signedOut.button')}</button></div>`)}`;
    case 'account-changed':
      return `${top}${calm('account-changed', `<p>${t('tp.accountChanged')}</p><div class="tp-actions"><button type="button" class="secondary" data-tp-action="retry">${t('tp.retry')}</button></div>`)}`;
    case 'needs-starter':
      return `${top}${live(state)}${calm('needs-starter', `<p>${t('tp.starter.copy')}</p><p class="tp-small">${t('tp.inventory.note')}</p><div class="tp-actions"><button type="button" class="primary" data-tp-action="starter"${state.pending ? ' disabled' : ''}>${state.pending ? t('tp.starter.busy') : t('tp.starter.button')}</button></div>`)}`;
    case 'ready':
      if (!state.snapshot) return tradingPostMarkup({ ...state, phase: 'unavailable' });
      return `${top}${live(state)}${statusModule(state, now)}${dailyModule(state, now)}${stallsModule(state, now)}${mineModule(state)}${sellModule(state, now)}`;
    default:
      return `${top}${calm('unavailable', `<p>${t('tp.unavailable')}</p><p class="tp-small">${t('tp.unavailable.note')}</p><div class="tp-actions"><button type="button" class="secondary" data-tp-action="retry">${t('tp.retry')}</button></div>`)}`;
  }
}

const PHASE_ANNOUNCEMENTS = Object.freeze({
  ready: 'tp.announce.ready', closed: 'tp.closed', 'invite-only': 'tp.invite', 'signed-out': 'tp.signedOut',
  'needs-starter': 'tp.starter.copy', unavailable: 'tp.unavailable',
});
const FAILED_UNAVAILABLE = Object.freeze({ ok: false, status: 0, code: '', details: {}, kind: 'unavailable' });

/** What refused writes taught this page about each account: the 24 h wait's `tradableAt` and the EU/EEA hold.
 * No read exposes either, so without this a reopened dialog would forget the countdown until the next refusal.
 * Memory only, keyed by account id: nothing is stored, and a page load starts empty. */
const LEARNED_HOLDS = new Map();

function ensureStyles(doc) {
  if (!doc?.head || doc.querySelector('link[data-trading-post-css]')) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = './trading-post.css';
  link.setAttribute('data-trading-post-css', '');
  doc.head.append(link);
}

/**
 * Mounts the screen into `root` (the dialog's [data-trading-post] element) and returns
 * { stop, getState, reload }. It stops itself, polling included, once `root` leaves the document.
 * deps: { account, announce, relayout, now?, setTimeout?, clearTimeout?, random?, document?, newKey?, learned? }.
 * `learned` is the Map of holds learned per account (LEARNED_HOLDS, shared by every mount, unless a test gives its own).
 */
export function mountTradingPost(root, deps = {}) {
  const doc = deps.document ?? root.ownerDocument;
  const account = deps.account;
  const announce = typeof deps.announce === 'function' ? deps.announce : () => {};
  const relayout = typeof deps.relayout === 'function' ? deps.relayout : () => {};
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const setTimer = deps.setTimeout ?? ((callback, ms) => globalThis.setTimeout(callback, ms));
  const clearTimer = deps.clearTimeout ?? (id => globalThis.clearTimeout(id));
  const random = deps.random ?? Math.random;
  const keys = createIntentKeys(deps.newKey);
  const learned = deps.learned instanceof Map ? deps.learned : LEARNED_HOLDS;
  let state = initialState();
  let client = null, poll = null, generation = 0, stopped = false, reauthed = false, clock = null;
  let deferred = false, focusedOnce = false, lastPhase = null, lastGate = '', refreshing = null;

  const alive = () => {
    if (stopped) return false;
    if (!root.isConnected) { stop(); return false; }
    return true;
  };
  const wait = ms => new Promise(resolve => setTimer(resolve, ms));
  const accountId = () => { try { return account?.getState?.().account?.id ?? null; } catch { return null; } };

  /** Keep what a refused write taught about this account, so the next mount starts with it. */
  function remember() {
    if (!state.accountId || (!state.tradableAt && !state.regionHold)) return;
    learned.set(state.accountId, { tradableAt: state.tradableAt, regionHold: state.regionHold });
  }
  /** The holds an earlier mount learned for `id`, merged into what this mount already knows; a passed wait is dropped. */
  function recall(id) {
    const held = learned.get(id);
    if (!held) return {};
    const at = held.tradableAt ? Date.parse(held.tradableAt) : NaN;
    const tradableAt = Number.isFinite(at) && now() < at ? held.tradableAt : null;
    if (!tradableAt && !held.regionHold) { learned.delete(id); return {}; }
    return { tradableAt: state.tradableAt ?? tradableAt, regionHold: state.regionHold || held.regionHold === true };
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    generation += 1;
    poll?.stop(); poll = null;
    if (clock !== null) clearTimer(clock);
    clock = null;
    doc?.removeEventListener?.('visibilitychange', onVisibility);
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('input', onInput);
    root.removeEventListener('change', onChange);
    root.removeEventListener('focusout', onFocusOut);
  }

  function focusToken() {
    const active = doc?.activeElement;
    if (!active || !root.contains(active)) return null;
    return { focus: active.dataset?.tpFocus ?? null, action: active.dataset?.tpAction ?? null, id: active.dataset?.tpId ?? null, elementId: active.id || null, name: active.name || null, value: active.value ?? null };
  }
  function findToken(token) {
    if (!token) return null;
    if (token.elementId) return doc.getElementById(token.elementId);
    if (token.focus) return root.querySelector(`[data-tp-focus="${token.focus}"]`);
    if (token.name === 'tp-asset') return [...root.querySelectorAll('input[name="tp-asset"]')].find(node => node.value === token.value) ?? null;
    if (token.action) {
      return [...root.querySelectorAll(`[data-tp-action="${token.action}"]`)].find(node => (node.dataset.tpId ?? null) === token.id) ?? null;
    }
    return null;
  }
  const usable = node => node && root.contains(node) && !node.closest('[hidden],[inert]') && !node.disabled;

  function paint({ focus = null, force = false, selector = null, background = false } = {}) {
    if (!alive()) return;
    const active = doc.activeElement;
    // A background refresh never rewrites a field while the player is typing in it.
    if (background && active && root.contains(active) && active.matches?.('input')) { deferred = true; return; }
    deferred = false;
    const inside = Boolean(active && (root.contains(active) || active === doc.body));
    const token = focusToken();
    root.innerHTML = tradingPostMarkup(state, { now: now() });
    root.setAttribute('aria-busy', String(state.phase === 'loading' || Boolean(state.pending)));
    try { relayout(); } catch {}
    let target = selector ? root.querySelector(selector) : focus ? root.querySelector(`[data-tp-focus="${focus}"]`) : findToken(token);
    if ((focus || selector) && !usable(target)) target = root.querySelector('[data-tp-focus="status"]') ?? root.querySelector('[data-tp-focus="heading"]');
    if (!usable(target) && token) target = root.querySelector('[data-tp-focus="status"]') ?? root.querySelector('[data-tp-focus="heading"]');
    if (usable(target) && (force || inside || focus || selector)) target.focus({ preventScroll: true });
    if (state.phase !== lastPhase) {
      lastPhase = state.phase;
      if (PHASE_ANNOUNCEMENTS[state.phase]) announce(t(PHASE_ANNOUNCEMENTS[state.phase]));
    }
    lastGate = gate();
    scheduleClock();
  }

  // The countdown and the next daily claim: repaint when either opens; otherwise update the timer text once a minute.
  function gate() {
    if (state.phase !== 'ready') return '';
    const t0 = now();
    return `${tradeBlock(state, t0)?.reason ?? ''}|${claimView(state, t0).status}`;
  }
  function scheduleClock() {
    if (clock !== null) clearTimer(clock);
    clock = null;
    if (stopped || state.phase !== 'ready') return;
    const t0 = now();
    const block = tradeBlock(state, t0);
    const tick = block?.reason === 'too-new' ? (block.remainingMs % 60_000 || 60_000) + 50 : Infinity;
    const next = state.daily?.claimedToday && state.daily.nextClaimAt ? Date.parse(state.daily.nextClaimAt) - t0 + 50 : Infinity;
    const delay = Math.min(tick, next > 0 ? next : Infinity, 60_000);
    if (!Number.isFinite(delay)) return;
    clock = setTimer(onClock, Math.max(50, delay));
  }
  function onClock() {
    clock = null;
    if (!alive()) return;
    if (gate() !== lastGate) return paint({ background: true });
    const block = tradeBlock(state, now());
    const node = root.querySelector('[data-tp-countdown]');
    if (node && block?.reason === 'too-new') {
      const left = countdown(block.remainingMs);
      node.textContent = t('tp.tooNew.countdown', [left.hours, left.minutes, when(state.tradableAt)]);
    }
    scheduleClock();
  }

  function dispatch(event, options) {
    state = reduce(state, event);
    remember();
    paint(options);
  }

  async function accountReady(gen) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (gen !== generation || !alive()) return false;
      let snapshot;
      try { snapshot = account.getState(); } catch { return false; }
      if (snapshot.initialized) return true;
      if (snapshot.busy) { await wait(250); continue; }
      try { await account.init(); } catch {}
      let after;
      try { after = account.getState(); } catch { return false; }
      if (after.initialized) return true;
      if (!after.busy) return false;
    }
    return false;
  }

  function firstFocus() {
    const force = !focusedOnce;
    focusedOnce = true;
    return { focus: 'heading', force };
  }

  async function load() {
    if (!alive()) return;
    const gen = ++generation;
    poll?.stop(); poll = null;
    dispatch({ type: 'loading', accountId: accountId() });
    if (!account || typeof account.getState !== 'function') return dispatch({ type: 'failed', result: FAILED_UNAVAILABLE }, firstFocus());
    const ready = await accountReady(gen);
    if (gen !== generation || !alive()) return;
    if (!ready) return dispatch({ type: 'failed', result: FAILED_UNAVAILABLE }, firstFocus());
    const id = accountId();
    // Signed out: say so and make no ledger request at all.
    if (!id) return dispatch({ type: 'signed-out' }, firstFocus());
    const transport = typeof account.getTransport === 'function' ? account.getTransport() : null;
    if (!transport || typeof transport.fetchImpl !== 'function') return dispatch({ type: 'failed', result: { ...FAILED_UNAVAILABLE, kind: 'closed' } }, firstFocus());
    state = { ...state, accountId: id, ...recall(id) };
    client = createTradingPostClient({
      fetchImpl: transport.fetchImpl,
      withSessionLock: typeof transport.withSessionLock === 'function' ? transport.withSessionLock : undefined,
      getAccountId: accountId,
      newKey: deps.newKey,
      setTimeout: setTimer,
      clearTimeout: clearTimer,
    });
    const snapshot = await client.getAccount();
    if (gen !== generation || !alive()) return;
    if (!snapshot.ok) return failWhole(snapshot);
    const [overview, daily] = await Promise.all([client.getOverview(), client.getDailyClaim()]);
    if (gen !== generation || !alive()) return;
    if (!overview.ok) return failWhole(overview);
    if (!daily.ok && PANEL_KINDS.includes(daily.kind)) return failWhole(daily);
    reauthed = false;
    dispatch({ type: 'loaded', account: snapshot.value, overview: overview.value, daily: daily.ok ? daily.value : null, dailyKind: daily.ok ? null : daily.kind }, firstFocus());
    startPolling();
  }

  /** A failure that changes the whole panel. A 401 or a changed account re-reads the session once (as the
   * BroadcastChannel handler in app.mjs does), then reloads. */
  async function failWhole(result) {
    poll?.stop(); poll = null;
    if ((result.kind === 'signed-out' || result.kind === 'account-changed') && !reauthed) {
      reauthed = true;
      try { account.invalidateSession?.(); await account.init?.(); } catch {}
      return load();
    }
    dispatch({ type: 'failed', result }, firstFocus());
  }

  function startPolling() {
    poll?.stop();
    poll = createPollPlan({
      pollEvents: cursor => client.pollEvents(cursor),
      refresh: () => refresh(),
      onActivity: () => { refresh(); },
      onStop: result => failWhole(result),
      isHidden: () => doc?.hidden === true,
      isAlive: () => alive() && state.phase === 'ready',
      setTimeout: setTimer,
      clearTimeout: clearTimer,
      random,
    });
    poll.start();
  }

  function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      if (!client || state.phase !== 'ready' || !alive()) return FAILED_UNAVAILABLE;
      const gen = generation;
      const [snapshot, overview] = await Promise.all([client.getAccount(), client.getOverview()]);
      if (gen !== generation || !alive()) return overview;
      const whole = [snapshot, overview].find(result => !result.ok && PANEL_KINDS.includes(result.kind));
      if (whole) { failWhole(whole); return whole; }
      state = reduce(state, { type: 'refreshed', account: snapshot.ok ? snapshot.value : null, overview: overview.ok ? overview.value : null });
      paint({ background: true });
      return overview;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  function perform(intent, key) {
    switch (intent.type) {
      case 'starter': return client.takeStarter(key);
      case 'claim': return client.claimDaily(key);
      case 'list': return client.createListing({ assetId: intent.assetId, priceCoins: intent.priceCoins }, key);
      case 'cancel': return client.cancelListing(intent.listingId, key);
      case 'buy': return client.buyListing(intent.listingId, key);
      default: return Promise.resolve(FAILED_UNAVAILABLE);
    }
  }

  async function write(intent) {
    if (!alive() || !client || state.pending) return;
    if (intent.type === 'starter' ? state.phase !== 'needs-starter' : state.phase !== 'ready') return;
    // Another tab signed in as someone else: start again for that account.
    if (accountId() !== state.accountId) return load();
    const key = keys.keyFor(intent);
    const gen = generation;
    dispatch({ type: 'pending', intent });
    const result = await perform(intent, key);
    keys.settle(intent, result);
    if (gen !== generation || !alive()) return;
    if (result.ok) {
      if (intent.type === 'starter') { announce(t('tp.starter.done')); return load(); }
      // The claim's receipt has its own block; every other outcome is read from the status line.
      dispatch({ type: 'write-ok', intent, value: result.value, now: now() }, { focus: intent.type === 'claim' ? 'receipt' : 'status' });
      refresh();
      return;
    }
    if (intent.type === 'starter' && result.code === 'STARTER_ALREADY_GRANTED') return load();
    if (PANEL_KINDS.includes(result.kind) && result.kind !== 'needs-starter') { state = reduce(state, { type: 'write-failed', intent, result, now: now() }); return failWhole(result); }
    dispatch({ type: 'write-failed', intent, result, now: now() }, { focus: 'status' });
    if (result.kind === 'rejected') refresh();
  }

  function onClick(event) {
    const button = event.target?.closest?.('[data-tp-action]');
    if (!button || !root.contains(button) || button.disabled) return;
    const action = button.dataset.tpAction, id = button.dataset.tpId ?? null;
    if (action === 'retry') return load();
    if (action === 'starter') return write({ type: 'starter' });
    if (action === 'claim') return write({ type: 'claim' });
    if (action === 'cancel') return write({ type: 'cancel', listingId: id });
    if (action === 'buy') {
      const listing = state.listings.find(item => item.listingId === id);
      if (!listing || !buyState(state, listing, now()).ok) return;
      return dispatch({ type: 'confirm', confirm: { kind: 'buy', listingId: id } }, { focus: 'confirm' });
    }
    if (action === 'buy-confirm' && state.confirm?.kind === 'buy') {
      const listing = state.listings.find(item => item.listingId === state.confirm.listingId);
      return write({ type: 'buy', listingId: state.confirm.listingId, priceCoins: listing?.priceCoins ?? null });
    }
    if (action === 'list-confirm' && state.confirm?.kind === 'list') {
      return write({ type: 'list', assetId: state.confirm.assetId, priceCoins: state.confirm.priceCoins });
    }
    if (action === 'confirm-cancel') {
      const was = state.confirm;
      return dispatch({ type: 'confirm-cancel' }, { selector: was?.kind === 'buy' ? `[data-tp-action="buy"][data-tp-id="${was.listingId}"]` : '[data-tp-submit]' });
    }
  }
  function onSubmit(event) {
    if (!event.target?.matches?.('[data-tp-form="sell"]')) return;
    event.preventDefault();
    if (state.confirm || state.pending) return;
    const view = sellState(state, now());
    if (!view.ok) return;
    dispatch({ type: 'confirm', confirm: { kind: 'list', assetId: state.draft.assetId, priceCoins: view.price.price } }, { focus: 'confirm' });
  }
  function syncSell() {
    const view = sellState(state, now());
    const fee = root.querySelector('[data-tp-fee]');
    if (fee) fee.textContent = feeText(view.price);
    const submit = root.querySelector('[data-tp-submit]');
    if (submit) submit.disabled = !view.ok;
  }
  function onInput(event) {
    if (event.target?.id !== 'tp-price') return;
    state = reduce(state, { type: 'draft', price: event.target.value });
    syncSell();
  }
  function onChange(event) {
    if (event.target?.name !== 'tp-asset') return;
    state = reduce(state, { type: 'draft', assetId: event.target.value });
    syncSell();
  }
  function onFocusOut() {
    if (!deferred) return;
    setTimer(() => {
      const active = doc.activeElement;
      if (deferred && !(active && root.contains(active) && active.matches?.('input'))) paint({ background: true });
    }, 0);
  }
  function onVisibility() {
    if (!doc.hidden) poll?.resume();
  }

  ensureStyles(doc);
  if (!root.getAttribute('data-viewport-surface')) root.setAttribute('data-viewport-surface', 'trading-post');
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('focusout', onFocusOut);
  doc?.addEventListener?.('visibilitychange', onVisibility);
  load();
  return { stop, reload: load, getState: () => state };
}
