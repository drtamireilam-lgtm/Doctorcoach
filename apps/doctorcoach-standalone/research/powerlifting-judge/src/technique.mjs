import {summarizeBarCoverage} from './bar-coverage.mjs';
import {buildDeadliftHybrid} from './deadlift-hybrid.mjs';
import {analyzeDeadliftReversal} from './pose-motion.mjs';
import {refinePoseEvent,observedTechniqueSeries} from './technique-validation.mjs';
// Projected evidence and user-attested timestamp comparison, not automatic technique grading.
const teFinite=Number.isFinite,teRound=n=>Math.round(n*1000)/1000;
export const TECH_REFERENCE_SCHEMA='dc-technique-reference-v1';
export const TECH_FINDINGS={squat:['depth-below','depth-not-below','uncertain'],bench:['still-seen','still-not-seen','uncertain'],deadlift:['extension-seen','extension-not-seen','uncertain']};
const teDigest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const teAngle=n=>teFinite(n)&&n>=0&&n<=180?n:null;
function teTiming(rows,duration){
 if(!Array.isArray(rows)||rows.length>18000||!rows.length)return {full:false,samples:0,start:null,end:null};
 let last=-1,maxGap=0;for(const r of rows){if(!teFinite(r?.t)||r.t<0||r.t<=last||r.t>duration+.05)return {full:false,samples:0,start:null,end:null};if(last>=0)maxGap=Math.max(maxGap,r.t-last);last=r.t;}
 // Whole-recording comparison only. Gaps remain gaps and may cause missed candidates.
 return {full:rows.length>=4&&rows[0].t<=.25&&last>=duration-.45&&maxGap<=.35+1e-9,samples:rows.length,start:rows[0].t,end:last};
}
export function validateTechniqueReference(data){
 if(data?.schema!==TECH_REFERENCE_SCHEMA||!Object.hasOwn(TECH_FINDINGS,data.lift)||!teDigest(data.recordingSha256)||!teFinite(data.duration)||data.duration<=0||data.duration>3600||!Array.isArray(data.events)||data.events.length>300)throw Error('Invalid technique reference');
 let last=-1;const events=data.events.map(e=>{if(!teFinite(e?.t)||e.t<0||e.t>data.duration+.001||e.t<=last||!TECH_FINDINGS[data.lift].includes(e.finding))throw Error('Invalid technique reference event');last=e.t;return {t:e.t,finding:e.finding};});
 return {schema:TECH_REFERENCE_SCHEMA,lift:data.lift,recordingSha256:data.recordingSha256,duration:data.duration,events};
}
/** Each predicted event belongs to one evidence method. The two counts are never combined. */
export function buildTechniqueEvidence({motion,source='',poseSource='',poseSamples=[],frames=[],duration,width,height,recordingSha256=null}={}){
 const empty={schema:'dc-technique-evidence-v1',source,lift:motion?.lift??null,recordingSha256:teDigest(recordingSha256)?recordingSha256:null,duration:teFinite(duration)?duration:null,methods:{pose:{events:[],full:false,samples:0},bar:{events:[],full:false,samples:0},'pose-refined':{events:[],full:false,samples:0},'deadlift-reversal':{events:[],full:false,samples:0}},deadliftReversal:null,deadliftHybrid:null,barCoverage:null,series:null,quality:null,partialPose:0,partialBar:0,officialJudgment:null,loadRecommendation:null,independentlyValidated:false};
 if(source!=='local-video'||motion?.source!=='local-video'||!Object.hasOwn(TECH_FINDINGS,motion.lift)||!teFinite(duration)||duration<=0||duration>3600)return empty;
 const lift=motion.lift,poseTiming=poseSource==='local-model'?teTiming(poseSamples,duration):teTiming([],duration),barTiming=teTiming(frames,duration);
 if(Array.isArray(frames)&&frames.some(f=>f?.manualCheckpoint===true))barTiming.full=false;
 const inTime=t=>teFinite(t)&&t>=0&&t<=duration+.001;
 const pose=poseSource==='local-model'&&poseTiming.samples?motion.poseMotion:null;
 const poseEvents=[],refinedEvents=[];for(const r of pose?.rows??[]){if(r.kind==='pose-partial-extension'||!['left','right'].includes(r.side))continue;
  const at=lift==='deadlift'?r.ascentEnd:r.bottomAt;if(!inTime(at))continue;
  const q=poseSamples.find(s=>Math.abs(s.t-at)<.001&&s.status==='measured'&&s.personCount===1);if(!q)continue;
  const side=r.side,angles=lift==='bench'?{elbow:teAngle(q.angles?.[side+'Elbow'])}:{knee:teAngle(q.angles?.[side+'Knee']),hip:teAngle(q.angles?.[side+'Hip'])};
  if(Object.values(angles).some(v=>v===null))continue;
  const px=lift==='squat'&&teFinite(q.depthProxy?.[side])&&Math.abs(q.depthProxy[side])<=100?q.depthProxy[side]:null;
  poseEvents.push({id:r.id,t:at,side,angles,hipKneeCenterDifferencePercent: px,torsoLean:teFinite(q.torsoLean)&&q.torsoLean>=0&&q.torsoLean<=90?q.torsoLean:null,lowerStillSeconds:null,officialJudgment:null});
  const refined=refinePoseEvent(r,poseSamples,lift,{width,height});if(refined&&inTime(refined.t)&&inTime(refined.confirmationAt))refinedEvents.push({id:r.id,side,...refined,officialJudgment:null});
 }
 const barEvents=[];if(barTiming.samples)for(const r of motion.rows??[]){if(r.kind!=='closed-motion-candidate')continue;const at=lift==='deadlift'?r.ascentEnd:r.bottomEnter;if(!inTime(at))continue;
  barEvents.push({id:r.id,t:at,side:null,angles:null,hipKneeCenterDifferencePercent:null,torsoLean:null,lowerStillSeconds:lift==='bench'&&teFinite(r.bottomStillSeconds)&&r.bottomStillSeconds>=0?r.bottomStillSeconds:null,officialJudgment:null});
 }
 const reversal=lift==='deadlift'&&poseTiming.full&&pose&&teFinite(width)&&teFinite(height)&&width>=16&&height>=16?analyzeDeadliftReversal(poseSamples,{width,height}):null;
 const reversalEvents=(reversal?.events??[]).map(r=>({...r,t:r.upperAt}));
 // Actual independently tracked bar events, only from a complete bar scan.
 // Projected wrist movement is never called a measured bar trajectory.
 const barComparable=!!reversal&&barTiming.full&&reversalEvents.length<=300&&barEvents.length<=300;
 const barPairs=barComparable?matchTechniqueEvents(reversalEvents,barEvents.slice().sort((a,b)=>a.t-b.t),.35):[];
 const deadliftReversal=reversal?{...reversal,barComparisonAvailable:barComparable,barPairs}:null;
 const deadliftHybrid=reversal?buildDeadliftHybrid({source,poseFull:poseTiming.full,barFull:barTiming.full,poseSamples,frames,width,height,rawRows:(pose.rows??[]).filter(r=>poseEvents.some(e=>e.id===r.id)),reversal}):null;
 return {...empty,eventDefinition:lift==='deadlift'?'observed-end-of-ascent':'observed-lower-point (pose minimum angle indicator; bar lower-band entry)',methods:{pose:{...poseTiming,events:poseEvents.sort((a,b)=>a.t-b.t)},bar:{...barTiming,events:barEvents.sort((a,b)=>a.t-b.t)},'pose-refined':{...poseTiming,full:poseTiming.full&&teFinite(width)&&teFinite(height)&&width>=16&&height>=16,events:refinedEvents.sort((a,b)=>a.t-b.t)},'deadlift-reversal':{...poseTiming,full:!!reversal,events:reversalEvents}},deadliftReversal,deadliftHybrid,barCoverage:summarizeBarCoverage(frames,duration),quality:pose?{side:pose.side,total:pose.total,observed:pose.observed,longestSeconds:pose.longestSeconds,runs:pose.runs}:null,series:poseTiming.full&&pose?observedTechniqueSeries(pose,poseSamples,lift,{width,height}):null,partialPose:pose?.partialCandidates??0,partialBar:motion.partialCandidates??0};
}
// Ordered one-to-one matching: maximize count, then minimize total absolute timing error.
export function matchTechniqueEvents(ref,pred,tolerance){
 const n=ref.length,m=pred.length,dp=Array.from({length:n+1},()=>Array.from({length:m+1},()=>({n:0,cost:0,d:''})));
 for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){
  const a=dp[i-1][j],b=dp[i][j-1];let best=a.n>b.n||a.n===b.n&&a.cost<=b.cost?{...a,d:'r'}:{...b,d:'p'};
  const delta=Math.abs(pred[j-1].t-ref[i-1].t);if(delta<=tolerance+1e-9){const q=dp[i-1][j-1],v={n:q.n+1,cost:q.cost+delta,d:'m'};if(v.n>best.n||v.n===best.n&&v.cost<=best.cost)best=v;}dp[i][j]=best;
 }
 const pairs=[];let i=n,j=m;while(i&&j){const d=dp[i][j].d;if(d==='m'){pairs.push({referenceTime:ref[i-1].t,predictedTime:pred[j-1].t,predictedId:pred[j-1].id,errorSeconds:teRound(pred[j-1].t-ref[i-1].t)});i--;j--;}else if(d==='r')i--;else j--;}
 return pairs.reverse();
}
export function compareTechniqueReference(evidence,reference,{method='pose',blinded=false,exhaustive=false,tolerance=.35}={}){
 const fail=reason=>({available:false,reason,method,independentlyValidated:false});
 if(!blinded||!exhaustive)return fail('attestations-required');
 let ref;try{ref=validateTechniqueReference(reference);}catch{return fail('invalid-reference');}
 if(evidence?.source!=='local-video'||!teDigest(evidence.recordingSha256)||ref.recordingSha256!==evidence.recordingSha256||ref.lift!==evidence.lift||!teFinite(evidence.duration)||Math.abs(ref.duration-evidence.duration)>.05)return fail('recording-mismatch');
 if(!['pose','bar','pose-refined','deadlift-reversal'].includes(method)||method==='deadlift-reversal'&&evidence.lift!=='deadlift'||!teFinite(tolerance)||tolerance<=0||tolerance>.35)return fail('invalid-comparison');
 const model=evidence.methods?.[method];if(!model?.full||!Array.isArray(model.events)||model.events.length>300)return fail('full-recording-scan-required');
 if(model.events.some((e,i)=>!teFinite(e.t)||e.t<0||e.t>ref.duration+.001||i&&e.t<=model.events[i-1].t))return fail('invalid-model-timing');
 const pairs=matchTechniqueEvents(ref.events,model.events,tolerance),matched=pairs.length,missing=ref.events.length-matched,extra=model.events.length-matched;
 return {available:true,method,toleranceSeconds:tolerance,referenceEvents:ref.events.length,predictedEvents:model.events.length,matched,missing,extra,matchRateReference:ref.events.length?teRound(matched/ref.events.length):null,matchRatePredicted:model.events.length?teRound(matched/model.events.length):null,meanAbsoluteSeconds:matched?teRound(pairs.reduce((a,p)=>a+Math.abs(p.errorSeconds),0)/matched):null,pairs,independentlyValidated:false,scope:'user-attested-event-timing; not technique classification'};
}
