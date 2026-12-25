// Actual built Worker, entirely synthetic identities, isolated disposable schema.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {todayIsrael} from '../lib/wellness.ts';
import {shiftCalendarDay} from '../lib/training-calendar.ts';
import {seedNutritionAppointment} from '../standalone/scripts/fixtures/nutrition-appointment.mjs';
import {pilotRuntime} from '../standalone/scripts/fixtures/pilot-runtime.mjs';
let r;
try{
 r=await pilotRuntime({syntheticDietitian:true});
 const patient=r.actor('a'),diet=r.actor('coachB'),owner=r.actor('owner'),other=r.actor('coach'),at=new Date().toISOString();
 await r.db.prepare("UPDATE care_staff SET role='dietitian' WHERE email=?").bind(diet.email).run();
 await r.db.prepare("UPDATE dc_managed_users SET role='dietitian' WHERE user_id=?").bind(diet.id).run();
 await r.db.prepare("INSERT INTO nutrition_credentials(email,qualification,reference,issuer,active,verified_by,verified_at,version) VALUES(?,'clinical_dietitian','SYNTHETIC-LICENSE','Synthetic issuer',1,?,?,1)").bind(diet.email,owner.email,at).run();
 await r.db.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,active,created_at,scope) VALUES(?,?,?,0,1,1,?,'care')").bind(randomUUID(),patient.id,diet.email,at).run();
 for(const a of [patient,diet,owner,other]){
  await a.login();await r.db.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)").bind(randomUUID(),a.id,'notifications',CONSENT_REVISION,at).run();
 }
 const jointAlerts=async a=>(await a.json('/api/notifications')).items.filter(x=>x.id.startsWith('joint-care:'));
 const alertCounts=items=>Object.fromEntries(items.map(x=>[x.kind,x.count]));
 assert.deepEqual(await jointAlerts(other),[]);
 const p='/api/joint-care-plan',s=p+'?client='+patient.id;
 assert.equal((await other.request(s)).status,403);
 const board='/api/clinical-board';
 for(const a of [patient,other])assert.equal((await a.request(board)).status,403);
 const initial=await owner.json(board);assert.equal(initial.state,'ready');assert.equal(initial.clients.length,1);assert.equal(initial.clients[0].id,patient.id);
 for(const [author,assignee,reviewer,assigned] of [[owner,'patient',diet,patient],[diet,'physician',owner,owner],[owner,'dietitian',diet,diet]]){
  const id=randomUUID(),payload={action:'create',id,kind:assignee==='patient'?'goal':'task',assignee,title:'SYNTHETIC plan item',detail:'SYNTHETIC follow-up',dueDay:todayIsrael(),confirmed:true};
  const draft=(await author.json(s,payload)).items.find(x=>x.id===id);assert.equal(draft.consent,'pending');
  assert.ok(!(await reviewer.json(s)).items.some(x=>x.id===id));
  assert.equal((await author.json(board)).clients[0].awaitingPatientApproval,1);
  assert.equal((await reviewer.json(board)).clients[0].awaitingPatientApproval,0);
  assert.deepEqual(alertCounts(await jointAlerts(patient)),{'joint-plan-approval':1});
  assert.deepEqual(await jointAlerts(reviewer),[]);
  const shared=(await patient.json(p,{id,action:'share',version:draft.version,confirmed:true})).items.find(x=>x.id===id);assert.equal(shared.consent,'shared');
  assert.ok((await reviewer.json(s)).items.some(x=>x.id===id));
  assert.deepEqual(alertCounts(await jointAlerts(assigned)),{'joint-assigned':1,'joint-due':1});
  assert.ok(!(await jointAlerts(patient)).some(x=>x.kind==='joint-plan-approval'));
  assert.equal((await assigned.request('/api/notifications',{action:'dismiss',id:'joint-care:joint-assigned'})).status,400);
  for(const a of [owner,diet]){
   const row=(await a.json(board)).clients[0];assert.equal(row.openGoals+row.openTasks,1);assert.equal(row.awaitingPatientApproval,0);
   assert.ok(!JSON.stringify(row).includes(payload.detail));assert.equal(row.myOpenItems,a===assigned?1:0);
  }
  const updated=(await assigned.json(assigned===patient?p:s,{id,action:'progress',version:shared.version,progress:'done',confirmed:true})).items.find(x=>x.id===id);assert.equal(updated.progress,'done');
  assert.equal((await patient.json(p)).items.find(x=>x.id===id).progress,'done');
  assert.deepEqual(await jointAlerts(assigned),[]);
  for(const a of [owner,diet])assert.deepEqual((await a.json(board+'?filter=tasks')).clients,[]);
  await patient.json(p,{id,action:'revoke',version:updated.version,confirmed:true});
  for(const a of [owner,diet])assert.ok(!(await a.json(s)).items.some(x=>x.id===id));
 }
 const observationId=randomUUID(),visitId=randomUUID(),day=todayIsrael();
 await patient.json('/api/wellness',{expectedViewerId:patient.id,id:observationId,kind:'nutritionObservation',day,version:0,data:{testName:'SYNTHETIC observed test',unit:'mg/dL',value:10.25}});
 const nutritionFile='/api/wellness?client='+patient.id;
 assert.ok((await diet.json(nutritionFile)).records.some(x=>x.id===observationId));
 assert.ok(!(await owner.json(nutritionFile)).records.some(x=>x.id===observationId));
 await diet.json('/api/wellness',{expectedViewerId:diet.id,id:visitId,clientId:patient.id,kind:'nutritionVisit',day,version:0,data:{summary:'SYNTHETIC visit',recommendations:'SYNTHETIC documented discussion'}});
 assert.ok((await patient.json('/api/wellness')).records.some(x=>x.id===visitId));
 assert.ok(!(await owner.json(nutritionFile)).records.some(x=>x.id===visitId));
  const path='/api/condition-pathways',pathStaff=path+'?client='+patient.id,pathId=randomUUID(),checkinId=randomUUID();
 const draft=(await owner.json(pathStaff,{id:pathId,action:'create',condition:'crohn',focus:'SYNTHETIC documentation focus',confirmed:true})).pathways.find(x=>x.id===pathId);
 assert.equal(draft.consent,'pending');assert.ok(!(await diet.json(pathStaff)).pathways.some(x=>x.id===pathId));
 const shared=(await patient.json(path,{id:pathId,action:'share',version:draft.version,confirmed:true})).pathways.find(x=>x.id===pathId);
 assert.equal(shared.consent,'shared');
 const checkin=(await patient.json(path,{id:checkinId,pathwayId:pathId,version:shared.version,action:'submit',observations:'SYNTHETIC observation',confirmed:true})).pathways.find(x=>x.id===pathId).checkins[0];
 assert.ok((await diet.json(pathStaff)).pathways.find(x=>x.id===pathId).checkins.some(x=>x.id===checkinId));
 const clinical='/api/clinical-workspace',clinicalStaff=clinical+'?client='+patient.id;
 const appointmentId=await seedNutritionAppointment(r,diet,patient);
 for(const a of [patient,diet,owner]){
  const response=await a.json(a===patient?clinical:clinicalStaff);assert.equal(response.report.activePathways,1);assert.equal(response.report.sharedCheckins,1);assert.ok(response.appointments.some(x=>x.id===appointmentId));assert.ok(!JSON.stringify(response).includes('SYNTHETIC PRIVATE'));assert.equal(response.canManageAppointments,a===diet);
 }
 assert.equal((await other.request(clinicalStaff)).status,403);assert.equal((await patient.request(clinical,{id:appointmentId,action:'schedule',version:1,localTime:shiftCalendarDay(day,2)+'T12:00',confirmed:true})).status,403);
 assert.equal((await owner.request(clinicalStaff,{id:appointmentId,action:'schedule',version:1,localTime:shiftCalendarDay(day,2)+'T12:00',confirmed:true})).status,403);
 const scheduled=(await diet.json(clinicalStaff,{id:appointmentId,action:'schedule',version:1,localTime:shiftCalendarDay(day,2)+'T12:00',confirmed:true})).appointments.find(x=>x.id===appointmentId);
 assert.equal(scheduled.state,'scheduled');assert.equal(scheduled.version,2);assert.equal((await patient.json(clinical)).appointments.find(x=>x.id===appointmentId).startsAt,scheduled.startsAt);
 assert.equal((await owner.json(board+'?filter=appointments')).clients[0].nextNutritionAt,scheduled.startsAt);
 assert.equal((await diet.request(clinicalStaff)).headers.get('cache-control'),'private, no-store');
 await patient.json(path,{id:checkinId,version:checkin.version,action:'withdraw-checkin',confirmed:true});assert.deepEqual((await owner.json(pathStaff)).pathways.find(x=>x.id===pathId).checkins,[]);
 assert.equal((await diet.json(clinicalStaff)).report.sharedCheckins,0);
 await patient.json(path,{id:pathId,version:shared.version,action:'revoke',confirmed:true});assert.ok(!(await diet.json(pathStaff)).pathways.some(x=>x.id===pathId));
 assert.equal((await other.request(pathStaff)).status,403);
 const knowledge='/api/nutrition-knowledge',knowledgeId=randomUUID();
 const kd=(await diet.json(knowledge,{id:knowledgeId,action:'create',title:'SYNTHETIC knowledge',topic:'general',body:'SYNTHETIC general description',sources:'SYNTHETIC reference',confirmed:true})).drafts.find(x=>x.id===knowledgeId);
 assert.equal(kd.state,'draft');assert.deepEqual((await patient.json(knowledge)).materials,[]);assert.deepEqual((await other.json(knowledge)).drafts,[]);
 assert.equal((await diet.request(knowledge,{id:knowledgeId,action:'approve',version:kd.version,confirmed:true})).status,409);
 const ka=(await owner.json(knowledge,{id:knowledgeId,action:'approve',version:kd.version,confirmed:true})).drafts.find(x=>x.id===knowledgeId);
 assert.deepEqual((await patient.json(knowledge)).materials,[]);
 const kp=(await diet.json(knowledge,{id:knowledgeId,action:'publish',version:ka.version,confirmed:true})).drafts.find(x=>x.id===knowledgeId);
 assert.equal((await patient.json(knowledge)).materials[0].id,knowledgeId);assert.deepEqual((await other.json(knowledge)).materials,[]);
 assert.equal((await patient.request(knowledge)).headers.get('cache-control'),'private, no-store');
 assert.equal((await patient.request(knowledge,{id:knowledgeId,action:'withdraw',version:kp.version,confirmed:true})).status,403);
 await owner.json(knowledge,{id:knowledgeId,action:'withdraw',version:kp.version,confirmed:true});
 assert.deepEqual((await patient.json(knowledge)).materials,[]);
 const exchange='/api/nutrition-exchanges',exchangeStaff=exchange+'?client='+patient.id;
 const commAlerts=async a=>Object.fromEntries((await a.json('/api/notifications')).items.filter(x=>x.id.startsWith('nutrition-communication:')).map(x=>[x.kind,x.count]));
 const questionId=randomUUID(),requestId=randomUUID();
 const q=(await patient.json(exchange,{action:'create',id:questionId,kind:'question',prompt:'SYNTHETIC private question',confirmed:true})).items.find(x=>x.id===questionId);
 const req=(await diet.json(exchangeStaff,{action:'create',id:requestId,kind:'feedback',prompt:'SYNTHETIC feedback request',dueDay:todayIsrael(),confirmed:true})).items.find(x=>x.id===requestId);
 for(const a of [owner,other]){assert.equal((await a.request(exchangeStaff)).status,403);assert.deepEqual(await commAlerts(a),{});}
 assert.deepEqual(await commAlerts(diet),{'nutrition-incoming':1});assert.deepEqual(await commAlerts(patient),{'nutrition-due':1});
 assert.equal((await diet.json('/api/nutrition-worklist')).clients[0].communicationPending,1);
 const answered=(await diet.json(exchangeStaff,{action:'reply',id:questionId,version:q.version,response:'SYNTHETIC manual reply',confirmed:true})).items.find(x=>x.id===questionId);
 const feedback=(await patient.json(exchange,{action:'reply',id:requestId,version:req.version,response:'SYNTHETIC feedback',feedbackChoice:'helpful',confirmed:true})).items.find(x=>x.id===requestId);
 assert.equal(feedback.feedbackChoice,'helpful');assert.deepEqual(await commAlerts(diet),{'nutrition-reply':1});assert.deepEqual(await commAlerts(patient),{'nutrition-reply':1});
 assert.equal((await patient.request(exchange)).headers.get('cache-control'),'private, no-store');
 await diet.json(exchangeStaff,{action:'close',id:requestId,version:feedback.version,confirmed:true});
 await patient.json(exchange,{action:'withdraw',id:questionId,version:answered.version,confirmed:true});
 assert.ok(!(await diet.json(exchangeStaff)).items.some(x=>x.id===questionId));assert.deepEqual(await commAlerts(diet),{});assert.deepEqual(await commAlerts(patient),{});
  const result=await patient.request(p);assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'private, no-store');
 const boardResponse=await owner.request(board);assert.equal(boardResponse.status,200);assert.equal(boardResponse.headers.get('cache-control'),'private, no-store');
 assert.equal((await diet.json(board+'?q=nonmatching')).clients.length,0);
 console.log('PASS actual built isolated Worker: all assigned roles, explicit sharing, progress, revocation, scoped clinical board, in-app notifications, scoped nutrition follow-up, condition pathways, professional knowledge approvals, scoped clinical workspace and scheduling, private nutrition exchanges and reminders, and private no-store');
}finally{await r?.close();}
