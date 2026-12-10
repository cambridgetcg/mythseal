/** Preflight checks, cross-OS depot verification, deterministic SteamPipe VDF generation,
 * job summary rendering and local doctor checks for .github/workflows/steam.yml.
 * Prints secret names, never values. Zero npm dependencies. */
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { NATIVE_EXCLUDED, STORE_EXCLUDED, STORE_EXCLUDED_PREFIXES, isStoreExcluded, localeScopeOf } from './build.mjs';

const STEAM_ID_MAX = 2147483647;
const DEPOT_KEYS = Object.freeze(['win', 'mac', 'linux']);
/** Where `npm --prefix desktop run pack:*` leaves each unpacked depot (electron-builder's output
 * directory; .github/workflows/steam.yml archives these same folders). */
export const LOCAL_PACK_DIRS = Object.freeze({
  win: 'build/desktop/win-unpacked',
  mac: 'build/desktop/mac-universal',
  linux: 'build/desktop/linux-unpacked',
});
/** The exclusions desktop/electron-builder.json's app-web filter must carry so packing skips the
 * Stage even from a web dist/: derived from tools/build.mjs, so a new Stage path there is
 * demanded here too. */
export const STAGE_PACK_FILTER = Object.freeze([
  ...STORE_EXCLUDED.map(file => `!${file}`),
  ...STORE_EXCLUDED_PREFIXES.map(prefix => `!${prefix}**`),
]);

/** What a store web root (a depot's app-web, or dist/ before packing) is held to: no Stage file
 * at its top (stage.html, stage/: web only by URL, the owner's Decision 1 (a) of 2026-12-09), none
 * listed in its release.json, and an i18n.mjs in the store's single-language scope (zh-Hant only,
 * Decision 27 (b)). Reading the folder catches any letter case. Returns the problems, each
 * phrased to follow the root's name. */
export function storeWebRootProblems(webRoot, release) {
  const stage = [...new Set([
    ...(existsSync(webRoot) ? readdirSync(webRoot) : []).filter(name => isStoreExcluded(name) || isStoreExcluded(`${name}/`)),
    ...(Array.isArray(release?.assets) ? release.assets.map(asset => asset?.path).filter(isStoreExcluded) : []),
  ])];
  const problems = [];
  if (stage.length) problems.push(`contains the Stage, which store builds leave out (web only, Decision 1): ${stage.slice(0, 5).join(', ')}`);
  const i18nPath = path.join(webRoot, 'i18n.mjs');
  const scope = existsSync(i18nPath) ? localeScopeOf(readFileSync(i18nPath, 'utf8')) : null;
  if (scope !== 'store') problems.push(`i18n.mjs must carry LOCALE_SCOPE 'store' (zh-Hant only, Decision 27), found ${scope ?? 'none'}`);
  return problems;
}

/** Whether an electron-builder `filter` list skips the Stage: every STAGE_PACK_FILTER exclusion is
 * there, after the last inclusion (electron-builder applies the list in order, so an inclusion
 * after an exclusion would bring the files back). */
export function packFilterSkipsStage(filter) {
  if (!Array.isArray(filter)) return false;
  const lastInclusion = filter.findLastIndex(pattern => typeof pattern === 'string' && !pattern.startsWith('!'));
  return STAGE_PACK_FILTER.every(pattern => filter.indexOf(pattern) > lastInclusion);
}
const STAGES = Object.freeze(['build', 'sign-mac', 'upload']);

const MAC_SIGNING_SECRETS = Object.freeze([
  'MAC_DEV_ID_P12_B64',
  'MAC_DEV_ID_P12_PASSWORD',
  'APPLE_NOTARY_KEY_B64',
  'APPLE_NOTARY_KEY_ID',
  'APPLE_NOTARY_ISSUER_ID',
]);
const STEAM_UPLOAD_SECRETS = Object.freeze([
  'STEAM_USERNAME',
  'STEAM_CONFIG_VDF_B64',
]);

export function loadSteamConfig(root = fileURLToPath(new URL('../', import.meta.url))) {
  return JSON.parse(readFileSync(path.resolve(root, 'steam/steam.config.json'), 'utf8'));
}

