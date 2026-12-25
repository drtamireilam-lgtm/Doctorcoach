import Foundation
import HealthKit
import UIKit

// Invoked only by the separately opted-in native background consent owner.
// HealthKit delivery is best effort. This process-local owner cannot
// recover a grant after termination; no automatic restart or periodic retry.
@MainActor final class StepsHealthObserverScheduler {
    static let shared=StepsHealthObserverScheduler()
    // Mutable registration/Task state is main actor confined. Only live()
    // reads immutable thread-safe authority/consent from the runner.
    final class Registration: @unchecked Sendable {
        let delivery:StepsObserverRegistrationFence.Ticket
        let vault:StepsGrantVault
        let owner:StepsGrantVault.ExecutionOwner
        let reader:StepsReader
        let identity:StepsExecutionIdentity
        let externalConsent:@Sendable () -> Bool
        let onOutcome:(StepsExecutionRunner.Outcome) -> Void
        let stopped=StepsContextCancellation()
        fileprivate var query:HKObserverQuery?
        fileprivate var retirementWatch:StepsContextCancellation.Observation?
        fileprivate var enabling=false
        fileprivate var disabling=false
        fileprivate var wake:Wake?
        fileprivate var expiry:Task<Void,Never>?
        fileprivate init(delivery:StepsObserverRegistrationFence.Ticket,vault:StepsGrantVault,owner:StepsGrantVault.ExecutionOwner,reader:StepsReader,identity:StepsExecutionIdentity,
                         consent:@escaping @Sendable () -> Bool,onOutcome:@escaping (StepsExecutionRunner.Outcome)->Void) {
            self.delivery=delivery; self.vault=vault; self.owner=owner; self.reader=reader; self.identity=identity; externalConsent=consent; self.onOutcome=onOutcome
        }
        func live()->Bool {
            !stopped.isCancelled && externalConsent() && vault.executionOwnerCurrent(owner) && !stopped.isCancelled
        }
    }
    fileprivate final class Wake {
        let root=StepsContextCancellation()
        let completion:StepsObserverCompletion
        var background=UIBackgroundTaskIdentifier.invalid
        var task:Task<Void,Never>?
        init(_ completion:StepsObserverCompletion){ self.completion=completion }
    }
    private var registration:Registration?
    private let fence=StepsObserverRegistrationFence()
    private var cleanupReader:StepsReader?
    private init(){}
    // Before requesting a new background grant, the native consent UI
    // must wait for this independent OS cleanup confirmation. It does not
    // release the server journal, restore authority, or request access.
    var cleanupReady:Bool { fence.ready }

    // A previously enabled HealthKit registration can survive process death.
    // On an explicitly opted-in LAB build, disable only step notifications
    // before accepting a new registration. No observer query or data read
    // here. Ordinary builds never invoke the SDK and remain foreground-only.
    // Repeated launch/active notifications are inert during an outstanding
    // request. If the OS fails or never responds, stay closed; don't overlap
    // a new enable with an uncertain or outstanding disable.
    func reconcileColdLaunch() {
        guard StepsActivationTransport.backgroundEnabled, registration == nil,
              HKHealthStore.isHealthDataAvailable(),
              let exact=fence.beginStartupCleanup() else {return}
        let reader=StepsReader()
        cleanupReader=reader
        reader.store.disableBackgroundDelivery(for:reader.steps) { [weak self] ok,error in
            let success=ok && error == nil
            Task { @MainActor in
                guard let self,self.fence.finishStartupCleanup(exact,success:success) else {return}
                self.cleanupReader=nil
            }
        }
    }

    // A fresh reader/store is dedicated to this registration. The caller
    // retains the returned exact handle and cancels on consent/account loss.
    func start(vault:StepsGrantVault,owner:StepsGrantVault.ExecutionOwner,
               identity:StepsExecutionIdentity,consentCurrent:@escaping @Sendable () -> Bool,
               onOutcome:@escaping (StepsExecutionRunner.Outcome)->Void)->Registration? {
        guard StepsActivationTransport.backgroundEnabled, registration == nil,
              HKHealthStore.isHealthDataAvailable(), consentCurrent(),
              identity.belongsTo(vault:vault,owner:owner),vault.executionOwnerCurrent(owner),let delivery=fence.reserveRegistration() else {return nil}
        let active=Registration(delivery:delivery,vault:vault,owner:owner,reader:StepsReader(),identity:identity,consent:consentCurrent,onOutcome:onOutcome)
        registration=active
        // The vault publishes retirement on any exact authority loss, even
        // with no observer notification in flight. Never invoke HealthKit
        // under its lock; the queued callback is fenced by object identity.
        active.retirementWatch=owner.retirement.observe({ [weak self,weak active] in
            Task { @MainActor in
                guard let self,let active,self.registration === active,!active.stopped.isCancelled else {return}
                self.cancel(active)
                active.onOutcome(.releaseRequired)
            }
        })
        guard active.retirementWatch != nil,active.live() else {cancel(active); return nil}
        active.enabling=true
        let query=HKObserverQuery(sampleType:active.reader.steps,predicate:nil) { [weak self,weak active] _,completion,error in
            let done=StepsObserverCompletion(completion)
            let failed=error != nil
            Task { @MainActor in
                guard let self,let active else {done.finish(); return}
                self.receive(active,completion:done,failed:failed)
            }
        }
        active.query=query
        active.reader.store.execute(query)
        active.reader.store.enableBackgroundDelivery(for:active.reader.steps,frequency:.hourly) { [weak self,weak active] ok,error in
            let success=ok && error == nil
            Task { @MainActor in
                guard let self,let active else {return}
                self.enabled(active,success:success)
            }
        }
        // The vault checks the exact, possibly earlier expiry at every read
        // and send. This additional in-process upper bound is best effort;
        // a suspended app is not promised a timer callback.
        active.expiry=Task { [weak self,weak active] in
            do {try await Task.sleep(nanoseconds:3_600_000_000_000)} catch {return}
            guard let self,let active,self.registration === active else {return}
            self.cancel(active)
            active.onOutcome(.releaseRequired)
        }
        return active
    }

