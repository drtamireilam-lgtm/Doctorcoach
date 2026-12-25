import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const file=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/';
const android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('dormant iOS enrollment uses device-only Secure Enclave and user presence, no private export',()=>{
 const src=file(ios+'StepsEnrollmentKey.swift');
 assert.match(src,/kSecAttrTokenIDSecureEnclave/);
 assert.match(src,/kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly/);
 assert.match(src,/\[\.privateKeyUsage, \.userPresence\]/);
 assert.match(src,/guard confirmed/);
 assert.match(src,/SecKeyCopyExternalRepresentation\(pub,/);
 assert.doesNotMatch(src,/SecKeyCopyExternalRepresentation\(key,/);
 assert.doesNotMatch(src,/evaluateJavaScript|WKScriptMessageHandler|URLSession/);
 assert.doesNotMatch(file(ios+'DoctorCoachApp.swift'),/StepsEnrollmentKey|prepareIssue|native-steps\/grant/);
});
test('dormant Android enrollment requires protected auth-bound hardware signing, no private export or web bridge',()=>{
 const src=file(android+'StepsEnrollmentKey.java');
 assert.match(src,/AndroidKeyStore/);
 assert.match(src,/isInsideSecureHardware\(\)/);
 assert.match(src,/setUserAuthenticationRequired\(true\)/);
 assert.match(src,/setUnlockedDeviceRequired\(true\)/);
 assert.match(src,/if \(!confirmed\)/);
 assert.match(src,/key\.getEncoded\(\)!=null/);
 assert.match(src,/KeyProperties\.PURPOSE_SIGN/);
 assert.doesNotMatch(src,/JavascriptInterface|evaluateJavascript|HttpURLConnection/);
 assert.doesNotMatch(file(android+'MainActivity.kt'),/StepsEnrollmentKey|prepareIssue|native-steps\/grant/);
});
test('one CSPRNG capability is persisted by the vault; the native hardware key signs only that digest',()=>{
 const swift=file(ios+'StepsEnrollmentKey.swift'),java=file(android+'StepsEnrollmentKey.java');
 const sv=file(ios+'StepsGrantVault.swift'),jv=file(android+'StepsGrantVault.java');
 assert.match(sv,/SecRandomCopyBytes\(kSecRandomDefault,32,/);
 assert.match(jv,/new SecureRandom\(\)\.nextBytes\(entropy\)/);
 for(const [key,vault] of [[swift,sv],[java,jv]]){
  assert.match(vault,/StepsClaimCodec\.sha256\(secret\)/);
  assert.match(vault,/prepareSigning/);
  assert.match(key,/prepareSigning/);
  assert.match(key,/finishSigning/);
  assert.doesNotMatch(key,/dcsteps_|PendingClaim|new SecureRandom|SecRandomCopyBytes/);
 }
});
