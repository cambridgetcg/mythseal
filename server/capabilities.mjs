// Server-side capability ceiling and minClient policy mirror
// (PLATFORM-AUTH-DESIGN-2026-12.md §5.4, §7.1, §7.4, Invariants I3, I8, I9).
//
// Build-time exclusion is the primary store firewall; server kill switches
// (`CAP_OFF_<NAME>="true"`) can only remove capabilities, never enable a
// dormant feature in a store binary.

export const PLATFORM_CAPABILITY_CEILING = Object.freeze({
  web: Object.freeze(['offline-game', 'local-backpack', 'npc-market', 'journey-archive-ui', 'email-login', 'private-journey-backup', 'account-deletion', 'account-controls', 'journey-shelf']),
  ios: Object.freeze(['offline-game', 'local-backpack', 'npc-market', 'email-login', 'private-journey-backup', 'account-deletion', 'account-controls', 'journey-shelf']),
  android: Object.freeze(['offline-game', 'local-backpack', 'npc-market', 'email-login', 'private-journey-backup', 'account-deletion', 'account-controls', 'journey-shelf']),
  desktop: Object.freeze(['offline-game', 'local-backpack', 'npc-market', 'email-login', 'private-journey-backup', 'account-deletion', 'account-controls', 'journey-shelf']),
  native: Object.freeze(['offline-game', 'local-backpack', 'npc-market']),
});

export const DEFAULT_MIN_CLIENT = Object.freeze({
  web: '0.5.1',
  ios: '0.7.0',
  android: '0.7.0',
  desktop: '0.7.0',
});

const CLIENT_HEADER_RE = /^(web|ios|android|desktop)\/(\d+)\.(\d+)\.(\d+)(?:\+[A-Za-z0-9._-]{1,32})?$/;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const DEVICE_CODE_RE = /^[a-z0-9-]{1,24}$/;

export function parseSemver(value) {
  if (typeof value !== 'string') return null;
  const match = SEMVER_RE.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(a, b) {
  const va = Array.isArray(a) ? a : parseSemver(a);
  const vb = Array.isArray(b) ? b : parseSemver(b);
  if (!va || !vb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (va[i] !== vb[i]) return va[i] < vb[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Parses `Mythseal-Client: <platform>/<major>.<minor>.<patch>[+<build>]`.
 */
export function parseMythsealClient(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const match = CLIENT_HEADER_RE.exec(headerValue.trim());
  if (!match) return null;
  return {
    platform: match[1],
    version: `${match[2]}.${match[3]}.${match[4]}`,
    parts: [Number(match[2]), Number(match[3]), Number(match[4])],
  };
}

export function resolveMinClientPolicy(env) {
  const base = { ...DEFAULT_MIN_CLIENT };
  if (typeof env?.MIN_CLIENT_JSON === 'string' && env.MIN_CLIENT_JSON.trim()) {
    try {
      const parsed = JSON.parse(env.MIN_CLIENT_JSON);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const platform of ['web', 'ios', 'android', 'desktop']) {
          if (parseSemver(parsed[platform])) {
            base[platform] = parsed[platform].trim();
          }
        }
      }
    } catch {
      // Ignore malformed override and keep safe defaults.
    }
  }
  return base;
}

/**
 * Optional informational recommended client versions per platform, parsed from
 * `RECOMMENDED_CLIENT_JSON` (same shape as `MIN_CLIENT_JSON`). Never triggers
 * HTTP 426; returns null when unset or no valid platform semver is configured.
 */
export function resolveRecommendedClientPolicy(env) {
  if (typeof env?.RECOMMENDED_CLIENT_JSON !== 'string' || !env.RECOMMENDED_CLIENT_JSON.trim()) return null;
  try {
    const parsed = JSON.parse(env.RECOMMENDED_CLIENT_JSON);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out = {};
    let count = 0;
    for (const platform of ['web', 'ios', 'android', 'desktop']) {
      if (parseSemver(parsed[platform])) {
        out[platform] = parsed[platform].trim();
        count += 1;
      }
    }
    return count > 0 ? out : null;
  } catch {
    return null;
  }
}

export function isWriteUpgradeRequired(headerValue, env, fallbackPlatform = null) {
  const parsed = parseMythsealClient(headerValue);
  if (!parsed) return false;
  const policy = resolveMinClientPolicy(env);
  const minForPlatform = policy[fallbackPlatform || parsed.platform] ?? policy[parsed.platform];
  if (!minForPlatform) return false;
  const cmp = compareSemver(parsed.parts, minForPlatform);
  return cmp !== null && cmp < 0;
}

export function sanitizeDeviceCode(raw, fallback = 'web-browser') {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase();
    if (DEVICE_CODE_RE.test(cleaned)) return cleaned;
  }
  return fallback;
}

export function effectiveCapabilities(target, env = {}) {
  const ceiling = PLATFORM_CAPABILITY_CEILING[target] ?? PLATFORM_CAPABILITY_CEILING.native;
  const disabled = new Set();
  if (env.CAP_OFF_BACKUP_WRITES === 'true') disabled.add('private-journey-backup');
  if (env.CAP_OFF_SHELF_WRITES === 'true') disabled.add('journey-shelf');
  if (env.CAP_OFF_ACCOUNT_DELETION === 'true') disabled.add('account-deletion');
  return ceiling.filter(cap => !disabled.has(cap));
}

// ---- Per-Worker account feature readiness (account review L2) ----
//
// The account routes fail closed (503) when a migration, binding, flag or secret they need is
// missing. GET account reports the same checks as `accountFeatures` so the client shows a
// control only when its routes can work. These checks read configuration only; they never
// call Supabase or the database, so an outage is reported by the routes themselves
// (auth_service_unavailable / account_service_unavailable / TRADING_DB_UNAVAILABLE), not here.
//
// The fifth flag, tradingPost, is the Trading Post (萬象集市): the client shows its entry only
// when it is true, signed in or not (the owner's choice of 2026-12-10; App Review guideline 2.1
// asks that a submitted build has no feature that does not work). See tradingPostGaps below.

export const ACCOUNT_FEATURES = Object.freeze(['deletion', 'sessions', 'export', 'shelf', 'tradingPost']);

export const hasRateLimiter = binding => typeof binding?.limit === 'function';

export const supabaseConfigured = env => Boolean(env?.SUPABASE_URL && env?.SUPABASE_PUBLISHABLE_KEY);

/** Email sign-in is on when the flag, both per-IP limiters and Supabase are configured. */
export function emailSignInGaps(env = {}) {
  const gaps = [];
  if (env.OTP_ENABLED !== 'true') gaps.push('OTP_ENABLED');
  if (!hasRateLimiter(env.AUTH_OTP_IP ?? env.AUTH_RATE_LIMIT)) gaps.push('AUTH_OTP_IP|AUTH_RATE_LIMIT');
  if (!hasRateLimiter(env.AUTH_VERIFY_IP ?? env.AUTH_RATE_LIMIT)) gaps.push('AUTH_VERIFY_IP|AUTH_RATE_LIMIT');
  if (!supabaseConfigured(env)) gaps.push('SUPABASE_URL+SUPABASE_PUBLISHABLE_KEY');
  return gaps;
}

/**
 * Validates and extracts the Hyperdrive connection string from Worker `env`; null if absent or
 * invalid. server/trading-worker.mjs uses it to fail closed and re-exports it; it lives here so
 * GET account can make the same test without loading pg.
 */
export function resolveHyperdriveConnectionString(env) {
  const raw = env?.HYPERDRIVE?.connectionString;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !/^postgres(?:ql)?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) return null;
  } catch {
    return null;
  }
  return trimmed;
}

