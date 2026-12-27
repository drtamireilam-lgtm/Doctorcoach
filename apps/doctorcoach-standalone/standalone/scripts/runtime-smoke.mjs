import {detectImportColumns,extractImportRows,finalizeImport} from '../../lib/program-import.ts';
import {programItemsForWrite} from '../../lib/custom-exercise-types.ts';
// Built standalone Worker + local D1/R2. All provider traffic is synthetic.
// This script cannot send email, access production or deploy anything.
import {fileURLToPath} from 'node:url';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import {signLink} from '../crypto.ts';
import {googleCalendarStore} from '../../lib/google-calendar.ts';
import {themePresets} from '../../lib/advanced-theme.ts';
import {consents,CONSENT_REVISION} from '../../lib/intake.ts';
import {runtimeFixture} from './fixtures/runtime-fixture.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const origin='https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev',project='https://auth.example.test';
const legacyKeys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const legacyPrivate=await crypto.subtle.exportKey('jwk',legacyKeys.privateKey);
const legacyPublic=await crypto.subtle.exportKey('jwk',legacyKeys.publicKey);
async function modules(dir){const result=[];for(const entry of await readdir(dir,{withFileTypes:true})){const full=path.join(dir,entry.name);if(entry.isDirectory())result.push(...await modules(full));else if(/\.m?js$/.test(entry.name))result.push({type:'ESModule',path:full});}return result;}
const entries=await modules(path.join(root,'dist/server'));
entries.sort((a,b)=>a.path===path.join(root,'dist/server/index.js')?-1:b.path===path.join(root,'dist/server/index.js')?1:a.path.localeCompare(b.path));
// Every outbound call stays inside the service-bound synthetic provider Worker.
const runtimeOptions={modules:entries,modulesRoot:path.join(root,'dist/server'),compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{DC_AUTH_ORIGIN:origin,DC_SUPABASE_URL:project,DC_SUPABASE_PUBLIC_KEY:'sb_publishable_synthetic',DC_SESSION_KEY:Buffer.alloc(32,7).toString('base64'),DC_LEGACY_ISSUER:'sites:synthetic-old',DC_NEW_ACCOUNTS_ENABLED:'true',DC_LEGACY_PUBLIC_JWK:JSON.stringify(legacyPublic),DOCTORCOACH_ADMIN_EMAILS:'doctor@example.test',DOCTORCOACH_CLINICIAN_EMAILS:'doctor@example.test'}};
const {mf,control,providerFetch}=await runtimeFixture(runtimeOptions);
const providerState=()=>control('state');
const subjectFor=async email=>{const {subject}=await control('identity',{email});assert.ok(subject);return subject;};

