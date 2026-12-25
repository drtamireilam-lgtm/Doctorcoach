// Synthetic platform-callback order only. No HealthKit, account or counts.
@main struct StepsObserverRegistrationFenceTest {
    static func main() {
        let f=StepsObserverRegistrationFence()
        precondition(!f.ready && f.reserveRegistration() == nil)
        let first=f.beginStartupCleanup()!
        precondition(f.beginStartupCleanup() == nil && f.reserveRegistration() == nil)
        precondition(f.finishStartupCleanup(first,success:false) && !f.ready)
        let second=f.beginStartupCleanup()!
        precondition(!f.finishStartupCleanup(first,success:true) && !f.ready)
        precondition(f.finishStartupCleanup(second,success:true) && f.ready)
        let registration=f.reserveRegistration()!
        precondition(!f.ready && f.reserveRegistration() == nil && f.beginStartupCleanup() == nil)
        precondition(!f.finishStartupCleanup(second,success:false))
        precondition(!f.beginDisable(first) && f.beginDisable(registration))
        precondition(!f.beginDisable(registration) && f.reserveRegistration() == nil)
        precondition(f.finishDisable(registration,success:false) && !f.ready)
        precondition(f.reserveRegistration() == nil)
        let retry=f.beginStartupCleanup()!
        precondition(!f.finishDisable(registration,success:true) && !f.ready)
        precondition(f.finishStartupCleanup(retry,success:true) && f.ready)
        let successor=f.reserveRegistration()!
        precondition(!f.beginDisable(registration) && !f.finishDisable(registration,success:true))
        precondition(f.beginDisable(successor) && f.finishDisable(successor,success:true) && f.ready)
        precondition(!f.finishDisable(successor,success:false) && f.ready)
        // A cold process is always dirty, even when a prior process finished.
        let restart=StepsObserverRegistrationFence()
        precondition(!restart.ready && restart.reserveRegistration() == nil)
        precondition(!restart.finishStartupCleanup(retry,success:true))
        // Repeat refusal and recovery with hostile duplicate callback order.
        for _ in 0..<100 {
            let current=f.reserveRegistration()!
            precondition(f.beginDisable(current))
            precondition(f.finishDisable(current,success:false) && !f.ready)
            let cleanup=f.beginStartupCleanup()!
            precondition(!f.finishDisable(current,success:true))
            precondition(f.reserveRegistration() == nil)
            precondition(f.finishStartupCleanup(cleanup,success:true) && f.ready)
            precondition(!f.finishStartupCleanup(cleanup,success:false) && f.ready)
        }
        print("StepsObserverRegistrationFenceTest: 100 duplicate-order cycles and cold-start/disable cases passed")
    }
}
