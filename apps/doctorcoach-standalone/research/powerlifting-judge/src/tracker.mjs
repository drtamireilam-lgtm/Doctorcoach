// A local grayscale template tracker, adapted from the prior bench prototype.
// It tracks only a user-selected visual feature, not a bar/pose detector.
export function grayscale(rgba,width,height){if(rgba.length!==width*height*4)throw Error('Invalid image');const result=new Uint8Array(width*height);for(let i=0;i<result.length;i++)result[i]=(rgba[4*i]*77+rgba[4*i+1]*150+rgba[4*i+2]*29)>>8;return result;}
export class PatchTracker{
 constructor(gray,w,h,x,y,{radius=5,search=10,minScore=.82,minMargin=.035}={}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<20||h<20||gray.length!==w*h)throw Error('Invalid image dimensions');
  this.w=w;this.h=h;this.r=radius;this.search=search;this.minScore=minScore;this.minMargin=minMargin;this.x=Math.round(x);this.y=Math.round(y);
  if(!this.fits(this.x,this.y))throw Error('Choose a point away from the image edge');
  const raw=this.values(gray,this.x,this.y),mean=raw.reduce((a,b)=>a+b,0)/raw.length;
  this.patch=raw.map(v=>v-mean);this.norm=Math.sqrt(this.patch.reduce((a,b)=>a+b*b,0));
  if(this.norm/Math.sqrt(raw.length)<12)throw Error('Choose a distinctive high-contrast point');
 }
 fits(x,y){return x>=this.r&&y>=this.r&&x<this.w-this.r&&y<this.h-this.r;}
 values(gray,x,y){const out=[];for(let j=-this.r;j<=this.r;j++)for(let i=-this.r;i<=this.r;i++)out.push(gray[(y+j)*this.w+x+i]);return out;}
 next(gray){
  if(gray.length!==this.w*this.h)return {ok:false,reason:'dimensions-changed'};
  let best=-Infinity,bx=this.x,by=this.y;const scores=[];
  for(let y=Math.max(this.r,this.y-this.search);y<=Math.min(this.h-this.r-1,this.y+this.search);y++)for(let x=Math.max(this.r,this.x-this.search);x<=Math.min(this.w-this.r-1,this.x+this.search);x++){
   let sum=0,sq=0,dot=0,k=0;
   for(let j=-this.r;j<=this.r;j++)for(let i=-this.r;i<=this.r;i++){const v=gray[(y+j)*this.w+x+i];sum+=v;sq+=v*v;dot+=v*this.patch[k++];}
   const score=dot/(this.norm*Math.sqrt(Math.max(1,sq-sum*sum/k)));scores.push({x,y,score});if(score>best){best=score;bx=x;by=y;}
  }
  const alternate=Math.max(-1,...scores.filter(p=>Math.hypot(p.x-bx,p.y-by)>3).map(p=>p.score));
  if(best<this.minScore||best-alternate<this.minMargin)return {ok:false,reason:'ambiguous-or-lost',score:best};
  this.x=bx;this.y=by;return {ok:true,x:bx,y:by,score:best};
 }
}
/** Technical bar-motion observation only. Never emits a judging command. */
export function barObservations(frames,{travel=.045,still=.003,hold=.30,maxGap=.20}={}){
 let baseline=null,extreme=null,active=false,window=[],last=null,seen=false;const events=[];
 for(const f of frames){
  if(!Number.isFinite(f.t)||f.t<0)continue;
  if(last!==null&&f.t===last)continue;
  if(f.breakBefore===true||f.manualCheckpoint===true||(last!==null&&(f.t<last||f.t-last>maxGap+1e-9))){baseline=null;active=false;window=[];seen=false;}
  last=f.t;
  if(f.tracked!==true||f.metricEligible===false||!Number.isFinite(f.barY)||f.barY<0||f.barY>1){baseline=null;active=false;window=[];seen=false;continue;}
  const y=f.barY;
  if(baseline===null){baseline=y;extreme=y;continue;}
  if(!active&&Math.abs(y-baseline)>=travel){active=true;extreme=y;window=[];seen=false;}
  if(!active)continue;
  if(Math.abs(y-baseline)>Math.abs(extreme-baseline)+still){extreme=y;window=[];seen=false;}
  if(Math.abs(y-extreme)>still*2){if(Math.abs(y-baseline)<travel/2){active=false;baseline=y;window=[];seen=false;}else window=[];continue;}
  window.push({t:f.t,y});while(window.length>1&&window[1].t<=f.t-hold)window.shift();
  if(!seen&&f.t-window[0].t+1e-9>=hold&&Math.max(...window.map(p=>p.y))-Math.min(...window.map(p=>p.y))<=still){events.push({kind:'bar-stillness',t:f.t,barY:y,reason:'visual feature only; posture and contact unverified'});seen=true;}
 }
 return events;
}

