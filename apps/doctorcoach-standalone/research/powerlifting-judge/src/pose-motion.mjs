// Experimental image-geometry candidates. Never infer legal technique, identity, load, or measured speed.
const pmFinite=Number.isFinite,pmRound=n=>Math.round(n*1000)/1000;
const pmSides={left:{shoulder:11,hip:23,knee:25,ankle:27,elbow:13,wrist:15},right:{shoulder:12,hip:24,knee:26,ankle:28,elbow:14,wrist:16}};
const pmValid=p=>p&&pmFinite(p.x)&&pmFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&pmFinite(p.visibility)&&p.visibility>=.65&&p.visibility<=1;
const pmValidAngle=v=>pmFinite(v)&&v>=0&&v<=180;
function pmObservation(sample,lift,side,aspect){
 if(sample?.status!=='measured'||sample.personCount!==1)return null;
 const j=pmSides[side],keys=lift==='bench'?['shoulder','hip','elbow','wrist']:['shoulder','hip','knee','ankle'];
 const p=Object.fromEntries(keys.map(k=>[k,sample.points?.[j[k]]]));if(!keys.every(k=>pmValid(p[k])))return null;
 const name=side==='left'?'left':'right',knee=sample.angles?.[name+'Knee'],hip=sample.angles?.[name+'Hip'],elbow=sample.angles?.[name+'Elbow'];
 if(lift==='bench'?!pmValidAngle(elbow):!pmValidAngle(knee)||!pmValidAngle(hip))return null;
 const torso=Math.hypot((p.shoulder.x-p.hip.x)*aspect,p.shoulder.y-p.hip.y);if(torso<.025)return null;
 const confidence=keys.reduce((sum,k)=>sum+p[k].visibility,0)/keys.length;
 const wrist=lift==='deadlift'&&pmValid(sample.points?.[j.wrist])?sample.points[j.wrist]:null;
 // A second signal is required: relative projected wrist/hip height. It is not physical displacement.
 return {t:sample.t,value:lift==='bench'?elbow:lift==='squat' ? .6*knee+.4*hip : .35*knee+.65*hip,
  position:lift==='bench'?p.wrist.y-p.shoulder.y:p.hip.y-p.ankle.y,
  shoulderHeight:lift==='deadlift'?p.ankle.y-p.shoulder.y:null,wristHeight:wrist?p.ankle.y-wrist.y:null,wristBelowHip:wrist?wrist.y-p.hip.y:null,knee:pmValidAngle(knee)?knee:null,hip:pmValidAngle(hip)?hip:null,confidence,torso,x:(p.shoulder.x+p.hip.x)*aspect/2,y:(p.shoulder.y+p.hip.y)/2};
}
function pmContinuity(samples,lift,side,aspect){
 const runs=[];let prev=null,run=null,observed=0,confidence=0;const breaks={missing:0,gap:0,jump:0};
 for(const sample of samples){const v=pmObservation(sample,lift,side,aspect);
  if(!v){breaks.missing++;prev=null;run=null;continue;}
  if(prev){const ratio=v.torso/prev.torso;
   if(v.t-prev.t>.25+1e-9){breaks.gap++;run=null;}
   else if(ratio<.55||ratio>1.8||Math.hypot(v.x-prev.x,v.y-prev.y)>Math.max(.045,prev.torso*.65)){breaks.jump++;run=null;}
  }
  if(!run){run=[];runs.push(run);}run.push(v);prev=v;observed++;confidence+=v.confidence;
 }
 return {side,runs,observed,breaks,meanConfidence:observed?confidence/observed:0,longest:runs.length?Math.max(...runs.map(r=>r.at(-1).t-r[0].t)):0};
}
function pmStable(a,b){return b.t-a.t>=.14&&b.t-a.t<=.25+1e-9&&Math.abs(a.value-b.value)<=14&&Math.abs(a.position-b.position)<=.025;}
const pmPhase=(a,b)=>b.t-a.t>=.35&&b.t-a.t<=8;
function pmCandidates(run,lift,side){
 const out=[];let start=-1,bottom=-1;
 // Fixed side, contiguous observations only; no interpolated or imputed frames.
 for(let i=1;i<run.length;i++){
  const prev=run[i-1],cur=run[i];
  if(lift==='deadlift'){
   if(start<0){if(pmStable(prev,cur))start=i-1;continue;}
   if(cur.value<run[start].value-15){start=-1;continue;}
   if(cur.t-run[start].t>8){start=-1;continue;}
   if(i-start>=3&&pmPhase(run[start],cur)&&pmStable(prev,cur)&&cur.value-run[start].value>=35&&run[start].position-cur.position>=.025){
    out.push({kind:'pose-ascent-candidate',side,descentStart:null,bottomAt:run[start].t,ascentEnd:cur.t,angleExcursion:pmRound(cur.value-run[start].value),projectedTravel:pmRound(run[start].position-cur.position),samples:i-start+1,review:'pending',officialJudgment:null});start=-1;
   }else if(pmStable(prev,cur)&&cur.value<=run[start].value+10)start=i-1;
   continue;
  }
  if(start<0){if(pmStable(prev,cur)){start=i-1;bottom=i;}continue;}
  const top=run[start];
  if(cur.t-top.t>16){start=-1;bottom=-1;continue;}
  if(cur.value<run[bottom].value)bottom=i;
  const low=run[bottom],drop=top.value-low.value;
  if(drop<30){if(pmStable(prev,cur)&&cur.value>=top.value-8){start=i-1;bottom=i;}continue;}
  if(bottom>start+1&&i>bottom+1&&pmPhase(top,low)&&pmPhase(low,cur)&&pmStable(prev,cur)&&cur.value>=top.value-18&&low.position-top.position>=.025&&low.position-cur.position>=.025&&Math.abs(cur.position-top.position)<=.065){
   out.push({kind:'pose-cycle-candidate',side,descentStart:top.t,bottomAt:low.t,ascentEnd:cur.t,angleExcursion:pmRound(drop),projectedTravel:pmRound(low.position-top.position),samples:i-start+1,review:'pending',officialJudgment:null});start=i-1;bottom=i;
  }else if(cur.value>=top.value-8&&pmStable(prev,cur)){start=i-1;bottom=i;}
 }
 // A low-quality deadlift clip may omit a stable start or end. Report one
 // best observed extension per contiguous run only, separately from full candidates.
 if(lift==='deadlift'&&!out.length&&run.length>=4){
  let best=null;const reversals=[0];for(let i=1;i<run.length;i++)reversals.push(reversals[i-1]+Number(run[i].value<run[i-1].value-8));
  for(let a=0;a<run.length-3;a++)for(let b=a+3;b<run.length&&b-a<=80&&run[b].t-run[a].t<=8;b++){
   const first=run[a],last=run[b],excursion=last.value-first.value,travel=first.position-last.position;
   if(!pmPhase(first,last)||excursion<40||travel<.03)continue;
   if(reversals[b]-reversals[a]>Math.floor((b-a)/4))continue;
   if(!best||excursion>best.angleExcursion)best={kind:'pose-partial-extension',side,descentStart:null,bottomAt:first.t,ascentEnd:last.t,angleExcursion:pmRound(excursion),projectedTravel:pmRound(travel),samples:b-a+1,review:'pending',officialJudgment:null};
  }
  if(best)out.push(best);
 }
 return out;
}
/** Pick one side on observation availability, not on the number of detected cycles. */
export function analyzePoseMotion(samples,lift,{width,height}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!Array.isArray(samples)||samples.length>1800||!pmFinite(width)||!pmFinite(height)||width<16||height<16||width>8192||height>8192)throw Error('Invalid pose motion inputs');
 let last=-1;for(const s of samples){if(!pmFinite(s?.t)||s.t<0||s.t<=last)throw Error('Invalid pose motion timing');last=s.t;}
 const traces=Object.keys(pmSides).map(side=>pmContinuity(samples,lift,side,width/height));
 const chosen=traces.slice().sort((a,b)=>b.observed-a.observed||b.longest-a.longest||b.meanConfidence-a.meanConfidence)[0];
 const rows=chosen.runs.flatMap(run=>pmCandidates(run,lift,chosen.side)).map((r,i)=>({id:`pose-${i+1}`,...r}));
 return {schema:'dc-pose-motion-v1',lift,angleMethod:lift==='bench'?'elbow-angle':lift==='squat'?'0.6-knee+0.4-hip':'0.35-knee+0.65-hip',completeCandidates:rows.filter(r=>r.kind!=='pose-partial-extension').length,partialCandidates:rows.filter(r=>r.kind==='pose-partial-extension').length,total:samples.length,side:chosen.observed?chosen.side:null,observed:chosen.observed,coveragePercent:samples.length?pmRound(chosen.observed/samples.length*100):null,runs:chosen.runs.length,longestSeconds:pmRound(chosen.longest),breaks:chosen.breaks,rows,identityVerified:false,independentlyValidated:false,officialJudgment:null,loadRecommendation:null};
}

