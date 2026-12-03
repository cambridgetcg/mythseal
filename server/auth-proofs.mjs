// Signed proofs, keyed hashes, IP bucketing, and constant-time primitives
// for Mythseal Auth Phases 2-3 (PLATFORM-AUTH-DESIGN-2026-12.md §5.4a, §5.5, OD9).
// Uses standard WebCrypto so it runs identically in Cloudflare Workers and Node 20+.

export const STEP_UP_TTL_SECONDS = 600;
export const RPC_PROOF_TTL_SECONDS = 120;
export const PROOF_CLOCK_SKEW_SECONDS = 30;

export const STEP_UP_PURPOSES = Object.freeze([
  'recent-sign-in',
  'delete',
  'link',
  'unlink',
  'email-change',
]);

export const REQUESTABLE_STEP_UP_PURPOSES = Object.freeze([
  'delete',
  'link',
  'unlink',
  'email-change',
]);

export const STEP_UP_METHODS = Object.freeze([
  'recent_sign_in',
  'device_presence',
  'email_code',
  'passkey',
]);

export const DISPLAY_PLATFORMS = Object.freeze([
  'web',
  'ios',
  'android',
  'desktop',
]);

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder('utf-8', { fatal: true });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX64_RE = /^[a-f0-9]{64}$/;
const B64URL_RE = /^[A-Za-z0-9_-]{1,4096}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{22,64}$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function isValidHex64(value) {
  return typeof value === 'string' && HEX64_RE.test(value);
}

export function isValidRequestId(value) {
  return typeof value === 'string' && REQUEST_ID_RE.test(value);
}

