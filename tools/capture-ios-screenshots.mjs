#!/usr/bin/env node
/**
 * Reproducible iPhone portrait zh-Hant App Store screenshot capture script (C20 / IOS-APP-STORE-V070 §4).
 *
 * Captures ONLY what the submitted `--target ios` (or `--target native`) store build exposes:
 * - Portrait iPhone presets only (no iPad, no landscape — Decision 29 a).
 * - Traditional Chinese (`zh-Hant`) UI only with no language picker (Decision 27 b).
 * - Zero Stage (`/stage.html` must 404), zero wallet/NFT/SIWE UI, zero preview pages (`market-proto.html`),
 *   zero hidden LZ-01/HL-01 cosmetics, zero personal email addresses.
 * - Converts Playwright RGBA PNGs to opaque RGB PNGs (colorType 2, no alpha channel) per App Store Connect rules.
 * - Requires an explicit loopback GAME_URL / --url (never falls back to port 4177) and refuses to write
 *   binary screenshots into tracked repository directories.
 *
 * Usage:
 *   npm run build:ios
 *   python3 -m http.server 4340 --bind 127.0.0.1 --directory dist
 *   GAME_URL=http://127.0.0.1:4340 node tools/capture-ios-screenshots.mjs \
 *     --size 6.9-1320 --out test-results/ios-screenshots/6.9-1320 [--include-trading-post]
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';
import { createMatch } from '../engine.mjs';
import { beginBattle, createProfile, hydrateProfile, PROFILE_KEY } from '../progression.mjs';
import { mintInstance, setInstanceXP, syncCollection } from '../collection.mjs';
import { assertLocalProfile, BATTLE_KEY } from '../profile-store.mjs';
import { createFakeLedger, FIXED_NOW } from '../tests/support/trading-post-ledger.mjs';
import { clickViewportItem, revealViewportItem } from './viewport-browser-helpers.mjs';
import { requireLoopbackGameUrl } from './smoke-url.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_ROOT = path.join(REPO_ROOT, 'test-results', 'ios-screenshots');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Portrait-only Apple iPhone App Store Connect presets (docs/IOS-APP-STORE-V070.md §4.1 #5). */
export const IPHONE_PORTRAIT_PRESETS = Object.freeze({
  '6.9-1320': Object.freeze({
    id: '6.9-1320',
    label: 'iPhone 6.9" (1320x2868 portrait)',
    cssWidth: 440,
    cssHeight: 956,
    scale: 3,
    width: 1320,
    height: 2868,
    safeTop: 59,
    safeBottom: 34,
  }),
  '6.9-1290': Object.freeze({
    id: '6.9-1290',
    label: 'iPhone 6.9" (1290x2796 portrait)',
    cssWidth: 430,
    cssHeight: 932,
    scale: 3,
    width: 1290,
    height: 2796,
    safeTop: 59,
    safeBottom: 34,
  }),
  '6.9-1260': Object.freeze({
    id: '6.9-1260',
    label: 'iPhone 6.9" (1260x2736 portrait)',
    cssWidth: 420,
    cssHeight: 912,
    scale: 3,
    width: 1260,
    height: 2736,
    safeTop: 59,
    safeBottom: 34,
  }),
  '6.3-1206': Object.freeze({
    id: '6.3-1206',
    label: 'iPhone 6.3" (1206x2622 portrait)',
    cssWidth: 402,
    cssHeight: 874,
    scale: 3,
    width: 1206,
    height: 2622,
    safeTop: 59,
    safeBottom: 34,
  }),
  '6.3-1179': Object.freeze({
    id: '6.3-1179',
    label: 'iPhone 6.3" (1179x2556 portrait)',
    cssWidth: 393,
    cssHeight: 852,
    scale: 3,
    width: 1179,
    height: 2556,
    safeTop: 59,
    safeBottom: 34,
  }),
});

export const DEFAULT_PRESET_ID = '6.9-1320';

