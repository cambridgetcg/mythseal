/** Native account transport for iOS (and future Android/Steam) builds
 * (PLATFORM-AUTH-DESIGN-2026-12.md §4.3, §4.7, §5.4a).
 *
 * Passed as `{ fetchImpl, withSessionLock, transport }` to `createAccountController`:
 * - Rewrites `/api/v1/*`, `/api/v3/journey`, `/api/v3/shelf*` to `${apiOrigin}/api/native/v1/*`
 * - Uses `credentials: 'omit'` and `Authorization: Mythseal ms1...` from `MythsealSession` Keychain plugin
 * - Persists `X-Mythseal-Session` rotation / `cleared` BEFORE returning the Response (under the lock)
 * - Signs `X-Mythseal-Binding` (`bk`) for refresh & known-device buckets and `X-Mythseal-Presence` (`dk`) for deletion
 * - Holds step-up proofs (`su1.`) strictly in memory, never in Keychain, localStorage, or logs. */

import { WEB_CLIENT_VERSION } from './account-client.mjs';

const REWRITE_RULES = [
  { match: /^\/api\/v1\/journey(?=$|\?)/, replace: '/api/native/v1/journey', format: '1' },
  { match: /^\/api\/v3\/journey(?=$|\?)/, replace: '/api/native/v1/journey', format: '3' },
  { match: /^\/api\/v3\/shelf(\/\d+)?(?=$|\?)/, replace: '/api/native/v1/shelf$1' },
  { match: /^\/api\/v1\/(.+)$/, replace: '/api/native/v1/$1' },
];

/** In-memory FIFO promise lock for single-WebView native shells (§4.3). */
export function createNativeSessionQueue() {
  let tail = Promise.resolve();
  return function withSessionLock(operation, { signal } = {}) {
    const run = tail.then(() => {
      if (signal?.aborted) {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        throw err;
      }
      return operation();
    });
    tail = run.catch(() => {});
    return run;
  };
}

/** Rewrites a web `/api/v*` path to the native `/api/native/v1/*` URL on `apiOrigin`. */
export function rewriteNativeUrl(input, apiOrigin) {
  let base;
  try {
    base = new URL(apiOrigin);
  } catch {
    throw new Error(`Invalid native apiOrigin: ${apiOrigin}`);
  }
  const parsed = new URL(String(input), base.origin);
  let pathname = parsed.pathname;
  const params = new URLSearchParams(parsed.search);

  if (!pathname.startsWith('/api/native/v1/')) {
    let matched = false;
    for (const rule of REWRITE_RULES) {
      if (rule.match.test(pathname)) {
        pathname = pathname.replace(rule.match, rule.replace);
        if (rule.format && !params.has('format')) params.set('format', rule.format);
        matched = true;
        break;
      }
    }
    if (!matched) {
      throw new Error(`Unsupported native account path: ${parsed.pathname}`);
    }
  }

  const query = params.toString();
  const pathQuery = query ? `${pathname}?${query}` : pathname;
  return {
    url: `${base.origin}${pathQuery}`,
    pathname,
    pathQuery,
  };
}

function syntheticError(status, code, message) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function resolveSessionPlugin(explicitPlugin) {
  if (explicitPlugin) return explicitPlugin;
  return globalThis.Capacitor?.Plugins?.MythsealSession ?? null;
}

