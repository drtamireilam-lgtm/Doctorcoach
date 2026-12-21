import Foundation
import WebKit
import UIKit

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
    func resolve(web: WKWebView, cancellation: StepsContextCancellation,
                 currentEpoch: () -> Bool) async throws -> StepsContextPolicy.Context {
        try await withTaskCancellationHandler {
            try await resolveCurrent(web: web, cancellation: cancellation, currentEpoch: currentEpoch)
        } onCancel: { cancellation.cancel() }
    }
    private func resolveCurrent(web: WKWebView, cancellation: StepsContextCancellation,
                                currentEpoch: () -> Bool) async throws -> StepsContextPolicy.Context {
        let http = try StepsContextHTTP(origin: origin)
        // If the app resigns active and returns during the request, the ticket
        // remains invalid. The notification callback runs on the main queue.
        let observer = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification,
                                                              object: nil, queue: .main) { _ in cancellation.cancel() }
        let store = web.configuration.websiteDataStore.httpCookieStore
        let cookieObserver = CookieObserver(cancellation)
        store.add(cookieObserver)
        defer {
            store.remove(cookieObserver)
            NotificationCenter.default.removeObserver(observer)
            cancellation.cancel()
        }
        func live() -> Bool {
            !cancellation.isCancelled && !Task.isCancelled && UIApplication.shared.applicationState == .active &&
                currentEpoch() && StepsContextPolicy.trusted(origin, web.url)
        }
        func readCookie() async throws -> String { try await currentCookie(web:web) }
        guard live() else { throw StepsContextPolicy.Failure.invalid }
        let captured = try await readCookie()
        let ticket = try StepsContextPolicy.Ticket(origin: origin, cookie: captured,
                                                   monotonic: ProcessInfo.processInfo.systemUptime, live: live())
        let data = try await http.fetch(cookie: captured, cancellation: cancellation)
        guard live() else { throw StepsContextPolicy.Failure.invalid }
        let latest = try await readCookie()
        return try ticket.accept(cookie: latest, monotonic: ProcessInfo.processInfo.systemUptime, live: live(), data: data)
    }
    // Native-only; callers must verify the exact scope/cancellation before
    // and after this asynchronous HttpOnly cookie read. Never expose to JS.
    func currentCookie(web: WKWebView) async throws -> String {
        let cookies = await web.configuration.websiteDataStore.httpCookieStore.allCookies()
        let candidates = cookies.map { StepsContextPolicy.CookieCandidate(name:$0.name, domain:$0.domain,
            path:$0.path, isSecure:$0.isSecure, isHTTPOnly:$0.isHTTPOnly, expiresDate:$0.expiresDate, value:$0.value) }
        return try StepsContextPolicy.soleCookie(candidates, origin: origin, now: Date())
    }
    // WebKit signals cookie store changes, not which cookie changed. Fail
    // closed for any change while resolving. The final exact-cookie reread
    // is still mandatory; observer delivery timing is not an atomic guarantee.
    private final class CookieObserver: NSObject, WKHTTPCookieStoreObserver {
        let cancellation: StepsContextCancellation
        init(_ cancellation: StepsContextCancellation) { self.cancellation = cancellation }
        func cookiesDidChange(in cookieStore: WKHTTPCookieStore) { cancellation.cancel() }
    }

}
