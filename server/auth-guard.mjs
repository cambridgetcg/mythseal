// AuthGuard SQLite-backed Durable Object and MythsealOps helpers
// (PLATFORM-AUTH-DESIGN-2026-12.md §4.7, §5.5, §5.5a).
//
// Designed with zero Cloudflare-only imports so the exact same class runs on
// Cloudflare Workers (new_sqlite_classes: ["AuthGuard"]) and in zero-socket Node tests.

import {
  hmacEmailKey,
  hmacUidKey,
  deletionIntentKey,
  safeEqual,
  sha256Hex,
  isValidHex64,
} from './auth-proofs.mjs';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const AUTH_GUARD_DEFAULTS = Object.freeze({
  timeoutMs: 2000,
  resendCooldownMs: 60 * SECOND_MS,
  addressDailyLimit: 10,
  deviceDailyLimit: 10,
  maxWrongTries: 8,
  stepUpDailyLimit: 5,
  stepUpCodeTtlMs: 10 * MINUTE_MS,
  perIpDailyLimit: 20,
  counterTtlMs: 24 * HOUR_MS,
  globalCounterTtlMs: 48 * HOUR_MS,
  knownDeviceTtlMs: 400 * DAY_MS,
  intentAlertAgeMs: 7 * DAY_MS,
  intentMaxAgeMs: 30 * DAY_MS,
  intentInFlightLockMs: 30 * SECOND_MS,
  freeHourlyLimit: 25,
  freeDailyLimit: 80,
  proHourlyLimit: 150,
  proDailyLimit: 1200,
  stepUpReserveRatio: 0.2,
});

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function parsePositiveInt(value, fallback) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

function budgetForEnv(env) {
  const isPro = env?.AUTH_GUARD_PLAN === 'pro';
  const hourly = parsePositiveInt(
    env?.AUTH_GUARD_HOURLY_LIMIT,
    isPro ? AUTH_GUARD_DEFAULTS.proHourlyLimit : AUTH_GUARD_DEFAULTS.freeHourlyLimit,
  );
  const daily = parsePositiveInt(
    env?.AUTH_GUARD_DAILY_LIMIT,
    isPro ? AUTH_GUARD_DEFAULTS.proDailyLimit : AUTH_GUARD_DEFAULTS.freeDailyLimit,
  );
  const perIpDaily = parsePositiveInt(env?.AUTH_GUARD_IP_DAILY_LIMIT, AUTH_GUARD_DEFAULTS.perIpDailyLimit);
  const stepUpReserveHourly = Math.ceil(hourly * AUTH_GUARD_DEFAULTS.stepUpReserveRatio);
  const stepUpReserveDaily = Math.ceil(daily * AUTH_GUARD_DEFAULTS.stepUpReserveRatio);
  return {
    hourly,
    daily,
    perIpDaily,
    signInHourly: Math.max(1, hourly - stepUpReserveHourly),
    signInDaily: Math.max(1, daily - stepUpReserveDaily),
  };
}

function pruneTimestamps(list, cutoffMs) {
  return Array.isArray(list) ? list.filter(ts => typeof ts === 'number' && ts > cutoffMs) : [];
}

/**
 * Single SQLite-backed Durable Object class handling four instance namespaces:
 * - `a:<hmac(email)>` — per-address & per-known-device sign-in counters
 * - `u:<hmac(uid)>` — per-user Worker-issued step-up codes & 5/day budget
 * - `i:<sha256(d)>` — deletion intent tracking
 * - `global` — global + per-IP/64 send budgets and alert counters
 */
export class AuthGuard {
  constructor(state, env = {}, { now = () => Date.now() } = {}) {
    this.state = state;
    this.env = env;
    this.now = now;
    this.initialized = false;
  }

