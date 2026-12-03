import Foundation
import Security
import CryptoKit
import LocalAuthentication
import Capacitor

/// In-repo Capacitor 8.5.3 plugin storing the sealed native session envelope in the iOS Keychain
/// (`AfterFirstUnlockThisDeviceOnly`) and signing §5.4a device binding (`bk`) and user-presence (`dk`)
/// headers with P-256 keys (Secure Enclave on physical hardware; zero third-party native dependencies).
/// See docs/PLATFORM-AUTH-DESIGN-2026-12.md §4.3 & §5.4a.
@objc(MythsealSessionPlugin)
public class MythsealSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MythsealSessionPlugin"
    public let jsName = "MythsealSession"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deviceKeys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signBinding", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signPresence", returnType: CAPPluginReturnPromise),
    ]

    private static let maxEnvelopeBytes = 8192
    private static let envelopeAccount = "envelope"
    private static let bindingTagSuffix = ".session.key.bk.v1"
    private static let presenceTagSuffix = ".session.key.dk.v1"
    #if targetEnvironment(simulator)
    private static let simBindingTagSuffix = ".session.key.bk.simtest.v1"
    private static let simPresenceTagSuffix = ".session.key.dk.simtest.v1"
    #endif
    private static let spkiP256Header: [UInt8] = [
        0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
        0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
    ]

    private var bundleId: String {
        Bundle.main.bundleIdentifier ?? "com.mythseal.game"
    }

    private var keychainService: String {
        "\(bundleId).session"
    }

    private var installMarkerKey: String {
        "\(bundleId).session.installed.v1"
    }

    @objc override public func load() {
        ensureFreshInstallState()
    }

    // MARK: - Reinstall Hygiene (UserDefaults marker, CA92.1)

    /// Keychain items can survive app deletion on iOS; wipe any leftover envelope or device keys
    /// on first launch of a fresh install before recording the UserDefaults marker.
    private func ensureFreshInstallState() {
        let defaults = UserDefaults.standard
        if !defaults.bool(forKey: installMarkerKey) {
            deleteEnvelopeFromKeychain()
            deleteKey(tag: bundleId + Self.bindingTagSuffix)
            deleteKey(tag: bundleId + Self.presenceTagSuffix)
            #if targetEnvironment(simulator)
            deleteKey(tag: bundleId + Self.simBindingTagSuffix)
            deleteKey(tag: bundleId + Self.simPresenceTagSuffix)
            #endif
            defaults.set(true, forKey: installMarkerKey)
        }
    }

    // MARK: - Envelope Storage (Keychain, AfterFirstUnlockThisDeviceOnly)

    @objc func get(_ call: CAPPluginCall) {
        ensureFreshInstallState()
        let (value, status) = readEnvelopeFromKeychain()
        if status == errSecItemNotFound {
            call.resolve(["envelope": NSNull()])
            return
        }
        guard status == errSecSuccess else {
            call.reject("Keychain read failed (OSStatus \(status))", "keychain_read_failed")
            return
        }
        call.resolve(["envelope": value ?? NSNull()])
    }

    @objc func set(_ call: CAPPluginCall) {
        ensureFreshInstallState()
        guard let envelope = call.getString("envelope"), !envelope.isEmpty else {
            call.reject("Envelope must be a non-empty string", "invalid_envelope")
            return
        }
        let data = Data(envelope.utf8)
        guard data.count <= Self.maxEnvelopeBytes else {
            call.reject("Envelope exceeds 8 KiB limit", "envelope_too_large")
            return
        }
        let status = writeEnvelopeToKeychain(data)
        guard status == errSecSuccess else {
            call.reject("Keychain write failed (OSStatus \(status))", "keychain_write_failed")
            return
        }
        call.resolve(["ok": true])
    }

    /// Removes only the sealed envelope; device keys (`bk`, `dk`) stay intact so a signed-out
    /// device keeps its AuthGuard known-device bucket (§4.3).
    @objc func clear(_ call: CAPPluginCall) {
        ensureFreshInstallState()
        let status = deleteEnvelopeFromKeychain()
        guard status == errSecSuccess || status == errSecItemNotFound else {
            call.reject("Keychain clear failed (OSStatus \(status))", "keychain_clear_failed")
            return
        }
        call.resolve(["ok": true])
    }

    private func baseEnvelopeQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: Self.envelopeAccount,
        ]
    }

    private func readEnvelopeFromKeychain() -> (String?, OSStatus) {
        var query = baseEnvelopeQuery()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else {
            return (nil, status)
        }
        return (String(data: data, encoding: .utf8), status)
    }

    private func writeEnvelopeToKeychain(_ data: Data) -> OSStatus {
        let query = baseEnvelopeQuery()
        let attrs: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let updateStatus = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
        if updateStatus == errSecSuccess {
            return errSecSuccess
        }
        if updateStatus != errSecItemNotFound {
            SecItemDelete(query as CFDictionary)
        }
        var addQuery = query
        addQuery[kSecValueData as String] = data
        addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(addQuery as CFDictionary, nil)
    }

    @discardableResult
    private func deleteEnvelopeFromKeychain() -> OSStatus {
        SecItemDelete(baseEnvelopeQuery() as CFDictionary)
    }

    // MARK: - Device Keys (`bk` binding, `dk` presence)

    @objc func deviceKeys(_ call: CAPPluginCall) {
        ensureFreshInstallState()
        let seAvailable = SecureEnclave.isAvailable
        let authContext = LAContext()
        var authErr: NSError?
        let passcodeSet = authContext.canEvaluatePolicy(.deviceOwnerAuthentication, error: &authErr)
        var bioErr: NSError?
        let bioAvailable = authContext.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &bioErr)
        let biometryName: String
        switch authContext.biometryType {
        case .faceID: biometryName = "faceID"
        case .touchID: biometryName = "touchID"
        case .opticID: biometryName = "opticID"
        default: biometryName = "none"
        }

        #if targetEnvironment(simulator)
        let allowSimSoftware = call.getBool("simulatorTestSoftwareKeys") ?? false
        #else
        let allowSimSoftware = false
        #endif

        var bkSpki: Any = NSNull()
        var dkSpki: Any = NSNull()
        var bkHardware = false
        var dkHardware = false
        var dkUnavailableReason: Any = NSNull()

        if seAvailable {
            let (bk, _) = loadOrCreateKey(tag: bundleId + Self.bindingTagSuffix, useSecureEnclave: true, requirePresence: false)
            if let bk, let spki = exportSpkiBase64Url(bk) {
                bkSpki = spki
                bkHardware = true
            }
            if passcodeSet {
                let (dk, dkErr) = loadOrCreateKey(tag: bundleId + Self.presenceTagSuffix, useSecureEnclave: true, requirePresence: true)
                if let dk, let spki = exportSpkiBase64Url(dk) {
                    dkSpki = spki
                    dkHardware = true
                } else {
                    dkUnavailableReason = dkErr ?? "presence_key_unavailable"
                }
            } else {
                dkUnavailableReason = "passcode_not_set"
            }
        } else {
            dkUnavailableReason = "secure_enclave_unavailable"
        }

        #if targetEnvironment(simulator)
        if allowSimSoftware {
            if bkSpki is NSNull {
                let (simBk, _) = loadOrCreateKey(tag: bundleId + Self.simBindingTagSuffix, useSecureEnclave: false, requirePresence: false)
                if let simBk, let spki = exportSpkiBase64Url(simBk) {
                    bkSpki = spki
                }
            }
            if dkSpki is NSNull {
                let (simDk, _) = loadOrCreateKey(tag: bundleId + Self.simPresenceTagSuffix, useSecureEnclave: false, requirePresence: false)
                if let simDk, let spki = exportSpkiBase64Url(simDk) {
                    dkSpki = spki
                }
            }
        }
        #endif

        call.resolve([
            "bk": bkSpki,
            "dk": dkSpki,
            "secureEnclaveAvailable": seAvailable,
            "passcodeSet": passcodeSet,
            "biometryAvailable": bioAvailable,
            "biometryType": biometryName,
            "bkHardware": bkHardware,
            "dkHardware": dkHardware,
            "dkUnavailableReason": dkUnavailableReason,
        ])
    }

    // MARK: - §5.4a Device Signatures (`X-Mythseal-Binding`, `X-Mythseal-Presence`)

    @objc func signBinding(_ call: CAPPluginCall) {
        signRequest(call, kind: "binding", tag: bundleId + Self.bindingTagSuffix, requirePresence: false)
    }

    @objc func signPresence(_ call: CAPPluginCall) {
        signRequest(call, kind: "presence", tag: bundleId + Self.presenceTagSuffix, requirePresence: true)
    }

    private func signRequest(_ call: CAPPluginCall, kind: String, tag: String, requirePresence: Bool) {
        ensureFreshInstallState()
        guard let method = call.getString("method"), !method.isEmpty,
              let pathQuery = call.getString("pathQuery"), !pathQuery.isEmpty else {
            call.reject("method and pathQuery are required", "invalid_request")
            return
        }
        let body = call.getString("body") ?? ""
        let ts = call.getInt("timestamp") ?? Int(Date().timeIntervalSince1970)
        let envelopeOverride = call.getString("envelope")
        let envelope: String?
        if let overrideVal = envelopeOverride {
            envelope = overrideVal.isEmpty ? nil : overrideVal
        } else {
            let (stored, status) = readEnvelopeFromKeychain()
            envelope = (status == errSecSuccess) ? stored : nil
        }

        #if targetEnvironment(simulator)
        let allowSimSoftware = call.getBool("simulatorTestSoftwareKeys") ?? false
        #else
        let allowSimSoftware = false
        #endif

        let seAvailable = SecureEnclave.isAvailable
        let context = LAContext()
        if requirePresence && seAvailable {
            context.localizedReason = call.getString("prompt") ?? "請驗證身份以繼續操作"
        }

        var key: SecKey? = nil
        var usedHardware = false

        if requirePresence {
            if seAvailable, let hwKey = loadKey(tag: tag, authContext: context) {
                key = hwKey
                usedHardware = true
            }
            #if targetEnvironment(simulator)
            if key == nil && allowSimSoftware {
                let (simKey, _) = loadOrCreateKey(tag: bundleId + Self.simPresenceTagSuffix, useSecureEnclave: false, requirePresence: false)
                key = simKey
            }
            #endif
        } else {
            if seAvailable {
                let (hwKey, _) = loadOrCreateKey(tag: tag, useSecureEnclave: true, requirePresence: false)
                if let hwKey {
                    key = hwKey
                    usedHardware = true
                }
            }
            #if targetEnvironment(simulator)
            if key == nil && allowSimSoftware {
                let (simKey, _) = loadOrCreateKey(tag: bundleId + Self.simBindingTagSuffix, useSecureEnclave: false, requirePresence: false)
                key = simKey
            }
            #endif
        }

        guard let signingKey = key else {
            call.reject(
                requirePresence ? "Device presence key unavailable" : "Device binding key unavailable",
                requirePresence ? "presence_unavailable" : "binding_unavailable"
            )
            return
        }

        let bodyHash = Self.sha256Hex(Data(body.utf8))
        let envHash = (envelope != nil && !envelope!.isEmpty) ? Self.sha256Hex(Data(envelope!.utf8)) : "-"
        let canonical = "mythseal-device-v1\n\(kind)\n\(method.uppercased())\n\(pathQuery)\n\(ts)\n\(bodyHash)\n\(envHash)"
        let payload = Data(canonical.utf8)

        var cfError: Unmanaged<CFError>?
        guard let derSig = SecKeyCreateSignature(signingKey, .ecdsaSignatureMessageX962SHA256, payload as CFData, &cfError) as Data? else {
            let errDesc = cfError?.takeRetainedValue().localizedDescription ?? "Signature failed"
            call.reject(errDesc, requirePresence ? "presence_cancelled" : "sign_failed")
            return
        }

        guard let raw64 = Self.derToRawP256(derSig) else {
            call.reject("Failed to convert DER signature to raw r||s", "sign_format_error")
            return
        }

        let sigB64Url = Self.base64UrlEncode(raw64)
        let header = "v1.\(ts).\(sigB64Url)"
        call.resolve([
            "header": header,
            "timestamp": ts,
            "bodySha256": bodyHash,
            "envelopeSha256": envHash,
            "hardware": usedHardware,
        ])
    }

    // MARK: - Keychain P-256 Key Lifecycle

    private func loadKey(tag: String, authContext: LAContext? = nil) -> SecKey? {
        var query: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: Data(tag.utf8),
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecReturnRef as String: true,
        ]
        if let ctx = authContext {
            query[kSecUseAuthenticationContext as String] = ctx
        }
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        guard status == errSecSuccess, let ref = item else { return nil }
        return (ref as! SecKey)
    }

    private func loadOrCreateKey(tag: String, useSecureEnclave: Bool, requirePresence: Bool) -> (SecKey?, String?) {
        if let existing = loadKey(tag: tag) {
            return (existing, nil)
        }
        let protection: CFString = requirePresence
            ? kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
            : kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        var flags: SecAccessControlCreateFlags = []
        if useSecureEnclave {
            flags.insert(.privateKeyUsage)
        }
        if requirePresence {
            flags.insert(.userPresence)
        }

        var privateAttrs: [String: Any] = [
            kSecAttrIsPermanent as String: true,
            kSecAttrApplicationTag as String: Data(tag.utf8),
        ]
        if !flags.isEmpty {
            var acError: Unmanaged<CFError>?
            guard let access = SecAccessControlCreateWithFlags(kCFAllocatorDefault, protection, flags, &acError) else {
                let err = acError?.takeRetainedValue()
                return (nil, "acl_error:\((err as Error?)?.localizedDescription ?? "unknown")")
            }
            privateAttrs[kSecAttrAccessControl as String] = access
        } else {
            privateAttrs[kSecAttrAccessible as String] = protection
        }

        var attrs: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecPrivateKeyAttrs as String: privateAttrs,
        ]
        if useSecureEnclave {
            attrs[kSecAttrTokenID as String] = kSecAttrTokenIDSecureEnclave
        }

        var cfError: Unmanaged<CFError>?
        if let created = SecKeyCreateRandomKey(attrs as CFDictionary, &cfError) {
            return (created, nil)
        }
        let err = cfError?.takeRetainedValue() as NSError?
        if let err {
            return (nil, "\(err.domain):\(err.code)")
        }
        return (nil, "sec_key_create_failed")
    }

    private func deleteKey(tag: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: Data(tag.utf8),
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
        ]
        SecItemDelete(query as CFDictionary)
    }

    private func exportSpkiBase64Url(_ privateKey: SecKey) -> String? {
        guard let pubKey = SecKeyCopyPublicKey(privateKey) else { return nil }
        var cfError: Unmanaged<CFError>?
        guard let x963 = SecKeyCopyExternalRepresentation(pubKey, &cfError) as Data?,
              x963.count == 65, x963[0] == 0x04 else {
            return nil
        }
        var spki = Data(Self.spkiP256Header)
        spki.append(x963)
        return Self.base64UrlEncode(spki)
    }

    // MARK: - Cryptographic Encoding Helpers

    private static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private static func base64UrlEncode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// Converts an ASN.1 DER-encoded ECDSA P-256 signature (`SEQUENCE { INTEGER r, INTEGER s }`)
    /// into the 64-byte IEEE P1363 raw `r || s` representation required by §5.4a.
    static func derToRawP256(_ der: Data) -> Data? {
        let bytes = [UInt8](der)
        var idx = 0
        guard bytes.count >= 8, bytes[idx] == 0x30 else { return nil }
        idx += 1
        var seqLen = Int(bytes[idx])
        idx += 1
        if seqLen & 0x80 != 0 {
            let lenBytes = seqLen & 0x7f
            guard lenBytes == 1, idx < bytes.count else { return nil }
            seqLen = Int(bytes[idx])
            idx += 1
        }
        guard idx + seqLen == bytes.count else { return nil }

        func readInt32() -> [UInt8]? {
            guard idx + 2 <= bytes.count, bytes[idx] == 0x02 else { return nil }
            idx += 1
            let len = Int(bytes[idx])
            idx += 1
            guard len > 0, idx + len <= bytes.count else { return nil }
            var slice = Array(bytes[idx..<(idx + len)])
            idx += len
            if slice.first == 0x00 && slice.count > 1 {
                slice.removeFirst()
            }
            guard slice.count <= 32 else { return nil }
            if slice.count < 32 {
                slice = Array(repeating: 0x00, count: 32 - slice.count) + slice
            }
            return slice
        }

        guard let r = readInt32(), let s = readInt32(), idx == bytes.count else { return nil }
        return Data(r + s)
    }
}
