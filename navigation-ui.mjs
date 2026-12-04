/** The game shell reads the local journey; navigation and persistence stay in app.mjs. */
import { CARDS, getCard } from './engine.mjs';
import { getActiveDeck, getInstance } from './collection.mjs';
import { NODES, getHeroLevel, getArenaRank, getDailyTasks, getWeeklyTasks, isNodeUnlocked } from './progression.mjs';
import { getWorld, getWorldForNode } from './stories.mjs';
import { cardArtStyle, cardPresentation, leaderInstance, leaderPortraitMarkup } from './card-presentation.mjs';
import { isFirstVisit } from './first-visit.mjs';
import { t, formatNumber } from './i18n.mjs';

export const DESTINATION_ORDER = Object.freeze(['home', 'world', 'arena', 'bag', 'market']);
export const CARDS_TAB_ORDER = Object.freeze(['cards', 'decks', 'codex']);

export function destinationSlot(screen) {
  if (screen === 'battle') return null;
  if (screen === 'collection') return 'bag';
  if (screen === 'account') return 'home';
  return DESTINATION_ORDER.includes(screen) ? screen : 'home';
}

export function resolveNavigationMotion(fromScreen, toScreen, { fromCardsTab = null, toCardsTab = null } = {}) {
  const fromSlot = fromScreen ? destinationSlot(fromScreen) : null;
  const toSlot = toScreen ? destinationSlot(toScreen) : null;
  const fromIndex = fromSlot ? DESTINATION_ORDER.indexOf(fromSlot) : -1;
  const toIndex = toSlot ? DESTINATION_ORDER.indexOf(toSlot) : -1;
  if (!fromScreen || !toScreen) return { kind: 'none', direction: 'none', fromIndex, toIndex };
  if (fromScreen !== 'battle' && toScreen === 'battle') return { kind: 'portal-in', direction: 'forward', fromIndex, toIndex };
  if (fromScreen === 'battle' && toScreen !== 'battle') return { kind: 'portal-out', direction: 'back', fromIndex, toIndex };
  if (fromScreen === 'battle' && toScreen === 'battle') return { kind: 'none', direction: 'none', fromIndex, toIndex };
  if (fromSlot === toSlot) {
    const fromTabIdx = CARDS_TAB_ORDER.indexOf(fromCardsTab);
    const toTabIdx = CARDS_TAB_ORDER.indexOf(toCardsTab);
    if (fromTabIdx >= 0 && toTabIdx >= 0 && fromTabIdx !== toTabIdx) {
      return { kind: 'subtab', direction: toTabIdx > fromTabIdx ? 'forward' : 'back', fromIndex, toIndex };
    }
    return { kind: 'none', direction: 'none', fromIndex, toIndex };
  }
  return { kind: 'lateral', direction: toIndex > fromIndex ? 'forward' : 'back', fromIndex, toIndex };
}

export function countClaimableQuests(profile) {
  if (!profile?.daily) return 0;
  const tasks = getDailyTasks(profile), weekly = getWeeklyTasks(profile);
  return Number(!profile.daily.loginClaimed)
    + [...tasks, ...weekly].filter(task => !task.claimed && task.progress >= task.target).length
    + Number(!profile.daily.arenaChestClaimed && profile.daily.arenaMatches >= 3);
}

/** Quiet, honest signals only for already-earned rewards or an unfinished battle (never nagging red dots). */
export function dockSignals(profile) {
  const none = { active: false, reason: null };
  if (!profile) return Object.fromEntries(DESTINATION_ORDER.map(id => [id, none]));
  const claimable = countClaimableQuests(profile);
  const home = profile.pending ? { active: true, reason: 'pending' }
    : claimable > 0 ? { active: true, reason: 'quests' } : none;
  const westward = getWorld('westward');
  const storyReady = Boolean(westward?.nodeIds?.length && westward.nodeIds.every(id => profile.cleared?.includes(id)));
  const market = storyReady && !profile.wx01?.storyClaimed ? { active: true, reason: 'story-choice' } : none;
  return { home, world: none, arena: none, bag: none, market };
}

