import Foundation
import Security

// Single protected immutable release journal. Persist BEFORE issuance leaves the
// device; process restart is deliberately release-only, never upload authority.
// No bridge, network or scheduler. One singleton per protected slot.
final class StepsGrantVault {
    protocol Storage {
        func read() throws -> Data?
        func write(_ bytes: Data) throws
        func clear() throws
    }
    enum Failure: Error { case invalid }
    private static let format = "steps-release-journal-v2"
    private static let maxTime: Int64 = 9007199254740991
    private static let maxLifetime: Int64 = 3600000
    private let storage: Storage
    private let lock = NSLock()
    private var pending: Activation?
    private var active: Activation?
    private var release: Release?
    private var receivedAt: Int64 = 0
    private var expiresAt: Int64 = 0
    private var lastReadAt: Int64 = 0

    init(storage: Storage) { self.storage = storage }

    struct Scope: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let digest: String
        fileprivate let originHash: String
        static func verified(origin: String, owner: String, sessionHash: String,
                             connection: String, generation: String) throws -> Scope {
            guard !owner.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, owner.utf8.count <= 255,
                  !owner.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else { throw Failure.invalid }
            _ = try StepsClaimCodec.bytes(origin: origin, sessionHash: sessionHash, connection: connection,
                                          generation: generation, version: 1, tokenHash: String(repeating: "0", count: 64),
                                          deadline: 1, now: 0)
            return Scope(digest: StepsClaimCodec.sha256(
                ["doctorcoach/steps-vault/v1", origin, owner, sessionHash, StepsClaimCodec.platform,
                 connection, generation, StepsClaimCodec.consent].joined(separator: "\n")),
                         originHash: StepsClaimCodec.sha256(origin))
        }
        var description: String { "Steps scope (redacted)" }
        var debugDescription: String { description }
    }
    final class Activation: CustomStringConvertible, CustomDebugStringConvertible {
        fileprivate let scope: Scope
        fileprivate let expectedVersion: Int
        let tokenHash: String // Only the digest enters the signed issue envelope.
        fileprivate let startedAt: Int64
        fileprivate init(scope: Scope, expectedVersion: Int, tokenHash: String, startedAt: Int64) {
            self.scope=scope; self.expectedVersion=expectedVersion; self.tokenHash=tokenHash; self.startedAt=startedAt
        }
        var description: String { "Steps activation (redacted)" }
        var debugDescription: String { description }
    }
    struct Grant: CustomStringConvertible, CustomDebugStringConvertible {
        let token: String // Native snapshot transport only.
        let expiresAt: Int64
        var description: String { "Steps grant (redacted)" }
        var debugDescription: String { description }
    }
    final class Release: CustomStringConvertible, CustomDebugStringConvertible {
        let token: String // Fixed native release transport only.
        fileprivate let originHash: String
        fileprivate let tokenHash: String
        fileprivate init(token: String, originHash: String) {
            self.token=token; self.originHash=originHash; self.tokenHash=StepsClaimCodec.sha256(token)
        }
        func tokenFor(origin: String) throws -> String {
            try StepsClaimCodec.requireOrigin(origin)
            guard originHash==StepsClaimCodec.sha256(origin) else { throw StepsContextPolicy.Failure.invalid }
            return token
        }
        var description: String { "Steps release (redacted)" }
        var debugDescription: String { description }
    }
    private struct Record {
        let originHash: String
        let scopeHash: String
        let secret: String
        func matches(_ ticket: Activation) -> Bool {
            originHash == ticket.scope.originHash && scopeHash == ticket.scope.digest &&
                StepsClaimCodec.sha256(secret) == ticket.tokenHash
        }
    }
    private static func matches(_ value: String, _ pattern: String) -> Bool {
        value.range(of: pattern, options: .regularExpression) != nil
    }
    private static func hash(_ value: String) -> Bool { matches(value, #"\A[0-9a-f]{64}\z"#) }
    private static func token(_ value: String) -> Bool { matches(value, #"\Adcsteps_[0-9a-f]{64}\z"#) }
    private static func lifetime(_ start: Int64, _ end: Int64, _ now: Int64) -> Bool {
        start >= 0 && now >= start && end <= maxTime && end > now && end-start <= maxLifetime
    }
    private func readRecord() throws -> Record? {
        guard var data = try storage.read() else { return nil }
        defer { data.resetBytes(in: 0..<data.count) }
        guard data.count <= 256, let text=String(data:data,encoding:.utf8) else { throw Failure.invalid }
        let fields=text.components(separatedBy:"\n")
        guard fields.count==4, fields[0]==Self.format, Self.hash(fields[1]), Self.hash(fields[2]),
              Self.token(fields[3]) else { throw Failure.invalid }
        return Record(originHash:fields[1],scopeHash:fields[2],secret:fields[3])
    }
    // No overwrite, even on expiry or clock advance; release the prior record.
    func begin(scope: Scope, signedVersion: Int, now: Int64, confirmed: Bool) throws -> Activation {
        lock.lock(); defer { lock.unlock() }
        guard confirmed, (1...2147483646).contains(signedVersion), now >= 0, now <= Self.maxTime-60000,
              pending == nil, active == nil, release == nil, try readRecord() == nil else { throw Failure.invalid }
        try storage.clear() // Only an empty slot may clear a pre-persistence orphan.
        var entropy=Data(count:32)
        defer { entropy.resetBytes(in:0..<entropy.count) }
        let status=entropy.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) in
            SecRandomCopyBytes(kSecRandomDefault,32,bytes.baseAddress!)
        }
        guard status == errSecSuccess else { throw Failure.invalid }
        let secret="dcsteps_"+StepsClaimCodec.hex(entropy)
        let ticket=Activation(scope:scope,expectedVersion:signedVersion+1,tokenHash:StepsClaimCodec.sha256(secret),startedAt:now)
        var data=Data([Self.format,scope.originHash,scope.digest,secret].joined(separator:"\n").utf8)
        defer { data.resetBytes(in:0..<data.count) }
        try storage.write(data)
        guard let stored=try readRecord(), stored.matches(ticket) else { throw Failure.invalid }
        // No dispatch ticket on write/read failure; readable partial records are
        // recovered as release-only rather than erased.
        pending=ticket
        return ticket
    }
    // Caller independently resolves fresh live consent, permission and scope.
    // The transport receipt is bound to the exact origin and capability digest.
    func commit(_ ticket: Activation, current: Scope, receipt: StepsGrantControl.Receipt, now: Int64) throws {
        lock.lock(); defer { lock.unlock() }
        guard pending === ticket else { throw Failure.invalid }
        pending=nil
        guard current.digest==ticket.scope.digest,
              receipt.matches(originHash:ticket.scope.originHash,tokenHash:ticket.tokenHash),
              receipt.version==ticket.expectedVersion, now>=ticket.startedAt, now-ticket.startedAt<=60000,
              Self.lifetime(now,receipt.expiresAt,now), let stored=try readRecord(), stored.matches(ticket)
        else { throw Failure.invalid }
        receivedAt=now; lastReadAt=now; expiresAt=receipt.expiresAt; active=ticket
    }
    func load(expected: Scope, now: Int64) throws -> Grant? {
        lock.lock(); defer { lock.unlock() }
        guard let active, expected.digest==active.scope.digest else { return nil }
        guard now>=lastReadAt, Self.lifetime(receivedAt,expiresAt,now) else { invalidateLocked(); return nil }
        do {
            guard let stored=try readRecord(), stored.matches(active) else { throw Failure.invalid }
            lastReadAt=now
            return Grant(token:stored.secret,expiresAt:expiresAt)
        } catch { invalidateLocked(); throw Failure.invalid }
    }
    // Local invalidation does not delete the journal or imply remote revoke.
    func invalidate() {
        lock.lock(); defer { lock.unlock() }
        invalidateLocked()
    }
    func invalidate(_ ticket: Activation) {
        lock.lock(); defer { lock.unlock() }
        if pending === ticket || active === ticket { invalidateLocked() }
    }
    private func invalidateLocked() { pending=nil; active=nil }
    // Only trusted native lifecycle uses the configured build origin. Restart
    // has no active/pending memory and can only obtain exact release authority.
    func prepareRelease(origin: String) throws -> Release? {
        try StepsClaimCodec.requireOrigin(origin)
        lock.lock(); defer { lock.unlock() }
        guard pending==nil,active==nil else { throw Failure.invalid }
        let originHash=StepsClaimCodec.sha256(origin)
        if let release {
            guard release.originHash==originHash else { throw Failure.invalid }
            return release
        }
        guard let stored=try readRecord() else { return nil }
        guard stored.originHash==originHash else { throw Failure.invalid }
        let ticket=Release(token:stored.secret,originHash:stored.originHash)
        release=ticket
        return ticket
    }
    // Timeout/cancel/503 retains the journal. Clear only on the exact affirmative
    // receipt; if cleanup fails, the same acknowledgement may retry cleanup.
    func confirmRelease(_ ticket: Release, receipt: StepsGrantControl.ReleaseReceipt) throws {
        lock.lock(); defer { lock.unlock() }
        guard release === ticket, receipt.matches(originHash:ticket.originHash,tokenHash:ticket.tokenHash)
        else { throw Failure.invalid }
        try storage.clear()
        release=nil
    }
}
