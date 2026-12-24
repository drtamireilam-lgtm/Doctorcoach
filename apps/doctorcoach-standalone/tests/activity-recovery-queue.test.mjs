import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivityRecoveryQueue} from '../lib/activity-recovery-queue.ts';

function fixture(){
 let busy=false,visible=true,online=true,alive=true,runs=0;
 const queue=createActivityRecoveryQueue(()=>alive&&visible&&online&&!busy,()=>{runs++;busy=true;});
 return {queue,get runs(){return runs;},busy:v=>busy=v,visible:v=>visible=v,online:v=>online=v,alive:v=>alive=v};
}

test('a recovery event while an activity request is in flight is replayed once after it settles',async()=>{
 const f=fixture();f.queue.request();assert.equal(f.runs,1);
 for(let i=0;i<12;i++)f.queue.request();
 assert.equal(f.runs,1);
 f.busy(false);f.queue.settled();f.queue.settled();
 assert.equal(f.runs,1); // not a nested request in the old finally
 await Promise.resolve();assert.equal(f.runs,2);
 f.busy(false);f.queue.settled();await Promise.resolve();assert.equal(f.runs,2);
});

test('recovery rechecks foreground and connectivity before starting, not when it was queued',async()=>{
 const f=fixture();f.busy(true);f.queue.request();f.busy(false);
 f.queue.settled();f.visible(false);await Promise.resolve();assert.equal(f.runs,0);
 f.visible(true);f.online(false);f.queue.request();assert.equal(f.runs,0);
 f.online(true);f.queue.request();assert.equal(f.runs,1);
 f.busy(false);f.queue.settled();await Promise.resolve();assert.equal(f.runs,1);
});

test('account/access retirement cancels a scheduled recovery and a later event is independent',async()=>{
 const f=fixture();f.busy(true);f.queue.request();f.busy(false);f.queue.settled();
 f.queue.cancel();await Promise.resolve();assert.equal(f.runs,0);
 f.queue.request();assert.equal(f.runs,1);
 f.queue.request();f.busy(false);f.alive(false);f.queue.settled();
 await Promise.resolve();assert.equal(f.runs,1);
 f.queue.cancel();
});

test('if another operation owns the lock when a queued recovery wakes, do not lose the event',async()=>{
 const f=fixture();f.busy(true);f.queue.request();f.busy(false);f.queue.settled();
 f.busy(true);await Promise.resolve();assert.equal(f.runs,0);
 f.busy(false);f.queue.settled();await Promise.resolve();assert.equal(f.runs,1);
});
