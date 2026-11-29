// Review-only temporal evidence from observed frames. Never repair gaps or infer anatomical legality.
const tvFinite=Number.isFinite,tvRound=n=>Math.round(n*1000)/1000;
const tvSide={left:{shoulder:11,hip:23,knee:25,ankle:27,elbow:13,wrist:15},right:{shoulder:12,hip:24,knee:26,ankle:28,elbow:14,wrist:16}};
const tvPoint=p=>p&&tvFinite(p.x)&&tvFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&tvFinite(p.visibility)&&p.visibility>=.65&&p.visibility<=1;
const tvAngle=n=>tvFinite(n)&&n>=0&&n<=180?n:null;
function tvObs(sample,lift,side,aspect){
 if(sample?.status!=='measured'||sample.personCount!==1||!Object.hasOwn(tvSide,side))return null;
 const j=tvSide[side],keys=lift==='bench'?['shoulder','hip','elbow','wrist']:['shoulder','hip','knee','ankle'],p=Object.fromEntries(keys.map(k=>[k,sample.points?.[j[k]]]));if(!keys.every(k=>tvPoint(p[k])))return null;
 const knee=tvAngle(sample.angles?.[side+'Knee']),hip=tvAngle(sample.angles?.[side+'Hip']),elbow=tvAngle(sample.angles?.[side+'Elbow']);if(lift==='bench'?elbow===null:knee===null||hip===null)return null;
 const distance=Math.hypot((p.shoulder.x-p.hip.x)*aspect,p.shoulder.y-p.hip.y);if(distance<.025)return null;
 return {t:sample.t,position:lift==='bench'?p.wrist.y-p.shoulder.y:p.hip.y-p.ankle.y,indicator:lift==='bench'?elbow:lift==='squat' ? .6*knee+.4*hip:.35*knee+.65*hip,x:(p.shoulder.x+p.hip.x)*aspect/2,y:(p.shoulder.y+p.hip.y)/2,scale:distance,sample};
}
function tvConnected(a,b){return a&&b&&b.t>a.t&&b.t-a.t<=.25+1e-9&&b.scale/a.scale>=.55&&b.scale/a.scale<=1.8&&Math.hypot(b.x-a.x,b.y-a.y)<=Math.max(.045,a.scale*.65);}
/** Three measured neighboring frames, no interpolation; withhold unstable angle windows. */
export function reviewAngleWindow(samples,at,side,lift,{width,height}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!Array.isArray(samples)||!tvFinite(at)||!tvFinite(width)||!tvFinite(height)||width<16||height<16||!Object.hasOwn(tvSide,side))return null;
 const i=samples.findIndex(s=>Math.abs(s.t-at)<.001);if(i<=0||i>=samples.length-1)return null;
 const a=samples.slice(i-1,i+2).map(s=>tvObs(s,lift,side,width/height));if(!tvConnected(a[0],a[1])||!tvConnected(a[1],a[2]))return null;
 const channels=lift==='bench'?['Elbow']:['Knee','Hip'],angles={};
 for(const k of channels){const values=a.map(o=>o.sample.angles?.[side+k]);if(values.some(x=>tvAngle(x)===null))continue;const sorted=values.slice().sort((x,y)=>x-y),range=sorted[2]-sorted[0];if(range>25)continue;angles[k.toLowerCase()]={raw:values[1],median:sorted[1],range:tvRound(range),samples:3};}
 return Object.keys(angles).length?{start:a[0].t,end:a[2].t,angles,identityVerified:false,independentlyValidated:false}:null;
}
/** Refine only complete candidates. Bench lower-band entry requires observed departure on both sides of a contiguous plateau. */
export function refinePoseEvent(row,samples,lift,{width,height}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!row||row.kind==='pose-partial-extension'||!Array.isArray(samples)||!tvFinite(width)||!tvFinite(height)||width<16||height<16||!Object.hasOwn(tvSide,row.side))return null;
 const from=lift==='deadlift'?row.bottomAt:row.descentStart,to=row.ascentEnd;
 if(row.kind!==(lift==='deadlift'?'pose-ascent-candidate':'pose-cycle-candidate')||!tvFinite(from)||!tvFinite(to)||!tvFinite(row.bottomAt)||row.bottomAt<from-.001||row.bottomAt>to+.001||to<=from)return null;
 const seq=samples.filter(s=>s.t>=from-.001&&s.t<=to+.001).map(s=>tvObs(s,lift,row.side,width/height));
 if(seq.length<4||!seq.every(Boolean)||!seq.slice(1).every((s,i)=>tvConnected(seq[i],s)))return null;
 if(lift==='bench'){
  const peak=Math.max(...seq.map(o=>o.position)),minimum=Math.min(...seq.map(o=>o.indicator));const within=o=>o.position>=peak-.015&&o.indicator<=minimum+25;
  let best=null;for(let i=0;i<seq.length;){if(!within(seq[i])){i++;continue;}let end=i;while(end+1<seq.length&&within(seq[end+1]))end++;
   if(i>0&&end<seq.length-1&&seq[end].t-seq[i].t>=.18&&seq[i-1].position<peak-.015&&seq[end+1].position<peak-.015&&(!best||seq[end].t-seq[i].t>best.duration))best={start:i,end,duration:seq[end].t-seq[i].t};i=end+1;}
  if(!best)return null;
  return {t:seq[best.start].t,confirmationAt:seq[best.end].t,observedSpanSeconds:tvRound(best.duration),kind:'projected-wrist-lower-band-entry',rawEventTime:row.bottomAt,angleWindow:reviewAngleWindow(samples,seq[best.start].t,row.side,lift,{width,height})};
 }
 if(lift==='deadlift'){
  const last=seq.at(-1),prev=seq.at(-2),lower=seq[0];if(last.t-prev.t<.14||Math.abs(last.indicator-prev.indicator)>14||Math.abs(last.position-prev.position)>.025||prev.indicator-lower.indicator<30||lower.position-prev.position<.025)return null;
  return {t:prev.t,confirmationAt:last.t,observedSpanSeconds:tvRound(last.t-prev.t),kind:'projected-upper-stability-entry',rawEventTime:row.ascentEnd,angleWindow:reviewAngleWindow(samples,prev.t,row.side,lift,{width,height})};
 }
 if(lift==='squat')return {t:row.bottomAt,confirmationAt:row.bottomAt,observedSpanSeconds:null,kind:'minimum-projected-angle',rawEventTime:row.bottomAt,angleWindow:reviewAngleWindow(samples,row.bottomAt,row.side,lift,{width,height})};
 return null;
}
/** Minimal local handoff; deliberately excludes file fingerprint, pose samples, references and weight. */
export function exportTechniqueTrainingReview(evidence){
 if(evidence?.source!=='local-video'||!['squat','bench','deadlift'].includes(evidence.lift)||!tvFinite(evidence.duration)||evidence.duration<=0||evidence.duration>3600)throw Error('Local recording evidence required');
 const rows=evidence.methods?.['pose-refined']?.events;if(!Array.isArray(rows)||rows.length>300||!rows.length)throw Error('No refined events');
 return {schema:'dc-smart-training-technique-review-v1',source:'local-video',lift:evidence.lift,duration:evidence.duration,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,events:rows.map(e=>({t:e.t,rawEventTime:e.rawEventTime,confirmationAt:e.confirmationAt,kind:e.kind,side:e.side,observedSpanSeconds:e.observedSpanSeconds,angles:e.angleWindow?.angles??null}))};
}

