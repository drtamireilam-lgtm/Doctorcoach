// Local grayscale appearance tracking of a manually selected visible wrist/hand
// feature. No color marker, anatomical identity, inferred point or auto restart.
import {grayscale} from './tracker.mjs';
import {makeSceneSignature,compareSceneSignatures} from './athlete-scope.mjs';
const bmDist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function bmSignature(g,w,h){const a=new Uint8Array(32*18*4);for(let y=0;y<18;y++)for(let x=0;x<32;x++){const v=g[Math.floor((y+.5)*h/18)*w+Math.floor((x+.5)*w/32)],i=(y*32+x)*4;a[i]=a[i+1]=a[i+2]=v;a[i+3]=255;}return makeSceneSignature(a);}
function bmPatch(g,w,h,x,y,r){
 if(x<r||y<r||x>=w-r||y>=h-r)return null;
 const values=[];let sum=0,sq=0;for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const v=g[(y+j)*w+x+i];values.push(v);sum+=v;sq+=v*v;}
 const n=values.length,mean=sum/n,norm=Math.sqrt(Math.max(0,sq-sum*sum/n));return norm/Math.sqrt(n)>=8?{r,values:values.map(v=>v-mean),norm}:null;
}
function bmScore(g,w,x,y,p){
 let i=0,s=0,sq=0,dot=0;for(let j=-p.r;j<=p.r;j++)for(let k=-p.r;k<=p.r;k++){const v=g[(y+j)*w+x+k];s+=v;sq+=v*v;dot+=v*p.values[i++];}
 const n=i,variance=sq-s*s/n;return variance>=64*n?dot/(p.norm*Math.sqrt(variance)):-1;
}
function bmPair(g,w,h,x,y,radii){const p=radii.map(r=>bmPatch(g,w,h,x,y,r));return p.every(Boolean)?p:null;}
function bmSearch(g,w,h,center,radius,refs,minScore=.76){
 const r=Math.max(...refs.map(p=>p.r)),hits=[];
 for(let y=Math.max(r,Math.floor(center.y-radius));y<=Math.min(h-r-1,Math.ceil(center.y+radius));y++)for(let x=Math.max(r,Math.floor(center.x-radius));x<=Math.min(w-r-1,Math.ceil(center.x+radius));x++){
  if(bmDist({x,y},center)>radius)continue;
  const scores=refs.map(p=>bmScore(g,w,x,y,p));if(scores.some(s=>s<minScore))continue;
  hits.push({x,y,score:scores.reduce((a,b)=>a+b,0)/scores.length,scores});
 }
 hits.sort((a,b)=>b.score-a.score);if(!hits.length)return {match:null,reason:'feature-unavailable'};
 const best=hits[0],rival=hits.find(p=>bmDist(p,best)>Math.max(3,r*.45));
 if(rival&&best.score-rival.score<.045)return {match:null,reason:'feature-ambiguous'};
 return {match:best};
}
export class BenchMarkerlessTracker{
 constructor(rgba,w,h,x,y){
  if(![w,h].every(Number.isInteger)||Math.min(w,h)<40||rgba?.length!==w*h*4||![x,y].every(Number.isFinite))throw Error('Invalid feature seed');
  this.w=w;this.h=h;this.scale=Math.max(w,h)/320;this.radii=[Math.max(4,Math.round(5*this.scale)),Math.max(7,Math.round(9*this.scale))];this.last={x:Math.round(x),y:Math.round(y)};this.gray=grayscale(rgba,w,h);
  this.anchor=bmPair(this.gray,w,h,this.last.x,this.last.y,this.radii);if(!this.anchor)throw Error('Select a distinctive visible edge or textured point');
  this.previous=this.anchor;this.history=[];this.signature=bmSignature(this.gray,w,h);this.lastTime=null;this.lost=false;
 }
 next(rgba,t){
  const fail=reason=>{this.lost=true;return {ok:false,metricEligible:false,reason};};
  if(this.lost)return fail('feature-reseed-required');
  if(rgba?.length!==this.w*this.h*4||!Number.isFinite(t)||t<0||this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.16))return fail('feature-time-discontinuity');
  const g=grayscale(rgba,this.w,this.h),sig=bmSignature(g,this.w,this.h);if(compareSceneSignatures(this.signature,sig).cut)return fail('feature-scene-discontinuity');
  const dt=this.lastTime===null?.1:t-this.lastTime,radius=Math.max(7,Math.ceil((5+dt*70)*this.scale));
  const forward=bmSearch(g,this.w,this.h,this.last,radius,this.previous);
  if(!forward.match)return fail(forward.reason);
  const p=forward.match,current=bmPair(g,this.w,this.h,p.x,p.y,this.radii);if(!current)return fail('feature-unavailable');
  const backward=bmSearch(this.gray,this.w,this.h,p,radius,current);
  if(!backward.match||bmDist(backward.match,this.last)>Math.max(2,this.scale))return fail('feature-forward-backward-conflict');
  // Short-term adaptation alone is insufficient: independently check an
  // older observed image, or a uniquely matching immutable seed.
  const anchorScores=this.anchor.map(a=>bmScore(g,this.w,p.x,p.y,a));
  // A longer temporal baseline independently checks incremental tracking.
  // Its actual prior image must match back to the same prior point.
  if(this.history.length){const old=this.history[0],dtOld=t-old.t,oldRadius=Math.ceil((6+dtOld*85)*this.scale);
   const historical=bmSearch(old.gray,this.w,this.h,p,oldRadius,current,.70);
   if(!historical.match||bmDist(historical.match,old.point)>Math.max(3,2*this.scale)){if(anchorScores.every(s=>s>=.80)){const anchored=bmSearch(g,this.w,this.h,this.last,radius,this.anchor,.80);if(!anchored.match||bmDist(anchored.match,p)>Math.max(2,this.scale))return fail('feature-history-conflict');}else return fail('feature-history-conflict');}
  }else if(anchorScores.some(s=>s<.61))return fail('feature-anchor-conflict');
  if(this.lastTime!==null){this.history.push({t:this.lastTime,gray:this.gray,point:this.last});if(this.history.length>2)this.history.shift();}
  this.last={x:p.x,y:p.y};this.lastTime=t;this.gray=g;this.previous=current;this.signature=sig;
  return {ok:true,metricEligible:true,x:p.x,y:p.y,score:p.score,anchorScore:Math.min(...anchorScores),evidence:'grayscale-appearance-feature'};
 }
}
