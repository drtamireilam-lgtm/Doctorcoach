import test from 'node:test';
import assert from 'node:assert/strict';
import {readinessForToday,saveWorkoutReadiness} from '../lib/pre-workout-readiness.ts';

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

const owner='synthetic-A';
const scope={today,self:true,viewerId:owner,ownerId:owner};
const update={...report,data:{...data,energy:9,note:'  synthetic  ',recovery:0,fatigue:null}};
const confirmed={...update,version:2,data:{...update.data,note:'synthetic'}};
const good={...scope,records:[confirmed]};
function intercept(t,...responses){
 const methods=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'/api/wellness');
  methods.push(init.method);
  if(init.method==='POST')assert.equal(JSON.parse(init.body).expectedViewerId,owner);
  const next=responses.shift();
  if(next==='lost')throw new Error('test connection dropped');
  return typeof next==='number'?Response.json({error:'test failure'},{status:next}):Response.json(next);
 });
 return methods;
}
test('a confirmed first readiness report needs no second request',async t=>{
 const response={...scope,records:[report]};
 const calls=intercept(t,response);
 assert.deepEqual(await saveWorkoutReadiness({...report,version:0},owner,true),response);
 assert.deepEqual(calls,['POST']);
});
for(const fault of ['lost',502,'stale','empty']){
 test('one read confirms an uncertain readiness update without reposting · '+fault,async t=>{
  const first=fault==='stale'?{...scope,records:[report]}:fault==='empty'?{...scope,records:[]}:fault;
  const calls=intercept(t,first,good);
  assert.deepEqual(await saveWorkoutReadiness(update,owner,true),good);
  assert.deepEqual(calls,['POST','GET']);
 });
}
for(const [field,change] of Object.entries({
 id:{id:'another'},day:{day:'2027-01-01'},version:{version:1},kind:{kind:'daily'},
 ...Object.fromEntries(Object.entries({energy:6,stress:0,sleep:7,note:'changed',recovery:null,fatigue:0}).map(
  ([key,value])=>[key,{data:{...confirmed.data,[key]:value}}])),
})){
 test('a different '+field+' cannot confirm readiness or clear the draft',async t=>{
  const wrong={...scope,records:[{...confirmed,...change}]};
  const calls=intercept(t,wrong,wrong);
  await assert.rejects(saveWorkoutReadiness(update,owner,true),/couldn.t confirm/);
  assert.deepEqual(calls,['POST','GET']);
 });
}
for(const [label,response] of Object.entries({expired:401,denied:403,viewer:{...good,viewerId:'other'},owner:{...good,ownerId:'other'},staff:{...good,self:false}})){
 test('stop on account change during readiness save or its recovery · '+label,async t=>{
  const calls=intercept(t,response,'lost',response);
  for(let i=0;i<2;i++)await assert.rejects(saveWorkoutReadiness(update,owner,false),e=>[401,403].includes(e.status));
  assert.deepEqual(calls,['POST','POST','GET']);
 });
}
test('validation failure and version conflict are final responses',async t=>{
 const calls=intercept(t,400,409);
 for(const status of [400,409])await assert.rejects(saveWorkoutReadiness(update,owner,false),{status});
 assert.deepEqual(calls,['POST','POST']);
});
test('a second network failure leaves a Hebrew warning and never triggers a third request',async t=>{
 const calls=intercept(t,'lost','lost');
 await assert.rejects(saveWorkoutReadiness(update,owner,false),/לא ניתן לאשר/);
 assert.deepEqual(calls,['POST','GET']);
});
