import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyDerivatives } from '../tools/assets/build.mjs';
import { auditAssetLibrary, inspectPngBuffer, inspectWebpBuffer } from '../tools/assets/inspect.mjs';
import { FIRST_SCREEN_BUDGET_BYTES, measurePayloadBudget } from '../tools/payload-budget.mjs';
import { ingestGeneratedArt, readPngDimensions } from '../tools/art-brief.mjs';

const ROOT = new URL('../', import.meta.url);

test('committed WebP derivatives match assets/derivatives.json and assets/derived/manifest.json with zero findings', () => {
  const result = verifyDerivatives();
  assert.deepEqual(result.findings, [], `Unexpected derivative findings: ${result.findings.join('; ')}`);
  assert.equal(result.ok, true);
  assert.equal(result.checked, 26);
  assert.equal(result.summary.allWithinBudget, true);
  assert(result.summary.publicDerivedBytes < result.summary.publicSourceBytes * 0.12, 'expected >88% public image reduction');
  assert(typeof result.summary.minSsimY === 'number' && result.summary.minSsimY >= 0.94, `min Y-SSIM ${result.summary.minSsimY}`);
});

test('PNG library audit validates CRC32, dimensions, alpha, and C2PA metadata across all committed originals', () => {
  const audit = auditAssetLibrary();
  assert.equal(audit.count, 41);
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
  assert.throws(() => inspectPngBuffer(Buffer.from('not a png')));
  assert.throws(() => inspectWebpBuffer(Buffer.from('not a webp')));
});

test('Scenario A WebP first-screen payload passes the 1.5 MiB budget at gzip-6 and brotli-11', () => {
  const report = measurePayloadBudget();
  assert.equal(report.budgetBytes, FIRST_SCREEN_BUDGET_BYTES);
  assert.equal(report.scenarios.currentPng.withinBudgetGzip, false, 'raw PNG baseline remains over budget');
  assert.deepEqual(report.scenarios.derivedFirstVisit.missingImages, []);
  assert.equal(report.scenarios.derivedFirstVisit.withinBudgetGzip, true);
  assert.equal(report.scenarios.derivedFirstVisit.withinBudgetBrotli, true);
  assert(report.scenarios.derivedFirstVisit.headroomGzipBytes > 250_000);
  assert.deepEqual(report.scenarios.derivedReturning.missingImages, []);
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
