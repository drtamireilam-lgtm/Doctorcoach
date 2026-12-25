import Foundation

// Dormant single-activation process-memory pipeline. No credential, storage,
// HealthKit read, network or scheduler. Future native caller must recheck
// permission, active vault and pinned transport immediately before dispatch.
final class StepsSnapshotRetry {
    enum Failure: Error { case invalid }
    private static let maxAge: Int64 = 300000
    private let expiry: Int64
    private let lock = NSRecursiveLock()
    private var lastWall: Int64
    private var lastMono: Int64 = -1
    private var retryAt: Int64 = 0
    private var revision: Int
    private var tries = 0
    private var closed = false
    private var read: Read?
    private var pending: Data?
    private var flight: Attempt?
    private var statusAttempt: Attempt? // inert identity of exact terminal ticket
    private var dispatched = false
    private var readerClaimed = false

    init(revision: Int, issuedAt: Int64, expiry: Int64) throws {
        guard (0..<2147483647).contains(revision), issuedAt >= 0,
              expiry > issuedAt, expiry <= 9007199254740991, expiry-issuedAt <= 3600000 else { throw Failure.invalid }
        self.revision=revision; self.lastWall=issuedAt; self.expiry=expiry
    }
    final class Read: CustomStringConvertible, CustomDebugStringConvertible {
        let revision: Int
        let zone: TimeZone
        let observedAt: Date
        let windows: [StepsDayWindows.Window]
        fileprivate let wall: Int64
        fileprivate let mono: Int64
        fileprivate init(revision: Int, zone: TimeZone, wall: Int64, mono: Int64, windows: [StepsDayWindows.Window]) {
            self.revision=revision; self.zone=zone; self.wall=wall; self.mono=mono
            self.observedAt=Date(timeIntervalSince1970:Double(wall)/1000); self.windows=windows
        }
        func queryEnd(_ window: StepsDayWindows.Window) -> Date { min(window.end, observedAt) }
        var description: String { "Steps read (redacted)" }
        var debugDescription: String { description }
    }
    final class Attempt: CustomStringConvertible, CustomDebugStringConvertible {
        let revision: Int
        let isStatus: Bool
        // Exact one-shot socket gate. Attach only nonblocking session cancel.
        let cancellation = StepsContextCancellation()
        fileprivate init(revision: Int, isStatus: Bool) { self.revision=revision; self.isStatus=isStatus }
        var description: String { "Steps snapshot attempt (redacted)" }
        var debugDescription: String { description }
    }

