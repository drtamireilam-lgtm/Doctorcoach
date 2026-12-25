import Foundation

// One-shot cancellation for a single foreground context operation. The
// wrapper, cookie observer, app lifecycle and network task share this gate.
// Cancel late attachments before dispatch. Do not run callbacks under lock.
final class StepsContextCancellation: @unchecked Sendable {
    private let lock = NSLock()
    private var cancelled = false
    private var attached = false
    private var action: (@Sendable () -> Void)?

    // Passive, removable notification. It does not consume the single
    // authoritative attach slot. Cancellation may already have claimed the
    // callback when removal races it: receivers must fence exact identity.
    // Callbacks must only enqueue work (never block on a vault/OS lock).
    final class Observation: @unchecked Sendable { fileprivate let id=UUID() }
    private var observers:[UUID: @Sendable () -> Void]=[:]
    func observe(_ next:@escaping @Sendable () -> Void)->Observation? {
        lock.lock(); defer {lock.unlock()}
        guard !cancelled else {return nil}
        let exact=Observation(); observers[exact.id]=next
        return exact
    }
    func removeObserver(_ exact:Observation) {
        lock.lock(); defer {lock.unlock()}
        observers.removeValue(forKey:exact.id)
    }

    func attach(_ next: @escaping @Sendable () -> Void) -> Bool {
        lock.lock()
        if !cancelled && !attached {
            attached = true
            action = next
            lock.unlock()
            return true
        }
        lock.unlock()
        next()
        return false
    }

    func cancel() {
        lock.lock()
        if cancelled { lock.unlock(); return }
        cancelled = true
        let active = action
        action = nil
        let notifications=Array(observers.values); observers.removeAll()
        lock.unlock()
        active?()
        for notify in notifications {notify()}
    }

    var isCancelled: Bool { lock.lock(); defer { lock.unlock() }; return cancelled }

    // Independent one-shot execution lease for a single background send,
    // PROVIDED by the trusted native execution owner. The owner must cancel
    // on OS expiration/stop and scope/consent loss. It grants no authority by
    // itself: vault, current permission and exact attempt still govern it.
    final class ExecutionLease: @unchecked Sendable {
        private let gate = StepsContextCancellation()
        func bind(_ exact: StepsContextCancellation) -> Bool {
            gate.attach { exact.cancel() }
        }
        func cancel() { gate.cancel() }
        var isCancelled: Bool { gate.isCancelled }
    }

    // Only this sequence attaches to the lifecycle root. Every request uses
    // a separate one-shot child. Keep the exact issue invalidator armed even
    // after receipt acceptance, until the lifecycle owner cancels the root.
    final class Sequence: @unchecked Sendable {
        private let lock = NSLock()
        private var stopped = false, bound = false
        private var stage: StepsContextCancellation?
        private var invalidateIssue: (@Sendable () -> Void)?
        enum Failure: Error { case inactive }
        init(root: StepsContextCancellation) { _ = root.attach { [self] in cancel() } }
        func next() throws -> StepsContextCancellation {
            lock.lock(); defer { lock.unlock() }
            guard !stopped, stage == nil else { throw Failure.inactive }
            let child = StepsContextCancellation()
            stage = child
            return child
        }
        func finish(_ exact: StepsContextCancellation) {
            lock.lock()
            if stage === exact { stage = nil }
            lock.unlock()
            exact.cancel()
        }
        func arm(_ exactIssueInvalidator: @escaping @Sendable () -> Void) -> Bool {
            lock.lock()
            if !stopped && !bound {
                bound = true; invalidateIssue = exactIssueInvalidator
                lock.unlock()
                return true
            }
            lock.unlock()
            exactIssueInvalidator()
            return false
        }
        func cancel() {
            lock.lock()
            if stopped { lock.unlock(); return }
            stopped = true
            let child = stage, invalidator = invalidateIssue
            stage = nil; invalidateIssue = nil
            lock.unlock()
            child?.cancel()
            invalidator?()
        }
        var isActive: Bool { lock.lock(); defer { lock.unlock() }; return !stopped }
    }
}
