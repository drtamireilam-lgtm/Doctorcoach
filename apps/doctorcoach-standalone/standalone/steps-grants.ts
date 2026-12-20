import {digest} from './crypto.ts';
import {AuthFailure} from './provider.ts';
import {type authStore,type StepsSessionProof} from './auth-store.ts';
import {healthConsentGuard} from '../lib/consent-server.ts';
import {record,integer,type ActivityPlatform} from '../lib/activity.ts';

const consentRevision='steps-background-v1';
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
type GrantRow={owner_id:string;token_hash:string;session_hash:string;connection_id:string;generation:string;platform:ActivityPlatform;expires_at:number};
// Neither this proof nor its backing session proof is serialized to clients.
type GrantProof=Readonly<{ownerId:string;connectionId:string;generation:string;platform:ActivityPlatform}>;
type Auth=Pick<ReturnType<typeof authStore>,'bindStepsSession'|'verifyStepsSession'|'stepsSessionGuard'>;
const validId=(v:unknown):string=>{
 if(typeof v!=='string'||v.length<1||v.length>128)throw new AuthFailure(400,'Invalid source');
 return v;
};

// Internal only. Future issuance MUST be same-origin, authenticated with the
// standalone cookie and restricted to explicit native background consent.
// A future upload endpoint must use authorize() per request and compose
// writeGuard() with the snapshot revision predicate in the same DB transaction.
export function stepsGrantStore(db:D1Database,auth:Auth){
 const proofs=new WeakMap<GrantProof,{row:GrantRow;session:StepsSessionProof}>();
 function writeGuard(p:GrantProof,ownerId:string,connectionId:string,generation:string){
  const entry=proofs.get(p);
  if(!entry||p.ownerId!==ownerId||p.connectionId!==connectionId||p.generation!==generation)throw new AuthFailure(401);
  const {row,session}=entry,s=auth.stepsSessionGuard(session,ownerId),consent=healthConsentGuard(ownerId);
  return {sql:`(${s.sql}) AND (${consent.sql}) AND EXISTS(
    SELECT 1 FROM activity_background_grants g JOIN activity_connections c
      ON c.id=g.connection_id AND c.owner_id=g.owner_id AND c.generation=g.generation AND c.platform=g.platform
    WHERE g.owner_id=? AND g.token_hash=? AND g.session_hash=? AND g.connection_id=? AND g.generation=? AND g.platform=?
    AND g.consent_revision=? AND g.expires_at>${dbNow} AND c.enabled=1 AND c.status='connected')`,
   args:[...s.args,...consent.args,ownerId,row.token_hash,session.sessionHash,connectionId,generation,row.platform,consentRevision]};
 }
 return {
  async issue(sid:string,input:unknown){
   const p=record(input);
   if(p.consent!==true||p.consentRevision!==consentRevision||Object.keys(p).some(k=>!['consent','consentRevision','connectionId','generation','version'].includes(k)))throw new AuthFailure(400,'Explicit background steps consent required');
   const id=validId(p.connectionId),generation=validId(p.generation),version=integer(p.version,1,2147483647);
   const session=await auth.bindStepsSession(sid),owner=session.ownerId;
   const token='dcsteps_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
   const hash=await digest(token),s=auth.stepsSessionGuard(session,owner),consent=healthConsentGuard(owner);
   // The DB clock and exact session/source/consent predicates govern issuance
   // AND rotation. A failed guarded insert never modifies a previous grant.
   const row=await db.prepare(`INSERT INTO activity_background_grants
    (owner_id,token_hash,session_hash,connection_id,generation,platform,consent_revision,created_at,expires_at)
    SELECT c.owner_id,?,a.id_hash,c.id,c.generation,c.platform,?,${dbNow},MIN(${dbNow}+3600000,a.expires_at)
    FROM activity_connections c JOIN dc_auth_sessions a ON a.id_hash=?
    WHERE c.owner_id=? AND c.id=? AND c.generation=? AND c.version=? AND c.enabled=1 AND c.status='connected'
    AND (${s.sql}) AND (${consent.sql})
    ON CONFLICT(owner_id) DO UPDATE SET token_hash=excluded.token_hash,session_hash=excluded.session_hash,
    connection_id=excluded.connection_id,generation=excluded.generation,platform=excluded.platform,
    consent_revision=excluded.consent_revision,created_at=excluded.created_at,expires_at=excluded.expires_at
    RETURNING expires_at`).bind(hash,consentRevision,session.sessionHash,owner,id,generation,version,...s.args,...consent.args).first<{expires_at:number}>();
   if(!row)throw new AuthFailure(409,'Source, consent or session changed');
   return {token,expiresAt:row.expires_at};
  },
  async authorize(token:string){
   if(typeof token!=='string'||!/^dcsteps_[0-9a-f]{64}$/.test(token))throw new AuthFailure(401);
   const row=await db.prepare(`SELECT * FROM activity_background_grants WHERE token_hash=? AND expires_at>${dbNow}`).bind(await digest(token)).first<GrantRow>();
   if(!row)throw new AuthFailure(401);
   const session=await auth.verifyStepsSession(row.session_hash,row.owner_id);
   const p=Object.freeze({ownerId:row.owner_id,connectionId:row.connection_id,generation:row.generation,platform:row.platform});
   proofs.set(p,{row,session});
   const guard=writeGuard(p,p.ownerId,p.connectionId,p.generation);
   if(!await db.prepare('SELECT 1 WHERE '+guard.sql).bind(...guard.args).first())throw new AuthFailure(401);
   return p;
  },
  writeGuard,
  async revoke(sid:string,connectionId:string,generation:string){
   const id=validId(connectionId),gen=validId(generation);
   const session=await auth.bindStepsSession(sid),owner=session.ownerId,s=auth.stepsSessionGuard(session,owner);
   // Does not require health consent: a user may withdraw it before revoking.
   const removed=await db.prepare(`DELETE FROM activity_background_grants WHERE owner_id=? AND connection_id=? AND generation=? AND (${s.sql}) RETURNING owner_id`).bind(owner,id,gen,...s.args).first();
   if(!removed)throw new AuthFailure(409,'Grant or session changed');
  },
 };
}
