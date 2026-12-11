#!/usr/bin/env node
/**
 * Canonical machine-readable file-to-smoke map for PR reviewers (docs/DEV-GROUP.md §Guards).
 *
 * Maps changed repository paths to the local browser/app smokes that must run before accepting
 * a PR, and flags core paths requiring cross-runtime acceptance (docs/DEV-GROUP.md §Review and merge #3).
 *
 * Usage:
 *   node tools/smoke-map.mjs <file...>
 *   node tools/smoke-map.mjs --diff [baseRef]        # defaults to origin/main
 *   node tools/smoke-map.mjs --staged
 *   node tools/smoke-map.mjs --list [--json]
 *   node tools/smoke-map.mjs --diff origin/main --lane stage [--json]
 *   node tools/smoke-map.mjs --diff origin/main --game-url http://127.0.0.1:4320
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLoopbackGameUrl } from './smoke-url.mjs';

export const LANE_PORT_BLOCKS = Object.freeze({
  claude: Object.freeze({ start: 4300, end: 4319 }),
  stage: Object.freeze({ start: 4320, end: 4339 }),
  shell: Object.freeze({ start: 4340, end: 4359 }),
  docs: Object.freeze({ start: 4360, end: 4379 }),
});

/**
 * Smoke scripts that target live hosted environments or require hosted credentials,
 * intentionally excluded from the local loopback PR smoke map.
 */
export const NON_LOCAL_SMOKES = Object.freeze([
  'tools/staging-smoke.mjs',
]);

/**
 * Canonical registry of local browser/app verification smokes.
 * Every `script` path must exist in the repository (enforced by tests/smoke-map.test.mjs).
 */
