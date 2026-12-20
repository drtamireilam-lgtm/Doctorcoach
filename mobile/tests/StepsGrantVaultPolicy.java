package com.doctorcoach.mobile;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Synthetic lifecycle tests; no AndroidKeyStore or actual health records. */
public final class StepsGrantVaultPolicy {
    static final String ORIGIN="https://isolated.example";
    static final String SESSION="1".repeat(64), CONNECTION="11111111-1111-1111-1111-111111111111",
        GENERATION="22222222-2222-2222-2222-222222222222", TOKEN="dcsteps_"+"a".repeat(64);
    static final long NOW=1700000000000L;
    static int checks;
    static void check(boolean result) { if(!result) throw new AssertionError("Grant policy check "+(checks+1)); checks++; }
    interface Action { void run() throws Exception; }
    static void denied(Action action) throws Exception {
        boolean failed=false; try { action.run(); } catch(IllegalStateException|IllegalArgumentException e) { failed=true; }
        check(failed);
    }
    static final class Memory implements StepsGrantVault.Storage {
        byte[] bytes; boolean failClear,failWrite;
        public byte[] read() { return bytes==null?null:bytes.clone(); }
        public void write(byte[] value) { bytes=value.clone(); if(failWrite) throw new IllegalStateException("synthetic partial write"); }
        public void clear() { if(failClear) throw new IllegalStateException("synthetic clear failure"); bytes=null; }
    }
    static StepsGrantVault.Scope scope(String origin,String owner,String session,String connection,String generation) throws Exception {
        return StepsGrantVault.Scope.verified(origin,owner,session,connection,generation);
    }
    public static void main(String[] args) throws Exception {
        Memory m=new Memory();
        StepsGrantVault vault=new StepsGrantVault(m);
        StepsGrantVault.Scope owner=scope(ORIGIN,"synthetic-owner",SESSION,CONNECTION,GENERATION);
        String hash=StepsClaimCodec.sha256(TOKEN);
        check(vault.load(owner,NOW)==null);
        denied(()->scope("http://isolated.example","synthetic-owner",SESSION,CONNECTION,GENERATION));
        denied(()->vault.begin(owner,1,hash,NOW,false));
        StepsGrantVault.Activation first=vault.begin(owner,1,hash,NOW,true);
        check(m.bytes==null && vault.load(owner,NOW)==null);
        vault.commit(first,TOKEN,2,NOW+3600000,NOW);
        check(vault.load(owner,NOW).token.equals(TOKEN));
        check(!vault.load(owner,NOW).toString().contains(TOKEN));
        check(!first.toString().contains(hash));
        check(!new String(m.bytes,StandardCharsets.UTF_8).contains("synthetic-owner"));
        for(StepsGrantVault.Scope wrong:new StepsGrantVault.Scope[]{
            scope(ORIGIN,"other",SESSION,CONNECTION,GENERATION),
            scope("https://other.example","synthetic-owner",SESSION,CONNECTION,GENERATION),
            scope(ORIGIN,"synthetic-owner","2".repeat(64),CONNECTION,GENERATION),
            scope(ORIGIN,"synthetic-owner",SESSION,GENERATION,GENERATION),
            scope(ORIGIN,"synthetic-owner",SESSION,CONNECTION,CONNECTION)
        }) check(vault.load(wrong,NOW-1)==null);
        check(vault.load(owner,NOW)!=null);
        denied(()->vault.commit(first,TOKEN,2,NOW+3600000,NOW));
        check(vault.load(owner,NOW)!=null);
        // Restart policy retains only a protected record and exact scope; pending tickets don't survive.
        check(new StepsGrantVault(m).load(owner,NOW+1)!=null);
        check(vault.load(owner,NOW+3600000)==null && m.bytes==null);
        StepsGrantVault.Activation stale=vault.begin(owner,2,hash,NOW,true);
        vault.clear();
        denied(()->vault.commit(stale,TOKEN,3,NOW+1,NOW));
        StepsGrantVault.Activation superseded=vault.begin(owner,2,hash,NOW,true);
        StepsGrantVault.Activation current=vault.begin(owner,2,hash,NOW,true);
        denied(()->vault.commit(superseded,TOKEN,3,NOW+1,NOW));
        vault.commit(current,TOKEN,3,NOW+100,NOW);
        check(vault.load(owner,NOW-1)==null && m.bytes==null); // clock rollback before receipt
        StepsGrantVault.Activation wrongVersion=vault.begin(owner,4,hash,NOW,true);
        denied(()->vault.commit(wrongVersion,TOKEN,4,NOW+100,NOW));
        denied(()->vault.commit(wrongVersion,TOKEN,5,NOW+100,NOW));
        StepsGrantVault.Activation wrongToken=vault.begin(owner,4,hash,NOW,true);
        denied(()->vault.commit(wrongToken,"dcsteps_"+"b".repeat(64),5,NOW+100,NOW));
        StepsGrantVault.Activation late=vault.begin(owner,4,hash,NOW,true);
        denied(()->vault.commit(late,TOKEN,5,NOW+100000,NOW+60001));
        StepsGrantVault.Activation excessive=vault.begin(owner,4,hash,NOW,true);
        denied(()->vault.commit(excessive,TOKEN,5,NOW+3600001,NOW));
        StepsGrantVault.Activation expired=vault.begin(owner,4,hash,NOW,true);
        denied(()->vault.commit(expired,TOKEN,5,NOW,NOW));
        StepsGrantVault.Activation partial=vault.begin(owner,4,hash,NOW,true);
        m.failWrite=true;
        denied(()->vault.commit(partial,TOKEN,5,NOW+100,NOW));
        check(m.bytes==null && vault.load(owner,NOW)==null);
        m.failWrite=false;
        StepsGrantVault.Activation valid=vault.begin(owner,4,hash,NOW,true);
        vault.commit(valid,TOKEN,5,NOW+100,NOW);
        m.failClear=true;
        denied(vault::clear);
        check(vault.load(owner,NOW)==null);
        m.failClear=false; vault.clear();
        check(m.bytes==null);
        m.bytes=new byte[300];
        check(vault.load(owner,NOW)==null && m.bytes==null);
        m.bytes="malformed".getBytes(StandardCharsets.UTF_8);
        check(vault.load(owner,NOW)==null && m.bytes==null);
        System.out.println("Synthetic JVM grant-vault policy: "+checks+" assertions passed");
    }
}
