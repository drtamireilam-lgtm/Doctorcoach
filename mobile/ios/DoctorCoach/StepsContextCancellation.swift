import Foundation

// One-shot cancellation for a single foreground context operation. The
// wrapper, cookie observer, app lifecycle and network task share this gate.
// Cancel late attachments before dispatch. Do not run callbacks under lock.
final class StepsContextCancellation: @unchecked Sendable {
    private let lock = NSLock()
    private var cancelled = false
    private var attached = false
    private var action: (@Sendable () -> Void)?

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
        lock.unlock()
        active?()
    }

    var isCancelled: Bool { lock.lock(); defer { lock.unlock() }; return cancelled }
}
