// Invoked by the existing disposable D1 integration smoke. All session data,
// provider endpoints, credentials and observations are synthetic. No live
// ingress, service bindings, staging account, or remote D1 is used.
import assert from 'node:assert/strict';
import {createRequire,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {authStore} from '../standalone/auth-store.ts';
import {digest} from '../standalone/crypto.ts';
import {activityStore} from '../lib/activity-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {syntheticStepsOperator} from './steps-operator-fixture.mjs';

// Distinct synthetic provider origin. Miniflare egress never reaches the network.
const STEPS_PROJECT='https://syntheticstepslababc.supabase.co';

const require=createRequire(import.meta.url),fromWrangler=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare}=fromWrangler('miniflare'),{build}=fromWrangler('esbuild');
const origin='https://doctorcoach-steps-lab.dr-tamireilam.workers.dev';
const issuer=STEPS_PROJECT+'/auth/v1',encryptionKey=Buffer.alloc(32,12).toString('base64');
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const module=(path,contents)=>({type:'ESModule',path,contents});

export async function stepsOperatorServiceSmoke(db,closeDatabase,databaseId,d1Persist){
 const tokens={},claimsByToken=new Map();
 const seedProvider={issuer,async authenticate(token){return claimsByToken.get(token)??null;}};
 const auth=authStore(db,seedProvider,{legacyIssuer:'doctorcoach:steps-lab',origin,encryptionKey,allowNewAccounts:true,reservedEmails:[]});
 const activity=activityStore(db),encoder=await syntheticStepsOperator(origin);
 async function account(platform,active=true){
  const at=Math.floor(Date.now()/1000),subject=crypto.randomUUID(),email=subject+'@example.test',sessionId=crypto.randomUUID();
  const payload={iss:issuer,aud:'authenticated',role:'authenticated',is_anonymous:false,sub:subject,session_id:sessionId,exp:at+600,iat:at,amr:[{method:'otp',timestamp:at}]};
  const token=[encode({alg:'ES256'}),encode(payload),'syntheticSignature'].join('.');
  claimsByToken.set(token,{claims:{issuer,subject,authenticatedAt:at*1000,expiresAt:(at+600)*1000},email});
  tokens[token]={active,user:{id:subject,email,is_anonymous:false,email_confirmed_at:new Date(at*1000).toISOString()}};
  const {sid}=await auth.acceptOAuth({access_token:token,refresh_token:'synthetic-unused-refresh',expires_at:(at+600)*1000});
  const user=await auth.register(sid);
  if(!platform)return {sid,user};
  for(const id of ['terms','privacy','health','team'])await db.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').bind(crypto.randomUUID(),user.userId,id,CONSENT_REVISION,'2026-01-01').run();
  const connection=(await activity.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform,timezone:'UTC'})).connection;
  await db.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").bind(connection.id).run();
  const source=(await activity.feed(user)).connection,proof=await auth.bindStepsSession(sid);
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const input={connectionId:source.id,generation:source.generation,version:source.version,revision:source.revision,platform,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),expiresAt:Date.now()+120000};
  const {fingerprint}=await encoder.approve(proof,input);
  return {sid,user,source,observation:{platform,handoff:encoder.handoff(proof,input),observedFingerprint:fingerprint,confirmedLive:true}};
 }
 const operator=await account(),a=await account('healthkit'),b=await account('health_connect'),revoked=await account('healthkit'),loggedOut=await account('health_connect'),providerDenied=await account('healthkit',false),browserA=await account('healthkit'),browserB=await account('health_connect');
 // Preserve the real D1 file across runtime restart; no shared JS ceremony.
 await closeDatabase();
 const bundle=await build({entryPoints:[fileURLToPath(new URL('../standalone/steps-operator-service.ts',import.meta.url))],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,external:['cloudflare:workers']});
 const serviceModule=module('service.js',bundle.outputFiles[0].text);
 async function ingressModule(file){
  const result=await build({entryPoints:[fileURLToPath(new URL('../standalone/'+file,import.meta.url))],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false});
  return module(file+'.js',result.outputFiles[0].text);
 }
 const participantIngress=await ingressModule('steps-participant-ingress.ts'),operatorIngress=await ingressModule('steps-independent-operator-ingress.ts');
 const labRouter=await ingressModule('steps-lab-router.ts');
 const signerSource=module('signer-core.js',stripTypeScriptTypes(readFileSync(new URL('../standalone/steps-operator-signer.ts',import.meta.url),'utf8')));
 const signerPair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const publicJwk=await crypto.subtle.exportKey('jwk',signerPair.publicKey),privateJwk=await crypto.subtle.exportKey('jwk',signerPair.privateKey);
 const signer=module('signer.js',`
 import {WorkerEntrypoint} from 'cloudflare:workers';
 import {privateStepsOperatorSigner} from './signer-core.js';
 let service;
 export class IndependentSigner extends WorkerEntrypoint{
  async signApproval(bytes){
   if(!service)service=(async()=>privateStepsOperatorSigner({isolatedLab:true,enabled:true,origin:this.env.AUDIENCE,
    publicKey:this.env.PUBLIC_KEY,privateKey:await crypto.subtle.importKey('jwk',this.env.SYNTHETIC_PRIVATE_KEY,{name:'ECDSA',namedCurve:'P-256'},false,['sign'])}))();
   return (await service).signApproval(bytes);
  }
 }
 export default {fetch(){return new Response('Not found',{status:404})}};
 `);
 // The broker's real supabaseProvider runs against this synthetic egress
 // worker. Unknown hosts, paths and tokens fail closed, with no internet path.
 const authModule=module('synthetic-auth.js',`
 export default {fetch(request,env){
  const url=new URL(request.url),token=(request.headers.get('Authorization')??'').replace(/^Bearer /,'');
  const value=env.SYNTHETIC_TOKENS[token];
  if(url.origin!==env.ISSUER||!value||request.headers.get('apikey')!=='sb_publishable_synthetic')return new Response('Denied',{status:401});
  if(url.pathname==='/auth/v1/user'&&request.method==='GET')return Response.json(value.user);
  if(url.pathname==='/rest/v1/rpc/doctorcoach_staging_session_active'&&request.method==='POST')return Response.json(value.active);
  return new Response('Not found',{status:404});
 }};
 `);
 // A separate synthetic frontend for each role; callers cross real private
 // named RPC bindings. This request–cookie mapping is ONLY a test fixture.
 const caller=module('caller.js',`
 export default {async fetch(request,env){
  try{
   const p=await request.json(),path=new URL(request.url).pathname;
   if(path==='/open')return Response.json(await env.ROLE.open(p.sid,p.platform,p.confirmed));
   if(path==='/cancel')return Response.json(await env.ROLE.cancel(p.sid,p.code));
   if(path==='/approve')return Response.json(await env.ROLE.approve(p.sid,p.code,p.observation));
   return new Response('Not found',{status:404});
  }catch{return Response.json({ok:false,status:404});}
 }};
 `);
 const compatibilityDate='2026-05-01';
 const bindings={DC_DEPLOYMENT_ENV:'isolated-staging',DC_STEPS_LAB_ONLY:'true',DC_STEPS_BACKGROUND_API_ENABLED:'true',DC_STEPS_OPERATOR_SERVICE_ENABLED:'true',
  DC_AUTH_ORIGIN:origin,DC_SUPABASE_URL:STEPS_PROJECT,DC_STEPS_LAB_IDENTITY_ORIGIN:STEPS_PROJECT,DC_NEW_ACCOUNTS_ENABLED:'false',DC_SUPABASE_PUBLIC_KEY:'sb_publishable_synthetic',
  DC_SESSION_KEY:encryptionKey,DC_LEGACY_ISSUER:'doctorcoach:steps-lab',DC_LEGACY_BRIDGE_ENABLED:'false',
  DOCTORCOACH_BILLING_MODE:'manual',DC_USER_MANAGEMENT_ENABLED:'false',
  DC_STEPS_OPERATOR_OWNER_ID:operator.user.userId,DC_STEPS_OPERATOR_PUBLIC_JWK:JSON.stringify(publicJwk)};
 const role=(name,entrypoint,target='synthetic-operator-service')=>({name,compatibilityDate,modules:[caller],serviceBindings:{ROLE:{name:target,entrypoint}}});
 const ingressBindings={DC_DEPLOYMENT_ENV:'isolated-staging',DC_STEPS_LAB_ONLY:'true',DC_AUTH_ORIGIN:origin,DC_STEPS_BACKGROUND_API_ENABLED:'true',
  DC_STEPS_OPERATOR_SERVICE_ENABLED:'true',DC_STEPS_REVIEW_INGRESS_ENABLED:'true',DC_STEPS_REVIEW_UI_ENABLED:'true',STEPS_REVIEW_RATE_SECRET:Buffer.alloc(32,47).toString('base64')};
 const rateDatabaseId='33333333-3333-4333-8333-333333333333'; // disposable rate-only DB, not the app/identity DB
 assert.notEqual(rateDatabaseId,databaseId);
 const ingress=(name,role,enabled=true,rateBinding=rateDatabaseId)=>({name,compatibilityDate,modules:[role==='participant'?participantIngress:operatorIngress],
  bindings:{...ingressBindings,DC_STEPS_REVIEW_INGRESS_ENABLED:String(enabled)},d1Databases:{STEPS_REVIEW_RATE_DB:rateBinding},
  serviceBindings:role==='participant'?{PARTICIPANT_REVIEW:{name:'synthetic-operator-service',entrypoint:'StepsParticipantReview'}}:
   {OPERATOR_REVIEW:{name:'synthetic-operator-service',entrypoint:'StepsIndependentOperator'}}});
 // Miniflare's host-side worker proxy rejects arbitrary Origin headers.
 // This synthetic-only relay constructs the browser-shaped request INSIDE
 // workerd and crosses a real service binding to the actual ingress Worker.
 const browserRelay=module('browser-relay.js',`
 export default {async fetch(r,env){
  const p=await r.json();
  return env.TARGET.fetch(new Request(p.url,{method:p.method??'POST',headers:p.headers,...(p.body===undefined?{}:{body:p.body})}));
 }};
 `);
 const relay=(name,target)=>({name:'synthetic-relay-'+name,compatibilityDate,modules:[browserRelay],serviceBindings:{TARGET:target}});
 // The front door has only these three HTTP service bindings. The
 // synthetic application fallback intentionally has no role RPC binding.
 const routerBindings={DC_DEPLOYMENT_ENV:'isolated-staging',DC_STEPS_LAB_ONLY:'true',DC_AUTH_ORIGIN:origin,
  DC_STEPS_LAB_ROUTER_ENABLED:'true',DC_STEPS_BACKGROUND_API_ENABLED:'true',DC_STEPS_OPERATOR_SERVICE_ENABLED:'true',
  DC_STEPS_REVIEW_INGRESS_ENABLED:'true',DC_STEPS_REVIEW_UI_ENABLED:'true'};
 const router=(name,enabled)=>({name,compatibilityDate,modules:[labRouter],bindings:{...routerBindings,DC_STEPS_LAB_ROUTER_ENABLED:String(enabled)},
  serviceBindings:{STEPS_LAB_APP:'synthetic-app-fallback',STEPS_PARTICIPANT_INGRESS:'synthetic-browser-participant',
   STEPS_OPERATOR_INGRESS:'synthetic-browser-operator'}});
 const options={d1Persist,workers:[
  relay('browser-router','synthetic-lab-router'),relay('router-disabled','synthetic-lab-router-disabled'),
  router('synthetic-lab-router',true),router('synthetic-lab-router-disabled',false),
  {name:'synthetic-app-fallback',compatibilityDate,modules:[module('app-fallback.js',`
   export default {fetch(){return new Response('synthetic app fallback',{status:418})}};
  `)]},
  relay('browser-participant','synthetic-browser-participant'),relay('browser-operator','synthetic-browser-operator'),relay('browser-disabled','synthetic-browser-disabled'),relay('browser-misbound','synthetic-browser-misbound'),
  ingress('synthetic-browser-participant','participant'),ingress('synthetic-browser-operator','operator'),ingress('synthetic-browser-disabled','participant',false),
  ingress('synthetic-browser-misbound','participant',true,databaseId),
  role('synthetic-participant','StepsParticipantReview'),
  role('synthetic-operator','StepsIndependentOperator'),
  role('synthetic-disabled','StepsParticipantReview','synthetic-disabled-service'),
  role('synthetic-production','StepsParticipantReview','synthetic-production-service'),
  role('synthetic-misconfigured','StepsParticipantReview','synthetic-misconfigured-service'),
  role('synthetic-shared-lab','StepsParticipantReview','synthetic-shared-lab-service'),
  {name:'synthetic-operator-service',compatibilityDate,modules:[serviceModule],bindings,d1Databases:{DB:databaseId},
   durableObjects:{STEPS_REVIEW_BROKER:'StepsReviewBroker'},serviceBindings:{STEPS_OPERATOR_SIGNER:{name:'synthetic-private-signer',entrypoint:'IndependentSigner'}},outboundService:'synthetic-auth-egress'},
  {name:'synthetic-disabled-service',compatibilityDate,modules:[serviceModule],bindings:{...bindings,DC_STEPS_OPERATOR_SERVICE_ENABLED:'false'}},
  {name:'synthetic-production-service',compatibilityDate,modules:[serviceModule],bindings:{...bindings,DC_DEPLOYMENT_ENV:'production'}},
  {name:'synthetic-misconfigured-service',compatibilityDate,modules:[serviceModule],bindings:{...bindings,DC_AUTH_ORIGIN:'https://not-the-isolated-staging.example.test'}},
  {name:'synthetic-shared-lab-service',compatibilityDate,modules:[serviceModule],bindings:{...bindings,DC_STEPS_LAB_ONLY:'false',DC_AUTH_ORIGIN:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev'}},
  {name:'synthetic-auth-egress',compatibilityDate,modules:[authModule],bindings:{SYNTHETIC_TOKENS:tokens,ISSUER:STEPS_PROJECT}},
  {name:'synthetic-private-signer',compatibilityDate,modules:[signer,signerSource],bindings:{AUDIENCE:origin,PUBLIC_KEY:publicJwk,SYNTHETIC_PRIVATE_KEY:privateJwk}}
 ]};
 let mf=new Miniflare(options);
 try{
  // Independently initialize exactly the dedicated rate-only schema. The
  // original app D1 receives neither this table nor any role rate counters.
  const rateDbInitial=await mf.getD1Database('STEPS_REVIEW_RATE_DB','synthetic-browser-participant');
  await rateDbInitial.prepare(readFileSync(new URL('../standalone/steps-review-rate/0001_rate_only.sql',import.meta.url),'utf8')).run();
  assert.equal((await rateDbInitial.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('dc_auth_limits','dc_identity_principals','activity_step_days')").first()).n,0);
  const appDbInitial=await mf.getD1Database('DB','synthetic-operator-service');
  assert.equal((await appDbInitial.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='dc_steps_review_limits'").first()).n,0);
  async function call(role,path,payload){
   const worker=await mf.getWorker('synthetic-'+role);
   const response=await worker.fetch('https://synthetic.test'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   assert.equal(response.status,200);
   return response.json();
  }
  const open=(who,confirmed=true,role='participant')=>call(role,'/open',{sid:who.sid,platform:who.source?.platform??'healthkit',confirmed});
  const cancel=(who,code)=>call('participant','/cancel',{sid:who.sid,code});
  const approve=(who,invite,observation,role='operator')=>call(role,'/approve',{sid:who.sid,code:invite,observation});
  const no=async(p,status)=>assert.deepEqual(await p,{ok:false,status});
  const invited=async(who)=>{const result=await open(who);assert.equal(result.ok,true);assert.deepEqual(Object.keys(result.receipt).sort(),['code','expiresAt']);assert.match(result.receipt.code,/^dcstepreview_[a-f0-9]{64}$/);return result.receipt.code;};
  const counts=async(who)=>{
   const local=await mf.getD1Database('DB','synthetic-operator-service');
   const owner=who.user.userId;
   const row=await local.prepare('SELECT (SELECT COUNT(*) FROM activity_steps_enrollments WHERE owner_id=?) pins,(SELECT COUNT(*) FROM activity_background_grants WHERE owner_id=?) grants,(SELECT COUNT(*) FROM activity_step_days WHERE owner_id=?) days').bind(owner,owner,owner).first();
   return row;
  };
  const noData={pins:0,grants:0,days:0};
  for(const name of ['synthetic-operator-service','synthetic-private-signer']){
   const w=await mf.getWorker(name);assert.equal((await w.fetch('https://synthetic.test/')).status,404);
  }
  await no(open(a,true,'disabled'),404);
  await no(open(a,true,'production'),404);
  await no(open(a,true,'misconfigured'),404);
  await no(open(a,true,'shared-lab'),404);
  await no(open(a,false),400);
  await no(open(a,true,'operator'),404);
  await no(open(operator),401);
  await no(open(providerDenied),401);
  const code=await invited(a);
  await no(open(a),409);
  await no(cancel(b,code),401);
  await no(approve(b,code,a.observation),401);
  await no(approve(operator,code,a.observation,'participant'),404);
  await no(approve(operator,code,{...a.observation,ownerId:b.user.userId}),400);
  assert.deepEqual(await cancel(a,code),{ok:true,receipt:{cancelled:true}});
  await no(approve(operator,code,a.observation),401);
  assert.deepEqual(await counts(a),noData);
  const invalid=await invited(a);
  await no(approve(operator,invalid,b.observation),401);
  await no(approve(operator,invalid,a.observation),401);
  assert.deepEqual(await counts(a),noData);
  const revokedCode=await invited(revoked);
  const reviewDb=await mf.getD1Database('DB','synthetic-operator-service');
  await reviewDb.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").bind(revoked.user.userId).run();
  await no(approve(operator,revokedCode,revoked.observation),409);
  assert.deepEqual(await counts(revoked),noData);
  const logoutCode=await invited(loggedOut);
  await reviewDb.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=?').bind(Date.now(),await digest(loggedOut.sid)).run();
  await no(approve(operator,logoutCode,loggedOut.observation),401);
  await no(open(loggedOut),401);
  assert.deepEqual(await counts(loggedOut),noData);
  const active=await invited(a),other=await invited(b);
  const results=await Promise.all([approve(operator,active,a.observation),approve(operator,active,a.observation)]);
  assert.deepEqual(results.map(r=>r.ok).sort(),[false,true]);
  const approved=results.find(r=>r.ok);
  assert.deepEqual(Object.keys(approved.receipt).sort(),['approved','expiresAt','version']);
  assert.equal(approved.receipt.approved,true);assert.equal(approved.receipt.version,a.source.version+1);
  assert.deepEqual(await counts(a),{pins:1,grants:0,days:0});
  assert.deepEqual(await counts(b),noData);
  // Eviction/restart loses a pending invitation rather than reconstructing it
  // from session, owner or handoff. The completed pin remains in actual D1.
  await mf.dispose();mf=new Miniflare(options);
  await no(approve(operator,other,b.observation),401);
  assert.deepEqual(await counts(b),noData);
  assert.deepEqual(await counts(a),{pins:1,grants:0,days:0});
  const fresh=await invited(b),approvedB=await approve(operator,fresh,b.observation);
  assert.equal(approvedB.ok,true);
  assert.deepEqual(await counts(b),{pins:1,grants:0,days:0});
  assert.deepEqual(await counts(a),{pins:1,grants:0,days:0});
  // Actual distinct browser-ingress Workers, not the direct RPC fixture.
  // Workerd requests use artificial browser headers solely for synthetic tests.
  async function browser(role,who,op,body,changed={},workerName='browser-router'){
   const w=await mf.getWorker('synthetic-relay-'+workerName);
   return w.fetch('https://synthetic.test/relay',{method:'POST',body:JSON.stringify({url:origin+'/api/steps-review/'+role+'/'+op,
    headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',
     'x-dc-steps-review':'1','cookie':'__Host-dc_session='+who.sid,...changed},body:JSON.stringify(body)})});
  }
  // Same-origin front door's real workerd service dispatch, without
 // reading/writing the rate DB on reject or GET. The application must
 // never receive reserved review paths.
 const routerRelay=await mf.getWorker('synthetic-relay-browser-router');
 const rout=(url,method='GET',headers={})=>routerRelay.fetch('https://synthetic.test/relay',{method:'POST',
  body:JSON.stringify({url,method,headers})});
 const cookie={cookie:'__Host-dc_session='+browserA.sid};
 const appAnswer=await rout(origin+'/api/activity');
 assert.equal(appAnswer.status,418);assert.equal(await appAnswer.text(),'synthetic app fallback');
 for(const path of ['/api/steps-review/participant/bad','/api/%73teps-review/participant/open','/api/steps-review/operator/open',
  '/steps-review/operator/xx','/steps-review/participant/en?code=synthetic']){
  const r=await rout(origin+path,'GET',cookie);assert.equal(r.status,404,path);assert.equal(r.headers.get('cache-control'),'no-store');
 }
 assert.equal((await rout('https://wrong.example.test/api/activity')).status,404);
 const pPage=await rout(origin+'/steps-review/participant/he','GET',cookie);
 assert.equal(pPage.status,200);assert.match(await pPage.text(),/<html lang="he" dir="rtl">/);
 const oPage=await rout(origin+'/steps-review/operator/en','GET',{cookie:'__Host-dc_session='+operator.sid});
 assert.equal(oPage.status,200);assert.match(await oPage.text(),/<html lang="en" dir="ltr">/);
 const routedRateDb=await mf.getD1Database('STEPS_REVIEW_RATE_DB','synthetic-browser-participant');
 assert.equal((await routedRateDb.prepare('SELECT COUNT(*) n FROM dc_steps_review_limits').first()).n,0);
 const openBody={confirmed:true,platform:'healthkit'};
 assert.equal((await browser('participant',browserA,'open',openBody,{},'router-disabled')).status,404);
 console.log('PASS actual same-origin LAB front-door service bindings: exact paths, app fallback, no reserved fallback, disabled/wrong origin denial, Hebrew/English pages and no GET rate writes.');
  assert.equal((await browser('participant',browserA,'open',openBody,{},'browser-disabled')).status,404);
  // Even with correct flags, binding the role ingress to the application DB
  // instead of the separately initialized rate DB must deny before role RPC.
  assert.equal((await browser('participant',browserA,'open',openBody,{},'browser-misbound')).status,503);
  const mainDb=await mf.getD1Database('DB','synthetic-operator-service');
  assert.equal((await mainDb.prepare("SELECT COUNT(*) AS n FROM dc_auth_limits WHERE id>='review-' AND id<'review.'").first()).n,0);
  assert.equal((await mainDb.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='dc_steps_review_limits'").first()).n,0);
  // A non-app extra table or schema object must also fail closed. Test
  // actual D1 metadata and an actual ingress request, not only SQLite mocks.
  const isolatedRateDb=await mf.getD1Database('STEPS_REVIEW_RATE_DB','synthetic-browser-participant');
  for(const [create,drop] of [
   ['CREATE TABLE synthetic_unrelated_records(value INTEGER)','DROP TABLE synthetic_unrelated_records'],
   ['CREATE VIEW synthetic_unrelated_view AS SELECT id FROM dc_steps_review_limits','DROP VIEW synthetic_unrelated_view'],
   ['CREATE INDEX synthetic_unexpected_index ON dc_steps_review_limits(window_start)','DROP INDEX synthetic_unexpected_index'],
  ]){
   await isolatedRateDb.prepare(create).run();
   assert.equal((await browser('participant',browserA,'open',openBody)).status,503,create);
   assert.equal((await isolatedRateDb.prepare('SELECT COUNT(*) AS n FROM dc_steps_review_limits').first()).n,0);
   assert.deepEqual(await counts(browserA),noData);
   await isolatedRateDb.prepare(drop).run();
  }
  // The expected table and autoindex alone are insufficient if its DDL
  // has drifted. A fresh malformed rate table with the same object names
  // must fail before any counter or private role RPC.
  await isolatedRateDb.prepare('DROP TABLE dc_steps_review_limits').run();
  await isolatedRateDb.prepare('CREATE TABLE dc_steps_review_limits(id TEXT PRIMARY KEY NOT NULL,window_start INTEGER NOT NULL,count INTEGER NOT NULL)').run();
  assert.equal((await browser('participant',browserA,'open',openBody)).status,503);
  assert.equal((await isolatedRateDb.prepare('SELECT COUNT(*) AS n FROM dc_steps_review_limits').first()).n,0);
  assert.deepEqual(await counts(browserA),noData);
  await isolatedRateDb.prepare('DROP TABLE dc_steps_review_limits').run();
  await isolatedRateDb.prepare(readFileSync(new URL('../standalone/steps-review-rate/0001_rate_only.sql',import.meta.url),'utf8')).run();
  assert.equal((await browser('participant',browserA,'open',openBody,{origin:'https://evil.example.test'})).status,403);
  assert.equal((await browser('participant',browserA,'open',openBody,{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await browser('participant',browserA,'open',openBody,{cookie:'__Host-dc_session='+browserA.sid+'; __Host-dc_session='+browserB.sid})).status,401);
  assert.equal((await browser('participant',browserA,'open',{...openBody,sid:browserB.sid})).status,400);
  assert.equal((await browser('operator',operator,'open',openBody)).status,404);
  assert.deepEqual(await counts(browserA),noData);assert.deepEqual(await counts(browserB),noData);
  const opened=await browser('participant',browserA,'open',openBody);
  assert.equal(opened.status,200);assert.equal(opened.headers.get('cache-control'),'no-store');assert.equal(opened.headers.get('access-control-allow-origin'),null);
  const invite=(await opened.json()).code;
  assert.equal((await browser('participant',browserB,'cancel',{code:invite})).status,401);
  const approval={code:invite,observation:browserA.observation};
  assert.equal((await browser('operator',browserB,'approve',approval)).status,401);
  const browserApproved=await browser('operator',operator,'approve',approval);
  assert.equal(browserApproved.status,200);assert.deepEqual(Object.keys(await browserApproved.json()).sort(),['approved','expiresAt','version']);
  assert.deepEqual(await counts(browserA),{pins:1,grants:0,days:0});assert.deepEqual(await counts(browserB),noData);
  const androidOpen=await browser('participant',browserB,'open',{confirmed:true,platform:'health_connect'});assert.equal(androidOpen.status,200);
  const androidCode=(await androidOpen.json()).code;
  assert.equal((await browser('participant',browserB,'cancel',{code:androidCode})).status,200);
  assert.equal((await browser('operator',operator,'approve',{code:androidCode,observation:browserB.observation})).status,401);
  // browserA consumed two participant attempts (including rejected injected
  // sid); concurrent malformed requests must share the same durable counter.
  const burst=await Promise.all(Array.from({length:10},()=>browser('participant',browserA,'open',{confirmed:false,platform:'healthkit'})));
  assert.deepEqual(burst.map(r=>r.status).sort(),[...Array(8).fill(400),429,429]);
  assert.equal((await browser('participant',browserA,'cancel',{code:invite})).status,429);
  const rateDb=await mf.getD1Database('STEPS_REVIEW_RATE_DB','synthetic-browser-participant');
  const rateRows=(await rateDb.prepare("SELECT id,count FROM dc_steps_review_limits WHERE id>='review-' AND id<'review.'").all()).results;
  assert.ok(rateRows.some(r=>/^review-participant-session:[a-f0-9]{64}$/.test(r.id)&&r.count===11));
  assert.ok(rateRows.every(r=>!r.id.includes(browserA.sid)&&!r.id.includes(browserB.sid)&&!r.id.includes(operator.sid)&&!r.id.includes(invite)));
  assert.deepEqual(await counts(browserA),{pins:1,grants:0,days:0});assert.deepEqual(await counts(browserB),noData);
  // Force an exact synthetic global saturation (without flooding a provider).
  // An independent role must not be throttled; expired windows reset.
  await rateDb.prepare("UPDATE dc_steps_review_limits SET count=60 WHERE id='review-participant-global'").run();
  assert.equal((await browser('participant',browserB,'open',{confirmed:false,platform:'health_connect'})).status,429);
  assert.equal((await browser('operator',operator,'approve',{code:'invalid',observation:browserB.observation})).status,400);
  await rateDb.prepare("UPDATE dc_steps_review_limits SET window_start=? WHERE id>='review-participant-' AND id<'review-participant.'").bind(Date.now()-61000).run();
  assert.equal((await browser('participant',browserA,'open',{confirmed:false,platform:'healthkit'})).status,400);
  const global=await rateDb.prepare("SELECT count FROM dc_steps_review_limits WHERE id='review-participant-global'").first();
  assert.equal(global.count,1);
  console.log('PASS actual separate same-origin role ingress Workers: CSRF, role/owner isolation, one-use approval/cancel, strict no-store receipts, real separate rate-only D1, misbound app DB, unexpected schema objects and mismatched table definition denied, concurrent session/global limits and expiry reset, no raw session or health data.');
  // A previously authenticated operator cannot approve after logout.
  const postLogout=await invited(a),restartedDb=await mf.getD1Database('DB','synthetic-operator-service');
  await restartedDb.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=?').bind(Date.now(),await digest(operator.sid)).run();
  await no(approve(operator,postLogout,a.observation),401);
  assert.equal((await browser('operator',operator,'approve',{code:postLogout,observation:a.observation})).status,401);
  assert.deepEqual(await cancel(a,postLogout),{ok:true,receipt:{cancelled:true}});
  assert.deepEqual(await counts(a),{pins:1,grants:0,days:0});
  console.log('PASS actual private role RPC + shared volatile Durable Object + isolated signer RPC + real local D1: gates, role/owner/provider isolation, cancel, replay, consent change, both session logout paths, one winner, restart fail-closed, both platform pins, zero grants/steps.');
 }finally{await mf.dispose();}
}
