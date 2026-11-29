// Source and all intermediate model/plan hashes checked; no raw pose output.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {makeAthleteScope,makeSceneSignature} from '../src/athlete-scope.mjs';
import {PERSON_DETECTOR_SHA} from '../src/athlete-lock.mjs';
import {planTrackedAthlete,selectTrackedAthlete,createAthleteTrackingSession} from '../src/athlete-tracking.mjs';
import {planLiftFocus,selectLiftAwareAthlete,createLiftAwareTrackingSession} from '../src/lift-specific-tracking.mjs';
import {POSE_MODEL_SHA} from '../src/pose.mjs';
import {analyzeDualSidePoseMotion} from '../src/dual-side-pose.mjs';
const [clips,regionsPath,scopeDir,boxesDir,v26Crops,focusPlans,focusCrops,out]=process.argv.slice(2);
if(!out)throw Error('Usage: ... CLIPS REGIONS SCOPE BOXES V26_CROPS FOCUS_PLANS FOCUS_CROPS OUTPUT|plan');
const read=async p=>JSON.parse(await readFile(p)),sha=x=>createHash('sha256').update(x).digest('hex'),regions=await read(regionsPath),results=[];
await mkdir(focusPlans,{recursive:true});
for(const [name,c] of Object.entries(regions)){
 const source=sha(await readFile(join(clips,name+'.'+c.extension))),d=await read(join(scopeDir,name+'.json')),b=await read(join(boxesDir,name+'.json')),base=await read(join(v26Crops,name+'.json'));
 if(d.schema!=='dc-native-scope-observations-v1'||b.schema!=='dc-native-person-boxes-v1'||base.schema!=='dc-native-lock-crops-v1'||[d,b,base].some(x=>x.videoSha256!==source||x.runtimeVersion!=='0.10.32')||d.modelSha256!==POSE_MODEL_SHA||base.modelSha256!==POSE_MODEL_SHA||b.detectorSha256!==PERSON_DETECTOR_SHA||d.width!==b.width||d.height!==b.height||d.samples.length!==b.samples.length||d.samples.some((r,i)=>r.t!==b.samples[i].t))throw Error('Source/model mismatch');
 const scope=makeAthleteScope(c.a,c.b,{width:d.width,height:d.height,at:0});
 const oldPlan={scope,requests:d.samples.flatMap((r,i)=>{const {crops}=planTrackedAthlete(b.samples[i].people,r.fullPoses,scope);return crops?[{t:r.t,crops}]:[];})};
 if(JSON.stringify(scope.crop)!==JSON.stringify(d.crop)||base.planSha256!==sha(JSON.stringify(oldPlan))||base.samples.length!==oldPlan.requests.length||base.samples.some((r,i)=>r.t!==oldPlan.requests[i].t))throw Error('Prior plan mismatch');
 const observations=d.samples.map((r,i)=>({...r,...b.samples[i],...(base.samples.find(k=>k.t===r.t)??{widePoses:[],tightPoses:[]}),signature:makeSceneSignature(r.signatureBytes)}));
 const plan={scope,lift:c.lift,requests:observations.flatMap(r=>{const variants=planLiftFocus(r,scope,c.lift);return variants.length?[{t:r.t,variants}]:[];})},path=join(focusPlans,name+'.json');
 if(out==='plan'){await writeFile(path,JSON.stringify(plan));continue;}
 const data=await read(join(focusCrops,name+'.json')),bytes=await readFile(path);
 if(JSON.stringify(JSON.parse(bytes))!==JSON.stringify(plan)||data.schema!=='dc-native-lift-focus-v1'||data.videoSha256!==source||data.planSha256!==sha(bytes)||data.modelSha256!==POSE_MODEL_SHA||data.runtimeVersion!==d.runtimeVersion||data.samples.length!==plan.requests.length||data.samples.some((r,i)=>r.t!==plan.requests[i].t||r.liftFocus.length!==plan.requests[i].variants.length||r.liftFocus.some((v,j)=>v.id!==plan.requests[i].variants[j].id)))throw Error('Focus provenance mismatch');
 const expanded=observations.map(o=>({...o,liftFocus:data.samples.find(r=>r.t===o.t)?.liftFocus??[]}));
 const a=createAthleteTrackingSession(scope),z=createLiftAwareTrackingSession(scope,c.lift);for(const o of observations)if(!a.observe(o))break;for(const o of expanded)if(!z.observe(o))break;
 const old=a.result(),v=z.result(),ind=expanded.map(o=>selectLiftAwareAthlete(o,scope,c.lift).sample),reasons={};for(const s of ind)reasons[s.scopeReason]=(reasons[s.scopeReason]??0)+1;
 const r={context:name,lift:c.lift,sourceSamples:d.samples.length,v26Accepted:old.report.accepted,v27Accepted:v.report.accepted,fullBodyAccepted:v.report.fullBodyAccepted,partialLowerBody:v.report.partialLowerBody,focusedUpperBody:v.report.focusedUpperBody,acquiredAt:v.report.acquiredAt,eligibleEnd:v.report.eligibleEnd,recovered:v.report.recovered,stopReason:v.report.stopReason,v27BodyCandidates:analyzeDualSidePoseMotion(v.samples,c.lift,d).completeCandidates,focusFrames:plan.requests.length,independentV26:observations.filter(o=>selectTrackedAthlete(o,scope).torso).length,independentV27:ind.filter(s=>s.scopeAccepted).length,independentReasons:reasons,sessionReasons:v.report.detectorReasons};results.push(r);console.log(JSON.stringify(r));
}
if(out!=='plan')await writeFile(out,JSON.stringify({schema:'dc-lift-specific-tracking-development-v1',detectorSha256:PERSON_DETECTOR_SHA,poseModelSha256:POSE_MODEL_SHA,runtime:'MediaPipe Python 0.10.32 CPU, 5 Hz',note:'Development observations, not independent accuracy, identity or official judging. Partial lower-body measurements are distinct from whole-body lock and not admitted to scoped bar fusion.',results},null,2)+'\n');
