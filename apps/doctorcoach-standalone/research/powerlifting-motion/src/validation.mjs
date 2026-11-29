import {summarizeLiftPoseCoverage} from './pose-coverage.mjs';
// Descriptive error and coverage summaries. No claim of independent validation.
import {BIO_JOINTS} from './biomechanics.mjs';
const valFinite=Number.isFinite;
const valRound=n=>Math.round(n*1000)/1000;
export function summarizeErrors(errors){
 if(!Array.isArray(errors)||errors.some(n=>!valFinite(n)))throw Error('Invalid errors');
 if(!errors.length)return {n:0,mae:null,rmse:null,bias:null,p95Absolute:null,maxAbsolute:null};
 const a=errors.map(Math.abs).sort((x,y)=>x-y),n=a.length;
 return {n,mae:valRound(a.reduce((s,x)=>s+x,0)/n),rmse:valRound(Math.sqrt(errors.reduce((s,x)=>s+x*x,0)/n)),bias:valRound(errors.reduce((s,x)=>s+x,0)/n),p95Absolute:valRound(a[Math.ceil(.95*n)-1]),maxAbsolute:valRound(a.at(-1))};
}
export function validateAngleReference(data){
 if(data?.schema!=='dc-angle-reference-v1'||!Array.isArray(data.samples)||!data.samples.length||data.samples.length>1800)throw Error('Invalid angle reference');
 let last=-1;return data.samples.map(s=>{
  if(!valFinite(s?.t)||s.t<0||s.t<=last||!s.angles||typeof s.angles!=='object'||Array.isArray(s.angles))throw Error('Invalid reference time or angles');last=s.t;
  const angles={};for(const [k,n] of Object.entries(s.angles)){if(!BIO_JOINTS.includes(k)||!valFinite(n)||n<0||n>(k==='torsoLean'?90:180))throw Error('Invalid reference angle');angles[k]=n;}
  if(!Object.keys(angles).length)throw Error('Empty reference');return {t:s.t,angles};
 });
}
/** Compare time-matched, user-attested blind image-angle reference; never label as independent validation. */
export function compareAngleReference(samples,reference,{sameRecording=false,blinded=false,source='',maxOffset=.035}={}){
 const fail=reason=>({available:false,reason,independentlyValidated:false});
 if(source!=='local-model'||!sameRecording||!blinded)return fail('local-model-and-attestations-required');
 if(!valFinite(maxOffset)||maxOffset<=0||maxOffset>.05)return fail('invalid-time-tolerance');
 if(!Array.isArray(samples)||!samples.length||samples.length>1800)return fail('no-local-pose');
 let refs;try{refs=validateAngleReference({schema:'dc-angle-reference-v1',samples:reference});}catch{return fail('invalid-reference');}
 let prev=-1;for(const s of samples){if(!valFinite(s?.t)||s.t<0||s.t<=prev)return fail('invalid-model-timestamps');prev=s.t;}
 const pairs=[],used=new Set();
 for(const ref of refs){
  let nearest=null;for(const s of samples){if(!nearest||Math.abs(s.t-ref.t)<Math.abs(nearest.t-ref.t))nearest=s;}
  if(!nearest||Math.abs(nearest.t-ref.t)>maxOffset+1e-9||used.has(nearest))continue;
  used.add(nearest);
  if(nearest.status!=='measured'||nearest.personCount!==1)continue;
  const errors={};for(const [k,n] of Object.entries(ref.angles)){const v=k==='torsoLean'?nearest.torsoLean:nearest.angles?.[k];if(valFinite(v)&&v>=0&&v<=(k==='torsoLean'?90:180))errors[k]=valRound(v-n);}
  if(Object.keys(errors).length)pairs.push({referenceTime:ref.t,modelTime:nearest.t,errors});
 }
 const joints=Object.fromEntries(BIO_JOINTS.map(k=>{const requested=refs.filter(r=>k in r.angles).length,errors=pairs.map(r=>r.errors[k]).filter(valFinite);return [k,{requested,matched:errors.length,...summarizeErrors(errors)}];}));
 return {available:pairs.length>0,reason:pairs.length?'user-attested-image-reference':'no-matched-observed-angles',referenceFrames:refs.length,matchedFrames:pairs.length,maxOffsetSeconds:maxOffset,joints,independentlyValidated:false,pairs};
}
export function buildValidationReview({source='',frames=[],biomechanics=null,poseSamples=[],poseSource='',lift='squat'}={}){
 const real=source==='local-video',eligible=real?frames.filter(f=>f.tracked===true&&f.metricEligible===true&&valFinite(f.x)&&valFinite(f.barY)&&f.x>=0&&f.x<=1&&f.barY>=0&&f.barY<=1).length:0;
 const rows=real&&biomechanics?.source==='local-video'?biomechanics.rows??[]:[];
 const pose=real&&poseSource==='local-model'?poseSamples:[];
 return {schema:'dc-validation-review-v1',source,independentlyValidated:false,productionReady:false,
 track:{total:real?frames.length:0,eligible,unavailable:real?frames.length-eligible:0,coveragePercent:real&&frames.length?valRound(eligible*100/frames.length):null},
 repetitions:{candidates:rows.length,paths:rows.filter(r=>r.validPath).length,reviewed:rows.filter(r=>r.validPath&&r.review==='user-confirmed').length,conditionalPhysical:rows.filter(r=>r.physicalCm!==null).length},
 pose:{total:pose.length,measured:pose.filter(s=>s.status==='measured'&&s.personCount===1).length,liftCoverage:summarizeLiftPoseCoverage(pose,lift)},limits:['not-independent-validation','no-3d-or-sensor-ground-truth','manual-review-required']};
}
