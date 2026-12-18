import { snapshotSummary, SNAPSHOT_VERSION } from './cloud-save.mjs';
import { ACCOUNT_ERROR_MESSAGES, APP_STORE_URL } from './account-client.mjs';

const safe = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const number = value => Number.isFinite(value) ? value.toLocaleString('zh-Hant') : '—';
const disabled = condition => condition ? ' disabled' : '';
// accountFeatures absent (older Worker): every Phase 3/4 control stays hidden.
const feature = (state, name) => state.accountFeatures?.[name] === true;
const deletionInDoubt = state => Boolean(state.pendingDeletionId && state.deletionInDoubt);
const pollButton = state => `<button type="button" class="account-text-button" data-action="account-poll-deletion"${disabled(state.busy)}>查詢刪除狀態</button>`;
const pendingDeletionMarkup = state => deletionInDoubt(state)
  ? `<p class="account-message">尚有未確認結果的帳戶刪除要求。${pollButton(state)}</p>` : '';
const seal = '<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M24 3 43 14v20L24 45 5 34V14Z" fill="currentColor" fill-opacity=".1"/><path d="m24 9.5 12.5 7.2v14.6L24 38.5 11.5 31.3V16.7Z" stroke-opacity=".55"/><path d="M17.5 19.5h13M17.5 28.5h13M24 15.5v17"/><path d="M24 20.5 27.5 24 24 27.5 20.5 24Z" fill="currentColor" fill-opacity=".28"/></svg>';
const authSteps = step => `<div class="account-auth-steps" aria-hidden="true"><span class="${step === 1 ? 'is-active' : 'is-done'}"><b>1</b> 輸入電郵</span><i></i><span class="${step === 2 ? 'is-active' : ''}"><b>2</b> 六位驗證碼</span></div>`;

const DEVICE_LABELS = {
  iphone: 'iPhone',
  ipad: 'iPad',
  'safari-mac': 'Mac · Safari',
  'chrome-mac': 'Mac · Chrome',
  'web-browser': '網頁瀏覽器',
  'android-device': 'Android 裝置',
  'desktop-app': '桌面版',
};
const PLATFORM_LABELS = { web: '網頁', ios: 'iOS', android: 'Android', desktop: '桌面' };
const SHELF_REASON_LABELS = { replaced: '跨裝置取代保留', chooser: '恢復前保留', first_sign_in: '首次登入保留' };

function deviceLabel(code, platform) {
  return DEVICE_LABELS[code] || PLATFORM_LABELS[platform] || '舊版裝置';
}

