import Foundation

// Executable against the exact Swift URLSession HTTP implementation. No WebKit,
// device, health store or real session involved; the CA is installed only in CI.
@main struct StepsContextHTTPTest {
    static let cookie = String(repeating: "11111111-1111-4111-8111-111111111111", count: 2)
    static let other = String(repeating: "22222222-2222-4222-8222-222222222222", count: 2)
    enum Failure: Error { case assertion(String) }
    static func require(_ condition: Bool, _ scenario: String) throws {
        if !condition { throw Failure.assertion(scenario) }
    }
    @MainActor static func denied(_ scenario: String, _ operation: () async throws -> Void) async throws {
        do { try await operation() }
        catch StepsContextPolicy.Failure.invalid { return }
        throw Failure.assertion(scenario + ": unexpectedly accepted")
    }
    @MainActor static func main() async throws {
        let env = ProcessInfo.processInfo.environment
        let manifest = try String(contentsOfFile: env["DC_STEPS_TLS_ORIGINS"]!, encoding: .utf8)
        let origins = Dictionary(uniqueKeysWithValues: manifest.split(separator: "\n").map { line -> (String,String) in
            let fields = line.split(separator: "=", maxSplits: 1)
            return (String(fields[0]), String(fields[1]))
        })
        let marker = env["DC_STEPS_TLS_CANCEL_MARKER"]!
        func http(_ name: String) throws -> StepsContextHTTP { try StepsContextHTTP(origin: origins[name]!) }
        func receipt(_ name: String, _ network: StepsContextHTTP, latest: String? = nil) async throws {
            let started = ProcessInfo.processInfo.systemUptime
            let ticket = try StepsContextPolicy.Ticket(origin: origins[name]!, cookie: cookie, monotonic: started, live: true)
            let bytes = try await network.fetch(cookie: cookie, cancellation: StepsContextCancellation())
            let result = try ticket.accept(cookie: latest ?? cookie, monotonic: ProcessInfo.processInfo.systemUptime, live: true, data: bytes)
            try require(result.ownerId == "synthetic-owner" && result.version == 1 && result.revision == 0, name)
        }
        for name in ["ok", "max_exact"] { try await receipt(name, http(name)) }
        for name in ["redirect_same", "redirect_cross", "unauthorized", "conflict", "wrong_type", "encoding",
                     "oversize_length", "oversize_chunked", "hostname_mismatch"] {
            let network = try http(name)
            try await denied(name) { _ = try await network.fetch(cookie: cookie, cancellation: StepsContextCancellation()) }
        }
        let reused = try http("set_cookie")
        try await denied("set_cookie") { _ = try await reused.fetch(cookie: cookie, cancellation: StepsContextCancellation()) }
        try await receipt("set_cookie", reused)
        for name in ["malformed", "bad_utf8", "trailing", "nul_trailing", "wrong_platform", "stale_cookie"] {
            let network = try http(name)
            try await denied(name) { try await receipt(name, network, latest: name == "stale_cookie" ? other : cookie) }
        }
        let early = StepsContextCancellation()
        early.cancel()
        let earlyNetwork = try http("cancel_early")
        try await denied("cancel_early") { _ = try await earlyNetwork.fetch(cookie: cookie, cancellation: early) }

        let active = StepsContextCancellation()
        let activeNetwork = try http("cancel_active")
        let task = Task { try await activeNetwork.fetch(cookie: cookie, cancellation: active) }
        defer { active.cancel(); task.cancel() }
        let waitUntil = ProcessInfo.processInfo.systemUptime + 8
        while !FileManager.default.fileExists(atPath: marker) {
            try require(ProcessInfo.processInfo.systemUptime < waitUntil, "cancel_active: server never received request")
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        let cancelledAt = ProcessInfo.processInfo.systemUptime
        active.cancel()
        try await denied("cancel_active") { _ = try await task.value }
        try require(ProcessInfo.processInfo.systemUptime - cancelledAt < 8, "cancel_active: did not interrupt pending TLS response")
        // Synthetic control protocol: no valid hardware signature, real
        // session, health data or remote endpoint. Fixture checks exact headers.
        func grantContext(_ name: String) throws -> StepsContextPolicy.Context {
            let started = ProcessInfo.processInfo.systemUptime
            let ticket = try StepsContextPolicy.Ticket(origin: origins[name]!, cookie: cookie, monotonic: started, live: true)
            let body = Data(#"{"ownerId":"synthetic-owner","platform":"healthkit","connectionId":"11111111-1111-4111-8111-111111111111","generation":"11111111-1111-4111-8111-111111111111","version":1,"revision":0,"consentRevision":"steps-background-v1"}"#.utf8)
            return try ticket.accept(cookie: cookie, monotonic: started, live: true, data: body)
        }
        func issue(_ name:String, contextName:String?=nil, latest:String?=nil, expired:Bool=false) async throws -> StepsGrantControl.Receipt {
            let now=Int64(Date().timeIntervalSince1970*1000)
            return try await http(name).issueGrant(cookie: latest ?? cookie, context: grantContext(contextName ?? name),
                tokenHash:String(repeating:"a",count:64), deadline:expired ? now-1 : now+30000,
                signature:String(repeating:"b",count:128), cancellation: StepsContextCancellation())
        }
        let grant=try await issue("grant_ok")
        try require(grant.version == 2 && grant.expiresAt > Int64(Date().timeIntervalSince1970*1000),"grant_ok")
        for name in ["grant_bad_receipt","grant_redirect","grant_set_cookie","grant_conflict"] {
            try await denied(name) { _ = try await issue(name) }
        }
        try await denied("grant_cookie_mismatch") { _ = try await issue("grant_cookie_mismatch", latest: other) }
        try await denied("grant_wrong_origin") { _ = try await issue("grant_wrong_origin", contextName: "ok") }
        try await denied("grant_expired") { _ = try await issue("grant_expired",expired:true) }
        let token="dcsteps_"+String(repeating:"c",count:64)
        try await http("release_ok").releaseGrant(token:token,cancellation:StepsContextCancellation())
        for name in ["release_bad_receipt","release_redirect","release_set_cookie","release_unauthorized"] {
            try await denied(name) { try await http(name).releaseGrant(token:token,cancellation:StepsContextCancellation()) }
        }
        try await denied("release_invalid_token") { try await http("release_invalid_token").releaseGrant(token:"invalid",cancellation:StepsContextCancellation()) }
        // Reuse the same client after a poisoned grant reply: release must
        // still contain only the scoped capability, not the original cookie.
        let sequence=try http("control_sequence")
        try await denied("control_sequence") {
            _ = try await sequence.issueGrant(cookie:cookie,context:grantContext("control_sequence"),
                tokenHash:String(repeating:"a",count:64),deadline:Int64(Date().timeIntervalSince1970*1000)+30000,
                signature:String(repeating:"b",count:128),cancellation:StepsContextCancellation())
        }
        try await sequence.releaseGrant(token:token,cancellation:StepsContextCancellation())
        print("Swift actual URLSession synthetic TLS grant/release cases passed")
        print("Swift actual URLSession synthetic TLS context cases passed")
    }
}
