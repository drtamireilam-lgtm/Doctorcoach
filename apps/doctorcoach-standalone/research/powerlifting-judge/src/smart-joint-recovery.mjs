import {assessPose,usableLandmark} from './pose.mjs';
import {analyzeContinuousPoseMotion,describePoseMotionObservation} from './pose-motion.mjs';

const sjAmbiguous=s=>s?.personCount>1||s?.status==='ambiguous';
const sjIndices={left:{squat:[11,23,25,27],deadlift:[11,23,25,27],bench:[11,23,13,15]},right:{squat:[12,24,26,28],deadlift:[12,24,26,28],bench:[12,24,14,16]}};
const sjDistance=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
const sjCompatible=(a,b)=>a&&b&&b.torso/a.torso>=.55&&b.torso/a.torso<=1.8&&Math.hypot(a.x-b.x,a.y-b.y)<=Math.max(.045,a.torso*.65);
function sjBounds(samples,width,height,pad){
 const points=samples.flatMap(s=>s?.points??[]).filter(p=>usableLandmark(p));
 if(points.length<8)return null;
 const xs=points.map(p=>p.x*width),ys=points.map(p=>p.y*height);
 const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys),bw=r-l,bh=b-t;
 if(bw<width*.08||bh<height*.12)return null;
 const x=Math.max(0,Math.floor(l-Math.max(bw*pad,width*.025))),y=Math.max(0,Math.floor(t-Math.max(bh*pad,height*.025)));
 const right=Math.min(width,Math.ceil(r+Math.max(bw*pad,width*.025))),bottom=Math.min(height,Math.ceil(b+Math.max(bh*pad,height*.025)));
 return {x,y,w:right-x,h:bottom-y};
}
/** Only already measured full-frame single-person observations can define an
 * ROI. Crops retain the measured body, not an imagined joint location. */
export function planSmartJointRecovery(samples,lift,{width,height,fixedSide=null,maxFrames=80}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||!Number.isInteger(maxFrames)||maxFrames<0||maxFrames>100||!Array.isArray(samples)||samples.length>600)throw Error('Invalid smart joint plan input');
 const before=analyzeContinuousPoseMotion(samples,lift,{width,height,fixedSide}),side=before.side,dims={width,height};
 const plan={schema:'dc-smart-joint-plan-v1',lift,width,height,side,baselineCount:samples.length,requests:[],truncated:false,excluded:0};
 if(!side)return plan;
 const obs=samples.map(s=>describePoseMotionObservation(s,lift,side,dims)),requests=[];
 for(const [i,s] of samples.entries()){
  if(obs[i])continue;
  if(s.personCount!==1||sjAmbiguous(s)){plan.excluded++;continue;}
  // Adjacent original full-frame anchors only, never crop-derived anchors.
  const left=obs.slice(0,i).map((o,j)=>({o,j})).filter(v=>v.o&&s.t-v.o.t<=.4+1e-9&&samples[v.j].scanKind!=='crop').at(-1);
  const right=obs.slice(i+1).map((o,j)=>({o,j:j+i+1})).find(v=>v.o&&v.o.t-s.t<=.4+1e-9&&samples[v.j].scanKind!=='crop');
  if(!left&&!right){plan.excluded++;continue;}
  const anchor=[s,...[left,right].filter(Boolean).map(v=>samples[v.j])];
  const wide=sjBounds(anchor,width,height,.28),tight=sjBounds(anchor,width,height,.12);
  if(!wide||!tight||[wide,tight].some(c=>c.w<32||c.h<32)||JSON.stringify(wide)===JSON.stringify(tight)){plan.excluded++;continue;}
  requests.push({id:'joint-'+(requests.length+1),at:s.t,index:i,anchors:[left?.j??null,right?.j??null],variants:[{id:'wide',crop:wide,maxSide:640},{id:'tight',crop:tight,maxSide:768}]});
 }
 plan.truncated=requests.length>maxFrames;plan.requests=requests.slice(0,maxFrames);return plan;
}
/** Transform actual crop detections back into original image coordinates
 * before computing any angles. Landmarks outside the measured crop are void. */
export function mapSmartCropPose(poses,crop,width,height,t){
 if(!crop||![crop.x,crop.y,crop.w,crop.h,width,height].every(Number.isInteger)||crop.x<0||crop.y<0||crop.w<16||crop.h<16||crop.x+crop.w>width||crop.y+crop.h>height)throw Error('Invalid crop geometry');
 const mapped=Array.isArray(poses)?poses.map(person=>Array.isArray(person)?person.map(p=>{
  if(!usableLandmark(p))return null;
  return {...p,x:(crop.x+p.x*crop.w)/width,y:(crop.y+p.y*crop.h)/height};
 }):person):[];
 return {t,...assessPose(mapped,width,height)};
}
/** Two independently inferred crop scales must agree on the fixed-side
 * geometry. Keep only one whole observed output, never assemble joints. */
