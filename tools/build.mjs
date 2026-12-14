import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const PUBLIC_FILES = Object.freeze(JSON.parse(readFileSync(new URL('../hosting/public-assets.json', import.meta.url), 'utf8')));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function readRegular(root, relative) {
  let path = root;
  for (const part of relative.split('/')) {
    path = join(path, part);
    if ((await lstat(path)).isSymbolicLink()) throw new Error(`Refusing symlink: ${relative}`);
  }
  if (!(await lstat(path)).isFile()) throw new Error(`Not a regular file: ${relative}`);
  return readFile(path);
}

export const BUILD_TARGETS = Object.freeze(['web', 'native', 'ios', 'android']);
export const ONLINE_NATIVE_TARGETS = Object.freeze(['ios', 'android']);
/** Every target that goes to a store: native (which the Steam desktop shell also packs), ios and
 * android. Only web is not one. */
export const STORE_TARGETS = Object.freeze(['native', ...ONLINE_NATIVE_TARGETS]);
export const ONLINE_NATIVE_EXTRA_FILES = Object.freeze(['account-native-transport.mjs']);
export const DEFAULT_IOS_API_ORIGIN = 'https://mythseal.com';
export const DEFAULT_ANDROID_API_ORIGIN = 'https://mythseal.com';
export const PRODUCTION_API_ORIGIN = 'https://mythseal.com';
const STORE_FORBIDDEN_RE = /MythsealCardsV1|collectible-protocol|authoritative-ledger|\bviem\b/;
/** C17 and OW6: no store bundle names a wallet-link or seal route, or the account snapshot's linked
 * addresses. Even when Trading Post ships in a future store build, this refuses any file that would. */
export const STORE_WALLET_ROUTE_RE = /\/ledger\/(?:wallet|seal)\b|wallet\/(?:challenge|link)|linkedWallets/;

/** Validate an online store build's baked-in API origin (PLATFORM-AUTH-DESIGN-2026-12.md §7.2–§7.3).
 * Must be a canonical HTTPS origin (no path, query, hash, or trailing slash). When
 * releaseGuard is true (Release CI workflow), refuses anything except production. */
export function validateApiOrigin(apiOrigin, { releaseGuard = false, target = 'ios' } = {}) {
  const label = target === 'android' ? 'Android' : 'iOS';
  if (typeof apiOrigin !== 'string' || !apiOrigin.trim()) {
    throw new Error(`${label} build: apiOrigin must be a non-empty HTTPS origin`);
  }
  let parsed;
  try {
    parsed = new URL(apiOrigin);
  } catch {
    throw new Error(`${label} build: invalid apiOrigin ${JSON.stringify(apiOrigin)}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} build: apiOrigin must use https:, got ${JSON.stringify(apiOrigin)}`);
  }
  if (parsed.origin !== apiOrigin || parsed.username || parsed.password) {
    throw new Error(`${label} build: apiOrigin must be a bare origin with no path, query, hash or credentials, got ${JSON.stringify(apiOrigin)}`);
  }
  if (releaseGuard && parsed.origin !== PRODUCTION_API_ORIGIN) {
    throw new Error(`${label} Release guard: apiOrigin must be ${PRODUCTION_API_ORIGIN}, got ${parsed.origin}`);
  }
  return parsed.origin;
}

/** Derive the native WebView <meta http-equiv="Content-Security-Policy"> directly from
 * hosting/_headers so web, iOS, and Android policies never drift (§7.2–§7.3): drops frame-ancestors
 * (ignored in meta tags) and expands connect-src 'self' to include the validated apiOrigin. */
export function generateIosCsp(headersText, apiOrigin, { target = 'ios' } = {}) {
  const label = target === 'android' ? 'Android' : 'iOS';
  const origin = validateApiOrigin(apiOrigin, { target });
  const match = headersText.match(/^\s*Content-Security-Policy:\s*(.+)$/m);
  if (!match) throw new Error(`${label} build: hosting/_headers is missing Content-Security-Policy`);
  const directives = match[1].split(';').map(part => part.trim()).filter(Boolean);
  let sawConnect = false;
  const out = [];
  for (const directive of directives) {
    if (/^frame-ancestors\b/i.test(directive)) continue;
    if (/^connect-src\b/i.test(directive)) {
      if (directive !== "connect-src 'self'") {
        throw new Error(`${label} build: expected connect-src 'self' in hosting/_headers, got ${JSON.stringify(directive)}`);
      }
      sawConnect = true;
      out.push(`connect-src 'self' ${origin}`);
      continue;
    }
    out.push(directive);
  }
  if (!sawConnect) throw new Error(`${label} build: hosting/_headers CSP is missing connect-src`);
  return out.join('; ');
}
export const generateNativeCsp = generateIosCsp;

