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

test('§6.9 retention list (review P1) and the shelf as the system runs it (review C5), in both languages', () => {
  const page = read('privacy.html');
  const [zh, en] = page.split('<h2>The iOS and Android apps</h2>');
  // Web device cookie, 1 year, outliving account deletion.
  assert.match(zh, /__Host-mythseal-device[^<]*1 年[^<]*帳戶刪除後仍留在瀏覽器/);
  assert.match(en, /__Host-mythseal-device[^<]*1 year[^<]*after account deletion/);
  // AuthGuard: keyed counters 24-48 h; known-device records 400 days after last use; intents 30 days.
  assert.match(zh, /24 至 48 小時/);
  assert.match(en, /24 to 48 hours/);
  assert.match(zh, /最後使用後 400 日/);
  assert.match(en, /400 days after last use/);
  assert.match(zh, /未完成的刪除要求最多保留 30 日/);
  assert.match(en, /unfinished deletion request is kept for at most 30 days/);
  // Idle session rows 90 days; erasure list 10 days; receipts 2 years; backups and owner dumps 7 days; vendor logs.
  assert.match(zh, /閒置 90 日/);
  assert.match(en, /90 days without use/);
  assert.match(zh, /保留 10 日/);
  assert.match(en, /for 10 days/);
  assert.match(zh, /刪除收據保留 2 年/);
  assert.match(en, /receipt for 2 years/);
  assert.match(zh, /最多保留 7 日/);
  assert.match(en, /at most 7 days/);
  assert.match(zh, /Supabase 的登入及 API 紀錄、Resend 的寄件紀錄/);
  assert.match(en, /Supabase sign-in and API logs and Resend send logs/);
  // The pending-deletion record this device keeps (account-client.mjs PENDING_DELETION_KEY).
  assert.match(zh, /此裝置會保存該刪除要求的隨機編號及帳戶內部編號/);
  assert.match(en, /this device keeps the request's random id and the account's internal id/);
  // C5: shelf copies are offered for 30 days and then removed by a scheduled clean-up, not "kept 30 days" exactly.
  assert.match(zh, /30 日內可在遊戲內恢復；期滿後不再提供，並由至少每月執行一次的定期清理刪除/);
  assert.match(en, /restorable in the game for 30 days; after that they are no longer offered and are deleted by a scheduled clean-up that runs at least once a month/);
  assert.doesNotMatch(page, /跨裝置取代時自動保留 30 日|replaced cross-device copy kept on your 30-day shelf/);
  // Phase 3/4 controls show only where the Worker offers them (review L2), so the page says how to ask otherwise.
  assert.match(zh, /這些功能在旅程閣開放後才會在遊戲內顯示/);
  assert.match(en, /These controls appear in the game once the Journey Archive offers them/);
});
