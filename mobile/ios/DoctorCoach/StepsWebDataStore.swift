import WebKit

// The isolated acceptance install must not carry WebKit authentication or
// cached participant data through backups / device transfers. The ordinary
// bundle keeps its usual persistent store. The exact LAB bundle always uses
// a new memory-only store, even with every activation switch off. Ordinary
// suspension of the same view retains its in-memory session; recreation or
// cold launch requires fresh sign-in. The independent native release-only
// journal is deliberately not affected by this storage policy.
@MainActor enum StepsWebDataStore {
    static func configuration(bundleIdentifier: String?) -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        if StepsContextPolicy.dedicatedLabInstallation(bundleIdentifier) {
            configuration.websiteDataStore = WKWebsiteDataStore.nonPersistent()
        }
        return configuration
    }
}
