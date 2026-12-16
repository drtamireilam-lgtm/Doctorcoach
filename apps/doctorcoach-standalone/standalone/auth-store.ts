import {identityMapping,verifyIdentity,type VerifiedIdentity} from '../lib/identity-mapping.ts';
import {digest,random,tokenVault,verifyLink,type LinkProof} from './crypto.ts';
import {AuthFailure,type AuthProvider,type Tokens,type AuthProof} from './provider.ts';
export type StandaloneUser={userId:string;email:string;displayName:string};
type Session={id_hash:string;issuer:string;subject:string;email:string;tokens_cipher:string;version:number;created_at:number;last_seen:number;expires_at:number;refreshing:string|null;revoked_at:number|null};
export type AuthSettings={legacyIssuer:string;origin:string;encryptionKey:string;legacyPublicKey?:JsonWebKey;allowNewAccounts:boolean;reservedEmails:string[];now?:()=>number};
export function authStore(db:D1Database,provider:AuthProvider,settings:AuthSettings){
 const now=settings.now??Date.now,vault=tokenVault(settings.encryptionKey),mapping=identityMapping(db,{legacyIssuer:settings.legacyIssuer,externalIssuers:[provider.issuer],now});
 const email=(value:string)=>{const v=value.trim().toLowerCase();if(v.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))throw new AuthFailure(400,'Invalid email');return v;};
 async function limit(id:string,max:number,windowMs:number){const at=now();await db.prepare('INSERT INTO dc_auth_limits(id,window_start,count) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END').bind(id,at,at-windowMs,at-windowMs,at).run();const row=await db.prepare('SELECT count FROM dc_auth_limits WHERE id=?').bind(id).first<{count:number}>();if(!row||row.count>max)throw new AuthFailure(429,'Try again later');}
 async function external(proof:AuthProof):Promise<VerifiedIdentity>{return verifyIdentity('server-verified',async()=>proof.claims,[provider.issuer],now());}
 async function getSession(sid:string){if(!/^[0-9a-f-]{72}$/.test(sid))return null;return db.prepare('SELECT * FROM dc_auth_sessions WHERE id_hash=?').bind(await digest(sid)).first<Session>();}
 async function revoke(row:Session){await db.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=? AND revoked_at IS NULL').bind(now(),row.id_hash).run();}
 async function unlocked(sid:string){for(let i=0;i<30;i++){const row=await getSession(sid);if(!row||!row.refreshing||row.revoked_at!==null)return row;await new Promise(resolve=>setTimeout(resolve,Math.min(250,25*2**i)));}throw new AuthFailure(503,'Session refresh is in progress');}
 async function validate(sid:string){let row=await unlocked(sid);if(!row||row.revoked_at!==null||row.expires_at<=now()||row.last_seen<=now()-3600000||row.issuer!==provider.issuer||row.refreshing)throw new AuthFailure(401);
  let tokens=await vault.open<Tokens>(row.tokens_cipher,row.id_hash);
  if(tokens.expires_at<=now()+30000){
   const operation=random();await db.prepare('UPDATE dc_auth_sessions SET refreshing=?,version=version+1 WHERE id_hash=? AND version=? AND refreshing IS NULL AND revoked_at IS NULL').bind(operation,row.id_hash,row.version).run();const lock=await getSession(sid);if(!lock||lock.revoked_at!==null)throw new AuthFailure(401);if(lock.version!==row.version+1||lock.refreshing!==operation)return validate(sid);
   try{tokens=await provider.refresh(tokens.refresh_token);const proof=await provider.authenticate(tokens.access_token);if(!proof||proof.claims.subject!==row.subject||proof.email!==row.email)throw new AuthFailure(401);const cipher=await vault.seal(tokens,row.id_hash);await db.prepare('UPDATE dc_auth_sessions SET tokens_cipher=?,refreshing=NULL WHERE id_hash=? AND version=? AND refreshing=? AND revoked_at IS NULL').bind(cipher,row.id_hash,lock.version,operation).run();row=await getSession(sid);if(!row||row.refreshing||row.revoked_at!==null)throw new AuthFailure(401);}catch{await revoke(lock);throw new AuthFailure(401);}
  }
  const proof=await provider.authenticate(tokens.access_token);if(!proof||proof.claims.subject!==row.subject||proof.email!==row.email)throw new AuthFailure(401);
  await db.prepare('UPDATE dc_auth_sessions SET last_seen=? WHERE id_hash=? AND revoked_at IS NULL').bind(now(),row.id_hash).run();const current=await getSession(sid);if(!current||current.revoked_at!==null||current.expires_at<=now())throw new AuthFailure(401);return {row:current,proof,identity:await external(proof),tokens};
 }
 async function userFor(identity:VerifiedIdentity):Promise<StandaloneUser|null>{let principal:{userId:string};try{principal=await mapping.resolve(identity);}catch(e){if((e as {status?:number}).status===404)return null;throw e;}const detail=await db.prepare('SELECT email,display_name FROM dc_identity_details WHERE principal_id=?').bind(principal.userId).first<{email:string;display_name:string}>();if(!detail)throw new AuthFailure(403,'Account needs verified identity details');return {userId:principal.userId,email:detail.email,displayName:detail.display_name};}
 return {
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
   ]);if(!await getSession(sid))throw new AuthFailure(401);return {sid,email:proof.email,user:await userFor(await external(proof))};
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
