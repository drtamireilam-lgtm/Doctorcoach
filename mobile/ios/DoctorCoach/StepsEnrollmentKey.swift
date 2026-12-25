import Foundation
import Security

// Dormant native enrollment prerequisite, not a WebKit message handler.
// Callers must independently verify the native account and obtain native
// confirmation. Never infer owner from a page-supplied accountScope.
// Invoke on a dedicated native serial queue, never the WebKit/UI thread.
final class StepsEnrollmentKey {
    private static let keyLock = NSLock()
    enum Failure: Error { case keyUnavailable, alreadyExists }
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
    // Hardware signs only the exact pre-persisted vault capability. No raw
    // secret, alternate nonce, generic signing surface or network dispatch.
    // Run on a dedicated native queue after fresh context/consent verification.
    func prepareIssue(vault: StepsGrantVault, issue: StepsGrantVault.Issue,
                      current: StepsContextPolicy.Context, confirmed: Bool) throws -> StepsGrantVault.SignedClaim {
        Self.keyLock.lock(); defer { Self.keyLock.unlock() }
        do {
            guard confirmed, origin==current.origin,
                  tag==Data(("doctorcoach.steps.enrollment.v1."+StepsClaimCodec.sha256(origin+"\n"+current.ownerId)).utf8)
            else { throw Failure.keyUnavailable }
            let signing=try vault.prepareSigning(issue,current:current,now:Int64(Date().timeIntervalSince1970*1000),confirmed:confirmed)
            guard let key=try load(),
                  let der=SecKeyCreateSignature(key,.ecdsaSignatureMessageX962SHA256,signing.bytes as CFData,nil) as Data?
            else { throw Failure.keyUnavailable }
            return try vault.finishSigning(signing,signature:StepsClaimCodec.hex(try StepsClaimCodec.p1363(der)),
                                          now:Int64(Date().timeIntervalSince1970*1000))
        } catch { vault.invalidateIssue(issue); throw StepsContextPolicy.Failure.invalid }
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
