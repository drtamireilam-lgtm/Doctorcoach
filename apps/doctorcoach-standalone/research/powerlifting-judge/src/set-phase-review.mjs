import {splitBarSegments} from './vbt.mjs';
import {poseMotionRuns} from './motion.mjs';

const fsrRound=n=>Math.round(n*1000)/1000;
const fsrMedian=(a,b,c)=>[a,b,c].sort((x,y)=>x-y)[1];
// A turning point is accepted only after observed reversal or a terminal hold.
function fsrLegs(seg){
 const y=seg.map((r,i)=>i===0||i===seg.length-1?r.barY:fsrMedian(seg[i-1].barY,r.barY,seg[i+1].barY));
 const reversal=.012,band=.005,travel=.04,legs=[];
 let dir=0,start=0,extreme=0,lo=0,hi=0,ordinal=0;
 function close(closure,confirmed){
  const sign=dir,phaseIndex=ordinal++;let a=start,b=extreme;
  while(a+1<extreme&&Math.abs(y[a+1]-y[start])<=band)a++;
  while(b-1>a&&Math.abs(y[b-1]-y[extreme])<=band)b--;
  const duration=seg[b].t-seg[a].t,displacement=sign*(y[b]-y[a]);
  if(displacement<travel||duration<.15||b-a<3)return;
  let dwell=a;while(dwell>0&&Math.abs(y[dwell-1]-y[start])<=band)dwell--;
  legs.push({phaseIndex,direction:sign===1?'down':'up',start:seg[a].t,end:seg[b].t,
   startY:y[a],endY:y[b],duration:fsrRound(duration),travel:fsrRound(displacement),
   imageHeightsPerSecond:fsrRound(displacement/duration),startDwell:fsrRound(seg[a].t-seg[dwell].t),
   horizontalTravel:Number.isFinite(seg[a].barX)&&Number.isFinite(seg[b].barX)?fsrRound(seg[b].barX-seg[a].barX):null,closure,closedAt:seg[confirmed].t,fromIndex:a,toIndex:b});
 }
 for(let i=1;i<seg.length;i++){
  if(!dir){
   if(y[i]<y[lo])lo=i;if(y[i]>y[hi])hi=i;
   if(y[i]-y[lo]>=reversal){dir=1;start=lo;extreme=i;}
   else if(y[hi]-y[i]>=reversal){dir=-1;start=hi;extreme=i;}
  }else if(dir*(y[i]-y[extreme])>0)extreme=i;
  else if(dir*(y[extreme]-y[i])>=reversal){close('reversal',i);start=extreme;extreme=i;dir=-dir;}
 }
 if(dir){
  const last=seg.length-1,settled=seg[last].t-seg[extreme].t>=.14&&y.slice(extreme).every(n=>Math.abs(n-y[extreme])<reversal);
  close(settled?'plateau':'open',last);
 }
 return legs;
}
const fsrAngleKeys=lift=>lift==='bench'?['leftElbow','rightElbow']:['leftKnee','leftHip','rightKnee','rightHip'];
function fsrPose(row,samples,runs,lift){
 const times=[row.down?.start??row.up.start,row.up.start,row.up.end];
 const run=runs.find(r=>r.start<=times[0]+.12&&r.end>=times[2]-.12);
 if(!run)return null;
 const snaps=times.map(t=>{
  const nearest=samples.filter(s=>s.t>=run.start&&s.t<=run.end&&Math.abs(s.t-t)<=.12)
   .sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0];
  if(!nearest)return null;
  const angles=Object.fromEntries(fsrAngleKeys(lift).filter(k=>Number.isFinite(nearest.angles?.[k])&&nearest.angles[k]>=0&&nearest.angles[k]<=180).map(k=>[k,fsrRound(nearest.angles[k])]));
  return {t:nearest.t,angles};
 });
 if(snaps.some(s=>!s)||snaps[1].t>=snaps[2].t||(row.down&&snaps[0].t>=snaps[1].t))return null;
 const common=fsrAngleKeys(lift).filter(k=>snaps.every(s=>Number.isFinite(s.angles[k])));
 if(lift==='bench'?!common.length:!['left','right'].some(side=>common.includes(side+'Knee')&&common.includes(side+'Hip')))return null;
 return {kind:'nearby-observed-angles',start:snaps[0],bottom:snaps[1],end:snaps[2],
  ascentAngleChange:Object.fromEntries(common.map(k=>[k,fsrRound(snaps[2].angles[k]-snaps[1].angles[k])])),identityVerified:false};
}
export function reviewSetPhases({frames=[],lift='squat',source='local-video',poseSamples=[],sameVideo=false,width,height}={}){
 if(!['squat','bench','deadlift'].includes(lift))throw Error('Invalid lift');
 const segs=splitBarSegments(source==='local-video'?frames.map(f=>({...f,metricEligible:f.metricEligible===true})):source==='synthetic'?frames:[]);
 const rows=[],phases=[];let poseRuns=[];
 if(sameVideo&&source==='local-video'&&poseSamples.length){try{poseRuns=poseMotionRuns(poseSamples,{width,height}).runs;}catch{/* malformed pose does not authorize matching */}}
 for(const [segment,seg] of segs.entries()){
  const legs=fsrLegs(seg),usedDown=new Set();
  for(const [i,p] of legs.entries()){
   phases.push({...p,segment});
   if(p.direction!=='up')continue;
   // Pair only adjacent extrema; filtered short reversals must not bridge separate pivots.
   const d=legs[i-1],down=d?.direction==='down'&&d.phaseIndex+1===p.phaseIndex&&d.closure==='reversal'&&Math.abs(d.endY-p.startY)<=.015&&p.start-d.end>=-.001&&p.start-d.end<=3?d:null;
   const returned=down&&Math.abs(p.endY-down.startY)<=Math.max(.025,.25*down.travel);
   const complete=p.closure!=='open'&&(lift==='deadlift'?(p.startDwell>=.12||!!down):!!returned);
   if(down)usedDown.add(down);
   const row={id:'set-rep-'+(rows.length+1),segment,kind:complete?'complete-candidate':'partial-ascent',down,up:p,
    bottomPauseSeconds:down?fsrRound(Math.max(0,p.start-down.end)):null,pose:null,officialJudgment:null};
   if(poseRuns.length)row.pose=fsrPose(row,poseSamples,poseRuns,lift);
   rows.push(row);
  }
  for(const down of legs.filter(p=>p.direction==='down'&&!usedDown.has(p)))
   rows.push({id:'set-rep-'+(rows.length+1),segment,kind:'unpaired-descent',down,up:null,bottomPauseSeconds:null,pose:null,officialJudgment:null});
 }
 rows.sort((a,b)=>(a.down?.start??a.up.start)-(b.down?.start??b.up.start));
 return {schema:'dc-set-phase-review-v1',source,lift,segments:segs.length,observedSeconds:fsrRound(segs.reduce((n,s)=>n+s.at(-1).t-s[0].t,0)),
  completeCount:rows.filter(r=>r.kind==='complete-candidate').length,partialCount:rows.filter(r=>r.kind!=='complete-candidate').length,
  rows,phases,units:'image heights per second (median-filtered vertical projection)',officialJudgment:null};
}
