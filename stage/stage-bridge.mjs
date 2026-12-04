/**
 * Sanctuary (index.html) <-> Stage (/stage.html) Unification Bridge (STAGE-V1-PLAN Phase 1.5).
 *
 * Keeps /stage.html and Sanctuary sharing one canonical truth across Web, iOS, Android, and Steam
 * with 0 B added to index.html's static closure (only imported by stage/*):
 *   1. Bidirectional cosmetic loadout sync via cultural-materials.mjs (mythseal_cosmetics_v1).
 *   2. Canonical v5 profile hydration for prints & cleared nodes + Capacitor durable mirror + IDB fence.
 *   3. Shared 'mythseal-account-session' Web Lock & cross-tab journey-replaced broadcast (§7.1).
 */
import {
  COSMETIC_STORAGE_KEY,
  PLAYMAT_ORDER,
  CARD_SLEEVE_ORDER,
  PLAYMAT_CATALOG,
  CARD_SLEEVE_CATALOG,
  loadCosmeticLoadout,
  saveCosmeticLoadout,
  resolveUnlockedCosmetics,
} from '../cultural-materials.mjs';
import { NODES, PROFILE_KEY } from '../progression.mjs';
import { getPrintForCard } from '../printing-catalogue.mjs';
import { createProfileStore, PROFILE_LOCK, RECOVERY_KEY } from '../profile-store.mjs';
import { createFencedLock, createIndexedDBFence, profileDigest } from '../profile-fence.mjs';
import { createDurableMirror, mirroredStorage } from '../native-shell.mjs';
import { isNativeShell } from '../platform.mjs';

export const ACCOUNT_SESSION_LOCK_NAME = 'mythseal-account-session';
export const ACCOUNT_BROADCAST_CHANNEL = 'mythseal-account';
export const CANONICAL_NODE_IDS = Object.freeze(new Set(NODES.map((n) => n.id)));

/**
 * Reconcile Sanctuary's canonical cosmetic loadout (`mythseal_cosmetics_v1`) and profile unlocks
 * with any legacy stage-local unlocked playmat/sleeve sets.
 */
export function loadUnifiedCosmetics({
  storage = null,
  profile = null,
  legacyMatKeys = [],
  legacySleeveKeys = [],
} = {}) {
  const loadout = loadCosmeticLoadout(storage);
  const unlocked = resolveUnlockedCosmetics(profile);

  const ownedMats = new Set();
  for (const key of PLAYMAT_ORDER) {
    if (unlocked.playmats[key]) ownedMats.add(key);
  }
  for (const key of legacyMatKeys) {
    if (PLAYMAT_CATALOG[key]) ownedMats.add(key);
  }

  const ownedSleeves = new Set();
  for (const key of CARD_SLEEVE_ORDER) {
    if (unlocked.sleeves[key]) ownedSleeves.add(key);
  }
  for (const key of legacySleeveKeys) {
    if (CARD_SLEEVE_CATALOG[key]) ownedSleeves.add(key);
  }

  return {
    playmat: loadout.playmat,
    sleeve: loadout.sleeve,
    syncWithDeck: loadout.syncWithDeck,
    ownedMats,
    ownedSleeves,
  };
}

/**
 * Persist Stage playmat/sleeve/sync choices to the canonical Sanctuary key (`mythseal_cosmetics_v1`)
 * and emit `mythseal:cosmetics-changed` for same-window listeners.
 */
export function saveUnifiedCosmetics(loadout, { storage = null, win = globalThis.window } = {}) {
  const saved = saveCosmeticLoadout(loadout, storage);
  try {
    if (win && typeof win.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      win.dispatchEvent(new CustomEvent('mythseal:cosmetics-changed', { detail: saved }));
    }
  } catch {}
  return saved;
}

/**
 * Hydrate the Stage collector binder from canonical v5 `profile.instances` merged with any
 * legacy stage-local pull entries so owned Sanctuary cards appear immediately in `/stage.html`.
 */
export function mergeCanonicalPrints(profile, legacyEntries = []) {
  const map = new Map();
  for (const inst of profile?.instances || []) {
    if (!inst?.cardId) continue;
    const print = getPrintForCard(inst.cardId, inst.printId);
    const prev = map.get(print.id);
    map.set(print.id, {
      cardId: inst.cardId,
      printId: print.id,
      treatment: print.treatment,
      count: (prev?.count || 0) + 1,
    });
  }
  for (const entry of legacyEntries || []) {
    if (!entry?.printId || !entry?.cardId) continue;
    if (!map.has(entry.printId)) {
      const print = getPrintForCard(entry.cardId, entry.printId);
      map.set(print.id, {
        cardId: entry.cardId,
        printId: print.id,
        treatment: entry.treatment || print.treatment,
        count: Math.max(1, Number(entry.count) || 1),
      });
    }
  }
  return map;
}

