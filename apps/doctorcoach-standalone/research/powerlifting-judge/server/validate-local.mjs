import {analyzeVideo,renderDiagnostic} from './analyze.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
const [out,...files]=process.argv.slice(2);
if(!out||!files.length)throw Error('Usage: node validate-local.mjs output-dir clip1.mp4 ...');
await mkdir(out,{recursive:true,mode:0o700});
for(const file of files){
 const name=basename(file).replace(/[^a-zA-Z0-9._-]/g,'_');
 try{
  const report=await analyzeVideo(file);
  await writeFile(join(out,name+'.json'),JSON.stringify(report,null,2),{mode:0o600});
  let exported=false;
  if(report.checkpoint)exported=await renderDiagnostic(file,report,join(out,name+'.diagnostic.mp4'));
  console.log(JSON.stringify({name,frames:report.decodedFrames,checkpoint:report.checkpoint?.bottomAt??null,pose:report.poseStatus,finePose:report.finePose?.status,releaseEligible:report.releaseEligible,exported}));
 }catch(e){console.log(JSON.stringify({name,error:e.message.slice(0,160),releaseEligible:false}));process.exitCode=1;}
}
