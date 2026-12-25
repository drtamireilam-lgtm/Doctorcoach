package com.doctorcoach.mobile;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

public final class StepsContextCancellationTest {
    private static int checks = 0;
    private static void check(boolean value) {
        checks++;
        if (!value) throw new AssertionError("Synthetic cancellation assertion " + checks);
    }
    private static void await(CountDownLatch latch) {
        try { latch.await(); }
        catch (InterruptedException e) { throw new AssertionError(e); }
    }
    public static void main(String[] args) throws Exception {
        AtomicInteger callbacks = new AtomicInteger();
        StepsContextCancellation first = new StepsContextCancellation();
        check(!first.isCancelled());
        check(first.attach(callbacks::incrementAndGet));
        check(callbacks.get()==0);
        first.cancel(); first.cancel();
        check(first.isCancelled());
        check(callbacks.get()==1);
        check(!first.attach(callbacks::incrementAndGet));
        check(callbacks.get()==2);

        StepsContextCancellation before = new StepsContextCancellation();
        before.cancel();
        check(!before.attach(callbacks::incrementAndGet));
        check(callbacks.get()==3);

        StepsContextCancellation duplicate = new StepsContextCancellation();
        check(duplicate.attach(callbacks::incrementAndGet));
        check(!duplicate.attach(callbacks::incrementAndGet));
        check(callbacks.get()==4);
        duplicate.cancel();
        check(callbacks.get()==5);

        StepsContextCancellation newScope = new StepsContextCancellation();
        check(newScope.attach(callbacks::incrementAndGet));
        first.cancel(); before.cancel();
        check(!newScope.isCancelled() && callbacks.get()==5);
        newScope.cancel();
        check(callbacks.get()==6);

        // Actual threads race registration and cancellation repeatedly.
        for (int i=0;i<250;i++) {
            StepsContextCancellation gate = new StepsContextCancellation();
            AtomicInteger calls = new AtomicInteger();
            CountDownLatch ready = new CountDownLatch(1);
            Thread attach = new Thread(() -> {
                await(ready);
                gate.attach(calls::incrementAndGet);
            });
            Thread cancel = new Thread(() -> { await(ready); gate.cancel(); });
            attach.start(); cancel.start(); ready.countDown();
            attach.join(); cancel.join();
            check(gate.isCancelled() && calls.get()==1);
            gate.cancel();
            check(calls.get()==1);
            // In either order, an additional handle must never run uncancelled.
            check(!gate.attach(calls::incrementAndGet) && calls.get()==2);
        }
        // Multi-stage activation root: completed sockets are retired, stale
        // completion cannot detach a newer stage, and cancellation remains
        // bound to the exact issue even after the last HTTP stage completed.
        StepsContextCancellation root=new StepsContextCancellation();
        var sequence=new StepsContextCancellation.Sequence(root);
        AtomicInteger a=new AtomicInteger(), b=new AtomicInteger(), issue=new AtomicInteger();
        var s1=sequence.next(); check(s1.attach(a::incrementAndGet));
        sequence.finish(s1); check(a.get()==1 && sequence.isActive());
        var s2=sequence.next(); check(s2.attach(b::incrementAndGet));
        sequence.finish(s1); check(b.get()==0);
        check(sequence.arm(issue::incrementAndGet));
        root.cancel(); root.cancel(); check(b.get()==1 && issue.get()==1 && !sequence.isActive());
        boolean denied=false;try{sequence.next();}catch(IllegalStateException e){denied=true;}check(denied);
        check(!sequence.arm(issue::incrementAndGet) && issue.get()==2);
        var lateRoot=new StepsContextCancellation(); lateRoot.cancel();
        var late=new StepsContextCancellation.Sequence(lateRoot);
        check(!late.isActive());
        check(!late.arm(issue::incrementAndGet) && issue.get()==3);
        var completeRoot=new StepsContextCancellation();
        var completed=new StepsContextCancellation.Sequence(completeRoot);
        check(completed.arm(issue::incrementAndGet));
        var last=completed.next();completed.finish(last);
        completeRoot.cancel();check(issue.get()==4 && !completed.isActive());
        for(int i=0;i<100;i++){
            var raceRoot=new StepsContextCancellation();var seq=new StepsContextCancellation.Sequence(raceRoot);
            AtomicInteger aborts=new AtomicInteger(),socket=new AtomicInteger(),created=new AtomicInteger();
            CountDownLatch start=new CountDownLatch(1);
            Thread arm=new Thread(()->{await(start);seq.arm(aborts::incrementAndGet);});
            Thread next=new Thread(()->{await(start);try{var child=seq.next();created.incrementAndGet();child.attach(socket::incrementAndGet);}catch(IllegalStateException ignored){}});
            Thread stop=new Thread(()->{await(start);raceRoot.cancel();});
            arm.start();next.start();stop.start();start.countDown();arm.join();next.join();stop.join();
            check(!seq.isActive() && aborts.get()==1 && socket.get()==created.get());
        }
        // Execution owner is separate from the HTTP/socket gate. Closing an
        // old lease cannot cancel a different attempt or reopen a closed one.
        var lease=new StepsContextCancellation.ExecutionLease();
        var exact=new StepsContextCancellation();var replacement=new StepsContextCancellation();
        AtomicInteger exactCalls=new AtomicInteger(), replacementCalls=new AtomicInteger();
        check(exact.attach(exactCalls::incrementAndGet));
        check(replacement.attach(replacementCalls::incrementAndGet));
        check(lease.bind(exact) && !lease.isCancelled());
        check(!lease.bind(replacement) && replacementCalls.get()==1 && exactCalls.get()==0);
        lease.cancel();lease.cancel();
        check(lease.isCancelled() && exactCalls.get()==1);
        var nextLease=new StepsContextCancellation.ExecutionLease();
        var nextAttempt=new StepsContextCancellation();
        check(nextLease.bind(nextAttempt));
        check(!lease.bind(new StepsContextCancellation()));
        lease.cancel();check(!nextAttempt.isCancelled());
        nextLease.cancel();check(nextAttempt.isCancelled());
        for(int i=0;i<100;i++){
            var racingLease=new StepsContextCancellation.ExecutionLease();
            var child=new StepsContextCancellation();AtomicInteger socket=new AtomicInteger();
            CountDownLatch start=new CountDownLatch(1);
            Thread bind=new Thread(()->{await(start);racingLease.bind(child);});
            Thread attach=new Thread(()->{await(start);child.attach(socket::incrementAndGet);});
            Thread stop=new Thread(()->{await(start);racingLease.cancel();});
            bind.start();attach.start();stop.start();start.countDown();bind.join();attach.join();stop.join();
            check(racingLease.isCancelled() && child.isCancelled() && socket.get()==1);
        }
        // Removable passive observers never consume the primary attach slot.
        var observed=new StepsContextCancellation();
        var notices=new AtomicInteger(); var primary=new AtomicInteger();
        var removed=observed.observe(()->{throw new AssertionError("removed observer");});
        observed.removeObserver(removed);
        check(observed.observe(notices::incrementAndGet)!=null);
        check(observed.observe(notices::incrementAndGet)!=null);
        check(observed.attach(primary::incrementAndGet));
        observed.cancel(); observed.cancel();
        check(notices.get()==2 && primary.get()==1);
        check(observed.observe(notices::incrementAndGet)==null && notices.get()==2);
        for(int i=0;i<100;i++){
            var signal=new StepsContextCancellation();var n=new AtomicInteger();
            var go=new CountDownLatch(1);
            var subscribed=new java.util.concurrent.atomic.AtomicReference<StepsContextCancellation.Observation>();
            Thread watch=new Thread(()->{await(go);subscribed.set(signal.observe(n::incrementAndGet));});
            Thread stop=new Thread(()->{await(go);signal.cancel();});
            watch.start();stop.start();go.countDown();watch.join();stop.join();
            check(signal.isCancelled() && n.get()==(subscribed.get()==null?0:1));
        }
        // Observer exceptions cannot suppress another notification.
        var broken=new StepsContextCancellation();var notified=new AtomicInteger();
        broken.observe(()->{throw new IllegalStateException("synthetic");});
        broken.observe(notified::incrementAndGet);
        broken.cancel();check(notified.get()==1);
        System.out.println("Synthetic context cancellation: " + checks + " assertions passed (250 single-request + 100 staged + 100 execution-lease thread races)");
    }
}
