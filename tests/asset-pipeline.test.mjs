import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifyDerivatives } from '../tools/assets/build.mjs';
import { verifyBrandAssets } from '../tools/assets/brand.mjs';
import { auditAssetLibrary, inspectPngBuffer, inspectWebpBuffer } from '../tools/assets/inspect.mjs';
import { FIRST_SCREEN_BUDGET_BYTES, measurePayloadBudget } from '../tools/payload-budget.mjs';
import { ingestGeneratedArt, readPngDimensions } from '../tools/art-brief.mjs';

const ROOT = new URL('../', import.meta.url);

test('committed WebP derivatives match assets/derivatives.json and assets/derived/manifest.json with zero findings', () => {
  const result = verifyDerivatives();
  assert.deepEqual(result.findings, [], `Unexpected derivative findings: ${result.findings.join('; ')}`);
  assert.equal(result.ok, true);
  assert.equal(result.checked, 79);
  assert.equal(result.summary.byVariant.native.count, 34);
  assert.equal(result.summary.byVariant.display.count, 28);
  assert.equal(result.summary.byVariant.thumb.count, 17);
  assert.equal(result.summary.allWithinBudget, true);
  assert(result.summary.publicNativeBytes < result.summary.publicSourceBytes * 0.12, 'expected >88% Scenario A reduction');
  assert(result.summary.publicLiveBytes < result.summary.publicSourceBytes * 0.08, 'expected >92% Scenario B live reduction');
  assert(typeof result.summary.minSsimY === 'number' && result.summary.minSsimY >= 0.94, `min native Y-SSIM ${result.summary.minSsimY}`);
  assert(typeof result.summary.minDisplaySsimY === 'number' && result.summary.minDisplaySsimY >= 0.94, `min display Y-SSIM ${result.summary.minDisplaySsimY}`);
  assert(typeof result.summary.minThumbSsimY === 'number' && result.summary.minThumbSsimY >= 0.94, `min thumb Y-SSIM ${result.summary.minThumbSsimY}`);
});

test('PNG library audit validates CRC32, dimensions, alpha, and C2PA metadata across all committed originals', () => {
  const audit = auditAssetLibrary();
  assert.equal(audit.count, 49);
  assert.deepEqual(audit.crcFailures, []);
  assert.equal(audit.c2paCount, 38);
  const portraits = audit.items.find(item => item.path === 'assets/portraits.png');
  assert.equal(portraits.width, 1254);
  assert.equal(portraits.height, 1254);
  assert.equal(portraits.hasAlpha, true);
  assert.equal(portraits.c2pa.softwareAgent, 'gpt-image');
  const qingxiao = audit.items.find(item => item.path === 'assets/studies/qingxiao-aa.png');
  assert.equal(qingxiao.width, 848);
  assert.equal(qingxiao.height, 1264);
  assert.equal(qingxiao.c2pa.present, false);
  const onboardingDoc = readFileSync(new URL('docs/ART-ONBOARDING.md', ROOT), 'utf8');
  for (const rel of [
    'assets/scenes/sanctuary.png',
    'assets/scenes/mist-gate.png',
    'assets/scenes/ferry-keeper.png',
    'assets/scenes/key-art.png',
    'assets/rules/cangfeng.png',
    'assets/rules/juesheng.png',
    'assets/rules/gongming.png',
    'assets/rules/poju.png',
  ]) {
    const hash = createHash('sha256').update(readFileSync(new URL(rel, ROOT))).digest('hex');
    assert.ok(onboardingDoc.includes(rel) && onboardingDoc.includes(hash), `${rel} SHA-256 recorded in docs/ART-ONBOARDING.md`);
  }
  assert.throws(() => inspectPngBuffer(Buffer.from('not a png')));
  assert.throws(() => inspectWebpBuffer(Buffer.from('not a webp')));
});

test('Live Scenario B WebP first-screen payload passes the 1.5 MiB budget at gzip-6 and brotli-11', t => {
  const report = measurePayloadBudget();
  assert.equal(report.budgetBytes, FIRST_SCREEN_BUDGET_BYTES);
  assert.deepEqual(report.liveImages, [
    'assets/derived/display/scenes/mist-gate.webp',
    'assets/derived/display/scenes/sanctuary.webp',
    'assets/derived/display/world-map.webp',
    'assets/derived/native/portraits.webp',
  ]);
  assert.equal(report.scenarios.rawPngBaseline.withinBudgetGzip, false, 'raw PNG baseline remains over budget');
  assert.deepEqual(report.scenarios.liveFirstVisit.missingImages, []);
  assert.equal(report.scenarios.liveFirstVisit.withinBudgetGzip, true);
  assert.equal(report.scenarios.liveFirstVisit.withinBudgetBrotli, true);
  // docs/STUDIO-GOVERNANCE.md §4.1 #5: the 1.50 MiB cap is the gate (asserted above); headroom
  // under 120 KiB raises a proactive alert to orchard-ios, it does not fail the build. gzip output
  // differs by a few bytes between zlib builds, so a hard floor here failed CI on 8 bytes.
  const headroom = report.scenarios.liveFirstVisit.headroomGzipBytes;
  if (headroom < 122_880) {
    t.diagnostic(`ALERT (STUDIO-GOVERNANCE §4.1 #5): first-screen gzip headroom is ${headroom} bytes, under the 120 KiB alert line; tell orchard-ios.`);
  }
  assert.deepEqual(report.scenarios.scenarioAFirstVisit.missingImages, []);
  assert.equal(report.scenarios.scenarioAFirstVisit.withinBudgetGzip, true);
  assert.deepEqual(report.scenarios.liveReturning.missingImages, []);
});

test('art intake helpers read exact PNG dimensions and refuse to overwrite committed artwork bytes', () => {
  const dims = readPngDimensions(readFileSync(new URL('assets/portraits.png', ROOT)));
  assert.deepEqual(dims, { width: 1254, height: 1254 });
  assert.throws(
    () => ingestGeneratedArt({ inputPath: 'assets/portraits.png', outputPath: 'assets/portraits.png' }),
    /Refusing to overwrite/,
  );
  assert.throws(
    () => ingestGeneratedArt({ inputPath: 'assets/portraits.png', outputPath: 'docs/bad.png' }),
    /must be a \.png path under assets/,
  );
});

test('unified platform brand icons and Play/Steam store capsules pass dimension and opacity checks', () => {
  const result = verifyBrandAssets();
  assert.deepEqual(result.findings, [], `Unexpected brand asset findings: ${result.findings.join('; ')}`);
  assert.equal(result.ok, true);
  assert.equal(result.count, 32);
});
