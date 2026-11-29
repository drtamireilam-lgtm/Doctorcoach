import test from 'node:test';
import assert from 'node:assert/strict';
import {planAdaptivePoseScan,applyAdaptivePoseScan} from '../src/adaptive-pose.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
import {analyzeContinuousPoseMotion} from '../src/pose-motion.mjs';
const original=()=>syntheticRepFusion('squat',{continuous:true}).poseSamples;
const dims={width:320,height:480};
const missing=s=>({...s,status:'low-confidence',points:[],angles:{},personCount:1});
const isolate=()=>{const good=original(),base=good.map(s=>s.t===1.8?missing(s):s);return {good,base,plan:planAdaptivePoseScan(base,'squat',dims)};};
test('plans failed original slot and nearby 10 Hz observations, prioritizes retries and caps requests',()=>{
 const {base,plan}=isolate();assert.equal(plan.side,'left');
 assert.ok(plan.requests.some(r=>r.kind==='retry'&&r.at===1.8));
 for(const t of [1.7,1.9])assert.ok(plan.requests.some(r=>r.kind==='midpoint'&&r.at===t));
 const cap=planAdaptivePoseScan(base,'squat',{...dims,maxRequests:1});assert.equal(cap.requests.length,1);assert.equal(cap.requests[0].kind,'retry');assert.equal(cap.truncated,true);
});
test('same-time usable retry restores continuity and full candidate without changing valid base',()=>{
 const {good,base,plan}=isolate(),request=plan.requests.find(r=>r.kind==='retry'),r=applyAdaptivePoseScan(base,plan,[{id:request.id,sample:good.find(s=>s.t===request.at)}]);
 assert.equal(r.report.recovered,1);assert.equal(r.report.afterObserved,r.report.beforeObserved+1);assert.equal(r.report.afterCandidates,3);
 assert.ok(r.report.beforeCandidates<3);assert.equal(r.samples.length,base.length);
 assert.ok(r.samples.every(s=>base.includes(s)||s.scanKind==='retry'));assert.equal(r.report.officialJudgment,null);
});
test('ambiguous original cannot be overwritten or bridged',()=>{
 const good=original(),base=good.map(s=>s.t===1.8?{...s,status:'ambiguous',personCount:2}:s),p=planAdaptivePoseScan(base,'squat',dims);
 assert.ok(!p.requests.some(r=>Math.abs(r.at-1.8)<.11));
 const r=applyAdaptivePoseScan(base,p,[]);assert.equal(r.report.recovered,0);assert.equal(r.samples.find(s=>s.t===1.8).personCount,2);assert.ok(r.report.afterCandidates<3);
});
test('failed, incompatible and off-time retries cannot replace the missing original',()=>{
 const {good,base,plan}=isolate(),request=plan.requests.find(r=>r.kind==='retry'),s=good.find(s=>s.t===request.at);
 for(const retry of [missing(s),{...s,t:s.t+.04},{...s,points:s.points.map(p=>p?{...p,x:p.x+.4}:null)}]){
  const r=applyAdaptivePoseScan(base,plan,[{id:request.id,sample:retry}]);assert.equal(r.report.recovered,0);assert.equal(r.samples.find(x=>x.t===request.at).status,'low-confidence');
 }
});
test('observed midpoint retains actual timestamp; unavailable or ambiguous inserted sample breaks continuity',()=>{
 const {good,base,plan}=isolate(),r1=plan.requests.find(r=>r.kind==='retry'),mid=plan.requests.find(r=>r.kind==='midpoint'&&r.at===1.9);
 const full=good.find(s=>s.t===r1.at);
 const result=applyAdaptivePoseScan(base,plan,[{id:r1.id,sample:full},{id:mid.id,sample:{...full,t:mid.at,status:'ambiguous',personCount:2,points:[],angles:{}}}]);
 assert.equal(result.report.recovered,1);assert.equal(result.report.inserted,1);assert.equal(result.report.insertedUsable,0);
 assert.equal(result.samples.find(s=>s.t===mid.at).status,'ambiguous');assert.ok(result.report.afterCandidates<3);
});
test('no observed side or extensive gap cannot invent anchors',()=>{
 const good=original(),base=good.map(missing),p=planAdaptivePoseScan(base,'squat',dims);assert.equal(p.side,null);assert.equal(p.requests.length,0);
 const r=applyAdaptivePoseScan(base,p,[]);assert.equal(r.report.afterObserved,0);
});
test('same side stays fixed from baseline despite stronger alternate side',()=>{
 const {base,plan}=isolate();const r=applyAdaptivePoseScan(base,plan,[]);
 assert.equal(r.report.side,plan.side);
 assert.equal(analyzeContinuousPoseMotion(r.samples,'squat',{...dims,fixedSide:plan.side}).completeCandidates,r.report.afterCandidates);
});
test('no fabricated intermediate samples on cancellation and duplicate or unplanned observations rejected',()=>{
 const {base,plan}=isolate(),request=plan.requests[0],r=applyAdaptivePoseScan(base,plan,[]);
 assert.equal(r.samples.length,base.length);assert.equal(r.report.attempted,0);assert.equal(r.report.inserted,0);
 assert.throws(()=>applyAdaptivePoseScan(base,plan,[{id:'unplanned',sample:base[0]}]),/Unexpected/);
 assert.throws(()=>applyAdaptivePoseScan(base,plan,[{id:request.id},{id:request.id}]),/duplicate/);
});
test('a newly measured multi-person retry remains an explicit barrier to future recovery',()=>{
 const {base,plan,good}=isolate(),request=plan.requests.find(r=>r.kind==='retry'),sample=good.find(s=>s.t===request.at);
 const r=applyAdaptivePoseScan(base,plan,[{id:request.id,sample:{...sample,status:'ambiguous',personCount:2,points:[],angles:{}}}]);
 assert.equal(r.report.recovered,0);assert.equal(r.samples.find(s=>s.t===request.at).status,'ambiguous');
});
