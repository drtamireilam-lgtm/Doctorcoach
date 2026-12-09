import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {analyzeVideo,renderDiagnostic} from '../analyze.mjs';
import {createAnalysisServer} from '../http.mjs';
import {assessCase} from '../audit.mjs';
const dir=await mkdtemp(join(tmpdir(),'judge-test-'));
const video=join(dir,'test.mp4'),bad=join(dir,'bad.mp4');
execFileSync('ffmpeg',['-y','-v','error','-f','lavfi','-i','color=c=gray:s=144x256:r=10:d=2','-c:v','libx264','-pix_fmt','yuv420p',video]);
await writeFile(bad,'not a video');
const token='local-test-service-token-32-characters';
test('native video decode does not invent a lift or anatomy',async()=>{
 const report=await analyzeVideo(video,{modelPath:'/missing/model.task'});
 assert.equal(report.decodedFrames,20);assert.equal(report.checkpoint,null);
 assert.equal(report.poseStatus,'model-unavailable-or-inference-failed');assert.equal(report.officialJudgment,null);
 assert.equal(report.anatomy.verified,false);assert.equal(report.releaseEligible,false);
 assert.equal(await renderDiagnostic(video,report,join(dir,'should-not-exist.mp4')),false);
 await assert.rejects(analyzeVideo(bad));
});
test('authenticated local HTTP workflow returns incomplete truthful report',async()=>{
 const s=createAnalysisServer({token});await new Promise(r=>s.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+s.address().port;
 try{
  const bytes=await import('node:fs/promises').then(m=>m.readFile(video));
  assert.equal((await fetch(base+'/v1/analyze',{method:'POST',headers:{'content-type':'video/mp4'},body:bytes})).status,401);
  assert.equal((await fetch(base+'/v1/analyze',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'text/plain'},body:bytes})).status,415);
  const result=await fetch(base+'/v1/analyze',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'video/mp4'},body:bytes});
  assert.equal(result.status,200);const report=await result.json();assert.equal(report.releaseEligible,false);assert.equal(report.decodedFrames,20);assert.equal(report.estimatedLift,null);
 }finally{await new Promise(r=>s.close(r));}
});
test('reference checkpoint alone cannot authorize a release',()=>{
 const ref={lift:'squat',reference:{bottomWindowSeconds:[2.4,2.8],observedFinishWindowSeconds:[4.5,5.5],independent:false}};
 const report={checkpoint:{bottomAt:2.6,ascentEnd:5},releaseEligible:false,anatomy:{verified:false}};
 const gate=assessCase(ref,report);assert.equal(gate.bottomMatch,true);assert.equal(gate.finishMatch,true);assert.equal(gate.eligible,false);
});
test('diagnostic freeze overlays only explicitly provisional joint-centre geometry',async()=>{
 const output=join(dir,'synthetic-review.mp4');
 const report={duration:2,poseRows:[{ascentEnd:1.8}],finePose:{status:'candidate',rows:[{checkpoint:{t:1,hipCentre:{x:.4,y:.6},kneeCentre:{x:.5,y:.6}}}]}};
 assert.equal(await renderDiagnostic(video,report,output),true);
 const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_name','-of','json',output],{encoding:'utf8'}));
 assert.equal(info.streams[0].codec_name,'h264');assert.ok(Number(info.format.duration)>3.5);
 // A yellow line must persist for the hold, not be baked onto descent/ascent.
 const rgb=at=>execFileSync('ffmpeg',['-v','error','-ss',String(at),'-i',output,'-frames:v','1','-vf','crop=2:2:50:432','-pix_fmt','rgb24','-f','rawvideo','-']);
 const yellow=b=>b[0]>140&&b[1]>140&&b[2]<100;
 assert.equal(yellow(rgb(.5)),false);assert.equal(yellow(rgb(1.2)),true);
 assert.equal(yellow(rgb(2.5)),true);assert.equal(yellow(rgb(3.2)),false);
});
test.after(async()=>{await rm(dir,{recursive:true,force:true});});
