package com.doctorcoach.mobile;

import java.util.UUID;

/** In-memory single OS wake reservation, with no restart recovery. The OS
 * gets only the random nonce. Cancellation of an old ticket/claim cannot
 * cancel a successor or finish its job. */
final class StepsWakeRegistry<T> {
    static final class Ticket<T> {
        final String nonce=UUID.randomUUID().toString();
        final T payload;
        private Ticket(T payload) { this.payload=payload; }
        @Override public String toString() { return "Steps wake ticket (redacted)"; }
    }
    static final class Claim<T> {
        final Ticket<T> ticket;
        final StepsContextCancellation root=new StepsContextCancellation();
        private final Runnable cancelTask;
        private Claim(Ticket<T> ticket,Runnable cancelTask) {
            this.ticket=ticket; this.cancelTask=cancelTask;
        }
        private void stop() {
            try { root.cancel(); } finally { cancelTask.run(); }
        }
        @Override public String toString() { return "Steps wake claim (redacted)"; }
    }
    private Ticket<T> pending;
    private Claim<T> active;
    synchronized Ticket<T> reserve(T payload) {
        if(payload==null || pending!=null) return null;
        return pending=new Ticket<>(payload);
    }
    synchronized Claim<T> claim(String nonce,Runnable cancelTask) {
        if(pending==null || active!=null || nonce==null || !pending.nonce.equals(nonce) ||
           cancelTask==null) return null;
        return active=new Claim<>(pending,cancelTask);
    }
    synchronized boolean current(Claim<T> exact) {
        return exact!=null && active==exact && pending==exact.ticket && !exact.root.isCancelled();
    }
    // A normally completed runner has already ended the root. Do not test
    // its cancellation bit here; only the exact still-held slot may finish.
    boolean finish(Claim<T> exact) {
        synchronized(this) {
            if(exact==null || active!=exact || pending!=exact.ticket) return false;
            active=null; pending=null;
        }
        exact.root.cancel();
        return true;
    }
    boolean stopClaim(Claim<T> exact) {
        synchronized(this) {
            if(exact==null || active!=exact || pending!=exact.ticket) return false;
            active=null; pending=null;
        }
        exact.stop();
        return true;
    }
    boolean stop(Ticket<T> exact) {
        Claim<T> claimed;
        synchronized(this) {
            if(exact==null || pending!=exact) return false;
            claimed=active; active=null; pending=null;
        }
        if(claimed!=null) claimed.stop();
        return true;
    }
}
