import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {platform,client,stranger,profile} from './platform-db.mjs';
import {authStore} from '../standalone/auth-store.ts';
import {authGateway,sessionCookie,challengeCookie,sanitize,safeReturn} from '../standalone/gateway.ts';
import {signLink,tokenVault} from '../standalone/crypto.ts';
import {legacyLinkBridge} from '../standalone/legacy-bridge.ts';
import {supabaseProvider} from '../standalone/provider.ts';
import {defaultPrescription} from '../lib/training.ts';
import {nextSetLoad,setEstimated1RM} from '../lib/set-load.ts';
import {isStaff} from '../lib/staff.ts';
import {syntheticStepsOperator} from './steps-operator-fixture.mjs';
const schema=await readFile(new URL('../standalone/migrations/0001_identity.sql',import.meta.url),'utf8');
const origin='https://staging.example.test',issuer='https://auth.example.test/auth/v1',legacyIssuer='sites:synthetic-old';
async function setup(t){const f=platform(t);f.sql.exec(schema);let time=Date.now(),seq=0,refreshes=0;const tokens=new Map(),codes=new Map(),revoked=new Set();
 function mint(email,subject=randomUUID(),authenticatedAt=time){const n=String(++seq),value={access_token:'synthetic.access.'+n,refresh_token:'refresh-'+n,expires_at:time+5*60000};tokens.set(value.access_token,{claims:{issuer,subject,authenticatedAt,expiresAt:value.expires_at},email});return value;}
 const provider={issuer,async send(email){codes.set(email,{code:'123456',at:time});},async verify(email,code){const c=codes.get(email);if(!c||c.code!==code||time-c.at>=10*60000)throw new Error('invalid');codes.delete(email);return mint(email);},async authenticate(token){const p=tokens.get(token);return p&&!revoked.has(p.claims.subject)&&p.claims.expiresAt>time?p:null;},async refresh(refresh){refreshes++;const token=[...tokens.keys()].find(k=>k.endsWith('.'+refresh.slice(8))),p=tokens.get(token);if(!p||revoked.has(p.claims.subject))throw new Error('revoked');return mint(p.email,p.claims.subject,p.claims.authenticatedAt);},async logout(token){const p=tokens.get(token);if(p)revoked.add(p.claims.subject);}};
 const legacyKeys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),externalKeys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const legacyPrivate=await crypto.subtle.exportKey('jwk',legacyKeys.privateKey),legacyPublic=await crypto.subtle.exportKey('jwk',legacyKeys.publicKey),externalPrivate=await crypto.subtle.exportKey('jwk',externalKeys.privateKey),externalPublic=await crypto.subtle.exportKey('jwk',externalKeys.publicKey);
 const settings={legacyIssuer,origin,encryptionKey:Buffer.alloc(32,7).toString('base64'),legacyPublicKey:legacyPublic,externalPrivateKey:externalPrivate,allowNewAccounts:true,reservedEmails:['doctor@example.test'],now:()=>time};
 const store=authStore(f.db,provider,settings),gateway=authGateway(f.db,provider,settings);
 const login=async email=>{const c=await store.send(email,'ip-'+email);return store.verify(c.challenge,'123456');};
 const legacyProof=async(sid,subject=client.userId,email=client.email,extra={})=>{const current=await store.current(sid);return signLink({iss:legacyIssuer,aud:origin,sub:subject,target:current.subject,email,nonce:randomUUID()+randomUUID(),iat:time,exp:time+300000,...extra},legacyPrivate);};
 const api=async(path,body={},cookie='',extras={})=>gateway.handle(new Request(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json',cookie,...extras},body:JSON.stringify(body)}),async req=>Response.json({user:req.headers.get('oai-authenticated-user-id'),email:req.headers.get('oai-authenticated-user-email')}));
 return {...f,store,provider,gateway,settings,login,legacyProof,api,legacyPrivate,externalPublic,now:()=>time,advance:n=>{time+=n;},refreshes:()=>refreshes,revoked};
}
test('fresh start registers distinct owner and personal accounts before reserving the owner; no legacy identity or data is imported',async t=>{
 const f=await setup(t);
 const ownerEmail='fresh-owner@example.test',personalEmail='fresh-personal@example.test';
 const ownerLogin=await f.login(ownerEmail),owner=await f.store.register(ownerLogin.sid);
 const personalLogin=await f.login(personalEmail),personal=await f.store.register(personalLogin.sid);
 assert.notEqual(owner.userId,personal.userId);
 f.settings.reservedEmails.push(ownerEmail);
 assert.equal((await f.store.register(ownerLogin.sid)).userId,owner.userId);
 assert.equal(isStaff(owner,ownerEmail),true);
 assert.equal(isStaff(personal,ownerEmail),false);
 assert.equal((await f.store.current(personalLogin.sid)).user.userId,personal.userId);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_details WHERE legacy=1').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_legacy_link_receipts').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_profiles').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM training_sessions').get().n,0);
});
test('wrong, expired and replayed OTP cannot create an application session; retry with correct code succeeds',async t=>{
 const f=await setup(t),c=await f.store.send('new@example.test','ip');await assert.rejects(f.store.verify(c.challenge,'999999'));const r=await f.store.verify(c.challenge,'123456');assert.equal(r.user,null);await assert.rejects(f.store.verify(c.challenge,'123456'));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_auth_sessions').get().n,1);
 const next=await f.store.send('later@example.test','ip2');f.advance(600001);await assert.rejects(f.store.verify(next.challenge,'123456'));
});
test('five wrong attempts close the challenge and OTP send cooldown survives a new browser',async t=>{
 const f=await setup(t),c=await f.store.send('new@example.test','ip');for(let i=0;i<5;i++)await assert.rejects(f.store.verify(c.challenge,'999999'));await assert.rejects(f.store.verify(c.challenge,'123456'));await assert.rejects(f.store.send('new@example.test','different-ip'),e=>e.status===429);
});
test('registration is explicit and preserves a separate principal; matching a reserved email cannot gain staff access',async t=>{
 const f=await setup(t),r=await f.login('doctor@example.test');await assert.rejects(f.store.register(r.sid),e=>e.status===409);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_aliases').get().n,0);
 const newSession=await f.login('new@example.test'),user=await f.store.register(newSession.sid);assert.match(user.userId,/^dc:/);assert.equal((await f.store.current(newSession.sid)).user.userId,user.userId);
 const body=await (await f.api('/api/account',{},`${sessionCookie}=${r.sid}`)).json();assert.equal(body.user,null);
});
test('forged identity headers are stripped, cookie fixation and cross-site mutations are rejected',async t=>{
 const f=await setup(t);const fake=await f.api('/api/account',{},'',{'oai-authenticated-user-id':'doctor','oai-authenticated-user-email':'doctor@example.test'});assert.deepEqual(await fake.json(),{user:null,email:null});
 const r=await f.login('new@example.test');await f.store.register(r.sid);
 const res=await f.api('/auth/logout',{},`${sessionCookie}=${r.sid}`,{origin:'https://evil.test'});assert.equal(res.status,403);assert.ok((await f.store.current(r.sid)).user);
 assert.equal((await f.api('/api/account',{},`${sessionCookie}=${r.sid}; ${sessionCookie}=${r.sid}`)).status,200);assert.equal((await (await f.api('/api/account',{},`${sessionCookie}=${r.sid}; ${sessionCookie}=${r.sid}`)).json()).user,null);
});
test('refresh keeps identity, tokens are encrypted server-side, logout invalidates replay immediately',async t=>{
 const f=await setup(t),r=await f.login('new@example.test'),u=await f.store.register(r.sid),row=f.sql.prepare('SELECT * FROM dc_auth_sessions').get();assert.ok(!row.tokens_cipher.includes('synthetic'));f.advance(5*60000);assert.equal((await f.store.current(r.sid)).user.userId,u.userId);assert.equal(f.refreshes(),1);
 await f.store.logout(r.sid);await assert.rejects(f.store.current(r.sid));const request=await f.api('/api/account',{},`${sessionCookie}=${r.sid}`,{'oai-authenticated-user-id':'client'});assert.equal((await request.json()).user,null);
});
test('idle or absolute expiry, provider revocation, mapping disable and outages fail closed',async t=>{
 for(const scenario of ['idle','revoked','blocked','outage']){const f=await setup(t),r=await f.login('new'+scenario+'@example.test'),u=await f.store.register(r.sid);if(scenario==='idle')f.advance(3600001);if(scenario==='revoked')f.revoked.add((await f.store.current(r.sid)).subject);if(scenario==='blocked')f.sql.prepare("UPDATE dc_identity_principals SET state='blocked' WHERE id=?").run(u.userId);if(scenario==='outage')f.provider.authenticate=async()=>{throw new Error('offline');};await assert.rejects(f.store.current(r.sid));}
});
test('dual verified bridge proof binds the exact external subject and canonical old user, not their emails',async t=>{
 const f=await setup(t),r=await f.login('different-email@example.test');await f.connect();const proof=await f.legacyProof(r.sid);await assert.rejects(f.store.link(r.sid,proof,false));const linked=await f.store.link(r.sid,proof,true);assert.equal(linked.userId,client.userId);assert.equal(linked.email,client.email);await assert.rejects(f.store.link(r.sid,proof,true));
 const other=await f.login('other@example.test');await assert.rejects(f.store.link(other.sid,await f.legacyProof(r.sid),true));assert.equal((await f.store.current(other.sid)).user,null);
});
test('signed bridge rejects forgery, expired proof, wrong issuer/audience and switching an existing account',async t=>{
 const f=await setup(t),r=await f.login('new@example.test');for(const changes of [{iss:'evil'},{aud:'https://evil.test'},{exp:f.now()-1},{iat:f.now()+60000}])await assert.rejects(f.store.link(r.sid,await f.legacyProof(r.sid,'client',client.email,changes),true));await assert.rejects(f.store.link(r.sid,(await f.legacyProof(r.sid))+'x',true));const user=await f.store.register(r.sid);await assert.rejects(f.store.link(r.sid,await f.legacyProof(r.sid),true));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_legacy_link_receipts').get().n,0,'failed linking must not consume legacy proof');assert.equal((await f.store.current(r.sid)).user.userId,user.userId);
});
test('the legacy bridge requires old-runtime login plus a fresh signed external proof and explicit confirmation',async t=>{
 const f=await setup(t),r=await f.login('new@example.test');const current=await f.store.current(r.sid),start=await f.api('/auth/link/start',{},`${sessionCookie}=${r.sid}`),requestProof=(await start.json()).proof;let oldUser=null;const oldOrigin='https://old.example.test';const bridge=legacyLinkBridge({oldOrigin,standaloneOrigin:origin,legacyIssuer,externalPublicKey:f.externalPublic,legacyPrivateKey:f.legacyPrivate,getLegacyUser:async()=>oldUser,now:f.now});const request=()=>new Request(oldOrigin+'/link',{method:'POST',headers:{origin:oldOrigin},body:JSON.stringify({proof:requestProof,confirmed:true})});assert.equal((await bridge(request())).status,401);oldUser=client;const result=await bridge(request());assert.equal(result.status,200);assert.equal((await f.store.link(r.sid,(await result.json()).proof,true)).userId,client.userId);assert.notEqual(current.subject,client.userId);
});
test('verified old mapping preserves program, first workout, RPE/RIR recommendations, history and private object ownership',async t=>{
 const f=await setup(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8,effortScale:'rir'});
 const before=f.sql.prepare('SELECT * FROM user_consents WHERE user_id=? ORDER BY id').all(client.userId);const r=await f.login('new-email@example.test');const user=await f.store.link(r.sid,await f.legacyProof(r.sid),true);assert.deepEqual(f.sql.prepare('SELECT * FROM user_consents WHERE user_id=? ORDER BY id').all(user.userId),before);
 const invoke=async(sid,fn)=>f.gateway.handle(new Request(origin+'/api/training',{headers:{cookie:`${sessionCookie}=${sid}`}}),async req=>{const owner=req.headers.get('oai-authenticated-user-id');return Response.json(await fn(owner));});
 let s=await (await invoke(r.sid,owner=>f.training.start(owner,{requestId:randomUUID(),before:0}))).json();assert.equal(s.plannedSets,2);s=await (await invoke(r.sid,owner=>f.training.patch(owner,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:6}))).json();assert.equal(nextSetLoad(s.items[0],0,s).calculatedWeight,105.4);assert.ok(setEstimated1RM(s.items[0].results[0],s.items[0].unit)>100);
 s=await (await invoke(r.sid,owner=>f.training.patch(owner,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:1,done:true,amount:5,weight:105.4,actualRpe:8}))).json();s=await f.training.patch(user.userId,{id:s.id,version:s.version,action:'finish',after:0});assert.equal((await f.training.feed(user.userId)).stats.total,1);assert.equal((await f.training.feed(stranger.userId)).stats.total,0);
 const other=await f.login('other@example.test');const strangerUser=await f.store.register(other.sid);await assert.rejects(f.training.patch(strangerUser.userId,{id:s.id,version:s.version,action:'finish',after:0}));
 const video=randomUUID();f.sql.prepare("INSERT INTO media_assets(id,owner_id,kind,exercise_id,caption,mime,bytes,object_key,status,published,created_at) VALUES(?,?,'review','goblet','','video/mp4',10,'existing/private/object','ready',0,?)").run(video,user.userId,new Date().toISOString());assert.equal((await f.media.readable(user,video)).object_key,'existing/private/object');await assert.rejects(f.media.readable(strangerUser,video));
 assert.equal((await f.training.getPlan(user.userId))[0].effortScale,'rir');
});
test('sign-in response uses HttpOnly Secure host cookies and does not return provider tokens',async t=>{
 const f=await setup(t),sent=await f.api('/auth/send',{email:'new@example.test'}),c=sent.headers.get('set-cookie').split(';')[0],r=await f.api('/auth/verify',{code:'123456'},c),text=await r.text();assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);assert.ok(!text.includes('access_token'));assert.ok(!text.includes('refresh_token'));
 for(const path of ['//evil.test','/\\evil.test','/auth/logout','/signin-with-chatgpt'])assert.equal(safeReturn(path),'/');assert.equal(safeReturn('/#plan'),'/#plan');
});
test('session vault refuses tampering and ciphertext transplanted to another session',async()=>{
 const v=tokenVault(Buffer.alloc(32,9).toString('base64')),sealed=await v.seal({token:'private'},'a');assert.deepEqual(await v.open(sealed,'a'),{token:'private'});await assert.rejects(v.open(sealed,'b'));await assert.rejects(v.open(sealed.slice(0,-2)+'XX','a'));
});
test('real Supabase HTTP adapter verifies user and live session, rejects forged signature at the provider',async()=>{
 const time=Date.now(),project='https://auth.example.test',subject=randomUUID(),sid=randomUUID(),claims={iss:project+'/auth/v1',sub:subject,session_id:sid,aud:'authenticated',role:'authenticated',is_anonymous:false,iat:Math.floor(time/1000),exp:Math.floor(time/1000)+300,amr:[{method:'otp',timestamp:Math.floor(time/1000)}]},token=[{alg:'ES256'},claims].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).concat('signed').join('.');let active=true;const calls=[];
 const http=async(url,init)=>{calls.push([String(url),JSON.parse(init.body??'{}')]);if(String(url).endsWith('/auth/v1/verify'))return Response.json({access_token:token,refresh_token:'synthetic-refresh',expires_in:300});if(String(url).endsWith('/auth/v1/user'))return init.headers.Authorization===`Bearer ${token}`?Response.json({id:subject,email:'new@example.test',is_anonymous:false,email_confirmed_at:new Date(time-1000).toISOString()}):new Response('',{status:401});if(String(url).includes('/rpc/'))return Response.json(active);return Response.json({});};
 const p=supabaseProvider(project,'sb_publishable_synthetic',http,()=>time);const t=await p.verify('new@example.test','123456');assert.equal((await p.authenticate(t.access_token)).claims.subject,subject);assert.ok(calls.some(([u])=>u.includes('doctorcoach_staging_session_active')));active=false;assert.equal(await p.authenticate(t.access_token),null);assert.equal(await p.authenticate(token+'x'),null);assert.equal(calls[0][1].type,'email');
});
test('concurrent refresh claims at most one refresh token and a logout during refresh cannot resurrect a session',async t=>{
 const f=await setup(t),r=await f.login('new@example.test');await f.store.register(r.sid);f.advance(5*60000);const both=await Promise.allSettled([f.store.current(r.sid),f.store.current(r.sid)]);assert.equal(f.refreshes(),1);assert.ok(both.every(x=>x.status==='fulfilled'));
 f.advance(5*60000);const refresh=f.provider.refresh;f.provider.refresh=async token=>{await f.store.logout(r.sid);return refresh(token);};await assert.rejects(f.store.current(r.sid));assert.ok(f.sql.prepare('SELECT revoked_at FROM dc_auth_sessions').get().revoked_at);
});
test('absolute session expiry and same-origin requirements apply to existing API writes',async t=>{
 const f=await setup(t),r=await f.login('new@example.test');await f.store.register(r.sid);const res=await f.api('/api/program',{},`${sessionCookie}=${r.sid}`,{origin:'https://evil.test'});assert.equal(res.status,403);f.sql.prepare('UPDATE dc_auth_sessions SET expires_at=?').run(f.now());await assert.rejects(f.store.current(r.sid));
});
test('temporary provider outage denies private APIs with retryable 503 without destroying the session',async t=>{
 const f=await setup(t),r=await f.login('new@example.test');await f.store.register(r.sid);const original=f.provider.authenticate;f.provider.authenticate=async()=>{const e=new Error('unavailable');e.status=503;throw e;};assert.equal((await f.api('/api/account',{},`${sessionCookie}=${r.sid}`)).status,503);f.provider.authenticate=original;assert.ok((await f.store.current(r.sid)).user);
});
test('Supabase redirect responses are rejected without forwarding credentials to another host',async()=>{
 let options;const provider=supabaseProvider('https://auth.example.test','sb_publishable_synthetic',async(url,init)=>{options=init;return new Response(null,{status:302,headers:{Location:'https://attacker.test'}});});await assert.rejects(provider.send('new@example.test'));assert.equal(options.redirect,'manual');
});