export function applySmartJointRecovery(samples,plan,results){
 if(!plan||plan.schema!=='dc-smart-joint-plan-v1'||plan.baselineCount!==samples.length||!Array.isArray(results))throw Error('Invalid smart joint results');
 const dims={width:plan.width,height:plan.height},opts={...dims,fixedSide:plan.side},before=analyzeContinuousPoseMotion(samples,plan.lift,opts);
 const keys=new Set(plan.requests.flatMap(r=>r.variants.map(v=>r.id+':'+v.id))),byKey=new Map();
 for(const r of results){const key=r?.id+':'+r?.variant;if(!keys.has(key)||byKey.has(key))throw Error('Unexpected or duplicate crop result');byKey.set(key,r.sample);}
 const updated=samples.slice(),details=[],aspect=plan.width/plan.height;
 const obs=samples.map(s=>plan.side?describePoseMotionObservation(s,plan.lift,plan.side,dims):null);
 for(const req of plan.requests){
  const original=samples[req.index],a=byKey.get(req.id+':wide'),b=byKey.get(req.id+':tight'),record={id:req.id,at:req.at,status:'not-sampled',attempts:Number(!!a)+Number(!!b)};
  if(!a||!b){details.push(record);continue;}
  if(!original||original.t!==req.at||obs[req.index]||original.personCount!==1||sjAmbiguous(original)){record.status='preserved';details.push(record);continue;}
  if(![a.t,b.t].every(t=>Number.isFinite(t)&&Math.abs(t-req.at)<=.008+1e-9)||Math.abs(a.t-b.t)>.001+1e-9||(req.index>0&&a.t<=samples[req.index-1].t)||(req.index+1<samples.length&&a.t>=samples[req.index+1].t)){record.status='timestamp-conflict';details.push(record);continue;}
  if(sjAmbiguous(a)||sjAmbiguous(b)){record.status='ambiguous';details.push(record);continue;}
  const da=describePoseMotionObservation(a,plan.lift,plan.side,dims),db=describePoseMotionObservation(b,plan.lift,plan.side,dims);
  if(!da||!db){record.status='unavailable';details.push(record);continue;}
  const indices=sjIndices[plan.side][plan.lift];
  // Both whole measurements must agree on target joints and angle.
  if(Math.abs(da.value-db.value)>15||!indices.every(i=>usableLandmark(a.points?.[i])&&usableLandmark(b.points?.[i])&&sjDistance(a.points[i],b.points[i],aspect)<=.045)){
   record.status='scale-disagreement';details.push(record);continue;
  }
  const visible=indices.filter(i=>usableLandmark(original.points?.[i]));
  // Existing same-frame measurements remain a witness even if incomplete.
  if(visible.length<2||visible.some(i=>[a,b].some(s=>sjDistance(original.points[i],s.points[i],aspect)>.065))){
   record.status='original-disagreement';details.push(record);continue;
  }
  const anchors=req.anchors.filter(i=>i!==null).map(i=>obs[i]).filter(Boolean);
  if(!anchors.length||anchors.some(o=>!sjCompatible(o,da)||!sjCompatible(o,db))){
   record.status='anchor-disagreement';details.push(record);continue;
  }
  updated[req.index]={...a,scanKind:'crop',validatedSide:plan.side,requestedAt:req.at,cropEvidence:'two-scale-agreement'};
  record.status='recovered';details.push(record);
 }
 const after=analyzeContinuousPoseMotion(updated,plan.lift,opts);
 return {samples:updated,report:{schema:'dc-smart-joint-review-v1',lift:plan.lift,side:plan.side,planned:plan.requests.length,truncated:plan.truncated,excluded:plan.excluded,
  attempts:details.reduce((n,r)=>n+r.attempts,0),recovered:details.filter(r=>r.status==='recovered').length,
  beforeObserved:before.observed,afterObserved:after.observed,beforeCandidates:before.completeCandidates,afterCandidates:after.completeCandidates,
  beforeRuns:before.runs,afterRuns:after.runs,beforeLongest:before.longestSeconds,afterLongest:after.longestSeconds,
  details,identityVerified:false,officialJudgment:null}};
}
