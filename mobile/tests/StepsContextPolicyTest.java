package com.doctorcoach.mobile;

public final class StepsContextPolicyTest {
    static final String ORIGIN="https://isolated.example", A="11111111-1111-1111-1111-111111111111", B="22222222-2222-2222-2222-222222222222";
    static final String SID=A+B, OTHER=B+A, HEADER=StepsContextPolicy.COOKIE+"="+SID;
    static final long NOW=123456789L;
    static int checks;
    static void check(boolean value) { if(!value) throw new AssertionError("Context policy "+(checks+1)); checks++; }
    interface Action { void run() throws Exception; }
    static void denied(Action action) throws Exception {
        boolean failed=false; try { action.run(); } catch(IllegalStateException|IllegalArgumentException e) { failed=true; }
        check(failed);
    }
    static StepsContextPolicy.Ticket ticket() throws Exception { return new StepsContextPolicy.Ticket(ORIGIN,SID,NOW,true); }
    static StepsContextPolicy.Context accept(StepsContextPolicy.Ticket t,String sid,long now,boolean live,
        String owner,String platform,String connection,String generation,long v,long r,String consent) throws Exception {
        return t.accept(sid,now,live,owner,platform,connection,generation,v,r,consent);
    }
    static StepsContextPolicy.Context correct(StepsContextPolicy.Ticket t,String sid,long now,boolean live) throws Exception {
        return accept(t,sid,now,live,"synthetic-owner","health_connect",A,B,2,0,"steps-background-v1");
    }
    public static void main(String[] args) throws Exception {
        String lab="https://doctorcoach-steps-lab.dr-tamireilam.workers.dev";
        check(StepsContextPolicy.dedicatedLabOrigin(lab));
        for(String bad:new String[]{null,"","https://configure-before-build.invalid",
            "https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev",
            "https://doctorcoach-standalone-staging.dr-tamireilam.workers.dev",
            "https://pilot.drtamireilam.com",lab+"/",lab+":443",lab+":8443",
            lab+"?q=1",lab+"#fragment",lab+".evil.test",lab+".",
            lab.replace("https","http"),lab.replace("doctorcoach","DOCTORCOACH"),
            lab.replace("https://","https://someone@")," "+lab,lab+" "})
            check(!StepsContextPolicy.dedicatedLabOrigin(bad));
        String labPackage="com.doctorcoach.mobile.stepslab", permissionPackage="com.doctorcoach.mobile.stepspermissionlab";
        check(StepsContextPolicy.dedicatedLabInstallation(labPackage,true));
        check(StepsContextPolicy.dedicatedPermissionInstallation(labPackage,true));
        check(StepsContextPolicy.dedicatedPermissionInstallation(permissionPackage,true));
        check(!StepsContextPolicy.dedicatedLabInstallation(permissionPackage,true));
        for(String bad:new String[]{null,"","com.doctorcoach.mobile",labPackage+".debug",labPackage+".evil",
            labPackage.toUpperCase(java.util.Locale.ROOT)," "+labPackage,labPackage+" ",
            permissionPackage+".debug",permissionPackage+".evil"}) {
            check(!StepsContextPolicy.dedicatedLabInstallation(bad,true));
            check(!StepsContextPolicy.dedicatedPermissionInstallation(bad,true));
        }
        for(String candidate:new String[]{labPackage,permissionPackage,"com.doctorcoach.mobile",null}) {
            check(!StepsContextPolicy.dedicatedLabInstallation(candidate,false));
            check(!StepsContextPolicy.dedicatedPermissionInstallation(candidate,false));
        }
        check(StepsContextPolicy.trusted(ORIGIN,ORIGIN+"/activity"));
        check(StepsContextPolicy.trusted(ORIGIN,ORIGIN+":443/activity"));
        check(StepsContextPolicy.trusted(ORIGIN+":8443",ORIGIN+":8443/activity"));
        for(String bad:new String[]{"http://isolated.example","https://isolated.example:8443","https://isolated.example.evil.test","https://isolated.example@evil.test","https://someone@isolated.example","file:///tmp/file",null})
            check(!StepsContextPolicy.trusted(ORIGIN,bad));
        check(!StepsContextPolicy.trusted(ORIGIN+"/path",ORIGIN));
        check(StepsContextPolicy.soleCookie("other=secret; "+HEADER+"; xyz=ignored").equals(SID));
        for(String bad:new String[]{null,"", "other=secret",HEADER+"; "+HEADER,HEADER+"; "+StepsContextPolicy.COOKIE,
          StepsContextPolicy.COOKIE+"=bad",StepsContextPolicy.COOKIE+" ="+SID,HEADER+"\r\nX-Foo: bar",
          StepsContextPolicy.COOKIE+"="+SID.toUpperCase().replace("1","A")})
            denied(()->StepsContextPolicy.soleCookie(bad));
        denied(()->new StepsContextPolicy.Ticket(ORIGIN,SID,NOW,false));
        denied(()->new StepsContextPolicy.Ticket(ORIGIN,OTHER+"bad",NOW,true));
        denied(()->new StepsContextPolicy.Ticket(ORIGIN,SID,-1,true));
        StepsContextPolicy.Ticket one=ticket();
        StepsContextPolicy.Context c=correct(one,SID,NOW+1,true);
        check(c.version==2 && c.revision==0 && c.ownerId.equals("synthetic-owner"));
        check(c.sessionHash.equals(StepsClaimCodec.sha256(SID)));
        check(!c.toString().contains("synthetic-owner")&&!c.toString().contains(c.sessionHash));
        denied(()->correct(one,SID,NOW+2,true));
        StepsContextPolicy.Ticket lost=ticket();
        denied(()->correct(lost,OTHER,NOW+1,true));
        denied(()->correct(lost,SID,NOW+1,true)); // switch then return cannot revive
        denied(()->correct(ticket(),SID,NOW+1,false)); // page/foreground epoch changed
        denied(()->correct(ticket(),SID,NOW-1,true));
        denied(()->correct(ticket(),SID,NOW+20001,true));
        check(correct(ticket(),SID,NOW+20000,true)!=null);
        for(String owner:new String[]{null,"","  ","bad\nowner","x".repeat(256)})
          denied(()->accept(ticket(),SID,NOW,true,owner,"health_connect",A,B,2,0,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","healthkit",A,B,2,0,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect","bad",B,2,0,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect",A,"bad",2,0,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect",A,B,0,0,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect",A,B,2147483647L,0,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect",A,B,2,-1,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect",A,B,2,2147483647L,"steps-background-v1"));
        denied(()->accept(ticket(),SID,NOW,true,"owner","health_connect",A,B,2,0,"wrong-consent"));
        System.out.println("Synthetic JVM context policy: "+checks+" assertions passed");
    }
}
