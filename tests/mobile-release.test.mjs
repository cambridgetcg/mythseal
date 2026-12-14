import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNumber, marketingVersion, missingSecrets, parseInfoTarget, preflightProblems, requiredSecrets, summaryMarkdown, validateTarget } from '../tools/mobile-release.mjs';

test('marketing versions must be plain X.Y.Z for both stores', () => {
  assert.equal(marketingVersion('0.5.1'), '0.5.1');
  assert.equal(marketingVersion('12.0.3'), '12.0.3');
  for (const bad of ['0.6.0-beta', '1.2', 'v1.2.3', '1.2.3.4', '', undefined]) {
    assert.throws(() => marketingVersion(bad), /Marketing version must be X\.Y\.Z for both stores/, String(bad));
  }
});

test('build numbers are deterministic run number plus offset', () => {
  assert.equal(buildNumber({ runNumber: '7' }), 7);
  assert.equal(buildNumber({ runNumber: '7', offset: '100' }), 107);
  assert.equal(buildNumber({ runNumber: '7' }), buildNumber({ runNumber: '7' }), 'a re-run reuses its number');
  assert.equal(buildNumber({ runNumber: '7', offset: '' }), 7, 'unset repo variable means 0');
  for (const offset of ['-1', '1.5', 'ten', '1e3']) assert.throws(() => buildNumber({ runNumber: '7', offset }), /MOBILE_BUILD_OFFSET/, offset);
  for (const runNumber of ['0', '', 'abc', undefined]) assert.throws(() => buildNumber({ runNumber }), /GITHUB_RUN_NUMBER/, String(runNumber));
  assert.throws(() => buildNumber({ runNumber: '2100000000', offset: '1' }), /2100000000/, "Play's versionCode ceiling");
});

