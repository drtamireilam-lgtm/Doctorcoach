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
