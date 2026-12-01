/** Keyless Android release metadata + read-only Google Play Developer API preflight.
 * Uses only short-lived OAuth tokens from GCP Workload Identity Federation (GOOGLE_OAUTH_ACCESS_TOKEN);
 * never reads or prints static JSON keys or signing material. */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNumber, marketingVersion } from './mobile-release.mjs';

export const PLAY_API_BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

export function androidReleaseMeta({ version, runNumber, offset }) {
  return {
    version: marketingVersion(version),
    buildNumber: buildNumber({ runNumber, offset }),
  };
}

export function unsignedSummaryMarkdown({ version, number, commit, aabSha256, manifestSha256 }) {
  return [
    '### Android · Canonical Unsigned Release AAB (Zero Static CI Keys)',
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Version | \`${version}\` |`,
    `| Build number (\`versionCode\`) | \`${number}\` |`,
    `| Commit | \`${commit}\` |`,
    `| Assets manifest SHA-256 | \`${manifestSha256}\` |`,
    `| Unsigned AAB SHA-256 | \`${aabSha256}\` |`,
    '',
    '#### Next steps on the owner Mac (upload key stays in macOS login Keychain)',
    '1. Download the unsigned AAB artifact and verify `shasum -a 256 -c mythseal-android-unsigned.aab.sha256`.',
    '2. Sign locally: `swift -suppress-warnings tools/android-key.swift sign --aab mythseal-android-unsigned.aab --login`.',
    '3. Verify signed bundle: `node tools/android-aab-guard.mjs mythseal-android-unsigned.aab --expect-signed --verify-cert android/ci/upload_certificate.pem`.',
    '4. Upload to Google Play **Internal testing** track (first upload via Play Console by hand; later uploads via approved operator workflow).',
    '',
  ].join('\n');
}

export async function runReadOnlyPlayPreflight({ packageName, accessToken, fetchImpl = fetch, apiBase = PLAY_API_BASE }) {
  if (!packageName || !/^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(packageName)) {
    throw new Error(`Invalid Android package name: ${packageName}`);
  }
  if (!accessToken || !accessToken.trim()) {
    throw new Error('GOOGLE_OAUTH_ACCESS_TOKEN is required (minted via keyless GCP Workload Identity Federation)');
  }
  const headers = {
    Authorization: `Bearer ${accessToken.trim()}`,
    'Content-Type': 'application/json',
  };
  const base = `${apiBase.replace(/\/$/, '')}/${encodeURIComponent(packageName)}/edits`;

  // Create a short-lived edit solely to read the current internal track, then delete it unconditionally.
  const createRes = await fetchImpl(base, { method: 'POST', headers, body: '{}' });
  if (!createRes.ok) {
    throw new Error(`Play API edit open failed: HTTP ${createRes.status} (check app creation in Play Console and WIF service-account permissions)`);
  }
  const { id: editId } = await createRes.json();
  if (!editId) throw new Error('Play API returned an edit without an id');

  try {
    const trackRes = await fetchImpl(`${base}/${encodeURIComponent(editId)}/tracks/internal`, {
      method: 'GET',
      headers,
    });
    if (!trackRes.ok) {
      throw new Error(`Play API internal track read failed: HTTP ${trackRes.status}`);
    }
    const track = await trackRes.json();
    const releases = Array.isArray(track.releases) ? track.releases : [];
    const versionCodes = releases
      .flatMap(r => (Array.isArray(r.versionCodes) ? r.versionCodes : []))
      .map(Number)
      .filter(Number.isFinite);
    const highestVersionCode = versionCodes.length ? Math.max(...versionCodes) : 0;
    return {
      packageName,
      track: 'internal',
      releaseCount: releases.length,
      highestVersionCode,
      statuses: releases.map(r => r.status).filter(Boolean),
    };
  } finally {
    try {
      await fetchImpl(`${base}/${encodeURIComponent(editId)}`, { method: 'DELETE', headers });
    } catch {
      // Best-effort cleanup; uncommitted Play edits expire automatically and never affect live tracks.
    }
  }
}

async function main([command]) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const cap = JSON.parse(readFileSync(resolve(root, 'capacitor.config.json'), 'utf8'));

  if (command === 'info') {
    const meta = androidReleaseMeta({
      version: pkg.version,
      runNumber: process.env.GITHUB_RUN_NUMBER,
      offset: process.env.MOBILE_BUILD_OFFSET,
    });
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `version=${meta.version}\nbuild_number=${meta.buildNumber}\npackage_name=${cap.appId}\n`);
    }
    console.log(`Android release metadata: ${cap.appId} v${meta.version} (versionCode ${meta.buildNumber})`);
    return;
  }

  if (command === 'summary') {
    const release = JSON.parse(readFileSync(resolve(root, 'dist/release.json'), 'utf8'));
    const md = unsignedSummaryMarkdown({
      version: process.env.MOBILE_VERSION,
      number: process.env.MOBILE_BUILD_NUMBER,
      commit: release.gitCommit,
      manifestSha256: release.assetsManifestSHA256,
      aabSha256: process.env.AAB_SHA256,
    });
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
    console.log(md);
    return;
  }

  if (command === 'preflight-wif') {
    const result = await runReadOnlyPlayPreflight({
      packageName: cap.appId,
      accessToken: process.env.GOOGLE_OAUTH_ACCESS_TOKEN,
    });
    console.log(
      `READY: Play internal track reachable for ${result.packageName} (releases=${result.releaseCount}, highestVersionCode=${result.highestVersionCode}, statuses=${result.statuses.join(',') || 'none'})`,
    );
    return;
  }

  console.error('Usage: node tools/android-play-preflight.mjs <info|summary|preflight-wif>');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(err => {
    console.error(`BLOCKED: ${err.message}`);
    process.exit(1);
  });
}