/** Canonical shot definitions mirroring docs/IOS-APP-STORE-V070.md §4.2. */
export const IOS_SHOT_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 1, file: '01-home-sanctuary.png', destination: '洞府', label: 'Home Sanctuary', conditional: false }),
  Object.freeze({ id: 2, file: '02-battle-planning.png', destination: '對弈', label: 'Battle Planning', conditional: false }),
  Object.freeze({ id: 3, file: '03-battle-clash-reveal.png', destination: '對弈', label: 'Clash Reveal', conditional: false }),
  Object.freeze({ id: 4, file: '04-world-map-campaign.png', destination: '遊歷', label: 'World Map & Campaign', conditional: false }),
  Object.freeze({ id: 5, file: '05-collection-card-passport.png', destination: '藏卡', label: 'Collection & Card Passport', conditional: false }),
  Object.freeze({ id: 6, file: '06-market-wx01-packs.png', destination: '市集', label: 'WX-01 Earned Packs', conditional: false }),
  Object.freeze({ id: 7, file: '07-market-trading-post.png', destination: '市集', label: 'T0 Trading Post', conditional: true }),
]);

const FORBIDDEN_SCREENSHOT_PATTERNS = [
  { kind: 'wallet-or-web3', re: /\b(?:SIWE|ERC-721|Base Sepolia|MythsealCardsV1|wallet|NFT)\b/i },
  { kind: 'stage-link', re: /\/stage\.html|\bstage-root\b/i },
  { kind: 'english-locale-preview', re: /English \(preview\)|简体中文（预览）/ },
  { kind: 'email-address', re: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i },
  { kind: 'local-path', re: /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)/ },
];

export function resolvePreset(presetId = DEFAULT_PRESET_ID) {
  const preset = IPHONE_PORTRAIT_PRESETS[presetId];
  if (!preset) {
    throw new Error(
      `Unknown iOS portrait preset ${JSON.stringify(presetId)}. ` +
      `Supported portrait presets: ${Object.keys(IPHONE_PORTRAIT_PRESETS).join(', ')}.`,
    );
  }
  assert(preset.height > preset.width, `Preset ${preset.id} must be portrait.`);
  assert.equal(preset.cssWidth * preset.scale, preset.width);
  assert.equal(preset.cssHeight * preset.scale, preset.height);
  return preset;
}

export function requireLoopbackTargetUrl(rawUrl) {
  return requireLoopbackGameUrl('iOS screenshot capture', { env: { GAME_URL: rawUrl } });
}

/**
 * Ensures screenshots are NEVER written into tracked repository folders.
 * Inside repoRoot, only gitignored `test-results/...` is allowed; paths outside repoRoot are allowed.
 */
export function resolveSafeOutputDir(rawOut, { repoRoot = REPO_ROOT, presetId = DEFAULT_PRESET_ID } = {}) {
  const resolvedRoot = path.resolve(repoRoot);
  const target = rawOut
    ? path.resolve(rawOut)
    : path.join(resolvedRoot, 'test-results', 'ios-screenshots', presetId);
  const rel = path.relative(resolvedRoot, target);
  const insideRepo = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (insideRepo) {
    const norm = rel.split(path.sep).join('/');
    if (norm !== 'test-results' && !norm.startsWith('test-results/')) {
      throw new Error(
        `Refusing to write binary screenshots inside tracked repository path (${norm || '.'}). ` +
        `Use test-results/... or a directory outside the repository.`,
      );
    }
  }
  return target;
}

export function scanForbiddenScreenshotText(text) {
  const findings = [];
  for (const { kind, re } of FORBIDDEN_SCREENSHOT_PATTERNS) {
    const match = re.exec(text);
    if (match) findings.push({ kind, match: match[0] });
  }
  return findings;
}

