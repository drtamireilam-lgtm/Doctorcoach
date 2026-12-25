import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPrescription,parsePlanItem} from '../lib/training.ts';
import {programDecimalPatch} from '../lib/program-decimal.ts';
import {fromKg,toKg} from '../lib/load-units.ts';
import {programComparisonDose,programLoadLabel,openingWeightLabel} from '../lib/program-dose-display.ts';

const side=parsePlanItem({...defaultPrescription('bench'),sets:3,reps:8,weight:toKg(45,'lb'),
  load:{sourceUnit:'lb',sourceValue:45,basis:'per-side'},effortScale:'rir',targetRpe:7,targetRpes:[7,null,10]});
const total={...side,load:{...side.load,basis:'total'}};

for(const english of [false,true]){
  const language=english?'EN':'HE';
  test(language+' distinguishes identical numeric loads with different bases in editor and comparison',()=>{
    const initial=structuredClone(side);
    assert.notEqual(programComparisonDose(side,english),programComparisonDose(total,english));
    assert.equal(programLoadLabel(side,english),english?'45 lb per side':'45 lb לכל צד');
    assert.equal(programLoadLabel(total,english),'45 lb');
    assert.ok(programComparisonDose(side,english).includes(programLoadLabel(side,english)));
    assert.equal(openingWeightLabel(side,english),english?'Opening weight (kg per side)':'משקל פתיחה (ק״ג לכל צד)');
    assert.equal(openingWeightLabel(total,english),english?'Opening weight (kg)':'משקל פתיחה (ק״ג)');
    assert.deepEqual(side,initial);
  });
  test(language+' compares the active set targets and ranges, including an explicit blank and RIR zero',()=>{
    const ranges={...side,setReps:[{min:8,max:10},{min:6,max:8},{min:4,max:4}]};
    const dose=programComparisonDose(ranges,english);
    assert.match(dose,/RIR 3 \/ — \/ 0/);
    assert.match(dose,/8–10 \/ 6–8 \/ 4/);
    assert.notEqual(dose,programComparisonDose({...ranges,targetRpes:[7,7,10]},english));
    assert.notEqual(dose,programComparisonDose({...ranges,effortScale:'rpe'},english));
    assert.ok(programComparisonDose({...side,unit:'seconds'},english).includes(english?'seconds':'שניות'));
  });
}
test('kg, explicit zero and unspecified are distinct, even with no load metadata',()=>{
  const base={...defaultPrescription('bench'),weight:0,weightUnspecified:false};
  assert.equal(programLoadLabel(base,true),'0 kg');
  assert.equal(programLoadLabel({...base,weight:82.125},false),'82.125 kg');
  assert.equal(programLoadLabel({...base,weightUnspecified:true},true),'Weight unspecified');
  assert.equal(programLoadLabel({...base,weightUnspecified:true},false),'לא הוגדר משקל');
});

test('a decimal kg edit on a per-side lb prescription retains the basis and precise load',()=>{
  const edited=programDecimalPatch(side,'weight','20,5');
  const saved=parsePlanItem({...side,...edited,load:{...side.load,sourceValue:fromKg(edited.weight,'lb')}});
  assert.equal(programLoadLabel(saved,true),'20.5 kg per side');
  assert.equal(programLoadLabel(saved,false),'20.5 kg לכל צד');
  assert.equal(saved.load.sourceUnit,'lb');
  assert.deepEqual(saved.targetRpes,side.targetRpes);
  assert.notEqual(programComparisonDose(saved,true),programComparisonDose(side,true));
});
