/** An isolated art study. It never reads or writes a player journey. */
import { getCard, FACTIONS } from './engine.mjs';

const TREATMENTS = Object.freeze([
  { id: 'base', short: '本畫', code: 'BASE', name: '本畫 · 齊天行者', image: null, thumb: null, caption: '細金立界，保留熟悉的第一面。', description: '原有千古群英畫作，配四隅對稱鎏金卡框與煙玉陣營印。赤燼的焰色落在陣營章上。', mark: '本畫' },
  { id: 'alt', short: '異畫', code: 'AA', name: '異畫 · 踏碎凌霄', image: 'assets/derived/display/expansion/wukong-alt.webp', thumb: 'assets/derived/display/expansion/wukong-alt.thumb.webp', caption: '讓一場騰躍，越過畫框。', description: '展開整幅雲海，以退讓至最外緣的流雲角紋收住四角，不遮擋字樣與畫心。', mark: '異畫 AA' },
  { id: 'ink', short: '墨卷', code: 'INK', name: '墨卷 · 大鬧天宮', image: 'assets/derived/display/expansion/wukong-ink.webp', thumb: 'assets/derived/display/expansion/wukong-ink.thumb.webp', caption: '墨色留勢，朱印留名。', description: '以宣紙裝裱、墨線留白與一枚朱砂篆印記下行者力道；黑白之間讓畫面先說話。', mark: '墨卷 INK' },
  { id: 'treasure', short: '天工', code: 'TR', name: '天工 · 定海神珍', image: 'assets/derived/display/expansion/wukong-treasure.webp', thumb: 'assets/derived/display/expansion/wukong-treasure.thumb.webp', caption: '玄漆之上，刻一道西行金痕。', description: '深黑漆面配明清回紋鎖角與如意雲首描金，像一件握在手中的藏品；光落在邊緣，畫作仍是主角。', mark: '天工 TR' },
]);

const GENERATION_STUDIES = Object.freeze([
  {
    id: 'qingxiao-aa', cardId: 'qingxiao', rarity: 'rare', treatment: 'alt',
    sceneTitle: '劍問晴空', image: 'assets/derived/display/studies/qingxiao-aa.webp',
    reference: 'assets/portraits.png · 格 0',
    note: '山海原創異畫試作：以岩彩絹本質感重釋原圖集青霄，頂部留雲霧安全區、底部留青石與淡霧承載字樣。',
  },
  {
    id: 'nezha-ink', cardId: 'nezha', rarity: 'rare', treatment: 'ink',
    sceneTitle: '蓮火化身', image: 'assets/derived/display/studies/nezha-ink.webp',
    reference: 'assets/classics.png · 格 9',
    note: '封神墨卷試作：保留千古群英哪吒神韻，以宣紙焦墨與克制朱砂描繪鬧海、蓮花化身與風火輪三組留白分鏡。',
  },
  {
    id: 'duying-tr', cardId: 'duying', rarity: 'epic', treatment: 'treasure',
    sceneTitle: '孤燈照渡', image: 'assets/derived/display/studies/duying-tr.webp',
    reference: 'assets/portraits.png · 格 6',
    note: '山海天工試作：以描金黑漆與嵌玉青巒詮釋渡影，水面玄漆反光自然留出底部文字空間，與回紋金框渾然一體。',
  },
]);

const RARITIES = Object.freeze({ common: { name: '凡品', mark: '○' }, rare: { name: '靈品', mark: '◇' }, epic: { name: '神品', mark: '✦' } });
const hero = getCard('wukong');
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const treatmentFor = id => TREATMENTS.find(t => t.id === id) || TREATMENTS[0];
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let selected = 'base';
let finish = 'ink';
let phase = 'sealed';
let revealed = new Set();
let revealEffects = new Set();
let studyMode = Object.fromEntries(GENERATION_STUDIES.map(study => [study.id, 'study']));
let timers = [];

