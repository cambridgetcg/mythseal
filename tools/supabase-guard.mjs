/** Shared production-project reference guard (Phase 0 / PR0.3).
 * Reads the single authoritative production Supabase ref and origin dynamically from wrangler.jsonc
 * so no other code, test, or CLI wrapper hardcodes or leaks the production project reference. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const PROJECT_REF_RE = /^[a-z0-9]{20}$/;

function stripJsoncComments(source) {
  let out = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

/** Reads { ref, supabaseUrl, appOrigin } from root wrangler.jsonc. */
export function readProductionConfig(rootDir = DEFAULT_ROOT) {
  const raw = readFileSync(join(rootDir, 'wrangler.jsonc'), 'utf8');
  const parsed = JSON.parse(stripJsoncComments(raw));
  const supabaseUrl = parsed?.vars?.SUPABASE_URL;
  const appOrigin = parsed?.vars?.APP_ORIGIN;
  if (typeof supabaseUrl !== 'string' || !supabaseUrl) {
    throw new Error('wrangler.jsonc is missing vars.SUPABASE_URL.');
  }
  const ref = extractSupabaseRefFromUrl(supabaseUrl);
  if (!ref) {
    throw new Error('Could not parse production Supabase project ref from wrangler.jsonc.');
  }
  return { ref, supabaseUrl, appOrigin: typeof appOrigin === 'string' ? appOrigin : null };
}

export function readProductionSupabaseRef(rootDir = DEFAULT_ROOT) {
  return readProductionConfig(rootDir).ref;
}

/** Reads { ref, supabaseUrl, appOrigin } from wrangler.staging.jsonc, or null when it is absent,
 * unparseable, still a placeholder, or (defensively) equal to production. */
export function readStagingConfig(rootDir = DEFAULT_ROOT) {
  let parsed;
  try {
    parsed = JSON.parse(stripJsoncComments(readFileSync(join(rootDir, 'wrangler.staging.jsonc'), 'utf8')));
  } catch {
    return null;
  }
  const supabaseUrl = parsed?.vars?.SUPABASE_URL;
  const ref = extractSupabaseRefFromUrl(typeof supabaseUrl === 'string' ? supabaseUrl : '');
  if (!ref || ref === readProductionSupabaseRef(rootDir)) return null;
  const appOrigin = parsed?.vars?.APP_ORIGIN;
  return { ref, supabaseUrl, appOrigin: typeof appOrigin === 'string' ? appOrigin : null };
}

/** Parses a wrangler JSONC config file (comments allowed). Throws on unreadable or invalid JSON. */
export function readWranglerConfig(path) {
  return JSON.parse(stripJsoncComments(readFileSync(path, 'utf8')));
}

const MASKED_KEY_RE = /[•*·…]/;

/**
 * Picks the staging project's publishable and secret API keys from a Management API
 * `GET /v1/projects/{ref}/api-keys?reveal=true` listing (config W5). Prefers the new-style
 * `publishable` and `secret` keys and falls back to the legacy `anon`/`service_role` JWTs only
 * when no usable new-style key is listed. Returns { publishable, secret, secretKind } or
 * { error } with a fixed code; never echoes key material.
 */
export function selectProjectApiKeys(keys) {
  if (!Array.isArray(keys)) return { error: 'project_keys_shape' };
  const usable = value => typeof value === 'string' && value.length >= 20 && !MASKED_KEY_RE.test(value) && !/\s/.test(value);
  const legacyJwt = value => usable(value) && value.split('.').length === 3;
  const publishableNew = keys.find(key => key?.type === 'publishable' && usable(key.api_key))?.api_key;
  const publishableLegacy = keys.find(key => key?.name === 'anon' && legacyJwt(key.api_key))?.api_key;
  const secretEntry = keys.find(key => key?.type === 'secret');
  const secretNew = usable(secretEntry?.api_key) && secretEntry.api_key.startsWith('sb_secret_') ? secretEntry.api_key : null;
  const secretLegacy = keys.find(key => key?.name === 'service_role' && legacyJwt(key.api_key))?.api_key;
  const publishable = publishableNew ?? publishableLegacy;
  const secret = secretNew ?? secretLegacy;
  if (!publishable) return { error: 'project_publishable_key_missing' };
  if (!secret) {
    return { error: secretEntry && !secretNew ? 'project_secret_key_masked' : 'project_secret_key_missing' };
  }
  return { publishable, secret, secretKind: secretNew ? 'secret' : 'legacy_service_role' };
}

/** Extracts a 20-char Supabase project ref from HTTPS API URLs, direct db.<ref>.supabase.co URLs, or pooler usernames. */
export function extractSupabaseRefFromUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (PROJECT_REF_RE.test(trimmed)) return trimmed;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const apiMatch = host.match(/^([a-z0-9]{20})\.supabase\.co$/);
  if (apiMatch) return apiMatch[1];
  const dbMatch = host.match(/^db\.([a-z0-9]{20})\.supabase\.co$/);
  if (dbMatch) return dbMatch[1];

  const user = decodeURIComponent(parsed.username || '');
  const poolerMatch = user.match(/^[A-Za-z0-9_-]+\.([a-z0-9]{20})$/);
  if (poolerMatch) return poolerMatch[1];

  return null;
}

export function isValidSupabaseRef(ref) {
  return typeof ref === 'string' && PROJECT_REF_RE.test(ref.trim());
}

/** Throws if any candidate ref or URL references the production Supabase project in wrangler.jsonc. */
export function assertNotProductionRef(candidate, { rootDir = DEFAULT_ROOT, context = 'operation' } = {}) {
  const prodRef = readProductionSupabaseRef(rootDir);
  if (typeof candidate !== 'string' || !candidate.trim()) return prodRef;
  const lower = candidate.trim().toLowerCase();
  const extracted = extractSupabaseRefFromUrl(lower);
  if (extracted === prodRef || lower.includes(prodRef)) {
    throw new Error(`Refusing ${context}: target matches the production Supabase project configured in wrangler.jsonc.`);
  }
  return prodRef;
}

/** Throws if candidate origin matches production APP_ORIGIN from wrangler.jsonc. */
export function assertNotProductionOrigin(candidate, { rootDir = DEFAULT_ROOT, context = 'operation' } = {}) {
  const { appOrigin } = readProductionConfig(rootDir);
  if (!appOrigin || typeof candidate !== 'string' || !candidate.trim()) return appOrigin;
  let normalized;
  try {
    normalized = new URL(candidate.trim()).origin;
  } catch {
    return appOrigin;
  }
  if (normalized === appOrigin) {
    throw new Error(`Refusing ${context}: target origin matches production APP_ORIGIN configured in wrangler.jsonc.`);
  }
  return appOrigin;
}
