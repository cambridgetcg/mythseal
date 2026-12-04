package com.mythseal.game;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Pure Java cryptographic & encoding helpers for {@link MythsealSessionPlugin}.
 *
 * <p>Kept free of Android framework dependencies so every §5.4a canonical payload, DER-to-raw
 * P-256 signature conversion, SPKI P-256 check, RFC 4648 base64url codec (API 24+ safe without
 * java.util.Base64), and AES-256-GCM envelope framing rule is unit-testable directly on the JVM
 * against {@code tests/contracts/auth-proof-vectors.json}.
 */
public final class MythsealSessionCrypto {
    public static final int MAX_ENVELOPE_BYTES = 8192;
    static final int GCM_IV_BYTES = 12;
    static final int GCM_TAG_BITS = 128;
    static final int GCM_TAG_BYTES = GCM_TAG_BITS / 8;
    static final byte[] ENVELOPE_AAD = "mythseal-android-envelope-v1".getBytes(StandardCharsets.UTF_8);

    /** 26-byte X.509 SubjectPublicKeyInfo header for uncompressed EC P-256 (secp256r1) keys. */
    static final byte[] SPKI_P256_PREFIX = new byte[] {
        0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, (byte) 0x86, 0x48, (byte) 0xce, 0x3d, 0x02, 0x01,
        0x06, 0x08, 0x2a, (byte) 0x86, 0x48, (byte) 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00
    };

    private static final char[] HEX_DIGITS = "0123456789abcdef".toCharArray();
    private static final char[] B64URL_ALPHABET =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".toCharArray();
    private static final int[] B64URL_DECODE = new int[128];

    static {
        Arrays.fill(B64URL_DECODE, -1);
        for (int i = 0; i < B64URL_ALPHABET.length; i++) {
            B64URL_DECODE[B64URL_ALPHABET[i]] = i;
        }
    }

    private MythsealSessionCrypto() {}

    /** Validates that a sealed session envelope is non-empty and within the 8 KiB UTF-8 cap. */
    public static byte[] validateEnvelope(String envelope) {
        if (envelope == null || envelope.isEmpty()) {
            throw new IllegalArgumentException("invalid_envelope");
        }
        byte[] utf8 = envelope.getBytes(StandardCharsets.UTF_8);
        if (utf8.length > MAX_ENVELOPE_BYTES) {
            throw new IllegalArgumentException("envelope_too_large");
        }
        return utf8;
    }

    /** Lowercase hex SHA-256 digest of {@code data}. */
    public static String sha256Hex(byte[] data) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(data != null ? data : new byte[0]);
            char[] hex = new char[digest.length * 2];
            for (int i = 0; i < digest.length; i++) {
                int v = digest[i] & 0xff;
                hex[i * 2] = HEX_DIGITS[v >>> 4];
                hex[i * 2 + 1] = HEX_DIGITS[v & 0x0f];
            }
            return new String(hex);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    /** Lowercase hex SHA-256 digest of UTF-8 {@code text}. */
    public static String sha256Hex(String text) {
        return sha256Hex((text != null ? text : "").getBytes(StandardCharsets.UTF_8));
    }

    /**
     * Exact §5.4a canonical signing input:
     * {@code mythseal-device-v1\n<presence|binding>\n<METHOD>\n<path?query>\n<ts>\n<bodySha256>\n<envSha256 or ->}
     */
    public static CanonicalPayload buildCanonicalPayload(
        String kind,
        String method,
        String pathQuery,
        long timestamp,
        String body,
        String envelope
    ) {
        if (!"binding".equals(kind) && !"presence".equals(kind)) {
            throw new IllegalArgumentException("Invalid signature kind: " + kind);
        }
        if (method == null || method.isEmpty() || pathQuery == null || pathQuery.isEmpty()) {
            throw new IllegalArgumentException("method and pathQuery are required");
        }
        String bodyHash = sha256Hex(body != null ? body : "");
        String envHash = (envelope != null && !envelope.isEmpty()) ? sha256Hex(envelope) : "-";
        String canonical =
            "mythseal-device-v1\n"
                + kind
                + "\n"
                + method.toUpperCase(Locale.ROOT)
                + "\n"
                + pathQuery
                + "\n"
                + timestamp
                + "\n"
                + bodyHash
                + "\n"
                + envHash;
        return new CanonicalPayload(canonical, bodyHash, envHash);
    }

