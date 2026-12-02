/** Decorative, public presentation of the existing Mist Gate encounter. */
import { RULES } from './engine.mjs';

const safe = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const factionColor = value => /^#[\da-f]{3,8}$/i.test(value || '') ? value : '#d8bd83';

const lantern = (compact = false) => {
  const id = compact ? 'ml-s' : 'ml-l';
  return `<svg class="mist-lantern${compact ? ' is-small' : ''}" viewBox="0 0 100 150" fill="none" aria-hidden="true" focusable="false"><defs><radialGradient id="${id}-h" cx="50%" cy="52%" r="50%"><stop offset="0%" stop-color="#f5d482" stop-opacity=".36"/><stop offset="45%" stop-color="#c99a44" stop-opacity=".14"/><stop offset="100%" stop-color="#102622" stop-opacity="0"/></radialGradient><linearGradient id="${id}-p" x1="50" y1="54" x2="50" y2="104" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#7c5b29" stop-opacity=".55"/><stop offset="48%" stop-color="#dfba6d" stop-opacity=".46"/><stop offset="100%" stop-color="#5d4220" stop-opacity=".6"/></linearGradient><radialGradient id="${id}-f" cx="50%" cy="62%" r="52%"><stop offset="0%" stop-color="#fff8d6"/><stop offset="55%" stop-color="#f0c874"/><stop offset="100%" stop-color="#c97b32" stop-opacity=".3"/></radialGradient></defs><ellipse class="mist-lantern-halo" cx="50" cy="78" rx="46" ry="50" fill="url(#${id}-h)"/><path class="mist-lantern-wire" d="M50 0v31M41 41v-5a9 9 0 0 1 18 0v5"/><circle cx="50" cy="31" r="2.2" fill="#d8bd83" opacity=".8"/><path class="mist-lantern-cap" d="M21 48q13-1 16-7h26q3 6 16 7l-4 5H25l-4-5Z"/><path class="mist-lantern-paper" d="M29 53h42l-4 50H33l-4-50Z" fill="url(#${id}-p)"/><path class="mist-lantern-rib" d="m38 53 3 50m9-50v50m12-50-3 50M30 65h40M31 78h38M32 91h36"/><ellipse cx="50" cy="79" rx="13" ry="15" fill="#f7da8d" opacity=".22"/><path class="mist-lantern-flame" d="M50 66c3 7 6 11 4.8 17.5-.9 4.7-8.7 4.7-9.6 0C44 77 47.8 73 50 66Z" fill="url(#${id}-f)"/><path class="mist-lantern-cap" d="M31 103h38l-3 6H34l-3-6Z"/><path class="mist-lantern-wire" d="M50 109v15"/><path d="M46.5 123h7l-1.5 11-2-2.5-2 2.5-1.5-11Z" fill="#a84936" opacity=".88"/><path class="mist-lantern-reflection" d="M26 141h48m-36 4.5h24m-15 3.5h6"/></svg>`;
};

/** The guardian's line on arrival. With 緩渡 (guardian-style.mjs) he hints at his restraint in his
 * own voice, without a number: the exact rule is the plain line, mistGateRuleMarkup. */
export const GENTLE_ARRIVAL_QUOTE = '初渡之局，我出手放輕，你放膽試。';

export function mistGateArrivalMarkup({ returning = false, guardian = null } = {}) {
  return `<section class="mist-arrival" aria-labelledby="mist-arrival-title"><div class="mist-arrival-scene" aria-hidden="true"></div><div class="mist-arrival-copy"><div class="eyebrow">山海第一境 · 出發前整備</div><h2 id="mist-arrival-title">霧隱渡口</h2><p>渡船停在霧中，掌燈人正等你落下第一子。</p><blockquote><span class="mist-guardian-label">守渡弈者</span>「${guardian ? GENTLE_ARRIVAL_QUOTE : returning ? '燈還亮着。這一程，你想怎樣走？' : '不必急着渡河，先看清手中的牌。'}」</blockquote></div><div class="mist-arrival-light" aria-hidden="true"><div class="mist-guide-frame"><img class="mist-guide-portrait" src="assets/derived/display/scenes/ferry-keeper.webp" alt="" width="88" height="131">${lantern(true)}</div><span>一盞燈，候一位弈者。</span></div></section>`;
}

/** The style's exact rule, in the preparation screen's plain voice, or '' without a style. */
export function mistGateRuleMarkup(guardian = null) {
  if (!guardian) return '';
  const cap = guardian.spendCap, fury = cap < RULES.furyCost ? '，不用怒擊' : '';
  return `<span class="mist-guardian-rule" data-guardian-style="${safe(guardian.id)}">${safe(guardian.name)} · 本局守渡弈者每回合至多出 ${safe(cap)} 丹${fury}</span>`;
}

export function mistGateBattleMarkup({ round = 1, initiative = 'player', guardian = null } = {}) {
  const lastRound = Number(round) >= 4;
  const style = guardian ? `${safe(guardian.name)} <span aria-hidden="true">·</span> ` : '';
  return `<aside class="mist-battle-heading" aria-label="霧隱渡口，守渡弈者${guardian ? `，${safe(guardian.name)}` : ''}"><div class="mist-battle-place">${lantern(true)}<div><span>霧隱渡口</span><small>守渡弈者 <span aria-hidden="true">·</span> ${style}AI 對弈</small></div></div><p>${lastRound ? '燈影將盡，這一子留給當下。' : initiative === 'opponent' ? '看清來勢，再決定如何渡河。' : '水面很靜，落子由你。'}</p></aside>`;
}

export function mistGateResonanceMarkup({ factions = [] } = {}) {
  if (!factions.length) return '';
  return `<aside class="mist-resonance" aria-label="原手牌的同族共鳴"><span class="mist-resonance-label">同族共鳴</span><div>${factions.map(faction => `<span class="mist-resonance-faction" style="--resonance-color:${factionColor(faction.color)}"><i aria-hidden="true">${safe(faction.icon)}</i><span><b>${safe(faction.name)}</b><small>${safe(faction.bonus?.label)}</small></span></span>`).join('')}</div><p>原手牌已成共鳴，同族出戰時持續生效。</p></aside>`;
}

export function mistGateResultMarkup({ outcome, firstClear = false, nextName = '' } = {}) {
  const won = outcome === 'win' || outcome === 'player';
  const draw = outcome === 'draw';
  const quote = won ? '這一子，我記下了。前面的路，燈會替你照着。'
    : draw ? '水映兩岸，這一局，各有所得。' : '霧未散，船也還在。歇一息，再來。';
  const route = won && firstClear && nextName ? `霧隱渡口已踏破 · 前往${nextName}`
    : won ? '渡口燈火依舊，隨時可以重遊。' : '調整同行的戰卡，再渡此境。';
  return `<aside class="mist-result-note"><div class="mist-result-lantern" aria-hidden="true"><img class="mist-result-portrait" src="assets/derived/display/scenes/ferry-keeper.thumb.webp" alt="" width="44" height="44"></div><div><span class="mist-guardian-label">守渡弈者</span><p>「${quote}」</p><small>${safe(route)}</small></div></aside>`;
}

export function mistGateRevealMarkup({ round = 1 } = {}) {
  const safeRound = Math.max(1, Math.min(4, Math.floor(Number(round) || 1)));
  return `<div class="mist-reveal-seal" aria-hidden="true"><i></i><span>契</span><i></i></div><p class="mist-reveal-caption">第 ${safeRound} 回合 <span aria-hidden="true">·</span> 雙方已落子</p>`;
}
