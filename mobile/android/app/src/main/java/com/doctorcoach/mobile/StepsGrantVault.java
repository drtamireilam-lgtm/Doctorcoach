package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.List;

/**
 * Single protected, immutable release journal. Persist a new capability BEFORE
 * issuance can leave the device. Upload authority is deliberately process-local:
 * on restart, even a previously confirmed record is release-only. A lost response,
 * logout, invalid scope or clock rollback must never revive authority.
 * No page bridge, network or scheduler. One singleton per protected slot.
 */
final class StepsGrantVault {
    interface Storage {
        byte[] read() throws Exception;
        void write(byte[] bytes) throws Exception;
        void clear() throws Exception;
    }
    private static final String FORMAT="steps-release-journal-v2";
    private static final long MAX_LIFETIME=3600000L, MAX_TIME=9007199254740991L;
    private final Storage storage;
    private Activation pending, active;
    private Release release;
    private Recovery recovery;
    private StepsSnapshotRetry snapshotRetry;
    private ExecutionOwner executionOwner;
    private ExecutionTask executionTask;
    private long receivedAt, expiresAt, lastReadAt;

    StepsGrantVault(Storage storage) { this.storage=storage; }

    static final class Scope {
        private final String digest, originHash;
        private Scope(String digest,String originHash) { this.digest=digest; this.originHash=originHash; }
        static Scope verified(String origin,String owner,String sessionHash,String connection,String generation) throws Exception {
            if(owner==null||owner.trim().isEmpty()||owner.getBytes(StandardCharsets.UTF_8).length>255||
                owner.codePoints().anyMatch(Character::isISOControl)) throw invalid();
            StepsClaimCodec.bytes(origin,sessionHash,connection,generation,1,"0000000000000000000000000000000000000000000000000000000000000000",1,0);
            return new Scope(StepsClaimCodec.sha256("doctorcoach/steps-vault/v1\n"+origin+"\n"+owner+"\n"+
                sessionHash+"\n"+StepsClaimCodec.PLATFORM+"\n"+connection+"\n"+generation+"\n"+StepsClaimCodec.CONSENT),
                StepsClaimCodec.sha256(origin));
        }
        @Override public String toString() { return "Steps scope (redacted)"; }
    }
    private static final class Activation {
        private final Scope scope;
        private final int expectedVersion;
        final String tokenHash; // Only the digest enters the signed issue envelope.
        private final long startedAt;
        private Activation(Scope scope,int expectedVersion,String tokenHash,long startedAt) {
            this.scope=scope; this.expectedVersion=expectedVersion; this.tokenHash=tokenHash; this.startedAt=startedAt;
        }
        @Override public String toString() { return "Steps activation (redacted)"; }
    }
    // The foreground issuance workflow is bound to the exact server context,
    // including both version and snapshot revision. Neither signing nor HTTPS
    // generates a second capability. All mutable phase state is vault-confined.
    static final class Issue {
        private final Activation activation;
        private final StepsContextPolicy.Context context;
        private StepsContextCancellation backgroundConsent; // null for grant-only test
        private Signing signing;
        private SignedClaim signed;
        private boolean dispatched;
        private long lastAt;
        private Issue(Activation activation,StepsContextPolicy.Context context,long now) {
            this.activation=activation; this.context=context; this.lastAt=now;
        }
        @Override public String toString() { return "Steps issue (redacted)"; }
    }
    static final class Signing {
        private final Issue issue;
        private final byte[] canonical;
        private final long deadline;
        private Signing(Issue issue,byte[] canonical,long deadline) {
            this.issue=issue; this.canonical=canonical; this.deadline=deadline;
        }
        byte[] bytes() { return canonical.clone(); }
        @Override public String toString() { return "Steps signing (redacted)"; }
    }
    static final class SignedClaim {
        private final Signing signing;
        private final String signature;
        private SignedClaim(Signing signing,String signature) { this.signing=signing; this.signature=signature; }
        @Override public String toString() { return "Steps signed claim (redacted)"; }
    }
    static final class Dispatch {
        final String body, tokenHash;
        final int version;
        private Dispatch(String body,String tokenHash,int version) {
            this.body=body; this.tokenHash=tokenHash; this.version=version;
        }
        @Override public String toString() { return "Steps dispatch (redacted)"; }
    }
    private static Scope scopeFor(StepsContextPolicy.Context c) throws Exception {
        if(c==null) throw invalid();
        return Scope.verified(c.origin,c.ownerId,c.sessionHash,c.connectionId,c.generation);
    }
    private static boolean sameContext(StepsContextPolicy.Context initial,StepsContextPolicy.Context current,int versionDelta) {
        return current!=null&&initial.origin.equals(current.origin)&&initial.ownerId.equals(current.ownerId)&&
            initial.sessionHash.equals(current.sessionHash)&&initial.connectionId.equals(current.connectionId)&&
            initial.generation.equals(current.generation)&&current.version==(long)initial.version+versionDelta&&
            current.revision==initial.revision;
    }
    synchronized Issue beginIssue(StepsContextPolicy.Context context,long now,boolean confirmed) throws Exception {
        if(context==null) throw invalid();
        return new Issue(begin(scopeFor(context),context.version,now,confirmed),context,now);
    }
    // Separate process-local review for actual background delivery. The
    // foreground grant-test consent cannot be converted into this review.
    // A trusted native UI must display the new purpose, resolve fresh context,
    // and own cancellation; no shell or scheduler calls these APIs yet.
    static final class BackgroundReview {
        private final StepsGrantVault vault;
        private final StepsContextPolicy.Context reviewed;
        private final long startedMono;
        private final StepsContextCancellation consent=new StepsContextCancellation();
        private boolean used;
        private BackgroundReview(StepsGrantVault vault,StepsContextPolicy.Context reviewed,long mono) {
            this.vault=vault; this.reviewed=reviewed; this.startedMono=mono;
        }
        void cancel() { consent.cancel(); }
        boolean isCancelled() { return consent.isCancelled(); }
        @Override public String toString() { return "Steps background review (redacted)"; }
    }
    synchronized BackgroundReview reviewBackground(StepsContextPolicy.Context reviewed,long mono) {
        if(reviewed==null || mono<0) throw invalid();
        return new BackgroundReview(this,reviewed,mono);
    }
    synchronized Issue beginBackgroundIssue(BackgroundReview review,StepsContextPolicy.Context fresh,
            long wall,long mono,boolean live,boolean confirmed) throws Exception {
        return beginBackgroundIssue(review,fresh,wall,mono,live,confirmed,()->{});
    }
    synchronized Issue beginBackgroundIssue(BackgroundReview review,StepsContextPolicy.Context fresh,
            long wall,long mono,boolean live,boolean confirmed,Runnable onConsentCancelled) throws Exception {
        if(onConsentCancelled==null) throw invalid();
        if(review==null || review.vault!=this || review.used) throw invalid();
        review.used=true; // Denial, mismatch or failure consumes the review.
        if(!live || !confirmed || review.consent.isCancelled() || mono<review.startedMono ||
           mono-review.startedMono>90000 || !sameContext(review.reviewed,fresh,0)) throw invalid();
        var issue=beginIssue(fresh,wall,true);
        issue.backgroundConsent=review.consent;
        // Cancel before attachment or after commit: retire only this activation.
        if(!review.consent.attach(()->{
            // Stop the exact network stage before waiting for vault storage.
            try { onConsentCancelled.run(); }
            finally { invalidate(issue.activation); }
        }) || review.consent.isCancelled()) {
            invalidate(issue.activation); throw invalid();
        }
        return issue;
    }
    private void checkIssue(Issue issue,long now) throws Exception {
        if(issue==null||pending!=issue.activation||
            (issue.backgroundConsent!=null && issue.backgroundConsent.isCancelled())||now<issue.lastAt||now-issue.activation.startedAt>60000)
            throw invalid();
        Record record=readRecord();
        if(record==null||!record.matches(issue.activation)) throw invalid();
        issue.lastAt=now;
    }
    // Must be called with a fresh independently verified native context and explicit
    // confirmation. Key adapter additionally verifies its exact origin/owner tag.
    synchronized Signing prepareSigning(Issue issue,StepsContextPolicy.Context current,long now,boolean confirmed) throws Exception {
        try {
            checkIssue(issue,now);
            if(!confirmed||issue.signing!=null||!sameContext(issue.context,current,0)) throw invalid();
            long deadline=Math.min(now+30000,issue.activation.startedAt+60000);
            byte[] bytes=StepsClaimCodec.bytes(current.origin,current.sessionHash,current.connectionId,current.generation,
                current.version,issue.activation.tokenHash,deadline,now);
            return issue.signing=new Signing(issue,bytes,deadline);
        } catch(Exception e) {
            invalidatePending(issue);
            throw StepsContextPolicy.invalid();
        }
    }
    // Hardware signing may block on user presence; never accept its late result
    // after invalidation. Fresh session/source verification is still needed at dispatch.
    synchronized SignedClaim finishSigning(Signing signing,String signature,long now) throws Exception {
        Issue issue=signing==null?null:signing.issue;
        try {
            checkIssue(issue,now);
            if(issue.signing!=signing||issue.signed!=null||now>=signing.deadline||
                signature==null||!signature.matches("[0-9a-f]{128}")) throw invalid();
            return issue.signed=new SignedClaim(signing,signature);
        } catch(Exception e) {
            invalidatePending(issue);
            throw StepsContextPolicy.invalid();
        }
    }
    synchronized Dispatch authorizeDispatch(SignedClaim signed,String origin,String cookie,
            StepsContextPolicy.Context current,long now) throws Exception {
        Issue issue=signed==null?null:signed.signing.issue;
        try {
            checkIssue(issue,now);
            if(issue.signed!=signed||issue.dispatched||!sameContext(issue.context,current,0)||
                now>=signed.signing.deadline) throw invalid();
            String body=StepsGrantControl.claimBody(origin,cookie,current,issue.activation.tokenHash,
                signed.signing.deadline,signed.signature,now);
            issue.dispatched=true; // Never replay an ambiguous issue; exact release instead.
            return new Dispatch(body,issue.activation.tokenHash,current.version);
        } catch(Exception e) {
            invalidatePending(issue);
            throw StepsContextPolicy.invalid();
        }
    }
    synchronized void commitIssue(Issue issue,StepsContextPolicy.Context current,StepsGrantControl.Receipt receipt,long now) throws Exception {
        try {
            checkIssue(issue,now);
            if(!issue.dispatched||!sameContext(issue.context,current,1)) throw invalid();
            if(receipt==null) throw invalid();
            var pipeline=new StepsSnapshotRetry(current.revision,now,receipt.expiresAt);
            commit(issue.activation,scopeFor(current),receipt,now);
            snapshotRetry=pipeline;
        } catch(Exception e) {
            invalidatePending(issue);
            throw StepsContextPolicy.invalid();
        }
    }
    private void invalidatePending(Issue issue) {
        if(issue!=null&&pending==issue.activation) invalidate(issue.activation);
    }
    synchronized void invalidateClaim(SignedClaim signed) {
        if(signed!=null) invalidatePending(signed.signing.issue);
    }
    synchronized void invalidateIssue(Issue issue) { if(issue!=null) invalidate(issue.activation); }
    static final class Grant {
        final String token; // Native snapshot transport only.
        final long expiresAt;
        private Grant(String token,long expiresAt) { this.token=token; this.expiresAt=expiresAt; }
        @Override public String toString() { return "Steps grant (redacted)"; }
    }
    static final class Release {
        final String token; // Fixed native release transport only; never a snapshot credential.
        private final String originHash, tokenHash;
        private Release(Record record) throws Exception {
            token=record.secret; originHash=record.originHash; tokenHash=StepsClaimCodec.sha256(token);
        }
        String tokenFor(String origin) throws Exception {
            StepsClaimCodec.requireOrigin(origin);
            if(!originHash.equals(StepsClaimCodec.sha256(origin))) throw StepsContextPolicy.invalid();
            return token;
        }
        @Override public String toString() { return "Steps release (redacted)"; }
    }
    private static final class Record {
        final String originHash, scopeHash, secret;
        Record(String originHash,String scopeHash,String secret) {
            this.originHash=originHash; this.scopeHash=scopeHash; this.secret=secret;
        }
        boolean matches(Activation ticket) throws Exception {
            return originHash.equals(ticket.scope.originHash)&&scopeHash.equals(ticket.scope.digest)&&
                StepsClaimCodec.sha256(secret).equals(ticket.tokenHash);
        }
    }
    private static IllegalStateException invalid() { return new IllegalStateException("Invalid steps grant state"); }
    private static boolean hash(String value) { return value!=null&&value.matches("[0-9a-f]{64}"); }
    private static boolean token(String value) { return value!=null&&value.matches("dcsteps_[0-9a-f]{64}"); }
    private static boolean lifetime(long start,long end,long now) {
        return start>=0&&now>=start&&end<=MAX_TIME&&end>now&&end-start<=MAX_LIFETIME;
    }
    private Record readRecord() throws Exception {
        byte[] data=storage.read();
        if(data==null) return null;
        try {
            if(data.length>256) throw invalid();
            String[] fields=new String(data,StandardCharsets.UTF_8).split("\n",-1);
            if(fields.length!=4||!FORMAT.equals(fields[0])||!hash(fields[1])||!hash(fields[2])||!token(fields[3])) throw invalid();
            return new Record(fields[1],fields[2],fields[3]);
        } finally { Arrays.fill(data,(byte)0); }
    }

