import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('native LAB-only controls and execution pin the exact independent server origin; generic foreground is untouched',()=>{
 const server=read('../../apps/doctorcoach-standalone/standalone/staging-policy.ts');
 const origin=server.match(/export const STEPS_LAB_ORIGIN='([^']+)'/)[1];
 const expected='https://doctorcoach-steps-lab.dr-tamireilam.workers.dev';
 assert.equal(origin,expected);
 assert.match(read(android+'StepsContextPolicy.java'),/dedicatedLabOrigin\(String origin\)[\s\S]*?return "https:\/\/doctorcoach-steps-lab\.dr-tamireilam\.workers\.dev"\.equals\(origin\);/);
 assert.match(read(ios+'StepsContextPolicy.swift'),/dedicatedLabOrigin\(_ origin: String\?\) -> Bool[\s\S]*?origin == "https:\/\/doctorcoach-steps-lab\.dr-tamireilam\.workers\.dev"/);
 const a=read(android+'StepsEnrollmentReviewUI.kt'),p=read(android+'StepsBackgroundPermissionUI.kt');
 for(const [source,flag] of [[a,'STEPS_ENROLLMENT_REVIEW_ENABLED'],[p,'STEPS_BACKGROUND_PERMISSION_TEST_ENABLED']]){
  assert.match(source,new RegExp('val enabled: Boolean get\\(\\) =\\s*BuildConfig\\.'+flag+' &&\\s*StepsContextPolicy\\.dedicatedLabOrigin\\(BuildConfig\\.APP_ORIGIN\\)'));
  assert.match(source,/fun start\(\) \{\s*if \(!enabled \|\|/);
 }
 const shell=read(android+'MainActivity.kt');
 assert.match(shell,/if \(StepsEnrollmentReviewUI\.enabled\)/);
 assert.match(shell,/if \(StepsBackgroundPermissionUI\.enabled\)/);
 assert.match(shell,/if \(!StepsBackgroundPermissionUI\.enabled \|\|/);
 assert.match(read(android+'StepsActivationTransport.kt'),/StepsEnrollmentReviewUI\.enabled && BuildConfig\.STEPS_ACTIVATION_ENABLED/);
 assert.match(read(android+'StepsGrantRecoveryUI.kt'),/if \(!StepsEnrollmentReviewUI\.enabled \|\|/);
 const i=read(ios+'StepsEnrollmentReviewUI.swift');
 assert.match(i,/static var enabled: Bool \{\s*Bundle\.main\.object\(forInfoDictionaryKey:"DoctorCoachStepsEnrollmentReview"\) as\? String == "YES" &&\s*StepsContextPolicy\.dedicatedLabOrigin\(Bundle\.main\.object\(forInfoDictionaryKey:"DoctorCoachOrigin"\) as\? String\)/);
 assert.match(read(ios+'StepsActivationTransport.swift'),/StepsEnrollmentReviewUI\.enabled &&/);
 assert.match(read(ios+'StepsGrantRecoveryUI.swift'),/guard StepsEnrollmentReviewUI\.enabled/);
 for(const [dir,ext] of [[ios,'swift'],[android,'kt']]){
  assert.match(read(dir+'StepsExecutionRunner.'+ext),/StepsActivationTransport\.backgroundEnabled/);
  assert.doesNotMatch(read(dir+'StepsReader.'+ext),/dedicatedLabOrigin/);
 }
});

test('iOS experimental controls require a separate installed bundle and dedicated unsigned LAB build',()=>{
 const project=read('../ios/project.yml');
 assert.match(project,/^configs:\n  Debug: debug\n  Release: release\n  StepsLAB: debug/m);
 assert.match(project,/^      configs:\n        StepsLAB:\n          PRODUCT_BUNDLE_IDENTIFIER: com\.doctorcoach\.mobile\.stepslab\n          DOCTORCOACH_DISPLAY_NAME: DoctorCoach \(Steps LAB\)/m);
 assert.match(project,/CFBundleIdentifier: \$\(PRODUCT_BUNDLE_IDENTIFIER\)/);
 assert.match(project,/CFBundleDisplayName: \$\(DOCTORCOACH_DISPLAY_NAME\)/);
 assert.match(read(ios+'StepsContextPolicy.swift'),/static func dedicatedLabInstallation\(_ bundleIdentifier: String\?\) -> Bool \{\s*bundleIdentifier == "com\.doctorcoach\.mobile\.stepslab"/);
 assert.match(read(ios+'StepsEnrollmentReviewUI.swift'),/dedicatedLabOrigin\([^\n]+\) &&\s*StepsContextPolicy\.dedicatedLabInstallation\(Bundle\.main\.bundleIdentifier\)/);
 const ci=read('../../.github/workflows/native-steps-build.yml');
 assert.match(ci,/-configuration StepsLAB -destination 'generic\/platform=iOS Simulator'/);
 assert.match(ci,/StepsLAB-iphonesimulator\/DoctorCoach\.app\/Info\.plist"[\s\S]*?--steps-lab/);
 assert.match(ci,/-configuration Release -destination 'generic\/platform=iOS Simulator'/);
 assert.match(ci,/Release-iphonesimulator\/DoctorCoach\.app\/Info\.plist"/);
});

test('Android enrollment and activation controls require a distinct debug-only Steps LAB installation',()=>{
 const policy=read(android+'StepsContextPolicy.java');
 assert.match(policy,/dedicatedLabInstallation\(String applicationId, boolean debug\)[\s\S]*?return debug && "com\.doctorcoach\.mobile\.stepslab"\.equals\(applicationId\);/);
 assert.match(policy,/dedicatedPermissionInstallation\(String applicationId, boolean debug\)[\s\S]*?dedicatedLabInstallation\(applicationId, debug\)[\s\S]*?"com\.doctorcoach\.mobile\.stepspermissionlab"\.equals\(applicationId\)/);
 assert.match(read(android+'StepsEnrollmentReviewUI.kt'),/dedicatedLabOrigin\(BuildConfig\.APP_ORIGIN\) &&\s*StepsContextPolicy\.dedicatedLabInstallation\(BuildConfig\.APPLICATION_ID, BuildConfig\.DEBUG\)/);
 assert.match(read(android+'StepsBackgroundPermissionUI.kt'),/dedicatedLabOrigin\(BuildConfig\.APP_ORIGIN\) &&\s*StepsContextPolicy\.dedicatedPermissionInstallation\(BuildConfig\.APPLICATION_ID, BuildConfig\.DEBUG\)/);
 assert.match(read(android+'StepsActivationTransport.kt'),/StepsEnrollmentReviewUI\.enabled && BuildConfig\.STEPS_ACTIVATION_ENABLED/);
 assert.match(read(android+'StepsActivationTransport.kt'),/backgroundEnabled: Boolean get\(\) = enabled && BuildConfig\.STEPS_BACKGROUND_ACTIVATION_ENABLED/);
 assert.match(read(android+'StepsExecutionRunner.kt'),/StepsActivationTransport\.backgroundEnabled/);
});

test('Android Steps LAB is mutually exclusive with permission-only LAB, never alters ordinary release, and has artifact gates',()=>{
 const build=read('../android/app/build.gradle.kts');
 assert.match(build,/require\(!\(stepsPermissionLab && stepsLab\)\)/);
 assert.match(build,/providers\.gradleProperty\("dcStepsLab"\)\.orNull == "true"/);
 assert.match(build,/if \(stepsLab\) \{[\s\S]*?getByName\("debug"\)\.applicationIdSuffix\s*=\s*"\.stepslab"[\s\S]*?manifest\.srcFile\("src\/stepsLab\/AndroidManifest\.xml"\)[\s\S]*?getByName\("debug"\)\.buildConfigField\("boolean", "STEPS_BACKGROUND_PERMISSION_TEST_ENABLED", "true"\)/);
 for(const key of ['STEPS_ENROLLMENT_REVIEW_ENABLED','STEPS_ACTIVATION_ENABLED','STEPS_BACKGROUND_ACTIVATION_ENABLED']){
  assert.match(build,new RegExp('buildConfigField\\("boolean", "'+key+'", "false"\\)'));
  assert.doesNotMatch(build,new RegExp('buildConfigField\\("boolean", "'+key+'", "true"\\)'));
 }
 const manifest=read('../android/app/src/stepsLab/AndroidManifest.xml');
 assert.match(manifest,/android:label="DoctorCoach \(Steps LAB\)"/);
 assert.deepEqual([...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map(m=>m[1]),['android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND']);
 const ci=read('../../.github/workflows/native-steps-build.yml');
 assert.match(ci,/-PdcStepsLab=true :app:assembleDebug[\s\S]*?--steps-lab/);
 assert.match(ci,/-PdcStepsLab=true :app:assembleRelease[\s\S]*?app-release-unsigned\.apk/);
 assert.match(ci,/-PdcStepsLab=true -PdcStepsBackgroundPermissionLab=true/);
});

test('isolated iOS Steps LAB constructs a fresh memory-only WebKit store before loading any page',()=>{
 const app=read(ios+'DoctorCoachApp.swift');
 assert.match(app,/let configuration = StepsWebDataStore\.configuration\(bundleIdentifier: Bundle\.main\.bundleIdentifier\)/);
 assert.ok(app.indexOf('StepsWebDataStore.configuration(')<app.indexOf('WKWebView(frame:'));
 const store=read(ios+'StepsWebDataStore.swift');
 assert.match(store,/static func configuration\(bundleIdentifier: String\?\) -> WKWebViewConfiguration/);
 assert.match(store,/if StepsContextPolicy\.dedicatedLabInstallation\(bundleIdentifier\) \{\s*configuration\.websiteDataStore = WKWebsiteDataStore\.nonPersistent\(\)\s*\}/);
 assert.doesNotMatch(store,/static let|static var|\.default\(\)/);
 for(const file of ['StepsContextTransport.swift','StepsActivationTransport.swift','StepsActivationUI.swift','StepsBackgroundConsentUI.swift']){
  const consumer=read(ios+file);
  assert.match(consumer,/\.configuration\.websiteDataStore\.httpCookieStore/);
  assert.doesNotMatch(consumer,/WKWebsiteDataStore\.default\(/);
 }
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(workflow,/swiftc[^\n]*StepsWebDataStore.swift[^\n]*StepsWebDataStoreTest.swift/);
 assert.match(workflow,/"\$RUNNER_TEMP\/steps-web-data-store"/);
});
