import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {careStore} from '../lib/care-store.ts';
import {coachWorkspacesStore} from '../lib/coach-workspaces.ts';
import {smartGoalStore} from '../lib/smart-goal-store.ts';
import {smartReportStore} from '../lib/smart-report-store.ts';
import {reportWindows,reportMetrics,buildSmartReport} from '../lib/smart-reports.ts';
import {reportNotes,reportValue} from '../lib/smart-report-presentation.ts';
import {jpegPagesPdf} from '../lib/smart-report-pdf.ts';
import {wellnessStore} from '../lib/wellness-store.ts';
import {defaultPrescription} from '../lib/training.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
const now=new Date('2026-12-02T10:00:00Z'),today='2026-12-02';
const p=()=>({...defaultPrescription('bench'),dayId:'1',weight:40,sets:1,reps:5});
const item=(weight=50,patch={})=>({...p(),name:'Bench',results:[{done:true,weight,amount:5}],...patch});
const session=(day,items=[item()],patch={})=>({id:randomUUID(),version:1,status:'completed',planMode:'self',programId:null,startedAt:day+'T08:00:00.000Z',finishedAt:day+'T09:00:00.000Z',items,before:0,after:0,plannedSets:1,completedSets:1,...patch});
const context=(patch={})=>({period:'month',anchor:today,kind:'training',metrics:'attendance,strength,cardio,recovery,goals',...patch});
const seed=(f,s,owner=client.userId)=>f.sql.prepare('INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,planned_sets,completed_sets,pain_before,plan_mode,program_id,retrospective_json) VALUES(?,?,?,?,?,?,1,1,0,?,?,?)').run(s.id,owner,s.status,JSON.stringify(s.items),s.startedAt,s.finishedAt,s.planMode,s.programId,s.retrospective?JSON.stringify(s.retrospective):null);
const calendar=(f,day,program=null,extra={})=>f.sql.prepare("INSERT INTO training_calendar_entries(id,owner_id,day,kind,day_id,plan_mode,program_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run(randomUUID(),client.userId,day,extra.kind??'workout',extra.kind==='rest'?null:extra.dayId??'1',program?'coached':'self',program,now.toISOString(),now.toISOString());
async function fixture(t){const f=platform(t,{now:now.toISOString()});await f.connect();return {...f,report:smartReportStore(f.db,cfg),care:careStore(f.db,cfg),wellness:wellnessStore(f.db,cfg)};}
const metric=(b,s,key)=>b.sections.find(x=>x.metric===s)?.rows.find(x=>x.key===key);
test('Israel calendar week/month/year, previous elapsed lengths, leap years and invalid input',()=>{
 const a=reportWindows('month',today,now);assert.deepEqual(a.current,{start:'2026-12-01',end:today,days:2});assert.deepEqual(a.previous,{start:'2026-11-01',end:'2026-11-02',days:2});
 assert.deepEqual(reportWindows('week',today,now).current,{start:'2026-11-29',end:today,days:4});
 assert.equal(reportWindows('year','2024-03-01',now).current.days,366);assert.equal(reportWindows('year','2024-03-01',now).previous.days,365);
 assert.throws(()=>reportWindows('month','2026-02-30',now));assert.throws(()=>reportWindows('month','2027-01-01',now));assert.throws(()=>reportMetrics('rehab','strength'));assert.throws(()=>reportMetrics('training','strength,strength'));
});
test('owner report compares exact actual values, counts only elapsed calendar matches and selected metrics',async t=>{
 const f=await fixture(t);
 seed(f,session('2026-11-01',[item(40)]));seed(f,session('2026-12-01',[item(60)]));seed(f,session('2026-12-02',[item(100,{side:'left'})]));seed(f,session('2026-12-01',[item(200)]),stranger.userId);
 calendar(f,'2026-12-01');calendar(f,today);calendar(f,'2026-11-01');calendar(f,'2026-11-02',null,{kind:'rest'});
 await f.wellness.save(client,client.userId,{id:randomUUID(),kind:'readiness',day:'2026-12-01',version:0,data:{sleep:7,energy:0,stress:4,fatigue:8,note:'PRIVATE NOTE'}});
 const b=await f.report.report(client,context(),now);assert.equal(b.scope,'personal');assert.equal(metric(b,'attendance','workouts').current,2);assert.equal(metric(b,'attendance','planned').current,1);assert.equal(metric(b,'attendance','matched').current,1);
 assert.equal(metric(b,'strength','bench').current,60);assert.equal(metric(b,'strength','bench').previous,40);assert.equal(metric(b,'strength','bench').change,20);
 assert.equal(metric(b,'recovery','energy').current,0);assert.equal(metric(b,'recovery','sleep').previous,null);assert.equal(metric(b,'recovery','fatigue').current,8);
 assert.ok(!JSON.stringify(b).includes('PRIVATE NOTE'));assert.ok(!JSON.stringify(b).includes('200'));assert.equal(b.strengthSeries[0].points[0].value,60);
 const only=await f.report.report(client,context({metrics:'strength'}),now);assert.deepEqual(only.sections.map(s=>s.metric),['strength']);
});
test('cardio metrics are reported only from completed activity and incomplete coverage suppresses total difference',async t=>{
 const f=await fixture(t),c=(activityId,metrics,extra={})=>item(0,{exerciseId:'cardio:'+activityId,cardio:{activityId,targets:{distanceMeters:99999}},results:[],cardioResult:{status:'completed',elapsedSeconds:600,metrics,...extra}});
 seed(f,session('2026-11-01',[c('walking',{distanceMeters:1000,durationSeconds:600})]));seed(f,session('2026-12-01',[c('walking',{distanceMeters:2000,durationSeconds:1200}),c('cycling',{}, {durationUnreported:true})]));
 const b=await f.report.report(client,context({metrics:'cardio'}),now);assert.equal(metric(b,'cardio','distance').current,2000);assert.equal(metric(b,'cardio','minutes').current,20);assert.equal(metric(b,'cardio','distance').change,null);assert.equal(metric(b,'cardio','distance').currentCount,1);
});
test('separate rehabilitation report uses exact measurement groups, no raw note or unrelated readiness; medical grant required',async t=>{
 const f=await fixture(t),data={region:'ברך',side:'ימין',motion:'כפיפה',pain:2,rom:105,functionScore:6,response:'ללא אימון',note:'PRIVATE REHAB NOTE'};
 for(const [day,rom] of [['2026-11-01',95],['2026-12-01',105]])await f.wellness.save(client,client.userId,{id:randomUUID(),kind:'rehab',day,version:0,data:{...data,rom}});
 const c=context({kind:'rehab',metrics:'rehab'}),b=await f.report.report(client,c,now);assert.equal(b.sections.length,1);assert.equal(b.sections[0].rows.find(r=>r.unit==='deg').change,10);assert.ok(!JSON.stringify(b).includes('PRIVATE REHAB NOTE'));
 f.sql.prepare("UPDATE care_connections SET medical_access=1 WHERE client_id=? AND staff_email=?").run(client.userId,doctor.email);
 assert.equal((await f.report.report(doctor,{...c,clientId:client.userId},now)).scope,'clinical');
 await assert.rejects(f.report.report(coach,{...c,clientId:client.userId},now),e=>e.status===403);
 f.sql.prepare("UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?").run(client.userId,doctor.email);
 await assert.rejects(f.report.report(doctor,{...c,clientId:client.userId},now),e=>e.status===403);
});
test('coach training report strictly current assigned program, excludes private/self/cardio/readiness and goals not accepted',async t=>{
 const f=await fixture(t),pid=randomUUID(),ctx={clientId:client.userId},g=smartGoalStore(f.db,cfg);
 const personal={action:'create',id:randomUUID(),kind:'workouts',version:0,target:1,startDay:'2026-12-01',endDay:'2026-12-31',expectedOwnerId:client.userId};
 await g.write(client,{},personal);await f.care.assign(coach,client.userId,{id:pid,title:'Program',items:[p()]});
 const proposed={...personal,id:randomUUID()};await g.write(coach,ctx,proposed);
 seed(f,session('2026-12-01',[item(65)],{planMode:'coached',programId:pid}));seed(f,session('2026-12-01',[item(900)]));
 calendar(f,'2026-12-01',pid);
 const req=context({...ctx,metrics:'attendance,strength,goals'}),b=await f.report.report(coach,req,now);assert.equal(b.scope,'coached');assert.equal(metric(b,'strength','bench').current,65);assert.equal(metric(b,'goals','active').current,0);
 await g.write(client,{}, {action:'accept',id:proposed.id,version:1,expectedOwnerId:client.userId});
 const after=await f.report.report(coach,req,now);assert.equal(metric(after,'goals','active').current,1);assert.equal(metric(after,'goals','reached').current,1);
 await assert.rejects(f.report.report(coach,context({...ctx,metrics:'cardio'}),now),e=>e.status===403);
 await assert.rejects(f.report.report(doctor,req,now),e=>e.status===403);await assert.rejects(f.report.report(stranger,req,now),e=>e.status===403);
 f.sql.prepare("UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?").run(client.userId,coach.email);
 await assert.rejects(f.report.report(coach,req,now),e=>e.status===403);
});
test('external workspace report respects license/audited program; stale membership during query rejects response',async t=>{
 const f=await fixture(t),ext={userId:'external',email:'external@example.test'},w=coachWorkspacesStore(f.db,cfg),id=randomUUID();
 await w.saveProfile(ext,{id,version:0,profile:{name:'External',businessName:'Gym',specialties:'strength',bio:''}});await w.license(doctor,{workspaceId:id,version:1,plan:'growth',state:'active',licenseUntil:'2027-01-01T00:00:00Z'});
 const invite=await w.invite(ext,{workspaceId:id,email:client.email});await w.accept(client,{code:invite.code,consent:true,profile:{name:'Client',goal:'Strength',experience:'',equipment:'Gym',days:3}});
 const pid=randomUUID();await w.assign(ext,id,client.userId,{id:pid,title:'Plan',items:[p()]});seed(f,session('2026-12-01',[item(65)],{planMode:'coached',programId:'workspace-'+pid}));
 const req=context({clientId:client.userId,workspaceId:id,metrics:'strength'});assert.equal(metric(await f.report.report(ext,req,now),'strength','bench').current,65);
 let changed=false;const base=f.db.prepare.bind(f.db);f.db.prepare=q=>{if(q.startsWith('SELECT * FROM training_sessions')&&!changed){changed=true;f.sql.prepare("UPDATE workspace_clients SET state='archived' WHERE workspace_id=?").run(id);}return base(q);};
 await assert.rejects(f.report.report(ext,req,now),e=>e.status===403);assert.ok(changed);
});
test('partial data never imply missing training; unequal periods suppress changes; missing stays dash',()=>{
 const ranges=reportWindows('month','2026-10-01',now),meta={ownerId:'a',viewerId:'a',scope:'personal',kind:'training',period:'month',anchor:'2026-10-01',current:ranges.current,previous:ranges.previous,generatedAt:now.toISOString(),metrics:['attendance','strength']};
 const b=buildSmartReport({sessions:[],wellness:[],calendar:[],partialTraining:true,partialWellness:false},meta,today);assert.equal(metric(b,'attendance','unrecorded').current,null);assert.equal(metric(b,'attendance','workouts').change,null);assert.ok(reportNotes(b,'en').some(n=>n.includes('partial')||n.includes('Partial')));assert.equal(reportValue(null,metric(b,'attendance','workouts'),'he'),'—');
});
test('PDF xref and objects are byte-correct for multiple A4 pages',()=>{
 const image=Uint8Array.of(255,216,255,217),bytes=jpegPagesPdf([{bytes:image,width:2,height:2},{bytes:image,width:3,height:3}]),s=new TextDecoder('latin1').decode(bytes);
 assert.ok(s.startsWith('%PDF-1.4'));assert.ok(s.includes('/Count 2'));const xref=Number(/startxref\n(\d+)/.exec(s)[1]);assert.equal(s.slice(xref,xref+4),'xref');
 const rows=s.slice(xref).split('\n').slice(3,11);for(const [i,row] of rows.entries()){const offset=Number(row.slice(0,10));assert.ok(s.slice(offset).startsWith((i+1)+' 0 obj'));}
 assert.throws(()=>jpegPagesPdf([]));
});
