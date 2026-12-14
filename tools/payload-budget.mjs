/**
 * First-screen transfer budget auditor (CONTENT-RELEASE-PIPELINE.md §3, RELEASE-NEXT.md §9–§10).
 * Pure Node (built-in node:zlib); measures raw, gzip-6, and brotli-11 text payload from
 * index.html's static closure plus first-screen images for current PNG vs Scenario A WebP.
 *
 * What fails and what only alerts (the owner's Decision 14 (b), 2026-12-09, in
 * docs/GAME-DESIGN-V070.md §12): the 1.5 MiB gzip cap gates the first-visit scenario only;
 * `--check` exits 1 only when that fails. First-visit headroom under 120 KiB and a
 * returning-player first screen over the cap are alerts: they are printed and listed in
 * `report.alerts`, and never change the exit code.
 */
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_FILES, localReferences } from './build.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const FIRST_SCREEN_BUDGET_BYTES = 1_572_864; // 1.5 MiB
export const FIRST_SCREEN_ALERT_HEADROOM_BYTES = 122_880; // 120 KiB (STUDIO-GOVERNANCE §4.1 #5)
export const GATED_SCENARIO = 'liveFirstVisit';
export const ALERT_ONLY_SCENARIOS = Object.freeze(['liveReturning']);
/** Screens loaded only on demand, by import() or by a stylesheet link the screen adds itself: the
 * closure does not descend into them, so they never count toward the first visit. A static
 * reference to one (an import statement, an HTML src/href, a CSS @import or url()) is an error,
 * so an eager load cannot hide behind this list. report.lazy measures them, for information. */
export const LAZY_ENTRIES = Object.freeze(['trading-post-ui.mjs', 'trading-post.css']);
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

/** Files reached from `entry` the way a first visit loads them. Dynamic imports are followed (a
 * lazy screen is listed in LAZY_ENTRIES instead), except into a lazy entry. */
export function staticClosure(root, entry, { publicFiles = PUBLIC_FILES, lazyEntries = LAZY_ENTRIES } = {}) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const current = queue.shift();
    if (seen.has(current)) continue;
    seen.add(current);
    if (!/\.(?:html|mjs|css)$/.test(current)) continue;
    const text = readFileSync(resolve(root, current), 'utf8');
    const eager = new Set(localReferences(current, current.endsWith('.mjs') ? text.replace(DYNAMIC_IMPORT_RE, '') : text));
    for (const ref of localReferences(current, text)) {
      if (lazyEntries.includes(ref)) {
        if (eager.has(ref)) {
          throw new Error(`${current} loads ${ref} statically, but ${ref} is a lazy entry (LAZY_ENTRIES): load it with import() or drop it from the list`);
        }
        continue;
      }
      if (publicFiles.includes(ref) && !seen.has(ref)) queue.push(ref);
    }
  }
  return [...seen].sort();
}

/** The lazy screens' own files: their closures, minus everything the first visit already loads. */
function lazyClosure(root, firstVisit, { publicFiles = PUBLIC_FILES, lazyEntries = LAZY_ENTRIES } = {}) {
  const loaded = new Set(firstVisit);
  const files = new Set();
  for (const entry of lazyEntries) {
    if (!publicFiles.includes(entry)) continue;
    for (const path of staticClosure(root, entry, { publicFiles, lazyEntries: lazyEntries.filter(other => other !== entry) })) {
      if (!loaded.has(path)) files.add(path);
    }
  }
  return [...files].sort();
}

function measureTextFiles(root, paths) {
  let raw = 0, gzip = 0, brotli = 0;
  for (const rel of paths) {
    const buf = readFileSync(resolve(root, rel));
    raw += buf.length;
    gzip += gzipSync(buf, { level: 6 }).length;
    brotli += brotliCompressSync(buf, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
    }).length;
  }
  return { count: paths.length, raw, gzip, brotli };
}

function measureImages(root, paths) {
  const files = paths.map(rel => {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) return { path: rel, missing: true, bytes: 0 };
    return { path: rel, missing: false, bytes: readFileSync(abs).length };
  });
  return {
    files,
    missing: files.filter(f => f.missing).map(f => f.path),
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
  };
}

