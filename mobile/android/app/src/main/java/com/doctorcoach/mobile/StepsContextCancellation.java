package com.doctorcoach.mobile;

import java.util.IdentityHashMap;
import java.util.ArrayList;

/** One-shot, in-memory cancellation for a single foreground context operation.
 * The wrapper, lifecycle observer and network coroutine share the same gate.
 * Register before dispatch. If cancellation won the race, cancel a late call
 * before it can be dispatched. Callbacks execute outside the monitor. */
final class StepsContextCancellation {
    private boolean cancelled, attached;
    private Runnable action;

    // Passive removable observer, independent of the exclusive attach slot.
    // A concurrently claimed callback may still run after removal; callers
    // must fence exact identity and only enqueue work, never block on locks.
    static final class Observation { private Observation() {} }
    private final IdentityHashMap<Observation,Runnable> observers=new IdentityHashMap<>();
    synchronized Observation observe(Runnable next) {
        if(next==null) throw new IllegalArgumentException("Missing observer");
        if(cancelled) return null;
        var exact=new Observation(); observers.put(exact,next);
        return exact;
    }
    synchronized void removeObserver(Observation exact) { observers.remove(exact); }

    boolean attach(Runnable next) {
        if (next == null) throw new IllegalArgumentException("Missing cancellation");
        synchronized (this) {
            if (!cancelled && !attached) {
                attached = true;
                action = next;
                return true;
            }
        }
        next.run();
        return false;
    }

    void cancel() {
        Runnable active;
        ArrayList<Runnable> notifications;
        synchronized (this) {
            if (cancelled) return;
            cancelled = true;
            active = action;
            action = null;
            notifications=new ArrayList<>(observers.values()); observers.clear();
        }
        try { if (active != null) active.run(); }
        finally {
            for(var notify:notifications) {
                try { notify.run(); } catch(RuntimeException ignored) { /* must not suppress other notifications */ }
            }
        }
    }

    synchronized boolean isCancelled() { return cancelled; }

    /** Independent one-shot execution lease for a single background send.
     * Trusted native execution owner must cancel on OS stop/expiration and
     * scope/consent loss. A lease is not grant or permission authority. */
    static final class ExecutionLease {
        private final StepsContextCancellation gate = new StepsContextCancellation();
        boolean bind(StepsContextCancellation exact) { return gate.attach(exact::cancel); }
        void cancel() { gate.cancel(); }
        boolean isCancelled() { return gate.isCancelled(); }
    }

    /** One foreground activation spans several single-use HTTP requests.
     * Only this sequence attaches to the lifecycle root. Each stage has its
     * own socket cancellation; a late stage or issue is aborted immediately.
     * The exact issue invalidator remains armed after successful activation. */
    static final class Sequence {
        private boolean stopped, bound;
        private StepsContextCancellation stage;
        private Runnable invalidateIssue;
        Sequence(StepsContextCancellation root) { root.attach(this::cancel); }
        synchronized StepsContextCancellation next() {
            if (stopped || stage!=null) throw new IllegalStateException("Inactive steps sequence");
            return stage=new StepsContextCancellation();
        }
        void finish(StepsContextCancellation exact) {
            synchronized (this) { if (stage==exact) stage=null; }
            exact.cancel();
        }
        boolean arm(Runnable exactIssueInvalidator) {
            if (exactIssueInvalidator==null) throw new IllegalArgumentException("Missing issue invalidator");
            synchronized (this) {
                if (!stopped && !bound) { bound=true; invalidateIssue=exactIssueInvalidator; return true; }
            }
            exactIssueInvalidator.run();
            return false;
        }
        void cancel() {
            StepsContextCancellation child; Runnable invalidator;
            synchronized(this) {
                if(stopped) return;
                stopped=true; child=stage; stage=null; invalidator=invalidateIssue; invalidateIssue=null;
            }
            try { if(child!=null) child.cancel(); }
            finally { if(invalidator!=null) invalidator.run(); }
        }
        synchronized boolean isActive() { return !stopped; }
    }
}