/** Validate that release.json belongs to a store build (`ios` or `native`) without Stage. */
export function validateStoreReleaseManifest(release, { includeTradingPost = false } = {}) {
  if (!release || typeof release !== 'object') {
    throw new Error('Served checkout has no valid release.json; build with `npm run build:ios` and serve `dist/`.');
  }
  if (release.target !== 'ios' && release.target !== 'native') {
    throw new Error(
      `Refusing to capture App Store screenshots from target=${JSON.stringify(release.target || 'web')}. ` +
      `Build with \`npm run build:ios\` (or \`npm run build:native\`) and serve \`dist/\`.`,
    );
  }
  const assets = Array.isArray(release.assets) ? release.assets.map((entry) => entry.path) : [];
  if (includeTradingPost) {
    const shipsTradingPost = assets.includes('trading-post-ui.mjs')
      && (!Array.isArray(release.enabledFeatures) || release.enabledFeatures.includes('trading-post-ui'));
    if (release.target !== 'ios' || !shipsTradingPost) {
      throw new Error(
        '--include-trading-post requires a `--target ios` build that actually ships trading-post-ui.mjs ' +
        '(v0.7.0 iOS builds omit 萬象集市 per Decision 36 / Apple 2.5.19; capture the default 6 shots instead).',
      );
    }
  }
  if (assets.some((p) => p === 'stage.html' || p.startsWith('stage/'))) {
    throw new Error('Store build manifest unexpectedly contains Stage assets (violates Decision 1 a).');
  }
  if (assets.some((p) => /(?:market-proto|market-core|market-tab-adapter|liaozhai|honglou|atelier)/.test(p))) {
    throw new Error('Store build manifest unexpectedly contains preview-only assets.');
  }
  return release;
}

// --- Pure-Node PNG inspection & opaque RGB (colorType 2) conversion (RFC 2083) ---

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function readPngHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature.');
  }
  const ihdrLen = buf.readUInt32BE(8);
  const ihdrType = buf.subarray(12, 16).toString('ascii');
  if (ihdrType !== 'IHDR' || ihdrLen !== 13) {
    throw new Error(`Invalid PNG IHDR chunk (${ihdrType}, len=${ihdrLen}).`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
    compression: buf[26],
    filter: buf[27],
    interlace: buf[28],
  };
}

/**
 * Converts an 8-bit non-interlaced RGBA PNG (colorType 6) into an opaque RGB PNG (colorType 2)
 * composited over solid lacquer black `#0c0b0a`, as required by App Store Connect (no alpha channel).
 * Returns input untouched if it is already opaque RGB (colorType 2).
 */
