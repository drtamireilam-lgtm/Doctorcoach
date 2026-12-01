import test from 'node:test';
import assert from 'node:assert/strict';
import {progressDashboard} from '../lib/progress-dashboard.ts';
const now=new Date('2026-11-30T12:00:00Z');
const item=(weight,patch={})=>({exerciseId:'bench',occurrenceId:'bench-1',name:'Bench',dayId:'1',unit:'reps',sets:2,workoutSection:'main',results:[{done:true,weight,amount:5,actualRpe:8},{done:false,weight:999,amount:5,actualRpe:8}],...patch});
const session=(id,date,items,patch={})=>({id,status:'completed',planMode:'coached',programId:'program',startedAt:date+'T08:00:00Z',finishedAt:date+'T09:00:00Z',items,...patch});
test('equal rolling periods use Israel calendar dates and exclude active, cancelled, duplicate and future sessions',()=>{
 const history=[session('a','2026-11-30',[item(105)]),session('b','2026-11-24',[item(100)]),session('c','2026-11-23',[item(90)]),session('d','2026-11-17',[item(95)]),session('e','2026-11-16',[item(110)]),session('a','2026-11-30',[item(200)]),session('active','2026-11-30',[item(200)],{status:'active'}),session('cancel','2026-11-30',[item(200)],{status:'cancelled'}),session('future','2026-12-01',[item(200)])];
 const r=progressDashboard(history,5,7,now);
 assert.equal(r.start,'2026-11-24');assert.equal(r.end,'2026-11-30');assert.equal(r.previousStart,'2026-11-17');assert.equal(r.previousEnd,'2026-11-23');
 assert.equal(r.workouts,2);assert.equal(r.priorWorkouts,2);assert.equal(r.workoutChange,0);
 assert.equal(r.cards[0].weight,105);assert.equal(r.cards[0].previousWeight,95);assert.equal(r.cards[0].weightChange,10);assert.equal(r.recordCount,0,'An older best prevents a false new record');
});
test('first results never count as a record; newer bests match workout finish definition',()=>{
 const r=progressDashboard([session('first','2026-11-20',[item(90)]),session('second','2026-11-25',[item(100)]),session('third','2026-11-26',[item(105)])],3,7,now);
 assert.equal(r.recordCount,4);assert.equal(r.cards[0].points.length,2);assert.equal(r.workoutChange,1);
 assert.equal(progressDashboard([session('first','2026-11-25',[item(100)])],1,7,now).recordCount,0);
});
test('truncated history counts visible workouts but suppresses incomplete period comparisons',()=>{
 const r=progressDashboard([session('last','2026-11-29',[item(100)]),session('prior','2026-11-20',[item(90)])],70,7,now);
 assert.equal(r.currentComplete,true);assert.equal(r.previousComplete,false);assert.equal(r.workoutChange,null);assert.equal(r.cards[0].weightChange,null);
 const limited=progressDashboard([session('last','2026-11-29',[item(100)])],70,30,now);
 assert.equal(limited.workouts,1);assert.equal(limited.currentComplete,false);assert.equal(limited.workoutChange,null);
});
test('distinct assignment, occurrence, side and unsupported load do not mix into cards',()=>{
 const r=progressDashboard([session('prior','2026-11-20',[item(90),item(99,{occurrenceId:'bench-2'})]),session('now','2026-11-29',[item(100),item(120,{occurrenceId:'bench-2'}),item(75,{exerciseId:'assisted-pull-up'}),item(50,{load:{basis:'per-side'}}),item(200,{workoutSection:'warmup'}),item(70,{unit:'seconds'}),item(110,{side:'left'})]),session('other','2026-11-28',[item(150)],{programId:'other'})],3,7,now);
 assert.equal(r.cards.length,4);
 assert.deepEqual(r.cards.map(c=>c.weight).sort((a,b)=>a-b),[100,110,120,150]);
 assert.equal(r.cards.find(c=>c.weight===110).previousWeight,null);assert.equal(r.cards.find(c=>c.weight===150).previousWeight,null);
 assert.equal(r.cards.find(c=>c.weight===120).weightChange,21);
});
test('empty history and missing actual effort are not invented',()=>{
 const empty=progressDashboard([],0,30,now);assert.equal(empty.workouts,0);assert.equal(empty.recordCount,0);assert.deepEqual(empty.cards,[]);
 const r=progressDashboard([session('a','2026-11-29',[item(100,{results:[{done:true,amount:5,weight:100,actualRpe:null}]})])],1,7,now);
 assert.equal(r.cards[0].estimate,null);assert.equal(r.cards[0].points[0].estimate,null);
});
