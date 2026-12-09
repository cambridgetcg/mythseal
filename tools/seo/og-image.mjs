/**
 * Reproducible 1200x630 Open Graph / Twitter Card social banner generator
 * using Mythseal's existing artwork and pinned Playwright Chromium.
 * Outputs: assets/og-mythseal.png
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

async function toDataUri(candidates) {
  for (const [relPath, mime] of candidates) {
    const abs = join(ROOT, relPath);
    if (existsSync(abs)) {
      const bytes = await readFile(abs);
      return `data:${mime};base64,${bytes.toString('base64')}`;
    }
  }
  throw new Error(`No candidate artwork found: ${candidates.map(([p]) => p).join(', ')}`);
}

export async function generateOgImage(root = ROOT) {
  const worldMap = await toDataUri([['assets/derived/display/world-map.webp', 'image/webp'], ['assets/world-map.png', 'image/png']]);
  const markSvg = await toDataUri([['assets/mark.svg', 'image/svg+xml']]);
  const wukong = await toDataUri([['assets/derived/display/expansion/wukong-alt.webp', 'image/webp'], ['assets/expansion/wukong-alt.png', 'image/png']]);
  const guanyin = await toDataUri([['assets/derived/display/wx01/guanyin-aa.webp', 'image/webp'], ['assets/wx01/guanyin-aa.png', 'image/png']]);
  const liuer = await toDataUri([['assets/derived/display/wx01/liuer-ink.webp', 'image/webp'], ['assets/wx01/liuer-ink.png', 'image/png']]);

  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background: #091410;
    color: #eee8d6;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Microsoft JhengHei", sans-serif;
    position: relative;
  }
  .bg-map {
    position: absolute;
    inset: 0;
    background: url('${worldMap}') center/cover no-repeat;
    opacity: 0.24;
    filter: saturate(0.75) contrast(1.1);
  }
  .bg-vignette {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(95deg, rgba(8, 19, 15, 0.96) 0%, rgba(8, 19, 15, 0.88) 52%, rgba(8, 19, 15, 0.45) 100%),
      radial-gradient(circle at 78% 50%, rgba(216, 189, 131, 0.14), transparent 52%);
  }
  .frame {
    position: absolute;
    inset: 22px;
    border: 1px solid rgba(216, 189, 131, 0.34);
    border-radius: 4px;
    pointer-events: none;
  }
  .frame:before {
    content: "";
    position: absolute;
    inset: 7px;
    border: 1px solid rgba(216, 189, 131, 0.12);
  }
  .layout {
    position: relative;
    z-index: 2;
    display: grid;
    grid-template-columns: 620px 1fr;
    height: 100%;
    padding: 58px 64px;
    align-items: center;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 24px;
  }
  .brand img { width: 42px; height: 42px; }
  .brand span {
    font-size: 13px;
    letter-spacing: 4px;
    color: #d8bd83;
    text-transform: uppercase;
  }
  h1 {
    font-family: "Songti TC", "Songti SC", "Noto Serif TC", Georgia, serif;
    font-size: 74px;
    font-weight: 500;
    letter-spacing: 8px;
    line-height: 1.1;
    color: #f3ecda;
    margin-bottom: 12px;
  }
  .en-title {
    font-family: Georgia, serif;
    font-size: 28px;
    letter-spacing: 6px;
    color: #d8bd83;
    text-transform: uppercase;
    margin-bottom: 24px;
  }
  .tagline {
    font-size: 21px;
    line-height: 1.65;
    color: #cfd8cc;
    margin-bottom: 28px;
    max-width: 540px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 26px;
  }
  .chip {
    border: 1px solid rgba(216, 189, 131, 0.44);
    background: rgba(16, 32, 25, 0.85);
    color: #ebd39f;
    padding: 7px 14px;
    border-radius: 999px;
    font-size: 14px;
    letter-spacing: 0.6px;
  }
  .url {
    font-size: 16px;
    letter-spacing: 2.5px;
    color: #9aab9e;
  }
  .cards {
    position: relative;
    height: 460px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .ring {
    position: absolute;
    width: 420px;
    height: 420px;
    border-radius: 50%;
    border: 1px solid rgba(216, 189, 131, 0.2);
    box-shadow: 0 0 80px rgba(121, 173, 129, 0.14);
  }
  .ring:after {
    content: "";
    position: absolute;
    inset: 22px;
    border-radius: 50%;
    border: 1px dashed rgba(216, 189, 131, 0.26);
  }
  .card {
    position: absolute;
    width: 224px;
    height: 336px;
    border-radius: 8px;
    border: 2px solid rgba(216, 189, 131, 0.72);
    overflow: hidden;
    background: #102019;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72);
  }
  .card img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .card.left { transform: translate(-115px, 24px) rotate(-13deg) scale(0.88); filter: brightness(0.76); z-index: 1; }
  .card.right { transform: translate(118px, 28px) rotate(13deg) scale(0.88); filter: brightness(0.78); z-index: 1; }
  .card.center { transform: translate(0, -10px) rotate(-2deg) scale(1.04); z-index: 3; border-color: #efd7a1; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.85), 0 0 42px rgba(216, 189, 131, 0.25); }
</style>
</head>
<body>
  <div class="bg-map"></div>
  <div class="bg-vignette"></div>
  <div class="frame"></div>
  <div class="layout">
    <div>
      <div class="brand">
        <img src="${markSvg}" alt="Mythseal">
        <span>FREE BROWSER STRATEGY CARD GAME</span>
      </div>
      <h1>萬象契</h1>
      <div class="en-title">MYTHSEAL</div>
      <p class="tagline">四張戰卡，十二枚仙丹。與千古群英同行。<br>Four-Round Concealed Pill-Bidding TCG in Your Browser.</p>
      <div class="chips">
        <span class="chip">免下載免費遊玩</span>
        <span class="chip">4 Rounds · 12 Pills</span>
        <span class="chip">8 Cards / 25★</span>
        <span class="chip">Non-P2W Fair Arena</span>
      </div>
      <div class="url">MYTHSEAL.COM</div>
    </div>
    <div class="cards">
      <div class="ring"></div>
      <div class="card left"><img src="${guanyin}" alt=""></div>
      <div class="card right"><img src="${liuer}" alt=""></div>
      <div class="card center"><img src="${wukong}" alt=""></div>
    </div>
  </div>
</body>
</html>`;

  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const executablePath = process.env.CHROME_PATH || (existsSync(macChrome) ? macChrome : undefined);
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    const png = await page.screenshot({ type: 'png' });
    const outPath = join(root, 'social/og-mythseal.png');
    await writeFile(outPath, png);
    return { outPath, bytes: png.length };
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await generateOgImage();
  console.log(`Generated ${result.outPath} (${result.bytes} bytes)`);
}
