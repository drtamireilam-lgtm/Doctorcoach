// CPU-only, provisional paired red-plate motion. This locates a candidate
// reversal, not lift type, athlete identity, anatomy, or a competition ruling.
export function plateObservation(image,previousPair=null,color="red"){
 const {width:w,height:h,data}=image;
 if(w<32||h<32||data.length!==w*h*4)return null;
 const n=w*h,m=new Uint8Array(n),d=new Uint8Array(n),c=new Uint8Array(n),gray=new Uint8Array(n);
 for(let i=0;i<n;i++){const r=data[i*4],g=data[i*4+1],b=data[i*4+2];gray[i]=(r*77+g*150+b*29)>>8;m[i]=color==="yellow"?(r>95&&g>90&&r>g*.83&&r<g*1.65&&g>b*1.35&&r>b*1.35?1:0):(r>70&&r>g*1.35&&r>b*1.18&&r-g>30?1:0);}
 // Cross-shaped closing bridges thin gaps without aggressively joining objects.
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;d[i]=m[i]|m[i-1]|m[i+1]|m[i-w]|m[i+w];}
 for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){const i=y*w+x;c[i]=d[i]&d[i-1]&d[i+1]&d[i-w]&d[i+w];}
 const q=new Int32Array(n),plates=[],sideCandidates=[];
 for(let i=0;i<n;i++){
  if(!c[i])continue;
  let l=0,k=1,x0=w,x1=0,y0=h,y1=0;c[i]=0;q[0]=i;
  while(l<k){const j=q[l++],x=j%w,y=(j/w)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
   for(const z of [j-1,j+1,j-w,j+w])if(c[z]){c[z]=0;q[k++]=z;}
  }
  const ww=x1-x0+1,hh=y1-y0+1;
  if(k>n*.008&&ww>w*.08&&hh>h*.08&&ww/hh>.45&&ww/hh<1.55&&k/(ww*hh)>.24&&y0>h*.08&&y1<h*.83)plates.push({x:(x0+x1+1)/2/w,y:(y0+y1+1)/2/h,area:k});
  // Side-on views may expose only one substantially larger, complete plate.
  // This is a separate research signal; never relax the paired decision.
  if(k>n*(color==="yellow" ? .005 : .04)&&ww/hh>.65&&ww/hh<1.45&&k/(ww*hh)>.30&&x0>2&&x1<w-3&&y0>h*.05&&y1<h*.83)sideCandidates.push({x:(x0+x1+1)/2/w,y:(y0+y1+1)/2/h,area:k});
 }
 let pair=null,score=0;
 for(const a of plates)for(const b of plates){const dx=b.x-a.x,dy=Math.abs(a.y-b.y),ratio=a.area/b.area;
  if(dx>.25&&dx<.75&&dy<.1&&ratio>.3&&ratio<3){const travel=previousPair?Math.abs(a.x-previousPair.a.x)+Math.abs(b.x-previousPair.b.x)+Math.abs(a.y-previousPair.a.y)+Math.abs(b.y-previousPair.b.y):0;const s=Math.min(a.area,b.area)/(1+6*dy+18*travel);if(s>score){score=s;pair={a,b,y:(a.y+b.y)/2};}}
 }
 return {gray,w,h,pair,sideCandidates};
}
// Compare a top-of-frame background strip to remove small camera translations.
// Reject poor matches rather than pretending the foreground is stationary.
export function backgroundShift(previous,current){
 if(!previous||!current||previous.w!==current.w||previous.h!==current.h)return null;
 const {w,h,gray:a}=previous,b=current.gray;
 const y2=Math.max(24,Math.floor(h*.19));let best=Infinity,bestDy=0,bestDist=Infinity,lo=255,hi=0,count=0;
 for(let y=10;y<y2;y+=2)for(let x=10;x<w-10;x+=2){const z=a[y*w+x];lo=Math.min(lo,z);hi=Math.max(hi,z);count++;}
 if(hi-lo<35||!count)return null;
 for(let dy=-6;dy<=6;dy++)for(let dx=-6;dx<=6;dx++){let err=0;
  for(let y=10;y<y2;y+=2)for(let x=10;x<w-10;x+=2)err+=Math.abs(a[y*w+x]-b[(y+dy)*w+x+dx]);
  const dist=Math.abs(dx)+Math.abs(dy);
  if(err<best||(err===best&&dist<bestDist)){best=err;bestDy=dy;bestDist=dist;}
 }
 return best/count<22?bestDy/h:null;
}
export function createBarCheckpointScanner(){
 let previous=null,shift=0,segment=0;const samples=[];
 return {add(t,image){const o=plateObservation(image,previous?.pair);if(!o)return;
  if(previous){const dy=backgroundShift(previous,o);if(dy===null){segment++;shift=0;}else shift+=dy;}
  samples.push({t,segment,pair:o.pair,y:o.pair?o.pair.y-shift:null});previous=o;
 },finish(){return findBarCheckpoint(samples);},observations(){return samples.map(s=>({t:s.t,segment:s.segment,pair:s.pair,y:s.y}));}};
}