test('account-link preview validates both owners without changing mappings or consuming proof',async t=>{
 const f=await setup(t),r=await f.login('different-email@example.test'),proof=await f.legacyProof(r.sid);
 const before=f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_aliases').get().n;
 const preview=await f.api('/auth/link/inspect',{proof},`${sessionCookie}=${r.sid}`);
 assert.equal(preview.status,200);assert.deepEqual(await preview.json(),{existingEmail:client.email,signInEmail:'different-email@example.test'});
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_aliases').get().n,before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_legacy_link_receipts').get().n,0);
 const other=await f.login('other@example.test');assert.equal((await f.api('/auth/link/inspect',{proof},`${sessionCookie}=${other.sid}`)).status,403);
 assert.equal((await f.api('/auth/link',{proof,confirmed:false},`${sessionCookie}=${r.sid}`)).status,400);
 assert.equal((await f.api('/auth/link',{proof,confirmed:true},`${sessionCookie}=${r.sid}`)).status,200);
 assert.equal((await f.store.current(r.sid)).user.userId,client.userId);
 assert.equal((await f.api('/auth/link/inspect',{proof},`${sessionCookie}=${r.sid}`)).status,409);
});
test('guided handoff is disabled until bridge configuration exists; enabled handoff uses fragment only',async t=>{
 const f=await setup(t),r=await f.login('new@example.test'),cookie=`${sessionCookie}=${r.sid}`;
 const status=await (await f.api('/auth/status',{},cookie)).json();assert.equal(status.linkingReady,false);assert.equal(status.canRegister,true);
 assert.equal((await (await f.api('/auth/link/start',{},cookie)).json()).handoffUrl,undefined);
 const gateway=authGateway(f.db,f.provider,{...f.settings,legacyLinkUrl:'https://old.example.test/account/migrate'});
 const res=await gateway.handle(new Request(origin+'/auth/link/start',{method:'POST',headers:{origin,'Content-Type':'application/json',cookie},body:'{}'}),async()=>new Response());
 const body=await res.json(),url=new URL(body.handoffUrl);assert.equal(url.origin,'https://old.example.test');assert.equal(url.search,'');assert.equal(new URLSearchParams(url.hash.slice(1)).get('request'),body.proof);
 for(const legacyLinkUrl of ['http://old.example.test/link','https://evil@old.example.test/link','https://old.example.test/link?identity=foo',origin+'/link'])assert.throws(()=>authGateway(f.db,f.provider,{...f.settings,legacyLinkUrl}));
});
test('old-runtime inspection signs nothing until explicit confirmation and authenticates the old owner',async t=>{
 const f=await setup(t),r=await f.login('new@example.test'),proof=(await (await f.api('/auth/link/start',{},`${sessionCookie}=${r.sid}`)).json()).proof;
 let oldUser=null;const oldOrigin='https://old.example.test',bridge=legacyLinkBridge({oldOrigin,standaloneOrigin:origin,legacyIssuer,externalPublicKey:f.externalPublic,legacyPrivateKey:f.legacyPrivate,getLegacyUser:async()=>oldUser,now:f.now});
 const request=body=>new Request(oldOrigin+'/account/migrate',{method:'POST',headers:{origin:oldOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await bridge(request({action:'inspect',proof}))).status,401);oldUser=client;
 const inspection=await bridge(request({action:'inspect',proof}));assert.deepEqual(await inspection.json(),{existingEmail:client.email,signInEmail:'new@example.test'});
 assert.equal((await bridge(request({proof,confirmed:false}))).status,403);
 assert.equal((await bridge(new Request(oldOrigin+'/account/migrate'))).status,200);
 assert.equal((await bridge(new Request('https://attacker.test/account/migrate'))).status,403);
 f.advance(300001);assert.equal((await bridge(request({action:'inspect',proof}))).status,403);
});

test('link receipt storage failure rolls back the mapping and the same proof can be retried',async t=>{
 const f=await setup(t),r=await f.login('retry@example.test'),proof=await f.legacyProof(r.sid);
 f.sql.exec("CREATE TRIGGER fail_legacy_receipt BEFORE INSERT ON dc_legacy_link_receipts BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END");
 await assert.rejects(f.store.link(r.sid,proof,true));
 assert.equal((await f.store.current(r.sid)).user,null,'failed link must not leave a usable identity alias');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_legacy_link_receipts').get().n,0);
 f.sql.exec('DROP TRIGGER fail_legacy_receipt');
 assert.equal((await f.store.link(r.sid,proof,true)).userId,client.userId);
 await assert.rejects(f.store.link(r.sid,proof,true));
});

test('concurrent submission of the same legacy proof has one winner and one receipt',async t=>{
 const f=await setup(t),r=await f.login('parallel@example.test'),proof=await f.legacyProof(r.sid);
 const results=await Promise.allSettled([f.store.link(r.sid,proof,true),f.store.link(r.sid,proof,true)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_legacy_link_receipts').get().n,1);
 assert.equal((await f.store.current(r.sid)).user.userId,client.userId);
});

test('registration storage failure leaves no orphan identity and allows retry',async t=>{
 const f=await setup(t),r=await f.login('register-retry@example.test');
 f.sql.exec("CREATE TRIGGER fail_new_details BEFORE INSERT ON dc_identity_details WHEN NEW.legacy=0 BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END");
 await assert.rejects(f.store.register(r.sid));
 assert.equal((await f.store.current(r.sid)).user,null);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_principals').get().n,0);
 f.sql.exec('DROP TRIGGER fail_new_details');
 const user=await f.store.register(r.sid);assert.match(user.userId,/^dc:/);
 assert.equal((await f.store.current(r.sid)).user.userId,user.userId);
});

test('concurrent registration returns one complete principal and matching details',async t=>{
 const f=await setup(t),r=await f.login('register-race@example.test');
 const users=await Promise.all([f.store.register(r.sid),f.store.register(r.sid)]);
 assert.equal(users[0].userId,users[1].userId);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_principals').get().n,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_identity_details').get().n,1);
});

test('refresh can resume only the current unconsumed OTP challenge without creating a session',async t=>{
 const f=await setup(t),sent=await f.api('/auth/send',{email:'resume@example.test'}),challenge=sent.headers.get('set-cookie').split(';')[0];
 const pending=await f.api('/auth/pending',{},challenge);
 assert.equal(pending.status,200);assert.match(pending.headers.get('cache-control'),/no-store/);
 assert.deepEqual(await pending.json(),{pending:true,email:'resume@example.test',resendAt:f.now()+60000});
 assert.deepEqual(await (await f.api('/auth/pending')).json(),{pending:false});
 assert.deepEqual(await (await f.api('/auth/pending',{},challengeCookie+'=forged')).json(),{pending:false});
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM dc_auth_sessions').get().n,0);
 await f.api('/auth/verify',{code:'123456'},challenge);
 assert.deepEqual(await (await f.api('/auth/pending',{},challenge)).json(),{pending:false});
});
test('expired or exhausted OTP challenges cannot restore the code screen',async t=>{
 const f=await setup(t),c=await f.store.send('expired-resume@example.test','ip');
 for(let n=0;n<5;n++)await assert.rejects(f.store.verify(c.challenge,'999999'));
 assert.deepEqual(await (await f.api('/auth/pending',{},challengeCookie+'='+c.challenge)).json(),{pending:false});
 const fresh=await f.store.send('fresh-resume@example.test','ip');f.advance(600001);
 assert.deepEqual(await (await f.api('/auth/pending',{},challengeCookie+'='+fresh.challenge)).json(),{pending:false});
 assert.equal((await f.api('/auth/pending',{},'',{origin:'https://other.test'})).status,403);
});

test('legacy auth redirects and sign-in language switches retain language and safe return routes',async t=>{
 const f=await setup(t),next=async()=>new Response('missing');
 for(const lang of ['en','he'])for(const action of ['signin','signout']){
  const r=await f.gateway.handle(new Request(origin+'/'+action+'-with-chatgpt?lang='+lang+'&return_to=%2F%23settings'),next);
  const url=new URL(r.headers.get('location'));
  assert.equal(url.pathname,'/auth/'+action);assert.equal(url.searchParams.get('lang'),lang);assert.equal(url.searchParams.get('return_to'),'/?lang='+lang+'#settings');
  const page=await f.gateway.handle(new Request(origin+'/auth/'+action+'?lang='+lang+'&return_to='+encodeURIComponent('/?lang='+(lang==='en'?'he':'en')+'#settings')),next);
  const html=await page.text();assert.ok(html.includes('lang="'+lang+'"'));assert.ok(html.includes('/?lang='+lang+'#settings'));
 }
 const unsafe=await f.gateway.handle(new Request(origin+'/signin-with-chatgpt?lang=en&return_to=https%3A%2F%2Fevil.test'),next);
 assert.equal(new URL(unsafe.headers.get('location')).searchParams.get('return_to'),'/?lang=en');
});

// Synthetic accounts only. These tests exercise a server-internal prerequisite,
// not an upload API or a background access token.
test('steps session binding is canonical, server-only, and cannot authenticate ordinary APIs',async t=>{
 const f=await setup(t),a=await f.login('steps-a@example.test'),owner=await f.store.register(a.sid),b=await f.login('steps-b@example.test'),other=await f.store.register(b.sid);
 const proof=await f.store.bindStepsSession(a.sid);
 assert.equal(proof.ownerId,owner.userId);
 assert.match(proof.sessionHash,/^[0-9a-f]{64}$/);
 assert.deepEqual(Object.keys(proof).sort(),['ownerId','sessionHash','sessionVersion','validUntil']);
 assert.equal(JSON.stringify(proof).includes(a.sid),false);
 assert.equal((await f.store.verifyStepsSession(proof.sessionHash,owner.userId)).ownerId,owner.userId);
 await assert.rejects(f.store.verifyStepsSession(proof.sessionHash,other.userId));
 await assert.rejects(f.store.verifyStepsSession(a.sid,owner.userId));
 await assert.rejects(f.store.bindStepsSession(proof.sessionHash));
 assert.deepEqual(await (await f.api('/api/account',{},sessionCookie+'='+proof.sessionHash)).json(),{user:null,email:null});
 assert.throws(()=>f.store.stepsSessionGuard({...proof},owner.userId));
 assert.throws(()=>f.store.stepsSessionGuard(proof,other.userId));
});
test('background verification refreshes the provider if needed but cannot extend foreground idle or absolute expiry',async t=>{
 const f=await setup(t),a=await f.login('steps-idle@example.test'),owner=await f.store.register(a.sid),proof=await f.store.bindStepsSession(a.sid);
 const initial=f.sql.prepare('SELECT last_seen,expires_at FROM dc_auth_sessions WHERE id_hash=?').get(proof.sessionHash);
 f.advance(5*60000);
 const current=await f.store.verifyStepsSession(proof.sessionHash,owner.userId);
 assert.equal(f.refreshes(),1);assert.ok(current.sessionVersion>proof.sessionVersion);
 assert.deepEqual(f.sql.prepare('SELECT last_seen,expires_at FROM dc_auth_sessions WHERE id_hash=?').get(proof.sessionHash),initial);
 f.advance(55*60000);
 await assert.rejects(f.store.verifyStepsSession(proof.sessionHash,owner.userId));
});
test('steps session refuses unmapped identity, provider revocation and provider unavailability',async t=>{
 const f=await setup(t),a=await f.login('steps-revoked@example.test');
 await assert.rejects(f.store.bindStepsSession(a.sid));
 const owner=await f.store.register(a.sid),proof=await f.store.bindStepsSession(a.sid),subject=(await f.store.current(a.sid)).subject;
 f.revoked.add(subject);
 await assert.rejects(f.store.verifyStepsSession(proof.sessionHash,owner.userId));
 f.revoked.delete(subject);
 const authenticate=f.provider.authenticate;f.provider.authenticate=async()=>{throw new Error('synthetic unavailable');};
 await assert.rejects(f.store.verifyStepsSession(proof.sessionHash,owner.userId));
 f.provider.authenticate=authenticate;
 assert.equal((await f.store.verifyStepsSession(proof.sessionHash,owner.userId)).ownerId,owner.userId);
});
for(const change of ['logout','version','absolute-expiry','idle-expiry','refresh-lock','alias','principal','deletion']){
 test('steps session SQL write guard denies '+change+' race after live validation',async t=>{
  const f=await setup(t),a=await f.login('steps-race@example.test'),owner=await f.store.register(a.sid),proof=await f.store.bindStepsSession(a.sid);
  await f.sql.prepare("INSERT INTO activity_connections(id,owner_id,platform,generation,status,timezone,created_at) VALUES('synthetic-connection',?,'healthkit','synthetic-generation','connected','UTC','2026-01-01')").run(owner.userId);
  const guard=f.store.stepsSessionGuard(proof,owner.userId);
  const attempt=()=>f.db.prepare('UPDATE activity_connections SET revision=revision+1 WHERE owner_id=? AND '+guard.sql+' RETURNING revision').bind(owner.userId,...guard.args).first();
  assert.equal((await attempt()).revision,1);
  if(change==='logout')await f.store.logout(a.sid);
  if(change==='version')f.sql.prepare('UPDATE dc_auth_sessions SET version=version+1 WHERE id_hash=?').run(proof.sessionHash);
  if(change==='absolute-expiry')f.sql.prepare('UPDATE dc_auth_sessions SET expires_at=0 WHERE id_hash=?').run(proof.sessionHash);
  if(change==='idle-expiry')f.sql.prepare('UPDATE dc_auth_sessions SET last_seen=0 WHERE id_hash=?').run(proof.sessionHash);
  if(change==='refresh-lock')f.sql.prepare("UPDATE dc_auth_sessions SET refreshing='synthetic-lock' WHERE id_hash=?").run(proof.sessionHash);
  if(change==='alias')f.sql.prepare('DELETE FROM dc_identity_aliases WHERE principal_id=?').run(owner.userId);
  if(change==='principal')f.sql.prepare("UPDATE dc_identity_principals SET state='blocked' WHERE id=?").run(owner.userId);
  if(change==='deletion')f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,'synthetic-request','deleting','synthetic-reviewer','2026-01-01')").run(owner.userId);
  assert.equal(await attempt(),null);
  assert.equal(f.sql.prepare("SELECT revision FROM activity_connections WHERE id='synthetic-connection'").get().revision,1);
 });
}
test('steps session guard is short-lived and management inactivity or secretary delegation denies it',async t=>{
 const f=await setup(t);
 f.sql.exec(await readFile(new URL('../standalone/migrations/0002_user_management.sql',import.meta.url),'utf8'));
 const a=await f.login('steps-managed@example.test'),owner=await f.store.register(a.sid),store=authStore(f.db,f.provider,{...f.settings,userManagementEnabled:true});
 const proof=await store.bindStepsSession(a.sid),guard=store.stepsSessionGuard(proof,owner.userId);
 const allowed=()=>f.db.prepare('SELECT 1 AS ok WHERE '+guard.sql).bind(...guard.args).first();
 assert.equal((await allowed()).ok,1);
 f.sql.prepare("UPDATE dc_managed_users SET status='inactive' WHERE user_id=?").run(owner.userId);
 assert.equal(await allowed(),null);
 await assert.rejects(store.verifyStepsSession(proof.sessionHash,owner.userId));
 f.sql.prepare("UPDATE dc_managed_users SET status='active',approval='approved',role='trainee' WHERE user_id=?").run(owner.userId);
 f.sql.prepare("INSERT INTO dc_management_grants(user_id,permission,granted_by,granted_at) VALUES(?,'secretary','synthetic-owner',0)").run(owner.userId);
 assert.equal(await allowed(),null);
 await assert.rejects(store.verifyStepsSession(proof.sessionHash,owner.userId));
 f.advance(31000);
 assert.throws(()=>store.stepsSessionGuard(proof,owner.userId));
});

