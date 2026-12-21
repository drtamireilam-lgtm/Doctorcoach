import Foundation
import WebKit
import UIKit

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

// Dormant native-only foreground transport; not callable from the page bridge.
// Caller supplies an exact native scope/epoch predicate invalidated on page
// navigation, logout/switch/disconnect. No automatic invocation or background role.
@MainActor final class StepsContextTransport {
    private let origin: String
    init() throws {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "DoctorCoachOrigin") as? String else {
            throw StepsContextPolicy.Failure.invalid
        }
        try StepsClaimCodec.requireOrigin(value)
        origin = value
    }
    func resolve(web: WKWebView, currentEpoch: () -> Bool) async throws -> StepsContextPolicy.Context {
        guard let endpoint = URL(string: origin + StepsContextPolicy.path) else { throw StepsContextPolicy.Failure.invalid }
        // If the app resigns active and returns during the request, the ticket
        // remains invalid. The notification callback runs on the main queue.
        let interrupted = Interruption()
        let observer = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification,
                                                              object: nil, queue: .main) { _ in interrupted.mark() }
        defer { NotificationCenter.default.removeObserver(observer) }
        func live() -> Bool {
            !interrupted.value && !Task.isCancelled && UIApplication.shared.applicationState == .active &&
                currentEpoch() && StepsContextPolicy.trusted(origin, web.url)
        }
        func readCookie() async throws -> String {
            let cookies = await web.configuration.websiteDataStore.httpCookieStore.allCookies()
            let candidates = cookies.map { StepsContextPolicy.CookieCandidate(name:$0.name, domain:$0.domain,
                path:$0.path, isSecure:$0.isSecure, isHTTPOnly:$0.isHTTPOnly, expiresDate:$0.expiresDate, value:$0.value) }
            return try StepsContextPolicy.soleCookie(candidates, origin: origin, now: Date())
        }
        guard live() else { throw StepsContextPolicy.Failure.invalid }
        let captured = try await readCookie()
        let ticket = try StepsContextPolicy.Ticket(origin: origin, cookie: captured,
                                                   monotonic: ProcessInfo.processInfo.systemUptime, live: live())
        let data = try await fetch(endpoint: endpoint, cookie: captured, interrupted: interrupted)
        guard live() else { throw StepsContextPolicy.Failure.invalid }
        let latest = try await readCookie()
        return try ticket.accept(cookie: latest, monotonic: ProcessInfo.processInfo.systemUptime, live: live(), data: data)
    }
    private final class Interruption: @unchecked Sendable {
        private let lock = NSLock()
        private var flag = false
        private var session: URLSession?
        func attach(_ active: URLSession) {
            lock.lock()
            if flag { lock.unlock(); active.invalidateAndCancel(); return }
            session = active; lock.unlock()
        }
        func detach() { lock.lock(); session = nil; lock.unlock() }
        func mark() {
            lock.lock(); flag = true; let active = session; session = nil; lock.unlock()
            active?.invalidateAndCancel()
        }
        var value: Bool { lock.lock(); defer { lock.unlock() }; return flag }
    }
    private func fetch(endpoint: URL, cookie: String, interrupted: Interruption) async throws -> Data {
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
        interrupted.attach(session)
        defer { interrupted.detach(); session.invalidateAndCancel() }
        guard !interrupted.value, !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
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
            return data
        } catch {
            // Do not leak URLSession errors or response contents in logs/UI.
            throw StepsContextPolicy.Failure.invalid
        }
    }
}