export function stripPngAlpha(buf, bg = [12, 11, 10]) {
  const hdr = readPngHeader(buf);
  if (hdr.colorType === 2) return buf;
  if (hdr.colorType !== 6 || hdr.bitDepth !== 8 || hdr.interlace !== 0) {
    throw new Error(
      `Unsupported PNG format for alpha strip (colorType=${hdr.colorType}, bitDepth=${hdr.bitDepth}, interlace=${hdr.interlace}).`,
    );
  }

  const idatParts = [];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) throw new Error(`Truncated PNG chunk ${type}.`);
    if (type === 'IDAT') idatParts.push(buf.subarray(dataStart, dataEnd));
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }

  const raw = inflateSync(Buffer.concat(idatParts));
  const { width, height } = hdr;
  const rgbaStride = width * 4;
  const rgbStride = width * 3;
  assert.equal(raw.length, height * (rgbaStride + 1), 'Unexpected inflated PNG byte length.');

  const prevRow = Buffer.alloc(rgbaStride);
  const currRow = Buffer.alloc(rgbaStride);
  const outRaw = Buffer.alloc(height * (rgbStride + 1));

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (rgbaStride + 1);
    const filterType = raw[rowOffset];
    for (let x = 0; x < rgbaStride; x += 1) {
      const val = raw[rowOffset + 1 + x];
      const a = x >= 4 ? currRow[x - 4] : 0;
      const b = prevRow[x];
      const c = x >= 4 ? prevRow[x - 4] : 0;
      let recon;
      if (filterType === 0) recon = val;
      else if (filterType === 1) recon = (val + a) & 0xff;
      else if (filterType === 2) recon = (val + b) & 0xff;
      else if (filterType === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG scanline filter type ${filterType}.`);
      currRow[x] = recon;
    }

    const outOffset = y * (rgbStride + 1);
    outRaw[outOffset] = 0; // Filter type 0 (None)
    for (let px = 0; px < width; px += 1) {
      const si = px * 4;
      const di = outOffset + 1 + px * 3;
      const alpha = currRow[si + 3];
      if (alpha === 255) {
        outRaw[di] = currRow[si];
        outRaw[di + 1] = currRow[si + 1];
        outRaw[di + 2] = currRow[si + 2];
      } else {
        const inv = 255 - alpha;
        outRaw[di] = Math.round((currRow[si] * alpha + bg[0] * inv) / 255);
        outRaw[di + 1] = Math.round((currRow[si + 1] * alpha + bg[1] * inv) / 255);
        outRaw[di + 2] = Math.round((currRow[si + 2] * alpha + bg[2] * inv) / 255);
      }
    }
    currRow.copy(prevRow);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // Truecolor RGB (opaque, no alpha)
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // standard filter
  ihdr[12] = 0; // non-interlaced

  const compressed = deflateSync(outRaw, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Build a clean, deterministic synthetic Sealbearer profile using ONLY shipped cosmetics. */
export function buildScreenshotSeed({ now = FIXED_NOW } = {}) {
  let profile = createProfile({ now });
  profile.coins = 1850;
  profile.dust = 140;
  profile.xp = 640;
  profile.cleared = ['mist-gate', 'jade-forest', 'ember-pass', 'moon-lake'];
  profile.location = 'sky-palace';
  profile.stats = { played: 18, won: 14 };
  profile.wx01 = {
    ...profile.wx01,
    opened: 8,
    dry: 4,
    seals: 3,
    receipt: null,
  };
  // Promote the leader copy (first active deck copy) to Lv.5 (700 XP) with battle history so 同行記 shows mastery & ribbons.
  const activeDeck = profile.deckSlots.find((d) => d.id === profile.activeDeckId) || profile.deckSlots[0];
  const leaderUid = activeDeck?.instanceIds?.[0] || profile.instances[0]?.uid;
  if (leaderUid) {
    profile = setInstanceXP(profile, leaderUid, 700);
    const leader = profile.instances.find((inst) => inst.uid === leaderUid);
    if (leader) {
      leader.battles = 14;
      leader.wins = 12;
      leader.clutchWins = 2;
      leader.locked = true;
      leader.temperament = 'fierce';
      leader.ribbons = ['veteran-10', 'fire-mountain-victor'];
    }
  }
  // Add one extra WX-01 copy so collection & deck look populated.
  const minted = mintInstance(profile, 'wukong', { source: 'pack', now });
  profile = setInstanceXP(minted.profile, minted.instance.uid, 120);
  const extra = profile.instances.find((inst) => inst.uid === minted.instance.uid);
  if (extra) {
    extra.battles = 5;
    extra.wins = 4;
  }
  profile = hydrateProfile(syncCollection(profile), { now });
  assertLocalProfile(profile);

  // Build an active round-1 arena battle snapshot for Shots 2 & 3.
  const started = beginBattle(structuredClone(profile), { kind: 'arena', now });
  const battleProfile = hydrateProfile(started.profile, { now });
  assertLocalProfile(battleProfile);
  const match = createMatch({ mode: 'arena', rng: () => 0.23 });
  match.player = { ...match.player, hp: 12, pills: 12, hand: ['yaoheng', 'qingxiao', 'yanxin', 'cangjiao'], used: [] };
  match.opponent = { ...match.opponent, hp: 12, pills: 12, hand: ['yanxin', 'chiling', 'yaoheng', 'cuixian'], used: [] };
  match.initiative = 'opponent';
  match.pending = {
    announced: 'yanxin',
    aiMove: { cardId: 'yanxin', pills: 2, fury: false },
  };
  const battleSnapshot = {
    version: 5,
    kind: 'arena',
    nodeId: null,
    match,
    encounter: started.encounter || null,
    startedAt: now,
  };

  const leaderCard = profile.instances.find((inst) => inst.uid === leaderUid);
  return {
    profile,
    battleProfile,
    battleSnapshot,
    leaderUid,
    leaderCardId: leaderCard?.cardId || 'qingxiao',
  };
}

export function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      size: { type: 'string', default: DEFAULT_PRESET_ID },
      out: { type: 'string' },
      'include-trading-post': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });
  return values;
}

async function saveOpaqueShot(page, outDir, fileName, preset) {
  await page.evaluate(async () => {
    if (document.fonts?.ready) await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const rawBuf = await page.screenshot({ type: 'png', fullPage: false });
  const opaqueBuf = stripPngAlpha(rawBuf);
  const header = readPngHeader(opaqueBuf);
  assert.equal(header.width, preset.width, `${fileName} width must be ${preset.width}`);
  assert.equal(header.height, preset.height, `${fileName} height must be ${preset.height}`);
  assert.equal(header.colorType, 2, `${fileName} must be opaque RGB PNG (colorType 2)`);

  // Verify DOM constraints on every captured frame (zh-Hant, no forbidden copy, no horizontal overflow).
  const check = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    hasLocalePicker: Boolean(document.getElementById('experience-locale')),
    text: document.body.innerText || '',
  }));
  assert.equal(check.lang, 'zh-Hant', `${fileName}: expected <html lang="zh-Hant">, got ${check.lang}`);
  assert.equal(check.hasLocalePicker, false, `${fileName}: store screenshot must not render #experience-locale`);
  assert.ok(
    check.scrollWidth <= check.clientWidth + 1,
    `${fileName}: horizontal overflow detected (${check.scrollWidth} > ${check.clientWidth})`,
  );
  const forbidden = scanForbiddenScreenshotText(check.text);
  assert.deepEqual(forbidden, [], `${fileName}: forbidden text found in screenshot: ${JSON.stringify(forbidden)}`);

  const dest = path.join(outDir, fileName);
  await writeFile(dest, opaqueBuf);
  return {
    file: fileName,
    bytes: opaqueBuf.length,
    width: header.width,
    height: header.height,
    colorType: header.colorType,
    lang: check.lang,
  };
}

async function createIsolatedContext(browser, base, preset, {
  profile,
  battleSnapshot = null,
  includeTradingPost = false,
  apiOrigin = 'https://mythseal.com',
  errors,
  blockedExternal,
}) {
  const context = await browser.newContext({
    viewport: { width: preset.cssWidth, height: preset.cssHeight },
    deviceScaleFactor: preset.scale,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    locale: 'zh-TW',
  });
  const syntheticUser = { id: '11111111-2222-4333-8444-555555555555', email: 'review-sandbox.invalid' };
  const ledger = includeTradingPost ? createFakeLedger({ starter: true, coins: 420 }) : null;

  await context.addInitScript(({
    seedProfile,
    seedBattle,
    profileKey,
    battleKey,
    now,
    safeTop,
    safeBottom,
    withSession,
  }) => {
    const NativeDate = Date;
    const fixed = new NativeDate(now).getTime();
    globalThis.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixed])); }
      static now() { return fixed; }
    };
    if (!localStorage.getItem('ios-shot.seeded')) {
      localStorage.setItem('ios-shot.seeded', 'true');
      localStorage.setItem(profileKey, JSON.stringify(seedProfile));
      if (seedBattle) localStorage.setItem(battleKey, JSON.stringify(seedBattle));
      else localStorage.removeItem(battleKey);
    }
    const injectSafeArea = () => {
      const target = document.head || document.documentElement;
      if (!target || document.getElementById('ios-shot-safe-area')) return;
      const style = document.createElement('style');
      style.id = 'ios-shot-safe-area';
      style.textContent = `:root { --safe-top: ${safeTop}px; --safe-bottom: ${safeBottom}px; }`;
      target.appendChild(style);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', injectSafeArea, { once: true });
    } else {
      injectSafeArea();
    }
    // Simulated Capacitor bridge matching @capacitor/ios + MythsealSession so store build never hits live network.
    const files = new Map();
    globalThis.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
      Plugins: {
        Filesystem: {
          async readFile({ path: p }) {
            if (!files.has(p)) throw new Error('File does not exist');
            return { data: files.get(p) };
          },
          async writeFile({ path: p, data }) { files.set(p, data); return { uri: `capacitor://${p}` }; },
          async deleteFile({ path: p }) { files.delete(p); return {}; },
        },
        MythsealSession: {
          async get() { return { envelope: withSession ? 'ms1.synthetic-screenshot-session' : null }; },
          async set() { return {}; },
          async clear() { return {}; },
          async signBinding({ challenge }) { return { header: `bk.synthetic.${challenge || '0'}` }; },
        },
      },
    };
  }, {
    seedProfile: profile,
    seedBattle: battleSnapshot,
    profileKey: PROFILE_KEY,
    battleKey: BATTLE_KEY,
    now: FIXED_NOW,
    safeTop: preset.safeTop,
    safeBottom: preset.safeBottom,
    withSession: includeTradingPost,
  });

  const baseOrigin = base.origin;
  const parsedApiOrigin = new URL(apiOrigin).origin;
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === baseOrigin && !url.pathname.startsWith('/api/')) {
      return route.continue();
    }
    const isApiCall = (url.origin === parsedApiOrigin || url.origin === baseOrigin)
      && (url.pathname.startsWith('/api/native/v1/') || url.pathname.startsWith('/api/v1/') || url.pathname.startsWith('/api/v3/'));
    if (!isApiCall) {
      blockedExternal.add(url.origin);
      return route.abort('blockedbyclient');
    }
    const method = req.method();
    const corsHeaders = {
      'access-control-allow-origin': baseOrigin,
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, idempotency-key, mythseal-client, x-mythseal-account, x-mythseal-binding, x-mythseal-presence, x-mythseal-step-up',
      'access-control-expose-headers': 'x-mythseal-session',
    };
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders, body: '' });
    }
    const reply = (body, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store', ...corsHeaders },
      body: JSON.stringify(body),
    });
    const normPath = url.pathname.replace(/^\/api\/native\/v1\//, '/api/v1/');
    if (normPath === '/api/v1/account' && method === 'GET') {
      return reply({
        authenticated: includeTradingPost,
        user: includeTradingPost ? syntheticUser : null,
        emailEnabled: true,
        journeyVersions: [1, 3],
        accountFeatures: {
          deletion: false,
          sessions: false,
          export: false,
          shelf: false,
          tradingPost: includeTradingPost,
        },
      });
    }
    if (/^\/api\/v[13]\/journey$/.test(normPath) && method === 'GET') {
      return reply({ backup: null, revision: 0 });
    }
    if (includeTradingPost && ledger && normPath.startsWith('/api/v1/ledger/')) {
      let body = null;
      try { body = req.postDataJSON(); } catch {}
      const rawHeaders = await req.allHeaders();
      const headers = Object.fromEntries(Object.entries(rawHeaders).map(([k, v]) => [k.toLowerCase(), v]));
      const answer = ledger.handle({ method, path: normPath + url.search, headers, body });
      return route.fulfill({
        status: answer.status,
        contentType: typeof answer.body === 'string' ? 'text/html' : 'application/json',
        headers: { 'cache-control': 'no-store', 'access-control-allow-origin': baseOrigin },
        body: typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
      });
    }
    return reply({ error: { code: 'not_found' } }, 404);
  });

  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) {
      errors.push(`console.error: ${m.text()}`);
    }
  });
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (u.origin === baseOrigin && !u.pathname.startsWith('/api/') && res.status() >= 400) {
      errors.push(`http ${res.status()} ${u.pathname}`);
    }
  });
  return { context, page };
}