test('steps session verification cannot return a proof when refresh version changes during provider validation',async t=>{
 const f=await setup(t),a=await f.login('steps-version-race@example.test'),owner=await f.store.register(a.sid),proof=await f.store.bindStepsSession(a.sid);
 const authenticate=f.provider.authenticate;
 f.provider.authenticate=async token=>{
  const response=await authenticate(token);
  f.sql.prepare('UPDATE dc_auth_sessions SET version=version+1 WHERE id_hash=?').run(proof.sessionHash);
  return response;
 };
 await assert.rejects(f.store.verifyStepsSession(proof.sessionHash,owner.userId));
});
test('steps session SQL guard fails if a previously prepared write executes after proof expiry',async t=>{
 const f=await setup(t),a=await f.login('steps-queued@example.test'),owner=await f.store.register(a.sid),proof=await f.store.bindStepsSession(a.sid);
 const guard=f.store.stepsSessionGuard(proof,owner.userId),query=f.db.prepare('SELECT 1 ok WHERE '+guard.sql).bind(...guard.args);
 assert.equal((await query.first()).ok,1);
 // Move only the fixture DB clock; the previously constructed SQL must still fail.
 const future=proof.validUntil+1;
 f.sql.function('strftime',{varargs:true},(format,value)=>{
  assert.equal(value,'now');
  if(format==='%s')return String(Math.floor(future/1000));
  if(format==='%f')return new Date(future).toISOString().slice(17,23);
  throw new Error('Unexpected clock format');
 });
 assert.equal(await query.first(),null);
});

// All grants/health fixtures below are synthetic. This is an internal capability
// only; no HTTP issuance or upload route is enabled by these tests.
async function syntheticStepsGrant(t){
 const f=await setup(t);
 const {stepsGrantStore}=await import('../standalone/steps-grants.ts').catch(e=>{
  if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('steps-grants.ts'))return {};
  throw e;
 });
 assert.equal(typeof stepsGrantStore,'function','Internal steps-only grant store must exist');
 const {CONSENT_REVISION}=await import('../lib/intake.ts');
 const {activityStore}=await import('../lib/activity-store.ts');
 const login=async email=>{
  const session=await f.login(email),user=await f.store.register(session.sid);
  for(const id of ['terms','privacy','health','team'])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(randomUUID(),user.userId,id,CONSENT_REVISION,'2026-01-01');
  const connected=await activityStore(f.db).mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform:'healthkit',timezone:'UTC'});
  // Fixture represents an already verified foreground connection, not OS evidence.
  f.sql.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").run(connected.connection.id);
  return {sid:session.sid,user,request:{connectionId:connected.connection.id,generation:connected.connection.generation,version:connected.connection.version,consent:true,consentRevision:'steps-background-v1'}};
 };
 const a=await login('grant-a@example.test'),b=await login('grant-b@example.test'),grants=stepsGrantStore(f.db,f.store,false);
 return {...f,a,b,grants,activity:activityStore(f.db),consentRevision:CONSENT_REVISION};
}
test('steps grant issuance requires explicit versioned consent and exact canonical source ownership',async t=>{
 const f=await syntheticStepsGrant(t);
 for(const input of [{...f.a.request,consent:false},{...f.a.request,consentRevision:'unknown'},{...f.a.request,version:2},{...f.a.request,ownerId:f.b.user.userId},{...f.a.request,generation:'wrong'},f.b.request]){
  await assert.rejects(f.grants.issue(f.a.sid,input));
 }
 f.sql.prepare("UPDATE activity_connections SET status='awaiting_native_permission' WHERE id=?").run(f.a.request.connectionId);
 await assert.rejects(f.grants.issue(f.a.sid,f.a.request));
 f.sql.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").run(f.a.request.connectionId);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(f.a.user.userId);
 await assert.rejects(f.grants.issue(f.a.sid,f.a.request));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
});
test('steps grant values are opaque and hashed, strictly scoped, with distinct owner credentials',async t=>{
 const f=await syntheticStepsGrant(t),one=await f.grants.issue(f.a.sid,f.a.request),two=await f.grants.issue(f.b.sid,f.b.request);
 assert.match(one.token,/^dcsteps_[0-9a-f]{64}$/);assert.notEqual(one.token,two.token);
 assert.deepEqual(Object.keys(one).sort(),['expiresAt','token']);assert.ok(one.expiresAt>f.now()&&one.expiresAt<=f.now()+3600000+1000);
 const rows=f.sql.prepare('SELECT * FROM activity_background_grants').all();
 assert.equal(rows.length,2);assert.equal(JSON.stringify(rows).includes(one.token),false);assert.equal(JSON.stringify(rows).includes(f.a.sid),false);
 const proof=await f.grants.authorize(one.token);
 assert.equal(proof.ownerId,f.a.user.userId);assert.equal(proof.connectionId,f.a.request.connectionId);assert.equal(proof.generation,f.a.request.generation);assert.equal(proof.platform,'healthkit');
 assert.throws(()=>f.grants.writeGuard(proof,f.b.user.userId,f.b.request.connectionId,f.b.request.generation));
 assert.throws(()=>f.grants.writeGuard({...proof},f.a.user.userId,f.a.request.connectionId,f.a.request.generation));
 for(const invalid of [f.a.sid,rows[0].token_hash,rows[0].session_hash,'dcsteps_'+'0'.repeat(64)])await assert.rejects(f.grants.authorize(invalid));
 assert.equal((await f.api('/api/account',{},sessionCookie+'='+one.token,{authorization:'Bearer '+one.token})).status,401);
});
test('rotating and revoking a steps grant denies already prepared writes and cannot revoke another owner',async t=>{
 const f=await syntheticStepsGrant(t),one=await f.grants.issue(f.a.sid,f.a.request),other=await f.grants.issue(f.b.sid,f.b.request);
 const proof=await f.grants.authorize(one.token),guard=f.grants.writeGuard(proof,f.a.user.userId,f.a.request.connectionId,f.a.request.generation);
 const attempt=()=>f.db.prepare('UPDATE activity_connections SET revision=revision+1 WHERE id=? AND '+guard.sql+' RETURNING revision').bind(f.a.request.connectionId,...guard.args).first();
 assert.equal((await attempt()).revision,1);
 await assert.rejects(f.grants.revoke(f.b.sid,f.a.request.connectionId,f.a.request.generation));
 const rotated=await f.grants.issue(f.a.sid,f.a.request);
 await assert.rejects(f.grants.authorize(one.token));assert.equal(await attempt(),null);
 const current=await f.grants.authorize(rotated.token),currentGuard=f.grants.writeGuard(current,f.a.user.userId,f.a.request.connectionId,f.a.request.generation);
 await f.grants.revoke(f.a.sid,f.a.request.connectionId,f.a.request.generation);
 assert.equal(await f.db.prepare('SELECT 1 WHERE '+currentGuard.sql).bind(...currentGuard.args).first(),null);
 await assert.rejects(f.grants.authorize(rotated.token));assert.equal((await f.grants.authorize(other.token)).ownerId,f.b.user.userId);
});
for(const race of ['disconnect','read-status','generation','consent','logout','expired-grant','deletion']){
 test('steps grant atomic guard denies '+race+' and protects synthetic source revisions',async t=>{
  const f=await syntheticStepsGrant(t),issue=await f.grants.issue(f.a.sid,f.a.request),p=await f.grants.authorize(issue.token);
  const g=f.grants.writeGuard(p,f.a.user.userId,f.a.request.connectionId,f.a.request.generation);
  const attempt=()=>f.db.prepare('UPDATE activity_connections SET revision=revision+1 WHERE id=? AND '+g.sql+' RETURNING revision').bind(f.a.request.connectionId,...g.args).first();
  assert.equal((await attempt()).revision,1);
  if(race==='disconnect')await f.activity.mutate(f.a.user,{action:'disconnect',accountScope:f.a.user.userId,connectionId:f.a.request.connectionId,generation:f.a.request.generation});
  if(race==='read-status')await f.activity.mutate(f.a.user,{action:'read-status',accountScope:f.a.user.userId,connectionId:f.a.request.connectionId,generation:f.a.request.generation,version:1,status:'permission-required'});
  if(race==='generation')f.sql.prepare("UPDATE activity_connections SET generation='changed' WHERE id=?").run(f.a.request.connectionId);
  if(race==='consent'){
   for(const [accepted,at] of [[0,'2026-01-02'],[1,'2026-01-03']])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(),f.a.user.userId,'health',f.consentRevision,accepted,at);
  }
  if(race==='logout')await f.store.logout(f.a.sid);
  if(race==='expired-grant')f.sql.prepare('UPDATE activity_background_grants SET expires_at=created_at WHERE owner_id=?').run(f.a.user.userId);
  if(race==='deletion')f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,'synthetic-request','deleting','synthetic-reviewer','2026-01-01')").run(f.a.user.userId);
  assert.equal(await attempt(),null);await assert.rejects(f.grants.authorize(issue.token));
  assert.equal(f.sql.prepare('SELECT revision FROM activity_connections WHERE id=?').get(f.a.request.connectionId).revision,1);
 });
}
test('background grant live verification fails closed on provider revocation or outage, without touching foreground clock',async t=>{
 const f=await syntheticStepsGrant(t),issue=await f.grants.issue(f.a.sid,f.a.request),session=(await f.store.bindStepsSession(f.a.sid)),before=f.sql.prepare('SELECT last_seen FROM dc_auth_sessions WHERE id_hash=?').get(session.sessionHash);
 const authenticate=f.provider.authenticate;f.provider.authenticate=async()=>{throw new Error('synthetic offline');};
 await assert.rejects(f.grants.authorize(issue.token));
 f.provider.authenticate=authenticate;
 assert.equal((await f.grants.authorize(issue.token)).ownerId,f.a.user.userId);
 assert.deepEqual(f.sql.prepare('SELECT last_seen FROM dc_auth_sessions WHERE id_hash=?').get(session.sessionHash),before);
 const subject=f.sql.prepare('SELECT subject FROM dc_auth_sessions WHERE id_hash=?').get(session.sessionHash).subject;f.revoked.add(subject);
 await assert.rejects(f.grants.authorize(issue.token));
});
test('account deletion removes only its background grant including hash and consent metadata',async t=>{
 const f=await syntheticStepsGrant(t);await f.grants.issue(f.a.sid,f.a.request);await f.grants.issue(f.b.sid,f.b.request);
 const {accountDeletionStore}=await import('../lib/account-deletion.ts'),{requestAccount}=await import('../lib/account-requests.ts');
 const doctor={userId:'doctor',email:'doctor@example.test'},id=randomUUID();
 await requestAccount(f.db,f.a.user,{id,kind:'deletion',confirmed:true});
 await accountDeletionStore(f.db,{async delete(){},async list(){return {objects:[],truncated:false};}},doctor.email,true,{async record(){}}).execute(doctor,{id,confirmed:true,confirmation:id,retentionReviewed:true,externalReviewed:true,retentionDecision:'no_hold'});
 assert.deepEqual(f.sql.prepare('SELECT owner_id FROM activity_background_grants').all().map(r=>r.owner_id),[f.b.user.userId]);
});
test('steps grant issuance is atomic against source version change while a verified grant is being rotated',async t=>{
 const f=await syntheticStepsGrant(t),first=await f.grants.issue(f.a.sid,f.a.request),bind=f.store.bindStepsSession;
 f.store.bindStepsSession=async sid=>{
  const p=await bind(sid);
  f.sql.prepare('UPDATE activity_connections SET version=version+1 WHERE id=?').run(f.a.request.connectionId);
  return p;
 };
 await assert.rejects(f.grants.issue(f.a.sid,f.a.request));
 f.store.bindStepsSession=bind;
 assert.equal((await f.grants.authorize(first.token)).ownerId,f.a.user.userId);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,1);
});

