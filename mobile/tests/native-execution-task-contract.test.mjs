import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root='../';
const ios='ios/DoctorCoach/',android='android/app/src/main/java/com/doctorcoach/mobile/';
const read=p=>readFileSync(new URL(root+p,import.meta.url),'utf8');
test('background wake has an exact single-use task slot and retries staged bytes before a fresh read',()=>{
 for(const [dir,ext] of [[ios,'swift'],[android,'java']]){
  const v=read(dir+'StepsGrantVault.'+ext),p=read(dir+'StepsSnapshotRetry.'+ext);
  assert.match(v,/class ExecutionTask/);
  assert.match(v,/beginExecutionTask[\s\S]*?executionOwnerCurrent[\s\S]*?Sequence[\s\S]*?executionTask[\s\S]*?\.arm/);
  assert.match(v,/takeExecutionWork[\s\S]*?hasStagedSnapshot[\s\S]*?beginAttempt[\s\S]*?beginRead/);
  assert.match(v,/finishExecutionTask[\s\S]*?taskQuiescent/);
  assert.match(v,/stopExecutionTask/);
  assert.match(p,/hasStagedSnapshot/);
  assert.match(p,/taskQuiescent/);
 }
});
test('native wake driver composes captured read, status and same-revision retry without enabling either shell',()=>{
 for(const [dir,ext,app] of [[ios,'swift','DoctorCoachApp.swift'],[android,'kt','MainActivity.kt']]){
  const runner=read(dir+'StepsExecutionRunner.'+ext);
  assert.match(runner,/StepsActivationTransport.backgroundEnabled/);
  assert.match(runner,/beginExecutionTask/);
  assert.match(runner,/executionTaskCurrent/);
  assert.match(runner,/takeExecutionWork/);
  assert.match(runner,/readCaptured/);
  assert.match(runner,/takeExecutionSend/);
  assert.match(runner,/backgroundDispatchEligible/);
  assert.match(runner,/sendSnapshot/);
  assert.match(runner,/sendStatus/);
  assert.match(runner,/finishExecutionTask/);
  assert.match(runner,/stopExecutionTask/);
  assert.match(runner,/osStop.cancel\(\)/);
  assert.doesNotMatch(runner,/WebView|evaluateJavaScript|requestAuthorization|permissionLauncher/);
  assert.doesNotMatch(read(dir+app),/StepsExecutionRunner/);
 }
});