/**
 * Combine canonical `profile.cleared` campaign nodes with stage-only literary atlas clears.
 */
export function mergeClearedNodes(profile, legacyCleared = []) {
  const cleared = new Set();
  for (const id of profile?.cleared || []) {
    if (typeof id === 'string' && id) cleared.add(id);
  }
  for (const id of legacyCleared || []) {
    if (typeof id === 'string' && id) cleared.add(id);
  }
  return cleared;
}

/**
 * Record a cleared encounter into canonical `profile.cleared` when its ID is a canonical
 * `progression.mjs` node, preserving strict `cloud-save.mjs` v5 validation invariants.
 */
export function recordCanonicalClear(profile, encounterId) {
  if (!profile || typeof encounterId !== 'string' || !CANONICAL_NODE_IDS.has(encounterId)) {
    return profile;
  }
  const existing = Array.isArray(profile.cleared) ? profile.cleared : [];
  if (existing.includes(encounterId)) return profile;
  return {
    ...profile,
    cleared: [...existing, encounterId],
    location: encounterId,
  };
}

/**
 * Build canonical v5 profile persistence for `/stage.html` matching `app.mjs`:
 * - Wraps `localStorage` with `createDurableMirror()` + `mirroredStorage()` in Capacitor native shells
 * - Keeps `profile-fence.mjs` (`PROFILE_LOCK` + IndexedDB fence) updated so Sanctuary never sees stale bytes.
 */
export function createStageProfilePersistence({
  storage = null,
  idb = (() => { try { return globalThis.indexedDB; } catch { return null; } })(),
  locks = globalThis.navigator?.locks ?? null,
} = {}) {
  if (!storage) {
    return {
      profileStore: null,
      mirror: null,
      withWriterLock: (fn) => Promise.resolve(fn()),
      withStrictLock: (fn) => Promise.resolve(fn()),
    };
  }
  const mirror = createDurableMirror();
  const backedStorage = mirror
    ? mirroredStorage(storage, { key: PROFILE_KEY, mirror, held: () => false })
    : storage;
  const profileStore = createProfileStore({ storage: backedStorage });
  const fence = createIndexedDBFence(idb, { key: PROFILE_KEY });
  const makeLock = (strict) => (
    locks?.request
      ? createFencedLock({
          request: (fn) => locks.request(PROFILE_LOCK, fn),
          fence,
          read: () => storage.getItem(PROFILE_KEY),
          strict,
        })
      : (fn) => Promise.resolve(fn())
  );
  return {
    profileStore,
    mirror,
    withWriterLock: makeLock(false),
    withStrictLock: makeLock(true),
  };
}

/**
 * Serialize any account/session work on `/stage.html` using the exact same session lock as
 * `account-client.mjs` (`'mythseal-account-session'`) so Sanctuary and Stage never race on a
 * single-use refresh token (PLATFORM-AUTH-DESIGN-2026-12.md §7.1).
 */
export function withSharedAccountSessionLock(operation, {
  signal,
  locks = globalThis.navigator?.locks ?? null,
  nativeBridge = globalThis.__MYTHSEAL_NATIVE_ACCOUNT__ ?? null,
} = {}) {
  if (typeof nativeBridge?.withSessionLock === 'function') {
    return nativeBridge.withSessionLock(operation, { signal });
  }
  if (typeof locks?.request === 'function') {
    return locks.request(ACCOUNT_SESSION_LOCK_NAME, signal ? { signal } : {}, operation);
  }
  return Promise.resolve().then(() => {
    if (signal?.aborted) {
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      throw err;
    }
    return operation();
  });
}

/**
 * Broadcast `journey-replaced` to open Sanctuary tabs on the web after a backup restore in `/stage.html`.
 */
export function notifyJourneyReplaced(storage = null, {
  nativeShell = isNativeShell(),
  BroadcastChannelCtor = globalThis.BroadcastChannel,
} = {}) {
  if (nativeShell || typeof BroadcastChannelCtor !== 'function') return false;
  try {
    const notice = profileDigest(storage?.getItem?.(RECOVERY_KEY) ?? null);
    const channel = new BroadcastChannelCtor(ACCOUNT_BROADCAST_CHANNEL);
    channel.postMessage({ type: 'journey-replaced', notice });
    channel.close?.();
    return true;
  } catch {
    return false;
  }
}

export { COSMETIC_STORAGE_KEY };