    private func live(_ wall: Int64, _ mono: Int64) -> Bool {
        if closed { return false }
        if flight?.cancellation.isCancelled == true || wall < lastWall || wall >= expiry || mono < 0 || mono < lastMono ||
            (read.map { wall-$0.wall >= Self.maxAge || mono-$0.mono >= Self.maxAge } ?? false) {
            close(); return false
        }
        lastWall=wall; lastMono=mono; return true
    }
    func usable(wall: Int64, mono: Int64) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return live(wall,mono)
    }
    // A wake resumes only an idle pipeline or the exact staged retry.
    func taskQuiescent() -> Bool {
        lock.lock(); defer { lock.unlock() }
        return !closed && flight == nil && (read == nil || pending != nil)
    }
    func hasStagedSnapshot() -> Bool {
        lock.lock(); defer { lock.unlock() }
        return !closed && pending != nil && flight == nil
    }
    func beginRead(zone: TimeZone, wall: Int64, mono: Int64) throws -> Read {
        lock.lock(); defer { lock.unlock() }
        guard live(wall,mono), read == nil, revision < 2147483647 else { throw Failure.invalid }
        // Capture the exact zone, query window, observation instant and next revision BEFORE OS read.
        guard wall<=253402214399999, (TimeZone.knownTimeZoneIdentifiers.contains(zone.identifier) || ["GMT","UTC"].contains(zone.identifier)),
              zone.identifier.range(of:#"\A[A-Za-z0-9_+/-]{1,100}\z"#,options:.regularExpression) != nil else {
            close(); throw Failure.invalid
        }
        do {
            let windows=try StepsDayWindows.recent(now:Date(timeIntervalSince1970:Double(wall)/1000),zone:zone)
            guard windows.allSatisfy({ (72000.0...100800.0).contains($0.end.timeIntervalSince($0.start)) }) else {
                throw Failure.invalid
            }
            let ticket=Read(revision:revision+1,zone:zone,wall:wall,mono:mono,windows:windows)
            read=ticket; return ticket
        } catch { close(); throw Failure.invalid }
    }
    // One native reader per exact ticket. A callback cannot re-open a
    // staged, retired or replacement read.
    // Identity/phase only; do not advance the clock for a stale callback.
    func canCheckRead(_ ticket: Read, claim: Bool) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return !closed && read === ticket && pending == nil && flight == nil &&
            (claim ? !readerClaimed : readerClaimed)
    }
    func claimRead(_ ticket: Read, wall: Int64, mono: Int64) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard read === ticket, !readerClaimed, pending == nil, flight == nil, live(wall,mono) else { return false }
        readerClaimed=true; return true
    }
    func readLive(_ ticket: Read, wall: Int64, mono: Int64) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return read === ticket && readerClaimed && pending == nil && flight == nil && live(wall,mono)
    }
    // HealthKit returns a Double. Never silently truncate, round or turn
    // missing/non-integer/NaN/overflow into a fabricated step total.
    static func integerCount(_ value: Double?) throws -> Int? {
        guard let value else { return nil }
        guard value.isFinite, (0...1000000).contains(value), value.rounded(.towardZero)==value else { throw Failure.invalid }
        return Int(value)
    }
    // Fixed typed counts in ticket window order. No client JSON, identity,
    // provenance or revision. An all-null result must take status/release path.
    func completeRead(_ ticket: Read, counts: [Int?], wall: Int64, mono: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard read === ticket, pending == nil, live(wall,mono) else { throw Failure.invalid }
        do {
            guard counts.count==ticket.windows.count else { throw Failure.invalid }
            var calendar=Calendar(identifier:.gregorian); calendar.timeZone=ticket.zone
            let dateFormatter=DateFormatter()
            dateFormatter.calendar=calendar; dateFormatter.timeZone=ticket.zone
            dateFormatter.locale=Locale(identifier:"en_US_POSIX"); dateFormatter.dateFormat="yyyy-MM-dd"
            let timestamp=ISO8601DateFormatter()
            timestamp.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
            timestamp.timeZone=TimeZone(secondsFromGMT:0)
            var days:[[String:Any]]=[]
            var readable=false
            for (window,count) in zip(ticket.windows,counts) {
                if let count {
                    guard (0...1000000).contains(count), window.start<ticket.observedAt else { throw Failure.invalid }
                    readable=true
                }
                days.append(["date":dateFormatter.string(from:window.start),"timezone":ticket.zone.identifier,
                    "startAt":timestamp.string(from:window.start),"endAt":timestamp.string(from:window.end),
                    "steps":count.map { $0 as Any } ?? NSNull(),"observedAt":timestamp.string(from:ticket.observedAt),
                    "partial":window.end>ticket.observedAt,"method":"healthkit_cumulative",
                    "provenance":["healthkit:platform-aggregate"]])
            }
            guard readable else { throw Failure.invalid }
            pending=try JSONSerialization.data(withJSONObject:["revision":ticket.revision,"timezone":ticket.zone.identifier,"days":days],options:[.sortedKeys])
            retryAt=mono
        } catch { close(); throw Failure.invalid }
    }
    func beginAttempt(wall: Int64, mono: Int64) -> Attempt? {
        lock.lock(); defer { lock.unlock() }
        guard live(wall,mono), pending != nil, flight == nil, mono>=retryAt, let read else { return nil }
        guard tries<3 else { close(); return nil }
        tries+=1; dispatched=false
        let attempt=Attempt(revision:read.revision,isStatus:false); flight=attempt; return attempt
    }
    // HealthKit read privacy: an empty read does not determine authorization.
    enum Status: String { case unavailable, error, noReadableData = "no-readable-data" }
    // Only a current failed read with no staged data; last acknowledged revision.
    // Status is terminal and never retried, even after a lost acknowledgement.
    func beginStatus(_ ticket: Read, status: Status, wall: Int64, mono: Int64) throws -> Attempt {
        lock.lock(); defer { lock.unlock() }
        guard read === ticket, readerClaimed, pending == nil, flight == nil, live(wall,mono) else { throw Failure.invalid }
        pending=Data("{\"revision\":\(revision),\"status\":\"\(status.rawValue)\"}".utf8)
        let attempt=Attempt(revision:revision,isStatus:true)
        dispatched=false; statusAttempt=attempt; flight=attempt
        return attempt
    }
    func ownsStatus(_ attempt: Attempt) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return statusAttempt === attempt
    }
    // Identity and phase only, before any protected grant or clock access.
    func canAuthorizeDispatch(_ attempt: Attempt) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return !closed && flight === attempt && !dispatched && pending != nil
    }
    func bodyFor(_ attempt: Attempt, wall: Int64, mono: Int64) throws -> Data {
        lock.lock(); defer { lock.unlock() }
        guard flight === attempt, !dispatched, live(wall,mono), let pending else { throw Failure.invalid }
        dispatched=true; return pending
    }
    func dispatchLive(_ attempt: Attempt, wall: Int64, mono: Int64) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return flight === attempt && dispatched && live(wall,mono)
    }
    func acknowledge(_ attempt: Attempt, response: Data, wall: Int64, mono: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard flight === attempt, dispatched, live(wall,mono) else { throw Failure.invalid }
        let expected=attempt.isStatus ? "{\"revoked\":true}" : "{\"revision\":\(attempt.revision)}"
        guard response==Data(expected.utf8) else { close(); throw Failure.invalid }
        if attempt.isStatus { close(); return }
        revision=attempt.revision; clearSlot()
        if revision==2147483647 { close() }
    }
    func retryableFailure(_ attempt: Attempt, wall: Int64, mono: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard flight === attempt, dispatched, live(wall,mono), let read else { throw Failure.invalid }
        if attempt.isStatus { close(); throw Failure.invalid }
        flight=nil; dispatched=false
        attempt.cancellation.cancel()
        guard tries<3 else { close(); return }
        let (next,overflow)=mono.addingReportingOverflow(tries==1 ? 5000:15000)
        guard !overflow,next-read.mono<Self.maxAge else { close(); return }
        retryAt=next
    }
    func terminalFailure(_ attempt: Attempt) {
        lock.lock(); defer { lock.unlock() }
        if flight === attempt { close() }
    }
    func readFailed(_ ticket: Read) {
        lock.lock(); defer { lock.unlock() }
        if read === ticket && pending == nil { close() }
    }
    private func clearSlot() {
        if let count=pending?.count { pending?.resetBytes(in:0..<count) }
        let oldFlight=flight
        pending=nil; read=nil; flight=nil; dispatched=false; readerClaimed=false; tries=0; retryAt=0
        oldFlight?.cancellation.cancel()
    }
    func isClosed() -> Bool {
        lock.lock(); defer { lock.unlock() }
        return closed
    }
    func close() {
        lock.lock(); defer { lock.unlock() }
        closed=true; clearSlot()
    }
}
