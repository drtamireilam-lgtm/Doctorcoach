import Foundation

// Synthetic pure policy test, no Keychain or actual health data.
@main struct StepsGrantVaultPolicy {
    final class Memory: StepsGrantVault.Storage {
        var bytes: Data?
        var failClear=false
        var failWrite=false
        func read() throws -> Data? { bytes }
        func write(_ value: Data) throws {
            bytes=value
            if failWrite { throw StepsGrantVault.Failure.invalid }
        }
        func clear() throws {
            if failClear { throw StepsGrantVault.Failure.invalid }
            bytes=nil
        }
    }
    static func main() throws {
        let origin="https://isolated.example", session=String(repeating: "1", count: 64)
        let connection="11111111-1111-1111-1111-111111111111", generation="22222222-2222-2222-2222-222222222222"
        let token="dcsteps_"+String(repeating: "a", count: 64), now: Int64=1700000000000
        let hash=StepsClaimCodec.sha256(token)
        let m=Memory(), vault=StepsGrantVault(storage: m)
        var checks=0
        func check(_ value: Bool) {
            precondition(value, "Grant policy check \(checks+1)")
            checks += 1
        }
        func denied(_ action: () throws -> Void) {
            do { try action(); check(false) } catch { check(true) }
        }
        func scope(_ o: String?=nil, _ owner: String="synthetic-owner", _ s: String?=nil,
                   _ c: String?=nil, _ g: String?=nil) throws -> StepsGrantVault.Scope {
            try StepsGrantVault.Scope.verified(origin: o ?? origin, owner: owner, sessionHash: s ?? session, connection: c ?? connection, generation: g ?? generation)
        }
        let owner=try scope()
        check(try vault.load(expected: owner, now: now)==nil)
        denied { _ = try scope("http://isolated.example") }
        denied { _ = try vault.begin(scope: owner, signedVersion: 1, tokenHash: hash, now: now, confirmed: false) }
        func begin(_ version: Int) throws -> StepsGrantVault.Activation {
            try vault.begin(scope: owner, signedVersion: version, tokenHash: hash, now: now, confirmed: true)
        }
        func commit(_ ticket: StepsGrantVault.Activation, _ version: Int, _ expiry: Int64, _ received: Int64?=nil, _ secret: String?=nil) throws {
            try vault.commit(ticket, secret: secret ?? token, receiptVersion: version, expiresAt: expiry, now: received ?? now)
        }
        let first=try begin(1)
        check(try m.bytes==nil && vault.load(expected: owner, now: now)==nil)
        try commit(first,2,now+3600000)
        check(try vault.load(expected: owner, now: now)?.token==token)
        check(try !String(describing: vault.load(expected: owner, now: now)!).contains(token))
        check(!String(reflecting: first).contains(hash))
        check(!String(data: m.bytes!, encoding: .utf8)!.contains("synthetic-owner"))
        let wrongScopes=try [scope(origin,"other"),scope("https://other.example"),
            scope(origin,"synthetic-owner",String(repeating: "2", count: 64)),
            scope(origin,"synthetic-owner",session,generation,generation),
            scope(origin,"synthetic-owner",session,connection,connection)]
        for wrong in wrongScopes { check(try vault.load(expected: wrong, now: now-1)==nil) }
        check(try vault.load(expected: owner, now: now) != nil)
        denied { try commit(first,2,now+100) }
        check(try vault.load(expected: owner, now: now) != nil)
        check(try StepsGrantVault(storage: m).load(expected: owner, now: now+1) != nil)
        check(try vault.load(expected: owner, now: now+3600000)==nil && m.bytes==nil)
        let stale=try begin(2)
        try vault.clear()
        denied { try commit(stale,3,now+1) }
        let superseded=try begin(2), current=try begin(2)
        denied { try commit(superseded,3,now+1) }
        try commit(current,3,now+100)
        check(try vault.load(expected: owner, now: now-1)==nil && m.bytes==nil)
        let wrongVersion=try begin(4)
        denied { try commit(wrongVersion,4,now+100) }
        denied { try commit(wrongVersion,5,now+100) }
        let wrongToken=try begin(4)
        denied { try commit(wrongToken,5,now+100,now,"dcsteps_"+String(repeating: "b",count: 64)) }
        let late=try begin(4)
        denied { try commit(late,5,now+100000,now+60001) }
        let excessive=try begin(4)
        denied { try commit(excessive,5,now+3600001) }
        let expired=try begin(4)
        denied { try commit(expired,5,now) }
        let partial=try begin(4)
        m.failWrite=true
        denied { try commit(partial,5,now+100) }
        check(try m.bytes==nil && vault.load(expected: owner, now: now)==nil)
        m.failWrite=false
        let valid=try begin(4)
        try commit(valid,5,now+100)
        m.failClear=true
        denied { try vault.clear() }
        check(try vault.load(expected: owner, now: now)==nil)
        m.failClear=false
        try vault.clear()
        check(m.bytes==nil)
        m.bytes=Data(repeating: 0,count: 300)
        check(try vault.load(expected: owner, now: now)==nil && m.bytes==nil)
        m.bytes=Data("malformed".utf8)
        check(try vault.load(expected: owner, now: now)==nil && m.bytes==nil)
        print("Synthetic Swift grant-vault policy: \(checks) assertions passed")
    }
}
