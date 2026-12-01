/** Print identity is presentation only. Never looks up a preferred/active copy. */
import { getCard } from './engine.mjs';
import { getPrintForCard } from './printing-catalogue.mjs';

const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const PRINT_TREATMENTS = Object.freeze({
  base: Object.freeze({ name: '本畫', code: 'BASE', mark: '本' }),
  aa: Object.freeze({ name: '異畫', code: 'AA', mark: '畫' }),
  leader: Object.freeze({ name: '領契', code: 'LAA', mark: '契' }),
  ink: Object.freeze({ name: '墨卷', code: 'INK', mark: '墨' }),
  treasure: Object.freeze({ name: '天工', code: 'TR', mark: '珍' }),
});

// Perimeter-safe SVG ornaments (viewBox 300x400): every stroke stays inside the
// outer bezel or centered crown/sill medallions, never colliding with card copy.
const ORNAMENT_SVG = Object.freeze({
  aa: '<svg viewBox="0 0 300 400" preserveAspectRatio="none"><path d="M4 38V13Q4 4 13 4h25M8 26V12q0-4 4-4h14M262 4h25q9 0 9 9v25M274 8h14q4 0 4 4v14M4 362v25q0 9 9 9h25M8 374v14q0 4 4 4h14M262 396h25q9 0 9-9v-25M274 392h14q4 0 4-4v-14M116 5q17 0 24-2.5q5-1.5 10 2.5q5-4 10-2.5q7 2.5 24 2.5M116 395q17 0 24 2.5q5 1.5 10-2.5q5 4 10 2.5q7-2.5 24-2.5"/><circle cx="150" cy="5.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="150" cy="394.5" r="1.5" fill="currentColor" stroke="none"/></svg>',
  leader: '<svg viewBox="0 0 300 400" preserveAspectRatio="none"><path d="M5 48v304M295 48v304M3 54h6M3 346h6M291 54h6M291 346h6M96 6h36l18-3l18 3h36M106 394h88"/><path d="M144 9l6-5l6 5l-6 5Z" fill="currentColor" stroke="none" opacity=".75"/><path d="M146 394l4-3l4 3l-4 3Z" fill="currentColor" stroke="none" opacity=".65"/></svg>',
  treasure: '<svg viewBox="0 0 300 400" preserveAspectRatio="none"><path d="M5 40V5h35M260 5h35v35M5 360v35h35M260 395h35v-35M9 28V9h19M272 9h19v19M9 372v19h19M272 391h19v-19M5 40h4V28M295 40h-4V28M5 360h4v12M295 360h-4v12M98 6h28c6 0 9-3 15-3c4 0 7 2 9 4.5c2-2.5 5-4.5 9-4.5c6 0 9 3 15 3h28M98 394h28c6 0 9 3 15 3c4 0 7-2 9-4.5c2 2.5 5 4.5 9 4.5c6 0 9-3 15-3h28"/><circle cx="150" cy="148" r="88" stroke-dasharray="2 8" opacity=".32"/></svg>',
});

export function cardPresentation(card, { printId, size = 'detail' } = {}) {
  const identity = typeof card === 'string' ? getCard(card) : card;
  const print = getPrintForCard(identity.id, printId);
  const { src, thumbSrc, columns, rows, index } = print.art;
  const x = columns > 1 ? index % columns / (columns - 1) * 100 : 50;
  const y = rows > 1 ? Math.floor(index / columns) / (rows - 1) * 100 : 35;
  const sizeValue = columns === 1 && rows === 1 ? 'cover' : `${columns * 100}% ${rows * 100}%`;
  const styleFor = image => `background-image:url('${image}');background-position:${x}% ${y}%;background-size:${sizeValue};background-repeat:no-repeat`;
  const chosen = size === 'thumb' && thumbSrc ? thumbSrc : src;
  const thumb = thumbSrc || src;
  return Object.freeze({
    printId: print.id, setId: print.setId, treatment: print.treatment, name: print.name,
    label: `${PRINT_TREATMENTS[print.treatment].name} ${PRINT_TREATMENTS[print.treatment].code} · ${print.name}`,
    artStyle: styleFor(chosen),
    thumbStyle: styleFor(thumb),
  });
}
export const cardArtStyle = (card, options) => cardPresentation(card, options).artStyle;
export const printLabel = (card, options) => cardPresentation(card, options).label;

export function printFrameMarkup(card, options) {
  const print = cardPresentation(card, options), treatment = PRINT_TREATMENTS[print.treatment];
  if (print.treatment === 'base') return '';
  const ornament = ORNAMENT_SVG[print.treatment] || '';
  return `<span class="print-ornament print-ornament-${print.treatment}" aria-hidden="true">${ornament}</span><span class="print-treatment-mark" title="${safe(print.label)}" aria-hidden="true"><span>${treatment.mark}</span><small>${treatment.code}</small></span>`;
}

export function leaderInstance(profile) {
  const instance = profile.instances?.find(item => item.uid === profile.wx01?.leaderInstanceId);
  if (!instance) return null;
  try { return cardPresentation(instance.cardId, { printId: instance.printId }).treatment === 'leader' ? instance : null; }
  catch { return null; }
}

export function leaderPortraitMarkup(profile, { className = 'leader-portrait' } = {}) {
  const instance = leaderInstance(profile);
  if (!instance) return '';
  const presentation = cardPresentation(instance.cardId, { printId: instance.printId, size: 'thumb' });
  return `<button type="button" class="${safe(className)}" data-action="instance-inspect" data-id="${safe(instance.uid)}" data-print-id="${safe(instance.printId)}" aria-label="查看目前領契：${safe(presentation.name)}"><span aria-hidden="true" style="${presentation.artStyle}"></span><i aria-hidden="true">契</i></button>`;
}
