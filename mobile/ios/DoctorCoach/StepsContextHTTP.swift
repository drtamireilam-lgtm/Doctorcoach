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
    private let endpoint: URL
    init(origin: String) throws {
        try StepsClaimCodec.requireOrigin(origin)
        guard let url = URL(string: origin + StepsContextPolicy.path) else { throw StepsContextPolicy.Failure.invalid }
        endpoint = url
    }
    func fetch(cookie: String, cancellation: StepsContextCancellation) async throws -> Data {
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
        request.setValue(StepsContextPolicy.cookie + "=" + cookie, forHTTPHeaderField: "Cookie")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        request.httpBody = Data(#"{"platform":"healthkit"}"#.utf8)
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
