import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultPrescription,nextLoad} from '../lib/training.ts';
import {progressionProposal} from '../lib/program-progression.ts';
import {openingSetLoad} from '../lib/set-load.ts';

function completed(weight,actualRpe){
 const plan={...defaultPrescription('goblet'),dayId:'1',sets:2,reps:5,weight,targetRpe:8};
 const results=Array.from({length:2},()=>({done:true,weight,weightSource:'manual',amount:5,actualRpe}));
 const saved={...plan,results};
 const session={id:'synthetic',programId:'p',status:'completed',startedAt:'2026-10-01T10:00:00Z',
  finishedAt:'2026-10-01T11:00:00Z',before:0,after:0,items:[saved]};
 const current={...plan,results:results.map(r=>({...r,done:false,weightSource:undefined,actualRpe:null}))};
 return {plan,saved,session,current};
}

for(const [actual,expected] of [
 [7,[0.125,0.38,1.125,5,10.25,15.25,82,102.5]],
 [9,[0.125,0.38,1.125,5,9.75,14.75,78.25,97.5]],
])test('next workout stays within the stated change after correcting actual RPE to '+actual,()=>{
 const loads=[0.125,0.38,1.125,5,10,15,80.125,100];
 for(const [index,weight] of loads.entries()){
  const {plan,saved,session,current}=completed(weight,8);
  assert.equal(nextLoad(saved,session).weight,weight);
  saved.results.forEach(row=>row.actualRpe=actual);
  const before=structuredClone({plan,session,current});
  const progress=nextLoad(saved,session);
  const coach=progressionProposal(plan,'p',{history:[session]});
  const opening=openingSetLoad(current,[session]);
  assert.deepEqual([progress.weight,coach.weight,opening.weight],Array(3).fill(expected[index]),String(weight));
  assert.equal(coach.reason,progress.text);
  assert.match(progress.text,expected[index]===weight?/אותו עומס/:/עד 2\.5%/);
  assert.deepEqual({plan,session,current},before);
 }
});

test('quarter-kilo steps cannot exaggerate an adjustment or move a hold',()=>{
 const {saved,session}=completed(1,8);
 for(const actual of [7,8,9]){
  for(let n=1;n<=8000;n++){
   const weight=n/8;
   saved.results.forEach(r=>Object.assign(r,{weight,actualRpe:actual}));
   const proposal=nextLoad(saved,session).weight;
   assert.ok(proposal>0&&proposal<=1000);
   assert.ok(Math.abs(proposal-weight)*40<=weight,`${weight} to ${proposal} at ${actual}`);
   if(proposal!==weight){
    assert.ok(Number.isInteger(proposal*4));
    assert.equal(Math.sign(proposal-weight),Math.sign(8-actual));
   }
  }
 }
});

test('Hebrew and English distinguish a limited change from keeping the same load',()=>{
 const catalog=lang=>JSON.parse(readFileSync(new URL('../lib/locales/'+lang+'.json',import.meta.url),'utf8'));
 const he=catalog('he'),en=catalog('en');
 for(const [actual,expected] of [[7,'increase by up to 2.5%'],[8,'keep the same load'],[9,'decrease by up to 2.5%']]){
  const {saved,session}=completed(15,actual);
  const label=nextLoad(saved,session).text;
  assert.equal(en[he.indexOf(label)],'Discuss with your coach: '+expected);
 }
});
