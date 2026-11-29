// Hybrid experimental vision: detector agreement is not independently verified identity.
import {detectBarProposals,localBarContourEvidence} from './bar-detection.mjs';
import {recognitionFeatures,recognitionScore,recognizeRealBarProposals} from './bar-recognition.mjs';
import {BAR_REAL_MODEL} from './bar-real-model.mjs';
import {RecoveryHubTracker} from './tracker.mjs';
export function fuseBarProposals(geometry,learned,{limit=5,matchPx=8}={}){
 if(!Array.isArray(geometry)||!Array.isArray(learned)||!Number.isInteger(limit)||limit<1||limit>8||!Number.isFinite(matchPx)||matchPx<1||matchPx>12)throw Error('Invalid fusion inputs');
 const valid=p=>p&&[p.x,p.y,p.radius,p.ratio].every(Number.isFinite)&&p.radius>=6&&p.radius<=76&&p.ratio>=.35&&p.ratio<=1;
 const g=geometry.filter(valid),l=learned.filter(valid),used=new Set(),agreed=[],gOnly=[];
 for(const p of g){
  let j=-1,d=Infinity;for(let k=0;k<l.length;k++){const q=l[k],dist=Math.hypot(p.x-q.x,p.y-q.y);if(!used.has(k)&&dist<=matchPx&&dist<d){j=k;d=dist;}}
  const row={...p,method:'hybrid',evidence:j>=0?'both':'geometry-only',agreementDistancePx:j>=0?d:null,geometryRank:g.indexOf(p)+1,learnedRank:j>=0?j+1:null};
  if(j>=0){used.add(j);agreed.push(row);}else gOnly.push(row);
 }
 const lOnly=l.map((p,i)=>used.has(i)?null:{...p,method:'hybrid',evidence:'learned-only',geometryRank:null,learnedRank:i+1,agreementDistancePx:null}).filter(Boolean);
 agreed.sort((a,b)=>(a.geometryRank+a.learnedRank)-(b.geometryRank+b.learnedRank));
 // Agreed candidates first, then interleave single-method alternatives; geometry gets the first slot.
 const order=[...agreed];for(let i=0;i<Math.max(gOnly.length,lOnly.length);i++){if(gOnly[i])order.push(gOnly[i]);if(lOnly[i])order.push(lOnly[i]);}
 const out=[];for(const p of order){if(out.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<=6))continue;out.push({...p,id:out.length+1,confirmed:false});if(out.length>=limit)break;}return out;
}
export function detectHybridBarProposals(rgba,w,h,{limit=5}={}){
 return fuseBarProposals(detectBarProposals(rgba,w,h,{limit:5}),recognizeRealBarProposals(rgba,w,h,BAR_REAL_MODEL,{limit:5}),{limit});
}
/** Causal evidence barrier: no backfill, no metric eligibility during uncertain samples. */
export class HybridEvidenceGate{
 constructor(){this.good=0;this.weak=0;this.lastTime=null;this.lost=false;}
 next(point,time,{contour=false,learned=false}={}){
  if(this.lost)return {ok:false,reason:'hybrid-reseed-required',metricEligible:false};
  if(!Number.isFinite(time)||(this.lastTime!==null&&(time<=this.lastTime||time-this.lastTime>.20))){this.lost=true;return {ok:false,reason:'hybrid-frame-discontinuity',metricEligible:false};}
  this.lastTime=time;
  if(!point.ok){this.lost=true;return {...point,metricEligible:false};}
  if(point.missing){this.good=0;this.weak=0;return {...point,metricEligible:false};}
  if(point.breakBefore||point.recovered){this.good=0;this.weak=0;}
  const supported=point.metricEligible===true&&(contour||learned);
  if(supported){this.good++;this.weak=0;}else{this.good=0;this.weak++;}
  if(this.weak>5){this.lost=true;return {ok:false,reason:'hybrid-corroboration-lost',metricEligible:false};}
  return {...point,metricEligible:supported&&this.good>=3,hybridEvidence:contour&&learned?'both':contour?'geometry-only':learned?'learned-only':'none',underlyingEvidence:point.evidence,evidence:supported&&this.good>=3?'hybrid-temporal':'hybrid-provisional'};
 }
}
export class HybridHubTracker{
 constructor(rgba,w,h,proposal){
  if(!proposal||!Number.isFinite(proposal.radius)||proposal.radius<6||proposal.radius>76||!Number.isFinite(proposal.ratio)||proposal.ratio<.35||proposal.ratio>1)throw Error('Invalid hybrid seed');
  this.base=new RecoveryHubTracker(rgba,w,h,proposal.x,proposal.y);this.gate=new HybridEvidenceGate();this.w=w;this.h=h;this.radius=proposal.radius;this.ratio=proposal.ratio;
 }
 next(rgba,time){
  const p=this.base.next(rgba,time);
  if(!p.ok||p.missing||!p.metricEligible)return this.gate.next(p,time);
  const e=localBarContourEvidence(rgba,this.w,this.h,p.x,p.y,this.radius,this.ratio);
  const contour=!!e&&e.coverage>=.50&&e.coherence>=.28&&e.quadrants>=3;
  let learned=false;for(const scale of [.85,1,1.15]){
   const f=recognitionFeatures(rgba,this.w,this.h,p.x,p.y,this.radius*scale,this.ratio);
   if(f[0]>=.75&&f[5]>=.35&&recognitionScore(f,BAR_REAL_MODEL)>=BAR_REAL_MODEL.threshold){learned=true;break;}
  }
  return this.gate.next(p,time,{contour,learned});
 }
}

export function hybridEvidenceSummary(frames){
 const out={samples:0,both:0,geometryOnly:0,learnedOnly:0,unsupported:0,eligible:0,provisional:0,missing:0};
 for(const f of frames??[]){
  if(f?.seedMethod!=='hybrid-proposal-confirmed')continue;out.samples++;
  if(f.tracked!==true){out.missing++;continue;}
  if(f.hybridEvidence==='both')out.both++;else if(f.hybridEvidence==='geometry-only')out.geometryOnly++;else if(f.hybridEvidence==='learned-only')out.learnedOnly++;else out.unsupported++;
  if(f.metricEligible===true)out.eligible++;else out.provisional++;
 }return out;
}
