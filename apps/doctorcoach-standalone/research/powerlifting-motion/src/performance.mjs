// Review-only, projected image trajectory analysis. No automatic load/RPE prescription.
import {splitBarSegments,measureVbt} from './vbt.mjs';
export const PERFORMANCE_SCHEMA='dc-performance-review-v1';
const perfRound=(n,p=3)=>Math.round(n*10**p)/10**p;
const perfFinite=Number.isFinite;
function perfPoseAt(samples,at,sameVideo){
 if(!sameVideo||!perfFinite(at)||!Array.isArray(samples))return null;
 let nearest=null;for(const s of samples){if(!perfFinite(s?.t))continue;if(!nearest||Math.abs(s.t-at)<Math.abs(nearest.t-at))nearest=s;}
 if(!nearest||nearest.status!=='measured'||nearest.personCount!==1||Math.abs(nearest.t-at)>.12+1e-9)return null;
 const angles={};for(const k of ['leftKnee','rightKnee','leftHip','rightHip','leftElbow','rightElbow']){const n=nearest.angles?.[k];angles[k]=perfFinite(n)&&n>=0&&n<=180?n:null;}
 return {t:nearest.t,offsetSeconds:perfRound(nearest.t-at),angles,torsoLean:perfFinite(nearest.torsoLean)&&nearest.torsoLean>=0&&nearest.torsoLean<=90?nearest.torsoLean:null,projected2d:true};
}
/** Five contiguous time windows using observed sample boundaries, not interpolated positions. */
function perfWindows(seg,rep,scale){
 const points=seg.filter(p=>p.t>=rep.start-1e-9&&p.t<=rep.end+1e-9);
 if(points.length<11||Math.abs(points[0].t-rep.start)>1e-6||Math.abs(points.at(-1).t-rep.end)>1e-6||rep.end-rep.start<.5)return [];
 const indexes=[0];for(let k=1;k<5;k++){
  const target=rep.start+(rep.end-rep.start)*k/5;
  let best=0;for(let j=1;j<points.length;j++)if(Math.abs(points[j].t-target)<Math.abs(points[best].t-target))best=j;
  indexes.push(best);
 }indexes.push(points.length-1);
 const out=[];for(let i=0;i<5;i++){
  const a=points[indexes[i]],b=points[indexes[i+1]],duration=b.t-a.t;
  if(indexes[i+1]-indexes[i]<2||duration<.08-1e-9)return [];
  out.push({index:i+1,start:perfRound(a.t,6),end:perfRound(b.t,6),mid:perfRound((a.t+b.t)/2,6),duration:perfRound(duration,6),meanMps:perfRound((a.barY-b.barY)*scale/duration,4)});
 }return out;
}
/** Exploratory slowdown + reacceleration in interior windows, not evidence of injury, sticking point or fatigue. */
function perfSlowdown(windows){
 if(windows.length!==5)return null;
 let best=null;
 for(let j=1;j<=3;j++){
  const cur=windows[j],prior=Math.max(...windows.slice(0,j).map(x=>x.meanMps)),later=Math.max(...windows.slice(j+1).map(x=>x.meanMps));
  if(prior<=.05||cur.meanMps<=0||cur.duration<.12-1e-6||cur.meanMps>prior*.75||later<cur.meanMps*1.2||later-cur.meanMps<.03)continue;
  const reduction=100*(prior-cur.meanMps)/prior;
  if(!best||reduction>best.reductionPercent)best={window:cur.index,start:cur.start,end:cur.end,mid:cur.mid,meanMps:cur.meanMps,reductionPercent:perfRound(reduction,1),kind:'interior-slowdown-with-reacceleration'};
 }return best;
}
export function analyzePerformance({frames=[],candidates=[],calibration=null,reviewedIds=[],poseSamples=[],sameVideo=false,source='local-video'}={}){
 if(!['local-video','synthetic',''].includes(source)||!Array.isArray(candidates)||candidates.length>1000)throw Error('Invalid performance input');
 const segments=splitBarSegments(frames),measurement=measureVbt(candidates,calibration,reviewedIds),physicalScale=calibration?.valid===true&&perfFinite(calibration.metersPerImageHeight)&&calibration.metersPerImageHeight>0?calibration.metersPerImageHeight:null;
 const rows=measurement.rows.map(r=>{
  const seg=segments[r.segment]??[],start=seg.find(p=>Math.abs(p.t-r.start)<1e-6),end=seg.find(p=>Math.abs(p.t-r.end)<1e-6);
  const continuous=!!start&&!!end&&r.end>r.start&&Math.abs((start.barY-end.barY)-r.imageTravel)<.00001;
  const reviewed=continuous&&r.review==='user-confirmed';
  const windows=reviewed&&physicalScale!==null?perfWindows(seg,r,physicalScale):[];
  const slowdown=perfSlowdown(windows);
  const pose=sameVideo&&source==='local-video'&&continuous?{start:perfPoseAt(poseSamples,r.start,true),middle:perfPoseAt(poseSamples,(r.start+r.end)/2,true),end:perfPoseAt(poseSamples,r.end,true),slowdown:slowdown?perfPoseAt(poseSamples,slowdown.mid,true):null}:null;
  return {id:r.id,segment:r.segment,start:r.start,end:r.end,review:reviewed?'user-confirmed':'pending',continuous,
   tempo:{eccentricSeconds:continuous&&perfFinite(r.downSeconds)?r.downSeconds:null,bottomPauseSeconds:continuous&&perfFinite(r.bottomPauseSeconds)?r.bottomPauseSeconds:null,concentricSeconds:continuous?perfRound(r.end-r.start):null},
   meanVelocityMps:reviewed&&physicalScale!==null?perfRound((start.barY-end.barY)*physicalScale/(r.end-r.start)):null,velocityLossPercent:null,
   windows,peakWindowMeanMps:windows.length?Math.max(...windows.map(w=>w.meanMps)):null,slowdown,pose,
   detailReason:!continuous?'discontinuous':!reviewed?'review-required':physicalScale===null?'calibration-required':!windows.length?'insufficient-window-samples':'projected-window-estimates'};
 });
 // Only reviewed uninterrupted prefix of a segment; no compounding across unreviewed repetitions.
 const groups=[];let group=null;
 for(const row of rows){
  if(!group||group.segment!==row.segment){group={segment:row.segment,reviewedPrefix:[],totalCandidates:0,blocked:false};groups.push(group);}
  group.totalCandidates++;
  if(!perfFinite(row.meanVelocityMps)||row.meanVelocityMps<=0)group.blocked=true;
  if(!group.blocked){const fastest=Math.max(row.meanVelocityMps,...group.reviewedPrefix.map(r=>r.meanVelocityMps));row.velocityLossPercent=perfRound(100*(1-row.meanVelocityMps/fastest),1);group.reviewedPrefix.push(row);}
 }
 const summaries=groups.map(g=>{const a=g.reviewedPrefix,last=a.at(-1);return {segment:g.segment,totalCandidates:g.totalCandidates,reviewedPrefixCount:a.length,meanVelocityMps:a.length?perfRound(a.reduce((s,r)=>s+r.meanVelocityMps,0)/a.length):null,fastestMps:a.length?Math.max(...a.map(r=>r.meanVelocityMps)):null,latestPrefixLossPercent:a.length>=2?last.velocityLossPercent:null,completeReviewedPrefix:a.length===g.totalCandidates};});
 return {schema:PERFORMANCE_SCHEMA,source,independentlyValidated:false,automaticLoadAdjustment:false,rows,segments:summaries,rpePreparation:{available:false,reason:'independent-physical-measurement-and-self-reported-rpe-required',noAutomaticEstimate:true}};
}

