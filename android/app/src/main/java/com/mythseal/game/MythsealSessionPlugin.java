package com.mythseal.game;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.security.keystore.StrongBoxUnavailableException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.ProviderException;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/**
 * In-repo Capacitor 8.5.3 Android plugin mirroring {@code ios/App/App/MythsealSessionPlugin.swift}
 * method-for-method (zero third-party native dependencies; docs/PLATFORM-AUTH-DESIGN-2026-12.md
 * §4.3, §4.7, §5.4a, §7.3):
 *
 * <ul>
 *   <li>{@code get()}, {@code set({ envelope })}, {@code clear()} — stores the Worker-sealed
 *       {@code ms1.} session envelope encrypted at rest with a non-exportable AndroidKeyStore
 *       AES-256-GCM wrapping key (StrongBox preferred, TEE fallback) in {@code MODE_PRIVATE}
 *       SharedPreferences excluded from Auto Backup &amp; D2D transfer.
 *   <li>{@code deviceKeys()} — manages hardware-backed EC P-256 binding ({@code bk}) and
 *       user-presence ({@code dk}) keys in AndroidKeyStore, returning SPKI DER base64url public
 *       keys and capability flags.
 *   <li>{@code signBinding(...)} — signs §5.4a canonical requests with {@code bk} without a prompt.
 *   <li>{@code signPresence(...)} — prompts {@link BiometricPrompt} with a hardware
 *       {@link BiometricPrompt.CryptoObject} bound to {@code dk} for account deletion.
 * </ul>
 */
@CapacitorPlugin(name = "MythsealSession")
public class MythsealSessionPlugin extends Plugin {
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String PREFS_SUFFIX = ".session.prefs";
    private static final String PREF_KEY_ENVELOPE = "sealed_envelope_v1";
    private static final String WRAP_ALIAS_SUFFIX = ".session.wrap.v1";
    private static final String BK_ALIAS_SUFFIX = ".session.key.bk.v1";
    private static final String DK_ALIAS_SUFFIX = ".session.key.dk.v1";

    private String packagePrefix() {
        Context ctx = getContext();
        String pkg = ctx != null ? ctx.getPackageName() : "com.mythseal.game";
        return (pkg != null && !pkg.isEmpty()) ? pkg : "com.mythseal.game";
    }

    private SharedPreferences sessionPrefs() {
        return getContext().getSharedPreferences(packagePrefix() + PREFS_SUFFIX, Context.MODE_PRIVATE);
    }

    private String wrapAlias() {
        return packagePrefix() + WRAP_ALIAS_SUFFIX;
    }

    private String bkAlias() {
        return packagePrefix() + BK_ALIAS_SUFFIX;
    }

    private String dkAlias() {
        return packagePrefix() + DK_ALIAS_SUFFIX;
    }