export const SMOKES = Object.freeze({
  account: Object.freeze({
    id: 'account',
    script: 'tools/account-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Account UI integration smoke with intercepted fixture APIs.',
  }),
  atelier: Object.freeze({
    id: 'atelier',
    script: 'tools/atelier-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Atelier art-preview showcase smoke.',
  }),
  back: Object.freeze({
    id: 'back',
    script: 'tools/back-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'D1 Back navigation stack, overlays, card pages, modals, and 旅程閣 layering.',
  }),
  backpack: Object.freeze({
    id: 'backpack',
    script: 'tools/backpack-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Backpack inventory UI smoke.',
  }),
  'battle-presentation': Object.freeze({
    id: 'battle-presentation',
    script: 'tools/battle-presentation-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Battle resource HUDs and accepted-result playback smoke.',
  }),
  'battle-table': Object.freeze({
    id: 'battle-table',
    script: 'tools/battle-table-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Q0 battle-table layout, hit-testing, Fury/bid privacy, and fit sweep.',
  }),
  classics: Object.freeze({
    id: 'classics',
    script: 'tools/classics-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Classics deck, cards, and visual asset smoke.',
  }),
  coach: Object.freeze({
    id: 'coach',
    script: 'tools/coach-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'D3 first-battle coach marks and formula teaching smoke.',
  }),
  'collection-display': Object.freeze({
    id: 'collection-display',
    script: 'tools/collection-display-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Grouped collection, codex, and printing display smoke.',
  }),
  command: Object.freeze({
    id: 'command',
    script: 'tools/command-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Q1 local-command ledger, profile fence, and Web Locks smoke.',
  }),
  desktop: Object.freeze({
    id: 'desktop',
    script: 'tools/desktop-smoke.mjs',
    runner: 'node',
    target: 'desktop-electron',
    needsGameUrl: false,
    description: 'Electron desktop shell and Steam Auto-Cloud journey mirror smoke.',
  }),
  expansion: Object.freeze({
    id: 'expansion',
    script: 'tools/expansion-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Campaign, activity, expansion progression, and dialog/modal smoke.',
  }),
  guide: Object.freeze({
    id: 'guide',
    script: 'tools/guide-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'T1 first-visit teaching hints and portrait slot fit smoke.',
  }),
  honglou: Object.freeze({
    id: 'honglou',
    script: 'tools/honglou-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Honglou (HL-01) literary-card showcase smoke.',
  }),
  immersion: Object.freeze({
    id: 'immersion',
    script: 'tools/immersion-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Mist Gate and Sanctuary stage immersion smoke.',
  }),
  inheritance: Object.freeze({
    id: 'inheritance',
    script: 'tools/inheritance-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Card inheritance flow with native browser locks smoke.',
  }),
  journey: Object.freeze({
    id: 'journey',
    script: 'tools/journey-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Core player journey progression, packs, and battles smoke.',
  }),
  landscape: Object.freeze({
    id: 'landscape',
    script: 'tools/landscape-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Short-landscape mobile layout and fallback checks.',
  }),
  liaozhai: Object.freeze({
    id: 'liaozhai',
    script: 'tools/liaozhai-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Liaozhai (LZ-01) literary-card showcase smoke.',
  }),
  'map-piece': Object.freeze({
    id: 'map-piece',
    script: 'tools/map-piece-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'World map, map piece, and map stage smoke.',
  }),
  'market-proto': Object.freeze({
    id: 'market-proto',
    script: 'tools/market-proto-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Market prototype persona switching, policy banner, and trade flow smoke.',
  }),
  native: Object.freeze({
    id: 'native',
    script: 'tools/native-smoke.mjs',
    runner: 'node',
    target: 'native-dist',
    needsGameUrl: true,
    description: 'Offline store-build (dist/) Capacitor bridge, zh-Hant-only, and Stage-absence smoke.',
  }),
  navigation: Object.freeze({
    id: 'navigation',
    script: 'tools/navigation-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Game-shell navigation and scene transition regression smoke.',
  }),
  'profile-recovery': Object.freeze({
    id: 'profile-recovery',
    script: 'tools/profile-recovery-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Recovery exports, failed startup handling, and native-lock pack races smoke.',
  }),
  'save-durability': Object.freeze({
    id: 'save-durability',
    script: 'tools/save-durability-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'D2 save durability, backup prompts, import/export, and cloud restore smoke.',
  }),
  shell: Object.freeze({
    id: 'shell',
    script: 'tools/shell-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'N1 mobile shell safe areas, narrow widths, landscape dock, and touch rules smoke.',
  }),
  smoke: Object.freeze({
    id: 'smoke',
    script: 'tools/smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Baseline web shell boot and core flow smoke.',
  }),
  'stage-browser': Object.freeze({
    id: 'stage-browser',
    script: 'tests/stage-browser.test.mjs',
    runner: 'node-test',
    target: 'self-hosted',
    needsGameUrl: false,
    description: 'Live Chromium WebGL Stage sandbox, comfort profile, and viewport suite.',
  }),
  stories: Object.freeze({
    id: 'stories',
    script: 'tools/stories-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Four-world stories and weekly quest integration smoke.',
  }),
  'trading-post': Object.freeze({
    id: 'trading-post',
    script: 'tools/trading-post-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Trading Post (萬象集市) feature-gated screen and scripted ledger smoke.',
  }),
  viewport: Object.freeze({
    id: 'viewport',
    script: 'tools/viewport-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'Independent viewport framing and real UI pagination smoke.',
  }),
  'wx01-box': Object.freeze({
    id: 'wx01-box',
    script: 'tools/wx01-box-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'WX-01 pack/box purchase, opening, and native-lock smoke.',
  }),
  'wx01-presentation': Object.freeze({
    id: 'wx01-presentation',
    script: 'tools/wx01-presentation-smoke.mjs',
    runner: 'node',
    target: 'web',
    needsGameUrl: true,
    description: 'WX-01 card printing, foil/alt presentation, and leader selection smoke.',
  }),
});

/**
 * Local tools that read, derive, or store secrets or credentials and therefore require
 * cross-runtime acceptance (docs/DEV-GROUP.md §Review and merge #3, amended 2026-12-11, PR #140).
 */
