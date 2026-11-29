import test from 'node:test';import assert from 'node:assert/strict';
import {BenchWristMarkerTracker,makeBenchSurfaceReview,makeBenchElbowReview,reviewBenchIntelligence} from '../src/bench-intelligence.mjs';
import {syntheticVbtTrace} from '../src/vbt.mjs';
const w=180,h=320;
function frame(x=110,y=120,{rival=false,missing=false,cut=false}={}){
 const a=new Uint8Array(w*h*4);for(let j=0;j<h;j++)for(let i=0;i<w;i++){const k=(j*w+i)*4,on=!missing&&Math.abs(i-x)<=5&&Math.abs(j-y)<=5||rival&&Math.abs(i-x-16)<=4&&Math.abs(j-y)<=4;const p=on?[245,111,20]:cut?[240,240,240]:[45,49,55];a.set([...p,255],k);}
 return a;
}
test('manual saturated marker survives observed movement, not an anatomical landmark',()=>{
 const tr=new BenchWristMarkerTracker(frame(),w,h,110,120);for(let i=0;i<10;i++){const r=tr.next(frame(110,120+i*2),i/10);assert.equal(r.ok,true);assert.equal(r.x,110);assert.equal(r.y,120+i*2);assert.equal(r.evidence,'selected-colored-marker');}
 assert.throws(()=>new BenchWristMarkerTracker(frame(),w,h,50,50),/distinctive/);
});
test('loss, competing marker, camera discontinuity and timing reject and require reselection',()=>{
 let t=new BenchWristMarkerTracker(frame(),w,h,110,120);t.next(frame(),0);assert.equal(t.next(frame(110,120,{missing:true}),.1).reason,'marker-unavailable');assert.equal(t.next(frame(),.2).reason,'marker-reseed-required');
 t=new BenchWristMarkerTracker(frame(),w,h,110,120);t.next(frame(),0);assert.equal(t.next(frame(103,120,{rival:true}),.1).reason,'marker-ambiguous');
 t=new BenchWristMarkerTracker(frame(),w,h,110,120);t.next(frame(),0);assert.equal(t.next(frame(110,120,{cut:true}),.1).reason,'marker-scene-discontinuity');
 t=new BenchWristMarkerTracker(frame(),w,h,110,120);t.next(frame(),0);assert.equal(t.next(frame(),.3).reason,'marker-time-discontinuity');
});
const bars=()=>syntheticVbtTrace().frames.map(f=>({...f,metricEligible:true}));
const marks=f=>f.filter((_,i)=>i%3===0).map(r=>({t:r.t,valid:true,x:.6,y:r.barY*.8+.1}));
test('bar candidates are corroborated only by actual contiguous marker measurements, not count extrapolation',()=>{
 const f=bars(),m=marks(f),r=reviewBenchIntelligence({frames:f,marker:m});assert.equal(r.barCandidates,3);assert.equal(r.supportedCandidates,3);assert.ok(r.rows.every(x=>x.markerUp.correlation>.9&&x.markerDown.correlation>.9));assert.equal(r.officialJudgment,null);assert.equal(r.identityVerified,false);
 const hole=m.map((x,i)=>i===7?{...x,valid:false}:x);assert.ok(reviewBenchIntelligence({frames:f,marker:hole}).supportedCandidates<3);
 const opposite=m.map(x=>({...x,y:1-x.y}));assert.equal(reviewBenchIntelligence({frames:f,marker:opposite}).supportedCandidates,0);
 assert.throws(()=>reviewBenchIntelligence({marker:[m[0],m[0]]}),/Invalid marker/);
 assert.equal(reviewBenchIntelligence({frames:f,marker:m,source:'synthetic'}).supportedCandidates,0);
});
test('surface review does not determine physical contact, and marked elbow is a manual projected angle',()=>{
 const a=makeBenchSurfaceReview({t:1,assessment:'obscured',width:w,height:h});assert.equal(a.projectedGap,null);assert.equal(a.officialJudgment,null);
 assert.throws(()=>makeBenchSurfaceReview({t:1,assessment:'visible-near',width:w,height:h}),/Two visible/);
 const near=makeBenchSurfaceReview({t:1,assessment:'visible-near',barUnder:{x:.5,y:.4},chestSurface:{x:.5,y:.4},width:w,height:h});assert.equal(near.projectedGap,0);assert.equal(near.officialJudgment,null);
 const elbow=makeBenchElbowReview({t:1,side:'left',shoulder:{x:.4,y:.4},elbow:{x:.6,y:.4},wrist:{x:.6,y:.2},width:w,height:h});assert.equal(elbow.angle,90);assert.equal(elbow.source,'manual-elbow-projection');
 assert.throws(()=>makeBenchElbowReview({t:1,side:'left',shoulder:{x:.4,y:.4},elbow:{x:.4,y:.4},wrist:{x:.6,y:.2},width:w,height:h}),/Distinct/);
});
