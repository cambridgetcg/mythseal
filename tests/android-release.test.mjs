import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { checkBundleEntries, checkJarsignerResult, checkMergedManifestXml, MAX_DEX_BYTES, parseZipListing } from '../tools/android-aab-guard.mjs';
import { androidReleaseMeta, runReadOnlyPlayPreflight, unsignedSummaryMarkdown } from '../tools/android-play-preflight.mjs';
import { verifyAndroidSplash } from '../tools/render-android-splash.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('android-release.yml uses zero static GitHub Secrets, SHA-pinned actions, ubuntu-24.04 and Q1 fence', () => {
  const wf = read('.github/workflows/android-release.yml');
  assert.doesNotMatch(wf, /\$\{\{\s*secrets\./, 'zero static GitHub Secrets in Android release workflow');
  assert.doesNotMatch(wf, /ANDROID_UPLOAD_KEYSTORE|PLAY_SERVICE_ACCOUNT_JSON/, 'no static keystore or JSON key refs');
  assert.doesNotMatch(wf, /runs-on:\s*macos/, 'strictly Linux runners (1x minutes)');
  assert.match(wf, /runs-on: ubuntu-24\.04/);
  assert.match(wf, /persist-credentials: false\n\s+# Full history, for the Q1 release fence\.\n\s+fetch-depth: 0/);
  assert.match(wf, /git merge-base --is-ancestor 7a7d03e HEAD/);
  assert.match(wf, /BUNDLETOOL_SHA256: '[0-9a-f]{64}'/);
  assert.match(wf, /validate-wrappers: true/);
  assert.match(wf, /environment: android-internal/);
  assert.doesNotMatch(wf, /tracks\/(?:alpha|beta|production)/);

  const uses = [...wf.matchAll(/uses: ([^\s]+)/g)].map(m => m[1]);
  assert.ok(uses.length >= 8, 'expected SHA-pinned actions');
  for (const use of uses) {
    assert.match(use, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `action must be 40-hex SHA pinned: ${use}`);
  }

  // Top-level permissions must be read-only; id-token: write must appear only inside play-preflight-wif.
  const topPerms = wf.slice(0, wf.indexOf('\njobs:'));
  assert.match(topPerms, /permissions:\n  contents: read\n/);
  assert.doesNotMatch(topPerms, /id-token/);
  const wifJob = wf.slice(wf.indexOf('\n  play-preflight-wif:'));
  assert.match(wifJob, /id-token: write/);
  assert.match(wifJob, /vars\.GCP_WORKLOAD_IDENTITY_PROVIDER/);
  assert.match(wifJob, /vars\.GCP_PLAY_SERVICE_ACCOUNT/);
});

test('Android project is synced with Filesystem + Share, pins Gradle wrapper SHA-256 and hardens offline guest manifest', () => {
  const capBuild = read('android/app/capacitor.build.gradle');
  const capSettings = read('android/capacitor.settings.gradle');
  assert.match(capBuild, /implementation project\(':capacitor-filesystem'\)/);
  assert.match(capBuild, /implementation project\(':capacitor-share'\)/);
  assert.match(capSettings, /include ':capacitor-filesystem'/);
  assert.match(capSettings, /include ':capacitor-share'/);

  const wrapper = read('android/gradle/wrapper/gradle-wrapper.properties');
  assert.match(wrapper, /^distributionSha256Sum=[0-9a-f]{64}$/m);
  assert.match(wrapper, /^validateDistributionUrl=true$/m);

  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.doesNotMatch(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:screenOrientation="portrait"/);
  assert.match(manifest, /android:appCategory="game"/);
  assert.match(manifest, /android:name="android\.webkit\.WebView\.MetricsOptOut" android:value="true"/);

  const cap = JSON.parse(read('capacitor.config.json'));
  assert.equal(cap.appId, 'com.mythseal.game');
  assert.equal(cap.webDir, 'dist');
  assert.equal(cap.server?.url, undefined);
  assert.equal(cap.loggingBehavior, 'debug');
  assert.equal(cap.plugins?.CapacitorHttp?.enabled, false);
  assert.equal(cap.plugins?.CapacitorCookies?.enabled, false);
  assert.equal(cap.android?.resolveServiceWorkerRequests, false);
});

test('tools/android-key.swift is configured for Mythseal with RSA-4096 Keychain isolation', () => {
  assert.ok(existsSync(new URL('../tools/android-key.swift', import.meta.url)));
  const swift = read('tools/android-key.swift');
  assert.match(swift, /let service = "mythseal-android-upload"/);
  assert.match(swift, /return repoRoot \+ "\/android\/ci"/);
  assert.doesNotMatch(swift, /slowburn/i);
  assert.match(swift, /RSA 4096/);
  assert.match(swift, /SHA256withRSA/);
});

test('android-aab-guard checks bundle entries, DEX ceiling, offline assets and signature state', () => {
  const sampleUnzip = [
    '  120  01-01-1970 01:00   BundleConfig.pb',
    ' 6343  01-01-1970 01:00   base/manifest/AndroidManifest.xml',
    ' 5000  01-01-1970 01:00   base/dex/classes.dex',
    ' 1024  01-01-1970 01:00   base/assets/public/index.html',
    ' 2440  01-01-1970 01:00   base/assets/public/account-offline.mjs',
    '  500  01-01-1970 01:00   base/assets/public/release.json',
  ].join('\n');
  const entries = parseZipListing(sampleUnzip);
  assert.equal(entries.length, 6);

  const clean = checkBundleEntries({ entries, releaseJson: { target: 'native' }, expectSigned: false });
  assert.deepEqual(clean.problems, []);

  const missingSig = checkBundleEntries({ entries, releaseJson: { target: 'native' }, expectSigned: true });
  assert.match(missingSig.problems[0], /Expected signed AAB/);

  const withSig = [...entries, { size: 100, name: 'META-INF/UPLOAD.RSA' }];
  assert.deepEqual(checkBundleEntries({ entries: withSig, releaseJson: { target: 'native' }, expectSigned: true }).problems, []);
  assert.match(checkBundleEntries({ entries: withSig, releaseJson: { target: 'native' }, expectSigned: false }).problems[0], /Expected unsigned AAB/);

  const leaked = [...entries, { size: 10, name: 'base/assets/public/account-client.mjs' }, { size: 10, name: 'base/lib/arm64-v8a/libx.so' }];
  const leakedRes = checkBundleEntries({ entries: leaked, releaseJson: { target: 'web' }, expectSigned: false });
  assert.ok(leakedRes.problems.some(p => p.includes('base/lib/')));
  assert.ok(leakedRes.problems.some(p => p.includes('account-client.mjs')));
  assert.ok(leakedRes.problems.some(p => p.includes('release.json target')));

  const hugeDex = entries.map(e => (e.name.endsWith('.dex') ? { ...e, size: MAX_DEX_BYTES + 1 } : e));
  assert.ok(checkBundleEntries({ entries: hugeDex, releaseJson: { target: 'native' }, expectSigned: false }).problems.some(p => p.includes('DEX size')));
});

test('android-aab-guard checks merged manifest hardening', () => {
  const goodXml = `
    <manifest package="com.mythseal.game">
      <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36" />
      <application android:appCategory="game" android:usesCleartextTraffic="false">
        <meta-data android:name="android.webkit.WebView.MetricsOptOut" android:value="true" />
        <activity android:name="com.mythseal.game.MainActivity" android:screenOrientation="portrait" />
      </application>
    </manifest>
  `;
  assert.deepEqual(checkMergedManifestXml(goodXml), []);

  // `bundletool dump manifest` decodes compiled proto enum attributes as integers:
  // SCREEN_ORIENTATION_PORTRAIT=1, CATEGORY_GAME=0.
  const bundletoolXml = `
    <manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.mythseal.game">
      <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36" />
      <application android:appCategory="0" android:usesCleartextTraffic="false">
        <meta-data android:name="android.webkit.WebView.MetricsOptOut" android:value="true" />
        <activity android:name="com.mythseal.game.MainActivity" android:screenOrientation="1" />
      </application>
    </manifest>
  `;
  assert.deepEqual(checkMergedManifestXml(bundletoolXml), []);

  // Wrong compiled enum integers (0=landscape, 1=audio) must still be rejected.
  const wrongEnumXml = bundletoolXml
    .replace('android:appCategory="0"', 'android:appCategory="1"')
    .replace('android:screenOrientation="1"', 'android:screenOrientation="0"');
  const wrongEnumProblems = checkMergedManifestXml(wrongEnumXml);
  assert.ok(wrongEnumProblems.some(p => p.includes('screenOrientation')));
  assert.ok(wrongEnumProblems.some(p => p.includes('appCategory')));

  const badXml = `
    <manifest package="com.other.app">
      <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" />
      <uses-permission android:name="android.permission.INTERNET" />
      <application android:usesCleartextTraffic="true">
        <meta-data android:name="STOPSHIP" android:value="true" />
      </application>
    </manifest>
  `;
  const problems = checkMergedManifestXml(badXml);
  assert.ok(problems.some(p => p.includes('com.mythseal.game')));
  assert.ok(problems.some(p => p.includes('targetSdkVersion')));
  assert.ok(problems.some(p => p.includes('INTERNET')));
  assert.ok(problems.some(p => p.includes('usesCleartextTraffic')));
  assert.ok(problems.some(p => p.includes('screenOrientation')));
  assert.ok(problems.some(p => p.includes('MetricsOptOut')));
  assert.ok(problems.some(p => p.includes('appCategory')));
  assert.ok(problems.some(p => p.includes('STOPSHIP')));

  // Self-signed Play upload keys return exit 4 with "jar verified, with signer errors." under jarsigner -verify -strict.
  assert.equal(checkJarsignerResult({ status: 0, stdout: 'jar verified.\n', stderr: '' }), null);
  assert.equal(checkJarsignerResult({ status: 4, stdout: 'jar verified, with signer errors.\n', stderr: '' }), null);
  assert.match(checkJarsignerResult({ status: 16, stdout: 'jar verified.\n', stderr: 'tampered' }), /exit 16/);
  assert.match(checkJarsignerResult({ status: 4, stdout: 'jar is unsigned.\n', stderr: '' }), /failed/);
});

test('android-play-preflight computes metadata, summary markdown, and performs read-only edit + cleanup', async () => {
  assert.deepEqual(androidReleaseMeta({ version: '0.5.1', runNumber: '12', offset: '100000' }), {
    version: '0.5.1',
    buildNumber: 100012,
  });

  const md = unsignedSummaryMarkdown({
    version: '0.5.1',
    number: 100012,
    commit: '9376117',
    manifestSha256: 'a'.repeat(64),
    aabSha256: 'b'.repeat(64),
  });
  assert.match(md, /Zero Static CI Keys/);
  assert.match(md, /tools\/android-key\.swift sign/);
  assert.match(md, /100012/);

  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    assert.equal(init.headers.Authorization, 'Bearer short-lived-token');
    if (init.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'edit-42' }) };
    if (init.method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ releases: [{ status: 'draft', versionCodes: ['100010', '100012'] }] }),
      };
    }
    return { ok: true, status: 204, json: async () => ({}) };
  };

  const res = await runReadOnlyPlayPreflight({
    packageName: 'com.mythseal.game',
    accessToken: 'short-lived-token',
    fetchImpl: fakeFetch,
  });
  assert.deepEqual(res, {
    packageName: 'com.mythseal.game',
    track: 'internal',
    releaseCount: 1,
    highestVersionCode: 100012,
    statuses: ['draft'],
  });
  assert.equal(calls.length, 3);
  assert.match(calls[0], /^POST .*com\.mythseal\.game\/edits$/);
  assert.match(calls[1], /^GET .*\/edits\/edit-42\/tracks\/internal$/);
  assert.match(calls[2], /^DELETE .*\/edits\/edit-42$/);

  // Even when reading the track fails, the temporary edit must still be deleted.
  let deleted = false;
  await assert.rejects(
    () =>
      runReadOnlyPlayPreflight({
        packageName: 'com.mythseal.game',
        accessToken: 'short-lived-token',
        fetchImpl: async (_url, init) => {
          if (init.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 'edit-99' }) };
          if (init.method === 'GET') return { ok: false, status: 404, json: async () => ({}) };
          if (init.method === 'DELETE') {
            deleted = true;
            return { ok: true, status: 204, json: async () => ({}) };
          }
        },
      }),
    /HTTP 404/,
  );
  assert.equal(deleted, true, 'temporary edit cleaned up on failure');
});

