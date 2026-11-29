import {mapSmartCropPose} from './smart-joint-recovery.mjs';
import {scopeTorsoDescriptor,scopeTorsoAgreement,scopeContainsPoint,createAthleteScopeSession} from './athlete-scope.mjs';
export const PERSON_DETECTOR_SHA='0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb';
export const PERSON_DETECTOR_BYTES=4602795;
const alArea=b=>b.w*b.h;
const alIntersection=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
const alCenter=b=>({x:b.x+b.w/2,y:b.y+b.h/2});
const alInside=(p,b,pad=0)=>p.x>=b.x+b.w*pad&&p.x<=b.x+b.w*(1-pad)&&p.y>=b.y+b.h*pad&&p.y<=b.y+b.h*(1-pad);
const alIoU=(a,b)=>{const x=alIntersection(a,b);return x/(alArea(a)+alArea(b)-x);};
const alScopeBox=s=>({x:s.crop.x/s.width,y:s.crop.y/s.height,w:s.crop.w/s.width,h:s.crop.h/s.height});
function alNormalized(people){
 if(!Array.isArray(people)||people.length>15)throw Error('Invalid detector results');
 const boxes=[];
 for(const p of people){
  if(!p||![p.x,p.y,p.w,p.h,p.score].every(Number.isFinite)||p.w<=0||p.h<=0||p.score<0||p.score>1)throw Error('Invalid person box');
  if(p.score<.35)continue;
  const x=Math.max(0,p.x),y=Math.max(0,p.y),r=Math.min(1,p.x+p.w),b=Math.min(1,p.y+p.h);
  if(r<=x||b<=y)continue;
  boxes.push({x,y,w:r-x,h:b-y,score:p.score});
 }
 return boxes;
}
export function normalizedAthleteDetections(people){return alNormalized(people);}
function alCrop(box,scope,pad){
 const {width:w,height:h}=scope,x=Math.max(0,Math.floor((box.x-box.w*pad)*w)),y=Math.max(0,Math.floor((box.y-box.h*pad)*h));
 const r=Math.min(w,Math.ceil((box.x+box.w*(1+pad))*w)),b=Math.min(h,Math.ceil((box.y+box.h*(1+pad))*h));
 return {x,y,w:r-x,h:b-y};
}
export function athleteDetectionCrops(box,scope){
 const wide=alCrop(box,scope,.22),tight=alCrop(box,scope,.10);
 return [wide,tight].some(c=>c.w<32||c.h<32)||JSON.stringify(wide)===JSON.stringify(tight)?null:{wide,tight};
}
/** Independent person boxes are spatial evidence, not a biometric identity.
 * No score-ranked fallback if more than one overlapping candidate is present. */
export function selectAthleteDetection(people,scope){
 const boxes=alNormalized(people),roi=alScopeBox(scope),possible=boxes.filter(b=>b.score>=.45&&alArea(b)>=.012&&b.w>=.05&&b.h>=.05&&alInside(alCenter(b),roi)&&alIntersection(b,roi)/alArea(b)>=.65&&alIoU(b,roi)>=.18);
 const fail=status=>({status,peopleCount:boxes.length,box:null,crops:null});
 if(possible.length!==1)return fail(possible.length?'multiple-region-boxes':'no-region-box');
 const box=possible[0];
 // Nearby overlapping detections remain competitors even if their center lies outside the marked region.
 if(boxes.some(b=>b!==box&&((alInside(alCenter(b),roi)&&alIntersection(b,roi)/alArea(b)>=.2)||alIntersection(b,box)/alArea(box)>=.20||alIntersection(b,box)/alArea(b)>=.65)))return fail('competing-person-box');
 const crops=athleteDetectionCrops(box,scope);
 if(!crops)return fail('crop-unavailable');
 return {status:'unique-region-box',peopleCount:boxes.length,box,crops};
}
const alBarrier=(t,reason,count,fullCount)=>({t,status:['multiple-region-boxes','competing-person-box','multiple-crop-poses','conflicting-full-frame'].includes(reason)?'ambiguous':'no-pose',personCount:['multiple-region-boxes','competing-person-box','multiple-crop-poses','conflicting-full-frame'].includes(reason)?2:0,points:[],angles:{},torsoLean:null,depthProxy:null,scopeAccepted:false,scopeReason:reason,fullPersonCount:fullCount,detectedPeople:count});
/** A unique detector region plus two whole pose observations in actual
 * same-frame crops. Full-frame pose is a veto witness, not mandatory when
 * the separate detector and both crops support a unique spatial target. */
