// Descriptive local repetition comparisons. Never infer fatigue, technique quality, identity, actual speed or recommended load.
const tiFinite=Number.isFinite,tiRound=n=>Math.round(n*1000)/1000,tiN=(n,a,b)=>tiFinite(n)&&n>=a&&n<=b;
const tiObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const tiMetrics=['ascentSeconds','angleExcursion','projectedTravel'];
const tiMedian=values=>{const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);return tiRound(a.length%2?a[i]:(a[i-1]+a[i])/2);};
export const TECHNIQUE_SERIES_SCHEMA='dc-technique-series-v1';
/** Limit and canonicalize untrusted imported summaries; never trust precomputed interpretations. */
export function parseTechniqueSeries(input){
 const bad=()=>new Error('Invalid local technique series');
 if(!tiObject(input)||input.schema!==TECHNIQUE_SERIES_SCHEMA||input.source!=='local-video'||!['squat','bench','deadlift'].includes(input.lift)||!['left','right'].includes(input.side)||!tiN(input.duration,.001,3600)||input.reviewOnly!==true||input.independentlyValidated!==false||input.automaticLoadAdjustment!==false||!Number.isInteger(input.excluded)||!tiN(input.excluded,0,1800)||!Array.isArray(input.groups)||input.groups.length<1||input.groups.length>300)throw bad();
 let count=0,prevEnd=-1,prevBottom=-1;
 const groups=input.groups.map(g=>{
  if(!Array.isArray(g)||!g.length||g.length>300)throw bad();let prior=null;
  return g.map(r=>{
   if(++count>300||!tiObject(r)||!tiN(r.start,0,input.duration+.001)||!tiN(r.bottom,r.start,input.duration+.001)||!tiN(r.end,r.bottom,input.duration+.001)||r.bottom<=prevBottom||r.end<=prevEnd||r.start<prevEnd-.251||!tiN(r.ascentSeconds,.349,8.001)||Math.abs(r.ascentSeconds-(r.end-r.bottom))>.002||!tiN(r.angleExcursion,30,180)||!tiN(r.projectedTravel,.025,2)||!tiN(r.maxGapSeconds,.001,.251)||!Number.isInteger(r.samples)||!tiN(r.samples,4,1800))throw bad();
   if(input.lift==='deadlift'?(r.descentSeconds!==null||Math.abs(r.start-r.bottom)>.001):(!tiN(r.descentSeconds,.349,8.001)||Math.abs(r.descentSeconds-(r.bottom-r.start))>.002))throw bad();
   if(prior&&r.start-prior.end>30)throw bad(); // a long rest must be a separate comparison group
   if(r.end-r.start>(r.samples-1)*r.maxGapSeconds+.002)throw bad();
   prior=r;prevEnd=r.end;prevBottom=r.bottom;
   return {start:r.start,bottom:r.bottom,end:r.end,ascentSeconds:r.ascentSeconds,descentSeconds:r.descentSeconds,angleExcursion:r.angleExcursion,projectedTravel:r.projectedTravel,maxGapSeconds:r.maxGapSeconds,samples:r.samples};
  });
 });
 return {schema:TECHNIQUE_SERIES_SCHEMA,source:'local-video',lift:input.lift,side:input.side,duration:input.duration,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,excluded:input.excluded,groups};
}
export function exportTechniqueSeries(evidence){
 if(!evidence?.methods?.pose?.full||!evidence.series?.groups?.length)throw Error('Complete recording and observed series required');
 return parseTechniqueSeries({schema:TECHNIQUE_SERIES_SCHEMA,source:evidence.source,lift:evidence.lift,side:evidence.series.side,duration:evidence.duration,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,excluded:evidence.series.excluded,groups:evidence.series.groups});
}
/** First and last pairs only, within a single observed run; no prediction through gaps. */
export function summarizeTechniqueSeries(input){
 const r=parseTechniqueSeries(input);
 return r.groups.map(g=>{
  const median=Object.fromEntries(tiMetrics.map(k=>[k,tiMedian(g.map(x=>x[k]))]));
  const change=g.length<4?null:Object.fromEntries(tiMetrics.map(k=>{
   const early=tiMedian(g.slice(0,2).map(x=>x[k])),late=tiMedian(g.slice(-2).map(x=>x[k]));
   return [k,{early,late,delta:tiRound(late-early)}];
  }));
  // Each timing estimate has two sampled endpoints; use a conservative resolution band, not statistical uncertainty.
  const timingResolutionSeconds=tiRound(2*Math.max(...g.map(x=>x.maxGapSeconds)));
  return {count:g.length,median,change,timingResolutionSeconds,ascentChangeBeyondResolution:change&&Math.abs(change.ascentSeconds.delta)>timingResolutionSeconds};
 });
}
/** Explicit manual context; same load, lift, viewed side, rep counts and recording setup required. */
export function compareTechniqueSets(first,second,contextA,contextB,setupAttested=false){
 const fail=reason=>({available:false,reason});let a,b;try{a=parseTechniqueSeries(first);b=parseTechniqueSeries(second);}catch{return fail('invalid-report');}
 if(!setupAttested)return fail('setup-not-confirmed');
 if(JSON.stringify(a)===JSON.stringify(b))return fail('duplicate-report');
 if(a.lift!==b.lift||a.side!==b.side)return fail('different-lift-or-side');
 if(a.groups.length!==1||b.groups.length!==1||a.excluded||b.excluded||a.groups[0].length<2||b.groups[0].length<2)return fail('insufficient-contiguous-candidates');
 const valid=c=>tiObject(c)&&tiN(c.weight,0,1000)&&Number.isInteger(c.reps)&&tiN(c.reps,1,35)&&tiN(c.rpe,1,10);
 if(!valid(contextA)||!valid(contextB))return fail('missing-context');
 if(contextA.reps!==a.groups[0].length||contextB.reps!==b.groups[0].length)return fail('repetition-count-mismatch');
 if(contextA.weight!==contextB.weight||contextA.reps!==contextB.reps)return fail('different-load-or-reps');
 const x=summarizeTechniqueSeries(a)[0],y=summarizeTechniqueSeries(b)[0],delta=Object.fromEntries(tiMetrics.map(k=>[k,tiRound(y.median[k]-x.median[k])]));
 return {available:true,delta,reportedRpeChange:tiRound(contextB.rpe-contextA.rpe),timingResolutionSeconds:Math.max(x.timingResolutionSeconds,y.timingResolutionSeconds),reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false};
}
