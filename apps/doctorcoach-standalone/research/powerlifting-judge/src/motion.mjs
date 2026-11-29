// Temporal evidence for review only: no identity verification, automatic judging, or load changes.
import {analyzePoseMotion} from './pose-motion.mjs';
import {splitBarSegments,detectVbtCandidates} from './vbt.mjs';
const motRound=n=>Math.round(n*1000)/1000;
const motDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function torsoDescriptor(sample,width,height){
 if(sample?.personCount!==1||sample.status!=='measured'||!Array.isArray(sample.points))return null;
 const p=[11,12,23,24].map(i=>sample.points[i]);
 if(p.some(q=>!q||!Number.isFinite(q.x)||!Number.isFinite(q.y)||q.x<0||q.x>1||q.y<0||q.y>1))return null;
 const a=p.map(q=>({x:q.x*width/height,y:q.y}));
 const s={x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2},h={x:(a[2].x+a[3].x)/2,y:(a[2].y+a[3].y)/2};
 const scale=motDistance(s,h);if(scale<.025)return null;
 return {x:(s.x+h.x)/2,y:(s.y+h.y)/2,scale};
}
/** Partition observed torso continuity; a gap or a jump starts a new unverified run. */
export function poseMotionRuns(samples,{width,height,maxGap=.25}={}){
 if(!Array.isArray(samples)||samples.length>1800||!Number.isFinite(width)||!Number.isFinite(height)||width<16||height<16||!Number.isFinite(maxGap)||maxGap<=0||maxGap>.35)throw Error('Invalid pose continuity inputs');
 const runs=[],reasons={ambiguous:0,unavailable:0,gap:0,jump:0};let last=-1,prev=null,run=null,observed=0;
 for(const s of samples){
  if(!Number.isFinite(s?.t)||s.t<0||s.t<=last)throw Error('Invalid pose timing');
  const dt=s.t-last;last=s.t;const d=torsoDescriptor(s,width,height);
  if(!d){reasons[s.personCount>1||s.status==='ambiguous'?'ambiguous':'unavailable']++;prev=null;run=null;continue;}
  if(prev&&dt>maxGap+1e-9){reasons.gap++;run=null;prev=null;}
  if(prev){const ratio=d.scale/prev.scale,dist=motDistance(d,prev);
   if(ratio<.55||ratio>1.8||dist>Math.max(.045,prev.scale*.65)){reasons.jump++;run=null;prev=null;}
  }
  if(!run){run={start:s.t,end:s.t,samples:0};runs.push(run);}
  run.end=s.t;run.samples++;observed++;prev=d;
 }
 return {total:samples.length,observed,runs,reasons,longestSeconds:runs.length?motRound(Math.max(...runs.map(r=>r.end-r.start))):null,identityVerified:false};
}
function stableAt(seg,i,hold=.16,band=.004){
 const y=seg[i].barY;let j=i;
 while(j>0&&Math.abs(seg[j-1].barY-y)<=band)j--;
 return seg[i].t-seg[j].t>=hold-1e-9;
}
/** Closed image-motion candidates; squat/bench require a preceding descent from a stable top.
 * Deadlift requires a stable lower start but neither floor contact nor anatomical lockout is asserted. */
