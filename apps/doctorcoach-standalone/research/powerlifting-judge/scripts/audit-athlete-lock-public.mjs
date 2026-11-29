// Actual native scoped detections from public footage. Manual spatial regions
// and raw pose/signature files are local inputs, not committed.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {makeAthleteScope,makeSceneSignature,compareSceneSignatures,createAthleteScopeSession,selectScopedPose,scopeBarFrames} from '../src/athlete-scope.mjs';
import {PERSON_DETECTOR_SHA,selectAthleteDetection,selectLockedPose,createAthleteLockSession} from '../src/athlete-lock.mjs';
import {analyzeDualSidePoseMotion} from '../src/dual-side-pose.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {POSE_MODEL_SHA} from '../src/pose.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
const [clipsDir,regionsFile,observationsDir,boxesDir,plansDir,cropsDir,portraitReference,out]=process.argv.slice(2);
if(!out)throw Error('Usage: audit-athlete-lock-public.mjs CLIPS REGIONS SCOPE_OBSERVATIONS BOXES PLANS CROPS PORTRAIT_SEEDS OUTPUT (OUTPUT=plan creates plans)');
const regions=JSON.parse(await readFile(regionsFile)),results=[];
for(const [name,c] of Object.entries(regions)){
 const path=join(clipsDir,name+'.'+c.extension),d=JSON.parse(await readFile(join(observationsDir,name+'.json')));
 if(d.schema!=='dc-native-scope-observations-v1'||d.videoSha256!==createHash('sha256').update(await readFile(path)).digest('hex')||d.modelSha256!==POSE_MODEL_SHA||d.runtimeVersion!=='0.10.32')throw Error('Scope provenance mismatch');
 const scope=makeAthleteScope(c.a,c.b,{width:d.width,height:d.height,at:0});
 if(JSON.stringify(scope.crop)!==JSON.stringify(d.crop))throw Error('Scope crop mismatch');
 const boxes=JSON.parse(await readFile(join(boxesDir,name+'.json')));
 if(boxes.schema!=='dc-native-person-boxes-v1'||boxes.videoSha256!==d.videoSha256||boxes.detectorSha256!==PERSON_DETECTOR_SHA||boxes.runtimeVersion!==d.runtimeVersion||boxes.width!==d.width||boxes.height!==d.height||boxes.samples.length!==d.samples.length||boxes.samples.some((r,i)=>r.t!==d.samples[i].t))throw Error('Detector provenance mismatch');
 const plan={scope,requests:boxes.samples.flatMap(r=>{const {crops}=selectAthleteDetection(r.people,scope);return crops?[{t:r.t,crops}]:[];})};
 const planPath=join(plansDir,name+'.json');
 if(out==='plan'){await writeFile(planPath,JSON.stringify(plan));continue;}
 const planBytes=await readFile(planPath),cropData=JSON.parse(await readFile(join(cropsDir,name+'.json')));
 if(JSON.stringify(JSON.parse(planBytes))!==JSON.stringify(plan)||cropData.schema!=='dc-native-lock-crops-v1'||cropData.planSha256!==createHash('sha256').update(planBytes).digest('hex')||cropData.videoSha256!==d.videoSha256||cropData.modelSha256!==POSE_MODEL_SHA||cropData.runtimeVersion!==d.runtimeVersion||cropData.samples.length!==plan.requests.length||cropData.samples.some((r,i)=>r.t!==plan.requests[i].t))throw Error('Crop provenance mismatch');
 const observations=d.samples.map((r,i)=>({...r,...boxes.samples[i],...(cropData.samples.find(c=>c.t===r.t)??{widePoses:[],tightPoses:[]}),signature:makeSceneSignature(r.signatureBytes)}));
 const prior=createAthleteScopeSession(scope),session=createAthleteLockSession(scope);
 for(const r of observations)if(!prior.observe(r))break;
 for(const r of observations)if(!session.observe(r))break;
 const selected=session.result(),body=analyzeDualSidePoseMotion(selected.samples,c.lift,d);
 const independent=observations.map(r=>selectLockedPose(r,scope).sample),reasons={};
 for(const s of independent)reasons[s.scopeReason]=(reasons[s.scopeReason]??0)+1;
 let barCombined=null;
 if(name==='portrait-squat'){
  const ref=JSON.parse(await readFile(portraitReference)).squat,w=180,h=320,stride=w*h*4;
  const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',path,'-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-f','rawvideo','-'],{maxBuffer:150e6,timeout:90000});
  const k=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===k),slice=i=>raw.subarray(i*stride,(i+1)*stride),tracker=new PlateMemoryHubTracker(slice(k),w,h,seed[1],seed[2]),frames=[];
  for(let i=k;i<raw.length/stride;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,barY:p.y/h,x:p.x/w,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
  const f=fuseRepEvidence({frames:scopeBarFrames(frames,selected.samples,selected.report),lift:c.lift,poseSamples:selected.samples,poseSource:'local-model',sameVideo:true,width:d.width,height:d.height,poseMethod:'dual-side'});barCombined=f.combinedCandidates;
 }
 const r={context:name==='portrait-squat'?'clean portrait squat':'crowded partial competition '+c.lift,lift:c.lift,sourceSamples:d.samples.length,fullFrameReportedMultiple:d.samples.filter(s=>s.fullPoses.length>1).length,
 detectorCrowdFrames:boxes.samples.filter(s=>s.people.length>1).length,maxDetectedPeople:Math.max(...boxes.samples.map(s=>s.people.length)),uniqueDetectorRegions:plan.requests.length,priorScopeAccepted:prior.result().report.accepted,independentRegionMatches:independent.filter(s=>s.scopeAccepted).length,independentReasons:reasons,sessionAccepted:selected.report.accepted,sessionWithheld:selected.report.withheld,stopped:selected.report.stopped,stopReason:selected.report.stopReason,bodyCandidates:body.completeCandidates,combinedBarCandidates:barCombined};
 results.push(r);console.log(JSON.stringify(r));
}
if(out!=='plan')await writeFile(out,JSON.stringify({schema:'dc-athlete-lock-public-development-v1',poseModelSha256:POSE_MODEL_SHA,detectorSha256:PERSON_DETECTOR_SHA,runtime:'MediaPipe Python 0.10.32 IMAGE CPU',method:'Same manual regions and public development excerpts as v24. Separate whole-frame EfficientDet person localization and two actual target-derived pose crops. Reported people counts are model observations, not annotated ground truth; no identity verification, raw images or point coordinates. No blind accuracy or browser inference claim.',results},null,2)+'\n');