// Actual replacement snapshot writes, not an isolated SQL guard demonstration.
// Synthetic aggregated step days only; no physical-device data.
const syntheticDay=(steps=100,date='2026-10-24')=>({
 date,timezone:'UTC',startAt:date+'T00:00:00.000Z',endAt:new Date(Date.parse(date+'T00:00:00.000Z')+86400000).toISOString(),steps,
 observedAt:new Date(Date.parse(date+'T00:00:00.000Z')+86400000).toISOString(),partial:false,method:'healthkit_cumulative',provenance:['healthkit:platform-aggregate'],
});
const snapshot=(revision,days=[syntheticDay()])=>({revision,timezone:'UTC',days});
async function snapshotFixture(t,race){
 const f=await syntheticStepsGrant(t),issue=await f.grants.issue(f.a.sid,f.a.request);
 const {stepsGrantStore}=await import('../standalone/steps-grants.ts');
 // The repository's SQLite test adapter returns SQLite run results; map to
 // D1's documented meta.changes shape only for the new batch consumer.
 let beforeBatch=race;
 const db={...f.db,async batch(statements){
  if(beforeBatch){const act=beforeBatch;beforeBatch=null;await act(f);}
  return (await f.db.batch(statements)).map(result=>({meta:{changes:Number(result.changes)}}));
 }};
 const store=stepsGrantStore(db,f.store,false);
 assert.equal(typeof store.syncSnapshot,'function');
 return {...f,issue,store,upload:p=>store.syncSnapshot(issue.token,p)};
}
// Each native read captures one zone for a seven-calendar-day window.
// Synthetic historical DST fixtures, never actual step records.
const jerusalemDay=(steps,date,startAt,endAt)=>({...syntheticDay(steps,date),timezone:'Asia/Jerusalem',startAt,endAt,observedAt:endAt});
const j=jerusalemDay(42,'2026-10-25','2026-10-24T21:00:00.000Z','2026-10-25T22:00:00.000Z');
for(const [caseName,invalid] of [
 ['mismatched reporting timezone',{...snapshot(1,[j]),timezone:'UTC'}],
 ['mixed day timezones',{...snapshot(1,[syntheticDay(100),j]),timezone:'Asia/Jerusalem'}],
 ['eight distinct days',snapshot(1,Array.from({length:8},(_,i)=>syntheticDay(i+1,'2026-10-'+(20+i))))],
 ['eight-day calendar span',snapshot(1,[syntheticDay(1,'2026-10-18'),syntheticDay(2,'2026-10-25')])],
]){
 test('background snapshot rejects '+caseName+' without changing either owner',async t=>{
  const f=await snapshotFixture(t);
  const baseline=await f.activity.feed(f.a.user),other=await f.activity.feed(f.b.user);
  await assert.rejects(f.upload(invalid),e=>e.status===400);
  assert.deepEqual(await f.activity.feed(f.a.user),baseline);
  assert.deepEqual(await f.activity.feed(f.b.user),other);
 });
}
test('background snapshot permits exact 23/25-hour DST days, zone travel and replay without double counting',async t=>{
 const f=await snapshotFixture(t);
 const spring=jerusalemDay(105,'2026-03-27','2026-03-26T22:00:00.000Z','2026-03-27T21:00:00.000Z');
 const fall={...jerusalemDay(200,'2026-10-25','2026-10-24T21:00:00.000Z','2026-10-25T22:00:00.000Z'),observedAt:'2026-10-26T12:00:00.000Z'};
 const utc=Array.from({length:7},(_,i)=>syntheticDay(i+1,'2026-10-'+(19+i)));
 assert.deepEqual(await f.upload({...snapshot(1,[spring]),timezone:spring.timezone}),{revision:1});
 assert.deepEqual(await f.upload(snapshot(2,utc)),{revision:2});
 const moved={...snapshot(3,[fall]),timezone:fall.timezone};
 assert.deepEqual(await f.upload(moved),{revision:3});
 const feed=await f.activity.feed(f.a.user);
 assert.equal(feed.connection.timezone,'Asia/Jerusalem');
 assert.deepEqual(feed.days.filter(d=>d.date===fall.date).map(d=>d.steps),[200]);
 assert.equal(feed.days.find(d=>d.date===spring.date).steps,105);
 assert.equal(feed.days.find(d=>d.date===fall.date).boundaryChange,true);
 assert.deepEqual(await f.upload(moved),{revision:3});
 assert.deepEqual(await f.activity.feed(f.a.user),feed);
 assert.deepEqual((await f.activity.feed(f.b.user)).days,[]);
});
test('background snapshot replaces aggregates, keeps zero distinct from missing and acknowledges retries without further mutations',async t=>{
 const f=await snapshotFixture(t),other=await f.grants.issue(f.b.sid,f.b.request);
 const first=snapshot(1,[syntheticDay(120),syntheticDay(null,'2026-10-25')]);
 assert.deepEqual(await f.upload(first),{revision:1});
 const rows=()=>f.sql.prepare('SELECT * FROM activity_step_days ORDER BY activity_date').all();
 assert.equal(rows().length,2);assert.equal(JSON.parse(rows()[1].payload_json).steps,null);
 const connection=()=>f.sql.prepare('SELECT * FROM activity_connections WHERE id=?').get(f.a.request.connectionId);
 const before=connection(),saved=rows();
 assert.deepEqual(await f.upload(first),{revision:1});assert.deepEqual(connection(),before);assert.deepEqual(rows(),saved);
 await assert.rejects(f.upload(snapshot(1,[syntheticDay(121)])));
 await assert.rejects(f.upload(snapshot(3)));
 assert.deepEqual(await f.upload(snapshot(2,[syntheticDay(0)])),{revision:2});
 assert.equal(JSON.parse(rows()[0].payload_json).steps,0);assert.equal(rows().length,2);
 assert.equal((await f.activity.feed(f.b.user)).days.length,0);
 assert.equal((await f.grants.authorize(other.token)).ownerId,f.b.user.userId);
 await assert.rejects(f.upload(first));
});
// A retry must carry the same revision; a stale queued observation cannot
// become fresh merely by being assigned the next server revision.
test('background rejects stale same-day queued snapshot atomically, but accepts a fresh downward correction',async t=>{
 const f=await snapshotFixture(t),prior={...syntheticDay(300),observedAt:'2026-10-25T12:00:00.000Z'};
 await f.upload(snapshot(1,[prior]));
 // A newer observation from another owner must neither block the correction
 // nor be overwritten by it.
 const otherGrant=await f.grants.issue(f.b.sid,f.b.request);
 await f.store.syncSnapshot(otherGrant.token,snapshot(1,[{...prior,steps:999,observedAt:'2026-10-26T12:00:00.000Z'}]));
 const before=await f.activity.feed(f.a.user),other=await f.activity.feed(f.b.user);
 await assert.rejects(f.upload(snapshot(2,[syntheticDay(900),syntheticDay(100,'2026-10-25')])),e=>e.status===409);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.deepEqual(await f.activity.feed(f.b.user),other);
 const corrected=snapshot(2,[{...prior,steps:250,observedAt:'2026-10-25T13:00:00.000Z'}]);
 assert.deepEqual(await f.upload(corrected),{revision:2});
 const after=await f.activity.feed(f.a.user);
 assert.equal(after.days[0].steps,250);
 assert.deepEqual(await f.upload(corrected),{revision:2});
 assert.deepEqual(await f.activity.feed(f.a.user),after);
 assert.deepEqual(await f.activity.feed(f.b.user),other);
});
test('background rejects an older snapshot in a different timezone, even with disjoint dates',async t=>{
 const f=await snapshotFixture(t);
 await f.upload(snapshot(1,[{...syntheticDay(300,'2026-10-25'),observedAt:'2026-10-27T12:00:00.000Z'}]));
 const before=await f.activity.feed(f.a.user);
 // The 25 October local DST window overlaps the existing date, but this
 // observation predates it. Even disjoint old days cannot reset the zone.
 for(const day of [j,jerusalemDay(33,'2026-10-24','2026-10-23T21:00:00.000Z','2026-10-24T21:00:00.000Z')]){
  await assert.rejects(f.upload({...snapshot(2,[day]),timezone:day.timezone}),e=>e.status===409);
  assert.deepEqual(await f.activity.feed(f.a.user),before);
 }
 const fresh={...j,observedAt:'2026-10-27T13:00:00.000Z'};
 assert.deepEqual(await f.upload({...snapshot(2,[fresh]),timezone:fresh.timezone}),{revision:2});
 const after=await f.activity.feed(f.a.user);
 assert.equal(after.connection.timezone,fresh.timezone);
 assert.deepEqual(after.days.filter(d=>d.date===j.date).map(d=>d.steps),[j.steps]);
});
test('background stale-check sees a newer foreground observation committed after authorization',async t=>{
 const newer={...syntheticDay(500),observedAt:'2026-10-25T10:00:00.000Z'};
 const f=await snapshotFixture(t,async f=>{
  await f.activity.mutate(f.a.user,{...snapshot(1,[newer]),action:'sync',accountScope:f.a.user.userId,connectionId:f.a.request.connectionId,generation:f.a.request.generation});
 });
 // Revision 2 is valid at write time, but its observation is obsolete.
 await assert.rejects(f.upload(snapshot(2)),e=>e.status===409);
 const feed=await f.activity.feed(f.a.user);
 assert.equal(feed.connection.revision,1);
 assert.equal(feed.days[0].steps,500);
});
test('background payload rejects owner/source injection, raw health fields, invalid windows and all-unreadable snapshots',async t=>{
 const f=await snapshotFixture(t);
 for(const p of [{...snapshot(1),ownerId:f.b.user.userId},{...snapshot(1),connectionId:f.b.request.connectionId},{...snapshot(1),generation:f.b.request.generation},{...snapshot(1),action:'goal'},snapshot(1,[{...syntheticDay(),heartRate:95}]),snapshot(1,[{...syntheticDay(),provenance:['synthetic-user-identifier']}]),snapshot(1,[{...syntheticDay(),method:'health_connect_aggregate'}]),snapshot(1,[{...syntheticDay(),endAt:'2026-10-25T01:00:00.000Z'}]),snapshot(1,[syntheticDay(null)]),snapshot(1,[])]){
  await assert.rejects(f.upload(p));
 }
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
 assert.equal(f.sql.prepare('SELECT revision FROM activity_connections WHERE id=?').get(f.a.request.connectionId).revision,0);
});
for(const race of ['disconnect','consent','logout','rotate','expiry','read-status','delete','foreground-conflict']){
 test('background snapshot transaction rejects '+race+' after live authorization and before mutation',async t=>{
  const f=await snapshotFixture(t,async f=>{
   if(race==='disconnect')f.sql.prepare('UPDATE activity_connections SET enabled=0 WHERE id=?').run(f.a.request.connectionId);
   if(race==='consent')f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(f.a.user.userId);
   if(race==='logout')await f.store.logout(f.a.sid);
   if(race==='rotate')await f.grants.issue(f.a.sid,f.a.request);
   if(race==='expiry')f.sql.prepare('UPDATE activity_background_grants SET expires_at=created_at WHERE owner_id=?').run(f.a.user.userId);
   if(race==='read-status')f.sql.prepare("UPDATE activity_connections SET status='permission-required' WHERE id=?").run(f.a.request.connectionId);
   if(race==='delete')f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,'synthetic-request','deleting','synthetic-reviewer','2026-01-01')").run(f.a.user.userId);
   if(race==='foreground-conflict')await f.activity.mutate(f.a.user,{...snapshot(1,[syntheticDay(999)]),action:'sync',accountScope:f.a.user.userId,connectionId:f.a.request.connectionId,generation:f.a.request.generation});
  });
  await assert.rejects(f.upload(snapshot(1,[syntheticDay(100),syntheticDay(200,'2026-10-25')])));
  const rows=f.sql.prepare('SELECT * FROM activity_step_days').all();
  assert.equal(rows.length,race==='foreground-conflict'?1:0);
  if(rows.length)assert.equal(JSON.parse(rows[0].payload_json).steps,999);
  assert.equal(f.sql.prepare('SELECT revision FROM activity_connections WHERE id=?').get(f.a.request.connectionId).revision,race==='foreground-conflict'?1:0);
 });
}
test('background snapshot rollback on day storage error leaves revision and every day unchanged',async t=>{
 const f=await snapshotFixture(t);
 f.sql.exec("CREATE TRIGGER synthetic_fail_day BEFORE INSERT ON activity_step_days WHEN NEW.activity_date='2026-10-25' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
 const p=snapshot(1,[syntheticDay(),syntheticDay(200,'2026-10-25')]);
 await assert.rejects(f.upload(p));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
 assert.equal(f.sql.prepare('SELECT revision FROM activity_connections WHERE id=?').get(f.a.request.connectionId).revision,0);
 f.sql.exec('DROP TRIGGER synthetic_fail_day');assert.deepEqual(await f.upload(p),{revision:1});
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,2);
});
test('revoked grant cannot even replay a previously accepted identical snapshot',async t=>{
 const f=await snapshotFixture(t);
 const p=snapshot(1);await f.upload(p);await f.grants.revoke(f.a.sid,f.a.request.connectionId,f.a.request.generation);
 const before=f.sql.prepare('SELECT * FROM activity_step_days').all();
 await assert.rejects(f.upload(p));assert.deepEqual(f.sql.prepare('SELECT * FROM activity_step_days').all(),before);
});
test('Android background snapshot uses only Health Connect aggregate provenance',async t=>{
 const f=await syntheticStepsGrant(t),c=(await f.activity.mutate(f.a.user,{action:'connect',accountScope:f.a.user.userId,consent:true,platform:'health_connect',timezone:'UTC'})).connection;
 f.sql.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").run(c.id);
 const request={...f.a.request,connectionId:c.id,generation:c.generation,version:c.version},issue=await f.grants.issue(f.a.sid,request);
 const {stepsGrantStore}=await import('../standalone/steps-grants.ts');
 const store=stepsGrantStore({...f.db,async batch(statements){return (await f.db.batch(statements)).map(result=>({meta:{changes:Number(result.changes)}}));}},f.store,false);
 await assert.rejects(store.syncSnapshot(issue.token,snapshot(1)));
 const day={...syntheticDay(555),method:'health_connect_aggregate',provenance:['health-connect:platform-aggregate']};
 assert.deepEqual(await store.syncSnapshot(issue.token,snapshot(1,[day])),{revision:1});
 assert.equal((await f.activity.feed(f.a.user)).days[0].steps,555);
});
test('identical replay denied when grant is revoked during mutation, cannot recreate a missing row',async t=>{
 const f=await snapshotFixture(t);
 const p=snapshot(1,[syntheticDay(100),syntheticDay(200,'2026-10-25')]);await f.upload(p);
 // Simulate a missing row to prove a denied retry cannot write even though
 // the current connection revision and payload already exactly match it.
 f.sql.prepare("DELETE FROM activity_step_days WHERE activity_date='2026-10-25'").run();
 const {stepsGrantStore}=await import('../standalone/steps-grants.ts');
 const store=stepsGrantStore({...f.db,async batch(statements){
  await f.grants.revoke(f.a.sid,f.a.request.connectionId,f.a.request.generation);
  return (await f.db.batch(statements)).map(result=>({meta:{changes:Number(result.changes)}}));
 }},f.store,false);
 await assert.rejects(store.syncSnapshot(f.issue.token,p));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,1);
});
test('background upload provider outage does not consume a revision and retry succeeds only after live validation',async t=>{
 const f=await snapshotFixture(t),authenticate=f.provider.authenticate;
 f.provider.authenticate=async()=>{throw new Error('synthetic unavailable');};
 await assert.rejects(f.upload(snapshot(1)));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
 f.provider.authenticate=authenticate;
 assert.deepEqual(await f.upload(snapshot(1)),{revision:1});
 const subject=f.sql.prepare('SELECT s.subject FROM dc_auth_sessions s JOIN activity_background_grants g ON g.session_hash=s.id_hash WHERE g.owner_id=?').get(f.a.user.userId).subject;f.revoked.add(subject);
 await assert.rejects(f.upload(snapshot(2)));
 assert.equal(f.sql.prepare('SELECT revision FROM activity_connections WHERE id=?').get(f.a.request.connectionId).revision,1);
});

