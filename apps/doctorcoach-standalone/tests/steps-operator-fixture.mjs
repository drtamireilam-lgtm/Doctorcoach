// Synthetic-only operator; independent wire encoder. Never use on live data.
import {createHash} from 'node:crypto';
export async function syntheticStepsOperator(origin='https://staging.example.test'){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const trust={origin,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey)};
 async function approve(session,input,overrides={}){
  const fingerprint=createHash('sha256').update('doctorcoach/steps/pin/v1\n'+input.publicKey.x+'\n'+input.publicKey.y).digest('hex');
  const deadline=Math.min(Date.now()+30000,input.expiresAt);
  const receipt={fingerprint,deadline,...overrides};
  const bytes=new TextEncoder().encode(JSON.stringify(['doctorcoach/native-steps/operator-approval/v1',origin,
   session.ownerId,session.sessionHash,session.sessionVersion,'steps-background-v1',input.platform,input.connectionId,input.generation,
   input.version,input.revision,receipt.fingerprint,input.expiresAt,receipt.deadline]));
  receipt.signature=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,bytes)).toString('hex');
  return receipt;
 }
 return {trust,approve,async reviewed(session,input){return {...input,approval:await approve(session,input)};}};
}
