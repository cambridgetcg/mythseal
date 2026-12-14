/** Version numbers, secret preflight and the job summary for .github/workflows/mobile.yml.
 * Prints secret names, never values. */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isStoreExcluded, isTradingPostExcluded, STORE_TARGETS } from './build.mjs';

const PLAY_VERSION_CODE_MAX = 2100000000;
const SECRETS = Object.freeze({
  ios: { always: ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8_B64', 'APPLE_TEAM_ID'], upload: [] },
  android: { always: ['ANDROID_UPLOAD_KEYSTORE_B64', 'ANDROID_UPLOAD_KEYSTORE_PASSWORD', 'ANDROID_UPLOAD_KEY_ALIAS', 'ANDROID_UPLOAD_KEY_PASSWORD'], upload: ['PLAY_SERVICE_ACCOUNT_JSON'] },
});
const LABELS = { ios: 'iOS', android: 'Android' };

export function validateTarget(target, platform) {
  if (!LABELS[platform]) throw new Error(`Unknown platform: ${platform}`);
  if (!STORE_TARGETS.includes(target)) {
    throw new Error(`Unknown build target: ${target} (expected one of ${STORE_TARGETS.join(', ')})`);
  }
  if (target !== 'native' && target !== platform) {
    throw new Error(`Build target ${target} does not match platform ${platform}`);
  }
  return target;
}

export function parseInfoTarget(args = []) {
  let target = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--target') {
      if (target !== null) throw new Error('Duplicate --target option');
      const next = args[i + 1];
      if (!next || next.startsWith('-')) throw new Error('--target requires a value (native, ios, or android)');
      target = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--target=')) {
      if (target !== null) throw new Error('Duplicate --target option');
      const value = arg.slice('--target='.length);
      if (!value) throw new Error('--target requires a value (native, ios, or android)');
      target = value;
      continue;
    }
    throw new Error(`Unknown option or argument: ${arg}`);
  }
  return target ?? 'native';
}

export function marketingVersion(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Marketing version must be X.Y.Z for both stores: ${version}`);
  return version;
}

export function buildNumber({ runNumber, offset = '0' }) {
  if (!/^[1-9]\d*$/.test(String(runNumber ?? ''))) throw new Error(`GITHUB_RUN_NUMBER must be a positive integer: ${runNumber}`);
  const extra = offset === '' || offset === undefined ? '0' : String(offset);
  if (!/^\d+$/.test(extra)) throw new Error(`MOBILE_BUILD_OFFSET must be a non-negative integer: ${offset}`);
  const number = Number(runNumber) + Number(extra);
  if (number > PLAY_VERSION_CODE_MAX) throw new Error(`Build number ${number} exceeds Play's versionCode ceiling ${PLAY_VERSION_CODE_MAX}`);
  return number;
}

export function requiredSecrets(platform, { upload }) {
  const set = SECRETS[platform];
  if (!set) throw new Error(`Unknown platform: ${platform}`);
  return [...set.always, ...(upload ? set.upload : [])];
}

export const missingSecrets = (env, names) => names.filter(name => !String(env[name] ?? '').trim());

/** Everything that can be checked from package.json and the environment alone, so a bad
 * version, offset or missing secret fails in seconds rather than after setup and a build. */
export function preflightProblems({ platform, env, version }) {
  const problems = [];
  const missing = missingSecrets(env, requiredSecrets(platform, { upload: env.MOBILE_UPLOAD === 'true' }));
  if (missing.length) problems.push(`Missing ${platform} secrets or variables: ${missing.join(', ')} (set them in the mobile-stores environment)`);
  for (const check of [() => marketingVersion(version), () => buildNumber({ runNumber: env.GITHUB_RUN_NUMBER, offset: env.MOBILE_BUILD_OFFSET })]) {
    try { check(); } catch (error) { problems.push(error.message); }
  }
  return problems;
}

export function summaryMarkdown({ platform, upload, version, number, release, target = 'native' }) {
  const expected = validateTarget(target, platform);
  if (release?.target !== expected) {
    throw new Error(`dist/release.json is not a ${expected} build (got ${release?.target ?? 'none'}); run npm run build:${expected}`);
  }
  const assetPaths = (Array.isArray(release.assets) ? release.assets : []).map(asset => asset?.path);
  // The Stage stays on the web (the owner's Decision 1 (a), 2026-12-09); no store build may carry it.
  const stage = assetPaths.filter(isStoreExcluded);
  if (stage.length) throw new Error(`dist/release.json lists Stage files, which store builds leave out (web only, Decision 1): ${stage.slice(0, 5).join(', ')}`);
  // 萬象集市 is omitted from v0.7.0 store builds (Decision 36, owner 2026-12-11; Invariant I8).
  const tradingPost = assetPaths.filter(isTradingPostExcluded);
  if (tradingPost.length) {
    throw new Error(`dist/release.json lists Trading Post files, which v0.7.0 store builds leave out (Decision 36): ${tradingPost.slice(0, 5).join(', ')}`);
  }
  return [
    `### ${LABELS[platform]} · ${upload ? 'upload' : 'dry run'}`,
    '',
    '| Field | Value |', '| --- | --- |',
    `| Version | ${version} |`,
    `| Build number | ${number} |`,
    `| Build target | \`${release.target}\` |`,
    `| Commit | \`${release.gitCommit}\` |`,
    `| Assets manifest | \`${release.assetsManifestSHA256}\` |`,
    '',
    'Platforms on the same run share one build number; manifests match only when both jobs use the same build target.',
    '',
  ].join('\n');
}

function main([command, platform, ...rest]) {
  const upload = process.env.MOBILE_UPLOAD === 'true';
  const root = fileURLToPath(new URL('../', import.meta.url));
  const packageVersion = () => JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
  if (command === 'preflight') {
    if (rest.length) throw new Error('Usage: node tools/mobile-release.mjs preflight <ios|android>');
    const problems = preflightProblems({ platform, env: process.env, version: packageVersion() });
    if (problems.length) {
      for (const problem of problems) console.error(problem);
      process.exit(1);
    }
    console.log(`${LABELS[platform]} secrets, version and build number are ready for a ${upload ? 'upload' : 'dry'} run.`);
    return;
  }
  if (command === 'info') {
    requiredSecrets(platform, { upload });
    const target = validateTarget(parseInfoTarget(rest), platform);
    const version = marketingVersion(packageVersion());
    const number = buildNumber({ runNumber: process.env.GITHUB_RUN_NUMBER, offset: process.env.MOBILE_BUILD_OFFSET });
    const release = JSON.parse(readFileSync(resolve(root, 'dist/release.json'), 'utf8'));
    const summary = summaryMarkdown({ platform, upload, version, number, release, target });
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nbuild_number=${number}\ntarget=${release.target}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log(summary);
    return;
  }
  throw new Error('Usage: node tools/mobile-release.mjs <preflight|info> <ios|android> [--target <native|ios|android>]');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
