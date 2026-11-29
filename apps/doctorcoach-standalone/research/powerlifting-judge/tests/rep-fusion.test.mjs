import test from 'node:test';
import assert from 'node:assert/strict';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
import {reviewSetPhases} from '../src/set-phase-review.mjs';
const fixture=lift=>syntheticRepFusion(lift);
const local=a=>({...a,source:'local-video',poseSource:'local-model',sameVideo:true});
const fullFrames=a=>a.frames.map((f,i)=>{
 const index=Math.floor(i/6),fraction=(i%6)/6,values=a.poseSamples.map(p=>p.angles.leftKnee),value=values[index]+((values[index+1]??values[index])-values[index])*fraction;
 return {...f,tracked:true,metricEligible:true,barY:.25+(165-value)*.0035,x:.4,breakBefore:false,recovered:false};
});
for(const lift of ['squat','bench','deadlift'])test(lift+' supports one interrupted rep without duplicating complete bar or adding pose-only count',()=>{
 const a=fixture(lift),r=fuseRepEvidence(a),g=r.rows.find(x=>x.kind==='gap-supported-pose');
 assert.equal(r.barCompleteCount,1);assert.equal(r.counts['bar-pose-agreement'],1);
 assert.equal(r.counts['gap-supported-pose'],1);assert.equal(r.counts['pose-only'],1);
 assert.equal(r.combinedCandidates,2);assert.equal(r.poseCandidateCount,3);
 assert.equal(g.barSpeed,null);assert.equal(g.officialJudgment,null);
 assert.ok(g.gap.seconds>0&&g.gap.seconds<=1.2);
 assert.equal(new Set(g.fragments.map(f=>f.segment)).size,2);
 assert.ok(g.fragments.every(f=>f.end<=g.gap.before||f.start>=g.gap.after));
 assert.ok(g.fragments.filter(f=>f.wrist.status==='supported').length>=2);
 assert.equal(r.identityVerified,false);
});
test('uninterrupted complete bar and pose count once per rep',()=>{
 const a=fixture('squat'),r=fuseRepEvidence({...a,frames:fullFrames(a)});
 assert.equal(r.barCompleteCount,3);assert.equal(r.combinedCandidates,3);
 assert.equal(r.counts['bar-pose-agreement'],3);assert.equal(r.counts['gap-supported-pose'],0);
 assert.equal(new Set(r.rows.map(r=>r.poseId)).size,3);
});
test('local imported, synthetic or wrong-video poses cannot corroborate bar data',()=>{
 const a=local(fixture('squat'));
 for(const opts of [{poseSource:'imported-unverified'},{poseSource:'synthetic'},{sameVideo:false}]){
  const r=fuseRepEvidence({...a,...opts});assert.equal(r.barCompleteCount,1);assert.equal(r.combinedCandidates,1);
  assert.equal(r.poseCandidateCount,0);assert.equal(r.poseStatus,'unavailable');
 }
 assert.equal(fuseRepEvidence(a).counts['gap-supported-pose'],1);
});
test('missing or multiple-person observation in the body run prevents bridging',()=>{
 for(const status of ['no-pose','ambiguous']){
  const a=fixture('squat');const sample=a.poseSamples.find(p=>p.t===3.6);sample.status=status;sample.personCount=status==='ambiguous'?2:0;
  assert.equal(fuseRepEvidence(a).counts['gap-supported-pose'],0);
 }
});
test('manual and unexplained restarts are not automatic gap support',()=>{
 for(const method of ['manual','unknown']){
  const a=fixture('squat'),f=a.frames.find(x=>x.recovered);
  if(method==='manual')f.manualCheckpoint=true;
  else f.recovered=false;
  const r=fuseRepEvidence(a);assert.equal(r.counts['gap-supported-pose'],0);
  assert.ok(r.rows.some(x=>x.reason==='manual-or-unknown-break'));
 }
});
test('separate long or multiple interruptions cannot certify a gap-supported rep',()=>{
 const a=fixture('squat'),long=a.frames.map(f=>f.t>=3&&f.t<=4.4?{...f,tracked:false,metricEligible:false,barY:null}:f);
 assert.equal(fuseRepEvidence({...a,frames:long}).counts['gap-supported-pose'],0);
 const two=a.frames.map(f=>f.t>3&&f.t<3.2?{...f,tracked:false,metricEligible:false,barY:null}:f);
 assert.equal(fuseRepEvidence({...a,frames:two}).counts['gap-supported-pose'],0);
});
test('missing or opposing same-side wrists with continuous lower-body pose withhold gap support',()=>{
 for(const type of ['missing','opposed']){
  const a=fixture('squat');
  for(const s of a.poseSamples.filter(s=>s.t>=2.6&&s.t<=4.8)){
   for(const i of [15,16]){if(type==='missing')s.points[i]=null;else s.points[i].y=1-s.points[i].y;}
  }
  const r=fuseRepEvidence(a);assert.equal(r.counts['gap-supported-pose'],0);
  assert.equal(r.poseCandidateCount,3);assert.ok(r.rows.some(x=>x.kind==='unresolved-pose'));
 }
});
test('pose-only candidates remain separate even without any bar observation',()=>{
 const a=fixture('squat'),r=fuseRepEvidence({...local(a),frames:[]});
 assert.equal(r.combinedCandidates,0);assert.equal(r.counts['pose-only'],3);
 assert.ok(r.rows.every(x=>x.barSpeed===null));
});
test('observed but stationary bar cannot be mistaken for absence',()=>{
 const a=fixture('squat'),r=fuseRepEvidence({...a,frames:fullFrames(a).map(f=>({...f,barY:.4}))});
 assert.equal(r.barCompleteCount,0);assert.equal(r.counts['gap-supported-pose'],0);
 assert.equal(r.counts['pose-only'],0);assert.equal(r.counts['unresolved-pose'],3);
});
test('overlapping but time-mismatched bar and pose keep the baseline count, no duplicate',()=>{
 const a=fixture('squat'),r=fuseRepEvidence({...a,frames:fullFrames(a),poseSamples:a.poseSamples.map(s=>({...s,t:s.t+.55}))});
 assert.equal(r.barCompleteCount,3);assert.equal(r.combinedCandidates,3);assert.equal(r.counts['gap-supported-pose'],0);
 assert.ok(r.conflictedBarCount>=1);assert.ok(r.counts['unresolved-pose']>=1);
});
test('unavailable or invalid pose preserves exactly the 18.0 complete bar count; malformed timing rejected',()=>{
 const a=local(fixture('deadlift')),prior=reviewSetPhases(a);
 const r=fuseRepEvidence({...a,poseSamples:a.poseSamples.map(s=>({...s,t:0}))});
 assert.equal(r.barCompleteCount,prior.completeCount);assert.equal(r.combinedCandidates,prior.completeCount);assert.equal(r.poseStatus,'invalid');
 const frames=a.frames.slice();frames[3]={...frames[3],t:frames[2].t};
 assert.throws(()=>fuseRepEvidence({...a,frames}),/Non-monotonic/);
});
