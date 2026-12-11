import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  LOCALE_KEY,
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  LOCALE_OPTIONS,
  FROZEN_TITLE_IDS,
  SHELL_STRINGS,
  normalizeLocale,
  suggestDeviceLocale,
  resolveLocale,
  pseudolocalize,
  displayUnits,
  getActiveLocale,
  setActiveLocale,
  applyDocumentLocale,
  t,
  formatNumber,
  formatDate,
  compareText,
  localizeTitle,
  registerCatalog,
  initLocale,
  localeLabel,
  catalogKeys,
  LOCALE_SCOPE,
  LOCALE_SCOPES,
  localesFor,
  localeOptions,
  localePickerMarkup,
} from '../i18n.mjs';
import { gameHeaderMarkup, gameDockMarkup, lobbyMarkup } from '../navigation-ui.mjs';
import { createProfile } from '../progression.mjs';
import { PUBLIC_FILES, NATIVE_EXCLUDED } from '../tools/build.mjs';

test('normalizeLocale maps BCP-47 Chinese and English variants cleanly and gates pseudo mode', () => {
  assert.equal(normalizeLocale('zh-Hant'), 'zh-Hant');
  assert.equal(normalizeLocale('zh-TW'), 'zh-Hant');
  assert.equal(normalizeLocale('zh-HK'), 'zh-Hant');
  assert.equal(normalizeLocale('zh_MO'), 'zh-Hant');
  assert.equal(normalizeLocale('zh'), 'zh-Hant');
  assert.equal(normalizeLocale('zh-Hans'), 'zh-Hans');
  assert.equal(normalizeLocale('zh-CN'), 'zh-Hans');
  assert.equal(normalizeLocale('zh-SG'), 'zh-Hans');
  assert.equal(normalizeLocale('en'), 'en');
  assert.equal(normalizeLocale('en-GB'), 'en');
  assert.equal(normalizeLocale('en-US'), 'en');
  assert.equal(normalizeLocale('ja-JP'), null);
  assert.equal(normalizeLocale('pseudo'), null);
  assert.equal(normalizeLocale('pseudo', { allowPseudo: true }), 'pseudo');
  assert.equal(normalizeLocale('en-XA', { allowPseudo: true }), 'pseudo');
  assert.equal(normalizeLocale(''), null);
  assert.equal(normalizeLocale(null), null);
});

test('suggestDeviceLocale and resolveLocale respect priority: query > device storage > default', () => {
  assert.equal(suggestDeviceLocale({ nativePreferred: 'zh-CN', languages: ['en-US'] }), 'zh-Hans');
  assert.equal(suggestDeviceLocale({ languages: ['fr-FR', 'en-GB', 'zh-TW'] }), 'en');
  assert.equal(suggestDeviceLocale({ languages: ['ja-JP'] }), DEFAULT_LOCALE);

  const memory = new Map();
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  assert.equal(resolveLocale({ storage }), DEFAULT_LOCALE);
  storage.setItem(LOCALE_KEY, 'en');
  assert.equal(resolveLocale({ storage }), 'en');
  assert.equal(resolveLocale({ search: '?locale=zh-Hans', storage }), 'zh-Hans');
  assert.equal(resolveLocale({ search: '?locale=pseudo', storage }), 'pseudo');
  assert.equal(resolveLocale({ search: '?locale=unknown', storage }), 'en');
});

test('every catalog entry resolves cleanly across zh-Hant, en, zh-Hans, and pseudo without missing values', () => {
  const keys = catalogKeys();
  assert.ok(keys.length >= 60, `expected >= 60 shell keys, got ${keys.length}`);
  assert.deepEqual([...SUPPORTED_LOCALES], ['zh-Hant', 'en', 'zh-Hans']);
  assert.deepEqual(LOCALE_OPTIONS.map(o => o.id), ['zh-Hant', 'en', 'zh-Hans']);
  for (const key of keys) {
    const entry = SHELL_STRINGS[key];
    assert.ok(Array.isArray(entry) && entry.length >= 2, `${key} defines at least zh-Hant and en`);
    for (const locale of [...SUPPORTED_LOCALES, 'pseudo']) {
      const rendered = t(key, [3, '金幣', 20], locale);
      assert.equal(typeof rendered, 'string', `${key} (${locale})`);
      assert.ok(rendered.length > 0, `${key} (${locale}) must be non-empty`);
    }
  }
  assert.equal(t('unknown.key'), 'unknown.key');
});