export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? ENCODER.encode(input) : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecodeBytes(value) {
  if (typeof value !== 'string' || !B64URL_RE.test(value) || value.length % 4 === 1) {
    return null;
  }
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function base64UrlDecodeJson(value) {
  const bytes = base64UrlDecodeBytes(value);
  if (!bytes) return null;
  try {
    const parsed = JSON.parse(DECODER.decode(bytes));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBytes = ENCODER.encode(a);
  const bBytes = ENCODER.encode(b);
  const length = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? ENCODER.encode(input) : new Uint8Array(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret, message) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('HMAC secret must be a non-empty string');
  }
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, ENCODER.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export function randomBase64Url(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export function randomSixDigitCode() {
  // Rejection sampling avoids modulo bias across 000000..999999.
  const limit = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  while (true) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return String(buf[0] % 1_000_000).padStart(6, '0');
    }
  }
}

export async function hmacEmailKey(emailHmacKey, email) {
  const normalized = String(email ?? '').trim().toLowerCase();
  return `a:${await hmacSha256Hex(emailHmacKey, normalized)}`;
}

export async function hmacUidKey(emailHmacKey, uid) {
  return `u:${await hmacSha256Hex(emailHmacKey, String(uid ?? ''))}`;
}

export async function deletionIntentKey(requestIdOrHash, { isHash = false } = {}) {
  const hash = isHash ? requestIdOrHash : await sha256Hex(String(requestIdOrHash ?? ''));
  return `i:${hash}`;
}

function validIpv4(value) {
  if (!IPV4_RE.test(value)) return false;
  return value.split('.').every(octet => {
    const n = Number(octet);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

function expandIpv6(raw) {
  let text = raw.toLowerCase();
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  const zoneIdx = text.indexOf('%');
  if (zoneIdx !== -1) text = text.slice(0, zoneIdx);

  // Convert IPv4-embedded suffix (e.g. ::ffff:192.0.2.1) into two hex groups.
  const lastColon = text.lastIndexOf(':');
  if (lastColon !== -1 && text.slice(lastColon + 1).includes('.')) {
    const ipv4Part = text.slice(lastColon + 1);
    if (!validIpv4(ipv4Part)) return null;
    const octets = ipv4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    text = `${text.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const normalized = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    normalized.push(group.padStart(4, '0'));
  }
  return normalized;
}

/**
 * Normalizes a client IP into its rate-limit bucket per §5.5:
 * - IPv4 -> exact address (including ::ffff:a.b.c.d IPv4-mapped IPv6)
 * - IPv6 -> canonical /64 prefix (xxxx:xxxx:xxxx:xxxx::/64)
 */
export function normalizeIpBucket(rawIp) {
  if (typeof rawIp !== 'string') return null;
  const trimmed = rawIp.trim();
  if (!trimmed) return null;
  if (trimmed === 'loopback') return 'loopback';
  if (validIpv4(trimmed)) return trimmed;
  if (trimmed.includes(':')) {
    const groups = expandIpv6(trimmed);
    if (!groups) return null;
    // Unwrap IPv4-mapped IPv6 (::ffff:0:0/96) to exact IPv4 bucket.
    if (
      groups[0] === '0000' && groups[1] === '0000' && groups[2] === '0000' &&
      groups[3] === '0000' && groups[4] === '0000' && groups[5] === 'ffff'
    ) {
      const hi = parseInt(groups[6], 16);
      const lo = parseInt(groups[7], 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
    return `${groups[0]}:${groups[1]}:${groups[2]}:${groups[3]}::/64`;
  }
  return null;
}

/**
 * Decodes an access JWT payload without verifying signature. Used strictly
 * for non-authoritative hints (exp refresh margin, session_id binding) alongside
 * verified Supabase getUser().
 */
export function decodeJwtPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  return base64UrlDecodeJson(parts[1]);
}

export async function mintStepUpProof(
  stepUpKey,
  { uid, sid, purpose, method, platform, nowSeconds = Math.floor(Date.now() / 1000), ttlSeconds = STEP_UP_TTL_SECONDS },
) {
  if (!isValidUuid(uid)) throw new Error('Invalid uid for step-up proof');
  if (typeof sid !== 'string' || !sid) throw new Error('Invalid sid for step-up proof');
  if (!STEP_UP_PURPOSES.includes(purpose)) throw new Error(`Unsupported step-up purpose: ${purpose}`);
  if (!STEP_UP_METHODS.includes(method)) throw new Error(`Unsupported step-up method: ${method}`);
  if (!DISPLAY_PLATFORMS.includes(platform)) throw new Error(`Unsupported platform: ${platform}`);

  const claim = {
    v: 1,
    uid,
    sid,
    purpose,
    method,
    platform,
    exp: Math.floor(nowSeconds) + ttlSeconds,
  };
  const payload = base64UrlEncode(JSON.stringify(claim));
  const mac = await hmacSha256Hex(stepUpKey, `mythseal-stepup-v1.${payload}`);
  return { proof: `su1.${payload}.${mac}`, claim };
}

export async function verifyStepUpProof(
  stepUpKey,
  token,
  { uid, sid = null, requiredPurpose, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (typeof stepUpKey !== 'string' || !stepUpKey || typeof token !== 'string') {
    return { valid: false, reason: 'missing' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'su1') {
    return { valid: false, reason: 'format' };
  }
  const [, payload, mac] = parts;
  if (!B64URL_RE.test(payload) || !HEX64_RE.test(mac)) {
    return { valid: false, reason: 'format' };
  }
  // MAC the exact raw base64url bytes received, never re-serialized JSON.
  const expectedMac = await hmacSha256Hex(stepUpKey, `mythseal-stepup-v1.${payload}`);
  if (!safeEqual(mac, expectedMac)) {
    return { valid: false, reason: 'mac' };
  }
  const claim = base64UrlDecodeJson(payload);
  if (!claim || claim.v !== 1 || !Number.isSafeInteger(claim.exp)) {
    return { valid: false, reason: 'claim' };
  }
  if (!isValidUuid(claim.uid) || typeof claim.sid !== 'string' || !claim.sid) {
    return { valid: false, reason: 'claim' };
  }
  if (!STEP_UP_PURPOSES.includes(claim.purpose) || !STEP_UP_METHODS.includes(claim.method) || !DISPLAY_PLATFORMS.includes(claim.platform)) {
    return { valid: false, reason: 'claim' };
  }
  if (uid && claim.uid !== uid) {
    return { valid: false, reason: 'uid_mismatch' };
  }
  if (sid && claim.sid !== sid) {
    return { valid: false, reason: 'sid_mismatch' };
  }
  if (Math.floor(nowSeconds) > claim.exp) {
    return { valid: false, reason: 'expired' };
  }
  if (requiredPurpose && claim.purpose !== 'recent-sign-in' && claim.purpose !== requiredPurpose) {
    return { valid: false, reason: 'purpose_mismatch' };
  }
  return { valid: true, claim };
}

export async function mintRpcDeletionProof(
  rpcProofKey,
  { uid, reqHash, method, platform, nowSeconds = Math.floor(Date.now() / 1000), ttlSeconds = RPC_PROOF_TTL_SECONDS },
) {
  if (!isValidUuid(uid)) throw new Error('Invalid uid for RPC proof');
  if (!isValidHex64(reqHash)) throw new Error('Invalid reqHash for RPC proof');
  if (!STEP_UP_METHODS.includes(method)) throw new Error(`Unsupported step-up method: ${method}`);
  if (!DISPLAY_PLATFORMS.includes(platform)) throw new Error(`Unsupported platform: ${platform}`);

  const iat = Math.floor(nowSeconds);
  const claim = {
    v: 1,
    uid,
    purpose: 'delete',
    req: reqHash,
    method,
    platform,
    iat,
    exp: iat + ttlSeconds,
  };
  const payload = base64UrlEncode(JSON.stringify(claim));
  const mac = await hmacSha256Hex(rpcProofKey, `mythseal-rpc-v1.${payload}`);
  return { proof: `rp1.${payload}.${mac}`, claim };
}

export async function verifyRpcDeletionProof(
  rpcProofKey,
  token,
  { uid = null, reqHash = null, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (typeof rpcProofKey !== 'string' || !rpcProofKey || typeof token !== 'string') {
    return { valid: false, reason: 'missing' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'rp1') {
    return { valid: false, reason: 'format' };
  }
  const [, payload, mac] = parts;
  if (!B64URL_RE.test(payload) || !HEX64_RE.test(mac)) {
    return { valid: false, reason: 'format' };
  }
  const expectedMac = await hmacSha256Hex(rpcProofKey, `mythseal-rpc-v1.${payload}`);
  if (!safeEqual(mac, expectedMac)) {
    return { valid: false, reason: 'mac' };
  }
  const claim = base64UrlDecodeJson(payload);
  if (!claim || claim.v !== 1 || !Number.isSafeInteger(claim.iat) || !Number.isSafeInteger(claim.exp)) {
    return { valid: false, reason: 'claim' };
  }
  if (claim.exp <= claim.iat || claim.exp - claim.iat > 300) {
    return { valid: false, reason: 'ttl' };
  }
  const now = Math.floor(nowSeconds);
  if (claim.iat > now + PROOF_CLOCK_SKEW_SECONDS || claim.exp < now - PROOF_CLOCK_SKEW_SECONDS) {
    return { valid: false, reason: 'time_window' };
  }
  if (
    claim.purpose !== 'delete' ||
    !isValidHex64(claim.req) ||
    !isValidUuid(claim.uid) ||
    !DISPLAY_PLATFORMS.includes(claim.platform) ||
    !STEP_UP_METHODS.includes(claim.method)
  ) {
    return { valid: false, reason: 'claim' };
  }
  if (uid && claim.uid !== uid) {
    return { valid: false, reason: 'uid_mismatch' };
  }
  if (reqHash && claim.req !== reqHash) {
    return { valid: false, reason: 'req_mismatch' };
  }
  return { valid: true, claim };
}

export async function computeStepUpCodeHmac(stepUpKey, uid, purpose, code) {
  return hmacSha256Hex(stepUpKey, `mythseal-stepup-code-v1:${uid}:${purpose}:${code}`);
}

/**
 * OD9(b) fixed App Review code helper: binds the HMAC to both the single
 * review email secret and the 6-digit code, compared in constant time.
 */
export async function computeReviewCodeHmac(emailHmacKey, email, code) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  return hmacSha256Hex(emailHmacKey, `mythseal-review-v1:${normalizedEmail}:${code}`);
}

export function isConfiguredReviewEmail(env, email) {
  if (
    typeof env?.REVIEW_EMAIL !== 'string' || !env.REVIEW_EMAIL.trim() ||
    typeof env?.REVIEW_CODE_HMAC !== 'string' || !HEX64_RE.test(env.REVIEW_CODE_HMAC.trim().toLowerCase()) ||
    typeof env?.REVIEW_PASSWORD !== 'string' || !env.REVIEW_PASSWORD ||
    typeof env?.EMAIL_HMAC_KEY !== 'string' || !env.EMAIL_HMAC_KEY
  ) {
    return false;
  }
  return safeEqual(String(email ?? '').trim().toLowerCase(), env.REVIEW_EMAIL.trim().toLowerCase());
}

export async function matchesReviewCredentials(env, email, code) {
  if (!isConfiguredReviewEmail(env, email)) return false;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const computed = await computeReviewCodeHmac(env.EMAIL_HMAC_KEY, email, code);
  return safeEqual(computed, env.REVIEW_CODE_HMAC.trim().toLowerCase());
}
