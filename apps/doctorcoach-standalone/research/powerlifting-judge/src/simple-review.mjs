// Compact review: automated observations are provisional; manual criteria remain reviewable.
export const SIMPLE_CRITERIA={squat:['depth','knees','return'],bench:['contact','elbowDepth','pause','elbows'],deadlift:['knees','hips','shoulders','control']};
export function simpleNearestPose(samples,time,maxDistance=.11){
 if(!Array.isArray(samples)||!Number.isFinite(time)||!Number.isFinite(maxDistance)||maxDistance<0||maxDistance>.12)return null;
 let best=null,d=maxDistance+1e-9;for(const row of samples){const delta=Math.abs(row?.t-time);if(delta<d){best=row;d=delta;}}
 return best?.status==='measured'&&best.personCount===1?best:null;
}
export function simpleReviewRows(lift,{samples=[],candidate=null,depthReviews=[],benchDepth=null,deadliftShoulder=null,manual={}}={}){
 const keys=SIMPLE_CRITERIA[lift]??[],rows=keys.map(key=>({key,state:'unknown',source:'none',detail:null}));
 const get=key=>rows.find(r=>r.key===key);
 const set=(key,state,source,detail=null)=>{const row=get(key);if(row)Object.assign(row,{state,source,detail});};
 const complete=candidate&&['pose-cycle-candidate','pose-ascent-candidate'].includes(candidate.kind)&&Number.isFinite(candidate.ascentEnd);
 const top=complete?simpleNearestPose(samples,candidate.ascentEnd,.025):null;
 function extension(key,joint){
  const a=top?.angles?.['left'+joint],b=top?.angles?.['right'+joint];
  if(![a,b].every(x=>Number.isFinite(x)&&x>=0&&x<=180))return;
  // A 2D projection can suggest extension but cannot prove legal lockout.
  const detail=[a,b];const state=Math.min(a,b)>=170?'pass':Math.min(a,b)<155?'fail':'unknown';
  set(key,state,'estimate',detail);
 }
 if(lift==='squat'){
  if(candidate&&Number.isFinite(candidate.bottomAt)){
   const relevant=depthReviews.filter(r=>r?.confirmed&&Number.isFinite(r.t)&&Math.abs(r.t-candidate.bottomAt)<=.3);
   const states=new Set(relevant.map(r=>r.result));
   if(states.size===1&&states.has('below'))set('depth','pass','marks');
   if(states.size===1&&states.has('above'))set('depth','fail','marks');
  }else if(depthReviews.length===1&&depthReviews[0]?.confirmed){const r=depthReviews[0];if(r.result==='below'||r.result==='above')set('depth',r.result==='below'?'pass':'fail','marks');}
  extension('knees','Knee');if(complete&&candidate.kind==='pose-cycle-candidate')set('return','pass','estimate');
 }else if(lift==='bench'){
  if(benchDepth&&['pass','fail'].includes(benchDepth.state)&&benchDepth.source==='manual-surface-marks')set('elbowDepth',benchDepth.state,'marks');
  extension('elbows','Elbow');
 }
 else if(lift==='deadlift'){extension('knees','Knee');extension('hips','Hip');if(deadliftShoulder&&['pass','fail'].includes(deadliftShoulder.state)&&deadliftShoulder.source==='manual-surface-marks'&&deadliftShoulder.confirmed===true)set('shoulders',deadliftShoulder.state,'marks');}
 for(const row of rows)if(['pass','fail','unknown'].includes(manual[row.key]))Object.assign(row,{state:manual[row.key],source:'manual',detail:null});
 return rows;
}

// IPF 2026 v3, sections 2.8–2.9. Manual faults are distinct from pose estimates.
export const SIMPLE_FAULTS={
 squat:{depth:'red',knees:'blue',return:'yellow',bounce:'blue',feet:'yellow',commands:'yellow',assistance:'yellow'},
 bench:{contact:'red',elbowDepth:'red',pause:'yellow',elbows:'blue',barDown:'blue',bodyPosition:'yellow',commands:'yellow',assistance:'yellow'},
 deadlift:{knees:'red',hips:'red',shoulders:'red',barDown:'blue',thighSupport:'blue',control:'yellow',feet:'yellow',commands:'yellow'}
};
export function simpleRepVerdict(lift,rows,{faults=[],allChecked=false}={}){
 const map=SIMPLE_FAULTS[lift]??{},found=new Set(faults.filter(k=>Object.hasOwn(map,k)));
 for(const r of rows??[])if(r.state==='fail'&&['manual','marks'].includes(r.source)&&Object.hasOwn(map,r.key))found.add(r.key);
 const reasons=[...found].map(key=>({key,color:map[key]}));
 if(reasons.length)return {light:'red',reasons};
 // Only a reviewed complete attempt may receive white; missing or estimated evidence is not a decision.
 const verified=Object.hasOwn(SIMPLE_CRITERIA,lift)&&SIMPLE_CRITERIA[lift].every(k=>rows?.some(r=>r.key===k&&r.state==='pass'&&['manual','marks'].includes(r.source)));
 return {light:allChecked&&verified?'white':'pending',reasons:[]};
}
export function simpleFemurAxis(sample,width,height,side){
 if(sample?.status!=='measured'||sample.personCount!==1||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||!['left','right'].includes(side))return null;
 const [hip,knee]=side==='left'?[sample.points?.[23],sample.points?.[25]]:[sample.points?.[24],sample.points?.[26]];
 const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&p.visibility>=.65&&p.visibility<=1;
 if(!valid(hip)||!valid(knee))return null;
 const dx=(hip.x-knee.x)*width,dy=(hip.y-knee.y)*height;
 if(Math.hypot(dx,dy)<Math.min(width,height)*.025)return null;
 const angle=Math.atan2(Math.abs(dx),dy)*180/Math.PI;
 return {hip,knee,angle,relation:angle<85?'below':angle>95?'above':'near',source:'projected-joint-centers',officialJudgment:null};
}
