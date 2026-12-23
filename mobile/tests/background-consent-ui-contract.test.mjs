import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('separate native background consent is opt-in, reviewed before confirmation, and owns exact cancellation',()=>{
 for(const [dir,ext,app] of [[ios,'swift','DoctorCoachApp.swift'],[android,'kt','MainActivity.kt']]){
  const shell=read(dir+app),ui=read(dir+'StepsBackgroundConsentUI.'+ext);
  assert.match(shell,/StepsActivationTransport\.backgroundEnabled[\s\S]*?BackgroundConsent/);
  assert.match(shell,/invalidate\(\)[\s\S]*?backgroundConsentUI\?\.cancel\(\)/);
  assert.match(shell,/backgroundConsentUI\?\.busy/);
  assert.match(ui,/reviewBackground\(/);
  assert.match(ui,/reviewBackground\([\s\S]*?Authorize background step sync[\s\S]*?activateBackground\(/);
  assert.match(ui,/operation === exact/);
  assert.match(ui,/root\.cancel\(\)/);
  assert.match(ui,/review\?\.cancel\(\)/);
  assert.match(ui,/Release is not confirmed/);
  assert.doesNotMatch(ui,/evaluateJavaScript|evaluateJavascript|requestAuthorization|permissionLauncher|SharedPreferences|UserDefaults|sendSnapshot\(/);
 }
});
test('only the confirmed owned handoff can schedule; pending review never survives loss of foreground',()=>{
 const s=read(ios+'StepsBackgroundConsentUI.swift'),a=read(android+'StepsBackgroundConsentUI.kt');
 assert.match(s,/cleanupReady[\s\S]*?reviewBackground/);
 assert.match(s,/willResignActiveNotification/);
 assert.match(s,/activateBackground\([\s\S]*?StepsHealthObserverScheduler\.shared\.start\(/);
 assert.match(s,/StepsHealthObserverScheduler\.shared\.cancel\(/);
 assert.match(a,/activateBackground\([\s\S]*?StepsJobScheduler\.schedule\(/);
 assert.match(a,/fun onPause\(\)[\s\S]*?handoff == null/);
 assert.match(a,/StepsJobScheduler\.cancel\(/);
 assert.match(a,/RETRY_PENDING[\s\S]*?30_000/);
 assert.match(a,/elapsedRealtime\(\)-started in 0L\.\.3_600_000L/);
 assert.match(s,/3600\.0/);
 assert.match(a,/onResume\([\s\S]*?identity\.current\([\s\S]*?backgroundActivationReadable/);
});
