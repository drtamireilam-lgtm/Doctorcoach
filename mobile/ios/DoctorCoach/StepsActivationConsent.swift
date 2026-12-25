import Foundation

// Distinct one-use foreground activation consent, not enrollment or a grant.
// Main actor confined by UI. Transport repeats live checks before issuance.
final class StepsActivationConsent {
    private let reviewed: StepsContextPolicy.Context
    private let started: TimeInterval
    private let root: StepsContextCancellation
    private var used=false
    init(context:StepsContextPolicy.Context,monotonic:TimeInterval,root:StepsContextCancellation) throws {
        guard monotonic.isFinite,monotonic>=0,!root.isCancelled else { throw StepsContextPolicy.Failure.invalid }
        reviewed=context; started=monotonic; self.root=root
    }
    func accept(_ fresh:StepsContextPolicy.Context,monotonic:TimeInterval,live:Bool,confirmed:Bool) throws -> StepsContextPolicy.Context {
        guard !used else { throw StepsContextPolicy.Failure.invalid }
        used=true
        guard confirmed,live,!root.isCancelled,monotonic.isFinite,monotonic>=started,monotonic-started<=90,
              reviewed.origin==fresh.origin,StepsEnrollmentReview.matches(reviewed,fresh) else { throw StepsContextPolicy.Failure.invalid }
        return fresh
    }
    func cancel(){ used=true; root.cancel() }
}
