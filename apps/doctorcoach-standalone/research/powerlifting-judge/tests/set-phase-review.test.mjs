import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewSetPhases} from '../src/set-phase-review.mjs';
import {syntheticVbtTrace} from '../src/vbt.mjs';

const example=()=>syntheticVbtTrace().frames.map(f=>({...f,metricEligible:true,x:.4}));
const review=(frames,lift='squat',options={})=>reviewSetPhases({frames,lift,...options});
const trace=(parts)=>{let i=0;return parts.flatMap(([a,b,d])=>Array.from({length:Math.round(d*30)},(_,j)=>({t:i++/30,barY:a+(b-a)*j/Math.round(d*30),x:.4,tracked:true,metricEligible:true})));};
test('three full cycles with measured durations, bottom dwell and projected speed',()=>{
 const r=review(example());assert.equal(r.completeCount,3);assert.equal(r.partialCount,0);
 assert.deepEqual(r.rows.map(x=>x.up.duration),[.6,.8,1]);assert.deepEqual(r.rows.map(x=>x.bottomPauseSeconds),[.2,.2,.2]);
 assert.ok(r.rows[0].up.imageHeightsPerSecond>r.rows[2].up.imageHeightsPerSecond);
 assert.equal(r.rows[0].up.horizontalTravel,0);assert.equal(r.officialJudgment,null);assert.equal(r.rows[0].up.meanVelocityMps,undefined);
});
test('continuous cycles need no pause when a reversal is observed',()=>{
 const r=review(trace([[.2,.7,.7],[.7,.2,.7],[.2,.7,.7],[.7,.2,.7],[.2,.2,.3]]));
 assert.equal(r.completeCount,2);assert.deepEqual(r.rows.map(x=>x.up.closure),['reversal','plateau']);
});
test('missing, provisional, checkpoint and time gap cannot close an interrupted cycle',()=>{
 for(const gap of ['missing','provisional','checkpoint','time']){
  const f=example(),at=28;
  if(gap==='missing')f[at].tracked=false;
  if(gap==='provisional')delete f[at].metricEligible;
  if(gap==='checkpoint')f[at].manualCheckpoint=true;
  if(gap==='time')for(let i=at;i<f.length;i++)f[i].t+=.3;
  const r=review(f);assert.equal(r.completeCount,2,gap);assert.ok(r.partialCount>=1,gap);assert.equal(r.segments,2,gap);
  assert.ok(r.rows.filter(x=>x.kind==='complete-candidate').every(x=>x.segment===1));
 }
});
test('squat or bench starts mid-ascent or ends before return: partial only',()=>{
 const r=review(trace([[.7,.2,.6],[.2,.2,.3],[.2,.7,.6],[.7,.4,.4]]),'bench');
 assert.equal(r.completeCount,0);assert.equal(r.rows.filter(x=>x.kind==='partial-ascent').length,2);assert.equal(r.rows.at(-1).up.closure,'open');
});
test('deadlift needs observed lower dwell or preceding descent and confirmed upper end',()=>{
 const parts=[[.7,.7,.2],[.7,.2,.75],[.2,.2,.3],[.2,.7,.65],[.7,.7,.2],[.7,.2,.75],[.2,.2,.3]];
 const r=review(trace(parts),'deadlift');assert.equal(r.completeCount,2);
 assert.equal(review(trace([[.7,.2,.75],[.2,.2,.3]]),'deadlift').completeCount,0);
 assert.equal(review(trace([[.7,.7,.2],[.7,.2,.75]]),'deadlift').completeCount,0);
});
test('still and jittery traces do not become repetitions; malformed timing fails',()=>{
 assert.equal(review(example().map((f,i)=>({...f,barY:.4+(i%2)*.003}))).rows.length,0);
 const f=example();f[1].t=f[0].t;assert.throws(()=>review(f),/Non-monotonic/);
});
test('nearby same-video angle evidence requires continuous measured observations and same-side joints',()=>{
 const f=example(),samples=f.filter((_,i)=>i%3===0).map((x,i)=>{const points=Array.from({length:33},()=>({x:.4,y:.25,visibility:.95}));points[23]={x:.4,y:.55,visibility:.95};points[24]={x:.5,y:.55,visibility:.95};return {t:x.t,status:'measured',personCount:1,points,angles:{leftKnee:85+i%75,leftHip:80+i%80}};});
 const options={poseSamples:samples,sameVideo:true,width:320,height:180};
 assert.ok(review(f,'squat',options).rows[0].pose?.ascentAngleChange.leftKnee!==undefined);
 assert.equal(review(f,'squat',{...options,sameVideo:false}).rows[0].pose,null);
 assert.equal(review(f,'squat',{...options,poseSamples:samples.map(s=>s.t>.4&&s.t<.9?{...s,status:'ambiguous',personCount:2}:s)}).rows[0].pose,null);
 assert.equal(review(f,'squat',{...options,poseSamples:samples.map(s=>({...s,angles:{leftKnee:100,rightHip:100}}))}).rows[0].pose,null);
 assert.equal(review(f,'squat',{...options,source:'synthetic'}).rows[0].pose,null);
});
test('synthetic data explicitly labelled, strict local eligibility, unsupported sources ignored',()=>{
 const f=syntheticVbtTrace().frames;
 assert.equal(review(f).completeCount,0);assert.equal(review(f,'squat',{source:'synthetic'}).completeCount,3);
 assert.equal(review(example(),'squat',{source:'imported'}).completeCount,0);
});
