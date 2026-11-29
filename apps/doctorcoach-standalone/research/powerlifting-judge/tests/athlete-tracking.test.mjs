import test from 'node:test';import assert from 'node:assert/strict';
import {makeAthleteScope,makeSceneSignature,scopeBarFrames} from '../src/athlete-scope.mjs';
import {selectAthleteDetection} from '../src/athlete-lock.mjs';
import {planTrackedAthlete,selectTrackedAthlete,createAthleteTrackingSession} from '../src/athlete-tracking.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
const scope=makeAthleteScope({x:.15,y:.05},{x:.85,y:.98},{width:320,height:480,at:0});
const box={x:.25,y:.10,w:.5,h:.85,score:.9},peripheral={x:.19,y:.36,w:.11,h:.24,score:.72},rival={x:.38,y:.15,w:.26,h:.7,score:.78};
const full=()=>structuredClone(syntheticRepFusion('squat').poseSamples[0].points);
const shift=(p,dx)=>p.map(k=>k?{...k,x:k.x+dx}:null);
const crop=(p,c)=>p.map(k=>k?{...k,x:(k.x*scope.width-c.x)/c.w,y:(k.y*scope.height-c.y)/c.h}:null);
const signature=n=>makeSceneSignature(new Uint8Array(2304).fill(n));
function input(t,people=[box],p=full(),sig=signature(60)){
 const {crops}=planTrackedAthlete(people,[p],scope);
 return {t,people,signature:sig,fullPoses:[p],cropPoses:[crop(p,scope.crop)],widePoses:crops?[crop(p,crops.wide)]:[],tightPoses:crops?[crop(p,crops.tight)]:[]};
}
const no=t=>({t,people:[],signature:signature(60),fullPoses:[],cropPoses:[],widePoses:[],tightPoses:[]});
test('peripheral detected bystander does not block separately supported torso, but core competitor does',()=>{
 assert.equal(selectAthleteDetection([box,peripheral],scope).box,null);
 let i=input(0,[box,peripheral]),p=planTrackedAthlete(i.people,i.fullPoses,scope);
 assert.equal(p.route,'torso-associated');assert.ok(p.crops);
 const r=selectTrackedAthlete(i,scope);assert.equal(r.sample.scopeAccepted,true);assert.equal(r.sample.trackingEvidence,'torso-associated');
 i=input(0,[box,rival]);assert.equal(planTrackedAthlete(i.people,i.fullPoses,scope).box,null);assert.equal(selectTrackedAthlete(i,scope).sample.scopeAccepted,false);
});
test('scope and full pose plus independent torso box can support missing detector crops; contradictory actual crop cannot',()=>{
 let i=input(0,[box,peripheral]);i.widePoses=[];i.tightPoses=[];
 assert.equal(selectTrackedAthlete(i,scope).sample.scopeReason,'detector-full-region-agreement');
 i=input(0);const p=planTrackedAthlete(i.people,i.fullPoses,scope);i.widePoses=[crop(shift(full(),.16),p.crops.wide)];i.tightPoses=[];
 assert.equal(selectTrackedAthlete(i,scope).sample.scopeReason,'conflicting-crop-torso');
});
test('no full-frame corroboration means no alternate peripheral association',()=>{
 const i=input(0,[box,peripheral]);i.fullPoses=[];assert.equal(selectTrackedAthlete(i,scope).sample.scopeAccepted,false);
});
test('bounded delayed acquisition uses two consecutive observations without backfill',()=>{
 const s=createAthleteTrackingSession(scope);s.observe(no(0));s.observe(input(.2));s.observe(input(.4));
 const r=s.result();assert.equal(r.report.acquiredAt,.4);assert.equal(r.report.accepted,1);assert.equal(r.samples[1].scopeReason,'acquisition-confirming');assert.equal(r.samples[1].points.length,0);
});
test('short loss and two consistent measured confirmations resume, but gap stays excluded from fusion',()=>{
 const s=createAthleteTrackingSession(scope);s.observe(input(0));s.observe(input(.2));s.observe(no(.4));s.observe(input(.6));s.observe(input(.8));
 const r=s.result();assert.equal(r.report.recovered,1);assert.equal(r.report.accepted,3);assert.equal(r.samples[3].scopeReason,'recovery-confirming');
 const frames=scopeBarFrames([{t:.2,metricEligible:true},{t:.4,metricEligible:true},{t:.6,metricEligible:true},{t:.8,metricEligible:true}],r.samples,r.report);
 assert.deepEqual(frames.map(x=>x.metricEligible),[true,false,false,true]);assert.equal(r.report.identityVerified,false);
});
test('long loss, time gap or scene cut terminates before reacquisition',()=>{
 let s=createAthleteTrackingSession(scope);s.observe(input(0));for(const t of [.2,.4,.6,.8])s.observe(no(t));assert.equal(s.observe(input(1)),false);assert.equal(s.result().report.stopReason,'scope-reselection-required');
 s=createAthleteTrackingSession(scope);s.observe(input(0));assert.equal(s.observe(input(.4)),false);assert.equal(s.result().report.stopReason,'time-discontinuity');
 s=createAthleteTrackingSession(scope);s.observe(input(0));assert.equal(s.observe(input(.2,[box],full(),signature(220))),false);assert.equal(s.result().report.stopReason,'possible-scene-cut');
});
test('rival core after acquisition and abrupt target displacement cannot be crossed',()=>{
 let s=createAthleteTrackingSession(scope);s.observe(input(0));assert.equal(s.observe(input(.2,[box,rival])),false);
 s=createAthleteTrackingSession(scope);s.observe(input(0));const moved={...box,x:.47,w:.35};assert.equal(s.observe(input(.2,[moved],shift(full(),.23))),false);
 assert.equal(s.result().report.stopReason,'scope-reselection-required');
});
