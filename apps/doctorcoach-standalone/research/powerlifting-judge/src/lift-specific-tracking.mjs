// Lift-specific inference uses actual independent transformed crops, never
// constructs a missing joint, and distinguishes partial limb from whole pose.
import {assessPose,usableLandmark} from './pose.mjs';
import {scopeContainsPoint,scopeTorsoDescriptor,scopeTorsoAgreement} from './athlete-scope.mjs';
import {mapSmartCropPose} from './smart-joint-recovery.mjs';
import {normalizedAthleteDetections,selectAthleteDetection} from './athlete-lock.mjs';
import {planTrackedAthlete,selectTrackedAthlete,createAthleteTrackingSession} from './athlete-tracking.mjs';
const lsProfiles={squat:{id:'squat-leg',chains:[[23,25,27],[24,26,28]]},deadlift:{id:'deadlift-leg',chains:[[23,25,27],[24,26,28]]},bench:{id:'bench-horizontal-arm',chains:[[11,23,13,15],[12,24,14,16]]}};
const lsArea=b=>b.w*b.h;
const lsOverlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
const lsInside=(p,b,pad=0)=>p.x>=b.x-b.w*pad&&p.x<=b.x+b.w*(1+pad)&&p.y>=b.y-b.h*pad&&p.y<=b.y+b.h*(1+pad);
const lsDist=(a,b,s)=>Math.hypot((a.x-b.x)*s.width/s.height,a.y-b.y);
const lsCenter=points=>({x:points.reduce((n,p)=>n+p.x,0)/points.length,y:points.reduce((n,p)=>n+p.y,0)/points.length});
function lsExpand(c,s,px,py){
 const x=Math.max(0,Math.floor(c.x-c.w*px)),y=Math.max(0,Math.floor(c.y-c.h*py));
 const r=Math.min(s.width,Math.ceil(c.x+c.w*(1+px))),b=Math.min(s.height,Math.ceil(c.y+c.h*(1+py)));
 return {x,y,w:r-x,h:b-y};
}
export function planLiftFocus(o,scope,lift){
 if(!lsProfiles[lift])throw Error('Invalid lift');
 // Standard observations always win; only request the extra model passes
 // when the existing tracker has no eligible same-frame pose.
 if(selectTrackedAthlete(o,scope).torso)return [];
 const selection=planTrackedAthlete(o.people,o.fullPoses,scope),base=selection.crops?.wide??scope.crop;
 const a=lift==='bench'?scope.crop:lift==='deadlift'?lsExpand(scope.crop,scope,.22,.10):lsExpand(scope.crop,scope,.12,.12);
 let b=lsExpand(base,scope,lift==='bench'?.12:lift==='deadlift'?.38:.30,lift==='bench'?.12:lift==='deadlift'?.16:.08);
 if(JSON.stringify(a)===JSON.stringify(b))b=JSON.stringify(a)!==JSON.stringify(scope.crop)?scope.crop:lsExpand(scope.crop,scope,.18,.18);
 if(JSON.stringify(a)===JSON.stringify(b)||[a,b].some(c=>c.w<32||c.h<32))return [];
 return (lift==='bench'?[-90,90]:[0]).flatMap(rotation=>[
  {id:'region:'+rotation,crop:a,rotation,maxSide:768},{id:'box:'+rotation,crop:b,rotation,maxSide:768}]);
}
/** Undo clockwise/counterclockwise quarter turns in normalized crop space.
 * Coordinates outside the actual observed crop are discarded, not clamped. */
