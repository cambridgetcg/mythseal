#!/usr/bin/env node
/**
 * Mythseal unified brand icon & store capsule renderer.
 *
 * Renders all platform icons (macOS/Win/Linux Electron, iOS AppIcon, Android
 * mipmap/adaptive icons) and store capsules (Google Play + Steam) directly from
 * Mythseal's committed vector mark (`assets/mark.svg`) and committed artwork
 * (`assets/derived/...`) using headless Chromium + ffmpeg (rgb24 opaque pass).
 *
 * Outputs stay outside `assets/` (game runtime PNG library remains untouched)
 * and outside `hosting/public-assets.json` (zero impact on web/native bundle size).
 *
 * Usage:
 *   node tools/assets/brand.mjs          # generate all platform icons & store capsules
 *   node tools/assets/brand.mjs --verify # verify all committed outputs exist with exact dimensions & color types
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PLAYWRIGHT_CANDIDATES = [
  process.env.PLAYWRIGHT_MODULE,
  path.join(ROOT, 'node_modules/playwright/index.mjs'),
  '/Users/macair/Games/mythseal-orchard/node_modules/playwright/index.mjs',
].filter(Boolean);

const ANDROID_DENSITIES = [
  { name: 'ldpi', launcher: 36, adaptive: 81 },
  { name: 'mdpi', launcher: 48, adaptive: 108 },
  { name: 'hdpi', launcher: 72, adaptive: 162 },
  { name: 'xhdpi', launcher: 96, adaptive: 216 },
  { name: 'xxhdpi', launcher: 144, adaptive: 324 },
  { name: 'xxxhdpi', launcher: 192, adaptive: 432 },
];

export const BRAND_TARGETS = [
  { path: 'desktop/icons/icon.png', width: 1024, height: 1024, opaque: true, kind: 'master-icon' },
  { path: 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', width: 1024, height: 1024, opaque: true, kind: 'master-icon' },
  { path: 'store-assets/play-icon-512.png', width: 512, height: 512, opaque: true, kind: 'master-icon' },
  { path: 'store-assets/play-feature-1024x500.png', width: 1024, height: 500, opaque: true, kind: 'capsule-wide' },
  { path: 'store-assets/steam-header-920x430.png', width: 920, height: 430, opaque: true, kind: 'capsule-wide' },
  { path: 'store-assets/steam-main-1232x706.png', width: 1232, height: 706, opaque: true, kind: 'capsule-main' },
  { path: 'store-assets/steam-small-462x174.png', width: 462, height: 174, opaque: true, kind: 'capsule-small' },
  { path: 'store-assets/steam-library-600x900.png', width: 600, height: 900, opaque: true, kind: 'capsule-library' },
  ...ANDROID_DENSITIES.flatMap(d => [
    { path: `android/app/src/main/res/mipmap-${d.name}/ic_launcher.png`, width: d.launcher, height: d.launcher, opaque: false, kind: 'android-square' },
    { path: `android/app/src/main/res/mipmap-${d.name}/ic_launcher_round.png`, width: d.launcher, height: d.launcher, opaque: false, kind: 'android-round' },
    { path: `android/app/src/main/res/mipmap-${d.name}/ic_launcher_background.png`, width: d.adaptive, height: d.adaptive, opaque: true, kind: 'android-bg' },
    { path: `android/app/src/main/res/mipmap-${d.name}/ic_launcher_foreground.png`, width: d.adaptive, height: d.adaptive, opaque: true, kind: 'android-fg' },
  ]),
];

function readPngHeader(absPath) {
  const buf = readFileSync(absPath);
  if (buf.length < 26 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`Invalid PNG signature: ${absPath}`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25],
    bytes: buf.length,
  };
}

export function verifyBrandAssets() {
  const findings = [];
  const items = [];
  for (const target of BRAND_TARGETS) {
    const abs = path.join(ROOT, target.path);
    if (!existsSync(abs)) {
      findings.push(`Missing brand asset: ${target.path}`);
      continue;
    }
    const header = readPngHeader(abs);
    if (header.width !== target.width || header.height !== target.height) {
      findings.push(`${target.path}: expected ${target.width}x${target.height}, got ${header.width}x${header.height}`);
    }
    if (target.opaque && header.colorType !== 2) {
      findings.push(`${target.path}: expected RGB opaque PNG (colorType 2), got colorType ${header.colorType}`);
    }
    if (target.path === 'store-assets/play-icon-512.png' && header.bytes > 1024 * 1024) {
      findings.push(`${target.path}: exceeds Google Play 1024 KB icon cap (${header.bytes} B)`);
    }
    items.push({ path: target.path, ...header });
  }
  return { ok: findings.length === 0, count: items.length, expected: BRAND_TARGETS.length, findings, items };
}

function dataUri(relPath, mime) {
  const b64 = readFileSync(path.join(ROOT, relPath)).toString('base64');
  return `data:${mime};base64,${b64}`;
}

function stripAlphaInPlace(absPath) {
  const tmp = `${absPath}.rgb.png`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', absPath, '-pix_fmt', 'rgb24', '-compression_level', '9', tmp]);
  const bytes = readFileSync(tmp);
  writeFileSync(absPath, bytes);
  unlinkSync(tmp);
}

function resizePng(srcPath, destPath, width, height, opaque) {
  mkdirSync(path.dirname(destPath), { recursive: true });
  const args = [
    '-v', 'error', '-y', '-i', srcPath,
    '-vf', `scale=${width}:${height}:flags=lanczos`,
    '-pix_fmt', opaque ? 'rgb24' : 'rgba',
    '-compression_level', '9',
    destPath,
  ];
  execFileSync('ffmpeg', args);
}

function masterIconHtml(markSvg, { shape = 'full', scale = 0.86 } = {}) {
  const radius = shape === 'round' ? '50%' : shape === 'square' ? '22%' : '0';
  const bodyBg = shape === 'full' ? '#0d211a' : 'transparent';
  const tileSize = shape === 'full' ? '100%' : '92%';
  const emblemSvg = markSvg.replace(/<rect[^>]*\/>\s*/g, '');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:100%;height:100%;background:${bodyBg};display:grid;place-items:center;overflow:hidden}
    .tile{position:relative;width:${tileSize};height:${tileSize};border-radius:${radius};overflow:hidden;
      background:
        radial-gradient(circle at 38% 28%, #294c3c 0%, #142c22 44%, #0d211a 78%, #081510 100%);
      display:grid;place-items:center;
      ${shape !== 'full' ? 'box-shadow:inset 0 0 0 8px #d8bd8340;' : ''}
    }
    .tile::before{content:"";position:absolute;inset:0;pointer-events:none;
      background:
        radial-gradient(circle at 50% 44%, #f4dd9e22 0%, transparent 56%),
        repeating-linear-gradient(135deg, #e0c88f08 0 2px, transparent 2px 14px);
    }
    .tile::after{content:"";position:absolute;inset:${shape === 'full' ? '4.5%' : '5%'};border-radius:${shape === 'round' ? '50%' : shape === 'square' ? '18%' : '15%'};
      border:3px solid #d9bf823d;pointer-events:none}
    .mark{position:relative;z-index:2;width:${Math.round(scale * 100)}%;height:${Math.round(scale * 100)}%;display:grid;place-items:center;
      filter:drop-shadow(0 20px 36px #020b08b8)}
    .mark svg{width:100%;height:100%;display:block}
  </style></head><body><div class="tile"><div class="mark">${emblemSvg}</div></div></body></html>`;
}

function androidBgHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{margin:0;padding:0}html,body{width:100%;height:100%;background:#0d211a}
  </style></head><body></body></html>`;
}

function androidFgHtml(markSvg) {
  const emblemSvg = markSvg.replace(/<rect[^>]*\/>\s*/g, '');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:100%;height:100%;display:grid;place-items:center;overflow:hidden;
      background:radial-gradient(circle at 50% 45%, #264838 0%, #132a21 44%, #0d211a 74%)}
    .mark{width:84%;height:84%;display:grid;place-items:center;filter:drop-shadow(0 14px 26px #020b08a6)}
    .mark svg{width:100%;height:100%;display:block}
  </style></head><body><div class="mark">${emblemSvg}</div></body></html>`;
}

function cardSnippet(artUri, { pos = '0% 0%', size = '400% 300%', name, title, rarity, stars, power, dmg, frame = '#d8bd83', ink = false }) {
  return `<div class="mini-card${ink ? ' is-ink' : ''}" style="--frame:${frame}">
    <div class="mini-art" style="background-image:url('${artUri}');background-position:${pos};background-size:${size}"></div>
    <div class="mini-shade"></div>
    <div class="mini-inner"></div>
    <div class="mini-top"><span class="mini-rarity">${rarity}</span><span class="mini-stars">${'✦'.repeat(stars)}</span></div>
    ${ink ? '<span class="mini-ink-seal">墨</span>' : ''}
    <div class="mini-copy">
      <div class="mini-title">${title}</div>
      <div class="mini-name">${name}</div>
      <div class="mini-rule"></div>
      <div class="mini-stats"><span>力 <b>${power}</b></span><span>傷 <b>${dmg}</b></span></div>
    </div>
  </div>`;
}

function capsuleHtml({ kind, width, height, markSvg, worldMapUri, portraitsUri, wukongInkUri }) {
  const isSmall = kind === 'capsule-small';
  const isLibrary = kind === 'capsule-library';
  const isMain = kind === 'capsule-main';
  const cards = [
    cardSnippet(portraitsUri, { pos: '0% 0%', name: '青霄', title: '天門劍主', rarity: '靈', stars: 3, power: 7, dmg: 4, frame: '#b4c9a8' }),
    cardSnippet(wukongInkUri, { pos: '50% 25%', size: 'cover', name: '孫悟空', title: '齊天行者', rarity: '神', stars: 5, power: 7, dmg: 6, frame: '#e5c67e', ink: true }),
    cardSnippet(portraitsUri, { pos: '66.666% 0%', name: '霜璃', title: '九尾問心', rarity: '靈', stars: 3, power: 7, dmg: 3, frame: '#a8b7d4' }),
  ];

  if (isLibrary) {
    return `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0}
      body{width:${width}px;height:${height}px;overflow:hidden;position:relative;color:#f5eedc;
        font-family:'Songti SC','Noto Serif TC','PingFang TC',Georgia,serif;
        background:#091712}
      .bg{position:absolute;inset:0;background:
        radial-gradient(ellipse at 50% 56%, #d9be7c26 0%, transparent 56%),
        linear-gradient(180deg, #091712e6 0%, #0a1c1688 32%, #0a1c1670 64%, #081510f5 100%),
        url('${worldMapUri}') center 44%/cover no-repeat}
      .frame{position:absolute;inset:18px;border:1.5px solid #d9bf8252;border-radius:6px;pointer-events:none}
      .frame::after{content:"";position:absolute;inset:6px;border:1px solid #d9bf8222;border-radius:3px}
      .top{position:relative;z-index:3;display:flex;flex-direction:column;align-items:center;padding-top:54px;text-align:center}
      .seal{width:92px;height:92px;filter:drop-shadow(0 12px 26px #020b08b8)}
      .seal svg{width:100%;height:100%}
      h1{margin-top:18px;font-size:66px;font-weight:500;letter-spacing:14px;padding-left:14px;color:#f7f0df;text-shadow:0 6px 26px #020b08e6}
      .en{margin-top:8px;font:500 17px/1 Georgia,serif;letter-spacing:9px;padding-left:9px;color:#dec689}
      .tag{margin-top:16px;font-size:16px;letter-spacing:4px;color:#c3d1be}
      .stage{position:relative;z-index:3;height:410px;margin-top:26px;display:grid;place-items:center}
      .halo{position:absolute;width:390px;height:390px;border-radius:50%;border:1px solid #e1c78738;
        background:radial-gradient(circle,#e1c7871a,transparent 65%);box-shadow:0 0 0 22px #d8bd8308,0 0 0 23px #d8bd831c}
      .fan{position:relative;width:460px;height:340px}
      .mini-card{position:absolute;width:196px;aspect-ratio:3/4;border-radius:8px;overflow:hidden;border:2px solid var(--frame);
        background:#0e1b15;box-shadow:0 22px 46px #020b08d9;left:50%;top:36px}
      .mini-card:nth-child(1){transform:translateX(-114%) rotate(-12deg)}
      .mini-card:nth-child(3){transform:translateX(14%) rotate(12deg)}
      .mini-card:nth-child(2){width:222px;top:4px;transform:translateX(-50%) rotate(-1.5deg);z-index:3;box-shadow:0 26px 58px #020b08f0}
      .mini-card.is-ink{border-color:#e9cd8a;background:#ece6d5;color:#1b1914}
      .mini-art{position:absolute;inset:4px;border-radius:5px;background-repeat:no-repeat}
      .mini-shade{position:absolute;inset:4px;border-radius:5px;background:linear-gradient(180deg,#06130e66 0,transparent 26%,transparent 52%,#06100ce8 86%,#06100cfa 100%)}
      .mini-card.is-ink .mini-shade{background:linear-gradient(180deg,#ede7d744 0,transparent 24%,transparent 56%,#ece5d4d9 84%,#ece5d4f7 100%)}
      .mini-inner{position:absolute;inset:7px;border:1px solid #f0dca744;border-radius:3px}
      .mini-top{position:absolute;top:12px;left:12px;right:12px;display:flex;justify-content:space-between;align-items:center}
      .mini-rarity{font-size:11px;padding:1px 5px;border:1px solid #e2c88c90;border-radius:2px;background:#0a1912c8;color:#f3dd9f}
      .mini-card.is-ink .mini-rarity{background:#231e16d9;color:#f2dc9f}
      .mini-stars{font-size:9px;letter-spacing:1.5px;color:#efd594;text-shadow:0 1px 4px #000}
      .mini-card.is-ink .mini-stars{color:#7c5e25;text-shadow:none}
      .mini-ink-seal{position:absolute;right:12px;top:30%;padding:4px 5px;border:1.5px solid #963427;background:#8c2d20e8;color:#f7ebd0;font-size:14px;border-radius:2px}
      .mini-copy{position:absolute;left:14px;right:14px;bottom:14px}
      .mini-title{font-size:10px;letter-spacing:2px;color:#d6c89f}
      .mini-card.is-ink .mini-title{color:#5d4f38}
      .mini-name{font-size:28px;letter-spacing:3px;line-height:1.25;margin-top:2px}
      .mini-rule{height:1px;background:linear-gradient(90deg,var(--frame),transparent);margin:7px 0}
      .mini-stats{display:flex;gap:14px;font-size:11px;color:#c9d2be}
      .mini-card.is-ink .mini-stats{color:#4b4335}
      .mini-stats b{font:400 22px/1 Georgia,serif;color:#f6ecd4;margin-left:3px}
      .mini-card.is-ink .mini-stats b{color:#1c1914}
      .bottom{position:absolute;z-index:3;bottom:34px;left:0;right:0;text-align:center;font-size:13px;letter-spacing:5px;color:#cbb886}
    </style></head><body>
      <div class="bg"></div><div class="frame"></div>
      <div class="top"><div class="seal">${markSvg}</div><h1>萬象契</h1><div class="en">MYTHSEAL</div><div class="tag">山海策略對弈 · 四回合定勝負</div></div>
      <div class="stage"><div class="halo"></div><div class="fan">${cards.join('')}</div></div>
      <div class="bottom">四回合暗置仙丹 · 山海萬象入藏</div>
    </body></html>`;
  }

  const cardW = isMain ? 210 : isSmall ? 84 : 154;
  const centerW = isMain ? 236 : isSmall ? 96 : 172;
  const h1Size = isMain ? 76 : isSmall ? 34 : 58;
  const enSize = isMain ? 18 : isSmall ? 10 : 14;
  const sealSize = isMain ? 84 : isSmall ? 46 : 66;
  const padX = isMain ? 74 : isSmall ? 26 : 54;

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{width:${width}px;height:${height}px;overflow:hidden;position:relative;color:#f5eedc;
      font-family:'Songti SC','Noto Serif TC','PingFang TC',Georgia,serif;
      background:#091712;display:grid;grid-template-columns:${isSmall ? '1.15fr .85fr' : '1.02fr .98fr'};align-items:center}
    .bg{position:absolute;inset:0;background:
      radial-gradient(ellipse at 74% 48%, #d9be7c26 0%, transparent 50%),
      linear-gradient(95deg, #081510f5 0%, #0b1e17d9 44%, #0c211955 78%, #091712b8 100%),
      linear-gradient(180deg, #08151040 0%, transparent 30%, #081510cc 100%),
      url('${worldMapUri}') center 44%/cover no-repeat}
    .frame{position:absolute;inset:${isSmall ? 8 : 14}px;border:1px solid #d9bf8244;border-radius:4px;pointer-events:none}
    .copy{position:relative;z-index:3;padding:0 12px 0 ${padX}px}
    .brand-row{display:flex;align-items:center;gap:${isSmall ? 12 : 18}px}
    .seal{width:${sealSize}px;height:${sealSize}px;flex:0 0 auto;filter:drop-shadow(0 8px 20px #020b08b8)}
    .seal svg{width:100%;height:100%}
    h1{font-size:${h1Size}px;font-weight:500;letter-spacing:${isSmall ? 5 : 10}px;line-height:1.12;color:#f7f0df;text-shadow:0 5px 22px #020b08e6}
    .en{margin-top:${isSmall ? 4 : 7}px;font:500 ${enSize}px/1 Georgia,serif;letter-spacing:${isSmall ? 5 : 8}px;color:#dec689}
    .sub{margin-top:${isMain ? 24 : isSmall ? 10 : 18}px;font-size:${isMain ? 20 : isSmall ? 11 : 16}px;letter-spacing:${isSmall ? 2 : 4}px;color:#c7d4c1;line-height:1.6}
    .pills{margin-top:${isMain ? 22 : 14}px;display:${isSmall ? 'none' : 'flex'};gap:10px;flex-wrap:wrap}
    .pills span{padding:5px 12px;border:1px solid #d8bd834d;border-radius:99px;background:#0c2018c8;font-size:${isMain ? 13 : 11}px;letter-spacing:2px;color:#e7d4a2}
    .art{position:relative;z-index:3;height:100%;display:grid;place-items:center}
    .halo{position:absolute;width:${isMain ? 380 : isSmall ? 140 : 270}px;height:${isMain ? 380 : isSmall ? 140 : 270}px;border-radius:50%;
      border:1px solid #e1c78738;background:radial-gradient(circle,#e1c7871a,transparent 65%);box-shadow:0 0 0 18px #d8bd8308,0 0 0 19px #d8bd831a}
    .fan{position:relative;width:100%;height:${isMain ? 360 : isSmall ? 140 : 260}px}
    .mini-card{position:absolute;width:${cardW}px;aspect-ratio:3/4;border-radius:${isSmall ? 5 : 7}px;overflow:hidden;border:${isSmall ? 1.5 : 2}px solid var(--frame);
      background:#0e1b15;box-shadow:0 18px 40px #020b08d9;left:50%;top:${isMain ? 38 : isSmall ? 16 : 26}px}
    .mini-card:nth-child(1){transform:translateX(-114%) rotate(-12deg)}
    .mini-card:nth-child(3){transform:translateX(14%) rotate(12deg)}
    .mini-card:nth-child(2){width:${centerW}px;top:${isMain ? 10 : isSmall ? 6 : 6}px;transform:translateX(-50%) rotate(-1.5deg);z-index:3;box-shadow:0 22px 50px #020b08f0}
    .mini-card.is-ink{border-color:#e9cd8a;background:#ece6d5;color:#1b1914}
    .mini-art{position:absolute;inset:3px;border-radius:4px;background-repeat:no-repeat}
    .mini-shade{position:absolute;inset:3px;border-radius:4px;background:linear-gradient(180deg,#06130e66 0,transparent 26%,transparent 52%,#06100ce8 86%,#06100cfa 100%)}
    .mini-card.is-ink .mini-shade{background:linear-gradient(180deg,#ede7d744 0,transparent 24%,transparent 56%,#ece5d4d9 84%,#ece5d4f7 100%)}
    .mini-inner{position:absolute;inset:6px;border:1px solid #f0dca744;border-radius:2px}
    .mini-top{position:absolute;top:${isSmall ? 6 : 10}px;left:${isSmall ? 6 : 10}px;right:${isSmall ? 6 : 10}px;display:flex;justify-content:space-between;align-items:center}
    .mini-rarity{font-size:${isSmall ? 7 : 10}px;padding:1px ${isSmall ? 3 : 5}px;border:1px solid #e2c88c90;border-radius:2px;background:#0a1912c8;color:#f3dd9f}
    .mini-card.is-ink .mini-rarity{background:#231e16d9;color:#f2dc9f}
    .mini-stars{font-size:${isSmall ? 5 : 8}px;letter-spacing:1px;color:#efd594;text-shadow:0 1px 4px #000}
    .mini-card.is-ink .mini-stars{color:#7c5e25;text-shadow:none}
    .mini-ink-seal{position:absolute;right:${isSmall ? 6 : 10}px;top:29%;padding:${isSmall ? '2px 3px' : '3px 5px'};border:1px solid #963427;background:#8c2d20e8;color:#f7ebd0;font-size:${isSmall ? 8 : 13}px;border-radius:2px}
    .mini-copy{position:absolute;left:${isSmall ? 7 : 12}px;right:${isSmall ? 7 : 12}px;bottom:${isSmall ? 6 : 12}px}
    .mini-title{display:${isSmall ? 'none' : 'block'};font-size:${isMain ? 10 : 8}px;letter-spacing:2px;color:#d6c89f}
    .mini-card.is-ink .mini-title{color:#5d4f38}
    .mini-name{font-size:${isMain ? 28 : isSmall ? 14 : 22}px;letter-spacing:${isSmall ? 1 : 2.5}px;line-height:1.25;margin-top:2px}
    .mini-rule{display:${isSmall ? 'none' : 'block'};height:1px;background:linear-gradient(90deg,var(--frame),transparent);margin:6px 0}
    .mini-stats{display:${isSmall ? 'none' : 'flex'};gap:12px;font-size:${isMain ? 11 : 9}px;color:#c9d2be}
    .mini-card.is-ink .mini-stats{color:#4b4335}
    .mini-stats b{font:400 ${isMain ? 22 : 18}px/1 Georgia,serif;color:#f6ecd4;margin-left:2px}
    .mini-card.is-ink .mini-stats b{color:#1c1914}
  </style></head><body>
    <div class="bg"></div><div class="frame"></div>
    <div class="copy">
      <div class="brand-row"><div class="seal">${markSvg}</div><div><h1>萬象契</h1><div class="en">MYTHSEAL</div></div></div>
      <div class="sub">${isSmall ? '山海策略對弈 · 四回合定勝負' : '四回合暗置仙丹，以謀定勝負。<br>山海萬象同行，無課純粹對弈。'}</div>
      <div class="pills"><span>四回合對弈</span><span>山海典藏畫作</span><span>離線暢玩</span></div>
    </div>
    <div class="art"><div class="halo"></div><div class="fan">${cards.join('')}</div></div>
  </body></html>`;
}

async function loadPlaywright() {
  for (const candidate of PLAYWRIGHT_CANDIDATES) {
    if (existsSync(candidate)) return import(pathToFileURL(candidate).href);
  }
  return import('playwright');
}

async function generateBrandAssets() {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({
    headless: true,
    ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
  });

  const markSvg = readFileSync(path.join(ROOT, 'assets/mark.svg'), 'utf8');
  const worldMapUri = dataUri('assets/derived/display/world-map.webp', 'image/webp');
  const portraitsUri = dataUri('assets/derived/native/portraits.webp', 'image/webp');
  const wukongInkUri = dataUri('assets/derived/display/expansion/wukong-ink.webp', 'image/webp');

  const tmpDir = path.join(ROOT, 'test-results/brand-tmp');
  mkdirSync(tmpDir, { recursive: true });
  mkdirSync(path.join(ROOT, 'store-assets'), { recursive: true });

  try {
    async function renderHtml(html, width, height, destAbs, { opaque = true } = {}) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      mkdirSync(path.dirname(destAbs), { recursive: true });
      await page.screenshot({ path: destAbs, omitBackground: !opaque });
      await ctx.close();
      if (opaque) stripAlphaInPlace(destAbs);
    }

    // 1. Render master 1024x1024 opaque icon (used for desktop, iOS, Play 512)
    const masterIcon = path.join(ROOT, 'desktop/icons/icon.png');
    await renderHtml(masterIconHtml(markSvg, { shape: 'full', scale: 0.88 }), 1024, 1024, masterIcon, { opaque: true });
    const iosIcon = path.join(ROOT, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
    writeFileSync(iosIcon, readFileSync(masterIcon));
    resizePng(masterIcon, path.join(ROOT, 'store-assets/play-icon-512.png'), 512, 512, true);

    // 2. Render Android master square, round, background, foreground & resize to all 6 densities
    const androidSquare512 = path.join(tmpDir, 'android-square-512.png');
    const androidRound512 = path.join(tmpDir, 'android-round-512.png');
    const androidBg432 = path.join(tmpDir, 'android-bg-432.png');
    const androidFg432 = path.join(tmpDir, 'android-fg-432.png');
    await renderHtml(masterIconHtml(markSvg, { shape: 'square', scale: 0.88 }), 512, 512, androidSquare512, { opaque: false });
    await renderHtml(masterIconHtml(markSvg, { shape: 'round', scale: 0.86 }), 512, 512, androidRound512, { opaque: false });
    await renderHtml(androidBgHtml(), 432, 432, androidBg432, { opaque: true });
    await renderHtml(androidFgHtml(markSvg), 432, 432, androidFg432, { opaque: true });

    for (const d of ANDROID_DENSITIES) {
      const dir = path.join(ROOT, `android/app/src/main/res/mipmap-${d.name}`);
      resizePng(androidSquare512, path.join(dir, 'ic_launcher.png'), d.launcher, d.launcher, false);
      resizePng(androidRound512, path.join(dir, 'ic_launcher_round.png'), d.launcher, d.launcher, false);
      resizePng(androidBg432, path.join(dir, 'ic_launcher_background.png'), d.adaptive, d.adaptive, true);
      resizePng(androidFg432, path.join(dir, 'ic_launcher_foreground.png'), d.adaptive, d.adaptive, true);
    }

    // 3. Render Store Capsules (Play Feature + 4 Steam Capsules)
    for (const target of BRAND_TARGETS.filter(t => t.kind.startsWith('capsule-'))) {
      await renderHtml(
        capsuleHtml({ kind: target.kind, width: target.width, height: target.height, markSvg, worldMapUri, portraitsUri, wukongInkUri }),
        target.width,
        target.height,
        path.join(ROOT, target.path),
        { opaque: true },
      );
    }
  } finally {
    await browser.close();
    for (const name of ['android-square-512.png', 'android-round-512.png', 'android-bg-432.png', 'android-fg-432.png']) {
      const p = path.join(tmpDir, name);
      if (existsSync(p)) unlinkSync(p);
    }
  }

  return verifyBrandAssets();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const verifyOnly = process.argv.includes('--verify');
  const result = verifyOnly ? verifyBrandAssets() : await generateBrandAssets();
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
}
