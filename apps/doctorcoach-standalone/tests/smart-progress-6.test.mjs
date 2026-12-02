import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {monthWindows,monthMetrics,monthlyComparison} from '../lib/monthly-progress.ts';
import {readMonthlyProgress} from '../lib/monthly-progress-store.ts';
import {progressDashboard} from '../lib/progress-dashboard.ts';
import {validProgressPhoto,validPhotoDates,progressPhotoMaxBytes} from '../lib/progress-photo.ts';
import {platform,client,stranger} from './platform-db.mjs';
import {defaultPrescription} from '../lib/training.ts';
import {retrospectiveWorkoutStore} from '../lib/retrospective-workout-store.ts';

const now=new Date('2026-12-02T10:00:00Z');
const exercise=(over={})=>({...defaultPrescription('bench'),occurrenceId:'bench-a',name:'Bench',targetRpe:8,weight:100,sets:2,reps:5,results:[{done:true,weight:100,amount:5,actualRpe:8},{done:true,weight:100,amount:5,actualRpe:7}],...over});
const workout=(id,day,items=[exercise()],over={})=>({id,version:1,status:'completed',planMode:'coached',programId:'p',startedAt:day+'T08:00:00Z',finishedAt:day+'T09:00:00Z',items,...over});
test('current month uses actual elapsed Israel calendar days, previous period aligned and historical months are calendar months',()=>{
 assert.deepEqual(monthWindows(null,now),{month:'2026-12',current:{start:'2026-12-01',end:'2026-12-03',days:2},previous:{start:'2026-11-01',end:'2026-11-03',days:2}});
 assert.deepEqual(monthWindows('2024-02',now).current,{start:'2024-02-01',end:'2024-03-01',days:29});
 assert.equal(monthWindows('2026-12',new Date('2026-12-30T23:00:00Z')).current.days,31);
 assert.equal(monthWindows('2026-12',new Date('2026-12-30T23:00:00Z')).previous.days,30);
 for(const value of ['2026-13','2027-01','2026-1','foo','1899-12'])assert.throws(()=>monthWindows(value,now));
});
test('monthly metrics preserve unknown loads and exclude unfinished, warmup, assistance and cardio from load volume',()=>{
 const w=monthWindows(null,now);
 const free=workout('a','2026-11-02',[exercise()],{retrospective:{date:'2026-12-01',performedAt:null}});
 const mixed=workout('b','2026-12-02',[exercise({results:[{done:true,weight:null,amount:5,actualRpe:null},{done:false,weight:500,amount:5,actualRpe:10}]}),exercise({exerciseId:'assisted-pull-up'}),exercise({workoutSection:'warmup'}),exercise({cardio:{}})]);
 const result=monthMetrics([free,mixed,workout('future','2026-12-03'),workout('active','2026-12-02',[],{status:'active'}),workout('old','2026-11-01')],w.current);
 assert.equal(result.workouts,2);assert.equal(result.workingSets,5);assert.equal(result.volumeKg,1000);assert.equal(result.quantifiedSets,2);assert.equal(result.effortReports,4);
 assert.equal(monthMetrics([workout('unknown','2026-12-01',[exercise({results:[{done:true,weight:null,amount:5,actualRpe:7}]})])],w.current).volumeKg,null);
});
test('compare only equal complete windows, suppress partial/unknown volume differences and do not invent zero',()=>{
 const windows=monthWindows(null,now),c=monthMetrics([workout('a','2026-12-01')],windows.current),p=monthMetrics([workout('b','2026-11-01')],windows.previous);
 assert.deepEqual(monthlyComparison('owner','2026-12',c,p).changes,{workouts:0,sets:0,volumeKg:0});
 assert.deepEqual(monthlyComparison('owner','2026-12',{...c,complete:false},p).changes,{workouts:null,sets:null,volumeKg:null});
 assert.equal(monthlyComparison('owner','2026-12',c,{...p,quantifiedSets:0}).changes.volumeKg,null);
 assert.equal(monthlyComparison('owner','2026-12',c,{...p,window:{...p.window,days:1}}).changes.workouts,null);
 assert.equal(monthMetrics([],windows.current).volumeKg,null);
});
test('RPE graph counts actually performed reported sets and keeps gaps, occurrence, tempo and chronology separate',()=>{
 const a=workout('a','2026-12-01',[exercise(),exercise({results:[{done:true,weight:100,amount:5,actualRpe:9}]}),exercise({tempo:{eccentric:3,bottom:0,concentric:1,top:0}})]);
 const b=workout('b','2026-12-02',[exercise({results:[{done:true,weight:100,amount:5,actualRpe:null},{done:false,weight:100,amount:5,actualRpe:10}]})]);
 const r=progressDashboard([a,b],2,7,now),series=r.cards.find(c=>c.points.length===2);
 assert.equal(r.cards.length,2);assert.equal(series.rpeReports,3);assert.equal(series.rpe,8);
 assert.equal(series.points[0].rpe,8);assert.equal(series.points[0].performedSets,3);assert.equal(series.points[1].rpe,null);
 assert.equal(series.points[1].rpeReports,0);assert.equal(series.points[1].performedSets,1);
 const only=progressDashboard([workout('only','2026-12-01',[exercise({results:[{done:true,weight:null,amount:5,actualRpe:8}]})])],1,7,now).cards[0];
 assert.equal(only.weight,null);assert.equal(only.rpe,8);
});
test('dashboard uses corrected version and performed date, not logging date; known future times excluded',()=>{
 const old=workout('a','2026-12-02',[exercise({results:[{done:true,weight:100,amount:5,actualRpe:9}]})],{retrospective:{date:'2026-12-01',performedAt:null}});
 const corrected={...old,version:2,items:[exercise({results:[{done:true,weight:90,amount:5,actualRpe:7}]})]};
 const future=workout('future','2026-12-02',[exercise()],{retrospective:{date:'2026-12-02',performedAt:'2026-12-02T15:00:00Z'}});
 const r=progressDashboard([old,corrected,future],2,7,now);
 assert.equal(r.workouts,1);assert.equal(r.cards[0].points[0].day,'2026-12-01');assert.equal(r.cards[0].weight,90);assert.equal(r.cards[0].rpe,7);
});
test('photo selection only accepts bounded local raster files and chronological optional dates',()=>{
 for(const type of ['image/jpeg','image/png','image/webp'])assert.ok(validProgressPhoto({type,size:1024}));
 for(const type of ['image/svg+xml','text/html','application/octet-stream',''])assert.equal(validProgressPhoto({type,size:1024}),false);
 assert.equal(validProgressPhoto({type:'image/png',size:0}),false);
 assert.equal(validProgressPhoto({type:'image/png',size:progressPhotoMaxBytes+1}),false);
 assert.equal(validPhotoDates('','2026-12-02','2026-12-02'),true);
 assert.equal(validPhotoDates('2026-12-02','2026-11-01','2026-12-02'),false);
 assert.equal(validPhotoDates('2026-02-30','','2026-12-02'),false);
 assert.equal(validPhotoDates('2026-12-03','','2026-12-02'),false);
});
test('monthly store reads full date windows, not the 50-workout feed, owner scoped and no mutation',async t=>{
 const f=platform(t,{now:now.toISOString()});await f.connect();
 const store=retrospectiveWorkoutStore(f.db),p={requestId:randomUUID(),version:0,source:'free',date:'2026-12-01',durationMinutes:null,before:null,after:null,note:'private synthetic note',exercises:[{id:randomUUID(),exerciseId:'bench',name:'Bench',sets:[{done:true,amount:5,weight:100,actualRpe:8}]}]};
 const logged=await store.submit(client.userId,p);
 // Clone synthetic rows into the same completed date window to exceed the historical feed.
 for(let n=0;n<55;n++)f.sql.prepare("INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,plan_mode,program_id,retrospective_json) SELECT ?,owner_id,status,items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,plan_mode,program_id,retrospective_json FROM training_sessions WHERE id=?").run(randomUUID(),logged.id);
 const before=f.sql.prepare("SELECT COUNT(*) n FROM training_sessions").get().n;
 const report=await readMonthlyProgress(f.db,client.userId,'2026-12',now);assert.equal(report.current.workouts,56);assert.equal(report.current.complete,true);assert.equal(report.current.volumeKg,28000);
 assert.equal((await readMonthlyProgress(f.db,stranger.userId,'2026-12',now)).current.workouts,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM training_sessions").get().n,before);assert.ok(!JSON.stringify(report).includes('private synthetic note'));
 for(let n=0;n<145;n++)f.sql.prepare("INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,plan_mode,program_id,retrospective_json) SELECT ?,owner_id,status,items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,plan_mode,program_id,retrospective_json FROM training_sessions WHERE id=?").run(randomUUID(),logged.id);
 const limited=await readMonthlyProgress(f.db,client.userId,'2026-12',now);assert.equal(limited.current.workouts,200);assert.equal(limited.current.complete,false);assert.equal(limited.changes.workouts,null);
});
test('recognized free retrospective exercise logs share a series by variation without mixing planned occurrences',()=>{
 const a=workout('a','2026-12-01',[exercise({occurrenceId:'free-a'})],{planMode:'self',programId:null,retrospective:{source:'free',date:'2026-12-01',performedAt:null}});
 const b=workout('b','2026-12-02',[exercise({occurrenceId:'free-b'})],{planMode:'self',programId:null,retrospective:{source:'free',date:'2026-12-02',performedAt:null}});
 const c=workout('c','2026-12-01',[exercise()],{planMode:'self',programId:null});
 const r=progressDashboard([a,b,c],3,7,now);
 assert.equal(r.cards.length,2);assert.equal(r.cards.find(x=>x.free).points.length,2);
 assert.equal(r.cards.find(x=>!x.free).points.length,1);
});