test('dock labels respect narrow 302px display-unit budget in all supported locales', () => {
  for (const locale of SUPPORTED_LOCALES) {
    for (const id of ['home', 'world', 'arena', 'bag', 'market']) {
      const label = t(`dock.${id}`, [], locale);
      assert.ok(displayUnits(label) <= 4.0, `${locale} dock.${id} "${label}" exceeds 4.0 display units (${displayUnits(label)})`);
    }
  }
  assert.equal(displayUnits('洞府'), 2);
  assert.equal(displayUnits('Journey'), 3.5);
});

test('frozen save-identity titles translate on display without mutating stored constants', () => {
  assert.equal(FROZEN_TITLE_IDS['聽見萬聲'], 'title.heard-all-voices');
  assert.equal(FROZEN_TITLE_IDS['借得東風'], 'title.borrowed-east-wind');
  assert.equal(localizeTitle('聽見萬聲', 'zh-Hant'), '聽見萬聲');
  assert.equal(localizeTitle('聽見萬聲', 'en'), 'Listener of Myriad Voices');
  assert.equal(localizeTitle('heard-all-voices', 'en'), 'Listener of Myriad Voices');
  assert.equal(localizeTitle('聽見萬聲', 'zh-Hans'), '听见万声');
  assert.equal(localizeTitle('借得東風', 'en'), 'Bearer of the East Wind');
  assert.equal(localizeTitle('自訂稱號', 'en'), '自訂稱號');
});

test('pseudolocalize preserves HTML tags while expanding visible copy and formatters respect locale', () => {
  const pseudo = pseudolocalize('Sanctuary <span aria-hidden="true">·</span> Lv.1');
  assert.ok(pseudo.includes('<span aria-hidden="true">'), 'HTML tags preserved intact');
  assert.ok(pseudo.startsWith('[') && pseudo.endsWith('·…]'));
  assert.equal(formatNumber(12345, 'en'), '12,345');
  assert.equal(typeof formatDate('2026-12-03T00:00:00Z', 'en', { timeZone: 'UTC' }), 'string');
  assert.equal(compareText('a', 'b', 'en') < 0, true);
  registerCatalog({ 'test.ext': ['測試', 'Test', '测试'] });
  assert.equal(t('test.ext', [], 'en'), 'Test');
  assert.equal(t('test.ext', [], 'zh-Hans'), '测试');
});

test('setActiveLocale persists only to device storage (shanhai.locale.v1), updates <html lang>, and renders shell in zh-Hant/en/zh-Hans', () => {
  const memory = new Map();
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const doc = { documentElement: { lang: 'zh-Hant', dataset: {} }, title: '' };
  const profile = createProfile({ now: '2026-12-03T08:00:00.000Z' });
  const cardStub = () => '<div class="card"></div>';
  try {
    setActiveLocale('zh-Hant', { storage, document: doc });
    assert.equal(getActiveLocale(), 'zh-Hant');
    assert.equal(doc.documentElement.lang, 'zh-Hant');
    assert.equal(doc.title, '萬象契 · Mythseal');
    assert.equal(memory.get(LOCALE_KEY), 'zh-Hant');
    assert.match(gameDockMarkup('home', profile), /<span>洞府<\/span>.*<span>遊歷<\/span>.*<span>對弈<\/span>.*<span>藏卡<\/span>.*<span>市集<\/span>/);
    assert.match(gameHeaderMarkup({ profile, screen: 'home', sound: false, accountButton: '' }), /執令者 · Lv\.1/);

    setActiveLocale('en', { storage, document: doc });
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.title, 'Mythseal · 萬象契');
    assert.equal(localeLabel('en'), 'English (preview)');
    assert.match(gameDockMarkup('home', profile), /<span>Home<\/span>.*<span>Journey<\/span>.*<span>Arena<\/span>.*<span>Cards<\/span>.*<span>Market<\/span>/);
    assert.match(gameHeaderMarkup({ profile, screen: 'home', sound: false, accountButton: '' }), /Sealbearer · Lv\.1/);
    assert.match(lobbyMarkup(profile, cardStub), /Begin Journey/);

    setActiveLocale('zh-Hans', { storage, document: doc });
    assert.equal(doc.documentElement.lang, 'zh-Hans');
    assert.match(gameDockMarkup('home', profile), /<span>洞府<\/span>.*<span>游历<\/span>.*<span>对弈<\/span>.*<span>藏卡<\/span>.*<span>市集<\/span>/);
    assert.match(lobbyMarkup(profile, cardStub), /启程游历/);

    // Pseudo mode never writes to device storage
    setActiveLocale('pseudo', { storage, document: doc });
    assert.equal(doc.documentElement.lang, 'en-XA');
    assert.equal(memory.get(LOCALE_KEY), 'zh-Hans', 'pseudo locale is QA-only and never persisted');

    // initLocale honors query string without mutating storage
    assert.equal(initLocale({ window: { location: { search: '?locale=en' } }, document: doc, storage }), 'en');
    assert.equal(memory.get(LOCALE_KEY), 'zh-Hans');

    applyDocumentLocale(doc, 'zh-Hant');
    assert.equal(doc.documentElement.lang, 'zh-Hant');
  } finally {
    setActiveLocale(DEFAULT_LOCALE);
  }
});