// The HTTP capability is opt-in in isolated LAB only. Synthetic account and
// aggregate fixtures; these do not establish OS/native permission or delivery.
const stepsPath='/api/native-steps/';
async function stepsHttpFixture(t,settings={isolatedStaging:true,stepsBackgroundApiEnabled:true},enrollmentOptions={}){
 const f=await syntheticStepsGrant(t);
 const keys=new Map(),pins=[];
 for(const a of [f.a,f.b])for(const platform of ['healthkit','health_connect']){
  const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  keys.set(a.user.userId+platform,key.privateKey);
  pins.push({ownerId:a.user.userId,platform,publicKey:await crypto.subtle.exportKey('jwk',key.publicKey),expiresAt:f.now()+7200000});
 }
 const {stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
 const operator=await syntheticStepsOperator(origin),enrollment=stepsEnrollmentStore(f.db,f.store,operator.trust);
 const enroll=async(account=f.a)=>{
  const current=(await f.activity.feed(account.user)).connection;
  const pin=pins.find(p=>p.ownerId===account.user.userId&&p.platform===current.platform);
  const session=await f.store.bindStepsSession(account.sid);
  return enrollment.provision(session,await operator.reviewed(session,{...account.request,connectionId:current.id,generation:current.generation,version:current.version,revision:current.revision,platform:current.platform,publicKey:pin.publicKey,expiresAt:f.now()+(enrollmentOptions.duration??1800000)}));
 };
 if(enrollmentOptions.seed!==false)for(const account of [f.a,f.b])account.request.version=(await enroll(account)).version;
 const db={...f.db,async batch(statements){return (await f.db.batch(statements)).map(result=>({meta:{changes:Number(result.changes)}}));}};
 const gateway=authGateway(db,f.provider,{...f.settings,...settings});
 let forwarded=0;
 const next=async()=>{forwarded++;return Response.json({forwarded:true});};
 const call=(path,{body,headers={},method='POST'}={})=>gateway.handle(new Request(origin+path,{method,headers:{'Content-Type':'application/json',...headers},...(method==='GET'||method==='HEAD'?{}:{body:typeof body==='string'||body instanceof ReadableStream?body:JSON.stringify(body??{}),...(body instanceof ReadableStream?{duplex:'half'}:{})})}),next);
 const sessionHeaders=(sid=f.a.sid)=>({origin,'sec-fetch-site':'same-origin',cookie:sessionCookie+'='+sid});
 const issueHeaders=(sid=f.a.sid)=>({cookie:sessionCookie+'='+sid});
 const nativeHeaders=token=>({authorization:'Bearer '+token});
 async function signed(account=f.a,overrides={},signer=account,signingSession=account.sid,signingOrigin=origin){
  const {digest}=await import('../standalone/crypto.ts');
  const token='dcsteps_'+Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  const current=f.sql.prepare('SELECT version,platform FROM activity_connections WHERE id=?').get(account.request.connectionId);
  const body={...account.request,version:current.version,platform:current.platform,tokenHash:await digest(token),deadline:f.now()+30000,...overrides};
  // Independent wire-format implementation (not the verifier's serializer).
  const bytes=new TextEncoder().encode(JSON.stringify(['doctorcoach/native-steps/issue/v1',signingOrigin,await digest(signingSession),'steps-background-v1',body.platform,body.connectionId,body.generation,body.version,body.tokenHash,body.deadline]));
  body.signature=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.get(signer.user.userId+body.platform),bytes)).toString('hex');
  return {body,token};
 }
 const issue=async(account=f.a)=>{const {body,token}=await signed(account);const r=await call(stepsPath+'grant',{body,headers:issueHeaders(account.sid)});assert.equal(r.status,200);const ack=await r.json();assert.deepEqual(Object.keys(ack).sort(),['expiresAt','version']);assert.equal(ack.version,body.version+1);return {...ack,token};};
 return {...f,enroll,enrollment,call,issue,signed,issueHeaders,sessionHeaders,nativeHeaders,forwarded:()=>forwarded};
}
function privateStepsReply(response){
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 assert.equal(response.headers.get('referrer-policy'),'no-referrer');
 assert.equal(response.headers.get('access-control-allow-origin'),null);
 assert.equal(response.headers.get('set-cookie'),null);
}
test('steps HTTP is disabled unless both isolated LAB and explicit opt-in are true',async t=>{
 for(const settings of [{isolatedStaging:true},{stepsBackgroundApiEnabled:true},{isolatedStaging:false,stepsBackgroundApiEnabled:true}]){
  const f=await stepsHttpFixture(t,settings);
  for(const path of ['context','grant','revoke','snapshot','unknown','snapshot/']){const r=await f.call(stepsPath+path,{body:f.a.request,headers:f.sessionHeaders()});assert.equal(r.status,404);privateStepsReply(r);}
  assert.equal(f.forwarded(),0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 }
});
test('steps HTTP rejects browser issuance even with a valid foreground cookie and signed request',async t=>{
 const f=await stepsHttpFixture(t),{body}=await f.signed();
 for(const headers of [f.sessionHeaders(),{...f.issueHeaders(),origin},{...f.issueHeaders(),referer:origin},{...f.issueHeaders(),'sec-fetch-mode':'cors'}]){
  const r=await f.call(stepsPath+'grant',{headers,body});assert.equal(r.status,403);privateStepsReply(r);
 }
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 assert.equal(f.forwarded(),0);
});
test('steps HTTP native issuance is unavailable without independently provisioned pins',async t=>{
 const f=await stepsHttpFixture(t,{isolatedStaging:true,stepsBackgroundApiEnabled:true},{seed:false});
 const r=await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:(await f.signed()).body});
 assert.equal(r.status,401);privateStepsReply(r);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
});
test('steps HTTP issues only a signed native digest with exact consent, cookie, session and source',async t=>{
 const f=await stepsHttpFixture(t),h=f.issueHeaders(),{body,token}=await f.signed();
 for(const [headers,payload,status] of [[{},body,401],[{...h,cookie:h.cookie+'; '+h.cookie},body,401],[{...h,authorization:'Bearer fake'},body,400],[h,{...body,consent:false},400],[h,{...body,ownerId:f.a.user.userId},400],[h,{...body,token},400],[h,{...body,signature:'0'.repeat(128)},401],[h,{...body,tokenHash:'1'.repeat(64)},401],[h,(await f.signed(f.a,{},f.b)).body,401],[h,(await f.signed(f.b)).body,401]]){
  const r=await f.call(stepsPath+'grant',{headers,body:payload});assert.equal(r.status,status);privateStepsReply(r);
 }
 const r=await f.call(stepsPath+'grant',{headers:{...h,'cf-connecting-ip':'192.0.2.77'},body});assert.equal(r.status,200);privateStepsReply(r);
 const value=await r.json();assert.deepEqual(Object.keys(value).sort(),['expiresAt','version']);assert.equal(value.version,body.version+1);
 assert.equal(f.sql.prepare('SELECT token_hash FROM activity_background_grants').get().token_hash,body.tokenHash);
 assert.ok(!JSON.stringify(value).includes(token));assert.equal(f.forwarded(),0);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(token),body:snapshot(1)})).status,200);
});
test('native issuance rejects stale, future, wrong audience and wrong parent-session signatures',async t=>{
 const f=await stepsHttpFixture(t),h=f.issueHeaders();
 const other=f.b;
 for(const candidate of [
  await f.signed(f.a,{deadline:f.now()-1}),
  await f.signed(f.a,{deadline:f.now()+60001}),
  await f.signed(f.a,{},f.a,other.sid),
  await f.signed(f.a,{},f.a,f.a.sid,'https://wrong.example.test'),
  await f.signed(f.a,{version:f.a.request.version+1}),
 ]){
  const r=await f.call(stepsPath+'grant',{headers:h,body:candidate.body});assert.equal(r.status,candidate.body.version!==f.a.request.version?409:401);
 }
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
});
test('native claim must match one unexpired public pin and cannot install its own key',async t=>{
 const expired=await stepsHttpFixture(t);
 expired.sql.prepare("UPDATE activity_steps_enrollments SET created_at=?,expires_at=? WHERE owner_id=?").run(expired.now()-60000,expired.now()-1,expired.a.user.userId);
 assert.equal((await expired.call(stepsPath+'grant',{headers:expired.issueHeaders(),body:(await expired.signed()).body})).status,401);
 const f=await stepsHttpFixture(t),{body}=await f.signed();
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:{...body,publicKey:{kty:'EC',crv:'P-256'}}})).status,400);
 // Even a valid signature for the owner's other platform cannot claim the
 // currently connected source; the source platform is checked by the SQL.
 const wrongPlatform=await f.signed(f.a,{platform:'health_connect'});
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:wrongPlatform.body})).status,401);
});
test('native grant expiration is capped by the pin enrollment expiry',async t=>{
 const f=await stepsHttpFixture(t,{isolatedStaging:true,stepsBackgroundApiEnabled:true},{duration:45000});
 const {body,token}=await f.signed(),r=await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body});
 assert.equal(r.status,200);assert.equal((await r.json()).expiresAt,f.now()+45000);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(token),body:snapshot(1)})).status,200);
});
test('native signed proof is single use even after exact release and rotation',async t=>{
 const f=await stepsHttpFixture(t),h=f.issueHeaders(),one=await f.signed(),post=body=>f.call(stepsPath+'grant',{headers:h,body});
 // SQLite fixture is single-connection; sequential replay verifies the guard.
 assert.equal((await post(one.body)).status,200);
 assert.equal((await post(one.body)).status,409);
 assert.equal((await f.call(stepsPath+'release',{headers:f.nativeHeaders(one.token),body:{}})).status,200);
 assert.equal((await post(one.body)).status,409);
 const two=await f.signed();assert.equal((await post(two.body)).status,200);
 assert.equal((await post(one.body)).status,409);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(one.token),body:snapshot(1)})).status,401);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(two.token),body:snapshot(1)})).status,200);
});
test('steps HTTP upload accepts only exact POST endpoint and separate native Bearer, never cookie/origin/query credentials',async t=>{
 const f=await stepsHttpFixture(t),grant=await f.issue(),h=f.nativeHeaders(grant.token),body=snapshot(1);
 for(const [path,method,headers,status] of [[stepsPath+'snapshot','GET',h,405],[stepsPath+'snapshot','OPTIONS',h,405],[stepsPath+'snapshot/','POST',h,404],['/api/native-steps%2fsnapshot','POST',h,404],[stepsPath+'snapshot?token=x','POST',h,400],[stepsPath+'snapshot','POST',{},401],[stepsPath+'snapshot','POST',{...h,cookie:'other=1'},400],[stepsPath+'snapshot','POST',{...h,origin},400],[stepsPath+'snapshot','POST',{...h,'sec-fetch-site':'same-origin'},400],[stepsPath+'snapshot','POST',{authorization:'Bearer '+f.a.sid},401],[stepsPath+'snapshot','POST',{authorization:'Bearer '+grant.token+', Bearer '+grant.token},401]]){
  const r=await f.call(path,{method,headers,body});assert.equal(r.status,status);privateStepsReply(r);
 }
 assert.equal(f.forwarded(),0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
 const r=await f.call(stepsPath+'snapshot',{headers:h,body});assert.equal(r.status,200);privateStepsReply(r);assert.deepEqual(await r.json(),{revision:1});
});
test('steps HTTP keeps Bearer scope out of every ordinary route and denies cross-owner issue/revoke',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),two=await f.issue(f.b);
 for(const path of ['/api/activity','/api/account','/api/care','/auth/status','/mcp','/']){
  const res=await f.call(path,{headers:{...f.sessionHeaders(f.b.sid),...f.nativeHeaders(one.token)}});assert.equal(res.status,401);privateStepsReply(res);
 }
 const revoke={connectionId:f.a.request.connectionId,generation:f.a.request.generation};
 assert.equal((await f.call(stepsPath+'revoke',{headers:f.sessionHeaders(f.b.sid),body:revoke})).status,409);
 assert.equal((await f.call(stepsPath+'revoke',{headers:f.nativeHeaders(one.token),body:revoke})).status,403);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(one.token),body:{...snapshot(1),ownerId:f.b.user.userId}})).status,400);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(two.token),body:snapshot(1)})).status,200);
 assert.equal((await f.activity.feed(f.a.user)).days.length,0);
 assert.equal((await f.activity.feed(f.b.user)).days.length,1);
 assert.equal(f.forwarded(),0);
});
test('steps HTTP retry, rotation, revoke and provider revocation preserve isolated snapshots',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),other=await f.issue(f.b),call=(token,body)=>f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(token),body});
 assert.equal((await call(one.token,snapshot(1))).status,200);
 const prior=await f.activity.feed(f.a.user);
 assert.equal((await call(one.token,snapshot(1))).status,200);assert.deepEqual(await f.activity.feed(f.a.user),prior);
 assert.equal((await call(one.token,snapshot(1,[syntheticDay(999)]))).status,409);
 const connection=prior.connection;
 const rotated=await f.issue({...f.a,request:{...f.a.request,version:connection.version}});
 assert.equal((await call(one.token,snapshot(2))).status,401);
 const revoked=await f.call(stepsPath+'revoke',{headers:f.sessionHeaders(),body:{connectionId:connection.id,generation:connection.generation}});
 assert.equal(revoked.status,200);privateStepsReply(revoked);assert.deepEqual(await revoked.json(),{revoked:true});
 assert.equal((await call(rotated.token,snapshot(2))).status,401);
 await f.enroll(); // Explicit trusted re-enrollment after consent withdrawal.
 const third=await f.issue({...f.a,request:{...f.a.request,version:connection.version}});
 f.revoked.add((await f.store.current(f.a.sid)).subject);
 assert.equal((await call(third.token,snapshot(2))).status,401);
 assert.equal((await call(other.token,snapshot(1))).status,200);
 assert.deepEqual(await f.activity.feed(f.a.user),{...prior,connection:{...prior.connection,version:prior.connection.version+3}});
});
test('steps HTTP bounds content bytes before JSON parsing and refuses unsupported encodings/malformed bodies',async t=>{
 const f=await stepsHttpFixture(t),h=f.issueHeaders();
 for(const [body,extra,status] of [['{}',{'content-type':'text/plain'},415],['{}',{'content-encoding':'gzip'},415],['{',{},400],['"text"',{},400],['{}',{'content-length':'999999'},413],['"'+ 'א'.repeat(1500)+'"',{},413]]){
  const r=await f.call(stepsPath+'grant',{headers:{...h,...extra},body});assert.equal(r.status,status);privateStepsReply(r);
 }
 const grant=await f.issue(),native=f.nativeHeaders(grant.token);
 let cancelled=false;
 const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(16384));},cancel(){cancelled=true;}});
 const r=await f.call(stepsPath+'snapshot',{headers:native,body:stream});assert.equal(r.status,413);privateStepsReply(r);assert.equal(cancelled,true);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
});
test('steps HTTP rate limits per hashed connecting-IP bucket before provider access, and does not key by arbitrary tokens',async t=>{
 const f=await stepsHttpFixture(t),grant=await f.issue(),h={...f.nativeHeaders(grant.token),'cf-connecting-ip':'192.0.2.41'};
 let checks=0;const original=f.provider.authenticate;f.provider.authenticate=async token=>{checks++;return original(token);};
 for(let i=0;i<60;i++){const res=await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(1)});assert.equal(res.status,200);}
 const r=await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(1)});assert.equal(r.status,429);privateStepsReply(r);assert.equal(r.headers.get('retry-after'),'60');assert.equal(checks,60);
 const independent=await f.call(stepsPath+'snapshot',{headers:{...h,'cf-connecting-ip':'192.0.2.42'},body:snapshot(1)});assert.equal(independent.status,200);
 const {digest}=await import('../standalone/crypto.ts'),plain=await digest('192.0.2.41');
 const limits=f.sql.prepare("SELECT id FROM dc_auth_limits WHERE id LIKE 'steps-%'").all();assert.ok(limits.length>0);assert.ok(limits.every(x=>!x.id.includes('192.0.2.')&&!x.id.includes(grant.token)&&!x.id.includes(plain)));
 f.sql.prepare("INSERT INTO dc_auth_limits(id,window_start,count) VALUES('unrelated-old',0,1)").run();
 f.advance(60001);assert.equal((await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(1)})).status,200);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM dc_auth_limits WHERE id LIKE 'steps-%'").get().n,1);
 assert.ok(f.sql.prepare("SELECT 1 FROM dc_auth_limits WHERE id='unrelated-old'").get());
});
test('steps HTTP errors fail closed and redact internal provider/database messages',async t=>{
 const f=await stepsHttpFixture(t),grant=await f.issue(),original=f.provider.authenticate;
 f.provider.authenticate=async()=>{throw new Error('private-synthetic-diagnostic '+grant.token+' '+f.a.user.userId);};
 const r=await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(grant.token),body:snapshot(1)});
 assert.equal(r.status,503);privateStepsReply(r);const value=await r.text();assert.ok(!value.includes(grant.token)&&!value.includes(f.a.user.userId)&&!value.includes('private-synthetic-diagnostic'));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
 f.provider.authenticate=original;
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(grant.token),body:snapshot(1)})).status,200);
});
test('steps HTTP concurrent invalid credentials share one bounded counter and never reach provider verification',async t=>{
 const f=await stepsHttpFixture(t);
 let checks=0;f.provider.authenticate=async()=>{checks++;throw Error('Unexpected provider access');};
 const responses=await Promise.all(Array.from({length:65},(_,i)=>f.call(stepsPath+'snapshot',{headers:{...f.nativeHeaders('dcsteps_'+i.toString(16).padStart(64,'0')),'cf-connecting-ip':'192.0.2.65'},body:snapshot(1)})));
 assert.equal(responses.filter(r=>r.status===401).length,60);
 assert.equal(responses.filter(r=>r.status===429).length,5);
 assert.equal(checks,0);
 const rows=f.sql.prepare("SELECT count FROM dc_auth_limits WHERE id LIKE 'steps-snapshot-ip:%'").all();
 assert.equal(rows.length,1);assert.equal(rows[0].count,61);
});

