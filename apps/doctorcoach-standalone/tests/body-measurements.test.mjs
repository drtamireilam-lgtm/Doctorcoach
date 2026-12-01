import test from 'node:test';
import assert from 'node:assert/strict';
import {bodyMetrics,bodyMeasurementPoints,bodyMeasurementComparison} from '../lib/body-measurements.ts';
import {parseWellness} from '../lib/wellness.ts';
const row=(id,day,data,updatedAt=day,kind='daily')=>({id,day,updatedAt,kind,data});
test('all requested body regions have separate numeric fields; limb sides remain independent',()=>{
 assert.deepEqual(bodyMetrics.map(m=>m.key),['weight','waist','hip','abdomen','chest','shoulders','back','neck','armRight','armLeft','thighRight','thighLeft','calfRight','calfLeft']);
 const values=Object.fromEntries(bodyMetrics.map(m=>[m.key,m.min+10]));
 const d=parseWellness('daily',values);
 for(const m of bodyMetrics)assert.equal(d[m.key],values[m.key]);
 assert.equal(d.adherence,null);assert.equal(d.dayType,null);
 assert.throws(()=>parseWellness('daily',{}));
 for(const m of bodyMetrics)assert.throws(()=>parseWellness('daily',{weight:80,[m.key]:m.max+1}));
 assert.equal(parseWellness('daily',{weight:80,armRight:null}).armRight,null);
});
test('points are on actual valid saved dates, ignore unrelated or missing records, retain left and right separately',()=>{
 const rows=[row('c','2026-11-21',{weight:79.2,armLeft:32}),row('a','2026-11-01',{weight:80.6,armRight:33,armLeft:31}),row('empty','2026-11-12',{weight:null}),row('invalid','2026-11-31',{weight:80}),row('bad','2026-11-13',{weight:-2}),row('other','2026-11-14',{weight:90},'2026-11-14','rehab'),row('edit','2026-11-01',{weight:80.4,armRight:34},'2026-11-02')];
 const points=bodyMeasurementPoints(rows,'weight');
 assert.deepEqual(points.map(p=>[p.date,p.value]),[['2026-11-01',80.4],['2026-11-21',79.2]]);
 assert.deepEqual(bodyMeasurementPoints(rows,'armRight').map(p=>p.value),[34]);
 assert.deepEqual(bodyMeasurementPoints(rows,'armLeft').map(p=>p.value),[31,32]);
 assert.equal(rows[0].id,'c');
 const comparison=bodyMeasurementComparison(points[0],points[1]);
 assert.equal(comparison.days,20);assert.ok(Math.abs(comparison.delta+1.2)<1e-9);assert.ok(Math.abs(comparison.weekly+.42)<1e-9);
 assert.equal(bodyMeasurementComparison(points[1],points[0]),null);assert.equal(bodyMeasurementComparison(points[0],points[0]),null);
});
test('short intervals show measured change only; weekly change requires a full week',()=>{
 const points=bodyMeasurementPoints([row('a','2026-11-01',{weight:80}),row('b','2026-11-05',{weight:80.2}),row('c','2026-11-15',{weight:80.7})],'weight');
 assert.equal(bodyMeasurementComparison(points[0],points[1]).weekly,null);
 assert.ok(Math.abs(bodyMeasurementComparison(points[0],points[2]).weekly-.35)<1e-9);
});
