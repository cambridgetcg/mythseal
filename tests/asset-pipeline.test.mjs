import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyDerivatives } from '../tools/assets/build.mjs';
import { verifyBrandAssets } from '../tools/assets/brand.mjs';
import { auditAssetLibrary, inspectPngBuffer, inspectWebpBuffer } from '../tools/assets/inspect.mjs';
import {
  ALERT_ONLY_SCENARIOS,
  FIRST_SCREEN_ALERT_HEADROOM_BYTES,
  FIRST_SCREEN_BUDGET_BYTES,
  GATED_SCENARIO,
  LAZY_ENTRIES,
  budgetAlerts,
  formatPayloadReport,
  measurePayloadBudget,
  staticClosure,
} from '../tools/payload-budget.mjs';
import { ingestGeneratedArt, readPngDimensions } from '../tools/art-brief.mjs';

const ROOT = new URL('../', import.meta.url);
let measuredBudget = null;
const budgetReport = () => (measuredBudget ??= measurePayloadBudget());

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
  const selectedSection = onboardingDoc.split('## Selected images')[1] || '';
  const selectedBlocks = [...selectedSection.matchAll(/```text\n([\s\S]*?)\n```/g)].map(([, body]) => body);
  const onboardingFields = [
    'ID / repository path:',
    'Purpose:',
    'Generation date',
    'Tool and route:',
    'Provider + model:',
    'Settings:',
    'Exact prompt',
    'Prompt SHA-256:',
    'Reference files:',
    'Output format, size in pixels and byte size:',
    'Output SHA-256',
    'C2PA summary: none',
    'Selection notes:',
    'Rejected candidates:',
    'Owner approval:',
    'awaiting owner sign-off before store submission',
  ];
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
    const block = selectedBlocks.find(body => body.includes(`/ ${rel}\n`));
    assert.ok(block, `${rel} must have a full provenance block in docs/ART-ONBOARDING.md`);
    for (const field of onboardingFields) assert.ok(block.includes(field), `${rel} provenance block missing "${field}"`);
    assert.ok(block.includes(hash), `${rel} provenance block missing repository PNG SHA-256`);
    assert.match(block, /original JPEG [0-9a-f]{64}/, `${rel} provenance block must record original JPEG SHA-256 (Decision 12 (b))`);
  }
  assert.throws(() => inspectPngBuffer(Buffer.from('not a png')));
  assert.throws(() => inspectWebpBuffer(Buffer.from('not a webp')));
});

test('Live Scenario B WebP first-screen payload passes the 1.5 MiB budget at gzip-6 and brotli-11', t => {
  const report = budgetReport();
  assert.equal(report.budgetBytes, FIRST_SCREEN_BUDGET_BYTES);
  assert.deepEqual(report.liveImages, [
    'assets/derived/display/scenes/mist-gate.webp',
    'assets/derived/display/scenes/sanctuary.webp',
    'assets/derived/native/portraits.webp',
  ]);
  const publicAssets = JSON.parse(readFileSync(new URL('hosting/public-assets.json', ROOT), 'utf8'));
  assert.ok(publicAssets.includes('assets/derived/display/world-map.webp'), 'world-map.webp stays shipped in public-assets.json for on-demand World Map rendering');
  assert.equal(report.scenarios.rawPngBaseline.withinBudgetGzip, false, 'raw PNG baseline remains over budget');
  assert.deepEqual(report.scenarios.liveFirstVisit.missingImages, []);
  assert.equal(report.scenarios.liveFirstVisit.withinBudgetGzip, true);
  assert.equal(report.scenarios.liveFirstVisit.withinBudgetBrotli, true);
  assert.deepEqual(report.gate, { scenario: 'liveFirstVisit', passed: true });
  // docs/STUDIO-GOVERNANCE.md §4.1 #5: the 1.50 MiB cap is the gate (asserted above); headroom
  // under 120 KiB raises a proactive alert to orchard-ios, it does not fail the build. gzip output
  // differs by a few bytes between zlib builds, so a hard floor here failed CI on 8 bytes.
  // The owner's Decision 14 (b), 2026-12-09: the returning-player first screen alerts, never fails.
  for (const alert of report.alerts) t.diagnostic(alert.message);
  const headroom = report.scenarios.liveFirstVisit.headroomGzipBytes;
  assert.ok(headroom >= FIRST_SCREEN_ALERT_HEADROOM_BYTES, `expected first-visit gzip headroom >= 120 KiB, got ${headroom} B`);
  assert.equal(report.alerts.some(a => a.kind === 'low-headroom'), false);
  assert.deepEqual(report.scenarios.scenarioAFirstVisit.missingImages, []);
  assert.equal(report.scenarios.scenarioAFirstVisit.withinBudgetGzip, true);

  // The returning-player scenario is measured: the first-visit closure plus the classics atlas
  // that the four welcome cards draw in the lobby.
  const returning = report.scenarios.liveReturning;
  assert.deepEqual(returning.missingImages, []);
  assert.equal(returning.role, 'alert');
  assert.equal(returning.imageCount, report.scenarios.liveFirstVisit.imageCount + 1);
  assert.ok(returning.gzipTotal > report.scenarios.liveFirstVisit.gzipTotal);
  const overAlert = report.alerts.find(a => a.scenario === 'liveReturning');
  if (returning.withinBudgetGzip) assert.equal(overAlert, undefined);
  else assert.deepEqual([overAlert.kind, overAlert.overGzipBytes], ['over-budget', -returning.headroomGzipBytes]);
});

