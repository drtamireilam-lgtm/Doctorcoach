// Synthetic-only operator; independent wire encoder. Never use on live data.
import {createHash} from 'node:crypto';
import {privateStepsOperatorSigner} from '../standalone/steps-operator-signer.ts';
export async function syntheticStepsOperator(origin='https://staging.example.test'){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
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
 // Independent encoder for synthetic native display packets. No production use.
 function handoff(session,input){
  const {x,y}=input.publicKey;
  const fingerprint=createHash('sha256').update('doctorcoach/steps/pin/v1\n'+x+'\n'+y).digest('hex');
  const binding=createHash('sha256').update(['doctorcoach/steps/handoff/v1',origin,input.platform,session.sessionHash,
   input.connectionId,input.generation,String(input.version),String(input.revision),fingerprint,session.ownerId].join('\n')).digest('hex');
  return ['DCSTEPS-PIN-1',x,y,binding].join('\n');
 }
 return {trust,approve,handoff,async privateSigner(){return privateStepsOperatorSigner({isolatedLab:true,enabled:true,...trust,privateKey:pair.privateKey});},async signBytes(bytes){return Buffer.from(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},pair.privateKey,bytes)).toString("hex");},async reviewed(session,input){return {...input,handoff:handoff(session,input),approval:await approve(session,input)};}};
}
