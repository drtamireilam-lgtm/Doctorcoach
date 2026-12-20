import {identityMapping,verifyIdentity,type VerifiedIdentity} from '../lib/identity-mapping.ts';
import {digest,random,tokenVault,verifyLink,type LinkProof} from './crypto.ts';
import {AuthFailure,type AuthProvider,type Tokens,type AuthProof} from './provider.ts';
export type StandaloneUser={userId:string;email:string;displayName:string};
type Session={id_hash:string;issuer:string;subject:string;email:string;tokens_cipher:string;version:number;created_at:number;last_seen:number;expires_at:number;refreshing:string|null;revoked_at:number|null};
export type AuthSettings={legacyIssuer:string;origin:string;encryptionKey:string;legacyPublicKey?:JsonWebKey;allowNewAccounts:boolean;reservedEmails:string[];now?:()=>number;userManagementEnabled?:boolean};
// Server-internal proof, never a credential or a request/response payload.
export type StepsSessionProof=Readonly<{ownerId:string;sessionHash:string;sessionVersion:number;validUntil:number}>;
export function authStore(db:D1Database,provider:AuthProvider,settings:AuthSettings){
 const now=settings.now??Date.now,vault=tokenVault(settings.encryptionKey),mapping=identityMapping(db,{legacyIssuer:settings.legacyIssuer,externalIssuers:[provider.issuer],now});
 const stepProofs=new WeakSet<StepsSessionProof>();
 const email=(value:string)=>{const v=value.trim().toLowerCase();if(v.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))throw new AuthFailure(400,'Invalid email');return v;};
 async function limit(id:string,max:number,windowMs:number){const at=now();await db.prepare('INSERT INTO dc_auth_limits(id,window_start,count) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END').bind(id,at,at-windowMs,at-windowMs,at).run();const row=await db.prepare('SELECT count FROM dc_auth_limits WHERE id=?').bind(id).first<{count:number}>();if(!row||row.count>max)throw new AuthFailure(429,'Try again later');}
 async function external(proof:AuthProof):Promise<VerifiedIdentity>{return verifyIdentity('server-verified',async()=>proof.claims,[provider.issuer],now());}
 async function getSessionHash(hash:string){if(!/^[0-9a-f]{64}$/.test(hash))return null;return db.prepare('SELECT * FROM dc_auth_sessions WHERE id_hash=?').bind(hash).first<Session>();}
 async function getSession(sid:string){if(!/^[0-9a-f-]{72}$/.test(sid))return null;return getSessionHash(await digest(sid));}
 async function revoke(row:Session){await db.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=? AND revoked_at IS NULL').bind(now(),row.id_hash).run();}
 async function unlocked(hash:string){for(let i=0;i<30;i++){const row=await getSessionHash(hash);if(!row||!row.refreshing||row.revoked_at!==null)return row;await new Promise(resolve=>setTimeout(resolve,Math.min(250,25*2**i)));}throw new AuthFailure(503,'Session refresh is in progress');}
 // Hash lookup is internal only. The normal cookie validator still requires the opaque cookie format.
 async function validate(sid:string){if(!/^[0-9a-f-]{72}$/.test(sid))throw new AuthFailure(401);return validateHash(await digest(sid),true);}
 async function validateHash(hash:string,touch:boolean){let row=await unlocked(hash);if(!row||row.revoked_at!==null||row.expires_at<=now()||row.last_seen<=now()-3600000||row.issuer!==provider.issuer||row.refreshing)throw new AuthFailure(401);
  let tokens=await vault.open<Tokens>(row.tokens_cipher,row.id_hash);
  if(tokens.expires_at<=now()+30000){
   const operation=random();await db.prepare('UPDATE dc_auth_sessions SET refreshing=?,version=version+1 WHERE id_hash=? AND version=? AND refreshing IS NULL AND revoked_at IS NULL').bind(operation,row.id_hash,row.version).run();const lock=await getSessionHash(hash);if(!lock||lock.revoked_at!==null)throw new AuthFailure(401);if(lock.version!==row.version+1||lock.refreshing!==operation)return validateHash(hash,touch);
   try{tokens=await provider.refresh(tokens.refresh_token);const proof=await provider.authenticate(tokens.access_token);if(!proof||proof.claims.subject!==row.subject||proof.email!==row.email)throw new AuthFailure(401);const cipher=await vault.seal(tokens,row.id_hash);await db.prepare('UPDATE dc_auth_sessions SET tokens_cipher=?,refreshing=NULL WHERE id_hash=? AND version=? AND refreshing=? AND revoked_at IS NULL').bind(cipher,row.id_hash,lock.version,operation).run();row=await getSessionHash(hash);if(!row||row.refreshing||row.revoked_at!==null)throw new AuthFailure(401);}catch{await revoke(lock);throw new AuthFailure(401);}
  }
  const checkedAt=now(),proof=await provider.authenticate(tokens.access_token);if(!proof||proof.claims.subject!==row.subject||proof.email!==row.email)throw new AuthFailure(401);
  if(touch)await db.prepare('UPDATE dc_auth_sessions SET last_seen=? WHERE id_hash=? AND revoked_at IS NULL').bind(now(),row.id_hash).run();
  const current=await getSessionHash(hash);
  if(!current||current.revoked_at!==null||current.expires_at<=now()||(!touch&&(current.version!==row.version||current.refreshing||current.last_seen<=now()-3600000)))throw new AuthFailure(401);
  return {row:current,proof,identity:await external(proof),tokens,checkedAt};
 }
 async function userFor(identity:VerifiedIdentity):Promise<StandaloneUser|null>{let principal:{userId:string};try{principal=await mapping.resolve(identity);}catch(e){if((e as {status?:number}).status===404)return null;throw e;}const detail=await db.prepare('SELECT email,display_name FROM dc_identity_details WHERE principal_id=?').bind(principal.userId).first<{email:string;display_name:string}>();if(!detail)throw new AuthFailure(403,'Account needs verified identity details');return {userId:principal.userId,email:detail.email,displayName:detail.display_name};}
 // This guard must be included in the same SQL write/batch as any future
 // steps-grant or snapshot mutation, in addition to the grant/connection guard.
 // Use the DB clock so a proof expiring while queued cannot authorize a write.
 const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
 function stepsSessionGuard(proof:StepsSessionProof,ownerId:string){
  if(!stepProofs.has(proof)||proof.ownerId!==ownerId||proof.validUntil<=now())throw new AuthFailure(401);
  const management=settings.userManagementEnabled?
   " AND EXISTS(SELECT 1 FROM dc_managed_users m WHERE m.user_id=p.id AND m.status='active') AND NOT EXISTS(SELECT 1 FROM dc_management_grants g WHERE g.user_id=p.id AND g.permission='secretary')":"";
  return {sql:`EXISTS(SELECT 1 FROM dc_auth_sessions s JOIN dc_identity_aliases a ON a.issuer=s.issuer AND a.subject=s.subject
   JOIN dc_identity_principals p ON p.id=a.principal_id JOIN dc_identity_details d ON d.principal_id=p.id
   WHERE s.id_hash=? AND s.version=? AND s.issuer=? AND s.revoked_at IS NULL AND s.refreshing IS NULL
   AND s.expires_at>${dbNow} AND s.last_seen>${dbNow}-3600000 AND ?>${dbNow}
   AND p.id=? AND p.state='active' AND NOT EXISTS(SELECT 1 FROM account_deletions x WHERE x.user_id=p.id)${management})`,args:[proof.sessionHash,proof.sessionVersion,provider.issuer,proof.validUntil,proof.ownerId]};
 }
 async function makeStepsProof(v:Awaited<ReturnType<typeof validateHash>>,expectedOwner?:string){
  const user=await userFor(v.identity);if(!user||(expectedOwner!==undefined&&user.userId!==expectedOwner))throw new AuthFailure(401);
  // A short-lived proof of a live provider check, not an offline authorization.
  // Background verification never extends the foreground inactivity clock.
  const proof=Object.freeze({ownerId:user.userId,sessionHash:v.row.id_hash,sessionVersion:v.row.version,validUntil:Math.min(v.checkedAt+30000,v.identity.expiresAt,v.row.expires_at,v.row.last_seen+3600000)});
  stepProofs.add(proof);const guard=stepsSessionGuard(proof,user.userId);
  if(!await db.prepare('SELECT 1 WHERE '+guard.sql).bind(...guard.args).first())throw new AuthFailure(401);
  return proof;
 }
 return {
  // Called only by a future same-origin, explicitly consented grant issuer.
  async bindStepsSession(sid:string){if(!/^[0-9a-f-]{72}$/.test(sid))throw new AuthFailure(401);return makeStepsProof(await validateHash(await digest(sid),false));},
  // Called only with a session hash + owner retrieved from a server-owned grant.
  // Neither this hash nor the returned proof is accepted by any public API.
  async verifyStepsSession(sessionHash:string,expectedOwner:string){
   if(!/^[0-9a-f]{64}$/.test(sessionHash)||!expectedOwner)throw new AuthFailure(401);
   if(!await db.prepare('SELECT 1 FROM dc_auth_sessions s JOIN dc_identity_aliases a ON a.issuer=s.issuer AND a.subject=s.subject WHERE s.id_hash=? AND a.principal_id=?').bind(sessionHash,expectedOwner).first())throw new AuthFailure(401);
   return makeStepsProof(await validateHash(sessionHash,false),expectedOwner);
  },
  stepsSessionGuard,
  async limitOAuth(ip:string){await limit('oauth-ip:'+await digest(ip),20,3600000);},
  async acceptOAuth(tokens:Tokens){
   const proof=await provider.authenticate(tokens.access_token),at=now();
   if(!proof||at-proof.claims.authenticatedAt>60000||proof.claims.authenticatedAt>at+30000||tokens.expires_at<=at)throw new AuthFailure(401);
   const identity=await external(proof),sid=random(),hash=await digest(sid),cipher=await vault.seal(tokens,hash);
   await db.prepare('INSERT INTO dc_auth_sessions(id_hash,issuer,subject,email,tokens_cipher,created_at,last_seen,expires_at) VALUES(?,?,?,?,?,?,?,?)').bind(hash,provider.issuer,identity.subject,email(proof.email),cipher,at,at,at+12*3600000).run();
   return {sid,user:await userFor(identity)};
  },
  async pending(challenge:string){
   if(!/^[0-9a-f-]{72}$/.test(challenge))return {pending:false as const};
   const c=await db.prepare('SELECT email,expires_at FROM dc_auth_challenges WHERE id_hash=? AND consumed_at IS NULL AND expires_at>? AND attempts<5').bind(await digest(challenge),now()).first<{email:string;expires_at:number}>();
   return c?{pending:true as const,email:c.email,resendAt:c.expires_at-9*60000}:{pending:false as const};
  },
  async send(value:string,ip:string){const e=email(value);await limit('send-email:'+await digest(e),1,60000);await limit('send-ip:'+await digest(ip),10,3600000);await limit('daily:'+await digest(e),10,86400000);await provider.send(e);const challenge=random();await db.prepare('INSERT INTO dc_auth_challenges(id_hash,email,expires_at) VALUES(?,?,?)').bind(await digest(challenge),e,now()+10*60000).run();return {challenge};},
  async verify(challenge:string,code:string){if(!/^[0-9a-f-]{72}$/.test(challenge)||!/^\d{6,8}$/.test(code))throw new AuthFailure(400,'Invalid code');const id=await digest(challenge);await db.prepare('UPDATE dc_auth_challenges SET attempts=attempts+1 WHERE id_hash=? AND consumed_at IS NULL').bind(id).run();const c=await db.prepare('SELECT email,expires_at,attempts,consumed_at FROM dc_auth_challenges WHERE id_hash=?').bind(id).first<{email:string;expires_at:number;attempts:number;consumed_at:number|null}>();if(!c||c.consumed_at!==null||c.expires_at<=now()||c.attempts>5)throw new AuthFailure(401,'Invalid or expired code');const tokens=await provider.verify(c.email,code),proof=await provider.authenticate(tokens.access_token);if(!proof||proof.email!==c.email||now()-proof.claims.authenticatedAt>60000)throw new AuthFailure(401);
   const sid=random(),hash=await digest(sid),cipher=await vault.seal(tokens,hash),at=now();await db.batch([
    db.prepare('INSERT INTO dc_auth_sessions(id_hash,issuer,subject,email,tokens_cipher,created_at,last_seen,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM dc_auth_challenges WHERE id_hash=? AND consumed_at IS NULL AND expires_at>? AND attempts<=5)').bind(hash,provider.issuer,proof.claims.subject,proof.email,cipher,at,at,at+12*3600000,id,at),
    db.prepare('UPDATE dc_auth_challenges SET consumed_at=? WHERE id_hash=? AND consumed_at IS NULL AND EXISTS(SELECT 1 FROM dc_auth_sessions WHERE id_hash=?)').bind(at,id,hash),
   ]);if(!await getSession(sid))throw new AuthFailure(401);return {sid,user:await userFor(await external(proof))};
  },
  async current(sid:string){const v=await validate(sid);return {user:await userFor(v.identity),subject:v.row.subject,email:v.proof.email,authenticatedAt:v.proof.claims.authenticatedAt};},
  async register(sid:string){const v=await validate(sid);if(now()-v.proof.claims.authenticatedAt>10*60000)throw new AuthFailure(401,'Sign in again');const existing=await userFor(v.identity);if(existing)return existing;if(!settings.allowNewAccounts)throw new AuthFailure(403,'New accounts not enabled');const e=email(v.proof.email);
   // Email can reserve/deny enrollment, but can NEVER resolve an existing owner.
   const reserved=await db.prepare('SELECT 1 found FROM dc_reserved_emails WHERE email=? UNION SELECT 1 FROM care_staff WHERE email=? LIMIT 1').bind(e,e).first();if(reserved||settings.reservedEmails.map(x=>x.toLowerCase()).includes(e))throw new AuthFailure(409,'Existing account needs ownership verification');await mapping.createAccount(v.identity,id=>[
    db.prepare('INSERT INTO dc_identity_details(principal_id,email,display_name,legacy) SELECT ?,?,?,0 WHERE EXISTS(SELECT 1 FROM dc_identity_aliases WHERE principal_id=? AND issuer=? AND subject=?) ON CONFLICT DO NOTHING').bind(id,e,e,id,v.identity.issuer,v.identity.subject),
   ]);return (await userFor(v.identity))!;
  },
  async inspectLink(sid:string,token:string){if(!settings.legacyPublicKey)throw new AuthFailure(503);const v=await validate(sid);if(now()-v.proof.claims.authenticatedAt>10*60000)throw new AuthFailure(401);if(await userFor(v.identity))throw new AuthFailure(409);const p=await verifyLink(token,settings.legacyPublicKey,settings.legacyIssuer,settings.origin,now());if(p.target!==v.row.subject)throw new AuthFailure(403);const used=await db.prepare('SELECT nonce FROM dc_legacy_link_receipts WHERE nonce=?').bind(p.nonce).first();if(used)throw new AuthFailure(409);return {existingEmail:email(p.email),signInEmail:v.proof.email};},
  async link(sid:string,token:string,confirmed:boolean){if(!settings.legacyPublicKey||confirmed!==true)throw new AuthFailure(400,'Link confirmation required');const v=await validate(sid);if(now()-v.proof.claims.authenticatedAt>10*60000)throw new AuthFailure(401);const p=await verifyLink(token,settings.legacyPublicKey,settings.legacyIssuer,settings.origin,now());if(p.target!==v.row.subject)throw new AuthFailure(403,'Wrong link target');
   const legacy=await verifyIdentity(token,async()=>({issuer:p.iss,subject:p.sub,authenticatedAt:p.iat,expiresAt:p.exp}),[settings.legacyIssuer],now());await mapping.registerLegacy(legacy);const old=await db.prepare('SELECT email FROM dc_identity_details WHERE principal_id=?').bind(p.sub).first<{email:string}>();if(old&&old.email!==p.email)throw new AuthFailure(409,'Canonical identity changed');
   const used=await db.prepare('SELECT nonce FROM dc_legacy_link_receipts WHERE nonce=?').bind(p.nonce).first();if(used)throw new AuthFailure(409,'Proof already used');const challenge=await mapping.beginLink(legacy,v.identity);// Finalize ownership details and one-time proof in the same transaction as the alias.
   await mapping.completeLink(challenge.ticket,legacy,v.identity,true,receipt=>{
    const guard='EXISTS(SELECT 1 FROM dc_identity_link_receipts WHERE challenge_id=? AND operation_id=?)';
    return [
     db.prepare(`INSERT INTO dc_identity_details(principal_id,email,display_name,legacy) SELECT ?,?,?,1 WHERE ${guard} ON CONFLICT DO NOTHING`).bind(p.sub,email(p.email),email(p.email),receipt.challengeId,receipt.operationId),
     db.prepare(`INSERT INTO dc_legacy_link_receipts(nonce,subject,principal_id,created_at) SELECT ?,?,?,? WHERE ${guard}`).bind(p.nonce,v.row.subject,p.sub,now(),receipt.challengeId,receipt.operationId),
    ];
   });return (await userFor(v.identity))!;
  },
  async logout(sid:string){const row=await getSession(sid);if(!row)return;await revoke(row);try{const t=await vault.open<Tokens>(row.tokens_cipher,row.id_hash);await provider.logout(t.access_token);}catch{/* Local revocation still immediately denies this opaque cookie. */}},
 };
}
