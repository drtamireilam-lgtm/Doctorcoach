import Foundation
import HealthKit
import UIKit

final class StepsReader {
    let store = HKHealthStore()
    let steps = HKQuantityType.quantityType(forIdentifier: .stepCount)!
    var observer: HKObserverQuery?
    func authorize() async throws {
        guard HKHealthStore.isHealthDataAvailable() else { throw NSError(domain: "unavailable", code: 1) }
        // Successful prompt completion does NOT prove read permission.
        try await store.requestAuthorization(toShare: [], read: [steps])
    }
    // Foreground activation probe only, after explicit consent. Read a
    // single recent platform aggregate, never persist or transmit it. Apple
    // hides read denial; a missing aggregate is ambiguous, not permission.
    func hasReadableSteps() async throws -> Bool {
        guard HKHealthStore.isHealthDataAvailable() else { return false }
        var calendar=Calendar(identifier:.gregorian); calendar.timeZone = .current
        let now=Date()
        guard let start=calendar.date(byAdding:.day,value:-6,to:calendar.startOfDay(for:now)),start<now else { return false }
        let predicate=HKQuery.predicateForSamples(withStart:start,end:now,options:.strictStartDate)
        return try await foregroundCount(predicate: predicate, milliseconds: 10_000) != nil
    }
    // A HealthKit no-data result is ambiguous (including read denial), never
    // an observed zero. A timeout/locked database aborts the entire snapshot.
    private func foregroundCount(predicate: NSPredicate, milliseconds: Int) async throws -> Int? {
        try Task.checkCancellation()
        let value: Double? = try await StepsBoundedQuery<Double?>.run(milliseconds: milliseconds) { completion in
            let query = HKStatisticsQuery(quantityType:self.steps,quantitySamplePredicate:predicate,options:.cumulativeSum) { _,result,error in
                if let error {
                    let ns = error as NSError
                    if ns.domain == HKErrorDomain && ns.code == HKError.Code.errorNoData.rawValue { completion(.success(nil)) }
                    else { completion(.failure(error)) }
                } else { completion(.success(result?.sumQuantity()?.doubleValue(for: .count()))) }
            }
            self.store.execute(query)
            return { self.store.stop(query) }
        }
        try Task.checkCancellation()
        return try StepsSnapshotRetry.integerCount(value)
    }
    func readDays() async throws -> [[String: Any]] {
        let zone = TimeZone.current
        var calendar = Calendar(identifier: .gregorian); calendar.timeZone = zone
        let now = Date(); let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        let dateFormatter = DateFormatter(); dateFormatter.calendar = calendar; dateFormatter.timeZone = zone
        dateFormatter.locale = Locale(identifier: "en_US_POSIX"); dateFormatter.dateFormat = "yyyy-MM-dd"
        let deadline = DispatchTime.now() + .milliseconds(45_000)
        var days: [[String: Any]] = []
        for window in try StepsDayWindows.recent(now: now, zone: zone) {
            let start = window.start
            let end = window.end
            let queryEnd = min(end, now)
            // A zero-length interval at local midnight is not an observed zero.
            try Task.checkCancellation()
            let monotonicNow = DispatchTime.now()
            guard monotonicNow < deadline else { throw StepsBoundedQuery<Double?>.Failure.timedOut }
            let remaining = Int((deadline.uptimeNanoseconds - monotonicNow.uptimeNanoseconds) / 1_000_000)
            guard remaining > 0 else { throw StepsBoundedQuery<Double?>.Failure.timedOut }
            let quantity: Int?
            if start < queryEnd {
                let predicate = HKQuery.predicateForSamples(withStart: start, end: queryEnd, options: .strictStartDate)
                quantity = try await foregroundCount(predicate: predicate, milliseconds: min(10_000, remaining))
            } else { quantity = nil }
            days.append(["date": dateFormatter.string(from: start), "timezone": zone.identifier,
                "startAt": formatter.string(from: start), "endAt": formatter.string(from: end),
                "steps": quantity.map { NSNumber(value: $0) as Any } ?? NSNull(),
                "observedAt": formatter.string(from: now), "partial": end > now,
                "method": "healthkit_cumulative", "provenance": ["healthkit:platform-aggregate"]])
        }
        try Task.checkCancellation()
        guard DispatchTime.now() < deadline else { throw StepsBoundedQuery<Double?>.Failure.timedOut }
        return days
    }
    // Best effort invalidation only: no account credential or health payload persisted.
    func observe(onChange: @escaping () -> Void) {
        observer = HKObserverQuery(sampleType: steps, predicate: nil) { _, completion, error in
            if error == nil { onChange() }; completion()
        }
        store.execute(observer!)
        store.enableBackgroundDelivery(for: steps, frequency: .hourly) { _, _ in }
    }
    func stop() {
        if let observer { store.stop(observer) }; observer = nil
        store.disableBackgroundDelivery(for: steps) { _, _ in }
    }
}

// Dormant native-only adapter. No prompt, observer, scheduler, storage or
// transport. The future caller must establish current authenticated scope,
// app consent, authorized execution context and independently check the
// capability again before dispatch. Only this exact ticket is staged.
extension StepsReader {
    enum CapturedResult {
        case staged
        case status(StepsSnapshotRetry.Attempt)
        // Cancellation, stale scope or a locked protected database: no
        // terminal status report or false zero. Release/reconcile separately.
        case abandoned
    }

