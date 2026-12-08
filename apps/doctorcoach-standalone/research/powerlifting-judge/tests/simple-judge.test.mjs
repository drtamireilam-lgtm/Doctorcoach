import test from 'node:test';
import assert from 'node:assert/strict';
import {simpleJudgeReview,simpleNearestSample} from '../src/simple-judge.mjs';
const pt=(x,y)=>({x,y,visibility:.99});
function fixture(lift){
 const values=[0,0,0,.25,.55,.85,1,.75,.4,.1,0,0,0];
 return values.map((b,i)=>{
  const points=Array(33).fill(null), side=[11,23,25,27,13,15];
  const hipY=.50+.13*b,shY=.25+.13*b;
  const raw=lift==='bench'?[[.25,.58],[.58,.58],[.78,.68],[.85,.88],[.26,.48+.10*b],[.26,.30+.22*b]]:[[.50,shY],[.5,hipY],[.51+.06*b,.72],[.52,.92],[.45,shY+.03],lift==='deadlift'?[.50,hipY+.15]:[.50,shY+.02]];
  side.forEach((id,j)=>points[id]=pt(...raw[j]));
  const a=170-80*b;
  return {t:i/5,status:'measured',personCount:1,points,angles:{leftKnee:lift==='bench'?170:a,leftHip:lift==='bench'?170:a,leftElbow:lift==='bench'?a:80}};
 });
}
test('one complete squat cycle classified without manual selection; no official verdict',()=>{
 const r=simpleJudgeReview(fixture('squat'),{width:512,height:910,duration:2.6});assert.equal(r.lift,'squat');assert.equal(r.rows.length,1);assert.equal(r.officialJudgment,null);
});
test('bench geometry separates from squat; no official verdict',()=>{
 const r=simpleJudgeReview(fixture('bench'),{width:910,height:512,duration:2.6});assert.equal(r.lift,'bench');assert.equal(r.rows.length,1);assert.equal(r.officialJudgment,null);
});
test('ambiguous or incomplete footage is withheld',()=>{
 const opts={width:512,height:910,duration:2.6};
 assert.equal(simpleJudgeReview(fixture('squat').map(s=>({...s,status:'ambiguous',personCount:2})),opts).lift,null);
 assert.equal(simpleJudgeReview(fixture('squat').slice(0,8),opts).reason,'incomplete');
 assert.equal(simpleNearestSample([{t:1,status:'ambiguous',personCount:2}],1),null);
 assert.equal(simpleNearestSample(fixture('squat'),3),null);
});
test('deadlift-like ascent with hands below hips is not confused with squat',()=>{
 const r=simpleJudgeReview(fixture('deadlift'),{width:512,height:910,duration:2.6});
 assert.equal(r.lift,'deadlift');assert.equal(r.rows.length,1);assert.equal(r.officialJudgment,null);
});
