// Bench review: user-marked wrist-wrap feature, independent observed bar
// phases, and manual surface review. Never a wrist-joint or contact detector.
import {makeSceneSignature,compareSceneSignatures} from './athlete-scope.mjs';
import {reviewSetPhases} from './set-phase-review.mjs';
const biRound=n=>Math.round(n*1000)/1000;
const biHueDistance=(a,b)=>Math.min(Math.abs(a-b),1-Math.abs(a-b));
function biHSV(r,g,b){
 const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
 let h=0;if(d)h=((hi===r?(g-b)/d:hi===g?2+(b-r)/d:4+(r-g)/d)/6+1)%1;
 return {h,s:hi?d/hi:0,v:hi/255};
}
function biPixel(data,w,x,y){const i=(y*w+x)*4;return biHSV(data[i],data[i+1],data[i+2]);}
function biSignature(rgba,w,h){
 const thumb=new Uint8Array(32*18*4);
 for(let y=0;y<18;y++)for(let x=0;x<32;x++){const k=(Math.floor((y+.5)*h/18)*w+Math.floor((x+.5)*w/32))*4;thumb.set(rgba.subarray(k,k+4),(y*32+x)*4);}
 return makeSceneSignature(thumb);
}
function biComponents(data,w,h,center,radius,ref){
 const l=Math.max(0,Math.floor(center.x-radius)),r=Math.min(w-1,Math.ceil(center.x+radius)),top=Math.max(0,Math.floor(center.y-radius)),bot=Math.min(h-1,Math.ceil(center.y+radius)),cw=r-l+1,ch=bot-top+1,mask=new Uint8Array(cw*ch),scores=new Float32Array(cw*ch);
 for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){const p=biPixel(data,w,x+l,y+top),d=biHueDistance(p.h,ref.h);
  if(d<=.055&&p.s>=Math.max(.35,ref.s*.55)&&p.v>=Math.max(.18,ref.v*.43)){mask[y*cw+x]=1;scores[y*cw+x]=1-d/.055;}
 }
 const out=[];
 for(let i=0;i<mask.length;i++)if(mask[i]){
  const q=[i];mask[i]=0;let sx=0,sy=0,score=0,minX=cw,minY=ch,maxX=0,maxY=0;
  for(let j=0;j<q.length;j++){const z=q[j],x=z%cw,y=Math.floor(z/cw);sx+=x+l;sy+=y+top;score+=scores[z];minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy,idx=ny*cw+nx;if(nx>=0&&nx<cw&&ny>=0&&ny<ch&&mask[idx]){mask[idx]=0;q.push(idx);}}
  }
  const area=q.length;if(area<5)continue;out.push({x:sx/area,y:sy/area,area,score:score/area,clipped:minX===0||minY===0||maxX===cw-1||maxY===ch-1,containsSeed:q.some(z=>Math.hypot(z%cw+l-center.x,Math.floor(z/cw)+top-center.y)<=2)});
 }
 return out;
}
/** Track only a distinctive saturated visual wrap/marker explicitly selected
 * by a human. Immutable seed hue, area sanity and ambiguity veto. No identity,
 * joint localization, fill, or automatic restart after uncertainty. */
