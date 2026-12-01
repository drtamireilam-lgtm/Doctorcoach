import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSetDictation} from '../lib/set-dictation.ts';
import {previewNextSetLoad} from '../lib/set-load.ts';
const opts={unit:'reps',displayUnit:'kg'};
test('Hebrew and English report actual weight, reps, effort',()=>{
 for(const text of ['עשיתי 80 קילו, 8 חזרות, RPE 7','I did 80 kg, 8 reps, RPE 7','עשיתי שמונים קילו שמונה חזרות אר פי אי שבע']){
  assert.deepEqual(parseSetDictation(text,opts),{ok:true,values:{weight:80,amount:8,actualRpe:7}});
 }
});
test('Half effort, spoken values, pounds and explicit weight label',()=>{
 assert.deepEqual(parseSetDictation('weight 80 reps 8 RPE seven point five',opts),{ok:true,values:{weight:80,amount:8,actualRpe:7.5}});
 const p=parseSetDictation('100 lb 8 reps RIR 2',opts);assert.equal(p.values.weight,45.359237);assert.equal(p.values.actualRpe,8);
});
test('Conflicting, missing and negated numbers cannot be silently saved',()=>{
 for(const text of ['80 kg 8 reps','80 kg 8 reps RPE 7 RPE 8','80 kg 8 reps RPE 7 not 8','80 kg 8 reps RPE 7 and 90 kg','80 kg 8 reps target RPE 7','80 kg 8 reps RPE -7','80 kg 8 reps RPE 7.2','80 kg 0 reps RPE 7','2000 kg 8 reps RPE 7','80 kg 8 reps RPE 7 pain 5'])assert.equal(parseSetDictation(text,opts).ok,false,text);
});
test('Time values and explicit units are matched without confusing repetitions',()=>{
 assert.deepEqual(parseSetDictation('0 kg 2 minutes RPE 6',{unit:'seconds',displayUnit:'kg'}),{ok:true,values:{weight:0,amount:120,actualRpe:6}});
 assert.equal(parseSetDictation('0 kg 2 minutes RPE 6',opts).reason,'unit');
 assert.equal(parseSetDictation('0 kg 90 seconds RPE 6',{unit:'minutes',displayUnit:'kg'}).reason,'invalid');
});
test('Per-side and total load ambiguity is blocked',()=>{
 assert.equal(parseSetDictation('20 kg per side 8 reps RPE 7',opts).reason,'basis');
 assert.equal(parseSetDictation('20 kg total 8 reps RPE 7',{...opts,perSide:true}).reason,'basis');
 assert.deepEqual(parseSetDictation('20 kg לכל צד 8 חזרות RPE 7',{...opts,perSide:true}),{ok:true,values:{weight:20,amount:8,actualRpe:7}});
});
test('Existing next-set calculation consumes actual report; pain and target remain independent',()=>{
 const result=parseSetDictation('60 kg 10 reps RPE 6',opts);assert.equal(result.ok,true);
 const item={exerciseId:'bench',sets:2,reps:10,unit:'reps',weight:60,name:'Bench',notes:'',targetRpe:8,workoutSection:'main',results:[{done:false,amount:10,weight:60,actualRpe:null,painDuring:null},{done:false,amount:10,weight:60,actualRpe:null,painDuring:null}]};
 const draft={...item.results[0],...result.values,targetRpe:8};
 assert.ok(previewNextSetLoad(item,0,{before:0,after:null},draft,0).weight>60);
 assert.equal(previewNextSetLoad(item,0,{before:0,after:null},{...draft,painDuring:4},0).weight,null);
});
