// Reproducible manually seeded studio benchmark; no frames or identifiers exported.
import fs from 'node:fs';import {execFileSync} from 'node:child_process';
import {RecoveryHubTracker} from '../src/tracker.mjs';import {validatePoseTrace,POSE_MODEL_SHA} from '../src/pose.mjs';import {buildMotionReview} from '../src/motion.mjs';import {buildTechniqueEvidence} from '../src/technique.mjs';
const [video,poseFile,out]=process.argv.slice(2);if(!video||!poseFile||!out)throw Error('Provide the previously reviewed studio bench clip, pose trace and output path');
const w=180,h=320,stride=w*h*4,start=.5,fps=30;
const raw=execFileSync('ffmpeg',['-v','error','-ss',String(start),'-i',video,'-vf','fps=30,scale=180:320,format=rgba','-f','rawvideo','-'],{maxBuffer:160e6});
const tracker=new RecoveryHubTracker(raw.subarray(0,stride),w,h,155,101),frames=[];
for(let i=0;i<raw.length/stride;i++){const t=start+i/fps,q=tracker.next(raw.subarray(i*stride,(i+1)*stride),t);if(!q.ok)break;frames.push({t,tracked:!q.missing,metricEligible:q.metricEligible===true,x:q.missing?null:q.x/w,barY:q.missing?null:q.y/h,breakBefore:q.breakBefore??false});}
const d=JSON.parse(fs.readFileSync(poseFile));if(d.modelSha256!==POSE_MODEL_SHA)throw Error('Model mismatch');
const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',video]).toString().trim());
const poseSamples=validatePoseTrace(d).samples,lift='bench',source='local-video',poseSource='local-model',motion=buildMotionReview({frames,lift,source,poseSource,poseSamples,width:d.width,height:d.height});
const e=buildTechniqueEvidence({motion,source,poseSource,poseSamples,frames,duration});const result={barEligible:frames.filter(x=>x.metricEligible).length,barEvents:e.methods.bar.events.map(x=>({t:x.t,observedLowerStillSeconds:x.lowerStillSeconds})),barFullScan:e.methods.bar.full,poseEvents:e.methods.pose.events.length,officialJudgment:e.officialJudgment,limitations:['manual seed at 0.5 s; not a whole-clip timing reference','image stillness, not chest contact or a legal pause']};fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(result);
