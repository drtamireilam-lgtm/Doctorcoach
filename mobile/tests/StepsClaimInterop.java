package com.doctorcoach.mobile;

import java.math.BigInteger;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;

class StepsClaimInterop {
    static final String ORIGIN="https://synthetic.example.test:8443";
    static final String CONNECTION="11111111-1111-4111-8111-111111111111";
    static final String GENERATION="22222222-2222-4222-8222-222222222222";
    static final long NOW=1800000000000L;
    static void rejects(Runnable f) {
        try { f.run(); } catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("Malformed proof was accepted");
    }
    static String coordinate(BigInteger value) {
        byte[] raw=value.toByteArray(), fixed=new byte[32];
        int start=raw.length==33?1:0;
        System.arraycopy(raw,start,fixed,32-(raw.length-start),raw.length-start);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(fixed);
    }
    public static void main(String[] args) throws Exception {
        String session=StepsClaimCodec.sha256("synthetic-session");
        String hash=StepsClaimCodec.sha256("dcsteps_"+"a".repeat(64));
        long deadline=NOW+30000;
        byte[] bytes=StepsClaimCodec.bytes(ORIGIN,session,CONNECTION,GENERATION,17,hash,deadline,NOW);
        rejects(()->StepsClaimCodec.bytes("https://synthetic.example.test/",session,CONNECTION,GENERATION,17,hash,deadline,NOW));
        rejects(()->StepsClaimCodec.bytes(ORIGIN,session,"not-a-server-uuid",GENERATION,17,hash,deadline,NOW));
        rejects(()->StepsClaimCodec.bytes(ORIGIN,session,CONNECTION,GENERATION,17,hash,NOW,NOW));
        rejects(()->StepsClaimCodec.bytes(ORIGIN,session,CONNECTION,GENERATION,17,hash,NOW+60001,NOW));
        rejects(()->StepsClaimCodec.p1363(new byte[]{0x30,6,2,1,0,2,1,1}));
        rejects(()->StepsClaimCodec.p1363(new byte[]{0x30,7,2,2,0,1,2,1,1}));
        rejects(()->StepsClaimCodec.p1363(new byte[]{0x30,6,2,1,(byte)0x80,2,1,1}));
        rejects(()->StepsClaimCodec.p1363(new byte[]{0x30,7,2,1,1,2,1,1,0}));
        byte[] padded=StepsClaimCodec.p1363(new byte[]{0x30,7,2,2,0,(byte)0x80,2,1,1});
        if (padded.length!=64 || padded[31]!=(byte)0x80 || padded[63]!=1) throw new AssertionError("Bad P1363 encoding");
        // Synthetic software key only. Do not claim AndroidKeyStore/hardware acceptance.
        KeyPairGenerator generator=KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        var pair=generator.generateKeyPair();
        var pub=(ECPublicKey)pair.getPublic();
        Signature signer=Signature.getInstance("SHA256withECDSA");
        signer.initSign(pair.getPrivate());signer.update(bytes);
        String signature=StepsClaimCodec.hex(StepsClaimCodec.p1363(signer.sign()));
        System.out.println("{\"platform\":\""+StepsClaimCodec.PLATFORM+"\",\"origin\":\""+ORIGIN+"\",\"sessionHash\":\""+session+
                "\",\"tokenHash\":\""+hash+"\",\"connectionId\":\""+CONNECTION+"\",\"generation\":\""+GENERATION+
                "\",\"version\":17,\"deadline\":"+deadline+",\"now\":"+NOW+",\"signature\":\""+signature+
                "\",\"bytes\":\""+Base64.getEncoder().encodeToString(bytes)+"\",\"x\":\""+coordinate(pub.getW().getAffineX())+
                "\",\"y\":\""+coordinate(pub.getW().getAffineY())+"\"}");
    }
}
