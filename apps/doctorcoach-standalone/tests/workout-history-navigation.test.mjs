import test from 'node:test';
import assert from 'node:assert/strict';
import {workoutHistoryAnchor,revealWorkoutHistory} from '../lib/workout-history-navigation.ts';
test('history navigation opens only the target ancestor disclosures before focusing the saved workout',()=>{
 const calls=[],outer={tagName:'DETAILS',open:false,parentElement:null},card={tagName:'SECTION',parentElement:outer};
 const target={tagName:'DETAILS',open:false,parentElement:card,focus:()=>{assert.equal(target.open,true);assert.equal(outer.open,true);calls.push('focus')},scrollIntoView:()=>calls.push('scroll')};
 const other={open:false};let lookedUp;
 assert.equal(revealWorkoutHistory('session:1',{getElementById:id=>{lookedUp=id;return target}}),true);
 assert.equal(lookedUp,workoutHistoryAnchor('session:1'));assert.deepEqual(calls,['focus','scroll']);assert.equal(other.open,false);
});
test('history navigation tolerates an unavailable record and keeps session identities separate',()=>{
 assert.equal(revealWorkoutHistory('missing',{getElementById:()=>null}),false);
 assert.notEqual(workoutHistoryAnchor('a:b'),workoutHistoryAnchor('a%3Ab'));
});

test('route navigation waits for deferred history, opens the exact workout, and stops after leaving',async()=>{
 const {scheduleWorkoutHistoryReveal}=await import('../lib/workout-history-navigation.ts');
 assert.equal(typeof scheduleWorkoutHistoryReveal,'function');
 const timers=new Map();let next=0,now=0,available=false,focus=0;
 const location={hash:'#history'},runtime={location,performance:{now:()=>now},setTimeout(fn){timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);}};
 const panel={hidden:false},target={tagName:'DETAILS',open:false,parentElement:null,closest:()=>panel,focus(){focus++;},scrollIntoView(){}};
 const doc={getElementById:id=>available&&id===workoutHistoryAnchor('saved')?target:null};
 const tick=()=>{now+=100;const callbacks=[...timers.values()];timers.clear();for(const fn of callbacks)fn();};
 scheduleWorkoutHistoryReveal('saved',runtime,doc);
 for(let i=0;i<12;i++)tick();assert.equal(focus,0);assert.equal(timers.size,1);
 available=true;tick();assert.equal(focus,1);assert.equal(target.open,true);assert.equal(timers.size,0);
 available=false;scheduleWorkoutHistoryReveal('saved',runtime,doc);tick();location.hash='#home';available=true;tick();assert.equal(focus,1);assert.equal(timers.size,0);
 location.hash='#history';available=false;scheduleWorkoutHistoryReveal('saved',runtime,doc);scheduleWorkoutHistoryReveal('saved',runtime,doc);assert.equal(timers.size,1);
 for(let i=0;i<151;i++)tick();assert.equal(timers.size,0);assert.equal(focus,1);
});
