/**
 * Automated technical SEO, GEO/AEO, link-graph, CSP, and factual-integrity
 * auditor for 萬象契 · Mythseal.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { INDEXNOW_KEY, INDEXNOW_KEY_FILE, SITE_ORIGIN, buildDataset } from './data.mjs';

function extractAll(text, regex) {
  return [...text.matchAll(regex)];
}

function normalizeRouteToFile(href, publicSet) {
  if (!href || href.startsWith('#') || href.startsWith('mailto:')) {
    return { external: true };
  }
  let target = href;
  if (href.startsWith('http://') || href.startsWith('https://')) {
    if (href.startsWith(SITE_ORIGIN)) {
      target = href.slice(SITE_ORIGIN.length) || '/';
    } else {
      return { external: true };
    }
  }
  const clean = target.split('#')[0].split('?')[0];
  if (!clean.startsWith('/')) return { external: false, valid: false, reason: `Non-root-relative internal link: ${href}` };
  if (clean === '/') return { external: false, valid: publicSet.has('index.html'), file: 'index.html' };
  const stripped = clean.slice(1);
  if (publicSet.has(stripped)) return { external: false, valid: true, file: stripped };
  if (stripped.endsWith('/') && publicSet.has(`${stripped}index.html`)) {
    return { external: false, valid: true, file: `${stripped}index.html` };
  }
  return { external: false, valid: false, reason: `Broken internal target: ${href}` };
}

export async function runSeoAudit(root) {
  root = resolve(root);
  const errors = [];
  const warnings = [];
  const data = buildDataset();

  const publicAssets = JSON.parse(await readFile(join(root, 'hosting/public-assets.json'), 'utf8'));
  const seoAssetsPath = join(root, 'hosting/seo-assets.json');
  if (!existsSync(seoAssetsPath)) {
    return { ok: false, errors: ['Missing hosting/seo-assets.json — run `npm run seo:build` first.'], warnings, summary: null };
  }
  const seoAssets = JSON.parse(await readFile(seoAssetsPath, 'utf8'));
  const allPublic = [...publicAssets, ...seoAssets];
  const publicSet = new Set(allPublic);

  if (publicSet.size !== allPublic.length) {
    errors.push('Duplicate path detected across hosting/public-assets.json and hosting/seo-assets.json.');
  }

  for (const rel of seoAssets) {
    if (!existsSync(join(root, rel))) {
      errors.push(`Allowlisted SEO file missing on disk: ${rel}`);
    }
  }

  const htmlFiles = ['index.html', ...seoAssets.filter((p) => p.endsWith('.html'))];
  const titles = new Map();
  const descriptions = new Map();
  const alternatesByUrl = new Map();
  const inboundCount = new Map(htmlFiles.map((f) => [f, 0]));
  inboundCount.set('index.html', 1);

  let jsonLdBlocks = 0;
  let checkedLinks = 0;

  for (const rel of htmlFiles) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      errors.push(`HTML file missing: ${rel}`);
      continue;
    }
    const html = await readFile(abs, 'utf8');
    const expectedPath = rel === 'index.html' ? '/' : `/${rel.replace(/index\.html$/, '')}`;
    const expectedCanonical = `${SITE_ORIGIN}${expectedPath}`;

    // Title
    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    if (!titleMatch) {
      errors.push(`${rel}: missing <title>`);
    } else {
      const title = titleMatch[1].trim();
      if (title.length < 10 || title.length > 85) {
        errors.push(`${rel}: <title> length out of bounds (${title.length}): ${title}`);
      }
      if (titles.has(title)) {
        errors.push(`${rel}: duplicate <title> also used by ${titles.get(title)}: ${title}`);
      } else {
        titles.set(title, rel);
      }
    }

    // Meta description
    const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/);
    if (!descMatch) {
      errors.push(`${rel}: missing <meta name="description">`);
    } else {
      const desc = descMatch[1].trim();
      if (desc.length < 40 || desc.length > 260) {
        errors.push(`${rel}: meta description length out of bounds (${desc.length})`);
      }
      if (descriptions.has(desc)) {
        errors.push(`${rel}: duplicate meta description also used by ${descriptions.get(desc)}`);
      } else {
        descriptions.set(desc, rel);
      }
    }

    // Canonical
    const canonMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/);
    if (!canonMatch || canonMatch[1] !== expectedCanonical) {
      errors.push(`${rel}: canonical mismatch (expected ${expectedCanonical}, got ${canonMatch?.[1] || 'none'})`);
    }

    // OG & Twitter
    for (const prop of ['og:title', 'og:description', 'og:url', 'og:image']) {
      if (!new RegExp(`<meta\\s+property="${prop}"\\s+content="[^"]+"`).test(html)) {
        errors.push(`${rel}: missing ${prop}`);
      }
    }
    if (!/<meta\s+name="twitter:card"\s+content="summary_large_image"/.test(html)) {
      errors.push(`${rel}: missing twitter:card summary_large_image`);
    }

    // H1 check (SEO pages require exactly 1 H1; index.html has 1 inside <noscript>)
    const h1Count = extractAll(html, /<h1[\s>]/g).length;
    if (h1Count !== 1) {
      errors.push(`${rel}: expected exactly 1 <h1>, found ${h1Count}`);
    }

    // Strict CSP compliance: no executable inline <script>
    const scriptTags = extractAll(html, /<script([^>]*)>([\s\S]*?)<\/script>/gi);
    for (const [, attrs, body] of scriptTags) {
      const isJsonLd = /type=["']application\/ld\+json["']/i.test(attrs);
      const hasSrc = /\bsrc=["'][^"']+["']/i.test(attrs);
      if (isJsonLd) {
        try {
          const parsed = JSON.parse(body);
          if (parsed['@context'] !== 'https://schema.org') {
            errors.push(`${rel}: JSON-LD missing @context https://schema.org`);
          }
          jsonLdBlocks += 1;
        } catch (err) {
          errors.push(`${rel}: invalid JSON-LD (${err.message})`);
        }
      } else if (!hasSrc && body.trim().length > 0) {
        errors.push(`${rel}: inline executable <script> violates CSP script-src 'self'`);
      } else if (hasSrc && rel !== 'index.html') {
        errors.push(`${rel}: SEO static page must stay zero-JS (found external script ${attrs.trim()})`);
      }
    }

    // Collect hreflang alternates
    const alts = extractAll(html, /<link\s+rel="alternate"\s+hreflang="([^"]+)"\s+href="([^"]+)"/g)
      .map(([, hreflang, href]) => ({ hreflang, href }));
    alternatesByUrl.set(expectedCanonical, alts);

    // Check internal links & images
    const linkMatches = [
      ...extractAll(html, /<a\s[^>]*href="([^"]+)"/g),
      ...extractAll(html, /<img\s[^>]*src="([^"]+)"/g),
      ...extractAll(html, /<link\s[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g),
    ];
    for (const [, target] of linkMatches) {
      // Allow relative stylesheet refs on index.html
      if (rel === 'index.html' && !target.startsWith('/') && !target.startsWith('http')) continue;
      const check = normalizeRouteToFile(target, publicSet);
      if (!check.external) {
        checkedLinks += 1;
        if (!check.valid) {
          errors.push(`${rel}: ${check.reason}`);
        } else if (check.file && inboundCount.has(check.file) && check.file !== rel) {
          inboundCount.set(check.file, inboundCount.get(check.file) + 1);
        }
      }
    }

    // Honesty guardrails: never claim live human PvP or active NFT minting
    if (/live\s+(?:multiplayer\s+)?pvp\s+now|mint\s+nfts?\s+today|play-to-earn\s+token/i.test(html)) {
      errors.push(`${rel}: honesty guardrail violation (claims unshipped PvP/NFT/P2E feature as live)`);
    }
  }

  // Verify hreflang reciprocity
  for (const [url, alts] of alternatesByUrl.entries()) {
    for (const alt of alts) {
      if (alt.hreflang === 'x-default') continue;
      const targetAlts = alternatesByUrl.get(alt.href);
      if (!targetAlts) {
        errors.push(`hreflang target does not exist: ${url} -> ${alt.href}`);
      } else if (!targetAlts.some((back) => back.href === url)) {
        errors.push(`hreflang non-reciprocal: ${url} links to ${alt.href} without return link`);
      }
    }
  }

  // Verify zero orphan HTML pages
  for (const [file, count] of inboundCount.entries()) {
    if (count === 0) {
      errors.push(`Orphan page with 0 internal inbound links: ${file}`);
    }
  }

  // Verify hosting/robots.txt (shipped as dist/robots.txt on web builds)
  const robotsPath = join(root, 'hosting/robots.txt');
  if (!existsSync(robotsPath)) {
    errors.push('Missing hosting/robots.txt');
  } else {
    const robots = await readFile(robotsPath, 'utf8');
    for (const agent of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'GPTBot', 'ClaudeBot', 'PerplexityBot']) {
      if (!robots.includes(`User-agent: ${agent}`)) errors.push(`hosting/robots.txt missing ${agent} rule`);
    }
    if (!robots.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`)) {
      errors.push('hosting/robots.txt missing canonical Sitemap directive');
    }
    if (!robots.includes('Disallow: /api/')) {
      errors.push('hosting/robots.txt must disallow /api/');
    }
  }

  // Verify sitemap.xml completeness
  const sitemapPath = join(root, 'sitemap.xml');
  if (!existsSync(sitemapPath)) {
    errors.push('Missing sitemap.xml');
  } else {
    const sitemap = await readFile(sitemapPath, 'utf8');
    const locs = extractAll(sitemap, /<loc>([^<]+)<\/loc>/g).map((m) => m[1]);
    const locSet = new Set(locs);
    if (locSet.size !== locs.length) errors.push('sitemap.xml contains duplicate <loc> entries');
    for (const rel of htmlFiles) {
      const expected = `${SITE_ORIGIN}${rel === 'index.html' ? '/' : `/${rel.replace(/index\.html$/, '')}`}`;
      if (!locSet.has(expected)) errors.push(`sitemap.xml missing canonical URL: ${expected}`);
    }
  }

  // Verify llms.txt & llms-full.txt & catalog.json factual sync with engine.mjs
  for (const file of ['llms.txt', 'llms-full.txt', 'catalog.json']) {
    if (!existsSync(join(root, file))) {
      errors.push(`Missing agent discovery artifact: ${file}`);
    }
  }
  if (existsSync(join(root, 'catalog.json'))) {
    const catalog = JSON.parse(await readFile(join(root, 'catalog.json'), 'utf8'));
    if (catalog.cards?.length !== data.stats.totalCards) {
      errors.push(`catalog.json card count mismatch (${catalog.cards?.length} vs ${data.stats.totalCards})`);
    }
    if (catalog.factions?.length !== data.stats.factionsCount) {
      errors.push(`catalog.json faction count mismatch (${catalog.factions?.length} vs ${data.stats.factionsCount})`);
    }
    if (catalog.stats?.totalEncounters !== data.stats.totalEncounters) {
      errors.push(`catalog.json encounters mismatch (${catalog.stats?.totalEncounters} vs ${data.stats.totalEncounters})`);
    }
    if (catalog.status?.fairPlayGuarantees?.walletRequired !== false) {
      errors.push('catalog.json must explicitly declare walletRequired: false');
    }
  }
  if (existsSync(join(root, 'llms.txt'))) {
    const llms = await readFile(join(root, 'llms.txt'), 'utf8');
    if (!llms.includes(`${data.stats.totalCards} character cards`)) {
      errors.push('llms.txt card count drifted from engine.mjs');
    }
    if (!llms.includes('Urban Rivals') || !llms.includes('神魔令')) {
      errors.push('llms.txt missing key category anchors (Urban Rivals / 神魔令)');
    }
  }

  // Verify IndexNow public key verification file
  const indexNowPath = join(root, INDEXNOW_KEY_FILE);
  if (!existsSync(indexNowPath)) {
    errors.push(`Missing IndexNow key file: ${INDEXNOW_KEY_FILE}`);
  } else {
    const keyBody = (await readFile(indexNowPath, 'utf8')).trim();
    if (keyBody !== INDEXNOW_KEY) {
      errors.push(`${INDEXNOW_KEY_FILE} contents do not match INDEXNOW_KEY`);
    }
  }

  // Verify OG image exists and is PNG 1200x630
  const ogPath = join(root, 'social/og-mythseal.png');
  if (!existsSync(ogPath)) {
    errors.push('Missing social/og-mythseal.png');
  } else {
    const og = await readFile(ogPath);
    if (og.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      errors.push('social/og-mythseal.png is not a valid PNG');
    } else {
      const width = og.readUInt32BE(16);
      const height = og.readUInt32BE(20);
      if (width !== 1200 || height !== 630) {
        errors.push(`social/og-mythseal.png dimensions ${width}x${height} != 1200x630`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      htmlPages: htmlFiles.length,
      seoAssets: seoAssets.length,
      jsonLdBlocks,
      checkedLinks,
      cardsCovered: data.stats.totalCards,
      factionsCovered: data.stats.factionsCount,
      worldsCovered: data.worlds.length,
    },
  };
}
