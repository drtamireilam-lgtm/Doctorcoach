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
