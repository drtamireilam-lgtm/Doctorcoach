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