export function createNativeAccountTransport({
  apiOrigin,
  clientVersion = WEB_CLIENT_VERSION,
  platform = 'ios',
  deviceCode = 'iphone',
  plugin = null,
  fetchImpl = globalThis.fetch,
  presencePrompt = '請確認刪除萬象契帳戶',
} = {}) {
  let memoryStepUpProof = null;
  let preferStepUpProof = false;
  const withSessionLock = createNativeSessionQueue();

  function getPlugin() {
    const resolved = resolveSessionPlugin(plugin);
    if (!resolved || typeof resolved.get !== 'function' || typeof resolved.set !== 'function' || typeof resolved.clear !== 'function') {
      return null;
    }
    return resolved;
  }

  async function safeDeviceKeys(sessionPlugin) {
    if (typeof sessionPlugin.deviceKeys !== 'function') return null;
    try {
      return await sessionPlugin.deviceKeys();
    } catch {
      return null;
    }
  }

  async function safeSignBinding(sessionPlugin, { method, pathQuery, body, envelope }) {
    if (typeof sessionPlugin.signBinding !== 'function') return null;
    try {
      const res = await sessionPlugin.signBinding({
        method,
        pathQuery,
        body: body ?? '',
        envelope: envelope ?? '',
      });
      return typeof res?.header === 'string' && res.header ? res.header : null;
    } catch {
      return null;
    }
  }

  async function safeSignPresence(sessionPlugin, { method, pathQuery, body, envelope }) {
    if (typeof sessionPlugin.signPresence !== 'function') return null;
    try {
      const res = await sessionPlugin.signPresence({
        method,
        pathQuery,
        body: body ?? '',
        envelope: envelope ?? '',
        prompt: presencePrompt,
      });
      return typeof res?.header === 'string' && res.header ? res.header : null;
    } catch {
      return null;
    }
  }

  async function nativeFetch(input, init = {}) {
    const sessionPlugin = getPlugin();
    if (!sessionPlugin) {
      return syntheticError(503, 'native_unavailable', 'Native session plugin is unavailable.');
    }

    const { url, pathname, pathQuery } = rewriteNativeUrl(input, apiOrigin);
    const method = String(init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    headers.delete('cookie');
    headers.delete('Cookie');
    const skipPresence = headers.get('x-mythseal-skip-presence') === 'true';
    headers.delete('x-mythseal-skip-presence');
    headers.set('Mythseal-Client', `${platform}/${clientVersion}`);

    let envelope = null;
    try {
      const stored = await sessionPlugin.get();
      if (typeof stored?.envelope === 'string' && stored.envelope) {
        envelope = stored.envelope;
      }
    } catch {
      return syntheticError(503, 'native_unavailable', 'Could not access device Keychain.');
    }

    if (envelope) {
      headers.set('Authorization', `Mythseal ${envelope}`);
    }

    let bodyText = typeof init.body === 'string' ? init.body : '';

    // Auth OTP & Verify: enrich with device keys and sign X-Mythseal-Binding (envelope '')
    // so a signed-out device retains its AuthGuard known-device bucket (§4.3, §5.5).
    if (pathname === '/api/native/v1/auth/otp' && method === 'POST' && bodyText) {
      const keys = await safeDeviceKeys(sessionPlugin);
      if (keys?.bk) {
        try {
          const parsed = JSON.parse(bodyText);
          parsed.bk = keys.bk;
          bodyText = JSON.stringify(parsed);
        } catch {}
        const bindingHeader = await safeSignBinding(sessionPlugin, { method, pathQuery, body: bodyText, envelope: '' });
        if (bindingHeader) headers.set('X-Mythseal-Binding', bindingHeader);
      }
    } else if (pathname === '/api/native/v1/auth/verify' && method === 'POST' && bodyText) {
      const keys = await safeDeviceKeys(sessionPlugin);
      try {
        const parsed = JSON.parse(bodyText);
        if (!parsed.deviceCode) parsed.deviceCode = deviceCode;
        if (keys?.dk) parsed.dk = keys.dk;
        if (keys?.bk) parsed.bk = keys.bk;
        bodyText = JSON.stringify(parsed);
      } catch {}
      if (keys?.bk) {
        const bindingHeader = await safeSignBinding(sessionPlugin, { method, pathQuery, body: bodyText, envelope: '' });
        if (bindingHeader) headers.set('X-Mythseal-Binding', bindingHeader);
      }
    } else if (envelope) {
      // Authenticated calls: attach binding signature (no prompt) for seamless refresh rotation.
      const bindingHeader = await safeSignBinding(sessionPlugin, { method, pathQuery, body: bodyText, envelope });
      if (bindingHeader) headers.set('X-Mythseal-Binding', bindingHeader);

      // Account deletion: try Secure Enclave presence (dk) first unless email step-up
      // was just completed or caller explicitly skipped presence; else attach memory step-up proof.
      if (pathname === '/api/native/v1/account/delete' && method === 'POST') {
        let presenceHeader = null;
        if (!skipPresence && !preferStepUpProof) {
          presenceHeader = await safeSignPresence(sessionPlugin, { method, pathQuery, body: bodyText, envelope });
        }
        if (presenceHeader) {
          headers.set('X-Mythseal-Presence', presenceHeader);
        } else if (memoryStepUpProof) {
          headers.set('X-Mythseal-Step-Up', memoryStepUpProof);
        }
      }
    }

    const res = await fetchImpl(url, {
      ...init,
      method,
      credentials: 'omit',
      cache: 'no-store',
      headers,
      ...(bodyText ? { body: bodyText } : {}),
    });

    // Apply X-Mythseal-Session rotation or clear BEFORE returning Response (while still under lock).
    const sessionHeader = res.headers.get('x-mythseal-session');
    if (sessionHeader === 'cleared') {
      memoryStepUpProof = null;
      preferStepUpProof = false;
      try { await sessionPlugin.clear(); } catch {}
    } else if (typeof sessionHeader === 'string' && sessionHeader.startsWith('ms1.')) {
      try { await sessionPlugin.set({ envelope: sessionHeader }); } catch {}
    }

    // Capture memory-only step-up proof (never persisted to disk/Keychain).
    if (res.ok && (pathname === '/api/native/v1/auth/verify' || pathname === '/api/native/v1/account/step-up/verify')) {
      const cloned = await res.clone().json().catch(() => null);
      const proof = cloned?.stepUp?.proof || cloned?.proof || null;
      if (typeof proof === 'string' && proof.startsWith('su1.')) {
        memoryStepUpProof = proof;
        preferStepUpProof = pathname === '/api/native/v1/account/step-up/verify';
      }
    }
    if (res.ok && pathname === '/api/native/v1/account/delete') {
      memoryStepUpProof = null;
      preferStepUpProof = false;
    }

    return res;
  }

  return {
    mode: 'native',
    platform,
    clientVersion,
    apiOrigin,
    deviceCode,
    fetch: nativeFetch,
    withSessionLock,
    hasMemoryStepUp: () => Boolean(memoryStepUpProof),
    clearMemoryStepUp() { memoryStepUpProof = null; preferStepUpProof = false; },
    async hasPresenceKey() {
      const sessionPlugin = getPlugin();
      if (!sessionPlugin) return false;
      const keys = await safeDeviceKeys(sessionPlugin);
      return Boolean(keys?.dk);
    },
  };
}