function scenarioSummary(label, text, images, role = 'reference') {
  const brotliTotal = text.brotli + images.totalBytes;
  const gzipTotal = text.gzip + images.totalBytes;
  return {
    label,
    role, // 'gate' fails --check, 'alert' only alerts, 'reference' is informational
    imageCount: images.files.length,
    missingImages: images.missing,
    imageBytes: images.totalBytes,
    rawTotal: text.raw + images.totalBytes,
    brotliTotal,
    gzipTotal,
    brotliMiB: Number((brotliTotal / 1_048_576).toFixed(2)),
    gzipMiB: Number((gzipTotal / 1_048_576).toFixed(2)),
    budgetBytes: FIRST_SCREEN_BUDGET_BYTES,
    withinBudgetGzip: images.missing.length === 0 && gzipTotal <= FIRST_SCREEN_BUDGET_BYTES,
    withinBudgetBrotli: images.missing.length === 0 && brotliTotal <= FIRST_SCREEN_BUDGET_BYTES,
    headroomGzipBytes: FIRST_SCREEN_BUDGET_BYTES - gzipTotal,
    headroomBrotliBytes: FIRST_SCREEN_BUDGET_BYTES - brotliTotal,
  };
}

const bytes = n => `${n.toLocaleString('en-GB')} B (${(n / 1024).toFixed(1)} KiB)`;

/** Alerts for a set of scenario summaries. Alerts never fail a check; only GATED_SCENARIO does. */
export function budgetAlerts(scenarios, { alertHeadroomBytes = FIRST_SCREEN_ALERT_HEADROOM_BYTES } = {}) {
  const alerts = [];
  const first = scenarios?.[GATED_SCENARIO];
  if (first && !first.missingImages.length && first.withinBudgetGzip && first.headroomGzipBytes < alertHeadroomBytes) {
    alerts.push({
      scenario: GATED_SCENARIO,
      kind: 'low-headroom',
      headroomGzipBytes: first.headroomGzipBytes,
      message: `ALERT (STUDIO-GOVERNANCE §4.1 #5): first-screen gzip headroom is ${first.headroomGzipBytes} bytes, under the ${alertHeadroomBytes / 1024} KiB alert line; tell orchard-ios.`,
    });
  }
  for (const key of ALERT_ONLY_SCENARIOS) {
    const s = scenarios?.[key];
    if (!s) continue;
    if (s.missingImages.length) {
      alerts.push({
        scenario: key,
        kind: 'missing-images',
        missingImages: [...s.missingImages],
        message: `ALERT (Decision 14 (b)): the returning-player first screen could not be measured; missing ${s.missingImages.join(', ')}.`,
      });
    } else if (!s.withinBudgetGzip) {
      const overGzipBytes = -s.headroomGzipBytes;
      const overBrotliBytes = Math.max(0, -s.headroomBrotliBytes);
      alerts.push({
        scenario: key,
        kind: 'over-budget',
        overGzipBytes,
        overBrotliBytes,
        message: `ALERT (Decision 14 (b)): the returning-player first screen is over the 1.5 MiB budget by ${bytes(overGzipBytes)} at gzip-6 and ${overBrotliBytes ? `by ${bytes(overBrotliBytes)}` : 'within it'} at brotli-11. Alert only: the budget gates first visits.`,
      });
    }
  }
  return alerts;
}

