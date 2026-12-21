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
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;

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

    /** Hardware signs only the exact pre-persisted vault capability. No raw
     * secret, alternate nonce, generic signing surface, or network dispatch.
     * Use on a dedicated native worker after a fresh context/consent check.
     */
    StepsGrantVault.SignedClaim prepareIssue(StepsGrantVault vault,StepsGrantVault.Issue issue,
            StepsContextPolicy.Context current,boolean confirmed) throws Exception { synchronized(KEY_LOCK) {
        try {
            if (!confirmed || current==null || !origin.equals(current.origin) ||
                !alias.equals("doctorcoach.steps.enrollment.v1."+StepsClaimCodec.sha256(origin+"\n"+current.ownerId)))
                throw StepsContextPolicy.invalid();
            var signing=vault.prepareSigning(issue,current,System.currentTimeMillis(),confirmed);
            Signature signature=Signature.getInstance("SHA256withECDSA");
            signature.initSign(signingKey());
            signature.update(signing.bytes());
            String encoded=StepsClaimCodec.hex(StepsClaimCodec.p1363(signature.sign()));
            return vault.finishSigning(signing,encoded,System.currentTimeMillis());
        } catch(Exception e) {
            vault.invalidateIssue(issue);
            throw StepsContextPolicy.invalid();
        }
    } }

    /** Local deletion is not server revocation: enrollment and outstanding grant must be revoked separately. */
    void delete() throws Exception { synchronized(KEY_LOCK) { store.deleteEntry(alias); } }

}
