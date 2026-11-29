// Spatial association of observed torso geometry, not personal identification.
// No inferred landmarks or intervening motion during loss.
import {usableLandmark} from './pose.mjs';
import {mapSmartCropPose} from './smart-joint-recovery.mjs';
import {scopeTorsoDescriptor,scopeTorsoAgreement,scopeContainsPoint,selectScopedPose,compareSceneSignatures} from './athlete-scope.mjs';
import {PERSON_DETECTOR_SHA,normalizedAthleteDetections,athleteDetectionCrops,selectAthleteDetection,evaluateAthleteDetection} from './athlete-lock.mjs';
const atArea=b=>b.w*b.h;
const atOverlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
const atInside=(p,b,pad=0)=>p.x>=b.x-b.w*pad&&p.x<=b.x+b.w*(1+pad)&&p.y>=b.y-b.h*pad&&p.y<=b.y+b.h*(1+pad);
const atDistance=(a,b,s)=>Math.hypot((a.x-b.x)*s.width/s.height,a.y-b.y);
function atAssociate(people,torso,scope){
 const boxes=normalizedAthleteDetections(people),roi={x:scope.crop.x/scope.width,y:scope.crop.y/scope.height,w:scope.crop.w/scope.width,h:scope.crop.h/scope.height};
 const points=torso.points.filter(p=>usableLandmark(p)),covers=(b,pad=0)=>points.filter(p=>atInside(p,b,pad)).length;
 if(points.length<2||!scopeContainsPoint(torso,scope,.04))return null;
 const candidates=boxes.filter(b=>b.score>=.45&&atArea(b)>=.012&&atOverlap(b,roi)/atArea(b)>=.65&&atInside(torso,b)&&covers(b,.04)>=Math.max(2,Math.ceil(points.length*.75)));
 if(candidates.length!==1)return null;
 const box=candidates[0];
 // A peripheral bystander may overlap the region, but any detector covering the
 // target torso center or two of its visible torso landmarks is unresolved.
 if(boxes.some(b=>b!==box&&(atInside(torso,b,.06)||covers(b,.04)>=2)))return null;
 return box;
}
function atFullWitness(full,scope){
 const poses=Array.isArray(full)?full:[],witnesses=poses.map(p=>scopeTorsoDescriptor(p,scope.width,scope.height));
 if(witnesses.some(t=>!t))return null;
 const inside=witnesses.filter(t=>scopeContainsPoint(t,scope,.04));
 return inside.length===1?inside[0]:null;
}
export function planTrackedAthlete(people,fullPoses,scope){
 const standard=selectAthleteDetection(people,scope);
 if(standard.box)return {...standard,route:'standard'};
 const torso=atFullWitness(fullPoses,scope),box=torso&&atAssociate(people,torso,scope);
 const crops=box&&athleteDetectionCrops(box,scope);
 return crops?{status:'torso-associated-box',peopleCount:standard.peopleCount,box,crops,route:'torso-associated'}:{...standard,route:'unavailable'};
}
const atAmbiguity=reason=>['unresolved-torso-association','conflicting-crop-torso','multiple-crop-poses','conflicting-full-frame','conflicting-detector-association','competing-person-box','multiple-region-boxes','lift-focus-ambiguous'].includes(reason);
const atMissing=(t,reason,count,fullCount)=>({t,status:atAmbiguity(reason)?'ambiguous':'no-pose',personCount:0,points:[],angles:{},torsoLean:null,depthProxy:null,scopeAccepted:false,scopeReason:reason,detectedPeople:count,fullPersonCount:fullCount});
export function selectTrackedAthlete(o,scope){
 const selection=planTrackedAthlete(o.people,o.fullPoses,scope),full=Array.isArray(o.fullPoses)?o.fullPoses:[],fail=reason=>({sample:atMissing(o.t,reason,selection.peopleCount,full.length),torso:null,box:null});
 const result=evaluateAthleteDetection(o,scope,selection);
 if(result.torso&&(selection.route==='standard'||result.sample.fullPoseWitness))return {...result,sample:{...result.sample,scopeReason:selection.route==='standard'?'two-detector-crops':'torso-associated-two-crops',trackingEvidence:selection.route}};
 // The manually selected crop plus independent full-frame torso are an
 // alternative evidence route, with independent detector torso association.
 // A competing/contradicting pose inside the chosen target box vetoes it.
 const region=selectScopedPose(full,o.cropPoses,scope,o.t);
 if(!region.torso)return fail(result.sample.scopeReason);
 const box=atAssociate(o.people,region.torso,scope);
 if(!box)return fail(selection.peopleCount===0?'no-region-box':'unresolved-torso-association');
 if(selection.box&&atOverlap(box,selection.box)/(atArea(box)+atArea(selection.box)-atOverlap(box,selection.box))<.5)return fail('conflicting-detector-association');
 if(selection.box&&selection.crops){
  for(const [key,crop] of [['widePoses',selection.crops.wide],['tightPoses',selection.crops.tight]]){
   if((o[key]?.length??0)>1)return fail('multiple-crop-poses');
   if(o[key]?.length===1){
    const p=mapSmartCropPose(o[key],crop,scope.width,scope.height,o.t),torso=scopeTorsoDescriptor(p.points,scope.width,scope.height);
    if(torso&&atInside(torso,box)&&!scopeTorsoAgreement(region.torso,torso,scope))return fail('conflicting-crop-torso');
   }
  }
 }
 return {sample:{...region.sample,scopeReason:'detector-full-region-agreement',detectedPeople:selection.peopleCount,trackingEvidence:'full-region-detector'},torso:region.torso,box};
}
function atContinuous(a,b,scope,gap=false){
 if(!a||!b)return false;
 const ratio=b.torso.length/a.torso.length,boxRatio=atArea(b.box)/atArea(a.box),overlap=atOverlap(a.box,b.box)/(atArea(a.box)+atArea(b.box)-atOverlap(a.box,b.box));
 return atDistance(a.torso,b.torso,scope)<=Math.max(.035,a.torso.length*(gap?.38:.65))&&ratio>=(gap?.67:.55)&&ratio<=(gap?1.5:1.8)&&boxRatio>=.45&&boxRatio<=2.2&&overlap>=(gap?.30:.15);
}
/** A confirmed lock may retain a bounded observation gap. Two consecutive
 * compatible measured observations are required after loss or delayed start.
 * Confirmation slots stay withheld; no backfill and no fusion across loss. */
