import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWellness} from '../lib/wellness.ts';
import {nutritionCareOverview} from '../lib/nutrition-care-pathway.ts';
import {visibleTeamProfiles,photoMembers} from '../lib/team-profiles.ts';
const assessment={goal:'Synthetic care goal',diagnoses:'Synthetic condition',medications:'Synthetic medication',supplements:'Synthetic supplement',accessNeeds:'Synthetic access needs'};
const weekly={success:'Synthetic report',appetite:'reduced',tolerance:'some-issues',access:'difficult'};
test('optional clinical context is stored as bounded self-report without generated prescriptions',()=>{
 const a=parseWellness('assessment',assessment);for(const k of ['diagnoses','medications','supplements','accessNeeds'])assert.equal(a[k],assessment[k]);
 assert.throws(()=>parseWellness('assessment',{...assessment,medications:'x'.repeat(1501)}));
 assert.deepEqual(Object.fromEntries(['appetite','tolerance','access'].map(k=>[k,parseWellness('weekly',weekly)[k]])),{appetite:'reduced',tolerance:'some-issues',access:'difficult'});
 assert.throws(()=>parseWellness('weekly',{...weekly,appetite:'clinical-diagnosis'}));
 assert.throws(()=>parseWellness('weekly',{...weekly,tolerance:2}));
 assert.equal('appetite' in parseWellness('weekly',{success:'Legacy report'}),false);
});
const record=(kind,slot,updatedAt)=>({id:kind+slot,kind,slot,day:slot,data:{},version:1,authorName:'Synthetic',updatedAt});
test('care pathway reflects documentation, matches weekly replies by slot, and discards stale reviews',()=>{
 const w='2026-11-30',older='2026-11-23',records=[record('assessment','current','2026-11-20T12:00:00Z'),record('weekly',w,'2026-12-01T12:00:00Z'),record('weeklyReview',w,'2026-12-01T11:00:00Z'),record('weekly',older,'2026-11-23T12:00:00Z'),record('weeklyReview',older,'2026-11-24T12:00:00Z')];
 const b={records,canNutrition:true,self:true,canPlan:false};
 assert.equal(nutritionCareOverview(b,w).pendingReviewCount,1);
 assert.equal(nutritionCareOverview(b,w).weeklyRecorded,true);
 assert.equal(nutritionCareOverview(b,w).assessmentRecorded,true);
 assert.equal(nutritionCareOverview(b,w).planRecorded,false);
 assert.equal(nutritionCareOverview({...b,canNutrition:false},w),null);
 assert.equal(nutritionCareOverview({...b,records:[...records.filter(r=>!(r.kind==='weeklyReview'&&r.slot===w)),record('weeklyReview',w,'2026-12-01T13:00:00Z')]},w).pendingReviewCount,0);
});
test('Lior is an explicitly supplied clinical dietitian profile, not an account grant or photo publication',()=>{
 const l=visibleTeamProfiles.find(p=>p.id==='lior');assert.equal(l.name,'ליאור זליקסון');assert.equal(l.instagram,'');assert.ok(!photoMembers.includes('lior'));assert.ok(l.bio.includes('אימות מקצועי'));
});
test('food and tolerance journal can be recorded without weighing, targets or calorie calculations',()=>{
 const p=parseWellness('daily',{mealDescription:'Synthetic account of meals',toleranceNotes:'Synthetic experience',hydrationContext:'Synthetic drinks',dayType:'unspecified'});
 assert.equal(p.mealDescription,'Synthetic account of meals');assert.equal(p.toleranceNotes,'Synthetic experience');assert.equal(p.hydrationContext,'Synthetic drinks');
 assert.equal(p.weight,null);assert.equal(p.adherence,null);assert.equal(p.dayType,null);
 assert.throws(()=>parseWellness('daily',{mealDescription:'   '}));
 assert.throws(()=>parseWellness('daily',{mealDescription:'x'.repeat(1501)}));
});
test('patient-provided lab context and professional follow-up topics remain human-authored text',()=>{
 const a=parseWellness('assessment',{goal:'Synthetic goal',labContext:'SYNTHETIC test date and units',careQuestions:'SYNTHETIC question'});
 assert.equal(a.labContext,'SYNTHETIC test date and units');assert.equal(a.careQuestions,'SYNTHETIC question');
 const r=parseWellness('weeklyReview',{response:'Synthetic response',followUp:'Synthetic topic to discuss'});
 assert.equal(r.followUp,'Synthetic topic to discuss');assert.throws(()=>parseWellness('weeklyReview',{response:'Synthetic response',followUp:'x'.repeat(1501)}));
});
