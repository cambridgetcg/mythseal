/** Steam Auto-Cloud save root resolution and strict path jailing for the desktop shell.
 * Pure functions (no Electron import) so Node unit tests verify every platform's paths.
 *
 * Steam Auto-Cloud Root mapping (docs/STEAM-RELEASE.md):
 *   Windows: WinAppDataRoaming  -> %APPDATA%\Mythseal\saves\mythseal\journey.v5.json
 *   macOS:   MacAppSupport      -> ~/Library/Application Support/Mythseal/saves/mythseal/journey.v5.json
 *   Linux:   LinuxXdgDataHome   -> ~/.local/share/Mythseal/saves/mythseal/journey.v5.json
 * All three OSes share the identical relative subpath `Mythseal/saves/mythseal` and file
 * `journey.v5.json`, which native-shell.mjs writes atomically (.next -> rename). */
import path from 'node:path';

export const SAVE_APP_DIR = 'Mythseal';
export const SAVE_SUBDIR = 'saves';

export const STEAM_AUTOCLOUD_ROOTS = Object.freeze({
  win32: Object.freeze({ root: 'WinAppDataRoaming', subpath: 'Mythseal/saves/mythseal', pattern: 'journey.v5.json' }),
  darwin: Object.freeze({ root: 'MacAppSupport', subpath: 'Mythseal/saves/mythseal', pattern: 'journey.v5.json' }),
  linux: Object.freeze({ root: 'LinuxXdgDataHome', subpath: 'Mythseal/saves/mythseal', pattern: 'journey.v5.json' }),
});

/** Resolve the OS save root directory that holds the durable journey mirror.
 * `env.MYTHSEAL_SAVE_DIR` overrides it for isolated tests or portable launches. */
export function resolveSaveRoot({
  platform = process.platform,
  env = process.env,
  homeDir = '',
  appDataDir = '',
} = {}) {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const override = String(env?.MYTHSEAL_SAVE_DIR ?? '').trim();
  if (override) return pathApi.resolve(override);
  if (platform === 'win32') {
    const base = String(appDataDir || env?.APPDATA || '').trim() || pathApi.join(homeDir, 'AppData', 'Roaming');
    if (!base) throw new Error('Cannot resolve Windows AppData save root');
    return pathApi.join(base, SAVE_APP_DIR, SAVE_SUBDIR);
  }
  if (platform === 'darwin') {
    const base = String(appDataDir || '').trim() || (homeDir ? pathApi.join(homeDir, 'Library', 'Application Support') : '');
    if (!base) throw new Error('Cannot resolve macOS Application Support save root');
    return pathApi.join(base, SAVE_APP_DIR, SAVE_SUBDIR);
  }
  // Linux and SteamOS (Steam Deck): XDG_DATA_HOME (~/.local/share) matches Steam Auto-Cloud's LinuxXdgDataHome.
  const xdg = String(env?.XDG_DATA_HOME ?? '').trim();
  const base = xdg || (homeDir ? pathApi.join(homeDir, '.local', 'share') : '');
  if (!base) throw new Error('Cannot resolve Linux XDG_DATA_HOME save root');
  return pathApi.join(base, SAVE_APP_DIR, SAVE_SUBDIR);
}

/** Resolve a relative POSIX path inside `rootDir`, refusing traversal, absolute paths,
 * backslashes, drive prefixes and control characters. */
export function resolveJailedPath(rootDir, relativePath, { allowEmpty = false } = {}) {
  if (typeof rootDir !== 'string' || !rootDir.trim()) throw new Error('Save root is required');
  if (typeof relativePath !== 'string') throw new Error('Relative path must be a string');
  if (/[\u0000-\u001f\\]/.test(relativePath)) throw new Error('Path contains forbidden characters');
  const trimmed = relativePath.replace(/\/+$/, '');
  if (!trimmed) {
    if (allowEmpty) return path.resolve(rootDir);
    throw new Error('Relative path must not be empty');
  }
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) throw new Error('Absolute paths are refused');
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') throw new Error(`Invalid path segment: ${segment}`);
  }
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, ...segments);
  const boundary = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (resolved !== root && !resolved.startsWith(boundary)) throw new Error('Path escapes save root');
  return resolved;
}

/** Sanitize a suggested filename for the OS Save dialog. */
export function sanitizeExportFilename(name) {
  const raw = path.basename(String(name ?? '').trim());
  const cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '');
  return cleaned || 'mythseal-journey.json';
}
