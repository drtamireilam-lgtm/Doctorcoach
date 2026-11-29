// Offline, predeclared multi-lift evaluation. Neither a self-attestation nor
// an aggregate score establishes anatomical identity or official judging.
import {evaluateBarBenchmark,makeBarBenchmarkReference,parseBarBenchmarkReference,parseBarBenchmarkTrace} from './bar-benchmark.mjs';
import {reviewSetPhases} from './set-phase-review.mjs';
const reLifts=['squat','bench','deadlift'],reNum=Number.isFinite,reRound=n=>Math.round(n*10000)/10000,reRate=(a,b)=>b?reRound(a/b):null;
const reId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{3,64}$/.test(s);
const reSame=(a,b)=>a.recordingSha256===b.recordingSha256&&a.lift===b.lift&&Math.abs(a.duration-b.duration)<=.05;
export const RELEASE_EVALUATION_POLICY=Object.freeze({positionToleranceImageDiagonal:.02,timeToleranceSeconds:.025,cycleToleranceSeconds:.35,minimumClipsPerLift:10,minimumAthleteGroupsPerLift:3,minimumVisibleLabelsPerLift:100,minimumCyclesPerLift:20,visibleSuccess:.95,cycleRecall:.9,cyclePrecision:.95});
// Uniform midpoint plan is determined by duration alone, before predictions.
export function makeReleaseLabelPlan(meta){
 if(!meta||!reLifts.includes(meta.lift)||!(/^[a-f0-9]{64}$/.test(meta.recordingSha256))||!reNum(meta.duration)||meta.duration<=0||meta.duration>3600)throw Error('Exact local recording required');
 const n=Math.min(12,Math.max(1,Math.floor(meta.duration/.25)));
 return {schema:'dc-release-plan-v1',recordingSha256:meta.recordingSha256,lift:meta.lift,duration:meta.duration,times:Array.from({length:n},(_,i)=>Math.round((i+.5)*meta.duration/n*1000)/1000)};
}
export function makePlannedBarReference(meta,labels,attestation){
 const plan=makeReleaseLabelPlan(meta),selected=plan.times.map(t=>{
  const matches=labels.filter(r=>Math.abs(r.t-t)<=.001+1e-9);
  if(matches.length!==1)throw Error('All preselected frames must be labeled exactly once');return {...matches[0],t};
 });
 return {...makeBarBenchmarkReference(meta,selected,attestation),samplingPlan:plan.schema};
}
function reHeldOutTrace(trace){
 const first=trace.frames.findIndex(f=>f.tracked&&f.metricEligible),count=trace.frames.filter((f,i)=>f.metricEligible&&(i===first||f.manualCheckpoint)).length;
 return {trace:{...trace,frames:trace.frames.map((f,i)=>f.metricEligible&&(i===first||f.manualCheckpoint)?{...f,metricEligible:false}:f)},count};
}
function reCycles(ref,bar){
 if(ref?.schema!=='dc-cycle-reference-v1'||!reSame(ref,bar)||!reId(ref.reviewer)||ref.exhaustive!==true||!Array.isArray(ref.cycles)||ref.cycles.length>300)throw Error('Exhaustive same-source cycle reference required');
 let previous=-1;
 return ref.cycles.map(c=>{if(![c?.start,c?.bottom,c?.end].every(reNum)||c.start<0||c.start<previous||c.start>c.bottom||c.bottom>=c.end||c.end>bar.duration+.001||(bar.lift==='deadlift'?c.start!==c.bottom:c.start===c.bottom))throw Error('Invalid or overlapping reference cycles');previous=c.end;return {start:c.start,bottom:c.bottom,end:c.end};});
}
export function makeCycleReference(meta,cycles,{reviewer,exhaustive=false}={}){
 if(!meta||!reLifts.includes(meta.lift)||!(/^[a-f0-9]{64}$/.test(meta.recordingSha256))||!reNum(meta.duration)||meta.duration<=0||meta.duration>3600)throw Error('Exact local recording required');
 const ref={schema:'dc-cycle-reference-v1',lift:meta.lift,recordingSha256:meta.recordingSha256,duration:meta.duration,reviewer,exhaustive,cycles};
 return {...ref,cycles:reCycles(ref,meta)};
}
function reMatch(ref,pred,limit){
 // Match only if all required observed boundaries agree, not just total count.
 const dp=Array.from({length:ref.length+1},()=>Array.from({length:pred.length+1},()=>({n:0,cost:0,d:''})));
 for(let i=1;i<=ref.length;i++)for(let j=1;j<=pred.length;j++){
  const a=dp[i-1][j],b=dp[i][j-1];let best=a.n>b.n||a.n===b.n&&a.cost<=b.cost?{...a,d:'r'}:{...b,d:'p'};
  const errors=['start','bottom','end'].map(k=>Math.abs(ref[i-1][k]-pred[j-1][k]));
  if(errors.every(x=>x<=limit+1e-9)){const a=dp[i-1][j-1],q={n:a.n+1,cost:a.cost+errors.reduce((s,x)=>s+x,0),d:'m'};if(q.n>best.n||q.n===best.n&&q.cost<=best.cost)best=q;}
  dp[i][j]=best;
 }
 const pairs=[];let i=ref.length,j=pred.length;
 while(i&&j){const d=dp[i][j].d;if(d==='m'){pairs.push({referenceIndex:i-1,predictedIndex:j-1,errors:Object.fromEntries(['start','bottom','end'].map(k=>[k,reRound(pred[j-1][k]-ref[i-1][k])]))});i--;j--;}else if(d==='r')i--;else j--;}
 return pairs.reverse();
}
export function evaluateObservedCycles(reference,trace,{tolerance=RELEASE_EVALUATION_POLICY.cycleToleranceSeconds}={}){
 const tr=parseBarBenchmarkTrace(trace);if(!reNum(tolerance)||tolerance<=0||tolerance>.35)throw Error('Invalid cycle tolerance');
 const ref=reCycles(reference,tr),review=reviewSetPhases({lift:tr.lift,frames:tr.frames.map(f=>({...f,barX:f.x}))});
 const pred=review.rows.filter(r=>r.kind==='complete-candidate').map(r=>({start:tr.lift==='deadlift'?r.up.start:r.down.start,bottom:r.up.start,end:r.up.end}));
 const pairs=reMatch(ref,pred,tolerance);return {referenceCycles:ref.length,predictedCycles:pred.length,matched:pairs.length,missing:ref.length-pairs.length,extra:pred.length-pairs.length,recall:reRate(pairs.length,ref.length),precision:reRate(pairs.length,pred.length),pairs,partialCandidates:review.partialCount};
}
function reAggregate(rows){
 const groups=new Set(rows.map(r=>r.athleteGroup)),sum=k=>rows.reduce((n,r)=>n+(r.bar.counts[k]??0),0),cs=k=>rows.reduce((n,r)=>n+(r.cycles?.[k]??0),0);
 return {clips:rows.length,athleteGroups:groups.size,visible:sum('visible'),accurateVisible:sum('accurateVisible'),eligibleVisible:sum('eligibleVisible'),visibleSuccess:reRate(sum('accurateVisible'),sum('visible')),visibleAccuracyGivenEligible:reRate(sum('accurateVisible'),sum('eligibleVisible')),eligibleWhileObscured:sum('eligibleWhileObscured'),eligibleWhileAbsent:sum('eligibleWhileAbsent'),obscured:sum('obscured'),absent:sum('absent'),cycleReferenceClips:rows.filter(r=>r.cycles!==null).length,referenceCycles:cs('referenceCycles'),predictedCycles:cs('predictedCycles'),matchedCycles:cs('matched'),cycleRecall:reRate(cs('matched'),cs('referenceCycles')),cyclePrecision:reRate(cs('matched'),cs('predictedCycles'))};
}
/** Use an already frozen split, one unique source SHA per entry, and never
 * allow a development athlete or clip to become its own held-out evidence. */
