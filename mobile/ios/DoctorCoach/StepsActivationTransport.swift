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
    static var backgroundEnabled: Bool {
        enabled &&
        Bundle.main.object(forInfoDictionaryKey:"DoctorCoachStepsBackgroundActivation") as? String == "YES"
    }
    struct BackgroundHandoff {
        let owner:StepsGrantVault.ExecutionOwner
        let identity:StepsExecutionIdentity
    }
    private let keyQueue = DispatchQueue(label:"doctorcoach.steps.activate.key",qos:.userInitiated)

    func activate(web: WKWebView, reader: StepsReader, reviewed: StepsContextPolicy.Context,
                  confirmed: Bool, root: StepsContextCancellation,
                  currentEpoch: () -> Bool) async throws {
        _ = try await transaction(web:web,reader:reader,reviewed:reviewed,confirmed:confirmed,
                                  root:root,review:nil,currentEpoch:currentEpoch)
    }

    // Gated handoff for the distinct trusted native consent UI: the distinct
    // review is created BEFORE its dialog using systemUptime milliseconds.
    // Caller owns the review and root, cancels both on refusal/scope loss,
    // and independently establishes OS execution lifetime. No scheduler here.
    func activateBackground(web: WKWebView, reader: StepsReader, reviewed: StepsContextPolicy.Context,
                            review: StepsGrantVault.BackgroundReview, confirmed: Bool, root: StepsContextCancellation,
                            currentEpoch: () -> Bool) async throws -> BackgroundHandoff {
        guard let handoff=try await transaction(web:web,reader:reader,reviewed:reviewed,confirmed:confirmed,
                                             root:root,review:review,currentEpoch:currentEpoch) else {
            throw StepsContextPolicy.Failure.invalid
        }
        return handoff
    }

    private func transaction(web: WKWebView, reader: StepsReader, reviewed: StepsContextPolicy.Context,
                             confirmed: Bool, root: StepsContextCancellation, review: StepsGrantVault.BackgroundReview?,
                             currentEpoch: () -> Bool) async throws -> BackgroundHandoff? {
        guard Self.enabled, confirmed,
              let origin=Bundle.main.object(forInfoDictionaryKey:"DoctorCoachOrigin") as? String,
              origin==reviewed.origin, review == nil || (Self.backgroundEnabled && review?.isCancelled == false) else { throw StepsContextPolicy.Failure.invalid }
        let resolver=try StepsContextTransport(), http=try StepsContextHTTP(origin:origin)
        let vault=StepsProtectedGrantStorage.shared
        let sequence=StepsContextCancellation.Sequence(root:root)
        // A duplicate/retired root must not cancel the original transaction.
        guard sequence.isActive else { throw StepsContextPolicy.Failure.invalid }
        // Observe the gaps between HTTP requests as well as the requests.
        let store=web.configuration.websiteDataStore.httpCookieStore
        let cookieObserver=CookieObserver(root)
        store.add(cookieObserver)
        let lifecycle=NotificationCenter.default.addObserver(forName:UIApplication.willResignActiveNotification,
                object:nil,queue:.main) { _ in root.cancel() }
        var accepted=false
        var handoff:BackgroundHandoff?=nil
        defer {
            store.remove(cookieObserver)
            NotificationCenter.default.removeObserver(lifecycle)
            if !accepted { root.cancel() }
        }
        func live() -> Bool {
            sequence.isActive && !root.isCancelled && !Task.isCancelled &&
            UIApplication.shared.applicationState == .active &&
            (review == nil || review?.isCancelled == false) &&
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
            if review != nil && !UIApplication.shared.isProtectedDataAvailable { throw StepsContextPolicy.Failure.invalid }
            guard try await reader.hasReadableSteps() else { throw StepsContextPolicy.Failure.invalid }
            try requireLive()
            if review != nil && !UIApplication.shared.isProtectedDataAvailable { throw StepsContextPolicy.Failure.invalid }
        }
        do {
            try await withTaskCancellationHandler {
                try await requireReadable()
                let first=try await resolve()
                guard Self.matches(reviewed,first,delta:0) else { throw StepsContextPolicy.Failure.invalid }
                try requireLive()
                // Persist exact journal before hardware signing/dispatch.
                let issue:StepsGrantVault.Issue
                if let review {
                    issue=try vault.beginBackgroundIssue(review,current:first,wall:Self.now(),mono:StepsContextHTTP.snapshotMono(),
                                                         live:live(),confirmed:confirmed,
                                                         onConsentCancelled:{ [weak root] in root?.cancel() })
                } else {
                    issue=try vault.beginIssue(context:first,now:Self.now(),confirmed:confirmed)
                }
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
                if review != nil {
                    try await requireReadable()
                    let ownerContext=try await resolve()
                    let ownerCookie=try await resolver.currentCookie(web:web)
                    try requireLive()
                    guard Self.matches(final,ownerContext,delta:0),
                          StepsClaimCodec.sha256(ownerCookie)==ownerContext.sessionHash else { throw StepsContextPolicy.Failure.invalid }
                    guard let claimed=try vault.claimExecutionOwner(issue,wall:Self.now(),mono:StepsContextHTTP.snapshotMono()) else {
                        throw StepsContextPolicy.Failure.invalid
                    }
                    let handoffCookie=try await resolver.currentCookie(web:web)
                    try requireLive()
                    guard StepsClaimCodec.sha256(handoffCookie)==ownerContext.sessionHash, vault.executionOwnerCurrent(claimed) else {
                        throw StepsContextPolicy.Failure.invalid
                    }
                    // Observe the exact store before the issuance observer is
                    // removed, and re-read it once more for native handoff.
                    let identity=try StepsExecutionIdentity(vault:vault,owner:claimed,store:store,origin:origin)
                    guard await identity.current() else {throw StepsContextPolicy.Failure.invalid}
                    try requireLive()
                    handoff=BackgroundHandoff(owner:claimed,identity:identity)
                }
                accepted=true
            } onCancel: { root.cancel() }
        } catch { throw StepsContextPolicy.Failure.invalid }
        return handoff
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
