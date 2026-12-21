import {AuthFailure} from './provider.ts';
import type {authStore,StepsSessionProof} from './auth-store.ts';
import type {StepsNativePin} from './steps-native-proof.ts';
import type {ActivityPlatform} from '../lib/activity.ts';
import {healthConsentGuard} from '../lib/consent-server.ts';
import {canonicalStepsPublicKey,verifyStepsHandoff,verifyStepsOperatorApproval,type StepsOperatorTrust,type StepsOperatorApproval} from './steps-operator-approval.ts';

export const stepsDbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
type Auth=Pick<ReturnType<typeof authStore>,'stepsSessionGuard'>;
type Row={id:string;owner_id:string;session_hash:string;connection_id:string;generation:string;platform:ActivityPlatform;public_x:string;public_y:string;expires_at:number};
export type EnrolledPin=StepsNativePin&Readonly<{id:string;sessionHash:string;connectionId:string;generation:string}>;
const isId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128;

export function stepsEnrollmentPredicate(pin:EnrolledPin){
 return {sql:`EXISTS(SELECT 1 FROM activity_steps_enrollments e WHERE e.id=? AND e.owner_id=? AND e.session_hash=? AND e.connection_id=? AND e.generation=? AND e.platform=? AND e.public_x=? AND e.public_y=? AND e.expires_at=? AND e.expires_at>${stepsDbNow})`,
  args:[pin.id,pin.ownerId,pin.sessionHash,pin.connectionId,pin.generation,pin.platform,pin.publicKey.x!,pin.publicKey.y!,pin.expiresAt]};
}