/** Explicit artificial velocity profile for the owner demonstration; never a measurement of a lifter. */
export function syntheticPerformanceTrace(){
 const frames=[];let t=0,y=.25;
 const phase=(n,target)=>{const from=y;for(let i=0;i<n;i++){frames.push({t:perfRound(t,6),tracked:true,barY:from+(target-from)*i/n});t+=1/30;}y=target;};
 phase(18,.65);phase(6,.65);
 for(const speed of [.5,.5,.2,.45,.35])phase(6,y-speed*.2);
 phase(10,.25);
 return {frames,calibration:{valid:true,metersPerImageHeight:1,method:'synthetic-known-scale',geometryConfirmed:true,timeConfirmed:true}};
}

/** Prepare a draft input from a user-attested, aligned external sensor, never from a video projection. */
export function preparePerformanceRpe(report,sensorComparison,repId,{lastRepConfirmed=false}={}){
 const fail=reason=>({available:false,reason,velocityMps:null,automaticProfileWrite:false});
 if(report?.source!=='local-video'||!lastRepConfirmed)return fail('last-rep-confirmation-required');
 const last=report.rows?.at(-1),segment=report.segments?.find(s=>s.segment===last?.segment);
 if(!last||last.id!==repId||last.review!=='user-confirmed'||!last.continuous||!segment?.completeReviewedPrefix||last.meanVelocityMps===null)return fail('reviewed-final-candidate-required');
 if(sensorComparison?.available!==true||sensorComparison.reason!=='user-supplied-sensor-comparison')return fail('aligned-external-sensor-required');
 const row=sensorComparison.rows?.find(r=>r.id===last.id&&r.status==='matched');
 if(!row||!perfFinite(row.sensorMps)||row.sensorMps<=0||row.sensorMps>4||![row.startOffsetSeconds,row.endOffsetSeconds].every(n=>perfFinite(n)&&Math.abs(n)<=.12))return fail('aligned-external-sensor-required');
 return {available:true,reason:'user-attested-external-sensor-draft',velocityMps:row.sensorMps,source:'user-supplied-external-reference',automaticProfileWrite:false,independentlyValidated:false};
}
