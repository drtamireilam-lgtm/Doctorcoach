import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios=read('../ios/DoctorCoach/StepsReader.swift');
const android=read('../android/app/src/main/java/com/doctorcoach/mobile/StepsReader.kt');
test('dormant native reader claims a vault-bound ticket and reads only captured windows',()=>{
 for(const src of [ios,android]) {
   const body=src.slice(src.indexOf('func readCaptured')>=0?src.indexOf('func readCaptured'):src.indexOf('fun readCaptured'));
   assert.match(body,/checkSnapshotRead/);
   assert.match(body,/ticket\.windows/);
   assert.match(body,/ticket\.queryEnd/);
   assert.match(body,/vault\.completeSnapshotRead/);
   assert.match(body,/noReadableData|NO_READABLE_DATA/);
   assert.doesNotMatch(body,/Instant\.now\(|TimeZone\.current|ZoneId\.systemDefault|requestAuthorization|enableBackgroundDelivery|sendSnapshot|sendStatus|observe\(/);
 }
 assert.match(ios,/HKError\.Code\.errorNoData/);
 assert.match(ios,/HKError\.Code\.errorDatabaseInaccessible/);
 assert.match(ios,/integerCount/);
 assert.match(android,/authorized\(\)[\s\S]*?PERMISSION_REQUIRED/);
 assert.match(android,/StepsRecord\.COUNT_TOTAL/);
});
test('captured read is not wired into background or the WebViews; stale pipeline is checked first',()=>{
 for(const [dir,ext,shell] of [['../ios/DoctorCoach/','swift','DoctorCoachApp.swift'],['../android/app/src/main/java/com/doctorcoach/mobile/','java','MainActivity.kt']]){
  const vault=read(dir+'StepsGrantVault.'+ext);
  const method=vault.slice(vault.indexOf('checkSnapshotRead'));
  assert.match(method,/pipeline[\s\S]*?snapshotRetry\(/);
  assert.match(method,/claimRead/);
  assert.match(method,/readLive/);
  assert.doesNotMatch(read(dir+shell),/readCaptured|checkSnapshotRead/);
 }
});
test('captured iOS reader can use the shared monotonic clock without hopping to the transport actor',()=>{
 const http=read('../ios/DoctorCoach/StepsContextHTTP.swift');
 const tls=read('./StepsContextHTTPTest.swift');
 assert.match(http,/@MainActor final class StepsContextHTTP/);
 assert.match(http,/nonisolated static func snapshotMono\(\) -> Int64 \{ Int64\(ProcessInfo\.processInfo\.systemUptime \* 1000\) \}/);
 assert.match(tls,/nonisolated static func capturedReadClock\(\) -> Int64 \{ StepsContextHTTP\.snapshotMono\(\) \}/);
 assert.match(tls,/Task\.detached \{ capturedReadClock\(\) \}/);
});
test('captured OS reads abandon on bounded timeout instead of turning a late callback into a status or snapshot',()=>{
 const swift=ios.slice(ios.indexOf('func readCaptured'));
 const kotlin=android.slice(android.indexOf('fun readCaptured'));
 assert.match(swift,/StepsBoundedQuery<Double\?>\.run/);
 assert.match(swift,/store\.stop\(query\)/);
 assert.match(swift,/StepsBoundedQuery<Double\?>\.Failure\.timedOut[\s\S]*?return abandon\(\)/);
 assert.match(kotlin,/StepsBoundedRead\.call \{ authorized\(\) \}/);
 assert.match(kotlin,/StepsBoundedRead\.call \{[\s\S]*?client\.aggregate/);
 assert.match(kotlin,/catch \(_: StepsBoundedRead\.TimedOut\) \{[\s\S]*?return abandon\(\)/);
});
test('the bounded SDK adapters have independent host behavior gates on both CI platforms',()=>{
 const swift=read('../ios/DoctorCoach/StepsBoundedQuery.swift');
 const kotlin=read('../android/app/src/main/java/com/doctorcoach/mobile/StepsBoundedRead.kt');
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(swift,/withTaskCancellationHandler/);
 assert.match(swift,/queue\.asyncAfter\(deadline: deadline\)/);
 assert.match(swift,/guard !finished, let next = continuation/);
 assert.match(swift,/if abort \{ stopAction\?\(\) \}/);
 assert.match(kotlin,/withTimeoutOrNull\(milliseconds\) \{ Completed\(block\(\)\) \}/);
 assert.match(kotlin,/ensureActive\(\)/);
 assert.match(workflow,/swiftc .*StepsBoundedQuery.swift .*StepsBoundedQueryTest.swift/);
 assert.match(workflow,/testDebugUnitTest --tests com.doctorcoach.mobile.StepsBoundedReadTest/);
});

test('background captured reads fail closed without OS eligibility and do not change foreground permission requests',()=>{
 const kotlin=android.slice(android.indexOf('fun readCaptured'));
 const swift=ios.slice(ios.indexOf('func readCaptured'));
 const androidForeground=android.slice(0,android.indexOf('// Dormant native-only adapter'));
 const iosForeground=ios.slice(0,ios.indexOf('// Dormant native-only adapter'));
 assert.match(kotlin,/StepsBackgroundReadGate\.allowed/);
 assert.match(kotlin,/HealthConnectFeatures\.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND/);
 assert.match(kotlin,/HealthConnectFeatures\.FEATURE_STATUS_AVAILABLE/);
 assert.match(kotlin,/HealthPermission\.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND/);
 assert.match(kotlin,/if \(!eligible\(\)\) return abandon\(\)[\s\S]*?client\.aggregate/);
 assert.match(kotlin,/client\.aggregate[\s\S]*?if \(!eligible\(\)\) return abandon\(\)[\s\S]*?counts\.add/);
 assert.match(kotlin,/if \(!eligible\(\)\) return abandon\(\)[\s\S]*?vault\.completeSnapshotRead/);
 assert.match(kotlin,/if \(!eligible\(\) \|\| !current\(\)\) return abandon\(\)[\s\S]*?CapturedResult\.Status\(vault\.prepareSnapshotStatus/);
 assert.match(swift,/MainActor\.run \{ UIApplication\.shared\.isProtectedDataAvailable \}/);
 assert.match(swift,/guard await eligible\(\) else \{ return abandon\(\) \}[\s\S]*?HKStatisticsQuery/);
 assert.match(swift,/HKStatisticsQuery[\s\S]*?guard await eligible\(\) else \{ return abandon\(\) \}[\s\S]*?counts\.append/);
 assert.match(swift,/guard await eligible\(\) else \{ return abandon\(\) \}[\s\S]*?vault\.completeSnapshotRead/);
 assert.match(swift,/guard await eligible\(\), !Task\.isCancelled else \{ return abandon\(\) \}[\s\S]*?\.status\(try vault\.prepareSnapshotStatus/);
 assert.doesNotMatch(androidForeground,/PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND|StepsBackgroundReadGate/);
 assert.doesNotMatch(iosForeground,/isProtectedDataAvailable/);
});

test('Android eligibility probe is fresh, bounded, and exercised by independent host coroutine tests',()=>{
 const gate=read('../android/app/src/main/java/com/doctorcoach/mobile/StepsBackgroundReadGate.kt');
 const host=read('../android/app/src/test/java/com/doctorcoach/mobile/StepsBoundedReadTest.kt');
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(gate,/current\(\) &&\s*StepsBoundedRead\.call \{ feature\(\) \} &&\s*current\(\) &&\s*StepsBoundedRead\.call \{ permission\(\) \} &&\s*current\(\) &&\s*StepsBoundedRead\.call \{ feature\(\) \} &&\s*current\(\)/);
 assert.match(gate,/catch \(cancelled: CancellationException\) \{\s*throw cancelled/);
 assert.match(host,/backgroundEligibilityDoesNotInheritForegroundPermission/);
 assert.match(host,/backgroundEligibilityPropagatesCancellation/);
 assert.match(workflow,/testDebugUnitTest --tests com.doctorcoach.mobile.StepsBoundedReadTest/);
});

test('native reader completion and abandonment are vault-owned and stale tickets are fenced before storage/clock checks',()=>{
 for(const [dir,ext,src] of [['../ios/DoctorCoach/','swift',ios],['../android/app/src/main/java/com/doctorcoach/mobile/','java',android]]){
  const vault=read(dir+'StepsGrantVault.'+ext);
  const pipeline=read(dir+'StepsSnapshotRetry.'+ext);
  const method=vault.slice(vault.indexOf('checkSnapshotRead'),vault.indexOf('completeSnapshotRead'));
  assert.match(method,/pipeline\.canCheckRead[\s\S]*?snapshotRetry\(/);
  assert.match(pipeline,/canCheckRead[\s\S]*?pending\s*==\s*null|canCheckRead[\s\S]*?pending\s*==\s*nil/);
  assert.match(src,/vault\.completeSnapshotRead/);
  assert.match(src,/vault\.failSnapshotRead/);
  assert.doesNotMatch(src,/pipeline\.(completeRead|readFailed)\(/);
  const finish=vault.slice(vault.indexOf('completeSnapshotRead'),vault.indexOf('failSnapshotRead'));
  assert.match(finish,/checkSnapshotRead[\s\S]*?pipeline\.completeRead/);
  const fail=vault.slice(vault.indexOf('failSnapshotRead'),vault.indexOf('class SnapshotDispatch'));
  assert.match(fail,/pipeline\.canCheckRead[\s\S]*?pipeline\.readFailed[\s\S]*?pipeline\.isClosed[\s\S]*?invalidate/);
 }
});

test('terminal read status is claimed, reserved through the vault and never a naked status from a suspended read',()=>{
 for(const [dir,ext,src] of [['../ios/DoctorCoach/','swift',ios],['../android/app/src/main/java/com/doctorcoach/mobile/','java',android]]){
  const vault=read(dir+'StepsGrantVault.'+ext);
  const retry=read(dir+'StepsSnapshotRetry.'+ext);
  const reserve=vault.slice(vault.indexOf('prepareSnapshotStatus'),vault.indexOf('failSnapshotRead'));
  assert.match(reserve,/checkSnapshotRead[\s\S]*?claim(?::false|,false)|checkSnapshotRead[^\n]*?,false/);
  assert.match(reserve,/pipeline\.beginStatus/);
  assert.match(reserve,/pipeline\.isClosed\(\)[\s\S]*?invalidate/);
  assert.match(retry.slice(retry.indexOf('beginStatus')),/readerClaimed/);
  assert.match(src,/vault\.prepareSnapshotStatus/);
  assert.doesNotMatch(src,/pipeline\.beginStatus\(/);
 }
 assert.match(android,/class Status\(val attempt: StepsSnapshotRetry\.Attempt\)/);
 assert.match(ios,/case status\(StepsSnapshotRetry\.Attempt\)/);
});

test('captured readers and dispatch probes require exact activation owner and live native task/consent',()=>{
 for(const [dir,ext,src] of [['../ios/DoctorCoach/','swift',ios],['../android/app/src/main/java/com/doctorcoach/mobile/','java',android]]){
  const vault=read(dir+'StepsGrantVault.'+ext);
  assert.match(vault,/class ExecutionOwner/);
  const claim=vault.slice(vault.indexOf(' claimExecutionOwner('),vault.indexOf(' executionOwnerCurrent('));
  assert.match(claim,/issue\.activation/);
  assert.ok(claim.indexOf('issue.activation')<claim.indexOf('snapshotRetry('));
  const stop=vault.slice(vault.indexOf(' stopExecutionOwner('),vault.indexOf('// Identity first:')>=0?vault.indexOf('// Identity first:'):vault.indexOf('// Reject a stale pipeline'));
  assert.match(stop,/executionOwnerCurrent/);
  assert.match(stop,/invalidate/);
  for(const method of ['backgroundDispatchEligible','readCaptured']){
   const part=src.slice(src.indexOf(' '+method+'('));
   assert.match(part,/owner:\s*StepsGrantVault\.ExecutionOwner/);
   assert.match(part,/execution:\s*StepsContextCancellation\.ExecutionLease/);
   assert.match(part,/consentCurrent/);
   assert.match(part,/vault\.executionOwnerCurrent/);
   assert.match(part,/execution\.isCancelled/);
  }
  const captured=src.slice(src.indexOf(' readCaptured('));
  assert.match(captured,/owner\.scope/);
  assert.match(captured,/owner\.pipeline/);
  assert.match(captured,/ownerLive\(\)[\s\S]*?vault\.checkSnapshotRead[\s\S]*?ownerLive\(\)/);
 }
});
