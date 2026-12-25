import Foundation
import CoreFoundation

// Foreground context only. A receipt is neither enrollment nor authorization.
enum StepsContextPolicy {
    static let cookie = "__Host-dc_session"
    static let path = "/api/native-steps/context"
    static let maxBytes = 2048
    static let maxAge: TimeInterval = 20
    enum Failure: Error { case invalid }
    private static let uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
    private static func matches(_ text: String, _ expression: String) -> Bool {
        text.range(of: "\\A" + expression + "\\z", options: .regularExpression) != nil
    }
    // Exact proposed independent steps-LAB origin. This build/config fence
    // is not proof of provisioning or trust. Do not normalize aliases/ports.
    static func dedicatedLabOrigin(_ origin: String?) -> Bool {
        origin == "https://doctorcoach-steps-lab.dr-tamireilam.workers.dev"
    }
    // Additional installation fence: no app upgrade, shared default storage,
    // or inherited app-level HealthKit permission from the ordinary bundle.
    // This is not hardware attestation, account isolation or server authority.
    static func dedicatedLabInstallation(_ bundleIdentifier: String?) -> Bool {
        bundleIdentifier == "com.doctorcoach.mobile.stepslab"
    }
    static func trusted(_ origin: String, _ page: URL?) -> Bool {
        guard (try? StepsClaimCodec.requireOrigin(origin)) != nil,
              let pin = URL(string: origin), let page,
              page.scheme == "https", pin.host == page.host,
              (pin.port ?? 443) == (page.port ?? 443),
              page.user == nil, page.password == nil else { return false }
        return true
    }
    struct CookieCandidate {
        let name: String
        let domain: String
        let path: String
        let isSecure: Bool
        let isHTTPOnly: Bool
        let expiresDate: Date?
        let value: String
    }
    static func soleCookie(_ cookies: [CookieCandidate], origin: String, now: Date) throws -> String {
        try StepsClaimCodec.requireOrigin(origin)
        guard let host = URL(string: origin)?.host else { throw Failure.invalid }
        // Reject ambiguity among target-host cookies. A prefix and attributes
        // help enforce the browser's host-only boundary; do not read JS cookies.
        let candidates = cookies.filter { $0.name == cookie &&
            (host == $0.domain || host.hasSuffix("." + $0.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")))) }
        guard candidates.count == 1, let item = candidates.first,
              item.domain == host, item.path == "/", item.isSecure, item.isHTTPOnly,
              item.expiresDate.map({ $0 > now }) ?? true,
              matches(item.value, uuid + uuid) else { throw Failure.invalid }
        return item.value
    }
    struct Context: CustomStringConvertible, CustomDebugStringConvertible {
        let origin: String
        let ownerId: String
        let connectionId: String
        let generation: String
        let sessionHash: String
        let version: Int
        let revision: Int
        var description: String { "Steps context (redacted)" }
        var debugDescription: String { description }
        fileprivate init(origin: String, ownerId: String, connectionId: String, generation: String,
                         sessionHash: String, version: Int, revision: Int) {
            self.origin=origin; self.ownerId=ownerId; self.connectionId=connectionId; self.generation=generation
            self.sessionHash=sessionHash; self.version=version; self.revision=revision
        }
    }
    final class Ticket {
        private let origin: String
        private let sessionHash: String
        private let started: TimeInterval
        private var used = false
        init(origin: String, cookie: String, monotonic: TimeInterval, live: Bool) throws {
            try StepsClaimCodec.requireOrigin(origin)
            guard live, monotonic.isFinite, monotonic >= 0, matches(cookie, uuid + uuid) else { throw Failure.invalid }
            self.origin=origin; sessionHash = StepsClaimCodec.sha256(cookie); started = monotonic
        }
        // Main actor confined by the native transport. Always consume on attempt.
        func accept(cookie: String, monotonic: TimeInterval, live: Bool, data: Data) throws -> Context {
            guard !used else { throw Failure.invalid }
            used = true
            guard live, monotonic.isFinite, monotonic >= started, monotonic-started <= maxAge,
                  matches(cookie, uuid + uuid), StepsClaimCodec.sha256(cookie)==sessionHash,
                  !data.isEmpty, data.count <= maxBytes, !data.contains(0), String(data: data, encoding: .utf8) != nil,
                  let body = (try? JSONSerialization.jsonObject(with: data)) as? [String:Any],
                  Set(body.keys)==Set(["ownerId","platform","connectionId","generation","version","revision","consentRevision"]),
                  let owner = body["ownerId"] as? String, !owner.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  owner.utf8.count <= 255, !owner.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
                  body["platform"] as? String == StepsClaimCodec.platform,
                  body["consentRevision"] as? String == StepsClaimCodec.consent,
                  let connection = body["connectionId"] as? String, matches(connection, uuid),
                  let generation = body["generation"] as? String, matches(generation, uuid),
                  let version = Self.integer(body["version"]), (1...2147483646).contains(version),
                  let revision = Self.integer(body["revision"]), (0...2147483646).contains(revision)
            else { throw Failure.invalid }
            return Context(origin: origin, ownerId: owner, connectionId: connection, generation: generation,
                           sessionHash: sessionHash, version: version, revision: revision)
        }
        private static func integer(_ input: Any?) -> Int? {
            guard let value = input as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID(),
                  value.doubleValue.isFinite, value.doubleValue.rounded(.towardZero) == value.doubleValue,
                  value.doubleValue >= 0, value.doubleValue <= 2147483646 else { return nil }
            return value.intValue
        }
    }
}
