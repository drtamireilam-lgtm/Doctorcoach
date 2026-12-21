import type {authStore,StepsSessionProof} from './auth-store.ts';
import {AuthFailure} from './provider.ts';
import {digest} from './crypto.ts';
import {canonicalStepsPublicKey,operatorApprovalBytes,verifyStepsHandoff,type StepsOperatorTrust} from './steps-operator-approval.ts';
import {stepsEnrollmentStore} from './steps-enrollments.ts';
import {healthConsentGuard} from '../lib/consent-server.ts';
import type {ActivityPlatform} from '../lib/activity.ts';

type Auth=Pick<ReturnType<typeof authStore>,'bindStepsSession'|'verifyStepsSession'|'stepsSessionGuard'>;
// Configured ONLY by trusted internal operator wiring, never by a request.
// The signer receives canonical sensitive bytes in-process and must honor abort.
type Signer=(bytes:Uint8Array,signal:AbortSignal)=>Promise<string>;
type Settings=Readonly<{isolatedLab:boolean;enabled:boolean;operatorOwnerId:string;trust:StepsOperatorTrust;signer?:Signer}>;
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
 // Process-local supervised rendezvous, never a session or background credential.
 // Cap memory and lifetime. Restarts destroy invitations; no shared KV/log storage.
 const signer=trust&&typeof settings.signer==='function'?settings.signer:undefined;
 const lifetime=90000,maxPending=32;
 type Invitation={participant:StepsSessionProof;source:Source;expiresAt:number;controller:AbortController;claimed:boolean;committing:boolean};
 const invitations=new Map<string,Invitation>();
 const codePattern=/^dcstepreview_[a-f0-9]{64}$/;
 const discard=(hash:string,invite:Invitation)=>{
  if(invitations.get(hash)===invite)invitations.delete(hash);
  invite.controller.abort();
 };
 function prune(){
  for(const [hash,invite] of invitations)if(Date.now()>=invite.expiresAt)discard(hash,invite);
 }
 function requireSigner(){if(!signer)throw new AuthFailure(404);return signer;}
 function active(hash:string,invite:Invitation){
  if(invitations.get(hash)!==invite||invite.controller.signal.aborted||Date.now()>=invite.expiresAt)throw new AuthFailure(401);
 }
 function sameSource(a:Source,b:Source){
  return a.id===b.id&&a.generation===b.generation&&a.platform===b.platform&&a.version===b.version&&a.revision===b.revision;
 }
 // Reject loose packets before async work and snapshot the operator's observation.
 function snapshotInput(input:ReviewInput):ReviewInput{
  if(!input||Object.keys(input).length!==4||Object.keys(input).some(k=>!['platform','handoff','observedFingerprint','confirmedLive'].includes(k))||
     input.confirmedLive!==true||(input.platform!=='healthkit'&&input.platform!=='health_connect')||
     typeof input.handoff!=='string'||input.handoff.length>256||typeof input.observedFingerprint!=='string'||input.observedFingerprint.length!==64)throw new AuthFailure(401);
  return Object.freeze({...input});
 }
 async function currentSource(participant:StepsSessionProof,platform:ActivityPlatform,operator?:StepsSessionProof){
  const guard=operator?dualGuard(participant,operator):auth.stepsSessionGuard(participant,participant.ownerId),consent=healthConsentGuard(participant.ownerId);
  const source=await db.prepare(`SELECT id,generation,platform,version,revision FROM activity_connections
      WHERE owner_id=? AND platform=? AND enabled=1 AND status='connected'
      AND version BETWEEN 1 AND 2147483646 AND revision BETWEEN 0 AND 2147483646
      AND (${guard.sql}) AND (${consent.sql})`)
   .bind(participant.ownerId,platform,...guard.args,...consent.args).first<Source>();
  if(!source)throw new AuthFailure(409);
  return Object.freeze({...source});
 }
 // Timeout and explicit cancellation stop awaiting an independent signer. A
 // signer ignoring abort could still finish its computation: its late output
 // is discarded and cannot be used for registration by this ceremony.
 async function signWithin(ticket:Ticket,invite:Invitation,sign:Signer){
  const signal=invite.controller.signal;
  const remaining=Math.min(invite.expiresAt,reviews.get(ticket)!.deadline)-Date.now();
  if(signal.aborted||remaining<=0)throw new AuthFailure(401);
  let timer:ReturnType<typeof setTimeout>|undefined,abort:()=>void=()=>{};
  const cancelled=new Promise<never>((_,reject)=>{
   abort=()=>reject(new AuthFailure(401));signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(abort,remaining);
  });
  try{return await Promise.race([cancelled,Promise.resolve().then(()=>{
   if(signal.aborted)throw new AuthFailure(401);
   return sign(ticket.signingBytes.slice(),signal);
  })]);}catch{throw new AuthFailure(401);}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
 }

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
 async function prepare(operatorSid:string,participant:StepsSessionProof,input:ReviewInput,invite?:Invitation):Promise<Ticket>{
   const request=snapshotInput(input),operator=await operatorSession(operatorSid);
   if(!participant||participant.ownerId===operatorOwner||participant.sessionHash===operator.sessionHash)throw new AuthFailure(401);
   const source=await currentSource(participant,request.platform,operator);
   if(invite&&(!sameSource(source,invite.source)||invite.controller.signal.aborted))throw new AuthFailure(409);
   // No intent fields are accepted from the operator packet. Resolve exact
   // source/version/revision from the participant's verified server context.
   const at=Date.now(),deadline=Math.min(at+60000,invite?.expiresAt??Infinity),expiresAt=at+15*60000;
   if(deadline<=at)throw new AuthFailure(401);
   const intent={connectionId:source.id,generation:source.generation,platform:source.platform,version:source.version,revision:source.revision,expiresAt};
   const key=await verifyStepsHandoff(trust!.origin,participant,intent,request.handoff,request.observedFingerprint);
   const signer=await canonicalStepsPublicKey(trust!.publicKey);
   if(key.x===signer.x&&key.y===signer.y)throw new AuthFailure(401);
   const signingBytes=operatorApprovalBytes(trust!.origin,participant,intent,{fingerprint:request.observedFingerprint,deadline});
   const ticket=Object.freeze({signingBytes});
   reviews.set(ticket,Object.freeze({operator,participant,source:Object.freeze({...source}),input:request,
    publicKey:Object.freeze({kty:'EC',crv:'P-256',...key}),expiresAt,deadline}));
   return ticket;
  }
 async function complete(operatorSid:string,ticket:Ticket,signature:string){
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
  }
 return {
  prepare:(operatorSid:string,participant:StepsSessionProof,input:ReviewInput)=>prepare(operatorSid,participant,input),
  complete,
  cancel(ticket:Ticket){reviews.delete(ticket);},
  // Trusted participant-side service supplies its own authenticated cookie,
  // never an owner ID selected by an operator or supplied in a handoff packet.
  async openRendezvous(participantSid:string,platform:ActivityPlatform){
   requireSigner();
   if(platform!=='healthkit'&&platform!=='health_connect')throw new AuthFailure(401);
   const participant=await auth.bindStepsSession(participantSid);
   if(participant.ownerId===operatorOwner)throw new AuthFailure(401);
   const source=await currentSource(participant,platform);
   const code='dcstepreview_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
   const hash=await digest(code);prune();
   if(invitations.size>=maxPending||invitations.has(hash))throw new AuthFailure(429);
   if([...invitations.values()].some(i=>i.participant.ownerId===participant.ownerId))throw new AuthFailure(409);
   const expiresAt=Date.now()+lifetime;
   invitations.set(hash,{participant,source,expiresAt,controller:new AbortController(),claimed:false,committing:false});
   return {code,expiresAt};
  },
  // Only the original live participant session may cancel; the operator can
  // abandon the code and it expires. Once the final commit phase begins,
  // revoke separately: cancellation cannot recall an in-flight SQL statement.
  async cancelRendezvous(participantSid:string,code:string){
   requireSigner();
   if(typeof code!=='string'||!codePattern.test(code))throw new AuthFailure(401);
   const participant=await auth.bindStepsSession(participantSid),hash=await digest(code);
   prune();const invite=invitations.get(hash);
   if(!invite||!sameSession(participant,invite.participant))throw new AuthFailure(401);
   if(invite.committing)throw new AuthFailure(409);
   discard(hash,invite);
  },
  // The independently authenticated operator supplies only the pairing code
  // and the actual live native observation. No arbitrary signing bytes, owner,
  // session hash or signer selection can be submitted through this interface.
  async approveRendezvous(operatorSid:string,code:string,input:ReviewInput){
   const sign=requireSigner(),request=snapshotInput(input);
   if(typeof code!=='string'||!codePattern.test(code))throw new AuthFailure(401);
   await operatorSession(operatorSid);
   const hash=await digest(code);prune();
   const invite=invitations.get(hash);
   if(!invite||invite.claimed)throw new AuthFailure(401);
   invite.claimed=true; // synchronous claim before any await; all failures burn it
   let ticket:Ticket|undefined;
   try{
    if(request.platform!==invite.source.platform)throw new AuthFailure(401);
    const participant=await auth.verifyStepsSession(invite.participant.sessionHash,invite.participant.ownerId);
    if(!sameSession(participant,invite.participant))throw new AuthFailure(401);
    active(hash,invite);
    ticket=await prepare(operatorSid,participant,request,invite);
    active(hash,invite);
    const signature=await signWithin(ticket,invite,sign);
    active(hash,invite);
    invite.committing=true;
    return await complete(operatorSid,ticket,signature);
   }catch(e){
    // Do not propagate signer exception details through the service boundary.
    throw e instanceof AuthFailure?e:new AuthFailure(401);
   }finally{if(ticket)reviews.delete(ticket);discard(hash,invite);}
  }
 };
}
