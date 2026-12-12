import test from 'node:test';
import assert from 'node:assert/strict';
import {barAnchorAt,torsoAgreement,chooseAnchoredObservations} from '../subject-anchor.mjs';
const bar={a:{x:.2,y:.3},b:{x:.8,y:.3},center:{x:.5,y:.3}};
function body(x=.5,y=.32){
 const p=Array(33).fill(null).map(()=>({x:0,y:0,visibility:0,presence:0}));
 for(const [i,dx,dy] of [[11,-.04,0],[12,.04,0],[23,-.035,.19],[24,.035,.19],[25,-.04,.27],[26,.06,.27],[27,-.04,.38],[28,.055,.38],[13,-.09,.045],[14,.09,.045],[15,-.13,-.02],[16,.13,-.02]])p[i]={x:x+dx,y:y+dy,visibility:.97,presence:.97};
 return p;
}
const obs=(view,landmarks)=>({view,landmarks});
test('bar-coupled cross-view candidate survives distant spotter',()=>{
 const a=body(),b=body(.502,.321),spot=body(.3,.16);
 const r=chooseAnchoredObservations([obs('left',a),obs('right',b),obs('full',spot),obs('middle',spot)],bar,1);
 assert.equal(r.status,'candidate');assert.equal(r.people.length,1);assert.ok(r.views>=2);
});
test('a single pose or conflicting near-bar people cannot establish a candidate',()=>{
 assert.equal(chooseAnchoredObservations([obs('full',body())],bar,1).status,'missing');
 const p=body(.4),q=body(.6);
 assert.equal(chooseAnchoredObservations([obs('left',p),obs('middle',p),obs('right',q),obs('full',q)],bar,1).status,'ambiguous');
});
test('missing wrists and inconsistent lower body abstain',()=>{
 const a=body(),b=body();for(const p of [a,b])for(const i of [15,16])p[i].visibility=.2;
 assert.equal(chooseAnchoredObservations([obs('left',a),obs('right',b)],bar,1).status,'missing');
 const c=body(),d=body();d[25].x+=.2;d[26].x+=.2;
 assert.equal(torsoAgreement(obs('left',c),obs('right',d),1),false);
});
test('bar anchor does not fabricate a measurement through absent frames',()=>{
 const trace=[{t:1,pair:{a:bar.a,b:bar.b}},{t:1.1,pair:null}];
 assert.equal(barAnchorAt(trace,1.02).center.x,.5);
 assert.equal(barAnchorAt(trace,1.1),null);
});
