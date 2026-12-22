import {digest} from './crypto.ts';
import {parseNativeClaim,verifyNativeClaim} from './steps-native-proof.ts';
import {AuthFailure} from './provider.ts';
import {stepsEnrollmentStore,stepsEnrollmentPredicate} from './steps-enrollments.ts';
import {type authStore,type StepsSessionProof} from './auth-store.ts';
import {healthConsentGuard} from '../lib/consent-server.ts';
import {record,integer,timezone,parseDays,fail,type ActivityPlatform} from '../lib/activity.ts';

const consentRevision='steps-background-v1';
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// Keep acknowledgement valid for the entire maximum lifetime of any existing
// enrollment (0101), not merely the 60-second issuance validation window:
// a delayed claim with a future deadline can become valid later. Rotation
// consumes the source version; native must never reuse a released secret.
const releaseLifetime=3600000,releaseCapacity=8192;
const expiredReleases=`DELETE FROM activity_steps_release_cancellations WHERE token_hash IN (
 SELECT token_hash FROM activity_steps_release_cancellations WHERE expires_at<=${dbNow} ORDER BY expires_at LIMIT 128)`;
const notReleased=`NOT EXISTS(SELECT 1 FROM activity_steps_release_cancellations WHERE token_hash=? AND expires_at>${dbNow})`;
type GrantRow={owner_id:string;token_hash:string;session_hash:string;connection_id:string;generation:string;platform:ActivityPlatform;expires_at:number;enrollment_id:string|null};
// Neither this proof nor its backing session proof is serialized to clients.
type GrantProof=Readonly<{ownerId:string;connectionId:string;generation:string;platform:ActivityPlatform}>;
type Auth=Pick<ReturnType<typeof authStore>,'bindStepsSession'|'verifyStepsSession'|'stepsSessionGuard'>;
const validToken=(v:unknown):v is string=>typeof v==='string'&&/^dcsteps_[0-9a-f]{64}$/.test(v);
const validId=(v:unknown):string=>{
 if(typeof v!=='string'||v.length<1||v.length>128)throw new AuthFailure(400,'Invalid source');
 return v;
};

