// Aggregate-only retrospective benchmark on MyDeadlift v1's published single-repetition clips.
import {readdir,readFile,writeFile} from 'node:fs/promises';import {join} from 'node:path';import {execFileSync} from 'node:child_process';
import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';import {analyzePoseMotion} from '../src/pose-motion.mjs';import {buildTechniqueEvidence} from '../src/technique.mjs';import {techniquePilotQuality} from '../src/technique-pilot.mjs';
const [videos,traces,csv,priorAngleDir,out]=process.argv.slice(2);if(!out)throw Error('Usage: videos traces published-csv earlier-angle-input out');
const labelRows=new Map();for(const line of (await readFile(csv,'utf8')).trim().split(/\r?\n/).slice(1)){const [split,label,file]=line.split(';');if(!['training','testing'].includes(split)||!file?.endsWith('.mp4'))throw Error('CSV format');const prior=labelRows.get(file);if(prior&&(prior.split!==split||prior.label!==label))throw Error('Conflicting labels');labelRows.set(file,{split,label});}
const files=(await readdir(videos)).filter(f=>f.endsWith('.mp4')).sort(),earlier=new Set((await readdir(priorAngleDir)).filter(f=>f.endsWith('.mp4')));
if(files.length!==191||labelRows.size!==191||files.some(f=>!labelRows.has(f)))throw Error('Dataset not complete');
const groups={};const metric=()=>({exactOne:0,zero:0,moreThanOne:0,absoluteCountError:0,totalCandidates:0});
for(const file of files){
 const d=JSON.parse(await readFile(join(traces,file.replace(/\.mp4$/,'.json')),'utf8'));if(d.modelSha256!==POSE_MODEL_SHA||d.sampleFps!==5)throw Error('Model or sampling mismatch');
 const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',join(videos,file)],{encoding:'utf8'}).trim());
 const {samples}=validatePoseTrace(d),pose=analyzePoseMotion(samples,'deadlift',d),motion={source:'local-video',lift:'deadlift',poseMotion:pose,rows:[],partialCandidates:0};
 const evidence=buildTechniqueEvidence({motion,source:'local-video',poseSource:'local-model',poseSamples:samples,duration,width:d.width,height:d.height}),q=techniquePilotQuality(evidence),label=labelRows.get(file);
 const keys=['all',label.split,label.split+'-'+file.split('_')[0],file.split('_')[0],earlier.has(file)?'previous-angle-selection':'outside-previous-angle-selection'];
 for(const k of keys){const g=groups[k]??={clips:0,fullScan:0,totalFrames:0,usableFrames:0,raw:metric(),alternative:metric(),partialCandidates:0,rawNoCandidateWithCoverage80:0};
  g.clips++;g.fullScan+=Number(evidence.methods.pose.full);g.totalFrames+=samples.length;g.usableFrames+=q?.observed??0;g.partialCandidates+=evidence.partialPose;
  // An incomplete scan is not counted as an exact detection, even if it produced events.
  for(const [field,method] of [['raw','pose'],['alternative','pose-refined']]){const m=g[field],count=evidence.methods[method].full?evidence.methods[method].events.length:0;m.exactOne+=Number(count===1);m.zero+=Number(count===0);m.moreThanOne+=Number(count>1);m.absoluteCountError+=Math.abs(count-1);m.totalCandidates+=count;}
  g.rawNoCandidateWithCoverage80+=Number(evidence.methods.pose.full&&evidence.methods.pose.events.length===0&&(q?.coveragePercent??0)>=80);
 }
}
const result={schema:'dc-published-rep-count-audit-v1',source:'MyDeadlift Dataset, Conanta & Virginia (2026), DOI 10.17632/w5prmmxyt9.1, CC BY 4.0',labelDefinition:'Published dataset documentation states each of the 191 clips contains one complete repetition. No event timestamps or negative clips.',modelSha256:POSE_MODEL_SHA,samplingHz:5,groups,limitations:['Retrospective development evaluation; previously used clips and dataset, not a new blinded holdout. Published split preserved; pose model not retrained or tuned.','Count agreement is not event-level precision/recall, timing accuracy or form classification. Published movement classes are strata, not predicted labels.','Incomplete scans counted as zero to retain denominator. All recordings single positive repetitions; no specificity estimates.','Pose traces from Python IMAGE inference with same pinned model, not browser runtime validation.']};
await writeFile(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
