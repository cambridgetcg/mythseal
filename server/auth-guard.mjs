// AuthGuard SQLite-backed Durable Object and MythsealOps helpers
// (PLATFORM-AUTH-DESIGN-2026-12.md §4.7, §5.5, §5.5a).
//
// Designed with zero Cloudflare-only imports so the exact same class runs on
// Cloudflare Workers (new_sqlite_classes: ["AuthGuard"]) and in zero-socket Node tests.

import {
  computeReviewCodeHmac,
  hmacEmailKey,
  hmacSha256Hex,
  hmacUidKey,
  deletionIntentKey,
  safeEqual,
  sha256Hex,
  isValidHex64,
} from './auth-proofs.mjs';
import {
  accountFeatureGaps,
  accountFeatures,
  accountPurgeActive,
  authGuardConfigured,
  emailSignInGaps,
} from './capabilities.mjs';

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
  // OD9(b) fixed App Review code (account review S1): wrong codes for the review address,
  // counted across every IP, close the review path once this many land within the window.
  reviewMaxWrongCodes: 8,
  reviewWindowMs: 24 * HOUR_MS,
});

/** sha256(uid) entries in the ERASURE_LIST KV namespace live 10 days (§4.7, §5.5a). */
export const ERASURE_LIST_TTL_SECONDS = 10 * 24 * 60 * 60;

/**
 * Owner alert counters kept in the `global` object (§5.5, §6.6). Each kind recorded through
 * `/global/record-alert` maps to one counter; the two budget trips are counted by
 * consume-send itself. A watcher reads them through MythsealOps.counters() and acknowledges
 * what it has reported with ackAlerts(seen), which subtracts, so events that land between the
 * read and the ack are kept. Counters expire 48 h after the last change.
 */
export const ALERT_KINDS = Object.freeze({
  address_lockout: 'addressLockouts',
  review_sign_in: 'reviewSignIns',
  review_code_failure: 'reviewCodeFailures',
  review_lockout: 'reviewLockouts',
  review_config_invalid: 'reviewConfigInvalid',
  step_up_mail_failed: 'stepUpMailFailures',
  erasure_write_failed: 'erasureWriteFailures',
  deletion_proof_rejected: 'deletionProofRejected',
  deletion_rpc_refused: 'deletionRpcRefused',
  deletion_recovered: 'deletionsRecovered',
});

const ALERT_COUNTERS = Object.freeze([
  'globalBudgetTrips',
  'ipBudgetTrips',
  ...Object.values(ALERT_KINDS),
]);

function emptyAlerts() {
  return Object.fromEntries(ALERT_COUNTERS.map(name => [name, 0]));
}

function readAlerts(stored) {
  const alerts = emptyAlerts();
  if (stored && typeof stored === 'object') {
    for (const name of ALERT_COUNTERS) {
      const value = stored[name];
      if (Number.isSafeInteger(value) && value > 0) alerts[name] = value;
    }
  }
  return alerts;
}