// Internal grant store: the public transport only calls issueNative(), which
// requires an enrolled-key signature and native-generated secret digest.
export function stepsGrantStore(db:D1Database,auth:Auth,requireEnrollment=true){
 const enrollments=stepsEnrollmentStore(db,auth);
 const proofs=new WeakMap<GrantProof,{row:GrantRow;session:StepsSessionProof}>();
 function writeGuard(p:GrantProof,ownerId:string,connectionId:string,generation:string){
  const entry=proofs.get(p);
  if(!entry||(requireEnrollment&&!entry.row.enrollment_id)||p.ownerId!==ownerId||p.connectionId!==connectionId||p.generation!==generation)throw new AuthFailure(401);
  const {row,session}=entry,s=auth.stepsSessionGuard(session,ownerId),consent=healthConsentGuard(ownerId);
  return {sql:`(${s.sql}) AND (${consent.sql}) AND EXISTS(
    SELECT 1 FROM activity_background_grants g JOIN activity_connections c
      ON c.id=g.connection_id AND c.owner_id=g.owner_id AND c.generation=g.generation AND c.platform=g.platform
    WHERE g.owner_id=? AND g.token_hash=? AND g.session_hash=? AND g.connection_id=? AND g.generation=? AND g.platform=?
    AND g.consent_revision=? AND g.enrollment_id IS ? AND (g.enrollment_id IS NULL OR EXISTS(
      SELECT 1 FROM activity_steps_enrollments e WHERE e.id=g.enrollment_id AND e.owner_id=g.owner_id AND e.session_hash=g.session_hash
      AND e.connection_id=g.connection_id AND e.generation=g.generation AND e.platform=g.platform AND e.expires_at>${dbNow}))
    AND g.expires_at>${dbNow} AND c.enabled=1 AND c.status='connected')`,
   args:[...s.args,...consent.args,ownerId,row.token_hash,session.sessionHash,connectionId,generation,row.platform,consentRevision,row.enrollment_id]};
 }
 async function authorize(token:string){
   if(!validToken(token))throw new AuthFailure(401);
   const row=await db.prepare(`SELECT * FROM activity_background_grants WHERE token_hash=? AND expires_at>${dbNow}`).bind(await digest(token)).first<GrantRow>();
   if(!row||(requireEnrollment&&!row.enrollment_id))throw new AuthFailure(401);
   const session=await auth.verifyStepsSession(row.session_hash,row.owner_id);
   const p=Object.freeze({ownerId:row.owner_id,connectionId:row.connection_id,generation:row.generation,platform:row.platform});
   proofs.set(p,{row,session});
   const guard=writeGuard(p,p.ownerId,p.connectionId,p.generation);
   if(!await db.prepare('SELECT 1 WHERE '+guard.sql).bind(...guard.args).first())throw new AuthFailure(401);
   return p;
  }
 return {
  // Read-only foreground context. A real opaque session cookie is validated
  // against the live provider and local identity, without extending idle time.
  // Accept only the platform, never an owner, session hash or source selector.
  // This metadata is NOT an enrollment approval, consent receipt or capability.
  async foregroundContext(sid:string,input:unknown){
   const p=record(input);
   if(Object.keys(p).length!==1||(p.platform!=='healthkit'&&p.platform!=='health_connect'))throw new AuthFailure(400);
   const session=await auth.bindStepsSession(sid),owner=session.ownerId;
   const guard=auth.stepsSessionGuard(session,owner),consent=healthConsentGuard(owner);
   // Recheck the exact live session, consent and active source in this single
   // query. Do not return auth proof, session hash, token, email or health data.
   const c=await db.prepare(`SELECT id,generation,platform,version,revision FROM activity_connections
      WHERE owner_id=? AND platform=? AND enabled=1 AND status='connected'
      AND version BETWEEN 1 AND 2147483646 AND revision BETWEEN 0 AND 2147483646
      AND (${guard.sql}) AND (${consent.sql})`)
    .bind(owner,p.platform,...guard.args,...consent.args).first<{id:string;generation:string;platform:ActivityPlatform;version:number;revision:number}>();
   if(!c)throw new AuthFailure(409);
   return {ownerId:owner,platform:c.platform,connectionId:c.id,generation:c.generation,
      version:c.version,revision:c.revision,consentRevision};
  },
  // Synthetic/internal issuance above the transport boundary is not public.
  // Native transport MUST use a signed digest from an explicitly pinned device.
  async issueNative(sid:string,input:unknown,origin:string,now:()=>number){
   const p=parseNativeClaim(input),session=await auth.bindStepsSession(sid),owner=session.ownerId;
   const pin=await enrollments.find(session,p.platform,p.connectionId,p.generation);
   if(!pin)throw new AuthFailure(401);
   const pinExpiry=await verifyNativeClaim(p,origin,session.sessionHash,owner,[pin],now()),e=stepsEnrollmentPredicate(pin);
   const s=auth.stepsSessionGuard(session,owner),consent=healthConsentGuard(owner);
   // Consume the exact signed connection version in the same D1 transaction
   // that activates the digest. A captured proof cannot be replayed after
   // rotation, release, or reconsent, even inside its 60-second lifetime.
   // No raw secret is accepted or returned by this operation.
   const [,consumed,issued]=await db.batch([
    db.prepare(expiredReleases),
    // Advance the signed version BEFORE activation; even a denied second
    // statement cannot create a grant without consuming its replay guard.
    db.prepare(`UPDATE activity_connections SET version=version+1
      WHERE owner_id=? AND id=? AND generation=? AND platform=? AND version=? AND enabled=1 AND status='connected'
      AND ?>${dbNow} AND NOT EXISTS(SELECT 1 FROM activity_background_grants WHERE token_hash=?) AND (${notReleased})
      AND (${s.sql}) AND (${consent.sql}) AND (${e.sql})`)
      .bind(owner,p.connectionId,p.generation,p.platform,p.version,p.deadline,p.tokenHash,p.tokenHash,...s.args,...consent.args,...e.args),
    db.prepare(`INSERT INTO activity_background_grants
      (owner_id,token_hash,session_hash,connection_id,generation,platform,consent_revision,created_at,expires_at,enrollment_id)
      SELECT c.owner_id,?,a.id_hash,c.id,c.generation,c.platform,?,${dbNow},MIN(${dbNow}+3600000,a.expires_at,?),?
      FROM activity_connections c JOIN dc_auth_sessions a ON a.id_hash=?
      WHERE changes()=1 AND c.owner_id=? AND c.id=? AND c.generation=? AND c.platform=? AND c.version=? AND c.enabled=1 AND c.status='connected'
      AND ?>${dbNow} AND (${notReleased}) AND (${s.sql}) AND (${consent.sql}) AND (${e.sql})
      ON CONFLICT(owner_id) DO UPDATE SET token_hash=excluded.token_hash,session_hash=excluded.session_hash,
      connection_id=excluded.connection_id,generation=excluded.generation,platform=excluded.platform,
      consent_revision=excluded.consent_revision,created_at=excluded.created_at,expires_at=excluded.expires_at,enrollment_id=excluded.enrollment_id`)
      .bind(p.tokenHash,consentRevision,pinExpiry,pin.id,session.sessionHash,owner,p.connectionId,p.generation,p.platform,p.version+1,p.deadline,p.tokenHash,...s.args,...consent.args,...e.args),
   ]);
   if(consumed.meta.changes!==1||issued.meta.changes!==1)throw new AuthFailure(409);
   const row=await db.prepare('SELECT expires_at FROM activity_background_grants WHERE owner_id=? AND token_hash=?').bind(owner,p.tokenHash).first<{expires_at:number}>();
   if(!row)throw new AuthFailure(409);
   return {expiresAt:row.expires_at,version:p.version+1};
  },
  // Legacy synthetic-only fixture helper. Runtime defaults to enrolled-only.
  async issue(sid:string,input:unknown){
   if(requireEnrollment)throw new AuthFailure(401);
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
    consent_revision=excluded.consent_revision,created_at=excluded.created_at,expires_at=excluded.expires_at,enrollment_id=NULL
    RETURNING expires_at`).bind(hash,consentRevision,session.sessionHash,owner,id,generation,version,...s.args,...consent.args).first<{expires_at:number}>();
   if(!row)throw new AuthFailure(409,'Source, consent or session changed');
   return {token,expiresAt:row.expires_at};
  },
  authorize,
  // Internal only: strictly steps-only write, never returns a feed or owner.
  // The caller cannot choose a target; it is derived from a freshly verified grant.
  async syncSnapshot(token:string,input:unknown){
   const proof=await authorize(token);
   const p=record(input);
   if(Object.keys(p).some(k=>!['revision','timezone','days'].includes(k)))fail('Unexpected background steps fields');
   const revision=integer(p.revision,1,2147483647),zone=timezone(p.timezone);
   const days=parseDays(p.days,proof.platform);
   // Both native readers capture one timezone and at most seven calendar
   // dates per observation. Do not let an upload change the feed's reporting
   // zone independently of its actual day windows, or collect a longer span.
   // Compare calendar labels in UTC, not elapsed local hours (DST is valid).
   if(days.some(d=>d.timezone!==zone)||days.length>7||
      Date.parse(days[days.length-1].date)-Date.parse(days[0].date)>6*86400000)
    fail('Invalid background steps reporting window');
   const provenance=proof.platform==='healthkit'?'healthkit:platform-aggregate':'health-connect:platform-aggregate';
   if(days.some(d=>d.provenance.length!==1||d.provenance[0]!==provenance))fail('Unexpected background steps provenance');
   // An all-unreadable query is not a successful observation. Use the narrow
   // reportStatus operation instead; never create a replacement of fake zeroes.
   if(!days.some(d=>d.steps!==null))fail('No readable background steps',409);
   const payload=JSON.stringify({timezone:zone,days}),serialized=JSON.stringify(days);
   const {ownerId,connectionId,generation}=proof,g=writeGuard(proof,ownerId,connectionId,generation);
   // One D1 batch transaction: the first statement checks live local authorization
   // and exact next revision (or identical retry) at mutation time. A queued
   // read may not be relabelled with a newer revision to replace a more recent
   // observation. Compare actual observation times across zones for the same
   // local date, and prohibit a stale zone switch even with disjoint dates.
   // The checks live in the write predicate, including foreground-write races.
   // changes() in the immediately following statement is SQLite's direct-row count for that
   // UPDATE, so a failed grant/revision check cannot insert even on a replay.
   // The update never changes source status; the grant remains connected. A
   // subsequent write failure rolls back revision, timestamp and all daily rows.
   const [updated]=await db.batch([
    db.prepare(`UPDATE activity_connections SET
      last_sync_at=CASE WHEN revision<? THEN ? ELSE last_sync_at END,
      version=CASE WHEN revision<? THEN version+1 ELSE version END,
      revision=?,payload_json=?,timezone=?
      WHERE owner_id=? AND id=? AND generation=? AND enabled=1 AND status='connected'
      AND ((revision=? AND NOT EXISTS(
        SELECT 1 FROM json_each(?) incoming JOIN activity_step_days previous
          ON previous.owner_id=activity_connections.owner_id
          AND previous.connection_id=activity_connections.id
          AND previous.generation=activity_connections.generation
          AND previous.activity_date=json_extract(incoming.value,'$.date')
        WHERE julianday(json_extract(previous.payload_json,'$.observedAt'))>
              julianday(json_extract(incoming.value,'$.observedAt'))
      ) AND (timezone=? OR NOT EXISTS(
        SELECT 1 FROM activity_step_days previous
        WHERE previous.owner_id=activity_connections.owner_id
          AND previous.connection_id=activity_connections.id
          AND previous.generation=activity_connections.generation
          AND julianday(json_extract(previous.payload_json,'$.observedAt'))>
            (SELECT MAX(julianday(json_extract(value,'$.observedAt'))) FROM json_each(?))
      ))) OR (revision=? AND payload_json=?)) AND (${g.sql})`)
     .bind(revision,new Date().toISOString(),revision,revision,payload,zone,
      ownerId,connectionId,generation,revision-1,serialized,zone,serialized,revision,payload,...g.args),
    db.prepare(`INSERT INTO activity_step_days(owner_id,connection_id,generation,activity_date,timezone,payload_json,revision)
      SELECT ?,?,?,json_extract(value,'$.date'),json_extract(value,'$.timezone'),value,?
      FROM json_each(?) WHERE changes()=1
      ON CONFLICT(owner_id,connection_id,generation,activity_date,timezone) DO UPDATE
        SET payload_json=excluded.payload_json,revision=excluded.revision
        WHERE activity_step_days.revision<excluded.revision`)
     .bind(ownerId,connectionId,generation,revision,serialized),
   ]);
   if(updated.meta.changes!==1)fail('Background authorization or revision changed',409);
   return {revision};
  },
  // A native read failure is not a new observation. Require the exact latest
  // acknowledged revision and freshly authorized source; the migration's
  // source-change trigger deletes the grant in the very same SQL statement.
  async reportStatus(token:string,input:unknown){
   const proof=await authorize(token),p=record(input);
   if(Object.keys(p).length!==2||Object.keys(p).some(k=>!['revision','status'].includes(k)))fail('Unexpected background status fields');
   const revision=integer(p.revision,0,2147483647),status=p.status;
   const allowed=proof.platform==='health_connect'
    ?['permission-required','provider-required','unavailable','error','no-readable-data']
    :['unavailable','error','no-readable-data'];
   // HealthKit deliberately cannot disclose read authorization/denial.
   if(typeof status!=='string'||!allowed.includes(status))fail('Invalid background read status');
   const {ownerId,connectionId,generation}=proof,g=writeGuard(proof,ownerId,connectionId,generation);
   const updated=await db.prepare(`UPDATE activity_connections SET status=?,version=version+1
    WHERE owner_id=? AND id=? AND generation=? AND enabled=1 AND status='connected'
    AND revision=? AND (${g.sql}) RETURNING id`)
    .bind(status,ownerId,connectionId,generation,revision,...g.args).first();
   if(!updated)fail('Background authorization or revision changed',409);
   return {revoked:true};
  },
  // Privacy-only capability surrender, including after provider failure or
  // lost acknowledgement. Cancel the exact digest and delete any activated
  // grant in one transaction, serialized with issueNative's guarded mutation.
  // No identity lookup, owner/source selection or response oracle about grants.
  async release(token:string){
   if(!validToken(token))throw new AuthFailure(401);
   const hash=await digest(token);
   const [,cancelled]=await db.batch([
    db.prepare(expiredReleases),
    // Bound table growth even for bearer values that never existed. At capacity
    // allow an existing cancellation's safe retry, never evict a live marker.
    db.prepare(`INSERT INTO activity_steps_release_cancellations(token_hash,expires_at)
      SELECT ?,${dbNow}+? WHERE EXISTS(SELECT 1 FROM activity_steps_release_cancellations WHERE token_hash=?)
      OR (SELECT COUNT(*) FROM activity_steps_release_cancellations)<?
      ON CONFLICT(token_hash) DO UPDATE SET expires_at=MAX(expires_at,excluded.expires_at)`)
     .bind(hash,releaseLifetime,hash,releaseCapacity),
    db.prepare('DELETE FROM activity_background_grants WHERE token_hash=?').bind(hash),
   ]);
   // Even when storage is saturated, delete this exact active grant. Do not
   // affirm cancellation of possibly in-flight issuance without a durable
   // marker; 503 is unconfirmed and may be retried. A DB failure rolls back both.
   if(cancelled.meta.changes!==1)throw new AuthFailure(503);
   return {revoked:true};
  },
  writeGuard,
  async revoke(sid:string,connectionId:string,generation:string){
   const id=validId(connectionId),gen=validId(generation);
   const session=await auth.bindStepsSession(sid),owner=session.ownerId,s=auth.stepsSessionGuard(session,owner);
   // Does not require health consent: a user may withdraw it before revoking.
   const removed=await db.prepare(`DELETE FROM ${requireEnrollment?'activity_steps_enrollments':'activity_background_grants'} WHERE owner_id=? AND connection_id=? AND generation=? AND (${s.sql}) RETURNING owner_id`).bind(owner,id,gen,...s.args).first();
   if(!removed)throw new AuthFailure(409,'Grant or session changed');
  },
 };
}
