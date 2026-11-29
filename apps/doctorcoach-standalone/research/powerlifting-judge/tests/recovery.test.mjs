import test from 'node:test';
import assert from 'node:assert/strict';
import {RecoveryHubTracker,trackingSummary} from '../src/tracker.mjs';
import {splitBarSegments} from '../src/vbt.mjs';
const w=112,h=140;
function recoveryImage(x,y,{hidden=false,duplicate=false}={}){
 const a=new Uint8Array(w*h*4);for(let i=0;i<a.length;i+=4){a[i]=a[i+1]=a[i+2]=48;a[i+3]=255;}
 if(hidden)return a;
 for(const [cx,cy] of [[x,y],...(duplicate?[[x+18,y]]:[])])for(let j=-10;j<=10;j++)for(let k=-10;k<=10;k++){
  const i=((cy+j)*w+cx+k)*4,v=((k*31+j*17+k*j*9+9000)%170+170)%170+70;
  a[i]=a[i+1]=a[i+2]=v;
 }
 return a;
}
test('recovery waits three matching frames and inserts a boundary, never fills gap',()=>{
 const tr=new RecoveryHubTracker(recoveryImage(50,70),w,h,50,70);
 let t=0;const next=(x,y,opt)=>tr.next(recoveryImage(x,y,opt),t+=1/30);
 assert.ok(next(50,70).metricEligible);assert.ok(next(50,69).metricEligible);
 for(let i=0;i<8;i++){const p=next(50,69,{hidden:true});assert.equal(p.missing,true);assert.equal(p.metricEligible,false);assert.equal(p.y,undefined);}
 assert.equal(next(50,60).missing,true);assert.equal(next(50,59).missing,true);
 const p=next(50,58);assert.equal(p.recovered,true);assert.equal(p.breakBefore,true);assert.ok(Math.abs(p.y-58)<=2);
 assert.equal(next(50,57).metricEligible,true);
});
test('long occlusion latches loss; never resumes automatically',()=>{
 const tr=new RecoveryHubTracker(recoveryImage(50,70),w,h,50,70);
 tr.next(recoveryImage(50,70),0);let p;
 for(let i=1;i<=30;i++)p=tr.next(recoveryImage(50,70,{hidden:true}),i/30);
 assert.equal(p.ok,false);assert.equal(tr.next(recoveryImage(50,70),31/30).ok,false);
});
test('duplicate targets are not automatically reacquired',()=>{
 const tr=new RecoveryHubTracker(recoveryImage(50,70),w,h,50,70);tr.next(recoveryImage(50,70),0);
 tr.next(recoveryImage(50,70,{hidden:true}),1/30);
 for(let i=2;i<9;i++)assert.equal(tr.next(recoveryImage(45,70,{duplicate:true}),i/30).missing,true);
});
test('timestamp discontinuity requires reseeding and cannot form VBT',()=>{
 const tr=new RecoveryHubTracker(recoveryImage(50,70),w,h,50,70);tr.next(recoveryImage(50,70),0);
 assert.equal(tr.next(recoveryImage(50,70),.3).ok,false);
 const frames=[{t:0,tracked:true,barY:.5},{t:.03,tracked:false,metricEligible:false,barY:null},{t:.06,tracked:true,barY:.4,breakBefore:true,recovered:true}];
 assert.equal(splitBarSegments(frames).length,2);assert.equal(trackingSummary(frames).missing,1);
});
import {buildTrainingReview} from '../src/integration.mjs';
test('training handoff excludes synthetic and unreviewed velocity, never adjusts load',()=>{
 const row={id:'rep-1',segment:0,start:1,end:2,review:'pending',meanVelocityMps:.7},summary={observed:50,missing:2,provisional:1,segments:2};
 const cfg={lift:'bench',source:'local-video',measurement:{calibrated:true,rows:[row]},summary};
 assert.equal(buildTrainingReview(cfg).candidates[0].meanVerticalVelocityMps,null);
 row.review='user-confirmed';assert.equal(buildTrainingReview(cfg).candidates[0].meanVerticalVelocityMps,.7);
 assert.equal(buildTrainingReview(cfg).automaticLoadAdjustment,false);
 cfg.measurement.calibrated=false;assert.equal(buildTrainingReview(cfg).candidates[0].meanVerticalVelocityMps,null);
 assert.throws(()=>buildTrainingReview({...cfg,source:'synthetic'}));
});
