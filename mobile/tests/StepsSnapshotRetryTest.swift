import Foundation
import Dispatch

// Same exact-window and retry cases as Android; no OS store or network.
@main struct StepsSnapshotRetryTest {
    static func main() throws {
        let now=Int64(ISO8601DateFormatter().date(from:"2025-09-07T04:00:00Z")!.timeIntervalSince1970*1000)
        let zone=TimeZone(identifier:"America/Santiago")!
        var checks=0
        func check(_ value:Bool) { precondition(value,"snapshot retry assertion \(checks+1)"); checks+=1 }
        func denied(_ action:() throws -> Void) { do { try action(); check(false) } catch { checks+=1 } }
        func queue() throws -> StepsSnapshotRetry { try StepsSnapshotRetry(revision:3,issuedAt:now,expiry:now+3600000) }
        func counts(_ ticket:StepsSnapshotRetry.Read) -> [Int?] {
            var c=Array<Int?>(repeating:nil,count:ticket.windows.count); c[0]=123;c[1]=0;return c
        }
        func stage(_ q:StepsSnapshotRetry) throws {
            let r=try q.beginRead(zone:zone,wall:now,mono:1000)
            try q.completeRead(r,counts:counts(r),wall:now+1,mono:1001)
        }
        let ack=Data(#"{"revision":4}"#.utf8)
        let q=try queue(), r=try q.beginRead(zone:zone,wall:now,mono:1000)
        check(r.revision==4 && r.windows.count==7 && r.windows[6].start==r.observedAt)
        denied { _=try q.beginRead(zone:zone,wall:now,mono:1000) }
        var c=counts(r)
        try q.completeRead(r,counts:c,wall:now+1,mono:1001);c[0]=999
        let a=q.beginAttempt(wall:now+1,mono:1001)!
        check(a.revision==4 && q.beginAttempt(wall:now+1,mono:1001)==nil)
        denied { try q.acknowledge(a,response:ack,wall:now+1,mono:1001) }
        let original=try q.bodyFor(a,wall:now+1,mono:1001)
        let text=String(data:original,encoding:.utf8)!
        check(text.contains(#""steps":123"#) && text.contains(#""steps":0"#) && text.contains(#""steps":null"#) && !text.contains("999"))
        check(text.contains("2025-09-07T04:00:00.000Z") && text.contains("2025-09-08T03:00:00.000Z"))
        denied { _=try q.bodyFor(a,wall:now+1,mono:1001) }
        try q.retryableFailure(a,wall:now+2,mono:1002)
        check(a.cancellation.isCancelled)
        check(q.beginAttempt(wall:now+5001,mono:6001)==nil)
        let b=q.beginAttempt(wall:now+5002,mono:6002)!
        check(b !== a && !b.cancellation.isCancelled)
        denied { try q.acknowledge(a,response:ack,wall:now+5002,mono:6002) }
        q.terminalFailure(a)
        check(try q.bodyFor(b,wall:now+5002,mono:6002)==original)
        try q.acknowledge(b,response:ack,wall:now+5003,mono:6003)
        check(b.cancellation.isCancelled)
        let second=try q.beginRead(zone:TimeZone(identifier:"Asia/Jerusalem")!,wall:now+5003,mono:6003)
        check(second.revision==5 && second.zone != r.zone)
        denied { try q.completeRead(r,counts:counts(r),wall:now+5003,mono:6003) }
        q.readFailed(second);check(!q.usable(wall:now+5003,mono:6003))
        if CommandLine.arguments.contains("--emit") { print(text);return }
        let captured=try queue(), ct=try captured.beginRead(zone:zone,wall:now,mono:1000)
        check(!captured.readLive(ct,wall:now,mono:1000))
        check(captured.claimRead(ct,wall:now,mono:1000) && !captured.claimRead(ct,wall:now,mono:1000))
        check(captured.readLive(ct,wall:now,mono:1000))
        for window in ct.windows { check(ct.queryEnd(window)==min(window.end,ct.observedAt)) }
        check(ct.queryEnd(ct.windows[6])==ct.windows[6].start)
        check(try StepsSnapshotRetry.integerCount(nil)==nil)
        check(try StepsSnapshotRetry.integerCount(0)==0)
        check(try StepsSnapshotRetry.integerCount(1000000)==1000000)
        for bad in [-1.0,1000001.0,0.25,42.9,Double.nan,Double.infinity,-Double.infinity] {
            denied { _=try StepsSnapshotRetry.integerCount(bad) }
        }
        try captured.completeRead(ct,counts:counts(ct),wall:now+1,mono:1001)
        check(!captured.readLive(ct,wall:now+1,mono:1001) && !captured.claimRead(ct,wall:now+1,mono:1001))
        captured.close()
        let expiredReadQueue=try queue(), et=try expiredReadQueue.beginRead(zone:zone,wall:now,mono:1000)
        check(expiredReadQueue.claimRead(et,wall:now,mono:1000) && !expiredReadQueue.readLive(et,wall:now+300000,mono:301000))
        let bad=try queue(), bt=try bad.beginRead(zone:zone,wall:now,mono:1000)
        denied { try bad.completeRead(bt,counts:Array(repeating:nil,count:bt.windows.count),wall:now,mono:1000) }
        check(!bad.usable(wall:now,mono:1000))
        let midnight=try queue(), mt=try midnight.beginRead(zone:zone,wall:now,mono:1000)
        var midnightCounts=counts(mt);midnightCounts[6]=0
        denied { try midnight.completeRead(mt,counts:midnightCounts,wall:now,mono:1000) }
        check(!midnight.usable(wall:now,mono:1000))
        for badCount in [-1,1000001] {
            let invalid=try queue(), ir=try invalid.beginRead(zone:zone,wall:now,mono:1000)
            var invalidCounts=counts(ir);invalidCounts[0]=badCount
            denied { try invalid.completeRead(ir,counts:invalidCounts,wall:now,mono:1000) }
            check(!invalid.usable(wall:now,mono:1000))
        }
        let short=try queue(), shortTicket=try short.beginRead(zone:zone,wall:now,mono:1000)
        denied { try short.completeRead(shortTicket,counts:[],wall:now,mono:1000) }
        check(!short.usable(wall:now,mono:1000))
        let validZero=try queue(), zr=try validZero.beginRead(zone:zone,wall:now+1,mono:1001)
        var zeros=Array<Int?>(repeating:nil,count:zr.windows.count);zeros[6]=0
        try validZero.completeRead(zr,counts:zeros,wall:now+1,mono:1001)
        let za=validZero.beginAttempt(wall:now+1,mono:1001)!
        check(try String(data:validZero.bodyFor(za,wall:now+1,mono:1001),encoding:.utf8)!.contains(#""steps":0"#))
        validZero.terminalFailure(za);check(!validZero.usable(wall:now+1,mono:1001))
        let wrong=try queue();try stage(wrong)
        let w=wrong.beginAttempt(wall:now+1,mono:1001)!
        _=try wrong.bodyFor(w,wall:now+1,mono:1001)
        denied { try wrong.acknowledge(w,response:Data(#"{"revision":5}"#.utf8),wall:now+1,mono:1001) }
        check(!wrong.usable(wall:now+1,mono:1001))
        let retry=try queue();try stage(retry)
        var wall=now+1,mono:Int64=1001
        for i in 0..<3 {
            let attempt=retry.beginAttempt(wall:wall,mono:mono)!
            check(try retry.bodyFor(attempt,wall:wall,mono:mono)==original)
            try retry.retryableFailure(attempt,wall:wall,mono:mono)
            wall+=i==0 ? 5000:15000;mono+=i==0 ? 5000:15000
        }
        check(!retry.usable(wall:wall,mono:mono) && retry.beginAttempt(wall:wall,mono:mono)==nil)
        let old=try queue();try stage(old)
        check(old.beginAttempt(wall:now+300000,mono:301000)==nil && !old.usable(wall:now+300000,mono:301000))
        let clock=try queue();try stage(clock)
        check(clock.beginAttempt(wall:now,mono:1001)==nil && !clock.usable(wall:now+2,mono:1002))
        let monotonic=try queue();try stage(monotonic)
        check(monotonic.beginAttempt(wall:now+1,mono:999)==nil && !monotonic.usable(wall:now+2,mono:1002))
        let expired=try StepsSnapshotRetry(revision:3,issuedAt:now,expiry:now+1000);try stage(expired)
        check(expired.beginAttempt(wall:now+1000,mono:2000)==nil)
        let cancelled=try queue();try stage(cancelled);let ticket=cancelled.beginAttempt(wall:now+1,mono:1001)!
        cancelled.close()
        denied { _=try cancelled.bodyFor(ticket,wall:now+1,mono:1001) }
        check(!cancelled.usable(wall:now+1,mono:1001))
        let statusQ=try queue();try stage(statusQ)
        let snap=statusQ.beginAttempt(wall:now+1,mono:1001)!
        _=try statusQ.bodyFor(snap,wall:now+1,mono:1001)
        try statusQ.acknowledge(snap,response:ack,wall:now+1,mono:1001)
        let failedRead=try statusQ.beginRead(zone:zone,wall:now+2,mono:1002)
        denied { _=try statusQ.beginStatus(r,status:.error,wall:now+2,mono:1002) }
        denied { _=try statusQ.beginStatus(failedRead,status:.error,wall:now+2,mono:1002) }
        check(statusQ.claimRead(failedRead,wall:now+2,mono:1002))
        let status=try statusQ.beginStatus(failedRead,status:.noReadableData,wall:now+2,mono:1002)
        check(status.isStatus && status.revision==4 && statusQ.ownsStatus(status))
        check(statusQ.beginAttempt(wall:now+2,mono:1002)==nil)
        denied { try statusQ.completeRead(failedRead,counts:counts(failedRead),wall:now+2,mono:1002) }
        check(try statusQ.bodyFor(status,wall:now+2,mono:1002)==Data(#"{"revision":4,"status":"no-readable-data"}"#.utf8))
        try statusQ.acknowledge(status,response:Data(#"{"revoked":true}"#.utf8),wall:now+2,mono:1002)
        check(!statusQ.usable(wall:now+2,mono:1002) && status.cancellation.isCancelled)
        denied { try statusQ.acknowledge(status,response:Data(#"{"revoked":true}"#.utf8),wall:now+2,mono:1002) }
        let staged=try queue(), stagedRead=try staged.beginRead(zone:zone,wall:now,mono:1000)
        try staged.completeRead(stagedRead,counts:counts(stagedRead),wall:now+1,mono:1001)
        denied { _=try staged.beginStatus(stagedRead,status:.error,wall:now+1,mono:1001) }
        for state in [StepsSnapshotRetry.Status.unavailable,.error,.noReadableData] {
            let terminal=try StepsSnapshotRetry(revision:0,issuedAt:now,expiry:now+3600000)
            let read=try terminal.beginRead(zone:zone,wall:now,mono:1000)
            check(terminal.claimRead(read,wall:now,mono:1000))
            let t=try terminal.beginStatus(read,status:state,wall:now,mono:1000)
            check(t.revision==0);_=try terminal.bodyFor(t,wall:now,mono:1000)
            denied { try terminal.retryableFailure(t,wall:now,mono:1000) }
            check(!terminal.usable(wall:now,mono:1000) && terminal.beginAttempt(wall:now+5000,mono:6000)==nil)
        }
        let wrongStatus=try queue(), sr=try wrongStatus.beginRead(zone:zone,wall:now,mono:1000)
        check(wrongStatus.claimRead(sr,wall:now,mono:1000))
        let sa=try wrongStatus.beginStatus(sr,status:.noReadableData,wall:now,mono:1000)
        _=try wrongStatus.bodyFor(sa,wall:now,mono:1000)
        denied { try wrongStatus.acknowledge(sa,response:Data(#"{"revoked":false}"#.utf8),wall:now,mono:1000) }
        check(!wrongStatus.usable(wall:now,mono:1000))
        let staleStatus=try queue(), ss=try staleStatus.beginRead(zone:zone,wall:now,mono:1000)
        check(staleStatus.claimRead(ss,wall:now,mono:1000))
        denied { _=try staleStatus.beginStatus(ss,status:.error,wall:now+300000,mono:301000) }
        check(!staleStatus.usable(wall:now+300000,mono:301000))
        final class Wins: @unchecked Sendable {
            let lock=NSLock();var value=0
            func add(){lock.lock();value+=1;lock.unlock()}
        }
        let aborted=try queue();try stage(aborted)
        let ar=aborted.beginAttempt(wall:now+1,mono:1001)!
        _=try aborted.bodyFor(ar,wall:now+1,mono:1001);ar.cancellation.cancel()
        denied { try aborted.acknowledge(ar,response:ack,wall:now+1,mono:1001) }
        check(!aborted.usable(wall:now+1,mono:1001))
        for _ in 0..<100 {
            let race=try queue();try stage(race)
            let f=race.beginAttempt(wall:now+1,mono:1001)!
            _=try race.bodyFor(f,wall:now+1,mono:1001)
            let cancels=Wins()
            DispatchQueue.concurrentPerform(iterations:2) { i in
                if i==0 { _=f.cancellation.attach { cancels.add() } }
                else { race.close() }
            }
            check(cancels.value==1 && f.cancellation.isCancelled && !race.usable(wall:now+1,mono:1001))
        }
        for _ in 0..<40 {
            let race=try queue();try stage(race)
            let wins=Wins()
            DispatchQueue.concurrentPerform(iterations:2) { _ in
                if race.beginAttempt(wall:now+1,mono:1001) != nil { wins.add() }
            }
            check(wins.value==1)
        }
        print("Synthetic Swift steps retry: \(checks) assertions passed")
    }
}
