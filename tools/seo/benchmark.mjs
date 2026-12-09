/**
 * Google SEO & AI Agent Recommendation Readiness + Live-Surface Benchmark.
 * Separates verified local build readiness from optional live HTTP observations;
 * never fabricates external SERP or LLM rankings.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { SITE_ORIGIN } from './data.mjs';

const LIVE_PROBES = [
  '/',
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/llms-full.txt',
  '/catalog.json',
  '/en/',
  '/en/urban-rivals-alternative/',
  '/shenmoling/',
  '/guide/',
  '/cards/',
  '/social/og-mythseal.png',
];

export async function runSeoBenchmark(root, { live = false, save = false } = {}) {
  root = resolve(root);
  const prompts = JSON.parse(await readFile(join(root, 'tools/seo/prompts.json'), 'utf8'));
  const llms = existsSync(join(root, 'llms.txt')) ? await readFile(join(root, 'llms.txt'), 'utf8') : '';
  const llmsFull = existsSync(join(root, 'llms-full.txt')) ? await readFile(join(root, 'llms-full.txt'), 'utf8') : '';
  const catalogRaw = existsSync(join(root, 'catalog.json')) ? await readFile(join(root, 'catalog.json'), 'utf8') : '';
  const sitemap = existsSync(join(root, 'sitemap.xml')) ? await readFile(join(root, 'sitemap.xml'), 'utf8') : '';

  const bucketReports = [];
  for (const bucket of prompts.buckets) {
    const targetFile = bucket.targetPath === '/'
      ? 'index.html'
      : `${bucket.targetPath.replace(/^\//, '')}index.html`;
    const absTarget = join(root, targetFile);
    const hasPage = existsSync(absTarget);
    const pageHtml = hasPage ? await readFile(absTarget, 'utf8') : '';
    const canonicalUrl = `${SITE_ORIGIN}${bucket.targetPath}`;

    const checks = {
      targetPageExists: hasPage,
      inSitemap: sitemap.includes(`<loc>${canonicalUrl}</loc>`),
      inLlmsTxt: llms.includes(canonicalUrl) || llmsFull.includes(canonicalUrl),
      hasJsonLd: /application\/ld\+json/.test(pageHtml),
      hasFaqOrListSchema: /"FAQPage"|"ItemList"|"CollectionPage"/.test(pageHtml),
      hasPlayCta: /href="\/"/.test(pageHtml),
      catalogPresent: catalogRaw.length > 1000,
    };
    const passed = Object.values(checks).filter(Boolean).length;
    const total = Object.keys(checks).length;

    bucketReports.push({
      id: bucket.id,
      label: bucket.label,
      targetPath: bucket.targetPath,
      queryCount: bucket.queries.length,
      sampleQueries: bucket.queries,
      readinessScore: Math.round((passed / total) * 100),
      checks,
    });
  }

  const overallReadiness = Math.round(
    bucketReports.reduce((sum, b) => sum + b.readinessScore, 0) / Math.max(1, bucketReports.length),
  );

  let liveObservation = null;
  if (live) {
    const results = [];
    for (const path of LIVE_PROBES) {
      const url = `${SITE_ORIGIN}${path}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
        const contentType = res.headers.get('content-type') || '';
        const text = contentType.includes('text') || contentType.includes('json') || contentType.includes('xml')
          ? await res.text()
          : '';
        results.push({
          path,
          status: res.status,
          contentType: contentType.split(';')[0].trim(),
          hasJsonLd: path.endsWith('/') ? /application\/ld\+json/.test(text) : null,
          hasNoscript: path === '/' ? /<noscript>/.test(text) : null,
          hasSitemapDirective: path === '/robots.txt' ? text.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`) : null,
        });
      } catch (err) {
        results.push({ path, status: 'FETCH_ERROR', error: err.message });
      }
    }
    const deployedSeoCount = results.filter((r) => {
      if (r.path === '/') return false;
      if (r.path === '/robots.txt') return r.status === 200 && r.hasSitemapDirective === true;
      return r.status === 200;
    }).length;
    liveObservation = {
      checkedAt: new Date().toISOString(),
      origin: SITE_ORIGIN,
      seoEndpointsLive: deployedSeoCount,
      seoEndpointsExpected: LIVE_PROBES.length - 1,
      probes: results,
    };
  }

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scopeNote: 'Local readiness measures on-site crawlability, structured data, and agent-feed completeness in this workspace. External Google SERP rankings and live LLM citation share require deployment + off-site citations + periodic manual/GSC tracking.',
    totalTrackedPrompts: prompts.buckets.reduce((sum, b) => sum + b.queries.length, 0),
    overallLocalReadiness: overallReadiness,
    buckets: bucketReports,
    liveObservation,
  };

  if (save) {
    const outDir = join(root, '.runtime/seo');
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, 'benchmark-latest.json'), `${JSON.stringify(report, null, 2)}\n`);
  }

  return report;
}