// Open deletion intents are indexed in the `global` object as `intent:<reqHash>` rows so a
// watcher can find the ones still open after 7 days (§5.5a); the range below selects them.
const INTENT_INDEX_PREFIX = 'intent:';
const INTENT_INDEX_END = 'intent;';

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
 * Single SQLite-backed Durable Object class handling five instance namespaces:
 * - `a:<hmac(email)>` — per-address & per-known-device sign-in counters
 * - `u:<hmac(uid)>` — per-user Worker-issued step-up codes & 5/day budget
 * - `i:<sha256(d)>` — deletion intent tracking
 * - `global` — global + per-IP/64 send budgets and alert counters
 * - `review` — the OD9(b) review code's attempt window, keyed by the code it guards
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

  readRange(fromKey, toKey, nowMs) {
    this.ensureSchema();
    return this.state.storage.sql
      .exec('SELECT k, v, expires_at FROM kv_entries WHERE k >= ? AND k < ? AND expires_at > ?', fromKey, toKey, nowMs)
      .toArray()
      .map(row => ({ key: row.k, value: JSON.parse(row.v), expiresAt: row.expires_at }));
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

  // A code whose email was never delivered gives its daily slot back and stops being valid.
  // The 60 s resend cooldown stays, so a failing mailer is not hammered.
  async handleStepUpRefund(body, nowMs) {
    const { codeHmac } = body;
    if (typeof codeHmac !== 'string' || !isValidHex64(codeHmac)) {
      return jsonResponse({ refunded: false, status: 400, code: 'invalid_request' }, 400);
    }
    const activeEntry = this.readEntry('stepup:active', nowMs);
    if (!activeEntry || !safeEqual(activeEntry.value.codeHmac, codeHmac)) {
      return jsonResponse({ refunded: false });
    }
    const issuedAt = activeEntry.value.issuedAt;
    this.deleteEntry('stepup:active');
    const bucket = this.readEntry('stepup:bucket', nowMs);
    if (bucket) {
      const sends = pruneTimestamps(bucket.value.sends, nowMs - DAY_MS);
      const index = sends.lastIndexOf(issuedAt);
      if (index >= 0) sends.splice(index, 1);
      this.writeEntry('stepup:bucket', { ...bucket.value, sends }, bucket.expiresAt);
    }
    await this.syncAlarm(nowMs);
    return jsonResponse({ refunded: true });
  }

  // ---- OD9(b) review code attempt window (`review`, account review S1) ----
  //
  // Every verify attempt for the review address reserves a slot before the code is compared;
  // a correct code gives its slot back, a wrong one keeps it. Once reviewMaxWrongCodes slots
  // are held within reviewWindowMs, every IP gets 429 code_window_closed until the oldest
  // ages out or the owner rotates the code (a new code has a new `codeKey`). Requesting a new
  // email code never reopens it.

  reviewAttempts(codeKey, nowMs) {
    const entry = this.readEntry(`review:${codeKey}`, nowMs);
    return pruneTimestamps(entry?.value?.attempts, nowMs - AUTH_GUARD_DEFAULTS.reviewWindowMs);
  }

  async handleReviewAttempt(body, nowMs) {
    const codeKey = typeof body.codeKey === 'string' && /^[0-9a-f]{32}$/.test(body.codeKey) ? body.codeKey : null;
    if (!codeKey) return jsonResponse({ allowed: false, status: 400, code: 'invalid_request' }, 400);
    const attempts = this.reviewAttempts(codeKey, nowMs);
    const max = AUTH_GUARD_DEFAULTS.reviewMaxWrongCodes;
    if (attempts.length >= max) {
      const retryAfter = Math.max(1, Math.ceil((Math.min(...attempts) + AUTH_GUARD_DEFAULTS.reviewWindowMs - nowMs) / SECOND_MS));
      return jsonResponse({ allowed: false, status: 429, code: 'code_window_closed', retryAfter, remaining: 0 });
    }
    // Two attempts in the same millisecond still need distinct slots to refund.
    let at = nowMs;
    while (attempts.includes(at)) at += 1;
    attempts.push(at);
    this.writeEntry(`review:${codeKey}`, { attempts }, nowMs + AUTH_GUARD_DEFAULTS.reviewWindowMs);
    await this.syncAlarm(nowMs);
    return jsonResponse({ allowed: true, at, remaining: max - attempts.length });
  }

  async handleReviewRefund(body, nowMs) {
    const codeKey = typeof body.codeKey === 'string' && /^[0-9a-f]{32}$/.test(body.codeKey) ? body.codeKey : null;
    if (!codeKey || !Number.isSafeInteger(body.at)) return jsonResponse({ refunded: false, status: 400, code: 'invalid_request' }, 400);
    const entry = this.readEntry(`review:${codeKey}`, nowMs);
    const attempts = this.reviewAttempts(codeKey, nowMs);
    const index = attempts.indexOf(body.at);
    if (!entry || index < 0) return jsonResponse({ refunded: false });
    attempts.splice(index, 1);
    this.writeEntry(`review:${codeKey}`, { attempts }, entry.expiresAt);
    await this.syncAlarm(nowMs);
    return jsonResponse({ refunded: true });
  }

  async handleReviewStatus(body, nowMs) {
    const codeKey = typeof body.codeKey === 'string' && /^[0-9a-f]{32}$/.test(body.codeKey) ? body.codeKey : null;
    if (!codeKey) return jsonResponse({ status: 400, code: 'invalid_request' }, 400);
    const held = this.reviewAttempts(codeKey, nowMs).length;
    const max = AUTH_GUARD_DEFAULTS.reviewMaxWrongCodes;
    return jsonResponse({ closed: held >= max, wrongCodes: held, remaining: Math.max(0, max - held) });
  }

  // ---- Global send budget & alert counters ----

  async handleGlobalConsumeSend(body, nowMs) {
    const kind = body.kind === 'stepup' ? 'stepup' : 'signin';
    const ipBucket = typeof body.ipBucket === 'string' && body.ipBucket ? body.ipBucket : null;
    const budget = budgetForEnv(this.env);
    const ttl = nowMs + AUTH_GUARD_DEFAULTS.globalCounterTtlMs;

    const state = this.readEntry('global:sends', nowMs)?.value ?? { all: [], signin: [], stepup: [] };
    const alerts = readAlerts(this.readEntry('global:alerts', nowMs)?.value);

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
    return jsonResponse({ allowed: true, at: nowMs });
  }

  // Gives back one send consumed at `at` when its email was never delivered. The per-IP
  // count is left alone: only step-up sends are refunded, and they have no per-IP share.
  async handleGlobalRefundSend(body, nowMs) {
    const kind = body.kind === 'stepup' ? 'stepup' : body.kind === 'signin' ? 'signin' : null;
    const at = body.at;
    if (!kind || !Number.isSafeInteger(at)) {
      return jsonResponse({ refunded: false, status: 400, code: 'invalid_request' }, 400);
    }
    const entry = this.readEntry('global:sends', nowMs);
    if (!entry) return jsonResponse({ refunded: false });
    const remove = list => {
      const kept = Array.isArray(list) ? [...list] : [];
      const index = kept.lastIndexOf(at);
      if (index < 0) return { kept, removed: false };
      kept.splice(index, 1);
      return { kept, removed: true };
    };
    const all = remove(entry.value.all);
    const ofKind = remove(entry.value[kind]);
    if (!all.removed || !ofKind.removed) return jsonResponse({ refunded: false });
    this.writeEntry('global:sends', { ...entry.value, all: all.kept, [kind]: ofKind.kept }, entry.expiresAt);
    await this.syncAlarm(nowMs);
    return jsonResponse({ refunded: true });
  }

  async handleGlobalRecordAlert(body, nowMs) {
    const counter = Object.prototype.hasOwnProperty.call(ALERT_KINDS, body.kind) ? ALERT_KINDS[body.kind] : null;
    if (!counter) return jsonResponse({ ok: false, status: 400, code: 'invalid_request' }, 400);
    const ttl = nowMs + AUTH_GUARD_DEFAULTS.globalCounterTtlMs;
    const alerts = readAlerts(this.readEntry('global:alerts', nowMs)?.value);
    alerts[counter] += 1;
    this.writeEntry('global:alerts', alerts, ttl);
    await this.syncAlarm(nowMs);
    return jsonResponse({ ok: true });
  }

  // Subtracts what the reader has already reported; never goes below zero.
  async handleGlobalAckAlerts(body, nowMs) {
    const seen = body.seen && typeof body.seen === 'object' && !Array.isArray(body.seen) ? body.seen : null;
    if (!seen) return jsonResponse({ ok: false, status: 400, code: 'invalid_request' }, 400);
    const entry = this.readEntry('global:alerts', nowMs);
    const alerts = readAlerts(entry?.value);
    for (const name of ALERT_COUNTERS) {
      const reported = seen[name];
      if (Number.isSafeInteger(reported) && reported > 0) alerts[name] = Math.max(0, alerts[name] - reported);
    }
    if (entry) {
      this.writeEntry('global:alerts', alerts, entry.expiresAt);
      await this.syncAlarm(nowMs);
    }
    return jsonResponse({ ok: true, alerts });
  }

  intentIndex(nowMs) {
    return this.readRange(INTENT_INDEX_PREFIX, INTENT_INDEX_END, nowMs)
      .map(row => ({ reqHash: row.key.slice(INTENT_INDEX_PREFIX.length), openedAt: row.value?.openedAt }))
      .filter(row => isValidHex64(row.reqHash) && Number.isSafeInteger(row.openedAt));
  }

  async handleGlobalCounters(nowMs) {
    const state = this.readEntry('global:sends', nowMs)?.value ?? { all: [], signin: [], stepup: [] };
    const alerts = readAlerts(this.readEntry('global:alerts', nowMs)?.value);
    const allDay = pruneTimestamps(state.all, nowMs - DAY_MS);
    const allHour = pruneTimestamps(allDay, nowMs - HOUR_MS);
    const signInDay = pruneTimestamps(state.signin, nowMs - DAY_MS);
    const stepUpDay = pruneTimestamps(state.stepup, nowMs - DAY_MS);
    const intents = this.intentIndex(nowMs);
    return jsonResponse({
      sendsLastHour: allHour.length,
      sendsLastDay: allDay.length,
      signInLastDay: signInDay.length,
      stepUpLastDay: stepUpDay.length,
      alerts,
      deletionIntents: {
        open: intents.length,
        stale: intents.filter(row => nowMs - row.openedAt >= AUTH_GUARD_DEFAULTS.intentAlertAgeMs).length,
      },
    });
  }

  // ---- Index of open deletion intents (in `global`) ----

  async handleIntentTrack(body, nowMs) {
    const { reqHash, openedAt } = body;
    if (!isValidHex64(reqHash) || !Number.isSafeInteger(openedAt) || openedAt > nowMs) {
      return jsonResponse({ ok: false, status: 400, code: 'invalid_request' }, 400);
    }
    const expiresAt = openedAt + AUTH_GUARD_DEFAULTS.intentMaxAgeMs;
    if (expiresAt <= nowMs) return jsonResponse({ ok: true });
    this.writeEntry(`${INTENT_INDEX_PREFIX}${reqHash}`, { openedAt }, expiresAt);
    await this.syncAlarm(nowMs);
    return jsonResponse({ ok: true });
  }

  async handleIntentUntrack(body, nowMs) {
    if (!isValidHex64(body.reqHash)) {
      return jsonResponse({ ok: false, status: 400, code: 'invalid_request' }, 400);
    }
    this.deleteEntry(`${INTENT_INDEX_PREFIX}${body.reqHash}`);
    await this.syncAlarm(nowMs);
    return jsonResponse({ ok: true });
  }

  async handleIntentStale(nowMs) {
    const stale = this.intentIndex(nowMs)
      .filter(row => nowMs - row.openedAt >= AUTH_GUARD_DEFAULTS.intentAlertAgeMs)
      .sort((a, b) => a.openedAt - b.openedAt)
      .map(row => ({
        reqHash: row.reqHash,
        openedAt: new Date(row.openedAt).toISOString(),
        ageDays: Math.floor((nowMs - row.openedAt) / DAY_MS),
      }));
    return jsonResponse({ intents: stale });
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
      case '/stepup/refund': return this.handleStepUpRefund(body, nowMs);
      case '/global/consume-send': return this.handleGlobalConsumeSend(body, nowMs);
      case '/global/refund-send': return this.handleGlobalRefundSend(body, nowMs);
      case '/global/record-alert': return this.handleGlobalRecordAlert(body, nowMs);
      case '/global/ack-alerts': return this.handleGlobalAckAlerts(body, nowMs);
      case '/global/counters': return this.handleGlobalCounters(nowMs);
      case '/global/intent-track': return this.handleIntentTrack(body, nowMs);
      case '/global/intent-untrack': return this.handleIntentUntrack(body, nowMs);
      case '/global/intent-stale': return this.handleIntentStale(nowMs);
      case '/intent/open': return this.handleIntentOpen(body, nowMs);
      case '/intent/release': return this.handleIntentRelease(nowMs);
      case '/intent/status': return this.handleIntentStatus(nowMs);
      case '/intent/close': return this.handleIntentClose(nowMs);
      case '/review/attempt': return this.handleReviewAttempt(body, nowMs);
      case '/review/refund': return this.handleReviewRefund(body, nowMs);
      case '/review/status': return this.handleReviewStatus(body, nowMs);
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
    async refundStepUpCode(uid, codeHmac) {
      const key = await hmacUidKey(requireHmacKey(), uid);
      return callObject(key, '/stepup/refund', 'POST', { codeHmac });
    },
    async consumeGlobalSend(kind, ipBucket) {
      return callObject('global', '/global/consume-send', 'POST', { kind, ipBucket });
    },
    async refundGlobalSend(kind, at) {
      return callObject('global', '/global/refund-send', 'POST', { kind, at });
    },
    async recordAlert(kind) {
      return callObject('global', '/global/record-alert', 'POST', { kind });
    },
    async ackAlerts(seen) {
      return callObject('global', '/global/ack-alerts', 'POST', { seen });
    },
    async counters() {
      return callObject('global', '/global/counters', 'GET');
    },
    async staleDeletionIntents() {
      return callObject('global', '/global/intent-stale', 'GET');
    },
    // Opens (or resumes) the intent, then indexes it in `global` so a watcher can see it
    // still open after 7 days. If the index cannot be written, the intent is released and
    // the call fails closed: a deletion must not run without its 7-day safety net.
    async openDeletionIntent({ uid, reqHash, platform, method }) {
      const key = await deletionIntentKey(reqHash, { isHash: true });
      const opened = await callObject(key, '/intent/open', 'POST', { uid, reqHash, platform, method });
      if (!opened?.ok) return opened;
      const openedAt = Number.isSafeInteger(opened.intent?.createdAt) ? opened.intent.createdAt : null;
      try {
        if (openedAt === null) throw new AuthGuardUnavailableError();
        const tracked = await callObject('global', '/global/intent-track', 'POST', { reqHash, openedAt });
        if (!tracked?.ok) throw new AuthGuardUnavailableError();
      } catch (error) {
        await callObject(key, '/intent/release', 'POST', {}).catch(() => {});
        throw error instanceof AuthGuardUnavailableError ? error : new AuthGuardUnavailableError();
      }
      return opened;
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
      const closed = await callObject(key, '/intent/close', 'POST', {});
      await callObject('global', '/global/intent-untrack', 'POST', { reqHash });
      return closed;
    },
    async untrackDeletionIntent(reqHash) {
      return callObject('global', '/global/intent-untrack', 'POST', { reqHash });
    },
    async reserveReviewAttempt(codeKey) {
      return callObject('review', '/review/attempt', 'POST', { codeKey });
    },
    async refundReviewAttempt(codeKey, at) {
      return callObject('review', '/review/refund', 'POST', { codeKey, at });
    },
    async reviewWindowStatus(codeKey) {
      return callObject('review', '/review/status', 'POST', { codeKey });
    },
  };
}