    // Only a fresh independently confirmed native scope may start issuance.
    // Prior active/ambiguous records MUST be released first. The protected slot
    // is never overwritten, even after expiry or apparent clock advancement.
    private synchronized Activation begin(Scope scope,int signedVersion,long now,boolean confirmed) throws Exception {
        if(!confirmed||scope==null||signedVersion<1||signedVersion>2147483646||now<0||now>MAX_TIME-60000||
            pending!=null||active!=null||release!=null||readRecord()!=null) throw invalid();
        // Clean up a key orphan created before any durable record/network attempt.
        storage.clear();
        byte[] entropy=new byte[32];
        new SecureRandom().nextBytes(entropy);
        String secret;
        try { secret="dcsteps_"+StepsClaimCodec.hex(entropy); }
        finally { Arrays.fill(entropy,(byte)0); }
        Activation ticket=new Activation(scope,signedVersion+1,StepsClaimCodec.sha256(secret),now);
        byte[] data=(FORMAT+"\n"+scope.originHash+"\n"+scope.digest+"\n"+secret).getBytes(StandardCharsets.UTF_8);
        try {
            storage.write(data);
            Record stored=readRecord();
            if(stored==null||!stored.matches(ticket)) throw invalid();
        } finally { Arrays.fill(data,(byte)0); }
        // A thrown write/read cannot return a dispatch ticket. If a record was
        // persisted anyway, recover it as release-only instead of deleting it.
        pending=ticket;
        return ticket;
    }