test('i18n.mjs is allowlisted for Web and Native store builds and excluded from NATIVE_EXCLUDED', () => {
  assert.ok(PUBLIC_FILES.includes('i18n.mjs'), 'i18n.mjs is allowlisted in hosting/public-assets.json');
  assert.equal(NATIVE_EXCLUDED.includes('i18n.mjs'), false, 'i18n.mjs ships inside offline native builds');
  const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(styles, /:root:lang\(zh-Hans\)/);
  assert.match(styles, /:root:lang\(en\)/);
  const viewport = readFileSync(new URL('../viewport.css', import.meta.url), 'utf8');
  assert.match(viewport, /\.scene-world \.story-dispatch/);
});

test('the web offers 繁體中文 with English and 简体中文 labelled as a preview (Decision 27 (b))', () => {
  assert.equal(LOCALE_SCOPE, 'web', 'the source is the web build; tools/build.mjs rewrites it for store builds');
  assert.deepEqual([...localesFor('web')], ['zh-Hant', 'en', 'zh-Hans']);
  assert.deepEqual(LOCALE_OPTIONS.map(option => [option.id, option.label]), [
    ['zh-Hant', '繁體中文'],
    ['en', 'English (preview)'],
    ['zh-Hans', '简体中文（预览）'],
  ]);
  assert.deepEqual(LOCALE_OPTIONS.filter(option => option.preview).map(option => option.id), ['en', 'zh-Hans'], 'only English and 简体 are previews');
  try {
    setActiveLocale('zh-Hant');
    const picker = localePickerMarkup('en');
    assert.match(picker, /^<label class="experience-field"><span>語言<\/span><select id="experience-locale">/);
    assert.equal(picker.match(/<option /g).length, 3);
    assert.match(picker, /<option value="zh-Hant" >繁體中文<\/option>/);
    assert.match(picker, /<option value="en" selected>English \(preview\)<\/option>/);
    assert.match(picker, /<option value="zh-Hans" >简体中文（预览）<\/option>/);
    assert.equal(localeLabel('zh-Hans'), '简体中文（预览）');
  } finally {
    setActiveLocale(DEFAULT_LOCALE);
  }
});

test('store scope offers 繁體中文 only: no picker, and no query, saved choice or setter changes it (Decision 27 (b))', () => {
  assert.deepEqual(LOCALE_SCOPES.store, ['zh-Hant']);
  assert.deepEqual(localeOptions('store').map(option => option.id), ['zh-Hant']);
  assert.deepEqual([...localesFor('unknown-scope')], ['zh-Hant'], 'an unknown scope falls back to the narrowest');
  assert.equal(localePickerMarkup('zh-Hant', 'store'), '', 'no language switch at all');
  assert.equal(localePickerMarkup('en', 'store'), '');

  const memory = new Map([[LOCALE_KEY, 'en']]);
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const doc = { documentElement: { lang: 'en', dataset: {} }, title: '' };
  try {
    assert.equal(resolveLocale({ storage, scope: 'store' }), 'zh-Hant', 'a saved English preference is ignored');
    assert.equal(resolveLocale({ search: '?locale=zh-Hans', storage, scope: 'store' }), 'zh-Hant', 'so is ?locale=');
    assert.equal(resolveLocale({ search: '?locale=pseudo', storage, scope: 'store' }), 'zh-Hant', 'and the QA pseudo-locale');
    assert.equal(resolveLocale({ storage, defaultLocale: 'en', scope: 'store' }), 'zh-Hant');
    assert.equal(initLocale({ window: { location: { search: '?locale=en' } }, document: doc, storage, scope: 'store' }), 'zh-Hant');
    assert.equal(getActiveLocale(), 'zh-Hant');
    assert.equal(doc.documentElement.lang, 'zh-Hant');
    assert.equal(doc.title, '萬象契 · Mythseal');
    assert.equal(setActiveLocale('en', { storage, document: doc, scope: 'store' }), 'zh-Hant');
    assert.equal(setActiveLocale('pseudo', { storage, document: doc, scope: 'store' }), 'zh-Hant');
    assert.equal(doc.documentElement.lang, 'zh-Hant');
    assert.equal(memory.get(LOCALE_KEY), 'en', 'the saved preference is left as it was, for a later build that offers it again');
    assert.equal(t('dock.home'), '洞府');
  } finally {
    setActiveLocale(DEFAULT_LOCALE);
  }
});

