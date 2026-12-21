import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/';
const android='../android/app/src/main/java/com/doctorcoach/mobile/';

test('native enrollment review is opt-in, native control only, exact foreground scope and no new bridge capability',()=>{
 const a=read(android+'MainActivity.kt'),s=read(ios+'DoctorCoachApp.swift');
 assert.match(read('../android/app/build.gradle.kts'),/buildConfigField\("boolean", "STEPS_ENROLLMENT_REVIEW_ENABLED", "false"\)/);
 assert.match(read('../ios/project.yml'),/DOCTORCOACH_STEPS_ENROLLMENT_REVIEW: "NO"/);
 assert.match(a,/if \(BuildConfig\.STEPS_ENROLLMENT_REVIEW_ENABLED\)[\s\S]*?setOnClickListener \{ reviewUI\.start\(\) \}/);
 assert.match(s,/guard StepsEnrollmentReviewUI\.enabled else \{ return web \}/);
 assert.match(s,/button\.addTarget\(ui,action:#selector\(StepsEnrollmentReviewUI\.start\)/);
 assert.match(a,/scope != null && lifecycle.currentState.isAtLeast\(Lifecycle.State.RESUMED\)/);
 assert.match(s,/self.scope != nil && UIApplication.shared.applicationState == .active/);
 assert.match(a,/fun invalidate\(\)[\s\S]*?enrollmentReviewUI\?\.cancel\(\)/);
 assert.match(s,/func invalidate\(\)[\s\S]*?enrollmentReviewUI\?\.cancel\(\)/);
 assert.match(a,/override fun onPause\(\) \{ enrollmentReviewUI\?\.cancel\(\)/);
 const uiA=read(android+'StepsEnrollmentReviewUI.kt'),uiS=read(ios+'StepsEnrollmentReviewUI.swift');
 assert.match(uiS,/UIApplication.willResignActiveNotification/);
 assert.match(uiA,/BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED/);
 assert.match(uiS,/DoctorCoachStepsEnrollmentReview.*== "YES"/);
 for(const [ui,bridge] of [[uiA,a],[uiS,s]]) {
   assert.doesNotMatch(ui,/evaluateJavaScript|evaluateJavascript|addJavascriptInterface|StepsReader|StepsGrantVault|prepareIssue|\/api\/native-steps|SharedPreferences|UserDefaults|Clipboard/);
   assert.doesNotMatch(bridge,/StepsEnrollmentKey|prepareIssue|\/api\/native-steps\/grant/);
 }
});
test('native review requires positive confirmation and fresh exact context before local key preparation and rechecks before showing fingerprint',()=>{
 const a=read(android+'StepsEnrollmentReviewUI.kt'),s=read(ios+'StepsEnrollmentReviewUI.swift');
 assert.match(a,/val first = resolve\(\)[\s\S]*?setNegativeButton[\s\S]*?setPositiveButton[\s\S]*?confirm\(op, pending, started\)/);
 assert.match(s,/let first=try await resolve\(\)[\s\S]*?style:\.cancel[\s\S]*?style:\.default[\s\S]*?self\.confirm\(op,pending,started\)/);
 assert.match(a,/val fresh = resolve\(\)[\s\S]*?pending\.accept\(fresh,[\s\S]*?withContext\(Dispatchers.IO\)[\s\S]*?StepsEnrollmentKey\(BuildConfig.APP_ORIGIN, accepted.ownerId\)[\s\S]*?key\.create\(true\)[\s\S]*?val latest = resolve\(\)[\s\S]*?StepsEnrollmentReview\.matches\(accepted, latest\)[\s\S]*?showResult/);
 assert.match(s,/let fresh=try await resolve\(\)[\s\S]*?pending\.accept\(fresh,[\s\S]*?prepareKey\(op:op,owner:accepted.ownerId,started:started\)[\s\S]*?let latest=try await resolve\(\)[\s\S]*?StepsEnrollmentReview\.matches\(accepted,latest\)[\s\S]*?showResult/);
 assert.match(s,/keyQueue\.async[\s\S]*?StepsEnrollmentKey\(pinnedOrigin:pinOrigin,verifiedOwner:owner\)[\s\S]*?key\.create\(confirmed:true\)/);
 for(const ui of [a,s]) {
   assert.match(ui,/operation === op/);
   assert.match(ui,/review\?\.cancel\(\)/);
   assert.match(ui,/expiry\?\.cancel\(\)/);
   assert.match(ui,/cancelContext\(\)/);
   assert.match(ui,/StepsEnrollmentReview\.fingerprint/);
   assert.match(ui,/separate confirmation is required to activate/);
   assert.match(ui,/No health writes, heart rate or raw samples/);
   assert.match(ui,/להפעלה יידרש אישור נוסף/);
 }
 const w=read('../../.github/workflows/native-steps-build.yml');
 assert.match(w,/StepsEnrollmentReviewTest.swift/);
 assert.match(w,/StepsEnrollmentReviewTest.java/);
});

test('display-only handoff remains native and follows latest exact-context verification',()=>{
 const a=read(android+'StepsEnrollmentReviewUI.kt'),s=read(ios+'StepsEnrollmentReviewUI.swift');
 assert.match(a,/StepsEnrollmentReview\.matches\(accepted, latest\)[\s\S]*?StepsEnrollmentReview\.handoff\(BuildConfig.APP_ORIGIN, latest, publicPin.first, publicPin.second\)[\s\S]*?showResult/);
 assert.match(s,/StepsEnrollmentReview\.matches\(accepted,latest\)[\s\S]*?StepsEnrollmentReview\.handoff\(origin:origin,context:latest,x:pin.x,y:pin.y\)[\s\S]*?showResult/);
 for(const ui of [a,s]){
  assert.match(ui,/Show only to an approved LAB operator/);
  assert.doesNotMatch(ui,/UIPasteboard|ClipboardManager|ACTION_SEND|UIActivityViewController|Log\.|\bprint\(|NSLog|evaluateJavaScript|evaluateJavascript|SharedPreferences|UserDefaults/);
 }
 const store=read('../../apps/doctorcoach-standalone/standalone/steps-enrollments.ts');
 assert.match(store,/verifyStepsHandoff\(trust.origin,session,input,input.handoff,input.approval.fingerprint\)[\s\S]*?verifyStepsOperatorApproval[\s\S]*?INSERT INTO activity_steps_enrollments/);
});
