import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBarBenchmarkReference,makeBarBenchmarkTrace} from '../src/bar-benchmark.mjs';
import {evaluateReleaseSuite,evaluateObservedCycles} from '../src/release-evaluation.mjs';
import {syntheticVbtTrace} from '../src/vbt.mjs';
import {reviewSetPhases} from '../src/set-phase-review.mjs';
const meta={recordingSha256:'a'.repeat(64),lift:'squat',duration:12,width:180,height:320};
const frames=syntheticVbtTrace().frames.map(f=>({...f,tracked:true,metricEligible:true,x:.5})).filter(f=>f.t<=12);
const trace=makeBarBenchmarkTrace(meta,frames),ref=makeBarBenchmarkReference(meta,frames.filter((_,i)=>i%10===0).map(f=>({t:f.t,visibility:'visible',x:f.x,y:f.barY})),{reviewer:'test-reviewer',blind:true,preselected:true});
const phases=reviewSetPhases({frames,lift:'squat'}).rows.filter(r=>r.kind==='complete-candidate');
const cycles={schema:'dc-cycle-reference-v1',...meta,reviewer:'test-reviewer',exhaustive:true,cycles:phases.map(r=>({start:r.down.start,bottom:r.up.start,end:r.up.end}))};
const clip={clipId:'clip-01',athleteGroup:'group-01',split:'development',referenceOrigin:'assistant-development',barReference:ref,barTrace:trace,cycleReference:cycles};
const suite={schema:'dc-release-eval-suite-v1',protocolId:'test-001',clips:[clip]};
test('development labels score but cannot satisfy release gate; empty heldout never passes',()=>{
 const r=evaluateReleaseSuite(suite);assert.equal(r.development.squat.visibleSuccess,1);assert.equal(r.development.squat.cycleRecall,1);assert.equal(r.heldOut.squat.visibleSuccess,null);assert.equal(r.trackingAndCycleGatesPassed,false);assert.equal(r.releaseReady,false);
});
test('same source and full cycle boundary matching; partial and mismatched cycles are not credited',()=>{
 assert.ok(phases.length>0);const r=evaluateObservedCycles(cycles,trace);assert.equal(r.matched,phases.length);
 const shifted={...cycles,cycles:cycles.cycles.map(c=>({...c,bottom:c.bottom+.4}))};assert.equal(evaluateObservedCycles(shifted,trace).matched,0);
 const cut=makeBarBenchmarkTrace(meta,frames.map(f=>Math.abs(f.t-phases[0].up.start)<.02?{...f,tracked:false,metricEligible:false}:f));assert.ok(evaluateObservedCycles(cycles,cut).matched<r.matched);
 assert.throws(()=>evaluateObservedCycles({...cycles,recordingSha256:'b'.repeat(64)},trace),/same-source/);
});
test('reject duplicate hashes, mislabeled heldout and athlete leakage across split',()=>{
 assert.throws(()=>evaluateReleaseSuite({...suite,clips:[clip,{...clip,clipId:'clip-02'}]}),/Duplicate/);
 assert.throws(()=>evaluateReleaseSuite({...suite,clips:[{...clip,split:'held-out'}]}),/provenance/);
 const m={...meta,recordingSha256:'b'.repeat(64)};
 const barReference={...ref,...m},barTrace={...trace,...m};
 assert.throws(()=>evaluateReleaseSuite({...suite,clips:[clip,{...clip,clipId:'clip-02',split:'held-out',referenceOrigin:'human-independent-self-attested',barReference,barTrace,cycleReference:null}]}),/leakage/);
});
test('a visible-only heldout sample cannot meet occlusion gate or dataset criterion',()=>{
 const r=evaluateReleaseSuite({...suite,clips:[{...clip,split:'held-out',referenceOrigin:'human-independent-self-attested'}]});assert.equal(r.gates.squat.positions,true);assert.equal(r.gates.squat.withholding,false);assert.equal(r.gates.squat.dataset,false);
});
