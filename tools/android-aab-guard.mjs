/** Deterministic guard for Mythseal Android App Bundles (unsigned or locally Keychain-signed).
 * Verifies offline-guest bundle invariants, DEX size ceiling, empty native libs, signature state,
 * and merged AndroidManifest hardening without requiring any secrets. In either mode the bundle
 * must leave out the Stage (stage.html, stage/*: web only by URL, the owner's Decision 1 (a) of
 * 2026-12-09) and carry i18n.mjs's store scope (zh-Hant only, Decision 27 (b)). */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { isStoreExcluded, isTradingPostExcluded, localeScopeOf } from './build.mjs';

export const MAX_DEX_BYTES = 8 * 1024 * 1024;
export const EXPECTED_APP_ID = 'com.mythseal.game';
export const MIN_TARGET_SDK = 36;
export const EXCLUDED_NATIVE_FILES = Object.freeze([
  'account-client.mjs',
  'account-ui.mjs',
  'account.css',
]);

const SIGNATURE_ENTRY_RE = /^META-INF\/.+\.(?:RSA|DSA|EC|SF)$/i;
const PUBLIC_PREFIX = 'base/assets/public/';

export function parseZipListing(unzipVerboseOutput) {
  const entries = [];
  for (const line of unzipVerboseOutput.split('\n')) {
    // unzip -l lines: "  7386060  01-01-1970 01:00   base/dex/classes.dex"
    const m = line.match(/^\s*(\d+)\s+\d{2,4}-\d{2}-\d{2,4}\s+\d{2}:\d{2}\s+(.+)$/);
    if (!m) continue;
    entries.push({ size: Number(m[1]), name: m[2].trim() });
  }
  return entries;
}

/** i18nText: the bundle's base/assets/public/i18n.mjs, null when it could not be read, or
 * undefined to skip the language check (callers that only have the listing). */
export function checkBundleEntries({ entries, releaseJson, expectSigned, mode = 'offline', i18nText }) {
  const problems = [];
  const names = new Set(entries.map(e => e.name));

  const stageEntries = entries
    .filter(e => e.name.startsWith(PUBLIC_PREFIX) && isStoreExcluded(e.name.slice(PUBLIC_PREFIX.length)))
    .map(e => e.name);
  if (stageEntries.length) {
    problems.push(`Stage files present in store AAB (web only, Decision 1): ${stageEntries.slice(0, 5).join(', ')}${stageEntries.length > 5 ? ` and ${stageEntries.length - 5} more` : ''}`);
  }
  const tpEntries = entries
    .filter(e => e.name.startsWith(PUBLIC_PREFIX) && isTradingPostExcluded(e.name.slice(PUBLIC_PREFIX.length)))
    .map(e => e.name);
  if (tpEntries.length) {
    const reason = mode === 'online' ? 'Decision 36, owner 2026-12-11' : 'Invariant I8';
    problems.push(`Trading Post files present in store AAB (web only in v0.7.0, ${reason}): ${tpEntries.join(', ')}`);
  }
  if (i18nText !== undefined) {
    const scope = i18nText === null ? null : localeScopeOf(i18nText);
    if (scope !== 'store') {
      problems.push(i18nText === null
        ? `Missing or unreadable ${PUBLIC_PREFIX}i18n.mjs`
        : `${PUBLIC_PREFIX}i18n.mjs must carry LOCALE_SCOPE 'store' (zh-Hant only, Decision 27), found ${scope ?? 'none'}`);
    }
  }

  if (!names.has('BundleConfig.pb')) problems.push('Missing BundleConfig.pb (not a valid AAB)');
  if (!names.has('base/manifest/AndroidManifest.xml')) problems.push('Missing base/manifest/AndroidManifest.xml');

  const nativeLibs = entries.filter(e => e.name.startsWith('base/lib/')).map(e => e.name);
  if (nativeLibs.length) problems.push(`Expected empty base/lib/, found: ${nativeLibs.slice(0, 5).join(', ')}`);

  const dexEntries = entries.filter(e => /^base\/dex\/.*\.dex$/.test(e.name));
  if (!dexEntries.length) problems.push('No DEX files found under base/dex/');
  const totalDex = dexEntries.reduce((sum, e) => sum + e.size, 0);
  if (totalDex > MAX_DEX_BYTES) {
    problems.push(`Uncompressed DEX size ${totalDex} exceeds ${MAX_DEX_BYTES} bytes tripwire`);
  }

  if (mode === 'online') {
    for (const required of ['account-client.mjs', 'account-ui.mjs', 'account-native-transport.mjs', 'build-config.mjs', 'index.html']) {
      if (!names.has(`base/assets/public/${required}`)) {
        problems.push(`Missing base/assets/public/${required} in online Android bundle`);
      }
    }
    if (!releaseJson) {
      problems.push('Missing or unparsable base/assets/public/release.json');
    } else {
      if (releaseJson.target !== 'android') {
        problems.push(`release.json target must be "android", got ${JSON.stringify(releaseJson.target)}`);
      }
      if (releaseJson.accountsMode !== 'native') {
        problems.push(`release.json accountsMode must be "native", got ${JSON.stringify(releaseJson.accountsMode)}`);
      }
    }
  } else {
    for (const forbidden of EXCLUDED_NATIVE_FILES) {
      const match = entries.find(e => e.name === `base/assets/public/${forbidden}` || e.name.endsWith(`/${forbidden}`));
      if (match) problems.push(`Forbidden web-account file present in AAB: ${match.name}`);
    }
    if (names.has('base/assets/public/account-native-transport.mjs')) {
      problems.push('Forbidden native account transport present in offline AAB: base/assets/public/account-native-transport.mjs');
    }
    if (!names.has('base/assets/public/account-offline.mjs')) {
      problems.push('Missing base/assets/public/account-offline.mjs in native bundle');
    }
    if (!names.has('base/assets/public/index.html')) {
      problems.push('Missing base/assets/public/index.html in native bundle');
    }

    if (!releaseJson) {
      problems.push('Missing or unparsable base/assets/public/release.json');
    } else if (releaseJson.target !== 'native') {
      problems.push(`release.json target must be "native", got ${JSON.stringify(releaseJson.target)}`);
    }
  }

  const sigEntries = entries.filter(e => SIGNATURE_ENTRY_RE.test(e.name)).map(e => e.name);
  if (expectSigned === false && sigEntries.length) {
    problems.push(`Expected unsigned AAB, found signature entries: ${sigEntries.join(', ')}`);
  }
  if (expectSigned === true && !sigEntries.length) {
    problems.push('Expected signed AAB, found no META-INF signature entries');
  }

  return { problems, totalDex, sigEntries };
}

