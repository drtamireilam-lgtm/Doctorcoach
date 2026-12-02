import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {defaultPrescription} from '../lib/training.ts';
import {cycleTimeline,cycleDate,parseCycle,copyCycleBlock,blankCycleBlock,compareCycleItems} from '../lib/program-cycles.ts';
import {programCycleStore} from '../lib/program-cycle-store.ts';
import {batchProgramDose} from '../lib/program-batch-dose.ts';
import {coachWorkspacesStore} from '../lib/coach-workspaces.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email},ctx={clientId:client.userId};
const item=(patch={})=>({...defaultPrescription('bench'),occurrenceId:randomUUID(),dayId:'1',targetRpe:8,...patch});
const cycle=(patch={})=>({action:'save',id:randomUUID(),title:'Strength cycle',startDay:'2026-11-29',version:0,blocks:[{...blankCycleBlock(randomUUID(),'Volume'),items:[item()]},{...blankCycleBlock(randomUUID(),'Strength'),weeks:3,focus:'strength',items:[item({sets:3,reps:4})]},{...blankCycleBlock(randomUUID(),'Deload'),weeks:1,focus:'deload'}],...patch});
test('cycle calendar is contiguous across year and Israel DST; current week and phase are accurate',()=>{
 const c=parseCycle(cycle());const t=cycleTimeline(c,'2027-01-01');
 assert.deepEqual(t.map(r=>[r.firstWeek,r.lastWeek,r.start,r.end,r.status,r.currentWeek]),[[1,4,'2026-11-29','2026-12-26','past',null],[5,7,'2026-12-27','2027-01-16','current',5],[8,8,'2027-01-17','2027-01-23','upcoming',null]]);
 assert.equal(cycleTimeline({...c,startDay:'2026-03-22'},'2026-03-29')[0].currentWeek,2);
 assert.throws(()=>cycleDate('2026-02-30'));assert.throws(()=>cycleDate('2026-2-01'));
});
test('cycle validation bounds blocks, weeks, date and duplicate IDs; copies retain detached snapshots but no publication link',()=>{
 const c=cycle();assert.throws(()=>parseCycle({...c,blocks:[]}));assert.throws(()=>parseCycle({...c,blocks:[c.blocks[0],c.blocks[0]]}));
 assert.throws(()=>parseCycle({...c,blocks:c.blocks.map(b=>({...b,weeks:26}))}));
 assert.throws(()=>parseCycle({...c,blocks:[{...c.blocks[0],weeks:0}]}));
 const b={...c.blocks[0],programId:'published',programTitle:'Source'},copy=copyCycleBlock(b,randomUUID(),'Copy');copy.items[0].sets=7;
 assert.equal(copy.programId,null);assert.notEqual(copy.items[0].sets,b.items[0].sets);
});
test('version comparison preserves occurrence identity and reports added/removed/changed separately',()=>{
 const a=item(),b=item({exerciseId:'goblet'}),c=item({exerciseId:'deadlift'});
 const diff=compareCycleItems([a,b],[{...a,sets:a.sets+1},c]);assert.equal(diff.changed.length,1);assert.equal(diff.added[0].exerciseId,'deadlift');assert.equal(diff.removed[0].exerciseId,'goblet');assert.equal(diff.unchanged,0);
});
test('batch dose edits only selected compatible day, validates every row, preserves relative effort scale',()=>{
 const a=item({sets:2,effortScale:'rir',targetRpe:8}),b=item({sets:3,targetRpe:7}),other=item({dayId:'2'});
 const rows=[a,b,other],next=batchProgramDose(rows,'1',[a.occurrenceId,b.occurrenceId],'effort','7.5');
 assert.equal(next[0].targetRpe,7.5);assert.equal(next[0].effortScale,'rir');assert.equal(next[1].targetRpe,7.5);assert.equal(next[2],other);assert.equal(a.targetRpe,8);
 assert.throws(()=>batchProgramDose(rows,'1',[a.occurrenceId,other.occurrenceId],'sets','4'));
 assert.throws(()=>batchProgramDose(rows,'1',[a.occurrenceId,b.occurrenceId],'sets','21'));
 const complex=item({sets:2,setReps:[{min:5,max:5},{min:6,max:6}]});assert.throws(()=>batchProgramDose([complex],'1',[complex.occurrenceId],'reps','8'));
});
test('cycles are persisted privately, edits use versions, never alter actual assignment/history, and delete only cycle',async t=>{
 const f=platform(t);await f.connect();const store=programCycleStore(f.db,cfg),p=cycle();
 const original=f.sql.prepare("SELECT * FROM training_access WHERE user_id='client'").get();
 const {cycle:saved}=await store.write(coach,ctx,p);assert.equal(saved.version,1);assert.equal((await store.get(coach,ctx)).cycles[0].weeks,8);
 assert.equal((await store.get(coach,ctx,p.id)).cycle.blocks[1].weeks,3);
 assert.deepEqual((await store.get(doctor,ctx)).cycles,[]);await assert.rejects(store.get(doctor,ctx,p.id),e=>e.status===404);
 await assert.rejects(store.get(client,ctx),e=>e.status===403);await assert.rejects(store.get(stranger,ctx),e=>e.status===403);
 const changed=await store.write(coach,ctx,{...saved,action:'save',title:'New cycle name'});assert.equal(changed.cycle.version,2);
 await assert.rejects(store.write(coach,ctx,{...saved,action:'save'}),e=>e.status===409);
 await assert.rejects(store.write(coach,ctx,{action:'delete',id:p.id,version:2,confirmed:false}));
 await store.write(coach,ctx,{action:'delete',id:p.id,version:2,confirmed:true});assert.equal((await store.get(coach,ctx)).cycles.length,0);
 assert.deepEqual(f.sql.prepare("SELECT * FROM training_access WHERE user_id='client'").get(),original);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM training_sessions').get().n,0);
});
test('link published version resolves exact authorized stored prescription and rejects unrelated/unused version',async t=>{
 const f=platform(t);await f.connect();const store=programCycleStore(f.db,cfg),id=randomUUID(),other=randomUUID(),unused=randomUUID(),actual=item({weight:62.5});
 for(const [key,owner,applied] of [[id,client.userId,'2026-11-02'],[other,stranger.userId,'2026-11-02'],[unused,client.userId,null]])f.sql.prepare('INSERT INTO care_programs(id,client_id,author_name,author_email,title,items_json,created_at,applied_at) VALUES(?,?,?,?,?,?,?,?)').run(key,owner,'Coach',coach.email,'Published plan',JSON.stringify([actual]),'2026-11-01',applied);
 const p=cycle();p.blocks[0].programId=id;p.blocks[0].programTitle='Forged';p.blocks[0].items=[item({weight:999})];
 const result=await store.write(coach,ctx,p);assert.equal(result.cycle.blocks[0].programTitle,'Published plan');assert.equal(result.cycle.blocks[0].items[0].weight,62.5);
 for(const key of [other,unused])await assert.rejects(store.write(coach,ctx,{...p,id:randomUUID(),blocks:[{...p.blocks[0],programId:key}]}),e=>e.status===404);
});
test('revoking consent or relationship and deletion barrier prevent cycle reads/writes',async t=>{
 const f=platform(t);await f.connect();const store=programCycleStore(f.db,cfg),p=cycle(),{cycle:saved}=await store.write(coach,ctx,p);
 f.sql.prepare("UPDATE care_connections SET active=0 WHERE staff_email=? AND client_id=?").run(coach.email,client.userId);
 await assert.rejects(store.get(coach,ctx,p.id),e=>e.status===403);await assert.rejects(store.write(coach,ctx,{...saved,action:'save'}),e=>e.status===403);
 f.sql.prepare("UPDATE care_connections SET active=1 WHERE staff_email=? AND client_id=?").run(coach.email,client.userId);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 await assert.rejects(store.get(coach,ctx,p.id),e=>e.status===403);assert.equal(f.sql.prepare('SELECT version FROM coach_program_cycles WHERE id=?').get(p.id).version,1);
});
test('external cycles remain isolated from clinic and reflect license/membership gates',async t=>{
 const f=platform(t);await f.connect();const ext={userId:'external',email:'external@example.test'},w=coachWorkspacesStore(f.db,cfg),store=programCycleStore(f.db,cfg);
 await w.saveProfile(ext,{id:randomUUID(),version:0,profile:{name:'External coach',businessName:'Business',specialties:'Strength',bio:''}});
 const workspace=(await w.overview(ext)).workspace;await w.license(doctor,{workspaceId:workspace.id,version:workspace.version,plan:'pilot',state:'active',licenseUntil:new Date(Date.now()+86400000).toISOString()});
 const invite=await w.invite(ext,{workspaceId:workspace.id,email:client.email});await w.accept(client,{code:invite.code,consent:true,profile:{name:'Client',goal:'Strength',experience:'',equipment:'Gym',days:3}});
 const context={...ctx,workspaceId:workspace.id},p=cycle(),saved=await store.write(ext,context,p);assert.equal(saved.cycle.version,1);
 assert.equal((await store.get(ext,context)).cycles.length,1);assert.equal((await store.get(coach,ctx)).cycles.length,0);
 await assert.rejects(store.get(coach,context),e=>e.status===403);await assert.rejects(store.get(ext,ctx),e=>e.status===403);
 f.sql.prepare("UPDATE coach_workspaces SET state='paused' WHERE id=?").run(workspace.id);
 await assert.rejects(store.get(ext,context,p.id),e=>e.status===403);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM coach_program_cycles').get().n,1);
});
test('atomic write rechecks role when revoked after initial cycle validation',async t=>{
 const f=platform(t);await f.connect();const original=f.db.prepare.bind(f.db);
 f.db.prepare=query=>{if(query.startsWith('INSERT INTO coach_program_cycles'))f.sql.prepare("UPDATE care_connections SET active=0 WHERE staff_email=? AND client_id=?").run(coach.email,client.userId);return original(query);};
 await assert.rejects(programCycleStore(f.db,cfg).write(coach,ctx,cycle()),e=>e.status===403);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM coach_program_cycles').get().n,0);
});