export function detectMotionCycles(frames,lift,{source='local-video'}={}){
 if(!['squat','bench','deadlift'].includes(lift))throw Error('Invalid lift');
 if(!['local-video','synthetic'].includes(source))return [];
 const strict=source==='local-video'?frames.map(f=>({...f,metricEligible:f.metricEligible===true})):frames;
 const segments=splitBarSegments(strict),candidates=detectVbtCandidates(strict),rows=[],lastEnd=new Map();
 for(const r of candidates){
  const seg=segments[r.segment],a=seg.findIndex(f=>f.t===r.start),b=seg.findIndex(f=>f.t===r.end),end=seg.findIndex(f=>f.t===r.closedAt);
  if(a<0||b<=a||end<b)continue;
  let lowEnter=a;while(lowEnter>0&&Math.abs(seg[lowEnter-1].barY-seg[a].barY)<=.004)lowEnter--;
  const lowerStill=motRound(seg[a].t-seg[lowEnter].t);
  let top=null;
  const minIndex=lastEnd.get(r.segment)??0;
  for(let j=lowEnter-1;j>=minIndex;j--){
   // Most recent measured stable high position before descent.
   if(seg[a].barY-seg[j].barY>=.045&&stableAt(seg,j)){top=j;break;}
  }
  const isUpOnly=lift==='deadlift',stableLower=lowerStill>=.16;
  const topReturn=top!==null&&Math.abs(seg[b].barY-seg[top].barY)<=.018;
  // Independent observed top dwell; tolerate at most 0.6% image height (roughly 2 px at 320 px).
  let topExit=b;while(topExit+1<seg.length&&topExit+1<=end&&Math.abs(seg[topExit+1].barY-seg[b].barY)<=.006)topExit++;
  const topDwell=motRound(seg[topExit].t-seg[b].t),topStable=topDwell>=.16;
  const phaseComplete=isUpOnly?stableLower&&topStable:topReturn&&topStable;
  const reason=phaseComplete?'closed-image-motion':isUpOnly?(!stableLower?'lower-start-unobserved':'top-stillness-unobserved'):top===null?'prior-descent-unobserved':!topReturn?'top-return-unobserved':'top-stillness-unobserved';
  rows.push({id:r.id,segment:r.segment,kind:phaseComplete?'closed-motion-candidate':'partial-ascent',reason,
   descentStart:!isUpOnly&&top!==null?seg[top].t:null,bottomEnter:seg[lowEnter].t,ascentStart:r.start,ascentEnd:r.end,closedAt:r.closedAt,
   bottomStillSeconds:lowerStill,topStillSeconds:topDwell,
   imageTravel:r.imageTravel,officialJudgment:null,review:'pending'});
  lastEnd.set(r.segment,end);
 }
 return rows;
}
/** Pose snapshots are optional, time-matched, and withheld unless a single uninterrupted torso run spans the motion. */
export function buildMotionReview({frames=[],lift,source='',poseSamples=[],poseSource='',width,height}={}){
 const rows=detectMotionCycles(frames,lift,{source});let pose=null;
 if(source==='local-video'&&poseSource==='local-model'&&poseSamples.length&&width>=16&&height>=16)pose=poseMotionRuns(poseSamples,{width,height});
 const pick=(time,run)=>{
  let best=null;for(const s of poseSamples){if(s.t<run.start||s.t>run.end)continue;if(!best||Math.abs(s.t-time)<Math.abs(best.t-time))best=s;}
  return best&&Math.abs(best.t-time)<=.12+1e-9?best:null;
 };
 for(const row of rows){
  const start=row.descentStart??row.bottomEnter,run=pose?.runs.find(q=>q.start<=start+.12&&q.end>=row.ascentEnd-.12);
  const bot=run?pick(row.ascentStart,run):null,top=run?pick(row.ascentEnd,run):null;
  const kneeHip=s=>Object.fromEntries(['leftKnee','rightKnee','leftHip','rightHip'].map(k=>[k,Number.isFinite(s?.angles?.[k])?s.angles[k]:null]));
  row.poseCorrelation=!!(bot&&top);
  row.bottomDepthProxy=lift==='squat'&&bot?{left:bot.depthProxy?.left??null,right:bot.depthProxy?.right??null}:null;
  row.topJointAngles=top?(lift==='bench'?{leftElbow:top.angles?.leftElbow??null,rightElbow:top.angles?.rightElbow??null}:kneeHip(top)):null;
 }
 const poseMotion=pose?analyzePoseMotion(poseSamples,lift,{width,height}):null;
 // Compare timing evidence only. Never merge counts or assign the bar to a person.
 const matched=new Set();for(const candidate of poseMotion?.rows??[]){
  const matches=rows.filter(r=>!matched.has(r.id)&&Math.abs(r.ascentStart-candidate.bottomAt)<=.45&&Math.abs(r.ascentEnd-candidate.ascentEnd)<=.45);
  candidate.barTimingMatch=matches.length===1?matches[0].id:null;if(candidate.barTimingMatch)matched.add(candidate.barTimingMatch);
 }
 return {schema:'dc-motion-review-v1',source,lift,rows,poseMotion,closedCandidates:rows.filter(r=>r.kind==='closed-motion-candidate').length,partialCandidates:rows.filter(r=>r.kind==='partial-ascent').length,pose,identityVerified:false,independentlyValidated:false,officialJudgment:null};
}
