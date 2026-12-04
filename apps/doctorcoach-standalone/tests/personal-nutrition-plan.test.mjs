import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {personalNutritionPlanStore} from '../lib/personal-nutrition-plan-store.ts';
import {parsePersonalPlan,canPublishPersonalPlan,nutritionFoods,emptyPersonalPlan} from '../lib/personal-nutrition-plan.ts';
import {nutritionWorklist} from '../lib/nutrition-worklist-store.ts';
import {filterNutritionWorklist} from '../lib/nutrition-worklist.ts';
import {wellnessStore} from '../lib/wellness-store.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {staffClientHref,staffClientTarget} from '../lib/staff-navigation.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'},other={userId:'other-dietitian',email:'other@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const now='2026-12-04T10:00:00Z',day='2026-12-04',u=client.userId;
const sample=()=>({...emptyPersonalPlan(),title:'SYNTHETIC personal care plan',goals:['adequacy','variety'],meals:[{time:'breakfast',context:'all-days',foods:['bread','eggs'],alternatives:['oats'],description:'SYNTHETIC meal discussion',alternativesNote:'SYNTHETIC options'}],allergies:'SYNTHETIC allergy review',clinicalContext:'SYNTHETIC clinical notes',followup:'SYNTHETIC follow-up topic',followupDay:day});
async function fixture(t){
 const f=platform(t,{now});await f.connect();
 for(const actor of [diet,other]){await f.care.saveStaff(doctor,{email:actor.email,name:'Synthetic professional',role:'dietitian',active:true});verifySyntheticDietitian(f,actor.email);}
 const inv=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email,other.email]});await f.care.acceptInvite(client,{code:inv.code,consent:true});
 return {...f,s:personalNutritionPlanStore(f.db,config),work:()=>nutritionWorklist(f.db,diet,config)};
}
const create=(content=sample(),previousId=null)=>({action:'create',id:randomUUID(),previousId,content});
const act=(p,action,extra={})=>({id:p.id,editVersion:p.editVersion,action,...extra});
const publish=p=>act(p,'publish',{confirmed:true,adequacyReviewed:true,clinicalReviewed:true});
test('manual draft is private, only exact verified dietitian approves it, patient sees immutable approved version',async t=>{
 const f=await fixture(t);
 for(const a of [doctor,coach,stranger,other]){await assert.rejects(()=>f.s.list(a,u),e=>e.status===403);await assert.rejects(()=>f.s.change(a,u,create()),e=>e.status===403);}
 assert.equal((await f.s.list(client,u)).canManage,false);
 await assert.rejects(()=>f.s.change(client,u,create()),e=>e.status===403);
 const req=create(),draft=(await f.s.change(diet,u,req)).plans[0];
 assert.equal(draft.state,'draft');assert.equal(draft.revision,1);assert.equal(draft.editVersion,1);
 assert.deepEqual((await f.s.list(client,u)).plans,[]);
 assert.deepEqual((await onboardingStore(f.db,config).export(client)).personalNutritionPlans,[]);
 let queue=(await f.work()).clients[0];assert.equal(queue.personalPlanDraft,true);assert.equal(queue.personalPlanActive,false);assert.equal(queue.planRecorded,false);assert.ok(!JSON.stringify(queue).includes('SYNTHETIC'));
 assert.equal(filterNutritionWorklist([queue],'','plan-draft').length,1);
 await assert.rejects(()=>f.s.change(diet,u,create()),e=>e.status===409);
 await assert.rejects(()=>f.s.change(diet,u,{...publish(draft),adequacyReviewed:false}),e=>e.status===400);
 const saved=(await f.s.change(diet,u,act(draft,'save',{content:{...sample(),title:'SYNTHETIC changed'}}))).plans[0];assert.equal(saved.editVersion,2);
 await assert.rejects(()=>f.s.change(diet,u,publish(draft)),e=>e.status===409);
 const approved=(await f.s.change(diet,u,publish(saved))).plans[0];assert.equal(approved.state,'published');
 const b=await f.s.list(client,u);assert.equal(b.activeId,approved.id);assert.equal((await wellnessStore(f.db,config).bundle(client,u)).personalPlanRecorded,true);assert.equal(b.plans[0].content.title,'SYNTHETIC changed');assert.equal(b.plans[0].content.meals[0].foods[0],'bread');assert.ok(!JSON.stringify(b).includes(diet.email));assert.ok(!JSON.stringify(b).includes(diet.userId));
 queue=(await f.work()).clients[0];assert.equal(queue.personalPlanActive,true);assert.equal(queue.personalPlanDraft,false);assert.equal(queue.planRecorded,true);
 await assert.rejects(()=>f.s.change(diet,u,act(approved,'save',{content:sample()})),e=>e.status===409);
 assert.throws(()=>f.sql.prepare("UPDATE personal_nutrition_plans SET content_json='{}',edit_version=edit_version+1 WHERE id=?").run(approved.id),/invalid nutrition plan transition/);
 const exp=await onboardingStore(f.db,config).export(client);assert.equal(exp.personalNutritionPlans.length,1);assert.ok(!JSON.stringify(exp.personalNutritionPlans).includes(diet.email));
});
test('revision, discard, supersession and withdrawal never reactivate older care plans',async t=>{
 const f=await fixture(t);
 const a=(await f.s.change(diet,u,create())).plans[0];await f.s.change(diet,u,publish(a));
 const first=(await f.s.list(diet,u)).plans[0];
 await assert.rejects(()=>f.s.change(diet,u,create(sample())),e=>e.status===409);
 const discarded=(await f.s.change(diet,u,create(sample(),first.id))).plans[0];await f.s.change(diet,u,act(discarded,'discard',{confirmed:true}));
 const second=(await f.s.change(diet,u,create({...sample(),title:'SYNTHETIC revision 3'},first.id))).plans[0];assert.equal(second.revision,3);assert.equal((await f.s.list(client,u)).activeId,first.id);
 await f.s.change(diet,u,publish(second));let b=await f.s.list(client,u);assert.equal(b.activeId,second.id);assert.equal(b.plans.length,2);
 await assert.rejects(()=>f.s.change(diet,u,act(first,'withdraw',{confirmed:true})),e=>e.status===409);
 const latest=(await f.s.list(diet,u)).plans.find(x=>x.id===second.id);await f.s.change(diet,u,act(latest,'withdraw',{confirmed:true}));
 b=await f.s.list(client,u);assert.equal(b.activeId,null);assert.equal(b.plans.find(x=>x.id===second.id).state,'withdrawn');assert.equal(b.plans.length,2);
 const next=(await f.s.change(diet,u,create(sample(),second.id))).plans[0];assert.equal(next.revision,4);
 assert.deepEqual((await f.s.list(diet,u,50)).plans,[]);
 assert.equal(staffClientTarget(staffClientHref('x','nutrition','personal-plan')).focus,'personal-plan');
});
test('clinical consent and role must survive final write; changing dietitian does not reveal prior plans',async t=>{
 const f=await fixture(t),draft=(await f.s.change(diet,u,create())).plans[0];
 const prepare=f.db.prepare.bind(f.db);let raced=false;
 f.db.prepare=q=>{const s=prepare(q);if(q.startsWith("UPDATE personal_nutrition_plans SET state='published'")&&!raced){raced=true;f.sql.prepare("UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?").run(u,diet.email);}return s;};
 await assert.rejects(()=>f.s.change(diet,u,publish(draft)),e=>e.status===409);assert.deepEqual((await f.s.list(client,u)).plans,[]);
 assert.equal((await f.s.list(diet,u)).available,false);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?").run(u,diet.email);await f.s.change(diet,u,publish(draft));assert.equal((await f.s.list(client,u)).activeId,draft.id);
 const switched=personalNutritionPlanStore(f.db,{...config,liorEmail:other.email});assert.deepEqual((await switched.list(other,u)).plans,[]);assert.equal((await switched.list(client,u)).activeId,null);assert.equal((await switched.list(client,u)).plans.length,1);const otherDraft=(await switched.change(other,u,create())).plans[0];await switched.change(other,u,publish(otherDraft));assert.equal((await switched.list(client,u)).activeId,otherDraft.id);assert.equal((await f.s.list(client,u)).activeId,null);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'health',CONSENT_REVISION,'2099-01-01');
 assert.equal((await f.s.list(diet,u)).available,false);const history=await f.s.list(client,u);assert.equal(history.activeId,null);assert.equal(history.plans.length,2);assert.deepEqual((await f.work()).clients,[]);
});
test('validation: no numerical diet targets, no unsupported food IDs or automatic substitutions',async t=>{
 assert.equal(new Set(nutritionFoods.map(x=>x.id)).size,nutritionFoods.length);
 const p=parsePersonalPlan(sample(),day);assert.equal(canPublishPersonalPlan(p,day),true);
 for(const v of [{...sample(),calories:1000},{...sample(),goals:['weight-loss']},{...sample(),meals:[{...sample().meals[0],foods:['not-in-library']}]},{...sample(),meals:[{...sample().meals[0],foods:['bread','bread']}]},{...sample(),meals:[{...sample().meals[0],grams:50}]},{...sample(),followupDay:'2026-12-03'}])assert.throws(()=>parsePersonalPlan(v,day));
 const f=await fixture(t),draft=(await f.s.change(diet,u,create({...emptyPersonalPlan(),title:'SYNTHETIC unfinished'}))).plans[0];await assert.rejects(()=>f.s.change(diet,u,publish(draft)),e=>e.status===400);
});
test('account deletion locks late writes and hides all own plans',async t=>{
 const f=await fixture(t),draft=(await f.s.change(diet,u,create())).plans[0];
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,'2026-12-04')").run(u,randomUUID(),doctor.userId);
 await assert.rejects(()=>f.s.change(diet,u,publish(draft)),e=>e.status===403);await assert.rejects(()=>f.s.list(client,u),e=>e.status===403);
 assert.throws(()=>f.sql.prepare("UPDATE personal_nutrition_plans SET content_json='{}',edit_version=edit_version+1 WHERE id=?").run(draft.id),/write barrier/);
});