  ensureSchema() {
    if (this.initialized) return;
    this.state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv_entries (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.initialized = true;
  }

  readEntry(key, nowMs) {
    this.ensureSchema();
    const rows = this.state.storage.sql
      .exec('SELECT v, expires_at FROM kv_entries WHERE k = ?', key)
      .toArray();
    if (!rows.length) return null;
    const row = rows[0];
    if (row.expires_at <= nowMs) {
      this.state.storage.sql.exec('DELETE FROM kv_entries WHERE k = ?', key);
      return null;
    }
    return { value: JSON.parse(row.v), expiresAt: row.expires_at };
  }

  writeEntry(key, value, expiresAt) {
    this.ensureSchema();
    this.state.storage.sql.exec(
      'INSERT OR REPLACE INTO kv_entries (k, v, expires_at) VALUES (?, ?, ?)',
      key,
      JSON.stringify(value),
      expiresAt,
    );
  }

  deleteEntry(key) {
    this.ensureSchema();
    this.state.storage.sql.exec('DELETE FROM kv_entries WHERE k = ?', key);
  }

  async syncAlarm(nowMs) {
    this.ensureSchema();
    this.state.storage.sql.exec('DELETE FROM kv_entries WHERE expires_at <= ?', nowMs);
    const rows = this.state.storage.sql
      .exec('SELECT MIN(expires_at) AS next_expiry, COUNT(*) AS total FROM kv_entries')
      .toArray();
    const total = rows[0]?.total ?? 0;
    const nextExpiry = rows[0]?.next_expiry ?? null;
    if (total === 0) {
      if (typeof this.state.storage.deleteAlarm === 'function') {
        await this.state.storage.deleteAlarm();
      }
      if (typeof this.state.storage.deleteAll === 'function') {
        await this.state.storage.deleteAll();
        this.initialized = false;
      }
      return;
    }
    if (nextExpiry !== null && typeof this.state.storage.setAlarm === 'function') {
      await this.state.storage.setAlarm(nextExpiry);
    }
  }

  async alarm() {
    const nowMs = this.now();
    await this.syncAlarm(nowMs);
  }

  // ---- Per-address & per-known-device sign-in controls ----

  async handleAddressSend(body, nowMs) {
    const deviceKey = typeof body.deviceKey === 'string' && body.deviceKey ? body.deviceKey : null;
    const deviceEntry = deviceKey ? this.readEntry(`device:${deviceKey}`, nowMs) : null;
    const knownDevice = Boolean(deviceEntry?.value?.known);
    const bucketKey = knownDevice ? `device:${deviceKey}` : 'bucket:unknown';
    const ttlMs = knownDevice ? AUTH_GUARD_DEFAULTS.knownDeviceTtlMs : AUTH_GUARD_DEFAULTS.counterTtlMs;
    const dailyLimit = knownDevice ? AUTH_GUARD_DEFAULTS.deviceDailyLimit : AUTH_GUARD_DEFAULTS.addressDailyLimit;

    const existing = knownDevice
      ? deviceEntry.value
      : (this.readEntry(bucketKey, nowMs)?.value ?? { known: false, sends: [], lastSentAt: 0, wrongCount: 0, windowClosed: false });

    const sends = pruneTimestamps(existing.sends, nowMs - DAY_MS);
    if (existing.lastSentAt && nowMs - existing.lastSentAt < AUTH_GUARD_DEFAULTS.resendCooldownMs) {
      const retryAfter = Math.max(1, Math.ceil((AUTH_GUARD_DEFAULTS.resendCooldownMs - (nowMs - existing.lastSentAt)) / SECOND_MS));
      return jsonResponse({ allowed: false, status: 429, code: 'rate_limited', retryAfter, knownDevice });
    }
    if (sends.length >= dailyLimit) {
      return jsonResponse({ allowed: false, status: 429, code: 'code_daily_limit', knownDevice });
    }

    sends.push(nowMs);
    const updated = {
      ...existing,
      known: knownDevice,
      sends,
      lastSentAt: nowMs,
      lastUsedAt: nowMs,
      wrongCount: 0,
      windowClosed: false,
    };
    this.writeEntry(bucketKey, updated, nowMs + ttlMs);
    await this.syncAlarm(nowMs);
    return jsonResponse({ allowed: true, knownDevice, retryAfter: 60 });
  }

  async handleAddressCheckVerify(body, nowMs) {
    const deviceKey = typeof body.deviceKey === 'string' && body.deviceKey ? body.deviceKey : null;
    const deviceEntry = deviceKey ? this.readEntry(`device:${deviceKey}`, nowMs) : null;
    const knownDevice = Boolean(deviceEntry?.value?.known);
    const bucket = knownDevice
      ? deviceEntry.value
      : this.readEntry('bucket:unknown', nowMs)?.value;

    if (bucket?.windowClosed) {
      return jsonResponse({ allowed: false, status: 429, code: 'code_window_closed', knownDevice });
    }
    return jsonResponse({ allowed: true, knownDevice });
  }

  async handleAddressVerifyFailure(body, nowMs) {
    const deviceKey = typeof body.deviceKey === 'string' && body.deviceKey ? body.deviceKey : null;
    const deviceEntry = deviceKey ? this.readEntry(`device:${deviceKey}`, nowMs) : null;
    const knownDevice = Boolean(deviceEntry?.value?.known);
    const bucketKey = knownDevice ? `device:${deviceKey}` : 'bucket:unknown';
    const ttlMs = knownDevice ? AUTH_GUARD_DEFAULTS.knownDeviceTtlMs : AUTH_GUARD_DEFAULTS.counterTtlMs;

    const existing = knownDevice
      ? deviceEntry.value
      : (this.readEntry(bucketKey, nowMs)?.value ?? { known: false, sends: [], lastSentAt: 0, wrongCount: 0, windowClosed: false });

    const wrongCount = (existing.wrongCount ?? 0) + 1;
    const windowClosed = wrongCount >= AUTH_GUARD_DEFAULTS.maxWrongTries;
    this.writeEntry(bucketKey, { ...existing, wrongCount, windowClosed, lastUsedAt: nowMs }, nowMs + ttlMs);
    await this.syncAlarm(nowMs);
    return jsonResponse({
      knownDevice,
      wrongCount,
      windowClosed,
      status: windowClosed ? 429 : 400,
      code: windowClosed ? 'code_window_closed' : 'invalid_code',
    });
  }

  async handleAddressVerifySuccess(body, nowMs) {
    const deviceKey = typeof body.deviceKey === 'string' && body.deviceKey ? body.deviceKey : null;
    const unknownEntry = this.readEntry('bucket:unknown', nowMs);
    if (unknownEntry) {
      this.writeEntry(
        'bucket:unknown',
        { ...unknownEntry.value, wrongCount: 0, windowClosed: false },
        nowMs + AUTH_GUARD_DEFAULTS.counterTtlMs,
      );
    }
    if (deviceKey) {
      const existing = this.readEntry(`device:${deviceKey}`, nowMs)?.value;
      const sends = pruneTimestamps(existing?.sends, nowMs - DAY_MS);
      this.writeEntry(
        `device:${deviceKey}`,
        {
          known: true,
          firstSeenAt: existing?.firstSeenAt ?? nowMs,
          lastUsedAt: nowMs,
          lastSentAt: existing?.lastSentAt ?? 0,
          sends,
          wrongCount: 0,
          windowClosed: false,
        },
        nowMs + AUTH_GUARD_DEFAULTS.knownDeviceTtlMs,
      );
    }
    await this.syncAlarm(nowMs);
    return jsonResponse({ ok: true });
  }

  // ---- Per-user step-up code issuance & verification ----

  async handleStepUpIssue(body, nowMs) {
    const { purpose, codeHmac } = body;
    if (typeof purpose !== 'string' || !purpose || typeof codeHmac !== 'string' || !isValidHex64(codeHmac)) {
      return jsonResponse({ allowed: false, status: 400, code: 'invalid_request' }, 400);
    }
    const existing = this.readEntry('stepup:bucket', nowMs)?.value ?? { sends: [], lastSentAt: 0 };
    const sends = pruneTimestamps(existing.sends, nowMs - DAY_MS);

    if (existing.lastSentAt && nowMs - existing.lastSentAt < AUTH_GUARD_DEFAULTS.resendCooldownMs) {
      const retryAfter = Math.max(1, Math.ceil((AUTH_GUARD_DEFAULTS.resendCooldownMs - (nowMs - existing.lastSentAt)) / SECOND_MS));
      return jsonResponse({ allowed: false, status: 429, code: 'rate_limited', retryAfter });
    }
    if (sends.length >= AUTH_GUARD_DEFAULTS.stepUpDailyLimit) {
      return jsonResponse({ allowed: false, status: 429, code: 'step_up_budget' });
    }

    sends.push(nowMs);
    this.writeEntry('stepup:bucket', { sends, lastSentAt: nowMs }, nowMs + AUTH_GUARD_DEFAULTS.counterTtlMs);
    this.writeEntry(
      'stepup:active',
      {
        purpose,
        codeHmac,
        issuedAt: nowMs,
        wrongCount: 0,
        windowClosed: false,
      },
      nowMs + AUTH_GUARD_DEFAULTS.stepUpCodeTtlMs,
    );
    await this.syncAlarm(nowMs);
    return jsonResponse({ allowed: true, retryAfter: 60 });
  }

  async handleStepUpVerify(body, nowMs) {
    const { purpose, codeHmac } = body;
    if (typeof purpose !== 'string' || !purpose || typeof codeHmac !== 'string' || !isValidHex64(codeHmac)) {
      return jsonResponse({ verified: false, status: 400, code: 'invalid_code' });
    }
    const activeEntry = this.readEntry('stepup:active', nowMs);
    if (!activeEntry) {
      return jsonResponse({ verified: false, status: 400, code: 'invalid_code' });
    }
    const active = activeEntry.value;
    if (active.windowClosed) {
      return jsonResponse({ verified: false, status: 429, code: 'code_window_closed' });
    }
    if (active.purpose !== purpose || !safeEqual(active.codeHmac, codeHmac)) {
      const wrongCount = (active.wrongCount ?? 0) + 1;
      const windowClosed = wrongCount >= AUTH_GUARD_DEFAULTS.maxWrongTries;
      this.writeEntry('stepup:active', { ...active, wrongCount, windowClosed }, activeEntry.expiresAt);
      await this.syncAlarm(nowMs);
      return jsonResponse({
        verified: false,
        status: windowClosed ? 429 : 400,
        code: windowClosed ? 'code_window_closed' : 'invalid_code',
      });
    }
    this.deleteEntry('stepup:active');
    await this.syncAlarm(nowMs);
    return jsonResponse({ verified: true, purpose: active.purpose });
  }

  // ---- Global send budget & alert counters ----

  async handleGlobalConsumeSend(body, nowMs) {
    const kind = body.kind === 'stepup' ? 'stepup' : 'signin';
    const ipBucket = typeof body.ipBucket === 'string' && body.ipBucket ? body.ipBucket : null;
    const budget = budgetForEnv(this.env);
    const ttl = nowMs + AUTH_GUARD_DEFAULTS.globalCounterTtlMs;

    const state = this.readEntry('global:sends', nowMs)?.value ?? { all: [], signin: [], stepup: [] };
    const alerts = this.readEntry('global:alerts', nowMs)?.value ?? {
      globalBudgetTrips: 0,
      ipBudgetTrips: 0,
      addressLockouts: 0,
      reviewSignIns: 0,
    };

    const allDay = pruneTimestamps(state.all, nowMs - DAY_MS);
    const allHour = pruneTimestamps(allDay, nowMs - HOUR_MS);
    const signInDay = pruneTimestamps(state.signin, nowMs - DAY_MS);
    const signInHour = pruneTimestamps(signInDay, nowMs - HOUR_MS);
    const stepUpDay = pruneTimestamps(state.stepup, nowMs - DAY_MS);

    // Total ceiling applies to both; sign-in also respects the 20% step-up reserve.
    const overTotal = allHour.length >= budget.hourly || allDay.length >= budget.daily;
    const overSignInShare = kind === 'signin' && (signInHour.length >= budget.signInHourly || signInDay.length >= budget.signInDaily);
    if (overTotal || overSignInShare) {
      alerts.globalBudgetTrips += 1;
      this.writeEntry('global:alerts', alerts, ttl);
      await this.syncAlarm(nowMs);
      return jsonResponse({ allowed: false, status: 503, code: 'email_unavailable', reason: 'global_budget' });
    }

    if (kind === 'signin' && ipBucket) {
      const ipKey = `ip:${ipBucket}`;
      const ipState = this.readEntry(ipKey, nowMs)?.value ?? { sends: [] };
      const ipDay = pruneTimestamps(ipState.sends, nowMs - DAY_MS);
      if (ipDay.length >= budget.perIpDaily) {
        alerts.ipBudgetTrips += 1;
        this.writeEntry('global:alerts', alerts, ttl);
        await this.syncAlarm(nowMs);
        return jsonResponse({ allowed: false, status: 503, code: 'email_unavailable', reason: 'ip_daily_budget' });
      }
      ipDay.push(nowMs);
      this.writeEntry(ipKey, { sends: ipDay }, ttl);
    }

    allDay.push(nowMs);
    if (kind === 'stepup') stepUpDay.push(nowMs);
    else signInDay.push(nowMs);

    this.writeEntry('global:sends', { all: allDay, signin: signInDay, stepup: stepUpDay }, ttl);
    await this.syncAlarm(nowMs);
    return jsonResponse({ allowed: true });
  }

  async handleGlobalRecordAlert(body, nowMs) {
    const ttl = nowMs + AUTH_GUARD_DEFAULTS.globalCounterTtlMs;
    const alerts = this.readEntry('global:alerts', nowMs)?.value ?? {
      globalBudgetTrips: 0,
      ipBudgetTrips: 0,
      addressLockouts: 0,
      reviewSignIns: 0,
    };
    if (body.kind === 'address_lockout') alerts.addressLockouts += 1;
    if (body.kind === 'review_sign_in') alerts.reviewSignIns += 1;
    this.writeEntry('global:alerts', alerts, ttl);
    await this.syncAlarm(nowMs);
    return jsonResponse({ ok: true });
  }

  async handleGlobalCounters(nowMs) {
    const state = this.readEntry('global:sends', nowMs)?.value ?? { all: [], signin: [], stepup: [] };
    const alerts = this.readEntry('global:alerts', nowMs)?.value ?? {
      globalBudgetTrips: 0,
      ipBudgetTrips: 0,
      addressLockouts: 0,
      reviewSignIns: 0,
    };
    const allDay = pruneTimestamps(state.all, nowMs - DAY_MS);
    const allHour = pruneTimestamps(allDay, nowMs - HOUR_MS);
    const signInDay = pruneTimestamps(state.signin, nowMs - DAY_MS);
    const stepUpDay = pruneTimestamps(state.stepup, nowMs - DAY_MS);
    return jsonResponse({
      sendsLastHour: allHour.length,
      sendsLastDay: allDay.length,
      signInLastDay: signInDay.length,
      stepUpLastDay: stepUpDay.length,
      alerts,
    });
  }

  // ---- Deletion intents (`i:<sha256(d)>`) ----

  async handleIntentOpen(body, nowMs) {
    const { uid, reqHash, platform, method } = body;
    if (!uid || !isValidHex64(reqHash)) {
      return jsonResponse({ ok: false, status: 400, code: 'invalid_request' }, 400);
    }
    const existing = this.readEntry('intent', nowMs)?.value;
    if (existing) {
      if (existing.uid !== uid) {
        return jsonResponse({ ok: false, status: 409, code: 'deletion_pending' });
      }
      if (existing.inFlight && nowMs - existing.updatedAt < AUTH_GUARD_DEFAULTS.intentInFlightLockMs) {
        return jsonResponse({ ok: false, status: 409, code: 'deletion_pending' });
      }
      const resumed = { ...existing, inFlight: true, updatedAt: nowMs };
      this.writeEntry('intent', resumed, existing.createdAt + AUTH_GUARD_DEFAULTS.intentMaxAgeMs);
      await this.syncAlarm(nowMs);
      return jsonResponse({ ok: true, resumed: true, intent: resumed });
    }

    const created = {
      uid,
      reqHash,
      platform,
      method,
      createdAt: nowMs,
      updatedAt: nowMs,
      inFlight: true,
    };
    this.writeEntry('intent', created, nowMs + AUTH_GUARD_DEFAULTS.intentMaxAgeMs);
    await this.syncAlarm(nowMs);
    return jsonResponse({ ok: true, resumed: false, intent: created });
  }

  async handleIntentRelease(nowMs) {
    const existing = this.readEntry('intent', nowMs);
    if (existing) {
      this.writeEntry('intent', { ...existing.value, inFlight: false, updatedAt: nowMs }, existing.expiresAt);
      await this.syncAlarm(nowMs);
    }
    return jsonResponse({ ok: true });
  }

  async handleIntentStatus(nowMs) {
    const existing = this.readEntry('intent', nowMs)?.value;
    if (!existing) return jsonResponse({ open: false });
    return jsonResponse({
      open: true,
      alertOverdue: nowMs - existing.createdAt >= AUTH_GUARD_DEFAULTS.intentAlertAgeMs,
      intent: existing,
    });
  }

  async handleIntentClose(nowMs) {
    this.deleteEntry('intent');
    await this.syncAlarm(nowMs);
    return jsonResponse({ closed: true });
  }

  async fetch(request) {
    const nowMs = this.now();
    const path = new URL(request.url).pathname;
    const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};

    switch (path) {
      case '/address/send': return this.handleAddressSend(body, nowMs);
      case '/address/check-verify': return this.handleAddressCheckVerify(body, nowMs);
      case '/address/verify-failure': return this.handleAddressVerifyFailure(body, nowMs);
      case '/address/verify-success': return this.handleAddressVerifySuccess(body, nowMs);
      case '/stepup/issue': return this.handleStepUpIssue(body, nowMs);
      case '/stepup/verify': return this.handleStepUpVerify(body, nowMs);
      case '/global/consume-send': return this.handleGlobalConsumeSend(body, nowMs);
      case '/global/record-alert': return this.handleGlobalRecordAlert(body, nowMs);
      case '/global/counters': return this.handleGlobalCounters(nowMs);
      case '/intent/open': return this.handleIntentOpen(body, nowMs);
      case '/intent/release': return this.handleIntentRelease(nowMs);
      case '/intent/status': return this.handleIntentStatus(nowMs);
      case '/intent/close': return this.handleIntentClose(nowMs);
      default: return jsonResponse({ error: 'not_found' }, 404);
    }
  }
}

