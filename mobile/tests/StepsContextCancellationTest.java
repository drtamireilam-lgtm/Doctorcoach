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
        System.out.println("Synthetic context cancellation: " + checks + " assertions passed (250 thread races)");
    }
}