export function releaseVersion(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Release version must be X.Y.Z: ${version}`);
  }
  return version;
}

export function buildNumber({ runNumber, offset = '0' }) {
  if (!/^[1-9]\d*$/.test(String(runNumber ?? ''))) {
    throw new Error(`GITHUB_RUN_NUMBER must be a positive integer: ${runNumber}`);
  }
  const extra = offset === '' || offset === undefined ? '0' : String(offset);
  if (!/^\d+$/.test(extra)) {
    throw new Error(`STEAM_BUILD_OFFSET must be a non-negative integer: ${offset}`);
  }
  const number = Number(runNumber) + Number(extra);
  if (!Number.isSafeInteger(number) || number > STEAM_ID_MAX) {
    throw new Error(`Build number ${number} exceeds safe ceiling ${STEAM_ID_MAX}`);
  }
  return number;
}

export function steamBranch(raw, { defaultBranch = 'staging', forbidden = ['default', 'public'] } = {}) {
  const value = String(raw ?? '').trim() || defaultBranch;
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(value)) {
    throw new Error(`STEAM_BRANCH must be a lowercase slug (a-z, 0-9, -, _): ${raw}`);
  }
  if (forbidden.includes(value)) {
    throw new Error(`STEAM_BRANCH cannot target '${value}'; promote to the default branch manually in Steamworks Partner`);
  }
  return value;
}

export function parseSteamId(raw, label) {
  const text = String(raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(text)) throw new Error(`${label} must be a positive integer: ${raw}`);
  const id = Number(text);
  if (!Number.isSafeInteger(id) || id > STEAM_ID_MAX) throw new Error(`${label} out of range: ${raw}`);
  return id;
}

/** Resolve Steam AppID and per-OS Depot IDs.
 * Real uploads strictly require all four environment variables to be valid, distinct positive
 * integers. Dry runs may fall back to the manifest's preview placeholder IDs only when none
 * of the four IDs are configured. */
export function resolveSteamIds(env = {}, { upload = false, config = loadSteamConfig() } = {}) {
  const rawIds = {
    STEAM_APP_ID: String(env.STEAM_APP_ID ?? '').trim(),
    STEAM_DEPOT_WIN_ID: String(env.STEAM_DEPOT_WIN_ID ?? '').trim(),
    STEAM_DEPOT_MAC_ID: String(env.STEAM_DEPOT_MAC_ID ?? '').trim(),
    STEAM_DEPOT_LINUX_ID: String(env.STEAM_DEPOT_LINUX_ID ?? '').trim(),
  };
  const anySet = Object.values(rawIds).some(Boolean);
  if (!upload && !anySet) {
    return {
      appId: config.dryRunAppId,
      depots: {
        win: config.depots.win.dryRunId,
        mac: config.depots.mac.dryRunId,
        linux: config.depots.linux.dryRunId,
      },
      previewIds: true,
    };
  }
  const missing = Object.entries(rawIds).filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw new Error(`Missing Steam ID variables: ${missing.join(', ')} (set them in the steam-store environment)`);
  }
  const appId = parseSteamId(rawIds.STEAM_APP_ID, 'STEAM_APP_ID');
  const depots = {
    win: parseSteamId(rawIds.STEAM_DEPOT_WIN_ID, 'STEAM_DEPOT_WIN_ID'),
    mac: parseSteamId(rawIds.STEAM_DEPOT_MAC_ID, 'STEAM_DEPOT_MAC_ID'),
    linux: parseSteamId(rawIds.STEAM_DEPOT_LINUX_ID, 'STEAM_DEPOT_LINUX_ID'),
  };
  const all = [appId, depots.win, depots.mac, depots.linux];
  if (new Set(all).size !== all.length) {
    throw new Error('STEAM_APP_ID and all three STEAM_DEPOT_*_ID values must be distinct');
  }
  return { appId, depots, previewIds: false };
}

export function requiredSecrets(stage, { upload = false, signMac = false } = {}) {
  if (!STAGES.includes(stage)) throw new Error(`Unknown stage: ${stage}`);
  if (stage === 'build') return [];
  if (stage === 'sign-mac') return signMac ? [...MAC_SIGNING_SECRETS] : [];
  return upload ? [...STEAM_UPLOAD_SECRETS] : [];
}

export const missingSecrets = (env, names) => names.filter(name => !String(env[name] ?? '').trim());

/** Everything checkable from package.json and environment before setup or packaging. */
export function preflightProblems({ stage, env = {}, version, config = loadSteamConfig() }) {
  if (!STAGES.includes(stage)) return [`Unknown stage: ${stage}`];
  const problems = [];
  const upload = env.STEAM_UPLOAD === 'true';
  const signMac = env.STEAM_SIGN_MAC === 'true';

  try { releaseVersion(version); } catch (error) { problems.push(error.message); }
  try { buildNumber({ runNumber: env.GITHUB_RUN_NUMBER, offset: env.STEAM_BUILD_OFFSET }); } catch (error) { problems.push(error.message); }

  if (stage === 'upload') {
    try {
      steamBranch(env.STEAM_BRANCH, { defaultBranch: config.defaultBranch, forbidden: config.forbiddenBranches });
    } catch (error) {
      problems.push(error.message);
    }
    try {
      resolveSteamIds(env, { upload, config });
    } catch (error) {
      problems.push(error.message);
    }
  }

  const missing = missingSecrets(env, requiredSecrets(stage, { upload, signMac }));
  if (missing.length) {
    problems.push(`Missing ${stage} secrets: ${missing.join(', ')} (set them in the steam-store environment)`);
  }
  return problems;
}

export function escapeVdfValue(value, label = 'VDF value') {
  const text = String(value);
  if (/["\r\n\u0000-\u001f]/.test(text)) {
    throw new Error(`${label} contains forbidden VDF characters`);
  }
  return text.replace(/\\/g, '/');
}

export function renderDepotVdf({ depotId, contentRoot, excludedFiles = [] }) {
  const id = parseSteamId(depotId, 'DepotID');
  const root = escapeVdfValue(contentRoot, 'ContentRoot');
  const lines = [
    '"DepotBuildConfig"',
    '{',
    `  "DepotID" "${id}"`,
    `  "ContentRoot" "${root}"`,
    '  "FileMapping"',
    '  {',
    '    "LocalPath" "*"',
    '    "DepotPath" "."',
    '    "recursive" "1"',
    '  }',
  ];
  for (const pattern of excludedFiles) {
    lines.push(`  "FileExclusion" "${escapeVdfValue(pattern, 'FileExclusion')}"`);
  }
  lines.push('}', '');
  return lines.join('\n');
}

export function renderAppBuildVdf({ appId, desc, buildOutput, contentRoot, setLive = '', preview = true, depots }) {
  const id = parseSteamId(appId, 'AppID');
  const lines = [
    '"appbuild"',
    '{',
    `  "AppID" "${id}"`,
    `  "Desc" "${escapeVdfValue(desc, 'Desc')}"`,
    `  "BuildOutput" "${escapeVdfValue(buildOutput, 'BuildOutput')}"`,
    `  "ContentRoot" "${escapeVdfValue(contentRoot, 'ContentRoot')}"`,
    `  "SetLive" "${escapeVdfValue(setLive, 'SetLive')}"`,
    `  "Preview" "${preview ? '1' : '0'}"`,
    '  "Depots"',
    '  {',
  ];
  for (const [depotId, vdfPath] of Object.entries(depots)) {
    lines.push(`    "${parseSteamId(depotId, 'DepotID')}" "${escapeVdfValue(vdfPath, 'Depot VDF path')}"`);
  }
  lines.push('  }', '}', '');
  return lines.join('\n');
}

/** Verify all three packaged OS depots before VDF generation or upload:
 * - Each expected executable exists as a non-empty regular file.
 * - Each depot embeds a `target: "native"` release.json with zero excluded account files.
 * - Each depot leaves out the Stage (stage.html, stage/*: web only by URL, the owner's Decision 1 (a)
 *   of 2026-12-09) and carries i18n.mjs's store scope (zh-Hant only, Decision 27 (b)).
 * - All three depots agree identically on clientVersion, gitCommit and assetsManifestSHA256. */
export function verifyDepots({ depots, config = loadSteamConfig(), expectedVersion = null }) {
  const inspected = {};
  let baseline = null;

  for (const key of DEPOT_KEYS) {
    const dir = depots?.[key];
    if (!dir) throw new Error(`Missing --${key} depot directory`);
    const root = path.resolve(dir);
    if (!existsSync(root) || !lstatSync(root).isDirectory()) {
      throw new Error(`${key} depot directory does not exist: ${root}`);
    }
    const spec = config.depots[key];
    const exePath = path.join(root, spec.executable);
    if (!existsSync(exePath)) throw new Error(`${key} depot missing executable: ${spec.executable}`);
    const exeStat = lstatSync(exePath);
    if (!exeStat.isFile() || exeStat.size <= 0) {
      throw new Error(`${key} depot executable is not a non-empty regular file: ${spec.executable}`);
    }

    const manifestPath = path.join(root, spec.releaseManifest);
    if (!existsSync(manifestPath)) throw new Error(`${key} depot missing release manifest: ${spec.releaseManifest}`);
    const release = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (release?.target !== 'native') {
      throw new Error(`${key} depot release.json is not a native store build (target=${String(release?.target)})`);
    }
    if (expectedVersion && release.clientVersion !== expectedVersion) {
      throw new Error(`${key} depot version ${release.clientVersion} does not match expected ${expectedVersion}`);
    }
    const webRoot = path.join(root, spec.webRoot);
    for (const excluded of NATIVE_EXCLUDED) {
      if (existsSync(path.join(webRoot, excluded))) {
        throw new Error(`${key} depot contains excluded account file: ${excluded}`);
      }
    }
    const storeProblems = storeWebRootProblems(webRoot, release);
    if (storeProblems.length) throw new Error(storeProblems.map(problem => `${key} depot ${problem}`).join('; '));

    const summary = {
      dir: root,
      executable: spec.executable,
      executableBytes: exeStat.size,
      clientVersion: release.clientVersion,
      gitCommit: release.gitCommit,
      assetsManifestSHA256: release.assetsManifestSHA256,
    };
    if (!baseline) {
      baseline = summary;
    } else {
      for (const field of ['clientVersion', 'gitCommit', 'assetsManifestSHA256']) {
        if (summary[field] !== baseline[field]) {
          throw new Error(`Depot mismatch on ${field}: win=${baseline[field]} vs ${key}=${summary[field]}`);
        }
      }
    }
    inspected[key] = summary;
  }

  return {
    clientVersion: baseline.clientVersion,
    gitCommit: baseline.gitCommit,
    assetsManifestSHA256: baseline.assetsManifestSHA256,
    depots: inspected,
  };
}

export function writeSteamVdfs({ outDir, buildOutputDir, depotDirs, ids, version, number, commit, branch, upload, config = loadSteamConfig() }) {
  const out = path.resolve(outDir);
  const buildOut = path.resolve(buildOutputDir || path.join(out, 'output'));
  mkdirSync(out, { recursive: true });
  mkdirSync(buildOut, { recursive: true });

  const depotVdfMap = {};
  const written = [];
  for (const key of DEPOT_KEYS) {
    const depotId = ids.depots[key];
    const filename = `depot_build_${key}.vdf`;
    const fullPath = path.join(out, filename);
    const content = renderDepotVdf({
      depotId,
      contentRoot: path.resolve(depotDirs[key]),
      excludedFiles: config.vdfExclusions ?? [],
    });
    writeFileSync(fullPath, content, 'utf8');
    depotVdfMap[String(depotId)] = filename;
    written.push(fullPath);
  }

  const shortCommit = String(commit ?? 'unknown').slice(0, 12);
  const desc = `Mythseal v${version} (build ${number}, ${shortCommit})${upload ? '' : ' [dry-run]'}`;
  const appVdfPath = path.join(out, 'app_build.vdf');
  const appVdf = renderAppBuildVdf({
    appId: ids.appId,
    desc,
    buildOutput: buildOut,
    contentRoot: out,
    setLive: upload ? branch : '',
    preview: !upload,
    depots: depotVdfMap,
  });
  writeFileSync(appVdfPath, appVdf, 'utf8');
  written.unshift(appVdfPath);
  return { appVdfPath, written, desc };
}

export function summaryMarkdown({ upload, signMac, version, number, branch, ids, verification }) {
  const rung = upload ? 'steam-beta' : (signMac ? 'signed-notarized + steampipe-staged' : 'steampipe-staged (dry run)');
  const idNote = ids.previewIds ? ' *(placeholder dry-run IDs)*' : '';
  return [
    `### Steam · ${upload ? `upload → \`${branch}\`` : 'dry run'}`,
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Version | ${version} |`,
    `| Build number | ${number} |`,
    `| Commit | \`${verification.gitCommit}\` |`,
    `| Assets manifest | \`${verification.assetsManifestSHA256}\` |`,
    `| AppID | \`${ids.appId}\`${idNote} |`,
    `| Depots (Win / Mac / Linux) | \`${ids.depots.win}\` / \`${ids.depots.mac}\` / \`${ids.depots.linux}\` |`,
    `| Target branch | \`${branch}\` (never \`default\`) |`,
    `| macOS Developer ID signing | ${signMac ? 'enabled' : 'unsigned (dry run)'} |`,
    `| Highest rung in run | ${rung} |`,
    '',
    'All three OS depots verified against the same native `release.json` manifest before VDF generation.',
    '',
  ].join('\n');
}

