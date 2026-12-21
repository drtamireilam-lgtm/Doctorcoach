import {digest} from './crypto.ts';
import {AuthFailure} from './provider.ts';
import type {StepsSessionProof} from './auth-store.ts';
import type {ActivityPlatform} from '../lib/activity.ts';

// Internal, isolated-LAB trust configuration ONLY. Never populate this from
// the trainee/browser/native payload. No operator private key belongs here.
export type StepsOperatorTrust=Readonly<{origin:string;publicKey:JsonWebKey}>;
export type StepsOperatorApproval=Readonly<{fingerprint:string;deadline:number;signature:string}>;
type Coordinates=Readonly<{x:string;y:string}>;
type Intent=Readonly<{connectionId:string;generation:string;version:number;revision:number;platform:ActivityPlatform;expiresAt:number}>;
const maxApprovalMs=120000;
const hex64=(s:unknown):s is string=>typeof s==='string'&&s.length===64&&/^[a-f0-9]{64}$/.test(s);
const coordinate=(s:unknown):s is string=>typeof s==='string'&&s.length===43&&/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(s);
export async function canonicalStepsPublicKey(key:JsonWebKey):Promise<Coordinates>{
 if(!key||key.kty!=='EC'||key.crv!=='P-256'||key.d!==undefined||
    (key.alg!==undefined&&key.alg!=='ES256')||!coordinate(key.x)||!coordinate(key.y))throw new AuthFailure(400);
 try{
  const imported=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:key.x,y:key.y,ext:true},{name:'ECDSA',namedCurve:'P-256'},true,['verify']);
  const canonical=await crypto.subtle.exportKey('jwk',imported);
  if(canonical.x!==key.x||canonical.y!==key.y)throw new Error('noncanonical');
  return Object.freeze({x:key.x,y:key.y});
 }catch{throw new AuthFailure(400);}
}

// Exactly the native UI's independently displayed fingerprint. The operator
// must compare the real device display with its received public coordinates
// before signing; a signature is approval by the configured operator, NOT
// proof of hardware attestation or human/device consent by itself.
export function stepsPinFingerprint(key:Coordinates){
 return digest('doctorcoach/steps/pin/v1\n'+key.x+'\n'+key.y);
}

// A display-only handoff is not a credential or attestation. The independently
// authenticated operator must compare the fingerprint on the live native screen
// and obtain the real server session/source separately. Never log the packet.
const handoffPrefix='DCSTEPS-PIN-1';
async function handoffBinding(origin:string,session:StepsSessionProof,intent:Intent,fingerprint:string){
 return digest(['doctorcoach/steps/handoff/v1',origin,intent.platform,session.sessionHash,
  intent.connectionId,intent.generation,String(intent.version),String(intent.revision),fingerprint,session.ownerId].join('\n'));
}
export async function verifyStepsHandoff(origin:string,session:StepsSessionProof,intent:Intent,packet:unknown,observedFingerprint:unknown):Promise<Coordinates>{
 try{
  if(new URL(origin).origin!==origin||!origin.startsWith('https://')||
     typeof packet!=='string'||packet.length!==handoffPrefix.length+3+43+43+64||
     !hex64(observedFingerprint))throw new Error('packet');
  const [prefix,x,y,binding]=packet.split('\n');
  if(prefix!==handoffPrefix||!coordinate(x)||!coordinate(y)||!hex64(binding))throw new Error('packet');
  const key=await canonicalStepsPublicKey({kty:'EC',crv:'P-256',x,y});
  if(await stepsPinFingerprint(key)!==observedFingerprint||
     await handoffBinding(origin,session,intent,observedFingerprint)!==binding)throw new Error('binding');
  return key;
 }catch{throw new AuthFailure(401);}
}

export function operatorApprovalBytes(origin:string,session:StepsSessionProof,intent:Intent,approval:Pick<StepsOperatorApproval,'fingerprint'|'deadline'>){
 return new TextEncoder().encode(JSON.stringify(['doctorcoach/native-steps/operator-approval/v1',
  origin,session.ownerId,session.sessionHash,session.sessionVersion,'steps-background-v1',intent.platform,
  intent.connectionId,intent.generation,intent.version,intent.revision,approval.fingerprint,intent.expiresAt,approval.deadline]));
}
export async function verifyStepsOperatorApproval(trust:StepsOperatorTrust|undefined,session:StepsSessionProof,intent:Intent,key:Coordinates,approval:StepsOperatorApproval,now:number){
 try{
  if(!trust||new URL(trust.origin).origin!==trust.origin||!trust.origin.startsWith('https://')||
     !approval||Object.keys(approval).length!==3||Object.keys(approval).some(k=>!['fingerprint','deadline','signature'].includes(k))||
     !hex64(approval.fingerprint)||typeof approval.signature!=='string'||approval.signature.length!==128||!/^[a-f0-9]{128}$/.test(approval.signature)||
     !Number.isSafeInteger(now)||!Number.isSafeInteger(approval.deadline)||approval.deadline<=now||approval.deadline>now+maxApprovalMs||
     approval.deadline>intent.expiresAt||!hex64(session.sessionHash)||!Number.isSafeInteger(session.sessionVersion)||
     approval.fingerprint!==await stepsPinFingerprint(key))throw new Error('approval');
  const operator=await canonicalStepsPublicKey(trust.publicKey);
  if(operator.x===key.x&&operator.y===key.y)throw new Error('separate operator key required');
  const verifier=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',...operator,ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const signature=Uint8Array.from(approval.signature.match(/../g)!,b=>parseInt(b,16));
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier,signature,operatorApprovalBytes(trust.origin,session,intent,approval)))throw new Error('signature');
  return approval.deadline;
 }catch{throw new AuthFailure(401);}
}
