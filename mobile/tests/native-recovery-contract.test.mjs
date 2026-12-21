import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';

test('explicit release-only recovery control is LAB-gated, native, independent of the web account',()=>{
 const a=read(android+'MainActivity.kt'),s=read(ios+'DoctorCoachApp.swift');
 assert.match(a,/if \(BuildConfig\.STEPS_ENROLLMENT_REVIEW_ENABLED\)[\s\S]*?val recoveryUI = StepsGrantRecoveryUI\(this\) \{[\s\S]*?addView\(recoveryUI.view/);
 assert.match(s,/guard StepsEnrollmentReviewUI.enabled else \{ return web \}[\s\S]*?makeRecoveryControl\(\)/);
 assert.match(a,/override fun onPause\(\)[\s\S]*?grantRecoveryUI\?\.cancel\(\)/);
 assert.match(s,/static func dismantleUIView[\s\S]*?coordinator.cancelRecovery\(\)/);
 const uiA=read(android+'StepsGrantRecoveryUI.kt'),uiS=read(ios+'StepsGrantRecoveryUI.swift');
 assert.match(uiA,/setOnClickListener \{ start\(\) \}/);
 assert.match(uiS,/addTarget\(self,action:#selector\(start\)/);
 assert.match(uiS,/UIApplication.willResignActiveNotification/);
 assert.match(uiA,/BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED/);
 assert.match(uiS,/StepsEnrollmentReviewUI.enabled/);
 for(const ui of [uiA,uiS]){
   assert.match(ui,/recoverGrant\(/);
   assert.match(ui,/StepsProtectedGrantStorage.shared/);
   assert.match(ui,/No local recovery record found/);
   assert.match(ui,/Release is not confirmed/);
   assert.match(ui,/OS health permission is unchanged/);
   assert.match(ui,/operation === op/);
   assert.doesNotMatch(ui,/CookieManager|accountScope|(?:^|\W)scope(?:\W|$)|StepsReader|issueGrant\(|beginIssue|evaluateJavaScript|evaluateJavascript|WorkManager|HKHealthStore|HealthConnectClient|SharedPreferences|UserDefaults|Clipboard|Log\.|NSLog/);
 }
});

test('recovery transport holds a single vault lease and only clears after exact receipt',()=>{
 for(const [dir,ext,policyExt] of [[ios,'swift','swift'],[android,'kt','java']]){
   const transport=read(dir+'StepsContextHTTP.'+ext),policy=read(dir+'StepsGrantVault.'+policyExt);
   assert.match(transport,/recoverGrant[\s\S]*?beginRecovery[\s\S]*?releaseGrant\(attempt.release[\s\S]*?finishRecovery/);
   assert.match(transport,/abandonRecovery\(attempt\)/);
   assert.match(policy,/class Recovery/);
   assert.match(policy,/beginRecovery[\s\S]*?confirmed[\s\S]*?invalidate[\s\S]*?prepareRelease/);
   assert.match(policy,/finishRecovery[\s\S]*?clearRelease/);
 }
});
