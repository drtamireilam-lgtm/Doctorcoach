// Actual built Worker, entirely synthetic identities, isolated disposable schema.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pilotRuntime} from '../standalone/scripts/fixtures/pilot-runtime.mjs';
let r;
try{
 r=await pilotRuntime({syntheticDietitian:true});
 const patient=r.actor('a'),diet=r.actor('coachB'),owner=r.actor('owner'),other=r.actor('coach'),at=new Date().toISOString();
 await r.db.prepare("UPDATE care_staff SET role='dietitian' WHERE email=?").bind(diet.email).run();
 await r.db.prepare("UPDATE dc_managed_users SET role='dietitian' WHERE user_id=?").bind(diet.id).run();
 await r.db.prepare("INSERT INTO nutrition_credentials(email,qualification,reference,issuer,active,verified_by,verified_at,version) VALUES(?,'clinical_dietitian','SYNTHETIC-LICENSE','Synthetic issuer',1,?,?,1)").bind(diet.email,owner.email,at).run();
 await r.db.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,active,created_at,scope) VALUES(?,?,?,0,1,1,?,'care')").bind(randomUUID(),patient.id,diet.email,at).run();
 for(const a of [patient,diet,owner,other])await a.login();
 const p='/api/joint-care-plan',s=p+'?client='+patient.id;
 assert.equal((await other.request(s)).status,403);
 const board='/api/clinical-board';
 for(const a of [patient,other])assert.equal((await a.request(board)).status,403);
 const initial=await owner.json(board);assert.equal(initial.state,'ready');assert.equal(initial.clients.length,1);assert.equal(initial.clients[0].id,patient.id);
 for(const [author,assignee,reviewer,assigned] of [[owner,'patient',diet,patient],[diet,'physician',owner,owner],[owner,'dietitian',diet,diet]]){
  const id=randomUUID(),payload={action:'create',id,kind:assignee==='patient'?'goal':'task',assignee,title:'SYNTHETIC plan item',detail:'SYNTHETIC follow-up',confirmed:true};
  const draft=(await author.json(s,payload)).items.find(x=>x.id===id);assert.equal(draft.consent,'pending');
  assert.ok(!(await reviewer.json(s)).items.some(x=>x.id===id));
  assert.equal((await author.json(board)).clients[0].awaitingPatientApproval,1);
  assert.equal((await reviewer.json(board)).clients[0].awaitingPatientApproval,0);
  const shared=(await patient.json(p,{id,action:'share',version:draft.version,confirmed:true})).items.find(x=>x.id===id);assert.equal(shared.consent,'shared');
  assert.ok((await reviewer.json(s)).items.some(x=>x.id===id));
  for(const a of [owner,diet]){
   const row=(await a.json(board)).clients[0];assert.equal(row.openGoals+row.openTasks,1);assert.equal(row.awaitingPatientApproval,0);
   assert.ok(!JSON.stringify(row).includes(payload.detail));assert.equal(row.myOpenItems,a===assigned?1:0);
  }
  const updated=(await assigned.json(assigned===patient?p:s,{id,action:'progress',version:shared.version,progress:'done',confirmed:true})).items.find(x=>x.id===id);assert.equal(updated.progress,'done');
  assert.equal((await patient.json(p)).items.find(x=>x.id===id).progress,'done');
  for(const a of [owner,diet])assert.deepEqual((await a.json(board+'?filter=tasks')).clients,[]);
  await patient.json(p,{id,action:'revoke',version:updated.version,confirmed:true});
  for(const a of [owner,diet])assert.ok(!(await a.json(s)).items.some(x=>x.id===id));
 }
 const result=await patient.request(p);assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'private, no-store');
 const boardResponse=await owner.request(board);assert.equal(boardResponse.status,200);assert.equal(boardResponse.headers.get('cache-control'),'private, no-store');
 assert.equal((await diet.json(board+'?q=nonmatching')).clients.length,0);
 console.log('PASS actual built isolated Worker: all assigned roles, explicit sharing, progress, revocation, scoped clinical board and private no-store');
}finally{await r?.close();}
