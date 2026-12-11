/**
 * The Stage sandbox: what /stage.html may remember, and the rulesets its duel offers.
 *
 * The owner decided on 2026-12-09 (docs/GAME-DESIGN-V070.md §12, Decision 2 (a)) that the Stage
 * is a sandbox that writes nothing to the real journey, stats or clears. The Stage may read the
 * player's journey to offer their collection and deck. Everything it records (packs opened on
 * the Stage, Stage coins, practice matches, atlas clears, Stage cosmetics, its own deck, its
 * ruleset, its language and the guide's form) lives in one Stage-only record under SANDBOX_KEY.
 *
 * This module is the only Stage code that touches storage. It imports none of the Sanctuary's
 * save writers (profile-store.mjs, local-commands.mjs, cloud-save.mjs, command-ledger.mjs), and
 * it reads the journey through a view that has no write methods. It is free of the DOM and
 * PixiJS so node --test can exercise every write path (tests/stage-sandbox.test.mjs).
 */
import { RULES, CARDS, getCard, validateDeck } from '../engine.mjs';
import { PROFILE_KEY, createProfile, hydrateProfile } from '../progression.mjs';
import { getActiveDeck } from '../collection.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { localesFor } from '../i18n.mjs';
import { STAGE_PALETTES, CARD_SLEEVES, PALETTE_ORDER, SLEEVE_ORDER } from './palettes.mjs';

/** The one storage key the Stage writes. Deliberately outside the Sanctuary's shanhai.* keys. */
export const SANDBOX_KEY = 'mythseal-stage-sandbox-v1';
export const SANDBOX_VERSION = 1;

/** Journey keys the Stage may read (newest first). It never writes any of them. */
export const JOURNEY_READ_KEYS = Object.freeze([PROFILE_KEY, 'shanhai.profile.v4', 'shanhai.profile.v3', 'shanhai.profile.v2']);

/** Sanctuary comfort key read through the read-only storage view (never written by Stage). */
export const SANCTUARY_EXPERIENCE_KEY = 'shanhai.experience.v1';

/** Valid Stage comfort preference values (C7 calm-by-default with opt-in full motion). */
export const STAGE_MOTION_MODES = Object.freeze(['calm', 'full', 'reduce']);
export const STAGE_PACE_MODES = Object.freeze(['normal', 'fast']);
export const DEFAULT_STAGE_COMFORT = Object.freeze({ sound: false, motion: 'calm', pace: 'normal' });

/** Practice rewards, paid in Stage coins that exist only in the sandbox. */
export const STAGE_PRACTICE_COINS = Object.freeze({ win: 60, loss: 20 });

/**
 * The Stage's languages, in the order the L key cycles them. They follow LOCALE_SCOPE in i18n.mjs
 * (Decision 27 (b)): on the web, 繁體中文 plus English and 简体中文 as a labelled preview.
 */
export const STAGE_LOCALES = localesFor();

/** The language after `current` in the Stage's cycle; an unknown one starts it again. */
export function nextStageLocale(current) {
  const index = STAGE_LOCALES.indexOf(current);
  return STAGE_LOCALES[(index + 1) % STAGE_LOCALES.length];
}

const LIMIT = 1_000_000_000;
const MAX_PRINT_ENTRIES = 1024;
const MAX_CLEARS = 256;
const MAX_ID_LENGTH = 64;
const CHRONICLER_FORMS = Object.freeze(['lantern', 'piying', 'crane']);
const CARD_IDS = new Set(CARDS.map(card => card.id));
const TREATMENT_RANK = Object.freeze({ ink: 4, treasure: 3, leader: 2, aa: 1, base: 0 });

/**
 * The duel's rulesets (Decision 19 (a), 2026-12-09). Classic is the game's own rules from
 * engine.mjs and is the default. The lab ruleset is an opt-in experiment kept on the Stage:
 * it is not in engine.mjs or DESIGN.md, and nothing outside the Stage plays it.
 */
export const STAGE_RULESETS = Object.freeze({
  classic: Object.freeze({
    key: 'classic', experimental: false,
    life: RULES.life, rounds: RULES.rounds, deckSize: RULES.deckSize, starLimit: RULES.starLimit,
    handSize: 4, startPills: RULES.pills, dripPills: 0,
  }),
  lab: Object.freeze({
    key: 'lab', experimental: true,
    life: RULES.life, rounds: RULES.rounds, deckSize: RULES.deckSize, starLimit: RULES.starLimit,
    handSize: 5, startPills: 6, dripPills: 2,
  }),
});
export const DEFAULT_RULESET = 'classic';

