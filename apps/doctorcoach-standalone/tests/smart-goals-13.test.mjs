import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {careStore} from '../lib/care-store.ts';
import {coachWorkspacesStore} from '../lib/coach-workspaces.ts';
import {wellnessStore} from '../lib/wellness-store.ts';
import {smartGoalStore} from '../lib/smart-goal-store.ts';
import {goalProgress,goalDates,goalTarget,romSelector,selectorKey} from '../lib/smart-goals.ts';
import {defaultPrescription} from '../lib/training.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
const now='2026-12-02T10:00:00.000Z',today='2026-12-02',start='2026-11-25',end='2026-12-31';
const request=(patch={})=>({action:'create',id:randomUUID(),expectedOwnerId:client.userId,version:0,kind:'workouts',target:4,startDay:start,endDay:end,...patch});
const plan=()=>({...defaultPrescription('bench'),dayId:'1',weight:50,sets:2,reps:5});
const item=(patch={})=>({...plan(),name:'Bench',results:[{done:true,weight:55,amount:5}],...patch});
const session=(day,items=[item()],patch={})=>({id:randomUUID(),version:1,status:'completed',planMode:'self',programId:null,startedAt:day+'T08:00:00.000Z',finishedAt:day+'T09:00:00.000Z',items,before:0,after:0,plannedSets:1,completedSets:1,...patch});
const goal=(patch={})=>({id:randomUUID(),kind:'strength',selector:{exerciseId:'bench'},target:60,startDay:start,endDay:end,status:'active',version:1,shared:false,programId:null,shareAvailable:false,...patch});
async function fixture(t){const f=platform(t,{now});await f.connect();return {...f,store:smartGoalStore(f.db,cfg),care:careStore(f.db,cfg)};}
function seed(f,s,owner=client.userId){f.sql.prepare('INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,planned_sets,completed_sets,pain_before,plan_mode,program_id,retrospective_json) VALUES(?,?,?,?,?,?,1,1,0,?,?,?)').run(s.id,owner,s.status,JSON.stringify(s.items),s.startedAt,s.finishedAt,s.planMode,s.programId,s.retrospective?JSON.stringify(s.retrospective):null);}
test('date and target validation; no weight-loss, arbitrary or negative targets',()=>{
 assert.deepEqual(goalDates(start,end,today),{startDay:start,endDay:end});
 for(const d of ['2026-02-30','2025-01-01','2027-12-31'])assert.throws(()=>goalDates(d,end,today));
 assert.throws(()=>goalDates(start,'2026-12-01',today));assert.throws(()=>goalTarget('workouts',1.5));assert.throws(()=>goalTarget('rom',361));assert.throws(()=>goalTarget('strength',0));
});
test('strength best uses actual completed total load only, not prescribed load, unfinished or wrong exercise',()=>{
 const h=[session(start,[item({weight:1000,results:[{done:true,weight:40,amount:3}]})]),session('2026-11-27',[item({results:[{done:true,weight:60,amount:5}]})]),session('2026-11-28',[item({results:[{done:false,weight:99,amount:5}]})]),session('2026-11-29',[item({side:'left',results:[{done:true,weight:100,amount:5}]})]),session('2026-11-30',[item({load:{basis:'per-side'},results:[{done:true,weight:120,amount:5}]})]),session('2026-12-01',[item({exerciseId:'goblet',results:[{done:true,weight:200,amount:1}]})])];
 const r=goalProgress(goal(),h,[],today,false,now);assert.equal(r.current,60);assert.equal(r.achievementDay,'2026-11-27');assert.equal(r.percent,100);assert.equal(r.milestone,100);
 assert.equal(goalProgress(goal(),[],[],today,false,now).current,null);
 assert.equal(goalProgress(goal({target:100}),h,[],today,false,now).milestone,50);
});
test('workout count de-duplicates session versions and excludes out-of-window, incomplete and free shared records',()=>{
 const a=session(start),b=session('2026-11-26'),old=session('2026-11-24'),incomplete=session('2026-11-27',[item({results:[{done:false,weight:50,amount:5}]})]),active=session('2026-11-28',undefined,{status:'active'}),future=session('2026-12-03');
 const h=[a,{...a,version:0},b,old,incomplete,active,future];
 assert.equal(goalProgress(goal({kind:'workouts',selector:{},target:4}),h,[],today,false,now).current,2);
 const correct=session(start,undefined,{planMode:'coached',programId:'p'}),wrong=session('2026-11-26',undefined,{planMode:'coached',programId:'other'}),free=session('2026-11-27',undefined,{planMode:'coached',programId:'p',retrospective:{source:'free',date:'2026-11-27',performedAt:null}});
 assert.equal(goalProgress(goal({kind:'workouts',selector:{},target:4,shared:true,programId:'p'}),[correct,wrong,free,...h],[],today,false,now).current,1);
});
test('cardio best single activity is based on saved completed metric, not prescribed, other activity or unknown duration',()=>{
 const c=(activityId,metrics,extra={})=>item({exerciseId:'cardio:'+activityId,cardio:{activityId,targets:{durationSeconds:9999}},results:[],cardioResult:{status:'completed',elapsedSeconds:600,metrics,...extra}});
 const h=[session(start,[c('walking',{distanceMeters:1800,durationSeconds:1200})]),session('2026-11-26',[c('walking',{distanceMeters:2000},{durationUnreported:true})]),session('2026-11-27',[c('cycling',{distanceMeters:20000,durationSeconds:5000})]),session('2026-11-28',[c('walking',{distanceMeters:9000},{status:'interrupted'})])];
 assert.equal(goalProgress(goal({kind:'duration',selector:{activityId:'walking'},target:25}),h,[],today,false,now).current,20);
 assert.equal(goalProgress(goal({kind:'distance',selector:{activityId:'walking'},target:3000}),h,[],today,false,now).current,2000);
});
test('ROM tracks latest matching episode, side, movement, response; conflicting same day not fabricated',()=>{
 const r=(day,rom,patch={})=>({kind:'rehab',day,data:{episodeId:'episode1',region:'ברך',side:'ימין',motion:'כפיפה',response:'ללא אימון',rom,...patch}});
 const first=r(start,105),latest=r('2026-12-01',100),wrong=r(today,175,{side:'שמאל'}),other=r(today,175,{episodeId:'episode2'}),g=goal({kind:'rom',selector:romSelector(first),target:120});
 assert.equal(goalProgress(g,[],[first,latest,wrong,other],today,false,now).current,100);
 assert.equal(goalProgress(g,[],[first,latest,r('2026-12-01',95)],today,false,now).current,null);
 assert.equal(goalProgress(g,[],[first,latest],today,true,now).current,null);
});
test('owner creates, edits and archives, real history updates, stale versions and consent enforced',async t=>{
 const f=await fixture(t),s=f.store,p=request({kind:'strength',choice:'bench',target:60});
 await s.write(client,{},p);let b=await s.get(client);assert.equal(b.goals[0].progress.current,null);assert.ok(b.strength.some(c=>c.key==='bench'));
 seed(f,session('2026-12-01',[item({results:[{done:true,weight:60,amount:5}]})]));b=await s.get(client);assert.equal(b.goals[0].progress.state,'achieved');
 await s.write(client,{}, {action:'edit',expectedOwnerId:client.userId,id:p.id,version:1,target:70,endDay:end});assert.equal((await s.get(client)).goals[0].progress.current,60);
 await assert.rejects(s.write(client,{},p),e=>e.status===409);
 await assert.rejects(s.write(client,{}, {action:'archive',expectedOwnerId:client.userId,id:p.id,version:1,confirmed:true}),e=>e.status===409);
 await s.write(client,{}, {action:'archive',expectedOwnerId:client.userId,id:p.id,version:2,confirmed:true});assert.equal((await s.get(client)).goals[0].status,'archived');
 await assert.rejects(s.write(client,{},request({expectedOwnerId:stranger.userId})),e=>e.status===409);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 await assert.rejects(s.get(client),e=>e.status===403);await assert.rejects(s.write(client,{},request()),e=>e.status===403);
});
test('rehab goal uses an existing measurement selector; no invented episode or coach access',async t=>{
 const f=await fixture(t),w=wellnessStore(f.db,cfg),s=f.store,day='2026-12-01',data={region:'ברך',side:'ימין',motion:'כפיפה',pain:2,rom:103,functionScore:5,response:'ללא אימון',note:'private note'};
 await w.save(client,client.userId,{id:randomUUID(),kind:'rehab',day,version:0,data});
 const choice=(await s.get(client)).rom[0];await s.write(client,{},request({kind:'rom',choice:choice.key,target:120}));
 assert.equal((await s.get(client)).goals.find(g=>g.kind==='rom').progress.current,103);
 await assert.rejects(s.write(client,{},request({kind:'rom',choice:'forged',target:120})));
});
test('shared proposal requires acceptance, only exact current author/program, private goals never exposed',async t=>{
 const f=await fixture(t),s=f.store,pid=randomUUID(),ctx={clientId:client.userId};
 await s.write(client,{},request());await f.care.assign(coach,client.userId,{id:pid,title:'Plan',items:[plan()]});
 const p=request({kind:'strength',choice:'bench',target:60});await s.write(coach,ctx,p);
 let b=await s.get(coach,ctx);assert.equal(b.goals.length,1);assert.equal(b.goals[0].status,'proposed');assert.equal(b.goals[0].progress.current,null);
 seed(f,session('2026-12-01',[item({results:[{done:true,weight:60,amount:5}]})],{planMode:'coached',programId:pid}));
 assert.equal((await s.get(coach,ctx)).goals[0].progress.current,null);
 await s.write(client,{}, {action:'accept',expectedOwnerId:client.userId,id:p.id,version:1});
 assert.equal((await s.get(coach,ctx)).goals[0].progress.current,60);assert.equal((await s.get(client)).goals.length,2);
 await assert.rejects(s.get(doctor,ctx),e=>e.status===403);await assert.rejects(s.get(stranger,ctx),e=>e.status===403);
 await assert.rejects(s.write(coach,ctx,request({kind:'rom',choice:'private',target:100})));
 const pending=request();await s.write(coach,ctx,pending);
 await f.care.assign(coach,client.userId,{id:randomUUID(),title:'New plan',items:[plan()]});
 assert.equal((await s.get(coach,ctx)).goals.length,0);
 await assert.rejects(s.write(client,{}, {action:'accept',expectedOwnerId:client.userId,id:pending.id,version:1}),e=>e.status===403);
 assert.equal((await s.get(client)).goals.find(g=>g.id===pending.id).shareAvailable,false);
});
test('workspace shared goals remain within active audited assignment and vanish on revocation',async t=>{
 const f=await fixture(t),s=f.store,ext={userId:'external',email:'external@example.test'},w=coachWorkspacesStore(f.db,cfg),id=randomUUID();
 await w.saveProfile(ext,{id,version:0,profile:{name:'External',businessName:'Gym',specialties:'strength',bio:''}});await w.license(doctor,{workspaceId:id,version:1,plan:'growth',state:'active',licenseUntil:'2027-01-01T00:00:00Z'});
 const invite=await w.invite(ext,{workspaceId:id,email:client.email});await w.accept(client,{code:invite.code,consent:true,profile:{name:'Client',goal:'Strength',experience:'',equipment:'Gym',days:3}});
 const pid=randomUUID();await w.assign(ext,id,client.userId,{id:pid,title:'Plan',items:[plan()]});
 const ctx={clientId:client.userId,workspaceId:id},p=request();await s.write(ext,ctx,p);
 await s.write(client,{}, {action:'accept',expectedOwnerId:client.userId,id:p.id,version:1});
 seed(f,session('2026-12-01',undefined,{planMode:'coached',programId:'workspace-'+pid}));assert.equal((await s.get(ext,ctx)).goals[0].progress.current,1);
 await assert.rejects(s.get(coach,ctx),e=>e.status===403);
 f.sql.prepare("UPDATE workspace_clients SET state='archived' WHERE workspace_id=?").run(id);await assert.rejects(s.get(ext,ctx),e=>e.status===403);
});
test('atomic shared write rechecks revoked relationship and prevents insertion',async t=>{
 const f=await fixture(t),ctx={clientId:client.userId};await f.care.assign(coach,client.userId,{id:randomUUID(),title:'Plan',items:[plan()]});
 const base=f.db.prepare.bind(f.db);f.db.prepare=q=>{if(q.startsWith('INSERT INTO personal_goals'))f.sql.prepare("UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?").run(client.userId,coach.email);return base(q);};
 await assert.rejects(f.store.write(coach,ctx,request()),e=>e.status===403);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM personal_goals').get().n,0);
});
