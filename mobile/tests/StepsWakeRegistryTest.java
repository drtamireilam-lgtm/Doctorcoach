package com.doctorcoach.mobile;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/** Synthetic scheduler callbacks; no Android SDK, account or health data. */
final class StepsWakeRegistryTest {
    private static int assertions;
    private static void check(boolean yes) {
        assertions++;
        if(!yes) throw new AssertionError("assertion "+assertions);
    }
    public static void main(String[] args) throws Exception {
        var registry=new StepsWakeRegistry<String>();
        check(registry.claim("synthetic-cold-process",()->{})==null);
        var ticket=registry.reserve("synthetic-A");
        check(ticket!=null && registry.reserve("synthetic-B")==null);
        check(registry.claim("wrong-nonce",()->{})==null);
        var stops=new AtomicInteger();
        var claim=registry.claim(ticket.nonce,stops::incrementAndGet);
        check(claim!=null && registry.current(claim));
        check(registry.claim(ticket.nonce,()->{throw new AssertionError("loser ran");})==null);
        var sockets=new AtomicInteger();
        check(claim.root.attach(sockets::incrementAndGet));
        check(registry.stopClaim(claim));
        check(!registry.current(claim) && claim.root.isCancelled() && stops.get()==1 && sockets.get()==1);
        check(!registry.stopClaim(claim) && !registry.finish(claim) && !registry.stop(ticket));
        var next=registry.reserve("synthetic-B");
        check(next!=null && !next.nonce.equals(ticket.nonce));
        check(registry.claim(ticket.nonce,()->{})==null);
        var successor=registry.claim(next.nonce,()->{throw new AssertionError("normal completion cancelled job");});
        check(successor!=null && registry.current(successor));
        check(!registry.stop(ticket) && !registry.stopClaim(claim) && !registry.finish(claim));
        check(registry.current(successor));
        successor.root.cancel(); // exact runner finishes root before OS completion
        check(registry.finish(successor));
        check(!registry.finish(successor));
        var pending=registry.reserve("synthetic-C");
        check(registry.stop(pending));
        check(registry.claim(pending.nonce,()->{})==null);
        var restored=new StepsWakeRegistry<String>();
        var abandoned=registry.reserve("synthetic-D");
        check(restored.claim(abandoned.nonce,()->{})==null); // restart cannot restore
        check(registry.stop(abandoned));
        // An exact retirement callback can already be queued on the main
        // looper when a ticket finishes. It must never cancel the successor.
        var retirement=new StepsContextCancellation();
        var queued=new AtomicReference<Runnable>();
        var reserved=registry.reserve("synthetic-retirement");
        var watch=retirement.observe(()->queued.set(()->registry.stop(reserved)));
        check(watch!=null);
        retirement.cancel();
        check(queued.get()!=null);
        var done=registry.claim(reserved.nonce,()->{});
        check(registry.finish(done));
        retirement.removeObserver(watch);
        var afterRetirement=registry.reserve("synthetic-successor");
        queued.get().run();
        var afterClaim=registry.claim(afterRetirement.nonce,()->{});
        check(afterClaim!=null && registry.current(afterClaim) && registry.finish(afterClaim));
        // Retirement when no OS wake has begun must clear the reservation.
        var pendingRetirement=new StepsContextCancellation();
        var waiting=registry.reserve("synthetic-idle");
        check(pendingRetirement.observe(()->registry.stop(waiting))!=null);
        pendingRetirement.cancel();
        check(registry.claim(waiting.nonce,()->{})==null);
        // Competing OS starts, then competing stop/finish. Exact outcome
        // winner must detach the slot; loser cannot cancel a successor.
        for(int i=0;i<100;i++) {
            var t=registry.reserve("synthetic-race");
            var start=new CountDownLatch(1);
            var first=new AtomicReference<StepsWakeRegistry.Claim<String>>();
            var second=new AtomicReference<StepsWakeRegistry.Claim<String>>();
            var taskStops=new AtomicInteger();
            Thread a=new Thread(()->{await(start);first.set(registry.claim(t.nonce,taskStops::incrementAndGet));});
            Thread b=new Thread(()->{await(start);second.set(registry.claim(t.nonce,taskStops::incrementAndGet));});
            a.start(); b.start(); start.countDown(); a.join();b.join();
            check((first.get()==null)!=(second.get()==null));
            var exact=first.get()!=null?first.get():second.get();
            var stop=new AtomicReference<Boolean>();
            var finish=new AtomicReference<Boolean>();
            var gate=new CountDownLatch(1);
            Thread c=new Thread(()->{await(gate);stop.set(registry.stopClaim(exact));});
            Thread d=new Thread(()->{await(gate);finish.set(registry.finish(exact));});
            c.start();d.start();gate.countDown();c.join();d.join();
            check(stop.get()!=finish.get() && exact.root.isCancelled());
            check(taskStops.get()==(stop.get()?1:0));
            var newer=registry.reserve("synthetic-new");
            check(newer!=null && registry.claim(t.nonce,()->{})==null);
            check(!registry.stopClaim(exact) && !registry.finish(exact) && registry.stop(newer));
        }
        System.out.println("StepsWakeRegistryTest: "+assertions+" assertions passed");
    }
    private static void await(CountDownLatch latch) {
        try { latch.await(); } catch(InterruptedException e) { throw new AssertionError(e); }
    }
}
