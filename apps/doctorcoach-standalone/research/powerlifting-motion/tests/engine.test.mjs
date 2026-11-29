import test from 'node:test';
import assert from 'node:assert/strict';
import {AttemptEngine,assessDepth,replay} from '../src/engine.mjs';
import {makeTrace,fixtureCases} from '../fixtures/synthetic.mjs';
import {PatchTracker,barObservations,grayscale} from '../src/tracker.mjs';
for(const c of fixtureCases)test(c.id,()=>{
 const r=replay(c.lift,makeTrace(c.lift,c.variant));assert.deepEqual(r.commands.map(x=>x.command),c.expected);assert.ok(r.commands.every(e=>e.t>=e.decision));
});
test('duplicates cannot advance the stable window or produce extra cues',()=>{
 const frames=makeTrace('bench');const duplicate=frames.flatMap(f=>[f,f,f]);assert.deepEqual(replay('bench',duplicate).commands,replay('bench',frames).commands);
});
test('out of order input cancels the active attempt',()=>{
 const events=replay('bench',[...makeTrace('bench').slice(0,21),{...makeTrace('bench')[2]}]);assert.equal(events.events.at(-1).reason,'out-of-order');assert.ok(!events.commands.some(e=>e.command==='Press'));
});
test('no later evidence is used to emit a command in an earlier frame',()=>{
 const frames=makeTrace('bench'),whole=replay('bench',frames);
 for(let i=1;i<frames.length;i++){const p=replay('bench',frames.slice(0,i));assert.deepEqual(p.commands,whole.commands.filter(e=>e.t<=frames[i-1].t));}
});
test('Press cancelled on ascent before final dispatch',()=>{
 const frames=makeTrace('bench'),candidate=replay('bench',frames).events.find(e=>e.kind==='candidate'&&e.command==='Press');
 const i=frames.findIndex(f=>f.t===candidate.t);const changed=frames.slice(0,i+1);changed.push({...frames[i+1],barY:.46,contact:false});
 const r=replay('bench',changed);assert.ok(r.events.some(e=>e.kind==='cancelled'&&e.command==='Press'));assert.ok(!r.commands.some(e=>e.command==='Press'));
});
test('one-frame raw posture loss vetoes Rack during pending delay',()=>{
 const frames=makeTrace('squat');const candidate=replay('squat',frames).events.find(e=>e.kind==='candidate'&&e.command==='Rack');const i=frames.findIndex(f=>f.t===candidate.t);
 const r=replay('squat',[...frames.slice(0,i+1),{...frames[i+1],torsoUpright:false}]);
 assert.ok(r.events.some(e=>e.kind==='cancelled'&&e.command==='Rack'));assert.ok(!r.commands.some(e=>e.command==='Rack'));
});
test('missing knee just before Down dispatch blocks cue',()=>{
 const frames=makeTrace('deadlift');const candidate=replay('deadlift',frames).events.find(e=>e.kind==='candidate');const i=frames.findIndex(f=>f.t===candidate.t);
 const r=replay('deadlift',[...frames.slice(0,i+1),{...frames[i+1],kneesLocked:undefined}]);assert.equal(r.commands.length,0);assert.ok(r.events.some(e=>e.kind==='cancelled'));
});
test('tracking loss resets continuity and no stale cue crosses attempts',()=>{
 const frames=makeTrace('bench'),e=new AttemptEngine('bench');for(const f of frames.slice(0,44))e.step(f);
 const last=e.last;e.step({...frames[44],tracked:false});assert.equal(e.closed,true);e.reset();assert.equal(e.last,null);assert.equal(e.pending,null);assert.deepEqual(e.events,[]);assert.ok(last>0);
});
test('gap during ascent aborts instead of interpreting skipped movement',()=>{
 const f=makeTrace('deadlift'),r=replay('deadlift',[...f.slice(0,24),...f.slice(36)]);assert.equal(r.commands.length,0);assert.equal(r.events.at(-1).reason,'frame-gap');
});
test('all bar-only samples abstain from actual commands',()=>{for(const lift of ['bench','squat','deadlift']){const r=replay(lift,makeTrace(lift).map(({t,barY,tracked})=>({t,barY,tracked})));assert.deepEqual(r.commands,[]);}});
test('multi-rep bench never issues duplicate Start and only completes Rack with endSet',()=>{
 const a=makeTrace('bench');const base=a.at(-1).t+.033;const second=a.slice(18).map(f=>({...f,t:base+f.t-a[18].t,endSet:f.t>=a.at(-1).t-.55}));
 const r=replay('bench',[...a,...second],{mode:'reps'});assert.deepEqual(r.commands.map(e=>e.command),['Start','Press','Press','Rack']);
});
test('depth evidence requires clear lateral same-side bottom and handles uncertainty',()=>{
 const flags={lateral:true,visible:true,sameSide:true,bottom:true};
 assert.equal(assessDepth({...flags,hip:.6,knee:.55}).result,'below');assert.equal(assessDepth({...flags,hip:.5,knee:.55}).result,'above');
 assert.equal(assessDepth({...flags,hip:.552,knee:.55}).result,'indeterminate');assert.equal(assessDepth({...flags,lateral:false,hip:.6,knee:.55}).result,'indeterminate');
 assert.equal(assessDepth({...flags,hip:null,knee:.5}).result,'indeterminate');
});
test('bar stillness is separate from judging decisions',()=>{
 const points=makeTrace('deadlift').map(({t,barY,tracked})=>({t,barY,tracked}));assert.ok(barObservations(points).length>0);assert.equal(replay('deadlift',points).commands.length,0);
});
test('template tracker detects distinct patch translation and abstains on blank image',()=>{
 const w=60,h=60,pattern=Array.from({length:121},(_,i)=>(i*73+(i*i*19))%256);
 const image=(x,y)=>{const a=new Uint8Array(w*h).fill(100);for(let i=0;i<pattern.length;i++)a[(y+Math.floor(i/11)-5)*w+x+i%11-5]=pattern[i];return a;};
 const t=new PatchTracker(image(25,25),w,h,25,25);const result=t.next(image(28,30));assert.equal(result.ok,true);assert.deepEqual([result.x,result.y],[28,30]);assert.equal(t.next(new Uint8Array(w*h)).ok,false);
 assert.throws(()=>new PatchTracker(new Uint8Array(w*h),w,h,25,25),/high-contrast/);
 assert.deepEqual([...grayscale([255,255,255,255,0,0,0,255],2,1)],[255,0]);
});

