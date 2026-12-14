import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';
import { hydrateProfile } from '../progression.mjs';
import { assertLocalProfile } from '../profile-store.mjs';
import {
  buildScreenshotSeed,
  IPHONE_PORTRAIT_PRESETS,
  readPngHeader,
  requireLoopbackTargetUrl,
  resolvePreset,
  resolveSafeOutputDir,
  scanForbiddenScreenshotText,
  stripPngAlpha,
  validateStoreReleaseManifest,
} from '../tools/capture-ios-screenshots.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools', 'capture-ios-screenshots.mjs');

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
}

/** Encode a synthetic 8-bit RGBA PNG using explicit per-row PNG filter types (0..4). */
function encodeSyntheticRgbaPng(width, height, rgbaPixels, rowFilters) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const f = rowFilters[y] ?? 0;
    const outOff = y * (stride + 1);
    raw[outOff] = f;
    for (let x = 0; x < stride; x += 1) {
      const cur = rgbaPixels[y * stride + x];
      const a = x >= 4 ? rgbaPixels[y * stride + x - 4] : 0;
      const b = y > 0 ? rgbaPixels[(y - 1) * stride + x] : 0;
      const c = (x >= 4 && y > 0) ? rgbaPixels[(y - 1) * stride + x - 4] : 0;
      let enc = cur;
      if (f === 1) enc = (cur - a) & 0xff;
      else if (f === 2) enc = (cur - b) & 0xff;
      else if (f === 3) enc = (cur - ((a + b) >> 1)) & 0xff;
      else if (f === 4) enc = (cur - paeth(a, b, c)) & 0xff;
      raw[outOff + 1 + x] = enc;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function extractRawRgbPixels(pngBuf) {
  let off = 8;
  const idats = [];
  while (off + 12 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(off);
    const type = pngBuf.subarray(off + 4, off + 8).toString('ascii');
    if (type === 'IDAT') idats.push(pngBuf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
    if (type === 'IEND') break;
  }
  return inflateSync(Buffer.concat(idats));
}

test('IPHONE_PORTRAIT_PRESETS are strictly portrait iPhone sizes and reject unknown/landscape IDs', () => {
  const ids = Object.keys(IPHONE_PORTRAIT_PRESETS);
  assert.ok(ids.includes('6.9-1320'));
  assert.ok(ids.includes('6.3-1179'));
  for (const id of ids) {
    const preset = resolvePreset(id);
    assert.ok(preset.height > preset.width, `${id} must be portrait`);
    assert.equal(preset.cssWidth * preset.scale, preset.width);
    assert.equal(preset.cssHeight * preset.scale, preset.height);
  }
  assert.throws(() => resolvePreset('ipad-13'), /Unknown iOS portrait preset/);
  assert.throws(() => resolvePreset('landscape'), /Unknown iOS portrait preset/);
});

test('requireLoopbackTargetUrl and resolveSafeOutputDir enforce loopback URLs and untracked output dirs', () => {
  assert.equal(requireLoopbackTargetUrl('http://127.0.0.1:4340').origin, 'http://127.0.0.1:4340');
  assert.throws(() => requireLoopbackTargetUrl(''), /explicit GAME_URL/);
  assert.throws(() => requireLoopbackTargetUrl('https://mythseal.com'), /loopback GAME_URL/);

  const defaultOut = resolveSafeOutputDir(undefined, { repoRoot: REPO_ROOT, presetId: '6.9-1320' });
  assert.ok(defaultOut.endsWith(path.join('test-results', 'ios-screenshots', '6.9-1320')));

  const tmpOut = path.join(os.tmpdir(), 'mythseal-ios-shots-test');
  assert.equal(resolveSafeOutputDir(tmpOut, { repoRoot: REPO_ROOT }), tmpOut);

  for (const bad of [
    REPO_ROOT,
    path.join(REPO_ROOT, 'docs'),
    path.join(REPO_ROOT, 'assets', 'shots'),
    path.join(REPO_ROOT, 'ios', 'shots'),
  ]) {
    assert.throws(
      () => resolveSafeOutputDir(bad, { repoRoot: REPO_ROOT }),
      /tracked repository path/,
    );
  }
});

test('validateStoreReleaseManifest accepts clean ios/native builds and rejects web, Stage, preview, or absent Trading Post', () => {
  const cleanIosV070 = {
    target: 'ios',
    enabledFeatures: ['offline-game', 'local-backpack', 'npc-market', 'journey-archive-ui'],
    assets: [{ path: 'index.html' }, { path: 'app.mjs' }],
  };
  assert.equal(validateStoreReleaseManifest(cleanIosV070).target, 'ios');
  assert.throws(
    () => validateStoreReleaseManifest(cleanIosV070, { includeTradingPost: true }),
    /trading-post-ui\.mjs/,
  );

  const futureIosWithTp = {
    target: 'ios',
    enabledFeatures: ['offline-game', 'local-backpack', 'npc-market', 'journey-archive-ui', 'trading-post-ui'],
    assets: [{ path: 'index.html' }, { path: 'app.mjs' }, { path: 'trading-post-ui.mjs' }],
  };
  assert.equal(validateStoreReleaseManifest(futureIosWithTp, { includeTradingPost: true }).target, 'ios');

  const cleanNative = { target: 'native', assets: [{ path: 'index.html' }] };
  assert.equal(validateStoreReleaseManifest(cleanNative).target, 'native');
  assert.throws(
    () => validateStoreReleaseManifest(cleanNative, { includeTradingPost: true }),
    /--target ios/,
  );

  assert.throws(() => validateStoreReleaseManifest({ target: 'web', assets: [] }), /target="web"/);
  assert.throws(
    () => validateStoreReleaseManifest({ target: 'ios', assets: [{ path: 'stage.html' }] }),
    /Stage assets/,
  );
  assert.throws(
    () => validateStoreReleaseManifest({ target: 'ios', assets: [{ path: 'market-proto.html' }] }),
    /preview-only assets/,
  );
});

test('scanForbiddenScreenshotText flags Stage, wallet/NFT, English preview, email, and local paths', () => {
  assert.deepEqual(scanForbiddenScreenshotText('萬象契 洞府 遊歷 對弈 藏卡 市集 金幣 1850 仙丹 12'), []);
  assert.ok(scanForbiddenScreenshotText('Base Sepolia 84532').length > 0);
  assert.ok(scanForbiddenScreenshotText('Open /stage.html now').length > 0);
  assert.ok(scanForbiddenScreenshotText('English (preview)').length > 0);
  assert.ok(scanForbiddenScreenshotText('player@example.com').length > 0);
  const badPath = ['', 'Users', 'alice', 'mythseal'].join('/');
  assert.ok(scanForbiddenScreenshotText(`Dir: ${badPath}`).length > 0);
});

test('stripPngAlpha converts all 5 PNG filter types from RGBA (colorType 6) to opaque RGB (colorType 2)', () => {
  const width = 4;
  const height = 5;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      rgba[i] = (x * 50 + y * 20) & 0xff;
      rgba[i + 1] = (100 + x * 17 + y * 13) & 0xff;
      rgba[i + 2] = (200 - x * 30 + y * 7) & 0xff;
      rgba[i + 3] = (x === 0 && y === 4) ? 128 : 255;
    }
  }
  const rgbaPng = encodeSyntheticRgbaPng(width, height, rgba, [0, 1, 2, 3, 4]);
  assert.equal(readPngHeader(rgbaPng).colorType, 6);

  const rgbPng = stripPngAlpha(rgbaPng, [12, 11, 10]);
  const hdr = readPngHeader(rgbPng);
  assert.equal(hdr.width, width);
  assert.equal(hdr.height, height);
  assert.equal(hdr.colorType, 2);

  // Already-RGB PNG passes through unchanged.
  assert.equal(stripPngAlpha(rgbPng), rgbPng);

  // Verify decoded RGB bytes match exact expected pixels across all 5 filtered rows.
  const rawRgb = extractRawRgbPixels(rgbPng);
  const rgbStride = width * 3;
  for (let y = 0; y < height; y += 1) {
    assert.equal(rawRgb[y * (rgbStride + 1)], 0);
    for (let x = 0; x < width; x += 1) {
      const si = (y * width + x) * 4;
      const di = y * (rgbStride + 1) + 1 + x * 3;
      const a = rgba[si + 3];
      const inv = 255 - a;
      assert.equal(rawRgb[di], a === 255 ? rgba[si] : Math.round((rgba[si] * a + 12 * inv) / 255));
      assert.equal(rawRgb[di + 1], a === 255 ? rgba[si + 1] : Math.round((rgba[si + 1] * a + 11 * inv) / 255));
      assert.equal(rawRgb[di + 2], a === 255 ? rgba[si + 2] : Math.round((rgba[si + 2] * a + 10 * inv) / 255));
    }
  }
});