export function resolveRuleset(key) {
  return Object.hasOwn(STAGE_RULESETS, key) ? STAGE_RULESETS[key] : STAGE_RULESETS[DEFAULT_RULESET];
}

/**
 * Applies a ruleset to a fresh engine.mjs match. Classic returns the match untouched. The lab
 * ruleset deals one extra card from each deck (draw 5, play 4), starts both sides at 6 pills and
 * recomputes initiative from the five-card hands. Randomness is injectable.
 */
export function applyRuleset(match, ruleset, { playerDeck, opponentDeck, rng = Math.random } = {}) {
  const rules = resolveRuleset(ruleset?.key ?? ruleset);
  if (!rules.experimental) return match;
  const pickExtra = (deck, hand) => {
    const pool = (deck || []).filter(id => !hand.includes(id));
    return pool.length ? pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))] : null;
  };
  if (rules.handSize > match.player.hand.length) {
    const extraPlayer = pickExtra(playerDeck, match.player.hand);
    const extraOpponent = pickExtra(opponentDeck, match.opponent.hand);
    if (extraPlayer) match.player.hand.push(extraPlayer);
    if (extraOpponent) match.opponent.hand.push(extraOpponent);
    const stars = hand => hand.reduce((sum, id) => sum + getCard(id).stars, 0);
    const diff = stars(match.player.hand) - stars(match.opponent.hand);
    match.initiative = diff === 0 ? (rng() < 0.5 ? 'player' : 'opponent') : (diff > 0 ? 'player' : 'opponent');
  }
  if (rules.startPills !== RULES.pills) {
    match.player.pills = rules.startPills;
    match.opponent.pills = rules.startPills;
  }
  return match;
}

/** Pills a side gains between rounds under a ruleset, capped at the engine's maximum. */
export function rulesetDrip(ruleset, currentPills) {
  const rules = resolveRuleset(ruleset?.key ?? ruleset);
  if (!rules.dripPills) return 0;
  return Math.max(0, Math.min(RULES.pills, currentPills + rules.dripPills) - currentPills);
}

/**
 * The rarest-pack showcase is a developer tool. It is offered only when the page URL carries
 * an explicit dev flag (?dev, ?dev=1 or ?dev=true), and even then its cards stay in the sandbox.
 */
export function stageDevMode(search = '') {
  try {
    const params = new URLSearchParams(search);
    if (!params.has('dev')) return false;
    return ['', '1', 'true'].includes(params.get('dev'));
  } catch {
    return false;
  }
}

/** A storage view with getItem only. Shared helpers that would write (i18n) get this view. */
export function readOnlyStorage(storage) {
  return Object.freeze({
    getItem(key) {
      try { return storage?.getItem?.(key) ?? null; } catch { return null; }
    },
  });
}

/**
 * The player's journey as a detached copy, or a fresh starter journey when none is stored or
 * it cannot be read. It never migrates, repairs or saves anything; the Sanctuary owns that.
 */
export function readJourney(storage, { now = new Date() } = {}) {
  const view = readOnlyStorage(storage);
  for (const key of JOURNEY_READ_KEYS) {
    const text = view.getItem(key);
    if (text === null) continue;
    try {
      return { profile: hydrateProfile(JSON.parse(text), { now }), source: key, readable: true };
    } catch {
      return { profile: createProfile({ now }), source: key, readable: false };
    }
  }
  return { profile: createProfile({ now }), source: null, readable: true };
}

/**
 * Reads Sanctuary comfort preferences (motion and pace) through the read-only storage view.
 * First-run Stage audio is always off and motion defaults to calm (no default shake/flash/idle holo)
 * until the player explicitly opts into full motion (docs/IMMERSION.md, docs/STAGE-ENGINE.md, C7).
 */
export function readSanctuaryComfort(storage) {
  const view = readOnlyStorage(storage);
  const text = view.getItem(SANCTUARY_EXPERIENCE_KEY);
  if (text === null) return { ...DEFAULT_STAGE_COMFORT };
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_STAGE_COMFORT };
    return {
      sound: false,
      motion: raw.motion === 'reduce' ? 'reduce' : 'calm',
      pace: raw.pace === 'fast' ? 'fast' : 'normal',
    };
  } catch {
    return { ...DEFAULT_STAGE_COMFORT };
  }
}

