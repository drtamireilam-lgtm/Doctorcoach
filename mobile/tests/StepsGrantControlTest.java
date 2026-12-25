package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;

public final class StepsGrantControlTest {
    private static final String ORIGIN="https://isolated.example", A="11111111-1111-4111-8111-111111111111", B="22222222-2222-4222-8222-222222222222";
    private static final String SID=A+B, HASH="a".repeat(64), SIG="b".repeat(128);
    private static final long NOW=123456789L;
    private static int checks;
    interface Action { void run() throws Exception; }
    static void check(boolean yes) { if (!yes) throw new AssertionError("Control policy "+(checks+1)); checks++; }
    static void denied(Action action) throws Exception {
        try { action.run(); } catch (IllegalStateException e) { check(e.getMessage().equals("Invalid native steps context")); return; }
        throw new AssertionError("Unexpected acceptance "+(checks+1));
    }
    static byte[] bytes(String text) { return text.getBytes(StandardCharsets.UTF_8); }
    static StepsContextPolicy.Context context() throws Exception {
        return new StepsContextPolicy.Ticket(ORIGIN,SID,0,true).accept(SID,1,true,"synthetic-owner",StepsClaimCodec.PLATFORM,A,B,2,0,StepsClaimCodec.CONSENT);
    }
    public static void main(String[] args) throws Exception {
        var c=context();
        String packet=StepsGrantControl.claimBody(ORIGIN,SID,c,HASH,NOW+30000,SIG,NOW);
        check(packet.equals("{\"connectionId\":\""+A+"\",\"generation\":\""+B+"\",\"version\":2,\"platform\":\"health_connect\",\"tokenHash\":\""+HASH+"\",\"deadline\":"+(NOW+30000)+",\"signature\":\""+SIG+"\",\"consent\":true,\"consentRevision\":\"steps-background-v1\"}"));
        check(!packet.contains(SID)&&!packet.contains("synthetic-owner")&&!packet.contains("dcsteps_"));
        denied(()->StepsGrantControl.claimBody("https://other.example",SID,c,HASH,NOW+30000,SIG,NOW));
        denied(()->StepsGrantControl.claimBody(ORIGIN,B+A,c,HASH,NOW+30000,SIG,NOW));
        denied(()->StepsGrantControl.claimBody(ORIGIN,SID+"; other=secret",c,HASH,NOW+30000,SIG,NOW));
        denied(()->StepsGrantControl.claimBody(ORIGIN,SID,c,"dcsteps_"+HASH,NOW+30000,SIG,NOW));
        denied(()->StepsGrantControl.claimBody(ORIGIN,SID,c,HASH,NOW,SIG,NOW));
        denied(()->StepsGrantControl.claimBody(ORIGIN,SID,c,HASH,NOW+60001,SIG,NOW));
        denied(()->StepsGrantControl.claimBody(ORIGIN,SID,c,HASH,NOW+30000,"0".repeat(126),NOW));
        var receipt=StepsGrantControl.receipt(bytes("{\"expiresAt\":"+(NOW+1000)+",\"version\":3}"),2,NOW);
        check(receipt.expiresAt==NOW+1000&&receipt.version==3);
        for(String bad:new String[]{
            "{\"expiresAt\":"+NOW+",\"version\":3}",
            "{\"expiresAt\":"+(NOW+3600001)+",\"version\":3}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":2}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":4}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":3,\"version\":3}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":3,\"token\":\"secret\"}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":3.0}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":true}",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":3}\u0000",
            "{\"expiresAt\":"+(NOW+1000)+",\"version\":3}{}",
            "{\"expiresAt\":99999999999999999999,\"version\":3}"
        }) denied(()->StepsGrantControl.receipt(bytes(bad),2,NOW));
        check(StepsGrantControl.releaseAuthorization("dcsteps_"+HASH).equals("Bearer dcsteps_"+HASH));
        for(String bad:new String[]{null,HASH,"dcsteps_"+HASH+"\n","Bearer dcsteps_"+HASH,"dcsteps_"+"A".repeat(64)})
            denied(()->StepsGrantControl.releaseAuthorization(bad));
        StepsGrantControl.acceptRelease(bytes("{\"revoked\":true}")); check(true);
        for(String bad:new String[]{"{\"revoked\":false}","{\"revoked\":true,\"revoked\":true}","{\"revoked\":true,\"token\":\"secret\"}","{\"revoked\":true}{}"})
            denied(()->StepsGrantControl.acceptRelease(bytes(bad)));
        System.out.println("Synthetic JVM native grant control: "+checks+" assertions passed");
    }
}
