import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { validateSnapshot as validateJourneySnapshot, MAX_SNAPSHOT_BYTES } from '../cloud-save.mjs';
import {
  STEP_UP_TTL_SECONDS,
  REQUESTABLE_STEP_UP_PURPOSES,
  computeStepUpCodeHmac,
  decodeJwtPayload,
  hmacSha256Hex,
  isConfiguredReviewEmail,
  isValidRequestId,
  matchesReviewCredentials,
  mintRpcDeletionProof,
  mintStepUpProof,
  normalizeIpBucket,
  randomBase64Url,
  randomSixDigitCode,
  sha256Hex,
  verifyStepUpProof,
} from './auth-proofs.mjs';
import {
  AuthGuard,
  AuthGuardUnavailableError,
  createAuthGuardClient,
  createMythsealOps,
} from './auth-guard.mjs';

export { AuthGuard, createMythsealOps };

const AUTH_BODY_LIMIT = 4096;
const BACKUP_BODY_LIMIT = 530 * 1024;
const BACKUP_CURRENT_BODY_LIMIT = MAX_SNAPSHOT_BYTES + 16 * 1024;
const NEW_ACCOUNT_SNAPSHOT_LIMIT = 1024 * 1024;
const NEW_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const DEVICE_COOKIE_SECONDS = 365 * 24 * 60 * 60;
const ERASURE_LIST_TTL_SECONDS = 10 * 24 * 60 * 60;
const REFRESH_MARGIN_SECONDS = 5 * 60;
const TEXT_ENCODER = new TextEncoder();

const ROUTES = new Map([
  ['/api/v1/health', ['GET']],
  ['/api/v1/account', ['GET']],
  ['/api/v1/auth/otp', ['POST']],
  ['/api/v1/auth/verify', ['POST']],
  ['/api/v1/auth/logout', ['POST']],
  ['/api/v1/account/step-up/otp', ['POST']],
  ['/api/v1/account/step-up/verify', ['POST']],
  ['/api/v1/account/delete', ['POST']],
  ['/api/v1/account/delete/status', ['GET']],
  ['/api/v1/journey', ['GET', 'PUT', 'DELETE']],
  ['/api/v2/journey', ['GET', 'PUT', 'DELETE']],
  ['/api/v3/journey', ['GET', 'PUT', 'DELETE']],
]);

class ApiError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}
const failure = (status, code, message) => { throw new ApiError(status, code, message); };

// Map AuthSessionMissingError (supabase-js 2.116.0 returns status 400 with no code)
// alongside explicit 401/403/invalid-session codes (§4.5).
const invalidSession = error => [401, 403].includes(error?.status)
  || error?.name === 'AuthSessionMissingError'
  || [
    'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found',
    'user_not_found', 'bad_jwt', 'invalid_jwt', 'session_expired',
  ].includes(error?.code);

const validEmail = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function configuration(request, env) {
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { failure(503, 'account_unavailable', 'Account service is not configured.'); }
  const local = env.ALLOW_INSECURE_LOCAL_AUTH === 'true' && origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (origin.origin !== env.APP_ORIGIN || (!local && origin.protocol !== 'https:')) failure(503, 'account_unavailable', 'Account service is not configured.');
  if (new URL(request.url).origin !== origin.origin) failure(403, 'origin_rejected', 'Use the configured game origin.');
  return { origin: origin.origin, local, prefix: local ? 'mythseal-local-' : '__Host-mythseal-' };
}

