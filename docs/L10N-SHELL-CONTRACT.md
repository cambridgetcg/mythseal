# Shell Localization & Locale Switcher Contract (v0.6.2)

**Owner:** `orchard-ios` (Seat 1 — VP Product UX, Shell & Mobile Release)  
**Source Commit:** `7750736` (`docs/I18N-PLAN.md` Wave 1: `zh-Hant` canonical source, `en`, `zh-Hans`)  
**Status:** Active (v0.6.2 foundation merged for live shell/dock/header/lobby/settings; LQA review by Founder Yu before enabling store-level `.lproj`/`values-*` declarations per `docs/I18N-PLAN.md` §4.4 & §5.1).

---

## 1. Runtime Architecture (`i18n.mjs`)

- **Zero dependencies:** Pure ES module using built-in `Intl.DateTimeFormat`, `Number.prototype.toLocaleString`, and `String.prototype.localeCompare`.
- **Device-local storage only (`shanhai.locale.v1`):** Per Owner decision (`docs/I18N-PLAN.md` §9 #6), language preference is strictly local to the device and never written into `profile`, `command-ledger`, or cloud snapshots.
- **Default stability:** Launches default to `'zh-Hant'` until the player selects a locale in `聲息與節奏` (`#experience-locale`) or passes `?locale=en|zh-Hans|zh-Hant|pseudo` for testing/LQA.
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
