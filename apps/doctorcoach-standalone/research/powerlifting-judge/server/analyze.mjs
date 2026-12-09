import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {stat,realpath,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createBarCheckpointScanner} from '../src/bar-checkpoint.mjs';
import {assessPose,POSE_MODEL_SHA} from '../src/pose.mjs';
import {simpleChooseSubject,simpleReviewChecks} from '../src/simple-judge.mjs';
const exec=promisify(execFile);
const FFMPEG='ffmpeg',FFPROBE='ffprobe',MAX_SIZE=150*1024*1024;
const protocol=['-protocol_whitelist','file,pipe'];
const dimensions=(w,h,max)=>{const s=Math.min(1,max/Math.max(w,h));return [Math.max(32,Math.round(w*s/2)*2),Math.max(32,Math.round(h*s/2)*2)];};
export async function inspectVideo(file){
 const path=await realpath(file),info=await stat(path);
 if(!info.isFile()||!info.size||info.size>MAX_SIZE)throw Error('invalid-video-size');
 const {stdout}=await exec(FFPROBE,['-v','error',...protocol,'-select_streams','v:0','-show_entries','stream=width,height:stream_side_data=rotation:format=duration,format_name','-of','json',path],{timeout:15000,maxBuffer:65536});
 const p=JSON.parse(stdout),v=p.streams?.[0],duration=Number(p.format?.duration);
 let w=v?.width,h=v?.height;
 if(Math.abs(v?.side_data_list?.[0]?.rotation??0)%180===90)[w,h]=[h,w];
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<32||h<32||w>4096||h>4096||w*h>9e6||!Number.isFinite(duration)||duration<=0||duration>60||!p.format.format_name.split(',').some(x=>['mov','mp4','webm','matroska'].includes(x)))throw Error('invalid-video-format');
 return {path,width:w,height:h,duration};
}
async function scanBars(v){
 const [w,h]=dimensions(v.width,v.height,256),size=w*h*4,scanner=createBarCheckpointScanner();
 const child=spawn(FFMPEG,['-nostdin','-v','error',...protocol,'-i',v.path,'-map','0:v:0','-an','-sn','-vf',`fps=10,scale=${w}:${h},setsar=1`,'-pix_fmt','rgba','-f','rawvideo','-'],{stdio:['ignore','pipe','ignore']});
 const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error('decoder-error')));});done.catch(()=>{});
 let buffer=Buffer.alloc(0),index=0;
 const timer=setTimeout(()=>child.kill('SIGKILL'),120000);
 try{
  for await(const chunk of child.stdout){
   buffer=Buffer.concat([buffer,chunk]);
   while(buffer.length>=size){
    if(index>=Math.ceil(v.duration*10)+1||index>=601)throw Error('frame-limit');
    scanner.add(index++/10,{width:w,height:h,data:buffer.subarray(0,size)});buffer=buffer.subarray(size);
   }
  }
  await done;
  if(buffer.length||!index||index/10<v.duration-.5)throw Error('incomplete-decode');
  const checkpoint=scanner.finish();return {frames:index,checkpoint};
 }finally{clearTimeout(timer);if(child.exitCode===null)child.kill('SIGKILL');}
}
async function scanNativePose(v,modelPath){
 if(!modelPath)return {status:'model-not-configured',selection:null};
 try{
  await access(modelPath);
  const [w,h]=dimensions(v.width,v.height,512);
  const {stdout}=await exec('python3',[fileURLToPath(new URL('./native_pose.py',import.meta.url)),v.path,modelPath,String(w),String(h),String(v.duration)],{timeout:240000,maxBuffer:32*1024*1024});
  const rows=stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
  if(!rows.length||rows.length>300||rows.at(-1).t<v.duration-.45)throw Error('incomplete-pose');
  const frames=rows.map(row=>({t:row.t,people:row.poses.slice(0,5).map(p=>assessPose([p],w,h))}));
  return {status:'native-model-ran',selection:simpleChooseSubject(frames,{width:w,height:h,duration:v.duration})};
 }catch{return {status:'model-unavailable-or-inference-failed',selection:null};}
}
export async function analyzeVideo(file,{modelPath=process.env.DC_POSE_MODEL_PATH}={}){
 const video=await inspectVideo(file);
 const [bars,pose]=await Promise.all([scanBars(video),scanNativePose(video,modelPath)]);
 const observed=pose.selection?.report;
 const report={schema:'dc-server-judge-v1',duration:video.duration,width:video.width,height:video.height,
  decodedFrames:bars.frames,poseStatus:pose.status,poseModelSha:pose.status==='native-model-ran'?POSE_MODEL_SHA:null,
  checkpoint:bars.checkpoint,estimatedLift:observed?.lift??null,poseRows:observed?.rows??[],
  checks:observed?.rows?.flatMap(row=>simpleReviewChecks(observed.lift,row))??[],
  anatomy:{hipCrease:null,topOfKnee:null,verified:false},officialJudgment:null,
  releaseEligible:false,status:'incomplete',
  reason:'Anatomical surface validation is not implemented; bar reversal is provisional.'};
 return report;
}
// Diagnostic export only: no landmark overlays or legal ruling are fabricated.
// The clip is deliberately restricted to the observed reversal and following
// motion, and does not present the provisional endpoint as verified lockout.
export async function renderDiagnostic(file,report,output){
 const c=report.checkpoint;
 if(!c||!Number.isFinite(c.bottomAt)||!Number.isFinite(c.ascentEnd)||c.bottomAt<.1||c.ascentEnd>report.duration||c.ascentEnd<=c.bottomAt)return false;
 const start=Math.max(0,c.bottomAt-1.2),end=Math.min(c.ascentEnd,c.bottomAt+2.8);
 const filter=`[0:v]trim=start=${start}:end=${c.bottomAt},setpts=PTS-STARTPTS,fps=30,scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[a];[0:v]trim=start=${c.bottomAt}:end=${c.bottomAt+.06},setpts=PTS-STARTPTS,fps=30,scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,tpad=stop_mode=clone:stop_duration=1.7[b];[0:v]trim=start=${c.bottomAt}:end=${end},setpts=2*(PTS-STARTPTS),fps=30,scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[d];[a][b][d]concat=n=3:v=1:a=0,drawbox=x=0:y=0:w=iw:h=55:color=black@0.85:t=fill,drawtext=text='PROVISIONAL BAR REVERSAL - ANATOMY NOT VERIFIED':x=(w-tw)/2:y=18:fontsize=14:fontcolor=white`;
 await exec(FFMPEG,['-y','-nostdin','-v','error',...protocol,'-i',file,'-filter_complex',filter,'-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',output],{timeout:120000,maxBuffer:65536});
 return true;
}
