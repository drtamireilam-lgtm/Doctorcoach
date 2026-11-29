import test from 'node:test';import assert from 'node:assert/strict';
import {fuseBarProposals,detectHybridBarProposals,HybridEvidenceGate,HybridHubTracker} from '../src/hybrid.mjs';
import {splitBarSegments} from '../src/vbt.mjs';
const p=(x,y)=>({x,y,radius:25,ratio:.8});
test('fusion merges nearby cross-method candidates, keeps geometry point and no confirmation',()=>{const r=fuseBarProposals([p(20,30),p(80,70)],[p(23,31),p(100,110)]);assert.equal(r[0].evidence,'both');assert.equal(r[0].x,20);assert.deepEqual(r.map(x=>x.evidence),['both','geometry-only','learned-only']);assert.ok(r.every(x=>x.confirmed===false));});
test('fusion abstains with no candidates, never joins distant candidates',()=>{assert.deepEqual(fuseBarProposals([],[]),[]);assert.equal(fuseBarProposals([p(20,30)],[p(35,30)])[0].evidence,'geometry-only');});
test('three consecutive corroborated frames needed; uncertainty breaks segments without backfill',()=>{const g=new HybridEvidenceGate(),base={ok:true,x:50,y:60,metricEligible:true};let t=0;const next=(e,b=base)=>g.next(b,t+=.033,e);const rows=[next({contour:true}),next({learned:true}),next({contour:true}),next({}),next({contour:true}),next({contour:true}),next({learned:true})];assert.deepEqual(rows.map(r=>r.metricEligible),[false,false,true,false,false,false,true]);assert.equal(splitBarSegments(rows.map((r,i)=>({t:i*.033,tracked:true,barY:.5,metricEligible:r.metricEligible}))).length,2);});
test('missing track never becomes measurable; recovery and time discontinuity reset evidence',()=>{const g=new HybridEvidenceGate(),p={ok:true,metricEligible:true};for(let i=0;i<3;i++)g.next(p,i*.03,{contour:true});assert.equal(g.next({ok:true,missing:true},.09).metricEligible,false);assert.equal(g.next({...p,recovered:true},.12,{contour:true}).metricEligible,false);assert.equal(g.next(p,.5,{contour:true}).ok,false);});
test('five weak frames max, then latched loss',()=>{const g=new HybridEvidenceGate();let p;for(let i=0;i<6;i++)p=g.next({ok:true,metricEligible:true},i*.03,{});assert.equal(p.ok,false);assert.equal(g.next({ok:true,metricEligible:true},.18,{contour:true}).ok,false);});
test('blank frame yields no hybrid proposals',()=>assert.deepEqual(detectHybridBarProposals(new Uint8Array(80*100*4).fill(34),80,100),[]));
import {hybridEvidenceSummary} from '../src/hybrid.mjs';
import {buildTrainingReview} from '../src/integration.mjs';
test('hybrid counts and Smart Training review retain uncertainty without auto loading',()=>{
 const seedMethod='hybrid-proposal-confirmed',h=hybridEvidenceSummary([{seedMethod,tracked:true,metricEligible:true,hybridEvidence:'both'},{seedMethod,tracked:true,metricEligible:false,hybridEvidence:'geometry-only'},{seedMethod,tracked:false},{seedMethod:'manual',tracked:true,metricEligible:true}]);
 assert.deepEqual([h.samples,h.eligible,h.provisional,h.missing,h.both],[3,1,1,1,1]);
 const result=buildTrainingReview({lift:'bench',source:'local-video',summary:{observed:1,provisional:1,missing:1,segments:1},hybrid:h,measurement:{calibrated:true,rows:[{id:'rep-1',segment:0,start:1,end:2,review:'pending',meanVelocityMps:.7}]}});
 assert.equal(result.hybridEvidence.provisional,1);assert.equal(result.candidates[0].meanVerticalVelocityMps,null);assert.equal(result.automaticLoadAdjustment,false);
});
