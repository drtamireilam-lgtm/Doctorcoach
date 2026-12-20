import {AuthFailure} from './provider.ts';
import {record,integer,type ActivityPlatform} from '../lib/activity.ts';

// Explicitly provisioned LAB public-key pins, not browser-supplied keys or
// self-attestation. No worker/runtime config or enrollment endpoint supplies
// these yet. A trusted enrollment flow must bind each native key to its owner.
// This is proof of possession of a pinned key, NOT Apple/Google attestation.
export type StepsNativePin=Readonly<{ownerId:string;platform:ActivityPlatform;publicKey:JsonWebKey;expiresAt:number}>;
type NativeClaim={connectionId:string;generation:string;version:number;platform:ActivityPlatform;tokenHash:string;deadline:number;signature:string};
const revision='steps-background-v1';
const id=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=128;

export function parseNativeClaim(input:unknown):NativeClaim{
 const p=record(input);
 const allowed=['connectionId','generation','version','platform','tokenHash','deadline','signature','consent','consentRevision'];
 if(Object.keys(p).length!==allowed.length||Object.keys(p).some(k=>!allowed.includes(k))||
    p.consent!==true||p.consentRevision!==revision||!id(p.connectionId)||!id(p.generation)||
    (p.platform!=='healthkit'&&p.platform!=='health_connect')||
    typeof p.tokenHash!=='string'||!/^[0-9a-f]{64}$/.test(p.tokenHash)||
    typeof p.signature!=='string'||!/^[0-9a-f]{128}$/.test(p.signature)||
    !Number.isSafeInteger(p.deadline))throw new AuthFailure(400);
 return {connectionId:p.connectionId as string,generation:p.generation as string,version:integer(p.version,1,2147483646),platform:p.platform,tokenHash:p.tokenHash,deadline:p.deadline as number,signature:p.signature};
}

// Canonical UTF-8 JSON array, no caller-selected audience or auth scope.
// The secret stays on native: only its SHA-256 digest is part of the proof.
// WebCrypto expects the fixed 64-byte IEEE P1363 P-256 signature (r || s).
export function nativeClaimBytes(origin:string,sessionHash:string,p:Omit<NativeClaim,'signature'>){
 return new TextEncoder().encode(JSON.stringify(['doctorcoach/native-steps/issue/v1',origin,sessionHash,revision,p.platform,p.connectionId,p.generation,p.version,p.tokenHash,p.deadline]));
}
export async function verifyNativeClaim(p:NativeClaim,origin:string,sessionHash:string,ownerId:string,pins:readonly StepsNativePin[],now:number){
 if(p.deadline<=now||p.deadline>now+60000)throw new AuthFailure(401);
 const matches=pins.filter(key=>key.ownerId===ownerId&&key.platform===p.platform);
 if(matches.length!==1)throw new AuthFailure(401);
 const pin=matches[0],key=pin.publicKey;
 if(!Number.isSafeInteger(pin.expiresAt)||pin.expiresAt<=now||p.deadline>pin.expiresAt||
    key.kty!=='EC'||key.crv!=='P-256'||key.d!==undefined||
    typeof key.x!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(key.x)||typeof key.y!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(key.y)||
    pins.filter(other=>other.publicKey.x===key.x&&other.publicKey.y===key.y).length!==1||
    (key.alg!==undefined&&key.alg!=='ES256'))throw new AuthFailure(401);
 try{
  const publicKey=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:key.x,y:key.y,ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const signature=Uint8Array.from(p.signature.match(/../g)!,b=>parseInt(b,16));
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature,nativeClaimBytes(origin,sessionHash,p)))throw new Error('Invalid signature');
 }catch{throw new AuthFailure(401);}
 return pin.expiresAt;
}
