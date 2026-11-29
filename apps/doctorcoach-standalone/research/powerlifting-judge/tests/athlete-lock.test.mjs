import test from 'node:test';import assert from 'node:assert/strict';
import {makeAthleteScope,makeSceneSignature,scopeBarFrames} from '../src/athlete-scope.mjs';
import {selectAthleteDetection,selectLockedPose,createAthleteLockSession} from '../src/athlete-lock.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
const scope=makeAthleteScope({x:.2,y:.05},{x:.8,y:.98},{width:320,height:480,at:0});
const box={x:.25,y:.10,w:.5,h:.85,score:.9};
const full=()=>structuredClone(syntheticRepFusion('squat').poseSamples[0].points);
const shift=(p,dx)=>p.map(k=>k?{...k,x:k.x+dx}:null);
const crop=(p,c)=>p.map(k=>k?{...k,x:(k.x*scope.width-c.x)/c.w,y:(k.y*scope.height-c.y)/c.h}:null);
const signature=n=>makeSceneSignature(new Uint8Array(2304).fill(n));
function input(t,people=[box],p=full(),sig=signature(60)){
 const {crops}=selectAthleteDetection(people,scope);
 return {t,people,signature:sig,fullPoses:[p],widePoses:crops?[crop(p,crops.wide)]:[],tightPoses:crops?[crop(p,crops.tight)]:[]};
}
test('unique detector inside scope produces separate bounded crops; outside people are not ranked as target',()=>{
 const r=selectAthleteDetection([box,{x:.01,y:.05,w:.12,h:.6,score:.99}],scope);
 assert.equal(r.status,'unique-region-box');assert.equal(r.peopleCount,2);assert.ok(r.crops.wide.w>r.crops.tight.w);
 assert.equal(selectAthleteDetection([{...box,score:.4}],scope).status,'no-region-box');
 assert.throws(()=>selectAthleteDetection([{...box,w:-1}],scope),/Invalid/);
});
test('competing person or multiple region candidates withhold lock',()=>{
 assert.equal(selectAthleteDetection([box,{x:.4,y:.1,w:.3,h:.7,score:.8}],scope).status,'multiple-region-boxes');
 assert.equal(selectAthleteDetection([box,{x:.4,y:.1,w:.3,h:.7,score:.36}],scope).status,'competing-person-box');
});
test('two real-shaped independent crops agree even with missing full-frame pose; conflicting torso vetoes',()=>{
 let i=input(0);i.fullPoses=[];let r=selectLockedPose(i,scope);assert.equal(r.sample.scopeAccepted,true);assert.equal(r.sample.fullPoseWitness,false);
 i=input(0);i.fullPoses=[shift(full(),.16)];assert.equal(selectLockedPose(i,scope).sample.scopeReason,'conflicting-full-frame');
 i=input(0);i.tightPoses=[];assert.equal(selectLockedPose(i,scope).sample.scopeReason,'crop-unavailable');
 i=input(0);i.tightPoses.push(i.tightPoses[0]);assert.equal(selectLockedPose(i,scope).sample.scopeReason,'multiple-crop-poses');
});
test('crop disagreement and discontinuous box are not silently accepted',()=>{
 let i=input(0);i.tightPoses=[crop(shift(full(),.14),selectAthleteDetection([box],scope).crops.tight)];
 assert.equal(selectLockedPose(i,scope).sample.scopeReason,'crop-disagreement');
 assert.equal(selectLockedPose(input(.2),scope,{box:{x:0,y:0,w:.1,h:.1,score:.9}}).sample.scopeReason,'box-discontinuity');
});
test('lock stops at scene change, limits bar fusion and reports detector evidence rather than identity',()=>{
 const s=createAthleteLockSession(scope);assert.equal(s.observe(input(0)),true);
 assert.equal(s.observe(input(.2,[box,{x:.01,y:.05,w:.12,h:.6,score:.99}])),true);
 assert.equal(s.observe(input(.4,[box],full(),signature(220))),false);assert.equal(s.observe(input(.6)),false);
 const r=s.result();assert.equal(r.report.accepted,2);assert.equal(r.report.detectorCrowdFrames,1);assert.equal(r.report.maxDetectedPeople,2);assert.equal(r.report.stopReason,'possible-scene-cut');assert.equal(r.report.identityVerified,false);
 assert.equal(scopeBarFrames([{t:0,metricEligible:true},{t:.4,metricEligible:true}],r.samples,r.report).length,1);
});
test('no starting detection or prolonged loss stops before automatic reacquisition',()=>{
 let s=createAthleteLockSession(scope);assert.equal(s.observe(input(0,[])),false);assert.equal(s.result().report.eligibleEnd,null);
 s=createAthleteLockSession(scope);s.observe(input(0));assert.equal(s.observe(input(.2,[])),true);assert.equal(s.observe(input(.4,[])),true);assert.equal(s.observe(input(.6,[])),false);assert.equal(s.result().report.stopReason,'scope-reselection-required');
});
