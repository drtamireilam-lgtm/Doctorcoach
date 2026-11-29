// Actual native scoped detections from public footage. Manual spatial regions
// and raw pose/signature files are local inputs, not committed.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {makeAthleteScope,makeSceneSignature,compareSceneSignatures,createAthleteScopeSession,selectScopedPose,scopeBarFrames} from '../src/athlete-scope.mjs';
import {analyzeDualSidePoseMotion} from '../src/dual-side-pose.mjs';
import {fuseRepEvidence} from '../src/rep-fusion.mjs';
import {POSE_MODEL_SHA} from '../src/pose.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
const [clipsDir,regionsFile,observationsDir,competition,portraitReference,out]=process.argv.slice(2);
if(!out)throw Error('Usage: audit-athlete-scope-public.mjs CLIPS REGIONS OBSERVATIONS COMPETITION_SOURCE PORTRAIT_SEEDS OUTPUT');
const regions=JSON.parse(await readFile(regionsFile)),results=[];
for(const [name,c] of Object.entries(regions)){
 const path=join(clipsDir,name+'.'+c.extension),d=JSON.parse(await readFile(join(observationsDir,name+'.json')));
 if(d.schema!=='dc-native-scope-observations-v1'||d.videoSha256!==createHash('sha256').update(await readFile(path)).digest('hex')||d.modelSha256!==POSE_MODEL_SHA||d.runtimeVersion!=='0.10.32')throw Error('Scope provenance mismatch');
 const scope=makeAthleteScope(c.a,c.b,{width:d.width,height:d.height,at:0});
 if(JSON.stringify(scope.crop)!==JSON.stringify(d.crop))throw Error('Scope crop mismatch');
 const session=createAthleteScopeSession(scope);
 for(const r of d.samples)if(!session.observe({...r,signature:makeSceneSignature(r.signatureBytes)}))break;
 const selected=session.result(),body=analyzeDualSidePoseMotion(selected.samples,c.lift,d);
 const independent=d.samples.map(r=>selectScopedPose(r.fullPoses,r.cropPoses,scope,r.t).sample);
 const reasons={};for(const s of independent)reasons[s.scopeReason]=(reasons[s.scopeReason]??0)+1;
 let barCombined=null;
 if(name==='portrait-squat'){
  const ref=JSON.parse(await readFile(portraitReference)).squat,w=180,h=320,stride=w*h*4;
  const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',path,'-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-f','rawvideo','-'],{maxBuffer:150e6,timeout:90000});
  const k=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===k),slice=i=>raw.subarray(i*stride,(i+1)*stride),tracker=new PlateMemoryHubTracker(slice(k),w,h,seed[1],seed[2]),frames=[];
  for(let i=k;i<raw.length/stride;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,barY:p.y/h,x:p.x/w,breakBefore:p.recovered===true,recovered:p.recovered===true});if(!p.ok)break;}
  const f=fuseRepEvidence({frames:scopeBarFrames(frames,selected.samples,selected.report),lift:c.lift,poseSamples:selected.samples,poseSource:'local-model',sameVideo:true,width:d.width,height:d.height,poseMethod:'dual-side'});barCombined=f.combinedCandidates;
 }
 const r={context:name==='portrait-squat'?'clean portrait squat':'crowded partial competition '+c.lift,lift:c.lift,sourceSamples:d.samples.length,fullFrameReportedMultiple:d.samples.filter(s=>s.fullPoses.length>1).length,
 independentRegionMatches:independent.filter(s=>s.scopeAccepted).length,independentReasons:reasons,sessionAccepted:selected.report.accepted,sessionWithheld:selected.report.withheld,stopped:selected.report.stopped,stopReason:selected.report.stopReason,bodyCandidates:body.completeCandidates,combinedBarCandidates:barCombined};
 results.push(r);console.log(JSON.stringify(r));
}
function detectCuts(path){
 const raw=execFileSync('ffmpeg',['-v','error','-i',path,'-vf','fps=5,scale=32:18,format=rgba','-f','rawvideo','-'],{maxBuffer:5e6}),events=[];
 let last=null;for(let i=0;i<raw.length/2304;i++){const s=makeSceneSignature(raw.subarray(i*2304,(i+1)*2304));if(last&&compareSceneSignatures(last,s).cut)events.push(i/5);last=s;}return {samples:raw.length/2304,events};
}
// Approximate visual windows from contact-sheet review; threshold refined on
// this montage, so this is development evidence rather than held-out accuracy.
const windows=[[10.3,10.8],[12.8,13.4],[20,21],[22.8,23.5],[60.5,61.2],[63,63.8]],montage=detectCuts(competition),clean=detectCuts(join(clipsDir,'portrait-squat.webm'));
const cutAudit={competitionSamples:montage.samples,possibleDiscontinuities:montage.events.length,approximateVisualCutWindows:windows.length,windowsWithFlag:windows.filter(([a,b])=>montage.events.some(t=>t>=a&&t<=b)).length,cleanSamples:clean.samples,cleanDiscontinuityFlags:clean.events.length};
console.log(cutAudit);
await writeFile(out,JSON.stringify({schema:'dc-athlete-scope-public-development-v1',modelSha256:POSE_MODEL_SHA,runtime:'MediaPipe Python 0.10.32 IMAGE CPU; separate full and crop observations',method:'Manual rectangular regions selected visually on initial frames before new scoped inference. Same public excerpts from v23 and clean portrait squat; model detection and spatial consistency do not establish athlete identity or complete person detection. No raw images, pose points or region coordinates in aggregate. Scene discontinuity threshold was refined on development montage; flags also intentionally include rapid camera change. Not independent accuracy or browser performance.',results,cutAudit},null,2)+'\n');
