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
    assert.equal(localeLabel('en'), 'English');
    assert.match(gameDockMarkup('home', profile), /<span>Home<\/span>.*<span>Journey<\/span>.*<span>Arena<\/span>.*<span>Cards<\/span>.*<span>Market<\/span>/);
    assert.match(gameHeaderMarkup({ profile, screen: 'home', sound: false, accountButton: '' }), /Bearer · Lv\.1/);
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