function injectNativeHtml(path, bytes, csp, { target }) {
  const label = target === 'android' ? 'Android' : 'iOS';
  let text = bytes.toString('utf8');
  if (/http-equiv=["']Content-Security-Policy["']/i.test(text)) {
    throw new Error(`${label} build: ${path} already contains a Content-Security-Policy meta tag`);
  }
  const headMatches = text.match(/<head>\r?\n/g) || [];
  if (headMatches.length !== 1) {
    throw new Error(`${label} build: expected exactly one <head> line in ${path}, found ${headMatches.length}`);
  }
  const nl = headMatches[0].endsWith('\r\n') ? '\r\n' : '\n';
  const meta = `  <meta http-equiv="Content-Security-Policy" content="${csp}">${nl}`;
  text = text.replace(/<head>\r?\n/, `<head>${nl}${meta}`);
  if (path === 'index.html') {
    const bootTag = '<script type="module" src="bootstrap.mjs"></script>';
    const bootCount = text.split(bootTag).length - 1;
    if (bootCount !== 1) {
      throw new Error(`${label} build: expected exactly one ${JSON.stringify(bootTag)} in index.html, found ${bootCount}`);
    }
    text = text.replace(bootTag, `<script type="module" src="build-config.mjs"></script>${nl}  ${bootTag}`);
  }
  return Buffer.from(text, 'utf8');
}

function applyOnlineNativeAppEdit(path, bytes) {
  if (path !== 'app.mjs') return bytes;
  let text = bytes.toString('utf8');
  const shellFrom = 'const NATIVE_SHELL = isNativeShell();';
  const shellTo = "const NATIVE_SHELL = isNativeShell() && globalThis.__MYTHSEAL_NATIVE_ACCOUNT__?.config?.accounts !== 'native';";
  if (text.includes(shellFrom)) text = text.replace(shellFrom, shellTo);
  const ctrlFrom = 'const createAccountController = options => NATIVE_SHELL ? createOfflineAccount() : createAccountClient(options);';
  const ctrlTo = 'const createAccountController = options => NATIVE_SHELL ? createOfflineAccount() : createAccountClient(globalThis.__MYTHSEAL_NATIVE_ACCOUNT__ ? { ...options, ...globalThis.__MYTHSEAL_NATIVE_ACCOUNT__.transportOptions() } : options);';
  if (text.includes(ctrlFrom)) text = text.replace(ctrlFrom, ctrlTo);
  return Buffer.from(text, 'utf8');
}

function renderBuildConfig({ target, accounts, apiOrigin, clientVersion }) {
  const cfg = JSON.stringify({ target, accounts, apiOrigin, clientVersion }, null, 2);
  return [
    '// Generated by tools/build.mjs — do not edit by hand.',
    "import { createNativeAccountTransport } from './account-native-transport.mjs';",
    '',
    `export const BUILD_CONFIG = Object.freeze(${cfg});`,
    '',
    'const deviceCode = BUILD_CONFIG.target === \'ios\'',
    '  ? (/iPad/i.test(globalThis.navigator?.userAgent || \'\') ? \'ipad\' : \'iphone\')',
    '  : BUILD_CONFIG.target === \'android\' ? \'android-device\' : \'desktop-app\';',
    '',
    'globalThis.__MYTHSEAL_NATIVE_ACCOUNT__ = Object.freeze({',
    '  config: BUILD_CONFIG,',
    '  createTransport: createNativeAccountTransport,',
    '  transportOptions() {',
    '    const transport = createNativeAccountTransport({',
    '      apiOrigin: BUILD_CONFIG.apiOrigin,',
    '      clientVersion: BUILD_CONFIG.clientVersion,',
    '      platform: BUILD_CONFIG.target,',
    '      deviceCode,',
    '    });',
    '    return {',
    '      fetchImpl: transport.fetch,',
    '      withSessionLock: transport.withSessionLock,',
    '      platform: BUILD_CONFIG.target,',
    '      clientVersion: BUILD_CONFIG.clientVersion,',
    '    };',
    '  },',
    '});',
    '',
  ].join('\n');
}

function assertStoreFirewall(target, files) {
  for (const { path, bytes } of files) {
    if (path.startsWith('server/') || path.startsWith('contracts/')) {
      throw new Error(`${target} build: forbidden path in store bundle: ${path}`);
    }
    if (path.endsWith('.mjs') || path.endsWith('.html')) {
      const hit = bytes.toString('utf8').match(STORE_FORBIDDEN_RE);
      if (hit) throw new Error(`${target} build: forbidden store symbol ${JSON.stringify(hit[0])} in ${path}`);
    }
    if (STORE_TEXT_RE.test(path)) {
      const hit = bytes.toString('utf8').match(STORE_WALLET_ROUTE_RE);
      if (hit) throw new Error(`${target} build: ${path} names a wallet or seal route (${JSON.stringify(hit[0])}), which store builds never ship (C17, OW6)`);
    }
  }
}

/** 萬象集市 (T0 Trading Post screen): left out of every store build for v0.7.0.
 * - ios: omitted by the owner's Decision 36 (2026-12-11, "Ship accounts first", Apple 2.5.19);
 *   returns to iPhone in 0.7.1 with its own review once open.
 * - android: omitted by the owner's 2026-12-11 follow-up ("Yes, Android too (Recommended)");
 *   returns to each store app with its own review once open.
 * - native (offline guest / Steam): stays under Invariant I8 (never shipped the screen).
 * The web target keeps hide-until-open. */
export const TRADING_POST_FILES = Object.freeze([
  'trading-post-core.mjs', 'trading-post-ui.mjs', 'trading-post.css',
]);
export function isTradingPostExcluded(path) {
  return TRADING_POST_FILES.includes(String(path ?? '').toLowerCase());
}

/** What the offline native build leaves out (docs/IOS-FIRST-FLIGHT.md): the account client (the
 * only code that calls /api), 旅程閣's markup and its styles, plus 萬象集市 (also excluded from ios
 * and android for v0.7.0 above). A native store build is an offline guest build, and App Review
 * 2.5.19 does not accept hidden or dormant features, so the part that could reach an account is
 * not shipped at all. What stays is 旅程閣's wiring inside shared modules (app.mjs's account
 * screen, actions and sign-in form handler; save-ui.mjs's and scene-adapters.mjs's cloud copy),
 * switched off by NATIVE_SHELL and the inert controller, with no client left to call: the record
 * says what, and why it cannot run. cloud-save.mjs stays: despite its name it is the local
 * journey's validator, which profile-store.mjs, local-commands.mjs and D2's file import use, and
 * it makes no request. */
export const NATIVE_EXCLUDED = Object.freeze([
  'account-client.mjs', 'account-ui.mjs', 'account.css',
  ...TRADING_POST_FILES,
]);
/** The only edits the offline native build makes, so nothing it ships points at an excluded
 * account file (loadTradingPost is nulled for every store target in STORE_EDITS below). Each
 * must match exactly once, or the build stops: a silent miss would ship a broken import.
 * account-offline.mjs exports the same names as the two modules it replaces, inert, and the
 * build checks that it still does (NATIVE_OFFLINE): a name it lacks would pass every Node test
 * and then stop the app at module linking, before the game loads. */
export const NATIVE_EDITS = Object.freeze({
  'app.mjs': Object.freeze([
    ["from './account-client.mjs';", "from './account-offline.mjs';"],
    ["from './account-ui.mjs';", "from './account-offline.mjs';"],
  ]),
  'index.html': Object.freeze([['  <link rel="stylesheet" href="account.css">\n', '']]),
});
export const NATIVE_OFFLINE = 'account-offline.mjs';

/** The Stage stays on the web by URL only: the owner's Decision 1 (a) of 2026-12-09
 * (docs/GAME-DESIGN-V070.md §12, C1). No store build ships stage.html or anything under stage/,
 * matched by prefix, so a file added under stage/ later is left out without editing this list.
 * The web build keeps the Stage exactly as before. */
export const STORE_EXCLUDED = Object.freeze(['stage.html']);
export const STORE_EXCLUDED_PREFIXES = Object.freeze(['stage/']);
export function isStoreExcluded(path) {
  const lower = String(path ?? '').toLowerCase();
  return STORE_EXCLUDED.includes(lower) || STORE_EXCLUDED_PREFIXES.some(prefix => lower.startsWith(prefix));
}
/** Text in a shipped file that would link to or load the Stage: the file name stage.html; a path
 * into stage/ that starts a string or attribute (optionally after ./, ../ or /); the bare /stage
 * route the website serves; or that route on any host. Nested folders that happen to be called
 * stage (assets/x/stage/) and words such as 'stage' or sanctuary-stage.mjs do not match. */
export const STAGE_REFERENCE_RE = /(?<![\w.-])stage\.html\b|(?<=(?:^|[\s"'`(=,])(?:\.{0,2}\/)?)stage\/|(?<=(?:^|[\s"'`(=,])\.{0,2}\/)stage(?![\w./-])|(?<=\/\/[\w.-]+(?::\d+)?\/)stage(?![\w.-])/m;
const STORE_TEXT_RE = /\.(?:mjs|js|html|css|json|webmanifest|txt|xml|svg)$/;

/** Edits every store build (native, ios, android) makes:
 * - i18n.mjs: switch to single-language zh-Hant store scope (Decision 27 (b), C21).
 * - app.mjs: null out loadTradingPost so 萬象集市 is omitted for v0.7.0 (ios and android per the
 *   owner's 2026-12-11 Decision 36 answers; offline native per Invariant I8).
 * Each edit must match exactly once, or the build stops rather than shipping a silent miss. */
export const STORE_EDITS = Object.freeze({
  'i18n.mjs': Object.freeze([["export const LOCALE_SCOPE = 'web';", "export const LOCALE_SCOPE = 'store';"]]),
  'app.mjs': Object.freeze([["()=>import('./trading-post-ui.mjs')", 'null']]),
});

/** The language scope a shipped i18n.mjs carries ('web' or 'store'), or null if it carries none. */
export function localeScopeOf(text) {
  const matches = [...String(text ?? '').matchAll(/^export const LOCALE_SCOPE = '([a-z]+)';$/gm)];
  return matches.length === 1 ? matches[0][1] : null;
}

function applyStoreEdits(target, path, bytes) {
  const edits = STORE_EDITS[path];
  if (!edits) return bytes;
  let text = bytes.toString('utf8');
  for (const [from, to] of edits) {
    const count = text.split(from).length - 1;
    if (count !== 1) throw new Error(`${target} build: expected exactly one ${JSON.stringify(from)} in ${path}, found ${count}`);
    text = text.replace(from, to);
  }
  return Buffer.from(text, 'utf8');
}

/** The last check on a store bundle before anything is written: no Stage file, nothing that
 * refers to one, and i18n.mjs switched to the store's single language. */
export function assertStoreLeavesOutStage(target, files) {
  for (const { path, bytes } of files) {
    if (isStoreExcluded(path)) throw new Error(`${target} build: ${path} is part of the Stage, which store builds leave out (web only, Decision 1)`);
    if (!STORE_TEXT_RE.test(path)) continue;
    const text = bytes.toString('utf8');
    const reference = localReferences(path, text).find(isStoreExcluded);
    if (reference) throw new Error(`${target} build: ${path} still refers to ${reference}, which store builds leave out (web only, Decision 1)`);
    const hit = text.match(STAGE_REFERENCE_RE);
    if (hit) {
      const line = text.slice(0, hit.index).split('\n').length;
      throw new Error(`${target} build: ${path}:${line} links to the Stage (${JSON.stringify(hit[0])}), which store builds leave out (web only, Decision 1)`);
    }
  }
  const i18n = files.find(file => file.path === 'i18n.mjs');
  if (i18n && localeScopeOf(i18n.bytes.toString('utf8')) !== 'store') {
    throw new Error(`${target} build: i18n.mjs must carry LOCALE_SCOPE 'store' (zh-Hant only, Decision 27)`);
  }
}

function tradingPostExclusionReason(target) {
  if (target === 'ios') return 'Decision 36, Apple 2.5.19';
  if (target === 'android') return 'Decision 36, owner 2026-12-11';
  return 'Invariant I8, nothing dormant in a store binary';
}

/** Verify no store build (native, ios, android) ships 萬象集市 or keeps any local reference to it:
 * ios per Decision 36 (Apple 2.5.19), android per the owner's 2026-12-11 follow-up ("Yes, Android
 * too (Recommended)"), and offline native per Invariant I8. */
export function assertStoreLeavesOutTradingPost(target, files) {
  const reason = tradingPostExclusionReason(target);
  for (const { path, bytes } of files) {
    if (isTradingPostExcluded(path)) {
      throw new Error(`${target} build: ${path} is part of 萬象集市, which ${target} leaves out for v0.7.0 (${reason})`);
    }
    if (!STORE_TEXT_RE.test(path)) continue;
    const text = bytes.toString('utf8');
    const reference = localReferences(path, text).find(isTradingPostExcluded);
    if (reference) {
      throw new Error(`${target} build: ${path} still refers to ${reference}, which ${target} leaves out for v0.7.0 (${reason})`);
    }
  }
}

/** What `path` (a module) imports from the module at `target` (a path from the root, as
 * localReferences resolves it): each named import by the name it is exported under, plus
 * 'default' for a default import and '*' for a namespace import, which no export list can
 * vouch for. Static imports only; the store build's swap makes only those. */
export function importedNames(path, text, target) {
  const names = [];
  for (const [, clause, reference] of text.matchAll(/\bimport\s*([^'"`;]*?)\s*\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    if (posix.normalize(posix.join(posix.dirname(path), reference)) !== target) continue;
    const named = /\{([^}]*)\}/.exec(clause);
    if (named) names.push(...named[1].split(',').map(part => part.trim().split(/\s+as\s+/)[0]).filter(Boolean));
    const rest = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    if (rest) names.push(rest.startsWith('*') ? '*' : 'default');
  }
  return names;
}

/** The names a module exports, read from its text: `export function|class|const|let|var`
 * (the first binding of a declaration), `export { a, b as c }` lists and `export default`. */
export function exportedNames(text) {
  const names = new Set();
  for (const [, name] of text.matchAll(/\bexport\s+(?:async\s+)?(?:function\s*\*?|class|const|let|var)\s*([A-Za-z_$][\w$]*)/g)) names.add(name);
  for (const [, list] of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of list.split(',')) { const name = part.trim().split(/\s+as\s+/).at(-1); if (name) names.add(name); }
  }
  if (/\bexport\s+default\b/.test(text)) names.add('default');
  return names;
}

/** Local files a shipped page or module refers to: src/href in HTML; static, re-exported and
 * dynamic imports in modules; @import and url() in CSS. Same reading as tests/hosting.test.mjs. */
export function localReferences(path, text) {
  const matches = path.endsWith('.html') ? [...text.matchAll(/\s(?:src|href)="([^"#?:]+)"/g)].map(match => match[1])
    : path.endsWith('.mjs') ? [...text.matchAll(/(?:\bimport|\bexport)\s[^'"`;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|\bimport\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(match => match[1] ?? match[2] ?? match[3])
      // CSS: inline data: URIs are dropped first, since an SVG inside one has url(#…) of its own.
      : path.endsWith('.css') ? [...text.replace(/url\(\s*(['"]?)data:[\s\S]*?\1\s*\)/g, '').matchAll(/@import\s+(?:url\()?['"]?([^'")\s]+)|url\(\s*['"]?(?!data:|https?:|#)([^'")]+)['"]?\s*\)/g)].map(match => match[1] ?? match[2])
        : [];
  return matches.map(reference => posix.normalize(posix.join(posix.dirname(path), reference)));
}

function applyNativeEdits(path, bytes) {
  const edits = NATIVE_EDITS[path];
  if (!edits) return bytes;
  let text = bytes.toString('utf8');
  for (const [from, to] of edits) {
    const count = text.split(from).length - 1;
    if (count !== 1) throw new Error(`Native build: expected exactly one ${JSON.stringify(from)} in ${path}, found ${count}`);
    text = text.replace(from, to);
  }
  return Buffer.from(text, 'utf8');
}

export async function build(
  root = fileURLToPath(new URL('../', import.meta.url)),
  { target = 'web', apiOrigin, releaseGuard = false } = {},
) {
  if (!BUILD_TARGETS.includes(target)) throw new Error(`Unknown build target: ${target}`);
  const isOnlineNative = ONLINE_NATIVE_TARGETS.includes(target);
  const isStore = STORE_TARGETS.includes(target);
  if (!isOnlineNative && (apiOrigin !== undefined || releaseGuard)) {
    throw new Error(`${target} build: apiOrigin and releaseGuard are only supported for --target ios and --target android`);
  }
  root = resolve(root);
  const output = join(root, 'dist');
  const previous = await lstat(output).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (previous && (!previous.isDirectory() || previous.isSymbolicLink())) throw new Error('dist must be a regular directory');
  const defaultOrigin = target === 'android' ? DEFAULT_ANDROID_API_ORIGIN : DEFAULT_IOS_API_ORIGIN;
  const resolvedApiOrigin = isOnlineNative
    ? validateApiOrigin(apiOrigin ?? defaultOrigin, { releaseGuard, target })
    : null;
  // _headers is Cloudflare's hosting file; ios/android derive their meta CSP from it without shipping it.
  const headersSource = target === 'web' || isOnlineNative ? await readRegular(root, 'hosting/_headers') : null;
  const nativeCsp = isOnlineNative ? generateNativeCsp(headersSource.toString('utf8'), resolvedApiOrigin, { target }) : null;
  const { version } = JSON.parse(await readRegular(root, 'package.json'));
  // Validate every source before replacing an earlier build. Never recurse through the repo.
  // Web-only SEO/GEO static pages and feeds ship exclusively on target === 'web', never in mobile/desktop binaries.
  const webSeoFiles = target === 'web' && existsSync(join(root, 'hosting/seo-assets.json'))
    ? JSON.parse((await readRegular(root, 'hosting/seo-assets.json')).toString('utf8'))
    : [];
  const shipped = (target === 'native'
    ? PUBLIC_FILES.filter(path => !NATIVE_EXCLUDED.includes(path))
    : isOnlineNative
      ? [...PUBLIC_FILES, ...ONLINE_NATIVE_EXTRA_FILES.filter(path => !PUBLIC_FILES.includes(path))]
      : [...PUBLIC_FILES, ...webSeoFiles.filter(path => !PUBLIC_FILES.includes(path))])
    // Store builds leave out the Stage (Decision 1 (a)) and 萬象集市 (ios & android: Decision 36, owner 2026-12-11; offline native: I8); web keeps both.
    .filter(path => !isStore || (!isStoreExcluded(path) && !isTradingPostExcluded(path)));
  const files = await Promise.all(shipped.map(async path => {
    let bytes = await readRegular(root, path);
    if (target === 'native') bytes = applyNativeEdits(path, bytes);
    if (isStore) bytes = applyStoreEdits(target, path, bytes);
    if (target === 'native') return { path, bytes };
    if (isOnlineNative && path.endsWith('.html')) return { path, bytes: injectNativeHtml(path, bytes, nativeCsp, { target }) };
    if (isOnlineNative && path === 'app.mjs') return { path, bytes: applyOnlineNativeAppEdit(path, bytes) };
    return { path, bytes };
  }));
  if (target === 'native') {
    for (const { path, bytes } of files) {
      const excluded = localReferences(path, bytes.toString('utf8')).find(reference => NATIVE_EXCLUDED.includes(reference));
      if (excluded) throw new Error(`Native build: ${path} still refers to ${excluded}, which the store build leaves out`);
    }
    // Every name a shipped module takes from the inert stand-in must be one it exports.
    const offline = files.find(file => file.path === NATIVE_OFFLINE);
    const provided = offline ? exportedNames(offline.bytes.toString('utf8')) : new Set();
    for (const { path, bytes } of files) {
      if (!path.endsWith('.mjs')) continue;
      const missing = importedNames(path, bytes.toString('utf8'), NATIVE_OFFLINE).filter(name => name === '*' || !provided.has(name));
      if (missing.length) throw new Error(`Native build: ${path} imports ${missing.join(', ')} from ${NATIVE_OFFLINE}, which ${offline ? `does not export ${missing.length > 1 ? 'them' : 'it'} by that name` : 'the build does not ship'}; give ${NATIVE_OFFLINE} an inert export for each name app.mjs takes from account-client.mjs and account-ui.mjs`);
    }
  }
  if (isOnlineNative) {
    if (files.some(file => file.path === 'build-config.mjs')) {
      throw new Error(`${target} build: build-config.mjs is generated per build and must not be static in PUBLIC_FILES`);
    }
    files.push({
      path: 'build-config.mjs',
      bytes: Buffer.from(renderBuildConfig({ target, accounts: 'native', apiOrigin: resolvedApiOrigin, clientVersion: version }), 'utf8'),
    });
  }
  if (isStore) {
    assertStoreFirewall(target, files);
    assertStoreLeavesOutStage(target, files);
    assertStoreLeavesOutTradingPost(target, files);
  }
  // Only the web build ships _headers and robots.txt; native/ios/android shells serve dist/ locally.
  const headers = target === 'web' ? headersSource : null;
  const robots = target === 'web' ? await readRegular(root, 'hosting/robots.txt') : null;
  let commit = null;
  try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  const assets = files.map(({ path, bytes }) => ({ path, bytes: bytes.length, sha256: sha256(bytes) }));
  const release = {
    schemaVersion: 1,
    name: 'mythseal',
    ...(target === 'web' ? {} : { target }),
    ...(isOnlineNative ? { apiOrigin: resolvedApiOrigin, accountsMode: 'native', cspConnectSrc: resolvedApiOrigin } : {}),
    clientVersion: version,
    gitCommit: commit,
    assetsManifestSHA256: sha256(JSON.stringify(assets)),
    assets,
    hostingHeadersSHA256: headers ? sha256(headers) : null,
    contractRefs: [],
    // Offline native builds strip 旅程閣 (journey-archive-ui); web, ios, and android ship it.
    // 萬象集市 (trading-post-ui) ships on web only in v0.7.0 (ios & android: Decision 36, owner 2026-12-11; offline native: I8).
    enabledFeatures: [
      'offline-game',
      'local-backpack',
      'npc-market',
      ...(target === 'native' ? [] : ['journey-archive-ui']),
      ...(target === 'web' ? ['trading-post-ui'] : []),
    ],
    // Offline native builds start no account client (account-offline.mjs); web, ios, and android gate account features at runtime.
    // Trading Post runtime gating applies on web only while store builds leave 萬象集市 out for v0.7.0.
    runtimeGatedFeatures: target === 'native'
      ? []
      : ['email-login', 'private-journey-backup', ...(target === 'web' ? ['trading-post'] : [])],
  };
  await rm(output, { recursive: true, force: true });
  for (const { path, bytes } of files) {
    await mkdir(dirname(join(output, path)), { recursive: true });
    await writeFile(join(output, path), bytes);
  }
  if (headers) await writeFile(join(output, '_headers'), headers);
  if (robots) await writeFile(join(output, 'robots.txt'), robots);
  await writeFile(join(output, 'release.json'), JSON.stringify(release, null, 2) + '\n');
  return release;
}

/** The command line: `--target <name>` or `--target=<name>`, web when absent. Optional
 * `--api-origin <https-origin>` and `--release-guard` apply to `--target ios` only. Any other
 * option or stray argument is refused rather than silently falling back to the web build. */
export function parseBuildArgs(args) {
  const { values } = parseArgs({
    args,
    options: {
      target: { type: 'string', default: 'web' },
      'api-origin': { type: 'string' },
      'release-guard': { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  const parsed = { target: values.target };
  if (values['api-origin'] !== undefined) parsed.apiOrigin = values['api-origin'];
  if (values['release-guard']) parsed.releaseGuard = true;
  return parsed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { target, apiOrigin, releaseGuard } = parseBuildArgs(process.argv.slice(2));
  const isOnlineNative = ONLINE_NATIVE_TARGETS.includes(target);
  const resolvedOrigin = isOnlineNative && apiOrigin === undefined && process.env.MYTHSEAL_API_ORIGIN
    ? process.env.MYTHSEAL_API_ORIGIN
    : apiOrigin;
  const envGuard = (target === 'ios' && process.env.MYTHSEAL_IOS_RELEASE_GUARD === '1')
    || (target === 'android' && process.env.MYTHSEAL_ANDROID_RELEASE_GUARD === '1');
  const resolvedGuard = Boolean(releaseGuard || envGuard);
  const release = await build(undefined, {
    target,
    ...(resolvedOrigin !== undefined ? { apiOrigin: resolvedOrigin } : {}),
    ...(resolvedGuard ? { releaseGuard: true } : {}),
  });
  console.log(`Built Mythseal ${release.clientVersion}${target === 'web' ? '' : ` (${target}${release.apiOrigin ? ` -> ${release.apiOrigin}` : ''})`}: ${release.assets.length} public files, manifest ${release.assetsManifestSHA256}`);
}
