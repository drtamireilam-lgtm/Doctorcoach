import Foundation

// A default TLS trust evaluation, but no redirects or ambient authentication.
private final class StepsContextSessionDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
            completionHandler(.performDefaultHandling,nil)
        } else { completionHandler(.cancelAuthenticationChallenge,nil) }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
            completionHandler(.performDefaultHandling,nil)
        } else { completionHandler(.cancelAuthenticationChallenge,nil) }
    }
}

// Same network implementation used by the WebKit wrapper and the isolated
// TLS regression executable. No alternative trust evaluator or test bypass.
@MainActor final class StepsContextHTTP {
    private let origin: String
    init(origin: String) throws {
        try StepsClaimCodec.requireOrigin(origin)
        self.origin = origin
    }
    func fetch(cookie: String, cancellation: StepsContextCancellation) async throws -> Data {
        try await post(path: StepsContextPolicy.path, cookie: cookie, bearer: nil,
                       body: Data(#"{"platform":"healthkit"}"#.utf8), cancellation: cancellation)
    }
    // Dormant control transport. Caller must separately confirm activation and
    // fresh native page/session scope before signing and sending. The response
    // is not authorization to store or use the grant until a final live check.
    func issueGrant(cookie: String, context: StepsContextPolicy.Context, vault: StepsGrantVault,
                    signed: StepsGrantVault.SignedClaim, cancellation: StepsContextCancellation) async throws -> StepsGrantControl.Receipt {
        do {
            guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
            let dispatch=try vault.authorizeDispatch(signed,origin:origin,cookie:cookie,current:context,now:Self.wallMillis())
            let data = try await post(path: "/api/native-steps/grant", cookie: cookie, bearer: nil,
                                      body: dispatch.body, cancellation: cancellation)
            guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
            return try StepsGrantControl.issuedReceipt(data, signedVersion: dispatch.version, now: Self.wallMillis(), origin: origin, tokenHash: dispatch.tokenHash)
        } catch { vault.invalidateClaim(signed); throw error }
    }
    // A scoped capability can release itself, without an ambient session.
    // No response means revocation is unconfirmed, not success.
    @discardableResult func releaseGrant(_ release: StepsGrantVault.Release, cancellation: StepsContextCancellation) async throws -> StepsGrantControl.ReleaseReceipt {
        let token = try release.tokenFor(origin: origin)
        let bearer = try StepsGrantControl.releaseAuthorization(token)
        let data = try await post(path: "/api/native-steps/release", cookie: nil, bearer: bearer,
                                  body: Data("{}".utf8), cancellation: cancellation)
        return try StepsGrantControl.releasedReceipt(data, origin: origin, token: token)
    }
    enum RecoveryResult: Equatable { case noLocalJournal, confirmed }
    // Explicit native stop/reconciliation, no web session or account input.
    // A missing local journal is distinct from a remotely confirmed release.
    func recoverGrant(vault: StepsGrantVault, confirmed: Bool,
                      cancellation: StepsContextCancellation) async throws -> RecoveryResult {
        try await withTaskCancellationHandler {
            do {
                guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                guard let attempt=try vault.beginRecovery(origin:origin,confirmed:confirmed) else { return .noLocalJournal }
                defer { vault.abandonRecovery(attempt) }
                let receipt=try await releaseGrant(attempt.release,cancellation:cancellation)
                guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                try vault.finishRecovery(attempt,receipt:receipt)
                return .confirmed
            } catch {
                // Local vault validation/storage and remote failures all mean
                // recovery is unconfirmed. Do not leak storage-specific errors.
                throw StepsContextPolicy.Failure.invalid
            }
        } onCancel: { cancellation.cancel() }
    }
    // Dormant, exact-path snapshot transport. No cookie, caller JSON, arbitrary
    // target or scheduler. A fresh native execution/permission probe is
    // mandatory for every dispatch and network result (including retries).
    // Independent one-shot execution lease fences a suspended platform probe
    // and cancels the exact active socket on stop. No shell calls this.
    enum SnapshotResult: Equatable { case acknowledged, retryPending }
    typealias DispatchEligibility = @MainActor (_ current: () -> Bool, _ includesCounts: Bool) async throws -> Bool
    private func requireDispatchEligibility(vault: StepsGrantVault, scope: StepsGrantVault.Scope,
                                            pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt,
                                            execution: StepsContextCancellation.ExecutionLease,
                                            eligibility: DispatchEligibility) async throws {
        func current() -> Bool {
            guard !Task.isCancelled, !execution.isCancelled, !attempt.cancellation.isCancelled else { return false }
            return (try? vault.checkSnapshotDispatch(expected:scope,pipeline:pipeline,attempt:attempt,
                                                       wall:Self.wallMillis(),mono:Self.snapshotMono())) == true
        }
        // A suspending probe cannot authorize a different attempt/activation.
        guard current(), try await eligibility(current,!attempt.isStatus), current()
        else { throw StepsContextPolicy.Failure.invalid }
    }
    private enum SnapshotTransient: Error { case retryable }
    // Pure process monotonic clock, shared with the non-actor HealthKit reader.
    // Only this helper is nonisolated; transport state and dispatch remain MainActor.
    nonisolated static func snapshotMono() -> Int64 { Int64(ProcessInfo.processInfo.systemUptime * 1000) }
    func sendSnapshot(vault: StepsGrantVault, scope: StepsGrantVault.Scope,
                      pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt,
                      execution: StepsContextCancellation.ExecutionLease,
                      eligibility: DispatchEligibility) async throws -> SnapshotResult {
        // Acquire the one-use dispatch before installing any cancellation
        // handler. A duplicate or wrong-scope caller cannot cancel its owner.
        guard !attempt.isStatus, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
        let dispatch: StepsGrantVault.SnapshotDispatch
        do {
            dispatch=try vault.authorizeSnapshotDispatch(expected:scope,pipeline:pipeline,attempt:attempt,
                origin:origin,wall:Self.wallMillis(),mono:Self.snapshotMono())
        } catch { throw StepsContextPolicy.Failure.invalid }
        return try await withTaskCancellationHandler {
            var bound = false
            defer { if bound { execution.cancel() } }
            do {
                guard !Task.isCancelled, !attempt.cancellation.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                // Validate exact vault/attempt ownership before binding any
                // external lifecycle cancellation to it.
                guard execution.bind(attempt.cancellation) else { throw StepsContextPolicy.Failure.invalid }
                bound = true
                try await requireDispatchEligibility(vault:vault,scope:scope,pipeline:pipeline,attempt:attempt,execution:execution,eligibility:eligibility)
                let bearer=try dispatch.authorizationFor(origin:origin,wall:Self.wallMillis(),mono:Self.snapshotMono())
                guard !execution.isCancelled, try vault.checkSnapshotDispatch(expected:scope,pipeline:pipeline,attempt:attempt,wall:Self.wallMillis(),mono:Self.snapshotMono())
                else { throw StepsContextPolicy.Failure.invalid }
                let ack=try await post(path:"/api/native-steps/snapshot",cookie:nil,bearer:bearer,
                                       body:dispatch.body,cancellation:attempt.cancellation)
                guard !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                try await requireDispatchEligibility(vault:vault,scope:scope,pipeline:pipeline,attempt:attempt,execution:execution,eligibility:eligibility)
                try vault.acknowledgeSnapshot(expected:scope,pipeline:pipeline,attempt:attempt,response:ack,wall:Self.wallMillis(),mono:Self.snapshotMono())
                return .acknowledged
            } catch SnapshotTransient.retryable {
                do {
                    guard !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                    try await requireDispatchEligibility(vault:vault,scope:scope,pipeline:pipeline,attempt:attempt,execution:execution,eligibility:eligibility)
                    try vault.retrySnapshot(expected:scope,pipeline:pipeline,attempt:attempt,wall:Self.wallMillis(),mono:Self.snapshotMono())
                    return .retryPending
                } catch {
                    vault.failSnapshotAttempt(expected:scope,pipeline:pipeline,attempt:attempt)
                    throw StepsContextPolicy.Failure.invalid
                }
            } catch {
                vault.failSnapshotAttempt(expected:scope,pipeline:pipeline,attempt:attempt)
                throw StepsContextPolicy.Failure.invalid
            }
        } onCancel: { attempt.cancellation.cancel() }
    }
    // Terminal, one-use status report: no rebase, retry, page cookie or caller
    // JSON. Exact ACK confirms remote status and revocation, not journal cleanup.
    func sendStatus(vault: StepsGrantVault, scope: StepsGrantVault.Scope,
                    pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt,
                    execution: StepsContextCancellation.ExecutionLease,
                    eligibility: DispatchEligibility) async throws {
        guard pipeline.ownsStatus(attempt), !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
        let dispatch: StepsGrantVault.SnapshotDispatch
        do {
            dispatch=try vault.authorizeSnapshotDispatch(expected:scope,pipeline:pipeline,attempt:attempt,
                origin:origin,wall:Self.wallMillis(),mono:Self.snapshotMono())
        } catch { throw StepsContextPolicy.Failure.invalid }
        // Only the caller that acquired this dispatch may retire it.
        defer { vault.failSnapshotAttempt(expected:scope,pipeline:pipeline,attempt:attempt) }
        try await withTaskCancellationHandler {
            var bound = false
            defer { if bound { execution.cancel() } }
            do {
                guard !Task.isCancelled, !attempt.cancellation.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                // Validate exact vault/attempt ownership before binding any
                // external lifecycle cancellation to it.
                guard execution.bind(attempt.cancellation) else { throw StepsContextPolicy.Failure.invalid }
                bound = true
                try await requireDispatchEligibility(vault:vault,scope:scope,pipeline:pipeline,attempt:attempt,execution:execution,eligibility:eligibility)
                let bearer=try dispatch.authorizationFor(origin:origin,wall:Self.wallMillis(),mono:Self.snapshotMono())
                guard !execution.isCancelled, try vault.checkSnapshotDispatch(expected:scope,pipeline:pipeline,attempt:attempt,wall:Self.wallMillis(),mono:Self.snapshotMono())
                else { throw StepsContextPolicy.Failure.invalid }
                let ack=try await post(path:"/api/native-steps/status",cookie:nil,bearer:bearer,
                                       body:dispatch.body,cancellation:attempt.cancellation)
                guard !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                try await requireDispatchEligibility(vault:vault,scope:scope,pipeline:pipeline,attempt:attempt,execution:execution,eligibility:eligibility)
                try vault.acknowledgeSnapshot(expected:scope,pipeline:pipeline,attempt:attempt,response:ack,wall:Self.wallMillis(),mono:Self.snapshotMono())
            } catch { throw StepsContextPolicy.Failure.invalid }
        } onCancel: { attempt.cancellation.cancel() }
    }
    private static func transientNetwork(_ error: Error) -> Bool {
        guard let urlError=error as? URLError else { return false }
        return [.timedOut,.cannotFindHost,.cannotConnectToHost,.networkConnectionLost,
                .dnsLookupFailed,.notConnectedToInternet].contains(urlError.code)
    }
    private static func wallMillis() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
    private func post(path: String, cookie: String?, bearer: String?, body: Data,
                      cancellation: StepsContextCancellation) async throws -> Data {
        let snapshot = path == "/api/native-steps/snapshot"
        let status = path == "/api/native-steps/status"
        guard (cookie != nil) != (bearer != nil), body.count <= (snapshot ? 32768 : StepsContextPolicy.maxBytes),
              !(snapshot || status) || (cookie == nil && bearer != nil),
              let endpoint = URL(string: origin + path) else { throw StepsContextPolicy.Failure.invalid }
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 15
        config.waitsForConnectivity = false
        let session = URLSession(configuration: config, delegate: StepsContextSessionDelegate(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let attached = cancellation.attach { session.invalidateAndCancel() }
        guard attached, !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false
        if let cookie { request.setValue(StepsContextPolicy.cookie + "=" + cookie, forHTTPHeaderField: "Cookie") }
        if let bearer { request.setValue(bearer, forHTTPHeaderField: "Authorization") }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        request.httpBody = body
        do {
            guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
            let (bytes, response) = try await session.bytes(for: request)
            guard let http = response as? HTTPURLResponse, http.url == endpoint,
                  http.value(forHTTPHeaderField: "Set-Cookie") == nil,
                  http.value(forHTTPHeaderField: "Content-Encoding").map({ $0.lowercased() == "identity" }) ?? true,
                  http.mimeType?.lowercased() == "application/json",
                  http.expectedContentLength <= Int64(StepsContextPolicy.maxBytes) else { throw StepsContextPolicy.Failure.invalid }
            let transient = snapshot && http.statusCode == 503 && http.value(forHTTPHeaderField:"Retry-After") == nil
            guard http.statusCode == 200 || transient else { throw StepsContextPolicy.Failure.invalid }
            var data = Data()
            for try await byte in bytes {
                guard data.count < StepsContextPolicy.maxBytes else { throw StepsContextPolicy.Failure.invalid }
                data.append(byte)
            }
            guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
            if transient { throw SnapshotTransient.retryable }
            return data
        } catch {
            if snapshot, !cancellation.isCancelled, !Task.isCancelled,
               error is SnapshotTransient || Self.transientNetwork(error) { throw SnapshotTransient.retryable }
            // Do not leak URLSession errors or response contents in logs/UI.
            throw StepsContextPolicy.Failure.invalid
        }
    }
}
