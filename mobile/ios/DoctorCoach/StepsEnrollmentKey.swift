import Foundation
import Security

// Dormant native enrollment prerequisite, not a WebKit message handler.
// Callers must independently verify the native account and obtain native
// confirmation. Never infer owner from a page-supplied accountScope.
// Invoke on a dedicated native serial queue, never the WebKit/UI thread.
final class StepsEnrollmentKey {
    private static let keyLock = NSLock()
    enum Failure: Error { case keyUnavailable, alreadyExists, randomUnavailable }
    private let origin: String
    private let tag: Data
    private var query: [String: Any] {
        [kSecClass as String: kSecClassKey,
         kSecAttrApplicationTag as String: tag,
         kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
         kSecAttrKeyClass as String: kSecAttrKeyClassPrivate]
    }

    init(pinnedOrigin: String, verifiedOwner: String) throws {
        try StepsClaimCodec.requireOrigin(pinnedOrigin)
        guard !verifiedOwner.isEmpty, verifiedOwner.utf8.count <= 255, !verifiedOwner.contains("\n") else { throw Failure.keyUnavailable }
        origin = pinnedOrigin
        tag = Data(("doctorcoach.steps.enrollment.v1." + StepsClaimCodec.sha256(origin + "\n" + verifiedOwner)).utf8)
    }
    private func load() throws -> SecKey? {
        var lookup = query
        lookup[kSecReturnRef as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let result, CFGetTypeID(result) == SecKeyGetTypeID() else {
            throw Failure.keyUnavailable
        }
        let key = result as! SecKey
        guard let attributes = SecKeyCopyAttributes(key) as? [String: Any],
              attributes[kSecAttrTokenID as String] as? String == kSecAttrTokenIDSecureEnclave as String else {
            throw Failure.keyUnavailable
        }
        return key
    }

    // A Secure Enclave key is nonexportable and device-only. No silent software
    // fallback or key rotation; unsupported devices stay with foreground sync.
    func create(confirmed: Bool) throws -> [String: String] {
        Self.keyLock.lock(); defer { Self.keyLock.unlock() }
        guard confirmed else { throw Failure.keyUnavailable }
        guard try load() == nil else { throw Failure.alreadyExists }
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
                                                           [.privateKeyUsage, .userPresence], nil) else { throw Failure.keyUnavailable }
        let attributes: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256,
            kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
            kSecPrivateKeyAttrs as String: [
                kSecAttrIsPermanent as String: true,
                kSecAttrApplicationTag as String: tag,
                kSecAttrAccessControl as String: access
            ]
        ]
        guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, nil) else { throw Failure.keyUnavailable }
        do { return try publicPin(key) }
        catch { try? deleteLocked(); throw error }
    }
    func publicPin() throws -> [String: String] {
        Self.keyLock.lock(); defer { Self.keyLock.unlock() }
        guard let key = try load() else { throw Failure.keyUnavailable }
        return try publicPin(key)
    }
    private func publicPin(_ key: SecKey) throws -> [String: String] {
        guard let pub = SecKeyCopyPublicKey(key), let raw = SecKeyCopyExternalRepresentation(pub, nil) as Data?,
              raw.count == 65, raw.first == 4 else { throw Failure.keyUnavailable }
        func b64(_ value: Data) -> String {
            value.base64EncodedString().replacingOccurrences(of: "+", with: "-")
                .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        }
        return ["kty": "EC", "crv": "P-256", "x": b64(raw.subdata(in: 1..<33)), "y": b64(raw.subdata(in: 33..<65))]
    }
    struct PendingClaim: CustomStringConvertible, CustomDebugStringConvertible {
        let token: String  // Native memory only. Do not log or deliver to JS.
        let body: [String: Any]
        var description: String { "Native steps claim (redacted)" }
        var debugDescription: String { description }
    }

    // No generic signing method. User-presence-protected key signs only the
    // fixed steps issuance protocol. The future native caller must independently
    // validate its session, present the explicit consent, and keep token private.
    func prepareIssue(confirmed: Bool, sessionHash: String, connection: String, generation: String,
                      version: Int, now: Int64) throws -> PendingClaim {
        Self.keyLock.lock(); defer { Self.keyLock.unlock() }
        guard confirmed, let key = try load(), now >= 0, now < 9007199254710991 else { throw Failure.keyUnavailable }
        var random = Data(count: 32)
        let status = random.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }
        guard status == errSecSuccess else { throw Failure.randomUnavailable }
        let token = "dcsteps_" + StepsClaimCodec.hex(random)
        random.resetBytes(in: 0..<32)
        let hash = StepsClaimCodec.sha256(token), deadline = now + 30000
        let bytes = try StepsClaimCodec.bytes(origin: origin, sessionHash: sessionHash, connection: connection,
                                              generation: generation, version: version, tokenHash: hash, deadline: deadline, now: now)
        guard let der = SecKeyCreateSignature(key, .ecdsaSignatureMessageX962SHA256, bytes as CFData, nil) as Data?
        else { throw Failure.keyUnavailable }
        let signature = StepsClaimCodec.hex(try StepsClaimCodec.p1363(der))
        return PendingClaim(token: token, body: [
            "connectionId": connection, "generation": generation, "version": version, "platform": StepsClaimCodec.platform,
            "tokenHash": hash, "deadline": deadline, "signature": signature,
            "consent": true, "consentRevision": StepsClaimCodec.consent
        ])
    }
    // Local deletion is not remote revocation. The server pin and outstanding
    // grant must be revoked separately before the lifecycle is considered safe.
    func delete() throws {
        Self.keyLock.lock(); defer { Self.keyLock.unlock() }
        try deleteLocked()
    }
    private func deleteLocked() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure.keyUnavailable }
    }
}
