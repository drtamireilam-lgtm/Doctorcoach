// Private detector benchmark only. No production route or official judgment.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {basename,join,dirname} from 'node:path';
import {inspectVideo,scanBars} from './analyze.mjs';
import {assessPose,usableLandmark} from '../src/pose.mjs';
import {simpleChooseSubject} from '../src/simple-judge.mjs';
import {barAnchorAt,supportScore} from './subject-anchor.mjs';
import {refineSquatCheckpoint} from './refine.mjs';
const run=promisify(execFile);
const dims=(v)=>{const s=Math.min(1,896/Math.max(v.width,v.height));return [Math.max(32,Math.round(v.width*s/2)*2),Math.max(32,Math.round(v.height*s/2)*2)];};
async function infer(v,model,{start=0,end=v.duration,fps=5}={}){
 const [w,h]=dims(v);
 const {stdout}=await run('python3',[fileURLToPath(new URL('./rtmo_native.py',import.meta.url)),v.path,model,String(w),String(h),String(v.duration),String(start),String(end),String(fps)],{timeout:fps===5?300000:120000,maxBuffer:48*1024*1024});
 const frames=stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
 if(!frames.length||frames.length>300||frames.at(-1).t<end-2/fps)throw Error('incomplete-inference');
 return {frames,width:w,height:h};
}
export function candidateFrame(row,trace,width,height){
 const bar=barAnchorAt(trace,row.t);
 const people=row.poses.map(p=>({raw:p,assessed:assessPose([p],width,height),score:bar?supportScore(p,bar,width/height):null}));
 // The downstream tracker has five slots; do not silently discard people by confidence.
 // If crowded, only a measured bar anchor can narrow the candidates, otherwise abstain.
 let eligible=people;
 if(people.length>5)eligible=bar?people.filter(p=>p.score!==null):[];
 if(eligible.length>5)eligible=[];
 return {t:row.t,people:eligible.map(p=>p.assessed),rawCount:people.length,
  barCandidates:people.filter(p=>p.score!==null).length,
  completeLegs:people.filter(p=>[[23,25,27],[24,26,28]].some(ids=>ids.every(i=>usableLandmark(p.raw[i],.65)))).length};
}
function selectWindow(frames,width,height,start,end,bar){
 const f=frames.filter(x=>x.t>=start-.001&&x.t<end+.001).map(x=>({...x,t:x.t-start}));
 if(!f.length)return null;
 const s=simpleChooseSubject(f,{width,height,duration:end-start,liftHint:bar?'squat':null});
 if(!s.report?.rows?.length)return null;
 const rows=s.report.rows.map(r=>({...r,bottomAt:r.bottomAt+start,ascentEnd:r.ascentEnd+start,descentStart:r.descentStart===null?null:r.descentStart+start}));
 if(bar&&(s.report.lift!=='squat'||rows.length!==1||Math.abs(rows[0].bottomAt-bar.bottomAt)>.35))return null;
 return {report:{...s.report,rows,subjectVerified:false},samples:s.samples.map(x=>({...x,t:x.t+start}))};
}
export async function benchmarkVideo(file,model){
 const v=await inspectVideo(file),[bars,raw]=await Promise.all([scanBars(v),infer(v,model)]);
 const {width,height}=raw;
 const frames=raw.frames.map(r=>candidateFrame(r,bars.trace,width,height));
 const full=selectWindow(frames,width,height,0,v.duration,null);
 const b=bars.checkpoint;
 const window=b?selectWindow(frames,width,height,Math.max(0,b.descentStart-.4),Math.min(v.duration,b.ascentEnd+.35),b):null;
 const chosen=full??window;
 let finePose={status:'unverified',reason:'no-unique-squat-cycle',rows:[]};
 if(chosen?.report.lift==='squat'&&chosen.report.rows.length<=3){
  const rows=[];
  for(const r of chosen.report.rows){
   try{
    const high=await infer(v,model,{start:Math.max(0,r.bottomAt-.7),end:Math.min(v.duration,r.bottomAt+.7),fps:30});
    const result=refineSquatCheckpoint({coarse:chosen.samples,row:r,frames:high.frames.map(f=>candidateFrame(f,bars.trace,width,height)),width,height,bar:chosen.report.rows.length===1?b:null});
    rows.push({coarseAt:r.bottomAt,...result});
   }catch{rows.push({coarseAt:r.bottomAt,status:'unverified',reason:'fine-inference-failed',checkpoint:null});}
  }
  finePose={status:rows.every(r=>r.status==='candidate')?'candidate':'unverified',reason:null,rows};
 }
 const barWindow=b?frames.filter(r=>r.t>=b.descentStart-.4&&r.t<=b.ascentEnd+.35):[];
 const manifest=JSON.parse(await readFile(join(dirname(model),'model-provenance.json'),'utf8'));
 return {schema:'dc-rtmo-private-benchmark-v1',model:'rtmo-m',poseModelSha:manifest.sha256,
  poseStatus:'native-model-ran',duration:v.duration,decodedFrames:bars.frames,checkpoint:b,
  detection:{frames:frames.length,framesWithPeople:frames.filter(r=>r.rawCount>0).length,framesWithTwoOrMore:frames.filter(r=>r.rawCount>=2).length,
  framesWithCompleteLeg:frames.filter(r=>r.completeLegs>0).length,barWindowFrames:barWindow.length,barWindowUniqueSupport:barWindow.filter(r=>r.barCandidates===1).length},
  estimatedLift:chosen?.report.lift??null,poseRows:chosen?.report.rows??[],finePose,
  anatomy:{hipCrease:null,topOfKnee:null,verified:false},subjectVerified:false,officialJudgment:null,releaseEligible:false};
}
if(process.argv[1]&&process.argv[1].endsWith('/rtmo-benchmark.mjs')){
 const [model,out,...files]=process.argv.slice(2);if(!model||!out||!files.length)throw Error('Usage: rtmo-benchmark.mjs model.onnx private-result-dir video...');
 await mkdir(out,{recursive:true,mode:0o700});
 for(const file of files){
  const name=basename(file).replace(/[^a-zA-Z0-9._-]/g,'_');
  try{const r=await benchmarkVideo(file,model);await writeFile(join(out,name+'.json'),JSON.stringify(r,null,2),{mode:0o600});console.log(JSON.stringify({name,detection:r.detection,lift:r.estimatedLift,fine:r.finePose.status,releaseEligible:false}));}
  catch(e){console.log(JSON.stringify({name,error:e.message.slice(0,240),releaseEligible:false}));process.exitCode=1;}
 }
}
