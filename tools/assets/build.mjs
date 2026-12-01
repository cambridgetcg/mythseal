/**
 * Deterministic WebP derivative builder & pure-Node CI verifier (RELEASE-NEXT.md §9 A1).
 *
 * - Build mode (`node tools/assets/build.mjs [--profile all|native|display]`):
 *   Reads `assets/derivatives.json`, encodes stripped-metadata WebP derivatives via `cwebp`,
 *   measures calibrated RGB24 + YUV444P luma SSIM via `ffmpeg` (against Lanczos-scaled
 *   originals for display/thumb profiles), and writes `assets/derived/manifest.json`.
 *   Original PNGs under `assets/` are never modified.
 *
 * - Verify mode (`node tools/assets/build.mjs --verify`):
 *   100% pure Node (zero external binaries required in CI). Verifies every source SHA-256,
 *   every derivative SHA-256, WebP headers/dimensions, metadata stripping, byte budgets,
 *   and zero orphan or stale files under `assets/derived/`.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPngBuffer, inspectWebpBuffer } from './inspect.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RECIPE_PATH = 'assets/derivatives.json';
const MANIFEST_PATH = 'assets/derived/manifest.json';

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function encoderVersion(cwebpBin = 'cwebp') {
  try {
    const firstLine = execFileSync(cwebpBin, ['-version'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0].trim();
    return `cwebp ${firstLine}`;
  } catch {
    return 'cwebp (unknown)';
  }
}

/**
 * Calibrated SSIM (RELEASE-NEXT.md:1196): normalizes both inputs to the same pixel format
 * (`rgb24` and `yuv444p`) so cross-file scores are comparable. For resized derivatives,
 * scales the original PNG with Lanczos to the derivative's exact pixel dimensions first.
 */
function measureSsim(sourceAbs, derivedAbs, { ffmpegBin = 'ffmpeg', targetDims = null } = {}) {
  const srcFilter = pixFmt => targetDims
    ? `[0:v]scale=${targetDims.width}:${targetDims.height}:flags=lanczos,format=${pixFmt}[a]`
    : `[0:v]format=${pixFmt}[a]`;
  const run = pixFmt => {
    const res = spawnSync(ffmpegBin, [
      '-nostdin', '-i', sourceAbs, '-i', derivedAbs,
      '-lavfi', `${srcFilter(pixFmt)};[1:v]format=${pixFmt}[b];[a][b]ssim`,
      '-f', 'null', '-',
    ], { encoding: 'utf8' });
    if (res.status !== 0) return { all: null, y: null };
    const out = res.stderr || '';
    const allMatch = /All:([0-9.]+)/.exec(out);
    const yMatch = /Y:([0-9.]+)/.exec(out);
    return {
      all: allMatch ? Number(Number(allMatch[1]).toFixed(4)) : null,
      y: yMatch ? Number(Number(yMatch[1]).toFixed(4)) : null,
    };
  };
  try {
    const rgb = run('rgb24');
    const yuv = run('yuv444p');
    return { ssimRgb24: rgb.all, ssimY: yuv.y };
  } catch {
    return { ssimRgb24: null, ssimY: null };
  }
}