test('preflight asks only for what each mode needs, and names blanks', () => {
  assert.deepEqual(requiredSecrets('ios', { upload: false }), ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8_B64', 'APPLE_TEAM_ID']);
  assert.deepEqual(requiredSecrets('ios', { upload: true }), ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8_B64', 'APPLE_TEAM_ID']);
  const signing = ['ANDROID_UPLOAD_KEYSTORE_B64', 'ANDROID_UPLOAD_KEYSTORE_PASSWORD', 'ANDROID_UPLOAD_KEY_ALIAS', 'ANDROID_UPLOAD_KEY_PASSWORD'];
  assert.deepEqual(requiredSecrets('android', { upload: false }), signing, 'a dry run needs no Play key');
  assert.deepEqual(requiredSecrets('android', { upload: true }), [...signing, 'PLAY_SERVICE_ACCOUNT_JSON']);
  assert.throws(() => requiredSecrets('web', { upload: false }), /Unknown platform: web/);
  assert.deepEqual(missingSecrets({ A: 'x', B: '   ', C: '' }, ['A', 'B', 'C', 'D']), ['B', 'C', 'D']);
});

test('the summary defaults to native, accepts explicit store targets, and refuses mismatches or forbidden assets', () => {
  const base = { assetsManifestSHA256: 'a'.repeat(64), gitCommit: 'b'.repeat(40), assets: [{ path: 'index.html' }] };
  const text = summaryMarkdown({ platform: 'ios', upload: false, version: '0.5.1', number: 12,
    release: { ...base, target: 'native' } });
  for (const part of ['iOS', 'dry run', '0.5.1', '12', '`native`', 'a'.repeat(64), 'b'.repeat(40)]) assert.ok(text.includes(part), part);
  assert.throws(() => summaryMarkdown({ platform: 'ios', upload: false, version: '0.5.1', number: 1, release: { target: undefined } }), /native build/);

  const iosText = summaryMarkdown({ platform: 'ios', upload: true, version: '0.7.0', number: 5,
    target: 'ios', release: { ...base, target: 'ios' } });
  for (const part of ['iOS', 'upload', '0.7.0', '5', '`ios`']) assert.ok(iosText.includes(part), part);

  const androidText = summaryMarkdown({ platform: 'android', upload: false, version: '0.7.0', number: 5,
    target: 'android', release: { ...base, target: 'android' } });
  for (const part of ['Android', 'dry run', '0.7.0', '5', '`android`']) assert.ok(androidText.includes(part), part);

  assert.throws(
    () => summaryMarkdown({ platform: 'ios', upload: false, version: '0.7.0', number: 5, target: 'ios', release: { ...base, target: 'native' } }),
    /not a ios build \(got native\); run npm run build:ios/,
  );
  assert.throws(
    () => summaryMarkdown({ platform: 'ios', upload: false, version: '0.7.0', number: 5, target: 'ios', release: { ...base, target: 'web' } }),
    /not a ios build \(got web\)/,
  );
  assert.throws(
    () => summaryMarkdown({ platform: 'ios', upload: false, version: '0.7.0', number: 5, target: 'android', release: { ...base, target: 'android' } }),
    /does not match platform ios/,
  );
  assert.throws(
    () => summaryMarkdown({ platform: 'android', upload: false, version: '0.7.0', number: 5, target: 'ios', release: { ...base, target: 'ios' } }),
    /does not match platform android/,
  );
  assert.throws(
    () => summaryMarkdown({ platform: 'ios', upload: false, version: '0.7.0', number: 5, target: 'web', release: { ...base, target: 'web' } }),
    /Unknown build target: web/,
  );
  for (const target of ['native', 'ios', 'android']) {
    const platform = target === 'android' ? 'android' : 'ios';
    assert.throws(
      () => summaryMarkdown({ platform, upload: false, version: '0.7.0', number: 5, target, release: { ...base, target, assets: [{ path: 'stage.html' }] } }),
      /lists Stage files/,
    );
    assert.throws(
      () => summaryMarkdown({ platform, upload: false, version: '0.7.0', number: 5, target, release: { ...base, target, assets: [{ path: 'trading-post-ui.mjs' }] } }),
      /lists Trading Post files/,
    );
  }
});

test('validateTarget and parseInfoTarget enforce explicit store targets and reject malformed CLI flags', () => {
  assert.equal(validateTarget('native', 'ios'), 'native');
  assert.equal(validateTarget('native', 'android'), 'native');
  assert.equal(validateTarget('ios', 'ios'), 'ios');
  assert.equal(validateTarget('android', 'android'), 'android');
  assert.throws(() => validateTarget('ios', 'web'), /Unknown platform: web/);
  assert.throws(() => validateTarget('web', 'ios'), /Unknown build target: web/);
  assert.throws(() => validateTarget('android', 'ios'), /does not match platform ios/);

  assert.equal(parseInfoTarget([]), 'native');
  assert.equal(parseInfoTarget(['--target', 'ios']), 'ios');
  assert.equal(parseInfoTarget(['--target=android']), 'android');
  assert.throws(() => parseInfoTarget(['--target']), /--target requires a value/);
  assert.throws(() => parseInfoTarget(['--target=']), /--target requires a value/);
  assert.throws(() => parseInfoTarget(['--target', '--other']), /--target requires a value/);
  assert.throws(() => parseInfoTarget(['--target', 'ios', '--target', 'native']), /Duplicate --target/);
  assert.throws(() => parseInfoTarget(['--target=ios', '--target=native']), /Duplicate --target/);
  assert.throws(() => parseInfoTarget(['--unknown']), /Unknown option or argument/);
  assert.throws(() => parseInfoTarget(['ios']), /Unknown option or argument/);
});

test('preflight catches a bad version or offset in seconds, before any setup or build', () => {
  const signing = { ANDROID_UPLOAD_KEYSTORE_B64: 'k', ANDROID_UPLOAD_KEYSTORE_PASSWORD: 'p', ANDROID_UPLOAD_KEY_ALIAS: 'a', ANDROID_UPLOAD_KEY_PASSWORD: 'p' };
  const ok = { ...signing, GITHUB_RUN_NUMBER: '4', MOBILE_UPLOAD: 'false' };
  assert.deepEqual(preflightProblems({ platform: 'android', env: ok, version: '0.5.1' }), []);
  const [versionProblem] = preflightProblems({ platform: 'android', env: ok, version: '0.6.0-beta' });
  assert.match(versionProblem, /Marketing version must be X\.Y\.Z for both stores: 0\.6\.0-beta/);
  assert.match(preflightProblems({ platform: 'android', env: { ...ok, MOBILE_BUILD_OFFSET: 'ten' }, version: '0.5.1' })[0], /MOBILE_BUILD_OFFSET/);
  const problems = preflightProblems({ platform: 'ios', env: { GITHUB_RUN_NUMBER: '4' }, version: 'x' });
  assert.equal(problems.length, 2, 'every problem is reported at once');
  assert.match(problems[0], /^Missing ios secrets or variables: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_B64, APPLE_TEAM_ID/);
  assert.ok(!problems.join(' ').includes('undefined'));
});
