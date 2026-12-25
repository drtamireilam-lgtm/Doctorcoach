import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('explicit native grant consent is separately gated and not callable by web code',()=>{
 const a=read(android+'MainActivity.kt'),s=read(ios+'DoctorCoachApp.swift');
 const uiA=read(android+'StepsActivationUI.kt'),uiS=read(ios+'StepsActivationUI.swift');
 assert.match(a,/if \(StepsActivationTransport.enabled\)[\s\S]*?StepsActivationUI\(/);
 assert.match(s,/if StepsActivationTransport.enabled[\s\S]*?makeActivationControl/);
 assert.match(a,/fun invalidate\(\)[\s\S]*?activationUI\?\.cancel\(\)/);
 assert.match(s,/func invalidate\(\)[\s\S]*?activationUI\?\.cancel\(\)/);
 assert.match(a,/override fun onPause\(\)[\s\S]*?activationUI\?\.cancel\(\)/);
 assert.match(uiS,/UIApplication.willResignActiveNotification/);
 assert.match(uiS,/httpCookieStore/);
 assert.match(uiS,/cookiesDidChange[\s\S]*?root\.cancel\(\)/);
 for(const ui of [uiA,uiS]){
  assert.match(ui,/StepsActivationTransport/);
  assert.match(ui,/StepsActivationConsent/);
  assert.match(ui,/independent LAB operator/);
  assert.match(ui,/No background delivery/);
  assert.doesNotMatch(ui,/evaluateJavaScript|evaluateJavascript|addJavascriptInterface|\/api\/native-steps|\.observe\(|\.authorize\(|permissionLauncher|WorkManager|SharedPreferences|UserDefaults|Clipboard/);
 }
 assert.match(uiA,/setPositiveButton[\s\S]*?confirm\([\s\S]*?val fresh = resolve\(\)[\s\S]*?consent\.accept\([\s\S]*?activate\(/);
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(workflow,/StepsActivationConsentTest.swift/);
 assert.match(workflow,/StepsActivationConsentTest.java/);
 assert.match(uiS,/style:\.default[\s\S]*?confirm\([\s\S]*?let fresh=try await resolve\(\)[\s\S]*?consent\.accept\([\s\S]*?activate\(/);
});
test('manual recovery cancels activation before starting release; late activation does not clear newer UI state',()=>{
 const a=read(android+'MainActivity.kt'),s=read(ios+'DoctorCoachApp.swift');
 assert.match(a,/StepsGrantRecoveryUI\(this\) \{[\s\S]*?activationUI\?\.cancel\(forRecovery=true\)/);
 assert.match(s,/StepsGrantRecoveryUI\(origin:origin.absoluteString,beforeStart:\{[\s\S]*?activationUI\?\.cancel\(forRecovery:true\)/);
 for(const [dir,ext] of [[android,'kt'],[ios,'swift']]){
  const ui=read(dir+'StepsActivationUI.'+ext),recovery=read(dir+'StepsGrantRecoveryUI.'+ext);
  assert.match(recovery,/beforeStart\(\)[\s\S]*?recoverGrant\(/);
  assert.match(ui,/root\.cancel\(\)/);
  assert.match(ui,/operation === root/);
  assert.match(ui,/expiry\?\.cancel\(\)/);
  assert.match(ui,/cancelContext\(\)/);
  assert.match(ui,/Release is not confirmed/);
 }
});
