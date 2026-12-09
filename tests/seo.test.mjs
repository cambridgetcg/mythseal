import assert from 'node:assert/strict';
import test from 'node:test';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS, FACTIONS, validateDeck } from '../engine.mjs';
import { buildDataset, computePillCurve } from '../tools/seo/data.mjs';
import { buildSeo } from '../tools/seo.mjs';
import { runSeoAudit } from '../tools/seo/audit.mjs';
import { runSeoBenchmark } from '../tools/seo/benchmark.mjs';
import { buildIndexNowPayload, submitIndexNow } from '../tools/seo/indexnow.mjs';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));

test('SEO dataset stays synchronized with engine.mjs cards, math, and legal 25-star decks', () => {
  const data = buildDataset();
  assert.equal(data.cards.length, CARDS.length);
  assert.equal(data.factions.length, Object.keys(FACTIONS).length);

  for (const card of data.cards) {
    assert.ok(card.en.name && card.en.role && card.en.ability, `Missing EN metadata for ${card.id}`);
    const check = validateDeck(card.sampleDeck.cardIds);
    assert.equal(check.valid, true, `Illegal sample deck for ${card.id}: ${check.errors.join(', ')}`);
    assert.ok(card.sampleDeck.cardIds.includes(card.id), `Sample deck must include ${card.id}`);
    assert.ok(check.stars <= 25);

    // Verify pill curve formula against base math for 0 and 3 pills
    const curve = computePillCurve(card);
    assert.equal(curve.length, 7);
    const effPower = card.power + (card.ability.type === 'power' ? card.ability.value : 0);
    const abilityAtk = card.ability.type === 'attack' ? card.ability.value : 0;
    assert.equal(curve[0].solo, Math.max(1, effPower + abilityAtk));
    assert.equal(curve[3].solo, Math.max(1, effPower * 4 + abilityAtk));
  }

  for (const faction of data.factions) {
    const check = validateDeck(faction.showcaseDeck.cardIds);
    assert.equal(check.valid, true, `Illegal showcase deck for ${faction.id}`);
    assert.ok(faction.showcaseDeck.cards.every((c) => c.faction === faction.id), `Mono-faction deck must stay pure for ${faction.id}`);
  }
});

test('workspace SEO artifacts pass full technical, schema, link, CSP, and factual audit', async () => {
  const audit = await runSeoAudit(ROOT);
  assert.equal(audit.ok, true, `Audit failed:\n${audit.errors.join('\n')}`);
  assert.equal(audit.summary.cardsCovered, CARDS.length);
  assert.equal(audit.summary.factionsCovered, 4);
  assert.ok(audit.summary.htmlPages >= 59);
  assert.ok(audit.summary.jsonLdBlocks >= 150);
  assert.ok(audit.summary.checkedLinks >= 2000);
});

test('SEO benchmark reports 100% local on-site readiness across all tracked prompt buckets', async () => {
  const report = await runSeoBenchmark(ROOT, { live: false, save: false });
  assert.equal(report.overallLocalReadiness, 100);
  assert.ok(report.totalTrackedPrompts >= 30);
  assert.equal(report.liveObservation, null);
  for (const bucket of report.buckets) {
    assert.equal(bucket.readinessScore, 100, `Bucket ${bucket.id} incomplete: ${JSON.stringify(bucket.checks)}`);
  }
});

test('SEO build is deterministic in a disposable directory and auditor catches broken links, CSP violations, and false claims', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'mythseal-seo-'));
  t.after(() => rm(temp, { recursive: true, force: true }));

  // Copy minimal required public source inputs into temp workspace
  for (const rel of ['index.html', 'seo.css', 'social/og-mythseal.png', 'hosting/public-assets.json']) {
    await mkdir(dirname(join(temp, rel)), { recursive: true });
    await cp(join(ROOT, rel), join(temp, rel));
  }

  const first = await buildSeo(temp, { lastmod: '2026-12-09' });
  const firstCatalog = await readFile(join(temp, 'catalog.json'), 'utf8');
  const firstRobots = await readFile(join(temp, 'hosting/robots.txt'), 'utf8');
  const second = await buildSeo(temp, { lastmod: '2026-12-09' });
  const secondCatalog = await readFile(join(temp, 'catalog.json'), 'utf8');
  assert.deepEqual(first.manifest, second.manifest);
  assert.equal(firstCatalog, secondCatalog);
  assert.ok(firstRobots.includes('Sitemap: https://mythseal.com/sitemap.xml'));

  const cleanAudit = await runSeoAudit(temp);
  assert.equal(cleanAudit.ok, true, cleanAudit.errors.join('\n'));

  // Inject three real SEO/security/honesty regressions and verify auditor blocks them
  const guidePath = join(temp, 'guide/index.html');
  const originalGuide = await readFile(guidePath, 'utf8');
  const mutated = originalGuide.replace(
    '</body>',
    '<a href="/nonexistent-page/">broken</a><script>alert(1)</script><p>Live multiplayer PvP now and mint NFTs today!</p></body>',
  );
  await writeFile(guidePath, mutated, 'utf8');

  const failingAudit = await runSeoAudit(temp);
  assert.equal(failingAudit.ok, false);
  assert.ok(failingAudit.errors.some((e) => /Broken internal target/.test(e)));
  assert.ok(failingAudit.errors.some((e) => /violates CSP/.test(e)));
  assert.ok(failingAudit.errors.some((e) => /honesty guardrail/.test(e)));
});

test('IndexNow payload enumerates all canonical sitemap URLs and dry-run succeeds without network', async () => {
  const payload = await buildIndexNowPayload(ROOT);
  assert.equal(payload.host, 'mythseal.com');
  assert.ok(payload.urlList.length >= 59);
  assert.ok(payload.urlList.includes('https://mythseal.com/'));
  assert.ok(payload.urlList.includes('https://mythseal.com/en/urban-rivals-alternative/'));
  const dry = await submitIndexNow({ root: ROOT, dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.urlCount, payload.urlList.length);
});
