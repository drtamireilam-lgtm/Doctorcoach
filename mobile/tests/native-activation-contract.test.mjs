import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('activation is a separate opt-in native foreground path, never a page bridge or background task',()=>{
 const a=read(android+'StepsActivationTransport.kt'),s=read(ios+'StepsActivationTransport.swift');
 assert.match(read('../android/app/build.gradle.kts'),/"STEPS_ACTIVATION_ENABLED", "false"/);
 assert.match(read('../ios/project.yml'),/DOCTORCOACH_STEPS_ACTIVATION: "NO"/);
 assert.match(a,/StepsEnrollmentReviewUI\.enabled && BuildConfig\.STEPS_ACTIVATION_ENABLED/);
 assert.match(s,/StepsEnrollmentReviewUI\.enabled &&/);
 assert.match(a,/!enabled \|\| !confirmed/);
 assert.match(s,/guard Self\.enabled, confirmed/);
 for(const source of [a,s]){
   assert.doesNotMatch(source,/evaluateJavaScript|evaluateJavascript|addJavascriptInterface|\/api\/native-steps\/snapshot|\.observe\(|\.authorize\(|permissionLauncher|publicPin\(|\.create\(/);
   assert.match(source,/currentEpoch\(\)/);
   assert.match(source,/StepsProtectedGrantStorage\.shared/);
 }
 for(const source of [read(android+'StepsEnrollmentReviewUI.kt'),read(ios+'StepsEnrollmentReviewUI.swift')])
   assert.doesNotMatch(source,/StepsActivationTransport/);
 for(const [source,bridgeEnd] of [[read(android+'MainActivity.kt'),'private suspend fun resolveNativeStepsContext'],[read(ios+'DoctorCoachApp.swift'),'private func resolveNativeStepsContext']]) {
   const handler=source.slice(source.indexOf(source.includes('private fun receive(')?'private fun receive(':'func userContentController('),source.indexOf(bridgeEnd));
   assert.doesNotMatch(handler,/StepsActivationTransport|activationUI.*start\(/);
 }
 assert.match(a,/reader\.available\(\) \|\| !reader\.authorized\(\)/);
 assert.match(s,/reader\.hasReadableSteps\(\)/);
 const probe=read(ios+'StepsReader.swift').split('func hasReadableSteps()')[1].split('func readDays()')[0];
 assert.match(probe,/foregroundCount\(predicate: predicate, milliseconds: 10_000\) != nil/);
 assert.match(probe,/sumQuantity\(\)\?\.doubleValue/);
 assert.match(probe,/integerCount/);
 assert.doesNotMatch(probe,/requestAuthorization|enableBackgroundDelivery|UserDefaults|JSONSerialization/);
});
test('activation persists and arms exact journal before hardware signing, then resolves independent scope and cookie around issuance',()=>{
 const a=read(android+'StepsActivationTransport.kt'),s=read(ios+'StepsActivationTransport.swift');
 for(const source of [a,s]){
  assert.match(source,/requireReadable\(\)[\s\S]*?first=([\s\S]*?)resolve\(\)[\s\S]*?matches\(reviewed,first,[\s\S]*?beginIssue\([\s\S]*?sequence\.arm[\s\S]*?invalidateIssue\([\s\S]*?signed=[\s\S]*?requireReadable\(\)[\s\S]*?preflight=[\s\S]*?resolve\(\)[\s\S]*?matches\(first,preflight,[\s\S]*?cookie=[\s\S]*?currentCookie\([\s\S]*?sha256\(cookie\)[\s\S]*?issueGrant\([\s\S]*?requireReadable\(\)[\s\S]*?final(?:Context)?=[\s\S]*?resolve\(\)[\s\S]*?latest=[\s\S]*?currentCookie\([\s\S]*?matches\(first,final(?:Context)?,[\s\S]*?sha256\(latest\)[\s\S]*?commitIssue\([\s\S]*?committedCookie=[\s\S]*?currentCookie\([\s\S]*?sha256\(committedCookie\)[\s\S]*?accepted=true/);
  assert.match(source,/first\.origin==fresh\.origin && first\.ownerId==fresh\.ownerId && first\.sessionHash==fresh\.sessionHash/);
  assert.match(source,/first\.connectionId==fresh\.connectionId && first\.generation==fresh\.generation/);
  assert.match(source,/fresh\.version==first\.version\+delta && fresh\.revision==first\.revision/);
  assert.match(source,/sequence\.next\(\)/);
  assert.match(source,/sequence\.finish\(stage\)/);
 }
 assert.match(a,/ON_PAUSE[\s\S]*?root\.cancel\(\)/);
 assert.match(s,/willResignActiveNotification[\s\S]*?root\.cancel\(\)/);
 assert.match(s,/cookiesDidChange[\s\S]*?root\.cancel\(\)/);
 assert.match(a,/if \(!accepted\) root\.cancel\(\)/);
 assert.match(s,/if !accepted \{ root\.cancel\(\) \}/);
});

test('grant-test issuance cannot become a native background execution owner',()=>{
 for(const [dir,ext,shell,transport] of [[ios,'swift','DoctorCoachApp.swift','StepsActivationTransport.swift'],
    [android,'java','MainActivity.kt','StepsActivationTransport.kt']]){
  const vault=read(dir+'StepsGrantVault.'+ext);
  assert.match(vault,/class BackgroundReview/);
  const start=vault.slice(vault.indexOf(' beginBackgroundIssue('),vault.indexOf(' checkIssue('));
  assert.match(start,/review\.vault/);
  assert.match(start,/review\.used=true/);
  assert.match(start,/sameContext\(review\.reviewed/);
  assert.match(start,/review\.consent\.attach/);
  assert.match(start,/invalidate\(.*activation\)/);
  const claim=vault.slice(vault.indexOf(' claimExecutionOwner('),vault.indexOf(' executionOwnerCurrent('));
  assert.ok(claim.includes('issue.backgroundConsent') && claim.indexOf('issue.backgroundConsent')<claim.indexOf('snapshotRetry('));
  for(const path of [shell,ext==='swift'?'StepsActivationUI.swift':'StepsActivationUI.kt']){
   assert.doesNotMatch(read(dir+path),/reviewBackground\(|beginBackgroundIssue\(|claimExecutionOwner\(/);
  }
 }
});

test('distinct native background transaction is independently disabled and hands off only the exact committed owner',()=>{
 const a=read(android+'StepsActivationTransport.kt'),s=read(ios+'StepsActivationTransport.swift');
 assert.match(read('../android/app/build.gradle.kts'),/"STEPS_BACKGROUND_ACTIVATION_ENABLED", "false"/);
 assert.match(read('../ios/project.yml'),/DOCTORCOACH_STEPS_BACKGROUND_ACTIVATION: "NO"/);
 assert.match(a,/enabled && BuildConfig\.STEPS_BACKGROUND_ACTIVATION_ENABLED/);
 assert.match(s,/enabled &&[\s\S]*?DoctorCoachStepsBackgroundActivation/);
 for(const source of [a,s]){
   assert.match(source,/activateBackground[\s\S]*?BackgroundReview/);
   assert.match(source,/backgroundEnabled/);
   assert.match(source,/beginBackgroundIssue\([\s\S]*?root(?:\?|)\.cancel\(\)/);
   assert.match(source,/ownerContext=([\s\S]*?)resolve\(\)[\s\S]*?matches\(final(?:Context)?,ownerContext,[\s\S]*?claimExecutionOwner/);
   assert.match(source,/sequence\.isActive[^\n]*?throw/);
   assert.match(source,/commitIssue\([\s\S]*?committedCookie=[\s\S]*?sha256\(committedCookie\)[\s\S]*?claimExecutionOwner\([\s\S]*?requireLive\(\)[\s\S]*?executionOwnerCurrent[\s\S]*?accepted=true/);
   assert.doesNotMatch(source,/readCaptured\(|sendSnapshot\(|sendStatus\(|enableBackgroundDelivery|WorkManager/);
 }
 const reader=read(android+'StepsReader.kt');
 const background=reader.slice(reader.indexOf('fun backgroundActivationReadable'),reader.indexOf('// Native platform half'));
 assert.match(background,/StepsBackgroundReadGate.allowed/);
 assert.match(background,/FEATURE_READ_HEALTH_DATA_IN_BACKGROUND/);
 assert.match(background,/PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted/);
 assert.match(background,/granted.containsAll\(permissions\)/);
 assert.match(a,/review != null && !reader.backgroundActivationReadable/);
 assert.match(s,/review != nil && !UIApplication.shared.isProtectedDataAvailable/);
 assert.match(read('../ios/project.yml'),/DoctorCoachStepsBackgroundActivation: "\$\(DOCTORCOACH_STEPS_BACKGROUND_ACTIVATION\)"/);
 // Existing native grant-test UI must not acquire a background owner.
 for(const p of [android+'MainActivity.kt',android+'StepsActivationUI.kt',ios+'DoctorCoachApp.swift',ios+'StepsActivationUI.swift']){
   assert.doesNotMatch(read(p),/activateBackground\(|reviewBackground\(|claimExecutionOwner\(/);
 }
});
