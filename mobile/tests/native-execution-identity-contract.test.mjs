import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('only the exact HealthKit scheduler owns background registration; foreground invalidation cannot disable delivery',()=>{
 const reader=read(ios+'StepsReader.swift'),shell=read(ios+'DoctorCoachApp.swift');
 assert.doesNotMatch(reader,/HKObserverQuery|enableBackgroundDelivery|disableBackgroundDelivery/);
 assert.doesNotMatch(shell,/reader\.stop\(\)/);
 assert.match(shell,/foregroundTask\?\.cancel\(\)/);
 assert.match(read(ios+'StepsHealthObserverScheduler.swift'),/fence\.beginDisable/);
});
test('native activation hands the scheduler a typed independently revalidated local session identity',()=>{
 for(const [dir,vext,ext,scheduler] of [[ios,'swift','swift','StepsHealthObserverScheduler.swift'],[android,'java','kt','StepsWakeJobService.kt']]){
  const vault=read(dir+'StepsGrantVault.'+vext);
  assert.match(vault,/observeExecutionSession[\s\S]*?executionOwnerCurrent[\s\S]*?sessionHash[\s\S]*?invalidate/);
  const identity=read(dir+'StepsExecutionIdentity.'+ext);
  assert.match(identity,/StepsContextPolicy\.soleCookie/);
  assert.match(identity,/StepsClaimCodec\.sha256/);
  assert.match(identity,/vault\.observeExecutionSession/);
  assert.match(identity,/StepsBounded/);
  assert.doesNotMatch(identity,/URLSession|OkHttp|evaluateJavaScript|evaluateJavascript|SharedPreferences|UserDefaults/);
  const transport=read(dir+'StepsActivationTransport.'+ext);
  assert.match(transport,/activateBackground[\s\S]*?StepsExecutionIdentity/);
  assert.match(transport,/StepsExecutionIdentity[\s\S]*?\.current\(/);
  const runner=read(dir+'StepsExecutionRunner.'+ext);
  assert.match(runner,/identity:\s*StepsExecutionIdentity/);
  assert.match(runner,/identity\.current\([\s\S]*?takeExecutionWork/);
  assert.match(runner,/backgroundDispatchEligible[\s\S]*?identity\.current\(/);
  assert.match(runner,/readCaptured[\s\S]*?identityCurrent/);
  const reader=read(dir+'StepsReader.'+ext);
  assert.match(reader,/readCaptured[\s\S]*?identityCurrent[\s\S]*?identityCurrent\(\)/);
  const os=read(dir+scheduler);
  assert.match(os,/identity:\s*StepsExecutionIdentity/);
  assert.match(os,/identity\.belongsTo\(/);
  assert.match(os,/StepsExecutionRunner\(\)\.run\([\s\S]*?identity/);
 }
 assert.match(read(ios+'StepsExecutionIdentity.swift'),/cookiesDidChange[\s\S]*?stopExecutionOwner/);
 assert.match(read(android+'StepsExecutionIdentity.kt'),/CookieManager\.getInstance\(\)\.getCookie/);
});