export function checkMergedManifestXml(xml, { mode = 'offline', staging = false } = {}) {
  const problems = [];
  if (!xml || !xml.includes('<manifest')) {
    return ['Merged AndroidManifest.xml is missing or empty'];
  }
  const stripped = xml.replace(/<!--[\s\S]*?-->/g, '');
  const expectedAppId = staging ? `${EXPECTED_APP_ID}.staging` : EXPECTED_APP_ID;
  if (!new RegExp(`package="${expectedAppId.replace(/\./g, '\\.')}"`).test(stripped)) {
    problems.push(`Manifest package is not ${expectedAppId}`);
  }
  const targetMatch = stripped.match(/android:targetSdkVersion="(\d+)"/);
  if (!targetMatch || Number(targetMatch[1]) < MIN_TARGET_SDK) {
    problems.push(`android:targetSdkVersion must be >= ${MIN_TARGET_SDK}, got ${targetMatch?.[1] ?? 'missing'}`);
  }
  if (mode === 'online') {
    if (!/android\.permission\.INTERNET/.test(stripped)) {
      problems.push('Online Android build must request android.permission.INTERNET');
    }
    if (!/android\.permission\.USE_BIOMETRIC/.test(stripped)) {
      problems.push('Online Android build must request android.permission.USE_BIOMETRIC');
    }
  } else if (/android\.permission\.INTERNET/.test(stripped)) {
    problems.push('Offline guest build must not request android.permission.INTERNET');
  }
  if (!/android:usesCleartextTraffic="false"/.test(stripped)) {
    problems.push('Manifest must set android:usesCleartextTraffic="false"');
  }
  // Gradle merged XML writes string names ("portrait", "game"), while `bundletool dump manifest`
  // decodes Android proto enum integers (SCREEN_ORIENTATION_PORTRAIT=1, CATEGORY_GAME=0).
  if (!/android:screenOrientation="(?:portrait|1)"/.test(stripped)) {
    problems.push('Manifest must lock MainActivity to android:screenOrientation="portrait" (or enum 1)');
  }
  if (!/android:name="android\.webkit\.WebView\.MetricsOptOut"[\s\S]*?android:value="true"/.test(stripped)) {
    problems.push('Manifest must set android.webkit.WebView.MetricsOptOut=true');
  }
  if (!/android:appCategory="(?:game|0)"/.test(stripped)) {
    problems.push('Manifest must set android:appCategory="game" (or enum 0)');
  }
  if (/STOPSHIP/.test(stripped)) {
    problems.push('STOPSHIP marker present in release manifest');
  }
  return problems;
}

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function pemSha256(pemText) {
  const body = pemText
    .replace(/-----BEGIN CERTIFICATE-----/g, '')
    .replace(/-----END CERTIFICATE-----/g, '')
    .replace(/\s+/g, '');
  if (!body) throw new Error('Invalid PEM certificate');
  return createHash('sha256').update(Buffer.from(body, 'base64')).digest('hex');
}