// INTERNAL trust boundary: only a controlled LAB operator workflow may call
// provision, after independent verification of the actual owner, device/key
// fingerprint and explicit local consent. A signed approval from an independently
// configured operator key is mandatory, not a caller-supplied boolean. No HTTP
// or generic bridge registration is provided; runtime stores have no trust key.
export function stepsEnrollmentStore(db:D1Database,auth:Auth,operatorTrust?:StepsOperatorTrust){
 const trust=operatorTrust?Object.freeze({origin:operatorTrust.origin,publicKey:Object.freeze({...operatorTrust.publicKey})}):undefined;
 return {
  async provision(session:StepsSessionProof,request:Readonly<{approval:StepsOperatorApproval;handoff:string;consent:boolean;consentRevision:string;connectionId:string;generation:string;version:number;revision:number;platform:ActivityPlatform;publicKey:JsonWebKey;expiresAt:number}>){
   // Snapshot caller fields before any asynchronous verification. No operator
   // trust configured means provisioning is unavailable in the runtime store.
   if(!trust||!request?.approval)throw new AuthFailure(401);
   const input=Object.freeze({...request,publicKey:Object.freeze({...request.publicKey}),approval:Object.freeze({...request.approval})});
   if(input.consent!==true||input.consentRevision!=='steps-background-v1'||
      !isId(input.connectionId)||!isId(input.generation)||
      !Number.isSafeInteger(input.version)||input.version<1||input.version>=2147483647||
      !Number.isSafeInteger(input.revision)||input.revision<0||input.revision>=2147483647||
      !Number.isSafeInteger(input.expiresAt)||(input.platform!=='healthkit'&&input.platform!=='health_connect'))throw new AuthFailure(400);
   const owner=session.ownerId,s=auth.stepsSessionGuard(session,owner),consent=healthConsentGuard(owner);
   const key=await canonicalStepsPublicKey(input.publicKey);
   const handed=await verifyStepsHandoff(trust.origin,session,input,input.handoff,input.approval.fingerprint);
   if(handed.x!==key.x||handed.y!==key.y)throw new AuthFailure(401);
   const deadline=await verifyStepsOperatorApproval(trust,session,input,key,input.approval,Date.now()),id=crypto.randomUUID();
   // Bounded cleanup of stale pins, including logged-out/expired parent sessions.
   // No activity data or unrelated token is touched.
   await db.prepare(`DELETE FROM activity_steps_enrollments WHERE id IN (
      SELECT e.id FROM activity_steps_enrollments e LEFT JOIN dc_auth_sessions a ON a.id_hash=e.session_hash
      WHERE e.expires_at<=${stepsDbNow} OR a.id_hash IS NULL OR a.revoked_at IS NOT NULL OR a.expires_at<=${stepsDbNow} OR a.last_seen<=${stepsDbNow}-3600000 LIMIT 64)`).run();
   const row=await db.prepare(`INSERT INTO activity_steps_enrollments
     (id,owner_id,session_hash,connection_id,generation,platform,public_x,public_y,created_at,expires_at)
     SELECT ?,c.owner_id,a.id_hash,c.id,c.generation,c.platform,?,?,${stepsDbNow},MIN(?,a.expires_at)
     FROM activity_connections c JOIN dc_auth_sessions a ON a.id_hash=?
     WHERE c.owner_id=? AND c.id=? AND c.generation=? AND c.platform=? AND c.version=? AND c.revision=? AND c.enabled=1 AND c.status='connected'
     AND ?>${stepsDbNow} AND ?<=${stepsDbNow}+3600000
     AND ?>${stepsDbNow} AND ?<=${stepsDbNow}+120000
     AND NOT EXISTS(SELECT 1 FROM activity_steps_enrollments e WHERE e.public_x=? AND e.public_y=? AND e.owner_id<>c.owner_id)
     AND (${s.sql}) AND (${consent.sql})
     ON CONFLICT(owner_id) DO UPDATE SET id=excluded.id,session_hash=excluded.session_hash,connection_id=excluded.connection_id,
       generation=excluded.generation,platform=excluded.platform,public_x=excluded.public_x,public_y=excluded.public_y,
       created_at=excluded.created_at,expires_at=excluded.expires_at RETURNING id,expires_at`)
    .bind(id,key.x,key.y,input.expiresAt,session.sessionHash,owner,input.connectionId,input.generation,input.platform,input.version,input.revision,
     input.expiresAt,input.expiresAt,deadline,deadline,key.x,key.y,...s.args,...consent.args).first<{id:string;expires_at:number}>();
   if(!row)throw new AuthFailure(409);
   return {id:row.id,expiresAt:row.expires_at,version:input.version+1};
  },
  async find(session:StepsSessionProof,platform:ActivityPlatform,connectionId:string,generation:string):Promise<EnrolledPin|null>{
   const owner=session.ownerId,s=auth.stepsSessionGuard(session,owner),consent=healthConsentGuard(owner);
   const e=await db.prepare(`SELECT e.* FROM activity_steps_enrollments e JOIN activity_connections c
     ON c.id=e.connection_id AND c.owner_id=e.owner_id AND c.generation=e.generation AND c.platform=e.platform
     WHERE e.owner_id=? AND e.session_hash=? AND e.platform=? AND e.connection_id=? AND e.generation=? AND e.expires_at>${stepsDbNow}
     AND c.enabled=1 AND c.status='connected' AND (${s.sql}) AND (${consent.sql})`)
    .bind(owner,session.sessionHash,platform,connectionId,generation,...s.args,...consent.args).first<Row>();
   return e?Object.freeze({id:e.id,ownerId:e.owner_id,sessionHash:e.session_hash,connectionId:e.connection_id,generation:e.generation,platform:e.platform,
     publicKey:Object.freeze({kty:'EC',crv:'P-256',x:e.public_x,y:e.public_y}),expiresAt:e.expires_at}):null;
  },
  async revoke(session:StepsSessionProof,id:string){
   const owner=session.ownerId,s=auth.stepsSessionGuard(session,owner);
   if(!isId(id))throw new AuthFailure(400);
   const result=await db.prepare(`DELETE FROM activity_steps_enrollments WHERE id=? AND owner_id=? AND session_hash=? AND (${s.sql}) RETURNING id`)
    .bind(id,owner,session.sessionHash,...s.args).first();
   if(!result)throw new AuthFailure(409);
  },
 };
}
