import test from 'node:test';
import assert from 'node:assert/strict';
import {assessBenchDepth,observeBenchPause} from '../src/bench-review.mjs';
import {simpleReviewRows,simpleRepVerdict} from '../src/simple-review.mjs';
const pair=(y)=>({shoulder:{x:.4,y:.5},elbow:{x:.6,y}});
const ev={level:true,bottom:true,left:true,right:true};
test('bench depth requires both sides; one confirmed shallow side suffices for fail',()=>{
 assert.equal(assessBenchDepth({left:pair(.55)},ev).state,'unknown');
 assert.equal(assessBenchDepth({left:pair(.55),right:pair(.56)},ev).state,'pass');
 assert.equal(assessBenchDepth({left:pair(.47)},ev).state,'fail');
 assert.equal(assessBenchDepth({left:pair(.55),right:pair(.5)},ev).state,'unknown');
 assert.equal(assessBenchDepth({left:pair(.47),right:pair(.47)},{...ev,level:false}).state,'unknown');
});
test('a reviewed bench cannot receive white if elbow depth is not confirmed',()=>{
 const manual={contact:'pass',pause:'pass',elbows:'pass'};
 assert.equal(simpleRepVerdict('bench',simpleReviewRows('bench',{manual}),{allChecked:true}).light,'pending');
 const depth=assessBenchDepth({left:pair(.55),right:pair(.56)},ev);
 assert.equal(simpleRepVerdict('bench',simpleReviewRows('bench',{manual,benchDepth:depth}),{allChecked:true}).light,'white');
 assert.deepEqual(simpleRepVerdict('bench',simpleReviewRows('bench',{manual,benchDepth:assessBenchDepth({left:pair(.45)},ev)}),{allChecked:true}).reasons,[{key:'elbowDepth',color:'red'}]);
});
const c={kind:'pose-cycle-candidate',descentStart:0,bottomAt:.6,ascentEnd:1.2};
const bar=[.2,.3,.4,.5,.499,.4,.2].map((barY,i)=>({t:i*.2,barY,tracked:true,metricEligible:true}));
test('pause observation reports bounded sampled duration, never a legal pause verdict',()=>{
 const r=observeBenchPause(bar,c);assert.equal(r.status,'observed');assert.equal(r.duration,.2);assert.equal(r.officialJudgment,null);
 assert.equal(observeBenchPause(bar.map((x,i)=>i===3?{...x,metricEligible:false}:x),c).status,'unknown');
 assert.equal(observeBenchPause(bar.filter((x,i)=>i!==2),c).status,'unknown');
 assert.equal(observeBenchPause(bar.map((x,i)=>i===4?{...x,breakBefore:true}:x),c).status,'unknown');
 assert.equal(observeBenchPause(bar.map(x=>({...x,barY:.3})),c).status,'unknown');
});
import {benchTorsoContext} from '../src/bench-review.mjs';
test('torso context distinguishes projected position but never judges the lift',()=>{
 const c={side:'left',descentStart:0,ascentEnd:1};
 const samples=(horizontal)=>Array.from({length:6},(_,i)=>{const points=Array(33).fill(null);points[11]={x:.2,y:.4,visibility:1};points[23]={x:horizontal?.6:.2,y:horizontal?.4:.8,visibility:1};return {t:i*.2,status:'measured',personCount:1,points};});
 assert.equal(benchTorsoContext(samples(true),c,{width:640,height:360}).projection,'horizontal-image');
 assert.equal(benchTorsoContext(samples(false),c,{width:640,height:360}).projection,'upright-image');
 assert.equal(benchTorsoContext(samples(false).slice(0,2),c,{width:640,height:360}).projection,'unknown');
 assert.equal(benchTorsoContext(samples(true),c,{width:640,height:360}).officialJudgment,null);
});