export function mapLiftFocusPose(poses,variant,scope,t){
 if(![-90,0,90].includes(variant?.rotation))throw Error('Invalid focus rotation');
 const normalized=Array.isArray(poses)?poses.map(p=>Array.isArray(p)?p.map(q=>{
  if(!usableLandmark(q))return null;
  const {x,y}=q;return {...q,x:variant.rotation===90?y:variant.rotation===-90?1-y:x,y:variant.rotation===90?1-x:variant.rotation===-90?x:y};
 }):p):[];
 return mapSmartCropPose(normalized,variant.crop,scope.width,scope.height,t);
}
function lsChain(sample,ids,lift,scope){
 if(!sample||sample.personCount!==1||ids.some(i=>!usableLandmark(sample.points?.[i])))return null;
 const points=ids.map(i=>sample.points[i]),side=ids[0]%2?'left':'right';
 const angle=sample.angles?.[side+(lift==='bench'?'Elbow':'Knee')];
 if(!Number.isFinite(angle))return null;
 if(lift==='bench'){
  const [shoulder,hip]=points;
  if(Math.abs((shoulder.x-hip.x)*scope.width/scope.height)<1.2*Math.abs(shoulder.y-hip.y)||lsDist(shoulder,hip,scope)<.035)return null;
 }else if(lsDist(points[0],points[1],scope)<.025||lsDist(points[1],points[2],scope)<.025)return null;
 return {ids,points,side,angle};
}
const lsAgreement=(a,b,scope)=>a&&b&&a.ids[0]===b.ids[0]&&Math.abs(a.angle-b.angle)<=20&&a.points.every((p,i)=>lsDist(p,b.points[i],scope)<=.05);
function lsAssociate(people,chain,scope,{fullWitness=false}={}){
 const boxes=normalizedAthleteDetections(people),roi={x:scope.crop.x/scope.width,y:scope.crop.y/scope.height,w:scope.crop.w/scope.width,h:scope.crop.h/scope.height};
 const core=chain.points.slice(0,2),center=lsCenter(core);
 if(!scopeContainsPoint(center,scope,.025))return null;
 const candidates=boxes.filter(b=>b.score>=.45&&lsArea(b)>=.012&&lsOverlap(b,roi)/lsArea(b)>=.65&&core.every(p=>lsInside(p,b,.04))&&chain.points.every(p=>lsInside(p,b,.12)));
 if(candidates.length!==1)return null;
 const target=candidates[0];
 if(boxes.some(b=>b!==target&&(lsInside(center,b,.06)||chain.points.filter(p=>lsInside(p,b,.04)).length>=2)))return null;
 // When the independent full-frame witness is absent, require the strict
 // unique-person detector region rather than relaxing competing boxes.
 if(!fullWitness){const standard=selectAthleteDetection(people,scope);if(!standard.box||lsOverlap(standard.box,target)/lsArea(target)<.99)return null;}
 return target;
}
function lsFail(base,reason){return {...base,sample:{...base.sample,scopeReason:reason,status:reason==='lift-focus-ambiguous'?'ambiguous':base.sample.status}};}
function lsMasked(sample,chains,scope,t){
 const points=Array.from({length:33},(_,i)=>chains.some(chain=>chain.ids.includes(i))?sample.points[i]:null);
 return {t,...assessPose([points],scope.width,scope.height)};
}
function lsAnchor(chain,scope){
 const p=chain.points,center=lsCenter(p.slice(0,2));return {...center,length:lsDist(p[0],p[1],scope)+lsDist(p[1],p[2],scope),points:p};
}
export function selectLiftAwareAthlete(o,scope,lift){
 const base=selectTrackedAthlete(o,scope);
 if(base.torso)return base;
 const plans=planLiftFocus(o,scope,lift),observed=o.liftFocus??[];
 if(!plans.length||!Array.isArray(observed)||observed.length!==plans.length||observed.some((r,i)=>r.id!==plans[i].id||!Array.isArray(r.poses)))return base;
 const mapped=observed.map((r,i)=>({plan:plans[i],sample:mapLiftFocusPose(r.poses,plans[i],scope,o.t)}));
 const full=Array.isArray(o.fullPoses)?o.fullPoses:[],profile=lsProfiles[lift],candidates=[];
 // A rival actually measured in a crop/full frame cannot be bypassed.
 if(full.length>1||mapped.some(p=>p.sample.personCount>1)||o.cropPoses?.length>1||o.widePoses?.length>1||o.tightPoses?.length>1)return lsFail(base,'lift-focus-ambiguous');
 const fullSample={t:o.t,...assessPose(full,scope.width,scope.height)};
 const standardPlan=planTrackedAthlete(o.people,o.fullPoses,scope);
 const viewKey=c=>[c.x,c.y,c.w,c.h].join(':');
 const originalCrops=[{sample:mapSmartCropPose(o.cropPoses,scope.crop,scope.width,scope.height,o.t),key:viewKey(scope.crop)}];
 if(standardPlan.crops)for(const k of ['wide','tight'])originalCrops.push({sample:mapSmartCropPose(o[k+'Poses'],standardPlan.crops[k],scope.width,scope.height,o.t),key:viewKey(standardPlan.crops[k])});
 for(const ids of profile.chains){
  const fullChain=lsChain(fullSample,ids,lift,scope);
  if(lift==='bench'){
   for(const rotation of [-90,90]){
    const same=mapped.filter(p=>p.plan.rotation===rotation),a=lsChain(same[0]?.sample,ids,lift,scope),b=lsChain(same[1]?.sample,ids,lift,scope);
    if(!lsAgreement(a,b,scope)||fullChain&&!lsAgreement(a,fullChain,scope))continue;
    const box=lsAssociate(o.people,a,scope,{fullWitness:!!fullChain});
    if(!box)continue;
    // Actual full-frame torso contradictory inside this box vetoes even if
    // a complete arm chain was not available there.
    const torso=scopeTorsoDescriptor(same[0].sample.points,scope.width,scope.height),f=scopeTorsoDescriptor(fullSample.points,scope.width,scope.height);
    if(!torso||f&&lsInside(f,box)&&!scopeTorsoAgreement(torso,f,scope))continue;
    const rivals=[...originalCrops.map(p=>p.sample),...mapped.filter(p=>p.plan.rotation!==rotation).map(p=>p.sample)].map(p=>lsChain(p,ids,lift,scope)).filter(Boolean);
    if(rivals.some(r=>r.points.slice(0,2).every(p=>lsInside(p,box,.04))&&!lsAgreement(a,r,scope)))continue;
    candidates.push({sample:same[0].sample,chain:a,box,rotation,torso});
   }
  }else{
   const witnesses=[{sample:fullSample,key:viewKey({x:0,y:0,w:scope.width,h:scope.height})},...mapped.map(p=>({sample:p.sample,key:viewKey(p.plan.crop)})),...originalCrops].map(v=>({...v,chain:lsChain(v.sample,ids,lift,scope)})).filter(r=>r.chain);
   // Two actual views: one new focus inference or the measured region,
   // and full frame or another distinct crop. The original whole-frame
   // chain is preferred, and contradictory observed chains veto that side.
   if(new Set(witnesses.map(r=>r.key)).size<2||!fullChain&&!mapped.some(p=>lsChain(p.sample,ids,lift,scope)))continue;
   const source=witnesses[0],a=source.chain;
   if(!witnesses.every(r=>lsAgreement(a,r.chain,scope)))continue;
   const box=lsAssociate(o.people,a,scope,{fullWitness:!!fullChain});
   if(box)candidates.push({sample:source.sample,chain:a,box,rotation:0,torso:lsAnchor(a,scope)});
  }
 }
 if(!candidates.length)return base;
 // Distinct competing candidate boxes or contradictory rotated chains on
 // the same side are not resolved by score. Never assemble across inputs.
 if(candidates.some(a=>candidates.some(b=>lsOverlap(a.box,b.box)/Math.min(lsArea(a.box),lsArea(b.box))<.9||a.chain.side===b.chain.side&&!lsAgreement(a.chain,b.chain,scope))))return lsFail(base,'lift-focus-ambiguous');
 // If both independently corroborated limbs come from the same original
 // inference, retain both; never union landmarks across different images.
 const groups=candidates.map(c=>({c,chains:candidates.filter(v=>v.sample===c.sample).map(v=>v.chain)}));
 const bestGroup=groups.sort((a,b)=>new Set(b.chains.map(c=>c.side)).size-new Set(a.chains.map(c=>c.side)).size||b.c.chain.points.reduce((n,p)=>n+p.visibility,0)-a.c.chain.points.reduce((n,p)=>n+p.visibility,0))[0];
 const best=bestGroup.c,chains=bestGroup.chains,coverage=lift==='bench'?'focused-upper-body':'partial-lower-body',sample=lsMasked(best.sample,chains,scope,o.t);
 const focusedSide=new Set(chains.map(c=>c.side)).size===2?'both':best.chain.side;
 return {sample:{...sample,scopeAccepted:true,scopeReason:coverage,scopeCoverage:coverage,liftProfile:profile.id,focusedSide,focusRotation:best.rotation,fullPersonCount:full.length,detectedPeople:normalizedAthleteDetections(o.people).length,trackingEvidence:'lift-specific-observed-chain'},torso:best.torso,box:best.box};
}
function lsContinuity(a,b,scope,gap,fallback,lift){
 if(a.sample.scopeCoverage!=='partial-lower-body'&&b.sample.scopeCoverage!=='partial-lower-body')return fallback(a,b,scope,gap);
 const ratio=lsArea(b.box)/lsArea(a.box),overlap=lsOverlap(a.box,b.box)/(lsArea(a.box)+lsArea(b.box)-lsOverlap(a.box,b.box));
 if(ratio<.45||ratio>2.2||overlap<(gap?.30:.15))return false;
 return lsProfiles[lift].chains.some(ids=>{
  const x=lsChain(a.sample,ids,lift,scope),y=lsChain(b.sample,ids,lift,scope);if(!x||!y)return false;
  const p=lsAnchor(x,scope),q=lsAnchor(y,scope),r=q.length/p.length;
  return lsDist(p,q,scope)<=Math.max(.035,p.length*(gap?.38:.65))&&r>=(gap?.67:.55)&&r<=(gap?1.5:1.8);
 });
}
export function createLiftAwareTrackingSession(scope,lift){
 if(!lsProfiles[lift])throw Error('Invalid lift');
 const session=createAthleteTrackingSession(scope,{mode:'lift-aware-tracking',selectObservation:(o,s)=>selectLiftAwareAthlete(o,s,lift),continuity:(a,b,s,g,f)=>lsContinuity(a,b,s,g,f,lift)});
 return {observe:session.observe,result:()=>{const r=session.result(),accepted=r.samples.filter(s=>s.scopeAccepted),partialLowerBody=accepted.filter(s=>s.scopeCoverage==='partial-lower-body').length,focusedUpperBody=accepted.filter(s=>s.scopeCoverage==='focused-upper-body').length;
  return {...r,report:{...r.report,liftProfile:lsProfiles[lift].id,partialLowerBody,focusedUpperBody,fullBodyAccepted:r.report.accepted-partialLowerBody-focusedUpperBody}};
 }};
}