/** Resolves effective Stage comfort preferences from Stage sandbox overrides and Sanctuary defaults. */
export function resolveStageComfort(sandbox, sanctuary = DEFAULT_STAGE_COMFORT) {
  const base = sanctuary && typeof sanctuary === 'object' ? sanctuary : DEFAULT_STAGE_COMFORT;
  return {
    sound: sandbox?.sound === true,
    motion: STAGE_MOTION_MODES.includes(sandbox?.motion)
      ? sandbox.motion
      : (base.motion === 'reduce' ? 'reduce' : 'calm'),
    pace: STAGE_PACE_MODES.includes(sandbox?.pace)
      ? sandbox.pace
      : (base.pace === 'fast' ? 'fast' : 'normal'),
  };
}

const REDUCED_MOTION_MQL_CACHE = new WeakMap();

function systemPrefersReducedMotion(win) {
  try {
    if (win && typeof win.matchMedia === 'function') {
      let entry = REDUCED_MOTION_MQL_CACHE.get(win);
      if (!entry || entry.fn !== win.matchMedia) {
        entry = { fn: win.matchMedia, mql: win.matchMedia('(prefers-reduced-motion: reduce)') };
        REDUCED_MOTION_MQL_CACHE.set(win, entry);
      }
      return entry.mql?.matches === true;
    }
  } catch {}
  return false;
}

/**
 * Returns true whenever strict reduced motion is active via explicit 'reduce' preference,
 * body[data-motion="reduce"], or system prefers-reduced-motion: reduce (fast-settles sequences).
 */
export function isStageStrictReducedMotion({ motion = 'calm', window: win = globalThis.window, document: doc = globalThis.document } = {}) {
  if (motion === 'reduce') return true;
  if (doc?.body?.dataset?.motion === 'reduce' || doc?.body?.getAttribute?.('data-motion') === 'reduce') return true;
  return systemPrefersReducedMotion(win);
}

/**
 * Returns true whenever calm/reduced kinetic presentation is active: by default ('calm'),
 * under explicit 'reduce', via body[data-motion="reduce"], or via prefers-reduced-motion: reduce.
 * Returns false only when the player explicitly opts into 'full' motion without reduced-motion active.
 */
export function isStageReducedMotion({ motion = 'calm', window: win = globalThis.window, document: doc = globalThis.document } = {}) {
  if (motion !== 'full') return true;
  return isStageStrictReducedMotion({ motion, window: win, document: doc });
}

const count = (value, fallback = 0) => (Number.isInteger(value) && value >= 0 ? Math.min(LIMIT, value) : fallback);
const shortId = value => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
const uniqueValid = (list, valid, max) => {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (out.length >= max) break;
    if (valid(item) && !out.includes(item)) out.push(item);
  }
  return out;
};

function normalizePrint(entry) {
  if (!entry || typeof entry !== 'object' || !CARD_IDS.has(entry.cardId) || !shortId(entry.printId)) return null;
  try {
    const print = getPrintForCard(entry.cardId, entry.printId);
    return { cardId: entry.cardId, printId: print.id, treatment: print.treatment, count: Math.max(1, count(entry.count, 1)) };
  } catch {
    return null;
  }
}

export function createSandbox() {
  return {
    version: SANDBOX_VERSION,
    coins: 0,
    played: 0,
    won: 0,
    cleared: [],
    prints: [],
    deck: null,
    mats: [],
    sleeves: [],
    ruleset: DEFAULT_RULESET,
    chronicler: 'lantern',
    locale: null,
    sound: null,
    motion: null,
    pace: null,
  };
}

/** Rebuilds a sandbox record from untrusted JSON with a whitelist; anything unknown is dropped. */
export function normalizeSandbox(raw) {
  const base = createSandbox();
  if (!raw || typeof raw !== 'object' || raw.version !== SANDBOX_VERSION) return base;
  const prints = [];
  for (const entry of Array.isArray(raw.prints) ? raw.prints : []) {
    if (prints.length >= MAX_PRINT_ENTRIES) break;
    const print = normalizePrint(entry);
    if (print && !prints.some(item => item.printId === print.printId)) prints.push(print);
  }
  const deck = Array.isArray(raw.deck) && raw.deck.length === RULES.deckSize
    && raw.deck.every(id => CARD_IDS.has(id)) && validateDeck(raw.deck).valid ? [...raw.deck] : null;
  const played = count(raw.played);
  return {
    ...base,
    coins: count(raw.coins),
    played,
    won: Math.min(played, count(raw.won)),
    cleared: uniqueValid(raw.cleared, shortId, MAX_CLEARS),
    prints,
    deck,
    mats: uniqueValid(raw.mats, key => Object.hasOwn(STAGE_PALETTES, key), 32),
    sleeves: uniqueValid(raw.sleeves, key => Object.hasOwn(CARD_SLEEVES, key), 32),
    ruleset: Object.hasOwn(STAGE_RULESETS, raw.ruleset) ? raw.ruleset : DEFAULT_RULESET,
    chronicler: CHRONICLER_FORMS.includes(raw.chronicler) ? raw.chronicler : base.chronicler,
    locale: STAGE_LOCALES.includes(raw.locale) ? raw.locale : null,
    sound: typeof raw.sound === 'boolean' ? raw.sound : null,
    motion: STAGE_MOTION_MODES.includes(raw.motion) ? raw.motion : null,
    pace: STAGE_PACE_MODES.includes(raw.pace) ? raw.pace : null,
  };
}

