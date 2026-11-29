import {analyzeDualSidePoseMotion,dualSideSamples} from './dual-side-pose.mjs';
import {reviewSetPhases} from './set-phase-review.mjs';
import {analyzePoseMotion,analyzeContinuousPoseMotion} from './pose-motion.mjs';
import {splitBarSegments} from './vbt.mjs';
import {usableLandmark} from './pose.mjs';

const rfRound=n=>Math.round(n*1000)/1000;
const rfOverlap=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
const rfClosed=p=>p.kind==='pose-cycle-candidate'||p.kind==='pose-ascent-candidate';
const rfPoseStart=p=>p.descentStart??p.bottomAt;
const rfUseful=phase=>phase.direction==='up'||phase.direction==='down';
function rfPhaseMatch(phase,pose){
 const start=phase.direction==='up'?pose.bottomAt:pose.descentStart,end=phase.direction==='up'?pose.ascentEnd:pose.bottomAt;
 if(!Number.isFinite(start)||end<=start)return false;
 const overlap=rfOverlap(phase.start,phase.end,start-.25,end+.25);
 return overlap>=Math.min(.18,(phase.end-phase.start)*.65)&&overlap>=.65*(phase.end-phase.start)
  &&phase.start>=start-.4&&phase.end<=end+.4;
}
function rfWristWitness(phase,pose,samples){
 const i=pose.side==='left'?15:16;
 const get=s=>s?.status==='measured'&&s.personCount===1&&usableLandmark(s.points?.[i])?s.points[i]:null;
 const within=samples.filter(s=>s.t>=phase.start-.16&&s.t<=phase.end+.16&&s.t>=rfPoseStart(pose)-.16&&s.t<=pose.ascentEnd+.16);
 const near=t=>within.filter(s=>Math.abs(s.t-t)<=.16&&get(s)).sort((a,b)=>Math.abs(a.t-t)-Math.abs(b.t-t))[0];
 const a=near(phase.start),b=near(phase.end);
 if(!a||!b||b.t-a.t<.14)return {status:'unavailable'};
 const span=within.filter(s=>s.t>=a.t&&s.t<=b.t);
 if(span.some((s,j)=>!get(s)||(j&&s.t-span[j-1].t>.25+1e-9)))return {status:'unavailable'};
 const dy=get(b).y-get(a).y,agreement=(phase.direction==='down'?1:-1)*dy;
 return {status:agreement>=.006?'supported':agreement<=-.012?'opposed':'inconclusive',from:a.t,to:b.t,projectedDy:rfRound(dy)};
}
function rfConflict(phase,pose){
 // A meaningful bar movement in the opposing direction during the interior of a pose phase.
 const start=phase.direction==='down'?pose.bottomAt:pose.descentStart,end=phase.direction==='down'?pose.ascentEnd:pose.bottomAt;
 if(!Number.isFinite(start)||end-start<=.5)return false;
 return rfOverlap(phase.start,phase.end,start+.25,end-.25)>=Math.max(.18,(phase.end-phase.start)*.6);
}
function rfBarOverlap(b,p){
 return rfOverlap(b.up.start,b.up.end,p.bottomAt,p.ascentEnd)>=.15 ||
  Math.abs(b.up.end-p.ascentEnd)<=.35;
}
function rfBarMatch(b,p,lift){
 return Math.abs(b.up.start-p.bottomAt)<=.6&&Math.abs(b.up.end-p.ascentEnd)<=.5
  &&rfPhaseMatch({...b.up,direction:'up'},p)
  &&(lift==='deadlift'||(b.down&&Math.abs(b.down.start-p.descentStart)<=.65&&rfPhaseMatch({...b.down,direction:'down'},p)));
}
function rfAfter(frames,t){let a=0,b=frames.length;while(a<b){const m=(a+b)>>1;if(frames[m].t<=t)a=m+1;else b=m;}return a;}
function rfGap(segs,index,frames){
 const left=segs[index],right=segs[index+1];
 if(!left||!right)return null;
 const a=left.at(-1).t,b=right[0].t;
 const inGap=frames.slice(rfAfter(frames,a),rfAfter(frames,b));
 // Never use a manual reseed or unlabelled break as automatic continuity.
 if(inGap.some(f=>f.manualCheckpoint===true||(f.breakBefore===true&&f.recovered!==true)))return null;
 const missing=inGap.some(f=>f.tracked!==true||f.metricEligible!==true);
 const timeGap=b-a>.12+1e-9;
 const automatic=inGap.some(f=>f.recovered===true);
 if(!missing&&!timeGap&&!automatic)return null;
 return {before:a,after:b,seconds:rfRound(b-a),leftSegment:index,rightSegment:index+1};
}
export function fuseRepEvidence({frames=[],lift='squat',source='local-video',poseSamples=[],poseSource='',sameVideo=false,width,height,poseMethod='plateau',fixedSide=null,baselineSamples=null}={}){
 if(!['plateau','turning-points','dual-side'].includes(poseMethod))throw Error('Invalid pose method');
 if(!['local-video','synthetic'].includes(source))throw Error('Unsupported fusion source');
 const strict=frames.map(f=>({...f,metricEligible:source==='synthetic'?f.metricEligible!==false:f.metricEligible===true}));
 const bars=reviewSetPhases({frames:strict,lift,source}),segs=splitBarSegments(strict);
 // The synthetic path is explicitly segregated; external/imported pose files are never accepted as same-video evidence.
 const poseAllowed=source==='synthetic'?poseSource==='synthetic':sameVideo&&poseSource==='local-model';
 let pose=null,poseStatus=poseAllowed?'no-observations':'unavailable';
 if(poseAllowed&&poseSamples.length){try{pose=(poseMethod==='dual-side'?analyzeDualSidePoseMotion:poseMethod==='turning-points'?analyzeContinuousPoseMotion:analyzePoseMotion)(poseSamples,lift,{width,height,fixedSide,baselineSamples});poseStatus=pose.observed?'available':'no-observations';}catch{poseStatus='invalid';}}
 const candidates=pose?.rows.filter(rfClosed)??[],partialPose=pose?.rows.filter(p=>!rfClosed(p))??[];
 const complete=bars.rows.filter(r=>r.kind==='complete-candidate');
 const phases=bars.phases.filter(rfUseful);
 const gaps=segs.slice(0,-1).map((_,i)=>rfGap(segs,i,strict));
 const overlapByPose=new Map(candidates.map(p=>[p.id,complete.filter(b=>rfBarOverlap(b,p))]));
 const overlapByBar=new Map(complete.map(b=>[b.id,candidates.filter(p=>rfBarOverlap(b,p))]));
 const matched=new Set(),rows=[];
 for(const b of complete){
  const possible=overlapByBar.get(b.id),p=possible[0];
  const agrees=possible.length===1&&overlapByPose.get(p.id).length===1&&rfBarMatch(b,p,lift);
  if(agrees)matched.add(p.id);
  rows.push({kind:agrees?'bar-pose-agreement':'bar-complete',barId:b.id,poseId:agrees?p.id:null,
   from:b.down?.start??b.up.start,to:b.up.end,barSpeed:b.up.imageHeightsPerSecond,
   barSegment:b.segment,barAscentStart:b.up.start,barAscentEnd:b.up.end,poseEvidence:agrees?{side:p.side,descentStart:p.descentStart,bottomAt:p.bottomAt,ascentEnd:p.ascentEnd,angleExcursion:p.angleExcursion,closure:p.closure??null,confirmedAt:p.confirmedAt??null,sideAgreement:p.sideAgreement??null,sideEvidence:p.sideEvidence??null,sideDifferences:p.sideDifferences??null}:null,
   poseConflict:possible.length>0&&!agrees,officialJudgment:null});
 }
 const unresolved=[];
 for(const p of candidates){
  if(matched.has(p.id))continue;
  const from=rfPoseStart(p),to=p.ascentEnd,near=phases.filter(f=>rfOverlap(f.start,f.end,from-.25,to+.25)>=.12);
  const supportive=near.filter(f=>rfPhaseMatch(f,p));
  const contradictory=near.some(f=>rfConflict(f,p));
  const overlap=overlapByPose.get(p.id);
  const contained=segs.filter(s=>s[0].t<=from+.25&&s.at(-1).t>=to-.25).length>0;
  const hasManual=strict.some(f=>f.t>=from-.25&&f.t<=to+.25&&(f.manualCheckpoint===true||(f.breakBefore===true&&f.recovered!==true)));
  const possibleGaps=gaps.filter(g=>g&&g.before>from+.15&&g.after<to-.1&&g.seconds<=1.2&&
   supportive.some(f=>f.segment===g.leftSegment&&f.end<=g.before+1e-9&&g.before-f.end<=.5)&&
   supportive.some(f=>f.segment===g.rightSegment&&f.start>=g.after-1e-9&&f.start-g.after<=.5));
  // Exactly one automatic interruption, with observed directional fragments on both sides.
  // For squat/bench, both lowering and rising must be represented by actual bar fragments.
  const allInternal=segs.slice(0,-1).filter((s,i)=>s.at(-1).t>from+.15&&segs[i+1][0].t<to-.1);
  const gap=possibleGaps[0];
  const directions=gap?supportive.filter(f=>f.segment===gap.leftSegment||f.segment===gap.rightSegment):[];
  const hasBoth=lift==='deadlift'?directions.some(f=>f.direction==='up'):directions.some(f=>f.direction==='down')&&directions.some(f=>f.direction==='up');
  const witnessSamples=poseMethod==='dual-side'?dualSideSamples(poseSamples,p.side,{preferredSide:fixedSide,baselineSamples}):poseSamples;
  const witnessed=directions.map(f=>({...f,wrist:rfWristWitness(f,p,witnessSamples)}));
  const wristSupports=gap&&witnessed.some(f=>f.segment===gap.leftSegment&&f.wrist.status==='supported')&&witnessed.some(f=>f.segment===gap.rightSegment&&f.wrist.status==='supported');
  const wristOpposed=witnessed.some(f=>f.wrist.status==='opposed');
  const eligible=overlap.length===0&&!contradictory&&!contained&&!hasManual&&possibleGaps.length===1&&allInternal.length===1&&hasBoth&&wristSupports&&!wristOpposed;
  const fragmentKeys=directions.map(f=>f.segment+':'+f.phaseIndex);
  const evidence={poseId:p.id,from,to,side:p.side,angleExcursion:p.angleExcursion,poseStart:p.descentStart,poseBottom:p.bottomAt,poseEnd:p.ascentEnd,poseClosure:p.closure??null,poseConfirmedAt:p.confirmedAt??null,sideAgreement:p.sideAgreement??null,sideEvidence:p.sideEvidence??null,sideDifferences:p.sideDifferences??null,
   barSpeed:null,officialJudgment:null};
  unresolved.push({evidence,eligible,fragmentKeys,gap,overlap,contradictory,hasManual,contained,wristSupports,wristOpposed,
   fragments:witnessed.map(f=>({segment:f.segment,phaseIndex:f.phaseIndex,direction:f.direction,start:f.start,end:f.end,observedTravel:f.travel,wrist:f.wrist}))});
 }
 const claims=new Map();for(const c of unresolved.filter(c=>c.eligible))for(const key of c.fragmentKeys)claims.set(key,(claims.get(key)??0)+1);
 for(const c of unresolved){
  const unique=c.eligible&&c.fragmentKeys.every(key=>claims.get(key)===1);
  if(unique){rows.push({...c.evidence,kind:'gap-supported-pose',gap:c.gap,fragments:c.fragments,barSpeed:null});continue;}
  // A pose-only candidate is separate, never an addition to the combined count.
  // Even static eligible bar observations are evidence of an unresolved mismatch, not absent bar.
  const observed=segs.some(s=>s.some(f=>f.t>=c.evidence.from&&f.t<=c.evidence.to));
  const kind=!observed&&!c.overlap.length&&!c.hasManual?'pose-only':'unresolved-pose';
  const reason=c.overlap.length?'overlapping-complete-bar':(c.contradictory||c.wristOpposed)?'opposing-bar-motion':c.hasManual?'manual-or-unknown-break':c.eligible?'shared-fragments':c.contained?'continuous-bar-no-match':c.gap&&!c.wristSupports?'insufficient-wrist-support':observed?'insufficient-gap-support':'bar-unavailable';
  rows.push({...c.evidence,kind,reason,barSpeed:null});
 }
 for(const p of partialPose)rows.push({kind:'partial-pose',poseId:p.id,from:rfPoseStart(p),to:p.ascentEnd,side:p.side,barSpeed:null,officialJudgment:null});
 rows.sort((a,b)=>a.from-b.from||a.to-b.to||a.kind.localeCompare(b.kind));
 const counts=Object.fromEntries(['bar-pose-agreement','bar-complete','gap-supported-pose','pose-only','unresolved-pose','partial-pose'].map(k=>[k,rows.filter(r=>r.kind===k).length]));
 return {schema:'dc-rep-fusion-v1',source,lift,poseMethod,poseStatus,counts,dualAnalysis:poseMethod==='dual-side'&&pose?{sideCounts:pose.sideCounts,primarySide:pose.primarySide,usesOriginalOtherSide:pose.usesOriginalOtherSide,bilateral:pose.bilateral,singleSide:pose.singleSide,conflicts:pose.conflicts}:null,
  barCompleteCount:complete.length,combinedCandidates:complete.length+counts['gap-supported-pose'],
  barPartialCount:bars.partialCount,poseCandidateCount:candidates.length,conflictedBarCount:rows.filter(r=>r.poseConflict===true).length,rows,
  policy:'No bar path, bar speed or missing phase is reconstructed. Gap-supported pose is a distinct candidate, not a verified bar repetition.',
  identityVerified:false,officialJudgment:null};
}
