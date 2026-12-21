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
    private static func wallMillis() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
    private func post(path: String, cookie: String?, bearer: String?, body: Data,
                      cancellation: StepsContextCancellation) async throws -> Data {
        guard (cookie != nil) != (bearer != nil), body.count <= StepsContextPolicy.maxBytes,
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
            let (bytes, response) = try await session.bytes(for: request)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == endpoint,
                  http.value(forHTTPHeaderField: "Set-Cookie") == nil,
                  http.value(forHTTPHeaderField: "Content-Encoding").map({ $0.lowercased() == "identity" }) ?? true,
                  http.mimeType?.lowercased() == "application/json",
                  http.expectedContentLength <= Int64(StepsContextPolicy.maxBytes) else { throw StepsContextPolicy.Failure.invalid }
            var data = Data()
            for try await byte in bytes {
                guard data.count < StepsContextPolicy.maxBytes else { throw StepsContextPolicy.Failure.invalid }
                data.append(byte)
            }
            guard !cancellation.isCancelled, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
            return data
        } catch {
            // Do not leak URLSession errors or response contents in logs/UI.
            throw StepsContextPolicy.Failure.invalid
        }
    }
}
