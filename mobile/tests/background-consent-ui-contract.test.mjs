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
 assert.match(a,/elapsedRealtime\(\)-started in 0L until 3_600_000L/);
 assert.match(s,/3600\.0/);
 assert.match(a,/onResume\([\s\S]*?identity\.current\([\s\S]*?backgroundActivationReadable/);
});
test('committed consent owns a finite idle deadline and rechecks it on foreground resume',()=>{
 const s=read(ios+'StepsBackgroundConsentUI.swift'),a=read(android+'StepsBackgroundConsentUI.kt');
 for (const ui of [s,a]) {
  assert.match(ui,/executionOwnerRemainingMillis\(/);
  assert.match(ui,/armCommittedExpiry\(/);
  assert.match(ui,/armCommittedExpiry[\s\S]*?operation === exact[\s\S]*?cancel\(\)/);
 }
 assert.match(s,/consentCurrent:\{[\s\S]*?executionOwnerRemainingMillis\(/);
 assert.match(a,/StepsJobScheduler\.schedule\([\s\S]*?executionOwnerRemainingMillis\(/);
 assert.match(s,/didBecomeActiveNotification/);
 assert.match(s,/func becameActive[\s\S]*?remaining\(exact\)/);
 assert.match(a,/fun onResume\(\)[\s\S]*?remaining\(exact\)/);
 const scheduler=read(ios+'StepsHealthObserverScheduler.swift');
 assert.match(scheduler,/if !exact\.live\(\) \{[\s\S]*?onOutcome\(\.releaseRequired\)[\s\S]*?return\s*\}/);
});

test('foreground return rechecks exact account and step readability, and stale resume probes cannot retire a newer or backgrounded operation',()=>{
 const s=read(ios+'StepsBackgroundConsentUI.swift'),a=read(android+'StepsBackgroundConsentUI.kt');
 const shell=read(android+'MainActivity.kt');
 const sResume=s.slice(s.indexOf('func becameActive'),s.indexOf('private func remaining'));
 const aResume=a.slice(a.indexOf('fun onResume()'),a.indexOf('// The scheduler may never'));
 assert.match(sResume,/registration\.identity\.current\(\)[\s\S]*?registration\.reader\.hasReadableSteps\(\)[\s\S]*?registration\.identity\.current\(\)/);
 assert.match(sResume,/isProtectedDataAvailable/);
 assert.match(sResume,/self\.operation === exact[\s\S]*?!Task\.isCancelled/);
 assert.match(s,/func resign[\s\S]*?resumeProbe\?\.cancel\(\)/);
 assert.match(s,/func cancel\(\)[\s\S]*?resumeProbe\?\.cancel\(\)/);
 assert.match(sResume,/remaining\(exact\)/);
 assert.match(aResume,/handoff\.identity\.current\(\)[\s\S]*?backgroundActivationReadable[\s\S]*?handoff\.identity\.current\(\)/);
 assert.match(aResume,/coroutine\.isActive[\s\S]*?operation === exact/);
 assert.match(a,/fun onPause\(\)[\s\S]*?resumeProbe\?\.cancel\(\)/);
 assert.match(a,/fun cancel\(\)[\s\S]*?resumeProbe\?\.cancel\(\)/);
 assert.match(shell,/Lifecycle\.Event\.ON_RESUME[\s\S]*?ui\.onResume\(\)/);
 assert.doesNotMatch(shell,/override fun onResume\(\)/);
 assert.match(a,/if\(operation === exact\)\{\s*exact\.ticket=null\s*if\(remaining\(exact\)<=0\) cancel\(\)\s*else when\(outcome\)/);
});
