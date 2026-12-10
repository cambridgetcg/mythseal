import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const ROOT = new URL('../', import.meta.url);
const read = rel => readFileSync(new URL(rel, ROOT), 'utf8');

test('mythseal-artifact.css is allowlisted, loaded last in index.html, and keeps lean gzip budget', () => {
  const html = read('index.html');
  const publicAssets = JSON.parse(read('hosting/public-assets.json'));
  const css = read('mythseal-artifact.css');
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1]);

  assert.equal(links.at(-1), 'mythseal-artifact.css', 'mythseal-artifact.css loads as the final stylesheet');
  assert.ok(publicAssets.includes('mythseal-artifact.css'), 'mythseal-artifact.css is in hosting/public-assets.json');
  assert.ok(publicAssets.includes('cultural-materials.mjs'), 'cultural-materials.mjs is allowlisted in hosting/public-assets.json');
  assert.ok(html.includes('<link rel="stylesheet" href="account.css">'), 'account.css link stays intact for native build');

  const gzBytes = gzipSync(Buffer.from(css, 'utf8'), { level: 6 }).length;
  assert.ok(gzBytes <= 4800, `mythseal-artifact.css gzip-6 size ${gzBytes} B exceeds 4800 B cap`);

  // Guard key cultural artifact primitives, Phase 2 Ruyi SVG filigree, 6-Playmat theme sync & motion accessibility
  assert.match(css, /clip-path:var\(--ao\)/, 'octagonal chamfered plaques defined');
  assert.match(css, /\.game-dock-rail/, 'curved lantern dock rail styled');
  assert.match(css, /\.viewport-module-tabs>button\[aria-selected="true"\]::after/, 'silk-bookmark active lantern pip defined');
  assert.match(css, /\.modal\.viewport-dialog::after/, 'handscroll bottom roller defined');
  assert.match(css, /--rtl:url\("data:image\/svg\+xml/, 'inline SVG Ruyi corner filigree defined');
  assert.match(css, /html\[data-playmat="jade"\]/, 'Playmat theme harmonization defined');
  assert.doesNotMatch(css, /\.craft-picker-panel|\.craft-swatch-btn/, 'C13: duplicate unlocalized craft-picker styles removed');
  assert.match(css, /prefers-reduced-motion:reduce/, 'prefers-reduced-motion respected');
  assert.match(css, /body\[data-motion="reduce"\]/, 'in-app reduced-motion toggle respected');
});
