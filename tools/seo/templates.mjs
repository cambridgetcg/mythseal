/**
 * HTML5, JSON-LD, and visual component templates for the Mythseal SEO Engine.
 * Zero client-side JS dependencies; strictly compatible with hosting/_headers CSP.
 */
import { BRAND_EN, BRAND_FULL, BRAND_ZH, OG_IMAGE_URL, SITE_ORIGIN } from './data.mjs';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeJsonLd(object) {
  return JSON.stringify(object, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

export function atlasStyle(art) {
  const src = `/${art.src}`;
  if (art.columns === 1 && art.rows === 1) {
    return `background-image:url('${src}');background-size:cover;background-position:center;`;
  }
  const col = art.index % art.columns;
  const row = Math.floor(art.index / art.columns);
  const x = art.columns > 1 ? (col / (art.columns - 1)) * 100 : 0;
  const y = art.rows > 1 ? (row / (art.rows - 1)) * 100 : 0;
  return `background-image:url('${src}');background-size:${art.columns * 100}% ${art.rows * 100}%;background-position:${x.toFixed(2)}% ${y.toFixed(2)}%;`;
}

export function starsText(count) {
  return '★'.repeat(count);
}

export function breadcrumbSchema(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.path.startsWith('http') ? item.path : `${SITE_ORIGIN}${item.path}`,
    })),
  };
}

export function faqSchema(pairs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: pairs.map(([question, answer]) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: answer,
      },
    })),
  };
}

export function renderCardTile(card, factionMeta) {
  return `<a class="card-tile" href="${card.canonicalPath}">
  <div class="card-thumb" style="${atlasStyle(card.defaultPrint.art)}" aria-hidden="true"></div>
  <div class="card-tile-body">
    <div class="card-tile-head">
      <strong class="card-tile-name">${escapeHtml(card.name)}</strong>
      <span class="card-tile-stats">${card.stars}★ · 力 ${card.power} / 傷 ${card.damage}</span>
    </div>
    <div class="card-tile-meta">${escapeHtml(card.title)} · ${escapeHtml(factionMeta.nameZh)} · ${escapeHtml(card.en.name)}</div>
    <div class="card-tile-skill">${escapeHtml(card.ability.label)}</div>
  </div>
</a>`;
}

export function renderFaqHtml(pairs) {
  return `<dl class="faq-list">${pairs.map(([q, a]) => `<div class="faq-item"><dt>${escapeHtml(q)}</dt><dd>${escapeHtml(a)}</dd></div>`).join('')}</dl>`;
}