export function selectLockedPose(observation,scope,previous=null){
 return evaluateAthleteDetection(observation,scope,selectAthleteDetection(observation.people,scope),previous);
}
export function evaluateAthleteDetection(observation,scope,selection,previous=null){
 const {t,widePoses,tightPoses,fullPoses}=observation,full=Array.isArray(fullPoses)?fullPoses:[];
 const fail=status=>({sample:alBarrier(t,status,selection.peopleCount,full.length),torso:null,selection});
 if(!selection.box)return fail(selection.status);
 const box=selection.box;
 if(previous?.box){const prev=previous.box,a=alCenter(prev),b=alCenter(box),distance=Math.hypot((a.x-b.x)*scope.width/scope.height,a.y-b.y),ratio=alArea(box)/alArea(prev);
  if(ratio<.5||ratio>2||distance>.14||alIoU(prev,box)<.20)return fail('box-discontinuity');
 }
 if(!Array.isArray(widePoses)||!Array.isArray(tightPoses)||widePoses.length!==1||tightPoses.length!==1)return fail((widePoses?.length??0)>1||(tightPoses?.length??0)>1?'multiple-crop-poses':'crop-unavailable');
 const wide=mapSmartCropPose(widePoses,selection.crops.wide,scope.width,scope.height,t),tight=mapSmartCropPose(tightPoses,selection.crops.tight,scope.width,scope.height,t);
 const a=scopeTorsoDescriptor(wide.points,scope.width,scope.height),b=scopeTorsoDescriptor(tight.points,scope.width,scope.height);
 if(wide.status!=='measured'||tight.status!=='measured'||!a||!b||!scopeContainsPoint(a,scope,.03)||!scopeContainsPoint(b,scope,.03)||!alInside(a,box,.03)||!alInside(b,box,.03)||!scopeTorsoAgreement(a,b,scope))return fail('crop-disagreement');
 // A contradictory detected torso inside the target box vetoes the result.
 const inside=full.map(p=>scopeTorsoDescriptor(p,scope.width,scope.height)).filter(p=>p&&alInside(p,box));
 if(inside.length>1||inside.some(p=>!scopeTorsoAgreement(p,a,scope)))return fail('conflicting-full-frame');
 return {sample:{...wide,scopeAccepted:true,scopeReason:'detector-crop-agreement',fullPersonCount:full.length,detectedPeople:selection.peopleCount,detectorEvidence:'unique-region-two-crops',fullPoseWitness:inside.length===1},torso:a,box,selection};
}
export function createAthleteLockSession(scope){
 let detectorFrames=0,detectorCrowdFrames=0,maxDetectedPeople=0,detectorBoxSum=0;const detectorReasons={};
 const base=createAthleteScopeSession(scope,{selectObservation:(o,s,prev)=>{
  const r=selectLockedPose(o,s,prev);detectorReasons[r.sample.scopeReason]=(detectorReasons[r.sample.scopeReason]??0)+1;return r;
 }});
 function observe(o){
  if(base.result().report.stopped)return false;
  const count=alNormalized(o.people).length;detectorFrames++;detectorBoxSum+=count;detectorCrowdFrames+=Number(count>1);maxDetectedPeople=Math.max(maxDetectedPeople,count);
  return base.observe(o);
 }
 function result(){const r=base.result();return {samples:r.samples,report:{...r.report,mode:'detector-assisted',detectorSha256:PERSON_DETECTOR_SHA,detectorFrames,detectorCrowdFrames,detectorBoxSum,maxDetectedPeople,detectorReasons,identityVerified:false,allPeopleDetected:false}};}
 return {observe,result};
}
