package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

/** Synthetic pure policy tests: no OS vault, session or health records. */
public final class StepsGrantVaultPolicy {
    static final String ORIGIN="https://isolated.example", OTHER="https://other.example";
    static final String SESSION="70030948bb899933eaf8ac47c88cbaff71b2b61addbb0854cccf67bf0473af53", CONNECTION="11111111-1111-1111-1111-111111111111",
        GENERATION="22222222-2222-2222-2222-222222222222";
    static final long NOW=1700000000000L;
    static int checks;
    static void check(boolean result) { if(!result) throw new AssertionError("Grant policy check "+(checks+1)); checks++; }
    interface Action { void run() throws Exception; }
    static void denied(Action action) throws Exception {
        boolean failed=false; try { action.run(); } catch(IllegalStateException|IllegalArgumentException e) { failed=true; }
        check(failed);
    }
    static final class Memory implements StepsGrantVault.Storage {
        byte[] bytes; boolean failClear,failWrite,failRead;
        public byte[] read() { if(failRead) throw new IllegalStateException("synthetic read error"); return bytes==null?null:bytes.clone(); }
        public void write(byte[] value) {
            if(bytes!=null) throw new IllegalStateException("synthetic immutable slot");
            bytes=value.clone(); if(failWrite) throw new IllegalStateException("synthetic ambiguous write");
        }
        public void clear() { if(failClear) throw new IllegalStateException("synthetic clear failure"); bytes=null; }
    }
    static StepsGrantVault.Scope scope(String origin,String owner,String session,String connection,String generation) throws Exception {
        return StepsGrantVault.Scope.verified(origin,owner,session,connection,generation);
    }
    static byte[] bytes(String value) { return value.getBytes(StandardCharsets.UTF_8); }
    static StepsGrantControl.Receipt issue(Started ticket,int version,long expiry,long now) throws Exception {
        return StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+expiry+",\"version\":"+version+"}"),version-1,now,ORIGIN,ticket.tokenHash);
    }
    static StepsGrantControl.ReleaseReceipt released(String origin,String token) throws Exception {
        return StepsGrantControl.releasedReceipt(bytes("{\"revoked\":true}"),origin,token);
    }
    static String release(StepsGrantVault vault) throws Exception {
        vault.invalidate();
        var ticket=vault.prepareRelease(ORIGIN);
        check(ticket!=null && !ticket.toString().contains(ticket.token));
        vault.confirmRelease(ticket,released(ORIGIN,ticket.token));
        check(vault.prepareRelease(ORIGIN)==null);
        return ticket.token;
    }
    static final String COOKIE=CONNECTION+GENERATION, OTHER_COOKIE=GENERATION+CONNECTION;
    static final String SIG="b".repeat(128);
    static StepsContextPolicy.Context context(String origin,String owner,String cookie,String connection,String generation,int version,int revision) throws Exception {
        var ticket=new StepsContextPolicy.Ticket(origin,cookie,1000,true);
        return ticket.accept(cookie,1000,true,owner,StepsClaimCodec.PLATFORM,connection,generation,version,revision,StepsClaimCodec.CONSENT);
    }
    static StepsContextPolicy.Context context(int version,int revision) throws Exception {
        return context(ORIGIN,"synthetic-owner",COOKIE,CONNECTION,GENERATION,version,revision);
    }
    static String journalDigest(Memory m) throws Exception {
        var fields=new String(m.bytes,StandardCharsets.UTF_8).split("\n");
        return StepsClaimCodec.sha256(fields[3]);
    }
    static void recoveryLeasePolicy() throws Exception {
        Memory m=new Memory(); var v=new StepsGrantVault(m);
        var owner=scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        denied(()->v.beginRecovery(ORIGIN,false));
        check(v.beginRecovery(ORIGIN,true)==null && m.bytes==null);
        var active=start(v,1,NOW,true,false);
        finish(v,active,false,issue(active,2,NOW+1000,NOW),NOW);
        denied(()->v.beginRecovery(ORIGIN,false));
        check(v.load(owner,NOW)!=null);
        var recovery=v.beginRecovery(ORIGIN,true);
        check(recovery!=null && v.load(owner,NOW)==null);
        check(StepsClaimCodec.sha256(recovery.release.token).equals(active.tokenHash));
        denied(()->v.beginRecovery(ORIGIN,true));
        denied(()->v.prepareRelease(ORIGIN));
        denied(()->v.confirmRelease(recovery.release,released(ORIGIN,recovery.release.token)));
        denied(()->start(v,2,NOW,true,false));
        v.abandonRecovery(recovery);
        check(m.bytes!=null);
        var retry=v.beginRecovery(ORIGIN,true);
        check(retry!=recovery && retry.release==recovery.release);
        v.abandonRecovery(recovery);
        denied(()->v.finishRecovery(recovery,released(ORIGIN,recovery.release.token)));
        denied(()->v.finishRecovery(retry,released(OTHER,retry.release.token)));
        m.failClear=true;
        denied(()->v.finishRecovery(retry,released(ORIGIN,retry.release.token)));
        check(m.bytes!=null);
        v.abandonRecovery(retry);
        m.failClear=false;
        var retry2=v.beginRecovery(ORIGIN,true);
        check(retry2.release==recovery.release);
        v.finishRecovery(retry2,released(ORIGIN,retry2.release.token));
        check(m.bytes==null && v.beginRecovery(ORIGIN,true)==null);
        var pending=start(v,2,NOW,true,false);
        var stop=v.beginRecovery(ORIGIN,true);
        denied(()->finish(v,pending,false,issue(pending,3,NOW+1000,NOW),NOW));
        v.abandonRecovery(stop);
        // Simulate new process only after previous process is gone.
        var restart=new StepsGrantVault(m);
        denied(()->restart.beginRecovery(OTHER,true));
        var recovered=restart.beginRecovery(ORIGIN,true);
        check(StepsClaimCodec.sha256(recovered.release.token).equals(pending.tokenHash));
        restart.finishRecovery(recovered,released(ORIGIN,recovered.release.token));
        m.failRead=true;
        denied(()->restart.beginRecovery(ORIGIN,true));
        m.failRead=false;
        check(restart.beginRecovery(ORIGIN,true)==null);
        // Multiple scenes cannot race a single release lease.
        for(int i=0;i<20;i++) {
            var mem=new Memory(); var shared=new StepsGrantVault(mem);
            start(shared,2,NOW,true,false);
            var winners=new AtomicInteger(); var go=new CountDownLatch(1);
            Runnable contender=()->{try {go.await();shared.beginRecovery(ORIGIN,true);winners.incrementAndGet();}
                catch(IllegalStateException expected){}catch(Exception e){throw new AssertionError(e);}};
            Thread a=new Thread(contender),b=new Thread(contender);a.start();b.start();go.countDown();a.join();b.join();
            check(winners.get()==1 && mem.bytes!=null);
        }
    }
    static void snapshotLifecyclePolicy() throws Exception {
        var m=new Memory(); var v=new StepsGrantVault(m);
        var owner=scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        var other=scope(ORIGIN,"other",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        check(v.snapshotRetry(owner,NOW,1000)==null);
        var active=start(v,1,NOW,true,false);
        check(v.snapshotRetry(owner,NOW,1000)==null);
        finish(v,active,false,issue(active,2,NOW+3600000,NOW),NOW);
        var q=v.snapshotRetry(owner,NOW,1000);
        check(q!=null && q==v.snapshotRetry(owner,NOW,1000));
        var read=q.beginRead(java.time.ZoneId.of("Asia/Jerusalem"),NOW,1000);
        check(read.revision==4);
        check(!v.checkSnapshotRead(owner,q,read,false,NOW,1000));
        check(v.checkSnapshotRead(owner,q,read,true,NOW,1000));
        check(!v.checkSnapshotRead(owner,q,read,true,NOW,1000));
        check(!v.checkSnapshotRead(other,q,read,false,NOW,1000));
        check(v.checkSnapshotRead(owner,q,read,false,NOW,1000));
        var counts=new java.util.ArrayList<Long>(java.util.Collections.nCopies(read.windows.size(),null));
        counts.set(0,42L);
        var journal=m.bytes.clone(); v.completeSnapshotRead(owner,q,read,counts,NOW+1,1001);
        // A late reader callback after staging must not even inspect storage
        // or advance/roll back the clock of the valid pending snapshot.
        m.failRead=true;
        check(!v.checkSnapshotRead(owner,q,read,false,NOW,1000));
        check(!v.checkSnapshotRead(owner,q,read,true,NOW,1000));
        v.failSnapshotRead(owner,q,read);
        denied(()->v.completeSnapshotRead(owner,q,read,counts,NOW+1,1001));
        m.failRead=false;
        check(v.load(owner,NOW+1)!=null);
        var a=q.beginAttempt(NOW+1,1001);
        denied(()->v.authorizeSnapshotDispatch(owner,q,a,OTHER,NOW+1,1001));
        var wire=v.authorizeSnapshotDispatch(owner,q,a,ORIGIN,NOW+1,1001);
        check(StepsClaimCodec.sha256(wire.authorizationFor(ORIGIN,NOW+1,1001).substring(7)).equals(active.tokenHash));
        denied(()->wire.authorizationFor(OTHER,NOW+1,1001));
        denied(()->wire.authorizationFor(ORIGIN,NOW+1,1001));
        // Duplicate dispatch must not consult the protected journal or clock.
        m.failRead=true;
        denied(()->v.authorizeSnapshotDispatch(owner,q,a,ORIGIN,NOW+999999,999999));
        m.failRead=false;
        check(v.checkSnapshotDispatch(owner,q,a,NOW+1,1001));
        check(new String(wire.body(),StandardCharsets.UTF_8).contains("\"revision\":4"));
        check(!wire.toString().contains("dcsteps_") && java.util.Arrays.equals(m.bytes,journal));
        var copy=wire.body();copy[0]=0;check(wire.body()[0]=='{');
        check(v.checkSnapshotDispatch(owner,q,a,NOW+1,1001));
        check(!v.checkSnapshotDispatch(other,q,a,NOW+1,1001));
        denied(()->v.acknowledgeSnapshot(other,q,a,bytes("{\"revision\":4}"),NOW+1,1001));
        v.failSnapshotAttempt(other,q,a);
        check(v.checkSnapshotDispatch(owner,q,a,NOW+1,1001));
        v.retrySnapshot(owner,q,a,NOW+1,1001);
        var b=q.beginAttempt(NOW+5001,6001);
        check(b!=null);
        var repeat=v.authorizeSnapshotDispatch(owner,q,b,ORIGIN,NOW+5001,6001);
        check(java.util.Arrays.equals(wire.body(),repeat.body()));
        // A stale retry completion cannot touch current grant, clock or storage.
        m.failRead=true;
        denied(()->v.authorizeSnapshotDispatch(owner,q,a,ORIGIN,NOW+999999,999999));
        check(!v.checkSnapshotDispatch(owner,q,a,NOW+5001,6001));
        denied(()->v.acknowledgeSnapshot(owner,q,a,bytes("{\"revision\":4}"),NOW+5001,6001));
        denied(()->v.retrySnapshot(owner,q,a,NOW+5001,6001));
        v.failSnapshotAttempt(owner,q,a);
        m.failRead=false;
        check(v.checkSnapshotDispatch(owner,q,b,NOW+5001,6001));
        var cancelledSocket=new java.util.concurrent.atomic.AtomicInteger();
        check(b.cancellation.attach(cancelledSocket::incrementAndGet));
        // A confirmed different account closes the retained pipeline immediately.
        check(v.snapshotRetry(other,NOW+5001,6001)==null && !q.usable(NOW+5001,6001));
        check(b.cancellation.isCancelled() && cancelledSocket.get()==1);
        denied(()->repeat.authorizationFor(ORIGIN,NOW+5001,6001));
        denied(()->q.acknowledge(b,bytes("{\"revision\":4}"),NOW+5001,6001));
        check(v.snapshotRetry(owner,NOW+5001,6001)==null && java.util.Arrays.equals(m.bytes,journal));
        release(v);
        // A replacement activation never accepts a previous attempt, even if
        // time, source revision and account are identical.
        var next=start(v,1,NOW,true,false);
        finish(v,next,false,issue(next,2,NOW+1000,NOW),NOW);
        var newQ=v.snapshotRetry(owner,NOW,1000);
        check(newQ!=q);
        var newRead=newQ.beginRead(java.time.ZoneId.of("Asia/Jerusalem"),NOW,1000);
        check(v.checkSnapshotRead(owner,newQ,newRead,true,NOW,1000));
        check(!v.checkSnapshotRead(other,q,read,false,NOW,1000));
        check(!v.checkSnapshotRead(owner,newQ,read,false,NOW,1000));
        check(v.checkSnapshotRead(owner,newQ,newRead,false,NOW,1000));
        denied(()->v.authorizeSnapshotDispatch(owner,q,b,ORIGIN,NOW,1000));
        v.failSnapshotAttempt(owner,q,b);
        check(v.checkSnapshotRead(owner,newQ,newRead,false,NOW,1000));
        newQ.completeRead(newRead,counts,NOW,1000);
        var newAttempt=newQ.beginAttempt(NOW,1000);
        v.authorizeSnapshotDispatch(owner,newQ,newAttempt,ORIGIN,NOW,1000);
        var newJournal=m.bytes.clone();
        // Protected journal becomes unreadable after extraction; even an
        // exact server ACK cannot advance this local revision.
        m.failRead=true;
        denied(()->v.acknowledgeSnapshot(owner,newQ,newAttempt,bytes("{\"revision\":4}"),NOW,1000));
        m.failRead=false;
        check(newQ.isClosed() && v.load(owner,NOW)==null);
        check(v.prepareRelease(ORIGIN)!=null && java.util.Arrays.equals(m.bytes,newJournal));
        check(!newQ.usable(NOW,1000) && v.snapshotRetry(owner,NOW,1000)==null);
        release(v);
        var third=start(v,1,NOW,true,false);
        finish(v,third,false,issue(third,2,NOW+1000,NOW),NOW);
        var thirdQ=v.snapshotRetry(owner,NOW,1000);
        var thirdRead=thirdQ.beginRead(java.time.ZoneId.of("Asia/Jerusalem"),NOW,1000);
        thirdQ.completeRead(thirdRead,counts,NOW,1000);
        var thirdAttempt=thirdQ.beginAttempt(NOW,1000);
        v.failSnapshotAttempt(owner,thirdQ,thirdAttempt);
        check(thirdQ.isClosed() && thirdAttempt.cancellation.isCancelled());
        check(v.load(owner,NOW)==null && v.prepareRelease(ORIGIN)!=null);
        release(v);
        var reporting=start(v,1,NOW,true,false);
        finish(v,reporting,false,issue(reporting,2,NOW+1000,NOW),NOW);
        var statusQ=v.snapshotRetry(owner,NOW,1000);
        var statusRead=statusQ.beginRead(java.time.ZoneId.of("Asia/Jerusalem"),NOW,1000);
        denied(()->v.prepareSnapshotStatus(owner,statusQ,statusRead,StepsSnapshotRetry.Status.ERROR,NOW,1000));
        check(v.checkSnapshotRead(owner,statusQ,statusRead,true,NOW,1000));
        var status=v.prepareSnapshotStatus(owner,statusQ,statusRead,StepsSnapshotRetry.Status.ERROR,NOW,1000);
        m.failRead=true;
        denied(()->v.prepareSnapshotStatus(owner,statusQ,statusRead,StepsSnapshotRetry.Status.ERROR,NOW+999999,999999));
        m.failRead=false;
        check(v.load(owner,NOW)!=null);
        var statusJournal=m.bytes.clone();
        var report=v.authorizeSnapshotDispatch(owner,statusQ,status,ORIGIN,NOW,1000);
        check(java.util.Arrays.equals(report.body(),bytes("{\"revision\":3,\"status\":\"error\"}")));
        check(StepsClaimCodec.sha256(report.authorizationFor(ORIGIN,NOW,1000).substring(7)).equals(reporting.tokenHash));
        v.acknowledgeSnapshot(owner,statusQ,status,bytes("{\"revoked\":true}"),NOW,1000);
        check(v.prepareRelease(ORIGIN)!=null);
        check(v.load(owner,NOW)==null&&java.util.Arrays.equals(m.bytes,statusJournal));
        denied(()->start(v,1,NOW,true,false));
        release(v);
        var replacement=start(v,1,NOW,true,false);
        finish(v,replacement,false,issue(replacement,2,NOW+1000,NOW),NOW);
        var replacementQ=v.snapshotRetry(owner,NOW,1000);
        v.retireStatus(statusQ,status);v.retireStatus(replacementQ,status);
        check(v.snapshotRetry(owner,NOW,1000)==replacementQ);
        release(v);
        var last=start(v,1,NOW,true,false);
        finish(v,last,false,issue(last,2,NOW+1000,NOW),NOW);
        v.invalidate(); // simulate old singleton gone: protected journal release only
        var restart=new StepsGrantVault(m);
        check(restart.snapshotRetry(owner,NOW,1000)==null && restart.prepareRelease(ORIGIN)!=null);
        release(restart);
    }
    static void capturedReadCompletionPolicy() throws Exception {
        var m=new Memory(); var v=new StepsGrantVault(m);
        var owner=scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        var other=scope(ORIGIN,"other",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        var zone=java.time.ZoneId.of("Asia/Jerusalem");
        var grant=start(v,1,NOW,true,false);
        finish(v,grant,false,issue(grant,2,NOW+60000,NOW),NOW);
        var q=v.snapshotRetry(owner,NOW,1000);
        var old=q.beginRead(zone,NOW,1000);
        var counts=new java.util.ArrayList<Long>(java.util.Collections.nCopies(old.windows.size(),null));
        counts.set(0,42L); counts.set(1,0L);
        denied(()->v.completeSnapshotRead(owner,q,old,counts,NOW,1000)); // not claimed
        check(v.checkSnapshotRead(owner,q,old,true,NOW,1000));
        v.completeSnapshotRead(owner,q,old,counts,NOW,1000);
        var sent=q.beginAttempt(NOW,1000);
        v.authorizeSnapshotDispatch(owner,q,sent,ORIGIN,NOW,1000);
        v.acknowledgeSnapshot(owner,q,sent,bytes("{\"revision\":4}"),NOW,1000);
        var next=q.beginRead(zone,NOW+1,1001);
        check(v.checkSnapshotRead(owner,q,next,true,NOW+1,1001));
        var journal=m.bytes.clone();
        m.failRead=true;
        // Earlier ticket of the SAME activation; duplicate claim or old
        // completion cannot cause storage/clock failure of the successor.
        check(!v.checkSnapshotRead(owner,q,old,false,NOW,1000));
        check(!v.checkSnapshotRead(owner,q,next,true,NOW+999999,999999));
        denied(()->v.completeSnapshotRead(owner,q,old,counts,NOW,1000));
        denied(()->v.prepareSnapshotStatus(owner,q,old,StepsSnapshotRetry.Status.ERROR,NOW,1000));
        denied(()->v.prepareSnapshotStatus(other,q,next,StepsSnapshotRetry.Status.ERROR,NOW+999999,999999));
        v.failSnapshotRead(owner,q,old); v.failSnapshotRead(other,q,next);
        m.failRead=false;
        check(v.checkSnapshotRead(owner,q,next,false,NOW+1,1001));
        v.failSnapshotRead(owner,q,next);
        check(q.isClosed() && v.load(owner,NOW+1)==null);
        check(v.prepareRelease(ORIGIN)!=null && java.util.Arrays.equals(m.bytes,journal));
        release(v);
        // Current claimed read with unavailable storage or invalid counts
        // is immediately release-only (no polling and no pending health body).
        for(boolean storageFailure:new boolean[]{true,false}) {
            var g=start(v,1,NOW,true,false);
            finish(v,g,false,issue(g,2,NOW+60000,NOW),NOW);
            var fresh=v.snapshotRetry(owner,NOW,1000);
            var ticket=fresh.beginRead(zone,NOW,1000);
            check(v.checkSnapshotRead(owner,fresh,ticket,true,NOW,1000));
            var freshJournal=m.bytes.clone(); m.failRead=storageFailure;
            var bad=storageFailure?counts:java.util.Collections.<Long>emptyList();
            denied(()->v.completeSnapshotRead(owner,fresh,ticket,bad,NOW,1000));
            m.failRead=false;
            check(fresh.isClosed() && fresh.beginAttempt(NOW,1000)==null);
            check(v.load(owner,NOW)==null && v.prepareRelease(ORIGIN)!=null);
            check(java.util.Arrays.equals(m.bytes,freshJournal));
            release(v);
        }
        var sg=start(v,1,NOW,true,false);
        finish(v,sg,false,issue(sg,2,NOW+60000,NOW),NOW);
        var sq=v.snapshotRetry(owner,NOW,1000);
        var st=sq.beginRead(zone,NOW,1000);
        check(v.checkSnapshotRead(owner,sq,st,true,NOW,1000));
        var exactJournal=m.bytes.clone();
        m.failRead=true;
        denied(()->v.prepareSnapshotStatus(owner,sq,st,StepsSnapshotRetry.Status.ERROR,NOW,1000));
        m.failRead=false;
        check(sq.isClosed() && v.load(owner,NOW)==null && v.prepareRelease(ORIGIN)!=null);
        check(java.util.Arrays.equals(m.bytes,exactJournal));
        release(v);
    }
    // Synthetic, idle committed owners: no OS wake or sample is needed to
    // observe expiration. The exact release journal remains untouched.
    static void idleExpiryPolicy() throws Exception {
        var memory=new Memory(); var v=new StepsGrantVault(memory);
        StepsGrantVault.ExecutionOwner stale=null;
        for(int mode=0;mode<4;mode++) {
            var review=v.reviewBackground(context(1,3),1000);
            var grant=startBackground(v,1,NOW,false,review);
            finish(v,grant,false,issue(grant,2,NOW+60000,NOW),NOW);
            var owner=v.claimExecutionOwner(grant.issue,NOW+100,1100);
            check(owner!=null);
            var journal=memory.bytes.clone();
            memory.failRead=true;
            check(v.executionOwnerRemainingMillis(owner,NOW+100,1100)==59900);
            check(v.executionOwnerRemainingMillis(owner,NOW+200,1100)==59800);
            check(v.executionOwnerRemainingMillis(owner,NOW+100,1200)==59800);
            if(stale!=null) {
                check(v.executionOwnerRemainingMillis(stale,Long.MAX_VALUE,Long.MAX_VALUE)==0);
                check(v.executionOwnerCurrent(owner));
            }
            var retired=new AtomicInteger();
            check(owner.retirement.observe(retired::incrementAndGet)!=null);
            // Server expiry, elapsed budget (even if wall did not advance),
            // backwards wall or backwards monotonic clocks.
            long wall=mode==0?NOW+60000:mode==2?NOW+99:NOW+100;
            long mono=mode==1?61000:mode==3?1099:1100;
            check(v.executionOwnerRemainingMillis(owner,wall,mono)==0);
            check(!v.executionOwnerCurrent(owner) && owner.pipeline.isClosed() && retired.get()==1);
            check(v.executionOwnerRemainingMillis(owner,NOW+100,1100)==0 && retired.get()==1);
            check(java.util.Arrays.equals(journal,memory.bytes));
            memory.failRead=false;
            check(v.prepareRelease(ORIGIN)!=null);
            release(v); stale=owner;
        }
        // Expiry during an in-flight attempt cancels the exact transport
        // callback, not just the UI. The underlying remote request may already
        // have been sent; the journal must remain available for reconciliation.
        var review=v.reviewBackground(context(1,3),1000);
        var grant=startBackground(v,1,NOW,false,review);
        finish(v,grant,false,issue(grant,2,NOW+60000,NOW),NOW);
        var exact=v.claimExecutionOwner(grant.issue,NOW,1000);
        var q=exact.pipeline;
        var read=q.beginRead(java.time.ZoneId.of("Asia/Jerusalem"),NOW,1000);
        check(v.checkSnapshotRead(exact.scope,q,read,true,NOW,1000));
        var counts=new java.util.ArrayList<Long>(java.util.Collections.nCopies(read.windows.size(),null));
        counts.set(0,7L);
        v.completeSnapshotRead(exact.scope,q,read,counts,NOW,1000);
        var attempt=q.beginAttempt(NOW,1000);
        v.authorizeSnapshotDispatch(exact.scope,q,attempt,ORIGIN,NOW,1000);
        var cancelled=new AtomicInteger();
        check(attempt.cancellation.attach(cancelled::incrementAndGet));
        var journal=memory.bytes.clone();
        check(v.executionOwnerRemainingMillis(exact,NOW,61000)==0);
        check(cancelled.get()==1 && attempt.cancellation.isCancelled() && q.isClosed());
        check(java.util.Arrays.equals(journal,memory.bytes) && v.prepareRelease(ORIGIN)!=null);
        release(v);
    }
    static void executionOwnerPolicy() throws Exception {
        var m=new Memory(); var v=new StepsGrantVault(m);
        var c=context(1,3);
        denied(()->v.reviewBackground(c,-1));
        // Consent cannot migrate across vaults or account/session/revision.
        var foreign=v.reviewBackground(c,1000);
        var otherVault=new StepsGrantVault(new Memory());
        denied(()->otherVault.beginBackgroundIssue(foreign,c,NOW,1000,true,true));
        foreign.cancel();
        denied(()->v.beginBackgroundIssue(foreign,c,NOW,1000,true,true));
        for(var fresh:new StepsContextPolicy.Context[]{context(2,3),context(1,4),
                context(ORIGIN,"other",COOKIE,CONNECTION,GENERATION,1,3),
                context(ORIGIN,"synthetic-owner",OTHER_COOKIE,CONNECTION,GENERATION,1,3)}) {
            var review=v.reviewBackground(c,1000);
            denied(()->v.beginBackgroundIssue(review,fresh,NOW,1000,true,true));
            denied(()->v.beginBackgroundIssue(review,c,NOW,1000,true,true));
        }
        for(long mono:new long[]{999,91001}) {
            var review=v.reviewBackground(c,1000);
            denied(()->v.beginBackgroundIssue(review,c,NOW,mono,true,true));
        }
        for(boolean live:new boolean[]{false,true}) {
            var review=v.reviewBackground(c,1000);
            denied(()->v.beginBackgroundIssue(review,c,NOW,1000,live,!live));
            denied(()->v.beginBackgroundIssue(review,c,NOW,1000,true,true));
        }
        check(m.bytes==null);
        var cancelledPending=v.reviewBackground(c,1000);
        var reviewRoot=new StepsContextCancellation();
        var reviewSequence=new StepsContextCancellation.Sequence(reviewRoot);
        var pending=v.beginBackgroundIssue(cancelledPending,c,NOW,91000,true,true,reviewRoot::cancel);
        check(reviewSequence.arm(()->v.invalidateIssue(pending)));
        var pendingJournal=m.bytes.clone();
        check(!cancelledPending.isCancelled());
        cancelledPending.cancel();
        check(cancelledPending.isCancelled() && reviewRoot.isCancelled() && !reviewSequence.isActive());
        denied(()->v.prepareSigning(pending,c,NOW,true));
        check(v.claimExecutionOwner(pending,NOW,1000)==null);
        check(java.util.Arrays.equals(m.bytes,pendingJournal));
        release(v);
        var grantTest=start(v,1,NOW,true,false);
        finish(v,grantTest,false,issue(grantTest,2,NOW+60000,NOW),NOW);
        m.failRead=true;
        check(v.claimExecutionOwner(grantTest.issue,NOW+999999,999999)==null); // grant test is not background consent
        m.failRead=false;
        check(v.load(scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION),NOW)!=null);
        release(v);
        var firstReview=v.reviewBackground(context(1,3),1000);
        var first=startBackground(v,1,NOW,false,firstReview);
        check(v.claimExecutionOwner(first.issue,NOW,1000)==null); // issue is pending
        finish(v,first,false,issue(first,2,NOW+60000,NOW),NOW);
        var execution=v.claimExecutionOwner(first.issue,NOW,1000);
        check(execution!=null && v.executionOwnerCurrent(execution));
        var retirements=new AtomicInteger();
        check(execution.retirement.observe(retirements::incrementAndGet)!=null);
        var journal=m.bytes.clone();
        m.failRead=true;
        check(v.claimExecutionOwner(first.issue,NOW+999999,999999)==null);
        check(v.executionOwnerCurrent(execution)); // identity only, no storage/clock
        m.failRead=false;
        var q=execution.pipeline;
        var ticket=q.beginRead(java.time.ZoneId.of("Asia/Jerusalem"),NOW,1000);
        check(v.checkSnapshotRead(execution.scope,q,ticket,true,NOW,1000));
        var counts=new java.util.ArrayList<Long>(java.util.Collections.nCopies(ticket.windows.size(),null));
        counts.set(0,7L);
        v.completeSnapshotRead(execution.scope,q,ticket,counts,NOW,1000);
        var attempt=q.beginAttempt(NOW,1000);
        v.authorizeSnapshotDispatch(execution.scope,q,attempt,ORIGIN,NOW,1000);
        var cancelled=new AtomicInteger();
        check(attempt.cancellation.attach(cancelled::incrementAndGet));
        firstReview.cancel(); // consent cancellation owns the original activation
        check(cancelled.get()==1 && attempt.cancellation.isCancelled());
        check(execution.retirement.isCancelled() && retirements.get()==1);
        check(!v.executionOwnerCurrent(execution) && q.isClosed());
        check(v.claimExecutionOwner(first.issue,NOW,1000)==null && v.load(execution.scope,NOW)==null);
        check(java.util.Arrays.equals(m.bytes,journal) && v.prepareRelease(ORIGIN)!=null);
        v.stopExecutionOwner(execution); check(cancelled.get()==1 && retirements.get()==1);
        var restarted=new StepsGrantVault(m);
        check(restarted.claimExecutionOwner(first.issue,NOW,1000)==null && !restarted.executionOwnerCurrent(execution));
        release(v);
        // The transport root holds the exact issue invalidator across a
        // successful handoff. Losing a worker result cannot orphan an owner;
        // a second sequence reusing the root is not its cancellation owner.
        var handoffRoot=new StepsContextCancellation();
        var handoffSequence=new StepsContextCancellation.Sequence(handoffRoot);
        var handoffReview=v.reviewBackground(c,1000);
        var handoff=startBackground(v,1,NOW,false,handoffReview);
        check(handoffSequence.arm(()->v.invalidateIssue(handoff.issue)));
        finish(v,handoff,false,issue(handoff,2,NOW+60000,NOW),NOW);
        var handed=v.claimExecutionOwner(handoff.issue,NOW,1000);
        check(handed!=null && v.executionOwnerCurrent(handed));
        var idleRetirements=new AtomicInteger();
        check(handed.retirement.observe(idleRetirements::incrementAndGet)!=null);
        var duplicate=new StepsContextCancellation.Sequence(handoffRoot);
        check(!duplicate.isActive() && handoffSequence.isActive() && !handoffRoot.isCancelled());
        check(v.executionOwnerCurrent(handed));
        var handoffJournal=m.bytes.clone();
        handoffRoot.cancel();
        check(!v.executionOwnerCurrent(handed) && handed.pipeline.isClosed());
        check(handed.retirement.isCancelled() && idleRetirements.get()==1);
        check(v.claimExecutionOwner(handoff.issue,NOW,1000)==null);
        check(java.util.Arrays.equals(m.bytes,handoffJournal) && v.prepareRelease(ORIGIN)!=null);
        handoffReview.cancel();
        release(v);
        // Cancellation before the IO worker can attach its just-created issue.
        var lateRoot=new StepsContextCancellation();
        var lateSequence=new StepsContextCancellation.Sequence(lateRoot);
        var lateReview=v.reviewBackground(c,1000);
        var late=v.beginBackgroundIssue(lateReview,c,NOW,1000,true,true);
        lateRoot.cancel();
        check(!lateSequence.arm(()->v.invalidateIssue(late)));
        denied(()->v.prepareSigning(late,c,NOW,true));
        check(v.claimExecutionOwner(late,NOW,1000)==null && v.prepareRelease(ORIGIN)!=null);
        lateReview.cancel();
        release(v);
        var secondReview=v.reviewBackground(context(ORIGIN,"other",COOKIE,CONNECTION,GENERATION,2,3),1000);
        var second=startBackground(v,2,NOW,true,secondReview); // distinct verified owner
        finish(v,second,true,issue(second,3,NOW+60000,NOW),NOW);
        m.failRead=true;
        check(v.claimExecutionOwner(first.issue,NOW+999999,999999)==null);
        v.stopExecutionOwner(execution);
        m.failRead=false;
        // Competing owners for this exact issue: exactly one wins.
        var winners=new AtomicInteger();
        var winner=new java.util.concurrent.atomic.AtomicReference<StepsGrantVault.ExecutionOwner>();
        var error=new java.util.concurrent.atomic.AtomicReference<Throwable>();
        var go=new CountDownLatch(1);
        Runnable claim=()->{try {
            go.await(); var o=v.claimExecutionOwner(second.issue,NOW,1000);
            if(o!=null) { winner.set(o); winners.incrementAndGet(); }
        } catch(Throwable e) { error.set(e); }};
        Thread a=new Thread(claim), b=new Thread(claim);
        a.start();b.start();go.countDown();a.join();b.join();
        check(error.get()==null && winners.get()==1);
        var successor=winner.get();
        check(v.executionOwnerCurrent(successor) && !v.executionOwnerCurrent(execution));
        v.stopExecutionOwner(execution); firstReview.cancel();
        check(v.executionOwnerCurrent(successor) && v.load(successor.scope,NOW)!=null && !successor.retirement.isCancelled());
        v.invalidateIssue(second.issue); // foreground account/consent root invalidates exact owner
        check(!v.executionOwnerCurrent(successor) && successor.pipeline.isClosed() && successor.retirement.isCancelled());
        check(v.claimExecutionOwner(second.issue,NOW,1000)==null && v.prepareRelease(ORIGIN)!=null);
        release(v);
        var expires=startBackground(v,3,NOW,false,v.reviewBackground(context(3,3),1000));
        finish(v,expires,false,issue(expires,4,NOW+100,NOW),NOW);
        secondReview.cancel(); // first cancellation of an older review after replacement
        check(v.load(scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION),NOW)!=null);
        check(v.claimExecutionOwner(expires.issue,NOW+100,1001)==null);
        check(v.prepareRelease(ORIGIN)!=null);
        release(v);
    }
    static void executionTaskPolicy() throws Exception {
        var m=new Memory(); var v=new StepsGrantVault(m); var c=context(1,3);
        var review=v.reviewBackground(c,1000);
        var grant=startBackground(v,1,NOW,false,review);
        finish(v,grant,false,issue(grant,2,NOW+60000,NOW),NOW);
        var owner=v.claimExecutionOwner(grant.issue,NOW,1000);
        var root=new StepsContextCancellation();
        var zone=java.time.ZoneId.of("Asia/Jerusalem");
        var task=v.beginExecutionTask(owner,root,NOW,1000);
        check(task!=null && v.executionTaskCurrent(task));
        m.failRead=true;
        check(v.beginExecutionTask(owner,new StepsContextCancellation(),NOW+999999,999999)==null);
        m.failRead=false;
        var work=v.takeExecutionWork(task,zone,NOW,1000);
        check(work.read!=null && work.attempt==null);
        denied(()->v.takeExecutionWork(task,zone,NOW+999999,999999));
        check(v.checkSnapshotRead(owner.scope,owner.pipeline,work.read,true,NOW,1000));
        var counts=new java.util.ArrayList<Long>(java.util.Collections.nCopies(work.read.windows.size(),null));
        counts.set(0,7L);
        v.completeSnapshotRead(owner.scope,owner.pipeline,work.read,counts,NOW,1000);
        var attempt=v.takeExecutionSend(task,NOW,1000);
        var dispatch=v.authorizeSnapshotDispatch(owner.scope,owner.pipeline,attempt,ORIGIN,NOW,1000);
        check(task.lease.bind(attempt.cancellation));
        denied(()->v.takeExecutionSend(task,NOW+999999,999999));
        v.retrySnapshot(owner.scope,owner.pipeline,attempt,NOW,1000);
        task.lease.cancel(); // normal HTTP return closes lease
        check(v.finishExecutionTask(task) && v.executionOwnerCurrent(owner));
        // A reused root, duplicate or late callback does not retire the successor.
        check(v.beginExecutionTask(owner,root,NOW+999999,999999)==null);
        var earlyRoot=new StepsContextCancellation();
        var early=v.beginExecutionTask(owner,earlyRoot,NOW+1,1001);
        var waiting=v.takeExecutionWork(early,zone,NOW+1,1001);
        check(waiting.read==null && waiting.attempt==null && v.finishExecutionTask(early));
        var nextRoot=new StepsContextCancellation();
        var next=v.beginExecutionTask(owner,nextRoot,NOW+5000,6000);
        root.cancel(); earlyRoot.cancel(); v.stopExecutionTask(task);
        check(v.executionTaskCurrent(next));
        var retry=v.takeExecutionWork(next,zone,NOW+5000,6000);
        check(retry.read==null && retry.attempt!=null && retry.attempt.revision==attempt.revision);
        check(java.util.Arrays.equals(dispatch.body(),v.authorizeSnapshotDispatch(owner.scope,owner.pipeline,retry.attempt,ORIGIN,NOW+5000,6000).body()));
        check(next.lease.bind(retry.attempt.cancellation));
        v.acknowledgeSnapshot(owner.scope,owner.pipeline,retry.attempt,bytes("{\"revision\":4}"),NOW+5000,6000);
        next.lease.cancel();
        check(v.finishExecutionTask(next) && v.executionOwnerCurrent(owner));
        var doneRoot=new StepsContextCancellation();
        var done=v.beginExecutionTask(owner,doneRoot,NOW+5001,6001);
        var newRead=v.takeExecutionWork(done,zone,NOW+5001,6001);
        check(newRead.read!=null && newRead.read.revision==5);
        // Completing an unfinished read does not free the slot for another wake.
        var journal=m.bytes.clone();
        check(!v.finishExecutionTask(done) && !v.executionOwnerCurrent(owner));
        check(done.lease.isCancelled() && java.util.Arrays.equals(journal,m.bytes));
        check(v.prepareRelease(ORIGIN)!=null);
        release(v);
        var secondReview=v.reviewBackground(c,1000);
        var second=startBackground(v,1,NOW,false,secondReview);
        finish(v,second,false,issue(second,2,NOW+60000,NOW),NOW);
        var successor=v.claimExecutionOwner(second.issue,NOW,1000);
        var liveRoot=new StepsContextCancellation();
        var active=v.beginExecutionTask(successor,liveRoot,NOW,1000);
        doneRoot.cancel(); nextRoot.cancel();
        check(v.executionTaskCurrent(active));
        var read=v.takeExecutionWork(active,zone,NOW,1000).read;
        check(v.checkSnapshotRead(successor.scope,successor.pipeline,read,true,NOW,1000));
        v.completeSnapshotRead(successor.scope,successor.pipeline,read,counts,NOW,1000);
        var sending=v.takeExecutionSend(active,NOW,1000);
        v.authorizeSnapshotDispatch(successor.scope,successor.pipeline,sending,ORIGIN,NOW,1000);
        var cancelled=new AtomicInteger();
        check(active.lease.bind(sending.cancellation));
        check(sending.cancellation.attach(cancelled::incrementAndGet));
        liveRoot.cancel();
        check(cancelled.get()==1 && active.lease.isCancelled() && !v.executionOwnerCurrent(successor));
        check(!v.finishExecutionTask(active) && v.prepareRelease(ORIGIN)!=null);
        release(v);
        // A race between actual wake callbacks can reserve exactly one slot.
        var thirdReview=v.reviewBackground(c,1000);
        var third=startBackground(v,1,NOW,false,thirdReview);
        finish(v,third,false,issue(third,2,NOW+60000,NOW),NOW);
        var thirdOwner=v.claimExecutionOwner(third.issue,NOW,1000);
        var deadRoot=new StepsContextCancellation(); deadRoot.cancel();
        m.failRead=true;
        check(v.beginExecutionTask(thirdOwner,deadRoot,NOW+999999,999999)==null);
        m.failRead=false;
        check(v.executionOwnerCurrent(thirdOwner));
        var winner=new java.util.concurrent.atomic.AtomicReference<StepsGrantVault.ExecutionTask>();
        var count=new AtomicInteger(); var errors=new AtomicInteger(); var go=new CountDownLatch(1);
        Runnable wake=()->{try { go.await(); var t=v.beginExecutionTask(thirdOwner,new StepsContextCancellation(),NOW,1000);
            if(t!=null){winner.set(t);count.incrementAndGet();} } catch(Exception e){errors.incrementAndGet();}};
        Thread a=new Thread(wake), b=new Thread(wake);a.start();b.start();go.countDown();a.join();b.join();
        check(count.get()==1 && errors.get()==0 && v.executionTaskCurrent(winner.get()));
        thirdReview.cancel();
        check(winner.get().lease.isCancelled() && !v.executionOwnerCurrent(thirdOwner));
        release(v);
        var expiryReview=v.reviewBackground(c,1000);
        var expiryGrant=startBackground(v,1,NOW,false,expiryReview);
        finish(v,expiryGrant,false,issue(expiryGrant,2,NOW+100,NOW),NOW);
        var expiring=v.claimExecutionOwner(expiryGrant.issue,NOW,1000);
        check(v.beginExecutionTask(expiring,new StepsContextCancellation(),NOW+100,1100)==null);
        check(!v.executionOwnerCurrent(expiring) && expiring.retirement.isCancelled() && v.prepareRelease(ORIGIN)!=null);
        release(v);
        var statusReview=v.reviewBackground(c,1000);
        var statusGrant=startBackground(v,1,NOW,false,statusReview);
        finish(v,statusGrant,false,issue(statusGrant,2,NOW+60000,NOW),NOW);
        var statusOwner=v.claimExecutionOwner(statusGrant.issue,NOW,1000);
        var statusTask=v.beginExecutionTask(statusOwner,new StepsContextCancellation(),NOW,1000);
        var statusRead=v.takeExecutionWork(statusTask,zone,NOW,1000).read;
        check(v.checkSnapshotRead(statusOwner.scope,statusOwner.pipeline,statusRead,true,NOW,1000));
        var terminal=v.prepareSnapshotStatus(statusOwner.scope,statusOwner.pipeline,statusRead,StepsSnapshotRetry.Status.NO_READABLE_DATA,NOW,1000);
        check(statusTask.lease.bind(terminal.cancellation));
        v.authorizeSnapshotDispatch(statusOwner.scope,statusOwner.pipeline,terminal,ORIGIN,NOW,1000);
        v.acknowledgeSnapshot(statusOwner.scope,statusOwner.pipeline,terminal,bytes("{\"revoked\":true}"),NOW,1000);
        check(!v.executionOwnerCurrent(statusOwner) && statusOwner.retirement.isCancelled() && statusTask.lease.isCancelled() && v.prepareRelease(ORIGIN)!=null);
        release(v);
    }
    static void executionSessionPolicy() throws Exception {
        var m=new Memory(); var v=new StepsGrantVault(m);
        var c=context(1,3);
        String exact=c.sessionHash, changed=StepsClaimCodec.sha256(OTHER_COOKIE);
        StepsGrantVault.ExecutionOwner prior=null;
        for(int i=0;i<5;i++) {
            var grant=startBackground(v,1,NOW,false,v.reviewBackground(c,1000));
            finish(v,grant,false,issue(grant,2,NOW+60000,NOW),NOW);
            var owner=v.claimExecutionOwner(grant.issue,NOW,1000);
            check(owner!=null && v.executionOwnerCurrent(owner));
            byte[] journal=m.bytes.clone();
            // Even an unavailable journal is not consulted by local identity
            // observations. It will still be validated on every actual read.
            m.failRead=true;
            check(v.observeExecutionSession(owner,ORIGIN,exact));
            if(prior!=null) {
                check(!v.observeExecutionSession(prior,OTHER,null));
                check(v.executionOwnerCurrent(owner)&&!owner.retirement.isCancelled());
            }
            check(!new StepsGrantVault(new Memory()).observeExecutionSession(owner,ORIGIN,exact));
            check(v.executionOwnerCurrent(owner));
            m.failRead=false;
            var task=v.beginExecutionTask(owner,new StepsContextCancellation(),NOW,1000);
            check(task!=null && v.executionTaskCurrent(task));
            String seenOrigin=i==2?OTHER:ORIGIN;
            String seenHash=i==0?null:i==1?changed:i==2?exact:i==3?"": "not-a-digest";
            m.failRead=true;
            check(!v.observeExecutionSession(owner,seenOrigin,seenHash));
            check(!v.executionOwnerCurrent(owner)&&owner.retirement.isCancelled()&&task.lease.isCancelled()&&owner.pipeline.isClosed());
            check(!v.observeExecutionSession(owner,ORIGIN,exact)); // restoration cannot revive
            check(java.util.Arrays.equals(m.bytes,journal));
            m.failRead=false;
            check(v.prepareRelease(ORIGIN)!=null);
            release(v); prior=owner;
        }
        // A delayed match and a live mismatch can race: only mismatch may
        // retire, and even if match wins first it cannot revive the owner.
        for(int i=0;i<50;i++) {
            var grant=startBackground(v,1,NOW,false,v.reviewBackground(c,1000));
            finish(v,grant,false,issue(grant,2,NOW+60000,NOW),NOW);
            var owner=v.claimExecutionOwner(grant.issue,NOW,1000);
            var go=new CountDownLatch(1);
            Thread same=new Thread(()->{try{go.await();v.observeExecutionSession(owner,ORIGIN,exact);}catch(InterruptedException e){throw new AssertionError(e);}});
            Thread lost=new Thread(()->{try{go.await();v.observeExecutionSession(owner,ORIGIN,null);}catch(InterruptedException e){throw new AssertionError(e);}});
            same.start();lost.start();go.countDown();same.join();lost.join();
            check(!v.executionOwnerCurrent(owner)&&owner.retirement.isCancelled()&&!v.observeExecutionSession(owner,ORIGIN,exact));
            release(v);
        }
    }
    static void boundIssuePolicy() throws Exception {
        Memory memory=new Memory();
        var vault=new StepsGrantVault(memory);
        var initial=context(10,3);
        var fresh=context(10,3);
        var committed=context(11,3);
        var expected=scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        StepsContextPolicy.Context[] changed={
            context(OTHER,"synthetic-owner",COOKIE,CONNECTION,GENERATION,10,3),
            context(ORIGIN,"other",COOKIE,CONNECTION,GENERATION,10,3),
            context(ORIGIN,"synthetic-owner",OTHER_COOKIE,CONNECTION,GENERATION,10,3),
            context(ORIGIN,"synthetic-owner",COOKIE,GENERATION,GENERATION,10,3),
            context(ORIGIN,"synthetic-owner",COOKIE,CONNECTION,CONNECTION,10,3),
            context(11,3), context(10,4)
        };
        denied(()->vault.beginIssue(initial,NOW,false));
        check(memory.bytes==null);
        var issue=vault.beginIssue(initial,NOW,true);
        String digest=journalDigest(memory);
        var signing=vault.prepareSigning(issue,fresh,NOW+1,true);
        byte[] canonical=StepsClaimCodec.bytes(ORIGIN,initial.sessionHash,CONNECTION,GENERATION,10,digest,NOW+30001,NOW+1);
        check(java.util.Arrays.equals(canonical,signing.bytes()));
        var copy=signing.bytes(); copy[0]=0;
        check(java.util.Arrays.equals(canonical,signing.bytes()));
        // Generate an actual synthetic software signature over the journal's
        // exact bytes; this is not evidence of protected hardware signing.
        var generator=java.security.KeyPairGenerator.getInstance("EC");
        generator.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
        var key=generator.generateKeyPair();
        var signer=java.security.Signature.getInstance("SHA256withECDSA");
        signer.initSign(key.getPrivate()); signer.update(signing.bytes()); byte[] der=signer.sign();
        signer.initVerify(key.getPublic()); signer.update(canonical); check(signer.verify(der));
        String sig=StepsClaimCodec.hex(StepsClaimCodec.p1363(der));
        var signed=vault.finishSigning(signing,sig,NOW+2);
        var dispatch=vault.authorizeDispatch(signed,ORIGIN,COOKIE,fresh,NOW+3);
        check(digest.equals(dispatch.tokenHash)&&dispatch.version==10&&dispatch.body.contains(digest)&&dispatch.body.contains(sig));
        check(!dispatch.body.contains(COOKIE)&&!dispatch.body.contains("dcsteps_")&&!dispatch.body.contains("synthetic-owner"));
        check(!signed.toString().contains(sig)&&!dispatch.toString().contains(digest));
        var receipt=StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+1000)+",\"version\":11}"),10,NOW,ORIGIN,digest);
        vault.commitIssue(issue,committed,receipt,NOW+4);
        check(StepsClaimCodec.sha256(vault.load(expected,NOW+5).token).equals(digest));
        denied(()->vault.commitIssue(issue,committed,receipt,NOW+6)); // stale completion doesn't evict active grant
        check(vault.load(expected,NOW+6)!=null);
        check(StepsClaimCodec.sha256(release(vault)).equals(digest));
        // Changed origin, owner, cookie session, connection, generation,
        // source version and snapshot revision are all denied before signing.
        for(var wrong:changed) {
            var attempt=vault.beginIssue(initial,NOW,true);
            denied(()->vault.prepareSigning(attempt,wrong,NOW,true));
            check(memory.bytes!=null&&vault.load(expected,NOW)==null);
            release(vault);
        }
        // The same seven mutations after signing are denied before HTTP.
        for(var wrong:changed) {
            var attempt=vault.beginIssue(initial,NOW,true);
            var proof=vault.finishSigning(vault.prepareSigning(attempt,initial,NOW,true),SIG,NOW);
            denied(()->vault.authorizeDispatch(proof,ORIGIN,COOKIE,wrong,NOW));
            release(vault);
        }
        // A fresh receipt must reflect only the issuance version increment,
        // with unchanged source snapshot revision and identity.
        for(var wrong:new StepsContextPolicy.Context[]{initial,context(12,3),context(11,4),
                context(ORIGIN,"other",COOKIE,CONNECTION,GENERATION,11,3)}) {
            var attempt=vault.beginIssue(initial,NOW,true);
            var proof=vault.finishSigning(vault.prepareSigning(attempt,initial,NOW,true),SIG,NOW);
            var wire=vault.authorizeDispatch(proof,ORIGIN,COOKIE,initial,NOW);
            var acknowledged=StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+1000)+",\"version\":11}"),10,NOW,ORIGIN,wire.tokenHash);
            denied(()->vault.commitIssue(attempt,wrong,acknowledged,NOW));
            check(vault.load(expected,NOW)==null);
            release(vault);
        }
        // Unknown result, wrong context, stale/duplicate signature, storage
        // read failure, and rollback retain exact release-only authority.
        var notDispatched=vault.beginIssue(initial,NOW,true);
        String unissued=journalDigest(memory);
        var forged=StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+1000)+",\"version\":11}"),10,NOW,ORIGIN,unissued);
        denied(()->vault.commitIssue(notDispatched,committed,forged,NOW));
        release(vault);
        var stale=vault.beginIssue(initial,NOW,true);
        var late=vault.prepareSigning(stale,initial,NOW,true);
        vault.invalidateIssue(stale); release(vault);
        var replacement=vault.beginIssue(initial,NOW,true);
        denied(()->vault.finishSigning(late,SIG,NOW));
        var replacementProof=vault.finishSigning(vault.prepareSigning(replacement,initial,NOW,true),SIG,NOW);
        var unexpectedVault=new StepsGrantVault(new Memory());
        denied(()->unexpectedVault.authorizeDispatch(replacementProof,ORIGIN,COOKIE,initial,NOW));
        vault.authorizeDispatch(replacementProof,ORIGIN,COOKIE,initial,NOW);
        denied(()->vault.authorizeDispatch(replacementProof,ORIGIN,COOKIE,initial,NOW));
        release(vault);
        var expired=vault.beginIssue(initial,NOW,true);
        var expiredSigning=vault.prepareSigning(expired,initial,NOW,true);
        denied(()->vault.finishSigning(expiredSigning,SIG,NOW+30000));
        release(vault);
        var rollback=vault.beginIssue(initial,NOW,true);
        var rollbackSigning=vault.prepareSigning(rollback,initial,NOW+10,true);
        denied(()->vault.finishSigning(rollbackSigning,SIG,NOW+9));
        release(vault);
        var unreadable=vault.beginIssue(initial,NOW,true);
        var unreadableProof=vault.finishSigning(vault.prepareSigning(unreadable,initial,NOW,true),SIG,NOW);
        memory.failRead=true;
        denied(()->vault.authorizeDispatch(unreadableProof,ORIGIN,COOKIE,initial,NOW));
        memory.failRead=false; release(vault);
        // Concurrent dispatch cannot mint a second request: exact one ticket.
        for(int i=0;i<30;i++) {
            var attempt=vault.beginIssue(initial,NOW,true);
            var proof=vault.finishSigning(vault.prepareSigning(attempt,initial,NOW,true),SIG,NOW);
            var count=new AtomicInteger(); var gate=new CountDownLatch(1);
            Runnable dispatchRace=()->{try { gate.await(); vault.authorizeDispatch(proof,ORIGIN,COOKIE,initial,NOW); count.incrementAndGet(); }
                catch(IllegalStateException denied){} catch(Exception e){throw new AssertionError(e);}};
            var a=new Thread(dispatchRace); var b=new Thread(dispatchRace);
            a.start();b.start();gate.countDown();a.join();b.join();
            check(count.get()==1);
            release(vault);
        }
    }
    record Started(StepsGrantVault.Issue issue,String tokenHash,int version) {}
    static Started start(StepsGrantVault vault,int version,long now,boolean confirmed,boolean useOther) throws Exception {
        var c=context(ORIGIN,useOther?"other":"synthetic-owner",COOKIE,CONNECTION,GENERATION,version,3);
        var ticket=vault.beginIssue(c,now,confirmed);
        var signing=vault.prepareSigning(ticket,c,now,confirmed);
        var proof=vault.finishSigning(signing,SIG,now);
        var dispatch=vault.authorizeDispatch(proof,ORIGIN,COOKIE,c,now);
        return new Started(ticket,dispatch.tokenHash,version);
    }
    static Started startBackground(StepsGrantVault vault,int version,long now,boolean useOther,StepsGrantVault.BackgroundReview review) throws Exception {
        var c=context(ORIGIN,useOther?"other":"synthetic-owner",COOKIE,CONNECTION,GENERATION,version,3);
        var ticket=vault.beginBackgroundIssue(review,c,now,1000,true,true);
        var signing=vault.prepareSigning(ticket,c,now,true);
        var proof=vault.finishSigning(signing,SIG,now);
        var dispatch=vault.authorizeDispatch(proof,ORIGIN,COOKIE,c,now);
        return new Started(ticket,dispatch.tokenHash,version);
    }
    static void finish(StepsGrantVault vault,Started ticket,boolean useOther,StepsGrantControl.Receipt receipt,long now) throws Exception {
        var c=context(ORIGIN,useOther?"other":"synthetic-owner",COOKIE,CONNECTION,GENERATION,ticket.version+1,3);
        vault.commitIssue(ticket.issue,c,receipt,now);
    }
    static void activationRootPolicy() throws Exception {
        var m=new Memory(); var v=new StepsGrantVault(m);
        var owner=scope(ORIGIN,"synthetic-owner",StepsClaimCodec.sha256(COOKIE),CONNECTION,GENERATION);
        var root=new StepsContextCancellation();
        var seq=new StepsContextCancellation.Sequence(root);
        var pending=v.beginIssue(context(1,3),NOW,true);
        root.cancel();
        check(!seq.arm(()->v.invalidateIssue(pending)));
        denied(()->v.prepareSigning(pending,context(1,3),NOW,true));
        check(v.load(owner,NOW)==null && v.prepareRelease(ORIGIN)!=null && m.bytes!=null);
        release(v);
        var completeRoot=new StepsContextCancellation();
        var complete=new StepsContextCancellation.Sequence(completeRoot);
        var active=start(v,2,NOW,true,false);
        check(complete.arm(()->v.invalidateIssue(active.issue)));
        finish(v,active,false,issue(active,3,NOW+1000,NOW),NOW);
        check(v.load(owner,NOW)!=null);
        completeRoot.cancel();
        check(v.load(owner,NOW)==null && m.bytes!=null);
        release(v);
        // A stale lifecycle callback must not revoke a different activation.
        var oldRoot=new StepsContextCancellation(); var oldSeq=new StepsContextCancellation.Sequence(oldRoot);
        var old=start(v,3,NOW,true,false);check(oldSeq.arm(()->v.invalidateIssue(old.issue)));
        release(v);
        var newGrant=start(v,4,NOW,true,false);
        finish(v,newGrant,false,issue(newGrant,5,NOW+1000,NOW),NOW);
        oldRoot.cancel(); check(v.load(owner,NOW)!=null);
        release(v);
    }
    public static void main(String[] args) throws Exception {
        activationRootPolicy();
        Memory m=new Memory();
        StepsGrantVault vault=new StepsGrantVault(m);
        StepsGrantVault.Scope owner=scope(ORIGIN,"synthetic-owner",SESSION,CONNECTION,GENERATION);
        var other=scope(ORIGIN,"other",SESSION,CONNECTION,GENERATION);
        check(vault.load(owner,NOW)==null && vault.prepareRelease(ORIGIN)==null);
        denied(()->scope("http://isolated.example","synthetic-owner",SESSION,CONNECTION,GENERATION));
        denied(()->scope(ORIGIN,"bad\rname",SESSION,CONNECTION,GENERATION));
        denied(()->start(vault,1,NOW,false,false));
        denied(()->start(vault,2147483647,NOW,true,false));
        var first=start(vault,1,NOW,true,false);
        check(m.bytes!=null && m.bytes.length<=256 && vault.load(owner,NOW)==null);
        check(!new String(m.bytes,StandardCharsets.UTF_8).contains("synthetic-owner"));
        check(!first.issue.toString().contains(first.tokenHash));
        denied(()->vault.prepareRelease(ORIGIN));
        denied(()->start(vault,1,NOW,true,true));
        // Process dies after persist, before or after dispatch. No receipt needed
        // to recover exact release-only authority; not a usable grant after restart.
        var restart=new StepsGrantVault(m);
        check(restart.load(owner,NOW)==null);
        denied(()->restart.prepareRelease(OTHER));
        denied(()->start(restart,1,NOW+9000000,true,true));
        var cancellation=restart.prepareRelease(ORIGIN);
        check(cancellation!=null && StepsClaimCodec.sha256(cancellation.token).equals(first.tokenHash));
        check(cancellation.tokenFor(ORIGIN).equals(cancellation.token));
        denied(()->cancellation.tokenFor(OTHER));
        check(restart.prepareRelease(ORIGIN)==cancellation); // lost response: retry exact secret
        denied(()->restart.confirmRelease(cancellation,released(OTHER,cancellation.token)));
        denied(()->restart.confirmRelease(cancellation,released(ORIGIN,"dcsteps_"+"b".repeat(64))));
        check(m.bytes!=null && restart.load(owner,NOW)==null);
        restart.confirmRelease(cancellation,released(ORIGIN,cancellation.token));
        check(m.bytes==null);
        // Subsequent process instance only, not two simultaneous vaults.
        var next=new StepsGrantVault(m);
        var second=start(next,1,NOW,true,false);
        check(!second.tokenHash.equals(first.tokenHash));
        finish(next,second,false,issue(second,2,NOW+3600000,NOW),NOW);
        check(StepsClaimCodec.sha256(next.load(owner,NOW).token).equals(second.tokenHash));
        check(!next.load(owner,NOW).toString().contains(next.load(owner,NOW).token));
        for(var wrong:new StepsGrantVault.Scope[]{
            other, scope(OTHER,"synthetic-owner",SESSION,CONNECTION,GENERATION),
            scope(ORIGIN,"synthetic-owner","2".repeat(64),CONNECTION,GENERATION),
            scope(ORIGIN,"synthetic-owner",SESSION,GENERATION,GENERATION),
            scope(ORIGIN,"synthetic-owner",SESSION,CONNECTION,CONNECTION)
        }) check(next.load(wrong,NOW-1)==null);
        check(next.load(owner,NOW)!=null);
        denied(()->finish(next,second,false,issue(second,2,NOW+100,NOW),NOW));
        check(next.load(owner,NOW+1)!=null);
        next.invalidateIssue(first.issue); // stale callback must not evict current authority
        check(next.load(owner,NOW+1)!=null);
        check(next.load(owner,NOW)==null && m.bytes!=null); // rollback even after receipt
        check(next.load(owner,NOW+2)==null);
        var oldRelease=next.prepareRelease(ORIGIN);
        next.confirmRelease(oldRelease,released(ORIGIN,oldRelease.token));
        var third=start(next,2,NOW,true,false);
        denied(()->next.confirmRelease(oldRelease,released(ORIGIN,oldRelease.token)));
        finish(next,third,false,issue(third,3,NOW+100,NOW),NOW);
        check(next.load(owner,NOW+100)==null && m.bytes!=null); // expiry is not revocation
        release(next);

        // Every invalid answer consumes the pending activation, but preserves the release journal.
        for(int kind=0;kind<6;kind++) {
            var ticket=start(next,2,NOW,true,false);
            final int k=kind;
            denied(()->{
                var receipt=switch(k) {
                    case 0 -> issue(ticket,4,NOW+100,NOW);
                    case 1 -> StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+100)+",\"version\":3}"),2,NOW,OTHER,ticket.tokenHash);
                    case 2 -> StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+100)+",\"version\":3}"),2,NOW,ORIGIN,"0".repeat(64));
                    case 3 -> StepsGrantControl.receipt(bytes("{\"expiresAt\":"+(NOW+100)+",\"version\":3}"),2,NOW);
                    default -> issue(ticket,3,NOW+100000,NOW);
                };
                finish(next,ticket,k==4,receipt,k==5?NOW+60001:NOW);
            });
            check(next.load(owner,NOW)==null && m.bytes!=null);
            denied(()->finish(next,ticket,false,issue(ticket,3,NOW+100,NOW),NOW));
            release(next);
        }
        var late=start(next,2,NOW,true,false);
        next.invalidateIssue(late.issue);
        denied(()->finish(next,late,false,issue(late,3,NOW+100,NOW),NOW));
        release(next);
        // Committed grant becomes release-only after restart too.
        var committed=start(next,3,NOW,true,false);
        finish(next,committed,false,issue(committed,4,NOW+100,NOW),NOW);
        var afterDeath=new StepsGrantVault(m);
        check(afterDeath.load(owner,NOW)==null);
        var durable=afterDeath.prepareRelease(ORIGIN);
        check(StepsClaimCodec.sha256(durable.token).equals(committed.tokenHash));
        m.failClear=true;
        denied(()->afterDeath.confirmRelease(durable,released(ORIGIN,durable.token)));
        denied(()->start(afterDeath,4,NOW,true,false));
        check(afterDeath.prepareRelease(ORIGIN)==durable && m.bytes!=null);
        m.failClear=false;
        afterDeath.confirmRelease(durable,released(ORIGIN,durable.token));
        check(m.bytes==null);

        m.failWrite=true;
        denied(()->start(afterDeath,4,NOW,true,false));
        check(m.bytes!=null && afterDeath.load(owner,NOW)==null);
        m.failWrite=false;
        release(afterDeath);
        var readFailure=start(afterDeath,4,NOW,true,false);
        finish(afterDeath,readFailure,false,issue(readFailure,5,NOW+100,NOW),NOW);
        m.failRead=true;
        denied(()->afterDeath.load(owner,NOW));
        m.failRead=false;
        check(afterDeath.load(owner,NOW)==null && m.bytes!=null);
        release(afterDeath);
        m.bytes=bytes("legacy or corrupted");
        denied(()->afterDeath.prepareRelease(ORIGIN));
        denied(()->start(afterDeath,4,NOW,true,false));
        check(m.bytes!=null); // no false remote cancellation, no overwrite

        // Exactly one dispatch ticket for two concurrent starts, and invalidate
        // wins eventual authority regardless of commit/invalidation ordering.
        for(int i=0;i<40;i++) {
            Memory concurrentMemory=new Memory();
            StepsGrantVault concurrent=new StepsGrantVault(concurrentMemory);
            AtomicInteger winners=new AtomicInteger();
            CountDownLatch go=new CountDownLatch(1);
            Runnable start=()->{try { go.await(); start(concurrent,4,NOW,true,false); winners.incrementAndGet(); }
                catch(IllegalStateException expected) {} catch(Exception e) { throw new AssertionError(e); }};
            Thread a=new Thread(start), b=new Thread(start); a.start();b.start();go.countDown();a.join();b.join();
            check(winners.get()==1);
            release(concurrent);
            var ticket=start(concurrent,4,NOW,true,false);
            var receipt=issue(ticket,5,NOW+100,NOW);
            CountDownLatch race=new CountDownLatch(1);
            Thread commit=new Thread(()->{try { race.await(); finish(concurrent,ticket,false,receipt,NOW); }
                catch(IllegalStateException expected) {} catch(Exception e) { throw new AssertionError(e); }});
            Thread cancel=new Thread(()->{try { race.await(); concurrent.invalidateIssue(ticket.issue); }
                catch(Exception e) { throw new AssertionError(e); }});
            commit.start();cancel.start();race.countDown();commit.join();cancel.join();
            check(concurrent.load(owner,NOW)==null && concurrentMemory.bytes!=null);
            release(concurrent);
        }
        snapshotLifecyclePolicy();
        capturedReadCompletionPolicy();
        executionOwnerPolicy();
        idleExpiryPolicy();
        executionTaskPolicy();
        executionSessionPolicy();
        boundIssuePolicy();
        recoveryLeasePolicy();
        System.out.println("Synthetic JVM release-journal policy: "+checks+" assertions passed");
    }
}