export function renderPage({
  lang = 'zh-Hant',
  path,
  title,
  description,
  keywords = '',
  alternates = [],
  breadcrumbs = [],
  jsonLd = [],
  bodyHtml,
  activeNav = '',
}) {
  const isEn = lang === 'en';
  const canonicalUrl = `${SITE_ORIGIN}${path}`;
  const ogLocale = isEn ? 'en_US' : 'zh_TW';
  const ogLocaleAlt = isEn ? 'zh_TW' : 'en_US';

  const navLinks = isEn
    ? [
      { id: 'en-home', href: '/en/', label: 'Overview' },
      { id: 'en-guide', href: '/en/guide/', label: 'Rules' },
      { id: 'en-ur', href: '/en/urban-rivals-alternative/', label: 'vs Urban Rivals' },
      { id: 'cards', href: '/cards/', label: 'All 39 Cards' },
      { id: 'factions', href: '/factions/', label: 'Factions' },
      { id: 'en-fair', href: '/en/fair-play/', label: 'Fair Play & Odds' },
      { id: 'zh-switch', href: '/guide/', label: '繁體中文' },
    ]
    : [
      { id: 'guide', href: '/guide/', label: '玩法攻略' },
      { id: 'shenmoling', href: '/shenmoling/', label: '神魔令精神續作' },
      { id: 'cards', href: '/cards/', label: '萬象圖鑑' },
      { id: 'factions', href: '/factions/', label: '四大陣營' },
      { id: 'worlds', href: '/worlds/', label: '遊歷關卡' },
      { id: 'fair-play', href: '/fair-play/', label: '公平與機率' },
      { id: 'en-switch', href: '/en/', label: 'English' },
    ];

  const allSchemas = [
    ...(breadcrumbs.length > 0 ? [breadcrumbSchema(breadcrumbs)] : []),
    ...jsonLd,
  ];

  const alternateTags = alternates
    .map((alt) => `  <link rel="alternate" hreflang="${escapeHtml(alt.hreflang)}" href="${SITE_ORIGIN}${alt.path}">`)
    .join('\n');

  const crumbsHtml = breadcrumbs.length > 0
    ? `<nav class="crumbs" aria-label="${isEn ? 'Breadcrumb' : '目前位置'}">${breadcrumbs
      .map((item, i) => (i === breadcrumbs.length - 1
        ? `<span aria-current="page">${escapeHtml(item.name)}</span>`
        : `<a href="${item.path}">${escapeHtml(item.name)}</a><span aria-hidden="true">/</span>`))
      .join('')}</nav>`
    : '';

  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#091411">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
${keywords ? `  <meta name="keywords" content="${escapeHtml(keywords)}">\n` : ''}  <meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
  <link rel="canonical" href="${canonicalUrl}">
${alternateTags ? `${alternateTags}\n` : ''}  <meta property="og:site_name" content="${BRAND_FULL}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="${ogLocale}">
  <meta property="og:locale:alternate" content="${ogLocaleAlt}">
  <meta property="og:image" content="${OG_IMAGE_URL}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${BRAND_FULL} — Eastern Mythic Four-Round Bluffing Browser Card Game">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${OG_IMAGE_URL}">
  <link rel="icon" type="image/svg+xml" href="/assets/mark.svg">
  <link rel="stylesheet" href="/seo.css">
${allSchemas.map((schema) => `  <script type="application/ld+json">\n${safeJsonLd(schema)}\n  </script>`).join('\n')}
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand-link" href="/">
        <img src="/assets/mark.svg" alt="${BRAND_ZH} ${BRAND_EN} emblem" width="34" height="34">
        <span>
          <span class="brand-title">${BRAND_ZH}</span>
          <span class="brand-sub">${BRAND_EN}</span>
        </span>
      </a>
      <nav class="top-nav" aria-label="${isEn ? 'Primary Navigation' : '主導覽'}">
        ${navLinks.map((item) => `<a href="${item.href}"${item.id === activeNav ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`).join('\n        ')}
      </nav>
      <a class="play-cta" href="/">${isEn ? 'Play Free Now →' : '立即免費開弈 →'}</a>
    </div>
  </header>

  <main class="wrap">
    ${crumbsHtml}
    ${bodyHtml}
  </main>

  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <h4>${BRAND_FULL}</h4>
          <p>${isEn
    ? 'An original free-to-play browser strategy card game inspired by four-round concealed pill-bidding classics, uniting Shan Hai originals and Chinese literary legends.'
    : '原創東方神話與中華經典網頁策略卡牌遊戲。四張戰卡、十二枚仙丹、四回合明牌暗注，免下載於瀏覽器免費開弈。'}</p>
        </div>
        <div>
          <h4>${isEn ? 'Play & Guides' : '規則與圖鑑'}</h4>
          <ul>
            <li><a href="/">${isEn ? 'Launch Browser Game' : '開始遊玩萬象契'}</a></li>
            <li><a href="/guide/">${isEn ? 'Chinese Rules Guide (繁中)' : '四回合暗丹玩法攻略'}</a></li>
            <li><a href="/en/guide/">English Rules &amp; Strategy Guide</a></li>
            <li><a href="/cards/">${isEn ? 'All 39 Character Cards' : '萬象圖鑑（全 39 角色）'}</a></li>
            <li><a href="/factions/">${isEn ? 'Four Factions Guide' : '四大陣營共鳴攻略'}</a></li>
            <li><a href="/worlds/">${isEn ? 'Worlds & 66 Encounters' : '山海與西遊 66 關遊歷'}</a></li>
          </ul>
        </div>
        <div>
          <h4>${isEn ? 'Comparisons & Fairness' : '專題與透明公開'}</h4>
          <ul>
            <li><a href="/shenmoling/">《神魔令》精神續作對照</a></li>
            <li><a href="/en/urban-rivals-alternative/">Urban Rivals Browser Alternative</a></li>
            <li><a href="/fair-play/">${isEn ? 'Fair Play & Drop Rates (繁中)' : '公平對戰與抽卡機率公開'}</a></li>
            <li><a href="/en/fair-play/">Fair Play &amp; Exact Odds (EN)</a></li>
          </ul>
        </div>
        <div>
          <h4>${isEn ? 'Machine-Readable Discovery' : '搜尋與 AI 索引資源'}</h4>
          <ul>
            <li><a href="/llms.txt">llms.txt (Agent Briefing)</a></li>
            <li><a href="/llms-full.txt">llms-full.txt (Full Knowledge Pack)</a></li>
            <li><a href="/catalog.json">catalog.json (Structured Game Data)</a></li>
            <li><a href="/sitemap.xml">sitemap.xml</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${BRAND_FULL} · mythseal.com</span>
        <span>${isEn ? 'Free to play in browser · No install · No crypto wallet required' : '免下載瀏覽器免費遊玩 · 公平正規化擂台 · 毋須加密錢包'}</span>
      </div>
    </div>
  </footer>
</body>
</html>
`.replace(/[ \t]+$/gm, '');
}