// Separate side-view timing scout. A single dominant component is not proof
// of a lift, athlete identity, visible hip/knee anatomy or competition depth.
export function createSidePlateCheckpointScanner(){return createSinglePlateScout("red","side-plate-reversal-candidate");}
// A small complete yellow far-side plate may be visible even when the near
// plate is clipped. This opt-in scout does not alter the original red paths.
export function createFarYellowPlateCheckpointScanner(){return createSinglePlateScout("yellow","far-yellow-plate-reversal-candidate");}
function createSinglePlateScout(color,source){
 let previous=null,last=null,shift=0,segment=0;const samples=[];
 return {add(t,image){
  const o=plateObservation(image,null,color);if(!o)return;
  const dy=previous?backgroundShift(previous,o):0;
  if(dy===null){segment++;shift=0;last=null;}else shift+=dy;
  const ranked=o.sideCandidates.sort((a,b)=>b.area-a.area);
  const plate=ranked.length&&(!ranked[1]||ranked[0].area>ranked[1].area*1.6)?ranked[0]:null;
  if(!plate||!last||Math.abs(plate.x-last.x)>.08||Math.abs(plate.y-last.y)>.08||plate.area/last.area<.67||plate.area/last.area>1.5){segment++;last=null;}
  samples.push({t,segment,plate,y:plate?plate.y-shift:null});last=plate;previous=o;
 },finish(){return findSidePlateWindows(samples).map(r=>({...r,source}));},observations(){return samples.map(s=>({...s}));}};
}

export function findSidePlateWindows(samples){
 const candidates=[];
 for(let i=3;i<samples.length-3;i++){
  const p=samples[i];if(!p.plate||!Number.isFinite(p.y))continue;
  const local=samples.slice(i-2,i+3);if(local.some(x=>x.segment!==p.segment||!x.plate||x.y>p.y+.0001))continue;
  const before=[],after=[];
  for(let j=i-1;j>=Math.max(0,i-12);j--){if(samples[j].segment!==p.segment||!samples[j].plate)break;before.push(samples[j]);}
  for(let j=i+1;j<=Math.min(samples.length-1,i+12);j++){if(samples[j].segment!==p.segment||!samples[j].plate)break;after.push(samples[j]);}
  if(before.length<3||after.length<3)continue;
  const start=before.reduce((a,b)=>a.y<b.y?a:b),end=after.reduce((a,b)=>a.y<b.y?a:b);
  const down=p.y-start.y,up=p.y-end.y;
  if(down<.06||up<.06||end.t-start.t<.6||end.t-start.t>3||Math.abs(start.y-end.y)>.08)continue;
  if(Math.abs(start.plate.x-p.plate.x)>.13||Math.abs(end.plate.x-p.plate.x)>.13)continue;
  candidates.push({bottomAt:p.t,observedStart:start.t,observedEnd:end.t,source:'side-plate-reversal-candidate',anatomicalDepthVerified:false,officialJudgment:null,releaseEligible:false,rank:Math.min(down,up)});
 }
 // Collapse neighboring estimates for the same reversal, but retain distinct
 // repetitions. The ranking is internal motion evidence, not a confidence score.
 const kept=[];for(const c of candidates.sort((a,b)=>b.rank-a.rank)){if(!kept.some(k=>Math.abs(k.bottomAt-c.bottomAt)<.7))kept.push(c);}
 return kept.sort((a,b)=>a.bottomAt-b.bottomAt).map(({rank,...c})=>c);
}
export function findBarCheckpoint(samples){
 const candidates=[];
 // Require a visible continuous pair and a full downward and upward excursion.
 for(let i=8;i<samples.length-8;i++){
  const p=samples[i];if(!p.pair||!Number.isFinite(p.y))continue;
  const near=samples.slice(i-2,i+3);if(near.some(x=>x.segment!==p.segment||!x.pair))continue;
  if(near.some(x=>x.y>p.y+.0001))continue;
  const before=samples.slice(Math.max(0,i-28),i-4).filter(x=>x.segment===p.segment&&x.pair);
  const after=samples.slice(i+5,i+36).filter(x=>x.segment===p.segment&&x.pair);
  if(before.length<8||after.length<8)continue;
  const start=before.reduce((a,b)=>a.y<b.y?a:b),end=after.reduce((a,b)=>a.y<b.y?a:b);
  const down=p.y-start.y,up=p.y-end.y;
  if(down<.065||up<.065||Math.abs(start.y-end.y)>.08)continue;
  const interval=samples.filter(x=>x.t>=start.t&&x.t<=end.t);
  if(interval.some(x=>x.segment!==p.segment)||interval.filter(x=>x.pair).length/interval.length<.83)continue;
  // Both plates must move together instead of alternating between the rack and the bar.
  const consistent=interval.filter(x=>x.pair&&Math.abs((x.pair.b.x-x.pair.a.x)-(p.pair.b.x-p.pair.a.x))<.15);
  if(consistent.length/interval.length<.8)continue;
  candidates.push({bottomAt:p.t,descentStart:start.t,ascentEnd:end.t,ascentSeconds:end.t-p.t,score:Math.min(down,up),source:'paired-plate-reversal'});
 }
 candidates.sort((a,b)=>b.score-a.score);
 const best=candidates[0];if(!best)return null;
 if(candidates.some(x=>Math.abs(x.bottomAt-best.bottomAt)>.7&&x.score>best.score*.8))return null;
 return best;
}
