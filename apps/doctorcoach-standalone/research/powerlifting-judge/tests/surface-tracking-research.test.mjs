import test from 'node:test';
import assert from 'node:assert/strict';
import {trackSurfaceSequence} from '../scripts/surface-tracking-research.mjs';
const width=100,height=100,side='left';
const seed={hip:{x:.4,y:.3},knee:{x:.5,y:.6}};
const rng=(x,y)=>((x*19+y*37+(x*y*17))%251);
const image=(dx,dy)=>Uint8Array.from({length:width*height},(_,i)=>rng((i%width)-dx,Math.floor(i/width)-dy));
const sample=(dx=0,dy=0,status='measured')=>{
 const points=Array(33).fill(null);
 for(const [id,k] of [[23,'hip'],[25,'knee']])points[id]={x:seed[k].x+dx/width,y:seed[k].y+dy/height,visibility:1};
 return {status,personCount:status==='measured'?1:2,points};
};
const frame=(t,dx=0,dy=0,status='measured')=>({t,gray:image(dx,dy),pose:sample(dx,dy,status)});
test('a manually seeded distinctive translating patch is tracked without a judging verdict',()=>{
 const r=trackSurfaceSequence([frame(0),frame(.2,2,1),frame(.4,4,2)],seed,{width,height,side});
 assert.equal(r.rows[0].status,'manual-seed');assert.equal(r.rows[1].status,'estimated-track');assert.equal(r.rows[2].status,'estimated-track');
 assert.equal(r.rows[2].officialJudgment,null);assert(Math.abs(r.rows[2].marks.hip.x-.44)<.011);
});
test('ambiguous pose or gap withholds subsequent marks, including after recovery',()=>{
 for(const f of [frame(.2,2,1,'ambiguous'),frame(.5,2,1)]){
  const r=trackSurfaceSequence([frame(0),f,frame(.7,4,2)],seed,{width,height,side});
  assert.equal(r.rows[1].status,'withheld');assert.equal(r.rows[2].status,'withheld');assert.equal(r.rows[2].marks,undefined);
 }
});
test('motion inconsistent with pose is never treated as a confirmed surface',()=>{
 const r=trackSurfaceSequence([frame(0),{...frame(.2,2,1),pose:sample(20,20)}],seed,{width,height,side});
 assert.equal(r.rows[1].status,'withheld');assert.equal(r.officialJudgment,null);
});
