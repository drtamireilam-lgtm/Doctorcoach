import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateFrame} from '../rtmo-benchmark.mjs';
const p=(x=.5,y=.33)=>{const pose=Array.from({length:33},()=>({x:0,y:0,visibility:0}));
 for(const [i,dx,dy] of [[11,-.04,0],[12,.04,0],[23,-.03,.2],[24,.03,.2],[25,-.04,.29],[26,.05,.29],[27,-.05,.4],[28,.05,.4],[13,-.08,.04],[14,.08,.04],[15,-.13,-.02],[16,.13,-.02]])pose[i]={x:x+dx,y:y+dy,visibility:.95};
 return pose;};
const trace=[{t:1,pair:{a:{x:.2,y:.3},b:{x:.8,y:.3}}}];
test('multi-person observations remain separate and missing anatomical landmarks are not filled',()=>{
 const r=candidateFrame({t:1,poses:[p(.45),p(.65)]},trace,512,910);
 assert.equal(r.rawCount,2);assert.equal(r.people.length,2);
 assert.equal(r.people[0].points[29],null);assert.equal(r.completeLegs,2);
});
test('crowd overflow cannot silently select first five persons',()=>{
 const r=candidateFrame({t:1,poses:Array.from({length:6},()=>p())},[],512,910);
 assert.equal(r.rawCount,6);assert.equal(r.people.length,0);
});
test('bar support can narrow a crowded observed frame but does not merge people',()=>{
 const r=candidateFrame({t:1,poses:[p(),...Array.from({length:6},()=>p(.5,.1))]},trace,512,910);
 assert.equal(r.rawCount,7);assert.equal(r.barCandidates,1);assert.equal(r.people.length,1);
});
