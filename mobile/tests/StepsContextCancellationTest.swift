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
        let root=StepsContextCancellation(), a=Counter(), b=Counter(), issue=Counter()
        let sequence=StepsContextCancellation.Sequence(root:root)
        let s1=try! sequence.next()
        check(s1.attach { a.increment() })
        sequence.finish(s1); check(a.value==1 && sequence.isActive)
        let s2=try! sequence.next()
        check(s2.attach { b.increment() })
        sequence.finish(s1); check(b.value==0)
        check(sequence.arm { issue.increment() })
        root.cancel(); root.cancel()
        check(b.value==1 && issue.value==1 && !sequence.isActive)
        check((try? sequence.next()) == nil)
        check(!sequence.arm { issue.increment() } && issue.value==2)
        let lateRoot=StepsContextCancellation(); lateRoot.cancel()
        let late=StepsContextCancellation.Sequence(root:lateRoot)
        check(!late.isActive)
        check(!late.arm { issue.increment() } && issue.value==3)
        let completeRoot=StepsContextCancellation()
        let completed=StepsContextCancellation.Sequence(root:completeRoot)
        check(completed.arm { issue.increment() })
        let last=try! completed.next(); completed.finish(last)
        completeRoot.cancel(); check(issue.value==4 && !completed.isActive)
        for _ in 0..<100 {
            let raceRoot=StepsContextCancellation(), aborts=Counter(), socket=Counter(), created=Counter()
            let seq=StepsContextCancellation.Sequence(root:raceRoot)
            DispatchQueue.concurrentPerform(iterations:3) { index in
                if index==0 { _ = seq.arm { aborts.increment() } }
                else if index==1 { if let child=try? seq.next() { created.increment(); _ = child.attach { socket.increment() } } }
                else { raceRoot.cancel() }
            }
            check(!seq.isActive && aborts.value==1 && socket.value==created.value)
        }
        print("Synthetic context cancellation: \(checks) assertions passed (250 single-request + 100 staged concurrent races)")
    }
}
