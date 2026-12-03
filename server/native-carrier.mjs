// Phase 5 Native Channel carrier: AES-256-GCM sealed envelopes (`ms1.`),
// ECDSA P-256 device signatures (`X-Mythseal-Presence` / `X-Mythseal-Binding`),
// exact-origin CORS, and preflight handling (PLATFORM-AUTH-DESIGN-2026-12.md §4.3, §5.4a).
// Pure WebCrypto — runs identically on Cloudflare Workers and Node 20+.

import {
  DISPLAY_PLATFORMS,
  base64UrlDecodeBytes,
  base64UrlEncode,
  isValidUuid,
  sha256Hex,
} from './auth-proofs.mjs';

export const NATIVE_ENVELOPE_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MAX_ENVELOPE_BYTES = 8 * 1024;
export const PRESENCE_WINDOW_SECONDS = 120;
export const BINDING_WINDOW_SECONDS = 60;

export const NATIVE_CORS_ALLOW_METHODS = 'GET, POST, PUT, DELETE';
export const NATIVE_CORS_ALLOW_HEADERS = [
  'Authorization',
  'Content-Type',
  'X-Mythseal-Account',
  'X-Mythseal-Step-Up',
  'X-Mythseal-Presence',
  'X-Mythseal-Binding',
  'Mythseal-Client',
].join(', ');

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder('utf-8', { fatal: true });
const KID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const HEX64_RE = /^[0-9a-fA-F]{64}$/;
const TS_RE = /^\d{9,12}$/;

// ---- Exact-origin CORS & preflight (§4.3) ----

export function parseNativeOrigins(env) {
  const raw = env?.NATIVE_ORIGINS;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(item => item && item !== '*' && item !== 'null');
}

export function checkNativeOrigin(request, env) {
  const allowedList = parseNativeOrigins(env);
  const origin = request.headers.get('origin');
  if (origin === null) {
    return { present: false, allowed: true, origin: null };
  }
  const normalized = origin.trim();
  if (!normalized || normalized === 'null' || !allowedList.includes(normalized)) {
    return { present: true, allowed: false, origin: null };
  }
  return { present: true, allowed: true, origin: normalized };
}

export function applyNativeCorsHeaders(headers, allowedOrigin, { isPreflight = false } = {}) {
  if (!allowedOrigin) return headers;
  headers.set('Access-Control-Allow-Origin', allowedOrigin);
  headers.set('Vary', 'Origin');
  if (isPreflight) {
    headers.set('Access-Control-Allow-Methods', NATIVE_CORS_ALLOW_METHODS);
    headers.set('Access-Control-Allow-Headers', NATIVE_CORS_ALLOW_HEADERS);
    headers.set('Access-Control-Max-Age', '600');
  } else {
    headers.set('Access-Control-Expose-Headers', 'X-Mythseal-Session');
  }
  return headers;
}