/**
 * What stops the Trading Post routes (/api/v1/ledger/*, /api/native/v1/ledger/*) from answering,
 * in the order createWorkersTradingHandler checks it before it opens a database socket: the
 * market flag, the ledger kill switch, the native channel for a caller on 'ios', 'android' or
 * 'desktop', and a usable Hyperdrive connection string. Empty when the routes would answer.
 */
export function tradingPostGaps(env = {}, platform = 'web') {
  const gaps = [];
  if (env?.MARKET_BETA_ENABLED !== 'true') gaps.push('MARKET_BETA_ENABLED');
  if (env?.LEDGER_ENABLED === 'false') gaps.push('LEDGER_ENABLED');
  if (platform !== 'web' && env?.NATIVE_ENABLED !== 'true') gaps.push('NATIVE_ENABLED');
  if (!resolveHyperdriveConnectionString(env)) gaps.push('HYPERDRIVE');
  return gaps;
}

/** Same test as createAuthGuardClient(env).isConfigured(): the namespace and the HMAC key. */
export const authGuardConfigured = env => Boolean(
  env?.AUTH_GUARD
  && typeof env.AUTH_GUARD.idFromName === 'function'
  && typeof env.AUTH_GUARD.get === 'function'
  && typeof env.EMAIL_HMAC_KEY === 'string' && env.EMAIL_HMAC_KEY,
);

/**
 * The owner's declaration that the Phase 4 account-controls migration (20261212000000: session
 * registry, shelf, writer labels, mythseal_backup_formats and mythseal_backup_v3_replace) is
 * applied. No route calls one of those RPCs unless it is "true".
 */
export const accountControlsMigrated = env => env?.ACCOUNT_CONTROLS_ENABLED === 'true';

/**
 * The owner's declaration that the global retention purge migration (20261213000400) is
 * applied (review C5, config check D6). Only then does the Worker ask the database for
 * mythseal_purge_expired, so a database without that migration is never asked. Needs the
 * controls migration too, since the purge clears its shelf and registry tables.
 */
export const accountPurgeActive = env => accountControlsMigrated(env) && env?.ACCOUNT_PURGE_ENABLED === 'true';

