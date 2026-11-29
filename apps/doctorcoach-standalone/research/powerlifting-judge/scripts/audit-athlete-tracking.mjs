// Actual native detector/crop observations; only aggregate results written.
// Source videos, raw poses, crop plans and manually selected regions remain local.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {makeAthleteScope,makeSceneSignature} from '../src/athlete-scope.mjs';
import {PERSON_DETECTOR_SHA,createAthleteLockSession,selectAthleteDetection} from '../src/athlete-lock.mjs';
import {planTrackedAthlete,selectTrackedAthlete,createAthleteTrackingSession} from '../src/athlete-tracking.mjs';
import {POSE_MODEL_SHA} from '../src/pose.mjs';
import {analyzeDualSidePoseMotion} from '../src/dual-side-pose.mjs';
const [clips,regionsPath,scopeDir,boxesDir,oldCropsDir,planDir,cropsDir,out]=process.argv.slice(2);
if(!out)throw Error('Usage: ... CLIPS REGIONS SCOPE BOXES V25_CROPS V26_PLANS V26_CROPS OUTPUT|plan');
const read=async path=>JSON.parse(await readFile(path)),sha=bytes=>createHash('sha256').update(bytes).digest('hex'),regions=await read(regionsPath),results=[];
await mkdir(planDir,{recursive:true});
for(const [name,c] of Object.entries(regions)){
 const source=sha(await readFile(join(clips,name+'.'+c.extension))),d=await read(join(scopeDir,name+'.json')),b=await read(join(boxesDir,name+'.json'));
 if(d.schema!=='dc-native-scope-observations-v1'||b.schema!=='dc-native-person-boxes-v1'||d.videoSha256!==source||b.videoSha256!==source||d.modelSha256!==POSE_MODEL_SHA||b.detectorSha256!==PERSON_DETECTOR_SHA||d.runtimeVersion!=='0.10.32'||b.runtimeVersion!==d.runtimeVersion||d.width!==b.width||d.height!==b.height||d.samples.length!==b.samples.length||d.samples.some((r,i)=>r.t!==b.samples[i].t))throw Error('Source/model mismatch');
 const scope=makeAthleteScope(c.a,c.b,{width:d.width,height:d.height,at:0});
 if(JSON.stringify(scope.crop)!==JSON.stringify(d.crop))throw Error('Region mismatch');
 const plan={scope,requests:d.samples.flatMap((r,i)=>{const {crops}=planTrackedAthlete(b.samples[i].people,r.fullPoses,scope);return crops?[{t:r.t,crops}]:[];})};
 const path=join(planDir,name+'.json');if(out==='plan'){await writeFile(path,JSON.stringify(plan));continue;}
 const oldPlan={scope,requests:b.samples.flatMap(r=>{const {crops}=selectAthleteDetection(r.people,scope);return crops?[{t:r.t,crops}]:[];})};
 const old=await read(join(oldCropsDir,name+'.json')),next=await read(join(cropsDir,name+'.json')),planBytes=await readFile(path);
 if(old.planSha256!==sha(JSON.stringify(oldPlan))||old.samples.length!==oldPlan.requests.length||old.samples.some((r,i)=>r.t!==oldPlan.requests[i].t)||JSON.stringify(JSON.parse(planBytes))!==JSON.stringify(plan)||next.planSha256!==sha(planBytes)||next.samples.length!==plan.requests.length||next.samples.some((r,i)=>r.t!==plan.requests[i].t)||[old,next].some(x=>x.schema!=='dc-native-lock-crops-v1'||x.videoSha256!==source||x.modelSha256!==POSE_MODEL_SHA||x.runtimeVersion!==d.runtimeVersion))throw Error('Crop provenance mismatch');
 const observations=extra=>d.samples.map((r,i)=>({...r,...b.samples[i],...(extra.samples.find(k=>k.t===r.t)??{widePoses:[],tightPoses:[]}),signature:makeSceneSignature(r.signatureBytes)}));
 const v25=createAthleteLockSession(scope),v26=createAthleteTrackingSession(scope);for(const o of observations(old))if(!v25.observe(o))break;for(const o of observations(next))if(!v26.observe(o))break;
 const a=v25.result(),z=v26.result(),independent=observations(next).map(o=>selectTrackedAthlete(o,scope).sample),reasons={};for(const x of independent)reasons[x.scopeReason]=(reasons[x.scopeReason]??0)+1;
 const r={context:name,lift:c.lift,sourceSamples:d.samples.length,v25Accepted:a.report.accepted,v26Accepted:z.report.accepted,acquiredAt:z.report.acquiredAt,eligibleEnd:z.report.eligibleEnd,recovered:z.report.recovered,stopReason:z.report.stopReason,v26BodyCandidates:analyzeDualSidePoseMotion(z.samples,c.lift,d).completeCandidates,independentMeasured:independent.filter(x=>x.scopeAccepted).length,independentReasons:reasons,sessionReasons:z.report.detectorReasons};results.push(r);console.log(JSON.stringify(r));
}
if(out!=='plan')await writeFile(out,JSON.stringify({schema:'dc-smart-athlete-tracking-development-v1',detectorSha256:PERSON_DETECTOR_SHA,poseModelSha256:POSE_MODEL_SHA,runtime:'MediaPipe Python 0.10.32 CPU, 5 Hz',note:'Development observations not independent accuracy or person identity. Missing samples never reconstructed. Same original clips/regions as 25.0.',results},null,2)+'\n');