export function handleNativePreflight(request, env) {
  const originCheck = checkNativeOrigin(request, env);
  if (!originCheck.present || !originCheck.allowed) {
    return new Response(
      JSON.stringify({ error: { code: 'origin_rejected', message: 'The request origin was rejected.' } }),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        },
      },
    );
  }
  const headers = new Headers({
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  applyNativeCorsHeaders(headers, originCheck.origin, { isPreflight: true });
  return new Response(null, { status: 204, headers });
}

export function platformFromNativeRequest(origin, clientHeader) {
  if (origin === 'capacitor://localhost') return 'ios';
  if (origin === 'https://localhost') return 'android';
  if (typeof clientHeader === 'string') {
    if (clientHeader.startsWith('android/')) return 'android';
    if (clientHeader.startsWith('desktop/')) return 'desktop';
    if (clientHeader.startsWith('ios/')) return 'ios';
  }
  return 'ios';
}

// ---- AES-256-GCM Sealed Envelopes (`ms1.<kid>.<iv>.<ciphertext>`) ----

function decodeKeyBytes(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (HEX64_RE.test(trimmed)) {
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      out[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  // Accept base64url (unpadded) or standard base64 representing 32 raw bytes.
  const b64url = trimmed.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const decoded = base64UrlDecodeBytes(b64url);
  if (decoded && decoded.byteLength === 32) return decoded;
  return null;
}

export function parseNativeSessionKeys(rawKeys) {
  if (!rawKeys) return new Map();
  let parsed = rawKeys;
  if (typeof rawKeys === 'string') {
    try { parsed = JSON.parse(rawKeys); } catch { return new Map(); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map();
  const map = new Map();
  for (const [kid, keyMaterial] of Object.entries(parsed)) {
    if (!KID_RE.test(kid)) continue;
    const bytes = decodeKeyBytes(keyMaterial);
    if (bytes) map.set(kid, bytes);
  }
  return map;
}

async function importAesKey(keyBytes, usages) {
  return globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export async function sealNativeEnvelope(
  keysMap,
  kid,
  { a, r, u, p = 'ios', dk = null, bk = null },
  { nowSeconds = Math.floor(Date.now() / 1000), ttlSeconds = NATIVE_ENVELOPE_TTL_SECONDS, ivBytes = null } = {},
) {
  if (!KID_RE.test(kid)) throw new Error('Invalid native session key id');
  const keyBytes = keysMap instanceof Map ? keysMap.get(kid) : parseNativeSessionKeys(keysMap).get(kid);
  if (!keyBytes) throw new Error(`Unknown native session key id: ${kid}`);
  if (typeof a !== 'string' || !a || typeof r !== 'string' || !r) throw new Error('Tokens required for envelope');
  if (!isValidUuid(u)) throw new Error('Valid user UUID required for envelope');
  if (!DISPLAY_PLATFORMS.includes(p)) throw new Error('Invalid platform for envelope');

  const iat = Math.floor(nowSeconds);
  const payload = {
    v: 1,
    a,
    r,
    u,
    p,
    ...(dk ? { dk } : {}),
    ...(bk ? { bk } : {}),
    iat,
    exp: iat + ttlSeconds,
  };

  const iv = ivBytes ? new Uint8Array(ivBytes) : new Uint8Array(12);
  if (!ivBytes) globalThis.crypto.getRandomValues(iv);
  if (iv.byteLength !== 12) throw new Error('AES-GCM IV must be 12 bytes');

  const key = await importAesKey(keyBytes, ['encrypt']);
  const aad = ENCODER.encode(`mythseal-native|${kid}`);
  const plaintext = ENCODER.encode(JSON.stringify(payload));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    key,
    plaintext,
  );

  const token = `ms1.${kid}.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(encrypted))}`;
  if (token.length > MAX_ENVELOPE_BYTES) {
    throw new Error('Sealed native envelope exceeds 8 KiB limit');
  }
  return { envelope: token, payload };
}

export async function unsealNativeEnvelope(
  keysMap,
  envelope,
  { nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (typeof envelope !== 'string' || !envelope || envelope.length > MAX_ENVELOPE_BYTES) {
    return { valid: false, reason: 'format' };
  }
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== 'ms1') {
    return { valid: false, reason: 'format' };
  }
  const [, kid, ivB64, ctB64] = parts;
  if (!KID_RE.test(kid)) return { valid: false, reason: 'kid' };
  const map = keysMap instanceof Map ? keysMap : parseNativeSessionKeys(keysMap);
  const keyBytes = map.get(kid);
  if (!keyBytes) return { valid: false, reason: 'unknown_kid' };

  const iv = base64UrlDecodeBytes(ivB64);
  const ciphertext = base64UrlDecodeBytes(ctB64);
  if (!iv || iv.byteLength !== 12 || !ciphertext || ciphertext.byteLength < 17) {
    return { valid: false, reason: 'format' };
  }

  let decrypted;
  try {
    const key = await importAesKey(keyBytes, ['decrypt']);
    const aad = ENCODER.encode(`mythseal-native|${kid}`);
    decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      key,
      ciphertext,
    );
  } catch {
    return { valid: false, reason: 'decrypt_failed' };
  }

  let payload;
  try {
    payload = JSON.parse(DECODER.decode(new Uint8Array(decrypted)));
  } catch {
    return { valid: false, reason: 'payload' };
  }

  if (
    !payload || typeof payload !== 'object' || Array.isArray(payload)
    || payload.v !== 1
    || typeof payload.a !== 'string' || !payload.a
    || typeof payload.r !== 'string' || !payload.r
    || !isValidUuid(payload.u)
    || !DISPLAY_PLATFORMS.includes(payload.p)
    || !Number.isSafeInteger(payload.iat)
    || !Number.isSafeInteger(payload.exp)
  ) {
    return { valid: false, reason: 'payload' };
  }
  if (Math.floor(nowSeconds) > payload.exp) {
    return { valid: false, reason: 'expired' };
  }
  return { valid: true, kid, payload };
}

export function extractNativeEnvelope(request) {
  const auth = request.headers.get('authorization');
  if (typeof auth !== 'string' || !auth.startsWith('Mythseal ')) return null;
  const token = auth.slice('Mythseal '.length).trim();
  return token && token.length <= MAX_ENVELOPE_BYTES ? token : null;
}

// ---- ECDSA P-256 Device Signatures (`X-Mythseal-Presence` / `X-Mythseal-Binding`, §5.4a) ----

/**
 * Imports a base64url-encoded P-256 public key:
 * - 65-byte uncompressed SEC1 point (`0x04 || X || Y`, Apple Secure Enclave native format)
 * - or SPKI DER (91 bytes for P-256)
 */
export async function importP256PublicKey(publicKeyB64Url) {
  const bytes = base64UrlDecodeBytes(publicKeyB64Url);
  if (!bytes) return null;
  try {
    if (bytes.byteLength === 65 && bytes[0] === 0x04) {
      return await globalThis.crypto.subtle.importKey(
        'raw',
        bytes,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
    }
    if (bytes.byteLength >= 80 && bytes.byteLength <= 120 && bytes[0] === 0x30) {
      return await globalThis.crypto.subtle.importKey(
        'spki',
        bytes,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
    }
  } catch {
    return null;
  }
  return null;
}

export function isValidP256PublicKeyEncoding(value) {
  const bytes = base64UrlDecodeBytes(value);
  if (!bytes) return false;
  if (bytes.byteLength === 65 && bytes[0] === 0x04) return true;
  if (bytes.byteLength >= 80 && bytes.byteLength <= 120 && bytes[0] === 0x30) return true;
  return false;
}

/**
 * Exact canonical signing input per §5.4a:
 * `mythseal-device-v1\n<presence|binding>\n<METHOD>\n<path?query>\n<ts>\n<hex sha256 of body>\n<hex sha256 of envelope, or ->`
 */
export async function buildDeviceSignaturePayload({
  kind,
  method,
  pathAndQuery,
  ts,
  bodyBytes = new Uint8Array(0),
  envelope = null,
}) {
  if (kind !== 'presence' && kind !== 'binding') throw new Error(`Invalid device signature kind: ${kind}`);
  const bodyHash = await sha256Hex(bodyBytes);
  const envHash = envelope ? await sha256Hex(envelope) : '-';
  return `mythseal-device-v1\n${kind}\n${String(method).toUpperCase()}\n${pathAndQuery}\n${ts}\n${bodyHash}\n${envHash}`;
}

export async function signDeviceSignature(privateKey, {
  kind,
  method,
  pathAndQuery,
  ts,
  bodyBytes = new Uint8Array(0),
  envelope = null,
}) {
  const canonical = await buildDeviceSignaturePayload({ kind, method, pathAndQuery, ts, bodyBytes, envelope });
  const rawSig = await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    ENCODER.encode(canonical),
  );
  return {
    header: `v1.${ts}.${base64UrlEncode(new Uint8Array(rawSig))}`,
    canonical,
  };
}

export async function verifyDeviceSignature(
  publicKeyB64Url,
  headerValue,
  {
    kind,
    method,
    pathAndQuery,
    bodyBytes = new Uint8Array(0),
    envelope = null,
    nowSeconds = Math.floor(Date.now() / 1000),
  },
) {
  if (typeof headerValue !== 'string' || !headerValue) {
    return { valid: false, reason: 'missing' };
  }
  const parts = headerValue.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !TS_RE.test(parts[1])) {
    return { valid: false, reason: 'format' };
  }
  const ts = Number(parts[1]);
  const windowSeconds = kind === 'presence' ? PRESENCE_WINDOW_SECONDS : BINDING_WINDOW_SECONDS;
  if (Math.abs(Math.floor(nowSeconds) - ts) > windowSeconds) {
    return { valid: false, reason: 'expired' };
  }
  const sigBytes = base64UrlDecodeBytes(parts[2]);
  if (!sigBytes || sigBytes.byteLength !== 64) {
    return { valid: false, reason: 'sig_length' };
  }
  const cryptoKey = await importP256PublicKey(publicKeyB64Url);
  if (!cryptoKey) {
    return { valid: false, reason: 'invalid_key' };
  }
  const canonical = await buildDeviceSignaturePayload({ kind, method, pathAndQuery, ts, bodyBytes, envelope });
  const ok = await globalThis.crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey,
    sigBytes,
    ENCODER.encode(canonical),
  );
  return ok ? { valid: true, ts } : { valid: false, reason: 'signature_invalid' };
}
