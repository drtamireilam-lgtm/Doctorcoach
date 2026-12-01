import test from 'node:test';
import assert from 'node:assert/strict';
import {simpleReviewRows,simpleNearestPose} from '../src/simple-review.mjs';
const sample=(t,angles,status='measured')=>({t,angles,status,personCount:1});
const candidate={kind:'pose-cycle-candidate',bottomAt:1,ascentEnd:2};
test('criteria per lift; insufficient evidence never invents a pass or fail',()=>{for(const lift of ['squat','bench','deadlift']){const rows=simpleReviewRows(lift);assert.equal(rows.length,lift==='bench'?4:3);assert.ok(rows.every(r=>r.state==='unknown'));}});
test('estimated bilateral extension and manual override stay distinct',()=>{const rows=simpleReviewRows('bench',{candidate,samples:[sample(2,{leftElbow:179,rightElbow:175})],manual:{contact:'fail'}});assert.deepEqual(rows.map(r=>[r.state,r.source]),[['fail','manual'],['unknown','none'],['unknown','none'],['pass','estimate']]);});
test('one-sided or ambiguous landmark does not pass',()=>{assert.equal(simpleReviewRows('bench',{candidate,samples:[sample(2,{leftElbow:179})]})[3].state,'unknown');assert.equal(simpleReviewRows('bench',{candidate,samples:[sample(2,{leftElbow:179,rightElbow:180},'ambiguous')]})[3].state,'unknown');});
test('confirmed depth is scoped to the selected rep and conflicting marks remain unknown',()=>{const marked={t:1,result:'below',confirmed:true};assert.equal(simpleReviewRows('squat',{candidate,depthReviews:[marked]})[0].state,'pass');assert.equal(simpleReviewRows('squat',{candidate:{...candidate,bottomAt:3},depthReviews:[marked]})[0].state,'unknown');assert.equal(simpleReviewRows('squat',{candidate,depthReviews:[marked,{...marked,result:'above'}]})[0].state,'unknown');});
test('skeleton nearest sample never bridges missing or distant data',()=>{const a=sample(0,{}),b=sample(.2,{},'no-pose');assert.equal(simpleNearestPose([a,b],.05),a);assert.equal(simpleNearestPose([a,b],.19),null);assert.equal(simpleNearestPose([a],.2),null);});

import {simpleRepVerdict,simpleFemurAxis} from '../src/simple-review.mjs';
import {interpolatedDepthMarks} from '../src/squat-depth-overlay.mjs';
test('IPF reason cards and lights distinguish reviewed faults from estimates',()=>{
 const rows=simpleReviewRows('squat',{manual:{depth:'fail',knees:'fail',return:'pass'}});
 assert.deepEqual(simpleRepVerdict('squat',rows,{faults:['commands','commands','invalid']}).reasons,[{key:'commands',color:'yellow'},{key:'depth',color:'red'},{key:'knees',color:'blue'}]);
 assert.equal(simpleRepVerdict('squat',rows).light,'red');
 assert.equal(simpleRepVerdict('squat',[{key:'depth',state:'fail',source:'estimate'}]).light,'pending');
 assert.equal(simpleRepVerdict('squat',simpleReviewRows('squat',{manual:{depth:'pass',knees:'pass',return:'pass'}})).light,'pending');
 assert.equal(simpleRepVerdict('squat',simpleReviewRows('squat',{manual:{depth:'pass',knees:'pass',return:'pass'}}),{allChecked:true}).light,'white');
 assert.deepEqual(simpleRepVerdict('deadlift',[],{faults:['knees','thighSupport','commands']}).reasons.map(x=>x.color),['red','blue','yellow']);
});
test('projected femur convention uses correct image aspect and downward vertical',()=>{
 const pose=(y,vis=1)=>{const p=Array(33).fill(null);p[23]={x:.2,y,visibility:vis};p[25]={x:.5,y:.5,visibility:1};return {status:'measured',personCount:1,points:p};};
 assert.equal(simpleFemurAxis(pose(.5),400,800,'left').angle,90);
 assert.ok(simpleFemurAxis(pose(.6),400,800,'left').angle<90);
 assert.ok(simpleFemurAxis(pose(.4),400,800,'left').angle>90);
 assert.equal(simpleFemurAxis(pose(.5,.3),400,800,'left'),null);
 assert.equal(simpleFemurAxis(pose(.5),400,800,'right'),null);
});
test('manual playback moves both x and y, does not extrapolate or bridge long gaps',()=>{
 const a={t:1,marks:{hip:{x:.4,y:.2},knee:{x:.6,y:.5}}},b={t:1.5,marks:{hip:{x:.2,y:.6},knee:{x:.7,y:.55}}};
 const m=interpolatedDepthMarks([a,b],1.25);
 assert.ok(m.interpolated);assert.ok(Math.abs(m.marks.hip.x-.3)<1e-8);assert.ok(Math.abs(m.marks.hip.y-.4)<1e-8);
 assert.equal(interpolatedDepthMarks([a,b],2),null);
 assert.equal(interpolatedDepthMarks([a,{...b,t:2}],1.5),null);
});