test('red plate component follows translation but rejects ambiguous or missing component',async()=>{
 const {RedPlateTracker}=await import('../src/tracker.mjs');
 const w=100,h=100,make=(points)=>{const a=new Uint8Array(w*h*4).fill(90);for(const [x,y] of points)for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){const p=((y+j)*w+x+i)*4;a[p]=185;a[p+1]=50;a[p+2]=60;}return a;};
 const tr=new RedPlateTracker(make([[40,40]]),w,h,40,40);
 const result=tr.next(make([[43,44]]));assert.equal(result.ok,true);assert.deepEqual([result.x,result.y],[43,44]);
 assert.equal(tr.next(make([])).ok,false);
 const tr2=new RedPlateTracker(make([[40,40]]),w,h,40,40,{search:15});
 assert.equal(tr2.next(make([[32,40],[48,40]])).ok,false);
});
test('conflicting duplicate timestamp cannot be accepted as a fresh lockout frame',()=>{
 const f=makeTrace('deadlift'),candidate=replay('deadlift',f).events.find(e=>e.kind==='candidate'),i=f.findIndex(x=>x.t===candidate.t);
 const r=replay('deadlift',[...f.slice(0,i+1),{...f[i],kneesLocked:false},...f.slice(i+1)]);
 assert.equal(r.commands.length,0);assert.equal(r.events.at(-1).reason,'conflicting-duplicate');
});
