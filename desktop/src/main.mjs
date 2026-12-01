/** Electron main process for the 萬象契 · Mythseal Steam desktop release.
 *
 * Security & Steam guarantees:
 * - Serves only the allowlisted offline `dist/` bundle (`target: "native"`) on `mythseal://app`.
 * - Enforces zero outbound network traffic at the Chromium session layer (`webRequest`).
 * - Mirrors the journey into the OS Steam Auto-Cloud save folder via a jailed IPC Filesystem.
 * - Quits on `window-all-closed` on all platforms including macOS so Steam detects game exit
 *   and uploads Steam Auto-Cloud saves.
 * - Supports `MYTHSEAL_SMOKE_OUT=<file>` for real headless Electron verification in CI. */
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ENTRY_URL, APP_ORIGIN, APP_SCHEME, DESKTOP_CSP, isAllowedRequestUrl, resolveBundleAsset } from './protocol.mjs';
import { resolveSaveRoot, sanitizeExportFilename } from './save-paths.mjs';
import { createDesktopSaveStore, MAX_SAVE_BYTES } from './save-store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SMOKE_OUT = String(process.env.MYTHSEAL_SMOKE_OUT ?? '').trim();
const ALLOW_DEVTOOLS = process.env.MYTHSEAL_DEVTOOLS === '1';

// Isolated userData dir for automated smoke runs so tests never touch the player's localStorage.
const USER_DATA_OVERRIDE = String(process.env.MYTHSEAL_USER_DATA_DIR ?? '').trim();
if (USER_DATA_OVERRIDE) app.setPath('userData', path.resolve(USER_DATA_OVERRIDE));

// Register mythseal://app as a standard, secure origin before app.whenReady() so ES modules,
// localStorage, IndexedDB and navigator.locks (Q1 profile fence) work identically to HTTPS.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
    },
  },
]);

function resolveBundleDir() {
  const override = String(process.env.MYTHSEAL_BUNDLE_DIR ?? '').trim();
  if (override) return path.resolve(override);
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app-web')
    : path.resolve(__dirname, '../../dist');
}

function assertNativeBundle(bundleDir) {
  const releasePath = path.join(bundleDir, 'release.json');
  let release;
  try {
    release = JSON.parse(readFileSync(releasePath, 'utf8'));
  } catch (error) {
    throw new Error(`Missing or unreadable bundle manifest at ${releasePath}: ${error.message}`);
  }
  if (release?.target !== 'native') {
    throw new Error(`Refusing non-native bundle (target=${String(release?.target)}); run npm run build:native`);
  }
  return release;
}

function assertTrustedSender(event) {
  const senderUrl = event?.senderFrame?.url ?? '';
  if (!senderUrl.startsWith(`${APP_ORIGIN}/`)) {
    throw new Error(`Refused IPC from untrusted origin: ${senderUrl}`);
  }
}

// Prevent two Steam launches from racing on localStorage and the save mirror.
const singleInstance = SMOKE_OUT || USER_DATA_OVERRIDE ? true : app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
}

let mainWindow = null;

function createAppMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Mythseal',
      submenu: [
        { role: 'about', label: '關於 萬象契 · Mythseal' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: '結束 萬象契 · Mythseal' },
      ],
    },
    {
      label: '視窗',
      submenu: [
        { role: 'togglefullscreen' },
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
  ]));
}

