import test from 'node:test';import assert from 'node:assert/strict';
import {analyzePerformance} from '../src/performance.mjs';
import {detectVbtCandidates,syntheticVbtTrace} from '../src/vbt.mjs';
const setup=()=>{const {frames,calibration}=syntheticVbtTrace(),candidates=detectVbtCandidates(frames);return {frames,calibration,candidates,reviewedIds:candidates.map(r=>r.id),source:'synthetic'};};
test('synthetic tempo, five observed velocity windows and set loss',()=>{const a=analyzePerformance(setup());assert.equal(a.rows.length,3);assert.ok(a.rows.every(r=>r.windows.length===5&&r.tempo.concentricSeconds>0));assert.deepEqual(a.rows.map(r=>r.meanVelocityMps),[.667,.5,.4]);assert.deepEqual(a.rows.map(r=>r.velocityLossPercent),[0,25,40]);assert.equal(a.segments[0].latestPrefixLossPercent,40);assert.ok(a.rows.every(r=>r.slowdown===null));assert.equal(a.rpePreparation.available,false);});
test('unreviewed or uncalibrated rows have tempo candidates but no physical velocity profile',()=>{const cfg=setup();for(const patch of [{calibration:null},{reviewedIds:[]}]){const a=analyzePerformance({...cfg,...patch});assert.ok(a.rows.every(r=>r.windows.length===0&&r.meanVelocityMps===null&&r.tempo.concentricSeconds!==null));}});
test('tracking gaps and explicit segment breaks invalidate reused candidates',()=>{const c=setup(),idx=c.frames.findIndex(f=>f.t>c.candidates[0].start&&f.t<c.candidates[0].end);for(const flag of [{tracked:false},{metricEligible:false},{breakBefore:true}]){const f=c.frames.map((r,i)=>i===idx?{...r,...flag}:r);const a=analyzePerformance({...c,frames:f});assert.equal(a.rows[0].continuous,false);assert.equal(a.rows[0].meanVelocityMps,null);}});
test('interior engineered slowdown plus rebound is detected, but terminal slowdown alone is not',()=>{
 const c=setup();function sequence(speeds){let y=.65;const frames=Array.from({length:31},(_,i)=>{if(i)y-=speeds[Math.min(4,Math.floor((i-1)/6))]/30;return {t:i/30,barY:y,tracked:true};});const r={id:'rep-1',segment:0,start:0,end:1,imageTravel:.65-y,imageHeightsPerSecond:.65-y,upSeconds:1,downSeconds:null,bottomPauseSeconds:null};return analyzePerformance({frames,candidates:[r],calibration:c.calibration,reviewedIds:['rep-1'],source:'synthetic'}).rows[0];}
 assert.equal(sequence([.5,.5,.2,.45,.4]).slowdown.window,3);assert.equal(sequence([.5,.5,.4,.3,.2]).slowdown,null);
});
test('pose matching requires same local video and closest single-person sample; no interpolation',()=>{const c=setup(),r=c.candidates[0];const poseSamples=[{t:r.start+.01,status:'ambiguous',personCount:2,angles:{}},{t:r.start+.06,status:'measured',personCount:1,angles:{leftKnee:90}},{t:r.end,status:'measured',personCount:1,angles:{leftKnee:170}}];assert.equal(analyzePerformance({...c,poseSamples,sameVideo:true}).rows[0].pose,null);const p=analyzePerformance({...c,source:'local-video',poseSamples,sameVideo:true}).rows[0].pose;assert.equal(p.start,null);assert.equal(p.end.angles.leftKnee,170);});
test('unreviewed repetition blocks subsequent set loss summary',()=>{const c=setup(),a=analyzePerformance({...c,reviewedIds:[c.candidates[0].id,c.candidates[2].id]});assert.equal(a.segments[0].reviewedPrefixCount,1);assert.equal(a.segments[0].latestPrefixLossPercent,null);assert.equal(a.rows[2].velocityLossPercent,null);});
import {syntheticPerformanceTrace,preparePerformanceRpe} from '../src/performance.mjs';
test('artificial slowdown demo has exact intended tempo and reduction',()=>{const c=syntheticPerformanceTrace(),candidates=detectVbtCandidates(c.frames),report=analyzePerformance({...c,candidates,reviewedIds:candidates.map(r=>r.id),source:'synthetic'});assert.equal(report.rows[0].slowdown.reductionPercent,60);assert.equal(report.rows[0].slowdown.window,3);});
test('RPE preparation copies only matched external sensor draft for actual last rep',()=>{
 const c=setup(),report=analyzePerformance({...c,source:'local-video'}),id=report.rows.at(-1).id;
 const s={available:true,reason:'user-supplied-sensor-comparison',rows:[{id,status:'matched',sensorMps:.39,startOffsetSeconds:.02,endOffsetSeconds:.03}]};
 assert.equal(preparePerformanceRpe(report,s,id,{lastRepConfirmed:true}).velocityMps,.39);
 assert.equal(preparePerformanceRpe(report,s,id).available,false);assert.equal(preparePerformanceRpe(report,s,'rep-1',{lastRepConfirmed:true}).available,false);
 assert.equal(preparePerformanceRpe({...report,source:'synthetic'},s,id,{lastRepConfirmed:true}).available,false);
 assert.equal(preparePerformanceRpe(report,null,id,{lastRepConfirmed:true}).available,false);
 assert.equal(preparePerformanceRpe(report,{...s,rows:[{...s.rows[0],endOffsetSeconds:.2}]},id,{lastRepConfirmed:true}).available,false);
});
