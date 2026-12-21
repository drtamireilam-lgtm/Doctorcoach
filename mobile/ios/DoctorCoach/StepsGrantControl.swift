import Foundation

// Native control codec, not a generic signer, consent UI or WebKit bridge.
// Caller must confirm explicit activation and independently recheck live
// native session/source before signing, sending or accepting any receipt.
enum StepsGrantControl {
    private static let maxTime: Int64 = 9007199254740991
    private static let maxLifetime: Int64 = 3600000
    private static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }
    static func claimBody(origin: String, cookie: String, context: StepsContextPolicy.Context,
                          tokenHash: String, deadline: Int64, signature: String, now: Int64) throws -> Data {
        let uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
        guard context.origin == origin, matches(cookie, "\\A"+uuid+uuid+"\\z"),
              StepsClaimCodec.sha256(cookie) == context.sessionHash,
              matches(signature, #"\A[0-9a-f]{128}\z"#) else { throw StepsContextPolicy.Failure.invalid }
        do {
            _ = try StepsClaimCodec.bytes(origin: origin, sessionHash: context.sessionHash,
                connection: context.connectionId, generation: context.generation,
                version: context.version, tokenHash: tokenHash, deadline: deadline, now: now)
        } catch { throw StepsContextPolicy.Failure.invalid }
        // All dynamic fields are canonical ASCII validated by the signed codec.
        // Neither the raw token nor user/account identifiers enter this body.
        return Data("""
        {"connectionId":"\(context.connectionId)","generation":"\(context.generation)","version":\(context.version),"platform":"\(StepsClaimCodec.platform)","tokenHash":"\(tokenHash)","deadline":\(deadline),"signature":"\(signature)","consent":true,"consentRevision":"\(StepsClaimCodec.consent)"}
        """.utf8)
    }
    struct Receipt {
        let expiresAt: Int64
        let version: Int
    }
    // Fixed compact two-field server reply. Reject coercion, duplicate keys,
    // extra fields, token echoes and ambiguous or noncanonical JSON.
    static func receipt(_ data: Data, signedVersion: Int, now: Int64) throws -> Receipt {
        guard data.count <= StepsContextPolicy.maxBytes, (1...2147483646).contains(signedVersion),
              (0...maxTime).contains(now), let text = String(data:data,encoding:.utf8),
              let regex = try? NSRegularExpression(pattern: #"\A\{"expiresAt":([1-9][0-9]{0,15}),"version":([1-9][0-9]{0,9})\}\z"#),
              let match = regex.firstMatch(in:text,range:NSRange(text.startIndex...,in:text)),
              let expiryRange = Range(match.range(at:1),in:text), let versionRange = Range(match.range(at:2),in:text),
              let expiry = Int64(text[expiryRange]), let version = Int64(text[versionRange]),
              expiry > now, expiry <= maxTime, expiry-now <= maxLifetime, version == Int64(signedVersion)+1
        else { throw StepsContextPolicy.Failure.invalid }
        return Receipt(expiresAt:expiry,version:Int(version))
    }
    static func releaseAuthorization(_ token: String) throws -> String {
        guard matches(token, #"\Adcsteps_[0-9a-f]{64}\z"#) else { throw StepsContextPolicy.Failure.invalid }
        return "Bearer " + token
    }
    static func acceptRelease(_ data: Data) throws {
        guard data == Data(#"{"revoked":true}"#.utf8) else { throw StepsContextPolicy.Failure.invalid }
    }
}
