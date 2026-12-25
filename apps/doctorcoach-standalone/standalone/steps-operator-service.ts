// Separate private LAB Worker entry module. Do not import into worker.ts, the
// public gateway, native bridge or a browser. No public HTTP ingress or
// deployment registration is supplied. Both authenticated role services must
// obtain their own cookie from a trusted server-side session boundary.
import {DurableObject,WorkerEntrypoint} from 'cloudflare:workers';
import {authStore} from './auth-store.ts';
import {AuthFailure,supabaseProvider} from './provider.ts';
import {stepsLabAuthFetch,isStepsLabTarget,validateStaging} from './staging-policy.ts';
import {stepsOperatorReview} from './steps-operator-review.ts';
import {createStepsOperatorSigner,type StepsOperatorSignerBinding} from './steps-operator-signer.ts';
import type {ActivityPlatform} from '../lib/activity.ts';
import {IdentityError} from '../lib/identity-mapping.ts';

type Ceremony=ReturnType<typeof stepsOperatorReview>;
type Observation=Parameters<Ceremony['approveRendezvous']>[2];
type Env=Cloudflare.Env&{
 DC_STEPS_OPERATOR_SERVICE_ENABLED?:string;
 DC_STEPS_OPERATOR_OWNER_ID?:string;
 DC_STEPS_OPERATOR_PUBLIC_JWK?:string;
 DC_USER_MANAGEMENT_ENABLED?:string;
 STEPS_REVIEW_BROKER?:DurableObjectNamespace<StepsReviewBroker>;
 STEPS_OPERATOR_SIGNER?:StepsOperatorSignerBinding;
};
type Success<T>={ok:true;receipt:T};
type Denied={ok:false;status:400|401|404|409|429|503};
type Result<T>=Success<T>|Denied;
const objectName='doctorcoach/isolated-steps-review/v1';
const denied=(e:unknown):Denied=>{
 const status=e instanceof IdentityError&&[401,403,404].includes(e.status)?401:e instanceof AuthFailure?e.status:503;
 return {ok:false,status:status===400||status===401||status===404||status===409||status===429?status:503};
};
async function boundary<T>(run:()=>Promise<T>):Promise<Result<T>>{
 try{return {ok:true,receipt:await run()};}catch(e){return denied(e);}
}
const noHttp=()=>new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});

function configured(env:Env){
 if(!isStepsLabTarget(env)||env.DC_STEPS_BACKGROUND_API_ENABLED!=='true'||
    env.DC_STEPS_OPERATOR_SERVICE_ENABLED!=='true')throw new AuthFailure(404);
 validateStaging(env);
 const {DB,DC_AUTH_ORIGIN:origin,DC_SUPABASE_URL:project,DC_SUPABASE_PUBLIC_KEY:providerKey,
  DC_SESSION_KEY:encryptionKey,DC_LEGACY_ISSUER:legacyIssuer,DC_STEPS_OPERATOR_OWNER_ID:operatorOwnerId,
  DC_STEPS_OPERATOR_PUBLIC_JWK:publicKeyJSON,STEPS_REVIEW_BROKER:namespace,STEPS_OPERATOR_SIGNER:binding}=env;
 if(!DB||!origin||!project||!providerKey||!encryptionKey||!legacyIssuer||!namespace||!binding||
    !operatorOwnerId||operatorOwnerId.length>128||operatorOwnerId.trim()!==operatorOwnerId||
    /[\x00-\x1f\x7f]/.test(operatorOwnerId)||!publicKeyJSON||publicKeyJSON.length>2048||
    !['true','false'].includes(env.DC_USER_MANAGEMENT_ENABLED??''))throw new AuthFailure(503);
 const publicKey:JsonWebKey=JSON.parse(publicKeyJSON);
 return {db:DB,origin,project,providerKey,encryptionKey,legacyIssuer,operatorOwnerId,publicKey,namespace,binding,
  userManagementEnabled:env.DC_USER_MANAGEMENT_ENABLED==='true'};
}
const checkSid=(sid:unknown):string=>{
 if(typeof sid!=='string'||!/^[0-9a-f-]{72}$/.test(sid))throw new AuthFailure(401);
 return sid;
};
const checkPlatform=(platform:unknown):ActivityPlatform=>{
 if(platform!=='healthkit'&&platform!=='health_connect')throw new AuthFailure(400);
 return platform;
};
const checkCode=(code:unknown):string=>{
 if(typeof code!=='string'||!/^dcstepreview_[a-f0-9]{64}$/.test(code))throw new AuthFailure(401);
 return code;
};
function reviewInput(input:unknown):Observation{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==4||
    Object.keys(input).some(k=>!['platform','handoff','observedFingerprint','confirmedLive'].includes(k)))throw new AuthFailure(400);
 const value=input as Observation;
 if(value.confirmedLive!==true||typeof value.handoff!=='string'||value.handoff.length>256||
    typeof value.observedFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(value.observedFingerprint))throw new AuthFailure(400);
 return {platform:checkPlatform(value.platform),handoff:value.handoff,observedFingerprint:value.observedFingerprint,confirmedLive:true};
}

