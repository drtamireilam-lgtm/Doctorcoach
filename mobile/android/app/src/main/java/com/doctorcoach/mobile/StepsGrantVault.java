package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;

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
    static final class Activation {
        private final Scope scope;
        private final int expectedVersion;
        final String tokenHash; // Only the digest enters the signed issue envelope.
        private final long startedAt;
        private Activation(Scope scope,int expectedVersion,String tokenHash,long startedAt) {
            this.scope=scope; this.expectedVersion=expectedVersion; this.tokenHash=tokenHash; this.startedAt=startedAt;
        }
        @Override public String toString() { return "Steps activation (redacted)"; }
    }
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
    synchronized Activation begin(Scope scope,int signedVersion,long now,boolean confirmed) throws Exception {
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
    synchronized void commit(Activation ticket,Scope current,StepsGrantControl.Receipt receipt,long now) throws Exception {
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

    // Immediate local authority kill. No deletion and no assertion of remote
    // revocation. An old asynchronous callback must use the ticket-specific form.
    synchronized void invalidate() { pending=null; active=null; }
    synchronized void invalidate(Activation ticket) {
        if(ticket!=null&&(pending==ticket||active==ticket)) invalidate();
    }

    // Restart starts here (no pending/active in memory). Only a trusted native
    // lifecycle caller supplies the configured build origin; no WebView inputs.
    synchronized Release prepareRelease(String origin) throws Exception {
        StepsClaimCodec.requireOrigin(origin);
        if(pending!=null||active!=null) throw invalid();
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
        if(ticket==null||release!=ticket||receipt==null||!receipt.matches(ticket.originHash,ticket.tokenHash)) throw invalid();
        // Retain the ticket on failure: the same acknowledged release can retry
        // key/file cleanup. No begin can interleave while the ticket is retained.
        storage.clear();
        release=null;
    }
}
