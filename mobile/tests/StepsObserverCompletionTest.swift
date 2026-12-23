import Foundation

// Synthetic callbacks only. No UIKit, HealthKit, account or counts.
private final class Counter: @unchecked Sendable {
    private let lock=NSLock()
    private var n=0
    func increment(){lock.lock();n+=1;lock.unlock()}
    var value:Int {lock.lock();defer{lock.unlock()};return n}
}
@main struct StepsObserverCompletionTest {
    static func main(){
        let counter=Counter()
        let first=StepsObserverCompletion{counter.increment()}
        first.finish();first.finish()
        precondition(counter.value==1)
        for _ in 0..<100 {
            let calls=Counter()
            let callback=StepsObserverCompletion{calls.increment()}
            DispatchQueue.concurrentPerform(iterations:20){_ in callback.finish()}
            precondition(calls.value==1)
        }
        print("StepsObserverCompletionTest: 101 synthetic exactly-once cases passed")
    }
}
