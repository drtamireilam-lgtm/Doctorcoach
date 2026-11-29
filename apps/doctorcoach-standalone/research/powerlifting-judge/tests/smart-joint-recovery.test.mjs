import test from 'node:test';
import assert from 'node:assert/strict';
import {planSmartJointRecovery,mapSmartCropPose,applySmartJointRecovery} from '../src/smart-joint-recovery.mjs';
import {assessPose} from '../src/pose.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
const dims={width:320,height:480,fixedSide:'left'};
const original=()=>syntheticRepFusion('squat',{continuous:true}).poseSamples;
function incomplete(s){const copy=structuredClone(s);copy.points[25]=null;copy.angles.leftKnee=null;return copy;}
function fixture(){const good=original(),base=good.map(s=>s.t===1.8?incomplete(s):s),plan=planSmartJointRecovery(base,'squat',dims),req=plan.requests.find(r=>r.at===1.8);return {good,base,plan,req,full:good.find(s=>s.t===1.8)};}
const pair=(req,a,b=a)=>[{id:req.id,variant:'wide',sample:a},{id:req.id,variant:'tight',sample:b}];
test('two distinct bounded crops around observed body for a missing fixed-side joint',()=>{
 const {plan,req,base}=fixture();assert.ok(req);assert.equal(plan.side,'left');
 assert.equal(req.variants.length,2);assert.notDeepEqual(req.variants[0].crop,req.variants[1].crop);
 for(const {crop:c} of req.variants){assert.ok(c.x>=0&&c.y>=0&&c.x+c.w<=dims.width&&c.y+c.h<=dims.height);assert.ok(c.w>32&&c.h>32);}
 assert.ok(req.anchors.some(i=>i!==null));
 assert.equal(planSmartJointRecovery(base,'squat',{...dims,maxFrames:0}).truncated,true);
});
test('crop landmarks remap before original-aspect angle calculation; out-of-crop points withheld',()=>{
 const points=original()[3].points,rect={x:32,y:48,w:256,h:432};
 const cropped=points.map(p=>p?{...p,x:(p.x*dims.width-rect.x)/rect.w,y:(p.y*dims.height-rect.y)/rect.h}:null);
 const s=mapSmartCropPose([cropped],rect,dims.width,dims.height,1),expected=assessPose([points],dims.width,dims.height);
 for(const key of ['leftKnee','leftHip','rightKnee','rightHip'])assert.equal(s.angles[key],expected.angles[key]);
 cropped[25]={...cropped[25],x:-.01};
 assert.equal(mapSmartCropPose([cropped],rect,dims.width,dims.height,1).points[25],null);
 assert.throws(()=>mapSmartCropPose([], {...rect,w:500},dims.width,dims.height,1),/Invalid crop/);
 assert.equal(mapSmartCropPose([cropped,cropped],rect,dims.width,dims.height,1).status,'ambiguous');
});
test('only two-scale same-frame agreement recovers complete cycle; no joint assembly',()=>{
 const {base,plan,req,full}=fixture(),r=applySmartJointRecovery(base,plan,pair(req,full));
 assert.equal(r.report.recovered,1);assert.equal(r.report.afterObserved,r.report.beforeObserved+1);
 assert.equal(r.report.afterCandidates,3);assert.ok(r.report.beforeCandidates<3);
 const s=r.samples.find(s=>s.t===req.at);assert.equal(s.scanKind,'crop');assert.equal(s.points,full.points);assert.equal(s.cropEvidence,'two-scale-agreement');
 for(const other of r.samples.filter(x=>x.t!==req.at))assert.ok(base.includes(other));
});
test('one valid crop, ambiguous crop, or missing crop cannot be accepted',()=>{
 const {base,plan,req,full}=fixture();
 for(const rs of [pair(req,full).slice(0,1),pair(req,full,incomplete(full)),pair(req,full,{...full,personCount:2,status:'ambiguous'})]){
  const r=applySmartJointRecovery(base,plan,rs);assert.equal(r.report.recovered,0);assert.equal(r.samples.find(x=>x.t===req.at),base[req.index]);
 }
});
test('scale disagreement, same-frame witness and time disagreement are rejected',()=>{
 const {base,plan,req,full}=fixture();
 const other=structuredClone(full);other.points[25].x+=.12;
 const drift=structuredClone(full);for(const p of drift.points)if(p)p.x+=.12;
 for(const [a,b] of [[full,other],[drift,drift],[{...full,t:full.t-.006},{...full,t:full.t+.006}]]){
  const r=applySmartJointRecovery(base,plan,pair(req,a,b));assert.equal(r.report.recovered,0);
 }
});
test('never targets ambiguous or no-person frame or uses cropped-only anchors',()=>{
 const good=original();
 for(const status of ['ambiguous','no-pose']){
  const base=good.map(s=>s.t===1.8?{...incomplete(s),status,personCount:status==='ambiguous'?2:0}:s);
  assert.ok(!planSmartJointRecovery(base,'squat',dims).requests.some(r=>r.at===1.8));
 }
 const base=good.map(s=>s.t===1.8?incomplete(s):{...s,scanKind:'crop'});
 assert.equal(planSmartJointRecovery(base,'squat',dims).requests.length,0);
});
test('unexpected or duplicate crop outputs rejected',()=>{
 const {base,plan,req,full}=fixture();assert.throws(()=>applySmartJointRecovery(base,plan,[{id:'other',variant:'wide',sample:full}]),/Unexpected/);
 const rs=pair(req,full);assert.throws(()=>applySmartJointRecovery(base,plan,[...rs,rs[0]]),/duplicate/);
});