    // Final independently resolved native scope, permission and consent are a
    // caller obligation. The HTTPS receipt is bound to this origin/digest.
    private synchronized void commit(Activation ticket,Scope current,StepsGrantControl.Receipt receipt,long now) throws Exception {
        if(ticket==null||pending!=ticket) throw invalid();
        pending=null; // Consume even on failure; journal survives for exact release.
        if(current==null||!current.digest.equals(ticket.scope.digest)||receipt==null||
            !receipt.matches(ticket.scope.originHash,ticket.tokenHash)||receipt.version!=ticket.expectedVersion||
            now<ticket.startedAt||now-ticket.startedAt>60000||!lifetime(now,receipt.expiresAt,now)) throw invalid();
        Record stored=readRecord();
        if(stored==null||!stored.matches(ticket)) throw invalid();
        receivedAt=lastReadAt=now; expiresAt=receipt.expiresAt; active=ticket;
    }
    synchronized Grant load(Scope expected,long now) throws Exception {
        if(active==null||expected==null||!expected.digest.equals(active.scope.digest)) return null;
        if(now<lastReadAt||!lifetime(receivedAt,expiresAt,now)) { invalidate(); return null; }
        try {
            Record stored=readRecord();
            if(stored==null||!stored.matches(active)) throw invalid();
            lastReadAt=now;
            return new Grant(stored.secret,expiresAt);
        } catch(Exception e) { invalidate(); throw invalid(); }
    }

