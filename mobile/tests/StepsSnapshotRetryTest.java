package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

/** Synthetic exact-window/immutable retry policy, no native OS or transport. */
public final class StepsSnapshotRetryTest {
    static final long NOW=Instant.parse("2025-09-07T04:00:00Z").toEpochMilli();
    static final ZoneId ZONE=ZoneId.of("America/Santiago");
    static int checks;
    static void check(boolean x){ if(!x) throw new AssertionError("snapshot retry assertion "+(checks+1)); checks++; }
    interface Action {void run();}
    static void denied(Action a){try {a.run();} catch(IllegalStateException expected){checks++;return;} check(false);}
    static StepsSnapshotRetry queue(){return new StepsSnapshotRetry(3,NOW,NOW+3600000);}
    static ArrayList<Long> counts(StepsSnapshotRetry.Read t) {
        var c=new ArrayList<Long>(Collections.nCopies(t.windows.size(),null));
        c.set(0,123L); c.set(1,0L); return c;
    }
    static byte[] ascii(String s){return s.getBytes(StandardCharsets.UTF_8);}
    static StepsSnapshotRetry.Read stage(StepsSnapshotRetry q){
        var t=q.beginRead(ZONE,NOW,1000);
        q.completeRead(t,counts(t),NOW+1,1001);return t;
    }
    public static void main(String[] args)throws Exception{
        var q=queue(); var r=q.beginRead(ZONE,NOW,1000);
        check(r.revision==4 && r.windows.size()==7 && r.windows.get(6).start.equals(r.observedAt));
        denied(()->q.beginRead(ZONE,NOW,1000));
        var c=counts(r);q.completeRead(r,c,NOW+1,1001);c.set(0,999L);
        var a=q.beginAttempt(NOW+1,1001); check(a!=null&&q.beginAttempt(NOW+1,1001)==null&&a.revision==4);
        denied(()->q.acknowledge(a,ascii("{\"revision\":4}"),NOW+1,1001));
        var original=q.bodyFor(a,NOW+1,1001);var text=new String(original,StandardCharsets.UTF_8);
        check(text.contains("\"steps\":123")&&text.contains("\"steps\":0")&&text.contains("\"steps\":null")&&!text.contains("999"));
        check(text.contains("2025-09-07T04:00:00.000Z")&&text.contains("2025-09-08T03:00:00.000Z"));
        denied(()->q.bodyFor(a,NOW+1,1001));
        var oldCancel=new AtomicInteger();
        check(a.cancellation.attach(oldCancel::incrementAndGet));
        q.retryableFailure(a,NOW+2,1002);
        check(a.cancellation.isCancelled() && oldCancel.get()==1);
        check(q.beginAttempt(NOW+5001,6001)==null);
        var b=q.beginAttempt(NOW+5002,6002); check(b!=null&&b!=a&&!b.cancellation.isCancelled());
        denied(()->q.acknowledge(a,ascii("{\"revision\":4}"),NOW+5002,6002));
        q.terminalFailure(a); // stale callback cannot destroy new attempt
        check(Arrays.equals(original,q.bodyFor(b,NOW+5002,6002)));
        q.acknowledge(b,ascii("{\"revision\":4}"),NOW+5003,6003);
        check(b.cancellation.isCancelled());
        var second=q.beginRead(ZoneId.of("Asia/Jerusalem"),NOW+5003,6003);
        check(second.revision==5&&!second.zone.equals(r.zone));
        denied(()->q.completeRead(r,counts(r),NOW+5003,6003));
        q.readFailed(second);check(!q.usable(NOW+5003,6003));
        if(args.length==1&&args[0].equals("--emit")){System.out.println(text);return;}
        var captured=queue(); var ct=captured.beginRead(ZONE,NOW,1000);
        check(!captured.readLive(ct,NOW,1000));
        check(captured.claimRead(ct,NOW,1000) && !captured.claimRead(ct,NOW,1000));
        check(captured.readLive(ct,NOW,1000));
        for(var window:ct.windows) {
            check(ct.queryEnd(window).equals(window.end.isBefore(ct.observedAt)?window.end:ct.observedAt));
        }
        check(ct.queryEnd(ct.windows.get(6)).equals(ct.windows.get(6).start));
        check(StepsSnapshotRetry.validatedCount(null)==null);
        check(StepsSnapshotRetry.validatedCount(0L)==0L && StepsSnapshotRetry.validatedCount(1000000L)==1000000L);
        denied(()->StepsSnapshotRetry.validatedCount(-1L));
        denied(()->StepsSnapshotRetry.validatedCount(1000001L));
        captured.completeRead(ct,counts(ct),NOW+1,1001);
        check(!captured.readLive(ct,NOW+1,1001) && !captured.claimRead(ct,NOW+1,1001));
        captured.close();
        var expiredReadQueue=queue();var et=expiredReadQueue.beginRead(ZONE,NOW,1000);
        check(expiredReadQueue.claimRead(et,NOW,1000) && !expiredReadQueue.readLive(et,NOW+300000,301000));
        var bad=queue();var bt=bad.beginRead(ZONE,NOW,1000);
        denied(()->bad.completeRead(bt,Collections.nCopies(bt.windows.size(),null),NOW,1000));
        check(!bad.usable(NOW,1000));
        var midnightQ=queue(); var midnight=midnightQ.beginRead(ZONE,NOW,1000); var midnightCounts=counts(midnight); midnightCounts.set(6,0L);
        denied(()->midnightQ.completeRead(midnight,midnightCounts,NOW,1000));
        check(!midnightQ.usable(NOW,1000));
        for(long badCount:new long[]{-1,1000001}) {
            var invalid=queue();var invalidRead=invalid.beginRead(ZONE,NOW,1000);
            var invalidCounts=counts(invalidRead);invalidCounts.set(0,badCount);
            denied(()->invalid.completeRead(invalidRead,invalidCounts,NOW,1000));
            check(!invalid.usable(NOW,1000));
        }
        var shortRead=queue();var shortTicket=shortRead.beginRead(ZONE,NOW,1000);
        denied(()->shortRead.completeRead(shortTicket,Collections.emptyList(),NOW,1000));
        check(!shortRead.usable(NOW,1000));
        var validZero=queue();var zeroRead=validZero.beginRead(ZONE,NOW+1,1001);
        var zeros=new ArrayList<Long>(Collections.nCopies(zeroRead.windows.size(),null));zeros.set(6,0L);
        validZero.completeRead(zeroRead,zeros,NOW+1,1001);
        var zeroAttempt=validZero.beginAttempt(NOW+1,1001);
        check(new String(validZero.bodyFor(zeroAttempt,NOW+1,1001),StandardCharsets.UTF_8).contains("\"steps\":0"));
        validZero.terminalFailure(zeroAttempt);check(!validZero.usable(NOW+1,1001));
        var wrongAck=queue();stage(wrongAck);var w=wrongAck.beginAttempt(NOW+1,1001);wrongAck.bodyFor(w,NOW+1,1001);
        denied(()->wrongAck.acknowledge(w,ascii("{\"revision\":5}"),NOW+1,1001));check(!wrongAck.usable(NOW+1,1001));
        var retry=queue();stage(retry);
        long wall=NOW+1,mono=1001;
        for(int i=0;i<3;i++){
            var f=retry.beginAttempt(wall,mono);check(f!=null);check(Arrays.equals(original,retry.bodyFor(f,wall,mono)));
            retry.retryableFailure(f,wall,mono);wall+=i==0?5000:15000;mono+=i==0?5000:15000;
        }
        check(!retry.usable(wall,mono)&&retry.beginAttempt(wall,mono)==null);
        var old=queue();stage(old);check(old.beginAttempt(NOW+300000,301000)==null&&!old.usable(NOW+300000,301000));
        var clock=queue();stage(clock);check(clock.beginAttempt(NOW,1001)==null&&!clock.usable(NOW+2,1002));
        var monotonic=queue();stage(monotonic);check(monotonic.beginAttempt(NOW+1,999)==null&&!monotonic.usable(NOW+2,1002));
        var expired=new StepsSnapshotRetry(3,NOW,NOW+1000);stage(expired);check(expired.beginAttempt(NOW+1000,2000)==null);
        var cancelled=queue();stage(cancelled);var ticket=cancelled.beginAttempt(NOW+1,1001);cancelled.close();
        denied(()->cancelled.bodyFor(ticket,NOW+1,1001));check(!cancelled.usable(NOW+1,1001));
        // Terminal status uses the exact current read and the LAST ACK, not next revision.
        var statusQ=queue();stage(statusQ);var snap=statusQ.beginAttempt(NOW+1,1001);
        statusQ.bodyFor(snap,NOW+1,1001);statusQ.acknowledge(snap,ascii("{\"revision\":4}"),NOW+1,1001);
        var failedRead=statusQ.beginRead(ZONE,NOW+2,1002);
        denied(()->statusQ.beginStatus(r,StepsSnapshotRetry.Status.ERROR,NOW+2,1002));
        denied(()->statusQ.beginStatus(failedRead,StepsSnapshotRetry.Status.ERROR,NOW+2,1002)); // unclaimed cannot reserve terminal status
        check(statusQ.claimRead(failedRead,NOW+2,1002));
        var status=statusQ.beginStatus(failedRead,StepsSnapshotRetry.Status.PERMISSION_REQUIRED,NOW+2,1002);
        check(status.isStatus&&status.revision==4&&statusQ.ownsStatus(status));
        check(statusQ.beginAttempt(NOW+2,1002)==null);
        denied(()->statusQ.completeRead(failedRead,counts(failedRead),NOW+2,1002));
        check(Arrays.equals(statusQ.bodyFor(status,NOW+2,1002),ascii("{\"revision\":4,\"status\":\"permission-required\"}")));
        statusQ.acknowledge(status,ascii("{\"revoked\":true}"),NOW+2,1002);
        check(!statusQ.usable(NOW+2,1002)&&status.cancellation.isCancelled());
        denied(()->statusQ.acknowledge(status,ascii("{\"revoked\":true}"),NOW+2,1002));
        var staged=queue();var stagedRead=stage(staged);
        denied(()->staged.beginStatus(stagedRead,StepsSnapshotRetry.Status.ERROR,NOW+1,1001));
        for(var state:StepsSnapshotRetry.Status.values()){
            var terminal=new StepsSnapshotRetry(0,NOW,NOW+3600000);
            var read=terminal.beginRead(ZONE,NOW,1000);check(terminal.claimRead(read,NOW,1000));var t=terminal.beginStatus(read,state,NOW,1000);
            check(t.revision==0);terminal.bodyFor(t,NOW,1000);
            denied(()->terminal.retryableFailure(t,NOW,1000));
            check(!terminal.usable(NOW,1000)&&terminal.beginAttempt(NOW+5000,6000)==null);
        }
        var wrongStatus=queue();var sr=wrongStatus.beginRead(ZONE,NOW,1000);
        check(wrongStatus.claimRead(sr,NOW,1000));
        var sa=wrongStatus.beginStatus(sr,StepsSnapshotRetry.Status.NO_READABLE_DATA,NOW,1000);
        wrongStatus.bodyFor(sa,NOW,1000);
        denied(()->wrongStatus.acknowledge(sa,ascii("{\"revoked\":false}"),NOW,1000));
        check(!wrongStatus.usable(NOW,1000));
        var staleStatus=queue();var ss=staleStatus.beginRead(ZONE,NOW,1000);
        check(staleStatus.claimRead(ss,NOW,1000));
        denied(()->staleStatus.beginStatus(ss,StepsSnapshotRetry.Status.ERROR,NOW+300000,301000));
        check(!staleStatus.usable(NOW+300000,301000));
        // A transport cancellation is terminal, including a late ACK.
        var aborted=queue();stage(aborted);var ar=aborted.beginAttempt(NOW+1,1001);
        aborted.bodyFor(ar,NOW+1,1001);ar.cancellation.cancel();
        denied(()->aborted.acknowledge(ar,ascii("{\"revision\":4}"),NOW+1,1001));
        check(!aborted.usable(NOW+1,1001));
        // A scope close racing a late socket attachment always cancels it.
        for(int i=0;i<100;i++){
            var race=queue();stage(race);var f=race.beginAttempt(NOW+1,1001);
            race.bodyFor(f,NOW+1,1001);
            var cancels=new AtomicInteger();var gate=new CountDownLatch(1);
            Thread attach=new Thread(()->{try{gate.await();f.cancellation.attach(cancels::incrementAndGet);}
                catch(InterruptedException e){throw new AssertionError(e);}});
            Thread close=new Thread(()->{try{gate.await();race.close();}
                catch(InterruptedException e){throw new AssertionError(e);}});
            attach.start();close.start();gate.countDown();attach.join();close.join();
            check(cancels.get()==1 && f.cancellation.isCancelled() && !race.usable(NOW+1,1001));
        }
        // Multiple native scheduling callbacks cannot reserve two attempts.
        for(int i=0;i<40;i++){
            var race=queue();stage(race);var wins=new AtomicInteger();var go=new CountDownLatch(1);
            Runnable contender=()->{try{go.await();if(race.beginAttempt(NOW+1,1001)!=null)wins.incrementAndGet();}
                catch(InterruptedException e){throw new AssertionError(e);}};
            Thread t1=new Thread(contender),t2=new Thread(contender);t1.start();t2.start();go.countDown();t1.join();t2.join();check(wins.get()==1);
        }
        System.out.println("Synthetic JVM steps retry: "+checks+" assertions passed");
    }
}
