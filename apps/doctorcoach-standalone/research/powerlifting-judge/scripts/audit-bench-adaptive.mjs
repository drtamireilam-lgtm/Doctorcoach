// Local annotated-checkpoint development replay. No source media/coordinates
// enter the repository; previous bar observations must be same-source.
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {BenchAdaptiveTracker} from '../src/bench-adaptive.mjs';
import {reviewBenchIntelligence} from '../src/bench-intelligence.mjs';
const [video,seedPath,barAuditPath,out]=process.argv.slice(2);if(!out)throw Error('Usage: VIDEO CHECKPOINTS_JSON PRIOR_BAR_AUDIT OUTPUT');
const sha=createHash('sha256').update(await readFile(video)).digest('hex'),prior=JSON.parse(await readFile(barAuditPath)),seeds=JSON.parse(await readFile(seedPath));
if(prior.aggregate?.sourceSha256!==sha)throw Error('Bar source mismatch');
const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',video])).streams[0],k=Math.min(1,320/Math.max(meta.width,meta.height)),w=Math.round(meta.width*k),h=Math.round(meta.height*k),stride=w*h*4,fps=30;
const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',video,'-vf',`fps=${fps},scale=${w}:${h},format=rgba`,'-frames:v','1800','-threads','1','-f','rawvideo','-'],{maxBuffer:600e6,timeout:120000});
const rows=[],segments=[],total=raw.length/stride;
if(!Array.isArray(seeds)||!seeds.length||seeds.some((s,i)=>![s.t,s.x,s.y].every(Number.isFinite)||s.t<0||s.x<0||s.x>1||s.y<0||s.y>1||i>0&&Math.round(s.t*fps)<=Math.round(seeds[i-1].t*fps)))throw Error('Invalid manual checkpoints');
let run=-1,recoveries=0;
for(const [segment,s] of seeds.entries()){
 run++;
 const start=Math.round(s.t*fps),end=Math.min(total,start+900,Math.round((seeds[segment+1]?.t??total/fps)*fps));let valid=0,reason=null;
 if(start>=end)throw Error('Checkpoint outside recording');
 try{const tracker=new BenchAdaptiveTracker(raw.subarray(start*stride,(start+1)*stride),w,h,s.x*w,s.y*h);for(let i=start;i<end;i++){
  const p=tracker.next(raw.subarray(i*stride,(i+1)*stride),i/fps),ok=p.ok&&p.metricEligible;if(p.recovered){run++;recoveries++;}rows.push({t:i/fps,valid:ok,x:ok?p.x/w:null,y:ok?p.y/h:null,reason:p.reason??null,breakBefore:p.recovered===true||i===start&&run>0,segment:run,recovered:p.recovered===true,seedMethod:'manual-adaptive-grayscale-feature'});if(!p.ok){reason=p.reason;break;}if(ok)valid++;
 }}catch(e){reason=e.message;}
 segments.push({segment,valid,reason});
}
const report=reviewBenchIntelligence({frames:prior.bar,marker:rows});
const aggregate={schema:'dc-bench-adaptive-development-v1',sourceSha256:sha,sourceSamples:total,valid:report.markerObserved,checkpoints:seeds.length,recoveries,segments,supportedDescents:report.supportedDescents,supportedAscents:report.supportedAscents,supportedCycles:report.supportedCandidates,barCandidates:report.barCandidates,notes:'Manually selected forearm texture checkpoints; bounded confirmed recovery; actual grayscale-only appearance, not anatomical identity or independently validated accuracy.'};
console.log(JSON.stringify(aggregate));await writeFile(out,JSON.stringify({aggregate,rows,report},null,2)+'\n');