    // Dormant native-only retrieval. Recheck the protected grant and exact
    // authenticated scope before beginning a read or dispatching any attempt.
    // A scope mismatch/closed pipeline requires exact release, never a rebase.
    synchronized StepsSnapshotRetry snapshotRetry(Scope expected,long wall,long mono) throws Exception {
        if(active==null) return null;
        if(expected==null || !expected.digest.equals(active.scope.digest) ||
            load(expected,wall)==null || snapshotRetry==null || !snapshotRetry.usable(wall,mono)) {
            invalidate(); return null;
        }
        return snapshotRetry;
    }

    // One trusted native execution owner per accepted issue, never derived
    // from a page scope, a stored journal or a later account lookup. This is
    // a process-local identity fence, not an OS execution/permission grant.
    static final class ExecutionOwner {
        private final Activation activation;
        final Scope scope;
        final StepsSnapshotRetry pipeline;
        private final StepsContextCancellation consent;
        private final String origin,sessionHash;
        private final long claimMono,claimBudgetMillis;
        final StepsContextCancellation retirement=new StepsContextCancellation();
        private ExecutionOwner(Issue issue,StepsSnapshotRetry pipeline,long mono,long budget) {
            this.activation=issue.activation; this.scope=activation.scope; this.pipeline=pipeline;
            this.consent=issue.backgroundConsent;
            this.origin=issue.context.origin; this.sessionHash=issue.context.sessionHash;
            this.claimMono=mono; this.claimBudgetMillis=budget;
        }
        @Override public String toString() { return "Steps execution owner (redacted)"; }
    }
    synchronized ExecutionOwner claimExecutionOwner(Issue issue,long wall,long mono) throws Exception {
        // Reject duplicate/late/foreign owners before storage or clocks.
        if(issue==null || active!=issue.activation || executionOwner!=null ||
           issue.backgroundConsent==null || issue.backgroundConsent.isCancelled()) return null;
        var pipeline=snapshotRetry(issue.activation.scope,wall,mono);
        if(pipeline==null) return null;
        if(issue.backgroundConsent.isCancelled()) { invalidate(issue.activation); return null; }
        return executionOwner=new ExecutionOwner(issue,pipeline,mono,expiresAt-wall);
    }
    // Identity only; actual read/dispatch still checks journal and lifetime.
    synchronized boolean executionOwnerCurrent(ExecutionOwner owner) {
        return owner!=null && executionOwner==owner && active==owner.activation &&
            snapshotRetry==owner.pipeline && !owner.consent.isCancelled();
    }
    // Idle UI/OS owner deadline. No journal read or clock advancement, no
    // revival or authority to send. Retire only the exact owner if observed
    // expired or a clock regressed; an old callback cannot touch a successor.
    synchronized long executionOwnerRemainingMillis(ExecutionOwner owner,long wall,long mono) {
        if(!executionOwnerCurrent(owner)) return 0;
        if(wall<lastReadAt || wall>=expiresAt || mono<owner.claimMono ||
            mono-owner.claimMono>=owner.claimBudgetMillis) { invalidate(); return 0; }
        return Math.min(expiresAt-wall,owner.claimBudgetMillis-(mono-owner.claimMono));
    }
    // Exact native cookie-store observation. A match is only current local
    // evidence, never fresh server authorization. Missing, changed, ambiguous
    // or unobservable state retires the exact owner; a stale result is inert.
    synchronized boolean observeExecutionSession(ExecutionOwner owner,String origin,String sessionHash) {
        if(!executionOwnerCurrent(owner)) return false;
        if(!owner.origin.equals(origin)||!owner.sessionHash.equals(sessionHash)) {
            invalidate(); return false;
        }
        return true;
    }
    // Called by the trusted activation/consent owner, not an old per-task
    // callback. Permanently retire this activation, preserving the journal.
    synchronized void stopExecutionOwner(ExecutionOwner owner) {
        if(executionOwnerCurrent(owner)) invalidate();
    }