// A status report must not fabricate a daily observation or revive a grant.
// The source status transition itself revokes the exact live grant atomically.
test('background read-status preserves previous observations and atomically revokes only its grant',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),two=await f.issue(f.b);
 const h=f.nativeHeaders(one.token);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(1,[syntheticDay(0),syntheticDay(null,'2026-10-25')])})).status,200);
 const before=await f.activity.feed(f.a.user);
 const result=await f.call(stepsPath+'status',{headers:h,body:{revision:1,status:'no-readable-data'}});
 assert.equal(result.status,200);privateStepsReply(result);assert.deepEqual(await result.json(),{revoked:true});
 const after=await f.activity.feed(f.a.user);
 assert.deepEqual(after.days,before.days);assert.deepEqual(after.summary,before.summary);
 assert.deepEqual(after.connection,{...before.connection,status:'no-readable-data',version:before.connection.version+1});
 assert.equal((await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(2)})).status,401);
 assert.equal((await f.call(stepsPath+'status',{headers:h,body:{revision:1,status:'no-readable-data'}})).status,401);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(two.token),body:snapshot(1)})).status,200);
 // A foreground recovery does not resurrect the capability.
 await f.activity.mutate(f.a.user,{...snapshot(2),action:'sync',accountScope:f.a.user.userId,connectionId:before.connection.id,generation:before.connection.generation});
 assert.equal((await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(3)})).status,401);
});
test('background read-status is strict and never infers HealthKit read denial',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),h=f.nativeHeaders(one.token);
 for(const status of ['permission-required','provider-required','connected','disconnected','ok','no_readable_data','private diagnostic']){
  const r=await f.call(stepsPath+'status',{headers:h,body:{revision:0,status}});assert.equal(r.status,400);privateStepsReply(r);
 }
 // Use a different connecting-IP bucket for additional invalid requests.
 for(const body of [{revision:-1,status:'error'},{revision:'0',status:'error'},{revision:0,status:'error',ownerId:f.b.user.userId},{revision:0,status:'error',days:[]},{status:'error'}]){
  const r=await f.call(stepsPath+'status',{headers:{...h,'cf-connecting-ip':'192.0.2.20'},body});assert.equal(r.status,400);
 }
 assert.equal((await f.activity.feed(f.a.user)).connection.status,'connected');
 assert.equal((await f.call(stepsPath+'status',{headers:h,body:{revision:0,status:'unavailable'}})).status,200);
 assert.equal((await f.activity.feed(f.a.user)).summary.today,null);
});
test('Android background read-status reports provider or permission loss without overwriting history',async t=>{
 for(const status of ['permission-required','provider-required']){
  const f=await stepsHttpFixture(t),c=(await f.activity.mutate(f.a.user,{action:'connect',accountScope:f.a.user.userId,consent:true,platform:'health_connect',timezone:'UTC'})).connection;
  f.sql.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").run(c.id);
  const android={...f.a,request:{...f.a.request,connectionId:c.id,generation:c.generation,version:c.version}};
  await f.enroll(android);
  const grant=await f.issue(android);
  const r=await f.call(stepsPath+'status',{headers:f.nativeHeaders(grant.token),body:{revision:0,status}});
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{revoked:true});
  const feed=await f.activity.feed(f.a.user);assert.equal(feed.connection.status,status);assert.equal(feed.connection.revision,0);assert.equal(feed.connection.lastSyncAt,null);assert.deepEqual(feed.days,[]);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').get(f.a.user.userId).n,0);
 }
});
test('stale background status cannot overwrite a newer observation; exact-token release is available',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),h=f.nativeHeaders(one.token);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(1)})).status,200);
 const before=await f.activity.feed(f.a.user);
 assert.equal((await f.call(stepsPath+'status',{headers:h,body:{revision:0,status:'error'}})).status,409);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 const r=await f.call(stepsPath+'release',{headers:h,body:{}});assert.equal(r.status,200);privateStepsReply(r);
 assert.deepEqual(await r.json(),{revoked:true});assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:h,body:snapshot(2)})).status,401);
});
test('native release is exact-token idempotent and cannot revoke a rotated or other owner grant',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),replacement=await f.issue(),other=await f.issue(f.b);
 const h=f.nativeHeaders(one.token);
 for(let i=0;i<2;i++)assert.equal((await f.call(stepsPath+'release',{headers:h,body:{}})).status,200);
 assert.equal((await f.call(stepsPath+'release',{headers:f.nativeHeaders(replacement.token),body:{ownerId:f.b.user.userId}})).status,400);
 // Revocation is privacy-only and succeeds even if the provider is offline:
 // no identity/provider lookup, response oracle, or ordinary activity mutation.
 const original=f.provider.authenticate;f.provider.authenticate=async()=>{throw Error('synthetic provider offline');};
 const released=await f.call(stepsPath+'release',{headers:f.nativeHeaders(replacement.token),body:{}});assert.equal(released.status,200);
 assert.deepEqual(await released.json(),{revoked:true});
 const unknown=await f.call(stepsPath+'release',{headers:f.nativeHeaders('dcsteps_'+'0'.repeat(64)),body:{}});assert.equal(unknown.status,200);assert.deepEqual(await unknown.json(),{revoked:true});
 f.provider.authenticate=original;
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(replacement.token),body:snapshot(1)})).status,401);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(other.token),body:snapshot(1)})).status,200);
});
test('native status/release reject ambient/browser auth, malformed and alternate paths, and are disabled outside LAB',async t=>{
 const disabled=await stepsHttpFixture(t,{isolatedStaging:true});
 for(const op of ['status','release'])assert.equal((await disabled.call(stepsPath+op,{body:{}})).status,404);
 const f=await stepsHttpFixture(t),one=await f.issue(),h=f.nativeHeaders(one.token);
 for(const op of ['status','release']){
  const body=op==='status'?{revision:0,status:'error'}:{};
  for(const [path,headers,method,expected] of [
    [stepsPath+op,{},'POST',401],[stepsPath+op,{...h,cookie:'x=1'},'POST',400],
    [stepsPath+op,{...h,origin},'POST',400],[stepsPath+op,{...h,'sec-fetch-site':'same-origin'},'POST',400],
    [stepsPath+op,{...h,'sec-fetch-mode':'cors'},'POST',400],[stepsPath+op,{...h,referer:origin},'POST',400],
    [stepsPath+op+'?credential=x',h,'POST',400],[stepsPath+op+'/',h,'POST',404],[stepsPath+op,h,'GET',405],
  ]){
   const r=await f.call(path,{headers,method,body});assert.equal(r.status,expected);privateStepsReply(r);
  }
 }
 assert.equal(f.forwarded(),0);assert.equal((await f.activity.feed(f.a.user)).connection.status,'connected');
});
test('background read-status rejects a rotation race at the guarded SQL mutation',async t=>{
 const f=await syntheticStepsGrant(t),one=await f.grants.issue(f.a.sid,f.a.request);
 const {stepsGrantStore}=await import('../standalone/steps-grants.ts');
 const {digest}=await import('../standalone/crypto.ts'),replacement='dcsteps_'+'1'.repeat(64),hash=await digest(replacement);
 let raced=false;
 const db={...f.db,prepare(sql){if(!raced&&/^UPDATE activity_connections SET status=/.test(sql)){raced=true;f.sql.prepare('UPDATE activity_background_grants SET token_hash=? WHERE owner_id=?').run(hash,f.a.user.userId);}return f.db.prepare(sql);}};
 const store=stepsGrantStore(db,f.store,false);
 await assert.rejects(store.reportStatus(one.token,{revision:0,status:'error'}),e=>e.status===409);
 assert.equal(raced,true);assert.equal((await f.activity.feed(f.a.user)).connection.status,'connected');
 assert.equal((await f.grants.authorize(replacement)).ownerId,f.a.user.userId);
});
test('background read-status rechecks parent session and fails closed after provider revocation',async t=>{
 const f=await stepsHttpFixture(t),grant=await f.issue(),h=f.nativeHeaders(grant.token);
 const before=await f.activity.feed(f.a.user),subject=(await f.store.current(f.a.sid)).subject;
 f.revoked.add(subject);
 const r=await f.call(stepsPath+'status',{headers:h,body:{revision:0,status:'error'}});
 assert.equal(r.status,401);privateStepsReply(r);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 // Surrender does not require the now-revoked session or provider verification.
 assert.equal((await f.call(stepsPath+'release',{headers:h,body:{}})).status,200);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').get(f.a.user.userId).n,0);
});
test('native status and release have bounded bodies and independent rate limits',async t=>{
 const f=await stepsHttpFixture(t),h=f.nativeHeaders('dcsteps_'+'3'.repeat(64));
 for(const op of ['status','release']){
  const r=await f.call(stepsPath+op,{headers:{...h,'content-length':'2049'},body:{}});
  assert.equal(r.status,413);privateStepsReply(r);
  for(let i=0;i<9;i++){
   const r=await f.call(stepsPath+op,{headers:h,body:op==='status'?{revision:0,status:'error'}:{}});assert.equal(r.status,op==='status'?401:200);
  }
  const throttled=await f.call(stepsPath+op,{headers:h,body:{}});assert.equal(throttled.status,429);assert.equal(throttled.headers.get('retry-after'),'60');
 }
 assert.deepEqual(f.sql.prepare("SELECT count FROM dc_auth_limits WHERE id LIKE 'steps-status-ip:%' OR id LIKE 'steps-release-ip:%' ORDER BY id").all().map(r=>r.count),[11,11]);
});

test('trusted LAB enrollment binds the reviewed key to live owner, session and exact source, rotates atomically',async t=>{
 const f=await syntheticStepsGrant(t),{stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
 const operator=await syntheticStepsOperator(origin),store=stepsEnrollmentStore(f.db,f.store,operator.trust),pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey),session=await f.store.bindStepsSession(f.a.sid);
 const args=await operator.reviewed(session,{...f.a.request,platform:'healthkit',revision:0,publicKey,expiresAt:f.now()+120000});
 const before=await f.activity.feed(f.a.user);
 for(const payload of [{...args,consent:false},{...args,publicKey:{...publicKey,d:'private'}},{...args,expiresAt:f.now()-1},{...args,connectionId:f.b.request.connectionId},{...args,generation:f.b.request.generation}]){
  await assert.rejects(store.provision(session,payload));
 }
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 const pin=await store.provision(session,args);
 assert.equal(pin.version,args.version+1);
 assert.equal((await store.find(session,'healthkit',args.connectionId,args.generation)).id,pin.id);
 assert.equal(await store.find(await f.store.bindStepsSession(f.b.sid),'healthkit',args.connectionId,args.generation),null);
 const b=await f.store.bindStepsSession(f.b.sid);
 await assert.rejects(store.provision(b,{...args,...f.b.request}),e=>e.status===401);
 await assert.rejects(store.provision(b,await operator.reviewed(b,{...args,...f.b.request})),e=>e.status===409);
 assert.equal((await store.find(session,'healthkit',args.connectionId,args.generation)).id,pin.id);
 await assert.rejects(store.provision(session,args));
 assert.equal((await f.activity.feed(f.a.user)).connection.revision,before.connection.revision);
 const replacement=await store.provision(session,await operator.reviewed(session,{...args,version:pin.version}));
 assert.notEqual(replacement.id,pin.id);
 await assert.rejects(store.revoke(session,pin.id),e=>e.status===409);
 await store.revoke(session,replacement.id);
 assert.equal(await store.find(session,'healthkit',args.connectionId,args.generation),null);
});
test('LAB enrollment fails closed after permission, source or consent changes and cannot resurrect',async t=>{
 const {stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
 for(const change of ['status','generation','consent','delete']){
  const f=await syntheticStepsGrant(t),operator=await syntheticStepsOperator(origin),store=stepsEnrollmentStore(f.db,f.store,operator.trust),session=await f.store.bindStepsSession(f.a.sid);
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const args=await operator.reviewed(session,{...f.a.request,platform:'healthkit',revision:0,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),expiresAt:f.now()+120000});
  const pin=await store.provision(session,args);
  if(change==='status'){f.sql.prepare("UPDATE activity_connections SET status='error' WHERE owner_id=?").run(f.a.user.userId);f.sql.prepare("UPDATE activity_connections SET status='connected' WHERE owner_id=?").run(f.a.user.userId);}
  if(change==='generation')f.sql.prepare("UPDATE activity_connections SET generation='new' WHERE owner_id=?").run(f.a.user.userId);
  if(change==='consent'){f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(f.a.user.userId);f.sql.prepare("UPDATE user_consents SET accepted=1 WHERE user_id=? AND consent_id='health'").run(f.a.user.userId);}
  if(change==='delete')f.sql.prepare("DELETE FROM activity_connections WHERE owner_id=?").run(f.a.user.userId);
  assert.equal(await store.find(session,'healthkit',args.connectionId,args.generation),null,change);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments WHERE id=?').get(pin.id).n,0);
 }
});
test('unregistered internal synthetic grants and self-enrollment routes cannot authorize LAB HTTP writes',async t=>{
 const f=await stepsHttpFixture(t,undefined,{seed:false}),legacy=await f.grants.issue(f.a.sid,f.a.request);
 for(const path of ['enroll','enrollment','pin','register-key']){
  assert.equal((await f.call(stepsPath+path,{headers:f.sessionHeaders(),body:{reviewed:true,consent:true}})).status,404);
 }
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(legacy.token),body:snapshot(1)})).status,401);
 assert.deepEqual((await f.activity.feed(f.a.user)).days,[]);
});
test('enrollment revocation after native proof verification prevents grant activation; stale pin cannot restore it',async t=>{
 const f=await stepsHttpFixture(t),{stepsGrantStore}=await import('../standalone/steps-grants.ts'),claim=await f.signed();
 const proof=await f.store.bindStepsSession(f.a.sid),pin=await f.enrollment.find(proof,'healthkit',f.a.request.connectionId,f.a.request.generation);
 const before=await f.activity.feed(f.a.user);
 const raced=stepsGrantStore({...f.db,async batch(statements){
  await f.enrollment.revoke(proof,pin.id);
  return (await f.db.batch(statements)).map(result=>({meta:{changes:Number(result.changes)}}));
 }},f.store);
 await assert.rejects(raced.issueNative(f.a.sid,claim.body,origin,f.now),e=>e.status===409);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 // Even reinstalling the same reviewed key consumes a new connection version.
 await f.enroll();
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:claim.body})).status,409);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(claim.token),body:snapshot(1)})).status,401);
});
test('enrollment rotation invalidates only its grant and denies a revocation for a stale pin',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),other=await f.issue(f.b);
 const proof=await f.store.bindStepsSession(f.a.sid),pin=await f.enrollment.find(proof,'healthkit',f.a.request.connectionId,f.a.request.generation);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(one.token),body:snapshot(1)})).status,200);
 const before=await f.activity.feed(f.a.user),replacement=await f.enroll();
 assert.notEqual(replacement.id,pin.id);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(one.token),body:snapshot(2)})).status,401);
 await assert.rejects(f.enrollment.revoke(proof,pin.id),e=>e.status===409);
 assert.deepEqual(await f.activity.feed(f.a.user),{...before,connection:{...before.connection,version:before.connection.version+1}});
 const newGrant=await f.issue();
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(newGrant.token),body:snapshot(2)})).status,200);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(other.token),body:snapshot(1)})).status,200);
});
test('enrolled capability remains bound to exact live parent session, not just the same canonical owner',async t=>{
 const f=await stepsHttpFixture(t),grant=await f.issue(),old=await f.signed();
 // Deterministically mint an independent synthetic parent session for same subject.
 const row=f.sql.prepare('SELECT * FROM dc_auth_sessions WHERE id_hash=?').get(await (await import('../standalone/crypto.ts')).digest(f.a.sid));
 const {digest,random,tokenVault}=await import('../standalone/crypto.ts'),sid=random(),hash=await digest(sid),vault=tokenVault(f.settings.encryptionKey);
 const tokens=await vault.open(row.tokens_cipher,row.id_hash),cipher=await vault.seal(tokens,hash);
 f.sql.prepare('INSERT INTO dc_auth_sessions(id_hash,issuer,subject,email,tokens_cipher,version,created_at,last_seen,expires_at) VALUES(?,?,?,?,?,?,?,?,?)').run(hash,row.issuer,row.subject,row.email,cipher,0,row.created_at,row.last_seen,row.expires_at);
 const newSession=await f.store.bindStepsSession(sid);
 assert.equal(newSession.ownerId,f.a.user.userId);
 assert.equal(await f.enrollment.find(newSession,'healthkit',old.body.connectionId,old.body.generation),null);
 const newClaim=await f.signed(f.a,{},f.a,sid);
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(sid),body:newClaim.body})).status,401);
 await f.store.logout(f.a.sid);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(grant.token),body:snapshot(1)})).status,401);
 assert.deepEqual((await f.activity.feed(f.a.user)).days,[]);
});
test('real account purge removes only its enrollment and grant and private proof material is absent from export',async t=>{
 const f=await stepsHttpFixture(t),one=await f.issue(),other=await f.issue(f.b);
 const {accountDeletionStore,deletionScopes}=await import('../lib/account-deletion.ts');
 const {requestAccount}=await import('../lib/account-requests.ts');
 const {onboardingStore}=await import('../lib/onboarding-store.ts');
 const owner=f.a.user,otherOwner=f.b.user,doctor={userId:'doctor',email:'doctor@example.test'};
 const pin=f.sql.prepare('SELECT * FROM activity_steps_enrollments WHERE owner_id=?').get(owner.userId);
 const exported=JSON.stringify(await onboardingStore(f.db,{adminEmails:doctor.email,clinicianEmails:doctor.email}).export(owner));
 assert.ok(!exported.includes(pin.public_x)&&!exported.includes(pin.session_hash)&&!exported.includes(one.token));
 assert.ok(deletionScopes.some(([table,column])=>table==='activity_steps_enrollments'&&column==='owner_id'));
 const id=crypto.randomUUID();await requestAccount(f.db,owner,{id,kind:'deletion',confirmed:true});
 const bucket={async delete(){},async list(){return {objects:[],truncated:false};}},journal={async record(){}};
 await accountDeletionStore(f.db,bucket,doctor.email,true,journal).execute(doctor,{id,confirmed:true,confirmation:id,retentionReviewed:true,externalReviewed:true,retentionDecision:'no_hold'});
 for(const table of ['activity_steps_enrollments','activity_background_grants']){
  assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE owner_id=?`).get(owner.userId).n,0);
  assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE owner_id=?`).get(otherOwner.userId).n,1);
 }
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(one.token),body:snapshot(1)})).status,401);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(other.token),body:snapshot(1)})).status,200);
});

