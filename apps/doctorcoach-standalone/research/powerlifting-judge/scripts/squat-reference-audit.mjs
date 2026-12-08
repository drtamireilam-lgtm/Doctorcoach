// Private local audit. Only pinned public model assets may be downloaded.
// Never put original video, manifests, screenshots or reference reports in Git.
// Usage: node scripts/squat-reference-audit.mjs /private/path/squat-cases.json > /private/path/report.json
import {readFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

export function compareSquatReference(record,report){
 const ref=record?.reference;
 if(!ref||record.sha256!==ref.sourceSha256||!/^[a-f0-9]{64}$/.test(record.sha256??'')||!Number.isFinite(ref.bottomAt)||ref.bottomAt<0)
  return {status:'unlabeled',timingErrorSeconds:null,anatomicalAgreement:null,officialJudgment:null};
 const common={referenceIndependent:ref.independent===true,referenceDepth:ref.depth??'uncertain',anatomicalAgreement:null,officialJudgment:null};
 if(!report||report.status!=='completed')return {...common,status:'scan-unavailable',timingErrorSeconds:null};
 if(report.lift!=='squat'||!Array.isArray(report.rows)||report.rows.length!==1||!Number.isFinite(report.rows[0].bottomAt))
  return {...common,status:'abstained-or-unmatched',timingErrorSeconds:null};
 const row=report.rows[0];
 const error=Math.round((row.bottomAt-ref.bottomAt)*1000)/1000;
 return {...common,status:'timing-compared',timingErrorSeconds:error,absoluteErrorSeconds:Math.abs(error),withinQuarterSecond:Math.abs(error)<=.25,appBottomAt:row.bottomAt,referenceBottomAt:ref.bottomAt,
  // Joint-centre proxy is NOT the same anatomical measurement as manually marked hip crease/knee surface.
  appJointCentreDifference:row.depthProxy??null,appIdentityVerified:false};
}
const root=new URL('../',import.meta.url);
async function audit(manifestPath){
 const records=JSON.parse(await readFile(manifestPath,'utf8'));
 if(!Array.isArray(records)||!records.length||records.length>30)throw Error('Manifest requires 1–30 private cases.');
 const {chromium}=await import('@playwright/test').catch(()=>createRequire(import.meta.url)('playwright'));
 const browserPath=process.env.DC_CHROMIUM||chromium.executablePath();
 await access(browserPath).catch(()=>{throw Error('Local Chromium is unavailable. Set DC_CHROMIUM to an installed Chromium executable.');});
 const {ensurePoseAssets}=await import('./install-pose-assets.mjs');
 await ensurePoseAssets();
 const assets=new Map([
  ['/', ['dist/DoctorCoach-Powerlifting-Judge.html','text/html;charset=utf-8']],
  ['/pose-assets/model.task',['local-models/pose_landmarker_lite.task','application/octet-stream']],
  ['/pose-assets/vision_bundle.mjs',['local-runtime/vision_bundle.mjs','text/javascript']],
  ...['vision_wasm_internal.js','vision_wasm_internal.wasm','vision_wasm_nosimd_internal.js','vision_wasm_nosimd_internal.wasm'].map(f=>['/pose-assets/wasm/'+f,['local-runtime/wasm/'+f,f.endsWith('.wasm')?'application/wasm':'text/javascript']])
 ]);
 const server=createServer(async(req,res)=>{
  const entry=assets.get(new URL(req.url,'http://127.0.0.1').pathname);
  if(!entry||req.method!=='GET'){res.writeHead(404);res.end();return;}
  try{const data=await readFile(new URL(entry[0],root));res.writeHead(200,{'content-type':entry[1],'cache-control':'no-store'});res.end(data);}
  catch{res.writeHead(500);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:browserPath,args:['--no-sandbox']});
  const origin='http://127.0.0.1:'+server.address().port,rows=[];
  for(const c of records){
   const caseId=String(c.id??'').slice(0,64);
   if(!caseId||typeof c.video!=='string')throw Error('Invalid private case.');
   const file=resolve(dirname(manifestPath),c.video);
   const sha256=createHash('sha256').update(await readFile(file)).digest('hex');
   if(c.reference?.sourceSha256!==sha256){rows.push({id:caseId,sha256,comparison:{status:'source-mismatch'}});continue;}
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   await context.route('**/*',route=>new URL(route.request().url()).origin===origin||route.request().url().startsWith('blob:')?route.continue():route.abort());
   const page=await context.newPage();
   try{
    await page.goto(origin);await page.locator('#simpleFile').setInputFiles(file);
    await page.waitForFunction(()=>{const s=document.querySelector('#simpleStatus').textContent;return s==='הניתוח הסתיים'||s.startsWith('לא ניתן')||s.startsWith('יש לבחור')||s.startsWith('הסרטון גדול');},null,{timeout:300000});
    const report=await page.evaluate(()=>{
     const e=document.querySelector('#simpleResults'),status=document.querySelector('#simpleStatus').textContent;
     const number=v=>v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
     return {status:status==='הניתוח הסתיים'?'completed':'failed',message:status,lift:e.dataset.lift||null,reason:e.dataset.reason||null,coverage:number(e.dataset.coverage),subjectVerified:false,officialJudgment:null,
       rows:[...e.querySelectorAll('[data-rep]')].map(x=>({bottomAt:number(x.dataset.bottomAt),ascentEnd:number(x.dataset.ascentEnd),depthProxy:number(x.dataset.depthProxy),endKneeAngle:number(x.dataset.endKneeAngle),endHipAngle:number(x.dataset.endHipAngle)}))};
    });
    rows.push({id:caseId,sha256,report,comparison:compareSquatReference({sha256,reference:c.reference},report)});
   }catch(error){rows.push({id:caseId,sha256,comparison:{status:'scan-unavailable'},error:String(error.message).slice(0,300)});}
   finally{await context.close();}
  }
  return {schema:'dc-squat-private-reference-audit-v1',rows,officialJudgment:null};
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(!process.argv[2])throw Error('Pass a private manifest path.');
 console.log(JSON.stringify(await audit(resolve(process.argv[2])),null,2));
}