// Perimeter-safe 5:7 SVG ornaments: all strokes stay outside text safe zones.
const cloudCorners = `<svg class="card-clouds" viewBox="0 0 300 420" preserveAspectRatio="none" aria-hidden="true"><path d="M4 40V13Q4 4 13 4h26M8 27V12q0-4 4-4h14M261 4h26q9 0 9 9v27M274 8h14q4 0 4 4v15M4 380v27q0 9 9 9h26M8 393v15q0 4 4 4h14M261 416h26q9 0 9-9v-27M274 412h14q4 0 4-4v-15M116 5.5q17 0 24-2.5q5-1.5 10 2.5q5-4 10-2.5q7 2.5 24 2.5M116 414.5q17 0 24 2.5q5 1.5 10-2.5q5 4 10 2.5q7-2.5 24-2.5"/><circle cx="150" cy="6" r="1.6" fill="currentColor" stroke="none"/><circle cx="150" cy="414" r="1.6" fill="currentColor" stroke="none"/></svg>`;
const engraving = `<svg class="card-engraving" viewBox="0 0 300 420" preserveAspectRatio="none" aria-hidden="true"><path d="M5 42V5h37M258 5h37v37M5 378v37h37M258 415h37v-37M9 28V9h19M272 9h19v19M9 392v19h19M272 411h19v-19M5 42h4V28M295 42h-4V28M5 378h4v14M295 378h-4v14M98 6h28c6 0 9-3 15-3c4 0 7 2 9 4.5c2-2.5 5-4.5 9-4.5c6 0 9 3 15 3h28M98 414h28c6 0 9 3 15 3c4 0 7-2 9-4.5c2 2.5 5 4.5 9 4.5c6 0 9-3 15-3h28"/><circle cx="150" cy="162" r="88"/><circle cx="150" cy="162" r="95" stroke-dasharray="2 8"/></svg>`;

function cardMarkup(card, treatment = 'base', { rarity = 'epic', mini = false, thumb = false, image = undefined, subtitle = undefined } = {}) {
  const art = treatmentFor(treatment), rank = RARITIES[rarity], faction = FACTIONS[card.faction];
  const src = image !== undefined ? image : (thumb && art.thumb ? art.thumb : art.image);
  const atlasFile = card.artSet === 'classics' ? 'assets/derived/native/classics.webp' : 'assets/derived/native/portraits.webp';
  const portrait = src
    ? `<img class="collector-art" src="${safe(src)}" alt="" decoding="async">`
    : `<div class="collector-art atlas-art" style="background-image:url('${atlasFile}');background-position:${card.art % 4 / 3 * 100}% ${Math.floor(card.art / 4) / 2 * 100}%" aria-hidden="true"></div>`;
  const titleText = subtitle || card.title;
  return `<article class="collector-card treatment-${treatment} rarity-${rarity}${mini ? ' is-mini' : ''}" data-card-id="${card.id}" data-treatment="${treatment}" data-rarity="${rarity}" style="--faction:${faction.color}" aria-label="${safe(card.name)}，${rank.name}，${art.mark}，${card.stars} 星，力量 ${card.power}，傷害 ${card.damage}，${safe(card.ability.label)}">
    ${portrait}<div class="card-shade" aria-hidden="true"></div>${treatment === 'alt' ? cloudCorners : treatment === 'treasure' ? engraving : ''}
    <div class="collector-top"><span class="collector-faction"><i aria-hidden="true">${faction.icon}</i>${faction.name}</span><span class="collector-stars" aria-label="${card.stars} 星">${'★'.repeat(card.stars)}</span></div>
    ${treatment === 'ink' ? '<span class="ink-seal" aria-hidden="true">墨<br>卷</span>' : ''}
    <div class="collector-print"><span class="collector-title">${safe(titleText)}</span><h3>${safe(card.name)}</h3><div class="collector-stats"><span><small>力量</small><b data-card-power>${card.power}</b></span><span><small>傷害</small><b data-card-damage>${card.damage}</b></span></div><p class="collector-ability" data-ability="${card.ability.type}">${safe(card.ability.label)}</p><div class="collector-foot"><span>${rank.mark} ${rank.name}</span><span>${art.mark}</span></div></div>
  </article>`;
}

