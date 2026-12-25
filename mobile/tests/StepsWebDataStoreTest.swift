import Foundation
import WebKit

// Uses the actual macOS host WebKit data store in CI, not HealthKit, an iOS
// process restart, a device-transfer simulation, or a real login. No URL is
// loaded and the fixture cookie is written ONLY to a fresh memory store.
@main struct StepsWebDataStoreTest {
    enum Failure: Error { case assertion(String) }
    static func require(_ condition: Bool, _ message: String) throws {
        if !condition { throw Failure.assertion(message) }
    }

    @MainActor static func main() async throws {
        // Bound WebKit IPC waits on the disposable CI runner, including an
        // unexpected missing callback. This process has no live credentials.
        DispatchQueue.global().asyncAfter(deadline: .now() + .seconds(45)) {
            fatalError("Synthetic WebKit store test timed out")
        }
        let exact = "com.doctorcoach.mobile.stepslab"
        let firstConfig = StepsWebDataStore.configuration(bundleIdentifier: exact)
        let secondConfig = StepsWebDataStore.configuration(bundleIdentifier: exact)
        let first = firstConfig.websiteDataStore
        let second = secondConfig.websiteDataStore
        try require(!first.isPersistent && !second.isPersistent, "LAB writes no website data to disk")
        try require(first !== second, "separately created LAB views do not reuse a store")
        let ordinaryIDs: [String?] = [nil, "com.doctorcoach.mobile", "com.doctorcoach.mobile.stepslab.alias",
                                     "com.doctorcoach.mobile.StepsLAB", ""]
        for id in ordinaryIDs {
            let ordinary = StepsWebDataStore.configuration(bundleIdentifier: id)
            try require(ordinary.websiteDataStore.isPersistent, "ordinary configuration unchanged")
        }

        guard let cookie = HTTPCookie(properties: [
            .name: "synthetic_steps_lab",
            .value: "not-a-real-session",
            .domain: "steps-fixture.invalid",
            .path: "/",
            .secure: "TRUE",
            .expires: Date().addingTimeInterval(3600)
        ]) else { throw Failure.assertion("synthetic cookie fixture") }
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            first.httpCookieStore.setCookie(cookie) { continuation.resume() }
        }
        let firstCookies = await first.httpCookieStore.allCookies()
        try require(firstCookies.contains(where: {
            $0.name == cookie.name && $0.value == cookie.value && $0.domain == cookie.domain
        }), "cookie is readable from the active LAB store")
        let secondCookies = await second.httpCookieStore.allCookies()
        try require(!secondCookies.contains(where: { $0.name == cookie.name }), "fresh LAB store starts without the old cookie")
        let third = StepsWebDataStore.configuration(bundleIdentifier: exact).websiteDataStore
        let thirdCookies = await third.httpCookieStore.allCookies()
        try require(!third.isPersistent && !thirdCookies.contains(where: { $0.name == cookie.name }),
                    "replacement LAB configuration does not inherit authentication")
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            first.httpCookieStore.delete(cookie) { continuation.resume() }
        }
        let cleared = await first.httpCookieStore.allCookies()
        try require(!cleared.contains(where: { $0.name == cookie.name }), "only fixture cookie removed")
        print("Actual WebKit LAB store policy: volatile configuration and independent synthetic cookies passed")
    }
}
