import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {platform} from './platform-db.mjs';
import {authGateway,sessionCookie} from '../standalone/gateway.ts';
const schema=await readFile(new URL('../standalone/migrations/0001_identity.sql',import.meta.url),'utf8');
const migration=await readFile(new URL('../standalone/migrations/0002_user_management.sql',import.meta.url),'utf8');
async function fixture(t){const f=platform(t);f.sql.exec(schema);f.sql.exec(migration);f.sql.exec(await readFile(new URL('../standalone/migrations/0003_trainee_guidance.sql',import.meta.url),'utf8'));const now=Date.now(),issuer='https://synthetic.test/auth/v1',origin='https://synthetic.test',proofs=new Map();
 const provider={issuer,async authenticate(token){return proofs.get(token)??null;},async refresh(){throw Error('not needed');},async logout(){},async send(){},async verify(){throw Error('not needed');}};
 const gateway=authGateway(f.db,provider,{origin,legacyIssuer:'synthetic-old',encryptionKey:Buffer.alloc(32,8).toString('base64'),allowNewAccounts:true,reservedEmails:[],userManagementEnabled:true});
 async function add(id,grant){const token=id+'-token';proofs.set(token,{claims:{issuer,subject:id,authenticatedAt:now,expiresAt:now+3600000},email:id+'@example.test'});const login=await gateway.store.acceptOAuth({access_token:token,refresh_token:'synthetic',expires_at:now+3600000}),user=await gateway.store.register(login.sid);if(grant)f.sql.prepare("UPDATE dc_managed_users SET approval='approved' WHERE user_id=?").run(user.userId);if(grant)f.sql.prepare('INSERT INTO dc_management_grants VALUES(?,?,?,0)').run(user.userId,grant,user.userId);return {...user,sid:login.sid};}
 const owner=await add('owner','owner'),secretary=await add('secretary','secretary'),regular=await add('regular');
 const api=(u,path='/api/user-management',body,headers={})=>gateway.handle(new Request(origin+path,{method:body?'POST':'GET',headers:{cookie:sessionCookie+'='+u.sid,origin,'content-type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})}),async req=>Response.json({forwarded:true,user:req.headers.get('oai-authenticated-user-id')}));return {...f,owner,secretary,regular,api};}
test('gateway rejects forged identity headers, unauthorized IDs, self-role updates and cross-origin mutations',async t=>{const f=await fixture(t);assert.equal((await f.api(f.regular,'/api/user-management',undefined,{'oai-authenticated-user-id':f.owner.userId})).status,403);assert.equal((await f.api(f.owner,'/api/user-management',{action:'update'},{origin:'https://evil.test'})).status,403);assert.equal((await f.api(f.regular,'/api/user-management',{action:'update',userId:f.owner.userId})).status,403);assert.equal((await f.api(f.owner)).status,200);});
test('disabled accounts are blocked on existing sessions, and secretary never forwards clinical or legacy admin API calls',async t=>{const f=await fixture(t);for(const path of ['/api/care/team?client=someone','/api/documents','/api/messages','/api/admin/services'])assert.equal((await f.api(f.secretary,path)).status,403,path);assert.equal((await f.api(f.secretary)).status,200);f.sql.prepare("UPDATE dc_managed_users SET status='inactive' WHERE user_id=?").run(f.regular.userId);assert.equal((await f.api(f.regular,'/api/training')).status,403);assert.equal((await f.api(f.regular,'/api/media/private-id')).status,403);});
test('legacy staff mutation endpoint cannot bypass the confirmed management workflow',async t=>{const f=await fixture(t);assert.equal((await f.api(f.owner,'/api/care/team',{action:'staff',role:'clinician'})).status,403);});

test('UID secretary forwards only the redacted appointment API and cannot configure Calendar',async t=>{const f=await fixture(t);assert.equal((await f.api(f.secretary,'/api/appointments?manage=1')).status,200);assert.equal((await f.api(f.secretary,'/api/google-calendar')).status,403);});

test('gateway distinguishes loss of workspace access from a single forbidden action',async t=>{
 const f=await fixture(t);
 const header='X-DC-Workspace-Restricted';
 const forbidden=await f.api(f.regular,'/api/user-management');
 assert.equal(forbidden.status,403);
 assert.equal(forbidden.headers.get(header),null);
 const allowed=await f.api(f.regular,'/api/training',{action:'set'});
 assert.equal(allowed.status,200);
 assert.equal(allowed.headers.get(header),null);
 f.sql.prepare("UPDATE dc_managed_users SET status='inactive' WHERE user_id=?").run(f.regular.userId);
 for(const user of [f.regular,f.secretary]){
  const response=await f.api(user,'/api/training',{action:'set'});
  assert.equal(response.status,403);
  assert.equal(response.headers.get(header),'1');
  assert.equal(response.headers.get('cache-control'),'no-store');
 }
});
