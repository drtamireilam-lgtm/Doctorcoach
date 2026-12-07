import test from 'node:test';
import assert from 'node:assert/strict';
import {personalIntelligence,intelligenceActions} from '../lib/doctorcoach-intelligence.ts';
const now=new Date('2026-12-06T12:00:00Z');
const feed={ownerId:'own',history:[],active:null,stats:{total:0,week:0,sets:0}};
const row=(day,pain,patch={})=>({id:day,kind:'rehab',day,updatedAt:day+'T10:00:00Z',data:{episodeId:'a',region:'knee',side:'left',motion:'flexion',response:'after',pain,...patch}});
const bundle=(records,patch={})=>({ownerId:'own',self:true,records,...patch});
test('empty personal records are not fabricated; zero is kept as a recorded value',()=>{
 const r=personalIntelligence(feed,bundle([{kind:'readiness',day:'2026-12-06',data:{energy:0,sleep:7}}]),now);
 assert.equal(r.readiness.summary.energy.latest,0);assert.equal(r.readiness.summary.sleep.latest,7);assert.equal(r.readiness.summary.fatigue.latest,null);
 assert.equal(r.workouts,0);assert.equal(r.effort.target,null);assert.deepEqual(r.painChanges,[]);
});
test('missing or mismatched wellness owner never exposes health records',()=>{
 const records=[row('2026-12-05',1),row('2026-12-06',7)];
 for(const b of [null,bundle(records,{ownerId:'other'}),bundle(records,{self:false}),bundle(records,{ownerId:undefined})]){
  const r=personalIntelligence(feed,b,now);assert.equal(r.wellnessAvailable,false);assert.equal(r.readiness,null);assert.deepEqual(r.painChanges,[]);
 }
});
test('pain comparisons require separate days and identical linked injury context',()=>{
 const r=personalIntelligence(feed,bundle([row('2026-12-03',0),row('2026-12-06',3),row('2026-12-06',8,{side:'right'}),row('2026-12-05',9,{episodeId:'b'}),row('2026-12-04',9,{response:'before'}),row('2026-12-07',10),row('2026-11-31',10),row('2026-12-06',11),row('2026-12-06',8,{episodeId:''})]),now);
 assert.deepEqual(r.painChanges,[{region:'knee',side:'left',motion:'flexion',previous:0,latest:3,from:'2026-12-03',to:'2026-12-06',recordId:'2026-12-06',episodeId:'a'}]);
});
test('same-day and improving measurements do not raise a comparison; partial history is unknown',()=>{
 const r=personalIntelligence({...feed,stats:{total:100,week:1,sets:4}},bundle([row('2026-12-05',6),row('2026-12-06',3),{...row('2026-12-06',4),updatedAt:'2026-12-06T09:00:00Z'}]),now);
 assert.equal(r.workouts,null);assert.equal(r.records,null);assert.equal(r.workoutChange,null);assert.deepEqual(r.painChanges,[]);
});

test('weekly actions use existing safe destinations, exact linked report and no inferred clinical status',()=>{
 const episode='11111111-1111-4111-8111-111111111111',record='22222222-2222-4222-8222-222222222222';
 const r=personalIntelligence(feed,bundle([row('2026-12-03',1,{episodeId:episode}),{...row('2026-12-06',2,{episodeId:episode}),id:record}]),now);
 const a=intelligenceActions(r);
 assert.equal(a[0].kind,'pain');assert.match(a[0].href,new RegExp('record='+record));assert.match(a[0].href,new RegExp('episode='+episode));assert.deepEqual(a.map(x=>x.kind),['pain','readiness','history']);
 assert.deepEqual(intelligenceActions(personalIntelligence(feed,bundle([{kind:'readiness',day:'2026-12-06',data:{energy:0,sleep:7}}]),now)).map(x=>x.kind),['history']);
});
