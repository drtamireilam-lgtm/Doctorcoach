package com.doctorcoach.mobile;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.math.BigInteger;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;

/**
 * Dormant native enrollment prerequisite. Never register as a WebView interface.
 * The caller must supply the owner from an independently verified native session,
 * not a WebView accountScope, and obtain native user confirmation before use.
 * Hardware-backed signing is required; unsupported devices retain foreground sync.
 */
final class StepsEnrollmentKey {
    private static final Object KEY_LOCK=new Object();
    private final String origin, alias;
    private final KeyStore store;

    StepsEnrollmentKey(String pinnedOrigin, String verifiedOwner) throws Exception {
        StepsClaimCodec.requireOrigin(pinnedOrigin);
        if (verifiedOwner == null || verifiedOwner.isEmpty() || verifiedOwner.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>255 || verifiedOwner.contains("\n"))
            throw new IllegalArgumentException("Verified native owner required");
        origin=pinnedOrigin;
        alias="doctorcoach.steps.enrollment.v1."+StepsClaimCodec.sha256(origin+"\n"+verifiedOwner);
        store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
    }

    private PrivateKey signingKey() throws Exception {
        PrivateKey key=(PrivateKey)store.getKey(alias,null);
        if (key==null) throw new IllegalStateException("Enrollment key unavailable");
        KeyInfo info=KeyFactory.getInstance(key.getAlgorithm(),"AndroidKeyStore").getKeySpec(key,KeyInfo.class);
        if (!info.isInsideSecureHardware() || !info.isUserAuthenticationRequired()
                || info.getKeySize()!=256 || key.getEncoded()!=null)
            throw new IllegalStateException("Protected enrollment key unavailable");
        return key;
    }

    /** Explicit native enrollment only; never replace an existing pin silently. */
    JSONObject create(boolean confirmed) throws Exception { synchronized(KEY_LOCK) {
        if (!confirmed) throw new IllegalStateException("Explicit native confirmation required");
        if (store.containsAlias(alias)) throw new IllegalStateException("Enrollment key already exists");
        KeyPairGenerator generator=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
        generator.initialize(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(true)
                .setUnlockedDeviceRequired(true)
                .setUserAuthenticationValidityDurationSeconds(30)
                .build());
        try {
            generator.generateKeyPair();
            signingKey();
            return publicPinLocked();
        } catch (Exception e) {
            store.deleteEntry(alias);
            throw e;
        }
    } }

    /** Only public coordinates leave the keystore; no private key encoding. */
    JSONObject publicPin() throws Exception { synchronized(KEY_LOCK) { return publicPinLocked(); } }
    private JSONObject publicPinLocked() throws Exception {
        signingKey();
        ECPublicKey key=(ECPublicKey)store.getCertificate(alias).getPublicKey();
        return new JSONObject().put("kty","EC").put("crv","P-256")
                .put("x",coordinate(key.getW().getAffineX())).put("y",coordinate(key.getW().getAffineY()));
    }

    private static String coordinate(BigInteger value) {
        byte[] raw=value.toByteArray(), fixed=new byte[32];
        int start=raw.length==33 && raw[0]==0 ? 1:0;
        if (raw.length-start>32 || value.signum()<0) throw new IllegalArgumentException("Invalid P-256 coordinate");
        System.arraycopy(raw,start,fixed,32-(raw.length-start),raw.length-start);
        return Base64.encodeToString(fixed,Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING);
    }

    /** Must only be used after an independent native user confirmation/session check.
     * Token remains in native memory. No network, storage, or health read is enabled here.
     */
    PendingClaim prepareIssue(boolean confirmed, String sessionHash, String connection, String generation, int version, long now) throws Exception { synchronized(KEY_LOCK) {
        if (!confirmed) throw new IllegalStateException("Explicit native confirmation required");
        byte[] secret=new byte[32];
        new SecureRandom().nextBytes(secret);
        String token;
        try { token="dcsteps_"+StepsClaimCodec.hex(secret); }
        finally { Arrays.fill(secret,(byte)0); }
        String hash=StepsClaimCodec.sha256(token);
        long deadline=Math.addExact(now,30000);
        byte[] bytes=StepsClaimCodec.bytes(origin,sessionHash,connection,generation,version,hash,deadline,now);
        Signature signature=Signature.getInstance("SHA256withECDSA");
        signature.initSign(signingKey());
        signature.update(bytes);
        String encoded=StepsClaimCodec.hex(StepsClaimCodec.p1363(signature.sign()));
        JSONObject body=new JSONObject().put("connectionId",connection).put("generation",generation)
                .put("version",version).put("platform",StepsClaimCodec.PLATFORM).put("tokenHash",hash)
                .put("deadline",deadline).put("signature",encoded)
                .put("consent",true).put("consentRevision",StepsClaimCodec.CONSENT);
        return new PendingClaim(token,body);
    } }

    /** Local deletion is not server revocation: enrollment and outstanding grant must be revoked separately. */
    void delete() throws Exception { synchronized(KEY_LOCK) { store.deleteEntry(alias); } }

    static final class PendingClaim {
        final String token;
        final JSONObject body;
        private PendingClaim(String token,JSONObject body) { this.token=token;this.body=body; }
        @Override public String toString() { return "Native steps claim (redacted)"; }
    }
}
