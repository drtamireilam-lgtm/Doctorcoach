import {assessPose,usableLandmark} from './pose.mjs';
import {mapSmartCropPose} from './smart-joint-recovery.mjs';

const asRound=n=>Math.round(n*1000)/1000;
const asTorsoIds=[11,12,23,24];
/** User-selected spatial region, not identity recognition. */
export function makeAthleteScope(a,b,{width,height,at}={}){
 if(!a||!b||![a.x,a.y,b.x,b.y,at].every(Number.isFinite)||[a.x,a.y,b.x,b.y].some(x=>x<0||x>1)||at<0||!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16)throw Error('Invalid scope');
 const x=Math.floor(Math.min(a.x,b.x)*width),y=Math.floor(Math.min(a.y,b.y)*height),r=Math.ceil(Math.max(a.x,b.x)*width),bottom=Math.ceil(Math.max(a.y,b.y)*height);
 if(r-x<Math.max(32,width*.12)||bottom-y<Math.max(32,height*.12))throw Error('Scope too small');
 return {schema:'dc-athlete-scope-v1',width,height,at,crop:{x,y,w:r-x,h:bottom-y}};
}
/** Reduced RGB image signature; no images or facial features exported. */
export function makeSceneSignature(bytes){
 if(!bytes||bytes.length!==32*18*4)throw Error('Invalid frame signature');
 const rgb=[],hist=Array(64).fill(0);
 for(let i=0;i<bytes.length;i+=4){const r=bytes[i],g=bytes[i+1],b=bytes[i+2];rgb.push(r,g,b);hist[(r>>6)*16+(g>>6)*4+(b>>6)]++;}
 return {rgb,hist};
}
export function compareSceneSignatures(a,b){
 if(!a||!b||a.rgb?.length!==32*18*3||b.rgb?.length!==32*18*3||a.hist?.length!==64||b.hist?.length!==64)throw Error('Invalid scene signatures');
 let sum=0,changed=0;
 for(let i=0;i<a.rgb.length;i+=3){const d=(Math.abs(a.rgb[i]-b.rgb[i])+Math.abs(a.rgb[i+1]-b.rgb[i+1])+Math.abs(a.rgb[i+2]-b.rgb[i+2]))/765;sum+=d;if(d>.20)changed++;}
 const mean=sum/576,changedFraction=changed/576,histDistance=a.hist.reduce((s,n,i)=>s+Math.abs(n-b.hist[i]),0)/1152;
 // Conservative global discontinuity heuristic, not a validated camera classifier.
 const cut=mean>.265||(mean>.145&&changedFraction>.25&&histDistance>.055);
 return {cut,meanColorDifference:asRound(mean),changedFraction:asRound(changedFraction),histogramDistance:asRound(histDistance)};
}
function asTorso(points,width,height){
 const p=asTorsoIds.map(i=>points?.[i]);
 // One complete shoulder/hip pair is required; use all present torso points.
 const sides=[[p[0],p[2]],[p[1],p[3]]].filter(pair=>pair.every(x=>usableLandmark(x)));
 if(!sides.length)return null;
 const all=sides.flat(),aspect=width/height;
 const x=all.reduce((s,q)=>s+q.x,0)/all.length,y=all.reduce((s,q)=>s+q.y,0)/all.length;
 const length=sides.reduce((s,[a,b])=>s+Math.hypot((a.x-b.x)*aspect,a.y-b.y),0)/sides.length;
 return length>=.025?{x,y,length,points:p}:null;
}
const asDistance=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
function asInside(t,scope,pad=0){
 const {width,height,crop:c}=scope;
 return t.x*width>=c.x+c.w*pad&&t.x*width<=c.x+c.w*(1-pad)&&t.y*height>=c.y+c.h*pad&&t.y*height<=c.y+c.h*(1-pad);
}
function asMatch(a,b,scope){
 if(!a||!b)return false;
 const aspect=scope.width/scope.height,common=[];
 for(let i=0;i<4;i++)if(usableLandmark(a.points[i])&&usableLandmark(b.points[i]))common.push(asDistance(a.points[i],b.points[i],aspect));
 return common.length>=2&&common.every(d=>d<=.065)&&asDistance(a,b,aspect)<=Math.max(.04,a.length*.4)&&b.length/a.length>=.6&&b.length/a.length<=1.67;
}
const asBarrier=(t,reason,count)=>({t,status:reason==='multiple-in-scope'?'ambiguous':'no-pose',personCount:reason==='multiple-in-scope'?2:0,points:[],angles:{},torsoLean:null,depthProxy:null,scopeAccepted:false,scopeReason:reason,fullPersonCount:count});
/** Same-frame full-image witness plus manually selected crop. Multiple people
 * can be detected outside the region, but a competitor inside is a barrier.
 * This deliberately does not claim that all people in the frame were detected. */
