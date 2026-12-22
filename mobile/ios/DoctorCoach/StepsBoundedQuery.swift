import Foundation

// One cancellable callback operation. Intended for nonblocking SDK starts
// (HealthKit execute), not blocking I/O. Start, stop, timeout and callback
// acceptance are serialized. No data is retained after completion.
final class StepsBoundedQuery<Value>: @unchecked Sendable {
    enum Failure: Error { case timedOut }
    typealias Completion = (Result<Value, Error>) -> Void
    typealias Start = (@escaping Completion) -> (() -> Void)
    private let queue = DispatchQueue(label: "com.doctorcoach.steps.bounded-read")
    private var continuation: CheckedContinuation<Value, Error>?
    private var stop: (() -> Void)?
    private var cancelled = false
    private var finished = false
    private let deadline: DispatchTime

    private init(milliseconds: Int) {
        deadline = .now() + .milliseconds(milliseconds)
    }

    static func run(milliseconds: Int = 10_000, start: @escaping Start) async throws -> Value {
        precondition(milliseconds > 0)
        let gate = StepsBoundedQuery(milliseconds: milliseconds)
        return try await withTaskCancellationHandler {
            try Task.checkCancellation()
            let result: Value = try await withCheckedThrowingContinuation { continuation in
                gate.begin(continuation, start: start)
            }
            try Task.checkCancellation()
            return result
        } onCancel: {
            gate.cancel()
        }
    }

    private func begin(_ next: CheckedContinuation<Value, Error>, start: @escaping Start) {
        queue.async { [self] in
            // Cancellation can precede continuation installation.
            if cancelled {
                next.resume(throwing: CancellationError())
                return
            }
            if DispatchTime.now() >= deadline {
                next.resume(throwing: Failure.timedOut)
                return
            }
            continuation = next
            queue.asyncAfter(deadline: deadline) { [weak self] in
                self?.finish(.failure(Failure.timedOut), abort: true)
            }
            // The callback may be synchronous. Enqueue instead of re-entering
            // the state machine so the stop action is installed first.
            stop = start { [weak self] result in
                guard let self else { return }
                self.queue.async {
                    if DispatchTime.now() >= self.deadline {
                        self.finish(.failure(Failure.timedOut), abort: true)
                    } else {
                        self.finish(result, abort: false)
                    }
                }
            }
        }
    }

    private func cancel() {
        queue.async { [self] in
            cancelled = true
            finish(.failure(CancellationError()), abort: true)
        }
    }

    private func finish(_ result: Result<Value, Error>, abort: Bool) {
        guard !finished, let next = continuation else { return }
        finished = true
        continuation = nil
        let stopAction = stop
        stop = nil
        // HealthKit stop is best effort. Late callbacks cannot resume this
        // continuation again. No caller may treat timeout as OS denial.
        if abort { stopAction?() }
        next.resume(with: result)
    }
}