    private func enabled(_ exact:Registration,success:Bool) {
        guard registration === exact, exact.enabling else {return}
        exact.enabling=false
        if exact.stopped.isCancelled {disable(exact); return}
        if !success || !exact.live() {
            cancel(exact)
            exact.onOutcome(.releaseRequired)
            return
        }
        // The initial observer notification can arrive while enable is still
        // pending and must be completed without reading. Do not depend on a
        // second OS notification before this short-lived grant expires.
        // Request one local initial wake only after exact enable confirmation;
        // there is no HealthKit callback to complete for this local request.
        // It shares the real wake slot, lifecycle and all read/dispatch guards.
        receive(exact,completion:StepsObserverCompletion({}),failed:false)
    }

    // An actual foreground return, after the UI's account/readability
    // probe, can resume a pending snapshot without waiting for another
    // HealthKit delivery. No timers or additional consent/OS registration.
    // The runner enforces exact staged bytes, backoff and receipt expiry.
    func requestForegroundRefresh(_ exact:Registration) {
        guard UIApplication.shared.applicationState == .active,
              registration === exact, !exact.enabling, !exact.stopped.isCancelled else {return}
        receive(exact,completion:StepsObserverCompletion({}),failed:false)
    }

    func cancel(_ exact:Registration) {
        guard registration === exact, !exact.stopped.isCancelled else {return}
        exact.stopped.cancel()
        if let watch=exact.retirementWatch {exact.owner.retirement.removeObserver(watch)}
        exact.retirementWatch=nil
        exact.expiry?.cancel(); exact.expiry=nil
        if let wake=exact.wake {stopWake(exact,wake)}
        if let query=exact.query {exact.reader.store.stop(query); exact.query=nil}
        exact.vault.stopExecutionOwner(exact.owner)
        // Do not allow a successor to enable delivery while an old enable or
        // disable callback is outstanding. A stopped callback is always inert.
        if !exact.enabling {disable(exact)}
    }

    private func disable(_ exact:Registration) {
        guard registration === exact, !exact.disabling, fence.beginDisable(exact.delivery) else {return}
        exact.disabling=true
        exact.reader.store.disableBackgroundDelivery(for:exact.reader.steps) { [weak self,weak exact] ok,error in
            let success=ok && error == nil
            Task { @MainActor in
                guard let self,let exact,self.registration === exact,
                      self.fence.finishDisable(exact.delivery,success:success) else {return}
                // No query or local authority remains. Failure quarantines
                // the slot until a later independent cleanup succeeds; no
                // claim of OS deregistration or server release.
                self.registration=nil
            }
        }
    }

    private func receive(_ exact:Registration,completion:StepsObserverCompletion,failed:Bool) {
        guard registration === exact, !exact.stopped.isCancelled, !exact.enabling else {completion.finish(); return}
        guard !failed, exact.live() else {
            completion.finish()
            cancel(exact); exact.onOutcome(.releaseRequired); return
        }
        // Coalesce concurrent notifications (no second read/attempt).
        // A later aggregate covers corrections; this is not a guaranteed wake.
        guard exact.wake == nil else {completion.finish(); return}
        let wake=Wake(completion); exact.wake=wake
        let identifier=UIApplication.shared.beginBackgroundTask(withName:"DoctorCoach steps wake") { [weak self,weak exact,weak wake] in
            guard let self,let exact,let wake else {return}
            // An old expiration callback must not cancel a new wake.
            guard self.registration === exact,exact.wake === wake else {return}
            self.cancel(exact)
            exact.onOutcome(.releaseRequired)
        }
        guard registration === exact, exact.wake === wake else {
            if identifier != .invalid {UIApplication.shared.endBackgroundTask(identifier)}
            return
        }
        wake.background=identifier
        guard wake.background != .invalid else {
            stopWake(exact,wake)
            exact.onOutcome(.deferred); return
        }
        wake.task=Task { [weak self,weak exact,weak wake] in
            guard let self,let exact,let wake else {return}
            let result=await StepsExecutionRunner().run(vault:exact.vault,owner:exact.owner,reader:exact.reader,identity:exact.identity,
                                                       osStop:wake.root,consentCurrent:{ exact.live() })
            guard self.registration === exact, exact.wake === wake else {return}
            self.finishWake(exact,wake)
            if !exact.live() {
                self.cancel(exact)
                exact.onOutcome(.releaseRequired)
                return
            }
            exact.onOutcome(result)
        }
    }

    private func stopWake(_ exact:Registration,_ wake:Wake) {
        guard exact.wake === wake else {return}
        wake.root.cancel()
        wake.task?.cancel()
        finishWake(exact,wake)
    }

    private func finishWake(_ exact:Registration,_ wake:Wake) {
        guard exact.wake === wake else {return}
        exact.wake=nil
        wake.completion.finish()
        if wake.background != .invalid {
            let identifier=wake.background; wake.background = .invalid
            UIApplication.shared.endBackgroundTask(identifier)
        }
    }
}