export const SECRET_CREDENTIAL_TOOLS = Object.freeze([
  'tools/android-key.swift',
  'tools/android-play-preflight.mjs',
  'tools/connect.py',
  'tools/connections.mjs',
  'tools/deploy.mjs',
  'tools/erasure-reapply.mjs',
  'tools/live-account-check.mjs',
  'tools/mobile-release.mjs',
  'tools/owner-readback.sh',
  'tools/review-code-hmac.mjs',
  'tools/staging-smoke.mjs',
  'tools/staging-trading-gates.mjs',
  'tools/steam-release.mjs',
  'tools/supabase-guard.mjs',
  'tools/supabase-safe.mjs',
]);

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SECRET_CREDENTIAL_TOOL_RE = new RegExp(
  `^(?:${SECRET_CREDENTIAL_TOOLS.map(escapeRegex).join('|')})$|^tools/[^/]*(?:secret|credential|hmac|keychain|vault|token)[^/]*\\.(?:mjs|js|py|sh|swift)$`,
  'i',
);

/**
 * Core paths requiring cross-runtime (Claude <-> Gemini) acceptance before merge
 * (docs/DEV-GROUP.md §Review and merge #3).
 */
export const CORE_PATH_RULES = Object.freeze([
  { id: 'core-shell-engine', match: /^(?:app|engine|progression|wx01-pack|account-client)\.mjs$/ },
  { id: 'core-backend', match: /^(?:server|supabase)\// },
  { id: 'core-wrangler', match: /^wrangler(?:\.[^/]+)?\.jsonc$/ },
  {
    id: 'core-save-format',
    match: /^(?:cloud-save|profile-store|profile-fence|local-commands|command-ledger|inheritance|save-status|save-ui|native-shell)\.mjs$|^desktop\/src\/save-(?:store|paths)\.mjs$/,
  },
  {
    id: 'core-store-isolation',
    match: /^(?:account-offline|account-native-transport|market-tab-adapter|platform)\.mjs$|^tools\/build\.mjs$|^hosting\/public-assets\.json$/,
  },
  { id: 'core-mobile-native', match: /^(?:ios|android)\// },
  { id: 'core-secrets-credentials', match: SECRET_CREDENTIAL_TOOL_RE },
]);

/**
 * Ordered file-pattern rules mapping repository paths to required local smokes.
 * All matching rules accumulate so cross-cutting files trigger every relevant smoke.
 */
export const FILE_RULES = Object.freeze([
  // Self-referential smoke files: editing any smoke script runs that smoke itself.
  { match: /^tools\/([a-z0-9-]+)-smoke\.mjs$/, smokes: (m) => (SMOKES[m[1]] ? [m[1]] : []) },
  { match: /^tools\/smoke\.mjs$/, smokes: ['smoke'] },
  { match: /^tools\/smoke-url\.mjs$/, smokes: ['smoke'] },
  { match: /^tools\/battle-measure\.mjs$/, smokes: ['battle-table'] },
  { match: /^tests\/stage-browser\.test\.mjs$/, smokes: ['stage-browser'] },
  { match: /^tools\/viewport-browser-helpers\.mjs$/, smokes: ['back', 'expansion', 'shell', 'viewport'] },
  { match: /^tests\/support\/trading-post-ledger\.mjs$/, smokes: ['trading-post'] },
  { match: /^tools\/serve\.py$/, smokes: ['smoke'] },

  // Stage (WebGL / PixiJS standalone sandbox)
  { match: /^stage\.html$|^stage\//, smokes: ['stage-browser'] },

  // Account, auth, cloud save, durability, recovery, local commands
  { match: /^account-client\.mjs$|^account-ui\.mjs$|^account\.css$/, smokes: ['account', 'back', 'save-durability'] },
  { match: /^account-offline\.mjs$|^account-native-transport\.mjs$/, smokes: ['account', 'back', 'native', 'save-durability'] },
  { match: /^cloud-save\.mjs$|^save-status\.mjs$|^save-ui\.mjs$|^saves\.css$/, smokes: ['back', 'profile-recovery', 'save-durability'] },
  { match: /^profile-store\.mjs$|^profile-fence\.mjs$/, smokes: ['command', 'profile-recovery', 'save-durability'] },
  { match: /^local-commands\.mjs$|^command-ledger\.mjs$/, smokes: ['command', 'save-durability'] },
  { match: /^native-shell\.mjs$/, smokes: ['native', 'save-durability', 'shell'] },

  // Core entrypoints & shared shell styling
  { match: /^(?:index\.html|app\.mjs|bootstrap\.mjs)$/, smokes: ['back', 'navigation', 'save-durability', 'shell', 'smoke', 'viewport'] },
  { match: /^(?:styles|mythseal-artifact|card-frames)\.css$/, smokes: ['battle-table', 'landscape', 'shell', 'smoke', 'viewport'] },
  { match: /^i18n\.mjs$/, smokes: ['native', 'shell', 'smoke'] },
  { match: /^platform\.mjs$/, smokes: ['native', 'shell', 'smoke'] },
  { match: /^first-visit\.mjs$/, smokes: ['coach', 'guide', 'smoke'] },
  { match: /^glossary\.mjs$/, smokes: ['classics', 'navigation', 'smoke'] },
  { match: /^guardian-style\.mjs$/, smokes: ['battle-presentation', 'collection-display', 'smoke'] },
  { match: /^cultural-materials\.mjs$/, smokes: ['battle-presentation', 'collection-display', 'smoke', 'stage-browser'] },
  { match: /^experience\.mjs$/, smokes: ['battle-presentation', 'journey', 'smoke'] },
  { match: /^motion-springs\.mjs$/, smokes: ['battle-presentation', 'navigation', 'smoke'] },

  // Engine, progression, collection, backpack
  { match: /^engine\.mjs$/, smokes: ['battle-presentation', 'battle-table', 'classics', 'journey', 'smoke'] },
  { match: /^progression\.mjs$/, smokes: ['expansion', 'journey', 'save-durability', 'smoke', 'stories', 'wx01-box'] },
  { match: /^(?:collection|collection-display|codex-ui)\.mjs$|^codex\.css$/, smokes: ['back', 'collection-display', 'viewport'] },
  { match: /^backpack-ui\.mjs$|^backpack\.css$/, smokes: ['backpack', 'shell', 'viewport'] },

  // Navigation, viewport, dialogs / modals (incl. PR #115 modal coverage)
  { match: /^(?:nav-stack|navigation-ui)\.mjs$|^(?:navigation|scene-navigation)\.css$/, smokes: ['back', 'navigation', 'shell'] },
  { match: /^viewport\.(?:mjs|css)$/, smokes: ['landscape', 'shell', 'viewport'] },
  { match: /^scene-(?:dialogs|adapters)\.mjs$|^scene-(?:dialogs|content)\.css$/, smokes: ['back', 'expansion', 'navigation', 'shell'] },

  // Battle & teaching
  { match: /^battle-ui\.mjs$|^battle\.css$/, smokes: ['back', 'battle-presentation', 'battle-table', 'coach'] },
  { match: /^battle-(?:presentation|stage)\.mjs$|^battle-stage\.css$/, smokes: ['battle-presentation', 'battle-table'] },
  { match: /^battle-teaching\.(?:mjs|css)$/, smokes: ['battle-table', 'coach', 'guide'] },

  // Packs, WX-01, printing catalogue, card presentation
  { match: /^pack-[^/]+\.(?:mjs|css)$/, smokes: ['journey', 'wx01-box', 'wx01-presentation'] },
  { match: /^(?:wx01-[^/]+|printing-catalogue|card-presentation)\.mjs$|^wx01\.css$/, smokes: ['collection-display', 'wx01-box', 'wx01-presentation'] },

  // Campaign, expansion, adventure, map, stories, immersion, inheritance, guide, playtest
  { match: /^expansion(?:-[^/]+)?\.(?:mjs|css)$|^(?:activity|campaign)-content\.mjs$/, smokes: ['back', 'expansion', 'viewport'] },
  { match: /^adventure(?:-ui)?\.(?:mjs|css)$/, smokes: ['expansion', 'map-piece', 'shell', 'viewport'] },
  { match: /^map-(?:piece|stage)\.(?:mjs|css)$/, smokes: ['expansion', 'map-piece'] },
  { match: /^stories\.(?:mjs|css)$|^story-journey\.mjs$/, smokes: ['classics', 'journey', 'stories'] },
  { match: /^classics\.css$/, smokes: ['classics', 'stories'] },
  { match: /^mist-gate(?:-ui)?\.(?:mjs|css)$|^sanctuary-[^/]+\.(?:mjs|css)$/, smokes: ['immersion', 'navigation'] },
  { match: /^inheritance(?:-ui)?\.(?:mjs|css)$/, smokes: ['back', 'inheritance'] },
  { match: /^guide\.css$|^guide\//, smokes: ['guide'] },
  { match: /^playtest(?:\.html|-supply(?:-ui)?\.mjs)$/, smokes: ['navigation', 'smoke'] },

  // Trading Post & Market prototype
  { match: /^trading-post(?:-[^/]+)?\.(?:mjs|css)$/, smokes: ['trading-post'] },
  { match: /^market-(?:core|tab-adapter)\.mjs$|^market-proto\.(?:html|mjs|css)$/, smokes: ['market-proto'] },

  // Literary showcases & Atelier
  { match: /^atelier\.(?:html|mjs|css)$|^assets\/(?:derived\/(?:display|native)\/)?studies\//, smokes: ['atelier'] },
  { match: /^honglou(?:-cards)?\.(?:html|mjs|css)$|^assets\/hl01\//, smokes: ['honglou'] },
  { match: /^liaozhai(?:-cards)?\.(?:html|mjs|css)$|^assets\/lz01\//, smokes: ['liaozhai'] },

  // Shipping, source, & derived visual assets
  { match: /^assets\/(?:derived\/(?:display|native)\/)?wx01\//, smokes: ['wx01-box', 'wx01-presentation'] },
  { match: /^assets\/(?:derived\/(?:display|native)\/)?expansion\//, smokes: ['collection-display', 'expansion'] },
  { match: /^assets\/(?:derived\/(?:display|native)\/)?(?:maps\/|world-map\.(?:webp|png)$)/, smokes: ['expansion', 'map-piece'] },
  { match: /^assets\/(?:derived\/(?:display|native)\/)?scenes\//, smokes: ['immersion', 'smoke'] },
  { match: /^assets\/(?:derived\/(?:display|native)\/)?rules\//, smokes: ['battle-table', 'coach'] },
  {
    match: /^assets\/(?:mark\.svg$|derivatives\.json$|derived\/manifest\.json$|(?:derived\/(?:display|native)\/)?(?:classics|portraits)\.(?:webp|png)$|src\/)/,
    smokes: ['classics', 'smoke', 'viewport'],
  },

  // Build manifests, native targets, desktop Electron
  { match: /^hosting\/(?:public|preview)-assets\.json$|^tools\/build\.mjs$/, smokes: ['native', 'smoke'] },
  { match: /^desktop\//, smokes: ['desktop'] },
  { match: /^(?:ios|android)\/|^capacitor\.config\.json$/, smokes: ['native'] },
]);

/**
 * Paths explicitly known to require no local browser smokes (unit tests, docs, backend,
 * SEO static pages, CI config, build/ops scripts). Anything matching neither FILE_RULES
 * nor NO_SMOKE_RULES is flagged in `unmappedFiles` and falls back to `smoke`.
 */
export const NO_SMOKE_RULES = Object.freeze([
  /^docs\//,
  /^(?:README|ROADMAP|AGENTS|CONTRIBUTING)\.md$/,
  /^(?:privacy\.html|llms(?:-full)?\.txt|sitemap\.xml|catalog\.json|seo\.css)$/,
  /^(?:\.env\.example|\.gitignore|Gemfile(?:\.lock)?|package(?:-lock)?\.json|Connect\.command|Play\.command)$/,
  /^[0-9a-f]{32}\.txt$/,
  /^(?:\.github|server|supabase|contracts|fastlane|steam|store-assets|resources)\//,
  /^(?:cards|en|factions|fair-play|shenmoling|social|worlds)\//,
  /^wrangler(?:\.[^/]+)?\.jsonc$/,
  /^hosting\/(?:_headers|robots\.txt|seo-assets\.json|www\.mjs|wrangler\.preview\.jsonc)$/,
  /^tests\//,
  /^tools\//,
]);

export function normalizeRepoPath(filePath) {
  if (typeof filePath !== 'string') return '';
  return filePath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

export function isCorePath(filePath) {
  const norm = normalizeRepoPath(filePath);
  if (!norm) return false;
  return CORE_PATH_RULES.some((rule) => rule.match.test(norm));
}

export function validateLoopbackUrl(rawUrl) {
  return requireLoopbackGameUrl('smoke-map --game-url', {
    env: { GAME_URL: typeof rawUrl === 'string' ? rawUrl : '' },
    varName: 'GAME_URL',
  }).origin;
}

export function formatSmokeCommand(smoke, options = {}) {
  const { gameUrl = null } = options;
  const baseCmd = smoke.runner === 'node-test'
    ? `node --test ${smoke.script}`
    : `node ${smoke.script}`;
  if (!smoke.needsGameUrl) return baseCmd;
  const urlExpr = gameUrl || 'http://127.0.0.1:<port>';
  return `GAME_URL=${urlExpr} ${baseCmd}`;
}

export function listSmokes(options = {}) {
  return Object.keys(SMOKES)
    .sort()
    .map((id) => {
      const smoke = SMOKES[id];
      return {
        ...smoke,
        command: formatSmokeCommand(smoke, options),
      };
    });
}

export function resolveSmokes(files, options = {}) {
  const { gameUrl = null } = options;
  const uniqueFiles = [...new Set(files.map(normalizeRepoPath).filter(Boolean))].sort();

  /** @type {Map<string, Set<string>>} */
  const smokeToFiles = new Map();
  const unmappedFiles = [];
  const corePaths = [];

  for (const file of uniqueFiles) {
    if (isCorePath(file)) {
      corePaths.push(file);
    }

    const matchedIds = new Set();
    for (const rule of FILE_RULES) {
      const m = rule.match.exec(file);
      if (!m) continue;
      const ids = typeof rule.smokes === 'function' ? rule.smokes(m) : rule.smokes;
      for (const id of ids) {
        if (!SMOKES[id]) {
          throw new Error(`Internal smoke-map error: unknown smoke id "${id}" matched by "${file}".`);
        }
        matchedIds.add(id);
      }
    }

    if (matchedIds.size > 0) {
      for (const id of matchedIds) {
        if (!smokeToFiles.has(id)) smokeToFiles.set(id, new Set());
        smokeToFiles.get(id).add(file);
      }
      continue;
    }

    const explicitlyNoSmoke = NO_SMOKE_RULES.some((re) => re.test(file));
    if (!explicitlyNoSmoke) {
      unmappedFiles.push(file);
      if (!smokeToFiles.has('smoke')) smokeToFiles.set('smoke', new Set());
      smokeToFiles.get('smoke').add(file);
    }
  }

  const smokes = [...smokeToFiles.keys()]
    .sort()
    .map((id) => {
      const smoke = SMOKES[id];
      return {
        ...smoke,
        command: formatSmokeCommand(smoke, { gameUrl }),
        matchedFiles: [...smokeToFiles.get(id)].sort(),
      };
    });

  const requiresCrossRuntimeAccept = corePaths.length > 0;
  return {
    files: uniqueFiles,
    smokes,
    unmappedFiles,
    corePaths,
    reviewTier: requiresCrossRuntimeAccept ? 'tier-2-cross-runtime' : 'tier-1-any-non-author',
    requiresCrossRuntimeAccept,
  };
}

export function getDiffFiles(baseRef = 'origin/main', options = {}) {
  const { cwd = process.cwd(), staged = false } = options;
  const gitArgs = staged
    ? ['diff', '--cached', '--name-only', '--diff-filter=ACMRTUXB']
    : ['diff', '--name-only', '--diff-filter=ACMRTUXB', baseRef.includes('..') ? baseRef : `${baseRef}...HEAD`];
  const output = execFileSync('git', gitArgs, { cwd, encoding: 'utf8' });
  return output
    .split(/\r?\n/)
    .map(normalizeRepoPath)
    .filter(Boolean);
}

function printHelp() {
  console.log(`Usage:
  node tools/smoke-map.mjs <file...>
  node tools/smoke-map.mjs --diff [baseRef]        # default: origin/main
  node tools/smoke-map.mjs --staged
  node tools/smoke-map.mjs --list

Options:
  --json                 Print deterministic machine-readable JSON
  --lane <name>          Use default port for lane (claude|stage|shell|docs)
  --game-url <url>       Use explicit loopback GAME_URL in printed commands
  --help, -h             Show this help message

Port blocks (docs/DEV-GROUP.md §Guards):
  claude: 4300-4319 | stage: 4320-4339 | shell: 4340-4359 | docs: 4360-4379`);
}

function parseCliArgs(argv) {
  const opts = {
    files: [],
    diffRef: null,
    staged: false,
    list: false,
    json: false,
    gameUrl: null,
    lane: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--list') {
      opts.list = true;
    } else if (arg === '--staged') {
      opts.staged = true;
    } else if (arg === '--diff') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        opts.diffRef = next;
        i += 1;
      } else {
        opts.diffRef = 'origin/main';
      }
    } else if (arg.startsWith('--diff=')) {
      opts.diffRef = arg.slice('--diff='.length) || 'origin/main';
    } else if (arg === '--game-url') {
      const next = argv[i + 1];
      if (!next) throw new Error('--game-url requires a value.');
      opts.gameUrl = validateLoopbackUrl(next);
      i += 1;
    } else if (arg.startsWith('--game-url=')) {
      opts.gameUrl = validateLoopbackUrl(arg.slice('--game-url='.length));
    } else if (arg === '--lane') {
      const next = argv[i + 1];
      if (!next) throw new Error('--lane requires a value (claude|stage|shell|docs).');
      opts.lane = next.toLowerCase();
      i += 1;
    } else if (arg.startsWith('--lane=')) {
      opts.lane = arg.slice('--lane='.length).toLowerCase();
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      opts.files.push(arg);
    }
  }

  if (opts.lane) {
    const block = LANE_PORT_BLOCKS[opts.lane];
    if (!block) {
      throw new Error(`Unknown --lane "${opts.lane}": expected one of ${Object.keys(LANE_PORT_BLOCKS).join(', ')}.`);
    }
    if (!opts.gameUrl) {
      opts.gameUrl = `http://127.0.0.1:${block.start}`;
    }
  }

  return opts;
}

function formatTextReport(result) {
  const lines = [];
  lines.push(`Review tier: ${result.reviewTier}${result.requiresCrossRuntimeAccept ? ' (cross-runtime accept required)' : ''}`);
  if (result.corePaths.length > 0) {
    lines.push(`Core paths (${result.corePaths.length}): ${result.corePaths.join(', ')}`);
  }
  if (result.smokes.length === 0) {
    lines.push(`Mapped smokes (0): none required for ${result.files.length} file(s).`);
  } else {
    lines.push(`Mapped smokes (${result.smokes.length}):`);
    for (const smoke of result.smokes) {
      const note = smoke.target === 'native-dist'
        ? ' [requires dist/ from npm run build:native]'
        : smoke.target === 'desktop-electron'
          ? ' [Electron desktop bundle]'
          : '';
      lines.push(`  - ${smoke.id}: ${smoke.command}${note}`);
      lines.push(`    because: ${smoke.matchedFiles.join(', ')}`);
    }
  }
  if (result.unmappedFiles.length > 0) {
    lines.push(`Unmapped files (fallback -> smoke): ${result.unmappedFiles.join(', ')}`);
  }
  return lines.join('\n');
}

function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    console.error(`smoke-map: ${err.message}`);
    process.exit(2);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.list) {
    const smokes = listSmokes({ gameUrl: opts.gameUrl });
    if (opts.json) {
      console.log(JSON.stringify({ smokes, lanePortBlocks: LANE_PORT_BLOCKS }, null, 2));
    } else {
      for (const s of smokes) {
        console.log(`${s.id}\t${s.script}\t${s.target}\t${s.command}`);
      }
    }
    process.exit(0);
  }

  let files = [...opts.files];
  if (opts.staged) {
    files = files.concat(getDiffFiles(undefined, { staged: true }));
  }
  if (opts.diffRef) {
    files = files.concat(getDiffFiles(opts.diffRef));
  }

  if (files.length === 0 && !opts.diffRef && !opts.staged) {
    console.error('smoke-map: provide one or more file paths, --diff [baseRef], --staged, or --list (use --help for usage).');
    process.exit(2);
  }

  const result = resolveSmokes(files, { gameUrl: opts.gameUrl });
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatTextReport(result));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main();
}
