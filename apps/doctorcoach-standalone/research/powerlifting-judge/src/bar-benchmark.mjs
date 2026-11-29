// Local, blinded landmark benchmark. Coverage alone is not accuracy.
const bbFinite=Number.isFinite,bbRound=n=>Math.round(n*10000)/10000;
const bbPoint=(x,y)=>[x,y].every(n=>bbFinite(n)&&n>=0&&n<=1);
const bbMetadata=m=>m&&/^[a-f0-9]{64}$/.test(m.recordingSha256)&&['squat','bench','deadlift'].includes(m.lift)&&bbFinite(m.duration)&&m.duration>0&&m.duration<=3600&&[m.width,m.height].every(n=>Number.isInteger(n)&&n>=16&&n<=16384);
const bbTime=(t,m)=>bbFinite(t)&&t>=0&&t<=m.duration+.001;
const bbRate=(n,d)=>d?bbRound(n/d):null;
function bbOrdered(rows,m,max){if(!Array.isArray(rows)||rows.length>max||rows.some((r,i)=>!r||!bbTime(r.t,m)||(i>0&&r.t<=rows[i-1].t)))throw Error('Invalid or duplicate timestamps');}
/** Coordinates must refer to the same visually defined hub, not the plate edge or bar centreline. */
export function makeBarBenchmarkReference(meta,labels,{reviewer,blind,preselected}={}){
 if(!bbMetadata(meta)||!(/^[A-Za-z0-9_-]{3,24}$/.test(reviewer??''))||blind!==true||preselected!==true)throw Error('Exact clip and independent sampling attestations required');
 bbOrdered(labels,meta,5000);if(!labels.length)throw Error('No reference labels');
 const rows=labels.map(r=>{if(!['visible','obscured','absent','uncertain'].includes(r.visibility)|| (r.visibility==='visible'&&!bbPoint(r.x,r.y)))throw Error('Invalid reference landmark');return {t:r.t,visibility:r.visibility,x:r.visibility==='visible'?r.x:null,y:r.visibility==='visible'?r.y:null};});
 return {schema:'dc-bar-benchmark-reference-v1',...bbClip(meta),landmark:'same-visible-hub',reviewer,blind:true,preselected:true,labels:rows};
}
function bbClip(m){return {recordingSha256:m.recordingSha256,lift:m.lift,duration:m.duration,width:m.width,height:m.height};}
export function parseBarBenchmarkReference(raw){if(raw?.schema!=='dc-bar-benchmark-reference-v1'||raw.landmark!=='same-visible-hub')throw Error('Wrong reference schema');return makeBarBenchmarkReference(raw,raw.labels,raw);}
export function makeBarBenchmarkTrace(meta,frames){
 if(!bbMetadata(meta))throw Error('Exact local clip required');bbOrdered(frames,meta,18000);
 const rows=frames.map(f=>{if(typeof f.tracked!=='boolean'||typeof f.metricEligible!=='boolean'||(f.tracked&&!bbPoint(f.x,f.barY))||(!f.tracked&&f.metricEligible))throw Error('Invalid tracker observation');return {t:f.t,tracked:f.tracked,metricEligible:f.metricEligible,x:f.tracked?f.x:null,barY:f.tracked?f.barY:null,manualCheckpoint:f.manualCheckpoint===true,recovered:f.recovered===true,breakBefore:f.breakBefore===true,seedMethod:typeof f.seedMethod==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(f.seedMethod)?f.seedMethod:null,memoryRecovery:f.tracked===true&&f.metricEligible===true&&f.recovered===true&&f.memoryRecovery===true,poseAgreement:f.tracked===true&&f.metricEligible===true&&f.recovered===true&&f.memoryRecovery===true&&['supported','opposed','conflicting','inconclusive','unavailable'].includes(f.poseAgreement)?f.poseAgreement:null,transform:f.tracked&&f.metricEligible&&f.transform&&[f.transform.angle,f.transform.sx,f.transform.sy].every(Number.isFinite)&&f.transform.angle>=-180&&f.transform.angle<180&&f.transform.sx>=.65&&f.transform.sx<=1.2&&f.transform.sy>=.65&&f.transform.sy<=1.2?{angle:f.transform.angle,sx:f.transform.sx,sy:f.transform.sy}:null};});
 return {schema:'dc-bar-benchmark-trace-v1',...bbClip(meta),frames:rows};
}
export function parseBarBenchmarkTrace(raw){if(raw?.schema!=='dc-bar-benchmark-trace-v1')throw Error('Wrong trace schema');return makeBarBenchmarkTrace(raw,raw.frames);}
/** Match only unique mutual nearest observations. No interpolation or reuse. */
function bbNearest(rows,t,limit){let lo=0,hi=rows.length;while(lo<hi){const m=(lo+hi)>>1;if(rows[m].t<t)lo=m+1;else hi=m;}const a=lo>0?lo-1:-1,b=lo<rows.length?lo:-1,da=a<0?Infinity:Math.abs(rows[a].t-t),db=b<0?Infinity:Math.abs(rows[b].t-t);if(Math.min(da,db)>limit+1e-9||Math.abs(da-db)<=1e-7)return -1;return da<db?a:b;}
export function evaluateBarBenchmark(reference,trace,{timeTolerance=.025,positionTolerance=.02}={}){
 const ref=parseBarBenchmarkReference(reference),tr=parseBarBenchmarkTrace(trace);
 if(ref.recordingSha256!==tr.recordingSha256||ref.lift!==tr.lift||ref.width!==tr.width||ref.height!==tr.height||Math.abs(ref.duration-tr.duration)>.05)throw Error('Reference and trace are not the same recording');
 if(!bbFinite(timeTolerance)||timeTolerance<=0||timeTolerance>.05||!bbFinite(positionTolerance)||positionTolerance<=0||positionTolerance>.1)throw Error('Invalid benchmark thresholds');
 const counts={visible:0,obscured:0,absent:0,uncertain:0,matchedVisible:0,eligibleVisible:0,accurateVisible:0,inaccurateVisible:0,unavailableVisible:0,unmatchedVisible:0,provisionalVisible:0,eligibleWhileObscured:0,eligibleWhileAbsent:0,unmatchedObscured:0,unmatchedAbsent:0,recoveredEligibleVisible:0,recoveredAccurateVisible:0,manualCheckpointLabels:0};const errors=[],details=[];const diagonal=Math.hypot(ref.width,ref.height);
 for(const [i,label] of ref.labels.entries()){
  counts[label.visibility]++;if(label.visibility==='uncertain'){details.push({t:label.t,visibility:label.visibility,result:'excluded-uncertain'});continue;}
  const j=bbNearest(tr.frames,label.t,timeTolerance),f=j>=0&&bbNearest(ref.labels,tr.frames[j].t,timeTolerance)===i?tr.frames[j]:null;
  const eligible=!!(f?.tracked&&f.metricEligible),row={t:label.t,visibility:label.visibility,matchedTime:f?.t??null,eligible,manualCheckpoint:f?.manualCheckpoint??false,recovered:f?.recovered??false,errorImageDiagonal:null,result:''};
  if(f?.manualCheckpoint)counts.manualCheckpointLabels++;
  if(label.visibility==='visible'){
   if(f)counts.matchedVisible++;
   if(eligible){const e=Math.hypot((f.x-label.x)*ref.width,(f.barY-label.y)*ref.height)/diagonal;errors.push(e);counts.eligibleVisible++;row.errorImageDiagonal=bbRound(e);const accurate=e<=positionTolerance+1e-9;counts[accurate?'accurateVisible':'inaccurateVisible']++;row.result=accurate?'within-tolerance':'outside-tolerance';if(f.recovered){counts.recoveredEligibleVisible++;if(accurate)counts.recoveredAccurateVisible++;}}
   else{counts.unavailableVisible++;if(!f)counts.unmatchedVisible++;if(f?.tracked)counts.provisionalVisible++;row.result=!f?'no-unique-frame-match':f.tracked?'provisional':'withheld';}
  }else{if(!f)counts[label.visibility==='obscured'?'unmatchedObscured':'unmatchedAbsent']++;if(eligible)counts[label.visibility==='obscured'?'eligibleWhileObscured':'eligibleWhileAbsent']++;row.result=eligible?'eligible-without-visible-target':f?'withheld':'no-unique-frame-match';}
  details.push(row);
 }
 const sorted=errors.slice().sort((a,b)=>a-b),median=sorted.length?(sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2:null;
 return {schema:'dc-bar-benchmark-report-v1',...bbClip(ref),reviewer:ref.reviewer,thresholds:{timeToleranceSeconds:timeTolerance,positionToleranceImageDiagonal:positionTolerance},traceSummary:{samples:tr.frames.length,manualCheckpoints:tr.frames.filter(f=>f.manualCheckpoint).length,automaticReacquisitions:tr.frames.filter(f=>f.recovered).length},counts,metrics:{visibleAvailability:bbRate(counts.eligibleVisible,counts.visible),visibleAccuracyGivenEligible:bbRate(counts.accurateVisible,counts.eligibleVisible),visibleSuccess:bbRate(counts.accurateVisible,counts.visible),meanPositionErrorImageDiagonal:errors.length?bbRound(errors.reduce((s,x)=>s+x,0)/errors.length):null,medianPositionErrorImageDiagonal:median===null?null:bbRound(median),p95PositionErrorImageDiagonal:sorted.length?bbRound(sorted[Math.ceil(sorted.length*.95)-1]):null,eligibleWhileObscuredRate:bbRate(counts.eligibleWhileObscured,counts.obscured),eligibleWhileAbsentRate:bbRate(counts.eligibleWhileAbsent,counts.absent)},details,reviewerIndependenceSelfAttested:true,identityVerified:false,independentlyValidated:false,officialJudgment:null,automaticLoadAdjustment:false};
}
