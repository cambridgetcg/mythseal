/**
 * Builds a clean, self-contained HTML5 zip package for itch.io upload using
 * Mythseal's offline-safe native web bundle (no /api calls inside itch.zone iframe).
 * Writes ignored archive to test-results/mythseal-itch-html5.zip, then restores
 * the web dist/ build so local hosting/deploy artifacts stay consistent.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../build.mjs';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

export async function packItchHtml5(root = ROOT) {
  root = resolve(root);
  const outDir = join(root, 'test-results');
  const zipPath = join(outDir, 'mythseal-itch-html5.zip');
  await mkdir(outDir, { recursive: true });
  await rm(zipPath, { force: true });

  // Build offline-safe guest bundle (strips /api account calls so itch.io iframe has 0 CORS/auth errors)
  const release = await build(root, { target: 'native' });
  try {
    execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: join(root, 'dist') });
  } finally {
    // Restore standard web dist/ build so npm run verify:hosting & dist/ remain web-ready
    await build(root, { target: 'web' });
  }
  const info = await stat(zipPath);
  return {
    zipPath,
    bytes: info.size,
    mib: Number((info.size / 1_048_576).toFixed(2)),
    files: release.assets.length,
    version: release.clientVersion,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await packItchHtml5();
  console.log(JSON.stringify(result, null, 2));
}
