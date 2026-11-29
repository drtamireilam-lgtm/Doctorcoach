// Aggregate-only research audit: no video, landmarks, filenames or participant IDs exported.
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';
import {analyzePoseMotion} from '../src/pose-motion.mjs';
import {poseMotionRuns} from '../src/motion.mjs';
const [intake,deadliftDir,out]=process.argv.slice(2);if(!intake||!deadliftDir||!out)throw Error('Usage: audit-pose-motion.mjs <existing-intake> <deadlift-poses> <output-json>');
const groups={};
async function inspect(dir,files,lift,category){
 for(const file of files){const d=JSON.parse(await readFile(join(dir,file),'utf8'));if(d.modelSha256!==POSE_MODEL_SHA||d.sampleFps!==5)throw Error('Model or sampling mismatch');
  const {samples}=validatePoseTrace(d),prior=poseMotionRuns(samples,d),r=analyzePoseMotion(samples,lift,d),g=groups[category(file)]??={clips:0,samples:0,observed:0,oldTorsoClipsWith2s:0,newFixedSideClipsWith2s:0,clipsWithCandidates:0,clipsWithComplete:0,clipsWithPartial:0,completeCandidates:0,partialCandidates:0};
  g.clips++;g.samples+=samples.length;g.observed+=r.observed;g.oldTorsoClipsWith2s+=Number(prior.longestSeconds>=2);g.newFixedSideClipsWith2s+=Number(r.longestSeconds>=2);g.clipsWithCandidates+=Number(r.rows.length>0);g.clipsWithComplete+=Number(r.completeCandidates>0);g.clipsWithPartial+=Number(r.partialCandidates>0);g.completeCandidates+=r.completeCandidates;g.partialCandidates+=r.partialCandidates;
 }
}
const files=async dir=>(await readdir(dir)).filter(f=>f.endsWith('.json')).sort();
const squat=join(intake,'pose-squat'),bench=join(intake,'pose-bench-windows'),studio=join(intake,'pose-studio');
await inspect(squat,await files(squat),'squat',f=>'bodyweight-squat-'+f.split('_').at(-1).split('.')[0]);
await inspect(bench,await files(bench),'bench',()=> 'competition-bench-windows');
await inspect(studio,['ymove-squat.json'],'squat',()=> 'studio-squat');
await inspect(studio,['ymove-bench.json'],'bench',()=> 'studio-bench');
await inspect(deadliftDir,await files(deadliftDir),'deadlift',()=> 'public-deadlift-selected');
const report={schema:'dc-pose-motion-audit-v1',modelSha256:POSE_MODEL_SHA,samplingHz:5,groups,limitations:['observability only; no independent rep boundary or negative clip labels','bodyweight good/bad form labels do not establish motion count or technical correctness','studio clips inspected visually after detector output; not blinded','selected deadlift clips are a deterministic sample, not a held-out validation set','no athlete identity, official judgment, physical speed or load recommendation']};
await writeFile(out,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
