import test from 'node:test';
import assert from 'node:assert/strict';
import {postWorkoutFeedback,postWorkoutNext,postWorkoutFollowup,recentWorkoutFollowup} from '../lib/post-workout-coach.ts';
const now='2026-11-30T12:00:00Z';
const set=(weight=20,done=true)=>({done,amount:10,weight,actualRpe:8});
const item=(over={})=>({exerciseId:'bench',occurrenceId:'slot',name:'Synthetic bench',sets:2,reps:10,unit:'reps',weight:20,notes:'',dayId:'1',results:[set(),set(20,false)],...over});
const workout=(over={})=>({id:'current',status:'completed',planMode:'coached',programId:'program',startedAt:'2026-11-30T09:00:00Z',finishedAt:'2026-11-30T09:30:00Z',plannedSets:2,completedSets:1,version:1,items:[item()],before:0,after:2,finishFeedback:{effort:7,note:''},...over});
test('feedback uses saved partial performance and real, non-clinical self-reports',()=>{
 const s=workout();const saved=structuredClone(s);const f=postWorkoutFeedback(s,[],now);
 assert.equal(f.sets,1);assert.equal(f.complete,false);assert.equal(f.best,null);assert.equal(f.comparedExercises,0);assert.equal(f.painChange,'higher');assert.equal(f.before,0);assert.equal(f.after,2);assert.equal(f.effort,7);assert.equal(f.followup.kind,'upcoming');assert.deepEqual(s,saved);
 const missing=postWorkoutFeedback(workout({before:null,after:null,finishFeedback:null}),[],now);assert.equal(missing.painChange,'unknown');assert.equal(missing.effort,null);
 assert.equal(postWorkoutFeedback(workout({status:'active'}),[],now),null);
 assert.equal(postWorkoutFeedback(workout({finishedAt:null}),[],now),null);
 const skew=postWorkoutFeedback(workout(),[],'2026-11-30T09:29:59Z');assert.equal(skew.sets,1);assert.equal(skew.followup,null);
});
test('highlights real records from compatible earlier sessions, not first results or other assignments',()=>{
 const prior=workout({id:'prior',startedAt:'2026-11-28T09:00:00Z',finishedAt:'2026-11-28T09:30:00Z',items:[item({results:[set(10),set(10,false)]})]});
 const f=postWorkoutFeedback(workout(),[prior],now);assert.equal(f.comparedExercises,1);assert.ok(f.recordCount>0);assert.equal(f.best.metric,'weight');assert.equal(f.best.previousBest,10);assert.equal(f.best.current,20);
 assert.equal(postWorkoutFeedback(workout(),[{...prior,programId:'different'}],now).best,null);
 assert.equal(postWorkoutFeedback(workout(),[{...prior,status:'cancelled'}],now).best,null);
 assert.equal(postWorkoutFeedback(workout({items:[item({results:[set(10),set(10,false)]})]}),[prior],now).recordCount,0);
});
test('follow-up timing follows Israel calendar days, preserves zero, never prompts before the due date',()=>{
 const late=workout({finishedAt:'2026-11-29T22:30:00Z'});
 assert.deepEqual(postWorkoutFollowup(late,now),{kind:'upcoming',day:'2026-12-01',pain:null});
 const due=workout({finishedAt:'2026-11-29T15:00:00Z'});
 assert.deepEqual(postWorkoutFollowup(due,now),{kind:'due',day:'2026-11-30',pain:null});
 assert.deepEqual(postWorkoutFollowup({...due,followup:{day:'2026-11-30',pain:0}},now),{kind:'recorded',day:'2026-11-30',pain:0});
});
test('home check-in picks newest due unfinished report from available recent history and excludes ancient/future/cancelled records',()=>{
 const newest=workout({id:'newest',finishedAt:'2026-11-29T14:00:00Z'});
 const older=workout({id:'older',finishedAt:'2026-11-28T14:00:00Z'});
 const other=[workout({id:'future'}),workout({id:'old',finishedAt:'2026-11-21T12:00:00Z'}),workout({id:'cancelled',status:'cancelled',finishedAt:'2026-11-29T19:00:00Z'})];
 assert.deepEqual(recentWorkoutFollowup([...other,older,newest],now),{session:newest,day:'2026-11-30',count:2});
 assert.equal(recentWorkoutFollowup([...other,older,{...newest,followup:{day:'2026-11-30',pain:0}}],now).session.id,'older');
});
test('next-workout guidance respects hold, unknown account, active session, true access and fixed vs flexible plan',()=>{
 const input={context:{profileReady:true,blocked:false,carePath:'independent'},access:{mode:'coached',canStart:true,canBuild:false,programId:'program'},plan:[item(),item({exerciseId:'goblet',occurrenceId:'slot2',dayId:'2',sets:3})],history:[workout()],choice:'fixed',active:false};
 const next=postWorkoutNext(input);assert.equal(next.kind,'ready');assert.equal(next.day,'2');assert.equal(next.exercises,1);assert.equal(next.sets,3);
 assert.equal(postWorkoutNext({...input,choice:'flexible'}).kind,'choose');
 assert.equal(postWorkoutNext({...input,access:{...input.access,mode:'self',canBuild:true}}).kind,'choose');
 assert.equal(postWorkoutNext({...input,active:true}).kind,'active');
 assert.equal(postWorkoutNext({...input,active:true,context:{...input.context,blocked:true}}).kind,'review');
 assert.equal(postWorkoutNext({...input,context:{...input.context,profileReady:false}}).kind,'unavailable');
 const noAccess={...input,access:{mode:'coached',canStart:false,canBuild:false,programId:null},plan:[]};
 assert.equal(postWorkoutNext(noAccess).kind,'membership');
 assert.equal(postWorkoutNext({...noAccess,context:{...input.context,carePath:'patient'}}).kind,'care');
 assert.equal(postWorkoutNext({...noAccess,access:{mode:'self',canStart:true,canBuild:true,programId:null}}).kind,'build');
});
test('effort feedback compares only saved working repetitions with actual and per-set target values',()=>{
 const rpe=item({targetRpe:8,targetRpes:[7,9,8],results:[set(),set(),set(20,false)]});
 const rir=item({effortScale:'rir',occurrenceId:'rir',targetRpes:[8],results:[set()]});
 const timed=item({unit:'seconds',occurrenceId:'timed',targetRpe:7,results:[set()]});
 const warmup=item({workoutSection:'warmup',occurrenceId:'warmup',targetRpe:7,results:[set()]});
 const noTarget=item({occurrenceId:'no-target',results:[set()]});
 const missing=item({occurrenceId:'missing',targetRpe:7,results:[{...set(),actualRpe:null}]});
 const f=postWorkoutFeedback(workout({items:[rpe,rir,timed,warmup,noTarget,missing],plannedSets:9,completedSets:7}),[],now);
 assert.deepEqual(f.effortComparison,{above:1,matched:1,below:1,total:3});
});
test('home retains only the recent workout and day being edited across new reports',()=>{
 const first=workout({id:'first',finishedAt:'2026-11-28T14:00:00Z'});
 const second=workout({id:'second',finishedAt:'2026-11-29T14:00:00Z'});
 const editing={id:first.id,day:'2026-11-29'};
 const updated={...first,followup:{day:editing.day,pain:0}};
 assert.deepEqual(recentWorkoutFollowup([second,first],now,editing),{session:first,day:editing.day,count:2});
 assert.deepEqual(recentWorkoutFollowup([second,updated],now,editing),{session:updated,day:editing.day,count:2});
 assert.equal(recentWorkoutFollowup([second,updated],now).session.id,second.id);
 assert.equal(recentWorkoutFollowup([updated],now,{...editing,day:'2026-11-30'}),null);
 assert.equal(recentWorkoutFollowup([updated],now,{...editing,id:'other'}),null);
 assert.equal(recentWorkoutFollowup([{...updated,status:'cancelled'}],now,editing),null);
 assert.equal(recentWorkoutFollowup([updated],'2026-12-06T12:00:00Z',editing),null);
 assert.equal(recentWorkoutFollowup([first],'2026-11-28T18:00:00Z',editing),null);
});
