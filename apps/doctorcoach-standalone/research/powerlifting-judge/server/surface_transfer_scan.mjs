// Build a hash-bound automatic bar-window plan for private surface experiments.
// No manual reference timing, no anatomical or competition judgment.
import {scanBars, inspectVideo} from './analyze.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';
const [out,...paths]=process.argv.slice(2);
if(!out||!paths.length||paths.length>24)throw Error('Usage: surface_transfer_scan.mjs plan.json source.mp4 ...');
const rows=[];
for(const file of paths){
 const v=await inspectVideo(file),before=createHash('sha256').update(await readFile(v.path)).digest('hex');
 const b=await scanBars(v),at=b.checkpoint?.bottomAt;
 const near=at==null||!b.trace.length?null:b.trace.reduce((a,x)=>Math.abs(x.t-at)<Math.abs(a.t-at)?x:a);
 const after=createHash('sha256').update(await readFile(v.path)).digest('hex');
 if(before!==after)throw Error('Source changed during scan');
 rows.push({name:basename(v.path),sha256:before,width:v.width,height:v.height,checkpoint:b.checkpoint,near});
}
await writeFile(out,JSON.stringify(rows,null,2),{mode:0o600,flag:'wx'});
console.log(JSON.stringify({sources:rows.length,barWindows:rows.filter(r=>r.checkpoint).length,releaseEligible:false}));
