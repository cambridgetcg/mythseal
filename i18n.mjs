/** Zero-dependency runtime localization foundation (docs/I18N-PLAN.md).
 * Device-local preference only (`shanhai.locale.v1`): never stored in profile or cloud backups.
 * Each catalog entry maps `[zh-Hant, en, zh-Hans?]` (index 2 falls back to zh-Hant when identical). */
export const LOCALE_KEY = 'shanhai.locale.v1';
export const DEFAULT_LOCALE = 'zh-Hant';
export const SUPPORTED_LOCALES = Object.freeze(['zh-Hant', 'en', 'zh-Hans']);
// Decision 27 (b): the web offers 繁體中文 plus en/zh-Hans as a preview; tools/build.mjs sets 'store' (zh-Hant only, no picker).
export const LOCALE_SCOPE = 'web';
export const LOCALE_SCOPES = Object.freeze({
  web: Object.freeze(['zh-Hant', 'en', 'zh-Hans']),
  store: Object.freeze(['zh-Hant']),
});
const ALL_LOCALE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'zh-Hant', label: '繁體中文' }),
  Object.freeze({ id: 'en', label: 'English (preview)', preview: true }),
  Object.freeze({ id: 'zh-Hans', label: '简体中文（预览）', preview: true }),
]);
export const localesFor = (scope = LOCALE_SCOPE) => LOCALE_SCOPES[scope] ?? LOCALE_SCOPES.store;
export const localeOptions = (scope = LOCALE_SCOPE) => Object.freeze(ALL_LOCALE_OPTIONS.filter(option => localesFor(scope).includes(option.id)));
export const LOCALE_OPTIONS = localeOptions();
// Frozen save-identity constants (docs/I18N-PLAN.md §3.6): never mutated in saves, translated on display only.
export const FROZEN_TITLE_IDS = Object.freeze({
  '聽見萬聲': 'title.heard-all-voices',
  'heard-all-voices': 'title.heard-all-voices',
  '借得東風': 'title.borrowed-east-wind',
  'borrowed-east-wind': 'title.borrowed-east-wind',
});