/**
 * Finishes the erasure half of a deletion whose receipt is already written (§4.7, §5.5a):
 * writes sha256(uid) from the still-open intent to ERASURE_LIST, then closes the intent.
 * Callers must have seen a completed receipt for this reqHash first. When ERASURE_LIST is
 * not bound, or the write fails, the intent stays open, so its uid is kept for the next
 * attempt and the 7-day stale-intent alert still fires.
 *
 * Returns { state }: 'recovered' | 'not_open' | 'erasure_unavailable' | 'erasure_failed'.
 */
export async function completeErasureFromIntent({ guard, env, reqHash, nowMs = Date.now() }) {
  if (!isValidHex64(reqHash)) throw new Error('Invalid request hash');
  const status = await guard.getDeletionIntent(reqHash);
  const uid = status?.open ? status.intent?.uid : null;
  if (typeof uid !== 'string' || !uid) return { state: 'not_open' };
  if (typeof env?.ERASURE_LIST?.put !== 'function') return { state: 'erasure_unavailable' };
  try {
    await env.ERASURE_LIST.put(await sha256Hex(uid), new Date(nowMs).toISOString().slice(0, 10), {
      expirationTtl: ERASURE_LIST_TTL_SECONDS,
    });
  } catch {
    await guard.recordAlert('erasure_write_failed').catch(() => {});
    return { state: 'erasure_failed' };
  }
  await guard.closeDeletionIntent(reqHash);
  await guard.recordAlert('deletion_recovered').catch(() => {});
  return { state: 'recovered' };
}

