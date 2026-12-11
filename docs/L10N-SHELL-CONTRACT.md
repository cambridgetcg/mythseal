# Shell Localization & Locale Switcher Contract

**Owner:** `orchard-ios` (Seat 1 — VP Product UX, Shell & Mobile Release)  
**Source Commit:** `7750736` (`docs/I18N-PLAN.md` Wave 1: `zh-Hant` canonical source, `en`, `zh-Hans`)  
**Status:** Active (shipped live on the web in `v0.6.1`; earlier agent drafts labelled this `v0.6.2`, label retired per C31; LQA review by the owner before enabling store-level `.lproj`/`values-*` declarations per `docs/I18N-PLAN.md` §4.4 & §5.1). **Updated 2026-12-10** for the owner's Decision 27 (b) of 2026-12-09, built in PR #99: store builds show 繁體中文 only, and the web labels English and 简体中文 as previews (§4).

---

## 1. Runtime Architecture (`i18n.mjs`)

- **Zero dependencies:** Pure ES module using built-in `Intl.DateTimeFormat`, `Number.prototype.toLocaleString`, and `String.prototype.localeCompare`.
- **Device-local storage only (`shanhai.locale.v1`):** Per Owner decision (`docs/I18N-PLAN.md` §9 #6), language preference is strictly local to the device and never written into `profile`, `command-ledger`, or cloud snapshots.
- **Default stability & device-language handling:** Launches default to `'zh-Hant'` without auto-switching on `navigator.language`: `resolveLocale()` / `initLocale()` apply `?locale=` query → saved `shanhai.locale.v1` → `'zh-Hant'` on the web, and always `'zh-Hant'` on store builds (§4, Decision 27 (b)). `suggestDeviceLocale({ languages, nativePreferred })` is implemented and tested in `i18n.mjs` as a ready helper, but stays opt-in/unwired until the owner completes LQA review of non-`zh-Hant` locales.
- **Frozen save-identity protection (§3.6):** `localizeTitle(rawTitle, locale)` translates frozen save constants (`聽見萬聲`, `heard-all-voices`, `借得東風`) strictly at render time without mutating stored profile strings.
- **Typography (0 B font downloads, §9 #10):** `applyDocumentLocale(document, locale)` updates `<html lang>` (`zh-Hant`, `en`, `zh-Hans`, `en-XA`) and `<title>`. `:root:lang(zh-Hans)` and `:root:lang(en)` in `styles.css` switch system serif/sans stacks and disable excessive CJK `letter-spacing` / `vertical-rl` on Latin text.

## 2. Cross-Pod Extension API

Any pod (`mythseal-art`, `mythseal-steam`, `neon-android`) can register domain strings or use centralized formatters without editing `i18n.mjs`:

```js
import { registerCatalog, t, formatNumber, formatDate, compareText, localizeTitle } from './i18n.mjs';

registerCatalog({
  'cosmetic.playmat.celadon': ['哥窯冰裂', 'Song Ge-Ware Celadon', '哥窑冰裂'],
});
t('cosmetic.playmat.celadon');
```

## 3. Translation Provenance (`docs/I18N-PLAN.md` §4.2)

| Wave | Scope | Source Commit | Drafted | Method | LQA Status |
|---|---|---|---|---|---|
| Wave 1 (Shell) | Header, 5-tab Dock, Sanctuary Lobby, Settings (`SHELL_STRINGS`, 69 keys) | `7750736` | 2026-12-03 | Agent draft (`orchard-ios`) matching `docs/I18N-PLAN.md` §4.3 & §4.5 glossary | Automated unit + 302px–1440px Playwright layout audit passing; pending Founder LQA read-through before enabling `.lproj` store declarations |

*Updated 2026-12-10:* `SHELL_STRINGS` holds 100 keys at `main` `8bff1bf` (`catalogKeys()`). The 69 keys above are the count recorded for `7750736`.

## 4. Language scope: web and store (Decision 27 (b), 2026-12-09)

The owner decided on 2026-12-09 that store builds show 繁體中文 only until the owner reviews English and 简体中文, and that the web keeps them as a labelled preview (Decision 27 (b) in [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md#12-decisions-for-the-owner); conflict C21). PR #99 built it (merged 2026-12-10; not deployed).

- **One line decides it.** `i18n.mjs` declares `export const LOCALE_SCOPE = 'web';`. `LOCALE_SCOPES` maps `web` to `zh-Hant`, `en` and `zh-Hans`, and `store` to `zh-Hant` only. `localesFor(scope)` and `localeOptions(scope)` read it, and so do `resolveLocale`, `setActiveLocale` and `initLocale` through their `scope` option.
- **Store builds.** `tools/build.mjs` rewrites that one line to `'store'` for every store target (`native`, which Steam also packs, `ios` and `android`; `STORE_EDITS`). It stops if the line does not match exactly once, and `assertStoreLeavesOutStage` refuses a store bundle whose `i18n.mjs` does not carry the store scope. In the store scope:
  - the locale is always `zh-Hant`: a saved `shanhai.locale.v1` preference and `?locale=` are ignored;
  - the saved preference is left in storage as it is, never rewritten;
  - `localePickerMarkup()` returns nothing, so 聲息與節奏 has no language field.
- **The web.** The picker lists 繁體中文, "English (preview)" and "简体中文（预览）" (`localeOptions('web')`). `localeLabel()` returns the same labels, and the Stage takes its languages and labels from the same functions.
- **Release checks.** The Android release doctor, the AAB guard, `tools/steam-release.mjs verify-depots` and the Steam doctor check the shipped `i18n.mjs`. `tests/i18n.test.mjs` and `tests/store-builds.test.mjs` cover both scopes.
- **Store listings are separate.** Listing languages are Decision 28 (a): zh-Hant and English (U.K.).

## 5. Canonical English Terminology Glossary (C21)

Single English term list reconciling `i18n.mjs`, `docs/I18N-PLAN.md`, `stage/arena-stage.mjs`, and `docs/IOS-APP-STORE-V070.md` for owner LQA review under Decision 27 (b). Where a narrow 302 px UI slot enforces `displayUnits(label) <= 4.0` (at most 8 ASCII characters in `tests/i18n.test.mjs`), both the canonical full term and its approved short-slot label are listed explicitly so they do not drift silently.

| `zh-Hant` | `zh-Hans` | Canonical EN (full) | Short-slot EN | Runtime keys / usage & notes |
| --- | --- | --- | --- | --- |
| 萬象契 | 万象契 | **Mythseal** | — | Brand (`doc.title`, `brand.name`, `brand.sub`) |
| 執令者 | 执令者 | **Sealbearer** | — | `header.level`, `header.levelAria`, `lobby.kicker`, `lobby.greetingReturn` (canonical protagonist per Decision 30 (b); retired earlier `Bearer` shorthand) |
| 洞府 | 洞府 | **Sanctuary** | **Home** | Full: `header.homeAria`, `lobby.kicker`, Stage return (`Return to Sanctuary`). Short dock slot: `dock.home` (`Sanctuary` is 4.5 display units > 4.0 cap) |
| 遊歷 | 游历 | **Journey** | **Journey** | `dock.world`, `lobby.ctaStart`, `lobby.ctaContinue`, `settings.closeJourney` |
| 對弈 | 对弈 | **Arena** / **Match** | **Arena** | Tab: `dock.arena`. Action labels: `Match` (`lobby.ctaResume`, `settings.closeBattle`, `header.battleMenu`) or `Duel` (`lobby.footDefault`, `lobby.rulesFirst`) |
| 藏卡 | 藏卡 | **Collection** | **Cards** | Full: `lobby.ledgerCollection`, store copy. Short dock slot: `dock.bag` (`Collection` is 5.0 display units > 4.0 cap) |
| 市集 / 萬象集市 | 市集 / 万象集市 | **Market** / **Trading Post** | **Market** | Tab: `dock.market`. T0 server trading screen: `Trading Post` ([TRADING-POST-SCREEN.md](TRADING-POST-SCREEN.md)) |
| 金幣 | 金币 | **Coins** | **Coins** | `header.coins` (earned-only progression currency) |
| 靈砂 | 灵砂 | **Spirit Dust** | **Dust** | Full term in prose/glossary; compact header chip `header.dust` uses `Dust` |
| 仙丹 | 仙丹 | **Pills** | **Pills** | `settings.shortcuts` (`−/+ pills`), Stage rules, store copy (`12 Life. 12 Pills`); retired earlier `elixir` drift |
| 生命 | 生命 | **Life** | **Life** | Battle rules & store copy (`12 Life`) |
| 怒擊 | 怒击 | **Fury** | **Fury** | `settings.shortcuts` (`F fury`), battle/Stage toggle |
| 弈道 | 弈道 | **Rules** | **Rules** | `header.rules`, `lobby.rulesReview` |
| 聲息與節奏 | 声息与节奏 | **Sound & Pace** | — | `header.settings`, `settings.title` |
| 任務手札 | 任务手札 | **Quests** | **Quests** | `lobby.quests` |
| 霧隱渡口 | 雾隐渡口 | **Mist Gate** | — | `lobby.ctaMistFirst`, `lobby.footBlocked` |
| 弈席 | 弈席 | **Playmat** | — | `settings.playmat` (`Playmat Craft`), `settings.playmatAnnounce` |
| 卡背 | 卡背 | **Card Sleeve** | — | `settings.sleeve`, `settings.sleeveAnnounce` |
| 靈韻 | 灵韵 | **Temperament** | — | `passport.temperament` (`Fierce`, `Serene`, `Nimble`, `Arcane`, `Benevolent`, `Aloof`) |
| 圓滿 | 圆满 | **Mastery** | — | `passport.mastery` (`Mastery Tier N`) |
| 同行戰印 | 同行战印 | **Battle Ribbons** | — | `passport.ribbons` |

English and 简体中文 remain **web-only labelled previews** until the owner completes LQA review (Decision 27 (b)); store builds ship `zh-Hant` only. Character name formatting continues to follow the pinyin + epithet policy in [I18N-PLAN.md §4.5](I18N-PLAN.md#45-文學名稱與文化審閱).