export class AuthGuardUnavailableError extends Error {
  constructor(message = 'AuthGuard is temporarily unavailable.') {
    super(message);
    this.status = 503;
    this.code = 'guard_unavailable';
  }
}

/**
 * Wraps Durable Object calls with a strict 2 s fail-closed timeout per §5.5a.
 */
export function createAuthGuardClient(env, { timeoutMs = AUTH_GUARD_DEFAULTS.timeoutMs } = {}) {
  const namespace = env?.AUTH_GUARD;
  const emailHmacKey = env?.EMAIL_HMAC_KEY;

  async function callObject(objectName, path, method = 'POST', body = undefined) {
    if (!namespace || typeof namespace.idFromName !== 'function' || typeof namespace.get !== 'function') {
      throw new AuthGuardUnavailableError();
    }
    const stub = namespace.get(namespace.idFromName(objectName));
    let timer;
    try {
      const fetchPromise = stub.fetch(new Request(`https://auth-guard.internal${path}`, {
        method,
        ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      }));
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new AuthGuardUnavailableError()), timeoutMs);
      });
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      if (!res || res.status >= 500) throw new AuthGuardUnavailableError();
      const parsed = await res.json();
      if (!parsed || typeof parsed !== 'object') throw new AuthGuardUnavailableError();
      return parsed;
    } catch (error) {
      if (error instanceof AuthGuardUnavailableError) throw error;
      throw new AuthGuardUnavailableError();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function requireHmacKey() {
    if (typeof emailHmacKey !== 'string' || !emailHmacKey) {
      throw new AuthGuardUnavailableError();
    }
    return emailHmacKey;
  }

  return {
    isConfigured: () => Boolean(namespace && typeof namespace.idFromName === 'function' && emailHmacKey),
    async checkAddressSend(email, deviceKey) {
      const key = await hmacEmailKey(requireHmacKey(), email);
      return callObject(key, '/address/send', 'POST', { deviceKey });
    },
    async checkAddressVerify(email, deviceKey) {
      const key = await hmacEmailKey(requireHmacKey(), email);
      return callObject(key, '/address/check-verify', 'POST', { deviceKey });
    },
    async recordAddressVerifyFailure(email, deviceKey) {
      const key = await hmacEmailKey(requireHmacKey(), email);
      return callObject(key, '/address/verify-failure', 'POST', { deviceKey });
    },
    async recordAddressVerifySuccess(email, deviceKey) {
      const key = await hmacEmailKey(requireHmacKey(), email);
      return callObject(key, '/address/verify-success', 'POST', { deviceKey });
    },
    async issueStepUpCode(uid, purpose, codeHmac) {
      const key = await hmacUidKey(requireHmacKey(), uid);
      return callObject(key, '/stepup/issue', 'POST', { purpose, codeHmac });
    },
    async verifyStepUpCode(uid, purpose, codeHmac) {
      const key = await hmacUidKey(requireHmacKey(), uid);
      return callObject(key, '/stepup/verify', 'POST', { purpose, codeHmac });
    },
    async consumeGlobalSend(kind, ipBucket) {
      return callObject('global', '/global/consume-send', 'POST', { kind, ipBucket });
    },
    async recordAlert(kind) {
      return callObject('global', '/global/record-alert', 'POST', { kind });
    },
    async counters() {
      return callObject('global', '/global/counters', 'GET');
    },
    async openDeletionIntent({ uid, reqHash, platform, method }) {
      const key = await deletionIntentKey(reqHash, { isHash: true });
      return callObject(key, '/intent/open', 'POST', { uid, reqHash, platform, method });
    },
    async releaseDeletionIntent(reqHash) {
      const key = await deletionIntentKey(reqHash, { isHash: true });
      return callObject(key, '/intent/release', 'POST', {});
    },
    async getDeletionIntent(reqHash) {
      const key = await deletionIntentKey(reqHash, { isHash: true });
      return callObject(key, '/intent/status', 'GET');
    },
    async closeDeletionIntent(reqHash) {
      const key = await deletionIntentKey(reqHash, { isHash: true });
      return callObject(key, '/intent/close', 'POST', {});
    },
  };
}

