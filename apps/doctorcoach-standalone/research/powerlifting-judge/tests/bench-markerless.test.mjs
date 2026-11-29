import test from 'node:test';import assert from 'node:assert/strict';
import {BenchMarkerlessTracker} from '../src/bench-markerless.mjs';
import {reviewBenchIntelligence} from '../src/bench-intelligence.mjs';
import {syntheticVbtTrace} from '../src/vbt.mjs';
const w=180,h=320;
function grayFrame(cx=110,cy=120,{missing=false,rival=false,cut=false}={}){
 const rgba=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let d=x-cx,e=y-cy;if(rival&&Math.abs(d-14)<Math.abs(d))d-=14;
  const on=!missing&&Math.abs(d)<=10&&Math.abs(e)<=10,v=on?((d*31+e*17+d*e*13+10000)%170+170)%170+60:cut?245:40,i=(y*w+x)*4;
  rgba[i]=rgba[i+1]=rgba[i+2]=v;rgba[i+3]=255;}
 return rgba;
}
test('grayscale-only feature tracks an actual translation at 30 Hz; no color marker needed',()=>{
 const tr=new BenchMarkerlessTracker(grayFrame(),w,h,110,120);for(let i=0;i<12;i++){const r=tr.next(grayFrame(110,120+i),i/30);assert.equal(r.ok,true);assert.equal(r.x,110);assert.equal(r.y,120+i);assert.equal(r.evidence,'grayscale-appearance-feature');}
 assert.throws(()=>new BenchMarkerlessTracker(grayFrame(110,120,{missing:true}),w,h,110,120),/distinctive/);
});
test('unavailable texture, scene cut, time break and reseed requirement withhold rather than infer',()=>{
 let tr=new BenchMarkerlessTracker(grayFrame(),w,h,110,120);tr.next(grayFrame(),0);assert.equal(tr.next(grayFrame(110,120,{missing:true}),1/30).ok,false);assert.equal(tr.next(grayFrame(),2/30).reason,'feature-reseed-required');
 tr=new BenchMarkerlessTracker(grayFrame(),w,h,110,120);tr.next(grayFrame(),0);assert.equal(tr.next(grayFrame(110,120,{cut:true}),1/30).reason,'feature-scene-discontinuity');
 tr=new BenchMarkerlessTracker(grayFrame(),w,h,110,120);tr.next(grayFrame(),0);assert.equal(tr.next(grayFrame(),.3).reason,'feature-time-discontinuity');
});
test('a manual checkpoint inside a cycle cannot establish continuous marker support',()=>{
 const frames=syntheticVbtTrace().frames.map(r=>({...r,metricEligible:true})),marker=frames.map(r=>({t:r.t,valid:true,x:.6,y:r.barY*.8+.1,segment:0,seedMethod:'manual-grayscale-feature'}));
 const r=reviewBenchIntelligence({frames,marker});assert.equal(r.supportedCandidates,3);assert.equal(r.supportedDescents,3);assert.equal(r.supportedAscents,3);
 const boundary=r.rows[0].up.start,at=marker.findIndex(x=>x.t>=boundary),split=marker.map((m,i)=>({...m,segment:i>=at?1:0,breakBefore:i===at}));const q=reviewBenchIntelligence({frames,marker:split});
 assert.equal(q.markerSegments,2);assert.equal(q.supportedCandidates,2);assert.equal(q.rows[0].markerSupports,false);
 // Even if a producer forgot to set breakBefore, the segment provenance vetoes fusion.
 assert.equal(reviewBenchIntelligence({frames,marker:split.map(m=>({...m,breakBefore:false}))}).supportedCandidates,2);
});