function renderTreatment() {
  const art = treatmentFor(selected);
  document.querySelector('#hero-card').innerHTML = cardMarkup(hero, selected);
  document.querySelector('#hero-caption').textContent = art.caption;
  document.querySelector('#treatment-index').textContent = `0${TREATMENTS.indexOf(art) + 1} / ${art.code}`;
  document.querySelector('#treatment-title').textContent = art.name;
  document.querySelector('#treatment-description').textContent = art.description;
  document.querySelector('#treatment-tag').textContent = art.mark;
  for (const button of document.querySelectorAll('[data-action="select-treatment"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.id === selected));
  }
}

function renderStudies() {
  const grid = document.querySelector('#generation-studies-grid');
  if (!grid) return;
  grid.innerHTML = GENERATION_STUDIES.map(study => {
    const card = getCard(study.cardId);
    const showingStudy = studyMode[study.id] !== 'base';
    const treatment = showingStudy ? study.treatment : 'base';
    const art = treatmentFor(study.treatment);
    return `<article class="study-card-entry">
      <div class="study-card-stage">${cardMarkup(card, treatment, {
        rarity: study.rarity,
        image: showingStudy ? study.image : null,
        subtitle: showingStudy ? study.sceneTitle : card.title,
      })}</div>
      <div class="study-card-meta">
        <div class="study-card-head">
          <h3>${safe(card.name)} <span>· ${safe(study.sceneTitle)}</span></h3>
          <span class="study-ref-tag">${art.mark}</span>
        </div>
        <p>${safe(study.note)}</p>
        <div class="study-card-controls">
          <span class="study-ref-path">參考原畫：${safe(study.reference)}</span>
          <div class="study-toggle" role="group" aria-label="切換${safe(card.name)}原畫與新製試作">
            <button type="button" data-action="toggle-study" data-study="${study.id}" data-mode="base" aria-pressed="${!showingStudy}">本畫</button>
            <button type="button" data-action="toggle-study" data-study="${study.id}" data-mode="study" aria-pressed="${showingStudy}">${art.short}</button>
          </div>
        </div>
      </div>
    </article>`;
  }).join('');
}

function renderSamples() {
  document.querySelector('#treatment-picker').innerHTML = TREATMENTS.map(art => `<button type="button" class="treatment-choice" data-action="select-treatment" data-id="${art.id}" aria-pressed="${art.id === selected}" aria-label="查看孫悟空${art.mark}"><span class="treatment-thumb" aria-hidden="true">${cardMarkup(hero, art.id, { mini: true, thumb: true })}</span><span class="treatment-choice-name">${art.short}<small>${art.code}</small></span><span class="treatment-check" aria-hidden="true">✓</span></button>`).join('');
  document.querySelector('#rarity-samples').innerHTML = [['kongzi', 'common'], ['guanyu', 'rare'], ['wukong', 'epic']].map(([id, rarity]) => `<figure class="rarity-sample">${cardMarkup(getCard(id), 'base', { rarity, mini: true })}<figcaption><b>${getCard(id).name}</b><span class="rarity-label rarity-${rarity}">${RARITIES[rarity].mark} ${RARITIES[rarity].name}</span></figcaption></figure>`).join('');
}

function cancelTimers() {
  timers.forEach(clearTimeout);
  timers = [];
}
function schedule(callback, delay) {
  timers.push(setTimeout(callback, delay));
}
function announce(message) {
  document.querySelector('#atelier-announcer').textContent = message;
}
function currentCards() { return ['base', 'alt', finish]; }

function renderDemo() {
  const demo = document.querySelector('#booster-demo');
  demo.dataset.phase = phase;
  document.querySelector('#booster-scene').hidden = !['sealed', 'opening'].includes(phase);
  document.querySelector('[data-action="open-pack"]').disabled = phase === 'opening';
  const cards = document.querySelector('#demo-cards');
  cards.hidden = !['ready', 'complete'].includes(phase);
  cards.innerHTML = currentCards().map((treatment, index) => {
    const shown = revealed.has(index), art = treatmentFor(treatment);
    return `<div class="demo-slot${shown ? ' is-revealed' : ''}${revealEffects.has(index) ? ' just-revealed' : ''}" data-slot="${index}"><div class="demo-card-face"${shown ? '' : ' hidden'}>${cardMarkup(hero, treatment, { mini: true })}</div><button type="button" class="demo-card-back" data-action="reveal-card" data-index="${index}" aria-label="揭開第 ${index + 1} 張固定展示卡"${shown ? ' hidden' : ''}><span class="back-rim" aria-hidden="true"></span><span class="back-symbol" aria-hidden="true">契</span><span class="back-index">${['壹', '貳', '參'][index]}<small>按下揭曉</small></span></button><div class="demo-card-label"><b>${shown ? `${hero.name} · ${art.short}` : `第 ${index + 1} 張`}</b><span>${shown ? `✦ 神品 · ${art.code}` : '固定展示 · 待揭曉'}</span></div></div>`;
  }).join('');
  document.querySelector('[data-action="skip-demo"]').hidden = !['sealed', 'opening'].includes(phase);
  document.querySelector('[data-action="reveal-all"]').hidden = phase !== 'ready';
  document.querySelector('[data-action="reset-demo"]').hidden = !['ready', 'complete'].includes(phase);
  document.querySelector('#demo-status').textContent = phase === 'sealed' ? '封存待啟 · 固定展示 3 張' : phase === 'opening' ? '封印漸開，行者將至。' : phase === 'ready' ? `已翻開 ${revealed.size} / 3 張 · 請按卡背逐張揭曉` : '三面相逢 · 展示完畢，未加入背包';
}

function finishDemo({ focus = false } = {}) {
  const keepFocus = focus || document.querySelector('#booster-demo').contains(document.activeElement);
  cancelTimers();
  revealed = new Set([0, 1, 2]);
  revealEffects = new Set();
  phase = 'complete';
  renderDemo();
  if (keepFocus) document.querySelector('[data-action="reset-demo"]').focus({ preventScroll: true });
}
function resetDemo({ focus = false } = {}) {
  cancelTimers();
  phase = 'sealed';
  revealed = new Set();
  revealEffects = new Set();
  renderDemo();
  if (focus) document.querySelector('[data-action="open-pack"]').focus({ preventScroll: true });
}
function openDemo() {
  if (phase !== 'sealed') return;
  if (motion.matches) return finishDemo({ focus: true });
  phase = 'opening';
  renderDemo();
  document.querySelector('[data-action="skip-demo"]').focus({ preventScroll: true });
  schedule(() => { document.querySelector('#booster-demo').dataset.phase = 'unsealed'; }, 160);
  schedule(() => {
    phase = 'ready';
    renderDemo();
    document.querySelector('[data-action="reveal-card"]').focus({ preventScroll: true });
  }, 300);
}
function revealCard(index) {
  if (phase !== 'ready' || ![0, 1, 2].includes(index) || revealed.has(index)) return;
  revealed.add(index);
  revealEffects = motion.matches ? new Set() : new Set([index]);
  if (revealed.size === 3) phase = 'complete';
  renderDemo();
  announce(`第 ${index + 1} 張：孫悟空，神品，${treatmentFor(currentCards()[index]).mark}。展示用，未加入背包。`);
  const next = document.querySelector('[data-action="reveal-card"]:not([hidden])') || document.querySelector('[data-action="reset-demo"]');
  next.focus({ preventScroll: true });
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const { action, id, index, study, mode } = button.dataset;
  if (action === 'select-treatment') {
    if (!TREATMENTS.some(art => art.id === id) || selected === id) return;
    selected = id;
    renderTreatment();
  } else if (action === 'toggle-study') {
    if (!Object.hasOwn(studyMode, study) || !['base', 'study'].includes(mode) || studyMode[study] === mode) return;
    studyMode[study] = mode;
    renderStudies();
    const target = document.querySelector(`[data-action="toggle-study"][data-study="${study}"][data-mode="${mode}"]`);
    if (target) target.focus({ preventScroll: true });
  } else if (action === 'open-pack') openDemo();
  else if (action === 'skip-demo' || action === 'reveal-all') finishDemo({ focus: true });
  else if (action === 'reveal-card') revealCard(Number(index));
  else if (action === 'reset-demo') resetDemo({ focus: true });
});
document.querySelector('.finish-picker').addEventListener('change', event => {
  if (!['ink', 'treasure'].includes(event.target.value)) return;
  finish = event.target.value;
  resetDemo();
  announce(`第三張展示已改為${treatmentFor(finish).mark}。秘匣重新封存，內容固定。`);
});
motion.addEventListener('change', () => {
  if (motion.matches && ['opening', 'ready'].includes(phase)) finishDemo();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && phase === 'opening') finishDemo();
});
window.addEventListener('pagehide', () => {
  if (phase === 'opening') finishDemo();
  else cancelTimers();
});

renderSamples();
renderTreatment();
renderDemo();
renderStudies();