function response(body, status, cookies, { cacheControl = 'no-store, private' } = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function cookieValue(request, name) {
  const matches = (request.headers.get('cookie') || '').split(';').map(value => value.trim()).filter(value => value.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  return /^[A-Za-z0-9._~-]{1,6000}$/.test(value) ? value : null;
}

function makeCookie(config, suffix, value, maxAge) {
  return `${config.prefix}${suffix}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.local ? '' : '; Secure'}`;
}

function sessionCookies(config, session = null) {
  const values = session ? [session.access_token, session.refresh_token] : ['', ''];
  if (session && (!values.every(value => typeof value === 'string' && /^[A-Za-z0-9._~-]+$/.test(value)) || values[0].length > 3500 || values[1].length > 1024)) {
    failure(502, 'account_unavailable', 'The account session could not be stored.');
  }
  return ['access', 'refresh'].map((name, index) => makeCookie(config, name, values[index], session ? SESSION_SECONDS : 0));
}

function stepUpCookie(config, proof = null) {
  return makeCookie(config, 'stepup', proof ?? '', proof ? STEP_UP_TTL_SECONDS : 0);
}

function deviceCookie(config, token) {
  return makeCookie(config, 'device', token, DEVICE_COOKIE_SECONDS);
}

async function jsonBody(request, maximum, config) {
  if (request.headers.get('origin') !== config.origin) failure(403, 'origin_rejected', 'The request origin was rejected.');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') failure(415, 'json_required', 'Send a JSON request.');
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maximum)) failure(413, 'request_too_large', 'The request is too large.');
  const reader = request.body?.getReader();
  if (!reader) failure(400, 'invalid_request', 'A JSON object is required.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); failure(413, 'request_too_large', 'The request is too large.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  let body;
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { failure(400, 'invalid_request', 'A valid JSON object is required.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) failure(400, 'invalid_request', 'A JSON object is required.');
  return body;
}

async function rateLimit(binding, key) {
  if (typeof binding?.limit !== 'function') failure(503, 'account_unavailable', 'Account protection is not configured.');
  let result;
  try { result = await binding.limit({ key }); } catch { failure(503, 'account_unavailable', 'Account protection is temporarily unavailable.'); }
  if (result?.success !== true) failure(429, 'rate_limited', 'Please wait before trying again.');
}

function clientIpBucket(request, config) {
  const raw = request.headers.get('cf-connecting-ip') || (config.local ? 'loopback' : null);
  const bucket = normalizeIpBucket(raw);
  if (!bucket) failure(503, 'account_unavailable', 'Account protection is temporarily unavailable.');
  return bucket;
}

function jwtExpiringWithin(token, marginSeconds, nowSeconds) {
  const payload = decodeJwtPayload(token);
  return Number.isFinite(payload?.exp) && payload.exp <= nowSeconds + marginSeconds;
}

function jwtSessionId(token) {
  const payload = decodeJwtPayload(token);
  if (typeof payload?.session_id === 'string' && payload.session_id) return payload.session_id;
  return 'web-session';
}

function safeUser(user) {
  if (!user || typeof user.id !== 'string' || !validEmail(user.email)) failure(502, 'account_unavailable', 'The account could not be verified.');
  return { id: user.id, email: user.email };
}

async function deliverStepUpMail(env, { to, purpose, code }) {
  const mailer = env?.MAILER;
  if (!mailer) failure(503, 'email_unavailable', 'Verification email service is temporarily unavailable.');
  try {
    if (typeof mailer.sendStepUpCode === 'function') {
      const result = await mailer.sendStepUpCode({
        to,
        purpose,
        code,
        subject: 'Mythseal 萬象契 · 帳戶操作確認碼',
      });
      if (result?.ok === false) failure(503, 'email_unavailable', 'The confirmation email could not be sent.');
      return;
    }
    if (typeof mailer.fetch === 'function') {
      const res = await mailer.fetch(new Request('https://mythseal-mailer.internal/step-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to,
          purpose,
          code,
          subject: 'Mythseal 萬象契 · 帳戶操作確認碼',
        }),
      }));
      if (!res.ok) failure(503, 'email_unavailable', 'The confirmation email could not be sent.');
      return;
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    failure(503, 'email_unavailable', 'The confirmation email could not be sent.');
  }
  failure(503, 'email_unavailable', 'Verification email service is temporarily unavailable.');
}

export function createAccountHandler({
  createClient = createSupabaseClient,
  validateSnapshot = validateJourneySnapshot,
  now = () => Date.now(),
  authGuardTimeoutMs = 2000,
} = {}) {
  return async function handleAccount(request, env) {
    let cookies = [];
    let sessionContext = null;
    let unsubscribe = () => {};
    let responseCacheControl = 'no-store, private';
    const reply = (body, status) => {
      const context = sessionContext;
      sessionContext = null;
      if (context?.verified && context.latest && (context.latest.access_token !== context.access || context.latest.refresh_token !== context.refresh)) {
        cookies = [...sessionCookies(context.config, context.latest), ...cookies];
      }
      return response(body, status, cookies, { cacheControl: responseCacheControl });
    };
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const methods = ROUTES.get(path);
      if (!methods) failure(404, 'not_found', 'This account endpoint does not exist.');
      if (!methods.includes(request.method)) failure(405, 'method_not_allowed', 'This request method is not supported.');
      const config = configuration(request, env);
      const nowMs = now();
      const nowSeconds = Math.floor(nowMs / 1000);
      const clientVersionHeader = request.headers.get('mythseal-client');
      const guard = createAuthGuardClient(env, { timeoutMs: authGuardTimeoutMs });
      const guardBindingPresent = Boolean(env.AUTH_GUARD);

      const client = () => {
        if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) failure(503, 'account_unavailable', 'Account service is not configured.');
        return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) },
        });
      };

      // ---- Phase 2: Public health probe (§5.3, §5.4a, §5.5) ----
      if (path === '/api/v1/health') {
        const ipBucket = clientIpBucket(request, config);
        await rateLimit(env.PUBLIC_IP, `public:${ipBucket}`);
        const supabase = client();
        const result = await supabase.rpc('mythseal_health');
        if (!result.error && result.data?.ok === true) {
          responseCacheControl = 'public, max-age=30';
          return reply({ ok: true }, 200);
        }
        return reply({ ok: false }, 503);
      }

      // ---- Phase 3: Sessionless deletion status check (§4.7, §5.4a) ----
      if (path === '/api/v1/account/delete/status') {
        const ipBucket = clientIpBucket(request, config);
        await rateLimit(env.PUBLIC_IP, `public:${ipBucket}`);
        const requestId = url.searchParams.get('d');
        if (!isValidRequestId(requestId)) {
          failure(400, 'invalid_request', 'A valid deletion request identifier is required.');
        }
        const reqHash = await sha256Hex(requestId);
        const supabase = client();
        const result = await supabase.rpc('mythseal_deletion_status', { p_request_hash: reqHash });
        if (result.error) failure(503, 'account_unavailable', 'Deletion status could not be checked right now.');
        if (result.data?.completed === true && typeof result.data?.receipt === 'string') {
          return reply({ state: 'completed', receipt: result.data.receipt }, 200);
        }
        if (guardBindingPresent) {
          const intent = await guard.getDeletionIntent(reqHash);
          if (intent?.open) return reply({ state: 'pending' }, 200);
        }
        return reply({ state: 'unknown' }, 200);
      }

      const journeyVersion = path === '/api/v3/journey' ? 3 : path === '/api/v2/journey' ? 2 : 1;
      const journeyVersions = [1, ...(env.JOURNEY_V2_ENABLED === 'true' ? [2] : []), ...(env.JOURNEY_V3_ENABLED === 'true' ? [3] : [])];
      if (journeyVersion > 1 && !journeyVersions.includes(journeyVersion)) failure(426, 'journey_version_unsupported', 'This journey version is not available for cloud backup yet.');

      const otpLimiter = env.AUTH_OTP_IP ?? env.AUTH_RATE_LIMIT;
      const verifyLimiter = env.AUTH_VERIFY_IP ?? env.AUTH_RATE_LIMIT;
      const emailEnabled = env.OTP_ENABLED === 'true'
        && typeof otpLimiter?.limit === 'function'
        && typeof verifyLimiter?.limit === 'function'
        && Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);

      const authenticate = async ({ optional = false, refreshAhead = false } = {}) => {
        const access = cookieValue(request, `${config.prefix}access`);
        const refresh = cookieValue(request, `${config.prefix}refresh`);
        const absent = () => {
          sessionContext = null;
          cookies = sessionCookies(config);
          if (optional) return null;
          failure(401, 'sign_in_required', 'Please sign in to access your cloud journey.');
        };
        if (!access || !refresh) {
          if (!access && !refresh && optional) return null;
          return absent();
        }
        const supabase = client();
        const context = sessionContext = { config, access, refresh, latest: null, verified: false };
        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
          // Capture only. Calling SDK methods from this callback can deadlock.
          if (session) context.latest = session;
        });
        unsubscribe = () => listener.subscription.unsubscribe();
        const restored = await supabase.auth.setSession({ access_token: access, refresh_token: refresh });
        if (restored.error) {
          if (invalidSession(restored.error)) return absent();
          failure(503, 'account_unavailable', 'Your account could not be checked. Please retry.');
        }
        if (
          refreshAhead
          && restored.data?.session?.access_token === access
          && jwtExpiringWithin(access, REFRESH_MARGIN_SECONDS, nowSeconds)
          && typeof supabase.auth.refreshSession === 'function'
        ) {
          const refreshed = await supabase.auth.refreshSession({ refresh_token: refresh });
          if (refreshed.error) {
            if (invalidSession(refreshed.error)) return absent();
            failure(503, 'account_unavailable', 'Your account session could not be refreshed. Please retry.');
          }
          if (refreshed.data?.session) {
            context.latest = refreshed.data.session;
          }
        }
        const verified = await supabase.auth.getUser();
        if (verified.error) {
          if (invalidSession(verified.error)) return absent();
          failure(503, 'account_unavailable', 'Your account could not be checked. Please retry.');
        }
        const rawUser = verified.data?.user;
        const user = safeUser(rawUser);
        if (!restored.data?.session && !context.latest) failure(503, 'account_unavailable', 'Your account session could not be refreshed.');
        context.latest ??= restored.data.session;
        context.verified = true;
        return {
          supabase,
          user,
          createdAt: typeof rawUser?.created_at === 'string' ? rawUser.created_at : null,
          sessionId: jwtSessionId(context.latest?.access_token ?? access),
        };
      };

      if (path === '/api/v1/account') {
        const account = await authenticate({ optional: true, refreshAhead: Boolean(clientVersionHeader) });
        return reply({ authenticated: Boolean(account), user: account?.user ?? null, emailEnabled, journeyVersions }, 200);
      }

      if (path === '/api/v1/auth/logout') {
        await jsonBody(request, AUTH_BODY_LIMIT, config);
        const hadStepUp = Boolean(cookieValue(request, `${config.prefix}stepup`));
        const clearCookies = () => [
          ...sessionCookies(config),
          ...(hadStepUp ? [stepUpCookie(config, null)] : []),
        ];
        try {
          const account = await authenticate({ optional: true });
          if (account) {
            const result = await account.supabase.auth.signOut({ scope: 'local' });
            if (result.error && !invalidSession(result.error)) failure(503, 'sign_out_incomplete', 'This browser was signed out; remote session revocation could not be confirmed.');
          }
        } catch (error) {
          sessionContext = null;
          cookies = clearCookies();
          if (error instanceof ApiError && error.status === 401) return reply({ authenticated: false }, 200);
          return reply({ error: { code: 'sign_out_incomplete', message: 'This browser was signed out; remote session revocation could not be confirmed.' } }, 503);
        }
        sessionContext = null;
        cookies = clearCookies();
        return reply({ authenticated: false }, 200);
      }

      if (path === '/api/v1/auth/otp' || path === '/api/v1/auth/verify') {
        const body = await jsonBody(request, AUTH_BODY_LIMIT, config);
        if (!emailEnabled) failure(503, 'email_unavailable', 'Email sign-in is being prepared. Your local journey is still available.');
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : body.email;
        if (!validEmail(email)) failure(400, 'invalid_email', 'Enter a valid email address.');
        const ipBucket = clientIpBucket(request, config);
        const isOtp = path.endsWith('/otp');
        await rateLimit(isOtp ? otpLimiter : verifyLimiter, `auth:${ipBucket}`);

        // OD9(b) fixed App Review sign-in path: restricted strictly to REVIEW_EMAIL
        // with constant-time HMAC verification and Worker secrets only.
        if (isConfiguredReviewEmail(env, email)) {
          if (isOtp) {
            return reply({ sent: true }, 200);
          }
          if (typeof body.token !== 'string' || !/^\d{6}$/.test(body.token)) {
            failure(400, 'invalid_code', 'Enter the six-digit email code.');
          }
          const matched = await matchesReviewCredentials(env, email, body.token);
          if (!matched) {
            failure(400, 'invalid_code', 'That code is invalid or expired. Request another code.');
          }
          const supabase = client();
          const result = await supabase.auth.signInWithPassword({ email, password: env.REVIEW_PASSWORD });
          if (result.error) {
            if (result.error.status >= 500 || !result.error.status) failure(503, 'account_unavailable', 'Sign-in could not be checked. Please retry.');
            failure(400, 'invalid_code', 'That code is invalid or expired. Request another code.');
          }
          const user = safeUser(result.data?.user);
          if (!result.data?.session) failure(502, 'account_unavailable', 'The sign-in session could not be created.');
          if (guard.isConfigured()) {
            await guard.recordAlert('review_sign_in').catch(() => {});
          }
          const outCookies = [...sessionCookies(config, result.data.session)];
          if (env.STEPUP_KEY) {
            const { proof } = await mintStepUpProof(env.STEPUP_KEY, {
              uid: user.id,
              sid: jwtSessionId(result.data.session.access_token),
              purpose: 'recent-sign-in',
              method: 'recent_sign_in',
              platform: 'web',
              nowSeconds,
            });
            outCookies.push(stepUpCookie(config, proof));
          }
          cookies = outCookies;
          return reply({ authenticated: true, user, emailEnabled, journeyVersions }, 200);
        }

        const existingDeviceToken = cookieValue(request, `${config.prefix}device`);
        let deviceKey = null;
        if (guardBindingPresent) {
          if (!env.EMAIL_HMAC_KEY) throw new AuthGuardUnavailableError();
          deviceKey = existingDeviceToken ? await hmacSha256Hex(env.EMAIL_HMAC_KEY, existingDeviceToken) : null;
        }

        const supabase = client();
        if (isOtp) {
          if (guardBindingPresent) {
            const addr = await guard.checkAddressSend(email, deviceKey);
            if (!addr.allowed) {
              failure(addr.status || 429, addr.code || 'rate_limited', 'Please wait before requesting another code.');
            }
            const glob = await guard.consumeGlobalSend('signin', ipBucket);
            if (!glob.allowed) {
              failure(503, 'email_unavailable', 'Email sign-in is temporarily unavailable. Your local journey is still available.');
            }
          }
          const result = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
          if (result.error) {
            if (result.error.status === 429) failure(429, 'rate_limited', 'Please wait before requesting another code.');
            failure(503, 'email_unavailable', 'The sign-in email could not be requested. Please retry later.');
          }
          return reply({ sent: true }, 200);
        }

        if (typeof body.token !== 'string' || !/^\d{6}$/.test(body.token)) failure(400, 'invalid_code', 'Enter the six-digit email code.');
        if (guardBindingPresent) {
          const check = await guard.checkAddressVerify(email, deviceKey);
          if (!check.allowed) {
            failure(check.status || 429, check.code || 'code_window_closed', 'Too many wrong attempts. Please request a new code.');
          }
        }
        const result = await supabase.auth.verifyOtp({ email, token: body.token, type: 'email' });
        if (result.error) {
          if (result.error.status === 429) failure(429, 'rate_limited', 'Please wait before trying another code.');
          if (result.error.status >= 500 || !result.error.status) failure(503, 'account_unavailable', 'Sign-in could not be checked. Please retry.');
          if (guardBindingPresent) {
            const fail = await guard.recordAddressVerifyFailure(email, deviceKey);
            if (fail.windowClosed && !fail.knownDevice) {
              await guard.recordAlert('address_lockout').catch(() => {});
            }
            if (fail.windowClosed) {
              failure(429, 'code_window_closed', 'Too many wrong attempts. Please request a new code.');
            }
          }
          failure(400, 'invalid_code', 'That code is invalid or expired. Request another code.');
        }
        const user = safeUser(result.data?.user);
        if (!result.data?.session) failure(502, 'account_unavailable', 'The sign-in session could not be created.');

        const outCookies = [...sessionCookies(config, result.data.session)];
        if (env.STEPUP_KEY) {
          const { proof } = await mintStepUpProof(env.STEPUP_KEY, {
            uid: user.id,
            sid: jwtSessionId(result.data.session.access_token),
            purpose: 'recent-sign-in',
            method: 'recent_sign_in',
            platform: 'web',
            nowSeconds,
          });
          outCookies.push(stepUpCookie(config, proof));
        }
        if (guardBindingPresent) {
          const finalDeviceToken = existingDeviceToken || randomBase64Url(24);
          const finalDeviceKey = existingDeviceToken ? deviceKey : await hmacSha256Hex(env.EMAIL_HMAC_KEY, finalDeviceToken);
          await guard.recordAddressVerifySuccess(email, finalDeviceKey);
          outCookies.push(deviceCookie(config, finalDeviceToken));
        }
        cookies = outCookies;
        return reply({ authenticated: true, user, emailEnabled, journeyVersions }, 200);
      }

      // ---- Phase 3: Worker-issued step-up codes & verification (§4.7, §5.4a) ----
      if (path === '/api/v1/account/step-up/otp') {
        const body = await jsonBody(request, AUTH_BODY_LIMIT, config);
        if (!REQUESTABLE_STEP_UP_PURPOSES.includes(body.purpose)) {
          failure(400, 'invalid_request', 'A valid step-up purpose is required.');
        }
        const account = await authenticate();
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        if (!env.STEPUP_KEY || !env.MAILER) failure(503, 'email_unavailable', 'Verification email service is temporarily unavailable.');

        const code = randomSixDigitCode();
        const codeHmac = await computeStepUpCodeHmac(env.STEPUP_KEY, account.user.id, body.purpose, code);
        const issued = await guard.issueStepUpCode(account.user.id, body.purpose, codeHmac);
        if (!issued.allowed) {
          failure(issued.status || 429, issued.code || 'step_up_budget', 'Please wait before requesting another confirmation code.');
        }
        const ipBucket = clientIpBucket(request, config);
        const glob = await guard.consumeGlobalSend('stepup', ipBucket);
        if (!glob.allowed) {
          failure(503, 'email_unavailable', 'Confirmation emails are temporarily unavailable. Please retry later.');
        }
        await deliverStepUpMail(env, { to: account.user.email, purpose: body.purpose, code });
        return reply({ sent: true, retryAfter: issued.retryAfter ?? 60 }, 200);
      }

      if (path === '/api/v1/account/step-up/verify') {
        const body = await jsonBody(request, AUTH_BODY_LIMIT, config);
        if (!REQUESTABLE_STEP_UP_PURPOSES.includes(body.purpose)) {
          failure(400, 'invalid_request', 'A valid step-up purpose is required.');
        }
        if (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) {
          failure(400, 'invalid_code', 'Enter the six-digit confirmation code.');
        }
        const account = await authenticate();
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        if (!env.STEPUP_KEY) failure(503, 'account_unavailable', 'Account confirmation is temporarily unavailable.');

        const codeHmac = await computeStepUpCodeHmac(env.STEPUP_KEY, account.user.id, body.purpose, body.code);
        const verified = await guard.verifyStepUpCode(account.user.id, body.purpose, codeHmac);
        if (!verified.verified) {
          failure(verified.status || 400, verified.code || 'invalid_code', 'That confirmation code is invalid or expired.');
        }
        const { proof, claim } = await mintStepUpProof(env.STEPUP_KEY, {
          uid: account.user.id,
          sid: account.sessionId,
          purpose: body.purpose,
          method: 'email_code',
          platform: 'web',
          nowSeconds,
        });
        cookies = [...cookies, stepUpCookie(config, proof)];
        return reply({ stepUp: { purpose: body.purpose, exp: claim.exp } }, 200);
      }

      // ---- Phase 3: Proof-verified account deletion (§4.7, §5.3, §5.4a, §5.5a) ----
      if (path === '/api/v1/account/delete') {
        const body = await jsonBody(request, AUTH_BODY_LIMIT, config);
        if (body.confirm !== 'delete-account' || !isValidRequestId(body.d)) {
          failure(400, 'invalid_request', 'A valid deletion confirmation and request identifier are required.');
        }
        const account = await authenticate();
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        if (!env.STEPUP_KEY || !env.RPC_PROOF_KEY) {
          failure(503, 'deletion_unavailable', 'Account deletion is temporarily unavailable. Please retry later.');
        }

        const rawStepUp = cookieValue(request, `${config.prefix}stepup`);
        const checkedStepUp = await verifyStepUpProof(env.STEPUP_KEY, rawStepUp, {
          uid: account.user.id,
          sid: account.sessionId,
          requiredPurpose: 'delete',
          nowSeconds,
        });
        if (!checkedStepUp.valid) {
          failure(403, 'step_up_required', 'Please confirm your identity before deleting your account.');
        }

        const reqHash = await sha256Hex(body.d);
        const intent = await guard.openDeletionIntent({
          uid: account.user.id,
          reqHash,
          platform: 'web',
          method: checkedStepUp.claim.method,
        });
        if (!intent.ok) {
          failure(intent.status || 409, intent.code || 'deletion_pending', 'Account deletion is already in progress.');
        }

        const { proof: rpcProof } = await mintRpcDeletionProof(env.RPC_PROOF_KEY, {
          uid: account.user.id,
          reqHash,
          method: checkedStepUp.claim.method,
          platform: 'web',
          nowSeconds,
        });

        const result = await account.supabase.rpc('mythseal_account_delete', {
          p_proof: rpcProof,
          p_request_hash: reqHash,
        });
        if (result.error || result.data?.deleted !== true || typeof result.data?.receipt !== 'string') {
          await guard.releaseDeletionIntent(reqHash).catch(() => {});
          if (result.error?.code === '42501') {
            failure(403, 'step_up_required', 'Please confirm your identity before deleting your account.');
          }
          failure(503, 'deletion_unavailable', 'Account deletion could not be completed. Please retry with the same request.');
        }

        // Write sha256(uid) to ERASURE_LIST KV (10-day TTL) BEFORE closing the intent (§5.5a).
        let erasureRecorded = true;
        if (typeof env.ERASURE_LIST?.put === 'function') {
          try {
            const uidHash = await sha256Hex(account.user.id);
            const dateLabel = new Date(nowMs).toISOString().slice(0, 10);
            await env.ERASURE_LIST.put(uidHash, dateLabel, { expirationTtl: ERASURE_LIST_TTL_SECONDS });
          } catch {
            erasureRecorded = false;
          }
        }
        if (erasureRecorded) {
          await guard.closeDeletionIntent(reqHash).catch(() => {});
        }

        sessionContext = null;
        cookies = [...sessionCookies(config), stepUpCookie(config, null)];
        return reply({ deleted: true, receipt: result.data.receipt }, 200);
      }

      // ---- Cloud Journey Backup / Restore / Tombstone ----
      let body;
      if (request.method !== 'GET') {
        body = await jsonBody(request, request.method === 'PUT' ? (journeyVersion > 1 ? BACKUP_CURRENT_BODY_LIMIT : BACKUP_BODY_LIMIT) : AUTH_BODY_LIMIT, config);
        if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 || body.expectedRevision >= Number.MAX_SAFE_INTEGER) failure(400, 'invalid_revision', 'A valid cloud revision is required.');
        if (env.CAP_OFF_BACKUP_WRITES === 'true') {
          failure(503, 'cloud_unavailable', 'Cloud backup writes are temporarily paused. Your local journey and restores are unaffected.');
        }
        // Refresh margin (§4.5): for clients announcing Mythseal-Client, ask for a
        // fresh access token before mutating so a slow upload cannot lose a rotated pair.
        if (clientVersionHeader) {
          const accessCookie = cookieValue(request, `${config.prefix}access`);
          if (accessCookie && jwtExpiringWithin(accessCookie, REFRESH_MARGIN_SECONDS, nowSeconds)) {
            failure(401, 'session_refresh_required', 'Refresh the session before retrying this backup write.');
          }
        }
      }
      const account = await authenticate();
      // This is a stale-tab guard, never an ownership selector. The verified
      // Supabase session remains the sole source of the database identity.
      if (request.headers.get('x-mythseal-account') !== account.user.id) {
        failure(401, 'account_changed', 'The account changed in another tab. Sign in again before changing your journey.');
      }
      if (request.method !== 'GET') await rateLimit(env.BACKUP_RATE_LIMIT, `backup:${account.user.id}`);
      if (request.method === 'PUT') {
        if (account.createdAt && body.snapshot && typeof body.snapshot === 'object') {
          const createdMs = Date.parse(account.createdAt);
          if (Number.isFinite(createdMs) && nowMs - createdMs < NEW_ACCOUNT_AGE_MS) {
            if (TEXT_ENCODER.encode(JSON.stringify(body.snapshot)).byteLength > NEW_ACCOUNT_SNAPSHOT_LIMIT) {
              failure(413, 'request_too_large', 'The journey snapshot exceeds the 1 MiB new-account limit.');
            }
          }
        }
        try { body.snapshot = validateSnapshot(body.snapshot, { version: journeyVersion }); } catch { failure(400, 'invalid_snapshot', 'The journey snapshot is invalid or too large.'); }
      }
      const operation = { GET: 'read', PUT: 'write', DELETE: 'delete' }[request.method];
      const parameters = request.method === 'PUT' ? { p_expected_revision: body.expectedRevision, p_snapshot: body.snapshot } : request.method === 'DELETE' ? { p_expected_revision: body.expectedRevision } : {};
      const result = await account.supabase.rpc(`mythseal_backup_${journeyVersion > 1 ? `v${journeyVersion}_` : ''}${operation}`, parameters);
      if (result.error) {
        if (result.error.code === 'PT409' || result.error.code === '40001') failure(409, 'revision_conflict', 'Your cloud journey changed. Load its current version before saving again.');
        if (result.error.code === '22023') failure(400, 'invalid_snapshot', 'The journey snapshot is invalid or too large.');
        if (result.error.code === '42501') failure(401, 'sign_in_required', 'Please sign in again.');
        failure(503, 'cloud_unavailable', 'Your cloud journey is temporarily unavailable.');
      }
      const backup = result.data;
      if (backup !== null) {
        if (!backup || !Number.isSafeInteger(backup.revision) || backup.revision < 1 || typeof backup.updatedAt !== 'string') failure(502, 'cloud_unavailable', 'The cloud journey response was invalid.');
        if (backup.snapshot !== null) {
          try { validateSnapshot(backup.snapshot, { version: journeyVersion }); } catch { failure(502, 'cloud_unavailable', 'The cloud journey response was invalid.'); }
        }
      } else if (request.method !== 'GET') failure(502, 'cloud_unavailable', 'The cloud change could not be confirmed.');
      if (request.method === 'PUT' && backup.snapshot === null) failure(502, 'cloud_unavailable', 'The cloud save could not be confirmed.');
      if (request.method === 'DELETE' && backup.snapshot !== null) failure(502, 'cloud_unavailable', 'The cloud deletion could not be confirmed.');
      return reply({ backup: backup?.snapshot === null ? null : backup, revision: backup?.revision ?? 0 }, 200);
    } catch (error) {
      if (error instanceof AuthGuardUnavailableError) {
        return reply({ error: { code: 'guard_unavailable', message: 'The request could not be processed right now. Please retry later.' } }, 503);
      }
      const problem = error instanceof ApiError ? error : new ApiError(503, 'account_unavailable', 'The account service is temporarily unavailable.');
      return reply({ error: { code: problem.code, message: problem.message } }, problem.status);
    } finally {
      unsubscribe();
    }
  };
}

const handleAccount = createAccountHandler();
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) return handleAccount(request, env);
    return env.ASSETS.fetch(request);
  },
};
