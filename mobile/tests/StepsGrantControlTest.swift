import Foundation

@main struct StepsGrantControlTest {
    static let origin="https://isolated.example"
    static let a="11111111-1111-4111-8111-111111111111", b="22222222-2222-4222-8222-222222222222"
    static let hash=String(repeating:"a",count:64), sig=String(repeating:"b",count:128)
    static let now:Int64=123456789
    static var sid:String { a+b }
    static var checks=0
    static func check(_ result:Bool) { precondition(result,"Grant control policy \(checks+1)"); checks += 1 }
    static func denied(_ run:() throws -> Void) throws {
        do { try run() }
        catch StepsContextPolicy.Failure.invalid { check(true); return }
        preconditionFailure("Unexpected acceptance")
    }
    static func main() throws {
        let ticket=try StepsContextPolicy.Ticket(origin:origin,cookie:sid,monotonic:0,live:true)
        let json=try JSONSerialization.data(withJSONObject:[
            "ownerId":"synthetic-owner","platform":"healthkit","connectionId":a,"generation":b,
            "version":2,"revision":0,"consentRevision":"steps-background-v1"] as [String:Any])
        let c=try ticket.accept(cookie:sid,monotonic:1,live:true,data:json)
        func claim(_ pinOrigin:String=origin,_ cookie:String=sid,_ digest:String=hash,_ deadline:Int64=now+30000,_ signature:String=sig) throws -> Data {
            try StepsGrantControl.claimBody(origin:pinOrigin,cookie:cookie,context:c,tokenHash:digest,deadline:deadline,signature:signature,now:now)
        }
        let packet=try claim()
        let expected=Data("""
        {"connectionId":"\(a)","generation":"\(b)","version":2,"platform":"healthkit","tokenHash":"\(hash)","deadline":\(now+30000),"signature":"\(sig)","consent":true,"consentRevision":"steps-background-v1"}
        """.utf8)
        check(packet == expected)
        let raw=String(decoding:packet,as:UTF8.self)
        check(!raw.contains(sid) && !raw.contains("synthetic-owner") && !raw.contains("dcsteps_"))
        try denied { _ = try claim("https://other.example") }
        try denied { _ = try claim(origin,b+a) }
        try denied { _ = try claim(origin,sid+"; other=secret") }
        try denied { _ = try claim(origin,sid,"dcsteps_"+hash) }
        try denied { _ = try claim(origin,sid,hash,now) }
        try denied { _ = try claim(origin,sid,hash,now+60001) }
        try denied { _ = try claim(origin,sid,hash,now+30000,String(repeating:"0",count:126)) }
        let receipt=try StepsGrantControl.receipt(Data(#"{"expiresAt":\#(now+1000),"version":3}"#.utf8),signedVersion:2,now:now)
        check(receipt.expiresAt==now+1000 && receipt.version==3)
        for bad in [
            #"{"expiresAt":\#(now),"version":3}"#,
            #"{"expiresAt":\#(now+3600001),"version":3}"#,
            #"{"expiresAt":\#(now+1000),"version":2}"#,
            #"{"expiresAt":\#(now+1000),"version":4}"#,
            #"{"expiresAt":\#(now+1000),"version":3,"version":3}"#,
            #"{"expiresAt":\#(now+1000),"version":3,"token":"secret"}"#,
            #"{"expiresAt":\#(now+1000),"version":3.0}"#,
            #"{"expiresAt":\#(now+1000),"version":true}"#,
            #"{"expiresAt":\#(now+1000),"version":3}"#+"\u{0}",
            #"{"expiresAt":\#(now+1000),"version":3}{}"#,
            #"{"expiresAt":99999999999999999999,"version":3}"#
        ] { try denied { _ = try StepsGrantControl.receipt(Data(bad.utf8),signedVersion:2,now:now) } }
        check(try StepsGrantControl.releaseAuthorization("dcsteps_"+hash) == "Bearer dcsteps_"+hash)
        for bad in [hash,"dcsteps_"+hash+"\n","Bearer dcsteps_"+hash,"dcsteps_"+String(repeating:"A",count:64)] {
            try denied { _ = try StepsGrantControl.releaseAuthorization(bad) }
        }
        try StepsGrantControl.acceptRelease(Data(#"{"revoked":true}"#.utf8)); check(true)
        for bad in [#"{"revoked":false}"#,#"{"revoked":true,"revoked":true}"#,#"{"revoked":true,"token":"secret"}"#,#"{"revoked":true}{}"#] {
            try denied { try StepsGrantControl.acceptRelease(Data(bad.utf8)) }
        }
        print("Synthetic Swift native grant control: \(checks) assertions passed")
    }
}
