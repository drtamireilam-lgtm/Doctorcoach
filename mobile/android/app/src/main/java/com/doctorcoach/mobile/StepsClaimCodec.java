package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Pattern;

/** Native-only protocol. No Android dependencies: exercised by JVM/WebCrypto interop tests. */
final class StepsClaimCodec {
    static final String PLATFORM = "health_connect";
    static final String CONSENT = "steps-background-v1";
    private static final Pattern ORIGIN = Pattern.compile("https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::[1-9][0-9]{0,4})?");
    private static final Pattern UUID = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    private static final Pattern HASH = Pattern.compile("[0-9a-f]{64}");

    static String hex(byte[] value) {
        char[] out = new char[value.length * 2];
        String digits = "0123456789abcdef";
        for (int i = 0; i < value.length; i++) {
            out[2*i] = digits.charAt((value[i]&255) >>> 4);
            out[2*i+1] = digits.charAt(value[i]&15);
        }
        return new String(out);
    }

    static String sha256(String value) throws Exception {
        return hex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    static void requireOrigin(String origin) {
        if (origin == null || !ORIGIN.matcher(origin).matches()) throw new IllegalArgumentException("Invalid pinned origin");
        int colon = origin.lastIndexOf(':');
        if (colon > 5) {
            int port = Integer.parseInt(origin.substring(colon+1));
            if (port == 443 || port > 65535) throw new IllegalArgumentException("Noncanonical port");
        }
    }

    // The real connection and generation are server-generated lowercase UUIDs.
    // Restrict dynamic fields to safe canonical ASCII (no JSON escaping ambiguity).
    static byte[] bytes(String origin, String sessionHash, String connection, String generation,
                        int version, String tokenHash, long deadline, long now) {
        requireOrigin(origin);
        if (sessionHash == null || !HASH.matcher(sessionHash).matches()
                || connection == null || !UUID.matcher(connection).matches()
                || generation == null || !UUID.matcher(generation).matches()
                || version < 1 || version > 2147483646
                || tokenHash == null || !HASH.matcher(tokenHash).matches()
                || now < 0 || deadline > 9007199254740991L || deadline <= now || deadline - now > 60000)
            throw new IllegalArgumentException("Invalid native steps claim");
        return ("[\"doctorcoach/native-steps/issue/v1\",\""+origin+"\",\""+sessionHash+"\",\""+CONSENT
                +"\",\""+PLATFORM+"\",\""+connection+"\",\""+generation+"\","+version+",\""+tokenHash+"\","+deadline+"]")
                .getBytes(StandardCharsets.UTF_8);
    }

    // AndroidKeyStore emits ASN.1 DER ECDSA, while WebCrypto expects fixed r||s.
    // P-256 DER uses short-form lengths only; reject malformed/noncanonical integers.
    static byte[] p1363(byte[] der) {
        if (der == null || der.length < 8 || der.length > 72 || der[0] != 0x30 || (der[1]&255) != der.length-2)
            throw new IllegalArgumentException("Invalid ECDSA signature");
        int pos=2; byte[] out=new byte[64];
        for (int i=0; i<2; i++) {
            if (pos+2 > der.length || der[pos++] != 0x02) throw new IllegalArgumentException("Invalid ECDSA integer");
            int len=der[pos++]&255;
            if (len<1 || len>33 || pos+len>der.length || (der[pos]&0x80)!=0)
                throw new IllegalArgumentException("Invalid ECDSA integer");
            int skip=0;
            if (der[pos]==0) {
                if (len==1 || (der[pos+1]&0x80)==0) throw new IllegalArgumentException("Noncanonical ECDSA integer");
                skip=1;
            }
            if (len-skip>32) throw new IllegalArgumentException("Oversize ECDSA integer");
            System.arraycopy(der,pos+skip,out,i*32+32-(len-skip),len-skip);
            pos+=len;
        }
        if (pos!=der.length) throw new IllegalArgumentException("Trailing ECDSA signature data");
        return out;
    }

    private StepsClaimCodec() {}
}
