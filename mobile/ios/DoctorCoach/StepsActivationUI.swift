import UIKit
import WebKit

// Separate native-only confirmation, after independent LAB operator review.
// Owns the exact cancellation root even after issuance. No scheduler/uploads.
@MainActor final class StepsActivationUI:NSObject {
    private let resolve: () async throws -> StepsContextPolicy.Context
    private let current: () -> Bool
    private let cancelContext: () -> Void
    private let beforeStart: () -> Bool
    private let presenter: () -> UIViewController?
    private let web: () -> WKWebView?
    private let activate: (StepsContextPolicy.Context,StepsContextCancellation,() -> Bool) async throws -> Void
    private var operation: StepsContextCancellation?
    private var pending: StepsActivationConsent?
    private weak var dialog:UIAlertController?
    private var expiry:Task<Void,Never>?
    private var cookieWatch:CookieWatch?
    private weak var cookieStore:WKHTTPCookieStore?
    var busy:Bool { operation != nil }
    private var hebrew:Bool { Locale.preferredLanguages.first.map {$0.hasPrefix("he") || $0.hasPrefix("iw")} ?? false }
    private func t(_ en:String,_ he:String)->String { hebrew ? he : en }
    private let button=UIButton(type:.system)
    private let status=UILabel()
    lazy var view:UIStackView = {
        button.setTitle(t("LAB • Authorize step sync test","LAB • אישור בדיקת סנכרון צעדים"),for:.normal)
        button.addTarget(self,action:#selector(start),for:.touchUpInside)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant:44).isActive=true
        status.numberOfLines=0; status.font=UIFont.preferredFont(forTextStyle:.footnote)
        status.textAlignment=hebrew ? .right : .left; status.isHidden=true
        let stack=UIStackView(arrangedSubviews:[button,status]); stack.axis = .vertical
        stack.semanticContentAttribute=hebrew ? .forceRightToLeft : .forceLeftToRight
        return stack
    }()
    init(resolve:@escaping () async throws -> StepsContextPolicy.Context,current:@escaping () -> Bool,
         cancelContext:@escaping () -> Void,beforeStart:@escaping () -> Bool,presenter:@escaping () -> UIViewController?,
         web:@escaping () -> WKWebView?,
         activate:@escaping (StepsContextPolicy.Context,StepsContextCancellation,() -> Bool) async throws -> Void) {
        self.resolve=resolve; self.current=current; self.cancelContext=cancelContext; self.beforeStart=beforeStart
        self.presenter=presenter; self.web=web; self.activate=activate
        super.init()
        NotificationCenter.default.addObserver(self,selector:#selector(resignActive(_:)),name:UIApplication.willResignActiveNotification,object:nil)
    }
    deinit { NotificationCenter.default.removeObserver(self) }
    private func result(_ message:String) {
        status.text=message; status.isHidden=false
        UIAccessibility.post(notification:.announcement,argument:message)
    }
    @objc private func resignActive(_ notification:Notification){cancel()}
    private func live(_ root:StepsContextCancellation,_ started:TimeInterval)->Bool {
        operation === root && !root.isCancelled && current() &&
        (0.0...90.0).contains(ProcessInfo.processInfo.systemUptime-started)
    }
    func cancel(forRecovery:Bool=false) {
        guard let root=operation else { return }
        operation=nil; root.cancel(); pending?.cancel(); pending=nil
        expiry?.cancel(); expiry=nil
        if let watch=cookieWatch { cookieStore?.remove(watch) }
        cookieWatch=nil; cookieStore=nil
        cancelContext()
        let old=dialog; dialog=nil; old?.dismiss(animated:false)
        button.isEnabled=true
        result(forRecovery ? t("Activation stopped. See the separate release result below.",
                               "הפעלת הבדיקה הופסקה. יש לעיין בתוצאת הביטול הנפרדת להלן.")
                           : t("Activation stopped. Release is not confirmed; use Stop / verify release before trying again.",
                               "הפעלת הבדיקה הופסקה. ביטול ההרשאה טרם אושר; יש להשתמש בעצירה ואימות ביטול לפני ניסיון נוסף."))
    }
    @objc private func start() {
        guard StepsActivationTransport.enabled,!busy,current(),beforeStart(),let activeWeb=web() else { return }
        let root=StepsContextCancellation(); operation=root; button.isEnabled=false
        let started=ProcessInfo.processInfo.systemUptime
        // Observe the entire review, activation AND post-issue foreground
        // lifetime. Any store change invalidates the exact root conservatively.
        let store=activeWeb.configuration.websiteDataStore.httpCookieStore
        let watch=CookieWatch(root:root,onChange:{[weak self] in
            guard let self,self.operation === root else { return }; self.cancel()
        })
        cookieStore=store; cookieWatch=watch; store.add(watch)
        result(t("Checking current LAB session…","בודק את סשן ה-LAB הנוכחי…"))
        expiry=Task { [weak self] in
            do { try await Task.sleep(nanoseconds:90_000_000_000) } catch { return }
            guard let self,self.operation === root else { return }; self.cancel()
        }
        Task {
            do {
                let first=try await resolve()
                guard live(root,started) else { if operation === root {cancel()}; return }
                let consent=try StepsActivationConsent(context:first,monotonic:started,root:root)
                pending=consent
                guard let host=presenter(),host.viewIfLoaded?.window != nil,host.presentedViewController == nil else { cancel(); return }
                let alert=UIAlertController(title:t("Authorize a step-sync test","אישור בדיקת סנכרון צעדים"),
                    message:t("Continue only after an independent LAB operator has reviewed this device and account. Authorize a short-lived, steps-only grant for the current account. DoctorCoach will check existing Apple Health step access and request a protected device signature. No health writes, raw samples or heart rate. No background delivery is enabled by this test, and the test does not upload steps. Existing foreground sync is unchanged. Use Stop / verify release to request and confirm release of this device grant; OS permission is managed separately.",
                              "יש להמשיך רק לאחר שבודק LAB בלתי תלוי בדק מכשיר וחשבון אלה. הפעולה מאשרת הרשאה מוגבלת בזמן לצעדים בלבד בחשבון הנוכחי. תיבדק הרשאת הצעדים הקיימת ב-Apple Health ותתבקש חתימה מוגנת של המכשיר. ללא כתיבה, דגימות גולמיות או דופק. בדיקה זו אינה מעלה צעדים או מפעילה סנכרון ברקע. הסנכרון הקיים בעת פתיחת האפליקציה אינו משתנה. יש להשתמש בעצירה ואימות ביטול כדי לבקש ולאמת את ביטול הרשאת המכשיר; הרשאת מערכת ההפעלה מנוהלת בנפרד."),preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:t("Cancel","ביטול"),style:.cancel){[weak self] _ in
                    guard let self,self.operation === root else {return}; self.cancel()
                })
                alert.addAction(UIAlertAction(title:t("Authorize test","אישור הבדיקה"),style:.default){[weak self] _ in
                    guard let self else {return}
                    guard self.live(root,started) else {if self.operation === root {self.cancel()};return}
                    self.dialog=nil; self.confirm(root,consent,started)
                })
                dialog=alert; alert.view.semanticContentAttribute=hebrew ? .forceRightToLeft : .forceLeftToRight
                host.present(alert,animated:true)
            } catch { if operation === root { cancel() } }
        }
    }
    private func confirm(_ root:StepsContextCancellation,_ consent:StepsActivationConsent,_ started:TimeInterval) {
        Task {
            do {
                guard live(root,started) else { throw StepsContextPolicy.Failure.invalid }
                let fresh=try await resolve()
                let approved=try consent.accept(fresh,monotonic:ProcessInfo.processInfo.systemUptime,live:live(root,started),confirmed:true)
                try await activate(approved,root){ self.live(root,started) }
                guard live(root,started) else { throw StepsContextPolicy.Failure.invalid }
                pending=nil; expiry?.cancel(); expiry=nil
                result(t("LAB grant issued for this device. No background delivery is enabled. Use Stop / verify release before another test.",
                         "הונפקה הרשאת LAB למכשיר זה. סנכרון ברקע אינו מופעל. לפני בדיקה נוספת יש לבצע עצירה ואימות ביטול."))
            } catch { if operation === root { cancel() } }
        }
    }
    private final class CookieWatch:NSObject,WKHTTPCookieStoreObserver {
        let root:StepsContextCancellation
        let onChange:@MainActor () -> Void
        init(root:StepsContextCancellation,onChange:@escaping @MainActor () -> Void){self.root=root;self.onChange=onChange}
        func cookiesDidChange(in cookieStore:WKHTTPCookieStore){
            root.cancel()
            Task { @MainActor in self.onChange() }
        }
    }
}
