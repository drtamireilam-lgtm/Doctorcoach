import Foundation
import UIKit
import WebKit

// Separate native foreground activation transaction. No bridge entry, upload,
// renewal or scheduler. The operator must independently enroll this device
// first. The gate-controlled native activation UI must keep the root alive and
// cancel it on account/page/permission/lifecycle changes and manual stop.
@MainActor final class StepsActivationTransport {
    static var enabled: Bool {
        StepsEnrollmentReviewUI.enabled &&
        Bundle.main.object(forInfoDictionaryKey:"DoctorCoachStepsActivation") as? String == "YES"
    }
    private let keyQueue = DispatchQueue(label:"doctorcoach.steps.activate.key",qos:.userInitiated)

    func activate(web: WKWebView, reader: StepsReader, reviewed: StepsContextPolicy.Context,
                  confirmed: Bool, root: StepsContextCancellation,
                  currentEpoch: () -> Bool) async throws {
        guard Self.enabled, confirmed,
              let origin=Bundle.main.object(forInfoDictionaryKey:"DoctorCoachOrigin") as? String,
              origin==reviewed.origin else { throw StepsContextPolicy.Failure.invalid }
        let resolver=try StepsContextTransport(), http=try StepsContextHTTP(origin:origin)
        let vault=StepsProtectedGrantStorage.shared
        let sequence=StepsContextCancellation.Sequence(root:root)
        // Observe the gaps between HTTP requests as well as the requests.
        let store=web.configuration.websiteDataStore.httpCookieStore
        let cookieObserver=CookieObserver(root)
        store.add(cookieObserver)
        let lifecycle=NotificationCenter.default.addObserver(forName:UIApplication.willResignActiveNotification,
                object:nil,queue:.main) { _ in root.cancel() }
        var accepted=false
        defer {
            store.remove(cookieObserver)
            NotificationCenter.default.removeObserver(lifecycle)
            if !accepted { root.cancel() }
        }
        func live() -> Bool {
            sequence.isActive && !root.isCancelled && !Task.isCancelled &&
            UIApplication.shared.applicationState == .active &&
            currentEpoch() && StepsContextPolicy.trusted(origin,web.url)
        }
        func requireLive() throws { guard live() else { throw StepsContextPolicy.Failure.invalid } }
        func resolve() async throws -> StepsContextPolicy.Context {
            try requireLive()
            let stage=try sequence.next()
            defer { sequence.finish(stage) }
            return try await resolver.resolve(web:web,cancellation:stage) { live() }
        }
        func requireReadable() async throws {
            try requireLive()
            // Apple does not disclose read denial. An absent aggregate is
            // ambiguous and blocks activation; no fabricated zero, no prompt.
            guard try await reader.hasReadableSteps() else { throw StepsContextPolicy.Failure.invalid }
            try requireLive()
        }
        do {
            try await withTaskCancellationHandler {
                try await requireReadable()
                let first=try await resolve()
                guard Self.matches(reviewed,first,delta:0) else { throw StepsContextPolicy.Failure.invalid }
                try requireLive()
                // Persist exact journal before hardware signing/dispatch.
                let issue=try vault.beginIssue(context:first,now:Self.now(),confirmed:confirmed)
                guard sequence.arm({ vault.invalidateIssue(issue) }) else { throw StepsContextPolicy.Failure.invalid }
                let signed=try await sign(vault:vault,issue:issue,context:first,root:root)
                try await requireReadable()
                let preflight=try await resolve()
                guard Self.matches(first,preflight,delta:0) else { throw StepsContextPolicy.Failure.invalid }
                // Native HttpOnly cookie is read again immediately prior to
                // dispatch and never returned to UI or persisted in the vault.
                let cookie=try await resolver.currentCookie(web:web)
                try requireLive()
                guard StepsClaimCodec.sha256(cookie)==preflight.sessionHash else { throw StepsContextPolicy.Failure.invalid }
                let stage=try sequence.next()
                let receipt: StepsGrantControl.Receipt
                do { defer { sequence.finish(stage) }
                    receipt=try await http.issueGrant(cookie:cookie,context:preflight,vault:vault,signed:signed,cancellation:stage)
                }
                try await requireReadable()
                let final=try await resolve()
                let latest=try await resolver.currentCookie(web:web)
                try requireLive()
                guard Self.matches(first,final,delta:1), StepsClaimCodec.sha256(latest)==final.sessionHash else {
                    throw StepsContextPolicy.Failure.invalid
                }
                try vault.commitIssue(issue,current:final,receipt:receipt,now:Self.now())
                let committedCookie=try await resolver.currentCookie(web:web)
                try requireLive()
                guard StepsClaimCodec.sha256(committedCookie)==final.sessionHash else { throw StepsContextPolicy.Failure.invalid }
                accepted=true
            } onCancel: { root.cancel() }
        } catch { throw StepsContextPolicy.Failure.invalid }
    }

    private static func matches(_ first:StepsContextPolicy.Context,_ fresh:StepsContextPolicy.Context,delta:Int) -> Bool {
        first.origin==fresh.origin && first.ownerId==fresh.ownerId && first.sessionHash==fresh.sessionHash &&
        first.connectionId==fresh.connectionId && first.generation==fresh.generation &&
        fresh.version==first.version+delta && fresh.revision==first.revision
    }
    private static func now() -> Int64 { Int64(Date().timeIntervalSince1970*1000) }
    private func sign(vault:StepsGrantVault,issue:StepsGrantVault.Issue,context:StepsContextPolicy.Context,
                      root:StepsContextCancellation) async throws -> StepsGrantVault.SignedClaim {
        try await withCheckedThrowingContinuation { continuation in
            keyQueue.async {
                do {
                    guard !root.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                    let key=try StepsEnrollmentKey(pinnedOrigin:context.origin,verifiedOwner:context.ownerId)
                    let signed=try key.prepareIssue(vault:vault,issue:issue,current:context,confirmed:true)
                    guard !root.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                    continuation.resume(returning:signed)
                } catch { continuation.resume(throwing:StepsContextPolicy.Failure.invalid) }
            }
        }
    }
    private final class CookieObserver:NSObject,WKHTTPCookieStoreObserver {
        let root:StepsContextCancellation
        init(_ root:StepsContextCancellation){self.root=root}
        func cookiesDidChange(in cookieStore:WKHTTPCookieStore){root.cancel()}
    }
}
