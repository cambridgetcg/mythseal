#!/usr/bin/env node
/**
 * Renders Android splash drawables (all 26 portrait/landscape/night densities)
 * from Mythseal's committed vector emblem (`assets/mark.svg`) in the latest
 * East Asian Cultural Artifact deep-jade & antique-gold aesthetic (matching
 * tools/assets/brand.mjs). Zero text is baked in so splash stays locale-neutral
 * across EN / zh-Hant / zh-Hans.
 *
 * Usage:
 *   node tools/render-android-splash.mjs
 *   node tools/render-android-splash.mjs --verify
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PLAYWRIGHT_CANDIDATES = [
  process.env.PLAYWRIGHT_MODULE,
  path.join(ROOT, 'node_modules/playwright/index.mjs'),
].filter(Boolean);

export const SPLASH_TARGETS = [
  { path: 'android/app/src/main/res/drawable/splash.png', width: 320, height: 480, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-night/splash.png', width: 320, height: 240, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-port-ldpi/splash.png', width: 240, height: 320, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-mdpi/splash.png', width: 320, height: 480, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-hdpi/splash.png', width: 480, height: 800, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-xhdpi/splash.png', width: 720, height: 1280, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-xxhdpi/splash.png', width: 960, height: 1600, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-xxxhdpi/splash.png', width: 1280, height: 1920, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-night-ldpi/splash.png', width: 240, height: 320, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-night-mdpi/splash.png', width: 320, height: 480, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-night-hdpi/splash.png', width: 480, height: 800, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-night-xhdpi/splash.png', width: 720, height: 1280, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-night-xxhdpi/splash.png', width: 960, height: 1600, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-port-night-xxxhdpi/splash.png', width: 1280, height: 1920, orient: 'port' },
  { path: 'android/app/src/main/res/drawable-land-ldpi/splash.png', width: 320, height: 240, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-mdpi/splash.png', width: 480, height: 320, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-hdpi/splash.png', width: 800, height: 480, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-xhdpi/splash.png', width: 1280, height: 720, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-xxhdpi/splash.png', width: 1600, height: 960, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-xxxhdpi/splash.png', width: 1920, height: 1280, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-night-ldpi/splash.png', width: 320, height: 240, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-night-mdpi/splash.png', width: 480, height: 320, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-night-hdpi/splash.png', width: 800, height: 480, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-night-xhdpi/splash.png', width: 1280, height: 720, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-night-xxhdpi/splash.png', width: 1600, height: 960, orient: 'land' },
  { path: 'android/app/src/main/res/drawable-land-night-xxxhdpi/splash.png', width: 1920, height: 1280, orient: 'land' },
];

function splashHtml(markSvg, width, height) {
  const emblemSvg = markSvg.replace(/<rect[^>]*\/>\s*/g, '');
  const minDim = Math.min(width, height);
  const sealSize = Math.round(minDim * 0.34);
  const haloSize = Math.round(minDim * 0.56);
  const ringGap = Math.round(minDim * 0.022);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{
      width:${width}px;height:${height}px;overflow:hidden;position:relative;
      background:#0d211a;
      display:grid;place-items:center;
    }
    .halo{
      position:relative;width:${haloSize}px;height:${haloSize}px;border-radius:50%;
      border:2px solid #e2c6863c;
      background:radial-gradient(circle, #1f3d30 0%, #132b22 52%, #0d211a 100%);
      box-shadow:0 0 0 ${ringGap}px #11271f, 0 0 0 ${ringGap + 2}px #e2c6861e;
      display:grid;place-items:center;
    }
    .mark{
      width:${sealSize}px;height:${sealSize}px;display:grid;place-items:center;
      filter:drop-shadow(0 18px 34px #020b08bf);
    }
    .mark svg{width:100%;height:100%;display:block}
  </style></head><body><div class="halo"><div class="mark">${emblemSvg}</div></div></body></html>`;
}

function readPngHeader(absPath) {
  const buf = readFileSync(absPath);
  if (buf.length < 26 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`Invalid PNG signature: ${absPath}`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25], bytes: buf.length };
}

export function verifyAndroidSplash(root = ROOT) {
  const findings = [];
  for (const t of SPLASH_TARGETS) {
    const abs = path.join(root, t.path);
    if (!existsSync(abs)) {
      findings.push(`Missing splash asset: ${t.path}`);
      continue;
    }
    const h = readPngHeader(abs);
    if (h.width !== t.width || h.height !== t.height) {
      findings.push(`${t.path}: expected ${t.width}x${t.height}, got ${h.width}x${h.height}`);
    }
    if (h.colorType !== 2) {
      findings.push(`${t.path}: expected opaque RGB PNG (colorType 2), got ${h.colorType}`);
    }
  }
  return { ok: findings.length === 0, count: SPLASH_TARGETS.length, findings };
}

async function loadPlaywright() {
  for (const candidate of PLAYWRIGHT_CANDIDATES) {
    if (existsSync(candidate)) return import(pathToFileURL(candidate).href);
  }
  return import('playwright');
}

async function main() {
  if (process.argv.includes('--verify')) {
    const res = verifyAndroidSplash();
    if (!res.ok) {
      console.error(`Android splash verification FAILED:\n  - ${res.findings.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(`Android splash verification PASS (${res.count}/${res.count} opaque RGB PNGs)`);
    return;
  }

  const markSvg = readFileSync(path.join(ROOT, 'assets/mark.svg'), 'utf8');
  const { chromium } = await loadPlaywright();
  console.log('Launching headless Chromium...');
  const browser = await chromium.launch({
    headless: true,
    ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
  });

  const masters = {
    port: path.join(tmpdir(), `mythseal-splash-port-${process.pid}.png`),
    land: path.join(tmpdir(), `mythseal-splash-land-${process.pid}.png`),
  };

  try {
    for (const [orient, dims] of [['port', [1280, 1920]], ['land', [1920, 1280]]]) {
      const [w, h] = dims;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.setContent(splashHtml(markSvg, w, h), { waitUntil: 'load' });
      await page.screenshot({ path: masters[orient], type: 'png' });
      await ctx.close();
      console.log(`Captured master ${orient} (${w}x${h})`);
    }
  } finally {
    await browser.close();
  }

  for (const t of SPLASH_TARGETS) {
    const dest = path.join(ROOT, t.path);
    mkdirSync(path.dirname(dest), { recursive: true });
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-i', masters[t.orient],
      '-vf', `scale=${t.width}:${t.height}:force_original_aspect_ratio=increase,crop=${t.width}:${t.height}`,
      '-pix_fmt', 'rgb24', '-compression_level', '9',
      dest,
    ]);
  }
  for (const p of Object.values(masters)) {
    if (existsSync(p)) unlinkSync(p);
  }

  const res = verifyAndroidSplash();
  if (!res.ok) {
    throw new Error(`Post-render verification failed: ${res.findings.join('; ')}`);
  }
  console.log(`Rendered and verified ${res.count} Android Cultural Artifact splash PNGs.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
