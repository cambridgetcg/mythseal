/**
 * First-screen transfer budget auditor (CONTENT-RELEASE-PIPELINE.md §3, RELEASE-NEXT.md §9–§10).
 * Pure Node (built-in node:zlib); measures raw, gzip-6, and brotli-11 text payload from
 * index.html's static closure plus first-screen images for current PNG vs Scenario A WebP.
 */
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_FILES, localReferences } from './build.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const FIRST_SCREEN_BUDGET_BYTES = 1_572_864; // 1.5 MiB

function staticClosure(root, entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const current = queue.shift();
    if (seen.has(current)) continue;
    seen.add(current);
    if (!/\.(?:html|mjs|css)$/.test(current)) continue;
    const text = readFileSync(resolve(root, current), 'utf8');
    for (const ref of localReferences(current, text)) {
      if (PUBLIC_FILES.includes(ref) && !seen.has(ref)) queue.push(ref);
    }
  }
  return [...seen].sort();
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

function scenarioSummary(label, text, images) {
  const brotliTotal = text.brotli + images.totalBytes;
  const gzipTotal = text.gzip + images.totalBytes;
  return {
    label,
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

export function measurePayloadBudget({ root = ROOT } = {}) {
  const reached = staticClosure(root, 'index.html');
  const textPaths = reached.filter(p => /\.(?:html|mjs|css|svg)$/.test(p));
  const text = measureTextFiles(root, textPaths);
  const reachedImages = reached.filter(p => /\.(?:png|webp|avif|jpe?g)$/.test(p));

  const liveFirstVisit = scenarioSummary(
    'Live Scenario B WebP first visit (portraits + 1280w world-map)',
    text,
    measureImages(root, reachedImages.length ? reachedImages : [
      'assets/derived/native/portraits.webp',
      'assets/derived/display/world-map.webp',
    ]),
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

  return {
    budgetBytes: FIRST_SCREEN_BUDGET_BYTES,
    text,
    liveImages: reachedImages,
    scenarios: {
      liveFirstVisit,
      liveReturning,
      scenarioAFirstVisit,
      rawPngBaseline,
      // Backwards-compatible aliases
      currentPng: rawPngBaseline,
      derivedFirstVisit: liveFirstVisit,
      derivedReturning: liveReturning,
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const report = measurePayloadBudget({ root: ROOT });
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const t = report.text;
    console.log(`Mythseal First-Screen Payload Budget (cap: 1.50 MiB = ${report.budgetBytes.toLocaleString()} B)`);
    console.log(`App shell text (${t.count} files): raw ${(t.raw / 1024).toFixed(1)} KiB | gzip-6 ${(t.gzip / 1024).toFixed(1)} KiB | brotli-11 ${(t.brotli / 1024).toFixed(1)} KiB`);
    console.log(`Live first-screen images (${report.liveImages.length}): ${report.liveImages.join(', ')}\n`);
    for (const key of ['liveFirstVisit', 'liveReturning', 'scenarioAFirstVisit', 'rawPngBaseline']) {
      const s = report.scenarios[key];
      const status = s.missingImages.length
        ? 'MISSING'
        : s.withinBudgetGzip
          ? 'PASS'
          : 'OVER';
      console.log(`[${status.padEnd(4)}] ${s.label}`);
      console.log(`       images: ${(s.imageBytes / 1024).toFixed(1)} KiB | total: ${s.brotliMiB} MiB (br) – ${s.gzipMiB} MiB (gz) | headroom (gz): ${(s.headroomGzipBytes / 1024).toFixed(1)} KiB`);
    }
  }
  if ((args.includes('--check') || args.includes('--check-derived')) && !report.scenarios.liveFirstVisit.withinBudgetGzip) {
    process.exit(1);
  }
}
