import Foundation
import Security

// Single protected immutable release journal. Persist BEFORE issuance leaves the
// device; process restart is deliberately release-only, never upload authority.
// No bridge, network or scheduler. One singleton per protected slot.
final class StepsGrantVault {
    protocol Storage {
        func read() throws -> Data?
        func write(_ bytes: Data) throws
        func clear() throws
    }
    enum Failure: Error { case invalid }
    private static let format = "steps-release-journal-v2"
    private static let maxTime: Int64 = 9007199254740991
    private static let maxLifetime: Int64 = 3600000
    private let storage: Storage
    private let lock = NSRecursiveLock()
    private var pending: Activation?
    private var active: Activation?
    private var release: Release?
    private var recovery: Recovery?
    private var retry: StepsSnapshotRetry?
    private var executionOwner: ExecutionOwner?
    private var executionTask: ExecutionTask?
    private var receivedAt: Int64 = 0
    private var expiresAt: Int64 = 0
    private var lastReadAt: Int64 = 0

    init(storage: Storage) { self.storage = storage }

    struct Scope: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let digest: String
        fileprivate let originHash: String
        static func verified(origin: String, owner: String, sessionHash: String,
                             connection: String, generation: String) throws -> Scope {
            guard !owner.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, owner.utf8.count <= 255,
                  !owner.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else { throw Failure.invalid }
            _ = try StepsClaimCodec.bytes(origin: origin, sessionHash: sessionHash, connection: connection,
                                          generation: generation, version: 1, tokenHash: String(repeating: "0", count: 64),
                                          deadline: 1, now: 0)
            return Scope(digest: StepsClaimCodec.sha256(
                ["doctorcoach/steps-vault/v1", origin, owner, sessionHash, StepsClaimCodec.platform,
                 connection, generation, StepsClaimCodec.consent].joined(separator: "\n")),
                         originHash: StepsClaimCodec.sha256(origin))
        }
        var description: String { "Steps scope (redacted)" }
        var debugDescription: String { description }
    }
    fileprivate final class Activation: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let scope: Scope
        fileprivate let expectedVersion: Int
        let tokenHash: String // Only the digest enters the signed issue envelope.
        fileprivate let startedAt: Int64
        fileprivate init(scope: Scope, expectedVersion: Int, tokenHash: String, startedAt: Int64) {
            self.scope=scope; self.expectedVersion=expectedVersion; self.tokenHash=tokenHash; self.startedAt=startedAt
        }
        var description: String { "Steps activation (redacted)" }
        var debugDescription: String { description }
    }
    // Exact foreground issue state. The sole secret was persisted by begin;
    // neither the hardware signer nor the HTTP transport creates a second one.
    final class Issue: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let activation: Activation
        fileprivate let context: StepsContextPolicy.Context
        fileprivate var backgroundConsent: StepsContextCancellation? // nil for grant-only test
        fileprivate var signingStarted = false
        fileprivate var signingFinished = false
        fileprivate var dispatched = false
        fileprivate var lastAt: Int64
        fileprivate init(activation: Activation, context: StepsContextPolicy.Context, now: Int64) {
            self.activation=activation; self.context=context; self.lastAt=now
        }
        var description: String { "Steps issue (redacted)" }
        var debugDescription: String { description }
    }
    final class Signing: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let issue: Issue
        let bytes: Data
        fileprivate let deadline: Int64
        fileprivate init(issue: Issue, bytes: Data, deadline: Int64) {
            self.issue=issue; self.bytes=bytes; self.deadline=deadline
        }
        var description: String { "Steps signing (redacted)" }
        var debugDescription: String { description }
    }
    final class SignedClaim: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let signing: Signing
        fileprivate let signature: String
        fileprivate init(signing: Signing, signature: String) { self.signing=signing; self.signature=signature }
        var description: String { "Steps signed claim (redacted)" }
        var debugDescription: String { description }
    }
    struct Dispatch: CustomStringConvertible, CustomDebugStringConvertible {
        let body: Data
        let tokenHash: String
        let version: Int
        var description: String { "Steps dispatch (redacted)" }
        var debugDescription: String { description }
    }
    private static func scopeFor(_ c: StepsContextPolicy.Context) throws -> Scope {
        try Scope.verified(origin:c.origin,owner:c.ownerId,sessionHash:c.sessionHash,connection:c.connectionId,generation:c.generation)
    }
    private static func sameContext(_ initial: StepsContextPolicy.Context, _ current: StepsContextPolicy.Context, versionDelta: Int) -> Bool {
        initial.origin==current.origin && initial.ownerId==current.ownerId && initial.sessionHash==current.sessionHash &&
        initial.connectionId==current.connectionId && initial.generation==current.generation &&
        current.version==initial.version+versionDelta && current.revision==initial.revision
    }
    func beginIssue(context: StepsContextPolicy.Context, now: Int64, confirmed: Bool) throws -> Issue {
        lock.lock(); defer { lock.unlock() }
        return Issue(activation:try begin(scope:Self.scopeFor(context),signedVersion:context.version,now:now,confirmed:confirmed),
                     context:context,now:now)
    }
    // Separate native review for real background delivery. Grant-test consent
    // cannot be promoted. The future trusted UI owns the new explicit purpose,
    // fresh session resolution and cancellation. No shell calls this yet.
    final class BackgroundReview: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate weak var vault: StepsGrantVault?
        fileprivate let reviewed: StepsContextPolicy.Context
        fileprivate let startedMono: Int64
        fileprivate let consent=StepsContextCancellation()
        fileprivate var used=false
        fileprivate init(vault: StepsGrantVault,reviewed: StepsContextPolicy.Context,mono: Int64) {
            self.vault=vault; self.reviewed=reviewed; self.startedMono=mono
        }
        func cancel() { consent.cancel() }
        var isCancelled: Bool { consent.isCancelled }
        var description: String { "Steps background review (redacted)" }
        var debugDescription: String { description }
    }
    func reviewBackground(_ reviewed: StepsContextPolicy.Context,mono: Int64) throws -> BackgroundReview {
        guard mono>=0 else { throw Failure.invalid }
        return BackgroundReview(vault:self,reviewed:reviewed,mono:mono)
    }
    func beginBackgroundIssue(_ review: BackgroundReview,current: StepsContextPolicy.Context,
                              wall: Int64,mono: Int64,live: Bool,confirmed: Bool,
                              onConsentCancelled: (@Sendable () -> Void)? = nil) throws -> Issue {
        lock.lock(); defer { lock.unlock() }
        guard review.vault === self,!review.used else { throw Failure.invalid }
        review.used=true // Denial, mismatch or failure consumes the review.
        guard live,confirmed,!review.consent.isCancelled,mono>=review.startedMono,
              mono-review.startedMono<=90000,Self.sameContext(review.reviewed,current,versionDelta:0)
        else { throw Failure.invalid }
        let issue=try beginIssue(context:current,now:wall,confirmed:true)
        issue.backgroundConsent=review.consent
        let activation=issue.activation
        guard review.consent.attach({ [weak self] in
            // Cancel the exact network stage before waiting for vault storage.
            defer { self?.invalidate(activation) }
            onConsentCancelled?()
        }), !review.consent.isCancelled
        else { invalidate(activation); throw Failure.invalid }
        return issue
    }
    private func checkIssue(_ issue: Issue, now: Int64) throws {
        guard pending === issue.activation, issue.backgroundConsent?.isCancelled != true, now>=issue.lastAt, now-issue.activation.startedAt<=60000,
              let record=try readRecord(), record.matches(issue.activation) else { throw Failure.invalid }
        issue.lastAt=now
    }
    func prepareSigning(_ issue: Issue, current: StepsContextPolicy.Context, now: Int64, confirmed: Bool) throws -> Signing {
        lock.lock(); defer { lock.unlock() }
        do {
            try checkIssue(issue,now:now)
            guard confirmed, !issue.signingStarted, Self.sameContext(issue.context,current,versionDelta:0) else { throw Failure.invalid }
            let deadline=min(now+30000,issue.activation.startedAt+60000)
            let bytes=try StepsClaimCodec.bytes(origin:current.origin,sessionHash:current.sessionHash,connection:current.connectionId,
                generation:current.generation,version:current.version,tokenHash:issue.activation.tokenHash,deadline:deadline,now:now)
            let signing=Signing(issue:issue,bytes:bytes,deadline:deadline)
            issue.signingStarted=true
            return signing
        } catch { invalidatePending(issue); throw StepsContextPolicy.Failure.invalid }
    }
    // A user-presence prompt can outlive its original context. An invalidated
    // or expired ticket is never converted into dispatch authority.
    func finishSigning(_ signing: Signing, signature: String, now: Int64) throws -> SignedClaim {
        lock.lock(); defer { lock.unlock() }
        let issue=signing.issue
        do {
            try checkIssue(issue,now:now)
            guard issue.signingStarted, !issue.signingFinished, now<signing.deadline,
                  Self.matches(signature,#"\A[0-9a-f]{128}\z"#) else { throw Failure.invalid }
            let signed=SignedClaim(signing:signing,signature:signature)
            issue.signingFinished=true
            return signed
        } catch { invalidatePending(issue); throw StepsContextPolicy.Failure.invalid }
    }
    func authorizeDispatch(_ signed: SignedClaim, origin: String, cookie: String,
                           current: StepsContextPolicy.Context, now: Int64) throws -> Dispatch {
        lock.lock(); defer { lock.unlock() }
        let issue=signed.signing.issue
        do {
            try checkIssue(issue,now:now)
            guard issue.signingFinished, !issue.dispatched, Self.sameContext(issue.context,current,versionDelta:0),
                  now<signed.signing.deadline else { throw Failure.invalid }
            let body=try StepsGrantControl.claimBody(origin:origin,cookie:cookie,context:current,tokenHash:issue.activation.tokenHash,
                deadline:signed.signing.deadline,signature:signed.signature,now:now)
            issue.dispatched=true // No ambiguous issue replay; exact release instead.
            return Dispatch(body:body,tokenHash:issue.activation.tokenHash,version:current.version)
        } catch { invalidatePending(issue); throw StepsContextPolicy.Failure.invalid }
    }
    func commitIssue(_ issue: Issue, current: StepsContextPolicy.Context, receipt: StepsGrantControl.Receipt, now: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        do {
            try checkIssue(issue,now:now)
            guard issue.dispatched, Self.sameContext(issue.context,current,versionDelta:1) else { throw Failure.invalid }
            let pipeline=try StepsSnapshotRetry(revision:current.revision,issuedAt:now,expiry:receipt.expiresAt)
            try commit(issue.activation,current:Self.scopeFor(current),receipt:receipt,now:now)
            retry=pipeline
        } catch { invalidatePending(issue); throw StepsContextPolicy.Failure.invalid }
    }
    private func invalidatePending(_ issue: Issue) {
        if pending === issue.activation { invalidate(issue.activation) }
    }
    func invalidateClaim(_ signed: SignedClaim) {
        lock.lock(); defer { lock.unlock() }
        invalidatePending(signed.signing.issue)
    }
    func invalidateIssue(_ issue: Issue) { invalidate(issue.activation) }
    struct Grant: CustomStringConvertible, CustomDebugStringConvertible {
        let token: String // Native snapshot transport only.
        let expiresAt: Int64
        var description: String { "Steps grant (redacted)" }
        var debugDescription: String { description }
    }
    final class Release: CustomStringConvertible, CustomDebugStringConvertible {
        let token: String // Fixed native release transport only.
        fileprivate let originHash: String
        fileprivate let tokenHash: String
        fileprivate init(token: String, originHash: String) {
            self.token=token; self.originHash=originHash; self.tokenHash=StepsClaimCodec.sha256(token)
        }
        func tokenFor(origin: String) throws -> String {
            try StepsClaimCodec.requireOrigin(origin)
            guard originHash==StepsClaimCodec.sha256(origin) else { throw StepsContextPolicy.Failure.invalid }
            return token
        }
        var description: String { "Steps release (redacted)" }
        var debugDescription: String { description }
    }
    private struct Record {
        let originHash: String
        let scopeHash: String
        let secret: String
        func matches(_ ticket: Activation) -> Bool {
            originHash == ticket.scope.originHash && scopeHash == ticket.scope.digest &&
                StepsClaimCodec.sha256(secret) == ticket.tokenHash
        }
    }
    private static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }
    private static func hash(_ value: String) -> Bool { matches(value, #"\A[0-9a-f]{64}\z"#) }
    private static func token(_ value: String) -> Bool { matches(value, #"\Adcsteps_[0-9a-f]{64}\z"#) }
    private static func lifetime(_ start: Int64, _ end: Int64, _ now: Int64) -> Bool {
        start >= 0 && now >= start && end <= maxTime && end > now && end-start <= maxLifetime
    }
    private func readRecord() throws -> Record? {
        guard var data = try storage.read() else { return nil }
        defer { data.resetBytes(in: 0..<data.count) }
        guard data.count <= 256, let text=String(data:data,encoding:.utf8) else { throw Failure.invalid }
        let fields=text.components(separatedBy:"\n")
        guard fields.count==4, fields[0]==Self.format, Self.hash(fields[1]), Self.hash(fields[2]),
              Self.token(fields[3]) else { throw Failure.invalid }
        return Record(originHash:fields[1],scopeHash:fields[2],secret:fields[3])
    }
    // No overwrite, even on expiry or clock advance; release the prior record.
    private func begin(scope: Scope, signedVersion: Int, now: Int64, confirmed: Bool) throws -> Activation {
        lock.lock(); defer { lock.unlock() }
        guard confirmed, (1...2147483646).contains(signedVersion), now >= 0, now <= Self.maxTime-60000,
              pending == nil, active == nil, release == nil, try readRecord() == nil else { throw Failure.invalid }
        try storage.clear() // Only an empty slot may clear a pre-persistence orphan.
        var entropy=Data(count:32)
        defer { entropy.resetBytes(in:0..<entropy.count) }
        let status=entropy.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) in
            SecRandomCopyBytes(kSecRandomDefault,32,bytes.baseAddress!)
        }
        guard status == errSecSuccess else { throw Failure.invalid }
        let secret="dcsteps_"+StepsClaimCodec.hex(entropy)
        let ticket=Activation(scope:scope,expectedVersion:signedVersion+1,tokenHash:StepsClaimCodec.sha256(secret),startedAt:now)
        var data=Data([Self.format,scope.originHash,scope.digest,secret].joined(separator:"\n").utf8)
        defer { data.resetBytes(in:0..<data.count) }
        try storage.write(data)
        guard let stored=try readRecord(), stored.matches(ticket) else { throw Failure.invalid }
        // No dispatch ticket on write/read failure; readable partial records are
        // recovered as release-only rather than erased.
        pending=ticket
        return ticket
    }
    // Caller independently resolves fresh live consent, permission and scope.
    // The transport receipt is bound to the exact origin and capability digest.
    private func commit(_ ticket: Activation, current: Scope, receipt: StepsGrantControl.Receipt, now: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard pending === ticket else { throw Failure.invalid }
        pending=nil
        guard current.digest==ticket.scope.digest,
              receipt.matches(originHash:ticket.scope.originHash,tokenHash:ticket.tokenHash),
              receipt.version==ticket.expectedVersion, now>=ticket.startedAt, now-ticket.startedAt<=60000,
              Self.lifetime(now,receipt.expiresAt,now), let stored=try readRecord(), stored.matches(ticket)
        else { throw Failure.invalid }
        receivedAt=now; lastReadAt=now; expiresAt=receipt.expiresAt; active=ticket
    }
    func load(expected: Scope, now: Int64) throws -> Grant? {
        lock.lock(); defer { lock.unlock() }
        guard let active, expected.digest==active.scope.digest else { return nil }
        guard now>=lastReadAt, Self.lifetime(receivedAt,expiresAt,now) else { invalidateLocked(); return nil }
        do {
            guard let stored=try readRecord(), stored.matches(active) else { throw Failure.invalid }
            lastReadAt=now
            return Grant(token:stored.secret,expiresAt:expiresAt)
        } catch { invalidateLocked(); throw Failure.invalid }
    }
    // Dormant native-only retrieval: recheck the protected grant and exact
    // authenticated scope immediately before each read or dispatch.
    func snapshotRetry(expected: Scope, wall: Int64, mono: Int64) throws -> StepsSnapshotRetry? {
        lock.lock(); defer { lock.unlock() }
        guard let active else { return nil }
        guard expected.digest==active.scope.digest,
              try load(expected:expected,now:wall) != nil,
              let retry, retry.usable(wall:wall,mono:mono) else {
            invalidateLocked(); return nil
        }
        return retry
    }
    // Exactly one native execution owner for a committed issue. A page
    // scope, a stored release journal or a new account lookup cannot create
    // one. This identity fence is not OS execution or consent authority.
    final class ExecutionOwner: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let activation: Activation
        let scope: Scope
        let pipeline: StepsSnapshotRetry
        fileprivate let consent: StepsContextCancellation
        fileprivate let origin: String
        fileprivate let sessionHash: String
        fileprivate let claimMono: Int64
        fileprivate let claimBudgetMillis: Int64
        let retirement=StepsContextCancellation() // passive exact owner retirement notification
        fileprivate init(issue: Issue,pipeline: StepsSnapshotRetry,consent: StepsContextCancellation,mono: Int64,budget: Int64) {
            activation=issue.activation; scope=issue.activation.scope; self.pipeline=pipeline; self.consent=consent
            origin=issue.context.origin; sessionHash=issue.context.sessionHash
            claimMono=mono; claimBudgetMillis=budget
        }
        var description: String { "Steps execution owner (redacted)" }
        var debugDescription: String { description }
    }
    func claimExecutionOwner(_ issue: Issue,wall: Int64,mono: Int64) throws -> ExecutionOwner? {
        lock.lock(); defer { lock.unlock() }
        // Reject duplicate/late/foreign owners before storage or clocks.
        guard active === issue.activation, executionOwner == nil,
              let consent=issue.backgroundConsent,!consent.isCancelled,
              let pipeline=try snapshotRetry(expected:issue.activation.scope,wall:wall,mono:mono) else { return nil }
        guard !consent.isCancelled else { invalidate(issue.activation); return nil }
        let owner=ExecutionOwner(issue:issue,pipeline:pipeline,consent:consent,mono:mono,budget:expiresAt-wall)
        executionOwner=owner
        return owner
    }
    // Identity only; the actual read/dispatch checks journal and lifetime.
    func executionOwnerCurrent(_ owner: ExecutionOwner) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return executionOwner === owner && active === owner.activation && retry === owner.pipeline && !owner.consent.isCancelled
    }
    // Idle UI/OS owner deadline. No journal read or clock advancement, no
    // revival or authority to send. Retire only the exact owner if observed
    // expired or a clock regressed; an old callback cannot touch a successor.
    func executionOwnerRemainingMillis(_ owner: ExecutionOwner,wall: Int64,mono: Int64) -> Int64 {
        lock.lock(); defer { lock.unlock() }
        guard executionOwnerCurrent(owner) else {return 0}
        guard wall>=lastReadAt,wall<expiresAt,mono>=owner.claimMono,
              mono-owner.claimMono<owner.claimBudgetMillis else {
            invalidateLocked(); return 0
        }
        return min(expiresAt-wall,owner.claimBudgetMillis-(mono-owner.claimMono))
    }
    // Exact native cookie-store observation, NOT a web-supplied account
    // identifier. Missing, changed or ambiguous identity retires only the
    // current owner; no storage mutation or clock advance for a stale result.
    // A match is only current local evidence, never fresh server authorization.
    func observeExecutionSession(_ owner: ExecutionOwner,origin: String,sessionHash: String?) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard executionOwnerCurrent(owner) else {return false}
        guard owner.origin==origin,owner.sessionHash==sessionHash else {
            invalidateLocked(); return false
        }
        return true
    }
    // Only the trusted activation/consent owner stops an entire activation;
    // stale per-task callbacks must not use this to retire a successor.
    func stopExecutionOwner(_ owner: ExecutionOwner) {
        lock.lock(); defer { lock.unlock() }
        if executionOwnerCurrent(owner) { invalidateLocked() }
    }

    // One OS wake owns a single read/send or the pending retry. The
    // scheduler supplies a unique root and cancels it AND its Task on stop.
    final class ExecutionTask {
        fileprivate let owner: ExecutionOwner
        fileprivate let root: StepsContextCancellation
        let lease=StepsContextCancellation.ExecutionLease()
        fileprivate var workTaken=false, readIssued=false, sendTaken=false
        fileprivate init(_ owner: ExecutionOwner,_ root: StepsContextCancellation) {
            self.owner=owner; self.root=root
        }
    }
    enum ExecutionWork {
        case read(StepsSnapshotRetry.Read), send(StepsSnapshotRetry.Attempt), wait
    }
    func beginExecutionTask(_ owner: ExecutionOwner,root: StepsContextCancellation,wall: Int64,mono: Int64) throws -> ExecutionTask? {
        lock.lock(); defer { lock.unlock() }
        guard executionOwnerCurrent(owner), executionTask == nil else { return nil }
        let sequence=StepsContextCancellation.Sequence(root:root)
        guard sequence.isActive,
              try snapshotRetry(expected:owner.scope,wall:wall,mono:mono) === owner.pipeline,
              owner.pipeline.taskQuiescent() else { return nil }
        let task=ExecutionTask(owner,root)
        executionTask=task
        guard sequence.arm({ [weak self,weak task] in if let task { self?.stopExecutionTask(task) } }),
              executionTaskCurrent(task) else { stopExecutionTask(task); return nil }
        return task
    }
    func executionTaskCurrent(_ task: ExecutionTask) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return executionTask === task && !task.root.isCancelled && !task.lease.isCancelled && executionOwnerCurrent(task.owner)
    }
    func takeExecutionWork(_ task: ExecutionTask,zone: TimeZone,wall: Int64,mono: Int64) throws -> ExecutionWork {
        lock.lock(); defer { lock.unlock() }
        guard executionTaskCurrent(task), !task.workTaken else { throw Failure.invalid }
        task.workTaken=true
        let p=task.owner.pipeline
        do {
            guard try snapshotRetry(expected:task.owner.scope,wall:wall,mono:mono) === p else { throw Failure.invalid }
            if p.hasStagedSnapshot() {
                task.sendTaken=true
                if let attempt=p.beginAttempt(wall:wall,mono:mono) { return .send(attempt) }
                return .wait // retain exact bytes during backoff
            }
            task.readIssued=true
            return .read(try p.beginRead(zone:zone,wall:wall,mono:mono))
        } catch { stopExecutionTask(task); throw Failure.invalid }
    }
    func takeExecutionSend(_ task: ExecutionTask,wall: Int64,mono: Int64) throws -> StepsSnapshotRetry.Attempt {
        lock.lock(); defer { lock.unlock() }
        guard executionTaskCurrent(task), task.readIssued, !task.sendTaken else { throw Failure.invalid }
        task.sendTaken=true
        let p=task.owner.pipeline
        do {
            guard try snapshotRetry(expected:task.owner.scope,wall:wall,mono:mono) === p,
                  p.hasStagedSnapshot(), let attempt=p.beginAttempt(wall:wall,mono:mono) else { throw Failure.invalid }
            return attempt
        } catch { stopExecutionTask(task); throw Failure.invalid }
    }
    func finishExecutionTask(_ task: ExecutionTask) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard executionTask === task else { return false }
        // A successful send closes its lease; ACK or staged retry is safe.
        guard !task.root.isCancelled, executionOwnerCurrent(task.owner),task.owner.pipeline.taskQuiescent()
        else { invalidateLocked(); return false }
        executionTask=nil; task.lease.cancel()
        return true
    }
    func stopExecutionTask(_ task: ExecutionTask) {
        lock.lock(); defer { lock.unlock() }
        if executionTask === task { invalidateLocked() }
    }

    // Reject a stale pipeline identity before evaluating the active grant.
    // An obsolete read must not invalidate a replacement activation.
    func checkSnapshotRead(expected: Scope, pipeline: StepsSnapshotRetry, ticket: StepsSnapshotRetry.Read,
                           claim: Bool, wall: Int64, mono: Int64) throws -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard retry === pipeline, let active, expected.digest==active.scope.digest,
              pipeline.canCheckRead(ticket,claim:claim) else { return false }
        guard try snapshotRetry(expected:expected,wall:wall,mono:mono) === pipeline else { return false }
        return claim ? pipeline.claimRead(ticket,wall:wall,mono:mono) : pipeline.readLive(ticket,wall:wall,mono:mono)
    }
    // Stage the exact claimed read under the vault's authority after the
    // last OS suspension; a stale callback never touches protected storage.
    func completeSnapshotRead(expected: Scope, pipeline: StepsSnapshotRetry, ticket: StepsSnapshotRetry.Read,
                              counts: [Int?], wall: Int64, mono: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard try checkSnapshotRead(expected:expected,pipeline:pipeline,ticket:ticket,claim:false,wall:wall,mono:mono)
        else { throw Failure.invalid }
        defer { if pipeline.isClosed() { invalidateLocked() } }
        try pipeline.completeRead(ticket,counts:counts,wall:wall,mono:mono)
    }
    // Reserve terminal status under the exact live claimed read. A later
    // scheduler receives only the typed attempt, never an unfenced status.
    func prepareSnapshotStatus(expected: Scope, pipeline: StepsSnapshotRetry, ticket: StepsSnapshotRetry.Read,
                               status: StepsSnapshotRetry.Status, wall: Int64, mono: Int64) throws -> StepsSnapshotRetry.Attempt {
        lock.lock(); defer { lock.unlock() }
        guard try checkSnapshotRead(expected:expected,pipeline:pipeline,ticket:ticket,claim:false,wall:wall,mono:mono)
        else { throw Failure.invalid }
        defer { if pipeline.isClosed() { invalidateLocked() } }
        return try pipeline.beginStatus(ticket,status:status,wall:wall,mono:mono)
    }
    // Cancelled, timed-out or ineligible reads immediately become
    // release-only. Keep the immutable journal for explicit reconciliation.
    func failSnapshotRead(expected: Scope, pipeline: StepsSnapshotRetry, ticket: StepsSnapshotRetry.Read) {
        lock.lock(); defer { lock.unlock() }
        guard retry === pipeline, let active, expected.digest==active.scope.digest,
              pipeline.canCheckRead(ticket,claim:false) else { return }
        pipeline.readFailed(ticket)
        if pipeline.isClosed() { invalidateLocked() }
    }

    final class SnapshotDispatch: CustomStringConvertible, CustomDebugStringConvertible {
        private var token: String?
        private let originHash: String
        private let pipeline: StepsSnapshotRetry
        private let attempt: StepsSnapshotRetry.Attempt
        private let lock=NSLock()
        let body: Data
        fileprivate init(token:String,originHash:String,body:Data,
                         pipeline:StepsSnapshotRetry,attempt:StepsSnapshotRetry.Attempt) {
            self.token=token; self.originHash=originHash; self.body=body
            self.pipeline=pipeline; self.attempt=attempt
        }
        func authorizationFor(origin:String,wall:Int64,mono:Int64) throws -> String {
            lock.lock(); defer { lock.unlock() }
            try StepsClaimCodec.requireOrigin(origin)
            guard originHash==StepsClaimCodec.sha256(origin), let token else { throw Failure.invalid }
            guard pipeline.dispatchLive(attempt,wall:wall,mono:mono) else { self.token=nil; throw Failure.invalid }
            let header=try StepsGrantControl.releaseAuthorization(token) // same strict opaque bearer format
            self.token=nil // one use only; caller must dispatch immediately
            return header
        }
        var description: String { "Steps snapshot dispatch (redacted)" }
        var debugDescription: String { description }
    }
    // Future fixed native HTTPS transport only. No caller body, page cookie,
    // arbitrary host or revision rebase. Check authority before extracting bytes.
    func authorizeSnapshotDispatch(expected: Scope, pipeline: StepsSnapshotRetry,
                                   attempt: StepsSnapshotRetry.Attempt, origin: String,
                                   wall: Int64, mono: Int64) throws -> SnapshotDispatch {
        lock.lock(); defer { lock.unlock() }
        try StepsClaimCodec.requireOrigin(origin)
        guard expected.originHash==StepsClaimCodec.sha256(origin), retry === pipeline,
              let active, expected.digest==active.scope.digest, pipeline.canAuthorizeDispatch(attempt),
              try snapshotRetry(expected:expected,wall:wall,mono:mono) === pipeline,
              let grant=try load(expected:expected,now:wall) else { throw Failure.invalid }
        return SnapshotDispatch(token:grant.token,originHash:expected.originHash,body:try pipeline.bodyFor(attempt,wall:wall,mono:mono),pipeline:pipeline,attempt:attempt)
    }
    // Recheck the exact dispatched attempt and protected journal after each
    // network suspension. Obsolete attempts cannot touch a new activation.
    func checkSnapshotDispatch(expected: Scope, pipeline: StepsSnapshotRetry,
                               attempt: StepsSnapshotRetry.Attempt, wall: Int64, mono: Int64) throws -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard retry === pipeline, let active, expected.digest==active.scope.digest else { return false }
        guard pipeline.dispatchLive(attempt,wall:wall,mono:mono) else {
            if pipeline.isClosed() { invalidateLocked() }
            return false
        }
        return try snapshotRetry(expected:expected,wall:wall,mono:mono) === pipeline
    }
    func acknowledgeSnapshot(expected: Scope, pipeline: StepsSnapshotRetry,
                             attempt: StepsSnapshotRetry.Attempt, response: Data, wall: Int64, mono: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard try checkSnapshotDispatch(expected:expected,pipeline:pipeline,attempt:attempt,wall:wall,mono:mono)
        else { throw Failure.invalid }
        defer { if pipeline.isClosed() { invalidateLocked() } }
        try pipeline.acknowledge(attempt,response:response,wall:wall,mono:mono)
    }
    func retrySnapshot(expected: Scope, pipeline: StepsSnapshotRetry,
                       attempt: StepsSnapshotRetry.Attempt, wall: Int64, mono: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard try checkSnapshotDispatch(expected:expected,pipeline:pipeline,attempt:attempt,wall:wall,mono:mono)
        else { throw Failure.invalid }
        defer { if pipeline.isClosed() { invalidateLocked() } }
        try pipeline.retryableFailure(attempt,wall:wall,mono:mono)
        guard !pipeline.isClosed() else { throw Failure.invalid }
    }
    // Fatal/cancelled attempts immediately become release-only, without
    // waiting for a later snapshotRetry lookup or deleting the journal.
    func failSnapshotAttempt(expected: Scope, pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt) {
        lock.lock(); defer { lock.unlock() }
        guard retry === pipeline, let active, expected.digest==active.scope.digest else { return }
        pipeline.terminalFailure(attempt)
        if pipeline.isClosed() { invalidateLocked() }
    }

    // Terminal status leaves the exact journal for explicit release/reconciliation.
    // A stale callback may not retire a different activation.
    func retireStatus(_ pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt) {
        lock.lock(); defer { lock.unlock() }
        if retry === pipeline && pipeline.ownsStatus(attempt) { invalidateLocked() }
    }

    // Local invalidation does not delete the journal or imply remote revoke.
    func invalidate() {
        lock.lock(); defer { lock.unlock() }
        invalidateLocked()
    }
    private func invalidate(_ ticket: Activation) {
        lock.lock(); defer { lock.unlock() }
        if pending === ticket || active === ticket { invalidateLocked() }
    }
    private func invalidateLocked() {
        let task=executionTask; executionTask=nil
        let retired=executionOwner
        retry?.close(); retry=nil; executionOwner=nil; pending=nil; active=nil
        task?.lease.cancel()
        retired?.retirement.cancel() // observers enqueue; no OS work under vault lock
    }
    // Only trusted native lifecycle uses the configured build origin. Restart
    // has no active/pending memory and can only obtain exact release authority.
    func prepareRelease(origin: String) throws -> Release? {
        try StepsClaimCodec.requireOrigin(origin)
        lock.lock(); defer { lock.unlock() }
        guard pending==nil,active==nil,recovery==nil else { throw Failure.invalid }
        let originHash=StepsClaimCodec.sha256(origin)
        if let release {
            guard release.originHash==originHash else { throw Failure.invalid }
            return release
        }
        guard let stored=try readRecord() else { return nil }
        guard stored.originHash==originHash else { throw Failure.invalid }
        let ticket=Release(token:stored.secret,originHash:stored.originHash)
        release=ticket
        return ticket
    }
    // Timeout/cancel/503 retains the journal. Clear only on the exact affirmative
    // receipt; if cleanup fails, the same acknowledgement may retry cleanup.
    func confirmRelease(_ ticket: Release, receipt: StepsGrantControl.ReleaseReceipt) throws {
        lock.lock(); defer { lock.unlock() }
        guard recovery==nil else { throw Failure.invalid }
        try clearRelease(ticket,receipt:receipt)
    }
    private func clearRelease(_ ticket: Release, receipt: StepsGrantControl.ReleaseReceipt) throws {
        guard release === ticket, receipt.matches(originHash:ticket.originHash,tokenHash:ticket.tokenHash)
        else { throw Failure.invalid }
        try storage.clear()
        release=nil
    }

    // Explicit native recovery is exclusive across scenes sharing this vault.
    // Kill process-local authority and reserve the exact release-only ticket
    // in the same lock. No cookie or current account identity is involved.
    final class Recovery: CustomStringConvertible, CustomDebugStringConvertible {
        let release: Release
        fileprivate init(_ release: Release) { self.release=release }
        var description: String { "Steps recovery (redacted)" }
        var debugDescription: String { description }
    }
    func beginRecovery(origin: String, confirmed: Bool) throws -> Recovery? {
        try StepsClaimCodec.requireOrigin(origin)
        lock.lock(); defer { lock.unlock() }
        guard confirmed,recovery==nil else { throw Failure.invalid }
        invalidateLocked()
        guard let exact=try prepareRelease(origin:origin) else { return nil }
        let attempt=Recovery(exact)
        recovery=attempt
        return attempt
    }
    func finishRecovery(_ attempt: Recovery, receipt: StepsGrantControl.ReleaseReceipt) throws {
        lock.lock(); defer { lock.unlock() }
        guard recovery === attempt else { throw Failure.invalid }
        try clearRelease(attempt.release,receipt:receipt)
        recovery=nil
    }
    func abandonRecovery(_ attempt: Recovery) {
        lock.lock(); defer { lock.unlock() }
        if recovery === attempt { recovery=nil }
        // Cancellation never clears the journal or confirms remote release.
    }

}
