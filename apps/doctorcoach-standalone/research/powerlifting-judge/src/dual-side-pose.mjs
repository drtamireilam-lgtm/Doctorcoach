import {analyzeContinuousPoseMotion,describePoseMotionObservation} from './pose-motion.mjs';
const dsClosed=r=>r.kind==='pose-cycle-candidate'||r.kind==='pose-ascent-candidate';
const dsStart=r=>r.descentStart??r.bottomAt;
const dsOverlap=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
const dsRound=n=>Math.round(n*1000)/1000;
const dsEvidence=r=>({side:r.side,descentStart:r.descentStart,bottomAt:r.bottomAt,ascentEnd:r.ascentEnd,angleExcursion:r.angleExcursion,projectedTravel:r.projectedTravel,closure:r.closure,confirmedAt:r.confirmedAt});
const dsMaybe=(a,b)=>{
 const o=dsOverlap(dsStart(a),a.ascentEnd,dsStart(b),b.ascentEnd),short=Math.min(a.ascentEnd-dsStart(a),b.ascentEnd-dsStart(b));
 return o>=Math.max(.18,.25*short)||(Math.abs(a.bottomAt-b.bottomAt)<=.3&&Math.abs(a.ascentEnd-b.ascentEnd)<=.35);
};
const dsMatches=(a,b,lift)=>Math.abs(a.bottomAt-b.bottomAt)<=.45&&Math.abs(a.ascentEnd-b.ascentEnd)<=.45&&
 (lift==='deadlift'||Math.abs(a.descentStart-b.descentStart)<=.65)&&dsOverlap(a.bottomAt,a.ascentEnd,b.bottomAt,b.ascentEnd)>=.15;
const dsAmbiguous=s=>s?.personCount>1||s?.status==='ambiguous';
/** Two independent side streams. For adaptive/crop scans, only the selected
 * side may use recovered measurements; the other uses the original 5 Hz scan.
 * Any actually observed multi-person frame remains an explicit barrier. */
export function dualSideSamples(samples,side,{preferredSide=null,baselineSamples=null}={}){
 if(!['left','right'].includes(side))throw Error('Invalid side');
 const isAdapted=s=>['retry','midpoint','crop'].includes(s.scanKind);
 if(baselineSamples&&preferredSide&&side!==preferredSide){
  const copy=baselineSamples.slice();
  for(const s of samples.filter(dsAmbiguous)){
   const i=copy.findIndex(x=>Math.abs(x.t-s.t)<=.008+1e-9);
   if(i>=0)copy[i]=s;else copy.push(s);
  }
  return copy.sort((a,b)=>a.t-b.t);
 }
 return samples.map(s=>isAdapted(s)&&!dsAmbiguous(s)&&(s.validatedSide??preferredSide)!==side?{t:s.t,status:'low-confidence',personCount:s.personCount,points:[],angles:{}}:s);
}
function dsOpposed(row,samples,lift,side,dims){
 const observed=samples.map(s=>({t:s.t,o:describePoseMotionObservation(s,lift,side,dims)}));
 const contrary=(from,to,sign)=>{
  if(!Number.isFinite(from)||to-from<.35)return false;
  const first=observed.reduce((a,v)=>Math.abs(v.t-from)<Math.abs((a?.t??Infinity)-from)?v:a,null);
  const last=observed.reduce((a,v)=>Math.abs(v.t-to)<Math.abs((a?.t??Infinity)-to)?v:a,null);
  if(!first?.o||!last?.o||Math.abs(first.t-from)>.16||Math.abs(last.t-to)>.16||last.t<=first.t)return false;
  const run=observed.filter(s=>s.t>=first.t&&s.t<=last.t);
  if(run.some((s,i)=>!s.o||(i&&s.t-run[i-1].t>.25+1e-9)))return false;
  return sign*(last.o.value-first.o.value)<-15&&sign*(first.o.position-last.o.position)<-.025;
 };
 return contrary(row.bottomAt,row.ascentEnd,1)||(lift!=='deadlift'&&contrary(row.descentStart,row.bottomAt,-1));
}
/** Conservative bipartite overlap components. A many-to-one or mistimed
 * overlapping group is unresolved, not multiple repetitions. */
