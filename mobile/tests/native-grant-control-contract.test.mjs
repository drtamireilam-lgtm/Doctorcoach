import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ios='../ios/DoctorCoach/',android='../android/app/src/main/java/com/doctorcoach/mobile/';
test('native control transport has fixed scoped issue and cookie-free release, not a web command',()=>{
 const a=read(android+'StepsContextHTTP.kt'),s=read(ios+'StepsContextHTTP.swift');
 for(const source of [a,s]){
  assert.match(source,/\/api\/native-steps\/grant/);
  assert.match(source,/\/api\/native-steps\/release/);
  assert.match(source,/StepsGrantControl/);
  assert.match(source,/releaseAuthorization/);
  assert.match(source,/release\.tokenFor/);
  assert.match(source,/release/);
 }
 for(const codec of [read(android+'StepsGrantControl.java'),read(ios+'StepsGrantControl.swift')]) assert.match(codec,/Bearer /);
 for(const source of [read(android+'MainActivity.kt'),read(ios+'DoctorCoachApp.swift'),read(android+'StepsEnrollmentReviewUI.kt'),read(ios+'StepsEnrollmentReviewUI.swift')]){
  assert.doesNotMatch(source,/\.issueGrant\(|\.releaseGrant\(/);
 }
});
test('native control codec and real TLS tests are included in both native build gates',()=>{
 const workflow=read('../../.github/workflows/native-steps-build.yml');
 assert.match(workflow,/StepsGrantControlTest\.swift/);
 assert.match(workflow,/StepsGrantControlTest\.java/);
 const fixture=read('./context_tls_fixture.py');
 assert.match(fixture,/grant_cookie_mismatch=0, grant_wrong_origin=0, grant_expired=0, grant_revision_changed=0, grant_cancel_before=0, release_invalid_token=0, release_wrong_origin=0, release_retry=2, release_cleanup_retry=2, control_sequence=2/);
 assert.match(fixture,/not self\.headers\.get_all\("Cookie"\) if expected_path in \(RELEASE, SNAPSHOT, STATUS\)/);
 assert.match(fixture,/\["Bearer " \+ TOKEN\] if expected_path == RELEASE/);
 assert.match(fixture,/hashlib\.sha256\(auth\[0\]\[7:\]\.encode\(\)\)\.hexdigest\(\)==expected_digest/);
 for(const file of ['./StepsContextHTTPTest.swift','../android/app/src/test/java/com/doctorcoach/mobile/StepsContextHTTPTest.kt']){
  const source=read(file);
  for(const name of ['grant_ok','grant_bad_receipt','grant_redirect','grant_cookie_mismatch','grant_wrong_origin','grant_expired','grant_set_cookie','grant_conflict','release_ok','release_bad_receipt','release_redirect','release_set_cookie','release_invalid_token','release_wrong_origin','release_unauthorized','release_retry','release_cleanup_retry','control_sequence'])
   assert.ok(source.includes(name),name);
 }
});

test('native issuance signs and sends only the pre-persisted journal ticket, with fresh exact context',()=>{
 for(const [key,vault,http] of [
  [ios+'StepsEnrollmentKey.swift',ios+'StepsGrantVault.swift',ios+'StepsContextHTTP.swift'],
  [android+'StepsEnrollmentKey.java',android+'StepsGrantVault.java',android+'StepsContextHTTP.kt']
 ]){
  const signer=read(key), policy=read(vault), transport=read(http);
  assert.match(signer,/prepareSigning/);
  assert.match(signer,/finishSigning/);
  assert.doesNotMatch(signer,/dcsteps_|SecRandomCopyBytes|new SecureRandom|PendingClaim/);
  assert.match(policy,/beginIssue/);
  assert.match(policy,/authorizeDispatch/);
  assert.match(policy,/commitIssue/);
  assert.match(policy,/revision/);
  assert.match(policy,/private (?:synchronized Activation|func) begin\(/);
  assert.match(policy,/private (?:synchronized void|func) commit\(/);
  assert.match(transport,/authorizeDispatch/);
  assert.doesNotMatch(transport,/issueGrant\([^\n]*tokenHash:/);
 }
});