export function selectScopedPose(fullPoses,cropPoses,scope,t){
 const full=Array.isArray(fullPoses)?fullPoses:[],cropped=Array.isArray(cropPoses)?cropPoses:[],count=full.length;
 if(!scope||scope.schema!=='dc-athlete-scope-v1'||!Number.isFinite(t)||t<0)throw Error('Invalid scope observation');
 if(cropped.length!==1)return {sample:asBarrier(t,cropped.length>1?'multiple-in-scope':'crop-unavailable',count),torso:null};
 const mapped=mapSmartCropPose(cropped,scope.crop,scope.width,scope.height,t),target=asTorso(mapped.points,scope.width,scope.height);
 if(!target||!asInside(target,scope,.05)||mapped.status!=='measured')return {sample:asBarrier(t,'target-unavailable',count),torso:null};
 const witnesses=full.map(p=>asTorso(p,scope.width,scope.height));
 const inside=witnesses.filter(w=>w&&asInside(w,scope));
 if(inside.length>1)return {sample:asBarrier(t,'multiple-in-scope',count),torso:null};
 // Unresolved full-frame detections prevent a unique witness claim.
 if(witnesses.some(w=>!w))return {sample:asBarrier(t,'unresolved-full-frame',count),torso:null};
 const matches=inside.filter(w=>asMatch(w,target,scope));
 if(matches.length!==1)return {sample:asBarrier(t,'no-unique-witness',count),torso:null};
 return {sample:{...mapped,scopeAccepted:true,scopeReason:'matched-region',fullPersonCount:count},torso:target};
}
export function scopeTorsoDescriptor(points,width,height){return asTorso(points,width,height);}
export function scopeTorsoAgreement(a,b,scope){return asMatch(a,b,scope);}
export function scopeContainsPoint(point,scope,pad=0){return asInside(point,scope,pad);}
export function createAthleteScopeSession(scope,{selectObservation=null}={}){
 if(!scope||scope.schema!=='dc-athlete-scope-v1')throw Error('Invalid scope session');
 const samples=[],events=[];let previousSignature=null,lastTorso=null,lastSelection=null,lastAccepted=null,lastTime=-1,stopped=false,stopReason=null;
 function stop(reason,t){stopped=true;stopReason=reason;events.push({t,reason});}
 function observe(observation){
  const {t,signature,fullPoses,cropPoses}=observation;
  if(stopped)return false;
  if(!Number.isFinite(t)||t<scope.at-.008||t<=lastTime)throw Error('Nonmonotonic scope time');
  if(lastTime>=0&&t-lastTime>.25+1e-9){stop('time-discontinuity',t);return false;}
  lastTime=t;
  if(previousSignature&&compareSceneSignatures(previousSignature,signature).cut){stop('possible-scene-cut',t);return false;}
  previousSignature=signature;
  const r=selectObservation?selectObservation(observation,scope,lastSelection):selectScopedPose(fullPoses,cropPoses,scope,t);
  if(!r.torso){
   samples.push(r.sample);
   if(lastAccepted===null||t-lastAccepted>.4+1e-9)stop('scope-reselection-required',t);
   return !stopped;
  }
  if(lastTorso&&(t-lastAccepted>.4+1e-9||asDistance(lastTorso,r.torso,scope.width/scope.height)>Math.max(.045,lastTorso.length*.65)||r.torso.length/lastTorso.length<.55||r.torso.length/lastTorso.length>1.8)){
   samples.push(asBarrier(t,'target-discontinuity',r.sample.fullPersonCount));stop('scope-reselection-required',t);return false;
  }
  samples.push(r.sample);lastTorso=r.torso;lastSelection=r;lastAccepted=t;return true;
 }
 function result(){
  const accepted=samples.filter(s=>s.scopeAccepted).length;
  return {samples:samples.slice(),report:{schema:'dc-athlete-scope-review-v1',scope,accepted,observations:samples.length,withheld:samples.length-accepted,start:scope.at,end:samples.at(-1)?.t??scope.at,eligibleEnd:lastAccepted,
   stopped,stopReason,events:events.slice(),identityVerified:false,allPeopleDetected:false,officialJudgment:null}};
 }
 return {observe,result};
}

/** A scoped fusion may not use bar times outside the last eligible target
 * observation, or where the nearest observed target sample is withheld. */
export function scopeBarFrames(frames,samples,report){
 if(!report)return frames;
 if(!Number.isFinite(report.eligibleEnd))return [];
 return frames.filter(f=>f.t>=report.start&&f.t<=report.eligibleEnd).map(f=>{
  let nearest=null;for(const s of samples){if(!nearest||Math.abs(s.t-f.t)<Math.abs(nearest.t-f.t))nearest=s;if(s.t>f.t+.12)break;}
  return nearest?.scopeAccepted===true&&nearest.scopeCoverage!=='partial-lower-body'&&Math.abs(nearest.t-f.t)<=.12+1e-9?f:{...f,metricEligible:false,breakBefore:true};
 });
}
