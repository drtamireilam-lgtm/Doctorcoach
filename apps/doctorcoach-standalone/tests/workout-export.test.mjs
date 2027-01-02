import test from 'node:test';import assert from 'node:assert/strict';
import {parsePlanItem,updateWarmupSet} from '../lib/training.ts';
import {toKg} from '../lib/load-units.ts';
import {workoutExportRows,workoutExportCsv} from '../lib/workout-export.ts';
test('export preserves warmup/work rows and repeated identity without warmup strength estimates',()=>{
 const result={done:true,amount:8,weight:80,actualRpe:8};
 const item={exerciseId:'barbell-bench',occurrenceId:'bench:a',name:'Bench',sets:1,reps:8,unit:'reps',weight:80,notes:'',workoutSection:'main',side:'left',warmupResults:[{...result,weight:200}],results:[result]};
 const session={items:[item,{...item,occurrenceId:'bench:b',workoutSection:'warmup',warmupResults:[]}],startedAt:'2026-10-20',finishedAt:null,before:0,after:0};
 const rows=workoutExportRows([session]);assert.equal(rows.length,4);
 assert.deepEqual(rows.slice(1).map(r=>r[20]),['warmup','working','preparation']);
 assert.deepEqual(rows[1].slice(10,12),['','']);assert.equal(typeof rows[2][11],'number');assert.deepEqual(rows[3].slice(10,12),['','']);
 assert.deepEqual(rows.slice(1).map(r=>r[21]),['bench:a','bench:a','bench:b']);assert.equal(rows[1][22],'left');
});

test('CSV preserves completed assistance and its effort scale without either strength estimate',()=>{
 const set={done:true,amount:8,weight:100,actualRpe:8,painDuring:0};
 const item={exerciseId:'assisted-pull-up',occurrenceId:'assisted',name:'Assisted',unit:'reps',targetRpe:9,targetRpes:[7.5],effortScale:'rir',results:[set]};
 const history=[{id:'synthetic',items:[item,{...item,exerciseId:'barbell-bench',occurrenceId:'bench',name:'Bench'}]}];
 const before=JSON.stringify(history);
 const [,assisted,bench]=workoutExportCsv(history).split('\r\n').map(line=>line.slice(1,-1).split('","'));
 assert.deepEqual(assisted.slice(6,12),['100','RIR','2.5','2','','']);
 assert.equal(assisted[14],'0');
 assert.equal(assisted[26],'100');
 assert.deepEqual(bench.slice(10,12),['126.7','133.3']);
 assert.equal(JSON.stringify(history),before);
});

test('CSV keeps each warm-up in kg after a correction on a per-side lb exercise',()=>{
 const plan=parsePlanItem({exerciseId:'barbell-bench',sets:1,reps:8,unit:'reps',weight:toKg(45,'lb'),
  load:{sourceUnit:'lb',sourceValue:45,basis:'per-side'},effortScale:'rir',targetRpe:8,
  warmupSets:[{weight:0,amount:10},{weight:10,amount:8},{weight:15,amount:5}]});
 const original={...plan,name:'Synthetic',occurrenceId:'bench:a',
  warmupResults:plan.warmupSets.map((set,index)=>({...set,done:index<2})),
  results:[{weight:toKg(47.5,'lb'),amount:8,actualRpe:10,done:true}]};
 const items=updateWarmupSet([original],{exerciseId:plan.exerciseId,occurrenceId:original.occurrenceId,
  setIndex:1,amount:7,weight:12.5,done:true});
 const history=[{id:'synthetic',items}],before=structuredClone(history);
 const lines=workoutExportCsv(history).split('\r\n').map(line=>line.slice(1,-1).split('","'));
 assert.ok(lines.every(row=>row.length===48));
 const [,zero,corrected,skipped,working]=lines;
 assert.deepEqual(corrected.slice(23,27),['kg','10','warmup-kg','12.5']);
 assert.deepEqual(corrected.slice(4,12),['7','חזרות','12.5','','','','','']);
 assert.deepEqual(zero.slice(23,27),['kg','0','warmup-kg','0']);
 assert.deepEqual(skipped.slice(23,27),['kg','15','warmup-kg','']);
 assert.equal(skipped[6],'');
 assert.deepEqual(working.slice(23,27),['lb','45','per-side','47.5']);
 assert.deepEqual(working.slice(7,12),['RIR','2','0','','']);
 assert.deepEqual(history,before);
});

test('legacy warm-ups without a prescription never borrow a working load',()=>{
 const item={exerciseId:'bench',unit:'reps',name:'Synthetic',results:[],
  load:{sourceUnit:'kg',sourceValue:95,basis:'total'},warmupResults:[{done:true,weight:25,amount:5}]};
 const [,warmup]=workoutExportRows([{id:'synthetic',items:[item]}]);
 assert.deepEqual(warmup.slice(23,27),['kg','','warmup-kg',25]);
});
