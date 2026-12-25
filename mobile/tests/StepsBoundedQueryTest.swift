import Foundation

private final class Probe: @unchecked Sendable {
    private let lock = NSLock()
    private var callback: ((Result<Int?, Error>) -> Void)?
    private var started = 0, stopped = 0
    func start(_ completion: @escaping (Result<Int?, Error>) -> Void) -> () -> Void {
        lock.lock(); started += 1; callback = completion; lock.unlock()
        return { [self] in lock.lock(); stopped += 1; lock.unlock() }
    }
    func deliver(_ value: Int?) {
        lock.lock(); let cb = callback; lock.unlock()
        cb?(.success(value))
    }
    var starts: Int { lock.lock(); defer { lock.unlock() }; return started }
    var stops: Int { lock.lock(); defer { lock.unlock() }; return stopped }
}
@main struct StepsBoundedQueryTest {
    enum SyntheticError: Error { case failed }
    static func main() async throws {
        let missing = try await StepsBoundedQuery<Int?>.run { complete in
            complete(.success(nil)); complete(.success(999)); return { preconditionFailure("successful query stopped") }
        }
        precondition(missing == nil)
        let zero = try await StepsBoundedQuery<Int?>.run { complete in
            complete(.success(0)); return {}
        }
        precondition(zero == 0)
        do {
            _ = try await StepsBoundedQuery<Int?>.run { complete in complete(.failure(SyntheticError.failed)); return {} }
            preconditionFailure("provider error swallowed")
        } catch SyntheticError.failed {}
        let stalled = Probe()
        do {
            _ = try await StepsBoundedQuery<Int?>.run(milliseconds: 100, start: stalled.start)
            preconditionFailure("stalled query completed")
        } catch StepsBoundedQuery<Int?>.Failure.timedOut {}
        precondition(stalled.starts == 1 && stalled.stops == 1)
        stalled.deliver(123)
        let active = Probe()
        let task = Task { try await StepsBoundedQuery<Int?>.run(milliseconds: 5_000, start: active.start) }
        let deadline = DispatchTime.now() + .seconds(3)
        while active.starts == 0 {
            precondition(DispatchTime.now() < deadline)
            try await Task.sleep(nanoseconds: 1_000_000)
        }
        task.cancel()
        do { _ = try await task.value; preconditionFailure("cancelled query completed") }
        catch is CancellationError {}
        precondition(active.starts == 1 && active.stops == 1)
        active.deliver(321)
        let early = Probe()
        let cancelled = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            return try await StepsBoundedQuery<Int?>.run(start: early.start)
        }
        do { _ = try await cancelled.value; preconditionFailure("pre-cancelled query completed") }
        catch is CancellationError {}
        precondition(early.starts == 0 && early.stops == 0)
        try await Task.sleep(nanoseconds: 20_000_000)
        precondition(stalled.stops == 1 && active.stops == 1)
        print("Synthetic bounded callback read: nil, zero, error, timeout, active/early cancellation and late callback passed")
    }
}