export function reconcileDualPoseEvents(left,right,lift,preferredSide,{opposed=()=>false}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!['left','right'].includes(preferredSide))throw Error('Invalid bilateral inputs');
 const nodes=[...left.filter(dsClosed).map(r=>({...r,side:'left'})),...right.filter(dsClosed).map(r=>({...r,side:'right'}))],edges=nodes.map(()=>[]);
 for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++)if(nodes[i].side!==nodes[j].side&&dsMaybe(nodes[i],nodes[j])){edges[i].push(j);edges[j].push(i);}
 const seen=new Set(),rows=[],conflicts=[];
 for(let i=0;i<nodes.length;i++){
  if(seen.has(i))continue;
  const pending=[i],group=[];seen.add(i);
  while(pending.length){const j=pending.pop();group.push(nodes[j]);for(const k of edges[j])if(!seen.has(k)){seen.add(k);pending.push(k);}}
  const l=group.filter(r=>r.side==='left'),r=group.filter(r=>r.side==='right');
  if(l.length===1&&r.length===1&&dsMatches(l[0],r[0],lift)){
   // Use all boundaries from ONE side, selected before the event match.
   const primary=preferredSide==='left'?l[0]:r[0];
   rows.push({...primary,sideAgreement:'bilateral-timing',sideEvidence:[dsEvidence(l[0]),dsEvidence(r[0])],
    sideDifferences:{bottomSeconds:dsRound(Math.abs(l[0].bottomAt-r[0].bottomAt)),endSeconds:dsRound(Math.abs(l[0].ascentEnd-r[0].ascentEnd)),angleExcursionDegrees:dsRound(Math.abs(l[0].angleExcursion-r[0].angleExcursion))}});
  }else if(group.length===1&&!opposed(group[0])){
   const q=group[0];rows.push({...q,sideAgreement:'single-side',sideEvidence:[dsEvidence(q)],sideDifferences:null});
  }else conflicts.push({reason:group.length===1?'opposing-observed-motion':group.length===2?'incompatible-timing':'ambiguous-overlap',from:Math.min(...group.map(dsStart)),to:Math.max(...group.map(r=>r.ascentEnd)),evidence:group.map(dsEvidence),officialJudgment:null});
 }
 rows.sort((a,b)=>dsStart(a)-dsStart(b));conflicts.sort((a,b)=>a.from-b.from);
 return {rows:rows.map((r,i)=>({...r,id:'dual-pose-'+(i+1)})),conflicts};
}
export function analyzeDualSidePoseMotion(samples,lift,{width,height,fixedSide=null,baselineSamples=null}={}){
 const dims={width,height};
 if(baselineSamples&&(!fixedSide||!Array.isArray(baselineSamples)||baselineSamples.length>300||baselineSamples.some(b=>!samples.some(s=>Math.abs(s.t-b.t)<=.008+1e-9))))throw Error('Adaptive baseline requires same-time fixed-side samples');
 const options={preferredSide:fixedSide,baselineSamples};
 const streams={left:dualSideSamples(samples,'left',options),right:dualSideSamples(samples,'right',options)};
 const l=analyzeContinuousPoseMotion(streams.left,lift,{...dims,fixedSide:'left'}),r=analyzeContinuousPoseMotion(streams.right,lift,{...dims,fixedSide:'right'});
 const primarySide=fixedSide??(l.observed>r.observed||l.observed===r.observed&&l.longestSeconds>=r.longestSeconds?'left':'right');
 const merged=reconcileDualPoseEvents(l.rows,r.rows,lift,primarySide,{opposed:q=>{const other=q.side==='left'?'right':'left';return dsOpposed(q,streams[other],lift,other,dims);}});
 const partials=(primarySide==='left'?l:r).rows.filter(q=>!dsClosed(q)&&!merged.rows.some(x=>dsMaybe(x,q))).map((q,i)=>({...q,id:'dual-partial-'+(i+1)}));
 const sideCounts={left:{observed:l.observed,complete:l.completeCandidates,partial:l.partialCandidates},right:{observed:r.observed,complete:r.completeCandidates,partial:r.partialCandidates}};
 return {schema:'dc-dual-pose-motion-v1',lift,primarySide,usesOriginalOtherSide:!!(baselineSamples&&fixedSide),observed:l.observed+r.observed,sideCounts,
  completeCandidates:merged.rows.length,partialCandidates:partials.length,bilateral:merged.rows.filter(q=>q.sideAgreement==='bilateral-timing').length,
  singleSide:merged.rows.filter(q=>q.sideAgreement==='single-side').length,conflicts:merged.conflicts,
  rows:[...merged.rows,...partials].sort((a,b)=>dsStart(a)-dsStart(b)),identityVerified:false,officialJudgment:null};
}
