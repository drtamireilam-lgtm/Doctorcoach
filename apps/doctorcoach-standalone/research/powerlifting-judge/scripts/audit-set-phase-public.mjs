// Reuses the four previously reviewed public excerpts; this is development evidence, not independent validation.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
import {reviewSetPhases} from '../src/set-phase-review.mjs';
const [devDir,devRef,verticalDir,verticalRef,out]=process.argv.slice(2);
if(!out)throw Error('Usage: node scripts/audit-set-phase-public.mjs dev-dir dev-reference.json vertical-dir vertical-reference.json output.json');
const dev=JSON.parse(await readFile(devRef)),vertical=JSON.parse(await readFile(verticalRef));
 // Approximate upper-end windows from contact sheets, chosen before the phase engine ran on these clips.
const clips=[
 {lift:'squat',root:devDir,ref:dev.squat,w:320,h:180,windows:[[3.2,3.8],[6.2,6.95]],visualCycles:2},
 {lift:'bench',root:devDir,ref:dev.bench,w:320,h:180,windows:[[1,1.8],[4.15,4.95]],visualCycles:1},
 {lift:'deadlift',root:devDir,ref:dev.deadlift,w:320,h:180,windows:[[1.85,2.5],[5.6,6.3]],visualCycles:2},
 {lift:'squat',root:verticalDir,ref:vertical.squat,w:180,h:320,windows:[[2.45,3.1],[6.05,6.75],[9.7,10.3],[13.5,13.97]],visualCycles:4}
];
const results=[];
for(const {lift,root,ref,w,h,windows,visualCycles} of clips){
 const raw=await readFile(join(root,lift+'.rgba')),stride=w*h*4,n=raw.length/stride;
 if(!Number.isInteger(n))throw Error('Malformed frames');
 const seedIndex=Math.round(ref.seedAt*30),seed=ref.labels.find(([t])=>Math.round(t*30)===seedIndex),slice=i=>raw.subarray(i*stride,(i+1)*stride);
 const tracker=new PlateMemoryHubTracker(slice(seedIndex),w,h,seed[1],seed[2]),frames=[];
 for(let i=seedIndex;i<n;i++){const p=tracker.next(slice(i),i/30);frames.push({t:i/30,tracked:p.metricEligible===true,metricEligible:p.metricEligible===true,x:p.x/w,barY:p.y/h,breakBefore:p.recovered===true});if(!p.ok)break;}
 const r=reviewSetPhases({frames,lift}),closed=r.rows.filter(x=>x.kind==='complete-candidate'),ascents=r.rows.filter(x=>x.up&&x.up.closure!=='open');
 const match=rows=>{const seen=new Set();let count=0;for(const row of rows){const index=windows.findIndex(([a,b],i)=>!seen.has(i)&&row.up.end>=a&&row.up.end<=b);if(index>=0){seen.add(index);count++;}}return count;};
 const result={lift,orientation:w>h?'landscape':'portrait',sourceFrames:n,eligibleFrames:frames.filter(f=>f.metricEligible).length,continuousSegments:r.segments,visualUpperEnds:windows.length,visualCycles,completeCandidates:r.completeCount,completeCandidatesMatchingUpperWindow:match(closed),partialMotionRows:r.partialCount,closedAscents:ascents.length,closedAscentsMatchingUpperWindow:match(ascents),openAscents:r.rows.filter(x=>x.up?.closure==='open').length};
 results.push(result);console.log(result);
}
await writeFile(out,JSON.stringify({schema:'dc-set-phase-public-development-v1',method:'Approximate visual upper-end windows, selected from contact sheets before phase-engine output. Bench opens during its first ascent and ends during a third ascent; only the middle rep is a visible complete down/up cycle. Same public clips as v17; not independent or newly held-out. No pose available, no physical speed ground truth.',results},null,2)+'\n');
