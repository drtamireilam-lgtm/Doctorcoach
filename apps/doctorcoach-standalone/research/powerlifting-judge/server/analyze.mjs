import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {stat,realpath,access,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBarCheckpointScanner} from '../src/bar-checkpoint.mjs';
import {assessPose,POSE_MODEL_SHA} from '../src/pose.mjs';
import {simpleChooseSubject,simpleReviewChecks} from '../src/simple-judge.mjs';
import {refineSquatCheckpoint} from './refine.mjs';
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
async function nativeFrames(v,modelPath,{start=0,end=v.duration,fps=5}={}){
 const [w,h]=dimensions(v.width,v.height,512);
 const {stdout}=await exec('python3',[fileURLToPath(new URL('./native_pose.py',import.meta.url)),v.path,modelPath,String(w),String(h),String(v.duration),String(start),String(end),String(fps)],{timeout:fps===5?240000:90000,maxBuffer:32*1024*1024});
 const rows=stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
 if(!rows.length||rows.length>300||rows.at(-1).t<end-2/fps)throw Error('incomplete-pose');
 const frames=rows.map(row=>({t:row.t,people:row.poses.slice(0,5).map(p=>assessPose([p],w,h))}));
 return {frames,width:w,height:h};
}
async function scanNativePose(v,modelPath){
 if(!modelPath)return {status:'model-not-configured',selection:null};
 try{
  await access(modelPath);
  const {frames,width,height}=await nativeFrames(v,modelPath);
  return {status:'native-model-ran',selection:simpleChooseSubject(frames,{width,height,duration:v.duration}),width,height};
 }catch{return {status:'model-unavailable-or-inference-failed',selection:null};}
}
async function refineNativeSquat(v,pose,bar,modelPath){
 const observed=pose.selection?.report;
 if(pose.status!=='native-model-ran')return {status:'unavailable',reason:pose.status,rows:[]};
 if(observed?.lift!=='squat'||!observed.rows.length)return {status:'unverified',reason:'no-unique-squat-cycle',rows:[]};
 if(observed.rows.length>3)return {status:'unverified',reason:'too-many-cycles-for-fine-pass',rows:[]};
 const rows=[];
 for(const row of observed.rows){
  const start=Math.max(0,row.bottomAt-.7),end=Math.min(v.duration,row.bottomAt+.7);
  try{
   const f=await nativeFrames(v,modelPath,{start,end,fps:30});
   const result=refineSquatCheckpoint({coarse:pose.selection.samples,row,frames:f.frames,width:f.width,height:f.height,bar:observed.rows.length===1?bar:null});
   rows.push({coarseAt:row.bottomAt,...result});
  }catch{rows.push({coarseAt:row.bottomAt,status:'unverified',reason:'fine-inference-failed',checkpoint:null,anatomicalDepthVerified:false,officialJudgment:null});}
 }
 return {status:rows.every(r=>r.status==='candidate')?'candidate':'unverified',reason:null,rows};
}
export async function analyzeVideo(file,{modelPath=process.env.DC_POSE_MODEL_PATH}={}){
 const video=await inspectVideo(file);
 const [bars,pose]=await Promise.all([scanBars(video),scanNativePose(video,modelPath)]);
 const observed=pose.selection?.report;
 const finePose=await refineNativeSquat(video,pose,bars.checkpoint,modelPath);
 const report={schema:'dc-server-judge-v1',duration:video.duration,width:video.width,height:video.height,
  decodedFrames:bars.frames,poseStatus:pose.status,poseModelSha:pose.status==='native-model-ran'?POSE_MODEL_SHA:null,
  checkpoint:bars.checkpoint,finePose,estimatedLift:observed?.lift??null,poseRows:observed?.rows??[],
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
 const candidate=report.finePose?.status==='candidate'&&report.finePose.rows?.length===1?report.finePose.rows[0].checkpoint:null;
 const poseRow=report.poseRows?.[0];
 const validPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
 const useFine=candidate&&validPoint(candidate.hipCentre)&&validPoint(candidate.kneeCentre)&&Number.isFinite(candidate.t)&&Number.isFinite(poseRow?.ascentEnd);
 const c=useFine?{bottomAt:candidate.t,ascentEnd:poseRow.ascentEnd}:report.checkpoint;
 if(!c||!Number.isFinite(c.bottomAt)||!Number.isFinite(c.ascentEnd)||c.bottomAt<.1||c.ascentEnd>report.duration||c.ascentEnd<=c.bottomAt)return false;
 const start=Math.max(0,c.bottomAt-1.2),end=Math.min(c.ascentEnd,c.bottomAt+2.8);
 const scale='scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1';
 const point=p=>`drawbox=x=iw*${p.x.toFixed(6)}-4:y=ih*${p.y.toFixed(6)}-4:w=8:h=8:color=cyan:t=fill`;
 const marks=useFine?`,drawbox=x=0:y=ih*${candidate.kneeCentre.y.toFixed(6)}:w=iw:h=2:color=yellow:t=fill,${point(candidate.hipCentre)},${point(candidate.kneeCentre)}`:'';
 const label=useFine?'POSE JOINT CENTRES - ANATOMY NOT VERIFIED':'PROVISIONAL BAR REVERSAL - ANATOMY NOT VERIFIED';
 const hold=`[1:v]trim=duration=1.7,setpts=PTS-STARTPTS,fps=30,${scale}${marks}[b]`;
 const filter=`[0:v]trim=start=${start}:end=${c.bottomAt},setpts=PTS-STARTPTS,fps=30,${scale}[a];${hold};[0:v]trim=start=${c.bottomAt}:end=${end},setpts=2*(PTS-STARTPTS),fps=30,${scale}[d];[a][b][d]concat=n=3:v=1:a=0,drawbox=x=0:y=0:w=iw:h=55:color=black@0.85:t=fill,drawtext=text='${label}':x=(w-tw)/2:y=18:fontsize=14:fontcolor=white`;
 const temporary=await mkdtemp(join(tmpdir(),'dc-judge-freeze-'));
 try{
  const still=join(temporary,'frame.png');
  // Decode exactly one observed frame, then loop that image for the entire hold.
  // A single-frame select+tpad chain can lose its duration, especially at low fps.
  await exec(FFMPEG,['-y','-nostdin','-v','error',...protocol,'-ss',String(c.bottomAt),'-i',file,'-map','0:v:0','-frames:v','1','-vf',scale,'-threads','1',still],{timeout:30000,maxBuffer:65536});
  await exec(FFMPEG,['-y','-nostdin','-v','error',...protocol,'-i',file,'-loop','1','-framerate','30','-t','1.7','-i',still,'-filter_complex',filter,'-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',output],{timeout:120000,maxBuffer:65536});
  return true;
 }finally{await rm(temporary,{recursive:true,force:true});}
}