/** Human-readable report, as printed by `npm run assets:budget`. */
export function formatPayloadReport(report) {
  const t = report.text;
  const lines = [
    `Mythseal First-Screen Payload Budget (cap: 1.50 MiB = ${report.budgetBytes.toLocaleString()} B)`,
    `App shell text (${t.count} files): raw ${(t.raw / 1024).toFixed(1)} KiB | gzip-6 ${(t.gzip / 1024).toFixed(1)} KiB | brotli-11 ${(t.brotli / 1024).toFixed(1)} KiB`,
    `Live first-screen images (${report.liveImages.length}): ${report.liveImages.join(', ')}\n`,
  ];
  for (const key of ['liveFirstVisit', 'liveReturning', 'scenarioAFirstVisit', 'rawPngBaseline']) {
    const s = report.scenarios[key];
    const status = s.missingImages.length
      ? 'MISSING'
      : s.withinBudgetGzip
        ? 'PASS'
        : s.role === 'alert' ? 'ALERT' : 'OVER';
    const role = s.role === 'gate' ? ' (gate)' : s.role === 'alert' ? ' (alert only)' : '';
    lines.push(`[${status.padEnd(4)}] ${s.label}${role}`);
    lines.push(`       images: ${(s.imageBytes / 1024).toFixed(1)} KiB | total: ${s.brotliMiB} MiB (br) – ${s.gzipMiB} MiB (gz) | headroom (gz): ${(s.headroomGzipBytes / 1024).toFixed(1)} KiB`);
  }
  if (report.lazy?.files?.length) {
    lines.push('', `Lazy screens, not in the first visit (${report.lazy.files.length} files): gzip-6 ${(report.lazy.gzip / 1024).toFixed(1)} KiB | brotli-11 ${(report.lazy.brotli / 1024).toFixed(1)} KiB (${report.lazy.files.join(', ')})`);
  }
  lines.push('', `Gate (first visit, gzip-6): ${report.gate.passed ? 'PASS' : 'FAIL'}`);
  lines.push(...(report.alerts.length ? report.alerts.map(a => a.message) : ['No alerts.']));
  return lines.join('\n');
}

export function measurePayloadBudget({ root = ROOT } = {}) {
  const reached = staticClosure(root, 'index.html');
  const textPaths = reached.filter(p => /\.(?:html|mjs|css|svg)$/.test(p));
  const text = measureTextFiles(root, textPaths);
  const lazyFiles = lazyClosure(root, reached);
  const lazyText = measureTextFiles(root, lazyFiles.filter(p => /\.(?:html|mjs|css|svg)$/.test(p)));
  const reachedImages = reached.filter(p => /\.(?:png|webp|avif|jpe?g)$/.test(p));

  const liveFirstVisit = scenarioSummary(
    'Live Scenario B WebP first visit (reached first-screen images)',
    text,
    measureImages(root, reachedImages.length ? reachedImages : [
      'assets/derived/native/portraits.webp',
      'assets/derived/display/world-map.webp',
    ]),
    'gate',
  );
  const liveReturning = scenarioSummary(
    'Live Scenario B WebP returning player (+ classics welcome card)',
    text,
    measureImages(root, [
      ...(reachedImages.length ? reachedImages : [
        'assets/derived/native/portraits.webp',
        'assets/derived/display/world-map.webp',
      ]),
      'assets/derived/native/classics.webp',
    ]),
    'alert',
  );
  const scenarioAFirstVisit = scenarioSummary(
    'Scenario A native WebP first visit (default deck)',
    text,
    measureImages(root, ['assets/derived/native/portraits.webp', 'assets/derived/native/world-map.webp']),
  );
  const rawPngBaseline = scenarioSummary(
    'Historical raw PNG baseline (originals, not shipped)',
    text,
    measureImages(root, ['assets/portraits.png', 'assets/world-map.png']),
  );

  const scenarios = {
    liveFirstVisit,
    liveReturning,
    scenarioAFirstVisit,
    rawPngBaseline,
    // Backwards-compatible aliases
    currentPng: rawPngBaseline,
    derivedFirstVisit: liveFirstVisit,
    derivedReturning: liveReturning,
  };
  return {
    budgetBytes: FIRST_SCREEN_BUDGET_BYTES,
    alertHeadroomBytes: FIRST_SCREEN_ALERT_HEADROOM_BYTES,
    text,
    liveImages: reachedImages,
    // Information only: loaded when a player opens the screen, never on the first visit.
    lazy: { entries: [...LAZY_ENTRIES], files: lazyFiles, raw: lazyText.raw, gzip: lazyText.gzip, brotli: lazyText.brotli },
    gate: { scenario: GATED_SCENARIO, passed: liveFirstVisit.withinBudgetGzip },
    alerts: budgetAlerts(scenarios),
    scenarios,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const report = measurePayloadBudget({ root: ROOT });
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatPayloadReport(report));
  }
  // Only the gated first-visit scenario can fail a check; alerts never change the exit code.
  if ((args.includes('--check') || args.includes('--check-derived')) && !report.gate.passed) {
    process.exit(1);
  }
}