/** Optional red-plate tracker. This is a visual component, not verified bar identity.
 * A user must choose a visible red plate; uncertain/occluded components are rejected.
 */
export class RedPlateTracker{
 constructor(rgba,w,h,x,y,{radius=38,search=12,minArea=16}={}){
  if(rgba.length!==w*h*4||w<20||h<20)throw Error('Invalid image');
  this.w=w;this.h=h;this.radius=radius;this.search=search;this.minArea=minArea;
  const components=this.components(rgba,x,y).filter(c=>Math.hypot(c.x-x,c.y-y)<=radius*.72);
  const best=components.sort((a,b)=>(Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))||b.area-a.area)[0];
  if(!best)throw Error('No red plate component near selection');
  this.x=best.x;this.y=best.y;this.area=best.area;
 }
 components(rgba,x,y){
  const {w,h,radius}=this,left=Math.max(0,Math.floor(x-radius)),right=Math.min(w-1,Math.ceil(x+radius)),top=Math.max(0,Math.floor(y-radius)),bottom=Math.min(h-1,Math.ceil(y+radius)),rw=right-left+1,rh=bottom-top+1;
  const mask=new Uint8Array(rw*rh);
  for(let yy=0;yy<rh;yy++)for(let xx=0;xx<rw;xx++){const i=((yy+top)*w+xx+left)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];if(r>65&&r>g*1.23&&r>b*1.15&&r-g>=20&&r-b>=16)mask[yy*rw+xx]=1;}
  const result=[];
  for(let i=0;i<mask.length;i++)if(mask[i]){
   let n=0,sx=0,sy=0,touches=false;const queue=[i];mask[i]=0;
   for(let j=0;j<queue.length;j++){const p=queue[j],xx=p%rw,yy=Math.floor(p/rw);n++;sx+=xx+left;sy+=yy+top;if(xx===0||yy===0||xx===rw-1||yy===rh-1)touches=true;
    for(const q of [xx>0?p-1:-1,xx<rw-1?p+1:-1,yy>0?p-rw:-1,yy<rh-1?p+rw:-1])if(q>=0&&mask[q]){mask[q]=0;queue.push(q);}
   }
   if(n>=this.minArea&&!touches)result.push({area:n,x:sx/n,y:sy/n});
  }return result;
 }
 next(rgba){
  if(rgba.length!==this.w*this.h*4)return {ok:false,reason:'dimensions-changed'};
  const plausible=this.components(rgba,this.x,this.y).filter(c=>Math.hypot(c.x-this.x,c.y-this.y)<=this.search&&c.area>=this.area*.48&&c.area<=this.area*1.9);
  if(plausible.length!==1)return {ok:false,reason:'red-component-ambiguous-or-lost'};
  const c=plausible[0];this.x=c.x;this.y=c.y;
  return {ok:true,x:c.x,y:c.y,score:null};
 }
}

/** Rigid local multipoint consensus around a manually selected visual feature.
 * Still not semantic bar recognition. An independent review is required for metric use.
 */