    // One actual OS wake owns a single read/send (or a pending retry).
    // A scheduler must give each wake a fresh root and cancel it AND its
    // coroutine on OS stop/expiration. The root is never shared with issuance.
    static final class ExecutionTask {
        private final ExecutionOwner owner;
        private final StepsContextCancellation root;
        final StepsContextCancellation.ExecutionLease lease=new StepsContextCancellation.ExecutionLease();
        private boolean workTaken, readIssued, sendTaken;
        private ExecutionTask(ExecutionOwner owner,StepsContextCancellation root) {
            this.owner=owner; this.root=root;
        }
        @Override public String toString() { return "Steps execution task (redacted)"; }
    }
    static final class ExecutionWork {
        final StepsSnapshotRetry.Read read;
        final StepsSnapshotRetry.Attempt attempt;
        private ExecutionWork(StepsSnapshotRetry.Read read,StepsSnapshotRetry.Attempt attempt) {
            this.read=read; this.attempt=attempt;
        }
    }
    synchronized ExecutionTask beginExecutionTask(ExecutionOwner owner,StepsContextCancellation root,long wall,long mono) throws Exception {
        // Reject duplicate/stale callbacks before any clock or storage access.
        if(!executionOwnerCurrent(owner) || executionTask!=null || root==null) return null;
        var sequence=new StepsContextCancellation.Sequence(root);
        if(!sequence.isActive()) return null; // already cancelled or reused root
        if(snapshotRetry(owner.scope,wall,mono)!=owner.pipeline || !owner.pipeline.taskQuiescent()) return null;
        var task=new ExecutionTask(owner,root);
        executionTask=task;
        if(!sequence.arm(()->stopExecutionTask(task)) || !executionTaskCurrent(task)) {
            stopExecutionTask(task); return null;
        }
        return task;
    }
    synchronized boolean executionTaskCurrent(ExecutionTask task) {
        return task!=null && executionTask==task && !task.root.isCancelled() &&
            !task.lease.isCancelled() && executionOwnerCurrent(task.owner);
    }
    synchronized ExecutionWork takeExecutionWork(ExecutionTask task,java.time.ZoneId zone,long wall,long mono) throws Exception {
        if(!executionTaskCurrent(task) || task.workTaken) throw invalid();
        task.workTaken=true;
        var p=task.owner.pipeline;
        try {
            if(snapshotRetry(task.owner.scope,wall,mono)!=p) throw invalid();
            // Do not replace staged bytes or increment revision while waiting.
            if(p.hasStagedSnapshot()) {
                task.sendTaken=true;
                return new ExecutionWork(null,p.beginAttempt(wall,mono)); // null = backoff
            }
            task.readIssued=true;
            return new ExecutionWork(p.beginRead(zone,wall,mono),null);
        } catch(Exception e) { stopExecutionTask(task); throw e; }
    }
    synchronized StepsSnapshotRetry.Attempt takeExecutionSend(ExecutionTask task,long wall,long mono) throws Exception {
        if(!executionTaskCurrent(task) || !task.readIssued || task.sendTaken) throw invalid();
        task.sendTaken=true;
        var p=task.owner.pipeline;
        try {
            if(snapshotRetry(task.owner.scope,wall,mono)!=p || !p.hasStagedSnapshot()) throw invalid();
            var attempt=p.beginAttempt(wall,mono);
            if(attempt==null) throw invalid();
            return attempt;
        } catch(Exception e) { stopExecutionTask(task); throw e; }
    }
    synchronized boolean finishExecutionTask(ExecutionTask task) {
        if(task==null || executionTask!=task) return false;
        // Normal ACK/retry can have closed the one-use send lease. An
        // incomplete read/send or OS stop is not normal completion.
        if(task.root.isCancelled() || !executionOwnerCurrent(task.owner) || !task.owner.pipeline.taskQuiescent()) {
            invalidate(); return false;
        }
        executionTask=null;
        task.lease.cancel();
        return true;
    }
    synchronized void stopExecutionTask(ExecutionTask task) {
        if(task!=null && executionTask==task) invalidate();
    }

