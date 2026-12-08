import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewDeadliftJudgment} from '../src/deadlift-judgment.mjs';
const make=ys=>ys.map((barY,i)=>({t:i*.05,barY,x:.6,tracked:true,metricEligible:true}));
const review=(ys,opts={})=>reviewDeadliftJudgment({frames:make(ys),source:'local-video',lift:'deadlift',start:0,top:(ys.length-1)*.05,cameraStable:true,...opts});
const normal=[.7,.7,.69,.68,.67,.66,.65,.64,.63,.62,.61,.60,.59,.59,.59];
test('review continuous ascent and hold without asserting pass',()=>{const r=review(normal);assert.equal(r.available,true);assert.equal(r.downward,'none-resolved');assert.equal(r.oscillation,'none-resolved');assert.equal(r.hitching,'manual-review');assert.equal(r.officialJudgment,null);});
test('persistent pre-lockout dip remains candidate even if ascent recovers',()=>{const r=review([.7,.69,.68,.67,.65,.64,.65,.66,.66,.66,.65,.64,.62,.61,.60,.59,.58,.57,.57,.57]);assert.equal(r.downward,'candidate');assert.ok(r.events.some(e=>e.kind==='downward-candidate'));});
test('normal lowering after user-marked top is excluded',()=>{const r=review(normal,{frames:make([...normal,.60,.65,.7]),top:.7});assert.equal(r.downward,'none-resolved');});
test('near-terminal settling is review rather than automatic failure',()=>{const r=review([.7,.69,.68,.67,.66,.65,.64,.63,.62,.61,.60,.59,.58,.57,.57,.58,.58,.58,.58]);assert.equal(r.downward,'terminal-review');});
test('tiny changes are not a failure, but may indicate oscillation',()=>{const r=review([.7,.69,.68,.67,.66,.657,.654,.654,.658,.659,.659,.654,.65,.646,.646,.650,.651,.651,.647,.64,.63,.62,.61]);assert.notEqual(r.downward,'candidate');assert.equal(r.oscillation,'candidate');});
test('moving camera, lost frames, manual reseed, synthetic source and invalid timestamps abstain',()=>{assert.equal(review(normal,{cameraStable:false}).reason,'camera-stability-required');assert.equal(review(normal,{source:'synthetic'}).available,false);for(const patch of [{tracked:false},{metricEligible:false},{manualCheckpoint:true},{breakBefore:true}]){const f=make(normal);Object.assign(f[4],patch);assert.equal(review(normal,{frames:f}).reason,'tracking-gap');}const f=make(normal);f[3].t=f[2].t;assert.equal(review(normal,{frames:f}).reason,'invalid-observations');});
test('manual observations remain distinct from algorithmic results',()=>{const r=review(normal,{hitching:'seen',lockout:'not-seen'});assert.equal(r.userObservations.hitching,'seen');assert.equal(r.hitching,'manual-review');assert.equal(r.officialJudgment,null);});
test('possible hitching is a synchronized re-flexion/stall cue, not proof of support',()=>{
 const ys=[.72,.71,.70,.69,.68,.67,.66,.66,.66,.66,.66,.65,.64,.63,.62,.61,.60,.59,.58,.57];
 const pose=(t,knee,personCount=1)=>{const points=Array(33).fill(null);points[23]={y:.5,visibility:.95};points[25]={y:.72,visibility:.95};return {t,status:'measured',personCount,points,angles:{leftKnee:knee}};};
 const p=[pose(.3,162),pose(.45,148),pose(.6,165)];
 const r=review(ys,{poseSource:'local-model',poseSamples:p});assert.equal(r.hitching,'candidate');assert.equal(r.hitchIndicators[0].kind,'knee-reflexion-stall-candidate');assert.equal(r.userObservations.hitching,'uncertain');
 assert.equal(review(ys,{poseSource:'imported-unverified',poseSamples:p}).hitching,'manual-review');
 assert.equal(review(ys,{poseSource:'local-model',poseSamples:[p[0],pose(.45,148,2),p[2]]}).hitching,'manual-review');
});
test('missing interval endpoints or a time gap cannot yield a green review',()=>{
 const f=make(normal);assert.equal(review(normal,{frames:f.slice(4)}).available,false);assert.equal(review(normal,{frames:[...f.slice(0,4),...f.slice(8)]}).reason,'tracking-gap');
});
test('two-point background translation correction removes shared image motion; loss abstains',()=>{
 const f=make(normal).map((row,i)=>({...row,barY:row.barY+i*.002,cameraRefY:.3+i*.002,cameraRefValid:true}));
 const r=review(normal,{frames:f,cameraMode:'reference'});assert.equal(r.available,true);assert.equal(r.downward,'none-resolved');assert.equal(r.travel,review(normal).travel);
 f[4].cameraRefValid=false;assert.equal(review(normal,{frames:f,cameraMode:'reference'}).reason,'reference-lost');
 assert.equal(review(normal,{frames:make(normal),cameraMode:'reference'}).available,false);
});

