// IPF 2026 v3 (4.2): image-plane surface review, not official judging.
// Top surface of shoulder vs underside of elbow, separately for both sides.
const benchPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function assessBenchDepth(marks={},evidence={},uncertainty=.012){
 const validBand=Number.isFinite(uncertainty)&&uncertainty>=.003&&uncertainty<=.1;
 const sides={};
 for(const side of ['left','right']){
  const pair=marks[side]??{},shoulder=benchPoint(pair.shoulder)?pair.shoulder:null,elbow=benchPoint(pair.elbow)?pair.elbow:null;
  const difference=shoulder&&elbow?elbow.y-shoulder.y:null;
  const confirmed=validBand&&evidence.bottom===true&&evidence.level===true&&evidence[side]===true&&difference!==null;
  const result=!confirmed?'unknown':difference>uncertainty?'pass':difference< -uncertainty?'fail':'unknown';
  sides[side]={result,confirmed,difference};
 }
 // One reviewed shallow side proves the marked depth requirement was not met;
 // a pass requires evidence from BOTH sides of the same attempt/bottom frame.
 const results=Object.values(sides).map(s=>s.result);
 return {state:results.includes('fail')?'fail':results.every(s=>s==='pass')?'pass':'unknown',sides,uncertainty,source:'manual-surface-marks',officialJudgment:null};
}
// Bar pause is a sampled stillness observation, NOT an IPF fixed time threshold.
// Only trusted contiguous actual bar measurements; no wrist, inferred or missing samples.
export function observeBenchPause(samples,candidate,{band=.003,maxGap=.25}={}){
 const none=reason=>({status:'unknown',reason,duration:null,officialJudgment:null});
 if(!Array.isArray(samples)||!candidate||!['pose-cycle-candidate','bench-reviewed-cycle'].includes(candidate.kind)||!Number.isFinite(band)||band<.001||band>.01||!Number.isFinite(maxGap)||maxGap<=0||maxGap>.25)return none('missing-cycle');
 const {descentStart,bottomAt,ascentEnd}=candidate;
 if(![descentStart,bottomAt,ascentEnd].every(Number.isFinite)||descentStart>=bottomAt||bottomAt>=ascentEnd)return none('missing-cycle');
 const eligible=s=>s?.tracked===true&&s.metricEligible===true&&Number.isFinite(s.barY)&&s.barY>=0&&s.barY<=1&&Number.isFinite(s.t);
 const span=samples.filter(s=>Number.isFinite(s?.t)&&s.t>=descentStart-.1&&s.t<=ascentEnd+.1);
 if(span.length<5)return none('insufficient-bar-samples');
 let prior=null;for(const s of span){if(prior!==null&&s.t<=prior)return none('non-monotonic');prior=s.t;}
 if(span.some(s=>!eligible(s)))return none('missing-bar-evidence');
 if(span.some((s,i)=>i>0&&(s.t-span[i-1].t>maxGap+1e-9||s.breakBefore||s.manualCheckpoint)))return none('bar-gap');
 const peak=span.reduce((best,s,i)=>s.barY>span[best].barY?i:best,0);
 if(Math.abs(span[peak].t-bottomAt)>.45)return none('bottom-mismatch');
 const bottom=span[peak].barY;
 if(bottom-Math.min(...span.slice(0,peak+1).map(s=>s.barY))<.02||bottom-Math.min(...span.slice(peak).map(s=>s.barY))<.02)return none('no-bracketed-bar-motion');
 let start=peak,end=peak;
 while(start>0&&bottom-span[start-1].barY<=band)start--;
 while(end<span.length-1&&bottom-span[end+1].barY<=band)end++;
 if(end===start||start===0||end===span.length-1)return none('insufficient-stillness-samples');
 return {status:'observed',duration:Math.round((span[end].t-span[start].t)*1000)/1000,start:span[start].t,end:span[end].t,sampleCount:end-start+1,resolution:maxGap,source:'sampled-bar-stillness',officialJudgment:null};
}
// Research context only. A 2D torso projection depends on camera angle.
// Never infer a flat bench, identity, legal lift or exclude a candidate automatically.
export function benchTorsoContext(samples,candidate,{width,height}={}){
 const none={projection:'unknown',observed:0,officialJudgment:null};
 if(!Array.isArray(samples)||!candidate||!Number.isFinite(width)||!Number.isFinite(height)||width<16||height<16||!['left','right'].includes(candidate.side)||!Number.isFinite(candidate.descentStart)||!Number.isFinite(candidate.ascentEnd))return none;
 const window=samples.filter(s=>s.t>=candidate.descentStart&&s.t<=candidate.ascentEnd);
 const values=[];
 const [a,b]=candidate.side==='left'?[11,23]:[12,24];
 for(const s of window){
  const p=s.points?.[a],q=s.points?.[b];if(s.status!=='measured'||s.personCount!==1||!benchPoint(p)||!benchPoint(q)||!Number.isFinite(p.visibility)||!Number.isFinite(q.visibility)||p.visibility<.65||q.visibility<.65)continue;
  const dx=(p.x-q.x)*width,dy=(p.y-q.y)*height,length=Math.hypot(dx,dy);if(length<Math.min(width,height)*.04)continue;
  values.push(Math.abs(dx)/length);
 }
 if(values.length<5||values.length/window.length<.8)return {...none,observed:values.length};
 values.sort((a,b)=>a-b);const median=values[Math.floor(values.length/2)];
 return {projection:median>=.75?'horizontal-image':median<=.25?'upright-image':'oblique-image',observed:values.length,medianHorizontalFraction:median,officialJudgment:null};
}
