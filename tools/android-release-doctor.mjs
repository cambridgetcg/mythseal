/** Ring 1 Android Release Readiness Doctor (neon-android Android Play DRI).
 * Deterministic single-command audit mirroring tools/steam-release.mjs doctor:
 *   1. Q1 Release Fence (7a7d03e is ancestor of HEAD)
 *   2. Store Isolation Firewall (hosting/public-assets.json & optional dist/ native build contain zero
 *      server/, contracts/, market-*, or web-account files). A store dist/ must also leave out the Stage
 *      (stage.html, stage/*: web only by URL, the owner's Decision 1 (a), 2026-12-09) and carry
 *      i18n.mjs's store scope (zh-Hant only, Decision 27 (b)). public-assets.json keeps the Stage,
 *      because the web serves it; tools/build.mjs removes it from every store target.
 *   3. First-Screen Payload Budget (< 1.50 MiB cap; warns if headroom < 120 KiB)
 *   4. AndroidManifest.xml offline guest hardening (no INTERNET, usesCleartextTraffic=false, portrait, game, MetricsOptOut=true)
 *   5. capacitor.config.json offline hardening (no server.url, CapacitorHttp/Cookies disabled, resolveServiceWorkerRequests=false)
 *   6. Gradle wrapper pinned 64-hex distributionSha256Sum + validateDistributionUrl=true
 *   7. Public upload certificate committed & zero tracked private keystores / google-services.json
 *   8. android/app/build.gradle namespace/applicationId com.mythseal.game & env-only upload signing config.
 *
 * Usage:
 *   node tools/android-release-doctor.mjs [--build] [--json] */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isStoreExcluded, isTradingPostExcluded, localeScopeOf } from './build.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Q1_RELEASE_FENCE = '7a7d03e';

const FORBIDDEN_STORE_PATTERNS = [
  /^contracts\//i,
  /^server\//i,
  /^supabase\//i,
  /^market-core\.mjs$/i,
  /^market-tab-adapter\.mjs$/i,
  /^market-proto\./i,
  /^account-web\.mjs$/i,
];

const FORBIDDEN_SECRET_PATTERNS = [
  /\.jks$/i,
  /\.keystore$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /google-services\.json$/i,
  /service-account.*\.json$/i,
];

function walkFiles(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(abs).isDirectory()) out.push(...walkFiles(abs, rel));
    else out.push(rel);
  }
  return out;
}

function check(id, label, passed, detail) {
  return { id, label, status: passed ? 'PASS' : 'FAIL', detail };
}

/** What the doctor holds a built dist/ to. Every build: no forbidden store file. A store build
 * (release.json with a target, or none readable): no Stage file and i18n.mjs in the store's
 * single-language scope. A web build serves the Stage and every language by design, so it is only
 * noted. */
export function checkStoreDist(distDir) {
  if (!existsSync(distDir)) return { checked: false, leaks: [], storeProblems: [], note: '' };
  const distFiles = walkFiles(distDir);
  const leaks = distFiles.filter(f => FORBIDDEN_STORE_PATTERNS.some(rx => rx.test(f)));
  let release = null;
  try { release = JSON.parse(readFileSync(path.join(distDir, 'release.json'), 'utf8')); } catch {}
  if (release && !release.target) {
    return { checked: true, leaks, storeProblems: [], note: '; dist/ is a web build, so the Stage and language checks wait for a store build (--build)' };
  }
  const storeProblems = [];
  const stageLeaks = distFiles.filter(isStoreExcluded);
  if (stageLeaks.length) {
    storeProblems.push(`Stage files in store dist/ (web only, Decision 1): ${stageLeaks.slice(0, 5).join(', ')}${stageLeaks.length > 5 ? ` and ${stageLeaks.length - 5} more` : ''}`);
  }
  const tpLeaks = distFiles.filter(isTradingPostExcluded);
  if (tpLeaks.length) {
    const reason = release?.target === 'ios'
      ? 'Decision 36, Apple 2.5.19'
      : release?.target === 'android'
        ? 'Decision 36, owner 2026-12-11'
        : 'Invariant I8';
    storeProblems.push(`Trading Post files in store dist/ (web only in v0.7.0, ${reason}): ${tpLeaks.join(', ')}`);
  }
  const i18nPath = path.join(distDir, 'i18n.mjs');
  const scope = existsSync(i18nPath) ? localeScopeOf(readFileSync(i18nPath, 'utf8')) : null;
  if (scope !== 'store') storeProblems.push(`dist/i18n.mjs must carry LOCALE_SCOPE 'store' (zh-Hant only, Decision 27), found ${scope ?? 'none'}`);
  return { checked: true, leaks, storeProblems, note: '' };
}