// ---- OD9(b) review path configuration (Supabase configuration check W6) ----
//
// REVIEW_CODE_HMAC is HMAC(EMAIL_HMAC_KEY, 'mythseal-review-v1:<email>:<code>'). If
// EMAIL_HMAC_KEY rotates and the value is not re-derived, every review code is "wrong" and the
// review account is locked out with nothing to say why. The value may therefore carry a key
// check: `<64-hex hmac>.<16-hex key check>`, where the key check is the first 16 hex of
// HMAC(EMAIL_HMAC_KEY, REVIEW_KEY_CHECK_LABEL). With it the Worker can tell a stale value
// from a wrong code; a bare 64-hex value (the older form) still works but cannot be checked.
export const REVIEW_KEY_CHECK_LABEL = 'mythseal-review-key-check-v1';
const REVIEW_SECRET_RE = /^([0-9a-f]{64})(?:\.([0-9a-f]{16}))?$/;
const REVIEW_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function computeReviewKeyCheck(emailHmacKey) {
  return (await hmacSha256Hex(emailHmacKey, REVIEW_KEY_CHECK_LABEL)).slice(0, 16);
}

/** The REVIEW_CODE_HMAC value an owner tool should set: `<hmac>.<key check>`. */
export async function formatReviewCodeSecret(emailHmacKey, email, code) {
  return `${await computeReviewCodeHmac(emailHmacKey, email, code)}.${await computeReviewKeyCheck(emailHmacKey)}`;
}

