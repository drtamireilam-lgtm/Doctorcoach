import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('Android one-shot OS job uses only an opaque wake nonce, not a persisted grant or page identity',()=>{
 assert.ok(existsSync(new URL(android+'StepsWakeJobService.kt',import.meta.url)));
 const job=read(android+'StepsWakeJobService.kt');
 const manifest=read('../android/app/src/main/AndroidManifest.xml');
 assert.match(manifest,/<service[^>]+\.StepsWakeJobService[^>]+android:permission="android.permission.BIND_JOB_SERVICE"/);
 assert.match(job,/StepsActivationTransport.backgroundEnabled/);
 assert.match(job,/\.setPersisted\(false\)/);
 assert.match(job,/putString\(NONCE,\s*ticket\.nonce\)/);
 assert.match(job,/override fun onStartJob/);
 assert.match(job,/registry\.claim\(/);
 assert.match(job,/StepsExecutionRunner\(\)\.run\(/);
 assert.match(job,/override fun onStopJob[\s\S]*?registry\.stopClaim\(/);
 assert.match(job,/registry\.finish\([\s\S]*?jobFinished\(/);
 assert.doesNotMatch(job,/CookieManager|WebView|SharedPreferences|setPeriodic|requestPermissions|setPersisted\(true\)/);
 assert.doesNotMatch(read(android+'MainActivity.kt'),/StepsWakeJobService|StepsJobScheduler/);
});
test('HealthKit observer completion is exact and iOS expiration cancels the real Task and the wake root',()=>{
 const ios='../ios/DoctorCoach/';
 assert.ok(existsSync(new URL(ios+'StepsHealthObserverScheduler.swift',import.meta.url)));
 const scheduler=read(ios+'StepsHealthObserverScheduler.swift');
 assert.match(scheduler,/StepsActivationTransport.backgroundEnabled/);
 assert.match(scheduler,/HKObserverQuery\(/);
 assert.match(scheduler,/enableBackgroundDelivery\(for:[\s\S]*?frequency:\s*\.hourly/);
 assert.match(scheduler,/disableBackgroundDelivery\(/);
 assert.match(scheduler,/StepsObserverCompletion/);
 assert.match(scheduler,/beginBackgroundTask\(/);
 assert.match(scheduler,/endBackgroundTask\(/);
 assert.match(scheduler,/StepsExecutionRunner\(\)\.run\(/);
 assert.match(scheduler,/wake\.root\.cancel\(\)[\s\S]*?wake\.task\?\.cancel\(\)/);
 assert.doesNotMatch(scheduler,/WKWebView|requestAuthorization|UserDefaults|evaluateJavaScript/);
 assert.doesNotMatch(read(ios+'DoctorCoachApp.swift'),/StepsHealthObserverScheduler[^\n]*\.start\(/);
});

test('iOS orphaned HealthKit delivery is reconciled before arming and a failed disable cannot authorize a replacement',()=>{
 const ios='../ios/DoctorCoach/';
 const scheduler=read(ios+'StepsHealthObserverScheduler.swift');
 const shell=read(ios+'DoctorCoachApp.swift');
 const fence=read(ios+'StepsObserverRegistrationFence.swift');
 assert.match(shell,/didFinishLaunchingWithOptions[\s\S]*?StepsHealthObserverScheduler\.shared\.reconcileColdLaunch\(\)/);
 assert.match(scheduler,/func reconcileColdLaunch\([\s\S]*?StepsActivationTransport\.backgroundEnabled[\s\S]*?fence\.beginStartupCleanup\(\)[\s\S]*?disableBackgroundDelivery\([\s\S]*?fence\.finishStartupCleanup/);
 assert.match(scheduler,/func start\([\s\S]*?fence\.reserveRegistration\(\)[\s\S]*?HKObserverQuery\(/);
 assert.match(scheduler,/func disable\([\s\S]*?fence\.beginDisable\([\s\S]*?disableBackgroundDelivery\([\s\S]*?fence\.finishDisable/);
 assert.match(fence,/case needsCleanup/);
 assert.match(fence,/success \? \.ready : \.needsCleanup/);
 assert.doesNotMatch(fence,/import HealthKit|UserDefaults|Keychain/);
 assert.doesNotMatch(shell,/StepsHealthObserverScheduler[^\n]*\.start\(/);
});

test('exact execution owner retirement notifies the OS scheduler even when no wake is active',()=>{
 const ios='../ios/DoctorCoach/', a=android;
 const swiftVault=read(ios+'StepsGrantVault.swift'), javaVault=read(a+'StepsGrantVault.java');
 const swift=read(ios+'StepsHealthObserverScheduler.swift'), kotlin=read(a+'StepsWakeJobService.kt');
 assert.match(swiftVault,/let retirement\s*=\s*StepsContextCancellation\(\)/);
 assert.match(javaVault,/retirement\s*=\s*new StepsContextCancellation\(\)/);
 assert.match(swiftVault,/func invalidateLocked\([\s\S]*?retired\?\.retirement\.cancel\(\)/);
 assert.match(javaVault,/void invalidate\(\)[\s\S]*?retired\.retirement\.cancel\(\)/);
 assert.match(swift,/owner\.retirement\.observe\(/);
 assert.match(swift,/owner\.retirement\.removeObserver\(/);
 assert.match(kotlin,/owner\.retirement\.observe\s*\{/);
 assert.match(kotlin,/owner\.retirement\.removeObserver\(/);
 assert.match(kotlin,/registry\.stop\(ticket\)/);
 assert.match(kotlin,/registry\.stopClaim\(exact\.claim\)[\s\S]*?RELEASE_REQUIRED/);
 assert.doesNotMatch(swift,/\.retirement\.attach\(/);
 assert.doesNotMatch(kotlin,/\.retirement\.attach\(/);
});

test('the exact confirmed HealthKit registration requests one initial wake without inventing an OS notification',()=>{
 const source=read('../ios/DoctorCoach/StepsHealthObserverScheduler.swift');
 const enabled=source.slice(source.indexOf('private func enabled('),source.indexOf('func requestForegroundRefresh('));
 assert.match(enabled,/guard registration === exact, exact\.enabling else \{return\}/);
 assert.match(enabled,/exact\.enabling=false/);
 assert.match(enabled,/if exact\.stopped\.isCancelled \{disable\(exact\); return\}/);
 assert.match(enabled,/if !success \|\| !exact\.live\(\) \{[\s\S]*?cancel\(exact\)[\s\S]*?exact\.onOutcome\(\.releaseRequired\)[\s\S]*?return[\s\S]*?\}/);
 assert.match(enabled,/receive\(exact,completion:StepsObserverCompletion\(\{\}\),failed:false\)/);
 const receive=source.slice(source.indexOf('private func receive('));
 assert.match(receive,/!exact\.enabling[\s\S]*?guard !failed, exact\.live\(\)[\s\S]*?guard exact\.wake == nil/);
 assert.match(receive,/beginBackgroundTask[\s\S]*?StepsExecutionRunner\(\)\.run\(/);
 assert.equal((enabled.match(/receive\(exact,completion:StepsObserverCompletion\(\{\}\),failed:false\)/g)||[]).length,1);
});

test('iOS foreground return requests an owned single wake after the exact permission/account recheck, including staged retries',()=>{
 const source=read('../ios/DoctorCoach/StepsHealthObserverScheduler.swift');
 const ui=read('../ios/DoctorCoach/StepsBackgroundConsentUI.swift');
 const resume=ui.slice(ui.indexOf('func becameActive('),ui.indexOf('private func remaining('));
 assert.match(resume,/guard self\.operation === exact,!Task\.isCancelled,\s*UIApplication\.shared\.applicationState == \.active else \{return\}/);
 assert.match(resume,/guard readable,live\(\) else \{self\.cancel\(\);return\}/);
 assert.match(resume,/StepsHealthObserverScheduler\.shared\.requestForegroundRefresh\(registration\)/);
 const refresh=source.slice(source.indexOf('func requestForegroundRefresh('),source.indexOf('func cancel(_ exact:'));
 assert.match(refresh,/guard UIApplication\.shared\.applicationState == \.active,\s*registration === exact, !exact\.enabling, !exact\.stopped\.isCancelled else \{return\}/);
 assert.match(refresh,/receive\(exact,completion:StepsObserverCompletion\(\{\}\),failed:false\)/);
 const receive=source.slice(source.indexOf('private func receive('));
 assert.match(receive,/guard !failed, exact\.live\(\)[\s\S]*?guard exact\.wake == nil[\s\S]*?StepsExecutionRunner\(\)\.run\(/);
 const vault=read('../ios/DoctorCoach/StepsGrantVault.swift');
 assert.match(vault,/if p\.hasStagedSnapshot\(\) \{[\s\S]*?p\.beginAttempt\(wall:wall,mono:mono\)[\s\S]*?return \.wait[\s\S]*?return \.read\(/);
});

test('iOS foreground recovery evaluates the UI predicate only on the main actor',()=>{
 const ui=read('../ios/DoctorCoach/StepsBackgroundConsentUI.swift');
 const resume=ui.slice(ui.indexOf('func becameActive('),ui.indexOf('private func remaining('));
 // Xcode rejected the unisolated nested function accessing operation/current/remaining/UIApplication.
 // This source check complements (not replaces) the actual iOS compile gate.
 assert.match(resume,/resumeProbe=Task \{\s*@MainActor \[weak self,weak exact\] in/);
 assert.match(resume,/let live:\s*@MainActor \(\) -> Bool = \{[\s\S]*?self\.operation === exact && !Task\.isCancelled && self\.current\(\) && self\.remaining\(exact\)>0 &&\s*UIApplication\.shared\.isProtectedDataAvailable/);
 assert.match(resume,/if live\(\),await registration\.identity\.current\(\),live\(\),\s*try await registration\.reader\.hasReadableSteps\(\),live\(\),\s*await registration\.identity\.current\(\),live\(\)/);
 assert.match(resume,/guard self\.operation === exact,!Task\.isCancelled,\s*UIApplication\.shared\.applicationState == \.active else \{return\}\s*guard readable,live\(\) else \{self\.cancel\(\);return\}/);
});
