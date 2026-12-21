package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

/** Synthetic pure policy tests: no OS vault, session or health records. */
public final class StepsGrantVaultPolicy {
    static final String ORIGIN="https://isolated.example", OTHER="https://other.example";
    static final String SESSION="1".repeat(64), CONNECTION="11111111-1111-1111-1111-111111111111",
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
    static StepsGrantControl.Receipt issue(StepsGrantVault.Activation ticket,int version,long expiry,long now) throws Exception {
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
    public static void main(String[] args) throws Exception {
        Memory m=new Memory();
        StepsGrantVault vault=new StepsGrantVault(m);
        StepsGrantVault.Scope owner=scope(ORIGIN,"synthetic-owner",SESSION,CONNECTION,GENERATION);
        var other=scope(ORIGIN,"other",SESSION,CONNECTION,GENERATION);
        check(vault.load(owner,NOW)==null && vault.prepareRelease(ORIGIN)==null);
        denied(()->scope("http://isolated.example","synthetic-owner",SESSION,CONNECTION,GENERATION));
        denied(()->scope(ORIGIN,"bad\rname",SESSION,CONNECTION,GENERATION));
        denied(()->vault.begin(owner,1,NOW,false));
        denied(()->vault.begin(owner,2147483647,NOW,true));
        var first=vault.begin(owner,1,NOW,true);
        check(m.bytes!=null && m.bytes.length<=256 && vault.load(owner,NOW)==null);
        check(!new String(m.bytes,StandardCharsets.UTF_8).contains("synthetic-owner"));
        check(!first.toString().contains(first.tokenHash));
        denied(()->vault.prepareRelease(ORIGIN));
        denied(()->vault.begin(other,1,NOW,true));
        // Process dies after persist, before or after dispatch. No receipt needed
        // to recover exact release-only authority; not a usable grant after restart.
        var restart=new StepsGrantVault(m);
        check(restart.load(owner,NOW)==null);
        denied(()->restart.prepareRelease(OTHER));
        denied(()->restart.begin(other,1,NOW+9000000,true));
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
        var second=next.begin(owner,1,NOW,true);
        check(!second.tokenHash.equals(first.tokenHash));
        next.commit(second,owner,issue(second,2,NOW+3600000,NOW),NOW);
        check(StepsClaimCodec.sha256(next.load(owner,NOW).token).equals(second.tokenHash));
        check(!next.load(owner,NOW).toString().contains(next.load(owner,NOW).token));
        for(var wrong:new StepsGrantVault.Scope[]{
            other, scope(OTHER,"synthetic-owner",SESSION,CONNECTION,GENERATION),
            scope(ORIGIN,"synthetic-owner","2".repeat(64),CONNECTION,GENERATION),
            scope(ORIGIN,"synthetic-owner",SESSION,GENERATION,GENERATION),
            scope(ORIGIN,"synthetic-owner",SESSION,CONNECTION,CONNECTION)
        }) check(next.load(wrong,NOW-1)==null);
        check(next.load(owner,NOW)!=null);
        denied(()->next.commit(second,owner,issue(second,2,NOW+100,NOW),NOW));
        check(next.load(owner,NOW+1)!=null);
        next.invalidate(first); // stale callback must not evict current authority
        check(next.load(owner,NOW+1)!=null);
        check(next.load(owner,NOW)==null && m.bytes!=null); // rollback even after receipt
        check(next.load(owner,NOW+2)==null);
        var oldRelease=next.prepareRelease(ORIGIN);
        next.confirmRelease(oldRelease,released(ORIGIN,oldRelease.token));
        var third=next.begin(owner,2,NOW,true);
        denied(()->next.confirmRelease(oldRelease,released(ORIGIN,oldRelease.token)));
        next.commit(third,owner,issue(third,3,NOW+100,NOW),NOW);
        check(next.load(owner,NOW+100)==null && m.bytes!=null); // expiry is not revocation
        release(next);

        // Every invalid answer consumes the pending activation, but preserves the release journal.
        for(int kind=0;kind<6;kind++) {
            var ticket=next.begin(owner,2,NOW,true);
            final int k=kind;
            denied(()->{
                var receipt=switch(k) {
                    case 0 -> issue(ticket,4,NOW+100,NOW);
                    case 1 -> StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+100)+",\"version\":3}"),2,NOW,OTHER,ticket.tokenHash);
                    case 2 -> StepsGrantControl.issuedReceipt(bytes("{\"expiresAt\":"+(NOW+100)+",\"version\":3}"),2,NOW,ORIGIN,"0".repeat(64));
                    case 3 -> StepsGrantControl.receipt(bytes("{\"expiresAt\":"+(NOW+100)+",\"version\":3}"),2,NOW);
                    default -> issue(ticket,3,NOW+100000,NOW);
                };
                next.commit(ticket,k==4?other:owner,receipt,k==5?NOW+60001:NOW);
            });
            check(next.load(owner,NOW)==null && m.bytes!=null);
            denied(()->next.commit(ticket,owner,issue(ticket,3,NOW+100,NOW),NOW));
            release(next);
        }
        var late=next.begin(owner,2,NOW,true);
        next.invalidate(late);
        denied(()->next.commit(late,owner,issue(late,3,NOW+100,NOW),NOW));
        release(next);
        // Committed grant becomes release-only after restart too.
        var committed=next.begin(owner,3,NOW,true);
        next.commit(committed,owner,issue(committed,4,NOW+100,NOW),NOW);
        var afterDeath=new StepsGrantVault(m);
        check(afterDeath.load(owner,NOW)==null);
        var durable=afterDeath.prepareRelease(ORIGIN);
        check(StepsClaimCodec.sha256(durable.token).equals(committed.tokenHash));
        m.failClear=true;
        denied(()->afterDeath.confirmRelease(durable,released(ORIGIN,durable.token)));
        denied(()->afterDeath.begin(owner,4,NOW,true));
        check(afterDeath.prepareRelease(ORIGIN)==durable && m.bytes!=null);
        m.failClear=false;
        afterDeath.confirmRelease(durable,released(ORIGIN,durable.token));
        check(m.bytes==null);

        m.failWrite=true;
        denied(()->afterDeath.begin(owner,4,NOW,true));
        check(m.bytes!=null && afterDeath.load(owner,NOW)==null);
        m.failWrite=false;
        release(afterDeath);
        var readFailure=afterDeath.begin(owner,4,NOW,true);
        afterDeath.commit(readFailure,owner,issue(readFailure,5,NOW+100,NOW),NOW);
        m.failRead=true;
        denied(()->afterDeath.load(owner,NOW));
        m.failRead=false;
        check(afterDeath.load(owner,NOW)==null && m.bytes!=null);
        release(afterDeath);
        m.bytes=bytes("legacy or corrupted");
        denied(()->afterDeath.prepareRelease(ORIGIN));
        denied(()->afterDeath.begin(owner,4,NOW,true));
        check(m.bytes!=null); // no false remote cancellation, no overwrite

        // Exactly one dispatch ticket for two concurrent starts, and invalidate
        // wins eventual authority regardless of commit/invalidation ordering.
        for(int i=0;i<40;i++) {
            Memory concurrentMemory=new Memory();
            StepsGrantVault concurrent=new StepsGrantVault(concurrentMemory);
            AtomicInteger winners=new AtomicInteger();
            CountDownLatch go=new CountDownLatch(1);
            Runnable start=()->{try { go.await(); concurrent.begin(owner,4,NOW,true); winners.incrementAndGet(); }
                catch(IllegalStateException expected) {} catch(Exception e) { throw new AssertionError(e); }};
            Thread a=new Thread(start), b=new Thread(start); a.start();b.start();go.countDown();a.join();b.join();
            check(winners.get()==1);
            release(concurrent);
            var ticket=concurrent.begin(owner,4,NOW,true);
            var receipt=issue(ticket,5,NOW+100,NOW);
            CountDownLatch race=new CountDownLatch(1);
            Thread commit=new Thread(()->{try { race.await(); concurrent.commit(ticket,owner,receipt,NOW); }
                catch(IllegalStateException expected) {} catch(Exception e) { throw new AssertionError(e); }});
            Thread cancel=new Thread(()->{try { race.await(); concurrent.invalidate(ticket); }
                catch(Exception e) { throw new AssertionError(e); }});
            commit.start();cancel.start();race.countDown();commit.join();cancel.join();
            check(concurrent.load(owner,NOW)==null && concurrentMemory.bytes!=null);
            release(concurrent);
        }
        System.out.println("Synthetic JVM release-journal policy: "+checks+" assertions passed");
    }
}