try{
 const db=await mf.getD1Database('DB','runtime-app'),bucket=await mf.getR2Bucket('BUCKET','runtime-app');
 const migrations=(await readdir(path.join(root,'drizzle'))).filter(x=>/^\d.*\.sql$/.test(x)).sort();
 const sqlLine=sql=>sql.replaceAll('--> statement-breakpoint','').split('\n').filter(x=>!x.trim().startsWith('--')).join(' ');
 for(const name of migrations)await db.exec(sqlLine(await readFile(path.join(root,'drizzle',name),'utf8')));
 await db.exec(sqlLine(await readFile(path.join(root,'standalone/migrations/0001_identity.sql'),'utf8')));
 let cookies='';
 const request=async(url,body,headers={},method=body?'POST':'GET')=>{
  const r=await mf.dispatchFetch(origin+url,{method,headers:{...(body?{origin,'Content-Type':'application/json'}:{}),cookie:cookies,...headers},body:body?JSON.stringify(body):undefined});
  for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0],key=pair.split('=')[0];cookies=cookies.split('; ').filter(x=>x&&!x.startsWith(key+'=')).concat(pair).join('; ');}
  return r;
 };
 const json=async(url,body,method)=>{const r=await request(url,body,{},method),value=await r.json();assert.equal(r.status,200,url+': '+JSON.stringify(value));return value;};
 assert.equal((await request('/auth/signin')).status,200);
 assert.equal((await (await request('/api/account',undefined,{'oai-authenticated-user-id':'doctor','oai-authenticated-user-email':'doctor@example.test'})).json()).signedIn,false);
 assert.equal((await request('/api/preferences/appearance')).status,401);
 assert.equal((await request('/api/progress/monthly')).status,401);
 const legacySignOut=await request('/api/training/bootstrap');
 assert.equal(legacySignOut.status,401);
 assert.ok((await legacySignOut.json()).error);
 const statusOnly={'X-DC-Empty-401':'1'};
 async function checkSignOut(response){
  assert.equal(response.status,401);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal((await response.arrayBuffer()).byteLength,0,'avoid buffering a 401 body in WebKit');
  assert.equal(response.headers.get('content-length'),'0','empty denial must not be a compressed chunked stream');
 }
 await checkSignOut(await request('/api/training/bootstrap',undefined,statusOnly));
 assert.ok((await (await request('/api/progress/monthly',undefined,statusOnly)).json()).error);
 const initialSend=await json('/auth/send',{email:'first@example.test'});
 const pending=await json('/auth/pending',{});
 assert.equal(pending.pending,true);assert.equal(pending.email,'first@example.test');
 assert.ok(pending.resendAt>Date.now());
 assert.ok(initialSend.challengeContext);
 assert.equal(pending.challengeContext,initialSend.challengeContext);
 assert.equal((await request('/auth/verify',{code:'999999',challengeContext:pending.challengeContext})).status,401);
 const firstOffer=await json('/auth/verify',{code:'123456',challengeContext:pending.challengeContext});
 assert.equal(firstOffer.linked,false);
 assert.equal(firstOffer.email,'first@example.test');
 assert.match(firstOffer.registrationContext,/^[a-f0-9]{64}$/);
 assert.deepEqual(await json('/auth/pending',{}),{pending:false});
 await json('/auth/register',{confirmed:true,registrationContext:firstOffer.registrationContext});
 const firstCookies=cookies,account=await json('/api/account');
 const initialAppearance=await json('/api/preferences/appearance');
 assert.equal(initialAppearance.appearance,null);assert.equal(initialAppearance.version,0);assert.match(initialAppearance.ownerId,/^dc:/);
 assert.equal((await request('/api/preferences/appearance',{appearance:{mode:'dark',palette:'blue'},version:0,expectedOwnerId:'forged-other'})).status,409);
 const appearanceResponse=await request('/api/preferences/appearance',{appearance:{mode:'light',palette:'pink'},version:0,expectedOwnerId:initialAppearance.ownerId,userId:'forged-other'});
 assert.equal(appearanceResponse.status,200);assert.match(appearanceResponse.headers.get('cache-control'),/no-store/);
 assert.deepEqual((await json('/api/preferences/appearance')).appearance,{mode:'light',palette:'pink'});
 assert.equal((await request('/api/preferences/appearance',{appearance:{mode:'dark',palette:'blue'},version:0})).status,409);
 assert.equal((await request('/api/preferences/appearance',{appearance:{mode:'dark',palette:'green'},version:1},{origin:'https://foreign.example.test'})).status,403);
 assert.equal(account.signedIn,true);assert.equal(account.canManageServices,false);assert.equal(account.careRole,null);assert.ok((await providerState()).refreshCount>=1);
 const owner=(await db.prepare('SELECT principal_id FROM dc_identity_aliases WHERE subject=?').bind(await subjectFor('first@example.test')).first()).principal_id;
 assert.equal(initialAppearance.ownerId,owner);
 // Actual HTTP persistence for every named preset; provider identities remain synthetic.
 let appearanceVersion=1;
 for(const preset of themePresets){
  const saved=await json('/api/preferences/appearance',{appearance:preset.appearance,version:appearanceVersion,expectedOwnerId:owner});appearanceVersion=saved.version;
  const loaded=await json('/api/preferences/appearance');assert.equal(loaded.ownerId,owner);assert.deepEqual(loaded.appearance,preset.appearance);
 }
 await json('/api/preferences/appearance',{appearance:{mode:'light',palette:'pink'},version:appearanceVersion,expectedOwnerId:owner});
 console.log('PASS: all configured premium themes persisted through built HTTP owner-scoped preferences. This is not browser visual QA.');

 const at=new Date().toISOString(),revision=CONSENT_REVISION;
 // The newly registered trainee must complete the real onboarding API, rather
 // than being silently seeded as ready. A separate synthetic entitlement follows.
 const initialIntake=await json('/api/onboarding');assert.equal(initialIntake.intake,null);assert.equal(initialIntake.firstWeek.ownerId,owner);
 assert.equal((await request('/api/training',{requestId:randomUUID(),before:0})).status,403);
 const consentChoices=Object.fromEntries(consents.map(c=>[c.id,c.required||c.id==='media']));
 const intakePayload={expectedOwnerId:initialIntake.firstWeek.ownerId,answers:{name:'Synthetic trainee',phone:'0500000000',care_path:'independent',current_injury:'no',red_flags:['none'],age:35,medical_history:['אין מחלות רקע משמעותיות'],training_frequency:'3–4',training_style:['Powerlifting'],specific_goals:['העלאת כוח']},version:0,complete:true,consents:consentChoices,consentRevision:revision,teamEmails:[],teamGrants:[]};
 for(const expectedOwnerId of [undefined,'synthetic-other']){
  assert.equal((await request('/api/onboarding',{...intakePayload,expectedOwnerId})).status,403);
 }
 assert.deepEqual(await json('/api/onboarding'),initialIntake);
 assert.equal((await request('/api/onboarding',{...intakePayload,consents:{...consentChoices,health:false}})).status,400);
 assert.equal((await json('/api/onboarding')).intake,null);
 const completedIntake=await json('/api/onboarding',intakePayload);
 assert.equal(completedIntake.intake.completed,true);assert.equal(completedIntake.trainingBlocked,false);assert.equal(completedIntake.intake.version,1);
 assert.equal((await request('/api/onboarding',intakePayload)).status,409);
 assert.equal((await json('/api/onboarding')).intake.answers.name,'Synthetic trainee');
 console.log('PASS: built HTTP registered trainee, required consent, real onboarding completion, stale revision denial and training precondition.');
 await db.prepare("INSERT INTO training_access(user_id,mode,self_until,updated_at) VALUES(?,'self',?,?)").bind(owner,new Date(Date.now()+86400000).toISOString(),at).run();
 const firstOccurrence=randomUUID(),secondOccurrence=randomUUID();
 await json('/api/program',{occurrenceId:firstOccurrence,exerciseId:'goblet',sets:2,reps:5,weight:100,targetRpe:8,effortScale:'rir',unit:'reps',notes:'',side:'left',warmupSets:[{amount:10,weight:20},{amount:5,weight:60}]});
 await json('/api/program',{occurrenceId:secondOccurrence,exerciseId:'goblet',sets:3,reps:6,weight:80,targetRpe:9,effortScale:'rpe',unit:'reps',notes:''});
 // Built API checks: calendar stays private, scheduling never creates a session.
 const calendarDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const calendarUrl='/api/training-calendar?from='+calendarDay+'&to='+calendarDay;
 const calendarPayload={action:'schedule',day:calendarDay,version:0,kind:'workout',dayId:'1',planMode:'self',programId:null,reminder:true,expectedOwnerId:owner};
 assert.equal((await request('/api/training-calendar',{...calendarPayload,expectedOwnerId:'wrong-account'})).status,409);
 assert.equal((await json(calendarUrl)).entries.length,0);
 await json('/api/training-calendar',calendarPayload);
 const calendarHttp=await request(calendarUrl);assert.equal(calendarHttp.status,200);assert.match(calendarHttp.headers.get('cache-control'),/no-store/);
 const calendarLoaded=await calendarHttp.json();assert.equal(calendarLoaded.entries.length,1);assert.equal(calendarLoaded.entries[0].reminder,true);
 assert.equal(calendarLoaded.actual.length,0);assert.equal((await request('/api/training-calendar',calendarPayload)).status,409);
 const removePlan={action:'delete',day:calendarDay,version:1,entryId:calendarLoaded.entries[0].id,confirmed:true,expectedOwnerId:owner};
 await json('/api/training-calendar',removePlan);
 await json('/api/training-calendar',{...calendarPayload,kind:'rest',dayId:null,reminder:false});
 const replacementPlan=(await json(calendarUrl)).entries[0];
 assert.notEqual(replacementPlan.id,removePlan.entryId);
 assert.equal(replacementPlan.version,removePlan.version);
 assert.equal((await request('/api/training-calendar',removePlan)).status,409,'old tab must not remove the replacement');
 assert.deepEqual((await json(calendarUrl)).entries,[replacementPlan]);
 await json('/api/training-calendar',{...removePlan,entryId:replacementPlan.id});
 assert.equal((await json(calendarUrl)).entries.length,0);
 console.log('PASS: built calendar HTTP owner binding, persistence, no-store, stale replacement conflict and confirmed deletion.');

 await json('/api/program',{occurrenceId:randomUUID(),exerciseId:'leg-press',sets:2,reps:10,weight:105*.45359237,load:{sourceValue:105,sourceUnit:'lb',basis:'total'},unit:'reps',notes:''});
 await json('/api/program',{occurrenceId:randomUUID(),exerciseId:'adduction',sets:2,reps:10,weight:135*.45359237,load:{sourceValue:135,sourceUnit:'lb',basis:'per-side'},unit:'reps',notes:''});
 const loadProgram=await json('/api/program');assert.equal(loadProgram.items.length,4);assert.equal(loadProgram.items[2].load.sourceValue,105);assert.equal(loadProgram.items[2].weight,105*.45359237);
 await json('/api/program',loadProgram.items[2]);assert.equal((await json('/api/program')).items[2].weight,105*.45359237);
 const bootstrapHttp=await request('/api/training/bootstrap?client=forged-other');
 assert.equal(bootstrapHttp.status,200);assert.match(bootstrapHttp.headers.get('cache-control'),/private, no-store/);
 assert.match(bootstrapHttp.headers.get('server-timing'),/dc-auth;dur=[\d.]+, dc-training-read;dur=[\d.]+/);
 const bootstrap=await bootstrapHttp.json();assert.equal(bootstrap.feed.ownerId,owner);
 assert.deepEqual(bootstrap.program,await json('/api/program'));assert.deepEqual(bootstrap.feed,await json('/api/training'));
 assert.deepEqual(bootstrap.logs,(await json('/api/logs')).logs);assert.deepEqual(bootstrap.favorites,(await json('/api/favorites')).favorites);
 console.log('PERFORMANCE: four authenticated read responses match one owner-scoped uncached bootstrap',bootstrapHttp.headers.get('server-timing'));
 for(const path of ['/api/program','/api/logs','/api/favorites']){
  const read=await request(path,undefined,{'X-DC-Training-Owner':'other-synthetic'});
  assert.equal(read.status,200);
  assert.equal(read.headers.get('X-DC-Training-Owner'),encodeURIComponent(owner));
  assert.match(read.headers.get('cache-control'),/private, no-store/);
 }
 console.log('PASS: all split training reads identify the authenticated owner and ignore client-supplied identity.');
 const currentOwner={'X-DC-Training-Owner':encodeURIComponent(owner)};
 assert.equal((await request('/api/program',loadProgram.items[2],currentOwner,'POST')).status,200);
 // A stale tab still displays a different synthetic account. Use the valid
 // current cookie and verify rejection before any mutation or session lookup.
 const staleOwner={'X-DC-Training-Owner':'other-synthetic'};
 for(const [url,method,payload] of [
  ['/api/favorites','PUT',{exerciseId:'goblet',favorite:true}],
  ['/api/program','POST',loadProgram.items[0]],
  ['/api/program','DELETE',{exerciseId:'goblet',occurrenceId:firstOccurrence}],
  ['/api/program','PATCH',{mode:'fixed',version:bootstrap.program.workoutPreference.version}],
  ['/api/training','POST',{requestId:randomUUID(),before:0}],
  ['/api/training','PATCH',{action:'cancel',id:'unrelated',version:1}],
  ['/api/training/corrections','PATCH',{sessionId:'unrelated',version:1}],
 ]){
  const denied=await request(url,payload,staleOwner,method);
  assert.equal(denied.status,401,method+' '+url+' must reject an account change');
  assert.match(denied.headers.get('cache-control'),/no-store/);
  assert.deepEqual(Object.keys(await denied.json()),['error']);
  await checkSignOut(await request(url,payload,{...staleOwner,...statusOnly},method));
 }
 const checked=await json('/api/training/bootstrap');
 assert.deepEqual(checked.favorites,bootstrap.favorites);
 assert.deepEqual(checked.feed,bootstrap.feed);
 assert.deepEqual(checked.program.items,bootstrap.program.items);
 assert.deepEqual(checked.program.workoutPreference,bootstrap.program.workoutPreference);
 console.log('PASS: stale training owner rejected before all seven writes and original account state unchanged.');
 // Smart Exercise 15: an isolated cancelled synthetic workout keeps the existing
 // completed-workout assertions unchanged. Test the built HTTP path and actual D1.
 let swapSession=(await json('/api/training',{requestId:randomUUID(),before:0})).session;
 const swapUrl='/api/training/alternatives?session='+swapSession.id+'&exercise=goblet&occurrence='+firstOccurrence;
 let eligibility=await request(swapUrl);assert.equal(eligibility.status,200);assert.match(eligibility.headers.get('cache-control'),/no-store/);
 assert.equal((await eligibility.json()).allowed,true);
 const swapRequest={action:'swap',id:swapSession.id,version:swapSession.version,exerciseId:'goblet',occurrenceId:firstOccurrence,replacementId:'bench',reason:'equipment-busy',confirmed:true};
 const savedSwapCookies=cookies;cookies='';assert.equal((await request(swapUrl)).status,401);cookies=savedSwapCookies;
 assert.equal((await request('/api/training',{...swapRequest,confirmed:false},{},'PATCH')).status,400);
 swapSession=(await json('/api/training',swapRequest,'PATCH')).session;
 const swapped=swapSession.items.find(i=>i.occurrenceId===firstOccurrence);
 assert.equal(swapped.exerciseId,'bench');assert.equal(swapped.prescription.exerciseId,'goblet');assert.equal(swapped.weightUnspecified,true);
 assert.equal(swapped.swapReason,'equipment-busy');assert.equal(swapped.results.length,2);assert.deepEqual(swapped.warmupResults,[]);
 assert.equal((await request('/api/training',swapRequest,{},'PATCH')).status,409);
 await json('/api/training',{action:'cancel',id:swapSession.id,version:swapSession.version},'PATCH');
 console.log('PASS: built Smart Exercise HTTP eligibility, authentication, explicit selection, version conflicts, exact occurrence, retained prescription and cleared load.');
 let session=(await json('/api/training',{requestId:randomUUID(),before:0})).session;
 assert.equal(session.plannedSets,9);assert.equal(session.items[2].load.sourceUnit,'lb');assert.equal(session.items[3].load.basis,'per-side');
 assert.notEqual(session.items[0].occurrenceId,session.items[1].occurrenceId);
 assert.equal(session.items[0].side,'left');assert.equal(session.items[0].warmupResults.length,2);assert.equal(session.items[1].warmupResults?.length??0,0);
 assert.equal(session.items[0].prescription.sets,2);assert.equal(session.items[0].prescribedPosition,0);
 session=(await json('/api/training',{action:'addSet',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence},'PATCH')).session;
 assert.equal(session.plannedSets,10);assert.equal(session.items[0].sets,3);assert.equal(session.items[0].targetRpes[2],null);
 session=(await json('/api/training',{action:'removeSet',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence},'PATCH')).session;
 assert.equal(session.plannedSets,9);assert.equal(session.items[0].prescription.sets,2);
 session=(await json('/api/training',{action:'moveExercise',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence,direction:1},'PATCH')).session;
 assert.equal(session.items[1].occurrenceId,firstOccurrence);assert.equal(session.items[1].prescribedPosition,0);
 session=(await json('/api/training',{action:'moveExercise',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence,direction:-1},'PATCH')).session;
 const warmupVersion=session.version;
 session=(await json('/api/training',{action:'warmupSet',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence,setIndex:0,done:true,amount:10,weight:20},'PATCH')).session;
 assert.equal(session.completedSets,0);assert.equal(session.items[0].results[0].done,false);assert.equal(session.items[0].warmupResults[0].done,true);
 assert.equal((await request('/api/training',{action:'warmupSet',id:session.id,version:warmupVersion,exerciseId:'goblet',occurrenceId:firstOccurrence,setIndex:0,done:true,amount:10,weight:30},{},'PATCH')).status,409);
 session=(await json('/api/training',{action:'set',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence,setIndex:0,done:true,amount:5,weight:100,actualRpe:6},'PATCH')).session;
 session=(await json('/api/training',{action:'nextLoad',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence,setIndex:0,step:2.5},'PATCH')).session;
 assert.equal(session.items[0].results[1].weight,105);
 assert.equal(session.items[1].results[1].weight,80);assert.equal(session.items[1].results[0].done,false);
 session=(await json('/api/training',{action:'set',id:session.id,version:session.version,exerciseId:'goblet',occurrenceId:firstOccurrence,setIndex:1,done:true,amount:5,weight:105,actualRpe:8},'PATCH')).session;
 session=(await json('/api/training',{action:'finish',id:session.id,version:session.version,after:0},'PATCH')).session;
 assert.equal((await json('/api/training')).history[0].id,session.id);
 assert.equal((await json('/api/training')).history[0].items[0].warmupResults[0].weight,20);
 assert.equal((await json('/api/training')).stats.sets,2,'Embedded warmups do not count as work sets');
 assert.equal((await json('/api/training')).ownerId,owner,'Device recovery receives only the authenticated canonical owner');
 assert.equal((await json('/api/program')).items[0].effortScale,'rir');
 // Completed live-set corrections preserve workout origin, time and all other saved fields.
 const completedBefore=structuredClone(session);
 const liveCorrection={sessionId:session.id,version:session.version,requestId:randomUUID(),exerciseId:'goblet',occurrenceId:firstOccurrence,setIndex:0,amount:6,weight:101.6,actualRpe:7.5};
 assert.equal((await request('/api/training/corrections',liveCorrection,{origin:'https://foreign.example.test'},'PATCH')).status,403);
 const liveResponse=await request('/api/training/corrections',liveCorrection,{},'PATCH');
 assert.equal(liveResponse.status,200);assert.match(liveResponse.headers.get('cache-control'),/no-store/);
 session=await liveResponse.json();
 assert.equal(session.items[0].results[0].weight,101.6);assert.equal(session.items[0].results[0].amount,6);
 assert.equal(session.startedAt,completedBefore.startedAt);assert.equal(session.finishedAt,completedBefore.finishedAt);
 assert.equal(session.retrospective,null);assert.equal(session.completedSets,completedBefore.completedSets);
 assert.deepEqual(session.items[0].warmupResults,completedBefore.items[0].warmupResults);
 assert.deepEqual(session.items[0].prescription,completedBefore.items[0].prescription);
 assert.equal((await json('/api/training/corrections',liveCorrection,'PATCH')).version,session.version);
 assert.equal((await json('/api/training/corrections?session='+session.id)).session.id,session.id);
 assert.equal((await request('/api/training/corrections',{...liveCorrection,weight:102},{},'PATCH')).status,409);
 // Real authenticated HTTP path for retrospective creation and owner-only correction.
 assert.equal((await request('/api/training/retrospective',undefined,{...currentOwner,origin:'https://foreign.example.test'},'PATCH')).status,403);
 const retroPayload={requestId:randomUUID(),version:0,source:'free',date:'2026-10-20',time:'19:45',durationMinutes:null,before:null,after:null,note:'',exercises:[{id:randomUUID(),exerciseId:'goblet',name:'',sets:[{done:true,amount:8,weight:33.125,actualRpe:7}]}]};
 for(const headers of [staleOwner,{}])for(const method of ['GET','PUT','POST','PATCH']){
  const denied=await request('/api/training/retrospective',method==='GET'?undefined:retroPayload,headers,method);
  assert.equal(denied.status,401);
  assert.match(denied.headers.get('cache-control'),/private, no-store/);
  assert.equal(denied.headers.has('X-DC-Training-Owner'),false);
 }
 assert.equal((await db.prepare('SELECT count(*) AS n FROM retrospective_workout_drafts WHERE owner_id=?').bind(owner).first()).n,0);
 assert.equal((await db.prepare('SELECT count(*) AS n FROM training_sessions WHERE id=?').bind(retroPayload.requestId).first()).n,0);
 const retroJson=async(url,body,method)=>{
  const response=await request(url,body,currentOwner,method);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('X-DC-Training-Owner'),encodeURIComponent(owner));
  return response.json();
 };
 const retro=await retroJson('/api/training/retrospective',retroPayload);
 const retroContext=await retroJson('/api/training/retrospective?session='+retro.id);
 const retroEdit={...retroContext.draft,date:'2026-10-21',time:'00:30',note:'Synthetic correction'};
 retroEdit.exercises[0].sets[0].weight=35.5;
 const retroResponse=await request('/api/training/retrospective',retroEdit,currentOwner,'PATCH');
 assert.equal(retroResponse.status,200);assert.match(retroResponse.headers.get('cache-control'),/no-store/);
 const correctedRetro=await retroResponse.json();
 assert.equal(correctedRetro.id,retro.id);assert.equal(correctedRetro.startedAt,'2026-10-20T21:30:00.000Z');
 assert.equal(correctedRetro.retrospective.recordedAt,retro.retrospective.recordedAt);
 assert.equal(correctedRetro.items[0].results[0].weight,35.5);
 assert.equal((await retroJson('/api/training/retrospective',retroEdit,'PATCH')).version,correctedRetro.version);
 assert.equal((await db.prepare('SELECT count(*) AS n FROM retrospective_workout_revisions WHERE session_id=?').bind(retro.id).first()).n,1);
 assert.equal((await request('/api/training/retrospective',{...retroEdit,note:'stale'},currentOwner,'PATCH')).status,409);
 const monthResponse=await request('/api/progress/monthly?month=2026-10');
 assert.equal(monthResponse.status,200);assert.match(monthResponse.headers.get('cache-control'),/no-store/);
 const month=await monthResponse.json();assert.equal(month.ownerId,owner);assert.equal(month.current.workouts,1);
 assert.equal(month.current.workingSets,1);assert.equal(month.current.volumeKg,284);assert.equal(month.current.effortReports,1);
 assert.equal((await request('/api/progress/monthly?month=2026-13')).status,400);
 assert.equal((await request('/api/progress/monthly?month=2026-10&client=other')).status,403);
 const video=randomUUID(),videoKey='preserved/private/video',videoBytes=new Uint8Array([0,255,1,2,3,0,4]);
 await db.prepare("INSERT INTO media_assets(id,owner_id,kind,exercise_id,caption,mime,bytes,object_key,status,published,created_at) VALUES(?,?,'review','goblet','','video/mp4',?,?,'ready',0,?)").bind(video,owner,videoBytes.length,videoKey,at).run();
 await bucket.put(videoKey,videoBytes,{httpMetadata:{contentType:'video/mp4'},customMetadata:{fixture:'private'}});
 let download=await request('/api/media/'+video);assert.equal(download.status,200);assert.deepEqual(new Uint8Array(await download.arrayBuffer()),videoBytes);assert.equal(download.headers.get('cache-control'),'private, no-store');
 const document=randomUUID(),docKey='preserved/private/report',pdf=new TextEncoder().encode('%PDF-1.4\nSynthetic private report');
 await db.prepare("INSERT INTO private_documents(id,client_id,uploader_id,uploader_name,purpose,channel,category,filename,mime,bytes,object_key,status,created_at) VALUES(?,?,?,'Synthetic','medical','','other','report.pdf','application/pdf',?,?,'ready',?)").bind(document,owner,owner,pdf.length,docKey,at).run();
 await bucket.put(docKey,pdf,{httpMetadata:{contentType:'application/pdf'},customMetadata:{fixture:'private'}});
 download=await request('/api/documents/'+document);assert.equal(download.status,200);assert.deepEqual(new Uint8Array(await download.arrayBuffer()),pdf);
 cookies='';const secondSend=await json('/auth/send',{email:'second@example.test'});
 assert.equal((await request('/auth/send',{email:'first@example.test',challengeContext:initialSend.challengeContext})).status,412);
 assert.equal((await request('/auth/verify',{code:'123456',challengeContext:initialSend.challengeContext})).status,412);
 assert.equal((await json('/auth/pending',{})).challengeContext,secondSend.challengeContext);
 const secondOffer=await json('/auth/verify',{code:'123456',challengeContext:secondSend.challengeContext});
 async function verifyEmail(email){
  const {challengeContext}=await json('/auth/send',{email});
  await json('/auth/verify',{code:'123456',challengeContext});
 }
 assert.equal((await request('/auth/register',{confirmed:true,registrationContext:firstOffer.registrationContext})).status,412);
 assert.equal((await json('/auth/status',{})).linked,false);
 await json('/auth/register',{confirmed:true,registrationContext:secondOffer.registrationContext});
 assert.equal((await json('/api/training')).stats.total,0);
 const secondFeedOwner=(await json('/api/training')).ownerId;
 assert.notEqual(secondFeedOwner,owner);
 const secondTrainingOwner={'X-DC-Training-Owner':encodeURIComponent(secondFeedOwner)};
 assert.equal((await request('/api/training/retrospective',undefined,currentOwner)).status,401);
 assert.equal((await request('/api/training/corrections?session='+session.id)).status,404);
 assert.ok([403,404].includes((await request('/api/training/corrections',liveCorrection,{},'PATCH')).status));
 assert.equal((await request('/api/training/retrospective?session='+retro.id,undefined,secondTrainingOwner)).status,404);
 assert.equal((await json('/api/progress/monthly?month=2026-10')).current.workouts,0);
 assert.ok([403,404].includes((await request('/api/training/retrospective',retroEdit,secondTrainingOwner,'PATCH')).status));
 const secondAppearance=await json('/api/preferences/appearance?userId=forged-other');
 assert.equal(secondAppearance.appearance,null);assert.equal(secondAppearance.version,0);assert.notEqual(secondAppearance.ownerId,initialAppearance.ownerId);
 assert.ok([403,404].includes((await request('/api/media/'+video)).status));
 assert.ok([403,404].includes((await request('/api/documents/'+document)).status));
 assert.ok([403,404].includes((await request('/api/training',{action:'finish',id:session.id,version:session.version,after:0},{},'PATCH')).status));

 // Verify the real built routes with independently signed legacy ownership and
 // two separate coach/client pairs. All rows and signing keys are ephemeral.
 const secondOwner=(await db.prepare('SELECT principal_id FROM dc_identity_aliases WHERE subject=?').bind(await subjectFor('second@example.test')).first()).principal_id;
 assert.equal(secondAppearance.ownerId,secondOwner);
 const secondCookies=cookies;
 const foreignBootstrap=await json('/api/training/bootstrap?client='+encodeURIComponent(owner));assert.equal(foreignBootstrap.feed.ownerId,secondOwner);assert.deepEqual(foreignBootstrap.program.items,[]);assert.deepEqual(foreignBootstrap.feed.history,[]);
 for(const id of [owner,secondOwner]){
  await db.prepare("INSERT INTO care_profiles(user_id,name,goal,experience,equipment,days,medical_json,updated_at) VALUES(?,'Synthetic trainee','Strength','Beginner','Weights',3,?,?) ON CONFLICT(user_id) DO UPDATE SET medical_json=excluded.medical_json").bind(id,JSON.stringify({medicalHistory:'SYNTHETIC MEDICAL SECRET'}),at).run();
  for(const consent of ['terms','privacy','health','team','media'])await db.prepare('INSERT OR IGNORE INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').bind('runtime-'+id+'-'+consent,id,consent,revision,at).run();
 }
 const linkedLogin=async(email,principal)=>{
  cookies='';await verifyEmail(email);
  assert.equal((await request('/auth/register',{confirmed:true,registrationContext:(await json('/auth/status',{})).registrationContext})).status,409,'staff email cannot self-register');
  const time=Date.now(),proof=await signLink({iss:'sites:synthetic-old',aud:origin,sub:principal,target:await subjectFor(email),email,nonce:randomUUID()+randomUUID(),iat:time,exp:time+300000},legacyPrivate);
  await json('/auth/link/inspect',{proof});await json('/auth/link',{proof,confirmed:true});
  assert.equal((await request('/auth/link',{proof,confirmed:true})).status,409,'link proof cannot be replayed');
  return cookies;
 };
 for(const email of ['coach-a@example.test','coach-b@example.test'])await db.prepare("INSERT INTO care_staff(email,name,role,active,updated_at) VALUES(?,?,'coach',1,?)").bind(email,email,at).run();
 const coachACookies=await linkedLogin('coach-a@example.test','legacy-coach-a');
 const coachBCookies=await linkedLogin('coach-b@example.test','legacy-coach-b');
 const doctorCookies=await linkedLogin('doctor@example.test','legacy-doctor');
 await db.prepare("INSERT INTO care_staff(email,name,role,active,updated_at) VALUES('dietitian@example.test','Synthetic dietitian','dietitian',1,?)").bind(at).run();
 const dietitianCookies=await linkedLogin('dietitian@example.test','legacy-dietitian');
 const connect=async(clientId,email,medical=0)=>db.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,created_at,scope) VALUES(?,?,?,?,0,?,'care')").bind(randomUUID(),clientId,email,medical,at).run();
 await connect(owner,'coach-a@example.test');await connect(secondOwner,'coach-b@example.test');await connect(owner,'doctor@example.test',1);
 await connect(owner,'dietitian@example.test');
 await db.prepare("UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email='dietitian@example.test'").bind(owner).run();
 await db.prepare("INSERT INTO care_notes(id,client_id,author_id,author_name,kind,content,shared,created_at) VALUES(?,?,'legacy-doctor','Synthetic doctor','medical','SYNTHETIC PRIVATE NOTE',0,?)").bind(randomUUID(),owner,at).run();
 cookies=doctorCookies;
 assert.equal((await json('/api/account')).canManageServices,true);
 assert.equal((await json('/api/care/team?client='+encodeURIComponent(owner))).canViewMedical,true);
 assert.equal((await request('/api/documents/'+document)).status,200);
 const timelineUrl='/api/medical-timeline?client='+encodeURIComponent(owner),doctorTimeline=await request(timelineUrl);assert.equal(doctorTimeline.status,200);assert.match(doctorTimeline.headers.get('cache-control'),/no-store/);const timeline=await doctorTimeline.json();
 assert.equal(timeline.clientId,owner);assert.ok(timeline.events.some(e=>e.recordId===document&&e.kind==='document_upload'));assert.ok(!JSON.stringify(timeline).includes('SYNTHETIC PRIVATE NOTE'));
 cookies=firstCookies;const personalTimeline=await json('/api/medical-timeline');assert.deepEqual(personalTimeline.events,timeline.events);
 cookies=coachACookies;assert.equal((await request(timelineUrl)).status,403);
 console.log('PASS: built D1 medical timeline, bounded compound groups, owner and clinician scope, no private notes, coach denial.');
 cookies=dietitianCookies;
 assert.equal((await json('/api/account')).careRole,'dietitian');
 const nutritionView=await json('/api/care/team?client='+encodeURIComponent(owner));
 assert.equal(nutritionView.canViewNutrition,true);assert.equal(nutritionView.canViewMedical,false);
 assert.ok(!JSON.stringify(nutritionView).includes('SYNTHETIC MEDICAL SECRET'));
 assert.ok(!JSON.stringify(nutritionView).includes('SYNTHETIC PRIVATE NOTE'));
 assert.equal((await request('/api/wellness?client='+encodeURIComponent(owner))).status,200);
 assert.equal((await request('/api/wellness?client='+encodeURIComponent(secondOwner))).status,403);
 assert.equal((await request('/api/documents/'+document)).status,403);
 await db.prepare("UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email='dietitian@example.test'").bind(owner).run();
 assert.equal((await request('/api/wellness?client='+encodeURIComponent(owner))).status,403);
 console.log('PASS: built HTTP dietitian nutrition scope, medical redaction, cross-trainee denial and immediate revocation.');
 cookies=coachACookies;
 assert.equal((await json('/api/account')).careRole,'coach');
 const cyclePayload={action:'save',clientId:owner,id:randomUUID(),title:'Synthetic eight week cycle',startDay:'2026-11-29',version:0,blocks:[{id:randomUUID(),title:'Volume',weeks:4,focus:'volume',notes:'Synthetic private block',items:[{exerciseId:'bench',sets:3,reps:8,unit:'reps',weight:20,notes:'',targetRpe:7,dayId:'1'}],programId:null},{id:randomUUID(),title:'Strength',weeks:4,focus:'strength',notes:'',items:[],programId:null}]};
 const cycleCreated=await json('/api/program-cycles',cyclePayload);assert.equal(cycleCreated.cycle.version,1);
 const cycleUrl='/api/program-cycles?client='+encodeURIComponent(owner)+'&cycle='+cyclePayload.id;
 const cycleRead=await request(cycleUrl);assert.equal(cycleRead.status,200);assert.match(cycleRead.headers.get('cache-control'),/no-store/);
 assert.equal((await cycleRead.json()).cycle.blocks[0].items[0].sets,3);
 assert.equal((await json('/api/program-cycles?client='+encodeURIComponent(owner))).cycles[0].weeks,8);
 assert.equal((await request('/api/program-cycles',cyclePayload)).status,409);
 cookies=coachBCookies;assert.equal((await request(cycleUrl)).status,403);
 cookies=firstCookies;assert.equal((await request(cycleUrl)).status,403);
 cookies=coachACookies;assert.equal((await json('/api/program-cycles',{...cycleCreated.cycle,action:'save',clientId:owner,title:'Updated synthetic cycle'})).cycle.version,2);
 console.log('PASS: built HTTP private multi-week cycle persisted, compare scope, version conflict and no-store. Synthetic data only.');
 const roster=await json('/api/care/team');assert.deepEqual(roster.clients.map(c=>c.userId),[owner]);
 const visible=await json('/api/care/team?client='+encodeURIComponent(owner));
 assert.equal(visible.canViewMedical,false);assert.equal(Object.hasOwn(visible.profile,'medical'),false);
 assert.ok(!JSON.stringify(visible).includes('SYNTHETIC MEDICAL SECRET'));assert.ok(!JSON.stringify(visible).includes('SYNTHETIC PRIVATE NOTE'));
 assert.equal((await request('/api/media/'+video)).status,200);
 assert.equal((await request('/api/documents/'+document)).status,403);
 assert.equal((await request('/api/care/team',{action:'staff',email:'rogue@example.test',name:'Rogue',role:'clinician',active:true})).status,403);
 const coachHistory=JSON.stringify(await json('/api/progress?client='+encodeURIComponent(owner)));
 assert.ok(coachHistory.length>0);
 for(const [viewer,target] of [[coachACookies,secondOwner],[coachBCookies,owner]]){
  cookies=viewer;
  assert.equal((await request('/api/care/team?client='+encodeURIComponent(target))).status,403);
  assert.equal((await request('/api/progress?client='+encodeURIComponent(target))).status,403);
  for(const action of ['note','assign'])assert.equal((await request('/api/care/team',{action,clientId:target,id:randomUUID(),kind:'training',content:'Forbidden',shared:true,title:'Forbidden program',items:[]})).status,403);
 }
 cookies=coachBCookies;assert.equal((await request('/api/media/'+video)).status,403);
 cookies=secondCookies;assert.equal((await request('/api/care/team')).status,403);
 cookies=coachACookies;
 await db.prepare("UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email='coach-a@example.test'").bind(owner).run();
 assert.equal((await request('/api/media/'+video)).status,403);
 assert.equal((await request('/api/care/team?client='+encodeURIComponent(owner))).status,403);
 assert.equal((await request('/api/progress?client='+encodeURIComponent(owner))).status,403);
 cookies=firstCookies;assert.equal((await request('/api/media/'+video)).status,200);
 assert.equal((await json('/api/training')).history[0].id,session.id,'role/link tests preserve completed workout');
 console.log('PASS: built HTTP legacy account linking, replay denial, reserved staff registration denial, trainee/coach/doctor/admin roles, independent coach rosters, cross-coach read/write/progress denial, medical redaction, private media permissions and immediate revocation.');

 // Consultation lifecycle through built HTTP; all records and Google traffic remain synthetic.
 cookies=firstCookies;
 const appointmentOwner=(await json('/api/appointments')).ownerId;
 assert.equal(appointmentOwner,owner);
 cookies=secondCookies;
 const staleDraft={action:'create',expectedOwnerId:appointmentOwner,id:randomUUID(),serviceId:'medical-video',expectedPrice:30000,clientName:'SYNTHETIC STALE',preference:'Private draft'};
 assert.equal((await request('/api/appointments',staleDraft)).status,401);
 assert.equal(await db.prepare('SELECT id FROM care_appointments WHERE id=?').bind(staleDraft.id).first(),null);
 const makeConsultation=async()=>{cookies=firstCookies;return (await json('/api/appointments',{action:'create',expectedOwnerId:appointmentOwner,id:randomUUID(),serviceId:'medical-video',expectedPrice:30000,clientName:'SYNTHETIC CONSULTATION',preference:'SYNTHETIC PRIVATE PREFERENCE'})).appointment;};
 let consultation=await makeConsultation();assert.equal(consultation.state,'requested');
 cookies=coachACookies;assert.equal((await request('/api/appointments?manage=1&view=history')).status,403);
 cookies=doctorCookies;
 const activeVisits=await json('/api/appointments?manage=1&view=active');
 const visitViewer=activeVisits.viewerId;
 assert.equal(activeVisits.pendingCount,1);
 assert.equal(visitViewer,'legacy-doctor');
 assert.equal((await request('/api/appointments',{expectedViewerId:'legacy-coach-b',action:'cancel',id:consultation.id,version:consultation.version})).status,401);
 const staffSearch=async q=>request('/api/appointments?manage=1&view=active&search=1',undefined,{'X-DC-Search':new URLSearchParams({q}).toString()});
 assert.deepEqual((await (await staffSearch('synthetic consultation')).json()).appointments.map(a=>a.id),[consultation.id]);
 assert.deepEqual((await (await staffSearch('חיפוש ללא התאמה')).json()).appointments,[]);
 const approve=async(a,days)=>{cookies=doctorCookies;return json('/api/appointments',{expectedViewerId:visitViewer,action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+days*86400000).toISOString()});};
 let approval=await approve(consultation,20);consultation=approval.appointment;assert.equal(approval.calendarSync.status,'disabled');assert.equal(consultation.state,'scheduled');
 consultation=(await approve(consultation,21)).appointment;
 // The trainee must be able to reach an older scheduled visit even after many closures.
 await db.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<50)
   INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,created_at,updated_at)
   SELECT 'page-test-' || n,?,'Synthetic','medical-video','Synthetic','tamir',30,30000,'','cancelled',?,? FROM seq`)
   .bind(owner,consultation.startsAt,consultation.startsAt).run();
 cookies=firstCookies;
 const myVisits=await json('/api/appointments');
 assert.equal(myVisits.appointments[0].id,consultation.id);
 assert.equal(myVisits.appointments.length,50);assert.equal(myVisits.nextOffset,50);
 const olderVisits=await json('/api/appointments?offset=50');
 assert.equal(olderVisits.nextOffset,null);assert.equal(olderVisits.appointments.length,1);
 assert.equal(new Set([...myVisits.appointments,...olderVisits.appointments].map(a=>a.id)).size,51);
 assert.equal((await request('/api/appointments?offset=-1')).status,400);
 cookies=secondCookies;
 assert.deepEqual((await json('/api/appointments?offset=50')).appointments,[]);
 assert.equal((await json('/api/appointments')).nextOffset,null);
 await db.prepare("DELETE FROM care_appointments WHERE client_id=? AND id LIKE 'page-test-%'").bind(owner).run();
 cookies=doctorCookies;
 consultation=(await json('/api/appointments',{expectedViewerId:visitViewer,action:'cancel',id:consultation.id,version:consultation.version})).appointment;
 assert.equal(consultation.state,'cancelled');assert.equal((await json('/api/appointments?manage=1&view=history&status=cancelled&query=SYNTHETIC')).appointments.length,1);
 for(const action of ['complete','noShow']){
  let a=await makeConsultation();a=(await approve(a,22)).appointment;
  await db.prepare("UPDATE care_appointments SET starts_at='2000-01-01T10:00:00Z',ends_at='2000-01-01T10:30:00Z',staff_note='SYNTHETIC PRIVATE NOTE' WHERE id=?").bind(a.id).run();
  const before=await json('/api/appointments?manage=1&view=active');assert.equal(before.appointments.find(row=>row.id===a.id).state,'scheduled');
  a=(await json('/api/appointments',{expectedViewerId:visitViewer,action,id:a.id,version:a.version})).appointment;assert.equal(a.state,action==='complete'?'completed':'no_show');
  assert.ok(!(await json('/api/appointments?manage=1&view=active')).appointments.some(row=>row.id===a.id));
  assert.ok((await json('/api/appointments?manage=1&view=history&from=2000-01-01&to=2000-01-01')).appointments.some(row=>row.id===a.id));
 }
 // Synthetic history inserts also generate append-only audit rows.
 const transitions=await db.prepare(`SELECT COUNT(*) AS total,
    SUM(CASE WHEN appointment_id LIKE 'page-test-%' THEN 1 ELSE 0 END) AS seeded
    FROM appointment_status_history`).first();
 assert.equal(transitions.seeded,50);
 assert.equal(transitions.total-transitions.seeded,9);
 console.log('PASS: built HTTP consultations request, pending count, approval, disabled Calendar, reschedule, cancel, explicit completion/no-show, scoped history/date search, transition audit and coach denial.');

 // Smart Import 3: actual built API + local D1 only; these are synthetic rows, not the missing user workbook.
 const importSheet={name:'SYNTHETIC large import',rows:[['Exercise','Sets','Reps','Weight','RPE','Notes'],...Array.from({length:30},(_,i)=>['SYNTHETIC private import '+i,'2','8,10','24.75','7,7','x'.repeat(490)])].map(row=>row.map(value=>({value,formula:false})))};
 const importColumns=detectImportColumns(importSheet),importItems=finalizeImport(extractImportRows(importSheet,importColumns.header,importColumns.mapping));
 const writeItems=programItemsForWrite(importItems),importRequest=randomUUID(),importTitle='SYNTHETIC Smart Import 3';
 cookies=doctorCookies;const oldDraft=await json('/api/care/draft?client='+encodeURIComponent(owner));
 const importPayload={action:'save',clientId:owner,requestId:importRequest,title:importTitle,items:writeItems,version:oldDraft.version,revisionOf:null};assert.ok(JSON.stringify(importPayload).length>64000);
 const importedDraft=await json('/api/care/draft',importPayload);assert.deepEqual(importedDraft.draft.items,importItems);
 assert.deepEqual((await json('/api/care/draft?client='+encodeURIComponent(owner))).draft.items,importItems);
 const globalCustomCount=(await db.prepare('SELECT COUNT(*) n FROM custom_exercises').first()).n;
 await json('/api/care/team',{action:'assign',clientId:owner,id:importRequest,title:importTitle,items:writeItems,draftVersion:importedDraft.version});
 cookies=secondCookies;assert.ok(!JSON.stringify(await json('/api/program')).includes('SYNTHETIC private import'));
 cookies=firstCookies;assert.deepEqual((await json('/api/program')).items,importItems);
 let importedSession=(await json('/api/training',{requestId:randomUUID(),dayId:'1',before:0})).session;assert.equal(importedSession.items.length,30);assert.deepEqual(importedSession.items[0].results.map(s=>s.amount),[8,10]);assert.deepEqual(importedSession.items[0].targetRpes,[7,7]);
 importedSession=(await json('/api/training',{id:importedSession.id,version:importedSession.version,action:'set',exerciseId:importedSession.items[0].exerciseId,occurrenceId:importedSession.items[0].occurrenceId,setIndex:0,done:true,amount:8,weight:42.5,actualRpe:8},'PATCH')).session;
 const reloadedImport=(await json('/api/training')).active;assert.equal(reloadedImport.items[0].results[0].weight,42.5);assert.equal(reloadedImport.items[0].importSource.raw.weight,'24.75');
 await json('/api/training',{id:importedSession.id,version:importedSession.version,action:'finish',after:0},'PATCH');
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM custom_exercises').first()).n,globalCustomCount);
 console.log('PASS: built HTTP Smart Import 3 unknown exercises, over-64KB draft, reload, guarded assignment, cross-user isolation, per-set reps/RPE, manual weights and no global library inserts. Synthetic data only.');
 // Smart Coach 11.0: actual built, owner-scoped aggregate; seed past dates in
 // the isolated DB because the calendar API deliberately cannot rewrite history.
 const priorDay=new Date(Date.parse(calendarDay+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const coachCalendarId=randomUUID();
 await db.prepare("INSERT INTO training_calendar_entries(id,owner_id,day,kind,day_id,plan_mode,program_id,reminder,created_at,updated_at) VALUES(?,?,?,'workout','1','coached',?,1,?,?)").bind(coachCalendarId,owner,priorDay,importRequest,at,at).run();
 cookies=doctorCookies;
 const decisionUrl='/api/care/team?trainingDecisions=1&page=0',decisionResponse=await request(decisionUrl);
 assert.equal(decisionResponse.status,200);assert.match(decisionResponse.headers.get('cache-control'),/no-store/);
 const decisionPage=await decisionResponse.json(),doctorDecision=decisionPage.clients.find(c=>c.clientId===owner);
 assert.equal(doctorDecision.calendar.planned,1);assert.equal(doctorDecision.calendar.recorded,0);assert.equal(doctorDecision.calendar.lastUnrecordedDay,priorDay);
 assert.ok(!JSON.stringify(doctorDecision.calendar).includes('reminder'));
 cookies=coachBCookies;assert.ok(!(await json(decisionUrl)).clients.some(c=>c.clientId===owner));
 cookies=firstCookies;assert.equal((await request(decisionUrl)).status,403);
 await db.prepare('DELETE FROM training_calendar_entries WHERE id=?').bind(coachCalendarId).run();
 console.log('PASS: built Smart Coach calendar summary, owner-scoped roster, no-store and trainee denial. Synthetic data only.');
 // Smart Recovery 12.0: optional ratings reuse the existing daily record.
 const recoveryAt=dayOffset=>new Date(Date.parse(calendarDay+'T12:00:00Z')+dayOffset*86400000).toISOString().slice(0,10);
 const recoveryIds=[];
 cookies=firstCookies;
 const wellnessPage=await json('/api/wellness');
 assert.equal(wellnessPage.viewerId,owner);
 assert.equal(wellnessPage.ownerId,owner);
 const staleReadiness={id:randomUUID(),kind:'readiness',day:calendarDay,version:0,data:{sleep:7,energy:6,stress:3}};
 cookies=secondCookies;
 for(const expectedViewerId of [wellnessPage.viewerId,undefined]){
  const rejected=await request('/api/wellness',{...staleReadiness,expectedViewerId});
  assert.equal(rejected.status,401);
  assert.match(rejected.headers.get('cache-control'),/private, no-store/);
  assert.deepEqual(Object.keys(await rejected.json()),['error']);
 }
 assert.equal((await db.prepare('SELECT count(*) n FROM wellness_records WHERE id=?').bind(staleReadiness.id).first()).n,0);
 console.log('PASS: changed session and unbound readiness form rejected without a wellness record.');
 cookies=firstCookies;
 for(const offset of [-13,-12,-11,-6,-5,0]){
  const id=randomUUID();recoveryIds.push(id);
  const daily={id,expectedViewerId:wellnessPage.viewerId,kind:'readiness',day:recoveryAt(offset),version:0,data:{sleep:7,energy:6,stress:3,note:'SYNTHETIC PRIVATE RECOVERY NOTE',fatigue:offset<=-7?2:6,soreness:0,sleepQuality:8,recovery:5}};
  assert.ok((await json('/api/wellness',daily)).records.some(r=>r.id===id&&r.data.fatigue===daily.data.fatigue));
 }
 const recoveryToday=(await json('/api/wellness')).records.find(r=>r.id===recoveryIds.at(-1));assert.equal(recoveryToday.data.soreness,0);
 await json('/api/wellness',{expectedViewerId:wellnessPage.viewerId,id:recoveryToday.id,kind:'readiness',day:calendarDay,version:recoveryToday.version,data:{sleep:7,energy:7,stress:3,note:'SYNTHETIC PRIVATE RECOVERY NOTE'}});
 assert.equal((await json('/api/wellness')).records.find(r=>r.id===recoveryToday.id).data.fatigue,6);
 cookies=doctorCookies;const recoveryDecision=(await json(decisionUrl)).clients.find(c=>c.clientId===owner).recovery;
 assert.equal(recoveryDecision.reportDays,6);assert.equal(recoveryDecision.fatigue.change,4);assert.ok(!JSON.stringify(recoveryDecision).includes('SYNTHETIC PRIVATE RECOVERY NOTE'));
 assert.ok(recoveryDecision.effort.paired>0);
 for(const id of recoveryIds)await db.prepare("DELETE FROM wellness_records WHERE id=? AND client_id=?").bind(id,owner).run();
 console.log('PASS: built Smart Recovery optional daily ratings, compatibility, paired RPE and author-scoped fatigue trend.');
 // Smart Goals 13.0: personal target stays private; coach proposal requires acceptance.
 const goalUrl='/api/personal-goals',goalOwnerUrl=goalUrl+'?client='+encodeURIComponent(owner),goalDeadline=recoveryAt(30);
 const goalPayload={action:'create',id:randomUUID(),version:0,kind:'workouts',target:4,startDay:calendarDay,endDay:goalDeadline,expectedOwnerId:owner};
 cookies=firstCookies;
 assert.equal((await request(goalUrl,{...goalPayload,expectedOwnerId:'forged-account'})).status,409);
 await json(goalUrl,goalPayload);
 const personalGoalRead=await request(goalUrl);assert.equal(personalGoalRead.status,200);assert.match(personalGoalRead.headers.get('cache-control'),/no-store/);
 assert.ok((await personalGoalRead.json()).goals.some(g=>g.id===goalPayload.id&&g.progress.current>=1));
 cookies=doctorCookies;assert.equal((await json(goalOwnerUrl)).goals.length,0);
 const proposal={...goalPayload,id:randomUUID(),clientId:owner};
 await json(goalUrl,proposal);const proposed=(await json(goalOwnerUrl)).goals[0];assert.equal(proposed.status,'proposed');assert.equal(proposed.progress.current,null);
 cookies=firstCookies;await json(goalUrl,{action:'accept',id:proposal.id,version:1,expectedOwnerId:owner});assert.equal((await json(goalUrl)).goals.length,2);
 cookies=doctorCookies;const sharedGoal=(await json(goalOwnerUrl)).goals[0];assert.equal(sharedGoal.status,'active');assert.ok(sharedGoal.progress.current>=1);
 cookies=coachBCookies;assert.equal((await request(goalOwnerUrl)).status,403);
 cookies=firstCookies;await json(goalUrl,{action:'archive',id:goalPayload.id,version:1,confirmed:true,expectedOwnerId:owner});
 await json(goalUrl,{action:'archive',id:proposal.id,version:2,confirmed:true,expectedOwnerId:owner});
 console.log('PASS: built Smart Goals private target, actual progress, scoped coach proposal and explicit acceptance.');
 // Smart Reports 14.0: selected report metrics only, private no-store response,
 // actual recorded values, and scoped professional reports. All data synthetic.
 const reportUrl='/api/progress/reports?kind=training&period=month&anchor='+calendarDay+'&metrics=attendance,strength';
 cookies=firstCookies;const personalReport=await request(reportUrl);assert.equal(personalReport.status,200);assert.match(personalReport.headers.get('cache-control'),/no-store/);
 const ownReport=await personalReport.json();assert.equal(ownReport.ownerId,owner);assert.deepEqual(ownReport.sections.map(s=>s.metric),['attendance','strength']);assert.ok(ownReport.sections[0].rows.find(r=>r.key==='workouts').current>=1);assert.ok(!JSON.stringify(ownReport).includes('SYNTHETIC PRIVATE NOTE'));
 cookies=doctorCookies;const scopedReport=await json(reportUrl+'&client='+encodeURIComponent(owner));assert.equal(scopedReport.scope,'coached');assert.equal(scopedReport.ownerId,owner);
 assert.equal((await request('/api/progress/reports?kind=training&period=month&anchor='+calendarDay+'&metrics=recovery&client='+encodeURIComponent(owner))).status,403);
 cookies=coachBCookies;assert.equal((await request(reportUrl+'&client='+encodeURIComponent(owner))).status,403);
 cookies=firstCookies;assert.equal((await json('/api/progress/reports?kind=rehab&period=year&anchor='+calendarDay+'&metrics=rehab')).kind,'rehab');
 assert.equal((await request('/report-fonts/dc-report-regular.ttf')).status,200);
 console.log('PASS: built Smart Reports selected metrics, owner scope, author-only report, rehab mode and local PDF font asset.');





 // Exercise actual D1 rollback, not only the SQLite test adapter.
 cookies='';await verifyEmail('rollback@example.test');
 await db.exec("CREATE TRIGGER runtime_fail_registration BEFORE INSERT ON dc_identity_details WHEN NEW.legacy=0 BEGIN SELECT RAISE(ABORT,'synthetic registration failure'); END;");
 assert.notEqual((await request('/auth/register',{confirmed:true,registrationContext:(await json('/auth/status',{})).registrationContext})).status,200);
 assert.equal((await json('/auth/status',{})).linked,false);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM dc_identity_aliases WHERE subject=?').bind(await subjectFor('rollback@example.test')).first()).n,0);
 await db.exec('DROP TRIGGER runtime_fail_registration;');
 await json('/auth/register',{confirmed:true,registrationContext:(await json('/auth/status',{})).registrationContext});assert.equal((await json('/auth/status',{})).linked,true);
 cookies='';await verifyEmail('link-rollback@example.test');
 const linkTime=Date.now(),retryProof=await signLink({iss:'sites:synthetic-old',aud:origin,sub:'legacy-rollback',target:await subjectFor('link-rollback@example.test'),email:'link-rollback@example.test',nonce:randomUUID()+randomUUID(),iat:linkTime,exp:linkTime+300000},legacyPrivate);
 await db.exec("CREATE TRIGGER runtime_fail_link BEFORE INSERT ON dc_legacy_link_receipts BEGIN SELECT RAISE(ABORT,'synthetic link failure'); END;");
 assert.notEqual((await request('/auth/link',{proof:retryProof,confirmed:true})).status,200);
 assert.equal((await json('/auth/status',{})).linked,false);
 await db.exec('DROP TRIGGER runtime_fail_link;');
 await json('/auth/link',{proof:retryProof,confirmed:true});assert.equal((await json('/auth/status',{})).linked,true);
 console.log('PASS: actual local D1 registration/link storage failures roll back external identities and permit safe retries.');
 // Explicitly activate management only in this isolated synthetic runtime.
 await db.exec(sqlLine(await readFile(path.join(root,'standalone/migrations/0002_user_management.sql'),'utf8')));
 await db.exec(sqlLine(await readFile(path.join(root,'standalone/migrations/0003_trainee_guidance.sql'),'utf8')));
 await db.prepare("INSERT INTO dc_management_grants(user_id,permission,granted_by,granted_at) VALUES('legacy-doctor','owner','legacy-doctor',0)").run();
 await control('bindings',{bindings:{DC_USER_MANAGEMENT_ENABLED:'true'}});
 cookies=doctorCookies;const users=await json('/api/user-management');assert.equal(users.permission,'owner');
 const managementChange=(userId,version,extra={})=>({action:'update',userId,version,role:'trainee',approval:'approved',status:'active',coachId:null,confirmed:true,operationId:randomUUID(),...extra});
 await json('/api/user-management',managementChange('legacy-coach-b',0,{role:'coach'}));
 await json('/api/user-management',managementChange(owner,0,{coachId:'legacy-coach-b'}));
 cookies=coachBCookies;assert.equal((await request('/api/care/team?client='+encodeURIComponent(owner))).status,200);
 assert.equal((await request('/api/user-management',managementChange(owner,1,{coachId:'legacy-coach-b'}))).status,403);
 cookies=doctorCookies;await json('/api/user-management',managementChange(owner,1));
 cookies=coachBCookies;assert.equal((await request('/api/care/team?client='+encodeURIComponent(owner))).status,403);
 const checkRestrictedSave=async()=>{
  const rejected=await request('/api/training',{action:'set'},{},'PATCH');
  assert.equal(rejected.status,403);
  assert.equal(rejected.headers.get('X-DC-Workspace-Restricted'),'1');
  assert.equal(rejected.headers.get('Cache-Control'),'no-store');
 };
 cookies=doctorCookies;await json('/api/user-management',{action:'secretary',userId:'legacy-coach-b',version:1,secretary:true,confirmed:true,operationId:randomUUID()});
 cookies=coachBCookies;assert.equal((await json('/api/user-management')).permission,'secretary');const administrativeHistory=await json('/api/appointments?manage=1&view=history');assert.equal(administrativeHistory.canComplete,false);assert.ok(administrativeHistory.appointments.every(a=>!a.preference&&!a.staffNote&&!a.feedbackMessage&&!a.feedbackResponse));assert.equal((await request('/api/messages')).status,403);
 await checkRestrictedSave();
 cookies=doctorCookies;await json('/api/user-management',{action:'secretary',userId:'legacy-coach-b',version:2,secretary:false,confirmed:true,operationId:randomUUID()});
 cookies=coachBCookies;assert.equal((await request('/api/user-management')).status,403);
 cookies=doctorCookies;await json('/api/user-management',managementChange(owner,2,{status:'inactive'}));
 cookies=firstCookies;await checkRestrictedSave();assert.equal((await request('/api/training')).status,403);assert.equal((await request('/api/media/'+video)).status,403);
 cookies=doctorCookies;await json('/api/user-management',managementChange(owner,3));
 cookies=firstCookies;assert.equal((await request('/api/training')).status,200);
 // Built Worker HTTP guidance changes, independently of the component harness.
 cookies=doctorCookies;
 const guidanceDb=await mf.getD1Database('DB','runtime-app');
 const entitlementBefore=await guidanceDb.prepare('SELECT self_until,program_id FROM training_access WHERE user_id=?').bind(owner).first();
 const guidanceUpdate=async(mode,coachId=null)=>{const row=await guidanceDb.prepare('SELECT version FROM dc_managed_users WHERE user_id=?').bind(owner).first();return json('/api/user-management',managementChange(owner,row.version,{guidanceMode:mode,coachId}));};
 await guidanceUpdate('independent');assert.deepEqual(await guidanceDb.prepare('SELECT self_until,program_id FROM training_access WHERE user_id=?').bind(owner).first(),entitlementBefore);
 await guidanceUpdate('coached','legacy-coach-b');cookies=coachBCookies;assert.equal((await request('/api/care/team?client='+encodeURIComponent(owner))).status,200);
 cookies=doctorCookies;await guidanceUpdate('awaiting_assignment');cookies=coachBCookies;assert.equal((await request('/api/care/team?client='+encodeURIComponent(owner))).status,403);
 cookies=doctorCookies;await guidanceUpdate('independent');assert.deepEqual(await guidanceDb.prepare('SELECT self_until,program_id FROM training_access WHERE user_id=?').bind(owner).first(),entitlementBefore);
 const mode=await guidanceDb.prepare('SELECT guidance_mode FROM dc_managed_users WHERE user_id=?').bind(owner).first();assert.equal(mode.guidance_mode,'independent');
 console.log('PASS: built Worker HTTP all three guidance modes, preserved entitlement/program pointer and immediate derived coach revocation.');
 console.log('PASS: built management UID authority, assigned coach access and immediate removal, secretary grant/revoke and clinical denial, active-session disable/reenable. All identities and data synthetic.');
 // Actual built HTTP routes + real local D1 + synthetic Google failure/retry/readback.
 const calendarBindings={DOCTORCOACH_CALENDAR_TEST_ENABLED:'true',DOCTORCOACH_CALENDAR_ID:'synthetic@group.calendar.google.com',DOCTORCOACH_CALENDAR_CLIENT_ID:'synthetic-client',DOCTORCOACH_CALENDAR_OWNER_EMAIL:'doctor@example.test',DOCTORCOACH_CALENDAR_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')};
 await control('bindings',{bindings:{DC_USER_MANAGEMENT_ENABLED:'true',...calendarBindings}});
 const calendarDb=await mf.getD1Database('DB','runtime-app');
 const calendarConfig={clientId:'synthetic-client',ownerEmail:'doctor@example.test',adminEmails:'doctor@example.test',encryptionKey:calendarBindings.DOCTORCOACH_CALENDAR_ENCRYPTION_KEY,origin,calendarId:calendarBindings.DOCTORCOACH_CALENDAR_ID};
 const calendar=googleCalendarStore(calendarDb,calendarConfig,providerFetch);
 const calendarOwner={userId:'legacy-doctor',email:'doctor@example.test'};await calendar.credentials(calendarOwner,'SYNTHETIC-CLIENT-SECRET',0);const begin=await calendar.begin(calendarOwner);await calendar.finish(calendarOwner,begin.state,begin.state,'SYNTHETIC-CODE');
 let live=await makeConsultation();cookies=doctorCookies;await control('calendarFailure',{value:true});let outcome=await json('/api/appointments',{expectedViewerId:visitViewer,action:'schedule',id:live.id,version:live.version,startsAt:new Date(Date.now()+40*86400000).toISOString()});live=outcome.appointment;assert.equal(live.state,'scheduled');assert.equal(outcome.calendarSync.status,'error');
 assert.equal((await request('/api/appointments',{expectedViewerId:visitViewer,action:'retryCalendar',id:live.id,version:[live.version]})).status,400);const beforeRetry=(await providerState()).creates;await control('calendarFailure',{value:false});outcome=await json('/api/appointments',{expectedViewerId:visitViewer,action:'retryCalendar',id:live.id,version:live.version});assert.equal(outcome.calendarSync.status,'synced');assert.equal((await providerState()).creates-beforeRetry,1);await json('/api/appointments',{expectedViewerId:visitViewer,action:'retryCalendar',id:live.id,version:live.version});assert.equal((await providerState()).creates-beforeRetry,1);
 const receipt=await calendarDb.prepare('SELECT event_id,last_synced_at,last_attempt_at FROM google_calendar_sync WHERE appointment_id=?').bind(live.id).first();assert.ok(receipt.event_id);assert.ok(receipt.last_synced_at);assert.ok(receipt.last_attempt_at);const event=new Map((await providerState()).events).get(receipt.event_id);assert.equal(event.summary,'DoctorCoach — ייעוץ רפואי');assert.equal(event.start.timeZone,'Asia/Jerusalem');assert.ok(!JSON.stringify(event).includes('SYNTHETIC PRIVATE'));
 outcome=await json('/api/appointments',{expectedViewerId:visitViewer,action:'schedule',id:live.id,version:live.version,startsAt:new Date(Date.now()+41*86400000).toISOString()});live=outcome.appointment;assert.equal(outcome.calendarSync.status,'synced');assert.equal(new Map((await providerState()).events).get(receipt.event_id).start.dateTime,live.startsAt);assert.equal((await providerState()).creates-beforeRetry,1);
 cookies=coachBCookies;assert.equal((await request('/api/appointments',{expectedViewerId:administrativeHistory.viewerId,action:'retryCalendar',id:live.id,version:live.version})).status,403);cookies=firstCookies;assert.equal((await request('/api/appointments',{expectedViewerId:appointmentOwner,action:'retryCalendar',id:live.id,version:live.version})).status,403);
 cookies=doctorCookies;
 await control('calendarFailure',{value:'inaccessible'});
 outcome=await json('/api/appointments',{expectedViewerId:visitViewer,action:'cancel',id:live.id,version:live.version});
 assert.equal(outcome.appointment.state,'cancelled');
 const historyStatus=async()=>(await json('/api/appointments?manage=1&view=history&status=cancelled')).appointments.find(a=>a.id===live.id).calendarStatus;
 assert.equal(outcome.calendarSync.status,'error','a hidden calendar cannot confirm cancellation');
 assert.equal(await historyStatus(),'error');
 assert.ok(new Map((await providerState()).events).has(receipt.event_id));
 await control('calendarFailure',{value:false});
 console.log('PASS: a synthetic Calendar 404 left the local cancellation unverified in history with the provider event intact.');
 await control('wrongCancellationReceipt',{id:receipt.event_id});
 const mismatch=await json('/api/appointments',{expectedViewerId:visitViewer,action:'retryCalendar',id:live.id,version:outcome.appointment.version});
 assert.equal(mismatch.calendarSync.status,'error','a different event cannot confirm cancellation');
 assert.equal(await historyStatus(),'error');
 const retry=await json('/api/appointments',{expectedViewerId:visitViewer,action:'retryCalendar',id:live.id,version:outcome.appointment.version});
 assert.equal(retry.appointment.state,'cancelled');
 assert.equal(retry.calendarSync.status,'synced');
 assert.equal(await historyStatus(),'synced');
 assert.equal((await providerState()).creates-beforeRetry,1);
 assert.equal(new Map((await providerState()).events).has(receipt.event_id),false);
 console.log('PASS: mismatched cancellation receipt stayed unverified in history until an explicit retry confirmed absence.');
 console.log('PASS: built Worker Calendar approval failure, explicit retry and readback receipt, repeated retry without duplicate, reschedule same event, cancellation, coach/client denial. Google and every identity are SYNTHETIC; no live event created.');
 // Interleave a second authenticated HTTP action with the provider lookup.
 // Both operations use the same local D1 queue and the synthetic provider.
 const raced=await makeConsultation();
 cookies=doctorCookies;
 await control('calendarFailure',{value:true});
 const scheduledRace=await json('/api/appointments',{expectedViewerId:visitViewer,action:'schedule',id:raced.id,version:raced.version,startsAt:new Date(Date.now()+43*86400000).toISOString()});
 assert.equal(scheduledRace.calendarSync.status,'error');
 await control('calendarFailure',{value:false});
 const createsBeforeCancel=(await providerState()).creates;
 let cancellation;
 const duringLookup=googleCalendarStore(calendarDb,calendarConfig,async(url,init)=>{
  const response=await providerFetch(url,init);
  if(!cancellation&&url.includes('/events/')&&(init.method??'GET')==='GET'){
   cancellation=await json('/api/appointments',{expectedViewerId:visitViewer,action:'cancel',id:raced.id,version:scheduledRace.appointment.version});
  }
  return response;
 });
 assert.equal((await duringLookup.sync(raced.id)).status,'pending');
 assert.equal(cancellation.appointment.state,'cancelled');
 assert.equal(cancellation.calendarSync.status,'pending');
 assert.equal((await providerState()).creates,createsBeforeCancel);
 const reconciled=await json('/api/appointments',{expectedViewerId:visitViewer,action:'retryCalendar',id:raced.id,version:cancellation.appointment.version});
 assert.equal(reconciled.calendarSync.status,'synced');
 assert.equal((await providerState()).creates,createsBeforeCancel);
 assert.equal((await providerState()).events.length,0);
 console.log('PASS: authenticated cancellation during synthetic Calendar lookup prevented event creation and the newest version synced.');
 cookies=firstCookies;assert.deepEqual((await json('/api/preferences/appearance')).appearance,{mode:'light',palette:'pink'});await json('/auth/refresh',{});const beforeLogout=cookies;await json('/auth/logout',{});cookies=beforeLogout;
 assert.equal((await request('/auth/status',{})).status,401);assert.equal((await json('/api/account')).signedIn,false);
 assert.deepEqual((await providerState()).blocked,[]);
 console.log('PASS: built workerd HTTP sign-in, wrong OTP, registration, provider token refresh, spoofed headers, first workout, RIR, next-set load, history, private PDF/video bytes, authenticated cross-user isolation and logout replay. Provider is SYNTHETIC, not real email delivery.');
}finally{await mf.dispose();}