// One known object for the entire isolated-LAB ceremony. Routing all calls
// here avoids relying on unrelated Worker isolates sharing a Map. Invitations
// are deliberately volatile, bounded and never serialized to DO storage. A
// restart/eviction loses them; start a new live review, never reconstruct one.
// D1's atomic exact-version/session/consent guards remain the final authority.
// No raw session cookie, health payload, ticket or signing bytes are persisted.
export class StepsReviewBroker extends DurableObject<Env>{
 #ceremony?:Promise<Ceremony>;
 #get(){
  const config=configured(this.env);
  if(this.ctx.id.toString()!==config.namespace.idFromName(objectName).toString())throw new AuthFailure(404);
  if(!this.#ceremony){
   this.#ceremony=(async()=>{
    const auth=authStore(config.db,supabaseProvider(config.project,config.providerKey,stepsLabAuthFetch(this.env)),{
     legacyIssuer:config.legacyIssuer,origin:config.origin,encryptionKey:config.encryptionKey,
     allowNewAccounts:false,reservedEmails:[],userManagementEnabled:config.userManagementEnabled});
    const trust={origin:config.origin,publicKey:config.publicKey};
    const signer=await createStepsOperatorSigner({...trust,isolatedLab:true,enabled:true,binding:config.binding});
    return stepsOperatorReview(config.db,auth,{isolatedLab:true,enabled:true,operatorOwnerId:config.operatorOwnerId,trust,signer});
   })();
  }
  return this.#ceremony;
 }
 async open(sid:unknown,platform:unknown,confirmed:unknown){
  return boundary(async()=>{
   if(confirmed!==true)throw new AuthFailure(400);
   const s=checkSid(sid),p=checkPlatform(platform);
   return (await this.#get()).openRendezvous(s,p);
  });
 }
 async cancel(sid:unknown,code:unknown){
  return boundary(async()=>{
   const s=checkSid(sid),c=checkCode(code);
   await (await this.#get()).cancelRendezvous(s,c);
   return {cancelled:true as const};
  });
 }
 async approve(sid:unknown,code:unknown,observation:unknown){
  return boundary(async()=>{
   const s=checkSid(sid),c=checkCode(code),input=reviewInput(observation);
   const result=await (await this.#get()).approveRendezvous(s,c,input);
   // The operator needs only the acknowledgement, expiry and version. No
   // owner, session hash, key, pin ID or credential is returned.
   return {approved:true as const,expiresAt:result.expiresAt,version:result.version};
  });
 }
 fetch(){return noHttp();}
}

function broker(env:Env){
 const {namespace}=configured(env);
 return namespace.get(namespace.idFromName(objectName));
}
// These role-specific private RPC entrypoints have no generic dispatcher,
// arbitrary signing method, account selector or exposed DO namespace.
// Independent callers MUST keep them private and authenticate their own
// participants/operators, implement CSRF/limits at their own ingress, and
// never accept a raw sid from a request body or leak it via telemetry.
// The broker additionally verifies the actual live standalone cookie and
// exact operator principal for every privileged action.
export class StepsParticipantReview extends WorkerEntrypoint<Env>{
 async open(sid:unknown,platform:unknown,confirmed:unknown){
  try{return await broker(this.env).open(checkSid(sid),checkPlatform(platform),confirmed===true);}
  catch(e){return denied(e);}
 }
 async cancel(sid:unknown,code:unknown){
  try{return await broker(this.env).cancel(checkSid(sid),checkCode(code));}
  catch(e){return denied(e);}
 }
 fetch(){return noHttp();}
}
export class StepsIndependentOperator extends WorkerEntrypoint<Env>{
 async approve(sid:unknown,code:unknown,observation:unknown){
  try{return await broker(this.env).approve(checkSid(sid),checkCode(code),reviewInput(observation));}
  catch(e){return denied(e);}
 }
 fetch(){return noHttp();}
}

export default {fetch:noHttp};