export const SHELL_STRINGS = Object.freeze({
  'doc.title': ['萬象契 · Mythseal', 'Mythseal · 萬象契', '万象契 · Mythseal'],
  'brand.name': ['萬象契', 'MYTHSEAL', '万象契'],
  'brand.sub': ['MYTHSEAL', '萬象契'],
  'header.homeAria': ['萬象契 · 返回洞府', 'Mythseal · Return to Sanctuary', '万象契 · 返回洞府'],
  'header.resourcesAria': ['旅途所得', 'Resources'],
  'header.coins': ['金幣', 'Coins', '金币'],
  'header.dust': ['靈砂', 'Dust', '灵砂'],
  'header.resourceAria': [(v, n) => `${v} ${n}，查看說明`, (v, n) => `${v} ${n}, view details`, (v, n) => `${v} ${n}，查看说明`],
  'header.level': [lv => `執令者 · Lv.${lv}`, lv => `Sealbearer · Lv.${lv}`, lv => `执令者 · Lv.${lv}`],
  'header.levelAria': [lv => `執令者 · Lv.${lv}，查看說明`, lv => `Sealbearer · Lv.${lv}, view details`, lv => `执令者 · Lv.${lv}，查看说明`],
  'header.rules': ['弈道', 'Rules'],
  'header.settings': ['聲息與節奏', 'Sound & Pace', '声息与节奏'],
  'header.battleMenu': ['對局選單', 'Match Menu', '对局菜单'],
  'dock.aria': ['山海主選單', 'Main Navigation', '山海主菜单'],
  'dock.home': ['洞府', 'Home'],
  'dock.world': ['遊歷', 'Journey', '游历'],
  'dock.arena': ['對弈', 'Arena', '对弈'],
  'dock.bag': ['藏卡', 'Cards'],
  'dock.market': ['市集', 'Market'],
  'lobby.leaderRole': ['此程領契 · 僅作肖像', 'Portrait Seal · Cosmetic', '此程领契 · 仅作肖像'],
  'lobby.view': ['查看 ↗', 'View ↗'],
  'lobby.kicker': [
    lv => `洞府 <span aria-hidden="true">·</span> 執令者 Lv.${lv}`,
    lv => `Sanctuary <span aria-hidden="true">·</span> Sealbearer Lv.${lv}`,
    lv => `洞府 <span aria-hidden="true">·</span> 执令者 Lv.${lv}`,
  ],
  'lobby.greetingFirst': ['初入山海，請落第一子。', 'Enter the realms and play your first seal.', '初入山海，请落第一子。'],
  'lobby.greetingReturn': ['回來了，執令者。', 'Welcome back, Sealbearer.', '回来了，执令者。'],
  'lobby.quests': ['任務手札', 'Quests', '任务手札'],
  'lobby.questsClaimable': [n => `${n} 份獎勵可領`, n => `${n} ${n === 1 ? 'reward' : 'rewards'} ready`, n => `${n} 份奖励可领`],
  'lobby.questsQuiet': ['日課與週記，慢慢積累', 'Daily & weekly records', '日课与周记，慢慢积累'],
  'lobby.cardFanAria': ['目前牌組的同行戰卡', 'Active deck companions', '当前牌组的同行战卡'],
  'lobby.deckFallback': ['整備同行者', 'Prepare Companions', '整备同行者'],
  'lobby.artCaptionSuffix': ['萬象相隨', 'Bound by Seal', '万象相随'],
  'lobby.pendingTag': ['未完對局 · 進度已保留', 'Match in progress · Saved', '未完对局 · 进度已保留'],
  'lobby.pendingSubtitle': ['棋局仍在，靜候你歸來。', 'Your table awaits your return.', '棋局仍在，静候你归来。'],
  'lobby.worldComplete': [n => `${n} · 全卷已成`, n => `${n} · Complete`],
  'lobby.worldStage': [(w, n) => `${w} · 第 ${n} 境`, (w, n) => `${w} · Stage ${n}`],
  'lobby.ctaResume': ['繼續對局', 'Resume Match', '继续对局'],
  'lobby.ctaMistFirst': ['先赴霧隱渡口', 'Visit Mist Gate First', '先赴雾隐渡口'],
  'lobby.ctaStart': ['啟程遊歷', 'Begin Journey', '启程游历'],
  'lobby.ctaContinue': ['繼續遊歷', 'Continue Journey', '继续游历'],
  'lobby.footPending': ['原有牌組與對局進度保留', 'Deck & match progress preserved', '原有牌组与对局进度保留'],
  'lobby.footBlocked': ['渡口首勝後，展開此卷', 'Clear Mist Gate to unlock this chapter', '渡口首胜后，展开此卷'],
  'lobby.footDefault': ['四回合對弈 · AI 守境人', '4-round duel · AI Guardian', '四回合对弈 · AI 守境人'],
  'lobby.trailAria': [(w, n) => `${w}，已通過 ${n} 境`, (w, n) => `${w}, ${n} cleared`, (w, n) => `${w}，已通过 ${n} 境`],
  'lobby.trailScroll': [w => `${w}行卷`, w => `${w} Scroll`],
  'lobby.openMap': ['展開輿圖', 'Open Map', '展开舆图'],
  'lobby.deckUnset': ['尚未整備', 'No deck set', '尚未整备'],
  'lobby.deckAria': [(d, c, s) => `整備目前出戰牌組：${d}，${c} 張，${s} 星`, (d, c, s) => `Edit active deck: ${d}, ${c} cards, ${s} stars`, (d, c, s) => `整备当前出战牌组：${d}，${c} 张，${s} 星`],
  'lobby.deckMeta': [(c, s) => `目前出戰 · ${c} 張 · ${s} 星`, (c, s) => `Active · ${c} cards · ${s}★`, (c, s) => `当前出战 · ${c} 张 · ${s} 星`],
  'lobby.deckEdit': ['整備 ↗', 'Edit ↗', '整备 ↗'],
  'lobby.ledgerCollection': ['萬象入藏', 'Collection', '万象入藏'],
  'lobby.ledgerPoints': ['積分', 'Pts', '积分'],
  'lobby.rulesFirst': ['初次落子？讀懂弈道', 'First duel? Read the rules', '初次落子？读懂弈道'],
  'lobby.rulesReview': ['溫習弈道', 'Review Rules', '温习弈道'],
  'settings.eyebrow': ['旅途隨心', 'PREFERENCES', '旅途随心'],
  'settings.title': ['聲息與節奏', 'Sound & Pace', '声息与节奏'],
  'settings.intro': ['留一點水聲，或安靜落子。依你的步調遊歷。', 'Keep gentle water ambience, or play in quiet stillness at your own pace.', '留一点水声，或安静落子。依你的步调游历。'],
  'settings.locale': ['語言', 'Language', '语言'],
  'settings.sound': ['開啟聲音', 'Sound', '开启声音'],
  'settings.soundHint': ['水聲與落子音效', 'Ambience & tile audio', '水声与落子音效'],
  'settings.ambience': ['環境聲', 'Ambience', '环境声'],
  'settings.ambienceAria': ['環境聲音量', 'Ambience volume', '环境声音量'],
  'settings.effects': ['落子音效', 'Effects'],
  'settings.effectsAria': ['落子音效音量', 'Sound effects volume'],
  'settings.motion': ['動態', 'Motion', '动态'],
  'settings.motionSystem': ['跟隨裝置設定', 'Follow device', '跟随设备设置'],
  'settings.motionReduce': ['減少動態', 'Reduce motion', '减少动态'],
  'settings.pace': ['揭曉節奏', 'Reveal Pace', '揭晓节奏'],
  'settings.paceNormal': ['從容揭曉', 'Standard', '从容揭晓'],
  'settings.paceFast': ['直接看結果', 'Instant', '直接看结果'],
  'settings.hints': ['初見提點', 'First-Visit Tips', '初见提点'],
  'settings.hintsHint': ['入門期間，重開可再看', 'Starter tips, toggle anytime', '入门期间，重开可再看'],
  'settings.footnote': ['設定會記在此裝置。揭曉時亦可直接跳過。', 'Saved on this device. Reveals can also be skipped anytime.', '设置会记在此设备。揭晓时亦可直接跳过。'],
  'settings.shortcuts': [' 鍵盤快捷：1–4 選卡、−/+ 調丹、F 怒擊。', ' Shortcuts: 1–4 pick card, −/+ pills, F fury.', ' 键盘快捷：1–4 选卡、−/+ 调丹、F 怒击。'],
  'settings.closeBattle': ['返回對局', 'Return to Match', '返回对局'],
  'settings.closeJourney': ['返回旅途', 'Return to Journey'],
  'settings.localeAnnounce': [l => `已切換介面語言為 ${l}。`, l => `Language switched to ${l}.`, l => `已切换界面语言为 ${l}。`],
  'settings.playmat': ['弈席材質', 'Playmat Craft', '弈席材质'],
  'settings.sleeve': ['卡牌卡背', 'Card Sleeve', '卡牌卡背'],
  'settings.lockedSuffix': ['（試煉解鎖）', ' (Trial Unlock)', '（试炼解锁）'],
  'settings.playmatAnnounce': [n => `已切換弈席為 ${n}。`, n => `Playmat switched to ${n}.`, n => `已切换弈席为 ${n}。`],
  'settings.sleeveAnnounce': [n => `已切換卡背為 ${n}。`, n => `Card sleeve switched to ${n}.`, n => `已切换卡背为 ${n}。`],
  'passport.temperament': ['靈韻', 'Temperament', '灵韵'],
  'passport.mastery': [r => `圓滿·${r}重`, r => `Mastery Tier ${r}`, r => `圆满·${r}重`],
  'passport.ribbons': ['同行戰印', 'Battle Ribbons', '同行战印'],
  'passport.ribbonsEmpty': ['初出茅廬', 'Unmarked yet', '初出茅庐'],
  'temp.剛猛': ['剛猛', 'Fierce', '刚猛'],
  'temp.沉靜': ['沉靜', 'Serene', '沉静'],
  'temp.靈巧': ['靈巧', 'Nimble', '灵巧'],
  'temp.玄妙': ['玄妙', 'Arcane'],
  'temp.仁厚': ['仁厚', 'Benevolent'],
  'temp.孤傲': ['孤傲', 'Aloof'],
  'ribbon.orig-master': ['原主親育', 'Original Master', '原主亲育'],
  'ribbon.lv5-perfected': ['百煉圓滿', 'Lv.5 Perfected', '百炼圆满'],
  'ribbon.veteran-10': ['十勝老將', '10-Win Veteran', '十胜老将'],
  'ribbon.legend-50': ['百戰傳奇', '50-Win Legend', '百战传奇'],
  'ribbon.clutch-hero': ['絕境逆轉', 'Clutch Hero', '绝境逆转'],
  'ribbon.fire-mountain-victor': ['火獄凱旋', 'Fire Mountain Victor', '火狱凯旋'],
  'ribbon.oathbound-traveler': ['結契旅伴', 'Oathbound Traveler', '结契旅伴'],
  'ribbon.cross-realm-voyager': ['跨界行者', 'Cross-Realm Voyager'],
  'title.heard-all-voices': ['聽見萬聲', 'Listener of Myriad Voices', '听见万声'],
  'title.borrowed-east-wind': ['借得東風', 'Bearer of the East Wind', '借得东风'],
});

