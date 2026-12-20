import Foundation

// Internal single-slot lifecycle. Call only with independently verified native
// account, pinned origin, current consent and exact source. No UI, network or
// scheduler. The app must use the protected storage adapter, not a test store.
final class StepsGrantVault {
    protocol Storage {
        func read() throws -> Data?
        func write(_ bytes: Data) throws
        func clear() throws
    }
    enum Failure: Error { case invalid }
    private static let maxTime: Int64 = 9007199254740991
    private static let maxLifetime: Int64 = 3600000
    private let storage: Storage
    private let lock = NSLock()
    private var pending: Activation?
    private var blocked = false

    init(storage: Storage) { self.storage = storage }

    struct Scope: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let digest: String
        static func verified(origin: String, owner: String, sessionHash: String,
                             connection: String, generation: String) throws -> Scope {
            guard !owner.isEmpty, owner.utf8.count <= 255, !owner.utf8.contains(10) else { throw Failure.invalid }
            _ = try StepsClaimCodec.bytes(origin: origin, sessionHash: sessionHash, connection: connection,
                                          generation: generation, version: 1, tokenHash: String(repeating: "0", count: 64),
                                          deadline: 1, now: 0)
            return Scope(digest: StepsClaimCodec.sha256(
                ["doctorcoach/steps-vault/v1", origin, owner, sessionHash, StepsClaimCodec.platform,
                 connection, generation, StepsClaimCodec.consent].joined(separator: "\n")))
        }
        var description: String { "Steps scope (redacted)" }
        var debugDescription: String { description }
    }
    final class Activation: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let scope: Scope
        fileprivate let expectedVersion: Int
        fileprivate let tokenHash: String
        fileprivate let startedAt: Int64
        fileprivate init(scope: Scope, expectedVersion: Int, tokenHash: String, startedAt: Int64) {
            self.scope=scope; self.expectedVersion=expectedVersion; self.tokenHash=tokenHash; self.startedAt=startedAt
        }
        var description: String { "Steps activation (redacted)" }
        var debugDescription: String { description }
    }
    struct Grant: CustomStringConvertible, CustomDebugStringConvertible {
        let token: String // Native transport only. Never log or bridge.
        let expiresAt: Int64
        var description: String { "Steps grant (redacted)" }
        var debugDescription: String { description }
    }
    private static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }
    private static func hash(_ value: String) -> Bool { matches(value, #"\A[0-9a-f]{64}\z"#) }
    private static func token(_ value: String) -> Bool { matches(value, #"\Adcsteps_[0-9a-f]{64}\z"#) }
    private static func lifetime(_ start: Int64, _ end: Int64, _ now: Int64) -> Bool {
        start >= 0 && now >= start && end <= maxTime && end > now && end-start <= maxLifetime
    }

    // Clear old token before activation, never fall back to it on failure.
    func begin(scope: Scope, signedVersion: Int, tokenHash: String, now: Int64, confirmed: Bool) throws -> Activation {
        lock.lock(); defer { lock.unlock() }
        guard confirmed, (1...2147483646).contains(signedVersion), Self.hash(tokenHash), now >= 0,
              now <= Self.maxTime-60000 else { throw Failure.invalid }
        try clearLocked()
        let ticket = Activation(scope: scope, expectedVersion: signedVersion+1, tokenHash: tokenHash, startedAt: now)
        pending = ticket
        return ticket
    }
    // Exact one-shot receipt from trusted native HTTPS transport only.
    func commit(_ ticket: Activation, secret: String, receiptVersion: Int, expiresAt: Int64, now: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard !blocked, pending === ticket else { throw Failure.invalid }
        pending = nil
        guard Self.token(secret), StepsClaimCodec.sha256(secret) == ticket.tokenHash,
              receiptVersion == ticket.expectedVersion, now >= ticket.startedAt,
              now-ticket.startedAt <= 60000, Self.lifetime(now, expiresAt, now) else { throw Failure.invalid }
        var data = Data("\(ticket.scope.digest)\n\(now)\n\(expiresAt)\n\(secret)".utf8)
        defer { data.resetBytes(in: 0..<data.count) }
        do { try storage.write(data) }
        catch { try clearLocked(); throw Failure.invalid }
    }

    func load(expected: Scope, now: Int64) throws -> Grant? {
        lock.lock(); defer { lock.unlock() }
        guard !blocked, pending == nil, var data = try storage.read() else { return nil }
        defer { data.resetBytes(in: 0..<data.count) }
        guard data.count <= 256, let text = String(data: data, encoding: .utf8) else { try clearLocked(); return nil }
        let fields = text.components(separatedBy: "\n")
        guard fields.count == 4, Self.hash(fields[0]), Self.token(fields[3]),
              Self.matches(fields[1], #"\A[0-9]{1,16}\z"#), Self.matches(fields[2], #"\A[0-9]{1,16}\z"#),
              let received = Int64(fields[1]), let expiry = Int64(fields[2]) else {
            try clearLocked(); return nil
        }
        // Stale account jobs cannot read or destroy this grant.
        guard fields[0] == expected.digest else { return nil }
        guard Self.lifetime(received, expiry, now) else { try clearLocked(); return nil }
        return Grant(token: fields[3], expiresAt: expiry)
    }
    // Logout/switch/permission or consent loss/disconnect/terminal auth failure.
    // Local deletion is NOT remote revoke; the caller must also revoke remotely.
    func clear() throws {
        lock.lock(); defer { lock.unlock() }
        try clearLocked()
    }
    private func clearLocked() throws {
        pending = nil
        blocked = true
        try storage.clear()
        blocked = false
    }
}