export class ConsensusTracker{
 constructor(gray,w,h,x,y,{radius=5,search=8,offset=8}={}){
  this.w=w;this.h=h;this.x=x;this.y=y;this.points=[];
  for(const [dx,dy] of [[0,0],[-offset,0],[offset,0],[0,-offset],[0,offset],[-offset,-offset],[offset,-offset],[-offset,offset],[offset,offset]]){
   try{const tracker=new PatchTracker(gray,w,h,x+dx,y+dy,{radius,search,minScore:.80,minMargin:.025});this.points.push({tracker,dx:tracker.x-x,dy:tracker.y-y});}catch{}
  }
  if(this.points.length<3)throw Error('Insufficient texture near point');
 }
 next(gray){
  const candidates=[];
  for(const p of this.points){const pos=p.tracker.next(gray);if(pos.ok)candidates.push({x:pos.x-p.dx,y:pos.y-p.dy,score:pos.score,p});}
  if(candidates.length<3)return {ok:false,reason:'insufficient-consensus'};
  // Largest cluster of independent patch hypotheses; reject two equally plausible groups.
  const groups=candidates.map(a=>candidates.filter(b=>Math.hypot(a.x-b.x,a.y-b.y)<=3));
  groups.sort((a,b)=>b.length-a.length);const group=groups[0];
  if(group.length<3||group.length<candidates.length*.6||group.length<this.points.length*.4)return {ok:false,reason:'inconsistent-consensus'};
  const x=group.reduce((a,b)=>a+b.x,0)/group.length,y=group.reduce((a,b)=>a+b.y,0)/group.length;
  if(x<0||x>=this.w||y<0||y>=this.h||Math.hypot(x-this.x,y-this.y)>12)return {ok:false,reason:'consensus-jump'};
  // Bring rejected trackers back to predicted positions, retaining original templates.
  for(const p of this.points){p.tracker.x=Math.round(x+p.dx);p.tracker.y=Math.round(y+p.dy);}
  this.x=x;this.y=y;return {ok:true,x,y,score:group.reduce((a,b)=>a+b.score,0)/group.length,support:group.length};
 }
}

/**
 * Smart hub tracking: immutable appearance at several scales + optional plate geometry.
 * Preserves the manually chosen point, NOT the colour component centroid.
 * Full loss is latched; only a new explicitly seeded tracker can resume.
 * Geometry-only hypotheses are clearly provisional, not metric observations.
 */