test('native steps context is a minimal live cookie-bound read, not enrollment or a credential',async t=>{
 const f=await stepsHttpFixture(t,{isolatedStaging:true,stepsBackgroundApiEnabled:true},{seed:false});
 const tables=['activity_connections','activity_steps_enrollments','activity_background_grants','activity_step_days'];
 const before=tables.map(table=>f.sql.prepare('SELECT * FROM '+table).all());
 const aClock=f.sql.prepare('SELECT last_seen FROM dc_auth_sessions WHERE id_hash=(SELECT id_hash FROM dc_auth_sessions WHERE email=?)').get(f.a.user.email);
 for(const account of [f.a,f.b]){
  const r=await f.call(stepsPath+'context',{headers:f.issueHeaders(account.sid),body:{platform:'healthkit'}});
  assert.equal(r.status,200);privateStepsReply(r);
  assert.deepEqual(await r.json(),{ownerId:account.user.userId,platform:'healthkit',connectionId:account.request.connectionId,generation:account.request.generation,version:account.request.version,revision:0,consentRevision:'steps-background-v1'});
 }
 assert.deepEqual(tables.map(table=>f.sql.prepare('SELECT * FROM '+table).all()),before);
 assert.deepEqual(f.sql.prepare('SELECT last_seen FROM dc_auth_sessions WHERE email=?').get(f.a.user.email),aClock);
 assert.equal(f.forwarded(),0);
});

test('native steps context rejects browser, bearer, ambiguous session and caller-selected identity',async t=>{
 const f=await stepsHttpFixture(t),h=f.issueHeaders(),body={platform:'healthkit'};
 for(const [headers,payload,status] of [
  [f.sessionHeaders(),body,403],[{...h,referer:origin},body,403],[{...h,'sec-fetch-site':'same-origin'},body,403],
  [{},body,401],[{...h,cookie:h.cookie+'; '+h.cookie},body,401],[{...h,authorization:'Bearer '+f.a.sid},body,400],[{...h,authorization:'Bearer dcsteps_'+'0'.repeat(64)},body,400],
  [h,{...body,ownerId:f.b.user.userId},400],[h,{...body,sessionHash:'0'.repeat(64)},400],
  [h,{...body,connectionId:f.b.request.connectionId},400],[h,{...body,reviewed:true},400],[h,{platform:'pedometer'},400],
  [h,{platform:'health_connect'},409],[h,{},400]
 ]){
  const r=await f.call(stepsPath+'context',{headers,body:payload});assert.equal(r.status,status);privateStepsReply(r);
  assert.deepEqual(Object.keys(await r.json()),['error']);
 }
 assert.equal(f.forwarded(),0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
});

test('native steps context rechecks live permission, consent and exact parent session',async t=>{
 const f=await stepsHttpFixture(t),body={platform:'healthkit'},h=f.issueHeaders();
 const call=()=>f.call(stepsPath+'context',{headers:h,body});
 f.sql.prepare("UPDATE activity_connections SET status='permission-required' WHERE id=?").run(f.a.request.connectionId);
 assert.equal((await call()).status,409);
 f.sql.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").run(f.a.request.connectionId);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(f.a.user.userId);
 assert.equal((await call()).status,409);
 f.sql.prepare("UPDATE user_consents SET accepted=1 WHERE user_id=? AND consent_id='health'").run(f.a.user.userId);
 assert.equal((await call()).status,200);
 const other=await f.call(stepsPath+'context',{headers:f.issueHeaders(f.b.sid),body});
 assert.equal(other.status,200);assert.equal((await other.json()).ownerId,f.b.user.userId);
 await f.store.logout(f.a.sid);
 assert.equal((await call()).status,401);
 const unaffected=await f.call(stepsPath+'context',{headers:f.issueHeaders(f.b.sid),body});
 assert.equal(unaffected.status,200);assert.equal((await unaffected.json()).ownerId,f.b.user.userId);
});

test('native steps context refuses expired session, provider outage and inactive account without disclosing metadata',async t=>{
 const f=await stepsHttpFixture(t),body={platform:'healthkit'},h=f.issueHeaders();
 const call=()=>f.call(stepsPath+'context',{headers:h,body});
 const authenticate=f.provider.authenticate;
 f.provider.authenticate=async()=>{throw new Error('synthetic provider outage');};
 const outage=await call();assert.equal(outage.status,503);privateStepsReply(outage);
 assert.deepEqual(Object.keys(await outage.json()),['error']);
 f.provider.authenticate=authenticate;
 assert.equal((await call()).status,200);
 f.sql.prepare("UPDATE dc_identity_principals SET state='blocked' WHERE id=?").run(f.a.user.userId);
 assert.equal((await call()).status,401);
 f.sql.prepare("UPDATE dc_identity_principals SET state='active' WHERE id=?").run(f.a.user.userId);
 f.sql.prepare('UPDATE dc_auth_sessions SET last_seen=? WHERE email=?').run(f.now()-3600001,f.a.user.email);
 assert.equal((await call()).status,401);
 assert.equal((await f.call(stepsPath+'context',{headers:f.issueHeaders(f.b.sid),body})).status,200);
});

test('native bearer HTTP treats a blocked identity as terminal and an actual provider outage as retryable',async t=>{
 const f=await stepsHttpFixture(t),grant=await f.issue(),headers=f.nativeHeaders(grant.token);
 const call=()=>f.call(stepsPath+'snapshot',{headers,body:snapshot(1)});
 const original=f.provider.authenticate;
 f.provider.authenticate=async()=>{throw new Error('synthetic offline');};
 assert.equal((await call()).status,503);
 f.provider.authenticate=original;
 f.sql.prepare("UPDATE dc_identity_principals SET state='blocked' WHERE id=?").run(f.a.user.userId);
 const blocked=await call();assert.equal(blocked.status,401);privateStepsReply(blocked);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
});

test('operator approval is mandatory; unchecked reviewed boolean cannot provision or change source',async t=>{
 const f=await syntheticStepsGrant(t),{stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const session=await f.store.bindStepsSession(f.a.sid),before=await f.activity.feed(f.a.user);
 const args={...f.a.request,platform:'healthkit',revision:before.connection.revision,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),expiresAt:f.now()+120000,reviewed:true};
 await assert.rejects(stepsEnrollmentStore(f.db,f.store).provision(session,args),e=>e.status===401);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
});

test('signed operator approval binds audience, key fingerprint, session, owner, source, revision and deadline',async t=>{
 const f=await syntheticStepsGrant(t),{stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
 const operator=await syntheticStepsOperator(origin),otherOperator=await syntheticStepsOperator(origin);
 const store=stepsEnrollmentStore(f.db,f.store,operator.trust);
 const session=await f.store.bindStepsSession(f.a.sid),other=await f.store.bindStepsSession(f.b.sid);
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const input={...f.a.request,platform:'healthkit',revision:0,publicKey,expiresAt:Date.now()+240000};
 const args=await operator.reviewed(session,input),before=await f.activity.feed(f.a.user),bBefore=await f.activity.feed(f.b.user);
 for(const altered of [
  {...args,handoff:undefined},{...args,approval:undefined},{...args,approval:{...args.approval,signature:'0'.repeat(128)}},
  {...args,approval:{...args.approval,signature:args.approval.signature+'\n'}},
  {...args,approval:{...args.approval,deadline:args.approval.deadline+1}},
  {...args,approval:{...args.approval,extra:true}},
  {...args,approval:await otherOperator.approve(session,input)},
  {...args,approval:await operator.approve(session,input,{fingerprint:'0'.repeat(64)})},
  {...args,approval:await operator.approve(session,input,{deadline:Date.now()-1})},
  {...args,approval:await operator.approve(session,input,{deadline:Date.now()+121000})},
  {...args,platform:'health_connect'},{...args,version:args.version+1},{...args,revision:1},
  {...args,connectionId:f.b.request.connectionId},{...args,generation:f.b.request.generation},
  {...args,expiresAt:args.expiresAt+1},{...args,publicKey:otherOperator.trust.publicKey}
 ])await assert.rejects(store.provision(session,altered),e=>e.status===401);
 const wrongOrigin=stepsEnrollmentStore(f.db,f.store,{...operator.trust,origin:'https://different.example.test'});
 await assert.rejects(wrongOrigin.provision(session,args),e=>e.status===401);
 await assert.rejects(store.provision(other,args),e=>e.status===401);
 const selfKey={...input,publicKey:operator.trust.publicKey};
 await assert.rejects(store.provision(session,await operator.reviewed(session,selfKey)),e=>e.status===401);
 assert.deepEqual(await f.activity.feed(f.a.user),before);assert.deepEqual(await f.activity.feed(f.b.user),bBefore);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 // Actual one-use source version, not just a signature timestamp.
 const attempts=await Promise.allSettled([store.provision(session,args),store.provision(session,args)]);
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(attempts.filter(r=>r.status==='rejected'&&r.reason.status===409).length,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,1);
 assert.equal((await f.activity.feed(f.a.user)).connection.revision,0);
 assert.deepEqual(await f.activity.feed(f.b.user),bBefore);
});

// Same fixed vectors exercised by the actual Java/Swift review entry points.
// Only public coordinates + a context binding are displayed, never IDs.
test('operator handoff validates exact display encoding, curve, fingerprint and independently resolved owner/source context',async()=>{
 const {verifyStepsHandoff}=await import('../standalone/steps-operator-approval.ts');
 const x='axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY',y='T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU';
 const fingerprint='78e28dd7fb577a748c0765e2875228d220d00e25695c87c4ef2c53987b337459';
 const session={ownerId:'synthetic-owner',sessionHash:'70030948bb899933eaf8ac47c88cbaff71b2b61addbb0854cccf67bf0473af53',sessionVersion:1,validUntil:0};
 const origin='https://isolated.example',intent={connectionId:'11111111-1111-1111-1111-111111111111',generation:'22222222-2222-2222-2222-222222222222',version:6,revision:4,expiresAt:0};
 const plain=['DCSTEPS-PIN-1',x,y].join('\n')+'\n';
 const ios=plain+'83c62d9af3f17b7ea5ee20b2cf336fface4d81ac8ad335b291724137110e9fe6';
 const android=plain+'ba1a622ea5ec1e0d09ccbe272724555325a14e799868c825f918b3a749c8e324';
 const apple={...intent,platform:'healthkit'},google={...intent,platform:'health_connect'};
 assert.deepEqual(await verifyStepsHandoff(origin,session,apple,ios,fingerprint),{x,y});
 assert.deepEqual(await verifyStepsHandoff(origin,session,google,android,fingerprint),{x,y});
 const deny=(o,s,i,p,f)=>assert.rejects(verifyStepsHandoff(o,s,i,p,f),e=>e.status===401);
 for(const p of [undefined,'',ios+'\n',ios.replaceAll('\n','\r\n'),ios.replace(x,x+'='),ios.replace(x,'A'.repeat(43)),ios.replace('DCSTEPS-PIN-1','DCSTEPS-PIN-2'),ios.slice(0,-1)+'A',android]){
  await deny(origin,session,apple,p,fingerprint);
 }
 await deny(origin,session,apple,ios,'0'.repeat(64));
 await deny(origin,session,apple,ios,fingerprint+'\n');
 await deny('https://other.example',session,apple,ios,fingerprint);
 for(const s of [{...session,ownerId:'other'},{...session,sessionHash:'0'.repeat(64)}])await deny(origin,s,apple,ios,fingerprint);
 for(const i of [{...apple,connectionId:intent.generation},{...apple,generation:intent.connectionId},{...apple,version:7},{...apple,revision:5},google])await deny(origin,session,i,ios,fingerprint);
});
test('a valid signed approval cannot substitute, omit, or replay a handoff from a different context',async t=>{
 const f=await syntheticStepsGrant(t),{stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
 const operator=await syntheticStepsOperator(origin),store=stepsEnrollmentStore(f.db,f.store,operator.trust),session=await f.store.bindStepsSession(f.a.sid),other=await f.store.bindStepsSession(f.b.sid);
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const input={...f.a.request,platform:'healthkit',revision:0,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),expiresAt:Date.now()+120000};
 const valid=await operator.reviewed(session,input),before=await f.activity.feed(f.a.user),otherBefore=await f.activity.feed(f.b.user);
 for(const packet of [undefined,valid.handoff+'\n',operator.handoff(other,input),
  operator.handoff(session,{...input,revision:1}),operator.handoff(session,{...input,platform:'health_connect'}),
  operator.handoff(session,{...input,publicKey:operator.trust.publicKey})])
   await assert.rejects(store.provision(session,{...valid,handoff:packet}),e=>e.status===401);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.deepEqual(await f.activity.feed(f.b.user),otherBefore);
 await store.provision(session,valid);
 await assert.rejects(store.provision(session,valid),e=>e.status===409);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,1);
 assert.deepEqual(await f.activity.feed(f.b.user),otherBefore);
});

for(const change of ['consent-reaccepted','permission-restored','revision-advanced']){
 test('signed operator approval cannot provision after '+change+' between signature and SQL',async t=>{
  const f=await syntheticStepsGrant(t),{stepsEnrollmentStore}=await import('../standalone/steps-enrollments.ts');
  const operator=await syntheticStepsOperator(origin),session=await f.store.bindStepsSession(f.a.sid);
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const input=await operator.reviewed(session,{...f.a.request,platform:'healthkit',revision:0,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),expiresAt:Date.now()+120000});
  const other=await f.activity.feed(f.b.user);
  let inject=true;
  const raced={...f.db,prepare(sql){
   if(inject&&sql.includes('INSERT INTO activity_steps_enrollments')){
    inject=false;
    if(change==='consent-reaccepted'){
     for(const accepted of [0,1])f.sql.prepare("UPDATE user_consents SET accepted=? WHERE user_id=? AND consent_id='health'").run(accepted,f.a.user.userId);
    }else if(change==='permission-restored'){
     for(const status of ['permission-required','connected'])f.sql.prepare('UPDATE activity_connections SET status=? WHERE id=?').run(status,f.a.request.connectionId);
    }else f.sql.prepare('UPDATE activity_connections SET revision=revision+1 WHERE id=?').run(f.a.request.connectionId);
   }
   return f.db.prepare(sql);
  }};
  await assert.rejects(stepsEnrollmentStore(raced,f.store,operator.trust).provision(session,input),e=>e.status===409);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_step_days').get().n,0);
  assert.deepEqual(await f.activity.feed(f.b.user),other);
 });
}

