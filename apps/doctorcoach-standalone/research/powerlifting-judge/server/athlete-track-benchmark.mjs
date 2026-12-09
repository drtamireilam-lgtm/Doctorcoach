// Local research benchmark. Does not change the existing user-facing Judge.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {inspectVideo,scanBars} from './analyze.mjs';
import {trackAthlete} from './athlete-track.mjs';
import {refineAthleteBottom} from './athlete-refine.mjs';
const exec=promisify(execFile);
export async function athleteBenchmark(file,model,{rawPath=null}={}){
 const v=await inspectVideo(file),bars=await scanBars(v),b=bars.checkpoint;
 const result={schema:'dc-athlete-tracking-private-v1',duration:v.duration,checkpoint:b,releaseEligible:false,officialJudgment:null,anatomy:{verified:false,hipCrease:null,topOfKnee:null}};
 if(!b)return {...result,status:'unverified',reason:'no-observed-bar-reversal',seedAt:null,counts:null,bottom:null};
 const start=Math.max(0,b.descentStart-.9),end=Math.min(v.duration,b.ascentEnd+.35);
 if(end-start>10||end-start<1)return {...result,status:'unverified',reason:'invalid-bar-window',seedAt:null,counts:null,bottom:null};
 const near=bars.trace.reduce((a,s)=>Math.abs(s.t-b.bottomAt)<Math.abs(a.t-b.bottomAt)?s:a);
 const trace=bars.trace.filter(s=>s.segment===near.segment&&s.t>=start-.12&&s.t<=end+.12);
 const scale=Math.min(1,896/Math.max(v.width,v.height)),w=Math.max(32,Math.round(v.width*scale/2)*2),h=Math.max(32,Math.round(v.height*scale/2)*2);
 const tmp=await mkdtemp(join(tmpdir(),'dc-athlete-track-'));
 try{
  const plan=join(tmp,'plan.json');await writeFile(plan,JSON.stringify({start,end,fps:5,trace}),{mode:0o600});
  const {stdout}=await exec('python3',[fileURLToPath(new URL('./rtmo_track.py',import.meta.url)),v.path,model,String(w),String(h),plan],{timeout:240000,maxBuffer:64*1024*1024});
  const rows=stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
  if(!rows.length||rows.at(-1).t<end-.4)throw Error('incomplete-tracking-scan');
  if(rawPath)await writeFile(rawPath,JSON.stringify({width:w,height:h,rows,trace,bounds:b}),{mode:0o600});
  const selected=trackAthlete(rows,trace,b,{width:w,height:h});
  const {observations,...summary}=selected;
  let finePose={status:'unverified',reason:'no-observed-coarse-body-at-checkpoint',checkpoint:null,anatomicalDepthVerified:false};
  if(selected.bottom){
   const fineStart=Math.max(0,b.bottomAt-.7),fineEnd=Math.min(v.duration,b.bottomAt+.7);
   try{
    await writeFile(plan,JSON.stringify({start:fineStart,end:fineEnd,fps:30,trace:trace.filter(s=>s.t>=fineStart-.12&&s.t<=fineEnd+.12)}),{mode:0o600});
    const out=await exec('python3',[fileURLToPath(new URL('./rtmo_track.py',import.meta.url)),v.path,model,String(w),String(h),plan],{timeout:180000,maxBuffer:64*1024*1024});
    const fine=out.stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
    finePose=refineAthleteBottom(rows,fine,trace,b,{width:w,height:h});
   }catch{finePose={status:'unverified',reason:'fine-tracking-inference-failed',checkpoint:null,anatomicalDepthVerified:false};}
  }
  return {...result,...summary,finePose,frames:rows.length,track:observations.map(({landmarks,...x})=>x)};
 }finally{await rm(tmp,{recursive:true,force:true});}
}
if(process.argv[1]?.endsWith('/athlete-track-benchmark.mjs')){
 const [model,out,...files]=process.argv.slice(2);if(!model||!out||!files.length)throw Error('Usage: athlete-track-benchmark.mjs model.onnx private-results-dir clips...');
 await mkdir(out,{recursive:true,mode:0o700});
 for(const file of files){
  const n=basename(file).replace(/[^a-zA-Z0-9._-]/g,'_');
  try{
   const r=await athleteBenchmark(file,model,{rawPath:process.env.DC_TRACK_SAVE_RAW==='1'?join(out,n+'.private-raw.json'):null});
   await writeFile(join(out,n+'.json'),JSON.stringify(r,null,2),{mode:0o600});
   console.log(JSON.stringify({name:n,status:r.status,reason:r.reason,seedAt:r.seedAt,counts:r.counts,bottom:r.bottom,releaseEligible:false}));
  }catch(e){console.log(JSON.stringify({name:n,error:e.message.slice(0,200),releaseEligible:false}));process.exitCode=1;}
 }
}