export function checkJarsignerResult({ status, stdout, stderr }) {
  // jarsigner -verify -strict uses bitmask exit codes; 4 = self-signed upload cert (expected for Play upload keys),
  // which prints "jar verified, with signer errors." while exit 0 prints "jar verified.".
  const okExit = status === 0 || status === 4;
  const verified = typeof stdout === 'string' && /^jar verified[.,]/m.test(stdout);
  if (!okExit || !verified) {
    const detail = (stderr || stdout || '').trim().split('\n').slice(0, 3).join(' | ');
    return `jarsigner -verify -strict failed (exit ${status}): ${detail || 'jar not verified'}`;
  }
  return null;
}

function resolveJavaBin(tool) {
  const candidates = [
    process.env.JAVA_HOME && `${process.env.JAVA_HOME}/bin/${tool}`,
    `/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home/bin/${tool}`,
    `/usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home/bin/${tool}`,
    tool,
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === tool || existsSync(c)) return c;
  }
  return tool;
}

function readMergedManifest(aabPath, manifestPath) {
  if (manifestPath) return readFileSync(manifestPath, 'utf8');
  if (process.env.BUNDLETOOL_JAR && existsSync(process.env.BUNDLETOOL_JAR)) {
    return execFileSync(resolveJavaBin('java'), ['-jar', process.env.BUNDLETOOL_JAR, 'dump', 'manifest', `--bundle=${aabPath}`], {
      encoding: 'utf8',
    });
  }
  return null;
}

function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      'expect-unsigned': { type: 'boolean', default: false },
      'expect-signed': { type: 'boolean', default: false },
      mode: { type: 'string', default: 'offline' },
      staging: { type: 'boolean', default: false },
      manifest: { type: 'string' },
      'verify-cert': { type: 'string' },
    },
  });
  const aabPath = positionals[0];
  if (!aabPath || !['offline', 'online'].includes(values.mode)) {
    console.error('Usage: node tools/android-aab-guard.mjs <path/to/app.aab> [--expect-unsigned|--expect-signed] [--mode offline|online] [--staging] [--manifest <xml>] [--verify-cert <pem>]');
    process.exit(2);
  }
  if (values['expect-unsigned'] && values['expect-signed']) {
    console.error('Pass only one of --expect-unsigned or --expect-signed');
    process.exit(2);
  }
  if (!existsSync(aabPath)) {
    console.error(`AAB not found: ${aabPath}`);
    process.exit(1);
  }

  const expectSigned = values['expect-signed'] ? true : values['expect-unsigned'] ? false : null;
  const listOut = execFileSync('unzip', ['-l', aabPath], { encoding: 'utf8' });
  const entries = parseZipListing(listOut);

  let releaseJson = null;
  try {
    const raw = execFileSync('unzip', ['-p', aabPath, 'base/assets/public/release.json'], { encoding: 'utf8' });
    releaseJson = JSON.parse(raw);
  } catch {
    releaseJson = null;
  }

  let i18nText = null;
  try {
    i18nText = execFileSync('unzip', ['-p', aabPath, `${PUBLIC_PREFIX}i18n.mjs`], { encoding: 'utf8' });
  } catch {
    i18nText = null;
  }

  const { problems, totalDex, sigEntries } = checkBundleEntries({ entries, releaseJson, expectSigned, mode: values.mode, i18nText });

  const mergedXml = readMergedManifest(aabPath, values.manifest);
  if (mergedXml !== null) {
    problems.push(...checkMergedManifestXml(mergedXml, { mode: values.mode, staging: values.staging }));
  } else if (values.manifest) {
    problems.push(`Manifest not readable: ${values.manifest}`);
  }

  if (values['verify-cert']) {
    const expectedSha = pemSha256(readFileSync(values['verify-cert'], 'utf8'));
    const js = spawnSync(resolveJavaBin('jarsigner'), ['-verify', '-strict', aabPath], { encoding: 'utf8' });
    const jsErr = checkJarsignerResult({ status: js.status, stdout: js.stdout, stderr: js.stderr });
    if (jsErr) problems.push(jsErr);
    try {
      const certOut = execFileSync(resolveJavaBin('keytool'), ['-printcert', '-jarfile', aabPath], { encoding: 'utf8' });
      const m = certOut.match(/SHA256:\s*([0-9A-Fa-f:]+)/);
      const actualSha = m ? m[1].replace(/:/g, '').toLowerCase() : '';
      if (actualSha !== expectedSha) {
        problems.push(`AAB signer SHA-256 mismatch: expected ${expectedSha}, got ${actualSha || 'none'}`);
      }
    } catch (err) {
      problems.push(`keytool -printcert failed: ${err.message}`);
    }
  }

  const sha = sha256File(aabPath);
  if (problems.length) {
    for (const p of problems) console.error(`BLOCKED: ${p}`);
    process.exit(1);
  }
  console.log(
    `READY: ${aabPath} (sha256=${sha}, dex=${totalDex}B, signed=${sigEntries.length > 0}, manifest=${mergedXml ? 'checked' : 'skipped'})`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