    // Identity first: a suspended OS callback from an old activation cannot
    // cause the existing scope-mismatch path to invalidate a replacement.
    synchronized boolean checkSnapshotRead(Scope expected,StepsSnapshotRetry pipeline,StepsSnapshotRetry.Read ticket,
            boolean claim,long wall,long mono) throws Exception {
        if(pipeline==null || pipeline!=snapshotRetry || active==null || expected==null ||
            !expected.digest.equals(active.scope.digest) || !pipeline.canCheckRead(ticket,claim)) return false;
        if(snapshotRetry(expected,wall,mono)!=pipeline) return false;
        return claim ? pipeline.claimRead(ticket,wall,mono) : pipeline.readLive(ticket,wall,mono);
    }

    // Stage the exact claimed query under the vault's authority after the
    // last OS suspension. No stale query can touch a current protected grant.
    synchronized void completeSnapshotRead(Scope expected,StepsSnapshotRetry pipeline,StepsSnapshotRetry.Read ticket,
            List<Long> counts,long wall,long mono) throws Exception {
        if(!checkSnapshotRead(expected,pipeline,ticket,false,wall,mono)) throw invalid();
        try { pipeline.completeRead(ticket,counts,wall,mono); }
        finally { if(pipeline.isClosed()) invalidate(); }
    }
    // Reserve terminal status while the exact claimed read is still live.
    // Do not hand a naked status value to a later scheduler after the SDK
    // suspension. The returned attempt still requires dispatch eligibility.
    synchronized StepsSnapshotRetry.Attempt prepareSnapshotStatus(Scope expected,StepsSnapshotRetry pipeline,
            StepsSnapshotRetry.Read ticket,StepsSnapshotRetry.Status status,long wall,long mono) throws Exception {
        if(!checkSnapshotRead(expected,pipeline,ticket,false,wall,mono)) throw invalid();
        try { return pipeline.beginStatus(ticket,status,wall,mono); }
        finally { if(pipeline.isClosed()) invalidate(); }
    }
    // Query cancellation, timeout or lost OS eligibility is release-only now,
    // without requiring a later lookup. The protected journal is untouched.
    synchronized void failSnapshotRead(Scope expected,StepsSnapshotRetry pipeline,StepsSnapshotRetry.Read ticket) {
        if(pipeline==null || pipeline!=snapshotRetry || active==null || expected==null ||
            !expected.digest.equals(active.scope.digest) || !pipeline.canCheckRead(ticket,false)) return;
        pipeline.readFailed(ticket);
        if(pipeline.isClosed()) invalidate();
    }

