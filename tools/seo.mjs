/**
 * Mythseal SEO & Agent Recommendation Engine CLI.
 * Usage:
 *   node tools/seo.mjs build        Generate all static SEO/GEO pages, XML/TXT/JSON feeds & sync hosting/seo-assets.json
 *   node tools/seo.mjs audit        Audit all SEO/GEO artifacts for schema, link, CSP, and engine-fact integrity
 *   node tools/seo.mjs benchmark    Measure on-site readiness across 32 target search & agent prompts (--live, --save)
 *   node tools/seo.mjs all          Run build + audit + benchmark
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OG_IMAGE_PATH, buildDataset } from './seo/data.mjs';
import { generateAllSeoFiles } from './seo/generators.mjs';
import { runSeoAudit } from './seo/audit.mjs';
import { runSeoBenchmark } from './seo/benchmark.mjs';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));

export async function buildSeo(root = ROOT, { lastmod = '2026-12-09' } = {}) {
  root = resolve(root);
  const data = buildDataset();
  const { files, htmlPages, robotsTxt } = generateAllSeoFiles(data, { lastmod });

  for (const [relPath, content] of files.entries()) {
    const absPath = join(root, relPath);
    await mkdir(dirname(absPath), { recursive: true });
    await writeFile(absPath, content, 'utf8');
  }

  const seoManifest = [
    'seo.css',
    OG_IMAGE_PATH,
    ...[...files.keys()],
  ].sort();

  await mkdir(join(root, 'hosting'), { recursive: true });
  await writeFile(join(root, 'hosting/robots.txt'), robotsTxt, 'utf8');
  await writeFile(
    join(root, 'hosting/seo-assets.json'),
    `${JSON.stringify(seoManifest, null, 2)}\n`,
    'utf8',
  );

  return {
    htmlPages: htmlPages.length,
    totalFiles: seoManifest.length,
    manifest: seoManifest,
    stats: data.stats,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const command = args.find((a) => !a.startsWith('--')) || 'all';
  const flags = new Set(args.filter((a) => a.startsWith('--')));

  if (!['build', 'audit', 'benchmark', 'all'].includes(command)) {
    console.error('Usage: node tools/seo.mjs [build|audit|benchmark|all] [--live] [--save] [--json]');
    process.exitCode = 1;
    return;
  }

  if (command === 'build' || command === 'all') {
    const built = await buildSeo(ROOT);
    console.log(
      `SEO build complete: ${built.htmlPages} HTML pages, ${built.totalFiles} allowlisted SEO assets (${built.stats.totalCards} cards, ${built.stats.factionsCount} factions, ${built.stats.totalEncounters} encounters).`,
    );
  }

  if (command === 'audit' || command === 'all') {
    const audit = await runSeoAudit(ROOT);
    if (!audit.ok) {
      console.error(`SEO audit FAILED (${audit.errors.length} errors):`);
      for (const err of audit.errors) console.error(`  - ${err}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `SEO audit PASSED: ${audit.summary.htmlPages} HTML pages, ${audit.summary.jsonLdBlocks} JSON-LD blocks, ${audit.summary.checkedLinks} internal links verified, 0 errors.`,
    );
  }

  if (command === 'benchmark' || command === 'all') {
    const report = await runSeoBenchmark(ROOT, {
      live: flags.has('--live'),
      save: flags.has('--save'),
    });
    if (flags.has('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`SEO & Agent Recommendation Readiness: ${report.overallLocalReadiness}% across ${report.totalTrackedPrompts} tracked queries (${report.buckets.length} intent buckets).`);
      for (const b of report.buckets) {
        console.log(`  - [${String(b.readinessScore).padStart(3)}%] ${b.label} (${b.targetPath}, ${b.queryCount} queries)`);
      }
      if (report.liveObservation) {
        console.log(`Live ${report.liveObservation.origin}: ${report.liveObservation.seoEndpointsLive}/${report.liveObservation.seoEndpointsExpected} SEO endpoints currently live.`);
        for (const p of report.liveObservation.probes) {
          console.log(`    ${p.status} ${p.path}${p.hasJsonLd === true ? ' [JSON-LD]' : ''}${p.hasNoscript === true ? ' [noscript]' : ''}`);
        }
      }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
