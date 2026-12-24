import Foundation

@main struct StepsContextPolicyTest {
    static let origin="https://isolated.example"
    static let a="11111111-1111-1111-1111-111111111111", b="22222222-2222-2222-2222-222222222222"
    static let now: TimeInterval=123456
    static var sid: String { a+b }
    static var checks=0
    static func check(_ result: Bool) { precondition(result, "Context policy \(checks+1)"); checks += 1 }
    static func denied(_ run: () throws -> Void) {
        var failed=false
        do { try run() } catch { failed=true }
        check(failed)
    }
    static func ticket() throws -> StepsContextPolicy.Ticket {
        try .init(origin: origin, cookie: sid, monotonic: now, live: true)
    }
    static var valid: [String:Any] {
        ["ownerId":"synthetic-owner","platform":"healthkit","connectionId":a,"generation":b,
         "version":2,"revision":0,"consentRevision":"steps-background-v1"]
    }
    static func json(_ body: [String:Any]) throws -> Data { try JSONSerialization.data(withJSONObject: body) }
    static func cookie(domain: String="isolated.example", path: String="/", secure: Bool=true, httpOnly: Bool=true, expiry: Date?=nil, value: String=StepsContextPolicyTest.sid) -> StepsContextPolicy.CookieCandidate {
        .init(name:StepsContextPolicy.cookie,domain:domain,path:path,isSecure:secure,isHTTPOnly:httpOnly,expiresDate:expiry,value:value)
    }
    static func main() throws {
        let lab="https://doctorcoach-steps-lab.dr-tamireilam.workers.dev"
        check(StepsContextPolicy.dedicatedLabOrigin(lab))
        let deniedOrigins: [String?] = [nil,"","https://configure-before-build.invalid",
            "https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev",
            "https://doctorcoach-standalone-staging.dr-tamireilam.workers.dev",
            "https://pilot.drtamireilam.com",lab+"/",lab+":443",lab+":8443",
            lab+"?q=1",lab+"#fragment",lab+".evil.test",lab+".",
            lab.replacingOccurrences(of:"https",with:"http"),lab.replacingOccurrences(of:"doctorcoach",with:"DOCTORCOACH"),
            lab.replacingOccurrences(of:"https://",with:"https://someone@")," "+lab,lab+" "]
        for bad in deniedOrigins {
            check(!StepsContextPolicy.dedicatedLabOrigin(bad))
        }
        check(StepsContextPolicy.dedicatedLabInstallation("com.doctorcoach.mobile.stepslab"))
        let deniedBundles: [String?] = [nil, "", "com.doctorcoach.mobile",
            "com.doctorcoach.mobile.stepspermissionlab", "com.doctorcoach.mobile.stepslab.debug",
            "COM.DOCTORCOACH.MOBILE.STEPSLAB", "com.doctorcoach.mobile.stepslab ", "com.doctorcoach.mobile.stepslab.evil"]
        for bad in deniedBundles { check(!StepsContextPolicy.dedicatedLabInstallation(bad)) }
        check(StepsContextPolicy.trusted(origin, URL(string:origin+"/activity")))
        check(StepsContextPolicy.trusted(origin, URL(string:origin+":443/activity")))
        check(StepsContextPolicy.trusted(origin+":8443", URL(string:origin+":8443/activity")))
        for bad in ["http://isolated.example","https://isolated.example:8443","https://isolated.example.evil.test",
                    "https://isolated.example@evil.test","https://someone@isolated.example","file:///tmp/file"] {
            check(!StepsContextPolicy.trusted(origin,URL(string:bad)))
        }
        check(!StepsContextPolicy.trusted(origin,nil))
        check(!StepsContextPolicy.trusted(origin+"/path",URL(string:origin)))
        let date=Date(timeIntervalSince1970:1700000000)
        let good=cookie()
        check(try StepsContextPolicy.soleCookie([good,cookie(domain:"other.example")],origin:origin,now:date)==sid)
        for bad in [[],[good,good],[cookie(domain:".example")],[cookie(path:"/api")],[cookie(secure:false)],
                    [cookie(httpOnly:false)],[cookie(expiry:date.addingTimeInterval(-1))],[cookie(value:"bad")]] as [[StepsContextPolicy.CookieCandidate]] {
            denied { _ = try StepsContextPolicy.soleCookie(bad,origin:origin,now:date) }
        }
        denied { _ = try StepsContextPolicy.Ticket(origin:origin,cookie:sid,monotonic:now,live:false) }
        denied { _ = try StepsContextPolicy.Ticket(origin:origin,cookie:"bad",monotonic:now,live:true) }
        denied { _ = try StepsContextPolicy.Ticket(origin:origin,cookie:sid,monotonic:-1,live:true) }
        let first=try ticket(), data=try json(valid)
        let context=try first.accept(cookie:sid,monotonic:now+1,live:true,data:data)
        check(context.version==2 && context.revision==0 && context.ownerId=="synthetic-owner")
        check(context.sessionHash==StepsClaimCodec.sha256(sid))
        check(!context.description.contains(context.sessionHash) && !context.description.contains("synthetic-owner"))
        denied { _ = try first.accept(cookie:sid,monotonic:now+2,live:true,data:data) }
        let lost=try ticket()
        denied { _ = try lost.accept(cookie:b+a,monotonic:now+1,live:true,data:data) }
        denied { _ = try lost.accept(cookie:sid,monotonic:now+1,live:true,data:data) }
        denied { _ = try ticket().accept(cookie:sid,monotonic:now+1,live:false,data:data) }
        denied { _ = try ticket().accept(cookie:sid,monotonic:now-1,live:true,data:data) }
        denied { _ = try ticket().accept(cookie:sid,monotonic:now+20.1,live:true,data:data) }
        check(try ticket().accept(cookie:sid,monotonic:now+20,live:true,data:data).version==2)
        let cases: [(String,Any)] = [
            ("ownerId",""),("ownerId","  "),("ownerId","bad\nowner"),("ownerId",String(repeating:"a",count:256)),
            ("platform","health_connect"),("connectionId","bad"),("generation","bad"),
            ("version",0),("version",2147483647),("version",true),("version",2.5),("version","2"),
            ("revision",-1),("revision",2147483647),("revision",false),("consentRevision","wrong"),
            ("token","must-not-appear"),("sessionHash","must-not-appear")
        ]
        for (key,value) in cases {
            var malformed=valid; malformed[key]=value
            denied { _ = try ticket().accept(cookie:sid,monotonic:now,live:true,data:json(malformed)) }
        }
        var missing=valid; missing.removeValue(forKey:"version")
        denied { _ = try ticket().accept(cookie:sid,monotonic:now,live:true,data:json(missing)) }
        denied { _ = try ticket().accept(cookie:sid,monotonic:now,live:true,data:Data(repeating:0,count:2049)) }
        print("Synthetic Swift context policy: \(checks) assertions passed")
    }
}