export function runAndroidReleaseDoctor({ root = DEFAULT_ROOT, runBuild = false, allowShallow = false } = {}) {
  const checks = [];

  // 1. Q1 Release Fence (7a7d03e ancestor)
  let isShallow = false;
  try {
    isShallow =
      execFileSync('git', ['-C', root, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() ===
      'true';
  } catch {
    isShallow = false;
  }
  try {
    execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', Q1_RELEASE_FENCE, 'HEAD'], { stdio: 'pipe' });
    checks.push(check('q1-fence', 'Q1 Release Fence (7a7d03e)', true, `${Q1_RELEASE_FENCE} is an ancestor of HEAD`));
  } catch {
    if (allowShallow && isShallow) {
      checks.push(
        check(
          'q1-fence',
          'Q1 Release Fence (7a7d03e)',
          true,
          'Shallow CI checkout detected (unshallow or run android-release.yml to verify 7a7d03e)',
        ),
      );
    } else {
      checks.push(check('q1-fence', 'Q1 Release Fence (7a7d03e)', false, `HEAD does not contain ${Q1_RELEASE_FENCE}`));
    }
  }

  // 2. Store Isolation Firewall (public-assets.json + optional native dist/ build)
  const publicAssetsPath = path.join(root, 'hosting/public-assets.json');
  const publicAssets = JSON.parse(readFileSync(publicAssetsPath, 'utf8'));
  const publicLeaks = publicAssets.filter(f => FORBIDDEN_STORE_PATTERNS.some(rx => rx.test(f)));
  if (runBuild) {
    execFileSync('node', [path.join(root, 'tools/build.mjs'), '--target', 'native'], { cwd: root, stdio: 'pipe' });
  }
  const { checked: distChecked, leaks: distLeaks, storeProblems, note: distNote } = checkStoreDist(path.join(root, 'dist'));
  const leaks = [...publicLeaks, ...distLeaks];
  checks.push(
    check(
      'store-isolation',
      'Store Isolation Firewall (dist/ & public-assets.json)',
      leaks.length === 0 && storeProblems.length === 0,
      leaks.length || storeProblems.length
        ? [leaks.length ? `Leaks detected: ${leaks.join(', ')}` : '', ...storeProblems].filter(Boolean).join('; ')
        : `0 forbidden files in public-assets.json (${publicAssets.length} entries)${distChecked ? ` and dist/${distNote || ', no Stage, zh-Hant only'}` : ''}`,
    ),
  );

  // 3. First-Screen Payload Budget (< 1.50 MiB gz)
  try {
    const out = execFileSync('node', [path.join(root, 'tools/payload-budget.mjs'), '--check'], {
      cwd: root,
      encoding: 'utf8',
    });
    const m = out.match(/Live Scenario B WebP first visit[\s\S]*?headroom \(gz\):\s*([-\d.]+)\s*KiB/);
    const headroomKib = m ? Number(m[1]) : null;
    const ok = headroomKib !== null && headroomKib > 0;
    const warn = headroomKib !== null && headroomKib < 120 ? ' (WARNING: <120 KiB studio alert threshold)' : '';
    checks.push(
      check(
        'payload-budget',
        'First-Screen Payload Budget (< 1.50 MiB gz)',
        ok,
        headroomKib !== null ? `Live Scenario B headroom: +${headroomKib} KiB gz${warn}` : 'Budget script exited 0',
      ),
    );
  } catch (err) {
    checks.push(check('payload-budget', 'First-Screen Payload Budget (< 1.50 MiB gz)', false, err.message));
  }

  // 4. AndroidManifest.xml offline guest hardening
  const manifestPath = path.join(root, 'android/app/src/main/AndroidManifest.xml');
  const manifest = readFileSync(manifestPath, 'utf8');
  const manifestIssues = [];
  if (/android\.permission\.INTERNET/i.test(manifest)) manifestIssues.push('unexpected INTERNET permission');
  if (!/android:usesCleartextTraffic="false"/.test(manifest)) manifestIssues.push('missing usesCleartextTraffic="false"');
  if (!/android:appCategory="game"/.test(manifest)) manifestIssues.push('missing appCategory="game"');
  if (!/android:screenOrientation="portrait"/.test(manifest)) manifestIssues.push('missing screenOrientation="portrait"');
  if (!/android\.webkit\.WebView\.MetricsOptOut"\s+android:value="true"/.test(manifest)) {
    manifestIssues.push('missing WebView.MetricsOptOut=true');
  }
  checks.push(
    check(
      'android-manifest',
      'AndroidManifest.xml Offline Guest Hardening',
      manifestIssues.length === 0,
      manifestIssues.length ? manifestIssues.join('; ') : 'no INTERNET, cleartext=false, game, portrait, MetricsOptOut=true',
    ),
  );

  // 5. capacitor.config.json offline hardening
  const cap = JSON.parse(readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
  const capIssues = [];
  if (cap.appId !== 'com.mythseal.game') capIssues.push(`unexpected appId ${cap.appId}`);
  if (cap.webDir !== 'dist') capIssues.push(`unexpected webDir ${cap.webDir}`);
  if (cap.server?.url) capIssues.push('server.url must not be set on offline native builds');
  if (cap.plugins?.CapacitorHttp?.enabled !== false) capIssues.push('CapacitorHttp.enabled must be false');
  if (cap.plugins?.CapacitorCookies?.enabled !== false) capIssues.push('CapacitorCookies.enabled must be false');
  if (cap.android?.resolveServiceWorkerRequests !== false) capIssues.push('android.resolveServiceWorkerRequests must be false');
  checks.push(
    check(
      'capacitor-config',
      'capacitor.config.json Hardening',
      capIssues.length === 0,
      capIssues.length ? capIssues.join('; ') : 'com.mythseal.game, webDir=dist, no server.url, HTTP/Cookies/SW disabled',
    ),
  );

  // 6. Gradle wrapper pinned SHA-256
  const gradleProps = readFileSync(path.join(root, 'android/gradle/wrapper/gradle-wrapper.properties'), 'utf8');
  const shaMatch = gradleProps.match(/^distributionSha256Sum=([0-9a-f]{64})$/m);
  const validateUrl = /^validateDistributionUrl=true$/m.test(gradleProps);
  checks.push(
    check(
      'gradle-wrapper',
      'Gradle Wrapper Pinned SHA-256',
      Boolean(shaMatch && validateUrl),
      shaMatch && validateUrl ? `distributionSha256Sum=${shaMatch[1].slice(0, 12)}…, validateDistributionUrl=true` : 'Missing pinned SHA-256 or validateDistributionUrl=true',
    ),
  );

  // 7. Public upload cert present & zero tracked private keystores
  const certPath = path.join(root, 'android/ci/upload_certificate.pem');
  const certExists = existsSync(certPath) && readFileSync(certPath, 'utf8').includes('BEGIN CERTIFICATE');
  let secretLeaks = [];
  try {
    const tracked = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    secretLeaks = tracked.filter(f => FORBIDDEN_SECRET_PATTERNS.some(rx => rx.test(f)));
  } catch {
    // Non-git test dir fallback.
  }
  checks.push(
    check(
      'signing-wall',
      'Upload Cert & Zero Tracked Keystores',
      certExists && secretLeaks.length === 0,
      !certExists
        ? 'Missing android/ci/upload_certificate.pem'
        : secretLeaks.length
          ? `Forbidden secret files tracked: ${secretLeaks.join(', ')}`
          : 'upload_certificate.pem present; 0 tracked keystores/service-accounts',
    ),
  );

  // 8. android/app/build.gradle identity & env-only signing config
  const buildGradle = readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  const gradleIssues = [];
  if (!/namespace\s*=\s*"com\.mythseal\.game"/.test(buildGradle)) gradleIssues.push('namespace mismatch');
  if (!/applicationId\s+"com\.mythseal\.game"/.test(buildGradle)) gradleIssues.push('applicationId mismatch');
  if (!/System\.getenv\('MYTHSEAL_UPLOAD_KEYSTORE'\)/.test(buildGradle)) gradleIssues.push('missing env-gated upload signing');
  checks.push(
    check(
      'build-gradle',
      'android/app/build.gradle Identity & Signing Gate',
      gradleIssues.length === 0,
      gradleIssues.length ? gradleIssues.join('; ') : 'com.mythseal.game + env-only MYTHSEAL_UPLOAD_KEYSTORE signing',
    ),
  );

  const failed = checks.filter(c => c.status !== 'PASS');
  return {
    ok: failed.length === 0,
    passedCount: checks.length - failed.length,
    totalCount: checks.length,
    checks,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const report = runAndroidReleaseDoctor({ runBuild: args.has('--build') });
  if (args.has('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Mythseal Ring 1 Android Release Doctor (${report.passedCount}/${report.totalCount} passed)`);
    for (const c of report.checks) {
      console.log(`  [${c.status}] ${c.label}: ${c.detail}`);
    }
  }
  process.exit(report.ok ? 0 : 1);
}