test('Android native shell aligns with East Asian Cultural Artifact theme, Android 12+ splash, zero-white-flash WebView, and EN/ZH locales', () => {
  const colors = read('android/app/src/main/res/values/colors.xml');
  assert.match(colors, /#0D211A/i);
  assert.match(colors, /#E2C686/i);

  const iconBg = read('android/app/src/main/res/values/ic_launcher_background.xml');
  assert.match(iconBg, /#0D211A/i);
  assert.doesNotMatch(iconBg, /#FFFFFF/i);

  const styles = read('android/app/src/main/res/values/styles.xml');
  assert.match(styles, /windowSplashScreenBackground/);
  assert.match(styles, /windowSplashScreenAnimatedIcon/);
  assert.match(styles, /postSplashScreenTheme/);
  assert.match(styles, /@color\/mythseal_ground/);
  assert.match(styles, /name="android:background">@null</);
  assert.match(styles, /name="android:windowLightStatusBar">false</);

  const capConfig = JSON.parse(read('capacitor.config.json'));
  assert.equal(capConfig.plugins?.SystemBars?.style, 'DARK');

  const mainActivity = read('android/app/src/main/java/com/mythseal/game/MainActivity.java');
  assert.match(mainActivity, /SplashScreen\.installSplashScreen\(this\)/);
  assert.match(mainActivity, /#0D211A/i);
  assert.match(mainActivity, /setBackgroundColor/);
  assert.match(mainActivity, /setAppearanceLightStatusBars\(false\)/);

  assert.match(read('android/app/src/main/res/values/strings.xml'), />Mythseal</);
  assert.match(read('android/app/src/main/res/values-zh-rTW/strings.xml'), />萬象契</);
  assert.match(read('android/app/src/main/res/values-zh-rHK/strings.xml'), />萬象契</);
  assert.match(read('android/app/src/main/res/values-zh-rCN/strings.xml'), />万象契</);

  const splash = verifyAndroidSplash();
  assert.equal(splash.ok, true, splash.findings.join('; '));
  assert.equal(splash.count, 26);
});
