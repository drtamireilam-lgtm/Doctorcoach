import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {mkdtemp,writeFile,rm,stat} from 'node:fs/promises';
import {createWriteStream,createReadStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {analyzeVideo,renderDiagnostic} from './analyze.mjs';
const exec=promisify(execFile),MAX=150*1024*1024;
function authorized(header,token){
 if(typeof header!=='string'||!header.startsWith('Bearer '))return false;
 const a=Buffer.from(header.slice(7)),b=Buffer.from(token);
 return a.length===b.length&&timingSafeEqual(a,b);
}
function json(res,status,value){
 if(res.destroyed)return;
 res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
 res.end(JSON.stringify(value));
}
export function createAnalysisServer({token,modelPath,enableDiagnostic=false}={}){
 if(typeof token!=='string'||token.length<32)throw Error('A private service token of at least 32 characters is required');
 let busy=false;
 const server=createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/healthz')return json(res,200,{status:'ok',releaseEligible:false});
  if(req.method!=='POST'||req.url!=='/v1/analyze')return json(res,404,{error:'not-found'});
  if(!authorized(req.headers.authorization,token)){req.resume();return json(res,401,{error:'unauthorized'});}
  if(!['video/mp4','video/quicktime','video/webm','application/octet-stream'].includes(req.headers['content-type'])){req.resume();return json(res,415,{error:'unsupported-content-type'});}
  const length=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(length)||length<=0||length>MAX){req.resume();return json(res,413,{error:'invalid-content-length'});}
  if(busy){req.resume();return json(res,429,{error:'analysis-busy'});}
  busy=true;let dir;
  try{
   dir=await mkdtemp(join(tmpdir(),'doctorcoach-judge-'));
   const input=join(dir,'input.bin');let size=0;
   await pipeline(req,new Transform({transform(chunk,_enc,cb){size+=chunk.length;if(size>MAX||size>length)cb(Error('size-limit'));else cb(null,chunk);}}),createWriteStream(input,{mode:0o600}));
   if(size!==length)throw Error('invalid-content-length');
   const report=await analyzeVideo(input,{modelPath});
   if(!enableDiagnostic||req.headers.accept!=='application/zip')return json(res,200,report);
   const video=join(dir,'diagnostic.mp4'),files=['report.json'];
   try{if(await renderDiagnostic(input,report,video))files.push('diagnostic.mp4');}catch{report.diagnosticError='render-failed';}
   await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2),{mode:0o600});
   await exec('zip',['-q','-j',join(dir,'result.zip'),...files.map(f=>join(dir,f))],{timeout:30000});
   const out=join(dir,'result.zip'),info=await stat(out);
   res.writeHead(200,{'content-type':'application/zip','content-length':info.size,'cache-control':'no-store','content-disposition':'attachment; filename="judge-diagnostic.zip"','x-content-type-options':'nosniff'});
   await pipeline(createReadStream(out),res);
  }catch{if(!res.headersSent&&!res.destroyed)json(res,422,{error:'analysis-failed'});else if(!res.destroyed)res.destroy();}
  finally{if(dir)await rm(dir,{recursive:true,force:true});busy=false;}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;server.timeout=300000;
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const server=createAnalysisServer({token:process.env.DC_JUDGE_SERVICE_TOKEN,modelPath:process.env.DC_POSE_MODEL_PATH,enableDiagnostic:process.env.DC_JUDGE_DIAGNOSTIC==='1'});
 const port=Number(process.env.PORT??8789);
 server.listen(port,'127.0.0.1',()=>console.log('Private DoctorCoach analysis service listening on loopback'));
}
