package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Internal single-slot grant lifecycle. The caller must independently verify the
 * native identity, pinned origin, current consent and exact source before use.
 * No page bridge, network, or OS scheduling here. Storage is injected only for
 * deterministic policy tests; the application must use the protected adapter.
 */
final class StepsGrantVault {
    interface Storage {
        byte[] read() throws Exception;
        void write(byte[] bytes) throws Exception;
        void clear() throws Exception;
    }
    private static final long MAX_LIFETIME = 3600000L;
    private static final long MAX_TIME = 9007199254740991L;
    private final Storage storage;
    private Activation pending;
    private boolean blocked;

    StepsGrantVault(Storage storage) { this.storage = storage; }

    static final class Scope {
        private final String digest;
        private Scope(String digest) { this.digest = digest; }
        static Scope verified(String origin, String owner, String sessionHash,
                              String connection, String generation) throws Exception {
            if (owner == null || owner.isEmpty() || owner.getBytes(StandardCharsets.UTF_8).length > 255 || owner.contains("\n"))
                throw invalid();
            // Reuse the actual signed protocol's canonical field validation.
            StepsClaimCodec.bytes(origin,sessionHash,connection,generation,1,"0000000000000000000000000000000000000000000000000000000000000000",1,0);
            return new Scope(StepsClaimCodec.sha256("doctorcoach/steps-vault/v1\n"+origin+"\n"+owner+"\n"+
                    sessionHash+"\n"+StepsClaimCodec.PLATFORM+"\n"+connection+"\n"+generation+"\n"+StepsClaimCodec.CONSENT));
        }
        @Override public String toString() { return "Steps scope (redacted)"; }
    }

    static final class Activation {
        private final Scope scope;
        private final int expectedVersion;
        private final String tokenHash;
        private final long startedAt;
        private Activation(Scope scope,int expectedVersion,String tokenHash,long startedAt) {
            this.scope=scope; this.expectedVersion=expectedVersion; this.tokenHash=tokenHash; this.startedAt=startedAt;
        }
        @Override public String toString() { return "Steps activation (redacted)"; }
    }
    static final class Grant {
        final String token; // Native transport only. Never log or bridge.
        final long expiresAt;
        private Grant(String token,long expiresAt) { this.token=token; this.expiresAt=expiresAt; }
        @Override public String toString() { return "Steps grant (redacted)"; }
    }
    private static IllegalStateException invalid() { return new IllegalStateException("Invalid steps grant"); }
    private static boolean hash(String value) { return value != null && value.matches("[0-9a-f]{64}"); }
    private static boolean token(String value) { return value != null && value.matches("dcsteps_[0-9a-f]{64}"); }
    private static boolean lifetime(long start,long end,long now) {
        return start >= 0 && now >= start && end <= MAX_TIME && end > now && end-start <= MAX_LIFETIME;
    }

    /** Invalidate old credentials BEFORE the network attempt; no fallback to old token on failure. */
    synchronized Activation begin(Scope scope,int signedVersion,String tokenHash,long now,boolean confirmed) throws Exception {
        if (!confirmed || scope == null || signedVersion < 1 || signedVersion > 2147483646 ||
                !hash(tokenHash) || now < 0 || now > MAX_TIME-60000) throw invalid();
        clear();
        return pending = new Activation(scope,signedVersion+1,tokenHash,now);
    }

    /** Accept only the exact one-shot activation receipt from trusted native HTTPS transport. */
    synchronized void commit(Activation activation,String secret,int receiptVersion,long expiresAt,long now) throws Exception {
        if (blocked || activation == null || activation != pending) throw invalid();
        pending=null; // Always consume, including invalid responses or write failure.
        if (!token(secret) || !StepsClaimCodec.sha256(secret).equals(activation.tokenHash) ||
                receiptVersion!=activation.expectedVersion || now<activation.startedAt ||
                now-activation.startedAt>60000 || !lifetime(now,expiresAt,now)) throw invalid();
        byte[] data=(activation.scope.digest+"\n"+now+"\n"+expiresAt+"\n"+secret).getBytes(StandardCharsets.UTF_8);
        try { storage.write(data); }
        catch (Exception e) { clear(); throw invalid(); }
        finally { Arrays.fill(data,(byte)0); }
    }

    synchronized Grant load(Scope expected,long now) throws Exception {
        if (blocked || pending!=null || expected==null) return null;
        byte[] bytes=storage.read();
        if (bytes==null) return null;
        try {
            if (bytes.length>256) { clear(); return null; }
            String[] fields=new String(bytes,StandardCharsets.UTF_8).split("\n",-1);
            if (fields.length!=4 || !hash(fields[0]) || !token(fields[3]) ||
                    !fields[1].matches("[0-9]{1,16}") || !fields[2].matches("[0-9]{1,16}")) { clear(); return null; }
            long received=Long.parseLong(fields[1]), expiry=Long.parseLong(fields[2]);
            // A stale job for another account must not read or destroy this grant.
            if (!fields[0].equals(expected.digest)) return null;
            if (!lifetime(received,expiry,now)) { clear(); return null; }
            return new Grant(fields[3],expiry);
        } finally { Arrays.fill(bytes,(byte)0); }
    }

    /** Called on logout, switch, permission/consent loss, disconnect or terminal auth error.
     * Local deletion is NOT server revocation; the caller must also revoke remotely.
     */
    synchronized void clear() throws Exception {
        pending=null;
        blocked=true;
        storage.clear();
        blocked=false;
    }
}
