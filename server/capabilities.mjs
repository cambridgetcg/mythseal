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
