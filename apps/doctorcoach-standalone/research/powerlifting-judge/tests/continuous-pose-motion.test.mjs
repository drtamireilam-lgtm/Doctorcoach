import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeContinuousPoseMotion,analyzePoseMotion} from '../src/pose-motion.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
const fixture=(lift,opts={})=>syntheticRepFusion(lift,{continuous:true,...opts});
const analyze=a=>analyzeContinuousPoseMotion(a.poseSamples,a.lift,a);
for(const lift of ['squat','bench','deadlift']){
 test(lift+' detects all three observed continuous motions without intervening holds',()=>{
  const a=fixture(lift,{occlusion:false}),before=analyzePoseMotion(a.poseSamples,lift,a),r=analyze(a);
  assert.equal(r.completeCandidates,3);assert.ok(before.completeCandidates<3);
  assert.deepEqual(r.rows.map(x=>x.closure),['observed-reversal','observed-reversal','observed-terminal-hold']);
  assert.ok(r.rows.every(x=>x.confirmedAt>x.ascentEnd&&x.officialJudgment===null&&x.side==='left'));
  for(const x of r.rows)for(const t of [x.bottomAt,x.ascentEnd,x.confirmedAt])assert.ok(a.poseSamples.some(s=>s.t===t));
  assert.equal(r.identityVerified,false);
 });
 test(lift+' fuses continuous pose and bar gaps without imputed speed or duplicate count',()=>{
  const a=fixture(lift),r=fuseRepEvidence({...a,poseMethod:'turning-points'});
  assert.equal(r.poseCandidateCount,3);assert.equal(r.barCompleteCount,1);assert.equal(r.counts['bar-pose-agreement'],1);
  assert.equal(r.counts['gap-supported-pose'],1);assert.equal(r.counts['pose-only'],1);assert.equal(r.combinedCandidates,2);
  const gap=r.rows.find(x=>x.kind==='gap-supported-pose');assert.equal(gap.barSpeed,null);assert.equal(gap.poseClosure,'observed-reversal');assert.ok(gap.poseConfirmedAt>gap.poseEnd);
 });
}
test('missing terminal closure stays partial, never fills missing endpoint',()=>{
 const a=fixture('squat'),last=analyze(a).rows.at(-1).ascentEnd;
 a.poseSamples=a.poseSamples.filter(s=>s.t<=last);
 const r=analyze(a);assert.equal(r.completeCandidates,2);assert.equal(r.partialCandidates,1);assert.equal(r.rows.at(-1).closure,'open');
});
test('deadlift initial mid-ascent without lower dwell remains partial',()=>{
 const a=fixture('deadlift');a.poseSamples=a.poseSamples.slice(1);
 const r=analyze(a);assert.equal(r.completeCandidates,2);assert.equal(r.rows[0].kind,'pose-partial-extension');
});
test('missing, ambiguous, time gap, and side change cannot bridge a reversal',()=>{
 for(const mode of ['missing','ambiguous','gap','side']){
  const a=fixture('squat'),i=a.poseSamples.findIndex(s=>s.t===1.8);
  if(mode==='missing')a.poseSamples[i].status='no-pose';
  if(mode==='ambiguous')a.poseSamples[i].personCount=2;
  if(mode==='gap')for(let j=i;j<a.poseSamples.length;j++)a.poseSamples[j].t+=.4;
  if(mode==='side'){for(const [index,s] of a.poseSamples.entries())for(const j of (index===i?[11,23,25,27]:[12,24,26,28]))s.points[j]=null;}
  const r=analyze(a);assert.ok(r.completeCandidates<3,mode);assert.ok(r.runs>=2,mode);
 }
});
test('static angles, geometry without angular movement, and angular movement without geometry are rejected',()=>{
 const a=fixture('squat');
 for(const mode of ['angle-static','geometry-static','hip-only']){
  const x=structuredClone(a);
  for(const p of x.poseSamples){
   if(mode==='angle-static')p.angles.leftHip=p.angles.rightHip=p.angles.leftKnee=p.angles.rightKnee=100;
   if(mode==='geometry-static')for(const j of [23,24])p.points[j].y=.48;
   if(mode==='hip-only')p.angles.leftKnee=p.angles.rightKnee=165;
  }
  assert.equal(analyze(x).completeCandidates,0,mode);
 }
});
test('plateau baseline stays selectable; advanced method does not compromise source isolation',()=>{
 const a=fixture('squat');
 const prior=fuseRepEvidence({...a,poseMethod:'plateau'}),next=fuseRepEvidence({...a,poseMethod:'turning-points'});
 assert.equal(prior.poseCandidateCount,0);assert.equal(next.poseCandidateCount,3);
 for(const bad of [{poseSource:'imported-unverified'},{sameVideo:false}]){
  const r=fuseRepEvidence({...a,source:'local-video',poseSource:'local-model',sameVideo:true,...bad,poseMethod:'turning-points'});
  assert.equal(r.counts['gap-supported-pose'],0);assert.equal(r.poseCandidateCount,0);
 }
 assert.throws(()=>fuseRepEvidence({...a,poseMethod:'unknown'}),/Invalid pose method/);
 const invalid=structuredClone(a);invalid.poseSamples[1].t=invalid.poseSamples[0].t;
 assert.throws(()=>analyze(invalid),/Invalid pose motion timing/);
});
test('existing held repetitions retain one-to-one count under advanced method',()=>{
 for(const lift of ['squat','bench','deadlift']){
  const a=syntheticRepFusion(lift),r=fuseRepEvidence({...a,poseMethod:'turning-points'});
  assert.equal(r.poseCandidateCount,3);assert.equal(r.counts['bar-pose-agreement'],1);assert.equal(r.counts['gap-supported-pose'],1);assert.equal(r.counts['pose-only'],1);
 }
});
test('small drift on a measured upper plateau does not delay arrival or invalidate terminal hold',()=>{
 const a=syntheticRepFusion('squat',{occlusion:false}),base=analyze(a),last=base.rows.at(-1);
 const after=a.poseSamples.filter(s=>s.t>=last.ascentEnd);
 for(const [i,s] of after.entries())for(const key of ['leftHip','rightHip','leftKnee','rightKnee'])s.angles[key]=165+Math.min(4,i);
 const r=analyze(a),row=r.rows.at(-1);
 assert.equal(r.completeCandidates,3);assert.equal(row.ascentEnd,last.ascentEnd);
 assert.equal(row.closure,'observed-terminal-hold');assert.ok(row.confirmedAt>row.ascentEnd);
});