    static final class SnapshotDispatch {
        private String token;
        private final String originHash;
        private final byte[] body;
        private final StepsSnapshotRetry pipeline;
        private final StepsSnapshotRetry.Attempt attempt;
        private SnapshotDispatch(String token,String originHash,byte[] body,
                StepsSnapshotRetry pipeline,StepsSnapshotRetry.Attempt attempt) {
            this.token=token; this.originHash=originHash; this.body=body;
            this.pipeline=pipeline; this.attempt=attempt;
        }
        synchronized String authorizationFor(String origin,long wall,long mono) throws Exception {
            StepsClaimCodec.requireOrigin(origin);
            if(!originHash.equals(StepsClaimCodec.sha256(origin)) || token==null) throw invalid();
            if(!pipeline.dispatchLive(attempt,wall,mono)) { token=null; throw invalid(); }
            String header=StepsGrantControl.releaseAuthorization(token); // same strict opaque bearer format
            token=null; // one use only; caller must dispatch immediately
            return header;
        }
        byte[] body() { return body.clone(); }
        @Override public String toString() { return "Steps snapshot dispatch (redacted)"; }
    }
    // Future fixed native HTTPS transport only. No arbitrary host, caller body,
    // page cookie or rebasing. All authority checks occur before extracting bytes.
    synchronized SnapshotDispatch authorizeSnapshotDispatch(Scope expected,StepsSnapshotRetry pipeline,
            StepsSnapshotRetry.Attempt attempt,String origin,long wall,long mono) throws Exception {
        StepsClaimCodec.requireOrigin(origin);
        if(expected==null || !expected.originHash.equals(StepsClaimCodec.sha256(origin)) ||
            pipeline==null || pipeline!=snapshotRetry || active==null ||
            !expected.digest.equals(active.scope.digest) || !pipeline.canAuthorizeDispatch(attempt)) throw invalid();
        if(snapshotRetry(expected,wall,mono)!=pipeline) throw invalid();
        var grant=load(expected,wall);
        if(grant==null) throw invalid();
        return new SnapshotDispatch(grant.token,expected.originHash,pipeline.bodyFor(attempt,wall,mono),pipeline,attempt);
    }

    // Before accepting an ACK or retry, check the exact still-dispatched
    // attempt FIRST. A stale socket callback must not touch the current
    // grant, its protected storage or clock. Revalidate the journal after
    // the network suspension, not only before handing out credentials.
    synchronized boolean checkSnapshotDispatch(Scope expected,StepsSnapshotRetry pipeline,
            StepsSnapshotRetry.Attempt attempt,long wall,long mono) throws Exception {
        if(pipeline==null || pipeline!=snapshotRetry || active==null || expected==null ||
            !expected.digest.equals(active.scope.digest)) return false;
        if(!pipeline.dispatchLive(attempt,wall,mono)) {
            if(pipeline.isClosed()) invalidate();
            return false;
        }
        return snapshotRetry(expected,wall,mono)==pipeline;
    }
    synchronized void acknowledgeSnapshot(Scope expected,StepsSnapshotRetry pipeline,
            StepsSnapshotRetry.Attempt attempt,byte[] response,long wall,long mono) throws Exception {
        if(!checkSnapshotDispatch(expected,pipeline,attempt,wall,mono)) throw invalid();
        try { pipeline.acknowledge(attempt,response,wall,mono); }
        finally { if(pipeline.isClosed()) invalidate(); }
    }
    synchronized void retrySnapshot(Scope expected,StepsSnapshotRetry pipeline,
            StepsSnapshotRetry.Attempt attempt,long wall,long mono) throws Exception {
        if(!checkSnapshotDispatch(expected,pipeline,attempt,wall,mono)) throw invalid();
        try {
            pipeline.retryableFailure(attempt,wall,mono);
            if(pipeline.isClosed()) throw invalid();
        } finally { if(pipeline.isClosed()) invalidate(); }
    }
    // A fatal/cancelled attempt is release-only immediately, even before
    // another read or snapshotRetry lookup. Preserve the protected journal.
    synchronized void failSnapshotAttempt(Scope expected,StepsSnapshotRetry pipeline,
            StepsSnapshotRetry.Attempt attempt) {
        if(pipeline==null || pipeline!=snapshotRetry || active==null || expected==null ||
            !expected.digest.equals(active.scope.digest)) return;
        pipeline.terminalFailure(attempt);
        if(pipeline.isClosed()) invalidate();
    }

