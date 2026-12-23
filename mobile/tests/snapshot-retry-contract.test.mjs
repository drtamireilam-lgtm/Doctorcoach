import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const platforms=[
 ['../ios/DoctorCoach/','swift','DoctorCoachApp.swift'],
 ['../android/app/src/main/java/com/doctorcoach/mobile/','java','MainActivity.kt'],
];
test('native retry is vault-owned and dormant, never a persisted health queue or web bridge',()=>{
 for(const [dir,ext,shell] of platforms){
   const retry=read(dir+'StepsSnapshotRetry.'+ext);
   const vault=read(dir+'StepsGrantVault.'+ext);
   assert.match(vault,/StepsSnapshotRetry/);
   assert.match(vault,/authorizeSnapshotDispatch/);
   assert.match(vault,/snapshotRetry[\s\S]*?\.close\(\)/i);
   assert.match(vault,/originHash[\s\S]*?bodyFor/);
   assert.match(retry,/300000/);
   assert.match(retry,/retryableFailure/);
   assert.match(retry,/acknowledge/);
   assert.match(retry,/clearSlot/);
   assert.doesNotMatch(retry,/URLSession|OkHttp|HttpURLConnection|FileOutputStream|UserDefaults|SharedPreferences|Keychain|HealthKit\b.*import|evaluateJavaScript|evaluateJavascript|WorkManager/);
   assert.doesNotMatch(read(dir+shell),/StepsSnapshotRetry|authorizeSnapshotDispatch|\/api\/native-steps\/snapshot/);
 }
});
test('native CI executes host retry and validates actual emitted bytes with the backend parser',()=>{
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 for(const ext of ['java','swift']) assert.match(workflow,new RegExp('StepsSnapshotRetryTest\\.'+ext));
 assert.match(workflow,/verify-native-snapshot\.mjs healthkit/);
 assert.match(workflow,/verify-native-snapshot\.mjs health_connect/);
});

test('vault-invalidated snapshot attempts cancel the exact in-flight or late transport',()=>{
 for(const [dir,ext] of platforms) {
   const retry=read(dir+'StepsSnapshotRetry.'+ext);
   assert.match(retry,/StepsContextCancellation/);
   assert.match(retry,/flight[\s\S]*?cancellation/);
   assert.match(retry,/clearSlot[\s\S]*?\.cancel\(\)/);
   assert.match(retry,/retryableFailure[\s\S]*?\.cancel\(\)/);
 }
});

