import test from 'node:test';
import assert from 'node:assert/strict';
import {refineSquatCheckpoint} from '../refine.mjs';
const row={bottomAt:2.6,side:'left'};
const make=(t,offset=0,flat=false)=>{
 const d=Math.abs(t-2.7),y=flat?.62:.62-.19*d;
 const points=Array(33).fill(null);
 for(const [i,x,z] of [[11,.45,y-.25],[23,.46,y],[25,.56,.64],[27,.54,.88]])points[i]={x:x+offset,y:z,visibility:.98};
 return {t,status:'measured',personCount:1,points,angles:{leftKnee:flat?95:95+80*d,leftHip:flat?90:90+80*d}};
};
const coarse=Array.from({length:9},(_,i)=>make(1.8+i*.2));
const frames=()=>Array.from({length:43},(_,i)=>{const t=1.9+i/30;return {t,people:[make(t),make(t,.27)]};});
const run=(f=frames(),bar=null)=>refineSquatCheckpoint({coarse,row,frames:f,width:512,height:910,bar});
test('fine checkpoint follows coarse lifter with a distant spotter and observes 30 Hz signal',()=>{
 const r=run(frames(),{bottomAt:2.6});
 assert.equal(r.status,'candidate');assert.ok(Math.abs(r.checkpoint.t-2.7)<.035);
 assert.equal(r.checkpoint.sampleRate,30);assert.equal(r.checkpoint.barAgreement,true);
 assert.equal(r.anatomicalDepthVerified,false);assert.equal(r.officialJudgment,null);
});
test('occlusion or overlapping person at bottom abstains, no interpolated marks',()=>{
 const f=frames();f[24].people=[];assert.equal(run(f).checkpoint,null);
 const g=frames();g[24].people.push(make(g[24].t,.005));assert.equal(run(g).reason,'occluded-or-competing-subject');
});
test('disagreement with bar, motion plateau or missing timestamps abstain',()=>{
 assert.equal(run(frames(),{bottomAt:3.2}).reason,'bar-and-pose-disagree');
 const f=frames().map(x=>({...x,people:[make(x.t,0,true)]}));
 assert.equal(run(f).checkpoint,null);
 const g=frames();g[22].t=g[21].t;assert.equal(run(g).reason,'invalid-time');
});
test('frame jump through the checkpoint is not treated as continuous evidence',()=>{
 const f=frames();f.splice(21,2);assert.equal(run(f).checkpoint,null);
});
