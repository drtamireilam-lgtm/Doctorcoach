import Foundation

@main struct StepsEnrollmentReviewTest {
    static let origin="https://isolated.example"
    static let a="11111111-1111-1111-1111-111111111111", b="22222222-2222-2222-2222-222222222222"
    static let now: TimeInterval=10000
    static var checks=0
    static func check(_ condition: Bool) { precondition(condition,"Review check \(checks+1)"); checks += 1 }
    static func denied(_ run: () throws -> Void) {
        var failed=false; do { try run() } catch { failed=true }; check(failed)
    }
    static func context(owner:String="synthetic-owner",cookie:String=StepsEnrollmentReviewTest.a+StepsEnrollmentReviewTest.b,connection:String=StepsEnrollmentReviewTest.a,generation:String=StepsEnrollmentReviewTest.b,version:Int=6,revision:Int=4) throws -> StepsContextPolicy.Context {
        let ticket=try StepsContextPolicy.Ticket(origin:origin,cookie:cookie,monotonic:now,live:true)
        let data=try JSONSerialization.data(withJSONObject:["ownerId":owner,"platform":"healthkit","connectionId":connection,
            "generation":generation,"version":version,"revision":revision,"consentRevision":"steps-background-v1"])
        return try ticket.accept(cookie:cookie,monotonic:now,live:true,data:data)
    }
    static func ticket() throws -> StepsEnrollmentReview { try .init(context:context(),monotonic:now,live:true) }
    static func main() throws {
        let initial=try context(), approved=try ticket()
        check(try approved.accept(initial,monotonic:now+0.1,live:true,confirmed:true).ownerId=="synthetic-owner")
        denied { _=try approved.accept(initial,monotonic:now+1,live:true,confirmed:true) }
        let declined=try ticket()
        denied { _=try declined.accept(initial,monotonic:now+1,live:true,confirmed:false) }
        denied { _=try declined.accept(initial,monotonic:now+2,live:true,confirmed:true) }
        denied { _=try StepsEnrollmentReview(context:initial,monotonic:now,live:false) }
        denied { _=try StepsEnrollmentReview(context:initial,monotonic:-1,live:true) }
        denied { _=try ticket().accept(initial,monotonic:now+1,live:false,confirmed:true) }
        denied { _=try ticket().accept(initial,monotonic:now-1,live:true,confirmed:true) }
        denied { _=try ticket().accept(initial,monotonic:now+120.001,live:true,confirmed:true) }
        check(try ticket().accept(initial,monotonic:now+120,live:true,confirmed:true).ownerId=="synthetic-owner")
        for changed in try [context(owner:"synthetic-other"),context(cookie:b+a),context(connection:b),context(generation:a),context(version:7),context(revision:5)] {
            check(!StepsEnrollmentReview.matches(initial,changed))
            let t=try ticket()
            denied { _=try t.accept(changed,monotonic:now+1,live:true,confirmed:true) }
            denied { _=try t.accept(initial,monotonic:now+2,live:true,confirmed:true) }
        }
        check(StepsEnrollmentReview.matches(initial,try context()))
        let cancelled=try ticket(); cancelled.cancel(); cancelled.cancel()
        denied { _=try cancelled.accept(initial,monotonic:now,live:true,confirmed:true) }
        let x=String(repeating:"A",count:43),y=String(repeating:"B",count:42)+"A"
        let fingerprint=try StepsEnrollmentReview.fingerprint(x:x,y:y)
        check(fingerprint=="8e076efa835301d5436f3f62aefdf7e9c9c3475c1e23214f10f0458bdff9a1e1")
        let reversed=try StepsEnrollmentReview.fingerprint(x:y,y:x)
        check(fingerprint.count==64 && fingerprint != reversed)
        denied { _=try StepsEnrollmentReview.fingerprint(x:x+"=",y:y) }
        denied { _=try StepsEnrollmentReview.fingerprint(x:x,y:"?"+String(y.dropFirst())) }
        denied { _=try StepsEnrollmentReview.fingerprint(x:x,y:String(repeating:"B",count:43)) }
        // Same public P-256 generator vector, platform-specific binding.
        let gx="axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY",gy="T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
        let packet=try StepsEnrollmentReview.handoff(origin:origin,context:initial,x:gx,y:gy)
        check(packet=="DCSTEPS-PIN-1\n"+gx+"\n"+gy+"\n83c62d9af3f17b7ea5ee20b2cf336fface4d81ac8ad335b291724137110e9fe6")
        check(!packet.contains("synthetic-owner") && !packet.contains(a) && !packet.contains(b) && !packet.contains(initial.sessionHash))
        check(packet != (try StepsEnrollmentReview.handoff(origin:"https://other.example",context:initial,x:gx,y:gy)))
        for changed in try [context(owner:"synthetic-other"),context(cookie:b+a),context(connection:b),context(generation:a),context(version:7),context(revision:5)] {
            check(packet != (try StepsEnrollmentReview.handoff(origin:origin,context:changed,x:gx,y:gy)))
        }
        denied { _=try StepsEnrollmentReview.handoff(origin:"http://isolated.example",context:initial,x:gx,y:gy) }
        denied { _=try StepsEnrollmentReview.handoff(origin:origin,context:initial,x:gx+"=",y:gy) }
        print("Synthetic Swift native enrollment review: \(checks) assertions passed")
    }
}
