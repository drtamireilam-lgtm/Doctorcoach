// Engineering projections from a verified image trajectory. No automatic load prescription.
export const VBT_VERSION='dc-vbt-review-v1';
const vbtFinite=Number.isFinite;
const vbtRound=(n,p=3)=>Math.round(n*10**p)/10**p;
const vbtMedian=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:null;};
export function calibrateVertical({a,b,distanceCm,width,height,geometryConfirmed=false,timeConfirmed=false}={}){
 const fail=reason=>({valid:false,reason,metersPerImageHeight:null});
 if(!geometryConfirmed||!timeConfirmed)return fail('confirmation-required');
 if(![width,height,distanceCm].every(vbtFinite)||width<16||height<16||distanceCm<5||distanceCm>300)return fail('invalid-distance-or-dimensions');
 if(![a,b].every(p=>p&&[p.x,p.y,p.t].every(vbtFinite)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&p.t>=0))return fail('missing-reference');
 if(Math.abs(a.t-b.t)>.04)return fail('different-frames');
 const dy=Math.abs(a.y-b.y),dx=Math.abs(a.x-b.x)*width/height;
 if(dy<.05||dx>dy*.12)return fail('reference-not-vertical-or-too-short');
 return {valid:true,metersPerImageHeight:distanceCm/100/dy,referenceDistanceCm:distanceCm,referenceFrameSeconds:a.t,verticalSpan:dy,width,height,method:'manual-vertical-same-plane',geometryConfirmed:true,timeConfirmed:true};
}
export function splitBarSegments(frames,{maxGap=.12}={}){
 if(!Array.isArray(frames)||frames.length>18000||!vbtFinite(maxGap)||maxGap<=0)throw Error('Invalid frames');
 const out=[];let current=[],last=-Infinity;
 for(const f of frames){
  if(!f||!vbtFinite(f.t)||f.t<0||f.t<=last)throw Error('Non-monotonic frame times');
  const gap=f.t-last;last=f.t;
  const usable=f.tracked===true&&f.metricEligible!==false&&vbtFinite(f.barY)&&f.barY>=0&&f.barY<=1;
  if(!usable||f.breakBefore===true||f.manualCheckpoint===true||gap>maxGap+1e-9){if(current.length)out.push(current);current=[];}
  if(usable)current.push({t:f.t,barY:f.barY,barX:vbtFinite(f.x)?f.x:null});
 }
 if(current.length)out.push(current);return out;
}
/** Candidate ascents from chronological, uninterrupted image trajectories. A later plateau or reversal closes a candidate. */
export function detectVbtCandidates(frames,{travel=.045,reversal=.009,still=.003,hold=.16,maxGap=.12}={}){
 const segments=splitBarSegments(frames,{maxGap}),out=[];
 for(const [segNo,seg] of segments.entries()){
  if(seg.length<5)continue;
  const y=seg.map((r,i)=>i===0||i===seg.length-1?r.barY:vbtMedian([seg[i-1].barY,r.barY,seg[i+1].barY]));
  let bottom=0,top=null,start=null,low=null,priorTop=null;
  for(let i=1;i<seg.length;i++){
   if(start===null){
    if(y[i]>=y[bottom]-still){if(y[i]>y[bottom]+still&&priorTop===null)priorTop=top??0;bottom=i;}
    if(y[bottom]-y[i]>=travel){start=bottom;low=i;}
   }else{
    if(y[i]<y[low]-still*.25){low=i;}
    const reversed=y[i]-y[low]>=reversal;
    const settled=i>low&&seg[i].t-seg[low].t>=hold&&y.slice(low,i+1).every(v=>Math.abs(v-y[low])<=still);
    if(reversed||settled){
     const a=seg[start],b=seg[low],duration=b.t-a.t,displacement=a.barY-b.barY;
     if(duration>=.15&&duration<=10&&displacement>=travel&&low-start>=3){
      let eccentric=null,pause=null;
      if(priorTop!==null&&priorTop<start&&y[start]-y[priorTop]>=travel){const from=y.findIndex((v,j)=>j>priorTop&&j<=start&&v-y[priorTop]>still),arrive=y.findIndex((v,j)=>j>=from&&j<=start&&v>=y[start]-still);if(from>=0&&arrive>=from){eccentric=seg[arrive].t-seg[from-1].t;pause=seg[start].t-seg[arrive].t;}}
      out.push({id:'rep-'+(out.length+1),segment:segNo,start:a.t,end:b.t,closedAt:seg[i].t,upSeconds:vbtRound(duration),downSeconds:eccentric===null?null:vbtRound(eccentric),bottomPauseSeconds:pause===null?null:vbtRound(pause),imageTravel:vbtRound(displacement,6),imageHeightsPerSecond:vbtRound(displacement/duration,6),samples:low-start+1,review:'pending',closure:reversed?'reversal':'plateau'});
     }
     top=low;priorTop=low;bottom=i;start=null;low=null;
    }
   }
  }
 }
 return out;
}
/** Review is manual and rep-specific; even accepted values remain projected estimates. */
export function measureVbt(candidates,calibration,reviewedIds=[]){
 const selected=new Set(reviewedIds);
 const rows=candidates.map(c=>{
  const confirmed=selected.has(c.id);
  const m=confirmed&&calibration?.valid===true&&vbtFinite(calibration.metersPerImageHeight)&&calibration.metersPerImageHeight>0?vbtRound(c.imageHeightsPerSecond*calibration.metersPerImageHeight):null;
  return {...c,review:confirmed?'user-confirmed':'pending',meanVelocityMps:m,displacementMeters:m===null?null:vbtRound(c.imageTravel*calibration.metersPerImageHeight),velocityLossPercent:null};
 });
 // Never combine different segments or skip unreviewed repetitions within a set.
 let fastest=null,segment=null,blocked=false;
 for(const r of rows){
  if(r.segment!==segment){segment=r.segment;fastest=null;blocked=false;}
  if(r.meanVelocityMps===null||r.meanVelocityMps<=0){blocked=true;continue;}
  if(blocked)continue;fastest=fastest===null?r.meanVelocityMps:Math.max(fastest,r.meanVelocityMps);
  r.velocityLossPercent=vbtRound(100*(1-r.meanVelocityMps/fastest),1);
 }
 const verified=rows.filter(r=>r.meanVelocityMps!==null);
 return {schema:VBT_VERSION,rows,calibrated:calibration?.valid===true,verifiedCount:verified.length,fastestObservedMps:verified.length?Math.max(...verified.map(r=>r.meanVelocityMps)):null};
}
export function syntheticVbtTrace(){
 const frames=[];let t=0;
 const phase=(from,to,seconds)=>{const n=Math.round(seconds*30);for(let i=0;i<n;i++){frames.push({t:vbtRound(t,6),tracked:true,barY:from+(to-from)*i/n});t+=1/30;}};
 for(const up of [.6,.8,1]){phase(.25,.65,.6);phase(.65,.65,.2);phase(.65,.25,up);phase(.25,.25,.3);}
 const calibration=calibrateVertical({a:{x:.2,y:.25,t:0},b:{x:.2,y:.65,t:0},distanceCm:40,width:320,height:640,geometryConfirmed:true,timeConfirmed:true});
 return {frames,calibration};
}
export function validateRpeObservations(data){
 if(!Array.isArray(data)||data.length>1000)throw Error('Invalid profile');
 const seen=new Set();return data.map(r=>{
  if(!r||!['squat','bench','deadlift'].includes(r.lift)||!vbtFinite(r.loadKg)||r.loadKg<=0||r.loadKg>1000||!vbtFinite(r.velocityMps)||r.velocityMps<=0||r.velocityMps>4||!vbtFinite(r.rpe)||r.rpe<5||r.rpe>10||Math.round(r.rpe*2)!==r.rpe*2||typeof r.session!=='string'||!r.session.trim()||r.session.length>50||r.intent!==true)throw Error('Invalid observation');
  const row={lift:r.lift,loadKg:r.loadKg,velocityMps:r.velocityMps,rpe:r.rpe,session:r.session.trim(),intent:true};const key=JSON.stringify(row);if(seen.has(key))throw Error('Duplicate observation');seen.add(key);return row;
 });
}
function fitVbtRpe(rows){
 const mx=rows.reduce((a,r)=>a+r.velocityMps,0)/rows.length,my=rows.reduce((a,r)=>a+r.rpe,0)/rows.length;
 const spread=rows.reduce((a,r)=>a+(r.velocityMps-mx)**2,0);
 if(spread<.001)return null;
 const slope=rows.reduce((a,r)=>a+(r.velocityMps-mx)*(r.rpe-my),0)/spread;
 if(!vbtFinite(slope)||slope>=0)return null;return {slope,intercept:my-slope*mx};
}
/** Explicit individual same-lift, same-load experimental fit; session-held-out CV, no extrapolation. */
export function estimatePersonalRpe(data,{lift,loadKg,velocityMps,measurementConfirmed=false}={}){
 const fail=(reason,n=0,sessions=0,mae=null)=>({available:false,reason,n,sessions,mae,predictedRpe:null});
 if(!measurementConfirmed||!vbtFinite(velocityMps)||velocityMps<=0)return fail('unconfirmed-measurement');
 let all;try{all=validateRpeObservations(data);}catch{return fail('invalid-profile');}
 const rows=all.filter(r=>r.lift===lift&&r.loadKg===loadKg),sessions=[...new Set(rows.map(r=>r.session))],n=rows.length;
 if(n<6||sessions.length<3)return fail('insufficient-personal-data',n,sessions.length);
 const min=Math.min(...rows.map(r=>r.velocityMps)),max=Math.max(...rows.map(r=>r.velocityMps));
 if(max-min<.1||Math.max(...rows.map(r=>r.rpe))-Math.min(...rows.map(r=>r.rpe))<1.5)return fail('insufficient-range',n,sessions.length);
 if(velocityMps<min||velocityMps>max)return fail('outside-observed-range',n,sessions.length);
 const model=fitVbtRpe(rows);if(!model)return fail('non-negative-relationship',n,sessions.length);
 const errors=[];
 for(const day of sessions){const fit=fitVbtRpe(rows.filter(r=>r.session!==day));if(!fit)return fail('unstable-held-out-fit',n,sessions.length);for(const r of rows.filter(r=>r.session===day))errors.push(Math.abs(fit.intercept+fit.slope*r.velocityMps-r.rpe));}
 const mae=errors.reduce((a,b)=>a+b,0)/errors.length;
 if(mae>1)return fail('high-held-out-error',n,sessions.length,vbtRound(mae,2));
 const raw=model.intercept+model.slope*velocityMps;if(raw<5||raw>10)return fail('outside-rpe-range',n,sessions.length,vbtRound(mae,2));
 return {available:true,reason:'experimental-personal-fit',n,sessions:sessions.length,mae:vbtRound(mae,2),predictedRpe:vbtRound(raw,1),observedVelocityRange:[min,max],notValidated:true};
}

/** Synchronize image geometry near measured boundaries, never interpolate or generate judge flags. */
export function syncVbtPose(rep,samples,{sameVideo=false,maxOffset=.12}={}){
 if(!sameVideo||!rep||!Array.isArray(samples)||!vbtFinite(maxOffset)||maxOffset<=0)return {start:null,end:null};
 const pick=at=>{
  let best=null;for(const s of samples){if(s?.status!=='measured'||!vbtFinite(s.t)||Math.abs(s.t-at)>maxOffset+1e-9)continue;if(!best||Math.abs(s.t-at)<Math.abs(best.t-at))best=s;}
  if(!best)return null;
  return {t:best.t,offsetSeconds:vbtRound(best.t-at),angles:Object.fromEntries(Object.entries(best.angles??{}).map(([k,n])=>[k,vbtFinite(n)?n:null])),torsoLean:vbtFinite(best.torsoLean)?best.torsoLean:null};
 };return {start:pick(rep.start),end:pick(rep.end)};
}