async function runSmokeCheck(win, { release, saveRoot, blockedUrls, consoleErrors }) {
  const pageState = await win.webContents.executeJavaScript(`(async () => {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const ready = document.querySelector('[data-action="saves-open"]') && localStorage.getItem('shanhai.profile.v5');
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    // Wait briefly for the coalesced mirror write to complete.
    await new Promise(resolve => setTimeout(resolve, 350));
    const saveButton = document.querySelector('[data-action="saves-open"]');
    const accountButton = document.querySelector('[data-action="account"], [data-action="account-open"]');
    let panelText = '';
    if (saveButton) {
      saveButton.click();
      await new Promise(resolve => setTimeout(resolve, 150));
      panelText = document.querySelector('#overlay-root')?.textContent ?? '';
    }
    const rawProfile = localStorage.getItem('shanhai.profile.v5');
    let profile = null;
    try { profile = rawProfile ? JSON.parse(rawProfile) : null; } catch {}
    return {
      href: location.href,
      origin: location.origin,
      isSecureContext: window.isSecureContext,
      hasLocks: Boolean(navigator.locks),
      hasDesktopBridge: window.MythsealDesktop?.isNativePlatform?.() === true,
      hasSaveButton: Boolean(saveButton),
      hasAccountButton: Boolean(accountButton),
      panelHasSavesTitle: panelText.includes('旅程存檔'),
      panelHasDesktopCopy: panelText.includes('存檔資料夾'),
      panelMentionsCloud: /雲端|旅程閣/.test(panelText),
      profileVersion: profile?.version ?? null,
      profileCoins: profile?.coins ?? null,
    };
  })()`, true);

  let mirrorText = null;
  try {
    mirrorText = await readFile(path.join(saveRoot, 'mythseal', 'journey.v5.json'), 'utf8');
  } catch {}
  let mirrorProfile = null;
  try { mirrorProfile = mirrorText ? JSON.parse(mirrorText) : null; } catch {}

  const report = {
    ok: Boolean(
      pageState.isSecureContext &&
      pageState.hasLocks &&
      pageState.hasDesktopBridge &&
      pageState.hasSaveButton &&
      !pageState.hasAccountButton &&
      pageState.panelHasSavesTitle &&
      pageState.panelHasDesktopCopy &&
      !pageState.panelMentionsCloud &&
      pageState.profileVersion === 5 &&
      mirrorProfile?.version === 5 &&
      blockedUrls.length === 0 &&
      consoleErrors.length === 0
    ),
    release: {
      clientVersion: release.clientVersion,
      target: release.target,
      assetsManifestSHA256: release.assetsManifestSHA256,
    },
    saveRoot,
    mirrorWritten: Boolean(mirrorProfile),
    mirrorCoins: mirrorProfile?.coins ?? null,
    pageState,
    blockedUrls,
    consoleErrors,
  };
  await writeFile(SMOKE_OUT, JSON.stringify(report, null, 2) + '\n', 'utf8');
  app.exit(report.ok ? 0 : 1);
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

// Steam requires the game process to exit when the window closes (including on macOS) so Steam
// ends playtime tracking and triggers Steam Auto-Cloud upload.
app.on('window-all-closed', () => {
  app.quit();
});

if (singleInstance) {
  app.whenReady().then(async () => {
    const bundleDir = resolveBundleDir();
    const release = assertNativeBundle(bundleDir);
    const saveRoot = resolveSaveRoot({
      platform: process.platform,
      env: process.env,
      homeDir: os.homedir(),
      appDataDir: app.getPath('appData'),
    });
    const saveStore = createDesktopSaveStore({ rootDir: saveRoot });
    const blockedUrls = [];
    const consoleErrors = [];

    createAppMenu();

    // Serve the allowlisted offline bundle from mythseal://app with strict CSP.
    protocol.handle(APP_SCHEME, async request => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const asset = await resolveBundleAsset(bundleDir, request.url);
      if (!asset) return new Response('Not Found', { status: 404 });
      const body = await readFile(asset.filePath);
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': asset.mimeType,
          'Content-Security-Policy': DESKTOP_CSP,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    });

    // Hard process-level guarantee: zero outbound network traffic leaves the Steam store build.
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      if (isAllowedRequestUrl(details.url, { allowDevtools: ALLOW_DEVTOOLS })) {
        callback({ cancel: false });
        return;
      }
      blockedUrls.push(details.url);
      callback({ cancel: true });
    });

    ipcMain.handle('mythseal:fs-write', (event, options) => {
      assertTrustedSender(event);
      return saveStore.writeFile(options);
    });
    ipcMain.handle('mythseal:fs-read', (event, options) => {
      assertTrustedSender(event);
      return saveStore.readFile(options);
    });
    ipcMain.handle('mythseal:fs-rename', (event, options) => {
      assertTrustedSender(event);
      return saveStore.rename(options);
    });
    ipcMain.handle('mythseal:fs-readdir', (event, options) => {
      assertTrustedSender(event);
      return saveStore.readdir(options);
    });
    ipcMain.handle('mythseal:save-file', async (event, options) => {
      assertTrustedSender(event);
      const text = options?.text;
      if (typeof text !== 'string') throw new Error('Save content must be a string');
      if (Buffer.byteLength(text, 'utf8') > MAX_SAVE_BYTES) throw new Error('Save content exceeds limit');
      const suggested = sanitizeExportFilename(options?.name);
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: '匯出旅程備份',
        defaultPath: path.join(app.getPath('documents'), suggested),
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (canceled || !filePath) return { cancelled: true };
      await writeFile(filePath, text, 'utf8');
      return { cancelled: false };
    });

    // 1280x800 matches Steam Deck's native display and fits standard desktop viewports cleanly.
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 390,
      minHeight: 680,
      show: !SMOKE_OUT,
      title: '萬象契 · Mythseal',
      backgroundColor: '#10251e',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        devTools: ALLOW_DEVTOOLS,
      },
    });

    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(`${APP_ORIGIN}/`)) event.preventDefault();
    });
    mainWindow.webContents.on('console-message', (first, level, message) => {
      if (typeof first?.level === 'string') {
        if (first.level === 'error') consoleErrors.push(first.message);
        return;
      }
      if (level >= 3) consoleErrors.push(message);
    });
    mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
      consoleErrors.push(`did-fail-load ${code}: ${description} (${url})`);
    });
    mainWindow.on('closed', () => { mainWindow = null; });

    await mainWindow.loadURL(APP_ENTRY_URL);

    if (SMOKE_OUT) {
      await runSmokeCheck(mainWindow, { release, saveRoot, blockedUrls, consoleErrors });
    }
  }).catch(async error => {
    if (SMOKE_OUT) {
      await writeFile(SMOKE_OUT, JSON.stringify({ ok: false, fatal: String(error?.stack ?? error) }, null, 2) + '\n', 'utf8').catch(() => {});
      app.exit(1);
      return;
    }
    console.error(error);
    app.exit(1);
  });
}
