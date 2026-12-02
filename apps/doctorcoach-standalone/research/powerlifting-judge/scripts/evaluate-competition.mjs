// Benchmark the existing application on local authorized pose traces.
// Never infer a judging decision from an athlete name, result weight or geometry.
import fs from 'node:fs';
import {validatePoseTrace,summarizePose} from '../src/pose.mjs';
import {analyzePoseMotion,analyzeDeadliftReversal} from '../src/pose-motion.mjs';
const [manifestPath,outputPath] = process.argv.slice(2);
if(!manifestPath||!outputPath) throw Error('Usage: node scripts/evaluate-competition.mjs manifest.json report.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
if(!Array.isArray(manifest)) throw Error('Expected manifest array');
const ids=new Set(),groups=new Map();
for(const r of manifest){
 if(!r.id||ids.has(r.id)||!['squat','bench','deadlift'].includes(r.lift)||!['development','holdout','integration'].includes(r.split)||!r.group) throw Error('Invalid manifest row');
 ids.add(r.id);
 if(groups.has(r.group)&&groups.get(r.group)!==r.split) throw Error('Group leakage: '+r.group);
 groups.set(r.group,r.split);
}
const rows=manifest.map(r=>{
 const base={id:r.id,lift:r.lift,split:r.split,officialResult:r.officialResult??null};
 if(!r.trace||!fs.existsSync(r.trace)) return {...base,status:'missing-trace',judgment:null};
 try{
  const trace=validatePoseTrace(JSON.parse(fs.readFileSync(r.trace,'utf8')));
  const {samples,width,height}=trace;
  const pose=summarizePose(samples),motion=analyzePoseMotion(samples,r.lift,{width,height});
  const reversal=r.lift==='deadlift'?analyzeDeadliftReversal(samples,{width,height}):null;
  return {...base,status:'processed',frames:pose.total,statuses:pose.statuses,coveragePercent:motion.coveragePercent,completeCandidates:motion.completeCandidates,partialCandidates:motion.partialCandidates,reversalCandidates:reversal?.events.length??null,judgment:null};
 }catch(e){return {...base,status:'error',error:String(e.message),judgment:null};}
});
const counts={total:rows.length,processed:rows.filter(r=>r.status==='processed').length,missing:rows.filter(r=>r.status==='missing-trace').length,errors:rows.filter(r=>r.status==='error').length};
const report={schema:'dc-competition-baseline-v1',counts,officialAccuracy:null,reason:'Pose geometry and motion candidates are not official judging verdicts; no accuracy is calculated without independent verified labels and a validated judgment path.',rows};
fs.writeFileSync(outputPath,JSON.stringify(report,null,2)); console.log(counts);