    /**
     * Converts an ASN.1 DER ECDSA P-256 signature ({@code SEQUENCE { INTEGER r, INTEGER s }}) into
     * the 64-byte IEEE P1363 raw {@code r || s} encoding required by §5.4a.
     *
     * @return 64-byte raw signature, or {@code null} if DER framing is invalid.
     */
    public static byte[] derToRawP256(byte[] der) {
        if (der == null || der.length < 8 || (der[0] & 0xff) != 0x30) {
            return null;
        }
        int idx = 1;
        int seqLen = der[idx++] & 0xff;
        if ((seqLen & 0x80) != 0) {
            int lenBytes = seqLen & 0x7f;
            if (lenBytes != 1 || idx >= der.length) {
                return null;
            }
            seqLen = der[idx++] & 0xff;
        }
        if (idx + seqLen != der.length) {
            return null;
        }

        byte[] raw = new byte[64];
        idx = readDerInt32(der, idx, raw, 0);
        if (idx < 0) return null;
        idx = readDerInt32(der, idx, raw, 32);
        if (idx != der.length) return null;
        return raw;
    }

    private static int readDerInt32(byte[] der, int idx, byte[] out, int outOffset) {
        if (idx + 2 > der.length || (der[idx] & 0xff) != 0x02) {
            return -1;
        }
        idx++;
        int len = der[idx++] & 0xff;
        if (len <= 0 || idx + len > der.length) {
            return -1;
        }
        int start = idx;
        int end = idx + len;
        // Strip at most one leading zero byte used for ASN.1 positive integer sign padding.
        if (der[start] == 0x00 && (end - start) > 1) {
            start++;
        }
        int valueLen = end - start;
        if (valueLen > 32) {
            return -1;
        }
        int pad = 32 - valueLen;
        Arrays.fill(out, outOffset, outOffset + pad, (byte) 0);
        System.arraycopy(der, start, out, outOffset + pad, valueLen);
        return end;
    }

    /** Formats {@code v1.<ts>.<base64url(raw64)>} from an ASN.1 DER ECDSA P-256 signature. */
    public static String formatSignatureHeader(long timestamp, byte[] derSignature) {
        byte[] raw64 = derToRawP256(derSignature);
        if (raw64 == null) {
            return null;
        }
        return "v1." + timestamp + "." + base64UrlEncode(raw64);
    }

    /** Verifies a Java {@code PublicKey.getEncoded()} byte array is a 91-byte P-256 SPKI DER key. */
    public static boolean isValidP256Spki(byte[] spki) {
        if (spki == null || spki.length != SPKI_P256_PREFIX.length + 65) {
            return false;
        }
        for (int i = 0; i < SPKI_P256_PREFIX.length; i++) {
            if (spki[i] != SPKI_P256_PREFIX[i]) {
                return false;
            }
        }
        return (spki[SPKI_P256_PREFIX.length] & 0xff) == 0x04;
    }