async function runCapture(opts) {
  const preset = resolvePreset(opts.size);
  const base = requireLoopbackTargetUrl(opts.url || process.env.GAME_URL);
  const includeTradingPost = Boolean(opts['include-trading-post']);
  const outDir = resolveSafeOutputDir(opts.out, { presetId: preset.id });

  // Verify the served checkout is an actual store build and Stage is absent BEFORE launching Chromium.
  const relRes = await fetch(new URL('/release.json', base));
  if (!relRes.ok) {
    throw new Error(`GET ${new URL('/release.json', base).href} failed (${relRes.status}); build with \`npm run build:ios\` and serve \`dist/\`.`);
  }
  const release = validateStoreReleaseManifest(await relRes.json(), { includeTradingPost });
  const stageRes = await fetch(new URL('/stage.html', base));
  if (stageRes.status !== 404) {
    throw new Error(`Expected /stage.html to return 404 on store build, got ${stageRes.status}.`);
  }

  const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  await mkdir(outDir, { recursive: true });

  const browser = await playwright.chromium.launch({
    headless: true,
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
  });

  const seed = buildScreenshotSeed();
  const errors = [];
  const blockedExternal = new Set();
  const shots = [];
  const apiOrigin = release.apiOrigin || 'https://mythseal.com';

  try {
    // Context A: Home Sanctuary (1), World Map (4), Card Passport (5), WX-01 Market (6).
    const mainCtx = await createIsolatedContext(browser, base, preset, {
      profile: seed.profile,
      includeTradingPost: false,
      apiOrigin,
      errors,
      blockedExternal,
    });
    try {
      const { page } = mainCtx;
      await page.goto(base.href, { waitUntil: 'networkidle' });
      await page.locator('.game-lobby').waitFor();
      shots.push(await saveOpaqueShot(page, outDir, '01-home-sanctuary.png', preset));

      await page.locator('.game-dock [data-action="world"]').click();
      await page.locator('.world-map, .adventure-map, [data-screen="world"], .map-canvas, .world-stage').first().waitFor();
      shots.push(await saveOpaqueShot(page, outDir, '04-world-map-campaign.png', preset));

      await page.locator('.game-dock [data-action="bag"]').click();
      const groupBtn = page.locator(`[data-action="bag-open-group"][data-id="${seed.leaderCardId}"]`).first();
      if (await groupBtn.count()) {
        await clickViewportItem(page, groupBtn);
      }
      const leaderBtn = seed.leaderUid
        ? page.locator(`.bag-grid [data-action="instance-inspect"][data-id="${seed.leaderUid}"]`).first()
        : page.locator('.bag-grid [data-action="instance-inspect"]').first();
      await clickViewportItem(page, leaderBtn);
      await page.locator('.instance-modal[data-viewport-ready="true"]').waitFor();
      const passportTab = page.locator('.instance-modal [role="tab"]', { hasText: '同行記' });
      if (await passportTab.count()) {
        await passportTab.first().click();
      }
      shots.push(await saveOpaqueShot(page, outDir, '05-collection-card-passport.png', preset));
      await page.keyboard.press('Escape');
      await page.locator('.instance-modal').waitFor({ state: 'hidden' });

      await page.locator('.game-dock [data-action="market"]').click();
      await page.locator('[data-action="wx01-odds"], [data-action="buy-pack"]').first().waitFor();
      assert.equal(
        await page.locator('[data-action="trading-post-open"]').count(),
        0,
        'Shot 6 (default non-TP capture) must not expose trading-post-open entry',
      );
      shots.push(await saveOpaqueShot(page, outDir, '06-market-wx01-packs.png', preset));
    } finally {
      await mainCtx.context.close();
    }

    // Context B: Battle Planning (2) & Clash Reveal (3).
    const battleCtx = await createIsolatedContext(browser, base, preset, {
      profile: seed.battleProfile,
      battleSnapshot: seed.battleSnapshot,
      includeTradingPost: false,
      apiOrigin,
      errors,
      blockedExternal,
    });
    try {
      const { page } = battleCtx;
      await page.goto(base.href, { waitUntil: 'networkidle' });
      const resumeBtn = page.locator('[data-action="resume"]').first();
      if (await resumeBtn.count()) await resumeBtn.click();
      await page.locator('#app [data-action="select"][data-side="player"]').first().waitFor();
      await page.locator('#app [data-action="select"][data-side="player"]').first().click();
      const plusBtn = page.locator('#app [data-action="pill-plus"]');
      if (await plusBtn.count()) {
        for (let i = 0; i < 6; i += 1) await plusBtn.click();
      }
      const furyBtn = page.locator('#app [data-action="fury"]');
      if (await furyBtn.count() && await furyBtn.isEnabled()) {
        await furyBtn.click();
      }
      shots.push(await saveOpaqueShot(page, outDir, '02-battle-planning.png', preset));

      await page.locator('#app [data-action="commit"]').click();
      await page.locator('.battle-reveal[data-phase="complete"]').waitFor();
      shots.push(await saveOpaqueShot(page, outDir, '03-battle-clash-reveal.png', preset));
    } finally {
      await battleCtx.context.close();
    }

    // Context C (optional): Shot 7 — Integrated 市集 Trading Post (ONLY when --include-trading-post is passed).
    if (includeTradingPost) {
      const tpCtx = await createIsolatedContext(browser, base, preset, {
        profile: seed.profile,
        includeTradingPost: true,
        apiOrigin,
        errors,
        blockedExternal,
      });
      try {
        const { page } = tpCtx;
        await page.goto(base.href, { waitUntil: 'networkidle' });
        await page.locator('.game-dock [data-action="market"]').click();
        const openBtn = page.locator('[data-action="trading-post-open"]');
        await revealViewportItem(page, openBtn);
        await clickViewportItem(page, openBtn);
        await page.locator('#overlay-root [data-trading-post][aria-busy="false"]').waitFor();
        const stallsTab = page.locator('#overlay-root [role="tab"]', { hasText: '攤位' });
        if (await stallsTab.count()) {
          await stallsTab.first().click();
        }
        shots.push(await saveOpaqueShot(page, outDir, '07-market-trading-post.png', preset));
      } finally {
        await tpCtx.context.close();
      }
    }
  } finally {
    await browser.close();
  }

  shots.sort((a, b) => a.file.localeCompare(b.file));
  assert.deepEqual(errors, [], `Browser errors observed during capture: ${errors.join('; ')}`);

  const manifest = {
    ok: true,
    tool: 'tools/capture-ios-screenshots.mjs',
    preset: preset.id,
    dimensions: `${preset.width}x${preset.height}`,
    orientation: 'portrait',
    storeTarget: release.target,
    buildCommit: release.gitCommit || null,
    includeTradingPost,
    stageAbsentVerified: true,
    shots,
    blockedExternalOrigins: [...blockedExternal],
    limits: 'Captured in headless Chromium against local dist/ store build (not a physical iPhone or WKWebView); owner sign-off required before App Store submission (Decision 22 b).',
  };
  await writeFile(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify(manifest, null, 2));
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      `Usage: GAME_URL=http://127.0.0.1:<port> node tools/capture-ios-screenshots.mjs ` +
      `[--size ${Object.keys(IPHONE_PORTRAIT_PRESETS).join('|')}] [--out <dir>] [--include-trading-post]`,
    );
    return;
  }
  await runCapture(opts);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
