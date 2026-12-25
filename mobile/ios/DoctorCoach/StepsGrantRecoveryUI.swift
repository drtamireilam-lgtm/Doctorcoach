import UIKit

// Explicit release-only native control in the isolated LAB review build.
// Works even when no authenticated web page is bound. No health read,
// OS permission change, activation, credentials displayed or auto retry.
@MainActor final class StepsGrantRecoveryUI: NSObject {
    private let origin: String
    private let beforeStart: () -> Void
    private var operation: StepsContextCancellation?
    var busy:Bool { operation != nil }
    private let button = UIButton(type:.system)
    private let status = UILabel()
    private var hebrew: Bool {
        Locale.preferredLanguages.first.map { $0.hasPrefix("he") || $0.hasPrefix("iw") } ?? false
    }
    private func t(_ en:String,_ he:String) -> String { hebrew ? he : en }
    lazy var view: UIStackView = {
        button.setTitle(t("LAB • Stop / verify step sync release","LAB • עצירה ואימות ביטול הרשאת צעדים"),for:.normal)
        button.addTarget(self,action:#selector(start),for:.touchUpInside)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant:44).isActive=true
        status.numberOfLines=0
        status.font=UIFont.preferredFont(forTextStyle:.footnote)
        status.textAlignment=hebrew ? .right : .left
        status.isHidden=true
        let stack=UIStackView(arrangedSubviews:[button,status])
        stack.axis = .vertical
        stack.semanticContentAttribute=hebrew ? .forceRightToLeft : .forceLeftToRight
        return stack
    }()
    init(origin:String,beforeStart:@escaping () -> Void) {
        self.origin=origin; self.beforeStart=beforeStart
        super.init()
        NotificationCenter.default.addObserver(self,selector:#selector(resignActive(_:)),
            name:UIApplication.willResignActiveNotification,object:nil)
    }
    deinit { NotificationCenter.default.removeObserver(self) }
    private func result(_ text:String) {
        status.text=text; status.isHidden=false
        UIAccessibility.post(notification:.announcement,argument:text)
    }
    private func unconfirmed() {
        result(t("Release is not confirmed. Try again when connected and the device is unlocked. This does not revoke OS health permission.",
                 "ביטול ההרשאה לשרת טרם אושר. יש לנסות שוב כשהמכשיר פתוח ומחובר. פעולה זו אינה מבטלת הרשאת בריאות במערכת ההפעלה."))
    }
    @objc private func resignActive(_ notification:Notification) { cancel() }
    func cancel() {
        guard let current=operation else { return }
        operation=nil; current.cancel(); button.isEnabled=true
        unconfirmed()
    }
    @objc private func start() {
        guard StepsEnrollmentReviewUI.enabled,operation==nil,UIApplication.shared.applicationState == .active else { return }
        beforeStart()
        let op=StepsContextCancellation()
        operation=op; button.isEnabled=false
        result(t("Checking local recovery record…","בודק רשומת שחזור מקומית…"))
        Task {
            defer {
                op.cancel()
                if operation === op { operation=nil; button.isEnabled=true }
            }
            do {
                let outcome=try await StepsContextHTTP(origin:origin).recoverGrant(
                    vault:StepsProtectedGrantStorage.shared,confirmed:true,cancellation:op)
                guard operation === op,!op.isCancelled else { return }
                switch outcome {
                case .noLocalJournal:
                    result(t("No local recovery record found on this device. This is not confirmation of server-wide revocation.",
                             "לא נמצאה רשומת שחזור מקומית במכשיר זה. אין בכך אישור לביטול הרשאות בשרת כולו."))
                case .confirmed:
                    result(t("Server confirmed release of this device's exact saved grant; local recovery record cleared. OS health permission is unchanged.",
                             "השרת אישר את ביטול ההרשאה השמורה המדויקת של מכשיר זה ורשומת השחזור נמחקה. הרשאת הבריאות במערכת לא השתנתה."))
                }
            } catch {
                if operation === op { unconfirmed() }
            }
        }
    }
}
