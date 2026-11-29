// Aggregate-only controlled engineering benchmark and replay of already-reviewed public bar tracks.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {reviewSetPhases} from '../src/set-phase-review.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
import assert from 'node:assert/strict';
const [devDir,devRef,portraitDir,portraitRef,out]=process.argv.slice(2);
if(!out)throw Error('Usage: node scripts/audit-rep-fusion.mjs dev-dir dev-reference.json portrait-dir portrait-reference.json output.json');
const synthetic=[];
function mask(frames,a,b){
 let previousHidden=false;
 return frames.map(f=>{const hidden=f.t>=a&&f.t<b;const startRecovery=!hidden&&previousHidden;previousHidden=hidden;
  return {...f,tracked:!hidden,metricEligible:!hidden,barY:hidden?null:f.barY,x:hidden?null:f.x,breakBefore:startRecovery,recovered:startRecovery};});
}
for(const lift of ['squat','bench','deadlift']){
 const base=syntheticRepFusion(lift,{occlusion:false}),period=2.6;
 const offsets=lift==='deadlift'?[.25,.4,.55,.7,.85]:[.3,.55,.8,1.05,1.3,1.55];
 const totals={lift,cases:0,expectedReps:0,barComplete:0,gapSupported:0,combinedCandidates:0,extraCandidates:0,exactThree:0,barOnlyExactThree:0,abstainsWhenPoseMissing:0};
 for(const offset of offsets)for(const length of [.2,.4,.6]){
  const frames=mask(base.frames,period+offset,period+offset+length),prior=reviewSetPhases({...base,frames}),r=fuseRepEvidence({...base,frames});
  const noPose=fuseRepEvidence({...base,frames,poseSamples:[]});
  assert.equal(prior.completeCount,r.barCompleteCount);
  assert.equal(noPose.barCompleteCount,noPose.combinedCandidates);
  totals.cases++;totals.expectedReps+=3;totals.barComplete+=prior.completeCount;totals.gapSupported+=r.counts['gap-supported-pose'];totals.combinedCandidates+=r.combinedCandidates;
  totals.extraCandidates+=Math.max(0,r.combinedCandidates-3);totals.exactThree+=Number(r.combinedCandidates===3);totals.barOnlyExactThree+=Number(prior.completeCount===3);
  totals.abstainsWhenPoseMissing+=Number(noPose.counts['gap-supported-pose']===0);
 }
 synthetic.push(totals);console.log(totals);
}
const dev=JSON.parse(await readFile(devRef)),portrait=JSON.parse(await readFile(portraitRef));
const publicClips=[];
for(const {lift,root,ref,w,h} of [...['squat','bench','deadlift'].map(lift=>({lift,root:devDir,ref:dev[lift],w:320,h:180})),{lift:'squat',root:portraitDir,ref:portrait.squat,w:180,h:320}]){
 const raw=await readFile(join(root,lift+'.rgba')),stride=w*h*4,n=raw.length/stride,k=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===k),slice=i=>raw.subarray(i*stride,(i+1)*stride);
 if(!Number.isInteger(n))throw Error('Malformed video frames');
 const tracker=new PlateMemoryHubTracker(slice(k),w,h,seed[1],seed[2]),frames=[];
 for(let i=k;i<n;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,x:p.x/w,barY:p.y/h,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
 const prior=reviewSetPhases({frames,lift}),r=fuseRepEvidence({frames,lift});
 assert.equal(r.combinedCandidates,prior.completeCount);assert.equal(r.counts['gap-supported-pose'],0);
 const result={lift,orientation:w>h?'landscape':'portrait',sourceFrames:n,eligibleFrames:frames.filter(f=>f.metricEligible).length,barComplete18:prior.completeCount,barComplete19:r.barCompleteCount,gapSupported19:r.counts['gap-supported-pose'],combined19:r.combinedCandidates,poseStatus:r.poseStatus};
 publicClips.push(result);console.log(result);
}
await writeFile(out,JSON.stringify({schema:'dc-rep-fusion-engineering-v1',syntheticMethod:'Three generated known cycles at 30 Hz with synthetic fixed-side joint data at 5 Hz. One artificial interruption per trace, offsets and durations preselected across second cycle. Same traces reused across conditions, not real model inference or independent accuracy.',synthetic,publicMethod:'Replayed same four locally decoded CC-licensed clips and manually selected seeds from v17/v18; no pose model available. Tests unchanged bar-only count and withholding of unobserved gap support, not real fusion performance.',publicClips},null,2)+'\n');
