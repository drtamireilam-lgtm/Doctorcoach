import Foundation

// One-use, memory-only review, confined to the native main actor by its caller.
// This is local public-key preparation only, not enrollment or authorization.
final class StepsEnrollmentReview {
    private static let maxReview: TimeInterval = 120
    private let first: StepsContextPolicy.Context
    private let started: TimeInterval
    private var used = false
    init(context: StepsContextPolicy.Context, monotonic: TimeInterval, live: Bool) throws {
        guard live, monotonic.isFinite, monotonic >= 0 else { throw StepsContextPolicy.Failure.invalid }
        first=context; started=monotonic
    }
    func cancel() { used = true }
    func accept(_ fresh: StepsContextPolicy.Context, monotonic: TimeInterval,
                live: Bool, confirmed: Bool) throws -> StepsContextPolicy.Context {
        guard !used else { throw StepsContextPolicy.Failure.invalid }
        used = true
        guard confirmed, live, monotonic.isFinite, monotonic >= started, monotonic-started <= Self.maxReview,
              Self.matches(first,fresh) else { throw StepsContextPolicy.Failure.invalid }
        return fresh
    }
    static func matches(_ a: StepsContextPolicy.Context, _ b: StepsContextPolicy.Context) -> Bool {
        a.ownerId == b.ownerId && a.sessionHash == b.sessionHash &&
            a.connectionId == b.connectionId && a.generation == b.generation &&
            a.version == b.version && a.revision == b.revision
    }
    // Fingerprint of public coordinates only, not account or consent proof.
    static func fingerprint(x: String, y: String) throws -> String {
        func coordinate(_ value:String) -> Bool {
            value.range(of:#"\A[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]\z"#,options:.regularExpression) != nil
        }
        guard coordinate(x), coordinate(y) else { throw StepsContextPolicy.Failure.invalid }
        return StepsClaimCodec.sha256("doctorcoach/steps/pin/v1\n"+x+"\n"+y)
    }
    // Display only. This binds the public coordinates to the separately
    // verified context, without exporting that context or any credential.
    static func handoff(origin: String, context: StepsContextPolicy.Context, x: String, y: String) throws -> String {
        try StepsClaimCodec.requireOrigin(origin)
        let pin = try fingerprint(x:x,y:y)
        let binding = StepsClaimCodec.sha256(["doctorcoach/steps/handoff/v1",origin,StepsClaimCodec.platform,
            context.sessionHash,context.connectionId,context.generation,String(context.version),String(context.revision),pin,context.ownerId].joined(separator:"\n"))
        return ["DCSTEPS-PIN-1",x,y,binding].joined(separator:"\n")
    }
}