    // Native platform half of dispatch eligibility. A future scheduler must
    // also check its own execution lease and consent. HealthKit deliberately
    // hides read authorization; a fresh readable aggregate is evidence of
    // readability, never proof of a permanent permission. No count is kept.
    @MainActor func backgroundDispatchEligible(vault: StepsGrantVault, owner: StepsGrantVault.ExecutionOwner,
                                               execution: StepsContextCancellation.ExecutionLease,
                                               consentCurrent: @escaping @Sendable () -> Bool,
                                               current: () -> Bool, includesCounts: Bool) async throws -> Bool {
        func ownerLive() -> Bool {
            !execution.isCancelled && vault.executionOwnerCurrent(owner) && consentCurrent() &&
                !execution.isCancelled && vault.executionOwnerCurrent(owner)
        }
        guard ownerLive(), current(), ownerLive(), !Task.isCancelled, UIApplication.shared.isProtectedDataAvailable else { return false }
        if includesCounts {
            guard try await hasReadableSteps() else { return false }
        }
        return ownerLive() && current() && ownerLive() && !Task.isCancelled && UIApplication.shared.isProtectedDataAvailable
    }

    func readCaptured(vault: StepsGrantVault, owner: StepsGrantVault.ExecutionOwner,
                      execution: StepsContextCancellation.ExecutionLease,
                      consentCurrent: @escaping @Sendable () -> Bool,
                      ticket: StepsSnapshotRetry.Read) async -> CapturedResult {
        let scope = owner.scope, pipeline = owner.pipeline
        // Trusted native owner publishes independent thread-safe consent
        // state, never page scope. OS stop cancels lease AND actual Task.
        func ownerLive() -> Bool {
            !execution.isCancelled && vault.executionOwnerCurrent(owner) && consentCurrent() &&
                !execution.isCancelled && vault.executionOwnerCurrent(owner)
        }
        func wall() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
        func current(_ claim: Bool = false) -> Bool {
            guard !Task.isCancelled, ownerLive() else { return false }
            guard (try? vault.checkSnapshotRead(expected:scope,pipeline:pipeline,ticket:ticket,
                                                 claim:claim,wall:wall(),mono:StepsContextHTTP.snapshotMono())) == true else { return false }
            guard !Task.isCancelled, ownerLive() else {
                // Exact claim succeeded; a losing duplicate cannot abandon it.
                vault.failSnapshotRead(expected:scope,pipeline:pipeline,ticket:ticket)
                return false
            }
            return true
        }
        // A duplicate invocation must not close the reader already in progress.
        guard current(true) else { return .abandoned }
        func abandon() -> CapturedResult { vault.failSnapshotRead(expected:scope,pipeline:pipeline,ticket:ticket); return .abandoned }
        // Data protection can change during an SDK query. Defer when the
        // device's protected data is unavailable instead of classifying it
        // as a read denial. This is conservative; unlock/reconciliation is
        // required, and no future OS wake is guaranteed.
        func eligible() async -> Bool {
            guard current() else { return false }
            let accessible = await MainActor.run { UIApplication.shared.isProtectedDataAvailable }
            return accessible && current()
        }
        func status(_ value: StepsSnapshotRetry.Status) async -> CapturedResult {
            guard await eligible(), !Task.isCancelled else { return abandon() }
            do {
                return .status(try vault.prepareSnapshotStatus(expected:scope,pipeline:pipeline,ticket:ticket,
                    status:value,wall:wall(),mono:StepsContextHTTP.snapshotMono()))
            } catch { return abandon() }
        }
        guard await eligible() else { return abandon() }
        guard HKHealthStore.isHealthDataAvailable() else { return await status(.unavailable) }
        var counts: [Int?] = []
        do {
            for window in ticket.windows {
                guard await eligible() else { return abandon() }
                let end = ticket.queryEnd(window)
                guard window.start < end else { counts.append(nil); continue }
                let predicate = HKQuery.predicateForSamples(withStart:window.start,end:end,options:.strictStartDate)
                let value: Double? = try await StepsBoundedQuery<Double?>.run { completion in
                    guard current() else { completion(.failure(CancellationError())); return {} }
                    let query = HKStatisticsQuery(quantityType:self.steps,quantitySamplePredicate:predicate,options:.cumulativeSum) { _,result,error in
                        if let error {
                            let ns=error as NSError
                            if ns.domain==HKErrorDomain && ns.code==HKError.Code.errorNoData.rawValue {
                                completion(.success(nil))
                            } else { completion(.failure(error)) }
                        } else {
                            completion(.success(result?.sumQuantity()?.doubleValue(for:.count())))
                        }
                    }
                    self.store.execute(query)
                    return { self.store.stop(query) }
                }
                // The operation may have suspended during a scope or permission
                // change. HealthKit hides read denial; never label it denied.
                guard await eligible() else { return abandon() }
                counts.append(try StepsSnapshotRetry.integerCount(value))
            }
            guard await eligible() else { return abandon() }
            guard counts.contains(where: { $0 != nil }) else { return await status(.noReadableData) }
            try vault.completeSnapshotRead(expected:scope,pipeline:pipeline,ticket:ticket,counts:counts,wall:wall(),mono:StepsContextHTTP.snapshotMono())
            return .staged
        } catch StepsBoundedQuery<Double?>.Failure.timedOut {
            return abandon()
        } catch is CancellationError {
            return abandon()
        } catch {
            let ns=error as NSError
            if Task.isCancelled || (ns.domain==HKErrorDomain && ns.code==HKError.Code.errorDatabaseInaccessible.rawValue) {
                return abandon()
            }
            if ns.domain==HKErrorDomain && [HKError.Code.errorHealthDataUnavailable.rawValue,
                                             HKError.Code.errorHealthDataRestricted.rawValue].contains(ns.code) {
                return await status(.unavailable)
            }
            return await status(.error)
        }
    }
}
