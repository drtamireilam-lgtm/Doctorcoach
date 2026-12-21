package com.doctorcoach.mobile;

/** One-shot, in-memory cancellation for a single foreground context operation.
 * The wrapper, lifecycle observer and network coroutine share the same gate.
 * Register before dispatch. If cancellation won the race, cancel a late call
 * before it can be dispatched. Callbacks execute outside the monitor. */
final class StepsContextCancellation {
    private boolean cancelled, attached;
    private Runnable action;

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
        synchronized (this) {
            if (cancelled) return;
            cancelled = true;
            active = action;
            action = null;
        }
        if (active != null) active.run();
    }

    synchronized boolean isCancelled() { return cancelled; }
}
