import UIKit
import WebKit

// Separate, native-only pilot control. An issued test grant is never promoted.
// Exactly one review owns the consent, cancellation root and OS registration.
// No authority is restored after process death, or from a page message.
@MainActor final class StepsBackgroundConsentUI:NSObject {
    private final class Operation {
        let root=StepsContextCancellation()
        let started=ProcessInfo.processInfo.systemUptime
        var review:StepsGrantVault.BackgroundReview?
        var registration:StepsHealthObserverScheduler.Registration?
        var cookieWatch:CookieWatch?
        weak var store:WKHTTPCookieStore?
    }
    private let resolve:() async throws -> StepsContextPolicy.Context
    private let current:()->Bool
    private let beforeStart:()->Bool
    private let cancelContext:()->Void
    private let web:()->WKWebView?
    private let reader:StepsReader
    private var operation:Operation?
    private var expiry:Task<Void,Never>?
    private var resumeProbe:Task<Void,Never>?
    private weak var dialog:UIAlertController?
    var busy:Bool {operation != nil}
    private var he:Bool {Locale.preferredLanguages.first.map {$0.hasPrefix("he") || $0.hasPrefix("iw")} ?? false}
    private func t(_ en:String,_ hebrew:String)->String {he ? hebrew : en}
    private let button=UIButton(type:.system)
    private let status=UILabel()
    lazy var view:UIStackView = {
        button.setTitle(t("LAB • Background steps","LAB • צעדים ברקע"),for:.normal)
        button.addTarget(self,action:#selector(tap),for:.touchUpInside)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant:44).isActive=true
        status.numberOfLines=0; status.font=UIFont.preferredFont(forTextStyle:.footnote); status.isHidden=true
        let stack=UIStackView(arrangedSubviews:[button,status]); stack.axis = .vertical
        stack.semanticContentAttribute=he ? .forceRightToLeft : .forceLeftToRight
        status.textAlignment=he ? .right : .left
        return stack
    }()
    init(resolve:@escaping () async throws -> StepsContextPolicy.Context,current:@escaping ()->Bool,
         beforeStart:@escaping ()->Bool,cancelContext:@escaping ()->Void,web:@escaping ()->WKWebView?,reader:StepsReader) {
        self.resolve=resolve; self.current=current; self.beforeStart=beforeStart; self.cancelContext=cancelContext; self.web=web; self.reader=reader
        super.init()
        NotificationCenter.default.addObserver(self,selector:#selector(resign(_:)),name:UIApplication.willResignActiveNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(becameActive(_:)),name:UIApplication.didBecomeActiveNotification,object:nil)
    }
    deinit {NotificationCenter.default.removeObserver(self)}
    @objc private func resign(_ note:Notification) {
        // A resume-only probe must not retire committed authority because the
        // user backgrounded again while it awaited an SDK/cookie callback.
        resumeProbe?.cancel(); resumeProbe=nil
        // Consent/issuance must stay foreground. A committed registration may
        // survive ordinary backgrounding, but not scope loss or teardown.
        if operation?.registration == nil {cancel()}
    }
    @objc private func becameActive(_ note:Notification) {
        resumeProbe?.cancel(); resumeProbe=nil
        guard let exact=operation,let registration=exact.registration else {return}
        // Timers are not guaranteed to run during suspension. Recheck the
        // exact local owner on resumption before showing it as active.
        guard current(),remaining(exact)>0 else {cancel();return}
        resumeProbe=Task { @MainActor [weak self,weak exact] in
            guard let self,let exact else {return}
            // The predicate accesses UI-owned state after each suspension.
            // A nested nonisolated function cannot read that state in Swift.
            let live: @MainActor () -> Bool = {
                self.operation === exact && !Task.isCancelled && self.current() && self.remaining(exact)>0 &&
                    UIApplication.shared.isProtectedDataAvailable
            }
            // The user may have changed Health permissions while away.
            // HealthKit hides read denial: no readable aggregate is uncertain,
            // not a zero or a denial verdict. Never persist the probe result.
            var readable=false
            do {
                if live(),await registration.identity.current(),live(),
                   try await registration.reader.hasReadableSteps(),live(),
                   await registration.identity.current(),live() {readable=true}
            } catch {}
            // A cancelled probe, old owner, or another background transition
            // has no authority to retire the current registration.
            guard self.operation === exact,!Task.isCancelled,
                  UIApplication.shared.applicationState == .active else {return}
            guard readable,live() else {self.cancel();return}
            // Reopening after a connection failure is an opportunity to
            // resume the exact staged retry, or refresh a new aggregate.
            // The scheduler still owns the sole wake and dispatch fences.
            StepsHealthObserverScheduler.shared.requestForegroundRefresh(registration)
        }
    }
    private func remaining(_ exact:Operation)->Int64 {
        guard let registration=exact.registration,!exact.root.isCancelled else {return 0}
        let elapsed=ProcessInfo.processInfo.systemUptime-exact.started
        guard (0.0..<3600.0).contains(elapsed) else {return 0}
        return min(Int64((3600.0-elapsed)*1000),registration.vault.executionOwnerRemainingMillis(
            registration.owner,wall:Int64(Date().timeIntervalSince1970*1000),mono:StepsContextHTTP.snapshotMono()))
    }
    private func armCommittedExpiry(_ exact:Operation)->Bool {
        expiry?.cancel(); expiry=nil
        let millis=remaining(exact)
        guard millis>0 else {return false}
        expiry=Task {[weak self,weak exact] in
            do {try await Task.sleep(nanoseconds:UInt64(millis)*1_000_000)} catch {return}
            guard let self,let exact,self.operation === exact else {return}
            self.cancel()
        }
        return true
    }
    private func message(_ text:String) {
        status.text=text; status.isHidden=false
        UIAccessibility.post(notification:.announcement,argument:text)
    }
    private func live(_ exact:Operation)->Bool {
        operation === exact && !exact.root.isCancelled && current() &&
        (0.0...90.0).contains(ProcessInfo.processInfo.systemUptime-exact.started)
    }
    private func detachCookieWatch(_ exact:Operation) {
        if let watch=exact.cookieWatch {exact.store?.remove(watch)}
        exact.cookieWatch=nil; exact.store=nil
    }
    func cancel() {
        guard let exact=operation else {return}
        operation=nil
        exact.root.cancel(); exact.review?.cancel()
        if exact.registration == nil {cancelContext()}
        if let registration=exact.registration {StepsHealthObserverScheduler.shared.cancel(registration)}
        detachCookieWatch(exact)
        resumeProbe?.cancel(); resumeProbe=nil
        expiry?.cancel(); expiry=nil
        let old=dialog; dialog=nil; old?.dismiss(animated:false)
        button.setTitle(t("LAB • Background steps","LAB • צעדים ברקע"),for:.normal)
        message(t("Background step sync stopped locally. Release is not confirmed. Use Stop / verify release.",
                  "סנכרון הצעדים ברקע נעצר במכשיר. ביטול הרשאת השרת טרם אושר. יש לבצע עצירה ואימות ביטול."))
    }
    @objc private func tap() {
        if busy {cancel(); return}
        guard StepsActivationTransport.backgroundEnabled,current(),beforeStart(),let activeWeb=web() else {return}
        guard StepsHealthObserverScheduler.shared.cleanupReady else {
            message(t("HealthKit notification cleanup is not confirmed. Try again after reopening.",
                      "טרם אושר ניקוי התראות HealthKit. יש לנסות שוב לאחר פתיחת האפליקציה.")); return
        }
        let exact=Operation(); operation=exact
        button.setTitle(t("Stop background step sync","עצירת סנכרון ברקע"),for:.normal)
        let store=activeWeb.configuration.websiteDataStore.httpCookieStore
        let watch=CookieWatch(root:exact.root){[weak self,weak exact] in
            guard let self,let exact,self.operation === exact else {return}; self.cancel()
        }
        exact.store=store; exact.cookieWatch=watch; store.add(watch)
        expiry=Task {[weak self,weak exact] in
            do {try await Task.sleep(nanoseconds:90_000_000_000)} catch {return}
            guard let self,let exact,self.operation === exact,exact.registration == nil else {return}; self.cancel()
        }
        message(t("Checking current LAB session…","בודק את סשן ה-LAB הנוכחי…"))
        Task {
            do {
                let context=try await resolve()
                guard live(exact),StepsHealthObserverScheduler.shared.cleanupReady else {throw StepsContextPolicy.Failure.invalid}
                let review=try StepsProtectedGrantStorage.shared.reviewBackground(context,mono:Int64(exact.started*1000))
                exact.review=review
                guard let host=activeWeb.window?.rootViewController,host.presentedViewController == nil else {throw StepsContextPolicy.Failure.invalid}
                let alert=UIAlertController(title:t("Authorize background step sync","אישור סנכרון צעדים ברקע"),
                    message:t("After independent LAB operator approval, allow DoctorCoach to read daily step totals and send them for this signed-in account, including when the app is in the background. No raw samples, health writes, or other health data. Delivery is best effort, limited to this short-lived device grant; it may stop when locked, after app termination or if permission changes. Stop at any time, then verify server release separately. Apple Health permissions are managed separately.",
                              "לאחר אישור בודק LAB בלתי תלוי, לאפשר ל-DoctorCoach לקרוא סך צעדים יומי ולסנכרן אותו עבור החשבון המחובר, גם כשהאפליקציה ברקע. ללא דגימות גולמיות, כתיבה או מידע בריאותי נוסף. הסנכרון מוגבל להרשאת מכשיר קצרת טווח ותלוי במערכת; הוא עשוי להיעצר בנעילה, בסגירת האפליקציה או בשינוי הרשאה. ניתן לעצור בכל עת ולאמת ביטול בשרת בנפרד. הרשאות Apple Health מנוהלות בנפרד."),preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:t("Cancel","ביטול"),style:.cancel){[weak self,weak exact] _ in
                    guard let self,let exact,self.operation === exact else {return}; self.cancel()
                })
                alert.addAction(UIAlertAction(title:t("Allow background sync","אישור סנכרון ברקע"),style:.default){[weak self,weak exact] _ in
                    guard let self,let exact,self.operation === exact else {return}
                    self.dialog=nil; self.confirm(exact,context:context,web:activeWeb)
                })
                dialog=alert; alert.view.semanticContentAttribute=he ? .forceRightToLeft : .forceLeftToRight
                host.present(alert,animated:true)
            } catch {if operation === exact {cancel()}}
        }
    }
    private func confirm(_ exact:Operation,context:StepsContextPolicy.Context,web:WKWebView) {
        Task {
            do {
                guard live(exact),let review=exact.review,StepsHealthObserverScheduler.shared.cleanupReady else {throw StepsContextPolicy.Failure.invalid}
                let handoff=try await StepsActivationTransport().activateBackground(web:web,reader:reader,reviewed:context,
                    review:review,confirmed:true,root:exact.root,currentEpoch:{self.live(exact) && self.web() === web})
                guard live(exact),StepsHealthObserverScheduler.shared.cleanupReady else {throw StepsContextPolicy.Failure.invalid}
                // No UI state or WebView enters the off-main consent check.
                let root=exact.root
                let started=exact.started
                let vault=StepsProtectedGrantStorage.shared,owner=handoff.owner
                guard let registration=StepsHealthObserverScheduler.shared.start(vault:vault,
                    owner:owner,identity:handoff.identity,consentCurrent:{
                        !root.isCancelled && (0.0..<3600.0).contains(ProcessInfo.processInfo.systemUptime-started) &&
                        vault.executionOwnerRemainingMillis(owner,wall:Int64(Date().timeIntervalSince1970*1000),mono:StepsContextHTTP.snapshotMono())>0
                    },
                    onOutcome:{[weak self,weak exact] outcome in
                        guard let self,let exact,self.operation === exact else {return}
                        switch outcome {
                        case .acknowledged: self.message(self.t("Last background snapshot acknowledged.","סנכרון הרקע האחרון אושר."))
                        case .retryPending,.deferred: self.message(self.t("Waiting for another system wake or reopening the app; delivery is not guaranteed.","ממתין להפעלה נוספת ממערכת ההפעלה או לפתיחה מחדש של האפליקציה; הסנכרון אינו מובטח."))
                        case .statusRevoked,.releaseRequired: self.cancel()
                        }
                    }) else {throw StepsContextPolicy.Failure.invalid}
                exact.registration=registration
                // The handoff identity already observes this exact cookie store.
                detachCookieWatch(exact)
                guard armCommittedExpiry(exact) else {throw StepsContextPolicy.Failure.invalid}
                message(t("Background registration requested. No sync is confirmed yet.","התבקשה הפעלה ברקע. טרם אושר סנכרון."))
            } catch {if operation === exact {cancel()}}
        }
    }
    private final class CookieWatch:NSObject,WKHTTPCookieStoreObserver {
        let root:StepsContextCancellation
        let changed:@MainActor ()->Void
        init(root:StepsContextCancellation,changed:@escaping @MainActor ()->Void){self.root=root;self.changed=changed}
        func cookiesDidChange(in cookieStore:WKHTTPCookieStore) {
            root.cancel(); Task{@MainActor in changed()}
        }
    }
}
