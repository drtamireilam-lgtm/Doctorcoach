package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** Native control codec; never a generic request signer or a web bridge.
 * The caller must separately confirm consent and verify fresh native session
 * and source context before using the protected key and sending this claim.
 */
final class StepsGrantControl {
    private static final long MAX_TIME=9007199254740991L, MAX_LIFETIME=3600000L;
    private static final Pattern RECEIPT=Pattern.compile("\\{\"expiresAt\":([1-9][0-9]{0,15}),\"version\":([1-9][0-9]{0,9})\\}");
    static String claimBody(String origin,String cookie,StepsContextPolicy.Context context,
                            String tokenHash,long deadline,String signature,long now) {
        try {
            if(context==null || !context.origin.equals(origin) || cookie==null ||
                !cookie.equals(StepsContextPolicy.soleCookie(StepsContextPolicy.COOKIE+"="+cookie)) ||
                !context.sessionHash.equals(StepsClaimCodec.sha256(cookie)) ||
                signature==null || !signature.matches("[0-9a-f]{128}")) throw StepsContextPolicy.invalid();
            // Revalidate every signed field against the exact native context.
            StepsClaimCodec.bytes(origin,context.sessionHash,context.connectionId,context.generation,
                context.version,tokenHash,deadline,now);
            return "{\"connectionId\":\""+context.connectionId+"\",\"generation\":\""+context.generation
                +"\",\"version\":"+context.version+",\"platform\":\""+StepsClaimCodec.PLATFORM
                +"\",\"tokenHash\":\""+tokenHash+"\",\"deadline\":"+deadline+",\"signature\":\""+signature
                +"\",\"consent\":true,\"consentRevision\":\""+StepsClaimCodec.CONSENT+"\"}";
        } catch(Exception e) { throw StepsContextPolicy.invalid(); }
    }
    static final class Receipt {
        final long expiresAt;
        final int version;
        private Receipt(long expiresAt,int version) { this.expiresAt=expiresAt; this.version=version; }
    }
    // The server emits this exact two-field compact JSON receipt. Requiring the
    // canonical shape rejects duplicate keys, implicit coercion and secret echoes.
    static Receipt receipt(byte[] bytes,int signedVersion,long now) {
        if(bytes==null||bytes.length>StepsContextPolicy.MAX_BYTES||signedVersion<1||signedVersion>2147483646||now<0||now>MAX_TIME)
            throw StepsContextPolicy.invalid();
        var match=RECEIPT.matcher(new String(bytes,StandardCharsets.UTF_8));
        if(!match.matches()) throw StepsContextPolicy.invalid();
        long expiry=Long.parseLong(match.group(1)),version=Long.parseLong(match.group(2));
        if(expiry<=now||expiry>MAX_TIME||expiry-now>MAX_LIFETIME||version!=(long)signedVersion+1) throw StepsContextPolicy.invalid();
        return new Receipt(expiry,(int)version);
    }
    static String releaseAuthorization(String token) {
        if(token==null||!token.matches("dcsteps_[0-9a-f]{64}")) throw StepsContextPolicy.invalid();
        return "Bearer "+token;
    }
    static void acceptRelease(byte[] bytes) {
        if(bytes==null||bytes.length>StepsContextPolicy.MAX_BYTES||!"{\"revoked\":true}".equals(new String(bytes,StandardCharsets.UTF_8)))
            throw StepsContextPolicy.invalid();
    }
    private StepsGrantControl() {}
}
