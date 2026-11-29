// Evidence inventory for a single local video. Interval duration is counted only
// between consecutive eligible observations, never across skipped/unknown frames.
const bcRound=x=>Math.round(x*1000)/1000;
export function summarizeBarCoverage(frames,duration){
 if(!Array.isArray(frames)||frames.length>18000||!Number.isFinite(duration)||duration<=0||duration>3600)return null;
 const eligible=f=>f?.tracked===true&&f.metricEligible===true&&Number.isFinite(f.barY)&&f.barY>=0&&f.barY<=1&&Number.isFinite(f.x)&&f.x>=0&&f.x<=1;
 const runs=[],gaps=[];let prior=null,run=null,measured=0,provisional=0,missing=0,restarts=0,covered=0;
 for(const f of frames){
  if(!Number.isFinite(f?.t)||f.t<0||f.t>duration+.05||(prior&&f.t<=prior.t))return null;
  const good=f.t<=duration&&eligible(f);if(good)measured++;else if(f.tracked===true)provisional++;else missing++;
  if(f.manualCheckpoint===true)restarts++;
  const connected=run&&good&&f.breakBefore!==true&&f.manualCheckpoint!==true&&prior&&f.t-prior.t<=.12+1e-9;
  if(good){if(!connected){run={start:f.t,end:f.t,samples:1,manualCheckpoint:f.manualCheckpoint===true};runs.push(run);}else{covered+=Math.min(duration,f.t)-Math.min(duration,prior.t);run.end=f.t;run.samples++;}}else run=null;
  prior=f;
 }
 let end=0;for(const r of runs){if(r.start>end+1e-9)gaps.push({start:bcRound(end),end:bcRound(Math.min(duration,r.start))});end=Math.max(end,r.end);}if(end<duration)gaps.push({start:bcRound(end),end:bcRound(duration)});
 return {schema:'dc-bar-coverage-v1',duration:bcRound(duration),samples:frames.length,measured,provisional,missing,manualCheckpoints:restarts,observedSeconds:bcRound(covered),unobservedSeconds:bcRound(Math.max(0,duration-covered)),coveragePercent:bcRound(100*covered/duration),runs:runs.map(r=>({...r,start:bcRound(r.start),end:bcRound(r.end)})),gaps,identityVerified:false,automaticLoadAdjustment:false};
}
