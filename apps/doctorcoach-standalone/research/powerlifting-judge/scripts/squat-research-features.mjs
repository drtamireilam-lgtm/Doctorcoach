// Research-only features from the exact Judge pose and motion implementation.
// General source form labels are NOT IPF depth decisions. No personal identity features.
import fs from 'node:fs';
import {validatePoseTrace,summarizePose} from '../src/pose.mjs';
import {analyzePoseMotion} from '../src/pose-motion.mjs';
import {simpleFemurAxis} from '../src/simple-review.mjs';
const [input,out]=process.argv.slice(2);
if(!input||!out)throw Error('Usage: node scripts/squat-research-features.mjs manifest.json features.json');
const rows=JSON.parse(fs.readFileSync(input,'utf8'));
const finite=v=>Number.isFinite(v);
function q(values,p){const arr=values.filter(finite).sort((a,b)=>a-b);if(!arr.length)return null;const i=(arr.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return arr[lo]+(arr[hi]-arr[lo])*(i-lo);}
const spread=a=>a.filter(finite).length?q(a,.9)-q(a,.1):null;
const versions={model:'59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',features:'squat-form-v1'};
function features(r){
 const base={id:r.id,group:r.group,split:r.split,quality:r.quality,view:r.view};
 if(!r.trace||!fs.existsSync(r.trace))return {...base,status:'missing'};
 try {
  const {samples,width,height}=validatePoseTrace(JSON.parse(fs.readFileSync(r.trace,'utf8')));
  const summary=summarizePose(samples), motion=analyzePoseMotion(samples,'squat',{width,height});
  const side=motion.side, same=samples.filter(s=>s.status==='measured'&&s.personCount===1);
  const femur=side?same.map(s=>simpleFemurAxis(s,width,height,side)?.angle):[];
  const k=same.map(s=>s.angles?.[side+'Knee']),h=same.map(s=>s.angles?.[side+'Hip']);
  const lean=same.map(s=>s.torsoLean);
  const kneeDiff=same.map(s=>finite(s.angles?.leftKnee)&&finite(s.angles?.rightKnee)?Math.abs(s.angles.leftKnee-s.angles.rightKnee):null);
  const hipDiff=same.map(s=>finite(s.angles?.leftHip)&&finite(s.angles?.rightHip)?Math.abs(s.angles.leftHip-s.angles.rightHip):null);
  const f={kneeLow:q(k,.1),hipLow:q(h,.1),femurLow:q(femur,.1),kneeRange:spread(k),hipRange:spread(h),torsoLeanHigh:q(lean,.9),kneeAsymmetry:q(kneeDiff,.9),hipAsymmetry:q(hipDiff,.9)};
  const useful=same.length>=10&&motion.coveragePercent>=50&&[k,h,femur].every(a=>a.filter(finite).length>=8);
  return {...base,status:'processed',frames:summary.total,measured:summary.statuses.measured,coverage:motion.coveragePercent,candidates:motion.completeCandidates,usable:useful,features:f,officialJudgment:null};
 }catch(e){return {...base,status:'error',error:String(e.message)};}
}
const result=rows.map(features);
fs.writeFileSync(out,JSON.stringify({schema:'dc-squat-research-features-v1',versions,rows:result},null,2));
console.log({processed:result.filter(r=>r.status==='processed').length,usable:result.filter(r=>r.usable).length});