function bytesLabel(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MiB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

function localSummary(profile) {
  return { cards: profile?.instances?.length || 0, coins: profile?.coins || 0, dust: profile?.dust || 0, xp: profile?.xp || 0, decks: profile?.deckSlots?.length || 0, played: profile?.stats?.played || 0, won: profile?.stats?.won || 0 };
}

function statsMarkup(summary) {
  return `<dl class="account-stats">${[['cards', '卡牌'], ['coins', '金幣'], ['dust', '靈砂'], ['xp', '修為'], ['decks', '牌組'], ['played', '完成對局']].map(([key, label]) => `<div><dt>${label}</dt><dd>${number(summary[key])}</dd></div>`).join('')}</dl>`;
}

function updatedLabel(value) {
  return new Intl.DateTimeFormat('zh-Hant', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function deleteAccountConfirmationMarkup(state) {
  const stepUpForm = state.stepUpRequired
    ? `<div class="account-stepup"><p>請先以電郵確認碼驗證是你本人。</p>${state.stepUpCodeSent
      ? `<form data-account-form="step-up"><label for="account-stepup-code">六位確認碼</label><input id="account-stepup-code" name="stepUpCode" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" placeholder="六位數字" value="${safe(state.stepUpDraft)}" required${disabled(state.busy)}><button type="submit" class="account-action gold"${disabled(state.busy)}>${state.busy === 'step-up-verify' ? '驗證中…' : '驗證確認碼'}</button></form>`
      : ''}<button type="button" class="account-text-button" data-action="account-stepup-otp"${disabled(state.busy)}>${state.busy === 'step-up-otp' ? '寄送中…' : state.stepUpCodeSent ? '重新寄送確認碼' : '寄送電郵確認碼'}</button></div>`
    : '';
  return `<section class="account-confirmation" role="alertdialog" aria-labelledby="account-confirm-heading" aria-describedby="account-confirm-copy"><h3 id="account-confirm-heading">永久刪除萬象契帳戶？</h3><p id="account-confirm-copy">此操作會立即刪除你的帳戶、所有雲端備份及 30 日暫存架紀錄。雲端服務商的加密備份將於 7 日內自然過期。此裝置上的旅程不會受影響；${feature(state, 'export') ? '建議先下載帳戶資料留底。' : ''}</p><label class="account-checkbox"><input type="checkbox" data-action="account-toggle-erase-local"${state.eraseLocalOnDelete ? ' checked' : ''}${disabled(state.busy)}> 同時清除此裝置上的本機旅程（預設不勾選）</label>${stepUpForm}<div class="account-actions">${feature(state, 'export') ? `<button type="button" class="account-action" data-action="account-export"${disabled(state.busy)}>先下載帳戶資料</button>` : ''}<button type="button" class="account-action danger" data-action="account-delete-account"${disabled(state.busy)}>${state.busy === 'delete-account' ? '刪除中…' : '確認永久刪除帳戶'}</button><button type="button" class="account-action" data-action="account-cancel-confirmation"${disabled(state.busy)}>保留帳戶</button></div>${deletionInDoubt(state) ? pollButton(state) : ''}</section>`;
}

const restoreCopy = c => `此裝置目前的進度會被${c.older ? ` ${safe(updatedLabel(c.updatedAt))} 的舊版旅程（v${safe(c.snapshotVersion)}）` : ''}取代。恢復前會先${c.shelve ? '嘗試把此裝置的旅程收入 30 日暫存架，並' : ''}保留一份回復副本，請確認兩份旅程的內容。`;

function confirmationMarkup(state) {
  if (!state.confirmation) return '';
  if (state.confirmation.action === 'delete-account') return feature(state, 'deletion') ? deleteAccountConfirmationMarkup(state) : '';
  const restore = state.confirmation.action === 'restore';
  return `<section class="account-confirmation" role="alertdialog" aria-labelledby="account-confirm-heading" aria-describedby="account-confirm-copy"><h3 id="account-confirm-heading">${restore ? state.confirmation.older ? '將此裝置恢復至較早的雲端旅程？' : '將此裝置恢復至雲端旅程？' : '刪除這份雲端備份？'}</h3><p id="account-confirm-copy">${restore ? restoreCopy(state.confirmation) : '雲端的這份旅程將被刪除。此裝置的卡牌與進度會保留，之後仍可重新備份。'}</p><div class="account-actions"><button type="button" class="account-action ${restore ? 'gold' : 'danger'}" data-action="account-${restore ? 'restore' : 'delete'}"${disabled(state.busy)}>${state.busy ? '處理中…' : restore ? '確認恢復旅程' : '確認刪除備份'}</button><button type="button" class="account-action" data-action="account-cancel-confirmation"${disabled(state.busy)}>保留現狀</button></div></section>`;
}

const SESSIONS_NOTE = '如有疑慮，請按「登出其他裝置」。';

function sessionsMarkup(state) {
  if (!feature(state, 'sessions') || !Array.isArray(state.sessions)) return '';
  if (state.sessions.length === 0) return `<div class="account-subpanel"><h3>已登入裝置</h3><p class="account-fine-print">旅程閣未有記錄任何登入（連此裝置也未列出），未能說明其他裝置是否仍然登入。${SESSIONS_NOTE}</p></div>`;
  return `<div class="account-subpanel"><h3>已登入裝置</h3><ul class="account-list">${state.sessions.map(s => `<li><span><strong>${safe(deviceLabel(s.device, s.platform))}</strong>${s.current ? '（此裝置）' : ''} · 最後使用 ${safe(updatedLabel(s.lastSeenAt))}</span>${s.current ? '' : `<button type="button" class="account-text-button danger" data-action="account-revoke-session" data-id="${safe(s.id)}"${disabled(state.busy)}>登出此裝置</button>`}</li>`).join('')}</ul><p class="account-fine-print">清單只列出旅程閣記錄到的登入；${SESSIONS_NOTE}</p></div>`;
}

function shelfMarkup(state, pending) {
  if (!feature(state, 'shelf') || !Array.isArray(state.shelf)) return '';
  const meter = `<p class="account-fine-print">30 日暫存架容量：${bytesLabel(state.shelfUsed)} / ${bytesLabel(state.shelfMax)}</p>`;
  if (state.shelf.length === 0) return `<div class="account-subpanel"><h3>30 日暫存架</h3>${meter}<p class="account-fine-print">暫存架目前為空。被取代的旅程會保留 30 日。</p></div>`;
  return `<div class="account-subpanel"><h3>30 日暫存架</h3>${meter}<ul class="account-list">${state.shelf.map(item => `<li><span><strong>v${safe(item.format)} · ${safe(SHELF_REASON_LABELS[item.reason] || '暫存副本')}</strong>（${bytesLabel(item.bytes)} · 保留至 ${safe(updatedLabel(item.expiresAt))}）</span><span><button type="button" class="account-text-button" data-action="account-shelf-restore" data-id="${safe(item.id)}"${disabled(state.busy || pending || state.newerFormat)}>恢復</button> <button type="button" class="account-text-button danger" data-action="account-shelf-delete" data-id="${safe(item.id)}"${disabled(state.busy || state.upgradeRequired)}>丟棄</button></span></li>`).join('')}</ul></div>`;
}

function controlsMarkup(state, pending) {
  const buttons = [['sessions', 'load-sessions', '裝置與登入紀錄'], ['shelf', 'load-shelf', '30 日暫存架'], ['export', 'export', '下載帳戶資料'], [null, 'logout-others', '登出其他裝置'], ['deletion', 'confirm-delete-account', '刪除帳戶']]
    .map(([name, action, label]) => !name || feature(state, name) ? `<button type="button" class="account-text-button${name === 'deletion' ? ' danger' : ''}" data-action="account-${action}"${disabled(state.busy)}>${label}</button>` : '').join('');
  const dialogOpen = state.confirmation?.action === 'delete-account' && feature(state, 'deletion');
  return `<div class="account-controls">${dialogOpen ? '' : pendingDeletionMarkup(state)}<div class="account-actions">${buttons}</div>${sessionsMarkup(state)}${shelfMarkup(state, pending)}</div>`;
}

function olderBackupsMarkup(state, pending) {
  if (!Array.isArray(state.olderBackups) || state.olderBackups.length === 0) return '';
  const blocked = Boolean(state.busy || pending || !state.cloudLoaded || state.conflict || state.newerFormat);
  return `<div class="account-subpanel"><h3>較早的雲端備份</h3><ul class="account-list">${state.olderBackups.map(entry => `<li><span><strong>舊版旅程（v${safe(entry.version)}）</strong> · 備份於 <time datetime="${safe(entry.updatedAt)}">${safe(updatedLabel(entry.updatedAt))}</time>${entry.writerCode || entry.writerPlatform ? ` · 來源：${safe(deviceLabel(entry.writerCode, entry.writerPlatform))}` : ''} · 卡牌 ${number(entry.summary?.cards)} · 金幣 ${number(entry.summary?.coins)} · 完成對局 ${number(entry.summary?.played)}</span><button type="button" class="account-text-button" data-action="account-confirm-restore-older" data-id="${safe(entry.version)}"${disabled(blocked)}>恢復此舊版旅程</button></li>`).join('')}</ul></div>`;
}

function chooserMarkup(state, profile, pending, writable) {
  if (!state.chooser || !feature(state, 'shelf') || !state.backup || !state.cloudLoaded || state.conflict
      || state.newerFormat || !state.localChanged || state.confirmation) return '';
  const when = `${safe(updatedLabel(state.backup.updatedAt))}${state.backup.writerCode || state.backup.writerPlatform ? `，來自${safe(deviceLabel(state.backup.writerCode, state.backup.writerPlatform))}` : ''}`;
  const later = `<button type="button" class="account-text-button" data-action="account-cancel-confirmation"${disabled(state.busy)}>稍後再決定</button>`;
  if (!(profile?.stats?.played > 0)) {
    return `<section class="account-confirmation account-chooser"><h3>從雲端旅程繼續？</h3><p>此裝置尚未有對局；帳戶旅程備份於 ${when}。</p><div class="account-actions"><button type="button" class="account-action gold" data-action="account-confirm-restore"${disabled(state.busy || pending)}>從雲端旅程繼續</button>${later}</div></section>`;
  }
  const kept = state.backupVersion !== state.journeyVersion ? '保留為舊版副本' : '先收入 30 日暫存架';
  return `<section class="account-confirmation account-chooser"><h3>此裝置與帳戶各有一段旅程</h3><span class="account-kicker">此裝置</span>${statsMarkup(localSummary(profile))}<span class="account-kicker">帳戶旅程 · ${when}</span>${statsMarkup(snapshotSummary(state.backup.snapshot))}<p>保留此裝置時，帳戶旅程會${kept}；改用帳戶旅程時，此裝置的旅程會留作本機回復副本${state.upgradeRequired ? '' : '，並在可行時先收入暫存架'}。</p><div class="account-actions"><button type="button" class="account-action gold" data-action="account-upload"${disabled(state.busy || pending || !writable)}>保留此裝置的旅程</button><button type="button" class="account-action" data-action="account-confirm-restore"${disabled(state.busy || pending)}>改用帳戶的旅程</button>${later}</div></section>`;
}

function authMarkup(state) {
  if (!state.initialized) {
    return `<div class="account-welcome"><span class="account-cloud-symbol" aria-hidden="true">◇</span><h2>${state.busy ? '正在開啟旅程閣' : '暫時未能開啟旅程閣'}</h2><p>此裝置的旅程仍然保留，你可以繼續遊歷。</p>${state.busy ? '' : '<button type="button" class="account-action gold" data-action="account-retry">重新連線</button>'}${pendingDeletionMarkup(state)}</div>`;
  }
  if (!state.emailEnabled) return '<div class="account-welcome"><span class="account-cloud-symbol" aria-hidden="true">◇</span><h2>登入暫未開放</h2><p>旅程閣準備好後，你便可在這裡備份收藏與修為。現在仍可自在遊歷。</p></div>';
  if (state.codeSent) return `<div class="account-auth"><div class="eyebrow">A LETTER TO YOUR JOURNEY</div>${authSteps(2)}<h2>以一封信，續上旅程。</h2><p>六位數字驗證碼已寄往<br><strong>${safe(state.emailDraft)}</strong></p><form data-account-form="verify"><label for="account-token">電郵驗證碼</label><input id="account-token" name="token" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" placeholder="六位數字" value="${safe(state.tokenDraft)}" required${disabled(state.busy)}><button type="submit" class="primary"${disabled(state.busy)}>${state.busy === 'verify-code' ? '驗證中…' : '登入旅程閣'}</button></form><button type="button" class="account-text-button" data-action="account-change-email"${disabled(state.busy)}>更換電郵或重新取得驗證碼</button></div>`;
  const receiptNote = state.deletedReceipt ? `<p class="account-message">帳戶已永久刪除（收據編號：${safe(state.deletedReceipt)}）。你仍可繼續以訪客身分遊玩。</p>` : '';
  const pendingPoll = pendingDeletionMarkup(state);
  return `<div class="account-auth">${receiptNote}${pendingPoll}<div class="eyebrow">KEEP YOUR JOURNEY CLOSE</div>${authSteps(1)}<h2>收藏相逢，留住修為。</h2><p>用電郵登入，將這段旅程留一份雲端備份。<br>毋須設定密碼。</p><form data-account-form="email"><label for="account-email">電郵地址</label><input id="account-email" name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" placeholder="you@example.com" value="${safe(state.emailDraft)}" required${disabled(state.busy)}><button type="submit" class="primary"${disabled(state.busy)}>${state.busy === 'request-code' ? '寄送中…' : '取得登入驗證碼'}</button></form><p class="account-fine-print">登入不會自動上傳、合併或取代任何旅程。</p></div>`;
}

function activeUpdate(state) {
  const rawLevel = state.clientUpdate?.level ?? 'none';
  const level = state.upgradeRequired ? 'required' : rawLevel;
  const targetVersion = state.clientUpdate?.targetVersion ?? null;
  const platform = state.platform || 'web';
  if (level === 'required') return { level: 'required', targetVersion, platform };
  if (level === 'recommended') {
    const dismissKey = targetVersion || '__recommended__';
    if (state.updateDismissedVersion === dismissKey) return null;
    return { level: 'recommended', targetVersion, platform };
  }
  return null;
}

function updateCardMarkup(state) {
  const update = activeUpdate(state);
  if (!update) return '';
  const { level, targetVersion, platform } = update;
  const verPill = targetVersion ? `<span class="account-pill">v${safe(targetVersion)}</span>` : '';
  const verPrompt = targetVersion ? `請更新遊戲至 v${safe(targetVersion)} 或以上版本才可備份` : '請更新遊戲至最新版本才可備份';
  const newer = Boolean(state.newerFormat);
  if (level === 'required') {
    const body = newer
      ? `雲端有較新版本的旅程備份，${verPrompt}；目前版本已暫停備份與恢復，離線遊玩仍不受影響。`
      : `雲端備份目前已暫停，${verPrompt}。離線遊玩、讀取及恢復雲端旅程仍然正常運作。`;
    const platformAction = platform === 'ios'
      ? `<a class="account-action gold" href="${APP_STORE_URL}" target="_blank" rel="noopener noreferrer">前往 App Store 更新</a>`
      : platform === 'web'
        ? '<button type="button" class="account-action gold" data-action="account-reload">重新整理頁面</button>'
        : '';
    const platformHint = platform === 'web'
      ? '<p class="account-update-hint">請重新整理此頁面以載入最新版本。</p>'
      : platform !== 'ios'
        ? '<p class="account-update-hint">請透過原下載平台更新至最新版本。</p>'
        : '';
    return `<section id="account-update-required" class="account-update-card is-required" role="region" aria-label="版本更新提醒" data-update-level="required" tabindex="-1"><div class="account-update-head"><div class="account-update-title"><h3>需要更新至新版《萬象契》</h3>${verPill}</div>${platformAction}</div><p>${body}</p>${platformHint}</section>`;
  }
  const recBody = newer
    ? `已有新版本《萬象契》${targetVersion ? `（v${safe(targetVersion)}）` : ''}，雲端備份屬較新格式，目前版本已暫停備份與恢復，離線遊玩仍不受影響。`
    : `已有新版本《萬象契》${targetVersion ? `（v${safe(targetVersion)}）` : ''}，建議更新以獲得最新改善；目前仍可照常離線遊玩與雲端備份。`;
  const platformAction = platform === 'ios'
    ? `<a class="account-text-button" href="${APP_STORE_URL}" target="_blank" rel="noopener noreferrer">前往 App Store</a>`
    : platform === 'web'
      ? '<button type="button" class="account-text-button" data-action="account-reload">重新整理頁面</button>'
      : '';
  return `<aside class="account-update-card is-recommended" role="status" data-update-level="recommended"><p>${recBody}</p><div class="account-actions">${platformAction}<button type="button" class="account-text-button" data-action="account-dismiss-update">稍後再說</button></div></aside>`;
}

function cloudMarkup(state, profile) {
  if (!state.account) return authMarkup(state);
  const pending = Boolean(profile?.pending || profile?.expansion?.fireMountain?.run);
  const cloudDisabled = Boolean(state.busy || !state.cloudLoaded || state.conflict);
  const writable = state.journeyVersion === SNAPSHOT_VERSION && !state.newerFormat && !state.upgradeRequired;
  const restorable = !state.newerFormat;
  const legacy = state.backup && state.backup.snapshot.version !== SNAPSHOT_VERSION;
  const updateShown = Boolean(activeUpdate(state));
  const compatibility = state.newerFormat
    ? (updateShown ? '' : '<p class="account-message is-conflict">雲端有較新版本的旅程備份，請先更新遊戲。目前版本已暫停備份與恢復。</p>')
    : state.upgradeRequired
      ? ''
      : !writable
        ? '<p class="account-message">新版旅程的雲端備份尚未開放。此裝置照常保存；請使用「匯出旅程備份」保留副本。舊版雲端旅程仍可讀取及恢復。</p>'
        : legacy
          ? '<p class="account-message">這是保留的舊版旅程。你可以恢復它；備份此裝置會另存新版旅程，保留舊版副本。</p>'
          : '';
  const writerNote = state.backup?.writerCode || state.backup?.writerPlatform
    ? ` · 來源：${safe(deviceLabel(state.backup.writerCode, state.backup.writerPlatform))}`
    : '';
  return `<div class="account-card-heading"><div><span class="account-kicker">雲端旅程</span><h2>封存在此的相逢</h2></div><span class="account-pill">${state.backup ? '已有備份' : state.cloudLoaded ? '尚未備份' : '待讀取'}</span></div>${chooserMarkup(state, profile, pending, writable)}${compatibility}${state.backup ? `${statsMarkup(snapshotSummary(state.backup.snapshot))}<p class="account-save-time">備份於 <time datetime="${safe(state.backup.updatedAt)}">${safe(updatedLabel(state.backup.updatedAt))}</time>${writerNote}</p>` : `<div class="account-empty"><span aria-hidden="true">◇</span><h3>${state.cloudLoaded ? writable ? '第一頁，等你寫下。' : '尚無舊版雲端旅程。' : '正在尋找你的旅程。'}</h3><p>${state.cloudLoaded ? writable ? '選擇「備份此裝置」，便可保存目前的卡牌、牌組與修為。' : '請先匯出此裝置的旅程備份，保留目前的卡牌與修為。' : '重新讀取後，再選擇要保留的旅程。'}</p></div>`}<div class="account-actions"><button type="button" class="account-action gold" data-action="account-upload"${disabled(cloudDisabled || pending || !writable)}>${state.busy === 'upload' ? '備份中…' : '備份此裝置'}</button><button type="button" class="account-action" data-action="account-confirm-restore"${disabled(cloudDisabled || pending || !state.backup || !restorable)}>恢復雲端旅程</button><button type="button" class="account-text-button" data-action="account-refresh"${disabled(state.busy)}>重新讀取</button></div>${state.backup ? `<p class="account-fine-print">${legacy ? '舊版副本會繼續保留。' : '再次備份會取代這裡的雲端旅程。'}${state.localChanged ? '此裝置與雲端的內容有所不同。' : '兩份旅程目前一致。'}</p><button type="button" class="account-text-button danger" data-action="account-confirm-delete"${disabled(cloudDisabled || !writable || legacy)}>刪除雲端備份</button>` : ''}${olderBackupsMarkup(state, pending)}${confirmationMarkup(state)}${controlsMarkup(state, pending)}`;
}

export function accountButtonMarkup(state) {
  return `<button type="button" class="account-trigger${state.account ? ' is-signed-in' : ''}" data-action="account-open" aria-label="旅程閣${state.account ? '，已登入' : '，登入與雲端備份'}">${seal}<span>旅程閣</span>${state.account ? '<i aria-hidden="true"></i>' : ''}</button>`;
}

export function accountMarkup(state, localProfile) {
  const pending = Boolean(localProfile?.pending || localProfile?.expansion?.fireMountain?.run);
  const requiredShown = activeUpdate(state)?.level === 'required';
  const showError = Boolean(state.error) && !(requiredShown && state.error === ACCOUNT_ERROR_MESSAGES.client_upgrade_required);
  const card = updateCardMarkup(state);
  const cloud = cloudMarkup(state, localProfile);
  return `<div class="account-shell" aria-busy="${Boolean(state.busy)}"><header class="account-heading"><div><div class="eyebrow">THE JOURNEY ARCHIVE</div><h1>旅程閣<span>一紙契約，萬象相隨。</span></h1><p>走過的路，遇見的同伴，都值得好好保存。</p></div><div class="account-seal" aria-hidden="true">${seal}</div></header>${state.account ? `<div class="account-identity"><span><span class="account-status-dot" aria-hidden="true"></span>已登入 <strong>${safe(state.account.email)}</strong></span><button type="button" class="account-text-button" data-action="account-logout"${disabled(state.busy === 'logout')}>${state.busy === 'logout' ? '登出中…' : '登出'}</button></div>` : ''}<div class="account-messages" aria-live="polite">${showError ? `<p class="account-message is-error" role="alert">${safe(state.error)}</p>` : ''}${state.status ? `<p class="account-message" role="status">${safe(state.status)}</p>` : ''}${state.conflict ? '<p class="account-message is-conflict">雲端有另一份更新的旅程。請先按「重新讀取」，確認兩份內容後再作選擇。</p>' : ''}</div><div class="account-columns"><section class="account-panel local"><div class="account-card-heading"><div><span class="account-kicker">此裝置</span><h2>手中的這段旅程</h2></div><span class="account-pill">本機保存</span></div>${statsMarkup(localSummary(localProfile))}<div class="account-local-note"><span aria-hidden="true">◈</span><p>卡牌與進度保存在目前的瀏覽器。<br>換裝置前，記得手動備份這段旅程。</p></div>${pending ? '<p class="account-message is-conflict">對局或活動旅程尚未結束。完成或放棄後，便可備份或恢復旅程。</p>' : ''}</section><section class="account-panel cloud">${state.account ? `${card}${cloud}` : `${cloud}${card}`}</section></div><p class="account-footer-note"><span aria-hidden="true">◇</span> 每次備份與恢復，都由你親自選擇。登入不會自動切換旅程。</p></div>`;
}