/** Sessions are written to the registry only when the controls migration is in and the registry is on. */
export const sessionRegistryActive = env => accountControlsMigrated(env) && env?.SESSION_REGISTRY_ENABLED === 'true';

/** The deletion route's own prerequisites, besides AuthGuard and ACCOUNT_SENSITIVE (§4.7, §5.5a). */
export const deletionConfigured = env => env?.CAP_OFF_ACCOUNT_DELETION !== 'true'
  && typeof env?.RPC_PROOF_KEY === 'string' && Boolean(env.RPC_PROOF_KEY)
  && typeof env?.ERASURE_LIST?.put === 'function';

/** The Worker's own step-up codes: the proof key and the mailer's fetch contract. */
export const stepUpMailConfigured = env => typeof env?.STEPUP_KEY === 'string' && Boolean(env.STEPUP_KEY)
  && typeof env?.MAILER?.fetch === 'function';

const FEATURE_CAPABILITY = Object.freeze({
  deletion: 'account-deletion',
  sessions: 'account-controls',
  export: 'account-controls',
  shelf: 'journey-shelf',
});

/**
 * For each feature, the names of the missing prerequisites (empty when it works). `platform`
 * is the display platform of the caller ('web', 'ios', 'android' or 'desktop').
 */
export function accountFeatureGaps(env = {}, platform = 'web') {
  const capabilities = new Set(effectiveCapabilities(platform, env));
  const gaps = Object.fromEntries(ACCOUNT_FEATURES.map(feature => [feature, []]));
  const need = (feature, ok, name) => { if (!ok) gaps[feature].push(name); };
  // The four account controls; the Trading Post's routes make their own checks (below).
  for (const feature of Object.keys(FEATURE_CAPABILITY)) {
    need(feature, capabilities.has(FEATURE_CAPABILITY[feature]), `capability:${FEATURE_CAPABILITY[feature]}`);
    need(feature, supabaseConfigured(env), 'SUPABASE_URL+SUPABASE_PUBLISHABLE_KEY');
  }
  // Deletion: the delete route, the step-up code routes a web player needs first, and the
  // sessionless status route that resolves a lost reply.
  need('deletion', hasRateLimiter(env.ACCOUNT_SENSITIVE), 'ACCOUNT_SENSITIVE');
  need('deletion', authGuardConfigured(env), 'AUTH_GUARD+EMAIL_HMAC_KEY');
  need('deletion', typeof env.RPC_PROOF_KEY === 'string' && Boolean(env.RPC_PROOF_KEY), 'RPC_PROOF_KEY');
  need('deletion', typeof env.ERASURE_LIST?.put === 'function', 'ERASURE_LIST');
  need('deletion', stepUpMailConfigured(env), 'STEPUP_KEY+MAILER');
  need('deletion', hasRateLimiter(env.PUBLIC_IP), 'PUBLIC_IP');
  // Sessions: the registry list (and its writes at sign-in and rotation) and per-session revoke.
  need('sessions', accountControlsMigrated(env), 'ACCOUNT_CONTROLS_ENABLED');
  need('sessions', env.SESSION_REGISTRY_ENABLED === 'true', 'SESSION_REGISTRY_ENABLED');
  need('sessions', hasRateLimiter(env.ACCOUNT_SENSITIVE), 'ACCOUNT_SENSITIVE');
  // Export: shelf and session RPCs from the controls migration.
  need('export', accountControlsMigrated(env), 'ACCOUNT_CONTROLS_ENABLED');
  need('export', hasRateLimiter(env.ACCOUNT_SENSITIVE), 'ACCOUNT_SENSITIVE');
  // Shelf: list, open, put and discard. CAP_OFF_SHELF_WRITES removes the journey-shelf
  // capability above, so it turns shelf off. CAP_OFF_BACKUP_WRITES is the disk and migration
  // write freeze, which should leave reads and restores working (PLATFORM-AUTH-DESIGN §5.3, Disk
  // guard). It pauses only shelf put and discard (503 cloud_unavailable). List and open keep
  // working, so shelf stays true and players can still reach their shelved journeys. The client
  // treats the put's 503 as a refusal and the restore goes on.
  need('shelf', accountControlsMigrated(env), 'ACCOUNT_CONTROLS_ENABLED');
  need('shelf', hasRateLimiter(env.BACKUP_RATE_LIMIT), 'BACKUP_RATE_LIMIT');
  // Trading Post: exactly the checks its routes make before they answer. Production today sets
  // no MARKET_BETA_ENABLED and binds no HYPERDRIVE, so it is false there.
  gaps.tradingPost.push(...tradingPostGaps(env, platform));
  return gaps;
}

/** `{ deletion, sessions, export, shelf, tradingPost }`, each true only when every prerequisite is present. */
export function accountFeatures(env = {}, platform = 'web') {
  const gaps = accountFeatureGaps(env, platform);
  return Object.fromEntries(ACCOUNT_FEATURES.map(feature => [feature, gaps[feature].length === 0]));
}