import {reviewCompetitionMotion,competitionVisualReview} from '../src/deadlift-judgment.mjs';
const motion=(lift,ys=normal,opts={})=>reviewCompetitionMotion({frames:make(ys),source:'local-video',lift,start:0,top:(ys.length-1)*.05,cameraStable:true,...opts});
test('squat and bench retain terminal downward candidates unlike deadlift shoulder settling',()=>{
 const ys=[.7,.69,.68,.67,.66,.65,.64,.63,.62,.61,.60,.59,.58,.57,.57,.58,.58,.58,.58];
 for(const lift of ['squat','bench']){const m=motion(lift,ys);assert.equal(m.downward,'candidate');assert.equal(m.hitchIndicators.length,0);}
 assert.equal(motion('deadlift',ys).downward,'terminal-review');
});
test('competition verdict requires recorded manual review, not clean tracking alone',()=>{
 const m=motion('squat'),findings={depth:'pass',lockout:'pass',descent:'pass',recovery:'pass'};
 assert.equal(competitionVisualReview({motion:m,findings}).verdict,'UNCERTAIN');
 assert.equal(competitionVisualReview({motion:m,findings,reviewed:true}).verdict,'PASS');
 assert.equal(competitionVisualReview({motion:m,findings:{...findings,depth:'fail'},reviewed:true}).verdict,'FAIL');
 assert.equal(competitionVisualReview({motion:m,findings:{...findings,depth:'uncertain'},reviewed:true}).verdict,'UNCERTAIN');
 assert.equal(competitionVisualReview({motion:m,findings,reviewed:true}).officialJudgment,null);
});
test('bench single feature reversal is not proof of whole-bar motion; pause requires continuous observed window',()=>{
 const frames=make([.7,.7,.7,.7,.7,.7,.69,.68,.66,.64,.62,.60,.59,.58,.58]);
 const m=motion('bench',normal,{frames,start:.25,top:.7}),findings={pause:'pass',depth:'pass',lockout:'pass',descent:'pass'};
 assert.equal(m.available,true);
 assert.equal(competitionVisualReview({motion:m,findings,reviewed:true}).verdict,'UNCERTAIN');
 const r=competitionVisualReview({motion:m,findings,reviewed:true,pauseStart:0,frames});
 assert.equal(r.verdict,'PASS');assert.equal(r.pause.seconds,.25);assert.equal(r.pause.status,'no-movement-resolved');
 frames[2].tracked=false;
 assert.equal(competitionVisualReview({motion:m,findings,reviewed:true,pauseStart:0,frames}).verdict,'UNCERTAIN');
});
test('deadlift observed thigh support and descent fail independently; oscillation alone does not decide',()=>{
 const m=motion('deadlift');
 assert.equal(competitionVisualReview({motion:m,findings:{lockout:'pass',descent:'pass',hitching:'fail'},reviewed:true}).verdict,'FAIL');
 assert.equal(competitionVisualReview({motion:m,findings:{lockout:'pass',descent:'pass',hitching:'pass'},reviewed:true}).verdict,'PASS');
});

test('oscillation produces timestamped review candidates without asserting a legal fault',()=>{
 const r=motion('deadlift',[.7,.69,.68,.67,.66,.657,.654,.654,.658,.659,.659,.654,.65,.646,.646,.650,.651,.651,.647,.64,.63,.62,.61]);
 assert.equal(r.oscillation,'candidate');assert.ok(r.oscillationEvents.length>=2);
 assert.ok(r.oscillationEvents.every(e=>e.t>=r.start&&e.t<=r.top&&e.kind==='direction-change-review'));
 assert.equal(r.officialJudgment,null);
});