/** Complete observed candidates on one chosen side; split at any unobserved interval, never bridge it. */
export function observedTechniqueSeries(motion,samples,lift,{width,height}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!Array.isArray(samples)||samples.length>1800||!tvFinite(width)||!tvFinite(height)||width<16||height<16)return null;
 const side=motion?.side;if(!Object.hasOwn(tvSide,side))return null;
 const runs=[];let run=null,previous=null;
 for(const sample of samples){const current=tvObs(sample,lift,side,width/height);if(!current){run=null;previous=null;continue;}
  if(!tvConnected(previous,current)){run=[];runs.push(run);}run.push(current);previous=current;
 }
 const groups=[];let excluded=0;
 for(const row of motion.rows??[]){
  if(row.kind!==(lift==='deadlift'?'pose-ascent-candidate':'pose-cycle-candidate')||row.side!==side){excluded++;continue;}
  const start=lift==='deadlift'?row.bottomAt:row.descentStart,end=row.ascentEnd,bottom=row.bottomAt;
  if(![start,bottom,end].every(tvFinite)||start>bottom||bottom>=end){excluded++;continue;}
  const index=runs.findIndex(r=>r[0].t<=start+.0001&&r.at(-1).t>=end-.0001);
  if(index<0){excluded++;continue;}
  const seq=runs[index].filter(x=>x.t>=start-.0001&&x.t<=end+.0001),a=seq[0],b=seq.find(x=>Math.abs(x.t-bottom)<.0001),c=seq.at(-1);
  if(seq.length<4||!b||Math.abs(a.t-start)>.0001||Math.abs(c.t-end)>.0001){excluded++;continue;}
  const excursion=lift==='deadlift'?c.indicator-b.indicator:a.indicator-b.indicator,travel=lift==='deadlift'?b.position-c.position:b.position-a.position;
  if(excursion<30||travel<.025){excluded++;continue;}
  const rep={start:tvRound(a.t),bottom:tvRound(b.t),end:tvRound(c.t),ascentSeconds:tvRound(c.t-b.t),descentSeconds:lift==='deadlift'?null:tvRound(b.t-a.t),angleExcursion:tvRound(excursion),projectedTravel:tvRound(travel),maxGapSeconds:tvRound(Math.max(...seq.slice(1).map((x,i)=>x.t-seq[i].t))),samples:seq.length};
  let g=groups.at(-1);if(!g||g.run!==index||g.excluded!==excluded||rep.start<g.reps.at(-1).end-.251||rep.start-g.reps.at(-1).end>30){g={run:index,excluded,reps:[]};groups.push(g);}
  g.reps.push(rep);
 }
 return {side,excluded,groups:groups.map(g=>g.reps)};
}
