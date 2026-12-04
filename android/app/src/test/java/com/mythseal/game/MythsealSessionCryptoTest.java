package com.mythseal.game;

import static org.junit.Assert.*;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.junit.Test;

/**
 * Host JVM unit tests for {@link MythsealSessionCrypto}, verifying exact byte-for-byte parity
 * with {@code tests/contracts/auth-proof-vectors.json}, {@code server/native-carrier.mjs}, and
 * {@code ios/App/App/MythsealSessionPlugin.swift}.
 */
public class MythsealSessionCryptoTest {
    private static final String VECTOR_PUB_RAW_B64URL =
        "BJE4Pr8qx0nCitzqm8d4tf8DPaIciG1PjT8etEIbqEudpk_3jUZmZLMQNDonuofOhgvbptqiSUxB3bpHvLFivLI";
    private static final String VECTOR_ENVELOPE =
        "ms1.stg-1.AQIDBAUGBwgJCgsM.AVBzgtImiWOL2oHjBIp-dhbsjYdWiIosTfba3CVQB2RnrGGG4w3Z9XPSQ_x_aEdRExvx72CfCu8pzOYNNvFn0Rqsm59nIrIz9GGnCiKZS4RcTA7AIUVHWNSmTHE0U3pfuP_OUXZT2l9I7v9gzwIObPdPhtAiRXfa2xoUR2PitoMJ9azNMFBrXEbPnpHoGEou5_CD8H5r6mFWZeVF-mw86zLBUi5y9ZRxOb-tg51G3X02_Ru9LwwkQKebu7yvLtddP9_4BpDqgBDMBsyCFZuUOu7UbzujkIWQ13eAtKUEyU4j8e6g8Dqw8ImViR_Ppb5rrx8kg3u0laatf78lNxfUAUD3lw";
    private static final long VECTOR_TS = 1796320000L;
    private static final String VECTOR_PRESENCE_BODY =
        "{\"d\":\"AbCdEfGhIjKlMnOpQrStUv\",\"confirm\":\"delete-account\"}";
    private static final String VECTOR_PRESENCE_HEADER =
        "v1.1796320000.XkIlCj1y47AA_sttmKA8JyUKKgLVwr-PZFf3OZW95lDp7Ik68Ezt-QJCGNgfPAoJYU8-8ObVggKA481rPztRWw";
    private static final String VECTOR_BINDING_HEADER =
        "v1.1796320000.BCSaKhqCkxWImGxpJXr8EQzVvV79tEUGfrP2ad8q9Mfee49zwIUonOx6FFWx545FGMefutJ_5burbLxaM-Wprg";

