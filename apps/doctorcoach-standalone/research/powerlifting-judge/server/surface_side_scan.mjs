// Private offline side-view timing research. No anatomy, lift classification,
// official judgment or release eligibility is inferred from a red disc.
import {scanSideBars,inspectVideo} from './analyze.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';
const [out,...paths]=process.argv.slice(2);
if(!out||!paths.length||paths.length>24)throw Error('Usage: surface_side_scan.mjs PRIVATE_PLAN.json source.mp4 ...');
const rows=[];
for(const file of paths){
 const v=await inspectVideo(file),before=createHash('sha256').update(await readFile(v.path)).digest('hex');
 const result=await scanSideBars(v),after=createHash('sha256').update(await readFile(v.path)).digest('hex');
 if(before!==after)throw Error('Source changed during side scan');
 rows.push({name:basename(v.path),sha256:before,width:v.width,height:v.height,samples:result.frames,windows:result.windows,anatomicalDepthVerified:false,officialJudgment:null,releaseEligible:false});
}
await writeFile(out,JSON.stringify(rows,null,2),{mode:0o600,flag:'wx'});
console.log(JSON.stringify({sources:rows.length,withWindows:rows.filter(r=>r.windows.length).length,windows:rows.reduce((n,r)=>n+r.windows.length,0),releaseEligible:false}));
