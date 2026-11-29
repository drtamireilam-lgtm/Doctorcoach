import test from 'node:test';
import assert from 'node:assert/strict';
import {BenchAdaptiveTracker} from '../src/bench-adaptive.mjs';
const w=180,h=320;
function frame(cx=110,cy=120,{missing=false,rival=false,cut=false}={}){
 const rgba=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let d=x-cx,e=y-cy;if(rival&&Math.abs(d-24)<Math.abs(d))d-=24;
  const v=cut?245:!missing&&Math.abs(d)<=10&&Math.abs(e)<=10?((d*31+e*17+d*e*13+10000)%170+170)%170+60:40,i=(y*w+x)*4;
  rgba[i]=rgba[i+1]=rgba[i+2]=v;rgba[i+3]=255;
 }return rgba;
}
function start(){
 const tr=new BenchAdaptiveTracker(frame(),w,h,110,120);
 for(let i=0;i<15;i++){const r=tr.next(frame(110,120+i),i/30);assert.equal(r.metricEligible,true);assert.equal(r.y,120+i);}
 assert.ok(tr.anchors.length>=2);return tr;
}
test('reacquisition requires three observed confirmations, never fills missing frames, and breaks continuity',()=>{
 const tr=start();
 for(let i=15;i<18;i++){const r=tr.next(frame(110,134,{missing:true}),i/30);assert.equal(r.ok,true);assert.equal(r.metricEligible,false);assert.equal(r.x,undefined);}
 for(let i=18;i<20;i++){const r=tr.next(frame(110,138),i/30);assert.equal(r.reason,'adaptive-confirming');assert.equal(r.metricEligible,false);}
 const r=tr.next(frame(110,138),20/30);assert.equal(r.recovered,true);assert.equal(r.breakBefore,true);assert.equal(r.y,138);assert.ok(r.anchorSupport>=2);
 const next=tr.next(frame(110,139),21/30);assert.equal(next.metricEligible,true);assert.equal(next.recovered,false);assert.equal(next.y,139);
});
test('unresolved loss times out and does not silently restart',()=>{
 const tr=start();let r;
 for(let i=15;i<=35;i++){r=tr.next(frame(110,134,{missing:true}),i/30);if(!r.ok)break;assert.equal(r.metricEligible,false);}
 assert.equal(r.reason,'adaptive-recovery-timeout');assert.equal(tr.next(frame(),1.3).reason,'adaptive-reseed-required');
});
test('cuts, time jumps and insufficient trusted history cannot recover',()=>{
 let tr=start();assert.equal(tr.next(frame(110,134,{cut:true}),.5).reason,'adaptive-scene-discontinuity');
 tr=start();assert.equal(tr.next(frame(),.8).reason,'adaptive-time-discontinuity');
 tr=new BenchAdaptiveTracker(frame(),w,h,110,120);tr.next(frame(),0);assert.equal(tr.next(frame(110,120,{missing:true}),1/30).ok,false);
});
test('competing equally plausible candidates veto automatic recovery',()=>{
 const tr=start();
 for(let i=15;i<22;i++)assert.equal(tr.next(frame(110,134,{missing:true}),i/30).metricEligible,false);
 const r=tr.next(frame(98,141,{rival:true}),22/30);assert.equal(r.reason,'adaptive-recovery-ambiguous');assert.equal(r.ok,false);
});