/**
 * Operational surface for mythseal-watch and mythseal-account-deleter (§5.5a):
 * exposes ONLY counters(), diskUsage(), intent(reqHash), and closeIntent(reqHash).
 * Never mounted on any public HTTP route.
 */
export function createMythsealOps(env, { createClient } = {}) {
  const guard = createAuthGuardClient(env);
  return {
    async counters() {
      return guard.counters();
    },
    async diskUsage() {
      if (!env?.SUPABASE_URL || !env?.SUPABASE_PUBLISHABLE_KEY || typeof createClient !== 'function') {
        throw new Error('Supabase client is not configured');
      }
      const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const result = await supabase.rpc('mythseal_db_usage');
      if (result.error || typeof result.data?.percent !== 'number') {
        throw new Error('Could not read database disk usage');
      }
      return { percent: result.data.percent };
    },
    async intent(reqHash) {
      if (!isValidHex64(reqHash)) throw new Error('Invalid request hash');
      return guard.getDeletionIntent(reqHash);
    },
    async closeIntent(reqHash) {
      if (!isValidHex64(reqHash)) throw new Error('Invalid request hash');
      return guard.closeDeletionIntent(reqHash);
    },
  };
}

/**
 * In-memory SQLite-like Durable Object namespace for deterministic, zero-socket
 * Node unit tests. Exercises the exact AuthGuard SQL queries, alarm lifecycle,
 * and deleteAll() cleanup path.
 */
