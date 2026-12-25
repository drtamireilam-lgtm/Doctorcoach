package com.doctorcoach.mobile;

public final class StepsActivationConsentTest {
    static final String A="11111111-1111-1111-1111-111111111111",B="22222222-2222-2222-2222-222222222222",O="https://isolated.example";
    static final long NOW=10000;
    static int checks;
    static void check(boolean c){if(!c)throw new AssertionError("activation consent "+(checks+1));checks++;}
    interface Action {void run() throws Exception;}
    static void denied(Action a)throws Exception{boolean d=false;try{a.run();}catch(IllegalStateException|IllegalArgumentException ex){d=true;}check(d);}
    static StepsContextPolicy.Context ctx(String origin,String owner,String cookie,String id,String gen,int v,int r)throws Exception{
        return new StepsContextPolicy.Ticket(origin,cookie,NOW,true).accept(cookie,NOW,true,owner,"health_connect",id,gen,v,r,"steps-background-v1");
    }
    static StepsContextPolicy.Context correct()throws Exception{return ctx(O,"synthetic-owner",A+B,A,B,6,4);}
    static StepsActivationConsent newConsent()throws Exception{return new StepsActivationConsent(correct(),NOW,new StepsContextCancellation());}
    public static void main(String[] args)throws Exception{
        var c=correct();var valid=newConsent();
        check(valid.accept(c,NOW+90000,true,true)==c);
        denied(()->valid.accept(c,NOW+1,true,true));
        var refused=newConsent();
        denied(()->refused.accept(c,NOW,true,false));
        denied(()->refused.accept(c,NOW,true,true));
        denied(()->newConsent().accept(c,NOW,false,true));
        denied(()->newConsent().accept(c,NOW-1,true,true));
        denied(()->newConsent().accept(c,NOW+90001,true,true));
        denied(()->new StepsActivationConsent(c,-1,new StepsContextCancellation()));
        for(var changed:new StepsContextPolicy.Context[]{ctx("https://other.example","synthetic-owner",A+B,A,B,6,4),
          ctx(O,"synthetic-other",A+B,A,B,6,4),ctx(O,"synthetic-owner",B+A,A,B,6,4),ctx(O,"synthetic-owner",A+B,B,B,6,4),
          ctx(O,"synthetic-owner",A+B,A,A,6,4),ctx(O,"synthetic-owner",A+B,A,B,7,4),ctx(O,"synthetic-owner",A+B,A,B,6,5)}){
            var ticket=newConsent();denied(()->ticket.accept(changed,NOW,true,true));denied(()->ticket.accept(c,NOW,true,true));
        }
        var oldRoot=new StepsContextCancellation();var old=new StepsActivationConsent(c,NOW,oldRoot);
        old.cancel();check(oldRoot.isCancelled());denied(()->old.accept(c,NOW,true,true));
        denied(()->new StepsActivationConsent(c,NOW,oldRoot));
        var liveRoot=new StepsContextCancellation();var next=new StepsActivationConsent(c,NOW,liveRoot);
        old.cancel();check(!liveRoot.isCancelled());check(next.accept(c,NOW,true,true)==c);
        // Acceptance is not a grant. The same root persists after consent and
        // cancellation invalidates only the exact issue sequence once attached.
        var sequence=new StepsContextCancellation.Sequence(liveRoot);var hit=new java.util.concurrent.atomic.AtomicInteger();
        check(sequence.arm(hit::incrementAndGet));next.cancel();
        check(hit.get()==1&&liveRoot.isCancelled()&&!sequence.isActive());next.cancel();check(hit.get()==1);
        var externallyCancelled=new StepsContextCancellation();var p=new StepsActivationConsent(c,NOW,externallyCancelled);
        externallyCancelled.cancel();denied(()->p.accept(c,NOW,true,true));
        // Admission of at most one explicit positive response, even if raced.
        for(int i=0;i<30;i++){
          var ticket=newConsent();var count=new java.util.concurrent.atomic.AtomicInteger();
          Runnable action=()->{try{ticket.accept(c,NOW,true,true);count.incrementAndGet();}catch(IllegalStateException|IllegalArgumentException ignored){}};
          Thread t1=new Thread(action),t2=new Thread(action);t1.start();t2.start();t1.join();t2.join();
          check(count.get()==1);
        }
        System.out.println("Synthetic JVM activation consent: "+checks+" assertions passed");
    }
}