test('buildScreenshotSeed produces canonical v5 profiles passing assertLocalProfile()', () => {
  const { profile, battleProfile, battleSnapshot, leaderUid } = buildScreenshotSeed();
  assertLocalProfile(profile);
  assertLocalProfile(battleProfile);
  const hydrated = hydrateProfile(profile);
  assert.equal(hydrated.version, 5);
  assert.ok(leaderUid);
  assert.ok(battleProfile.pending);
  assert.equal(battleSnapshot.kind, 'arena');
});

test('capture-ios-screenshots CLI fails fast without GAME_URL or on non-loopback URL before loading Playwright', async () => {
  const baseEnv = { ...process.env, PLAYWRIGHT_MODULE: 'playwright-sentinel-must-not-load' };
  delete baseEnv.GAME_URL;

  await assert.rejects(
    execFileAsync(process.execPath, [SCRIPT_PATH], { cwd: REPO_ROOT, env: baseEnv, timeout: 10_000 }),
    (err) => {
      const out = `${err.stdout || ''}\n${err.stderr || ''}`;
      return err.code !== 0
        && out.includes('explicit GAME_URL')
        && !out.includes('playwright-sentinel-must-not-load');
    },
  );

  await assert.rejects(
    execFileAsync(process.execPath, [SCRIPT_PATH, '--url', 'https://mythseal.com'], {
      cwd: REPO_ROOT,
      env: baseEnv,
      timeout: 10_000,
    }),
    (err) => {
      const out = `${err.stdout || ''}\n${err.stderr || ''}`;
      return err.code !== 0
        && out.includes('loopback GAME_URL')
        && !out.includes('playwright-sentinel-must-not-load');
    },
  );
});