    private boolean isStrongBoxAvailable() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            return false;
        }
        Context ctx = getContext();
        return ctx != null
            && ctx.getPackageManager() != null
            && ctx.getPackageManager().hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE);
    }

    private boolean isDeviceSecure() {
        Context ctx = getContext();
        if (ctx == null) return false;
        KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isDeviceSecure();
    }

    private boolean isStrongBiometryAvailable() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return false;
        }
        Context ctx = getContext();
        if (ctx == null) return false;
        BiometricManager bm = ctx.getSystemService(BiometricManager.class);
        if (bm == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                == BiometricManager.BIOMETRIC_SUCCESS;
        }
        return bm.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private boolean canAuthenticatePresence() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            return false;
        }
        if (!isDeviceSecure()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Context ctx = getContext();
            BiometricManager bm = ctx != null ? ctx.getSystemService(BiometricManager.class) : null;
            if (bm == null) return false;
            int status = bm.canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            );
            return status == BiometricManager.BIOMETRIC_SUCCESS;
        }
        // API 28-29 requires strong biometrics enrolled for CryptoObject per-operation auth.
        return isStrongBiometryAvailable();
    }

    private String resolveBiometryType(boolean biometryAvailable) {
        if (!biometryAvailable) return "none";
        Context ctx = getContext();
        PackageManager pm = ctx != null ? ctx.getPackageManager() : null;
        if (pm == null) return "biometric";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && pm.hasSystemFeature(PackageManager.FEATURE_FACE)) {
            return "face";
        }
        if (pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)) {
            return "fingerprint";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && pm.hasSystemFeature(PackageManager.FEATURE_IRIS)) {
            return "iris";
        }
        return "biometric";
    }

    // ---- Envelope Storage (AndroidKeyStore AES-256-GCM wrapped SharedPreferences) ----

    @PluginMethod
    public void get(PluginCall call) {
        try {
            String envelope = readEnvelope();
            JSObject result = new JSObject();
            result.put("envelope", envelope != null ? envelope : JSObject.NULL);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Keystore read failed", "keychain_read_failed", e);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String envelope = call.getString("envelope");
        try {
            MythsealSessionCrypto.validateEnvelope(envelope);
        } catch (IllegalArgumentException e) {
            String code = e.getMessage();
            call.reject(
                "envelope_too_large".equals(code) ? "Envelope exceeds 8 KiB limit" : "Envelope must be a non-empty string",
                code
            );
            return;
        }
        try {
            SecretKey wrapKey = loadOrCreateWrapKey();
            String sealed = MythsealSessionCrypto.sealStoredEnvelope(wrapKey, envelope);
            boolean committed = sessionPrefs().edit().putString(PREF_KEY_ENVELOPE, sealed).commit();
            if (!committed) {
                call.reject("Keystore write failed", "keychain_write_failed");
                return;
            }
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Keystore write failed", "keychain_write_failed", e);
        }
    }

    /**
     * Removes only the sealed session envelope; {@code bk} and {@code dk} stay intact so a
     * signed-out device retains its AuthGuard known-device bucket (§4.3).
     */
    @PluginMethod
    public void clear(PluginCall call) {
        try {
            boolean committed = sessionPrefs().edit().remove(PREF_KEY_ENVELOPE).commit();
            if (!committed) {
                call.reject("Keystore clear failed", "keychain_clear_failed");
                return;
            }
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Keystore clear failed", "keychain_clear_failed", e);
        }
    }

    private String readEnvelope() {
        SharedPreferences prefs = sessionPrefs();
        String encoded = prefs.getString(PREF_KEY_ENVELOPE, null);
        if (encoded == null || encoded.isEmpty()) {
            return null;
        }
        try {
            SecretKey wrapKey = loadWrapKey();
            if (wrapKey == null) {
                // Restored prefs without a local AndroidKeyStore key: wipe stale undecryptable blob.
                prefs.edit().remove(PREF_KEY_ENVELOPE).commit();
                return null;
            }
            return MythsealSessionCrypto.unsealStoredEnvelope(wrapKey, encoded);
        } catch (GeneralSecurityException e) {
            prefs.edit().remove(PREF_KEY_ENVELOPE).commit();
            return null;
        }
    }

    private SecretKey loadWrapKey() throws GeneralSecurityException {
        KeyStore ks = loadAndroidKeyStore();
        if (!ks.containsAlias(wrapAlias())) {
            return null;
        }
        KeyStore.Entry entry = ks.getEntry(wrapAlias(), null);
        if (entry instanceof KeyStore.SecretKeyEntry) {
            return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
        }
        return null;
    }

    private SecretKey loadOrCreateWrapKey() throws GeneralSecurityException {
        SecretKey existing = loadWrapKey();
        if (existing != null) {
            return existing;
        }
        boolean tryStrongBox = isStrongBoxAvailable();
        if (tryStrongBox) {
            try {
                return generateWrapKey(true);
            } catch (GeneralSecurityException | ProviderException ignored) {
                // Fall back to TEE-backed AndroidKeyStore if OEM StrongBox rejects AES-GCM keygen.
            }
        }
        return generateWrapKey(false);
    }

    private SecretKey generateWrapKey(boolean strongBox) throws GeneralSecurityException {
        KeyGenerator keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
            wrapAlias(),
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true);
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            builder.setIsStrongBoxBacked(true);
        }
        keyGen.init(builder.build());
        return keyGen.generateKey();
    }

    // ---- Device Keys (`bk` binding, `dk` presence) ----

    @PluginMethod
    public void deviceKeys(PluginCall call) {
        boolean strongBox = isStrongBoxAvailable();
        boolean passcodeSet = isDeviceSecure();
        boolean biometryAvailable = isStrongBiometryAvailable();
        String biometryType = resolveBiometryType(biometryAvailable);

        String bkSpki = null;
        boolean bkHardware = false;
        String dkSpki = null;
        boolean dkHardware = false;
        String dkUnavailableReason = null;

        try {
            KeyRecord bk = loadOrCreateEcKey(bkAlias(), false);
            if (bk != null) {
                bkSpki = bk.spkiBase64Url;
                bkHardware = bk.hardwareBacked;
            }
        } catch (Exception ignored) {
            // Keep bk null if keystore is unexpectedly unavailable; email OTP still works.
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            dkUnavailableReason = "biometric_prompt_requires_api_28";
        } else if (!passcodeSet) {
            dkUnavailableReason = "passcode_not_set";
        } else if (!canAuthenticatePresence()) {
            dkUnavailableReason = "biometry_not_enrolled";
        } else {
            try {
                KeyRecord dk = loadOrCreateEcKey(dkAlias(), true);
                if (dk != null) {
                    dkSpki = dk.spkiBase64Url;
                    dkHardware = dk.hardwareBacked;
                } else {
                    dkUnavailableReason = "presence_key_unavailable";
                }
            } catch (Exception e) {
                dkUnavailableReason = "presence_key_unavailable";
            }
        }

        JSObject result = new JSObject();
        result.put("bk", bkSpki != null ? bkSpki : JSObject.NULL);
        result.put("dk", dkSpki != null ? dkSpki : JSObject.NULL);
        result.put("secureEnclaveAvailable", strongBox);
        result.put("strongBoxAvailable", strongBox);
        result.put("passcodeSet", passcodeSet);
        result.put("biometryAvailable", biometryAvailable);
        result.put("biometryType", biometryType);
        result.put("bkHardware", bkHardware);
        result.put("dkHardware", dkHardware);
        result.put("dkUnavailableReason", dkUnavailableReason != null ? dkUnavailableReason : JSObject.NULL);
        call.resolve(result);
    }

    // ---- §5.4a Device Signatures (`X-Mythseal-Binding`, `X-Mythseal-Presence`) ----

    @PluginMethod
    public void signBinding(PluginCall call) {
        String method = call.getString("method");
        String pathQuery = call.getString("pathQuery");
        if (method == null || method.isEmpty() || pathQuery == null || pathQuery.isEmpty()) {
            call.reject("method and pathQuery are required", "invalid_request");
            return;
        }
        String body = call.getString("body", "");
        long ts = resolveTimestamp(call);
        String envelope = resolveEnvelopeParam(call);

        try {
            KeyRecord bk = loadOrCreateEcKey(bkAlias(), false);
            if (bk == null || bk.privateKey == null) {
                call.reject("Device binding key unavailable", "binding_unavailable");
                return;
            }
            MythsealSessionCrypto.CanonicalPayload payload =
                MythsealSessionCrypto.buildCanonicalPayload("binding", method, pathQuery, ts, body, envelope);

            Signature sig = Signature.getInstance("SHA256withECDSA");
            sig.initSign(bk.privateKey);
            sig.update(payload.canonical.getBytes(StandardCharsets.UTF_8));
            byte[] derSig = sig.sign();
            String header = MythsealSessionCrypto.formatSignatureHeader(ts, derSig);
            if (header == null) {
                call.reject("Failed to convert DER signature to raw r||s", "sign_format_error");
                return;
            }

            JSObject result = new JSObject();
            result.put("header", header);
            result.put("timestamp", ts);
            result.put("bodySha256", payload.bodySha256);
            result.put("envelopeSha256", payload.envelopeSha256);
            result.put("hardware", bk.hardwareBacked);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Binding signature failed", "sign_failed", e);
        }
    }

    @PluginMethod
    public void signPresence(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            call.reject("Device presence requires Android 9 (API 28) or newer", "presence_unavailable");
            return;
        }
        String method = call.getString("method");
        String pathQuery = call.getString("pathQuery");
        if (method == null || method.isEmpty() || pathQuery == null || pathQuery.isEmpty()) {
            call.reject("method and pathQuery are required", "invalid_request");
            return;
        }
        if (!canAuthenticatePresence()) {
            call.reject("Device presence authentication unavailable", "presence_unavailable");
            return;
        }
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            call.reject("No active Android Activity for BiometricPrompt", "presence_unavailable");
            return;
        }

        String body = call.getString("body", "");
        long ts = resolveTimestamp(call);
        String envelope = resolveEnvelopeParam(call);
        String promptText = call.getString("prompt", "請驗證身份以繼續操作");

        final KeyRecord dk;
        final Signature sig;
        try {
            dk = loadEcKey(dkAlias());
            if (dk == null || dk.privateKey == null) {
                call.reject("Device presence key unavailable", "presence_unavailable");
                return;
            }
            sig = Signature.getInstance("SHA256withECDSA");
            sig.initSign(dk.privateKey);
        } catch (KeyPermanentlyInvalidatedException e) {
            deleteKeyAlias(dkAlias());
            call.reject("Device presence key was invalidated", "presence_unavailable", e);
            return;
        } catch (Exception e) {
            call.reject("Device presence key unavailable", "presence_unavailable", e);
            return;
        }

        final MythsealSessionCrypto.CanonicalPayload payload =
            MythsealSessionCrypto.buildCanonicalPayload("presence", method, pathQuery, ts, body, envelope);
        final AtomicBoolean settled = new AtomicBoolean(false);

        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
                    .setTitle("萬象契 · 身分確認")
                    .setSubtitle(promptText);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    builder.setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_STRONG
                            | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                    );
                } else {
                    builder.setNegativeButton(
                        "取消",
                        activity.getMainExecutor(),
                        (dialog, which) -> {
                            if (settled.compareAndSet(false, true)) {
                                call.reject("User cancelled presence authentication", "presence_cancelled");
                            }
                        }
                    );
                }

                BiometricPrompt prompt = builder.build();
                CancellationSignal cancelSignal = new CancellationSignal();
                BiometricPrompt.CryptoObject cryptoObject = new BiometricPrompt.CryptoObject(sig);

                prompt.authenticate(
                    cryptoObject,
                    cancelSignal,
                    activity.getMainExecutor(),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult authResult) {
                            if (!settled.compareAndSet(false, true)) return;
                            try {
                                Signature unlocked = authResult.getCryptoObject().getSignature();
                                unlocked.update(payload.canonical.getBytes(StandardCharsets.UTF_8));
                                byte[] derSig = unlocked.sign();
                                String header = MythsealSessionCrypto.formatSignatureHeader(ts, derSig);
                                if (header == null) {
                                    call.reject("Failed to convert DER signature to raw r||s", "sign_format_error");
                                    return;
                                }
                                JSObject result = new JSObject();
                                result.put("header", header);
                                result.put("timestamp", ts);
                                result.put("bodySha256", payload.bodySha256);
                                result.put("envelopeSha256", payload.envelopeSha256);
                                result.put("hardware", dk.hardwareBacked);
                                call.resolve(result);
                            } catch (Exception e) {
                                call.reject("Presence signature failed", "presence_cancelled", e);
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, CharSequence errString) {
                            if (!settled.compareAndSet(false, true)) return;
                            call.reject(
                                errString != null ? errString.toString() : "Authentication cancelled",
                                "presence_cancelled"
                            );
                        }
                    }
                );
            } catch (Exception e) {
                if (settled.compareAndSet(false, true)) {
                    call.reject("BiometricPrompt failed to start", "presence_unavailable", e);
                }
            }
        });
    }

    private long resolveTimestamp(PluginCall call) {
        JSObject data = call.getData();
        if (data != null && data.has("timestamp") && !data.isNull("timestamp")) {
            long val = data.optLong("timestamp", -1L);
            if (val > 0) return val;
        }
        return System.currentTimeMillis() / 1000L;
    }

    private String resolveEnvelopeParam(PluginCall call) {
        JSObject data = call.getData();
        if (data != null && data.has("envelope") && !data.isNull("envelope")) {
            String override = data.optString("envelope", "");
            return override.isEmpty() ? null : override;
        }
        return readEnvelope();
    }

    // ---- AndroidKeyStore EC P-256 Lifecycle ----

    private KeyStore loadAndroidKeyStore() throws GeneralSecurityException {
        try {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            return ks;
        } catch (GeneralSecurityException e) {
            throw e;
        } catch (Exception e) {
            throw new GeneralSecurityException("Unable to load AndroidKeyStore", e);
        }
    }

    private void deleteKeyAlias(String alias) {
        try {
            KeyStore ks = loadAndroidKeyStore();
            if (ks.containsAlias(alias)) {
                ks.deleteEntry(alias);
            }
        } catch (Exception ignored) {
            // Best-effort cleanup.
        }
    }

    private KeyRecord loadEcKey(String alias) throws GeneralSecurityException {
        KeyStore ks = loadAndroidKeyStore();
        if (!ks.containsAlias(alias)) {
            return null;
        }
        KeyStore.Entry entry = ks.getEntry(alias, null);
        if (!(entry instanceof KeyStore.PrivateKeyEntry)) {
            return null;
        }
        KeyStore.PrivateKeyEntry pkEntry = (KeyStore.PrivateKeyEntry) entry;
        PrivateKey privateKey = pkEntry.getPrivateKey();
        PublicKey publicKey = pkEntry.getCertificate().getPublicKey();
        byte[] spki = publicKey != null ? publicKey.getEncoded() : null;
        if (!MythsealSessionCrypto.isValidP256Spki(spki)) {
            return null;
        }
        return new KeyRecord(
            privateKey,
            MythsealSessionCrypto.base64UrlEncode(spki),
            isHardwareBacked(privateKey)
        );
    }

    private KeyRecord loadOrCreateEcKey(String alias, boolean requirePresence) throws GeneralSecurityException {
        KeyRecord existing = loadEcKey(alias);
        if (existing != null) {
            return existing;
        }
        boolean tryStrongBox = isStrongBoxAvailable();
        if (tryStrongBox) {
            try {
                return generateEcKey(alias, requirePresence, true);
            } catch (StrongBoxUnavailableException e) {
                // Fall back to TEE-backed AndroidKeyStore.
            } catch (GeneralSecurityException | ProviderException e) {
                // Some OEM StrongBox HALs reject user-authenticated EC keys; retry in TEE.
            }
        }
        return generateEcKey(alias, requirePresence, false);
    }

    private KeyRecord generateEcKey(String alias, boolean requirePresence, boolean strongBox)
        throws GeneralSecurityException {
        KeyPairGenerator kpg = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE);
        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256);

        if (requirePresence) {
            builder.setUserAuthenticationRequired(true);
            builder.setInvalidatedByBiometricEnrollment(false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setUserAuthenticationParameters(
                    0,
                    KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL
                );
            } else {
                builder.setUserAuthenticationValidityDurationSeconds(-1);
            }
        }
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            builder.setIsStrongBoxBacked(true);
        }

        kpg.initialize(builder.build());
        KeyPair kp = kpg.generateKeyPair();
        byte[] spki = kp.getPublic().getEncoded();
        if (!MythsealSessionCrypto.isValidP256Spki(spki)) {
            throw new GeneralSecurityException("Generated EC key is not a valid P-256 SPKI key");
        }
        return new KeyRecord(
            kp.getPrivate(),
            MythsealSessionCrypto.base64UrlEncode(spki),
            isHardwareBacked(kp.getPrivate())
        );
    }

    private boolean isHardwareBacked(PrivateKey privateKey) {
        try {
            KeyFactory factory = KeyFactory.getInstance(privateKey.getAlgorithm(), ANDROID_KEYSTORE);
            KeyInfo info = factory.getKeySpec(privateKey, KeyInfo.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                int level = info.getSecurityLevel();
                return level == KeyProperties.SECURITY_LEVEL_STRONGBOX
                    || level == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT;
            }
            return info.isInsideSecureHardware();
        } catch (Exception e) {
            return false;
        }
    }

    private static final class KeyRecord {
        final PrivateKey privateKey;
        final String spkiBase64Url;
        final boolean hardwareBacked;

        KeyRecord(PrivateKey privateKey, String spkiBase64Url, boolean hardwareBacked) {
            this.privateKey = privateKey;
            this.spkiBase64Url = spkiBase64Url;
            this.hardwareBacked = hardwareBacked;
        }
    }
}
