// Replay the identical 22.0 public crop data and compare dual-side analysis.
// Public clips and private seed references only; aggregate results contain no poses.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';
import {planAdaptivePoseScan,applyAdaptivePoseScan} from '../src/adaptive-pose.mjs';
import {planSmartJointRecovery,mapSmartCropPose,applySmartJointRecovery} from '../src/smart-joint-recovery.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {analyzeDualSidePoseMotion} from '../src/dual-side-pose.mjs';
import {analyzeContinuousPoseMotion} from '../src/pose-motion.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
const [clipsDir,baseDir,retryDir,plansDir,cropsDir,devRef,portraitRef,newClips,newPoses,out]=process.argv.slice(2);
if(!out)throw Error('Usage: audit-dual-side-public.mjs CLIPS BASE_POSES RETRY_POSES PLANS CROP_RESULTS DEV_SEEDS PORTRAIT_SEEDS NEW_CLIPS NEW_POSES OUTPUT');
const dev=JSON.parse(await readFile(devRef)),portrait=JSON.parse(await readFile(portraitRef));
const clips=[
 {name:'landscape-squat',lift:'squat',w:320,h:180,ref:dev?.squat,windows:[[3.2,3.8],[6.2,6.95]]},
 {name:'landscape-bench',lift:'bench',w:320,h:180,ref:dev?.bench,windows:[[1,1.8],[4.15,4.95]]},
 {name:'landscape-deadlift',lift:'deadlift',w:320,h:180,ref:dev?.deadlift,windows:[[1.85,2.5],[5.6,6.3]]},
 {name:'portrait-squat',lift:'squat',w:180,h:320,ref:portrait?.squat,windows:[[2.45,3.1],[6.05,6.75],[9.7,10.3],[13.5,13.97]]}
];
await mkdir(plansDir,{recursive:true});const results=[];
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const {name,lift,w,h,ref,windows} of clips){
 const path=join(clipsDir,name+'.webm'),sha=hash(await readFile(path));
 const base=JSON.parse(await readFile(join(baseDir,name+'.json'))),retry=JSON.parse(await readFile(join(retryDir,name+'.json')));
 for(const [d,hz,size] of [[base,5,512],[retry,10,768]])if(d.videoSha256!==sha||d.clip!==name||d.modelSha256!==POSE_MODEL_SHA||d.runtimeVersion!=='0.10.32'||d.sampleFps!==hz||(d.maxSide??512)!==size)throw Error('Full-frame pose provenance mismatch');
 const a=validatePoseTrace(base),b=validatePoseTrace(retry),ap=planAdaptivePoseScan(a.samples,lift,a);
 const r=applyAdaptivePoseScan(a.samples,ap,ap.requests.map(r=>({id:r.id,sample:b.samples.find(s=>Math.abs(s.t-r.at)<.001)})));
 const {width,height}=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',path])).streams[0];
 const plan=planSmartJointRecovery(r.samples,lift,{width,height,fixedSide:ap.side}),planText=JSON.stringify(plan),planPath=join(plansDir,name+'.json');
 
 const planBytes=await readFile(planPath),crop=JSON.parse(await readFile(join(cropsDir,name+'.json')));
 if(planBytes.toString()!==planText||crop.planSha256!==hash(planBytes)||crop.videoSha256!==sha||crop.modelSha256!==POSE_MODEL_SHA||crop.runtimeVersion!=='0.10.32'||crop.schema!=='dc-smart-joint-crop-observations-v1')throw Error('Crop provenance mismatch: '+name);
 const mapped=crop.results.map(x=>{const v=plan.requests.find(r=>r.id===x.id)?.variants.find(v=>v.id===x.variant);if(!v)throw Error('Unknown crop');return {id:x.id,variant:x.variant,sample:mapSmartCropPose(x.poses,v.crop,width,height,x.t)};});
 const m=applySmartJointRecovery(r.samples,plan,mapped);
 const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',path,'-map','0:v:0','-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-f','rawvideo','-'],{maxBuffer:150e6,timeout:90000});
 const stride=w*h*4,n=raw.length/stride,k=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===k),slice=i=>raw.subarray(i*stride,(i+1)*stride);
 if(!Number.isInteger(n)||!seed)throw Error('Bad frames or seed');
 const tracker=new PlateMemoryHubTracker(slice(k),w,h,seed[1],seed[2]),frames=[];
 for(let i=k;i<n;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,barY:p.y/h,x:p.x/w,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
 const common={frames,lift,poseSource:'local-model',sameVideo:true,width,height,fixedSide:ap.side};
 const f22=fuseRepEvidence({...common,poseMethod:'turning-points',poseSamples:m.samples}),f23=fuseRepEvidence({...common,poseMethod:'dual-side',poseSamples:m.samples,baselineSamples:a.samples});
 const compact=f=>{const seen=new Set();for(const r of f.rows.filter(r=>['bar-pose-agreement','bar-complete','gap-supported-pose'].includes(r.kind))){const j=windows.findIndex(([s,e],i)=>!seen.has(i)&&r.to>=s&&r.to<=e);if(j>=0)seen.add(j);}return {combined:f.combinedCandidates,gapSupported:f.counts['gap-supported-pose'],matchedUpperWindows:seen.size,body:f.poseCandidateCount};};
 const result={lift,orientation:w>h?'landscape':'portrait',primarySide:ap.side,dualSideCounts:f23.dualAnalysis.sideCounts,bilateral:f23.dualAnalysis.bilateral,singleSide:f23.dualAnalysis.singleSide,conflicts:f23.dualAnalysis.conflicts.length,baseline22:compact(f22),dual23:compact(f23)};
 results.push(result);console.log(JSON.stringify(result));
}
// New context controls: selected from contact sheets before inspecting the pose
// output. No bar track is seeded and they cannot become fused/bar repetitions.
const newCases=[
 {name:'new-squat-bodyweight',extension:'webm',lift:'squat',context:'edited bodyweight instructional montage',source:'CRiles23, Squats Wikipedia, CC BY-SA 3.0'},
 {name:'new-squat-raise',extension:'webm',lift:'squat',context:'squat with frontal raise, not barbell',source:'Taco Fleur/Cavemantraining, Squat and Frontal Raise, CC BY-SA 4.0',windows:[[2.8,4.2],[5.8,7.1],[9,10.5],[15.5,17.4],[20.8,22.6],[26.8,28.24]]},
 {name:'new-squat-singleleg',extension:'webm',lift:'squat',context:'single-leg squat variant, not standard bilateral squat',source:'RickyBennison, Basic single leg squat, CC BY-SA 4.0'},
 {name:'competition-deadlift',extension:'mp4',lift:'deadlift',context:'crowded competition partial/cut excerpt',start:10.5,duration:2.3},
 {name:'competition-bench',extension:'mp4',lift:'bench',context:'crowded competition partial/cut excerpt',start:20.5,duration:2.3},
 {name:'competition-squat',extension:'mp4',lift:'squat',context:'crowded competition partial/cut excerpt',start:61,duration:2.3}
];
const expanded=[];
for(const c of newCases){
 const d=JSON.parse(await readFile(join(newPoses,c.name+'.json'))),sha=hash(await readFile(join(newClips,c.name+'.'+c.extension)));
 if(d.videoSha256!==sha||d.clip!==c.name||d.modelSha256!==POSE_MODEL_SHA||d.runtimeVersion!=='0.10.32'||d.sampleFps!==5)throw Error('New pose provenance mismatch');
 const a=validatePoseTrace(d),p22=analyzeContinuousPoseMotion(a.samples,c.lift,a),p23=analyzeDualSidePoseMotion(a.samples,c.lift,a);
 const f23=fuseRepEvidence({frames:[],lift:c.lift,poseSamples:a.samples,poseSource:'local-model',sameVideo:true,width:a.width,height:a.height,poseMethod:'dual-side'});
 const match=p=>{if(!c.windows)return null;const seen=new Set();for(const r of p.rows.filter(r=>r.kind!=='pose-partial-extension')){const i=c.windows.findIndex(([s,e],i)=>!seen.has(i)&&r.ascentEnd>=s&&r.ascentEnd<=e);if(i>=0)seen.add(i);}return seen.size;};
 const result={lift:c.lift,context:c.context,source:c.source??'DVIDS, WPAFB Powerlifting Competition 2026, public domain',excerptStart:c.start??null,excerptDuration:c.duration??null,samples:a.samples.length,multiPersonSamples:a.samples.filter(s=>s.personCount>1||s.status==='ambiguous').length,
 referenceUpperWindows:c.windows?.length??null,body22:p22.completeCandidates,body23:p23.completeCandidates,match22:match(p22),match23:match(p23),sideCounts:p23.sideCounts,bilateral:p23.bilateral,singleSide:p23.singleSide,conflicts:p23.conflicts.length,combined23:f23.combinedCandidates};
 expanded.push(result);console.log(JSON.stringify(result));
}
await writeFile(out,JSON.stringify({schema:'dc-dual-side-public-development-v1',modelSha256:POSE_MODEL_SHA,runtime:'MediaPipe Python 0.10.32 IMAGE CPU',method:'Same four public development recordings with exact 22.0 pose/crop inputs, fixed primary side uses recovered data and opposite side uses original 5 Hz full-frame data. Six additional excerpts from four newly acquired public videos; no bar tracking for new contexts. Contact-sheet approximate windows only on the squat-and-raise variant before pose output; remaining contexts unlabeled. No independent judging/accuracy or browser speed claim.',results,expanded},null,2)+'\n');