export function evaluateReleaseSuite(suite){
 if(suite?.schema!=='dc-release-eval-suite-v1'||!Array.isArray(suite.clips)||!suite.clips.length||suite.clips.length>300||!reId(suite.protocolId))throw Error('Invalid release suite');
 const policy=RELEASE_EVALUATION_POLICY,seen=new Set(),groups=new Map(),rows=[];
 for(const c of suite.clips){
  if(!reId(c?.clipId)||!reId(c.athleteGroup)||!['development','held-out'].includes(c.split)||!['assistant-development','human-independent-self-attested'].includes(c.referenceOrigin)||c.split==='held-out'&&c.referenceOrigin!=='human-independent-self-attested')throw Error('Invalid split or reference provenance');
  // Development estimates deliberately have no independence attestation.
  const raw=c.barReference,ref=c.referenceOrigin==='assistant-development'&&raw?.schema==='dc-development-bar-reference-v1'?makeBarBenchmarkReference(raw,raw.labels,{reviewer:raw.reviewer,blind:true,preselected:true}):parseBarBenchmarkReference(raw),trace=parseBarBenchmarkTrace(c.barTrace);
  // The bar benchmark's validation wrapper is reused for its coordinate schema;
  // only the outer referenceOrigin decides whether this is held-out evidence.
  if(seen.has(c.clipId)||seen.has(ref.recordingSha256)||groups.has(c.athleteGroup)&&groups.get(c.athleteGroup)!==c.split)throw Error('Duplicate recording or athlete leakage across splits');
  seen.add(c.clipId);seen.add(ref.recordingSha256);groups.set(c.athleteGroup,c.split);
  if(c.split==='held-out'){
   const plan=makeReleaseLabelPlan(ref);
   if(raw.samplingPlan!==plan.schema||ref.labels.length!==plan.times.length||!ref.labels.every((l,i)=>Math.abs(l.t-plan.times[i])<=.001+1e-9))throw Error('Held-out references must cover the predeclared uniform plan');
  }
  const scoring=c.split==='held-out'?reHeldOutTrace(trace):{trace,count:0};
  const bar=evaluateBarBenchmark(ref,scoring.trace,{timeTolerance:policy.timeToleranceSeconds,positionTolerance:policy.positionToleranceImageDiagonal}),cycles=c.cycleReference?evaluateObservedCycles(c.cycleReference,scoring.trace):null;
  rows.push({clipId:c.clipId,athleteGroup:c.athleteGroup,split:c.split,lift:ref.lift,referenceOrigin:c.referenceOrigin,bar:{counts:bar.counts,metrics:bar.metrics,manualSeedFramesExcluded:scoring.count},cycles});
 }
 const development={},heldOut={},gates={};let passed=true;
 for(const lift of reLifts){
  development[lift]=reAggregate(rows.filter(r=>r.lift===lift&&r.split==='development'));
  const h=heldOut[lift]=reAggregate(rows.filter(r=>r.lift===lift&&r.split==='held-out'));
  gates[lift]={dataset:h.clips>=policy.minimumClipsPerLift&&h.athleteGroups>=policy.minimumAthleteGroupsPerLift&&h.visible>=policy.minimumVisibleLabelsPerLift&&h.referenceCycles>=policy.minimumCyclesPerLift&&h.cycleReferenceClips===h.clips,positions:h.visibleSuccess!==null&&h.visibleSuccess>=policy.visibleSuccess,withholding:h.obscured+h.absent>0&&h.eligibleWhileObscured+h.eligibleWhileAbsent===0,cycles:h.cycleRecall!==null&&h.cycleRecall>=policy.cycleRecall&&h.cyclePrecision!==null&&h.cyclePrecision>=policy.cyclePrecision};
  if(!Object.values(gates[lift]).every(Boolean))passed=false;
 }
 return {schema:'dc-release-eval-report-v1',protocolId:suite.protocolId,policy,development,heldOut,gates,trackingAndCycleGatesPassed:passed,releaseReady:false,unverified:['independent reviewer identity','anatomical landmark identity','device performance','coach usability','official judging'],rows};
}
