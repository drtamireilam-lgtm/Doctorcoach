import test from 'node:test';import assert from 'node:assert/strict';
import {makeAthleteScope,makeSceneSignature,compareSceneSignatures,selectScopedPose,createAthleteScopeSession,scopeBarFrames} from '../src/athlete-scope.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
const dims={width:320,height:480};
const scope=makeAthleteScope({x:.25,y:.1},{x:.75,y:.95},{...dims,at:0});
const full=()=>structuredClone(syntheticRepFusion('squat').poseSamples[0].points);
const cropOf=(points,s=scope)=>points.map(p=>p?{...p,x:(p.x*s.width-s.crop.x)/s.crop.w,y:(p.y*s.height-s.crop.y)/s.crop.h}:null);
const signature=(n)=>makeSceneSignature(new Uint8Array(32*18*4).fill(n));
const input=(t,points=full(),sig=signature(60))=>({t,signature:sig,fullPoses:[points],cropPoses:[cropOf(points)]});
test('manual region must be bounded, sufficiently large, and has an observed start time',()=>{
 assert.equal(scope.crop.x,80);assert.equal(scope.crop.w,160);assert.equal(scope.at,0);
 assert.throws(()=>makeAthleteScope({x:.1,y:.1},{x:.12,y:.14},{...dims,at:0}),/too small/);
 assert.throws(()=>makeAthleteScope({x:-.1,y:.1},{x:.5,y:.8},{...dims,at:0}),/Invalid/);
});
test('unique full-frame torso witness and actual crop remap yield one scoped sample',()=>{
 const p=full(),r=selectScopedPose([p],[cropOf(p)],scope,0);
 assert.equal(r.sample.scopeAccepted,true);assert.equal(r.sample.fullPersonCount,1);assert.equal(r.sample.personCount,1);
 assert.ok(r.torso);assert.ok(Math.abs(r.sample.points[23].x-p[23].x)<1e-9);
});
test('outside-region person can be excluded; second inside-region person or crop ambiguity withheld',()=>{
 const p=full(),outside=p.map(x=>x?{...x,x:x.x+.45}:null),inside=p.map(x=>x?{...x,x:x.x+.05}:null);
 assert.equal(selectScopedPose([p,outside],[cropOf(p)],scope,0).sample.scopeAccepted,true);
 assert.equal(selectScopedPose([p,inside],[cropOf(p)],scope,0).sample.scopeReason,'multiple-in-scope');
 assert.equal(selectScopedPose([p],[cropOf(p),cropOf(inside)],scope,0).sample.scopeReason,'multiple-in-scope');
});
test('no full-frame witness, wrong crop or unresolved extra full-frame detection is rejected',()=>{
 const p=full(),wrong=p.map(x=>x?{...x,x:x.x+.11}:null);
 assert.equal(selectScopedPose([],[cropOf(p)],scope,0).sample.scopeReason,'no-unique-witness');
 assert.equal(selectScopedPose([p],[cropOf(wrong)],scope,0).sample.scopeAccepted,false);
 assert.equal(selectScopedPose([p,Array(33).fill(null)],[cropOf(p)],scope,0).sample.scopeReason,'unresolved-full-frame');
});
test('global scene discontinuity flags change but ignores a small localized movement',()=>{
 const a=new Uint8Array(2304).fill(35),b=a.slice();for(let i=0;i<40;i++)b[i]=220;
 assert.equal(compareSceneSignatures(makeSceneSignature(a),makeSceneSignature(b)).cut,false);
 assert.equal(compareSceneSignatures(signature(35),signature(220)).cut,true);
 assert.throws(()=>makeSceneSignature([1,2,3]),/Invalid/);
});
test('scene cut terminates session before the new shot and prevents silent reacquisition',()=>{
 const s=createAthleteScopeSession(scope);assert.equal(s.observe(input(0)),true);assert.equal(s.observe(input(.2)),true);
 assert.equal(s.observe(input(.4,full(),signature(220))),false);assert.equal(s.observe(input(.6)),false);
 const r=s.result();assert.equal(r.report.accepted,2);assert.equal(r.report.stopReason,'possible-scene-cut');assert.equal(r.report.eligibleEnd,.2);assert.equal(r.samples.length,2);assert.equal(r.report.identityVerified,false);
});
test('no first-frame witness or extended loss stops the scan; short missing slot is retained',()=>{
 const absent=t=>({t,signature:signature(60),fullPoses:[],cropPoses:[]});
 let s=createAthleteScopeSession(scope);assert.equal(s.observe(absent(0)),false);assert.equal(s.result().report.eligibleEnd,null);
 s=createAthleteScopeSession(scope);assert.equal(s.observe(input(0)),true);assert.equal(s.observe(absent(.2)),true);assert.equal(s.observe(input(.4)),true);
 assert.equal(s.result().samples[1].scopeAccepted,false);assert.equal(s.observe(absent(.6)),true);assert.equal(s.observe(absent(.8)),true);assert.equal(s.observe(absent(1)),false);
 assert.equal(s.result().report.stopReason,'scope-reselection-required');
});
test('body displacement discontinuity and time discontinuity stop even with crop witness',()=>{
 const p=full(),shift=p.map(x=>x?{...x,x:x.x+.32}:null);
 const wide=makeAthleteScope({x:.05,y:.05},{x:.95,y:.98},{...dims,at:0}),s=createAthleteScopeSession(wide);
 assert.equal(s.observe({t:0,signature:signature(60),fullPoses:[p],cropPoses:[cropOf(p,wide)]}),true);
 assert.equal(s.observe({t:.2,signature:signature(60),fullPoses:[shift],cropPoses:[cropOf(shift,wide)]}),false);
 assert.equal(s.result().report.stopReason,'scope-reselection-required');
 const z=createAthleteScopeSession(scope);z.observe(input(0));assert.equal(z.observe(input(.4)),false);assert.equal(z.result().report.stopReason,'time-discontinuity');
});
test('bar evidence outside eligible target interval or near a withheld sample is excluded',()=>{
 const frames=[0,.1,.2,.3,.4,.5,.6].map(t=>({t,metricEligible:true,tracked:true,barY:.5}));
 const samples=[{t:0,scopeAccepted:true},{t:.2,scopeAccepted:false},{t:.4,scopeAccepted:true}];
 const result=scopeBarFrames(frames,samples,{start:0,eligibleEnd:.4});
 assert.equal(result.at(-1).t,.4);assert.equal(result.find(f=>f.t===.2).metricEligible,false);assert.equal(result.find(f=>f.t===.4).metricEligible,true);
 assert.deepEqual(scopeBarFrames(frames,samples,{start:0,eligibleEnd:null}),[]);
});
