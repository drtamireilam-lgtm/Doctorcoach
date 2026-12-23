import Foundation
import CryptoKit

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
        let origin="https://isolated.example", otherOrigin="https://other.example", session="70030948bb899933eaf8ac47c88cbaff71b2b61addbb0854cccf67bf0473af53"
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
        struct Started {
            let issue: StepsGrantVault.Issue
            let tokenHash: String
            let version: Int
        }
        func issue(_ ticket: Started,_ version:Int,_ expiry:Int64,_ at:Int64?=nil,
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
        func legacyContext(_ version:Int,_ useOther:Bool) throws -> StepsContextPolicy.Context {
            let cookie=connection+generation, name=useOther ? "other" : "synthetic-owner"
            let t=try StepsContextPolicy.Ticket(origin:origin,cookie:cookie,monotonic:1,live:true)
            let json=Data("""
            {"ownerId":"\(name)","platform":"healthkit","connectionId":"\(connection)","generation":"\(generation)","version":\(version),"revision":3,"consentRevision":"steps-background-v1"}
            """.utf8)
            return try t.accept(cookie:cookie,monotonic:1,live:true,data:json)
        }
        func start(_ vault:StepsGrantVault,_ version:Int,_ time:Int64,_ confirmed:Bool,_ useOther:Bool=false) throws -> Started {
            let c=try legacyContext(version,useOther)
            let ticket=try vault.beginIssue(context:c,now:time,confirmed:confirmed)
            let signing=try vault.prepareSigning(ticket,current:c,now:time,confirmed:confirmed)
            let proof=try vault.finishSigning(signing,signature:String(repeating:"b",count:128),now:time)
            let wire=try vault.authorizeDispatch(proof,origin:origin,cookie:connection+generation,current:c,now:time)
            return Started(issue:ticket,tokenHash:wire.tokenHash,version:version)
        }
        func startBackground(_ vault:StepsGrantVault,_ version:Int,_ time:Int64,_ useOther:Bool,
                             _ review:StepsGrantVault.BackgroundReview) throws -> Started {
            let c=try legacyContext(version,useOther)
            let ticket=try vault.beginBackgroundIssue(review,current:c,wall:time,mono:1000,live:true,confirmed:true)
            let signing=try vault.prepareSigning(ticket,current:c,now:time,confirmed:true)
            let proof=try vault.finishSigning(signing,signature:String(repeating:"b",count:128),now:time)
            let wire=try vault.authorizeDispatch(proof,origin:origin,cookie:connection+generation,current:c,now:time)
            return Started(issue:ticket,tokenHash:wire.tokenHash,version:version)
        }
        func finish(_ vault:StepsGrantVault,_ ticket:Started,_ useOther:Bool,_ receipt:StepsGrantControl.Receipt,_ time:Int64) throws {
            try vault.commitIssue(ticket.issue,current:legacyContext(ticket.version+1,useOther),receipt:receipt,now:time)
        }
        check(try vault.load(expected:owner,now:now)==nil && vault.prepareRelease(origin:origin)==nil)
        denied { _=try scope("http://isolated.example") }
        denied { _=try scope(origin,"bad\rname") }
        denied { _=try start(vault,1,now,false) }
        denied { _=try start(vault,2147483647,now,true) }
        let first=try start(vault,1,now,true)
        check(try m.bytes != nil && m.bytes!.count<=256 && vault.load(expected:owner,now:now)==nil)
        check(!String(data:m.bytes!,encoding:.utf8)!.contains("synthetic-owner"))
        check(!String(reflecting:first.issue).contains(first.tokenHash))
        denied { _=try vault.prepareRelease(origin:origin) }
        denied { _=try start(vault,1,now,true,true) }

        // Synthetic process replacement, not two simultaneous singleton instances.
        let restart=StepsGrantVault(storage:m)
        check(try restart.load(expected:owner,now:now)==nil)
        denied { _=try restart.prepareRelease(origin:otherOrigin) }
        denied { _=try start(restart,1,now+9000000,true,true) }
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
        let second=try start(next,1,now,true)
        check(second.tokenHash != first.tokenHash)
        try finish(next,second,false,issue(second,2,now+3600000),now)
        let grant=try next.load(expected:owner,now:now)!
        check(StepsClaimCodec.sha256(grant.token)==second.tokenHash)
        check(!String(reflecting:grant).contains(grant.token))
        let wrongScopes=try [other,scope(otherOrigin),scope(origin,"synthetic-owner",String(repeating:"2",count:64)),
            scope(origin,"synthetic-owner",session,generation,generation),scope(origin,"synthetic-owner",session,connection,connection)]
        for wrong in wrongScopes { check(try next.load(expected:wrong,now:now-1)==nil) }
        check(try next.load(expected:owner,now:now) != nil)
        denied { try finish(next,second,false,issue(second,2,now+100),now) }
        check(try next.load(expected:owner,now:now+1) != nil)
        next.invalidateIssue(first.issue)
        check(try next.load(expected:owner,now:now+1) != nil)
        check(try next.load(expected:owner,now:now)==nil && m.bytes != nil)
        check(try next.load(expected:owner,now:now+2)==nil)
        let oldRelease=try next.prepareRelease(origin:origin)!
        try next.confirmRelease(oldRelease,receipt:released(oldRelease))
        let third=try start(next,2,now,true)
        denied { try next.confirmRelease(oldRelease,receipt:released(oldRelease)) }
        try finish(next,third,false,issue(third,3,now+100),now)
        check(try next.load(expected:owner,now:now+100)==nil && m.bytes != nil)
        try release(next)

        for kind in 0..<6 {
            let ticket=try start(next,2,now,true)
            denied {
                let receipt: StepsGrantControl.Receipt
                switch kind {
                case 0: receipt=try issue(ticket,4,now+100)
                case 1: receipt=try issue(ticket,3,now+100,nil,otherOrigin)
                case 2: receipt=try issue(ticket,3,now+100,nil,nil,String(repeating:"0",count:64))
                case 3: receipt=try StepsGrantControl.receipt(Data("{\"expiresAt\":\(now+100),\"version\":3}".utf8),signedVersion:2,now:now)
                default: receipt=try issue(ticket,3,now+100000)
                }
                try finish(next,ticket,kind==4,receipt,kind==5 ? now+60001 : now)
            }
            check(try next.load(expected:owner,now:now)==nil && m.bytes != nil)
            denied { try finish(next,ticket,false,issue(ticket,3,now+100),now) }
            try release(next)
        }
        let late=try start(next,2,now,true)
        next.invalidateIssue(late.issue)
        denied { try finish(next,late,false,issue(late,3,now+100),now) }
        try release(next)

        let committed=try start(next,3,now,true)
        try finish(next,committed,false,issue(committed,4,now+100),now)
        let afterDeath=StepsGrantVault(storage:m)
        check(try afterDeath.load(expected:owner,now:now)==nil)
        let durable=try afterDeath.prepareRelease(origin:origin)!
        check(StepsClaimCodec.sha256(durable.token)==committed.tokenHash)
        m.failClear=true
        denied { try afterDeath.confirmRelease(durable,receipt:released(durable)) }
        denied { _=try start(afterDeath,4,now,true) }
        check(try afterDeath.prepareRelease(origin:origin) === durable && m.bytes != nil)
        m.failClear=false
        try afterDeath.confirmRelease(durable,receipt:released(durable))
        check(m.bytes==nil)

        m.failWrite=true
        denied { _=try start(afterDeath,4,now,true) }
        check(try m.bytes != nil && afterDeath.load(expected:owner,now:now)==nil)
        m.failWrite=false
        try release(afterDeath)
        let readFailure=try start(afterDeath,4,now,true)
        try finish(afterDeath,readFailure,false,issue(readFailure,5,now+100),now)
        m.failRead=true
        denied { _=try afterDeath.load(expected:owner,now:now) }
        m.failRead=false
        check(try afterDeath.load(expected:owner,now:now)==nil && m.bytes != nil)
        try release(afterDeath)
        m.bytes=Data("legacy or corrupted".utf8)
        denied { _=try afterDeath.prepareRelease(origin:origin) }
        denied { _=try start(afterDeath,4,now,true) }
        check(m.bytes != nil)
        // Exact journal-to-signature-to-wire lifecycle (synthetic context, software
        // key only). The real signer and TLS transports compile in separate gates.
        let cookie=connection+generation, otherCookie=generation+connection
        let signature=String(repeating:"b",count:128)
        func context(_ version:Int=10,_ revision:Int=3,_ o:String?=nil,_ name:String="synthetic-owner",
                     _ sid:String?=nil,_ c:String?=nil,_ g:String?=nil) throws -> StepsContextPolicy.Context {
            let actualCookie=sid ?? cookie
            let t=try StepsContextPolicy.Ticket(origin:o ?? origin,cookie:actualCookie,monotonic:1,live:true)
            let content=Data("""
            {"ownerId":"\(name)","platform":"healthkit","connectionId":"\(c ?? connection)","generation":"\(g ?? generation)","version":\(version),"revision":\(revision),"consentRevision":"steps-background-v1"}
            """.utf8)
            return try t.accept(cookie:actualCookie,monotonic:1,live:true,data:content)
        }
        let initial=try context(), fresh=try context(), committedContext=try context(11)
        let expected=try scope(origin,"synthetic-owner",StepsClaimCodec.sha256(cookie))
        let changed=try [context(10,3,otherOrigin),context(10,3,nil,"other"),
                         context(10,3,nil,"synthetic-owner",otherCookie),
                         context(10,3,nil,"synthetic-owner",nil,generation,generation),
                         context(10,3,nil,"synthetic-owner",nil,connection,connection),
                         context(11),context(10,4)]
        let mem=Memory(), bound=StepsGrantVault(storage:mem)
        func journalDigest() -> String {
            StepsClaimCodec.sha256(String(data:mem.bytes!,encoding:.utf8)!.components(separatedBy:"\n").last!)
        }
        func boundReceipt(_ digest:String) throws -> StepsGrantControl.Receipt {
            try StepsGrantControl.issuedReceipt(Data("{\"expiresAt\":\(now+1000),\"version\":11}".utf8),
                signedVersion:10,now:now,origin:origin,tokenHash:digest)
        }
        denied { _=try bound.beginIssue(context:initial,now:now,confirmed:false) }
        check(mem.bytes==nil)
        let exact=try bound.beginIssue(context:initial,now:now,confirmed:true), digest=journalDigest()
        let signing=try bound.prepareSigning(exact,current:fresh,now:now+1,confirmed:true)
        let canonical=try StepsClaimCodec.bytes(origin:origin,sessionHash:initial.sessionHash,connection:connection,
            generation:generation,version:10,tokenHash:digest,deadline:now+30001,now:now+1)
        check(signing.bytes==canonical)
        var copy=signing.bytes; copy[0]=0
        check(signing.bytes==canonical)
        let key=P256.Signing.PrivateKey()
        let proofSignature=try key.signature(for:signing.bytes)
        check(key.publicKey.isValidSignature(proofSignature,for:canonical))
        let sig=StepsClaimCodec.hex(proofSignature.rawRepresentation)
        let signed=try bound.finishSigning(signing,signature:sig,now:now+2)
        let wire=try bound.authorizeDispatch(signed,origin:origin,cookie:cookie,current:fresh,now:now+3)
        let wireBody=String(data:wire.body,encoding:.utf8)!
        check(wire.tokenHash==digest && wire.version==10 && wireBody.contains(digest) && wireBody.contains(sig))
        check(!wireBody.contains(cookie) && !wireBody.contains("dcsteps_") && !wireBody.contains("synthetic-owner"))
        check(!String(reflecting:signed).contains(sig) && !String(reflecting:wire).contains(digest))
        let ack=try boundReceipt(digest)
        try bound.commitIssue(exact,current:committedContext,receipt:ack,now:now+4)
        check(try StepsClaimCodec.sha256(bound.load(expected:expected,now:now+5)!.token)==digest)
        denied { try bound.commitIssue(exact,current:committedContext,receipt:ack,now:now+6) }
        check(try bound.load(expected:expected,now:now+6) != nil)
        bound.invalidate()
        let exactRelease=try bound.prepareRelease(origin:origin)!
        check(StepsClaimCodec.sha256(exactRelease.token)==digest)
        try bound.confirmRelease(exactRelease,receipt:released(exactRelease))
        for wrong in changed {
            let attempt=try bound.beginIssue(context:initial,now:now,confirmed:true)
            denied { _=try bound.prepareSigning(attempt,current:wrong,now:now,confirmed:true) }
            check(try mem.bytes != nil && bound.load(expected:expected,now:now)==nil)
            try release(bound)
        }
        for wrong in changed {
            let attempt=try bound.beginIssue(context:initial,now:now,confirmed:true)
            let proof=try bound.finishSigning(bound.prepareSigning(attempt,current:initial,now:now,confirmed:true),signature:signature,now:now)
            denied { _=try bound.authorizeDispatch(proof,origin:origin,cookie:cookie,current:wrong,now:now) }
            try release(bound)
        }
        for wrong in try [initial,context(12),context(11,4),context(11,3,nil,"other")] {
            let attempt=try bound.beginIssue(context:initial,now:now,confirmed:true)
            let proof=try bound.finishSigning(bound.prepareSigning(attempt,current:initial,now:now,confirmed:true),signature:signature,now:now)
            let dispatch=try bound.authorizeDispatch(proof,origin:origin,cookie:cookie,current:initial,now:now)
            let receipt=try boundReceipt(dispatch.tokenHash)
            denied { try bound.commitIssue(attempt,current:wrong,receipt:receipt,now:now) }
            check(try bound.load(expected:expected,now:now)==nil)
            try release(bound)
        }
        let unissued=try bound.beginIssue(context:initial,now:now,confirmed:true)
        let unissuedReceipt=try boundReceipt(journalDigest())
        denied { try bound.commitIssue(unissued,current:committedContext,receipt:unissuedReceipt,now:now) }
        try release(bound)
        let stale=try bound.beginIssue(context:initial,now:now,confirmed:true)
        let oldSigning=try bound.prepareSigning(stale,current:initial,now:now,confirmed:true)
        bound.invalidateIssue(stale); try release(bound)
        let replacement=try bound.beginIssue(context:initial,now:now,confirmed:true)
        denied { _=try bound.finishSigning(oldSigning,signature:signature,now:now) }
        let replacementProof=try bound.finishSigning(bound.prepareSigning(replacement,current:initial,now:now,confirmed:true),signature:signature,now:now)
        let unexpectedVault=StepsGrantVault(storage:Memory())
        denied { _=try unexpectedVault.authorizeDispatch(replacementProof,origin:origin,cookie:cookie,current:initial,now:now) }
        _=try bound.authorizeDispatch(replacementProof,origin:origin,cookie:cookie,current:initial,now:now)
        denied { _=try bound.authorizeDispatch(replacementProof,origin:origin,cookie:cookie,current:initial,now:now) }
        try release(bound)
        let expiring=try bound.beginIssue(context:initial,now:now,confirmed:true)
        let expiredSigning=try bound.prepareSigning(expiring,current:initial,now:now,confirmed:true)
        denied { _=try bound.finishSigning(expiredSigning,signature:signature,now:now+30000) }
        try release(bound)
        let rollback=try bound.beginIssue(context:initial,now:now,confirmed:true)
        let rollbackSigning=try bound.prepareSigning(rollback,current:initial,now:now+10,confirmed:true)
        denied { _=try bound.finishSigning(rollbackSigning,signature:signature,now:now+9) }
        try release(bound)
        let unreadable=try bound.beginIssue(context:initial,now:now,confirmed:true)
        let unreadableProof=try bound.finishSigning(bound.prepareSigning(unreadable,current:initial,now:now,confirmed:true),signature:signature,now:now)
        mem.failRead=true
        denied { _=try bound.authorizeDispatch(unreadableProof,origin:origin,cookie:cookie,current:initial,now:now) }
        mem.failRead=false; try release(bound)
        // Native foreground stop/recovery is exclusive and retains the exact
        // journal on cancellation, bad acknowledgements and cleanup failure.
        let rm=Memory(), rv=StepsGrantVault(storage:rm)
        denied { _=try rv.beginRecovery(origin:origin,confirmed:false) }
        check(try rv.beginRecovery(origin:origin,confirmed:true)==nil)
        let ra=try start(rv,1,now,true)
        try finish(rv,ra,false,issue(ra,2,now+1000),now)
        denied { _=try rv.beginRecovery(origin:origin,confirmed:false) }
        check(try rv.load(expected:owner,now:now) != nil)
        let recovery=try rv.beginRecovery(origin:origin,confirmed:true)!
        check(try rv.load(expected:owner,now:now)==nil)
        check(StepsClaimCodec.sha256(recovery.release.token)==ra.tokenHash)
        denied { _=try rv.beginRecovery(origin:origin,confirmed:true) }
        denied { _=try rv.prepareRelease(origin:origin) }
        denied { try rv.confirmRelease(recovery.release,receipt:released(recovery.release)) }
        denied { _=try start(rv,2,now,true) }
        rv.abandonRecovery(recovery)
        check(rm.bytes != nil)
        let retry=try rv.beginRecovery(origin:origin,confirmed:true)!
        check(retry !== recovery && retry.release === recovery.release)
        rv.abandonRecovery(recovery)
        denied { try rv.finishRecovery(recovery,receipt:released(recovery.release)) }
        denied { try rv.finishRecovery(retry,receipt:released(retry.release,otherOrigin)) }
        rm.failClear=true
        denied { try rv.finishRecovery(retry,receipt:released(retry.release)) }
        check(rm.bytes != nil)
        rv.abandonRecovery(retry)
        rm.failClear=false
        let retry2=try rv.beginRecovery(origin:origin,confirmed:true)!
        check(retry2.release === recovery.release)
        try rv.finishRecovery(retry2,receipt:released(retry2.release))
        check(try rm.bytes==nil && rv.beginRecovery(origin:origin,confirmed:true)==nil)
        let rp=try start(rv,2,now,true)
        let stop=try rv.beginRecovery(origin:origin,confirmed:true)!
        denied { try finish(rv,rp,false,issue(rp,3,now+1000),now) }
        rv.abandonRecovery(stop)
        let rr=StepsGrantVault(storage:rm) // replacement process, not concurrent
        denied { _=try rr.beginRecovery(origin:otherOrigin,confirmed:true) }
        let recovered=try rr.beginRecovery(origin:origin,confirmed:true)!
        check(StepsClaimCodec.sha256(recovered.release.token)==rp.tokenHash)
        try rr.finishRecovery(recovered,receipt:released(recovered.release))
        rm.failRead=true
        denied { _=try rr.beginRecovery(origin:origin,confirmed:true) }
        rm.failRead=false
        check(try rr.beginRecovery(origin:origin,confirmed:true)==nil)
        // Actual vault + staged lifecycle root, synthetic storage only.
        let am=Memory(), av=StepsGrantVault(storage:am)
        let root=StepsContextCancellation(), seq=StepsContextCancellation.Sequence(root:root)
        let pending=try av.beginIssue(context:legacyContext(1,false),now:now,confirmed:true)
        root.cancel()
        check(!seq.arm { av.invalidateIssue(pending) })
        denied { _=try av.prepareSigning(pending,current:legacyContext(1,false),now:now,confirmed:true) }
        check(try av.load(expected:owner,now:now)==nil && av.prepareRelease(origin:origin) != nil && am.bytes != nil)
        try release(av)
        let activeRoot=StepsContextCancellation(), activeSeq=StepsContextCancellation.Sequence(root:activeRoot)
        let active=try start(av,2,now,true)
        check(activeSeq.arm { av.invalidateIssue(active.issue) })
        try finish(av,active,false,issue(active,3,now+1000),now)
        check(try av.load(expected:owner,now:now) != nil)
        activeRoot.cancel()
        check(try av.load(expected:owner,now:now)==nil && am.bytes != nil)
        try release(av)
        let oldRoot=StepsContextCancellation(), oldSeq=StepsContextCancellation.Sequence(root:oldRoot)
        let oldActivation=try start(av,3,now,true)
        check(oldSeq.arm { av.invalidateIssue(oldActivation.issue) })
        try release(av)
        let newGrant=try start(av,4,now,true)
        try finish(av,newGrant,false,issue(newGrant,5,now+1000),now)
        oldRoot.cancel()
        check(try av.load(expected:owner,now:now) != nil)
        try release(av)
        // Vault-owned retry belongs only to the exact active activation. No
        // payload is added to the protected journal, and restart is release-only.
        do {
            let sm=Memory(), sv=StepsGrantVault(storage:sm)
            check(try sv.snapshotRetry(expected:owner,wall:now,mono:1000)==nil)
            let sg=try start(sv,1,now,true)
            check(try sv.snapshotRetry(expected:owner,wall:now,mono:1000)==nil)
            try finish(sv,sg,false,issue(sg,2,now+3600000),now)
            let sq=try sv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            check(try sv.snapshotRetry(expected:owner,wall:now,mono:1000) === sq)
            let sr=try sq.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now,mono:1000)
            check(sr.revision==4)
            check(try !sv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:sr,claim:false,wall:now,mono:1000))
            check(try sv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:sr,claim:true,wall:now,mono:1000))
            check(try !sv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:sr,claim:true,wall:now,mono:1000))
            check(try !sv.checkSnapshotRead(expected:other,pipeline:sq,ticket:sr,claim:false,wall:now,mono:1000))
            check(try sv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:sr,claim:false,wall:now,mono:1000))
            var sc=Array<Int?>(repeating:nil,count:sr.windows.count);sc[0]=42
            let journal=sm.bytes
            try sv.completeSnapshotRead(expected:owner,pipeline:sq,ticket:sr,counts:sc,wall:now+1,mono:1001)
            sm.failRead=true
            check(try !sv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:sr,claim:false,wall:now,mono:1000))
            check(try !sv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:sr,claim:true,wall:now,mono:1000))
            sv.failSnapshotRead(expected:owner,pipeline:sq,ticket:sr)
            denied { try sv.completeSnapshotRead(expected:owner,pipeline:sq,ticket:sr,counts:sc,wall:now+1,mono:1001) }
            sm.failRead=false
            check(try sv.load(expected:owner,now:now+1) != nil)
            let sa=sq.beginAttempt(wall:now+1,mono:1001)!
            denied { _=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,origin:otherOrigin,wall:now+1,mono:1001) }
            let wire=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,origin:origin,wall:now+1,mono:1001)
            check(try StepsClaimCodec.sha256(String(wire.authorizationFor(origin:origin,wall:now+1,mono:1001).dropFirst(7)))==sg.tokenHash)
            denied { _=try wire.authorizationFor(origin:otherOrigin,wall:now+1,mono:1001) }
            denied { _=try wire.authorizationFor(origin:origin,wall:now+1,mono:1001) }
            sm.failRead=true
            denied { _=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,origin:origin,wall:now+999999,mono:999999) }
            sm.failRead=false
            check(try sv.checkSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,wall:now+1,mono:1001))
            check(String(data:wire.body,encoding:.utf8)!.contains(#""revision":4"#))
            check(!String(reflecting:wire).contains("dcsteps_") && sm.bytes==journal)
            check(try sv.checkSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,wall:now+1,mono:1001))
            check(try !sv.checkSnapshotDispatch(expected:other,pipeline:sq,attempt:sa,wall:now+1,mono:1001))
            denied { try sv.acknowledgeSnapshot(expected:other,pipeline:sq,attempt:sa,response:Data(#"{"revision":4}"#.utf8),wall:now+1,mono:1001) }
            sv.failSnapshotAttempt(expected:other,pipeline:sq,attempt:sa)
            check(try sv.checkSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,wall:now+1,mono:1001))
            try sv.retrySnapshot(expected:owner,pipeline:sq,attempt:sa,wall:now+1,mono:1001)
            let sb=sq.beginAttempt(wall:now+5001,mono:6001)!
            let repeated=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:sq,attempt:sb,origin:origin,wall:now+5001,mono:6001)
            check(repeated.body==wire.body)
            sm.failRead=true
            denied { _=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,origin:origin,wall:now+999999,mono:999999) }
            check(try !sv.checkSnapshotDispatch(expected:owner,pipeline:sq,attempt:sa,wall:now+5001,mono:6001))
            denied { try sv.acknowledgeSnapshot(expected:owner,pipeline:sq,attempt:sa,response:Data(#"{"revision":4}"#.utf8),wall:now+5001,mono:6001) }
            denied { try sv.retrySnapshot(expected:owner,pipeline:sq,attempt:sa,wall:now+5001,mono:6001) }
            sv.failSnapshotAttempt(expected:owner,pipeline:sq,attempt:sa)
            sm.failRead=false
            check(try sv.checkSnapshotDispatch(expected:owner,pipeline:sq,attempt:sb,wall:now+5001,mono:6001))
            check(try sv.snapshotRetry(expected:other,wall:now+5001,mono:6001)==nil && !sq.usable(wall:now+5001,mono:6001))
            check(sb.cancellation.isCancelled)
            denied { _=try repeated.authorizationFor(origin:origin,wall:now+5001,mono:6001) }
            denied { try sq.acknowledge(sb,response:Data(#"{"revision":4}"#.utf8),wall:now+5001,mono:6001) }
            check(try sv.snapshotRetry(expected:owner,wall:now+5001,mono:6001)==nil && sm.bytes==journal)
            try release(sv)
            let replacement=try start(sv,1,now,true)
            try finish(sv,replacement,false,issue(replacement,2,now+1000),now)
            let replacementQ=try sv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            check(replacementQ !== sq)
            let replacementRead=try replacementQ.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now,mono:1000)
            check(try sv.checkSnapshotRead(expected:owner,pipeline:replacementQ,ticket:replacementRead,claim:true,wall:now,mono:1000))
            check(try !sv.checkSnapshotRead(expected:other,pipeline:sq,ticket:sr,claim:false,wall:now,mono:1000))
            check(try !sv.checkSnapshotRead(expected:owner,pipeline:replacementQ,ticket:sr,claim:false,wall:now,mono:1000))
            check(try sv.checkSnapshotRead(expected:owner,pipeline:replacementQ,ticket:replacementRead,claim:false,wall:now,mono:1000))
            denied { _=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:sq,attempt:sb,origin:origin,wall:now,mono:1000) }
            sv.failSnapshotAttempt(expected:owner,pipeline:sq,attempt:sb)
            check(try sv.checkSnapshotRead(expected:owner,pipeline:replacementQ,ticket:replacementRead,claim:false,wall:now,mono:1000))
            try replacementQ.completeRead(replacementRead,counts:sc,wall:now,mono:1000)
            let replacementAttempt=replacementQ.beginAttempt(wall:now,mono:1000)!
            _=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:replacementQ,attempt:replacementAttempt,origin:origin,wall:now,mono:1000)
            let replacementJournal=sm.bytes
            sm.failRead=true
            denied { try sv.acknowledgeSnapshot(expected:owner,pipeline:replacementQ,attempt:replacementAttempt,response:Data(#"{"revision":4}"#.utf8),wall:now,mono:1000) }
            sm.failRead=false
            check(try replacementQ.isClosed() && sv.load(expected:owner,now:now)==nil)
            check(try sv.prepareRelease(origin:origin) != nil && sm.bytes==replacementJournal)
            check(try !replacementQ.usable(wall:now,mono:1000) && sv.snapshotRetry(expected:owner,wall:now,mono:1000)==nil)
            try release(sv)
            let thirdGrant=try start(sv,1,now,true)
            try finish(sv,thirdGrant,false,issue(thirdGrant,2,now+1000),now)
            let thirdQ=try sv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            let thirdRead=try thirdQ.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now,mono:1000)
            try thirdQ.completeRead(thirdRead,counts:sc,wall:now,mono:1000)
            let thirdAttempt=thirdQ.beginAttempt(wall:now,mono:1000)!
            sv.failSnapshotAttempt(expected:owner,pipeline:thirdQ,attempt:thirdAttempt)
            check(thirdQ.isClosed() && thirdAttempt.cancellation.isCancelled)
            check(try sv.load(expected:owner,now:now)==nil && sv.prepareRelease(origin:origin) != nil)
            try release(sv)
            let reporting=try start(sv,1,now,true)
            try finish(sv,reporting,false,issue(reporting,2,now+1000),now)
            let statusQ=try sv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            let statusRead=try statusQ.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now,mono:1000)
            denied { _=try sv.prepareSnapshotStatus(expected:owner,pipeline:statusQ,ticket:statusRead,status:.error,wall:now,mono:1000) }
            check(try sv.checkSnapshotRead(expected:owner,pipeline:statusQ,ticket:statusRead,claim:true,wall:now,mono:1000))
            let status=try sv.prepareSnapshotStatus(expected:owner,pipeline:statusQ,ticket:statusRead,status:.error,wall:now,mono:1000)
            sm.failRead=true
            denied { _=try sv.prepareSnapshotStatus(expected:owner,pipeline:statusQ,ticket:statusRead,status:.error,wall:now+999999,mono:999999) }
            sm.failRead=false
            check(try sv.load(expected:owner,now:now) != nil)
            let statusJournal=sm.bytes
            let report=try sv.authorizeSnapshotDispatch(expected:owner,pipeline:statusQ,attempt:status,origin:origin,wall:now,mono:1000)
            check(report.body==Data(#"{"revision":3,"status":"error"}"#.utf8))
            check(try StepsClaimCodec.sha256(String(report.authorizationFor(origin:origin,wall:now,mono:1000).dropFirst(7)))==reporting.tokenHash)
            try sv.acknowledgeSnapshot(expected:owner,pipeline:statusQ,attempt:status,response:Data(#"{"revoked":true}"#.utf8),wall:now,mono:1000)
            check(try sv.prepareRelease(origin:origin) != nil)
            check(try sv.load(expected:owner,now:now)==nil && sm.bytes==statusJournal)
            denied { _=try start(sv,1,now,true) }
            try release(sv)
            let replacementStatus=try start(sv,1,now,true)
            try finish(sv,replacementStatus,false,issue(replacementStatus,2,now+1000),now)
            let replacementStatusQ=try sv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            sv.retireStatus(statusQ,attempt:status); sv.retireStatus(replacementStatusQ,attempt:status)
            check(try sv.snapshotRetry(expected:owner,wall:now,mono:1000) === replacementStatusQ)
            try release(sv)
            let lastGrant=try start(sv,1,now,true)
            try finish(sv,lastGrant,false,issue(lastGrant,2,now+1000),now)
            sv.invalidate()
            let restartRetry=StepsGrantVault(storage:sm)
            check(try restartRetry.snapshotRetry(expected:owner,wall:now,mono:1000)==nil && restartRetry.prepareRelease(origin:origin) != nil)
            try release(restartRetry)
        }
        // Captured OS read completion and failure are now vault-owned.
        do {
            let rm=Memory(), rv=StepsGrantVault(storage:rm), zone=TimeZone(identifier:"Asia/Jerusalem")!
            let grant=try start(rv,1,now,true)
            try finish(rv,grant,false,issue(grant,2,now+60000),now)
            let q=try rv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            let old=try q.beginRead(zone:zone,wall:now,mono:1000)
            var counts=Array<Int?>(repeating:nil,count:old.windows.count); counts[0]=42; counts[1]=0
            denied { try rv.completeSnapshotRead(expected:owner,pipeline:q,ticket:old,counts:counts,wall:now,mono:1000) }
            check(try rv.checkSnapshotRead(expected:owner,pipeline:q,ticket:old,claim:true,wall:now,mono:1000))
            try rv.completeSnapshotRead(expected:owner,pipeline:q,ticket:old,counts:counts,wall:now,mono:1000)
            let sent=q.beginAttempt(wall:now,mono:1000)!
            _=try rv.authorizeSnapshotDispatch(expected:owner,pipeline:q,attempt:sent,origin:origin,wall:now,mono:1000)
            try rv.acknowledgeSnapshot(expected:owner,pipeline:q,attempt:sent,response:Data(#"{"revision":4}"#.utf8),wall:now,mono:1000)
            let next=try q.beginRead(zone:zone,wall:now+1,mono:1001)
            check(try rv.checkSnapshotRead(expected:owner,pipeline:q,ticket:next,claim:true,wall:now+1,mono:1001))
            let journal=rm.bytes; rm.failRead=true
            check(try !rv.checkSnapshotRead(expected:owner,pipeline:q,ticket:old,claim:false,wall:now,mono:1000))
            check(try !rv.checkSnapshotRead(expected:owner,pipeline:q,ticket:next,claim:true,wall:now+999999,mono:999999))
            denied { try rv.completeSnapshotRead(expected:owner,pipeline:q,ticket:old,counts:counts,wall:now,mono:1000) }
            denied { _=try rv.prepareSnapshotStatus(expected:owner,pipeline:q,ticket:old,status:.error,wall:now,mono:1000) }
            denied { _=try rv.prepareSnapshotStatus(expected:other,pipeline:q,ticket:next,status:.error,wall:now+999999,mono:999999) }
            rv.failSnapshotRead(expected:owner,pipeline:q,ticket:old)
            rv.failSnapshotRead(expected:other,pipeline:q,ticket:next)
            rm.failRead=false
            check(try rv.checkSnapshotRead(expected:owner,pipeline:q,ticket:next,claim:false,wall:now+1,mono:1001))
            rv.failSnapshotRead(expected:owner,pipeline:q,ticket:next)
            check(try q.isClosed() && rv.load(expected:owner,now:now+1)==nil)
            check(try rv.prepareRelease(origin:origin) != nil && rm.bytes==journal)
            try release(rv)
            for storageFailure in [true,false] {
                let g=try start(rv,1,now,true)
                try finish(rv,g,false,issue(g,2,now+60000),now)
                let fresh=try rv.snapshotRetry(expected:owner,wall:now,mono:1000)!
                let ticket=try fresh.beginRead(zone:zone,wall:now,mono:1000)
                check(try rv.checkSnapshotRead(expected:owner,pipeline:fresh,ticket:ticket,claim:true,wall:now,mono:1000))
                let saved=rm.bytes; rm.failRead=storageFailure
                denied { try rv.completeSnapshotRead(expected:owner,pipeline:fresh,ticket:ticket,counts:storageFailure ? counts : [],wall:now,mono:1000) }
                rm.failRead=false
                check(fresh.isClosed() && fresh.beginAttempt(wall:now,mono:1000)==nil)
                check(try rv.load(expected:owner,now:now)==nil && rv.prepareRelease(origin:origin) != nil)
                check(rm.bytes==saved)
                try release(rv)
            }
            let sg=try start(rv,1,now,true)
            try finish(rv,sg,false,issue(sg,2,now+60000),now)
            let sq=try rv.snapshotRetry(expected:owner,wall:now,mono:1000)!
            let st=try sq.beginRead(zone:zone,wall:now,mono:1000)
            check(try rv.checkSnapshotRead(expected:owner,pipeline:sq,ticket:st,claim:true,wall:now,mono:1000))
            let exactJournal=rm.bytes; rm.failRead=true
            denied { _=try rv.prepareSnapshotStatus(expected:owner,pipeline:sq,ticket:st,status:.error,wall:now,mono:1000) }
            rm.failRead=false
            check(try sq.isClosed() && rv.load(expected:owner,now:now)==nil && rv.prepareRelease(origin:origin) != nil)
            check(rm.bytes==exactJournal)
            try release(rv)
        }
        // A lifecycle owner is minted only for the committed issue and can
        // cancel its exact sender, without touching a replacement account.
        do {
            let em=Memory(), ev=StepsGrantVault(storage:em)
            let c=try legacyContext(1,false)
            denied { _=try ev.reviewBackground(c,mono:-1) }
            let foreign=try ev.reviewBackground(c,mono:1000)
            let otherVault=StepsGrantVault(storage:Memory())
            denied { _=try otherVault.beginBackgroundIssue(foreign,current:c,wall:now,mono:1000,live:true,confirmed:true) }
            foreign.cancel()
            denied { _=try ev.beginBackgroundIssue(foreign,current:c,wall:now,mono:1000,live:true,confirmed:true) }
            for fresh in try [legacyContext(2,false),legacyContext(1,true)] {
                let review=try ev.reviewBackground(c,mono:1000)
                denied { _=try ev.beginBackgroundIssue(review,current:fresh,wall:now,mono:1000,live:true,confirmed:true) }
                denied { _=try ev.beginBackgroundIssue(review,current:c,wall:now,mono:1000,live:true,confirmed:true) }
            }
            for mono in [Int64(999),91001] {
                let review=try ev.reviewBackground(c,mono:1000)
                denied { _=try ev.beginBackgroundIssue(review,current:c,wall:now,mono:mono,live:true,confirmed:true) }
            }
            for live in [false,true] {
                let review=try ev.reviewBackground(c,mono:1000)
                denied { _=try ev.beginBackgroundIssue(review,current:c,wall:now,mono:1000,live:live,confirmed:!live) }
                denied { _=try ev.beginBackgroundIssue(review,current:c,wall:now,mono:1000,live:true,confirmed:true) }
            }
            check(em.bytes==nil)
            let cancelledPending=try ev.reviewBackground(c,mono:1000)
            let reviewRoot=StepsContextCancellation()
            let reviewSequence=StepsContextCancellation.Sequence(root:reviewRoot)
            let pending=try ev.beginBackgroundIssue(cancelledPending,current:c,wall:now,mono:91000,live:true,confirmed:true,
                                                    onConsentCancelled:{ [weak reviewRoot] in reviewRoot?.cancel() })
            check(reviewSequence.arm { ev.invalidateIssue(pending) })
            let pendingJournal=em.bytes
            check(!cancelledPending.isCancelled)
            cancelledPending.cancel()
            check(cancelledPending.isCancelled && reviewRoot.isCancelled && !reviewSequence.isActive)
            denied { _=try ev.prepareSigning(pending,current:c,now:now,confirmed:true) }
            check(try ev.claimExecutionOwner(pending,wall:now,mono:1000)==nil && em.bytes==pendingJournal)
            try release(ev)
            let grantTest=try start(ev,1,now,true)
            try finish(ev,grantTest,false,issue(grantTest,2,now+60000),now)
            em.failRead=true
            check(try ev.claimExecutionOwner(grantTest.issue,wall:now+999999,mono:999999)==nil)
            em.failRead=false
            check(try ev.load(expected:owner,now:now) != nil)
            try release(ev)
            let firstReview=try ev.reviewBackground(c,mono:1000)
            let first=try startBackground(ev,1,now,false,firstReview)
            check(try ev.claimExecutionOwner(first.issue,wall:now,mono:1000)==nil)
            try finish(ev,first,false,issue(first,2,now+60000),now)
            let execution=try ev.claimExecutionOwner(first.issue,wall:now,mono:1000)!
            check(ev.executionOwnerCurrent(execution))
            let retired=StepsContextCancellation()
            check(execution.retirement.observe {retired.cancel()} != nil)
            let journal=em.bytes
            em.failRead=true
            check(try ev.claimExecutionOwner(first.issue,wall:now+999999,mono:999999)==nil)
            check(ev.executionOwnerCurrent(execution))
            em.failRead=false
            let q=execution.pipeline
            let ticket=try q.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now,mono:1000)
            check(try ev.checkSnapshotRead(expected:execution.scope,pipeline:q,ticket:ticket,claim:true,wall:now,mono:1000))
            var counts=Array<Int?>(repeating:nil,count:ticket.windows.count); counts[0]=7
            try ev.completeSnapshotRead(expected:execution.scope,pipeline:q,ticket:ticket,counts:counts,wall:now,mono:1000)
            let attempt=q.beginAttempt(wall:now,mono:1000)!
            _=try ev.authorizeSnapshotDispatch(expected:execution.scope,pipeline:q,attempt:attempt,origin:origin,wall:now,mono:1000)
            let gate=StepsContextCancellation()
            check(attempt.cancellation.attach { gate.cancel() })
            firstReview.cancel()
            check(gate.isCancelled && attempt.cancellation.isCancelled && q.isClosed())
            check(retired.isCancelled && execution.retirement.isCancelled)
            check(!ev.executionOwnerCurrent(execution))
            check(try ev.claimExecutionOwner(first.issue,wall:now,mono:1000)==nil && ev.load(expected:execution.scope,now:now)==nil)
            check(try em.bytes==journal && ev.prepareRelease(origin:origin) != nil)
            ev.stopExecutionOwner(execution)
            let restarted=StepsGrantVault(storage:em)
            check(try restarted.claimExecutionOwner(first.issue,wall:now,mono:1000)==nil && !restarted.executionOwnerCurrent(execution))
            try release(ev)
            // Same root/sequence/vault composition as the dormant transport.
            let handoffRoot=StepsContextCancellation()
            let handoffSequence=StepsContextCancellation.Sequence(root:handoffRoot)
            let handoffReview=try ev.reviewBackground(c,mono:1000)
            let handoff=try startBackground(ev,1,now,false,handoffReview)
            check(handoffSequence.arm { ev.invalidateIssue(handoff.issue) })
            try finish(ev,handoff,false,issue(handoff,2,now+60000),now)
            let handed=try ev.claimExecutionOwner(handoff.issue,wall:now,mono:1000)!
            check(ev.executionOwnerCurrent(handed))
            let idleRetired=StepsContextCancellation()
            check(handed.retirement.observe {idleRetired.cancel()} != nil)
            let duplicate=StepsContextCancellation.Sequence(root:handoffRoot)
            check(!duplicate.isActive && handoffSequence.isActive && !handoffRoot.isCancelled)
            check(ev.executionOwnerCurrent(handed))
            let handoffJournal=em.bytes
            handoffRoot.cancel()
            check(!ev.executionOwnerCurrent(handed) && handed.pipeline.isClosed())
            check(handed.retirement.isCancelled && idleRetired.isCancelled)
            check(try ev.claimExecutionOwner(handoff.issue,wall:now,mono:1000)==nil)
            check(try em.bytes==handoffJournal && ev.prepareRelease(origin:origin) != nil)
            handoffReview.cancel()
            try release(ev)
            let lateRoot=StepsContextCancellation()
            let lateSequence=StepsContextCancellation.Sequence(root:lateRoot)
            let lateReview=try ev.reviewBackground(c,mono:1000)
            let late=try ev.beginBackgroundIssue(lateReview,current:c,wall:now,mono:1000,live:true,confirmed:true)
            lateRoot.cancel()
            check(!lateSequence.arm { ev.invalidateIssue(late) })
            denied { _=try ev.prepareSigning(late,current:c,now:now,confirmed:true) }
            check(try ev.claimExecutionOwner(late,wall:now,mono:1000)==nil && ev.prepareRelease(origin:origin) != nil)
            lateReview.cancel()
            try release(ev)
            let secondReview=try ev.reviewBackground(legacyContext(2,true),mono:1000)
            let second=try startBackground(ev,2,now,true,secondReview)
            try finish(ev,second,true,issue(second,3,now+60000),now)
            em.failRead=true
            check(try ev.claimExecutionOwner(first.issue,wall:now+999999,mono:999999)==nil)
            ev.stopExecutionOwner(execution)
            em.failRead=false
            let successor=try ev.claimExecutionOwner(second.issue,wall:now,mono:1000)!
            check(ev.executionOwnerCurrent(successor) && !ev.executionOwnerCurrent(execution))
            ev.stopExecutionOwner(execution); firstReview.cancel()
            check(try ev.executionOwnerCurrent(successor) && ev.load(expected:successor.scope,now:now) != nil && !successor.retirement.isCancelled)
            ev.invalidateIssue(second.issue)
            check(!ev.executionOwnerCurrent(successor) && successor.pipeline.isClosed() && successor.retirement.isCancelled)
            check(try ev.claimExecutionOwner(second.issue,wall:now,mono:1000)==nil && ev.prepareRelease(origin:origin) != nil)
            try release(ev)
            let expires=try startBackground(ev,3,now,false,ev.reviewBackground(legacyContext(3,false),mono:1000))
            try finish(ev,expires,false,issue(expires,4,now+100),now)
            secondReview.cancel()
            check(try ev.load(expected:owner,now:now) != nil)
            check(try ev.claimExecutionOwner(expires.issue,wall:now+100,mono:1001)==nil)
            check(try ev.prepareRelease(origin:origin) != nil)
            try release(ev)
        }
        // Synthetic idle committed owners: expiry can be observed without an
        // OS wake or a sample, and the exact release journal is preserved.
        do {
            let memory=Memory(),v=StepsGrantVault(storage:memory)
            var stale:StepsGrantVault.ExecutionOwner? = nil
            for mode in 0..<4 {
                let review=try v.reviewBackground(legacyContext(1,false),mono:1000)
                let grant=try startBackground(v,1,now,false,review)
                try finish(v,grant,false,issue(grant,2,now+60000),now)
                let exact=try v.claimExecutionOwner(grant.issue,wall:now+100,mono:1100)!
                let journal=memory.bytes
                memory.failRead=true
                check(v.executionOwnerRemainingMillis(exact,wall:now+100,mono:1100)==59900)
                check(v.executionOwnerRemainingMillis(exact,wall:now+200,mono:1100)==59800)
                check(v.executionOwnerRemainingMillis(exact,wall:now+100,mono:1200)==59800)
                if let stale {
                    check(v.executionOwnerRemainingMillis(stale,wall:Int64.max,mono:Int64.max)==0)
                    check(v.executionOwnerCurrent(exact))
                }
                let retired=StepsContextCancellation()
                check(exact.retirement.observe {retired.cancel()} != nil)
                let wall=mode==0 ? now+60000 : mode==2 ? now+99 : now+100
                let mono:Int64=mode==1 ? 61000 : mode==3 ? 1099 : 1100
                check(v.executionOwnerRemainingMillis(exact,wall:wall,mono:mono)==0)
                check(!v.executionOwnerCurrent(exact) && exact.pipeline.isClosed() && retired.isCancelled)
                check(v.executionOwnerRemainingMillis(exact,wall:now+100,mono:1100)==0)
                check(journal==memory.bytes)
                memory.failRead=false
                check(try v.prepareRelease(origin:origin) != nil)
                try release(v); stale=exact
            }
            // Expiry during a synthetic in-flight attempt cancels the exact
            // transport callback; remote ACK/release remain separate.
            let review=try v.reviewBackground(legacyContext(1,false),mono:1000)
            let grant=try startBackground(v,1,now,false,review)
            try finish(v,grant,false,issue(grant,2,now+60000),now)
            let exact=try v.claimExecutionOwner(grant.issue,wall:now,mono:1000)!
            let q=exact.pipeline
            let read=try q.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now,mono:1000)
            check(try v.checkSnapshotRead(expected:exact.scope,pipeline:q,ticket:read,claim:true,wall:now,mono:1000))
            var counts=Array<Int?>(repeating:nil,count:read.windows.count); counts[0]=7
            try v.completeSnapshotRead(expected:exact.scope,pipeline:q,ticket:read,counts:counts,wall:now,mono:1000)
            let attempt=q.beginAttempt(wall:now,mono:1000)!
            _=try v.authorizeSnapshotDispatch(expected:exact.scope,pipeline:q,attempt:attempt,origin:origin,wall:now,mono:1000)
            let gate=StepsContextCancellation()
            check(attempt.cancellation.attach {gate.cancel()})
            let journal=memory.bytes
            check(v.executionOwnerRemainingMillis(exact,wall:now,mono:61000)==0)
            check(gate.isCancelled && attempt.cancellation.isCancelled && q.isClosed())
            check(try journal==memory.bytes && v.prepareRelease(origin:origin) != nil)
            try release(v)
        }
        // Exact one-wake composition: preserve retry bytes, not the read
        // ticket or send lease, and reject late OS callbacks.
        do {
            let tm=Memory(), tv=StepsGrantVault(storage:tm)
            let c=try legacyContext(1,false), zone=TimeZone(identifier:"Asia/Jerusalem")!
            let review=try tv.reviewBackground(c,mono:1000)
            let grant=try startBackground(tv,1,now,false,review)
            try finish(tv,grant,false,issue(grant,2,now+60000),now)
            let execution=try tv.claimExecutionOwner(grant.issue,wall:now,mono:1000)!
            let deadRoot=StepsContextCancellation(); deadRoot.cancel()
            tm.failRead=true
            check(try tv.beginExecutionTask(execution,root:deadRoot,wall:now+999999,mono:999999)==nil)
            tm.failRead=false
            check(tv.executionOwnerCurrent(execution))
            let root=StepsContextCancellation()
            let task=try tv.beginExecutionTask(execution,root:root,wall:now,mono:1000)!
            check(tv.executionTaskCurrent(task))
            tm.failRead=true
            check(try tv.beginExecutionTask(execution,root:StepsContextCancellation(),wall:now+999999,mono:999999)==nil)
            tm.failRead=false
            guard case .read(let read)=try tv.takeExecutionWork(task,zone:zone,wall:now,mono:1000) else { fatalError("expected read") }
            denied { _=try tv.takeExecutionWork(task,zone:zone,wall:now+999999,mono:999999) }
            check(try tv.checkSnapshotRead(expected:execution.scope,pipeline:execution.pipeline,ticket:read,claim:true,wall:now,mono:1000))
            var counts=[Int?](repeating:nil,count:read.windows.count); counts[0]=7
            try tv.completeSnapshotRead(expected:execution.scope,pipeline:execution.pipeline,ticket:read,counts:counts,wall:now,mono:1000)
            let attempt=try tv.takeExecutionSend(task,wall:now,mono:1000)
            let dispatch=try tv.authorizeSnapshotDispatch(expected:execution.scope,pipeline:execution.pipeline,attempt:attempt,origin:origin,wall:now,mono:1000)
            check(task.lease.bind(attempt.cancellation))
            denied { _=try tv.takeExecutionSend(task,wall:now+999999,mono:999999) }
            try tv.retrySnapshot(expected:execution.scope,pipeline:execution.pipeline,attempt:attempt,wall:now,mono:1000)
            task.lease.cancel()
            check(tv.finishExecutionTask(task) && tv.executionOwnerCurrent(execution))
            check(try tv.beginExecutionTask(execution,root:root,wall:now+999999,mono:999999)==nil)
            let earlyRoot=StepsContextCancellation()
            let early=try tv.beginExecutionTask(execution,root:earlyRoot,wall:now+1,mono:1001)!
            guard case .wait=try tv.takeExecutionWork(early,zone:zone,wall:now+1,mono:1001) else { fatalError("expected retry delay") }
            check(tv.finishExecutionTask(early))
            let nextRoot=StepsContextCancellation()
            let next=try tv.beginExecutionTask(execution,root:nextRoot,wall:now+5000,mono:6000)!
            root.cancel(); earlyRoot.cancel(); tv.stopExecutionTask(task)
            check(tv.executionTaskCurrent(next))
            guard case .send(let retry)=try tv.takeExecutionWork(next,zone:zone,wall:now+5000,mono:6000) else { fatalError("expected retry") }
            check(retry.revision==attempt.revision)
            let retryDispatch=try tv.authorizeSnapshotDispatch(expected:execution.scope,pipeline:execution.pipeline,attempt:retry,origin:origin,wall:now+5000,mono:6000)
            check(dispatch.body==retryDispatch.body && next.lease.bind(retry.cancellation))
            try tv.acknowledgeSnapshot(expected:execution.scope,pipeline:execution.pipeline,attempt:retry,response:Data(#"{"revision":4}"#.utf8),wall:now+5000,mono:6000)
            next.lease.cancel()
            check(tv.finishExecutionTask(next) && tv.executionOwnerCurrent(execution))
            let doneRoot=StepsContextCancellation()
            let done=try tv.beginExecutionTask(execution,root:doneRoot,wall:now+5001,mono:6001)!
            guard case .read(let fresh)=try tv.takeExecutionWork(done,zone:zone,wall:now+5001,mono:6001) else { fatalError("expected new read") }
            check(fresh.revision==5)
            let journal=tm.bytes
            check(!tv.finishExecutionTask(done) && !tv.executionOwnerCurrent(execution))
            check(done.lease.isCancelled && tm.bytes==journal)
            check(try tv.prepareRelease(origin:origin) != nil)
            try release(tv)

            let secondReview=try tv.reviewBackground(c,mono:1000)
            let second=try startBackground(tv,1,now,false,secondReview)
            try finish(tv,second,false,issue(second,2,now+60000),now)
            let successor=try tv.claimExecutionOwner(second.issue,wall:now,mono:1000)!
            let liveRoot=StepsContextCancellation()
            let active=try tv.beginExecutionTask(successor,root:liveRoot,wall:now,mono:1000)!
            doneRoot.cancel(); nextRoot.cancel()
            check(tv.executionTaskCurrent(active))
            guard case .read(let secondRead)=try tv.takeExecutionWork(active,zone:zone,wall:now,mono:1000) else { fatalError("expected read") }
            check(try tv.checkSnapshotRead(expected:successor.scope,pipeline:successor.pipeline,ticket:secondRead,claim:true,wall:now,mono:1000))
            try tv.completeSnapshotRead(expected:successor.scope,pipeline:successor.pipeline,ticket:secondRead,counts:counts,wall:now,mono:1000)
            let sending=try tv.takeExecutionSend(active,wall:now,mono:1000)
            _=try tv.authorizeSnapshotDispatch(expected:successor.scope,pipeline:successor.pipeline,attempt:sending,origin:origin,wall:now,mono:1000)
            check(active.lease.bind(sending.cancellation))
            liveRoot.cancel()
            check(sending.cancellation.isCancelled && active.lease.isCancelled && !tv.executionOwnerCurrent(successor))
            check(try !tv.finishExecutionTask(active) && tv.prepareRelease(origin:origin) != nil)
            try release(tv)
            let expiryReview=try tv.reviewBackground(c,mono:1000)
            let expiryGrant=try startBackground(tv,1,now,false,expiryReview)
            try finish(tv,expiryGrant,false,issue(expiryGrant,2,now+100),now)
            let expiring=try tv.claimExecutionOwner(expiryGrant.issue,wall:now,mono:1000)!
            check(try tv.beginExecutionTask(expiring,root:StepsContextCancellation(),wall:now+100,mono:1100)==nil)
            check(try !tv.executionOwnerCurrent(expiring) && expiring.retirement.isCancelled && tv.prepareRelease(origin:origin) != nil)
            try release(tv)
            let statusReview=try tv.reviewBackground(c,mono:1000)
            let statusGrant=try startBackground(tv,1,now,false,statusReview)
            try finish(tv,statusGrant,false,issue(statusGrant,2,now+60000),now)
            let statusOwner=try tv.claimExecutionOwner(statusGrant.issue,wall:now,mono:1000)!
            let statusTask=try tv.beginExecutionTask(statusOwner,root:StepsContextCancellation(),wall:now,mono:1000)!
            guard case .read(let statusRead)=try tv.takeExecutionWork(statusTask,zone:zone,wall:now,mono:1000) else { fatalError("expected status read") }
            check(try tv.checkSnapshotRead(expected:statusOwner.scope,pipeline:statusOwner.pipeline,ticket:statusRead,claim:true,wall:now,mono:1000))
            let terminal=try tv.prepareSnapshotStatus(expected:statusOwner.scope,pipeline:statusOwner.pipeline,ticket:statusRead,status:.noReadableData,wall:now,mono:1000)
            check(statusTask.lease.bind(terminal.cancellation))
            _=try tv.authorizeSnapshotDispatch(expected:statusOwner.scope,pipeline:statusOwner.pipeline,attempt:terminal,origin:origin,wall:now,mono:1000)
            try tv.acknowledgeSnapshot(expected:statusOwner.scope,pipeline:statusOwner.pipeline,attempt:terminal,response:Data(#"{"revoked":true}"#.utf8),wall:now,mono:1000)
            check(try !tv.executionOwnerCurrent(statusOwner) && statusOwner.retirement.isCancelled && statusTask.lease.isCancelled && tv.prepareRelease(origin:origin) != nil)
            try release(tv)
        }
        // Exact native local-session evidence; no journal read, clock, raw
        // cookie or health sample. A stale callback cannot retire a successor.
        do {
            let mem=Memory(), v=StepsGrantVault(storage:mem), c=try legacyContext(1,false)
            let exact=c.sessionHash,changed=StepsClaimCodec.sha256(generation+connection)
            var prior:StepsGrantVault.ExecutionOwner?=nil
            let observations:[(String,String?)]=[(origin,nil),(origin,changed),(otherOrigin,exact),(origin,""),(origin,"not-a-digest")]
            for (seenOrigin,seenHash) in observations {
                let g=try startBackground(v,1,now,false,v.reviewBackground(c,mono:1000))
                try finish(v,g,false,issue(g,2,now+60000),now)
                let active=try v.claimExecutionOwner(g.issue,wall:now,mono:1000)!
                check(v.executionOwnerCurrent(active))
                let journal=mem.bytes
                mem.failRead=true
                check(v.observeExecutionSession(active,origin:origin,sessionHash:exact))
                if let prior {
                    check(!v.observeExecutionSession(prior,origin:otherOrigin,sessionHash:nil))
                    check(v.executionOwnerCurrent(active) && !active.retirement.isCancelled)
                }
                check(!StepsGrantVault(storage:Memory()).observeExecutionSession(active,origin:origin,sessionHash:exact))
                check(v.executionOwnerCurrent(active))
                mem.failRead=false
                let task=try v.beginExecutionTask(active,root:StepsContextCancellation(),wall:now,mono:1000)!
                check(v.executionTaskCurrent(task))
                mem.failRead=true
                check(!v.observeExecutionSession(active,origin:seenOrigin,sessionHash:seenHash))
                check(!v.executionOwnerCurrent(active) && active.retirement.isCancelled && task.lease.isCancelled && active.pipeline.isClosed())
                check(!v.observeExecutionSession(active,origin:origin,sessionHash:exact))
                check(mem.bytes==journal)
                mem.failRead=false
                check(try v.prepareRelease(origin:origin) != nil)
                try release(v); prior=active
            }
            for _ in 0..<50 {
                let g=try startBackground(v,1,now,false,v.reviewBackground(c,mono:1000))
                try finish(v,g,false,issue(g,2,now+60000),now)
                let active=try v.claimExecutionOwner(g.issue,wall:now,mono:1000)!
                DispatchQueue.concurrentPerform(iterations:2) {index in
                    _=v.observeExecutionSession(active,origin:origin,sessionHash:index==0 ? exact : nil)
                }
                check(!v.executionOwnerCurrent(active) && active.retirement.isCancelled &&
                    !v.observeExecutionSession(active,origin:origin,sessionHash:exact))
                try release(v)
            }
        }
        print("Synthetic Swift release-journal policy: \(checks) assertions passed")
    }
}
