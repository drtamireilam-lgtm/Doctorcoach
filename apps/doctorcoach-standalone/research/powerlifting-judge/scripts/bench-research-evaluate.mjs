import fs from 'node:fs';
import {validatePoseTrace,summarizePose} from '../src/pose.mjs';
import {analyzePoseMotion} from '../src/pose-motion.mjs';
import {benchTorsoContext,observeBenchPause} from '../src/bench-review.mjs';
const [manifestPath,outPath]=process.argv.slice(2);
if(!manifestPath||!outPath)throw Error('Usage: node scripts/bench-research-evaluate.mjs manifest.json report.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
const rows=manifest.map(r=>{
 const base={id:r.id,exercise:r.exercise,group:r.group??null};
 if(!r.trace||!fs.existsSync(r.trace))return {...base,status:'missing',officialJudgment:null};
 const t=validatePoseTrace(JSON.parse(fs.readFileSync(r.trace,'utf8')));
 const a=analyzePoseMotion(t.samples,'bench',t);
 const candidates=a.rows.map(c=>({candidate:c,torso:benchTorsoContext(t.samples,c,t),pause:r.barTrace?observeBenchPause(JSON.parse(fs.readFileSync(r.barTrace,'utf8')),c,{maxGap:r.maxGap??.25}):null}));
 return {...base,status:'processed',frames:t.samples.length,measured:summarizePose(t.samples).statuses.measured,coverage:a.coveragePercent,candidates,officialJudgment:null};
});
const summary={schema:'dc-bench-research-v1',total:rows.length,processed:rows.filter(r=>r.status==='processed').length,frames:rows.reduce((n,r)=>n+(r.frames??0),0),officialAccuracy:null,rows};
fs.writeFileSync(outPath,JSON.stringify(summary,null,2));
console.log({processed:summary.processed,frames:summary.frames});
