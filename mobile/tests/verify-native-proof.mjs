// Consume ONLY the output of a synthetic native-codec interop test.
import assert from 'node:assert/strict';
import {nativeClaimBytes,parseNativeClaim,verifyNativeClaim} from '../../apps/doctorcoach-standalone/standalone/steps-native-proof.ts';
import {digest} from '../../apps/doctorcoach-standalone/standalone/crypto.ts';
let json='';
for await(const part of process.stdin)json+=part;
const v=JSON.parse(json);
assert.ok(['healthkit','health_connect'].includes(v.platform));
assert.equal(v.sessionHash,await digest('synthetic-session'));
assert.equal(v.tokenHash,await digest('dcsteps_'+'a'.repeat(64)));
const claim=parseNativeClaim({connectionId:v.connectionId,generation:v.generation,version:v.version,platform:v.platform,tokenHash:v.tokenHash,deadline:v.deadline,signature:v.signature,consent:true,consentRevision:'steps-background-v1'});
assert.deepEqual(Buffer.from(nativeClaimBytes(v.origin,v.sessionHash,claim)),Buffer.from(v.bytes,'base64'));
const pins=[{ownerId:'synthetic-owner',platform:v.platform,publicKey:{kty:'EC',crv:'P-256',x:v.x,y:v.y},expiresAt:v.now+60000}];
assert.equal(await verifyNativeClaim(claim,v.origin,v.sessionHash,'synthetic-owner',pins,v.now),v.now+60000);
for(const [p,origin,session,owner] of [
  [{...claim,version:claim.version+1},v.origin,v.sessionHash,'synthetic-owner'],
  [claim,'https://different.example.test',v.sessionHash,'synthetic-owner'],
  [claim,v.origin,'f'.repeat(64),'synthetic-owner'],
  [claim,v.origin,v.sessionHash,'different-owner'],
  [{...claim,tokenHash:'b'.repeat(64)},v.origin,v.sessionHash,'synthetic-owner'],
  [{...claim,platform:v.platform==='healthkit'?'health_connect':'healthkit'},v.origin,v.sessionHash,'synthetic-owner']
])await assert.rejects(verifyNativeClaim(p,origin,session,owner,pins,v.now));
console.log('PASS synthetic '+v.platform+' codec: actual native-produced P-256 signature accepted by server WebCrypto; altered source/session/origin/owner/digest/platform denied.');