    /** RFC 4648 base64url encoder without padding (API 24+ safe). */
    public static String base64UrlEncode(byte[] input) {
        if (input == null || input.length == 0) {
            return "";
        }
        StringBuilder out = new StringBuilder(((input.length + 2) / 3) * 4);
        int i = 0;
        while (i < input.length) {
            int b0 = input[i++] & 0xff;
            out.append(B64URL_ALPHABET[b0 >>> 2]);
            if (i < input.length) {
                int b1 = input[i++] & 0xff;
                out.append(B64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >>> 4)]);
                if (i < input.length) {
                    int b2 = input[i++] & 0xff;
                    out.append(B64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >>> 6)]);
                    out.append(B64URL_ALPHABET[b2 & 0x3f]);
                } else {
                    out.append(B64URL_ALPHABET[(b1 & 0x0f) << 2]);
                }
            } else {
                out.append(B64URL_ALPHABET[(b0 & 0x03) << 4]);
            }
        }
        return out.toString();
    }

    /** RFC 4648 base64url decoder without padding (API 24+ safe); returns {@code null} on invalid input. */
    public static byte[] base64UrlDecode(String input) {
        if (input == null) return null;
        int len = input.length();
        while (len > 0 && input.charAt(len - 1) == '=') {
            len--;
        }
        int rem = len % 4;
        if (rem == 1) return null;
        int outLen = (len / 4) * 3 + (rem == 2 ? 1 : rem == 3 ? 2 : 0);
        byte[] out = new byte[outLen];
        int outIdx = 0;
        int i = 0;
        while (i < len) {
            int c0 = decodeChar(input, i++);
            int c1 = decodeChar(input, i++);
            if (c0 < 0 || c1 < 0) return null;
            out[outIdx++] = (byte) ((c0 << 2) | (c1 >>> 4));
            if (i < len) {
                int c2 = decodeChar(input, i++);
                if (c2 < 0) return null;
                out[outIdx++] = (byte) (((c1 & 0x0f) << 4) | (c2 >>> 2));
                if (i < len) {
                    int c3 = decodeChar(input, i++);
                    if (c3 < 0) return null;
                    out[outIdx++] = (byte) (((c2 & 0x03) << 6) | c3);
                }
            }
        }
        return out;
    }

    private static int decodeChar(String s, int index) {
        char ch = s.charAt(index);
        if (ch >= 128) return -1;
        return B64URL_DECODE[ch];
    }

    /**
     * Encrypts an envelope with AES-256-GCM using a Keystore-managed (or JVM test) key.
     * Lets the provider generate the 12-byte random IV (required by AndroidKeyStore randomized
     * encryption) and binds {@link #ENVELOPE_AAD}. Format: {@code base64url(iv12 || ciphertext || tag16)}.
     */
    public static String sealStoredEnvelope(SecretKey key, String envelope) throws GeneralSecurityException {
        byte[] plaintext = validateEnvelope(envelope);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        cipher.updateAAD(ENVELOPE_AAD);
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != GCM_IV_BYTES) {
            throw new GeneralSecurityException("Unexpected AES-GCM IV length");
        }
        byte[] ciphertext = cipher.doFinal(plaintext);
        byte[] packed = new byte[GCM_IV_BYTES + ciphertext.length];
        System.arraycopy(iv, 0, packed, 0, GCM_IV_BYTES);
        System.arraycopy(ciphertext, 0, packed, GCM_IV_BYTES, ciphertext.length);
        return base64UrlEncode(packed);
    }

    /** Decrypts a sealed envelope produced by {@link #sealStoredEnvelope(SecretKey, String)}. */
    public static String unsealStoredEnvelope(SecretKey key, String encoded) throws GeneralSecurityException {
        byte[] packed = base64UrlDecode(encoded);
        if (packed == null || packed.length <= GCM_IV_BYTES + GCM_TAG_BYTES) {
            throw new GeneralSecurityException("Malformed sealed envelope storage record");
        }
        byte[] iv = Arrays.copyOfRange(packed, 0, GCM_IV_BYTES);
        byte[] ciphertext = Arrays.copyOfRange(packed, GCM_IV_BYTES, packed.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
        cipher.updateAAD(ENVELOPE_AAD);
        byte[] plaintext = cipher.doFinal(ciphertext);
        return new String(plaintext, StandardCharsets.UTF_8);
    }

    public static final class CanonicalPayload {
        public final String canonical;
        public final String bodySha256;
        public final String envelopeSha256;

        CanonicalPayload(String canonical, String bodySha256, String envelopeSha256) {
            this.canonical = canonical;
            this.bodySha256 = bodySha256;
            this.envelopeSha256 = envelopeSha256;
        }
    }
}
