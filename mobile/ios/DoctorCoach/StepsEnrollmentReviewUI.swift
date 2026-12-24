import UIKit

// Native-only, opt-in LAB consent and local key preparation, NOT enrollment.
// The page cannot invoke this review or access its result.
@MainActor final class StepsEnrollmentReviewUI: NSObject {
    private let origin: String
    private let resolve: () async throws -> StepsContextPolicy.Context
    private let current: () -> Bool
    private let presenter: () -> UIViewController?
    private let cancelContext: () -> Void
    private let beforeStart: () -> Bool
    private var operation: StepsContextCancellation?
    private var review: StepsEnrollmentReview?
    private weak var dialog: UIAlertController?
    private var expiry: Task<Void,Never>?
    private let keyQueue = DispatchQueue(label:"doctorcoach.steps.review.local-key",qos:.userInitiated)
    static var enabled: Bool {
        Bundle.main.object(forInfoDictionaryKey:"DoctorCoachStepsEnrollmentReview") as? String == "YES" &&
        StepsContextPolicy.dedicatedLabOrigin(Bundle.main.object(forInfoDictionaryKey:"DoctorCoachOrigin") as? String) &&
        StepsContextPolicy.dedicatedLabInstallation(Bundle.main.bundleIdentifier)
    }
    init(origin:String, resolve:@escaping () async throws -> StepsContextPolicy.Context,
         current:@escaping () -> Bool, presenter:@escaping () -> UIViewController?, cancelContext:@escaping () -> Void,beforeStart:@escaping () -> Bool) {
        self.origin=origin; self.resolve=resolve; self.current=current; self.presenter=presenter; self.cancelContext=cancelContext; self.beforeStart=beforeStart
        super.init()
        NotificationCenter.default.addObserver(self,selector:#selector(resignActive(_:)),name:UIApplication.willResignActiveNotification,object:nil)
    }
    deinit { NotificationCenter.default.removeObserver(self) }
    private var hebrew: Bool {
        Locale.preferredLanguages.first.map { $0.hasPrefix("he") || $0.hasPrefix("iw") } ?? false
    }
    private func t(_ english:String,_ hebrewText:String) -> String { hebrew ? hebrewText : english }
    var buttonTitle: String { t("LAB • Prepare step sync","LAB • הכנת סנכרון צעדים") }
    @objc private func resignActive(_ notification: Notification) { cancel() }
    func cancel() {
        expiry?.cancel(); expiry=nil
        operation?.cancel(); operation=nil
        review?.cancel(); review=nil
        cancelContext()
        let old=dialog; dialog=nil
        old?.dismiss(animated:false)
    }
    private func active(_ op:StepsContextCancellation,_ started:TimeInterval) -> Bool {
        let age=ProcessInfo.processInfo.systemUptime-started
        return operation === op && !op.isCancelled && current() && (0.0...120.0).contains(age)
    }
    private func present(_ alert:UIAlertController) -> Bool {
        guard let host=presenter(),host.viewIfLoaded?.window != nil,host.presentedViewController == nil else { return false }
        dialog=alert
        alert.view.semanticContentAttribute = hebrew ? .forceRightToLeft : .forceLeftToRight
        host.present(alert,animated:true)
        return true
    }
    @objc func start() {
        guard Self.enabled,current(),beforeStart() else { return }
        cancel()
        let op=StepsContextCancellation(); operation=op
        let started=ProcessInfo.processInfo.systemUptime
        expiry=Task { [weak self] in
            do { try await Task.sleep(nanoseconds:120_000_000_000) } catch { return }
            guard let self,self.operation === op else { return }
            self.cancel()
        }
        Task {
            do {
                guard active(op,started) else { return }
                let first=try await resolve()
                guard active(op,started) else { if operation === op { cancel() }; return }
                let pending=try StepsEnrollmentReview(context:first,monotonic:started,live:true)
                review=pending
                let alert=UIAlertController(title:t("Prepare background steps (LAB)","הכנת צעדים ברקע (LAB)"),
                    message:t("If later activated after independent review, DoctorCoach may read only daily step totals from Apple Health (iPhone and Apple Watch) and send them to your signed-in account, including best-effort background updates for a limited session. No health writes, heart rate or raw samples. You can disconnect or revoke access in system settings. This action only prepares a protected device key and displays its public handoff for an approved LAB operator; it will not activate, send steps, or change permissions. A separate confirmation is required to activate.",
                              "אם יופעל בהמשך לאחר בדיקה נפרדת, DoctorCoach יוכל לקרוא רק סיכומי צעדים יומיים מ-Apple Health (אייפון ושעון Apple) ולסנכרן לחשבון המחובר, גם ברקע בהתאם למגבלות המערכת ולמשך סשן מוגבל. ללא כתיבה למאגר הבריאות, דופק או דגימות גולמיות. ניתן לנתק או לבטל הרשאה בהגדרות. פעולה זו מכינה מפתח מוגן במכשיר ומציגה פרטי מסירה ציבוריים שלו לבודק LAB מאושר בלבד, ואינה מפעילה סנכרון, שולחת צעדים או משנה הרשאות. להפעלה יידרש אישור נוסף."),
                    preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:t("Cancel","ביטול"),style:.cancel) { [weak self] _ in
                    guard let self,self.operation === op else { return }; self.cancel()
                })
                alert.addAction(UIAlertAction(title:t("Agree — prepare key","מסכים/ה — הכנת מפתח"),style:.default) { [weak self] _ in
                    guard let self else { return }
                    guard self.active(op,started) else { if self.operation === op { self.cancel() }; return }
                    self.dialog=nil
                    self.confirm(op,pending,started)
                })
                if !present(alert) { cancel() }
            } catch { fail(op,started) }
        }
    }
    private func confirm(_ op:StepsContextCancellation,_ pending:StepsEnrollmentReview,_ started:TimeInterval) {
        Task {
            do {
                guard active(op,started) else { return }
                // Always re-resolve live session and exact source after the native positive button.
                let fresh=try await resolve()
                let accepted=try pending.accept(fresh,monotonic:ProcessInfo.processInfo.systemUptime,
                                                live:active(op,started),confirmed:true)
                let pin=try await prepareKey(op:op,owner:accepted.ownerId,started:started)
                guard active(op,started) else { if operation === op { cancel() }; return }
                let latest=try await resolve()
                guard active(op,started) else { if operation === op { cancel() }; return }
                guard StepsEnrollmentReview.matches(accepted,latest) else { fail(op,started); return }
                let pinFingerprint=try StepsEnrollmentReview.fingerprint(x:pin.x,y:pin.y)
                let packet=try StepsEnrollmentReview.handoff(origin:origin,context:latest,x:pin.x,y:pin.y)
                showResult(op,title:t("Device key prepared","מפתח המכשיר הוכן"),
                    message:t("Show only to an approved LAB operator while this screen is open. Compare this fingerprint independently; the code is not activation or proof of consent.","יש להציג רק לבודק LAB מאושר בזמן שהמסך פתוח. יש להשוות את טביעת האצבע באופן בלתי תלוי. הקוד אינו הפעלה או הוכחת הסכמה.") + "\n\n\u{2066}" + pinFingerprint + "\u{2069}" +
                    "\n\n" + t("Public key handoff","מסירת מפתח ציבורי") + "\n\u{2066}" + packet + "\u{2069}")
            } catch { fail(op,started) }
        }
    }
    private func prepareKey(op:StepsContextCancellation,owner:String,started:TimeInterval) async throws -> (x:String,y:String) {
        let pinOrigin=origin
        // Security framework operations run on a dedicated queue, not WebKit/UI.
        return try await withCheckedThrowingContinuation { continuation in
            keyQueue.async {
                do {
                    guard !op.isCancelled, (0.0...120.0).contains(ProcessInfo.processInfo.systemUptime-started) else { throw StepsContextPolicy.Failure.invalid }
                    let key=try StepsEnrollmentKey(pinnedOrigin:pinOrigin,verifiedOwner:owner)
                    let pin: [String:String]
                    if let existing=try? key.publicPin() { pin=existing }
                    else {
                        guard !op.isCancelled, (0.0...120.0).contains(ProcessInfo.processInfo.systemUptime-started) else { throw StepsContextPolicy.Failure.invalid }
                        pin=try key.create(confirmed:true)
                    }
                    guard !op.isCancelled, (0.0...120.0).contains(ProcessInfo.processInfo.systemUptime-started),let x=pin["x"],let y=pin["y"] else { throw StepsContextPolicy.Failure.invalid }
                    continuation.resume(returning:(x:x,y:y))
                } catch { continuation.resume(throwing:StepsContextPolicy.Failure.invalid) }
            }
        }
    }
    private func fail(_ op:StepsContextCancellation,_ started:TimeInterval) {
        guard active(op,started) else { if operation === op { cancel() }; return }
        showResult(op,title:t("Preparation stopped","ההכנה הופסקה"),
            message:t("Review could not be completed. Check your signed-in account, connected steps source and device security, then try again. Background sync was not activated.",
                      "לא ניתן להשלים את הבדיקה. יש לבדוק את החשבון המחובר, מקור הצעדים והגדרות אבטחת המכשיר ולנסות שוב. הסנכרון ברקע לא הופעל."))
    }
    private func showResult(_ op:StepsContextCancellation,title:String,message:String) {
        guard operation === op else { return }
        review?.cancel(); review=nil
        let alert=UIAlertController(title:title,message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:t("Close","סגור"),style:.cancel) { [weak self] _ in
            guard let self,self.operation === op else { return }; self.cancel()
        })
        if !present(alert) { cancel() }
    }
}