function derivedPathFor(sourceRel, outputRoot, suffix = '') {
  const withoutPrefix = sourceRel.replace(/^assets\//, '');
  const base = withoutPrefix.replace(/\.png$/i, '');
  return posix.normalize(`${outputRoot}/${base}${suffix}.webp`);
}

function plannedForSingleProfile(recipe, profileName) {
  const profile = recipe.profiles[profileName];
  if (!profile) throw new RangeError(`Unknown derivative profile: ${profileName}`);
  const rows = [];
  for (const entry of recipe.sources) {
    if (profileName === 'native') {
      rows.push({
        source: entry.source,
        scope: entry.scope,
        use: entry.use,
        grid: entry.grid || null,
        profile: 'native',
        variant: 'native',
        width: null,
        quality: entry.quality ?? 80,
        alphaQuality: recipe.defaults.alphaQuality ?? 90,
        method: recipe.defaults.method ?? 6,
        budgetBytes: entry.budgetBytes,
        output: derivedPathFor(entry.source, profile.outputRoot),
      });
    } else if (profileName === 'display') {
      if (entry.displayWidth) {
        rows.push({
          source: entry.source,
          scope: entry.scope,
          use: entry.use,
          grid: null,
          profile: 'display',
          variant: 'display',
          width: entry.displayWidth,
          quality: entry.displayQuality ?? entry.quality ?? 80,
          alphaQuality: recipe.defaults.alphaQuality ?? 90,
          method: recipe.defaults.method ?? 6,
          budgetBytes: entry.displayBudgetBytes ?? entry.budgetBytes,
          output: derivedPathFor(entry.source, profile.outputRoot),
        });
      }
      if (entry.thumbWidth) {
        rows.push({
          source: entry.source,
          scope: entry.scope,
          use: 'thumb',
          grid: null,
          profile: 'display',
          variant: 'thumb',
          width: entry.thumbWidth,
          quality: entry.thumbQuality ?? 78,
          alphaQuality: recipe.defaults.alphaQuality ?? 90,
          method: recipe.defaults.method ?? 6,
          budgetBytes: entry.thumbBudgetBytes ?? 46080,
          output: derivedPathFor(entry.source, profile.outputRoot, '.thumb'),
        });
      }
    }
  }
  return rows;
}

export function plannedOutputs(recipe, profileName = 'all') {
  const names = profileName === 'all' ? Object.keys(recipe.profiles) : [profileName];
  return names.flatMap(name => plannedForSingleProfile(recipe, name));
}

function uniqueSourceBytes(rows) {
  const seen = new Map();
  for (const row of rows) if (!seen.has(row.source)) seen.set(row.source, row.sourceBytes);
  return [...seen.values()].reduce((sum, n) => sum + n, 0);
}

export function buildDerivatives({
  root = ROOT,
  profile = 'all',
  cwebpBin = 'cwebp',
  ffmpegBin = 'ffmpeg',
  measureQuality = true,
} = {}) {
  const recipeText = readFileSync(resolve(root, RECIPE_PATH), 'utf8');
  const recipe = JSON.parse(recipeText);
  const recipeSHA256 = sha256(Buffer.from(recipeText, 'utf8'));
  const encoder = encoderVersion(cwebpBin);
  const profiles = profile === 'all' ? Object.keys(recipe.profiles) : [profile];
  const jobs = plannedOutputs(recipe, profile);
  const srcCache = new Map();
  const entries = [];

  for (const job of jobs) {
    const absSource = resolve(root, job.source);
    const absOutput = resolve(root, job.output);
    let srcInfo = srcCache.get(job.source);
    if (!srcInfo) {
      srcInfo = inspectPngBuffer(readFileSync(absSource));
      srcCache.set(job.source, srcInfo);
    }
    mkdirSync(dirname(absOutput), { recursive: true });

    const args = [
      '-quiet',
      '-m', String(job.method),
      '-q', String(job.quality),
      '-alpha_q', String(job.alphaQuality),
      '-metadata', 'none',
    ];
    if (job.width) args.push('-resize', String(job.width), '0');
    args.push(absSource, '-o', absOutput);
    execFileSync(cwebpBin, args);

    const outInfo = inspectWebpBuffer(readFileSync(absOutput));
    const ssim = measureQuality
      ? measureSsim(absSource, absOutput, {
        ffmpegBin,
        targetDims: job.width ? { width: outInfo.width, height: outInfo.height } : null,
      })
      : { ssimRgb24: null, ssimY: null };

    entries.push({
      source: job.source,
      sourceSHA256: srcInfo.sha256,
      sourceBytes: srcInfo.bytes,
      sourceDims: { width: srcInfo.width, height: srcInfo.height },
      scope: job.scope,
      use: job.use,
      profile: job.profile,
      variant: job.variant,
      targetWidth: job.width,
      grid: job.grid,
      output: job.output,
      outputSHA256: outInfo.sha256,
      bytes: outInfo.bytes,
      dims: { width: outInfo.width, height: outInfo.height },
      format: 'webp',
      quality: job.quality,
      alphaQuality: job.alphaQuality,
      encoder,
      metadataStripped: outInfo.metadataStripped,
      ssimRgb24: ssim.ssimRgb24,
      ssimY: ssim.ssimY,
      budgetBytes: job.budgetBytes,
      withinBudget: outInfo.bytes <= job.budgetBytes,
      savingsPercent: Number(((1 - outInfo.bytes / srcInfo.bytes) * 100).toFixed(1)),
    });
  }

  const nativeEntries = entries.filter(e => e.variant === 'native');
  const nativePublic = nativeEntries.filter(e => e.scope === 'public');
  const displayEntries = entries.filter(e => e.variant === 'display');
  const thumbEntries = entries.filter(e => e.variant === 'thumb');
  const livePublicEntries = entries.filter(e => e.scope === 'public' && (
    (e.use === 'atlas' && e.variant === 'native')
    || e.variant === 'display'
    || e.variant === 'thumb'
  ));
  const minY = list => list.map(e => e.ssimY).filter(v => typeof v === 'number').sort((a, b) => a - b)[0] ?? null;

  const summary = {
    profile,
    profiles,
    count: entries.length,
    sourceCount: srcCache.size,
    sourceTotalBytes: uniqueSourceBytes(entries),
    derivedTotalBytes: entries.reduce((sum, e) => sum + e.bytes, 0),
    publicSourceBytes: uniqueSourceBytes(entries.filter(e => e.scope === 'public')),
    publicNativeBytes: nativePublic.reduce((sum, e) => sum + e.bytes, 0),
    publicLiveBytes: livePublicEntries.reduce((sum, e) => sum + e.bytes, 0),
    publicLiveCount: livePublicEntries.length,
    byVariant: {
      native: {
        count: nativeEntries.length,
        bytes: nativeEntries.reduce((sum, e) => sum + e.bytes, 0),
        minSsimY: minY(nativeEntries),
      },
      display: {
        count: displayEntries.length,
        bytes: displayEntries.reduce((sum, e) => sum + e.bytes, 0),
        minSsimY: minY(displayEntries),
      },
      thumb: {
        count: thumbEntries.length,
        bytes: thumbEntries.reduce((sum, e) => sum + e.bytes, 0),
        minSsimY: minY(thumbEntries),
      },
    },
    allWithinBudget: entries.every(e => e.withinBudget),
    minSsimY: minY(nativeEntries.length ? nativeEntries : entries),
    minDisplaySsimY: minY(displayEntries),
    minThumbSsimY: minY(thumbEntries),
  };

  const manifest = {
    schemaVersion: 2,
    recipePath: RECIPE_PATH,
    recipeSHA256,
    profile,
    profiles,
    encoder,
    metadataPolicy: 'stripped (-metadata none)',
    summary,
    entries,
  };

  const absManifest = resolve(root, MANIFEST_PATH);
  mkdirSync(dirname(absManifest), { recursive: true });
  writeFileSync(absManifest, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files.sort();
}

/**
 * Pure-Node verification (no external encoder needed): checks source immutability,
 * derivative hashes, dimensions, WebP metadata stripping, budgets, and zero orphans.
 */
export function verifyDerivatives({ root = ROOT } = {}) {
  const findings = [];
  const absRecipe = resolve(root, RECIPE_PATH);
  const absManifest = resolve(root, MANIFEST_PATH);
  if (!existsSync(absRecipe)) return { ok: false, findings: ['Missing assets/derivatives.json'] };
  if (!existsSync(absManifest)) return { ok: false, findings: ['Missing assets/derived/manifest.json; run npm run assets:build'] };

  const recipeText = readFileSync(absRecipe, 'utf8');
  const recipe = JSON.parse(recipeText);
  const manifest = JSON.parse(readFileSync(absManifest, 'utf8'));

  if (sha256(Buffer.from(recipeText, 'utf8')) !== manifest.recipeSHA256) {
    findings.push('assets/derivatives.json changed since assets/derived/manifest.json was built; rerun npm run assets:build');
  }

  const expectedOutputs = new Set(plannedOutputs(recipe, manifest.profile || 'all').map(j => j.output));
  const manifestOutputs = new Set();
  const srcCache = new Map();
  const minSsimY = recipe.defaults.minSsimY ?? 0.94;
  const minDisplaySsimY = recipe.defaults.minDisplaySsimY ?? 0.90;

  for (const row of manifest.entries) {
    manifestOutputs.add(row.output);
    const absSource = resolve(root, row.source);
    const absOut = resolve(root, row.output);
    if (!existsSync(absSource)) { findings.push(`Missing source PNG: ${row.source}`); continue; }
    if (!existsSync(absOut)) { findings.push(`Missing derived file: ${row.output}`); continue; }

    let srcInfo = srcCache.get(row.source);
    if (!srcInfo) {
      srcInfo = inspectPngBuffer(readFileSync(absSource));
      srcCache.set(row.source, srcInfo);
      if (!srcInfo.crcValid) findings.push(`Corrupt PNG CRC in source ${row.source}`);
    }
    if (srcInfo.sha256 !== row.sourceSHA256) {
      findings.push(`Source SHA-256 drifted for ${row.source} (expected ${row.sourceSHA256}, got ${srcInfo.sha256})`);
    }

    const outInfo = inspectWebpBuffer(readFileSync(absOut));
    if (outInfo.sha256 !== row.outputSHA256) {
      findings.push(`Derivative SHA-256 mismatch for ${row.output}`);
    }
    if (outInfo.bytes !== row.bytes) {
      findings.push(`Derivative byte count mismatch for ${row.output}`);
    }
    if (outInfo.width !== row.dims.width || outInfo.height !== row.dims.height) {
      findings.push(`Derivative dimensions mismatch for ${row.output}`);
    }
    if (row.variant === 'native' && (outInfo.width !== srcInfo.width || outInfo.height !== srcInfo.height)) {
      findings.push(`Native derivative ${row.output} changed pixel dimensions (${outInfo.width}x${outInfo.height} vs ${srcInfo.width}x${srcInfo.height})`);
    }
    if ((row.variant === 'display' || row.variant === 'thumb') && row.targetWidth && outInfo.width !== row.targetWidth) {
      findings.push(`Resized derivative ${row.output} width ${outInfo.width} != target ${row.targetWidth}`);
    }
    if (!outInfo.metadataStripped) {
      findings.push(`Derivative ${row.output} retains metadata chunks: ${outInfo.metadataChunks.join(', ')}`);
    }
    if (outInfo.bytes > row.budgetBytes) {
      findings.push(`Derivative ${row.output} exceeds budget (${outInfo.bytes} > ${row.budgetBytes} B)`);
    }
    if (row.variant === 'native' && typeof row.ssimY === 'number' && row.ssimY < minSsimY) {
      findings.push(`Native derivative ${row.output} Y-SSIM ${row.ssimY} below threshold ${minSsimY}`);
    }
    if (row.variant === 'display' && typeof row.ssimY === 'number' && row.ssimY < minDisplaySsimY) {
      findings.push(`Display derivative ${row.output} Y-SSIM ${row.ssimY} below threshold ${minDisplaySsimY}`);
    }
  }

  for (const out of expectedOutputs) {
    if (!manifestOutputs.has(out)) findings.push(`Recipe output missing from manifest: ${out}`);
  }
  const actualDerived = walkFiles(resolve(root, 'assets/derived'))
    .map(file => posix.normalize(relative(root, file).replaceAll('\\', '/')))
    .filter(rel => rel !== MANIFEST_PATH);
  for (const rel of actualDerived) {
    if (!manifestOutputs.has(rel)) findings.push(`Orphan derived file not in manifest: ${rel}`);
  }

  return { ok: findings.length === 0, checked: manifest.entries.length, summary: manifest.summary, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--verify')) {
    const result = verifyDerivatives({ root: ROOT });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exit(1);
  } else {
    const idx = args.indexOf('--profile');
    const profile = idx >= 0 && args[idx + 1] ? args[idx + 1] : 'all';
    const manifest = buildDerivatives({ root: ROOT, profile });
    const s = manifest.summary;
    const pctNative = ((1 - s.publicNativeBytes / s.publicSourceBytes) * 100).toFixed(1);
    const pctLive = ((1 - s.publicLiveBytes / s.publicSourceBytes) * 100).toFixed(1);
    console.log(`Built ${s.count} WebP derivatives (${profile}, ${manifest.encoder}):`);
    if (s.byVariant.native.count) {
      console.log(`  Scenario A native (public 23): ${(s.publicSourceBytes / 1048576).toFixed(2)} MiB -> ${(s.publicNativeBytes / 1048576).toFixed(2)} MiB (-${pctNative}%) | min Y-SSIM ${s.minSsimY}`);
    }
    if (s.byVariant.display.count) {
      console.log(`  Scenario B live (public ${s.publicLiveCount}):   ${(s.publicSourceBytes / 1048576).toFixed(2)} MiB -> ${(s.publicLiveBytes / 1048576).toFixed(2)} MiB (-${pctLive}%) | display min Y-SSIM ${s.minDisplaySsimY}, thumb min Y-SSIM ${s.minThumbSsimY}`);
    }
    console.log(`  All ${s.count} outputs: ${(s.derivedTotalBytes / 1048576).toFixed(2)} MiB | All within budget: ${s.allWithinBudget}`);
  }
}