const safe = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const number = value => formatNumber(value);
const paths = {
  home: '<path d="m3 11 9-7 9 7M6 10v10h12V10M9 20v-7h6v7M3 21h18"/>',
  world: '<path d="m2 19 7-12 5 8 3-5 5 9H2Z"/><path d="m6 12 3 1 2-2M15 5h4M17 3v4"/>',
  arena: '<path d="m4 3 4 1 11 12-3 3L4 7 4 3ZM3 17l4 4M5 19l4-4M15 9l5-5M17 3l4 1-1 4M15 20l5-5M18 18l3 3"/>',
  bag: '<rect x="7" y="4" width="13" height="17" rx="2"/><path d="M5 17H3V2h13M13.5 8l2.5 4-2.5 4-2.5-4 2.5-4Z"/>',
  market: '<path d="M3 9h18l-2-5H5L3 9ZM5 10v10h14V10M2 20h20M9 20v-6h6v6M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>',
  quests: '<path d="M7 4h12v13a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-1h11v1a3 3 0 0 0 6 0M7 4a2 2 0 0 0-4 0v2h4V4Zm0 2v10M10 8h6M10 11h6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || paths.home}</svg>`;

const coinSvg = '<svg class="wallet-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true" focusable="false"><circle cx="9" cy="9" r="7.2" stroke="currentColor" stroke-width="1.35" fill="currentColor" fill-opacity=".14"/><circle cx="9" cy="9" r="5.1" stroke="currentColor" stroke-opacity=".42" stroke-width=".75"/><rect x="6.7" y="6.7" width="4.6" height="4.6" rx=".6" stroke="currentColor" stroke-width="1.2" fill="#091410"/></svg>';
const dustSvg = '<svg class="wallet-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true" focusable="false"><path d="M9 1.6 11.1 6.9 16.4 9 11.1 11.1 9 16.4 6.9 11.1 1.6 9 6.9 6.9 9 1.6Z" stroke="currentColor" stroke-width="1.2" fill="currentColor" fill-opacity=".22"/><circle cx="9" cy="9" r="1.5" fill="currentColor"/></svg>';

/** T1 (docs/TUTORIAL-T1.md §4): each resource opens its 詞彙 entry. The span keeps the wallet's
 * breakpoints; the button's name starts with its visible text. */
const resourceButton = (id, mark, value, name) => `<span><button type="button" class="game-resource" data-action="glossary" data-id="${id}" aria-label="${safe(t('header.resourceAria', [number(value), name]))}"><span aria-hidden="true">${mark}</span> <b>${number(value)}</b><small>${safe(name)}</small></button></span>`;

export function gameHeaderMarkup({ profile, screen, sound, accountButton }) {
  const battle = screen === 'battle';
  const brand = `<img src="assets/mark.svg" alt=""><span><span class="brand-name">${safe(t('brand.name'))}</span><span class="brand-en">${safe(t('brand.sub'))}</span></span>`;
  if (battle) return `<header class="game-header is-battle"><div class="game-brand">${brand}</div><div class="game-utilities"><button type="button" data-action="rules">${safe(t('header.rules'))}</button><button type="button" class="game-experience" data-action="experience-settings" aria-label="${safe(t('header.settings'))}">☷</button><button type="button" class="game-menu-button" data-action="battle-menu" aria-label="${safe(t('header.battleMenu'))}">☰ <span>${safe(t('header.battleMenu'))}</span></button></div></header>`;
  const lv = getHeroLevel(profile);
  return `<header class="game-header">
    <button type="button" class="game-brand" data-action="home" aria-label="${safe(t('header.homeAria'))}">${brand}</button>
    <div class="game-header-resources wallet" role="group" aria-label="${safe(t('header.resourcesAria'))}">${resourceButton('coins', coinSvg, profile.coins, t('header.coins'))}${resourceButton('dust', dustSvg, profile.dust, t('header.dust'))}</div>
    <div class="game-player">${accountButton}<button type="button" class="game-player-level" data-action="glossary" data-id="hero-level" aria-label="${safe(t('header.levelAria', [lv]))}">${safe(t('header.level', [lv]))}</button></div>
    <button type="button" class="icon-button game-sound game-experience" data-action="experience-settings" aria-label="${safe(t('header.settings'))}" title="${safe(t('header.settings'))}">☷</button>
  </header>`;
}

export function gameDockMarkup(screen, profile = null) {
  if (screen === 'battle') return '';
  const active = destinationSlot(screen) || 'home';
  const activeIndex = Math.max(0, DESTINATION_ORDER.indexOf(active));
  const signals = dockSignals(profile);
  const destinations = [['home', t('dock.home')], ['world', t('dock.world')], ['arena', t('dock.arena')], ['bag', t('dock.bag')], ['market', t('dock.market')]];
  return `<nav class="game-dock" aria-label="${safe(t('dock.aria'))}" data-active-index="${activeIndex}" style="--dock-index:${activeIndex}"><span class="game-dock-rail" aria-hidden="true"></span>${destinations.map(([id, label]) => {
    const signal = signals[id]?.active && active !== id ? signals[id].reason : '';
    return `<button type="button" data-action="${id}" class="game-destination${active === id ? ' is-current' : ''}"${active === id ? ' aria-current="page"' : ''}>${icon(id)}<span>${safe(label)}</span><i class="dock-pip" data-signal="${signal}" aria-hidden="true"></i></button>`;
  }).join('')}</nav>`;
}

export function lobbyMarkup(profile, cardMarkup, selectedNode = profile.location) {
  const deck = getActiveDeck(profile);
  const leader = leaderInstance(profile);
  const leaderBanner = leader ? `<div class="lobby-leader">${leaderPortraitMarkup(profile)}<div><span>${safe(t('lobby.leaderRole'))}</span><b>${safe(cardPresentation(leader.cardId, { printId: leader.printId }).name)}</b></div><button type="button" class="text-button" data-action="instance-inspect" data-id="${safe(leader.uid)}">${safe(t('lobby.view'))}</button></div>` : '';
  const instances = (deck?.instanceIds || []).map(uid => getInstance(profile, uid));
  const stars = instances.reduce((total, instance) => total + getCard(instance.cardId).stars, 0);
  const selected = NODES.find(item => item.id === selectedNode) || NODES.find(item => item.id === profile.location) || NODES[0];
  const world = getWorldForNode(profile.pending?.nodeId || selected.id);
  const nodes = world.nodeIds.map(id => NODES.find(item => item.id === id));
  const node = NODES.find(item => item.id === profile.pending?.nodeId)
    || nodes.find(item => !profile.cleared.includes(item.id) && isNodeUnlocked(profile, item.id))
    || nodes.find(item => item.id === selected.id) || nodes[0];
  const nodeIndex = nodes.indexOf(node), completed = nodes.filter(item => profile.cleared.includes(item.id)).length;
  const rank = getArenaRank(profile);
  const claimable = countClaimableQuests(profile);
  const ownedRoles = CARDS.filter(card => profile.inventory[card.id] > 0).length;
  const firstVisit = isFirstVisit(profile);
  const pendingKind = { arena: '問道擂台', practice: '自由切磋' }[profile.pending?.kind];
  const title = pendingKind || node.name;
  const blocked = !profile.pending && !isNodeUnlocked(profile, node.id);
  const subtitle = profile.pending ? t('lobby.pendingSubtitle') : node.description;
  const backdropUrl = world.id === 'shanhai' ? 'assets/derived/display/scenes/sanctuary.webp' : world.map;
  const deckName = deck?.name || t('lobby.deckUnset');
  return `<main class="game-lobby scene-lobby screen-enter" data-viewport-surface aria-labelledby="lobby-title">
    <div class="lobby-arrival"><div><span class="lobby-kicker">${t('lobby.kicker', [getHeroLevel(profile)])}</span><h1 id="lobby-title">${safe(firstVisit ? t('lobby.greetingFirst') : t('lobby.greetingReturn'))}</h1></div><button type="button" class="lobby-quest" data-action="quests">${icon('quests')}<span>${safe(t('lobby.quests'))}<small>${safe(claimable ? t('lobby.questsClaimable', [claimable]) : t('lobby.questsQuiet'))}</small></span>${claimable ? `<b class="lobby-quest-count" aria-label="${safe(t('lobby.questsClaimable', [claimable]))}">${claimable}</b>` : ''}</button></div>
    <section class="lobby-realm" aria-labelledby="lobby-realm-title">
      <div class="lobby-landscape lobby-story-landscape" style="--lobby-story-map:url('${backdropUrl}')" aria-hidden="true"></div>
      <div class="lobby-sanctuary-glow" aria-hidden="true"></div>
      <div class="lobby-realm-art"><div class="lobby-halo" aria-hidden="true"></div><div class="lobby-card-fan" aria-label="${safe(t('lobby.cardFanAria'))}">${instances.slice(0, 3).map(instance => cardMarkup(getCard(instance.cardId), { small: true, action: 'instance-inspect', instanceId: instance.uid, printId: instance.printId })).join('')}</div><span class="lobby-art-caption">${safe(deck?.name || t('lobby.deckFallback'))} <span aria-hidden="true">·</span> ${safe(t('lobby.artCaptionSuffix'))}</span></div>
      <div class="lobby-route"><div class="lobby-location"><span class="lobby-route-seal" aria-hidden="true">${profile.pending ? '弈' : '旅'}</span><span>${profile.pending ? safe(t('lobby.pendingTag')) : completed === nodes.length ? safe(t('lobby.worldComplete', [world.name])) : safe(t('lobby.worldStage', [world.name, nodeIndex + 1]))}</span></div><h2 id="lobby-realm-title">${safe(title)}</h2><p>${safe(subtitle)}</p><button type="button" class="primary lobby-continue" data-action="${profile.pending ? 'resume' : blocked ? 'story-unlock' : 'continue-journey'}">${safe(profile.pending ? t('lobby.ctaResume') : blocked ? t('lobby.ctaMistFirst') : firstVisit ? t('lobby.ctaStart') : t('lobby.ctaContinue'))} <span aria-hidden="true">→</span></button><div class="lobby-route-footnote">${safe(profile.pending ? t('lobby.footPending') : blocked ? t('lobby.footBlocked') : t('lobby.footDefault'))}</div></div>
      <div class="lobby-trail" aria-label="${safe(t('lobby.trailAria', [world.name, completed]))}"><span>${safe(t('lobby.trailScroll', [world.name.split(' · ')[0]]))}</span><div class="lobby-trail-marks" aria-hidden="true">${nodes.map(item => `<i class="${profile.cleared.includes(item.id) ? 'is-cleared' : item.id === node.id ? 'is-next' : ''}"></i>`).join('')}</div><b>${completed} <small>/ ${nodes.length}</small></b><div class="lobby-trail-actions"><a id="sanctuary-stage-link" class="text-button stage-portal-link" href="stage.html?mode=map" aria-label="${safe(t('lobby.stagePortalAria'))}"><i class="stage-portal-seal" aria-hidden="true">弈</i><span>${safe(t('lobby.stagePortal'))}</span><span aria-hidden="true">↗</span></a><button type="button" class="text-button" data-action="world">${safe(t('lobby.openMap'))} <span aria-hidden="true">↗</span></button></div></div>
    </section>
    <div class="scene-lobby-companions">${leaderBanner}<button type="button" class="lobby-deck scene-deck-button" data-action="lobby-deck" aria-label="${safe(t('lobby.deckAria', [deckName, instances.length, stars]))}"><span class="scene-deck-portraits" aria-hidden="true">${instances.slice(0,3).map(instance=>`<span class="lobby-card-portrait" aria-hidden="true" data-print-id="${safe(instance.printId || '')}" style="${cardArtStyle(instance.cardId,{printId:instance.printId,size:'thumb'})}"></span>`).join('')}</span><span><small>${safe(t('lobby.deckMeta', [instances.length, stars]))}</small><b>${safe(deckName)}</b></span><span class="scene-deck-link">${safe(t('lobby.deckEdit'))}</span></button></div>
    <div class="lobby-ledger"><span>${safe(t('lobby.ledgerCollection'))} <b>${ownedRoles}<small> / ${CARDS.length}</small></b></span><span>${safe(rank.name)} <b>${number(profile.arena.points)}<small> ${safe(t('lobby.ledgerPoints'))}</small></b></span><button type="button" class="text-button" data-action="rules">${safe(firstVisit ? t('lobby.rulesFirst') : t('lobby.rulesReview'))} <span aria-hidden="true">↗</span></button></div>
  </main>`;
}
