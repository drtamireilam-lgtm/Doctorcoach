import test from 'node:test';
import assert from 'node:assert/strict';
import {bodyMeasurementPoints,bodyWeightAverages} from '../lib/body-measurements.ts';
import {comparisonPoints,toggleComparisonSlot,comparisonColors,comparisonDashes} from '../lib/progress-comparison.ts';
import {progressDashboard} from '../lib/progress-dashboard.ts';
const row=(day,weight,id=day,updatedAt=day)=>({day,id,updatedAt,kind:'daily',data:{weight}});
test('trailing three/seven calendar days use real recorded days only, no future values or filling',()=>{
 const pts=bodyMeasurementPoints([row('2026-11-01',80),row('2026-11-02',82),row('2026-11-04',81),row('2026-11-07',80),row('2026-11-15',79),row('2026-11-16',79.2)],'weight');
 const a=bodyWeightAverages(pts,3),b=bodyWeightAverages(pts,7);
 assert.deepEqual(a.map(p=>[p.date,p.count,p.average]),[['2026-11-01',1,null],['2026-11-02',2,81],['2026-11-04',2,81.5],['2026-11-07',1,null],['2026-11-15',1,null],['2026-11-16',2,79.1]]);
 assert.deepEqual(b.map(p=>[p.count,p.average]),[[1,null],[2,81],[3,81],[4,80.75],[1,null],[2,79.1]]);
 assert.equal(pts.length,6);assert.equal(pts[0].value,80);
});
test('daily corrections do not count twice and averages do not depend on later weigh-ins',()=>{
 const rows=[row('2026-11-01',80),row('2026-11-01',81,'correction','2026-11-02'),row('2026-11-03',83),row('2026-11-04',84)];
 const points=bodyMeasurementPoints(rows,'weight');assert.deepEqual(bodyWeightAverages(points,3).map(p=>[p.count,p.average]),[[1,null],[2,82],[2,83.5]]);
 assert.equal(bodyWeightAverages(points.slice(0,2),7)[1].average,bodyWeightAverages(points,7)[1].average);
});
const p=(id,day,weight,estimate,rpe,reports=1)=>({id,at:day+'T12:00:00Z',day,weight,estimate,rpe,rpeReports:rpe===null?0:reports,rpeSum:rpe===null?0:rpe*reports,performedSets:reports});
test('daily exercise values share real dates but do not join distinct series or invent missing values',()=>{
 const card={points:[p('a','2026-11-01',100,110,7,1),p('b','2026-11-01',105,115,9,3),p('c','2026-11-03',null,null,null),p('d','2026-11-07',110,120,8,2)]};
 const weights=comparisonPoints(card,'weight'),rpe=comparisonPoints(card,'rpe'),pct=comparisonPoints(card,'percent');
 assert.deepEqual(weights.map(p=>p.value),[105,null,110]);assert.deepEqual(rpe.map(p=>p.value),[8.5,null,8]);assert.equal(rpe[0].reports,4);assert.equal(weights[0].items.length,2);
 assert.equal(pct[0].value,0);assert.equal(pct[1].value,null);assert.ok(Math.abs(pct[2].value-(110/105-1)*100)<1e-9);
 assert.equal(weights[2].time-weights[0].time,6*86400000);
 assert.deepEqual(comparisonPoints({points:[p('e','2026-11-03',null,null,7),p('f','2026-11-05',40,45,8)]},'percent').map(p=>p.value),[null,0]);
});
test('six slots have unique colors and line patterns; removing a series never changes other slots',()=>{
 let slots=Array(6).fill(null);for(let i=0;i<6;i++)slots=toggleComparisonSlot(slots,'s'+i);
 assert.equal(new Set(comparisonColors).size,6);assert.equal(new Set(comparisonDashes).size,6);
 assert.deepEqual(toggleComparisonSlot(slots,'extra'),slots);slots=toggleComparisonSlot(slots,'s2');assert.equal(slots[2],null);assert.equal(slots[3],'s3');slots=toggleComparisonSlot(slots,'new');assert.equal(slots[2],'new');assert.equal(slots[3],'s3');
});
