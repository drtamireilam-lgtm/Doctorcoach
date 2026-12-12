// Offline anatomy research. Does not modify live Judge or issue any ruling.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {inspectVideo,scanBars} from './analyze.mjs';
import {trackLowerLimbs} from './leg-track.mjs';
import {findLegCheckpoint} from './leg-checkpoint.mjs';
const exec=promisify(execFile);
export function analyzeEnrichedLegs(coarse,fine,trace,bounds,{width,height}){
 const base=trackLowerLimbs(coarse,trace,bounds,{width,height});
 if(base.seedAt===null)return {status:'unverified',reason:base.reason,sides:{},selected:null};
 if(!Array.isArray(fine)||fine.length<15||fine.length>90)return {status:'unverified',reason:'missing-fine-window',sides:{},selected:null};
 const merged=[...coarse.filter(r=>r.t<fine[0].t-.001||r.t>fine.at(-1).t+.001),...fine].sort((a,b)=>a.t-b.t);
 const r=trackLowerLimbs(merged,trace,bounds,{width,height});
 if(r.seedAt!==base.seedAt)return {status:'unverified',reason:'inconsistent-body-anchor',sides:{},selected:null};
 const sides={};for(const [side,x] of Object.entries(r.sides)){
  const observations=x.observations.filter(o=>o.t>=fine[0].t-.001&&o.t<=fine.at(-1).t+.001);
  sides[side]={fineMatched:observations.filter(o=>o.status==='candidate').length,total:observations.length,result:findLegCheckpoint(observations,bounds.bottomAt)};
 }
 const choices=Object.entries(sides).filter(([_,x])=>x.result.checkpoint);
 let selected=null;
 if(choices.length===1)selected={side:choices[0][0],...choices[0][1].result};
 else if(choices.length===2&&Math.abs(choices[0][1].result.checkpoint.t-choices[1][1].result.checkpoint.t)<=.1){
  choices.sort((a,b)=>b[1].fineMatched-a[1].fineMatched);
  selected={side:choices[0][0],...choices[0][1].result};
 }
 return {status:selected?'provisional-model-checkpoint':'unverified',reason:selected?null:choices.length?'sides-disagree':'no-continuous-leg-reversal',seedAt:r.seedAt,sides,selected};
}
async function callPython(script,args,timeout=180000){return exec('python3',[fileURLToPath(new URL(script,import.meta.url)),...args],{timeout,maxBuffer:64*1024*1024});}
export async function anatomicalBenchmark(file,model){
 const v=await inspectVideo(file),bars=await scanBars(v),b=bars.checkpoint;
 const empty={schema:'dc-anatomical-depth-private-v1',duration:v.duration,barCheckpoint:b,releaseEligible:false,anatomicalDepthVerified:false,officialJudgment:null,hipCrease:null,topOfKnee:null,depthDifference:null};
 if(!b)return {...empty,status:'unverified',reason:'no-observed-bar-reversal'};
 const start=Math.max(0,b.descentStart-.9),end=Math.min(v.duration,b.ascentEnd+.35);
 if(end-start<1||end-start>10)return {...empty,status:'unverified',reason:'invalid-bar-window'};
 const near=bars.trace.reduce((a,s)=>Math.abs(s.t-b.bottomAt)<Math.abs(a.t-b.bottomAt)?s:a);
 const trace=bars.trace.filter(s=>s.segment===near.segment&&s.t>=start-.12&&s.t<=end+.12);
 const s=Math.min(1,896/Math.max(v.width,v.height)),w=Math.max(32,Math.round(v.width*s/2)*2),h=Math.max(32,Math.round(v.height*s/2)*2);
 const dir=await mkdtemp(join(tmpdir(),'dc-leg-depth-'));
 try{
  async function pass(a,z,fps){
   const plan=join(dir,'plan.json'),raw=join(dir,'raw.json'),enriched=join(dir,'enriched.json');
   await writeFile(plan,JSON.stringify({start:a,end:z,fps,trace:trace.filter(o=>o.t>=a-.12&&o.t<=z+.12)}),{mode:0o600});
   const {stdout}=await callPython('./rtmo_track.py',[v.path,model,String(w),String(h),plan],240000);
   const rows=stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
   if(!rows.length||rows.at(-1).t<z-2/fps)throw Error('incomplete-observation-pass');
   await writeFile(raw,JSON.stringify({width:w,height:h,rows}),{mode:0o600});
   await callPython('./leg_evidence.py',[v.path,raw,enriched]);
   return JSON.parse(await readFile(enriched,'utf8')).rows;
  }
  const coarse=await pass(start,end,5);
  const initial=trackLowerLimbs(coarse,trace,b,{width:w,height:h});
  if(initial.seedAt===null)return {...empty,status:'unverified',reason:initial.reason};
  const fine=await pass(Math.max(0,b.bottomAt-.7),Math.min(v.duration,b.bottomAt+.7),30);
  const result=analyzeEnrichedLegs(coarse,fine,trace,b,{width:w,height:h});
  let surfaceEvidence=null;
  if(result.selected){
   const p=join(dir,'checkpoint.json');await writeFile(p,JSON.stringify(result.selected),{mode:0o600});
   const {stdout}=await callPython('./surface_evidence.py',[v.path,p],30000);
   surfaceEvidence=JSON.parse(stdout);
  }
  return {...empty,...result,surfaceEvidence,anatomicalDepthVerified:false,releaseEligible:false};
 }finally{await rm(dir,{recursive:true,force:true});}
}
if(process.argv[1]?.endsWith('/anatomical-depth-benchmark.mjs')){
 const [model,out,...files]=process.argv.slice(2);if(!model||!out||!files.length)throw Error('Usage: anatomical-depth-benchmark.mjs model.onnx private-results-dir clips...');
 await mkdir(out,{recursive:true,mode:0o700});
 for(const file of files){const n=basename(file).replace(/[^a-zA-Z0-9._-]/g,'_');
  try{const r=await anatomicalBenchmark(file,model);await writeFile(join(out,n+'.json'),JSON.stringify(r,null,2),{mode:0o600});console.log(JSON.stringify({name:n,status:r.status,reason:r.reason,checkpoint:r.selected?.checkpoint?.t??null,anatomicalDepthVerified:false,releaseEligible:false}));}
  catch(e){console.log(JSON.stringify({name:n,error:e.message.slice(0,200),releaseEligible:false}));process.exitCode=1;}
 }
}
