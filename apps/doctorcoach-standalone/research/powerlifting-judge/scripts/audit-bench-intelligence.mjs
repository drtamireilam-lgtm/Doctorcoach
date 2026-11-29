// Local development replay. Source and seed file remain outside the repo;
// only aggregate observations, not personal media, belong in documentation.
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {BenchWristMarkerTracker,makeBenchSurfaceReview,reviewBenchIntelligence} from '../src/bench-intelligence.mjs';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
const [video,seedsPath,out]=process.argv.slice(2);if(!out)throw Error('Usage: VIDEO SEEDS_JSON OUTPUT_JSON (normalized wrist/bar seeds; optional manual surface reviews)');
const seeds=JSON.parse(await readFile(seedsPath)),meta=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',video])).streams[0];
const k=Math.min(1,320/Math.max(meta.width,meta.height)),w=Math.round(meta.width*k),h=Math.round(meta.height*k),size=w*h*4;
function run(fps,seed,Tracker){
 const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',video,'-vf',`fps=${fps},scale=${w}:${h},format=rgba`,'-frames:v',String(60*fps),'-threads','1','-f','rawvideo','-'],{maxBuffer:600e6,timeout:120000}),tracker=new Tracker(raw.subarray(0,size),w,h,seed.x*w,seed.y*h),rows=[];
 for(let i=0;i<raw.length/size;i++){const r=tracker.next(raw.subarray(i*size,(i+1)*size),i/fps),valid=r.ok&&r.metricEligible===true;rows.push({t:i/fps,valid,tracked:valid,metricEligible:valid,x:valid?r.x/w:null,y:valid?r.y/h:null,barY:valid?r.y/h:null,barX:valid?r.x/w:null,breakBefore:r.breakBefore===true,reason:r.reason??null});if(!r.ok)break;}
 return {rows,sourceFrames:raw.length/size};
}
const marker=run(10,seeds.wrist,BenchWristMarkerTracker),bar=run(30,seeds.bar,PlateMemoryHubTracker);
const surfaces=(seeds.surfaces??[]).map(s=>makeBenchSurfaceReview({...s,width:meta.width,height:meta.height}));
const report=reviewBenchIntelligence({frames:bar.rows,marker:marker.rows,surfaceReviews:surfaces});
const aggregate={schema:'dc-bench-intelligence-development-v1',sourceSha256:createHash('sha256').update(await readFile(video)).digest('hex'),markerSamples:marker.sourceFrames,markerObserved:report.markerObserved,barObserved:bar.rows.filter(r=>r.valid).length,barSamples:bar.sourceFrames,barCandidates:report.barCandidates,markerSupportedCandidates:report.supportedCandidates,partialCandidates:report.partialCandidates,manualSurfaceReviews:surfaces.length,contactAutomaticallyVerified:0,officialJudgment:null,notes:'Manual seed, colored image feature (not wrist joint), same-source bar trace, manual surface review; development replay not independent accuracy.'};
console.log(JSON.stringify(aggregate));await writeFile(out,JSON.stringify({aggregate,marker:marker.rows,bar:bar.rows,report},null,2)+'\n');
