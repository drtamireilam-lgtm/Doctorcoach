import {splitBarSegments,detectVbtCandidates} from './vbt.mjs';
import {analyzeDeadliftCoreReversal} from './pose-motion.mjs';
const dhFinite=Number.isFinite,dhRound=n=>Math.round(n*1000)/1000;
const dhTime=(a,b)=>Math.abs(a-b);
const dhOverlap=(a,b)=>Math.max(0,Math.min(a.top,b.top)-Math.max(a.start,b.start));
const dhCompatible=(a,b)=>dhTime(a.top,b.top)<=.5+1e-9&&dhOverlap(a,b)>=.2-1e-9;
const dhBodyCompatible=(a,b)=>dhOverlap(a,b)>=.2-1e-9&&dhOverlap(a,b)>=.5*Math.min(a.top-a.start,b.top-b.start)-1e-9;
const dhRelated=(a,b)=>dhTime(a.top,b.top)<=.5+1e-9||dhOverlap(a,b)>=.15-1e-9;
const dhValid=r=>r&&[r.start,r.top].every(dhFinite)&&r.start>=0&&r.top>r.start;
const dhBody=(r,method)=>({method,id:r.id,start:r.ascentStart,top:r.upperAt,lower:r.loweringConfirmedAt??null,side:r.side,wristObserved:r.wristObserved??null,wristTotal:r.wristTotal??null});
/** Measured, eligible image bar trace, ascent with substantial observed lowering; no stability or lockout claim. */
export function detectTrackedBarReversals(frames,source){
 if(source!=='local-video'||!Array.isArray(frames)||!frames.length)return [];
 const strict=frames.map(f=>({...f,metricEligible:f.metricEligible===true})),segments=splitBarSegments(strict),ascents=detectVbtCandidates(strict),out=[];
 for(const [index,a] of ascents.entries()){
  const seg=segments[a.segment],top=seg.findIndex(p=>p.t===a.end),next=ascents[index+1];
  if(top<0)continue;const limit=next?.segment===a.segment?next.start:Infinity;
  const lower=seg.slice(top+1).find(p=>p.t<=limit&&p.t-a.end>=.25-1e-9&&p.t-a.end<=8&&p.barY-seg[top].barY>=Math.max(.04,.45*a.imageTravel));
  if(lower)out.push({method:'bar-reversal',id:'bar-reversal-'+(out.length+1),start:a.start,top:a.end,lower:lower.t,imageTravel:a.imageTravel,segment:a.segment,officialJudgment:null});
 }
 return out;
}
/** Group overlapping observations, require every pair in a group to agree, never sum methods. */
export function reconcileDeadliftBody(raw,instant,anchors){
 const rows=[...raw,...instant,...anchors].filter(dhValid).sort((a,b)=>a.start-b.start||a.top-b.top);
 if(rows.length>900)throw Error('Too many observations');
 const visited=new Set(),groups=[],conflicts=[];
 for(let i=0;i<rows.length;i++){
  if(visited.has(i))continue;const indices=[i];visited.add(i);
  for(let j=0;j<indices.length;j++)for(let k=0;k<rows.length;k++)if(!visited.has(k)&&dhRelated(rows[indices[j]],rows[k])){visited.add(k);indices.push(k);}
  const members=indices.map(j=>rows[j]);const unique=new Set(members.map(r=>r.method)).size===members.length,sides=new Set(members.map(r=>r.side)).size===1,compatible=members.every((r,j)=>members.slice(j+1).every(q=>dhBodyCompatible(r,q)));
  if(!unique||!sides||!compatible){conflicts.push({reason:'ambiguous-overlap',members});continue;}
  const representative=members.find(r=>r.method==='continuous-wrist')??members.find(r=>r.method==='raw')??members[0];
  groups.push({id:'body-review-'+(groups.length+1),start:representative.start,top:representative.top,lower:representative.lower,side:representative.side,methods:members.map(r=>r.method),timingDisagreement:members.some((r,j)=>members.slice(j+1).some(q=>!dhCompatible(r,q))),members,kind:'body-review',officialJudgment:null});
 }
 return {groups:groups.sort((a,b)=>a.top-b.top),conflicts};
}
/** Fusion is for review only. Core-only body observations require a distinct eligible bar match. */
export function buildDeadliftHybrid({source,poseFull,barFull,poseSamples,frames,width,height,rawRows,reversal}={}){
 if(source!=='local-video'||!poseFull||!reversal||!Array.isArray(rawRows)||rawRows.length>300||!Array.isArray(poseSamples)||reversal.events.length>300)return null;
 const raw=rawRows.filter(r=>r.kind==='pose-ascent-candidate').map(r=>({method:'raw',id:r.id,start:r.bottomAt,top:r.ascentEnd,lower:null,side:r.side}));
 const continuous=reversal.events.map(r=>dhBody(r,'continuous-wrist')),a=analyzeDeadliftCoreReversal(poseSamples,{width,height},true),c=analyzeDeadliftCoreReversal(poseSamples,{width,height});
 const anchors=a.events.map(r=>dhBody(r,'wrist-anchors')),core=c.events.map(r=>dhBody(r,'core-only'));
 // Only genuinely additional sparse-visibility anchors are used in grouping. The
 // existing continuous-wrist detector is retained when both windows match.
 const extra=anchors.filter(r=>r.wristObserved<r.wristTotal&&!continuous.some(q=>dhBodyCompatible(q,r)));
 const body=reconcileDeadliftBody(raw,continuous,extra),supported=r=>r.methods.some(m=>m==='continuous-wrist'||m==='wrist-anchors'),bodySupportedCount=body.groups.filter(supported).length,tracked=Array.isArray(frames)&&frames.length<=18000&&frames.every((f,i)=>Number.isFinite(f?.t)&&f.t>=0&&(i===0||f.t>frames[i-1].t))?detectTrackedBarReversals(frames,source):[],bar=tracked.length<=300?tracked:[];
 const coreAvailable=core.filter(r=>!body.groups.some(q=>dhRelated(q,r))&&!body.conflicts.some(q=>q.members.some(x=>dhRelated(x,r))));
 const options=[...body.groups.filter(r=>!r.timingDisagreement).map(r=>({...r,origin:supported(r)?'body':'raw-only'})),...coreAvailable.map(r=>({...r,origin:'core'}))],edges=[];
 for(const [i,p] of options.entries())for(const [j,b] of bar.entries())if(dhCompatible(p,b)&&(p.lower===null||dhTime(p.lower,b.lower)<=.9+1e-9))edges.push([i,j]);
 const paired=[],usedBar=new Set(),rescuedCore=new Set(),rescuedRaw=new Set(),degreesA=new Map(),degreesB=new Map();for(const [i,j] of edges){degreesA.set(i,(degreesA.get(i)??0)+1);degreesB.set(j,(degreesB.get(j)??0)+1);}
 for(const [i,j] of edges){if(degreesA.get(i)!==1||degreesB.get(j)!==1)continue;const p=options[i],b=bar[j];usedBar.add(j);if(p.origin==='core')rescuedCore.add(p.id);if(p.origin==='raw-only')rescuedRaw.add(p.id);
  paired.push({kind:p.origin==='core'?'bar-supported-core':p.origin==='raw-only'?'bar-supported-raw':'body-bar-agreement',body:p,bar:b,upperDifferenceSeconds:dhRound(b.top-p.top),officialJudgment:null});
 }
 const bodyOnly=body.groups.filter(r=>!paired.some(p=>p.body.origin!=='core'&&p.body.id===r.id));
 return {schema:'dc-deadlift-hybrid-review-v1',bodyReviewCount:body.groups.length,bodySupportedCount,rawOnlyCount:body.groups.length-bodySupportedCount,bodyTimingDisagreements:body.groups.filter(r=>r.timingDisagreement).length,hybridReviewCount:bodySupportedCount+(barFull?rescuedCore.size+rescuedRaw.size:0),pairedCount:barFull?paired.length:0,bodyGroups:body.groups,bodyOnly:barFull?bodyOnly:body.groups,conflicts:body.conflicts,coreOnly:coreAvailable.filter(r=>!barFull||!rescuedCore.has(r.id)),paired:barFull?paired:[],partialBarPairs:barFull?[]:paired,barOnly:barFull?bar.filter((_,i)=>!usedBar.has(i)):[],partialBarOnly:barFull?[]:bar.filter((_,i)=>!usedBar.has(i)),barScanFull:barFull===true,barComparisonWithheld:tracked.length>300,ambiguousPairEdges:edges.filter(([i,j])=>degreesA.get(i)!==1||degreesB.get(j)!==1).length,countsAreReviewCandidates:true,independentlyValidated:false,physicalBarMeasurement:null,officialJudgment:null,automaticLoadAdjustment:false};
}
