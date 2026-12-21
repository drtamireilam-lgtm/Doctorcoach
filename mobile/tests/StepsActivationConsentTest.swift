import Foundation

@main struct StepsActivationConsentTest {
    static let a="11111111-1111-1111-1111-111111111111",b="22222222-2222-2222-2222-222222222222",origin="https://isolated.example"
    static let now:TimeInterval=10000
    static var checks=0
    static func check(_ c:Bool){precondition(c,"Activation consent \(checks+1)");checks+=1}
    static func denied(_ action:() throws -> Void){var d=false;do{try action()}catch{d=true};check(d)}
    static func ctx(origin:String=StepsActivationConsentTest.origin,owner:String="synthetic-owner",cookie:String=StepsActivationConsentTest.a+StepsActivationConsentTest.b,id:String=StepsActivationConsentTest.a,gen:String=StepsActivationConsentTest.b,v:Int=6,r:Int=4)throws->StepsContextPolicy.Context {
        let ticket=try StepsContextPolicy.Ticket(origin:origin,cookie:cookie,monotonic:now,live:true)
        let data=try JSONSerialization.data(withJSONObject:["ownerId":owner,"platform":"healthkit","connectionId":id,"generation":gen,"version":v,"revision":r,"consentRevision":"steps-background-v1"])
        return try ticket.accept(cookie:cookie,monotonic:now,live:true,data:data)
    }
    static func ticket()throws->StepsActivationConsent { try .init(context:ctx(),monotonic:now,root:.init()) }
    static func main()throws {
        let c=try ctx(), valid=try ticket()
        check(try valid.accept(c,monotonic:now+90,live:true,confirmed:true).ownerId=="synthetic-owner")
        denied{ _=try valid.accept(c,monotonic:now,live:true,confirmed:true) }
        let refused=try ticket()
        denied{ _=try refused.accept(c,monotonic:now,live:true,confirmed:false) }
        denied{ _=try refused.accept(c,monotonic:now,live:true,confirmed:true) }
        denied{ _=try ticket().accept(c,monotonic:now,live:false,confirmed:true) }
        denied{ _=try ticket().accept(c,monotonic:now-1,live:true,confirmed:true) }
        denied{ _=try ticket().accept(c,monotonic:now+90.001,live:true,confirmed:true) }
        denied{ _=try StepsActivationConsent(context:c,monotonic:-1,root:.init()) }
        denied{ _=try StepsActivationConsent(context:c,monotonic:.nan,root:.init()) }
        for changed in try [ctx(origin:"https://other.example"),ctx(owner:"synthetic-other"),ctx(cookie:b+a),ctx(id:b),ctx(gen:a),ctx(v:7),ctx(r:5)] {
            let t=try ticket()
            denied{ _=try t.accept(changed,monotonic:now,live:true,confirmed:true) }
            denied{ _=try t.accept(c,monotonic:now,live:true,confirmed:true) }
        }
        let oldRoot=StepsContextCancellation(), old=try StepsActivationConsent(context:c,monotonic:now,root:oldRoot)
        old.cancel();check(oldRoot.isCancelled)
        denied{ _=try old.accept(c,monotonic:now,live:true,confirmed:true) }
        denied{ _=try StepsActivationConsent(context:c,monotonic:now,root:oldRoot) }
        let liveRoot=StepsContextCancellation(), next=try StepsActivationConsent(context:c,monotonic:now,root:liveRoot)
        old.cancel();check(!liveRoot.isCancelled)
        check(try next.accept(c,monotonic:now,live:true,confirmed:true).ownerId==c.ownerId)
        let sequence=StepsContextCancellation.Sequence(root:liveRoot)
        let hit=StepsContextCancellation()
        check(sequence.arm{hit.cancel()})
        next.cancel();check(hit.isCancelled && liveRoot.isCancelled && !sequence.isActive)
        let external=StepsContextCancellation(), p=try StepsActivationConsent(context:c,monotonic:now,root:external)
        external.cancel();denied{ _=try p.accept(c,monotonic:now,live:true,confirmed:true) }
        print("Synthetic Swift activation consent: \(checks) assertions passed")
    }
}
