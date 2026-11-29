// Bounded grayscale feature recovery, frozen trusted observations only.
// A possible match is withheld until independently observed confirmation;
// missing frames are never reconstructed or joined for cycle evidence.
import {BenchMarkerlessTracker} from './bench-markerless.mjs';
import {grayscale} from './tracker.mjs';
import {makeSceneSignature,compareSceneSignatures} from './athlete-scope.mjs';
const baDist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function baSig(g,w,h){const a=new Uint8Array(32*18*4);for(let y=0;y<18;y++)for(let x=0;x<32;x++){const v=g[Math.floor((y+.5)*h/18)*w+Math.floor((x+.5)*w/32)],i=(y*32+x)*4;a[i]=a[i+1]=a[i+2]=v;a[i+3]=255;}return makeSceneSignature(a);}
function baPixel(g,w,h,x,y){if(x<0||y<0||x>=w-1||y>=h-1)return NaN;const i=Math.floor(y)*w+Math.floor(x),u=x-Math.floor(x),v=y-Math.floor(y);return (g[i]*(1-u)+g[i+1]*u)*(1-v)+(g[i+w]*(1-u)+g[i+w+1]*u)*v;}
function baPatch(g,w,h,p,r,angle=0,scale=1){
 const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180),values=[];let sum=0,sq=0;
 for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){const v=baPixel(g,w,h,p.x+(c*x+s*y)/scale,p.y+(-s*x+c*y)/scale);if(!Number.isFinite(v))return null;values.push(v);sum+=v;sq+=v*v;}
 const n=values.length,mean=sum/n,norm=Math.sqrt(Math.max(0,sq-sum*sum/n));return norm/Math.sqrt(n)>=8?{r,values:values.map(v=>v-mean),norm}:null;
}
function baScore(g,w,x,y,p){
 let i=0,s=0,sq=0,dot=0;for(let j=-p.r;j<=p.r;j++)for(let k=-p.r;k<=p.r;k++){const v=g[(y+j)*w+x+k];s+=v;sq+=v*v;dot+=v*p.values[i++];}
 const n=i,v=sq-s*s/n;return v>=64*n?dot/(p.norm*Math.sqrt(v)):-1;
}
function baBank(g,w,h,p,radii,t){
 const variants=[];for(const angle of [-20,0,20])for(const scale of [.9,1,1.1]){const patches=radii.map(r=>baPatch(g,w,h,p,r,angle,scale));if(patches.every(Boolean))variants.push({patches,angle,scale});}
 return variants.length?{t,x:p.x,y:p.y,variants}:null;
}
function baSearch(g,w,h,anchors,center,radius,last,maxTravel,radii){
 const r=Math.max(...radii),hits=[];
 for(let y=Math.max(r,Math.floor(center.y-radius));y<=Math.min(h-r-1,Math.ceil(center.y+radius));y++)for(let x=Math.max(r,Math.floor(center.x-radius));x<=Math.min(w-r-1,Math.ceil(center.x+radius));x++){
  const p={x,y};if(baDist(p,center)>radius||baDist(p,last)>maxTravel)continue;
  const matching=[];
  for(const a of anchors){let best=-1;for(const v of a.variants){const s=baScore(g,w,x,y,v.patches[0]);if(s<.78)continue;const b=baScore(g,w,x,y,v.patches[1]);if(b>=.78)best=Math.max(best,(s+b)/2);}if(best>=.82)matching.push(best);}
  if(matching.length<2)continue;matching.sort((a,b)=>b-a);hits.push({...p,score:(matching[0]+matching[1])/2,support:matching.length});
 }
 hits.sort((a,b)=>b.score-a.score);if(!hits.length)return {match:null};
 const best=hits[0],rival=hits.find(p=>baDist(p,best)>Math.max(4,r*.55));if(rival&&best.score-rival.score<.045)return {ambiguous:true,match:null};
 return {match:best};
}
export class BenchAdaptiveTracker{
 constructor(rgba,w,h,x,y){
  this.base=new BenchMarkerlessTracker(rgba,w,h,x,y);this.w=w;this.h=h;this.scale=Math.max(w,h)/320;
  this.radii=[Math.max(4,Math.round(5*this.scale)),Math.max(7,Math.round(9*this.scale))];this.last=null;this.previous=null;this.lastTime=null;this.gapAt=null;this.pending=null;this.frozen=false;this.lost=false;this.recoveries=0;this.anchors=[];this.signature=baSig(grayscale(rgba,w,h),w,h);
  const a=baBank(grayscale(rgba,w,h),w,h,this.base.last,this.radii,-1);if(a)this.anchors.push(a);
 }
 capture(g,p,t){
  if(this.frozen||this.anchors.length>=12||p.score<.88)return;
  const last=this.anchors.at(-1);if(last&&t-last.t<.13)return;
  if(this.anchors.some(a=>baDist(a,p)<3*this.scale))return;
  const a=baBank(g,this.w,this.h,p,this.radii,t);if(a)this.anchors.push(a);
 }
 accept(p,t,recovered=false){
  this.previous=recovered?null:this.last;this.last={x:p.x,y:p.y,t};this.gapAt=null;this.pending=null;
  return {...p,ok:true,metricEligible:true,recovered,breakBefore:recovered,evidence:recovered?'grayscale-adaptive-recovery':'grayscale-adaptive-direct'};
 }
 next(rgba,t){
  const fail=reason=>{this.lost=true;return {ok:false,metricEligible:false,reason};};
  const missing=reason=>({ok:true,missing:true,metricEligible:false,reason});
  if(this.lost)return fail('adaptive-reseed-required');
  if(rgba?.length!==this.w*this.h*4||!Number.isFinite(t)||t<0||this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.16))return fail('adaptive-time-discontinuity');
  this.lastTime=t;const g=grayscale(rgba,this.w,this.h),sig=baSig(g,this.w,this.h);if(compareSceneSignatures(this.signature,sig).cut)return fail('adaptive-scene-discontinuity');this.signature=sig;
  if(this.gapAt===null){
   const p=this.base.next(rgba,t);if(p.ok&&p.metricEligible){this.capture(g,p,t);return this.accept(p,t);}
   // A competing plausible feature is not an occlusion. Do not auto-reacquire
   // past ambiguity, a scene/time discontinuity or an untrusted first frame.
   if(!this.last||this.anchors.length<2||this.recoveries>=6||String(p.reason).includes('ambiguous')||String(p.reason).includes('discontinuity'))return fail(p.reason??'adaptive-unavailable');
   this.gapAt=t;this.frozen=true;this.pending=null;
  }
  const dt=t-this.last.t;if(dt>.65+1e-9)return fail('adaptive-recovery-timeout');
  const prev=this.previous,last=this.last,vx=prev?Math.max(-100*this.scale,Math.min(100*this.scale,(last.x-prev.x)/(last.t-prev.t))):0,vy=prev?Math.max(-130*this.scale,Math.min(130*this.scale,(last.y-prev.y)/(last.t-prev.t))):0;
  const center={x:last.x+vx*Math.min(dt,.25),y:last.y+vy*Math.min(dt,.25)},radius=Math.min(24*this.scale,(8+dt*60)*this.scale),maxTravel=Math.min(38*this.scale,(7+dt*85)*this.scale);
  const r=baSearch(g,this.w,this.h,this.anchors,center,radius,last,maxTravel,this.radii);
  if(r.ambiguous)return fail('adaptive-recovery-ambiguous');
  if(!r.match){this.pending=null;return missing('adaptive-searching');}
  const p=r.match,patches=this.radii.map(r=>baPatch(g,this.w,this.h,p,r));if(patches.some(q=>!q)){this.pending=null;return missing('adaptive-searching');}
  const old=this.pending,compatible=old&&t-old.t<=.08+1e-9&&baDist(old,p)<=Math.max(3,(t-old.t)*160*this.scale)&&old.patches.every(q=>baScore(g,this.w,p.x,p.y,q)>=.78);
  this.pending={...p,t,patches,count:compatible?old.count+1:1};
  if(this.pending.count<3)return missing('adaptive-confirming');
  try{this.base=new BenchMarkerlessTracker(rgba,this.w,this.h,p.x,p.y);const first=this.base.next(rgba,t);if(!first.ok||!first.metricEligible){this.pending=null;return missing('adaptive-confirming');}
   this.recoveries++;return this.accept({...p,score:first.score,anchorSupport:p.support},t,true);
  }catch{this.pending=null;return missing('adaptive-confirming');}
 }
}
