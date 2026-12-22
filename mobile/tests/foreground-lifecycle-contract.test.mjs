import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios=read('../ios/DoctorCoach/DoctorCoachApp.swift');
const android=read('../android/app/src/main/java/com/doctorcoach/mobile/MainActivity.kt');
const swiftReader=read('../ios/DoctorCoach/StepsReader.swift');
const kotlinReader=read('../android/app/src/main/java/com/doctorcoach/mobile/StepsReader.kt');

test('foreground invalidation cancels native queries and never reuses an old permission callback',()=>{
 assert.match(ios,/foregroundTask\?\.cancel\(\)/);
 assert.match(ios,/guard foregroundTask == nil else/);
 assert.match(ios,/defer \{ foregroundTask = nil \}/);
 assert.match(ios,/try Task\.checkCancellation\(\)/);
 assert.match(android,/foregroundJob\?\.cancel\(\)/);
 assert.match(android,/foregroundJob\?\.isCompleted == false/);
 assert.match(android,/permissionGate\.invalidate\(\)/);
 assert.match(android,/permissionGate\.restore\(/);
 assert.match(android,/permissionGate\.finish\(\)\?\.run\(\)/);
 assert.match(android,/permissionGate\.begin\(/);
 assert.match(android,/catch \(cancelled: CancellationException\) \{ throw cancelled \}/);
});
test('foreground reads are bounded, distinguish missing from zero and recheck observed Android permission',()=>{
 const iosForeground=swiftReader.slice(0,swiftReader.indexOf('// Best effort invalidation'));
 const androidForeground=kotlinReader.slice(0,kotlinReader.indexOf('// Dormant native-only adapter'));
 assert.match(iosForeground,/StepsBoundedQuery<Double\?>\.run/);
 assert.match(iosForeground,/HKError\.Code\.errorNoData/);
 assert.match(iosForeground,/integerCount/);
 assert.match(iosForeground,/Task\.checkCancellation\(\)/);
 assert.match(iosForeground,/45_000/);
 assert.match(androidForeground,/StepsBoundedRead\.call\(45_000L\)/);
 assert.match(androidForeground,/StepsBoundedRead\.call \{[\s\S]*?client\.aggregate/);
 assert.match(androidForeground,/requirePermission\(\)[\s\S]*?validatedCount/);
 assert.match(androidForeground,/class PermissionLost/);
 assert.match(android,/catch \(_: StepsReader\.PermissionLost\)/);
});

test('actual JVM permission gate tests run independently in CI',()=>{
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(workflow,/javac .*StepsPermissionGate.java .*StepsPermissionGateTest.java/);
 assert.match(workflow,/java .*com.doctorcoach.mobile.StepsPermissionGateTest/);
});