/**
 * Reads the review path's secrets without exposing them. `state` is one of:
 * - 'off'        none of REVIEW_EMAIL, REVIEW_CODE_HMAC, REVIEW_PASSWORD is set;
 * - 'incomplete' some are set but not all, or EMAIL_HMAC_KEY is missing;
 * - 'malformed'  REVIEW_EMAIL is not an address, or REVIEW_CODE_HMAC is not `<64 hex>[.<16 hex>]`;
 * - 'stale'      the key check does not match EMAIL_HMAC_KEY: re-derive REVIEW_CODE_HMAC;
 * - 'unverified' a bare 64-hex value: it works only if it was derived under today's key;
 * - 'ready'      the key check matches.
 * `email` is the normalized REVIEW_EMAIL whenever it is a valid address (so a misconfigured
 * review address can fail closed instead of falling through to real OTP mail); `codeHmac`
 * is set only for 'ready' and 'unverified'.
 */
export async function reviewPathConfig(env = {}) {
  const present = name => typeof env[name] === 'string' && env[name].trim() !== '';
  const set = ['REVIEW_EMAIL', 'REVIEW_CODE_HMAC', 'REVIEW_PASSWORD'].filter(present);
  if (set.length === 0) return { state: 'off', email: null, codeHmac: null };
  const rawEmail = present('REVIEW_EMAIL') ? env.REVIEW_EMAIL.trim().toLowerCase() : null;
  const email = rawEmail && rawEmail.length <= 254 && REVIEW_EMAIL_RE.test(rawEmail) ? rawEmail : null;
  if (set.length < 3 || !present('EMAIL_HMAC_KEY')) return { state: 'incomplete', email, codeHmac: null };
  const parsed = REVIEW_SECRET_RE.exec(env.REVIEW_CODE_HMAC.trim().toLowerCase());
  if (!email || !parsed) return { state: 'malformed', email, codeHmac: null };
  if (!parsed[2]) return { state: 'unverified', email, codeHmac: parsed[1] };
  const expected = await computeReviewKeyCheck(env.EMAIL_HMAC_KEY);
  if (!safeEqual(parsed[2], expected)) return { state: 'stale', email, codeHmac: null };
  return { state: 'ready', email, codeHmac: parsed[1] };
}

