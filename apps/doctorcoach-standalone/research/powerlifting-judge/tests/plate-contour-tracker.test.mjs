import test from 'node:test';
import assert from 'node:assert/strict';
import {PlateContourTracker} from '../src/plate-contour-tracker.mjs';
const w=180,h=320;
function frame(cx=76,cy=130,{shaft=true,plate=true,cut=false}={}){
 const a=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=x-cx,dy=y-cy,k=(y*w+x)*4,on=plate&&(dx/12)**2+(dy/20)**2<1;
  let rgb=cut?[245,245,245]:on?[135,50,55]:[30,30,30];
  if(shaft&&dx>=-2&&dx<=22&&Math.abs(dy)<=0)rgb=[210,210,210];
  if(shaft&&dx===0&&Math.abs(dy)<=3)rgb=[220,220,220];
  a.set([...rgb,255],k);
 }return a;
}
test('red silhouette and actual visible shaft/texture corroborate the selected hub',()=>{
 const tr=new PlateContourTracker(frame(),w,h,76,130);
 for(let i=0;i<22;i++){const p=tr.next(frame(76,130+i),i/30);assert.equal(p.ok,true);assert.equal(p.metricEligible,true);assert.ok(Math.abs(p.y-(130+i))<=2);assert.ok(Math.abs(p.x-76)<=2);}
});
test('a red silhouette alone is not a measurement; a later actual re-observation separates continuity',()=>{
 const tr=new PlateContourTracker(frame(),w,h,76,130);
 for(let i=0;i<5;i++)assert.equal(tr.next(frame(76,130+i),i/30).metricEligible,true);
 const p=tr.next(frame(76,135,{shaft:false}),5/30);assert.equal(p.ok,true);assert.equal(p.metricEligible,false);assert.match(p.evidence,/provisional/);
 const q=tr.next(frame(76,135),6/30);assert.equal(q.ok,true);assert.equal(q.metricEligible,true);assert.equal(q.breakBefore,true);
});
test('reject missing seed shaft, missing plate, cuts and timestamp discontinuity',()=>{
 assert.throws(()=>new PlateContourTracker(frame(76,130,{shaft:false}),w,h,76,130),/shaft/);
 let tr=new PlateContourTracker(frame(),w,h,76,130);tr.next(frame(),0);assert.equal(tr.next(frame(76,130,{plate:false,shaft:false}),1/30).ok,false);
 tr=new PlateContourTracker(frame(),w,h,76,130);tr.next(frame(),0);assert.equal(tr.next(frame(76,130,{cut:true}),1/30).reason,'contour-scene-discontinuity');
 tr=new PlateContourTracker(frame(),w,h,76,130);tr.next(frame(),0);assert.equal(tr.next(frame(),.3).reason,'contour-time-discontinuity');
});
