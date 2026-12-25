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

// This foreground-only lease is distinct from the scoped native background
// grant. Synthetic visibility / connectivity are intentionally test-controlled.
test('an automatic foreground read is irreversibly cancelled on hide or offline, including after resume',async()=>{
 const {createForegroundActivityFence}=await import('../lib/activity-recovery-queue.ts');
 for(const kind of ['hide','offline']){
  let visible=true,online=true;
  const controller=new AbortController(),fence=createForegroundActivityFence(controller,()=>visible,()=>online);
  assert.equal(fence.current(),true);
  if(kind==='hide')visible=false;else online=false;
  fence.suspend();assert.equal(controller.signal.aborted,true);
  visible=true;online=true;assert.equal(fence.current(),false);
  const replacement=new AbortController(),fresh=createForegroundActivityFence(replacement,()=>visible,()=>online);
  assert.equal(fresh.current(),true);assert.equal(replacement.signal.aborted,false);
 }
});
test('an explicit native permission dialog may temporarily hide the page, but cannot authorize a hidden upload',async()=>{
 const {createForegroundActivityFence}=await import('../lib/activity-recovery-queue.ts');
 let visible=true,online=true;
 const controller=new AbortController(),fence=createForegroundActivityFence(controller,()=>visible,()=>online);
 fence.permissionPrompt(true);visible=false;fence.suspend();
 assert.equal(controller.signal.aborted,false);
 visible=true;fence.permissionPrompt(false);assert.equal(fence.current(),true);
 visible=false;fence.suspend();assert.equal(controller.signal.aborted,true);
 visible=true;
 const during=new AbortController(),permission=createForegroundActivityFence(during,()=>visible,()=>online);
 permission.permissionPrompt(true);visible=false;permission.suspend();permission.permissionPrompt(false);
 assert.equal(permission.current(),false);assert.equal(during.signal.aborted,true);
 visible=true;
 const offline=new AbortController(),prompt=createForegroundActivityFence(offline,()=>visible,()=>online);
 prompt.permissionPrompt(true);online=false;prompt.suspend();assert.equal(offline.signal.aborted,true);
});
test('a missed lifecycle event is still fenced before the next foreground side effect',async()=>{
 const {createForegroundActivityFence}=await import('../lib/activity-recovery-queue.ts');
 let visible=true,online=true;
 const controller=new AbortController(),fence=createForegroundActivityFence(controller,()=>visible,()=>online);
 assert.equal(fence.current(),true);
 visible=false;assert.equal(fence.current(),false);assert.equal(controller.signal.aborted,true);
 visible=true;assert.equal(fence.current(),false);
});
test('the actual native request receives exact cancellation on hide; a late reply cannot survive recovery',async()=>{
 const {createForegroundActivityFence}=await import('../lib/activity-recovery-queue.ts');
 const {nativeActivityRequest}=await import('../lib/native-activity-client.ts');
 const events=new EventTarget(),messages=[],transport={request(p){messages.push(p);}};
 let visible=true;const controller=new AbortController(),fence=createForegroundActivityFence(controller,()=>visible,()=>true);
 const read=nativeActivityRequest({command:'sync',accountScope:'synthetic-owner'},transport,events,1000,controller.signal);
 const old=messages[0];visible=false;fence.suspend();await assert.rejects(read,/aborted/);
 assert.deepEqual(messages[1],{command:'cancel',requestId:old.requestId,accountScope:'synthetic-owner'});
 visible=true;assert.equal(fence.current(),false);
 const fresh=new AbortController(),next=createForegroundActivityFence(fresh,()=>visible,()=>true);
 assert.equal(next.current(),true);
 const pending=nativeActivityRequest({command:'sync',accountScope:'synthetic-owner'},transport,events,1000,fresh.signal);
 const newRequest=messages[2];assert.notEqual(old.requestId,newRequest.requestId);
 events.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{...old,status:'ok'}}));
 events.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{...newRequest,status:'no-readable-data'}}));
 assert.equal((await pending).requestId,newRequest.requestId);
 assert.equal(messages.length,3);
});