/** The review attempt window's key: a new code (or a re-derived one) starts a fresh window. */
export async function reviewWindowKey(codeHmac) {
  return (await sha256Hex(`mythseal-review-window-v1:${codeHmac}`)).slice(0, 32);
}

const REVIEW_PROBLEMS = Object.freeze({
  incomplete: 'review_config_incomplete: set REVIEW_EMAIL, REVIEW_CODE_HMAC and REVIEW_PASSWORD together, with EMAIL_HMAC_KEY',
  malformed: 'review_config_malformed: REVIEW_EMAIL must be an address and REVIEW_CODE_HMAC `<64 hex>.<16 hex>`',
  stale: 'review_code_stale: REVIEW_CODE_HMAC was derived under another EMAIL_HMAC_KEY; re-derive it',
  unverified: 'review_code_unverified: REVIEW_CODE_HMAC has no key check, so a rotated EMAIL_HMAC_KEY cannot be detected; re-derive it with the key check',
});

/**
 * Read-only configuration check for the owner (MythsealOps.configCheck). It reads bindings,
 * vars and secrets by presence only and never returns a secret value. `problems` lists what
 * stops a feature or the review path from working; an empty list means nothing was found.
 * A closed Trading Post is not a problem: it stays closed until the owner opens it, so
 * `tradingPost` appears in `accountFeatures` and `featureGaps` but never in `problems`.
 * The review window is read only when AuthGuard is bound.
 */
