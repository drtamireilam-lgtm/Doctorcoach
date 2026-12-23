import Foundation
import WebKit

// Process-local handoff from the actual native activation transaction. The
// exact WebKit cookie store is observed, but no cookie is stored, sent or
// exposed to the page. A local match is not proof of remote session validity.
@MainActor final class StepsExecutionIdentity:NSObject,WKHTTPCookieStoreObserver {
    private let vault:StepsGrantVault
    private let owner:StepsGrantVault.ExecutionOwner
    private let store:WKHTTPCookieStore
    private let origin:String
    private var retirementWatch:StepsContextCancellation.Observation?
    private var closed=false

    init(vault:StepsGrantVault,owner:StepsGrantVault.ExecutionOwner,store:WKHTTPCookieStore,origin:String) throws {
        self.vault=vault; self.owner=owner; self.store=store; self.origin=origin
        super.init()
        guard vault.executionOwnerCurrent(owner) else {throw StepsContextPolicy.Failure.invalid}
        store.add(self)
        retirementWatch=owner.retirement.observe { [weak self] in
            Task { @MainActor in self?.detach() }
        }
        guard retirementWatch != nil,vault.executionOwnerCurrent(owner) else {
            detach(); throw StepsContextPolicy.Failure.invalid
        }
    }

    func belongsTo(vault:StepsGrantVault,owner:StepsGrantVault.ExecutionOwner)->Bool {
        self.vault === vault && self.owner === owner && !closed && vault.executionOwnerCurrent(owner)
    }

    func current() async -> Bool {
        guard belongsTo(vault:vault,owner:owner),!Task.isCancelled else {return false}
        let hash:String?
        do {
            // WebKit's callback is main-actor only. The timeout gate discards
            // a late result; we never wait indefinitely or retain the cookie.
            hash=try await StepsBoundedQuery<String?>.run(milliseconds:5000) { [weak self] completion in
                DispatchQueue.main.async {
                    guard let self,self.belongsTo(vault:self.vault,owner:self.owner) else {
                        completion(.success(nil)); return
                    }
                    self.store.getAllCookies { cookies in
                        guard self.belongsTo(vault:self.vault,owner:self.owner) else {
                            completion(.success(nil)); return
                        }
                        let candidates=cookies.map { StepsContextPolicy.CookieCandidate(name:$0.name,domain:$0.domain,
                            path:$0.path,isSecure:$0.isSecure,isHTTPOnly:$0.isHTTPOnly,expiresDate:$0.expiresDate,value:$0.value) }
                        let digest=(try? StepsContextPolicy.soleCookie(candidates,origin:self.origin,now:Date())).map { StepsClaimCodec.sha256($0) }
                        completion(.success(digest))
                    }
                }
                return {} // WebKit supplies no cancellable getAllCookies handle.
            }
        } catch {
            if Task.isCancelled {return false}
            hash=nil // timeout, absence or uncertainty is not a permission denial
        }
        guard !Task.isCancelled,belongsTo(vault:vault,owner:owner) else {return false}
        return vault.observeExecutionSession(owner,origin:origin,sessionHash:hash)
    }

    func cookiesDidChange(in cookieStore:WKHTTPCookieStore) {
        // WebKit does not identify the changed cookie. Fail closed for any
        // observed change. The per-read/dispatch reread is still necessary.
        guard !closed,cookieStore === store else {return}
        vault.stopExecutionOwner(owner)
        detach()
    }

    private func detach() {
        guard !closed else {return}
        closed=true
        store.remove(self)
        if let watch=retirementWatch {owner.retirement.removeObserver(watch)}
        retirementWatch=nil
    }
}
