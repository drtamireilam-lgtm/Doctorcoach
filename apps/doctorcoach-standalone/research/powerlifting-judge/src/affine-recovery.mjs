// Frozen image reference with bounded rotation and scale hypotheses. Experimental:
// similarity is not semantic bar identity, and image transforms are not 3D pose.
import {grayscale} from './tracker.mjs';
import {ContextRecoveryHubTracker} from './context-recovery.mjs';
const arDist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),arClamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const arAngle=(a,b)=>Math.abs(((a-b+540)%360)-180);
const arOffsets=[[],[],[]];
for(let y=-12;y<=12;y++)for(let x=-12;x<=12;x++){const r=Math.hypot(x,y);if(r<=4)arOffsets[0].push([x,y]);else if(r<=9&&(x+y)%2===0)arOffsets[1].push([x,y]);else if(r>9&&r<=12&&(x+y)%2===0)arOffsets[2].push([x,y]);}
const arRings=[3,6,9,12].map(r=>Array.from({length:16},(_,i)=>[Math.round(r*Math.cos(i*Math.PI/8)),Math.round(r*Math.sin(i*Math.PI/8))]));
const arRingOffsets=arRings.flat();
// Low-pass before resampling so rotations of sharp image features do not alias.
function arSmooth(g,w,h){const tmp=new Float32Array(g.length),out=new Float32Array(g.length);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;tmp[i]=(g[y*w+Math.max(0,x-1)]+2*g[i]+g[y*w+Math.min(w-1,x+1)])/4;}for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;out[i]=(tmp[Math.max(0,y-1)*w+x]+2*tmp[i]+tmp[Math.min(h-1,y+1)*w+x])/4;}return out;}

