package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatterBuilder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Dormant, single-activation, process-memory-only snapshot pipeline.
 * No credentials, persistence, OS reads, network or scheduler. The future
 * native caller must recheck permission, active vault and pinned transport
 * before dispatch. A process restart must release rather than resume.
 */
final class StepsSnapshotRetry {
    private static final long MAX_AGE = 300000, MAX_TIME = 9007199254740991L;
    private static final int MAX_ATTEMPTS = 3;
    private final long expiry;
    private long lastWall, lastMono = -1, retryAt;
    private int revision, tries;
    private boolean closed;
    private Read read;
    private byte[] pending;
    private Attempt flight;
    private Attempt statusAttempt; // exact terminal ticket, retained only as inert identity
    private boolean dispatched, readerClaimed;

    StepsSnapshotRetry(int revision, long issuedAt, long expiry) {
        if (revision < 0 || revision >= Integer.MAX_VALUE || issuedAt < 0 ||
            expiry <= issuedAt || expiry > MAX_TIME || expiry-issuedAt > 3600000) throw invalid();
        this.revision=revision; this.lastWall=issuedAt; this.expiry=expiry;
    }

    static final class Read {
        final int revision;
        final ZoneId zone;
        final Instant observedAt;
        final List<StepsDayWindow> windows;
        private final long wall, mono;
        private Read(int revision, ZoneId zone, long wall, long mono, List<StepsDayWindow> windows) {
            this.revision=revision; this.zone=zone; this.wall=wall; this.mono=mono;
            this.observedAt=Instant.ofEpochMilli(wall); this.windows=java.util.Collections.unmodifiableList(new ArrayList<>(windows));
        }
        Instant queryEnd(StepsDayWindow window) {
            return window.end.isBefore(observedAt) ? window.end : observedAt;
        }
        @Override public String toString() { return "Steps read (redacted)"; }
    }
    static final class Attempt {
        final int revision;
        final boolean isStatus;
        // One-shot socket gate, owned by this exact attempt. Only transport
        // cancellation (nonblocking Call.cancel) may be attached.
        final StepsContextCancellation cancellation = new StepsContextCancellation();
        private Attempt(int revision, boolean isStatus) { this.revision=revision; this.isStatus=isStatus; }
        @Override public String toString() { return "Steps snapshot attempt (redacted)"; }
    }

