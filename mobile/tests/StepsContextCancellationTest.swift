import Foundation

private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    func increment() { lock.lock(); count += 1; lock.unlock() }
    var value: Int { lock.lock(); defer { lock.unlock() }; return count }
}

@main struct StepsContextCancellationTest {
    static func main() {
        var checks = 0
        func check(_ value: Bool) {
            checks += 1
            precondition(value, "Synthetic cancellation assertion \(checks)")
        }
        let callbacks = Counter()
        let first = StepsContextCancellation()
        check(!first.isCancelled)
        check(first.attach { callbacks.increment() })
        check(callbacks.value == 0)
        first.cancel(); first.cancel()
        check(first.isCancelled)
        check(callbacks.value == 1)
        check(!first.attach { callbacks.increment() })
        check(callbacks.value == 2)

        let before = StepsContextCancellation()
        before.cancel()
        check(!before.attach { callbacks.increment() })
        check(callbacks.value == 3)

        let duplicate = StepsContextCancellation()
        check(duplicate.attach { callbacks.increment() })
        check(!duplicate.attach { callbacks.increment() })
        check(callbacks.value == 4)
        duplicate.cancel()
        check(callbacks.value == 5)

        let newScope = StepsContextCancellation()
        check(newScope.attach { callbacks.increment() })
        first.cancel(); before.cancel()
        check(!newScope.isCancelled && callbacks.value == 5)
        newScope.cancel()
        check(callbacks.value == 6)

        for _ in 0..<250 {
            let gate = StepsContextCancellation()
            let calls = Counter()
            DispatchQueue.concurrentPerform(iterations: 2) { index in
                if index == 0 { _ = gate.attach { calls.increment() } }
                else { gate.cancel() }
            }
            check(gate.isCancelled && calls.value == 1)
            gate.cancel()
            check(calls.value == 1)
            check(!gate.attach { calls.increment() } && calls.value == 2)
        }
        print("Synthetic context cancellation: \(checks) assertions passed (250 concurrent races)")
    }
}
