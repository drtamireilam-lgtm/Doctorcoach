import test from 'node:test';
import assert from 'node:assert/strict';
import {trackAthlete,garmentDistance} from '../athlete-track.mjs';
const hist=i=>Array.from({length:64},(_,k)=>i===k?1:0);
function person(y,x=.5,colour=1,view='full'){
 const p=Array.from({length:33},()=>({x:0,y:0,visibility:0}));
 for(const [i,dx,dy] of [[11,-.04,0],[12,.04,0],[23,-.035,.19],[24,.035,.19],[25,-.04,.27],[26,.06,.27],[13,-.09,.045],[14,.09,.045],[15,-.13,-.02],[16,.13,-.02]])p[i]={x:x+dx,y:y+dy,visibility:.98};
 for(const [i,dx] of [[27,-.05],[28,.055]])p[i]={x:x+dx,y:.85,visibility:.98};
 return {view,landmarks:p,garment:hist(colour)};
}
function fixture(){
 const trace=[],rows=[];
 for(let i=0;i<16;i++){const t=i/5,y=.3+.12*Math.max(0,1-Math.abs(t-1.6)/.8);
  trace.push({t,y,segment:0,pair:{a:{x:.2,y},b:{x:.8,y},y}});
  rows.push({t,observations:[person(y+.02),person(y-.12,.78,2)]});
 }
 return {trace,rows,bounds:{descentStart:.8,bottomAt:1.6}};
}
const run=({trace,rows,bounds})=>trackAthlete(rows,trace,bounds,{width:512,height:910});
test('stable pre-descent lock tracks original garment and bar-relative body',()=>{
 const a=run(fixture());assert.equal(a.status,'provisional-bottom');assert.equal(a.bottom.t,1.6);
 assert.equal(a.subjectVerified,false);assert.equal(a.bottom.anatomicalDepthVerified,false);assert.ok(a.counts.matched>=12);
});
test('occluded bottom is missing, not interpolated, and reacquires only after two matching observations',()=>{
 const f=fixture();f.rows[8].observations=[];f.rows[9].observations=[person(.44,.5,2)];
 const r=run(f);assert.equal(r.bottom,null);assert.equal(r.observations[8].status,'missing');assert.equal(r.observations[9].status,'missing');assert.equal(r.observations[10].status,'missing');assert.equal(r.observations[11].status,'candidate');
});
test('no stable pre-descent body never chooses a spotter later',()=>{
 const f=fixture();for(let i=0;i<5;i++)f.rows[i].observations=[];
 assert.equal(run(f).reason,'no-stable-pre-descent-anchor');
});
test('same geometry with a different torso appearance cannot replace the seed',()=>{
 const f=fixture();f.rows[8].observations=[person(.44,.5,9)];
 const r=run(f);assert.equal(r.bottom,null);assert.equal(r.observations[8].status,'missing');
 assert.equal(garmentDistance(hist(1),hist(1)),0);assert.equal(garmentDistance(hist(1),hist(2)),1);
});
test('camera segment break cannot be bridged by apparent body match',()=>{
 const f=fixture();for(let i=8;i<f.trace.length;i++)f.trace[i].segment=1;
 assert.equal(run(f).bottom,null);
});
test('bilateral grip across independent crops can disambiguate a close support candidate',()=>{
 const f=fixture();
 for(let i=0;i<f.rows.length;i++){
  const y=f.trace[i].y;
  const lifter=person(y+.02,.5,1),lifterCrop=person(y+.02,.5,1,'center');
  const spot=person(y+.02,.37,2),spotCrop=person(y+.02,.37,2,'center');
  // Spotter's wrists are inside its shoulders, but one is still near the bar.
  for(const s of [spot,spotCrop]){s.landmarks[15].x=.38;s.landmarks[16].x=.36;}
  f.rows[i].observations=[spot,lifter,spotCrop,lifterCrop];
 }
 const r=run(f);assert.equal(r.status,'provisional-bottom');assert.equal(r.bottom.t,1.6);
 const at=r.observations.find(x=>x.t===1.6);assert.ok(at);assert.ok(Math.abs(at.landmarks[23].x-.465)<1e-8);
});
import {refineAthleteBottom} from '../athlete-refine.mjs';
test('a fine scan cannot become a checkpoint without an established coarse body',()=>{
 const f=fixture();f.rows[8].observations=[];
 const high=Array.from({length:30},(_,i)=>({t:1.1+i/30,observations:[person(.42)]}));
 const r=refineAthleteBottom(f.rows,high,f.trace,f.bounds,{width:512,height:910});
 assert.equal(r.reason,'no-observed-coarse-body-at-checkpoint');assert.equal(r.checkpoint,null);assert.equal(r.anatomicalDepthVerified,false);
});