    // A status consumes local authority even if the server reply is uncertain.
    // Never retire a replacement or clear the release-only protected journal.
    synchronized void retireStatus(StepsSnapshotRetry pipeline,StepsSnapshotRetry.Attempt attempt) {
        if(pipeline!=null && pipeline==snapshotRetry && pipeline.ownsStatus(attempt)) invalidate();
    }

    // Immediate local authority kill. No deletion and no assertion of remote
    // revocation. An old asynchronous callback must use the ticket-specific form.
    synchronized void invalidate() {
        var task=executionTask; executionTask=null;
        var retired=executionOwner;
        if(snapshotRetry!=null) snapshotRetry.close();
        snapshotRetry=null; executionOwner=null; pending=null; active=null;
        if(task!=null) task.lease.cancel();
        if(retired!=null) retired.retirement.cancel(); // observers enqueue only
    }
    private synchronized void invalidate(Activation ticket) {
        if(ticket!=null&&(pending==ticket||active==ticket)) invalidate();
    }

    // Restart starts here (no pending/active in memory). Only a trusted native
    // lifecycle caller supplies the configured build origin; no WebView inputs.
    synchronized Release prepareRelease(String origin) throws Exception {
        StepsClaimCodec.requireOrigin(origin);
        if(pending!=null||active!=null||recovery!=null) throw invalid();
        String originHash=StepsClaimCodec.sha256(origin);
        if(release!=null) {
            if(!release.originHash.equals(originHash)) throw invalid();
            return release;
        }
        Record stored=readRecord();
        if(stored==null) return null;
        if(!stored.originHash.equals(originHash)) throw invalid();
        return release=new Release(stored);
    }

    // Only the exact canonical affirmative receipt from pinned HTTPS permits
    // deletion. Timeout/cancel/503 keeps the journal and blocks new issuance.
    synchronized void confirmRelease(Release ticket,StepsGrantControl.ReleaseReceipt receipt) throws Exception {
        if(recovery!=null) throw invalid();
        clearRelease(ticket,receipt);
    }
    private void clearRelease(Release ticket,StepsGrantControl.ReleaseReceipt receipt) throws Exception {
        if(ticket==null||release!=ticket||receipt==null||!receipt.matches(ticket.originHash,ticket.tokenHash)) throw invalid();
        // Retain the ticket on failure: the same acknowledged release can retry
        // key/file cleanup. No begin can interleave while the ticket is retained.
        storage.clear();
        release=null;
    }

    // Foreground explicit recovery is exclusive across scenes sharing this
    // vault. It atomically kills local authority and reserves the exact
    // release ticket. No cookie or account identity is needed or accepted.
    static final class Recovery {
        final Release release;
        private Recovery(Release release) { this.release=release; }
        @Override public String toString() { return "Steps recovery (redacted)"; }
    }
    synchronized Recovery beginRecovery(String origin,boolean confirmed) throws Exception {
        StepsClaimCodec.requireOrigin(origin);
        if(!confirmed||recovery!=null) throw invalid();
        invalidate();
        Release exact=prepareRelease(origin);
        // Null means only that this device has no readable local journal.
        return exact==null?null:(recovery=new Recovery(exact));
    }
    synchronized void finishRecovery(Recovery attempt,StepsGrantControl.ReleaseReceipt receipt) throws Exception {
        if(attempt==null||recovery!=attempt) throw invalid();
        clearRelease(attempt.release,receipt);
        recovery=null;
    }
    synchronized void abandonRecovery(Recovery attempt) {
        if(attempt!=null&&recovery==attempt) recovery=null;
        // Keep release ticket and durable journal even on network/UI failure.
    }

}
