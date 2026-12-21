import type {authStore,StepsSessionProof} from './auth-store.ts';
import {AuthFailure} from './provider.ts';
import {canonicalStepsPublicKey,operatorApprovalBytes,verifyStepsHandoff,type StepsOperatorTrust} from './steps-operator-approval.ts';
import {stepsEnrollmentStore} from './steps-enrollments.ts';
import {healthConsentGuard} from '../lib/consent-server.ts';
import type {ActivityPlatform} from '../lib/activity.ts';

type Auth=Pick<ReturnType<typeof authStore>,'bindStepsSession'|'verifyStepsSession'|'stepsSessionGuard'>;
type Settings=Readonly<{isolatedLab:boolean;enabled:boolean;operatorOwnerId:string;trust:StepsOperatorTrust}>;
type ReviewInput=Readonly<{platform:ActivityPlatform;handoff:string;observedFingerprint:string;confirmedLive:boolean}>;
type Ticket=Readonly<{signingBytes:Uint8Array}>;
type Source=Readonly<{id:string;generation:string;platform:ActivityPlatform;version:number;revision:number}>;

// Internal ceremony only. An independently authorized operator service must
// supply its own live authenticated session and the participant's separately
// verified server-side foreground proof. Never take the participant proof,
// operator identity, trust, or signing bytes from /api/native-steps or a
// trainee/browser request. Do not serialize tickets or log handoffs.
// No private operator key, HTTP route, runtime registration or health read.
// A real operator must see the actual native display; neither this ceremony
// nor the detached signature proves attendance, device attestation or consent.
export function stepsOperatorReview(db:D1Database,auth:Auth,settings:Settings){
 const operatorOwner=settings?.operatorOwnerId;
 const enabled=settings?.isolatedLab===true&&settings?.enabled===true&&
  typeof operatorOwner==='string'&&operatorOwner.length>0&&operatorOwner.length<=128&&!!settings.trust;
 const trust=enabled?Object.freeze({origin:settings.trust.origin,publicKey:Object.freeze({...settings.trust.publicKey})}):undefined;
 type Review=Readonly<{operator:StepsSessionProof;participant:StepsSessionProof;source:Source;input:ReviewInput;
   publicKey:JsonWebKey;expiresAt:number;deadline:number}>;
 const reviews=new WeakMap<Ticket,Review>();
 async function operatorSession(sid:string){
  if(!trust)throw new AuthFailure(404);
  const proof=await auth.bindStepsSession(sid);
  if(proof.ownerId!==operatorOwner)throw new AuthFailure(401);
  return proof;
 }
 function sameSession(a:StepsSessionProof,b:StepsSessionProof){
  return a.ownerId===b.ownerId&&a.sessionHash===b.sessionHash&&a.sessionVersion===b.sessionVersion;
 }
 function dualGuard(participant:StepsSessionProof,operator:StepsSessionProof){
  const p=auth.stepsSessionGuard(participant,participant.ownerId),o=auth.stepsSessionGuard(operator,operatorOwner);
  return {sql:`(${p.sql}) AND (${o.sql})`,args:[...p.args,...o.args]};
 }
 return {
  async prepare(operatorSid:string,participant:StepsSessionProof,input:ReviewInput):Promise<Ticket>{
   const operator=await operatorSession(operatorSid);
   if(!participant||participant.ownerId===operatorOwner||participant.sessionHash===operator.sessionHash||
      !input||Object.keys(input).length!==4||Object.keys(input).some(k=>!['platform','handoff','observedFingerprint','confirmedLive'].includes(k))||
      input.confirmedLive!==true||(input.platform!=='healthkit'&&input.platform!=='health_connect'))throw new AuthFailure(401);
   const request=Object.freeze({...input});
   const guard=dualGuard(participant,operator),consent=healthConsentGuard(participant.ownerId);
   const source=await db.prepare(`SELECT id,generation,platform,version,revision FROM activity_connections
      WHERE owner_id=? AND platform=? AND enabled=1 AND status='connected'
      AND version BETWEEN 1 AND 2147483646 AND revision BETWEEN 0 AND 2147483646
      AND (${guard.sql}) AND (${consent.sql})`)
    .bind(participant.ownerId,request.platform,...guard.args,...consent.args).first<Source>();
   if(!source)throw new AuthFailure(409);
   // No intent fields are accepted from the operator packet. Resolve exact
   // source/version/revision from the participant's verified server context.
   const at=Date.now(),deadline=at+60000,expiresAt=at+15*60000;
   const intent={connectionId:source.id,generation:source.generation,platform:source.platform,version:source.version,revision:source.revision,expiresAt};
   const key=await verifyStepsHandoff(trust!.origin,participant,intent,request.handoff,request.observedFingerprint);
   const signer=await canonicalStepsPublicKey(trust!.publicKey);
   if(key.x===signer.x&&key.y===signer.y)throw new AuthFailure(401);
   const signingBytes=operatorApprovalBytes(trust!.origin,participant,intent,{fingerprint:request.observedFingerprint,deadline});
   const ticket=Object.freeze({signingBytes});
   reviews.set(ticket,Object.freeze({operator,participant,source:Object.freeze({...source}),input:request,
    publicKey:Object.freeze({kty:'EC',crv:'P-256',...key}),expiresAt,deadline}));
   return ticket;
  },
  async complete(operatorSid:string,ticket:Ticket,signature:string){
   const review=reviews.get(ticket);
   // Consume immediately, even on cancellation/error. No replay or retries
   // of a failed ceremony; start a new live native review instead.
   reviews.delete(ticket);
   if(!review||!trust||Date.now()>=review.deadline)throw new AuthFailure(401);
   const operator=await operatorSession(operatorSid);
   if(!sameSession(operator,review.operator))throw new AuthFailure(401);
   const participant=await auth.verifyStepsSession(review.participant.sessionHash,review.participant.ownerId);
   if(!sameSession(participant,review.participant))throw new AuthFailure(401);
   const s=review.source;
   // Feed the original store its normal exact participant proof, but compose
   // both live session guards inside the same atomic INSERT/UPDATE. A logout
   // or account deletion while the write waits cannot authorize the pin.
   const enrollment=stepsEnrollmentStore(db,{stepsSessionGuard(proof,ownerId){
    if(proof!==participant||ownerId!==participant.ownerId)throw new AuthFailure(401);
    return dualGuard(participant,operator);
   }},trust);
   return enrollment.provision(participant,{consent:true,consentRevision:'steps-background-v1',
    connectionId:s.id,generation:s.generation,version:s.version,revision:s.revision,platform:s.platform,
    expiresAt:review.expiresAt,publicKey:review.publicKey,handoff:review.input.handoff,
    approval:{fingerprint:review.input.observedFingerprint,deadline:review.deadline,signature}});
  },
  cancel(ticket:Ticket){reviews.delete(ticket);}
 };
}
