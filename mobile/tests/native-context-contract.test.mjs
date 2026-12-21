import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/';
const android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('native foreground context uses dedicated isolated network clients and exact endpoint',()=>{
 const a=read(android+'StepsContextTransport.kt'),s=read(ios+'StepsContextTransport.swift');
 assert.match(a,/BuildConfig\.APP_ORIGIN/);
 assert.match(a,/CookieJar\.NO_COOKIES/);
 assert.match(a,/\.authenticator\(Authenticator\.NONE\)/);
 assert.match(a,/\.proxyAuthenticator\(Authenticator\.NONE\)/);
 assert.match(a,/\.followRedirects\(false\)/);
 assert.match(a,/\.followSslRedirects\(false\)/);
 assert.match(a,/\.retryOnConnectionFailure\(false\)/);
 assert.match(a,/response\.request\.url\.toString\(\) != endpoint/);
 assert.match(a,/response\.headers\("Set-Cookie"\)\.isNotEmpty/);
 assert.match(a,/bytes\.size\(\)\+n > StepsContextPolicy\.MAX_BYTES/);
 assert.match(a,/CookieManager\.getInstance\(\)\.getCookie\(endpoint\)/);
 assert.match(s,/URLSessionConfiguration\.ephemeral/);
 assert.match(s,/config\.httpCookieStorage = nil/);
 assert.match(s,/config\.httpShouldSetCookies = false/);
 assert.match(s,/config\.urlCredentialStorage = nil/);
 assert.match(s,/completionHandler\(nil\)/);
 assert.match(s,/request\.httpShouldHandleCookies = false/);
 assert.match(s,/http\.url == endpoint/);
 assert.match(s,/http\.value\(forHTTPHeaderField: "Set-Cookie"\) == nil/);
 assert.match(s,/data\.count < StepsContextPolicy\.maxBytes/);
 assert.match(s,/websiteDataStore\.httpCookieStore\.allCookies\(\)/);
 assert.match(s,/isHTTPOnly:\$0\.isHTTPOnly/);
 for(const p of [a,s]){
   assert.doesNotMatch(p,/evaluateJavaScript|evaluateJavascript|addJavascriptInterface|UserDefaults|SharedPreferences|StepsGrantVault|StepsEnrollmentKey|StepsReader/);
 }
 for(const p of [read(android+'StepsContextPolicy.java'),read(ios+'StepsContextPolicy.swift')]){
   assert.match(p,/__Host-dc_session/);
   assert.match(p,/\/api\/native-steps\/context/);
   assert.match(p,/sha256/);
 }
});
test('context checks real native page epoch and detects inactive transitions; no bridge entrypoint is added',()=>{
 const a=read(android+'StepsContextTransport.kt'),s=read(ios+'StepsContextTransport.swift');
 assert.match(a,/Lifecycle\.Event\.ON_PAUSE/);
 assert.match(a,/Lifecycle\.State\.RESUMED/);
 assert.match(a,/cancellation\.cancel\(\)/);
 assert.match(a,/currentEpoch\(\)/);
 assert.match(a,/val captured = cookie\(\)[\s\S]*?fetch\(captured, cancellation\)[\s\S]*?val latest = cookie\(\)[\s\S]*?ticket\.accept\(latest/);
 assert.match(s,/UIApplication\.willResignActiveNotification/);
 assert.match(s,/UIApplication\.shared\.applicationState == \.active/);
 assert.match(s,/session\.invalidateAndCancel\(\)/);
 assert.match(s,/currentEpoch\(\)/);
 assert.match(s,/let captured = try await readCookie\(\)[\s\S]*?fetch\(endpoint: endpoint, cookie: captured, cancellation: cancellation\)[\s\S]*?let latest = try await readCookie\(\)[\s\S]*?ticket\.accept\(cookie: latest/);
 const wrapperA=read(android+'MainActivity.kt'),wrapperS=read(ios+'DoctorCoachApp.swift');
 for(const wrapper of [wrapperA,wrapperS]){
   // Only the private definition; no invocation from page or observer.
   assert.equal(wrapper.match(/resolveNativeStepsContext\(/g)?.length,1);
   assert.match(wrapper,/epoch == ticket && (?:self\.)?scope == account/);
   assert.doesNotMatch(wrapper,/\/api\/native-steps|StepsGrantVault|StepsEnrollmentKey/);
 }
});
test('native scope invalidation actively cancels context transport, including late attachment',()=>{
 const a=read(android+'StepsContextTransport.kt'),s=read(ios+'StepsContextTransport.swift');
 const aw=read(android+'MainActivity.kt'),sw=read(ios+'DoctorCoachApp.swift');
 for(const code of [read(android+'StepsContextCancellation.java'), read(ios+'StepsContextCancellation.swift')]){
   assert.match(code,/class StepsContextCancellation/);
   assert.match(code,/cancel/);
 }
 assert.match(aw,/fun invalidate\(\)[\s\S]*?contextCancellation\?\.cancel\(\)/);
 assert.match(sw,/func invalidate\(\)[\s\S]*?contextCancellation\?\.cancel\(\)/);
 assert.match(sw,/static func dismantleUIView[\s\S]*?coordinator\.invalidate\(\)/);
 assert.match(aw,/contextCancellation = cancellation[\s\S]*?resolve\(web, lifecycle, cancellation\)/);
 assert.match(sw,/contextCancellation = cancellation[\s\S]*?resolve\(web: activeWeb, cancellation: cancellation\)/);
 assert.match(a,/suspendCancellableCoroutine/);
 assert.match(a,/invokeOnCancellation\s*\{ cancellation\.cancel\(\) \}/);
 assert.match(a,/cancellation\.attach\s*\{ call\.cancel\(\) \}/);
 assert.match(s,/withTaskCancellationHandler/);
 assert.match(s,/cancellation\.attach\s*\{ session\.invalidateAndCancel\(\) \}/);
 assert.match(s,/WKHTTPCookieStoreObserver/);
 assert.match(s,/cookiesDidChange[\s\S]*?cancellation\.cancel\(\)/);
 assert.match(s,/store\.add\(cookieObserver\)/);
 assert.match(s,/store\.remove\(cookieObserver\)/);
});
