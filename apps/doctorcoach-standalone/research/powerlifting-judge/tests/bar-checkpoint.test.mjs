import test from 'node:test';
import assert from 'node:assert/strict';
import {createBarCheckpointScanner} from '../src/bar-checkpoint.mjs';
const w=144,h=256;
function frame(t,{stationary=false,single=false,camera=false}={}){
 const data=new Uint8ClampedArray(w*h*4),shift=camera?Math.round(12*Math.sin(t)):0;
 const y0=stationary?100:100+Math.round(36*Math.max(0,1-Math.abs(t-3)/1.5));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4, yy=y-shift, bg=yy<53?((Math.floor(x/7)+Math.floor(yy/6))%2?160:65):110;
  const red=(x-35)**2+(yy-y0)**2<15**2||!single&&(x-109)**2+(yy-y0)**2<15**2;
  data.set(red?[195,30,35,255]:[bg,bg,bg,255],i);
 }
 return {width:w,height:h,data};
}
function scan(opts){const s=createBarCheckpointScanner();for(let i=0;i<=60;i++)s.add(i/10,frame(i/10,opts));return s.finish();}
test('paired reversal gives candidate time but no anatomy or official ruling',()=>{const r=scan({});assert.ok(r);assert.ok(Math.abs(r.bottomAt-3)<=.1);assert.equal(r.source,'paired-plate-reversal');assert.ok(!('hip' in r));});
test('stationary plates or one visible plate do not yield a checkpoint',()=>{assert.equal(scan({stationary:true}),null);assert.equal(scan({single:true}),null);});
test('camera-only motion does not count as a lift reversal',()=>{assert.equal(scan({stationary:true,camera:true}),null);});
import {simpleGuidedPlan,simpleReviewChecks} from '../src/simple-judge.mjs';
import * as bar from '../src/bar-checkpoint.mjs';
function sideFrame(t,{stationary=false,camera=false,clipped=false}={}){
 const data=new Uint8ClampedArray(w*h*4),shift=camera?Math.round(12*Math.sin(t)):0;
 const move=stationary?0:Math.max(0,1-Math.abs(t-2)/1.0,1-Math.abs(t-6)/1.0);
 const cy=(clipped?30:82)+Math.round(42*move);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,yy=y-shift,bg=yy<53?((Math.floor(x/7)+Math.floor(yy/6))%2?160:65):110;
  const red=(x-72)**2+(yy-cy)**2<29**2;
  data.set(red?[195,30,35,255]:[bg,bg,bg,255],i);
 }
 return {width:w,height:h,data};
}
function sideScan(opts){const fn=bar.createSidePlateCheckpointScanner;assert.equal(typeof fn,'function');const s=fn();for(let i=0;i<=80;i++)s.add(i/10,sideFrame(i/10,opts));return s.finish();}
test('side-view dominant single plate proposes two separate reversal windows without anatomical judgment',()=>{
 const rs=sideScan({});assert.equal(rs.length,2);assert.ok(Math.abs(rs[0].bottomAt-2)<=.15);assert.ok(Math.abs(rs[1].bottomAt-6)<=.15);
 for(const r of rs){assert.equal(r.source,'side-plate-reversal-candidate');assert.equal(r.releaseEligible,false);assert.equal(r.anatomicalDepthVerified,false);assert.equal(r.officialJudgment,null);assert.ok(!('hip' in r));}
});
test('side-view scanner abstains on a stationary plate and camera-only motion',()=>{assert.deepEqual(sideScan({stationary:true}),[]);assert.deepEqual(sideScan({stationary:true,camera:true}),[]);});
test('bar-only review holds candidate, slows ascent, and never becomes an anatomical ruling',()=>{
 const row=scan({});const plan=simpleGuidedPlan({lift:'bar',rows:[row]},6);
 assert.equal(plan[1].at,row.bottomAt);assert.equal(plan[1].ms,1700);assert.equal(plan[2].rate,.5);
 assert.deepEqual(simpleReviewChecks('bar',row),[]);
 assert.ok(simpleReviewChecks('squat',row).every(x=>x.status==='unknown'));
 assert.deepEqual(simpleGuidedPlan({lift:'bar',rows:[{bottomAt:3,ascentEnd:4}]},6),[]);
});
