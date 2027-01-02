import test from 'node:test';
import assert from 'node:assert/strict';
import {readinessForToday} from '../lib/pre-workout-readiness.ts';

const today='2027-01-02';
const data={sleep:7.5,energy:6,stress:3,note:''};
const report={id:'synthetic-report',version:1,kind:'readiness',day:today,data};
const read=(records,day=today)=>readinessForToday({today:day,records});
test('a verified empty day and a broken response have different states',()=>{
 assert.equal(read([]),null);
 assert.equal(read([{kind:'daily'}, {...report,day:'2027-01-01'}]),null);
 for(const records of [undefined,null,{},'missing',[null],[{}],[report,report],[{...report,day:undefined}]])
  assert.equal(read(records),undefined);
 for(const day of [null,'','2027-02-29','2027-01-02 12:00'])assert.equal(read([],day),undefined);
});
test('readiness keeps a valid saved report including zero values',()=>{
 assert.equal(read([{kind:'daily'},report]),report);
 const zero={...report,data:{sleep:0,energy:0,stress:0}};
 assert.equal(read([zero]),zero);
});
test('a report with unusable values cannot be displayed or offered as a fresh entry',()=>{
 for(const patch of [{id:''},{version:0},{data:null},{data:{}},{data:{...data,sleep:25}},
  {data:{...data,sleep:'7'}},{data:{...data,energy:2.5}},{data:{...data,stress:-1}},
  {data:{...data,energy:11}},{data:{...data,note:{}}}])
  assert.equal(read([{...report,...patch}]),undefined);
});
