// Local actual-video development comparison. No source or labels committed.
// Select the same visible hub once before replaying all methods.
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {PlateMemoryHubTracker} from '../src/plate-memory-recovery.mjs';
import {BenchAdaptiveTracker} from '../src/bench-adaptive.mjs';
import {PlateContourTracker} from '../src/plate-contour-tracker.mjs';
import {makeBarBenchmarkTrace,evaluateBarBenchmark,makeBarBenchmarkReference} from '../src/bar-benchmark.mjs';
import {reviewSetPhases} from '../src/set-phase-review.mjs';
const [video,specFile,out]=process.argv.slice(2);if(!out)throw Error('Usage: VIDEO LOCAL_SPEC_JSON OUTPUT');
const spec=JSON.parse(await readFile(specFile)),m=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,duration','-of','json',video])).streams[0],meta={recordingSha256:createHash('sha256').update(await readFile(video)).digest('hex'),width:m.width,height:m.height,duration:Number(m.duration),lift:spec.lift};
const scale=Math.min(1,320/Math.max(m.width,m.height)),w=Math.round(m.width*scale),h=Math.round(m.height*scale),stride=w*h*4,fps=30,start=Math.round(spec.seed.t*fps),raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',video,'-vf',`fps=30,scale=${w}:${h},format=rgba`,'-threads','1','-frames:v','1800','-f','rawvideo','-'],{maxBuffer:500e6,timeout:120000});
if(!Number.isInteger(raw.length/stride)||start<0||start>=raw.length/stride)throw Error('Invalid source or seed');
const ref=makeBarBenchmarkReference(meta,spec.labels,{reviewer:'development-estimate',blind:true,preselected:true}); // schema wrapper only; actual estimates not independent
const results={};
for(const Tracker of [PlateMemoryHubTracker,BenchAdaptiveTracker,PlateContourTracker]){
 try{
  const tr=new Tracker(raw.subarray(start*stride,(start+1)*stride),w,h,spec.seed.x*w,spec.seed.y*h),rows=[];
  for(let i=start;i<raw.length/stride;i++){
   const p=tr.next(raw.subarray(i*stride,(i+1)*stride),i/fps),tracked=p.ok&&!p.missing&&Number.isFinite(p.x)&&Number.isFinite(p.y),eligible=tracked&&p.metricEligible===true;
   rows.push({t:i/fps,tracked,metricEligible:eligible,x:tracked?p.x/w:null,barY:tracked?p.y/h:null,barX:tracked?p.x/w:null,breakBefore:p.breakBefore===true,recovered:p.recovered===true,reason:p.reason??null,evidence:p.evidence??null});
   if(!p.ok)break;
  }
  const trace=makeBarBenchmarkTrace(meta,rows),score=evaluateBarBenchmark(ref,trace),phases=reviewSetPhases({frames:rows,lift:spec.lift});
  results[Tracker.name]={trace,score,phases,eligible:rows.filter(r=>r.metricEligible).length};
  console.log(JSON.stringify({method:Tracker.name,eligible:results[Tracker.name].eligible,visible:score.counts.visible,withinTolerance:score.counts.accurateVisible,outsideTolerance:score.counts.inaccurateVisible,withheld:score.counts.unavailableVisible,completeCycles:phases.completeCount}));
 }catch(e){results[Tracker.name]={error:e.message};console.log(Tracker.name,e.message);}
}
await writeFile(out,JSON.stringify({schema:'dc-plate-contour-development-v1',meta,referenceOrigin:'assistant-development',results},null,2)+'\n');