test('the web scope still honours a saved or queried choice among its three languages, and refuses anything else', () => {
  const memory = new Map();
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  try {
    assert.equal(setActiveLocale('ja', { storage, scope: 'web' }), DEFAULT_LOCALE);
    assert.equal(setActiveLocale('zh-CN', { storage, scope: 'web' }), 'zh-Hans');
    assert.equal(memory.get(LOCALE_KEY), 'zh-Hans');
    assert.equal(resolveLocale({ storage, scope: 'web' }), 'zh-Hans');
  } finally {
    setActiveLocale(DEFAULT_LOCALE);
  }
});

test('app.mjs renders 聲息與節奏\'s language field only through localePickerMarkup', () => {
  const app = readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
  assert.equal(app.split('localePickerMarkup(curLocale)').length - 1, 1, 'the settings dialog asks i18n.mjs for the field');
  assert.doesNotMatch(app, /LOCALE_OPTIONS/, 'and builds no picker of its own');
  assert.equal(app.split('experience-locale').length - 1, 2, 'its change and focus handlers only (the select comes from i18n.mjs)');
});

test('C13: app.mjs is the sole localized cosmetic picker and settings.sleeve carries an explicit zh-Hans entry', () => {
  assert.deepEqual(SHELL_STRINGS['settings.sleeve'], ['卡牌卡背', 'Card Sleeve', '卡牌卡背']);
  assert.equal(t('settings.sleeve', [], 'zh-Hant'), '卡牌卡背');
  assert.equal(t('settings.sleeve', [], 'en'), 'Card Sleeve');
  assert.equal(t('settings.sleeve', [], 'zh-Hans'), '卡牌卡背');

  const app = readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
  const stage = readFileSync(new URL('../sanctuary-stage.mjs', import.meta.url), 'utf8');
  assert.match(app, /id="experience-playmat"/, 'app.mjs renders the localized playmat picker');
  assert.match(app, /id="experience-sleeve"/, 'app.mjs renders the localized sleeve picker');
  assert.doesNotMatch(stage, /craft-picker-panel|craft-settings-tabs|mountCraftPickerInSettings/, 'sanctuary-stage.mjs mounts no duplicate cosmetic picker');
});

test('C21: English shell strings follow the canonical glossary (Sealbearer, Sanctuary, Pills, short-slot dock labels)', () => {
  assert.equal(t('header.level', [3], 'en'), 'Sealbearer · Lv.3');
  assert.equal(t('header.levelAria', [3], 'en'), 'Sealbearer · Lv.3, view details');
  assert.match(t('lobby.kicker', [3], 'en'), /Sanctuary .* Sealbearer Lv\.3/);
  assert.equal(t('lobby.greetingReturn', [], 'en'), 'Welcome back, Sealbearer.');
  assert.equal(t('header.homeAria', [], 'en'), 'Mythseal · Return to Sanctuary');
  assert.match(t('settings.shortcuts', [], 'en'), /pills/i);
  assert.doesNotMatch(t('settings.shortcuts', [], 'en'), /elixir/i);
  assert.equal(t('header.dust', [], 'en'), 'Dust');
  assert.equal(t('lobby.ledgerCollection', [], 'en'), 'Collection');
  assert.deepEqual(
    ['home', 'world', 'arena', 'bag', 'market'].map(id => t(`dock.${id}`, [], 'en')),
    ['Home', 'Journey', 'Arena', 'Cards', 'Market'],
  );
  // Ensure no bare "Bearer ·" shorthand remains anywhere in SHELL_STRINGS en entries.
  for (const key of catalogKeys()) {
    const rendered = t(key, [1, 'Coins', 10], 'en');
    assert.doesNotMatch(rendered, /\bBearer\s*·/, `${key} must use Sealbearer, not bare Bearer`);
  }
});