/**
 * Separate deadlift-like observed reversal candidate. Requires continuous same-side
 * shoulder/hip/knee/ankle/wrist evidence, ascent followed by observed lowering.
 * No stable start or terminal plateau required. Wrist is NOT tracked bar position.
 * No claim of complete legal repetition, anatomical lockout, identity or load.
 */
export function analyzeDeadliftReversal(samples,dims={}){return pmDeadliftReversal(samples,dims,'continuous-wrist');}
/** Core-only observations may support a separate measured bar track; sparse wrist anchors are observations, not a reconstructed path. */
export function analyzeDeadliftCoreReversal(samples,dims={},wristAnchors=false){return pmDeadliftReversal(samples,dims,wristAnchors?'wrist-anchors':'core-only');}
function pmDeadliftReversal(samples,{width,height}={},mode){
 if(!Array.isArray(samples)||samples.length>1800||!pmFinite(width)||!pmFinite(height)||width<16||height<16||width>8192||height>8192)throw Error('Invalid deadlift reversal inputs');
 let last=-1;for(const s of samples){if(!pmFinite(s?.t)||s.t<0||s.t<=last)throw Error('Invalid pose motion timing');last=s.t;}
 const traces=Object.keys(pmSides).map(side=>pmContinuity(samples,'deadlift',side,width/height)),chosen=traces.slice().sort((a,b)=>b.observed-a.observed||b.longest-a.longest||b.meanConfidence-a.meanConfidence)[0];
 // Split on absent wrist; never join gaps or choose side by candidate count.
 const wristOk=o=>pmFinite(o.wristHeight)&&pmFinite(o.wristBelowHip);const runs=[];let observedWrist=0;for(const core of chosen.runs){let run=null;if(mode!=='continuous-wrist')runs.push(core);for(const o of core){if(!wristOk(o)){run=null;continue;}observedWrist++;if(mode!=='continuous-wrist')continue;if(!run){run=[];runs.push(run);}run.push(o);}}
 const wristAscent=(a,b)=>wristOk(a)&&wristOk(b)&&b.wristHeight-a.wristHeight>=.055&&a.wristBelowHip>=.02&&b.wristBelowHip>=-.06;
 const wristReturn=(b,c)=>wristOk(b)&&wristOk(c)&&b.wristHeight-c.wristHeight>=.04;
 const coverage=(run,a,c)=>{const n=run.slice(a,c+1).filter(wristOk).length;return {wristObserved:n,wristTotal:c-a+1};};
 const coverageOk=w=>mode!=='wrist-anchors'||w.wristObserved/w.wristTotal>=.5;
 const candidates=[],unconfirmed=[];
 const riseMin=mode==='core-only'?.055:.075,hipMin=mode==='core-only'?25:35,kneeMin=mode==='core-only'?5:8,returnMin=mode==='core-only'?.04:.055,hipReturn=mode==='core-only'?15:25;
 const rising=(a,b)=>b.t-a.t>=.35&&b.t-a.t<=8&&b.shoulderHeight-a.shoulderHeight>=riseMin&&b.hip-a.hip>=hipMin&&b.knee-a.knee>=kneeMin&&(mode==='core-only'||wristAscent(a,b));
 const reversal=(a,b,c)=>c.t-b.t>=.35&&c.t-b.t<=8&&b.shoulderHeight-c.shoulderHeight>=Math.max(returnMin,(b.shoulderHeight-a.shoulderHeight)*.55)&&b.hip-c.hip>=hipReturn&&(mode==='core-only'||wristReturn(b,c));
 const make=(a,b,c,w)=>({...(mode==='continuous-wrist'?{}:{...w,mode}),kind:c?'observed-deadlift-reversal':'unconfirmed-ascent',side:chosen.side,ascentStart:pmRound(a.t),upperAt:pmRound(b.t),loweringConfirmedAt:c?pmRound(c.t):null,shoulderTravel:pmRound(b.shoulderHeight-a.shoulderHeight),wristTravel:wristOk(a)&&wristOk(b)?pmRound(b.wristHeight-a.wristHeight):null,hipExcursion:pmRound(b.hip-a.hip),kneeExcursion:pmRound(b.knee-a.knee),startHip:pmRound(a.hip),upperHip:pmRound(b.hip),startKnee:pmRound(a.knee),upperKnee:pmRound(b.knee),review:'pending',officialJudgment:null});
 for(const run of runs){
  let floor=0;
  // Earliest observed return to a lower band closes a candidate. Search bounded
  // starts/peaks rather than demanding a stationary first or final frame.
  for(let c=2;c<run.length;c++){
   let best=null,afterMax=run[c].shoulderHeight;
   for(let b=c-1;b>floor&&c-b<=80&&run[c].t-run[b].t<=8;b--){
    const top=run[b];afterMax=Math.max(afterMax,top.shoulderHeight);
    if(afterMax-top.shoulderHeight>.015||top.shoulderHeight-run[c].shoulderHeight<returnMin||top.hip-run[c].hip<hipReturn||mode!=='core-only'&&!wristReturn(top,run[c]))continue;
    let beforeMax=top.shoulderHeight;
    for(let a=b-1;a>=floor&&b-a<=80&&top.t-run[a].t<=8;a--){
     const low=run[a];beforeMax=Math.max(beforeMax,low.shoulderHeight);
     if(beforeMax-top.shoulderHeight>.015||!rising(low,top)||!reversal(low,top,run[c]))continue;
     const w=coverage(run,a,c);if(!coverageOk(w))continue;const score=top.shoulderHeight-low.shoulderHeight;
     if(!best||score>best.score)best={a,b,score,w};
    }
   }
   if(best){candidates.push(make(run[best.a],run[best.b],run[c],best.w));floor=c;}
  }
  // Separately disclose a remaining ascent without confirmed lowering.
  let best=null;for(let b=floor+1;b<run.length;b++)for(let a=b-1;a>=floor&&b-a<=80&&run[b].t-run[a].t<=8;a--)if(rising(run[a],run[b])){
   const w=coverage(run,a,b);if(!coverageOk(w))continue;const score=run[b].shoulderHeight-run[a].shoulderHeight;
   if(!best||score>best.score)best={a,b,score,w};
  }
  if(best)unconfirmed.push(make(run[best.a],run[best.b],null,best.w));
 }
 return {schema:'dc-deadlift-reversal-v1',side:chosen.observed?chosen.side:null,total:samples.length,usableBody:chosen.observed,usableWrist:observedWrist,runs:runs.length,events:candidates.map((e,i)=>({...e,id:'reversal-'+(i+1)})),unconfirmed:unconfirmed.map((e,i)=>({...e,id:'open-'+(i+1)})),independentlyValidated:false,officialJudgment:null,loadRecommendation:null,automaticLoadAdjustment:false};
}