export class SmartHubTracker{
 constructor(rgba,w,h,x,y){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<20||h<20||rgba.length!==w*h*4||!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>=w||y<0||y>=h)throw Error('Invalid hub seed');
  this.w=w;this.h=h;this.x=Math.round(x);this.y=Math.round(y);this.lost=false;this.geometryRun=0;this.patches=[];
  const gray=grayscale(rgba,w,h);
  for(const r of [4,6,9]){try{this.patches.push(new PatchTracker(gray,w,h,this.x,this.y,{radius:r,search:11,minScore:.77,minMargin:.025}));}catch{}}
  this.red=null;try{
   const red=new RedPlateTracker(rgba,w,h,this.x,this.y,{radius:38,search:12,minArea:25});
   if(Math.hypot(red.x-this.x,red.y-this.y)<=16)this.red={detector:red,dx:this.x-red.x,dy:this.y-red.y,seedArea:red.area,lastX:red.x,lastY:red.y};
  }catch{}
  if(!this.patches.length&&!this.red)throw Error('Choose a distinct feature or identifiable plate');
 }
 reject(reason){this.lost=true;return {ok:false,reason,metricEligible:false};}
 next(rgba){
  if(this.lost)return {ok:false,reason:'reseed-required',metricEligible:false};
  if(rgba.length!==this.w*this.h*4)return this.reject('dimensions-changed');
  const g=grayscale(rgba,this.w,this.h),hits=[];
  for(const p of this.patches){p.x=Math.round(this.x);p.y=Math.round(this.y);if(!p.fits(p.x,p.y))continue;const r=p.next(g);if(r.ok)hits.push(r);}
  const groups=hits.map(a=>hits.filter(b=>Math.hypot(a.x-b.x,a.y-b.y)<=3)).sort((a,b)=>b.length-a.length);
  const group=groups[0]??[];let appearance=null;
  if(group.length&&group.length>=hits.length*.66){const sum=group.reduce((a,b)=>a+b.score,0);appearance={x:group.reduce((a,b)=>a+b.x*b.score,0)/sum,y:group.reduce((a,b)=>a+b.y*b.score,0)/sum,score:sum/group.length,support:group.length};}
  let plate=null;
  if(this.red){
   const r=this.red,expectedX=this.x-r.dx,expectedY=this.y-r.dy;
   const options=r.detector.components(rgba,expectedX,expectedY).filter(c=>Math.hypot(c.x-expectedX,c.y-expectedY)<=13&&c.area>=r.seedArea*.68&&c.area<=r.seedArea*1.45);
   if(options.length===1){const c=options[0];plate={x:c.x+r.dx,y:c.y+r.dy,areaRatio:c.area/r.seedArea};}
  }
  if(appearance&&plate&&Math.hypot(appearance.x-plate.x,appearance.y-plate.y)>7){
   // Strong independent image cues disagree; the clicked identity is uncertain.
   return this.reject('appearance-plate-disagree');
  }
  let chosen=null,evidence='',metricEligible=false;
  if(appearance&&(appearance.support>=2||(plate&&appearance.score>=.80))){
   chosen=appearance;evidence=plate?'appearance-and-plate':'appearance-consensus';metricEligible=true;
  }else if(appearance&&appearance.score>=.90&&hits.length===1){
   chosen=appearance;evidence='single-appearance';metricEligible=false;
  }else if(plate){
   chosen=plate;evidence='plate-offset-only';metricEligible=false;
  }else return this.reject('hub-occluded-or-ambiguous');
  if(chosen.x<0||chosen.x>=this.w||chosen.y<0||chosen.y>=this.h||Math.hypot(chosen.x-this.x,chosen.y-this.y)>13)return this.reject('hub-jump');
  // Never continue an indefinitely ambiguous geometry-only trajectory.
  this.geometryRun=metricEligible?0:this.geometryRun+1;
  if(this.geometryRun>5)return this.reject('provisional-limit');
  this.x=chosen.x;this.y=chosen.y;
  return {ok:true,x:this.x,y:this.y,score:appearance?.score??null,support:appearance?.support??0,evidence,metricEligible};
 }
}

/** Aggregate local continuity evidence without turning it into accuracy or interpolating gaps. */
export function trackingSummary(frames){
 const result={samples:0,observed:0,provisional:0,missing:0,segments:0,firstTime:null,lastTime:null};let open=false,last=-Infinity;
 for(const f of frames){
  if(!f||!Number.isFinite(f.t)||f.t<0)continue;
  result.samples++;if(result.firstTime===null)result.firstTime=f.t;result.lastTime=f.t;
  if(f.breakBefore===true||f.manualCheckpoint===true||f.t-last>.12||f.t<=last)open=false;
  last=f.t;
  if(f.tracked!==true||!Number.isFinite(f.barY)){result.missing++;open=false;continue;}
  if(f.metricEligible===false){result.provisional++;open=false;continue;}
  result.observed++;if(!open){result.segments++;open=true;}
 }return result;
}

/** Bounded re-acquisition of the original selected feature. Never fills missing positions.
 * Recovery search is deliberately conservative: immutable multi-scale appearance,
 * a unique local peak, sustained agreement, bounded displacement and time.
 * Any recovered trajectory is a separate, unreviewed measurement segment.
 */
