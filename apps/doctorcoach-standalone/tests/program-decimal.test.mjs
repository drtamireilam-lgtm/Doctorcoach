import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPrescription,parsePlanItem} from '../lib/training.ts';
import {programDecimalPatch} from '../lib/program-decimal.ts';
import {toKg} from '../lib/load-units.ts';

const item={...defaultPrescription('bench'),sets:3,weight:82.5,targetRpe:7};
test('coach opening weight distinguishes unspecified, explicit zero and decimal kilograms',()=>{
  for(const [text,kg,missing] of [['',0,true],['0',0,false],['82,50',82.5,false],['82.125',82.125,false],['1000',1000,false]]){
    const patch=programDecimalPatch(item,'weight',text);
    assert.deepEqual(patch,{weight:kg,weightUnspecified:missing});
    assert.equal(parsePlanItem({...item,...patch}).weight,kg);
  }
  for(const text of ['82,','82,,5','1e2','-1','1000,1'])assert.equal(programDecimalPatch(item,'weight',text),null);
});

test('uniform RPE and RIR edits leave opening weight and original load units intact',()=>{
  const load={sourceUnit:'lb',sourceValue:175,basis:'total'};
  for(const [effortScale,raw,expected] of [['rpe','8,5',8.5],['rir','0,5',9.5],['rir','0',10],['rpe','',null]]){
    const original={...item,effortScale,weight:toKg(load.sourceValue,'lb'),load};
    const patch=programDecimalPatch(original,'target',raw);
    assert.deepEqual(patch,{targetRpe:expected,targetRpes:Array(3).fill(expected)});
    const saved=parsePlanItem({...original,...patch});
    assert.equal(saved.weight,original.weight);
    assert.deepEqual(saved.load,load);
  }
  for(const text of ['0','7,','7,25','7.5.5','11'])assert.equal(programDecimalPatch(item,'target',text),null);
});

test('editing one target keeps the other sets, uniform fallback and opening weight',()=>{
  for(const [effortScale,raw,expected] of [['rir','0,5',9.5],['rpe','8,5',8.5],['rir','0',10],['rpe','',null]]){
    const original={...item,effortScale,targetRpes:[6,7,null]};
    const patch=programDecimalPatch(original,1,raw);
    assert.deepEqual(patch,{targetRpes:[6,expected,null]});
    const saved=parsePlanItem({...original,...patch});
    assert.equal(saved.targetRpe,7);
    assert.equal(saved.weight,82.5);
    assert.deepEqual(saved.targetRpes,[6,expected,null]);
    assert.deepEqual(original.targetRpes,[6,7,null]);
  }
  assert.deepEqual(programDecimalPatch(item,0,'7.5'),{targetRpes:[7.5,7,7]});
  for(const index of [-1,0.5,3])assert.equal(programDecimalPatch(item,index,'8'),null);
  for(const raw of ['8,','8.25','85'])assert.equal(programDecimalPatch(item,1,raw),null);
});

test('set count changes retain independent targets and apply the default only to added sets',()=>{
  const plan={...item,targetRpes:[6,null,8.5]};
  const grown=programDecimalPatch(plan,'sets','12');
  assert.deepEqual(grown,{sets:12,targetRpes:[6,null,8.5,...Array(9).fill(7)]});
  assert.deepEqual(programDecimalPatch(plan,'sets','2'),{sets:2,targetRpes:[6,null]});
  assert.deepEqual(programDecimalPatch(item,'sets','20'),{sets:20});
  assert.deepEqual(plan.targetRpes,[6,null,8.5]);
  for(const raw of ['','0','21','1.5','2,0','1e2','-1','1 2'])assert.equal(programDecimalPatch(plan,'sets',raw),null);
});

test('program-decimal requires explicit digits when both kg interpretations fit',()=>{
  for(const [text,expected] of [['1,000',null],[' 1,000 ',null],['1000',1000],['1.000',1],['96,375',96.375],['0,125',0.125]])
    assert.equal(programDecimalPatch(item,'weight',text)?.weight??null,expected,text);
});

test('plan counts use whole units and keep the last committed range during edits',()=>{
  for(const [unit,max] of [['reps',100],['seconds',3600],['minutes',180]]){
    const dose={...item,unit};
    for(const text of ['8,5','8.5','1e1','0','',String(max+1)])
      assert.equal(programDecimalPatch(dose,'reps',text),null,text);
    assert.deepEqual(programDecimalPatch(dose,'reps',String(max)),{reps:max});
  }
  const range={...item,reps:8,repsMax:12};
  assert.equal(programDecimalPatch(range,'reps','13'),null);
  assert.deepEqual(programDecimalPatch(range,'reps','12'),{reps:12});
  assert.equal(programDecimalPatch({...item,unit:'seconds'},'repsMax','30'),null);
  for(const text of ['7','9,5','101','1e1'])assert.equal(programDecimalPatch(range,'repsMax',text),null,text);
  assert.deepEqual(programDecimalPatch(range,'repsMax',''),{repsMax:null});
  assert.deepEqual(programDecimalPatch(range,'repsMax','8'),{repsMax:8});
});