export function createInMemoryAuthGuardNamespace(env = {}, { now = () => Date.now() } = {}) {
  const instances = new Map();

  function makeState() {
    const table = new Map();
    let alarmAt = null;
    let deletedAllCount = 0;

    const sql = {
      exec(query, ...params) {
        const normalized = query.replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('CREATE TABLE IF NOT EXISTS kv_entries')) {
          return { toArray: () => [] };
        }
        if (normalized === 'SELECT v, expires_at FROM kv_entries WHERE k = ?') {
          const row = table.get(params[0]);
          return { toArray: () => (row ? [{ v: row.v, expires_at: row.expires_at }] : []) };
        }
        if (normalized === 'INSERT OR REPLACE INTO kv_entries (k, v, expires_at) VALUES (?, ?, ?)') {
          table.set(params[0], { v: params[1], expires_at: params[2] });
          return { toArray: () => [] };
        }
        if (normalized === 'DELETE FROM kv_entries WHERE k = ?') {
          table.delete(params[0]);
          return { toArray: () => [] };
        }
        if (normalized === 'DELETE FROM kv_entries WHERE expires_at <= ?') {
          const cutoff = params[0];
          for (const [k, row] of table.entries()) {
            if (row.expires_at <= cutoff) table.delete(k);
          }
          return { toArray: () => [] };
        }
        if (normalized === 'SELECT MIN(expires_at) AS next_expiry, COUNT(*) AS total FROM kv_entries') {
          let min = null;
          for (const row of table.values()) {
            if (min === null || row.expires_at < min) min = row.expires_at;
          }
          return { toArray: () => [{ next_expiry: min, total: table.size }] };
        }
        throw new Error(`Unsupported AuthGuard SQL query in test harness: ${normalized}`);
      },
    };

    return {
      storage: {
        sql,
        async setAlarm(ts) { alarmAt = ts; },
        async deleteAlarm() { alarmAt = null; },
        async deleteAll() { table.clear(); alarmAt = null; deletedAllCount += 1; },
      },
      inspect: () => ({ size: table.size, alarmAt, deletedAllCount, keys: [...table.keys()] }),
    };
  }

  return {
    idFromName(name) {
      return name;
    },
    get(id) {
      if (!instances.has(id)) {
        const state = makeState();
        instances.set(id, { state, instance: new AuthGuard(state, env, { now }) });
      }
      return instances.get(id).instance;
    },
    inspect(name) {
      return instances.get(name)?.state.inspect() ?? null;
    },
    async triggerAllAlarms() {
      for (const { state, instance } of instances.values()) {
        const { alarmAt } = state.inspect();
        if (alarmAt !== null && alarmAt <= now()) {
          await instance.alarm();
        }
      }
    },
    hashDeviceId: raw => sha256Hex(raw),
  };
}