export class RecoveryHubTracker{
 constructor(rgba,w,h,x,y){
  this.base=new SmartHubTracker(rgba,w,h,x,y);this.w=w;this.h=h;
  this.lastTime=null;this.lastGood=null;this.previousGood=null;this.gapStart=null;
  this.confirmations=0;this.candidate=null;this.lost=false;this.recoveries=0;
 }
 fail(reason){this.lost=true;return {ok:false,reason,metricEligible:false};}
 next(rgba,time){
  if(this.lost)return this.fail('reseed-required');
  if(!Number.isFinite(time)||(this.lastTime!==null&&(time<=this.lastTime||time-this.lastTime>.20)))return this.fail('frame-discontinuity');
  this.lastTime=time;
  if(rgba.length!==this.w*this.h*4)return this.fail('dimensions-changed');
  if(this.gapStart===null){
   const p=this.base.next(rgba);
   if(p.ok){
    if(p.metricEligible){this.previousGood=this.lastGood;this.lastGood={x:p.x,y:p.y,t:time};}
    return p;
   }
   if(!this.lastGood||this.base.patches.length<2||this.recoveries>=4)return this.fail(p.reason);
   // A disagreement between strong cues is not an occlusion hypothesis.
   if(p.reason==='appearance-plate-disagree'||p.reason==='hub-jump')return this.fail(p.reason);
   this.gapStart=time;this.confirmations=0;this.candidate=null;
  }
  if(time-this.gapStart>.8)return this.fail('recovery-timeout');
  const a=this.lastGood,b=this.previousGood,dt=time-a.t;
  const vx=b&&a.t-b.t<=.15?Math.max(-65,Math.min(65,(a.x-b.x)/(a.t-b.t))):0;
  const vy=b&&a.t-b.t<=.15?Math.max(-65,Math.min(65,(a.y-b.y)/(a.t-b.t))):0;
  const prediction={x:a.x+vx*Math.min(dt,.25),y:a.y+vy*Math.min(dt,.25)};
  const gray=grayscale(rgba,this.w,this.h),hits=[];
  for(const patch of this.base.patches){
   patch.x=Math.round(prediction.x);patch.y=Math.round(prediction.y);
   const original=[patch.search,patch.minScore,patch.minMargin];
   patch.search=Math.min(28,Math.ceil(12+dt*24));patch.minScore=.88;patch.minMargin=.045;
   let p;try{p=patch.next(gray);}finally{[patch.search,patch.minScore,patch.minMargin]=original;}
   if(p.ok)hits.push(p);
  }
  const groups=hits.map(p=>hits.filter(q=>Math.hypot(p.x-q.x,p.y-q.y)<=2.5)).sort((p,q)=>q.length-p.length);
  const group=groups[0]??[];
  let match=null;
  if(group.length>=2&&group.length===hits.length){
   match={x:group.reduce((s,p)=>s+p.x,0)/group.length,y:group.reduce((s,p)=>s+p.y,0)/group.length,score:Math.min(...group.map(p=>p.score))};
   if(Math.hypot(match.x-a.x,match.y-a.y)>36||Math.hypot(match.x-prediction.x,match.y-prediction.y)>28)match=null;
   // If a red component is visible and unique, its original offset must agree.
   if(match&&this.base.red){
    const r=this.base.red,ex=match.x-r.dx,ey=match.y-r.dy;
    const options=r.detector.components(rgba,ex,ey).filter(c=>Math.hypot(c.x-ex,c.y-ey)<=13&&c.area>=r.seedArea*.68&&c.area<=r.seedArea*1.45);
    if(options.length!==1||Math.hypot(options[0].x+r.dx-match.x,options[0].y+r.dy-match.y)>5)match=null;
   }
  }
  if(!match){this.confirmations=0;this.candidate=null;}
  else{
   this.confirmations=this.candidate&&Math.hypot(match.x-this.candidate.x,match.y-this.candidate.y)<=8?this.confirmations+1:1;
   this.candidate=match;
   if(this.confirmations>=3){
    this.base.x=match.x;this.base.y=match.y;this.base.lost=false;this.base.geometryRun=0;
    this.gapStart=null;this.recoveries++;this.previousGood=null;this.lastGood={...match,t:time};
    return {...match,ok:true,metricEligible:true,breakBefore:true,recovered:true,evidence:'reacquired-original-template'};
   }
  }
  return {ok:true,missing:true,metricEligible:false,reason:'searching-original-feature'};
 }
}
