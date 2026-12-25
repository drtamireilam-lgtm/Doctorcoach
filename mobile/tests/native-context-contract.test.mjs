import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/';
const android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('native foreground context uses dedicated isolated network clients and exact endpoint',()=>{
 const aw=read(android+'StepsContextTransport.kt'),sw=read(ios+'StepsContextTransport.swift');
 const a=aw+read(android+'StepsContextHTTP.kt'),s=sw+read(ios+'StepsContextHTTP.swift');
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
 for(const p of [aw,sw]) assert.doesNotMatch(p,/StepsGrantVault|authorizeDispatch|issueGrant/);
 for(const p of [a,s]){
   assert.doesNotMatch(p,/evaluateJavaScript|evaluateJavascript|addJavascriptInterface|UserDefaults|SharedPreferences|StepsProtectedGrantStorage|StepsEnrollmentKey|StepsReader/);
 }
 for(const p of [read(android+'StepsContextPolicy.java'),read(ios+'StepsContextPolicy.swift')]){
   assert.match(p,/__Host-dc_session/);
   assert.match(p,/\/api\/native-steps\/context/);
   assert.match(p,/sha256/);
 }
});
test('context checks real native page epoch and detects inactive transitions; no bridge entrypoint is added',()=>{
 const aw=read(android+'StepsContextTransport.kt'),sw=read(ios+'StepsContextTransport.swift');
 const a=aw+read(android+'StepsContextHTTP.kt'),s=sw+read(ios+'StepsContextHTTP.swift');
 assert.match(a,/Lifecycle\.Event\.ON_PAUSE/);
 assert.match(a,/Lifecycle\.State\.RESUMED/);
 assert.match(a,/cancellation\.cancel\(\)/);
 assert.match(a,/currentEpoch\(\)/);
 assert.match(a,/val captured = cookie\(\)[\s\S]*?fetch\(captured, cancellation\)[\s\S]*?val latest = cookie\(\)[\s\S]*?acceptContext\(body, ticket, latest/);
 assert.match(s,/UIApplication\.willResignActiveNotification/);
 assert.match(s,/UIApplication\.shared\.applicationState == \.active/);
 assert.match(s,/session\.invalidateAndCancel\(\)/);
 assert.match(s,/currentEpoch\(\)/);
 assert.match(s,/let captured = try await readCookie\(\)[\s\S]*?fetch\(cookie: captured, cancellation: cancellation\)[\s\S]*?let latest = try await readCookie\(\)[\s\S]*?ticket\.accept\(cookie: latest/);
 const wrapperA=read(android+'MainActivity.kt'),wrapperS=read(ios+'DoctorCoachApp.swift');
 for(const wrapper of [wrapperA,wrapperS]){
   // Only the private definition and the three build-gated native review/activation/background consent closures.
   // No invocation from a page message, health read or observer.
   assert.equal(wrapper.match(/resolveNativeStepsContext\(/g)?.length,4);
   assert.match(wrapper,/StepsEnrollmentReviewUI/);
   const bridge=wrapper.includes('private fun receive(')
      ? wrapper.slice(wrapper.indexOf('private fun receive('),wrapper.indexOf('// Used only by the separately gated'))
      : wrapper.slice(wrapper.indexOf('func userContentController('),wrapper.indexOf('// Used only by the separately gated'));
   assert.doesNotMatch(bridge,/resolveNativeStepsContext|enrollmentReviewUI|StepsEnrollmentReviewUI|StepsActivationUI|StepsBackgroundConsentUI|StepsActivationTransport|activationUI.*start\(/);
   assert.match(wrapper,/epoch == ticket && (?:self\.)?scope == account/);
   assert.doesNotMatch(wrapper,/\/api\/native-steps|StepsGrantVault|StepsEnrollmentKey/);
 }
});
test('native scope invalidation actively cancels context transport, including late attachment',()=>{
 const a=read(android+'StepsContextTransport.kt')+read(android+'StepsContextHTTP.kt'),s=read(ios+'StepsContextTransport.swift')+read(ios+'StepsContextHTTP.swift');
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

test('real TLS host integration uses same pinned-origin HTTP implementations as the native shells',()=>{
 const aw=read(android+'StepsContextTransport.kt'),sw=read(ios+'StepsContextTransport.swift');
 const a=read(android+'StepsContextHTTP.kt'),s=read(ios+'StepsContextHTTP.swift');
 const fixture=read('./context_tls_fixture.py'),workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(aw,/StepsContextHTTP\(origin\)/);
 assert.match(sw,/StepsContextHTTP\(origin: origin\)/);
 assert.match(aw,/parseContextBody\(http\.fetch\(/);
 assert.match(sw,/http\.fetch\(cookie: captured/);
 for(const code of [a,s]){
   assert.match(code,/StepsClaimCodec\.requireOrigin/);
   assert.doesNotMatch(code,/sslSocketFactory|hostnameVerifier|SecTrustSetAnchorCertificates|URLCredential\(trust:|allowInsecure/);
 }
 assert.match(a,/tokener\.nextClean\(\)/);
 assert.match(s,/!cancellation\.isCancelled, !Task\.isCancelled/);
 assert.match(fixture,/subjectAltName=DNS:localhost/);
 assert.match(fixture,/cancel_early=0, hostname_mismatch=0, sink=0/);
 assert.match(fixture,/expected \{number\} HTTP requests/);
 assert.match(workflow,/context_tls_fixture\.py run "\$fixture" healthkit/);
 assert.match(workflow,/context_tls_fixture\.py run "\$fixture" health_connect/);
 assert.match(workflow,/StepsContextHTTPTest/);
});