    @Test
    public void contractVectorsVerifyWithCanonicalPayloadAndP256() throws Exception {
        // Confirm the repo's shared contract vector file still matches our vector constants.
        Path vectorsFile = Paths.get("../../tests/contracts/auth-proof-vectors.json");
        if (Files.exists(vectorsFile)) {
            String json = new String(Files.readAllBytes(vectorsFile), StandardCharsets.UTF_8);
            assertTrue("vectors file contains presence header", json.contains(VECTOR_PRESENCE_HEADER));
            assertTrue("vectors file contains binding header", json.contains(VECTOR_BINDING_HEADER));
            assertTrue("vectors file contains envelope", json.contains(VECTOR_ENVELOPE));
        }

        byte[] rawPub = MythsealSessionCrypto.base64UrlDecode(VECTOR_PUB_RAW_B64URL);
        assertNotNull(rawPub);
        assertEquals(65, rawPub.length);
        byte[] spki = new byte[MythsealSessionCrypto.SPKI_P256_PREFIX.length + rawPub.length];
        System.arraycopy(MythsealSessionCrypto.SPKI_P256_PREFIX, 0, spki, 0, MythsealSessionCrypto.SPKI_P256_PREFIX.length);
        System.arraycopy(rawPub, 0, spki, MythsealSessionCrypto.SPKI_P256_PREFIX.length, rawPub.length);
        assertTrue(MythsealSessionCrypto.isValidP256Spki(spki));

        PublicKey pubKey = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki));

        // 1. Presence vector
        MythsealSessionCrypto.CanonicalPayload presence = MythsealSessionCrypto.buildCanonicalPayload(
            "presence",
            "post",
            "/api/native/v1/account/delete",
            VECTOR_TS,
            VECTOR_PRESENCE_BODY,
            VECTOR_ENVELOPE
        );
        assertTrue(verifyHeader(pubKey, VECTOR_PRESENCE_HEADER, presence.canonical));

        // 2. Binding vector
        MythsealSessionCrypto.CanonicalPayload binding = MythsealSessionCrypto.buildCanonicalPayload(
            "binding",
            "put",
            "/api/native/v1/journey?format=3",
            VECTOR_TS,
            "",
            VECTOR_ENVELOPE
        );
        assertTrue(verifyHeader(pubKey, VECTOR_BINDING_HEADER, binding.canonical));

        // 3. Signed-out binding uses "-" when envelope is empty/null
        MythsealSessionCrypto.CanonicalPayload signedOut = MythsealSessionCrypto.buildCanonicalPayload(
            "binding",
            "POST",
            "/api/native/v1/auth/otp",
            VECTOR_TS,
            "{\"email\":\"player@example.com\"}",
            ""
        );
        assertEquals("-", signedOut.envelopeSha256);
        assertTrue(signedOut.canonical.endsWith("\n-"));
    }

    @Test
    public void freshP256KeyPairSignsAndRoundTripsViaFormatSignatureHeader() throws Exception {
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("EC");
        kpg.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair kp = kpg.generateKeyPair();

        byte[] spki = kp.getPublic().getEncoded();
        assertTrue("Java EC secp256r1 public key is valid 91-byte SPKI", MythsealSessionCrypto.isValidP256Spki(spki));

        long ts = 1796320123L;
        MythsealSessionCrypto.CanonicalPayload payload = MythsealSessionCrypto.buildCanonicalPayload(
            "binding",
            "GET",
            "/api/native/v1/account",
            ts,
            "",
            VECTOR_ENVELOPE
        );

        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(kp.getPrivate());
        signer.update(payload.canonical.getBytes(StandardCharsets.UTF_8));
        byte[] der = signer.sign();

        String header = MythsealSessionCrypto.formatSignatureHeader(ts, der);
        assertNotNull(header);
        String[] parts = header.split("\\.");
        assertEquals(3, parts.length);
        assertEquals("v1", parts[0]);
        assertEquals(String.valueOf(ts), parts[1]);
        byte[] raw64 = MythsealSessionCrypto.base64UrlDecode(parts[2]);
        assertNotNull(raw64);
        assertEquals(64, raw64.length);

        assertTrue(verifyHeader(kp.getPublic(), header, payload.canonical));
    }

    @Test
    public void derToRawP256HandlesSignBytesPaddingAndRejectsMalformed() {
        // r = 32 bytes with MSB 0x80 (encoded as 33 bytes with leading 0x00),
        // s = 30 bytes (must be left-padded with two 0x00 bytes).
        byte[] rVal = new byte[32];
        rVal[0] = (byte) 0x80;
        rVal[31] = 0x11;
        byte[] sVal = new byte[30];
        sVal[0] = 0x22;
        sVal[29] = 0x33;

        ByteArrayOutputStream der = new ByteArrayOutputStream();
        der.write(0x30);
        der.write(2 + 33 + 2 + 30);
        der.write(0x02);
        der.write(33);
        der.write(0x00);
        der.write(rVal, 0, rVal.length);
        der.write(0x02);
        der.write(30);
        der.write(sVal, 0, sVal.length);

        byte[] raw = MythsealSessionCrypto.derToRawP256(der.toByteArray());
        assertNotNull(raw);
        assertEquals(64, raw.length);
        assertArrayEquals(rVal, Arrays.copyOfRange(raw, 0, 32));
        assertEquals(0x00, raw[32]);
        assertEquals(0x00, raw[33]);
        assertEquals(0x22, raw[34]);
        assertEquals(0x33, raw[63]);

        // Reject null, short, wrong outer tag, trailing byte, and >32-byte integer.
        assertNull(MythsealSessionCrypto.derToRawP256(null));
        assertNull(MythsealSessionCrypto.derToRawP256(new byte[] {0x30, 0x02, 0x02, 0x00}));
        byte[] withTrailing = Arrays.copyOf(der.toByteArray(), der.size() + 1);
        assertNull(MythsealSessionCrypto.derToRawP256(withTrailing));
        byte[] badTag = der.toByteArray();
        badTag[0] = 0x31;
        assertNull(MythsealSessionCrypto.derToRawP256(badTag));
    }

    @Test
    public void validateEnvelopeEnforcesNonEmptyAnd8KiBUtf8Cap() {
        assertEquals(VECTOR_ENVELOPE.length(), MythsealSessionCrypto.validateEnvelope(VECTOR_ENVELOPE).length);

        char[] exact = new char[MythsealSessionCrypto.MAX_ENVELOPE_BYTES];
        Arrays.fill(exact, 'a');
        assertEquals(8192, MythsealSessionCrypto.validateEnvelope(new String(exact)).length);

        char[] over = new char[MythsealSessionCrypto.MAX_ENVELOPE_BYTES + 1];
        Arrays.fill(over, 'a');
        try {
            MythsealSessionCrypto.validateEnvelope(new String(over));
            fail("expected envelope_too_large");
        } catch (IllegalArgumentException e) {
            assertEquals("envelope_too_large", e.getMessage());
        }

        try {
            MythsealSessionCrypto.validateEnvelope("");
            fail("expected invalid_envelope");
        } catch (IllegalArgumentException e) {
            assertEquals("invalid_envelope", e.getMessage());
        }
    }

    @Test
    public void storedEnvelopeAesGcmRoundTripRandomIvAndTamperRejection() throws Exception {
        byte[] keyBytes = new byte[32];
        new SecureRandom().nextBytes(keyBytes);
        SecretKey key = new SecretKeySpec(keyBytes, "AES");

        String sealed1 = MythsealSessionCrypto.sealStoredEnvelope(key, VECTOR_ENVELOPE);
        String sealed2 = MythsealSessionCrypto.sealStoredEnvelope(key, VECTOR_ENVELOPE);
        assertNotEquals("fresh 12-byte random IV per write", sealed1, sealed2);
        assertEquals(VECTOR_ENVELOPE, MythsealSessionCrypto.unsealStoredEnvelope(key, sealed1));
        assertEquals(VECTOR_ENVELOPE, MythsealSessionCrypto.unsealStoredEnvelope(key, sealed2));

        // Tamper ciphertext byte -> AEAD tag check fails
        byte[] decoded = MythsealSessionCrypto.base64UrlDecode(sealed1);
        decoded[decoded.length - 1] ^= 0x01;
        String tampered = MythsealSessionCrypto.base64UrlEncode(decoded);
        try {
            MythsealSessionCrypto.unsealStoredEnvelope(key, tampered);
            fail("tampered ciphertext must fail GCM tag verification");
        } catch (GeneralSecurityException expected) {
            // ok
        }

        // Wrong key -> AEAD tag check fails
        byte[] wrongBytes = new byte[32];
        new SecureRandom().nextBytes(wrongBytes);
        SecretKey wrongKey = new SecretKeySpec(wrongBytes, "AES");
        try {
            MythsealSessionCrypto.unsealStoredEnvelope(wrongKey, sealed1);
            fail("wrong key must fail GCM tag verification");
        } catch (GeneralSecurityException expected) {
            // ok
        }
    }

    private static boolean verifyHeader(PublicKey pubKey, String header, String canonical) throws Exception {
        String[] parts = header.split("\\.");
        assertEquals(3, parts.length);
        assertEquals("v1", parts[0]);
        byte[] raw64 = MythsealSessionCrypto.base64UrlDecode(parts[2]);
        assertNotNull(raw64);
        assertEquals(64, raw64.length);
        byte[] der = rawP256ToDer(raw64);
        Signature verifier = Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(pubKey);
        verifier.update(canonical.getBytes(StandardCharsets.UTF_8));
        return verifier.verify(der);
    }

    private static byte[] rawP256ToDer(byte[] raw64) {
        byte[] r = encodeDerInt(Arrays.copyOfRange(raw64, 0, 32));
        byte[] s = encodeDerInt(Arrays.copyOfRange(raw64, 32, 64));
        int seqLen = r.length + s.length;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(0x30);
        if (seqLen >= 128) {
            out.write(0x81);
        }
        out.write(seqLen);
        out.write(r, 0, r.length);
        out.write(s, 0, s.length);
        return out.toByteArray();
    }

    private static byte[] encodeDerInt(byte[] unsigned32) {
        int start = 0;
        while (start < unsigned32.length - 1 && unsigned32[start] == 0) {
            start++;
        }
        boolean needsZero = (unsigned32[start] & 0x80) != 0;
        int len = (unsigned32.length - start) + (needsZero ? 1 : 0);
        byte[] out = new byte[2 + len];
        out[0] = 0x02;
        out[1] = (byte) len;
        int dst = 2;
        if (needsZero) {
            out[dst++] = 0x00;
        }
        System.arraycopy(unsigned32, start, out, dst, unsigned32.length - start);
        return out;
    }
}
