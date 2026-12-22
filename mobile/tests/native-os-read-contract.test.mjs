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
   assert.match(body,/completeRead/);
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