/**
 * The sandbox's storage. load, save and reset touch SANDBOX_KEY and nothing else; a storage
 * failure (private mode, quota) leaves the Stage playable for the session.
 */
export function openSandboxStore(storage) {
  return Object.freeze({
    load() {
      try {
        const text = storage?.getItem?.(SANDBOX_KEY);
        return text == null ? createSandbox() : normalizeSandbox(JSON.parse(text));
      } catch {
        return createSandbox();
      }
    },
    save(state) {
      const next = normalizeSandbox(state);
      try {
        storage?.setItem?.(SANDBOX_KEY, JSON.stringify(next));
        return true;
      } catch {
        return false;
      }
    },
    reset() {
      try { storage?.removeItem?.(SANDBOX_KEY); } catch {}
      return createSandbox();
    },
  });
}

/**
 * The Stage cosmetics an atlas encounter would still award: a playmat or sleeve from a shipped set
 * (Decision 31 (a)), not owned by default and not yet in the sandbox. LZ-01 and HL-01 are offered
 * and granted only once their sets ship.
 */
export function encounterUnlocks(state, encounter) {
  const { mats, sleeves } = ownedStageCosmetics(state);
  const matKey = encounter?.matKey;
  const sleeveKey = encounter?.sleeveKey;
  return {
    mat: PALETTE_ORDER.includes(matKey) && !mats.has(matKey) ? matKey : null,
    sleeve: SLEEVE_ORDER.includes(sleeveKey) && !sleeves.has(sleeveKey) ? sleeveKey : null,
  };
}

/**
 * The playmats and sleeves the Stage shows as owned: those owned by default plus those the sandbox
 * won, from shipped sets only. A hidden key the sandbox already holds stays stored but is not shown,
 * counted or equipped; the Stage shows the default instead.
 */
export function ownedStageCosmetics(state) {
  const sandbox = normalizeSandbox(state);
  return {
    mats: new Set(PALETTE_ORDER.filter((key) => STAGE_PALETTES[key].ownedByDefault || sandbox.mats.includes(key))),
    sleeves: new Set(SLEEVE_ORDER.filter((key) => CARD_SLEEVES[key].ownedByDefault || sandbox.sleeves.includes(key))),
  };
}

/** Records a finished practice match. Returns the next sandbox and what it earned on the Stage. */
export function recordPractice(state, { winner, encounter = null } = {}) {
  const next = normalizeSandbox(state);
  const won = winner === 'player';
  const reward = won && encounter && Number.isInteger(encounter.rewardCoins) && encounter.rewardCoins > 0
    ? Math.min(10_000, encounter.rewardCoins)
    : (won ? STAGE_PRACTICE_COINS.win : STAGE_PRACTICE_COINS.loss);
  next.coins = Math.min(LIMIT, next.coins + reward);
  next.played = Math.min(LIMIT, next.played + 1);
  if (won) next.won = Math.min(next.played, next.won + 1);
  const unlocked = { mat: null, sleeve: null };
  let firstClear = false;
  if (won && encounter && shortId(encounter.id)) {
    if (!next.cleared.includes(encounter.id) && next.cleared.length < MAX_CLEARS) {
      next.cleared.push(encounter.id);
      firstClear = true;
    }
    const grant = encounterUnlocks(next, encounter);
    if (grant.mat) next.mats.push(grant.mat);
    if (grant.sleeve) next.sleeves.push(grant.sleeve);
    Object.assign(unlocked, grant);
  }
  return { state: next, coins: reward, unlocked, firstClear };
}

