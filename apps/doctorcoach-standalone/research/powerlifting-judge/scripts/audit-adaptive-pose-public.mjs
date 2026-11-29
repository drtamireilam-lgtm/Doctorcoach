// Reproducible aggregate audit: same public footage, pinned model, actual second-pass
// observations. Full 10 Hz pass is precomputed for offline replay; only planned
// timestamps are consumed by the adaptive algorithm.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';
import {planAdaptivePoseScan,applyAdaptivePoseScan} from '../src/adaptive-pose.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
const [clipsDir,baseDir,retryDir,devRef,portraitRef,out]=process.argv.slice(2);
if(!out)throw Error('Usage: audit-adaptive-pose-public.mjs clips-dir 5hz-dir 10hz-dir dev-reference.json portrait-reference.json output.json');
const dev=JSON.parse(await readFile(devRef)),portrait=JSON.parse(await readFile(portraitRef));
const clips=[
 {name:'landscape-squat',lift:'squat',ref:dev.squat,w:320,h:180,windows:[[3.2,3.8],[6.2,6.95]]},
 {name:'landscape-bench',lift:'bench',ref:dev.bench,w:320,h:180,windows:[[1,1.8],[4.15,4.95]]},
 {name:'landscape-deadlift',lift:'deadlift',ref:dev.deadlift,w:320,h:180,windows:[[1.85,2.5],[5.6,6.3]]},
 {name:'portrait-squat',lift:'squat',ref:portrait.squat,w:180,h:320,windows:[[2.45,3.1],[6.05,6.75],[9.7,10.3],[13.5,13.97]]}
];
const results=[];
for(const {name,lift,ref,w,h,windows} of clips){
 const path=join(clipsDir,name+'.webm'),sha=createHash('sha256').update(await readFile(path)).digest('hex');
 const base=JSON.parse(await readFile(join(baseDir,name+'.json'))),retry=JSON.parse(await readFile(join(retryDir,name+'.json')));
 for(const [d,hz,size] of [[base,5,512],[retry,10,768]])if(d.videoSha256!==sha||d.clip!==name||d.modelSha256!==POSE_MODEL_SHA||d.runtimeVersion!=='0.10.32'||d.sampleFps!==hz||(d.maxSide??512)!==size)throw Error('Pose provenance mismatch');
 const a=validatePoseTrace(base),b=validatePoseTrace(retry),plan=planAdaptivePoseScan(a.samples,lift,a);
 const merged=applyAdaptivePoseScan(a.samples,plan,plan.requests.map(r=>({id:r.id,sample:b.samples.find(s=>Math.abs(s.t-r.at)<.001)})));
 const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',path,'-map','0:v:0','-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-f','rawvideo','-'],{maxBuffer:150e6,timeout:90000});
 const stride=w*h*4,n=raw.length/stride,k=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===k),slice=i=>raw.subarray(i*stride,(i+1)*stride);
 if(!Number.isInteger(n)||!seed)throw Error('Invalid frames or seed');
 const tracker=new PlateMemoryHubTracker(slice(k),w,h,seed[1],seed[2]),frames=[];
 for(let i=k;i<n;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,barY:p.y/h,x:p.x/w,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
 const common={frames,lift,poseSource:'local-model',sameVideo:true,width:a.width,height:a.height,poseMethod:'turning-points',fixedSide:plan.side};
 const f20=fuseRepEvidence({...common,poseSamples:a.samples}),f21=fuseRepEvidence({...common,poseSamples:merged.samples});
 function compact(f){const seen=new Set();for(const r of f.rows.filter(r=>['bar-pose-agreement','bar-complete','gap-supported-pose'].includes(r.kind))){const j=windows.findIndex(([s,e],i)=>!seen.has(i)&&r.to>=s&&r.to<=e);if(j>=0)seen.add(j);}return {barComplete:f.barCompleteCount,combined:f.combinedCandidates,gapSupported:f.counts['gap-supported-pose'],matchedUpperWindows:seen.size};}
 const {details,...stats}=merged.report;
 const result={lift,orientation:w>h?'landscape':'portrait',...stats,originalMissing:stats.baselineCount-stats.beforeObserved,remainingOriginalMissing:stats.baselineCount-stats.beforeObserved-stats.recovered,full10HzSamples:b.samples.length,combined20:compact(f20),combined21:compact(f21)};
 results.push(result);console.log(JSON.stringify(result));
}
await writeFile(out,JSON.stringify({schema:'dc-adaptive-pose-public-development-v1',runtime:'MediaPipe Python 0.10.32 IMAGE CPU',modelSha256:POSE_MODEL_SHA,method:'Replayed the same four CC-licensed previously studied clips, same exact source SHA, fixed body side, 5 Hz max-side 512 base and 10 Hz max-side 768 alternate pass. Full alternate pass is precomputed offline; only planned samples consumed. No pose landmarks or derived times imputed. Not independent validation, not browser performance measurement.',results},null,2)+'\n');
