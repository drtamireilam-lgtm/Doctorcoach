// Temporal movement comparison only: local, same-video pose does not prove a bar/hand contact or identity.
import {poseMotionRuns} from './motion.mjs';
import {usableLandmark} from './pose.mjs';
const aprRound=n=>Math.round(n*1000)/1000;
const aprEligible=f=>f?.tracked===true&&f.metricEligible===true&&[f.x,f.barY].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
const aprAffine=(f,mode)=>typeof f?.seedMethod==='string'&&f.seedMethod.endsWith(mode==='plate-memory'?'-plate-memory':'-affine');
function aprNearest(samples,at){let best=null;for(const [i,s] of samples.entries()){const d=Math.abs(s.t-at);if(d>.12+1e-9)continue;if(!best||d<best.offset-1e-8)best={i,s,offset:d};else if(Math.abs(d-best.offset)<=1e-8)best.tied=true;}return best&&!best.tied?best:null;}
/** Compare observed endpoint displacement across an affine reacquisition with continuous single-person wrist evidence.
 * Never fills the bar gap or feeds pose results back into tracking eligibility. */
export function reviewAffineRecoveryPose(frames,poseSamples,{source,poseSource,sameVideo,width,height,mode="affine"}={}){
 if(!Array.isArray(frames)||frames.length>18000||frames.some((f,i)=>!Number.isFinite(f?.t)||f.t<0||i&&f.t<=frames[i-1].t))return null;
 const validSource=source==='local-video'&&poseSource==='local-model'&&sameVideo===true&&Number.isFinite(width)&&Number.isFinite(height)&&width>=16&&height>=16&&Array.isArray(poseSamples)&&poseSamples.length<=1800;
 let runs=null;if(validSource)try{runs=poseMotionRuns(poseSamples,{width,height}).runs;}catch{}
 const counts={recoveries:0,supported:0,opposed:0,conflicting:0,inconclusive:0,unavailable:0},rows=[];let last=null;
 for(const f of frames){
  if(f.manualCheckpoint===true||!aprAffine(f,mode)){last=null;if(aprEligible(f)&&aprAffine(f,mode))last=f;continue;}
  if(!aprEligible(f))continue;
  if(f.recovered===true){counts.recoveries++;const row={at:f.t,priorAt:last?.t??null,status:'unavailable',reason:'pose-or-bar-window-unavailable',sides:[]};
   if(last&&runs&&f.breakBefore===true&&f.t-last.t>=.12&&f.t-last.t<=1.2){
    const a=aprNearest(poseSamples,last.t),b=aprNearest(poseSamples,f.t);const run=a&&b&&b.i>a.i&&runs.find(r=>r.start<=a.s.t&&r.end>=b.s.t);const seq=run?poseSamples.slice(a.i,b.i+1):[];
    if(seq.length>=2&&seq.every(q=>q.status==='measured'&&q.personCount===1)){
     const bx=(f.x-last.x)*width/height,by=f.barY-last.barY,bmag=Math.hypot(bx,by);row.barDelta={x:aprRound(bx),y:aprRound(by)};row.poseTimes=[a.s.t,b.s.t];row.poseOffsets=[aprRound(a.s.t-last.t),aprRound(b.s.t-f.t)];
     for(const [side,idx] of [['left',15],['right',16]]){
      if(!seq.every(q=>usableLandmark(q.points?.[idx])))continue;const p=a.s.points[idx],q=b.s.points[idx],x=(q.x-p.x)*width/height,y=q.y-p.y,mag=Math.hypot(x,y);let status='inconclusive',cos=null,ratio=null;
      if(bmag>=.015&&mag>=.012){cos=(x*bx+y*by)/(mag*bmag);ratio=mag/bmag;if(cos>=.75&&ratio>=.45&&ratio<=2.2)status='supported';else if(cos<=-.3)status='opposed';}
      row.sides.push({side,status,wristDelta:{x:aprRound(x),y:aprRound(y)},directionCosine:cos===null?null:aprRound(cos),travelRatio:ratio===null?null:aprRound(ratio)});
     }
     if(row.sides.length){const statuses=row.sides.map(s=>s.status);row.status=statuses.includes('supported')&&statuses.includes('opposed')?'conflicting':statuses.every(s=>s==='supported')?'supported':statuses.every(s=>s==='opposed')?'opposed':'inconclusive';row.reason='observed-wrist-displacement-comparison';}
    }
   }
   counts[row.status]++;rows.push(row);
  }
  last=f;
 }
 return {schema:'dc-affine-recovery-pose-review-v1',counts,rows,sameVideoLocalPose:!!runs,identityVerified:false,contactVerified:false,officialJudgment:null,metricEligibilityChanged:false,automaticLoadAdjustment:false};
}
