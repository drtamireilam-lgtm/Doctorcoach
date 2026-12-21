import Foundation

// Synthetic pure policy test. No Keychain, session or actual health data.
@main struct StepsGrantVaultPolicy {
    final class Memory: StepsGrantVault.Storage {
        var bytes: Data?
        var failClear=false, failWrite=false, failRead=false
        func read() throws -> Data? {
            if failRead { throw StepsGrantVault.Failure.invalid }
            return bytes
        }
        func write(_ value: Data) throws {
            guard bytes==nil else { throw StepsGrantVault.Failure.invalid }
            bytes=value
            if failWrite { throw StepsGrantVault.Failure.invalid }
        }
        func clear() throws {
            if failClear { throw StepsGrantVault.Failure.invalid }
            bytes=nil
        }
    }
    static func main() throws {
        let origin="https://isolated.example", otherOrigin="https://other.example", session=String(repeating:"1",count:64)
        let connection="11111111-1111-1111-1111-111111111111", generation="22222222-2222-2222-2222-222222222222"
        let now: Int64=1700000000000
        let m=Memory(), vault=StepsGrantVault(storage:m)
        var checks=0
        func check(_ value: Bool) {
            precondition(value,"Grant policy check \(checks+1)")
            checks+=1
        }
        func denied(_ action: () throws -> Void) {
            do { try action(); check(false) } catch { check(true) }
        }
        func scope(_ o:String?=nil,_ owner:String="synthetic-owner",_ s:String?=nil,_ c:String?=nil,_ g:String?=nil) throws -> StepsGrantVault.Scope {
            try StepsGrantVault.Scope.verified(origin:o ?? origin,owner:owner,sessionHash:s ?? session,connection:c ?? connection,generation:g ?? generation)
        }
        let owner=try scope(), other=try scope(origin,"other")
        func issue(_ ticket: StepsGrantVault.Activation,_ version:Int,_ expiry:Int64,_ at:Int64?=nil,
                   _ o:String?=nil,_ hash:String?=nil) throws -> StepsGrantControl.Receipt {
            try StepsGrantControl.issuedReceipt(Data("{\"expiresAt\":\(expiry),\"version\":\(version)}".utf8),
                signedVersion:version-1,now:at ?? now,origin:o ?? origin,tokenHash:hash ?? ticket.tokenHash)
        }
        func released(_ ticket: StepsGrantVault.Release,_ o:String?=nil,_ token:String?=nil) throws -> StepsGrantControl.ReleaseReceipt {
            try StepsGrantControl.releasedReceipt(Data(#"{"revoked":true}"#.utf8),origin:o ?? origin,token:token ?? ticket.token)
        }
        func release(_ v:StepsGrantVault) throws {
            v.invalidate()
            let ticket=try v.prepareRelease(origin:origin)!
            check(!String(reflecting:ticket).contains(ticket.token))
            try v.confirmRelease(ticket,receipt:released(ticket))
            check(try v.prepareRelease(origin:origin)==nil)
        }
        check(try vault.load(expected:owner,now:now)==nil && vault.prepareRelease(origin:origin)==nil)
        denied { _=try scope("http://isolated.example") }
        denied { _=try scope(origin,"bad\rname") }
        denied { _=try vault.begin(scope:owner,signedVersion:1,now:now,confirmed:false) }
        denied { _=try vault.begin(scope:owner,signedVersion:2147483647,now:now,confirmed:true) }
        let first=try vault.begin(scope:owner,signedVersion:1,now:now,confirmed:true)
        check(try m.bytes != nil && m.bytes!.count<=256 && vault.load(expected:owner,now:now)==nil)
        check(!String(data:m.bytes!,encoding:.utf8)!.contains("synthetic-owner"))
        check(!String(reflecting:first).contains(first.tokenHash))
        denied { _=try vault.prepareRelease(origin:origin) }
        denied { _=try vault.begin(scope:other,signedVersion:1,now:now,confirmed:true) }

        // Synthetic process replacement, not two simultaneous singleton instances.
        let restart=StepsGrantVault(storage:m)
        check(try restart.load(expected:owner,now:now)==nil)
        denied { _=try restart.prepareRelease(origin:otherOrigin) }
        denied { _=try restart.begin(scope:other,signedVersion:1,now:now+9000000,confirmed:true) }
        let cancellation=try restart.prepareRelease(origin:origin)!
        check(StepsClaimCodec.sha256(cancellation.token)==first.tokenHash)
        check(try cancellation.tokenFor(origin:origin)==cancellation.token)
        denied { _=try cancellation.tokenFor(origin:otherOrigin) }
        check(try restart.prepareRelease(origin:origin) === cancellation)
        denied { try restart.confirmRelease(cancellation,receipt:released(cancellation,otherOrigin)) }
        denied { try restart.confirmRelease(cancellation,receipt:released(cancellation,nil,"dcsteps_"+String(repeating:"b",count:64))) }
        check(try m.bytes != nil && restart.load(expected:owner,now:now)==nil)
        try restart.confirmRelease(cancellation,receipt:released(cancellation))
        check(m.bytes==nil)

        let next=StepsGrantVault(storage:m)
        let second=try next.begin(scope:owner,signedVersion:1,now:now,confirmed:true)
        check(second.tokenHash != first.tokenHash)
        try next.commit(second,current:owner,receipt:issue(second,2,now+3600000),now:now)
        let grant=try next.load(expected:owner,now:now)!
        check(StepsClaimCodec.sha256(grant.token)==second.tokenHash)
        check(!String(reflecting:grant).contains(grant.token))
        let wrongScopes=try [other,scope(otherOrigin),scope(origin,"synthetic-owner",String(repeating:"2",count:64)),
            scope(origin,"synthetic-owner",session,generation,generation),scope(origin,"synthetic-owner",session,connection,connection)]
        for wrong in wrongScopes { check(try next.load(expected:wrong,now:now-1)==nil) }
        check(try next.load(expected:owner,now:now) != nil)
        denied { try next.commit(second,current:owner,receipt:issue(second,2,now+100),now:now) }
        check(try next.load(expected:owner,now:now+1) != nil)
        next.invalidate(first)
        check(try next.load(expected:owner,now:now+1) != nil)
        check(try next.load(expected:owner,now:now)==nil && m.bytes != nil)
        check(try next.load(expected:owner,now:now+2)==nil)
        let oldRelease=try next.prepareRelease(origin:origin)!
        try next.confirmRelease(oldRelease,receipt:released(oldRelease))
        let third=try next.begin(scope:owner,signedVersion:2,now:now,confirmed:true)
        denied { try next.confirmRelease(oldRelease,receipt:released(oldRelease)) }
        try next.commit(third,current:owner,receipt:issue(third,3,now+100),now:now)
        check(try next.load(expected:owner,now:now+100)==nil && m.bytes != nil)
        try release(next)

        for kind in 0..<6 {
            let ticket=try next.begin(scope:owner,signedVersion:2,now:now,confirmed:true)
            denied {
                let receipt: StepsGrantControl.Receipt
                switch kind {
                case 0: receipt=try issue(ticket,4,now+100)
                case 1: receipt=try issue(ticket,3,now+100,nil,otherOrigin)
                case 2: receipt=try issue(ticket,3,now+100,nil,nil,String(repeating:"0",count:64))
                case 3: receipt=try StepsGrantControl.receipt(Data("{\"expiresAt\":\(now+100),\"version\":3}".utf8),signedVersion:2,now:now)
                default: receipt=try issue(ticket,3,now+100000)
                }
                try next.commit(ticket,current:kind==4 ? other : owner,receipt:receipt,now:kind==5 ? now+60001 : now)
            }
            check(try next.load(expected:owner,now:now)==nil && m.bytes != nil)
            denied { try next.commit(ticket,current:owner,receipt:issue(ticket,3,now+100),now:now) }
            try release(next)
        }
        let late=try next.begin(scope:owner,signedVersion:2,now:now,confirmed:true)
        next.invalidate(late)
        denied { try next.commit(late,current:owner,receipt:issue(late,3,now+100),now:now) }
        try release(next)

        let committed=try next.begin(scope:owner,signedVersion:3,now:now,confirmed:true)
        try next.commit(committed,current:owner,receipt:issue(committed,4,now+100),now:now)
        let afterDeath=StepsGrantVault(storage:m)
        check(try afterDeath.load(expected:owner,now:now)==nil)
        let durable=try afterDeath.prepareRelease(origin:origin)!
        check(StepsClaimCodec.sha256(durable.token)==committed.tokenHash)
        m.failClear=true
        denied { try afterDeath.confirmRelease(durable,receipt:released(durable)) }
        denied { _=try afterDeath.begin(scope:owner,signedVersion:4,now:now,confirmed:true) }
        check(try afterDeath.prepareRelease(origin:origin) === durable && m.bytes != nil)
        m.failClear=false
        try afterDeath.confirmRelease(durable,receipt:released(durable))
        check(m.bytes==nil)

        m.failWrite=true
        denied { _=try afterDeath.begin(scope:owner,signedVersion:4,now:now,confirmed:true) }
        check(try m.bytes != nil && afterDeath.load(expected:owner,now:now)==nil)
        m.failWrite=false
        try release(afterDeath)
        let readFailure=try afterDeath.begin(scope:owner,signedVersion:4,now:now,confirmed:true)
        try afterDeath.commit(readFailure,current:owner,receipt:issue(readFailure,5,now+100),now:now)
        m.failRead=true
        denied { _=try afterDeath.load(expected:owner,now:now) }
        m.failRead=false
        check(try afterDeath.load(expected:owner,now:now)==nil && m.bytes != nil)
        try release(afterDeath)
        m.bytes=Data("legacy or corrupted".utf8)
        denied { _=try afterDeath.prepareRelease(origin:origin) }
        denied { _=try afterDeath.begin(scope:owner,signedVersion:4,now:now,confirmed:true) }
        check(m.bytes != nil)
        print("Synthetic Swift release-journal policy: \(checks) assertions passed")
    }
}
