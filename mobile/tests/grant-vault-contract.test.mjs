import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const file=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/';
const android='../android/app/src/main/java/com/doctorcoach/mobile/';

test('dormant iOS grant adapter uses only a non-synchronizing device-only Keychain slot',()=>{
 const source=file(ios+'StepsProtectedGrantStorage.swift');
 assert.match(source,/kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
 assert.match(source,/kSecAttrSynchronizable as String: false/);
 assert.match(source,/canEvaluatePolicy\(\.deviceOwnerAuthentication/);
 assert.match(source,/SecItemCopyMatching/);
 assert.match(source,/SecItemAdd/);
 assert.match(source,/SecItemDelete/);
 assert.doesNotMatch(source,/UserDefaults|evaluateJavaScript|URLSession|SecItemUpdate\(/);
 assert.doesNotMatch(file(ios+'DoctorCoachApp.swift'),/StepsGrantVault|StepsProtectedGrantStorage/);
});
test('dormant Android grant adapter encrypts its single no-backup slot with hardware AES-GCM, destroys key first',()=>{
 const source=file(android+'StepsProtectedGrantStorage.java');
 assert.match(source,/context\.isDeviceProtectedStorage\(\)/);
 assert.match(source,/getNoBackupFilesDir\(\)/);
 assert.match(source,/user\.isUserUnlocked\(\)/);
 assert.match(source,/lock\.isDeviceSecure\(\)/);
 assert.match(source,/isInsideSecureHardware\(\)/);
 assert.match(source,/setRandomizedEncryptionRequired\(true\)/);
 assert.match(source,/AES\/GCM\/NoPadding/);
 assert.match(source,/cipher\.updateAAD\(AAD\)/);
 assert.match(source,/out\.write\(iv\); out\.write\(encrypted\)/);
 assert.match(source,/store\.deleteEntry\(ALIAS\)[\s\S]*?file\.delete\(\)/);
 assert.doesNotMatch(source,/SharedPreferences|JavascriptInterface|evaluateJavascript|HttpURLConnection/);
 assert.doesNotMatch(file(android+'MainActivity.kt'),/StepsGrantVault|StepsProtectedGrantStorage/);
});
test('storage does not expose credentials or activation entrypoints to either existing shell',()=>{
 for(const source of [file(ios+'StepsGrantVault.swift'),file(android+'StepsGrantVault.java')]){
  assert.match(source,/doctorcoach\/steps-vault\/v1/);
  assert.match(source,/StepsClaimCodec\.CONSENT|StepsClaimCodec\.consent/);
  assert.match(source,/StepsClaimCodec\.sha256\(secret\)/);
  assert.match(source,/Steps grant \(redacted\)/);
  assert.doesNotMatch(source,/evaluateJavaScript|evaluateJavascript|JavascriptInterface|URLSession|HttpURLConnection/);
 }
});
