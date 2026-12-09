// robots.txt on mythseal.com: welcomes search & AI retrieval crawlers,
// protects /api/ and /release.json, and declares the canonical sitemap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { PUBLIC_FILES } from '../tools/build.mjs';

test('hosting/robots.txt welcomes search and AI retrieval crawlers with canonical sitemap', () => {
  const robots = readFileSync(new URL('../hosting/robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /^User-agent: \*\nAllow: \/\nDisallow: \/api\/\n/m);
  for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'GPTBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot']) {
    assert.ok(robots.includes(`User-agent: ${bot}`), `Missing ${bot}`);
  }
  assert.ok(robots.includes('Sitemap: https://mythseal.com/sitemap.xml'));
});

test('robots.txt is a hosting file, like _headers, not a game asset', () => {
  assert.ok(!PUBLIC_FILES.includes('robots.txt'));
});