function arBilinear(g,w,h,x,y){if(x<0||y<0||x>w-1||y>h-1)return NaN;const a=Math.floor(x),b=Math.floor(y),c=Math.min(w-1,a+1),d=Math.min(h-1,b+1),rx=x-a,ry=y-b;return (g[b*w+a]*(1-rx)+g[b*w+c]*rx)*(1-ry)+(g[d*w+a]*(1-rx)+g[d*w+c]*rx)*ry;}
function arSignature(values){const mean=values.reduce((s,v)=>s+v,0)/values.length,sd=Math.sqrt(values.reduce((s,v)=>s+(v-mean)**2,0)/values.length);if(!Number.isFinite(sd)||sd<9)return null;const out=[];for(let i=0;i<4;i++){const ring=values.slice(i*16,i*16+16),m=ring.reduce((a,b)=>a+b,0)/16,s=Math.sqrt(ring.reduce((a,b)=>a+(b-m)**2,0)/16);out.push((m-mean)/sd,s/sd);}return out;}
function arSignatureDistance(a,b){let d=0;for(let i=0;i<8;i++)d+=(a[i]-b[i])**2;return d;}
function arMakeChannel(values,offsets){const mean=values.reduce((s,v)=>s+v,0)/values.length,centred=values.map(v=>v-mean),norm=Math.sqrt(centred.reduce((s,v)=>s+v*v,0));if(!Number.isFinite(norm)||norm/Math.sqrt(values.length)<9)return null;return {offsets,centred,norm};}
/** A finite immutable template bank: in-plane rotation and moderate image scaling/squeeze. */
export function buildAffineReference(gray,w,h,x,y){
 if(!Number.isInteger(w)||!Number.isInteger(h)||gray?.length!==w*h||!Number.isFinite(x)||!Number.isFinite(y)||x<20||y<20||x>w-21||y>h-21)return null;
 gray=arSmooth(gray,w,h);const bank=[];for(const scale of [.85,1,1.15])for(const [ax,ay] of [[1,1],[.8,1],[1,.8]])for(let angle=-180;angle<180;angle+=15){
  const sx=scale*ax,sy=scale*ay,c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
  const sample=([dx,dy])=>{const u=dx/sx,v=dy/sy;return arBilinear(gray,w,h,x+c*u+s*v,y-s*u+c*v);};
  const channels=arOffsets.map(offsets=>arMakeChannel(offsets.map(sample),offsets)),signature=arSignature(arRingOffsets.map(sample));
  if(!signature||channels.some(v=>!v))continue;bank.push({angle,sx,sy,channels,signature});
 }
 return bank.length?bank:null;
}
function arScore(g,w,x,y,channel){let sum=0,sq=0,dot=0,i=0;for(const [dx,dy] of channel.offsets){const v=g[(y+dy)*w+x+dx];sum+=v;sq+=v*v;dot+=v*channel.centred[i++];}const n=i,variance=sq-sum*sum/n;return variance>=81*n?dot/(channel.norm*Math.sqrt(variance)):-1;}
function arBestAt(gray,w,x,y,signature,bank,prior){let best=null;for(const z of bank){if(arSignatureDistance(signature,z.signature)>2.8)continue;const a=arScore(gray,w,x,y,z.channels[0]);if(a<.77)continue;const b=arScore(gray,w,x,y,z.channels[1]);if(b<.78)continue;const c=arScore(gray,w,x,y,z.channels[2]);if(c<.73)continue;const score=(a+b+c)/3;if(!best||score>best.score+1e-8||Math.abs(score-best.score)<=1e-8&&prior&&arAngle(z.angle,prior.angle)<arAngle(best.transform.angle,prior.angle))best={x,y,score,transform:{angle:z.angle,sx:z.sx,sy:z.sy},channels:[a,b,c]};}return best;}
/** Bounded dense shortlist followed by fixed-reference transform correlation. No motion-only positions. */
export function findAffineMatch(gray,w,h,bank,{centres,last,radius,maxTravel,prior=null,wide=false}={}){
 if(!Array.isArray(bank)||!bank.length||!Array.isArray(centres)||!centres.length||!last)return {match:null,reason:'affine-unavailable'};
 const x0=Math.max(13,Math.floor(Math.min(...centres.map(p=>p.x))-radius)),x1=Math.min(w-14,Math.ceil(Math.max(...centres.map(p=>p.x))+radius));
 const y0=Math.max(13,Math.floor(Math.min(...centres.map(p=>p.y))-radius)),y1=Math.min(h-14,Math.ceil(Math.max(...centres.map(p=>p.y))+radius));
 const inside=(x,y)=>x>=x0&&x<=x1&&y>=y0&&y<=y1&&arDist({x,y},last)<=maxTravel&&centres.some(p=>arDist({x,y},p)<=radius);
 const signatures=new Map(),at=(x,y)=>{const key=y*w+x;if(signatures.has(key))return signatures.get(key);const value=arSignature(arRingOffsets.map(([dx,dy])=>gray[(y+dy)*w+x+dx]));signatures.set(key,value);return value;};
 const coarse=[];for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(inside(x,y)){const signature=at(x,y);if(!signature)continue;let score=Infinity;for(const z of bank)score=Math.min(score,arSignatureDistance(signature,z.signature));if(score<=2.8)coarse.push({x,y,score});}
 coarse.sort((a,b)=>a.score-b.score);const shortlist=[];for(const a of coarse){if(shortlist.some(b=>arDist(a,b)<=3))continue;shortlist.push(a);if(shortlist.length===40)break;}
 // A highly textured scene with dozens of equally plausible coarse locations is
 // not safe to disambiguate by an arbitrary shortlist cut-off.
 if(shortlist.length===40&&shortlist[39].score<shortlist[0].score+.035)return {match:null,reason:'affine-search-saturated'};
 const hits=[],seen=new Set();for(const a of shortlist)for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
  const x=a.x+dx,y=a.y+dy,key=y*w+x;if(seen.has(key)||!inside(x,y))continue;seen.add(key);const sig=at(x,y);if(!sig)continue;const p=arBestAt(gray,w,x,y,sig,bank,prior);if(p&&p.score>=.83)hits.push(p);
 }
 hits.sort((a,b)=>b.score-a.score);const best=hits[0];if(!best||best.score<.86)return {match:null,reason:'affine-no-match'};
 if(hits.some(p=>arDist(p,best)>5&&p.score>=.83&&best.score-p.score<.09))return {match:null,reason:'affine-ambiguous'};
 return {match:best,reason:'affine-unique'};
}
export class AffineRecoveryHubTracker{
 constructor(rgba,w,h,x,y){if(!Number.isInteger(w)||!Number.isInteger(h)||w<45||h<45||w>400||h>400||rgba?.length!==w*h*4)throw Error('Invalid affine frame');this.w=w;this.h=h;this.seed={x:Math.round(x),y:Math.round(y)};this.bank=buildAffineReference(grayscale(rgba,w,h),w,h,this.seed.x,this.seed.y);if(!this.bank)throw Error('Choose a textured hub away from the image edge');this.scale=Math.max(w,h)/320;this.context=null;try{this.context=new ContextRecoveryHubTracker(rgba,w,h,x,y);}catch{}this.contextContinuous=!!this.context;this.last=null;this.prev=null;this.lastTime=null;this.gap=null;this.pending=null;this.confirmations=0;this.recoveries=0;this.ambiguous=false;this.lost=false;}
 fail(reason){this.lost=true;return {ok:false,reason,metricEligible:false};}
 accept(p,t,recovered=false){this.prev=recovered?null:this.last;this.last={...p,t};this.gap=null;this.pending=null;this.confirmations=0;return {...p,ok:true,metricEligible:true,recovered,breakBefore:recovered,evidence:recovered?'reacquired-affine':p.transform?'affine-observed':'affine-context-continuity'};}
 next(rgba,t){
  if(this.lost)return this.fail('affine-reseed-required');if(!Number.isFinite(t)||t<0||(this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.20)))return this.fail('affine-frame-discontinuity');this.lastTime=t;if(rgba?.length!==this.w*this.h*4)return this.fail('dimensions-changed');
  const fallback=this.contextContinuous?this.context.next(rgba,t):null;if(!fallback?.metricEligible||fallback.recovered||fallback.breakBefore)this.contextContinuous=false;
  const gray=arSmooth(grayscale(rgba,this.w,this.h),this.w,this.h),last=this.last??this.seed,s=this.scale,dt=this.last?t-this.last.t:0;
  const vx=this.prev&&this.last&&this.last.t-this.prev.t<=.15?arClamp((this.last.x-this.prev.x)/(this.last.t-this.prev.t),-155*s,155*s):0,vy=this.prev&&this.last&&this.last.t-this.prev.t<=.15?arClamp((this.last.y-this.prev.y)/(this.last.t-this.prev.t),-210*s,210*s):0;
  const projection={x:last.x+vx*Math.min(dt,.65),y:last.y+vy*Math.min(dt,.65)},mid={x:(last.x+projection.x)/2,y:(last.y+projection.y)/2};
  if(this.gap===null){const radius=Math.max(3,Math.min(12*s,5*s+dt*200*s));const r=findAffineMatch(gray,this.w,this.h,this.bank,{centres:[last,projection],last,radius,maxTravel:Math.max(4,16*s),prior:last.transform});const p=r.match;
   const direct=p&&(!last.transform||arAngle(p.transform.angle,last.transform.angle)<=45)&&arDist(p,last)<=Math.max(4,16*s),continuous=this.contextContinuous&&fallback&&arDist(fallback,last)<=Math.max(4,16*s);
   const conflict=direct&&continuous&&arDist(p,fallback)>4;
   if(!conflict&&direct)return this.accept(p,t);
   // Only the never-interrupted original context tracker may carry an ordinary
   // visible frame when the transformed-template search is inconclusive. It
   // cannot reacquire, arbitrate competing identities after a gap, or invent an angle.
   if(!conflict&&continuous)return this.accept({x:fallback.x,y:fallback.y,score:fallback.score??null,transform:null},t);
   this.contextContinuous=false;if(!this.last||this.recoveries>=4)return this.fail(conflict?'affine-context-conflict':r.reason);this.gap=t;this.ambiguous=conflict||r.reason==='affine-ambiguous'||r.reason==='affine-search-saturated';this.pending=null;this.confirmations=0;
  }
  if(t-this.gap>.95)return this.fail(this.ambiguous?'affine-ambiguous-reseed':'affine-recovery-timeout');if(this.ambiguous)return {ok:true,missing:true,metricEligible:false,reason:'affine-ambiguity-latched'};
  const radius=Math.min(42*s,Math.max(10,9*s+dt*75*s)),maxTravel=Math.min(82*s,Math.max(15,12*s+dt*125*s));const r=findAffineMatch(gray,this.w,this.h,this.bank,{centres:[last,mid,projection],last,radius,maxTravel,prior:last.transform,wide:true});
  if(r.reason==='affine-ambiguous'||r.reason==='affine-search-saturated')this.ambiguous=true;const p=r.match;if(!p){this.confirmations=0;this.pending=null;return {ok:true,missing:true,metricEligible:false,reason:r.reason};}
  const old=this.pending,step=old?t-old.t:0;this.confirmations=old&&step>0&&step<=.12&&arDist(p,old)<=Math.max(3,step*225*s)&&arAngle(p.transform.angle,old.transform.angle)<=45?this.confirmations+1:1;this.pending={...p,t};if(this.confirmations<4)return {ok:true,missing:true,metricEligible:false,reason:'affine-confirming'};
  // Before re-entering the metric stream, check a surrounding guard region for
  // an indistinguishable hub just outside the motion corridor. Motion bounds
  // must not quietly hide a competing identity.
  const guardRadius=Math.max(28,48*s),guard=findAffineMatch(gray,this.w,this.h,this.bank,{centres:[p],last:p,radius:guardRadius,maxTravel:guardRadius,prior:p.transform,wide:true});
  if(!guard.match||arDist(guard.match,p)>2){this.ambiguous=true;this.pending=null;this.confirmations=0;return {ok:true,missing:true,metricEligible:false,reason:'affine-ambiguity-latched'};}
  this.recoveries++;return this.accept(p,t,true);
 }
}