// Technique Intelligence 20.0: turning points on observed, fixed-side body
// data. A reversal can close a phase without a stationary plateau. Raw sample
// times and geometry remain the only evidence; no interpolated observations.
function pm20Legs(run,lift){
 const legs=[];let sign=0,start=0,extreme=0,lo=0,hi=0,ordinal=0;
 const hysteresis=12;
 const near=(a,b)=>Math.abs(a.value-b.value)<=8&&Math.abs(a.position-b.position)<=.02;
 // A flat extremum can contain tiny fluctuations. Report the first observed
 // arrival in its joint-angle and position band, not a later noisy maximum.
 function arrival(){let end=extreme;while(end>start&&near(run[end-1],run[extreme]))end--;return end;}
 function emit(closure,confirmed){
  const phaseIndex=ordinal++,pivot=start;let begin=start;
  while(begin+1<extreme&&near(run[begin+1],run[pivot]))begin++;
  const end=arrival(),a=run[begin],b=run[end],dt=b.t-a.t;
  const angle=sign*(b.value-a.value),travel=sign*(a.position-b.position);
  // Require both angle and independent image geometry. A moving camera or
  // pose jitter alone does not establish a limb phase.
  if(dt<.35-1e-9||dt>8||end-begin<2||angle<(lift==='deadlift'?35:30)||travel<.025)return;
  if(lift==='squat'&&(sign*(b.knee-a.knee)<20||sign*(b.hip-a.hip)<15))return;
  if(lift==='deadlift'&&(sign*(b.hip-a.hip)<25||sign*(b.knee-a.knee)<5||sign*(b.shoulderHeight-a.shoulderHeight)<.035))return;
  let dwell=begin;
  while(dwell>0&&Math.abs(run[dwell-1].value-a.value)<=8&&Math.abs(run[dwell-1].position-a.position)<=.02)dwell--;
  legs.push({phaseIndex,sign,a,b,angle,travel,closure,confirmedAt:run[confirmed].t,startDwell:run[begin].t-run[dwell].t,startIndex:begin,pivotIndex:pivot,endIndex:end,extremeIndex:extreme});
 }
 for(let i=1;i<run.length;i++){
  const value=run[i].value;
  if(!sign){
   if(value<run[lo].value)lo=i;
   if(value>run[hi].value)hi=i;
   if(value-run[lo].value>=hysteresis){sign=1;start=lo;extreme=i;}
   else if(run[hi].value-value>=hysteresis){sign=-1;start=hi;extreme=i;}
  }else if(sign*(value-run[extreme].value)>0)extreme=i;
  else if(sign*(run[extreme].value-value)>=hysteresis){
   emit('observed-reversal',i);start=extreme;extreme=i;sign=-sign;
  }
 }
 if(sign){
  const last=run.length-1,p=run[extreme],first=arrival();
  const stable=run[last].t-run[first].t>=.14-1e-9&&run.slice(first).every(v=>near(v,p));
  emit(stable?'observed-terminal-hold':'open',last);
 }
 return legs;
}
function pm20Rows(run,lift,side,runIndex){
 const legs=pm20Legs(run,lift),rows=[];
 for(const [i,up] of legs.entries()){
  if(up.sign!==1)continue;
  const d=legs[i-1],down=d?.sign===-1&&d.phaseIndex+1===up.phaseIndex&&d.extremeIndex===up.pivotIndex&&d.closure==='observed-reversal'?d:null;
  const returned=down&&Math.abs(up.b.value-down.a.value)<=18&&Math.abs(up.b.position-down.a.position)<=.065;
  // A low starting pose without prior lowering must have an observed lower dwell.
  const complete=up.closure!=='open'&&(lift==='deadlift'?(!!down||up.startDwell>=.14-1e-9):!!returned);
  const kind=complete?(lift==='deadlift'?'pose-ascent-candidate':'pose-cycle-candidate'):'pose-partial-extension';
  rows.push({kind,side,run:runIndex,descentStart:lift==='deadlift'?null:down?.a.t??null,bottomAt:up.a.t,ascentEnd:up.b.t,
   angleExcursion:pmRound(up.angle),projectedTravel:pmRound(up.travel),samples:up.endIndex-(down&&lift!=='deadlift'?down.startIndex:up.startIndex)+1,
   closure:up.closure,confirmedAt:up.confirmedAt,review:'pending',officialJudgment:null});
 }
 return rows;
}
export function describePoseMotionObservation(sample,lift,side,{width,height}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!pmSides[side]||!pmFinite(width)||!pmFinite(height)||width<16||height<16)return null;
 return pmObservation(sample,lift,side,width/height);
}
export function analyzeContinuousPoseMotion(samples,lift,{width,height,fixedSide=null}={}){
 if(!['squat','bench','deadlift'].includes(lift)||!Array.isArray(samples)||samples.length>1800||!pmFinite(width)||!pmFinite(height)||width<16||height<16||width>8192||height>8192)throw Error('Invalid pose motion inputs');
 let last=-1;for(const s of samples){if(!pmFinite(s?.t)||s.t<0||s.t<=last)throw Error('Invalid pose motion timing');last=s.t;}
 if(fixedSide!==null&&!Object.hasOwn(pmSides,fixedSide))throw Error('Invalid fixed side');
 const chosen=(fixedSide?[fixedSide]:Object.keys(pmSides)).map(side=>pmContinuity(samples,lift,side,width/height)).sort((a,b)=>b.observed-a.observed||b.longest-a.longest||b.meanConfidence-a.meanConfidence)[0];
 const rows=chosen.runs.flatMap((run,i)=>pm20Rows(run,lift,chosen.side,i)).map((r,i)=>({id:'turn-pose-'+(i+1),...r}));
 return {schema:'dc-continuous-pose-motion-v1',lift,method:'observed-turning-points',side:chosen.observed?chosen.side:null,
  observed:chosen.observed,total:samples.length,runs:chosen.runs.length,breaks:chosen.breaks,longestSeconds:pmRound(chosen.longest),
  completeCandidates:rows.filter(r=>r.kind!=='pose-partial-extension').length,partialCandidates:rows.filter(r=>r.kind==='pose-partial-extension').length,
  rows,identityVerified:false,independentlyValidated:false,officialJudgment:null,loadRecommendation:null};
}