test('snapshot HTTPS is exact-path, capability-only and dormant; TLS tests verify retry identity',()=>{
 const ios=read('../ios/DoctorCoach/StepsContextHTTP.swift');
 const android=read('../android/app/src/main/java/com/doctorcoach/mobile/StepsContextHTTP.kt');
 for(const source of [ios,android]) {
   assert.match(source,/sendSnapshot/);
   assert.match(source,/authorizeSnapshotDispatch/);
   assert.match(source,/\/api\/native-steps\/snapshot/);
   assert.match(source,/32768/);
   assert.match(source,/attempt\.cancellation/);
   assert.match(source,/retrySnapshot/);
   assert.match(source,/acknowledge/);
   assert.match(source,/Retry-After/);
 }
 assert.match(android,/override fun isOneShot\(\) = true/);
 assert.match(android,/postBytes\("\/api\/native-steps\/snapshot", null, bearer, bytes, attempt\.cancellation\)/);
 assert.match(ios,/post\(path:"\/api\/native-steps\/snapshot",cookie:nil,bearer:bearer/);
 const fixture=read('./context_tls_fixture.py');
 assert.match(fixture,/raw == snapshot_bodies\[case\]/);
 assert.match(fixture,/2048 < len\(raw\) <= 32768/);
 for (const name of ['snapshot_ok','snapshot_retry','snapshot_wrong_ack','snapshot_redirect','snapshot_cookie',
       'snapshot_unauthorized','snapshot_conflict','snapshot_rate','snapshot_retry_after','snapshot_trailing','snapshot_cancel_early','snapshot_cancel_active']) {
   assert.ok(fixture.includes(name),name);
   assert.ok(read('./StepsContextHTTPTest.swift').includes(name),name);
   assert.ok(read('../android/app/src/test/java/com/doctorcoach/mobile/StepsContextHTTPTest.kt').includes(name),name);
 }
 for(const [dir,,shell] of platforms) assert.doesNotMatch(read(dir+shell),/sendSnapshot/);
});

test('terminal status uses last ACK, exact failed read and no snapshot retry or shell dispatch',()=>{
 for (const [dir,ext,shell] of platforms) {
   const retry=read(dir+'StepsSnapshotRetry.'+ext);
   const vault=read(dir+'StepsGrantVault.'+ext);
   const http=read(dir+'StepsContextHTTP.'+(ext==='java'?'kt':'swift'));
   assert.match(retry,/beginStatus/);
   assert.match(retry,/statusAttempt/);
   assert.match(retry,/revoked/);
   assert.match(vault,/retireStatus/);
   assert.match(http,/sendStatus/);
   assert.match(http,/\/api\/native-steps\/status/);
   assert.doesNotMatch(read(dir+shell),/sendStatus|beginStatus/);
 }
 assert.doesNotMatch(read('../ios/DoctorCoach/StepsSnapshotRetry.swift'),/permission-required|provider-required/);
});

test('native status HTTPS regression covers revision zero, after ACK and terminal failures',()=>{
 const fixture=read('./context_tls_fixture.py');
 for (const name of ['status_ok','status_after_ack','status_wrong_ack','status_conflict','status_retry_after','status_redirect','status_cookie','status_cancel_early','status_cancel_active']) {
   assert.ok(fixture.includes(name),name);
   assert.ok(read('./StepsContextHTTPTest.swift').includes(name),name);
   assert.ok(read('../android/app/src/test/java/com/doctorcoach/mobile/StepsContextHTTPTest.kt').includes(name),name);
 }
 assert.match(fixture,/expected_path in \(SNAPSHOT, STATUS\)/);
 assert.match(fixture,/status_after_ack=3, status_cancel_early=1/);
 assert.match(read('../android/app/src/main/java/com/doctorcoach/mobile/StepsContextHTTP.kt'),/\.post\(if \(snapshot \|\| status\)/);
});

test('native transport rechecks exact protected grant at ACK/retry and retires closed attempts without polling',()=>{
 for (const [dir,ext] of platforms) {
   const vault=read(dir+'StepsGrantVault.'+ext);
   const retry=read(dir+'StepsSnapshotRetry.'+ext);
   const http=read(dir+'StepsContextHTTP.'+(ext==='java'?'kt':'swift'));
   assert.match(vault,/checkSnapshotDispatch/);
   assert.match(vault,/acknowledgeSnapshot/);
   assert.match(vault,/retrySnapshot/);
   assert.match(vault,/failSnapshotAttempt/);
   assert.match(retry,/isClosed\(/);
   assert.match(http,/vault\.acknowledgeSnapshot/);
   assert.match(http,/vault\.retrySnapshot/);
   assert.match(http,/vault\.failSnapshotAttempt/);
   assert.doesNotMatch(http,/pipeline\.(acknowledge|retryableFailure|terminalFailure)\(/);
 }
});

test('dormant transport requires fresh execution eligibility for dispatch, ACK and retry',()=>{
 for(const [dir,ext,shell] of platforms){
   const http=read(dir+'StepsContextHTTP.'+(ext==='java'?'kt':'swift'));
   const reader=read(dir+'StepsReader.'+(ext==='java'?'kt':'swift'));
   assert.match(http,/sendSnapshot[\s\S]*?eligibility: (?:DispatchEligibility|StepsDispatchEligibility)/);
   assert.match(http,/sendStatus[\s\S]*?eligibility: (?:DispatchEligibility|StepsDispatchEligibility)/);
   assert.match(http,/requireDispatchEligibility[\s\S]*?eligibility\(.*current/);
   assert.match(http,/requireDispatchEligibility[\s\S]*?post(?:Bytes)?\([\s\S]*?requireDispatchEligibility[\s\S]*?vault\.acknowledgeSnapshot/);
   assert.match(http,/catch[\s\S]*?requireDispatchEligibility[\s\S]*?vault\.retrySnapshot/);
   assert.match(reader,/backgroundDispatchEligible/);
   assert.doesNotMatch(read(dir+shell),/sendSnapshot|sendStatus|backgroundDispatchEligible/);
 }
 const ios=read('../ios/DoctorCoach/StepsReader.swift');
 const android=read('../android/app/src/main/java/com/doctorcoach/mobile/StepsReader.kt');
 assert.match(ios,/backgroundDispatchEligible[\s\S]*?isProtectedDataAvailable[\s\S]*?hasReadableSteps\(/);
 assert.match(android,/backgroundDispatchEligible[\s\S]*?StepsBackgroundReadGate\.allowed[\s\S]*?includesCounts[\s\S]*?containsAll\(permissions\)/);
 const fixture=read('./context_tls_fixture.py');
 for(const name of ['snapshot_eligibility_denied','snapshot_eligibility_stale','snapshot_retry_eligibility_lost','snapshot_ack_eligibility_lost','status_eligibility_denied']){
   assert.ok(fixture.includes(name),name);
   assert.ok(read('./StepsContextHTTPTest.swift').includes(name),name);
   assert.ok(read('../android/app/src/test/java/com/doctorcoach/mobile/StepsContextHTTPTest.kt').includes(name),name);
 }
});

test('dormant sends require a distinct one-shot native lifecycle lease and cancel the exact socket',()=>{
 for (const [dir,ext,shell] of platforms) {
   const http=read(dir+'StepsContextHTTP.'+(ext==='java'?'kt':'swift'));
   const gate=read(dir+'StepsContextCancellation.'+ext);
   assert.match(gate,/class ExecutionLease/);
   assert.match(gate,/bind[\s\S]*?attach[\s\S]*?cancel/);
   assert.match(http,/sendSnapshot[\s\S]*?execution: StepsContextCancellation\.ExecutionLease/);
   assert.match(http,/sendStatus[\s\S]*?execution: StepsContextCancellation\.ExecutionLease/);
   assert.equal((http.match(/execution\.bind\(attempt\.cancellation\)/g)||[]).length,2);
   for (const send of ['sendSnapshot','sendStatus']) {
      const body=http.slice(http.indexOf(' '+send+'('));
      assert.ok(body.indexOf('vault.authorizeSnapshotDispatch(')<body.indexOf('execution.bind(attempt.cancellation)'),send);
   }
   assert.match(http,/requireDispatchEligibility[\s\S]*?execution\.(?:isCancelled\(\)|isCancelled)/);
   assert.doesNotMatch(read(dir+shell),/ExecutionLease|sendSnapshot|sendStatus/);
 }
 for (const name of ['snapshot_lease_ended','snapshot_lease_probe_ended','snapshot_lease_wrong_scope','snapshot_lease_reused','snapshot_lease_cancel_active','status_lease_cancel_active']) {
   assert.ok(read('./context_tls_fixture.py').includes(name),name);
   assert.ok(read('./StepsContextHTTPTest.swift').includes(name),name);
   assert.ok(read('../android/app/src/test/java/com/doctorcoach/mobile/StepsContextHTTPTest.kt').includes(name),name);
 }
});

test('stale dispatch reservation cannot touch the protected grant or cancel the actual sender',()=>{
 for(const [dir,ext] of platforms) {
   const vault=read(dir+'StepsGrantVault.'+ext);
   const reservation=vault.slice(vault.indexOf(' authorizeSnapshotDispatch('),vault.indexOf(' checkSnapshotDispatch('));
   assert.ok(reservation.indexOf('pipeline.canAuthorizeDispatch(')>=0);
   assert.ok(reservation.indexOf('pipeline.canAuthorizeDispatch(')<reservation.indexOf('snapshotRetry('));
   const http=read(dir+'StepsContextHTTP.'+(ext==='java'?'kt':'swift'));
   for(const method of ['sendSnapshot','sendStatus']) {
     const body=http.slice(http.indexOf(' '+method+'('),http.indexOf(method==='sendSnapshot'?' '+ 'sendStatus(':' transientNetwork('));
     // A rejected transport must never install a cancellation handler or
     // retire a reservation that belongs to a different sender.
     if(ext==='swift') {
       assert.ok(body.indexOf('vault.authorizeSnapshotDispatch(')<body.indexOf('withTaskCancellationHandler'));
       assert.ok(body.indexOf('vault.authorizeSnapshotDispatch(')<body.indexOf('vault.failSnapshotAttempt('));
     } else {
       assert.ok(body.indexOf('vault.authorizeSnapshotDispatch(')<body.indexOf('owned = true'));
       assert.equal((body.match(/vault\.failSnapshotAttempt\(/g)||[]).length,(body.match(/if \(owned\) vault\.failSnapshotAttempt\(/g)||[]).length);
     }
   }
 }
 for(const path of ['./StepsContextHTTPTest.swift','../android/app/src/test/java/com/doctorcoach/mobile/StepsContextHTTPTest.kt']){
   const testSource=read(path);
   assert.match(testSource,/duplicate snapshot/);
   assert.match(testSource,/duplicate status/);
   assert.match(testSource,/wrong snapshot kind/);
 }
});