export class BenchWristMarkerTracker{
 constructor(rgba,w,h,x,y){
  if(![w,h].every(Number.isInteger)||w<40||h<40||rgba?.length!==w*h*4||![x,y].every(Number.isFinite)||x<3||x>=w-3||y<3||y>=h-3)throw Error('Invalid wrist marker seed');
  this.w=w;this.h=h;this.scale=Math.max(w,h)/320;this.lastTime=null;this.lost=false;
  const px=Math.round(x),py=Math.round(y),ref=biPixel(rgba,w,px,py);
  if(ref.s<.45||ref.v<.25)throw Error('Select a distinctive saturated wrist wrap');
  const neighbors=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)neighbors.push(biPixel(rgba,w,px+dx,py+dy));
  if(neighbors.filter(p=>biHueDistance(p.h,ref.h)<=.045&&p.s>=.4).length<6)throw Error('Select center of wrist marker');
  this.ref=ref;this.signature=biSignature(rgba,w,h);const rad=Math.max(12,Math.round(15*this.scale)),components=biComponents(rgba,w,h,{x:px,y:py},rad,ref).filter(c=>c.containsSeed&&!c.clipped&&c.area>=6&&c.area<=Math.max(80,140*this.scale*this.scale));
  if(components.length!==1)throw Error('Wrist marker is not a unique visible region');
  const seed=components[0];this.area=seed.area;this.last={x:seed.x,y:seed.y};this.seed={x:seed.x,y:seed.y};
 }
 next(rgba,t){
  const fail=reason=>{this.lost=true;return {ok:false,reason,metricEligible:false};};
  if(this.lost)return fail('marker-reseed-required');
  if(rgba?.length!==this.w*this.h*4||!Number.isFinite(t)||t<0||this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.16))return fail('marker-time-discontinuity');
  const sig=biSignature(rgba,this.w,this.h);if(compareSceneSignatures(this.signature,sig).cut)return fail('marker-scene-discontinuity');this.signature=sig;
  const dt=this.lastTime===null?.1:t-this.lastTime;this.lastTime=t;const r=Math.max(12,Math.ceil((10+dt*75)*this.scale)),last=this.last;
  const candidates=biComponents(rgba,this.w,this.h,last,r,this.ref).filter(c=>!c.clipped&&c.area>=Math.max(5,this.area*.36)&&c.area<=this.area*2.8&&c.score>=.30&&Math.hypot(c.x-last.x,c.y-last.y)<=Math.max(6,(5+dt*82)*this.scale));
  if(candidates.length!==1)return fail(candidates.length?'marker-ambiguous':'marker-unavailable');
  const p=candidates[0];this.last={x:p.x,y:p.y};return {ok:true,metricEligible:true,x:p.x,y:p.y,area:p.area,score:p.score,evidence:'selected-colored-marker'};
 }
}
export function makeBenchSurfaceReview({t,assessment,barUnder=null,chestSurface=null,width,height}={}){
 if(!Number.isFinite(t)||t<0||!['visible-near','visible-separated','obscured'].includes(assessment)||![width,height].every(n=>Number.isFinite(n)&&n>0))throw Error('Invalid surface review');
 const good=p=>p&&[p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
 if(assessment==='obscured')return {t,assessment,projectedGap:null,source:'manual-visual-review',officialJudgment:null};
 if(!good(barUnder)||!good(chestSurface))throw Error('Two visible same-frame surfaces required');
 // No inference from a plate hub, shoulder joint, or projected closeness.
 const projectedGap=biRound(Math.hypot((barUnder.x-chestSurface.x)*width,(barUnder.y-chestSurface.y)*height)/Math.hypot(width,height));
 return {t,assessment,projectedGap,barUnder:{...barUnder},chestSurface:{...chestSurface},source:'manual-visual-review',officialJudgment:null};
}
export function makeBenchElbowReview({t,side,shoulder,elbow,wrist,width,height}={}){
 const good=p=>p&&[p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
 if(!Number.isFinite(t)||t<0||!['left','right'].includes(side)||![width,height].every(n=>Number.isFinite(n)&&n>0)||![shoulder,elbow,wrist].every(good))throw Error('Invalid manual elbow review');
 const a=[(shoulder.x-elbow.x)*width,(shoulder.y-elbow.y)*height],b=[(wrist.x-elbow.x)*width,(wrist.y-elbow.y)*height],na=Math.hypot(...a),nb=Math.hypot(...b);
 if(Math.min(na,nb)<Math.min(width,height)*.025)throw Error('Distinct visible landmarks required');
 const angle=biRound(Math.acos(Math.max(-1,Math.min(1,(a[0]*b[0]+a[1]*b[1])/(na*nb))))*180/Math.PI);
 return {t,side,angle,source:'manual-elbow-projection',officialJudgment:null};
}
function biNearest(rows,t,window=.075){return rows.filter(r=>r.valid===true&&Math.abs(r.t-t)<=window+1e-9).sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0]??null;}
function biNearestBar(frames,t){
 let lo=0,hi=frames.length;while(lo<hi){const m=(lo+hi)>>1;if(frames[m].t<t)lo=m+1;else hi=m;}
 const close=[];for(let i=lo-1;i>=0&&t-frames[i].t<=.055+1e-9;i--)close.push(frames[i]);for(let i=lo;i<frames.length&&frames[i].t-t<=.055+1e-9;i++)close.push(frames[i]);
 return close.filter(f=>f.tracked===true&&f.metricEligible===true&&Number.isFinite(f.barY)).sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0]??null;
}
function biMarkerRun(marker,start,end){
 const a=biNearest(marker,start),b=biNearest(marker,end);
 if(!a||!b||b.t<=a.t)return null;
 const rows=marker.filter(r=>r.t>=a.t-1e-9&&r.t<=b.t+1e-9);
 if(rows.length<3||rows.some((r,i)=>!r.valid||i>0&&(r.t-rows[i-1].t>.16||r.breakBefore||r.segment!==rows[i-1].segment||r.seedMethod!==rows[i-1].seedMethod)))return null;
 return rows;
}
function biWitness(marker,phase,direction,barFrames){
 if(!phase)return null;
 // Require every observed marker slot; no gap or restart.
 const rows=biMarkerRun(marker,phase.start,phase.end);if(!rows)return null;
 const a=rows[0],b=rows.at(-1);
 const delta=b.y-a.y,barDelta=phase.endY-phase.startY,expected=direction==='up'?-1:1;
 const ratio=Math.abs(delta/barDelta);
 const pairs=rows.map(r=>({marker:r.y,bar:biNearestBar(barFrames,r.t)}));
 if(pairs.some(p=>!p.bar)||new Set(pairs.map(p=>p.bar.t)).size!==pairs.length)return null;
 const am=pairs.reduce((n,p)=>n+p.marker,0)/pairs.length,bm=pairs.reduce((n,p)=>n+p.bar.barY,0)/pairs.length;
 let dot=0,aa=0,bb=0;for(const p of pairs){const a=p.marker-am,b=p.bar.barY-bm;dot+=a*b;aa+=a*a;bb+=b*b;}
 const correlation=aa>0&&bb>0?dot/Math.sqrt(aa*bb):null;
 return {start:a.t,end:b.t,markerTravel:biRound(delta),barTravel:biRound(barDelta),directionAgrees:delta*expected>.02&&ratio>=.30&&ratio<=2.5&&correlation!==null&&correlation>=.7,correlation:correlation===null?null:biRound(correlation),markerSamples:rows.length,measurement:'image-feature-direction',jointVerified:false};
}
export function reviewBenchIntelligence({frames=[],marker=[],poseSamples=[],surfaceReviews=[],manualElbowReviews=[],source='local-video'}={}){
 if(!Array.isArray(frames)||!Array.isArray(marker)||!Array.isArray(surfaceReviews)||!Array.isArray(poseSamples)||!Array.isArray(manualElbowReviews))throw Error('Invalid bench inputs');
 if(source!=='local-video')return {schema:'dc-bench-intelligence-v1',source,barCandidates:0,markerObserved:0,supportedCandidates:0,rows:[],officialJudgment:null};
 for(let i=0;i<marker.length;i++){const r=marker[i];if(!Number.isFinite(r.t)||r.t<0||i&&r.t<=marker[i-1].t||r.valid===true&&![r.x,r.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('Invalid marker observations');}
 const bar=reviewSetPhases({frames,lift:'bench',source}),rows=bar.rows.map(r=>{
  const down=biWitness(marker,r.down,'down',frames),up=biWitness(marker,r.up,'up',frames);
  const bottomStart=r.down?.end??null,bottomEnd=r.up?.start??null;
  const surface=bottomStart!==null&&bottomEnd!==null?surfaceReviews.filter(x=>x.source==='manual-visual-review'&&x.t>=bottomStart-.12&&x.t<=bottomEnd+.12).sort((a,b)=>Math.abs(a.t-(bottomStart+bottomEnd)/2)-Math.abs(b.t-(bottomStart+bottomEnd)/2))[0]??null:null;
  // Only actually accepted same-video pose samples near each phase anchor,
  // not a colored wrap or unconfirmed candidate.
  const elbowAt=t=>{
   if(!Number.isFinite(t))return null;
   const p=poseSamples.filter(s=>s.scopeAccepted===true&&s.status==='measured'&&Math.abs(s.t-t)<=.12).sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0];
   if(!p)return null;const angles=Object.fromEntries(['leftElbow','rightElbow'].filter(k=>Number.isFinite(p.angles?.[k])).map(k=>[k,p.angles[k]]));return Object.keys(angles).length?{t:p.t,angles}:null;
  };
  const manualAt=t=>Number.isFinite(t)?manualElbowReviews.filter(x=>x.source==='manual-elbow-projection'&&Math.abs(x.t-t)<=.12).sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0]??null:null;
  const markerSupports=r.kind==='complete-candidate'&&down?.directionAgrees===true&&up?.directionAgrees===true&&!!biMarkerRun(marker,r.down.start,r.up.end);
  return {id:r.id,kind:r.kind,down:r.down,up:r.up,bottomPauseSeconds:r.bottomPauseSeconds,markerDown:down,markerUp:up,markerSupports,elbowBottom:elbowAt(bottomStart),elbowEnd:elbowAt(r.up?.end),manualElbowBottom:manualAt(bottomStart),manualElbowEnd:manualAt(r.up?.end),surfaceReview:surface,contactAutomaticallyVerified:false,officialJudgment:null};
 });
 return {schema:'dc-bench-intelligence-v1',source,barCandidates:bar.completeCount,partialCandidates:bar.partialCount,markerObserved:marker.filter(r=>r.valid===true).length,markerTotal:marker.length,supportedCandidates:rows.filter(r=>r.markerSupports).length,supportedDescents:rows.filter(r=>r.markerDown?.directionAgrees===true).length,supportedAscents:rows.filter(r=>r.markerUp?.directionAgrees===true).length,markerSegments:marker.filter((r,i)=>i===0||r.breakBefore===true||r.segment!==marker[i-1].segment).length,manualSurfaceReviews:surfaceReviews.length,manualElbowReviews:manualElbowReviews.length,rows,officialJudgment:null,identityVerified:false};
}