// Supervised operator review is a server-internal ceremony, not an HTTP route.
// All accounts, signing keys, handoffs and sessions in these tests are synthetic.
async function supervisedReview(t){
 const f=await syntheticStepsGrant(t),operator=await syntheticStepsOperator(origin);
 const login=await f.login('independent-steps-operator@example.test'),operatorUser=await f.store.register(login.sid);
 const participant=await f.store.bindStepsSession(f.a.sid);
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const input={...f.a.request,platform:'healthkit',revision:0,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey)};
 const handoff=operator.handoff(participant,input),fingerprint=(await operator.approve(participant,{...input,expiresAt:Date.now()+60000})).fingerprint;
 const {stepsOperatorReview}=await import('../standalone/steps-operator-review.ts');
 const settings={isolatedLab:true,enabled:true,operatorOwnerId:operatorUser.userId,trust:operator.trust};
 const make=(db=f.db,options=settings)=>stepsOperatorReview(db,f.store,options);
 const prepare=(review,proof=participant,sid=login.sid,packet=handoff,seen=fingerprint)=>review.prepare(sid,proof,{platform:'healthkit',handoff:packet,observedFingerprint:seen,confirmedLive:true});
 const sign=async ticket=>operator.signBytes(ticket.signingBytes);
 return {...f,participant,operator,operatorSid:login.sid,settings,make,prepare,sign,handoff,fingerprint,reviewInput:input};
}
test('supervised operator review requires independent live allowlisted operator and verified participant context',async t=>{
 const f=await supervisedReview(t),review=f.make();
 await assert.rejects(f.prepare(f.make(f.db,{...f.settings,enabled:false})));
 await assert.rejects(f.prepare(f.make(f.db,{...f.settings,isolatedLab:false})));
 await assert.rejects(f.prepare(review,f.participant,f.b.sid));
 await assert.rejects(f.prepare(review,{...f.participant}));
 await assert.rejects(f.prepare(review,await f.store.bindStepsSession(f.operatorSid)));
 await assert.rejects(f.prepare(review,await f.store.bindStepsSession(f.b.sid)));
 await assert.rejects(f.prepare(review,f.participant,f.operatorSid,f.handoff,'0'.repeat(64)));
 await assert.rejects(review.prepare(f.operatorSid,f.participant,{platform:'healthkit',handoff:f.handoff,observedFingerprint:f.fingerprint,confirmedLive:false}));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 const ticket=await f.prepare(review),signature=await f.sign(ticket);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 const receipt=await review.complete(f.operatorSid,ticket,signature);
 assert.equal(receipt.version,f.a.request.version+1);
 assert.equal(f.sql.prepare('SELECT owner_id FROM activity_steps_enrollments').get().owner_id,f.a.user.userId);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 await assert.rejects(review.complete(f.operatorSid,ticket,signature));
});
test('supervised operator ticket is instance bound, consumed once, signature checked and fails closed on account switch',async t=>{
 const f=await supervisedReview(t),review=f.make();
 const first=await f.prepare(review),signature=await f.sign(first);
 await assert.rejects(review.complete(f.operatorSid,{...first},signature));
 await assert.rejects(f.make().complete(f.operatorSid,first,signature));
 await assert.rejects(review.complete(f.b.sid,first,signature));
 await assert.rejects(review.complete(f.operatorSid,first,signature));
 const second=await f.prepare(review);
 await assert.rejects(review.complete(f.operatorSid,second,'0'.repeat(128)));
 await assert.rejects(review.complete(f.operatorSid,second,await f.sign(second)));
 const third=await f.prepare(review),thirdSignature=await f.sign(third);
 const results=await Promise.allSettled([review.complete(f.operatorSid,third,thirdSignature),review.complete(f.operatorSid,third,thirdSignature)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,1);
});
for(const change of ['operator-revoked-before-completion','operator-revoked-at-write','participant-revision-at-write','participant-session-changed']){
 test('supervised operator review rejects '+change,async t=>{
  const f=await supervisedReview(t),operatorProof=await f.store.bindStepsSession(f.operatorSid);
  let armed=false;
  const revoke=()=>f.sql.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=?').run(Date.now(),operatorProof.sessionHash);
  const db={...f.db,prepare(sql){
   if(armed&&sql.includes('INSERT INTO activity_steps_enrollments')){
    armed=false;
    if(change==='operator-revoked-at-write')revoke();
    if(change==='participant-revision-at-write')f.sql.prepare('UPDATE activity_connections SET revision=revision+1 WHERE id=?').run(f.a.request.connectionId);
   }
   return f.db.prepare(sql);
  }};
  const review=f.make(db),ticket=await f.prepare(review),signature=await f.sign(ticket);
  if(change==='operator-revoked-before-completion')revoke();
  if(change==='participant-session-changed')f.sql.prepare('UPDATE dc_auth_sessions SET version=version+1 WHERE id_hash=?').run(f.participant.sessionHash);
  armed=true;
  await assert.rejects(review.complete(f.operatorSid,ticket,signature));
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 });
}
test('supervised operator ticket can be cancelled or expire without registering a pin',async t=>{
 const f=await supervisedReview(t),review=f.make();
 const cancelled=await f.prepare(review);review.cancel(cancelled);
 await assert.rejects(review.complete(f.operatorSid,cancelled,await f.sign(cancelled)));
 const expiring=await f.prepare(review),signature=await f.sign(expiring);
 const original=Date.now;Date.now=()=>original()+61000;
 try{await assert.rejects(review.complete(f.operatorSid,expiring,signature));}finally{Date.now=original;}
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
});

// Controlled one-time rendezvous: no client-supplied participant proof or ID.
// The configured signer is independent and only sees canonical internal bytes.
const liveStepsDisplay=f=>({platform:'healthkit',handoff:f.handoff,observedFingerprint:f.fingerprint,confirmedLive:true});
const rendezvous=f=>f.make(f.db,{...f.settings,signer:(bytes,signal)=>{assert.equal(signal.aborted,false);return f.operator.signBytes(bytes);}});
test('steps rendezvous authenticates both sides and keeps signing bytes and participant IDs out of its receipt',async t=>{
 const f=await supervisedReview(t),review=rendezvous(f),display=liveStepsDisplay(f);
 const invite=await review.openRendezvous(f.a.sid,'healthkit');
 assert.deepEqual(Object.keys(invite).sort(),['code','expiresAt']);
 assert.match(invite.code,/^dcstepreview_[a-f0-9]{64}$/);
 await assert.rejects(review.approveRendezvous(f.b.sid,invite.code,display));
 await assert.rejects(review.cancelRendezvous(f.b.sid,invite.code));
 await assert.rejects(f.store.current(invite.code));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 const receipt=await review.approveRendezvous(f.operatorSid,invite.code,display);
 assert.deepEqual(Object.keys(receipt).sort(),['expiresAt','id','version']);
 assert.equal(receipt.version,f.a.request.version+1);
 assert.equal(f.sql.prepare('SELECT owner_id FROM activity_steps_enrollments').get().owner_id,f.a.user.userId);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
});
test('steps rendezvous requires separately configured signer, explicit LAB and eligible source; rejects forged and mismatched context',async t=>{
 const f=await supervisedReview(t),display=liveStepsDisplay(f),review=rendezvous(f);
 await assert.rejects(f.make().openRendezvous(f.a.sid,'healthkit'));
 await assert.rejects(f.make(f.db,{...f.settings,isolatedLab:false,signer:bytes=>f.operator.signBytes(bytes)}).openRendezvous(f.a.sid,'healthkit'));
 await assert.rejects(review.openRendezvous(f.operatorSid,'healthkit'));
 await assert.rejects(review.openRendezvous(f.a.sid,'health_connect'));
 const other=await review.openRendezvous(f.b.sid,'healthkit');
 await assert.rejects(review.approveRendezvous(f.operatorSid,other.code,display));
 const invite=await review.openRendezvous(f.a.sid,'healthkit');
 await assert.rejects(rendezvous(f).approveRendezvous(f.operatorSid,invite.code,display));
 await assert.rejects(review.approveRendezvous(f.operatorSid,'dcstepreview_'+'0'.repeat(64),display));
 await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,{...display,ownerId:f.b.user.userId}));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
});
test('steps rendezvous cancels and invalidates stale source, revoked session and expired invitation',async t=>{
 const f=await supervisedReview(t),review=rendezvous(f),display=liveStepsDisplay(f);
 let invite=await review.openRendezvous(f.a.sid,'healthkit');
 await assert.rejects(review.openRendezvous(f.a.sid,'healthkit'));
 await review.cancelRendezvous(f.a.sid,invite.code);
 await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
 invite=await review.openRendezvous(f.a.sid,'healthkit');
 f.sql.prepare('UPDATE activity_connections SET revision=revision+1 WHERE id=?').run(f.a.request.connectionId);
 const updatedPacket=f.operator.handoff(f.participant,{...f.reviewInput,revision:1});
 await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,{...display,handoff:updatedPacket}));
 invite=await review.openRendezvous(f.a.sid,'healthkit');
 const original=Date.now;Date.now=()=>original()+91000;
 try{await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));}finally{Date.now=original;}
 invite=await review.openRendezvous(f.a.sid,'healthkit');
 f.sql.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=?').run(Date.now(),f.participant.sessionHash);
 await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
});
test('steps rendezvous consumes a concurrent claim exactly once',async t=>{
 const f=await supervisedReview(t),display=liveStepsDisplay(f);let calls=0;
 const review=f.make(f.db,{...f.settings,signer:async bytes=>{calls++;return f.operator.signBytes(bytes);}});
 const invite=await review.openRendezvous(f.a.sid,'healthkit');
 const results=await Promise.allSettled([review.approveRendezvous(f.operatorSid,invite.code,display),review.approveRendezvous(f.operatorSid,invite.code,display)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(calls,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,1);
});
test('steps rendezvous cancellation while signer waits cannot register a pin',async t=>{
 const f=await supervisedReview(t),display=liveStepsDisplay(f);
 let start,finish,signal;const started=new Promise(r=>start=r),waiting=new Promise(r=>finish=r);
 const review=f.make(f.db,{...f.settings,signer:async(bytes,s)=>{signal=s;start();await waiting;return f.operator.signBytes(bytes);}});
 const invite=await review.openRendezvous(f.a.sid,'healthkit');
 const result=assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
 await started;await review.cancelRendezvous(f.a.sid,invite.code);assert.equal(signal.aborted,true);
 finish();await result;
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
});
test('steps rendezvous rejects untrusted or failed signatures and burns the invite',async t=>{
 const f=await supervisedReview(t),display=liveStepsDisplay(f);
 for(const signer of [()=>Promise.reject(new Error('synthetic unavailable')),()=>Promise.resolve('0'.repeat(128))]){
  const review=f.make(f.db,{...f.settings,signer}),invite=await review.openRendezvous(f.a.sid,'healthkit');
  await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
  await assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
 }
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
});
for(const change of ['operator logout','participant logout','expiry']){
 test('steps rendezvous fails closed after signer resumes following '+change,async t=>{
  const f=await supervisedReview(t),display=liveStepsDisplay(f);
  let start,finish;const started=new Promise(r=>start=r),waiting=new Promise(r=>finish=r);
  const review=f.make(f.db,{...f.settings,signer:async bytes=>{start();await waiting;return f.operator.signBytes(bytes);}});
  const invite=await review.openRendezvous(f.a.sid,'healthkit');
  const result=assert.rejects(review.approveRendezvous(f.operatorSid,invite.code,display));
  await started;
  const original=Date.now;
  if(change==='expiry')Date.now=()=>original()+91000;
  else {
   const proof=change==='operator logout'?await f.store.bindStepsSession(f.operatorSid):f.participant;
   f.sql.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=?').run(Date.now(),proof.sessionHash);
  }
  try{finish();await result;}finally{Date.now=original;}
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').get().n,0);
 });
}

test('native release before delayed issuance denies the cancelled digest without consuming source version or affecting other grants',async t=>{
 const f=await stepsHttpFixture(t),existing=await f.issue(),other=await f.issue(f.b),pending=await f.signed();
 const before=await f.activity.feed(f.a.user),otherBefore=await f.activity.feed(f.b.user);
 const release=await f.call(stepsPath+'release',{headers:f.nativeHeaders(pending.token),body:{}});
 assert.equal(release.status,200);assert.deepEqual(await release.json(),{revoked:true});
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:pending.body})).status,409);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(pending.token),body:snapshot(1)})).status,401);
 assert.deepEqual(await f.activity.feed(f.a.user),before);assert.deepEqual(await f.activity.feed(f.b.user),otherBefore);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(existing.token),body:snapshot(1)})).status,200);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(other.token),body:snapshot(1)})).status,200);
});

test('native release after signature verification but before issuance transaction denies the guarded mutation',async t=>{
 const f=await stepsHttpFixture(t),pending=await f.signed(),before=await f.activity.feed(f.a.user);
 const {stepsGrantStore}=await import('../standalone/steps-grants.ts');
 let injected=false;
 const raced=stepsGrantStore({...f.db,async batch(statements){
  const r=await f.call(stepsPath+'release',{headers:f.nativeHeaders(pending.token),body:{}});
  assert.equal(r.status,200);injected=true;
  return (await f.db.batch(statements)).map(result=>({meta:{changes:Number(result.changes)}}));
 }},f.store);
 await assert.rejects(raced.issueNative(f.a.sid,pending.body,origin,f.now),e=>e.status===409);
 assert.equal(injected,true);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
});

test('release cancellation is digest-only, expires after the enrollment lifetime, and cleans expired markers without touching live ones',async t=>{
 const f=await stepsHttpFixture(t),claim=await f.signed(),release=()=>f.call(stepsPath+'release',{headers:f.nativeHeaders(claim.token),body:{}});
 const start=Date.now();
 assert.equal((await release()).status,200);
 const row=f.sql.prepare('SELECT * FROM activity_steps_release_cancellations').get();
 assert.deepEqual(Object.keys(row).sort(),['expires_at','token_hash']);
 assert.equal(row.token_hash,claim.body.tokenHash);
 assert.ok(row.expires_at>=start+3600000&&row.expires_at<=Date.now()+3600000);
 const expired='a'.repeat(64);
 f.sql.prepare('INSERT INTO activity_steps_release_cancellations VALUES(?,?)').run(expired,Date.now()-1);
 assert.equal((await release()).status,200);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').get().n,1);
 assert.ok(f.sql.prepare('SELECT expires_at FROM activity_steps_release_cancellations WHERE token_hash=?').get(row.token_hash).expires_at>=row.expires_at);
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:claim.body})).status,409);
 const fresh=await f.signed();
 f.sql.prepare('INSERT INTO activity_steps_release_cancellations VALUES(?,?)').run(expired,Date.now()-1);
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:fresh.body})).status,200);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations WHERE token_hash=?').get(expired).n,0);
});

test('release cancellation storage is bounded; saturation never evicts live marker or falsely confirms release',async t=>{
 const f=await stepsHttpFixture(t),active=await f.issue(),pending=await f.signed(),other=await f.issue(f.b);
 const release=token=>f.call(stepsPath+'release',{headers:f.nativeHeaders(token),body:{}});
 assert.equal((await release(pending.token)).status,200);
 // Fill with unrelated synthetically generated digests, not real secrets.
 const expires=Date.now()+3600000;
 f.sql.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<8191)
  INSERT INTO activity_steps_release_cancellations SELECT printf('%064x',n),? FROM seq`).run(expires);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').get().n,8192);
 assert.equal((await release(pending.token)).status,200,'retry of a persisted cancellation wins even at capacity');
 const response=await release(active.token);
 assert.equal(response.status,503);privateStepsReply(response);
 assert.notDeepEqual(await response.json(),{revoked:true});
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').get().n,8192);
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(active.token),body:snapshot(1)})).status,401,'exact active digest is still removed');
 assert.equal((await f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:pending.body})).status,409,'prior cancellation survives saturation');
 assert.equal((await f.call(stepsPath+'snapshot',{headers:f.nativeHeaders(other.token),body:snapshot(1)})).status,200);
 f.sql.prepare('UPDATE activity_steps_release_cancellations SET expires_at=? WHERE token_hash=?').run(Date.now()-1,'0'.repeat(63)+'1');
 assert.equal((await release(active.token)).status,200,'expired capacity reclaimed on retry');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').get().n,8192);
});

test('release transaction failure rolls back cancellation and deletion; a retry succeeds without mutation of step observations',async t=>{
 const f=await stepsHttpFixture(t),claim=await f.signed(),post=()=>f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:claim.body}),release=()=>f.call(stepsPath+'release',{headers:f.nativeHeaders(claim.token),body:{}});
 assert.equal((await post()).status,200);
 const before=await f.activity.feed(f.a.user);
 f.sql.exec("CREATE TRIGGER synthetic_release_failure BEFORE DELETE ON activity_background_grants BEGIN SELECT RAISE(ABORT,'synthetic delete failure'); END");
 assert.equal((await release()).status,503);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,1);
 f.sql.exec('DROP TRIGGER synthetic_release_failure');
 assert.equal((await release()).status,200);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').get().n,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.equal((await post()).status,409);
});

test('release cancellation covers a future-dated signature that becomes admissible later within the same enrollment',async t=>{
 const f=await stepsHttpFixture(t),claim=await f.signed(f.a,{deadline:f.now()+180000});
 const submit=()=>f.call(stepsPath+'grant',{headers:f.issueHeaders(),body:claim.body});
 // A not-yet-valid proof cannot be issued immediately. Simulate delayed
 // delivery after its signed deadline enters the allowed 60s window.
 assert.equal((await submit()).status,401);
 assert.equal((await f.call(stepsPath+'release',{headers:f.nativeHeaders(claim.token),body:{}})).status,200);
 const before=await f.activity.feed(f.a.user);
 f.advance(150000);
 assert.equal((await submit()).status,409);
 assert.deepEqual(await f.activity.feed(f.a.user),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM activity_background_grants').get().n,0);
});
