// Review candidates only. Image height is normalized, not physical displacement.
// IPF 2026 (1 March), 4.3 / 4.3.1: true downward motion before final position and thigh support disqualify;
// minor settling as shoulders come back and sliding along thighs without support do not.
const djFinite=Number.isFinite,djRound=x=>Math.round(x*10000)/10000;
const djMedian=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const djDefault={schema:'dc-deadlift-judgment-v1',available:false,reason:'unavailable',downward:'unknown',oscillation:'unknown',hitching:'unknown',hitchIndicators:[],events:[],trace:[],officialJudgment:null,independentlyValidated:false};
const djEligible=f=>f?.tracked===true&&f.metricEligible===true&&djFinite(f.barY)&&f.barY>=0&&f.barY<=1&&djFinite(f.x)&&f.x>=0&&f.x<=1;
const djManual=new Set(['seen','not-seen','uncertain']);
/** User marks the start and end of ascent, including any reversal; this avoids splitting a failed attempt into successful-looking rep candidates. */
export function reviewDeadliftJudgment({frames=[],source='',lift='',start,top,cameraStable=false,cameraMode='fixed',poseSamples=[],poseSource='',hitching='uncertain',lockout='uncertain'}={}){
 const fail=reason=>({...djDefault,reason});
 if(source!=='local-video'||lift!=='deadlift')return fail('local-video-required');
 if(!djFinite(start)||!djFinite(top)||start<0||top-start<.25||top-start>30)return fail('mark-ascent');
 if(cameraStable!==true||!['fixed','reference'].includes(cameraMode))return fail('camera-stability-required');
 if(!Array.isArray(frames)||frames.length>18000||frames.some((f,i)=>!djFinite(f?.t)||f.t<0||(i&&f.t<=frames[i-1].t)))return fail('invalid-observations');
 const rows=frames.filter(f=>f.t>=start-.00001&&f.t<=top+.00001);
 if(rows.length<4||rows[0].t-start>.12||top-rows.at(-1).t>.12)return fail('incomplete-ascent');
 if(rows.some((f,i)=>!djEligible(f)||(i>0&&(f.breakBefore===true||f.manualCheckpoint===true||f.t-rows[i-1].t>.12+1e-9))))return fail('tracking-gap');
 if(rows.at(-1).t-rows[0].t<.25)return fail('incomplete-ascent');
 // Median filter only over existing observations; never interpolate or stitch across gaps.
 const useRef=cameraMode==='reference';
 if(useRef&&rows.some(f=>f.cameraRefValid!==true||!djFinite(f.cameraRefY)||f.cameraRefY<0||f.cameraRefY>1))return fail('reference-lost');
 const values=rows.map(f=>f.barY-(useRef?f.cameraRefY-rows[0].cameraRefY:0));
 const ys=rows.map((f,i)=>djMedian(values.slice(Math.max(0,i-1),Math.min(rows.length,i+2))));
 const trace=rows.map((f,i)=>({t:f.t,rawY:djRound(values[i]),y:djRound(ys[i])}));
 const travel=ys[0]-Math.min(...ys);
 if(travel<.025)return fail('insufficient-rise');
 // Thresholds flag resolvable image changes, NOT legal tolerance. Small changes remain uncertain.
 const noise=.003,drop=.006,hold=.10,events=[];let peak=0,pending=null;
 for(let i=1;i<rows.length;i++){
  if(ys[i]<ys[peak]){peak=i;pending=null;continue;}
  const delta=ys[i]-ys[peak];
  if(delta>=drop){
   pending??={peak,first:i,end:i,depth:delta};
   pending.end=i;pending.depth=Math.max(pending.depth,delta);
   const sustained=rows[i].t-rows[pending.first].t>=hold-1e-9;
   if(sustained&&!pending.recorded){
    pending.recorded=true;events.push({start:rows[pending.peak].t,at:rows[pending.first].t,end:rows[i].t,depth:pending.depth,kind:'downward-candidate'});
   }else if(pending.recorded){events.at(-1).end=rows[i].t;events.at(-1).depth=Math.max(events.at(-1).depth,delta);}
  }else if(delta<noise||!pending?.recorded){pending=null;}
 }
 for(const e of events){
  // A near-terminal event requires separate human discrimination of shoulder settling.
  if(e.start>=top-.25&&e.end>=top-.12)e.kind='terminal-settling-review';
  e.depth=djRound(e.depth);
 }
 // Alternating resolvable excursions: direction changes, not automatic disqualification.
 let anchor=ys[0],direction=0,turns=0,extreme=anchor;
 for(const y of ys.slice(1)){
  if(!direction){if(Math.abs(y-anchor)>=noise){direction=Math.sign(y-anchor);extreme=y;}continue;}
  if((y-extreme)*direction>0)extreme=y;
  else if((extreme-y)*direction>=noise){turns++;direction=-direction;extreme=y;}
 }
 let runningPeak=ys[0],maxDisplacement=0;for(const y of ys){runningPeak=Math.min(runningPeak,y);maxDisplacement=Math.max(maxDisplacement,y-runningPeak);}const maxDrop=djRound(maxDisplacement);
 let rawPeak=values[0],rawMaxDrop=0;for(const y of values){rawPeak=Math.min(rawPeak,y);rawMaxDrop=Math.max(rawMaxDrop,y-rawPeak);}
 const hitchIndicators=[];
 if(poseSource==='local-model'&&Array.isArray(poseSamples)&&poseSamples.length<=1800){
  const p=poseSamples.filter(s=>djFinite(s?.t)&&s.t>=start&&s.t<=top);
  for(const side of ['left','right']){
   const hipIndex=side==='left'?23:24,kneeIndex=side==='left'?25:26;
   const valid=s=>s?.status==='measured'&&s.personCount===1&&djFinite(s.angles?.[side+'Knee'])&&s.angles[side+'Knee']>=0&&s.angles[side+'Knee']<=180&&[hipIndex,kneeIndex].every(j=>djFinite(s.points?.[j]?.y)&&s.points[j].y>=0&&s.points[j].y<=1&&s.points[j].visibility>=.7);
   for(let i=1;i<p.length-1;i++){
    const a=p[i-1],b=p[i],c=p[i+1];if(![a,b,c].every(valid)||b.t<=a.t||c.t<=b.t||b.t-a.t>.26||c.t-b.t>.26)continue;
    const angle=s=>s.angles[side+'Knee'];if(angle(a)-angle(b)<10||angle(c)-angle(b)<8)continue;
    const nearest=t=>rows.reduce((best,f)=>Math.abs(f.t-t)<Math.abs(best.t-t)?f:best,rows[0]);
    const f=nearest(b.t),before=nearest(a.t),after=nearest(c.t);if([f,before,after].some((q,j)=>Math.abs(q.t-[b.t,a.t,c.t][j])>.12))continue;
    const hip=b.points[hipIndex].y,knee=b.points[kneeIndex].y;
    if(f.barY<Math.min(hip,knee)-.02||f.barY>Math.max(hip,knee)+.02||Math.abs(values[rows.indexOf(f)]-values[rows.indexOf(before)])>.008||values[rows.indexOf(f)]-values[rows.indexOf(after)]<.006)continue;
    hitchIndicators.push({t:b.t,side,kind:'knee-reflexion-stall-candidate',kneeChangeDegrees:djRound(angle(a)-angle(b))});
   }
  }
 }
 return {...djDefault,available:true,reason:null,start,top,trace,events,travel:djRound(travel),maxDrop,
  downward:events.some(e=>e.kind==='downward-candidate')?'candidate':events.length?'terminal-review':Math.max(maxDrop,rawMaxDrop)>=noise?'small-change':'none-resolved',
  oscillation:turns>=2?'candidate':turns||rawMaxDrop>=noise?'small-change':'none-resolved',directionChanges:turns,
  hitching:hitchIndicators.length?'candidate':'manual-review',hitchIndicators,
  userObservations:{hitching:djManual.has(hitching)?hitching:'uncertain',lockout:djManual.has(lockout)?lockout:'uncertain'},
  cameraStableUserAttested:true,cameraMode,uncertainty:{dropThresholdImageHeight:drop,noiseThresholdImageHeight:noise,sustainSeconds:hold,singleFeature:true},officialJudgment:null};
}