/** The local, read-only readiness check (npm run steam:doctor). A native dist/ and any local pack
 * under build/desktop are held to the store rules verify-depots holds CI's depots to (no Stage,
 * 繁體中文 only), and desktop/electron-builder.json must skip the Stage when it packs. */
export function runDoctor(root = fileURLToPath(new URL('../', import.meta.url))) {
  const config = loadSteamConfig(root);
  const checks = [];
  const add = (rung, id, status, detail, next = null) => checks.push({ rung, id, status, detail, next });

  const rootPkg = JSON.parse(readFileSync(path.resolve(root, 'package.json'), 'utf8'));
  const desktopPkgPath = path.resolve(root, 'desktop/package.json');
  const desktopPkg = existsSync(desktopPkgPath) ? JSON.parse(readFileSync(desktopPkgPath, 'utf8')) : null;

  try {
    releaseVersion(rootPkg.version);
    add('web', 'version.format', 'READY', `package.json version ${rootPkg.version} is valid X.Y.Z.`);
  } catch (error) {
    add('web', 'version.format', 'BLOCKED', error.message, 'Set package.json version to X.Y.Z.');
  }

  try {
    execFileSync('git', ['merge-base', '--is-ancestor', config.releaseFence, 'HEAD'], { cwd: root, stdio: 'ignore' });
    add('web', 'git.release-fence', 'READY', `Release fence ${config.releaseFence} is in HEAD history.`);
  } catch {
    add('web', 'git.release-fence', 'BLOCKED', `HEAD does not contain Q1 release fence ${config.releaseFence}.`, 'Merge from main with a merge commit.');
  }

  const distDir = path.resolve(root, 'dist');
  const distReleasePath = path.join(distDir, 'release.json');
  if (existsSync(distReleasePath)) {
    const release = JSON.parse(readFileSync(distReleasePath, 'utf8'));
    // A native dist/ is what the desktop shell packs, so it is held to the store rules here too.
    const storeProblems = release.target === 'native' ? storeWebRootProblems(distDir, release) : [];
    if (storeProblems.length) {
      add('web', 'web.native-bundle', 'BLOCKED', `dist/ ${storeProblems.join('; dist/ ')}.`, 'Rebuild with npm run build:native, which leaves the Stage out and shows 繁體中文 only.');
    } else if (release.target === 'native') {
      add('web', 'web.native-bundle', 'READY', `dist/release.json is a native bundle (${release.clientVersion}, ${release.assetsManifestSHA256.slice(0, 12)}), no Stage, 繁體中文 only.`);
    } else {
      add('web', 'web.native-bundle', 'BLOCKED', 'dist/release.json is a web bundle, not native.', 'Run npm run build:native.');
    }
  } else {
    add('web', 'web.native-bundle', 'UNKNOWN', 'dist/release.json not built yet.', 'Run npm run build:native.');
  }

  if (desktopPkg && desktopPkg.version === rootPkg.version) {
    add('desktop-shell', 'desktop.manifest', 'READY', `desktop/package.json present (v${desktopPkg.version}, electron ${desktopPkg.devDependencies?.electron}).`);
  } else if (desktopPkg) {
    add('desktop-shell', 'desktop.manifest', 'BLOCKED', `desktop/package.json (${desktopPkg.version}) != root package.json (${rootPkg.version}).`, 'Sync desktop/package.json version with root package.json.');
  } else {
    add('desktop-shell', 'desktop.manifest', 'BLOCKED', 'desktop/package.json missing.');
  }

  if (existsSync(path.resolve(root, 'desktop/package-lock.json'))) {
    add('desktop-shell', 'desktop.lockfile', 'READY', 'desktop/package-lock.json committed for deterministic CI installs.');
  } else {
    add('desktop-shell', 'desktop.lockfile', 'BLOCKED', 'desktop/package-lock.json missing.', 'Run npm --prefix desktop install --package-lock.');
  }

  if (existsSync(path.resolve(root, 'desktop/node_modules/electron'))) {
    add('desktop-shell', 'desktop.installed', 'READY', 'Electron installed locally in desktop/node_modules.');
  } else {
    add('desktop-shell', 'desktop.installed', 'UNKNOWN', 'desktop/node_modules not installed locally.', 'Run npm --prefix desktop ci.');
  }

  const iconPath = path.resolve(root, 'desktop/icons/icon.png');
  add('packaged-app', 'desktop.icon', existsSync(iconPath) ? 'READY' : 'BLOCKED', existsSync(iconPath) ? 'desktop/icons/icon.png present.' : 'desktop/icons/icon.png missing.');

  let builder = null;
  try { builder = JSON.parse(readFileSync(path.resolve(root, 'desktop/electron-builder.json'), 'utf8')); } catch {}
  const webResource = Array.isArray(builder?.extraResources) ? builder.extraResources.find(resource => resource?.to === 'app-web') : null;
  if (packFilterSkipsStage(webResource?.filter)) {
    add('packaged-app', 'desktop.stage-filter', 'READY', `desktop/electron-builder.json skips the Stage when it packs dist/ (${STAGE_PACK_FILTER.join(', ')}).`);
  } else {
    add('packaged-app', 'desktop.stage-filter', 'BLOCKED', 'desktop/electron-builder.json does not skip the Stage when it packs dist/ into app-web.', `End the app-web filter with ${STAGE_PACK_FILTER.map(pattern => `"${pattern}"`).join(', ')}.`);
  }

  // Unpacked depots from a local pack, if any, are held to what verify-depots will hold them to.
  const packed = DEPOT_KEYS.filter(key => existsSync(path.resolve(root, LOCAL_PACK_DIRS[key])));
  if (!packed.length) {
    add('packaged-app', 'desktop.packed-web', 'UNKNOWN', 'No local pack under build/desktop.', 'Run npm --prefix desktop run pack:<os> after npm run build:native; CI verify-depots checks every packed depot.');
  } else {
    const problems = packed.flatMap(key => {
      const webRoot = path.resolve(root, LOCAL_PACK_DIRS[key], config.depots[key].webRoot);
      let release = null;
      try { release = JSON.parse(readFileSync(path.join(webRoot, 'release.json'), 'utf8')); } catch {}
      return storeWebRootProblems(webRoot, release).map(problem => `${LOCAL_PACK_DIRS[key]} ${problem}`);
    });
    add(
      'packaged-app',
      'desktop.packed-web',
      problems.length ? 'BLOCKED' : 'READY',
      problems.length ? `${problems.join('; ')}.` : `${packed.map(key => LOCAL_PACK_DIRS[key]).join(', ')}: no Stage, 繁體中文 only.`,
      problems.length ? 'Rebuild with npm run build:native, then pack again.' : null,
    );
  }

  const workflowPath = path.resolve(root, '.github/workflows/steam.yml');
  add('steampipe-staged', 'ci.workflow', existsSync(workflowPath) ? 'READY' : 'BLOCKED', existsSync(workflowPath) ? '.github/workflows/steam.yml present.' : '.github/workflows/steam.yml missing.');

  let steamcmdPath = null;
  try {
    steamcmdPath = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['steamcmd'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {}
  add('steam-beta', 'local.steamcmd', steamcmdPath ? 'READY' : 'UNKNOWN', steamcmdPath ? `steamcmd found at ${steamcmdPath}.` : 'steamcmd not installed locally (CI installs its own on ubuntu-24.04).');
  add('steam-beta', 'partner.app-ids', 'UNKNOWN', 'Steamworks AppID/Depot IDs and steam-store GitHub environment are checked in CI, not offline.', 'Configure STEAM_APP_ID, STEAM_DEPOT_*_ID and build-account secrets in GitHub environment steam-store.');

  return checks;
}

function main(argv) {
  const [command, ...rest] = argv;
  const root = fileURLToPath(new URL('../', import.meta.url));
  const config = loadSteamConfig(root);
  const packageVersion = () => JSON.parse(readFileSync(path.resolve(root, 'package.json'), 'utf8')).version;

  if (command === 'version') {
    console.log(releaseVersion(packageVersion()));
    return;
  }

  if (command === 'preflight') {
    const [stage] = rest;
    const problems = preflightProblems({ stage, env: process.env, version: packageVersion(), config });
    if (problems.length) {
      for (const problem of problems) console.error(problem);
      process.exit(1);
    }
    const upload = process.env.STEAM_UPLOAD === 'true';
    console.log(`Steam ${stage} preflight ready (${upload ? 'upload' : 'dry run'}).`);
    return;
  }

  if (command === 'verify-depots') {
    const { values } = parseArgs({
      args: rest,
      options: { win: { type: 'string' }, mac: { type: 'string' }, linux: { type: 'string' } },
      strict: true,
    });
    const version = releaseVersion(packageVersion());
    const result = verifyDepots({ depots: values, config, expectedVersion: version });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'vdf') {
    const { values } = parseArgs({
      args: rest,
      options: {
        out: { type: 'string' },
        'build-output': { type: 'string' },
        win: { type: 'string' },
        mac: { type: 'string' },
        linux: { type: 'string' },
      },
      strict: true,
    });
    if (!values.out) throw new Error('--out <dir> is required');
    const upload = process.env.STEAM_UPLOAD === 'true';
    const version = releaseVersion(packageVersion());
    const number = buildNumber({ runNumber: process.env.GITHUB_RUN_NUMBER || '1', offset: process.env.STEAM_BUILD_OFFSET });
    const branch = steamBranch(process.env.STEAM_BRANCH, { defaultBranch: config.defaultBranch, forbidden: config.forbiddenBranches });
    const ids = resolveSteamIds(process.env, { upload, config });
    const verification = verifyDepots({ depots: values, config, expectedVersion: version });
    const generated = writeSteamVdfs({
      outDir: values.out,
      buildOutputDir: values['build-output'],
      depotDirs: values,
      ids,
      version,
      number,
      commit: verification.gitCommit,
      branch,
      upload,
      config,
    });
    console.log(JSON.stringify({ ...generated, ids, branch, upload, version, number, assetsManifestSHA256: verification.assetsManifestSHA256 }, null, 2));
    return;
  }

  if (command === 'info') {
    const { values } = parseArgs({
      args: rest,
      options: { win: { type: 'string' }, mac: { type: 'string' }, linux: { type: 'string' } },
      strict: true,
    });
    const upload = process.env.STEAM_UPLOAD === 'true';
    const signMac = process.env.STEAM_SIGN_MAC === 'true';
    const version = releaseVersion(packageVersion());
    const number = buildNumber({ runNumber: process.env.GITHUB_RUN_NUMBER || '1', offset: process.env.STEAM_BUILD_OFFSET });
    const branch = steamBranch(process.env.STEAM_BRANCH, { defaultBranch: config.defaultBranch, forbidden: config.forbiddenBranches });
    const ids = resolveSteamIds(process.env, { upload, config });
    const verification = verifyDepots({ depots: values, config, expectedVersion: version });
    const summary = summaryMarkdown({ upload, signMac, version, number, branch, ids, verification });
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `version=${version}\nbuild_number=${number}\nmanifest_sha256=${verification.assetsManifestSHA256}\nbranch=${branch}\napp_id=${ids.appId}\n`,
      );
    }
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log(summary);
    return;
  }

  if (command === 'doctor') {
    const checks = runDoctor(root);
    let blocked = 0;
    for (const check of checks) {
      if (check.status === 'BLOCKED') blocked += 1;
      console.log(`[${check.rung}] ${check.status.padEnd(7)} ${check.id}: ${check.detail}`);
      if (check.next) console.log(`         next: ${check.next}`);
    }
    process.exit(blocked ? 1 : 0);
  }

  throw new Error('Usage: node tools/steam-release.mjs <preflight|verify-depots|vdf|info|doctor> [options]');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