const LOCALE_COL = Object.freeze({ 'zh-Hant': 0, en: 1, 'zh-Hans': 2 });
const PSEUDO_MAP = Object.freeze({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' });
const extraCatalog = Object.create(null);

export function registerCatalog(entries) {
  if (!entries || typeof entries !== 'object') return;
  for (const [key, tuple] of Object.entries(entries)) {
    if (Array.isArray(tuple) && tuple.length >= 1) extraCatalog[key] = tuple;
  }
}

export function normalizeLocale(raw, { allowPseudo = false } = {}) {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().replace(/_/g, '-').toLowerCase();
  if (!lower) return null;
  if (allowPseudo && (lower === 'pseudo' || lower === 'en-xa')) return 'pseudo';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (/^zh-(?:hans|cn|sg)(?:-|$)/.test(lower)) return 'zh-Hans';
  if (lower === 'zh' || /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(lower)) return 'zh-Hant';
  return null;
}

export function suggestDeviceLocale({ languages = [], nativePreferred = null } = {}) {
  const fromNative = normalizeLocale(nativePreferred);
  if (fromNative) return fromNative;
  for (const candidate of Array.isArray(languages) ? languages : [languages]) {
    const matched = normalizeLocale(candidate);
    if (matched) return matched;
  }
  return DEFAULT_LOCALE;
}

export function resolveLocale({ search = '', storage = null, defaultLocale = DEFAULT_LOCALE, scope = LOCALE_SCOPE } = {}) {
  const allowed = localesFor(scope);
  if (allowed.length === 1) return allowed[0];
  if (search) {
    try {
      const fromQuery = normalizeLocale(new URLSearchParams(search).get('locale'), { allowPseudo: true });
      if (fromQuery) return fromQuery;
    } catch {}
  }
  try {
    const saved = normalizeLocale(storage?.getItem?.(LOCALE_KEY));
    if (saved) return saved;
  } catch {}
  return normalizeLocale(defaultLocale) || DEFAULT_LOCALE;
}

export function pseudolocalize(text) {
  const value = String(text ?? '');
  if (!value) return value;
  const body = value.split(/(<[^>]+>)/g)
    .map(part => (part.startsWith('<') ? part : part.replace(/[AEIOUaeiou]/g, ch => PSEUDO_MAP[ch] || ch)))
    .join('');
  return `[${body}·…]`;
}

export function displayUnits(text) {
  let units = 0;
  for (const ch of String(text ?? '')) units += ch.codePointAt(0) <= 0x7f ? 0.5 : 1;
  return units;
}

let activeLocale = DEFAULT_LOCALE;
export const getActiveLocale = () => activeLocale;

export function applyDocumentLocale(doc, locale = activeLocale) {
  if (!doc?.documentElement) return;
  doc.documentElement.lang = locale === 'pseudo' ? 'en-XA' : locale;
  doc.documentElement.dataset.locale = locale;
  if ('title' in doc) doc.title = t('doc.title', [], locale);
}

export function setActiveLocale(next, { storage = null, document: doc = null, persist = true, scope = LOCALE_SCOPE } = {}) {
  const allowed = localesFor(scope);
  const single = allowed.length === 1; // store: one language; a saved preference is left as it is
  const wanted = single ? allowed[0] : normalizeLocale(next, { allowPseudo: true });
  const resolved = wanted && (wanted === 'pseudo' || allowed.includes(wanted)) ? wanted : DEFAULT_LOCALE;
  activeLocale = resolved;
  if (persist && !single && resolved !== 'pseudo') {
    try { storage?.setItem?.(LOCALE_KEY, resolved); } catch {}
  }
  if (doc) applyDocumentLocale(doc, resolved);
  return resolved;
}

export function t(key, args = [], locale = activeLocale) {
  const entry = SHELL_STRINGS[key] || extraCatalog[key];
  if (!entry) return key;
  const list = Array.isArray(args) ? args : [args];
  const isPseudo = locale === 'pseudo';
  const col = isPseudo ? 1 : (LOCALE_COL[locale] ?? 0);
  const value = entry[col] ?? entry[0];
  const rendered = typeof value === 'function' ? value(...list) : value;
  return isPseudo ? pseudolocalize(rendered) : rendered;
}

export const formatNumber = (value, locale = activeLocale) => Number(value || 0).toLocaleString(locale === 'pseudo' ? 'en' : locale);
export const formatDate = (value, locale = activeLocale, options) => new Intl.DateTimeFormat(locale === 'pseudo' ? 'en' : locale, options).format(value instanceof Date ? value : new Date(value));
export const compareText = (a, b, locale = activeLocale) => String(a ?? '').localeCompare(String(b ?? ''), locale === 'pseudo' ? 'en' : locale);
export const localizeTitle = (rawTitle, locale = activeLocale) => {
  const key = FROZEN_TITLE_IDS[rawTitle];
  return key ? t(key, [], locale) : String(rawTitle ?? '');
};
export const localizeTemperament = (raw, locale = activeLocale) => {
  const key = `temp.${raw}`;
  return SHELL_STRINGS[key] ? t(key, [], locale) : String(raw ?? '');
};
export const localizeRibbon = (id, locale = activeLocale) => {
  const key = `ribbon.${id}`;
  return SHELL_STRINGS[key] ? t(key, [], locale) : String(id ?? '');
};

export function initLocale({ window: win = globalThis.window, document: doc = globalThis.document, storage = null, scope = LOCALE_SCOPE } = {}) {
  const store = storage || (() => { try { return win?.localStorage ?? null; } catch { return null; } })();
  const resolved = resolveLocale({ search: win?.location?.search || '', storage: store, scope });
  return setActiveLocale(resolved, { storage: store, document: doc, persist: false, scope });
}

export const localeLabel = (locale = activeLocale) => ALL_LOCALE_OPTIONS.find(option => option.id === locale)?.label || locale;

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 聲息與節奏's language field; none when the build offers one language.
export function localePickerMarkup(current = activeLocale, scope = LOCALE_SCOPE) {
  const options = localeOptions(scope);
  if (options.length < 2) return '';
  return `<label class="experience-field"><span>${escapeHtml(t('settings.locale'))}</span><select id="experience-locale">${options.map(option => `<option value="${option.id}" ${current === option.id ? 'selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}</select></label>`;
}
export const catalogKeys = () => Object.keys(SHELL_STRINGS);
