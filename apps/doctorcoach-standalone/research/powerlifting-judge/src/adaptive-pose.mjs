import {analyzeContinuousPoseMotion,describePoseMotionObservation} from './pose-motion.mjs';
const apRound=n=>Math.round(n*1000)/1000;
const apAmbiguous=s=>s?.personCount>1||s?.status==='ambiguous';
const apCompatible=(a,b)=>a&&b&&b.torso/a.torso>=.55&&b.torso/a.torso<=1.8&&Math.hypot(a.x-b.x,a.y-b.y)<=Math.max(.045,a.torso*.65);
/** Plan only observed-time requests, never derived landmarks. Fix side from the
 * original scan before looking at retry results. Ambiguous samples are barriers. */
export function planAdaptivePoseScan(samples,lift,{width,height,maxRequests=240}={}){
 if(!Array.isArray(samples)||samples.length>300||!Number.isInteger(maxRequests)||maxRequests<0||maxRequests>300)throw Error('Invalid adaptive scan input');
 const dims={width,height},before=analyzeContinuousPoseMotion(samples,lift,dims),side=before.side;
 const plan={schema:'dc-adaptive-pose-plan-v1',lift,width,height,side,baselineCount:samples.length,requests:[],truncated:false};
 if(!side||samples.length<2)return plan;
 const obs=samples.map(s=>describePoseMotionObservation(s,lift,side,dims));
 const requests=[];
 for(const [i,s] of samples.entries()){
  if(!obs[i]&&!apAmbiguous(s))requests.push({kind:'retry',at:s.t,index:i});
 }
 // Insert actual video observations at midpoints of nearby failed intervals,
 // or fast angular transitions. We keep any failed midpoint as a barrier.
 for(let i=0;i<samples.length-1;i++){
  const a=samples[i],b=samples[i+1],dt=b.t-a.t;
  if(dt<.14||dt>.25+1e-9||apAmbiguous(a)||apAmbiguous(b))continue;
  const missing=!obs[i]||!obs[i+1];
  const fast=obs[i]&&obs[i+1]&&(Math.abs(obs[i+1].value-obs[i].value)>=30||Math.abs(obs[i+1].position-obs[i].position)>=.06);
  if(missing||fast)requests.push({kind:'midpoint',at:apRound((a.t+b.t)/2),index:i,reason:missing?'gap':'fast-motion'});
 }
 // Prioritize replacement attempts over supplemental samples, then chronological.
 plan.truncated=requests.length>maxRequests;
 plan.requests=requests.slice(0,maxRequests).sort((a,b)=>a.at-b.at).map((r,i)=>({...r,id:'adaptive-'+(i+1)}));
 return plan;
}
/** Accept only actual measured results from planned timestamps; no cross-frame
 * landmark fusion or guessing. Existing valid samples and ambiguity are immutable. */
export function applyAdaptivePoseScan(samples,plan,results){
 if(!plan||plan.schema!=='dc-adaptive-pose-plan-v1'||plan.baselineCount!==samples.length||!Array.isArray(results))throw Error('Invalid adaptive results');
 const dims={width:plan.width,height:plan.height},baseline=analyzeContinuousPoseMotion(samples,plan.lift,{...dims,fixedSide:plan.side});
 const obs=samples.map(s=>plan.side?describePoseMotionObservation(s,plan.lift,plan.side,dims):null);
 const byId=new Map();for(const r of results){if(!r||typeof r.id!=='string'||byId.has(r.id))throw Error('Invalid duplicate result');byId.set(r.id,r.sample);}
 const known=new Set(plan.requests.map(r=>r.id));for(const id of byId.keys())if(!known.has(id))throw Error('Unexpected adaptive result');
 const updated=samples.slice(),inserted=[],details=[];
 for(const request of plan.requests){
  const sample=byId.get(request.id),t=sample?.t;
  const record={id:request.id,kind:request.kind,at:request.at,status:'not-sampled'};
  if(!Number.isFinite(t)||Math.abs(t-request.at)>.008+1e-9){details.push(record);continue;}
  const i=request.index,original=samples[i];
  if(request.kind==='retry'&&(!original||original.t!==request.at||obs[i]||apAmbiguous(original))){record.status='preserved';details.push(record);continue;}
  const lo=request.kind==='retry'?i-1:i,hi=i+1;
  if((lo>=0&&t<=samples[lo].t)||(hi<samples.length&&t>=samples[hi].t)){record.status='timestamp-conflict';details.push(record);continue;}
  const candidate=describePoseMotionObservation(sample,plan.lift,plan.side,dims);
  // Use only original valid observations as anchors, not a chain of retries.
  const left=obs.slice(0,i+(request.kind==='midpoint'?1:0)).filter(o=>o&&t-o.t<=.4+1e-9&&o.t<t).at(-1);
  const right=obs.slice(i+1).find(o=>o&&o.t-t<=.4+1e-9&&o.t>t);
  const compatible=candidate&&(left||right)&&(!left||apCompatible(left,candidate))&&(!right||apCompatible(candidate,right));
  // Never overwrite a known multi-person frame; new ambiguity is retained.
  if(request.kind==='retry'){
   if(compatible){updated[i]={...sample,scanKind:'retry',validatedSide:plan.side,requestedAt:request.at};record.status='recovered';}
   else if(apAmbiguous(sample)){updated[i]={...sample,scanKind:'retry',validatedSide:plan.side,requestedAt:request.at};record.status='ambiguous';}
   else record.status='withheld';
  }else if(request.kind==='midpoint'){
   const accepted=compatible||!candidate?sample:{t,status:'low-confidence',personCount:1,points:[],angles:{},torsoLean:null,depthProxy:null};
   inserted.push({...accepted,scanKind:'midpoint',validatedSide:plan.side,requestedAt:request.at});
   record.status=compatible?'observed':apAmbiguous(sample)?'ambiguous':'withheld';
  }else throw Error('Unknown adaptive request');
  details.push(record);
 }
 const merged=[...updated,...inserted].sort((a,b)=>a.t-b.t);
 const after=analyzeContinuousPoseMotion(merged,plan.lift,{...dims,fixedSide:plan.side});
 const recovered=details.filter(r=>r.status==='recovered').length;
 return {samples:merged,report:{schema:'dc-adaptive-pose-review-v1',side:plan.side,lift:plan.lift,baselineCount:samples.length,planned:plan.requests.length,truncated:plan.truncated,attempted:details.filter(r=>r.status!=='not-sampled').length,recovered,
  inserted:inserted.length,insertedUsable:details.filter(r=>r.kind==='midpoint'&&r.status==='observed').length,
  beforeObserved:baseline.observed,afterObserved:after.observed,beforeRuns:baseline.runs,afterRuns:after.runs,beforeLongest:baseline.longestSeconds,afterLongest:after.longestSeconds,
  beforeCandidates:baseline.completeCandidates,afterCandidates:after.completeCandidates,details,identityVerified:false,officialJudgment:null}};
}
