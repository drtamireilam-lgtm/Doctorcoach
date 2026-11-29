import test from 'node:test';
import assert from 'node:assert/strict';
import {SmartHubTracker,trackingSummary,barObservations} from '../src/tracker.mjs';
import {splitBarSegments,detectVbtCandidates,syntheticVbtTrace} from '../src/vbt.mjs';
import {validateSensorReference,compareSensorReference} from '../src/sensor.mjs';
const w=160,h=160;
function frame(x,y,{hide=false,full=false}={}){
 const rgba=new Uint8Array(w*h*4);
 for(let cy=0;cy<h;cy++)for(let cx=0;cx<w;cx++){
  const d=Math.hypot(cx-x,cy-y),i=(cy*w+cx)*4;
  let c=[42,45,47];if(!full&&Math.hypot(cx-(x-5),cy-y)<23)c=[190,35,28];
  if(!full&&d<8)c=[20,20,20];
  if(!full&&d<6&&((cx-x===0)||(cy-y===-2&&cx<x+2)))c=[240,240,240];
  if(hide&&d<10)c=[65,65,65];rgba.set([...c,255],i);
 }
 return rgba;
}
test('Smart Hub tracks selected center and preserves offset from plate centroid',()=>{
 const tr=new SmartHubTracker(frame(70,80),w,h,70,80);
 for(let j=0;j<8;j++){const p=tr.next(frame(70+j,80-j*2));assert.ok(p.ok,p.reason);assert.ok(Math.hypot(p.x-(70+j),p.y-(80-j*2))<=3);assert.equal(p.metricEligible,true);}
});
test('occluded hub does not become metric-eligible using plate alone and full loss is latched',()=>{
 const tr=new SmartHubTracker(frame(70,80),w,h,70,80);assert.ok(tr.next(frame(70,80)).ok);
 const hidden=tr.next(frame(71,78,{hide:true}));assert.ok(!hidden.ok||hidden.metricEligible===false);
 const gone=tr.next(frame(71,78,{full:true}));assert.equal(gone.ok,false);assert.equal(tr.next(frame(70,80)).reason,'reseed-required');
 const restarted=new SmartHubTracker(frame(70,80),w,h,70,80);assert.ok(restarted.next(frame(71,78)).ok);
});
test('provisional samples and explicit restarts separate VBT evidence',()=>{
 const f=[{t:0,tracked:true,barY:.5},{t:.03,tracked:true,barY:.49,metricEligible:false},{t:.06,tracked:true,barY:.48},{t:.09,tracked:false,barY:null},{t:.12,tracked:true,barY:.47,breakBefore:true}];
 const s=trackingSummary(f);assert.deepEqual([s.observed,s.provisional,s.missing,s.segments],[3,1,1,3]);assert.equal(splitBarSegments(f).length,3);
 const data=syntheticVbtTrace().frames.map(f=>f.t>.8&&f.t<1.4?{...f,metricEligible:false}:f);assert.ok(detectVbtCandidates(data).length<3);
});
const ref={schema:'dc-sensor-reference-v1',lift:'bench',reps:[{id:'rep-1',start:1,end:2,meanVelocityMps:.5},{id:'rep-2',start:3,end:4,meanVelocityMps:.4}]};
const rows=[{id:'rep-1',start:1.04,end:2.02,meanVelocityMps:.55,review:'user-confirmed'},{id:'rep-2',start:3,end:4,meanVelocityMps:.35,review:'user-confirmed'}];
test('sensor comparison matches ID and times; signed bias and absolute errors',()=>{
 const r=compareSensorReference(rows,ref,{lift:'bench',sameRecording:true,timeAligned:true});assert.equal(r.available,true);assert.equal(r.matched,2);assert.equal(r.meanAbsoluteErrorMps,.05);assert.equal(r.biasMps,0);assert.equal(r.maxAbsoluteErrorMps,.05);assert.equal(r.independentlyValidated,false);
});
test('sensor gate rejects synthetic source, unsynced times, wrong lift, invalid or unreviewed rows',()=>{
 const cfg={lift:'bench',sameRecording:true,timeAligned:true};
 for(const patch of [{source:'synthetic'},{timeAligned:false},{sameRecording:false},{lift:'squat'}])assert.equal(compareSensorReference(rows,ref,{...cfg,...patch}).available,false);
 assert.equal(compareSensorReference(rows.map(x=>({...x,start:x.start+.3})),ref,cfg).available,false);
 assert.equal(compareSensorReference(rows.map(x=>({...x,review:'pending'})),ref,cfg).available,false);
 assert.throws(()=>validateSensorReference({...ref,reps:[ref.reps[0],ref.reps[0]]}));
 assert.throws(()=>validateSensorReference({...ref,reps:[{...ref.reps[0],meanVelocityMps:null}]}));
});
