// Verify Python's deployment-neutral logistic coefficients against held-out predictions.
// Does not change production source or convert quality labels into referee decisions.
import fs from 'node:fs';
const [featuresPath,modelPath,reportPath]=process.argv.slice(2);
if(!featuresPath||!modelPath||!reportPath)throw Error('Usage: node scripts/check-squat-research.mjs features.json research-model.json report.json');
const raw=JSON.parse(fs.readFileSync(featuresPath,'utf8'));
const models=JSON.parse(fs.readFileSync(modelPath,'utf8'));
const report=JSON.parse(fs.readFileSync(reportPath,'utf8'));
const byId=new Map(raw.rows.map(r=>[r.id,r]));
let count=0,maxError=0;
for(const p of report.holdoutPredictions){
 const r=byId.get(p.id),m=models.models[p.view];
 if(!r?.usable||r.split!=='holdout'||!m)throw Error('Invalid independent prediction row');
 const z=m.intercept+m.features.reduce((sum,k,i)=>{
  const val=Number.isFinite(r.features[k])?r.features[k]:m.impute[i];
  if(!Number.isFinite(val)||!Number.isFinite(m.mean[i])||!(m.scale[i]>0)||!Number.isFinite(m.coef[i]))throw Error('Invalid research coefficient');
  return sum+m.coef[i]*(val-m.mean[i])/m.scale[i];
 },0);
 const prob=1/(1+Math.exp(-z)),err=Math.abs(prob-p.pGood);
 if(err>1e-8)throw Error('Python/JavaScript parity failed');
 count++;maxError=Math.max(maxError,err);
}
console.log({checked:count,maxAbsoluteError:maxError,officialJudging:false});
