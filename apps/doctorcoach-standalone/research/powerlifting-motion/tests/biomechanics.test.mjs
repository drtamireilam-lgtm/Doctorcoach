import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeBiomechanics,compareBiomechanics,syntheticBiomechanicsTrace} from '../src/biomechanics.mjs';
import {detectVbtCandidates} from '../src/vbt.mjs';
const demo=()=>{const a=syntheticBiomechanicsTrace(),candidates=detectVbtCandidates(a.frames);return {...a,candidates,reviewedIds:candidates.map(r=>r.id)};};
test('known portrait 2D path uses correct aspect and scale',()=>{
 const r=analyzeBiomechanics(demo());assert.equal(r.rows.length,3);assert.deepEqual(r.rows[0].physicalCm,{horizontalRange:4.5,horizontalEnd:4.5,verticalEnd:40,pathLength:40.25});assert.equal(r.rows[1].physicalCm.horizontalRange,2.25);assert.equal(r.rows[0].path[0].x,0);assert.equal(r.rows[0].path[0].y,0);assert.equal(r.independentlyValidated,false);
});
test('pending and mismatched calibration suppress centimetres',()=>{
 const d=demo();assert.equal(analyzeBiomechanics({...d,reviewedIds:[]}).rows[0].physicalCm,null);
 assert.equal(analyzeBiomechanics({...d,width:320}).rows[0].physicalCm,null);
 assert.ok(analyzeBiomechanics({...d,width:320}).rows[0].metrics.horizontalRange>.045);
});
test('missing horizontal coordinates or interrupted trajectory never fabricated',()=>{
 for(const edit of [{x:null},{x:1.1},{metricEligible:false},{breakBefore:true}]){
 const d=demo(),i=d.frames.findIndex(p=>p.t>d.candidates[0].start+.1);Object.assign(d.frames[i],edit);const r=analyzeBiomechanics(d);assert.equal(r.rows[0].validPath,false);assert.equal(r.rows[0].metrics,null);assert.equal(r.rows[0].physicalCm,null);}
});
test('pose gated by source, order, ambiguity, realistic angle range',()=>{
 const d=demo();assert.equal(analyzeBiomechanics({...d,sameVideo:false}).rows[0].poseSeries.length,0);
 const i=d.poseSamples.findIndex(s=>s.t>d.candidates[0].start);d.poseSamples[i].personCount=2;d.poseSamples[i+1].angles.leftKnee=190;
 const r=analyzeBiomechanics(d).rows[0];assert.equal(r.poseSeries.find(s=>s.t===d.poseSamples[i].t).angles.leftKnee,null);assert.equal(r.poseSeries.find(s=>s.t===d.poseSamples[i+1].t).angles.leftKnee,null);assert.ok(r.joints.leftKnee.observedRange>0);
 d.poseSamples.reverse();assert.equal(analyzeBiomechanics(d).rows[0].poseSeries.length,0);
});
test('comparison needs reviewed same segment, reports only observed matched pairs',()=>{
 const d=demo(),r=analyzeBiomechanics(d),c=compareBiomechanics(r,'rep-1','rep-2');assert.equal(c.available,true);assert.ok(c.matchedPairs>=5&&c.matchedPairs<=11);assert.ok(c.rmsImageHeights>0);assert.ok(c.jointDifferences.leftKnee.count>=3);
 assert.equal(compareBiomechanics(analyzeBiomechanics({...d,reviewedIds:['rep-1']}),'rep-1','rep-2').available,false);
 r.rows[1].segment=99;assert.equal(compareBiomechanics(r,'rep-1','rep-2').available,false);
 assert.equal(compareBiomechanics(r,'rep-1','rep-1').available,false);
});
test('wrong or missing video coordinates and calibration cannot create physical results',()=>{
 const d=demo();assert.equal(analyzeBiomechanics({...d,height:0}).rows[0].validPath,false);assert.equal(analyzeBiomechanics({...d,calibration:{...d.calibration,timeConfirmed:false}}).rows[0].physicalCm,null);
});
