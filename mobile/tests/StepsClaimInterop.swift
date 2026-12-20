import Foundation
import CryptoKit

@main struct StepsClaimInterop {
    static func rejects(_ block: () throws -> Void) {
        do { try block() } catch { return }
        fatalError("Malformed proof was accepted")
    }
    static func main() throws {
        let origin = "https://synthetic.example.test:8443"
        let connection = "11111111-1111-4111-8111-111111111111"
        let generation = "22222222-2222-4222-8222-222222222222"
        let now: Int64 = 1800000000000
        let deadline = now+30000
        let session = StepsClaimCodec.sha256("synthetic-session")
        let hash = StepsClaimCodec.sha256("dcsteps_"+String(repeating:"a",count:64))
        func bytes(_ o: String, _ c: String, _ d: Int64) throws -> Data {
            try StepsClaimCodec.bytes(origin:o,sessionHash:session,connection:c,generation:generation,version:17,tokenHash:hash,deadline:d,now:now)
        }
        let canonical = try bytes(origin,connection,deadline)
        rejects { _ = try bytes(origin+"/",connection,deadline) }
        rejects { _ = try bytes(origin,"not-a-server-uuid",deadline) }
        rejects { _ = try bytes(origin,connection,now) }
        rejects { _ = try bytes(origin,connection,now+60001) }
        rejects { _ = try StepsClaimCodec.p1363(Data([0x30, 0x00])) }
        // Synthetic software key only. This is not Secure Enclave or device acceptance.
        let key = P256.Signing.PrivateKey()
        let signature = StepsClaimCodec.hex(try StepsClaimCodec.p1363(key.signature(for:canonical).derRepresentation))
        let pub = key.publicKey.x963Representation
        func b64(_ bytes: Data) -> String {
            bytes.base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")
        }
        let result: [String: Any] = ["platform":StepsClaimCodec.platform,"origin":origin,"sessionHash":session,"tokenHash":hash,
            "connectionId":connection,"generation":generation,"version":17,"deadline":deadline,"now":now,"signature":signature,
            "bytes":canonical.base64EncodedString(),"x":b64(pub.subdata(in:1..<33)),"y":b64(pub.subdata(in:33..<65))]
        print(String(data:try JSONSerialization.data(withJSONObject:result),encoding:.utf8)!)
    }
}
