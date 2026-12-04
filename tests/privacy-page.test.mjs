// privacy.html is the published privacy policy in Mindicraft Limited's name
// (https://mythseal.com/privacy.html, deployed 2026-12-01 in v0.5.2). These checks verify
// required disclosures, keep placeholders and other companies' details out, and ensure the
// in-app rules link matches the allowlisted page.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const PLACEHOLDER = /待確認|TO CONFIRM/;

test('the privacy page names Mindicraft Limited with verified details and no placeholders', () => {
  const page = read('privacy.html');
  assert.match(page, /<html lang="zh-Hant">/);
  assert.match(page, /Mindicraft Limited/);
  assert.match(page, /13782045/, 'company number');
  assert.match(page, /St\. Johns Innovation Centre.*CB4 0WS/, 'Companies House registered office');
  assert.match(page, /mailto:hello@mindicraft\.com/, 'verified Mindicraft contact email');
  assert.doesNotMatch(page, PLACEHOLDER, 'no leftover placeholders');
  assert.doesNotMatch(page, /Cambridge TCG|15680297|ZB838338|cambridgetcg\.com/, 'no other company\'s details');
  assert.doesNotMatch(page, /ICO 登記 Z|registration Z[A-Z]\d/, 'no unissued ICO number');
  for (const heading of ['手機版', 'The iOS and Android apps', '網頁版帳戶', 'Website accounts']) assert.ok(page.includes(heading), heading);
  assert.doesNotMatch(page, /<script/i, 'no scripts (CSP script-src self, and nothing to run)');
  assert.doesNotMatch(page, /\s(?:src|href)="https?:/i, 'no external resources');
  assert.match(page, /href="index\.html"/, 'a way back into the game');
});

test('the app data wording covers device backups, the native copy and exports', () => {
  const page = read('privacy.html');
  // "Stored only on your device" was wrong: iCloud and computer backups include app data.
  assert.doesNotMatch(page, /stored only on your device|只儲存在你的裝置/);
  assert.match(page, /iCloud Backup, a computer backup/);
  assert.match(page, /iCloud 備份、電腦備份/);
  assert.match(page, /keeps a copy of your journey in its own files/);
  assert.match(page, /When you export a journey file, you decide where it is saved/);
});

test('a page with placeholders is not served, and the app links only a served page', () => {
  const served = JSON.parse(read('hosting/public-assets.json')).includes('privacy.html');
  assert.ok(served, 'privacy.html is in the public allowlist');
  assert.doesNotMatch(read('privacy.html'), PLACEHOLDER, 'no placeholders in served privacy.html');
  const app = read('app.mjs');
  const url = app.match(/^const PRIVACY_URL=(null|'[^']*');$/m);
  assert.ok(url, 'app.mjs names the privacy address in one place');
  assert.match(app, /function rulesModal\([^)]*\)[\s\S]*?\$\{PRIVACY_URL\?`<p class="rules-privacy"><a href="\$\{PRIVACY_URL\}">/, 'the rules dialog links that address');
  assert.match(url[1], /^'https:\/\/mythseal\.com\/privacy\.html'$/, 'the deployed page, over https');
});

test('PR0.4 & §6.9: privacy page covers UK complaints route, ICO right to complain, in-game deletion, and younger players', () => {
  const page = read('privacy.html');
  assert.match(page, /Information Commissioner's Office/, 'names the UK ICO');
  assert.match(page, /ico\.org\.uk/, 'gives ICO plain-text reference without external href');
  assert.match(page, /英國資訊專員公署/, 'zh-Hant ICO reference');
  assert.match(page, /within one month/, 'states UK GDPR/DUAA one-month response window');
  assert.match(page, /permanently delete your account/, 'documents in-game account deletion');
  assert.match(page, /永久刪除帳戶/, 'zh-Hant in-game account deletion');
  assert.match(page, /Plain-language summary for younger players/, 'OD15 younger players summary (EN)');
  assert.match(page, /給年青玩家的簡明說明/, 'OD15 younger players summary (zh-Hant)');
});