test('Decision 14 (b): only the first visit gates; low headroom and returning players only alert', () => {
  assert.equal(GATED_SCENARIO, 'liveFirstVisit');
  assert.deepEqual([...ALERT_ONLY_SCENARIOS], ['liveReturning']);
  assert.equal(FIRST_SCREEN_ALERT_HEADROOM_BYTES, 120 * 1024);
  const scenario = (gzipTotal, { brotliTotal = gzipTotal - 50_000, missingImages = [], label = 'synthetic' } = {}) => ({
    label,
    missingImages,
    withinBudgetGzip: !missingImages.length && gzipTotal <= FIRST_SCREEN_BUDGET_BYTES,
    headroomGzipBytes: FIRST_SCREEN_BUDGET_BYTES - gzipTotal,
    headroomBrotliBytes: FIRST_SCREEN_BUDGET_BYTES - brotliTotal,
  });
  const roomy = FIRST_SCREEN_BUDGET_BYTES - 200_000;

  assert.deepEqual(budgetAlerts({ liveFirstVisit: scenario(roomy), liveReturning: scenario(roomy) }), []);

  // Returning players 482,130 B over (the C22 measurement): an alert with the bytes, not a failure.
  const over = budgetAlerts({ liveFirstVisit: scenario(roomy), liveReturning: scenario(FIRST_SCREEN_BUDGET_BYTES + 482_130, { brotliTotal: FIRST_SCREEN_BUDGET_BYTES - 1 }) });
  assert.equal(over.length, 1);
  assert.deepEqual({ ...over[0], message: undefined }, { scenario: 'liveReturning', kind: 'over-budget', overGzipBytes: 482_130, overBrotliBytes: 0, message: undefined });
  assert.match(over[0].message, /^ALERT \(Decision 14 \(b\)\): the returning-player first screen is over the 1\.5 MiB budget by 482,130 B \(470\.8 KiB\) at gzip-6 and within it at brotli-11\. Alert only/);

  // First-visit headroom under 120 KiB alerts; a first visit over the cap is the gate's job, not an alert.
  const low = budgetAlerts({ liveFirstVisit: scenario(FIRST_SCREEN_BUDGET_BYTES - 121_000), liveReturning: scenario(roomy) });
  assert.deepEqual(low.map(a => [a.kind, a.headroomGzipBytes]), [['low-headroom', 121_000]]);
  assert.match(low[0].message, /^ALERT \(STUDIO-GOVERNANCE §4\.1 #5\): first-screen gzip headroom is 121000 bytes, under the 120 KiB alert line/);
  assert.deepEqual(budgetAlerts({ liveFirstVisit: scenario(FIRST_SCREEN_BUDGET_BYTES + 1), liveReturning: scenario(roomy) }), []);

  // A returning scenario with missing images alerts instead of passing silently.
  const missing = budgetAlerts({ liveFirstVisit: scenario(roomy), liveReturning: scenario(roomy, { missingImages: ['assets/derived/native/classics.webp'] }) });
  assert.deepEqual(missing.map(a => a.kind), ['missing-images']);

  // The printed report names the gate and lists every alert.
  const report = {
    budgetBytes: FIRST_SCREEN_BUDGET_BYTES,
    text: { count: 1, raw: 1, gzip: 1, brotli: 1 },
    liveImages: [],
    gate: { scenario: 'liveFirstVisit', passed: true },
    scenarios: {
      liveFirstVisit: { ...scenario(roomy, { label: 'Live Scenario B WebP first visit' }), role: 'gate', imageBytes: 0, brotliMiB: 1.3, gzipMiB: 1.3 },
      liveReturning: { ...scenario(FIRST_SCREEN_BUDGET_BYTES + 482_130, { label: 'returning' }), role: 'alert', imageBytes: 0, brotliMiB: 1.9, gzipMiB: 1.96 },
      scenarioAFirstVisit: { ...scenario(roomy, { label: 'A' }), role: 'reference', imageBytes: 0, brotliMiB: 1.2, gzipMiB: 1.3 },
      rawPngBaseline: { ...scenario(FIRST_SCREEN_BUDGET_BYTES * 5, { label: 'png' }), role: 'reference', imageBytes: 0, brotliMiB: 7, gzipMiB: 7 },
    },
  };
  report.alerts = budgetAlerts(report.scenarios);
  const printed = formatPayloadReport(report);
  assert.match(printed, /\[PASS\] Live Scenario B WebP first visit \(gate\)\n\s+images: .*headroom \(gz\): 195\.3 KiB/);
  assert.match(printed, /\[ALERT\] returning \(alert only\)/);
  assert.match(printed, /\[OVER\] png/);
  assert.match(printed, /Gate \(first visit, gzip-6\): PASS/);
  assert.ok(printed.includes(report.alerts[0].message));
});

test('Decision 14 (b): the budget CLI prints the alerts and --check fails only on the first visit', () => {
  const script = fileURLToPath(new URL('tools/payload-budget.mjs', ROOT));
  const run = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
  const report = budgetReport();
  assert.equal(run.status, report.gate.passed ? 0 : 1, run.stderr);
  for (const alert of report.alerts) assert.ok(run.stdout.includes(alert.message), `printed: ${alert.message}`);
  if (report.gate.passed && !report.scenarios.liveReturning.withinBudgetGzip) {
    assert.equal(run.status, 0, 'an over-budget returning player never fails --check');
    assert.match(run.stdout, /\[ALERT\] Live Scenario B WebP returning player/);
  }
  // tools/android-release-doctor.mjs reads the first-visit headroom from this line.
  assert.match(run.stdout, /Live Scenario B WebP first visit[\s\S]*?headroom \(gz\):\s*([-\d.]+)\s*KiB/);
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

test('the Trading Post screen is lazy: outside the first-visit closure, listed in report.lazy, and a static load of it is refused', t => {
  assert.deepEqual([...LAZY_ENTRIES], ['trading-post-ui.mjs', 'trading-post.css']);
  const report = budgetReport();
  const firstVisit = staticClosure(fileURLToPath(ROOT), 'index.html');
  for (const file of ['trading-post-core.mjs', 'trading-post-ui.mjs', 'trading-post.css']) {
    assert.equal(firstVisit.includes(file), false, `${file} is not in the first visit`);
    assert.ok(report.lazy.files.includes(file), `${file} is in report.lazy`);
  }
  assert.ok(firstVisit.includes('app.mjs') && firstVisit.includes('i18n.mjs'));
  assert.deepEqual(report.lazy.files.filter(file => firstVisit.includes(file)), [], 'report.lazy counts only what the first visit does not load');
  assert.ok(report.lazy.gzip > 0 && report.lazy.gzip < report.text.gzip);
  assert.equal(report.gate.passed, true, 'the gate is unchanged and still passes');
  assert.match(formatPayloadReport(report), /Lazy screens, not in the first visit \(3 files\)/);

  const root = mkdtempSync(join(tmpdir(), 'mythseal-lazy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const publicFiles = ['index.html', 'app.mjs', 'trading-post-ui.mjs', 'trading-post-core.mjs', 'trading-post.css'];
  writeFileSync(join(root, 'index.html'), '<!doctype html>\n<script type="module" src="app.mjs"></script>\n');
  writeFileSync(join(root, 'trading-post-ui.mjs'), "import { x } from './trading-post-core.mjs';\nexport const y = x;\n");
  writeFileSync(join(root, 'trading-post-core.mjs'), 'export const x = 1;\n');
  writeFileSync(join(root, 'trading-post.css'), '.x{}\n');
  writeFileSync(join(root, 'app.mjs'), "const load = () => import('./trading-post-ui.mjs');\n");
  assert.deepEqual(staticClosure(root, 'index.html', { publicFiles }), ['app.mjs', 'index.html'], 'import() of a lazy entry is not followed');
  writeFileSync(join(root, 'app.mjs'), "import { mountTradingPost } from './trading-post-ui.mjs';\n");
  assert.throws(() => staticClosure(root, 'index.html', { publicFiles }), /app\.mjs loads trading-post-ui\.mjs statically/);
  writeFileSync(join(root, 'app.mjs'), 'export {};\n');
  writeFileSync(join(root, 'index.html'), '<!doctype html>\n<link rel="stylesheet" href="trading-post.css">\n<script type="module" src="app.mjs"></script>\n');
  assert.throws(() => staticClosure(root, 'index.html', { publicFiles }), /index\.html loads trading-post\.css statically/);
});
