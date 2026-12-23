import Foundation

// HealthKit invokes observers off-main; every notification must be completed
// once, including a stale callback, cancellation and expiration. No payload.
final class StepsObserverCompletion: @unchecked Sendable {
    private let lock=NSLock()
    private var completion: (() -> Void)?
    init(_ completion:@escaping () -> Void) { self.completion=completion }
    func finish() {
        lock.lock()
        let current=completion
        completion=nil
        lock.unlock()
        current?()
    }
}