    private static IllegalStateException invalid() { return new IllegalStateException("Invalid steps retry state"); }
    private boolean live(long wall, long mono) {
        if (closed) return false;
        if ((flight!=null && flight.cancellation.isCancelled()) || wall < lastWall || wall >= expiry || mono < 0 || mono < lastMono ||
            (read != null && (wall-read.wall >= MAX_AGE || mono-read.mono >= MAX_AGE))) {
            close(); return false;
        }
        lastWall=wall; lastMono=mono; return true;
    }
    synchronized boolean usable(long wall, long mono) { return live(wall,mono); }
    // A wake can resume only an idle pipeline or the exact staged retry.
    // A read or dispatched attempt still in flight is never handed to another wake.
    synchronized boolean taskQuiescent() { return !closed && flight==null && (read==null || pending!=null); }
    synchronized boolean hasStagedSnapshot() { return !closed && pending!=null && flight==null; }
    synchronized Read beginRead(ZoneId zone,long wall,long mono) {
        if (!live(wall,mono) || read!=null || revision==Integer.MAX_VALUE) throw invalid();
        // Capture query window/time and next revision together BEFORE reading OS data.
        if (wall>253402214399999L || zone==null || !ZoneId.getAvailableZoneIds().contains(zone.getId()) || !zone.getId().matches("[A-Za-z0-9_+\\-/]{1,100}")) { close(); throw invalid(); }
        var today=Instant.ofEpochMilli(wall).atZone(zone).toLocalDate();
        List<StepsDayWindow> windows=new ArrayList<>();
        for (long i=-6;i<=0;i++) {
            var w=StepsDayWindow.forDate(today.plusDays(i),zone);
            if(w!=null) {
                long duration= java.time.Duration.between(w.start,w.end).toMillis();
                if(duration<72000000 || duration>100800000 || w.start.isAfter(Instant.ofEpochMilli(wall))) {
                    close(); throw invalid();
                }
                windows.add(w);
            }
        }
        if(windows.isEmpty() || !Instant.ofEpochMilli(wall).isBefore(windows.get(windows.size()-1).end)) {
            close(); throw invalid();
        }
        return read=new Read(revision+1,zone,wall,mono,windows);
    }
    // One native reader per exact ticket. Stale callbacks must never
    // trigger a new query or invalidate a replacement activation.
    // Identity/phase only: a late callback must not change the clock or
    // consult protected storage of the current slot.
    synchronized boolean canCheckRead(Read ticket,boolean claim) {
        return !closed && ticket!=null && ticket==read && pending==null && flight==null &&
            (claim ? !readerClaimed : readerClaimed);
    }
    synchronized boolean claimRead(Read ticket,long wall,long mono) {
        if(ticket==null || ticket!=read || readerClaimed || pending!=null || flight!=null || !live(wall,mono)) return false;
        readerClaimed=true; return true;
    }
    synchronized boolean readLive(Read ticket,long wall,long mono) {
        return ticket!=null && ticket==read && readerClaimed && pending==null && flight==null && live(wall,mono);
    }
    static Long validatedCount(Long count) {
        if(count!=null && (count<0 || count>1000000)) throw invalid();
        return count;
    }
    // Counts correspond to the EXACT windows from the read ticket, in order;
    // null is missing, not 0. No caller JSON, provenance, identity or revision.
    synchronized void completeRead(Read ticket,List<Long> counts,long wall,long mono) {
        if (ticket==null || ticket!=read || pending!=null || !live(wall,mono)) throw invalid();
        try {
            if(counts==null || counts.size()!=ticket.windows.size()) throw invalid();
            var timestamp=new DateTimeFormatterBuilder().appendInstant(3).toFormatter();
            var json=new StringBuilder("{\"revision\":"+ticket.revision+",\"timezone\":\""+ticket.zone.getId()+"\",\"days\":[");
            boolean readable=false;
            for(int i=0;i<ticket.windows.size();i++) {
                var w=ticket.windows.get(i);
                Long count=validatedCount(counts.get(i));
                if(count!=null && !w.start.isBefore(ticket.observedAt)) throw invalid();
                if(count!=null) readable=true;
                if(i>0) json.append(',');
                json.append("{\"date\":\"").append(w.start.atZone(ticket.zone).toLocalDate())
                    .append("\",\"timezone\":\"").append(ticket.zone.getId())
                    .append("\",\"startAt\":\"").append(timestamp.format(w.start))
                    .append("\",\"endAt\":\"").append(timestamp.format(w.end))
                    .append("\",\"steps\":").append(count==null?"null":count.toString())
                    .append(",\"observedAt\":\"").append(timestamp.format(ticket.observedAt))
                    .append("\",\"partial\":").append(w.end.isAfter(ticket.observedAt))
                    .append(",\"method\":\"health_connect_aggregate\",\"provenance\":[\"health-connect:platform-aggregate\"]}");
            }
            if(!readable) throw invalid(); // status/release path, not a fake successful sync.
            pending=json.append("]}").toString().getBytes(StandardCharsets.UTF_8);
            retryAt=mono;
        } catch(RuntimeException failure) { close(); throw invalid(); }
    }
    synchronized Attempt beginAttempt(long wall,long mono) {
        if(!live(wall,mono) || pending==null || flight!=null || mono<retryAt) return null;
        if(tries>=MAX_ATTEMPTS) { close(); return null; }
        tries++; dispatched=false; return flight=new Attempt(read.revision,false);
    }
    enum Status {
        UNAVAILABLE("unavailable"), ERROR("error"), NO_READABLE_DATA("no-readable-data"),
        PERMISSION_REQUIRED("permission-required"), PROVIDER_REQUIRED("provider-required");
        private final String wire;
        Status(String wire) { this.wire=wire; }
    }
    // Report only the exact observed failed read, before staging any data.
    // Status carries the LAST acknowledged revision, not the read's next one.
    // Once reserved, no data can be staged and no attempt can be retried.
    synchronized Attempt beginStatus(Read ticket,Status status,long wall,long mono) {
        if(ticket==null || ticket!=read || !readerClaimed || status==null || pending!=null || flight!=null ||
            !live(wall,mono)) throw invalid();
        pending=("{\"revision\":"+revision+",\"status\":\""+status.wire+"\"}").getBytes(StandardCharsets.UTF_8);
        dispatched=false;
        return statusAttempt=flight=new Attempt(revision,true);
    }
    synchronized boolean ownsStatus(Attempt attempt) { return attempt!=null && statusAttempt==attempt; }
    // Called once by the future fixed native transport, immediately before
    // actual dispatch. Caller must not retain or log the bytes after use.
    // Identity and phase only: rejected duplicate/stale callers may not
    // advance the live clock or read the protected grant of a current sender.
    synchronized boolean canAuthorizeDispatch(Attempt attempt) {
        return !closed && attempt!=null && flight==attempt && !dispatched && pending!=null;
    }
    synchronized byte[] bodyFor(Attempt attempt,long wall,long mono) {
        if(attempt==null || flight!=attempt || dispatched || !live(wall,mono)) throw invalid();
        dispatched=true; return pending.clone();
    }
    synchronized boolean dispatchLive(Attempt attempt,long wall,long mono) {
        return attempt!=null && flight==attempt && dispatched && live(wall,mono);
    }
    // The transport must classify only network/approved transient HTTP failures
    // as retryable. A successful HTTP reply must be the exact revision ACK.
    synchronized void acknowledge(Attempt attempt,byte[] response,long wall,long mono) {
        if(attempt==null || flight!=attempt || !dispatched || !live(wall,mono)) throw invalid();
        String expected=attempt.isStatus?"{\"revoked\":true}":"{\"revision\":"+attempt.revision+"}";
        if(!Arrays.equals(response,expected.getBytes(StandardCharsets.UTF_8))) {
            close(); throw invalid();
        }
        if(attempt.isStatus) { close(); return; }
        revision=attempt.revision; clearSlot();
        if(revision==Integer.MAX_VALUE) close();
    }
    synchronized void retryableFailure(Attempt attempt,long wall,long mono) {
        if(attempt==null || flight!=attempt || !dispatched || !live(wall,mono)) throw invalid();
        if(attempt.isStatus) { close(); throw invalid(); }
        flight=null; dispatched=false;
        // Cancel the old socket even if retry remains possible. Never attach
        // an old request to the fresh attempt.
        attempt.cancellation.cancel();
        if(tries>=MAX_ATTEMPTS) { close(); return; }
        // Delay is monotonic; never replace bytes or renumber an ambiguous write.
        retryAt=mono+(tries==1?5000:15000);
        if(retryAt<mono || retryAt-read.mono>=MAX_AGE) close();
    }
    synchronized void terminalFailure(Attempt attempt) {
        if(attempt!=null && flight==attempt) close();
    }
    synchronized void readFailed(Read ticket) {
        if(ticket!=null && read==ticket && pending==null) close();
    }
    private void clearSlot() {
        if(pending!=null) Arrays.fill(pending,(byte)0);
        var oldFlight=flight;
        pending=null; read=null; flight=null; dispatched=false; readerClaimed=false; tries=0; retryAt=0;
        if(oldFlight!=null) oldFlight.cancellation.cancel();
    }
    synchronized boolean isClosed() { return closed; }
    synchronized void close() { closed=true; clearSlot(); }
    @Override public String toString() { return "Steps snapshot retry (redacted)"; }
}
