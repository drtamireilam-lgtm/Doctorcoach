# DoctorCoach phone steps pilot

This foreground-only app loads https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev and uses the same authenticated activity API as the web pilot. The ordinary app and the experimental background app keep their independent configuration. No server URL, health approval or signing secret should be entered in a chat.

## iPhone

Open DoctorCoachPilot.xcodeproj from the verified source artifact on a Mac. Select your own Apple team in Signing & Capabilities, confirm a unique application identifier and the HealthKit capability. Use a registered development device for the first signed test. The cloud build targets physical iOS without signing. It cannot be installed as an IPA. TestFlight additionally needs the owner's App Store Connect setup, distribution signing, an app icon, and an uploaded build.

## Android

Build the release variant with gradle -PdcForegroundPilot=true :app:assembleRelease from mobile/android, Java 17 and Android SDK 36. Sign only with the owner's private signing setup. The CI APK is unsigned. Use a phone with Health Connect and a steps source.

## Acceptance

Use a dedicated pilot identity and email code in the app, since the embedded browser intentionally blocks external OAuth navigation. Open Steps today, Details & sync, then Connection, goals and sharing. Grant read-only access to steps only after reviewing consent. Check the platform day total against the app, resume and refresh twice, check offline recovery, switch accounts, revoke, then disconnect. No automatic delivery when closed. Do not submit personal health values or credentials in evidence.
