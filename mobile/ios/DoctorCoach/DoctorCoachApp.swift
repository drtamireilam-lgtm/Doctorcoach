import SwiftUI
import UIKit
import WebKit
import HealthKit

@main struct DoctorCoachApp: App {
    @UIApplicationDelegateAdaptor(StepsStartupDelegate.self) private var stepsStartup
    @Environment(\.scenePhase) private var scenePhase
    var body: some Scene {
        WindowGroup {
            Wrapper().ignoresSafeArea().onChange(of:scenePhase) { phase in
                if phase == .active { StepsHealthObserverScheduler.shared.reconcileColdLaunch() }
            }
        }
    }
}
// Process startup, including a potential cold HealthKit wake: reconcile only
// an old OS subscription on opted-in LAB builds. Never recover a grant or
// register an observer from app launch.
@MainActor final class StepsStartupDelegate:NSObject,UIApplicationDelegate {
    func application(_ application:UIApplication,didFinishLaunchingWithOptions launchOptions:[UIApplication.LaunchOptionsKey:Any]?=nil)->Bool {
        StepsHealthObserverScheduler.shared.reconcileColdLaunch()
        return true
    }
}
@MainActor struct Wrapper: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> UIView {
        let configuration = StepsWebDataStore.configuration(bundleIdentifier: Bundle.main.bundleIdentifier)
        configuration.userContentController.add(context.coordinator, name: "doctorcoach")
        let web = WKWebView(frame: .zero, configuration: configuration)
        context.coordinator.web = web; web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: context.coordinator.origin))
        guard StepsEnrollmentReviewUI.enabled else { return web }
        let button = context.coordinator.makeEnrollmentReviewButton()
        let container = UIView()
        container.backgroundColor = .systemBackground
        let recovery = context.coordinator.makeRecoveryControl()
        var controls:[UIView]=[button]
        if StepsActivationTransport.enabled { controls.append(context.coordinator.makeActivationControl()) }
        if StepsActivationTransport.backgroundEnabled { controls.append(context.coordinator.makeBackgroundConsentControl()) }
        controls.append(contentsOf:[recovery,web])
        let stack = UIStackView(arrangedSubviews:controls)
        stack.axis = .vertical; stack.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo:container.safeAreaLayoutGuide.topAnchor),
            stack.bottomAnchor.constraint(equalTo:container.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo:container.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo:container.trailingAnchor),
            button.heightAnchor.constraint(greaterThanOrEqualToConstant:44)
        ])
        return container
    }
    func updateUIView(_ uiView: UIView, context: Context) {}
    static func dismantleUIView(_ uiView: UIView, coordinator: Bridge) {
        coordinator.cancelRecovery()
        coordinator.invalidate()
        coordinator.web?.configuration.userContentController.removeScriptMessageHandler(forName: "doctorcoach")
        coordinator.web?.navigationDelegate = nil
        coordinator.web = nil
    }
}
@MainActor final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    // Configure at build time. No production host is assumed.
    let origin = URL(string: Bundle.main.object(forInfoDictionaryKey: "DoctorCoachOrigin") as! String)!
    weak var web: WKWebView?
    let reader = StepsReader()
    var scope: String?; var epoch = 0
    private var contextCancellation: StepsContextCancellation?
    private var foregroundTask: Task<Void, Never>?
    private var foregroundRequestId: String?
    private var enrollmentReviewUI: StepsEnrollmentReviewUI?
    private var grantRecoveryUI: StepsGrantRecoveryUI?
    private var activationUI: StepsActivationUI?
    private var backgroundConsentUI: StepsBackgroundConsentUI?
    func makeRecoveryControl() -> UIView {
        let ui=StepsGrantRecoveryUI(origin:origin.absoluteString,beforeStart:{ [weak self] in
            self?.activationUI?.cancel(forRecovery:true); self?.enrollmentReviewUI?.cancel(); self?.backgroundConsentUI?.cancel()
        })
        grantRecoveryUI=ui
        return ui.view
    }
    func cancelRecovery() { grantRecoveryUI?.cancel() }
    func makeEnrollmentReviewButton() -> UIButton {
        let ui=StepsEnrollmentReviewUI(origin:origin.absoluteString,resolve:{ [weak self] in
            guard let self else { throw StepsContextPolicy.Failure.invalid }
            return try await self.resolveNativeStepsContext()
        },current:{ [weak self] in
            guard let self else { return false }
            return self.scope != nil && UIApplication.shared.applicationState == .active &&
                StepsContextPolicy.trusted(self.origin.absoluteString,self.web?.url)
        },presenter:{ [weak self] in self?.web?.window?.rootViewController },
        cancelContext:{ [weak self] in self?.contextCancellation?.cancel(); self?.contextCancellation=nil },
        beforeStart:{ [weak self] in self?.activationUI?.busy != true && self?.grantRecoveryUI?.busy != true && self?.backgroundConsentUI?.busy != true })
        enrollmentReviewUI=ui
        let button=UIButton(type:.system)
        button.setTitle(ui.buttonTitle,for:.normal)
        button.addTarget(ui,action:#selector(StepsEnrollmentReviewUI.start),for:.touchUpInside)
        return button
    }
    func makeActivationControl() -> UIView {
        let ui=StepsActivationUI(resolve:{ [weak self] in
            guard let self else { throw StepsContextPolicy.Failure.invalid }
            return try await self.resolveNativeStepsContext()
        },current:{ [weak self] in
            guard let self else { return false }
            return self.scope != nil && UIApplication.shared.applicationState == .active &&
                StepsContextPolicy.trusted(self.origin.absoluteString,self.web?.url)
        },cancelContext:{ [weak self] in self?.contextCancellation?.cancel(); self?.contextCancellation=nil },
        beforeStart:{ [weak self] in
            guard let self,self.grantRecoveryUI?.busy != true,self.backgroundConsentUI?.busy != true else {return false}
            self.enrollmentReviewUI?.cancel(); return true
        },presenter:{ [weak self] in self?.web?.window?.rootViewController },
        web:{ [weak self] in self?.web },activate:{ [weak self] approved,root,live in
            guard let self,let activeWeb=self.web,let account=self.scope else { throw StepsContextPolicy.Failure.invalid }
            let ticket=self.epoch
            try await StepsActivationTransport().activate(web:activeWeb,reader:self.reader,reviewed:approved,
                confirmed:true,root:root,currentEpoch:{
                    live() && self.epoch == ticket && self.scope == account && self.web === activeWeb
                })
        })
        activationUI=ui
        return ui.view
    }
    func makeBackgroundConsentControl() -> UIView {
        let ui=StepsBackgroundConsentUI(resolve:{ [weak self] in
            guard let self else {throw StepsContextPolicy.Failure.invalid}
            return try await self.resolveNativeStepsContext()
        },current:{ [weak self] in
            guard let self else {return false}
            return self.scope != nil && UIApplication.shared.applicationState == .active &&
                StepsContextPolicy.trusted(self.origin.absoluteString,self.web?.url)
        },beforeStart:{ [weak self] in
            guard let self,self.activationUI?.busy != true,self.grantRecoveryUI?.busy != true,
                  self.foregroundTask == nil else {return false}
            self.enrollmentReviewUI?.cancel(); return true
        },cancelContext:{ [weak self] in self?.contextCancellation?.cancel(); self?.contextCancellation=nil },
        web:{ [weak self] in self?.web },reader:reader)
        backgroundConsentUI=ui
        return ui.view
    }
    func invalidate() {
        epoch += 1; scope = nil; foregroundRequestId = nil
        // Do not release the slot until the outstanding task actually returns.
        foregroundTask?.cancel()
        activationUI?.cancel()
        backgroundConsentUI?.cancel()
        enrollmentReviewUI?.cancel()
        contextCancellation?.cancel()
        contextCancellation = nil
    }
    func trusted(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "https" && url.host == origin.host && (url.port ?? 443) == (origin.port ?? 443)
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Fail closed on all external navigation including subframes and new windows.
        guard trusted(action.request.url) else { invalidate(); decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true { invalidate() }
        decisionHandler(.allow)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { invalidate() }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url), trusted(web?.url),
              let body = message.body as? [String: Any], let command = body["command"] as? String,
              let id = body["requestId"] as? String, !id.isEmpty, id.count <= 128,
              let account = body["accountScope"] as? String, !account.isEmpty, account.count <= 128,
              ["bind", "invalidate", "connect", "sync", "disconnect", "cancel"].contains(command) else { return }
        if command == "bind" { invalidate(); scope = account }
        guard scope == account else { return }
        let ticket = epoch
        if command == "invalidate" || command == "disconnect" { invalidate(); return }
        // Cancellation has no reply and never frees the outstanding prompt
        // slot. A late cancel for another read must not stop its successor.
        if command == "cancel" {
            if foregroundRequestId == id {
                foregroundRequestId = nil
                foregroundTask?.cancel()
            }
            return
        }
        let base: [String: Any] = ["requestId": id, "accountScope": account, "platform": "healthkit"]
        if command == "bind" {
            var result = base
            result["status"] = HKHealthStore.isHealthDataAvailable() ? "available" : "unavailable"
            emit(result, ticket: ticket); return
        }
        // Do not start a second OS permission prompt while the first may
        // still be displayed for an invalidated account.
        guard foregroundTask == nil else {
            var result = base; result["status"] = "error"; emit(result, ticket: ticket); return
        }
        foregroundRequestId = id
        foregroundTask = Task { @MainActor in
            defer { foregroundTask = nil }
            defer { foregroundRequestId = nil }
            var result = base
            do {
                try Task.checkCancellation()
                guard HKHealthStore.isHealthDataAvailable() else { result["status"] = "unavailable"; emit(result, ticket: ticket); return }
                if command == "connect" { try await reader.authorize() }
                try Task.checkCancellation()
                guard epoch == ticket, scope == account, foregroundRequestId == id else { return }
                let days = try await reader.readDays()
                try Task.checkCancellation()
                result["days"] = days
                result["status"] = days.contains { $0["steps"] is NSNumber } ? "ok" : "no-readable-data"
            } catch is CancellationError { return }
            catch { result["status"] = "error" }
            guard !Task.isCancelled, foregroundRequestId == id else { return }
            emit(result, ticket: ticket)
        }
    }
    // Used only by the separately gated, explicit native review UI. Never call
    // this from userContentController, health reads, or background work.
    @MainActor private func resolveNativeStepsContext() async throws -> StepsContextPolicy.Context {
        guard let activeWeb = web, let account = scope else { throw StepsContextPolicy.Failure.invalid }
        let ticket = epoch
        contextCancellation?.cancel()
        let cancellation = StepsContextCancellation()
        contextCancellation = cancellation
        defer {
            cancellation.cancel()
            if contextCancellation === cancellation { contextCancellation = nil }
        }
        return try await StepsContextTransport().resolve(web: activeWeb, cancellation: cancellation) {
            self.epoch == ticket && self.scope == account && self.web === activeWeb
        }
    }
    @MainActor func emit(_ result: [String: Any], ticket: Int) {
        guard epoch == ticket, scope == result["accountScope"] as? String, trusted(web?.url),
              let bytes = try? JSONSerialization.data(withJSONObject: result), let json = String(data: bytes, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:\(json)}))")
    }
}
