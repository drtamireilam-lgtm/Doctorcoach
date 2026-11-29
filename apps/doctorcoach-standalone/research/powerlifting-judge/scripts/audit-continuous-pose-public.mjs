// Same-video native CPU MediaPipe audit, public footage only. No landmarks,
// raw traces, source hashes or individual labels written to the aggregate.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';
import {analyzePoseMotion,analyzeContinuousPoseMotion} from '../src/pose-motion.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
const [clipsDir,posesDir,devRef,portraitRef,out]=process.argv.slice(2);
if(!out)throw Error('Usage: audit-continuous-pose-public.mjs clips-dir poses-dir dev-reference.json portrait-reference.json output.json');
const dev=JSON.parse(await readFile(devRef)),portrait=JSON.parse(await readFile(portraitRef));
const clips=[
 {name:'landscape-squat',lift:'squat',ref:dev.squat,w:320,h:180,windows:[[3.2,3.8],[6.2,6.95]],visualCycles:2},
 {name:'landscape-bench',lift:'bench',ref:dev.bench,w:320,h:180,windows:[[1,1.8],[4.15,4.95]],visualCycles:1},
 {name:'landscape-deadlift',lift:'deadlift',ref:dev.deadlift,w:320,h:180,windows:[[1.85,2.5],[5.6,6.3]],visualCycles:2},
 {name:'portrait-squat',lift:'squat',ref:portrait.squat,w:180,h:320,windows:[[2.45,3.1],[6.05,6.75],[9.7,10.3],[13.5,13.97]],visualCycles:4}
];
const results=[];
for(const {name,lift,ref,w,h,windows,visualCycles} of clips){
 const path=join(clipsDir,name+'.webm'),bytes=await readFile(path),d=JSON.parse(await readFile(join(posesDir,name+'.json')));
 if(d.videoSha256!==createHash('sha256').update(bytes).digest('hex')||d.modelSha256!==POSE_MODEL_SHA||d.runtimeVersion!=='0.10.32'||d.sampleFps!==5||d.clip!==name)throw Error('Pose provenance mismatch: '+name);
 const {samples,width,height}=validatePoseTrace(d),raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',path,'-map','0:v:0','-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-f','rawvideo','-'],{maxBuffer:150e6,timeout:90000});
 const stride=w*h*4,n=raw.length/stride,seedIndex=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===seedIndex),slice=i=>raw.subarray(i*stride,(i+1)*stride);
 if(!Number.isInteger(n)||!seed)throw Error('Invalid raw frames or seed');
 const tracker=new PlateMemoryHubTracker(slice(seedIndex),w,h,seed[1],seed[2]),frames=[];
 // Same bar-only tracking as v18/19, not re-seeded or tuned using pose.
 for(let i=seedIndex;i<n;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,barY:p.y/h,x:p.x/w,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
 const dims={width,height},p19=analyzePoseMotion(samples,lift,dims),p20=analyzeContinuousPoseMotion(samples,lift,dims);
 // This is an offline model replay of a hash-verified same recording, not app import.
 const common={frames,lift,poseSamples:samples,poseSource:'local-model',sameVideo:true,...dims};
 const f19=fuseRepEvidence({...common,poseMethod:'plateau'}),f20=fuseRepEvidence({...common,poseMethod:'turning-points'});
 function matches(times){const seen=new Set();for(const t of times){const i=windows.findIndex(([a,b],i)=>!seen.has(i)&&t>=a&&t<=b);if(i>=0)seen.add(i);}return seen.size;}
 const pc=p=>({complete:p.completeCandidates,partial:p.partialCandidates,matchedUpperWindows:matches(p.rows.filter(r=>r.kind!=='pose-partial-extension').map(r=>r.ascentEnd))});
 const fc=f=>({barComplete:f.barCompleteCount,agreement:f.counts['bar-pose-agreement'],gapSupported:f.counts['gap-supported-pose'],poseOnly:f.counts['pose-only'],unresolved:f.counts['unresolved-pose'],combined:f.combinedCandidates,combinedMatchedUpperWindows:matches(f.rows.filter(r=>['bar-pose-agreement','bar-complete','gap-supported-pose'].includes(r.kind)).map(r=>r.to))});
 const r={lift,orientation:w>h?'landscape':'portrait',visualUpperEnds:windows.length,visualCycles,barFrames:n,barEligible:frames.filter(f=>f.metricEligible).length,poseSamples:samples.length,fixedSideObserved:p20.observed,pose19:pc(p19),pose20:pc(p20),fusion19:fc(f19),fusion20:fc(f20)};
 results.push(r);console.log(JSON.stringify(r));
}
const synthetic=['squat','bench','deadlift'].map(lift=>{
 const a=syntheticRepFusion(lift,{continuous:true}),p19=analyzePoseMotion(a.poseSamples,lift,a),p20=analyzeContinuousPoseMotion(a.poseSamples,lift,a);
 const f19=fuseRepEvidence({...a,poseMethod:'plateau'}),f20=fuseRepEvidence({...a,poseMethod:'turning-points'});
 return {lift,knownCycles:3,pose19:p19.completeCandidates,pose20:p20.completeCandidates,combined19:f19.combinedCandidates,combined20:f20.combinedCandidates,gapSupported20:f20.counts['gap-supported-pose']};
});
await writeFile(out,JSON.stringify({schema:'dc-continuous-pose-public-development-v1',modelSha256:POSE_MODEL_SHA,runtime:'MediaPipe Python 0.10.32 IMAGE mode, CPU',poseHz:5,barHz:30,method:'The same previously examined CC-licensed four public clips and approximate upper-end windows as 18.0. Source SHA verified between native pose extraction and bar decoding; same seed coordinates, no bar-tracker retuning. The pose endpoint band was refined after the first development replay. No independent human labels, actual sensor or competition ground truth. Python native runtime uses the same pinned model but is not a browser benchmark. Complete body candidates are not automatically verified bar lifts.',results,syntheticMethod:'Generated continuous cycles with one simulated internal and one complete bar occlusion. Not real inference.',synthetic},null,2)+'\n');
