// Generate deterministic crop plans or evaluate the actual native crop outputs.
// Public clips and private seed references only; aggregate results contain no poses.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';
import {planAdaptivePoseScan,applyAdaptivePoseScan} from '../src/adaptive-pose.mjs';
import {planSmartJointRecovery,mapSmartCropPose,applySmartJointRecovery} from '../src/smart-joint-recovery.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
const [mode,clipsDir,baseDir,retryDir,plansDir,cropsDir,devRef,portraitRef,out]=process.argv.slice(2);
if(!['plan','audit'].includes(mode)||!plansDir||(mode==='audit'&&!out))throw Error('Usage: audit-smart-joint-public.mjs plan|audit CLIPS BASE_POSES RETRY_POSES PLANS [CROP_RESULTS DEV_SEEDS PORTRAIT_SEEDS OUTPUT]');
const dev=mode==='audit'?JSON.parse(await readFile(devRef)):null,portrait=mode==='audit'?JSON.parse(await readFile(portraitRef)):null;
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
 if(mode==='plan'){await writeFile(planPath,planText);console.log(name,plan.requests.length);continue;}
 const planBytes=await readFile(planPath),crop=JSON.parse(await readFile(join(cropsDir,name+'.json')));
 if(planBytes.toString()!==planText||crop.planSha256!==hash(planBytes)||crop.videoSha256!==sha||crop.modelSha256!==POSE_MODEL_SHA||crop.runtimeVersion!=='0.10.32'||crop.schema!=='dc-smart-joint-crop-observations-v1')throw Error('Crop provenance mismatch: '+name);
 const mapped=crop.results.map(x=>{const v=plan.requests.find(r=>r.id===x.id)?.variants.find(v=>v.id===x.variant);if(!v)throw Error('Unknown crop');return {id:x.id,variant:x.variant,sample:mapSmartCropPose(x.poses,v.crop,width,height,x.t)};});
 const m=applySmartJointRecovery(r.samples,plan,mapped);
 const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',path,'-map','0:v:0','-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-f','rawvideo','-'],{maxBuffer:150e6,timeout:90000});
 const stride=w*h*4,n=raw.length/stride,k=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===k),slice=i=>raw.subarray(i*stride,(i+1)*stride);
 if(!Number.isInteger(n)||!seed)throw Error('Bad frames or seed');
 const tracker=new PlateMemoryHubTracker(slice(k),w,h,seed[1],seed[2]),frames=[];
 for(let i=k;i<n;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,barY:p.y/h,x:p.x/w,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
 const common={frames,lift,poseSource:'local-model',sameVideo:true,width,height,poseMethod:'turning-points',fixedSide:ap.side};
 const f21=fuseRepEvidence({...common,poseSamples:r.samples}),f22=fuseRepEvidence({...common,poseSamples:m.samples});
 const compact=f=>{const seen=new Set();for(const r of f.rows.filter(r=>['bar-pose-agreement','bar-complete','gap-supported-pose'].includes(r.kind))){const j=windows.findIndex(([s,e],i)=>!seen.has(i)&&r.to>=s&&r.to<=e);if(j>=0)seen.add(j);}return {combined:f.combinedCandidates,gapSupported:f.counts['gap-supported-pose'],matchedUpperWindows:seen.size};};
 const {details,...stats}=m.report,reasonCounts={};for(const d of details)reasonCounts[d.status]=(reasonCounts[d.status]??0)+1;
 const result={lift,orientation:w>h?'landscape':'portrait',...stats,beforeTotal:r.samples.length,reasonCounts,combined21:compact(f21),combined22:compact(f22)};
 results.push(result);console.log(JSON.stringify(result));
}
if(mode==='audit')await writeFile(out,JSON.stringify({schema:'dc-smart-joint-public-development-v1',runtime:'MediaPipe Python 0.10.32 IMAGE CPU, OpenCV resized actual crops',modelSha256:POSE_MODEL_SHA,method:'Same four previously studied CC clips, same exact source, full-frame 21.0 base/alternate passes, two distinct crops at each planned missing single-person slot. Two-scale and original-neighbor agreement required; no cross-frame landmark assembly. No independent accuracy or browser performance claim.',results},null,2)+'\n');
