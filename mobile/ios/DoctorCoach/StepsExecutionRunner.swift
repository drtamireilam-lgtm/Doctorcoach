import Foundation

// Native-only one-wake driver. Not registered with HealthKit or BGTaskScheduler.
// A trusted OS task owner must supply a unique stop root, cancel that root AND
// the actual Task on expiration, and maintain independent live account consent.
// No page cookie, bridge, credential, raw data or persistence enters here.
@MainActor final class StepsExecutionRunner {
    enum Outcome { case acknowledged, retryPending, deferred, statusRevoked, releaseRequired }
    func run(vault: StepsGrantVault, owner: StepsGrantVault.ExecutionOwner, reader: StepsReader,
             identity: StepsExecutionIdentity,
             osStop: StepsContextCancellation, consentCurrent: @escaping @Sendable () -> Bool) async -> Outcome {
        guard StepsActivationTransport.backgroundEnabled, !osStop.isCancelled, !Task.isCancelled, consentCurrent(),
              identity.belongsTo(vault:vault,owner:owner),
              let origin=Bundle.main.object(forInfoDictionaryKey:"DoctorCoachOrigin") as? String,
              let http=try? StepsContextHTTP(origin:origin) else { return .deferred }
        func wall() -> Int64 { Int64(Date().timeIntervalSince1970*1000) }
        func mono() -> Int64 { StepsContextHTTP.snapshotMono() }
        let task:StepsGrantVault.ExecutionTask
        do {
            guard let acquired=try vault.beginExecutionTask(owner,root:osStop,wall:wall(),mono:mono()) else {
                return vault.executionOwnerCurrent(owner) ? .deferred : .releaseRequired
            }
            task=acquired
        } catch { return .releaseRequired }
        let live: @Sendable () -> Bool = {
            !osStop.isCancelled && vault.executionTaskCurrent(task) && consentCurrent() &&
                !osStop.isCancelled && vault.executionTaskCurrent(task)
        }
        let eligibility: StepsContextHTTP.DispatchEligibility = { current,includesCounts in
            guard live(),current(),await identity.current(),live(),current() else {return false}
            guard try await reader.backgroundDispatchEligible(vault:vault,owner:owner,execution:task.lease,
                consentCurrent:live,current:current,includesCounts:includesCounts) else {return false}
            guard live(),current(),await identity.current() else {return false}
            return live() && current()
        }
        defer { osStop.cancel() } // exact completed slot is inert
        return await withTaskCancellationHandler {
            do {
                guard live(), !Task.isCancelled,await identity.current(),live() else { throw StepsContextPolicy.Failure.invalid }
                let work=try vault.takeExecutionWork(task,zone:.current,wall:wall(),mono:mono())
                let attempt:StepsSnapshotRetry.Attempt
                switch work {
                case .wait:
                    guard live(), !Task.isCancelled, vault.finishExecutionTask(task) else { throw StepsContextPolicy.Failure.invalid }
                    return .deferred
                case .send(let pending): attempt=pending
                case .read(let ticket):
                    switch await reader.readCaptured(vault:vault,owner:owner,execution:task.lease,consentCurrent:live,identityCurrent:{await identity.current()},ticket:ticket) {
                    case .abandoned: throw StepsContextPolicy.Failure.invalid
                    case .staged:
                        guard live(), !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                        attempt=try vault.takeExecutionSend(task,wall:wall(),mono:mono())
                    case .status(let terminal):
                        guard live(), !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                        try await http.sendStatus(vault:vault,scope:owner.scope,pipeline:owner.pipeline,attempt:terminal,
                                                execution:task.lease,eligibility:eligibility)
                        // Exact remote terminal ACK, not proof of journal cleanup.
                        return .statusRevoked
                    }
                }
                guard live(), !Task.isCancelled else { throw StepsContextPolicy.Failure.invalid }
                let result=try await http.sendSnapshot(vault:vault,scope:owner.scope,pipeline:owner.pipeline,attempt:attempt,
                                                       execution:task.lease,eligibility:eligibility)
                // Sender consumes the lease even on an acknowledged snapshot.
                // Only the exact quiescent slot can complete normally.
                guard !Task.isCancelled, consentCurrent(),await identity.current(),consentCurrent(),vault.finishExecutionTask(task) else { throw StepsContextPolicy.Failure.invalid }
                return result == .acknowledged ? .acknowledged : .retryPending
            } catch {
                vault.stopExecutionTask(task)
                return .releaseRequired
            }
        } onCancel: { osStop.cancel() }
    }
}
