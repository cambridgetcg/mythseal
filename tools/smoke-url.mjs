/**
 * Shared GAME_URL guard for loopback browser smokes (docs/DEV-GROUP.md §Guards).
 *
 * Refuses to run without an explicit loopback HTTP(S) URL so smokes never silently
 * hit another checkout left running on port 4177.
 */
export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const SEAT_PORT_BLOCKS =
  'Claude 4300-4319, Stage 4320-4339, Shell 4340-4359, Docs 4360-4379';

/**
 * Require an explicit loopback HTTP(S) URL in env[varName] (default: GAME_URL).
 * Call before importing Playwright so missing/invalid URLs fail fast without launching a browser.
 *
 * @param {string} [label='Browser smoke']
 * @param {{ env?: Record<string, string | undefined>, varName?: string }} [options]
 * @returns {URL}
 */
export function requireLoopbackGameUrl(
  label = 'Browser smoke',
  { env = process.env, varName = 'GAME_URL' } = {},
) {
  const raw = typeof env?.[varName] === 'string' ? env[varName].trim() : '';
  if (!raw) {
    throw new Error(
      `${label} requires explicit ${varName} pointing at the loopback server serving this checkout ` +
      `(e.g. ${varName}=http://127.0.0.1:<port>; seat blocks: ${SEAT_PORT_BLOCKS}).`,
    );
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} received an invalid ${varName}: ${JSON.stringify(raw)}.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${label} requires an http(s) ${varName} (got ${url.protocol}).`);
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(
      `${label} requires a loopback ${varName} (127.0.0.1, localhost, or [::1]; got ${url.hostname}).`,
    );
  }
  return url;
}

/**
 * Validate an optional secondary loopback URL (e.g. BASELINE_URL, NATIVE_URL, WEB_URL).
 * Returns null when unset/empty; otherwise enforces the same loopback http(s) rules.
 *
 * @param {string} [label='Browser smoke']
 * @param {{ env?: Record<string, string | undefined>, varName?: string }} [options]
 * @returns {URL | null}
 */
export function optionalLoopbackGameUrl(
  label = 'Browser smoke',
  { env = process.env, varName = 'GAME_URL' } = {},
) {
  const raw = typeof env?.[varName] === 'string' ? env[varName].trim() : '';
  if (!raw) return null;
  return requireLoopbackGameUrl(label, { env, varName });
}