export function createAthleteTrackingSession(scope,{selectObservation=selectTrackedAthlete,continuity=atContinuous,mode='smart-tracking'}={}){
 if(scope?.schema!=='dc-athlete-scope-v1')throw Error('Invalid tracking scope');
 const samples=[],events=[],reasons={};let signature=null,lastTime=-1,last=null,lastAccepted=null,pending=null,stopped=false,stopReason=null,initialAt=null,recovered=0,crowd=0,maxDetectedPeople=0,detectorFrames=0;
 function stop(reason,t){stopped=true;stopReason=reason;events.push({t,reason});return false;}
 function push(sample){samples.push(sample);reasons[sample.scopeReason]=(reasons[sample.scopeReason]??0)+1;}
 function missing(o,r,reason){push(atMissing(o.t,reason,r.sample.detectedPeople,r.sample.fullPersonCount));}
 function observe(o){
  if(stopped)return false;
  const t=o.t;if(!Number.isFinite(t)||t<scope.at-.008||t<=lastTime)throw Error('Nonmonotonic tracking time');
  if(lastTime>=0&&t-lastTime>.25+1e-9)return stop('time-discontinuity',t);
  if(signature&&compareSceneSignatures(signature,o.signature).cut)return stop('possible-scene-cut',t);
  signature=o.signature;lastTime=t;
  const r=selectObservation(o,scope);detectorFrames++;crowd+=Number(r.sample.detectedPeople>1);maxDetectedPeople=Math.max(maxDetectedPeople,r.sample.detectedPeople);
  const initial=last===null,elapsed=initial?t-scope.at:t-lastAccepted;
  if((initial&&elapsed>1+1e-9)||(!initial&&elapsed>.8+1e-9))return stop('scope-reselection-required',t);
  if(!r.torso){
   pending=null;push(r.sample);
   // An observed unresolved rival in the target core or contradictory actual
   // pose must not be crossed with automated re-identification.
   if(!initial&&atAmbiguity(r.sample.scopeReason))return stop('scope-reselection-required',t);
   return true;
  }
  if(!initial&&!continuity(last,r,scope,elapsed>.25,atContinuous)){missing(o,r,'target-discontinuity');return stop('scope-reselection-required',t);}
  const needsConfirmation=initial?t>scope.at+.008:elapsed>.25;
  if(needsConfirmation){
   if(!pending||t-pending.t>.25||!continuity(pending.r,r,scope,true,atContinuous)){pending={t,r};missing(o,r,initial?'acquisition-confirming':'recovery-confirming');return true;}
   if(!initial){recovered++;events.push({t,reason:'confirmed-recovery'});}
  }
  pending=null;push(r.sample);last=r;lastAccepted=t;if(initialAt===null)initialAt=t;return true;
 }
 function result(){
  const accepted=samples.filter(s=>s.scopeAccepted).length;
  return {samples:samples.slice(),report:{schema:'dc-athlete-scope-review-v1',scope,mode,detectorSha256:PERSON_DETECTOR_SHA,accepted,observations:samples.length,withheld:samples.length-accepted,start:scope.at,end:samples.at(-1)?.t??scope.at,eligibleEnd:lastAccepted,acquiredAt:initialAt,recovered,detectorFrames,detectorCrowdFrames:crowd,maxDetectedPeople,detectorReasons:{...reasons},stopped,stopReason,events:events.slice(),identityVerified:false,allPeopleDetected:false,officialJudgment:null}};
 }
 return {observe,result};
}
