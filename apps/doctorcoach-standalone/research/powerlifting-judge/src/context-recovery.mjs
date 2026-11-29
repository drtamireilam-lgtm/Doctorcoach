// Experimental occlusion recovery. The original reference stays immutable;
// image similarity and motion bounds do not establish physical bar identity.
import {SmartHubTracker,grayscale} from './tracker.mjs';
const crClamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const crDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const crMedian=a=>{const s=a.slice().sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
// Disjoint bands provide independently inspectable centre and context evidence.
const crBands=[[],[],[]];
for(let y=-13;y<=13;y++)for(let x=-13;x<=13;x++){
 const r=Math.max(Math.abs(x),Math.abs(y));if(r<=4)crBands[0].push([x,y]);else if(r<=9&&(x+y)%2===0)crBands[1].push([x,y]);else if(r>9&&(x+y)%3===0)crBands[2].push([x,y]);
}
function crReference(gray,w,h,x,y){
 if(x<13||y<13||x>=w-13||y>=h-13)return null;
 const bands=crBands.map((offsets,i)=>{const values=offsets.map(([dx,dy])=>gray[(y+dy)*w+x+dx]),mean=values.reduce((a,b)=>a+b,0)/values.length,centred=values.map(v=>v-mean),norm=Math.sqrt(centred.reduce((a,b)=>a+b*b,0));return norm/Math.sqrt(values.length)>=10?{i,offsets,centred,norm}:null;}).filter(Boolean);
 return bands.some(b=>b.i===0)&&bands.some(b=>b.i===1)?bands:null;
}
function crBandScore(gray,w,x,y,b){let sum=0,sq=0,dot=0;for(let i=0;i<b.offsets.length;i++){const [dx,dy]=b.offsets[i],v=gray[(y+dy)*w+x+dx];sum+=v;sq+=v*v;dot+=v*b.centred[i];}const variance=sq-sum*sum/b.offsets.length;return variance>=100*b.offsets.length?dot/(b.norm*Math.sqrt(variance)):-1;}
function crAt(gray,w,h,x,y,bands){
 x=Math.round(x);y=Math.round(y);if(!bands||x<13||y<13||x>=w-13||y>=h-13)return null;
 const scores=bands.map(b=>({band:b.i,score:crBandScore(gray,w,x,y,b)}));
 if(scores.some(b=>b.score<(b.band===0?.84:b.band===1?.82:.72)))return null;
 return {x,y,score:scores.reduce((s,b)=>s+b.score,0)/scores.length,context:scores};
}
/** Uniform scan of the entire reachable region, not just the predicted point.
 * Candidate ordering uses frozen appearance; motion is a bound, never evidence of identity.
 * A second spatially distinct good match causes abstention even if closer to the prediction. */
export function findContextRecovery(gray,w,h,bands,{centres,last,radius,maxTravel}){
 if(!bands||!centres.length||!last||radius<1||maxTravel<1)return {match:null,reason:'context-unavailable'};
 const x0=Math.max(13,Math.floor(Math.min(...centres.map(p=>p.x))-radius)),x1=Math.min(w-14,Math.ceil(Math.max(...centres.map(p=>p.x))+radius));
 const y0=Math.max(13,Math.floor(Math.min(...centres.map(p=>p.y))-radius)),y1=Math.min(h-14,Math.ceil(Math.max(...centres.map(p=>p.y))+radius));
 const hits=[];const core=bands.find(b=>b.i===0);
 for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
  if(crDistance({x,y},last)>maxTravel||!centres.some(p=>crDistance({x,y},p)<=radius))continue;
  if(crBandScore(gray,w,x,y,core)<.84)continue;
  const p=crAt(gray,w,h,x,y,bands);if(p)hits.push(p);
 }
 hits.sort((a,b)=>b.score-a.score);const best=hits[0];if(!best||best.score<.88)return {match:null,reason:'no-context-match'};
 // Strong alternative peaks are not resolved by guessing which one moves as expected.
 const competing=hits.find(p=>crDistance(p,best)>5&&p.score>=.86&&best.score-p.score<.10);
 if(competing)return {match:null,reason:'ambiguous-context'};
 return {match:best,reason:'unique-context'};
}
export class ContextRecoveryHubTracker{
 constructor(rgba,w,h,x,y){
  this.base=new SmartHubTracker(rgba,w,h,x,y);this.w=w;this.h=h;this.scale=Math.max(w,h)/320;
  this.reference=crReference(grayscale(rgba,w,h),w,h,Math.round(x),Math.round(y));
  // No silently broadened search for seeds without a textured, visible neighbourhood.
  this.history=[];this.lastTime=null;this.gapStart=null;this.candidate=null;this.confirmations=0;this.lost=false;this.recoveries=0;this.ambiguitySeen=false;
 }
 fail(reason){this.lost=true;return {ok:false,reason,metricEligible:false};}
 commitGood(point,t){this.history.push({x:point.x,y:point.y,t});while(this.history.length>6)this.history.shift();}
 next(rgba,t){
  if(this.lost)return this.fail('reseed-required');
  if(!Number.isFinite(t)||t<0||(this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.20)))return this.fail('frame-discontinuity');this.lastTime=t;
  if(rgba.length!==this.w*this.h*4)return this.fail('dimensions-changed');
  const gray=grayscale(rgba,this.w,this.h);
  if(this.gapStart===null){
   const p=this.base.next(rgba),context=p.ok&&p.metricEligible?crAt(gray,this.w,this.h,p.x,p.y,this.reference):null;
   if(p.ok&&p.metricEligible&&(!this.reference||context)){this.commitGood(p,t);return {...p,evidence:context?'context-confirmed':p.evidence};}
   if(!this.reference||!this.history.length||this.recoveries>=4)return this.fail(p.reason??'context-unavailable');
   if(p.reason==='appearance-plate-disagree'||p.reason==='hub-jump')return this.fail(p.reason);
   this.gapStart=t;this.candidate=null;this.confirmations=0;this.ambiguitySeen=false;
  }
  if(t-this.gapStart>.95+1e-9)return this.fail(this.ambiguitySeen?'ambiguous-context-reseed-required':'context-recovery-timeout');
  // Once two indistinguishable hubs have competed in a gap, disappearance of one
  // outside the search window does not resolve which identity survived.
  if(this.ambiguitySeen)return {ok:true,missing:true,metricEligible:false,reason:'ambiguous-context-latched'};
  const last=this.history.at(-1),dt=t-last.t,s=this.scale,vel=[];
  for(let i=1;i<this.history.length;i++){const a=this.history[i-1],b=this.history[i],span=b.t-a.t;if(span>0&&span<=.15)vel.push({x:(b.x-a.x)/span,y:(b.y-a.y)/span});}
  const vx=vel.length?crClamp(crMedian(vel.map(v=>v.x)),-155*s,155*s):0,vy=vel.length?crClamp(crMedian(vel.map(v=>v.y)),-210*s,210*s):0;
  const maxTravel=Math.min(82*s,Math.max(15,12*s+dt*125*s)),reach=Math.min(42*s,Math.max(10,9*s+dt*75*s));
  // Last known location and forward projection cover slow/reversed and accelerating motion.
  const projection={x:last.x+vx*Math.min(dt,.65),y:last.y+vy*Math.min(dt,.65)};
  const mid={x:(last.x+projection.x)/2,y:(last.y+projection.y)/2};
  const result=findContextRecovery(gray,this.w,this.h,this.reference,{centres:[last,mid,projection],last,radius:reach,maxTravel});
  if(result.reason==='ambiguous-context')this.ambiguitySeen=true;
  let p=result.match;
  if(p&&this.base.red){const r=this.base.red,ex=p.x-r.dx,ey=p.y-r.dy,options=r.detector.components(rgba,ex,ey).filter(c=>Math.hypot(c.x-ex,c.y-ey)<=13&&c.area>=r.seedArea*.68&&c.area<=r.seedArea*1.45);if(options.length!==1||Math.hypot(options[0].x+r.dx-p.x,options[0].y+r.dy-p.y)>5)p=null;}
  if(!p){this.candidate=null;this.confirmations=0;return {ok:true,missing:true,metricEligible:false,reason:result.match?'context-plate-disagree':result.reason};}
  const previous=this.candidate,step=previous?t-previous.t:0;
  // A changing hypothesis resets the confirmation run; do not output the earlier frames.
  this.confirmations=previous&&step>0&&step<=.12&&crDistance(p,previous)<=Math.max(3,step*225*s)?this.confirmations+1:1;
  this.candidate={...p,t};
  if(this.confirmations<4)return {ok:true,missing:true,metricEligible:false,reason:'context-confirming'};
  this.base.x=p.x;this.base.y=p.y;this.base.lost=false;this.base.geometryRun=0;this.gapStart=null;this.candidate=null;this.recoveries++;this.history=[];this.commitGood(p,t);
  return {ok:true,x:p.x,y:p.y,score:p.score,metricEligible:true,recovered:true,breakBefore:true,evidence:'reacquired-immutable-context',context:p.context};
 }
}
