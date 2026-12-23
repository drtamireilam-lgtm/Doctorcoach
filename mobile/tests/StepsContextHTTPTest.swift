import Foundation

// Executable against the exact Swift URLSession HTTP implementation. No WebKit,
// device, health store or real session involved; the CA is installed only in CI.
@main struct StepsContextHTTPTest {
    static let cookie = String(repeating: "11111111-1111-4111-8111-111111111111", count: 2)
    final class Memory: StepsGrantVault.Storage {
        var bytes: Data?
        var failRead = false, failClear = false
        enum StorageFailure: Error { case synthetic }
        init(_ bytes: Data? = nil) { self.bytes=bytes }
        func read() throws -> Data? { if failRead { throw StorageFailure.synthetic }; return bytes }
        func write(_ value: Data) throws { bytes=value }
        func clear() throws { if failClear { throw StorageFailure.synthetic }; bytes=nil }
    }
    static let other = String(repeating: "22222222-2222-4222-8222-222222222222", count: 2)
    enum Failure: Error { case assertion(String) }
    static func require(_ condition: Bool, _ scenario: String) throws {
        if !condition { throw Failure.assertion(scenario) }
    }
    @MainActor static func denied(_ scenario: String, _ operation: () async throws -> Void) async throws {
        do { try await operation() }
        catch StepsContextPolicy.Failure.invalid { return }
        throw Failure.assertion(scenario + ": unexpectedly accepted")
    }
    // A captured HealthKit reader is not isolated to the transport's actor.
    // This synchronous call is also a compile-time regression for that boundary.
    nonisolated static func capturedReadClock() -> Int64 { StepsContextHTTP.snapshotMono() }
    @MainActor static func main() async throws {
        let lower = StepsContextHTTP.snapshotMono()
        let fromReader = await Task.detached { capturedReadClock() }.value
        let upper = StepsContextHTTP.snapshotMono()
        try require(lower >= 0 && lower <= fromReader && fromReader <= upper, "captured reader monotonic clock")
        let env = ProcessInfo.processInfo.environment
        let manifest = try String(contentsOfFile: env["DC_STEPS_TLS_ORIGINS"]!, encoding: .utf8)
        let origins = Dictionary(uniqueKeysWithValues: manifest.split(separator: "\n").map { line -> (String,String) in
            let fields = line.split(separator: "=", maxSplits: 1)
            return (String(fields[0]), String(fields[1]))
        })
        let marker = env["DC_STEPS_TLS_CANCEL_MARKER"]!
        func http(_ name: String) throws -> StepsContextHTTP { try StepsContextHTTP(origin: origins[name]!) }
        func receipt(_ name: String, _ network: StepsContextHTTP, latest: String? = nil) async throws {
            let started = ProcessInfo.processInfo.systemUptime
            let ticket = try StepsContextPolicy.Ticket(origin: origins[name]!, cookie: cookie, monotonic: started, live: true)
            let bytes = try await network.fetch(cookie: cookie, cancellation: StepsContextCancellation())
            let result = try ticket.accept(cookie: latest ?? cookie, monotonic: ProcessInfo.processInfo.systemUptime, live: true, data: bytes)
            try require(result.ownerId == "synthetic-owner" && result.version == 1 && result.revision == 0, name)
        }
        for name in ["ok", "max_exact"] { try await receipt(name, http(name)) }
        for name in ["redirect_same", "redirect_cross", "unauthorized", "conflict", "wrong_type", "encoding",
                     "oversize_length", "oversize_chunked", "hostname_mismatch"] {
            let network = try http(name)
            try await denied(name) { _ = try await network.fetch(cookie: cookie, cancellation: StepsContextCancellation()) }
        }
        let cookieHTTP = try http("set_cookie")
        try await denied("set_cookie") { _ = try await cookieHTTP.fetch(cookie: cookie, cancellation: StepsContextCancellation()) }
        try await receipt("set_cookie", cookieHTTP)
        for name in ["malformed", "bad_utf8", "trailing", "nul_trailing", "wrong_platform", "stale_cookie"] {
            let network = try http(name)
            try await denied(name) { try await receipt(name, network, latest: name == "stale_cookie" ? other : cookie) }
        }
        let early = StepsContextCancellation()
        early.cancel()
        let earlyNetwork = try http("cancel_early")
        try await denied("cancel_early") { _ = try await earlyNetwork.fetch(cookie: cookie, cancellation: early) }

        let active = StepsContextCancellation()
        let activeNetwork = try http("cancel_active")
        let task = Task { try await activeNetwork.fetch(cookie: cookie, cancellation: active) }
        defer { active.cancel(); task.cancel() }
        let waitUntil = ProcessInfo.processInfo.systemUptime + 8
        while !FileManager.default.fileExists(atPath: marker) {
            try require(ProcessInfo.processInfo.systemUptime < waitUntil, "cancel_active: server never received request")
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        let cancelledAt = ProcessInfo.processInfo.systemUptime
        active.cancel()
        try await denied("cancel_active") { _ = try await task.value }
        try require(ProcessInfo.processInfo.systemUptime - cancelledAt < 8, "cancel_active: did not interrupt pending TLS response")
        // Synthetic signature only. The actual protected-journal policy
        // generates the capability used by transport and release.
        func grantContext(_ name: String, version: Int=1, revision: Int=0) throws -> StepsContextPolicy.Context {
            let started=ProcessInfo.processInfo.systemUptime
            let ticket=try StepsContextPolicy.Ticket(origin:origins[name]!,cookie:cookie,monotonic:started,live:true)
            let body=Data("""
            {"ownerId":"synthetic-owner","platform":"healthkit","connectionId":"11111111-1111-4111-8111-111111111111","generation":"11111111-1111-4111-8111-111111111111","version":\(version),"revision":\(revision),"consentRevision":"steps-background-v1"}
            """.utf8)
            return try ticket.accept(cookie:cookie,monotonic:started,live:true,data:body)
        }
        struct Prepared {
            let vault: StepsGrantVault
            let issue: StepsGrantVault.Issue
            let signed: StepsGrantVault.SignedClaim
            let digest: String
        }
        func prepare(_ name: String, expired: Bool=false) throws -> Prepared {
            let now=Int64(Date().timeIntervalSince1970*1000)-(expired ? 31000 : 0)
            let context=try grantContext(name), memory=Memory()
            let vault=StepsGrantVault(storage:memory)
            let issue=try vault.beginIssue(context:context,now:now,confirmed:true)
            let signing=try vault.prepareSigning(issue,current:context,now:now,confirmed:true)
            let token=String(data:memory.bytes!,encoding:.utf8)!.components(separatedBy:"\n").last!
            let digest=StepsClaimCodec.sha256(token)
            try require(String(data:signing.bytes,encoding:.utf8)!.contains(digest),"journal digest signed")
            return Prepared(vault:vault,issue:issue,signed:try vault.finishSigning(signing,signature:String(repeating:"b",count:128),now:now),digest:digest)
        }
        func issue(_ name: String, prepared: Prepared?=nil, contextName: String?=nil, latest: String?=nil, revision: Int=0,
                   cancellation: StepsContextCancellation=StepsContextCancellation()) async throws -> StepsGrantControl.Receipt {
            let attempt: Prepared
            if let prepared { attempt=prepared } else { attempt=try prepare(name) }
            return try await http(name).issueGrant(cookie:latest ?? cookie,context:grantContext(contextName ?? name,revision:revision),
                vault:attempt.vault,signed:attempt.signed,cancellation:cancellation)
        }
        let prepared=try prepare("grant_ok")
        let grant=try await issue("grant_ok",prepared:prepared)
        try require(grant.version==2 && grant.expiresAt>Int64(Date().timeIntervalSince1970*1000)
                    && grant.matches(originHash:StepsClaimCodec.sha256(origins["grant_ok"]!),tokenHash:prepared.digest),"grant_ok")
        try require(!grant.matches(originHash:StepsClaimCodec.sha256(origins["ok"]!),tokenHash:prepared.digest),"grant wrong binding")
        try prepared.vault.commitIssue(prepared.issue,current:grantContext("grant_ok",version:2),receipt:grant,now:Int64(Date().timeIntervalSince1970*1000))
        for name in ["grant_bad_receipt","grant_redirect","grant_set_cookie","grant_conflict"] {
            let attempt=try prepare(name)
            try await denied(name) { _=try await issue(name,prepared:attempt) }
            try require(try attempt.vault.prepareRelease(origin:origins[name]!) != nil,"failed issue retained journal")
        }
        try await denied("grant_cookie_mismatch") { _=try await issue("grant_cookie_mismatch",latest:other) }
        try await denied("grant_wrong_origin") { _=try await issue("grant_wrong_origin",prepared:prepare("ok"),contextName:"ok") }
        try await denied("grant_expired") { _=try await issue("grant_expired",prepared:prepare("grant_expired",expired:true)) }
        try await denied("grant_revision_changed") { _=try await issue("grant_revision_changed",revision:1) }
        let cancelled=StepsContextCancellation(); cancelled.cancel()
        try await denied("grant_cancel_before") { _=try await issue("grant_cancel_before",cancellation:cancelled) }
        let replay=try prepare("grant_replay")
        _=try await issue("grant_replay",prepared:replay)
        try await denied("grant_replay") { _=try await issue("grant_replay",prepared:replay) }
        try require(try replay.vault.prepareRelease(origin:origins["grant_replay"]!) != nil,"replay leaves release only")
        let token="dcsteps_"+String(repeating:"c",count:64)
        // Synthetic restart-only journals with known fixture credentials; the
        // actual transport accepts only a ticket bound to its configured origin.
        func releaseMemory(_ name: String, _ secret: String = "dcsteps_"+String(repeating:"c",count:64)) -> Memory {
            let record=["steps-release-journal-v2",StepsClaimCodec.sha256(origins[name]!),String(repeating:"d",count:64),secret].joined(separator:"\n")
            return Memory(Data(record.utf8))
        }
        func releaseVault(_ name: String, _ secret: String = "dcsteps_"+String(repeating:"c",count:64)) -> StepsGrantVault {
            StepsGrantVault(storage:releaseMemory(name,secret))
        }
        let releasing=releaseVault("release_ok")
        let release=try releasing.prepareRelease(origin:origins["release_ok"]!)!
        let acknowledgement=try await http("release_ok").releaseGrant(release,cancellation:StepsContextCancellation())
        try require(acknowledgement.matches(originHash:StepsClaimCodec.sha256(origins["release_ok"]!),tokenHash:StepsClaimCodec.sha256(token)),"release receipt binding")
        try releasing.confirmRelease(release,receipt:acknowledgement)
        try require(try releasing.prepareRelease(origin:origins["release_ok"]!)==nil,"release journal cleared")
        for name in ["release_bad_receipt","release_redirect","release_set_cookie","release_unauthorized"] {
            let recovering=releaseVault(name)
            let ticket=try recovering.prepareRelease(origin:origins[name]!)!
            try await denied(name) { _ = try await http(name).recoverGrant(vault:recovering,confirmed:true,cancellation:StepsContextCancellation()) }
            try require(try recovering.prepareRelease(origin:origins[name]!) === ticket,"failed release retained journal")
        }
        do {
            _ = try releaseVault("release_invalid_token","invalid").prepareRelease(origin:origins["release_invalid_token"]!)
            throw Failure.assertion("invalid release journal accepted")
        } catch StepsGrantVault.Failure.invalid {}
        // Wrong origin must fail at the HTTP API with a redacted context
        // failure (not a raw vault error) and keep the foreign journal intact.
        let wrongOriginMemory=releaseMemory("release_ok"), wrongOriginVault=StepsGrantVault(storage:wrongOriginMemory)
        let wrongOriginRecord=wrongOriginMemory.bytes
        try await denied("release_wrong_origin") { _ = try await http("release_wrong_origin").recoverGrant(vault:wrongOriginVault,confirmed:true,cancellation:StepsContextCancellation()) }
        try require(wrongOriginMemory.bytes == wrongOriginRecord,"foreign journal unchanged")
        let localHTTP=try http("release_wrong_origin")
        let localMemory=releaseMemory("release_wrong_origin"), localVault=StepsGrantVault(storage:localMemory)
        let localRecord=localMemory.bytes
        try await denied("release_unconfirmed") { _ = try await localHTTP.recoverGrant(vault:localVault,confirmed:false,cancellation:StepsContextCancellation()) }
        localMemory.failRead=true
        try await denied("release_read_failure") { _ = try await localHTTP.recoverGrant(vault:localVault,confirmed:true,cancellation:StepsContextCancellation()) }
        localMemory.failRead=false
        let held=try localVault.beginRecovery(origin:origins["release_wrong_origin"]!,confirmed:true)!
        try await denied("release_lease_held") { _ = try await localHTTP.recoverGrant(vault:localVault,confirmed:true,cancellation:StepsContextCancellation()) }
        localVault.abandonRecovery(held)
        try require(localMemory.bytes==localRecord,"local failures retain journal")
        try await denied("release_corrupt_journal") { _ = try await http("release_invalid_token").recoverGrant(vault:releaseVault("release_invalid_token","invalid"),confirmed:true,cancellation:StepsContextCancellation()) }
        let stopBefore=StepsContextCancellation(); stopBefore.cancel()
        try await denied("release_wrong_origin") { _ = try await http("release_wrong_origin").recoverGrant(vault:releaseVault("release_wrong_origin"),confirmed:true,cancellation:stopBefore) }
        // Capacity/temporary network failure is not acknowledgement. Recover
        // the same protected record and release exactly the same bearer.
        let retryVault=releaseVault("release_retry")
        let retryTicket=try retryVault.prepareRelease(origin:origins["release_retry"]!)!
        let retryHTTP=try http("release_retry")
        try await denied("release_retry") { _ = try await retryHTTP.recoverGrant(vault:retryVault,confirmed:true,cancellation:StepsContextCancellation()) }
        try require(try retryVault.prepareRelease(origin:origins["release_retry"]!) === retryTicket,"503 keeps release journal")
        let retryResult=try await retryHTTP.recoverGrant(vault:retryVault,confirmed:true,cancellation:StepsContextCancellation())
        try require(retryResult == .confirmed,"retry confirmed")
        let emptyResult=try await retryHTTP.recoverGrant(vault:retryVault,confirmed:true,cancellation:StepsContextCancellation())
        try require(emptyResult == .noLocalJournal,"empty local journal distinct from confirmation")
        try require(try retryVault.prepareRelease(origin:origins["release_retry"]!)==nil,"confirmed retry clears release journal")
        // An affirmative server receipt is not success until protected
        // storage cleanup completes. Retry uses the identical saved token.
        let cleanupMemory=releaseMemory("release_cleanup_retry"), cleanupVault=StepsGrantVault(storage:cleanupMemory)
        let cleanupRecord=cleanupMemory.bytes, cleanupHTTP=try http("release_cleanup_retry")
        cleanupMemory.failClear=true
        try await denied("release_cleanup_failure") { _ = try await cleanupHTTP.recoverGrant(vault:cleanupVault,confirmed:true,cancellation:StepsContextCancellation()) }
        try require(cleanupMemory.bytes==cleanupRecord,"failed cleanup retains journal")
        cleanupMemory.failClear=false
        let cleanupResult=try await cleanupHTTP.recoverGrant(vault:cleanupVault,confirmed:true,cancellation:StepsContextCancellation())
        try require(cleanupResult == .confirmed && cleanupMemory.bytes==nil,"retry cleanup confirmed")
        // Reuse the same client after a poisoned grant reply: release must
        // still contain only the scoped capability, not the original cookie.
        let sequence=try http("control_sequence"), ambiguous=try prepare("control_sequence")
        try await denied("control_sequence") {
            _=try await sequence.issueGrant(cookie:cookie,context:grantContext("control_sequence"),vault:ambiguous.vault,
                signed:ambiguous.signed,cancellation:StepsContextCancellation())
        }
        let exact=try ambiguous.vault.prepareRelease(origin:origins["control_sequence"]!)!
        try require(StepsClaimCodec.sha256(exact.token)==ambiguous.digest,"exact issued digest release")
        let exactResult=try await sequence.recoverGrant(vault:ambiguous.vault,confirmed:true,cancellation:StepsContextCancellation())
        try require(exactResult == .confirmed,"ambiguous issue recovery confirmed")
        try require(try ambiguous.vault.prepareRelease(origin:origins["control_sequence"]!)==nil,"ambiguous issue released")
        // Real vault-issued synthetic capability; nothing from HealthKit.
        struct Snapshot {
            let vault: StepsGrantVault
            let scope: StepsGrantVault.Scope
            let q: StepsSnapshotRetry
            let network: StepsContextHTTP
            let attempt: StepsSnapshotRetry.Attempt
            // Host TLS test only; no HealthKit or real device permission.
            @MainActor func send(_ a: StepsSnapshotRetry.Attempt?=nil,
                                 execution: StepsContextCancellation.ExecutionLease = .init(),
                                 eligibility: StepsContextHTTP.DispatchEligibility = { current, counts in counts && current() }) async throws -> StepsContextHTTP.SnapshotResult {
                try await network.sendSnapshot(vault:vault,scope:scope,pipeline:q,attempt:a ?? attempt,execution:execution,eligibility:eligibility)
            }
        }
        func wall() -> Int64 { Int64(Date().timeIntervalSince1970*1000) }
        func mono() -> Int64 { StepsContextHTTP.snapshotMono() }
        func snapshot(_ name: String) async throws -> Snapshot {
            let p=try prepare(name), network=try http(name)
            let grant=try await issue(name,prepared:p)
            let c=try grantContext(name,version:2)
            try p.vault.commitIssue(p.issue,current:c,receipt:grant,now:wall())
            let scope=try StepsGrantVault.Scope.verified(origin:c.origin,owner:c.ownerId,sessionHash:c.sessionHash,
                                                        connection:c.connectionId,generation:c.generation)
            let q=try p.vault.snapshotRetry(expected:scope,wall:wall(),mono:mono())!
            let reading=try q.beginRead(zone:TimeZone(identifier:"America/North_Dakota/New_Salem")!,wall:wall(),mono:mono())
            try q.completeRead(reading,counts:[42,0,nil,nil,nil,nil,nil],wall:wall(),mono:mono())
            return Snapshot(vault:p.vault,scope:scope,q:q,network:network,attempt:q.beginAttempt(wall:wall(),mono:mono())!)
        }
        let good=try await snapshot("snapshot_ok")
        // While the first sender owns the reservation, a nested duplicate,
        // even a cancelled one, cannot observe eligibility or retire its socket.
        var duplicateSnapshotProbes=0
        let snapshotOwnerLease=StepsContextCancellation.ExecutionLease()
        try require(try await good.send(execution:snapshotOwnerLease,eligibility:{ current, counts in
            try require(counts && current(),"snapshot owner live")
            duplicateSnapshotProbes += 1
            if duplicateSnapshotProbes==1 {
                try await denied("duplicate snapshot") {
                    _=try await good.send(execution:snapshotOwnerLease,eligibility:{ _,_ in
                        throw Failure.assertion("duplicate probed")
                    })
                }
                let cancelledDuplicate=Task { try await good.send() }
                cancelledDuplicate.cancel()
                try await denied("cancelled duplicate snapshot") { _=try await cancelledDuplicate.value }
                try require(!snapshotOwnerLease.isCancelled && current(),"duplicate preserved owner")
            }
            return current()
        }) == .acknowledged,"snapshot ACK")
        try require(duplicateSnapshotProbes==2,"original dispatch and ACK probes")
        try require(try good.q.beginRead(zone:TimeZone(identifier:"UTC")!,wall:wall(),mono:mono()).revision==2,"snapshot revision")
        let pending=try await snapshot("snapshot_retry")
        try require(try await pending.send() == .retryPending,"snapshot 503 retry")
        try require(pending.q.beginAttempt(wall:wall(),mono:mono())==nil,"no immediate retry")
        try await Task.sleep(nanoseconds:5_100_000_000)
        try require(try await pending.send(pending.q.beginAttempt(wall:wall(),mono:mono())!) == .acknowledged,"exact retry ACK")
        // Fixture request counts distinguish no dispatch from an ambiguous
        // server write whose ACK was discarded after eligibility changed.
        func retired(_ state: Snapshot, _ name: String) throws {
            try require(try state.vault.load(expected:state.scope,now:wall())==nil,name)
            try require(try state.vault.prepareRelease(origin:origins[name]!) != nil,name)
            try require(!state.q.usable(wall:wall(),mono:mono()),name)
        }
        for name in ["snapshot_eligibility_denied","snapshot_eligibility_stale",
                     "snapshot_retry_eligibility_lost","snapshot_ack_eligibility_lost"] {
            let state=try await snapshot(name)
            var probes=0
            try await denied(name) {
                _=try await state.send(eligibility:{ current, counts in
                    try require(counts && current(),name)
                    probes += 1
                    if name=="snapshot_eligibility_stale" {
                        await Task.yield()
                        state.vault.invalidate()
                        return true // stale positive, must not dispatch
                    }
                    return name != "snapshot_eligibility_denied" && probes==1
                })
            }
            try require(probes == ((name=="snapshot_eligibility_denied" || name=="snapshot_eligibility_stale") ? 1 : 2),name)
            try retired(state,name)
        }
        let lost=try await snapshot("snapshot_retry_dispatch_lost")
        try require(try await lost.send() == .retryPending,"retry before eligibility loss")
        try await Task.sleep(nanoseconds:5_100_000_000)
        try await denied("snapshot_retry_dispatch_lost") {
            _=try await lost.send(lost.q.beginAttempt(wall:wall(),mono:mono())!,eligibility:{ _,_ in false })
        }
        try retired(lost,"snapshot_retry_dispatch_lost")
        for name in ["snapshot_wrong_ack","snapshot_redirect","snapshot_cookie","snapshot_unauthorized","snapshot_conflict",
                     "snapshot_rate","snapshot_retry_after","snapshot_trailing","snapshot_cancel_early"] {
            let state=try await snapshot(name)
            if name=="snapshot_cancel_early" { state.vault.invalidate() }
            try await denied(name) { _=try await state.send() }
            try require(!state.q.usable(wall:wall(),mono:mono()),name)
            // Check immediately: snapshotRetry used to mask missed retirement.
            try require(try state.vault.load(expected:state.scope,now:wall())==nil,name)
            try require(try state.vault.prepareRelease(origin:origins[name]!) != nil,name)
            try require(try state.vault.snapshotRetry(expected:state.scope,wall:wall(),mono:mono())==nil,name)
        }
        // Independent native execution termination: no vault.invalidate()
        // shortcut. Real TLS fixture verifies exact request counts.
        for name in ["snapshot_lease_ended","snapshot_lease_probe_ended"] {
            let state=try await snapshot(name), execution=StepsContextCancellation.ExecutionLease()
            var probes=0
            if name=="snapshot_lease_ended" { execution.cancel() }
            try await denied(name) {
                _=try await state.send(execution:execution,eligibility:{ current, counts in
                    try require(counts && current(),name)
                    probes += 1
                    await Task.yield()
                    execution.cancel()
                    return true
                })
            }
            try require(probes == (name=="snapshot_lease_ended" ? 0 : 1),name)
            try retired(state,name)
        }
        let wrongScope=try await snapshot("snapshot_lease_wrong_scope")
        let scopedContext=try grantContext("snapshot_lease_wrong_scope",version:2)
        let foreignScope=try StepsGrantVault.Scope.verified(origin:scopedContext.origin,owner:"synthetic-other-owner",
            sessionHash:scopedContext.sessionHash,connection:scopedContext.connectionId,generation:scopedContext.generation)
        let endedLease=StepsContextCancellation.ExecutionLease(); endedLease.cancel()
        try await denied("snapshot_lease_wrong_scope") {
            _=try await wrongScope.network.sendSnapshot(vault:wrongScope.vault,scope:foreignScope,pipeline:wrongScope.q,
                attempt:wrongScope.attempt,execution:endedLease,eligibility:{ _,_ in false })
        }
        try require(!wrongScope.attempt.cancellation.isCancelled,"wrong scope must not cancel exact attempt")
        try require(try await wrongScope.send() == .acknowledged,"valid scope still sends")
        let retryLeaseSnapshot=try await snapshot("snapshot_lease_reused"), usedLease=StepsContextCancellation.ExecutionLease()
        try require(try await retryLeaseSnapshot.send(execution:usedLease) == .retryPending,"lease retry first dispatch")
        try await Task.sleep(nanoseconds:5_100_000_000)
        try await denied("snapshot_lease_reused") {
            _=try await retryLeaseSnapshot.send(retryLeaseSnapshot.q.beginAttempt(wall:wall(),mono:mono())!,execution:usedLease)
        }
        try retired(retryLeaseSnapshot,"snapshot_lease_reused")
        let leaseActive=try await snapshot("snapshot_lease_cancel_active"), liveLease=StepsContextCancellation.ExecutionLease()
        let leaseMarker=env["DC_STEPS_TLS_SNAPSHOT_LEASE_MARKER"]!
        let leaseSending=Task { try await leaseActive.send(execution:liveLease) }
        defer { liveLease.cancel(); leaseSending.cancel() }
        let leaseUntil=ProcessInfo.processInfo.systemUptime+8
        while !FileManager.default.fileExists(atPath:leaseMarker) {
            try require(ProcessInfo.processInfo.systemUptime<leaseUntil,"lease snapshot never reached fixture")
            try await Task.sleep(nanoseconds:50_000_000)
        }
        let leaseStop=ProcessInfo.processInfo.systemUptime
        liveLease.cancel()
        try await denied("snapshot_lease_cancel_active") { _=try await leaseSending.value }
        try require(ProcessInfo.processInfo.systemUptime-leaseStop<8,"lease snapshot socket not cancelled")
        try retired(leaseActive,"snapshot_lease_cancel_active")
        let activeSnapshot=try await snapshot("snapshot_cancel_active")
        let snapshotMarker=env["DC_STEPS_TLS_SNAPSHOT_CANCEL_MARKER"]!
        let sending=Task { try await activeSnapshot.send() }
        defer { activeSnapshot.vault.invalidate(); sending.cancel() }
        let until=ProcessInfo.processInfo.systemUptime+8
        while !FileManager.default.fileExists(atPath:snapshotMarker) {
            try require(ProcessInfo.processInfo.systemUptime<until,"snapshot never reached fixture")
            try await Task.sleep(nanoseconds:50_000_000)
        }
        let stop=ProcessInfo.processInfo.systemUptime
        activeSnapshot.vault.invalidate()
        try await denied("snapshot_cancel_active") { _=try await sending.value }
        try require(ProcessInfo.processInfo.systemUptime-stop<8,"snapshot socket not cancelled")
        try require(!activeSnapshot.q.usable(wall:wall(),mono:mono()),"cancelled snapshot closed")
        func statusState(_ name: String) async throws -> Snapshot {
            let p=try prepare(name), network=try http(name)
            let grant=try await issue(name,prepared:p)
            let c=try grantContext(name,version:2)
            try p.vault.commitIssue(p.issue,current:c,receipt:grant,now:wall())
            let scope=try StepsGrantVault.Scope.verified(origin:c.origin,owner:c.ownerId,sessionHash:c.sessionHash,
                                                        connection:c.connectionId,generation:c.generation)
            let q=try p.vault.snapshotRetry(expected:scope,wall:wall(),mono:mono())!
            if name=="status_after_ack" {
                let read=try q.beginRead(zone:TimeZone(identifier:"America/North_Dakota/New_Salem")!,wall:wall(),mono:mono())
                try q.completeRead(read,counts:[42,0,nil,nil,nil,nil,nil],wall:wall(),mono:mono())
                let a=q.beginAttempt(wall:wall(),mono:mono())!
                try require(try await network.sendSnapshot(vault:p.vault,scope:scope,pipeline:q,attempt:a,execution:.init(),eligibility:{ current, counts in counts && current() }) == .acknowledged,name)
            }
            let read=try q.beginRead(zone:TimeZone(identifier:"UTC")!,wall:wall(),mono:mono())
            try require(try p.vault.checkSnapshotRead(expected:scope,pipeline:q,ticket:read,claim:true,wall:wall(),mono:mono()),name)
            let a=try p.vault.prepareSnapshotStatus(expected:scope,pipeline:q,ticket:read,status:.noReadableData,wall:wall(),mono:mono())
            return Snapshot(vault:p.vault,scope:scope,q:q,network:network,attempt:a)
        }
        func sendStatus(_ state: Snapshot, execution: StepsContextCancellation.ExecutionLease = .init(), eligibility: StepsContextHTTP.DispatchEligibility = { current, counts in !counts && current() }) async throws {
            try await state.network.sendStatus(vault:state.vault,scope:state.scope,pipeline:state.q,attempt:state.attempt,execution:execution,eligibility:eligibility)
        }
        func statusRetired(_ state: Snapshot, _ name: String) throws {
            try require(!state.q.usable(wall:wall(),mono:mono()),name)
            try require(try state.vault.load(expected:state.scope,now:wall())==nil,name)
            // Status ACK is not the separate durable release receipt.
            try require(try state.vault.prepareRelease(origin:origins[name]!) != nil,name)
            try require(try state.vault.snapshotRetry(expected:state.scope,wall:wall(),mono:mono())==nil,name)
        }
        for name in ["status_ok","status_after_ack"] {
            let state=try await statusState(name)
            let ownerLease=StepsContextCancellation.ExecutionLease()
            var ownerProbes=0
            try await sendStatus(state,execution:ownerLease,eligibility:{ current, counts in
                try require(!counts && current(),name)
                ownerProbes += 1
                if ownerProbes==1 {
                    try await denied("duplicate status") { try await sendStatus(state,execution:ownerLease) }
                    try await denied("wrong snapshot kind") { _=try await state.send(execution:ownerLease) }
                    try require(!ownerLease.isCancelled && current(),"status duplicate preserved owner")
                }
                return current()
            })
            try require(ownerProbes==2,name)
            try statusRetired(state,name)
            try await denied(name) { try await sendStatus(state) }
        }
        for name in ["status_wrong_ack","status_conflict","status_retry_after","status_redirect","status_cookie","status_cancel_early"] {
            let state=try await statusState(name)
            if name=="status_cancel_early" { state.vault.invalidate() }
            try await denied(name) { try await sendStatus(state) }
            try statusRetired(state,name)
            try await denied(name) { try await sendStatus(state) }
        }
        let deniedStatus=try await statusState("status_eligibility_denied")
        try await denied("status_eligibility_denied") {
            try await sendStatus(deniedStatus,eligibility:{ current, counts in
                try require(!counts && current(),"status-only probe")
                return false
            })
        }
        try statusRetired(deniedStatus,"status_eligibility_denied")
        let activeStatus=try await statusState("status_cancel_active")
        let statusMarker=env["DC_STEPS_TLS_STATUS_CANCEL_MARKER"]!
        let reporting=Task { try await sendStatus(activeStatus) }
        defer { activeStatus.vault.invalidate(); reporting.cancel() }
        let statusUntil=ProcessInfo.processInfo.systemUptime+8
        while !FileManager.default.fileExists(atPath:statusMarker) {
            try require(ProcessInfo.processInfo.systemUptime<statusUntil,"status never reached fixture")
            try await Task.sleep(nanoseconds:50_000_000)
        }
        let statusStop=ProcessInfo.processInfo.systemUptime
        activeStatus.vault.invalidate()
        try await denied("status_cancel_active") { try await reporting.value }
        try require(ProcessInfo.processInfo.systemUptime-statusStop<8,"status socket not cancelled")
        try statusRetired(activeStatus,"status_cancel_active")
        let leaseStatus=try await statusState("status_lease_cancel_active"), statusLease=StepsContextCancellation.ExecutionLease()
        let statusLeaseMarker=env["DC_STEPS_TLS_STATUS_LEASE_MARKER"]!
        let leaseReporting=Task { try await sendStatus(leaseStatus,execution:statusLease) }
        defer { statusLease.cancel(); leaseReporting.cancel() }
        let leaseStatusUntil=ProcessInfo.processInfo.systemUptime+8
        while !FileManager.default.fileExists(atPath:statusLeaseMarker) {
            try require(ProcessInfo.processInfo.systemUptime<leaseStatusUntil,"lease status never reached fixture")
            try await Task.sleep(nanoseconds:50_000_000)
        }
        let statusLeaseStop=ProcessInfo.processInfo.systemUptime
        statusLease.cancel()
        try await denied("status_lease_cancel_active") { try await leaseReporting.value }
        try require(ProcessInfo.processInfo.systemUptime-statusLeaseStop<8,"lease status socket not cancelled")
        try statusRetired(leaseStatus,"status_lease_cancel_active")
        print("Swift actual URLSession synthetic TLS terminal status cases passed")
        print("Swift actual URLSession synthetic TLS snapshot cases passed")
        print("Swift actual URLSession synthetic TLS grant/release cases passed")
        print("Swift actual URLSession synthetic TLS context cases passed")
    }
}
