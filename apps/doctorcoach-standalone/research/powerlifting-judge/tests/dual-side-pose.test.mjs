import test from 'node:test';import assert from 'node:assert/strict';
import {analyzeDualSidePoseMotion,dualSideSamples,reconcileDualPoseEvents} from '../src/dual-side-pose.mjs';
import {syntheticRepFusion,syntheticDualSideExample} from '../fixtures/rep-fusion.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
const dims={width:320,height:480};
const event=(a,b,c,side)=>({kind:'pose-cycle-candidate',side,descentStart:a,bottomAt:b,ascentEnd:c,angleExcursion:100,projectedTravel:.2,closure:'observed-reversal',confirmedAt:c+.2});
for(const lift of ['squat','bench','deadlift']){
 test(lift+' two aligned sides produce three candidates, not six',()=>{
  const a=syntheticRepFusion(lift,{continuous:true}),r=analyzeDualSidePoseMotion(a.poseSamples,lift,a);
  assert.equal(r.sideCounts.left.complete,3);assert.equal(r.sideCounts.right.complete,3);assert.equal(r.completeCandidates,3);assert.equal(r.bilateral,3);assert.equal(r.singleSide,0);
  assert.ok(r.rows.every(x=>x.sideEvidence.length===2&&x.sideDifferences.bottomSeconds===0));
 });
 test(lift+' complementary sides recover a separate complete candidate without combining limb tracks',()=>{
  const a=syntheticDualSideExample(lift),old=fuseRepEvidence({...a,poseMethod:'turning-points'}),r=fuseRepEvidence({...a,poseMethod:'dual-side'});
  assert.equal(old.poseCandidateCount,2);assert.equal(r.poseCandidateCount,3);assert.equal(r.dualAnalysis.bilateral,1);assert.equal(r.dualAnalysis.singleSide,2);
  assert.equal(r.combinedCandidates,2);assert.equal(r.counts['gap-supported-pose'],1);assert.equal(r.counts['pose-only'],1);
 });
}
test('bilateral match uses one entire preferred-side event and reports measured differences',()=>{
 const l=event(0,.8,1.6,'left'),r={...event(.1,.9,1.8,'right'),angleExcursion:82};
 const out=reconcileDualPoseEvents([l],[r],'squat','right');
 assert.equal(out.rows.length,1);assert.equal(out.rows[0].descentStart,r.descentStart);assert.equal(out.rows[0].ascentEnd,r.ascentEnd);
 assert.equal(out.rows[0].sideDifferences.angleExcursionDegrees,18);assert.equal(out.rows[0].sideDifferences.endSeconds,.2);
});
test('many-to-one overlap or mistimed overlap is unresolved, not duplicated',()=>{
 const a=event(0,.5,1,'left'),b=event(1.1,1.6,2.1,'left'),wide=event(0,.8,2.1,'right');
 const r=reconcileDualPoseEvents([a,b],[wide],'squat','left');assert.equal(r.rows.length,0);assert.equal(r.conflicts.length,1);assert.equal(r.conflicts[0].reason,'ambiguous-overlap');
 const mismatch=reconcileDualPoseEvents([event(0,.7,1.5,'left')],[event(.1,1.1,2.2,'right')],'squat','left');assert.equal(mismatch.rows.length,0);assert.equal(mismatch.conflicts[0].reason,'incompatible-timing');
});
test('distinct non-overlapping candidates and explicitly opposing evidence stay separate',()=>{
 const a=event(0,.5,1,'left'),b=event(1.4,1.9,2.4,'right');
 assert.equal(reconcileDualPoseEvents([a],[b],'squat','left').rows.length,2);
 const r=reconcileDualPoseEvents([a],[],'squat','left',{opposed:()=>true});assert.equal(r.rows.length,0);assert.equal(r.conflicts[0].reason,'opposing-observed-motion');
});
test('adaptive other-side uses original baseline and retains new observed ambiguity',()=>{
 const a=syntheticRepFusion('squat',{continuous:true}),base=a.poseSamples,adapted=base.map(s=>({...s,scanKind:'crop',validatedSide:'left'}));
 const streams=dualSideSamples(adapted,'right',{preferredSide:'left',baselineSamples:base});assert.ok(streams.every(s=>!s.scanKind));
 assert.ok(dualSideSamples(adapted,'right',{preferredSide:'left'}).every(s=>s.status==='low-confidence'));
 const t=base[4].t,changed=adapted.map(s=>s.t===t?{...s,status:'ambiguous',personCount:2,points:[],angles:{}}:s);
 assert.equal(dualSideSamples(changed,'right',{preferredSide:'left',baselineSamples:base}).find(s=>s.t===t).status,'ambiguous');
 const r=analyzeDualSidePoseMotion(changed,'squat',{...dims,fixedSide:'left',baselineSamples:base});assert.ok(r.completeCandidates<3);
 assert.throws(()=>analyzeDualSidePoseMotion(adapted,'squat',{...dims,fixedSide:'left',baselineSamples:base.map(s=>({...s,t:s.t+100}))}),/same-time/);
});
test('unvalidated or different-video pose cannot become bilateral evidence',()=>{
 const a=syntheticRepFusion('squat',{continuous:true}),r=fuseRepEvidence({...a,source:'local-video',poseSource:'imported-unverified',sameVideo:false,poseMethod:'dual-side'});
 assert.equal(r.poseCandidateCount,0);assert.equal(r.dualAnalysis,null);
});
test('continuous opposite-side flexion during a complete left ascent vetoes a single-side candidate',()=>{
 const a=syntheticRepFusion('squat'),samples=structuredClone(a.poseSamples.filter(s=>s.t<2.6));
 for(const s of samples){
  if(s.t<1.2||s.t>1.8){for(const i of [12,24,26,28])s.points[i]=null;continue;}
  const frac=(s.t-1.2)/.6,value=165-80*frac;
  s.angles.rightKnee=s.angles.rightHip=value;s.points[24].y=.48+.1*frac;
 }
 const r=analyzeDualSidePoseMotion(samples,'squat',dims);
 assert.equal(r.sideCounts.left.complete,1);assert.equal(r.sideCounts.right.complete,0);assert.equal(r.completeCandidates,0);
 assert.equal(r.conflicts[0].reason,'opposing-observed-motion');
});
