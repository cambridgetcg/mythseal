/** Pure protocol and network-policy helpers for the Steam desktop shell.
 * Serves the allowlisted offline native bundle from a fixed, secure origin (`mythseal://app`)
 * so ES modules, localStorage, IndexedDB and Web Locks work without opening a local TCP port. */
import { lstat } from 'node:fs/promises';
import path from 'node:path';

export const APP_SCHEME = 'mythseal';
export const APP_HOST = 'app';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;

export const DESKTOP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
});

/** The Stage stays on the web by URL only (the owner's Decision 1 (a), 2026-12-09): the store
 * bundle leaves it out (tools/build.mjs STORE_EXCLUDED and STORE_EXCLUDED_PREFIXES, which this
 * mirrors because the packed shell cannot import tools/), and the shell refuses it even if a
 * file were there, in any letter case. */
export const STAGE_FILES = Object.freeze(['stage.html']);
export const STAGE_PREFIXES = Object.freeze(['stage/']);
export function isStagePath(relativePath) {
  const lower = String(relativePath ?? '').toLowerCase();
  return STAGE_FILES.includes(lower) || STAGE_PREFIXES.some(prefix => lower.startsWith(prefix));
}

export function mimeTypeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

/** Strict URL allowlist enforced by Electron's session webRequest blocker.
 * The offline Steam build must never initiate HTTP(S), WebSocket or file:// requests. */
export function isAllowedRequestUrl(rawUrl, { allowDevtools = false } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  if (rawUrl.startsWith('data:')) return true;
  if (rawUrl.startsWith(`blob:${APP_ORIGIN}/`)) return true;
  if (allowDevtools && rawUrl.startsWith('devtools://')) return true;
  let parsed;
  try { parsed = new URL(rawUrl); } catch { return false; }
  return parsed.protocol === `${APP_SCHEME}:` && parsed.hostname === APP_HOST;
}

/** Resolve a `mythseal://app/...` request URL to a regular file inside `bundleDir`.
 * Rejects other hosts, traversal, dotfiles, backslashes, symlinks and the web-only Stage. Returns
 * null if not found. */
export async function resolveBundleAsset(bundleDir, requestUrl) {
  let parsed;
  try { parsed = new URL(requestUrl); } catch { return null; }
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.hostname !== APP_HOST) return null;
  let pathname;
  try { pathname = decodeURIComponent(parsed.pathname); } catch { return null; }
  if (/[\u0000-\u001f\\]/.test(pathname)) return null;
  const trimmed = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (!trimmed) return null;
  if (isStagePath(trimmed)) return null;
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || segment.startsWith('.')) return null;
  }
  const root = path.resolve(bundleDir);
  let current = root;
  try {
    if ((await lstat(current)).isSymbolicLink()) return null;
    for (const segment of segments) {
      current = path.join(current, segment);
      const stat = await lstat(current);
      if (stat.isSymbolicLink()) return null;
    }
    const finalStat = await lstat(current);
    if (!finalStat.isFile()) return null;
  } catch {
    return null;
  }
  const boundary = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!current.startsWith(boundary)) return null;
  return { filePath: current, mimeType: mimeTypeFor(current) };
}
