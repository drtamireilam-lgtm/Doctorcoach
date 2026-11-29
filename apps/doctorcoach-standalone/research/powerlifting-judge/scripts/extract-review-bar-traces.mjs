// Selected public developmental footage, manually reviewed approximate seed centers at scaled 180×320 first frame.
// Outputs private transient tracker observations only, never a calibrated bar ground truth.
import {execFileSync} from 'node:child_process';import {mkdir,writeFile} from 'node:fs/promises';import {join} from 'node:path';import {RecoveryHubTracker} from '../src/tracker.mjs';
const [root,out]=process.argv.slice(2);if(!out)throw Error('Usage: local-public-video-dir private-output-dir');
await mkdir(out,{recursive:true});
const specs=[['GB_S02_R29',107,276],['GB_S01_R02',112,276],['GB_S02_R26',111,277],['GB_S01_R22',82,293],['GB_S01_R11',95,285],['GB_S01_R13',102,297],['PB_S01_R07',97,297],['PB_S01_R08',98,300]];
const w=180,h=320,stride=w*h*4,fps=30;
for(const [f,x,y] of specs){const data=execFileSync('ffmpeg',['-v','error','-threads','1','-i',join(root,f+'.mp4'),'-vf','fps=30,scale=180:320,format=rgba','-threads','1','-f','rawvideo','-'],{maxBuffer:80e6});if(data.length%stride)throw Error('Decode mismatch');
 const tracker=new RecoveryHubTracker(data.subarray(0,stride),w,h,x,y),frames=[];let stop=null;
 for(let i=0;i<data.length/stride;i++){const t=i/fps,q=tracker.next(data.subarray(i*stride,(i+1)*stride),t);if(!q.ok){stop=q.reason;break;}frames.push({t,tracked:!q.missing,metricEligible:q.metricEligible===true,x:q.missing?null:q.x/w,barY:q.missing?null:q.y/h,breakBefore:q.breakBefore??false});}
 await writeFile(join(out,'dc-ti12-bar-'+f+'.json'),JSON.stringify({frames}));console.log(f,{decoded:data.length/stride,processed:frames.length,eligible:frames.filter(f=>f.metricEligible).length,stop});
}
