import {splitBarSegments,calibrateVertical} from './vbt.mjs';
export const BIO_SCHEMA='dc-biomechanics-review-v1';
export const BIO_JOINTS=['leftKnee','rightKnee','leftHip','rightHip','leftElbow','rightElbow','torsoLean'];
const bioFinite=Number.isFinite;
const bioRound=(n,p=6)=>Math.round(n*10**p)/10**p;
const bioCoord=n=>bioFinite(n)&&n>=0&&n<=1;
function bioNearest(rows,at,key='t'){
 let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid][key]<at)lo=mid+1;else hi=mid;}
 const a=rows[lo-1],b=rows[lo];return !a?b:!b?a:Math.abs(a[key]-at)<=Math.abs(b[key]-at)?a:b;
}
export function analyzeBiomechanics({frames=[],candidates=[],reviewedIds=[],calibration=null,width,height,poseSamples=[],sameVideo=false,source='local-video'}={}){
 if(!['local-video','synthetic',''].includes(source)||!Array.isArray(candidates)||candidates.length>1000||!Array.isArray(poseSamples)||poseSamples.length>18000)throw Error('Invalid biomechanics input');
 const segs=splitBarSegments(frames),reviewed=new Set(reviewedIds),dimensions=[width,height].every(n=>bioFinite(n)&&n>=16&&n<=10000),aspect=dimensions?width/height:null;
 const scale=dimensions&&calibration?.valid===true&&calibration.geometryConfirmed===true&&calibration.timeConfirmed===true&&calibration.width===width&&calibration.height===height&&bioFinite(calibration.metersPerImageHeight)&&calibration.metersPerImageHeight>0?calibration.metersPerImageHeight:null;
 const poseAllowed=sameVideo&&source==='local-video'||source==='synthetic'&&sameVideo;
 let last=-Infinity;const validPose=poseAllowed&&poseSamples.every(s=>{if(!bioFinite(s?.t)||s.t<0||s.t<=last)return false;last=s.t;return true;});
 const rows=candidates.map(c=>{
  const seg=segs[c.segment]??[],pts=seg.filter(p=>p.t>=c.start-1e-6&&p.t<=c.end+1e-6);
  const valid=dimensions&&pts.length>=4&&c.end>c.start&&Math.abs(pts[0].t-c.start)<1e-6&&Math.abs(pts.at(-1).t-c.end)<1e-6&&Math.abs(pts[0].barY-pts.at(-1).barY-c.imageTravel)<1e-5&&pts.every(p=>bioCoord(p.barX));
  const confirmed=valid&&reviewed.has(c.id),phase=t=>bioRound((t-c.start)/(c.end-c.start));
  const path=valid?pts.map(p=>({t:p.t,phase:phase(p.t),x:bioRound((p.barX-pts[0].barX)*aspect),y:bioRound(pts[0].barY-p.barY)})):[];
  const metrics=valid?{horizontalRange:bioRound(Math.max(...path.map(p=>p.x))-Math.min(...path.map(p=>p.x))),horizontalEnd:path.at(-1).x,verticalEnd:path.at(-1).y,pathLength:bioRound(path.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-path[i].x,p.y-path[i].y),0))}:null;
  const physical=confirmed&&scale!==null?Object.fromEntries(Object.entries(metrics).map(([k,n])=>[k,bioRound(n*scale*100,2)])):null;
  const series=valid&&validPose?poseSamples.filter(s=>s.t>=c.start&&s.t<=c.end).map(s=>{
   const nearest=bioNearest(path,s.t),usable=s.status==='measured'&&s.personCount===1&&Math.abs(nearest.t-s.t)<=.12+1e-9;
   return {t:s.t,phase:phase(s.t),angles:Object.fromEntries(BIO_JOINTS.map(k=>{const n=k==='torsoLean'?s.torsoLean:s.angles?.[k];return [k,usable&&bioFinite(n)&&n>=0&&n<=(k==='torsoLean'?90:180)?n:null];}))};
  }):[];
  const joints=Object.fromEntries(BIO_JOINTS.map(k=>{const a=series.map(s=>s.angles[k]).filter(bioFinite);return [k,a.length?{count:a.length,min:Math.min(...a),max:Math.max(...a),observedRange:bioRound(Math.max(...a)-Math.min(...a),2)}:null];}));
  return {id:c.id,segment:c.segment,start:c.start,end:c.end,review:confirmed?'user-confirmed':'pending',validPath:!!valid,path,metrics,physicalCm:physical,poseSeries:series,joints,poseMeasuredSamples:series.filter(s=>Object.values(s.angles).some(bioFinite)).length};
 });
 return {schema:BIO_SCHEMA,source,width:dimensions?width:null,height:dimensions?height:null,coordinates:'image-height-units; origin ascent start; right/up positive',projected2d:true,independentlyValidated:false,rows};
}
export function compareBiomechanics(report,aId,bId){
 const a=report?.rows?.find(r=>r.id===aId),b=report?.rows?.find(r=>r.id===bId);
 if(!a||!b||a===b||a.segment!==b.segment||[a,b].some(r=>!r.validPath||r.review!=='user-confirmed'))return {available:false,reason:'two-reviewed-reps-same-segment-required'};
 function pairs(x,y){
  const out=[],usedX=new Set(),usedY=new Set();
  for(let i=0;i<=10;i++){const t=i/10,p=bioNearest(x,t,'phase'),q=bioNearest(y,t,'phase');if(!p||!q||Math.abs(p.phase-t)>.0600001||Math.abs(q.phase-t)>.0600001||usedX.has(p)||usedY.has(q))continue;usedX.add(p);usedY.add(q);out.push([p,q]);}return out;
 }
 const matched=pairs(a.path,b.path);if(matched.length<5)return {available:false,reason:'insufficient-phase-pairs'};
 const rms=Math.sqrt(matched.reduce((s,[p,q])=>s+(p.x-q.x)**2+(p.y-q.y)**2,0)/matched.length);
 const posePairs=pairs(a.poseSeries,b.poseSeries),jointDifferences=Object.fromEntries(BIO_JOINTS.map(k=>{const p=posePairs.filter(([x,y])=>bioFinite(x.angles[k])&&bioFinite(y.angles[k]));return [k,p.length>=3?{count:p.length,meanAbsoluteDegrees:bioRound(p.reduce((s,[x,y])=>s+Math.abs(x.angles[k]-y.angles[k]),0)/p.length,2)}:null];}));
 return {available:true,aId,bId,matchedPairs:matched.length,rmsImageHeights:bioRound(rms),jointDifferences,method:'nearest observed sample per normalized-time bin; no interpolation'};
}
export function syntheticBiomechanicsTrace(){
 const frames=[],poseSamples=[];let t=0,x=.5,y=.25;
 const phase=(n,tx,ty)=>{const ox=x,oy=y;for(let i=0;i<n;i++){const p=i/n;frames.push({t:bioRound(t/30),tracked:true,x:ox+(tx-ox)*p,barY:oy+(ty-oy)*p});t++;}x=tx;y=ty;};
 for(const [n,dx] of [[18,.08],[24,.04],[30,.06]]){phase(18,.5,.65);phase(6,.5,.65);phase(n,.5+dx,.25);phase(9,.5+dx,.25);}
 for(const f of frames.filter((_,i)=>i%3===0)){const z=(.65-f.barY)/.4;poseSamples.push({t:f.t,status:'measured',personCount:1,angles:{leftKnee:85+85*z,rightKnee:88+83*z,leftHip:70+95*z,rightHip:72+91*z,leftElbow:90+70*z,rightElbow:92+68*z},torsoLean:40-30*z});}
 const width=180,height=320,calibration=calibrateVertical({a:{x:.2,y:.25,t:0},b:{x:.2,y:.65,t:0},distanceCm:40,width,height,geometryConfirmed:true,timeConfirmed:true});
 return {frames,poseSamples,width,height,calibration,source:'synthetic',sameVideo:true};
}
