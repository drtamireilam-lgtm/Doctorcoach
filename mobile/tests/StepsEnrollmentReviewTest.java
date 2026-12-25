package com.doctorcoach.mobile;

public final class StepsEnrollmentReviewTest {
    static final String ORIGIN="https://isolated.example", A="11111111-1111-1111-1111-111111111111", B="22222222-2222-2222-2222-222222222222";
    static final long NOW=10000;
    static int checks;
    static void check(boolean condition) { if(!condition) throw new AssertionError("review check "+(checks+1)); checks++; }
    interface Action { void run() throws Exception; }
    static void denied(Action action) throws Exception { boolean denied=false;try{action.run();}catch(IllegalStateException|IllegalArgumentException ex){denied=true;}check(denied); }
    static StepsContextPolicy.Context ctx(String owner,String cookie,String connection,String generation,int v,int r) throws Exception {
        return new StepsContextPolicy.Ticket(ORIGIN,cookie,NOW,true).accept(cookie,NOW,true,owner,"health_connect",connection,generation,v,r,"steps-background-v1");
    }
    static StepsContextPolicy.Context correct() throws Exception { return ctx("synthetic-owner",A+B,A,B,6,4); }
    static StepsEnrollmentReview ticket() throws Exception { return new StepsEnrollmentReview(correct(),NOW,true); }
    public static void main(String[] args) throws Exception {
        var approved=ticket();
        check(approved.accept(correct(),NOW+100,true,true).ownerId.equals("synthetic-owner"));
        denied(()->approved.accept(correct(),NOW+200,true,true));
        var declined=ticket();
        denied(()->declined.accept(correct(),NOW+1,true,false));
        denied(()->declined.accept(correct(),NOW+2,true,true));
        denied(()->new StepsEnrollmentReview(correct(),NOW,false));
        denied(()->new StepsEnrollmentReview(correct(),-1,true));
        denied(()->ticket().accept(correct(),NOW+1,false,true));
        denied(()->ticket().accept(correct(),NOW-1,true,true));
        denied(()->ticket().accept(correct(),NOW+120001,true,true));
        check(ticket().accept(correct(),NOW+120000,true,true)!=null);
        for(var changed:new StepsContextPolicy.Context[]{
            ctx("synthetic-other",A+B,A,B,6,4),ctx("synthetic-owner",B+A,A,B,6,4),
            ctx("synthetic-owner",A+B,B,B,6,4),ctx("synthetic-owner",A+B,A,A,6,4),
            ctx("synthetic-owner",A+B,A,B,7,4),ctx("synthetic-owner",A+B,A,B,6,5)
        }){
            check(!StepsEnrollmentReview.matches(correct(),changed));
            var t=ticket(); denied(()->t.accept(changed,NOW+1,true,true));
            denied(()->t.accept(correct(),NOW+2,true,true));
        }
        check(StepsEnrollmentReview.matches(correct(),correct()));
        check(!StepsEnrollmentReview.matches(null,correct()));
        var cancelled=ticket(); cancelled.cancel(); cancelled.cancel();
        denied(()->cancelled.accept(correct(),NOW,true,true));
        String x="A".repeat(43),y="B".repeat(42)+"A";
        String fingerprint=StepsEnrollmentReview.fingerprint(x,y);
        check(fingerprint.equals("8e076efa835301d5436f3f62aefdf7e9c9c3475c1e23214f10f0458bdff9a1e1"));
        check(fingerprint.length()==64&&!fingerprint.equals(StepsEnrollmentReview.fingerprint(y,x)));
        denied(()->StepsEnrollmentReview.fingerprint(x+"=",y));
        denied(()->StepsEnrollmentReview.fingerprint(x,"?"+y.substring(1)));
        denied(()->StepsEnrollmentReview.fingerprint(null,y));
        denied(()->StepsEnrollmentReview.fingerprint(x,"B".repeat(43))); // noncanonical last base64url digit
        // P-256 generator coordinates: public synthetic cross-language vector.
        String gx="axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY",gy="T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU";
        String packet=StepsEnrollmentReview.handoff(ORIGIN,correct(),gx,gy);
        check(packet.equals("DCSTEPS-PIN-1\n"+gx+"\n"+gy+"\nba1a622ea5ec1e0d09ccbe272724555325a14e799868c825f918b3a749c8e324"));
        check(!packet.contains("synthetic-owner")&&!packet.contains(A)&&!packet.contains(B)&&!packet.contains(correct().sessionHash));
        check(!packet.equals(StepsEnrollmentReview.handoff("https://other.example",correct(),gx,gy)));
        for(var changed:new StepsContextPolicy.Context[]{
            ctx("synthetic-other",A+B,A,B,6,4),ctx("synthetic-owner",B+A,A,B,6,4),ctx("synthetic-owner",A+B,B,B,6,4),
            ctx("synthetic-owner",A+B,A,A,6,4),ctx("synthetic-owner",A+B,A,B,7,4),ctx("synthetic-owner",A+B,A,B,6,5)
        }) check(!packet.equals(StepsEnrollmentReview.handoff(ORIGIN,changed,gx,gy)));
        denied(()->StepsEnrollmentReview.handoff("http://isolated.example",correct(),gx,gy));
        denied(()->StepsEnrollmentReview.handoff(ORIGIN,correct(),gx+"=",gy));
        System.out.println("Synthetic JVM native enrollment review: "+checks+" assertions passed");
    }
}