export async function accountConfigCheck(env = {}, { guard = createAuthGuardClient(env) } = {}) {
  const emailGaps = emailSignInGaps(env);
  const featureGaps = accountFeatureGaps(env, 'web');
  const review = await reviewPathConfig(env);
  const problems = [];
  if (emailGaps.length) problems.push(`email_sign_in_off: missing ${emailGaps.join(', ')}`);
  for (const [feature, gaps] of Object.entries(featureGaps)) {
    if (feature === 'tradingPost') continue;
    if (gaps.length) problems.push(`${feature}_off: missing ${gaps.join(', ')}`);
  }
  if (REVIEW_PROBLEMS[review.state]) problems.push(REVIEW_PROBLEMS[review.state]);
  const reviewReport = { state: review.state };
  if (review.codeHmac) {
    if (!authGuardConfigured(env)) {
      problems.push('review_unguarded: the review path needs AUTH_GUARD and refuses sign-in without it');
    } else {
      try {
        const window = await guard.reviewWindowStatus(await reviewWindowKey(review.codeHmac));
        reviewReport.window = { closed: Boolean(window.closed), wrongCodes: window.wrongCodes ?? 0, remaining: window.remaining ?? 0 };
        if (window.closed) problems.push('review_locked: the review code reached its wrong-code limit; rotate the code or wait for the window');
      } catch {
        problems.push('review_window_unreadable: AuthGuard did not answer');
      }
    }
  }
  return {
    emailSignIn: { enabled: emailGaps.length === 0, missing: emailGaps },
    accountFeatures: accountFeatures(env, 'web'),
    featureGaps,
    review: reviewReport,
    // Whether this Worker triggers the global retention purge (migration 20261213000400).
    // false is not a problem by itself: pg_cron or the owner's query may run it instead.
    retentionPurge: { fromWorker: accountPurgeActive(env) },
    problems,
  };
}

/**
 * Operational surface behind the apex's `MythsealOps` WorkerEntrypoint (server/account-api.mjs)
 * for mythseal-watch, an owner tool bound to it, and mythseal-account-deleter (§5.5a, §6.6).
 * Never mounted on any public HTTP route. Methods:
 * - counters(): send counts, alert counters and { deletionIntents: { open, stale } }.
 * - ackAlerts(seen): subtracts the alert counts a reader has already reported.
 * - staleIntents(): { intents: [{ reqHash, openedAt, ageDays }] } still open after 7 days.
 * - recoverIntent(reqHash): if the deletion receipt exists, writes the erasure entry from the
 *   intent and closes it; otherwise reports 'pending' and leaves the intent alone.
 * - diskUsage(), intent(reqHash), closeIntent(reqHash).
 * - configCheck(): accountConfigCheck(env); works without AuthGuard, since it exists to say
 *   what is missing.
 */
export function createMythsealOps(env, { createClient, now = () => Date.now() } = {}) {
  const guard = createAuthGuardClient(env);
  const publicClient = () => {
    if (!env?.SUPABASE_URL || !env?.SUPABASE_PUBLISHABLE_KEY || typeof createClient !== 'function') {
      throw new Error('Supabase client is not configured');
    }
    return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  };
  return {
    async configCheck() {
      return accountConfigCheck(env ?? {}, { guard });
    },
    async counters() {
      return guard.counters();
    },
    async ackAlerts(seen) {
      return guard.ackAlerts(seen);
    },
    async staleIntents() {
      return guard.staleDeletionIntents();
    },
    async diskUsage() {
      const result = await publicClient().rpc('mythseal_db_usage');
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
    async recoverIntent(reqHash) {
      if (!isValidHex64(reqHash)) throw new Error('Invalid request hash');
      const result = await publicClient().rpc('mythseal_deletion_status', { p_request_hash: reqHash });
      if (result.error) throw new Error('Could not read the deletion receipt');
      if (result.data?.completed !== true) {
        const intent = await guard.getDeletionIntent(reqHash);
        if (intent?.open) return { state: 'pending' };
        await guard.untrackDeletionIntent(reqHash);
        return { state: 'not_open' };
      }
      const outcome = await completeErasureFromIntent({ guard, env, reqHash, nowMs: now() });
      if (outcome.state === 'not_open') await guard.untrackDeletionIntent(reqHash);
      return outcome;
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
        if (normalized === 'SELECT k, v, expires_at FROM kv_entries WHERE k >= ? AND k < ? AND expires_at > ?') {
          const [from, to, nowMs] = params;
          const rows = [...table.entries()]
            .filter(([k, row]) => k >= from && k < to && row.expires_at > nowMs)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, row]) => ({ k, v: row.v, expires_at: row.expires_at }));
          return { toArray: () => rows };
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
