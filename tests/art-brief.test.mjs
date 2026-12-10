import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  ART_DIRECTION,
  SAFE_ZONES,
  TREATMENT_RECIPES,
  atlasCellRect,
  buildCardArtBrief,
  resolveOwnReference,
  sha256Buffer,
  sha256Text,
} from '../tools/art-brief.mjs';

const ROOT = new URL('../', import.meta.url);

test('atlasCellRect tiles 1254x1254 4x3 grids cleanly without losing edge pixels', () => {
  const widths = [0, 1, 2, 3].map(index => atlasCellRect({ width: 1254, height: 1254, columns: 4, rows: 3, index }));
  assert.equal(widths[0].x, 0);
  assert.equal(widths.reduce((sum, r) => sum + r.width, 0), 1254);
  assert.equal(widths[3].x + widths[3].width, 1254);
  const rows = [0, 4, 8].map(index => atlasCellRect({ width: 1254, height: 1254, columns: 4, rows: 3, index }));
  assert.equal(rows.reduce((sum, r) => sum + r.height, 0), 1254);
  assert.throws(() => atlasCellRect({ width: 1254, height: 1254, columns: 4, rows: 3, index: 12 }));
});

test('resolveOwnReference enforces the committed assets/ own-art policy', () => {
  const ref = resolveOwnReference('assets/portraits.png');
  assert.equal(ref.path, 'assets/portraits.png');
  assert.match(ref.sha256, /^[0-9a-f]{64}$/);
  assert(ref.bytes > 0);
  assert.throws(() => resolveOwnReference('https://example.com/char.png'), /forbids external/);
  assert.throws(() => resolveOwnReference('/etc/passwd'), /forbids external/);
  assert.throws(() => resolveOwnReference('assets/../package.json'), /must reside under assets/);
  assert.throws(() => resolveOwnReference('docs/ART.md'), /must reside under assets/);
  assert.throws(() => resolveOwnReference('assets/does-not-exist.png'), /not found/);
});

test('buildCardArtBrief produces deterministic prompts with safe zones, treatment craft, and own-art SHA-256', () => {
  const crop = atlasCellRect({ width: 1254, height: 1254, columns: 4, rows: 3, index: 0 });
  const brief = buildCardArtBrief({
    cardId: 'qingxiao',
    treatment: 'aa',
    sceneTitle: '劍問晴空',
    subjectBrief: 'Dignified celestial sword master holding jade-hilted sword.',
    sceneBrief: 'Standing upon misty cloud precipice above distant sunlit mountain terraces.',
    references: [{ path: 'assets/portraits.png', crop }],
  });
  assert.equal(brief.cardId, 'qingxiao');
  assert.equal(brief.faction, 'yun');
  assert.equal(brief.treatmentCode, 'AA');
  assert.equal(brief.promptSha256, sha256Text(brief.prompt));
  assert(brief.prompt.includes(ART_DIRECTION.foundation));
  assert(brief.prompt.includes(SAFE_ZONES.topBar));
  assert(brief.prompt.includes(SAFE_ZONES.copyReserve));
  assert(brief.prompt.includes(TREATMENT_RECIPES.aa.direction));
  assert(brief.prompt.includes('assets/portraits.png'));
  assert(brief.provenanceBlock.includes(`Prompt SHA-256: ${brief.promptSha256}`));
  assert(brief.provenanceBlock.includes(`crop: ${crop.x},${crop.y},${crop.width}x${crop.height}`));
  assert.throws(() => buildCardArtBrief({ cardId: 'qingxiao', treatment: 'foil', subjectBrief: 'x', sceneBrief: 'y' }));
});

test('committed assets/studies PNGs match docs/ART-STUDIES.md SHA-256 table and stay preview-only', () => {
  const doc = readFileSync(new URL('docs/ART-STUDIES.md', ROOT), 'utf8');
  const rows = [...doc.matchAll(/\|\s*`(assets\/studies\/[\w.-]+\.png)`\s*\|[^|]+\|[^|]+\|[^|]+\|\s*`([0-9a-f]{64})`\s*\|/g)];
  assert.equal(rows.length, 3, 'expected three study rows in docs/ART-STUDIES.md');
  const expected = new Map(rows.map(([, file, hash]) => [file, hash]));
  const actualFiles = readdirSync(new URL('assets/studies', ROOT)).filter(name => name.endsWith('.png')).map(name => `assets/studies/${name}`).sort();
  assert.deepEqual(actualFiles, [...expected.keys()].sort());
  const previewAllowlist = new Set(JSON.parse(readFileSync(new URL('hosting/preview-assets.json', ROOT), 'utf8')));
  const publicAllowlist = new Set(JSON.parse(readFileSync(new URL('hosting/public-assets.json', ROOT), 'utf8')));
  const stageCardEntity = readFileSync(new URL('stage/card-entity.mjs', ROOT), 'utf8');
  const stageDepthFiles = new Set(readdirSync(new URL('stage/art/card-depth', ROOT)));
  for (const [file, hash] of expected) {
    assert.equal(sha256Buffer(readFileSync(new URL(file, ROOT))), hash, `${file} SHA-256 mismatch`);
    const derived = file.replace(/^assets\//, 'assets/derived/display/').replace(/\.png$/, '.webp');
    assert(previewAllowlist.has(derived), `${derived} must be in hosting/preview-assets.json`);
    assert(!publicAllowlist.has(file), `${file} must stay out of hosting/public-assets.json`);
    assert(!publicAllowlist.has(derived), `${derived} must stay out of hosting/public-assets.json`);
    // C11: preview-only study depth maps must never ship publicly under stage/art/.
    const stem = file.split('/').pop().replace(/\.png$/, '');
    const depthRel = `stage/art/card-depth/${stem}.webp`;
    assert(!stageDepthFiles.has(`${stem}.webp`), `${depthRel} must not exist in stage/art/card-depth/ (C11)`);
    assert(!publicAllowlist.has(depthRel), `${depthRel} must stay out of hosting/public-assets.json (C11)`);
    assert(!stageCardEntity.includes(depthRel), `${depthRel} must not be referenced in stage/card-entity.mjs (C11)`);
  }
});
