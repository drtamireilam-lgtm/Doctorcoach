import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPainModificationReview} from '../lib/pain-modifications.ts';
import {painStructures,painModelVersion} from '../lib/anatomy-pain.ts';
import {exercises} from '../lib/content.ts';
const structure=painStructures.find(s=>s.learningId==='pectoralis-major');
const report={id:'report',createdAt:'2026-11-01T10:00:00Z',data:{structureId:structure.id,side:structure.side,modelVersion:painModelVersion,intensity:3,occurredAt:'2026-11-01T10:00:00Z',exerciseId:'bench'}};
const input={ownerId:'owner',bundle:{ownerId:'owner',records:[report]},items:[{exerciseId:'bench',occurrenceId:'slot'}],catalog:exercises,restrictions:{known:true,blockedExerciseIds:[],blockedFamilies:[],blockedMuscleSlugs:[],availableEquipment:[]}};
test('pain review rejects another owner before exposing records',()=>assert.throws(()=>buildPainModificationReview({...input,ownerId:'other'}),/owner/i));
test('review reuses anatomical roles and preserves private report context without changing plan',()=>{const before=JSON.stringify(input);const rows=buildPainModificationReview(input);assert.equal(rows[0].affected[0].role,'primary');assert.equal(rows[0].report,report);assert.equal(JSON.stringify(input),before);});
test('unknown restrictions prevent alternatives; explicit block overrides approved alternative',()=>{const items=[{exerciseId:'bench',approvedSubstitutions:['barbell-bench']}];assert.deepEqual(buildPainModificationReview({...input,items,restrictions:{known:false}})[0].affected[0].alternatives,[]);assert.equal(buildPainModificationReview({...input,items,restrictions:{...input.restrictions,blockedExerciseIds:['barbell-bench']}})[0].affected[0].alternatives.some(e=>e.exerciseId==='barbell-bench'),false);});
test('old model and unknown mapping remain uncertain rather than unrelated',()=>{const rows=buildPainModificationReview({...input,bundle:{ownerId:'owner',records:[{...report,data:{...report.data,modelVersion:'old'}}]}});assert.equal(rows[0].affected[0].role,'uncertain');assert.deepEqual(rows[0].affected[0].alternatives,[]);});

test('candidate matching requires explicit family, shared muscles and available equipment; restrictions dominate',()=>{const catalog=exercises.filter(e=>['bench','barbell-bench','goblet'].includes(e.id)).map(e=>({...e,equipment:e.id==='barbell-bench'?'barbell':'dumbbell'}));const restrictions={known:true,availableEquipment:['barbell','dumbbell']};const rows=buildPainModificationReview({...input,catalog,restrictions});assert.deepEqual(rows[0].affected[0].alternatives.map(e=>e.exerciseId),['barbell-bench']);for(const extra of [{hold:true},{blockedMuscleSlugs:['pectoralis-major']},{availableEquipment:[]}])assert.deepEqual(buildPainModificationReview({...input,catalog,restrictions:{...restrictions,...extra}})[0].affected[0].alternatives,[]);assert.equal(buildPainModificationReview({...input,catalog:catalog.map(e=>({...e,equipment:undefined})),restrictions})[0].affected[0].alternatives.length,0);});
test('approved-only candidates belong to the exact source occurrence, not another item',()=>{const catalog=exercises.filter(e=>['bench','barbell-bench','incline-db'].includes(e.id)).map(e=>({...e,equipment:'dumbbell'}));const restrictions={known:true,approvedOnly:true};const items=[{exerciseId:'bench',occurrenceId:'first',approvedSubstitutions:['barbell-bench']},{exerciseId:'bench',occurrenceId:'second',approvedSubstitutions:['incline-db']},{exerciseId:'bench',occurrenceId:'third'}];const affected=buildPainModificationReview({...input,catalog,items,restrictions})[0].affected;assert.deepEqual(affected.map(a=>a.alternatives.map(e=>e.exerciseId)),[['barbell-bench'],['incline-db'],[]]);assert.deepEqual(buildPainModificationReview({...input,catalog,items,restrictions:{...restrictions,hold:true}})[0].affected.flatMap(a=>a.alternatives),[]);});
test('request identity survives lost-response retries and changes only for distinct owner or request data',async()=>{const {painModificationRequestId,painModificationShareSupported}=await import('../lib/pain-modifications.ts');const cache=new Map();let serial=0;const makeId=()=>`request-${++serial}`;const payload={ownerId:'owner',reportId:'report',coachEmail:'coach@example.test',exerciseId:'bench',occurrenceId:'slot',candidateExerciseId:'barbell-bench',notes:''};const first=painModificationRequestId(cache,payload,makeId);assert.equal(painModificationRequestId(cache,{...payload},makeId),first);for(const patch of [{ownerId:'other'},{coachEmail:'other@example.test'},{candidateExerciseId:'incline-db'},{notes:'different'},{occurrenceId:'other-slot'},{reportId:'other-report'}])assert.notEqual(painModificationRequestId(cache,{...payload,...patch},makeId),first);assert.equal(painModificationShareSupported('bench',exercises),true);assert.equal(painModificationShareSupported('bench',[]),false);assert.equal(painModificationShareSupported('custom:private',[{id:'custom:private'}]),false);});
test('multiple pain reports preserve history without repeating the same exercise occurrence in a review',()=>{
 const records=['a','a','b'].map((occurrenceId,index)=>({...report,id:String(index),data:{...report.data,occurrenceId}}));
 const items=records.map(r=>({exerciseId:r.data.exerciseId,occurrenceId:r.data.occurrenceId}));
 const rows=buildPainModificationReview({...input,bundle:{...input.bundle,records},items});
 assert.equal(rows.length,3);
 for(const row of rows){
  assert.deepEqual(row.affected.map(item=>item.occurrenceId),['a','b']);
  assert.deepEqual(row.affected.filter(item=>item.reportedExercise).map(item=>item.occurrenceId),[row.report.data.occurrenceId]);
 }
});
test('a shared occurrence label does not merge different exercises or unkeyed plan rows',()=>{
 const items=[{exerciseId:'bench',occurrenceId:'same'},{exerciseId:'goblet',occurrenceId:'same'},{exerciseId:'bench'},{exerciseId:'bench'}];
 const unknown={...report,data:{...report.data,modelVersion:'old'}};
 const [row]=buildPainModificationReview({...input,bundle:{...input.bundle,records:[unknown]},items});
 assert.deepEqual(row.affected.map(({exerciseId,occurrenceId})=>[exerciseId,occurrenceId]),items.map(i=>[i.exerciseId,i.occurrenceId]));
});
