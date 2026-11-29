// Experimental appearance memory. Anchors are frozen from the uninterrupted
// trusted prefix; recovered samples do not train the memory or fill gaps.
import {AffineRecoveryHubTracker} from './affine-recovery.mjs';
import {grayscale} from './tracker.mjs';
import {makeSeededPlateReference,checkSeededPlateCandidates} from './bar-detection.mjs';
const pmDist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),pmClamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const pmBands=[[],[],[]];for(let y=-12;y<=12;y++)for(let x=-12;x<=12;x++){const r=Math.max(Math.abs(x),Math.abs(y));if(r<=4)pmBands[0].push([x,y]);else if(r<=8&&(x+y)%2===0)pmBands[1].push([x,y]);else if(r>8&&(x+y)%3===0)pmBands[2].push([x,y]);}
function pmChannel(gray,w,x,y,offsets){const a=offsets.map(([dx,dy])=>gray[(y+dy)*w+x+dx]),mean=a.reduce((n,v)=>n+v,0)/a.length,centred=a.map(v=>v-mean),norm=Math.sqrt(centred.reduce((n,v)=>n+v*v,0));return norm/Math.sqrt(a.length)>=8?{offsets,centred,norm}:null;}
function pmReference(gray,w,h,x,y){x=Math.round(x);y=Math.round(y);if(x<12||y<12||x>=w-12||y>=h-12)return null;const b=pmBands.map(o=>pmChannel(gray,w,x,y,o));return b.every(Boolean)?b:null;}
function pmScore(g,w,x,y,c){let sum=0,sq=0,dot=0,i=0;for(const [dx,dy] of c.offsets){const v=g[(y+dy)*w+x+dx];sum+=v;sq+=v*v;dot+=v*c.centred[i++];}const variance=sq-sum*sum/i;return variance>=64*i?dot/(c.norm*Math.sqrt(variance)):-1;}
/** Search a bounded motion corridor for matches to immutable prior observations. */
export function findMemoryCandidates(gray,w,h,anchors,{last,centres,radius,maxTravel}={}){
 if(!anchors?.length||!last||!centres?.length)return [];
 const x0=Math.max(12,Math.floor(Math.min(...centres.map(p=>p.x))-radius)),x1=Math.min(w-13,Math.ceil(Math.max(...centres.map(p=>p.x))+radius)),y0=Math.max(12,Math.floor(Math.min(...centres.map(p=>p.y))-radius)),y1=Math.min(h-13,Math.ceil(Math.max(...centres.map(p=>p.y))+radius));
 const hits=[];for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
  if(pmDist({x,y},last)>maxTravel||!centres.some(p=>pmDist({x,y},p)<=radius))continue;const matches=[];
  for(const a of anchors){const c=a.bands,s0=pmScore(gray,w,x,y,c[0]);if(s0<.81)continue;const s1=pmScore(gray,w,x,y,c[1]);if(s1<.77)continue;const s2=pmScore(gray,w,x,y,c[2]);if(s2<.65)continue;const score=(s0+s1+s2)/3;if(score>=.80)matches.push({id:a.id,score});}
  if(matches.length){matches.sort((a,b)=>b.score-a.score);hits.push({x,y,score:matches[0].score,anchorId:matches[0].id,support:matches.length});}
 }
 hits.sort((a,b)=>b.score-a.score);const out=[];for(const p of hits){if(out.some(q=>pmDist(p,q)<=4))continue;out.push(p);if(out.length>=24){out.saturated=hits.some(q=>!out.some(z=>pmDist(q,z)<=4)&&q.score>=out[0].score-.06);break;}}return out;
}
export class PlateMemoryHubTracker{
 constructor(rgba,w,h,x,y,{poseCheck=null}={}){this.w=w;this.h=h;this.scale=Math.max(w,h)/320;this.primary=new AffineRecoveryHubTracker(rgba,w,h,x,y);this.anchors=[];this.plate=makeSeededPlateReference(rgba,w,h,x,y);this.last=null;this.prev=null;this.lastTime=null;this.gap=null;this.pending=null;this.confirmations=0;this.frozen=false;this.ambiguous=false;this.lost=false;this.recoveries=0;this.poseCheck=typeof poseCheck==='function'?poseCheck:null;this.capture(rgba,{x,y,score:1},null);}
 capture(rgba,p,t){if(this.frozen||this.anchors.length>=9)return;const prior=this.anchors.at(-1);if(prior&&(!Number.isFinite(t)||prior.t!==null&&t-prior.t<.18||this.anchors.some(a=>pmDist(a,p)<9)))return;const bands=pmReference(grayscale(rgba,this.w,this.h),this.w,this.h,p.x,p.y);if(bands)this.anchors.push({id:this.anchors.length,x:p.x,y:p.y,t,bands});}
 fail(reason){this.lost=true;return {ok:false,reason,metricEligible:false};}
 good(p,t,recovered=false){this.prev=recovered||p.recovered||p.breakBefore?null:this.last;this.last={x:p.x,y:p.y,t};this.gap=null;this.pending=null;this.confirmations=0;return {...p,ok:true,metricEligible:true,recovered:recovered||p.recovered===true,breakBefore:recovered||p.breakBefore===true};}
 next(rgba,t){if(this.lost)return this.fail('plate-memory-reseed-required');if(!Number.isFinite(t)||t<0||this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.20))return this.fail('plate-memory-frame-discontinuity');this.lastTime=t;if(rgba?.length!==this.w*this.h*4)return this.fail('dimensions-changed');
  let original=null;if(this.gap===null){const p=this.primary.next(rgba,t);original=p;if(p.metricEligible){if(p.recovered||p.breakBefore)this.frozen=true;if(!this.frozen&&p.transform&&p.score>=.87)this.capture(rgba,p,t);return this.good(p,t);}
   this.frozen=true;if(!this.last||!this.plate||this.anchors.length<2||this.recoveries>=3)return p.ok?p:this.fail(p.reason);this.gap=t;this.pending=null;this.confirmations=0;this.ambiguous=String(p.reason).includes('ambigu')||p.reason==='affine-context-conflict'||p.reason==='affine-search-saturated';}else if(!this.primary.lost)original=this.primary.next(rgba,t);
  if(t-this.gap>1.5)return this.fail(this.ambiguous?'plate-memory-ambiguous-reseed':'plate-memory-timeout');if(this.ambiguous)return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-ambiguity-latched'};
  const s=this.scale,last=this.last,dt=t-last.t,vx=this.prev?pmClamp((last.x-this.prev.x)/(last.t-this.prev.t),-155*s,155*s):0,vy=this.prev?pmClamp((last.y-this.prev.y)/(last.t-this.prev.t),-210*s,210*s):0,projection={x:last.x+vx*Math.min(dt,.7),y:last.y+vy*Math.min(dt,.7)},mid={x:(last.x+projection.x)/2,y:(last.y+projection.y)/2};
  const maxTravel=Math.min(100*s,Math.max(18,12*s+dt*155*s)),radius=Math.min(50*s,Math.max(12,10*s+dt*85*s));const gray=grayscale(rgba,this.w,this.h),raw=findMemoryCandidates(gray,this.w,this.h,this.anchors,{last,centres:[last,mid,projection],radius,maxTravel});if(raw.saturated){this.ambiguous=true;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-search-saturated'};}const candidates=checkSeededPlateCandidates(rgba,this.w,this.h,raw,this.plate);const p=candidates[0];
  if(p&&candidates.some(q=>pmDist(q,p)>7&&q.combined>=p.combined-.10)){this.ambiguous=true;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-ambiguity-latched'};}
  if(original?.metricEligible){if(p&&pmDist(p,original)>7){this.ambiguous=true;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-affine-conflict'};}return this.good(original,t,true);}
  if(!p){this.pending=null;this.confirmations=0;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-no-match'};}
  const old=this.pending,step=old?t-old.t:0;this.confirmations=old&&step>0&&step<=.12&&pmDist(p,old)<=Math.max(3,step*220*s)?this.confirmations+1:1;this.pending={...p,t};if(this.confirmations<4)return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-confirming'};
  // Explicit opposing same-video pose evidence may withhold, never select a match.
  let pose=null;try{pose=this.poseCheck?.(last,{x:p.x,y:p.y,t})??null;}catch{}if(pose==='opposed'||pose==='conflicting'){this.ambiguous=true;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-pose-conflict'};}
  // Guard outside the narrow prediction corridor before opening a new segment.
  const guardRadius=Math.max(35,70*s),guardRaw=findMemoryCandidates(gray,this.w,this.h,this.anchors,{last:p,centres:[p],radius:guardRadius,maxTravel:guardRadius}),guard=checkSeededPlateCandidates(rgba,this.w,this.h,guardRaw,this.plate);if(guardRaw.saturated||!guard.length||pmDist(guard[0],p)>4||guard.some(q=>pmDist(q,p)>7&&q.combined>=p.combined-.10)){this.ambiguous=true;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-ambiguity-latched'};}
  try{this.primary=new AffineRecoveryHubTracker(rgba,this.w,this.h,p.x,p.y);}catch{this.pending=null;this.confirmations=0;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-unusable-seed'};}
  const first=this.primary.next(rgba,t);if(!first.metricEligible||pmDist(first,p)>3){this.pending=null;this.confirmations=0;return {ok:true,missing:true,metricEligible:false,reason:'plate-memory-unusable-seed'};}
  this.recoveries++;return this.good({...p,transform:null,evidence:'reacquired-plate-memory',poseAgreement:pose},t,true);
 }
}