/** Records one card revealed from a Stage pack. The copy joins the Stage's deckbuilder only. */
export function recordPull(state, { cardId, printId } = {}) {
  const next = normalizeSandbox(state);
  const print = normalizePrint({ cardId, printId, count: 1 });
  if (!print) return { state: next, isNew: false, print: null };
  const existing = next.prints.find(item => item.printId === print.printId);
  if (existing) {
    existing.count = Math.min(LIMIT, existing.count + 1);
    return { state: next, isNew: false, print: { ...existing } };
  }
  if (next.prints.length >= MAX_PRINT_ENTRIES) return { state: next, isNew: false, print: null };
  next.prints.push(print);
  return { state: next, isNew: true, print: { ...print } };
}

/** Copies of a card the Stage's packs added to the sandbox. */
export function sandboxCopies(state, cardId) {
  return (state?.prints || []).reduce((sum, item) => sum + (item.cardId === cardId ? item.count : 0), 0);
}

/** Copies the Stage's deckbuilder may use: the journey's (read only) plus the sandbox's. */
export function ownedCount(journey, state, cardId) {
  const real = Number.isInteger(journey?.inventory?.[cardId]) ? journey.inventory[cardId] : 0;
  return Math.max(0, real) + sandboxCopies(state, cardId);
}

/** Saves the Stage's own deck into the sandbox. The journey's decks are never changed. */
export function setSandboxDeck(state, journey, ids) {
  const deck = Array.isArray(ids) ? [...ids] : [];
  const validation = validateDeck(deck);
  if (!validation.valid) throw new RangeError(validation.errors.join(' '));
  const needed = {};
  for (const id of deck) needed[id] = (needed[id] || 0) + 1;
  for (const [id, copies] of Object.entries(needed)) {
    if (ownedCount(journey, state, id) < copies) throw new RangeError(`${getCard(id).name} 未收入旅程或弈境。`);
  }
  return { ...normalizeSandbox(state), deck };
}

/** The deck the Stage's 我的牌組 preset plays: the sandbox's own deck, else the journey's. */
export function stageDeckIds(journey, state, fallback = []) {
  const own = normalizeSandbox(state).deck;
  if (own && own.every(id => ownedCount(journey, state, id) > 0)) return own;
  const active = journey ? getActiveDeck(journey) : null;
  if (active?.instanceIds?.length === RULES.deckSize) {
    const ids = active.instanceIds
      .map(uid => journey.instances?.find(item => item.uid === uid)?.cardId)
      .filter(Boolean);
    if (ids.length === RULES.deckSize && validateDeck(ids).valid) return ids;
  }
  if (Array.isArray(journey?.deck) && journey.deck.length === RULES.deckSize && validateDeck(journey.deck).valid) {
    return [...journey.deck];
  }
  return [...fallback];
}

/** The best special printing per card across the journey (read only) and the sandbox's pulls. */
export function stagePrintMap(journey, state) {
  const map = {};
  const offer = (cardId, printId) => {
    let print;
    try { print = getPrintForCard(cardId, printId); } catch { return; }
    if (print.treatment === 'base') return;
    const previous = map[cardId] ? getPrintForCard(cardId, map[cardId]) : null;
    if (!previous || (TREATMENT_RANK[print.treatment] ?? 0) > (TREATMENT_RANK[previous.treatment] ?? 0)) map[cardId] = print.id;
  };
  for (const instance of journey?.instances || []) offer(instance.cardId, instance.printId);
  for (const entry of normalizeSandbox(state).prints) offer(entry.cardId, entry.printId);
  return map;
}

export function setSandboxRuleset(state, key) {
  return { ...normalizeSandbox(state), ruleset: resolveRuleset(key).key };
}

export function setSandboxChronicler(state, form) {
  const next = normalizeSandbox(state);
  return CHRONICLER_FORMS.includes(form) ? { ...next, chronicler: form } : next;
}

export function setSandboxLocale(state, locale) {
  const next = normalizeSandbox(state);
  return STAGE_LOCALES.includes(locale) ? { ...next, locale } : next;
}

export function setSandboxSound(state, enabled) {
  const next = normalizeSandbox(state);
  return { ...next, sound: Boolean(enabled) };
}

export function setSandboxMotion(state, motion) {
  const next = normalizeSandbox(state);
  return STAGE_MOTION_MODES.includes(motion) ? { ...next, motion } : next;
}

export function setSandboxPace(state, pace) {
  const next = normalizeSandbox(state);
  return STAGE_PACE_MODES.includes(pace) ? { ...next, pace } : next;
}

/** The page's localStorage, or null where storage is blocked. Only this module holds it. */
export function browserStorage(win = globalThis.window) {
  try { return win?.localStorage ?? null; } catch { return null; }
}
