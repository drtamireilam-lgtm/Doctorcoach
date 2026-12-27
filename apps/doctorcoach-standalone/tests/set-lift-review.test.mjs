import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewKey,reviewLift,parseReview,storedReview} from '../lib/set-lift-review.ts';
import {setReviewSnapshot} from '../research/powerlifting-judge/src/simple-judge.mjs';

test('barbell exercise IDs route precisely, including paused variants and sumo',()=>{
 for(const [id,lift] of Object.entries({'barbell-bench':'bench','paused-bench':'bench','back-squat':'squat','paused-squat':'squat',deadlift:'deadlift','sumo-deadlift':'deadlift'}))assert.equal(reviewLift(id),lift);
 for(const id of ['bench','goblet','split-squat','rdl','incline-barbell-bench','machine-chest-press','leg-press','__proto__'])assert.equal(reviewLift(id),null);
});
test('each account, session, slot, exercise and set has an isolated key',()=>{
 const args=['owner','session','slot','back-squat',0];
 const keys=[reviewKey(...args)];
 for(const [i,v] of ['owner2','s2','slot2','paused-squat',1].entries())keys.push(reviewKey(...args.with(i,v)));
 assert.equal(new Set(keys).size,6);
 for(const [i,v] of [undefined,'','','bench',-1].entries())assert.equal(reviewKey(...args.with(i,v)),null);
});
test('pose summary round trips only bounded motion observations matched to this lift',()=>{
 for(const lift of ['squat','bench','deadlift']){
  const row={ascentSeconds:1.24,endKneeAngle:174,endHipAngle:172,endElbowAngle:169,points:[1],video:'secret',rpe:10};
  const snapshot=setReviewSnapshot({lift,rows:[row]},new Map(),720);
  const result=parseReview({...snapshot,file:'secret',officialJudgment:true},lift);
  assert.deepEqual(result.reps,[{seconds:1.24,knee:lift==='bench'?null:174,hip:lift==='bench'?null:172,elbow:lift==='bench'?169:null}]);
  assert.deepEqual(storedReview(JSON.stringify(result),lift),result);
  assert.doesNotMatch(JSON.stringify(result),/secret|points|rpe|video|official/i);
  assert.equal(parseReview(snapshot,lift==='bench'?'deadlift':'bench'),null);
 }
});
test('no invented reps for plate-only timing or missing body evidence, preserve explicit manual gap including zero',()=>{
 for(const report of [null,{lift:null,rows:[]},{lift:'bar',rows:[{ascentSeconds:2}]}]){
  assert.equal(setReviewSnapshot(report,new Map(),720),null);
  const marks=new Map([[0,{at:1.525,hip:{x:.5,y:.5},kneeY:.5}],[1,{at:2,hip:null,kneeY:.4}],[2,{at:4,hip:{x:.4,y:.55},kneeY:.5}]]);
  const snapshot=setReviewSnapshot(report,marks,720);
  assert.deepEqual(parseReview(snapshot,'squat'),{lift:'squat',reps:[],marks:[{at:1.525,gap:0},{at:4,gap:5}]});
  assert.equal(parseReview(snapshot,'deadlift'),null);
 }
});
test('malformed or stale storage cannot produce a review',()=>{
 for(const raw of [null,'','{','null','true','[]','x'.repeat(18000)])assert.equal(storedReview(raw,'squat'),null);
 for(const seconds of [0,-1,61,Infinity,NaN,'1'])assert.equal(parseReview({lift:'bench',marks:[],reps:[{seconds}]},'bench'),null);
 assert.equal(parseReview({lift:'squat',marks:[{at:1,gap:101}],reps:[]},'squat'),null);
});
