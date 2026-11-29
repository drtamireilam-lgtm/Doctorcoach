// Coverage measures visible two-dimensional joint estimates, never accuracy or judging eligibility.
const coverageDefinitions={squat:{left:['leftKnee','leftHip'],right:['rightKnee','rightHip']},deadlift:{left:['leftKnee','leftHip'],right:['rightKnee','rightHip']},bench:{left:['leftElbow'],right:['rightElbow']}};
export function summarizeLiftPoseCoverage(samples,lift){
 const rules=coverageDefinitions[lift];
 if(!rules||!Array.isArray(samples)||samples.length>18000)throw Error('Invalid pose coverage input');
 const total=samples.length,channels=Object.fromEntries([...rules.left,...rules.right].map(k=>[k,0]));
 let validLeft=0,validRight=0,bilateral=0,anySide=0,ambiguous=0,unavailable=0;
 for(const s of samples){
  if(s?.personCount>1||s?.status==='ambiguous'){ambiguous++;continue;}
  if(s?.status!=='measured'||s.personCount!==1){unavailable++;continue;}
  const available=k=>Number.isFinite(s.angles?.[k])&&s.angles[k]>=0&&s.angles[k]<=180;
  for(const k of Object.keys(channels))if(available(k))channels[k]++;
  const l=rules.left.every(available),r=rules.right.every(available);
  validLeft+=Number(l);validRight+=Number(r);bilateral+=Number(l&&r);anySide+=Number(l||r);
  if(!l&&!r)unavailable++;
 }
 return {lift,total,validLeft,validRight,bilateral,anySide,ambiguous,unavailable,coveragePercent:total?Math.round(anySide/total*1000)/10:null,channels,definition:rules,independentlyValidated:false,judgingEligible:false};
}
