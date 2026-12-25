import Foundation
import CryptoKit

// Native-only protocol, independently tested by Swift/WebCrypto interop.
enum StepsClaimCodec {
    static let platform = "healthkit"
    static let consent = "steps-background-v1"
    enum Invalid: Error { case claim }

    static func hex(_ data: Data) -> String {
        data.map { String(format: "%02x", $0) }.joined()
    }
    static func sha256(_ value: String) -> String {
        hex(Data(SHA256.hash(data: Data(value.utf8))))
    }
    private static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }
    static func requireOrigin(_ origin: String) throws {
        guard matches(origin, #"\Ahttps://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::[1-9][0-9]{0,4})?\z"#),
              let url = URLComponents(string: origin), url.host != nil,
              url.port == nil || (url.port! != 443 && url.port! <= 65535) else { throw Invalid.claim }
    }
    static func bytes(origin: String, sessionHash: String, connection: String, generation: String,
                      version: Int, tokenHash: String, deadline: Int64, now: Int64) throws -> Data {
        try requireOrigin(origin)
        let uuid = #"\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z"#
        let hash = #"\A[0-9a-f]{64}\z"#
        guard matches(sessionHash, hash), matches(tokenHash, hash),
              matches(connection, uuid), matches(generation, uuid),
              (1...2147483646).contains(version), now >= 0,
              deadline <= 9007199254740991, deadline > now, deadline - now <= 60000 else { throw Invalid.claim }
        // All dynamic strings are validated canonical ASCII. No escaping differences.
        let canonical = "[\"doctorcoach/native-steps/issue/v1\",\"\(origin)\",\"\(sessionHash)\",\"\(consent)\",\"\(platform)\",\"\(connection)\",\"\(generation)\",\(version),\"\(tokenHash)\",\(deadline)]"
        return Data(canonical.utf8)
    }
    static func p1363(_ der: Data) throws -> Data {
        try P256.Signing.ECDSASignature(derRepresentation: der).rawRepresentation
    }
}
